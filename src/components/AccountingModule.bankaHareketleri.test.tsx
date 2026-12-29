/**
 * AccountingModule.bankaHareketleri.test.tsx — GERÇEK `AccountingModule` ile «Banka Hareketleri» bağlanışı (şartname «Banka
 * hareketleri ekstreden» BE8): veri modülün kendi dinleyicilerinden gelir, yetki tablosu (`rbac`) düğmeleri belirler, «Ekstre Yükle»
 * içe aktarma penceresini ham hesap listesiyle açar. Veri uydurmadır.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import AccountingModule from './AccountingModule';
import { koleksiyonAyarla, sifirla } from '../hooks/useArkaPlanIsi.testDuzenegi';

/** İlk görüntüsü HİÇ gelmeyen koleksiyonlar (`hazir` sınaması) ve açılan dinleyiciler. */
const akis = vi.hoisted(() => ({ sessiz: new Set<string>(), acilan: [] as string[] }));

vi.mock('../lib/dbClient', async () => {
  const sahte = (await import('../hooks/useArkaPlanIsi.testDuzenegi')).dbClientSahtesi;
  return {
    ...sahte,
    onSnapshot: (...p: Parameters<typeof sahte.onSnapshot>) => {
      const hedef = p[0];
      const ad = hedef.type === 'query' ? hedef.coll : hedef.path;
      if (ad) akis.acilan.push(ad);
      return ad && akis.sessiz.has(ad) ? () => {} : sahte.onSnapshot(...p);
    },
    addDoc: vi.fn(() => Promise.resolve({ id: 'yeni' })),
    updateDoc: vi.fn(() => Promise.resolve()),
    deleteDoc: vi.fn(() => Promise.resolve()),
    getDocs: vi.fn(() => Promise.resolve({ docs: [] })),
    serverTimestamp: vi.fn(() => 'şimdi'),
  };
});
vi.mock('../services/authFetch', () => ({ authFetch: vi.fn(() => Promise.resolve(new Response('{}', { status: 200 }))) }));

beforeEach(() => {
  sifirla();
  akis.sessiz.clear();
  akis.acilan.length = 0;
  koleksiyonAyarla('bankAccounts', [{ id: 'a', veri: { bankName: 'Örnek Banka' } }]);
  koleksiyonAyarla('bankTransactions', [{
    id: 'h1', veri: {
      accountId: 'a', accountName: 'Örnek Banka', date: '2026-03-02', description: 'Uydurma tahsilat', amount: 100, type: 'credit',
      balance: 1100, currency: 'TRY', source: 'import', importBatch: 'parti-1', importFile: 'mart.csv',
    },
  }]);
});

async function ciz(userRole: string, isAuthenticated: boolean) {
  render(<AccountingModule orders={[]} currentLanguage="tr" isAuthenticated={isAuthenticated} userRole={userRole} initialTab="banka_hareketleri" />);
  await act(async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); });
}
const yuklemeleriAc = () => fireEvent.click(screen.getByRole('button', { name: /^Yüklemeler/ }));

describe('AccountingModule · Banka Hareketleri', () => {
  it('Yönetici: satırlar, «Ekstre Yükle» ve «Geri al»', async () => {
    await ciz('Admin', true);
    expect(screen.getByText('Uydurma tahsilat')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Ekstre Yükle' })).toBeInTheDocument();
    yuklemeleriAc();
    expect(screen.getByRole('button', { name: 'Geri al' })).toBeInTheDocument();
  });

  it('Muhasebe: «Ekstre Yükle» var, «Geri al» yok', async () => {
    await ciz('Accounting', true);
    expect(screen.getByText('Uydurma tahsilat')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Ekstre Yükle' })).toBeInTheDocument();
    yuklemeleriAc();
    expect(screen.queryByRole('button', { name: 'Geri al' })).toBeNull();
  });

  it('Müdür (salt okuma): yalnız yetki notu; banka dinleyicileri açılmaz', async () => {
    await ciz('Manager', false);
    expect(screen.getByText('Banka hareketlerini görmek için Muhasebe\'de tam yetki gerekir.')).toBeInTheDocument();
    expect(screen.queryByText('Uydurma tahsilat')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Ekstre Yükle' })).toBeNull();
    expect(screen.queryByText(/Henüz hareket yok/)).toBeNull();
    expect(akis.acilan).not.toContain('bankTransactions');
    expect(akis.acilan).not.toContain('bankAccounts');
  });

  it.each(['bankAccounts', 'bankTransactions'])('%s görüntüsü gelmeden «yükleniyor»; «Henüz hareket yok» ve «silinmiş hesap» yazılmaz', async ad => {
    akis.sessiz.add(ad);
    await ciz('Admin', true);
    expect(screen.getByText('Hareketler yükleniyor… Uzun sürerse sayfayı yenileyin.')).toBeInTheDocument();
    expect(screen.queryByText(/Henüz hareket yok/)).toBeNull();
    expect(screen.queryByText(/silinmiş hesap/)).toBeNull();
  });

  it('«Ekstre Yükle» pencereyi açar; hesap listesi ham (para birimi varsayılanı doldurulmaz)', async () => {
    await ciz('Admin', true);
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Ekstre Yükle' })); });
    expect(screen.getByText('Banka Ekstresi İçe Aktar')).toBeInTheDocument();
    const hesapSecimi = screen.getByRole('option', { name: 'Hesap seçin…' }).closest('select') as HTMLSelectElement;
    expect(Array.from(hesapSecimi.options).map(o => o.textContent)).toEqual(['Hesap seçin…', 'Örnek Banka']);
  });
});
