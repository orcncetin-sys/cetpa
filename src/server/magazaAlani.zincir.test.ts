// @vitest-environment node
/**
 * magazaAlani.zincir.test.ts — mağaza alan adı: üç uç, GERÇEK `server.ts` + GERÇEK express zinciriyle. Geçersiz alanda dış istek
 * ve yazma yok; ürün eşleme adımında sonraki sayfa yalnız mağazanın kendi kökeninden izlenir.
 *
 * SAHTE OLANLAR (düzenek `entegrasyonUcKapilari.zincir.test.ts` kalıbı): Firebase belirteç doğrulayıcısı, `pg` havuzu (süreç içi
 * PGlite), pg-boss, node-cron, vite, `dotenv` ve dışarı giden `fetch` (kaydedilir, hiçbir yere gitmez). Sunucu `PORT=0` ile açılır.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';

vi.mock('dotenv', () => ({ default: { config: () => ({ parsed: {} }) }, config: () => ({ parsed: {} }) }));
vi.mock('firebase-admin/auth', () => ({
  getAuth: () => ({
    // Belirteç biçimi: "<uid>|<e-posta>" — imza yok; yalnız bu sınamada.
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
  (globalThis as Record<string, unknown>).__magazaPg = db;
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

vi.setConfig({ testTimeout: 60_000 });

interface Pg { query: (sql: string, p?: unknown[]) => Promise<{ rows: Array<Record<string, unknown>> }> }
const pg = (): Pg => (globalThis as Record<string, unknown>).__magazaPg as Pg;

const BELIRTEC = 'sinama-magaza-belirteci';
const ILETI = 'Geçersiz Shopify mağaza alan adı (yalnız *.myshopify.com).';
const YONETICI = { Authorization: 'Bearer yonetici|yonetici@example.test' };

let sunucu: http.Server | undefined;
let kapiNo = 0;
let yuklemeDizini = '';
const gercekFetch = globalThis.fetch;
/** Mağaza belirtecini taşıyan dış istekler (hiçbiri gitmez). */
const disari: string[] = [];
/** Ürün listesi yanıtlarının `link` başlığı, istek sırasıyla; liste bitince başlık yok. */
let baglar: string[] = [];

function sahteFetch(url: string): Response {
  const baslik: Record<string, string> = { 'content-type': 'application/json' };
  let govde: unknown = {};
  if (url.includes('/products.json')) {
    const bag = baglar.shift();
    if (bag) baslik.link = bag;
    const no = disari.length;
    govde = { products: [{ id: no, title: 'Ornek Urun', variants: [{ id: no * 10, sku: `ORN-${no}` }] }] };
  } else if (url.includes('/orders.json')) govde = { orders: [] };
  else if (url.includes('/draft_orders.json')) govde = { draft_order: { id: 9001, order_number: 1001 } };
  return new Response(JSON.stringify(govde), { status: 200, headers: baslik });
}

interface Yanit { s: number; j: Record<string, unknown> }
let ipSayaci = 0;
function istek(yol: string, govde: unknown = {}): Promise<Yanit> {
  return new Promise((coz, reddet) => {
    const veri = JSON.stringify(govde);
    ipSayaci++;
    const q = http.request({
      host: '127.0.0.1', port: kapiNo, method: 'POST', path: yol, agent: false,
      headers: {
        ...YONETICI, 'X-Forwarded-For': `10.0.${(ipSayaci >> 8) & 255}.${ipSayaci & 255}`,
        'Content-Type': 'application/json', 'Content-Length': String(Buffer.byteLength(veri)),
      },
    }, r => {
      const durum = r.statusCode;
      if (durum === undefined) { reddet(new Error(`durum kodu yok: ${yol}`)); return; }
      const parcalar: Buffer[] = [];
      r.on('data', (p: Buffer) => parcalar.push(p));
      r.on('end', () => coz({ s: durum, j: JSON.parse(Buffer.concat(parcalar).toString('utf8')) as Record<string, unknown> }));
    });
    q.setTimeout(20_000, () => q.destroy(new Error(`zaman aşımı: ${yol}`)));
    q.on('error', reddet);
    q.end(veri);
  });
}
const bekle = async (kosul: () => boolean | Promise<boolean>, ms: number, ne: string): Promise<void> => {
  const son = Date.now() + ms;
  while (Date.now() < son) { if (await kosul()) return; await new Promise(r => setTimeout(r, 50)); }
  throw new Error(`beklenen olmadı (${ms} ms): ${ne}`);
};
const belgeKoy = (coll: string, id: string, data: Record<string, unknown>): Promise<unknown> =>
  pg().query('INSERT INTO docs (coll, id, data) VALUES ($1, $2, $3::jsonb) ON CONFLICT (coll, id) DO UPDATE SET data = EXCLUDED.data', [coll, id, JSON.stringify(data)]);
const eslemeSayisi = async (): Promise<number> =>
  Number((await pg().query("SELECT count(*) AS n FROM docs WHERE coll = 'skuMappings'")).rows[0].n);

const TASLAK = { customerName: 'Şirin Yapı', lineItems: [{ title: 'Ornek Urun', price: 10, quantity: 1 }] };
const eslestir = (): Promise<Yanit> => istek('/api/sku-mapping/auto-match');
const bag = (adres: string): string => `<${adres}>; rel="next"`;
const urunAdresi = (kok: string): string => `${kok}/admin/api/2024-01/products.json`;

beforeAll(async () => {
  yuklemeDizini = fs.mkdtempSync(path.join(os.tmpdir(), 'magaza-alani-'));
  // Kabuktan sızmış olabilecek dış sistem kimlikleri: bu sınama hiçbirini kullanmaz (değerleri okunmaz, yazdırılmaz).
  for (const ad of Object.keys(process.env)) {
    if (/^(VITE_)?(STRIPE|RESEND|LUCA|SHOPIFY|SMTP|GEMINI|ANTHROPIC|MIKRO|IYZICO|TRENDYOL|HEPSIBURADA|AMAZON|PARASUT|LOGO|SAP|DYNAMICS|DHL|UPS|FEDEX|YURTICI|MNG|ARAS|WHATSAPP|FIREBASE|GOOGLE_APPLICATION|OPS_|SERVER_TENANT_)/.test(ad)) delete process.env[ad];
  }
  process.env.PORT = '0';
  process.env.NODE_ENV = 'test';
  process.env.DATABASE_URL = 'postgres://sinama/yok';      // yalnız «PG var» dalını açar; havuz PGlite
  process.env.SESSION_TOKEN_SECRET = 'sinama-sirri';
  process.env.UPLOAD_DIR = yuklemeDizini;
  globalThis.fetch = (async (girdi: unknown, init?: RequestInit) => {
    const url = String(typeof girdi === 'string' ? girdi : (girdi as { url?: string }).url ?? girdi);
    if (new Headers(init?.headers).get('X-Shopify-Access-Token') === null) return new Response('{}', { status: 200 });
    disari.push(url.replace(/\?.*$/, ''));
    return sahteFetch(url);
  }) as typeof fetch;

  const dinleyiciCasusu = vi.spyOn(http, 'createServer');
  await import('../../server.ts');
  await bekle(() => dinleyiciCasusu.mock.results.some(r => r.type === 'return'), 150_000, 'sunucu dinleyicisi kuruldu');
  const cagri = dinleyiciCasusu.mock.calls.findIndex(a => typeof a[0] === 'function');
  sunucu = dinleyiciCasusu.mock.results[cagri].value as http.Server;
  dinleyiciCasusu.mockRestore();
  await bekle(() => sunucu?.listening === true, 30_000, 'sunucu dinliyor');
  kapiNo = (sunucu.address() as AddressInfo).port;
  await bekle(async () => {
    const r = await pg().query("SELECT to_regclass('docs') AS d, to_regclass('mfa_secrets') AS m");
    return !!(r.rows[0].d && r.rows[0].m);
  }, 60_000, 'tablolar hazır');

  await belgeKoy('users', 'yonetici', { email: 'yonetici@example.test', role: 'Admin', companyId: 'CETPA' });
  await belgeKoy('inventory', 'ORN-1', { sku: 'ORN-1', name: 'Ornek Urun', companyId: 'CETPA' });
}, 240_000);

afterAll(async () => {
  globalThis.fetch = gercekFetch;
  delete process.env.SHOPIFY_ACCESS_TOKEN;
  delete process.env.SHOPIFY_STORE_DOMAIN;
  const s = sunucu;
  if (s) { s.closeAllConnections(); await new Promise<void>(r => s.close(() => r())); }
  if (yuklemeDizini) fs.rmSync(yuklemeDizini, { recursive: true, force: true });
}, 30_000);

beforeEach(async () => {
  disari.length = 0;
  baglar = [];
  process.env.SHOPIFY_ACCESS_TOKEN = BELIRTEC;
  await pg().query("DELETE FROM docs WHERE coll = 'skuMappings'");
});

const alanKur = (alan: string): void => { process.env.SHOPIFY_STORE_DOMAIN = alan; };
const GECERSIZ = ['ornek.example', 'magaza.com', 'www.magaza.myshopify.com', 'magaza.myshopify.com:443', 'magaza.myshopify.com/yol', 'myshopify.com'];

describe('geçersiz mağaza alan adı — dış istek ve yazma yok', () => {
  it.each(GECERSIZ)('senkron: %s → 400', async alan => {
    alanKur(alan);
    const r = await istek('/api/shopify/sync');
    expect([r.s, r.j, disari]).toEqual([400, { error: ILETI }, []]);
  });

  it.each(GECERSIZ)('taslak sipariş: %s → 400', async alan => {
    alanKur(alan);
    const r = await istek('/api/shopify/draft-order', TASLAK);
    expect([r.s, r.j, disari]).toEqual([400, { error: ILETI }, []]);
  });

  it('taslak sipariş: belirteç yokken bugünkü ileti korunur (alan denetimi belirteçten SONRA)', async () => {
    alanKur('ornek.example');
    delete process.env.SHOPIFY_ACCESS_TOKEN;
    const r = await istek('/api/shopify/draft-order', TASLAK);
    expect([r.s, r.j, disari]).toEqual([400, { error: 'Shopify credentials missing.' }, []]);
  });

  it.each(GECERSIZ)('ürün eşleme: %s → 400, eşleme belgesi yazılmaz, tek uyarı satırı (ham değer yok)', async alan => {
    alanKur(alan);
    const uyari = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const r = await eslestir();
      expect([r.s, r.j]).toEqual([400, { success: false, error: ILETI }]);
      expect([disari, await eslemeSayisi()]).toEqual([[], 0]);
      const satirlar = uyari.mock.calls.map(c => c.join(' ')).filter(s => s.startsWith('[sku-mapping]'));
      expect(satirlar).toEqual(['[sku-mapping] Mağaza alan adı geçersiz; eşleme yazılmadı.']);
    } finally { uyari.mockRestore(); }
  });

  it('ürün eşleme: belirteç yoksa alan adına bakılmaz (dış istek yok, eşleme bugünkü gibi yazılır)', async () => {
    alanKur('ornek.example');
    delete process.env.SHOPIFY_ACCESS_TOKEN;
    const r = await eslestir();
    expect([r.s, disari, await eslemeSayisi()]).toEqual([200, [], 1]);
  });
});

describe('geçerli alan adı — üç uç aynı ana makineye gider', () => {
  it.each(['magaza', ' magaza.myshopify.com\n', 'https://magaza.myshopify.com/'])('%j', async alan => {
    alanKur(alan);
    expect((await istek('/api/shopify/sync')).s).toBe(200);
    expect((await istek('/api/shopify/draft-order', TASLAK)).s).toBe(200);
    expect((await eslestir()).s).toBe(200);
    expect(disari.map(u => new URL(u).origin)).toEqual(Array(4).fill('https://magaza.myshopify.com'));
  });
});

describe('ürün eşleme — sonraki sayfa adresi', () => {
  const KOK = 'https://magaza.myshopify.com';

  it.each([
    ['başka ana makine', urunAdresi('https://ornek.example')],
    ['başka mağaza', urunAdresi('https://baska-magaza.myshopify.com')],
    ['son eki benzeyen ana makine', urunAdresi(`${KOK}.ornek.example`)],
    ['başka şema', urunAdresi('http://magaza.myshopify.com')],
    ['başka kapı', urunAdresi('https://magaza.myshopify.com:8443')],
    ['ayrıştırılamayan adres', '/admin/api/2024-01/products.json?page_info=x'],
  ])('%s → izlenmez, eşleme belgesi yazılmaz, hata döner', async (_ad, adres) => {
    alanKur('magaza.myshopify.com');
    baglar = [bag(adres)];
    const r = await eslestir();
    expect([r.s, r.j]).toEqual([500, { success: false, error: 'Shopify sonraki sayfa adresi mağaza alan adıyla eşleşmiyor.' }]);
    expect(disari).toEqual([urunAdresi(KOK)]);
    expect(await eslemeSayisi()).toBe(0);
  });

  it('büyük harfli alan adı + iki sayfa: sayfalama sürer', async () => {
    alanKur('Magaza.myshopify.com');
    baglar = [bag(`${urunAdresi(KOK)}?page_info=iki`)];
    const r = await eslestir();
    expect([r.s, r.j.success, r.j.shopifyVariants]).toEqual([200, true, 2]);
    expect(disari).toEqual([urunAdresi('https://Magaza.myshopify.com'), urunAdresi(KOK)]);
    expect(await eslemeSayisi()).toBe(1);
  });
});
