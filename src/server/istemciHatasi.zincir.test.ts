// @vitest-environment node
/**
 * istemciHatasi.zincir.test.ts — tarayıcı hata bildirimi (YY-1.1, K1 · K2 · K5 · K6), GERÇEK `server.ts` + GERÇEK express zinciriyle.
 *
 * NEDEN GERÇEK ZİNCİR: bu işin asıl riski «yazıldı ama bağlanmadı» sınıfıdır — uç kayıtlı olmayabilir, ayrıştırıcı genel
 * ayrıştırıcıdan SONRA kalabilir (413 yerine 500 döner), sınırlayıcı kimlik kapısından sonra kalabilir (sel genel kovayı tüketir),
 * kimlik yüzeyi listesine eklenmemiş olabilir (dış rol 403 alır), eski `/api/db/clientErrors` yazımı açık kalabilir. Saf kurallar
 * `istemciHatasiBelgesi.test.ts` / `istemciHatasiTavan.test.ts`'te; burada her biri gerçek HTTP ile ölçülür. Düzenek
 * `kucukKapanislar.zincir.test.ts` ile AYNI kalıptır (sahte olanlar: Firebase belirteç doğrulayıcısı, `pg` havuzu = süreç içi PGlite,
 * pg-boss, node-cron, vite, dotenv ve dışarı giden fetch). Canlıya, Firebase'e, Mikro'ya istek YOK.
 */
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { generateSync as totpKodu } from 'otplib';
import { EXTERNAL_ROLES, STAFF_ROLES, type AppRole } from '../lib/rbac';
import { istemciHatasiAyarlari } from './istemciHatasiTavan';

// ── Sahteler (yalnız süreç dışına çıkanlar) ────────────────────────────────────────────────────────────────────────────────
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
  (globalThis as Record<string, unknown>).__istemciHatasiPg = db;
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

// ── Düzenek ────────────────────────────────────────────────────────────────────────────────────────────────────────────────
interface Pg { query: (sql: string, p?: unknown[]) => Promise<{ rows: Array<Record<string, unknown>> }> }
const pg = (): Pg => (globalThis as Record<string, unknown>).__istemciHatasiPg as Pg;

interface Katman { name?: string; method?: string; handle: (...a: unknown[]) => unknown; route?: { path: unknown; methods: Record<string, boolean>; stack: Katman[] } }
interface Uygulama { router: { stack: Katman[] } }

let sunucu: http.Server | undefined;
let uygulama: Uygulama | undefined;
let kapiNo = 0;
let yuklemeDizini = '';
const gercekFetch = globalThis.fetch;

const KIRACI = 'CETPA';
const BASKA_KIRACI = 'BASKA-FIRMA';
const eposta = (uid: string): string => `${uid.toLowerCase()}@example.test`;
const belirtec = (uid: string, ep = eposta(uid)): Record<string, string> => ({ Authorization: `Bearer ${uid}|${ep}|1` });

interface Yanit { s: number; j: Record<string, unknown>; metin: string; basliklar: http.IncomingHttpHeaders }
let ipSayaci = 0;
/** Her istek ayrı «istemci IP'si» taşır: IP anahtarlı sel koruması (dakikada 6000) ve kimliksiz kovalar sınamayı kesmesin. */
const sonrakiIp = (): string => { ipSayaci++; return `10.${(ipSayaci >> 16) & 255}.${(ipSayaci >> 8) & 255}.${ipSayaci & 255}`; };

/** Ham gövdeli istek: gövde metni ve içerik türü aynen gönderilir (bozuk JSON, JSON olmayan tür, bayt hassas boyut sınamaları). */
function hamIstek(yontem: string, yol: string, basliklar: Record<string, string> = {}, govde?: string | Buffer, icerikTuru = 'application/json', ip = sonrakiIp()): Promise<Yanit> {
  return new Promise((coz, reddet) => {
    const veri = govde === undefined ? undefined : Buffer.isBuffer(govde) ? govde : Buffer.from(govde, 'utf8');
    const q = http.request({
      host: '127.0.0.1', port: kapiNo, method: yontem, path: yol, agent: false,
      headers: {
        'X-Forwarded-For': ip, ...basliklar,
        ...(veri !== undefined ? { 'Content-Type': icerikTuru, 'Content-Length': String(veri.length) } : {}),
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
const istek = (yontem: string, yol: string, basliklar: Record<string, string> = {}, govde?: unknown): Promise<Yanit> =>
  hamIstek(yontem, yol, basliklar, govde === undefined ? undefined : JSON.stringify(govde));
const bildir = (b: Record<string, string>, govde: unknown): Promise<Yanit> => istek('POST', '/api/istemci-hatasi', b, govde);

const bekle = async (kosul: () => boolean | Promise<boolean>, ms: number, ne: string): Promise<void> => {
  const son = Date.now() + ms;
  while (Date.now() < son) { if (await kosul()) return; await new Promise(r => setTimeout(r, 50)); }
  throw new Error(`beklenen olmadı (${ms} ms): ${ne}`);
};

const belgeKoy = (coll: string, id: string, data: Record<string, unknown>, guncelleme?: string): Promise<unknown> =>
  guncelleme
    ? pg().query('INSERT INTO docs (coll, id, data, updated_at) VALUES ($1, $2, $3::jsonb, $4::timestamptz) ON CONFLICT (coll, id) DO UPDATE SET data = EXCLUDED.data, updated_at = EXCLUDED.updated_at', [coll, id, JSON.stringify(data), guncelleme])
    : pg().query('INSERT INTO docs (coll, id, data) VALUES ($1, $2, $3::jsonb) ON CONFLICT (coll, id) DO UPDATE SET data = EXCLUDED.data', [coll, id, JSON.stringify(data)]);
/** Bir kiracının `clientErrors` kayıtları (en yeniden eskiye). */
const kayitlar = async (kiraci: string): Promise<Array<Record<string, unknown>>> =>
  (await pg().query("SELECT data FROM docs WHERE coll = 'clientErrors' AND data->>'companyId' = $1 ORDER BY updated_at DESC, id", [kiraci])).rows.map(r => r.data as Record<string, unknown>);
const toplamKayit = async (): Promise<number> => Number((await pg().query("SELECT count(*)::int AS n FROM docs WHERE coll = 'clientErrors'")).rows[0]?.n);

const icUid = (rol: AppRole): string => `ic-${rol}`;
const ic = (rol: AppRole): Record<string, string> => belirtec(icUid(rol));
/** Belirli bir kiracının kullanıcısı (uid ile). */
async function kullanici(uid: string, veri: Record<string, unknown>): Promise<Record<string, string>> {
  await belgeKoy('users', uid, { email: eposta(uid), ...veri });
  return belirtec(uid);
}

// ── İki adımlı doğrulama yardımcıları ──────────────────────────────────────────────────────────────────────────────────────
const SABIT_SIR = 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP';
const mfaKaydiKoy = (uid: string): Promise<unknown> =>
  pg().query('INSERT INTO mfa_secrets (uid, secret, enabled) VALUES ($1, $2, true) ON CONFLICT (uid) DO UPDATE SET secret = $2, enabled = true', [uid, SABIT_SIR]);
async function mfaIleGir(b: Record<string, string>): Promise<string> {
  const r = await istek('POST', '/api/mfa/verify', b, { code: totpKodu({ secret: SABIT_SIR }) });
  expect([r.s, r.j.ok], r.metin).toEqual([200, true]);
  return String((r.basliklar['set-cookie'] ?? [])[0] ?? '').split(';')[0];
}

// ── Rota dökümü ───────────────────────────────────────────────────────────────────────────────────────────────────────────
interface Uc { yontem: string; desen: string; adlar: string[] }
function rotaDokumu(): Uc[] {
  if (!uygulama) throw new Error('uygulama yakalanmadı');
  const uclar: Uc[] = [];
  const gez = (yigin: Katman[]): void => {
    for (const k of yigin) {
      const alt = (k.handle as unknown as { stack?: Katman[] }).stack;
      if (!k.route) { if (Array.isArray(alt)) gez(alt); continue; }
      const yollar = Array.isArray(k.route.path) ? k.route.path : [k.route.path];
      for (const y of yollar) for (const [m, acik] of Object.entries(k.route.methods)) {
        if (!acik || typeof y !== 'string') continue;
        uclar.push({ yontem: m.toUpperCase(), desen: y, adlar: k.route.stack.filter(s => !s.method || s.method === m).map(s => s.name || '(adsız)') });
      }
    }
  };
  gez(uygulama.router.stack);
  return uclar;
}

beforeAll(async () => {
  yuklemeDizini = fs.mkdtempSync(path.join(os.tmpdir(), 'istemci-hatasi-'));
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
  uygulama = dinleyiciCasusu.mock.calls[cagri][0] as unknown as Uygulama;
  sunucu = dinleyiciCasusu.mock.results[cagri].value as http.Server;
  dinleyiciCasusu.mockRestore();
  await bekle(() => sunucu?.listening === true, 30_000, 'sunucu dinliyor');
  kapiNo = (sunucu.address() as AddressInfo).port;
  await bekle(async () => {
    const r = await pg().query("SELECT to_regclass('docs') AS d, to_regclass('mfa_secrets') AS m");
    return !!(r.rows[0].d && r.rows[0].m);
  }, 60_000, 'tablolar hazır');

  for (const rol of STAFF_ROLES) await belgeKoy('users', icUid(rol), { email: eposta(icUid(rol)), role: rol, companyId: KIRACI });
}, 240_000);

afterAll(async () => {
  globalThis.fetch = gercekFetch;
  const s = sunucu;
  if (s) { s.closeAllConnections(); await new Promise<void>(r => s.close(() => r())); }
  if (yuklemeDizini) fs.rmSync(yuklemeDizini, { recursive: true, force: true });
}, 30_000);

const GECERLI = { tur: 'react-sinir', ileti: 'x.localeCompare is not a function', yigin: 'at x (https://app.cetpa.com.tr/assets/MuhasebePage-DXcj3p0a.js:1701:32)', bilesenYigini: 'in MuhasebePage', sekme: 'muhasebe', altSekme: 'mizan', surum: '0123456789abcdef', yol: '/muhasebe', tarayici: 'Mozilla/5.0 test' };

// ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
describe('K1 — kimlik kapısı: kim bildirebilir', () => {
  it('uç gerçek zincirde TAM BİR kez kayıtlı ve `requireAuth`\'lı; yöntem yalnız POST', () => {
    const u = rotaDokumu().filter(x => x.desen === '/api/istemci-hatasi');
    expect(u.map(x => x.yontem)).toEqual(['POST']);
    expect(u[0].adlar).toContain('requireAuth');
  });

  it('kimliksiz → 401 (geçerli gövdeyle de); hiçbir şey yazılmaz', async () => {
    const once = await toplamKayit();
    const r = await istek('POST', '/api/istemci-hatasi', {}, GECERLI);
    expect(r.s, r.metin).toBe(401);
    expect(await toplamKayit()).toBe(once);
  });

  it('rolsüz hesap (`users` belgesi var, rol yok) → 403 `ROL_YOK`; belgesiz hesap da; kayıt yazılmaz', async () => {
    const once = await toplamKayit();
    const rolsuz = await kullanici('rolsuz-1', { companyId: KIRACI });
    for (const b of [rolsuz, belirtec('belgesiz-1')]) {
      const r = await bildir(b, GECERLI);
      expect([r.s, r.j.code], r.metin).toEqual([403, 'ROL_YOK']);
    }
    expect(await toplamKayit()).toBe(once);
  });

  it('her iç rol 200 alır ve kayıt ÇAĞIRANIN kiracısına, kimliğine, rolüne damgalanır; e-posta yazılmaz', async () => {
    for (const rol of STAFF_ROLES) {
      const r = await bildir(ic(rol), { ...GECERLI, ileti: `ileti ${rol}` });
      expect([rol, r.s, r.j.kaydedildi], r.metin).toEqual([rol, 200, true]);
    }
    const hepsi = (await kayitlar(KIRACI)).filter(k => String(k.ileti).startsWith('ileti '));
    expect(hepsi).toHaveLength(STAFF_ROLES.length);
    for (const k of hepsi) {
      const rol = String(k.ileti).slice(6);
      expect(k).toMatchObject({ companyId: KIRACI, userId: icUid(rol as AppRole), rol, tur: 'react-sinir', sekme: 'muhasebe', altSekme: 'mizan', surum: '0123456789abcdef', yol: '/muhasebe' });
      expect(JSON.stringify(k)).not.toContain('@example.test');
      expect(k).not.toHaveProperty('userEmail');
    }
  });

  it('dış rol (Bayi, B2B) de bildirebilir: 200, kayıt kendi kiracısına damgalı', async () => {
    for (const rol of EXTERNAL_ROLES) {
      const uid = `dis-${rol}`;
      const b = await kullanici(uid, { role: rol, companyId: KIRACI });
      const r = await bildir(b, { ...GECERLI, ileti: `dis ${rol}` });
      expect([rol, r.s, r.j.kaydedildi], r.metin).toEqual([rol, 200, true]);
      expect((await kayitlar(KIRACI)).find(k => k.ileti === `dis ${rol}`)).toMatchObject({ userId: uid, rol, companyId: KIRACI });
    }
  });

  it('gönderilen companyId / userId / rol / e-posta / zaman damgası yok sayılır; beyaz liste dışı alan yazılmaz', async () => {
    const r = await bildir(ic('Sales'), {
      ...GECERLI, ileti: 'sahte-kimlik', companyId: BASKA_KIRACI, userId: 'baskasi', rol: 'Admin', userEmail: 'kurban@example.test', email: 'kurban@example.test',
      timestamp: '2001-01-01', extra: { x: 1 }, kind: 'error', message: 'm',
    });
    expect(r.s, r.metin).toBe(200);
    const k = (await kayitlar(KIRACI)).find(x => x.ileti === 'sahte-kimlik');
    expect(k).toMatchObject({ companyId: KIRACI, userId: icUid('Sales'), rol: 'Sales' });
    expect(JSON.stringify(k)).not.toMatch(/kurban|baskasi|BASKA|2001|"extra"|"kind"|"message"|"email"/);
    expect((await kayitlar(BASKA_KIRACI)).find(x => x.ileti === 'sahte-kimlik')).toBeUndefined();
  });

  it('D1-b: `users.companyId` alanı OLMAYAN hesap (kiracının sahibi) da bildirir: 200, kayıt kendi kimliğiyle damgalanır; GET aynı hesabı AYNI kiracıda görür, başkası görmez', async () => {
    const sahip = await kullanici('sahip-1', { role: 'Admin' });                   // companyId alanı YOK → çözücü uid'ye düşer
    const once = await toplamKayit();
    const r = await bildir(sahip, { ...GECERLI, ileti: 'sahip-bildirimi' });
    expect([r.s, r.j], r.metin).toEqual([200, { kaydedildi: true }]);
    expect(await toplamKayit()).toBe(once + 1);
    expect((await kayitlar('sahip-1')).find(k => k.ileti === 'sahip-bildirimi')).toMatchObject({ companyId: 'sahip-1', userId: 'sahip-1', rol: 'Admin' });
    const gor = await istek('GET', '/api/istemci-hatalari', sahip);
    expect(gor.s, gor.metin).toBe(200);
    expect((gor.j.kayitlar as Array<{ ileti: string }>).map(k => k.ileti)).toEqual(['sahip-bildirimi']);
    // başka kiracının yöneticisi ve CETPA kiracısının yöneticisi bu kaydı görmez
    for (const uid of [icUid('Admin'), 'gor-b-admin-2']) {
      if (uid !== icUid('Admin')) await kullanici(uid, { role: 'Admin', companyId: 'BASKA-SAHIP' });
      const g = await istek('GET', '/api/istemci-hatalari', belirtec(uid));
      expect([uid, g.s]).toEqual([uid, 200]);
      expect(g.metin, uid).not.toContain('sahip-bildirimi');
    }
  });

  it('sunucu yazarı SSE yayını YAPMAZ (`broadcastDocChange` çağrılmaz)', async () => {
    const { dbEvents } = await import('./pgShim');
    const olaylar: Array<{ coll?: string }> = [];
    const dinle = (ev: { coll?: string }) => olaylar.push(ev);
    dbEvents.on('change', dinle);
    try {
      expect((await bildir(ic('Sales'), { ...GECERLI, ileti: 'yayin-yok' })).s).toBe(200);
    } finally { dbEvents.off('change', dinle); }
    expect(olaylar.filter(o => o.coll === 'clientErrors')).toEqual([]);
  });
});

// ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
describe('K2 — ara katman sırası ve gövde kuralları', () => {
  it('16 KB + 1 bayt → 413 JSON (genel yakalayıcının 500\'ü DEĞİL); tam 16 KB sınırı aşmayan gövde geçer', async () => {
    const b = ic('Sales');
    const iskelet = JSON.stringify({ ileti: '' });                       // {"ileti":""}
    const doldur = (bayt: number): string => JSON.stringify({ ileti: 'a'.repeat(bayt - Buffer.byteLength(iskelet)) });
    const buyuk = doldur(16 * 1024 + 1);
    expect(Buffer.byteLength(buyuk)).toBe(16 * 1024 + 1);
    const r = await hamIstek('POST', '/api/istemci-hatasi', b, buyuk);
    expect([r.s, typeof r.j.error], r.metin).toEqual([413, 'string']);
    const sinirda = doldur(16 * 1024);
    expect(Buffer.byteLength(sinirda)).toBe(16 * 1024);
    expect((await hamIstek('POST', '/api/istemci-hatasi', b, sinirda)).s).toBe(200);
  });

  it('kimliksiz de olsa 16 KB üstü 413 ve bozuk JSON 400 (ayrıştırıcı kimlikten ÖNCE; verify-deploy sondasının dayanağı)', async () => {
    expect((await hamIstek('POST', '/api/istemci-hatasi', {}, '{bozuk')).s).toBe(400);
    expect((await hamIstek('POST', '/api/istemci-hatasi', {}, JSON.stringify({ ileti: 'a'.repeat(17_000) }))).s).toBe(413);
  });

  it('bozuk JSON → 400 JSON; düz nesne olmayan gövde → 400 (dizi, JSON olmayan içerik türü, gövdesiz); iki alan da boş → 400', async () => {
    const b = ic('Sales');
    const once = await toplamKayit();
    const bozuk = await hamIstek('POST', '/api/istemci-hatasi', b, '{"ileti":');
    expect([bozuk.s, typeof bozuk.j.error], bozuk.metin).toEqual([400, 'string']);
    expect((await hamIstek('POST', '/api/istemci-hatasi', b, '[1,2]')).s).toBe(400);
    expect((await hamIstek('POST', '/api/istemci-hatasi', b, '{"ileti":"x"}', 'text/plain')).s).toBe(400);
    expect((await hamIstek('POST', '/api/istemci-hatasi', b)).s).toBe(400);
    expect((await istek('POST', '/api/istemci-hatasi', b, {})).s).toBe(400);
    expect((await istek('POST', '/api/istemci-hatasi', b, { ileti: '  ', yigin: '' })).s).toBe(400);
    expect((await istek('POST', '/api/istemci-hatasi', b, { ileti: 5, yigin: {}, tur: 'error' })).s).toBe(400);
    expect(await toplamKayit()).toBe(once);
  });

  it('15,5 KB meşru Türkçe kayıt → 200 (çok baytlı harfler ve JSON kaçışları sınırı beklenenden önce doldurmaz)', async () => {
    const turkce = 'ğüşiöçĞÜŞİÖÇ ışık \n\t"tırnak" ';
    const taban = { ...GECERLI, ileti: turkce.repeat(40).slice(0, 1000), yigin: turkce.repeat(120).slice(0, 3000), bilesenYigini: turkce.repeat(80).slice(0, 2000) };
    // Kalan pay beyaz liste dışı bir alanla doldurulur (sunucu atar): gövde ≈ 15,5 KB, alan sınırları dolu.
    const bos = Buffer.byteLength(JSON.stringify({ ...taban, ek: '' }));
    const tam = JSON.stringify({ ...taban, ek: 'ç'.repeat(Math.floor((Math.floor(15.5 * 1024) - bos) / 2)) });
    expect(Buffer.byteLength(tam)).toBeGreaterThan(15.4 * 1024);
    expect(Buffer.byteLength(tam)).toBeLessThan(16 * 1024);
    const r = await hamIstek('POST', '/api/istemci-hatasi', ic('Sales'), tam);
    expect([r.s, r.j.kaydedildi], r.metin).toEqual([200, true]);
  });

  it('bilinmeyen sekme `diger`; geçersiz sürüm boş; bilinmeyen tür `diger`; altSekme deseni; alanlar kırpılır', async () => {
    const r = await bildir(ic('Sales'), {
      ...GECERLI, ileti: 'alan-kurallari', sekme: 'Muhasebe-Etiketi', surum: 'GECERSIZ', tur: 'uydurma', altSekme: 'Büyük Harf',
      yigin: 'y'.repeat(4000), bilesenYigini: 'b'.repeat(3000), kaynak: 'k'.repeat(400), tarayici: 't'.repeat(400), yol: '/' + 'p'.repeat(400),
    });
    expect(r.s, r.metin).toBe(200);
    const k = (await kayitlar(KIRACI)).find(x => x.ileti === 'alan-kurallari');
    expect(k).toMatchObject({ sekme: 'diger', surum: '', tur: 'diger', altSekme: '' });
    expect([String(k?.yigin).length, String(k?.bilesenYigini).length, String(k?.kaynak).length, String(k?.tarayici).length, String(k?.yol).length]).toEqual([3000, 2000, 200, 300, 200]);
  });

  it('kişisel veri SUNUCUDA süzülür (istemci süzmeyi unutsa da): e-posta, jeton, kimlik numarası; sonra kırpılır', async () => {
    const r = await bildir(ic('Sales'), { ...GECERLI, ileti: 'izin yok ali.veli@firma.com 12345678901', yigin: 'at x (https://u:p@h.example/a.js?k=secret:5:6)' });
    expect(r.s, r.metin).toBe(200);
    const k = (await kayitlar(KIRACI)).find(x => String(x.ileti).startsWith('izin yok'));
    expect(k?.ileti).toBe('izin yok «e-posta» «numara»');
    expect(k?.yigin).toBe('at x (https://h.example/a.js:5:6)');
  });

  it('eski genel yol KAPALI: `/api/db/clientErrors` yazımı Yönetici dâhil herkese 403 (POST / PUT / PATCH / DELETE)', async () => {
    const once = await toplamKayit();
    for (const rol of STAFF_ROLES) {
      const r = await istek('POST', '/api/db/clientErrors', ic(rol), { kind: 'error', message: 'eski yoldan', timestamp: 1 });
      expect([rol, r.s], r.metin).toEqual([rol, 403]);
    }
    const [{ id }] = (await pg().query("SELECT id FROM docs WHERE coll = 'clientErrors' LIMIT 1")).rows as Array<{ id: string }>;
    for (const [y, yol, g] of [['PUT', `/api/db/clientErrors/${id}`, { a: 1 }], ['PATCH', `/api/db/clientErrors/${id}`, { a: 1 }], ['DELETE', `/api/db/clientErrors/${id}`, undefined]] as const) {
      expect((await istek(y, yol, ic('Admin'), g)).s, `${y} Admin`).toBe(403);
    }
    expect(await toplamKayit()).toBe(once);
  });
});

// ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
describe('K5 — sel koruması', () => {
  it('kiracı başına günlük tavan: çekirdek ve gürültü AYRI kova; gürültü dolunca çekirdek hâlâ yazılır; aşımda 202 `gunluk-tavan`, kayıt yok', async () => {
    const eski = { ...istemciHatasiAyarlari.gunlukTavan };
    istemciHatasiAyarlari.gunlukTavan.cekirdek = 2;
    istemciHatasiAyarlari.gunlukTavan.gurultu = 1;
    try {
      const b = await kullanici('tavan-a', { role: 'Sales', companyId: 'TAVAN-FIRMA' });
      const gurultu = (ileti: string) => bildir(b, { ...GECERLI, tur: 'sessiz', ileti });
      const cekirdek = (ileti: string) => bildir(b, { ...GECERLI, tur: 'error', ileti });
      expect([(await gurultu('g1')).s, (await gurultu('g2')).j]).toEqual([200, { kaydedildi: false, neden: 'gunluk-tavan' }]);
      expect((await gurultu('g3')).s).toBe(202);
      // gürültü kovası dolu; çekirdek bundan ETKİLENMEZ
      expect([(await cekirdek('c1')).s, (await cekirdek('c2')).s]).toEqual([200, 200]);
      const c3 = await cekirdek('c3');
      expect([c3.s, c3.j]).toEqual([202, { kaydedildi: false, neden: 'gunluk-tavan' }]);
      expect((await kayitlar('TAVAN-FIRMA')).map(k => k.ileti).sort()).toEqual(['c1', 'c2', 'g1']);
      // başka kiracının sayacı ayrı: kendi kovasında hâlâ yer var (tavan KİRACI başınadır)
      const baska = await kullanici('tavan-b', { role: 'Sales', companyId: 'TAVAN-DIGER' });
      expect([(await bildir(baska, { ...GECERLI, tur: 'error', ileti: 'd1' })).s, (await bildir(baska, { ...GECERLI, tur: 'sessiz', ileti: 'd2' })).s]).toEqual([200, 200]);
      // geçersiz gövde tavandan düşmez: iki alan da boş → 400, ardından tavan değişmedi (yine 202, 400 değil)
      expect((await bildir(b, {})).s).toBe(400);
    } finally { Object.assign(istemciHatasiAyarlari.gunlukTavan, eski); }
  });

  it('D1-a: KULLANICI başına günlük tavan — tek personel takılır, AYNI kiracıdaki ikinci personel yazar; takılan istek kiracı kovasından DÜŞMEZ', async () => {
    const eskiK = { ...istemciHatasiAyarlari.kullaniciGunlukTavan };
    const eskiT = { ...istemciHatasiAyarlari.gunlukTavan };
    istemciHatasiAyarlari.kullaniciGunlukTavan.cekirdek = 2;
    istemciHatasiAyarlari.gunlukTavan.cekirdek = 3;
    try {
      const a = await kullanici('kt-a', { role: 'Sales', companyId: 'KT-FIRMA' });
      const b = await kullanici('kt-b', { role: 'Manager', companyId: 'KT-FIRMA' });
      const cek = (h: Record<string, string>, ileti: string) => bildir(h, { ...GECERLI, tur: 'error', ileti });
      expect([(await cek(a, 'a1')).s, (await cek(a, 'a2')).s]).toEqual([200, 200]);
      for (const ileti of ['a3', 'a4']) {
        const r = await cek(a, ileti);
        expect([r.s, r.j], ileti).toEqual([202, { kaydedildi: false, neden: 'gunluk-tavan' }]);
      }
      // a'nın takılan iki isteği kiracı kovasından düşseydi (3'ten 2 kullanılmıştı) b'nin ilk isteği 202 alırdı
      expect([(await cek(b, 'b1')).s, (await cek(b, 'b2')).j]).toEqual([200, { kaydedildi: false, neden: 'gunluk-tavan' }]);   // kiracı tavanı (3) b2'de dolar
      expect((await kayitlar('KT-FIRMA')).map(k => k.ileti).sort()).toEqual(['a1', 'a2', 'b1']);
    } finally { Object.assign(istemciHatasiAyarlari.kullaniciGunlukTavan, eskiK); Object.assign(istemciHatasiAyarlari.gunlukTavan, eskiT); }
  });

  it('D1-a: kiracı tavanına takılan istek KULLANICI payını geri verir (kiracı kovası açılınca aynı kullanıcı yazabilir)', async () => {
    const eskiK = { ...istemciHatasiAyarlari.kullaniciGunlukTavan };
    const eskiT = { ...istemciHatasiAyarlari.gunlukTavan };
    istemciHatasiAyarlari.kullaniciGunlukTavan.cekirdek = 2;
    istemciHatasiAyarlari.gunlukTavan.cekirdek = 1;
    try {
      const a = await kullanici('ki-a', { role: 'Sales', companyId: 'KI-FIRMA' });
      const cek = (ileti: string) => bildir(a, { ...GECERLI, tur: 'error', ileti });
      expect((await cek('i1')).s).toBe(200);
      for (let i = 0; i < 5; i++) expect((await cek(`i-ret-${i}`)).j.neden).toBe('gunluk-tavan');     // kiracı dolu: 5 ret, kullanıcı payı iade
      istemciHatasiAyarlari.gunlukTavan.cekirdek = 9;                                                 // kiracı kovası açıldı
      expect((await cek('i2')).s, 'kullanıcı payı (2) kiracı retleriyle tükenmemeli').toBe(200);
      expect((await cek('i3')).j.neden).toBe('gunluk-tavan');                                         // artık kullanıcı tavanı (2)
    } finally { Object.assign(istemciHatasiAyarlari.kullaniciGunlukTavan, eskiK); Object.assign(istemciHatasiAyarlari.gunlukTavan, eskiT); }
  });

  it('D1-a: dış rol `tur: error` gönderse de GÜRÜLTÜ kovasında sayılır — gürültü dolar, personelin çekirdek kaydı yazılır; kaydın `tur` alanı gönderildiği gibi', async () => {
    const eskiT = { ...istemciHatasiAyarlari.gunlukTavan };
    istemciHatasiAyarlari.gunlukTavan.cekirdek = 2;
    istemciHatasiAyarlari.gunlukTavan.gurultu = 2;
    try {
      const bayi = await kullanici('dk-bayi', { role: 'Dealer', companyId: 'DK-FIRMA' });
      const b2b = await kullanici('dk-b2b', { role: 'B2B', companyId: 'DK-FIRMA' });
      const personel = await kullanici('dk-personel', { role: 'Sales', companyId: 'DK-FIRMA' });
      expect([(await bildir(bayi, { ...GECERLI, tur: 'error', ileti: 'd1' })).s, (await bildir(b2b, { ...GECERLI, tur: 'unhandledrejection', ileti: 'd2' })).s]).toEqual([200, 200]);
      const d3 = await bildir(bayi, { ...GECERLI, tur: 'react-sinir', ileti: 'd3' });
      expect([d3.s, d3.j]).toEqual([202, { kaydedildi: false, neden: 'gunluk-tavan' }]);
      expect([(await bildir(personel, { ...GECERLI, tur: 'error', ileti: 'p1' })).s, (await bildir(personel, { ...GECERLI, tur: 'error', ileti: 'p2' })).s]).toEqual([200, 200]);
      expect((await bildir(personel, { ...GECERLI, tur: 'error', ileti: 'p3' })).j.neden).toBe('gunluk-tavan');
      const k = await kayitlar('DK-FIRMA');
      expect(k.map(x => x.ileti).sort()).toEqual(['d1', 'd2', 'p1', 'p2']);
      expect(k.find(x => x.ileti === 'd1')).toMatchObject({ tur: 'error', rol: 'Dealer' });
      expect(k.find(x => x.ileti === 'd2')).toMatchObject({ tur: 'unhandledrejection', rol: 'B2B' });
    } finally { Object.assign(istemciHatasiAyarlari.gunlukTavan, eskiT); }
  });

  it('D1-a: sayaç tohumunda da dış rol kaydı GÜRÜLTÜdür (yeniden başlatma dış rol kayıtlarını çekirdek kovasına yazmaz)', async () => {
    const eskiT = { ...istemciHatasiAyarlari.gunlukTavan };
    try {
      for (let i = 0; i < 3; i++) await belgeKoy('clientErrors', `dts-${i}`, { tur: 'error', ileti: `dts ${i}`, companyId: 'DTS-FIRMA', rol: 'Dealer' });
      istemciHatasiAyarlari.gunlukTavan.cekirdek = 3;
      const p = await kullanici('dts-p', { role: 'Sales', companyId: 'DTS-FIRMA' });
      const r = await bildir(p, { ...GECERLI, tur: 'error', ileti: 'dts-personel' });
      expect([r.s, r.j.kaydedildi], r.metin).toEqual([200, true]);
    } finally { Object.assign(istemciHatasiAyarlari.gunlukTavan, eskiT); }
  });

  it('sayaç mevcut kayıtlardan tohumlanır: o gün zaten yazılmış kayıtlar tavana SAYILIR (yeniden başlatma sıfırlamaz)', async () => {
    const eski = { ...istemciHatasiAyarlari.gunlukTavan };
    try {
      for (let i = 0; i < 3; i++) await belgeKoy('clientErrors', `tohum-${i}`, { tur: 'error', ileti: `tohum ${i}`, companyId: 'TOHUM-FIRMA' });
      istemciHatasiAyarlari.gunlukTavan.cekirdek = 3;
      const b = await kullanici('tohum-a', { role: 'Sales', companyId: 'TOHUM-FIRMA' });
      const r = await bildir(b, { ...GECERLI, ileti: 'tohum-sonrasi' });
      expect([r.s, r.j.neden]).toEqual([202, 'gunluk-tavan']);
    } finally { Object.assign(istemciHatasiAyarlari.gunlukTavan, eski); }
  });

  it('bildirim sınırı 30 / 5 dk: 31. istek 429 (JSON); başka kaynak etkilenmez; sel sonrası başka uç 200 ve genel `apiLimiter` kovası TÜKENMEZ', async () => {
    // Bu düzenekte belirteç JWT biçiminde DEĞİL (sahte doğrulayıcı "<uid>|<e-posta>|<1|0>" okur): sınırlayıcı kullanıcıya değil IP'ye
    // düşer, bu yüzden sel TEK IP'den gelir. Kullanıcı anahtarının kendisi hizSiniri.uctanUca.test.ts'te gerçek JWT biçimiyle sınanır.
    const IP = '10.250.0.77';
    const b = await kullanici('sel-a', { role: 'Admin', companyId: KIRACI });
    const kalan = (r: Yanit): number => Number(r.basliklar['ratelimit-remaining']);
    const al = (): Promise<Yanit> => hamIstek('GET', '/api/istemci-hatalari', b, undefined, 'application/json', IP);
    const once = await al();
    expect(once.s, once.metin).toBe(200);
    const kalanOnce = kalan(once);
    expect(Number.isFinite(kalanOnce), JSON.stringify(once.basliklar)).toBe(true);

    const sonuclar: number[] = [];
    for (let i = 0; i < 31; i++) sonuclar.push((await hamIstek('POST', '/api/istemci-hatasi', b, JSON.stringify({ ...GECERLI, ileti: `sel ${i}` }), 'application/json', IP)).s);
    expect(sonuclar.slice(0, 30).every(s => s === 200), sonuclar.join(',')).toBe(true);
    const ret = await hamIstek('POST', '/api/istemci-hatasi', b, JSON.stringify({ ...GECERLI, ileti: 'sel 31' }), 'application/json', IP);
    expect([sonuclar[30], ret.s, typeof ret.j.error]).toEqual([429, 429, 'string']);
    // başka kaynak aynı anda yazabilir
    expect((await bildir(ic('Sales'), { ...GECERLI, ileti: 'sel-disi' })).s).toBe(200);
    // sel sonrası başka uç 200; genel kova 32 değil, yalnız bu GET kadar azaldı (uç muaf: sel sayılmadı)
    const sonra = await al();
    expect(sonra.s, sonra.metin).toBe(200);
    expect(kalanOnce - kalan(sonra)).toBe(1);
    expect((await hamIstek('GET', '/api/db/inventory', b, undefined, 'application/json', IP)).s).toBe(200);
  });
});

// ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
describe('K6 — GET /api/istemci-hatalari', () => {
  const simdi = Date.now();
  const once = (saat: number): string => new Date(simdi - saat * 3600_000).toISOString();

  beforeAll(async () => {
    const KIRACI_G = 'GORUNURLUK-A';
    const DIGER_G = 'GORUNURLUK-B';
    const yeni = (id: string, ek: Record<string, unknown>, saat: number, kiraci = KIRACI_G) =>
      belgeKoy('clientErrors', id, { tur: 'error', ileti: id, yigin: '', sekme: 'muhasebe', altSekme: 'mizan', surum: 'aaaaaaaaaaaaaaaa', yol: '/muhasebe', companyId: kiraci, userId: 'u', rol: 'Sales', ...ek }, once(saat));
    // A kiracısı: son 24 saatte 3 (2 muhasebe/aaa.. + 1 crm/bbb..), 7 gün içinde ek 2 (muhasebe/aaa.. 30 saat önce, crm/bbb.. 100 saat önce), 7 günden eski 1
    await yeni('g-1', {}, 1);
    await yeni('g-2', { tur: 'react-sinir' }, 2);
    await yeni('g-3', { sekme: 'crm', altSekme: '', surum: 'bbbbbbbbbbbbbbbb', tur: 'sessiz' }, 3);
    await yeni('g-4', {}, 30);
    await yeni('g-5', { sekme: 'crm', altSekme: '', surum: 'bbbbbbbbbbbbbbbb' }, 100);
    await yeni('g-eski', {}, 24 * 10);
    // B kiracısı (görünmemeli)
    await yeni('b-1', { ileti: 'baska-kiracinin-hatasi' }, 1, DIGER_G);
    // ETİKETSİZ eski satır (companyId yok): hiçbir kiracıya dönmez
    await belgeKoy('clientErrors', 'etiketsiz-1', { kind: 'error', message: 'etiketsiz eski satir', url: 'https://app.cetpa.com.tr/crm', userEmail: 'sizinti@example.test' }, once(1));
    // A kiracısının ESKİ ŞEMALI satırı
    await belgeKoy('clientErrors', 'eski-sema-1', { kind: 'unhandledrejection', message: 'eski sema mesaji ali@firma.com', stack: 'at x (https://app.cetpa.com.tr/assets/a-1b2c3d4e.js:1:2)', url: 'https://app.cetpa.com.tr/orders', userAgent: 'UA/9', userId: 'u', userEmail: 'sizinti@example.test', companyId: KIRACI_G, source: 'https://app.cetpa.com.tr/assets/a-1b2c3d4e.js:1:2' }, once(4));
    await kullanici('gor-admin', { role: 'Admin', companyId: KIRACI_G });
    await kullanici('gor-manager', { role: 'Manager', companyId: KIRACI_G });
    await kullanici('gor-satis', { role: 'Sales', companyId: KIRACI_G });
    await kullanici('gor-bayi', { role: 'Dealer', companyId: KIRACI_G });
    await kullanici('gor-b-admin', { role: 'Admin', companyId: DIGER_G });
  });

  it('uç gerçek zincirde kayıtlı: GET, `requireAuth` ve `requireMfaVerified` arkasında', () => {
    const u = rotaDokumu().filter(x => x.desen === '/api/istemci-hatalari');
    expect(u.map(x => x.yontem)).toEqual(['GET']);
    expect(u[0].adlar).toEqual(expect.arrayContaining(['requireAuth', 'requireMfaVerified']));
  });

  it('kimliksiz 401; Satış 403 (`isAllowed(rol, clientErrors, read)`); dış rol 403 `DIS_ROL`; rolsüz 403 `ROL_YOK`', async () => {
    expect((await istek('GET', '/api/istemci-hatalari')).s).toBe(401);
    expect((await istek('GET', '/api/istemci-hatalari', belirtec('gor-satis'))).s).toBe(403);
    const bayi = await istek('GET', '/api/istemci-hatalari', belirtec('gor-bayi'));
    expect([bayi.s, bayi.j.code]).toEqual([403, 'DIS_ROL']);
    const rolsuz = await istek('GET', '/api/istemci-hatalari', belirtec('rolsuz-1'));
    expect([rolsuz.s, rolsuz.j.code]).toEqual([403, 'ROL_YOK']);
  });

  it('Yönetici ve Müdür 200: YALNIZ kendi kiracısı; başka kiracı ve ETİKETSİZ eski satır görünmez; e-posta ASLA dönmez', async () => {
    for (const uid of ['gor-admin', 'gor-manager']) {
      const r = await istek('GET', '/api/istemci-hatalari', belirtec(uid));
      expect([uid, r.s], r.metin).toEqual([uid, 200]);
      const idler = (r.j.kayitlar as Array<{ id: string }>).map(k => k.id).sort();
      expect(idler).toEqual(['eski-sema-1', 'g-1', 'g-2', 'g-3', 'g-4', 'g-5', 'g-eski']);
      expect(r.metin).not.toMatch(/baska-kiracinin|etiketsiz eski|sizinti@|userEmail|@firma\.com/);
    }
    const b = await istek('GET', '/api/istemci-hatalari', belirtec('gor-b-admin'));
    expect((b.j.kayitlar as Array<{ id: string }>).map(k => k.id)).toEqual(['b-1']);
  });

  it('kayıtlar en yeniden eskiye; eski şemalı satır `tur` / `ileti` / `yol` olarak, sekme ve sürümü `bilinmiyor` döner', async () => {
    const r = await istek('GET', '/api/istemci-hatalari', belirtec('gor-admin'));
    const k = r.j.kayitlar as Array<Record<string, unknown>>;
    expect(k.map(x => x.id)).toEqual(['g-1', 'g-2', 'g-3', 'eski-sema-1', 'g-4', 'g-5', 'g-eski']);
    expect(k.find(x => x.id === 'eski-sema-1')).toMatchObject({
      tur: 'unhandledrejection', ileti: 'eski sema mesaji «e-posta»', yol: '/orders', sekme: 'bilinmiyor', surum: 'bilinmiyor', tarayici: 'UA/9',
    });
    expect(k[0]).toMatchObject({ id: 'g-1', tur: 'error', sekme: 'muhasebe', altSekme: 'mizan', surum: 'aaaaaaaaaaaaaaaa', yol: '/muhasebe' });
    expect(typeof k[0].zaman).toBe('string');
    expect(Number.isNaN(Date.parse(String(k[0].zaman)))).toBe(false);
  });

  it('sekme × sürüm sayımları (24 saat ve 7 gün) elle hesapla AYNI; sürümsüz / sekmesiz satır `bilinmiyor`; 7 günden eskiler dışarıda', async () => {
    const r = await istek('GET', '/api/istemci-hatalari', belirtec('gor-admin'));
    const sayimlar = r.j.sayimlar as { son24Saat: Array<Record<string, unknown>>; son7Gun: Array<Record<string, unknown>> };
    const duz = (l: Array<Record<string, unknown>>) => l.map(x => `${x.sekme}|${x.surum}|${x.sayi}|${x.cekirdek}`).sort();
    // son 24 saat: g-1 (muhasebe/aaa, error), g-2 (muhasebe/aaa, react-sinir), g-3 (crm/bbb, sessiz), eski-sema-1 (bilinmiyor/bilinmiyor; eski şema = çekirdek)
    expect(duz(sayimlar.son24Saat)).toEqual(['bilinmiyor|bilinmiyor|1|1', 'crm|bbbbbbbbbbbbbbbb|1|0', 'muhasebe|aaaaaaaaaaaaaaaa|2|2'].sort());
    // son 7 gün: + g-4 (30 saat önce, muhasebe/aaa) + g-5 (100 saat önce, crm/bbb, error)
    expect(duz(sayimlar.son7Gun)).toEqual(['bilinmiyor|bilinmiyor|1|1', 'crm|bbbbbbbbbbbbbbbb|2|1', 'muhasebe|aaaaaaaaaaaaaaaa|3|3'].sort());
  });

  it('iki adımlı doğrulaması AÇIK hesap çerezsiz → 403 `mfaRequired`; doğrulanınca 200', async () => {
    const b = await kullanici('gor-mfa', { role: 'Admin', companyId: 'GORUNURLUK-A' });
    await mfaKaydiKoy('gor-mfa');
    const ret = await istek('GET', '/api/istemci-hatalari', b);
    expect([ret.s, ret.j.mfaRequired], ret.metin).toEqual([403, true]);
    const cerez = await mfaIleGir(b);
    expect((await istek('GET', '/api/istemci-hatalari', { ...b, Cookie: cerez })).s).toBe(200);
  });
});
