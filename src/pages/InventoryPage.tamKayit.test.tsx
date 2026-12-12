// @vitest-environment jsdom
/**
 * InventoryPage.tamKayit.test.tsx — KARAKTERİZASYON: Stok sayfasındaki «Ürün Maliyet Analizi» sıralaması ve «Lot / Seri No Takibi» araması
 * TAM kayıtlarla bugünkü sonucu (şartname `.wf/SARTNAME-eksik-alan-cokmeleri.md` §5, kapsam tablosu #25, #26). Ürün kodu değişmeden yeşil.
 * GERÇEK `InventoryPage` çizilir; sıralama ve arama durumu sayfanın üstündeki sarmalayıcıda tutulur (App'in yaptığı gibi).
 * «İsim» sıralaması yerel ayar bağımsız değişkensiz `localeCompare` kullanır: bu dosya Node'un varsayılan yerel ayarında koşar.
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

const urun = (id: string, name: string, costPrice: number, price: number) =>
  ({ id, sku: `SKU-${id}`, name, category: 'Genel', stockLevel: 5, lowStockThreshold: 1, price, prices: {}, costPrice }) as unknown as InventoryItem;
const URUNLER = [urun('a', 'Işık Vida', 10, 20), urun('b', 'İpek Bant', 20, 25), urun('c', 'Ali Tel', 5, 8), urun('d', 'Ilgaz Çivi', 40, 44)];

const lot = (id: string, sku: string, productName: string, batchNo: string) => ({ id, sku, productName, batchNo, expiryDate: '', qty: 5, location: '', status: 'Aktif' });
const LOTLAR = [lot('1', 'LT-1', 'Işık Vida', 'PARTİ-A'), lot('2', 'LT-2', 'İpek Bant', 'PARTI-B'), lot('3', 'LT-3', 'Ali Tel', 'IL-3'), lot('4', 'LT-4', 'Ilgaz Çivi', 'ÇV-4')];

function Sarmal({ ek }: { ek: Record<string, unknown> }) {
  const [sirala, setSirala] = useState<'margin' | 'cost' | 'name'>('margin');
  const [arama, setArama] = useState('');
  const temel: Record<string, unknown> = {
    currentLanguage: 'tr', currentT: {}, hasFullAccess: () => true, user: { uid: 'k1' }, userRole: 'Admin', darkMode: false,
    inventory: URUNLER, inventoryMovements: [], inventoryCategories: ['Genel'], orders: [], warehouses: [], consignments: [],
    stockDiscrepancies: [], exchangeRates: null, fmtKpi: (v: number) => String(v), toast: () => {}, kpiCurrency: 'TRY', selectedCategory: 'all',
    p561ShowAll: false, p562ShowReservations: false, p568Overhead: 0, p568SortBy: sirala, setP568SortBy: setSirala, p574ValMethod: 'cost',
    p579Batches: LOTLAR, p579ShowForm: false, p579Draft: {}, p579Search: arama, setP579Search: setArama, p584CountItems: [], p584Active: false, p584Finalizing: false, p584SessionId: null,
    p588Consign: [], p588ShowForm: false, p588Draft: {}, p611Period: '90d', p642Warranties: [], p642ShowForm: false, p642Draft: {}, p644Horizon: 3,
    ...ek,
  };
  const ozellikler = new Proxy(temel, { get: (t, k) => (k in t ? t[k as string] : () => {}) }) as unknown as React.ComponentProps<typeof InventoryPage>;
  return <InventoryPage {...ozellikler} />;
}

/** Başlığı içeren kartın gövde satırlarının `kolon`. hücre metinleri. */
function kartSatirlari(baslik: string, kolon: number): string[] {
  const kart = screen.getByText(baslik).closest('.apple-card') as HTMLElement;
  return Array.from(kart.querySelectorAll('tbody tr')).map(tr => tr.querySelectorAll('td')[kolon]?.textContent ?? '');
}
const MALIYET = 'Ürün Maliyet Analizi';
/** Sayfa tembel yüklenen parçalar içerir: kartlar çizilene kadar beklenir (`findBy*`). */
async function ciz() {
  render(<Sarmal ek={{}} />);
  await screen.findByText('Ürün Maliyet Analizi');
  await screen.findByText('🏷️ Lot / Seri No Takibi');
}
const LOT = '🏷️ Lot / Seri No Takibi';

describe('Ürün Maliyet Analizi sıralaması (#26) — bugünkü davranış', () => {
  it('varsayılan «% Marj»: marja göre artan (en düşük marj üstte)', async () => {
    await ciz();
    expect(kartSatirlari(MALIYET, 0)).toEqual(['Ilgaz Çivi', 'İpek Bant', 'Ali Tel', 'Işık Vida']);
  });
  it('«Maliyet»: toplam maliyete göre azalan', async () => {
    await ciz();
    fireEvent.click(screen.getByRole('button', { name: 'Maliyet' }));
    expect(kartSatirlari(MALIYET, 0)).toEqual(['Ilgaz Çivi', 'İpek Bant', 'Işık Vida', 'Ali Tel']);
  });
  it('«İsim» (ada göre): artan, yerel ayar bağımsız değişkensiz localeCompare (Ali, Ilgaz, İpek, Işık)', async () => {
    await ciz();
    fireEvent.click(screen.getByRole('button', { name: 'İsim' }));
    expect(kartSatirlari(MALIYET, 0)).toEqual(['Ali Tel', 'Ilgaz Çivi', 'İpek Bant', 'Işık Vida']);
  });
});

describe('Lot / Seri No araması (#25) — bugünkü davranış', () => {
  const ARA = 'SKU, ürün adı veya lot no ile ara...';
  const lotlar = () => kartSatirlari(LOT, 2);
  it('süzgeçsiz: dört lot giriş sırasında', async () => {
    await ciz();
    expect(lotlar()).toEqual(['PARTİ-A', 'PARTI-B', 'IL-3', 'ÇV-4']);
  });
  it('karışık harfli sorgu: «aLİ» (İ → noktalı) bulamaz, «aLi tEl» bulur; SKU «lt-4» ve lot no «çv» bulur', async () => {
    await ciz();
    const kutu = screen.getByPlaceholderText(ARA);
    fireEvent.change(kutu, { target: { value: 'aLİ' } });
    expect(lotlar()).toEqual([]);
    fireEvent.change(kutu, { target: { value: 'aLi tEl' } });
    expect(lotlar()).toEqual(['IL-3']);
    fireEvent.change(kutu, { target: { value: 'lt-4' } });
    expect(lotlar()).toEqual(['ÇV-4']);
    fireEvent.change(kutu, { target: { value: 'ÇV' } });
    expect(lotlar()).toEqual(['ÇV-4']);
  });
  it('«İ» / «ı» sorguları: «İPEK» bulur, «ipek» bulamaz; «IŞıK» bulur, «IŞIK» ve «ışık» bulamaz; «parti» iki lotu da bulur, «partı» hiçbirini', async () => {
    await ciz();
    const kutu = screen.getByPlaceholderText(ARA);
    fireEvent.change(kutu, { target: { value: 'İPEK' } });
    expect(lotlar()).toEqual(['PARTI-B']);
    fireEvent.change(kutu, { target: { value: 'ipek' } });
    expect(lotlar()).toEqual([]);
    fireEvent.change(kutu, { target: { value: 'IŞıK' } });
    expect(lotlar()).toEqual(['PARTİ-A']);
    fireEvent.change(kutu, { target: { value: 'IŞIK' } });
    expect(lotlar()).toEqual([]);
    fireEvent.change(kutu, { target: { value: 'ışık' } });
    expect(lotlar()).toEqual([]);
    fireEvent.change(kutu, { target: { value: 'parti' } });
    expect(lotlar()).toEqual(['PARTİ-A', 'PARTI-B']);   // «PARTİ-A» → «parti» + birleşik nokta: önek yine eşleşir
    fireEvent.change(kutu, { target: { value: 'partı' } });
    expect(lotlar()).toEqual([]);
  });
});
