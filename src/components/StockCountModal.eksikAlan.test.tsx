/**
 * StockCountModal.eksikAlan.test.tsx — adı ya da stok kodu olmayan ürün hızlı sayım penceresinin aramasını düşürmez: arama boşken ürün listede,
 * arama doluyken ekran düşmez ve eksik alanlı ürün eşleşmez (şartname `.wf/SARTNAME-eksik-alan-cokmeleri.md` K1; kapsam tablosu #27).
 * GERÇEK `StockCountModal` çizilir (düzenek: `StockCountModal.tamKayit.test.tsx`). Örnek veri uydurmadır.
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import StockCountModal from './StockCountModal';
import type { InventoryItem } from '../types';

vi.mock('../lib/dbClient', async () => ({
  ...(await import('../hooks/useArkaPlanIsi.testDuzenegi')).dbClientSahtesi,
  updateDoc: vi.fn(), serverTimestamp: () => 'TS',
}));

type Kayit = Record<string, unknown>;
const urun = (id: string, ek: Kayit) => ({ id, category: 'Genel', stockLevel: 3, lowStockThreshold: 1, price: 10, ...ek }) as unknown as InventoryItem;

describe('Stok sayımı penceresi araması: adı ya da stok kodu olmayan ürün (#27)', () => {
  it.each(['name', 'sku'])('«%s» alanı olmayan ürün: arama boşken listede; arama doluyken ekran düşmez ve eşleşmez', alan => {
    const eksik: Kayit = { id: '3', name: 'zzz', sku: 'zzz' }; delete eksik[alan];
    const envanter = [urun('1', { name: 'ali', sku: 'ali' }), urun('2', { name: 'vedat', sku: 'vedat' }), urun('3', eksik)];
    render(<StockCountModal isOpen onClose={() => {}} inventory={envanter} currentLanguage="tr" onSuccess={() => {}} onError={() => {}} />);
    const kutu = screen.getByPlaceholderText('Ürün ara…');
    const satirSayisi = () => document.querySelectorAll('input[type="number"]').length;
    expect(satirSayisi()).toBe(3);
    fireEvent.change(kutu, { target: { value: 'ali' } });
    expect(satirSayisi()).toBe(1);
    fireEvent.change(kutu, { target: { value: '' } });
    expect(satirSayisi()).toBe(3);
  });
});
