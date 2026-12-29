// @vitest-environment node
/**
 * firmaKimligi.zincir.test.ts — `GET /api/firma-kimligi` GERÇEK `server.ts` + GERÇEK express zinciri + PGlite
 * (kalıp: muhasebeEsikleri.zincir.test.ts). Ölçülen: rol / iki adımlı doğrulama kapısı, kapalı alan listesi, kiracı kuralı
 * (eski genel `settings/app`'e yalnız sunucunun kendi kiracısı, belge düzeyinde düşülür) ve envanter bloğunun bağlılığı.
 * SAHTE OLANLAR: belirteç doğrulayıcısı, `pg` (PGlite), pg-boss, node-cron, vite, dotenv; dışarı fetch kapalı. Veri uydurmadır.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHmac } from 'node:crypto';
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
  (globalThis as Record<string, unknown>).__fkPg = db;
  const q = async (text: unknown, params?: unknown[]) => {
    let sql = String(text); let p = params;
    if (text && typeof text === 'object') { const o = text as { text: string; values?: unknown[] }; sql = o.text; p = o.values; }
    // 500 vakası: bayrakta adı geçen belgeyi okuyan sorgu fırlatır.
    const patlat = (globalThis as Record<string, unknown>).__fkPatlat;
    if (typeof patlat === 'string' && p?.includes(patlat)) throw new Error('ham-ileti-isareti: bağlantı koptu');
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

vi.setConfig({ testTimeout: 120_000, hookTimeout: 240_000 });

interface Pg { query: (sql: string, p?: unknown[]) => Promise<{ rows: Array<Record<string, unknown>> }> }
const pg = (): Pg => (globalThis as Record<string, unknown>).__fkPg as Pg;
let sunucu: http.Server | undefined;
let kapiNo = 0;
let yuklemeDizini = '';
const gercekFetch = globalThis.fetch;
const eposta = (uid: string): string => `${uid.toLowerCase()}@example.test`;
const kimlik = (uid: string) => ({ Authorization: `Bearer ${uid}|${eposta(uid)}|1` });
let ipSayaci = 0;

interface Yanit { s: number; j: Record<string, unknown>; metin: string; onbellek: string }
function istek(yontem: string, yol: string, basliklar: Record<string, string>, govde?: unknown): Promise<Yanit> {
  return new Promise((coz, reddet) => {
    const veri = govde === undefined ? undefined : JSON.stringify(govde);
    ipSayaci++;
    const q = http.request({
      host: '127.0.0.1', port: kapiNo, method: yontem, path: yol, agent: false,
      headers: { 'X-Forwarded-For': `10.9.${(ipSayaci >> 8) & 255}.${ipSayaci & 255}`, ...basliklar,
        ...(veri !== undefined ? { 'Content-Type': 'application/json', 'Content-Length': String(Buffer.byteLength(veri)) } : {}) },
    }, r => {
      const durum = r.statusCode;
      if (durum === undefined) { reddet(new Error('durum kodu yok')); return; }
      const parcalar: Buffer[] = [];
      r.on('data', (p: Buffer) => parcalar.push(p));
      r.on('end', () => {
        const metin = Buffer.concat(parcalar).toString('utf8');
        let j: Record<string, unknown> = {};
        try { const o: unknown = JSON.parse(metin); if (o && typeof o === 'object' && !Array.isArray(o)) j = o as Record<string, unknown>; } catch { /* düz metin */ }
        coz({ s: durum, j, metin, onbellek: String(r.headers['cache-control'] ?? '') });
      });
    });
    q.setTimeout(60_000, () => q.destroy(new Error('zaman aşımı')));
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

const MFA_SIRRI = 'sinama-mfa-sirri';
const mfaCerezi = (uid: string): string => {
  const yuk = Buffer.from(`${uid}|${Date.now() + 3_600_000}`).toString('base64url');
  return `__cetpa_mfa=${yuk}.${createHmac('sha256', MFA_SIRRI).update(yuk).digest('base64url')}`;
};

beforeAll(async () => {
  yuklemeDizini = fs.mkdtempSync(path.join(os.tmpdir(), 'firma-kimligi-'));
  process.env.PORT = '0';
  process.env.NODE_ENV = 'test';
  process.env.DATABASE_URL = 'postgres://sinama/yok';
  process.env.SESSION_TOKEN_SECRET = 'sinama-sirri';
  process.env.UPLOAD_DIR = yuklemeDizini;
  for (const ad of Object.keys(process.env)) {
    if (/^(STRIPE|RESEND|LUCA|SHOPIFY|SMTP|GEMINI|ANTHROPIC|MIKRO|IYZICO|TRENDYOL|HEPSIBURADA|DHL|UPS|FEDEX|YURTICI|MNG|ARAS|WHATSAPP|FIREBASE|GOOGLE_APPLICATION|OPS_|SERVER_TENANT_|SUPER_ADMIN|MFA_)/.test(ad)) delete process.env[ad];
  }
  // Ortam temizliğinden SONRA.
  process.env.SERVER_TENANT_COMPANY_ID = 'FIRMA-A';
  process.env.SUPER_ADMIN_EMAILS = eposta('fk-sup');
  process.env.MFA_COOKIE_SECRET = MFA_SIRRI;
  process.env.OPS_SUMMARY_TOKEN = 'uydurma-jeton';
  globalThis.fetch = (async () => new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } })) as typeof fetch;
  const casus = vi.spyOn(http, 'createServer');
  await import('../../server.ts');
  await bekle(() => casus.mock.results.some(r => r.type === 'return'), 150_000, 'sunucu dinleyicisi kuruldu');
  const cagri = casus.mock.calls.findIndex(a => typeof a[0] === 'function');
  sunucu = casus.mock.results[cagri].value as http.Server;
  casus.mockRestore();
  await bekle(() => sunucu?.listening === true, 30_000, 'sunucu dinliyor');
  kapiNo = (sunucu.address() as AddressInfo).port;
  await bekle(async () => {
    const r = await pg().query("SELECT to_regclass('docs') AS d, to_regclass('mfa_secrets') AS m");
    return !!r.rows[0].d && !!r.rows[0].m;
  }, 60_000, 'tablolar hazır');
  const kisi = (uid: string, role: string | null, companyId: string) =>
    belgeKoy('users', uid, { email: eposta(uid), ...(role ? { role } : {}), companyId });
  await kisi('fk-adm-a', 'Admin', 'FIRMA-A');
  await kisi('fk-mud-a', 'Manager', 'FIRMA-A');
  await kisi('fk-adm-b', 'Admin', 'FIRMA-B');
  await kisi('fk-satis', 'Sales', 'FIRMA-A');
  await kisi('fk-bayi', 'Dealer', 'FIRMA-A');
  await kisi('fk-rolsuz', null, 'FIRMA-A');
  await kisi('fk-mfa', 'Admin', 'FIRMA-A');
  await kisi('fk-sup', 'Sales', 'FIRMA-A');
  await pg().query('INSERT INTO mfa_secrets (uid, secret, enabled) VALUES ($1, $2, true)', ['fk-mfa', 'uydurma']);
});
afterAll(async () => {
  globalThis.fetch = gercekFetch;
  await new Promise<void>(c => (sunucu ? sunucu.close(() => c()) : c()));
  fs.rmSync(yuklemeDizini, { recursive: true, force: true });
});

const YOL = '/api/firma-kimligi';
const DOKUZ = ['companyName', 'taxNo', 'taxOffice', 'address', 'email', 'phone', 'iban', 'website', 'signature'];
const HEPSI_BOS = Object.fromEntries(DOKUZ.map(a => [a, null]));
const DOLU = {
  companyName: 'Örnek Yapı A.Ş.', taxNo: '0000000000', taxOffice: 'Örnek', address: 'Örnek Mahallesi No: 1',
  email: 'bilgi@example.test', phone: '0000 000 00 00', iban: 'TR00 0000', website: 'example.test', signature: 'Örnek İmza',
};
const GENEL = { companyName: 'Genel Örnek Ltd.', iban: 'TR00 1111' };
const sor = (uid: string, ek: Record<string, string> = {}) => istek('GET', YOL, { ...kimlik(uid), ...ek });
const ayarlariKur = async (belgeler: Record<string, Record<string, unknown>>): Promise<void> => {
  await pg().query("DELETE FROM docs WHERE coll = 'settings'");
  for (const [id, veri] of Object.entries(belgeler)) await belgeKoy('settings', id, veri);
};
beforeEach(async () => {
  delete (globalThis as Record<string, unknown>).__fkPatlat;
  process.env.SERVER_TENANT_COMPANY_ID = 'FIRMA-A';
  await ayarlariKur({
    'FIRMA-A__app': { companySettings: { ...DOLU, apiKey: 'gizli-anahtar', accessToken: 'gizli-belirtec' }, erpSifresi: 'gizli-sifre' },
  });
});

describe('GET /api/firma-kimligi — kapı', () => {
  it('kimliksiz 401', async () => {
    expect((await istek('GET', YOL, {})).s).toBe(401);
  });

  it.each(['fk-adm-a', 'fk-mud-a'])('%s: 200, TAM dokuz anahtar, no-store, sır alanı yok', async uid => {
    const r = await sor(uid);
    expect(r.s, r.metin).toBe(200);
    expect(r.j).toEqual({ success: true, kimlik: DOLU });
    expect(Object.keys(r.j.kimlik as object)).toEqual(DOKUZ);
    expect(r.metin).not.toMatch(/apiKey|accessToken|erpSifresi|gizli/);
    expect(r.onbellek).toBe('no-store');
  });

  it('Satış rolü 403; bayi 403 DIS_ROL; rolsüz hesap 403 ROL_YOK', async () => {
    const satis = await sor('fk-satis');
    expect(satis.s, satis.metin).toBe(403);
    expect(satis.j.kimlik).toBeUndefined();
    const bayi = await sor('fk-bayi');
    expect([bayi.s, bayi.j.code]).toEqual([403, 'DIS_ROL']);
    const rolsuz = await sor('fk-rolsuz');
    expect([rolsuz.s, rolsuz.j.code]).toEqual([403, 'ROL_YOK']);
  });

  it('iki adımlı doğrulaması açık hesap: doğrulanmamış oturum 403 mfaRequired; doğrulanmış 200', async () => {
    const r = await sor('fk-mfa');
    expect([r.s, r.j.mfaRequired]).toEqual([403, true]);
    const d = await sor('fk-mfa', { Cookie: mfaCerezi('fk-mfa') });
    expect(d.s, d.metin).toBe(200);
  });

  it('doğrulanmış süper yönetici rolüne bakılmadan 200', async () => {
    const r = await sor('fk-sup');
    expect(r.s, r.metin).toBe(200);
    expect(r.j.kimlik).toEqual(DOLU);
  });

  it('okuma fırlatınca 500 ve sabit ileti', async () => {
    const gunluk = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    (globalThis as Record<string, unknown>).__fkPatlat = 'FIRMA-A__app';
    const r = await sor('fk-adm-a');
    gunluk.mockRestore();
    expect(r.s, r.metin).toBe(500);
    expect(r.j).toEqual({ success: false, error: 'Firma bilgileri okunamadı.' });
    expect(r.metin).not.toContain('ham-ileti');
  });
});

describe('GET /api/firma-kimligi — kiracı', () => {
  it('(a) kiracı belgesi dolu → o değerler (genel kopya olsa bile)', async () => {
    await belgeKoy('settings', 'app', { companySettings: GENEL });
    expect((await sor('fk-adm-a')).j.kimlik).toEqual(DOLU);
  });

  it('(b) başka kiracının belgesi yok, genel kopya dolu → dokuzu null', async () => {
    await ayarlariKur({ app: { companySettings: GENEL } });
    const r = await sor('fk-adm-b');
    expect(r.s, r.metin).toBe(200);
    expect(r.j.kimlik).toEqual(HEPSI_BOS);
  });

  it('(c) sunucunun kendi kiracısının belgesi yok → genel kopyadaki değerler', async () => {
    await ayarlariKur({ app: { companySettings: GENEL } });
    expect((await sor('fk-adm-a')).j.kimlik).toEqual({ ...HEPSI_BOS, ...GENEL });
  });

  it('(d) kiracı belgesi var ama alan boş → alan bazında genel kopyaya düşülmez', async () => {
    await ayarlariKur({ 'FIRMA-A__app': { companySettings: { companyName: 'Örnek Yapı A.Ş.', iban: '' } }, app: { companySettings: GENEL } });
    expect((await sor('fk-adm-a')).j.kimlik).toEqual({ ...HEPSI_BOS, companyName: 'Örnek Yapı A.Ş.' });
  });

  it('(e) companyProfile dolu, app boş → dokuzu null', async () => {
    await ayarlariKur({ 'FIRMA-A__companyProfile': { ...DOLU } });
    expect((await sor('fk-adm-a')).j.kimlik).toEqual(HEPSI_BOS);
  });

  it('(f) sunucu kiracısı çözülemiyor (ortam yok, iki kiracı) → genel kopyaya düşülmez', async () => {
    delete process.env.SERVER_TENANT_COMPANY_ID;
    await ayarlariKur({ app: { companySettings: GENEL } });
    expect((await sor('fk-adm-a')).j.kimlik).toEqual(HEPSI_BOS);
  });
});

describe('GET /api/ops/envanter — firmaKimligi gerçek bağlamla', () => {
  it('kiracı belgesi doluluk olarak görünür; değer dönmez', async () => {
    const r = await istek('GET', '/api/ops/envanter', { 'X-Ops-Token': 'uydurma-jeton' });
    expect(r.s, r.metin).toBe(200);
    expect(r.j.firmaKimligi).toMatchObject({ kiraciCozuldu: true, kiraci: { belgeVar: true, alanlar: { companyName: true, iban: true } } });
    expect(r.metin).not.toContain('Örnek Yapı');
  });
});
