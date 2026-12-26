// @vitest-environment node
/**
 * geminiDayanikli.test.ts — hata sınıflandırması, süre bütçeli yeniden deneme ve SDK süre sınırı sözleşmesi.
 * Ağ isteği YOK: SDK sözleşmesinde `fetch` sahtedir, anahtar uydurmadır.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { GoogleGenAI } from '@google/genai';
import { geminiDene, geminiHataMesaji, GENERATE_BUTCE_MS } from './geminiDayanikli';

const ZAMAN_ASIMI_ILETISI = 'Gemini süresinde yanıt vermedi. Birkaç dakika sonra yeniden deneyin.';
const BAGLANTI_ILETISI = 'Sunucu Gemini\'ye bağlanamadı. Birkaç dakika sonra yeniden deneyin.';

describe('geminiHataMesaji — sınıflar', () => {
  it.each([
    ['API key not valid. Please pass a valid API key.', 503, /anahtarı geçersiz/],
    ['429 RESOURCE_EXHAUSTED: quota exceeded', 503, /kotası dolu/],
    ['503 UNAVAILABLE: high demand', 503, /yoğun/],
  ])('«%s» → %i', (hata, kod, ileti) => {
    const r = geminiHataMesaji(new Error(hata));
    expect(r.kod).toBe(kod);
    expect(r.mesaj).toMatch(ileti);
  });

  it.each([
    'The operation was aborted due to timeout',
    'This operation was aborted',
    'Request timed out',
    'AbortError',
    'TimeoutError',
    '{"error":{"status":"DEADLINE_EXCEEDED"}}',
    'Deadline expired before operation could complete.',
    'got status: 504 Gateway',
    'Gemini request timeout: budget exhausted',
  ])('zaman aşımı «%s» → 504', hata => {
    expect(geminiHataMesaji(new Error(hata))).toEqual({ kod: 504, mesaj: ZAMAN_ASIMI_ILETISI });
  });

  it.each([
    'exception TypeError: fetch failed sending request', 'read ECONNRESET', 'connect ECONNREFUSED', 'connect ETIMEDOUT',
    'getaddrinfo ENOTFOUND ornek.test', 'getaddrinfo EAI_AGAIN ornek.test',
  ])('bağlantı «%s» → 502 bağlantı iletisi', hata => {
    expect(geminiHataMesaji(new Error(hata))).toEqual({ kod: 502, mesaj: BAGLANTI_ILETISI });
  });

  it('kalan sınıf: 502 «AI çağrısı başarısız» + ham iletinin başı', () => {
    expect(geminiHataMesaji(new Error('beklenmedik bir şey'))).toEqual({ kod: 502, mesaj: 'AI çağrısı başarısız: beklenmedik bir şey' });
  });
});

describe('geminiDene', () => {
  beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date('2026-01-01T00:00:00.000Z')); });
  afterEach(() => { vi.useRealTimers(); });

  /** Her çağrıda sahte saati `sureMs` ilerletip `hata` fırlatır; aldığı argümanları kaydeder. */
  function cagriKur(sureMs: number, hata = '503 UNAVAILABLE') {
    const argumanlar: unknown[][] = [];
    const cagri = async (...a: unknown[]): Promise<string> => {
      argumanlar.push(a);
      vi.setSystemTime(Date.now() + sureMs);
      throw new Error(hata);
    };
    return { cagri, argumanlar };
  }
  /** Sözü sonucuna bağlar ve beklemeleri sahte saatle yürütür. */
  async function yurut(soz: Promise<unknown>): Promise<unknown> {
    const sonuc = soz.then(d => d, (e: unknown) => e);
    await vi.runAllTimersAsync();
    return sonuc;
  }

  it('bütçesiz: eski davranış — `cagri` argümansız, geçici hatada 3 deneme, son hata fırlar', async () => {
    const k = cagriKur(60_000);
    const e = await yurut(geminiDene(k.cagri));
    expect((e as Error).message).toBe('503 UNAVAILABLE');
    expect(k.argumanlar).toEqual([[], [], []]);
  });

  it('bütçeli: `cagri` kalan süreyi alır ve süre azalır (bekleme de düşülür)', async () => {
    const k = cagriKur(1_000);
    await yurut(geminiDene(k.cagri, 3, GENERATE_BUTCE_MS));
    expect(GENERATE_BUTCE_MS).toBe(90_000);
    expect(k.argumanlar).toEqual([[90_000], [87_000], [82_000]]);
  });

  it('bekleme sonunda tam 10 sn kalıyorsa yeniden dener', async () => {
    const k = cagriKur(18_000);
    await yurut(geminiDene(k.cagri, 2, 30_000));
    expect(k.argumanlar).toEqual([[30_000], [10_000]]);
  });

  it('bekleme sonunda 10 sn\'nin altı kalacaksa BEKLEMEZ ve son hatayı fırlatır', async () => {
    const k = cagriKur(18_001);
    const sonuc = geminiDene(k.cagri, 3, 30_000).then(d => d, (e: unknown) => e);
    await vi.advanceTimersByTimeAsync(0);
    expect(vi.getTimerCount()).toBe(0);
    expect(((await sonuc) as Error).message).toBe('503 UNAVAILABLE');
    expect(k.argumanlar).toHaveLength(1);
  });

  it('hiç deneme yapılamadıysa «budget exhausted» (→ 504)', async () => {
    const k = cagriKur(0);
    const e = await yurut(geminiDene(k.cagri, 3, 9_999));
    expect((e as Error).message).toBe('Gemini request timeout: budget exhausted');
    expect(geminiHataMesaji(e).kod).toBe(504);
    expect(k.argumanlar).toHaveLength(0);
  });

  it('kalıcı hata (zaman aşımı) bütçeliyken de yeniden denenmez', async () => {
    const k = cagriKur(100, 'This operation was aborted');
    await yurut(geminiDene(k.cagri, 3, GENERATE_BUTCE_MS));
    expect(k.argumanlar).toHaveLength(1);
  });
});

describe('SDK sözleşmesi — `httpOptions.timeout` verilince SDK kendi `signal`ını kurar', () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  it('süre verilen çağrıda `init.signal` DOLU (genel 30 sn sarmalı devreye girmez); verilmeyende boş', async () => {
    const initler: (RequestInit | undefined)[] = [];
    vi.stubGlobal('fetch', async (_url: unknown, init?: RequestInit) => {
      initler.push(init);
      return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'tamam' }] } }] }), {
        status: 200, headers: { 'content-type': 'application/json' },
      });
    });
    const istemci = new GoogleGenAI({ apiKey: 'uydurma-anahtar' });
    const r = await istemci.models.generateContent({ model: 'gemini-sinama', contents: 'ping', config: { httpOptions: { timeout: 90_000 } } });
    expect(r.text).toBe('tamam');
    await istemci.models.generateContent({ model: 'gemini-sinama', contents: 'ping' });
    expect(initler).toHaveLength(2);
    expect(initler[0]?.signal).toBeInstanceOf(AbortSignal);
    expect(initler[1]?.signal).toBeFalsy();
  });
});
