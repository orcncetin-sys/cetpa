/**
 * OrdersPage.durumHatasi.test.tsx — sipariş durumu yazılamazsa kullanıcıya söylenir (onarım 4, O4-A3).
 * `handleUpdateOrderStatus` hatada yalnız günlüğe yazıyor, seçici sessizce eski değere dönüyordu. Toplu değişimde başarısız
 * sayısı sonda TEK bildirimle söylenir (satır başına bildirim yağmaz).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import type { ComponentProps } from 'react';
import OrdersPage from './OrdersPage';
import { translations } from '../translations';
import { useAppStore } from '../store/appStore';
import { updateDoc } from '../lib/dbClient';
import type { Order } from '../types';

vi.mock('../lib/dbClient', async (asil) => ({
  ...(await asil<typeof import('../lib/dbClient')>()),
  onSnapshot: () => () => {},
  setDoc: vi.fn(() => Promise.resolve()),
  updateDoc: vi.fn(() => Promise.resolve()),
}));
vi.mock('../services/authFetch', () => ({
  authFetch: vi.fn(() => Promise.resolve({ ok: true, json: () => Promise.resolve({ success: false }) })),
}));

type Props = ComponentProps<typeof OrdersPage>;
const bos = () => {};
const sozBos = () => Promise.resolve();
const yaz = vi.mocked(updateDoc);
const siparis = (id: string): Order =>
  ({ id, customerName: `Müşteri ${id}`, totalPrice: 1200, status: 'Pending', customerType: 'B2B', orderNumber: `S-${id}`, lineItems: [], kdvOran: 20 });

function ciz(orders: Order[]) {
  const toast = vi.fn();
  const openConfirm = vi.fn((c: { onConfirm: () => unknown }) => { void c.onConfirm(); });
  const ozellikler: Props = {
    selectedOrder: null, setSelectedOrder: vi.fn(), lojistikTab: 'sevkiyat', setLojistikTab: bos,
    routeStops: [], isRouteOptimized: false, selectedDepot: 'eski_sanayi', setSelectedDepot: bos,
    DEPOTS: { eski_sanayi: { name: 'Eski Sanayi', lat: 36.9, lng: 30.7 }, havalimani: { name: 'Havalimanı', lat: 36.9, lng: 30.8 } },
    recurringOrders: [], hasFullAccess: () => true, siparisDetayiAcilabilir: true,
    currentLanguage: 'tr', currentT: translations.tr,
    orders, leads: [], inventory: [], exchangeRates: null, employees: [],
    userRole: 'Admin', user: { uid: 'uid-7', email: 'yonetici@ornek.com.tr', displayName: 'Yönetici' },
    kpiCurrency: 'TRY', setKpiCurrency: bos, activeTab: 'orders', darkMode: false,
    warehouses: [], vehicles: [], aracKonumlari: [], konumYazabilir: false, irsaliyeKesebilir: false, kullaniciUid: 'uid-7',
    locationStocks: [], shipments: [], setSiparisTohumu: vi.fn(),
    handleMikroFatura: sozBos, handleMikroFaturaSonuc: sozBos, handleMikroFaturaEttnEkle: sozBos, mikroFaturaGonderiliyor: {},
    mikroFaturaKesebilir: false, mikroFaturaSonucuCozebilir: false,
    handleEIrsaliye: sozBos, eIrsaliyeGonderiliyor: {}, handleIyzicoPaymentLink: sozBos,
    setRouteStops: bos, p554Bins: [], handleBuildRoute: bos, handleClearRoute: bos, handleToggleOrderPaid: bos,
    trackView: bos, openConfirm, toast, setActiveTab: bos, setSelectedLead: bos, setIsAddingOrder: bos,
    logAuditAction: sozBos,
  };
  const sonuc = render(<OrdersPage {...ozellikler} />);
  return { ...sonuc, toast, openConfirm };
}
const bekle = async () => { await act(async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); }); };
const hataBildirimleri = (toast: ReturnType<typeof vi.fn>) => toast.mock.calls.filter(c => c[1] === 'error').map(c => String(c[0]));

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn(() => new Promise(() => {})));
  localStorage.clear();
  window.history.replaceState(null, '', '/orders');
  useAppStore.setState({ companyId: 'kiraci-1' });
  yaz.mockReset();
  yaz.mockImplementation(() => Promise.resolve());
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); window.history.replaceState(null, '', '/'); });

describe('OrdersPage — durum yazımı reddedilince bildirim', () => {
  it('tek sipariş: sunucu reddi → sunucunun metni hata bildirimi olarak basılır', async () => {
    yaz.mockImplementation(() => Promise.reject(new Error('dbClient PATCH /orders/a → 403 {"error":"Bu durumu değiştirme yetkiniz yok."}')));
    const { container, toast } = ciz([siparis('a')]);
    await bekle();
    const secici = container.querySelector('select[class*="uppercase"]') as HTMLSelectElement;
    expect(secici, 'liste satırındaki durum seçicisi').not.toBeNull();
    fireEvent.change(secici, { target: { value: 'Processing' } });
    await bekle();
    expect(hataBildirimleri(toast)).toEqual(['Bu durumu değiştirme yetkiniz yok.']);
  });

  it('tek sipariş: ayrıntısız hata → «Durum güncellenemedi»', async () => {
    yaz.mockImplementation(() => Promise.reject(new Error('ağ koptu')));
    const { container, toast } = ciz([siparis('a')]);
    await bekle();
    fireEvent.change(container.querySelector('select[class*="uppercase"]') as HTMLSelectElement, { target: { value: 'Processing' } });
    await bekle();
    expect(hataBildirimleri(toast)).toEqual(['Durum güncellenemedi']);
  });

  it('toplu: 3 siparişten 1\'i reddedilir → TEK bildirim «2 güncellendi, 1 güncellenemedi»', async () => {
    yaz.mockImplementation((ref: unknown) => (ref as { id: string }).id === 'b' ? Promise.reject(new Error('ağ koptu')) : Promise.resolve());
    const { container, toast } = ciz([siparis('a'), siparis('b'), siparis('c')]);
    await bekle();
    const kutular = container.querySelectorAll<HTMLInputElement>('input[type="checkbox"]');
    fireEvent.click(kutular[0]);   // tümünü seç
    await bekle();
    fireEvent.click(screen.getByRole('button', { name: /→ Processing/ }));
    await bekle();
    expect(yaz).toHaveBeenCalledTimes(3);
    expect(toast.mock.calls.filter(c => /güncellenemedi/.test(String(c[0])))).toHaveLength(1);
    expect(toast.mock.calls.some(c => c[0] === '2 güncellendi, 1 güncellenemedi' && c[1] === 'error')).toBe(true);
  });

  it('toplu: hepsi yazılırsa hata bildirimi çıkmaz', async () => {
    const { container, toast } = ciz([siparis('a'), siparis('b')]);
    await bekle();
    fireEvent.click(container.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')[0]);
    await bekle();
    fireEvent.click(screen.getByRole('button', { name: /→ Processing/ }));
    await bekle();
    expect(hataBildirimleri(toast)).toEqual([]);
  });
});
