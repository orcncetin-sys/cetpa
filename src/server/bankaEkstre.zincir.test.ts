// @vitest-environment node
/**
 * bankaEkstre.zincir.test.ts — banka ekstresi içe aktarma (`POST /api/banka/ekstre-ice-aktar`) ve geri alma
 * (`DELETE /api/banka/ekstre-partisi/:parti`) uçları, GERÇEK `server.ts` + GERÇEK express zinciri (şartname «banka hareketleri
 * ekstreden» BE1 / BE4 / BE5; düzenek `stokKodGocuUygula.zincir.test.ts` ile AYNI kalıp).
 *
 * SAHTE OLANLAR (yalnız süreç dışına çıkan her şey): Firebase belirteç doğrulayıcısı, `pg` havuzu (süreç içi PGlite; sorgu
 * işlevi SQL sırasını kaydedecek ve istenince fırlatacak biçimde sarılı), pg-boss, node-cron, vite, `dotenv`, dışarı giden `fetch`.
 * Bütün veri uydurmadır.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest';
import express from 'express';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { generateSync as totpKodu } from 'otplib';
import { bankaEkstreRoutes } from './routes/bankaEkstreRoutes';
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
  g.__ekstrePg = db;
  const gunluk: string[] = [];
  g.__ekstreGunluk = gunluk;
  await db.exec(DOCS_TABLOSU_DDL);
  const q = async (text: unknown, params?: unknown[]) => {
    let sql = String(text); let p = params;
    if (text && typeof text === 'object') { const o = text as { text: string; values?: unknown[] }; sql = o.text; p = o.values; }
    const duz = sql.trim().replace(/\s+/g, ' ');
    // SQL sırası kaydı: yalnız iddia edilen ifadeler.
    if (/^(BEGIN|COMMIT|ROLLBACK)$/i.test(duz)) gunluk.push(duz.toUpperCase());
    else if (duz.includes('pg_advisory_xact_lock')) gunluk.push(`KİLİT ${String(p?.[0])}`);
    else if (/^INSERT INTO docs/i.test(duz)) {
      const coll = String(p?.[0]);
      if (coll === 'bankTransactions') {
        g.__ekstreYazim = Number(g.__ekstreYazim ?? 0) + 1;
        if (g.__ekstreYazim === g.__ekstrePatlat) throw new Error('GİZLİ-HAM-İLETİ: yazım düştü');
        gunluk.push('YAZIM');
      } else if (coll === 'auditLog') gunluk.push('DENETİM');
    } else if (/^DELETE FROM docs/i.test(duz) && duz.includes('importBatch')) gunluk.push('SİLME');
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

// ── Düzenek ────────────────────────────────────────────────────────────────────────────────────────────────────────────────
interface Pg { query: (sql: string, p?: unknown[]) => Promise<{ rows: Array<Record<string, unknown>> }> }
const G = globalThis as Record<string, unknown>;
const pg = (): Pg => G.__ekstrePg as Pg;
const gunluk = (): string[] => G.__ekstreGunluk as string[];

interface Katman { name?: string; route?: { path: unknown; methods: Record<string, boolean>; stack: Katman[] } }
let sunucu: http.Server | undefined;
let katmanlar: Katman[] = [];
let kapiNo = 0;
let yuklemeDizini = '';
let dinlemeyiBirak: () => void = () => undefined;
const gercekFetch = globalThis.fetch;

const KIRACI = 'KIRACI-A', BASKA = 'KIRACI-B';
const POST_YOLU = '/api/banka/ekstre-ice-aktar';
const PARTI_YOLU = '/api/banka/ekstre-partisi';
/** Uydurma TOTP sırrı (`ic-mfa`). */
const MFA_SIRRI = 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP';
const UUID4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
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
const belge = async (coll: string, id: string): Promise<Record<string, unknown> | null> => {
  const r = await pg().query('SELECT data FROM docs WHERE coll = $1 AND id = $2', [coll, id]);
  return r.rows.length ? r.rows[0].data as Record<string, unknown> : null;
};
const hareketler = async (): Promise<Array<Record<string, unknown>>> =>
  (await pg().query("SELECT data FROM docs WHERE coll = 'bankTransactions' ORDER BY data->>'date', (data->>'daySeq')::int, id")).rows
    .map(r => r.data as Record<string, unknown>);
const denetimler = async (): Promise<Array<Record<string, unknown>>> =>
  (await pg().query("SELECT data FROM docs WHERE coll = 'auditLog' AND data->>'action' LIKE 'Banka ekstresi%'")).rows.map(r => r.data as Record<string, unknown>);

interface Satir { tarih: string; saat?: string; tutar: number; bakiye: number; aciklama: string; referans?: string }
const satir = (ek: Partial<Satir> = {}): Satir => ({ tarih: '2026-03-02', tutar: 100, bakiye: 1100, aciklama: 'Uydurma tahsilat', ...ek });
const govde = (satirlar: Satir[], ek: Record<string, unknown> = {}): Record<string, unknown> => ({ accountId: 'hesap-1', satirlar, ...ek });
const yukle = (g: unknown, uid = 'ic-Accounting'): Promise<Yanit> => istek('POST', POST_YOLU, belirtec(uid), g);
/** Canlıdaki biçim: IIS `DELETE`'i kestiği için istemci POST + `X-Cetpa-Method` gönderir. */
const geriAl = (parti: string, uid = 'ic-Admin'): Promise<Yanit> =>
  istek('POST', `${PARTI_YOLU}/${parti}`, { ...belirtec(uid), 'X-Cetpa-Method': 'DELETE' }, {});

beforeAll(async () => {
  yuklemeDizini = fs.mkdtempSync(path.join(os.tmpdir(), 'ekstre-'));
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
  const dinleyici = (o: { coll: string; type: string; id: string; cid?: string }): void => {
    if (o.coll !== 'bankTransactions') return;
    gunluk().push(`YAYIN ${o.type} ${o.cid ?? '(etiketsiz)'} ${o.id}`);
  };
  dbEvents.on('change', dinleyici);
  dinlemeyiBirak = () => { dbEvents.off('change', dinleyici); };

  for (const [uid, role, cid] of [
    ['ic-Admin', 'Admin', KIRACI], ['ic-Accounting', 'Accounting', KIRACI], ['ic-Manager', 'Manager', KIRACI], ['ic-Sales', 'Sales', KIRACI],
    ['ic-super', 'Sales', KIRACI], ['ic-mfa', 'Accounting', KIRACI], ['b-Accounting', 'Accounting', BASKA],
  ] as const) await belgeKoy('users', uid, { email: eposta(uid), role, companyId: cid });
  await pg().query('INSERT INTO mfa_secrets (uid, secret, enabled) VALUES ($1, $2, $3)', ['ic-mfa', MFA_SIRRI, true]);
  const hesap = (ek: Record<string, unknown>): Record<string, unknown> => ({ bankName: 'Örnek Banka', currency: 'TRY', companyId: KIRACI, ...ek });
  await belgeKoy('bankAccounts', 'hesap-1', hesap({}));
  await belgeKoy('bankAccounts', 'hesap-2', hesap({ bankName: 'İkinci Örnek Banka', currency: 'USD' }));
  await belgeKoy('bankAccounts', 'hesap-b', hesap({ companyId: BASKA }));
  await belgeKoy('bankAccounts', 'hesap-etiketsiz', { bankName: 'Eski Örnek Banka', currency: 'TRY' });
  await belgeKoy('bankAccounts', 'hesap-adsiz', hesap({ bankName: '' }));
  await belgeKoy('bankAccounts', 'hesap-birimsiz', { bankName: 'Birimsiz Örnek Banka', companyId: KIRACI });
}, 240_000);

afterAll(async () => {
  dinlemeyiBirak();
  globalThis.fetch = gercekFetch;
  const s = sunucu;
  if (s) { s.closeAllConnections(); await new Promise<void>(r => s.close(() => r())); }
  if (yuklemeDizini) fs.rmSync(yuklemeDizini, { recursive: true, force: true });
}, 30_000);

beforeEach(async () => {
  if (!G.__ekstrePg) return;
  await pg().query("DELETE FROM docs WHERE coll IN ('bankTransactions', 'auditLog', 'opsLocks')");
  G.__ekstreYazim = 0;
  G.__ekstrePatlat = 0;
  gunluk().length = 0;
});

// ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
describe('kayıt, kapı ve kaynak çiti', () => {
  it('iki rota TAM bir kez kayıtlı: kimlik → MFA → koleksiyon yetkisi → işleyici', () => {
    for (const [y, yol] of [['post', POST_YOLU], ['delete', `${PARTI_YOLU}/:parti`]] as const) {
      const rota = katmanlar.filter(k => k.route?.path === yol && k.route.methods[y]);
      expect(rota, yol).toHaveLength(1);
      const adlar = rota[0].route?.stack.map(s => s.name) ?? [];
      expect(adlar, yol).toHaveLength(4);
      expect(adlar.slice(0, 2), yol).toEqual(['requireAuth', 'requireMfaVerified']);
    }
  });

  it('kaynak: ara katman sırası birebir; rota modülü server.ts içe aktarmaz; gövde ayrıştırıcı genel ayrıştırıcıdan ÖNCE', () => {
    const modul = kodSatirlari(path.join(SRC_KOK, 'server', 'routes', 'bankaEkstreRoutes.ts')).map(s => s.kod).join('\n');
    expect(modul).toContain("app.post('/api/banka/ekstre-ice-aktar', C.requireAuth, C.requireMfaVerified, C.requireCollectionAccess('bankTransactions', 'write'),");
    expect(modul).toContain("app.delete('/api/banka/ekstre-partisi/:parti', C.requireAuth, C.requireMfaVerified, C.requireCollectionAccess('bankTransactions', 'delete'),");
    expect(modul).not.toMatch(/from\s+['"][^'"]*\/server(\.js|\.ts)?['"]/);
    const s = kodSatirlari(path.join(SRC_KOK, '..', 'server.ts'));
    const tek = (desen: RegExp): number => { const n = s.filter(x => desen.test(x.kod)).map(x => x.n); expect(n, String(desen)).toHaveLength(1); return n[0]; };
    const ozel = tek(/app\.use\(EKSTRE_ICE_AKTAR_YOLU, \.\.\.bankaEkstreGovdeAyristiricisi\(\)\)/);
    const genel = tek(/app\.use\(express\.json\(\{ verify: hamGovdeYakala \}\)\)/);
    expect(ozel).toBeGreaterThan(tek(/app\.use\('\/api', apiLimiter\)/));
    expect(ozel).toBeLessThan(genel);
    expect(tek(/bankaEkstreRoutes\(app, \{/)).toBeGreaterThan(genel);
  });

  it('kimliksiz 401 (iki uç); Satış 403; iki adımlı doğrulaması açık ama doğrulanmamış oturum 403; hiçbiri yazmaz', async () => {
    expect((await istek('POST', POST_YOLU, {}, govde([satir()]))).s).toBe(401);
    expect((await istek('POST', `${PARTI_YOLU}/00000000-0000-4000-8000-000000000000`, { 'X-Cetpa-Method': 'DELETE' }, {})).s).toBe(401);
    expect((await yukle(govde([satir()]), 'ic-Sales')).s).toBe(403);
    expect((await geriAl('00000000-0000-4000-8000-000000000000', 'ic-Sales')).s).toBe(403);
    const mfa = await yukle(govde([satir()]), 'ic-mfa');
    expect([mfa.s, mfa.j.mfaRequired]).toEqual([403, true]);
    const mfaSil = await geriAl('00000000-0000-4000-8000-000000000000', 'ic-mfa');
    expect([mfaSil.s, mfaSil.j.mfaRequired]).toEqual([403, true]);
    expect(await hareketler()).toEqual([]);
  });

  it('iki adımlı doğrulamayı TAMAMLAMIŞ oturum iki uçtan da geçer', async () => {
    const giris = await istek('POST', '/api/mfa/verify', belirtec('ic-mfa'), { code: totpKodu({ secret: MFA_SIRRI }) });
    expect([giris.s, giris.j.ok], giris.metin).toEqual([200, true]);
    const cerez = String((giris.basliklar['set-cookie'] ?? [])[0] ?? '').split(';')[0];
    expect(cerez).toMatch(/^__cetpa_mfa=/);
    const basliklar = { ...belirtec('ic-mfa'), Cookie: cerez };
    const r = await istek('POST', POST_YOLU, basliklar, govde([satir()]));
    expect([r.s, r.j.eklenen], r.metin).toEqual([200, 1]);
    // `ic-mfa` Muhasebe'dir: MFA kapısını geçer, geri alma yetkisi yoktur (403'ün nedeni MFA DEĞİL).
    const sil = await istek('POST', `${PARTI_YOLU}/${String(r.j.parti)}`, { ...basliklar, 'X-Cetpa-Method': 'DELETE' }, {});
    expect([sil.s, sil.j.mfaRequired], sil.metin).toEqual([403, undefined]);
  });

  it('Muhasebe ve Yönetici yükler; Müdür yükleyemez ama geri alır; Muhasebe geri alamaz; süper yönetici geçer', async () => {
    const muh = await yukle(govde([satir()]), 'ic-Accounting');
    expect(muh.s, muh.metin).toBe(200);
    expect((await yukle(govde([satir({ bakiye: 1200 })]), 'ic-Admin')).s).toBe(200);
    expect((await yukle(govde([satir({ bakiye: 1300 })]), 'ic-Manager')).s).toBe(403);
    expect((await geriAl(String(muh.j.parti), 'ic-Accounting')).s).toBe(403);
    const mudur = await geriAl(String(muh.j.parti), 'ic-Manager');
    expect([mudur.s, mudur.j.silinen], mudur.metin).toEqual([200, 1]);
    const sup = await yukle(govde([satir({ bakiye: 1400 })]), 'ic-super');
    expect(sup.s, sup.metin).toBe(200);
    expect((await geriAl(String(sup.j.parti), 'ic-super')).s).toBe(200);
  });
});

describe('gövde doğrulaması', () => {
  const gecersiz = async (g: unknown, alan: string): Promise<Yanit> => {
    const r = await yukle(g);
    expect([r.s, r.j.success, r.j.error, r.j.alan], r.metin).toEqual([400, false, 'Ekstre gövdesi geçersiz.', alan]);
    expect(Object.keys(r.j).sort()).toEqual(['alan', 'error', 'success']);
    return r;
  };

  it('bozuk JSON 400; 4 MB üstü 413; 100 KB üstü ama 4 MB altı gövde KABUL edilir', async () => {
    const bozuk = await istek('POST', POST_YOLU, belirtec('ic-Accounting'), '{bozuk');
    expect([bozuk.s, bozuk.j.error]).toEqual([400, 'Gövde JSON olarak okunamadı.']);
    const buyuk = await istek('POST', POST_YOLU, belirtec('ic-Accounting'), `{"x":"${'a'.repeat(4 * 1024 * 1024)}"}`);
    expect([buyuk.s, buyuk.j.success], buyuk.metin).toEqual([413, false]);
    const orta = govde(Array.from({ length: 300 }, (_, i) => satir({ bakiye: 1000 + i, aciklama: 'u'.repeat(500) })));
    expect(JSON.stringify(orta).length).toBeGreaterThan(100 * 1024);
    const r = await yukle(orta);
    expect([r.s, r.j.eklenen], r.metin).toEqual([200, 300]);
  });

  it('bilinmeyen alan: dışta `alan: \'\'`, satırda `satirlar.<i>`; anahtarın adı ve değeri yanıtta yok', async () => {
    const dis = await gecersiz(govde([satir()], { gizliAnahtar: 'GİZLİ-DEĞER' }), '');
    const ic = await gecersiz(govde([satir(), { ...satir(), gizliAnahtar: 'GİZLİ-DEĞER' } as Satir]), 'satirlar.1');
    for (const r of [dis, ic]) expect(r.metin).not.toMatch(/gizliAnahtar|GİZLİ/);
    // İstemciden hesap adı / para birimi ALINMAZ: bilinmeyen alandır.
    await gecersiz(govde([satir()], { currency: 'USD' }), '');
    await gecersiz(govde([satir()], { accountName: 'Başka Banka' }), '');
  });

  it('tutar 0 / 0,004 / üç ondalık / 1e12 reddedilir; `alan` yolu satırı ve sütunu söyler; değer yankılanmaz', async () => {
    for (const tutar of [0, 0.004, 1.005, 1e12, -1e12]) await gecersiz(govde([satir({ tutar })]), 'satirlar.0.tutar');
    await gecersiz(govde([satir({ bakiye: 1.005 })]), 'satirlar.0.bakiye');
    await gecersiz(govde([satir({ bakiye: 1e12 })]), 'satirlar.0.bakiye');
    const r = await gecersiz(govde([satir(), satir(), satir(), satir({ tutar: 987654.321 })]), 'satirlar.3.tutar');
    expect(r.metin).not.toContain('987654');
    expect(await hareketler()).toEqual([]);
  });

  it('metin alanlarında NUL ya da eşi olmayan vekil 400 (`alan` yoluyla); tam emoji kabul', async () => {
    for (const bozuk of ['a\u0000b', 'a\uD83D', 'a\uDE00', '\uD83Da']) {
      await gecersiz(govde([satir({ aciklama: bozuk })]), 'satirlar.0.aciklama');
      await gecersiz(govde([satir({ referans: bozuk })]), 'satirlar.0.referans');
      for (const alan of ['dosyaAdi', 'costCenterId', 'costCenterName']) await gecersiz(govde([satir()], { [alan]: bozuk }), alan);
    }
    expect(gunluk()).toEqual([]);
    const r = await yukle(govde([satir({ aciklama: 'tam 😀', referans: '😀' })], { dosyaAdi: '😀.csv' }));
    expect([r.s, r.j.eklenen], r.metin).toEqual([200, 1]);
  });

  it('tarih takvimde olmalı, saat aralıkta, metin sınırları ve eksik alanlar', async () => {
    for (const tarih of ['2026-02-30', '02.03.2026', '2026-3-2']) await gecersiz(govde([satir({ tarih })]), 'satirlar.0.tarih');
    for (const saat of ['24:00', '12:60', '9:05']) await gecersiz(govde([satir({ saat })]), 'satirlar.0.saat');
    await gecersiz(govde([satir({ aciklama: 'a'.repeat(501) })]), 'satirlar.0.aciklama');
    await gecersiz(govde([satir({ referans: 'r'.repeat(201) })]), 'satirlar.0.referans');
    await gecersiz(govde([{ tarih: '2026-03-02', tutar: 1, aciklama: '' } as unknown as Satir]), 'satirlar.0.bakiye');
    await gecersiz(govde([satir()], { accountId: '' }), 'accountId');
    await gecersiz(govde([satir()], { accountId: 'a'.repeat(201) }), 'accountId');
    await gecersiz(govde([satir()], { dosyaAdi: 'd'.repeat(201) }), 'dosyaAdi');
    await gecersiz(govde([satir()], { costCenterId: 'm'.repeat(201) }), 'costCenterId');
    await gecersiz(govde([satir()], { costCenterName: 'm'.repeat(201) }), 'costCenterName');
    await gecersiz(govde([]), 'satirlar');
  });

  it('büyük ama geçerli tutarlar KABUL edilir; 5.000 satır üstü 400', async () => {
    const r = await yukle(govde([satir({ tutar: 139666286.23, bakiye: 999999999999.99 }), satir({ tutar: -999999999999.99, bakiye: 0 })]));
    expect([r.s, r.j.eklenen], r.metin).toEqual([200, 2]);
    await gecersiz(govde(Array.from({ length: 5001 }, (_, i) => satir({ bakiye: i }))), 'satirlar');
  });
});

describe('hesap', () => {
  it.each([
    ['yok-boyle', 404, 'Banka hesabı bulunamadı.'],
    ['hesap-b', 404, 'Banka hesabı bulunamadı.'],
    ['hesap-adsiz', 422, 'Banka hesabının adı yok. Banka & Kasa\'dan hesabı düzenleyin.'],
    ['hesap-birimsiz', 422, 'Banka hesabının para birimi yok. Banka & Kasa\'dan hesabı düzenleyin.'],
  ])('%s → %i', async (accountId, durum, ileti) => {
    const r = await yukle(govde([satir()], { accountId }));
    expect([r.s, r.j.success, r.j.error], r.metin).toEqual([durum, false, ileti]);
    expect(await hareketler()).toEqual([]);
    expect(gunluk()).toEqual([]);
  });
});

describe('yazılan belge, denetim ve yayın', () => {
  it('ad ve para birimi HESAPTAN; kiracı damgası; kimlik sayaçlı özet; daySeq gün içinde 0\'dan; time yalnız geldiyse', async () => {
    const r = await yukle(govde([
      satir({ saat: '09:15', tutar: -40.5, bakiye: 959.5, referans: 'UYD-1' }),
      satir({ tarih: '2026-03-03', tutar: 10, bakiye: 969.5 }),
      satir({ tutar: 100, bakiye: 1100 }),
    ], { accountId: 'hesap-2', dosyaAdi: 'ornek-ekstre.csv', costCenterId: 'mm-1', costCenterName: 'Örnek Merkez' }));
    expect(r.s, r.metin).toBe(200);
    expect(r.basliklar['cache-control']).toBe('no-store');
    expect(r.j).toEqual({ success: true, eklenen: 3, zatenVar: 0, parti: r.j.parti, ilkTarih: '2026-03-02', sonTarih: '2026-03-03' });
    const parti = String(r.j.parti);
    expect(parti).toMatch(UUID4);
    const kimlik = 'ekstre-' + createHash('sha256').update(`${KIRACI}|hesap-2|2026-03-02|-4050|95950|0`).digest('hex').slice(0, 40);
    const d = await belge('bankTransactions', kimlik);
    expect(d).toEqual({
      id: kimlik, accountId: 'hesap-2', accountName: 'İkinci Örnek Banka', date: '2026-03-02', time: '09:15', description: 'Uydurma tahsilat',
      amount: -40.5, type: 'debit', balance: 959.5, currency: 'USD', reference: 'UYD-1', costCenterId: 'mm-1', costCenterName: 'Örnek Merkez',
      source: 'import', daySeq: 0, importBatch: parti, importFile: 'ornek-ekstre.csv', companyId: KIRACI, createdAt: d?.createdAt,
    });
    expect(String(d?.createdAt)).toBe(new Date(String(d?.createdAt)).toISOString());
    const hepsi = await hareketler();
    expect(hepsi.map(h => [h.date, h.daySeq, h.type, 'time' in h])).toEqual([
      ['2026-03-02', 0, 'debit', true], ['2026-03-02', 1, 'credit', false], ['2026-03-03', 0, 'credit', false],
    ]);
  });

  it('dosya adı ve maliyet merkezi verilmezse: `importFile` alanı yok, öbürleri boş dizge', async () => {
    await yukle(govde([satir()]));
    const [h] = await hareketler();
    expect('importFile' in h).toBe(false);
    expect([h.reference, h.costCenterId, h.costCenterName]).toEqual(['', '', '']);
  });

  it.each(['', '   '])('boş dosya adı «%s»: `importFile` alanı HİÇ yazılmaz', async dosyaAdi => {
    const r = await yukle(govde([satir()], { dosyaAdi }));
    expect(r.s, r.metin).toBe(200);
    const [h] = await hareketler();
    expect('importFile' in h).toBe(false);
  });

  it('tek işlem ve sıra: BEGIN → danışma kilidi → yazımlar → COMMIT → yayın; denetim COMMIT\'ten sonra, tek, tutar / açıklama taşımaz', async () => {
    const r = await yukle(govde([satir({ tutar: 4321.09, aciklama: 'GİZLİ-AÇIKLAMA' }), satir({ bakiye: 1200 })]));
    expect(r.s, r.metin).toBe(200);
    const g = gunluk();
    expect(g.slice(0, 5)).toEqual(['BEGIN', `KİLİT banka-ekstre:${KIRACI}:hesap-1`, 'YAZIM', 'YAZIM', 'COMMIT']);
    expect(g.slice(5).filter(x => x.startsWith(`YAYIN set ${KIRACI} ekstre-`))).toHaveLength(2);
    expect(g.filter(x => x === 'DENETİM')).toHaveLength(1);
    expect(g.indexOf('DENETİM')).toBeGreaterThan(g.indexOf('COMMIT'));
    const d = await denetimler();
    expect(d).toHaveLength(1);
    expect(d[0]).toMatchObject({ action: 'Banka ekstresi içe aktarıldı', userId: 'ic-Accounting', companyId: KIRACI });
    const ayrinti = String(d[0].details);
    for (const parca of ['Örnek Banka', '2 eklendi', '0 zaten vardı', '2026-03-02', String(r.j.parti)]) expect(ayrinti).toContain(parca);
    expect(JSON.stringify(d[0])).not.toMatch(/GİZLİ|4321/);
  });

  it('yayın yalnız EKLENEN belgeler için', async () => {
    await yukle(govde([satir()]));
    gunluk().length = 0;
    const r = await yukle(govde([satir(), satir({ bakiye: 1500 })]));
    expect([r.j.eklenen, r.j.zatenVar]).toEqual([1, 1]);
    expect(gunluk().filter(x => x.startsWith('YAYIN'))).toHaveLength(1);
  });

  it('yazım ortasında hata: ROLLBACK, hiçbir belge kalmaz, yayın ve denetim YOK, 500 ve ham ileti yok', async () => {
    G.__ekstrePatlat = 3;
    const r = await yukle(govde([satir(), satir({ bakiye: 1200 }), satir({ bakiye: 1300 }), satir({ bakiye: 1400 })]));
    expect([r.s, r.j], r.metin).toEqual([500, { success: false, error: 'Ekstre içe aktarılamadı.' }]);
    expect(gunluk()).toContain('ROLLBACK');
    expect(gunluk()).not.toContain('COMMIT');
    expect(gunluk().filter(x => x.startsWith('YAYIN') || x === 'DENETİM')).toEqual([]);
    expect(await hareketler()).toEqual([]);
    expect(await denetimler()).toEqual([]);
  });

  it('bakım kilidi varken 423 (iki uç); yazım ve silme yok', async () => {
    const ilk = await yukle(govde([satir()]));
    await belgeKoy('opsLocks', 'bakim', { aciklama: 'sinama-bakimi', baslangic: '2026-11-06T00:00:00.000Z' });
    const ileti = 'Bakım kilidi: sinama-bakimi (2026-11-06T00:00:00.000Z) — veri bakımı bitince tekrar deneyin.';
    const y = await yukle(govde([satir({ bakiye: 1500 })]));
    expect([y.s, y.j.success, y.j.error], y.metin).toEqual([423, false, ileti]);
    const sil = await geriAl(String(ilk.j.parti));
    expect([sil.s, sil.j.success, sil.j.error], sil.metin).toEqual([423, false, ileti]);
    expect(await hareketler()).toHaveLength(1);
  });
});

describe('yinelenebilirlik (sayaçlı kimlik)', () => {
  const sayilar = async (g: unknown, uid?: string): Promise<[unknown, unknown]> => {
    const r = await yukle(g, uid);
    expect(r.s, r.metin).toBe(200);
    return [r.j.eklenen, r.j.zatenVar];
  };

  it('aynı gövde iki kez: ikincide hiçbir satır eklenmez ve ilk parti kimliği korunur', async () => {
    const g = govde([satir(), satir({ bakiye: 1200 })]);
    expect(await sayilar(g)).toEqual([2, 0]);
    const once = await hareketler();
    expect(await sayilar(g)).toEqual([0, 2]);
    expect(await hareketler()).toEqual(once);
  });

  it('gün içinde meşru yinelenen satır: üç kez → üç belge; iki kez → yeni yok; dört kez → bir yeni', async () => {
    const x = (adet: number): Record<string, unknown> => govde(Array.from({ length: adet }, () => satir()));
    expect(await sayilar(x(3))).toEqual([3, 0]);
    expect(await sayilar(x(2))).toEqual([0, 2]);
    expect(await sayilar(x(4))).toEqual([1, 3]);
    expect(await hareketler()).toHaveLength(4);
  });

  it('açıklama kimliğe girmez; hesap kimliğe girer', async () => {
    expect(await sayilar(govde([satir()]))).toEqual([1, 0]);
    expect(await sayilar(govde([satir({ aciklama: 'Başka açıklama' })]))).toEqual([0, 1]);
    expect(await sayilar(govde([satir()], { accountId: 'hesap-2' }))).toEqual([1, 0]);
  });

  it('kiracı kimliğe girer: iki kiracının da gördüğü ETİKETSİZ hesaba aynı gövde ikisinde de eklenir', async () => {
    const g = govde([satir()], { accountId: 'hesap-etiketsiz' });
    expect(await sayilar(g, 'ic-Accounting')).toEqual([1, 0]);
    expect(await sayilar(g, 'b-Accounting')).toEqual([1, 0]);
    expect((await hareketler()).map(h => h.companyId).sort()).toEqual([KIRACI, BASKA]);
  });
});

describe('geri alma', () => {
  it('tünellenmiş istek yalnız o partinin, o kiracının, `source: import` belgelerini siler; tek denetim; yayın COMMIT\'ten sonra ve etiketli', async () => {
    const ilk = await yukle(govde([satir(), satir({ bakiye: 1200 })]));
    const ikinci = await yukle(govde([satir({ bakiye: 1300 })]));
    const parti = String(ilk.j.parti);
    await belgeKoy('bankTransactions', 'yabanci', { source: 'import', importBatch: parti, companyId: BASKA });
    await belgeKoy('bankTransactions', 'etiketsiz', { source: 'import', importBatch: parti });
    await belgeKoy('bankTransactions', 'elle', { source: 'manual', importBatch: parti, companyId: KIRACI });
    await pg().query("DELETE FROM docs WHERE coll = 'auditLog'");
    gunluk().length = 0;
    const r = await geriAl(parti);
    expect([r.s, r.j], r.metin).toEqual([200, { success: true, silinen: 2 }]);
    expect(r.basliklar['cache-control']).toBe('no-store');
    const kalan = (await pg().query("SELECT id FROM docs WHERE coll = 'bankTransactions'")).rows.map(x => String(x.id));
    expect(kalan).toHaveLength(4);
    for (const id of ['yabanci', 'etiketsiz', 'elle']) expect(kalan).toContain(id);
    expect((await hareketler()).some(h => h.importBatch === ikinci.j.parti)).toBe(true);
    const g = gunluk();
    expect(g.slice(0, 3)).toEqual(['BEGIN', 'SİLME', 'COMMIT']);
    expect(g.slice(3).filter(x => x.startsWith(`YAYIN delete ${KIRACI} ekstre-`))).toHaveLength(2);
    expect(g.filter(x => x === 'DENETİM')).toHaveLength(1);
    const d = await denetimler();
    expect(d).toHaveLength(1);
    expect(d[0]).toMatchObject({ action: 'Banka ekstresi yüklemesi geri alındı', userId: 'ic-Admin', companyId: KIRACI });
    expect(String(d[0].details)).toContain('2 satır');
    expect(String(d[0].details)).toContain(parti);
    // İkinci geri alma: silinecek satır yok, yine 200; aynı dosya yeniden yüklenebilir.
    expect((await geriAl(parti)).j).toEqual({ success: true, silinen: 0 });
    const yeniden = await yukle(govde([satir(), satir({ bakiye: 1200 })]));
    expect(yeniden.j.eklenen).toBe(2);
  });

  it('düz `DELETE` de aynı rotaya düşer', async () => {
    const ilk = await yukle(govde([satir()]));
    const r = await istek('DELETE', `${PARTI_YOLU}/${String(ilk.j.parti)}`, belirtec('ic-Admin'));
    expect([r.s, r.j.silinen], r.metin).toEqual([200, 1]);
  });

  it.each(['abc', '00000000-0000-1000-8000-000000000000', 'AAAAAAAA-0000-4000-8000-000000000000'])('biçim dışı parti «%s» → 400, işlem açılmaz', async parti => {
    const r = await geriAl(parti);
    expect([r.s, r.j.success, r.j.error], r.metin).toEqual([400, false, 'Geçersiz yükleme kimliği.']);
    expect(gunluk()).toEqual([]);
  });
});

describe('BE1: parti alanları `/api/db`\'den yazılamaz (sunucu türetilen)', () => {
  it('POST ile düşer; PATCH ile eklenemez, değiştirilemez, silinemez', async () => {
    const ekle = await istek('POST', '/api/db/bankTransactions', belirtec('ic-Accounting'),
      { description: 'elle', amount: 5, importBatch: 'sahte', importFile: 'sahte.csv', daySeq: 7 });
    expect(ekle.s, ekle.metin).toBeLessThan(300);
    const elle = (await hareketler()).find(h => h.description === 'elle');
    expect(elle).toBeDefined();
    for (const alan of ['importBatch', 'importFile', 'daySeq']) expect(elle).not.toHaveProperty(alan);

    const ilk = await yukle(govde([satir()], { dosyaAdi: 'ornek.csv' }));
    const id = String((await hareketler()).find(h => h.source === 'import')?.id);
    const yama = await istek('PATCH', `/api/db/bankTransactions/${id}`, belirtec('ic-Accounting'),
      { description: 'yeni', importBatch: 'sahte', importFile: null, daySeq: 9 });
    expect(yama.s, yama.metin).toBeLessThan(300);
    expect(await belge('bankTransactions', id)).toMatchObject({ description: 'yeni', importBatch: ilk.j.parti, importFile: 'ornek.csv', daySeq: 0 });
  });
});

describe('BE1: `/api/db` PUT ile de yazılamaz', () => {
  it.each(['', '?merge=1'])('PUT%s: parti alanları sessizce düşer, önceki değer kalır', async sorgu => {
    const ilk = await yukle(govde([satir()], { dosyaAdi: 'ornek.csv' }));
    const id = String((await hareketler())[0].id);
    const once = await belge('bankTransactions', id);
    const r = await istek('PUT', `/api/db/bankTransactions/${id}${sorgu}`, belirtec('ic-Accounting'),
      { ...once, description: 'yeni', importBatch: 'sahte', importFile: 'sahte.csv', daySeq: 9 });
    expect(r.s, r.metin).toBeLessThan(300);
    expect(await belge('bankTransactions', id)).toMatchObject({ description: 'yeni', importBatch: ilk.j.parti, importFile: 'ornek.csv', daySeq: 0 });
    // Olmayan belgeye PUT: alanlar hiç doğmaz.
    const yeni = await istek('PUT', `/api/db/bankTransactions/elle-1${sorgu}`, belirtec('ic-Accounting'),
      { description: 'elle', amount: 5, importBatch: 'sahte', importFile: 'sahte.csv', daySeq: 7 });
    expect(yeni.s, yeni.metin).toBeLessThan(300);
    const elle = await belge('bankTransactions', 'elle-1');
    expect(elle).toMatchObject({ description: 'elle' });
    for (const alan of ['importBatch', 'importFile', 'daySeq']) expect(elle).not.toHaveProperty(alan);
  });
});

describe('denetim kaydı yazılamazsa', () => {
  it('iki uç da yine 200 döner', async () => {
    const app = express();
    const gec: express.RequestHandler = (_q, _s, n) => n();
    const sorgu = async (sql: string) => ({ rows: /^(INSERT|DELETE)/.test(sql) ? [{ id: 'x', data: {} }] : [] });
    const denetim = vi.fn(async () => { throw new Error('denetim düştü'); });
    const uyari = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    app.use(express.json());
    bankaEkstreRoutes(app, {
      getPgPool: () => ({ query: sorgu, connect: async () => ({ query: sorgu, release: () => undefined }) }),
      requireAuth: gec, requireMfaVerified: gec, requireCollectionAccess: () => gec,
      reqCompanyId: async () => KIRACI, reqActor: () => ({ uid: 'u', email: '' }),
      sahipliDoc: async () => ({ bankName: 'Örnek Banka', currency: 'TRY' }),
      writeAuditLog: denetim, broadcastDocChange: () => undefined,
    });
    const s = app.listen(0, '127.0.0.1');
    await new Promise<void>(r => s.once('listening', () => r()));
    const kapi = (s.address() as AddressInfo).port;
    try {
      const y = await istek('POST', POST_YOLU, {}, govde([satir()]), kapi);
      expect([y.s, y.j.success, y.j.eklenen], y.metin).toEqual([200, true, 1]);
      const sil = await istek('DELETE', `${PARTI_YOLU}/00000000-0000-4000-8000-000000000000`, {}, undefined, kapi);
      expect([sil.s, sil.j], sil.metin).toEqual([200, { success: true, silinen: 1 }]);
      expect(denetim).toHaveBeenCalledTimes(2);
    } finally {
      uyari.mockRestore();
      s.closeAllConnections();
      await new Promise<void>(r => s.close(() => r()));
    }
  });
});

describe('veritabanı havuzu yokken', () => {
  it('iki uç da 503 «Veritabanı yok.»', async () => {
    const app = express();
    const gec: express.RequestHandler = (_q, _s, n) => n();
    app.use(express.json());
    bankaEkstreRoutes(app, {
      getPgPool: () => null, requireAuth: gec, requireMfaVerified: gec, requireCollectionAccess: () => gec,
      reqCompanyId: async () => KIRACI, reqActor: () => ({ uid: 'u', email: '' }), sahipliDoc: async () => null,
      writeAuditLog: async () => undefined, broadcastDocChange: () => undefined,
    });
    const s = app.listen(0, '127.0.0.1');
    await new Promise<void>(r => s.once('listening', () => r()));
    const kapi = (s.address() as AddressInfo).port;
    try {
      for (const [y, yol] of [['POST', POST_YOLU], ['DELETE', `${PARTI_YOLU}/00000000-0000-4000-8000-000000000000`]] as const) {
        const r = await istek(y, yol, {}, govde([satir()]), kapi);
        expect([r.s, r.j], yol).toEqual([503, { success: false, error: 'Veritabanı yok.' }]);
      }
    } finally {
      s.closeAllConnections();
      await new Promise<void>(r => s.close(() => r()));
    }
  });
});
