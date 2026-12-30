/**
 * alisSiparisiSatiri.ts — `purchaseOrders` belgesi → Satın Alma / Muhasebe liste satırı (şartname satın alma sayıları SS9).
 * SAF; `App.tsx`'teki abonelik bunu çağırır. Liste satırının üç yerdeki (App, iki sayfa) ortak tipi de burada.
 */
import type { SiparisOnayBagi } from '../../lib/satinAlmaDurumu';

export type AlisSiparisiSatiri = {
  id: string;
  orderNumber: string;
  supplier: string;
  totalAmount: number;
  status: string;
  expectedDate?: unknown;
  createdAt?: unknown;
  onay?: SiparisOnayBagi;
};

/** Belgeden okunan alanlar. */
export type AlisSiparisiBelgesi = Partial<Omit<AlisSiparisiSatiri, 'id'>>;

export function alisSiparisiSatiri(id: string, veri: AlisSiparisiBelgesi): AlisSiparisiSatiri {
  // Yedekler (`totalAmount || 0`, `supplier || '—'`, numara yerine kimliğin ilk 8 karakteri) tabandaki eşlemeden BİLEREK
  // aynen taşındı. Sınır (şartname § 4): tutarı olmayan sipariş toplamlara 0 olarak girer, ayrıca sayılmaz.
  return {
    id,
    orderNumber: veri.orderNumber || id.slice(0, 8),
    supplier: veri.supplier || '—',
    totalAmount: veri.totalAmount || 0,
    status: veri.status || '',
    expectedDate: veri.expectedDate,
    createdAt: veri.createdAt,
    onay: veri.onay,
  };
}
