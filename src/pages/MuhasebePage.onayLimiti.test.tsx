/**
 * MuhasebePage.onayLimiti.test.tsx — onay limiti kutusu yalnız `limitYazabilir` iken düzenlenir; hatırlatma günleri kutuları
 * `esikYazabilir`'e bağlı kalır. GERÇEK `MuhasebePage` çizilir (düzenek: `MuhasebePage.eksikAlan.test.tsx`); kaynak metni çitinin
 * (EsikNotlari.test.tsx) göremediği durumu ölçer: kutunun ekrandaki `disabled` niteliği.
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

/** Onay bekleyen (Pending, tutarı eşiğin üstünde) ve tahsilat hatırlatmasına giren (ödenmemiş, tarihli) örnek sipariş. */
const SIPARIS = { id: 'ornek-siparis-1', status: 'Pending', totalPrice: 5000, customerName: 'Örnek Müşteri', createdAt: '2026-11-01', paid: false, faturali: true };

function ciz(o: { sekme: 'genel'; icSekme?: string; limitYazabilir: boolean; esikYazabilir: boolean }) {
  const temel: Record<string, unknown> = {
    currentLanguage: 'tr', currentT: {}, canAccess: () => true, hasFullAccess: () => true, user: { uid: 'u1', email: 'kullanici@ornek.test' }, userRole: 'Manager',
    orders: [SIPARIS], employees: [], warehouses: [], suppliers: [], inventory: [], leads: [], exchangeRates: null, fmtKpi: (v: number) => String(v),
    kpiCurrency: 'TRY', fxPos: { usdBalance: 0, usdBookRate: 0, eurBalance: 0, eurBookRate: 0 },
    muhasebeTab: o.sekme, muhasebeAccountingTab: o.icSekme ?? 'banka', budgets: [], allBudgetsFirestore: {}, budgetDraft: {}, budgetMonth: '2026-12', butceCurrency: 'TRY',
    apPurchaseOrders: [], apCurrency: 'TRY', p607ReminderDays: [7, 14, 30], esikYazabilir: o.esikYazabilir, limitYazabilir: o.limitYazabilir, esikOkunamadi: false,
    bankBalance: Number.NaN, bankBalanceDraft: '', bankBalanceEditing: false, reconMonth: '2026-12',
    p547BankAccounts: [], p547FixedAssets: [], p548Masraflar: [], p548Form: false, p548Draft: {}, p555Period: 'this_month', p559Customer: '', p560ApprovalThreshold: 1234,
    p563PnlCurrency: 'TRY', p564FaturaFilter: 'all', p573Rules: [], p573Draft: {}, p573ShowForm: false, p557Scenario: 'base', p558Year: '2026', p580Year: '2026',
    p591Schedules: [], p591ShowForm: false, p591Draft: {}, p597Contracts: [], p597ShowForm: false, p597Draft: {}, p610Period: 'this_month', p617Month: '2026-12',
    p623LCs: [], p623ShowForm: false, p623Draft: { bank: '', beneficiary: '', amount: '', currency: 'USD', expiryDate: '', ref: '' },
    p625BudgetYear: 2026, p625BudgetData: [], p625EditMonth: null, p630InvoicePeriod: '30d', p634Period: 'this_month',
    p638MatchResults: [], p638Running: false, p640Subs: [], p640ShowForm: false, p640Draft: {}, p643Txns: [], p643ShowForm: false, p643Draft: {},
  };
  const ozellikler = new Proxy(temel, { get: (t, k) => (k in t ? t[k as string] : () => {}) }) as unknown as React.ComponentProps<typeof MuhasebePage>;
  return render(<MuhasebePage {...ozellikler} />);
}

const limitKutusu = (): HTMLInputElement => screen.getByDisplayValue('1234') as HTMLInputElement;
const gunKutulari = (): HTMLInputElement[] => ['7', '14', '30'].map(d => screen.getByDisplayValue(d) as HTMLInputElement);

describe('Muhasebe — onay limiti kutusu yalnız Yönetici bayrağıyla düzenlenir', () => {
  it('limit yazılamaz (Müdür): kutu ekranda DEVRE DIŞI; yetki notu görünür', () => {
    ciz({ sekme: 'genel', limitYazabilir: false, esikYazabilir: true });
    expect(limitKutusu().type).toBe('number');
    expect(limitKutusu().disabled).toBe(true);
    expect(screen.getByText('Onay limitini yalnız Yönetici, hatırlatma günlerini Yönetici ve Müdür değiştirebilir.')).toBeTruthy();
  });

  it('limit yazılabilir (Yönetici): kutu etkin', () => {
    ciz({ sekme: 'genel', limitYazabilir: true, esikYazabilir: true });
    expect(limitKutusu().disabled).toBe(false);
  });

  it('hatırlatma günleri kutuları limit bayrağından BAĞIMSIZ: Müdür bayrağıyla etkin, eşik yazılamazken devre dışı', () => {
    const ilk = ciz({ sekme: 'genel', icSekme: 'tahsilat', limitYazabilir: false, esikYazabilir: true });
    expect(gunKutulari().map(k => k.disabled)).toEqual([false, false, false]);
    ilk.unmount();
    ciz({ sekme: 'genel', icSekme: 'tahsilat', limitYazabilir: true, esikYazabilir: false });
    expect(gunKutulari().map(k => k.disabled)).toEqual([true, true, true]);
  });
});
