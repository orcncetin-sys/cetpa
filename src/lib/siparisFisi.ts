/**
 * siparisFisi.ts — «faturalı» sipariş açılınca uygulamanın yazdığı otomatik yevmiye fişi (`SIP-<no>` ve `SIP-<no>-KDV`):
 * numarasını ÜRETEN (App.tsx) ve TANIYAN (KDV hesabı, utils/muhasebe/kdvBeyan) tek kaynak (şartname menü grup 4, KG2).
 * Aynı satışın faturası Mikro'dan da gelir; fiş tanınmazsa satış KDV'si iki kez sayılır.
 */
import { tamTutar, type Tutar } from '../utils/para';
import { paraYaz } from '../utils/currency';

export const siparisFisNo = (siparisNo: string): string => `SIP-${siparisNo}`;

/** Uygulamanın sipariş numarası her zaman `SHP-` ile başlar; elle yazılmış `SIP-0001` fişi otomatik fiş DEĞİLDİR. */
export const siparisFisiMi = (e: { fiş?: unknown }): boolean => typeof e.fiş === 'string' && e.fiş.startsWith(siparisFisNo('SHP-'));

/** Toplama katılmayan otomatik fişler: 391 fişi adedi ve KDV'si. */
export interface SiparisFisiDisi { adet: number; kdv: Tutar }

/** Not satırı; adet 0 → null. KDV'si bilinmeyen fiş varsa kısmi toplam değil «—» (`tamTutar`). */
export function siparisFisiNotu(d: SiparisFisiDisi | null | undefined, dil: string): string | null {
  if (!d || d.adet <= 0) return null;
  const kdv = paraYaz(tamTutar(d.kdv));
  return dil === 'tr'
    ? `${d.adet} sipariş fişi (KDV'si ${kdv}) toplama katılmadı: satış KDV'si Mikro satış faturalarından sayılır. Faturası henüz kesilmemiş sipariş bu toplamda yoktur.`
    : `${d.adet} order voucher${d.adet === 1 ? ' (VAT ' : 's (VAT '}${kdv}) ${d.adet === 1 ? 'is' : 'are'} not in the total: sales VAT is counted from Mikro sales invoices. Orders not yet invoiced are not in this total.`;
}
