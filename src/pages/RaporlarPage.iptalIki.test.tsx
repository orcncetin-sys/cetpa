/**
 * RaporlarPage.iptalIki.test.tsx — Raporlar sayfasının iki listesi ekranda ve dışa aktarımda (şartname «iptal raporlar» IR1–IR4).
 * GERÇEK `RaporlarPage` → GERÇEK `ReportsDashboard` çizilir. recharts taklididir (jsdom çizgi basmaz): alan grafiğinin `data`sı DOM'a
 * yazılır. CSV üreticileri taklittir, aldıkları liste / satırlar yakalanır; yönetim PDF'i gerçek jsPDF'tir. Veri uydurmadır.
 */
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, fireEvent, act, cleanup, waitFor, within } from '@testing-library/react';
import { translations } from '../translations';
import { kayit, raporPdfKaydiKur, ornekLogoTaklidi } from '../test/raporPdfKaydi';
import type { Order } from '../types';

vi.mock('../firebase', () => ({
  db: {}, storage: {},
  auth: { currentUser: { uid: 'u-1', getIdToken: async () => 'belirtec' }, onAuthStateChanged: () => () => {} },
}));
vi.mock('../lib/dbClient', async (asil) => ({ ...(await asil<typeof import('../lib/dbClient')>()), onSnapshot: () => () => {} }));
vi.mock('../hooks/useMikroFaturalar', async (asil) => {
  const a = await asil<typeof import('../hooks/useMikroFaturalar')>();
  return { ...a, useMikroFaturalar: () => [], useCariAdMap: () => new Map<string, string>() };
});
vi.mock('../utils/export', () => ({
  exportOrdersCSV: vi.fn(), exportLeadsCSV: vi.fn(), exportInventoryCSV: vi.fn(), exportMonthlySummaryCSV: vi.fn(),
}));
vi.mock('../components/DemandForecastPanel', () => ({ default: () => null }));
vi.mock('recharts', () => {
  const Bos = ({ children }: { children?: unknown }) => <div>{children as never}</div>;
  const AreaChart = ({ data, children }: { data?: unknown; children?: unknown }) => (
    <div data-alan-verisi={JSON.stringify(data)}>{children as never}</div>
  );
  return {
    AreaChart, Area: Bos, LineChart: Bos, Line: Bos, BarChart: Bos, Bar: Bos, PieChart: Bos, Pie: Bos, Cell: Bos, ComposedChart: Bos,
    RadarChart: Bos, Radar: Bos, PolarGrid: Bos, PolarAngleAxis: Bos, PolarRadiusAxis: Bos, ScatterChart: Bos, Scatter: Bos,
    XAxis: Bos, YAxis: Bos, ZAxis: Bos, CartesianGrid: Bos, Tooltip: Bos, Legend: Bos, ResponsiveContainer: Bos, ReferenceLine: Bos,
  };
});

import RaporlarPage from './RaporlarPage';
import { exportOrdersCSV, exportMonthlySummaryCSV } from '../utils/export';

raporPdfKaydiKur();
beforeEach(() => { vi.clearAllMocks(); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const BUGUN = new Date().toISOString();
const sip = (id: string, ad: string, totalPrice: number, status: Order['status'], createdAt: string = BUGUN): Order =>
  ({ id, customerName: ad, totalPrice, status, createdAt, lineItems: [] }) as unknown as Order;
const GECERLI = [sip('a', 'Örnek Yapı', 1000, 'Delivered'), sip('b', 'Deneme İnşaat', 3000, 'Pending')];
const LISTE = [...GECERLI, sip('c', 'Sınama Ticaret', 5000, 'Cancelled')];

async function ac(orders: Order[], sec: { sekme?: 'genel' | 'ik'; dil?: 'tr' | 'en' } = {}) {
  const bos = () => {};
  const dil = sec.dil ?? 'tr';
  render(
    <RaporlarPage
      canAccess={() => true} hasFullAccess={() => true} currentLanguage={dil} currentT={translations[dil] as unknown as Record<string, string>}
      orders={orders} leads={[]} inventory={[]} exchangeRates={null} userRole="Admin" employees={[]}
      appQuotations={[]} inventoryMovements={[]} recurringOrders={[]} appReportsTab={sec.sekme ?? 'genel'} setAppReportsTab={bos}
      onNavigate={bos} onMusteriAc={bos} p570Targets={{ revenue: null, orders: null, avgOrderVal: null, leadConv: null }}
      setP570Targets={bos} fmtKpi={v => String(v)}
    />,
  );
  await act(async () => { for (let i = 0; i < 4; i++) await Promise.resolve(); });
  if ((sec.sekme ?? 'genel') === 'genel') await screen.findByText(translations[dil].sales_trend, {}, { timeout: 15_000 });
}
/** Başlığı verilen kart. */
const kart = (baslik: string | RegExp) => screen.getByText(baslik).closest('.apple-card') as HTMLElement;
/** Genel Özet KPI kartının değeri (etiket `p`sinin hemen altındaki). */
const kpi = (etiket: string) => screen.getByText(etiket, { selector: 'p' }).nextElementSibling!.textContent;
const trend = () => JSON.parse(kart(translations.tr.sales_trend).querySelector('[data-alan-verisi]')!.getAttribute('data-alan-verisi')!) as Array<{ value: number }>;
const disaAktar = (ad: string | RegExp) => fireEvent.click(within(screen.getByText('Dışa Aktar:').parentElement!).getByRole('button', { name: ad }));

describe('Genel Bakış (GERÇEK ReportsDashboard) — iptal sipariş satış sayılarına girmez', () => {
  it.each([['iptalsiz', GECERLI], ['üstüne iptal eklenmiş', LISTE]])('%s: sipariş sayısı 2, ortalama 2.000, satış trendi 4.000', async (_ad, liste) => {
    await ac(liste);
    expect(kpi(translations.tr.kpi_orders)).toBe('2');
    expect(kpi(translations.tr.kpi_avg_order)).toContain('2.000');
    expect(trend().map(g => g.value)).toEqual([4000]);
  });

  it('yalnız iptal siparişi olan kiracı: çökmez; sipariş 0, ciro 0, ortalama «—»', async () => {
    await ac([sip('c', 'Sınama Ticaret', 5000, 'Cancelled')]);
    expect(kpi(translations.tr.kpi_orders)).toBe('0');
    expect(kpi(translations.tr.kpi_revenue)).toMatch(/₺0(?![.,]?[1-9])/);
    expect(kpi(translations.tr.kpi_avg_order)).toContain('—');
    expect(trend()).toEqual([]);
    expect(screen.queryByText(/Satış Tahmini/)).toBeNull();
  });
});

describe('KPI Hedef Takibi ve İş Zekası Trend', () => {
  it.each([
    ['tr', '1 sipariş iptal edildi — Sipariş Adedi ve Aylık Ciro iptaller HARİÇ.', '🎯 KPI Hedef Takibi (Bu Ay)'],
    ['en', '1 order(s) were cancelled — Order Count and Monthly Revenue exclude cancellations.', '🎯 KPI Target Tracking (This Month)'],
  ] as const)('%s: not iptali sayar, trend cümlesi yok', async (dil, not, baslik) => {
    await ac(LISTE, { dil });
    expect(within(kart(baslik)).getByText(not)).toBeTruthy();
    expect(kart(baslik).textContent).not.toMatch(/trend/i);
  });

  it('«Sipariş» serisi iptalsizdir: dönem toplamı 2', async () => {
    await ac(LISTE);
    const k = kart('📈 İş Zekası Trend Analizi');
    fireEvent.click(within(k).getByRole('button', { name: 'Sipariş' }));
    expect(within(k).getByText('Dönem Toplamı').nextElementSibling!.textContent).toBe('2');
  });
});

describe('Dışa aktarım — iptali bilerek okuyanlar ham listeden', () => {
  it('sipariş CSV\'si iptali de alır', async () => {
    await ac(LISTE, { sekme: 'ik' });
    disaAktar('Siparişler');
    expect(vi.mocked(exportOrdersCSV).mock.calls[0]![0].map(o => (o as Order).id)).toEqual(['a', 'b', 'c']);
  });

  it('aylık özet CSV: iptal ayrı sütunda; «Yeni Müşteri» ilk GEÇERLİ siparişin ayına yazılır', async () => {
    await ac([
      sip('i1', 'Örnek Yapı', 700, 'Cancelled', '2026-01-10T12:00:00.000Z'),
      sip('g1', 'Örnek Yapı', 1000, 'Delivered', '2026-03-10T12:00:00.000Z'),
      sip('i2', 'Yalnız İptal', 900, 'Cancelled', '2026-02-10T12:00:00.000Z'),
    ], { sekme: 'ik' });
    disaAktar('Aylık Özet');
    const satirlar = vi.mocked(exportMonthlySummaryCSV).mock.calls[0]![0] as unknown as Array<Record<string, unknown>>;
    expect(satirlar.map(s => [s.month, s.orderCount, s.cancelledCount, s.revenue, s.newLeads])).toEqual([
      ['2026-01', 0, 1, 0, 0],
      ['2026-02', 0, 1, 0, 0],
      ['2026-03', 1, 0, 1000, 1],
    ]);
  });

  it('yönetim PDF\'inin durum tablosu: iptal satırının adedi ve payı', async () => {
    await ac(LISTE, { sekme: 'ik' });
    ornekLogoTaklidi();
    disaAktar(/PDF Rapor/);
    await waitFor(() => expect(kayit.ad).not.toBe(''), { timeout: 15_000 });
    const sira = kayit.yazilar.map(y => y.metin);
    const satir = (durum: string) => sira.slice(sira.indexOf(durum) + 1, sira.indexOf(durum) + 3);
    expect(satir('İptal Edildi')).toEqual(['1', '%33']);
    expect(satir('Teslim Edildi')).toEqual(['1', '%33']);
  });
});
