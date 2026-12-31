// @vitest-environment jsdom
/**
 * AltSekmeAdresleri.uygulama.test.tsx — alt sekme ADRESLERİ, GERÇEK `App.tsx` ile (YY-1.3, şartname § 5 «Gerçek App» + «Trafik»).
 *
 * Düzenek `DisRolEkrani.uygulama.test.tsx`in küçültülmüşüdür: sahte olanlar yalnız dış dünya (Firebase kimliği, `fetch`,
 * `EventSource`, zaman); `lib/dbClient` gerçektir ve yalnız `onSnapshot` sayılır. Tembel sayfalar boş çizilir: ölçülen şey App'in
 * kendi durumu, adresi ve veri abonelikleridir. «Hangi alt sekme açık» kenar menüsündeki vurgudan (App'in kendi çizimi) okunur.
 * Tarayıcı tarihçesi gerçek jsdom `window.history` + `BrowserRouter`dır.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { BrowserRouter } from 'react-router-dom';
import type React from 'react';
import { join } from 'node:path';
import { kodSatirlari, SRC_KOK } from '../test/kaynakTarama';
import { MUHASEBE_MENU } from '../lib/muhasebeMenu';
import { oc } from '../i18n/ortak';

vi.setConfig({ testTimeout: 60_000 });

type SahteYanit = [number, unknown];
const durum = vi.hoisted(() => ({
  rol: 'Admin' as string,
  kullanici: {
    uid: 'uid-alt-1', email: 'alt@ornek.test', displayName: 'Alt Sekme', photoURL: '', isAnonymous: false,
    emailVerified: true, tenantId: null, providerData: [], getIdToken: async () => 'belirtec-alt',
  } as { uid: string; email: string; displayName: string; photoURL: string; isAnonymous: boolean; emailVerified: boolean; tenantId: null; providerData: unknown[]; getIdToken: () => Promise<string> },
  hesap: null as { uid: string } | null,
  yuklendi: false,
  yanitlar: {} as Record<string, SahteYanit[]>,
  kalici: {} as Record<string, SahteYanit>,
  askiyaAl: new Set<string>(),
  askida: {} as Record<string, Array<(r: Response) => void>>,
  dinleyiciler: [] as string[],
  /** Son `onAuthStateChanged` geri çağrısı: oturumu AYNI App örneğinde değiştirmek için. */
  oturumCb: null as null | ((u: unknown) => void | Promise<void>),
  /** Veri kancası (`useSekmeVerileri`) ve adres kancası (`useRouteSync`) çağrılarının girdileri (sıralı; ilk çağrı = ilk çizim). */
  veriCagrilari: [] as Array<Record<string, unknown>>,
  altKimlikleri: [] as string[],
}));

vi.mock('firebase/auth', () => ({
  getAuth: () => ({ get currentUser() { return durum.yuklendi ? durum.hesap : null; } }),
  onAuthStateChanged: (_auth: unknown, cb: (u: unknown) => void | Promise<void>) => {
    durum.oturumCb = cb;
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
vi.mock('../lib/dbClient', async (asilAl) => {
  const asil = await asilAl<typeof import('../lib/dbClient')>();
  const say = (hedef: { coll?: string; path?: string }, ...kalan: unknown[]) => {
    durum.dinleyiciler.push(hedef.coll ?? hedef.path ?? '?');
    return (asil.onSnapshot as (...a: unknown[]) => () => void)(hedef, ...kalan);
  };
  return { ...asil, onSnapshot: say };
});
vi.mock('../hooks/useSekmeVerileri', async (asilAl) => {
  const asil = await asilAl<typeof import('../hooks/useSekmeVerileri')>();
  return { ...asil, useSekmeVerileri: (...a: Parameters<typeof asil.useSekmeVerileri>) => { durum.veriCagrilari.push(a[0] as unknown as Record<string, unknown>); return asil.useSekmeVerileri(...a); } };
});
vi.mock('../hooks/useRouteSync', async (asilAl) => {
  const asil = await asilAl<typeof import('../hooks/useRouteSync')>();
  return { ...asil, useRouteSync: (...a: Parameters<typeof asil.useRouteSync>) => { durum.altKimlikleri.push(a[0].altSekme?.kimlik ?? '<yok>'); return asil.useRouteSync(...a); } };
});
vi.mock('react', async (asilAl) => {
  const asil = await asilAl<typeof import('react') & { default: typeof import('react') }>();
  const lazy = () => () => null;
  return { ...asil, lazy, default: { ...asil.default, lazy } };
});

interface Istek { yontem: string; yol: string }
let istekler: Istek[] = [];
const yanit = (govde: unknown, kod = 200): Response => new Response(JSON.stringify(govde), { status: kod, headers: { 'Content-Type': 'application/json' } });
const kendiYolu = (): string => `/api/db/users/${durum.kullanici.uid}`;

function sahteFetch(girdi: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const ham = typeof girdi === 'string' ? girdi : girdi instanceof URL ? girdi.href : girdi.url;
  const basliklar = (init?.headers ?? {}) as Record<string, string>;
  const yontem = (basliklar['X-Cetpa-Method'] ?? init?.method ?? 'GET').toUpperCase();
  const yol = ham.split('?')[0];
  istekler.push({ yontem, yol });
  const anahtar = `${yontem} ${yol}`;
  if (durum.askiyaAl.has(anahtar)) return new Promise<Response>(coz => { (durum.askida[anahtar] ??= []).push(coz); });
  const sira = durum.yanitlar[anahtar]?.shift() ?? durum.kalici[anahtar];
  if (sira) return Promise.resolve(yanit(sira[1], sira[0]));
  if (yol === '/api/mfa/status') return Promise.resolve(yanit({ enabled: false, verified: false }));
  if (yol === kendiYolu() && yontem === 'GET') return Promise.resolve(yanit({ data: { role: durum.rol, companyId: 'sirket-1', name: 'Alt Sekme' } }));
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
beforeAll(async () => {
  App = (await import('../App')).default;
  const { resetStream } = await import('../lib/dbClient');
  const { resetLazyCollections } = await import('../lib/lazyCollections');
  const { useAppStore } = await import('../store/appStore');
  tazele = () => { resetStream(); resetLazyCollections(); useAppStore.setState(useAppStore.getInitialState()); };
}, 180_000);

beforeEach(() => {
  istekler = [];
  durum.rol = 'Admin';
  durum.hesap = durum.kullanici; durum.yuklendi = false;
  durum.yanitlar = {}; durum.kalici = {}; durum.askiyaAl = new Set(); durum.askida = {}; durum.dinleyiciler = [];
  durum.veriCagrilari = []; durum.altKimlikleri = [];
  sessionStorage.clear();
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-12T09:00:00+03:00'));
  vi.stubGlobal('fetch', vi.fn(sahteFetch));
  vi.stubGlobal('EventSource', SahteAkis);
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const ilerlet = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

async function ac(yol: string, sure = 2_000) {
  durum.hesap = durum.kullanici; durum.yuklendi = false;
  istekler = []; durum.dinleyiciler = []; durum.veriCagrilari = []; durum.altKimlikleri = [];
  window.history.pushState({}, '', yol);
  tazele();
  const sonuc = render(<BrowserRouter><App /></BrowserRouter>);
  await ilerlet(sure);
  return sonuc;
}
async function birak(anahtar: string, kod: number, govde: unknown) {
  durum.askiyaAl.delete(anahtar);
  const bekleyen = durum.askida[anahtar] ?? [];
  durum.askida[anahtar] = [];
  await act(async () => { for (const coz of bekleyen) coz(yanit(govde, kod)); await vi.advanceTimersByTimeAsync(0); });
}
/** Tarayıcının Geri düğmesi: gerçek jsdom tarihçesi (geçiş jsdom'un zamanlayıcısında koşar → sahte saat ilerletilir). */
async function geri() {
  await act(async () => { window.history.back(); await vi.advanceTimersByTimeAsync(50); });
}

const adres = () => window.location.pathname + window.location.search;
/** Kenar menüsünde ŞU AN vurgulu alt ögeler (App'in kendi çizimi: `text-brand font-semibold`). */
const aktifAltOgeler = (kap: HTMLElement) => [...kap.querySelectorAll('aside button')]
  .filter(b => /\btext-brand\b/.test(b.className) && /\bfont-semibold\b/.test(b.className)).map(b => (b.textContent ?? '').trim());
const menuDugmesi = (kap: HTMLElement, etiket: string) => {
  const d = [...kap.querySelectorAll('aside button')].find(b => (b.textContent ?? '').trim() === etiket);
  if (!d) throw new Error(`kenar menüsünde «${etiket}» yok`);
  return d;
};
const mizan = MUHASEBE_MENU.find(m => m.id === 'mizan')?.tr ?? '';
const bilanco = MUHASEBE_MENU.find(m => m.id === 'bilanco')?.tr ?? '';
const hitSayisi = () => istekler.filter(i => i.yontem === 'POST' && i.yol === '/api/hit').length;

describe('Gerçek App: açılış adresten (alt sekme)', () => {
  it('`/muhasebe/mizan` ile açılış Mizan\'ı gösterir; adres korunur, yeni tarihçe kaydı yok', async () => {
    const onceki = window.history.length;
    const { container } = await ac('/muhasebe/mizan');
    expect(aktifAltOgeler(container)).toEqual([mizan]);
    expect(adres()).toBe('/muhasebe/mizan');
    expect(window.history.length).toBe(onceki + 1);   // yalnız testin kendi `pushState`i
  });

  it('kenar menüden alt sekmeye tıklama adresi değiştirir, Geri önceki alt sekmeye döner', async () => {
    const { container } = await ac('/muhasebe/mizan');
    fireEvent.click(menuDugmesi(container, bilanco));
    await ilerlet(100);
    expect(adres()).toBe('/muhasebe/bilanco');
    expect(aktifAltOgeler(container)).toEqual([bilanco]);
    await geri();
    expect(adres()).toBe('/muhasebe/mizan');
    expect(aktifAltOgeler(container)).toEqual([mizan]);
  });

  it('Admin «Audit Log» alt sekmesi kenar menüde vurgulanır (`/admin/auditlog`)', async () => {
    const { container } = await ac('/admin/auditlog');
    expect(aktifAltOgeler(container)).toEqual(['Audit Log']);
    expect(adres()).toBe('/admin/denetim-kaydi');
  });

  it('yeni adres `/admin/denetim-kaydi` aynı alt sekmeyi açar', async () => {
    const { container } = await ac('/admin/denetim-kaydi');
    expect(aktifAltOgeler(container)).toEqual(['Audit Log']);
    expect(adres()).toBe('/admin/denetim-kaydi');
  });

  it('kenar menüden Tedarikçiler → `/satin-alma/tedarikciler`', async () => {
    const { container } = await ac('/satin-alma');
    fireEvent.click(menuDugmesi(container, oc('tr').tedarikciler));
    await ilerlet(100);
    expect(adres()).toBe('/satin-alma/tedarikciler');
    expect(aktifAltOgeler(container)).toEqual([oc('tr').tedarikciler]);
  });

  it.each(['/satin-alma/suppliers', '/satin-alma/tedarikciler'])('`%s` açılışı Tedarikçiler ekranıdır; adres yeni addadır', async (yol) => {
    const { container } = await ac(yol);
    expect(durum.altKimlikleri[0]).toBe('suppliers');
    expect(aktifAltOgeler(container)).toEqual([oc('tr').tedarikciler]);
    expect(adres()).toBe('/satin-alma/tedarikciler');
  });
});

describe('Gerçek App: alt sekme veri abonelikleri rol çözülünce başlar', () => {
  const ornekler: Array<[string, string, string?]> = [
    ['/muhasebe/masraf', 'masraflar'],
    ['/lojistik/canli', 'vehiclePositions'],
    ['/satin-alma/satin-butce', 'purchaseBudgets', '/satin-alma/butce'],   // eski adres: yenisine düzelir
    ['/satin-alma/butce', 'purchaseBudgets'],
  ];
  for (const [yol, koleksiyon, kurali = yol] of ornekler) {
    it(`${yol}: rol çözülmeden «${koleksiyon}» aboneliği yok; çözülünce var`, async () => {
      const anahtar = `GET ${kendiYolu()}`;
      durum.askiyaAl.add(anahtar);
      await ac(yol, 1_000);
      expect(durum.dinleyiciler).not.toContain(koleksiyon);
      await birak(anahtar, 200, { data: { role: 'Admin', companyId: 'sirket-1', name: 'Alt Sekme' } });
      await ilerlet(2_000);
      expect(durum.dinleyiciler).toContain(koleksiyon);
      expect(adres()).toBe(kurali);
    });
  }
});

describe('Gerçek App: tembel başlangıç — İLK çizimde alt sekme adrestekidir (ikinci güncelleme beklenmez)', () => {
  // `useSekmeVerileri` yalnız bazı alt sekme durumlarını alır; öteki üst sekmelerde (CRM, Raporlar, Admin) ilk çizimde ekranın
  // gösterdiği alt sekme, adres kancasına verilen kimliktir (App'in `altSekmeKimligiDurumdan`ı: sekme durumundan okunur).
  const tablo: Array<[string, string, Record<string, string> | null]> = [
    ['/lojistik/depo', 'depo', { lojistikTab: 'depo' }],
    ['/muhasebe/masraf', 'masraf', { muhasebeTab: 'masraf' }],
    // Muhasebe İÇ sekmesi: `muhasebeAccountingTab`in tembel başlangıcı sabit `'faturalar'` yazılırsa kimlik `faturalar` çıkar (kırmızı).
    ['/muhasebe/mizan', 'mizan', { muhasebeTab: 'genel' }],
    ['/satin-alma/satin-butce', 'satin-butce', { purchasingSubTab: 'satin-butce' }],
    ['/satin-alma/butce', 'satin-butce', { purchasingSubTab: 'satin-butce' }],
    ['/crm/musteriler', 'musteriler', null],
    ['/reports/analitik', 'analitik', null],
    ['/admin/users', 'users', null],
  ];
  it.each(tablo)('%s: ilk çağrıda alt sekme «%s»', async (yol, kimlik, veriNitelikleri) => {
    await ac(yol, 0);
    expect(durum.altKimlikleri[0]).toBe(kimlik);
    expect(durum.veriCagrilari.length).toBeGreaterThan(0);
    // Veri kancasına giden ham durum (Muhasebe'de rapor kimliği `muhasebeTab`e, iç sekme `genel`e iner) İLK çağrıda doğrudur.
    if (veriNitelikleri) expect(durum.veriCagrilari[0]).toMatchObject(veriNitelikleri);
  });
});

describe('Gerçek App: kendiliğinden değişim işareti dış rolde asılı kalmaz', () => {
  it('dış rol pano adresiyle girer; aynı sekmede personel girer → ilk menü tıklaması tarihçeyi bir UZATIR (`replace` değil)', async () => {
    durum.rol = 'Dealer';
    const { container } = await ac('/dashboard');
    expect(adres()).toBe('/');
    expect(aktifAltOgeler(container)).toEqual([]);   // dış rol kabuğu: kenar menü yok
    // Oturum AYNI App örneğinde değişir (çıkış + giriş, sayfa yenilenmeden): rol kapısı işareti dış rolde asılı kalmış olamaz.
    durum.rol = 'Admin';
    await act(async () => { await durum.oturumCb?.(durum.kullanici); await vi.advanceTimersByTimeAsync(2_000); });
    await ilerlet(1_000);
    const onceki = window.history.length;
    fireEvent.click(menuDugmesi(container, oc('tr').crm_satis));
    await ilerlet(100);
    expect(adres()).toBe('/crm');
    expect(window.history.length).toBe(onceki + 1);
  });
});

describe('Gerçek App: yetkisiz rol ve Admin → tenants', () => {
  it('yetkisiz rol `/admin` açar → panoya `replace` (yeni kayıt yok); alt parça da gider', async () => {
    durum.rol = 'Sales';
    const onceki = window.history.length;
    await ac('/admin/users');
    expect(adres()).toBe('/');
    expect(window.history.length).toBe(onceki + 1);   // yalnız testin `pushState`i: panoya inmek tarihçeyi büyütmedi
  });

  it('`/admin/tenants`: süper yönetici yanıtı gecikirken adres korunur; «değil» dönünce `/admin`e `replace`', async () => {
    durum.askiyaAl.add('GET /api/superadmin/me');
    const onceki = window.history.length;
    await ac('/admin/tenants');
    expect(adres()).toBe('/admin/musteri-yonetimi');
    await birak('GET /api/superadmin/me', 200, { isSuperAdmin: false });
    await ilerlet(500);
    expect(adres()).toBe('/admin');
    expect(window.history.length).toBe(onceki + 1);
  });

  it('süper yönetici ise `/admin/tenants` korunur', async () => {
    durum.kalici['GET /api/superadmin/me'] = [200, { isSuperAdmin: true }];
    await ac('/admin/tenants');
    expect(adres()).toBe('/admin/musteri-yonetimi');
  });

  it('süper yönetici yeni adresle de açar', async () => {
    durum.kalici['GET /api/superadmin/me'] = [200, { isSuperAdmin: true }];
    await ac('/admin/musteri-yonetimi');
    expect(adres()).toBe('/admin/musteri-yonetimi');
  });

  it('istek hata verirse düşürülmez (bilinmiyor ≠ değil)', async () => {
    durum.kalici['GET /api/superadmin/me'] = [500, { error: 'hata' }];
    await ac('/admin/tenants');
    expect(adres()).toBe('/admin/musteri-yonetimi');
  });
});

describe('Gerçek App: eski adresler ve sorgu', () => {
  it('`/analytics` → `/reports/analitik` (sorgu korunur); `sessionStorage` yazılmaz', async () => {
    window.history.pushState({}, '', '/analytics?donem=ay');
    vi.resetModules();
    await import('../App');
    expect(adres()).toBe('/reports/analitik?donem=ay');
    expect(sessionStorage.getItem('cetpa:raporSekmesi')).toBeNull();
  }, 180_000);

  it('kaynak: `sessionStorage` göç bloğu silindi', () => {
    const kod = kodSatirlari(join(SRC_KOK, 'App.tsx')).map(s => s.kod).join('\n');
    expect(kod).not.toContain('cetpa:raporSekmesi');
    expect(kod).toContain("subId: 'a-auditlog'");
  });

  it('`/orders?kaynak=magaza` açılışı sorguyu korur; CRM\'e geçince sorgu gider', async () => {
    const { container } = await ac('/orders?kaynak=magaza');
    expect(adres()).toBe('/orders?kaynak=magaza');
    fireEvent.click(menuDugmesi(container, oc('tr').crm_satis));
    await ilerlet(100);
    expect(adres()).toBe('/crm');
  });
});

describe('Trafik (istemci): alt sekme geçişi gönderim yapmaz, üst sekme geçişi yapar', () => {
  it('CRM içinde alt sekme değişimi sayaca gitmez; Lojistik\'e geçiş gider', async () => {
    const { container } = await ac('/crm');
    const t0 = hitSayisi();
    fireEvent.click(menuDugmesi(container, oc('tr').musteriler));
    await ilerlet(100);
    expect(adres()).toBe('/crm/musteriler');
    expect(hitSayisi()).toBe(t0);
    fireEvent.click(menuDugmesi(container, 'Lojistik & Depo'));
    await ilerlet(100);
    expect(adres()).toBe('/lojistik');
    expect(hitSayisi()).toBe(t0 + 1);
  });
});

describe('Gerçek App: menüden kalkan «Tahsilat Takibi» adresi', () => {
  it('`/muhasebe/tahsilat-takip` açılışı «Tahsilat»tır; adres `/muhasebe/tahsilat`, tarihçe yalnız testin kaydı kadar uzar', async () => {
    const onceki = window.history.length;
    const { container } = await ac('/muhasebe/tahsilat-takip');
    expect(aktifAltOgeler(container)).toEqual(['Tahsilat']);
    expect(adres()).toBe('/muhasebe/tahsilat');
    expect(window.history.length).toBe(onceki + 1);
    expect(() => menuDugmesi(container, 'Tahsilat Takibi')).toThrow();
  });
});

describe('Gerçek App: menüden kalkan «P & L» adresleri', () => {
  const gelirGider = MUHASEBE_MENU.find(m => m.id === 'gelir')?.tr ?? '';

  it.each(['/muhasebe/kar-zarar', '/muhasebe/pnl'])('`%s` açılışı «Gelir/Gider»dir; adres `/muhasebe/gelir`, tarihçe yalnız testin kaydı kadar uzar', async (yol) => {
    const onceki = window.history.length;
    const { container } = await ac(yol);
    expect(gelirGider).not.toBe('');
    expect(aktifAltOgeler(container)).toEqual([gelirGider]);
    expect(adres()).toBe('/muhasebe/gelir');
    expect(window.history.length).toBe(onceki + 1);
    expect(() => menuDugmesi(container, 'P & L')).toThrow();
  });
});

describe('Gerçek App: menüden kalkan iki KDV raporunun adresi', () => {
  const kdv = MUHASEBE_MENU.find(m => m.id === 'kdv')?.tr ?? '';

  it.each([['/muhasebe/kdv-analiz', 'KDV Analizi'], ['/muhasebe/kdv-mutabakat', 'KDV Mutabakat']])('`%s` açılışı «KDV»dir; adres `/muhasebe/kdv`, tarihçe yalnız testin kaydı kadar uzar', async (yol, eskiAd) => {
    const onceki = window.history.length;
    const { container } = await ac(yol);
    expect(kdv).not.toBe('');
    expect(aktifAltOgeler(container)).toEqual([kdv]);
    expect(adres()).toBe('/muhasebe/kdv');
    expect(window.history.length).toBe(onceki + 1);
    expect(() => menuDugmesi(container, eskiAd)).toThrow();
  });
});

// Bu blok dosyanın SONUNDA durur: Geri ile tarihçe imleci geride kalır; ardından gelen bir testin `history.length` sayımı
// (`ac()`den ÖNCE ölçenler) bozulurdu. Buraya yeni test eklenirse bu bloğun ÜSTÜNE eklenmelidir.
describe('Gerçek App: Geri ile yetkisiz adrese dönüş tuzağa düşürmez (D1-a)', () => {
  it('yetkili adresten CRM\'e geçilir, sonra rol düşer: Geri yetkisiz adrese DÖNMEZ (kayıt panoyla değişir); bir daha Geri önceki sayfaya çıkar', async () => {
    window.history.pushState({}, '', '/orders');
    const { container } = await ac('/admin/users');
    expect(adres()).toBe('/admin/kullanicilar');
    fireEvent.click(menuDugmesi(container, oc('tr').crm_satis));
    await ilerlet(100);
    expect(adres()).toBe('/crm');
    // Oturum AYNI App örneğinde yetkisiz role iner (sayfa yenilenmeden).
    durum.rol = 'Sales';
    await act(async () => { await durum.oturumCb?.(durum.kullanici); await vi.advanceTimersByTimeAsync(2_000); });
    await ilerlet(1_000);
    expect(adres()).toBe('/crm');
    await geri(); await ilerlet(500);
    expect(adres()).toBe('/');            // `/admin/users` kaydı panoyla DEĞİŞTİ (yeni kayıt eklenmedi)
    await geri(); await ilerlet(500);
    expect(adres()).toBe('/orders');      // tuzak yok: önceki sayfaya çıkılır
  });

  it('yetkili adresten panoya geçilir, sonra rol düşer: Geri panoda kalır; bir daha Geri önceki sayfaya çıkar (tuzak yok)', async () => {
    window.history.pushState({}, '', '/orders');
    const { container } = await ac('/admin/users');
    fireEvent.click(menuDugmesi(container, oc('tr').panel));
    await ilerlet(100);
    expect(adres()).toBe('/');
    durum.rol = 'Sales';
    await act(async () => { await durum.oturumCb?.(durum.kullanici); await vi.advanceTimersByTimeAsync(2_000); });
    await ilerlet(1_000);
    await geri(); await ilerlet(500);
    expect(adres()).toBe('/');            // Geri yetkisiz `/admin/users`e döndü → kapı panoya `replace` ile düşürdü
    await geri(); await ilerlet(500);
    expect(adres()).toBe('/orders');
  });
});
