/**
 * vergiTakvimiKdv.ts: Vergi Takvimi'nin «KDV Beyannamesi» satırındaki ÖNERİ (dönemin satış KDV'si, siparişlerden). VergiTakvimi.tsx
 * içinden TAŞINDI (şartname «Mikro bağlantı B» B2 #4, 05.11.2026: kaynaksız MF kapısının kendi testi olsun diye saf modül).
 * Davranış taşıma öncesiyle aynı; tek değişiklik B2 kapısı. Öneridir: kullanıcı tutarı düzenler (resmî beyan değil).
 */
import { ayAnahtari } from '../zaman';
import { bilinenSayi } from '../para';
import { MF_KAYNAGI, mfKaynaksizMi, mikroFaturaAnahtari } from '../../lib/mfKaynagi';
import { alisIadesiMi, yalnizIadedenIptalMi } from '../../lib/alisIadesi';

export type VTOrder = { totalPrice?: number; kdvOran?: number; faturali?: boolean; status?: string; createdAt?: unknown; source?: string; mfKaynaksiz?: unknown; iptalNedeni?: unknown; iptalOncekiDurum?: unknown; mikroEvrak?: { seri?: unknown; sira?: unknown } };
/** Mikro fatura satırı (`useMikroFaturalar`). */
export type VTFatura = { yon?: unknown; iade?: unknown; faturaNo?: string; faturasiz?: boolean; tarih?: string; tutar?: number };

/** Siparişi OLMAYAN alış iadesi faturaları, sipariş biçiminde (31.12.2026). İade faturasından artık sipariş türemez; karar KDV'yi
 *  kapsamadığı için öneriye siparişinin vereceği değerle girerler. Aynı numaralı MF siparişi varsa (durumu ne olursa olsun) fatura
 *  atlanır, siparişin kendi kuralı geçerlidir. Seri Q faturasızdır, öneride zaten yoktu. */
function siparissizIadeler(orders: readonly VTOrder[], faturalar: readonly VTFatura[]): VTOrder[] {
  const gorulen = new Set(orders.filter(o => o.source === MF_KAYNAGI).map(o => mikroFaturaAnahtari(o.mikroEvrak?.seri, o.mikroEvrak?.sira)));
  const cikti: VTOrder[] = [];
  for (const f of faturalar) {
    if (!alisIadesiMi(f) || f.faturasiz === true || !f.faturaNo || gorulen.has(f.faturaNo)) continue;
    gorulen.add(f.faturaNo);
    cikti.push({ totalPrice: f.tutar, createdAt: f.tarih });
  }
  return cikti;
}

/** Yaklaşım 1: KDV Beyannamesi için dönemin satış KDV'sini faturalardan türet (öneri). `donem` 'YYYY/MM' ya da 'YYYY-MM' içerir. */
export function ayKdvOnerisi(orders: readonly VTOrder[], donem: string, faturalar: readonly VTFatura[]): number {
  const m = donem.match(/(\d{4})[/-](\d{2})/); if (!m) return 0;
  const ym = `${m[1]}-${m[2]}`;
  return [...orders, ...siparissizIadeler(orders, faturalar)].reduce((s, o) => {
    // Kaynaksız MF (B2): Mikro'da satış faturası yok → KDV önerisine girmez.
    // Alış iadesi yüzünden iptal edilen sipariş ÖNERİDE KALIR (31.12.2026: karar KDV'yi kapsamaz, iade faturasının hesaplanan
    // KDV'si beyana girer). Eşleme koşmadan önce de iptal olan sipariş öneride zaten yoktu → yine yok.
    if ((o.status === 'Cancelled' && !yalnizIadedenIptalMi(o))
      || o.faturali === false || mfKaynaksizMi(o)) return s;
    const d = ayAnahtari(o.createdAt);         // yerel ay; bilinmiyorsa null → öneriye girmez
    if (d !== ym) return s;
    // Tutarı bilinmeyen sipariş öneriye girmez (taşıma öncesi `Number(x) || 0` ile AYNI toplam: 0 katkı).
    if (!bilinenSayi(o.totalPrice)) return s;
    // Oran yoksa %20 varsayımı taşıma öncesinden AYNEN (öneri; kullanıcı düzenler).
    const rate = (o.kdvOran ?? 20) / 100;
    return s + Number(o.totalPrice) * rate;
  }, 0);
}
