/**
 * aiRoutes.test.ts — `setAiHealthProbe` SÖZLEŞMESİ.
 *
 * NEDEN VAR: `aiRoutes` server.ts'teki modül düzeyi `let aiHealthProbe`
 * değişkenine bağlamdaki SETTER ile yazar. Operasyon Bekçisi o değişkeni
 * okuyup `ai_gemini` kontrolünü koşar. Setter hiç çağrılmazsa probe null
 * kalır — ve bu, çalışan bir uygulamada HİÇBİR belirti vermez: rotalar
 * cevap verir, tsc temizdir, boot testi geçer.
 *
 * Bu tam olarak projenin tekrar eden "sessiz ölü kod" sınıfı (ölü
 * useDataSync dinleyicileri aylarca fark edilmemişti). Test, sözleşmeyi
 * çalışma zamanında kanıtlıyor.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { Express } from 'express';
import { aiRoutes, type AiRouteCtx } from './aiRoutes';

/** Rota kaydını yutan sahte Express. */
function sahteApp() {
  const rotalar: string[] = [];
  const kaydet = (yol: string) => { rotalar.push(yol); };
  return {
    rotalar,
    get: (y: string) => kaydet(y), post: (y: string) => kaydet(y),
    put: (y: string) => kaydet(y), patch: (y: string) => kaydet(y),
    delete: (y: string) => kaydet(y),
  };
}

function sahteCtx(setAiHealthProbe: (fn: () => Promise<{ ok: boolean; detail: string }>) => void) {
  const gecir = () => (_req: unknown, _res: unknown, next: () => void) => next();
  return {
    requireAuth: gecir(), requireMfaVerified: gecir(), requireAdmin: gecir(), requireStaff: gecir(),
    validate: <T,>() => null as T | null,
    resolveGeminiClient: async () => null,
    resolveGeminiModel: () => 'gemini-flash-latest',   // parametresiz (2026-10-17, Y1 / K2): model istekten okunmaz
    safeAiError: (m: string) => m,
    geminiKeySource: () => 'none' as const,
    setAiHealthProbe,
  };
}

describe('aiRoutes', () => {
  it('kayıt sırasında AI sağlık sondasını KURAR (bekçi onu okuyor)', () => {
    const setici = vi.fn();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    aiRoutes(sahteApp() as any, sahteCtx(setici) as any);
    expect(setici, 'setAiHealthProbe hiç çağrılmadı — bekçinin ai_gemini kontrolü ölü kalırdı').toHaveBeenCalledTimes(1);
    expect(typeof setici.mock.calls[0][0]).toBe('function');
  });

  it('beş AI ucunu da kaydeder', () => {
    const app = sahteApp();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    aiRoutes(app as any, sahteCtx(() => {}) as any);
    const ai = app.rotalar.filter(y => y.startsWith('/api/ai'));
    expect(ai.length, `kaydedilen: ${app.rotalar.join(', ')}`).toBe(5);
  });
});

/**
 * `ai_gemini` SONDASI — iki deneme + süre (08.12.2026).
 *
 * NEDEN VAR: sonda tek `generateContent` çağrısıydı. 07.12.2026 08:30 koşusunda Gemini 30 sn'lik genel fetch sınırına
 * (server.ts `AbortSignal.timeout(30000)`) takıldı; bekçi günde bir koştuğu için tek gecikme kartı ertesi sabaha kadar kırmızı
 * bıraktı ve ayrıntıda ne süre ne deneme sayısı vardı (tek seferlik mi kalıcı mı ayırt edilemiyordu).
 * KİLİTLENEN: zaman aşımı / geçici hata BİR kez yeniden denenir; anahtar / kota hatası denenmez; ayrıntı süreyi ve denemeyi yazar.
 * Mutasyon (yapılıp geri alındı, raporda): döngü sınırı 2 → 1 kırmızı; `break` koşulu kaldırılınca kırmızı; süre sabitlenince kırmızı.
 */
describe('aiRoutes — ai_gemini sondası', () => {
  const ZAMAN_ASIMI = 'The operation was aborted due to timeout';
  /** Sondayı kurar; `cagri` sahte `generateContent`'tir. Her çağrı sahte saati `sureMs` ilerletir (süre ölçümü sınansın diye). */
  function sonda(cagri: () => Promise<unknown>, sureMs = 0, client: 'var' | 'yok' = 'var') {
    const generateContent = vi.fn(async () => { vi.setSystemTime(Date.now() + sureMs); return cagri(); });
    let kurulan: (() => Promise<{ ok: boolean; detail: string }>) | null = null;
    const ctx = {
      ...sahteCtx(fn => { kurulan = fn; }),
      resolveGeminiClient: async () => (client === 'var' ? { models: { generateContent } } : null),
      geminiKeySource: () => 'firestore' as const,
      safeAiError: (m: string) => m.replace(/key=\S+/g, 'key=***'),
    };
    aiRoutes(sahteApp() as unknown as Express, ctx as unknown as AiRouteCtx);
    if (!kurulan) throw new Error('sonda kurulmadı');
    return { kos: kurulan as () => Promise<{ ok: boolean; detail: string }>, generateContent };
  }
  const sirayla = (...sonuclar: (string | null)[]) => {
    let i = 0;
    return async () => { const s = sonuclar[i++]; if (s) throw new Error(s); return { text: 'pong' }; };
  };

  beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date('2026-12-08T05:30:00.000Z')); });
  afterEach(() => { vi.useRealTimers(); });

  it('ilk denemede yanıt: yeşil, tek çağrı, ayrıntıda süre + deneme + kaynak', async () => {
    const s = sonda(sirayla(null), 1200);
    expect(await s.kos()).toEqual({ ok: true, detail: 'gemini-flash-latest yanıt veriyor (1.2 sn, 1. deneme; kaynak: firestore)' });
    expect(s.generateContent).toHaveBeenCalledTimes(1);
    expect(s.generateContent).toHaveBeenCalledWith({ model: 'gemini-flash-latest', contents: 'ping' });
  });

  it('tek gecikme kırmızı ÜRETMEZ: ilk deneme zaman aşımı, ikincisi yanıt → yeşil, 2. deneme yazılır', async () => {
    const s = sonda(sirayla(ZAMAN_ASIMI, null), 30000);
    expect(await s.kos()).toEqual({ ok: true, detail: 'gemini-flash-latest yanıt veriyor (30.0 sn, 2. deneme; kaynak: firestore)' });
    expect(s.generateContent).toHaveBeenCalledTimes(2);
  });

  it('kalıcı zaman aşımı kırmızı KALIR: iki deneme, ayrıntıda son denemenin süresi ve hata metni', async () => {
    const s = sonda(sirayla(ZAMAN_ASIMI, ZAMAN_ASIMI), 30000);
    expect(await s.kos()).toEqual({ ok: false, detail: `gemini-flash-latest: 2. deneme 30.0 sn: ${ZAMAN_ASIMI}` });
    expect(s.generateContent).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['geçersiz anahtar', 'API key not valid. Please pass a valid API key. key=AIzaGizli'],
    ['kota', '429 RESOURCE_EXHAUSTED: quota exceeded'],
  ])('%s yeniden DENENMEZ (beklemek anlamsız): tek çağrı, kırmızı, hata metni süzgeçten geçer', async (_ad, hata) => {
    const s = sonda(sirayla(hata, null), 400);
    const r = await s.kos();
    expect(r.ok).toBe(false);
    expect(r.detail).toBe(`gemini-flash-latest: 1. deneme 0.4 sn: ${hata.replace(/key=\S+/g, 'key=***')}`);
    expect(s.generateContent).toHaveBeenCalledTimes(1);
  });

  it.each(['503 UNAVAILABLE', 'The model is overloaded. Please try again later.'])('geçici hata «%s» bir kez yeniden denenir', async hata => {
    const s = sonda(sirayla(hata, null), 100);
    expect((await s.kos()).ok).toBe(true);
    expect(s.generateContent).toHaveBeenCalledTimes(2);
  });

  it('anahtar yokken çağrı yapılmaz, «atlandı» yeşil kalır (değişmedi)', async () => {
    const s = sonda(sirayla(null), 0, 'yok');
    expect(await s.kos()).toEqual({ ok: true, detail: 'AI yapılandırılmamış, atlandı' });
    expect(s.generateContent).not.toHaveBeenCalled();
  });
});

/** `/api/ai/generate` — süre bütçesi, zaman aşımının kendi kodu, `systemInstruction` okunmaz. */
describe('aiRoutes — /api/ai/generate', () => {
  type Isleyici = (req: unknown, res: unknown) => Promise<unknown>;

  async function cagir(govde: unknown, uret: () => Promise<{ text: string }>) {
    const generateContent = vi.fn(async (_istek: { config: Record<string, unknown> }) => uret());
    const isleyiciler = new Map<string, Isleyici>();
    const app = {
      ...sahteApp(),
      post: (yol: string, ...zincir: Isleyici[]) => { isleyiciler.set(yol, zincir[zincir.length - 1]); },
    };
    const ctx = { ...sahteCtx(() => {}), resolveGeminiClient: async () => ({ models: { generateContent } }) };
    aiRoutes(app as unknown as Express, ctx as unknown as AiRouteCtx);
    const isleyici = isleyiciler.get('/api/ai/generate');
    if (!isleyici) throw new Error('rota kaydedilmedi');
    let durum = 200; let yanit: unknown;
    const res = { status(k: number) { durum = k; return res; }, json(g: unknown) { yanit = g; return res; } };
    await isleyici({ body: govde }, res);
    return { durum, yanit, generateContent };
  }

  afterEach(() => { vi.restoreAllMocks(); });

  it('modele kalan süre `httpOptions.timeout` olarak geçer; `systemInstruction` GEÇMEZ, `thinkingLevel: HIGH` geçer', async () => {
    const r = await cagir({ prompt: 'merhaba', systemInstruction: 'uydurma talimat', thinkingLevel: 'HIGH' }, async () => ({ text: 'tamam' }));
    expect([r.durum, r.yanit]).toEqual([200, { text: 'tamam' }]);
    const config = r.generateContent.mock.calls[0][0].config;
    const sure = (config.httpOptions as { timeout?: unknown } | undefined)?.timeout;
    expect(typeof sure).toBe('number');
    expect(sure as number).toBeLessThanOrEqual(90_000);
    expect(sure as number).toBeGreaterThan(30_000);
    expect(config).not.toHaveProperty('systemInstruction');
    expect(config.thinkingConfig).toEqual({ thinkingLevel: 'HIGH' });
  });

  it('yeniden denemede modele geçen süre AZALIR (sabit bütçe değil, kalan süre)', async () => {
    vi.useFakeTimers();
    try {
      let n = 0;
      const bekleyen = cagir({ prompt: 'merhaba' }, async () => { n += 1; if (n === 1) throw new Error('503 UNAVAILABLE'); return { text: 'tamam' }; });
      await vi.advanceTimersByTimeAsync(5_000);
      const r = await bekleyen;
      expect(r.durum).toBe(200);
      expect(r.generateContent).toHaveBeenCalledTimes(2);
      const sureler = r.generateContent.mock.calls.map(c => (c[0].config.httpOptions as { timeout: number }).timeout);
      expect(sureler[0]).toBe(90_000);
      expect(sureler[1]).toBeLessThan(sureler[0]);
      expect(sureler[1]).toBeLessThanOrEqual(88_000);
    } finally { vi.useRealTimers(); }
  });

  it('zaman aşımı → 504 ve kendi iletisi', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const r = await cagir({ prompt: 'merhaba' }, async () => { throw new Error('This operation was aborted'); });
    expect([r.durum, r.yanit]).toEqual([504, { error: 'Gemini süresinde yanıt vermedi. Birkaç dakika sonra yeniden deneyin.' }]);
  });
});
