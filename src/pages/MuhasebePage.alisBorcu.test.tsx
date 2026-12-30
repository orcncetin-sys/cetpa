/**
 * MuhasebePage.alisBorcu.test.tsx — borç izleyicisi yalnız açık taahhüdü sayar ve görünen durumu basar (şartname satın alma
 * sayıları SS8, SS10). GERÇEK `MuhasebePage` çizilir (düzenek: `MuhasebePage.onayLimiti.test.tsx`). Veri uydurmadır.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, act } from '@testing-library/react';
import MuhasebePage from './MuhasebePage';
import { sifirla, koleksiyonAyarla } from '../hooks/useArkaPlanIsi.testDuzenegi';
import type { AlisSiparisiSatiri } from '../utils/satinAlma/alisSiparisiSatiri';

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

const po = (id: string, status: string, totalAmount: number, onay?: AlisSiparisiSatiri['onay']): AlisSiparisiSatiri =>
  ({ id, orderNumber: id, supplier: `Örnek ${id}`, status, totalAmount, createdAt: '2020-01-01', onay });

const DISARIDA = [
  po('taslak', 'Taslak', 7000), po('bekleyen', 'Taslak', 7000, { talepId: 't1', durum: 'pending' }), po('onayli', 'Beklemede', 7000, { talepId: 't1', durum: 'approved' }),
  po('teslim', 'Teslim Alındı', 7000), po('ret', 'İptal Edildi', 7000, { talepId: 't1', durum: 'rejected' }),
];

function ciz(apPurchaseOrders: AlisSiparisiSatiri[], currentLanguage: 'tr' | 'en' = 'tr') {
  const temel: Record<string, unknown> = {
    currentLanguage, currentT: {}, canAccess: () => true, hasFullAccess: () => true, user: { uid: 'u1', email: 'kullanici@ornek.test' }, userRole: 'Admin',
    orders: [], employees: [], warehouses: [], suppliers: [], inventory: [], leads: [], exchangeRates: null, fmtKpi: (v: number) => String(v),
    kpiCurrency: 'TRY', fxPos: { usdBalance: 0, usdBookRate: 0, eurBalance: 0, eurBookRate: 0 },
    muhasebeTab: 'ap', muhasebeAccountingTab: 'banka', budgets: [], allBudgetsFirestore: {}, budgetDraft: {}, budgetMonth: '2026-12', butceCurrency: 'TRY',
    apPurchaseOrders, apCurrency: 'TRY', p607ReminderDays: [7, 14, 30], esikYazabilir: false, limitYazabilir: false, esikOkunamadi: false,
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

const govde = (c: HTMLElement) => (c.textContent ?? '').replace(/\s+/g, ' ');

describe('Muhasebe → Ödenecekler: borç yalnız «Sipariş Edildi»', () => {
  it.each<['tr' | 'en', string]>([['tr', 'Sipariş Edildi'], ['en', 'Ordered']])(
    'toplam, adet, gecikmiş ve liste yalnız açık taahhütten (%s)', (dil, ad) => {
      const { container } = ciz([...DISARIDA, po('acik', 'Sipariş Edildi', 300, { talepId: 't1', durum: 'approved' })], dil);
      const kutular = Array.from(container.querySelectorAll('.grid-cols-3 > div p.text-2xl')).map(p => p.textContent);
      expect(kutular).toEqual(['₺300', '1', '₺300']);
      expect(govde(container)).toContain('#acik · Örnek acik');
      expect(govde(container)).not.toMatch(/Örnek (taslak|bekleyen|onayli|teslim|ret)/);
      const rozet = screen.getByText(ad);
      expect(rozet.className).toContain('bg-blue-100 text-blue-600');
    });

  it('Mikro cari borcu payı aynen toplanır (SS8: yalnız sipariş payı daraldı)', async () => {
    koleksiyonAyarla('cariBalances', [{ id: 'ornek-cari', veri: { bakiye: -50 } }]);
    const { container } = ciz([...DISARIDA, po('acik', 'Sipariş Edildi', 300)]);
    await act(async () => { await Promise.resolve(); });
    const kutular = Array.from(container.querySelectorAll('.grid-cols-3 > div p.text-2xl')).map(p => p.textContent);
    expect(kutular).toEqual(['₺350', '1', '₺300']);
  });

  it('yalnız geçilmemiş siparişler: borç 0, liste yok', () => {
    const { container } = ciz(DISARIDA);
    const kutular = Array.from(container.querySelectorAll('.grid-cols-3 > div p.text-2xl')).map(p => p.textContent);
    expect(kutular).toEqual(['₺0', '0', '₺0']);
    expect(govde(container)).not.toContain('Örnek ');
  });
});
