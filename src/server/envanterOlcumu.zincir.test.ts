// @vitest-environment node
/**
 * envanterOlcumu.zincir.test.ts — `GET /api/ops/envanter`, GERÇEK `server.ts` + gerçek express zinciri + süreç içi PGlite:
 * rotanın bağlı olduğunu, kapısını, yanıtta değer bulunmadığını ve `alan-sayimi` ile tutarlılığını ölçer. Açılış kendi
 * satırlarını yazdığı için tablo boşluğu / toplam satır sayısı burada iddia edilmez. Düzenek `alanSayimi.zincir.test.ts` ile
 * aynı kalıptır. Canlıya, Firebase'e, Mikro'ya istek YOK. Veri uydurmadır.
 */
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { DOCS_TABLOSU_DDL } from './docsSema';

vi.mock('dotenv', () => ({ default: { config: () => ({ parsed: {} }) }, config: () => ({ parsed: {} }) }));
vi.mock('pg-boss', () => ({
  PgBoss: class { on() {} async start() {} async createQueue() {} async work() {} async send() { return null; } async stop() {} },
}));
vi.mock('node-cron', () => ({ default: { schedule: () => ({ stop() {}, start() {} }), validate: () => true } }));
vi.mock('vite', () => ({ createServer: async () => ({ middlewares: (_q: unknown, _s: unknown, n: () => void) => n() }) }));
vi.mock('pg', async () => {
  const { PGlite } = await import('@electric-sql/pglite');
  const db = new PGlite();
  (globalThis as Record<string, unknown>).__envanterPg = db;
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

vi.setConfig({ testTimeout: 90_000, hookTimeout: 90_000 });

interface Pg { query: (sql: string, p?: unknown[]) => Promise<{ rows: Array<Record<string, unknown>> }>; exec: (sql: string) => Promise<unknown> }
interface Katman { handle: (...a: unknown[]) => unknown; route?: { path: unknown; methods: Record<string, boolean>; stack: Katman[] } }
interface Uygulama { router: { stack: Katman[] } }
const pg = (): Pg => (globalThis as Record<string, unknown>).__envanterPg as Pg;

let sunucu: http.Server | undefined;
let uygulama: Uygulama | undefined;
let kapiNo = 0;
let yuklemeDizini = '';
const gercekFetch = globalThis.fetch;
const JETON = 'envanter-sinama-jetonu';
const YOL = '/api/ops/envanter';
const DAMGA = 'damga-isareti-zq';
const ORTAM_DEGERI = 'https://ortam-isareti-zq.example.test';

interface Yanit { s: number; j: Record<string, unknown>; metin: string }
function istek(yol: string, basliklar: Record<string, string> = {}): Promise<Yanit> {
  return new Promise((coz, reddet) => {
    const q = http.request({ host: '127.0.0.1', port: kapiNo, method: 'GET', path: yol, agent: false, headers: basliklar }, r => {
      const durum = r.statusCode;
      if (durum === undefined) { reddet(new Error(`durum kodu yok: ${yol}`)); return; }
      const parcalar: Buffer[] = [];
      r.on('data', (p: Buffer) => parcalar.push(p));
      r.on('end', () => {
        const metin = Buffer.concat(parcalar).toString('utf8');
        let j: Record<string, unknown> = {};
        try { const o: unknown = JSON.parse(metin); if (o && typeof o === 'object' && !Array.isArray(o)) j = o as Record<string, unknown>; } catch { /* düz metin */ }
        coz({ s: durum, j, metin });
      });
    });
    q.setTimeout(30_000, () => q.destroy(new Error(`zaman aşımı: ${yol}`)));
    q.on('error', reddet);
    q.end();
  });
}
const bekle = async (kosul: () => boolean | Promise<boolean>, ms: number, ne: string): Promise<void> => {
  const son = Date.now() + ms;
  while (Date.now() < son) { if (await kosul()) return; await new Promise(r => setTimeout(r, 25)); }
  throw new Error(`beklenen olmadı (${ms} ms): ${ne}`);
};
const belgeKoy = (coll: string, id: string, ham: unknown): Promise<unknown> =>
  pg().query('INSERT INTO docs (coll, id, data) VALUES ($1, $2, $3::jsonb) ON CONFLICT (coll, id) DO UPDATE SET data = EXCLUDED.data', [coll, id, JSON.stringify(ham)]);

beforeAll(async () => {
  yuklemeDizini = fs.mkdtempSync(path.join(os.tmpdir(), 'envanter-'));
  process.env.PORT = '0';
  process.env.NODE_ENV = 'test';
  process.env.DATABASE_URL = 'postgres://sinama/yok';
  process.env.UPLOAD_DIR = yuklemeDizini;
  for (const ad of Object.keys(process.env)) {
    if (/^(STRIPE|RESEND|LUCA|SHOPIFY|SMTP|GEMINI|ANTHROPIC|MIKRO|IYZICO|TRENDYOL|HEPSIBURADA|DHL|UPS|FEDEX|YURTICI|MNG|ARAS|WHATSAPP|FIREBASE|GOOGLE_APPLICATION|OPS_|SERVER_TENANT_|SUPER_ADMIN|SAP_)/.test(ad)) delete process.env[ad];
  }
  process.env.SESSION_TOKEN_SECRET = 'sinama-sirri';
  process.env.SAP_SERVICE_LAYER_URL = ORTAM_DEGERI;
  process.env.OPS_SUMMARY_TOKEN = JETON;
  globalThis.fetch = (async () => new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } })) as typeof fetch;

  await import('pg');
  await pg().exec(DOCS_TABLOSU_DDL);
  const dinleyiciCasusu = vi.spyOn(http, 'createServer');
  await import('../../server.ts');
  await bekle(() => dinleyiciCasusu.mock.results.some(r => r.type === 'return'), 80_000, 'sunucu dinleyicisi kuruldu');
  const cagri = dinleyiciCasusu.mock.calls.findIndex(x => typeof x[0] === 'function');
  uygulama = dinleyiciCasusu.mock.calls[cagri][0] as unknown as Uygulama;
  sunucu = dinleyiciCasusu.mock.results[cagri].value as http.Server;
  dinleyiciCasusu.mockRestore();
  await bekle(() => sunucu?.listening === true, 30_000, 'sunucu dinliyor');
  kapiNo = (sunucu.address() as AddressInfo).port;
  await bekle(async () => !!(await pg().query("SELECT to_regclass('docs') AS d")).rows[0].d, 60_000, 'tablolar hazır');

  await belgeKoy('users', 'kullanici-isareti-zq', { role: 'Admin', companyId: DAMGA });
  await belgeKoy('checks', 'belge-isareti-zq1', { companyId: DAMGA });
  await belgeKoy('checks', 'belge-isareti-zq2', {});
  await belgeKoy('checks', 'belge-isareti-zq3', []);
  await belgeKoy('checks', 'belge-isareti-zq4', 'düz');
  await belgeKoy('inventory', 'kart-isareti-zq', { companyId: DAMGA, sku: 'sku-isareti-zq', stockLevel: 2 });
  await belgeKoy('warehouseItems', 'mikro-sku-isareti-zq', { companyId: DAMGA, sku: 'sku-isareti-zq', quantity: 2 });
  await belgeKoy('inventoryMovements', 'hareket-isareti-zq', { companyId: DAMGA, productId: 'kart-isareti-zq', type: 'tur-isareti-zq' });
}, 90_000);

afterAll(async () => {
  globalThis.fetch = gercekFetch;
  const s = sunucu;
  if (s) { s.closeAllConnections(); await new Promise<void>(r => s.close(() => r())); }
  if (yuklemeDizini) fs.rmSync(yuklemeDizini, { recursive: true, force: true });
}, 90_000);

describe('GET /api/ops/envanter — gerçek zincir', () => {
  it('rota zinciri tek halka', () => {
    if (!uygulama) throw new Error('uygulama yakalanmadı');
    const bulunan: Katman[] = [];
    const gez = (yigin: Katman[]): void => {
      for (const k of yigin) {
        const alt = (k.handle as unknown as { stack?: Katman[] }).stack;
        if (!k.route) { if (Array.isArray(alt)) gez(alt); continue; }
        if (k.route.path === YOL && k.route.methods.get) bulunan.push(k);
      }
    };
    gez(uygulama.router.stack);
    expect(bulunan).toHaveLength(1);
    expect(bulunan[0].route?.stack).toHaveLength(1);
  });

  it('jeton kapısı: başlıksız, yanlış ve sorgu dizesiyle 401', async () => {
    expect((await istek(YOL)).s).toBe(401);
    expect((await istek(YOL, { 'X-Ops-Token': 'yanlis' })).s).toBe(401);
    expect((await istek(`${YOL}?token=${JETON}`)).s).toBe(401);
  });

  it('200; üç bölüm ölçülür; yanıtta damga, kimlik, SKU, ortam ve `type` değeri yok', async () => {
    const r = await istek(YOL, { 'X-Ops-Token': JETON });
    expect(r.s, r.metin).toBe(200);
    expect(r.j.ozet).toEqual({ bolum: 3, olculen: 3, hatali: [] });
    expect(r.j.stok).toMatchObject({ depo: { eslesen: 1 }, hareket: { tur: { diger: 1 } } });
    expect(r.j.yapilandirma).toMatchObject({ ortam: { SAP_SERVICE_LAYER_URL: true, SESSION_TOKEN_SECRET: true, STRIPE_SECRET_KEY: false } });
    expect(r.metin).not.toContain('isareti');
    expect(r.metin).not.toContain('sinama-sirri');
  });

  it('ekran koleksiyonunda `alan-sayimi`nin `etiketsiz`i = `yok` + `kokNesneDegil`', async () => {
    const baslik = { 'X-Ops-Token': JETON };
    const envanter = (await istek(YOL, baslik)).j.kiraci as { koleksiyonlar: Array<{ ad: string; bicim: { yok: number; kokNesneDegil: number } }> };
    const alan = (await istek('/api/ops/alan-sayimi', baslik)).j.koleksiyonlar as Record<string, { etiketsiz: number }>;
    const c = envanter.koleksiyonlar.find(k => k.ad === 'checks');
    expect(c?.bicim).toMatchObject({ yok: 1, kokNesneDegil: 2 });
    expect(alan.checks.etiketsiz).toBe(3);
  });
});
