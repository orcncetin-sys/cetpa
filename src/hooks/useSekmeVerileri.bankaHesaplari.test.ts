/**
 * useSekmeVerileri.bankaHesaplari.test.ts: banka hesabı listesi, onu OKUYAN her Muhasebe alt sekmesinde yüklenir (onarım 4, O4-A4).
 *
 * Hata: `bankAccounts` dinleyicisi yalnız Bilanço alt sekmesinde açılıyordu. Banka sekmesindeki CSV ekstre penceresi aynı listeyi
 * (`MuhasebePage` → `bankAccounts={p547BankAccounts…}`) okur; doğrudan Banka sekmesine girince liste boş kalır ve pencere
 * «önce hesap ekleyin» uyarısı verirdi. Okuyan alt sekmeler (MuhasebePage'de `p547BankAccounts` kullanımı): `banka` ve `bilanco`.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { useSekmeVerileri, type SekmeVeriGirdi } from './useSekmeVerileri';
import { koleksiyonAyarla, sifirla } from './useArkaPlanIsi.testDuzenegi';

vi.mock('../lib/dbClient', async () => (await import('./useArkaPlanIsi.testDuzenegi')).dbClientSahtesi);

const girdi = (muhasebeTab: string): SekmeVeriGirdi =>
  ({ user: { uid: 'u1' }, activeTab: 'muhasebe', muhasebeTab, lojistikTab: '', purchasingSubTab: '', p625BudgetYear: 2026 });
const HESAPLAR = [
  { id: 'h1', veri: { bankName: 'Ziraat', accountType: 'Vadesiz', balance: 1000, currency: 'TRY' } },
  { id: 'h2', veri: { bankName: 'Garanti', accountType: 'Vadesiz', balance: 500, currency: 'USD' } },
];

describe('useSekmeVerileri · banka hesapları', () => {
  beforeEach(() => { sifirla(); koleksiyonAyarla('bankAccounts', HESAPLAR); });

  it.each(['banka', 'bilanco'])('%s alt sekmesi: hesap listesi dolu gelir', async (sekme) => {
    const { result } = renderHook(() => useSekmeVerileri(girdi(sekme)));
    await waitFor(() => expect(result.current.p547BankAccounts).toHaveLength(2));
    expect(result.current.p547BankAccounts.map(h => h.bankName).sort()).toEqual(['Garanti', 'Ziraat']);
  });

  it.each(['banka', 'bilanco'])('%s alt sekmesi: gizli hesap listede yok (ekstre penceresi ve bilanço bunu okur)', async (sekme) => {
    koleksiyonAyarla('bankAccounts', [...HESAPLAR, { id: 'h3', veri: { bankName: 'Örnek Banka A', balance: 900, currency: 'TRY', gizli: true } }]);
    const { result } = renderHook(() => useSekmeVerileri(girdi(sekme)));
    await waitFor(() => expect(result.current.p547BankAccounts).toHaveLength(2));
    expect(result.current.p547BankAccounts.map(h => h.id).sort()).toEqual(['h1', 'h2']);
  });

  it('listeyi okumayan alt sekme (masraf): dinleyici açılmaz', async () => {
    const { result } = renderHook(() => useSekmeVerileri(girdi('masraf')));
    await new Promise(r => setTimeout(r, 20));
    expect(result.current.p547BankAccounts).toEqual([]);
  });
});
