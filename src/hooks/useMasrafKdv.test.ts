import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, waitFor, act, cleanup } from '@testing-library/react';
import { useMasrafKdv } from './useMasrafKdv';
import { masrafKdvGetir, type MasrafKdvYaniti } from '../services/masrafKdvIstemcisi';

vi.mock('../services/masrafKdvIstemcisi', () => ({ masrafKdvGetir: vi.fn() }));
beforeEach(() => { vi.mocked(masrafKdvGetir).mockReset(); vi.spyOn(console, 'warn').mockImplementation(() => {}); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const veri = (adet: number) => ({ adet }) as MasrafKdvYaniti;
const ciz = (etkin: boolean, yil = 2026, ay = 3) =>
  renderHook(p => useMasrafKdv(p.etkin, p.yil, p.ay), { initialProps: { etkin, yil, ay } });

describe('useMasrafKdv', () => {
  it('etkin değilse istek yok, «kapali»', () => {
    expect(ciz(false).result.current).toEqual({ tur: 'kapali' });
    expect(masrafKdvGetir).not.toHaveBeenCalled();
  });
  it.each([[1999, 3], [new Date().getFullYear() + 1, 3], [2026, 0], [2026, 13], [2025.5, 3]])('geçersiz dönem %d/%d: istek yok', (yil, ay) => {
    expect(ciz(true, yil, ay).result.current).toEqual({ tur: 'kapali' });
    expect(masrafKdvGetir).not.toHaveBeenCalled();
  });
  it('yükleniyor, sonra veri', async () => {
    vi.mocked(masrafKdvGetir).mockResolvedValue(veri(1));
    const { result } = ciz(true);
    expect(result.current).toEqual({ tur: 'yukleniyor' });
    await waitFor(() => expect(result.current).toEqual({ tur: 'veri', veri: veri(1) }));
    expect(masrafKdvGetir).toHaveBeenCalledWith(2026, 3);
  });
  it('hata «0» olmaz', async () => {
    vi.mocked(masrafKdvGetir).mockRejectedValue(new Error('düştü'));
    const { result } = ciz(true);
    await waitFor(() => expect(result.current).toEqual({ tur: 'hata' }));
  });
  it('dönem değiştiği İLK karede de eski yanıt basılmaz', async () => {
    vi.mocked(masrafKdvGetir).mockResolvedValueOnce(veri(1)).mockImplementation(() => new Promise(() => {}));
    const kareler: string[] = [];
    const { rerender } = renderHook(ay => { const d = useMasrafKdv(true, 2026, ay); kareler.push(`${ay}:${d.tur}`); return d; }, { initialProps: 3 });
    await waitFor(() => expect(kareler).toContain('3:veri'));
    rerender(4);
    expect(kareler.filter(k => k.startsWith('4:'))).not.toContain('4:veri');
  });
  it('dönem değişince eski yanıt gösterilmez; geç gelen eski yanıt düşer', async () => {
    const coz: ((v: MasrafKdvYaniti) => void)[] = [];
    vi.mocked(masrafKdvGetir).mockImplementation(() => new Promise(r => coz.push(r)));
    const { result, rerender } = ciz(true);
    await act(async () => coz[0](veri(1)));
    expect(result.current.tur).toBe('veri');
    rerender({ etkin: true, yil: 2026, ay: 4 });
    expect(result.current).toEqual({ tur: 'yukleniyor' });
    rerender({ etkin: true, yil: 2026, ay: 5 });
    await act(async () => coz[2](veri(5)));
    await act(async () => coz[1](veri(4)));
    expect(result.current).toEqual({ tur: 'veri', veri: veri(5) });
    rerender({ etkin: false, yil: 2026, ay: 5 });
    expect(result.current).toEqual({ tur: 'kapali' });
  });
});
