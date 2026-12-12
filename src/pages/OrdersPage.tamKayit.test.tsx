/**
 * OrdersPage.tamKayit.test.tsx — KARAKTERİZASYON: Siparişler / Lojistik ekranlarındaki durum etiketi, rota durağı etiketi ve ihracat
 * sıralaması TAM kayıtlarla bugünkü görünümü (şartname `.wf/SARTNAME-eksik-alan-cokmeleri.md` §5, kapsam tablosu #20, #21, #22, #24).
 * Ürün kodu değişmeden yeşil; sonraki parçalar bu testleri DEĞİŞTİRMEDEN yeşil bırakır. GERÇEK `OrdersPage` çizilir.
 * Örnek veri uydurmadır.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, within, act } from '@testing-library/react';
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
// Harita kütüphanesi jsdom'da çizilmez: yalnız taşıyıcı sahte
vi.mock('react-leaflet', () => ({
  MapContainer: ({ children }: { children?: unknown }) => <div data-testid="harita">{children as never}</div>,
  TileLayer: () => null, Marker: ({ children }: { children?: unknown }) => <div>{children as never}</div>,
  Popup: ({ children }: { children?: unknown }) => <div>{children as never}</div>, Polyline: () => null, useMap: () => ({ fitBounds: () => {}, setView: () => {} }),
}));

type Props = ComponentProps<typeof OrdersPage>;
const bos = () => {};
const sozBos = () => Promise.resolve();
const siparis = (id: string, status: string, musteri: string): Order =>
  ({ id, customerName: musteri, totalPrice: 1200, status, customerType: 'B2B', orderNumber: `S-${id}`, lineItems: [], kdvOran: 20, createdAt: new Date(2026, 11, 1).toISOString() }) as unknown as Order;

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

const SIPARISLER = [
  siparis('o1', 'Pending', 'Örnek A'), siparis('o2', 'Processing', 'Örnek B'), siparis('o3', 'Shipped', 'Örnek C'),
  siparis('o4', 'Delivered', 'Örnek D'), siparis('o5', 'Özel Durum', 'Örnek E'),
];

describe('Sipariş durum etiketi (#20, #21, #22) — bugünkü davranış', () => {
  it('Siparişler (mobil kart görünümü): bilinen durum çeviriyle, bilinmeyen durum olduğu gibi yazılır', async () => {
    const { container } = ciz(SIPARISLER, { activeTab: 'orders' });
    await bekle();
    const kartlar = Array.from(container.querySelectorAll('.md\\:hidden .apple-card'));
    const etiketOf = (musteri: string) => {
      const kart = kartlar.find(k => k.textContent?.includes(musteri));
      return kart?.querySelector('span.rounded-full')?.textContent;
    };
    expect(etiketOf('Örnek A')).toBe('Bekliyor');
    expect(etiketOf('Örnek B')).toBe('İşleniyor');
    expect(etiketOf('Örnek C')).toBe('Kargolandı');
    expect(etiketOf('Örnek D')).toBe('Teslim Edildi');
    expect(etiketOf('Örnek E')).toBe('Özel Durum');
  });

  it('Lojistik > Sevkiyat listesi: aynı etiketler', async () => {
    ciz(SIPARISLER, { activeTab: 'lojistik', lojistikTab: 'sevkiyat' });
    await bekle();
    const etiketOf = async (musteri: string) => (await screen.findByText(musteri)).closest('div')?.querySelector('span')?.textContent;
    expect(await etiketOf('Örnek A')).toBe('Bekliyor');
    expect(await etiketOf('Örnek B')).toBe('İşleniyor');
    expect(await etiketOf('Örnek C')).toBe('Kargolandı');
    expect(await etiketOf('Örnek E')).toBe('Özel Durum');   // teslim edilmiş sipariş «süren sevkiyat» listesinde yok
  });

  it('Lojistik > rota durakları (optimize edilmiş): durak durumu çeviriyle yazılır', async () => {
    const duraklar = ['Pending', 'Processing', 'Shipped', 'Özel Durum'].map((status, i) => ({
      orderId: `o${i + 1}`, customerName: `Durak ${i + 1}`, address: `Adres ${i + 1}`, sequence: i + 1, estimatedMinutes: 10 * (i + 1),
      location: { lat: 36.9 + i / 100, lng: 30.7 }, status,
    })) as unknown as Props['routeStops'];
    ciz([], { activeTab: 'lojistik', lojistikTab: 'sevkiyat', routeStops: duraklar, isRouteOptimized: true });
    await bekle();
    const etiketOf = async (durak: string) => (await screen.findByText(durak)).closest('div')?.parentElement?.querySelector('span.uppercase')?.textContent;
    expect(await etiketOf('Durak 1')).toBe('Bekliyor');
    expect(await etiketOf('Durak 2')).toBe('İşleniyor');
    expect(await etiketOf('Durak 3')).toBe('Kargolandı');
    expect(await etiketOf('Durak 4')).toBe('Özel Durum');
  });
});

describe('İhracat / Gümrük tablosu sıralaması (#24) — bugünkü davranış', () => {
  const sevkiyat = (id: string, orderRef: string, exportDate: string) =>
    ({ id, veri: { orderRef, destination: 'Hedef', incoterm: 'FOB', currency: 'USD', value: 100, status: 'Yolda', exportDate } });
  it('çıkış tarihine göre azalan: en yeni sevkiyat üstte', async () => {
    koleksiyonAyarla('exportShipments', [
      sevkiyat('a', 'REF-A', '2026-12-02'), sevkiyat('b', 'REF-B', '2026-12-04'), sevkiyat('c', 'REF-C', '2026-12-01'), sevkiyat('d', 'REF-D', '2026-12-03'),
    ]);
    ciz([], { activeTab: 'lojistik', lojistikTab: 'ihracat-gumruk' });
    await screen.findByText('REF-A');
    const refler = Array.from(document.querySelectorAll('tbody tr')).map(tr => tr.querySelector('td')?.textContent);
    expect(refler).toEqual(['REF-B', 'REF-D', 'REF-A', 'REF-C']);
  });
});
