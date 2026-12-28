// @vitest-environment node
/**
 * akisYetkisiz.zincir.test.ts — akışta `yetkisiz` olayı, GERÇEK `server.ts` + GERÇEK express zinciriyle.
 *
 * Sözleşme: dinlenmek istenen ama okunamayan koleksiyonların adları tek `yetkisiz` olayında bildirilir (yeniden deneme satırının
 * hemen ardında, veritabanı sorgusu beklenmeden); o adlar için ilk veri olayı (boş da olsa) yazılmaz.
 *
 * SAHTE OLANLAR (yalnız süreç dışına çıkanlar): Firebase belirteç doğrulayıcısı (belirteç = "<uid>|<e-posta>|<1|0>"), `pg` havuzu
 * (süreç içi PGlite), pg-boss, node-cron, vite, `dotenv` (ortam dosyası yüklenmez) ve dışarı giden `fetch`. Düzenek
 * `kimlikYuzeyi.zincir.test.ts` ile aynı kalıptır.
 */
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { isAllowed, type AppRole } from '../lib/rbac';

vi.mock('dotenv', () => ({ default: { config: () => ({ parsed: {} }) }, config: () => ({ parsed: {} }) }));
vi.mock('firebase-admin/auth', () => ({
  getAuth: () => ({
    verifyIdToken: async (t: string) => {
      const [uid, email, v] = String(t).split('|');
      if (!uid || !email) throw new Error('geçersiz belirteç');
      return { uid, email, email_verified: v === '1' };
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
  const g = globalThis as Record<string, unknown>;
  g.__akisYetkisizPg = db;
  const q = async (text: unknown, params?: unknown[]) => {
    let sql = String(text); let p = params;
    if (text && typeof text === 'object') { const o = text as { text: string; values?: unknown[] }; sql = o.text; p = o.values; }
    // Arıza kancası: ilk veri sorgusunu düşürmek için.
    const ariza = g.__akisYetkisizAriza as ((sql: string) => boolean) | undefined;
    if (ariza?.(sql)) throw new Error('bağlantı koptu (sınama arızası)');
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

// ── Düzenek ────────────────────────────────────────────────────────────────────────────────────────────────────────────────
interface Pg { query: (sql: string, p?: unknown[]) => Promise<{ rows: Array<Record<string, unknown>> }> }
const G = globalThis as Record<string, unknown>;
const pg = (): Pg => G.__akisYetkisizPg as Pg;

let sunucu: http.Server | undefined;
let kapiNo = 0;
let yuklemeDizini = '';
const gercekFetch = globalThis.fetch;

const bekle = async (kosul: () => boolean | Promise<boolean>, ms: number, ne: string): Promise<void> => {
  const son = Date.now() + ms;
  while (Date.now() < son) { if (await kosul()) return; await new Promise(r => setTimeout(r, 25)); }
  throw new Error(`beklenen olmadı (${ms} ms): ${ne}`);
};

interface Olay { ad: string; veri: unknown }
/** Akış gövdesinin tamamlanmış parçaları, sırasıyla. Yeniden deneme satırı `retry` adıyla döner. */
const cozumle = (govde: string): Olay[] => govde.split('\n\n').slice(0, -1).map(parca => {
  if (parca.startsWith('retry:')) return { ad: 'retry', veri: null };
  const m = /^event: (\S+)\ndata: (.*)$/.exec(parca);
  if (!m) throw new Error(`tanınmayan parça: ${parca}`);
  return { ad: m[1], veri: JSON.parse(m[2]) as unknown };
});
const ilkVeriAdlari = (o: Olay[]): string[] => o.filter(x => x.ad === 'init').map(x => (x.veri as { coll: string }).coll);
const yetkisizler = (o: Olay[]): unknown[] => o.filter(x => x.ad === 'yetkisiz').map(x => x.veri);

/** Akışı açar, `bitti` sağlanınca (ve fazladan olaya kısa bir pay bırakıp) kapatır. 200 dışı yanıtta gövde bitince döner. */
async function akis(rol: AppRole, sorgu: string, bitti: (o: Olay[]) => boolean = () => true): Promise<{ s: number; govde: string }> {
  const token = encodeURIComponent(`ic-${rol}|ic-${rol.toLowerCase()}@example.test|1`);
  let tampon = ''; let durum = 0; let son = false;
  const q = http.request({ host: '127.0.0.1', port: kapiNo, method: 'GET', path: `/api/db/stream?${sorgu}&token=${token}`, agent: false }, r => {
    durum = r.statusCode ?? 0;
    r.on('data', (p: Buffer) => { tampon += p.toString('utf8'); });
    r.on('end', () => { son = true; });
    r.on('error', () => { /* kapatılınca */ });
  });
  q.on('error', () => { /* kapatılınca */ });
  q.end();
  try {
    await bekle(() => (durum === 200 ? bitti(cozumle(tampon)) : durum !== 0 && son), 10_000, `akış: ${rol} ${sorgu}`);
    await new Promise(r => setTimeout(r, 150));
  } finally { q.destroy(); }
  return { s: durum, govde: tampon };
}
const ilkVeriSayisi = (n: number) => (o: Olay[]): boolean => ilkVeriAdlari(o).length >= n;

beforeAll(async () => {
  yuklemeDizini = fs.mkdtempSync(path.join(os.tmpdir(), 'akis-yetkisiz-'));
  process.env.PORT = '0';
  process.env.NODE_ENV = 'test';
  process.env.DATABASE_URL = 'postgres://sinama/yok';      // yalnız «PG var» dalını açar; havuz PGlite
  process.env.SESSION_TOKEN_SECRET = 'sinama-sirri';
  process.env.UPLOAD_DIR = yuklemeDizini;
  process.env.SERVER_TENANT_COMPANY_ID = 'CETPA';
  for (const ad of Object.keys(process.env)) {
    if (/^(STRIPE|RESEND|LUCA|SHOPIFY|SMTP|GEMINI|ANTHROPIC|MIKRO|IYZICO|TRENDYOL|HEPSIBURADA|DHL|UPS|FEDEX|YURTICI|MNG|ARAS|WHATSAPP|FIREBASE|GOOGLE_APPLICATION|OPS_)/.test(ad)) delete process.env[ad];
  }
  globalThis.fetch = (async () => new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } })) as typeof fetch;

  const dinleyiciCasusu = vi.spyOn(http, 'createServer');
  await import('../../server.ts');
  await bekle(() => dinleyiciCasusu.mock.results.some(r => r.type === 'return'), 150_000, 'sunucu dinleyicisi kuruldu');
  const cagri = dinleyiciCasusu.mock.calls.findIndex(a => typeof a[0] === 'function');
  sunucu = dinleyiciCasusu.mock.results[cagri].value as http.Server;
  dinleyiciCasusu.mockRestore();
  await bekle(() => sunucu?.listening === true, 30_000, 'sunucu dinliyor');
  kapiNo = (sunucu.address() as AddressInfo).port;
  await bekle(async () => !!(await pg().query("SELECT to_regclass('docs') AS d")).rows[0].d, 60_000, 'tablolar hazır');

  const koy = (coll: string, id: string, data: Record<string, unknown>): Promise<unknown> =>
    pg().query('INSERT INTO docs (coll, id, data) VALUES ($1, $2, $3::jsonb)', [coll, id, JSON.stringify(data)]);
  for (const rol of ['Admin', 'Sales'] as const) await koy('users', `ic-${rol}`, { email: `ic-${rol.toLowerCase()}@example.test`, role: rol, companyId: 'CETPA' });
  await koy('inventory', 'urun-1', { sku: 'URUN-1', companyId: 'CETPA' });
  await koy('employees', 'per-1', { name: 'Örnek Personel', companyId: 'CETPA' });
}, 240_000);

afterAll(async () => {
  G.__akisYetkisizAriza = undefined;
  globalThis.fetch = gercekFetch;
  const s = sunucu;
  if (s) { s.closeAllConnections(); await new Promise<void>(r => s.close(() => r())); }
  if (yuklemeDizini) fs.rmSync(yuklemeDizini, { recursive: true, force: true });
}, 30_000);

// ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
describe('akış: okunamayan koleksiyon `yetkisiz` olayıyla bildirilir', () => {
  const YASAK = ['employees', 'payrolls'];

  it('Satış: yeniden deneme satırı, `yetkisiz` (tam yasak adlar, istek sırasıyla), sonra ilk veriler; yasaklıya ilk veri YOK', async () => {
    const r = await akis('Sales', 'colls=employees,inventory,payrolls,orders&init=*', ilkVeriSayisi(2));
    expect(r.s).toBe(200);
    const o = cozumle(r.govde);
    expect(o.map(x => x.ad)).toEqual(['retry', 'yetkisiz', 'init', 'init']);
    expect(o[1].veri).toEqual(YASAK);
    expect(ilkVeriAdlari(o)).toEqual(['inventory', 'orders']);
    expect(r.govde).not.toContain('Örnek Personel');
  });

  const ISTENEN = ['inventory', 'orders', 'leads', 'employees', 'payrolls', 'settings', 'subscriptions', 'shipments', 'opsLocks', 'tanimsizKoleksiyon'];
  const izinli = ISTENEN.filter(c => isAllowed('Sales', c, 'read'));
  const yasak = ISTENEN.filter(c => !isAllowed('Sales', c, 'read'));

  it('sözleşme: ilk veri listesi «hepsi» (ya da parametre yok) iken istenen her koleksiyon TAM OLARAK BİRİNİ alır', async () => {
    expect(izinli.length).toBeGreaterThan(0);
    expect(yasak.length).toBeGreaterThan(0);
    expect(izinli).toEqual(expect.arrayContaining(['opsLocks', 'tanimsizKoleksiyon']));   // boş ilk veri yolu aynen
    for (const init of ['&init=*', '']) {
      // `gecersiz.ad` ad süzgecinden geçmez: iki olayda da yer almaz.
      const r = await akis('Sales', `colls=${ISTENEN.join(',')},gecersiz.ad${init}`, ilkVeriSayisi(izinli.length));
      const o = cozumle(r.govde);
      expect(yetkisizler(o)).toEqual([yasak]);
      expect(ilkVeriAdlari(o)).toEqual(izinli);
    }
  });

  it('ilk veri listesi alt küme ya da boşken: izinli ama listede olmayan ikisini de almaz; yasak yine bildirilir', async () => {
    const alt = cozumle((await akis('Sales', 'colls=inventory,orders,employees&init=inventory', ilkVeriSayisi(1))).govde);
    expect(yetkisizler(alt)).toEqual([['employees']]);
    expect(ilkVeriAdlari(alt)).toEqual(['inventory']);
    const bos = cozumle((await akis('Sales', 'colls=inventory,employees&init=', o => yetkisizler(o).length > 0)).govde);
    expect(bos.map(x => x.ad)).toEqual(['retry', 'yetkisiz']);
    expect(bos[1].veri).toEqual(['employees']);
  });

  it('dinlenecekler listesinde olmayan ad (yalnız ilk veri listesinde) bildirime girmez', async () => {
    const o = cozumle((await akis('Sales', 'colls=inventory,employees&init=inventory,payrolls', ilkVeriSayisi(1))).govde);
    expect(yetkisizler(o)).toEqual([['employees']]);
    expect(ilkVeriAdlari(o)).toEqual(['inventory']);
  });

  it('Yönetici aynı istekte `yetkisiz` almaz', async () => {
    const o = cozumle((await akis('Admin', 'colls=employees,inventory,payrolls,orders&init=*', ilkVeriSayisi(4))).govde);
    expect(o.map(x => x.ad)).toEqual(['retry', 'init', 'init', 'init', 'init']);
  });

  it('tümü yasak → 403, hiç olay yok', async () => {
    const r = await akis('Sales', `colls=${YASAK.join(',')}&init=*`);
    expect(r.s).toBe(403);
    expect(r.govde).not.toContain('event:');
  });

  it('ilk veri sorgusu düşse de bildirim gelmiştir: bildirim, ardından hata olayı', async () => {
    let dustu = 0;
    G.__akisYetkisizAriza = (sql: string) => { const ilkVeri = sql.startsWith('SELECT coll, id, data FROM docs WHERE'); if (ilkVeri) dustu++; return ilkVeri; };
    try {
      const o = cozumle((await akis('Sales', 'colls=inventory,employees&init=*', x => x.some(y => y.ad === 'err'))).govde);
      expect(o.map(x => x.ad)).toEqual(['retry', 'yetkisiz', 'err']);
      expect(o[1].veri).toEqual(['employees']);
      expect(dustu).toBe(1);
    } finally { G.__akisYetkisizAriza = undefined; }
  });
});
