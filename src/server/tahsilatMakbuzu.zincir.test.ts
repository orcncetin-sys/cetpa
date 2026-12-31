// @vitest-environment node
/**
 * tahsilatMakbuzu.zincir.test.ts: tahsilat makbuzu uçları, makbuz ekleri ve 03:20 gece adımı GERÇEK `server.ts` + GERÇEK express
 * zinciri + PGlite (şartname «Tahsilat makbuzu» MK6, MK8, MK9, MK10, MK15; kalıp: geceFaturadanSiparis.zincir.test.ts).
 *
 * SAHTE OLANLAR (yalnız süreç dışına çıkanlar): belirteç doğrulayıcısı, `pg` (PGlite; `pg_advisory_xact_lock` süreç içi kilitle
 * taklit edilir: PGlite tek bağlantılıdır), pg-boss, node-cron (işler yakalanır, elle koşturulur), vite, dotenv ve dışarı giden
 * `fetch` (sahte Mikro: cari hareket sorgularına `ayna` satırlarını döner). Canlıya, Firebase'e, Mikro'ya istek YOK.
 * Veri uydurmadır; görseller kodla üretilir.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash, createHmac } from 'node:crypto';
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
vi.mock('node-cron', () => {
  const g = globalThis as Record<string, unknown>;
  const isler: Array<{ ifade: string; is: () => unknown }> = [];
  g.__tmIsler = isler;
  return { default: { schedule: (ifade: string, is: () => unknown) => { isler.push({ ifade, is }); return { stop() {}, start() {} }; }, validate: () => true } };
});
vi.mock('vite', () => ({ createServer: async () => ({ middlewares: (_q: unknown, _s: unknown, n: () => void) => n() }) }));
vi.mock('pg', async () => {
  const { PGlite } = await import('@electric-sql/pglite');
  const db = new PGlite();
  const g = globalThis as Record<string, unknown>;
  g.__tmPg = db;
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
    // İki isteği üst üste bindirmek için: makbuz okumasından sonra bekle (`__tmGecikme` ms).
    const gecikme = g.__tmGecikme;
    if (typeof gecikme === 'number' && p[0] === 'tahsilatMakbuzlari' && sql.startsWith('SELECT id, data')) await new Promise(c => setTimeout(c, gecikme));
    return { rows: r.rows, rowCount: r.affectedRows ?? r.rows.length };
  };
  const kilitler = new Map<string, Promise<void>>();
  const baglan = async () => {
    let birak: (() => void) | null = null;
    const serbest = () => { birak?.(); birak = null; };
    return {
      query: async (text: unknown, params?: unknown[]) => {
        const sql = String(text);
        if (sql.includes('pg_advisory_xact_lock') && String(params?.[0]).startsWith('tahsilat-makbuzu:')) {
          const ad = String(params?.[0]);
          if (g.__tmKilitHatasi) throw new Error('sahte kilit hatası');
          while (kilitler.has(ad)) await kilitler.get(ad);
          let coz = () => {};
          kilitler.set(ad, new Promise<void>(c => { coz = c; }));
          birak = () => { kilitler.delete(ad); coz(); };
          return { rows: [], rowCount: 0 };
        }
        const r = await q(text, params);
        if (sql === 'COMMIT' || sql === 'ROLLBACK') serbest();
        return r;
      },
      release: serbest,
    };
  };
  class Pool { query = q; connect = baglan; on() {} async end() {} }
  class Client { query = q; async connect() {} async end() {} on() {} }
  return { default: { Pool, Client }, Pool, Client };
});

vi.setConfig({ testTimeout: 120_000, hookTimeout: 240_000 });

interface Pg { query: (sql: string, p?: unknown[]) => Promise<{ rows: Array<Record<string, unknown>> }> }
const G = globalThis as Record<string, unknown>;
const pg = (): Pg => G.__tmPg as Pg;
let sunucu: http.Server | undefined;
let kapiNo = 0;
let yuklemeDizini = '';
const gercekFetch = globalThis.fetch;
const eposta = (uid: string): string => `${uid.toLowerCase()}@example.test`;
const kimlik = (uid: string) => ({ Authorization: `Bearer ${uid}|${eposta(uid)}|1` });
let ipSayaci = 0;
const KIRACI = 'FIRMA-A';
const MIKRO_TABAN = 'http://mikro.ornek.test:8094/Api/APIMethods';

// ── Sahte Mikro ──────────────────────────────────────────────────────────────
type Satir = Record<string, unknown>;
const mikro = {
  ayna: [] as Satir[],
  /** Cari hareket sayfa sorgusu hata döner. */
  aktarimHatasi: false,
  /** İptal süpürgesi sorgusu hata döner. */
  iptalHatasi: false,
  /** Ters süpürgenin küme sağlaması eksik küme döner (süpürge atlanır). */
  kumeEksik: false,
  /** Her cari hareket sayfası DOLU döner (aynı satırlarla 500'e tamamlanır): aktarım sayfa tavanına çarpar. */
  tavan: false,
  /** Cari hareket sayfa sorgusu bu söz çözülene kadar bekler. */
  bekletme: null as Promise<void> | null,
  bekliyor: false,
};
const KOLONLAR = ['cha_Guid', 'cha_iptal', 'cha_tarihi', 'cha_kod', 'cha_meblag', 'cha_tip', 'cha_evrak_tip', 'cha_cinsi', 'cha_cari_cins', 'cha_d_cins',
  'cha_evrakno_seri', 'cha_evrakno_sira', 'cha_aciklama', 'cha_kasa_hizmet', 'cha_kasa_hizkod', 'cha_belge_no'];
const mikroYaniti = (satirlar: Satir[], hata?: string): Response => new Response(
  JSON.stringify({ result: [hata ? { IsError: true, ErrorMessage: hata } : { IsError: false, Data: [{ SQLResult1: satirlar }] }] }),
  { status: 200, headers: { 'content-type': 'application/json' } });

async function sahteFetch(girdi: unknown, init?: RequestInit): Promise<Response> {
  const url = String(typeof girdi === 'string' ? girdi : (girdi as { url?: string }).url ?? girdi);
  if (url !== `${MIKRO_TABAN}/SqlVeriOkuV2`) {
    return new Response(JSON.stringify({ result: [{ IsError: false, Data: [] }] }), { status: 200, headers: { 'content-type': 'application/json' } });
  }
  const govde = JSON.parse(String(init?.body)) as { SQLSorgu?: string; Mikro?: { SQLSorgu?: string } };
  const sql = String(govde.SQLSorgu ?? govde.Mikro?.SQLSorgu ?? '');
  if (sql.includes('INFORMATION_SCHEMA') && sql.includes("'CARI_HESAP_HAREKETLERI'")) return mikroYaniti(KOLONLAR.map(c => ({ COLUMN_NAME: c })));
  if (sql.includes('ORDER BY cha_tarihi DESC, cha_Guid')) {
    if (mikro.bekletme) { mikro.bekliyor = true; await mikro.bekletme; }
    if (mikro.aktarimHatasi) return mikroYaniti([], 'sahte Mikro hatası');
    if (mikro.tavan) return mikroYaniti([...mikro.ayna, ...Array.from({ length: 500 - mikro.ayna.length }, () => SATIS)]);
    return mikroYaniti(mikro.ayna);
  }
  if (sql.includes('AS guid FROM CARI_HESAP_HAREKETLERI')) {
    const kume = mikro.ayna.map(s => ({ guid: s.cha_Guid }));
    return mikroYaniti(mikro.kumeEksik ? kume.slice(1) : kume);
  }
  if (mikro.iptalHatasi && sql.includes('ISNULL(cha_iptal, 0) <> 0')) return mikroYaniti([], 'sahte süpürge hatası');
  return mikroYaniti([]);
}

// ── İstek ────────────────────────────────────────────────────────────────────
interface Yanit { s: number; j: Record<string, unknown>; metin: string; onbellek: string; cerez: string }
function istek(yontem: string, yol: string, basliklar: Record<string, string> = {}, govde?: unknown, ham?: string): Promise<Yanit> {
  return new Promise((coz, reddet) => {
    const veri = ham ?? (govde === undefined ? undefined : JSON.stringify(govde));
    ipSayaci++;
    const q = http.request({
      host: '127.0.0.1', port: kapiNo, method: yontem, path: yol, agent: false,
      headers: { 'X-Forwarded-For': `10.8.${(ipSayaci >> 8) & 255}.${ipSayaci & 255}`, ...basliklar,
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
        coz({ s: durum, j, metin, onbellek: String(r.headers['cache-control'] ?? ''), cerez: String(r.headers['set-cookie']?.[0] ?? '').split(';')[0] });
      });
    });
    q.setTimeout(60_000, () => q.destroy(new Error('zaman aşımı')));
    q.on('error', reddet);
    if (veri !== undefined) q.write(veri);
    q.end();
  });
}
/** Canlı akışın ilk `ms` milisaniyede gönderdiği metin. */
function akisOku(yol: string, cerez: string, ms: number): Promise<{ s: number; metin: string }> {
  return new Promise((coz, reddet) => {
    const q = http.request({ host: '127.0.0.1', port: kapiNo, method: 'GET', path: yol, agent: false, headers: { Cookie: cerez } }, r => {
      let metin = '';
      r.on('data', (p: Buffer) => { metin += p.toString('utf8'); });
      setTimeout(() => { coz({ s: r.statusCode ?? 0, metin }); q.destroy(); }, ms);
    });
    q.on('error', reddet);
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
const belgeler = async (coll: string): Promise<Satir[]> =>
  (await pg().query('SELECT data FROM docs WHERE coll = $1', [coll])).rows.map(r => r.data as Satir);
const makbuzlar = async (): Promise<Satir[]> => (await belgeler('tahsilatMakbuzlari')).sort((a, b) => Number(a.sira) - Number(b.sira));
const sil = (...colls: string[]) => pg().query('DELETE FROM docs WHERE coll = ANY($1::text[])', [colls]);

const MFA_SIRRI = 'sinama-mfa-sirri';
const mfaCerezi = (uid: string): string => {
  const yuk = Buffer.from(`${uid}|${Date.now() + 3_600_000}`).toString('base64url');
  return `__cetpa_mfa=${yuk}.${createHmac('sha256', MFA_SIRRI).update(yuk).digest('base64url')}`;
};

// ── Uydurma veri ─────────────────────────────────────────────────────────────
const guid = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const CARI = '120.01.001';
const hareket = (n: number, ek: Satir = {}): Satir => ({
  cha_Guid: guid(n), cha_iptal: 0, cha_tarihi: '2026-12-01T00:00:00', cha_kod: CARI, cha_meblag: 100 + n, cha_tip: 1, cha_evrak_tip: 34,
  cha_cinsi: 0, cha_cari_cins: 0, cha_d_cins: 0, cha_evrakno_seri: 'A', cha_evrakno_sira: n, cha_aciklama: '', cha_kasa_hizmet: 2,
  cha_kasa_hizkod: '102.01', cha_belge_no: '', ...ek,
});
const SATIS = hareket(900, { cha_tip: 0, cha_evrak_tip: 63, cha_cinsi: 6, cha_meblag: 5000, cha_kasa_hizmet: 0 });
const aynayiKur = async (...tahsilatlar: Satir[]): Promise<void> => {
  mikro.ayna = [SATIS, ...tahsilatlar];
  await sil('mikroCariHareketler');
  for (const h of mikro.ayna) await belgeKoy('mikroCariHareketler', String(h.cha_Guid), { ...h, companyId: KIRACI, source: 'mikro_sql' });
};

const YOL = '/api/muhasebe/tahsilat-makbuzu';
const EK_YOLU = '/api/firma-kimligi/makbuz-ekleri';
const onizle = (uid = 'tm-adm') => istek('GET', `${YOL}/onizleme`, kimlik(uid));
const onay = (j: Record<string, unknown>) => ({ adet: j.adet, toplamKurus: j.toplamKurus, ozet: j.ozet });
const ver = (govde: unknown, uid = 'tm-adm') => istek('POST', `${YOL}/ver`, kimlik(uid), govde);
const onizleVeVer = async (uid = 'tm-adm'): Promise<Yanit> => ver(onay((await onizle(uid)).j), uid);
const ekYaz = (govde: unknown, uid = 'tm-adm', ham?: string) =>
  istek('POST', EK_YOLU, { ...kimlik(uid), 'X-Cetpa-Method': 'PUT' }, govde, ham);

// ── Görseller (yalnız başlık) ────────────────────────────────────────────────
const png = (en: number, boy: number, bayt = 64): string => {
  const b = Buffer.alloc(bayt);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(b, 0);
  b.writeUInt32BE(13, 8); b.write('IHDR', 12, 'latin1'); b.writeUInt32BE(en, 16); b.writeUInt32BE(boy, 20);
  return b.toString('base64');
};
const jpeg = (en: number, boy: number): string => {
  const app0 = Buffer.from([0xff, 0xe0, 0x00, 0x04, 0x00, 0x00]);
  const sof = Buffer.from([0xff, 0xc0, 0x00, 0x0b, 0x08, 0, 0, 0, 0, 0x01, 0x01, 0x11, 0x00]);
  sof.writeUInt16BE(boy, 5); sof.writeUInt16BE(en, 7);
  return Buffer.concat([Buffer.from([0xff, 0xd8]), app0, sof]).toString('base64');
};

beforeAll(async () => {
  yuklemeDizini = fs.mkdtempSync(path.join(os.tmpdir(), 'tahsilat-makbuzu-'));
  process.env.PORT = '0';
  process.env.NODE_ENV = 'test';
  process.env.DATABASE_URL = 'postgres://sinama/yok';
  process.env.SESSION_TOKEN_SECRET = 'sinama-sirri';
  process.env.UPLOAD_DIR = yuklemeDizini;
  for (const ad of Object.keys(process.env)) {
    if (/^(STRIPE|RESEND|LUCA|SHOPIFY|SMTP|GEMINI|ANTHROPIC|MIKRO|IYZICO|TRENDYOL|HEPSIBURADA|DHL|UPS|FEDEX|YURTICI|MNG|ARAS|WHATSAPP|FIREBASE|GOOGLE_APPLICATION|OPS_|SERVER_TENANT_|SUPER_ADMIN|MFA_)/.test(ad)) delete process.env[ad];
  }
  process.env.SERVER_TENANT_COMPANY_ID = KIRACI;
  process.env.SUPER_ADMIN_EMAILS = eposta('tm-sup');
  process.env.MFA_COOKIE_SECRET = MFA_SIRRI;
  process.env.MIKRO_CRON_SYNC = 'true';
  process.env.MIKRO_CRON_COMPANY_ID = KIRACI;
  process.env.MIKRO_API_URL = MIKRO_TABAN;
  process.env.MIKRO_LOCAL = '1';
  globalThis.fetch = sahteFetch as typeof fetch;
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
  const kisi = (uid: string, role: string, companyId: string) => belgeKoy('users', uid, { email: eposta(uid), role, companyId });
  await kisi('tm-adm', 'Admin', KIRACI);
  await kisi('tm-mud', 'Manager', KIRACI);
  await kisi('tm-muh', 'Accounting', KIRACI);
  await kisi('tm-satis', 'Sales', KIRACI);
  await kisi('tm-bayi', 'Dealer', KIRACI);
  await kisi('tm-sup', 'Sales', KIRACI);
  await kisi('tm-mfa', 'Admin', KIRACI);
  await kisi('tm-adm-b', 'Admin', 'FIRMA-B');
  await pg().query('INSERT INTO mfa_secrets (uid, secret, enabled) VALUES ($1, $2, true)', ['tm-mfa', 'uydurma']);
  await belgeKoy('leads', 'lead-1', { companyId: KIRACI, mikroCariKod: CARI, company: 'Örnek İnşaat', taxId: '0000000000' });
  await belgeKoy('bankAccounts', 'banka-1', { companyId: KIRACI, mikroKod: '102.01', bankName: 'Örnek Banka' });
});
afterAll(async () => {
  globalThis.fetch = gercekFetch;
  await new Promise<void>(c => (sunucu ? sunucu.close(() => c()) : c()));
  fs.rmSync(yuklemeDizini, { recursive: true, force: true });
});
beforeEach(async () => {
  delete G.__tmGecikme;
  delete G.__tmKilitHatasi;
  Object.assign(mikro, { aktarimHatasi: false, iptalHatasi: false, kumeEksik: false, tavan: false, bekletme: null, bekliyor: false });
  await sil('tahsilatMakbuzlari', 'makbuzEkleri', 'opsLocks', 'syncLog', 'auditLog', 'settings');
  await aynayiKur(hareket(1), hareket(2, { cha_evrak_tip: 1, cha_cinsi: 19 }));
});

const UCLAR: Array<[string, string]> = [['GET', `${YOL}/basim`], ['GET', `${YOL}/onizleme`], ['POST', `${YOL}/ver`], ['GET', EK_YOLU], ['PUT', EK_YOLU]];

describe('yetki', () => {
  it('kimliksiz beş uç da 401', async () => {
    for (const [y, yol] of UCLAR) expect((await istek(y, yol, {}, y === 'GET' ? undefined : {})).s, `${y} ${yol}`).toBe(401);
  });

  it('Yönetici ve Muhasebe verir; Müdür yalnız basım bilgisini okur; Satış ve bayi hepsinde 403; süper yönetici baypası yok', async () => {
    for (const uid of ['tm-adm', 'tm-muh']) {
      const r = await onizle(uid);
      expect([r.s, r.onbellek], r.metin).toEqual([200, 'no-store']);
    }
    const basim = await istek('GET', `${YOL}/basim`, kimlik('tm-mud'));
    expect([basim.s, basim.onbellek]).toEqual([200, 'no-store']);
    expect((await onizle('tm-mud')).s).toBe(403);
    expect((await ver({ adet: 0, toplamKurus: 0, ozet: '' }, 'tm-mud')).s).toBe(403);
    for (const uid of ['tm-satis', 'tm-bayi']) {
      for (const [y, yol] of UCLAR) expect((await istek(y, yol, kimlik(uid), y === 'GET' ? undefined : {})).s, `${uid} ${y} ${yol}`).toBe(403);
    }
    expect((await onizle('tm-sup')).s).toBe(403);
    expect(await makbuzlar()).toEqual([]);
  });

  it('iki adımlı doğrulaması eksik oturum beş uçta 403; doğrulanmış 200', async () => {
    for (const [y, yol] of UCLAR) {
      const r = await istek(y, yol, kimlik('tm-mfa'), y === 'GET' ? undefined : {});
      expect([r.s, r.j.mfaRequired], `${y} ${yol}`).toEqual([403, true]);
    }
    expect((await istek('GET', `${YOL}/onizleme`, { ...kimlik('tm-mfa'), Cookie: mfaCerezi('tm-mfa') })).s).toBe(200);
  });

  it('`/api/db`: Yönetici okur ama yazamaz; Satış okuyamaz', async () => {
    await onizleVeVer();
    const [m] = await makbuzlar();
    const id = (await pg().query("SELECT id FROM docs WHERE coll = 'tahsilatMakbuzlari' LIMIT 1")).rows[0].id as string;
    expect((await istek('GET', '/api/db/tahsilatMakbuzlari', kimlik('tm-mud'))).s).toBe(200);
    expect((await istek('GET', '/api/db/tahsilatMakbuzlari', kimlik('tm-satis'))).s).toBe(403);
    expect((await istek('POST', '/api/db/tahsilatMakbuzlari', kimlik('tm-adm'), { ...m, sira: 99 })).s).toBe(403);
    expect((await istek('PATCH', `/api/db/tahsilatMakbuzlari/${id}`, kimlik('tm-adm'), { durum: 'iptal' })).s).toBe(403);
    expect((await istek('DELETE', `/api/db/tahsilatMakbuzlari/${id}`, kimlik('tm-adm'))).s).toBe(403);
    expect((await makbuzlar()).map(x => x.durum)).toEqual(['gecerli', 'gecerli']);
  });
});

describe('önizleme ve verme', () => {
  it('önizleme yazmaz ve GUID döndürmez; verme onaylanan sayıyı dondurur; ikinci koşu hiçbir şey yazmaz', async () => {
    await belgeKoy('mikroCariHareketler', guid(3), { ...hareket(3, { cha_evrak_tip: 0, cha_cinsi: 14 }), companyId: KIRACI });
    const o = await onizle();
    expect(o.s, o.metin).toBe(200);
    expect(o.j).toMatchObject({
      yeni: 2, olasiYineleme: 0, adet: 2, toplamKurus: 20300, tasinacak: [], iptalEdilecek: [], ilkTarih: '2026-12-01', sonTarih: '2026-12-01',
      yontem: { havale: 1, kart: 1, cek: 0, yontemsiz: 0 },
      disarida: [{ neden: 'turTaninmiyor', cariAd: 'Örnek İnşaat', tarih: '2026-12-01', tutar: 103, evrakTipi: 0, cinsi: 14 }],
    });
    expect(o.metin).not.toContain('00000000-0000-4000');
    expect(await makbuzlar()).toEqual([]);

    const r = await ver(onay(o.j));
    expect([r.s, r.onbellek], r.metin).toEqual([200, 'no-store']);
    expect(r.j).toEqual({ success: true, verilen: 2, tasinan: 0, iptalEdilen: 0, ilkNo: 'TM-000001', sonNo: 'TM-000002' });
    const m = await makbuzlar();
    expect(m[0]).toEqual({
      companyId: KIRACI, seri: 'TM', sira: 1, no: 'TM-000001', tarih: '2026-12-01', tutar: 101, cariKod: CARI, cariAd: 'Örnek İnşaat',
      vergiNo: '0000000000', yontem: 'havale', banka: 'Örnek Banka', odenenFirma: '', belgeNo: '',
      kaynak: { guid: guid(1), evrakTipi: 34, seri: 'A', sira: 1 }, oncekiKaynaklar: [], durum: 'gecerli', iptalNedeni: null, iptalTarihi: null,
      verildi: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/), veren: eposta('tm-adm'),
    });
    const id = (await pg().query("SELECT id FROM docs WHERE coll = 'tahsilatMakbuzlari' AND data->>'sira' = '1'")).rows[0].id;
    expect(id).toMatch(/^tm-[0-9a-f]{64}$/);
    const denetim = (await belgeler('auditLog')).filter(a => a.action === 'Tahsilat makbuzu verildi');
    expect(denetim.map(a => [a.details, a.companyId])).toEqual([['2 makbuz verildi (TM-000001 - TM-000002); 0 taşındı, 0 iptal edildi', KIRACI]]);

    const tekrar = await ver(onay(o.j));
    expect([tekrar.s, String(tekrar.j.error)]).toEqual([409, expect.stringContaining('değişti')]);
    const bos = await onizleVeVer();
    expect([bos.s, bos.j.verilen]).toEqual([200, 0]);
    expect(await makbuzlar()).toHaveLength(2);
  });

  it.each(['adet', 'toplamKurus', 'ozet'])('%s tutmazsa 409, hiçbir şey yazılmaz', async alan => {
    const o = onay((await onizle()).j) as Record<string, unknown>;
    const r = await ver({ ...o, [alan]: alan === 'ozet' ? 'baska' : Number(o[alan]) + 1 });
    expect(r.s, r.metin).toBe(409);
    expect(await makbuzlar()).toEqual([]);
  });

  it('önizlemeden sonra yalnız cari adı değişirse 409 (özet dondurulacak içeriği kapsar)', async () => {
    const o = onay((await onizle()).j);
    await belgeKoy('leads', 'lead-1', { companyId: KIRACI, mikroCariKod: CARI, company: 'Başka Örnek', taxId: '0000000000' });
    const r = await ver(o);
    await belgeKoy('leads', 'lead-1', { companyId: KIRACI, mikroCariKod: CARI, company: 'Örnek İnşaat', taxId: '0000000000' });
    expect(r.s, r.metin).toBe(409);
  });

  it('verilen makbuzlar canlı akışa duyurulur', async () => {
    const o = onay((await onizle()).j);
    const oturum = await istek('POST', '/api/db/session', kimlik('tm-adm'), {});
    const akis = akisOku('/api/db/stream?colls=tahsilatMakbuzlari', oturum.cerez, 4000);
    await new Promise(c => setTimeout(c, 800));   // akış açılış görüntüsünü boşken alsın
    expect((await ver(o)).s).toBe(200);
    expect((await akis).metin).toContain('TM-000002');
  });

  it('gövde eksik / yanlış türde 400', async () => {
    for (const govde of [{}, { adet: '2', toplamKurus: 1, ozet: 'x' }, { adet: 2, toplamKurus: 1 }]) expect((await ver(govde)).s).toBe(400);
  });

  it('iki eşzamanlı istek: biri verir, öbürü kilitten sonra planı yeniden görüp 409; numara boşluksuz ve yinelemesiz', async () => {
    const o = onay((await onizle()).j);
    G.__tmGecikme = 150;
    const [a, b] = await Promise.all([ver(o), ver(o)]);
    delete G.__tmGecikme;
    expect([a.s, b.s].sort(), a.metin + b.metin).toEqual([200, 409]);
    expect(String((a.s === 409 ? a : b).j.error)).toContain('değişti');
    expect((await makbuzlar()).map(m => m.no)).toEqual(['TM-000001', 'TM-000002']);
  });

  it('sıra sayısaldır ve iptaller de sayılır: 999 → 1000', async () => {
    for (const [sira, durum] of [[99, 'gecerli'], [999, 'iptal']] as Array<[number, string]>) {
      await belgeKoy('tahsilatMakbuzlari', `eski-${sira}`, {
        companyId: KIRACI, sira, no: `TM-${String(sira).padStart(6, '0')}`, durum, tarih: '2026-11-01', tutar: 1, cariKod: 'X',
        kaynak: { guid: guid(sira), evrakTipi: 34, seri: 'A', sira },
      });
    }
    await belgeKoy('mikroCariHareketler', guid(99), { ...hareket(99, { cha_tarihi: '2026-11-01T00:00:00', cha_meblag: 1, cha_kod: 'X' }), companyId: KIRACI });
    const r = await onizleVeVer();
    expect([r.j.ilkNo, r.j.sonNo], r.metin).toEqual(['TM-001000', 'TM-001001']);
    // Metin karşılaştırmasında en büyük '999' kalırdı: sonraki verme 1000'i yeniden denerdi.
    await belgeKoy('mikroCariHareketler', guid(6), { ...hareket(6), companyId: KIRACI });
    const sonraki = await onizleVeVer();
    expect([sonraki.j.ilkNo, sonraki.j.sonNo], sonraki.metin).toEqual(['TM-001002', 'TM-001002']);
  });

  it('ikinci numaranın belgesi doluysa işlem bütünüyle geri alınır: birinci makbuz da yazılmaz, dolu belge ezilmez', async () => {
    const dolu = `tm-${createHash('sha256').update(`${KIRACI}|2`).digest('hex')}`;
    await belgeKoy('tahsilatMakbuzlari', dolu, { sira: 2, no: 'başka kayıt' });   // kiracısız: `MAX(sira)` görmez
    const r = await onizleVeVer();
    expect([r.s, String(r.j.error)], r.metin).toEqual([409, expect.stringContaining('çakıştı')]);
    expect(await makbuzlar()).toEqual([{ sira: 2, no: 'başka kayıt' }]);
  });

  it('başka kiracı bu kiracının tahsilatını görmez', async () => {
    const o = await onizle('tm-adm-b');
    expect(o.j).toMatchObject({ adet: 0, disarida: [] });
    expect((await ver(onay(o.j), 'tm-adm-b')).j.verilen).toBe(0);
    expect(await makbuzlar()).toEqual([]);
  });

  it('bakım kilidi: 423, hiçbir şey yazılmaz', async () => {
    const o = onay((await onizle()).j);
    await belgeKoy('opsLocks', 'bakim', { aciklama: 'sınama bakımı', baslangic: new Date().toISOString() });
    const r = await ver(o);
    expect(r.s, r.metin).toBe(423);
    expect(await makbuzlar()).toEqual([]);
  });

  it('cari hareket aktarımı koşarken (HTTP yolu) 409; bitince verilir', async () => {
    const o = onay((await onizle()).j);
    let coz = () => {};
    mikro.bekletme = new Promise<void>(c => { coz = c; });
    const baslat = await istek('POST', '/api/mikro/import/cari-hareket', kimlik('tm-adm'), {});
    expect(baslat.s, baslat.metin).toBe(200);
    await bekle(() => mikro.bekliyor, 30_000, 'aktarım sayfa sorgusunda bekliyor');
    const r = await ver(o);
    expect([r.s, String(r.j.error)]).toEqual([409, expect.stringContaining('aktarımı koşuyor')]);
    expect(await makbuzlar()).toEqual([]);
    mikro.bekletme = null;
    coz();
    await bekle(async () => (await onizleVeVer()).s === 200, 30_000, 'aktarım bitti');
    expect(await makbuzlar()).toHaveLength(2);
  });
});

// ── Gece ─────────────────────────────────────────────────────────────────────
const geceIsi = async (): Promise<void> => {
  const isler = G.__tmIsler as Array<{ ifade: string; is: () => unknown }>;
  const is = isler.find(i => i.ifade === '20 3 * * *');
  if (!is) throw new Error('gece işi kayıtlı değil');
  await is.is();
};
const geceSatirlari = async (): Promise<Array<[unknown, unknown]>> =>
  (await belgeler('syncLog')).filter(s => s.operation === 'tahsilat-makbuzu').map(s => [s.success, s.success ? s.entityId : s.error]);

describe('03:20 gece adımı', () => {
  it('makbuzsuz kiracı: ne günlük satırı ne numara', async () => {
    await geceIsi();
    expect(await geceSatirlari()).toEqual([]);
    expect(await makbuzlar()).toEqual([]);
  });

  it('yeni tahsilat numara alır; günlükte yalnız adet ve numara aralığı', async () => {
    await onizleVeVer();
    mikro.ayna.push(hareket(5));
    await geceIsi();
    expect((await makbuzlar()).map(m => [m.no, m.veren])).toEqual([['TM-000001', eposta('tm-adm')], ['TM-000002', eposta('tm-adm')], ['TM-000003', 'system']]);
    expect(await geceSatirlari()).toEqual([[true, '1 makbuz verildi (TM-000003 - TM-000003)']]);
  });

  it('kaynak silinip yeniden yazılır: gece taşımaz, numara vermez, «denetim bekliyor»; elle vermede numara korunur', async () => {
    await onizleVeVer();
    mikro.ayna = [SATIS, hareket(2, { cha_evrak_tip: 1, cha_cinsi: 19 }), hareket(11, { cha_meblag: 101 }), hareket(6)];
    await geceIsi();
    expect((await makbuzlar()).map(m => [(m.kaynak as Satir).guid, m.durum])).toEqual([[guid(1), 'gecerli'], [guid(2), 'gecerli']]);
    expect(await geceSatirlari()).toEqual([[true, 'yeni makbuz yok; denetim bekliyor: 1 taşıma, 0 iptal, 0 olası yineleme']]);

    const o = await onizle();
    expect(o.j).toMatchObject({ tasinacak: [{ no: 'TM-000001', neden: 'kaynakSilindi' }], iptalEdilecek: [], adet: 1 });
    const r = await ver(onay(o.j));
    expect(r.j, r.metin).toMatchObject({ verilen: 1, tasinan: 1, iptalEdilen: 0 });
    const m = await makbuzlar();
    expect(m.map(x => [x.no, (x.kaynak as Satir).guid])).toEqual([['TM-000001', guid(11)], ['TM-000002', guid(2)], ['TM-000003', guid(6)]]);
    expect(m[0].oncekiKaynaklar).toEqual([{ guid: guid(1), evrakTipi: 34, seri: 'A', sira: 1 }]);
  });

  it('tutar değişirse gece SIFIR yazar (ilgisiz yeni ödeme dâhil); elle vermede eski iptal, yeni numara', async () => {
    await onizleVeVer();
    mikro.ayna = [SATIS, hareket(1, { cha_meblag: 500 }), hareket(2, { cha_evrak_tip: 1, cha_cinsi: 19 }), hareket(6)];
    await geceIsi();
    expect((await makbuzlar()).map(m => m.durum)).toEqual(['gecerli', 'gecerli']);
    expect((await geceSatirlari())[0][1]).toContain('denetim bekliyor: 0 taşıma, 1 iptal');
    const r = await onizleVeVer();
    expect(r.j, r.metin).toMatchObject({ verilen: 2, iptalEdilen: 1 });
    expect((await makbuzlar()).map(m => [m.no, m.durum, m.iptalNedeni])).toEqual([
      ['TM-000001', 'iptal', 'kaynakDegisti'], ['TM-000002', 'gecerli', null], ['TM-000003', 'gecerli', null], ['TM-000004', 'gecerli', null],
    ]);
  });

  it('aynı gün aynı cari aynı tutarda ikinci ödeme: gece vermez, elle verir', async () => {
    await onizleVeVer();
    mikro.ayna.push(hareket(7, { cha_meblag: 101 }));
    await geceIsi();
    expect(await makbuzlar()).toHaveLength(2);
    expect((await geceSatirlari())[0][1]).toContain('1 olası yineleme');
    expect((await onizleVeVer()).j.verilen).toBe(1);
  });

  it.each([
    ['aktarim hatası', () => { mikro.aktarimHatasi = true; }, 'hata verdi'],
    ['iptal süpürgesi düştü', () => { mikro.iptalHatasi = true; }, 'süpürge eksik'],
    ['ters süpürge atlandı', () => { mikro.kumeEksik = true; }, 'süpürge eksik'],
    ['GUID\'siz satır', () => { mikro.ayna.push(hareket(8, { cha_Guid: '' })); }, "GUID'siz"],
  ] as Array<[string, () => void, string]>)('%s: numara verilmez, nedeni günlükte', async (_ad, boz, neden) => {
    await onizleVeVer();
    mikro.ayna.push(hareket(5));
    boz();
    await geceIsi();
    expect(await makbuzlar()).toHaveLength(2);
    expect(await geceSatirlari()).toEqual([[false, expect.stringContaining(neden)]]);
  });

  it('sayfa tavanına çarpan aktarım: numara verilmez, nedeni günlükte', async () => {
    await onizleVeVer();
    mikro.ayna.push(hareket(5));
    mikro.tavan = true;
    await geceIsi();
    expect(await makbuzlar()).toHaveLength(2);
    expect(await geceSatirlari()).toEqual([[false, expect.stringContaining('sayfa tavanına')]]);
  });

  it('gece aynası tazeyken başka bir cari aktarımı koşuyorsa numara verilmez', async () => {
    await onizleVeVer();
    mikro.ayna.push(hareket(5));
    let coz = () => {};
    mikro.bekletme = new Promise<void>(c => { coz = c; });
    const baslat = await istek('POST', '/api/mikro/import/cari-hareket', kimlik('tm-adm'), {});
    expect(baslat.s, baslat.metin).toBe(200);
    await bekle(() => mikro.bekliyor, 30_000, 'elle aktarım sayfa sorgusunda bekliyor');
    mikro.bekletme = null;   // gecenin kendi aktarımı beklemez; elle başlatılan hâlâ bekliyor
    await geceIsi();
    expect(await makbuzlar()).toHaveLength(2);
    expect(await geceSatirlari()).toEqual([[false, 'numaralama atlandı: cari hareket aktarımı koşuyor']]);
    coz();
    await bekle(async () => (await onizleVeVer()).s === 200, 30_000, 'elle aktarım bitti');
  });

  it('makbuz adımı hata verirse gece DÜŞMEZ: tek başarısız satır, stok adımı yine koşar', async () => {
    await onizleVeVer();
    mikro.ayna.push(hareket(5));
    G.__tmKilitHatasi = true;
    await geceIsi();
    expect(await makbuzlar()).toHaveLength(2);
    expect(await geceSatirlari()).toEqual([[false, 'tahsilat makbuzu adımı hata verdi']]);
    const sira = (await pg().query("SELECT data->>'operation' AS op FROM docs WHERE coll = 'syncLog' ORDER BY data->>'timestamp'")).rows.map(r => String(r.op));
    expect(sira.some(op => op.includes('Maliyet')), sira.join(' | ')).toBe(true);
  });

  it('gece (cron yolu) aktarırken `ver` 409', async () => {
    const o = onay((await onizle()).j);
    let coz = () => {};
    mikro.bekletme = new Promise<void>(c => { coz = c; });
    const gece = geceIsi();
    await bekle(() => mikro.bekliyor, 60_000, 'gece aktarımı bekliyor');
    const r = await ver(o);
    expect([r.s, String(r.j.error)]).toEqual([409, expect.stringContaining('aktarımı koşuyor')]);
    mikro.bekletme = null;
    coz();
    await gece;
    expect(await makbuzlar()).toEqual([]);
  });
});

// ── Makbuz ekleri ve basım ───────────────────────────────────────────────────
const BOS_EK = { kase: null, sicilNo: null, slogan: null, kisaAd: null };
const ek = async (uid = 'tm-adm') => (await istek('GET', EK_YOLU, kimlik(uid))).j.ek;

describe('makbuz ekleri', () => {
  it('yalnız Yönetici ya da süper yönetici; Müdür 403', async () => {
    expect((await istek('GET', EK_YOLU, kimlik('tm-mud'))).s).toBe(403);
    expect((await ekYaz({ slogan: 'x' }, 'tm-mud')).s).toBe(403);
    expect((await istek('GET', EK_YOLU, kimlik('tm-muh'))).s).toBe(403);
    const sup = await istek('GET', EK_YOLU, kimlik('tm-sup'));
    expect([sup.s, sup.onbellek, sup.j]).toEqual([200, 'no-store', { success: true, ek: BOS_EK }]);
  });

  it('kısmi yazım öbür alanları korur, `null` siler, metin kırpılır, boş metin `null`', async () => {
    const kase = png(100, 50);
    const ilk = await ekYaz({ kase, sicilNo: ' 0000 ', slogan: 'Uydurma slogan', kisaAd: 'Örnek' });
    expect([ilk.s, ilk.onbellek], ilk.metin).toEqual([200, 'no-store']);
    expect(ilk.j.ek).toEqual({ kase: `data:image/png;base64,${kase}`, sicilNo: '0000', slogan: 'Uydurma slogan', kisaAd: 'Örnek' });
    expect((await ekYaz({ slogan: 'Yeni' })).j.ek).toEqual({ kase: `data:image/png;base64,${kase}`, sicilNo: '0000', slogan: 'Yeni', kisaAd: 'Örnek' });
    expect((await ekYaz({ kase: null, kisaAd: '  ' })).j.ek).toEqual({ kase: null, sicilNo: '0000', slogan: 'Yeni', kisaAd: null });
    expect(await ek()).toEqual({ kase: null, sicilNo: '0000', slogan: 'Yeni', kisaAd: null });
    expect((await ek('tm-adm-b'))).toEqual(BOS_EK);
    expect(await belgeler('settings')).toEqual([]);
  });

  it('bilinmeyen alan, uzun metin, yanlış tür 400', async () => {
    for (const govde of [{ iban: 'x' }, { sicilNo: 'x'.repeat(41) }, { kisaAd: 'x'.repeat(41) }, { slogan: 'x'.repeat(81) }, { slogan: 5 }, { kase: '' }]) {
      expect((await ekYaz(govde)).s, JSON.stringify(govde).slice(0, 60)).toBe(400);
    }
    expect((await ekYaz({ sicilNo: 'x'.repeat(40), slogan: 'x'.repeat(80) })).s).toBe(200);
  });

  it('görsel: 399 KB kabul, 401 KB ret, JPEG kabul; SVG, bozuk dosya ve büyük ölçü ret', async () => {
    expect((await ekYaz({ kase: png(10, 10, 399 * 1024) })).s).toBe(200);
    const buyuk = await ekYaz({ kase: png(10, 10, 401 * 1024) });
    expect([buyuk.s, String(buyuk.j.error)]).toEqual([400, expect.stringContaining('400 KB')]);
    expect(String((await ekYaz({ kase: jpeg(2000, 1000) })).j.ek && (await ek() as Satir).kase)).toMatch(/^data:image\/jpeg;base64,/);
    for (const kase of [Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>').toString('base64'), Buffer.from('bozuk dosya').toString('base64'),
      'veri değil', png(2001, 10), png(10, 1001), jpeg(2001, 10)]) {
      expect((await ekYaz({ kase })).s, kase.slice(0, 24)).toBe(400);
    }
  });

  it('700 KB üstü gövde 413; bozuk JSON 400', async () => {
    expect((await ekYaz({ kase: 'A'.repeat(720 * 1024) })).s).toBe(413);
    const bozuk = await ekYaz(undefined, 'tm-adm', '{bozuk');
    expect([bozuk.s, bozuk.j.error]).toEqual([400, 'Gövde JSON olarak okunamadı.']);
  });

  it('görsel `/api/db` listesinden, ayarlardan ve akış açılışından dönmez', async () => {
    const kase = png(100, 50);
    await ekYaz({ kase, slogan: 'Uydurma slogan' });
    expect((await istek('GET', '/api/db/makbuzEkleri', kimlik('tm-adm'))).s).toBe(403);
    expect((await istek('GET', `/api/db/makbuzEkleri/${KIRACI}`, kimlik('tm-adm'))).s).toBe(403);
    expect((await istek('GET', '/api/db/settings', kimlik('tm-adm'))).metin).not.toContain(kase);
    const oturum = await istek('POST', '/api/db/session', kimlik('tm-adm'), {});
    const akis = await akisOku('/api/db/stream?colls=makbuzEkleri,settings', oturum.cerez, 800);
    expect(akis.s, akis.metin).toBe(200);
    expect(akis.metin).not.toContain(kase);
    expect(akis.metin).not.toContain('Uydurma slogan');
  });
});

describe('basım bilgisi', () => {
  it('firma kimliği ayardan (iban ve imza dönmez), ekler belgeden; belge yokken hepsi null', async () => {
    await belgeKoy('settings', `${KIRACI}__app`, { companySettings: {
      companyName: 'Örnek Yapı', address: 'Örnek Mah. 1', phone: '0000', email: 'a@example.test', website: 'example.test',
      taxOffice: 'Örnek', taxNo: '1111111111', iban: 'TR00', signature: 'imza',
    } });
    const r = await istek('GET', `${YOL}/basim`, kimlik('tm-mud'));
    expect(r.j).toEqual({
      success: true,
      firma: { unvan: 'Örnek Yapı', adres: 'Örnek Mah. 1', telefon: '0000', eposta: 'a@example.test', web: 'example.test', vergiDairesi: 'Örnek', vergiNo: '1111111111' },
      ek: BOS_EK,
    });
    await ekYaz({ sicilNo: '0000' });
    expect((await istek('GET', `${YOL}/basim`, kimlik('tm-muh'))).j.ek).toEqual({ ...BOS_EK, sicilNo: '0000' });
  });
});
