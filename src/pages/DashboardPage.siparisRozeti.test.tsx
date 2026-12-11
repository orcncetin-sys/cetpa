/**
 * DashboardPage.siparisRozeti.test.tsx — «Toplam Sipariş» kartındaki ▲ / ▼ değişim rozeti (08.12.2026).
 *
 * Rozet `/api/reports/summary`'nin SABİT «son 30 gün – önceki 30 gün» farkıdır; kartın sayısı ise seçilen tarih aralığından gelir.
 * Aralık varsayılan (son 30 gün) değilken rozet kartın rakamına aitmiş gibi okunuyordu. Ciro kartı aynı kapıyla zaten kapalıydı
 * (2026-09-03), sipariş kartı atlanmıştı. Kural: rozet yalnız varsayılan aralıkta çizilir.
 *
 *   • varsayılan aralık: sipariş ve ciro rozeti görünür (kapı rozeti tümden kaldırmıyor);
 *   • başka aralık: ikisi de çizilmez.
 *
 * Mutasyon (yapılıp geri alındı, raporda): sipariş satırındaki `araligVarsayilan ? … : null` kapısı kaldırılır → ikinci test kırmızı.
 * Sayfa boş listelerle çizilir; Mikro kancaları boş dizi döndürür, ağ isteği atan alt bileşenler boş çizilir (canlıya / Firebase'e istek yok).
 */
import React from 'react';
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, cleanup, screen, within } from '@testing-library/react';

vi.mock('../firebase', () => ({
  db: {}, storage: {},
  auth: { currentUser: null, onAuthStateChanged: () => () => {} },
}));
// O4-B2: ciro rozeti istemcideki siparişlerden + Mikro faturalarından hesaplanır (sunucu özetinden DEĞİL).
const mikro = vi.hoisted(() => ({ faturalar: [] as Array<Record<string, unknown>>, hazir: true }));
vi.mock('../lib/dbClient', async (asil) => {
  const a = await asil<typeof import('../lib/dbClient')>();
  return { ...a, isCollectionReady: () => mikro.hazir };
});
vi.mock('../hooks/useMikroFaturalar', async (asil) => {
  const a = await asil<typeof import('../hooks/useMikroFaturalar')>();
  return { ...a, useMikroFaturalar: () => mikro.faturalar };
});
vi.mock('../hooks/useMikroSiparisler', async (asil) => {
  const a = await asil<typeof import('../hooks/useMikroSiparisler')>();
  return { ...a, useMikroSiparisler: () => [] };
});
vi.mock('../components/DashboardAnalysis', () => ({ default: () => null }));
vi.mock('../components/SonSenkronRozeti', () => ({ default: () => null }));
vi.mock('../components/pano/EBelgeDurumKarti', () => ({ default: () => null }));
vi.mock('../components/KurUyarisi', () => ({ default: () => null }));

import DashboardPage from './DashboardPage';

type Props = React.ComponentProps<typeof DashboardPage>;

// «Şimdi» sabit: varsayılan aralık (bugün − 30 gün … bugün) gece yarısı geçişinde oynamasın. Yalnız Date sahte; zamanlayıcılar gerçek.
const SIMDI = new Date(2026, 11, 8, 10, 0, 0);
const VARSAYILAN = { startDate: '2026-11-08', endDate: '2026-12-08' };
const YIL_BASI = { startDate: '2026-01-01', endDate: '2026-12-08' };

const DASH_T = {
  subtitle: 'Genel Özet', total_orders: 'Toplam Sipariş', pending: 'bekliyor', active_leads: 'Aktif Müşteri Adayı', total: 'toplam',
  inventory_label: 'Envanter', low_stock: 'düşük stok', total_revenue: 'Toplam Gelir', quick_access: 'Hızlı Erişim',
  new_order: 'Yeni Sipariş', reports: 'Raporlar', recent_orders: 'Son Siparişler', see_all: 'Tümü →', no_orders: 'Henüz sipariş yok',
  low_stock_alert: 'Düşük Stok Uyarısı', inventory_link: 'Envanter →', units: 'adet', all_in_stock: 'Tüm ürünler yeterli stokta',
  lead_summary: 'Müşteri Adayı Hattı Özeti',
  lead_labels: { New: 'Yeni', Contacted: 'İletişimde', Qualified: 'Nitelikli', Proposal: 'Teklif', Negotiation: 'Müzakere', 'Closed Won': 'Kazanıldı' },
};

// Sunucu özeti: sipariş 17 (önceki 10, fark +7 → «▲ %70.0»). Ciro rozeti artık sunucu özetinden gelmez: bu dosyada istemci verisi
// bu dönem ₺1.500, önceki dönem ₺1.000 → «▲ %50.0»; özetin ciro alanı (ciro 9.999 / önceki 1) bilerek başka sayı verir.
const OZET: NonNullable<Props['summaryData']> = {
  orders: { count: 17, prevCount: 10, delta: 7 },
  revenue: { total: 9999, prev: 1, delta: 9998 },
  leads: { total: 0, new30: 0 },
  inventory: { total: 0, lowStock: 0 },
  delivered: 0,
};

const BU_DONEM = new Date(2026, 10, 20, 12).toISOString();
const ONCEKI_DONEM = new Date(2026, 9, 20, 12).toISOString();
const VARSAYILAN_SIPARISLER = [
  { id: 'a', totalPrice: 900, createdAt: BU_DONEM }, { id: 'b', totalPrice: 400, createdAt: ONCEKI_DONEM },
] as unknown as Props['orders'];
const VARSAYILAN_FATURALAR = [
  { yon: 'giden', tutar: 600, tarih: BU_DONEM }, { yon: 'giden', tutar: 600, tarih: ONCEKI_DONEM },
];

function ac(dateRange: Props['dateRange'], orders: Props['orders'] = VARSAYILAN_SIPARISLER) {
  const bos = () => {};
  const p: Props = {
    currentLanguage: 'tr', currentT: {}, dashT: DASH_T, activeTab: 'dashboard', darkMode: false,
    kpiCurrency: 'TRY', setKpiCurrency: bos,
    orders, leads: [], inventory: [], shipments: [], filteredOrders: [], filteredLeads: [],
    exchangeRates: null, user: null, toast: bos, fmtKpi: v => String(v), setActiveTab: bos, canAccess: () => true,
    summaryData: OZET, monthlyTarget: 0, dateRange, setDateRange: bos, dashClock: SIMDI,
    dashVergiDeadlines: [], recentlyViewed: [], setRecentlyViewed: bos, quickNote: '', handleQuickNoteChange: bos,
    shipmentsExpanded: false, setShipmentsExpanded: bos, isEditingTarget: false, setIsEditingTarget: bos,
    targetDraft: '', setTargetDraft: bos, saveMonthlyTarget: bos, priceOverrides: [], leaveRequests: [],
    p528Dismissed: new Set<string>(), setP528Dismissed: bos, p595Tasks: [], p595ShowForm: false, setP595ShowForm: bos,
    p595Draft: { title: '', dueDate: '', assignedTo: '', module: '', priority: 'Orta' }, setP595Draft: bos,
    setSelectedLead: bos, setCrmTab: bos, setSelectedOrder: bos, setShowOverduePanel: bos, setGlobalSearchOpen: bos,
  };
  render(<DashboardPage {...p} />);
  const siparisKarti = screen.getByText('Toplam Sipariş').closest('button');
  if (!siparisKarti) throw new Error('«Toplam Sipariş» kartı bulunamadı');
  return {
    siparisRozeti: within(siparisKarti).queryByText('▲ %70.0'),
    ciroRozeti: screen.queryByText('▲ %50.0'),
  };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(SIMDI);
  mikro.faturalar = VARSAYILAN_FATURALAR; mikro.hazir = true;
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe('Pano — «Toplam Sipariş» değişim rozeti yalnız varsayılan (son 30 gün) aralıkta', () => {
  it('varsayılan aralık: sipariş rozeti de ciro rozeti de görünür', () => {
    const { siparisRozeti, ciroRozeti } = ac(VARSAYILAN);
    expect(siparisRozeti).not.toBeNull();
    expect(ciroRozeti).not.toBeNull();
  });

  it('başka aralık (yıl başından bugüne): 30 günlük sipariş rozeti çizilmez; ciro rozeti de (eskisi gibi) çizilmez', () => {
    const { siparisRozeti, ciroRozeti } = ac(YIL_BASI);
    expect(siparisRozeti).toBeNull();
    expect(ciroRozeti).toBeNull();
  });
});

describe('Pano — ciro rozeti kartla aynı kümeden (O4-B2)', () => {
  it('Mikro faturalı veri: rozet = panoCirosu(siparişler + giden faturalar) bu dönem / önceki dönem; sunucu özetindeki sayı kullanılmaz', () => {
    const { ciroRozeti } = ac(VARSAYILAN);
    expect(ciroRozeti).not.toBeNull();   // (900 + 600) / (400 + 600) → ▲ %50.0
    expect(screen.queryByText(/%99/)).toBeNull();
  });

  it('önceki dönem eksik (tarihsiz sipariş) → rozet çizilmez', () => {
    const orders = [...VARSAYILAN_SIPARISLER, { id: 'c', totalPrice: 50 }] as unknown as Props['orders'];
    expect(ac(VARSAYILAN, orders).ciroRozeti).toBeNull();
  });

  it('Mikro faturaları henüz tam gelmediyse (koleksiyon hazır değil) → rozet çizilmez', () => {
    mikro.hazir = false;
    expect(ac(VARSAYILAN).ciroRozeti).toBeNull();
  });

  it('önceki dönem cirosu 0 → yüzde basılmaz', () => {
    mikro.faturalar = [];
    const orders = [{ id: 'a', totalPrice: 900, createdAt: BU_DONEM }] as unknown as Props['orders'];
    const { ciroRozeti } = ac(VARSAYILAN, orders);
    expect(ciroRozeti).toBeNull();
    const ciroKarti = screen.getByText('Toplam Gelir').closest('.apple-card');
    if (!(ciroKarti instanceof HTMLElement)) throw new Error('ciro kartı yok');
    expect(within(ciroKarti).queryByText(/[▲▼]/)).toBeNull();   // özetteki ciro farkı (₺9.998) mutlak değişim olarak da basılmaz
  });
});
