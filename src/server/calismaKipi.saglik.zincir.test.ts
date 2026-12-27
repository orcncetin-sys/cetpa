// @vitest-environment node
/**
 * calismaKipi — görünürlük ve açılış satırı: GERÇEK `server.ts`, kip `deneme` + `_deneme` ekli ad + yerel dinleme adresiyle
 * açılır (şartname G1 deneme yalıtımı A2 / A4). Sağlık gövdesi ve ops özeti `kip` alanını HER çağrıda ortamdan okur.
 * Sahteler yalnız süreç dışına çıkanlar; istekler `node:http` ile atılır (deneme kipi genel `fetch`'i kapatır). Hiçbir ortam
 * dosyası yüklenmez, dışarıya istek gitmez.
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
const gunluk: string[] = [];
let sunucu: http.Server | undefined;
let kapiNo = 0;

beforeAll(async () => {
  for (const ad of Object.keys(process.env)) {
    if (/^(STRIPE|RESEND|LUCA|SHOPIFY|SMTP|GEMINI|ANTHROPIC|MIKRO|IYZICO|TRENDYOL|HEPSIBURADA|DHL|UPS|FEDEX|YURTICI|MNG|ARAS|WHATSAPP|FIREBASE|GOOGLE_APPLICATION|OPS_|SERVER_TENANT_)/.test(ad)) delete process.env[ad];
  }
  process.env.PORT = '0';
  process.env.NODE_ENV = 'test';
  process.env.CETPA_KIP = 'deneme';
  process.env.LISTEN_HOST = '127.0.0.1';
  process.env.DATABASE_URL = 'postgres://sinama/sinama_deneme';
  process.env.SESSION_TOKEN_SECRET = 'sinama-sirri';
  process.env.OPS_SUMMARY_TOKEN = OPS_JETONU;
  globalThis.fetch = (async () => new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } })) as typeof fetch;

  const bilgi = vi.spyOn(console, 'log').mockImplementation((...a: unknown[]) => { gunluk.push(a.map(String).join(' ')); });
  const casus = vi.spyOn(http, 'createServer');
  await import('../../server.ts');
  const son = Date.now() + 150_000;
  while (!casus.mock.results.some(r => r.type === 'return') && Date.now() < son) await new Promise(r => setTimeout(r, 50));
  const cagri = casus.mock.calls.findIndex(a => typeof a[0] === 'function');
  sunucu = casus.mock.results[cagri].value as http.Server;
  casus.mockRestore();
  while (sunucu.listening !== true && Date.now() < son) await new Promise(r => setTimeout(r, 50));
  kapiNo = (sunucu.address() as AddressInfo).port;
  bilgi.mockRestore();
}, 240_000);

afterAll(async () => {
  globalThis.fetch = gercekFetch;
  delete process.env.CETPA_KIP;
  const s = sunucu;
  if (s) { s.closeAllConnections(); await new Promise<void>(r => s.close(() => r())); }
});

const oku = (yol: string): Promise<{ s: number | undefined; j: Record<string, unknown> }> => new Promise((coz, reddet) => {
  const q = http.request({ host: '127.0.0.1', port: kapiNo, path: yol, agent: false, headers: { 'X-Ops-Token': OPS_JETONU } }, r => {
    const parcalar: Buffer[] = [];
    r.on('data', (p: Buffer) => parcalar.push(p));
    r.on('end', () => coz({ s: r.statusCode, j: JSON.parse(Buffer.concat(parcalar).toString('utf8')) as Record<string, unknown> }));
  });
  q.on('error', reddet);
  q.end();
});

describe('deneme kipi — açılış satırı ve görünürlük', () => {
  it('açılışta `[kip] deneme` bilgi satırı TAM bir kez', () => {
    expect(gunluk.filter(l => l.startsWith('[kip]'))).toEqual(['[kip] deneme: dis sisteme istek ve zamanlanmis isler kapali']);
  });

  it.each(['/api/health', '/api/ops/summary'])('%s: `kip` alanı kipi ÇAĞRI anında bildirir (`deneme`, tanımsızken `canli`)', async yol => {
    const deneme = await oku(yol);
    expect([deneme.s, deneme.j.kip]).toEqual([200, 'deneme']);
    delete process.env.CETPA_KIP;
    try {
      const canli = await oku(yol);
      expect([canli.s, canli.j.kip]).toEqual([200, 'canli']);
    } finally {
      process.env.CETPA_KIP = 'deneme';
    }
  });
});
