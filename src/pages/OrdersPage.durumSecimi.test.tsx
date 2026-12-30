/**
 * OrdersPage.durumSecimi.test.tsx — detaydaki durum seçimi, kilitli rozet ve durum onaylarının adı; sayfa GERÇEKTEN çizilerek
 * (şartname «açılır liste» AL3 / AL4, 2026-12-30). Kilit kuralının kendisi `utils/siparisler/siparisIslemleri.test.ts`'te.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act, within } from '@testing-library/react';
import type { ComponentProps } from 'react';
import OrdersPage from './OrdersPage';
import { translations } from '../translations';
import { useAppStore } from '../store/appStore';
import { updateDoc } from '../lib/dbClient';
import { MF_KAYNAGI } from '../lib/mfKaynagi';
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
type Onay = Parameters<Props['openConfirm']>[0];
const bos = () => {};
const sozBos = () => Promise.resolve();
const yaz = vi.mocked(updateDoc);
const siparis = (ek: Partial<Order> = {}): Order =>
  ({ id: 'sip-1', customerName: 'Şirin Yapı', totalPrice: 1200, status: 'Pending', customerType: 'B2B', orderNumber: 'S-1', lineItems: [], kdvOran: 20, ...ek });

function ciz(secili: Order | null, orders: Order[], dil: 'tr' | 'en' = 'tr') {
  const openConfirm = vi.fn<(c: Onay) => void>();
  const setSelectedOrder = vi.fn<Props['setSelectedOrder']>();
  const ozellikler: Props = {
    selectedOrder: secili, setSelectedOrder, lojistikTab: 'sevkiyat', setLojistikTab: bos,
    routeStops: [], isRouteOptimized: false, selectedDepot: 'eski_sanayi', setSelectedDepot: bos,
    DEPOTS: { eski_sanayi: { name: 'Eski Sanayi', lat: 36.9, lng: 30.7 }, havalimani: { name: 'Havalimanı', lat: 36.9, lng: 30.8 } },
    recurringOrders: [], hasFullAccess: () => true, siparisDetayiAcilabilir: true,
    currentLanguage: dil, currentT: translations[dil],
    orders, leads: [], inventory: [], exchangeRates: null, employees: [],
    userRole: 'Admin', user: { uid: 'uid-7', email: 'yonetici@ornek.com.tr', displayName: 'Yönetici' },
    kpiCurrency: 'TRY', setKpiCurrency: bos, activeTab: 'orders', darkMode: false,
    warehouses: [], vehicles: [], aracKonumlari: [], konumYazabilir: false, irsaliyeKesebilir: false, kullaniciUid: 'uid-7',
    locationStocks: [], shipments: [], setSiparisTohumu: vi.fn(),
    handleMikroFatura: sozBos, handleMikroFaturaSonuc: sozBos, handleMikroFaturaEttnEkle: sozBos, mikroFaturaGonderiliyor: {},
    mikroFaturaKesebilir: false, mikroFaturaSonucuCozebilir: false,
    handleEIrsaliye: sozBos, eIrsaliyeGonderiliyor: {}, handleIyzicoPaymentLink: sozBos,
    setRouteStops: bos, p554Bins: [], handleBuildRoute: bos, handleClearRoute: bos, handleToggleOrderPaid: bos,
    trackView: bos, openConfirm, toast: vi.fn(), setActiveTab: bos, setSelectedLead: bos, setIsAddingOrder: bos,
    logAuditAction: sozBos,
  };
  return { ...render(<OrdersPage {...ozellikler} />), openConfirm, setSelectedOrder };
}
const bekle = async () => { await act(async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); }); };

/** «Sipariş Detayları» kartındaki DURUM bloğu (etiket + seçim ya da kilitli rozet). */
function durumBlogu(dil: 'tr' | 'en' = 'tr'): HTMLElement {
  const kart = screen.getByRole('heading', { name: translations[dil].order_details }).parentElement;
  if (!kart) throw new Error('sipariş detayları kartı yok');
  const blok = within(kart).getByText(translations[dil].status).parentElement;
  if (!blok) throw new Error('durum bloğu yok');
  return blok;
}

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn(() => new Promise(() => {})));
  localStorage.clear();
  window.history.replaceState(null, '', '/orders');
  useAppStore.setState({ companyId: 'kiraci-1' });
  yaz.mockClear();
});
afterEach(() => { vi.unstubAllGlobals(); window.history.replaceState(null, '', '/'); });

const NEDEN_FATURA = "Mikro'dan gelen kayıt Cetpa'da düzenlenmez — düzeltme Mikro'da yapılır.";
const NEDEN_SIPARIS = "Mikro siparişi — durumu Mikro'da izlenir";

describe('AL3 — kilitli siparişte seçim yok; rozet ve görünür neden', { timeout: 30_000 }, () => {
  it('Mikro faturasından türeyen: `select` yok, durum adı + neden metni', async () => {
    const s = siparis({ source: MF_KAYNAGI, status: 'Shipped' });
    ciz(s, [s]);
    await bekle();
    const blok = durumBlogu();
    expect(blok.querySelector('select')).toBeNull();
    expect(blok.querySelector('[data-durum-kilitli]')?.textContent).toBe('Kargoda');
    expect(blok.querySelector('[data-durum-kilitli] svg')).not.toBeNull();
    expect(within(blok).getByText(NEDEN_FATURA).tagName).toBe('P');
  });

  it('Mikro sipariş satırı: durum bilinmiyor → «—» + neden, «Bekliyor» yazmaz', async () => {
    const s = siparis({ source: 'mikro-siparis' });
    ciz(s, [s]);
    await bekle();
    const blok = durumBlogu();
    expect(blok.querySelector('select')).toBeNull();
    expect(blok.querySelector('[data-durum-kilitli]')?.textContent).toBe('—');
    expect(within(blok).getByText(NEDEN_SIPARIS).tagName).toBe('P');
    expect(blok.textContent).not.toContain('Bekliyor');
    // Üstteki adım çizgisi de yer tutucu durumu gerçek adım gibi göstermez.
    expect(screen.queryByText('Sipariş Alındı')).toBeNull();
  });

  it('elle açılan siparişte adım çizgisi çizilir', async () => {
    const s = siparis();
    ciz(s, [s]);
    await bekle();
    expect(screen.getByText('Sipariş Alındı')).toBeTruthy();
  });

  it('EN: kilitli rozet İngilizce', async () => {
    const s = siparis({ source: MF_KAYNAGI, status: 'Delivered' });
    ciz(s, [s], 'en');
    await bekle();
    expect(durumBlogu('en').querySelector('[data-durum-kilitli]')?.textContent).toBe('Delivered');
  });

  it('liste rozeti kilitliyken imleç «izin yok», görünüm solmaz', async () => {
    const s = siparis({ source: MF_KAYNAGI });
    const { container } = ciz(null, [siparis({ id: 'sip-2', orderNumber: 'S-2' }), s]);
    await bekle();
    const rozetler = [...container.querySelectorAll<HTMLSelectElement>('select[class*="uppercase"]')];
    expect(rozetler.filter(r => r.disabled).length).toBe(1);
    for (const r of rozetler) expect(r.className.split(' ')).toEqual(expect.arrayContaining(['appearance-none', 'disabled:cursor-not-allowed', 'disabled:opacity-100']));
  });

  it('liste rozeti: Mikro siparişinde «—», elle açılan bekleyen siparişte «Bekliyor»', async () => {
    const { container } = ciz(null, [siparis({ id: 'sip-2', orderNumber: 'S-2' }), siparis({ source: 'mikro-siparis' })]);
    await bekle();
    const rozetler = [...container.querySelectorAll<HTMLSelectElement>('select[class*="uppercase"]')];
    const adlar = rozetler.map(r => [r.disabled, r.selectedOptions[0]?.text]);
    expect(adlar).toEqual(expect.arrayContaining([[false, 'Bekliyor']]));
    expect(adlar.filter(([kapali]) => kapali)).toEqual([[true, '—']]);
    // Renk de durum söylemez: bilinmeyen durum gri, gerçekten bekleyen sipariş kehribar.
    expect(rozetler.map(r => [r.disabled, r.classList.contains('bg-gray-50'), r.classList.contains('bg-amber-50')]))
      .toEqual(expect.arrayContaining([[true, true, false], [false, false, true]]));
    // Seçenek metinleri değişse de yazılan değerler aynı kalır.
    for (const r of rozetler) expect([...r.options].map(o => o.value)).toEqual(['Pending', 'Processing', 'Shipped', 'Delivered', 'Cancelled']);
  });

  it('telefon kartı: Mikro siparişinde «—» ve gri, elle açılan bekleyen siparişte «Bekliyor»', async () => {
    const { container } = ciz(null, [siparis({ id: 'sip-2', orderNumber: 'S-2' }), siparis({ source: 'mikro-siparis' })]);
    await bekle();
    const rozetler = [...container.querySelectorAll<HTMLSpanElement>('.apple-card span[class*="uppercase"][class*="rounded-full"]')];
    expect(rozetler.map(r => [r.textContent?.trim(), r.classList.contains('bg-gray-50')]).sort()).toEqual([['Bekliyor', false], ['—', true]].sort());
  });
});

describe('AL4 — adlar tek kaynaktan; onayda ham değer yok', { timeout: 30_000 }, () => {
  it('elle açılan sipariş: seçenekler Türkçe, onay «Kargoda?», onaylayınca `Shipped` yazılır', async () => {
    const s = siparis();
    const { openConfirm, setSelectedOrder } = ciz(s, [s]);
    await bekle();
    const blok = durumBlogu();
    const secim = blok.querySelector('select');
    if (!secim) throw new Error('seçim yok');
    expect(secim.disabled).toBe(false);
    expect(blok.querySelector('[data-durum-kilitli]')).toBeNull();
    expect([...secim.options].map(o => o.text)).toEqual(['Bekliyor', 'Hazırlanıyor', 'Kargoda', 'Teslim Edildi', 'İptal Edildi']);
    fireEvent.change(secim, { target: { value: 'Shipped' } });
    expect(openConfirm).toHaveBeenCalledTimes(1);
    const onay = openConfirm.mock.calls[0][0];
    expect(onay.message).toBe('Kargoda?');
    expect(yaz).not.toHaveBeenCalled();
    await act(async () => { await onay.onConfirm(); });
    expect(yaz.mock.calls[0][1]).toMatchObject({ status: 'Shipped' });
    // Açık detay yeni durumu gösterir (işlevsel güncelleme; başka alan ezilmez).
    const sonraki = setSelectedOrder.mock.calls.map(([g]) => (typeof g === 'function' ? g(s) : g));
    expect(sonraki).toContainEqual({ ...s, status: 'Shipped' });
  });

  it('EN: seçenekler ve onay İngilizce', async () => {
    const s = siparis();
    const { openConfirm } = ciz(s, [s], 'en');
    await bekle();
    const secim = durumBlogu('en').querySelector('select');
    if (!secim) throw new Error('seçim yok');
    expect([...secim.options].map(o => o.text)).toEqual(['Pending', 'Processing', 'Shipped', 'Delivered', 'Cancelled']);
    fireEvent.change(secim, { target: { value: 'Cancelled' } });
    expect(openConfirm.mock.calls[0][0].message).toBe('Cancelled?');
  });

  it('toplu durum onayı Türkçe ad taşır, ham değer taşımaz', async () => {
    const { container, openConfirm } = ciz(null, [siparis()]);
    await bekle();
    fireEvent.click(container.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')[0]);
    await bekle();
    for (const [dugme, ad] of [['Processing', 'Hazırlanıyor'], ['Shipped', 'Kargoda'], ['Delivered', 'Teslim Edildi']]) {
      fireEvent.click(screen.getByRole('button', { name: new RegExp(`→ ${dugme}`) }));
      const ileti = String(openConfirm.mock.calls.at(-1)?.[0].message);
      expect(ileti).toContain(`"${ad}"`);
      expect(ileti).not.toContain(dugme);
    }
  });
});
