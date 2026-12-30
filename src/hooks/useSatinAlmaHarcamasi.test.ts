/**
 * useSatinAlmaHarcamasi.test.ts: bütçe harcaması kancası (şartname BE2 / BE6): kapalıyken istek yok, ay kümesi değişince yeniden,
 * yalnız SON isteğin yanıtı. Veri uydurmadır.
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

import { useSatinAlmaHarcamasi } from './useSatinAlmaHarcamasi';
import type { AppRole } from '../lib/rbac';

const ayVerisi = (ay: string, tutar: number) => ({
  ay, kategoriler: [{ kategori: 'Deneme A', tutar }], kategorisiz: { tutar: 0, stokKodu: 0 }, netiBilinmeyenSatir: 0, faturasizGirisSatiri: 0,
});
const basarili = (ay: string, tutar: number) =>
  ({ ok: true, json: async () => ({ success: true, gunuOkunamayanSatir: 0, aylar: [ayVerisi(ay, tutar)] }) });
const bekle = async () => { await act(async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); }); };
const cevapla = async (sira: number, v: unknown) => { uc.bekleyen[sira].coz(v); await bekle(); };
interface P { etkin: boolean; rol: AppRole | null; aylar: string[] }
const kur = (p: Partial<P> = {}) => renderHook((q: P) => useSatinAlmaHarcamasi(q.etkin, q.rol, q.aylar),
  { initialProps: { etkin: true, rol: 'Purchasing', aylar: ['2026-12'], ...p } as P });
const YOL = (a: string) => `/api/reports/satin-alma-harcamasi?aylar=${a}`;

beforeEach(() => { uc.istekler = []; uc.bekleyen = []; });

describe('useSatinAlmaHarcamasi', () => {
  it('yükleniyor → hazır; aynı ay kümesiyle yeniden çizim yeni istek atmaz', async () => {
    const { result, rerender } = kur();
    expect(result.current).toEqual({ hal: 'yukleniyor', harcama: null });
    await cevapla(0, basarili('2026-12', 10));
    expect(result.current.hal).toBe('hazir');
    expect(result.current.harcama?.aylar).toEqual([ayVerisi('2026-12', 10)]);
    rerender({ etkin: true, rol: 'Purchasing', aylar: ['2026-12'] });
    await bekle();
    expect(uc.istekler).toEqual([YOL('2026-12')]);
  });

  it.each<[string, Partial<P>]>([
    ['kapalı', { etkin: false }], ['ay yok', { aylar: [] }], ['Lojistik', { rol: 'Logistics' }], ['rol yok', { rol: null }],
  ])('%s → istek ATILMAZ, hâl yok', async (_ad, p) => {
    const { result } = kur(p);
    await bekle();
    expect(uc.istekler).toEqual([]);
    expect(result.current).toEqual({ hal: 'yok', harcama: null });
  });

  it('ay kümesi değişince yeniden ister; yanıt gelene kadar yeni ay eldeki yanıtta YOK', async () => {
    const { result, rerender } = kur();
    await cevapla(0, basarili('2026-12', 10));
    rerender({ etkin: true, rol: 'Purchasing', aylar: ['2027-01', '2026-12'] });
    expect(result.current.hal).toBe('yukleniyor');
    expect(result.current.harcama?.aylar.map(a => a.ay)).toEqual(['2026-12']);
    expect(uc.istekler).toEqual([YOL('2026-12'), YOL('2027-01,2026-12')]);
  });

  it('geç dönen ESKİ yanıt yenisini ezmez', async () => {
    const { result, rerender } = kur();
    rerender({ etkin: true, rol: 'Purchasing', aylar: ['2026-11'] });
    await cevapla(1, basarili('2026-11', 22));
    await cevapla(0, basarili('2026-12', 11));
    expect(result.current.hal).toBe('hazir');
    expect(result.current.harcama?.aylar.map(a => a.ay)).toEqual(['2026-11']);
  });

  it.each([
    ['yanıt 500', { ok: false, json: async () => ({ success: false }) }],
    ['gövde JSON değil', { ok: true, json: async () => { throw new SyntaxError('html'); } }],
  ])('%s → hata; elde veri KALMAZ', async (_ad, v) => {
    const { result, rerender } = kur();
    await cevapla(0, basarili('2026-12', 10));
    rerender({ etkin: true, rol: 'Purchasing', aylar: ['2026-11'] });
    await cevapla(1, v);
    expect(result.current).toEqual({ hal: 'hata', harcama: null });
  });

  it('kapatılıp yeniden açılınca yeniden ister ve eski veriyi göstermez', async () => {
    const { result, rerender } = kur();
    await cevapla(0, basarili('2026-12', 10));
    rerender({ etkin: false, rol: 'Purchasing', aylar: ['2026-12'] });
    expect(result.current).toEqual({ hal: 'yok', harcama: null });
    rerender({ etkin: true, rol: 'Purchasing', aylar: ['2026-12'] });
    expect(result.current).toEqual({ hal: 'yukleniyor', harcama: null });
    expect(uc.istekler).toHaveLength(2);
  });
});
