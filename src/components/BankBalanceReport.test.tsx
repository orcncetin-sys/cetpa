/**
 * BankBalanceReport.test.tsx: Banka Bakiye Raporu GERÇEKTEN çizilir (şartname «Banka hareketleri ekstreden» BE9). ÖNCE YAZILDI.
 *
 * Kural: ekstre bakiyesi olan hesapta «açılış + hareket toplamı» HESAPLANMAZ; seçilen tarihteki ekstre bakiyesi ya da «—» ve nedeni
 * gösterilir. Bakiyesi bilinmeyen hesap ile kuru bulunamayan hesap ayrı uyarılardır. Hareket toplamı işareti `type`'tan alır
 * (Mikro satırı mutlak yazar). Veri uydurmadır.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import BankBalanceReport from './BankBalanceReport';
import { paraYaz } from '../utils/currency';

const { veri } = vi.hoisted(() => ({ veri: {} as Record<string, Record<string, unknown>[]> }));

vi.mock('../lib/dbClient', () => ({
  collection: (_db: unknown, ad: string) => ({ ad }),
  getDocs: (hedef: { ad: string }) => Promise.resolve({
    docs: (veri[hedef.ad] ?? []).map((v, i) => ({ id: String(v.id ?? i), data: () => v })),
  }),
  doc: () => ({}), updateDoc: vi.fn(), addDoc: vi.fn(), deleteDoc: vi.fn(), serverTimestamp: () => null,
}));
vi.mock('../firebase', () => ({ db: {}, storage: {}, auth: { currentUser: null } }));
vi.mock('../services/authFetch', () => ({
  authFetch: () => Promise.resolve({ json: () => Promise.resolve({ rates: null, source: '' }) }),
}));

const hesap = (id: string, bankName: string, ek: Record<string, unknown> = {}) => ({ id, bankName, currency: 'TRY', iban: '', ...ek });
const satir = (accountId: string, date: string, type: 'credit' | 'debit', amount: number, ek: Record<string, unknown> = {}) =>
  ({ id: `${accountId}-${date}-${type}-${amount}`, accountId, date, type, amount, ...ek });
const ekstre = (accountId: string, date: string, tutar: number, balance: number, daySeq = 0) =>
  satir(accountId, date, tutar > 0 ? 'credit' : 'debit', tutar, { source: 'import', balance, daySeq });

/** 02.03 → 1000; 05.03 → 800 (kopuksuz); 10.03 → 500 (öncesi 600: 800 ile arada eksik hareket). */
const EKSTRE_SATIRLARI = [
  ekstre('e', '2026-03-02', 1000, 1000),
  ekstre('e', '2026-03-05', -200, 800),
  ekstre('e', '2026-03-10', -100, 500),
];

beforeEach(() => {
  for (const k of Object.keys(veri)) delete veri[k];
  // Açılış ve açılış tarihi ekstre bakiyesini ETKİLEMEMELİ.
  veri.bankAccounts = [hesap('e', 'Örnek Banka', { openingBalance: 7, openingDate: '2026-03-06' })];
  veri.bankTransactions = [...EKSTRE_SATIRLARI];
});

async function ciz(tarih: string, dil: 'tr' | 'en' = 'tr') {
  const g = render(<BankBalanceReport currentLanguage={dil} exchangeRates={null} toast={vi.fn()} />);
  await screen.findByText(String(veri.bankAccounts[0].bankName));
  const giris = g.container.querySelector('input[type="date"]');
  if (!giris) throw new Error('tarih girişi yok');
  fireEvent.change(giris, { target: { value: tarih } });
  return g;
}
/** [hesap, açılış, hareket, bakiye (+ not), TRY karşılığı] */
function hucreler(ad: string): HTMLTableCellElement[] {
  const tr = screen.getByText(ad).closest('tr');
  if (!tr) throw new Error(`satır yok: ${ad}`);
  return [...tr.querySelectorAll('td')];
}
const toplam = () => screen.getByText(/TOPLAM|TOTAL/).closest('tr')?.querySelectorAll('td')[1]?.textContent;

describe('BankBalanceReport · ekstre bakiyeli hesap (BE9)', () => {
  it.each([
    ['2026-03-05', 800, 'ekstre bakiyesi, son hareket 05.03.2026'],
    ['2026-03-04', 1000, 'ekstre bakiyesi, son hareket 02.03.2026'],
    ['2026-03-20', 500, 'ekstre bakiyesi, son hareket 10.03.2026'],
  ])('biliniyor (%s): bakiye ekstreden, açılış eklenmez', async (tarih, bakiye, not) => {
    await ciz(tarih);
    const h = hucreler('Örnek Banka');
    expect(h[3].textContent).toBe(`${paraYaz(bakiye)}${not}`);
    expect(h[4].textContent).toBe(paraYaz(bakiye));
    expect(toplam()).toBe(paraYaz(bakiye));
    expect(screen.queryByText(/bakiyesi bilinmiyor/)).toBeNull();
  });

  it('Açılış ve Hareket «—»; Açılış düzenlenemez', async () => {
    await ciz('2026-03-05');
    const h = hucreler('Örnek Banka');
    expect(h[1].textContent).toBe('—');
    expect(h[1].querySelector('input')).toBeNull();
    expect(h[2].textContent).toBe('—');
  });

  it.each([
    ['2026-03-01', 'bu tarih ekstrenin başlangıcından önce'],
    ['2026-03-07', 'bu tarih ekstresi olmayan dönemde'],
  ])('%s: bakiye «—», toplam dışı, not ve ayrı uyarı', async (tarih, not) => {
    await ciz(tarih);
    const h = hucreler('Örnek Banka');
    expect(h[3].textContent).toBe(`—${not}`);
    expect(h[4].textContent).toBe('—');
    expect(toplam()).toBe(paraYaz(0));
    expect(screen.getByText('1 hesabın bakiyesi bilinmiyor, toplama dâhil değil.')).toBeInTheDocument();
    expect(screen.queryByText(/kuru bulunamadı/)).toBeNull();
  });

  it('gün zinciri kırık: «ekstre bakiyesi belirlenemedi»', async () => {
    veri.bankTransactions = [ekstre('e', '2026-03-02', 1000, 1000, 0), ekstre('e', '2026-03-02', -10, 500, 1)];
    await ciz('2026-03-02');
    expect(hucreler('Örnek Banka')[3].textContent).toBe('—ekstre bakiyesi belirlenemedi');
  });

  it('İngilizce arayüz: notlar ve uyarı İngilizce, tarih GG.AA.YYYY', async () => {
    await ciz('2026-03-05', 'en');
    expect(screen.getByText('statement balance, last movement 05.03.2026')).toBeInTheDocument();
    const giris = document.querySelector('input[type="date"]');
    if (!giris) throw new Error('tarih girişi yok');
    for (const [tarih, not] of [
      ['2026-03-01', 'before the first statement date'],
      ['2026-03-07', 'no statement for this date'],
    ]) {
      fireEvent.change(giris, { target: { value: tarih } });
      expect(screen.getByText(not)).toBeInTheDocument();
      expect(screen.getByText('Balance unknown for 1 account(s); excluded from the total.')).toBeInTheDocument();
    }
  });

  it('döviz hesabı: bakiyesi bilinmeyen «kur yok» sayılmaz; bakiyesi bilinen ama kursuz olan sayılır', async () => {
    veri.bankAccounts = [hesap('e', 'Örnek Banka', { currency: 'USD' })];
    await ciz('2026-03-07');
    expect(screen.queryByText(/kuru bulunamadı/)).toBeNull();
    expect(screen.queryByText('kur yok')).toBeNull();
    expect(screen.getByText('1 hesabın bakiyesi bilinmiyor, toplama dâhil değil.')).toBeInTheDocument();

    const giris = document.querySelector('input[type="date"]');
    if (!giris) throw new Error('tarih girişi yok');
    fireEvent.change(giris, { target: { value: '2026-03-05' } });
    expect(screen.getByText(/1 hesabın \(USD\) kuru bulunamadı/)).toBeInTheDocument();
    expect(screen.getByText('kur yok')).toBeInTheDocument();
    expect(screen.queryByText(/bakiyesi bilinmiyor/)).toBeNull();
  });
});

describe('BankBalanceReport · ekstre bakiyeli olmayan hesap ve maliyet merkezi (BE9)', () => {
  it('eski hesap (açılış + hareket); mutlak yazılmış borç DÜŞER, türü bilinmeyen satır katılmaz', async () => {
    veri.bankAccounts = [hesap('m', 'Deneme Bankası', { openingBalance: 100 })];
    veri.bankTransactions = [
      satir('m', '2026-03-02', 'credit', 50, { source: 'mikro', balance: 999 }),
      satir('m', '2026-03-03', 'debit', 30, { source: 'mikro' }),
      { id: 'bozuk', accountId: 'm', date: '2026-03-03', amount: 1000, source: 'manual' },
      // Bakiyesiz 'import' satırı hesabı ekstre bakiyeli YAPMAZ.
      satir('m', '2026-03-04', 'debit', -5, { source: 'import' }),
    ];
    await ciz('2026-03-05');
    const h = hucreler('Deneme Bankası');
    expect(h[1].querySelector('input')).toHaveValue(100);
    expect(h[2].textContent).toBe(paraYaz(15));
    expect(h[3].textContent).toBe(paraYaz(115));
    expect(toplam()).toBe(paraYaz(115));
  });

  it('maliyet merkezi seçiliyken ekstre hesabı da yalnız o merkezin hareket toplamını gösterir', async () => {
    veri.maliyetMerkezleri = [{ id: 'mm1', kod: 'M1', ad: 'Şantiye' }];
    veri.bankTransactions = [
      ...EKSTRE_SATIRLARI,
      satir('e', '2026-03-08', 'debit', 40, { source: 'mikro', costCenterId: 'mm1' }),
    ];
    await ciz('2026-03-07');
    fireEvent.change(screen.getByTitle('Maliyet merkezi'), { target: { value: 'mm1' } });
    // asOf 07.03: 08.03 satırı henüz yok.
    expect(hucreler('Örnek Banka')[3].textContent).toBe(paraYaz(0));
    const giris = document.querySelector('input[type="date"]');
    if (!giris) throw new Error('tarih girişi yok');
    fireEvent.change(giris, { target: { value: '2026-03-09' } });
    const h = hucreler('Örnek Banka');
    expect(h[1].querySelector('input')).toHaveValue(0);
    expect(h[2].textContent).toBe(paraYaz(-40));
    expect(h[3].textContent).toBe(paraYaz(-40));
    expect(screen.queryByText(/ekstre bakiyesi/)).toBeNull();
  });
});

// Şartname «küçük istekler 3» Bölüm B (BG4): gizli hesap raporda yoktur.
describe('BankBalanceReport · gizli hesap', () => {
  it('`gizli: true` hesap satırda, toplamda ve «bilinmiyor» uyarısında yok; `gizli: false` görünür', async () => {
    veri.bankAccounts = [
      hesap('m', 'Örnek Banka A', { openingBalance: 100, gizli: false }),
      hesap('g', 'Örnek Banka B', { openingBalance: 40, gizli: true }),
      hesap('u', 'Örnek Banka C', { currency: 'USD', openingBalance: 5, gizli: true }),
    ];
    veri.bankTransactions = [];
    await ciz('2026-03-05');
    expect(screen.queryByText('Örnek Banka B')).toBeNull();
    expect(screen.queryByText('Örnek Banka C')).toBeNull();
    expect(toplam()).toBe(paraYaz(100));
    expect(screen.queryByText(/kuru bulunamadı/)).toBeNull();
  });
});
