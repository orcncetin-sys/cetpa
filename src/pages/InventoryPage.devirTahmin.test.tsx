// @vitest-environment jsdom
/**
 * InventoryPage.devirTahmin.test.tsx — «Stok Devir Hızı» ve «Talep Tahmini» kartları Mikro hareketlerini sayar (onarım turu 2, O2-4).
 *
 * NEDEN VAR: iki kart ham Mikro satırını (`sth_*`) Cetpa şemasıyla (`type`, `productName`) okuyordu; Mikro hareketleri hiç sayılmıyordu.
 * Artık sayfa hareketleri BİR kez normalleştirir, kartlar ürünü `productId` / `sku` ile (adla değil) eşler, alt satır «son N hareketten»
 * der (kartlar yalnız istemcideki en yeni hareketlerle hesaplar), yönü / miktarı okunamayan satır sayılmaz.
 *
 * D1 (08.12.2026): «satılan» = yalnız SATIŞ satırları, satış iadesi düşülür; alış iadesi (4 / çıkış / iade) ve alış satılana girmez;
 * sınıfı okunamayan satır (evrak tipi 2) sayılmaz ve sayaca girer. Sınıflayıcı stok maliyet dökümüyle ORTAK.
 *
 * Elle hesap (bugün = 08.12.2026 12:00, dönem 90 gün):
 *   DYO-15 (stok 10): satış 4 (3 gün önce) + 6 (20 gün önce) + Cetpa çıkış 5 (ürün kimliğiyle, 10 gün önce) − satış iadesi 2 (5 gün önce) = 13
 *                     → devir 13/10·(365/90) = 5,3x; alış iadesi 3 SATILANA GİRMEZ
 *   ISI-5  (stok 20): satış 8 (45 gün önce) → devir 8/20·(365/90) = 1,6x; alış 50 ve evrak tipi 2 çıkışı 9 sayılmaz (1 satır okunamadı)
 * Talep tahmini (30 gün): DYO-15 son 30g = 13, önceki 30g = 0 (ISI-5'in 45 gün öncesi önceki dönemde: 8).
 */
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import type { InventoryItem, InventoryMovement } from '../types';

vi.mock('../components/InventoryView', () => ({ default: () => null }));
vi.mock('../components/AIInlineNudge', () => ({ default: () => null }));
vi.mock('../components/GecmisSayimlar', () => ({ default: () => null }));
vi.mock('../components/KurUyarisi', () => ({ default: () => null }));
vi.mock('../components/KpiCurrencyToggle', () => ({ default: () => null }));
vi.mock('../lib/dbClient', async () => ({
  ...(await import('../hooks/useArkaPlanIsi.testDuzenegi')).dbClientSahtesi,
  addDoc: vi.fn(), updateDoc: vi.fn(), deleteDoc: vi.fn(), setDoc: vi.fn(), serverTimestamp: () => 'TS',
}));

import InventoryPage from './InventoryPage';

const GUN = 86_400_000;
const SIMDI = Date.parse('2026-12-08T12:00:00');
const gunOnce = (n: number): string => new Date(SIMDI - n * GUN).toISOString();
const urun = (id: string, sku: string, name: string, stockLevel: number) =>
  ({ id, sku, name, category: 'Boya', stockLevel, lowStockThreshold: 5, price: 100, prices: {} }) as unknown as InventoryItem;
const ham = (o: Record<string, unknown>) => ({ id: `m${Math.random()}`, ...o }) as unknown as InventoryMovement;
const mk = (sku: string, evraktip: unknown, tip: unknown, iade: unknown, miktar: unknown, tarih: string) =>
  ham({ sth_stok_kod: sku, sth_evraktip: evraktip, sth_tip: tip, sth_normal_iade: iade, sth_miktar: miktar, sth_tarih: tarih });

const URUNLER = [urun('u1', 'DYO-15', 'DYO Boya 15 L', 10), urun('u2', 'ISI-5', 'ISI YALITIM', 20)];
const HAREKETLER = [
  mk('DYO-15', 4, 1, 0, 4, gunOnce(3)),     // satış
  mk('DYO-15', 4, 1, 0, 6, gunOnce(20)),    // satış
  ham({ type: 'out', productId: 'u1', productName: 'ESKİ AD', quantity: 5, timestamp: gunOnce(10) }),   // Cetpa çıkışı
  mk('DYO-15', 3, 0, 1, 2, gunOnce(5)),     // satış iadesi: düşer
  mk('DYO-15', 4, 1, 1, 3, gunOnce(4)),     // alış iadesi: satılana girmez
  mk('ISI-5', 4, 1, 0, 8, gunOnce(45)),     // satış
  mk('ISI-5', 3, 0, 0, 50, gunOnce(2)),     // alış: sayılmaz
  mk('ISI-5', 2, 1, 0, 9, gunOnce(2)),      // evrak tipi 2 çıkışı: sayılmaz, sınıflandırılamayan
];

/** Beklenen alanlar dışındaki özellikler (ayarlayıcılar ve açık / kapalı durumları) için güvenli varsayılan. */
function ozellikler(hareketler: InventoryMovement[]): React.ComponentProps<typeof InventoryPage> {
  const temel: Record<string, unknown> = {
    currentLanguage: 'tr', currentT: {}, hasFullAccess: () => true, user: { uid: 'k1' }, userRole: 'Admin', darkMode: false,
    inventory: URUNLER, inventoryMovements: hareketler, inventoryCategories: ['Boya'], orders: [], warehouses: [], consignments: [],
    stockDiscrepancies: [], exchangeRates: null, fmtKpi: (v: number) => String(v), toast: () => {}, kpiCurrency: 'TRY', selectedCategory: 'all',
    p561ShowAll: false, p562ShowReservations: false, p568Overhead: 0, p568SortBy: 'margin', p574ValMethod: 'cost',
    p579Batches: [], p579ShowForm: false, p579Draft: {}, p579Search: '', p584CountItems: [], p584Active: false, p584Finalizing: false, p584SessionId: null,
    p588Consign: [], p588ShowForm: false, p588Draft: {}, p611Period: '90d', p642Warranties: [], p642ShowForm: false, p642Draft: {}, p644Horizon: 3,
  };
  return new Proxy(temel, { get: (t, k) => (k in t ? t[k as string] : () => {}) }) as unknown as React.ComponentProps<typeof InventoryPage>;
}

const kartMetni = async (baslik: RegExp): Promise<HTMLElement> => {
  const h = await screen.findByText(baslik);
  const kart = h.closest('.apple-card, .bg-white');
  if (!(kart instanceof HTMLElement)) throw new Error('kart bulunamadı');
  return kart;
};

beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(SIMDI); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe('Stok Devir Hızı kartı', () => {
  it('ham Mikro SATIŞLARI sayılır, satış iadesi düşer; alış, alış iadesi, evrak tipi 2 çıkışı ve 90 gün dışı sayılmaz; ürün kimliğiyle eşleşir, ad değişse de', async () => {
    render(<InventoryPage {...ozellikler(HAREKETLER)} />);
    const kart = await kartMetni(/Stok Devir Hızı/);
    const satirlar = within(kart).getAllByRole('row').slice(1).map(r => Array.from(r.querySelectorAll('td')).map(td => td.textContent));
    expect(satirlar).toEqual([
      ['DYO Boya 15 L', 'DYO-15', '10', '13', '5.3x'],
      ['ISI YALITIM', 'ISI-5', '20', '8', '1.6x'],
    ]);
  });

  it('alt satır «son N hareketten» der (N = sayfaya gelen satır sayısı), «yalnız satış satırları, satış iadesi düşüldü» der ve okunamayan satırı söyler', async () => {
    render(<InventoryPage {...ozellikler(HAREKETLER)} />);
    const kart = await kartMetni(/Stok Devir Hızı/);
    expect(kart.textContent).toContain('Son 8 hareketten hesaplandı');
    expect(kart.textContent).toContain('yalnız satış satırları, satış iadesi düşüldü');
    expect(kart.textContent).toContain('1 satırın sınıfı (satış / iade) ya da miktarı okunamadı, sayılmadı');
  });

  it('Cetpa biçimli hareketler eskisi gibi sayılır', async () => {
    render(<InventoryPage {...ozellikler([ham({ type: 'out', productId: 'u2', productName: 'ISI YALITIM', quantity: 10, timestamp: gunOnce(5) })])} />);
    const satir = within(await kartMetni(/Stok Devir Hızı/)).getAllByRole('row')[1];
    expect(Array.from(satir.querySelectorAll('td')).map(td => td.textContent)).toEqual(['ISI YALITIM', 'ISI-5', '20', '10', '2.0x']);
  });
});

describe('Talep Tahmini kartı', () => {
  it('ham Mikro satışlarıyla satır üretir (satış iadesi düşer, alış iadesi girmez): son 30 gün toplamı ve not', async () => {
    render(<InventoryPage {...ozellikler(HAREKETLER)} />);
    const kart = await kartMetni(/Talep Tahmini/);
    expect(kart.textContent).toContain('Son 30 gün: 13 adet');
    expect(kart.textContent).not.toContain('ISI YALITIM');   // ISI-5'in çıkışı 45 gün önce: son 30 günde yok
    expect(kart.textContent).toContain('Son 8 hareketten hesaplandı');
    expect(kart.textContent).toContain('yalnız satış satırları, satış iadesi düşüldü');
  });
});
