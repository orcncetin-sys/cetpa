// @vitest-environment jsdom
/**
 * errorLogger.test.ts — tarayıcı hata bildiriminin İSTEMCİ yarısı (YY-1.1 K1 · K3 · K4; 12.12.2026). Sahte olan yalnız dış dünya:
 * Firebase kimliği ve `fetch`. Sunucunun kuralları `src/server/istemciHatasi*.test.ts`'te; gerçek `App` ile uçtan uca ölçüm
 * `src/components/HataBildirimi.uygulama.test.tsx`'te.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const oturum = vi.hoisted(() => ({
  kullanici: { uid: 'u1', email: 'kisi@ornek.test', getIdToken: async () => 'belirtec-1' } as { uid: string; email: string; getIdToken: () => Promise<string> } | null,
}));
vi.mock('firebase/auth', () => ({ getAuth: () => ({ get currentUser() { return oturum.kullanici; } }) }));

import { baglamiAyarla, hataKaydiniSifirla, hatayiBildir, initErrorLogger } from './errorLogger';
import { reportSilentError, setErrorReporter } from '../lib/errorSink';
import { logFirestoreError, OperationType } from '../utils/firebase';

interface Giden { yol: string; yontem: string; basliklar: Record<string, string>; govde: Record<string, unknown> }
let giden: Giden[] = [];
let yanitDurumu = 200;
let fetchPatlasin = false;
const bekle = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-12T10:00:00+03:00'));
  giden = []; yanitDurumu = 200; fetchPatlasin = false;
  oturum.kullanici = { uid: 'u1', email: 'kisi@ornek.test', getIdToken: async () => 'belirtec-1' };
  window.history.pushState({}, '', '/muhasebe');
  hataKaydiniSifirla();
  baglamiAyarla({ altSekme: '', rolsuz: false });
  vi.stubGlobal('fetch', vi.fn(async (yol: string, init?: RequestInit) => {
    if (fetchPatlasin) throw new TypeError('Failed to fetch');
    giden.push({
      yol, yontem: init?.method ?? 'GET', basliklar: (init?.headers ?? {}) as Record<string, string>,
      govde: init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {},
    });
    return new Response('{}', { status: yanitDurumu });
  }));
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); setErrorReporter(null); });

describe('gönderim', () => {
  it('yeni uca POST: kimlik başlığı + JSON; gövdede sekme KİMLİĞİ, alt sekme, yol; e-posta ve kullanıcı kimliği YOK', async () => {
    baglamiAyarla({ altSekme: 'faturalar' });
    hatayiBildir({ tur: 'react-sinir', ileti: 'a.localeCompare is not a function', yigin: 'TypeError\n    at x (https://h/assets/Muhasebe-DXcj3p0a.js:1701:32)', bilesenYigini: '\n    at MuhasebePage' });
    await bekle();
    expect(giden).toHaveLength(1);
    const g = giden[0];
    expect(g.yol).toBe('/api/istemci-hatasi');
    expect(g.yontem).toBe('POST');
    expect(g.basliklar.Authorization).toBe('Bearer belirtec-1');
    expect(g.basliklar['Content-Type']).toBe('application/json');
    expect(g.govde).toMatchObject({ tur: 'react-sinir', sekme: 'muhasebe', altSekme: 'faturalar', yol: '/muhasebe', ileti: 'a.localeCompare is not a function' });
    expect(g.govde.bilesenYigini).toContain('MuhasebePage');
    const metin = JSON.stringify(g.govde);
    expect(metin).not.toContain('kisi@ornek.test');
    expect(g.govde).not.toHaveProperty('userEmail');
    expect(g.govde).not.toHaveProperty('userId');
    expect(g.govde).not.toHaveProperty('companyId');
  });

  it('kişisel veri istemcide de süzülür (e-posta, jeton, kullanıcı bilgili adres, sorgu)', async () => {
    hatayiBildir({ tur: 'error', ileti: 'Hata kisi@ornek.test https://u:p@h.test/a.js?davet=GIZLI:3:4', yigin: `Bearer ${'a1'.repeat(30)}` });
    await bekle();
    const g = JSON.stringify(giden[0].govde);
    expect(g).toContain('«e-posta»');
    expect(g).not.toContain('kisi@ornek.test');
    expect(g).not.toContain('GIZLI');
    expect(g).not.toContain('u:p@');
    expect(g).toContain('https://h.test/a.js:3:4');
    expect(g).toContain('«gizli»');
  });

  it('alanlar sınıra kırpılır (ileti 1.000, yığın 3.000, bileşen yığını 2.000)', async () => {
    hatayiBildir({ tur: 'error', ileti: 'ç'.repeat(5_000), yigin: 'y'.repeat(9_000), bilesenYigini: 'b'.repeat(9_000) });
    await bekle();
    const g = giden[0].govde as Record<string, string>;
    expect(g.ileti).toHaveLength(1_000);
    expect(g.yigin).toHaveLength(3_000);
    expect(g.bilesenYigini).toHaveLength(2_000);
  });

  it('14 KB üstü gövde kırpılır: önce yığın, sonra bileşen yığını; gövde eşiği aşmaz', async () => {
    // Euro işareti UTF-8'de 3 bayt: alan sınırlarında bile gövde 14 KB'ı aşar (1.000 + 3.000 + 2.000 karakter × 3 bayt = 18 KB).
    hatayiBildir({ tur: 'error', ileti: '€'.repeat(1_000), yigin: '€'.repeat(3_000), bilesenYigini: '€'.repeat(2_000), kaynak: '€'.repeat(200) });
    await bekle();
    const bayt = new TextEncoder().encode(JSON.stringify(giden[0].govde)).length;
    expect(bayt).toBeLessThanOrEqual(14 * 1024);
    const g = giden[0].govde as Record<string, string>;
    expect(g.ileti).toHaveLength(1_000);                      // ileti KORUNUR
    expect(g.yigin.length).toBeLessThan(3_000);               // önce yığın kısaldı
    expect(g.bilesenYigini).toHaveLength(2_000);              // bileşen yığını henüz dokunulmadı
  });

  it('14 KB aşımı yığın silinince de sürüyorsa bileşen yığını kırpılır', async () => {
    // Denetim karakteri JSON'da `\u0001` (6 bayt): ileti + kaynak tek başına ~7 KB, bileşen yığını ~12 KB; yığın silinse de aşım sürer.
    hatayiBildir({ tur: 'error', ileti: '\u0001'.repeat(1_000), yigin: '\u0001'.repeat(3_000), bilesenYigini: '\u0001'.repeat(2_000), kaynak: '\u0001'.repeat(200) });
    await bekle();
    const g = giden[0].govde as Record<string, string>;
    expect(new TextEncoder().encode(JSON.stringify(g)).length).toBeLessThanOrEqual(14 * 1024);
    expect(g.yigin).toBeUndefined();
    expect(g.bilesenYigini.length).toBeLessThan(2_000);
  });

  it('gömülü sürüm kimliği meta etiketten gider; geçersizse hiç gönderilmez', async () => {
    document.head.innerHTML = '<meta name="cetpa-surum" content="0123456789abcdef">';
    hatayiBildir({ tur: 'error', ileti: 'bir' });
    await bekle();
    expect(giden[0].govde.surum).toBe('0123456789abcdef');
    document.head.innerHTML = '<meta name="cetpa-surum" content="kisa">';
    hatayiBildir({ tur: 'error', ileti: 'iki' });
    await bekle();
    expect(giden[1].govde).not.toHaveProperty('surum');
    document.head.innerHTML = '';
  });
});

describe('oturum ve rol', () => {
  it('oturum YOKKEN hiç istek atılmaz VE anahtar işaretlenmez: oturum açılınca aynı hata gönderilir', async () => {
    oturum.kullanici = null;
    hatayiBildir({ tur: 'error', ileti: 'giriş ekranı hatası' });
    await bekle();
    expect(giden).toEqual([]);
    oturum.kullanici = { uid: 'u1', email: 'kisi@ornek.test', getIdToken: async () => 'belirtec-1' };
    hatayiBildir({ tur: 'error', ileti: 'giriş ekranı hatası' });
    await bekle();
    expect(giden).toHaveLength(1);
  });

  it('rolsüz hesapta (bağlamda `rolsuz`) hiç istek atılmaz; rol gelince atılır', async () => {
    baglamiAyarla({ rolsuz: true });
    hatayiBildir({ tur: 'error', ileti: 'rolsüz hata' });
    await bekle();
    expect(giden).toEqual([]);
    baglamiAyarla({ rolsuz: false });
    hatayiBildir({ tur: 'error', ileti: 'rolsüz hata' });
    await bekle();
    expect(giden).toHaveLength(1);
  });

  it('belirteç alınamazsa istek yok ve uygulama kırılmaz', async () => {
    oturum.kullanici = { uid: 'u1', email: 'x', getIdToken: async () => { throw new Error('belirteç yok'); } };
    expect(() => hatayiBildir({ tur: 'error', ileti: 'bir' })).not.toThrow();
    await bekle();
    expect(giden).toEqual([]);
  });
});

describe('tekilleştirme', () => {
  it('anahtar yalnız 2xx sonrası işaretlenir: 5 dk içinde aynı hata tek istek, sonra yine gider', async () => {
    hatayiBildir({ tur: 'error', ileti: 'tekrar eden hata' });
    await bekle();
    hatayiBildir({ tur: 'error', ileti: 'tekrar eden hata' });
    await bekle();
    expect(giden).toHaveLength(1);
    vi.setSystemTime(new Date('2026-12-12T10:05:01+03:00'));
    hatayiBildir({ tur: 'error', ileti: 'tekrar eden hata' });
    await bekle();
    expect(giden).toHaveLength(2);
  });

  it('aynı hata sınır + küresel yoldan eşzamanlı gelirse TEK istek (tür anahtara girmez)', async () => {
    hatayiBildir({ tur: 'react-sinir', ileti: 'çift yol', yigin: 's' });
    hatayiBildir({ tur: 'error', ileti: 'çift yol' });
    await bekle();
    expect(giden).toHaveLength(1);
  });

  it('farklı sekmede aynı ileti AYRI sayılır (anahtar = ileti + sekme)', async () => {
    hatayiBildir({ tur: 'error', ileti: 'ortak ileti' });
    await bekle();
    window.history.pushState({}, '', '/crm');
    hatayiBildir({ tur: 'error', ileti: 'ortak ileti' });
    await bekle();
    expect(giden.map(g => g.govde.sekme)).toEqual(['muhasebe', 'crm']);
  });

  it('başarısız (5xx) gönderimde anahtar işaretlenmez: sonraki aynı hata yine gider', async () => {
    yanitDurumu = 500;
    hatayiBildir({ tur: 'error', ileti: 'sunucu düştü' });
    await bekle();
    yanitDurumu = 200;
    hatayiBildir({ tur: 'error', ileti: 'sunucu düştü' });
    await bekle();
    expect(giden).toHaveLength(2);
  });

  it('429: 1 dakika susar, sonra yine gönderir (yeniden deneme yok)', async () => {
    yanitDurumu = 429;
    hatayiBildir({ tur: 'error', ileti: 'sel' });
    await bekle();
    expect(giden).toHaveLength(1);
    yanitDurumu = 200;
    hatayiBildir({ tur: 'error', ileti: 'sel' });
    await bekle();
    expect(giden).toHaveLength(1);                       // 1 dk dolmadı
    vi.setSystemTime(new Date('2026-12-12T10:01:01+03:00'));
    hatayiBildir({ tur: 'error', ileti: 'sel' });
    await bekle();
    expect(giden).toHaveLength(2);
  });
});

describe('döngü yok', () => {
  it('gönderim hatası (ağ) ikinci istek üretmez, `reportSilentError` ÇAĞIRMAZ, uygulamayı kırmaz', async () => {
    const raporlayici = vi.fn();
    setErrorReporter(raporlayici);
    fetchPatlasin = true;
    expect(() => hatayiBildir({ tur: 'error', ileti: 'ağ yok' })).not.toThrow();
    await bekle();
    expect(giden).toEqual([]);
    expect(raporlayici).not.toHaveBeenCalled();
    expect(vi.mocked(fetch)).toHaveBeenCalledTimes(1);
  });

  it('gönderim sürerken eşzamanlı yeniden giriş (aynı çağrı yığınında) yok sayılır', async () => {
    // Raporlayıcı, kendi gönderimini tetikleyen bir hatayı eşzamanlı bildirirse iç çağrı düşer.
    let ic = 0;
    vi.mocked(fetch).mockImplementationOnce((() => { ic += 1; hatayiBildir({ tur: 'error', ileti: 'iç çağrı' }); return Promise.resolve(new Response('{}')); }) as typeof fetch);
    hatayiBildir({ tur: 'error', ileti: 'dış çağrı' });
    await bekle();
    expect(ic).toBe(1);
    expect(vi.mocked(fetch).mock.calls.length).toBeLessThanOrEqual(2);
  });
});

describe('hatayi bildir: tür eşlemesi (errorSink ve küresel yakalayıcılar)', () => {
  it('errorSink türleri `sessiz` olur; özgün tür ve koleksiyon `kaynak`ta', async () => {
    initErrorLogger();
    reportSilentError('firestore-listener', 'izin yok', 'yığın', { coll: 'orders' });
    await bekle();
    expect(giden[0].govde).toMatchObject({ tur: 'sessiz', kaynak: 'sessiz:firestore-listener:orders' });
  });

  it('`window` `error` olayı `error` türüyle, dosya:satır `kaynak`la gider', async () => {
    initErrorLogger();
    window.dispatchEvent(new ErrorEvent('error', { message: 'Uncaught TypeError: x', filename: 'https://h.test/assets/a.js?t=1', lineno: 3, error: new Error('x') }));
    await bekle();
    expect(giden[0].govde).toMatchObject({ tur: 'error', ileti: 'Uncaught TypeError: x', sekme: 'muhasebe' });
    expect(String(giden[0].govde.kaynak)).toBe('https://h.test/assets/a.js:3');
  });

  it('`unhandledrejection` olayı bildirilir', async () => {
    initErrorLogger();
    const olay = new Event('unhandledrejection') as Event & { reason?: unknown };
    olay.reason = new Error('söz reddedildi');
    window.dispatchEvent(olay);
    await bekle();
    expect(giden[0].govde).toMatchObject({ tur: 'unhandledrejection', ileti: 'söz reddedildi' });
  });

  it('eksik paket hatası (`parca`) iletisi tek tanımdan tanınır', async () => {
    hatayiBildir({ tur: 'react-sinir', ileti: 'Failed to fetch dynamically imported module: https://h/assets/x.js' });
    await bekle();
    expect(giden[0].govde.tur).toBe('parca');
  });
});

describe('logFirestoreError (tek nokta: işlevin gövdesi)', () => {
  const hata = (durum: number) => Object.assign(new Error(`dbClient GET /orders → ${durum} {}`), { status: durum });
  it('403 (beklenen ret) BİLDİRİLMEZ', async () => {
    logFirestoreError(hata(403), OperationType.LIST, 'orders');
    await bekle();
    expect(giden).toEqual([]);
  });
  it('500 bildirilir: `sessiz`, kaynakta işlem ve yol', async () => {
    logFirestoreError(hata(500), OperationType.LIST, 'orders');
    await bekle();
    expect(giden).toHaveLength(1);
    expect(giden[0].govde).toMatchObject({ tur: 'sessiz' });
    expect(String(giden[0].govde.kaynak)).toContain('orders');
  });
  it('ağ hatası bildirilir; durumu olmayan, ağ olmayan hata bildirilmez', async () => {
    logFirestoreError(new TypeError('Failed to fetch'), OperationType.GET, 'leads');
    await bekle();
    expect(giden).toHaveLength(1);
    logFirestoreError(new Error('bir şey'), OperationType.GET, 'leads/2');
    await bekle();
    expect(giden).toHaveLength(1);
  });
});
