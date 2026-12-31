/**
 * RaporlarPage.alisIadesi.test.tsx — Raporlar listesine alış iadesi faturası sentetik satış satırı olarak GİRMEZ (şartname alış
 * iadesi AI3 #6). Kalıp `RaporlarPage.mfKaynaksiz.test.tsx`: `ReportsDashboard` boş çizilir, listeyi yakalar. Veri uydurmadır.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, act, cleanup } from '@testing-library/react';
import type { Order } from '../types';
import type { MikroFatura } from '../hooks/useMikroFaturalar';

const yakalanan: { orders: Order[] | null } = { orders: null };
let faturalar: MikroFatura[] = [];

vi.mock('../firebase', () => ({
  db: {}, storage: {},
  auth: { currentUser: { uid: 'u-1', getIdToken: async () => 'belirtec' }, onAuthStateChanged: () => () => {} },
}));
vi.mock('../hooks/useMikroFaturalar', async (asil) => {
  const a = await asil<typeof import('../hooks/useMikroFaturalar')>();
  return { ...a, useMikroFaturalar: () => faturalar, useCariAdMap: () => new Map<string, string>() };
});
vi.mock('../components/ReportsDashboard', () => ({
  default: (p: { orders: Order[] }) => { yakalanan.orders = p.orders; return null; },
}));
vi.mock('../components/DemandForecastPanel', () => ({ default: () => null }));
vi.mock('../components/AnalyticsPanel', () => ({ default: () => null }));

import RaporlarPage from './RaporlarPage';
import { mapMikroFatura } from '../hooks/useMikroFaturalar';

const YIL = String(new Date().getFullYear());
const satir = (sira: number, ek: Record<string, unknown> = {}) =>
  mapMikroFatura(`f${sira}`, { cha_tip: '0', cha_evrakno_seri: '', cha_evrakno_sira: sira, cha_tarihi: `${YIL}-03-10`, cha_meblag: 1200, ...ek });

afterEach(() => { cleanup(); faturalar = []; });

describe('RaporlarPage — alış iadesi', () => {
  it('iade faturası sentetik satır üretmez; olağan satış üretir', async () => {
    faturalar = [satir(1), satir(2, { cha_normal_Iade: '1' })];
    const bos = () => {};
    const ciz = () => render(
      <RaporlarPage
        canAccess={() => true} hasFullAccess={() => true} currentLanguage="tr" currentT={{}}
        orders={[]} leads={[]} inventory={[]} exchangeRates={null} userRole="Admin" employees={[]}
        appQuotations={[]} inventoryMovements={[]} recurringOrders={[]} appReportsTab="ik" setAppReportsTab={bos}
        onNavigate={bos} onMusteriAc={bos} p570Targets={{ revenue: null, orders: null, avgOrderVal: null, leadConv: null }}
        setP570Targets={bos} fmtKpi={v => String(v)}
      />,
    );
    ciz();
    await act(async () => { for (let i = 0; i < 4; i++) await Promise.resolve(); });
    expect(yakalanan.orders?.map(o => o.id)).toEqual(['mikro-f1']);
    // İade tek başına: liste gerçekten boş.
    cleanup();
    faturalar = [satir(2, { cha_normal_Iade: '1' })];
    yakalanan.orders = null;
    ciz();
    await act(async () => { for (let i = 0; i < 4; i++) await Promise.resolve(); });
    expect(yakalanan.orders).toEqual([]);
  });
});
