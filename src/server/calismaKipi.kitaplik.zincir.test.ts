// @vitest-environment node
/**
 * Deneme kipi boğazları, GERÇEK `server.ts` + gerçek express zinciri (şartname G1 deneme yalıtımı A3, madde 6–8): kullanıcı
 * oluşturma / silme, çıkışta yenileme iptali, ödeme istemcisi, yapay zekâ çözücüsü ve iki elle koşturma ucu. Sunucu kip
 * tanımsız açılır; kip her boğazda ÇAĞRI anında okunduğu için sınama başına atanır. Her boğaz İKİ yönde.
 *
 * Sahte olan yalnız süreç dışına çıkanlar (kimlik deposu, ödeme ve yapay zekâ kitaplıkları, TLS, veritabanı yerine PGlite,
 * zamanlayıcılar, `fetch`). Hiçbir ortam dosyası yüklenmez, dışarıya istek gitmez; istekler `node:http` ile atılır.
 */
import { describe, it, expect, beforeAll, beforeEach, afterAll, vi } from 'vitest';
import http from 'node:http';
import fs from 'node:fs';
import type { AddressInfo } from 'node:net';

const sahte = vi.hoisted(() => ({
  kimlik: [] as Array<[string, unknown]>,
  odemeOturumu: vi.fn(), odemeImzasi: vi.fn(), yzKur: vi.fn(), tlsBaglan: vi.fn(),
}));

vi.mock('dotenv', () => ({ default: { config: () => ({ parsed: {} }) }, config: () => ({ parsed: {} }) }));
vi.mock('firebase-admin/auth', () => ({
  getAuth: () => ({
    // Belirteç biçimi: "<uid>|<e-posta>" — imza yok; yalnız bu sınamada.
    verifyIdToken: async (t: string) => {
      const [uid, email] = String(t).split('|');
      if (!uid || !email) throw new Error('geçersiz belirteç');
      return { uid, email, email_verified: true };
    },
    revokeRefreshTokens: async (uid: string) => { sahte.kimlik.push(['iptal', uid]); },
    createUser: async (d: unknown) => { sahte.kimlik.push(['ac', d]); return { uid: `acilan-${sahte.kimlik.length}` }; },
    deleteUser: async (uid: string) => { sahte.kimlik.push(['sil', uid]); },
    generatePasswordResetLink: async (e: string) => { sahte.kimlik.push(['baglanti', e]); return 'https://ornek.test/parola'; },
  }),
}));
vi.mock('stripe', () => ({
  default: class { checkout = { sessions: { create: sahte.odemeOturumu } }; webhooks = { constructEvent: sahte.odemeImzasi }; },
}));
vi.mock('@google/genai', async (asil) => ({
  ...(await asil<typeof import('@google/genai')>()),
  GoogleGenAI: class { constructor(secenek: unknown) { sahte.yzKur(secenek); } models = { generateContent: async () => ({ text: 'ok' }) }; },
}));
vi.mock('tls', async () => {
  const { EventEmitter } = await import('node:events');
  const connect = (...a: unknown[]) => {
    sahte.tlsBaglan(...a);
    const soket = new EventEmitter();
    queueMicrotask(() => soket.emit('error', new Error('taklit: TLS yok')));
    return soket;
  };
  return { default: { connect }, connect };
});
vi.mock('nodemailer', () => ({ createTransport: () => ({ sendMail: async () => ({}), verify: async () => true, close: () => undefined }) }));
vi.mock('pg-boss', () => ({
  PgBoss: class { on() {} async start() {} async createQueue() {} async work() {} async send() { return null; } async stop() {} },
}));
vi.mock('node-cron', () => ({ default: { schedule: () => ({ stop() {}, start() {} }), validate: () => true } }));
vi.mock('vite', () => ({ createServer: async () => ({ middlewares: (_q: unknown, _s: unknown, n: () => void) => n() }) }));
vi.mock('pg', async () => {
  const { PGlite } = await import('@electric-sql/pglite');
  const db = new PGlite();
  (globalThis as Record<string, unknown>).__kipKitaplikPg = db;
  const q = async (text: unknown, params?: unknown[]) => {
    let sql = String(text); let p = params;
    if (text && typeof text === 'object') { const o = text as { text: string; values?: unknown[] }; sql = o.text; p = o.values; }
    if (!p || p.length === 0) {
      const r = await db.exec(sql);
      const son = r[r.length - 1];
      if (!son) return { rows: [], rowCount: null };
      return { rows: son.rows, rowCount: son.affectedRows ?? son.rows.length };
    }
    const r = await db.query(sql, p);
    return { rows: r.rows, rowCount: r.affectedRows ?? r.rows.length };
  };
  class Pool { query = q; async connect() { return { query: q, release() {} }; } on() {} async end() {} }
  class Client { query = q; async connect() {} async end() {} on() {} }
  return { default: { Pool, Client }, Pool, Client };
});

vi.setConfig({ testTimeout: 90_000 });

interface Pg { query: (sql: string, p?: unknown[]) => Promise<{ rows: Array<Record<string, unknown>> }> }
const pg = (): Pg => (globalThis as Record<string, unknown>).__kipKitaplikPg as Pg;
const belgeKoy = (coll: string, id: string, data: Record<string, unknown>): Promise<unknown> =>
  pg().query('INSERT INTO docs (coll, id, data) VALUES ($1, $2, $3::jsonb) ON CONFLICT (coll, id) DO UPDATE SET data = EXCLUDED.data', [coll, id, JSON.stringify(data)]);
/** Kullanıcı ve bağ belgelerinin tamamı: «hiçbir yazma olmadı» iddiası bu döküm üzerinden. */
const dokum = async (): Promise<unknown[]> =>
  (await pg().query("SELECT coll, id, data FROM docs WHERE coll IN ('users','musteriHesaplari','opsChecks','auditLogs') ORDER BY coll, id")).rows;
const belge = async (coll: string, id: string): Promise<Record<string, unknown> | undefined> =>
  (await pg().query('SELECT data FROM docs WHERE coll = $1 AND id = $2', [coll, id])).rows[0]?.data as Record<string, unknown> | undefined;

const KIRACI = 'CETPA';
const SUPER_EPOSTA = 'super@ornek.test';
const OPS_JETONU = 'sinama-ops-jetonu-0123456789';
const ILETI = 'Deneme ortamında dış sisteme istek kapalı.';
const eposta = (uid: string): string => `${uid}@ornek.test`;
const belirtec = (uid: string, ep = eposta(uid)): Record<string, string> => ({ Authorization: `Bearer ${uid}|${ep}` });
const YONETICI = belirtec('yonetici-1');
const MUDUR = belirtec('mudur-1');

const gercekFetch = globalThis.fetch;
const disari: string[] = [];
let sunucu: http.Server | undefined;
let kapiNo = 0;
let ipSayaci = 0;

interface Yanit { s: number | undefined; j: Record<string, unknown> }
const istek = (yontem: string, yol: string, basliklar: Record<string, string> = {}, govde?: unknown): Promise<Yanit> => new Promise((coz, reddet) => {
  const veri = govde === undefined ? undefined : JSON.stringify(govde);
  const q = http.request({
    host: '127.0.0.1', port: kapiNo, method: yontem, path: yol, agent: false,
    headers: {
      'X-Forwarded-For': `10.0.0.${++ipSayaci}`, ...basliklar,
      ...(veri !== undefined ? { 'Content-Type': 'application/json', 'Content-Length': String(Buffer.byteLength(veri)) } : {}),
    },
  }, r => {
    const parcalar: Buffer[] = [];
    r.on('data', (p: Buffer) => parcalar.push(p));
    r.on('end', () => {
      let j: Record<string, unknown> = {};
      try { j = JSON.parse(Buffer.concat(parcalar).toString('utf8')) as Record<string, unknown>; } catch { /* düz metin */ }
      coz({ s: r.statusCode, j });
    });
  });
  q.on('error', reddet);
  if (veri !== undefined) q.write(veri);
  q.end();
});

const deneme = (): void => { process.env.CETPA_KIP = 'deneme'; };

beforeAll(async () => {
  for (const ad of Object.keys(process.env)) {
    if (/^(CETPA_KIP|STRIPE|LUCA|SHOPIFY|SMTP|GEMINI|ANTHROPIC|MIKRO|IYZICO|TRENDYOL|HEPSIBURADA|DHL|UPS|FEDEX|YURTICI|MNG|ARAS|WHATSAPP|FIREBASE|GOOGLE_APPLICATION|OPS_|SERVER_TENANT_)/.test(ad)) delete process.env[ad];
  }
  process.env.PORT = '0';
  process.env.NODE_ENV = 'test';
  process.env.DATABASE_URL = 'postgres://sinama/yok';
  process.env.SESSION_TOKEN_SECRET = 'sinama-sirri';
  process.env.SUPER_ADMIN_EMAILS = SUPER_EPOSTA;
  process.env.OPS_SUMMARY_TOKEN = OPS_JETONU;
  process.env.APP_URL = 'https://ornek.test';
  process.env.STRIPE_SECRET_KEY = 'uydurma-odeme-anahtari';
  process.env.MAGAZA_BILDIRIM = 'kapali';
  globalThis.fetch = (async (girdi: unknown) => {
    disari.push(String(girdi));
    return new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;
  for (const y of ['log', 'warn', 'error'] as const) vi.spyOn(console, y).mockImplementation(() => undefined);
  vi.spyOn(fs.promises, 'statfs').mockResolvedValue({ blocks: 1000, bsize: 4096, bavail: 600 } as never);

  const casus = vi.spyOn(http, 'createServer');
  await import('../../server.ts');
  const son = Date.now() + 150_000;
  while (!casus.mock.results.some(r => r.type === 'return') && Date.now() < son) await new Promise(r => setTimeout(r, 50));
  const cagri = casus.mock.calls.findIndex(a => typeof a[0] === 'function');
  sunucu = casus.mock.results[cagri].value as http.Server;
  casus.mockRestore();
  while (sunucu.listening !== true && Date.now() < son) await new Promise(r => setTimeout(r, 50));
  kapiNo = (sunucu.address() as AddressInfo).port;
  while (Date.now() < son) {
    const r = await pg().query("SELECT to_regclass('docs') AS d, to_regclass('mfa_secrets') AS m");
    if (r.rows[0].d && r.rows[0].m) break;
    await new Promise(c => setTimeout(c, 50));
  }
  await belgeKoy('users', 'yonetici-1', { email: eposta('yonetici-1'), role: 'Admin', companyId: KIRACI });
  await belgeKoy('users', 'mudur-1', { email: eposta('mudur-1'), role: 'Manager', companyId: KIRACI });
}, 240_000);

afterAll(async () => {
  globalThis.fetch = gercekFetch;
  delete process.env.CETPA_KIP;
  const s = sunucu;
  if (s) { s.closeAllConnections(); await new Promise<void>(r => s.close(() => r())); }
  vi.restoreAllMocks();
}, 30_000);

beforeEach(() => {
  delete process.env.CETPA_KIP;
  sahte.kimlik.length = 0;
  disari.length = 0;
  for (const c of [sahte.odemeOturumu, sahte.odemeImzasi, sahte.yzKur, sahte.tlsBaglan]) c.mockClear();
});

// SIRA ÖNEMLİ: ayar belgesi önbelleği bu dosyada ilk kez burada dolar.
describe('yapay zekâ çözücüsü (`resolveGeminiClient`)', () => {
  it('deneme: ayar belgesi okunmaz, istemci kurulmaz; kip tanımsızken belgedeki GÜNCEL anahtarla kurulur', async () => {
    await belgeKoy('settings', 'aiConfig', { geminiApiKey: 'uydurma-eski' });
    deneme();
    const kapali = await istek('GET', '/api/ai/status', YONETICI);
    expect([kapali.s, kapali.j]).toEqual([200, { configured: false, source: 'none' }]);
    expect(sahte.yzKur).not.toHaveBeenCalled();
    // Belge deneme çağrısında okunsaydı eski anahtar 5 dakika önbellekte kalırdı.
    await belgeKoy('settings', 'aiConfig', { geminiApiKey: 'uydurma-yeni' });
    delete process.env.CETPA_KIP;
    const acik = await istek('GET', '/api/ai/status', YONETICI);
    expect([acik.s, acik.j.configured]).toEqual([200, true]);
    expect(sahte.yzKur.mock.calls).toEqual([[{ apiKey: 'uydurma-yeni' }]]);
  });
});

describe('kullanıcı oluşturma ucu', () => {
  const govde = { email: 'yeni-satis@ornek.test', role: 'Sales', displayName: 'Yeni Satış' };

  it('deneme: 503 + sabit ileti; kimlik deposu çağrılmaz, hiçbir belge yazılmaz', async () => {
    const once = await dokum();
    deneme();
    const r = await istek('POST', '/api/admin/users', YONETICI, govde);
    expect([r.s, r.j]).toEqual([503, { success: false, error: ILETI }]);
    expect(sahte.kimlik).toEqual([]);
    expect(await dokum()).toEqual(once);
  });

  it('deneme: rol kapısı ÖNCE (Müdür Yönetici açamaz → 403)', async () => {
    deneme();
    const r = await istek('POST', '/api/admin/users', MUDUR, { ...govde, role: 'Admin' });
    expect(r.s).toBe(403);
    expect(sahte.kimlik).toEqual([]);
  });

  it('kip tanımsız: hesap aynı alanlarla açılır', async () => {
    const r = await istek('POST', '/api/admin/users', YONETICI, govde);
    expect(r.s, JSON.stringify(r.j)).toBe(200);
    expect(sahte.kimlik).toEqual([
      ['ac', { email: govde.email, displayName: govde.displayName, password: expect.any(String) }],
      ['baglanti', govde.email],
    ]);
  });
});

describe('kullanıcı silme ucu', () => {
  const kur = async (): Promise<void> => {
    await belgeKoy('users', 'bayi-1', { email: eposta('bayi-1'), role: 'B2B', companyId: KIRACI });
    await belgeKoy('musteriHesaplari', 'bayi-1', {
      companyId: KIRACI, leadId: 'lead-1', cariKod: null, firma: 'Örnek Yapı', durum: 'acik', olusturan: 'yonetici-1',
      olusturma: '2026-01-01T00:00:00.000Z', guncelleme: '2026-01-01T00:00:00.000Z',
    });
  };

  it('deneme: 503; `users` ve bağ belgesi DEĞİŞMEZ, kimlik deposu çağrılmaz', async () => {
    await kur();
    const once = await dokum();
    deneme();
    const r = await istek('DELETE', '/api/admin/users/bayi-1', YONETICI);
    expect([r.s, r.j]).toEqual([503, { success: false, error: ILETI }]);
    expect(sahte.kimlik).toEqual([]);
    expect(await dokum()).toEqual(once);
  });

  it('deneme: rol kapısı ÖNCE (Müdür dış rol hesabını silemez → 403)', async () => {
    await kur();
    deneme();
    expect((await istek('DELETE', '/api/admin/users/bayi-1', MUDUR)).s).toBe(403);
  });

  it('kip tanımsız: bağ kapanır, hesap ve belge silinir', async () => {
    await kur();
    const r = await istek('DELETE', '/api/admin/users/bayi-1', YONETICI);
    expect(r.s, JSON.stringify(r.j)).toBe(200);
    expect(sahte.kimlik).toEqual([['sil', 'bayi-1']]);
    expect(await belge('users', 'bayi-1')).toBeUndefined();
    expect((await belge('musteriHesaplari', 'bayi-1'))?.durum).toBe('kapali');
  });
});

describe('çıkışta yenileme belirteci iptali', () => {
  it('deneme: çıkış başarılı, iptal çağrılmaz', async () => {
    deneme();
    expect((await istek('POST', '/api/db/session/logout', MUDUR, {})).s).toBe(200);
    expect(sahte.kimlik).toEqual([]);
  });

  it('kip tanımsız: oturum sahibinin uid değeriyle çağrılır', async () => {
    expect((await istek('POST', '/api/db/session/logout', MUDUR, {})).s).toBe(200);
    expect(sahte.kimlik).toEqual([['iptal', 'mudur-1']]);
  });
});

describe('ödeme uçları', () => {
  const govde = { planId: 'starter', cycle: 'monthly' };

  it('deneme: «yapılandırılmamış» 503; kitaplık hiç çağrılmaz', async () => {
    deneme();
    for (const yol of ['/api/stripe/create-checkout', '/api/stripe/webhook']) {
      const r = await istek('POST', yol, YONETICI, govde);
      expect([yol, r.s, r.j]).toEqual([yol, 503, { error: 'Stripe not configured.' }]);
    }
    expect(sahte.odemeOturumu).not.toHaveBeenCalled();
    expect(sahte.odemeImzasi).not.toHaveBeenCalled();
  });

  it('kip tanımsız: ödeme oturumu kitaplıktan aynı alanlarla istenir', async () => {
    sahte.odemeOturumu.mockResolvedValueOnce({ url: 'https://ornek.test/odeme' });
    const r = await istek('POST', '/api/stripe/create-checkout', YONETICI, govde);
    expect([r.s, r.j]).toEqual([200, { url: 'https://ornek.test/odeme' }]);
    expect(sahte.odemeOturumu).toHaveBeenCalledTimes(1);
    expect(sahte.odemeOturumu).toHaveBeenCalledWith(expect.objectContaining({
      mode: 'subscription', metadata: { firebaseUid: 'yonetici-1', plan: 'starter', cycle: 'monthly' },
    }));
  });
});

describe('elle koşturma uçları', () => {
  const superBelirtec = belirtec('super-1', SUPER_EPOSTA);
  const jeton = { 'X-Ops-Token': OPS_JETONU };

  it('deneme: ikisi de 503 + sabit ileti; denetim koşmaz, `opsChecks` yazılmaz', async () => {
    const once = await dokum();
    const olcum = vi.mocked(fs.promises.statfs);
    olcum.mockClear();
    deneme();
    const bekci = await istek('POST', '/api/ops/watchdog/run', superBelirtec, {});
    expect([bekci.s, bekci.j]).toEqual([503, { success: false, error: ILETI }]);
    const disk = await istek('POST', '/api/ops/disk-test', jeton, {});
    expect([disk.s, disk.j]).toEqual([503, { success: false, error: ILETI }]);
    expect(sahte.tlsBaglan).not.toHaveBeenCalled();
    expect(olcum).not.toHaveBeenCalled();
    expect(disari).toEqual([]);
    expect(await dokum()).toEqual(once);
  });

  it('deneme: kimlik / jeton kapısı ÖNCE', async () => {
    deneme();
    expect((await istek('POST', '/api/ops/watchdog/run', YONETICI, {})).s).toBe(403);
    expect((await istek('POST', '/api/ops/disk-test', { 'X-Ops-Token': 'yanlis' }, {})).s).toBe(401);
  });

  it('deneme: `GET /api/ops/watchdog` değişmez', async () => {
    deneme();
    expect((await istek('GET', '/api/ops/watchdog', superBelirtec)).s).toBe(200);
  });

  it('kip tanımsız: ikisi de koşar', async () => {
    const bekci = await istek('POST', '/api/ops/watchdog/run', superBelirtec, {});
    expect(bekci.s, JSON.stringify(bekci.j)).toBe(200);
    expect(((bekci.j.result as { checks: unknown[] }).checks).length).toBeGreaterThan(5);
    expect(sahte.tlsBaglan).toHaveBeenCalled();
    const disk = await istek('POST', '/api/ops/disk-test', jeton, {});
    expect([disk.s, disk.j.seviye]).toEqual([200, 'TEST']);
  });
});
