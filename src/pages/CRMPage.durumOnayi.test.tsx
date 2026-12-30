/**
 * CRMPage.durumOnayi.test.tsx — müşteri adayı durum onayı, seçilen seçeneğin EKRANDAKİ adını taşır (şartname «açılır liste»
 * AL4, 2026-12-30: onay «Update status to "Contacted"?» yazıyordu). Alt bileşenler `CRMPage.mfKaynaksiz.test.tsx` kalıbı.
 */
import React, { type ComponentProps } from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, act, cleanup, fireEvent } from '@testing-library/react';
import { UserRole, type Lead } from '../types';
import { translations } from '../translations';
import { useAppStore } from '../store/appStore';
import CRMPage from './CRMPage';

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

type Onay = Parameters<ComponentProps<typeof CRMPage>['openConfirm']>[0];
const ADAY = { id: 'aday-1', name: 'Deneme Adayı', company: 'Deneme Ltd.', status: 'New', assignedTo: 'Temsilci X' } as unknown as Lead;

async function sec(dil: 'tr' | 'en', deger: string) {
  useAppStore.setState({ userRole: UserRole.Admin, companyId: 'kiraci-1' });
  const bos = () => {};
  const openConfirm = vi.fn<(c: Onay) => void>();
  render(
    <React.Suspense fallback={null}>
      <CRMPage
        crmTab="leads" setCrmTab={bos} monthlyTarget={1000} monthlyTargets={{}} saveMonthlyTarget={bos}
        selectedLead={ADAY} setSelectedLead={bos} hasFullAccess={() => true}
        currentLanguage={dil} currentT={translations[dil]} orders={[]} leads={[ADAY]} inventory={[]} exchangeRates={null} employees={[]}
        userRole={UserRole.Admin} user={{ uid: 'u-1', email: 'u@example.test' }} kpiCurrency="TRY" setKpiCurrency={bos}
        appQuotations={[]} activeTab="crm" darkMode={false} warehouses={[]} supportTickets={[]} commissionRules={[]} p549Iadeler={[]} contracts={[]}
        trackView={bos} setIsEditingLead={bos} setEmailCompose={bos} handleToggleOrderPaid={bos} openConfirm={openConfirm} toast={bos}
        setActiveTab={bos} setIsAddingLead={bos} setSelectedOrder={bos} setIsAddingOrder={bos} logAuditAction={async () => {}}
      />
    </React.Suspense>,
  );
  await act(async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); });
  const secim = screen.getByRole('option', { name: translations[dil].qualified }).closest('select');
  if (!secim) throw new Error('durum seçimi yok');
  fireEvent.change(secim, { target: { value: deger } });
  expect(openConfirm).toHaveBeenCalledTimes(1);
  return openConfirm.mock.calls[0][0].message;
}

afterEach(() => {
  cleanup();
  useAppStore.setState({ userRole: UserRole.Sales, companyId: null });
});

describe('CRMPage — müşteri adayı durum onayı', { timeout: 30_000 }, () => {
  it.each(['Contacted', 'Qualified', 'Closed'] as const)('TR: %s → seçeneğin Türkçe adı', async (deger) => {
    const ad = { Contacted: translations.tr.contacted, Qualified: translations.tr.qualified, Closed: translations.tr.closed }[deger];
    const ileti = await sec('tr', deger);
    expect(ileti).toBe(`${ad}?`);
    expect(ileti).not.toContain(deger);
  });
  it('EN: İngilizce ad', async () => {
    expect(await sec('en', 'Contacted')).toBe(`${translations.en.contacted}?`);
  });
});
