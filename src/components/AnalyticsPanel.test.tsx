/**
 * AnalyticsPanel.test.tsx: Raporlar › Analitik alt sekmesinin üç «yanlış kaynak» hatası (onarım 08.12.2026).
 *   1. «En Çok Satan Ürünler» kartı hiç çizilmiyordu: sipariş kalemini olmayan `items` / `qty` alanından okuyordu
 *      (kanonik alan `lineItems` / `quantity`; Mikro türevi kalemin tutarı `total`da).
 *   2. «Aktif Lead» ve «% dönüşüm» var olmayan 'Won' / 'Lost' durum adlarıyla hesaplanıyordu.
 *   3. «Kritik Stok» sabit 5 eşiğiyle sayıyor, stoku okunamayan kartı kritik sayıyordu.
 * Hesaplar ortak, testli yardımcılardadır (`pano/stokSevkiyat`, `pano/finansKpi`, `rapor/kapsamNotu`); burada sınanan
 * panelin o yardımcılara BAĞLI olduğu ve ekrana doğru sayıyı bastığıdır.
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import AnalyticsPanel from './AnalyticsPanel';
import { raporSiparisleri } from '../test/raporSozlesmesi.testDuzenegi';
import { urunSatislari, kalemTutari } from '../utils/pano/stokSevkiyat';
import { ekranTutari } from '../utils/para';

// jsdom'da recharts ölçü alamaz, çubuk çizmez: çubuk grafiğin `data`sı DOM'a yazılır, sınama oradan okur.
vi.mock('recharts', () => {
  const Bos = ({ children }: { children?: unknown }) => <div>{children as never}</div>;
  const BarChart = ({ data, children }: { data?: unknown; children?: unknown }) => (
    <div data-grafik-verisi={JSON.stringify(data)}>{children as never}</div>
  );
  return {
    LineChart: Bos, Line: Bos, BarChart, Bar: Bos, PieChart: Bos, Pie: Bos, Cell: Bos,
    XAxis: Bos, YAxis: Bos, CartesianGrid: Bos, Tooltip: Bos, Legend: Bos, ResponsiveContainer: Bos,
  };
});

interface Cubuk { name: string; revenue: number }

/** «En Çok Satan Ürünler» kartının çubuk verisi; kart çizilmediyse null. */
const urunGrafigi = (baslik = 'En Çok Satan Ürünler (Ciro)'): Cubuk[] | null => {
  const h = screen.queryByText(baslik);
  if (!h) return null;
  const veri = h.parentElement!.querySelector('[data-grafik-verisi]')!.getAttribute('data-grafik-verisi')!;
  return JSON.parse(veri) as Cubuk[];
};

/** KPI kartı: etiketin hemen altındaki değer, onun altındaki not (yoksa undefined) ve kartın tüm metni. */
const kpi = (etiket: string) => {
  const p = screen.getByText(etiket);
  return {
    deger: p.nextElementSibling?.textContent,
    not: p.nextElementSibling?.nextElementSibling?.textContent,
    metin: p.parentElement!.textContent,
  };
};

const KDV_DIPNOTU = 'Mikro faturasından türeyen kalemlerde satır tutarı KDV dâhildir.';

describe('AnalyticsPanel · «En Çok Satan Ürünler» sipariş kalemini `lineItems`ten okur', () => {
  it('native kalem (price × quantity) + Mikro türevi kalem (`total`): kart çizilir, ciroya göre azalan', () => {
    render(<AnalyticsPanel currentLanguage="tr" {...raporSiparisleri([
      { status: 'Delivered', lineItems: [{ sku: 'CIM-50', name: 'Çimento 50 kg', quantity: 2, price: 100 }] },
      { status: 'Delivered', lineItems: [{ name: 'Kesici Taş', quantity: 1, total: 320 }] },
    ])} />);
    expect(urunGrafigi()).toEqual([
      { name: 'Kesici Taş', revenue: 320 },
      { name: 'Çimento 50 kg', revenue: 200 },
    ]);
  });

  it('iptal sipariş girmez; aynı SKU tek çubukta toplanır; cirosu bilinmeyen ürün ₺0 çubuğu olmaz; ilk 5', () => {
    render(<AnalyticsPanel currentLanguage="tr" {...raporSiparisleri([
      { status: 'Cancelled', lineItems: [{ sku: 'IPT', name: 'İptal Ürünü', quantity: 9, price: 9000 }] },
      { status: 'Pending', lineItems: [
        { sku: 'A', name: 'Alçı', quantity: 1, price: 600 },
        { sku: 'B', name: 'Boya', quantity: 1, price: 500 },
        { sku: 'C', name: 'Çivi', quantity: 1, price: 400 },
        { sku: 'FYT', name: 'Fiyatsız', quantity: 3 },
      ] },
      { status: 'Shipped', lineItems: [
        { sku: 'D', name: 'Derz', quantity: 1, price: 300 },
        { sku: 'E', name: 'Eldiven', quantity: 1, price: 200 },
        { sku: 'F', name: 'Fırça', quantity: 1, price: 100 },
        { sku: 'C', name: 'ÇİVİ 5 CM', quantity: 2, price: 150 },
      ] },
    ])} />);
    expect(urunGrafigi()).toEqual([
      { name: 'Çivi', revenue: 700 },
      { name: 'Alçı', revenue: 600 },
      { name: 'Boya', revenue: 500 },
      { name: 'Derz', revenue: 300 },
      { name: 'Eldiven', revenue: 200 },
    ]);
  });

  it('fiyatı da tutarı da olmayan kalem: ürün ₺0 çubuğu olarak çizilmez; yalnız öyle ürün varsa kart gizli', () => {
    const fiyatsiz = { sku: 'FYT', name: 'Fiyatsız', quantity: 3 };
    const { unmount } = render(<AnalyticsPanel currentLanguage="tr" {...raporSiparisleri([
      { status: 'Delivered', lineItems: [fiyatsiz, { sku: 'A', name: 'Alçı', quantity: 2, price: 50 }] },
    ])} />);
    expect(urunGrafigi()).toEqual([{ name: 'Alçı', revenue: 100 }]);
    unmount();
    render(<AnalyticsPanel currentLanguage="tr" {...raporSiparisleri([{ status: 'Delivered', lineItems: [fiyatsiz] }])} />);
    expect(urunGrafigi()).toBeNull();
  });

  it('Shopify kalemi `title` ile adlanır; adsız kalem «Bilinmiyor»; 18 harfi aşan ad 16 harf + «…»', () => {
    render(<AnalyticsPanel currentLanguage="tr" {...raporSiparisleri([
      { status: 'Delivered', lineItems: [
        { title: 'Boya 15 L', quantity: 1, price: 300 },
        { quantity: 1, price: 200 },
        { sku: 'UZN', name: 'Seramik Yapıştırıcı 25 kg', quantity: 1, price: 100 },
      ] },
    ])} />);
    expect(urunGrafigi()).toEqual([
      { name: 'Boya 15 L', revenue: 300 },
      { name: 'Bilinmiyor', revenue: 200 },
      { name: 'Seramik Yapıştır…', revenue: 100 },
    ]);
  });

  it('sıra ve tutar «Ürün Performansı» ile aynı kaynaktan: `urunSatislari` + `kalemTutari` ilk 5', () => {
    const siparisler = [
      { status: 'Delivered', lineItems: [
        // Sürüm-2 Mikro kalemi: ciro KDV hariç `netTutar`dır, KDV dâhil `total` değil.
        { sku: 'M2', name: 'Mikro Net', quantity: 4, total: 1200, netTutar: 1000 },
        { sku: 'N1', name: 'Native', quantity: 3, price: 250 },
        { sku: 'M1', name: 'Mikro Eski', quantity: 1, total: 900 },
      ] },
    ];
    render(<AnalyticsPanel currentLanguage="tr" {...raporSiparisleri(siparisler)} />);
    const beklenen = urunSatislari(siparisler, { baslikYedegi: true, tutarSec: kalemTutari })
      .slice(0, 5).map(u => ({ name: u.ad, revenue: ekranTutari(u.ciro) }));
    expect(urunGrafigi()).toEqual(beklenen);
    expect(urunGrafigi()).toEqual([
      { name: 'Mikro Net', revenue: 1000 },
      { name: 'Mikro Eski', revenue: 900 },
      { name: 'Native', revenue: 750 },
    ]);
  });

  it('yalnız KDV dâhil `total` taşıyan Mikro kalemi varsa dipnot basılır; yoksa basılmaz', () => {
    const { unmount } = render(<AnalyticsPanel currentLanguage="tr" {...raporSiparisleri([
      { status: 'Delivered', lineItems: [{ name: 'Kesici Taş', quantity: 1, total: 320 }] },
    ])} />);
    expect(screen.getByText(KDV_DIPNOTU)).toBeInTheDocument();
    unmount();
    render(<AnalyticsPanel currentLanguage="tr" {...raporSiparisleri([
      { status: 'Delivered', lineItems: [{ sku: 'CIM-50', name: 'Çimento 50 kg', quantity: 2, price: 100 }] },
    ])} />);
    expect(urunGrafigi()).toEqual([{ name: 'Çimento 50 kg', revenue: 200 }]);
    expect(screen.queryByText(KDV_DIPNOTU)).toBeNull();
  });

  it('İngilizce: kart «Top Products by Revenue», adsız kalem «Unknown»', () => {
    render(<AnalyticsPanel currentLanguage="en" {...raporSiparisleri([
      { status: 'Delivered', lineItems: [{ quantity: 2, price: 50 }] },
    ])} />);
    expect(urunGrafigi('Top Products by Revenue')).toEqual([{ name: 'Unknown', revenue: 100 }]);
  });

  it('kalemi olmayan siparişlerde kart gizli kalır (çizilecek ürün yok)', () => {
    render(<AnalyticsPanel currentLanguage="tr" {...raporSiparisleri([{ status: 'Delivered', totalPrice: 500 }])} />);
    expect(urunGrafigi()).toBeNull();
  });
});

describe('AnalyticsPanel · «Aktif Lead» ve dönüşüm gerçek durum adlarıyla hesaplanır', () => {
  const adaylar = [
    { status: 'Closed Won' }, { status: 'Closed Won' }, { status: 'Closed Lost' }, { status: 'Closed' },
    { status: 'New' }, { status: 'New' }, { status: 'Contacted' }, { status: 'Qualified' }, { status: 'Proposal' }, { status: 'Negotiation' },
  ];

  it("2 'Closed Won' + 1 'Closed Lost' + 1 'Closed' + 6 açık aday: 6 aktif, «30% dönüşüm» (eski: 9 ve 10%)", () => {
    render(<AnalyticsPanel currentLanguage="tr" {...raporSiparisleri([])} leads={adaylar} />);
    const k = kpi('Aktif Lead');
    expect(k.deger).toBe('6');
    expect(k.metin).toContain('30% dönüşüm');
  });

  it('aday yokken «0% dönüşüm» basılmaz: oran hesaplanamıyorsa rozet yok', () => {
    render(<AnalyticsPanel currentLanguage="tr" {...raporSiparisleri([{ status: 'Delivered', totalPrice: 500 }])} leads={[]} />);
    const k = kpi('Aktif Lead');
    expect(k.deger).toBe('0');
    expect(k.metin).not.toContain('dönüşüm');
    expect(k.metin).not.toContain('%');
  });

  it('İngilizce: «Active Leads» 6, «30% conv.»', () => {
    render(<AnalyticsPanel currentLanguage="en" {...raporSiparisleri([])} leads={adaylar} />);
    const k = kpi('Active Leads');
    expect(k.deger).toBe('6');
    expect(k.metin).toContain('30% conv.');
  });
});

describe('AnalyticsPanel · «Kritik Stok» ürünün kendi eşiğiyle sayılır, okunamayan seviye kritik sayılmaz', () => {
  const envanter = [
    { name: 'Tam eşikte', stockLevel: 5, lowStockThreshold: 5 },       // sayılır (eski `< 5` saymıyordu)
    { name: 'Eşiği yüksek', stockLevel: 8, lowStockThreshold: 10 },    // sayılır (eski sabit 5 saymıyordu)
    { name: 'Eski kart', stockLevel: 0, minStock: 1 },                 // sayılır (eşik zinciri `minStock`)
    { name: 'Eşiğin üstünde', stockLevel: 3, lowStockThreshold: 2 },   // sayılmaz (eski sabit 5 sayıyordu)
    { name: 'Seviyesi boş', lowStockThreshold: 5 },                    // sayılmaz, nota girer (eski kod sıfır stok sayıyordu)
    { name: 'Eşiği boş', stockLevel: 4 },                              // sayılmaz, nota girer (eski sabit 5 sayıyordu)
  ];

  it('3 ürün eşiğinde ya da altında; seviyesi / eşiği okunamayan iki kart sayıya girmez, notta yazar', () => {
    render(<AnalyticsPanel currentLanguage="tr" {...raporSiparisleri([])} inventory={envanter} />);
    const k = kpi('Kritik Stok');
    expect(k.deger).toBe('3');
    expect(k.not).toBe('1 ürünün miktarı okunamadı · 1 ürünün kritik stok eşiği tanımlı değil — sayıya dâhil değil');
  });

  it('okunamayan kart yoksa not yok; eşik altında ürün yoksa «Sorun yok»', () => {
    render(<AnalyticsPanel currentLanguage="tr" {...raporSiparisleri([])} inventory={[
      { name: 'Bol', stockLevel: 40, lowStockThreshold: 5 },
      { name: 'Eşiğin üstünde', stockLevel: 3, lowStockThreshold: 2 },
    ]} />);
    const k = kpi('Kritik Stok');
    expect(k.deger).toBe('0');
    expect(k.not).toBeUndefined();
    expect(k.metin).toContain('Sorun yok');
  });

  it('eşik altında ürün yok ama okunamayan kart var: «Sorun yok» denmez, yalnız not basılır', () => {
    render(<AnalyticsPanel currentLanguage="tr" {...raporSiparisleri([])} inventory={[
      { name: 'Bol', stockLevel: 40, lowStockThreshold: 5 },
      { name: 'Tükenmiş, eşiği boş', stockLevel: 0 },
      { name: 'Seviyesi boş', lowStockThreshold: 5 },
    ]} />);
    const k = kpi('Kritik Stok');
    expect(k.deger).toBe('0');
    expect(k.metin).not.toContain('Sorun yok');
    expect(k.not).toBe('1 ürünün miktarı okunamadı · 1 ürünün kritik stok eşiği tanımlı değil — sayıya dâhil değil');
  });

  it('İngilizce not: «… — not included in the count»', () => {
    render(<AnalyticsPanel currentLanguage="en" {...raporSiparisleri([])} inventory={envanter} />);
    const k = kpi('Low Stock');
    expect(k.deger).toBe('3');
    expect(k.not).toBe('1 product(s) have an unreadable quantity · 1 product(s) have no reorder threshold — not included in the count');
  });
});

describe('AnalyticsPanel · «Sipariş Durumları» iptalleri de sayar (şartname «iptal raporlar» IR2)', () => {
  /** Pasta göstergesi: «durum adet» satırları. */
  const dilimler = () => {
    const kart = screen.getByText('Sipariş Durumları').parentElement!;
    return [...kart.querySelectorAll('span.font-bold')].map(s => `${s.previousElementSibling!.textContent} ${s.textContent}`);
  };

  it('iptal dilimi ham listeden gelir; «Toplam Sipariş» kartı iptalsizdir', () => {
    render(<AnalyticsPanel currentLanguage="tr" {...raporSiparisleri([
      { status: 'Delivered', totalPrice: 500 }, { status: 'Cancelled', totalPrice: 900 }, { status: 'Cancelled', totalPrice: 100 },
    ])} />);
    expect(dilimler()).toEqual(['Delivered 1', 'Cancelled 2']);
    expect(kpi('Toplam Sipariş').deger).toBe('1');
  });

  it('yalnız iptal siparişi olan kiracı: boş durum yazısı yok, pasta çizilir', () => {
    render(<AnalyticsPanel currentLanguage="tr" {...raporSiparisleri([{ status: 'Cancelled', totalPrice: 900 }])} />);
    expect(screen.queryByText('Henüz veri yok')).toBeNull();
    expect(dilimler()).toEqual(['Cancelled 1']);
    expect(kpi('Toplam Sipariş').deger).toBe('0');
  });
});
