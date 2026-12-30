// @vitest-environment node
/**
 * satinAlmaGenelYol.zincir.test.ts — şartname «Onay Yönetimi C2» SD3: satın alma siparişinin sunucu alanları genel `/api/db`
 * yolundan yazılamaz; otomatik sipariş taslağı ve süper yönetici temizliği. GERÇEK `server.ts` + GERÇEK express zinciri +
 * GERÇEK SQL (PGlite). Düzenek `siparisKaynakKapisi.zincir.test` kalıbıdır.
 *
 * SAHTE OLANLAR (yalnız süreç dışına çıkan her şey): Firebase belirteç doğrulayıcısı (belirteç = "<uid>|<e-posta>|<1|0>"), `pg`
 * havuzu (süreç içi PGlite), pg-boss, node-cron, vite, `dotenv` (hiçbir ortam dosyası YÜKLENMEZ) ve dışarı giden `fetch`.
 */
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';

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
  (globalThis as Record<string, unknown>).__genelYolPg = db;
  const q = async (text: unknown, params?: unknown[]) => {
    let sql = String(text); let p = params;
    if (text && typeof text === 'object') { const o = text as { text: string; values?: unknown[] }; sql = o.text; p = o.values; }
    if (!p || p.length === 0) {
      const r = await db.exec(sql);
      const son = r[r.length - 1];
      return son ? { rows: son.rows, rowCount: son.affectedRows ?? son.rows.length } : { rows: [], rowCount: null };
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
const pg = (): Pg => (globalThis as Record<string, unknown>).__genelYolPg as Pg;

let sunucu: http.Server | undefined;
let kapiNo = 0;
let yuklemeDizini = '';
const gercekFetch = globalThis.fetch;

const KIRACI = 'CETPA';
const SUPER_EPOSTA = 'super@example.test';
const eposta = (uid: string): string => `${uid.toLowerCase()}@example.test`;
const belirtec = (uid: string, ep = eposta(uid)): Record<string, string> => ({ Authorization: `Bearer ${uid}|${ep}|1` });
const ROLLER = ['Admin', 'Manager', 'Purchasing', 'Logistics', 'Accounting', 'Sales'] as const;
const ic = (rol: (typeof ROLLER)[number]): Record<string, string> => belirtec(`ic-${rol}`);
const SUPER = belirtec('super-1', SUPER_EPOSTA);

interface Yanit { s: number; j: Record<string, unknown>; metin: string }
let ipSayaci = 0;
const sonrakiIp = (): string => { ipSayaci++; return `10.${(ipSayaci >> 16) & 255}.${(ipSayaci >> 8) & 255}.${ipSayaci & 255}`; };
function istek(yontem: string, yol: string, basliklar: Record<string, string> = {}, govde?: unknown): Promise<Yanit> {
  return new Promise((coz, reddet) => {
    const veri = govde === undefined ? undefined : JSON.stringify(govde);
    const q = http.request({
      host: '127.0.0.1', port: kapiNo, method: yontem, path: yol, agent: false,
      headers: {
        'X-Forwarded-For': sonrakiIp(), ...basliklar,
        ...(veri !== undefined ? { 'Content-Type': 'application/json', 'Content-Length': String(Buffer.byteLength(veri)) } : {}),
      },
    }, r => {
      const durum = r.statusCode;
      if (durum === undefined) { reddet(new Error(`durum kodu yok: ${yontem} ${yol}`)); return; }
      const parcalar: Buffer[] = [];
      r.on('data', (p: Buffer) => parcalar.push(p));
      r.on('end', () => {
        const metin = Buffer.concat(parcalar).toString('utf8');
        let j: Record<string, unknown> = {};
        try { const o: unknown = JSON.parse(metin); if (o && typeof o === 'object' && !Array.isArray(o)) j = o as Record<string, unknown>; } catch { /* düz metin */ }
        coz({ s: durum, j, metin });
      });
    });
    q.setTimeout(60_000, () => q.destroy(new Error(`zaman aşımı: ${yontem} ${yol}`)));
    q.on('error', reddet);
    if (veri !== undefined) q.write(veri);
    q.end();
  });
}
const bekle = async (kosul: () => boolean | Promise<boolean>, ms: number, ne: string): Promise<void> => {
  const son = Date.now() + ms;
  while (Date.now() < son) { if (await kosul()) return; await new Promise(r => setTimeout(r, 20)); }
  throw new Error(`beklenen olmadı (${ms} ms): ${ne}`);
};

const belgeKoy = (coll: string, id: string, data: Record<string, unknown>): Promise<unknown> =>
  pg().query('INSERT INTO docs (coll, id, data) VALUES ($1, $2, $3::jsonb) ON CONFLICT (coll, id) DO UPDATE SET data = EXCLUDED.data', [coll, id, JSON.stringify(data)]);
const belgeOku = async (coll: string, id: string): Promise<Record<string, unknown> | undefined> =>
  (await pg().query('SELECT data FROM docs WHERE coll = $1 AND id = $2', [coll, id])).rows[0]?.data as Record<string, unknown> | undefined;
const siparisSayisi = async (): Promise<number> =>
  Number((await pg().query("SELECT count(*)::int AS n FROM docs WHERE coll = 'purchaseOrders'")).rows[0]?.n);

const RET = { error: 'Bu kayıt bu yoldan yazılamaz. Sayfayı yenileyin.' };
const SIPARIS = {
  companyId: KIRACI, orderNumber: 'PO-ORNEK001', supplier: 'Örnek Tedarik', supplierId: 'ted-1', mikroCariKod: 'ORN-CARI-1',
  items: [{ id: 'k-1', name: 'Örnek Ürün', sku: 'ORN-STOK-1', quantity: 2, purchasePrice: 10 }], totalAmount: 20,
  status: 'Taslak', onay: { talepId: 'talep-1', durum: 'pending' }, istekKimligi: 'istek-1', istekOzeti: 'ozet-1', katkiUidler: ['ic-Admin'],
  notes: 'ilk', createdAt: '2026-01-02T09:00:00.000Z',
};
let sayac = 0;
const siparisKur = async (ek: Record<string, unknown> = {}): Promise<string> => {
  const id = `genel-${++sayac}`;
  await belgeKoy('purchaseOrders', id, { ...SIPARIS, ...ek });
  return id;
};
/** Sunucu alanlarının her biri (farklı bir değerle) ve nokta yollu anahtarlar. */
const KORUNAN_GOVDELER: Array<Record<string, unknown>> = [
  { status: 'Sipariş Edildi' }, { onay: { talepId: 'talep-1', durum: 'approved' } }, { items: [] }, { totalAmount: 1 },
  { supplier: 'Başka Örnek' }, { supplierId: 'ted-2' }, { mikroCariKod: 'ORN-CARI-2' }, { orderNumber: 'PO-BASKA001' },
  { istekKimligi: 'istek-2' }, { istekOzeti: 'ozet-2' }, { katkiUidler: [] },
  { receivedApplied: true }, { stokGirisi: [] }, { geriAlmalar: [] },
  { 'onay.durum': 'approved' }, { 'items.0': { id: 'x' } }, { notes: 'yanında', status: 'Beklemede' },
];
const YAZIMLAR: Array<[ad: string, yap: (b: Record<string, string>, id: string, g: Record<string, unknown>) => Promise<Yanit>]> = [
  ['PATCH', (b, id, g) => istek('PATCH', `/api/db/purchaseOrders/${id}`, b, g)],
  ['PUT', (b, id, g) => istek('PUT', `/api/db/purchaseOrders/${id}`, b, g)],
  ['PUT?merge=1', (b, id, g) => istek('PUT', `/api/db/purchaseOrders/${id}?merge=1`, b, g)],
  ['cas', (b, id, g) => istek('PATCH', `/api/db/purchaseOrders/${id}/cas`, b, { field: 'status', expect: 'Taslak', set: g })],
  ['POST', (b, _id, g) => istek('POST', '/api/db/purchaseOrders', b, g)],
];

beforeAll(async () => {
  yuklemeDizini = fs.mkdtempSync(path.join(os.tmpdir(), 'satin-alma-genel-yol-'));
  process.env.PORT = '0';
  process.env.NODE_ENV = 'test';
  process.env.DATABASE_URL = 'postgres://sinama/yok';      // yalnız «PG var» dalını açar; havuz PGlite
  process.env.SESSION_TOKEN_SECRET = 'sinama-sirri';
  process.env.UPLOAD_DIR = yuklemeDizini;
  for (const ad of Object.keys(process.env)) {
    if (/^(STRIPE|RESEND|LUCA|SHOPIFY|SMTP|GEMINI|ANTHROPIC|MIKRO|IYZICO|TRENDYOL|HEPSIBURADA|DHL|UPS|FEDEX|YURTICI|MNG|ARAS|WHATSAPP|FIREBASE|GOOGLE_APPLICATION|OPS_|SERVER_TENANT_|SUPER_ADMIN)/.test(ad)) delete process.env[ad];
  }
  process.env.SUPER_ADMIN_EMAILS = SUPER_EPOSTA;          // modül sabiti: server.ts içe aktarılmadan ÖNCE
  globalThis.fetch = (async () => new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } })) as typeof fetch;

  const casus = vi.spyOn(http, 'createServer');
  await import('../../server.ts');
  await bekle(() => casus.mock.results.some(r => r.type === 'return'), 150_000, 'sunucu dinleyicisi kuruldu');
  sunucu = casus.mock.results[casus.mock.calls.findIndex(a => typeof a[0] === 'function')].value as http.Server;
  casus.mockRestore();
  await bekle(() => sunucu?.listening === true, 30_000, 'sunucu dinliyor');
  kapiNo = (sunucu.address() as AddressInfo).port;
  await bekle(async () => {
    const t = (await pg().query("SELECT to_regclass('docs') AS d, to_regclass('mfa_secrets') AS m, to_regclass('mikro_stok_hareketleri') AS s, to_regclass('mikro_cari_hesaplar') AS c")).rows[0];
    return !!(t.d && t.m && t.s && t.c);
  }, 60_000, 'tablolar hazır');
  for (const rol of ROLLER) await belgeKoy('users', `ic-${rol}`, { email: eposta(`ic-${rol}`), role: rol, companyId: KIRACI });
  await belgeKoy('users', 'super-1', { email: SUPER_EPOSTA, role: 'Admin', companyId: KIRACI });
}, 240_000);

afterAll(async () => {
  globalThis.fetch = gercekFetch;
  const s = sunucu;
  if (s) { s.closeAllConnections(); await new Promise<void>(r => s.close(() => r())); }
  if (yuklemeDizini) fs.rmSync(yuklemeDizini, { recursive: true, force: true });
}, 30_000);

describe('sunucu alanı taşıyan gövde', () => {
  it.each(YAZIMLAR)('%s: 409, hiçbir şey yazılmaz (Yönetici, süper yönetici, Satın Alma)', async (ad, yap) => {
    const id = await siparisKur();
    const once = await belgeOku('purchaseOrders', id);
    const sayi = await siparisSayisi();
    for (const [kim, b] of [['Yönetici', ic('Admin')], ['süper yönetici', SUPER], ['Satın Alma', ic('Purchasing')]] as const) {
      for (const g of KORUNAN_GOVDELER) {
        const r = await yap(b, id, g);
        expect([r.s, r.j], `${ad} ${kim} ${JSON.stringify(g)}`).toEqual([409, RET]);
      }
    }
    expect(await belgeOku('purchaseOrders', id)).toEqual(once);
    expect(await siparisSayisi()).toBe(sayi);
  });

  it('açık alanlar yazılır, sunucu alanları aynen kalır (PATCH / PUT / PUT?merge=1 / cas)', async () => {
    for (const [ad, yap] of YAZIMLAR.filter(([a]) => a !== 'POST')) {
      const id = await siparisKur();
      const r = await yap(ic('Purchasing'), id, { notes: `yeni ${ad}`, expectedDate: '2026-02-03', updatedAt: '2026-02-03T00:00:00.000Z' });
      expect(r.s, `${ad}: ${r.metin}`).toBe(200);
      // Düz PUT açık alanları tam değiştirir (`createdAt` gövdede yoksa gider); sunucu alanları her yöntemde kalır.
      const { notes: _n, createdAt: _c, ...korunan } = SIPARIS;
      expect(await belgeOku('purchaseOrders', id), ad).toMatchObject({ ...korunan, notes: `yeni ${ad}`, expectedDate: '2026-02-03' });
    }
  });

  it('başka kiracının siparişi bugünkü sahiplik yanıtını alır', async () => {
    const id = await siparisKur({ companyId: 'BASKA-FIRMA' });
    const r = await istek('PATCH', `/api/db/purchaseOrders/${id}`, ic('Admin'), { status: 'Beklemede' });
    expect(r.s, r.metin).toBe(403);
  });
});

describe('genel yoldan yeni satır açılmaz', () => {
  it('POST ve satırı olmayan PUT / PUT?merge=1 / PATCH 409; cas 404; satır yok', async () => {
    const sayi = await siparisSayisi();
    for (const b of [ic('Admin'), SUPER, ic('Purchasing')]) {
      for (const g of [{ notes: 'yeni' }, {}, { status: 'Taslak', items: [] }]) {
        for (const [ad, yap] of YAZIMLAR.filter(([a]) => a !== 'cas')) {
          const r = await yap(b, 'genel-olmayan', g);
          expect([r.s, r.j], `${ad} ${JSON.stringify(g)}`).toEqual([409, RET]);
        }
      }
      expect((await istek('PATCH', '/api/db/purchaseOrders/genel-olmayan/cas', b, { field: 'status', expect: 'Taslak', set: { notes: 'n' } })).s).toBe(404);
    }
    expect(await belgeOku('purchaseOrders', 'genel-olmayan')).toBeUndefined();
    expect(await siparisSayisi()).toBe(sayi);
  });

  it('yazma yetkisi olmayan rol bugünkü gibi 403 alır', async () => {
    const id = await siparisKur();
    for (const rol of ['Logistics', 'Accounting', 'Sales'] as const) {
      for (const [ad, yap] of YAZIMLAR) {
        for (const g of [{ notes: 'n' }, { status: 'Beklemede' }]) {
          expect((await yap(ic(rol), id, g)).s, `${rol} ${ad}`).toBe(403);
        }
        if (ad !== 'cas') expect((await yap(ic(rol), 'genel-olmayan', { notes: 'n' })).s, `${rol} ${ad} satırsız`).toBe(403);
      }
    }
    expect((await belgeOku('purchaseOrders', id))?.status).toBe('Taslak');
  });

  it('küme dışındaki koleksiyon bugünkü gibi yazılır', async () => {
    const r = await istek('PUT', '/api/db/leads/genel-lead', ic('Admin'), { name: 'Örnek', status: 'New', items: [] });
    expect(r.s, r.metin).toBe(200);
    expect(await belgeOku('leads', 'genel-lead')).toMatchObject({ status: 'New' });
  });
});

describe('atomik artırma', () => {
  const artir = (coll: string, id: string, field: string, b = ic('Admin')): Promise<Yanit> =>
    istek('PATCH', `/api/db/${coll}/${id}/increment`, b, { field, delta: 1 });

  it('satın alma siparişinin sunucu alanında 400 (sayısal olan ve satırda bulunmayan dâhil); satır değişmez', async () => {
    const id = await siparisKur();
    await pg().query("UPDATE docs SET data = data - 'onay' - 'mikroCariKod' WHERE coll = 'purchaseOrders' AND id = $1", [id]);
    const once = await belgeOku('purchaseOrders', id);
    for (const b of [ic('Admin'), SUPER, ic('Purchasing')]) {
      for (const alan of ['totalAmount', 'onay', 'mikroCariKod', 'status', 'items', 'katkiUidler', 'receivedApplied', 'stokGirisi', 'geriAlmalar']) {
        const r = await artir('purchaseOrders', id, alan, b);
        expect([r.s, r.j], alan).toEqual([400, { error: 'Bu alan artırılamaz.' }]);
      }
    }
    expect(await belgeOku('purchaseOrders', id)).toEqual(once);
  });

  it('başka koleksiyonda aynı adlı alan bugünkü gibi artar', async () => {
    await belgeKoy('leads', 'genel-artir', { companyId: KIRACI, status: 1, totalAmount: 5 });
    expect((await artir('leads', 'genel-artir', 'status')).s).toBe(200);
    expect((await artir('leads', 'genel-artir', 'totalAmount')).s).toBe(200);
    expect(await belgeOku('leads', 'genel-artir')).toMatchObject({ status: 2, totalAmount: 6 });
  });
});

describe('sunucunun öbür yazarları', () => {
  it('otomatik sipariş taslağı `status: Taslak` ile doğar (kiracılı, onay bağı yok)', async () => {
    await belgeKoy('inventory', 'genel-stok', { companyId: KIRACI, sku: 'ORN-STOK-1', name: 'Örnek Ürün', supplier: 'Örnek Tedarik', stockLevel: 1, lowStockThreshold: 5 });
    const r = await istek('POST', '/api/inventory/auto-reorder', ic('Purchasing'));
    expect([r.s, r.j.created], r.metin).toEqual([200, 1]);
    const { rows } = await pg().query("SELECT data FROM docs WHERE coll = 'purchaseOrders' AND data->>'inventoryId' = 'genel-stok'");
    expect(rows).toHaveLength(1);
    expect(rows[0].data).toMatchObject({ status: 'Taslak', source: 'auto-reorder', companyId: KIRACI, supplier: 'Örnek Tedarik' });
    expect((rows[0].data as Record<string, unknown>).onay).toBeUndefined();
  });

  it('süper yönetici temizliği `onay` taşıyan taslağı silmez', async () => {
    await pg().query("DELETE FROM docs WHERE coll = 'purchaseOrders'");
    const taslak = { companyId: KIRACI, source: 'auto-reorder', status: 'Taslak' };
    await belgeKoy('purchaseOrders', 'oto-bagsiz', taslak);
    await belgeKoy('purchaseOrders', 'oto-onayda', { ...taslak, onay: { talepId: 'talep-1', durum: 'pending' } });
    const kuru = await istek('POST', '/api/superadmin/temizlik/auto-reorder-taslak', SUPER, {});
    expect(kuru.j, kuru.metin).toMatchObject({ dryRun: true, silinecek: 1 });
    const sil = await istek('POST', '/api/superadmin/temizlik/auto-reorder-taslak', SUPER, { dryRun: false });
    expect(sil.j, sil.metin).toMatchObject({ success: true, silinen: 1 });
    expect(await belgeOku('purchaseOrders', 'oto-bagsiz')).toBeUndefined();
    expect(await belgeOku('purchaseOrders', 'oto-onayda')).toBeDefined();
  });
});
