/**
 * SatinAlmaPage.sayilar.test.tsx — ekran bağı (şartname satın alma sayıları SS3–SS7, SS10). GERÇEK `SatinAlmaPage` çizilir
 * (düzenek: `SatinAlmaPage.satinAlma.test.tsx`), liste prop olarak verilir. Veri uydurmadır.
 */
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, act } from '@testing-library/react';
import SatinAlmaPage from './SatinAlmaPage';
import { sifirla } from '../hooks/useArkaPlanIsi.testDuzenegi';
import type { AlisSiparisiSatiri } from '../utils/satinAlma/alisSiparisiSatiri';

vi.mock('../lib/dbClient', async () => ({
  ...(await import('../hooks/useArkaPlanIsi.testDuzenegi')).dbClientSahtesi,
  addDoc: vi.fn(), updateDoc: vi.fn(), deleteDoc: vi.fn(), serverTimestamp: () => 's',
}));
vi.mock('../components/PurchasingModule', () => ({ default: () => null }));
vi.mock('../components/SatinAlmaAjaniPanel', () => ({ default: () => null }));

beforeEach(() => { sifirla(); Element.prototype.scrollTo = () => {}; });

type Sekme = 'pos' | 'suppliers' | 'scorecard' | 'odeme-takvimi' | 'tedarikci-portal';
let sayac = 0;
const po = (supplier: string, status: string, totalAmount: number, ek: Partial<AlisSiparisiSatiri> = {}): AlisSiparisiSatiri => {
  sayac++;
  return { id: `po${sayac}`, orderNumber: `ORN-${sayac}`, supplier, status, totalAmount, createdAt: '2026-11-01', ...ek };
};
const bekleyen = (ad: string, t = 100) => po(ad, 'Taslak', t, { onay: { talepId: 't1', durum: 'pending' } });
const onayli = (ad: string, t = 100) => po(ad, 'Beklemede', t, { onay: { talepId: 't1', durum: 'approved' } });
const reddedilen = (ad: string, t = 100, ek: Partial<AlisSiparisiSatiri> = {}) => po(ad, 'İptal Edildi', t, { onay: { talepId: 't1', durum: 'rejected' }, ...ek });
const verilen = (ad: string, t = 100, ek: Partial<AlisSiparisiSatiri> = {}) => po(ad, 'Sipariş Edildi', t, { onay: { talepId: 't1', durum: 'approved' }, ...ek });

async function ciz(purchasingSubTab: Sekme, apPurchaseOrders: AlisSiparisiSatiri[], ek: Record<string, unknown> = {}) {
  const temel: Record<string, unknown> = {
    currentLanguage: 'tr', canAccess: () => true, hasFullAccess: () => true, user: { uid: 'u1' }, userRole: 'Admin',
    orders: [], inventory: [], suppliers: [], companyId: 'ornek-sirket', exchangeRates: null, fmtKpi: (v: number) => `KPI:${v}`,
    kpiCurrency: 'TRY', purchasingSubTab, quickPOProduct: null, p551SelSupplier: '', p567Ratings: {},
    p608SelProduct: '', p608Quotes: [], p608ShowForm: false, p608Draft: {}, p612Budgets: [], p627Risks: [],
    apPurchaseOrders, ...ek,
  };
  const ozellikler = new Proxy(temel, { get: (t, k) => (k in t ? t[k as string] : () => {}) }) as unknown as React.ComponentProps<typeof SatinAlmaPage>;
  const sonuc = render(<React.Suspense fallback={null}><SatinAlmaPage {...ozellikler} /></React.Suspense>);
  await act(async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); });
  return sonuc;
}

/** Başlığı verilen kart (başlıktan yukarı ilk yuvarlak köşeli kutu). */
const kart = (baslik: string | RegExp): HTMLElement => screen.getByRole('heading', { name: baslik }).closest('.rounded-2xl, .apple-card') as HTMLElement;
const kartYok = (baslik: string | RegExp) => expect(screen.queryByRole('heading', { name: baslik })).toBeNull();
const metin = (el: Element | null | undefined) => (el?.textContent ?? '').replace(/\s+/g, ' ');

const BOS = 'Tedarikçiye geçilmiş sipariş yok.';
const SKOR = 'Tedarikçi Performans Skorkartı';

describe('Skorkart (SS3, SS4)', () => {
  const satir = (ad: string) => screen.getByText(ad, { selector: 'p' }).closest('.py-4') as HTMLElement;
  const skor = (ad: string) => satir(ad).querySelector('.font-black.text-sm:last-child')?.textContent;

  it('reddedilen sipariş skora ve harcamaya girmez; «Sipariş Edildi» paydaya girer', async () => {
    await ciz('scorecard', [
      po('Örnek A', 'Teslim Alındı', 100), reddedilen('Örnek A', 900), bekleyen('Örnek A', 900),
      po('Örnek B', 'Teslim Alındı', 100), verilen('Örnek B', 200), po('Örnek C', 'Taslak', 500),
    ]);
    expect(skor('Örnek A')).toBe('100');
    expect(metin(satir('Örnek A'))).toContain('1 sipariş');
    expect(metin(satir('Örnek A'))).toContain('KPI:100');
    expect(skor('Örnek B')).toBe('50');
    expect(metin(satir('Örnek B'))).toContain('1 teslim');
    expect(metin(satir('Örnek B'))).toContain('1 bekliyor');
    expect(screen.queryByText('Örnek C')).toBeNull();
    const govde = metin(kart(SKOR));
    expect(govde).not.toMatch(/teslimat oranı|\d iptal/);
    expect(govde).toContain('Skor = teslim alınan ÷ tedarikçiye geçilen sipariş. İptaller skora girmez.');
  });

  it('İngilizce not', async () => {
    await ciz('scorecard', [verilen('Örnek A')], { currentLanguage: 'en' });
    expect(screen.getByText('Score = delivered ÷ orders placed with the supplier. Cancellations are not counted.')).toBeTruthy();
  });

  it.each<['tr' | 'en', string]>([['tr', BOS], ['en', 'No orders placed with suppliers yet.']])(
    'geçilmiş sipariş yoksa boş durum (%s)', async (dil, beklenen) => {
      await ciz('scorecard', [po('Örnek C', 'Taslak', 500), onayli('Örnek C')], { currentLanguage: dil });
      expect(screen.getByText(beklenen)).toBeTruthy();
      expect(screen.queryByText('Örnek C')).toBeNull();
    });
});

describe('Teslim süresi (SS7)', () => {
  const BASLIK = /Tedarikçi Teslim Süresi Analizi/;
  const tarih = { createdAt: '2026-11-01', expectedDate: '2026-11-11' };
  const uzun = { createdAt: '2026-11-01', expectedDate: '2026-12-31' };

  it('taslak ve reddedilen ortalamaya ve adede girmez', async () => {
    await ciz('scorecard', [verilen('Örnek A', 1, tarih), po('Örnek A', 'Taslak', 1, uzun), reddedilen('Örnek A', 1, uzun)]);
    expect(metin(kart(BASLIK))).toContain('1 PO');
    expect(metin(kart(BASLIK))).toContain('10g');
  });

  it('yalnız geçilmemiş siparişler varken blok çizilmez', async () => {
    await ciz('scorecard', [po('Örnek A', 'Taslak', 1, uzun), reddedilen('Örnek A', 1, uzun)]);
    kartYok(BASLIK);
  });
});

describe('Tedarikçiye göre harcama (SS5)', () => {
  const BASLIK = /Tedarikçiye Göre Harcama/;
  const satirlar = () => Array.from(kart(BASLIK).querySelectorAll('.space-y-2\\.5 > div')).map(d => ({
    metni: metin(d), genislik: (d.querySelector('.bg-blue-400') as HTMLElement).style.width,
  }));

  it('dokuz tedarikçi: toplam dokuzunun, sekiz satır + «Diğer»; taslak ve iptal toplamda yok', async () => {
    const dokuz = [200, 100, 100, 100, 100, 100, 100, 100, 100].map((t, i) => verilen(`Örnek ${i + 1}`, t));
    await ciz('suppliers', [...dokuz, po('Örnek 10', 'Taslak', 5000), reddedilen('Örnek 1', 5000)]);
    expect(metin(kart(BASLIK).querySelector('p'))).toMatch(/^Toplam: ₺1\.000(,00)?$/);
    const s = satirlar();
    expect(s).toHaveLength(9);
    expect(s[0]).toEqual({ metni: 'Örnek 1%20KPI:200', genislik: '100%' });
    expect(s[1]).toEqual({ metni: 'Örnek 2%10KPI:100', genislik: '50%' });
    expect(s[8]).toEqual({ metni: 'Diğer (1 tedarikçi)%10KPI:100', genislik: '50%' });
  });

  it('«Diğer» en büyük satırsa çubuğu %100; İngilizce etiket', async () => {
    await ciz('suppliers', Array.from({ length: 20 }, (_, i) => verilen(`Örnek ${i + 1}`, 100)), { currentLanguage: 'en' });
    const s = Array.from(kart(/Spend by Supplier/).querySelectorAll('.space-y-2\\.5 > div'));
    expect(metin(s[8])).toBe('Other (12 suppliers)%60KPI:1200');
    expect((s[8].querySelector('.bg-blue-400') as HTMLElement).style.width).toBe('100%');
    expect((s[0].querySelector('.bg-blue-400') as HTMLElement).style.width).toBe('8%');
  });

  it.each<[string, AlisSiparisiSatiri[]]>([
    ['toplam 0', [verilen('Örnek A', 0)]],
    ['yalnız taslak', [po('Örnek A', 'Taslak', 500)]],
  ])('%s: blok yok', async (_ad, liste) => {
    await ciz('suppliers', liste);
    kartYok(BASLIK);
  });
});

describe('Üç yönlü eşleştirme (SS6)', () => {
  const BASLIK = /3-Yönlü Eşleştirme/;

  it('ilk on sipariş taslakken geçilmiş sipariş yine listede', async () => {
    const taslaklar = Array.from({ length: 10 }, (_, i) => po(`Taslakçı ${i}`, 'Taslak', 1));
    await ciz('pos', [...taslaklar, verilen('Örnek On Bir')]);
    const k = metin(kart(BASLIK));
    expect(k).toContain('Örnek On Bir');
    expect(k).not.toContain('Taslakçı');
    expect(k).toContain('0 ✓·1 ⚠️');
    expect(k).not.toContain(BOS);
  });

  it('geçilmiş sipariş yokken kart başlığı ve boş metin var, sayaç yok', async () => {
    await ciz('pos', [po('Örnek A', 'Taslak', 1), reddedilen('Örnek A')]);
    const k = metin(kart(BASLIK));
    expect(k).toContain(BOS);
    expect(k).not.toContain('✓');
    expect(k).not.toContain('Örnek A');
  });
});

const tabloSatirlari = () => Array.from(document.querySelectorAll('tbody tr')).map(tr => {
  const rozet = tr.querySelector('td:last-child span') as HTMLElement;
  return { ad: metin(tr.querySelector('td:nth-child(2)')), durum: rozet.textContent, renk: rozet.className };
});

describe('Tedarikçi portalı (SS7, SS10)', () => {
  const liste = () => [
    po('Taslak Örnek', 'Taslak', 7000), bekleyen('Bekleyen Örnek'), onayli('Onaylı Örnek'), reddedilen('Ret Örnek'),
    po('Teslim Örnek', 'Teslim Alındı', 100), verilen('Açık Örnek', 300),
  ];

  it.each<['tr' | 'en', string[]]>([
    ['tr', ['Sipariş Edildi', 'Taslak', 'Onay Bekliyor', 'Onaylandı', 'Reddedildi', 'Teslim Alındı']],
    ['en', ['Ordered', 'Draft', 'Awaiting Approval', 'Approved', 'Rejected', 'Received']],
  ])('tablo bütün siparişleri taşır, görünen durum ve rengi basar (%s)', async (dil, adlar) => {
    await ciz('tedarikci-portal', liste(), { currentLanguage: dil });
    const s = tabloSatirlari();
    expect(s.map(x => x.durum)).toEqual(adlar);
    expect(s[0].ad).toBe('Açık Örnek');
    ['bg-blue-100 text-blue-600', 'bg-gray-100 text-gray-600', 'bg-orange-100 text-orange-600', 'bg-emerald-100 text-emerald-700',
      'bg-red-100 text-red-600', 'bg-green-100 text-green-600'].forEach((renk, i) => expect(s[i].renk).toContain(renk));
  });

  it('açık adet ve bakiye yalnız «Sipariş Edildi»den; tedarikçi kartında taslak sayılmaz', async () => {
    await ciz('tedarikci-portal', [po('Örnek A', 'Taslak', 7000), verilen('Örnek A', 300), onayli('Örnek B', 900)]);
    expect(screen.getByText(/^₺300(,00)? bakiye$/)).toBeTruthy();
    expect(screen.getByText(/^1 açık PO$/i, { selector: 'span' })).toBeTruthy();
    const kartDugmesi = (ad: string) => screen.getByText(ad, { selector: 'button p' }).closest('button') as HTMLElement;
    expect(metin(kartDugmesi('Örnek A'))).toMatch(/^Örnek A1 açık PO₺300(,00)?$/i);
    expect(metin(kartDugmesi('Örnek B'))).toMatch(/^Örnek B0 açık PO₺0(,00)?$/i);
    expect(tabloSatirlari()).toHaveLength(3);
  });
});

describe('Ödeme takvimi ve yaşlandırma yalnız açık taahhüt (SS7, SS10)', () => {
  const liste = () => [
    po('Taslak Örnek', 'Taslak', 7000), bekleyen('Bekleyen Örnek'), onayli('Onaylı Örnek'), reddedilen('Ret Örnek'),
    po('Teslim Örnek', 'Teslim Alındı', 100), verilen('Açık Örnek', 300),
  ];
  const DISARIDA = /Taslak Örnek|Bekleyen Örnek|Onaylı Örnek|Ret Örnek|Teslim Örnek/;

  it.each<['tr' | 'en', string]>([['tr', 'Sipariş Edildi'], ['en', 'Ordered']])('ödeme takvimi (%s)', async (dil, ad) => {
    const { container } = await ciz('odeme-takvimi', liste(), { currentLanguage: dil });
    expect(metin(container)).not.toMatch(DISARIDA);
    expect(metin(container)).toContain('KPI:300');
    // Durum yalnız rozette: alt yazıdaki ikinci basım kalktı.
    const durumlar = screen.getAllByText(ad);
    expect(durumlar).toHaveLength(1);
    expect(durumlar[0].className).toContain('bg-blue-100 text-blue-600');
  });

  it.each<['tr' | 'en', RegExp, string]>([['tr', /Açık Sipariş Yaşlandırması/, 'Sipariş Edildi'], ['en', /Open PO Aging/, 'Ordered']])(
    'yaşlandırma (%s)', async (dil, baslik, ad) => {
      await ciz('pos', liste(), { currentLanguage: dil });
      const k = kart(baslik);
      expect(metin(k)).toContain('Açık Örnek');
      expect(metin(k)).not.toMatch(DISARIDA);
      expect(Array.from(k.querySelectorAll('p')).map(p => p.textContent)).toContain(ad);
    });

  it('açık taahhüt yoksa yaşlandırma çizilmez, ödeme takvimi boş', async () => {
    await ciz('pos', [onayli('Örnek A')]);
    kartYok(/Açık Sipariş Yaşlandırması/);
  });

  it('ödeme takvimi boş durumu', async () => {
    await ciz('odeme-takvimi', [onayli('Örnek A'), po('Örnek B', 'Taslak', 1)]);
    expect(screen.getByText('Bekleyen ödeme yok.')).toBeTruthy();
  });
});

describe('6 Aylık Maliyet Trendi — iptal sipariş (şartname «iptal sipariş» IC2.10)', () => {
  const BASLIK = /6 Aylık Maliyet Trendi/;
  const satis = (id: string, status: string, costPrice: number) =>
    ({ id, status, createdAt: new Date().toISOString(), lineItems: [{ title: 'Örnek', quantity: 2, costPrice }] });
  it('iptal siparişin maliyeti toplama girmez', async () => {
    await ciz('pos', [], { orders: [satis('a', 'Delivered', 50), satis('b', 'Cancelled', 9000)] });
    expect(metin(kart(BASLIK))).toMatch(/₺\s?100(?!\d)/);
  });
  it('yalnız iptal sipariş varsa kart çizilmez', async () => {
    await ciz('pos', [], { orders: [satis('b', 'Cancelled', 9000)] });
    kartYok(BASLIK);
  });
});
