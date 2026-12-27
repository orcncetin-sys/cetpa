// @vitest-environment node
/**
 * Deneme kipinde fatura gönderim ucu, GERÇEK `server.ts` + gerçek express zinciri (şartname G1 deneme yalıtımı § 4):
 * `/api/mikro/fatura/kaydet` gövde kurulurken durur (vergi tablosu okunamaz), siparişe gönderim işareti yazılmaz ve fatura
 * yöntemi için `mikroPost` çağrılmaz. Sunucu deneme kipinde açılır; kip tanımsız yönü aynı sunucuda, sonra sınanır (vergi
 * tablosu bir saat önbellekte kalır: SIRA ÖNEMLİ).
 *
 * Sahte olan yalnız süreç dışına çıkanlar (kimlik deposu, veritabanı yerine PGlite, zamanlayıcılar, `fetch`); `mikroPost`
 * yalnız yöntem adını kaydeden bir sarmalla izlenir, gerçek işlev koşar. İstekler `node:http` ile atılır.
 */
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { FATURA_GONDERIM_ALANI } from '../lib/faturaGonderimi';

const sahte = vi.hoisted(() => ({ yontemler: [] as string[] }));

vi.mock('dotenv', () => ({ default: { config: () => ({ parsed: {} }) }, config: () => ({ parsed: {} }) }));
vi.mock('./mikroClient', async (asil) => {
  const gercek = await asil<typeof import('./mikroClient')>();
  return {
    ...gercek,
    mikroPost: (...a: Parameters<typeof gercek.mikroPost>) => { sahte.yontemler.push(a[0]); return gercek.mikroPost(...a); },
  };
});
vi.mock('firebase-admin/auth', () => ({
  getAuth: () => ({
    verifyIdToken: async (t: string) => {
      const [uid, email] = String(t).split('|');
      if (!uid || !email) throw new Error('geçersiz belirteç');
      return { uid, email, email_verified: true };
    },
    revokeRefreshTokens: async () => undefined,
  }),
}));
vi.mock('pg-boss', () => ({
  PgBoss: class { on() {} async start() {} async createQueue() {} async work() {} async send() { return null; } async stop() {} },
}));
vi.mock('node-cron', () => ({ default: { schedule: () => ({ stop() {}, start() {} }), validate: () => true } }));
vi.mock('vite', () => ({ createServer: async () => ({ middlewares: (_q: unknown, _s: unknown, n: () => void) => n() }) }));
vi.mock('pg', async () => {
  const { PGlite } = await import('@electric-sql/pglite');
  const db = new PGlite();
  (globalThis as Record<string, unknown>).__kipFaturaPg = db;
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
const pg = (): Pg => (globalThis as Record<string, unknown>).__kipFaturaPg as Pg;
const belgeKoy = (coll: string, id: string, data: Record<string, unknown>): Promise<unknown> =>
  pg().query('INSERT INTO docs (coll, id, data) VALUES ($1, $2, $3::jsonb) ON CONFLICT (coll, id) DO UPDATE SET data = EXCLUDED.data', [coll, id, JSON.stringify(data)]);
const belge = async (coll: string, id: string): Promise<Record<string, unknown> | undefined> =>
  (await pg().query('SELECT data FROM docs WHERE coll = $1 AND id = $2', [coll, id])).rows[0]?.data as Record<string, unknown> | undefined;

const KIRACI = 'CETPA';
const MIKRO_TABAN = 'https://mikro.ornek.test/Api/APIMethods';
const gercekFetch = globalThis.fetch;
const disari: string[] = [];
let sunucu: http.Server | undefined;
let kapiNo = 0;
const gunluk: string[] = [];

const kes = (firebaseId: string): Promise<{ s: number | undefined; j: Record<string, unknown> }> => new Promise((coz, reddet) => {
  const veri = JSON.stringify({
    firebaseId,
    order: {
      mikroCariKod: '120.01.0001', customerName: 'Örnek Yapı', faturaTipi: 'e-arsiv', kdvOran: 20, createdAt: '2026-10-17T09:00:00.000Z',
      lineItems: [{ sku: 'ORNEK-1', name: 'Örnek ürün', quantity: 2, price: 100 }],
    },
  });
  const q = http.request({
    host: '127.0.0.1', port: kapiNo, method: 'POST', path: '/api/mikro/fatura/kaydet', agent: false,
    headers: { Authorization: 'Bearer yonetici-1|yonetici-1@ornek.test', 'Content-Type': 'application/json', 'Content-Length': String(Buffer.byteLength(veri)) },
  }, r => {
    const parcalar: Buffer[] = [];
    r.on('data', (p: Buffer) => parcalar.push(p));
    r.on('end', () => coz({ s: r.statusCode, j: JSON.parse(Buffer.concat(parcalar).toString('utf8')) as Record<string, unknown> }));
  });
  q.on('error', reddet);
  q.write(veri);
  q.end();
});

beforeAll(async () => {
  for (const ad of Object.keys(process.env)) {
    if (/^(CETPA_KIP|STRIPE|LUCA|SHOPIFY|SMTP|GEMINI|ANTHROPIC|MIKRO|IYZICO|TRENDYOL|HEPSIBURADA|DHL|UPS|FEDEX|YURTICI|MNG|ARAS|WHATSAPP|FIREBASE|GOOGLE_APPLICATION|OPS_|SERVER_TENANT_|SUPER_ADMIN)/.test(ad)) delete process.env[ad];
  }
  process.env.PORT = '0';
  process.env.NODE_ENV = 'test';
  process.env.CETPA_KIP = 'deneme';
  process.env.LISTEN_HOST = '127.0.0.1';
  process.env.DATABASE_URL = 'postgres://sinama/sinama_deneme';
  process.env.SESSION_TOKEN_SECRET = 'sinama-sirri';
  // Mikro kimliği VAR: uç «yapılandırılmamış» 503 yoluna düşmeden gövde kurulumuna varır. Adres ve değerler uydurma.
  process.env.MIKRO_API_URL = MIKRO_TABAN;
  process.env.MIKRO_LOCAL = '0';
  process.env.MIKRO_JUMP_SURUM = '17';
  process.env.MIKRO_IDM_EMAIL = 'srv@ornek.test';
  process.env.MIKRO_IDM_PASSWORD = 'uydurma';
  process.env.MIKRO_API_KEY = 'uydurma';
  process.env.MIKRO_ALIAS = 'sinama';
  globalThis.fetch = (async (girdi: unknown) => {
    const url = String(girdi);
    disari.push(url);
    const json = (g: unknown): Response => new Response(JSON.stringify(g), { status: 200, headers: { 'content-type': 'application/json' } });
    if (url.endsWith('/VergiListesiV2')) {
      return json({ result: [{ IsError: false, Data: { VergiListesi: [{ vergiSiraNo: 4, vergiOrani: 20, vergiAdi: 'KDV %20' }] } }] });
    }
    if (url.endsWith('/FaturaKaydetV2')) return json({ result: [{ IsError: false, Data: { faturaNo: 'ORN2026000000001' } }] });
    return json({ access_token: 'sinama-belirteci', expires_in: 3600 });
  }) as typeof fetch;
  for (const y of ['log', 'warn', 'error'] as const) vi.spyOn(console, y).mockImplementation((...a: unknown[]) => { gunluk.push(a.map(String).join(' ')); });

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
  await belgeKoy('users', 'yonetici-1', { email: 'yonetici-1@ornek.test', role: 'Admin', companyId: KIRACI });
  for (const id of ['sip-deneme', 'sip-canli']) {
    await belgeKoy('orders', id, { customerName: 'Örnek Yapı', totalPrice: 240, status: 'Processing', companyId: KIRACI });
  }
}, 240_000);

afterAll(async () => {
  globalThis.fetch = gercekFetch;
  delete process.env.CETPA_KIP;
  const s = sunucu;
  if (s) { s.closeAllConnections(); await new Promise<void>(r => s.close(() => r())); }
  vi.restoreAllMocks();
}, 30_000);

describe('fatura gönderim ucu', () => {
  it('deneme: 400 `FATURA_GONDERILMEDI`; gönderim işareti yazılmaz, fatura yöntemi için `mikroPost` çağrılmaz', async () => {
    const once = await belge('orders', 'sip-deneme');
    sahte.yontemler.length = 0;
    disari.length = 0;
    const r = await kes('sip-deneme');
    expect([r.s, r.j.kod], JSON.stringify(r.j)).toEqual([400, 'FATURA_GONDERILMEDI']);
    expect(await belge('orders', 'sip-deneme')).toEqual(once);
    expect(sahte.yontemler).not.toContain('FaturaKaydetV2');
    expect(disari).toEqual([]);
  });

  it('kip tanımsız: aynı istek işareti yazar ve fatura yöntemine gider', async () => {
    delete process.env.CETPA_KIP;
    sahte.yontemler.length = 0;
    const r = await kes('sip-canli');
    expect(r.s, JSON.stringify(r.j)).toBe(200);
    expect(sahte.yontemler).toContain('FaturaKaydetV2');
    expect((await belge('orders', 'sip-canli'))?.[FATURA_GONDERIM_ALANI]).toMatchObject({ durum: 'gonderildi' });
  });
});
