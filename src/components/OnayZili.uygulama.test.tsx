// @vitest-environment jsdom
/**
 * OnayZili.uygulama.test.tsx — onay bildirimine zilden basınca olanlar, UYGULAMA düzeyinde (şartname
 * `.wf/SARTNAME-onay-c4-bildirim.md` OE1 / OE2). GERÇEK `App.tsx` çizilir; düzenek `DisRolEkrani.uygulama.test.tsx` kalıbıdır.
 * Sahte olanlar yalnız dış dünya: Firebase kimliği, `fetch`, `EventSource`, zaman. Tembel sayfalar boş çizilir; tek istisna
 * fiyat sayfası yerine konan geri dönüş düğmesidir. Veriler uydurmadır.
 */
import React from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { BrowserRouter } from 'react-router-dom';
import { oc } from '../i18n/ortak';

const UID = 'uid-deneme-1';
// Gerçek App çizilir; yük altında tek açılış saniyeyi bulabilir.
vi.setConfig({ testTimeout: 60_000 });

type SahteYanit = [number, unknown];
const durum = vi.hoisted(() => ({
  kullanici: {
    uid: 'uid-deneme-1', email: 'deneme@ornek.test', displayName: 'Deneme Kullanıcı', photoURL: '', isAnonymous: false,
    emailVerified: true, tenantId: null, providerData: [], getIdToken: async () => 'belirtec-deneme',
  },
  /** `"<YÖNTEM> <yol>"` → kalıcı yanıt. */
  kalici: {} as Record<string, SahteYanit>,
  /** Yanıtı bekletilen yollar; sınama `birak()` ile yanıtlar. */
  askiyaAl: new Set<string>(),
  askida: {} as Record<string, Array<(r: Response) => void>>,
  akisBelgeleri: {} as Record<string, Array<{ id: string; data: unknown }>>,
}));

vi.mock('firebase/auth', () => ({
  getAuth: () => ({ currentUser: durum.kullanici }),
  onAuthStateChanged: (_auth: unknown, cb: (u: unknown) => void) => { queueMicrotask(() => cb(durum.kullanici)); return () => {}; },
  signOut: async () => {}, deleteUser: async () => {}, getRedirectResult: async () => null,
  GoogleAuthProvider: class {},
  signInWithPopup: vi.fn(), signInWithRedirect: vi.fn(), signInWithEmailAndPassword: vi.fn(), createUserWithEmailAndPassword: vi.fn(),
  sendEmailVerification: vi.fn(), sendPasswordResetEmail: vi.fn(), updateProfile: vi.fn(),
}));
vi.mock('../firebase', () => ({
  db: {}, storage: {},
  auth: {
    currentUser: durum.kullanici,
    onAuthStateChanged: (cb: (u: unknown) => void) => { queueMicrotask(() => cb(durum.kullanici)); return () => {}; },
  },
}));
// Canlandırma kapalı: `motion` kare döngüsü gerçek `requestAnimationFrame`i içe aktarmada yakalar, sahte zaman onu ilerletmez;
// kapanış canlandırması bitmeyen ekran sökülmez ve «sekmeden çıkıp dönme» ölçülemez.
vi.mock('motion/react', async () => {
  const { createElement, forwardRef } = await import('react');
  const YALNIZ_CANLANDIRMA = /^(initial|animate|exit|transition|layout|layoutId|variants|viewport|while[A-Z]\w*)$/;
  const ogeler = new Map<string, unknown>();
  const motion = new Proxy({}, {
    get: (_h, etiket: string) => {
      if (!ogeler.has(etiket)) {
        ogeler.set(etiket, forwardRef((p: Record<string, unknown>, ref) =>
          createElement(etiket, { ...Object.fromEntries(Object.entries(p).filter(([k]) => !YALNIZ_CANLANDIRMA.test(k))), ref })));
      }
      return ogeler.get(etiket);
    },
  });
  return { motion, AnimatePresence: ({ children }: { children?: React.ReactNode }) => children, useInView: () => true };
});
vi.mock('react', async (asilAl) => {
  const asil = await asilAl<typeof import('react') & { default: typeof import('react') }>();
  const lazy = (yukle: () => Promise<unknown>) => (String(yukle).includes('PricingPage')
    ? (p: { onBack: () => void }) => asil.createElement('button', { onClick: p.onBack }, 'Fiyat sayfasından dön')
    : () => null);
  return { ...asil, lazy, default: { ...asil.default, lazy } };
});

let istekler: string[] = [];

const yanit = (govde: unknown, kod = 200): Response => new Response(JSON.stringify(govde), { status: kod, headers: { 'Content-Type': 'application/json' } });

function sahteFetch(girdi: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const ham = typeof girdi === 'string' ? girdi : girdi instanceof URL ? girdi.href : girdi.url;
  const basliklar = (init?.headers ?? {}) as Record<string, string>;
  const yontem = (basliklar['X-Cetpa-Method'] ?? init?.method ?? 'GET').toUpperCase();
  const yol = ham.split('?')[0];
  const anahtar = `${yontem} ${yol}`;
  istekler.push(anahtar);
  if (durum.askiyaAl.has(anahtar)) return new Promise<Response>(coz => { (durum.askida[anahtar] ??= []).push(coz); });
  const sira = durum.kalici[anahtar];
  if (sira) return Promise.resolve(yanit(sira[1], sira[0]));
  // Sunucu gibi: belge güncellemesi BİRLEŞMİŞ belgeyi döndürür (yoksa istemci `userId`yi kaybeder, satır zilden düşer).
  if (yontem === 'PATCH' && yol.startsWith('/api/db/notifications/')) {
    return Promise.resolve(yanit({ data: { ...(durum.akisBelgeleri.notifications[0].data as object), read: true } }));
  }
  if (yol === '/api/mfa/status') return Promise.resolve(yanit({ enabled: false, verified: false }));
  if (yol === `/api/db/users/${UID}` && yontem === 'GET') return Promise.resolve(yanit({ data: { role: 'Admin', companyId: 'sirket-1', name: 'Deneme Kullanıcı' } }));
  if (yol === '/api/superadmin/me') return Promise.resolve(yanit({ isSuperAdmin: false }));
  if (yol === '/api/settings/exchange-rates') return Promise.resolve(yanit({ rates: { USD: 40, EUR: 45 } }));
  if (yol.startsWith('/api/db/') && yontem === 'GET' && yol.split('/').length === 4) return Promise.resolve(yanit({ docs: [] }));
  return Promise.resolve(yanit({}));
}

class SahteAkis {
  static CLOSED = 2;
  readyState = 0;
  onerror: (() => void) | null = null;
  private dinleyenler: Record<string, (ev: MessageEvent) => void> = {};
  constructor(url: string) { setTimeout(() => this.olaylariYolla(url), 100); }
  addEventListener(tur: string, fn: (ev: MessageEvent) => void): void { this.dinleyenler[tur] = fn; }
  close(): void { this.readyState = 2; }
  private olaylariYolla(url: string): void {
    if (this.readyState === SahteAkis.CLOSED) return;
    const sorgu = new URL(url, 'http://ornek.test').searchParams;
    const istenen = (sorgu.get('colls') ?? '').split(',').filter(Boolean);
    const ilk = sorgu.get('init') ?? '*';
    const ilkAdlar = ilk === '*' ? istenen : ilk.split(',');
    for (const coll of istenen) {
      if (ilkAdlar.includes(coll)) this.dinleyenler.init?.({ data: JSON.stringify({ coll, docs: durum.akisBelgeleri[coll] ?? [] }) } as MessageEvent);
    }
  }
}

let App: React.ComponentType;
let tazele: () => void;
beforeAll(async () => {
  App = (await import('../App')).default;
  const { resetStream } = await import('../lib/dbClient');
  const { resetLazyCollections } = await import('../lib/lazyCollections');
  const { useAppStore } = await import('../store/appStore');
  tazele = () => { resetStream(); resetLazyCollections(); useAppStore.setState(useAppStore.getInitialState()); };
}, 180_000);

const TALEP = {
  id: 't1', type: 'other', title: 'Deneme talebi', description: 'Deneme açıklaması', status: 'pending', priority: 'medium',
  requestedByUid: 'uid-deneme-2', requestedBy: 'Deneme Kişi', requestedByRole: 'Sales', createdAt: '2026-03-01T10:00:00.000Z',
};
const LISTE_YOLU = 'GET /api/onay/talepler';
const OKUNDU_YOLU = 'PATCH /api/db/notifications/b1';
const LISTE = { success: true, talepler: [TALEP] };
const BILDIRIM_BASLIGI = 'Onay bekleyen talep';

const abonelik = (plan: string) => ({
  id: UID,
  data: { plan, status: 'active', cycle: 'annual', startDate: '2026-01-01', endDate: '2099-12-31', currentPeriodEnd: '2099-12-31', maxUsers: 5, currentUsers: 1 },
});
const bildirim = (hedef?: unknown) => ({
  id: 'b1',
  data: {
    userId: UID, title: BILDIRIM_BASLIGI, message: 'Deneme Kişi: Deneme talebi', type: 'info', read: false,
    createdAt: '2026-10-11T08:00:00.000Z', ...(hedef === undefined ? {} : { hedef }),
  },
});
const ONAY_HEDEFI = { tur: 'onay', talepId: 't1', olay: 'bekliyor' };

beforeEach(() => {
  istekler = [];
  durum.kalici = { [LISTE_YOLU]: [200, LISTE] };
  durum.askiyaAl = new Set(); durum.askida = {};
  durum.akisBelgeleri = {
    subscriptions: [abonelik('enterprise')], notifications: [bildirim(ONAY_HEDEFI)],
    approvalRequests: [{ id: TALEP.id, data: TALEP }],   // Yönetici'de canlı dinleyici listeyi buradan alır
  };
  sessionStorage.clear();
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-10-11T09:00:00+03:00'));
  vi.stubGlobal('fetch', vi.fn(sahteFetch));
  vi.stubGlobal('EventSource', SahteAkis);
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const ilerlet = (ms = 2_000) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
async function ac() {
  window.history.pushState({}, '', '/dashboard');
  tazele();
  const sonuc = render(<BrowserRouter><App /></BrowserRouter>);
  await ilerlet();
  return sonuc;
}
async function birak(anahtar: string, govde: unknown) {
  durum.askiyaAl.delete(anahtar);
  const bekleyen = durum.askida[anahtar] ?? [];
  durum.askida[anahtar] = [];
  await act(async () => { for (const coz of bekleyen) coz(yanit(govde)); await vi.advanceTimersByTimeAsync(0); });
}
const tikla = async (oge: Element) => { await act(async () => { fireEvent.click(oge); }); await ilerlet(); };
async function bildirimeBas(kap: HTMLElement) {
  const zil = kap.querySelector('svg.lucide-bell')?.closest('button');
  if (!zil) throw new Error('zil düğmesi yok');
  await tikla(zil);
  await tikla(screen.getByText(BILDIRIM_BASLIGI));
}
/** Kenar menüsünden Onay Yönetimi (abonelik kapısından geçmeyen yol). */
async function menudenOnaylar(kap: HTMLElement) {
  const dugme = [...kap.querySelectorAll('aside button')].find(b => (b.textContent ?? '').trim().startsWith(oc('tr').onaylar));
  if (!dugme) throw new Error('menüde Onaylar yok');
  await tikla(dugme);
}
const menuAcik = () => screen.queryByText(BILDIRIM_BASLIGI) !== null;
/** Talep penceresinin karar düğmesi (sayfada aynı adlı başka düğme de var: KVKK penceresi). */
const talepPenceresi = () => screen.queryAllByRole('button', { name: 'Onayla' }).find(b => b.closest('.max-w-lg')) ?? null;
const okunduYazildi = () => istekler.filter(i => i === OKUNDU_YOLU).length;

describe('zil — onay bildirimi', () => {
  it('basınca okundu yazılır, adres /onaylar olur, menü kapanır, talebin penceresi açılır', async () => {
    const { container } = await ac();
    expect(window.location.pathname).toBe('/');
    await bildirimeBas(container);
    expect(okunduYazildi()).toBe(1);
    expect(window.location.pathname).toBe('/onaylar');
    expect(menuAcik()).toBe(false);
    const pencere = talepPenceresi()?.closest('.max-w-lg');
    if (!(pencere instanceof HTMLElement)) throw new Error('talep penceresi açılmadı');
    expect(within(pencere).getByText('Deneme talebi')).toBeInTheDocument();
  });

  it('istek tüketilir: sekmeden çıkıp dönünce pencere yeniden açılmaz', async () => {
    const { container } = await ac();
    await bildirimeBas(container);
    await act(async () => { fireEvent.keyDown(document.body, { key: 'c' }); });
    await ilerlet();
    await menudenOnaylar(container);
    expect(window.location.pathname).toBe('/onaylar');
    expect(talepPenceresi()).not.toBeInTheDocument();
  });

  it('ekrandayken aynı bildirime ikinci basış kapatılan pencereyi yeniden açar', async () => {
    const { container } = await ac();
    await bildirimeBas(container);
    await tikla(screen.getByRole('button', { name: 'Kapat' }));
    expect(talepPenceresi()).not.toBeInTheDocument();
    await bildirimeBas(container);
    expect(talepPenceresi()).toBeInTheDocument();
  });

  it.each([
    ['`hedef`siz', undefined],
    ['`talepId` boş', { tur: 'onay', talepId: '', olay: 'bekliyor' }],
    ['`talepId` metin değil', { tur: 'onay', talepId: 5, olay: 'bekliyor' }],
    ['başka türde', { tur: 'baska', talepId: 't1' }],
    ['`hedef` metin', 'onay'],
  ])('%s bildirimde yalnız okundu yazımı gider', async (_ad, hedef) => {
    durum.akisBelgeleri.notifications = [bildirim(hedef)];
    const { container } = await ac();
    await bildirimeBas(container);
    expect(okunduYazildi()).toBe(1);
    expect(window.location.pathname).toBe('/');
    expect(menuAcik()).toBe(true);
    expect(istekler).not.toContain(LISTE_YOLU);
  });

  it('gezinme okundu yazımını beklemez', async () => {
    durum.askiyaAl.add(OKUNDU_YOLU);
    const { container } = await ac();
    await bildirimeBas(container);
    expect(window.location.pathname).toBe('/onaylar');
    expect(talepPenceresi()).toBeInTheDocument();
  });

  it('okundu yazımı düşse de gezinme olur (yakalanmamış ret yok)', async () => {
    durum.kalici[OKUNDU_YOLU] = [500, { error: 'yazılamadı' }];
    const { container } = await ac();
    await bildirimeBas(container);
    expect(vi.mocked(console.error).mock.calls.some(c => c[0] === 'Firestore Error:')).toBe(true);
    expect(window.location.pathname).toBe('/onaylar');
    expect(talepPenceresi()).toBeInTheDocument();
  });

  it('yanıt gelmeden sekmeden çıkılırsa saklanan kimlik silinir: yeniden girince pencere açılmaz', async () => {
    durum.askiyaAl.add(LISTE_YOLU);
    const { container } = await ac();
    await bildirimeBas(container);
    expect(window.location.pathname).toBe('/onaylar');
    await act(async () => { fireEvent.keyDown(document.body, { key: 'c' }); });
    await ilerlet();
    expect(window.location.pathname).not.toBe('/onaylar');
    await menudenOnaylar(container);
    await birak(LISTE_YOLU, LISTE);
    await ilerlet();
    expect(screen.getByText('Deneme talebi')).toBeInTheDocument();
    expect(talepPenceresi()).not.toBeInTheDocument();
  });

  it('plan Onay Yönetimi\'ni içermiyorsa fiyat sayfası açılır; dönüp menüden girince talep penceresi açılmaz', async () => {
    durum.akisBelgeleri.subscriptions = [abonelik('starter')];
    const { container } = await ac();
    await bildirimeBas(container);
    await tikla(screen.getByRole('button', { name: 'Fiyat sayfasından dön' }));
    expect(window.location.pathname).toBe('/');
    await menudenOnaylar(container);
    expect(window.location.pathname).toBe('/onaylar');
    expect(screen.getByText('Deneme talebi')).toBeInTheDocument();
    expect(talepPenceresi()).not.toBeInTheDocument();
  });
});
