// @vitest-environment node
/**
 * mfaCerezi.zincir.test.ts — iki adımlı doğrulama çerezi, GERÇEK `server.ts` + GERÇEK express zinciriyle: sunucunun hangi
 * anahtarla imzaladığı ve bozuk imzalarda kapının yanıtı. Düzenek `kucukKapanislar.zincir.test.ts` ile AYNI kalıptır (sahte
 * olanlar: Firebase belirteç doğrulayıcısı, `pg` havuzu = süreç içi PGlite, pg-boss, node-cron, vite, dotenv, dışarı giden fetch).
 * Ortamda YALNIZ oturum sırrı tanımlıdır. Sır değerleri uydurmadır; canlıya, Firebase'e, Mikro'ya istek YOK.
 */
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash, createHmac } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { generateSync as totpKodu } from 'otplib';
import { mfaCerezAnahtari } from './mfaAnahtari';

vi.mock('dotenv', () => ({ default: { config: () => ({ parsed: {} }) }, config: () => ({ parsed: {} }) }));
vi.mock('firebase-admin/auth', () => ({
  getAuth: () => ({
    // Belirteç biçimi: "<uid>|<e-posta>|<1|0>" — imza yok; yalnız bu sınamada.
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
  g.__mfaCereziPg = db;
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

// Paralel koşan takımın yükü altında istekler yavaşlayabilir.
vi.setConfig({ testTimeout: 90_000 });

interface Pg { query: (sql: string, p?: unknown[]) => Promise<{ rows: Array<Record<string, unknown>> }> }
const G = globalThis as Record<string, unknown>;
const pg = (): Pg => G.__mfaCereziPg as Pg;

let sunucu: http.Server | undefined;
let kapiNo = 0;
let yuklemeDizini = '';
const gercekFetch = globalThis.fetch;
const OTURUM_SIRRI = 'uydurma-zincir-oturum-sirri';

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

const KULLANICI = 'ic-yonetici';
const EPOSTA = 'ic-yonetici@example.test';
const BELIRTEC: Record<string, string> = { Authorization: `Bearer ${KULLANICI}|${EPOSTA}|1` };
const SABIT_SIR = 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP';
const mfaKaydiKoy = (uid: string): Promise<unknown> =>
  pg().query('INSERT INTO mfa_secrets (uid, secret, enabled) VALUES ($1, $2, true) ON CONFLICT (uid) DO UPDATE SET secret = $2, enabled = true', [uid, SABIT_SIR]);
// Bir kod yalnız bir kez kabul edilir: ilk doğrulamanın çerezi saklanır, sonraki sınamalar onu kullanır.
let ilkCerez = '';
async function mfaIleGir(b: Record<string, string>): Promise<string> {
  if (ilkCerez) return ilkCerez;
  const r = await istek('POST', '/api/mfa/verify', b, { code: totpKodu({ secret: SABIT_SIR }) });
  expect([r.s, r.j.ok], r.metin).toEqual([200, true]);
  const cerez = String((r.basliklar['set-cookie'] ?? [])[0] ?? '').split(';')[0];
  expect(cerez).toMatch(/^__cetpa_mfa=/);
  ilkCerez = cerez;
  return cerez;
}

beforeAll(async () => {
  yuklemeDizini = fs.mkdtempSync(path.join(os.tmpdir(), 'mfa-cerezi-'));
  process.env.PORT = '0';
  process.env.NODE_ENV = 'test';
  process.env.DATABASE_URL = 'postgres://sinama/yok';
  process.env.UPLOAD_DIR = yuklemeDizini;
  for (const ad of Object.keys(process.env)) {
    if (/^(STRIPE|RESEND|LUCA|SHOPIFY|SMTP|GEMINI|ANTHROPIC|MIKRO|IYZICO|TRENDYOL|HEPSIBURADA|DHL|UPS|FEDEX|YURTICI|MNG|ARAS|WHATSAPP|FIREBASE|GOOGLE_APPLICATION|OPS_|SERVER_TENANT_)/.test(ad)) delete process.env[ad];
  }
  delete process.env.MFA_COOKIE_SECRET;                    // `server.ts` içe aktarılmadan ÖNCE: yalnız oturum sırrı kalır
  process.env.SESSION_TOKEN_SECRET = OTURUM_SIRRI;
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
  await pg().query('INSERT INTO docs (coll, id, data) VALUES ($1, $2, $3::jsonb)', ['users', KULLANICI, JSON.stringify({ email: EPOSTA, role: 'Admin', companyId: 'CETPA' })]);
  await mfaKaydiKoy(KULLANICI);
}, 240_000);

afterAll(async () => {
  globalThis.fetch = gercekFetch;
  const s = sunucu;
  if (s) { s.closeAllConnections(); await new Promise<void>(r => s.close(() => r())); }
  if (yuklemeDizini) fs.rmSync(yuklemeDizini, { recursive: true, force: true });
}, 30_000);

// ── Sınamalar ──────────────────────────────────────────────────────────────────────────────────────────────────────────────
const imzala = (yuk: string, anahtar: string): string => createHmac('sha256', anahtar).update(yuk).digest('base64url');
const gelecekYuk = (): string => Buffer.from(`${KULLANICI}|${Date.now() + 3_600_000}`).toString('base64url');
const korumaliUc = (cerez?: string): Promise<Yanit> =>
  istek('GET', '/api/db/inventory', cerez ? { ...BELIRTEC, Cookie: cerez } : BELIRTEC);
const ret = (r: Yanit): unknown[] => [r.s, r.j.mfaRequired];
/** Sunucunun verdiği çerez: ad, yük ve imza ayrı. */
async function sunucuCerezi(): Promise<{ yuk: string; imza: string }> {
  const [, deger] = (await mfaIleGir(BELIRTEC)).split('=');
  const [yuk, imza] = decodeURIComponent(deger).split('.');
  return { yuk, imza };
}
const cerezYap = (yuk: string, imza: string): string => `__cetpa_mfa=${yuk}.${encodeURIComponent(imza)}`;

describe('iki adımlı doğrulama çerezi', () => {
  it('çerezsiz istek 403 mfaRequired', async () => {
    expect(ret(await korumaliUc())).toEqual([403, true]);
  });

  it('sunucu çerezi oturum sırrından türeyen anahtarla imzalar', async () => {
    const { yuk, imza } = await sunucuCerezi();
    expect(imza).toBe(imzala(yuk, mfaCerezAnahtari({ SESSION_TOKEN_SECRET: OTURUM_SIRRI })));
  });

  it('geliştirme yedeğiyle imzalanmış çerez 403 mfaRequired', async () => {
    const yuk = gelecekYuk();
    const yedek = createHash('sha256').update('cetpa-mfa-fallback').digest('hex');
    expect(ret(await korumaliUc(cerezYap(yuk, imzala(yuk, yedek))))).toEqual([403, true]);
  });

  it('geçerli çerez 200', async () => {
    const { yuk, imza } = await sunucuCerezi();
    const r = await korumaliUc(cerezYap(yuk, imza));
    expect(r.s, r.metin).toBe(200);
  });

  const bozuklar: Array<[string, (imza: string) => string]> = [
    ['aynı uzunlukta tek karakteri değişik', i => `${i.slice(0, -2)}${i.slice(-2, -1) === 'A' ? 'B' : 'A'}${i.slice(-1)}`],
    ['kısa', i => i.slice(0, -1)],
    ['uzun', i => `${i}A`],
    ['ASCII dışı (karakter sayısı aynı, bayt sayısı farklı)', i => `é${i.slice(1)}`],
  ];
  it.each(bozuklar)('imza %s → 403 mfaRequired (500 değil)', async (_ad, boz) => {
    const { yuk, imza } = await sunucuCerezi();
    const bozuk = boz(imza);
    expect(bozuk).not.toBe(imza);
    const r = await korumaliUc(cerezYap(yuk, bozuk));
    expect(ret(r), r.metin).toEqual([403, true]);
  });
});
