// @vitest-environment node
/**
 * epostaGonderimi.zincir.test.ts — giden postanın GERÇEK `server.ts` bağlantısı (26.12.2026, Resend kaldırıldı): `sendEmail`
 * kendi posta sunucumuza devreder mi (gönderen çağırandan alınmaz, yanıt adresi taşınır) ve toplu kampanya kaydı gerçek belge
 * deposunda kiracı denetiminden geçer mi. Uçların bütün sözleşmesi: `routes/postaUclari.test.ts`.
 *
 * SAHTE OLANLAR (yalnız süreç dışına çıkanlar): posta taşıyıcısı (`nodemailer`; hiçbir sunucuya bağlantı açılmaz), Firebase
 * belirteç doğrulayıcısı (belirteç = "<uid>|<e-posta>"), `pg` havuzu (süreç içi PGlite), pg-boss, node-cron, vite, `dotenv`
 * (hiçbir ortam dosyası yüklenmez) ve dışarı giden `fetch`.
 */
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';

vi.mock('dotenv', () => ({ default: { config: () => ({ parsed: {} }) }, config: () => ({ parsed: {} }) }));
vi.mock('nodemailer', () => {
  const giden: Array<Record<string, unknown>> = [];
  (globalThis as Record<string, unknown>).__postaZinciriGiden = giden;
  return { createTransport: () => ({ sendMail: async (ileti: Record<string, unknown>) => { giden.push(ileti); }, verify: async () => true, close: () => undefined }) };
});
vi.mock('firebase-admin/auth', () => ({
  getAuth: () => ({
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
  (globalThis as Record<string, unknown>).__postaZinciriPg = db;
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

interface Pg { query: (sql: string, p?: unknown[]) => Promise<{ rows: Array<Record<string, unknown>> }> }
const G = globalThis as Record<string, unknown>;
const pg = (): Pg => G.__postaZinciriPg as Pg;
const giden = (): Array<Record<string, unknown>> => G.__postaZinciriGiden as Array<Record<string, unknown>>;

const KIRACI = 'CETPA';
const PERSONEL = { Authorization: 'Bearer personel|personel@ornek.test' };
let sunucu: http.Server | undefined;
let kapiNo = 0;
let yuklemeDizini = '';
const gercekFetch = globalThis.fetch;
const acilisUyarilari: string[] = [];

async function oku(yol: string): Promise<Record<string, unknown>> {
  const r = await gercekFetch(`http://127.0.0.1:${kapiNo}${yol}`, { headers: PERSONEL });
  expect(r.status, yol).toBe(200);
  return (await r.json()) as Record<string, unknown>;
}
/** Ortamı geçici değiştirir; uçlar yapılandırmayı her istekte yeniden okur. */
async function ortamla<T>(degisen: Record<string, string | undefined>, is: () => Promise<T>): Promise<T> {
  const onceki = Object.keys(degisen).map(ad => [ad, process.env[ad]] as const);
  const yaz = (ad: string, deger: string | undefined): void => { if (deger === undefined) delete process.env[ad]; else process.env[ad] = deger; };
  for (const [ad, deger] of Object.entries(degisen)) yaz(ad, deger);
  try { return await is(); } finally { for (const [ad, deger] of onceki) yaz(ad, deger); }
}
const postaSatirlari = (j: Record<string, unknown>): Array<Record<string, unknown>> =>
  (j.integrations as Array<Record<string, unknown>>).filter(i => i.id === 'smtp' || i.id === 'resend');

async function istek(yol: string, govde: unknown): Promise<{ s: number; j: Record<string, unknown> }> {
  const r = await gercekFetch(`http://127.0.0.1:${kapiNo}${yol}`, { method: 'POST', headers: { ...PERSONEL, 'Content-Type': 'application/json' }, body: JSON.stringify(govde) });
  return { s: r.status, j: (await r.json()) as Record<string, unknown> };
}
const bekle = async (kosul: () => boolean | Promise<boolean>, ms: number, ne: string): Promise<void> => {
  const son = Date.now() + ms;
  while (Date.now() < son) { if (await kosul()) return; await new Promise(r => setTimeout(r, 50)); }
  throw new Error(`beklenen olmadı (${ms} ms): ${ne}`);
};
const belgeKoy = (coll: string, id: string, data: Record<string, unknown>): Promise<unknown> =>
  pg().query('INSERT INTO docs (coll, id, data) VALUES ($1, $2, $3::jsonb) ON CONFLICT (coll, id) DO UPDATE SET data = EXCLUDED.data', [coll, id, JSON.stringify(data)]);
const belgeOku = async (coll: string, id: string): Promise<Record<string, unknown> | undefined> =>
  (await pg().query('SELECT data FROM docs WHERE coll = $1 AND id = $2', [coll, id])).rows[0]?.data as Record<string, unknown> | undefined;

beforeAll(async () => {
  yuklemeDizini = fs.mkdtempSync(path.join(os.tmpdir(), 'eposta-zinciri-'));
  process.env.PORT = '0';
  process.env.NODE_ENV = 'test';
  process.env.DATABASE_URL = 'postgres://sinama/yok';
  process.env.SESSION_TOKEN_SECRET = 'sinama-sirri';
  process.env.UPLOAD_DIR = yuklemeDizini;
  for (const ad of Object.keys(process.env)) {
    if (/^(STRIPE|LUCA|SHOPIFY|SMTP|MAGAZA_|GEMINI|ANTHROPIC|MIKRO|IYZICO|TRENDYOL|HEPSIBURADA|DHL|UPS|FEDEX|YURTICI|MNG|ARAS|WHATSAPP|FIREBASE|GOOGLE_APPLICATION|OPS_|SERVER_TENANT_)/.test(ad)) delete process.env[ad];
  }
  // Kimlikli kip, uydurma değerler: taşıyıcı sahte olduğundan hiçbir yere bağlanılmaz.
  process.env.SMTP_HOST = 'posta.ornek.test';
  process.env.SMTP_USER = 'gonderen@ornek.test';
  process.env.SMTP_PASS = 'sinama-parolasi';
  process.env.OPS_SUMMARY_TOKEN = 'sinama-ops-jetonu';
  process.env.OPS_ALERT_EMAIL = 'uyari@ornek.test';
  globalThis.fetch = (async () => new Response('{}', { status: 200 })) as typeof fetch;
  const uyari = vi.spyOn(console, 'warn').mockImplementation((...a: unknown[]) => { acilisUyarilari.push(a.map(String).join(' ')); });

  const dinleyiciCasusu = vi.spyOn(http, 'createServer');
  await import('../../server.ts');
  await bekle(() => dinleyiciCasusu.mock.results.some(r => r.type === 'return'), 150_000, 'sunucu dinleyicisi kuruldu');
  const cagri = dinleyiciCasusu.mock.calls.findIndex(a => typeof a[0] === 'function');
  sunucu = dinleyiciCasusu.mock.results[cagri].value as http.Server;
  dinleyiciCasusu.mockRestore();
  uyari.mockRestore();
  await bekle(() => sunucu?.listening === true, 30_000, 'sunucu dinliyor');
  kapiNo = (sunucu.address() as AddressInfo).port;
  await bekle(async () => !!(await pg().query("SELECT to_regclass('docs') AS d, to_regclass('mfa_secrets') AS m")).rows[0]?.m, 60_000, 'tablolar hazır');
  await belgeKoy('users', 'personel', { email: 'personel@ornek.test', role: 'Sales', companyId: KIRACI });
}, 240_000);

afterAll(async () => {
  globalThis.fetch = gercekFetch;
  const s = sunucu;
  if (s) { s.closeAllConnections(); await new Promise<void>(r => s.close(() => r())); }
  if (yuklemeDizini) fs.rmSync(yuklemeDizini, { recursive: true, force: true });
});

describe('server.ts `sendEmail` → `smtpIletiGonder`', () => {
  it('`POST /api/email/send`: gönderen ortamdan (gövdedeki `from` yok sayılır), yanıt adresi taşınır', async () => {
    const once = giden().length;
    const r = await istek('/api/email/send', { to: 'alici@ornek.test', subject: 'Konu', html: '<p>x</p>', from: 'sahte@ornek.test', replyTo: 'yanit@ornek.test' });
    expect([r.s, r.j]).toEqual([200, { success: true }]);
    expect(giden().slice(once)).toEqual([{
      from: 'gonderen@ornek.test', to: { name: '', address: 'alici@ornek.test' }, replyTo: { name: '', address: 'yanit@ornek.test' },
      subject: 'Konu', html: '<p>x</p>',
    }]);
  });

  it('toplu kampanya: kendi kiracısının kaydı `sent` olur, ikinci istek 409; yabancı kiracının kaydı 404', async () => {
    await belgeKoy('campaigns', 'kendi', { companyId: KIRACI, status: 'sending' });
    await belgeKoy('campaigns', 'yabanci', { companyId: 'BASKA-FIRMA', status: 'sending' });
    const govde = { subject: 'K', body: 'Merhaba {{name}}', recipients: [{ name: 'Ad', email: 'a@ornek.test' }] };
    const once = giden().length;
    expect((await istek('/api/email/bulk-campaign', { ...govde, campaignId: 'yabanci' })).s).toBe(404);
    expect(giden()).toHaveLength(once);
    const r = await istek('/api/email/bulk-campaign', { ...govde, campaignId: 'kendi' });
    expect([r.s, r.j]).toEqual([200, { sent: 1, failed: 0, nedenler: {} }]);
    expect(await belgeOku('campaigns', 'kendi')).toMatchObject({ status: 'sent', sent: 1, failed: 0, companyId: KIRACI });
    expect((await istek('/api/email/bulk-campaign', { ...govde, campaignId: 'kendi' })).s).toBe(409);
    expect(giden()).toHaveLength(once + 1);
    expect(await belgeOku('campaigns', 'yabanci')).toEqual({ companyId: 'BASKA-FIRMA', status: 'sending' });
  });
});

describe('sağlık yüzeyleri (K5)', () => {
  it.each([
    ['kimlikli, tam', {}, true, 'kimlikli', []],
    ['parola yok', { SMTP_PASS: undefined }, false, 'kimlikli', ['SMTP_PASS']],
    ['kapalı', { MAGAZA_BILDIRIM: 'kapali' }, false, 'kapali', ['MAGAZA_BILDIRIM=kapali']],
  ] as const)('%s: `/api/health`, entegrasyon satırı ve `/api/email/status`; değer / adres dönmez', async (_ad, ortam, tamam, kip, gerekli) => {
    await ortamla(ortam, async () => {
      const saglik = await oku('/api/health');
      expect(saglik).toMatchObject({ posta: tamam, postaKipi: kip });
      expect(Object.keys(saglik).filter(k => /resend/i.test(k))).toEqual([]);
      expect(postaSatirlari(await oku('/api/integrations/health'))).toEqual([{
        id: 'smtp', name: 'E-posta (kendi sunucumuz)', configured: tamam, requiredKeys: [...gerekli],
        affects: 'Uyarı, rapor ve davet postaları. Yerel kipte yalnız şirket alan adındaki kutulara teslim edilir.',
      }]);
      const durum = await oku('/api/email/status');
      expect(durum).toEqual({ configured: tamam, kip, disAliciMumkun: kip === 'kimlikli' });
      expect(JSON.stringify([saglik, durum])).not.toMatch(/@|sinama-parolasi|posta\.ornek/);
    });
  });

  it('açılış uyarısı Resend satırı yazmaz', () => {
    expect(acilisUyarilari.join('\n')).toContain('GEMINI_API_KEY');   // uyarı bloğu gerçekten yakalandı
    expect(acilisUyarilari.join('\n')).not.toMatch(/resend/i);
  });

  it('`POST /api/ops/disk-test`: kendi sunucumuzdan gider; yanıtta adres YOK, alan adı ve kaynak var', async () => {
    const once = giden().length;
    const r = await gercekFetch(`http://127.0.0.1:${kapiNo}/api/ops/disk-test`, { method: 'POST', headers: { 'X-Ops-Token': 'sinama-ops-jetonu' } });
    const metin = await r.text();
    expect(JSON.parse(metin)).toMatchObject({ success: true, postaDenendi: true, aliciAlani: 'ornek.test', kaynak: 'ortam' });
    expect(metin).not.toContain('@');
    expect(giden().slice(once).map(i => i.to)).toEqual([{ name: '', address: 'uyari@ornek.test' }]);
  });
});
