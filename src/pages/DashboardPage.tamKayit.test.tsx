/**
 * DashboardPage.tamKayit.test.tsx — KARAKTERİZASYON: Pano «İş Akışı Görevleri» listesinin görev sıralaması TAM kayıtlarla BUGÜNKÜ sırası
 * (şartname `.wf/SARTNAME-eksik-alan-cokmeleri.md` §5, kapsam tablosu #1). Ürün kodu değişmeden yeşil.
 *
 * ÖNEMLİ: bugünkü öncelik anahtarı `pOrder[öncelik] || 3`: Kritik (0) YANLIŞLIKLA 3 olur ve Düşük ile aynı sıraya düşer (listenin SONUNA, tarihe göre).
 * Bu testin Kritik beklentisi BUGÜNKÜ hâldir; sonraki parça (K5, `?? 4`) bunu bilinçli güncelleyecek.
 * GERÇEK `DashboardPage` çizilir (düzenek: `DashboardPage.siparisRozeti.test.tsx`; `p595Tasks` niteliği).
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

const gorev = (id: string, title: string, priority: string, dueDate: string, done = false): Gorev =>
  ({ id, title, priority, dueDate, assignedTo: 'Örnek A', module: 'CRM', done }) as unknown as Gorev;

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

const GOREVLER = [
  gorev('1', 'Görev Kritik', 'Kritik', '2026-12-20'),
  gorev('2', 'Görev Yüksek', 'Yüksek', '2026-12-18'),
  gorev('3', 'Görev Orta Geç', 'Orta', '2026-12-15'),
  gorev('4', 'Görev Orta Erken', 'Orta', '2026-12-10'),
  gorev('5', 'Görev Düşük', 'Düşük', '2026-12-05'),
  gorev('6', 'Görev Orta Gecikmiş', 'Orta', '2026-12-01'),
  gorev('7', 'Görev Tamamlanmış', 'Yüksek', '2026-12-02', true),
];

describe('Pano iş akışı görevleri sıralaması (#1) — bugünkü davranış', () => {
  it('K5 (bilinçli güncelleme): Kritik en üstte, sonra Yüksek, Orta (tarihe göre), Düşük; tamamlanmış görev listede yok', () => {
    ac(GOREVLER);
    expect(basliklar()).toEqual(['Görev Kritik', 'Görev Yüksek', 'Görev Orta Gecikmiş', 'Görev Orta Erken', 'Görev Orta Geç', 'Görev Düşük']);
  });
  it('bugünkü davranış: öncelik rozeti metni ve gecikmiş görevin tarihi kırmızı yazılır', () => {
    ac(GOREVLER);
    const gecikmis = screen.getByText('Görev Orta Gecikmiş').closest('div.flex-1')?.parentElement as HTMLElement;
    expect(gecikmis.textContent).toContain('Orta');
    expect(gecikmis.querySelector('span.text-red-500')?.textContent).toContain('2026-12-01');
    const kritik = screen.getByText('Görev Kritik').closest('div.flex-1')?.parentElement as HTMLElement;
    expect(kritik.textContent).toContain('Kritik');
    expect(kritik.querySelector('span.text-red-500')).toBeNull();
  });
  it('bugünkü davranış: tek öncelik düzeyinde yalnız tarihe göre artan', () => {
    ac([gorev('a', 'Görev B', 'Orta', '2026-12-12'), gorev('b', 'Görev A', 'Orta', '2026-12-09'), gorev('c', 'Görev C', 'Orta', '2026-12-30')]);
    expect(basliklar()).toEqual(['Görev A', 'Görev B', 'Görev C']);
  });
});
