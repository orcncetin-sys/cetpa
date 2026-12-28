/**
 * hizDeposu.ts — sunucu hız tabanının kalıcılığı: günlük toplamlı histogram tablosu, bellekteki sayaçların toplu yazımı ve
 * ops özetinin okuması. Havuz parametreyle gelir. «Tablo yok» durumu açılış bayrağından değil, hata kodundan (`42P01`) türetilir.
 */
import type { SqlCalistirici } from './bakimKilidi.js';
import {
  KOVA_SAYISI, KOVA_SURUMU, SONUC_4XX, SONUC_5XX, SONUC_KOPAN, hizSayaci, yuzdelik, type HizSatiri, type HizSinifi,
} from './hizSayaci.js';
import { isGunu } from './zamanla.js';

/** `kaynak`: bu tabloya sunucu `'sunucu'` yazar; `surum` = `KOVA_SURUMU` (farklı sürümler toplanmaz). */
export const HIZ_TABLOSU_DDL = `CREATE TABLE IF NOT EXISTS hiz_sayaclari (
  gun date NOT NULL, kaynak text NOT NULL, surum smallint NOT NULL, sinif text NOT NULL, etiket text NOT NULL,
  kova smallint NOT NULL, adet bigint NOT NULL,
  PRIMARY KEY (gun, kaynak, surum, sinif, etiket, kova)
)`;

const KAYNAK = 'sunucu';
const tabloYok = (e: unknown): boolean => (e as { code?: unknown } | null)?.code === '42P01';

/**
 * Satırları TEK deyimle ekler; aynı anahtar toplanır. Satırlar anahtar başına tekil olmalıdır (`bosalt()` öyle döner):
 * aynı çağrıda çift anahtar hata verir. Hata durumunda fırlatır.
 */
export async function hizYaz(havuz: SqlCalistirici, gun: string, satirlar: readonly HizSatiri[]): Promise<void> {
  await havuz.query(
    `INSERT INTO hiz_sayaclari (gun, kaynak, surum, sinif, etiket, kova, adet)
     SELECT * FROM unnest($1::date[], $2::text[], $3::smallint[], $4::text[], $5::text[], $6::smallint[], $7::bigint[])
     ON CONFLICT (gun, kaynak, surum, sinif, etiket, kova) DO UPDATE SET adet = hiz_sayaclari.adet + EXCLUDED.adet`,
    [
      satirlar.map(() => gun), satirlar.map(() => KAYNAK), satirlar.map(() => KOVA_SURUMU),
      satirlar.map(s => s.sinif), satirlar.map(s => s.etiket), satirlar.map(s => s.kova), satirlar.map(s => s.adet),
    ],
  );
}

const UYARI_ARALIGI_MS = 10 * 60_000;
let sonUyari: { hata: string; an: number } | null = null;

/**
 * Bellekteki sayaçları tabloya ekler. Fırlatmaz: yazım düşerse sayılar belleğe geri konur ve sonraki turda yazılır.
 * Ardışık aynı hata en çok 10 dakikada bir uyarı satırı yazar.
 */
export async function hizBosaltVeYaz(havuz: SqlCalistirici): Promise<void> {
  const satirlar = hizSayaci.bosalt();
  if (satirlar.length === 0) return;
  try {
    await hizYaz(havuz, isGunu(), satirlar);
    sonUyari = null;
  } catch (e) {
    hizSayaci.geriKoy(satirlar);
    const kod = (e as { code?: unknown } | null)?.code;
    const hata = typeof kod === 'string' ? kod : String((e as Error | null)?.message);
    const an = Date.now();
    if (sonUyari?.hata !== hata || an - sonUyari.an >= UYARI_ARALIGI_MS) {
      sonUyari = { hata, an };
      console.warn(`[hiz] sayaçlar yazılamadı, bellekte tutuluyor (${hata})`);
    }
  }
}

// ── Okuma (ops özeti) ────────────────────────────────────────────────────────
export interface HizOlcusu {
  /** Yalnız başarılı (durum < 400) örnek sayısı; toplam = n + hata4 + hata5 + kopan. */
  n: number; p50: number | null; p95: number | null; hata4: number; hata5: number; kopan: number;
}
export interface HizOzeti {
  kovaSurumu: number;
  pencere: { ilkGun: string; sonGun: string; orneklenenGun: number };
  siniflar: Partial<Record<HizSinifi, HizOlcusu>>;
  bugun: Partial<Record<HizSinifi, HizOlcusu>>;
  gunluk: Partial<Record<HizSinifi, Array<{ gun: string; n: number; p50: number | null; p95: number | null }>>>;
  etiketler: Array<{ sinif: HizSinifi; etiket: string } & HizOlcusu>;
  bellek: { anahtar: number; atilan: number };
}

const PENCERE_GUN = 7;
const GUNLUK_GUN = 14;
const ETIKET_SAYISI = 30;

/** Kapalı sınıf kümesi; `Record` sayesinde yeni sınıf burada unutulursa derlenmez. */
const SINIFLAR: Record<HizSinifi, true> = {
  'db-okuma': true, 'db-yazma': true, sistem: true, oturum: true, okuma: true, 'toplu-is': true, 'dis-sistem': true,
  'okuyan-post': true, 'ic-yazma': true, eslesmedi: true,
};
const sinifMi = (d: unknown): d is HizSinifi => typeof d === 'string' && Object.hasOwn(SINIFLAR, d);

/** Sürücü büyük tam sayıyı dize döndürür. `null` / boş dize sayı DEĞİLDİR (`Number` onları 0 yapardı). */
const sayi = (d: unknown): number => (typeof d === 'number' || (typeof d === 'string' && d !== '') ? Number(d) : NaN);

interface Satir { gun: string; sinif: HizSinifi; etiket: string; kova: number; adet: number }

/** Yalnız beyaz listeli alanlar geçer; uymayan satır `null` (atlanır). */
function satirCoz(ham: Record<string, unknown>): Satir | null {
  const { gun, sinif, etiket } = ham;
  const kova = sayi(ham.kova);
  const adet = sayi(ham.adet);
  if (typeof gun !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(gun) || !sinifMi(sinif) || typeof etiket !== 'string') return null;
  const ozelKod = kova === SONUC_4XX || kova === SONUC_5XX || kova === SONUC_KOPAN;
  if (!Number.isInteger(kova) || !(ozelKod || (kova >= 0 && kova < KOVA_SAYISI)) || !Number.isFinite(adet)) return null;
  return { gun, sinif, etiket, kova, adet };
}

interface Toplam { kovalar: Map<number, number>; hata4: number; hata5: number; kopan: number }

function ekle<K>(harita: Map<K, Toplam>, anahtar: K, { kova, adet }: Satir): void {
  let t = harita.get(anahtar);
  if (!t) harita.set(anahtar, (t = { kovalar: new Map(), hata4: 0, hata5: 0, kopan: 0 }));
  if (kova === SONUC_4XX) t.hata4 += adet;
  else if (kova === SONUC_5XX) t.hata5 += adet;
  else if (kova === SONUC_KOPAN) t.kopan += adet;
  else {
    const onceki = t.kovalar.get(kova);
    t.kovalar.set(kova, onceki === undefined ? adet : onceki + adet);
  }
}

function olcu({ kovalar, hata4, hata5, kopan }: Toplam): HizOlcusu {
  const n = [...kovalar.values()].reduce((a, b) => a + b, 0);
  return { n, p50: yuzdelik(kovalar, 0.5), p95: yuzdelik(kovalar, 0.95), hata4, hata5, kopan };
}

const siniflaraCevir = (harita: Map<HizSinifi, Toplam>): Partial<Record<HizSinifi, HizOlcusu>> =>
  Object.fromEntries([...harita].map(([sinif, t]) => [sinif, olcu(t)]));

/** `YYYY-MM-DD` gününden `n` gün öncesi (takvim hesabı UTC'de: saat dilimi kayması olmaz). */
const gunOnce = (gun: string, n: number): string => new Date(Date.parse(`${gun}T00:00:00Z`) - n * 86_400_000).toISOString().slice(0, 10);

/**
 * Ops özetinin `hiz` bloğu: yalnız türetilmiş sayılar (ham kova yok). Pencere = bugünden önceki 7 İstanbul günü.
 * Tablo yoksa `{ hata: 'tablo-yok' }`; öteki hatalar fırlatılır (çağıran `null` yazar).
 */
export async function hizOzetiOku(havuz: SqlCalistirici, simdi: Date): Promise<HizOzeti | { hata: 'tablo-yok' }> {
  const bugun = isGunu(simdi);
  const ilkGun = gunOnce(bugun, PENCERE_GUN);
  const sonGun = gunOnce(bugun, 1);
  const gunlukIlk = gunOnce(bugun, GUNLUK_GUN);

  let hamSatirlar: Array<Record<string, unknown>>;
  try {
    // `gun::text`: sürücü `date` sütununu yerel gece yarısına çevirir ve gün kayar.
    ({ rows: hamSatirlar } = await havuz.query(
      `SELECT gun::text AS gun, sinif, etiket, kova, sum(adet)::bigint AS adet
         FROM hiz_sayaclari
        WHERE kaynak = 'sunucu' AND surum = $1 AND gun >= $2::date AND gun <= $3::date
        GROUP BY hiz_sayaclari.gun, sinif, etiket, kova`,
      [KOVA_SURUMU, gunlukIlk, bugun],
    ));
  } catch (e) {
    if (tabloYok(e)) return { hata: 'tablo-yok' };
    throw e;
  }

  const pencere = new Map<HizSinifi, Toplam>();
  const bugunku = new Map<HizSinifi, Toplam>();
  const gunler = new Map<HizSinifi, Map<string, Toplam>>();
  const etiketler = new Map<string, Map<HizSinifi, Toplam>>();
  const yazmaGunleri = new Set<string>();
  for (const ham of hamSatirlar) {
    const s = satirCoz(ham);
    if (!s || s.gun < gunlukIlk || s.gun > bugun) continue;
    if (s.gun === bugun) { ekle(bugunku, s.sinif, s); continue; }
    let gunHaritasi = gunler.get(s.sinif);
    if (!gunHaritasi) gunler.set(s.sinif, (gunHaritasi = new Map()));
    ekle(gunHaritasi, s.gun, s);
    if (s.gun < ilkGun) continue;
    ekle(pencere, s.sinif, s);
    let sinifHaritasi = etiketler.get(s.etiket);
    if (!sinifHaritasi) etiketler.set(s.etiket, (sinifHaritasi = new Map()));
    ekle(sinifHaritasi, s.sinif, s);
    // Yalnız başarılı bir yazma örneği günü «örnekli» yapar (sağlık yoklaması ya da hata yapmaz).
    if ((s.sinif === 'db-yazma' || s.sinif === 'ic-yazma') && s.kova >= 0 && s.adet > 0) yazmaGunleri.add(s.gun);
  }

  const toplamAdet = (o: HizOlcusu): number => o.n + o.hata4 + o.hata5 + o.kopan;
  return {
    kovaSurumu: KOVA_SURUMU,
    pencere: { ilkGun, sonGun, orneklenenGun: yazmaGunleri.size },
    siniflar: siniflaraCevir(pencere),
    bugun: siniflaraCevir(bugunku),
    gunluk: Object.fromEntries([...gunler].map(([sinif, harita]) => [
      sinif,
      [...harita].sort(([a], [b]) => a.localeCompare(b)).map(([gun, t]) => {
        const { n, p50, p95 } = olcu(t);
        return { gun, n, p50, p95 };
      }),
    ])),
    etiketler: [...etiketler]
      .flatMap(([etiket, harita]) => [...harita].map(([sinif, t]) => ({ sinif, etiket, ...olcu(t) })))
      .sort((a, b) => toplamAdet(b) - toplamAdet(a) || a.etiket.localeCompare(b.etiket))
      .slice(0, ETIKET_SAYISI),
    bellek: { anahtar: hizSayaci.anahtarSayisi, atilan: hizSayaci.atilan },
  };
}
