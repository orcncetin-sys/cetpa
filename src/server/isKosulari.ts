/**
 * isKosulari.ts — `isKosulari` koşu kayıtlarının SAF okuyucusu ve zamanlanmış işlerin değerlendirmesi (YY-1.2, K5 / K6'nın tüketeceği).
 *
 * Bu modül bekçiye ve ops ucuna BAĞLI DEĞİLDİR (sonraki parçalar çağırır); yan etkisi yoktur: hiçbir şey yazmaz, silmez.
 *
 * OKUMA: havuzdan az sayıda, sınırlı SQL ile — iş başına son kayıt, son `tamam`, son iki biten koşu ve tablodaki en eski kaydın zamanı.
 * Koleksiyonun tamamı çekilmez (aktarılan satır sayısı en çok iş sayısı × 2). Disk nöbetçisinin kaydı veritabanında olmadığından
 * koşturucunun belleğinden gelir (`bellek` parametresi).
 *  • «Son kayıt» ve «biten koşu»dan `onceki-kosu-suruyor` atlamaları ÇIKARILIR: takılı bir `kosuyor` satırı, sonraki tetiklerin
 *    bıraktığı atlama kayıtlarıyla maskelenmesin.
 *  • «Biten koşu» = `tamam` | `hata` | `atlandi` (`kosuyor` hariç). Araya giren `atlandi` ardışık hata zincirini KIRAR: bilinen kalıcı
 *    atlama (ör. kiracı belirsiz) hatayla karışıp sürekli kırmızı üretmesin.
 *
 * DEĞERLENDİRME (zaman `simdi: () => number` ile verilir): katalogdaki her iş için
 *  (a) son `tamam` en uzun sessizlikten eskiyse kırmızı; hiç `tamam` yoksa sessizlik işin KENDİ KALICI çıpasından ölçülür: `kuruldu_<is>`
 *      kaydının (açılışta yazılır, bkz. `kuruluKayitlariYaz`) ile son `mikro-kimligi-yok` / `kiraci-belirsiz` atlamasının geç olanı; ikisi
 *      de yoksa işin en eski kaydı (süreç başlangıcı DEĞİL: her yayın sayacı sıfırlardı; yalnız veritabanına yazmayan disk nöbetçisinde
 *      çıpa süreç başlangıcıdır). Çıpadan beri en uzun sessizlik dolmadıysa «henüz koşmadı» (sağlıklı); işin hiç kaydı yoksa da öyle;
 *  (b) işin SON kaydı `kosuyor` ve en uzun süreyi aşmışsa kırmızı (daha eski `kosuyor` kayıtları sayılmaz);
 *  (c) biten son iki koşu da `hata` ise kırmızı. Tek `hata` ayrıntıda görünür, kırmızı yapmaz.
 * Etkin olmayan iş (bayrağı kapalı) ve Mikro kimliği yokken üç Mikro işi «beklenmiyor» yazılır.
 */
import type { SqlCalistirici } from './bakimKilidi.js';
import { IS_KATALOGU, type IsAdi } from './isKatalogu.js';
import type { IsDurumu } from './isKosturucu.js';

const KOLEKSIYON = 'isKosulari';

export interface KosuKaydi {
  id: string;
  is: string;
  baslangic: string;
  bitis?: string;
  sureMs?: number;
  sonuc: 'kosuyor' | 'tamam' | 'atlandi' | 'hata';
  neden?: string;
  ozet?: Record<string, number>;
}
export interface IsKayitOzeti {
  /** En yeni kayıt (`onceki-kosu-suruyor` atlamaları ve `kuruldu` kaydı hariç). */
  son: KosuKaydi | null;
  sonTamam: KosuKaydi | null;
  /** Biten son iki koşu, en yeni önce. */
  sonBitenler: KosuKaydi[];
  /** `kuruldu_<is>` kaydının zamanı (iş açılışta ilk kez etkin görüldü); yoksa null. */
  kuruldu: string | null;
  /** «O an beklenmiyordu» anlamına gelen son atlamanın (`mikro-kimligi-yok`, `kiraci-belirsiz`) zamanı; yoksa null. */
  sonBeklenmeyen: string | null;
  /** İşin KENDİ en eski kaydı (`kuruldu` hariç); yoksa null. */
  enEski: string | null;
}
export interface KosuOkumasi {
  isler: Record<string, IsKayitOzeti>;
}

// Okuma savunması: kayda yalnız koşturucunun yazdığı biçim girer; bunun dışındaki değer (elle yazılmış serbest metin dâhil)
// okuyucudan çıkmaz — bekçi ayrıntısına ve ops yanıtına sızamaz.
const NEDEN_BICIMI = /^[A-Za-z0-9:_-]{1,60}$/;
const OZET_ANAHTARI = /^[A-Za-z][A-Za-z0-9]{0,31}$/;
function temizOzet(v: unknown): Record<string, number> | undefined {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return undefined;
  const t: Record<string, number> = {};
  for (const [a, d] of Object.entries(v)) if (OZET_ANAHTARI.test(a) && typeof d === 'number' && Number.isInteger(d)) t[a] = d;
  return Object.keys(t).length ? t : undefined;
}

function kayda(r: Record<string, unknown>): KosuKaydi | null {
  const d = (r.data ?? {}) as Record<string, unknown>;
  if (typeof d.is !== 'string' || typeof d.baslangic !== 'string') return null;
  const sonuc = d.sonuc;
  if (sonuc !== 'kosuyor' && sonuc !== 'tamam' && sonuc !== 'atlandi' && sonuc !== 'hata') return null;
  return {
    id: String(r.id), is: d.is, baslangic: d.baslangic, sonuc,
    ...(typeof d.bitis === 'string' ? { bitis: d.bitis } : {}),
    ...(typeof d.sureMs === 'number' ? { sureMs: d.sureMs } : {}),
    ...(typeof d.neden === 'string' && NEDEN_BICIMI.test(d.neden) ? { neden: d.neden } : {}),
    ...(temizOzet(d.ozet) ? { ozet: temizOzet(d.ozet) } : {}),
  };
}

const ATLAMA_HARIC = "COALESCE(data->>'neden', '') <> 'onceki-kosu-suruyor'";
const KURULDU_HARIC = "COALESCE(data->>'sonuc', '') <> 'kuruldu'";
const KENDI_HARIC = '($2::text IS NULL OR id <> $2)';

/** `haricId`: bekçinin KENDİ süren koşusunun kayıt kimliği (`suankiKosuId('bekci')`); okumadan çıkarılır. */
export async function kosulariOku(havuz: SqlCalistirici, secenek: { haricId?: string | null } = {}): Promise<KosuOkumasi> {
  const p = [KOLEKSIYON, secenek.haricId ?? null];
  const son = await havuz.query(
    `SELECT DISTINCT ON (data->>'is') id, data FROM docs WHERE coll = $1 AND ${KENDI_HARIC} AND ${ATLAMA_HARIC} AND ${KURULDU_HARIC} AND data ? 'is'
     ORDER BY data->>'is', data->>'baslangic' DESC`, p);
  const tamam = await havuz.query(
    `SELECT DISTINCT ON (data->>'is') id, data FROM docs WHERE coll = $1 AND ${KENDI_HARIC} AND data->>'sonuc' = 'tamam' AND data ? 'is'
     ORDER BY data->>'is', data->>'baslangic' DESC`, p);
  const biten = await havuz.query(
    `SELECT id, data FROM (
       SELECT id, data, row_number() OVER (PARTITION BY data->>'is' ORDER BY data->>'baslangic' DESC) AS sira
       FROM docs WHERE coll = $1 AND ${KENDI_HARIC} AND ${ATLAMA_HARIC} AND data->>'sonuc' IN ('tamam', 'hata', 'atlandi') AND data ? 'is'
     ) t WHERE sira <= 2 ORDER BY data->>'is', sira`, p);
  // Çıpa girdileri işin KENDİ kayıtlarından (tablonun genel en eski kaydı artık kullanılmaz).
  const cipa = await havuz.query(
    `SELECT data->>'is' AS is,
            min(data->>'baslangic') FILTER (WHERE ${KURULDU_HARIC}) AS en_eski,
            max(data->>'baslangic') FILTER (WHERE data->>'neden' IN ('mikro-kimligi-yok', 'kiraci-belirsiz')) AS son_beklenmeyen,
            max(data->>'baslangic') FILTER (WHERE data->>'sonuc' = 'kuruldu') AS kuruldu
     FROM docs WHERE coll = $1 AND ${KENDI_HARIC} AND data ? 'is' GROUP BY data->>'is'`, p);

  const isler: Record<string, IsKayitOzeti> = {};
  const al = (ad: string): IsKayitOzeti => (isler[ad] ??= { son: null, sonTamam: null, sonBitenler: [], kuruldu: null, sonBeklenmeyen: null, enEski: null });
  for (const r of son.rows) { const k = kayda(r); if (k) al(k.is).son = k; }
  for (const r of tamam.rows) { const k = kayda(r); if (k) al(k.is).sonTamam = k; }
  for (const r of biten.rows) { const k = kayda(r); if (k) al(k.is).sonBitenler.push(k); }
  const zamanMi = (v: unknown): string | null => (typeof v === 'string' ? v : null);
  for (const r of cipa.rows) {
    if (typeof r.is !== 'string') continue;
    const o = al(r.is);
    o.enEski = zamanMi(r.en_eski); o.sonBeklenmeyen = zamanMi(r.son_beklenmeyen); o.kuruldu = zamanMi(r.kuruldu);
  }
  return { isler };
}

// ── Değerlendirme ────────────────────────────────────────────────────────────────────────────
export type IsDurumEtiketi = 'saglikli' | 'kirmizi' | 'beklenmiyor' | 'henuz-kosmadi';
export interface IsDegerlendirmesi {
  is: IsAdi;
  durum: IsDurumEtiketi;
  /** `kirmizi` dışındaki her durum true. */
  ok: boolean;
  /** İnsan okuyacağı tek satır: ad, son başarılı koşu, son sonuç, neden kodu, sayaçlar (yalnız kodlar ve tam sayılar). */
  detay: string;
}
export interface DegerlendirmeGirdisi {
  okuma: KosuOkumasi;
  /** Veritabanına yazmayan işlerin (disk nöbetçisi) bellek durumu: `isDurumlari()`. */
  bellek: Record<string, IsDurumu>;
  simdi: () => number;
  /** Verilmezse katalogdaki bugünkü bayrak koşulu. */
  etkinMi?: (ad: IsAdi) => boolean;
  mikroKimligiVar: boolean;
  /** Yalnız veritabanına yazmayan işte çıpa olarak kullanılır. */
  surecBaslangici: number;
}

function sure(ms: number): string {
  const dk = Math.round(ms / 60_000);
  if (dk < 120) return `${dk} dk`;
  const sa = Math.round(dk / 60);
  return sa < 72 ? `${sa} sa` : `${Math.round(sa / 24)} gün`;
}
const zaman = (ms: number | undefined): string => (ms === undefined || !Number.isFinite(ms) ? 'yok' : new Date(ms).toISOString());

export function zamanliIsleriDegerlendir(g: DegerlendirmeGirdisi): { ok: boolean; isler: IsDegerlendirmesi[] } {
  const simdi = g.simdi();
  const isler: IsDegerlendirmesi[] = IS_KATALOGU.map((t): IsDegerlendirmesi => {
    const etkin = (g.etkinMi ?? ((ad: IsAdi) => IS_KATALOGU.find(i => i.ad === ad)!.etkin()))(t.ad);
    if (!etkin) return { is: t.ad, durum: 'beklenmiyor', ok: true, detay: `${t.ad}: beklenmiyor (bayrak kapalı)` };
    if (t.mikro && !g.mikroKimligiVar) return { is: t.ad, durum: 'beklenmiyor', ok: true, detay: `${t.ad}: beklenmiyor (Mikro kimliği yok)` };

    // İki kaynağı (veritabanı / bellek) tek görünüme indir.
    let sonSonuc: string | undefined; let sonNeden: string | undefined; let sonBaslangic: number | undefined; let ozet: Record<string, number> | undefined;
    let sonTamamMs: number | undefined; let ardisikHata = 0; let cipa: number | null;
    if (t.kayit === 'bellek') {
      const d = g.bellek[t.ad];
      sonSonuc = d?.sonuc; sonNeden = d?.neden; sonBaslangic = d?.baslangic; sonTamamMs = d?.sonTamamBitis; if (d) ardisikHata = d.ardisikHata;
      cipa = g.surecBaslangici;
    } else {
      const k = g.okuma.isler[t.ad];
      sonSonuc = k?.son?.sonuc; sonNeden = k?.son?.neden; ozet = k?.son?.ozet;
      sonBaslangic = k?.son ? Date.parse(k.son.baslangic) : undefined;
      sonTamamMs = k?.sonTamam ? Date.parse(k.sonTamam.bitis ?? k.sonTamam.baslangic) : undefined;
      for (const b of k?.sonBitenler ?? []) { if (b.sonuc === 'hata') ardisikHata++; else break; }
      // Çıpa işin KENDİ kayıtlarından: `kuruldu` ile son «beklenmiyordu» atlamasının geç olanı; ikisi de yoksa işin en eski kaydı.
      const gecerli = [k?.kuruldu, k?.sonBeklenmeyen].map(z => (z ? Date.parse(z) : NaN)).filter(Number.isFinite);
      const enEski = k?.enEski ? Date.parse(k.enEski) : NaN;
      cipa = gecerli.length ? Math.max(...gecerli) : Number.isFinite(enEski) ? enEski : null;
    }

    const kirmizi: string[] = [];
    let henuz = false;
    if (sonTamamMs !== undefined && Number.isFinite(sonTamamMs)) {
      if (simdi - sonTamamMs > t.enUzunSessizlikMs) kirmizi.push(`son başarılı koşu ${sure(simdi - sonTamamMs)} önce (sınır ${sure(t.enUzunSessizlikMs)})`);
    } else if (cipa !== null && Number.isFinite(cipa)) {
      if (simdi - cipa > t.enUzunSessizlikMs) kirmizi.push(`hiç başarılı koşu yok; izlemenin başlangıcından beri ${sure(simdi - cipa)} (sınır ${sure(t.enUzunSessizlikMs)})`);
      else henuz = true;
    } else henuz = true;
    if (sonSonuc === 'kosuyor' && sonBaslangic !== undefined && simdi - sonBaslangic > t.enUzunSureMs) kirmizi.push(`koşu ${sure(simdi - sonBaslangic)}dir sürüyor (sınır ${sure(t.enUzunSureMs)})`);
    if (ardisikHata >= 2) kirmizi.push('biten son iki koşu da hata');

    const parcalar = [`son başarılı: ${zaman(sonTamamMs)}`, `son sonuç: ${sonSonuc ?? 'yok'}${sonNeden ? ` (${sonNeden})` : ''}`];
    if (ozet) parcalar.push(`sayaçlar: ${Object.entries(ozet).map(([a, v]) => `${a}=${v}`).join(', ')}`);
    if (kirmizi.length) return { is: t.ad, durum: 'kirmizi', ok: false, detay: `${t.ad}: KIRMIZI — ${kirmizi.join('; ')}; ${parcalar.join('; ')}` };
    if (henuz) return { is: t.ad, durum: 'henuz-kosmadi', ok: true, detay: `${t.ad}: henüz koşmadı; ${parcalar.join('; ')}` };
    return { is: t.ad, durum: 'saglikli', ok: true, detay: `${t.ad}: ${parcalar.join('; ')}` };
  });
  return { ok: isler.every(i => i.ok), isler };
}

// ── Ops ucu (K6) ─────────────────────────────────────────────────────────────────────────────
export interface ZamanliIsOzeti {
  etkin: boolean;
  sonuc: IsDurumu['sonuc'] | null;
  baslangic: string | null;
  sureMs: number | null;
  neden: string | null;
  ozet: Record<string, number> | null;
  sonTamam: string | null;
}
const isoya = (ms: number | undefined): string | null => (ms === undefined || !Number.isFinite(ms) ? null : new Date(ms).toISOString());

/** `GET /api/ops/summary` → `zamanliIsler`: katalogdaki her iş için son koşunun özeti (saf; iş verisi içermez: yalnız kod ve sayaç). */
export function zamanliIslerBlogu(okuma: KosuOkumasi, bellek: Record<string, IsDurumu>): Record<IsAdi, ZamanliIsOzeti> {
  const blok = {} as Record<IsAdi, ZamanliIsOzeti>;
  for (const t of IS_KATALOGU) {
    if (t.kayit === 'bellek') {
      const d = bellek[t.ad];
      blok[t.ad] = {
        etkin: t.etkin(), sonuc: d?.sonuc ?? null, baslangic: isoya(d?.baslangic), sureMs: d?.sureMs ?? null,
        neden: d?.neden ?? null, ozet: null, sonTamam: isoya(d?.sonTamamBitis),
      };
      continue;
    }
    const k = okuma.isler[t.ad];
    blok[t.ad] = {
      etkin: t.etkin(), sonuc: k?.son?.sonuc ?? null, baslangic: k?.son?.baslangic ?? null, sureMs: k?.son?.sureMs ?? null,
      neden: k?.son?.neden ?? null, ozet: k?.son?.ozet ?? null, sonTamam: k?.sonTamam ? (k.sonTamam.bitis ?? k.sonTamam.baslangic) : null,
    };
  }
  return blok;
}
