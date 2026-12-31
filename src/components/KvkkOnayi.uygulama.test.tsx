// @vitest-environment jsdom
/**
 * KvkkOnayi.uygulama.test.tsx — KVKK penceresi kullanıcı başına BİR kez sorulur (Orçun, 31.12.2026: «evet sakla»), UYGULAMA düzeyinde.
 * GERÇEK `App.tsx` çizilir; düzenek `OnayZili.uygulama.test.tsx` kalıbıdır (sahte olan yalnız Firebase kimliği, `fetch`, `EventSource`,
 * zaman). Onayın sunucuda gerçekten kalması `e2e/kvkkOnayi.e2e.test.ts`'te sınanır. Veriler uydurmadır.
 */
import type React from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { BrowserRouter } from 'react-router-dom';

// Gerçek App çizilir; yük altında tek açılış saniyeyi bulabilir.
vi.setConfig({ testTimeout: 60_000 });

const durum = vi.hoisted(() => ({
  hesap: null as Record<string, unknown> | null,
  dinleyici: null as ((u: unknown) => void) | null,
  /** `users/<uid>` belgeleri; PATCH burada birleşir (sunucu gibi). */
  belgeler: {} as Record<string, Record<string, unknown>>,
  /** Kendi belgesinin okunması bu kodla düşsün (`null` = düşmez). */
  okumaKodu: null as number | null,
  /** Onay yazımı bu kodla düşsün. */
  yazmaKodu: null as number | null,
  plan: 'enterprise',
}));

vi.mock('firebase/auth', () => ({
  getAuth: () => ({ get currentUser() { return durum.hesap; } }),
  onAuthStateChanged: (_auth: unknown, cb: (u: unknown) => void) => { durum.dinleyici = cb; queueMicrotask(() => cb(durum.hesap)); return () => {}; },
  signOut: async () => {}, deleteUser: async () => {}, getRedirectResult: async () => null,
  GoogleAuthProvider: class {},
  signInWithPopup: vi.fn(), signInWithRedirect: vi.fn(), signInWithEmailAndPassword: vi.fn(),
  sendEmailVerification: vi.fn(), sendPasswordResetEmail: vi.fn(),
}));
vi.mock('../firebase', () => ({
  db: {}, storage: {},
  auth: {
    get currentUser() { return durum.hesap; },
    onAuthStateChanged: (cb: (u: unknown) => void) => { queueMicrotask(() => cb(durum.hesap)); return () => {}; },
  },
}));
vi.mock('react', async (asilAl) => {
  const asil = await asilAl<typeof import('react') & { default: typeof import('react') }>();
  const lazy = () => () => null;
  return { ...asil, lazy, default: { ...asil.default, lazy } };
});

interface Istek { yontem: string; yol: string; govde: Record<string, unknown> | undefined }
let istekler: Istek[] = [];
const yanit = (govde: unknown, kod = 200): Response => new Response(JSON.stringify(govde), { status: kod, headers: { 'Content-Type': 'application/json' } });

function sahteFetch(girdi: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const ham = typeof girdi === 'string' ? girdi : girdi instanceof URL ? girdi.href : girdi.url;
  const basliklar = (init?.headers ?? {}) as Record<string, string>;
  const yontem = (basliklar['X-Cetpa-Method'] ?? init?.method ?? 'GET').toUpperCase();
  const yol = ham.split('?')[0];
  const govde = typeof init?.body === 'string' ? JSON.parse(init.body) as Record<string, unknown> : undefined;
  istekler.push({ yontem, yol, govde });
  if (yol === '/api/mfa/status') return Promise.resolve(yanit({ enabled: false, verified: false }));
  const uid = /^\/api\/db\/users\/([^/]+)$/.exec(yol)?.[1];
  if (uid && yontem === 'GET') {
    return Promise.resolve(durum.okumaKodu === null ? yanit({ data: durum.belgeler[uid] }) : yanit({ error: 'deneme' }, durum.okumaKodu));
  }
  if (uid && yontem === 'PATCH') {
    if (durum.yazmaKodu !== null && JSON.stringify(govde).includes('kvkkOnaySurumu')) return Promise.resolve(yanit({ error: 'deneme' }, durum.yazmaKodu));
    durum.belgeler[uid] = { ...durum.belgeler[uid], ...((govde?.data ?? govde) as Record<string, unknown>) };
    return Promise.resolve(yanit({ data: durum.belgeler[uid] }));
  }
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
    for (const coll of (sorgu.get('colls') ?? '').split(',').filter(Boolean)) {
      const docs = coll === 'subscriptions' ? ['uid-1', 'uid-2'].map(id => ({
        id, data: { plan: durum.plan, status: 'active', cycle: 'annual', startDate: '2026-01-01', endDate: '2099-12-31', currentPeriodEnd: '2099-12-31', maxUsers: 5, currentUsers: 1 },
      })) : [];
      this.dinleyenler.init?.({ data: JSON.stringify({ coll, docs }) } as MessageEvent);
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

const hesap = (uid: string): Record<string, unknown> => ({
  uid, email: `${uid}@ornek.test`, displayName: 'Deneme Kullanıcı', photoURL: '', isAnonymous: false, emailVerified: true,
  tenantId: null, providerData: [], getIdToken: async () => 'belirtec-deneme', metadata: {},
});
const belge = (ek: Record<string, unknown> = {}): Record<string, unknown> => ({ role: 'Admin', companyId: 'sirket-1', name: 'Deneme Kullanıcı', ...ek });

beforeEach(() => {
  istekler = [];
  durum.belgeler = { 'uid-1': belge(), 'uid-2': belge() };
  durum.okumaKodu = null; durum.yazmaKodu = null; durum.plan = 'enterprise'; durum.dinleyici = null;
  durum.hesap = hesap('uid-1');
  sessionStorage.clear();
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-10-11T09:00:00+03:00'));
  vi.stubGlobal('fetch', vi.fn(sahteFetch));
  vi.stubGlobal('EventSource', SahteAkis);
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const ilerlet = (ms = 4_000) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
async function ac() {
  window.history.pushState({}, '', '/dashboard');
  tazele();
  const sonuc = render(<BrowserRouter><App /></BrowserRouter>);
  await ilerlet();
  return sonuc;
}
async function hesapDegistir(uid: string | null) {
  durum.hesap = uid === null ? null : hesap(uid);
  await act(async () => { durum.dinleyici?.(durum.hesap); await vi.advanceTimersByTimeAsync(0); });
  await ilerlet();
}
const pencere = () => screen.queryByText('KVKK Veri İşleme Bildirimi');
const kabulEt = async () => { await act(async () => { fireEvent.click(screen.getByText('Okudum, Kabul Ediyorum')); }); await ilerlet(); };
/** Onayı taşıyan yazımlar (son giriş yazımı ayrıdır). */
const onayYazimlari = () => istekler.filter(i => i.yontem === 'PATCH' && JSON.stringify(i.govde ?? {}).includes('kvkkOnay'));

describe('KVKK onayı kullanıcı başına bir kez', () => {
  it('onayı olmayan kullanıcıya sorulur; kabul kendi belgesine sürüm ve sunucu tarihiyle yazılır, sekmeye yazılmaz', async () => {
    await ac();
    expect(pencere()).not.toBeNull();
    expect(onayYazimlari()).toEqual([]);
    await kabulEt();
    expect(pencere()).toBeNull();
    expect(onayYazimlari().map(i => i.yol)).toEqual(['/api/db/users/uid-1']);
    expect(durum.belgeler['uid-1']).toMatchObject({ role: 'Admin', kvkkOnaySurumu: 1, kvkkOnayTarihi: { __op: 'serverTimestamp' } });
    expect(sessionStorage.getItem('cetpa_kvkk')).toBeNull();
  });

  it('kabulden sonra yeni sekmede (boş oturum deposu) yeniden sorulmaz', async () => {
    const ilk = await ac();
    await kabulEt();
    ilk.unmount();
    sessionStorage.clear();
    await ac();
    expect(screen.queryAllByRole('navigation').length + document.querySelectorAll('aside').length).toBeGreaterThan(0);   // kabuk çizildi
    expect(pencere()).toBeNull();
  });

  it('eski metnin onayı sayılmaz: sürümü farklı onayda yeniden sorulur', async () => {
    durum.belgeler['uid-1'] = belge({ kvkkOnaySurumu: 0 });
    await ac();
    expect(pencere()).not.toBeNull();
  });

  it('aynı sekmede giren başka hesap öncekinin onayını devralmaz; açık pencere oturumla kapanır', async () => {
    await ac();
    await kabulEt();
    await hesapDegistir(null);
    expect(pencere()).toBeNull();
    await hesapDegistir('uid-2');
    expect(pencere()).not.toBeNull();
    await hesapDegistir('uid-1');
    expect(pencere()).toBeNull();
  });

  it('profil okunamadıysa sorulmaz (onay durumu bilinmiyor)', async () => {
    durum.okumaKodu = 500;
    await ac();
    expect(pencere()).toBeNull();
  });

  it('yazım düşerse ekran açılır, uyarı çıkar; sonraki açılışta yeniden sorulur', async () => {
    durum.yazmaKodu = 403;
    const ilk = await ac();
    await act(async () => { fireEvent.click(screen.getByText('Okudum, Kabul Ediyorum')); await vi.advanceTimersByTimeAsync(100); });
    expect(pencere()).toBeNull();
    expect(document.body.textContent).toContain('KVKK onayınız kaydedilemedi; bir sonraki girişte yeniden sorulacak.');
    ilk.unmount();
    await ac();
    expect(pencere()).not.toBeNull();
  });

  it('iki dil aynı şeyi söyler: iş verisi kendi sunucuda, giriş ve dosyalar Firebase\'de', async () => {
    const { container } = await ac();
    const metin = () => pencere()?.closest('.apple-card')?.querySelector('p')?.textContent ?? '';
    expect(metin()).toContain('iş verilerinizi kendi yönetimindeki sunucuda çalışan veritabanında saklar; kimlik doğrulama ve dosya depolama Google Firebase');
    const dil = [...container.querySelectorAll('button')].find(b => (b.textContent ?? '').trim() === 'EN');
    if (!dil) throw new Error('dil düğmesi yok');
    await act(async () => { fireEvent.click(dil); });
    const en = screen.getByText('Data Processing Notice (KVKK/GDPR)').closest('.apple-card')?.querySelector('p')?.textContent ?? '';
    expect(en).toContain('stores your business data in a database on a server it operates; authentication and file storage run on Google Firebase');
  });

  it('plan kurumsal değilse sorulmaz (kural değişmedi)', async () => {
    durum.plan = 'starter';
    await ac();
    expect(pencere()).toBeNull();
  });
});
