/**
 * MuhasebePage.ekstreDugmesi.test.tsx — Banka Mutabakatı'ndaki «CSV Ekstre Yükle» düğmesi yalnız `bankTransactions` yazma
 * yetkisi olan role görünür (şartname «banka hareketleri ekstreden» BE7). GERÇEK `MuhasebePage` çizilir
 * (düzenek: `MuhasebePage.onayLimiti.test.tsx`).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import MuhasebePage from './MuhasebePage';
import { useSekmeVerileri } from '../hooks/useSekmeVerileri';
import { koleksiyonAyarla, sifirla } from '../hooks/useArkaPlanIsi.testDuzenegi';

vi.mock('../lib/dbClient', async () => ({
  ...(await import('../hooks/useArkaPlanIsi.testDuzenegi')).dbClientSahtesi,
  addDoc: vi.fn(() => Promise.resolve({ id: 'yeni' })), updateDoc: vi.fn(() => Promise.resolve()), setDoc: vi.fn(() => Promise.resolve()),
  deleteDoc: vi.fn(() => Promise.resolve()), getDocs: vi.fn(() => Promise.resolve({ docs: [] })), serverTimestamp: () => 'TS',
}));
vi.mock('../services/authFetch', () => ({ authFetch: vi.fn(() => Promise.resolve(new Response('{}', { status: 200 }))) }));
vi.mock('../hooks/useMikroFaturalar', async (asil) => ({ ...(await asil<typeof import('../hooks/useMikroFaturalar')>()), useMikroFaturalar: () => [] }));
vi.mock('../components/AccountingModule', () => ({ default: () => null }));
vi.mock('../components/TahsilatModule', () => ({ default: () => null }));

beforeEach(() => sifirla());

function ozellikKur(userRole: string | null, ek: Record<string, unknown> = {}) {
  const temel: Record<string, unknown> = {
    currentLanguage: 'tr', currentT: {}, canAccess: () => true, hasFullAccess: () => true, user: { uid: 'u1', email: 'kullanici@ornek.test' }, userRole,
    orders: [], employees: [], warehouses: [], suppliers: [], inventory: [], leads: [], exchangeRates: null, fmtKpi: (v: number) => String(v),
    kpiCurrency: 'TRY', fxPos: { usdBalance: 0, usdBookRate: 0, eurBalance: 0, eurBookRate: 0 },
    muhasebeTab: 'banka', muhasebeAccountingTab: 'banka', budgets: [], allBudgetsFirestore: {}, budgetDraft: {}, budgetMonth: '2026-12', butceCurrency: 'TRY',
    apPurchaseOrders: [], apCurrency: 'TRY', p607ReminderDays: [7, 14, 30], esikYazabilir: false, limitYazabilir: false, esikOkunamadi: false,
    bankBalance: Number.NaN, bankBalanceDraft: '', bankBalanceEditing: false, reconMonth: '2026-12',
    p547BankAccounts: [], p547FixedAssets: [], p548Masraflar: [], p548Form: false, p548Draft: {}, p555Period: 'this_month', p559Customer: '', p560ApprovalThreshold: 1234,
    p563PnlCurrency: 'TRY', p564FaturaFilter: 'all', p573Rules: [], p573Draft: {}, p573ShowForm: false, p557Scenario: 'base', p558Year: '2026', p580Year: '2026',
    p591Schedules: [], p591ShowForm: false, p591Draft: {}, p597Contracts: [], p597ShowForm: false, p597Draft: {}, p610Period: 'this_month', p617Month: '2026-12',
    p623LCs: [], p623ShowForm: false, p623Draft: { bank: '', beneficiary: '', amount: '', currency: 'USD', expiryDate: '', ref: '' },
    p625BudgetYear: 2026, p625BudgetData: [], p625EditMonth: null, p630InvoicePeriod: '30d', p634Period: 'this_month',
    p638MatchResults: [], p638Running: false, p640Subs: [], p640ShowForm: false, p640Draft: {}, p643Txns: [], p643ShowForm: false, p643Draft: {},
    ...ek,
  };
  const ozellikler = new Proxy(temel, { get: (t, k) => (k in t ? t[k as string] : () => {}) }) as unknown as React.ComponentProps<typeof MuhasebePage>;
  return ozellikler;
}
const ciz = (userRole: string | null) => render(<MuhasebePage {...ozellikKur(userRole)} />);

/** `App.tsx`teki bağın aynısı: banka listesi gerçek kancadan sayfaya gider. */
function KancaliSayfa() {
  const { p547BankAccounts } = useSekmeVerileri({ user: { uid: 'u1' }, activeTab: 'muhasebe', muhasebeTab: 'banka', lojistikTab: '', purchasingSubTab: '', p625BudgetYear: 2026 });
  return <MuhasebePage {...ozellikKur('Admin', { p547BankAccounts })} />;
}

describe('Muhasebe — ekstre yükleme düğmesi yazma yetkisine bağlı', () => {
  it.each(['Admin', 'Accounting'])('%s: düğme var', rol => {
    ciz(rol);
    expect(screen.getByRole('button', { name: 'CSV Ekstre Yükle' })).toBeTruthy();
  });
  it.each(['Manager', 'Sales', null])('%s: düğme yok', rol => {
    ciz(rol);
    expect(screen.getByText('Banka Ekstresindeki Bakiye')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'CSV Ekstre Yükle' })).toBeNull();
  });
});

describe('Muhasebe → Banka — ekstre penceresinin hesap seçimi (şartname «küçük istekler 3» BG4)', () => {
  it('gizli hesap seçenekler arasında yok', async () => {
    koleksiyonAyarla('bankAccounts', [
      { id: 'a', veri: { bankName: 'Örnek Banka A', currency: 'TRY', balance: 1 } },
      { id: 'g', veri: { bankName: 'Örnek Banka B', currency: 'TRY', balance: null, gizli: true } },
    ]);
    render(<KancaliSayfa />);
    fireEvent.click(screen.getByRole('button', { name: 'CSV Ekstre Yükle' }));
    const secenekler = () => Array.from(document.querySelectorAll('option')).map(o => o.textContent);
    await waitFor(() => expect(secenekler()).toContain('Örnek Banka A (TRY)'));
    expect(secenekler()).not.toContain('Örnek Banka B (TRY)');
  });
});
