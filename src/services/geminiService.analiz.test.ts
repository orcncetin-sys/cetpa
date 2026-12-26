/**
 * geminiService.analiz.test.ts: pano analizi isteği (ham kayıt değil ÖZET gider) ve AI ucunun hata sözleşmesi.
 * Fikstür değerlerinin tümü uydurmadır. Ağ isteği yok.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../firebase', () => ({ auth: { currentUser: { getIdToken: async () => 'belirtec' } } }));

import { AiHatasi, analyzeDashboard, suggest8DRootCause, suggestFMEAMitigation } from './geminiService';
import { panoAnalizOzeti, type PanoAnalizGirdisi } from '../utils/pano/analizOzeti';
import type { InventoryItem, Lead, Order } from '../types';

type Alanlar = Record<string, unknown>;
const siparis = (a: Alanlar = {}): Order => ({ id: 's', customerName: 'Örnek', status: 'Pending', customerType: 'B2B', totalPrice: 100, url: '', createdAt: '2026-01-15', ...a }) as unknown as Order;
const aday = (a: Alanlar = {}): Lead => ({ id: 'a', name: 'Örnek Aday', company: 'Örnek', email: 'a@ornek.test', phone: '', status: 'New', customerType: 'B2B', assignedTo: '', ...a }) as unknown as Lead;
const stok = (a: Alanlar = {}): InventoryItem => ({ id: 'k', sku: 'SKU-1', name: 'Kalem', stockLevel: 10, lowStockThreshold: 5, prices: {}, costPrice: 1, ...a }) as unknown as InventoryItem;
const girdi = (g: Partial<PanoAnalizGirdisi> = {}): PanoAnalizGirdisi => ({ orders: [], leads: [], inventory: [], revenue: 0, ...g });

const fetchSahte = vi.fn();
const yanit = (status: number, json: () => Promise<unknown>) => ({ ok: status >= 200 && status < 300, status, json });
const tamam = () => yanit(200, async () => ({ text: 'rapor' }));
const govdeMetni = (): string => (fetchSahte.mock.calls[0][1] as { body: string }).body;
const govde = () => JSON.parse(govdeMetni()) as { prompt: string; thinkingLevel?: string; systemInstruction?: string };
const hata = async (): Promise<unknown> => analyzeDashboard(girdi()).then(() => { throw new Error('fırlatmadı'); }, (e: unknown) => e);

beforeEach(() => { vi.stubGlobal('fetch', fetchSahte); vi.spyOn(console, 'error').mockImplementation(() => {}); });
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); fetchSahte.mockReset(); });

describe('analyzeDashboard: istek', () => {
  it('özeti girintisiz taşır, düşünme düzeyi HIGH kalır, systemInstruction yok', async () => {
    fetchSahte.mockResolvedValue(tamam());
    const g = girdi({ orders: [siparis()], revenue: 1250 });
    await expect(analyzeDashboard(g)).resolves.toBe('rapor');
    expect(fetchSahte).toHaveBeenCalledTimes(1);
    expect(fetchSahte.mock.calls[0][0]).toBe('/api/ai/generate');
    expect(govde().prompt).toContain(JSON.stringify(panoAnalizOzeti(g)));
    expect(govde().thinkingLevel).toBe('HIGH');
    expect(govde()).not.toHaveProperty('systemInstruction');
  });

  it('dört başlık ve kural cümleleri istemdedir; sorulmayan konu başlık değildir', async () => {
    fetchSahte.mockResolvedValue(tamam());
    await analyzeDashboard(girdi());
    const p = govde().prompt;
    for (const parca of [
      '1. Sipariş ve satış durumu', '2. Müşteri adayı hunisi', '3. Envanter ve stok riski', '4. Öncelikli üç öneri',
      'Yalnız verilen özete dayan',
      'Veride olmayan konuda (nakit akışı, insan kaynakları, kârlılık, aylık büyüme) çıkarım yapma',
      '«bilinmeyen» sayaçları eksik veridir, sıfır değildir',
      'seçili tarih aralığının siparişlerini kapsar (tarihAraligi)',
      'Aday sayıları ve ciro da seçili tarih aralığıyla sınırlıdır (envanter güncel durumdur); aralık dışındaki adaylar özette yoktur',
      '«veri yok ya da erişilemiyor olabilir»', 'o bölümden eğilim ya da öneri çıkarma',
      'ciro (fatura kayıtlarını da içerir, kısmi olabilir) ile sipariş toplamı farklı kaynaklardır',
    ]) expect(p).toContain(parca);
    expect(p).not.toContain('departman verimliliği');
  });

  it.each([
    [undefined, 'Yanıtı Türkçe yaz.', 'Yanıtı İngilizce yaz.'],
    ['tr' as const, 'Yanıtı Türkçe yaz.', 'Yanıtı İngilizce yaz.'],
    ['en' as const, 'Yanıtı İngilizce yaz.', 'Yanıtı Türkçe yaz.'],
  ])('yanıt dili %s', async (dil, var_, yok) => {
    fetchSahte.mockResolvedValue(tamam());
    await analyzeDashboard(girdi(), { dil });
    expect(govde().prompt).toContain(var_);
    expect(govde().prompt).not.toContain(yok);
  });

  it('3000 stok + 600 sipariş + 300 adayda istek gövdesi 60.000 karakterin altında', async () => {
    fetchSahte.mockResolvedValue(tamam());
    const uzun = (on: string, i: number) => `${on} ${i} ${'ş'.repeat(120)}`;
    await analyzeDashboard(girdi({
      inventory: Array.from({ length: 3000 }, (_, i) => stok({ sku: uzun('SKU', i), name: uzun('Kalem', i), category: uzun('Kategori', i % 40), stockLevel: i % 7 })),
      orders: Array.from({ length: 600 }, (_, i) => siparis({ lineItems: [{ sku: uzun('SKU', i % 50), name: uzun('Ürün', i % 50), quantity: 2, price: 10 }] })),
      leads: Array.from({ length: 300 }, (_, i) => aday({ city: uzun('Şehir', i % 30), sector: uzun('Sektör', i % 30) })),
    }));
    expect(govdeMetni().length).toBeLessThan(60_000);
  });

  it('SIZINTI: yasak ve tipte olmayan alanlar istek gövdesinde yok', async () => {
    fetchSahte.mockResolvedValue(tamam());
    const isaretle = (alanlar: readonly string[], on: string): Alanlar => Object.fromEntries(alanlar.map(a => [a, `SIZINTI_${on}_${a}`]));
    await analyzeDashboard(girdi({
      orders: [siparis({
        ...isaretle(['customerName', 'customerEmail', 'customerPhone', 'shippingAddress', 'teslimatSehri', 'location', 'notes', 'musteriNotu', 'sistemNotu',
          'assignedTo', 'assignedDriver', 'deliveryPhoto', 'trackingNumber', 'iyzicoPaymentUrl', 'iyzicoToken', 'orderNumber', 'shopifyOrderId', 'mikroFaturaNo', 'ettn', 'shopifyRaw', 'fazladanAlan'], 'siparis'),
        lineItems: [{ sku: 'u', name: 'Ürün', quantity: 1, price: 1, ...isaretle(['fazladanAlan', 'costPrice'], 'satir') }],
      })],
      leads: [aday(isaretle(['name', 'company', 'email', 'phone', 'taxId', 'taxOffice', 'address', 'authorizedContact', 'notes', 'activities', 'voiceNotes', 'mikroCariKod', 'cariKod', 'fazladanAlan'], 'aday'))],
      inventory: [stok({ ...isaretle(['supplier', 'supplierSku', 'costPrice', 'cost', 'description', 'fazladanAlan'], 'stok'), stockLevel: 0 })],
    }));
    expect(govdeMetni()).not.toContain('SIZINTI');
  });
});

describe('AI ucu hata sözleşmesi', () => {
  it('503 + { error }: kod, sunucu iletisi ve değişmeyen message', async () => {
    fetchSahte.mockResolvedValue(yanit(503, async () => ({ error: 'AI is not configured.' })));
    const e = await hata();
    expect(e).toBeInstanceOf(AiHatasi);
    expect(e).toMatchObject({ kod: 503, sunucuIletisi: 'AI is not configured.', message: 'AI proxy 503' });
  });

  it.each([
    ['JSON olmayan gövde', async () => { throw new SyntaxError('Unexpected token <'); }],
    ['error alanı dizgi değil', async () => ({ error: { ayrinti: 1 } })],
    ['gövde null', async () => null],
  ])('500, %s: sunucu iletisi yok', async (_ad, json) => {
    fetchSahte.mockResolvedValue(yanit(500, json));
    expect(await hata()).toMatchObject({ kod: 500, sunucuIletisi: null, message: 'AI proxy 500' });
  });

  it.each([
    ['boş text', async () => ({ text: '' })],
    ['yalnız boşluk', async () => ({ text: ' \n\t ' })],
    ['text yok', async () => ({})],
    ['text dizgi değil', async () => ({ text: 5 })],
    ['gövde null', async () => null],
    ['JSON olmayan gövde', async () => { throw new SyntaxError('Unexpected token <'); }],
  ])('200 ama %s: AiHatasi', async (_ad, json) => {
    fetchSahte.mockResolvedValue(yanit(200, json));
    const e = await hata();
    expect(e).toBeInstanceOf(AiHatasi);
    expect(e).toMatchObject({ kod: 200, sunucuIletisi: null });
  });

  it('fetch reddi olduğu gibi fırlar', async () => {
    const ag = new TypeError('Failed to fetch');
    fetchSahte.mockRejectedValue(ag);
    expect(await hata()).toBe(ag);
  });

  it('FMEA ve 8D önerisi hatada yine sabit metin döndürür', async () => {
    fetchSahte.mockResolvedValue(yanit(502, async () => ({ error: 'x' })));
    await expect(suggestFMEAMitigation('hata modu', 'süreç')).resolves.toBe('Öneri alınamadı.');
    await expect(suggest8DRootCause('sorun')).resolves.toBe('Öneri alınamadı.');
  });
});
