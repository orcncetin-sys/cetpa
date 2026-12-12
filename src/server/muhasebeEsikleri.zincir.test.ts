// @vitest-environment node
/**
 * muhasebeEsikleri.zincir.test.ts — `settings/muhasebeEsikleri` (onay limiti + tahsilat hatırlatma günleri; O4-B3, 08.12.2026)
 * KİRACIYA ÖZEL saklanır, GERÇEK `server.ts` + GERÇEK express zinciri + PGlite (kalıp: geceFaturadanSiparis.zincir.test.ts).
 *
 * NEDEN GERÇEK ZİNCİR: anahtarın `PER_COMPANY_SETTINGS`'e girmesi tek satırdır ve «yazıldı ama bağlanmadı» riski taşır: girmezse
 * ayar GLOBAL belge (`muhasebeEsikleri`) olur ve bir firmanın eşiği öbürünün ekranına akardı. Burada ölçülen: Yönetici yazar →
 * belge `<kiracı>__muhasebeEsikleri`; global belge DOĞMAZ; başka kiracının Yöneticisi kendi belgesini görür; yazma yetkisi
 * DEĞİŞMEDİ (Satış rolü 403).
 * SAHTE OLANLAR: belirteç doğrulayıcısı, `pg` (PGlite), pg-boss, node-cron, vite, dotenv; dışarı fetch kapalı.
 */
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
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
  (globalThis as Record<string, unknown>).__esikPg = db;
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

vi.setConfig({ testTimeout: 120_000, hookTimeout: 240_000 });

interface Pg { query: (sql: string, p?: unknown[]) => Promise<{ rows: Array<Record<string, unknown>> }> }
const pg = (): Pg => (globalThis as Record<string, unknown>).__esikPg as Pg;
let sunucu: http.Server | undefined;
let kapiNo = 0;
let yuklemeDizini = '';
const gercekFetch = globalThis.fetch;
const eposta = (uid: string): string => `${uid.toLowerCase()}@example.test`;
const kimlik = (uid: string) => ({ Authorization: `Bearer ${uid}|${eposta(uid)}|1` });
let ipSayaci = 0;

interface Yanit { s: number; j: Record<string, unknown>; metin: string }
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
        coz({ s: durum, j, metin });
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
const ayarKimlikleri = async (): Promise<string[]> =>
  (await pg().query("SELECT id FROM docs WHERE coll = 'settings' AND id LIKE '%muhasebeEsikleri' ORDER BY id")).rows.map(r => String(r.id));

beforeAll(async () => {
  yuklemeDizini = fs.mkdtempSync(path.join(os.tmpdir(), 'esikler-'));
  process.env.PORT = '0';
  process.env.NODE_ENV = 'test';
  process.env.DATABASE_URL = 'postgres://sinama/yok';
  process.env.SESSION_TOKEN_SECRET = 'sinama-sirri';
  process.env.UPLOAD_DIR = yuklemeDizini;
  for (const ad of Object.keys(process.env)) {
    if (/^(STRIPE|RESEND|LUCA|SHOPIFY|SMTP|GEMINI|ANTHROPIC|MIKRO|IYZICO|TRENDYOL|HEPSIBURADA|DHL|UPS|FEDEX|YURTICI|MNG|ARAS|WHATSAPP|FIREBASE|GOOGLE_APPLICATION|OPS_|SERVER_TENANT_|SUPER_ADMIN)/.test(ad)) delete process.env[ad];
  }
  process.env.SUPER_ADMIN_EMAILS = eposta('esik-sup');   // süper yönetici denetimi için (yukarıdaki temizlikten SONRA)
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
    const r = await pg().query("SELECT to_regclass('docs') AS d");
    return !!r.rows[0].d;
  }, 60_000, 'tablolar hazır');
  await belgeKoy('users', 'esik-adm-a', { email: eposta('esik-adm-a'), role: 'Admin', companyId: 'FIRMA-A' });
  await belgeKoy('users', 'esik-adm-b', { email: eposta('esik-adm-b'), role: 'Admin', companyId: 'FIRMA-B' });
  await belgeKoy('users', 'esik-satis', { email: eposta('esik-satis'), role: 'Sales', companyId: 'FIRMA-A' });
  await belgeKoy('users', 'esik-muh-a', { email: eposta('esik-muh-a'), role: 'Accounting', companyId: 'FIRMA-A' });
  await belgeKoy('users', 'esik-mud-a', { email: eposta('esik-mud-a'), role: 'Manager', companyId: 'FIRMA-A' });
  await belgeKoy('users', 'esik-muh-c', { email: eposta('esik-muh-c'), role: 'Accounting', companyId: 'FIRMA-C' });
  await belgeKoy('users', 'esik-adm-e', { email: eposta('esik-adm-e'), role: 'Admin', companyId: 'FIRMA-E' });
  await belgeKoy('users', 'esik-mud-e', { email: eposta('esik-mud-e'), role: 'Manager', companyId: 'FIRMA-E' });
  await belgeKoy('users', 'esik-muh-e', { email: eposta('esik-muh-e'), role: 'Accounting', companyId: 'FIRMA-E' });
  await belgeKoy('users', 'esik-satis-e', { email: eposta('esik-satis-e'), role: 'Sales', companyId: 'FIRMA-E' });
  await belgeKoy('users', 'esik-sup', { email: eposta('esik-sup'), role: 'Manager', companyId: 'FIRMA-E' });
  await belgeKoy('users', 'esik-muh-d', { email: eposta('esik-muh-d'), role: 'Accounting', companyId: 'FIRMA-D' });
});
afterAll(async () => {
  globalThis.fetch = gercekFetch;
  await new Promise<void>(c => (sunucu ? sunucu.close(() => c()) : c()));
  fs.rmSync(yuklemeDizini, { recursive: true, force: true });
});

describe('settings/muhasebeEsikleri — kiracıya özel ayar (O4-B3)', () => {
  it('Yönetici yazar → belge <kiracı>__muhasebeEsikleri; global belge doğmaz; öteki kiracı kendi değerini görür', async () => {
    const a = await istek('PUT', '/api/db/settings/muhasebeEsikleri?merge=1', kimlik('esik-adm-a'), { onayLimiti: 75000, hatirlatmaGunleri: [5, 10, 20] });
    expect(a.s, a.metin).toBe(200);
    const b = await istek('PUT', '/api/db/settings/muhasebeEsikleri?merge=1', kimlik('esik-adm-b'), { onayLimiti: 20000 });
    expect(b.s, b.metin).toBe(200);
    expect(await ayarKimlikleri()).toEqual(['FIRMA-A__muhasebeEsikleri', 'FIRMA-B__muhasebeEsikleri']);

    const okuA = await istek('GET', '/api/db/settings/muhasebeEsikleri', kimlik('esik-adm-a'));
    expect(okuA.s, okuA.metin).toBe(200);
    expect(okuA.j.data).toMatchObject({ onayLimiti: 75000, hatirlatmaGunleri: [5, 10, 20] });
    const okuB = await istek('GET', '/api/db/settings/muhasebeEsikleri', kimlik('esik-adm-b'));
    expect((okuB.j.data as Record<string, unknown>).onayLimiti).toBe(20000);
    expect((okuB.j.data as Record<string, unknown>).hatirlatmaGunleri).toBeUndefined();
  });

  it('yazma yetkisi DEĞİŞMEDİ: Satış rolü ayara yazamaz (403)', async () => {
    const r = await istek('PUT', '/api/db/settings/muhasebeEsikleri?merge=1', kimlik('esik-satis'), { onayLimiti: 1 });
    expect(r.s, r.metin).toBe(403);
    const belge = (await pg().query("SELECT data FROM docs WHERE coll = 'settings' AND id = 'FIRMA-A__muhasebeEsikleri'")).rows[0].data as Record<string, unknown>;
    expect(belge.onayLimiti).toBe(75000);
  });
});

/**
 * D1 (08.12.2026) — Muhasebe rolü kayıtlı eşiği OKUYAMIYORDU: `settings` yalnız Yönetici / Müdür'e açık. Okuma artık rol kapılı
 * salt okuma ucundan: `GET /api/muhasebe/esikler` (kapı: Yönetici + Müdür + Muhasebe; yazma kuralı değişmedi).
 */
describe('GET /api/muhasebe/esikler — salt okuma ucu (D1)', () => {
  const YOL = '/api/muhasebe/esikler';

  it('Yönetici kaydeder → Muhasebe rolü AYNI değeri uçtan okur (kayitli: true); Müdür de okur', async () => {
    const y = await istek('PUT', '/api/db/settings/muhasebeEsikleri?merge=1', kimlik('esik-adm-a'), { onayLimiti: 100000, hatirlatmaGunleri: [4, 8, 16] });
    expect(y.s, y.metin).toBe(200);
    // Eski yol: Muhasebe `settings` belgesini doğrudan OKUYAMAZ (bu değişmedi; kök neden).
    const dogrudan = await istek('GET', '/api/db/settings/muhasebeEsikleri', kimlik('esik-muh-a'));
    expect(dogrudan.s).toBe(403);
    for (const uid of ['esik-muh-a', 'esik-mud-a', 'esik-adm-a']) {
      const r = await istek('GET', YOL, kimlik(uid));
      expect(r.s, `${uid}: ${r.metin}`).toBe(200);
      expect(r.j).toMatchObject({ onayLimiti: 100000, hatirlatmaGunleri: [4, 8, 16], kayitli: true });
    }
  });

  it('oturumsuz istek 401; Satış rolü 403', async () => {
    expect((await istek('GET', YOL, {})).s).toBe(401);
    const r = await istek('GET', YOL, kimlik('esik-satis'));
    expect(r.s, r.metin).toBe(403);
    expect(r.j.onayLimiti).toBeUndefined();
  });

  it('kiracı süzgeci: her kiracı KENDİ değerini görür; global (kiracısız) belge sızmaz', async () => {
    await belgeKoy('settings', 'muhasebeEsikleri', { onayLimiti: 999999, hatirlatmaGunleri: [1, 2, 3] });   // eski global belge
    await belgeKoy('settings', 'FIRMA-D__muhasebeEsikleri', { onayLimiti: 20000, hatirlatmaGunleri: [2, 4, 6] });
    const a = await istek('GET', YOL, kimlik('esik-muh-a'));
    expect(a.j).toMatchObject({ onayLimiti: 100000, hatirlatmaGunleri: [4, 8, 16] });
    const d = await istek('GET', YOL, kimlik('esik-muh-d'));
    expect(d.j).toMatchObject({ onayLimiti: 20000, hatirlatmaGunleri: [2, 4, 6], kayitli: true });
  });

  it('belge yok → varsayılanlar ve kayitli: false (global belge olsa bile)', async () => {
    const r = await istek('GET', YOL, kimlik('esik-muh-c'));
    expect(r.s, r.metin).toBe(200);
    expect(r.j).toMatchObject({ onayLimiti: 50000, hatirlatmaGunleri: [7, 14, 30], kayitli: false });
  });

  it('bozuk alan → yalnız o alan varsayılan; sağlam alan korunur', async () => {
    await belgeKoy('settings', 'FIRMA-C__muhasebeEsikleri', { onayLimiti: -5, hatirlatmaGunleri: [3, 6, 9] });
    const r = await istek('GET', YOL, kimlik('esik-muh-c'));
    expect(r.j).toMatchObject({ onayLimiti: 50000, hatirlatmaGunleri: [3, 6, 9] });
    await belgeKoy('settings', 'FIRMA-C__muhasebeEsikleri', { onayLimiti: 'çok', hatirlatmaGunleri: [] });
    const r2 = await istek('GET', YOL, kimlik('esik-muh-c'));
    expect(r2.j).toMatchObject({ onayLimiti: 50000, hatirlatmaGunleri: [7, 14, 30], kayitli: false });
  });

  it('yazma kuralı DEĞİŞMEDİ: Muhasebe rolü ayara yazamaz (403), değer yerinde', async () => {
    const w = await istek('PUT', '/api/db/settings/muhasebeEsikleri?merge=1', kimlik('esik-muh-a'), { onayLimiti: 1 });
    expect(w.s, w.metin).toBe(403);
    const r = await istek('GET', YOL, kimlik('esik-muh-a'));
    expect(r.j.onayLimiti).toBe(100000);
  });
});

/**
 * ONAY LİMİTİNİ YALNIZ YÖNETİCİ DEĞİŞTİRİR (13.12.2026): `settings` yazma hakkı Yönetici + Müdür'dedir (değişmedi); ama belgedeki
 * `onayLimiti` DEĞERİNİ değiştiren yazma (PUT / PATCH) ve belgeyi silme (limit varsayılana döner) yalnız Yönetici / süper yönetici.
 * `hatirlatmaGunleri` ve limitin aynı kaldığı yazmalar Müdür'e açık. Hepsi kiracıya özel gerçek anahtar (`FIRMA-E__…`) üstünde.
 */
describe('onay limiti — yalnız Yönetici değiştirir', () => {
  const YOL = '/api/db/settings/muhasebeEsikleri';
  const GERCEK = 'FIRMA-E__muhasebeEsikleri';
  const MESAJ = 'Onay limiti yalnız Yönetici tarafından değiştirilebilir.';
  const belge = async (): Promise<Record<string, unknown> | undefined> =>
    (await pg().query("SELECT data FROM docs WHERE coll = 'settings' AND id = $1", [GERCEK])).rows[0]?.data as Record<string, unknown> | undefined;
  const sifirla = (): Promise<unknown> => belgeKoy('settings', GERCEK, { onayLimiti: 60000, hatirlatmaGunleri: [7, 14, 30], companyId: 'FIRMA-E' });

  it('Müdür PATCH ile limiti değiştiremez: 403, ileti açık, değer yerinde', async () => {
    await sifirla();
    const r = await istek('PATCH', YOL, kimlik('esik-mud-e'), { onayLimiti: 1 });
    expect(r.s, r.metin).toBe(403);
    expect(r.j.error).toBe(MESAJ);
    expect((await belge())?.onayLimiti).toBe(60000);
  });

  it('Müdür PUT (birleştirmeli ve birleştirmesiz) ile limiti değiştiremez', async () => {
    await sifirla();
    const a = await istek('PUT', `${YOL}?merge=1`, kimlik('esik-mud-e'), { onayLimiti: 1 });
    expect(a.s, a.metin).toBe(403);
    const b = await istek('PUT', YOL, kimlik('esik-mud-e'), { onayLimiti: 1, hatirlatmaGunleri: [7, 14, 30] });
    expect(b.s, b.metin).toBe(403);
    expect(await belge()).toMatchObject({ onayLimiti: 60000, hatirlatmaGunleri: [7, 14, 30] });
  });

  it('Müdür PUT ile limit alanını DÜŞÜREMEZ (birleştirmesiz yazım alanı siler)', async () => {
    await sifirla();
    const r = await istek('PUT', YOL, kimlik('esik-mud-e'), { hatirlatmaGunleri: [1, 2, 3] });
    expect(r.s, r.metin).toBe(403);
    expect((await belge())?.onayLimiti).toBe(60000);
  });

  it('Müdür limiti aynı bırakıp hatırlatma günlerini değiştirir (PATCH, PUT, iki alan birlikte aynı limitle): 200', async () => {
    await sifirla();
    const a = await istek('PATCH', YOL, kimlik('esik-mud-e'), { hatirlatmaGunleri: [3, 6, 9] });
    expect(a.s, a.metin).toBe(200);
    const b = await istek('PUT', `${YOL}?merge=1`, kimlik('esik-mud-e'), { hatirlatmaGunleri: [4, 8, 12] });
    expect(b.s, b.metin).toBe(200);
    const c = await istek('PATCH', YOL, kimlik('esik-mud-e'), { onayLimiti: 60000, hatirlatmaGunleri: [5, 10, 15] });
    expect(c.s, c.metin).toBe(200);
    const d = await istek('PUT', YOL, kimlik('esik-mud-e'), { onayLimiti: 60000, hatirlatmaGunleri: [6, 12, 18] });
    expect(d.s, d.metin).toBe(200);
    expect(await belge()).toMatchObject({ onayLimiti: 60000, hatirlatmaGunleri: [6, 12, 18] });
  });

  it('Müdür limiti METİN olarak yollayamaz (tür değişimi de değişikliktir): 403, değer yerinde', async () => {
    await sifirla();
    const a = await istek('PATCH', YOL, kimlik('esik-mud-e'), { onayLimiti: '60000' });
    expect(a.s, a.metin).toBe(403);
    const b = await istek('PUT', `${YOL}?merge=1`, kimlik('esik-mud-e'), { onayLimiti: '60000' });
    expect(b.s, b.metin).toBe(403);
    expect((await belge())?.onayLimiti).toBe(60000);
  });

  // Karşılaştırmanın tabanı kiracının KENDİ belgesidir (okuma ucunun baktığı belge). Belge yokken birleştirme tabanı eski ortak
  // belgeden okunur; oradaki limit kiracıya Müdür yazımıyla taşınırsa etkin limit Yönetici olmadan değişmiş olurdu.
  it('kiracının kendi belgesi yokken eski ortak belgedeki limit Müdür yazımıyla kiracıya TAŞINMAZ: 403, belge doğmaz; Yönetici yazar', async () => {
    await pg().query("DELETE FROM docs WHERE coll = 'settings' AND id = $1", [GERCEK]);
    await belgeKoy('settings', 'muhasebeEsikleri', { onayLimiti: 999999, hatirlatmaGunleri: [1, 2, 3] });
    const a = await istek('PATCH', YOL, kimlik('esik-mud-e'), { hatirlatmaGunleri: [3, 6, 9] });
    expect(a.s, a.metin).toBe(403);
    expect(a.j.error).toBe(MESAJ);
    const b = await istek('PUT', `${YOL}?merge=1`, kimlik('esik-mud-e'), { hatirlatmaGunleri: [3, 6, 9] });
    expect(b.s, b.metin).toBe(403);
    expect(await belge()).toBeUndefined();
    const oku = await istek('GET', '/api/muhasebe/esikler', kimlik('esik-mud-e'));
    expect(oku.j).toMatchObject({ onayLimiti: 50000, kayitli: false });
    // Müdür, eski ortak belge yokken (birleştirme tabanı boş) hatırlatma günlerini yazabilir: limit alanı hiç doğmaz.
    await pg().query("DELETE FROM docs WHERE coll = 'settings' AND id = 'muhasebeEsikleri'");
    const c = await istek('PATCH', YOL, kimlik('esik-mud-e'), { hatirlatmaGunleri: [3, 6, 9] });
    expect(c.s, c.metin).toBe(200);
    expect(await belge()).toMatchObject({ hatirlatmaGunleri: [3, 6, 9] });
    expect((await belge())?.onayLimiti).toBeUndefined();
    // Yönetici eski ortak belge varken de yazar (birleştirme tabanı değişmedi).
    await pg().query("DELETE FROM docs WHERE coll = 'settings' AND id = $1", [GERCEK]);
    await belgeKoy('settings', 'muhasebeEsikleri', { onayLimiti: 999999, hatirlatmaGunleri: [1, 2, 3] });
    const y = await istek('PATCH', YOL, kimlik('esik-adm-e'), { hatirlatmaGunleri: [4, 8, 12] });
    expect(y.s, y.metin).toBe(200);
    expect(await belge()).toMatchObject({ onayLimiti: 999999, hatirlatmaGunleri: [4, 8, 12] });
  });

  it('Müdür belgeyi SİLEMEZ (limit varsayılana dönerdi): 403, belge duruyor', async () => {
    await sifirla();
    const r = await istek('DELETE', YOL, kimlik('esik-mud-e'));
    expect(r.s, r.metin).toBe(403);
    expect(r.j.error).toBe(MESAJ);
    expect((await belge())?.onayLimiti).toBe(60000);
  });

  it('Yönetici PATCH / PUT ile limiti değiştirir, belgeyi siler: 200', async () => {
    await sifirla();
    const a = await istek('PATCH', YOL, kimlik('esik-adm-e'), { onayLimiti: 61000 });
    expect(a.s, a.metin).toBe(200);
    expect((await belge())?.onayLimiti).toBe(61000);
    const b = await istek('PUT', `${YOL}?merge=1`, kimlik('esik-adm-e'), { onayLimiti: 62000 });
    expect(b.s, b.metin).toBe(200);
    const c = await istek('PUT', YOL, kimlik('esik-adm-e'), { onayLimiti: 63000, hatirlatmaGunleri: [1, 2, 3] });
    expect(c.s, c.metin).toBe(200);
    expect(await belge()).toMatchObject({ onayLimiti: 63000, hatirlatmaGunleri: [1, 2, 3] });
    const d = await istek('DELETE', YOL, kimlik('esik-adm-e'));
    expect(d.s, d.metin).toBe(200);
    expect(await belge()).toBeUndefined();
  });

  it('süper yönetici (rolü Müdür olsa da) limiti değiştirir ve belgeyi siler: 200', async () => {
    await sifirla();
    const a = await istek('PATCH', YOL, kimlik('esik-sup'), { onayLimiti: 64000 });
    expect(a.s, a.metin).toBe(200);
    expect((await belge())?.onayLimiti).toBe(64000);
    const d = await istek('DELETE', YOL, kimlik('esik-sup'));
    expect(d.s, d.metin).toBe(200);
  });

  it('Satış ve Muhasebe eskisi gibi 403 (yazma ve silme); değer yerinde', async () => {
    await sifirla();
    for (const uid of ['esik-satis-e', 'esik-muh-e']) {
      expect((await istek('PATCH', YOL, kimlik(uid), { onayLimiti: 1 })).s).toBe(403);
      expect((await istek('PUT', `${YOL}?merge=1`, kimlik(uid), { hatirlatmaGunleri: [1, 2, 3] })).s).toBe(403);
      expect((await istek('DELETE', YOL, kimlik(uid))).s).toBe(403);
    }
    expect(await belge()).toMatchObject({ onayLimiti: 60000, hatirlatmaGunleri: [7, 14, 30] });
  });

  it('kiracı ayrımı: başka kiracının Yöneticisi bu belgeye dokunmaz; kendi belgesi kendi kiracısında doğar', async () => {
    await sifirla();
    const r = await istek('PATCH', YOL, kimlik('esik-adm-a'), { onayLimiti: 9 });
    expect(r.s, r.metin).toBe(200);
    expect((await belge())?.onayLimiti).toBe(60000);
    expect((await pg().query("SELECT data FROM docs WHERE coll = 'settings' AND id = 'FIRMA-A__muhasebeEsikleri'")).rows[0].data).toMatchObject({ onayLimiti: 9 });
  });

  it('YENİ ENGEL YALNIZ BU BELGE: Müdür öteki ayar belgesine yazmaya devam eder (yetki değişmedi)', async () => {
    await belgeKoy('settings', 'FIRMA-E__workingCapital', { onayLimiti: 5, companyId: 'FIRMA-E' });
    const r = await istek('PATCH', '/api/db/settings/workingCapital', kimlik('esik-mud-e'), { onayLimiti: 6 });
    expect(r.s, r.metin).toBe(200);
  });
});
