/**
 * CRMPage.sozlesmeler.test.tsx — CRM «Sözleşmeler» listesi `App.tsx`'in `contracts` dinleyicisinden gelen veriyle dolar (O4-B1, 08.12.2026).
 * Eskiden liste setter'sız boş yerel durumdan okunuyordu: form «kaydedildi» diyor, liste hep boştu.
 *   • kayıtlı sözleşme listede; 30 gün içinde bitenler için uyarı bandı çıkar;
 *   • başka ekranın (Hukuk) farklı alanlarla yazdığı satır çökmeden «—» ile çizilir (alan uydurulmaz);
 *   • boş koleksiyon → «Henüz sözleşme yok».
 * Ağır ve ilgisiz alt bileşenler boş çizilir (CRMPage.mfKaynaksiz.test.tsx kalıbı).
 */
import React from 'react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, act, cleanup } from '@testing-library/react';
import { UserRole } from '../types';
import { useAppStore } from '../store/appStore';
import CRMPage, { type CrmSozlesme } from './CRMPage';

vi.mock('../firebase', () => ({
  db: {}, storage: {},
  auth: { currentUser: { uid: 'u-1', getIdToken: async () => 'belirtec' }, onAuthStateChanged: () => () => {} },
}));
vi.mock('../lib/dbClient', async (asil) => {
  const a = await asil<typeof import('../lib/dbClient')>();
  return { ...a, onSnapshot: vi.fn(() => () => {}) };
});
vi.mock('../components/CariEkstrePanel', () => ({ default: () => null }));
vi.mock('../components/MutabakatPanel', () => ({ default: () => null }));
vi.mock('../components/DealerCommissionPanel', () => ({ default: () => null }));
vi.mock('../components/AccountingModule', () => ({ default: () => null }));
vi.mock('../components/B2BPortal', () => ({ default: () => null }));
vi.mock('../components/SatisAjaniPanel', () => ({ default: () => null }));
vi.mock('../components/AIInlineNudge', () => ({ default: () => null }));

const gunSonra = (n: number): string => {
  const d = new Date(); d.setDate(d.getDate() + n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

async function ac(contracts: CrmSozlesme[]): Promise<HTMLElement> {
  useAppStore.setState({ userRole: UserRole.Admin, companyId: 'CETPA' });
  const bos = () => {};
  const { container } = render(
    <React.Suspense fallback={null}>
      <CRMPage
        crmTab="sozlesmeler" setCrmTab={bos} monthlyTarget={1000} monthlyTargets={{}} saveMonthlyTarget={bos}
        selectedLead={null} setSelectedLead={bos} hasFullAccess={() => true}
        currentLanguage="tr" currentT={{}} orders={[]} leads={[]} inventory={[]} exchangeRates={null} employees={[]}
        userRole={UserRole.Admin} user={{ uid: 'u-1', email: 'u@example.test' }} kpiCurrency="TRY" setKpiCurrency={bos}
        appQuotations={[]} activeTab="crm" darkMode={false} warehouses={[]} supportTickets={[]} commissionRules={[]} p549Iadeler={[]}
        contracts={contracts}
        trackView={bos} setIsEditingLead={bos} setEmailCompose={bos} handleToggleOrderPaid={bos} openConfirm={bos} toast={bos}
        setActiveTab={bos} setIsAddingLead={bos} setSelectedOrder={bos} setIsAddingOrder={bos} logAuditAction={async () => {}}
      />
    </React.Suspense>,
  );
  await act(async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); });
  return container;
}

afterEach(() => {
  cleanup();
  useAppStore.setState({ userRole: UserRole.Sales, companyId: null });
});

describe('CRMPage — Sözleşmeler listesi gerçek veriden (O4-B1)', () => {
  it('kayıtlı sözleşme listede; 30 gün içinde bitiyorsa uyarı bandı çıkar', async () => {
    await ac([{ id: 'c1', title: 'Yıllık Tedarik', customerName: 'Acme İnşaat', value: 250000, startDate: '2026-01-01', endDate: gunSonra(10), status: 'active', autoRenew: true }]);
    expect(screen.getByText('Yıllık Tedarik')).toBeInTheDocument();
    expect(screen.getByText(/Acme İnşaat/)).toBeInTheDocument();
    expect(screen.getByText('1 sözleşme 30 gün içinde sona eriyor.')).toBeInTheDocument();
    expect(screen.queryByText('Henüz sözleşme yok.')).toBeNull();
  });

  it('başka ekranın farklı alanlarla yazdığı satır çökmeden «—» ile çizilir', async () => {
    const yabanci = { id: 'c2', status: 'Aktif' } as CrmSozlesme;
    const kap = await ac([yabanci]);
    const satir = kap.querySelector('.rounded-xl.p-4');
    expect(satir?.textContent).toContain('—');
    expect(satir?.textContent).not.toContain('NaN');
    expect(satir?.textContent).not.toContain('undefined');
    expect(screen.queryByText('Henüz sözleşme yok.')).toBeNull();
  });

  it('boş koleksiyon → «Henüz sözleşme yok.»', async () => {
    await ac([]);
    expect(screen.getByText('Henüz sözleşme yok.')).toBeInTheDocument();
  });

  it('bağlantı çiti: App.tsx CRMPage\'e kendi `contracts` durumunu geçirir; CRMPage yerel kopya durum tutmaz', () => {
    const app = readFileSync(join(__dirname, '..', 'App.tsx'), 'utf-8');
    const blok = app.slice(app.indexOf('<CRMPage'), app.indexOf('<CRMPage') + 600);
    expect(blok).toMatch(/\bcontracts=\{contracts\}/);
    expect(app).toMatch(/const \[contracts, setContracts\]/);
    expect(readFileSync(join(__dirname, 'CRMPage.tsx'), 'utf-8')).not.toMatch(/const \[contracts\b/);
  });
});
