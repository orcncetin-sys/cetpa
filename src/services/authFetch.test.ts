/**
 * authFetch.test.ts — sunucu yeniden başlarken düşen okuma istekleri (şartname «yeniden dene» YD1).
 * Sahte zamanla: yalnız GET yenilenir; yalnız ağ hatası ya da JSON olmayan 502 / 503 / 504.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { authFetch } from './authFetch';

const jeton = vi.hoisted(() => vi.fn());
vi.mock('firebase/auth', () => ({ getAuth: () => ({ currentUser: { getIdToken: jeton } }) }));

const sahte = vi.fn<(girdi: RequestInfo | URL, init?: RequestInit) => Promise<Response>>();

const html = (durum: number) => new Response('<html>ara katman</html>', { status: durum, headers: { 'Content-Type': 'text/html' } });
const govdesiz = (durum: number) => new Response(null, { status: durum });
const json = (durum: number) => new Response('{"success":false}', { status: durum, headers: { 'Content-Type': 'application/json; charset=utf-8' } });
const agHatasi = () => new TypeError('Failed to fetch');

/** Sırayla verilen yanıt / hata; liste biterse sonuncusu tekrarlanır. */
const sirayla = (...adimlar: Array<() => Response | Error | DOMException>) => {
  let i = 0;
  sahte.mockImplementation(async () => {
    const sonuc = adimlar[Math.min(i++, adimlar.length - 1)]();
    if (!(sonuc instanceof Response)) throw sonuc;
    return sonuc;
  });
};

/** Sözün sonucunu yakalar (sahte zaman ilerlerken işlenmemiş ret kalmasın). */
const izle = (soz: Promise<Response>) => {
  const durum: { yanit?: Response; hata?: unknown } = {};
  soz.then(y => { durum.yanit = y; }, (e: unknown) => { durum.hata = e; });
  return durum;
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('fetch', sahte);
  sahte.mockReset();
  let sayac = 0;
  jeton.mockReset();
  jeton.mockImplementation(async () => `jeton-${++sayac}`);
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('authFetch — okuma isteği yeniden denenir', () => {
  it('HTML 502, 502, JSON 200 → tek çağrıda 200; 2 ve 5 saniye bekler', async () => {
    sirayla(() => html(502), () => html(502), () => json(200));
    const d = izle(authFetch('/api/x'));
    await vi.advanceTimersByTimeAsync(1999);
    expect(sahte).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(sahte).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(4999);
    expect(sahte).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(d.yanit?.status).toBe(200);
    expect(sahte).toHaveBeenCalledTimes(3);
  });

  it('dört ağ hatası + 200 → 200 (bekleme toplamı 32 saniye)', async () => {
    sirayla(agHatasi, agHatasi, agHatasi, agHatasi, () => json(200));
    const d = izle(authFetch('/api/x', { method: 'GET' }));
    await vi.advanceTimersByTimeAsync(31_999);
    expect(sahte).toHaveBeenCalledTimes(4);
    await vi.advanceTimersByTimeAsync(1);
    expect(d.yanit?.status).toBe(200);
    expect(sahte).toHaveBeenCalledTimes(5);
  });

  it('beş kez HTML 503 → 503 döner, altıncı istek yok', async () => {
    sirayla(() => html(503));
    const d = izle(authFetch('/api/x'));
    await vi.advanceTimersByTimeAsync(120_000);
    expect(d.yanit?.status).toBe(503);
    expect(sahte).toHaveBeenCalledTimes(5);
  });

  it('beş kez ağ hatası → son hata çağırana döner', async () => {
    sirayla(agHatasi);
    const d = izle(authFetch('/api/x'));
    await vi.advanceTimersByTimeAsync(120_000);
    expect(d.hata).toBeInstanceOf(TypeError);
    expect(sahte).toHaveBeenCalledTimes(5);
  });

  it('gövdesiz 504 yenilenir', async () => {
    sirayla(() => govdesiz(504), () => json(200));
    const d = izle(authFetch('/api/x'));
    await vi.advanceTimersByTimeAsync(2000);
    expect(d.yanit?.status).toBe(200);
  });

  it('her denemede jeton yeniden alınır', async () => {
    sirayla(() => html(502), () => json(200));
    izle(authFetch('/api/x'));
    await vi.advanceTimersByTimeAsync(2000);
    const yetkiler = sahte.mock.calls.map(c => (c[1]?.headers as Record<string, string>).Authorization);
    expect(yetkiler).toEqual(['Bearer jeton-1', 'Bearer jeton-2']);
  });
});

describe('authFetch — yenilenmeyenler', () => {
  const tekIstek = async (yanit: () => Response | Error | DOMException, init?: RequestInit) => {
    sirayla(yanit);
    const d = izle(authFetch('/api/x', init));
    await vi.advanceTimersByTimeAsync(120_000);
    expect(sahte).toHaveBeenCalledTimes(1);
    return d;
  };

  it('JSON 503 uygulamanın kendi yanıtıdır: tek istek, gövde okunmadan döner', async () => {
    const d = await tekIstek(() => json(503));
    expect(d.yanit?.status).toBe(503);
    expect(d.yanit?.bodyUsed).toBe(false);
  });

  it.each(['POST', 'PUT', 'PATCH', 'DELETE', 'post'])('%s: HTML 502 → tek istek', async method => {
    expect((await tekIstek(() => html(502), { method })).yanit?.status).toBe(502);
  });

  it('POST ağ hatası → tek istek', async () => {
    expect((await tekIstek(agHatasi, { method: 'POST' })).hata).toBeInstanceOf(TypeError);
  });

  it('yöntemi Request nesnesinde olan yazma isteği de yenilenmez', async () => {
    sirayla(() => html(502));
    izle(authFetch(new Request('http://localhost/api/x', { method: 'POST' })));
    await vi.advanceTimersByTimeAsync(120_000);
    expect(sahte).toHaveBeenCalledTimes(1);
  });

  it('500 → tek istek', async () => {
    expect((await tekIstek(() => html(500))).yanit?.status).toBe(500);
  });

  it('AbortError yenilenmez', async () => {
    const d = await tekIstek(() => new DOMException('iptal', 'AbortError'));
    expect((d.hata as DOMException).name).toBe('AbortError');
  });

  it('beklerken iptal edilirse yeni istek yapılmaz; son yanıt döner', async () => {
    sirayla(() => html(502));
    const denetci = new AbortController();
    const d = izle(authFetch('/api/x', { signal: denetci.signal }));
    await vi.advanceTimersByTimeAsync(1000);
    denetci.abort();
    await vi.advanceTimersByTimeAsync(120_000);
    expect(sahte).toHaveBeenCalledTimes(1);
    expect(d.yanit?.status).toBe(502);
  });
});
