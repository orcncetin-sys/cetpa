/**
 * analizOzeti.test.ts: «Gemini ile Analiz Et» düğmesinin modele gönderdiği ÖZETİN sözleşmesi.
 * Ham kayıt değil beyaz listeli özet gider: kişisel alan sızmaz, bilinmeyen tutar 0 yazılmaz, boyut sınırlıdır.
 * Fikstür değerlerinin tümü uydurmadır.
 */
import { describe, it, expect } from 'vitest';
import type { InventoryItem, Lead, Order } from '../../types';
import { panoAnalizOzeti, type PanoAnalizGirdisi } from './analizOzeti';

type Alanlar = Record<string, unknown>;
const siparis = (a: Alanlar = {}): Order => ({ id: 's', customerName: 'Örnek', status: 'Pending', customerType: 'B2B', totalPrice: 100, url: '', createdAt: '2026-01-15', ...a }) as unknown as Order;
const aday = (a: Alanlar = {}): Lead => ({ id: 'a', name: 'Örnek Aday', company: 'Örnek', email: 'a@ornek.test', phone: '', status: 'New', customerType: 'B2B', assignedTo: '', ...a }) as unknown as Lead;
const stok = (a: Alanlar = {}): InventoryItem => ({ id: 'k', sku: 'SKU-1', name: 'Kalem', stockLevel: 10, lowStockThreshold: 5, prices: {}, costPrice: 1, ...a }) as unknown as InventoryItem;
const ozet = (g: Partial<PanoAnalizGirdisi> = {}) => panoAnalizOzeti({ orders: [], leads: [], inventory: [], revenue: 0, ...g });

describe('sipariş bölümü', () => {
  it('adet, durum, iptal ve kaynaksız adedi; iptal ile kaynaksız MF tutara girmez', () => {
    const o = ozet({ orders: [
      siparis({ totalPrice: 100 }),
      siparis({ totalPrice: '100', status: 'Delivered', customerType: 'Retail' }),
      siparis({ totalPrice: 5000, status: 'Cancelled' }),
      siparis({ totalPrice: 7000, source: 'mikro-fatura', mfKaynaksiz: true }),
      siparis({ totalPrice: 30, status: 'Bilinmez', customerType: 'Baska' }),
    ] }).siparis;
    expect(o.adet).toBe(5);
    expect(o.durum).toEqual({ Pending: 2, Processing: 0, Shipped: 0, Delivered: 1, Cancelled: 1, diger: 1 });
    expect(o.iptalAdet).toBe(1);
    expect(o.kaynaksizAdet).toBe(1);
    expect(o.toplamTutar).toBe(230);
    expect(o).not.toHaveProperty('tutariBilinmeyen');
    expect(o.musteriTipi).toEqual({ B2B: { adet: 1, tutar: 100 }, Retail: { adet: 1, tutar: 100 }, diger: { adet: 1, tutar: 30 } });
  });

  it('tüm tutarlar bilinmiyorsa toplamTutar anahtarı yoktur, sayaç yazılır', () => {
    const o = ozet({ orders: [siparis({ totalPrice: undefined }), siparis({ totalPrice: null })] }).siparis;
    expect(o).not.toHaveProperty('toplamTutar');
    expect(o.tutariBilinmeyen).toBe(2);
    expect(o.musteriTipi.B2B).toEqual({ adet: 2, tutariBilinmeyen: 2 });
    expect(o.musteriTipi.Retail).toEqual({ adet: 0 });
  });

  it('tarih aralığı createdAt, yoksa syncedAt; çözülemeyen sayılır', () => {
    const o = ozet({ orders: [
      siparis({ createdAt: '2026-03-10' }),
      siparis({ createdAt: undefined, syncedAt: '2026-01-05' }),
      siparis({ createdAt: 'bozuk' }),
    ] }).siparis;
    expect(o.tarihAraligi).toEqual({ ilk: '2026-01-05', son: '2026-03-10' });
    expect(o.tarihiBilinmeyen).toBe(1);
  });

  it('en çok satan: iptal ve kaynaksız MF kalemi girmez; bilinmeyen değer 0 yazılmaz', () => {
    const kalem = (name: string, quantity: unknown, price: unknown) => ({ sku: name, name, quantity, price });
    const o = ozet({ orders: [
      siparis({ lineItems: [kalem('Çimento', 2, 50), kalem('Kum', undefined, undefined)] }),
      siparis({ status: 'Cancelled', lineItems: [kalem('İptal kalemi', 9, 900)] }),
      siparis({ source: 'mikro-fatura', mfKaynaksiz: true, lineItems: [kalem('Kaynaksız kalem', 9, 900)] }),
      siparis({ lineItems: [kalem('Çimento', 1, undefined)] }),
    ] }).siparis;
    expect(o.enCokSatan).toEqual([
      { ad: 'Çimento', miktar: 3, tutar: 100, tutariBilinmeyen: 1 },
      { ad: 'Kum', miktariBilinmeyen: 1, tutariBilinmeyen: 1 },
    ]);
  });

  it('en çok satan en fazla 10 satır', () => {
    const lineItems = Array.from({ length: 14 }, (_, i) => ({ sku: `u${i}`, name: `Ürün ${i}`, quantity: 1, price: i + 1 }));
    expect(ozet({ orders: [siparis({ lineItems })] }).siparis.enCokSatan).toHaveLength(10);
  });
});

describe('aday bölümü', () => {
  it('durum ve müşteri tipi; bilinmeyen değer diger\'e düşer', () => {
    const o = ozet({ leads: [aday(), aday({ status: 'Closed Won', customerType: 'Retail' }), aday({ status: 'constructor', customerType: undefined })] }).aday;
    expect(o.adet).toBe(3);
    expect(o.durum).toEqual({ New: 1, Contacted: 0, Qualified: 0, Proposal: 0, Negotiation: 0, Closed: 0, 'Closed Won': 1, 'Closed Lost': 0, diger: 1 });
    expect(o.musteriTipi).toEqual({ B2B: 1, Retail: 1, diger: 1 });
  });

  it('şehir ve sektör: sıra, 10 sınırı, diger, boş ad ve constructor adlı şehir', () => {
    const leads = [
      ...Array.from({ length: 3 }, () => aday({ city: 'constructor', sector: 'İnşaat' })),
      ...Array.from({ length: 2 }, () => aday({ city: '  ', sector: undefined })),
      ...['Şile', 'Çorum', 'Iğdır', 'İzmir', 'Adana', 'Bolu', 'Düzce', 'Erzurum', 'Ordu', 'Uşak'].map(city => aday({ city, sector: city })),
    ];
    const o = ozet({ leads }).aday;
    expect(o.sehir.liste.slice(0, 2)).toEqual([{ ad: 'constructor', adet: 3 }, { ad: '(belirtilmemiş)', adet: 2 }]);
    expect(o.sehir.liste.slice(2).map(x => x.ad)).toEqual(['Adana', 'Bolu', 'Çorum', 'Düzce', 'Erzurum', 'Iğdır', 'İzmir', 'Ordu']);
    expect(o.sehir.diger).toBe(2);
    expect(o.sektor.liste).toHaveLength(10);
    expect(o.sektor.diger).toBe(2);
  });
});

describe('envanter bölümü', () => {
  it('düşük / sıfır / eksi stok ve bilinmeyen sayaçları; stoğa göre artan, eşitlikte sku', () => {
    const o = ozet({ inventory: [
      stok({ sku: 'B', stockLevel: 0 }),
      stok({ sku: 'C', stockLevel: -2 }),
      stok({ sku: 'A', stockLevel: 0 }),
      stok({ sku: 'D', stockLevel: '4', lowStockThreshold: undefined, minStock: 6 }),
      stok({ sku: 'E', stockLevel: undefined }),
      stok({ sku: 'F', lowStockThreshold: undefined }),
      stok({ sku: 'G', category: 'Boya' }),
    ] }).envanter;
    expect(o).toMatchObject({ kalem: 7, esikAlti: 4, stokBilinmeyen: 1, esikBilinmeyen: 1, sifirStok: 2, eksiStok: 1 });
    expect(o.dusukStok).toEqual([
      { sku: 'C', ad: 'Kalem', stok: -2, esik: 5 },
      { sku: 'A', ad: 'Kalem', stok: 0, esik: 5 },
      { sku: 'B', ad: 'Kalem', stok: 0, esik: 5 },
      { sku: 'D', ad: 'Kalem', stok: 4, esik: 6 },
    ]);
    expect(o.kategori).toEqual({ liste: [{ ad: '(belirtilmemiş)', adet: 6 }, { ad: 'Boya', adet: 1 }], diger: 0 });
  });

  it('kategori ve düşük stok en fazla 15', () => {
    const inventory = Array.from({ length: 20 }, (_, i) => stok({ sku: `S${i}`, category: `Kategori ${i}`, stockLevel: 0 }));
    const o = ozet({ inventory }).envanter;
    expect(o.kategori.liste).toHaveLength(15);
    expect(o.kategori.diger).toBe(5);
    expect(o.dusukStok).toHaveLength(15);
    expect(o.esikAlti).toBe(20);
  });
});

describe('ciro, boş girdi, kesme ve boyut', () => {
  it('ciro sonlu sayıysa yazılır, değilse ciroBilinmiyor', () => {
    expect(ozet({ revenue: 1250 }).ciro).toBe(1250);
    const o = ozet({ revenue: NaN });
    expect(o).not.toHaveProperty('ciro');
    expect(o.ciroBilinmiyor).toBe(true);
  });

  it('boş girdi: sayaçlar 0, tutar ve tarih aralığı yok', () => {
    const o = ozet();
    expect(o.siparis.adet).toBe(0);
    expect(o.siparis).not.toHaveProperty('toplamTutar');
    expect(o.siparis).not.toHaveProperty('tarihAraligi');
    expect(o.siparis.enCokSatan).toEqual([]);
    expect(o.aday.sehir).toEqual({ liste: [], diger: 0 });
    expect(o.envanter.dusukStok).toEqual([]);
  });

  it('her dizgi en çok 80 karakter; 3000 stok + 600 sipariş + 300 adayda özet 20.000 karakteri aşmaz', () => {
    const uzun = (on: string, i: number) => `${on} ${i} ${'ş'.repeat(120)}`;
    const inventory = Array.from({ length: 3000 }, (_, i) => stok({ sku: uzun('SKU', i), name: uzun('Kalem', i), category: uzun('Kategori', i % 40), stockLevel: i % 7 }));
    const orders = Array.from({ length: 600 }, (_, i) => siparis({ lineItems: [{ sku: uzun('SKU', i % 50), name: uzun('Ürün', i % 50), quantity: 2, price: 10 }] }));
    const leads = Array.from({ length: 300 }, (_, i) => aday({ city: uzun('Şehir', i % 30), sector: uzun('Sektör', i % 30) }));
    const o = ozet({ orders, leads, inventory });
    const dizgiler: string[] = [];
    JSON.stringify(o, (_k, v: unknown) => { if (typeof v === 'string') dizgiler.push(v); return v; });
    expect(dizgiler.length).toBeGreaterThan(50);
    expect(Math.max(...dizgiler.map(d => d.length))).toBe(80);
    expect(o.siparis.enCokSatan).toHaveLength(10);
    expect(o.envanter.dusukStok).toHaveLength(15);
    expect(JSON.stringify(o).length).toBeLessThanOrEqual(20_000);
  });
});

describe('SIZINTI: yasak ve tipte olmayan alanlar özete girmez', () => {
  const isaretle = (alanlar: readonly string[], on: string): Alanlar => Object.fromEntries(alanlar.map(a => [a, `SIZINTI_${on}_${a}`]));
  const SIPARIS = ['customerName', 'customerEmail', 'customerPhone', 'shippingAddress', 'teslimatSehri', 'location', 'notes', 'musteriNotu', 'sistemNotu',
    'assignedTo', 'assignedDriver', 'deliveryPhoto', 'trackingNumber', 'iyzicoPaymentUrl', 'iyzicoToken', 'orderNumber', 'shopifyOrderId', 'mikroFaturaNo', 'ettn', 'shopifyRaw', 'fazladanAlan'];
  const ADAY = ['name', 'company', 'email', 'phone', 'taxId', 'taxOffice', 'address', 'authorizedContact', 'notes', 'activities', 'voiceNotes', 'mikroCariKod', 'cariKod', 'fazladanAlan'];
  const STOK = ['supplier', 'supplierSku', 'costPrice', 'cost', 'description', 'fazladanAlan'];

  it('özet metninde hiçbir işaret yok', () => {
    const o = ozet({
      orders: [siparis({ ...isaretle(SIPARIS, 'siparis'), lineItems: [{ sku: 'u', name: 'Ürün', quantity: 1, price: 1, ...isaretle(['fazladanAlan', 'costPrice'], 'satir') }] })],
      leads: [aday(isaretle(ADAY, 'aday'))],
      inventory: [stok({ ...isaretle(STOK, 'stok'), stockLevel: 0 })],
    });
    expect(o.envanter.dusukStok).toHaveLength(1);
    expect(o.siparis.enCokSatan).toHaveLength(1);
    expect(JSON.stringify(o)).not.toContain('SIZINTI');
  });
});
