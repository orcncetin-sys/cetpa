/**
 * useMuhasebeEsikleri.test.ts — onay limiti ve tahsilat hatırlatma günleri KALICI (O4-B3, 08.12.2026) ve OKUMA sunucu ucundan (D1).
 *
 * D1: `settings` belgesini yalnız Yönetici / Müdür okur; Muhasebe rolü kayıtlı eşiği göremiyordu ve yazınca hep «kaydedilemedi»
 * alıyordu. Şimdi: değer `GET /api/muhasebe/esikler` ucundan okunur (bütün roller tek yol; `settings` dinleyicisi YOK); okuma
 * başarısızsa görünür not; yazamayan rolde yazma isteği ATILMAZ.
 *   • değişen değer ayar belgesine `merge` ile yazılır (yazan rol: Yönetici, Müdür);
 *   • açılışta uçtan okunur; uç hata verirse varsayılanlar + `okunamadi`;
 *   • yazım reddedilirse bildirim görünür ve ekrandaki değer eski değere döner;
 *   • geçersiz değer yazılmaz ve ekranı bozmaz.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';

const db = vi.hoisted(() => ({
  yazilan: [] as Array<{ yol: string; veri: Record<string, unknown>; secenek: unknown }>,
  yazimHatasi: false,
  istekler: [] as string[],
  yanit: { ok: true, durum: 200, govde: { success: true, onayLimiti: 50000, hatirlatmaGunleri: [7, 14, 30], kayitli: false } as unknown },
  agHatasi: false,
}));
vi.mock('../firebase', () => ({ db: {} }));
vi.mock('../lib/dbClient', () => ({
  doc: (_d: unknown, koleksiyon: string, id: string) => ({ yol: `${koleksiyon}/${id}` }),
  serverTimestamp: () => ({ __op: 'serverTimestamp' }),
  setDoc: async (ref: { yol: string }, veri: Record<string, unknown>, secenek: unknown) => {
    if (db.yazimHatasi) throw new Error('403');
    db.yazilan.push({ yol: ref.yol, veri, secenek });
  },
}));
vi.mock('../services/authFetch', () => ({
  authFetch: async (yol: string) => {
    db.istekler.push(String(yol));
    if (db.agHatasi) throw new Error('ağ');
    return { ok: db.yanit.ok, status: db.yanit.durum, json: async () => db.yanit.govde };
  },
}));

import { useMuhasebeEsikleri, ONAY_LIMITI_VARSAYILAN, HATIRLATMA_GUNLERI_VARSAYILAN } from './useMuhasebeEsikleri';
import type { AppRole } from '../lib/rbac';

const bildir = vi.fn();
const ac = (rol: AppRole = 'Admin', enabled = true) => renderHook(() => useMuhasebeEsikleri(enabled, 'tr', bildir, rol));
const bekle = async () => { await act(async () => { await vi.advanceTimersByTimeAsync(800); }); };
const okumayiBekle = async () => { await act(async () => { await vi.advanceTimersByTimeAsync(0); }); };
const kayitli = (g: Record<string, unknown>) => { db.yanit = { ok: true, durum: 200, govde: { success: true, kayitli: true, ...g } }; };

beforeEach(() => {
  vi.useFakeTimers();
  db.yazilan = []; db.yazimHatasi = false; db.istekler = []; db.agHatasi = false; bildir.mockClear();
  db.yanit = { ok: true, durum: 200, govde: { success: true, onayLimiti: 50000, hatirlatmaGunleri: [7, 14, 30], kayitli: false } };
});
afterEach(() => { vi.useRealTimers(); });

describe('useMuhasebeEsikleri — kalıcı eşikler', () => {
  it('belge yok → bugünkü varsayılanlar (50.000; 7, 14, 30), not yok', async () => {
    const { result } = ac();
    await okumayiBekle();
    expect(result.current.onayLimiti).toBe(ONAY_LIMITI_VARSAYILAN);
    expect(result.current.hatirlatmaGunleri).toEqual(HATIRLATMA_GUNLERI_VARSAYILAN);
    expect(ONAY_LIMITI_VARSAYILAN).toBe(50000);
    expect(HATIRLATMA_GUNLERI_VARSAYILAN).toEqual([7, 14, 30]);
    expect(result.current.okunamadi).toBe(false);
  });

  it('değer değişir → settings/muhasebeEsikleri belgesine merge ile yazılır (Yönetici)', async () => {
    const { result } = ac('Admin');
    await okumayiBekle();
    act(() => result.current.onayLimitiAyarla(75000));
    expect(result.current.onayLimiti).toBe(75000);
    await bekle();
    expect(db.yazilan).toHaveLength(1);
    expect(db.yazilan[0].yol).toBe('settings/muhasebeEsikleri');
    expect(db.yazilan[0].veri).toMatchObject({ onayLimiti: 75000 });
    expect(db.yazilan[0].secenek).toEqual({ merge: true });

    act(() => result.current.hatirlatmaGunleriAyarla([5, 10, 20]));
    await bekle();
    expect(db.yazilan[1].veri).toMatchObject({ hatirlatmaGunleri: [5, 10, 20] });
    expect(result.current.hatirlatmaGunleri).toEqual([5, 10, 20]);
  });

  it('yeniden açılış: kayıtlı değer UÇTAN okunur (`GET /api/muhasebe/esikler`)', async () => {
    kayitli({ onayLimiti: 120000, hatirlatmaGunleri: [3, 6, 9] });
    const { result } = ac('Accounting');
    await okumayiBekle();
    expect(db.istekler).toEqual(['/api/muhasebe/esikler']);
    expect(result.current.onayLimiti).toBe(120000);
    expect(result.current.hatirlatmaGunleri).toEqual([3, 6, 9]);
  });

  it('uç yanıtındaki geçersiz değer (eksi, sayı değil, boş liste) yok sayılır: varsayılan kalır', async () => {
    kayitli({ onayLimiti: -5, hatirlatmaGunleri: [] });
    const { result } = ac();
    await okumayiBekle();
    expect(result.current.onayLimiti).toBe(50000);
    expect(result.current.hatirlatmaGunleri).toEqual([7, 14, 30]);
  });

  it('yazım reddedilir → bildirim görünür ve ekrandaki değer eski değere döner', async () => {
    kayitli({ onayLimiti: 60000 });
    const { result } = ac('Admin');
    await okumayiBekle();
    db.yazimHatasi = true;
    act(() => result.current.onayLimitiAyarla(90000));
    expect(result.current.onayLimiti).toBe(90000);   // iyimser
    await bekle();
    expect(result.current.onayLimiti).toBe(60000);   // geri döndü
    expect(bildir).toHaveBeenCalledWith('Eşik kaydedilemedi.', 'error');
  });

  it('geçersiz değer yazılmaz ve ekranı değiştirmez', async () => {
    const { result } = ac();
    await okumayiBekle();
    act(() => result.current.onayLimitiAyarla(-1));
    act(() => result.current.onayLimitiAyarla(Number.NaN));
    act(() => result.current.hatirlatmaGunleriAyarla([]));
    act(() => result.current.hatirlatmaGunleriAyarla([7, Number.NaN, 30]));
    await bekle();
    expect(db.yazilan).toHaveLength(0);
    expect(result.current.onayLimiti).toBe(50000);
    expect(result.current.hatirlatmaGunleri).toEqual([7, 14, 30]);
  });

  it('oturum hazır değilken (enabled=false) uç çağrılmaz', async () => {
    ac('Admin', false);
    await okumayiBekle();
    expect(db.istekler).toEqual([]);
  });
});

describe('useMuhasebeEsikleri — D1: okuma uçtan, yazma yetkisi rbac\'tan', () => {
  it('Muhasebe rolü: kayıtlı değeri okur, yazamaz (yazabilir=false); yazma isteği ATILMAZ ve ekran değişmez', async () => {
    kayitli({ onayLimiti: 100000, hatirlatmaGunleri: [4, 8, 16] });
    const { result } = ac('Accounting');
    await okumayiBekle();
    expect(result.current.onayLimiti).toBe(100000);
    expect(result.current.yazabilir).toBe(false);
    act(() => result.current.onayLimitiAyarla(1));
    act(() => result.current.hatirlatmaGunleriAyarla([1, 2, 3]));
    await bekle();
    expect(db.yazilan).toHaveLength(0);
    expect(result.current.onayLimiti).toBe(100000);
    expect(result.current.hatirlatmaGunleri).toEqual([4, 8, 16]);
    expect(bildir).not.toHaveBeenCalled();
  });

  it('Yönetici ve Müdür yazabilir; yetki rolden değil rbac işlevinden gelir', () => {
    expect(ac('Admin').result.current.yazabilir).toBe(true);
    expect(ac('Manager').result.current.yazabilir).toBe(true);
    expect(ac('Sales').result.current.yazabilir).toBe(false);
  });

  it('okuma hatası (403 / ağ) → varsayılanlar VE okunamadi=true (sessiz varsayılan yok)', async () => {
    db.yanit = { ok: false, durum: 403, govde: { error: 'yetki' } };
    const a = ac('Accounting');
    await okumayiBekle();
    expect(a.result.current.okunamadi).toBe(true);
    expect(a.result.current.onayLimiti).toBe(50000);
    db.agHatasi = true;
    const b = ac('Accounting');
    await okumayiBekle();
    expect(b.result.current.okunamadi).toBe(true);
  });

  it('okuma başarılı → okunamadi=false', async () => {
    kayitli({ onayLimiti: 1000 });
    const { result } = ac('Accounting');
    await okumayiBekle();
    expect(result.current.okunamadi).toBe(false);
  });

  it('uç gövdesi bozuksa (geçerli JSON değil / beklenmeyen biçim) okunamadi=true', async () => {
    db.yanit = { ok: true, durum: 200, govde: 'html' };
    const { result } = ac('Admin');
    await okumayiBekle();
    expect(result.current.okunamadi).toBe(true);
  });

  it('kapıdan geçmeyen rolde (Satış) uç HİÇ çağrılmaz, not da çıkmaz', async () => {
    const { result } = ac('Sales');
    await okumayiBekle();
    expect(db.istekler).toEqual([]);
    expect(result.current.okunamadi).toBe(false);
  });
});

describe('useMuhasebeEsikleri — onay limitini yalnız Yönetici değiştirir', () => {
  it('limitYazabilir yalnız Yönetici için true; Müdür hatırlatma günlerini yine yazabilir', () => {
    expect(ac('Admin').result.current.limitYazabilir).toBe(true);
    expect(ac('Manager').result.current.limitYazabilir).toBe(false);
    expect(ac('Accounting').result.current.limitYazabilir).toBe(false);
    expect(ac('Sales').result.current.limitYazabilir).toBe(false);
    expect(ac('Manager').result.current.yazabilir).toBe(true);
  });

  it('Müdür: limit ayarlayıcısı istek GÖNDERMEZ ve ekran değişmez; hatırlatma günleri yazılır', async () => {
    kayitli({ onayLimiti: 100000, hatirlatmaGunleri: [4, 8, 16] });
    const { result } = ac('Manager');
    await okumayiBekle();
    act(() => result.current.onayLimitiAyarla(1));
    act(() => result.current.hatirlatmaGunleriAyarla([5, 9, 17]));
    await bekle();
    expect(db.yazilan).toHaveLength(1);
    expect(db.yazilan[0].veri).toMatchObject({ hatirlatmaGunleri: [5, 9, 17] });
    expect(db.yazilan[0].veri.onayLimiti).toBeUndefined();
    expect(result.current.onayLimiti).toBe(100000);
    expect(result.current.hatirlatmaGunleri).toEqual([5, 9, 17]);
  });

  it('Yönetici: ikisi de yazılır', async () => {
    const { result } = ac('Admin');
    await okumayiBekle();
    act(() => result.current.onayLimitiAyarla(70000));
    act(() => result.current.hatirlatmaGunleriAyarla([2, 4, 8]));
    await bekle();
    expect(db.yazilan).toHaveLength(2);
  });
});
