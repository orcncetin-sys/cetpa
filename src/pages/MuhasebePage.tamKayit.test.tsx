/**
 * MuhasebePage.tamKayit.test.tsx — KARAKTERİZASYON: Muhasebe > Banka Mutabakatı menüsündeki akreditif tablosunun vade sıralaması TAM kayıtlarla
 * bugünkü görünümü (şartname `.wf/SARTNAME-eksik-alan-cokmeleri.md` §5, kapsam tablosu #16). Ürün kodu değişmeden yeşil.
 * GERÇEK `MuhasebePage` çizilir (App.tsx'in verdiği özellikler elle kurulur; tanımlı olmayan ayarlayıcılar boş işlevdir).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import MuhasebePage from './MuhasebePage';
import { sifirla } from '../hooks/useArkaPlanIsi.testDuzenegi';

vi.mock('../lib/dbClient', async () => ({
  ...(await import('../hooks/useArkaPlanIsi.testDuzenegi')).dbClientSahtesi,
  addDoc: vi.fn(() => Promise.resolve({ id: 'yeni' })), updateDoc: vi.fn(() => Promise.resolve()), setDoc: vi.fn(() => Promise.resolve()),
  deleteDoc: vi.fn(() => Promise.resolve()), serverTimestamp: () => 'TS',
}));
vi.mock('../services/authFetch', () => ({ authFetch: vi.fn(() => Promise.resolve(new Response('{}', { status: 200 }))) }));
vi.mock('../hooks/useMikroFaturalar', async (asil) => ({ ...(await asil<typeof import('../hooks/useMikroFaturalar')>()), useMikroFaturalar: () => [] }));
vi.mock('../components/AccountingModule', () => ({ default: () => null }));
vi.mock('../components/TahsilatModule', () => ({ default: () => null }));

beforeEach(() => sifirla());

const lc = (id: string, bank: string, expiryDate: string, status = 'Açık') =>
  ({ id, bank, beneficiary: `Lehtar ${id}`, amount: 1000, currency: 'USD' as const, expiryDate, status: status as 'Açık', ref: `REF-${id}` });

function ciz(akreditifler: ReturnType<typeof lc>[]) {
  const temel: Record<string, unknown> = {
    currentLanguage: 'tr', currentT: {}, canAccess: () => true, hasFullAccess: () => true, user: { uid: 'u1', email: 'yonetici@ornek.test' }, userRole: 'Admin',
    orders: [], employees: [], warehouses: [], suppliers: [], inventory: [], leads: [], exchangeRates: null, fmtKpi: (v: number) => String(v),
    kpiCurrency: 'TRY', fxPos: { usdBalance: 0, usdBookRate: 0, eurBalance: 0, eurBookRate: 0 },
    muhasebeTab: 'banka', muhasebeAccountingTab: 'banka', budgets: [], allBudgetsFirestore: {}, budgetDraft: {}, budgetMonth: '2026-12', butceCurrency: 'TRY',
    apPurchaseOrders: [], apCurrency: 'TRY', p607ReminderDays: [], esikYazabilir: false, esikOkunamadi: false,
    bankBalance: Number.NaN, bankBalanceDraft: '', bankBalanceEditing: false, reconMonth: '2026-12',
    p547BankAccounts: [], p547FixedAssets: [], p548Masraflar: [], p548Form: false, p548Draft: {}, p555Period: 'this_month', p559Customer: '', p560ApprovalThreshold: 0,
    p563PnlCurrency: 'TRY', p564FaturaFilter: 'all', p573Rules: [], p573Draft: {}, p573ShowForm: false, p557Scenario: 'base', p558Year: '2026', p580Year: '2026',
    p591Schedules: [], p591ShowForm: false, p591Draft: {}, p597Contracts: [], p597ShowForm: false, p597Draft: {}, p610Period: 'this_month', p617Month: '2026-12',
    p623LCs: akreditifler, p623ShowForm: false, p623Draft: { bank: '', beneficiary: '', amount: '', currency: 'USD', expiryDate: '', ref: '' },
    p625BudgetYear: 2026, p625BudgetData: [], p625EditMonth: null, p630InvoicePeriod: '30d', p634Period: 'this_month',
    p638MatchResults: [], p638Running: false, p640Subs: [], p640ShowForm: false, p640Draft: {}, p643Txns: [], p643ShowForm: false, p643Draft: {},
  };
  const ozellikler = new Proxy(temel, { get: (t, k) => (k in t ? t[k as string] : () => {}) }) as unknown as React.ComponentProps<typeof MuhasebePage>;
  return render(<MuhasebePage {...ozellikler} />);
}
/** Akreditif tablosundaki bankalar (görünüm sırasıyla). */
const bankalar = () => {
  const baslik = screen.getByText(/Akreditif/);
  const kart = baslik.closest('.apple-card') as HTMLElement;
  return Array.from(kart.querySelectorAll('tbody tr')).map(tr => tr.querySelector('td')?.textContent);
};

describe('Akreditif tablosu vade sıralaması (#16) — bugünkü davranış', () => {
  it('vadeye göre artan (en yakın vade üstte); vadesi aynı olanlar giriş sırasında', () => {
    ciz([lc('1', 'Banka C', '2026-12-30'), lc('2', 'Banka A', '2026-12-05'), lc('3', 'Banka D', '2027-01-15'), lc('4', 'Banka B', '2026-12-05', 'Kullanıldı'), lc('5', 'Banka E', '2026-12-20')]);
    expect(bankalar()).toEqual(['Banka A', 'Banka B', 'Banka E', 'Banka C', 'Banka D']);
  });
});
