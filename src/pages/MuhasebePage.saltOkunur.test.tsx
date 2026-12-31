/**
 * MuhasebePage.saltOkunur.test.tsx: GERÇEK `MuhasebePage` AccountingModule'e okuma ve yazma bayraklarını ayrı geçirir
 * (şartname «müdür okuma» MO3; düzenek: `MuhasebePage.ekstreDugmesi.test.tsx`).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render } from '@testing-library/react';
import MuhasebePage from './MuhasebePage';
import { sifirla } from '../hooks/useArkaPlanIsi.testDuzenegi';

const modul = vi.hoisted(() => vi.fn<(p: { isAuthenticated?: boolean; okuyabilir?: boolean }) => void>());
vi.mock('../lib/dbClient', async () => ({
  ...(await import('../hooks/useArkaPlanIsi.testDuzenegi')).dbClientSahtesi,
  addDoc: vi.fn(() => Promise.resolve({ id: 'yeni' })), updateDoc: vi.fn(() => Promise.resolve()), setDoc: vi.fn(() => Promise.resolve()),
  deleteDoc: vi.fn(() => Promise.resolve()), getDocs: vi.fn(() => Promise.resolve({ docs: [] })), serverTimestamp: () => 'TS',
}));
vi.mock('../services/authFetch', () => ({ authFetch: vi.fn(() => Promise.resolve(new Response('{}', { status: 200 }))) }));
vi.mock('../hooks/useMikroFaturalar', async (asil) => ({ ...(await asil<typeof import('../hooks/useMikroFaturalar')>()), useMikroFaturalar: () => [] }));
vi.mock('../components/AccountingModule', () => ({ default: (p: { isAuthenticated?: boolean; okuyabilir?: boolean }) => { modul(p); return null; } }));
vi.mock('../components/TahsilatModule', () => ({ default: () => null }));

beforeEach(() => { sifirla(); modul.mockClear(); });

/** `temel` dışındaki her nitelik boş işlevdir (sayfanın ayarlayıcıları). */
function ciz(tamYetki: boolean, user: { uid: string } | null) {
  const temel: Record<string, unknown> = {
    currentLanguage: 'tr', currentT: {}, canAccess: () => true, hasFullAccess: () => tamYetki, user, userRole: 'Manager',
    orders: [], employees: [], warehouses: [], suppliers: [], inventory: [], leads: [], exchangeRates: null, fmtKpi: (v: number) => String(v),
    kpiCurrency: 'TRY', fxPos: { usdBalance: 0, usdBookRate: 0, eurBalance: 0, eurBookRate: 0 },
    muhasebeTab: 'genel', muhasebeAccountingTab: 'gelir', budgets: [], allBudgetsFirestore: {}, budgetDraft: {}, budgetMonth: '2026-12', butceCurrency: 'TRY',
    apPurchaseOrders: [], apCurrency: 'TRY', p607ReminderDays: [7, 14, 30], esikYazabilir: false, limitYazabilir: false, esikOkunamadi: false,
    bankBalance: Number.NaN, bankBalanceDraft: '', bankBalanceEditing: false, reconMonth: '2026-12',
    p547BankAccounts: [], p547FixedAssets: [], p548Masraflar: [], p548Form: false, p548Draft: {}, p555Period: 'this_month', p559Customer: '', p560ApprovalThreshold: 1234,
    p563PnlCurrency: 'TRY', p564FaturaFilter: 'all', p573Rules: [], p573Draft: {}, p573ShowForm: false, p557Scenario: 'base', p558Year: '2026', p580Year: '2026',
    p591Schedules: [], p591ShowForm: false, p591Draft: {}, p597Contracts: [], p597ShowForm: false, p597Draft: {}, p610Period: 'this_month', p617Month: '2026-12',
    p623LCs: [], p623ShowForm: false, p623Draft: { bank: '', beneficiary: '', amount: '', currency: 'USD', expiryDate: '', ref: '' },
    p625BudgetYear: 2026, p625BudgetData: [], p625EditMonth: null, p630InvoicePeriod: '30d', p634Period: 'this_month',
    p638MatchResults: [], p638Running: false, p640Subs: [], p640ShowForm: false, p640Draft: {}, p643Txns: [], p643ShowForm: false, p643Draft: {},
  };
  const ozellikler = new Proxy(temel, { get: (t, k) => (k in t ? t[k as string] : () => {}) }) as unknown as React.ComponentProps<typeof MuhasebePage>;
  render(<MuhasebePage {...ozellikler} />);
  return modul.mock.lastCall![0];
}

describe('Muhasebe → genel: AccountingModule bayrakları', () => {
  it('salt okunur kullanıcı: `okuyabilir` açık, `isAuthenticated` kapalı', () => {
    expect(ciz(false, { uid: 'u1' })).toMatchObject({ isAuthenticated: false, okuyabilir: true });
  });
  it('tam yetkili: ikisi de açık', () => {
    expect(ciz(true, { uid: 'u1' })).toMatchObject({ isAuthenticated: true, okuyabilir: true });
  });
  it('oturum yok: ikisi de kapalı', () => {
    expect(ciz(false, null)).toMatchObject({ isAuthenticated: false, okuyabilir: false });
  });
});
