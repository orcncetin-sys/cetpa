/**
 * masrafKdvGorunumu.ts: masraf KDV'sinin ekran, PDF ve CSV için TEK görünüm hesabı (şartname «masraf-kdv» MK5); saf.
 * Bilinmeyen tutar NaN'dır (ekranda ve PDF'te «—», CSV'de boş hücre), 0 değil.
 */
import { ac } from '../../i18n/accounting';
import { ekranTutari, kurusaYuvarla, tamTutar } from '../para';
import type { MasrafKdvYaniti } from '../../services/masrafKdvIstemcisi';

export type MasrafKdvDurumu =
  | { tur: 'kapali' } | { tur: 'yukleniyor' } | { tur: 'hata' } | { tur: 'veri'; veri: MasrafKdvYaniti };

export type MasrafKdvHali = 'yukleniyor' | 'hata' | 'aynaBos' | 'kayitYok' | 'alanBekleniyor' | 'veri';
export type MasrafKdvNotTuru = Exclude<MasrafKdvHali, 'veri'> | 'bilinmiyor' | 'tarihsiz' | 'elleFis';
/** `n`: sayılı notlarda adet; sayısız notlarda 0 (metne girmez). */
export interface MasrafKdvNotu { tur: MasrafKdvNotTuru; n: number }

export interface MasrafKdvGorunumu {
  hal: MasrafKdvHali;
  tutar: number;
  /** Ödenecek KDV − masraf KDV'si (hepsi indirilirse); eksi = devreden. */
  hepsiInerse: number;
  adet: number;
  notlar: MasrafKdvNotu[];
}

export function masrafKdvGorunumu(durum: MasrafKdvDurumu, odenecekKDV: number, elleFisSayisi: number): MasrafKdvGorunumu | null {
  if (durum.tur === 'kapali') return null;
  const bilinmiyor = (hal: 'yukleniyor' | 'hata' | 'aynaBos'): MasrafKdvGorunumu =>
    ({ hal, tutar: NaN, hepsiInerse: NaN, adet: 0, notlar: [{ tur: hal, n: 0 }] });
  if (durum.tur !== 'veri') return bilinmiyor(durum.tur);

  const { kdv, adet, alanYok, tarihsiz, ayna } = durum.veri;
  if (ayna.cariHareketSayisi === 0) return bilinmiyor('aynaBos');
  const tarihsizNotu: MasrafKdvNotu[] = tarihsiz > 0 ? [{ tur: 'tarihsiz', n: tarihsiz }] : [];
  if (adet === 0) return { hal: 'kayitYok', tutar: 0, hepsiInerse: NaN, adet, notlar: [{ tur: 'kayitYok', n: 0 }, ...tarihsizNotu] };
  if (alanYok === adet) {
    return { hal: 'alanBekleniyor', tutar: NaN, hepsiInerse: NaN, adet, notlar: [{ tur: 'alanBekleniyor', n: 0 }, ...tarihsizNotu] };
  }
  return {
    hal: 'veri',
    tutar: ekranTutari(kdv),
    // `+ 0` eksi sıfırı temizler («-0,00» basılmasın).
    hepsiInerse: kurusaYuvarla(odenecekKDV - tamTutar(kdv)) + 0,
    adet,
    notlar: [
      ...(kdv.bilinmeyen > 0 ? [{ tur: 'bilinmiyor', n: kdv.bilinmeyen } as const] : []),
      ...tarihsizNotu,
      ...(elleFisSayisi > 0 ? [{ tur: 'elleFis', n: elleFisSayisi } as const] : []),
    ],
  };
}

/** Not metni. Ekran arayüz diliyle, PDF ve CSV HER ZAMAN 'tr' ile çağırır (KDV belgesi sabit Türkçedir). */
export function masrafKdvNotMetni({ tur, n }: MasrafKdvNotu, dil: string): string {
  const t = ac(dil);
  switch (tur) {
    case 'yukleniyor': return t.masraf_kdv_not_yukleniyor;
    case 'hata': return t.masraf_kdv_not_hata;
    case 'aynaBos': return t.masraf_kdv_not_ayna_bos;
    case 'kayitYok': return t.masraf_kdv_not_kayit_yok;
    case 'alanBekleniyor': return t.masraf_kdv_not_alan_bekleniyor;
    case 'bilinmiyor': return t.masraf_kdv_not_bilinmiyor(n);
    case 'tarihsiz': return t.masraf_kdv_not_tarihsiz(n);
    case 'elleFis': return t.masraf_kdv_not_elle_fis(n);
  }
}
