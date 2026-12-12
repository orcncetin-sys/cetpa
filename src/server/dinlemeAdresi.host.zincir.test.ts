// @vitest-environment node
/**
 * dinleme adresi — üretim kipinde LISTEN_HOST=0.0.0.0 — GERÇEK `server.ts` + gerçek dinleyici (şartname «dinleme adresi» K1 / K3).
 * Üretim kipinde `LISTEN_HOST=0.0.0.0` (kapsayıcı / geri alma): bütün arayüzler.
 * Sahteler yalnız süreç dışına çıkanlar (pg → PGlite, pg-boss, node-cron, vite, dotenv, Firebase, dışarı fetch); hiçbir ortam dosyası
 * yüklenmez, dışarıya istek gitmez. Sunucu modülü dosya başına bir kez yüklendiği için her kip ayrı dosyadadır.
 */
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import http from 'node:http';
import type { AddressInfo } from 'node:net';

vi.mock('dotenv', () => ({ default: { config: () => ({ parsed: {} }) }, config: () => ({ parsed: {} }) }));
vi.mock('firebase-admin/auth', () => ({
  getAuth: () => ({ verifyIdToken: async () => { throw new Error('belirteç yok'); }, revokeRefreshTokens: async () => undefined }),
}));
vi.mock('pg-boss', () => ({
  PgBoss: class { on() {} async start() {} async createQueue() {} async work() {} async send() { return null; } async stop() {} },
}));
vi.mock('node-cron', () => ({ default: { schedule: () => ({ stop() {}, start() {} }), validate: () => true } }));
vi.mock('vite', () => ({ createServer: async () => ({ middlewares: (_q: unknown, _s: unknown, n: () => void) => n() }) }));
vi.mock('pg', async () => {
  const { PGlite } = await import('@electric-sql/pglite');
  const db = new PGlite();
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

const OPS_JETONU = 'sinama-ops-jetonu-0123456789';
const gercekFetch = globalThis.fetch;
let sunucu: http.Server | undefined;
let dinlenen: AddressInfo | undefined;

beforeAll(async () => {
  process.env.PORT = '0';
  process.env.NODE_ENV = 'production';
  process.env.LISTEN_HOST = '0.0.0.0';
  process.env.DATABASE_URL = 'postgres://sinama/yok';
  process.env.SESSION_TOKEN_SECRET = 'sinama-sirri';
  for (const ad of Object.keys(process.env)) {
    if (/^(STRIPE|RESEND|LUCA|SHOPIFY|SMTP|GEMINI|ANTHROPIC|MIKRO|IYZICO|TRENDYOL|HEPSIBURADA|DHL|UPS|FEDEX|YURTICI|MNG|ARAS|WHATSAPP|FIREBASE|GOOGLE_APPLICATION|OPS_|SERVER_TENANT_)/.test(ad)) delete process.env[ad];
  }
  process.env.OPS_SUMMARY_TOKEN = OPS_JETONU;
  globalThis.fetch = (async () => new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } })) as typeof fetch;

  const casus = vi.spyOn(http, 'createServer');
  await import('../../server.ts');
  const son = Date.now() + 150_000;
  while (!casus.mock.results.some(r => r.type === 'return') && Date.now() < son) await new Promise(r => setTimeout(r, 50));
  const cagri = casus.mock.calls.findIndex(a => typeof a[0] === 'function');
  sunucu = casus.mock.results[cagri].value as http.Server;
  casus.mockRestore();
  while (sunucu.listening !== true && Date.now() < son) await new Promise(r => setTimeout(r, 50));
  dinlenen = sunucu.address() as AddressInfo;
}, 240_000);

afterAll(async () => {
  globalThis.fetch = gercekFetch;
  const s = sunucu;
  if (s) { s.closeAllConnections(); await new Promise<void>(r => s.close(() => r())); }
});

describe('dinleme adresi — üretim kipinde LISTEN_HOST=0.0.0.0', () => {
  it('dinlenen ana makine 0.0.0.0', () => {
    expect(dinlenen?.address).toBe('0.0.0.0');
  });

  it('ops özeti `dinleme` alanında AYNI adresi, kapıyı ve ailesini yalnız üç alt alanla bildirir', async () => {
    const yanit = await new Promise<{ s: number; j: Record<string, unknown> }>((coz, reddet) => {
      const q = http.request({ host: '127.0.0.1', port: dinlenen?.port, path: '/api/ops/summary', agent: false, headers: { 'X-Ops-Token': OPS_JETONU } }, r => {
        const parcalar: Buffer[] = [];
        r.on('data', (p: Buffer) => parcalar.push(p));
        r.on('end', () => coz({ s: r.statusCode ?? 0, j: JSON.parse(Buffer.concat(parcalar).toString('utf8')) as Record<string, unknown> }));
      });
      q.on('error', reddet);
      q.end();
    });
    expect(yanit.s).toBe(200);
    expect(yanit.j.dinleme).toEqual({ adres: '0.0.0.0', kapi: dinlenen?.port, aile: 'IPv4' });
    expect(Object.keys(yanit.j.dinleme as object).sort()).toEqual(['adres', 'aile', 'kapi']);
  });
});
