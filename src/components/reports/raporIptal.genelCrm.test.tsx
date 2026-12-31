/**
 * raporIptal.genelCrm.test.tsx — Raporlar > Genel ve CRM'de iptal sipariş (şartname «iptal raporlar» IR2 / IR3).
 *
 * İptali sayan paneller ham listeyi (`tumSiparisler`), satış panelleri iptalsiz listeyi (`orders`) okur. Gerçek hook + gerçek sekme
 * bileşeni; iki liste TEK yardımcıdan kurulur. Beklenen sayılar elle hesaplanmıştır. «Bugün» 20.12.2026 öğlen. Veri uydurmadır.
 */
import { describe, it, expect, vi, beforeAll, afterAll, afterEach } from 'vitest';
import { render, screen, cleanup, within } from '@testing-library/react';
import GenelRapor from './GenelRapor';
import CrmRapor from './CrmRapor';
import LojistikRapor from './LojistikRapor';
import { useReportsData, type ReportsProps, type ReportsCtx } from './useReportsData';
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

const para = (v: number, ondalik = 1) => kisaTutar(v, { fmt: 'K', ondalik, birim: 'TRY', rates: null });
const gun = (ay: number, g: number): Date => new Date(2026, ay - 1, g, 12);
let sira = 0;
const siparis = (customerName: string, status: string, createdAt: Date, tutar: number, ek: Record<string, unknown> = {}): Order => {
  sira += 1;
  return {
    id: `s-${sira}`, customerName, status, totalPrice: tutar, customerType: 'B2B', createdAt,
    lineItems: [{ quantity: 1, price: tutar }], ...ek,
  } as unknown as Order;
};
const teklifler = (n: number) => Array.from({ length: n }, (_, i) => ({
  id: `q${i + 1}`, createdAt: gun(i < 2 ? 11 : 12, 2 + i), customerName: 'Aras Yapı', status: 'Sent', totalAmount: 100,
})) as never;

type Sekme = 'genel' | 'crm' | 'lojistik';
function ciz(sekme: Sekme, liste: Order[], ek: Partial<ReportsProps> = {}) {
  const Bilesen: (c: ReportsCtx) => unknown = sekme === 'genel' ? GenelRapor : sekme === 'crm' ? CrmRapor : LojistikRapor;
  function Sarmal(props: ReportsProps) {
    const ctx = useReportsData(props);
    return <>{Bilesen(ctx) as never}</>;
  }
  return render(<Sarmal {...raporSiparisleri(liste)} inventory={[]} exchangeRates={null} currentT={{}} currentLanguage="tr" employees={[]}
    externalTab={sekme} {...ek} />);
}
function kart(baslik: string | RegExp): HTMLElement {
  const k = screen.getByRole('heading', { name: baslik }).closest('.apple-card');
  if (!(k instanceof HTMLElement)) throw new Error(`kart bulunamadı: ${String(baslik)}`);
  return k;
}
const metin = (baslik: string | RegExp): string => kart(baslik).textContent ?? '';
const yok = (baslik: string | RegExp) => expect(screen.queryByRole('heading', { name: baslik })).toBeNull();
/** Etiketin hemen üstündeki / altındaki değer. */
const ustu = (k: HTMLElement, etiket: string) => within(k).getByText(etiket).previousElementSibling?.textContent;
const altinda = (k: HTMLElement, etiket: string) => within(k).getByText(etiket).nextElementSibling?.textContent;
/** İş Sağlığı Puanı bileşen satırının puanı. */
const bilesen = (ad: string) => within(kart('İş Sağlığı Puanı')).getByText(ad).parentElement!.lastElementChild!.textContent;

/** 4 geçerli (< 5) + 3 iptal; «Delta» yalnız iptalli müşteri. */
const gecerli = (): Order[] => [
  siparis('Aras Yapı', 'Delivered', gun(11, 10), 1000),
  siparis('Aras Yapı', 'Delivered', gun(12, 10), 2000),
  siparis('Bora İnşaat', 'Pending', gun(12, 12), 500),
  siparis('Ceyhan Ticaret', 'Shipped', gun(12, 15), 700),
];
const ana = (): Order[] => [
  ...gecerli(),
  siparis('Aras Yapı', 'Cancelled', gun(11, 5), 100),
  siparis('Bora İnşaat', 'Cancelled', gun(12, 5), 300),
  siparis('Delta Yapı', 'Cancelled', gun(12, 6), 400),
];
const yalnizIptal = (): Order[] => Array.from({ length: 5 }, (_, i) => siparis(`Müşteri ${i}`, 'Cancelled', gun(i < 2 ? 11 : 12, i + 1), 100));

describe('CRM · iptal sayan paneller ham listeyi okur (IR2)', () => {
  it('«İptal Analizi»: 3 iptal, oran 3 / 7 = %43, kayıp ₺0.8K', () => {
    ciz('crm', ana());
    const k = kart('❌ İptal Analizi');
    expect(['İptal Edilen', 'İptal Oranı', 'Kayıp Ciro'].map(e => ustu(k, e))).toEqual(['3', '%43', '₺0.8K']);
    expect(k.textContent).toContain('Delta Yapı1×');
  });

  it('«Müşteri Risk Skoru»: kapı ham listeden (7 ≥ 5); Bora %50 iptal → 20, Aras %33 → 13', () => {
    ciz('crm', ana());
    const t = metin('🚨 Müşteri Risk Skoru');
    expect(t).toContain('Bora İnşaat8d önce20Aras Yapı10d önce13');
    expect(t).not.toContain('Delta');
  });

  it('«Sipariş İptal Oranı»: Kasım 1 / 2 = %50, Aralık 2 / 5 = %40, genel %42.9', () => {
    ciz('crm', ana());
    const t = metin('Sipariş İptal Oranı');
    expect(t).toContain('42.9% overall');
    expect(t).toContain('50%11');
    expect(t).toContain('40%12');
  });

  it('«Lost Revenue»: toplam 800, Kasım 1 adet, Aralık 2 adet', () => {
    ciz('crm', ana());
    const t = metin('Lost Revenue (Cancellations)');
    expect(t).toContain(`${para(800)} total`);
    expect(t).toContain('111212');   // 1 adet · ay 11 · 2 adet · ay 12
  });

  it('«Net Revenue»: brüt 5.000 − iptal 800 = 4.200', () => {
    ciz('crm', ana());
    const t = metin('Net Revenue (excl. cancelled)');
    expect(t).toContain(`${para(4200)}net all-time`);
    expect(t).toContain(`-${para(800)}from cancellations`);
  });

  it('iptalsiz veride 4 sipariş: ham kapılı beş panelden hiçbiri iptal uydurmaz', () => {
    ciz('crm', gecerli());
    for (const b of ['❌ İptal Analizi', '🚨 Müşteri Risk Skoru', 'Sipariş İptal Oranı', 'Lost Revenue (Cancellations)', 'Net Revenue (excl. cancelled)']) yok(b);
  });

  it('yalnız iptal siparişi olan kiracı: çökmez; iptal panelleri çizilir', () => {
    ciz('crm', yalnizIptal());
    expect(metin('❌ İptal Analizi')).toContain('%100 iptal oranı');
    expect(metin('Sipariş İptal Oranı')).toContain('100.0% overall');
    expect(metin('Lost Revenue (Cancellations)')).toContain(`${para(500)} total`);
    expect(metin('Net Revenue (excl. cancelled)')).toContain(`${para(0)}net all-time`);
  });
});

describe('Genel · karşılama ve sağlık panelleri (IR2)', () => {
  it.each([{ ad: 'iptalsiz', liste: gecerli, oran: '%50' }, { ad: 'üstüne 3 iptal', liste: ana, oran: '%29' }])(
    'kilometre taşı ($ad): sipariş 4, ciro 4.200, müşteri 3 aynı; teslimat oranı paydası ham ($oran)',
    ({ liste, oran }) => {
      ciz('genel', liste());
      const k = kart('Phase 300 Milestone Reached!');
      expect(['Toplam Sipariş', 'Toplam Ciro', 'Müşteri Sayısı', 'Teslimat Oranı (iptaller paydada)'].map(e => ustu(k, e)))
        .toEqual(['4', para(4200, 0), '3', oran]);
    },
  );

  it('«Sipariş Karşılama Oranı»: kapı ham listeden; toplam 7, teslim 2, işlemde 2, iptal 3 (%43)', () => {
    ciz('genel', ana());
    const k = kart('Sipariş Karşılama Oranı');
    expect(['Toplam Sipariş (iptaller dâhil)', 'Delivered', 'In Progress', 'Cancelled (%43)'].map(e => altinda(k, e))).toEqual(['7', '2', '2', '3']);
  });

  it('İngilizce etiketler: «Total Orders (incl. cancelled)» ve «Delivery Rate (cancelled in denominator)»', () => {
    ciz('genel', ana(), { currentLanguage: 'en' });
    expect(altinda(kart('Order Fulfillment Rate'), 'Total Orders (incl. cancelled)')).toBe('7');
    expect(ustu(kart('Phase 300 Milestone Reached!'), 'Delivery Rate (cancelled in denominator)')).toBe('29%');
  });

  /** Önceki pencerede 4 × 1.000, son 30 günde 5 × 1.000 geçerli. */
  const saglik = (): Order[] => [
    ...[1, 2, 3, 4].map(g => siparis('Aras Yapı', 'Delivered', gun(11, g), 1000)),
    ...[10, 11, 12, 13, 14].map(g => siparis('Aras Yapı', 'Delivered', gun(12, g), 1000)),
  ];

  it.each([
    { ad: 'iptalsiz', liste: saglik, iptal: '100' },
    { ad: 'üstüne 1 iptal', liste: () => [...saglik(), siparis('Bora İnşaat', 'Cancelled', gun(12, 15), 9000)], iptal: '17' },
  ])('«İş Sağlığı Puanı» ($ad): ciro ve hacim iptalsiz (63 / 63), iptal bileşeni ham ($iptal)', ({ liste, iptal }) => {
    ciz('genel', liste());
    // 5.000 / 4.000 = %125 → 62,5 → 63; 1 iptal / 6 sipariş = %16,7 → 100 − 83,3 → 17.
    expect([bilesen('Revenue Growth'), bilesen('Order Volume'), bilesen('Low Cancellations')]).toEqual(['63', '63', iptal]);
  });

  it('«İş Sağlığı Puanı» kapısı iptalsiz sayımdan: 4 geçerli + 3 iptal → çizilmez', () => {
    ciz('genel', ana());
    yok('İş Sağlığı Puanı');
  });

  it('yalnız iptal siparişi olan kiracı: çökmez; satış kartları 0, karşılama paneli çizilir', () => {
    ciz('genel', yalnizIptal());
    const k = kart('Phase 300 Milestone Reached!');
    expect(['Toplam Sipariş', 'Müşteri Sayısı', 'Teslimat Oranı (iptaller paydada)'].map(e => ustu(k, e))).toEqual(['0', '0', '%0']);
    expect(ustu(k, 'Toplam Ciro')).toMatch(/₺0(?![.,]?[1-9])/);
    expect(altinda(kart('Sipariş Karşılama Oranı'), 'Toplam Sipariş (iptaller dâhil)')).toBe('5');
    yok('İş Sağlığı Puanı');
    expect(screen.queryByText('🏆 Sales Milestones')).toBeNull();
  });
});

describe('CRM ve dönüşüm · satış panelleri iptalsiz kalır (IR3)', () => {
  /** Aras 5 × 1.000 (10 gün arayla, Ali), Bora 5 × 400 (20 gün arayla, Veli). Kasım'da q1, Aralık'ta q3 siparişe döndü. */
  const satis = (): Order[] => [
    ...[gun(11, 1), gun(11, 11), gun(11, 21), gun(12, 1), gun(12, 11)].map((d, i) =>
      siparis('Aras Yapı', 'Delivered', d, 1000, { assignedTo: 'Ali', ...(i === 0 ? { quotationId: 'q1' } : i === 3 ? { quotationId: 'q3' } : {}) })),
    ...[gun(10, 1), gun(10, 21), gun(11, 10), gun(11, 30), gun(12, 20)].map(d =>
      siparis('Bora İnşaat', 'Delivered', d, 400, { assignedTo: 'Veli' })),
  ];
  const iptaller = (): Order[] => [
    ...['q2', 'q4', 'q2', 'q4', 'q2'].map((q, i) =>
      siparis('Bora İnşaat', 'Cancelled', gun(q === 'q2' ? 11 : 12, 16 + i), 9000, { assignedTo: 'Veli', quotationId: q })),
    siparis('Delta Yapı', 'Cancelled', gun(12, 19), 9000, { assignedTo: 'Delta Temsilci' }),
  ];
  const ikisi = [{ ad: 'iptalsiz veri', liste: satis }, { ad: 'üstüne 6 iptal', liste: () => [...satis(), ...iptaller()] }];

  it.each(ikisi)('$ad: müşteri sıralaması, temsilci cirosu, sadakat ve sipariş aralığı aynı', ({ liste }) => {
    ciz('crm', liste());
    expect(metin('Yaşam Boyu Değere Göre En İyi Müşteriler')).toBe(
      `Yaşam Boyu Değere Göre En İyi Müşteriler#1Aras Yapı${para(5000, 0)}#2Bora İnşaat${para(2000, 0)}`);
    expect(metin('Sipariş Adedine Göre İlk 5 Müşteri')).toBe('Sipariş Adedine Göre İlk 5 Müşteri#1Aras Yapı5#2Bora İnşaat5');
    const temsilci = metin('En İyi Satış Temsilcileri');
    expect(temsilci).toContain(`Ali5 ord${kisaTutar(5000, { fmt: 'full', ondalik: 0, birim: 'TRY', rates: null })}`);
    expect(temsilci).toContain(`Veli5 ord${kisaTutar(2000, { fmt: 'full', ondalik: 0, birim: 'TRY', rates: null })}`);
    expect(temsilci).not.toContain('Delta');
    const sadakat = metin('Müşteri Sadakat Endeksi');
    expect(sadakat.match(/5 ord/g)).toHaveLength(2);
    expect(sadakat).not.toContain('Delta');
    // Aynı adlı iki panel: müşteri başına aralık (Bloklar8) ve ortalama (Bloklar9: 4 × 10 gün + 4 × 20 gün → 15).
    const [ortalama, musteriBasina] = screen.getAllByRole('heading', { name: 'Siparişler Arası Ortalama Gün' })
      .map(h => h.closest('.apple-card')!.textContent!).sort((a, b) => Number(a.includes('×')) - Number(b.includes('×')));
    expect(ortalama).toContain('15d avg');
    expect(musteriBasina).toContain('Aras Yapı5×10d');
    expect(musteriBasina).toContain('Bora İnşaat5×20d');
  });

  it.each(ikisi)('$ad: tekliften siparişe dönüşüm (CRM aylık ve Lojistik) iptal siparişi dönüşüm saymaz', ({ liste }) => {
    ciz('crm', liste(), { quotations: teklifler(4) });
    expect(metin('Quote → Order Conversion Rate by Month')).toBe('Quote → Order Conversion Rate by Month50%1150%12');
    cleanup();
    ciz('lojistik', liste(), { quotations: teklifler(4) });
    const k = kart('Tekliften Siparişe Dönüşüm');
    expect([altinda(k, 'Total Quotes'), altinda(k, 'Converted'), altinda(k, 'Pending')]).toEqual(['4', '2', '2']);
  });

  it('panel kapısı iptalsiz sayımdan: 4 geçerli + 3 iptal → «Teklif Yaşı Dağılımı» gizli, 5 geçerlide çizilir', () => {
    ciz('crm', ana(), { quotations: teklifler(4) });
    const gizli = screen.queryByText(/Teklif Yaşı Dağılımı/);
    cleanup();
    ciz('crm', [...ana(), siparis('Aras Yapı', 'Delivered', gun(12, 18), 1)], { quotations: teklifler(4) });
    expect([gizli, screen.queryByText(/Teklif Yaşı Dağılımı/) !== null]).toEqual([null, true]);
  });
});

describe('Lojistik · mutasyon boşlukları (IR2)', () => {
  it('yalnız iptal siparişi olan kiracı: «Sipariş İptali Analizi» oranı %100', () => {
    ciz('lojistik', yalnizIptal());
    expect(metin('Sipariş İptali Analizi')).toContain('5 cancelled orders · 100.0% rate');
  });

  it('İngilizce «Order Status Distribution»: 7 sipariş', () => {
    ciz('lojistik', ana(), { currentLanguage: 'en' });
    expect(screen.getByText('7 total orders · current pipeline snapshot')).toBeTruthy();
  });

  it('«Duruma Göre Siparişler» şeridi: iptal dilimi 7 siparişin 3\'ü', () => {
    ciz('lojistik', ana());
    const dilim = kart('Duruma Göre Siparişler').querySelector<HTMLElement>('[title="Cancelled: 3"]');
    expect(parseFloat(dilim!.style.width)).toBeCloseTo(300 / 7, 3);
  });
});
