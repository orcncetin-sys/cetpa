/**
 * tohum.ts — doğrudan SQL ile tohumlama (`docs` tablosu: coll, id, data). Tohum, tarayıcının ilk isteğinden ÖNCE yazılmalıdır:
 * sunucu rol / kiracı / abonelik önbellekleri 60 sn tutar (sonradan SQL yazımı görünmez).
 */
import type { Pg } from './sunucu';

export const KIRACI = 'CETPA';

export interface Kimlik { uid: string; email: string; ad: string; rol: string; abonelik: boolean }

export const YONETICI: Kimlik = { uid: 'e2e-yonetici', email: 'yonetici@ornek.test', ad: 'E2E Yönetici', rol: 'Admin', abonelik: true };

/** Siparişler sekmesini açamayan iç rol (pano senaryosu): Yönetici'den ayrı uid. */
export const LOJISTIK: Kimlik = { uid: 'e2e-lojistik', email: 'lojistik@ornek.test', ad: 'E2E Lojistik', rol: 'Logistics', abonelik: true };

/** Sipariş yazamayan (salt okunur) iç rol: hızlı erişimde «Yeni Sipariş» çizilmez. */
export const MUHASEBE: Kimlik = { uid: 'e2e-muhasebe', email: 'muhasebe@ornek.test', ad: 'E2E Muhasebe', rol: 'Accounting', abonelik: true };

export const belgeKoy = (pg: Pg, coll: string, id: string, data: Record<string, unknown>): Promise<unknown> =>
  pg.query('INSERT INTO docs (coll, id, data) VALUES ($1, $2, $3::jsonb) ON CONFLICT (coll, id) DO UPDATE SET data = EXCLUDED.data', [coll, id, JSON.stringify(data)]);

/**
 * Bir kullanıcı: kullanıcı kaydı (rol, kiracı, KVKK onayı: yoksa 1,5 sn sonra pencere çıkar) + abonelik (yoksa kurulum sihirbazı
 * ekranı kaplar) + yapay zekâ onayı (yoksa 2,5 sn sonra pencere çıkar) + kurulum turu kapalı. Pencere çıkmasın diye gereken her kayıt burada.
 */
export async function kimligiTohumla(pg: Pg, k: Kimlik): Promise<void> {
  await belgeKoy(pg, 'users', k.uid, { email: k.email, role: k.rol, companyId: KIRACI, name: k.ad, kvkkOnaySurumu: 1 });
  if (k.abonelik) {
    await belgeKoy(pg, 'subscriptions', k.uid, {
      plan: 'enterprise', status: 'active', cycle: 'yearly', startDate: '2026-01-01', endDate: '2099-12-31',
      maxUsers: 50, currentUsers: 1, companyId: KIRACI, userId: k.uid,
    });
  }
  await belgeKoy(pg, 'aiConsents', k.uid, { accepted: true, version: 1, companyId: KIRACI, userId: k.uid });
  await belgeKoy(pg, 'userOnboarding', k.uid, { completedSteps: [], dismissed: true, companyId: KIRACI, userId: k.uid });
}

/** Pano varsayılan olarak son 30 günü gösterir: sabit sipariş tarihi 31. günde ekrandan düşer. */
const gunOnce = (gun: number): string => new Date(Date.now() - gun * 86_400_000).toISOString().slice(0, 10);

export async function ekranVerileriniTohumla(pg: Pg): Promise<void> {
  const c = { companyId: KIRACI };
  // Küçük iş verisi: bir adlı depo satırı + ADI OLMAYAN depo satırı (11.12.2026 çökme sınıfı: yalnız `sku`).
  await belgeKoy(pg, 'warehouseItems', 'mikro-ADLI-1', { productName: 'Örnek Çivi', sku: 'ADLI-1', quantity: 12, ...c });
  await belgeKoy(pg, 'warehouseItems', 'mikro-ADSIZ-1', { sku: 'ADSIZ-1', quantity: 3, ...c });
  await belgeKoy(pg, 'orders', 'ord-1', { orderNumber: 'SIP-1001', customerName: 'Örnek Yapı Ltd.', totalPrice: 1500, status: 'Pending', orderDate: gunOnce(10), createdAt: `${gunOnce(10)}T09:00:00.000Z`, ...c });
  await belgeKoy(pg, 'inventory', 'inv-1', { sku: 'STK-1', name: 'Örnek Boru 20mm', stockLevel: 40, lowStockThreshold: 5, prices: {}, price: 25, costPrice: 15, category: 'Boru', ...c });
  await belgeKoy(pg, 'leads', 'lead-1', { name: 'Ayşe Örnek', company: 'Örnek Yapı Ltd.', email: 'ayse@ornek.test', phone: '0000', status: 'New', assignedTo: '', customerType: 'Kurumsal', ...c });
  await belgeKoy(pg, 'purchaseOrders', 'po-1', { orderNumber: 'SAS-2001', supplier: 'Örnek Tedarik A.Ş.', status: 'Beklemede', items: [], totalAmount: 900, createdAt: '2026-12-02T09:00:00.000Z', ...c });
  await belgeKoy(pg, 'shipments', 'shp-1', { customerName: 'Örnek Yapı Ltd.', destination: 'Ankara', driver: 'Sürücü Bir', cargoFirm: 'Örnek Kargo', date: '2026-12-03', status: 'Pending', trackingNo: 'TRK-3001', ...c });
  await belgeKoy(pg, 'invoices', 'inv-f-1', { faturaNo: 'FTR-1001', faturaTipi: 'e-fatura', customerName: 'Örnek Müşteri A.Ş.', kdvOran: 20, date: '2026-12-01', totalPrice: 1200, kdvHaric: 1000, kdvTutari: 200, status: 'Kesildi', createdAt: '2026-12-01T10:00:00.000Z', ...c });
  await belgeKoy(pg, 'journalEntries', 'je-1', { date: '2026-12-01', 'fiş': 'YEV-1', aciklama: 'Örnek satış kaydı', debitHesap: '120 Alıcılar', alacakHesap: '600 Satışlar', borc: 1000, alacak: 1000, kategori: 'Satış', ...c });
}

/** Başka durumda İKİNCİ sipariş (durum süzgeci senaryoları). Yalnız isteyen dosya tohumlar: öteki dosyaların sayımları değişmez. */
export async function ikinciSiparisiTohumla(pg: Pg): Promise<void> {
  await belgeKoy(pg, 'orders', 'ord-2', { orderNumber: 'SIP-1002', customerName: 'Deneme Mimarlık Ltd.', totalPrice: 700, status: 'Shipped', orderDate: gunOnce(11), createdAt: `${gunOnce(11)}T09:00:00.000Z`, companyId: KIRACI });
}
