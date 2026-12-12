/**
 * StockCountModal.tamKayit.test.tsx — KARAKTERİZASYON: hızlı stok sayımı penceresindeki ürün araması TAM kayıtlarla bugünkü sonucu
 * (şartname `.wf/SARTNAME-eksik-alan-cokmeleri.md` §5, kapsam tablosu #27). Ürün kodu değişmeden yeşil.
 * Arama `toLowerCase()` ile (Türkçe harf katlaması YOK); ad ve stok kodu aranır. GERÇEK `StockCountModal` çizilir.
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import StockCountModal from './StockCountModal';
import type { InventoryItem } from '../types';

vi.mock('../lib/dbClient', async () => ({
  ...(await import('../hooks/useArkaPlanIsi.testDuzenegi')).dbClientSahtesi,
  updateDoc: vi.fn(), serverTimestamp: () => 'TS',
}));

const urun = (id: string, name: string, sku: string): InventoryItem =>
  ({ id, name, sku, category: 'Genel', stockLevel: 3, lowStockThreshold: 1, price: 10 }) as unknown as InventoryItem;
const URUNLER = [urun('1', 'Işık Vida', 'ÇV-1'), urun('2', 'İpek Bant', 'IB-2'), urun('3', 'Ali Tel', 'AT-3'), urun('4', 'Ilgaz Çivi', 'ÇC-4')];

function ac() {
  render(<StockCountModal isOpen onClose={() => {}} inventory={URUNLER} currentLanguage="tr" onSuccess={() => {}} onError={() => {}} />);
  return screen.getByPlaceholderText('Ürün ara…');
}
const adlar = () => URUNLER.map(u => u.name).filter(ad => screen.queryByText(ad) !== null);

describe('Stok sayımı penceresi araması (#27) — bugünkü davranış', () => {
  it('süzgeçsiz: dört ürün giriş sırasında', () => {
    ac();
    expect(adlar()).toEqual(['Işık Vida', 'İpek Bant', 'Ali Tel', 'Ilgaz Çivi']);
  });
  it('karışık harfli sorgu «aLi tEl» ve stok kodu «at-3», «çv» (Ç → ç)', () => {
    const kutu = ac();
    fireEvent.change(kutu, { target: { value: 'aLi tEl' } });
    expect(adlar()).toEqual(['Ali Tel']);
    fireEvent.change(kutu, { target: { value: 'at-3' } });
    expect(adlar()).toEqual(['Ali Tel']);
    fireEvent.change(kutu, { target: { value: 'ÇV' } });
    expect(adlar()).toEqual(['Işık Vida']);
  });
  it('«İ» / «ı» sorguları: «İPEK» bulur, «ipek» bulamaz; «ILGAZ» bulur, «ıl» bulamaz; «IŞıK» bulur, «IŞIK» ve «ışık» bulamaz', () => {
    const kutu = ac();
    fireEvent.change(kutu, { target: { value: 'İPEK' } });
    expect(adlar()).toEqual(['İpek Bant']);
    fireEvent.change(kutu, { target: { value: 'ipek' } });
    expect(adlar()).toEqual([]);
    fireEvent.change(kutu, { target: { value: 'ILGAZ' } });
    expect(adlar()).toEqual(['Ilgaz Çivi']);
    fireEvent.change(kutu, { target: { value: 'ıl' } });
    expect(adlar()).toEqual([]);
    fireEvent.change(kutu, { target: { value: 'IŞıK' } });
    expect(adlar()).toEqual(['Işık Vida']);
    fireEvent.change(kutu, { target: { value: 'IŞIK' } });
    expect(adlar()).toEqual([]);
    fireEvent.change(kutu, { target: { value: 'ışık' } });
    expect(adlar()).toEqual([]);
  });
});
