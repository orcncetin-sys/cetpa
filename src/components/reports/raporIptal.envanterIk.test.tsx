/**
 * raporIptal.envanterIk.test.tsx — Raporlar > Envanter ve İK'da iptal sipariş satışa girmez (şartname «iptal raporlar» IR3).
 *
 * Gerçek hook + gerçek sekme bileşeni; iki liste TEK yardımcıdan kurulur. Aynı satış verisi iptalsiz ve üstüne iptal eklenmiş hâliyle
 * çizilir; beklenen sayılar elle hesaplanmıştır. «Bugün» 20.12.2026 öğlen. Veri uydurmadır.
 */
import { describe, it, expect, vi, beforeAll, afterAll, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import EnvanterRapor from './EnvanterRapor';
import IKRapor from './IKRapor';
import { useReportsData, type ReportsProps } from './useReportsData';
import { raporSiparisleri } from '../../test/raporSozlesmesi.testDuzenegi';
import { kisaTutar } from '../../utils/currency';
import type { Order } from '../../types';

vi.mock('recharts', () => {
  const Bos = ({ children }: { children?: unknown }) => <div>{children as never}</div>;
  return {
    AreaChart: Bos, Area: Bos, LineChart: Bos, Line: Bos, BarChart: Bos, Bar: Bos, PieChart: Bos, Pie: Bos, Cell: Bos, ComposedChart: Bos,
    RadarChart: Bos, Radar: Bos, PolarGrid: Bos, PolarAngleAxis: Bos, PolarRadiusAxis: Bos, ScatterChart: Bos, Scatter: Bos,
    XAxis: Bos, YAxis: Bos, ZAxis: Bos, CartesianGrid: Bos, Tooltip: Bos, Legend: Bos, ResponsiveContainer: Bos, ReferenceLine: Bos,
  };
});

beforeAll(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date(2026, 11, 20, 12)); });
afterAll(() => { vi.useRealTimers(); });
afterEach(() => { cleanup(); });

const tam = (v: number) => kisaTutar(v, { fmt: 'full', ondalik: 0, birim: 'TRY', rates: null });
const kisa = (v: number) => kisaTutar(v, { fmt: 'K', ondalik: 1, birim: 'TRY', rates: null });

let sira = 0;
/** Tek kalemli sipariş: `urun` 1 = Boya (100 ₺, maliyet 60), 2 = Çimento (200 ₺, maliyet 150). */
const siparis = (status: string, ay: number, urun: 1 | 2, adet: number): Order => {
  sira += 1;
  const fiyat = urun === 1 ? 100 : 200;
  return {
    id: `s-${sira}`, customerName: 'Örnek Yapı', status, totalPrice: fiyat * adet, customerType: 'B2B', createdAt: new Date(2026, ay - 1, 10, 12),
    lineItems: [{ productId: `u${urun}`, sku: `ORN-${urun}`, name: `Örnek Ürün ${urun}`, quantity: adet, price: fiyat, costPrice: urun === 1 ? 60 : 150 }],
  } as unknown as Order;
};
const satis = (): Order[] => [
  siparis('Delivered', 10, 1, 2), siparis('Delivered', 10, 2, 1), siparis('Delivered', 11, 1, 3),
  siparis('Delivered', 11, 2, 2), siparis('Delivered', 12, 1, 1), siparis('Delivered', 12, 2, 3),
];
const iptaller = (): Order[] => [10, 11, 12].map(ay => siparis('Cancelled', ay, 1, 100));
const ikisi = [{ ad: 'iptalsiz veri', liste: satis }, { ad: 'üstüne 3 iptal', liste: () => [...satis(), ...iptaller()] }];

const envanter = [1, 2, 3, 4, 5].map(n => ({
  id: `u${n}`, sku: `ORN-${n}`, name: `Örnek Ürün ${n}`, category: n === 1 ? 'Boya' : 'Çimento', costPrice: 60, price: 100,
  prices: { Retail: 100 }, stockLevel: 10, lowStockThreshold: 1,
})) as never;
const calisanlar = [1, 2].map(n => ({ id: `c${n}`, name: `Çalışan ${n}`, department: 'Satış', salary: 100, status: 'Aktif' })) as never;

function ciz(sekme: 'envanter' | 'ik', liste: Order[]) {
  const Bilesen = sekme === 'envanter' ? EnvanterRapor : IKRapor;
  function Sarmal(props: ReportsProps) {
    return <Bilesen {...useReportsData(props)} />;
  }
  return render(<Sarmal {...raporSiparisleri(liste)} inventory={envanter} exchangeRates={null} currentT={{}} currentLanguage="tr"
    employees={calisanlar} externalTab={sekme} />);
}
const metin = (baslik: string): string => {
  const k = screen.getByRole('heading', { name: baslik }).closest('.apple-card');
  if (!k) throw new Error(`kart bulunamadı: ${baslik}`);
  return k.textContent ?? '';
};

describe('Envanter · iptal sipariş ürün ve kategori satışına girmez (IR3)', () => {
  it.each(ikisi)('$ad: ürün cirosu, kategori cirosu ve satılan malın maliyeti eğilimi', ({ liste }) => {
    ciz('envanter', liste());
    const sku = metin('SKU Başına Ciro');
    expect(sku).toContain(`ORN-26 sold${tam(1200)}`);
    expect(sku).toContain(`ORN-16 sold${tam(600)}`);
    // 1.200 + 600 = 1.800 → Çimento %67, Boya %33.
    expect(metin('Siparişlerden Kategori Cirosu')).toBe(`Siparişlerden Kategori CirosuÇimento${kisa(1200)}67%Boya${kisa(600)}33%`);
    // 120 + 150 + 180 + 300 + 60 + 450 = 1.260.
    expect(metin('Aylık Satılan Malın Maliyeti Eğilimi')).toContain(`3-month total: ${tam(1260)}`);
  });
});

describe('İK · bordro / ciro oranı iptalsiz cirodan (IR3)', () => {
  it.each(ikisi)('$ad: aylık oran, eğilim ve yıllıklandırılmış oran aynı', ({ liste }) => {
    // Eğilim paneli ≥ 10 sipariş ister: satışlar iki kez.
    ciz('ik', [...satis(), ...liste()]);
    // Aylık ciro 800 / 1.400 / 1.400, maaş 200 → %25 / %14 / %14, ortalama %17,9.
    const oran = metin('Bordro/Ciro Oranı');
    expect(oran).toContain('Avg: 17.9%');
    expect(oran).toContain('25%1014%1114%12');
    const egilim = metin('Bordro/Ciro Oranı Eğilimi');
    expect(egilim).toContain(`10/2625%${tam(800)}`);
    expect(egilim).toContain(`12/2614%${tam(1400)}`);
    // Son 90 gün 3.600 → yıllık 14.600; yıllık maaş 2.400 → %16,4.
    expect(metin('Çalışan Verimlilik Oranları')).toContain('16.4%Payroll/Revenue Ratio');
  });
});
