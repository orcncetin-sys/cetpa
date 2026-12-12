// @vitest-environment node
/**
 * alanSayimi.zincir.test.ts — `GET /api/ops/alan-sayimi` (YY-2.5a), GERÇEK `server.ts` + GERÇEK express zinciri + süreç içi PGlite
 * (gerçek `DOCS_TABLOSU_DDL`). Sahte havuzun göremediği şeyi ölçer: gerçek SQL'in sayıları. Canlıya, Firebase'e, Mikro'ya istek YOK;
 * sunucu `PORT=0` ile açılır, `afterAll`'da kapatılır. Düzenek `dekontFaturaKapisi.zincir.test.ts` ile AYNI kalıp.
 * Örnek veri uydurmadır (alan adları tablodandır, değerler değil).
 */
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { DOCS_TABLOSU_DDL } from './docsSema';
import { EKRAN_ALAN_VARSAYIMI } from '../lib/ekranAlanVarsayimi';

vi.mock('dotenv', () => ({ default: { config: () => ({ parsed: {} }) }, config: () => ({ parsed: {} }) }));
vi.mock('pg-boss', () => ({
  PgBoss: class { on() {} async start() {} async createQueue() {} async work() {} async send() { return null; } async stop() {} },
}));
vi.mock('node-cron', () => ({ default: { schedule: () => ({ stop() {}, start() {} }), validate: () => true } }));
vi.mock('vite', () => ({ createServer: async () => ({ middlewares: (_q: unknown, _s: unknown, n: () => void) => n() }) }));
vi.mock('pg', async () => {
  const { PGlite } = await import('@electric-sql/pglite');
  const db = new PGlite();
  (globalThis as Record<string, unknown>).__alanSayimiPg = db;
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

vi.setConfig({ testTimeout: 90_000, hookTimeout: 90_000 });

interface Pg { query: (sql: string, p?: unknown[]) => Promise<{ rows: Array<Record<string, unknown>> }>; exec: (sql: string) => Promise<unknown> }
interface Katman { name?: string; method?: string; handle: (...a: unknown[]) => unknown; route?: { path: unknown; methods: Record<string, boolean>; stack: Katman[] } }
interface Uygulama { router: { stack: Katman[] } }
const pg = (): Pg => (globalThis as Record<string, unknown>).__alanSayimiPg as Pg;

let sunucu: http.Server | undefined;
let uygulama: Uygulama | undefined;
let kapiNo = 0;
let yuklemeDizini = '';
const gercekFetch = globalThis.fetch;
const JETON = 'alan-sayimi-sinama-jetonu';
const YOL = '/api/ops/alan-sayimi';

interface Yanit { s: number; j: Record<string, unknown>; metin: string }
let ipSayaci = 0;
function istek(yol: string, basliklar: Record<string, string> = {}): Promise<Yanit> {
  ipSayaci++;
  return new Promise((coz, reddet) => {
    const q = http.request({ host: '127.0.0.1', port: kapiNo, method: 'GET', path: yol, agent: false, headers: { 'X-Forwarded-For': `10.0.${(ipSayaci >> 8) & 255}.${ipSayaci & 255}`, ...basliklar } }, r => {
      const durum = r.statusCode;
      if (durum === undefined) { reddet(new Error(`durum kodu yok: ${yol}`)); return; }
      const parcalar: Buffer[] = [];
      r.on('data', (p: Buffer) => parcalar.push(p));
      r.on('end', () => {
        const metin = Buffer.concat(parcalar).toString('utf8');
        let j: Record<string, unknown> = {};
        try { const o: unknown = JSON.parse(metin); if (o && typeof o === 'object' && !Array.isArray(o)) j = o as Record<string, unknown>; } catch { /* düz metin */ }
        coz({ s: durum, j, metin });
      });
    });
    q.setTimeout(30_000, () => q.destroy(new Error(`zaman aşımı: ${yol}`)));
    q.on('error', reddet);
    q.end();
  });
}
const bekle = async (kosul: () => boolean | Promise<boolean>, ms: number, ne: string): Promise<void> => {
  const son = Date.now() + ms;
  while (Date.now() < son) { if (await kosul()) return; await new Promise(r => setTimeout(r, 25)); }
  throw new Error(`beklenen olmadı (${ms} ms): ${ne}`);
};
/** `ham`: belge kökü olduğu gibi JSON'a çevrilir (nesne olmayan kök de olabilir). */
const belgeKoy = (coll: string, id: string, ham: unknown): Promise<unknown> =>
  pg().query('INSERT INTO docs (coll, id, data) VALUES ($1, $2, $3::jsonb) ON CONFLICT (coll, id) DO UPDATE SET data = EXCLUDED.data', [coll, id, JSON.stringify(ham)]);
const sayac = (): Promise<Yanit> => istek(YOL, { 'X-Ops-Token': JETON });

interface AlanCikti { beklenen: string; zorunlu: boolean; yok: number; nul: number; metin: number; bos: number; sayi: number; mantiksal: number; nesne: number; dizi: number; uygunsuz: number }
interface KolCikti { toplam: number; etiketsiz: number; uygunsuzSatir: number; alanlar: Record<string, AlanCikti> }
interface Govde { success: boolean; koleksiyonlar: Record<string, KolCikti | { hata: true }>; ozet: { koleksiyon: number; olculen: number; bos: number; hatali: string[]; tamam: boolean; uygunsuzAlan: number; uygunsuzSatirToplami: number } }
/** Beklenen alan sayaçlarının kısmi kaydı (yazılmayan sayaç ayrıca denetlenmez; toplam değişmezi hepsini kapsar). */
const a = (o: Partial<AlanCikti>): Partial<AlanCikti> => o;

beforeAll(async () => {
  yuklemeDizini = fs.mkdtempSync(path.join(os.tmpdir(), 'alan-sayimi-'));
  process.env.PORT = '0';
  process.env.NODE_ENV = 'test';
  process.env.DATABASE_URL = 'postgres://sinama/yok';
  process.env.SESSION_TOKEN_SECRET = 'sinama-sirri';
  process.env.UPLOAD_DIR = yuklemeDizini;
  for (const ad of Object.keys(process.env)) {
    if (/^(STRIPE|RESEND|LUCA|SHOPIFY|SMTP|GEMINI|ANTHROPIC|MIKRO|IYZICO|TRENDYOL|HEPSIBURADA|DHL|UPS|FEDEX|YURTICI|MNG|ARAS|WHATSAPP|FIREBASE|GOOGLE_APPLICATION|OPS_|SERVER_TENANT_|SUPER_ADMIN)/.test(ad)) delete process.env[ad];
  }
  process.env.OPS_SUMMARY_TOKEN = JETON;
  globalThis.fetch = (async () => new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } })) as typeof fetch;

  await import('pg');
  await pg().exec(DOCS_TABLOSU_DDL);
  const dinleyiciCasusu = vi.spyOn(http, 'createServer');
  await import('../../server.ts');
  await bekle(() => dinleyiciCasusu.mock.results.some(r => r.type === 'return'), 80_000, 'sunucu dinleyicisi kuruldu');
  const cagri = dinleyiciCasusu.mock.calls.findIndex(x => typeof x[0] === 'function');
  uygulama = dinleyiciCasusu.mock.calls[cagri][0] as unknown as Uygulama;
  sunucu = dinleyiciCasusu.mock.results[cagri].value as http.Server;
  dinleyiciCasusu.mockRestore();
  await bekle(() => sunucu?.listening === true, 30_000, 'sunucu dinliyor');
  kapiNo = (sunucu.address() as AddressInfo).port;
  await bekle(async () => !!(await pg().query("SELECT to_regclass('docs') AS d")).rows[0].d, 60_000, 'tablolar hazır');
}, 90_000);

afterAll(async () => {
  globalThis.fetch = gercekFetch;
  const s = sunucu;
  if (s) { s.closeAllConnections(); await new Promise<void>(r => s.close(() => r())); }
  if (yuklemeDizini) fs.rmSync(yuklemeDizini, { recursive: true, force: true });
}, 90_000);

const alanlariDogrula = (k: KolCikti, ad: string, beklenen: Record<string, Partial<AlanCikti>>): void => {
  for (const [alan, deger] of Object.entries(beklenen)) expect(k.alanlar[alan], `${ad}.${alan}`).toMatchObject(deger);
};

describe('GET /api/ops/alan-sayimi — gerçek zincir ve gerçek SQL', () => {
  it('boş `docs`: bütün tablo toplam 0; hatalı yok; `tamam: true`; `bos` = koleksiyon sayısı', async () => {
    const r = await sayac();
    expect(r.s, r.metin).toBe(200);
    const g = r.j as unknown as Govde;
    const kolSayisi = Object.keys(EKRAN_ALAN_VARSAYIMI).length;
    expect(Object.keys(g.koleksiyonlar)).toEqual(Object.keys(EKRAN_ALAN_VARSAYIMI));
    for (const [ad, k] of Object.entries(g.koleksiyonlar)) {
      expect('hata' in k, ad).toBe(false);
      const kol = k as KolCikti;
      expect([ad, kol.toplam, kol.etiketsiz, kol.uygunsuzSatir]).toEqual([ad, 0, 0, 0]);
    }
    expect(g.ozet).toEqual({ koleksiyon: kolSayisi, olculen: kolSayisi, bos: kolSayisi, hatali: [], tamam: true, uygunsuzAlan: 0, uygunsuzSatirToplami: 0 });
  });

  it('jetonsuz 401, `?token=` 401; rota zinciri tek halka (ara katman yok)', async () => {
    expect((await istek(YOL)).s).toBe(401);
    expect((await istek(`${YOL}?token=${JETON}`)).s).toBe(401);
    expect((await istek(`${YOL}?token=${JETON}`, { 'X-Ops-Token': 'yanlis' })).s).toBe(401);
    if (!uygulama) throw new Error('uygulama yakalanmadı');
    const bulunan: Katman[] = [];
    const gez = (yigin: Katman[]): void => {
      for (const k of yigin) {
        const alt = (k.handle as unknown as { stack?: Katman[] }).stack;
        if (!k.route) { if (Array.isArray(alt)) gez(alt); continue; }
        if (k.route.path === YOL && k.route.methods.get) bulunan.push(k);
      }
    };
    gez(uygulama.router.stack);
    expect(bulunan).toHaveLength(1);
    expect(bulunan[0].route?.stack).toHaveLength(1);
  });

  it('belgeler: alan var / yok / null / boş dize / sayı / nesne / dizi, `companyId`siz ve nesne olmayan kök — her sayı tek tek', async () => {
    const tam = { checkNo: 'N1', drawer: 'Örnek A', dueDate: '2026-01-01', type: 'cek', companyId: 'k1' };
    await belgeKoy('checks', 'c1', tam);
    await belgeKoy('checks', 'c2', {});                                                                  // etiketsiz, hiç alan yok
    await belgeKoy('checks', 'c3', { checkNo: null, drawer: '', dueDate: 5, type: true, companyId: 'k1' });
    await belgeKoy('checks', 'c4', { checkNo: {}, drawer: [], dueDate: 'x', type: 'x', companyId: 'k1' });
    await belgeKoy('checks', 'c5', []);                                                                  // kök dizi
    await belgeKoy('checks', 'c6', 'düz metin');                                                         // kök dizge
    await belgeKoy('checks', 'c7', { dueDate: 'x', type: 'x', companyId: 'k1' });                        // iki alan eksik
    // Kök nesne değil ve içeriği bir ALAN ADI: `data ? alan` bu iki belgede doğru döner, `jsonb_typeof(data->alan)` NULL kalır.
    // `yok` tanımı anahtar varlığına çevrilirse yedi sayacın toplamı `toplam`dan küçük kalır (aşağıdaki değişmez yakalar).
    await belgeKoy('checks', 'c8', ['checkNo']);                                                         // kök dizi, öğesi alan adı
    await belgeKoy('checks', 'c9', 'drawer');                                                            // kök dizge, değeri alan adı

    await belgeKoy('journalEntries', 'j1', { aciklama: 'a', 'fiş': 'F1', debitHesap: '100', alacakHesap: '200', kategori: 'k', companyId: 'k1' });
    await belgeKoy('journalEntries', 'j2', { aciklama: 'a', 'fiş': 7, debitHesap: '100', alacakHesap: '200', kategori: 'k', companyId: 'k1' });
    await belgeKoy('journalEntries', 'j3', { aciklama: 'a', debitHesap: '100', alacakHesap: '200', kategori: 'k', companyId: 'k1' });

    await belgeKoy('vehiclePositions', 'v1', { lat: 1.5, lng: 2, companyId: 'k1' });
    await belgeKoy('vehiclePositions', 'v2', { lat: null, lng: '3', companyId: 'k1' });
    await belgeKoy('vehiclePositions', 'v3', { lat: 4, companyId: 'k1' });

    await belgeKoy('leads', 'l1', { name: 'A', activities: [], companyId: 'k1' });
    await belgeKoy('leads', 'l2', { name: 'B', companyId: 'k1' });                                       // zorunlu olmayan dizi yok: uygunsuz değil
    await belgeKoy('leads', 'l3', { name: 'C', activities: null, companyId: 'k1' });                     // null: uygunsuz değil
    await belgeKoy('leads', 'l4', { activities: 'x', companyId: 'k1' });                                 // ad yok + dizi yerine metin: bir satır, iki alan

    const r = await sayac();
    expect(r.s, r.metin).toBe(200);
    const g = r.j as unknown as Govde;
    const kol = (ad: string): KolCikti => {
      const k = g.koleksiyonlar[ad];
      if ('hata' in k) throw new Error(`${ad} düştü`);
      return k;
    };

    const checks = kol('checks');
    expect([checks.toplam, checks.etiketsiz, checks.uygunsuzSatir]).toEqual([9, 5, 8]);
    alanlariDogrula(checks, 'checks', {
      checkNo: a({ yok: 6, nul: 1, metin: 1, bos: 0, sayi: 0, mantiksal: 0, nesne: 1, dizi: 0, uygunsuz: 8 }),
      drawer: a({ yok: 6, nul: 0, metin: 2, bos: 1, sayi: 0, mantiksal: 0, nesne: 0, dizi: 1, uygunsuz: 7 }),
      dueDate: a({ yok: 5, nul: 0, metin: 3, bos: 0, sayi: 1, mantiksal: 0, nesne: 0, dizi: 0, uygunsuz: 6 }),
      type: a({ yok: 5, nul: 0, metin: 3, bos: 0, sayi: 0, mantiksal: 1, nesne: 0, dizi: 0, uygunsuz: 6 }),
    });

    const gunluk = kol('journalEntries');
    expect([gunluk.toplam, gunluk.etiketsiz, gunluk.uygunsuzSatir]).toEqual([3, 0, 2]);
    alanlariDogrula(gunluk, 'journalEntries', {
      'fiş': a({ yok: 1, metin: 1, sayi: 1, uygunsuz: 2 }),
      aciklama: a({ metin: 3, uygunsuz: 0 }),
      kategori: a({ metin: 3, uygunsuz: 0 }),
    });

    const arac = kol('vehiclePositions');
    expect([arac.toplam, arac.uygunsuzSatir]).toEqual([3, 2]);
    alanlariDogrula(arac, 'vehiclePositions', {
      lat: a({ sayi: 2, nul: 1, yok: 0, uygunsuz: 1 }),
      lng: a({ sayi: 1, metin: 1, yok: 1, uygunsuz: 2 }),
    });

    const aday = kol('leads');
    expect([aday.toplam, aday.uygunsuzSatir]).toEqual([4, 1]);
    alanlariDogrula(aday, 'leads', {
      name: a({ metin: 3, yok: 1, uygunsuz: 1 }),
      activities: a({ dizi: 1, yok: 1, nul: 1, metin: 1, uygunsuz: 1 }),
    });
    // Bir satırda iki alan uygunsuz: satır sayısı 1, alan toplamı 2.
    expect(Object.values(aday.alanlar).reduce((t, x) => t + x.uygunsuz, 0)).toBe(2);
    expect(aday.uygunsuzSatir).toBe(1);

    // Değişmez: her alanda yedi tür sayacının toplamı `toplam`a eşit (gerçek SQL, bütün tablo).
    for (const [ad, k] of Object.entries(g.koleksiyonlar)) {
      const kk = k as KolCikti;
      for (const [alan, x] of Object.entries(kk.alanlar)) {
        expect(x.yok + x.nul + x.metin + x.sayi + x.mantiksal + x.nesne + x.dizi, `${ad}.${alan}`).toBe(kk.toplam);
      }
    }
    const dolu = ['checks', 'journalEntries', 'vehiclePositions', 'leads'].length;
    expect(g.ozet).toMatchObject({ olculen: Object.keys(EKRAN_ALAN_VARSAYIMI).length, bos: Object.keys(EKRAN_ALAN_VARSAYIMI).length - dolu, hatali: [], tamam: true, uygunsuzSatirToplami: 8 + 2 + 2 + 1 });
    expect(g.ozet.uygunsuzAlan).toBe(4 + 1 + 2 + 2);
    // Yanıtta değer, kimlik, kiracı yok.
    for (const yasak of ['Örnek A', 'k1', 'c1', 'düz metin', '2026-01-01']) expect(r.metin).not.toContain(yasak);
  });
});
