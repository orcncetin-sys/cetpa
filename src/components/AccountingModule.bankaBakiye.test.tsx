/**
 * AccountingModule.bankaBakiye.test.tsx — GERÇEK `AccountingModule` ile Banka & Kasa bakiyesi ekstreden (şartname «Muhasebe ·
 * Banka & Kasa bakiyesi ekstreden» BK3, BK4, BK5): kart toplamları, «Bakiye» sıralaması ve düzenleme formu modülün kendi
 * dinleyicilerinden gelen veriyle sınanır. Veri uydurmadır.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import AccountingModule from './AccountingModule';
import { updateDoc } from '../lib/dbClient';
import { ac } from '../i18n/accounting';
import { paraYaz } from '../utils/currency';
import { koleksiyonAyarla, sifirla } from '../hooks/useArkaPlanIsi.testDuzenegi';

vi.mock('../lib/dbClient', async () => ({
  ...(await import('../hooks/useArkaPlanIsi.testDuzenegi')).dbClientSahtesi,
  addDoc: vi.fn(() => Promise.resolve({ id: 'yeni' })),
  updateDoc: vi.fn(() => Promise.resolve()),
  deleteDoc: vi.fn(() => Promise.resolve()),
  getDocs: vi.fn(() => Promise.resolve({ docs: [] })),
  serverTimestamp: vi.fn(() => 'şimdi'),
}));
vi.mock('../services/authFetch', () => ({ authFetch: vi.fn(() => Promise.resolve(new Response('{}', { status: 200 }))) }));

const hesap = (id: string, balance: number | null, currency = 'TRY') => ({
  id, veri: { bankName: `Örnek Banka ${id}`, branch: '', accountHolder: '', accountNumber: '', iban: '', accountType: 'Vadesiz', currency, balance },
});
const satir = (id: string, accountId: string, balance: number, currency = 'TRY') => ({
  id, veri: { accountId, accountName: 'uydurma', date: '2026-03-02', description: id, amount: 100, type: 'credit', balance, currency, source: 'import' },
});

beforeEach(() => {
  vi.clearAllMocks();
  sifirla();
  koleksiyonAyarla('bankAccounts', [
    hesap('A', 10), hesap('B', 700), hesap('C', 9999), hesap('D', 8888), hesap('E', null), hesap('F', 4444, 'USD'),
  ]);
  koleksiyonAyarla('bankTransactions', [
    satir('h1', 'A', 5000),
    satir('h2', 'C', 1100), satir('h3', 'C', 6000),
    satir('h4', 'D', 800, 'USD'),
    satir('h5', 'F', 300, 'USD'),
  ]);
});

async function ciz() {
  render(<AccountingModule orders={[]} currentLanguage="tr" isAuthenticated userRole="Admin" initialTab="banka" />);
  await act(async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); });
}
const hesapTablosu = () => screen.getByText(ac('tr').bankCashAccounts).closest('.apple-card') as HTMLElement;
const sira = () => Array.from(hesapTablosu().querySelectorAll('tbody tr')).map(tr => tr.querySelector('td div')?.textContent?.replace('Örnek Banka ', '')).join('');
const sutunaBas = (ad: string) => fireEvent.click(within(hesapTablosu()).getByRole('columnheader', { name: new RegExp(`^${ad}`) }));
const kart = (ad: string) => screen.getByText(ad).closest('button') as HTMLButtonElement;

describe('AccountingModule · Banka & Kasa bakiyesi ekstreden', () => {
  it('kartlar: toplam ve bilinmeyen sayısı görünen değerden, döviz ayrı', async () => {
    await ciz();
    expect(kart(ac('tr').tryBalance).textContent).toContain(paraYaz(5700));
    expect(kart(ac('tr').tryBalance).textContent).toContain('3 hesabın bakiyesi bilinmiyor · toplama girmedi');
    expect(kart(ac('tr').usdBalance).textContent).toContain(paraYaz(300, { birim: 'USD' }));
    expect(kart(ac('tr').usdBalance).textContent).not.toContain('bilinmiyor');
  });

  it('ayrıntı listesi: görünen değerler ve aynı toplam; bilinmeyen hesabın kayıttaki bakiyesi hiçbir yerde yok', async () => {
    await ciz();
    fireEvent.click(kart(ac('tr').tryBalance));
    const pencere = screen.getByText('₺ TRY Hesaplar').closest('.rounded-2xl') as HTMLElement;
    expect(Array.from(pencere.querySelectorAll('tbody tr')).map(tr => tr.lastElementChild?.textContent))
      .toEqual([paraYaz(5000), paraYaz(700), '—', '—', '—']);
    expect(pencere.querySelector('tfoot')?.textContent).toContain(paraYaz(5700));
    for (const eski of [9999, 8888, 4444]) expect(document.body.textContent).not.toContain(paraYaz(eski));
  });

  it('«Bakiye» sıralaması görünen değere göre; bilinmeyen iki yönde de sonda; «Banka» sütunu bugünkü gibi', async () => {
    await ciz();
    expect(sira()).toBe('ABCDEF');
    sutunaBas(ac('tr').balance);
    expect(sira()).toBe('FBACDE');
    sutunaBas(ac('tr').balance);
    expect(sira()).toBe('ABFCDE');
    sutunaBas(ac('tr').bank);
    expect(sira()).toBe('ABCDEF');
    sutunaBas(ac('tr').bank);
    expect(sira()).toBe('FEDCBA');
  });

  it('hareket araması hesabın bakiyesini değiştirmez (hesap tam listeden)', async () => {
    await ciz();
    fireEvent.change(screen.getByPlaceholderText(ac('tr').hareket_ara), { target: { value: 'eşleşmeyen arama' } });
    expect(within(hesapTablosu()).getByText(paraYaz(5000))).toBeInTheDocument();
  });

  it('form kayıttaki bakiyeyle açılır; kayıt gövdesine ekstre bakiyesi girmez', async () => {
    await ciz();
    const satirA = within(hesapTablosu()).getByText('Örnek Banka A').closest('tr') as HTMLElement;
    fireEvent.click(within(satirA).getByTitle('Düzenle'));
    expect(document.querySelector('input[type="number"]')).toHaveValue(10);
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: ac('tr').save })); });
    expect(vi.mocked(updateDoc)).toHaveBeenCalledTimes(1);
    expect(vi.mocked(updateDoc).mock.calls[0][1]).toMatchObject({ balance: 10 });
  });
});
