// @vitest-environment node
/**
 * satinAlmaHarcamasi.zincir.test.ts: `GET /api/reports/satin-alma-harcamasi` GERÇEK `server.ts` + GERÇEK express zinciriyle
 * (şartname HU1, § 3 «Uç»): uç bağlı mı, kimlik / iki adımlı doğrulama / rol kapısı (gerçek `isAllowed`), kiracı ayrımı.
 * Düzenek `kucukKapanislar.zincir.test.ts` ile AYNI kalıptır: sahte olanlar yalnız süreç dışına çıkanlardır (Firebase doğrulayıcısı,
 * `pg` = PGlite, pg-boss, cron, vite, dotenv, giden `fetch`). Canlıya, Firebase'e, Mikro'ya istek YOK; veriler uydurmadır.
 */
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { isAllowed, type AppRole } from '../lib/rbac';

// ── Sahteler (yalnız süreç dışına çıkanlar) ────────────────────────────────────────────────────────────────────────────────
vi.mock('dotenv', () => ({ default: { config: () => ({ parsed: {} }) }, config: () => ({ parsed: {} }) }));
vi.mock('firebase-admin/auth', () => {
  const g = globalThis as Record<string, unknown>;
  const cagrilar: Array<{ ne: string; kim: string }> = [];
  g.__harcamaHesap = cagrilar;
  let sira = 0;
  return {
    getAuth: () => ({
      // Belirteç biçimi: "<uid>|<e-posta>|<1|0>"; imza yok; yalnız bu sınamada.
      verifyIdToken: async (t: string) => {
        const [uid, email, v] = String(t).split('|');
        if (!uid || !email) throw new Error('geçersiz belirteç');
        return { uid, email, email_verified: v === '1' };
      },
      revokeRefreshTokens: async () => undefined,
      createUser: async (d: { email: string }) => { sira++; cagrilar.push({ ne: 'ac', kim: d.email }); return { uid: `acilan-${sira}` }; },
      deleteUser: async (uid: string) => { cagrilar.push({ ne: 'sil', kim: uid }); },
      generatePasswordResetLink: async (email: string) => `https://example.test/parola-belirle?kime=${encodeURIComponent(email)}`,
    }),
  };
});
// Giden posta: taşıyıcı sahte (hiçbir posta sunucusuna bağlantı açılmaz); her ileti kaydedilir.
vi.mock('nodemailer', () => {
  const giden: Array<Record<string, unknown>> = [];
  (globalThis as Record<string, unknown>).__harcamaPosta = giden;
  return { createTransport: () => ({ sendMail: async (ileti: Record<string, unknown>) => { giden.push(ileti); }, verify: async () => true, close: () => undefined }) };
});
vi.mock('pg-boss', () => ({
  PgBoss: class { on() {} async start() {} async createQueue() {} async work() {} async send() { return null; } async stop() {} },
}));
vi.mock('node-cron', () => ({ default: { schedule: () => ({ stop() {}, start() {} }), validate: () => true } }));
vi.mock('vite', () => ({ createServer: async () => ({ middlewares: (_q: unknown, _s: unknown, n: () => void) => n() }) }));
vi.mock('pg', async () => {
  const { PGlite } = await import('@electric-sql/pglite');
  const db = new PGlite();
  const g = globalThis as Record<string, unknown>;
  g.__harcamaPg = db;
  const q = async (text: unknown, params?: unknown[]) => {
    let sql = String(text); let p = params;
    if (text && typeof text === 'object') { const o = text as { text: string; values?: unknown[] }; sql = o.text; p = o.values; }
    if (!p || p.length === 0) {
      const r = await db.exec(sql);
      const son = r[r.length - 1];
      if (!son) return { rows: [], rowCount: null };                              // boş betik: `pg` de satır sayısı vermez
      return { rows: son.rows, rowCount: son.affectedRows ?? son.rows.length };
    }
    const r = await db.query(sql, p);
    return { rows: r.rows, rowCount: r.affectedRows ?? r.rows.length };
  };
  class Pool { query = q; async connect() { return { query: q, release() {} }; } on() {} async end() {} }
  class Client { query = q; async connect() {} async end() {} on() {} }
  return { default: { Pool, Client }, Pool, Client };
});

// Paralel koşan takımın yükü altında tek tek istekler yavaşlayabilir: sınama başına süre gevşek (düzenek kurulumu ayrıca süreli).
vi.setConfig({ testTimeout: 90_000 });

// ── Düzenek ────────────────────────────────────────────────────────────────────────────────────────────────────────────────
interface Pg { query: (sql: string, p?: unknown[]) => Promise<{ rows: Array<Record<string, unknown>> }> }
const G = globalThis as Record<string, unknown>;
const pg = (): Pg => G.__harcamaPg as Pg;
let sunucu: http.Server | undefined;
let kapiNo = 0;
let yuklemeDizini = '';
const gercekFetch = globalThis.fetch;
const KIRACI = 'CETPA';
const BASKA_KIRACI = 'BASKA-FIRMA';
const eposta = (uid: string): string => `${uid.toLowerCase()}@example.test`;
const belirtec = (uid: string, ep = eposta(uid), dogrulanmis = true): Record<string, string> => ({ Authorization: `Bearer ${uid}|${ep}|${dogrulanmis ? 1 : 0}` });

interface Yanit { s: number; j: Record<string, unknown>; metin: string; basliklar: http.IncomingHttpHeaders }
let ipSayaci = 0;
/** Her istek ayrı «istemci IP'si» taşır (vekilin yazdığı gibi): IP anahtarlı sınırlayıcılar (kimlik uçları: 20 istek / 15 dk) sınamayı kesmesin. */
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
        coz({ s: durum, j, metin, basliklar: r.headers });
      });
    });
    q.setTimeout(20_000, () => q.destroy(new Error(`zaman aşımı: ${yontem} ${yol}`)));
    q.on('error', reddet);
    if (veri !== undefined) q.write(veri);
    q.end();
  });
}
const bekle = async (kosul: () => boolean | Promise<boolean>, ms: number, ne: string): Promise<void> => {
  const son = Date.now() + ms;
  while (Date.now() < son) { if (await kosul()) return; await new Promise(r => setTimeout(r, 50)); }
  throw new Error(`beklenen olmadı (${ms} ms): ${ne}`);
};

const belgeKoy = (coll: string, id: string, data: Record<string, unknown>): Promise<unknown> =>
  pg().query('INSERT INTO docs (coll, id, data) VALUES ($1, $2, $3::jsonb) ON CONFLICT (coll, id) DO UPDATE SET data = EXCLUDED.data', [coll, id, JSON.stringify(data)]);
const icUid = (rol: AppRole): string => `ic-${rol}`;
const ic = (rol: AppRole): Record<string, string> => belirtec(icUid(rol));

const UC = '/api/reports/satin-alma-harcamasi?aylar=2026-07';
const ROLLER: AppRole[] = ['Admin', 'Manager', 'Purchasing', 'Accounting', 'Logistics', 'Dealer', 'B2B'];
const OKUYAN: AppRole[] = ['Admin', 'Manager', 'Purchasing', 'Accounting'];

beforeAll(async () => {
  yuklemeDizini = fs.mkdtempSync(path.join(os.tmpdir(), 'satin-alma-harcamasi-'));
  process.env.PORT = '0';
  process.env.NODE_ENV = 'test';
  process.env.DATABASE_URL = 'postgres://sinama/yok';
  process.env.SESSION_TOKEN_SECRET = 'sinama-sirri';
  process.env.UPLOAD_DIR = yuklemeDizini;
  process.env.SUPER_ADMIN_EMAILS = 'super@example.test';
  for (const ad of Object.keys(process.env)) {
    if (/^(STRIPE|RESEND|LUCA|SHOPIFY|SMTP|GEMINI|ANTHROPIC|MIKRO|IYZICO|TRENDYOL|HEPSIBURADA|DHL|UPS|FEDEX|YURTICI|MNG|ARAS|WHATSAPP|FIREBASE|GOOGLE_APPLICATION|OPS_|SERVER_TENANT_)/.test(ad)) delete process.env[ad];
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
  await bekle(async () => {
    const r = await pg().query("SELECT to_regclass('docs') AS d, to_regclass('mfa_secrets') AS m");
    return !!(r.rows[0].d && r.rows[0].m);
  }, 60_000, 'tablolar hazır');

  for (const rol of ROLLER) await belgeKoy('users', icUid(rol), { email: eposta(icUid(rol)), role: rol, companyId: KIRACI });
  await belgeKoy('inventory', 'kart-1', { sku: 'ORNEK-1', category: 'Boya', companyId: KIRACI });
  await belgeKoy('inventory', 'kart-2', { sku: 'ORNEK-1', category: 'Yabancı Kategori', companyId: BASKA_KIRACI });
  const satir = { sth_stok_kod: 'ORNEK-1', sth_tarih: '2026-07-05T00:00:00', sth_tip: 0, sth_evraktip: 3, sth_normal_iade: 0, sth_miktar: 1 };
  await belgeKoy('inventoryMovements', 'h-1', { ...satir, sth_tutar: 500, companyId: KIRACI });
  await belgeKoy('inventoryMovements', 'h-2', { ...satir, sth_tutar: 9999, companyId: BASKA_KIRACI });
}, 240_000);

afterAll(async () => {
  globalThis.fetch = gercekFetch;
  const s = sunucu;
  if (s) { s.closeAllConnections(); await new Promise<void>(r => s.close(() => r())); }
  if (yuklemeDizini) fs.rmSync(yuklemeDizini, { recursive: true, force: true });
}, 30_000);

const BEKLENEN = {
  success: true, gunuOkunamayanSatir: 0,
  aylar: [{ ay: '2026-07', kategoriler: [{ kategori: 'Boya', tutar: 500 }], kategorisiz: { tutar: 0, stokKodu: 0 }, netiBilinmeyenSatir: 0, faturasizGirisSatiri: 0 }],
};

describe('GET /api/reports/satin-alma-harcamasi (gerçek zincir)', () => {
  it('kimliksiz 401', async () => {
    const r = await istek('GET', UC);
    expect(r.s, r.metin).toBe(401);
  });

  it('Yönetici ile Satın Alma AYNI yanıtı alır; başka kiracının satırı ve kartı girmez', async () => {
    const yonetici = await istek('GET', UC, ic('Admin'));
    const satinAlma = await istek('GET', UC, ic('Purchasing'));
    expect([yonetici.s, satinAlma.s], yonetici.metin).toEqual([200, 200]);
    expect(yonetici.j).toEqual(BEKLENEN);
    expect(satinAlma.j).toEqual(yonetici.j);
  });

  it.each(ROLLER)('rol kapısı (gerçek `isAllowed`): %s', async rol => {
    const beklenen = OKUYAN.includes(rol);
    expect(isAllowed(rol, 'purchaseBudgets', 'read')).toBe(beklenen);
    const r = await istek('GET', UC, ic(rol));
    expect(r.s, r.metin).toBe(beklenen ? 200 : 403);
  });

  it('iki adımlı doğrulaması açık kullanıcı doğrulanmış oturum olmadan 403 `mfaRequired` alır', async () => {
    const uid = 'mfali';
    await belgeKoy('users', uid, { email: eposta(uid), role: 'Admin', companyId: KIRACI });
    await pg().query('INSERT INTO mfa_secrets (uid, secret, enabled) VALUES ($1, $2, true)', [uid, 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP']);
    const r = await istek('GET', UC, belirtec(uid));
    expect([r.s, r.j.mfaRequired], r.metin).toEqual([403, true]);
  });
});
