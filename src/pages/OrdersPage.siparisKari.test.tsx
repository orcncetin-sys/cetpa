// @vitest-environment jsdom
/**
 * OrdersPage.siparisKari.test.tsx: siparişte maliyete göre kâr, SAYFA gerçekten çizilerek (şartname «siparis-kar» SK4, SK7, SK8, SK9, SK10).
 * Sahte olan yalnız sunucu yanıtı (`authFetch`), veri aboneliği ve PDF kitaplığı. Fikstürler uydurmadır.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, act, fireEvent, cleanup, waitFor } from '@testing-library/react';
import type { ComponentProps } from 'react';
import OrdersPage from './OrdersPage';
import { translations } from '../translations';
import { useAppStore } from '../store/appStore';
import { authFetch } from '../services/authFetch';
import type { InventoryItem, Order } from '../types';

const pdf = vi.hoisted(() => ({ cagrilar: [] as unknown[][] }));
vi.mock('jspdf', () => {
  const sahte = (): unknown => new Proxy(function () {}, {
    get: (_h, ad) => (ad === 'then' ? undefined : ad === Symbol.toPrimitive ? () => 0 : sahte()),
    apply: (_h, _b, a: unknown[]) => { pdf.cagrilar.push(a); return sahte(); },
  });
  return { jsPDF: class { constructor() { return sahte() as object; } } };
});
vi.mock('jspdf-autotable', () => ({ default: (_d: unknown, secenek: unknown) => { pdf.cagrilar.push([secenek]); } }));
vi.mock('../utils/pdfFont', () => ({ registerTurkishFont: vi.fn(() => Promise.resolve()) }));
vi.mock('../lib/dbClient', async (asil) => ({
  ...(await asil<typeof import('../lib/dbClient')>()),
  onSnapshot: () => () => {},
  getDoc: vi.fn(() => Promise.resolve({ exists: () => false, data: () => undefined })),
  setDoc: vi.fn(() => Promise.resolve()),
  updateDoc: vi.fn(() => Promise.resolve()),
}));
vi.mock('../services/authFetch', () => ({ authFetch: vi.fn() }));

const karIstekleri = () => vi.mocked(authFetch).mock.calls.filter(c => c[0] === '/api/reports/siparis-karlari').length;
const faturaSatiri = { stokKodu: 'A-1', miktar: 2, net: 200, masraf: 0, maliyet: 150, neden: null };
const fatura = (sira: string) => ({ yil: 2026, seri: '', sira, satirlar: [faturaSatiri], net: 200, masraf: 0, maliyet: 150, karsizSatir: 0, alisIadesi: false, irsaliyeli: false });

type Props = ComponentProps<typeof OrdersPage>;
const bos = () => {};
const sozBos = () => Promise.resolve();

const kalemV2 = { kalemSurumu: 2, sku: 'A-1', name: 'Ürün A', quantity: 2, brutTutar: 200, iskonto: 0, netTutar: 200, kdv: 40, masraf: 0, netKaynagi: 'satir', costPrice: 60 };
const siparis = (id: string, ek: Record<string, unknown> = {}): Order => ({
  id, customerName: `Örnek ${id}`, totalPrice: 240, status: 'Processing', customerType: 'B2B', orderNumber: `S-${id}`,
  createdAt: new Date(2026, 5, 1).toISOString(), ...ek,
} as unknown as Order);
const mf = (id: string, sira: string, ek: Record<string, unknown> = {}) =>
  siparis(id, { source: 'mikro-fatura', mikroEvrak: { seri: '', sira }, orderDate: '2026-06-01', lineItems: [kalemV2], ...ek });
const elle = (id: string, lineItems: unknown[], ek: Record<string, unknown> = {}) => siparis(id, { lineItems, ...ek });
const elleKalem = (ek: Record<string, unknown> = {}) => ({ sku: 'B-2', name: 'Ürün B', quantity: 2, price: 100, costPrice: 60, ...ek });

function ozellikler(orders: Order[], secili: Order | null, ek: Partial<Props> = {}): Props {
  return {
    selectedOrder: secili, setSelectedOrder: vi.fn(), lojistikTab: 'sevkiyat', setLojistikTab: bos,
    routeStops: [], isRouteOptimized: false, selectedDepot: 'eski_sanayi', setSelectedDepot: bos,
    DEPOTS: { eski_sanayi: { name: 'Eski Sanayi', lat: 36.9, lng: 30.7 }, havalimani: { name: 'Havalimanı', lat: 36.9, lng: 30.8 } },
    recurringOrders: [], hasFullAccess: () => true, siparisDetayiAcilabilir: true,
    currentLanguage: 'tr', currentT: translations.tr,
    orders, leads: [], inventory: [] as InventoryItem[], exchangeRates: null, employees: [],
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
}
const bekle = async () => { await act(async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); }); };
async function ciz(orders: Order[], secili: Order | null, ek: Partial<Props> = {}) {
  const r = render(<OrdersPage {...ozellikler(orders, secili, ek)} />);
  await bekle();
  return r;
}
const ayrinti = (o: Order, ek: Partial<Props> = {}) => ciz([o], o, ek);
const eski513 = (c: HTMLElement) => c.querySelector('button[title="Kâr analizi"]');
const eski74 = (c: HTMLElement) => (c.textContent ?? '').includes('Tahmini Brüt Kâr');
const yeni = (c: HTMLElement) => c.querySelector('[data-kar="kar"]')?.textContent ?? null;
const ac = async (c: HTMLElement, sira: number) => {
  const d = [...c.querySelectorAll<HTMLButtonElement>('button[title^="Ürünleri"]')][sira];
  if (!d) throw new Error('aç düğmesi yok');
  await act(async () => { fireEvent.click(d); });
  await bekle();
};

beforeEach(() => {
  pdf.cagrilar = [];
  vi.mocked(authFetch).mockReset().mockImplementation(async url => new Response(JSON.stringify(
    url === '/api/reports/siparis-karlari' ? { success: true, faturalar: [fatura('1'), fatura('2')] } : { success: false })));
  vi.stubGlobal('fetch', vi.fn(() => new Promise(() => {})));
  localStorage.clear();
  window.history.replaceState(null, '', '/orders');
  useAppStore.setState({ companyId: 'kiraci-1' });
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); window.history.replaceState(null, '', '/'); });

describe('ayrıntı (SK7, SK9)', { timeout: 30_000 }, () => {
  it('yetkili rolde MF: yeni kâr çizilir, eski iki alan yok', async () => {
    const { container } = await ayrinti(mf('m1', '1'));
    expect(yeni(container)).toBe('₺50,00');
    expect(eski513(container)).toBeNull();
    expect(eski74(container)).toBe(false);
  });

  it('yetkisiz rolde istek yok, yeni alan yok, eski iki alan duruyor; rol yetkiliye dönünce istek atılır', async () => {
    const o = mf('m1', '1');
    const r = await ayrinti(o, { userRole: 'Sales' });
    expect(karIstekleri()).toBe(0);
    expect(yeni(r.container)).toBeNull();
    expect(eski513(r.container)).not.toBeNull();
    expect(eski74(r.container)).toBe(true);
    r.rerender(<OrdersPage {...ozellikler([o], o, { userRole: 'Accounting' })} />);
    await bekle();
    expect(karIstekleri()).toBe(1);
    expect(yeni(r.container)).toBe('₺50,00');
    expect(eski74(r.container)).toBe(false);
    r.rerender(<OrdersPage {...ozellikler([o], o, { userRole: 'Sales' })} />);
    await bekle();
    expect(yeni(r.container)).toBeNull();
    expect(eski74(r.container)).toBe(true);
  });

  it('MF olmayan siparişte istek yok, eski iki alan duruyor', async () => {
    const { container } = await ayrinti(elle('e1', [elleKalem()]));
    expect(karIstekleri()).toBe(0);
    expect(yeni(container)).toBeNull();
    expect(eski513(container)).not.toBeNull();
    expect(eski74(container)).toBe(true);
  });

  it('sürüm 2 olmayan kalemli MF (eski tablo): eski iki alan duruyor, yeni alan yok', async () => {
    const { container } = await ayrinti(mf('m1', '1', { lineItems: [elleKalem()] }));
    expect(yeni(container)).toBeNull();
    expect(eski513(container)).not.toBeNull();
    expect(eski74(container)).toBe(true);
  });

  it.each<[string, Record<string, unknown>]>([['iptal', { status: 'Cancelled' }], ['Mikro faturası olmayan', { mfKaynaksiz: true }]])(
    '%s MF: yetkilide ne yeni ne eski alan; yetkisizde bugünkü hâli', async (_ad, ek) => {
      const o = mf('m1', '1', ek);
      const yetkili = await ayrinti(o);
      expect(yeni(yetkili.container)).toBeNull();
      expect(eski513(yetkili.container)).toBeNull();
      expect(eski74(yetkili.container)).toBe(false);
      cleanup();
      const yetkisiz = await ayrinti(o, { userRole: 'Sales' });
      expect(eski513(yetkisiz.container)).not.toBeNull();
      expect(eski74(yetkisiz.container)).toBe(true);
    });

  it('iptal CANLI kayıttan okunur (ayrıntıdaki kopya bayat)', async () => {
    const { container } = await ciz([mf('m1', '1', { status: 'Cancelled' })], mf('m1', '1'));
    expect(yeni(container)).toBeNull();
    expect(eski74(container)).toBe(false);
  });

  it('canlı okunan (kalemsiz) MF ayrıntısında da kâr çizilir', async () => {
    vi.mocked(authFetch).mockImplementation(async url => new Response(JSON.stringify(
      url === '/api/reports/siparis-karlari' ? { success: true, faturalar: [fatura('1')] }
        : url === '/api/mikro/fatura/kalemler' ? { success: true, kalemler: [{ sth_stok_kod: 'A-1', sth_miktar: 2, sth_tutar: 200, sth_vergi: 40 }] }
          : { success: false })));
    const { container } = await ayrinti(mf('m1', '1', { lineItems: [] }));
    await waitFor(() => expect(yeni(container)).toBe('₺50,00'));
  });

  it('sipariş fişi PDF\'ine maliyet ve kâr girmez (SK10)', async () => {
    const { container } = await ayrinti(mf('m1', '1'));
    expect(yeni(container)).toBe('₺50,00');
    const dugme = container.querySelector<HTMLButtonElement>('button[title="Sipariş fişi PDF indir"]');
    if (!dugme) throw new Error('fiş düğmesi yok');
    await act(async () => { fireEvent.click(dugme); });
    await waitFor(() => expect(JSON.stringify(pdf.cagrilar)).toContain('Ürün A'));
    expect(JSON.stringify(pdf.cagrilar)).not.toMatch(/maliyet|kâr|150,00/i);
  });
});

describe('liste: açılan satır (SK4, SK6, SK8, SK9)', { timeout: 30_000 }, () => {
  it('MF: kâr çizilir; ikinci panelde ikinci istek yok', async () => {
    const { container } = await ciz([mf('m1', '1'), mf('m2', '2')], null);
    expect(karIstekleri()).toBe(0);
    await ac(container, 0);
    await waitFor(() => expect(yeni(container)).toBe('₺50,00'));
    await ac(container, 1);
    expect(yeni(container)).toBe('₺50,00');
    expect(karIstekleri()).toBe(1);
  });

  const tahmin = (c: HTMLElement) => ['ciro', 'maliyet', 'kar'].map(a => c.querySelector(`[data-tahmin="${a}"]`)?.textContent ?? null);
  const acik = async (o: Order) => { const r = await ciz([o], null); await ac(r.container, 0); return r.container; };

  it('elle açılan sipariş: üç tahmin satırı', async () => {
    const c = await acik(elle('e1', [elleKalem()]));
    expect(tahmin(c)).toEqual(['₺200,00', '₺120,00', '₺80,00']);
    expect(karIstekleri()).toBe(0);
  });
  it('bir kısmının maliyeti bilinmiyor: maliyet ve kâr «—» ve neden', async () => {
    const c = await acik(elle('e1', [elleKalem(), elleKalem({ costPrice: undefined })]));
    expect(tahmin(c)).toEqual(['₺400,00', '—', '—']);
    expect(c.textContent).toContain('1 kalemin maliyeti bilinmiyor; kâr hesaplanmadı.');
  });
  it('maliyet stok kartından da çözülür (ayrıntı penceresiyle aynı çözücü)', async () => {
    const r = await ciz([elle('e1', [elleKalem({ costPrice: undefined })])], null,
      { inventory: [{ id: 'k1', sku: 'B-2', name: 'Ürün B', costPrice: 70 } as unknown as InventoryItem] });
    await ac(r.container, 0);
    expect(tahmin(r.container)).toEqual(['₺200,00', '₺140,00', '₺60,00']);
  });
  it.each<[string, Order]>([
    ['hiç maliyet yok', elle('e1', [elleKalem({ costPrice: undefined })])],
    ['iptal', elle('e1', [elleKalem()], { status: 'Cancelled' })],
    ['eski kalemli MF', mf('m1', '1', { lineItems: [elleKalem()] })],
  ])('%s: tahmin satırları çizilmez', async (_ad, o) => {
    expect(tahmin(await acik(o))).toEqual([null, null, null]);
  });
});
