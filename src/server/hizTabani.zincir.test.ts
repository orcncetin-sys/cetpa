// @vitest-environment node
/**
 * hizTabani.zincir.test.ts — sunucu hız tabanı GERÇEK `server.ts` + GERÇEK express zinciriyle: ara katmanın, tablonun,
 * zamanlayıcının ve ops özetindeki `hiz` bloğunun bağlı olduğunu; yığındaki HER rotanın sınıfını (kayıt dosyası) ve kaynak
 * çitlerini ölçer. İsteklerden sonra `hizBosaltVeYaz` çağrılır ve tablo okunur.
 *
 * SAHTE OLANLAR (yalnız süreç dışına çıkanlar; kalıp: akisYetkisiz.zincir.test.ts): Firebase belirteç doğrulayıcısı
 * (belirteç = "<uid>|<e-posta>|<1|0>"), `pg` havuzu (süreç içi PGlite), pg-boss, node-cron, vite, `dotenv`, dışarı giden `fetch`.
 * Veri uydurmadır.
 *
 * Rota → sınıf kaydını yenileme: `ALTIN_KAYIT_YAZ=1 npx vitest run src/server/hizTabani.zincir.test.ts`.
 */
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { kodSatirlari, SRC_KOK } from '../test/kaynakTarama';
import { hizBosaltVeYaz, HIZ_TABLOSU_DDL } from './hizDeposu';
import { SONUC_4XX, hizSayaci, sinifla } from './hizSayaci';
import { kodSirasi, satirKaydiDogrula } from './routes/mikroRotaKaydi.testDuzenegi';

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
  const g = globalThis as Record<string, unknown>;
  g.__hizTabaniPg = db;
  const sorgular: string[] = [];
  g.__hizTabaniSorgular = sorgular;
  const q = async (text: unknown, params?: unknown[]) => {
    let sql = String(text); let p = params;
    if (text && typeof text === 'object') { const o = text as { text: string; values?: unknown[] }; sql = o.text; p = o.values; }
    sorgular.push(sql);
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
interface Pg { query: (sql: string, p?: unknown[]) => Promise<{ rows: Array<Record<string, unknown>> }>; exec: (sql: string) => Promise<unknown> }
interface Katman { handle: unknown; path?: string; route?: { path: unknown; methods: Record<string, boolean> }; match: (yol: string) => boolean }
interface Uygulama { router: { stack: Katman[] } }
const G = globalThis as Record<string, unknown>;
const pg = (): Pg => G.__hizTabaniPg as Pg;
const sorgular = (): string[] => G.__hizTabaniSorgular as string[];

let sunucu: http.Server | undefined;
let uygulama: Uygulama | undefined;
let kapiNo = 0;
let yuklemeDizini = '';
let zamanlayici: { tur: () => void; ms: unknown; donus: { hasRef: () => boolean } } | undefined;
const gercekFetch = globalThis.fetch;
const JETON = 'hiz-sinama-jetonu';
const KOKEN = 'https://www.cetpa.com.tr';

const bekle = async (kosul: () => boolean | Promise<boolean>, ms: number, ne: string): Promise<void> => {
  const son = Date.now() + ms;
  while (Date.now() < son) { if (await kosul()) return; await new Promise(r => setTimeout(r, 25)); }
  throw new Error(`beklenen olmadı (${ms} ms): ${ne}`);
};

interface Yanit { s: number; j: Record<string, unknown>; metin: string }
function istek(yontem: string, yol: string, basliklar: Record<string, string> = {}, govde?: unknown): Promise<Yanit> {
  const veri = govde === undefined ? undefined : JSON.stringify(govde);
  return new Promise((coz, reddet) => {
    const q = http.request({
      host: '127.0.0.1', port: kapiNo, method: yontem, path: yol, agent: false,
      headers: veri === undefined ? basliklar : { 'content-type': 'application/json', 'content-length': String(Buffer.byteLength(veri)), ...basliklar },
    }, r => {
      const parcalar: Buffer[] = [];
      r.on('data', (p: Buffer) => parcalar.push(p));
      r.on('end', () => {
        const metin = Buffer.concat(parcalar).toString('utf8');
        let j: Record<string, unknown> = {};
        try { const o: unknown = JSON.parse(metin); if (o && typeof o === 'object' && !Array.isArray(o)) j = o as Record<string, unknown>; } catch { /* düz metin */ }
        coz({ s: Number(r.statusCode), j, metin });
      });
    });
    q.setTimeout(30_000, () => q.destroy(new Error(`zaman aşımı: ${yol}`)));
    q.on('error', reddet);
    q.end(veri);
  });
}
const belirtec = (rol: 'Admin' | 'Sales'): string => `ic-${rol}|ic-${rol.toLowerCase()}@example.test|1`;
const kimlik = (rol: 'Admin' | 'Sales'): Record<string, string> => ({ authorization: `Bearer ${belirtec(rol)}` });

interface Satir { sinif: string; etiket: string; kova: number; adet: number }
const tablo = async (): Promise<Satir[]> =>
  (await pg().query('SELECT sinif, etiket, kova, sum(adet)::int AS adet FROM hiz_sayaclari GROUP BY sinif, etiket, kova')).rows as unknown as Satir[];
/** Yanıt sonu olayı istemci yanıtından sonra da gelebilir: beklenen satır görünene dek boşaltıp okumayı yineler. */
async function satirlariBekle(etiket: string, enAz = 1): Promise<Satir[]> {
  let bulunan: Satir[] = [];
  await bekle(async () => {
    await hizBosaltVeYaz({ query: (sql, p) => pg().query(sql, p) });
    bulunan = (await tablo()).filter(s => s.etiket === etiket);
    return bulunan.reduce((t, s) => t + s.adet, 0) >= enAz;
  }, 15_000, `sayaç satırı: ${etiket}`);
  return bulunan;
}

beforeAll(async () => {
  yuklemeDizini = fs.mkdtempSync(path.join(os.tmpdir(), 'hiz-tabani-'));
  process.env.PORT = '0';
  process.env.NODE_ENV = 'test';
  process.env.DATABASE_URL = 'postgres://sinama/yok';      // yalnız «PG var» dalını açar; havuz PGlite
  process.env.UPLOAD_DIR = yuklemeDizini;
  for (const ad of Object.keys(process.env)) {
    if (/^(STRIPE|RESEND|LUCA|SHOPIFY|SMTP|GEMINI|ANTHROPIC|MIKRO|IYZICO|TRENDYOL|HEPSIBURADA|DHL|UPS|FEDEX|YURTICI|MNG|ARAS|WHATSAPP|FIREBASE|GOOGLE_APPLICATION|OPS_|MAGAZA_)/.test(ad)) delete process.env[ad];
  }
  process.env.SESSION_TOKEN_SECRET = 'sinama-sirri';
  process.env.SERVER_TENANT_COMPANY_ID = 'KIRACIZQ';
  process.env.OPS_SUMMARY_TOKEN = JETON;
  globalThis.fetch = (async () => new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } })) as typeof fetch;

  const aralikCasusu = vi.spyOn(globalThis, 'setInterval');
  const dinleyiciCasusu = vi.spyOn(http, 'createServer');
  await import('../../server.ts');
  await bekle(() => dinleyiciCasusu.mock.results.some(r => r.type === 'return'), 150_000, 'sunucu dinleyicisi kuruldu');
  const cagri = dinleyiciCasusu.mock.calls.findIndex(a => typeof a[0] === 'function');
  uygulama = dinleyiciCasusu.mock.calls[cagri][0] as unknown as Uygulama;
  sunucu = dinleyiciCasusu.mock.results[cagri].value as http.Server;
  dinleyiciCasusu.mockRestore();
  await bekle(() => sunucu?.listening === true, 30_000, 'sunucu dinliyor');
  kapiNo = (sunucu.address() as AddressInfo).port;
  const sira = aralikCasusu.mock.calls.findIndex(a => typeof a[0] === 'function' && a[0].name === 'hizTuru');
  if (sira >= 0) {
    zamanlayici = {
      tur: aralikCasusu.mock.calls[sira][0] as () => void,
      ms: aralikCasusu.mock.calls[sira][1],
      donus: aralikCasusu.mock.results[sira].value as unknown as { hasRef: () => boolean },
    };
  }
  aralikCasusu.mockRestore();
  await bekle(async () => !!(await pg().query("SELECT to_regclass('hiz_sayaclari') AS d")).rows[0].d, 90_000, 'hız tablosu açıldı');

  const koy = (coll: string, id: string, data: Record<string, unknown>): Promise<unknown> =>
    pg().query('INSERT INTO docs (coll, id, data) VALUES ($1, $2, $3::jsonb)', [coll, id, JSON.stringify(data)]);
  for (const rol of ['Admin', 'Sales'] as const) await koy('users', `ic-${rol}`, { email: `ic-${rol.toLowerCase()}@example.test`, role: rol, companyId: 'KIRACIZQ' });
  await koy('orders', 'siparis-isareti-zq', { companyId: 'KIRACIZQ', status: 'Pending' });
  await koy('employees', 'per-isareti-zq', { companyId: 'KIRACIZQ', name: 'Örnek Personel' });
}, 240_000);

afterAll(async () => {
  globalThis.fetch = gercekFetch;
  const s = sunucu;
  if (s) { s.closeAllConnections(); await new Promise<void>(r => s.close(() => r())); }
  if (yuklemeDizini) fs.rmSync(yuklemeDizini, { recursive: true, force: true });
}, 30_000);

// ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
describe('istekler sayılır (gerçek zincir)', () => {
  it('tünelli PATCH `db-yazma` sınıfında, koleksiyon etiketiyle ve süre kovasında sayılır', async () => {
    const r = await istek('POST', '/api/db/orders/siparis-isareti-zq?sorgu=isareti-zq',
      { ...kimlik('Admin'), 'x-cetpa-method': 'PATCH' }, { note: 'deneme' });
    expect(r.s, r.metin).toBe(200);
    const satirlar = await satirlariBekle('PATCH orders');
    expect(satirlar).toHaveLength(1);
    expect(satirlar[0]).toMatchObject({ sinif: 'db-yazma', adet: 1 });
    expect(satirlar[0].kova).toBeGreaterThanOrEqual(0);
  });

  it('403 dönen istek süre tutulmadan `SONUC_4XX` olarak sayılır', async () => {
    const r = await istek('PATCH', '/api/db/employees/per-isareti-zq', kimlik('Sales'), { name: 'x' });
    expect(r.s, r.metin).toBe(403);
    expect(await satirlariBekle('PATCH employees')).toEqual([{ sinif: 'db-yazma', etiket: 'PATCH employees', kova: SONUC_4XX, adet: 1 }]);
  });

  it('uydurma koleksiyon adı etikete girmez: `diger`', async () => {
    await istek('GET', '/api/db/uydurmaIsaretiZq', kimlik('Admin'));
    const satirlar = await satirlariBekle('GET diger');
    expect(satirlar[0].sinif).toBe('db-okuma');
    expect((await tablo()).filter(s => s.etiket.includes('IsaretiZq'))).toEqual([]);
  });

  it('büyük harfle yazılmış mağaza yolu küçük harflisiyle AYNI etikete düşer', async () => {
    const a = await istek('POST', '/api/magaza/siparis-durumu', { origin: KOKEN }, {});
    const b = await istek('POST', '/API/MAGAZA/siparis-durumu', { origin: KOKEN }, {});
    expect(a.s, a.metin).toBe(b.s);
    const satirlar = await satirlariBekle('POST /api/magaza/siparis-durumu', 2);
    expect(satirlar.map(s => s.sinif)).toEqual(satirlar.map(() => 'okuyan-post'));
    expect((await tablo()).filter(s => /MAGAZA/.test(s.etiket))).toEqual([]);
  });

  it('akış isteği sayılmaz', async () => {
    await new Promise<void>((coz, reddet) => {
      const q = http.request({ host: '127.0.0.1', port: kapiNo, method: 'GET', agent: false,
        path: `/api/db/stream?colls=orders&init=*&token=${encodeURIComponent(belirtec('Admin'))}` }, r => {
        if (r.statusCode !== 200) { reddet(new Error(`akış ${r.statusCode}`)); return; }
        r.once('data', () => { q.destroy(); coz(); });
        r.on('error', () => { /* kapatılınca */ });
      });
      q.on('error', () => { /* kapatılınca */ });
      q.end();
    });
    await new Promise(r => setTimeout(r, 200));
    // İşaret isteği: akışın kapanışı işlendikten sonra yazılan satır görünene dek beklenir.
    await istek('GET', '/api/health');
    await satirlariBekle('GET /api/health');
    expect((await tablo()).filter(s => s.etiket.includes('stream'))).toEqual([]);
  });

  it('ops özeti `hiz` bloğunu jetonla verir; kiracı kimliği, belge kimliği, sorgu ve ham yol içermez', async () => {
    expect((await istek('GET', '/api/ops/summary')).s).toBe(401);
    // Kendi satırlarını kendi üretir: vaka tek başına koşunca da aynı sayıları görür.
    await hizBosaltVeYaz({ query: (sql, p) => pg().query(sql, p) });
    await pg().exec('DELETE FROM hiz_sayaclari');
    await istek('PATCH', '/api/db/orders/siparis-isareti-zq?sorgu=isareti-zq', kimlik('Admin'), { note: 'ozet' });
    await istek('PATCH', '/api/db/employees/per-isareti-zq', kimlik('Sales'), { name: 'x' });
    await satirlariBekle('PATCH orders');
    await satirlariBekle('PATCH employees');
    const r = await istek('GET', '/api/ops/summary', { 'x-ops-token': JETON });
    expect(r.s, r.metin).toBe(200);
    const hiz = r.j.hiz as Record<string, unknown>;
    expect(hiz).toMatchObject({ kovaSurumu: 1, pencere: { orneklenenGun: 0 } });
    expect(hiz.bugun).toMatchObject({ 'db-yazma': { n: 1, hata4: 1 } });
    expect(JSON.stringify(hiz)).not.toMatch(/KIRACIZQ|isareti|sorgu=|example\.test/i);
    // Etiket listesi yalnız önceki günlerden kurulur: gerçek isteklerin satırları pencereye taşınır ki iddia DOLU listede sınansın.
    await pg().exec('UPDATE hiz_sayaclari SET gun = gun - 1');
    const dun = (await istek('GET', '/api/ops/summary', { 'x-ops-token': JETON })).j.hiz as { etiketler: Array<{ etiket: string }> };
    expect(dun.etiketler.map(e => e.etiket)).toContain('PATCH orders');
    expect(JSON.stringify(dun)).not.toMatch(/KIRACIZQ|isareti|sorgu=|example\.test/i);
  });

  it('tablo yokken özet 200 kalır ve `hiz` = `{ hata: "tablo-yok" }`', async () => {
    await pg().exec('DROP TABLE hiz_sayaclari');
    try {
      const r = await istek('GET', '/api/ops/summary', { 'x-ops-token': JETON });
      expect(r.s, r.metin).toBe(200);
      expect(r.j.hiz).toEqual({ hata: 'tablo-yok' });
    } finally { await pg().exec(HIZ_TABLOSU_DDL); }
  });
});

describe('zamanlayıcı', () => {
  const yazimlar = (): number => sorgular().filter(s => s.includes('INSERT INTO hiz_sayaclari')).length;

  it('60 sn’liktir, süreci ayakta tutmaz (`unref`) ve bellekteki sayıları yazar; süren yazımın üstüne binmez', async () => {
    if (!zamanlayici) throw new Error('hız zamanlayıcısı kurulmamış');
    expect(zamanlayici.ms).toBe(60_000);
    expect(zamanlayici.donus.hasRef()).toBe(false);
    hizSayaci.bosalt();
    const once = yazimlar();
    hizSayaci.kaydet('okuma', 'GET /api/zamanlayici', 1);
    zamanlayici.tur();
    hizSayaci.kaydet('okuma', 'GET /api/zamanlayici', 1);
    zamanlayici.tur();                                        // önceki yazım sürüyor: atlanır
    expect(yazimlar()).toBe(once + 1);
    expect(hizSayaci.anahtarSayisi).toBe(1);
    await bekle(async () => {
      zamanlayici?.tur();
      return (await tablo()).some(s => s.etiket === 'GET /api/zamanlayici' && s.adet === 2);
    }, 15_000, 'sonraki tur yazdı');
  });
});

// ── Rota → sınıf kaydı ─────────────────────────────────────────────────────────────────────────────────────────────────────
/** Yığındaki alt yönlendiricilerin bağlandığı önekler; eşleşmeyen ya da belirsiz bir alt yönlendirici testi düşürür. */
const ALT_ONEKLER = ['/api/magaza', '/panel', '/bayi'];

function rotalar(): Array<{ yontem: string; desen: string }> {
  if (!uygulama) throw new Error('uygulama yakalanmadı');
  const bulunan: Array<{ yontem: string; desen: string }> = [];
  const gez = (yigin: Katman[], onek: string): void => {
    for (const k of yigin) {
      if (k.route) {
        const yollar = Array.isArray(k.route.path) ? k.route.path : [k.route.path];
        for (const y of yollar) {
          if (typeof y !== 'string') throw new Error(`dize olmayan rota yolu: ${String(y)}`);
          for (const [m, acik] of Object.entries(k.route.methods)) if (acik) bulunan.push({ yontem: m.toUpperCase(), desen: onek + y });
        }
        continue;
      }
      const alt = (k.handle as { stack?: Katman[] }).stack;
      if (!Array.isArray(alt)) continue;
      const uyan = ALT_ONEKLER.filter(o => k.match(`${o}/x`) && k.path === o);
      if (uyan.length !== 1) throw new Error(`alt yönlendiricinin öneki bulunamadı (${onek}): ${uyan.join(', ')}`);
      gez(alt, onek + uyan[0]);
    }
  };
  gez(uygulama.router.stack, '');
  return bulunan.filter(u => u.desen.startsWith('/api/'));
}

describe('rota → sınıf kaydı', () => {
  it('gerçek yığındaki HER `/api` rotasının sınıfı ve etiketi kayıt dosyasıyla birebir (yeni rota kaydı bilinçli güncellenir)', () => {
    const satirlar = rotalar()
      .sort((a, b) => kodSirasi(a.desen, b.desen) || kodSirasi(a.yontem, b.yontem))
      .map(({ yontem, desen }) => {
        const s = sinifla({ yontem, desen, koleksiyon: desen.startsWith('/api/db/:coll') ? 'orders' : undefined });
        return `${yontem} ${desen} :: ${s ? `${s.sinif} :: ${s.etiket}` : 'ölçülmez'}`;
      });
    expect(satirlar.length).toBeGreaterThan(200);
    expect(satirlar.some(s => s.startsWith('POST /api/magaza/bayi/'))).toBe(true);
    satirKaydiDogrula('hiz-rota-siniflari', satirlar);
  });
});

describe('kaynak çiti', () => {
  const satirlar = kodSatirlari(path.join(SRC_KOK, '..', 'server.ts'));
  const satirNo = (desen: RegExp): number[] => satirlar.filter(s => desen.test(s.kod)).map(s => s.n);
  const tek = (desen: RegExp): number => { const n = satirNo(desen); expect(n, String(desen)).toHaveLength(1); return n[0]; };

  it('ara katman TEK yerde; tünel ve istek kimliğinden SONRA, sel sınırlayıcısından ve `/api/db` rotalarından ÖNCE', () => {
    const baglama = tek(/^\s*app\.use\('\/api', hizOlcer\);$/);
    expect(satirNo(/\bhizOlcer\b/)).toEqual([tek(/^import \{ hizOlcer \}/), baglama]);
    expect(baglama).toBeGreaterThan(tek(/const override = req\.headers\['x-cetpa-method'\];/));
    expect(baglama).toBeGreaterThan(tek(/res\.setHeader\('X-Request-Id', rid\);/));
    expect(baglama).toBeLessThan(tek(/app\.use\('\/api', rateLimit\(\{/));
    expect(baglama).toBeLessThan(tek(/app\.get\('\/api\/db\/stream', /));
  });

  it('tablo, `docs` indekslerinin hemen ardından ve Mikro tablolarından önce açılır; zamanlayıcı `unref`', () => {
    const tabloAcilisi = tek(/try \{ await pgPool\.query\(HIZ_TABLOSU_DDL\); \}/);
    expect(tabloAcilisi).toBeGreaterThan(tek(/for \(const ddl of DOCS_INDEKS_DDL\) \{/));
    expect(tabloAcilisi).toBeLessThan(tek(/^\s*await initMikroTables\(\);/));
    tek(/setInterval\(hizTuru, 60_000\)\.unref\(\);/);
  });
});
