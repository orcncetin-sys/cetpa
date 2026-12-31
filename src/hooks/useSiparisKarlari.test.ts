// @vitest-environment jsdom
/** Şartname «siparis-kar» SK4: istek ne zaman atılır. */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act, cleanup } from '@testing-library/react';
import { useSiparisKarlari, type KarSiparisi } from './useSiparisKarlari';
import { siparisKarlariGetir } from '../services/siparisKarIstemcisi';
import type { SiparisFaturaKari } from '../server/rapor/siparisKarlari';

vi.mock('../services/siparisKarIstemcisi', () => ({ siparisKarlariGetir: vi.fn() }));

const fatura = (sira: string): SiparisFaturaKari =>
  ({ yil: 2026, seri: '', sira, satirlar: [], net: 0, masraf: 0, maliyet: 0, karsizSatir: 0, alisIadesi: false, irsaliyeli: false });
const mf = (sira: string): KarSiparisi => ({ id: `mf-${sira}`, source: 'mikro-fatura', mikroEvrak: { seri: '', sira } });

let coz: ((f: SiparisFaturaKari[]) => void)[] = [];
let dusur: ((e: Error) => void)[] = [];
beforeEach(() => {
  coz = []; dusur = [];
  vi.mocked(siparisKarlariGetir).mockReset().mockImplementation(() => new Promise((c, d) => { coz.push(c); dusur.push(d); }));
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const kur = (ilk: KarSiparisi | null, rol = 'Admin') =>
  renderHook(({ acilan, rol: r }) => useSiparisKarlari(r, acilan), { initialProps: { acilan: ilk, rol } });
const istek = () => vi.mocked(siparisKarlariGetir).mock.calls.length;
const bitir = async (f: SiparisFaturaKari[]) => { await act(async () => { coz[coz.length - 1](f); }); };
const hata = async () => { await act(async () => { dusur[dusur.length - 1](new Error('x')); }); };

describe('useSiparisKarlari', () => {
  it('MF olmayan ya da kapalı panelde istek yok', () => {
    const h = kur(null);
    h.rerender({ acilan: { id: 's', source: 'shopify' }, rol: 'Admin' });
    expect(istek()).toBe(0);
    expect(h.result.current.kar({ id: 's', source: 'shopify' })).toBeUndefined();
  });

  it('panel istek uçarken kapanıp açılır: tek istek, sonuç saklanır; ikinci panelde ikinci istek yok', async () => {
    const h = kur(mf('1'));
    expect(h.result.current.kar(mf('1'))).toEqual({ durum: 'yukleniyor', fatura: null });
    h.rerender({ acilan: null, rol: 'Admin' });
    h.rerender({ acilan: mf('1'), rol: 'Admin' });
    h.rerender({ acilan: null, rol: 'Admin' });
    await bitir([fatura('1'), fatura('2')]);
    h.rerender({ acilan: mf('2'), rol: 'Admin' });
    expect(istek()).toBe(1);
    expect(h.result.current.kar(mf('2'))).toEqual({ durum: 'hazir', fatura: fatura('2') });
  });

  it('hata sonrası başka sipariş (ya da aynısı yeniden) açılınca yeniden denenir; açık panelde döngü yok', async () => {
    const h = kur(mf('1'));
    await hata();
    expect(h.result.current.kar(mf('1'))?.durum).toBe('hata');
    h.rerender({ acilan: mf('1'), rol: 'Admin' });
    expect(istek()).toBe(1);
    h.rerender({ acilan: mf('2'), rol: 'Admin' });
    expect(istek()).toBe(2);
    await hata();
    h.rerender({ acilan: null, rol: 'Admin' });
    h.rerender({ acilan: mf('2'), rol: 'Admin' });
    expect(istek()).toBe(3);
    await bitir([fatura('2')]);
    expect(h.result.current.kar(mf('2'))?.durum).toBe('hazir');
  });

  it('faturası yanıtta olmayan sipariş için bir kez daha istenir, döngü yok', async () => {
    const h = kur(mf('9'));
    await bitir([fatura('1')]);
    expect(istek()).toBe(1);
    expect(h.result.current.kar(mf('9'))).toEqual({ durum: 'hazir', fatura: null });
    h.rerender({ acilan: null, rol: 'Admin' });
    h.rerender({ acilan: mf('9'), rol: 'Admin' });
    expect(istek()).toBe(2);
    expect(h.result.current.kar(mf('9'))?.durum).toBe('yukleniyor');
    expect(h.result.current.kar(mf('1'))?.durum).toBe('hazir');
    await bitir([fatura('1')]);
    h.rerender({ acilan: null, rol: 'Admin' });
    h.rerender({ acilan: mf('9'), rol: 'Admin' });
    expect(istek()).toBe(2);
    h.rerender({ acilan: mf('8'), rol: 'Admin' });
    expect(istek()).toBe(3);
  });

  it('yetkisiz rolde istek yok; rol panel açıkken yetkiliye dönünce istek; yetkisize dönünce değer verilmez', async () => {
    const h = kur(mf('1'), 'Sales');
    expect(istek()).toBe(0);
    expect(h.result.current.yetkili).toBe(false);
    h.rerender({ acilan: mf('1'), rol: 'Manager' });
    expect(istek()).toBe(1);
    await bitir([fatura('1')]);
    h.rerender({ acilan: mf('1'), rol: 'Sales' });
    expect(h.result.current.kar(mf('1'))).toBeUndefined();
    h.rerender({ acilan: mf('1'), rol: 'Accounting' });
    expect(h.result.current.kar(mf('1'))?.durum).toBe('hazir');
    expect(istek()).toBe(1);
  });
});
