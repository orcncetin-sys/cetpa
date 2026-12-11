/**
 * UretimPage.eksikTarih.test.tsx — canlı hata sınıfı «reading 'localeCompare'» (şartname `.wf/SARTNAME-duzeltme-depo-adsiz.md` K3).
 * `productionOrders` koleksiyonuna iki ayrı form iki ayrı alan adıyla yazar (`UretimPage` `plannedStart`, `ProductionModule` `startDate`);
 * `plannedStart`ı olmayan emir varken Üretim Emirleri tablosunun sıralaması çöküyordu. Eksik değer boş metin sayılır, tarih hücresi «—» basar.
 */
import { describe, it, expect, vi } from 'vitest';
import { render } from '@testing-library/react';
import UretimPage, { type P624Order, type P624Draft } from './UretimPage';

vi.mock('../components/ProductionModule', () => ({ default: () => null }));
vi.mock('../components/BOMPanel', () => ({ default: () => null }));
vi.mock('../lib/dbClient', () => ({
  doc: vi.fn(), collection: vi.fn(), addDoc: vi.fn(), updateDoc: vi.fn(), deleteDoc: vi.fn(), serverTimestamp: vi.fn(),
}));

const TASLAK: P624Draft = { productName: '', qty: '', workCenter: '', plannedStart: '', plannedEnd: '', priority: 'Normal', status: 'Planlandı' };
const emir = (id: string, productName: string, plannedStart?: string): P624Order => (
  { id, productName, qty: 1, plannedStart, plannedEnd: '', status: 'Planlandı', priority: 'Normal' } as P624Order
);

describe('UretimPage · plannedStart eksik emirle çökmez', () => {
  it('tarihsiz emir (ProductionModule `startDate` yazar) varken tablo çizilir; tarihli emirler sırasıyla, tarihsiz önce boş metin kuralıyla', () => {
    const { container } = render(
      <UretimPage
        currentLanguage="tr" isAuthenticated canAccess={() => true} hasFullAccess={() => true} setActiveTab={() => {}} toast={() => {}}
        p605Capacity={[]} p605ShowForm={false} setP605ShowForm={() => {}} p605Draft={{ line: '', maxCap: '', planned: '', actual: '' }}
        setP605Draft={() => {}} p605EditId={null} setP605EditId={() => {}}
        p624Orders={[emir('b', 'Geç', '2026-12-20'), emir('x', 'Tarihsiz'), emir('a', 'Erken', '2026-12-01')]}
        p624ShowForm={false} setP624ShowForm={() => {}} p624Draft={TASLAK} setP624Draft={() => {}}
        p637Horizon="30d" setP637Horizon={() => {}}
      />,
    );
    const satirlar = Array.from(container.querySelectorAll('table tbody tr')).filter(tr => /Tarihsiz|Geç|Erken/.test(tr.textContent ?? ''));
    expect(satirlar.map(tr => tr.querySelector('td')?.textContent)).toEqual(['Tarihsiz', 'Erken', 'Geç']);
    expect(satirlar[0].querySelectorAll('td')[3].textContent).toBe('—');
  });
});
