/**
 * satinAlmaTalebi.ts — satın alma siparişinden onay talebinin alanlarını kurar (Onay Yönetimi C2). Saf; sunucu ve istemci.
 *
 * Metinler Türkçedir (sunucu arayüz dilini bilmez). Olmayan alan metne ve `payload`'a konmaz. Kesme `metniKes` iledir
 * (vekil çiftini bölmez).
 */
import type { OnayOnceligi } from '../types';
import { paraYaz } from '../utils/currency';
import { metniKes } from '../utils/muhasebe/ekstreOku';

export interface TalepSiparisi {
  orderNumber: string;
  supplier: string;
  items: readonly { name: string; quantity: number; purchasePrice: number }[];
  totalAmount: number;
  expectedDate?: string;
  notes?: string;
}

/** `payload` üst sınırı (UTF-8 bayt) — sunucu şemasıyla aynı. */
const PAYLOAD_SINIRI = 32768;
const ACIKLAMA_SINIRI = 4000;

/** Listenin ilk `n` kalemi; kalan varsa sona «… +N kalem» eklenir. */
const ilkKalemler = (kalemler: string[], n: number): string[] =>
  n === kalemler.length ? kalemler : [...kalemler.slice(0, n), `… +${kalemler.length - n} kalem`];

/** Kalem listesini metne çevirmeden ÖNCE sondan kırpar («… +N kalem»); ölçülen, bütün `payload` nesnesinin JSON baytıdır. */
export function talepPayload(alanlar: Record<string, string | number>, kalemler: string[]): Record<string, string | number> {
  for (let n = kalemler.length; ; n--) {
    const payload = { ...alanlar, items: JSON.stringify(ilkKalemler(kalemler, n)) };
    if (n === 0 || new TextEncoder().encode(JSON.stringify(payload)).length <= PAYLOAD_SINIRI) return payload;
  }
}

/** Açıklama: önce kalem listesi sondan kırpılır; not en çok 1000 birim taşınır. */
function aciklama(baslik: string[], kalemler: string[]): string {
  for (let n = kalemler.length; ; n--) {
    const metin = [...baslik, `Kalemler: ${ilkKalemler(kalemler, n).join('; ')}`].join(' · ');
    if (n === 0 || metin.length <= ACIKLAMA_SINIRI) return metniKes(metin, ACIKLAMA_SINIRI);
  }
}

export function satinAlmaTalebi(s: TalepSiparisi): {
  title: string;
  description: string;
  priority: OnayOnceligi;
  amount: number;
  payload: Record<string, string | number>;
} {
  const tedarikci = metniKes(s.supplier, 200);
  const toplam = s.totalAmount;
  const tarih: { expectedDate?: string } = s.expectedDate ? { expectedDate: s.expectedDate } : {};
  return {
    title: metniKes(`Satınalma Talebi: ${s.supplier} (${s.items.length} kalem)`, 200),
    description: aciklama(
      [
        `Tedarikçi: ${tedarikci}`,
        `Toplam: ${paraYaz(toplam)}`,
        ...(s.expectedDate ? [`Beklenen: ${s.expectedDate}`] : []),
        ...(s.notes ? [`Not: ${metniKes(s.notes, 1000)}`] : []),
      ],
      s.items.map(k => `${k.name} × ${k.quantity.toLocaleString('tr-TR', { maximumFractionDigits: 6 })} × ${paraYaz(k.purchasePrice)}`),
    ),
    priority: toplam > 50000 ? 'high' : toplam > 10000 ? 'medium' : 'low',
    amount: toplam,
    payload: talepPayload({
      orderNumber: s.orderNumber,
      supplier: tedarikci,
      totalAmount: toplam,
      ...tarih,
      ...(s.notes ? { notes: metniKes(s.notes, 4000) } : {}),
    }, s.items.map(k => `${k.name} x${k.quantity}`)),
  };
}
