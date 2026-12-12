/**
 * DashboardPage.eksikAlan.test.tsx — Pano «İş Akışı Görevleri»: tarihi ya da önceliği olmayan açık görev ekranı düşürmez, sıralamada sona gider;
 * Kritik görev en üsttedir (şartname `.wf/SARTNAME-eksik-alan-cokmeleri.md` K2, K5; kapsam tablosu #1). GERÇEK `DashboardPage` çizilir
 * (düzenek: `DashboardPage.tamKayit.test.tsx`; `p595Tasks` niteliği). Örnek veri uydurmadır.
 */
import React from 'react';
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, cleanup, screen } from '@testing-library/react';

vi.mock('../firebase', () => ({
  db: {}, storage: {},
  auth: { currentUser: null, onAuthStateChanged: () => () => {} },
}));
vi.mock('../lib/dbClient', async (asil) => {
  const a = await asil<typeof import('../lib/dbClient')>();
  return { ...a, isCollectionReady: () => true };
});
vi.mock('../hooks/useMikroFaturalar', async (asil) => {
  const a = await asil<typeof import('../hooks/useMikroFaturalar')>();
  return { ...a, useMikroFaturalar: () => [] };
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
type Gorev = Props['p595Tasks'][number];

// «Şimdi» sabit: bugün = 2026-12-08. Yalnız Date sahte; zamanlayıcılar gerçek.
const SIMDI = new Date(2026, 11, 8, 10, 0, 0);
const ARALIK = { startDate: '2026-11-08', endDate: '2026-12-08' };

const DASH_T = {
  subtitle: 'Genel Özet', total_orders: 'Toplam Sipariş', pending: 'bekliyor', active_leads: 'Aktif Müşteri Adayı', total: 'toplam',
  inventory_label: 'Envanter', low_stock: 'düşük stok', total_revenue: 'Toplam Gelir', quick_access: 'Hızlı Erişim',
  new_order: 'Yeni Sipariş', reports: 'Raporlar', recent_orders: 'Son Siparişler', see_all: 'Tümü →', no_orders: 'Henüz sipariş yok',
  low_stock_alert: 'Düşük Stok Uyarısı', inventory_link: 'Envanter →', units: 'adet', all_in_stock: 'Tüm ürünler yeterli stokta',
  lead_summary: 'Müşteri Adayı Hattı Özeti',
  lead_labels: { New: 'Yeni', Contacted: 'İletişimde', Qualified: 'Nitelikli', Proposal: 'Teklif', Negotiation: 'Müzakere', 'Closed Won': 'Kazanıldı' },
};
const OZET: NonNullable<Props['summaryData']> = {
  orders: { count: 0, prevCount: 0, delta: 0 }, revenue: { total: 0, prev: 0, delta: 0 },
  leads: { total: 0, new30: 0 }, inventory: { total: 0, lowStock: 0 }, delivered: 0,
};

const gorev = (id: string, title: string, priority?: string, dueDate?: string): Gorev => {
  const g: Record<string, unknown> = { id, title, assignedTo: 'Örnek A', module: 'CRM', done: false };
  if (priority !== undefined) g.priority = priority;
  if (dueDate !== undefined) g.dueDate = dueDate;
  return g as unknown as Gorev;
};
function ac(gorevler: Props['p595Tasks']) {
  const bos = () => {};
  const p: Props = {
    currentLanguage: 'tr', currentT: {}, dashT: DASH_T, activeTab: 'dashboard', darkMode: false,
    kpiCurrency: 'TRY', setKpiCurrency: bos,
    orders: [], leads: [], inventory: [], shipments: [], filteredOrders: [], filteredLeads: [],
    exchangeRates: null, user: null, toast: bos, fmtKpi: v => String(v), setActiveTab: bos, canAccess: () => true,
    summaryData: OZET, monthlyTarget: 0, dateRange: ARALIK, setDateRange: bos, dashClock: SIMDI,
    dashVergiDeadlines: [], recentlyViewed: [], setRecentlyViewed: bos, quickNote: '', handleQuickNoteChange: bos,
    shipmentsExpanded: false, setShipmentsExpanded: bos, isEditingTarget: false, setIsEditingTarget: bos,
    targetDraft: '', setTargetDraft: bos, saveMonthlyTarget: bos, priceOverrides: [], leaveRequests: [],
    p528Dismissed: new Set<string>(), setP528Dismissed: bos, p595Tasks: gorevler, p595ShowForm: false, setP595ShowForm: bos,
    p595Draft: { title: '', dueDate: '', assignedTo: '', module: '', priority: 'Orta' }, setP595Draft: bos,
    setSelectedLead: bos, setCrmTab: bos, setSelectedOrder: bos, setShowOverduePanel: bos, setGlobalSearchOpen: bos,
  };
  return render(<DashboardPage {...p} />);
}

beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(SIMDI); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

/** Açık görev başlıkları, ekran sırasıyla. */
const basliklar = () => Array.from(document.querySelectorAll('p.truncate')).map(p => p.textContent).filter(m => m?.startsWith('Görev'));


describe('Pano iş akışı görevleri: eksik alanlı görev (#1, K5)', () => {
  it('K5: Kritik en üstte; Yüksek, tarihli Orta, tarihsiz Orta, Düşük, önceliksiz görev sırayla', () => {
    ac([
      gorev('1', 'Görev Önceliksiz', undefined, '2026-12-01'),
      gorev('2', 'Görev Düşük', 'Düşük', '2026-12-05'),
      gorev('3', 'Görev Orta Tarihsiz', 'Orta'),
      gorev('4', 'Görev Orta Tarihli', 'Orta', '2026-12-10'),
      gorev('5', 'Görev Yüksek', 'Yüksek', '2026-12-18'),
      gorev('6', 'Görev Kritik', 'Kritik', '2026-12-20'),
    ]);
    expect(basliklar()).toEqual(['Görev Kritik', 'Görev Yüksek', 'Görev Orta Tarihli', 'Görev Orta Tarihsiz', 'Görev Düşük', 'Görev Önceliksiz']);
  });
  it.each([0, 1, 2])('aynı öncelikte tarihsiz görev %i. sırada girilse de ekran düşmez ve görev sonda kalır', konum => {
    const dizi = [gorev('a', 'Görev A', 'Orta', '2026-12-09'), gorev('b', 'Görev B', 'Orta', '2026-12-12')];
    dizi.splice(konum, 0, gorev('c', 'Görev C', 'Orta'));
    ac(dizi);
    expect(basliklar()).toEqual(['Görev A', 'Görev B', 'Görev C']);
  });
  it('bilinmeyen öncelikli görev çökmez, sınıf adına «undefined» yazılmaz', () => {
    ac([gorev('a', 'Görev A', 'Acil', '2026-12-09'), gorev('b', 'Görev B', 'Orta', '2026-12-12')]);
    expect(basliklar()).toEqual(['Görev B', 'Görev A']);
    const kart = screen.getByText('Görev A').closest('div.flex-1')?.parentElement as HTMLElement;
    expect(kart.className).not.toContain('undefined');
  });
});
