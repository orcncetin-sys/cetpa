/**
 * kartDokumu.ts — Gelir/Gider → «Karta göre brüt kâr»: döküm yanıtından satır türetimi, sıralama, arama, özet ve iki CSV. Saf.
 * Hesap sunucudadır (`GET /api/reports/donem-kar-zarar?…&kart=1`). Test: kartDokumu.test.ts.
 *
 * Bilinmeyen sayı 0 DEĞİLDİR: satırda NaN'dır (ekran «—», CSV boş hücre).
 */
import { eslesir } from '../arama';
import { kurCevir, type ExchangeRates } from '../currency';
import { kurusaYuvarla, sayiSirala } from '../para';
import type { AccountingT } from '../../i18n/accounting';
import type { DonemKalemi, DonemMaliyeti, KartSatiri } from '../../server/rapor/donemKarZarar';
import type { KarZararYaniti } from './donemKari';

/** Ucun `kart=1` isteğindeki başarılı yanıtı. */
export type KartDokumuYaniti = Omit<KarZararYaniti, 'maliyet'> & {
  maliyet: Omit<DonemMaliyeti, 'kartlar'> & { kartlar: KartSatiri[]; kartSayisi: number; kartlarKesildi: boolean };
};
export type KartDokumuDurumu =
  | { tur: 'yukleniyor' }
  | { tur: 'hata' }
  | { tur: 'veri'; kartlar: KartSatiri[]; kartSayisi: number; kartlarKesildi: boolean; donem: DonemKalemi };
export interface KartDokumuProp { acik: boolean; degistir(acik: boolean): void; durum: KartDokumuDurumu }

export type KartNotu =
  | { kod: 'maliyetsizSatir'; adet: number; tutar: number; miktar: number }
  | { kod: 'netiBilinmeyenSatir' | 'maliyetsizSatisIadesi'; adet: number }
  | { kod: 'kapali' };
export interface KartGorunumu {
  kart: KartSatiri;
  kod: string;
  /** Stok kartı yoksa boş. */
  ad: string;
  birim: string;
  /** Sayılar maliyeti bilinen kısımdandır; bilinmiyorsa NaN. */
  miktar: number;
  net: number;
  maliyet: number;
  brut: number;
  marj: number;
  birimSatis: number;
  birimMaliyet: number;
  notlar: KartNotu[];
}
export type SiralamaAnahtari = 'kod' | 'ad' | 'miktar' | 'net' | 'maliyet' | 'brut' | 'marj' | 'birimSatis' | 'birimMaliyet';
export interface Siralama { anahtar: SiralamaAnahtari; azalan: boolean }

/** Kuruşa yuvarlar; `+ 0` eksi sıfırı temizler. NaN kalır. */
const kurus = (n: number): number => kurusaYuvarla(n) + 0;
/** Kâr: satış neti − maliyet. */
export const brutKar = (net: number, maliyet: number): number => kurus(net - maliyet);
/** Birim değer yalnız miktar > 0 iken vardır. */
export const birimDeger = (tutar: number, miktar: number): number => (miktar > 0 ? tutar / miktar : NaN);

export function kartSatirGorunumu(kart: KartSatiri): KartGorunumu {
  // Maliyetli payı olmayan kartın (yalnız maliyetsiz ya da neti okunamayan satır) sayıları bilinmiyor.
  const maliyetli = kart.maliyetliSatir > 0 || kart.smm !== 0 || kart.maliyetliSatisNeti !== 0 || kart.maliyetliMiktar !== 0;
  const miktar = maliyetli ? kart.maliyetliMiktar : NaN;
  const net = maliyetli ? kart.maliyetliSatisNeti : NaN;
  const maliyet = maliyetli ? kart.smm : NaN;
  const brut = brutKar(net, maliyet);
  const notlar: KartNotu[] = [];
  if (kart.maliyetsizSatir > 0) notlar.push({ kod: 'maliyetsizSatir', adet: kart.maliyetsizSatir, tutar: kart.maliyetsizSatisNeti, miktar: kart.maliyetsizMiktar });
  if (kart.netiBilinmeyenSatir > 0) notlar.push({ kod: 'netiBilinmeyenSatir', adet: kart.netiBilinmeyenSatir });
  if (kart.maliyetsizSatisIadesi > 0) notlar.push({ kod: 'maliyetsizSatisIadesi', adet: kart.maliyetsizSatisIadesi });
  if (kart.kapali) notlar.push({ kod: 'kapali' });
  return {
    kart, kod: kart.kod, ad: kart.ad ?? '', birim: kart.birim ?? '', miktar, net, maliyet, brut,
    marj: net > 0 ? Math.round((brut / net) * 1000) / 10 : NaN,
    birimSatis: birimDeger(net, miktar), birimMaliyet: birimDeger(maliyet, miktar), notlar,
  };
}

/** Aramaya uyan satırlar, istenen sırada; `siralama` yoksa sunucu sırası (eşitlikte de o sıra korunur). */
export function satirlariSec(satirlar: readonly KartGorunumu[], arama: string, siralama: Siralama | null): KartGorunumu[] {
  const uyan = satirlar.filter(s => eslesir(arama, s.kod, s.ad));
  if (!siralama) return uyan;
  const { anahtar, azalan } = siralama;
  const yon = azalan ? -1 : 1;
  return uyan.sort((a, b) => {
    if (anahtar !== 'kod' && anahtar !== 'ad') return sayiSirala(a[anahtar], b[anahtar], azalan);
    const x = a[anahtar], y = b[anahtar];
    // Adsız kart iki yönde de sonda.
    if (!x || !y) return Number(!x) - Number(!y);
    return yon * x.localeCompare(y, 'tr');
  });
}

/** Özet satırı: dönemin tamamı (liste toplanmaz). Maliyeti bilinen satış yoksa NaN (0 «bilinmiyor» yerine geçmez). */
export const dokumBrutKari = (donem: Pick<DonemKalemi, 'maliyetliSatisNeti' | 'smm' | 'maliyetliSatir'>): number =>
  donem.maliyetliSatir === 0 && donem.smm === 0 && donem.maliyetliSatisNeti === 0 ? NaN : brutKar(donem.maliyetliSatisNeti, donem.smm);

export const gunYazisi = (gun: string): string => gun.split('-').reverse().join('.');
/** Seri + sıra; sıra boşsa boş. */
export const evrakNo = (seri: string, sira: string): string => (sira ? `${seri}${sira}` : '');

export const dokumDonemAdi = (yil: number, ay: number, aralik: { from: string; to: string } | null): string =>
  aralik ? `${aralik.from}_${aralik.to}` : `${yil}-${String(ay).padStart(2, '0')}`;

export interface CsvTablosu { basliklar: string[]; satirlar: (string | number)[][] }
export interface CsvBirimi { birim: string; kurlar?: ExchangeRates }

/** Seçili birime çevrilmiş tutar, 2 hane; bilinmiyorsa ya da kur yoksa boş. */
const paraHucresi = ({ birim, kurlar }: CsvBirimi) => (n: number): number | '' => {
  const c = kurCevir(n, birim, kurlar);
  return c === null ? '' : kurus(c);
};
const sayiHucresi = (n: number): number | '' => (Number.isFinite(n) ? n : '');

export function kartDokumuCsv(satirlar: readonly KartGorunumu[], b: CsvBirimi, k: AccountingT): CsvTablosu {
  const para = paraHucresi(b);
  const birimli = (ad: string) => `${ad} (${b.birim})`;
  return {
    basliklar: [k.kd_stok_kodu, k.kd_ad, k.kd_satis_miktari, k.kd_birim, birimli(k.kd_satis_neti), birimli(k.kd_maliyet), birimli(k.kd_brut_kar),
      k.kd_marj, birimli(k.kd_birim_satis), birimli(k.kd_birim_maliyet), k.kd_maliyetsiz_satir_adedi, birimli(k.kd_maliyetsiz_satis_tutari)],
    satirlar: satirlar.map(s => [s.kod, s.ad, sayiHucresi(s.miktar), s.birim, para(s.net), para(s.maliyet), para(s.brut),
      sayiHucresi(s.marj), para(s.birimSatis), para(s.birimMaliyet), s.kart.maliyetsizSatir, para(s.kart.maliyetsizSatisNeti)]),
  };
}

export function kartKatmanlariCsv(satirlar: readonly KartGorunumu[], b: CsvBirimi, k: AccountingT): CsvTablosu {
  const para = paraHucresi(b);
  return {
    basliklar: [k.kd_stok_kodu, k.kd_ad, k.kd_tur, k.kd_tarih, k.kd_evrak_no, k.kd_belge_no, k.kd_cari_kodu, k.kd_miktar,
      `${k.kd_birim_maliyet} (${b.birim})`, `${k.kd_maliyet} (${b.birim})`],
    satirlar: satirlar.flatMap(({ kart, kod, ad }) => [
      ...kart.katmanlar.map(x => [kod, ad, x.tur === 'iade' ? k.kd_tur_iade : k.kd_tur_alis, gunYazisi(x.tarih), evrakNo(x.seri, x.sira),
        x.belgeNo ?? '', x.cariKod ?? '', x.miktar, para(birimDeger(x.maliyet, x.miktar)), para(x.maliyet)]),
      // Kod ve ad dolu: dosya stok koduna göre süzülünce kalan maliyet kaybolmaz.
      ...(kart.digerKatman ? [[kod, ad, k.kd_tur_diger(kart.digerKatman.adet), '', '', '', '', '', '', para(kart.digerKatman.maliyet)]] : []),
    ]),
  };
}
