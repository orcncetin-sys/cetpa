// @vitest-environment node
/**
 * dogrulamaKodu.zincir.test.ts — iki adımlı doğrulama kodunun üç uçtaki (kayıt doğrulama, giriş doğrulama, kapatma) davranışı,
 * GERÇEK `server.ts` + GERÇEK express zinciriyle. Düzenek `mfaCerezi.zincir.test.ts` ile aynı kalıptır (sahte olanlar: Firebase
 * belirteç doğrulayıcısı, `pg` havuzu = süreç içi PGlite, pg-boss, node-cron, vite, dotenv, dışarı giden fetch); ek olarak `pg`
 * taklidinde beklenen bir sorgu kancası vardır. Saat: yalnız `Date` sahtedir ve adımın ortasında durur. Her vaka AYRI kullanıcı
 * kullanır (hata sayacı ve kullanılan adım kaydı kullanıcı başınadır). Gizli anahtarlar uydurmadır; canlıya, Firebase'e, Mikro'ya
 * istek YOK.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from 'vitest';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { generateSync } from 'otplib';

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
  g.__dogrulamaKoduPg = db;
  const q = async (text: unknown, params?: unknown[]) => {
    let sql = String(text); let p = params;
    if (text && typeof text === 'object') { const o = text as { text: string; values?: unknown[] }; sql = o.text; p = o.values; }
    // Sınama kancası: sorgu koşmadan ÖNCE beklenir; bekletme ve düşürme bununla yapılır.
    await (g.__dogrulamaKoduKanca as ((sql: string) => Promise<void>) | undefined)?.(sql);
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
const pg = (): Pg => G.__dogrulamaKoduPg as Pg;

let sunucu: http.Server | undefined;
let kapiNo = 0;
let yuklemeDizini = '';
const gercekFetch = globalThis.fetch;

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

const KIRACI = 'CETPA';
const SIR = 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP';
const GECERSIZ_ILETI = 'Kod hatalı veya süresi doldu.';
const KAPATMA_ILETISI = 'Kod hatalı.';

/** `fark`: şimdiki adıma göre kaç 30 saniyelik adım (eksi = önceki). */
const kod = (sir: string, fark = 0): string => generateSync({ secret: sir, epoch: Math.floor(Date.now() / 1000) + fark * 30 });

type Basliklar = Record<string, string>;
async function kullanici(uid: string, rol = 'Sales'): Promise<Basliklar> {
  const eposta = `${uid}@example.test`;
  await pg().query('INSERT INTO docs (coll, id, data) VALUES ($1, $2, $3::jsonb)', ['users', uid, JSON.stringify({ email: eposta, role: rol, companyId: KIRACI })]);
  return { Authorization: `Bearer ${uid}|${eposta}|1` };
}
/** Kullanıcı + doğrulama kaydı (`acik = false`: kayıt beklemede). */
async function mfaKullanicisi(uid: string, acik = true): Promise<Basliklar> {
  const b = await kullanici(uid);
  await pg().query('INSERT INTO mfa_secrets (uid, secret, enabled) VALUES ($1, $2, $3)', [uid, SIR, acik]);
  return b;
}
const kayit = async (uid: string): Promise<unknown> =>
  (await pg().query('SELECT secret, enabled FROM mfa_secrets WHERE uid = $1', [uid])).rows[0];

const kayitDogrula = (b: Basliklar, code: string): Promise<Yanit> => istek('POST', '/api/mfa/enroll/verify', b, { code });
const giris = (b: Basliklar, code: string): Promise<Yanit> => istek('POST', '/api/mfa/verify', b, { code });
const kapat = (b: Basliklar, code: string): Promise<Yanit> => istek('POST', '/api/mfa/disable', b, { code });
const ozet = (r: Yanit): unknown[] => [r.s, r.j.error];
/** Aynı isteği `n` kez yollar; yanıtların durum kodları. */
async function tekrarla(n: number, f: () => Promise<Yanit>): Promise<number[]> {
  const durumlar: number[] = [];
  for (let i = 0; i < n; i++) durumlar.push((await f()).s);
  return durumlar;
}
const BES_RET = [400, 400, 400, 400, 400];

const kanca = (f: ((sql: string) => Promise<void>) | undefined): void => { G.__dogrulamaKoduKanca = f; };
/** `parca` içeren İLK sorguyu `birak` / `dusur` çağrılana dek bekletir; `vardi` sorgu oraya gelince çözülür. */
function kapi(parca: string): { vardi: Promise<void>; birak: () => void; dusur: () => void } {
  let geldi!: () => void; let birak!: () => void; let dusur!: () => void;
  const vardi = new Promise<void>(r => { geldi = r; });
  const soz = new Promise<void>((coz, reddet) => { birak = () => coz(); dusur = () => reddet(new Error('sınama: sorgu düşürüldü')); });
  let kullanildi = false;
  kanca(async sql => {
    if (kullanildi || !sql.includes(parca)) return;
    kullanildi = true;
    geldi();
    await soz;
  });
  return { vardi, birak, dusur };
}
/** İstek kapıdaki sorguya varmalı; varmadan yanıtlanırsa vaka beklemeden düşer. */
async function kapiyaVardi(vardi: Promise<void>, yanit: Promise<Yanit>): Promise<void> {
  expect(await Promise.race([vardi.then(() => 'kapıda'), yanit.then(r => `yanıt ${r.s}`)])).toBe('kapıda');
}
/** `parca` içeren sorguyu BİR kez düşürür. */
function birKezDusur(parca: string): void {
  let dustu = false;
  kanca(async sql => {
    if (dustu || !sql.includes(parca)) return;
    dustu = true;
    throw new Error('sınama: sorgu düşürüldü');
  });
}
const GUNCELLEME = 'UPDATE mfa_secrets SET enabled = true';
const SILME = 'DELETE FROM mfa_secrets';

beforeAll(async () => {
  yuklemeDizini = fs.mkdtempSync(path.join(os.tmpdir(), 'dogrulama-kodu-'));
  process.env.PORT = '0';
  process.env.NODE_ENV = 'test';
  process.env.DATABASE_URL = 'postgres://sinama/yok';
  process.env.UPLOAD_DIR = yuklemeDizini;
  for (const ad of Object.keys(process.env)) {
    if (/^(STRIPE|RESEND|LUCA|SHOPIFY|SMTP|GEMINI|ANTHROPIC|MIKRO|IYZICO|TRENDYOL|HEPSIBURADA|DHL|UPS|FEDEX|YURTICI|MNG|ARAS|WHATSAPP|FIREBASE|GOOGLE_APPLICATION|OPS_|SERVER_TENANT_)/.test(ad)) delete process.env[ad];
  }
  process.env.SESSION_TOKEN_SECRET = 'uydurma-zincir-oturum-sirri';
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
}, 240_000);

afterAll(async () => {
  globalThis.fetch = gercekFetch;
  const s = sunucu;
  if (s) { s.closeAllConnections(); await new Promise<void>(r => s.close(() => r())); }
  if (yuklemeDizini) fs.rmSync(yuklemeDizini, { recursive: true, force: true });
}, 30_000);

// Sahte saat açıkken `bekle` (gerçek saate dayanır) KULLANILMAZ.
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(Math.floor(Date.now() / 30_000) * 30_000 + 15_000);
});
afterEach(() => { kanca(undefined); vi.useRealTimers(); });

// ── Sınamalar ──────────────────────────────────────────────────────────────────────────────────────────────────────────────
describe('kabul edilen adımlar', () => {
  it('önceki adımın koduyla giriş 200 ve çerez verilir', async () => {
    const b = await mfaKullanicisi('adim-onceki');
    const r = await giris(b, kod(SIR, -1));
    expect([r.s, r.j.ok], r.metin).toEqual([200, true]);
    expect(String((r.basliklar['set-cookie'] ?? [])[0])).toMatch(/^__cetpa_mfa=/);
  });

  it('iki önceki adımın kodu: 5 istek 400, 6. istek 429', async () => {
    const b = await mfaKullanicisi('adim-iki-onceki');
    const eski = kod(SIR, -2);
    expect(await tekrarla(5, () => giris(b, eski))).toEqual(BES_RET);
    expect((await giris(b, eski)).s).toBe(429);
  });

  it('önceki adımın koduyla girişten sonra şimdiki adımın kodu da 200', async () => {
    const b = await mfaKullanicisi('adim-ilerler');
    expect((await giris(b, kod(SIR, -1))).s).toBe(200);
    expect((await giris(b, kod(SIR))).s).toBe(200);
  });

  it('şimdiki adımın koduyla girişten sonra önceki adımın kodu 400', async () => {
    const b = await mfaKullanicisi('adim-geri-donmez');
    expect((await giris(b, kod(SIR))).s).toBe(200);
    expect(ozet(await giris(b, kod(SIR, -1)))).toEqual([400, GECERSIZ_ILETI]);
  });
});

describe('hata sayacı', () => {
  it('başarılı giriş sayacı sıfırlar: 4 hata + başarı + 5 hata 400, sonraki istek 429', async () => {
    const b = await mfaKullanicisi('sayac-sifirlanir');
    const eski = kod(SIR, -2);
    expect(await tekrarla(4, () => giris(b, eski))).toEqual([400, 400, 400, 400]);
    expect((await giris(b, kod(SIR))).s).toBe(200);
    expect(await tekrarla(5, () => giris(b, eski))).toEqual(BES_RET);
    expect((await giris(b, eski)).s).toBe(429);
  });
});

describe('kullanılmış kod', () => {
  it('başarılı girişten sonra AYNI kod 6 kez 400: hata sayacı artmaz, kilit kurulmaz', async () => {
    const b = await mfaKullanicisi('tekrar-giris');
    const k = kod(SIR);
    expect((await giris(b, k)).s).toBe(200);
    expect(await tekrarla(5, () => giris(b, k))).toEqual(BES_RET);
    expect(ozet(await giris(b, k))).toEqual([400, GECERSIZ_ILETI]);
  });

  it('kullanılmış kodun reddi hata sayacını sıfırlamaz', async () => {
    const b = await mfaKullanicisi('tekrar-sayac');
    const k = kod(SIR);
    expect((await giris(b, k)).s).toBe(200);
    expect(await tekrarla(4, () => giris(b, kod(SIR, -2)))).toEqual([400, 400, 400, 400]);
    expect((await giris(b, k)).s).toBe(400);
    expect((await giris(b, kod(SIR, -2))).s).toBe(400);       // beşinci hata: kilit kurulur
    expect((await giris(b, k)).s).toBe(429);
  });

  it('girişte kullanılan kod aynı adımda kapatmada da 400; kayıt durur', async () => {
    const b = await mfaKullanicisi('ortak-kapatma');
    const k = kod(SIR);
    expect((await giris(b, k)).s).toBe(200);
    expect(ozet(await kapat(b, k))).toEqual([400, KAPATMA_ILETISI]);
    expect(await kayit('ortak-kapatma')).toEqual({ secret: SIR, enabled: true });
  });

  it('kayıt doğrulamada kullanılan kod girişte 400', async () => {
    const b = await mfaKullanicisi('ortak-kayit', false);
    const k = kod(SIR);
    expect((await kayitDogrula(b, k)).s).toBe(200);
    expect(ozet(await giris(b, k))).toEqual([400, GECERSIZ_ILETI]);
  });

  it('cihaz değiştirme: YENİ anahtarın aynı adımdaki kodu 200', async () => {
    const b = await mfaKullanicisi('yeni-cihaz');
    const ilk = await giris(b, kod(SIR));
    expect(ilk.s).toBe(200);
    const cerez = String((ilk.basliklar['set-cookie'] ?? [])[0] ?? '').split(';')[0];
    const basla = await istek('POST', '/api/mfa/enroll/start', { ...b, Cookie: cerez }, {});
    expect(basla.s).toBe(200);
    const yeni = String(basla.j.secretKey);
    expect((await kayitDogrula(b, kod(yeni))).s).toBe(200);
  });

  it('Yönetici sıfırlamasından sonra YENİ anahtarın aynı adımdaki kodu 200', async () => {
    const yonetici = await kullanici('sifirlayan-yonetici', 'Admin');
    const b = await mfaKullanicisi('sifirlanan');
    expect((await giris(b, kod(SIR))).s).toBe(200);
    const sifirla = await istek('POST', '/api/admin/users/sifirlanan/mfa-sifirla', yonetici, {});
    expect(sifirla.s, sifirla.metin).toBe(200);
    const basla = await istek('POST', '/api/mfa/enroll/start', b, {});
    expect(basla.s).toBe(200);
    expect((await kayitDogrula(b, kod(String(basla.j.secretKey)))).s).toBe(200);
  });
});

describe('biçimsiz kod', () => {
  const uclar: Array<[string, string, boolean, (b: Basliklar, code: string) => Promise<Yanit>, string]> = [
    ['kayıt doğrulama', 'bicim-kayit', false, kayitDogrula, GECERSIZ_ILETI],
    ['giriş', 'bicim-giris', true, giris, GECERSIZ_ILETI],
    ['kapatma', 'bicim-kapatma', true, kapat, KAPATMA_ILETISI],
  ];
  it.each(uclar)('%s: 400 döner ve hata sayacını artırır', async (_ad, uid, acik, uc, ileti) => {
    const b = await mfaKullanicisi(uid, acik);
    for (const bozuk of ['', '12345', '1234567', 'abcdef', '12 456']) expect([bozuk, ...ozet(await uc(b, bozuk))]).toEqual([bozuk, 400, ileti]);
    expect((await uc(b, kod(SIR))).s).toBe(429);
  });
});

describe('veritabanı işi hata verirse kod yanmaz', () => {
  it('kayıt doğrulama: güncelleme düşer → 500; aynı kodla yeniden istek 200', async () => {
    const b = await mfaKullanicisi('dusen-kayit', false);
    const k = kod(SIR);
    birKezDusur(GUNCELLEME);
    expect((await kayitDogrula(b, k)).s).toBe(500);
    expect((await kayitDogrula(b, k)).s).toBe(200);
  });

  it('kapatma: silme düşer → 500; aynı kodla yeniden istek 200', async () => {
    const b = await mfaKullanicisi('dusen-kapatma');
    const k = kod(SIR);
    birKezDusur(SILME);
    expect((await kapat(b, k)).s).toBe(500);
    expect((await kapat(b, k)).s).toBe(200);
    expect(await kayit('dusen-kapatma')).toBeUndefined();
  });

  it('geri koyma ÖNCEKİ kaydı geri getirir (kaydı silmez)', async () => {
    const b = await mfaKullanicisi('dusen-onceki');
    const onceki = kod(SIR, -1);
    expect((await giris(b, onceki)).s).toBe(200);
    birKezDusur(SILME);
    expect((await kapat(b, kod(SIR))).s).toBe(500);
    expect((await giris(b, onceki)).s).toBe(400);
  });
});

describe('eşzamanlı istekler', () => {
  it.each([
    ['kayıt doğrulama', 'es-kayit', false, kayitDogrula, GUNCELLEME],
    ['kapatma', 'es-kapatma', true, kapat, SILME],
  ] as const)('%s: aynı kodlu iki istekten yalnız biri geçer', async (_ad, uid, acik, uc, sorgu) => {
    const b = await mfaKullanicisi(uid, acik);
    const k = kod(SIR);
    const k1 = kapi(sorgu);
    const birinci = uc(b, k);
    await kapiyaVardi(k1.vardi, birinci);
    const ikinci = await uc(b, k);
    k1.birak();
    expect([(await birinci).s, ikinci.s]).toEqual([200, 400]);
  });

  it('araya giren girişin kaydı, düşen kapatmanın geri koymasıyla silinmez', async () => {
    const b = await mfaKullanicisi('es-araya-giren');
    const silme = kapi(SILME);
    const kapatma = kapat(b, kod(SIR, -1));
    await kapiyaVardi(silme.vardi, kapatma);
    const k = kod(SIR);
    expect((await giris(b, k)).s).toBe(200);
    silme.dusur();
    expect((await kapatma).s).toBe(500);
    expect(ozet(await giris(b, k))).toEqual([400, GECERSIZ_ILETI]);
  });
});

describe('kaydı tamamlanmamış doğrulama', () => {
  it('giriş ve kapatma reddedilir; çerez verilmez, kayıt beklemede kalır', async () => {
    const b = await mfaKullanicisi('kayit-beklemede', false);
    const g = await giris(b, kod(SIR));
    expect(ozet(g)).toEqual([400, GECERSIZ_ILETI]);
    expect(g.basliklar['set-cookie']).toBeUndefined();
    expect(ozet(await kapat(b, kod(SIR)))).toEqual([400, KAPATMA_ILETISI]);
    expect(await kayit('kayit-beklemede')).toMatchObject({ enabled: false });
  });
});
