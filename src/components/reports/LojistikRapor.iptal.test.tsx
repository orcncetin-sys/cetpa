/**
 * LojistikRapor.iptal.test.tsx — Raporlar > Lojistik'te iptal sipariş (şartname «iptal raporlar» IR2 / IR3).
 *
 * İptali sayan paneller ham listeyi (`tumSiparisler`), satış panelleri iptalsiz listeyi (`orders`) okur. Gerçek hook + gerçek bileşen;
 * iki liste TEK yardımcıdan kurulur. Ana fikstürde geçerli sipariş 4 (< 5), ham liste 7: `>= 5` kapılı bir panel yalnız ham listeden
 * sayarsa çizilir. Bütün beklenen sayılar elle hesaplanmıştır. «Bugün» 20.12.2026 öğlen.
 */
import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import LojistikRapor from './LojistikRapor';
import { raporSiparisleri } from '../../test/raporSozlesmesi.testDuzenegi';
import { useReportsData, type ReportsProps } from './useReportsData';
import type { Order } from '../../types';
import { oc } from '../../i18n/ortak';

// jsdom'da recharts dilim metni basmaz: pasta taklit edilip `data` yakalanır.
vi.mock('recharts', () => {
  const Bos = ({ children }: { children?: unknown }) => <div>{children as never}</div>;
  const Pie = ({ data }: { data?: unknown }) => <div data-pasta={JSON.stringify(data)} />;
  return {
    PieChart: Bos, Pie, Cell: Bos, BarChart: Bos, Bar: Bos, AreaChart: Bos, Area: Bos,
    XAxis: Bos, YAxis: Bos, CartesianGrid: Bos, Tooltip: Bos, Legend: Bos, ResponsiveContainer: Bos,
  };
});

beforeAll(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date(2026, 11, 20, 12)); });
afterAll(() => { vi.useRealTimers(); });

const gun = (ay: number, g: number): Date => new Date(2026, ay - 1, g, 12);
let sira = 0;
const siparis = (status: string, createdAt: Date, totalPrice: number, ek: Record<string, unknown> = {}): Order => {
  sira += 1;
  return { id: `s-${sira}`, shopifyOrderId: `SHP-${sira}`, customerName: `Örnek ${sira}`, status, totalPrice, customerType: 'B2B', createdAt, ...ek } as unknown as Order;
};

function Sarmal(props: ReportsProps) {
  const ctx = useReportsData(props);
  return <LojistikRapor {...ctx} />;
}
const ciz = (liste: Order[], dil: 'tr' | 'en' = 'tr') => render(
  <Sarmal {...raporSiparisleri(liste)} inventory={[]} exchangeRates={null} currentT={{}} currentLanguage={dil} employees={[]} externalTab="lojistik" />,
);

function kart(baslik: string | RegExp): HTMLElement {
  const k = screen.getByRole('heading', { name: baslik }).closest('.apple-card');
  if (!(k instanceof HTMLElement)) throw new Error(`kart bulunamadı: ${String(baslik)}`);
  return k;
}
const metin = (baslik: string | RegExp): string => kart(baslik).textContent ?? '';
/** Kutu değeri: etiketin hemen üstündeki sayı. */
const kutu = (k: HTMLElement, etiket: string): string | null => within(k).getByText(etiket).previousElementSibling?.textContent ?? null;

/** 4 geçerli (2 teslim, 1 bekleyen, 1 kargoda) + 3 iptal. */
const ana = (): Order[] => [
  siparis('Delivered', gun(12, 10), 1000, { cargoCompany: 'Aras Kargo', teslimatSehri: 'Ankara', assignedDriver: 'Ali' }),
  siparis('Delivered', gun(11, 10), 2000, { cargoCompany: 'Aras Kargo' }),
  siparis('Pending', gun(12, 15), 500, { teslimatSehri: 'Ankara', assignedDriver: 'Ali' }),
  siparis('Shipped', gun(12, 12), 700),
  siparis('Cancelled', gun(12, 5), 300, { cargoCompany: 'Aras Kargo', teslimatSehri: 'Ankara', assignedDriver: 'Ali', cancelReason: 'Stok yok' }),
  siparis('Cancelled', gun(12, 6), 400, { cargoCompany: 'MNG Kargo', teslimatSehri: 'İzmir', cancelReason: 'Stok yok' }),
  siparis('Cancelled', gun(11, 5), 100, { teslimatSehri: 'İzmir' }),
];

describe('Lojistik · iptal sayan paneller ham listeyi okur (IR2)', () => {
  it('«Teslimat Performansı» pastası: iptal dilimi 3', () => {
    const { container } = ciz(ana());
    const veri = JSON.parse(container.querySelector('[data-pasta]')?.getAttribute('data-pasta') ?? '[]') as { value: number }[];
    expect(veri.map(d => d.value).sort()).toEqual([1, 1, 2, 3]);
  });

  it('«Son Siparişler»: iptaller de satırdır (7 satır, 3 iptal)', () => {
    ciz(ana());
    const satirlar = [...kart(/^Son Siparişler/).querySelectorAll('tbody tr')];
    expect(satirlar).toHaveLength(7);
    expect(satirlar.filter(tr => tr.textContent?.includes('İptal'))).toHaveLength(3);
  });

  it('«🚚 Kargo Firması Performansı»: adet iptaller dâhil, teslim % paydası ham (2 / 3 = %67)', () => {
    ciz(ana());
    const t = metin('🚚 Kargo Firması Performansı');
    expect(t).toContain('Aras Kargo3 gönderi (iptaller dâhil)%67 teslimat');
    expect(t).toContain('MNG Kargo1 gönderi (iptaller dâhil)%0 teslimat');
  });

  it('«🚚 Kargo Firması Performansı» kapısı ham listeden: kargo firması yalnız iptal siparişte olsa da çizilir', () => {
    ciz([siparis('Delivered', gun(12, 1), 100), siparis('Cancelled', gun(12, 2), 100, { cargoCompany: 'MNG Kargo' })]);
    expect(metin('🚚 Kargo Firması Performansı')).toContain('MNG Kargo1 gönderi (iptaller dâhil)');
  });

  it('İngilizce: adet etiketi «shipments (incl. cancelled)», ipucu iptalleri hariç söyler', () => {
    const { container } = ciz(ana(), 'en');
    expect(metin('🚚 Cargo Company Performance')).toContain('3 shipments (incl. cancelled)');
    expect(container.innerHTML).toContain('Orders in range (excl. cancelled)');
    expect(kutu(kart('🚚 Logistics Performance Summary'), 'Total (incl. cancelled)')).toBe('7');
  });

  it('«Toplam Sipariş» kartı iptalsiz (4) ve ipucu bunu söyler', () => {
    const { container } = ciz(ana());
    expect(container.innerHTML).toContain('Seçili dönemdeki siparişler (iptaller hariç)');
    const deger = screen.getAllByText(oc('tr').toplam_siparis)[0].closest('.apple-card')?.textContent ?? '';
    expect(deger).toContain('4');
    expect(deger).not.toContain('7');
  });

  it('«Şehir Bazında Teslimat Oranı»: Ankara 1 / 3 = %33, İzmir 0 / 2', () => {
    ciz(ana());
    const satirlar = [...kart(/Şehir Bazında Teslimat Oranı/).querySelectorAll('.space-y-2\\.5 > div')]
      .map(d => [...d.querySelectorAll('span')].map(s => s.textContent));
    expect(satirlar).toEqual([['Ankara', '%33', '3'], ['İzmir', '%0', '2']]);
  });

  it('«Şehir Bazında Teslimat Oranı» kapısı ham listeden: şehir yalnız iptal siparişlerde olsa da çizilir', () => {
    ciz([siparis('Delivered', gun(12, 1), 100), siparis('Cancelled', gun(12, 2), 100, { teslimatSehri: 'Bursa' }), siparis('Cancelled', gun(12, 3), 100, { teslimatSehri: 'Bursa' })]);
    expect(metin(/Şehir Bazında Teslimat Oranı/)).toContain('Bursa%02');
  });

  it('«Sipariş Karşılama Oranı (90 gün)»: toplam 7, teslim 2 (%29), iptal 3 (%43)', () => {
    ciz(ana());
    const k = kart(/Sipariş Karşılama Oranı \(Son 90 Gün\)/);
    expect([oc('tr').toplam, oc('tr').teslim, 'Süreçte', 'İptal'].map(e => kutu(within(k).getByRole('heading').closest('.apple-card') as HTMLElement, e)))
      .toEqual(['7', '2', '2', '3']);
    expect(k.textContent).toContain('%29');
    expect(k.textContent).toContain('İptal oranı: %43');
  });

  it('«İptal Kök Neden Analizi»: 3 iptal, «Stok yok» 2', () => {
    ciz(ana());
    const t = metin('🔍 İptal Kök Neden Analizi');
    expect(t).toContain('3 iptal');
    expect(t).toContain('Stok yok2');
  });

  it('«Sipariş Durum Hunisi»: ilk basamak «Toplam Sipariş (iptaller dâhil)» 7, iptal 3 (%43)', () => {
    ciz(ana());
    const t = metin('🔽 Sipariş Durum Hunisi');
    expect(t).toContain('Toplam Sipariş (iptaller dâhil)7 (%100)');
    expect(t).toContain('Kargoya Verildi1 (%14)');
    expect(t).toContain('Teslim Edildi2 (%29)');
    expect(t).toContain('3 (43%)');
  });

  it('«Lojistik Performans Özeti»: «Toplam (iptaller dâhil)» 7, teslim 2, kargoda 1, bekleyen 1; çubuk 2 / 7', () => {
    ciz(ana());
    const k = kart('🚚 Lojistik Performans Özeti');
    expect(['Toplam (iptaller dâhil)', oc('tr').teslim, oc('tr').kargoda, oc('tr').bekleyen].map(e => kutu(k, e))).toEqual(['7', '2', '1', '1']);
    expect(k.querySelector<HTMLElement>('.bg-emerald-400')?.style.width).toBe('29%');
  });

  it('«Lojistik Performans Puanı»: teslim %28,6 · iptal %42,9 · karşılama %85,7 · puan 46', () => {
    ciz(ana());
    const t = metin('Lojistik Performans Puanı');
    expect(t).toContain('28.6%Delivery Rate');
    expect(t).toContain('42.9%Cancellation Rate');
    expect(t).toContain('85.7%Fulfillment Rate');
    expect(t).toContain('46/ 100');
  });

  it('«Order Pipeline — Last 30 Days»: 5 sipariş, %40 ilerleyen, %20 bekleyen, 2 iptal', () => {
    ciz(ana());
    const t = metin('Order Pipeline — Last 30 Days');
    expect(t).toContain('5 orders · 40% progressing · 20% awaiting action');
    expect(t).toContain('2Cancelled');
  });

  it('«Sürücü Performans Karnesi»: 3 sefer (biri iptal), teslim %33', () => {
    ciz(ana());
    expect(metin('Sürücü Performans Karnesi')).toContain('Ali33%3 trips');
  });

  it('«Cancellation Revenue Loss»: kayıp 800; Kasım %5 (100 / 2.100), Aralık %24 (700 / 2.900)', () => {
    ciz(ana());
    const t = metin('Cancellation Revenue Loss — 6 Months');
    expect(t).toMatch(/Total lost revenue \(6mo\):[^0-9]*800/);
    expect(t).toContain('11/265%');
    expect(t).toContain('12/2624%');
  });

  it('«Sipariş İptali Analizi»: 3 iptal, %42,9, kayıp 800', () => {
    ciz(ana());
    expect(metin('Sipariş İptali Analizi')).toMatch(/3 cancelled orders · 42\.9% rate · [^0-9]*800[^0-9]* revenue lost/);
  });

  it('«Sipariş Durumu Dağılımı»: 7 sipariş, iptal %43 / 3', () => {
    ciz(ana());
    const t = metin(oc('tr').siparis_durumu_dagilimi);
    expect(t).toContain('7 sipariş · anlık durum görünümü');
    expect(t).toContain('İptal Edildi43%3');
  });

  it('«Duruma Göre Siparişler»: iptal 3', () => {
    ciz(ana());
    expect(metin('Duruma Göre Siparişler')).toContain('Cancelled3');
  });

  it('«Teslimat Başarı Oranı»: Kasım 1 / 2, Aralık 1 / 4 (iptaller paydada)', () => {
    ciz(ana());
    const t = metin('Teslimat Başarı Oranı');
    expect(t).toContain('50%11');
    expect(t).toContain('25%12');
    expect(t).toContain('38% avg');
  });

  it('«Sipariş Karşılama Hunisi»: yüzde paydası 7 (bekleyen %14, teslim %29)', () => {
    ciz(ana());
    const t = metin('Sipariş Karşılama Hunisi');
    expect(t).toContain('Pending114%');
    expect(t).toContain('Delivered229%');
  });

  it('yedek «Teslimat Performansı»: 2 / 7 = %29', () => {
    ciz(ana());
    const k = screen.getByText('2/7 orders delivered').closest('.apple-card');
    expect(k?.textContent).toContain('29%');
  });

  it('«Aktif Sipariş Hattı»: 3 iptal, 2 teslim', () => {
    ciz(ana());
    const t = metin('Aktif Sipariş Hattı');
    expect(t).toContain('✓ 2 delivered');
    expect(t).toContain('3 cancelled');
  });

  it('yalnız iptal siparişi olan kiracı: çökmez; iptal panelleri çizilir', () => {
    ciz(Array.from({ length: 5 }, (_, i) => siparis('Cancelled', gun(12, i + 1), 100)));
    expect(metin('🔍 İptal Kök Neden Analizi')).toContain('5 iptal');
    expect(metin('🔽 Sipariş Durum Hunisi')).toContain('5 (100%)');
    expect(metin('Lojistik Performans Puanı')).toContain('100.0%Cancellation Rate');
  });
});

describe('Lojistik · satış panelleri iptalsiz kalır (IR3)', () => {
  const sehirli = (status: string, g: number, tutar: number, city: string, firma: string): Order =>
    siparis(status, gun(12, g), tutar, { city, cargoCompany: firma, lineItems: [{ quantity: 1, price: tutar }] });
  /** 7 geçerli: Ankara 4 × 1.000 (Aras), İzmir 3 × 2.000 (MNG). 01–07.12.2026 → her günden bir. */
  const gecerli = (): Order[] => [
    ...[1, 2, 3, 4].map(g => sehirli('Delivered', g, 1000, 'Ankara', 'Aras Kargo')),
    ...[5, 6, 7].map(g => sehirli('Delivered', g, 2000, 'İzmir', 'MNG Kargo')),
  ];
  const iptaller = (): Order[] => [8, 8, 8].map(g => sehirli('Cancelled', g, 9000, 'Ankara', 'Aras Kargo'));

  it.each([{ ad: 'iptalsiz veri', liste: gecerli }, { ad: 'üstüne 3 iptal', liste: () => [...gecerli(), ...iptaller()] }])(
    '$ad: toplam sipariş, haftanın günü, şehir cirosu ve ikinci kargo paneli aynı sayıyı basar',
    ({ liste }) => {
      ciz(liste());
      expect(screen.getAllByText(oc('tr').toplam_siparis)[0].closest('.apple-card')?.textContent).toContain('7');
      expect(metin('Haftanın Gününe Göre Siparişler')).toContain('· 1 orders');
      expect([...kart('Haftanın Gününe Göre Siparişler').querySelectorAll('.items-end > div')].map(d => d.querySelector('span')?.textContent))
        .toEqual(['1', '1', '1', '1', '1', '1', '1']);
      // Ankara 4.000, İzmir 6.000 → %40 / %60.
      expect(metin('Teslimat Şehrine Göre Ciro')).toContain('#1İzmir60%#2Ankara40%');
      expect(metin('🗺️ Bölgeye Göre Ciro')).toMatch(/İzmir%60.*Ankara%40/);
      const ikinci = metin('Kargo Firması Performansı');
      expect(ikinci).toContain('MNG Kargo3 orders60%');
      expect(ikinci).toContain('Aras Kargo4 orders40%');
    },
  );
});
