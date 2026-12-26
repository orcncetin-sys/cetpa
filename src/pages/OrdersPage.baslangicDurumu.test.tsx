/**
 * OrdersPage.baslangicDurumu.test.tsx — panodaki durum etiketinden gelen istek: sayfa o durum çipi etkin kurulur.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import type { ComponentProps } from 'react';
import OrdersPage from './OrdersPage';
import { translations } from '../translations';
import type { Order } from '../types';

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

const SIPARISLER = [
  siparis('a', { customerName: 'Uydurma Alıcı Bir', status: 'Shipped' }),
  siparis('b', { customerName: 'Uydurma Alıcı İki', status: 'Pending' }),
];

function ciz(baslangicDurumu?: string) {
  const ozellikler: Props = {
    selectedOrder: null, setSelectedOrder: vi.fn(), lojistikTab: 'sevkiyat', setLojistikTab: bos,
    routeStops: [], isRouteOptimized: false, selectedDepot: 'eski_sanayi', setSelectedDepot: bos,
    DEPOTS: { eski_sanayi: { name: 'Eski Sanayi', lat: 36.9, lng: 30.7 }, havalimani: { name: 'Havalimanı', lat: 36.9, lng: 30.8 } },
    recurringOrders: [], hasFullAccess: () => true, siparisDetayiAcilabilir: true,
    baslangicDurumu,
    currentLanguage: 'tr', currentT: translations.tr,
    orders: SIPARISLER, leads: [], inventory: [], exchangeRates: null, employees: [],
    userRole: 'Admin', user: { uid: 'uid-7', email: 'yonetici@ornek.com.tr', displayName: 'Yönetici' },
    kpiCurrency: 'TRY', setKpiCurrency: bos, activeTab: 'orders', darkMode: false,
    warehouses: [], vehicles: [], aracKonumlari: [], konumYazabilir: false, irsaliyeKesebilir: false, kullaniciUid: 'uid-7',
    locationStocks: [], shipments: [], setSiparisTohumu: vi.fn(),
    handleMikroFatura: sozBos, handleMikroFaturaSonuc: sozBos, handleMikroFaturaEttnEkle: sozBos, mikroFaturaGonderiliyor: {},
    mikroFaturaKesebilir: false, mikroFaturaSonucuCozebilir: false,
    handleEIrsaliye: sozBos, eIrsaliyeGonderiliyor: {}, handleIyzicoPaymentLink: sozBos,
    setRouteStops: bos, p554Bins: [], handleBuildRoute: bos, handleClearRoute: bos, handleToggleOrderPaid: bos,
    trackView: bos, openConfirm: bos, toast: vi.fn(), setActiveTab: bos, setSelectedLead: bos, setIsAddingOrder: bos,
    logAuditAction: sozBos,
  };
  return render(<OrdersPage {...ozellikler} />);
}

const etkinCip = (ad: RegExp) => screen.getByRole('button', { name: ad, pressed: true });
const gorunur = (ad: string) => screen.queryAllByText(ad).length > 0;

afterEach(cleanup);

describe('OrdersPage · başlangıç durumu', () => {
  it.each([
    ['Shipped', /^Kargoda/, 'Uydurma Alıcı Bir', 'Uydurma Alıcı İki'],
    ['Pending', /^Bekliyor/, 'Uydurma Alıcı İki', 'Uydurma Alıcı Bir'],
  ])('%s: o durumun çipi etkin, yalnız o durumdaki sipariş listelenir', (durum, cip, var_, yok) => {
    ciz(durum);
    expect(etkinCip(cip)).toBeTruthy();
    expect(screen.getByRole('button', { name: /^Tümü/, pressed: false })).toBeTruthy();
    expect(gorunur(var_)).toBe(true);
    expect(gorunur(yok)).toBe(false);
  });

  it.each(['Processing', 'Delivered', 'Cancelled'])('%s de kabul edilen beş durumdandır', (durum) => {
    ciz(durum);
    expect(screen.getByRole('button', { name: /^Tümü/, pressed: false })).toBeTruthy();
    expect(gorunur('Uydurma Alıcı Bir')).toBe(false);
  });

  it('«Yıldızlı» çipi de basılı durumunu bildirir; etkinken «Tümü» basılı değildir', () => {
    ciz(undefined);
    fireEvent.click(screen.getAllByTitle('Önemli olarak işaretle')[0]);
    const yildizli = screen.getByRole('button', { name: /Yıldızlı/, pressed: false });
    fireEvent.click(yildizli);
    expect(screen.getByRole('button', { name: /Yıldızlı/, pressed: true })).toBeTruthy();
    expect(screen.getByRole('button', { name: /^Tümü/, pressed: false })).toBeTruthy();
  });

  it.each([undefined, 'Uydurma', '__starred__', 'All', ''])('%j: «Tümü» etkin, iki sipariş de listelenir', (durum) => {
    ciz(durum);
    expect(etkinCip(/^Tümü/)).toBeTruthy();
    expect(gorunur('Uydurma Alıcı Bir')).toBe(true);
    expect(gorunur('Uydurma Alıcı İki')).toBe(true);
  });
});
