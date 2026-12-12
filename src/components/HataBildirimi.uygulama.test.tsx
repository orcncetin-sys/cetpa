// @vitest-environment jsdom
/**
 * HataBildirimi.uygulama.test.tsx — tarayıcı hata bildirimi GERÇEK `App`te (YY-1.1 K1 · K3 · K4; 12.12.2026).
 *
 * ASIL ÖLÇÜM: 11.12.2026 canlı çökmesi (Muhasebe modülü, `localeCompare`) sunucuda iz bırakmadı, çünkü React hata sınırları hata hattına
 * bağlı DEĞİLDİ. Burada gerçek `App` çizilir, Muhasebe sayfası yerine ÇİZİMDE FIRLATAN sahte bileşen konur (tembel yükleyici vekili
 * genişletildi: `DisRolEkrani.uygulama.test.tsx`teki vekil kalıbı), Yönetici rolüyle `/muhasebe` açılır ve `POST /api/istemci-hatasi`
 * gövdesi ölçülür: `tur`, `sekme`, `altSekme`, `ileti`, bileşen yığını. Düzeltmeden ÖNCE istek hiç atılmaz.
 *
 * Sahte olanlar YALNIZ dış dünya: Firebase kimliği, `fetch`, `EventSource`, zaman. `lib/dbClient` ve `services/errorLogger` GERÇEKTİR.
 * `handleFirestoreError` ve üst `ErrorBoundary` aynı dosyada, `App.tsx`in dışa aktardığı gerçek işlevlerle sınanır.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { BrowserRouter } from 'react-router-dom';
import React from 'react';
import { hataKaydiniSifirla } from '../services/errorLogger';

vi.setConfig({ testTimeout: 60_000 });

const durum = vi.hoisted(() => ({
  rol: 'Admin' as string,
  /** Çizimde FIRLATAN sayfa: tembel yükleyici kaynağında bu ad geçen sayfa (ör. `MuhasebePage`). */
  firlatan: null as string | null,
  /** Fırlatılan hatanın iletisi. */
  ileti: "Cannot read properties of undefined (reading 'localeCompare')",
  kullanici: {
    uid: 'uid-yonetici-1', email: 'yonetici@ornek.test', displayName: 'Yönetici Kişi', photoURL: '', isAnonymous: false,
    emailVerified: true, tenantId: null, providerData: [], getIdToken: async () => 'belirtec-yonetici',
  } as { uid: string; email: string; displayName: string; photoURL: string; isAnonymous: boolean; emailVerified: boolean; tenantId: null; providerData: unknown[]; getIdToken: () => Promise<string> },
  hesap: null as { uid: string } | null,
  yuklendi: false,
  /** `POST /api/istemci-hatasi` yanıt durumu. */
  hataUcuDurumu: 200,
}));

vi.mock('firebase/auth', () => ({
  getAuth: () => ({ get currentUser() { return durum.yuklendi ? durum.hesap : null; } }),
  onAuthStateChanged: (_auth: unknown, cb: (u: unknown) => void | Promise<void>) => {
    queueMicrotask(() => { durum.yuklendi = true; void cb(durum.hesap); });
    return () => {};
  },
  signOut: async () => { durum.hesap = null; },
  deleteUser: async () => { durum.hesap = null; },
  getRedirectResult: async () => null,
  GoogleAuthProvider: class {},
  signInWithPopup: vi.fn(), signInWithRedirect: vi.fn(), signInWithEmailAndPassword: vi.fn(), createUserWithEmailAndPassword: vi.fn(),
  sendEmailVerification: vi.fn(), sendPasswordResetEmail: vi.fn(), updateProfile: vi.fn(),
}));
vi.mock('../firebase', () => ({
  db: {}, storage: {},
  auth: {
    get currentUser() { return durum.yuklendi ? durum.hesap : null; },
    onAuthStateChanged: (cb: (u: unknown) => void) => { queueMicrotask(() => { durum.yuklendi = true; cb(durum.hesap); }); return () => {}; },
  },
}));
vi.mock('react', async (asilAl) => {
  // Tembel sayfalar boş çizilir — TEK istisna `durum.firlatan` adlı sayfa: çizimde `durum.ileti` ile fırlatır.
  const asil = await asilAl<typeof import('react') & { default: typeof import('react') }>();
  // Karar ÇİZİM anında verilir: `lazy(...)` modül yüklenirken (her test öncesi) çağrılır, `durum.firlatan` testte değişir.
  const lazy = (yukle: () => Promise<unknown>) => {
    const kaynak = String(yukle);
    return () => {
      if (durum.firlatan !== null && kaynak.includes(durum.firlatan)) throw new TypeError(durum.ileti);
      return null;
    };
  };
  return { ...asil, lazy, default: { ...asil.default, lazy } };
});

interface Istek { yontem: string; yol: string; basliklar: Record<string, string>; govde: Record<string, unknown> | undefined }
let istekler: Istek[] = [];
const yanit = (govde: unknown, kod = 200): Response => new Response(JSON.stringify(govde), { status: kod, headers: { 'Content-Type': 'application/json' } });
const kendiYolu = (): string => `/api/db/users/${durum.kullanici.uid}`;

function sahteFetch(girdi: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const ham = typeof girdi === 'string' ? girdi : girdi instanceof URL ? girdi.href : girdi.url;
  const basliklar = (init?.headers ?? {}) as Record<string, string>;
  const yontem = (basliklar['X-Cetpa-Method'] ?? init?.method ?? 'GET').toUpperCase();
  const yol = ham.split('?')[0];
  let govde: Record<string, unknown> | undefined;
  try { govde = typeof init?.body === 'string' ? (JSON.parse(init.body) as Record<string, unknown>) : undefined; } catch { govde = undefined; }
  istekler.push({ yontem, yol, basliklar, govde });
  if (yol === '/api/istemci-hatasi') return Promise.resolve(yanit({ kaydedildi: true }, durum.hataUcuDurumu));
  if (yol === '/api/mfa/status') return Promise.resolve(yanit({ enabled: false, verified: false }));
  if (yol === kendiYolu() && yontem === 'GET') return Promise.resolve(yanit({ data: { role: durum.rol, companyId: 'sirket-1', name: 'Yönetici Kişi' } }));
  if (yol === '/api/superadmin/me') return Promise.resolve(yanit({ isSuperAdmin: false }));
  if (yol === '/api/surum') return Promise.resolve(yanit({ surum: null }));
  if (yol === '/api/settings/exchange-rates') return Promise.resolve(yanit({ rates: { USD: 40, EUR: 45 } }));
  if (yol.startsWith('/api/db/') && yontem === 'GET' && yol.split('/').length === 4) return Promise.resolve(yanit({ docs: [] }));
  return Promise.resolve(yanit({}));
}

class SahteAkis {
  static CLOSED = 2;
  readyState = 0;
  onerror: (() => void) | null = null;
  addEventListener(): void {}
  close(): void { this.readyState = 2; }
}

let App: React.ComponentType;
let tazele: () => void;
let AppModulu: typeof import('../App');
beforeAll(async () => {
  AppModulu = await import('../App');
  App = AppModulu.default;
  const { resetStream } = await import('../lib/dbClient');
  const { resetLazyCollections } = await import('../lib/lazyCollections');
  const { useAppStore } = await import('../store/appStore');
  tazele = () => { resetStream(); resetLazyCollections(); useAppStore.setState(useAppStore.getInitialState()); };
}, 180_000);

beforeEach(() => {
  istekler = [];
  durum.rol = 'Admin'; durum.firlatan = null; durum.hataUcuDurumu = 200;
  durum.ileti = "Cannot read properties of undefined (reading 'localeCompare')";
  durum.hesap = durum.kullanici; durum.yuklendi = false;
  sessionStorage.clear();
  hataKaydiniSifirla();
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-12T09:00:00+03:00'));
  vi.stubGlobal('fetch', vi.fn(sahteFetch));
  vi.stubGlobal('EventSource', SahteAkis);
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const ilerlet = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
async function ac(yol: string) {
  durum.hesap = durum.kullanici; durum.yuklendi = false;
  istekler = [];
  window.history.pushState({}, '', yol);
  tazele();
  const sonuc = render(<BrowserRouter><App /></BrowserRouter>);
  await ilerlet(2_000);
  return sonuc;
}
const bildirimler = () => istekler.filter(i => i.yol === '/api/istemci-hatasi');
const hataEkrani = (kap: HTMLElement) => kap.textContent?.includes('modülünde bir hata oluştu') === true;

describe('React hata sınırı → sunucuya bildirim (GERÇEK App)', () => {
  it('Yönetici + /muhasebe + sayfa çizimde fırlatır → TEK `POST /api/istemci-hatasi`: react-sinir, muhasebe, alt sekme, ileti, bileşen yığını', async () => {
    durum.firlatan = 'MuhasebePage';
    const { container } = await ac('/muhasebe');
    expect(hataEkrani(container)).toBe(true);
    const b = bildirimler();
    expect(b).toHaveLength(1);
    expect(b[0].yontem).toBe('POST');
    expect(b[0].basliklar.Authorization).toBe('Bearer belirtec-yonetici');
    expect(b[0].govde).toMatchObject({
      tur: 'react-sinir', sekme: 'muhasebe', altSekme: 'faturalar', yol: '/muhasebe',
      ileti: "Cannot read properties of undefined (reading 'localeCompare')",
    });
    expect(String(b[0].govde?.yigin)).toContain('TypeError');
    expect(String(b[0].govde?.bilesenYigini)).toMatch(/TabErrorBoundary|MuhasebePage|AppContent/);
    // Kimlik gövdede YOK (sunucu damgalar); e-posta hiçbir yerde yok.
    const metin = JSON.stringify(b[0].govde);
    expect(metin).not.toContain('yonetici@ornek.test');
    expect(b[0].govde).not.toHaveProperty('userId');
    expect(b[0].govde).not.toHaveProperty('companyId');
  });

  it('düzeltilmemiş davranış ölçüsü: sayfa çökmediğinde hiçbir hata bildirimi atılmaz', async () => {
    const { container } = await ac('/muhasebe');
    expect(hataEkrani(container)).toBe(false);
    expect(bildirimler()).toEqual([]);
  });

  it('alt sekme CRM\'de `crmTab`tir (`leads`); sekme kimliği etiket değil yoldur', async () => {
    durum.firlatan = 'CRMPage';
    const { container } = await ac('/crm');
    expect(hataEkrani(container)).toBe(true);
    expect(bildirimler()).toHaveLength(1);
    expect(bildirimler()[0].govde).toMatchObject({ tur: 'react-sinir', sekme: 'crm', altSekme: 'leads' });
  });

  it('alt sekmesi olmayan sekmede `altSekme` gövdede yoktur', async () => {
    durum.firlatan = 'OrdersPage';
    const { container } = await ac('/orders');
    expect(hataEkrani(container)).toBe(true);
    expect(bildirimler()).toHaveLength(1);
    expect(bildirimler()[0].govde).toMatchObject({ sekme: 'orders' });
    expect(bildirimler()[0].govde).not.toHaveProperty('altSekme');
  });

  it('eksik paket hatası `parca` türüyle gider (yenileme kendiliğinden YAPILMAZ)', async () => {
    durum.firlatan = 'MuhasebePage';
    durum.ileti = 'Failed to fetch dynamically imported module: https://app.cetpa.test/assets/MuhasebePage-DXcj3p0a.js';
    const { container } = await ac('/muhasebe');
    expect(hataEkrani(container)).toBe(true);
    expect(bildirimler()).toHaveLength(1);
    expect(bildirimler()[0].govde).toMatchObject({ tur: 'parca', sekme: 'muhasebe' });
  });

  it('sunucu 429 dönse de uygulama kırılmaz ve ikinci istek (yeniden deneme) atılmaz', async () => {
    durum.firlatan = 'MuhasebePage';
    durum.hataUcuDurumu = 429;
    const { container } = await ac('/muhasebe');
    await ilerlet(10_000);
    expect(hataEkrani(container)).toBe(true);
    expect(bildirimler()).toHaveLength(1);
  });

  it('oturum açık değilse (yalnız giriş ekranı) hiç bildirim atılmaz', async () => {
    durum.firlatan = 'MuhasebePage';
    durum.hesap = null;
    istekler = [];
    window.history.pushState({}, '', '/muhasebe');
    tazele();
    render(<BrowserRouter><App /></BrowserRouter>);
    await ilerlet(2_000);
    expect(bildirimler()).toEqual([]);
  });
});

describe('D1-c: uygulama içi geçişte çöken sekmenin kimliği (adres henüz eski sekmeyi gösterirken)', () => {
  it('Pano açıkken kenar menüsünden Muhasebe\'ye TIKLA; Muhasebe ilk çiziminde fırlatır → bildirimde `sekme: muhasebe` (Pano DEĞİL) ve doğru alt sekme', async () => {
    const { container } = await ac('/dashboard');
    expect(window.location.pathname).toBe('/');   // YY-1.3: `/dashboard` kurallı biçime (`/`) `replace` ile iner
    expect(hataEkrani(container)).toBe(false);
    expect(bildirimler()).toEqual([]);
    durum.firlatan = 'MuhasebePage';
    const dugme = [...container.querySelectorAll('aside button')].find(b => (b.textContent ?? '').trim() === 'Muhasebe & Finans');
    expect(dugme, 'kenar menüsünde Muhasebe düğmesi').toBeDefined();
    fireEvent.click(dugme as Element);
    await ilerlet(2_000);
    expect(hataEkrani(container)).toBe(true);
    const b = bildirimler();
    expect(b).toHaveLength(1);
    expect(b[0].govde).toMatchObject({ tur: 'react-sinir', sekme: 'muhasebe', altSekme: 'faturalar' });
    expect(b[0].govde?.sekme).not.toBe('dashboard');
  });
});

describe('resetKey: üç eksik alt sekme', () => {
  it('kaynak: anahtar `purchasingSubTab`, `appReportsTab`, `muhasebeAccountingTab`ı içerir', async () => {
    const { kodSatirlari, SRC_KOK } = await import('../test/kaynakTarama');
    const { join } = await import('node:path');
    const kod = kodSatirlari(join(SRC_KOK, 'App.tsx')).map(s => s.kod).join('\n');
    const m = /resetKey=\{`([^`]+)`\}/.exec(kod);
    expect(m).not.toBeNull();
    for (const ad of ['activeTab', 'lojistikTab', 'crmTab', 'adminTab', 'muhasebeTab', 'purchasingSubTab', 'appReportsTab', 'muhasebeAccountingTab']) {
      expect(m?.[1], ad).toContain('${' + ad + '}');
    }
  });

  // Eksik üç alt sekme GERÇEK App'te: sayfa çöker, çöken sayfa sağlamlaşır, kenar menüsünden YALNIZ alt sekme değişir (üst sekme ve eski
  // beş durum aynı kalır) → hata ekranı kalkmalıdır. Düzeltmeden önce ekran kalırdı (anahtar bu üç durumu içermiyordu).
  describe.each([
    ['Satın Alma / purchasingSubTab', 'SatinAlmaPage', '/satin-alma', 'Tedarikçiler'],
    ['Raporlar / appReportsTab', 'RaporlarPage', '/reports', 'Ürün Performansı'],
    ['Muhasebe / muhasebeAccountingTab', 'MuhasebePage', '/muhasebe', 'Yevmiye'],
  ])('%s', (_ad, sayfa, yol, menuEtiketi) => {
    it('kenar menüsünden alt sekme değişince hata ekranı sıfırlanır', async () => {
      durum.firlatan = sayfa;
      const { container } = await ac(yol);
      expect(hataEkrani(container)).toBe(true);
      durum.firlatan = null;
      const dugme = [...container.querySelectorAll('aside button')].find(b => (b.textContent ?? '').trim() === menuEtiketi);
      expect(dugme, menuEtiketi).toBeDefined();
      fireEvent.click(dugme as Element);
      await ilerlet(500);
      expect(hataEkrani(container)).toBe(false);
    });
  });

  it('davranış: anahtar değişince hata ekranı sıfırlanır; değişmezse kalır', async () => {
    const { TabErrorBoundary } = AppModulu as unknown as { TabErrorBoundary: React.ComponentType<{ children: React.ReactNode; tabName: string; resetKey: string }> };
    const Patlak = ({ patla }: { patla: boolean }) => { if (patla) throw new Error('çöktü'); return <p>sağlam</p>; };
    const { container, rerender } = render(<TabErrorBoundary tabName="Satın Alma" resetKey="a"><Patlak patla /></TabErrorBoundary>);
    expect(hataEkrani(container)).toBe(true);
    rerender(<TabErrorBoundary tabName="Satın Alma" resetKey="a"><Patlak patla={false} /></TabErrorBoundary>);
    expect(hataEkrani(container)).toBe(true);
    rerender(<TabErrorBoundary tabName="Satın Alma" resetKey="b"><Patlak patla={false} /></TabErrorBoundary>);
    expect(container.textContent).toContain('sağlam');
  });
});

describe('handleFirestoreError ve üst ErrorBoundary (K3)', () => {
  it('fırlatılan iletide `@`, e-posta ve sağlayıcı adı yok; `error`, `operationType`, `path`, `userId` korunur', async () => {
    durum.hesap = durum.kullanici; durum.yuklendi = true;
    const { auth } = await import('../firebase');
    void auth;
    const { OperationType } = await import('../utils/firebase');
    let ileti = '';
    try { AppModulu.handleFirestoreError(new Error('Missing or insufficient permissions: permission-denied'), OperationType.UPDATE, 'leads/abc'); }
    catch (e) { ileti = (e as Error).message; }
    expect(ileti).not.toBe('');
    expect(ileti).not.toContain('@');
    expect(ileti).not.toMatch(/google\.com|password|providerId|providerInfo|authInfo|email/i);
    const ayrisan = JSON.parse(ileti) as Record<string, unknown>;
    expect(ayrisan).toMatchObject({ error: 'Missing or insufficient permissions: permission-denied', operationType: 'update', path: 'leads/abc', userId: 'uid-yonetici-1' });
    expect(Object.keys(ayrisan).sort()).toEqual(['error', 'operationType', 'path', 'userId']);
  });

  it('üst ErrorBoundary: `permission-denied` iletisi (authInfo\'suz da) yetki ekranını gösterir; başka hata genel ekranı', () => {
    const { ErrorBoundary } = AppModulu;
    const Patlak = ({ ileti }: { ileti: string }) => { throw new Error(ileti); };
    const yetki = render(<ErrorBoundary><Patlak ileti={JSON.stringify({ error: 'permission-denied', operationType: 'get', path: 'x', userId: 'u' })} /></ErrorBoundary>);
    expect(yetki.container.textContent).toContain('Bu işlemi yapmak için yetkiniz bulunmuyor.');
    cleanup();
    const genel = render(<ErrorBoundary><Patlak ileti="başka bir hata" /></ErrorBoundary>);
    expect(genel.container.textContent).toContain('Bir hata oluştu. Lütfen sayfayı yenileyin.');
  });

  it('üst ErrorBoundary çökmesi de bildirilir (`componentDidCatch` — eskiden yoktu)', async () => {
    durum.hesap = durum.kullanici; durum.yuklendi = true;
    const { ErrorBoundary } = AppModulu;
    window.history.pushState({}, '', '/dashboard');
    const Patlak = () => { throw new Error('üst sınır hatası'); };
    render(<ErrorBoundary><Patlak /></ErrorBoundary>);
    await ilerlet(100);
    const b = bildirimler();
    expect(b).toHaveLength(1);
    expect(b[0].govde).toMatchObject({ tur: 'react-sinir', ileti: 'üst sınır hatası', sekme: 'dashboard' });
  });
});

// Kullanılmayan içe aktarmayı önlemek için (fireEvent diğer kullanımlarda).
void fireEvent;
