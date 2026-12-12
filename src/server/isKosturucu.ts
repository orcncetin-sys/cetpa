/**
 * isKosturucu.ts — zamanlanmış işlerin ORTAK KOŞTURUCUSU (YY-1.2, K2; 12.12.2026).
 *
 * Neden: sekiz zamanlanmış işin üçü hiç iz bırakmıyordu (kur, saklama, haftalık rapor); gece bloğu iki erken dönüşte hiç satır
 * yazmıyordu; bekçi bir işin «hiç koşmadığını» göremiyordu. Her koşu `isKosulari` koleksiyonuna bir satır bırakır; bekçi (K5)
 * ve ops ucu (K6) o satırları okur (`isKosulari.ts`).
 *
 * Kullanım (cron ifadesi çağrı yerinde LİTERAL kalır; `cron.schedule` yine yalnız `zamanla.ts`te):
 *   zamanla('20 3 * * *', kosturucu('gece-mikro', async () => ({ sonuc: 'tamam', ozet: { adim: 6, dusen: 0 } })));
 *
 * Gövde sözleşmesi: `{ sonuc: 'tamam' | 'atlandi' | 'hata'; neden?: NedenKodu; ozet?: Record<string, number>; kiraci?: string }`.
 * Gövde kendi hatasını YUTMAZ, bu nesneye çevirir; fırlatırsa koşturucu `hata` + `istisna:<hata sınıfı adı>` yazar. Gövde `await`
 * edilir (`void` sarmalı yok).
 *
 * GİZLİLİK: `neden` KAPALI kümeden bir koddur; `ozet` yalnız ad–tam sayı çiftidir. Ham hata iletisi, Mikro / PostgreSQL yanıtı, kişi
 * adı, tutar, e-posta adresi kayda ve bellek durumuna YAZILMAZ — yalnız konsola gider. Kapalı küme dışındaki değer kayda
 * girmeden süzülür (gövde hatalı olsa bile sızıntı olmaz).
 *
 * Yazım kuralları:
 *  • Yalnız PostgreSQL havuzu varken yazılır; havuz yoksa (yerel geliştirme: `adminDb` gerçek Firestore'a düşer) HİÇ yazılmaz.
 *  • Başlangıç (`kosuyor`) ve bitiş yazımı İKİSİ DE tam belgeyi yazar (`update` YOK: `pgShim.update` var olmayan belgeye yazmaz ve
 *    fırlatmaz; başlangıç yazımı düşen koşu bitişte tek başına geçerli satır bırakır). Başlangıç yazımı yalnız `kosuyor` satırının
 *    üstüne yazar: geç ulaşan başlangıç yazımı biten kaydı EZMEZ.
 *  • Kayıt yazımı HİÇBİR işi bekletmez: başlangıç yazımı beklenmeden gövdeye geçilir; her yazımın üst sınırı 3 sn, dolarsa terk edilir
 *    (sınır zamanlayıcısı yazım bitince temizlenir). Yazılamayan kayıt konsola yazılır ve bellek durumunda sayılır.
 *  • Disk nöbetçisi veritabanına HİÇ yazmaz (31.07.2026: disk dolunca PostgreSQL yanıt vermedi; nöbetçi veritabanından BAĞIMSIZ
 *    kalmalı): yalnız bellekteki son koşu durumu tutulur.
 *  • Bağımlılıklar modül düzeyinde, ilk zamanlamadan ÖNCE bağlanır (`initIsKosturucu`); bağlanmamışsa iş kayıtsız koşar.
 *
 * Üst üste koşu: bir işin önceki koşusu bitmeden yeni tetik gelirse gövde ÇALIŞTIRILMAZ; `atlandi` + `onceki-kosu-suruyor` yazılır.
 * Yarıda kalan koşular: süreç açılışında `yetimKosulariKapat` bu süreçten ÖNCE başlamış `kosuyor` kayıtlarını kapatır.
 * Elle koşular (`diskNobetcisi(true)`, `POST /api/ops/watchdog/run`) koşturucudan geçmez, kayda yazılmaz.
 */
import { randomInt } from 'node:crypto';
import type { SqlCalistirici } from './bakimKilidi.js';
import { IS_KATALOGU, isTanimi, isTanimiVarMi, type IsAdi } from './isKatalogu.js';

export const ISKOSULARI_KOLEKSIYONU = 'isKosulari';
const YAZIM_SINIRI_MS = 3000;

/** KAPALI neden kümesi (`istisna:<Error.name>` ayrıca, ad süzgeçten geçer). */
export const NEDEN_KODLARI = [
  'kiraci-belirsiz', 'mikro-kimligi-yok', 'bakim-kilidi', 'arka-plan-isi', 'gece-bakiye-adimi', 'onceki-kosu-suruyor',
  'http-4xx', 'http-5xx', 'ag-hatasi', 'kaynak-yok', 'posta-reddedildi', 'surec-yeniden-basladi', 'adim-hatasi', 'sure-asimi',
] as const;
export type NedenKodu = typeof NEDEN_KODLARI[number] | `istisna:${string}`;

export type GovdeSonucu = 'tamam' | 'atlandi' | 'hata';
export interface GovdeDonusu {
  sonuc: GovdeSonucu;
  neden?: NedenKodu;
  /** Yalnız ad–tam sayı çiftleri (sayaçlar); serbest metin alamaz. */
  ozet?: Record<string, number>;
  /** İş tek kiracı için koştuysa kiracı kimliği. */
  kiraci?: string;
}
export type IsGovdesi = () => Promise<GovdeDonusu>;

export interface IsDurumu {
  baslangic: number;
  bitis?: number;
  sonuc: 'kosuyor' | GovdeSonucu;
  neden?: string;
  sureMs?: number;
  /** Veritabanına yazılamayan (hata / 3 sn sınırı) kayıt sayısı. */
  yazilamayanKayit: number;
  /** Biten son koşulardan kaç tanesi ARDIŞIK `hata` (`tamam` ya da `atlandi` sıfırlar). */
  ardisikHata: number;
  sonTamamBitis?: number;
}

export interface IsKosturucuBagimliliklari {
  getPgPool: () => SqlCalistirici | null;
  simdi?: () => number;
  yazimSinirMs?: number;
}

let bag: IsKosturucuBagimliliklari | null = null;
const suren = new Map<string, { id: string; baslangic: number }>();   // iş → süren koşunun belge kimliği ve başlangıcı
const durumlar = new Map<string, IsDurumu>();

export function initIsKosturucu(b: IsKosturucuBagimliliklari): void { bag = b; }
/** Yalnız testler için: bağımlılığı, süren koşuları ve bellek durumunu sıfırlar. */
export function isKosturucuTestSifirla(): void { bag = null; suren.clear(); durumlar.clear(); }

const simdiMs = (): number => (bag?.simdi ?? Date.now)();

export function isDurumu(ad: IsAdi): IsDurumu | null {
  const d = durumlar.get(ad);
  return d ? { ...d } : null;
}
export function isDurumlari(): Record<string, IsDurumu> {
  return Object.fromEntries([...durumlar.entries()].map(([k, v]) => [k, { ...v }]));
}
/** İşin SÜREN koşusunun belge kimliği (bekçi kendi kaydını değerlendirmeden çıkarmak için); koşmuyorsa null. */
export function suankiKosuId(ad: IsAdi): string | null { return suren.get(ad)?.id ?? null; }

// ── Kayda girecek değerlerin süzgeci ──────────────────────────────────────────────────────────
const ISTISNA_AD = /^[A-Za-z][A-Za-z0-9_]{0,40}$/;
const OZET_ANAHTAR = /^[A-Za-z][A-Za-z0-9]{0,31}$/;
const KIRACI = /^[A-Za-z0-9_.-]{1,128}$/;

function nedenTemizle(n: unknown): string | undefined {
  if (typeof n !== 'string') return undefined;
  if ((NEDEN_KODLARI as readonly string[]).includes(n)) return n;
  if (n.startsWith('istisna:') && ISTISNA_AD.test(n.slice(8))) return n;
  return undefined;
}
function ozetTemizle(o: unknown): Record<string, number> | undefined {
  if (!o || typeof o !== 'object') return undefined;
  const cikti: Record<string, number> = {};
  for (const [k, v] of Object.entries(o)) {
    if (OZET_ANAHTAR.test(k) && typeof v === 'number' && Number.isSafeInteger(v)) cikti[k] = v;
  }
  return Object.keys(cikti).length ? cikti : undefined;
}
function istisnaNedeni(e: unknown): NedenKodu {
  const ad = e instanceof Error ? e.name : 'bilinmeyen';
  return `istisna:${ISTISNA_AD.test(ad) ? ad : 'Error'}`;
}

interface Normal { sonuc: GovdeSonucu; neden?: string; ozet?: Record<string, number>; kiraci?: string }
function normallestir(d: unknown): Normal {
  const x = (d && typeof d === 'object' ? d : {}) as Partial<GovdeDonusu>;
  if (x.sonuc !== 'tamam' && x.sonuc !== 'atlandi' && x.sonuc !== 'hata') return { sonuc: 'hata', neden: 'adim-hatasi' };   // sözleşme ihlali
  let neden = nedenTemizle(x.neden);
  if (x.sonuc === 'hata' && !neden) neden = 'adim-hatasi';
  return { sonuc: x.sonuc, ...(neden ? { neden } : {}), ...(ozetTemizle(x.ozet) ? { ozet: ozetTemizle(x.ozet) } : {}),
    ...(typeof x.kiraci === 'string' && KIRACI.test(x.kiraci) ? { kiraci: x.kiraci } : {}) };
}

// ── Yazım ────────────────────────────────────────────────────────────────────────────────────
const SQL_BASLANGIC = `INSERT INTO docs (coll, id, data) VALUES ($1, $2, $3::jsonb)
  ON CONFLICT (coll, id) DO UPDATE SET data = EXCLUDED.data, updated_at = now() WHERE docs.data->>'sonuc' = 'kosuyor'`;
const SQL_BITIS = `INSERT INTO docs (coll, id, data) VALUES ($1, $2, $3::jsonb)
  ON CONFLICT (coll, id) DO UPDATE SET data = EXCLUDED.data, updated_at = now()`;

/** Yazar; sınırı dolarsa ya da hata verirse konsola yazar ve sayar. Asla fırlatmaz. */
async function yaz(ad: IsAdi, durum: IsDurumu, id: string, belge: Record<string, unknown>, sql: string): Promise<void> {
  let havuz: SqlCalistirici | null = null;
  try { havuz = bag?.getPgPool() ?? null; } catch { havuz = null; }
  if (!havuz) return;
  const sinir = bag?.yazimSinirMs ?? YAZIM_SINIRI_MS;
  let zamanlayici: ReturnType<typeof setTimeout> | undefined;
  const zaman = new Promise<'zaman'>(r => { zamanlayici = setTimeout(() => r('zaman'), sinir); });
  const p = havuz;
  try {
    const s = await Promise.race([(async () => { await p.query(sql, [ISKOSULARI_KOLEKSIYONU, id, JSON.stringify(belge)]); return 'ok' as const; })(), zaman]);
    if (s === 'zaman') { durum.yazilamayanKayit++; console.warn(`[isKosturucu] ${ad}: koşu kaydı ${sinir} ms içinde yazılamadı, terk edildi`); }
  } catch (e) {
    durum.yazilamayanKayit++;
    console.warn(`[isKosturucu] ${ad}: koşu kaydı yazılamadı:`, (e as Error)?.message ?? e);
  } finally {
    clearTimeout(zamanlayici);
  }
}

const kimlik = (ad: string, baslangic: number): string => `${ad}_${baslangic}_${String(randomInt(0, 10000)).padStart(4, '0')}`;

function bitisBelgesi(ad: IsAdi, baslangic: number, bitis: number, n: Normal): Record<string, unknown> {
  return { is: ad, baslangic: new Date(baslangic).toISOString(), bitis: new Date(bitis).toISOString(), sureMs: Math.max(0, bitis - baslangic),
    sonuc: n.sonuc, ...(n.neden ? { neden: n.neden } : {}), ...(n.ozet ? { ozet: n.ozet } : {}), ...(n.kiraci ? { kiraci: n.kiraci } : {}) };
}

/**
 * Zamanlayıcıya verilecek işlevi (`zamanla`nın `TaskFn`ine uyar) döndürür. Katalogda olmayan ad kurulurken HATA verir (sessiz yanlış kayıt olmaz).
 * Dönen işlev ASLA reddetmez.
 */
export function kosturucu(ad: IsAdi, govde: IsGovdesi): () => Promise<void> {
  if (!isTanimiVarMi(ad)) throw new Error(`kosturucu: iş katalogda yok: ${String(ad)}`);
  const veritabaniyaYazilir = isTanimi(ad).kayit === 'veritabani';
  return async () => {
    const surenKosu = suren.get(ad);
    if (surenKosu) {
      const t = simdiMs();
      if (t - surenKosu.baslangic <= isTanimi(ad).enUzunSureMs) {
        // Önceki koşu bitmedi: gövde ÇALIŞTIRILMAZ; bellek durumu (süren koşu) bozulmaz.
        if (veritabaniyaYazilir) {
          const sahte: IsDurumu = { baslangic: t, sonuc: 'atlandi', yazilamayanKayit: 0, ardisikHata: 0 };
          await yaz(ad, sahte, kimlik(ad, t), bitisBelgesi(ad, t, t, { sonuc: 'atlandi', neden: 'onceki-kosu-suruyor' }), SQL_BITIS);
          const d = durumlar.get(ad); if (d) d.yazilamayanKayit += sahte.yazilamayanKayit;
        }
        return;
      }
      // Süren koşu en uzun süreyi AŞTI (gövde hiç dönmüyor): kapı açılır, takılan koşu `hata` + `sure-asimi` ile kapanır, yeni koşu başlar.
      // Terk edilen gövde sonradan dönerse kendi bitiş kaydını yazar (yeni koşunun durumuna ve işaretine dokunmaz: aşağıda kimlik kontrolü).
      const takili = durumlar.get(ad);
      if (takili && takili.sonuc === 'kosuyor') {
        takili.bitis = t; takili.sureMs = Math.max(0, t - surenKosu.baslangic); takili.sonuc = 'hata'; takili.neden = 'sure-asimi'; takili.ardisikHata++;
      }
      suren.delete(ad);
      console.error(`[isKosturucu] ${ad}: koşu ${Math.round((t - surenKosu.baslangic) / 60_000)} dk sürdü (sınır ${Math.round(isTanimi(ad).enUzunSureMs / 60_000)} dk) — kapı açıldı`);
      if (veritabaniyaYazilir) {
        await yaz(ad, takili ?? { baslangic: surenKosu.baslangic, sonuc: 'hata', yazilamayanKayit: 0, ardisikHata: 0 }, surenKosu.id,
          bitisBelgesi(ad, surenKosu.baslangic, t, { sonuc: 'hata', neden: 'sure-asimi' }), SQL_BITIS);
      }
    }
    const baslangic = simdiMs();
    const id = kimlik(ad, baslangic);
    const onceki = durumlar.get(ad);
    const durum: IsDurumu = { baslangic, sonuc: 'kosuyor', yazilamayanKayit: onceki ? onceki.yazilamayanKayit : 0, ardisikHata: onceki ? onceki.ardisikHata : 0,
      ...(onceki?.sonTamamBitis !== undefined ? { sonTamamBitis: onceki.sonTamamBitis } : {}) };
    durumlar.set(ad, durum);
    suren.set(ad, { id, baslangic });
    // Başlangıç yazımı BEKLENMEZ (yalnız bitişte sınırlı beklenir).
    if (veritabaniyaYazilir) void yaz(ad, durum, id, { is: ad, baslangic: new Date(baslangic).toISOString(), sonuc: 'kosuyor' }, SQL_BASLANGIC);

    let n: Normal;
    try {
      n = normallestir(await govde());
    } catch (e) {
      n = { sonuc: 'hata', neden: istisnaNedeni(e) };
      console.error(`[isKosturucu] ${ad}: gövde fırlattı:`, e);
    }
    const bitis = simdiMs();
    // Terk edilmişse (`sure-asimi`yla kapandı, yerine yeni koşu geldi) bu `durum` artık bellek haritasında değildir: yalnız kendi nesnesi ve kaydı yazılır.
    durum.bitis = bitis; durum.sureMs = Math.max(0, bitis - baslangic); durum.sonuc = n.sonuc;
    if (n.neden) durum.neden = n.neden; else delete durum.neden;
    if (n.sonuc === 'hata') durum.ardisikHata++; else durum.ardisikHata = 0;
    if (n.sonuc === 'tamam') durum.sonTamamBitis = bitis;
    if (suren.get(ad)?.id === id) suren.delete(ad);   // işaret yalnız KENDİ kimliği duruyorsa silinir
    if (veritabaniyaYazilir) await yaz(ad, durum, id, bitisBelgesi(ad, baslangic, bitis, n), SQL_BITIS);
  };
}

/**
 * AÇILIŞ TARAMASI: bu süreçten ÖNCE başlamış `kosuyor` kayıtları (deploy, çökme) `hata` + `surec-yeniden-basladi` ile kapanır.
 * Bu süreçte başlamış kayda dokunulmaz. Havuz yoksa 0. ASLA reddetmez (açılışı durdurmaz). Kapatılan sayıyı döner.
 */
export async function yetimKosulariKapat(d: { havuz: SqlCalistirici | null; surecBaslangici: number; simdi?: () => number }): Promise<number> {
  if (!d.havuz) return 0;
  const simdi = (d.simdi ?? Date.now)();
  let kapatilan = 0;
  try {
    const { rows } = await d.havuz.query(
      "SELECT id, data FROM docs WHERE coll = $1 AND data->>'sonuc' = 'kosuyor' AND data->>'baslangic' < $2",
      [ISKOSULARI_KOLEKSIYONU, new Date(d.surecBaslangici).toISOString()]);
    for (const r of rows) {
      const v = (r.data ?? {}) as Record<string, unknown>;
      const b = Date.parse(String(v.baslangic ?? ''));
      const yeni = { ...v, sonuc: 'hata', neden: 'surec-yeniden-basladi', bitis: new Date(simdi).toISOString(), ...(Number.isFinite(b) ? { sureMs: Math.max(0, simdi - b) } : {}) };
      try {
        await d.havuz.query("UPDATE docs SET data = $3::jsonb, updated_at = now() WHERE coll = $1 AND id = $2 AND data->>'sonuc' = 'kosuyor'",
          [ISKOSULARI_KOLEKSIYONU, String(r.id), JSON.stringify(yeni)]);
        kapatilan++;
      } catch (e) { console.error(`[isKosturucu] açılış taraması: ${String(r.id)} kapatılamadı:`, (e as Error)?.message ?? e); }
    }
  } catch (e) {
    console.error('[isKosturucu] açılış taraması: koşu kayıtları okunamadı:', (e as Error)?.message ?? e);
    return kapatilan;
  }
  if (kapatilan) console.warn(`[isKosturucu] açılış taraması: ${kapatilan} yarım kalan koşu kapatıldı`);
  return kapatilan;
}

/**
 * AÇILIŞ KAYDI (D1-b): katalogdaki ETKİN ve veritabanına yazan her iş için `kuruldu_<is>` kimlikli TEK kayıt (`sonuc: 'kuruldu'`,
 * `baslangic` = o an). Varsa DOKUNULMAZ (ilk etkinleşme zamanı korunur). Bekçi, hiç `tamam` kaydı olmayan işin sessizliğini bu
 * zamandan ölçer; kayıt «son kayıt» / «biten koşu» sayılmaz, saklama silmesinden muaftır, yetim taraması dokunmaz. Disk nöbetçisi
 * için yazılmaz. ASLA reddetmez (açılışı durdurmaz); yazılamazsa konsola yazar. Yazılan kayıt sayısını döner.
 */
export async function kuruluKayitlariYaz(d: { havuz: SqlCalistirici | null; simdi?: () => number; etkinMi?: (ad: IsAdi) => boolean }): Promise<number> {
  if (!d.havuz) return 0;
  const an = new Date((d.simdi ?? Date.now)()).toISOString();
  let yazilan = 0;
  for (const t of IS_KATALOGU) {
    if (t.kayit !== 'veritabani' || !(d.etkinMi ?? ((ad: IsAdi) => isTanimi(ad).etkin()))(t.ad)) continue;
    try {
      const { rows } = await d.havuz.query(
        `INSERT INTO docs (coll, id, data) VALUES ($1, $2, $3::jsonb) ON CONFLICT (coll, id) DO NOTHING RETURNING id`,
        [ISKOSULARI_KOLEKSIYONU, `kuruldu_${t.ad}`, JSON.stringify({ is: t.ad, baslangic: an, sonuc: 'kuruldu' })]);
      if (rows.length) yazilan++;
    } catch (e) { console.error(`[isKosturucu] kuruldu kaydı yazılamadı (${t.ad}):`, (e as Error)?.message ?? e); }
  }
  return yazilan;
}
