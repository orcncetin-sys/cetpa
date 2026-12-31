/**
 * donemKari.ts — Gelir/Gider sekmesinde gelir (istemci: `gelirGider.ts`) ile maliyet ve Mikro gideri (sunucu:
 * `GET /api/reports/donem-kar-zarar`) birleşimi. Saf; şartname kar-zarar v3.1 EK0–EK4. Test: donemKari.test.ts.
 *
 * NEDEN VAR — kartların «—» koşulları, neden satırları ve aylık birleşim TEK yerdedir; ekran yalnız bu çıktıyı basar, kuralı yeniden
 * yazmaz. Bilinmeyen 0 DEĞİLDİR: kart değeri NaN'dır (ekran «—», yüklenirken «…») ve nedeni `nedenler`dedir. Veri gelmeden ya da
 * yetkisiz rolde Brüt / Net basılmaz (basılsaydı sahte zarar görünürdü).
 */
import { ekranTutari, kurusaYuvarla, tamTutar, tutarBirlestir, type Tutar } from '../para';
import type { GelirGiderAyi, GelirGiderOzeti } from './gelirGider';
import type { DonemKalemi, DonemMaliyeti, MikroGideri } from '../../server/rapor/donemKarZarar';

/** Ucun başarılı yanıtı. */
export interface KarZararYaniti {
  success: true;
  maliyet: DonemMaliyeti;
  /** `demirbas` yayın geçişinde (yeni ekran, eski sunucu) yanıtta olmayabilir. */
  gider: Omit<MikroGideri, 'demirbas'> & Partial<Pick<MikroGideri, 'demirbas'>>;
  /** Aynadaki Mikro satır sayıları: boş ayna 0 maliyet / 0 gider sanılmasın. */
  ayna: { stokHareketSayisi: number; cariHareketSayisi: number };
}
/** `yok` = uç çağrılmadı; sebep önceliği: yetki, yil, aralik (çağıran belirler). */
export type SunucuDurumu =
  | { tur: 'yok'; sebep: 'yetki' | 'yil' | 'aralik' }
  | { tur: 'yukleniyor' }
  | { tur: 'hata' }
  | { tur: 'veri'; yanit: KarZararYaniti };

export type KarGirdisi = Pick<GelirGiderOzeti, 'gelir' | 'gider' | 'aylik' | 'mikroSatisAdedi' | 'iadeDusulen' | 'alisIadesiDisi'>;

export type NedenKodu =
  | 'maliyetsizSatir' | 'netiBilinmeyenSatir' | 'maliyetsizSatisIadesi' | 'okunamayanSatir' | 'tarihsizMasraf' | 'stokAynasiBos'
  | 'cariAynasiBos' | 'gelirKaydiYok' | 'stokCikisiYok' | 'cariDisiMasraf' | 'gecersizAralik' | 'dogrulanamayanMasraf' | 'stokluMasraf'
  | 'tutarsizKayit' | 'alinamadi';
export interface Neden {
  kod: NedenKodu;
  adet?: number;
  /** Yalnız `cariDisiMasraf` ve `stokluMasraf`; bilinmiyorsa NaN. */
  tutar?: number;
}
export interface GiderSatiri { etiket: 'hizmet' | 'masraf' | 'diger'; kod: string; tutar: Tutar }

export interface DonemKari {
  durum: SunucuDurumu['tur'];
  /** Beş kart: sayı ya da NaN. */
  gelir: number;
  maliyet: number;
  brut: number;
  gider: number;
  net: number;
  /** Gider kartı kısmi toplamsa dışarıda kalan kayıt sayısı. */
  giderTutarsiz: number;
  kapsamYuzdesi: number | null;
  /** «Maliyeti bilinen satışlarda: X (%M)». */
  bilinenSatis: { tutar: number; marj: number } | null;
  aylik: GelirGiderAyi[];
  giderKirilimi: GiderSatiri[];
  /** Kırılım tablosunda Mikro satırlarının yerine basılacak durum; `null` = satırlar geçerli. */
  giderKirilimiDurumu: 'yukleniyor' | 'alinamadi' | 'cariYok' | null;
  nedenler: Neden[];
  faturasizMaliyet: number | null;
  iadeNotu: { satisIadesi: number; alisIadesi: number } | null;
  /** Gidere girmeyen demirbaş alışları; biri bile doğrulanamıyorsa tutar NaN (kısmi toplam verilmez). */
  demirbasNotu: { adet: number; tutar: number } | null;
}

/** `cha_kasa_hizmet`: 3 hizmet, 5 masraf kartı. */
export const giderEtiketi = (tur: number | null): GiderSatiri['etiket'] => (tur === 3 ? 'hizmet' : tur === 5 ? 'masraf' : 'diger');
/** Gideri bilinmeyen ay: ekranda NaN'a döner. */
const bilinmeyenGider = (): Tutar => ({ toplam: 0, bilinen: 0, bilinmeyen: 1 });
/** Kuruşa yuvarlar; `+ 0` eksi sıfırı temizler («-₺0,00» basılmasın). NaN kalır. */
const kurus = (n: number): number => kurusaYuvarla(n) + 0;
const satisSatiri = (k: DonemKalemi): number => k.maliyetliSatir + k.maliyetsizSatir + k.netiBilinmeyenSatir;

function nedenListesi(ozet: KarGirdisi, sunucu: SunucuDurumu): Neden[] {
  const liste: Neden[] = [];
  const say = (kod: NedenKodu, adet: number, tutar?: Tutar) => {
    if (adet > 0) liste.push(tutar ? { kod, adet, tutar: ekranTutari(tutar) } : { kod, adet });
  };
  const bayrak = (kod: NedenKodu, kosul: boolean) => { if (kosul) liste.push({ kod }); };

  if (sunucu.tur === 'veri') {
    const { maliyet: { donem: k, sayaclar }, gider, ayna } = sunucu.yanit;
    say('maliyetsizSatir', k.maliyetsizSatir);
    say('netiBilinmeyenSatir', k.netiBilinmeyenSatir);
    say('maliyetsizSatisIadesi', k.maliyetsizSatisIadesi);
    say('okunamayanSatir', k.okunamayanSatir + sayaclar.gunuOkunamayan);
    say('tarihsizMasraf', gider.tarihsiz);
    bayrak('stokAynasiBos', ayna.stokHareketSayisi === 0);
    bayrak('cariAynasiBos', ayna.cariHareketSayisi === 0);
    bayrak('gelirKaydiYok', gelirKaydiYok(ozet, k));
    bayrak('stokCikisiYok', ayna.stokHareketSayisi > 0 && stokCikisiYok(ozet, k));
    say('cariDisiMasraf', gider.cariDisi.adet, gider.cariDisi.tutar);
    say('dogrulanamayanMasraf', gider.donem.toplam.bilinmeyen);
    say('stokluMasraf', gider.donem.stokluMasraf.adet, gider.donem.stokluMasraf.tutar);
  }
  bayrak('alinamadi', sunucu.tur === 'hata');
  bayrak('gecersizAralik', sunucu.tur === 'yok' && sunucu.sebep === 'aralik');
  // Yüklenirken basılmaz (EK6).
  bayrak('tutarsizKayit', sunucu.tur !== 'yukleniyor' && (ozet.gelir.bilinmeyen > 0 || ozet.gider.bilinmeyen > 0));
  return liste;
}

/** Dönemde maliyet tarafında satış neti var ama gelire giren HİÇBİR kayıt yok (faturalar yüklenmemiş olabilir). */
const gelirKaydiYok = (ozet: KarGirdisi, k: DonemKalemi): boolean =>
  k.maliyetliSatisNeti + k.maliyetsizSatisNeti > 0 && ozet.gelir.bilinen === 0 && ozet.gelir.bilinmeyen === 0;
/** Satış faturası var, dönemde (faturasız olmayan) satış stok satırı yok. */
const stokCikisiYok = (ozet: KarGirdisi, k: DonemKalemi): boolean => ozet.mikroSatisAdedi > 0 && satisSatiri(k) === 0;

export function donemKari(ozet: KarGirdisi, sunucu: SunucuDurumu): DonemKari {
  const yanit = sunucu.tur === 'veri' ? sunucu.yanit : null;
  const k = yanit ? yanit.maliyet.donem : null;
  const cariVar = yanit !== null && yanit.ayna.cariHareketSayisi > 0;

  const maliyet = yanit && k && yanit.ayna.stokHareketSayisi > 0 && !stokCikisiYok(ozet, k) ? k.smm : NaN;
  const brutBasilir = yanit !== null && k !== null && Number.isFinite(maliyet)
    && k.maliyetsizSatir === 0 && k.netiBilinmeyenSatir === 0 && k.maliyetsizSatisIadesi === 0 && k.okunamayanSatir === 0
    && yanit.maliyet.sayaclar.gunuOkunamayan === 0 && !gelirKaydiYok(ozet, k);
  const brut = brutBasilir ? kurus(tamTutar(ozet.gelir) - maliyet) : NaN;

  const giderToplami = yanit && cariVar ? tutarBirlestir(ozet.gider, yanit.gider.donem.toplam) : null;
  const gider = giderToplami ? ekranTutari(giderToplami) : NaN;
  const net = giderToplami ? kurus(brut - tamTutar(giderToplami)) : NaN;

  let kapsamYuzdesi: number | null = null;
  if (k && k.maliyetliSatisNeti >= 0 && k.maliyetsizSatisNeti >= 0 && k.maliyetliSatisNeti + k.maliyetsizSatisNeti > 0) {
    const oran = (k.maliyetliSatisNeti * 100) / (k.maliyetliSatisNeti + k.maliyetsizSatisNeti);
    kapsamYuzdesi = Math.floor(Number(oran.toPrecision(12)));   // kayan nokta artığı tam yüzdeyi bir aşağı düşürmesin
  }
  let bilinenSatis: DonemKari['bilinenSatis'] = null;
  if (k && k.maliyetliSatisNeti > 0 && Number.isFinite(maliyet)) {
    const tutar = kurus(k.maliyetliSatisNeti - maliyet);
    bilinenSatis = { tutar, marj: Math.round((tutar / k.maliyetliSatisNeti) * 1000) / 10 };
  }

  const demirbas = yanit?.gider.demirbas;

  const aylik = ozet.aylik.map(a => {
    const mikro = yanit && cariVar ? yanit.gider.aylik.find(m => m.ay === a.ay) : undefined;
    return { ay: a.ay, gelir: a.gelir, gider: mikro ? tutarBirlestir(a.gider, mikro.toplam) : bilinmeyenGider() };
  });

  return {
    durum: sunucu.tur,
    gelir: ekranTutari(ozet.gelir),
    maliyet, brut, gider, net,
    giderTutarsiz: giderToplami ? giderToplami.bilinmeyen : 0,
    kapsamYuzdesi,
    bilinenSatis,
    aylik,
    giderKirilimi: yanit && cariVar
      ? yanit.gider.donem.kirilim.map(s => ({ etiket: giderEtiketi(s.tur), kod: s.kod, tutar: s.tutar }))
      : [],
    giderKirilimiDurumu: sunucu.tur === 'yukleniyor' ? 'yukleniyor' : !yanit ? 'alinamadi' : cariVar ? null : 'cariYok',
    nedenler: nedenListesi(ozet, sunucu),
    faturasizMaliyet: k && k.faturasiz.maliyet > 0 ? k.faturasiz.maliyet : null,
    iadeNotu: ozet.iadeDusulen > 0 || ozet.alisIadesiDisi > 0
      ? { satisIadesi: ozet.iadeDusulen, alisIadesi: ozet.alisIadesiDisi }
      : null,
    demirbasNotu: demirbas && demirbas.adet > 0 ? { adet: demirbas.adet, tutar: tamTutar(demirbas.tutar) } : null,
  };
}
