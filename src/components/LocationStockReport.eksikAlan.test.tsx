/**
 * LocationStockReport.eksikAlan.test.tsx — adı da kimliği de olmayan lokasyon grubu raporu düşürmez: grup «—» başlığıyla listede kalır ve sırada SONA gider
 * (şartname `.wf/SARTNAME-eksik-alan-cokmeleri.md` K1, K3; kapsam tablosu #28). GERÇEK `LocationStockReport` çizilir.
 */
import { describe, it, expect } from 'vitest';
import { render } from '@testing-library/react';
import LocationStockReport from './LocationStockReport';
import type { LocationStock } from '../types';

const stok = (id: string, locationName: unknown, locationId: unknown, productName: string): LocationStock => {
  const s: Record<string, unknown> = { id, locationType: 'warehouse', productId: `p-${id}`, productName, quantity: 3 };
  if (locationName !== undefined) s.locationName = locationName;
  if (locationId !== undefined) s.locationId = locationId;
  return s as unknown as LocationStock;
};
const basliklar = (stoklar: LocationStock[]) => {
  const { container } = render(<LocationStockReport currentLanguage="tr" locationStocks={stoklar} />);
  return Array.from(container.querySelectorAll('span.font-bold.truncate')).map(s => s.textContent);
};

describe('Lokasyon stok raporu: adı ve kimliği olmayan grup (#28)', () => {
  it.each([0, 1, 2])('adsız grup %i. sırada: rapor düşmez, grup «—» başlığıyla listede ve sonda', konum => {
    const liste = [stok('1', 'Ali Depo', 'd1', 'Çivi'), stok('2', 'Vedat Depo', 'd2', 'Vida')];
    liste.splice(konum, 0, stok('3', undefined, undefined, 'Tel'));
    expect(basliklar(liste)).toEqual(['Ali Depo', 'Vedat Depo', '—']);
  });
  it('adı metin olmayan grup kimliğiyle, kimliği de olmayan «—» ile başlar', () => {
    expect(basliklar([stok('1', { ad: 'x' }, 'd9', 'Çivi'), stok('2', null, undefined, 'Vida'), stok('3', 'Ali Depo', 'd1', 'Tel')])).toEqual(['Ali Depo', 'd9', '—']);
  });
});
