// @vitest-environment node
/**
 * onay.zincir.test.ts — onay talebi uçları (`POST /api/onay/talep`, `POST /api/onay/:id/karar`, `GET /api/onay/talepler`),
 * GERÇEK `server.ts` + GERÇEK express zinciri (Onay Yönetimi C1a SU1 / SU2 / SU3; düzenek `bankaEkstre.zincir.test.ts` ile AYNI kalıp).
 *
 * SAHTE OLANLAR (yalnız süreç dışına çıkan her şey): Firebase belirteç doğrulayıcısı, `pg` havuzu (süreç içi PGlite; sorgu
 * işlevi SQL sırasını kaydedecek, istenince fırlatacak ya da koşullu yazımı 0 satıra düşürecek biçimde sarılı), pg-boss,
 * node-cron, vite, `dotenv`, dışarı giden `fetch`. Bütün veri uydurmadır.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from 'vitest';
import express from 'express';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { onayRoutes } from './routes/onayRoutes';
import { SRC_KOK, kodSatirlari } from '../test/kaynakTarama';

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
  const { DOCS_TABLOSU_DDL } = await import('./docsSema');
  const db = new PGlite();
  const g = globalThis as Record<string, unknown>;
  g.__onayPg = db;
  const gunluk: string[] = [];
  g.__onayGunluk = gunluk;
  await db.exec(DOCS_TABLOSU_DDL);
  const q = async (text: unknown, params?: unknown[]) => {
    let sql = String(text); let p = params;
    if (text && typeof text === 'object') { const o = text as { text: string; values?: unknown[] }; sql = o.text; p = o.values; }
    const duz = sql.trim().replace(/\s+/g, ' ');
    // SQL sırası kaydı: yalnız iddia edilen ifadeler.
    if (/^(BEGIN|COMMIT|ROLLBACK)$/i.test(duz)) gunluk.push(duz.toUpperCase());
    else if (/^INSERT INTO docs/i.test(duz)) {
      if (p?.[0] === 'approvalRequests' || duz.includes("('approvalRequests'")) {
        if (g.__onayPatlat === 'yazim') throw new Error('GİZLİ-HAM-İLETİ: yazım düştü');
        gunluk.push('YAZIM');
      } else if (p?.[0] === 'auditLog') gunluk.push('DENETİM');
    } else if (/^UPDATE docs/i.test(duz) && duz.includes('approvalRequests')) {
      if (g.__onaySifirSatir) return { rows: [], rowCount: 0 };
      gunluk.push('GÜNCELLEME');
    } else if (/^SELECT/i.test(duz) && duz.includes('approvalRequests') && g.__onayPatlat === 'okuma') {
      throw new Error('GİZLİ-HAM-İLETİ: okuma düştü');
    }
    if (!p || p.length === 0) {
      const r = await db.exec(sql);
      const son = r[r.length - 1];
      if (!son) return { rows: [], rowCount: null };
      return { rows: son.rows, rowCount: son.affectedRows ?? son.rows.length };
    }
    const r = await db.query(sql, p);
    return { rows: r.rows, rowCount: r.affectedRows ?? r.rows.length };
  };
  // Açık bağlantı sayılır: her testin sonunda 0 olmalı (bağlantı her yolda havuza geri verilir).
  class Pool {
    query = q;
    async connect() {
      const s = globalThis as Record<string, unknown>;
      s.__onayAcik = Number(s.__onayAcik || 0) + 1;
      return { query: q, release() { s.__onayAcik = Number(s.__onayAcik) - 1; } };
    }
    on() {}
    async end() {}
  }
  class Client { query = q; async connect() {} async end() {} on() {} }
  return { default: { Pool, Client }, Pool, Client };
});

vi.setConfig({ testTimeout: 60_000 });

// ── Düzenek ────────────────────────────────────────────────────────────────────────────────────────────────────────────────
interface Pg { query: (sql: string, p?: unknown[]) => Promise<{ rows: Array<Record<string, unknown>> }> }
const G = globalThis as Record<string, unknown>;
const pg = (): Pg => G.__onayPg as Pg;
const gunluk = (): string[] => G.__onayGunluk as string[];

interface Katman { route?: { path: unknown; methods: Record<string, boolean>; stack: Array<{ name?: string }> } }
let sunucu: http.Server | undefined;
let katmanlar: Katman[] = [];
let kapiNo = 0;
let yuklemeDizini = '';
let dinlemeyiBirak: () => void = () => undefined;
let yayinlar: Array<{ type: string; id: string; cid?: string; data?: Record<string, unknown> }> = [];
const gercekFetch = globalThis.fetch;

const KIRACI = 'KIRACI-A', BASKA = 'KIRACI-B';
const TALEP_YOLU = '/api/onay/talep';
const LISTE_YOLU = '/api/onay/talepler';
const kararYolu = (id: string): string => `/api/onay/${id}/karar`;
/** Uydurma TOTP sırrı (`ic-mfa`). */
const MFA_SIRRI = 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP';
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const eposta = (uid: string): string => `${uid.toLowerCase()}@example.test`;
const belirtec = (uid: string): Record<string, string> => ({ Authorization: `Bearer ${uid}|${eposta(uid)}|1` });

interface Yanit { s: number; j: Record<string, unknown>; metin: string; basliklar: http.IncomingHttpHeaders }
let ipSayaci = 0;
const sonrakiIp = (): string => { ipSayaci++; return `10.${(ipSayaci >> 16) & 255}.${(ipSayaci >> 8) & 255}.${ipSayaci & 255}`; };
function istek(yontem: string, yol: string, basliklar: Record<string, string> = {}, govde?: unknown, kapi = kapiNo): Promise<Yanit> {
  return new Promise((coz, reddet) => {
    const veri = govde === undefined ? undefined : typeof govde === 'string' ? govde : JSON.stringify(govde);
    const q = http.request({
      host: '127.0.0.1', port: kapi, method: yontem, path: yol, agent: false,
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
    q.setTimeout(30_000, () => q.destroy(new Error(`zaman aşımı: ${yontem} ${yol}`)));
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
const talep = async (id: string): Promise<Record<string, unknown>> => {
  const r = await pg().query("SELECT data FROM docs WHERE coll = 'approvalRequests' AND id = $1", [id]);
  if (!r.rows.length) throw new Error(`talep yok: ${id}`);
  return r.rows[0].data as Record<string, unknown>;
};
const talepSayisi = async (): Promise<number> =>
  Number((await pg().query("SELECT count(*) AS n FROM docs WHERE coll = 'approvalRequests'")).rows[0].n);
const denetimler = async (): Promise<Array<Record<string, unknown>>> =>
  (await pg().query("SELECT data FROM docs WHERE coll = 'auditLog' AND data->>'action' LIKE 'Onay talebi%'")).rows.map(r => r.data as Record<string, unknown>);

/** Doğrudan yazılan uydurma talep (talep eden varsayılan olarak Satış hesabı). */
const talepKoy = (id: string, ek: Record<string, unknown> = {}, cikar: string[] = []): Promise<unknown> => {
  const veri: Record<string, unknown> = {
    type: 'other', title: 'Uydurma talep', description: '', status: 'pending', priority: 'medium',
    requestedByUid: 'ic-satis', requestedBy: 'Uydurma Kişi', requestedByRole: 'Sales', companyId: KIRACI,
    createdAt: '2026-03-02T10:00:00.000Z', ...ek,
  };
  for (const a of cikar) delete veri[a];
  return belgeKoy('approvalRequests', id, veri);
};
const ac = (g: unknown, uid = 'ic-satis'): Promise<Yanit> => istek('POST', TALEP_YOLU, belirtec(uid), g);
const karar = (id: string, g: unknown, uid = 'ic-admin'): Promise<Yanit> => istek('POST', kararYolu(id), belirtec(uid), g);
const liste = (uid: string): Promise<Yanit> => istek('GET', LISTE_YOLU, belirtec(uid));
const temelTalep = (ek: Record<string, unknown> = {}): Record<string, unknown> => ({ type: 'other', title: 'Uydurma talep', description: 'Uydurma açıklama', ...ek });
const hukukTalebi = (ek: Record<string, unknown> = {}): Record<string, unknown> => temelTalep({ type: 'legal', category: 'Sözleşme', urgency: 'Orta', ...ek });
const DOSYA = 'https://firebasestorage.googleapis.com/v0/b/uydurma/o/dosya%2Fa.pdf?alt=media';

beforeAll(async () => {
  yuklemeDizini = fs.mkdtempSync(path.join(os.tmpdir(), 'onay-'));
  process.env.PORT = '0';
  process.env.NODE_ENV = 'test';
  process.env.DATABASE_URL = 'postgres://sinama/yok';
  process.env.SESSION_TOKEN_SECRET = 'sinama-sirri';
  process.env.UPLOAD_DIR = yuklemeDizini;
  for (const ad of Object.keys(process.env)) {
    if (/^(STRIPE|RESEND|LUCA|SHOPIFY|SMTP|GEMINI|ANTHROPIC|MIKRO|IYZICO|TRENDYOL|HEPSIBURADA|DHL|UPS|FEDEX|YURTICI|MNG|ARAS|WHATSAPP|FIREBASE|GOOGLE_APPLICATION|OPS_|SERVER_TENANT_|SUPER_ADMIN)/.test(ad)) delete process.env[ad];
  }
  process.env.SUPER_ADMIN_EMAILS = eposta('ic-super');
  globalThis.fetch = (async () => new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } })) as typeof fetch;

  const dinleyiciCasusu = vi.spyOn(http, 'createServer');
  await import('../../server.ts');
  await bekle(() => dinleyiciCasusu.mock.results.some(r => r.type === 'return'), 150_000, 'sunucu dinleyicisi kuruldu');
  const cagri = dinleyiciCasusu.mock.calls.findIndex(a => typeof a[0] === 'function');
  katmanlar = (dinleyiciCasusu.mock.calls[cagri][0] as unknown as { router: { stack: Katman[] } }).router.stack;
  sunucu = dinleyiciCasusu.mock.results[cagri].value as http.Server;
  dinleyiciCasusu.mockRestore();
  await bekle(() => sunucu?.listening === true, 30_000, 'sunucu dinliyor');
  kapiNo = (sunucu.address() as AddressInfo).port;
  await bekle(async () => {
    const r = await pg().query("SELECT to_regclass('mfa_secrets') AS m");
    return !!r.rows[0].m;
  }, 60_000, 'tablolar hazır');

  // Yayın sırası kaydı: server.ts ile AYNI pgShim örneği.
  const { dbEvents } = await import('./pgShim');
  const dinleyici = (o: { coll: string; type: string; id: string; cid?: string; data?: Record<string, unknown> }): void => {
    if (o.coll !== 'approvalRequests') return;
    gunluk().push(`YAYIN ${o.type} ${o.cid ?? '(etiketsiz)'}`);
    yayinlar.push(o);
  };
  dbEvents.on('change', dinleyici);
  dinlemeyiBirak = () => { dbEvents.off('change', dinleyici); };

  for (const [uid, role, cid, ek] of [
    ['ic-admin', 'Admin', KIRACI, { displayName: '  Uydurma Yönetici  ' }], ['ic-mudur', 'Manager', KIRACI, { displayName: 'Uydurma Müdür' }],
    ['ic-satis', 'Sales', KIRACI, { displayName: '   ' }], ['ic-muhasebe', 'Accounting', KIRACI, {}],
    ['ic-super', 'Sales', KIRACI, {}], ['ic-mfa', 'Admin', KIRACI, {}], ['dis-bayi', 'Dealer', KIRACI, {}],
    ['b-admin', 'Admin', BASKA, {}], ['b-satis', 'Sales', BASKA, {}],
  ] as const) await belgeKoy('users', uid, { email: eposta(uid), role, companyId: cid, ...ek });
  await belgeKoy('users', 'ic-rolsuz', { email: eposta('ic-rolsuz'), companyId: KIRACI });
  // Kendi talebi sayımı: her durum kendi uydurma kiracısında.
  const kisi = (uid: string, data: Record<string, unknown>): Promise<unknown> => belgeKoy('users', uid, { email: eposta(uid), ...data });
  await kisi('tek-admin', { role: 'Admin', companyId: 'KIRACI-TEK' });
  await kisi('tek-satis', { role: 'Sales', companyId: 'KIRACI-TEK' });
  await kisi('davet-admin', { role: 'Admin', companyId: 'KIRACI-DAVET' });
  await kisi('davet-mudur', { role: 'Manager', companyId: 'KIRACI-DAVET', status: 'invited' });
  await kisi('duru-admin', { role: 'Admin', companyId: 'KIRACI-DURUMSUZ' });
  await kisi('duru-admin2', { role: 'Admin', companyId: 'KIRACI-DURUMSUZ' });
  // Sahip belgesi `companyId` taşımaz: kiracısı belge kimliğidir.
  await kisi('SAHIP-UID', { role: 'Admin' });
  await kisi('sahipli-admin', { role: 'Admin', companyId: 'SAHIP-UID' });
  await pg().query('INSERT INTO mfa_secrets (uid, secret, enabled) VALUES ($1, $2, $3)', ['ic-mfa', MFA_SIRRI, true]);
}, 240_000);

afterAll(async () => {
  dinlemeyiBirak();
  globalThis.fetch = gercekFetch;
  const s = sunucu;
  if (s) { s.closeAllConnections(); await new Promise<void>(r => s.close(() => r())); }
  if (yuklemeDizini) fs.rmSync(yuklemeDizini, { recursive: true, force: true });
}, 30_000);

afterEach(() => {
  const g = globalThis as Record<string, unknown>;
  const acik = Number(g.__onayAcik || 0);
  g.__onayAcik = 0;
  expect(acik, 'havuza geri verilmeyen bağlantı').toBe(0);
});

beforeEach(async () => {
  if (!G.__onayPg) return;
  await pg().query("DELETE FROM docs WHERE coll IN ('approvalRequests', 'auditLog')");
  delete G.__onayPatlat;
  delete G.__onaySifirSatir;
  gunluk().length = 0;
  yayinlar = [];
});

// ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
describe('onay uçları — kayıt, kapı ve kaynak çiti', () => {
  const ROTALAR = [['post', TALEP_YOLU], ['post', '/api/onay/:id/karar'], ['get', LISTE_YOLU]] as const;

  it('üç rota TAM bir kez kayıtlı: kimlik → MFA → iç rol → işleyici', () => {
    for (const [y, yol] of ROTALAR) {
      const rota = katmanlar.filter(k => k.route?.path === yol && k.route.methods[y]);
      expect(rota, yol).toHaveLength(1);
      const adlar = rota[0].route?.stack.map(s => s.name) ?? [];
      expect(adlar, yol).toHaveLength(4);
      expect(adlar.slice(0, 3), yol).toEqual(['requireAuth', 'requireMfaVerified', 'requireStaff']);
    }
  });

  it('kaynak: modül server.ts içe aktarmaz; kayıt gövde ayrıştırıcıdan ve hız sınırlayıcıdan SONRA; `FOR UPDATE` ve durum koşulu', () => {
    const modul = kodSatirlari(path.join(SRC_KOK, 'server', 'routes', 'onayRoutes.ts')).map(s => s.kod).join('\n');
    expect(modul).not.toMatch(/from\s+['"][^'"]*\/server(\.js|\.ts)?['"]/);
    expect(modul).not.toMatch(/adminDb|pgShim|pgServerTimestamp/);
    expect(modul).toMatch(/SELECT data FROM docs WHERE coll = 'approvalRequests' AND id = \$1 AND data->>'companyId' = \$2 FOR UPDATE/);
    expect(modul).toMatch(/UPDATE docs SET [^"`]*WHERE coll = 'approvalRequests' AND id = \$1 AND data->>'companyId' = \$2 AND data->>'status' = \$3/);
    const s = kodSatirlari(path.join(SRC_KOK, '..', 'server.ts'));
    const tek = (desen: RegExp): number => { const n = s.filter(x => desen.test(x.kod)).map(x => x.n); expect(n, String(desen)).toHaveLength(1); return n[0]; };
    const kayit = tek(/onayRoutes\(app, \{/);
    expect(kayit).toBeGreaterThan(tek(/app\.use\('\/api', apiLimiter\)/));
    expect(kayit).toBeGreaterThan(tek(/app\.use\(express\.json\(\{ verify: hamGovdeYakala \}\)\)/));
  });

  it('kimliksiz 401; dış rol ve rolsüz 403; iki adımlı doğrulaması açık ama doğrulanmamış oturum 403 — hiçbiri yazmaz', async () => {
    await talepKoy('t-kapi');
    for (const [yontem, yol, g] of [
      ['POST', TALEP_YOLU, temelTalep()], ['POST', kararYolu('t-kapi'), { karar: 'approved' }], ['GET', LISTE_YOLU, undefined],
    ] as const) {
      expect((await istek(yontem, yol, {}, g)).s, yol).toBe(401);
      for (const uid of ['dis-bayi', 'ic-rolsuz']) expect((await istek(yontem, yol, belirtec(uid), g)).s, `${uid} ${yol}`).toBe(403);
      const mfa = await istek(yontem, yol, belirtec('ic-mfa'), g);
      expect([mfa.s, mfa.j.mfaRequired], yol).toEqual([403, true]);
    }
    expect(await talepSayisi()).toBe(1);
    expect((await talep('t-kapi')).status).toBe('pending');
    expect(yayinlar).toEqual([]);
  });

  it('havuz yoksa üç uç da 503', async () => {
    const app = express();
    app.use(express.json());
    const gec: express.RequestHandler = (_q, _s, n) => n();
    onayRoutes(app, {
      getPgPool: () => null, requireAuth: gec, requireMfaVerified: gec, requireStaff: gec,
      getUserRole: async () => 'Admin', reqCompanyId: async () => KIRACI, reqActor: () => ({ uid: 'u', email: 'u@example.test' }),
      writeAuditLog: async () => undefined, broadcastDocChange: () => undefined,
    });
    const s = app.listen(0);
    await new Promise<void>(r => s.once('listening', () => r()));
    const kapi = (s.address() as AddressInfo).port;
    try {
      for (const [yontem, yol, g] of [['POST', TALEP_YOLU, temelTalep()], ['POST', kararYolu('a'), { karar: 'approved' }], ['GET', LISTE_YOLU, undefined]] as const) {
        const r = await istek(yontem, yol, {}, g, kapi);
        expect([r.s, r.j], yol).toEqual([503, { success: false, error: 'Veritabanı yok.' }]);
      }
    } finally {
      s.closeAllConnections();
      await new Promise<void>(r => s.close(() => r()));
    }
  });
});

describe('SU1 — talep aç', () => {
  const reddedilir = async (ad: string, g: unknown): Promise<void> => {
    const r = await ac(g);
    expect([r.s, r.j], ad).toEqual([400, { success: false, error: 'Talep bilgileri geçersiz.' }]);
  };

  it('katı şema: sunucunun yazdığı ve bilinmeyen alanlar 400', async () => {
    for (const alan of ['status', 'requestedByUid', 'requestedBy', 'requestedByRole', 'approvedBy', 'decidedByUid', 'resolvedAt',
      'kaynak', 'targetModule', 'companyId', 'createdAt', 'managerNote', 'id', 'uydurmaAlan']) {
      await reddedilir(alan, temelTalep({ [alan]: 'approved' }));
    }
    expect(await talepSayisi()).toBe(0);
  });

  it('`legal` olmayan türde Hukuk alanları 400; `legal`de `category` ve `urgency` zorunlu', async () => {
    for (const [alan, deger] of [['category', 'Sözleşme'], ['urgency', 'Orta'], ['fileUrl', DOSYA], ['fileName', 'a.pdf'], ['fileSize', 1]] as const) {
      await reddedilir(alan, temelTalep({ [alan]: deger }));
    }
    for (const eksik of ['category', 'urgency']) {
      const g = hukukTalebi();
      delete g[eksik];
      await reddedilir(`legal ${eksik} yok`, g);
    }
    await reddedilir('kategori küme dışı', hukukTalebi({ category: 'Uydurma' }));
    await reddedilir('aciliyet küme dışı', hukukTalebi({ urgency: 'acil' }));
    expect(await talepSayisi()).toBe(0);
  });

  it('dosya adresi: yalnız https ve tam ana bilgisayar adı', async () => {
    for (const adres of [
      'http://firebasestorage.googleapis.com/v0/b/x', 'https://example.test/dosya.pdf', 'https://firebasestorage.googleapis.com.example.test/x',
      'https://x.firebasestorage.googleapis.com/x', 'https://firebasestorage.googleapis.com@example.test/x', 'javascript:alert(1)',
      'ftp://firebasestorage.googleapis.com/x', '/v0/b/x', '',
      // Çift eğik çizgisiz biçim ayrıştırıcıda doğru ana bilgisayarı verir ama tarayıcıda uygulamanın kendi yoluna çözülür.
      'https:firebasestorage.googleapis.com/x', 'https:firebasestorage.googleapis.com/../../api/y',
    ]) await reddedilir(adres, hukukTalebi({ fileUrl: adres }));
    expect(await talepSayisi()).toBe(0);
  });

  it('tür, sınır ve biçim aşımı 400', async () => {
    const vakalar: Array<[string, unknown]> = [
      ['başlık 201', temelTalep({ title: 'a'.repeat(201) })], ['başlık boş', temelTalep({ title: '   ' })],
      ['başlık yok', { type: 'other', description: '' }], ['açıklama yok', { type: 'other', title: 'a' }],
      ['tür yok', { title: 'a', description: '' }], ['tür küme dışı', temelTalep({ type: 'uydurma' })],
      ['açıklama 4001', temelTalep({ description: 'a'.repeat(4001) })], ['öncelik küme dışı', temelTalep({ priority: 'acil' })],
      ['tutar eksi', temelTalep({ amount: -1 })], ['tutar metin', temelTalep({ amount: '5' })], ['tutar null', temelTalep({ amount: null })],
      ['tutar sonsuz', '{"type":"other","title":"a","description":"","amount":1e999}'],
      ['payload dizi', temelTalep({ payload: ['a'] })], ['payload metin', temelTalep({ payload: 'a' })],
      ['payload iç içe', temelTalep({ payload: { a: { b: 1 } } })], ['payload mantıksal', temelTalep({ payload: { a: true } })],
      ['payload null değer', temelTalep({ payload: { a: null } })],
      ['payload 32 KB üstü', temelTalep({ payload: { a: 'ş'.repeat(17 * 1024) } })],
      ['dosya adı 201', hukukTalebi({ fileName: 'a'.repeat(201) })], ['dosya boyu eksi', hukukTalebi({ fileSize: -1 })],
      ['gövde dizi', '[]'],
    ];
    for (const [ad, g] of vakalar) await reddedilir(ad, g);
    expect(await talepSayisi()).toBe(0);
  });

  it('serbest metinde NUL ya da eşsiz vekil 400 (payload anahtarı ve değeri dâhil)', async () => {
    for (const bozuk of ['a\u0000b', 'a\uD83D', 'a\uDE00']) {
      await reddedilir('başlık', temelTalep({ title: bozuk }));
      await reddedilir('açıklama', temelTalep({ description: bozuk }));
      await reddedilir('payload değeri', temelTalep({ payload: { a: bozuk } }));
      await reddedilir('payload anahtarı', temelTalep({ payload: { [bozuk]: 1 } }));
      await reddedilir('dosya adı', hukukTalebi({ fileName: bozuk }));
      await reddedilir('dosya adresi', hukukTalebi({ fileUrl: `${DOSYA}${bozuk}` }));
    }
    expect(await talepSayisi()).toBe(0);
  });

  it('damgalar oturumdan; zaman ISO; tek işlem → COMMIT sonrası TEK yayın (tam belge) → içeriksiz denetim', async () => {
    const r = await ac(temelTalep({ title: '  Uydurma başlık  ', amount: 987654, payload: { kalem: 'Uydurma kalem', adet: 3 } }), 'ic-mudur');
    expect(r.s, r.metin).toBe(200);
    const id = String(r.j.id);
    expect(r.j).toEqual({ success: true, id });
    expect(id).toMatch(/^[A-Za-z0-9_-]{1,64}$/);
    const belge = await talep(id);
    expect(belge).toEqual({
      type: 'other', title: 'Uydurma başlık', description: 'Uydurma açıklama', status: 'pending', priority: 'medium', amount: 987654,
      payload: { kalem: 'Uydurma kalem', adet: 3 }, requestedByUid: 'ic-mudur', requestedBy: 'Uydurma Müdür', requestedByRole: 'Manager',
      companyId: KIRACI, createdAt: belge.createdAt,
    });
    expect(String(belge.createdAt)).toMatch(ISO);
    await bekle(() => gunluk().includes('DENETİM'), 5_000, 'denetim kaydı');
    expect(gunluk()).toEqual(['BEGIN', 'YAZIM', 'COMMIT', `YAYIN set ${KIRACI}`, 'DENETİM']);
    expect(yayinlar).toHaveLength(1);
    expect([yayinlar[0].id, yayinlar[0].data]).toEqual([id, belge]);
    const d = await denetimler();
    expect(d).toHaveLength(1);
    expect([d[0].action, d[0].details, d[0].companyId, d[0].userId]).toEqual(['Onay talebi açıldı', `${id} (other)`, KIRACI, 'ic-mudur']);
    expect(JSON.stringify(d)).not.toMatch(/Uydurma başlık|Uydurma açıklama|Uydurma kalem|987654/);
  });

  it('görünen ad boşsa oturum e-postası; rolsüz süper yöneticide rol boş metin', async () => {
    const r = await ac(temelTalep());
    expect((await talep(String(r.j.id))).requestedBy).toBe(eposta('ic-satis'));
    // Süper yönetici hesabının belgesinden rol silinir (bu hesabın rolü daha önce okunmadı: önbellekte yok).
    await pg().query("UPDATE docs SET data = data - 'role' WHERE coll = 'users' AND id = 'ic-super'");
    const s = await ac(temelTalep(), 'ic-super');
    expect(s.s, s.metin).toBe(200);
    expect((await talep(String(s.j.id))).requestedByRole).toBe('');
  });

  it('`priority`: verilmezse `legal`de aciliyetten, öbür türde `medium`; verilirse korunur; `legal` alanları saklanır', async () => {
    for (const [urgency, beklenen] of [['Düşük', 'low'], ['Orta', 'medium'], ['Yüksek', 'high'], ['Kritik', 'high']] as const) {
      const r = await ac(hukukTalebi({ urgency }));
      expect((await talep(String(r.j.id))).priority, urgency).toBe(beklenen);
    }
    const r = await ac(hukukTalebi({ urgency: 'Kritik', priority: 'low', fileUrl: DOSYA, fileName: 'sözleşme.pdf', fileSize: 0 }));
    expect(await talep(String(r.j.id))).toMatchObject({
      type: 'legal', priority: 'low', category: 'Sözleşme', urgency: 'Kritik', fileUrl: DOSYA, fileName: 'sözleşme.pdf', fileSize: 0,
    });
  });

  it('sınır değerleri kabul: başlık 200, açıklama 4000 / boş, tutar 0, dosya adı 200, payload tam 32 KB', async () => {
    const dolgu = 32 * 1024 - Buffer.byteLength(JSON.stringify({ a: '' }));
    for (const g of [
      temelTalep({ title: 'a'.repeat(200), description: 'b'.repeat(4000), amount: 0 }), temelTalep({ description: '' }),
      temelTalep({ payload: { a: 'x'.repeat(dolgu) } }), hukukTalebi({ fileName: 'a'.repeat(200) }),
      temelTalep({ title: 'Tam emoji 😀' }),
    ]) {
      const r = await ac(g);
      expect(r.s, r.metin).toBe(200);
    }
  });

  it('yazım düşerse 500 sabit ileti, ROLLBACK, yayın ve denetim yok', async () => {
    const sus = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    G.__onayPatlat = 'yazim';
    const r = await ac(temelTalep());
    sus.mockRestore();
    expect([r.s, r.j]).toEqual([500, { success: false, error: 'Onay talebi açılamadı.' }]);
    expect(r.metin).not.toContain('GİZLİ');
    expect(gunluk()).toEqual(['BEGIN', 'ROLLBACK']);
    expect(yayinlar).toEqual([]);
    expect(await denetimler()).toEqual([]);
  });
});

describe('SU2 — karar ver', () => {
  const YOK = { success: false, error: 'Onay talebi bulunamadı.' };
  const GECIS = { success: false, error: 'Talep bu duruma geçirilemez.' };
  const KENDI = { success: false, error: 'Kendi talebinizi onaylayamazsınız.' };
  const ROL = { success: false, error: 'Talebe yalnız Yönetici ya da Müdür karar verebilir.' };

  it('biçimsiz kimlik, başka kiracı ve etiketsiz kayıt 404', async () => {
    await talepKoy('t-baska', { companyId: BASKA });
    await talepKoy('t-etiketsiz', {}, ['companyId']);
    await talepKoy('a'.repeat(65));
    for (const id of ['a'.repeat(65), 'a.b', 'a%20b', '%C5%9F', 'yok', 't-baska', 't-etiketsiz']) {
      const r = await karar(id, { karar: 'approved' });
      expect([r.s, r.j], id).toEqual([404, YOK]);
    }
    expect((await talep('t-baska')).status).toBe('pending');
    expect((await talep('t-etiketsiz')).status).toBe('pending');
    expect(yayinlar).toEqual([]);
  });

  it('gövde katı: bilinmeyen alan, küme dışı karar, uzun ya da NUL içeren not 400', async () => {
    await talepKoy('t1');
    for (const g of [
      {}, { karar: 'pending' }, { karar: 'onayla' }, { karar: 'approved', status: 'approved' }, { karar: 'approved', approvedBy: 'x' },
      { karar: 'approved', not: 'a'.repeat(2001) }, { karar: 'approved', not: 5 }, { karar: 'approved', not: null },
      { karar: 'approved', not: 'a\u0000' }, { karar: 'approved', not: 'a\uD83D' },
    ]) {
      const r = await karar('t1', g);
      expect([r.s, r.j], JSON.stringify(g)).toEqual([400, { success: false, error: 'Karar bilgileri geçersiz.' }]);
    }
    expect((await talep('t1')).status).toBe('pending');
    expect((await karar('t1', { karar: 'approved', not: 'a'.repeat(2000) })).s).toBe(200);
  });

  it('rol Yönetici / Müdür değilse 403; olmayan kayıtta önce 404; sonuçlanmış kayıtta rol geçişten önce', async () => {
    await talepKoy('t1', { requestedByUid: 'ic-mudur' });
    await talepKoy('t2', { status: 'approved' });
    for (const uid of ['ic-satis', 'ic-muhasebe']) {
      const r = await karar('t1', { karar: 'approved' }, uid);
      expect([r.s, r.j], uid).toEqual([403, ROL]);
    }
    expect((await karar('t2', { karar: 'rejected' }, 'ic-muhasebe')).j).toEqual(ROL);
    expect((await karar('yok', { karar: 'rejected' }, 'ic-muhasebe')).s).toBe(404);
    expect((await talep('t1')).status).toBe('pending');
  });

  it('geçiş tablosunun her hücresi: geçerli 200, geçersiz 409', async () => {
    const GECERLI = ['pending>in_review', 'pending>approved', 'pending>rejected', 'in_review>approved', 'in_review>rejected'];
    for (const onceki of ['pending', 'in_review', 'approved', 'rejected', 'İncelemede', '']) {
      for (const hedef of ['in_review', 'approved', 'rejected']) {
        const id = `t-${['pending', 'in_review', 'approved', 'rejected', 'İncelemede', ''].indexOf(onceki)}-${hedef}`;
        await talepKoy(id, { status: onceki });
        const r = await karar(id, { karar: hedef }, 'ic-mudur');
        if (GECERLI.includes(`${onceki}>${hedef}`)) {
          expect([r.s, r.j], id).toEqual([200, { success: true, status: hedef }]);
          expect((await talep(id)).status, id).toBe(hedef);
        } else {
          expect([r.s, r.j], id).toEqual([409, GECIS]);
          expect((await talep(id)).status, id).toBe(onceki);
        }
      }
    }
  });

  it('eski kayıt («Bekliyor», talep eden yok): yalnız `rejected`', async () => {
    await talepKoy('t-eski', { status: 'Bekliyor' }, ['requestedByUid']);
    for (const hedef of ['approved', 'in_review']) expect((await karar('t-eski', { karar: hedef })).s, hedef).toBe(409);
    const r = await karar('t-eski', { karar: 'rejected' });
    expect([r.s, r.j.status], r.metin).toEqual([200, 'rejected']);
    expect((await talep('t-eski')).status).toBe('rejected');
    await talepKoy('t-bekliyor', { status: 'Bekliyor' });
    expect((await karar('t-bekliyor', { karar: 'approved' })).s).toBe(200);
  });

  it('kendi talebi: Müdür her durumda 403; Yönetici başka yetkili varsa 403 (in_review dâhil)', async () => {
    for (const hedef of ['approved', 'rejected', 'in_review']) {
      await talepKoy(`m-${hedef}`, { requestedByUid: 'ic-mudur' });
      const m = await karar(`m-${hedef}`, { karar: hedef }, 'ic-mudur');
      expect([m.s, m.j], `müdür ${hedef}`).toEqual([403, KENDI]);
      await talepKoy(`a-${hedef}`, { requestedByUid: 'ic-admin' });
      const a = await karar(`a-${hedef}`, { karar: hedef }, 'ic-admin');
      expect([a.s, a.j], `yönetici ${hedef}`).toEqual([403, KENDI]);
      expect((await talep(`a-${hedef}`)).status).toBe('pending');
    }
    expect(yayinlar).toEqual([]);
  });

  it('kendi talebi: başka yetkili YOKSA Yönetici karar verir (başka kiracı ve Satış sayılmaz)', async () => {
    await talepKoy('t-tek', { requestedByUid: 'tek-admin', companyId: 'KIRACI-TEK' });
    const r = await karar('t-tek', { karar: 'approved' }, 'tek-admin');
    expect([r.s, r.j.status], r.metin).toEqual([200, 'approved']);
  });

  it('kendi talebi sayımı: davetli, `status`suz ve `companyId`siz sahip belgesi de sayılır', async () => {
    for (const [uid, cid] of [['davet-admin', 'KIRACI-DAVET'], ['duru-admin', 'KIRACI-DURUMSUZ'], ['sahipli-admin', 'SAHIP-UID']] as const) {
      await talepKoy(`t-${uid}`, { requestedByUid: uid, companyId: cid });
      const r = await karar(`t-${uid}`, { karar: 'approved' }, uid);
      expect([r.s, r.j], uid).toEqual([403, KENDI]);
    }
  });

  it('öncelik sırası: geçiş 409, kendi talebi 403’ten önce', async () => {
    await talepKoy('t1', { requestedByUid: 'ic-mudur', status: 'rejected' });
    const r = await karar('t1', { karar: 'approved' }, 'ic-mudur');
    expect([r.s, r.j]).toEqual([409, GECIS]);
  });

  it('koşullu yazım 0 satır → 409, ROLLBACK, yayın ve denetim yok', async () => {
    await talepKoy('t1');
    G.__onaySifirSatir = true;
    const r = await karar('t1', { karar: 'approved' });
    expect([r.s, r.j]).toEqual([409, { success: false, error: 'Talep bu sırada değişti. Listeyi yenileyin.' }]);
    expect(gunluk()).toEqual(['BEGIN', 'ROLLBACK']);
    expect(yayinlar).toEqual([]);
    expect(await denetimler()).toEqual([]);
    expect((await talep('t1')).status).toBe('pending');
  });

  it('yazılan alanlar: incelemede not ve son işlemi yapan; sonuçta `approvedBy` + `resolvedAt`; notsuz karar notu SİLER', async () => {
    await talepKoy('t1');
    await pg().query("UPDATE docs SET updated_at = '2000-01-01' WHERE coll = 'approvalRequests'");
    expect((await karar('t1', { karar: 'in_review', not: 'İnceliyorum' }, 'ic-mudur')).s).toBe(200);
    const incelemede = await talep('t1');
    expect(incelemede).toMatchObject({ status: 'in_review', decidedByUid: 'ic-mudur', managerNote: 'İnceliyorum', title: 'Uydurma talep' });
    expect('approvedBy' in incelemede).toBe(false);
    expect('resolvedAt' in incelemede).toBe(false);
    const u = await pg().query("SELECT updated_at > '2020-01-01' AS yeni FROM docs WHERE coll = 'approvalRequests' AND id = 't1'");
    expect(u.rows[0].yeni).toBe(true);

    expect((await karar('t1', { karar: 'approved' }, 'ic-admin')).s).toBe(200);
    const sonuc = await talep('t1');
    expect(sonuc).toMatchObject({ status: 'approved', decidedByUid: 'ic-admin', approvedBy: 'Uydurma Yönetici', requestedByUid: 'ic-satis' });
    expect('managerNote' in sonuc).toBe(false);
    expect(String(sonuc.resolvedAt)).toMatch(ISO);

    await talepKoy('t2');
    expect((await karar('t2', { karar: 'rejected', not: 'Uygun değil' }, 'ic-mudur')).s).toBe(200);
    expect(await talep('t2')).toMatchObject({ status: 'rejected', managerNote: 'Uygun değil', approvedBy: 'Uydurma Müdür' });

    // Yalnız boşluktan oluşan not «verilmedi» sayılır: alan yazılmaz.
    await talepKoy('t3', { managerNote: 'önceki' });
    expect((await karar('t3', { karar: 'approved', not: '   ' }, 'ic-mudur')).s).toBe(200);
    expect('managerNote' in await talep('t3')).toBe(false);
  });

  it('tek işlem → COMMIT sonrası TEK yayın (tam belge) → denetimde not ve tutar yok', async () => {
    await talepKoy('t1', { amount: 987654 });
    const r = await karar('t1', { karar: 'approved', not: 'Gizli not metni' });
    expect(r.s, r.metin).toBe(200);
    expect(r.basliklar['cache-control']).toBe('no-store');
    await bekle(() => gunluk().includes('DENETİM'), 5_000, 'denetim kaydı');
    expect(gunluk()).toEqual(['BEGIN', 'GÜNCELLEME', 'COMMIT', `YAYIN set ${KIRACI}`, 'DENETİM']);
    expect(yayinlar).toHaveLength(1);
    expect(yayinlar[0].data).toEqual(await talep('t1'));
    const d = await denetimler();
    expect([d[0].action, d[0].companyId, d[0].userId]).toEqual(['Onay talebi karar verildi', KIRACI, 'ic-admin']);
    expect(d[0].details).toBe(`t1: approved, karar veren ${eposta('ic-admin')}`);
    expect(JSON.stringify(d)).not.toMatch(/Gizli not|987654/);
  });

  it('okuma düşerse 500 sabit ileti ve ROLLBACK', async () => {
    const sus = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    G.__onayPatlat = 'okuma';
    const r = await karar('t1', { karar: 'approved' });
    sus.mockRestore();
    expect([r.s, r.j]).toEqual([500, { success: false, error: 'Karar kaydedilemedi.' }]);
    expect(gunluk()).toEqual(['BEGIN', 'ROLLBACK']);
  });
});

describe('SU3 — listele', () => {
  const kur = async (): Promise<void> => {
    await talepKoy('t-eski', { createdAt: '2026-01-01T00:00:00.000Z' });
    await talepKoy('t-yeni', { createdAt: '2026-05-01T00:00:00.000Z', requestedByUid: 'ic-mudur', companyId: KIRACI, gizliEk: 'x' });
    await talepKoy('t-orta', {
      createdAt: '2026-03-01T00:00:00.000Z', type: 'legal', status: 'approved', category: 'Uyum', urgency: 'Orta', fileUrl: DOSYA,
      fileName: 'a.pdf', fileSize: 1, amount: 0, payload: { a: 1 }, kaynak: { tur: 'x', kimlik: 'y' }, decidedByUid: 'ic-admin',
      approvedBy: 'Uydurma Yönetici', managerNote: 'n', resolvedAt: '2026-03-02T00:00:00.000Z',
    });
    await talepKoy('t-baska', { companyId: BASKA });
    await talepKoy('t-etiketsiz', {}, ['companyId']);
  };
  const kimlikler = (r: Yanit): unknown[] => (r.j.talepler as Array<Record<string, unknown>>).map(t => t.id);

  it('Yönetici ve Müdür kiracının hepsini `createdAt` azalan sırayla alır; öbür roller yalnız kendininkini', async () => {
    await kur();
    for (const uid of ['ic-admin', 'ic-mudur']) {
      const r = await liste(uid);
      expect([r.s, r.j.success, kimlikler(r)], uid).toEqual([200, true, ['t-yeni', 't-orta', 't-eski']]);
    }
    const satis = await liste('ic-satis');
    expect(kimlikler(satis)).toEqual(['t-orta', 't-eski']);
    expect(kimlikler(await liste('ic-muhasebe'))).toEqual([]);
    expect(kimlikler(await liste('b-admin'))).toEqual(['t-baska']);
    expect(satis.basliklar['cache-control']).toBe('no-store');
  });

  it('yanıtta `id` + TS2 alanları; `companyId` ve tip dışı alan yok', async () => {
    await kur();
    const r = await liste('ic-admin');
    const kayitlar = r.j.talepler as Array<Record<string, unknown>>;
    const orta = kayitlar.find(t => t.id === 't-orta');
    const { companyId: _cid, ...beklenen } = await talep('t-orta');
    expect(orta).toEqual({ id: 't-orta', ...beklenen });
    expect(r.metin).not.toMatch(/companyId|gizliEk/);
  });

  it('okuma düşerse 500 sabit ileti', async () => {
    const sus = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    G.__onayPatlat = 'okuma';
    const r = await liste('ic-admin');
    sus.mockRestore();
    expect([r.s, r.j]).toEqual([500, { success: false, error: 'Talepler alınamadı.' }]);
    expect(r.metin).not.toContain('GİZLİ');
  });
});

// ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
describe('genel veri yolu — `approvalRequests` yalnız okunur (C1b GY1)', () => {
  const IC = ['ic-admin', 'ic-mudur', 'ic-satis', 'ic-muhasebe', 'ic-super'];
  const HEPSI = [...IC, 'dis-bayi', 'ic-rolsuz'];
  const GENEL = '/api/db/approvalRequests';

  it('yazma ve silme HER hesapta (Yönetici ve süper yönetici dâhil) 403; kayıt değişmez', async () => {
    await talepKoy('g1');
    const once = await talep('g1');
    for (const uid of HEPSI) {
      for (const [yontem, yol, govde] of [
        ['POST', GENEL, { title: 'Uydurma' }],
        ['PUT', `${GENEL}/g1`, { status: 'approved' }],
        ['PUT', `${GENEL}/g1?merge=1`, { status: 'approved' }],
        ['PATCH', `${GENEL}/g1`, { status: 'approved' }],
        ['PATCH', `${GENEL}/g1/cas`, { field: 'status', expect: 'pending', set: { status: 'approved' } }],
        ['PATCH', `${GENEL}/g1/increment`, { field: 'amount', delta: 1 }],
        ['DELETE', `${GENEL}/g1`, undefined],
      ] as const) {
        const r = await istek(yontem, yol, belirtec(uid), govde);
        expect(r.s, `${uid} ${yontem} ${yol}`).toBe(403);
      }
    }
    expect(await talep('g1')).toEqual(once);
    expect(await talepSayisi()).toBe(1);
  });

  it('okuma yalnız Yönetici ve Müdür (ve süper yönetici)', async () => {
    await talepKoy('g1');
    const durum = async (uid: string): Promise<number> => (await istek('GET', GENEL, belirtec(uid))).s;
    expect(await durum('ic-admin')).toBe(200);
    expect(await durum('ic-mudur')).toBe(200);
    expect(await durum('ic-satis')).toBe(403);
    expect(await durum('ic-muhasebe')).toBe(403);
    expect(await durum('dis-bayi')).toBe(403);
    expect(await durum('ic-rolsuz')).toBe(403);
  });
});
