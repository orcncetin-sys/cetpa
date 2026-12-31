/**
 * TahsilatHatirlatmaKutusu.test.tsx — hatırlatma kutusunun ekrandaki yeri ve içeriği (menü birleştirme grup 2, MB3 / MB4).
 * GERÇEK `MuhasebePage` çizilir; `AccountingModule` yerine işaret basan bir taklit vardır (sıra bu işarete göre ölçülür).
 */
import React, { useState } from 'react';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import MuhasebePage from '../../pages/MuhasebePage';
import { sifirla } from '../../hooks/useArkaPlanIsi.testDuzenegi';

vi.mock('../../lib/dbClient', async () => ({
  ...(await import('../../hooks/useArkaPlanIsi.testDuzenegi')).dbClientSahtesi,
  addDoc: vi.fn(() => Promise.resolve({ id: 'yeni' })), updateDoc: vi.fn(() => Promise.resolve()), setDoc: vi.fn(() => Promise.resolve()),
  deleteDoc: vi.fn(() => Promise.resolve()), serverTimestamp: () => 'TS',
}));
vi.mock('../../services/authFetch', () => ({ authFetch: vi.fn(() => Promise.resolve(new Response('{}', { status: 200 }))) }));
vi.mock('../../hooks/useMikroFaturalar', async (asil) => ({ ...(await asil<typeof import('../../hooks/useMikroFaturalar')>()), useMikroFaturalar: () => [] }));
vi.mock('../AccountingModule', () => ({ default: () => <div data-testid="muhasebe-modulu" /> }));

beforeEach(() => sifirla());

const BASLIK = 'Ödenmemiş Siparişler (hatırlatma listesi)';

/** `adet` ödenmemiş, tarihli sipariş; `gunOnce` gün önce açılmış. İlki KDV taşır (KDV özeti çizilsin). */
function siparisler(adet: number, gunOnce = 10) {
  const tarih = new Date(Date.now() - gunOnce * 86_400_000).toISOString();
  return Array.from({ length: adet }, (_, i) => ({
    id: `siparis-${i}`, status: 'Pending', totalPrice: 100, customerName: `Örnek Müşteri ${i}`, createdAt: tarih, paid: false, faturali: true,
    ...(i === 0 ? { kdvTutari: 20 } : {}),
  }));
}

interface Secenek { orders?: unknown[]; icSekme?: string; dil?: 'tr' | 'en' }

function Sayfa({ orders = siparisler(2), icSekme = 'tahsilat', dil = 'tr' }: Secenek) {
  const [gunler, setGunler] = useState([7, 14, 30]);   // eşik durumda tutulur: değişince liste yeniden seviyelenir
  const temel: Record<string, unknown> = {
    currentLanguage: dil, currentT: {}, canAccess: () => true, hasFullAccess: () => true, user: { uid: 'u1', email: 'kullanici@ornek.test' }, userRole: 'Manager',
    orders, employees: [], warehouses: [], suppliers: [], inventory: [], leads: [], exchangeRates: null, fmtKpi: (v: number) => String(v),
    kpiCurrency: 'TRY', fxPos: { usdBalance: 0, usdBookRate: 0, eurBalance: 0, eurBookRate: 0 },
    muhasebeTab: 'genel', muhasebeAccountingTab: icSekme, budgets: [], allBudgetsFirestore: {}, budgetDraft: {}, budgetMonth: '2026-12', butceCurrency: 'TRY',
    apPurchaseOrders: [], apCurrency: 'TRY', p607ReminderDays: gunler, setP607ReminderDays: setGunler, esikYazabilir: true, limitYazabilir: true, esikOkunamadi: false,
    bankBalance: Number.NaN, bankBalanceDraft: '', bankBalanceEditing: false, reconMonth: '2026-12',
    p547BankAccounts: [], p547FixedAssets: [], p548Masraflar: [], p548Form: false, p548Draft: {}, p555Period: 'this_month', p559Customer: '', p560ApprovalThreshold: 1234,
    p563PnlCurrency: 'TRY', p564FaturaFilter: 'all', p573Rules: [], p573Draft: {}, p573ShowForm: false, p557Scenario: 'base', p558Year: '2026', p580Year: '2026',
    p591Schedules: [], p591ShowForm: false, p591Draft: {}, p597Contracts: [], p597ShowForm: false, p597Draft: {}, p610Period: 'this_month', p617Month: '2026-12',
    p623LCs: [], p623ShowForm: false, p623Draft: { bank: '', beneficiary: '', amount: '', currency: 'USD', expiryDate: '', ref: '' },
    p625BudgetYear: 2026, p625BudgetData: [], p625EditMonth: null, p630InvoicePeriod: '30d', p634Period: 'this_month',
    p638MatchResults: [], p638Running: false, p640Subs: [], p640ShowForm: false, p640Draft: {}, p643Txns: [], p643ShowForm: false, p643Draft: {},
  };
  const ozellikler = new Proxy(temel, { get: (t, k) => (k in t ? t[k as string] : () => {}) }) as unknown as React.ComponentProps<typeof MuhasebePage>;
  return <MuhasebePage {...ozellikler} />;
}

const once = (a: Node, b: Node): boolean => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
/** Başlık emojiyle birlikte basılır; düzenli ifade yerine içerme ölçülür. */
const kutuBasligi = (metin = BASLIK) => screen.queryByRole('heading', { name: (ad) => ad.includes(metin) });

describe('Tahsilat hatırlatma kutusu — yeri', () => {
  it('iç sekme «tahsilat»: modülden SONRA, KDV özetinden ve onay kartından ÖNCE', () => {
    render(<Sayfa orders={siparisler(2).map(o => ({ ...o, totalPrice: 5000 }))} />);   // onay kartı da çizilsin (limit 1234)
    const modul = screen.getByTestId('muhasebe-modulu');
    const kutu = kutuBasligi()!;
    const kdv = screen.getByText('🧾 KDV Özeti (Son 6 Ay)');
    expect(kutu).not.toBeNull();
    expect(once(modul, kutu)).toBe(true);
    expect(once(kutu, kdv)).toBe(true);
    expect(once(kdv, screen.getByDisplayValue('1234'))).toBe(true);
  });

  it('başka iç sekmede kutu YOK', () => {
    render(<Sayfa icSekme="faturalar" />);
    expect(screen.getByTestId('muhasebe-modulu')).toBeTruthy();
    expect(kutuBasligi()).toBeNull();
  });

  it('ödenmemiş sipariş yokken çizilmez', () => {
    render(<Sayfa orders={siparisler(3).map(o => ({ ...o, paid: true }))} />);
    expect(screen.getByTestId('muhasebe-modulu')).toBeTruthy();
    expect(kutuBasligi()).toBeNull();
  });
});

describe('Tahsilat hatırlatma kutusu — içerik', () => {
  it('21 siparişte «+ 1 sipariş daha», kaydırma kutusunun DIŞINDA ve dipnottan önce', () => {
    render(<Sayfa orders={siparisler(21)} />);
    const fazla = screen.getByText('+ 1 sipariş daha');
    expect(fazla.closest('.max-h-64')).toBeNull();
    expect(fazla.previousElementSibling?.classList.contains('max-h-64')).toBe(true);
    expect(fazla.nextElementSibling?.textContent).toContain('Ödenmemiş siparişler gün sırasına göre listelenir.');
    expect(screen.getAllByText(/^Örnek Müşteri \d+$/).filter(e => e.closest('.max-h-64'))).toHaveLength(20);
  });

  it('20 siparişte satır yok', () => {
    render(<Sayfa orders={siparisler(20)} />);
    expect(kutuBasligi()).not.toBeNull();
    expect(screen.queryByText(/sipariş daha/)).toBeNull();
  });

  it('TR: başlık ve sayaç etiketi', () => {
    render(<Sayfa />);
    expect(kutuBasligi()).not.toBeNull();
    expect(screen.getByText('Açık sipariş').nextElementSibling?.textContent).toBe('2');
  });

  it('EN: başlık, sayaç etiketi ve taşma satırı', () => {
    render(<Sayfa dil="en" orders={siparisler(22)} />);
    expect(kutuBasligi('Unpaid Orders (reminder list)')).not.toBeNull();
    expect(screen.getByText('Open orders').nextElementSibling?.textContent).toBe('22');
    expect(screen.getByText('+ 2 more orders')).toBeTruthy();
  });

  it('eşik değişince liste yeniden seviyelenir', () => {
    render(<Sayfa orders={siparisler(1, 10)} />);
    expect(screen.getByText('7+ gün')).toBeTruthy();
    fireEvent.change(screen.getByDisplayValue('7'), { target: { value: '12' } });
    expect(screen.queryByText('7+ gün')).toBeNull();
    expect(screen.queryByText('12+ gün')).toBeNull();
    expect(screen.getByText('Normal')).toBeTruthy();
    fireEvent.change(screen.getByDisplayValue('12'), { target: { value: '5' } });
    expect(screen.getByText('5+ gün')).toBeTruthy();
  });
});

describe('Tahsilat hatırlatma kutusu — kaynak çiti', () => {
  const oku = (yol: string) => fs.readFileSync(path.resolve(__dirname, '../..', yol), 'utf8');

  it('sözlük kapsamı İKİ dosyayı da taşır', () => {
    const kapsam = oku('i18n/muhasebe.ts').match(/^ \* Kapsam: (.*)$/m)?.[1].split(',').map(x => x.trim());
    expect(kapsam).toContain('src/pages/MuhasebePage.tsx');
    expect(kapsam).toContain('src/components/muhasebe/TahsilatHatirlatmaKutusu.tsx');
  });

  it('tek örnek: MuhasebePage TahsilatModule içe aktarmaz', () => {
    expect(oku('pages/MuhasebePage.tsx')).not.toMatch(/import[^;]*TahsilatModule/);
  });
});
