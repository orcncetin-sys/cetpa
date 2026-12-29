/**
 * AccountingModule.odemeDurumu.test.tsx — GERÇEK `AccountingModule`: ödeme durumu kancası yalnız Faturalar sekmesinde etkin, sonucu
 * Faturalar satırına ulaşıyor (şartname «Faturalar ödeme durumu» OD15). Veri uydurmadır.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, render } from '@testing-library/react';
import AccountingModule from './AccountingModule';
import { useFaturaOdemeDurumu } from '../hooks/useFaturaOdemeDurumu';
import { koleksiyonAyarla, sifirla } from '../hooks/useArkaPlanIsi.testDuzenegi';

const istekler = vi.hoisted(() => [] as string[]);
vi.mock('../lib/dbClient', async () => {
  const sahte = (await import('../hooks/useArkaPlanIsi.testDuzenegi')).dbClientSahtesi;
  return { ...sahte, getDocs: vi.fn(() => Promise.resolve({ docs: [] })), serverTimestamp: vi.fn(() => 'şimdi') };
});
vi.mock('../services/authFetch', () => ({
  authFetch: vi.fn((yol: string) => {
    istekler.push(String(yol));
    const govde = String(yol).includes('fatura-odeme-durumu')
      ? { success: true, durumlar: { 'ornek-1': { durum: 'odenmedi', acik: 100 } }, bilinmeyenCari: 0 } : {};
    return Promise.resolve(new Response(JSON.stringify(govde), { status: 200 }));
  }),
}));
// Kanca GERÇEK; yalnız aldığı bağımsız değişkenler gözlenir.
vi.mock('../hooks/useFaturaOdemeDurumu', async (asil) => {
  const g = await asil<typeof import('../hooks/useFaturaOdemeDurumu')>();
  return { ...g, useFaturaOdemeDurumu: vi.fn(g.useFaturaOdemeDurumu) };
});

const kanca = vi.mocked(useFaturaOdemeDurumu);
const UC = '/api/muhasebe/fatura-odeme-durumu';
const otur = async () => { await act(async () => { for (let i = 0; i < 20; i++) await new Promise(r => setTimeout(r, 0)); }); };
const agac = (sekme: string, rol = 'Admin', oturum = true) =>
  <AccountingModule orders={[]} currentLanguage="tr" isAuthenticated={oturum} userRole={rol} controlledTab={sekme} onControlledTabChange={() => {}} />;

beforeEach(() => {
  sifirla(); istekler.length = 0; kanca.mockClear();
  koleksiyonAyarla('mikroFaturalar', [{ id: 'ornek-1', veri: {
    cha_tip: 0, cha_evrakno_seri: '', cha_evrakno_sira: 1, cha_tarihi: `${new Date().getFullYear()}-01-15`, cha_meblag: 100,
  } }]);
});

describe('AccountingModule · ödeme durumu bağlanışı', () => {
  it('Faturalar sekmesinde kanca etkin; rozet satıra ulaşır; sekmeye her girişte yeniden istenir', async () => {
    const { rerender } = render(agac('faturalar'));
    await otur();
    expect(kanca).toHaveBeenLastCalledWith(true, 'Admin');
    expect(document.querySelector('[data-odeme-durumu="ornek-1"]')?.textContent).toBe('Ödenmedi');
    expect(istekler.filter(y => y === UC)).toHaveLength(1);
    rerender(agac('yevmiye'));
    await otur();
    expect(kanca).toHaveBeenLastCalledWith(false, 'Admin');
    rerender(agac('faturalar'));
    await otur();
    expect(istekler.filter(y => y === UC)).toHaveLength(2);
  });
  it('başka sekmede kanca etkin değil, istek yok', async () => {
    render(agac('yevmiye'));
    await otur();
    expect(kanca.mock.calls.every(c => c[0] === false)).toBe(true);
    expect(istekler).not.toContain(UC);
  });
  it('oturum yokken etkin değil; tanınmayan rol `null` olarak geçer', async () => {
    render(agac('faturalar', 'Uydurma', false));
    await otur();
    expect(kanca).toHaveBeenLastCalledWith(false, null);
    expect(istekler).not.toContain(UC);
  });
});
