/**
 * RaporlarPage.raporPdf.test.tsx — yönetim raporu CETPA rapor biçiminde (şartname «CETPA rapor kabuğu» § 2, RK5, RK7, RK8).
 * GERÇEK `RaporlarPage` çizilir, «PDF Rapor» düğmesine basılır; gerçek jsPDF'e basılan metin, sayfa ve Y ölçülür.
 * Veri uydurmadır; Mikro fatura kancası boş liste döndürür (canlıya / Firebase'e istek yok).
 */
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, act, cleanup, waitFor } from '@testing-library/react';
import { bugunAnahtari } from '../utils/zaman';
import { kayit, basilanMetin, raporPdfKaydiKur, ornekLogoTaklidi } from '../test/raporPdfKaydi';
import type { Order, InventoryItem } from '../types';

vi.mock('../firebase', () => ({
  db: {}, storage: {},
  auth: { currentUser: { uid: 'u-1', getIdToken: async () => 'belirtec' }, onAuthStateChanged: () => () => {} },
}));
vi.mock('../hooks/useMikroFaturalar', async (asil) => {
  const a = await asil<typeof import('../hooks/useMikroFaturalar')>();
  return { ...a, useMikroFaturalar: () => [], useCariAdMap: () => new Map<string, string>() };
});
vi.mock('../components/ReportsDashboard', () => ({ default: () => null }));
vi.mock('../components/DemandForecastPanel', () => ({ default: () => null }));
vi.mock('../components/AnalyticsPanel', () => ({ default: () => null }));

import RaporlarPage from './RaporlarPage';

raporPdfKaydiKur();
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const sip = (id: string, ad: string | undefined, tutar: number | undefined, status: Order['status']): Order =>
  ({ id, customerName: ad, totalPrice: tutar, status, createdAt: '2026-03-10T12:00:00.000Z', lineItems: [] }) as unknown as Order;
const stok = (i: number, ek: Record<string, unknown> = {}): InventoryItem =>
  ({ id: `u${i}`, sku: `ORN-${i}`, name: `Örnek Ürün ${i}`, stockLevel: 1, lowStockThreshold: 5, ...ek }) as unknown as InventoryItem;

async function indir(orders: Order[], inventory: InventoryItem[], ornek = '') {
  const bos = () => {};
  render(
    <RaporlarPage
      canAccess={() => true} hasFullAccess={() => true} currentLanguage="tr" currentT={{}}
      orders={orders} leads={[]} inventory={inventory} exchangeRates={null} userRole="Admin" employees={[]}
      appQuotations={[]} inventoryMovements={[]} recurringOrders={[]} appReportsTab="ik" setAppReportsTab={bos}
      onNavigate={bos} onMusteriAc={bos} p570Targets={{ revenue: null, orders: null, avgOrderVal: null, leadConv: null }}
      setP570Targets={bos} fmtKpi={v => String(v)}
    />,
  );
  await act(async () => { for (let i = 0; i < 4; i++) await Promise.resolve(); });
  ornekLogoTaklidi();
  kayit.ornek = ornek;
  fireEvent.click(screen.getByRole('button', { name: /PDF Rapor/ }));
  await waitFor(() => expect(kayit.ad).not.toBe(''), { timeout: 15_000 });
}
const bul = (metin: string | RegExp) => {
  const y = kayit.yazilar.find(x => (typeof metin === 'string' ? x.metin === metin : metin.test(x.metin)));
  if (!y) throw new Error(`basılmadı: ${String(metin)}\n${basilanMetin()}`);
  return y;
};

describe('Yönetim raporu PDF — CETPA rapor biçimi', () => {
  it('üst bilgi, üç numaralı bölüm, Türkçe durum, 2 haneli «TL» ciro, iki not, tek alt bilgi, eski dosya adı', async () => {
    await indir(
      [sip('a', 'Örnek Yapı', 125000, 'Pending'), sip('b', 'Deneme İnşaat', 84000.5, 'Processing'), sip('c', 'Örnek Yapı', 5000, 'Shipped'),
        sip('d', 'Sınama Ticaret', 2500, 'Delivered'), sip('e', 'Sınama Ticaret', 900, 'Cancelled'), sip('f', undefined, 100, 'Delivered'),
        sip('g', 'Deneme İnşaat', undefined, 'Delivered')],
      [stok(1), stok(2), stok(3, { stockLevel: undefined })],
      'yonetim-raporu.pdf',
    );
    const metin = basilanMetin();
    for (const beklenen of ['Yönetim Raporu', 'Yönetim raporu', 'Kaynak: CETPA uygulaması siparişleri ve bu yılın Mikro satış faturaları.',
      'Sipariş özeti', 'En yüksek cirolu müşteriler', 'Kritik stok uyarıları', 'Bekliyor', 'Hazırlanıyor', 'Kargoda', 'Teslim Edildi',
      'İptal Edildi', '130.000,00 TL', '84.000,50 TL', 'Deneme İnşaat (1 tutarsız)', 'ORN-1',
      'siparişin müşteri kimliği yok', 'kaydın tutarı okunamadı', 'ÇETPA · Yönetim Raporu · Şirket içi, gizli', 'Sayfa 1 / 1']) {
      expect(metin).toContain(beklenen);
    }
    expect(metin).not.toMatch(/Pending|Processing|Shipped|Delivered|Cancelled|₺|cetpa\.com\.tr/);
    expect(['1', '2', '3'].map(n => bul(n).sayfa)).toEqual([1, 1, 1]);
    // İki not ve 3. bölüm alt alta (üst üste binmez).
    expect(bul(/kaydın tutarı okunamadı/).y).toBeGreaterThan(bul(/müşteri kimliği yok/).y);
    expect(bul('Kritik stok uyarıları').y).toBeGreaterThan(bul(/kaydın tutarı okunamadı/).y);
    expect(metin).toContain('listeye alınmadı');
    // Sayım HAM durumla yapılır; etiket yalnız basılır (durum hücresinin ardından adet gelir).
    const sira = kayit.yazilar.map(y => y.metin);
    expect([sira[sira.indexOf('Bekliyor') + 1], sira[sira.indexOf('Teslim Edildi') + 1]]).toEqual(['1', '3']);
    expect(kayit.ad).toBe(`cetpa-rapor-${bugunAnahtari()}.pdf`);
  });

  it('not ikinci sayfaya geçince 3. bölüm AYNI sayfada, notun altında başlar', async () => {
    // Yalnız en yüksek cirolu müşterinin adı uzatılır: ikinci tablo sayfa dibine iner, notlar sığmaz.
    const uzunAd = `Örnek Müşteri ${'Yapı Malzemeleri Sanayi ve Ticaret '.repeat(UZUN_AD_TEKRARI)}`;
    await indir(
      [sip('m0', uzunAd, 9000, 'Delivered'), ...Array.from({ length: 4 }, (_, i) => sip(`m${i + 1}`, `Örnek Müşteri ${i + 1}`, 1000 * (i + 1), 'Delivered')),
        sip('k', undefined, 100, 'Delivered'), sip('t', 'Kısa', undefined, 'Delivered')],
      [stok(1)],
      'yonetim-raporu-iki-sayfa.pdf',
    );
    const not = bul(/kaydın tutarı okunamadı/);
    const bolum = bul('Kritik stok uyarıları');
    expect(not.sayfa).toBe(2);
    expect(bolum.sayfa).toBe(2);
    expect(bolum.y).toBeGreaterThan(not.y);
    expect(basilanMetin()).toContain('Sayfa 2 / 2');
    // Uzun ad ciro sütununu daraltmaz: «TL» alt satıra inmez.
    expect(kayit.yazilar.map(y => y.metin)).toEqual(expect.arrayContaining(['9.000,00 TL', '4.000,00 TL']));
  });
});

/** Müşteri adını çok satıra sardıran tekrar sayısı. */
const UZUN_AD_TEKRARI = 144;
