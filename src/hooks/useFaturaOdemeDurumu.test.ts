/**
 * useFaturaOdemeDurumu.test.ts — ödeme durumu kancası ve saf yanıt çözümü (şartname «Faturalar ödeme durumu» OD14).
 * Veri uydurmadır.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';

const uc = vi.hoisted(() => ({
  istekler: [] as string[],
  bekleyen: [] as Array<{ coz: (v: unknown) => void; reddet: (e: unknown) => void }>,
}));
vi.mock('../services/authFetch', () => ({
  authFetch: (yol: string) => {
    uc.istekler.push(String(yol));
    return new Promise((coz, reddet) => { uc.bekleyen.push({ coz, reddet }); });
  },
}));

import { useFaturaOdemeDurumu, odemeDurumuYanitiCoz } from './useFaturaOdemeDurumu';
import type { AppRole } from '../lib/rbac';

const yanit = (govde: unknown, ok = true) => ({ ok, json: async () => govde });
const basarili = (durumlar: unknown) => yanit({ success: true, durumlar, bilinmeyenCari: 0 });
const bekle = async () => { await act(async () => { for (let i = 0; i < 6; i++) await Promise.resolve(); }); };
const cevapla = async (sira: number, v: unknown) => { uc.bekleyen[sira].coz(v); await bekle(); };
const kur = (etkin = true, rol: AppRole | null = 'Admin') =>
  renderHook((p: { etkin: boolean; rol: AppRole | null }) => useFaturaOdemeDurumu(p.etkin, p.rol), { initialProps: { etkin, rol } });

beforeEach(() => { uc.istekler = []; uc.bekleyen = []; });

describe('odemeDurumuYanitiCoz — saf yanıt çözümü', () => {
  it('geçerli girişler haritaya alınır; yalnız durum ve açık taşınır', () => {
    const h = odemeDurumuYanitiCoz(true, { success: true, bilinmeyenCari: 3, durumlar: { a: { durum: 'kismi', acik: 5.5, fazla: 1 } } });
    expect(h && [...h]).toEqual([['a', { durum: 'kismi', acik: 5.5 }]]);
  });
  it('bozuk girişler tek tek elenir', () => {
    const h = odemeDurumuYanitiCoz(true, { success: true, durumlar: {
      iyi: { durum: 'odendi', acik: 0 }, baska: { durum: 'belki', acik: 0 }, eksi: { durum: 'kismi', acik: -1 },
      nan: { durum: 'kismi', acik: Number.NaN }, sonsuz: { durum: 'kismi', acik: Infinity }, metin: { durum: 'kismi', acik: '5' },
      yok: { durum: 'odenmedi' }, bos: null, dizi: [],
    } });
    expect(h && [...h.keys()]).toEqual(['iyi']);
  });
  it.each([
    ['yanıt başarısız', false, { success: true, durumlar: {} }],
    ['success true değil', true, { success: 'true', durumlar: {} }],
    ['durumlar yok', true, { success: true }],
    ['durumlar dizi', true, { success: true, durumlar: [] }],
    ['durumlar metin', true, { success: true, durumlar: 'x' }],
    ['gövde nesne değil', true, '<html>'],
    ['gövde null', true, null],
  ])('%s → hata (null)', (_ad, ok, govde) => {
    expect(odemeDurumuYanitiCoz(ok, govde)).toBeNull();
  });
});

describe('useFaturaOdemeDurumu — kanca', () => {
  it('etkin + yetkili rol: uç çağrılır; yükleniyor → hazır', async () => {
    const { result } = kur(true, 'Accounting');
    expect(uc.istekler).toEqual(['/api/muhasebe/fatura-odeme-durumu']);
    expect(result.current.hal).toBe('yukleniyor');
    expect(result.current.durumlar.size).toBe(0);
    await cevapla(0, basarili({ a: { durum: 'odendi', acik: 0 } }));
    expect(result.current.hal).toBe('hazir');
    expect(result.current.durumlar.get('a')).toEqual({ durum: 'odendi', acik: 0 });
  });

  it.each<[string, boolean, AppRole | null]>([
    ['etkin değil', false, 'Admin'], ['yetkisiz rol (Satış)', true, 'Sales'], ['rol yok', true, null],
  ])('%s → istek ATILMAZ, hâl yok, harita boş', async (_ad, etkin, rol) => {
    const { result } = kur(etkin, rol);
    await bekle();
    expect(uc.istekler).toEqual([]);
    expect(result.current.hal).toBe('yok');
    expect(result.current.durumlar.size).toBe(0);
  });

  it.each([
    ['yanıt 500', yanit({ success: false }, false)],
    ['gövde JSON değil', { ok: true, json: async () => { throw new SyntaxError('html'); } }],
  ])('%s → hâl hata, harita boş', async (_ad, v) => {
    const { result } = kur();
    await cevapla(0, v);
    expect(result.current.hal).toBe('hata');
    expect(result.current.durumlar.size).toBe(0);
  });

  it('ağ hatası yakalanır → hata', async () => {
    const { result } = kur();
    uc.bekleyen[0].reddet(new Error('ağ'));
    await bekle();
    expect(result.current.hal).toBe('hata');
  });

  it('kapanınca yok + boş; yeniden açılınca yeniden istenir ve eski harita görünmez', async () => {
    const { result, rerender } = kur();
    await cevapla(0, basarili({ a: { durum: 'odendi', acik: 0 } }));
    rerender({ etkin: false, rol: 'Admin' });
    expect(result.current.hal).toBe('yok');
    expect(result.current.durumlar.size).toBe(0);
    rerender({ etkin: true, rol: 'Admin' });
    expect(uc.istekler).toHaveLength(2);
    expect(result.current.hal).toBe('yukleniyor');
    expect(result.current.durumlar.size).toBe(0);
  });

  it('kapanış karesinde (etki henüz koşmadan) eski harita çizilmez', async () => {
    const kareler: Array<{ etkin: boolean; hal: string; adet: number }> = [];
    const { rerender } = renderHook((p: { etkin: boolean }) => {
      const s = useFaturaOdemeDurumu(p.etkin, 'Admin');
      kareler.push({ etkin: p.etkin, hal: s.hal, adet: s.durumlar.size });
      return s;
    }, { initialProps: { etkin: true } });
    await cevapla(0, basarili({ a: { durum: 'odendi', acik: 0 } }));
    rerender({ etkin: false });
    const kapali = kareler.filter(k => !k.etkin);
    expect(kapali.length).toBeGreaterThan(0);
    expect(kapali.every(k => k.hal === 'yok' && k.adet === 0)).toBe(true);
  });

  it('rol değişince yeni istek: hâl yükleniyor ve harita BOŞALIR', async () => {
    const { result, rerender } = kur(true, 'Admin');
    await cevapla(0, basarili({ a: { durum: 'odendi', acik: 0 } }));
    rerender({ etkin: true, rol: 'Manager' });
    expect(uc.istekler).toHaveLength(2);
    expect(result.current.hal).toBe('yukleniyor');
    expect(result.current.durumlar.size).toBe(0);
  });

  it('geç gelen ESKİ yanıt uygulanmaz', async () => {
    const { result, rerender } = kur();
    rerender({ etkin: false, rol: 'Admin' });
    rerender({ etkin: true, rol: 'Admin' });
    await cevapla(1, basarili({ yeni: { durum: 'odenmedi', acik: 1 } }));
    await cevapla(0, basarili({ eski: { durum: 'odendi', acik: 0 } }));
    expect([...result.current.durumlar.keys()]).toEqual(['yeni']);
    expect(result.current.hal).toBe('hazir');
  });
});
