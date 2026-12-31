/**
 * OrdersPage.raporPdf.test.tsx — seçili siparişler PDF'i CETPA rapor biçiminde (şartname «CETPA rapor kabuğu» § 2, RK7, RK8).
 * GERÇEK `OrdersPage` çizilir, satır seçilip PDF düğmesine basılır; gerçek jsPDF'e basılan metin ölçülür. Veri uydurmadır.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act, waitFor } from '@testing-library/react';
import type { ComponentProps } from 'react';
import OrdersPage from './OrdersPage';
import { translations } from '../translations';
import { useAppStore } from '../store/appStore';
import { bugunAnahtari } from '../utils/zaman';
import { kayit, basilanMetin, raporPdfKaydiKur, ornekLogoTaklidi } from '../test/raporPdfKaydi';
import type { MikroSiparis } from '../hooks/useMikroSiparisler';
import type { Order } from '../types';

const mikro: { liste: MikroSiparis[] } = { liste: [] };
vi.mock('../hooks/useMikroSiparisler', () => ({ useMikroSiparisler: () => mikro.liste }));
vi.mock('../lib/dbClient', async (asil) => ({ ...(await asil<typeof import('../lib/dbClient')>()), onSnapshot: () => () => {} }));
vi.mock('../services/authFetch', () => ({
  authFetch: vi.fn(() => Promise.resolve({ ok: true, json: () => Promise.resolve({ success: false }) })),
}));

raporPdfKaydiKur();

type Props = ComponentProps<typeof OrdersPage>;
const bos = () => {};
const sozBos = () => Promise.resolve();
const DURUMLAR: Order['status'][] = ['Pending', 'Processing', 'Shipped', 'Delivered', 'Cancelled'];
const siparis = (i: number): Order =>
  ({ id: `s${i}`, customerName: `Örnek Müşteri ${i}`, totalPrice: 1000 + i + 0.5, status: DURUMLAR[i % 5], customerType: 'B2B', orderNumber: `S-${i}`, lineItems: [], kdvOran: 20 });

function ciz(orders: Order[]) {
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
    trackView: bos, openConfirm: bos, toast: bos, setActiveTab: bos, setSelectedLead: bos, setIsAddingOrder: bos,
    logAuditAction: sozBos,
  };
  return render(<OrdersPage {...ozellikler} />);
}
const bekle = async () => { await act(async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); }); };
async function hepsiniSecipBas(container: HTMLElement) {
  fireEvent.click(container.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')[0]);
  await bekle();
  fireEvent.click(screen.getByRole('button', { name: 'PDF' }));
  await waitFor(() => expect(kayit.ad).not.toBe(''), { timeout: 15_000 });
}

beforeEach(() => {
  mikro.liste = [];
  vi.stubGlobal('fetch', vi.fn(() => new Promise(() => {})));
  localStorage.clear();
  window.history.replaceState(null, '', '/orders');
  useAppStore.setState({ companyId: 'kiraci-1' });
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); window.history.replaceState(null, '', '/'); });

describe('Seçili siparişler PDF — CETPA rapor biçimi', () => {
  it('60 sipariş: üst bilgi, giriş, Türkçe durum, «TL», ikinci sayfada başlık, tek alt bilgi, eski dosya adı', async () => {
    const { container } = ciz(Array.from({ length: 60 }, (_, i) => siparis(i + 1)));
    await bekle();
    ornekLogoTaklidi();
    kayit.ornek = 'siparis-listesi.pdf';
    await hepsiniSecipBas(container);
    const metin = basilanMetin();
    for (const beklenen of ['Sipariş Listesi', 'Sipariş listesi', 'Seçilen 60 sipariş. Kaynak: CETPA uygulaması.', 'Şirket içi, gizli',
      'Bekliyor', 'Hazırlanıyor', 'Kargoda', 'Teslim Edildi', 'İptal Edildi', '1.001,50 TL',
      'ÇETPA · Sipariş Listesi · Şirket içi, gizli', 'Sayfa 1 / 2', 'Sayfa 2 / 2']) expect(metin).toContain(beklenen);
    expect(metin).not.toMatch(/Pending|Processing|Shipped|Delivered|Cancelled|₺|cetpa\.com\.tr/);
    const baslikSayfalari = kayit.yazilar.filter(y => y.metin === 'Müşteri').map(y => y.sayfa);
    expect(baslikSayfalari).toEqual([1, 2]);
    expect(kayit.ad).toBe(`siparisler_${bugunAnahtari()}.pdf`);
  });

  it('çok uzun müşteri unvanı durumu ve tutarı alt satıra kaydırmaz', async () => {
    const { container } = ciz([{ ...siparis(3), customerName: 'ÖRNEK YAPI MALZEMELERİ SANAYİ VE TİCARET '.repeat(6).trim(), totalPrice: 1234567.89 }]);
    await bekle();
    await hepsiniSecipBas(container);
    const yazilar = kayit.yazilar.map(y => y.metin);
    expect(yazilar).toContain('1.234.567,89 TL');
    expect(yazilar).toContain('Teslim Edildi');
  });

  it('tutarı okunamayan sipariş «—»; 0 basılmaz', async () => {
    const { container } = ciz([{ ...siparis(1), totalPrice: undefined as unknown as number }]);
    await bekle();
    await hepsiniSecipBas(container);
    expect(kayit.yazilar.map(y => y.metin)).toContain('—');
    expect(basilanMetin()).not.toContain('0,00 TL');
  });

  it('seçim sekme değişiminde korunur: etkin sekmede seçili satır yoksa giriş basılan satır sayısını (0) yazar', async () => {
    const { container } = ciz([siparis(1), siparis(2)]);
    await bekle();
    fireEvent.click(container.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')[0]);
    await bekle();
    fireEvent.click(screen.getByRole('button', { name: /Mikro Siparişleri/ }));
    await bekle();
    fireEvent.click(screen.getByRole('button', { name: 'PDF' }));
    await waitFor(() => expect(kayit.ad).not.toBe(''), { timeout: 15_000 });
    expect(kayit.yazilar.map(y => y.metin)).toContain('Seçilen 0 sipariş. Kaynak: Mikro.');
  });

  it('Mikro sekmesi: durum «—» (bilinmiyor), kaynak Mikro', async () => {
    mikro.liste = [{ id: 'm1', tarih: '2026-03-10', evrakNo: 'A-1', cariKodu: '120.00.000', tutar: 750, sip_tutar: 750, tip: 0 }];
    const { container } = ciz([siparis(1)]);
    await bekle();
    fireEvent.click(screen.getByRole('button', { name: /Mikro Siparişleri/ }));
    await bekle();
    await hepsiniSecipBas(container);
    const metinler = kayit.yazilar.map(y => y.metin);
    expect(metinler).toContain('Seçilen 1 sipariş. Kaynak: Mikro.');
    expect(metinler).toContain('750,00 TL');
    expect(metinler).toContain('—');
    expect(basilanMetin()).not.toMatch(/Bekliyor|Pending|CETPA uygulaması/);
  });
});
