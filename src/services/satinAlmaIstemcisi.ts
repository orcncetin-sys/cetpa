/**
 * satinAlmaIstemcisi.ts — satın alma siparişi istekleri (uçlar: `src/server/routes/onayRoutes.ts`). Siparişin içeriği ve durumu
 * genel veri yolundan yazılamaz; açma, güncelleme ve durum geçişi buradan gider.
 *
 * Sözleşme `onayIstemcisi` ile aynıdır (ortak `cagir`): asla fırlatmaz; 2xx gövdesi beklenen alanları taşımıyorsa başarı sayılmaz.
 */
import { cagir, type OnayHatasi } from './onayIstemcisi';

export interface SiparisKalemGirdisi { id?: string | null; name: string; sku?: string | null; quantity: number; purchasePrice: number }
/** Form durumu + ekranın türettiği tedarikçi bağı. */
export interface SiparisGirdisi {
  supplier: string;
  items: readonly SiparisKalemGirdisi[];
  expectedDate?: string | null;
  notes?: string | null;
  supplierId?: string | null;
  mikroCariKod?: string | null;
}
export interface SiparisGovdesi {
  supplier: string;
  items: { id?: string; name: string; sku?: string; quantity: number; purchasePrice: number }[];
  expectedDate?: string;
  notes?: string;
  supplierId?: string;
  mikroCariKod?: string;
}
export type SiparisDurumHedefi = 'Sipariş Edildi' | 'Teslim Alındı' | 'İptal Edildi';

/** Boş (yalnız boşluk dâhil), `null` ya da tanımsız alan gövdeye hiç konmaz. */
const dolu = <K extends string>(ad: K, v: string | null | undefined): Partial<Record<K, string>> =>
  (v && v.trim() !== '' ? { [ad]: v } : {}) as Partial<Record<K, string>>;

/** Açma ve güncelleme uçlarının TEK gövde kurucusu: kalemde yalnız beş alan. */
export function siparisGovdesi(g: SiparisGirdisi): SiparisGovdesi {
  return {
    supplier: g.supplier,
    items: g.items.map(k => ({
      ...dolu('id', k.id), name: k.name, ...dolu('sku', k.sku), quantity: k.quantity, purchasePrice: k.purchasePrice,
    })),
    ...dolu('supplierId', g.supplierId),
    ...dolu('mikroCariKod', g.mikroCariKod),
    ...dolu('expectedDate', g.expectedDate),
    ...dolu('notes', g.notes),
  };
}

const metin = (v: unknown): v is string => typeof v === 'string' && v !== '';

export function siparisAc(govde: SiparisGovdesi & { istekKimligi: string }): Promise<{ ok: true; id: string; talepId: string; orderNumber: string } | OnayHatasi> {
  return cagir<{ ok: true; id: string; talepId: string; orderNumber: string }>('/api/satin-alma/siparis', govde, 'Sipariş açılamadı.', g =>
    (metin(g.id) && metin(g.talepId) && metin(g.orderNumber) ? { ok: true, id: g.id, talepId: g.talepId, orderNumber: g.orderNumber } : null));
}

export function siparisGuncelle(id: string, govde: SiparisGovdesi): Promise<{ ok: true; talepId: string } | OnayHatasi> {
  return cagir<{ ok: true; talepId: string }>(`/api/satin-alma/siparis/${encodeURIComponent(id)}`, govde, 'Sipariş güncellenemedi.', g =>
    (metin(g.talepId) ? { ok: true, talepId: g.talepId } : null));
}

export function siparisDurumu(id: string, durum: SiparisDurumHedefi): Promise<{ ok: true; status: string } | OnayHatasi> {
  return cagir<{ ok: true; status: string }>(`/api/satin-alma/siparis/${encodeURIComponent(id)}/durum`, { durum }, 'Sipariş durumu değiştirilemedi.', g =>
    (metin(g.status) ? { ok: true, status: g.status } : null));
}
