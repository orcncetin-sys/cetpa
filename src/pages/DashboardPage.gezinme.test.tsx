// @vitest-environment jsdom
/**
 * DashboardPage.gezinme.test.tsx — rolün açamadığı sekmeye götüren tıklanabilir öğe panoda ÇİZİLMEZ.
 *
 * Değişmez: hiçbir tıklama açılamayan sekmeye gitmez, açılabilen hiçbir nokta da kaybolmaz ya da çoğalmaz. Pano BÜTÜN bölümleri
 * çizdiren veriyle kurulur, `main` içindeki HER tıklanabilir öğeye basılır ve `setActiveTab` çağrıları hedef başına SAYILIR.
 * GERÇEK `DashboardPage`, `EBelgeDurumKarti`, `SonSenkronRozeti` ve `DashboardAnalysis` çizilir; yalnız ağ, veritabanı, yapay zekâ
 * ve onay penceresi sahtedir. `canAccess` rol koşularında gerçek sekme tablosundan, App.tsx kuralıyla kurulur.
 */
import React from 'react';
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, cleanup, screen, fireEvent, within, act } from '@testing-library/react';

vi.mock('../firebase', () => ({
  db: {}, storage: {},
  auth: { currentUser: null, onAuthStateChanged: () => () => {} },
}));
vi.mock('../lib/dbClient', async (asil) => {
  const a = await asil<typeof import('../lib/dbClient')>();
  const yaz = () => Promise.resolve();
  return {
    ...a,
    isCollectionReady: () => true,
    collection: () => ({}), doc: () => ({}),
    addDoc: vi.fn(yaz), updateDoc: vi.fn(yaz), deleteDoc: vi.fn(yaz), setDoc: vi.fn(yaz),
    // Yalnız son senkron rozeti dinler: iki saat önceki bir gece işi satırı.
    onSnapshot: vi.fn((_s: unknown, geri: (s: { docs: Array<{ data: () => unknown }> }) => void) => {
      geri({ docs: [{ data: () => ({ timestamp: new Date(Date.now() - 2 * 3_600_000).toISOString(), operation: 'ornek-islem', success: true }) }] });
      return () => {};
    }),
  };
});
vi.mock('../hooks/useMikroFaturalar', async (asil) => {
  const a = await asil<typeof import('../hooks/useMikroFaturalar')>();
  return { ...a, useMikroFaturalar: () => [] };
});
vi.mock('../hooks/useMikroSiparisler', async (asil) => {
  const a = await asil<typeof import('../hooks/useMikroSiparisler')>();
  return { ...a, useMikroSiparisler: () => [] };
});
vi.mock('../services/authFetch', () => ({
  authFetch: () => Promise.resolve({
    ok: true,
    json: () => Promise.resolve({ success: true, durumSorgu: null, gelen: null, eIrsaliyeGiden: null, eIrsaliyeGelen: null }),
  }),
}));
vi.mock('../services/geminiService', () => ({ analyzeDashboard: () => Promise.resolve('örnek çözümleme') }));
vi.mock('../lib/confirm', () => ({ confirmDelete: () => Promise.resolve(false) }));

import DashboardPage from './DashboardPage';
import { TAB_PERMISSIONS } from '../lib/sekmeYetkileri';
import { STAFF_ROLES, type AppRole } from '../lib/rbac';
import { useAppStore } from '../store/appStore';
import { UserRole } from '../types';
import { dc } from '../i18n/dashboard';
import { oc } from '../i18n/ortak';

type Props = React.ComponentProps<typeof DashboardPage>;
type Izin = Props['canAccess'];

// «Şimdi» sabit: 2026-12-08. Yalnız Date sahte; zamanlayıcılar gerçek.
const SIMDI = new Date(2026, 11, 8, 10, 0, 0);
const ARALIK = { startDate: '2026-11-08', endDate: '2026-12-08' };
const M = dc('tr');
const O = oc('tr');

const DASH_T = {
  subtitle: 'Genel Özet', total_orders: 'Toplam Sipariş', pending: 'bekliyor', active_leads: 'Aktif Müşteri Adayı', total: 'toplam',
  inventory_label: 'Envanter', low_stock: 'düşük stok', total_revenue: 'Toplam Gelir', quick_access: 'Hızlı Erişim',
  new_order: 'Yeni Sipariş', reports: 'Raporlar', recent_orders: 'Son Siparişler', see_all: 'Tümü →', no_orders: 'Henüz sipariş yok',
  low_stock_alert: 'Düşük Stok Uyarısı', inventory_link: 'Envanter →', units: 'adet', all_in_stock: 'Tüm ürünler yeterli stokta',
  lead_summary: 'Müşteri Adayı Hattı Özeti',
  lead_labels: { New: 'Yeni', Contacted: 'İletişimde', Qualified: 'Nitelikli', Proposal: 'Teklif', Negotiation: 'Müzakere', 'Closed Won': 'Kazanıldı' },
};
const OZET: NonNullable<Props['summaryData']> = {
  orders: { count: 2, prevCount: 1, delta: 1 }, revenue: { total: 3000, prev: 1000, delta: 2000 },
  leads: { total: 1, new30: 1 }, inventory: { total: 1, lowStock: 1 }, delivered: 0,
};

// Açıkça uydurma fikstür.
const SIPARISLER = [
  { id: 's1', customerName: 'Örnek Alıcı', status: 'Pending', totalPrice: 1000, createdAt: '2026-12-02', syncedAt: '2026-12-02', lineItems: [] },
  { id: 's2', customerName: 'Deneme Alıcı', status: 'Processing', totalPrice: 2000, createdAt: '2026-12-03', syncedAt: '2026-12-03', lineItems: [] },
] as unknown as Props['orders'];
const ADAYLAR = [
  {
    id: 'a1', name: 'Uydurma Aday', company: 'ornek.test', status: 'Contacted', createdAt: '2026-10-01', updatedAt: '2026-10-01',
    nextFollowUpDate: '2026-12-10',
  },
] as unknown as Props['leads'];
const STOK = [
  { id: 'u1', name: 'Örnek Ürün', sku: 'ORNEK-1', stockLevel: 1, lowStockThreshold: 5 },
] as unknown as Props['inventory'];
const SEVKIYATLAR = [{ id: 'sv1', status: 'In Transit', customerName: 'Örnek Alıcı' }] as unknown as Props['shipments'];
const GOREVLER: Props['p595Tasks'] = [
  { id: 'g1', title: 'Açık görev', priority: 'Orta', dueDate: '2026-12-09', assignedTo: '', module: '', done: false },
  { id: 'g2', title: 'Biten görev', priority: 'Orta', dueDate: '2026-12-01', assignedTo: '', module: '', done: true },
];
const SON_GORULENLER: Props['recentlyViewed'] = [
  { type: 'order', id: 's1', label: 'SIP-1 — Örnek Alıcı', tab: 'orders' },
  { type: 'lead', id: 'a1', label: 'Aday kısayolu', tab: 'crm' },
];

/** App.tsx `hasFullAccess('orders')` kuralı: «Yeni Sipariş» prop'u yalnız tam yetkili role verilir (salt okunur küme SAYILMAZ). */
const siparisAcabilir = (rol: UserRole) => TAB_PERMISSIONS.orders.full.includes(rol);

function ac(canAccess: Izin, rol: UserRole = UserRole.Admin, ek: Partial<Props> = {}) {
  useAppStore.setState({ userRole: rol });
  const setActiveTab = vi.fn<(tab: string) => void>();
  const bos = () => {};
  const onYeniSiparis = vi.fn<() => void>();
  const p: Props = {
    currentLanguage: 'tr', currentT: {}, dashT: DASH_T, activeTab: 'dashboard', darkMode: false,
    kpiCurrency: 'TRY', setKpiCurrency: bos,
    orders: SIPARISLER, leads: ADAYLAR, inventory: STOK, shipments: SEVKIYATLAR, filteredOrders: SIPARISLER, filteredLeads: ADAYLAR,
    exchangeRates: null, user: null, toast: bos, fmtKpi: v => String(v), setActiveTab, canAccess,
    summaryData: OZET, monthlyTarget: 5000, dateRange: ARALIK, setDateRange: bos, dashClock: SIMDI,
    dashVergiDeadlines: [{ id: 'v1', vergiTuru: 'KDV', sonTarih: '2026-12-10', durum: 'Bekliyor' }],
    recentlyViewed: SON_GORULENLER, setRecentlyViewed: bos, quickNote: '', handleQuickNoteChange: bos,
    shipmentsExpanded: true, setShipmentsExpanded: bos, isEditingTarget: false, setIsEditingTarget: bos,
    targetDraft: '', setTargetDraft: bos, saveMonthlyTarget: bos, priceOverrides: [], leaveRequests: [],
    p528Dismissed: new Set<string>(), setP528Dismissed: bos, p595Tasks: GOREVLER, p595ShowForm: true, setP595ShowForm: bos,
    p595Draft: { title: 'Yeni görev', dueDate: '', assignedTo: '', module: '', priority: 'Orta' }, setP595Draft: bos,
    setSelectedLead: bos, setCrmTab: bos, setSelectedOrder: bos, setShowOverduePanel: bos, setGlobalSearchOpen: bos,
    onYeniSiparis: siparisAcabilir(rol) ? onYeniSiparis : undefined,
    ...ek,
  };
  render(<main><DashboardPage {...p} /></main>);
  return { setActiveTab, onYeniSiparis, main: screen.getByRole('main') };
}
/** Panoyu çizer ve eşzamansız yüklemeleri (E-Belge özeti) oturtur. */
async function otur(canAccess: Izin, rol?: UserRole, ek?: Partial<Props>) {
  const s = ac(canAccess, rol, ek);
  await act(async () => {});
  return s;
}

const HEDEFLER = [
  'orders', 'crm', 'reports', 'inventory', 'lojistik', 'muhasebe', 'vergi', 'bakim', 'settings', 'kalite', 'hukuk', 'proje',
  'satin-alma', 'ebelge',
] as const;
type Sayim = Record<string, number>;

/** TABAN TABLO: her şey açıkken hedef başına tıklama sayısı. Açılabilen hiçbir nokta kaybolmaz ya da çoğalmaz. */
const TABAN: Sayim = {
  orders: 10, crm: 9, reports: 5, inventory: 6, lojistik: 3, muhasebe: 2, vergi: 2, bakim: 1, settings: 1, kalite: 1, hukuk: 1,
  proje: 1, 'satin-alma': 1, ebelge: 1,
};
const suz = (izin: Izin): Sayim => Object.fromEntries(Object.entries(TABAN).filter(([hedef]) => izin(hedef)));

/** Her şey çizilsin ya da çizilmesin, DAİMA ekranda olması gereken bilgi bölümleri. */
function bolumlerCizildi() {
  for (const baslik of [
    O.siparis_durumu, M.bugunun_ajandasi, DASH_T.recent_orders, DASH_T.low_stock_alert, DASH_T.lead_summary, M._7_gunluk_takip_plani,
    O.en_yuksek_cirolu_musteriler, M.sevkiyat_durumu, M.gorevler_hatirlaticilar, M._6_aylik_ciro_trendi,
  ]) expect(screen.getByRole('heading', { name: baslik }), baslik).toBeTruthy();
  for (const metin of [DASH_T.total_orders, M._7_gunluk_ciro, M.ort_siparis_degeri, M.yaklasan_vergi_tarihleri, M.stok_degeri_ozeti]) {
    expect(screen.getByText(metin), metin).toBeTruthy();
  }
  expect(screen.getByText(/Mikro senkron:/)).toBeTruthy();
}

const tiklanabilirler = (kok: HTMLElement) => Array.from(kok.querySelectorAll<HTMLElement>('button, a, [role="button"]'));

/** `main` içindeki her tıklanabilir öğeye bir kez basar; hedef başına `setActiveTab` sayısı ve «Yeni Sipariş» çağrı sayısı. */
async function hepsineBas(s: Awaited<ReturnType<typeof otur>>): Promise<{ sayim: Sayim; yeni: number }> {
  s.setActiveTab.mockClear();
  s.onYeniSiparis.mockClear();
  for (const oge of tiklanabilirler(s.main)) fireEvent.click(oge);
  await act(async () => {});
  const sayim: Sayim = {};
  for (const [hedef] of s.setActiveTab.mock.calls) sayim[hedef] = (sayim[hedef] ?? Number(false)) + 1;
  return { sayim, yeni: s.onYeniSiparis.mock.calls.length };
}

/** `main` içindeki her öğede Enter: klavyeyle ulaşılan hedefler (tıklaması kalkıp `onKeyDown`'u kalan öğe de yakalanır). */
function klavyeHedefleri(s: Awaited<ReturnType<typeof otur>>): string[] {
  s.setActiveTab.mockClear();
  for (const oge of Array.from(s.main.querySelectorAll('*'))) fireEvent.keyDown(oge, { key: 'Enter' });
  return [...new Set(s.setActiveTab.mock.calls.map(c => c[0]))];
}

async function kos(canAccess: Izin, rol?: UserRole) {
  const s = await otur(canAccess, rol);
  bolumlerCizildi();
  const klavye = klavyeHedefleri(s);
  const { sayim: tik, yeni } = await hepsineBas(s);
  return { tik, klavye, yeni };
}
/** İki klavye ikizinin (7 günlük ciro, ortalama sipariş değeri) tek hedefi. */
const klavyeBeklenen = (izin: Izin) => (izin('reports') ? ['reports'] : []);

/** App.tsx `canAccess` kuralı: tabloda satır yoksa izin, varsa tam ∪ salt okunur. */
const rolIzni = (rol: UserRole): Izin => tab => {
  const izin = TAB_PERMISSIONS[tab];
  if (!izin) return true;
  return izin.full.includes(rol) || izin.readonly.includes(rol);
};
function enumRolu(rol: AppRole): UserRole {
  const u = Object.values(UserRole).find(d => d === rol);
  if (u === undefined) throw new Error(`rol tanımsız: ${rol}`);
  return u;
}
const hepsiAcik: Izin = () => true;
const hepsiKapali: Izin = () => false;

const siparisDurumuKarti = () => {
  const kart = screen.getByRole('heading', { name: O.siparis_durumu }).closest<HTMLElement>('div.rounded-2xl');
  if (!kart) throw new Error('Sipariş Durumu kartı yok');
  return kart;
};
/** Dört sütunlu `gap-3` ızgaraları: 7 günlük şerit, modül ızgarası, hızlı erişim, stok değeri. */
const izgaralar = (main: HTMLElement) => Array.from(main.querySelectorAll('div.grid.sm\\:grid-cols-4.gap-3'));
const modulIzgarasi = () => screen.queryByText(M.bakim, { selector: 'span' })?.closest('div.grid') ?? null;

beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(SIMDI); });
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  useAppStore.setState(useAppStore.getInitialState(), true);
});

describe('Pano gezinmesi — taban tablo', () => {
  it('her sekme açıkken hedef başına tıklama sayısı sabittir; on dört hedefin her biri en az bir kez çağrılır', async () => {
    const s = await otur(hepsiAcik);
    bolumlerCizildi();
    expect(screen.getByRole('heading', { name: DASH_T.quick_access })).toBeTruthy();
    expect(screen.getByRole('heading', { name: M.son_goruntulenenler })).toBeTruthy();
    expect(screen.getByRole('button', { name: /E-Belge/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Mikro senkron:/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: M.tum_sevkiyatlar })).toBeTruthy();
    expect(izgaralar(s.main)).toHaveLength(4);
    // Tıklama sayısı ipucu ve oku görmez: açılabilen kutuda ikisi de yerinde durur.
    expect(within(s.main).getAllByText(O.detaya_git)).toHaveLength(4);
    expect(s.main.querySelectorAll('.lucide-chevron-right')).toHaveLength(13);
    expect(klavyeHedefleri(s)).toEqual(['reports']);
    const { sayim, yeni } = await hepsineBas(s);
    expect(Object.keys(sayim).sort()).toEqual([...HEDEFLER].sort());
    expect(sayim).toEqual(TABAN);
    expect(yeni).toBe(1);
  });
});

describe('Pano gezinmesi — her iç rol yalnız açabildiği sekmeye gider', () => {
  it.each(STAFF_ROLES)('%s', async (ad) => {
    const rol = enumRolu(ad);
    const izin = rolIzni(rol);
    const { tik, klavye, yeni } = await kos(izin, rol);
    expect(tik).toEqual(suz(izin));
    expect(yeni).toBe([UserRole.Admin, UserRole.Manager, UserRole.Sales].includes(rol) ? 1 : 0);
    expect(klavye).toEqual(klavyeBeklenen(izin));
  });
});

describe('Pano gezinmesi — tek sekme kapalı: yalnız o hedef kaybolur', () => {
  it.each(HEDEFLER)('%s', async (kapali) => {
    const izin: Izin = t => t !== kapali;
    const { tik, klavye, yeni } = await kos(izin);
    expect(tik).toEqual(suz(izin));
    expect(yeni).toBe(kapali === 'orders' ? 0 : 1);
    expect(klavye).toEqual(klavyeBeklenen(izin));
  });
});

describe('Pano gezinmesi — modül kartlarından yalnız biri açık: ızgaranın kabı çizilir', () => {
  it.each(['ebelge', 'muhasebe', 'vergi', 'bakim'])('%s', async (tek) => {
    const izin: Izin = t => t === tek;
    const s = await otur(izin);
    expect(izgaralar(s.main).filter(g => g.childElementCount === 1 && /E-Belge|Kasa|Vergi|Bakım/.test(g.textContent ?? ''))).toHaveLength(1);
    expect(await hepsineBas(s)).toEqual({ sayim: suz(izin), yeni: 0 });
  });
});

describe('Pano gezinmesi — hiçbir sekme açılamıyor', () => {
  it('hiç çağrı yok; gezinme izi taşıyan öğe ve yalnız gezinme bölümü yok', async () => {
    const s = await otur(hepsiKapali);
    bolumlerCizildi();
    expect(within(s.main).queryAllByText(O.detaya_git)).toHaveLength(0);
    for (const secici of ['.cursor-pointer', '[role="button"]', '[tabindex]', '.lucide-chevron-right']) {
      expect(s.main.querySelectorAll(secici), secici).toHaveLength(0);
    }
    for (const baslik of [M.siparisler_ekranina_git, M.envanter_ekranina_git]) expect(screen.queryByTitle(baslik)).toBeNull();
    expect(screen.queryByRole('heading', { name: DASH_T.quick_access })).toBeNull();
    expect(screen.queryByRole('heading', { name: M.son_goruntulenenler })).toBeNull();
    expect(screen.queryByText('Aday kısayolu')).toBeNull();
    expect(modulIzgarasi()).toBeNull();
    expect(izgaralar(s.main)).toHaveLength(2);
    expect(izgaralar(s.main).filter(g => g.childElementCount === 0)).toHaveLength(0);
    expect(klavyeHedefleri(s)).toEqual([]);
    expect(await hepsineBas(s)).toEqual({ sayim: {}, yeni: 0 });
    // Tıklanabilir GÖRÜNMEYEN öğe de tıklanınca gezinmemeli: kapalı kutuda `onClick` kalırsa düz görünen kutu yine sekme değiştirirdi.
    for (const oge of Array.from(s.main.querySelectorAll('*'))) fireEvent.click(oge);
    await act(async () => {});
    expect(s.setActiveTab).not.toHaveBeenCalled();
    expect(s.onYeniSiparis).not.toHaveBeenCalled();
  });

  it('bilgi aynen görünür ve tıklanabilir biçim taşımaz', async () => {
    const s = await otur(hepsiKapali);
    const kart = siparisDurumuKarti();
    for (const durum of ['Bekliyor', 'Hazırlanıyor']) {
      expect(within(kart).getByText(durum).parentElement?.textContent).toBe(`${durum}1`);
    }
    expect(screen.getByText(DASH_T.total_orders).parentElement?.textContent).toContain('2');
    const bilgiler = [
      DASH_T.total_orders, DASH_T.active_leads, DASH_T.inventory_label, M._7_gunluk_ciro, M.bekleyen_siparis, O.dusuk_stok,
      M.bugun_kargolandi, M.ort_siparis_degeri, M.teslimat_orani, M.musteri_donusumu, M.tekrar_eden_alici,
      'Kargoya ver: Deneme Alıcı', 'Hareketsiz: Uydurma Aday', 'Düşük stok: Örnek Ürün', 'Örnek Ürün', 'ornek.test', 'Hazırlanıyor',
      /Mikro senkron:/,
    ];
    const vaat = (sinif: string) => sinif === 'group' || sinif === 'cursor-pointer' || sinif.startsWith('hover:') || sinif.startsWith('group-hover:');
    for (const bilgi of bilgiler) {
      const ogeler = within(s.main).getAllByText(bilgi);
      for (const oge of ogeler) {
        for (let d: Element | null = oge; d && d !== s.main; d = d.parentElement) {
          expect(['BUTTON', 'A'], `${String(bilgi)} → ${d.tagName}`).not.toContain(d.tagName);
          expect(Array.from(d.classList).filter(vaat), String(bilgi)).toEqual([]);
        }
      }
    }
  });
});

describe('Pano gezinmesi — bilgi kutusunun iki biçimi', () => {
  it('tıklanamaz kutu açık kutunun sınıflarından yalnız tıklama vaadini bırakır; açık kutu gezinme ipucunu taşır', async () => {
    const metinler = [
      DASH_T.total_orders, DASH_T.active_leads, DASH_T.inventory_label, M._7_gunluk_ciro, M.bekleyen_siparis, O.dusuk_stok,
      M.bugun_kargolandi, M.ort_siparis_degeri, M.teslimat_orani, M.musteri_donusumu, M.tekrar_eden_alici, 'Bekliyor',
      'Hazırlanıyor', 'Kargoya ver: Deneme Alıcı', 'Hareketsiz: Uydurma Aday', 'Düşük stok: Örnek Ürün', 'Örnek Alıcı',
      'Örnek Ürün', 'ornek.test', /Mikro senkron:/,
    ];
    const vaat = (sinif: string) => sinif === 'group' || sinif === 'cursor-pointer' || sinif.startsWith('hover:') || sinif.startsWith('group-hover:');

    const acik = await otur(hepsiAcik);
    expect(screen.getAllByTitle(M.siparisler_ekranina_git)).toHaveLength(2);
    expect(screen.getAllByTitle(M.envanter_ekranina_git)).toHaveLength(1);
    // Her metnin her geçişi için: kutuya kaç üst öğede varıldığı ve kutunun sınıfları (kutu dışındaki geçiş: null).
    const kutular = metinler.map(metin => within(acik.main).getAllByText(metin).map(oge => {
      const kutu = oge.closest('button, [role="button"]');
      if (!kutu) return null;
      let derinlik = 0;
      for (let d: Element | null = oge; d && d !== kutu; d = d.parentElement) derinlik += 1;
      return { derinlik, siniflar: Array.from(kutu.classList) };
    }));
    cleanup();

    const kapali = await otur(hepsiKapali);
    metinler.forEach((metin, i) => {
      const ogeler = within(kapali.main).getAllByText(metin);
      expect(ogeler, String(metin)).toHaveLength(kutular[i].length);
      expect(kutular[i].some(k => k !== null), `${String(metin)} açıkken bir kutuda`).toBe(true);
      kutular[i].forEach((kutu, j) => {
        if (!kutu) return;
        let d: Element | null = ogeler[j];
        for (let n = 0; n < kutu.derinlik; n += 1) d = d?.parentElement ?? null;
        expect(d?.tagName, String(metin)).toBe('DIV');
        expect(Array.from(d?.classList ?? []), String(metin)).toEqual(kutu.siniflar.filter(s => !vaat(s)));
      });
    });
  });
});

describe('Pano gezinmesi — ölçülen örnekler', () => {
  it('Lojistik: «Sipariş Durumu» sayıları görünür, kartta HİÇ düğme yok', async () => {
    await otur(rolIzni(UserRole.Logistics), UserRole.Logistics);
    const kart = siparisDurumuKarti();
    expect(within(kart).getByText('Bekliyor').parentElement?.textContent).toBe('Bekliyor1');
    expect(within(kart).queryAllByRole('button')).toHaveLength(0);
  });

  it('Lojistik: `onDurumAc` verilmiş olsa da durum etiketi düğme değildir ve çağrılmaz', async () => {
    const onDurumAc = vi.fn<(d: string) => void>();
    const s = await otur(rolIzni(UserRole.Logistics), UserRole.Logistics, { onDurumAc });
    const kart = siparisDurumuKarti();
    expect(within(kart).queryAllByRole('button')).toHaveLength(0);
    fireEvent.click(within(kart).getByText('Bekliyor'));
    expect(onDurumAc).not.toHaveBeenCalled();
    expect(s.setActiveTab).not.toHaveBeenCalled();
  });

  it('Yönetici: aynı kartta «Tümünü gör» var ve sipariş sekmesini açar', async () => {
    const s = await otur(rolIzni(UserRole.Admin), UserRole.Admin);
    fireEvent.click(within(siparisDurumuKarti()).getByRole('button', { name: M.tumunu_gor_2 }));
    expect(s.setActiveTab.mock.calls).toEqual([['orders']]);
  });

  it.each([UserRole.HR, UserRole.Sales])('%s: modül ızgarasının kabı yok', async (rol) => {
    const s = await otur(rolIzni(rol), rol);
    expect(modulIzgarasi()).toBeNull();
    expect(screen.queryByText(M.kasa, { selector: 'span' })).toBeNull();
    expect(izgaralar(s.main)).toHaveLength(3);
    expect(izgaralar(s.main).filter(g => g.childElementCount === 0)).toHaveLength(0);
  });

  it.each([UserRole.Logistics, UserRole.Purchasing])('%s: modül ızgarasında yalnız BAKIM', async (rol) => {
    await otur(rolIzni(rol), rol);
    const izgara = modulIzgarasi();
    expect(izgara?.childElementCount).toBe(1);
    expect(izgara?.textContent).toContain(M.ekipman_bakimi);
  });

  it('son senkron rozeti: Yönetici için düğmedir (ayarlar), Lojistik için görünür ama düğme değildir', async () => {
    const s = await otur(rolIzni(UserRole.Admin), UserRole.Admin);
    fireEvent.click(screen.getByRole('button', { name: /Mikro senkron:/ }));
    expect(s.setActiveTab.mock.calls).toEqual([['settings']]);
    cleanup();
    await otur(rolIzni(UserRole.Logistics), UserRole.Logistics);
    expect(screen.getByText(/Mikro senkron:/).closest('button')).toBeNull();
  });
});

describe('Pano gezinmesi — «Yeni Sipariş» ve durum etiketi', () => {
  const yeniSiparisDugmesi = (main: HTMLElement) => within(main).queryByRole('button', { name: DASH_T.new_order });

  it('«Yeni Sipariş» yalnız `onYeniSiparis` çağırır, sekme değiştirmez', async () => {
    const s = await otur(hepsiAcik);
    const dugme = yeniSiparisDugmesi(s.main);
    expect(dugme).not.toBeNull();
    fireEvent.click(dugme as HTMLElement);
    expect(s.onYeniSiparis.mock.calls).toEqual([[]]);
    expect(s.setActiveTab).not.toHaveBeenCalled();
  });

  it('her sekme açıkken prop verilmezse «Yeni Sipariş» öğesi yok', async () => {
    const s = await otur(hepsiAcik, undefined, { onYeniSiparis: undefined });
    expect(screen.getByRole('heading', { name: DASH_T.quick_access })).toBeTruthy();
    expect(yeniSiparisDugmesi(s.main)).toBeNull();
  });

  it.each([['Bekliyor', 'Pending'], ['Hazırlanıyor', 'Processing']])(
    'durum etiketi «%s»: `onDurumAc` verilmişse o durumla çağrılır, `setActiveTab` çağrılmaz',
    async (etiket, durum) => {
      const onDurumAc = vi.fn<(d: string) => void>();
      const s = await otur(hepsiAcik, undefined, { onDurumAc });
      fireEvent.click(within(siparisDurumuKarti()).getByRole('button', { name: new RegExp(`^${etiket}`) }));
      expect(onDurumAc.mock.calls).toEqual([[durum]]);
      expect(s.setActiveTab).not.toHaveBeenCalled();
    },
  );

  it('durum etiketi: `onDurumAc` verilmemişse sipariş sekmesi süzgeçsiz açılır', async () => {
    const s = await otur(hepsiAcik);
    fireEvent.click(within(siparisDurumuKarti()).getByRole('button', { name: /^Bekliyor/ }));
    expect(s.setActiveTab.mock.calls).toEqual([['orders']]);
  });

  it('«Tümünü gör» `onDurumAc` verilmiş olsa da süzgeçsiz açar', async () => {
    const onDurumAc = vi.fn<(d: string) => void>();
    const s = await otur(hepsiAcik, undefined, { onDurumAc });
    fireEvent.click(within(siparisDurumuKarti()).getByRole('button', { name: M.tumunu_gor_2 }));
    expect(s.setActiveTab.mock.calls).toEqual([['orders']]);
    expect(onDurumAc).not.toHaveBeenCalled();
  });
});
