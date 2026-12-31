/**
 * RaporlarPage.iptal.test.tsx — Raporlar rapor listesi: alış iadesi siparişi girmez; elle iptal edilmiş ama Mikro faturası geçerli
 * satış TEK kayıttır (şartname «iptal sipariş» IC3). Her birleşimde listedeki kayıtlar sayılır. İki liste (şartname «iptal raporlar» IR1):
 * `orders` iptalsiz, `tumSiparisler` iptaller dâhil; `ReportsDashboard` ve `AnalyticsPanel` aynı ikisini alır. Kalıp
 * `RaporlarPage.mfKaynaksiz.test.tsx`. Veri uydurmadır.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, act, cleanup, waitFor } from '@testing-library/react';
import type { Order } from '../types';
import type { MikroFatura } from '../hooks/useMikroFaturalar';
import { MF_KAYNAGI } from '../lib/mfKaynagi';
import { ALIS_IADESI_NEDENI } from '../lib/alisIadesi';

type Listeler = { orders: Order[]; tumSiparisler: Order[] };
const yakalanan: { rapor: Listeler | null; analitik: Listeler | null } = { rapor: null, analitik: null };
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
  default: (p: Listeler) => { yakalanan.rapor = p; return null; },
}));
vi.mock('../components/DemandForecastPanel', () => ({ default: () => null }));
vi.mock('../components/AnalyticsPanel', () => ({ default: (p: Listeler) => { yakalanan.analitik = p; return null; } }));

import RaporlarPage from './RaporlarPage';
import { mapMikroFatura } from '../hooks/useMikroFaturalar';

const YIL = new Date().getFullYear();
const satir = (sira: number, yil = YIL) =>
  mapMikroFatura(`f${sira}`, { cha_tip: '0', cha_evrakno_seri: '', cha_evrakno_sira: sira, cha_tarihi: `${yil}-03-10`, cha_meblag: 1200 });
const siparis = (id: string, ek: Record<string, unknown> = {}) => ({
  id, status: 'Delivered', totalPrice: 1200, createdAt: `${YIL}-03-10T12:00:00.000Z`, customerName: 'Örnek', lineItems: [], ...ek,
}) as unknown as Order;
const mf = (sira: number, ek: Record<string, unknown> = {}) =>
  siparis(`mf-${sira}`, { source: MF_KAYNAGI, mikroEvrak: { seri: '', sira: String(sira) }, ...ek });
const IPTAL = { status: 'Cancelled' };
const ISARETLI = { mfKaynaksiz: true, mfKaynaksizGoruldu: `${YIL}-03-11T00:00:00.000Z` };

async function ac(orders: Order[], mikro: MikroFatura[] = []) {
  faturalar = mikro;
  yakalanan.rapor = null;
  yakalanan.analitik = null;
  const bos = () => {};
  render(
    <RaporlarPage
      canAccess={() => true} hasFullAccess={() => true} currentLanguage="tr" currentT={{}}
      orders={orders} leads={[]} inventory={[]} exchangeRates={null} userRole="Admin" employees={[]}
      appQuotations={[]} inventoryMovements={[]} recurringOrders={[]} appReportsTab="analitik" setAppReportsTab={bos}
      onNavigate={bos} onMusteriAc={bos} p570Targets={{ revenue: null, orders: null, avgOrderVal: null, leadConv: null }}
      setP570Targets={bos} fmtKpi={v => String(v)}
    />,
  );
  await act(async () => { for (let i = 0; i < 4; i++) await Promise.resolve(); });
  await waitFor(() => expect(yakalanan.analitik).not.toBeNull());
  const kimlikler = (l: Listeler | null) => ({ orders: l?.orders.map(o => o.id), tumSiparisler: l?.tumSiparisler.map(o => o.id) });
  return { rapor: kimlikler(yakalanan.rapor), analitik: kimlikler(yakalanan.analitik) };
}
const not = () => document.querySelector('[data-mf-kaynaksiz-notu="raporlar"]')?.textContent ?? null;

afterEach(() => { cleanup(); faturalar = []; });

describe('RaporlarPage — iptal sipariş kapısı (IC3)', () => {
  // [ad, siparişler, Mikro satırları, beklenen `orders`, beklenen `tumSiparisler`]
  const durumlar: Array<[string, Order[], MikroFatura[], string[], string[]]> = [
    ['iptal Cetpa siparişi listede kalır (iptal panelleri)', [siparis('s1', IPTAL)], [], [], ['s1']],
    ['alış iadesi siparişi girmez', [mf(1, { ...IPTAL, iptalNedeni: ALIS_IADESI_NEDENI })], [], [], []],
    ['işaretli kaynaksız ∧ iptal MF girmez', [mf(2, { ...IPTAL, ...ISARETLI })], [], [], []],
    ['elle iptal MF, ikizi yok: kalır', [mf(3, IPTAL)], [], [], ['mf-3']],
    ['elle iptal MF + geçerli fatura: TEK kayıt (Mikro satırı)', [mf(4, IPTAL)], [satir(4)], ['mikro-f4'], ['mikro-f4']],
    ['olağan MF + faturası: TEK kayıt (sipariş)', [mf(5)], [satir(5)], ['mf-5'], ['mf-5']],
    ['geçen yıl tarihli iptal MF: yalnız iptal sipariş', [mf(6, { ...IPTAL, createdAt: `${YIL - 1}-03-10T12:00:00.000Z` })], [satir(6, YIL - 1)], [], ['mf-6']],
    ['iptal Cetpa siparişinin mikroEvrakNo\'su faturayı gizlemez', [siparis('s7', { ...IPTAL, mikroEvrakNo: '7' })], [satir(7)], ['mikro-f7'], ['s7', 'mikro-f7']],
    ['olağan Cetpa siparişi + mikroEvrakNo: TEK kayıt', [siparis('s8', { mikroEvrakNo: '8' })], [satir(8)], ['s8'], ['s8']],
  ];
  it.each(durumlar)('%s', async (_ad, orders, mikro, iptalsiz, tumu) => {
    const beklenen = { orders: iptalsiz, tumSiparisler: tumu };
    expect(await ac(orders, mikro)).toEqual({ rapor: beklenen, analitik: beklenen });
  });
  it('kaynaksız notu iptal siparişi saymaz', async () => {
    await ac([mf(2, { ...IPTAL, ...ISARETLI })]);
    expect(not()).toBeNull();
    cleanup();
    await ac([mf(2, ISARETLI), mf(9, { ...IPTAL, ...ISARETLI })]);
    expect(not()).toContain('1 kayıt');
  });
});
