// @vitest-environment jsdom
/**
 * InventoryPage.eksikAlan.test.tsx — EKSİK ALANLI kayıtla Stok sayfası: adı olmayan ürün «Ürün Maliyet Analizi» «İsim» sıralamasını, adı / lot no'su / SKU'su
 * olmayan lot «Lot / Seri No Takibi» aramasını düşürmez (şartname `.wf/SARTNAME-eksik-alan-cokmeleri.md` K1, K2; kapsam tablosu #25, #26).
 * GERÇEK `InventoryPage` çizilir (düzenek: `InventoryPage.tamKayit.test.tsx`). Örnek veri uydurmadır.
 */
import React, { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { InventoryItem } from '../types';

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

afterEach(() => cleanup());


type Kayit = Record<string, unknown>;

function Sarmal({ ek }: { ek: Record<string, unknown> }) {
  const [sirala, setSirala] = useState<'margin' | 'cost' | 'name'>('margin');
  const [arama, setArama] = useState('');
  const temel: Record<string, unknown> = {
    currentLanguage: 'tr', currentT: {}, hasFullAccess: () => true, user: { uid: 'k1' }, userRole: 'Admin', darkMode: false,
    inventory: [], inventoryMovements: [], inventoryCategories: ['Genel'], orders: [], warehouses: [], consignments: [],
    stockDiscrepancies: [], exchangeRates: null, fmtKpi: (v: number) => String(v), toast: () => {}, kpiCurrency: 'TRY', selectedCategory: 'all',
    p561ShowAll: false, p562ShowReservations: false, p568Overhead: 0, p568SortBy: sirala, setP568SortBy: setSirala, p574ValMethod: 'cost',
    p579Batches: [], p579ShowForm: false, p579Draft: {}, p579Search: arama, setP579Search: setArama, p584CountItems: [], p584Active: false, p584Finalizing: false, p584SessionId: null,
    p588Consign: [], p588ShowForm: false, p588Draft: {}, p611Period: '90d', p642Warranties: [], p642ShowForm: false, p642Draft: {}, p644Horizon: 3,
    ...ek,
  };
  const ozellikler = new Proxy(temel, { get: (t, k) => (k in t ? t[k as string] : () => {}) }) as unknown as React.ComponentProps<typeof InventoryPage>;
  return <InventoryPage {...ozellikler} />;
}

const MALIYET = 'Ürün Maliyet Analizi';
const LOT = '🏷️ Lot / Seri No Takibi';
async function ciz(ek: Record<string, unknown>) {
  render(<Sarmal ek={ek} />);
  await screen.findByText(LOT);
}
/** Başlığı içeren kartın gövde satırlarının tüm metni. */
function kartSatirMetinleri(baslik: string): string[] {
  const kart = screen.getByText(baslik).closest('.apple-card') as HTMLElement;
  return Array.from(kart.querySelectorAll('tbody tr')).map(tr => tr.textContent ?? '');
}
const KONUMLAR = [0, 1, 2];
function diz<T>(kucuk: T, buyuk: T, eksik: T, konum: number): T[] { const d = [kucuk, buyuk]; d.splice(konum, 0, eksik); return d; }

describe('Ürün Maliyet Analizi «İsim» sıralaması: adı olmayan ürün (#26)', () => {
  const urun = (id: string, ek: Kayit) => ({ id, sku: `SKU-${id}`, category: 'Genel', stockLevel: 5, lowStockThreshold: 1, price: 20, prices: {}, costPrice: 10, ...ek }) as unknown as InventoryItem;
  it.each(KONUMLAR)('adsız ürün %i. sırada: ekran düşmez, ürün listede ve «İsim» sıralamasında sonda', async konum => {
    const envanter = diz(urun('a', { name: 'Ali Tel' }), urun('b', { name: 'Vedat Vida' }), urun('c', {}), konum);
    await ciz({ inventory: envanter });
    await screen.findByText(MALIYET);
    fireEvent.click(screen.getByRole('button', { name: 'İsim' }));
    const satirlar = kartSatirMetinleri(MALIYET);
    expect(satirlar.length).toBe(3);
    expect(satirlar.map(m => (m.startsWith('Ali Tel') ? 'a' : m.startsWith('Vedat Vida') ? 'b' : 'c'))).toEqual(['a', 'b', 'c']);
  });
});

describe('Lot / Seri No araması: adı, lot no\'su ya da SKU\'su olmayan lot (#25)', () => {
  const ARA = 'SKU, ürün adı veya lot no ile ara...';
  const TAM = { expiryDate: '', location: '', status: 'Aktif' };
  const lotlar = (alan: string): Kayit[] => {
    const eksik: Kayit = { id: '3', sku: 'zzz', productName: 'zzz', batchNo: 'zzz', qty: 333, ...TAM }; delete eksik[alan];
    return [{ id: '1', sku: 'ali', productName: 'ali', batchNo: 'ali', qty: 111, ...TAM }, { id: '2', sku: 'vedat', productName: 'vedat', batchNo: 'vedat', qty: 222, ...TAM }, eksik];
  };
  const gorunen = () => kartSatirMetinleri(LOT).map(m => ['111', '222', '333'].find(i => m.includes(i)) ?? `?${m}`).sort();
  it.each(['productName', 'batchNo', 'sku'])('«%s» alanı olmayan lot: arama boşken listede; arama doluyken ekran düşmez ve eşleşmez', async alan => {
    await ciz({ p579Batches: lotlar(alan) });
    expect(gorunen()).toEqual(['111', '222', '333']);
    fireEvent.change(screen.getByPlaceholderText(ARA), { target: { value: 'ali' } });
    expect(gorunen()).toEqual(['111']);
  });
});
