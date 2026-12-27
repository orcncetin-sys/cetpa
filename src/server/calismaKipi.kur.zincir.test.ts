// @vitest-environment node
/**
 * Açılış yan etkileri, GERÇEK `server.ts` iki kipte (şartname G1 deneme yalıtımı A3 madde 4): ilk kur çekimi, cron kayıtları ve
 * açılıştan 30 sn sonraki disk ölçümü. Deneme kipinde üçü de yok; kip tanımsızken bugünkü gibi. Ağa çıkılmaz.
 */
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import http from 'node:http';

const sahte = vi.hoisted(() => ({
  kur: vi.fn(async () => ({ sonuc: 'tamam' as const })),
  schedule: vi.fn((_ifade: string) => ({ stop() {}, start() {} })),
}));
vi.mock('./kurIsi.js', async (asil) => ({ ...(await asil<typeof import('./kurIsi')>()), kurIsiCalistir: sahte.kur }));
vi.mock('dotenv', () => ({ default: { config: () => ({ parsed: {} }) }, config: () => ({ parsed: {} }) }));
vi.mock('firebase-admin/auth', () => ({ getAuth: () => ({ verifyIdToken: async () => { throw new Error('belirteç yok'); } }) }));
vi.mock('pg-boss', () => ({
  PgBoss: class { on() {} async start() {} async createQueue() {} async work() {} async send() { return null; } async stop() {} },
}));
vi.mock('node-cron', () => ({ default: { schedule: sahte.schedule, validate: () => true } }));
vi.mock('vite', () => ({ createServer: async () => ({ middlewares: (_q: unknown, _s: unknown, n: () => void) => n() }) }));
vi.mock('pg', async () => {
  const q = async () => ({ rows: [], rowCount: 0 });
  class Pool { query = q; async connect() { return { query: q, release() {} }; } on() {} async end() {} }
  class Client { query = q; async connect() {} async end() {} on() {} }
  return { default: { Pool, Client }, Pool, Client };
});

vi.setConfig({ testTimeout: 90_000 });

const gercekFetch = globalThis.fetch;
const sunucular: http.Server[] = [];

interface Acilis { kur: number; ifadeler: string[]; diskZamanlayicisi: number }

/** `server.ts`'i verilen kipte taze yükler; dinlemeye geçince açılış yan etkilerini sayar. */
async function ac(kip: 'deneme' | undefined): Promise<Acilis> {
  vi.resetModules();
  vi.stubEnv('CETPA_KIP', kip);
  sahte.kur.mockClear();
  sahte.schedule.mockClear();
  const sureCasusu = vi.spyOn(globalThis, 'setTimeout');
  const dinleyiciCasusu = vi.spyOn(http, 'createServer');
  await import('../../server.ts');
  await vi.waitFor(() => expect(dinleyiciCasusu.mock.results.some(r => r.type === 'return')).toBe(true), { timeout: 150_000, interval: 50 });
  const sira = dinleyiciCasusu.mock.calls.findIndex(a => typeof a[0] === 'function');
  const sunucu = dinleyiciCasusu.mock.results[sira].value as http.Server;
  sunucular.push(sunucu);
  await vi.waitFor(() => expect(sunucu.listening).toBe(true), { timeout: 30_000, interval: 50 });
  if (kip === undefined) await vi.waitFor(() => expect(sahte.kur).toHaveBeenCalled(), { timeout: 30_000 });
  else await new Promise(r => setImmediate(r));
  const diskZamanlayicisi = sureCasusu.mock.calls.filter(a => a[1] === 30_000 && String(a[0]).includes('disk-nobetcisi')).length;
  sureCasusu.mockRestore();
  dinleyiciCasusu.mockRestore();
  return { kur: sahte.kur.mock.calls.length, ifadeler: sahte.schedule.mock.calls.map(c => c[0]), diskZamanlayicisi };
}

beforeAll(() => {
  for (const ad of Object.keys(process.env)) {
    if (/^(STRIPE|RESEND|LUCA|SHOPIFY|SMTP|GEMINI|ANTHROPIC|MIKRO|IYZICO|TRENDYOL|HEPSIBURADA|DHL|UPS|FEDEX|YURTICI|MNG|ARAS|WHATSAPP|FIREBASE|GOOGLE_APPLICATION|OPS_|SERVER_TENANT_|WEEKLY_)/.test(ad)) delete process.env[ad];
  }
  process.env.PORT = '0';
  process.env.NODE_ENV = 'test';
  process.env.LISTEN_HOST = '127.0.0.1';
  process.env.DATABASE_URL = 'postgres://sinama/sinama_deneme';
  process.env.SESSION_TOKEN_SECRET = 'sinama-sirri';
  process.env.MIKRO_CRON_SYNC = 'true';
  process.env.WEEKLY_REPORT_ENABLED = 'true';
  globalThis.fetch = (async () => new Response('{}', { status: 200 })) as typeof fetch;
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});

afterAll(async () => {
  globalThis.fetch = gercekFetch;
  vi.unstubAllEnvs();
  for (const s of sunucular) { s.closeAllConnections(); await new Promise<void>(r => s.close(() => r())); }
}, 30_000);

describe('açılış yan etkileri', () => {
  it('deneme: ilk kur çekimi, cron kaydı ve disk zamanlayıcısı yok', async () => {
    expect(await ac('deneme')).toEqual({ kur: 0, ifadeler: [], diskZamanlayicisi: 0 });
  }, 240_000);

  it('kip tanımsız (canlı veritabanı adıyla): kur bir kez çekilir, sekiz iş kaydedilir, disk zamanlayıcısı kurulur', async () => {
    process.env.DATABASE_URL = 'postgres://sinama/sinama';
    const a = await ac(undefined);
    expect(a.kur).toBe(1);
    expect(a.ifadeler.sort()).toEqual(['0 * * * *', '0 2 1 * *', '0 8 * * 1', '15 8 * * *', '20 3 * * *', '30 8 * * *', '7 * * * *', '*/30 * * * *'].sort());
    expect(a.diskZamanlayicisi).toBe(1);
  }, 240_000);
});
