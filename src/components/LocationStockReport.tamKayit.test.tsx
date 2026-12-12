/**
 * LocationStockReport.tamKayit.test.tsx — KARAKTERİZASYON: lokasyon stok raporunda grupların adlandırılması ve sıralanması TAM kayıtlarla
 * bugünkü görünümü (şartname `.wf/SARTNAME-eksik-alan-cokmeleri.md` §5, kapsam tablosu #28). Ürün kodu değişmeden yeşil.
 * Grup sırası `localeCompare` (yerel ayar bağımsız değişkensiz) ile: bu dosya Node'un varsayılan yerel ayarında koşar.
 */
import { describe, it, expect } from 'vitest';
import { render } from '@testing-library/react';
import LocationStockReport from './LocationStockReport';
import type { LocationStock } from '../types';

const stok = (id: string, locationType: LocationStock['locationType'], locationId: string, locationName: string | undefined, quantity: number, productName: string): LocationStock =>
  ({ id, locationType, locationId, ...(locationName === undefined ? {} : { locationName }), productId: `p-${id}`, productName, quantity });

const STOKLAR = [
  stok('1', 'warehouse', 'd1', 'Işık Depo', 5, 'Çivi'),
  stok('2', 'vehicle', 'a1', 'İpek Araç', 3, 'Vida'),
  stok('3', 'warehouse', 'd2', 'Ilgaz Depo', 7, 'Bant'),
  stok('4', 'warehouse', 'd3', 'Ali Depo', 2, 'Tel'),
  stok('5', 'warehouse', 'd3', 'Ali Depo', 9, 'Dübel'),
  stok('6', 'warehouse', 'd4', 'Sıfır Depo', 0, 'Gizli'),
  stok('7', 'warehouse', 'd5', undefined, 4, 'Adsız Grup Ürünü'),
];

describe('Lokasyon stok raporu (#28) — bugünkü davranış', () => {
  it('gruplar ada göre sıralanır (yerel ayarsız localeCompare); adı olmayan grup kimliğiyle başlıkta; sıfır miktarlı satır ve grup gizlenir', () => {
    const { container } = render(<LocationStockReport currentLanguage="tr" locationStocks={STOKLAR} />);
    const basliklar = Array.from(container.querySelectorAll('span.font-bold.truncate')).map(s => s.textContent);
    expect(basliklar).toEqual(['Ali Depo', 'd5', 'Ilgaz Depo', 'İpek Araç', 'Işık Depo']);
    expect(container.textContent).not.toContain('Sıfır Depo');
    expect(container.textContent).not.toContain('Gizli');
  });
  it('grup içinde ürünler miktara göre azalan; grup toplamı yazılır', () => {
    const { container } = render(<LocationStockReport currentLanguage="tr" locationStocks={STOKLAR} />);
    const aliGrubu = Array.from(container.querySelectorAll('div.border.rounded-xl')).find(g => g.textContent?.includes('Ali Depo')) as HTMLElement;
    expect(Array.from(aliGrubu.querySelectorAll('p.truncate')).map(p => p.textContent)).toEqual(['Dübel', 'Tel']);
    expect(aliGrubu.textContent).toContain('11');   // 9 + 2
  });
});
