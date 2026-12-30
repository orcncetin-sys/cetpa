/**
 * ekstreHareket.ts — banka hareketlerinin saf hesapları (ekstreden beslenen `bankTransactions`). Test: ekstreHareket.test.ts.
 *
 * Para karşılaştırmaları KURUŞ tam sayısıyla yapılır; bir satırın işlem ÖNCESİ bakiyesi de tam sayıda hesaplanır
 * (kayan nokta çıkarması yok). Bilinmeyen tutar ya da bakiye 0 sayılmaz: sonuç `null` / «bilinmiyor».
 *
 * EKSTRE SATIRI = `source: 'import'` ve `balance`'ı sonlu satır. Kapsam ve tarihteki bakiye yalnız bunlardan çıkar.
 */

import { paraYaz } from '../currency';

/** Yapısal girdi: DB'den gelen belge doğrulanmadığı için alanlar `unknown`. */
export interface EkstreHareketGirdisi {
  id?: unknown;
  date?: unknown;
  type?: unknown;
  amount?: unknown;
  balance?: unknown;
  daySeq?: unknown;
  source?: unknown;
  importBatch?: unknown;
}

export interface GunSiniri { bas: number | null; son: number | null }

export interface EksikDonem { onceki: string; sonraki: string }

export interface EkstreKapsami {
  adet: number;
  ilkTarih: string | null;
  sonTarih: string | null;
  sonBakiye: number | null;
  eksikDonemler: EksikDonem[];
}

export type TarihtekiBakiye =
  | { durum: 'oncesi' }
  | { durum: 'biliniyor'; bakiye: number; sonHareket: string }
  | { durum: 'eksik-donem'; onceki: string; sonraki: string }
  | { durum: 'bilinmiyor' };

/** TL → kuruş tam sayısı. */
export const kurus = (x: number): number => Math.round(x * 100);

const sonlu = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);
const tarihi = (h: EkstreHareketGirdisi): string => (typeof h.date === 'string' ? h.date : '');
const sirasi = (h: EkstreHareketGirdisi): number | null =>
  typeof h.daySeq === 'number' && Number.isInteger(h.daySeq) ? h.daySeq : null;

/** Borç eksi, alacak artı; tutar ya da tür bilinmiyorsa `null`. Mutlak yazılmış (Mikro) ve işaretli (ekstre) satır aynı sonucu verir. */
export function isaretliTutar(h: EkstreHareketGirdisi): number | null {
  if (!sonlu(h.amount)) return null;
  if (h.type === 'debit') return -Math.abs(h.amount);
  if (h.type === 'credit') return Math.abs(h.amount);
  return null;
}

/** Ekrana tutar: para birimi yoksa birimsiz iki ondalıklı sayı ('TRY' VARSAYILMAZ); sayı değilse '—'. */
export function tutarMetni(v: unknown, birim: string | undefined): string {
  if (!sonlu(v)) return '—';
  return birim ? paraYaz(v, { birim }) : v.toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/** Bir satırın «öncesi → sonrası» bağlantısı (kuruş). */
interface Baglanti { once: number; sonra: number; sira: number | null }

const BILINMIYOR: GunSiniri = { bas: null, son: null };
const sinir = (bas: number, son: number): GunSiniri => ({ bas: bas / 100, son: son / 100 });

/** Bağlantılar yönsüz bakıldığında tek parça mı. */
function tekParca(baglantilar: Baglanti[]): boolean {
  const komsu = new Map<number, number[]>();
  const ekle = (a: number, b: number) => {
    const liste = komsu.get(a);
    if (liste) liste.push(b);
    else komsu.set(a, [b]);
  };
  for (const b of baglantilar) {
    ekle(b.once, b.sonra);
    ekle(b.sonra, b.once);
  }
  const gorulen = new Set<number>();
  const kuyruk = [baglantilar[0].once];
  for (let v = kuyruk.pop(); v !== undefined; v = kuyruk.pop()) {
    if (gorulen.has(v)) continue;
    gorulen.add(v);
    kuyruk.push(...(komsu.get(v) ?? []));
  }
  return gorulen.size === komsu.size;
}

/** Tek hesabın tek gününün açılış ve kapanış bakiyesi. İkisi birlikte bilinir ya da birlikte `null` olur. */
export function gunSinirlari(gunSatirlari: readonly EkstreHareketGirdisi[]): GunSiniri {
  const baglantilar: Baglanti[] = [];
  for (const h of gunSatirlari) {
    const tutar = isaretliTutar(h);
    if (tutar === null || !sonlu(h.balance)) continue;
    const sonra = kurus(h.balance);
    baglantilar.push({ once: sonra - kurus(tutar), sonra, sira: sirasi(h) });
  }
  if (baglantilar.length === 0) return BILINMIYOR;

  // 1. SIRA YOLU: sıra biliniyorsa TEK yetkilidir; zincir tutmuyorsa gün eksiktir (bağlantı yolu DENENMEZ).
  const siralar = new Set(baglantilar.map(b => b.sira));
  if (!siralar.has(null) && siralar.size === baglantilar.length) {
    const dizi = [...baglantilar].sort((a, b) => Number(a.sira) - Number(b.sira));
    const tutuyor = dizi.every((b, i) => i === 0 || b.once === dizi[i - 1].sonra);
    return tutuyor ? sinir(dizi[0].once, dizi[dizi.length - 1].sonra) : BILINMIYOR;
  }

  // 2. BAĞLANTI YOLU: tek açılış (çıkan = giren + 1), tek kapanış (giren = çıkan + 1), öbür değerler dengede, tek parça.
  const fark = new Map<number, number>(); // çıkan − giren
  const say = (deger: number, adim: 1 | -1) => {
    const onceki = fark.get(deger);
    fark.set(deger, onceki === undefined ? adim : onceki + adim);
  };
  for (const b of baglantilar) {
    say(b.once, 1);
    say(b.sonra, -1);
  }
  const dengesiz = [...fark].filter(([, f]) => f !== 0);
  const bas = dengesiz.find(([, f]) => f === 1);
  const son = dengesiz.find(([, f]) => f === -1);
  if (dengesiz.length !== 2 || !bas || !son || !tekParca(baglantilar)) return BILINMIYOR;
  return sinir(bas[0], son[0]);
}

/** Ekstre satırlarını güne göre kümeler; günler artan sırada. */
function ekstreGunleri(satirlar: readonly EkstreHareketGirdisi[]): { adet: number; gunler: { tarih: string; sinir: GunSiniri }[] } {
  const kume = new Map<string, EkstreHareketGirdisi[]>();
  let adet = 0;
  for (const h of satirlar) {
    const tarih = tarihi(h);
    if (h.source !== 'import' || !sonlu(h.balance) || tarih === '') continue;
    adet++;
    const liste = kume.get(tarih);
    if (liste) liste.push(h);
    else kume.set(tarih, [h]);
  }
  const gunler = [...kume.keys()].sort().map(tarih => ({ tarih, sinir: gunSinirlari(kume.get(tarih) ?? []) }));
  return { adet, gunler };
}

/** İki sınır da biliniyor ve farklıysa arada eksik hareket vardır. */
const kopuk = (onceki: GunSiniri, sonraki: GunSiniri): boolean =>
  onceki.son !== null && sonraki.bas !== null && kurus(onceki.son) !== kurus(sonraki.bas);

export function ekstreKapsami(hesapSatirlari: readonly EkstreHareketGirdisi[]): EkstreKapsami {
  const { adet, gunler } = ekstreGunleri(hesapSatirlari);
  const eksikDonemler: EksikDonem[] = [];
  for (let i = 1; i < gunler.length; i++) {
    if (kopuk(gunler[i - 1].sinir, gunler[i].sinir)) eksikDonemler.push({ onceki: gunler[i - 1].tarih, sonraki: gunler[i].tarih });
  }
  const son = gunler.at(-1);
  return {
    adet,
    ilkTarih: gunler[0]?.tarih ?? null,
    sonTarih: son?.tarih ?? null,
    sonBakiye: son ? son.sinir.son : null,
    eksikDonemler,
  };
}

export function tarihtekiBakiye(hesapSatirlari: readonly EkstreHareketGirdisi[], tarih: string): TarihtekiBakiye {
  const { gunler } = ekstreGunleri(hesapSatirlari);
  const sonrakiDizin = gunler.findIndex(x => x.tarih > tarih);
  const i = (sonrakiDizin === -1 ? gunler.length : sonrakiDizin) - 1;
  if (i < 0) return { durum: 'oncesi' };
  const g = gunler[i];
  const n = gunler.at(i + 1);
  if (g.tarih < tarih && n) {
    if (kopuk(g.sinir, n.sinir)) return { durum: 'eksik-donem', onceki: g.tarih, sonraki: n.tarih };
    // Arada ekstre olup olmadığı kanıtlanamıyor.
    if (g.sinir.son === null || n.sinir.bas === null) return { durum: 'bilinmiyor' };
  }
  if (g.sinir.son === null) return { durum: 'bilinmiyor' };
  return { durum: 'biliniyor', bakiye: g.sinir.son, sonHareket: g.tarih };
}

/** Liste sırası: yeni tarih önce; aynı günde büyük `daySeq` önce, `daySeq`'siz satır sonra; eşitse girdi sırası korunur. */
export function hareketSirasi(a: EkstreHareketGirdisi, b: EkstreHareketGirdisi): number {
  const ta = tarihi(a);
  const tb = tarihi(b);
  if (ta !== tb) return ta < tb ? 1 : -1;
  const sa = sirasi(a);
  const sb = sirasi(b);
  if (sa === sb) return 0;
  if (sa === null) return 1;
  if (sb === null) return -1;
  return sb - sa;
}

/** Banka & Kasa'da hesabın GÖRÜNEN bakiyesi ve nereden geldiği. `bakiye: null` = bilinmiyor (0 değil). */
export type GorunenBakiye =
  | { kaynak: 'kayit'; bakiye: number | null }
  | { kaynak: 'ekstre'; bakiye: number; tarih: string }
  | { kaynak: 'ekstre-belirsiz' | 'birim-uyusmuyor'; bakiye: null };

/**
 * Hesap kimliği → görünen bakiye (şartname «Banka & Kasa bakiyesi ekstreden» BK1). Sıra bağlayıcıdır: ekstre satırı yoksa
 * kayıttaki `balance`; hesabın birimi yoksa ya da ekstre satırlarından birininki farklı / yoksa bilinmiyor; son bakiye
 * belirlenemiyorsa bilinmiyor (kayıttakine DÜŞÜLMEZ); aksi hâlde ekstrenin son bakiyesi. `tarih` SON HAREKETİN günüdür.
 * Girdiler değiştirilmez.
 */
export function gorunenBakiyeler(
  hesaplar: readonly { id: string; currency?: unknown; balance?: number | null }[],
  hareketler: readonly (EkstreHareketGirdisi & { accountId?: unknown; currency?: unknown })[],
): Map<string, GorunenBakiye> {
  return new Map(hesaplar.map((hesap): [string, GorunenBakiye] => {
    const satirlar = hareketler.filter(h => h.accountId === hesap.id);
    const kapsam = ekstreKapsami(satirlar);
    if (kapsam.adet === 0) return [hesap.id, { kaynak: 'kayit', bakiye: hesap.balance ?? null }];
    // «Ekstre satırı mı» sorusu kapsamın kendisine sorulur (koşul iki yerde yazılmasın).
    if (!hesap.currency || satirlar.some(h => h.currency !== hesap.currency && ekstreKapsami([h]).adet > 0)) {
      return [hesap.id, { kaynak: 'birim-uyusmuyor', bakiye: null }];
    }
    if (kapsam.sonBakiye === null || kapsam.sonTarih === null) return [hesap.id, { kaynak: 'ekstre-belirsiz', bakiye: null }];
    return [hesap.id, { kaynak: 'ekstre', bakiye: kapsam.sonBakiye, tarih: kapsam.sonTarih }];
  }));
}
