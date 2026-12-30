/**
 * gecmisAlislar.ts — Satın Alma Siparişleri'nin «geçmiş alışlar» satırları (şartname satin-alma-gecmis-alislar v2.1, GA1 / GA2;
 * 2026-12-30). Saf türetme.
 *
 * Satırlar Mikro ALIŞ faturasından türetilir ve SALT OKUNURDUR: `purchaseOrders`'a kayıt yazılmaz, Mikro'ya yazılmaz. Gerçek kayıt
 * borcu Mikro cari bakiyesinin üstüne ikinci kez eklerdi ve fatura iptal edilince geri alan mekanizma yoktur.
 */
import type { MikroFatura } from '../../hooks/useMikroFaturalar';
import type { MikroFaturaDetayVerisi } from '../../components/MikroFaturaDetay';
import { zamanMs } from '../zaman';

export interface GecmisAlisSatiri {
  /** Mikro fatura kimliği. */
  id: string;
  /** `faturaNo` ('SERİ-SIRA' ya da 'SIRA'). */
  numara: string;
  /** Tedarikçinin fatura numarası; `undefined` = Mikro'da boş / bilinmiyor. */
  belgeNo: string | undefined;
  /** Cari adı; bulunamazsa cari kodu, o da boşsa '—'. */
  tedarikci: string;
  cariKod: string;
  /** 'YYYY-AA-GG' (kancadaki gibi); boş olabilir. */
  tarih: string;
  /** Fatura toplamı. Tutar BİLİNMİYORSA alan HİÇ YOKTUR (0 basılmaz). */
  tutar?: number;
  /** Fatura Detayı penceresine verilecek nesne (bilinmeyen tutarlar NaN olarak kalır). */
  fatura: MikroFaturaDetayVerisi;
}

/** Alış faturaları (iade işaretliler hariç): tarih yeniden eskiye, eşit tarihte numara büyükten küçüğe, tarihsizler sonda.
 *  `adHaritasi`: cari kodu → ad. Girdi dizisi değişmez. */
export function gecmisAlislar(mikroFaturalar: readonly MikroFatura[], adHaritasi: ReadonlyMap<string, string>): GecmisAlisSatiri[] {
  return mikroFaturalar
    .filter(f => f.evrakTuru === 'alis' && !f.iade)
    .map(f => {
      const ad = adHaritasi.get(f.cariKod)?.trim();
      const tedarikci = ad && ad !== '—' ? ad : f.cariKod || '—';
      return {
        id: f.id,
        numara: f.faturaNo,
        belgeNo: f.belgeNo,
        tedarikci,
        cariKod: f.cariKod,
        tarih: f.tarih,
        ...(Number.isFinite(f.tutar) ? { tutar: f.tutar } : {}),
        fatura: { ...f, musteri: tedarikci, belgeNo: f.belgeNo },
      };
    })
    .sort((a, b) => {
      const am = zamanMs(a.tarih);
      const bm = zamanMs(b.tarih);
      if (am !== bm) {
        if (am === null) return 1;
        if (bm === null) return -1;
        return bm - am;
      }
      return b.numara.localeCompare(a.numara, 'tr', { numeric: true });
    });
}

/** Kimlik `purchaseOrders` listesinde mi. Listede OLMAYAN satıra yazmak (sunucuda `updateDoc` upsert'tür) hayalet belge açardı. */
export function siparisListedeMi(liste: ReadonlyArray<{ id: string }>, id: string): boolean {
  return liste.some(o => o.id === id);
}
