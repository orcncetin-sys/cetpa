/**
 * OrdersPage.kargoFirmasi.test.tsx — Siparişler sayfasındaki iki kargo firması yüzeyi, sayfa GERÇEKTEN çizilerek
 * (onarım turu 3, O3-1, 08.12.2026).
 *
 * Hata: kargo firması sevkiyat kaydına girilir (`shipments.cargoFirm`); sayfa siparişteki, hiç yazılmayan `cargoCompany`yı okuyordu.
 * «Kargo Firması Performansı» kartı görünmüyor, Tedarik Zinciri KPI'ında «Kargo Firması Dağılımı» tek satır «Bilinmiyor» çıkıyordu.
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import type { ComponentProps } from 'react';
import OrdersPage from './OrdersPage';
import { translations } from '../translations';
import { op } from '../i18n/orders';
import { oc } from '../i18n/ortak';
import type { Order, Shipment } from '../types';

vi.mock('../services/authFetch', () => ({ authFetch: vi.fn(() => Promise.resolve({ ok: false, status: 404, json: () => Promise.resolve({}) })) }));
vi.mock('../lib/dbClient', async (asil) => ({
  ...(await asil<typeof import('../lib/dbClient')>()),
  onSnapshot: () => () => {},
  setDoc: vi.fn(() => Promise.resolve()),
  updateDoc: vi.fn(() => Promise.resolve()),
}));

type Props = ComponentProps<typeof OrdersPage>;
const bos = () => {};
const sozBos = () => Promise.resolve();

const siparis = (id: string, ek: Partial<Order> = {}): Order =>
  ({ id, customerName: 'Şirin Yapı', totalPrice: 1200, status: 'Shipped', customerType: 'B2B', orderNumber: `SHP-${id}`, lineItems: [], createdAt: new Date(), ...ek });
const sevkiyat = (orderId: string, cargoFirm: string): Shipment => ({
  id: `sv-${orderId}`, orderId, cargoFirm, customerName: 'Şirin Yapı', destination: 'Antalya', driver: '', date: '2026-12-01', status: 'In Transit', trackingNo: '',
});

function ciz(lojistikTab: Props['lojistikTab'], orders: Order[], shipments: Shipment[]) {
  const ozellikler: Props = {
    selectedOrder: null, setSelectedOrder: vi.fn(), lojistikTab, setLojistikTab: bos,
    routeStops: [], isRouteOptimized: false, selectedDepot: 'eski_sanayi', setSelectedDepot: bos,
    DEPOTS: { eski_sanayi: { name: 'Eski Sanayi', lat: 36.9, lng: 30.7 }, havalimani: { name: 'Havalimanı', lat: 36.9, lng: 30.8 } },
    recurringOrders: [], hasFullAccess: () => true, siparisDetayiAcilabilir: true,
    currentLanguage: 'tr', currentT: translations.tr,
    orders, leads: [], inventory: [], exchangeRates: null, employees: [],
    userRole: 'Admin', user: { uid: 'uid-7', email: 'yonetici@ornek.com.tr', displayName: 'Yönetici' },
    kpiCurrency: 'TRY', setKpiCurrency: bos, activeTab: 'lojistik', darkMode: false,
    warehouses: [], vehicles: [], aracKonumlari: [], konumYazabilir: false, irsaliyeKesebilir: false, kullaniciUid: 'uid-7',
    locationStocks: [], shipments, setSiparisTohumu: vi.fn(),
    handleMikroFatura: sozBos, handleMikroFaturaSonuc: sozBos, handleMikroFaturaEttnEkle: sozBos, mikroFaturaGonderiliyor: {},
    mikroFaturaKesebilir: false, mikroFaturaSonucuCozebilir: false,
    handleEIrsaliye: sozBos, eIrsaliyeGonderiliyor: {}, handleIyzicoPaymentLink: sozBos,
    setRouteStops: bos, p554Bins: [], handleBuildRoute: bos, handleClearRoute: bos, handleToggleOrderPaid: bos,
    trackView: bos, openConfirm: bos, toast: vi.fn(), setActiveTab: bos, setSelectedLead: bos, setIsAddingOrder: bos,
    logAuditAction: sozBos,
  };
  return render(<OrdersPage {...ozellikler} />);
}

describe('OrdersPage · kargo firması sevkiyat kaydından okunur (O3-1)', () => {
  const baslik = op('tr').kargo_firmasi_performansi;
  const dagilim = new RegExp(op('tr').kargo_firmasi_dagilimi);

  it('Sevkiyatlar sekmesi: yalnız sevkiyatta firma olan siparişler için «Kargo Firması Performansı» kartı çizilir', () => {
    ciz('sevkiyat', [siparis('a'), siparis('b'), siparis('c')], [sevkiyat('a', 'Aras Kargo'), sevkiyat('b', 'Aras Kargo'), sevkiyat('c', 'MNG Kargo')]);
    const kart = screen.getByText(baslik).closest('div.rounded-2xl');
    if (!(kart instanceof HTMLElement)) throw new Error('performans kartı yok');
    expect(kart.textContent).toContain('Aras Kargo');
    expect(kart.textContent).toContain('MNG Kargo');
    // Sayılar: Aras 2 sipariş (0/2 teslim), MNG 1 (0/1)
    expect(kart.textContent).toContain('0/2');
    expect(kart.textContent).toContain('0/1');
  });
  it('Sevkiyatlar sekmesi: Shopify siparişi (`cargoCompany` dolu) eskisi gibi; ikisi de boşsa kart yok', () => {
    const { unmount } = ciz('sevkiyat', [siparis('a', { cargoCompany: 'Yurtiçi Kargo' })], []);
    expect(screen.getByText(baslik).closest('div.rounded-2xl')?.textContent).toContain('Yurtiçi Kargo');
    unmount();
    ciz('sevkiyat', [siparis('a')], [sevkiyat('a', '')]);
    expect(screen.queryByText(baslik)).toBeNull();
  });
  it('Tedarik Zinciri KPI: dağılım sevkiyattaki firma adıyla sayılır; firması hiç olmayan «Bilinmiyor»', () => {
    ciz('tedarik-kpi', [siparis('a'), siparis('b'), siparis('c')], [sevkiyat('a', 'Aras Kargo'), sevkiyat('b', 'Aras Kargo')]);
    const kart = screen.getByText(dagilim).closest('.apple-card');
    if (!(kart instanceof HTMLElement)) throw new Error('dağılım kartı yok');
    expect(kart.textContent).toContain('Aras Kargo');
    expect(kart.textContent).toContain(oc('tr').bilinmiyor);
    const satirlar = [...kart.querySelectorAll('.space-y-2 > div')].map(d => d.textContent);
    expect(satirlar).toEqual(['Aras Kargo2', `${oc('tr').bilinmiyor}1`]);
  });
  it('Tedarik Zinciri KPI: hiçbirinin firması yoksa tek satır «Bilinmiyor» (bugünkü davranış)', () => {
    ciz('tedarik-kpi', [siparis('a'), siparis('b')], []);
    const kart = screen.getByText(dagilim).closest('.apple-card');
    if (!(kart instanceof HTMLElement)) throw new Error('dağılım kartı yok');
    expect([...kart.querySelectorAll('.space-y-2 > div')].map(d => d.textContent)).toEqual([`${oc('tr').bilinmiyor}2`]);
  });
});
