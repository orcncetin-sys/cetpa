// @vitest-environment jsdom
/** CariEkstrePanel.makbuz.test.tsx — Cari Ekstre'de «Makbuz» düğmesi (şartname «Tahsilat makbuzu» MK14). */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import CariEkstrePanel from './CariEkstrePanel';
import { useAppStore } from '../store/appStore';
import { UserRole } from '../types';
import { koleksiyonAyarla, sifirla } from '../hooks/useArkaPlanIsi.testDuzenegi';
import { makbuzIndir } from '../services/makbuzIstemcisi';

const authFetch = vi.hoisted(() => vi.fn());
const abonelikler = vi.hoisted(() => [] as string[]);
vi.mock('../services/authFetch', () => ({ authFetch }));
vi.mock('../services/ebelgeIndir', () => ({ eBelgeIndir: vi.fn() }));
vi.mock('../services/makbuzIstemcisi', () => ({ makbuzIndir: vi.fn(() => Promise.resolve()) }));
vi.mock('./MikroFaturaDetay', () => ({ default: () => <div>fatura-detayi</div> }));
vi.mock('../lib/dbClient', async () => {
  const sahte = (await import('../hooks/useArkaPlanIsi.testDuzenegi')).dbClientSahtesi;
  return {
    ...sahte,
    onSnapshot: (hedef: Parameters<typeof sahte.onSnapshot>[0], next: (s: unknown) => void) => {
      abonelikler.push(hedef.path ?? hedef.coll ?? '');
      return sahte.onSnapshot(hedef, next);
    },
  };
});

const satir = (id: string, belge: string, evrakTip = 34) => ({
  id, cha_evrak_tip: evrakTip, cha_cinsi: 0, cha_tip: 1, cha_meblag: 100, cha_tarihi: '2026-03-10', cha_belge_no: belge,
  cha_evrakno_seri: 'A', cha_evrakno_sira: 1,
});
const makbuz = (sira: number, guid: string, durum = 'gecerli') => ({
  id: `tm-${sira}`, veri: { sira, no: `TM-00000${sira}`, durum, kaynak: { guid } },
});

beforeEach(() => {
  sifirla();
  abonelikler.length = 0;
  vi.mocked(makbuzIndir).mockClear();
  authFetch.mockReset();
  authFetch.mockResolvedValue(new Response(JSON.stringify({
    success: true, satirlar: [satir('AAAA-1', 'ODEME-1', 63), satir('bbbb-2', 'ODEME-2')],
  })));
});
afterEach(() => { cleanup(); useAppStore.setState({ userRole: UserRole.Sales }); });

const ciz = async (rol: UserRole) => {
  useAppStore.setState({ userRole: rol });
  render(<CariEkstrePanel cariKod="C1" currentLanguage="tr" />);
  await act(async () => { await new Promise(r => setTimeout(r, 0)); });
  await screen.findByText('ODEME-1');
};
const dugmeler = () => screen.queryAllByRole('button', { name: 'Makbuz' });

describe('Cari Ekstre — Makbuz düğmesi', () => {
  it('küçük harfte eşit GUID, geçerli olanlardan en büyük sıra; tıklama fatura detayını AÇMAZ', async () => {
    // 'aaaa-1': iki geçerli + daha büyük sıralı bir iptal. 'bbbb-2': yalnız iptal.
    koleksiyonAyarla('tahsilatMakbuzlari', [makbuz(2, 'aaaa-1'), makbuz(1, 'aaaa-1'), makbuz(3, 'aaaa-1', 'iptal'), makbuz(4, 'bbbb-2', 'iptal')]);
    await ciz(UserRole.Manager);
    expect(dugmeler()).toHaveLength(1);
    fireEvent.click(dugmeler()[0]);
    expect(makbuzIndir).toHaveBeenCalledWith('tr', [expect.objectContaining({ no: 'TM-000002' })]);
    expect(screen.queryByText('fatura-detayi')).toBeNull();
  });

  it('listede makbuzlu satır yoksa sütun eklenmez', async () => {
    koleksiyonAyarla('tahsilatMakbuzlari', [makbuz(1, 'baska-guid')]);
    await ciz(UserRole.Admin);
    expect(screen.queryByRole('columnheader', { name: 'Makbuz' })).toBeNull();
    expect(dugmeler()).toHaveLength(0);
  });

  it('Mikro kipi dışında (cari kodu yok) makbuz aboneliği açılmaz', async () => {
    useAppStore.setState({ userRole: UserRole.Admin });
    render(<CariEkstrePanel customerName="Örnek Müşteri" currentLanguage="tr" />);
    await act(async () => { await new Promise(r => setTimeout(r, 0)); });
    expect(abonelikler).not.toContain('tahsilatMakbuzlari');
  });

  it('okuma yetkisi olmayan rolde abonelik ve düğme yok', async () => {
    koleksiyonAyarla('tahsilatMakbuzlari', [makbuz(1, 'aaaa-1')]);
    await ciz(UserRole.Sales);
    expect(abonelikler).not.toContain('tahsilatMakbuzlari');
    expect(dugmeler()).toHaveLength(0);
  });
});
