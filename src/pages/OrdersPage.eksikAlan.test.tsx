/**
 * OrdersPage.eksikAlan.test.tsx — durumu olmayan sipariş ekranı düşürmez: durum etiketi «—» yazılır, sipariş listede kalır
 * (şartname `.wf/SARTNAME-eksik-alan-cokmeleri.md` K1; kapsam tablosu #20, #21). GERÇEK `OrdersPage` çizilir. Örnek veri uydurmadır.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, act, fireEvent } from '@testing-library/react';
import type { ComponentProps } from 'react';
import OrdersPage from './OrdersPage';
import { translations } from '../translations';
import { useAppStore } from '../store/appStore';
import { koleksiyonAyarla, sifirla } from '../hooks/useArkaPlanIsi.testDuzenegi';
import type { Order } from '../types';

vi.mock('../lib/dbClient', async (asil) => ({
  ...(await asil<typeof import('../lib/dbClient')>()),
  ...(await import('../hooks/useArkaPlanIsi.testDuzenegi')).dbClientSahtesi,
  setDoc: vi.fn(() => Promise.resolve()),
  updateDoc: vi.fn(() => Promise.resolve()),
}));
vi.mock('../services/authFetch', () => ({
  authFetch: vi.fn(() => Promise.resolve({ ok: true, json: () => Promise.resolve({ success: false }) })),
}));
vi.mock('react-leaflet', () => ({
  MapContainer: ({ children }: { children?: unknown }) => <div data-testid="harita">{children as never}</div>,
  TileLayer: () => null, Marker: ({ children }: { children?: unknown }) => <div>{children as never}</div>,
  Popup: ({ children }: { children?: unknown }) => <div>{children as never}</div>, Polyline: () => null, useMap: () => ({ fitBounds: () => {}, setView: () => {} }),
}));

type Props = ComponentProps<typeof OrdersPage>;
const bos = () => {};
const sozBos = () => Promise.resolve();
const siparis = (id: string, musteri: string, status?: unknown): Order => {
  const o: Record<string, unknown> = { id, customerName: musteri, totalPrice: 1200, customerType: 'B2B', orderNumber: `S-${id}`, lineItems: [], kdvOran: 20, createdAt: new Date(2026, 11, 1).toISOString() };
  if (status !== undefined) o.status = status;
  return o as unknown as Order;
};

function ciz(orders: Order[], ek: Partial<Props> = {}) {
  const ozellikler: Props = {
    selectedOrder: null, setSelectedOrder: vi.fn(), lojistikTab: 'sevkiyat', setLojistikTab: bos,
    routeStops: [], isRouteOptimized: false, selectedDepot: 'eski_sanayi', setSelectedDepot: bos,
    DEPOTS: { eski_sanayi: { name: 'Eski Sanayi', lat: 36.9, lng: 30.7 }, havalimani: { name: 'Havalimanı', lat: 36.9, lng: 30.8 } },
    recurringOrders: [], hasFullAccess: () => true, siparisDetayiAcilabilir: true,
    currentLanguage: 'tr', currentT: translations.tr,
    orders, leads: [], inventory: [], exchangeRates: null, employees: [],
    userRole: 'Admin', user: { uid: 'uid-7', email: 'yonetici@ornek.test', displayName: 'Yönetici' },
    kpiCurrency: 'TRY', setKpiCurrency: bos, activeTab: 'orders', darkMode: false,
    warehouses: [], vehicles: [], aracKonumlari: [], konumYazabilir: false, irsaliyeKesebilir: false, kullaniciUid: 'uid-7',
    locationStocks: [], shipments: [], setSiparisTohumu: vi.fn(),
    handleMikroFatura: sozBos, handleMikroFaturaSonuc: sozBos, handleMikroFaturaEttnEkle: sozBos, mikroFaturaGonderiliyor: {},
    mikroFaturaKesebilir: false, mikroFaturaSonucuCozebilir: false,
    handleEIrsaliye: sozBos, eIrsaliyeGonderiliyor: {}, handleIyzicoPaymentLink: sozBos,
    setRouteStops: bos, p554Bins: [], handleBuildRoute: bos, handleClearRoute: bos, handleToggleOrderPaid: bos,
    trackView: bos, openConfirm: vi.fn(), toast: vi.fn(), setActiveTab: bos, setSelectedLead: bos, setIsAddingOrder: bos,
    logAuditAction: sozBos,
    ...ek,
  };
  return render(<OrdersPage {...ozellikler} />);
}
const bekle = async () => { await act(async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); }); };

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn(() => new Promise(() => {})));
  localStorage.clear();
  window.history.replaceState(null, '', '/orders');
  useAppStore.setState({ companyId: 'kiraci-1' });
  sifirla();
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); window.history.replaceState(null, '', '/'); });

// Tek kayıtla çöker (durum etiketi çizimde okunur)
describe('Sipariş durum etiketi: durumu olmayan sipariş (#20, #21)', () => {
  it('Siparişler (mobil kart): tek durumsuz sipariş ekranı düşürmez, kart «—» etiketiyle listede', async () => {
    const { container } = ciz([siparis('o1', 'Örnek A')], { activeTab: 'orders' });
    await bekle();
    const kart = Array.from(container.querySelectorAll('.md\\:hidden .apple-card')).find(k => k.textContent?.includes('Örnek A'));
    expect(kart?.querySelector('span.rounded-full')?.textContent).toBe('—');
  });
  it('Siparişler: durumu null, sayı ya da nesne olan siparişler de «—» ile listelenir; durumlu komşu etkilenmez', async () => {
    const { container } = ciz([siparis('o1', 'Örnek A', null), siparis('o2', 'Örnek B', 7), siparis('o3', 'Örnek C', {}), siparis('o4', 'Örnek D', 'Pending')], { activeTab: 'orders' });
    await bekle();
    const kartlar = Array.from(container.querySelectorAll('.md\\:hidden .apple-card'));
    const etiketOf = (m: string) => kartlar.find(k => k.textContent?.includes(m))?.querySelector('span.rounded-full')?.textContent;
    expect(etiketOf('Örnek A')).toBe('—');
    expect(etiketOf('Örnek B')).toBe('7');    // sonlu sayı metne çevrilir (alanMetni)
    expect(etiketOf('Örnek C')).toBe('—');
    expect(etiketOf('Örnek D')).toBe('Bekliyor');
  });
  it('Lojistik > Sevkiyat listesi: durumsuz sipariş ekranı düşürmez, «—» etiketiyle listede', async () => {
    ciz([siparis('o1', 'Örnek A')], { activeTab: 'lojistik', lojistikTab: 'sevkiyat' });
    await bekle();
    const etiket = (await screen.findByText('Örnek A')).closest('div')?.querySelector('span')?.textContent;
    expect(etiket).toBe('—');
  });
});

describe('Siparişler tablosu: müşteri sütunu', () => {
  it('Türk alfabesiyle sıralanır (I, ı, İ ayrı harf); adı olmayan sipariş iki yönde de sonda', async () => {
    const { container } = ciz(['Irmak', '—', 'İnci', 'Zeki', 'Ilgaz', 'Çelik'].map((ad, i) => siparis(`o${i}`, ad, 'Pending')), { activeTab: 'orders' });
    await bekle();
    const baslik = Array.from(container.querySelectorAll('th')).find(th => (th.textContent ?? '').startsWith(translations.tr.customer));
    if (!baslik) throw new Error('müşteri başlığı yok');
    const adlar = () => Array.from(baslik.closest('table')?.querySelectorAll('tbody tr') ?? [])
      .map(tr => ['Irmak', '—', 'İnci', 'Zeki', 'Ilgaz', 'Çelik'].find(ad => Array.from(tr.querySelectorAll('td')).slice(2, 3).some(td => (td.textContent ?? '').includes(ad))));
    fireEvent.click(baslik);
    expect(adlar()).toEqual(['Çelik', 'Ilgaz', 'Irmak', 'İnci', 'Zeki', '—']);
    fireEvent.click(baslik);
    expect(adlar()).toEqual(['Zeki', 'İnci', 'Irmak', 'Ilgaz', 'Çelik', '—']);
  });
});

// İhracat / Gümrük sıralaması (#24): en az iki kayıt, çıkış tarihi olmayan kayıt başta / ortada / sonda
describe('İhracat / Gümrük sıralaması: çıkış tarihi olmayan kayıt (#24)', () => {
  const sevkiyat = (id: string, orderRef: string, exportDate?: string) =>
    ({ id, veri: { orderRef, destination: 'Hedef', incoterm: 'FOB', currency: 'USD', value: 100, status: 'Yolda', ...(exportDate ? { exportDate } : {}) } });
  it.each([0, 1, 2])('tarihsiz kayıt %i. sırada: ekran düşmez, kayıt listede ve en yeni tarih üstte; tarihsiz kayıt sonda', async konum => {
    const kayitlar = [sevkiyat('a', 'REF-A', '2026-12-02'), sevkiyat('b', 'REF-B', '2026-12-04')];
    kayitlar.splice(konum, 0, sevkiyat('c', 'REF-C'));
    koleksiyonAyarla('exportShipments', kayitlar);
    ciz([], { activeTab: 'lojistik', lojistikTab: 'ihracat-gumruk' });
    await screen.findByText('REF-A');
    const refler = Array.from(document.querySelectorAll('tbody tr')).map(tr => tr.querySelector('td')?.textContent);
    expect(refler).toEqual(['REF-B', 'REF-A', 'REF-C']);
  });
});

// Rota durağı durumu (#22): «Rotayı Optimize Et» sonrası durak listesi
describe('Rota durakları: durumu olmayan durak (#22)', () => {
  it('durumsuz durak ekranı düşürmez, «—» etiketiyle listede; durumlu komşular etkilenmez', async () => {
    const duraklar = [['Pending', 'Durak 1'], [undefined, 'Durak 2'], ['Shipped', 'Durak 3']].map(([status, ad], i) => {
      const durak: Record<string, unknown> = { orderId: `o${i + 1}`, customerName: ad, address: `Adres ${i + 1}`, sequence: i + 1, estimatedMinutes: 10 * (i + 1), location: { lat: 36.9 + i / 100, lng: 30.7 } };
      if (status) durak.status = status;
      return durak;
    }) as unknown as Props['routeStops'];
    ciz([], { activeTab: 'lojistik', lojistikTab: 'sevkiyat', routeStops: duraklar, isRouteOptimized: true });
    await bekle();
    const etiketOf = async (durak: string) => (await screen.findByText(durak)).closest('div')?.parentElement?.querySelector('span.uppercase')?.textContent;
    expect(await etiketOf('Durak 1')).toBe('Bekliyor');
    expect(await etiketOf('Durak 2')).toBe('—');
    expect(await etiketOf('Durak 3')).toBe('Kargolandı');
  });
});
