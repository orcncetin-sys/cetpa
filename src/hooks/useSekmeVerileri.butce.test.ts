/**
 * useSekmeVerileri.butce.test.ts: bütçe dinleyicisi (şartname BE5 `p612Yuklendi`, BE6 `butceOkuyabilir`). Veri uydurmadır.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { renderHook, act } from '@testing-library/react';
import { useSekmeVerileri, type SekmeVeriGirdi } from './useSekmeVerileri';

const d = vi.hoisted(() => ({ abonelikler: [] as Array<{ coll: string; next: (s: unknown) => void; birakildi: boolean }> }));
vi.mock('../lib/dbClient', () => ({
  collection: (_db: unknown, coll: string) => ({ coll }),
  query: (hedef: unknown) => hedef,
  orderBy: () => null,
  limit: () => null,
  onSnapshot: (hedef: { coll: string }, next: (s: unknown) => void) => {
    const a = { coll: hedef.coll, next, birakildi: false };
    d.abonelikler.push(a);
    return () => { a.birakildi = true; };
  },
}));

const girdi = (ek: Partial<SekmeVeriGirdi> = {}): SekmeVeriGirdi => ({
  user: { uid: 'u1' }, activeTab: 'satin-alma', muhasebeTab: '', lojistikTab: '', purchasingSubTab: 'satin-butce',
  p625BudgetYear: 2026, butceOkuyabilir: true, ...ek,
});
const kur = (ek: Partial<SekmeVeriGirdi> = {}) => renderHook((g: SekmeVeriGirdi) => useSekmeVerileri(g), { initialProps: girdi(ek) });
const butceAbonelikleri = () => d.abonelikler.filter(a => a.coll === 'purchaseBudgets');
const ver = (docs: Array<{ id: string; category: string }>) =>
  act(() => { butceAbonelikleri().at(-1)?.next({ docs: docs.map(x => ({ id: x.id, data: () => ({ category: x.category }) })) }); });

beforeEach(() => { d.abonelikler = []; });

describe('useSekmeVerileri · satın alma bütçesi', () => {
  it('ilk görüntüye kadar yüklenmedi; boş görüntü de «yüklendi»dir', () => {
    const { result } = kur();
    expect(result.current.p612Yuklendi).toBe(false);
    ver([]);
    expect(result.current.p612Yuklendi).toBe(true);
    expect(result.current.p612Budgets).toEqual([]);
  });

  it.each<[string, Partial<SekmeVeriGirdi>]>([
    ['başka alt sekme', { purchasingSubTab: 'pos' }], ['başka sekme', { activeTab: 'dashboard' }],
  ])('%s: sekmeden çıkınca sıfırlanır; dönüşte ilk görüntüye kadar false', (_ad, baska) => {
    const { result, rerender } = kur();
    ver([{ id: 'b1', category: 'Deneme A' }]);
    rerender(girdi(baska));
    expect(result.current.p612Yuklendi).toBe(false);
    expect(butceAbonelikleri()[0].birakildi).toBe(true);
    rerender(girdi());
    expect(result.current.p612Yuklendi).toBe(false);
    ver([]);
    expect(result.current.p612Yuklendi).toBe(true);
  });

  it.each([[false], [undefined]])('okuma yetkisi %s: dinleyici KURULMAZ', yetki => {
    const { result } = kur({ butceOkuyabilir: yetki });
    expect(butceAbonelikleri()).toEqual([]);
    expect(result.current.p612Yuklendi).toBe(false);
  });

  it('yetki sonradan gelirse dinleyici kurulur; kalkarsa bırakılır', () => {
    const { result, rerender } = kur({ butceOkuyabilir: false });
    rerender(girdi());
    ver([]);
    expect(result.current.p612Yuklendi).toBe(true);
    rerender(girdi({ butceOkuyabilir: false }));
    expect(butceAbonelikleri()[0].birakildi).toBe(true);
    expect(result.current.p612Yuklendi).toBe(false);
  });

  // «Yazıldı ama bağlanmadı» çiti: yetki verilmezse dinleyici sessizce hiç kurulmaz.
  it('App kancaya yetkiyi rbac’tan verir ve p612Yuklendi sayfaya gider', () => {
    const app = readFileSync('src/App.tsx', 'utf8');
    expect(app).toMatch(/butceOkuyabilir: isAllowed\([^)]*'purchaseBudgets', 'read'\)/);
    expect(app).toContain('p612Yuklendi={p612Yuklendi}');
  });
});
