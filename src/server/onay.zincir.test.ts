// @vitest-environment node
/**
 * onay.zincir.test.ts — onay talebi uçları (`POST /api/onay/talep`, `POST /api/onay/:id/karar`, `GET /api/onay/talepler`),
 * GERÇEK `server.ts` + GERÇEK express zinciri (Onay Yönetimi C1a SU1 / SU2 / SU3; düzenek `bankaEkstre.zincir.test.ts` ile AYNI kalıp).
 * Onay Yönetimi C2: satın alma siparişi uçları (`POST /api/satin-alma/siparis`, `…/:id`, `…/:id/durum`; SU4 / SU5 / SU6) ve kararın
 * siparişe işlenmesi. Düzenek tek oturumludur: kilit bekleme sınanmaz; yarışlar kancayla sıralı taklit edilir, kilit SIRASI SQL
 * günlüğüyle sabitlenir.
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
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { onayRoutes } from './routes/onayRoutes';
import { bicimliGuidAnahtari } from './mikro/stokKodGocu';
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
  // Kilit sırası günlüğü (ayrı dizi: yazım günlüğünün iddiaları değişmez).
  const kilitler: string[] = [];
  g.__onayKilitler = kilitler;
  await db.exec(DOCS_TABLOSU_DDL);
  const q = async (text: unknown, params?: unknown[]) => {
    let sql = String(text); let p = params;
    if (text && typeof text === 'object') { const o = text as { text: string; values?: unknown[] }; sql = o.text; p = o.values; }
    const duz = sql.trim().replace(/\s+/g, ' ');
    // Kilit sırası kaydı ve kilitli sipariş okumasından hemen önce koşan tek seferlik kanca.
    if (/pg_advisory_xact_lock/i.test(duz)) kilitler.push('ADVISORY');
    else if (/^SELECT/i.test(duz) && duz.includes("data->>'istekKimligi'")) kilitler.push('TEKRAR-SORGU');
    else if (/^SELECT .* FOR UPDATE$/i.test(duz) && duz.includes("'approvalRequests'")) kilitler.push('TALEP-KİLİT');
    else if (/^SELECT .* FOR UPDATE$/i.test(duz) && duz.includes("'purchaseOrders'")) {
      kilitler.push('SİPARİŞ-KİLİT');
      const kanca = g.__onayKanca as (() => Promise<unknown>) | undefined;
      if (kanca) { delete g.__onayKanca; await kanca(); }
    }
    // Stok kartı: kilit ve yazım ayrı etiketlenir; kilitten önce tek seferlik kanca, istenen sıradaki yazım düşürülür.
    if (/^SELECT .* FOR UPDATE$/i.test(duz) && duz.includes("'inventory'")) {
      const kanca = g.__onayEnvanterKanca as (() => Promise<unknown>) | undefined;
      if (kanca) { delete g.__onayEnvanterKanca; await kanca(); }
      gunluk.push(`ENVANTER-KİLİT ${String(p?.[0])}`);
    } else if (/^UPDATE docs/i.test(duz) && duz.includes("coll = 'inventory'")) {
      if (typeof g.__onayEnvanterDusen === 'number' && --g.__onayEnvanterDusen === 0) throw new Error('GİZLİ-HAM-İLETİ: stok yazımı düştü');
      gunluk.push(`ENVANTER-YAZIM ${String(p?.[0])}`);
    } else if (/^INSERT INTO docs/i.test(duz) && p?.[0] === 'inventoryMovements') gunluk.push('HAREKET-YAZIM');
    else if (/^DELETE FROM docs/i.test(duz) && duz.includes("coll = 'inventoryMovements'")) gunluk.push('HAREKET-SİLME');
    // SQL sırası kaydı: yalnız iddia edilen ifadeler.
    if (/^(BEGIN|COMMIT|ROLLBACK)$/i.test(duz)) gunluk.push(duz.toUpperCase());
    else if (/^INSERT INTO docs/i.test(duz)) {
      if (p?.[0] === 'approvalRequests' || duz.includes("('approvalRequests'")) {
        if (g.__onayPatlat === 'yazim') throw new Error('GİZLİ-HAM-İLETİ: yazım düştü');
        gunluk.push('YAZIM');
      } else if (p?.[0] === 'purchaseOrders') {
        if (g.__onayPatlat === 'siparis-yazim') throw new Error('GİZLİ-HAM-İLETİ: sipariş yazımı düştü');
        gunluk.push('SİPARİŞ-YAZIM');
      } else if (p?.[0] === 'auditLog') gunluk.push('DENETİM');
      else if (p?.[0] === 'notifications') {
        const alici = (JSON.parse(String(p[2])) as { userId?: string }).userId;
        if (g.__onayPatlat === 'bildirim-yazim' || g.__onayBildirimDusen === alici) throw new Error('GİZLİ-HAM-İLETİ: bildirim yazımı düştü');
        gunluk.push('BİLDİRİM');
      }
    } else if (/^UPDATE docs/i.test(duz) && duz.includes("coll = 'notifications'")) {
      if (g.__onayPatlat === 'bildirim-kapatma') throw new Error('GİZLİ-HAM-İLETİ: bildirim kapatma düştü');
    } else if (/^SELECT/i.test(duz) && duz.includes("data->>'role' AS rol") && g.__onayPatlat === 'alici-sorgu') {
      throw new Error('GİZLİ-HAM-İLETİ: alıcı sorgusu düştü');
    } else if (/^UPDATE docs/i.test(duz) && duz.includes('approvalRequests')) {
      if (g.__onaySifirSatir) return { rows: [], rowCount: 0 };
      gunluk.push('GÜNCELLEME');
    } else if (/^UPDATE docs/i.test(duz) && duz.includes("'purchaseOrders'")) {
      // Kilitli okumadan SONRA, yazımdan hemen önce koşan tek seferlik kanca.
      const yazimOncesi = g.__onayYazimOncesi as (() => Promise<unknown>) | undefined;
      if (yazimOncesi) { delete g.__onayYazimOncesi; await yazimOncesi(); }
      if (g.__onaySiparisSifirSatir) return { rows: [], rowCount: 0 };
      if (g.__onayPatlat === 'siparis-guncelleme') throw new Error('GİZLİ-HAM-İLETİ: sipariş güncellemesi düştü');
      gunluk.push('SİPARİŞ-GÜNCELLEME');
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
    // İşlem DIŞI (havuzdan) giden stok sorguları ayrıca kaydedilir: stok yazımı durum yazımıyla aynı bağlantıda olmalı.
    query = (text: unknown, params?: unknown[]) => {
      const s = globalThis as Record<string, unknown>;
      const metin = `${typeof text === 'string' ? text : String((text as { text?: string }).text)} ${String(params?.[0])}`;
      if (/inventory/.test(metin)) ((s.__onayHavuzStok ??= []) as string[]).push(metin);
      return q(text, params);
    };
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
let yayinlar: Array<{ coll: string; type: string; id: string; cid?: string; data?: Record<string, unknown> }> = [];
/** Zil bildirimi yayınları (ayrı dizi: `yayinlar` yalnız talep ve sipariş toplar). */
let bildirimYayinlari: Array<{ type: string; id: string; uid?: string; data?: Record<string, unknown> }> = [];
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

// ── Satın alma siparişi ─────────────────────────────────────────────────────────────────────────────────────────────────
type Veri = Record<string, unknown>;
const SIPARIS_YOLU = '/api/satin-alma/siparis';
const guncelleYolu = (id: string): string => `${SIPARIS_YOLU}/${id}`;
const durumYolu = (id: string): string => `${SIPARIS_YOLU}/${id}/durum`;
/** İki uydurma kalem; toplam 41,5. */
const KALEMLER = [
  { id: 'orn-1', name: 'Örnek Ürün A', sku: 'ORN-STOK-1', quantity: 3, purchasePrice: 10.5 },
  { name: 'Örnek Ürün B', quantity: 2.5, purchasePrice: 4 },
];
const icerik = (ek: Veri = {}): Veri => ({ supplier: 'Örnek Tedarik', items: KALEMLER, ...ek });
const siparisGovdesi = (ek: Veri = {}): Veri => ({ istekKimligi: randomUUID(), ...icerik(), ...ek });
const siparisIste = (g: unknown, uid = 'ic-satinalma'): Promise<Yanit> => istek('POST', SIPARIS_YOLU, belirtec(uid), g);
const guncelle = (id: string, g: unknown, uid = 'ic-satinalma'): Promise<Yanit> => istek('POST', guncelleYolu(id), belirtec(uid), g);
/** Teslim isteği stok girişini sunucuya bırakan işaretle gider (GA2). */
const durumIste = (id: string, d: unknown, uid = 'ic-satinalma'): Promise<Yanit> =>
  istek('POST', durumYolu(id), belirtec(uid), d === 'Teslim Alındı' ? { durum: d, stokSunucuda: true } : { durum: d });
const siparis = async (id: string): Promise<Veri> => {
  const r = await pg().query("SELECT data FROM docs WHERE coll = 'purchaseOrders' AND id = $1", [id]);
  if (!r.rows.length) throw new Error(`sipariş yok: ${id}`);
  return r.rows[0].data as Veri;
};
const siparisSayisi = async (): Promise<number> =>
  Number((await pg().query("SELECT count(*) AS n FROM docs WHERE coll = 'purchaseOrders'")).rows[0].n);
const siparisDenetimleri = async (): Promise<Veri[]> =>
  (await pg().query("SELECT data FROM docs WHERE coll = 'auditLog' AND data->>'action' LIKE 'Satın alma%'")).rows.map(r => r.data as Veri);
const siparisKoy = (id: string, ek: Veri = {}): Promise<unknown> => belgeKoy('purchaseOrders', id, {
  status: 'Taslak', orderNumber: 'PO-ORNEK', supplier: 'Örnek Tedarik', items: KALEMLER, totalAmount: 41.5, companyId: KIRACI,
  createdAt: '2026-03-02T10:00:00.000Z', ...ek,
});
/** Uçtan sipariş açar (talebiyle birlikte). */
const acilan = async (uid = 'ic-satinalma', ek: Veri = {}): Promise<{ id: string; talepId: string; orderNumber: string }> => {
  const r = await siparisIste(siparisGovdesi(ek), uid);
  if (r.s !== 200) throw new Error(`sipariş açılamadı: ${r.s} ${r.metin}`);
  return { id: String(r.j.id), talepId: String(r.j.talepId), orderNumber: String(r.j.orderNumber) };
};
const onayli = async (): Promise<{ id: string; talepId: string; orderNumber: string }> => {
  const a = await acilan();
  const r = await karar(a.talepId, { karar: 'approved' });
  if (r.s !== 200) throw new Error(`onaylanamadı: ${r.s} ${r.metin}`);
  return a;
};
/** Kurulumdan sonra günlükleri, yayınları ve denetim kayıtlarını boşaltır. */
const temizle = async (): Promise<void> => {
  await bekle(async () => true, 1_000, 'kurulum');
  await new Promise(r => setTimeout(r, 50));
  await pg().query("DELETE FROM docs WHERE coll = 'auditLog'");
  gunluk().length = 0;
  (G.__onayKilitler as string[]).length = 0;
  yayinlar = [];
  // Yalnız dizi boşalır: kurulumdaki `notifications` satırları kalır.
  bildirimYayinlari = [];
};
const kilitler = (): string[] => G.__onayKilitler as string[];
/** Sipariş ve talep tablosunun tam görüntüsü (geri alma iddiası). */
const goruntu = async (): Promise<unknown> =>
  (await pg().query("SELECT coll, id, data FROM docs WHERE coll IN ('purchaseOrders', 'approvalRequests') ORDER BY coll, id")).rows;
const DEGISTI = { success: false, error: 'Sipariş bu sırada değişti. Listeyi yenileyin.' };
const KENDI_TALEBI = { success: false, error: 'Kendi talebinizi onaylayamazsınız.' };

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
    const ad = ({ approvalRequests: 'YAYIN', purchaseOrders: 'SİPARİŞ-YAYIN', inventory: 'ENVANTER-YAYIN', inventoryMovements: 'HAREKET-YAYIN' } as Record<string, string>)[o.coll];
    if (!ad) return;
    gunluk().push(`${ad} ${o.type} ${o.cid ?? '(etiketsiz)'}`);
    yayinlar.push(o);
  };
  dbEvents.on('change', dinleyici);
  const bildirimDinleyici = (o: { coll: string; type: string; id: string; uid?: string; data?: Record<string, unknown> }): void => {
    if (o.coll === 'notifications') bildirimYayinlari.push(o);
  };
  dbEvents.on('change', bildirimDinleyici);
  dinlemeyiBirak = () => { dbEvents.off('change', dinleyici); dbEvents.off('change', bildirimDinleyici); };

  for (const [uid, role, cid, ek] of [
    ['ic-admin', 'Admin', KIRACI, { displayName: '  Uydurma Yönetici  ' }], ['ic-mudur', 'Manager', KIRACI, { displayName: 'Uydurma Müdür' }],
    ['ic-satis', 'Sales', KIRACI, { displayName: '   ' }], ['ic-muhasebe', 'Accounting', KIRACI, {}],
    ['ic-super', 'Sales', KIRACI, {}], ['ic-mfa', 'Admin', KIRACI, {}], ['dis-bayi', 'Dealer', KIRACI, {}],
    ['b-admin', 'Admin', BASKA, {}], ['b-satis', 'Sales', BASKA, {}],
    ['ic-satinalma', 'Purchasing', KIRACI, { displayName: 'Uydurma Satın Almacı' }], ['ic-lojistik', 'Logistics', KIRACI, {}],
    // Üç yetkilili uydurma kiracı.
    ['uc-a', 'Admin', 'KIRACI-UC', {}], ['uc-b', 'Manager', 'KIRACI-UC', {}], ['uc-c', 'Manager', 'KIRACI-UC', {}],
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
  // Tek yetkilili ve iki yetkilili kiracıda karar veremeyen iç rol.
  await kisi('tek-lojistik', { role: 'Logistics', companyId: 'KIRACI-TEK' });
  await kisi('davet-lojistik', { role: 'Logistics', companyId: 'KIRACI-DAVET' });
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
  await pg().query("DELETE FROM docs WHERE coll IN ('approvalRequests', 'auditLog', 'purchaseOrders', 'inventory', 'inventoryMovements', 'opsLocks', 'notifications')");
  delete G.__onayPatlat;
  delete G.__onaySifirSatir;
  delete G.__onaySiparisSifirSatir;
  delete G.__onayKanca;
  delete G.__onayYazimOncesi;
  delete G.__onayBildirimDusen;
  delete G.__onayEnvanterKanca;
  delete G.__onayEnvanterDusen;
  bildirimYayinlari = [];
  (G.__onayKilitler as string[]).length = 0;
  gunluk().length = 0;
  yayinlar = [];
});

// ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
describe('onay uçları — kayıt, kapı ve kaynak çiti', () => {
  const ROTALAR = [
    ['post', TALEP_YOLU, 4], ['post', '/api/onay/:id/karar', 4], ['get', LISTE_YOLU, 4],
    ['post', '/api/satin-alma/siparis', 4], ['post', '/api/satin-alma/siparis/:id', 4],
    // Durum ucu: iç rol kapısının arkasında koleksiyon kapısı.
    ['post', '/api/satin-alma/siparis/:id/durum', 5],
  ] as const;

  it('altı rota TAM bir kez kayıtlı: kimlik → MFA → iç rol → (durum ucunda koleksiyon kapısı) → işleyici', () => {
    for (const [y, yol, halka] of ROTALAR) {
      const rota = katmanlar.filter(k => k.route?.path === yol && k.route.methods[y]);
      expect(rota, yol).toHaveLength(1);
      const adlar = rota[0].route?.stack.map(s => s.name) ?? [];
      expect(adlar, yol).toHaveLength(halka);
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
      ['POST', SIPARIS_YOLU, siparisGovdesi()], ['POST', guncelleYolu('s-kapi'), icerik()], ['POST', durumYolu('s-kapi'), { durum: 'İptal Edildi' }],
    ] as const) {
      expect((await istek(yontem, yol, {}, g)).s, yol).toBe(401);
      for (const uid of ['dis-bayi', 'ic-rolsuz']) expect((await istek(yontem, yol, belirtec(uid), g)).s, `${uid} ${yol}`).toBe(403);
      const mfa = await istek(yontem, yol, belirtec('ic-mfa'), g);
      expect([mfa.s, mfa.j.mfaRequired], yol).toEqual([403, true]);
    }
    expect(await talepSayisi()).toBe(1);
    expect(await siparisSayisi()).toBe(0);
    expect((await talep('t-kapi')).status).toBe('pending');
    expect(yayinlar).toEqual([]);
  });

  it('havuz yoksa altı uç da 503', async () => {
    const app = express();
    app.use(express.json());
    const gec: express.RequestHandler = (_q, _s, n) => n();
    onayRoutes(app, {
      getPgPool: () => null, requireAuth: gec, requireMfaVerified: gec, requireStaff: gec,
      getUserRole: async () => 'Admin', reqCompanyId: async () => KIRACI, reqActor: () => ({ uid: 'u', email: 'u@example.test' }),
      writeAuditLog: async () => undefined, broadcastDocChange: () => undefined, requireCollectionAccess: () => gec, genDocId: () => 'x',
    });
    const s = app.listen(0);
    await new Promise<void>(r => s.once('listening', () => r()));
    const kapi = (s.address() as AddressInfo).port;
    try {
      for (const [yontem, yol, g] of [
        ['POST', TALEP_YOLU, temelTalep()], ['POST', kararYolu('a'), { karar: 'approved' }], ['GET', LISTE_YOLU, undefined],
        ['POST', SIPARIS_YOLU, siparisGovdesi()], ['POST', guncelleYolu('a'), icerik()], ['POST', durumYolu('a'), { durum: 'İptal Edildi' }],
      ] as const) {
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
    expect(gunluk()).toEqual(['BEGIN', 'YAZIM', 'COMMIT', `YAYIN set ${KIRACI}`, 'DENETİM', 'BİLDİRİM', 'BİLDİRİM']);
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
    expect(gunluk()).toEqual(['BEGIN', 'GÜNCELLEME', 'COMMIT', `YAYIN set ${KIRACI}`, 'DENETİM', 'BİLDİRİM']);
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

// ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
/** Geri alınan işlem: kayıtlar aynı, yayın ve denetim yok. */
const geriAlindi = async (once: unknown): Promise<void> => {
  expect(await goruntu()).toEqual(once);
  expect(yayinlar).toEqual([]);
  expect(await siparisDenetimleri()).toEqual([]);
  expect(gunluk()).toContain('ROLLBACK');
  expect(gunluk()).not.toContain('COMMIT');
};

describe('SU4 — satın alma siparişi aç', () => {
  const BICIM = { success: false, error: 'Sipariş bilgileri geçersiz.' };

  it('dört rol açar; Muhasebe, Satış ve rolsüz hesap 403 ve hiçbir şey yazılmaz', async () => {
    for (const uid of ['ic-muhasebe', 'ic-satis', 'ic-rolsuz', 'dis-bayi']) expect((await siparisIste(siparisGovdesi(), uid)).s, uid).toBe(403);
    expect([await siparisSayisi(), await talepSayisi()]).toEqual([0, 0]);
    for (const uid of ['ic-admin', 'ic-mudur', 'ic-satinalma', 'ic-lojistik']) expect((await siparisIste(siparisGovdesi(), uid)).s, uid).toBe(200);
    expect([await siparisSayisi(), await talepSayisi()]).toEqual([4, 4]);
  });

  it('sunucu toplamı ve BÜYÜK harfli numarayı hesaplar; iki belge TEK işlemde; yayın COMMIT sonrası; denetimde içerik yok', async () => {
    const istekKimligi = randomUUID();
    const r = await siparisIste(siparisGovdesi({ istekKimligi, supplier: '  Örnek Tedarik  ', expectedDate: '2026-04-05', notes: 'Uydurma not', supplierId: 'ted-1', mikroCariKod: 'ORN-CARI-1' }));
    expect(r.s, r.metin).toBe(200);
    expect(r.basliklar['cache-control']).toBe('no-store');
    const id = String(r.j.id), talepId = String(r.j.talepId);
    const numara = `PO-${id.slice(0, 8).toUpperCase()}`;
    expect(r.j).toEqual({ success: true, id, talepId, orderNumber: numara });
    const s = await siparis(id);
    expect(s).toEqual({
      supplier: 'Örnek Tedarik', supplierId: 'ted-1', mikroCariKod: 'ORN-CARI-1', items: KALEMLER, expectedDate: '2026-04-05',
      notes: 'Uydurma not', totalAmount: 41.5, orderNumber: numara, status: 'Taslak', onay: { talepId, durum: 'pending' },
      istekKimligi, istekOzeti: s.istekOzeti, katkiUidler: ['ic-satinalma'], createdByUid: 'ic-satinalma',
      createdBy: 'Uydurma Satın Almacı', companyId: KIRACI, createdAt: s.createdAt,
    });
    expect(String(s.istekOzeti)).toMatch(/^[0-9a-f]{64}$/);
    expect(String(s.createdAt)).toMatch(ISO);
    const t = await talep(talepId);
    expect(t).toMatchObject({
      type: 'purchase_order', title: 'Satınalma Talebi: Örnek Tedarik (2 kalem)', status: 'pending', priority: 'low', amount: 41.5,
      requestedByUid: 'ic-satinalma', requestedBy: 'Uydurma Satın Almacı', requestedByRole: 'Purchasing', companyId: KIRACI,
      createdAt: s.createdAt, kaynak: { tur: 'purchaseOrders', kimlik: id },
    });
    expect((t.payload as Veri).orderNumber).toBe(numara);
    await bekle(() => gunluk().includes('DENETİM'), 5_000, 'denetim kaydı');
    expect(gunluk()).toEqual(['BEGIN', 'YAZIM', 'SİPARİŞ-YAZIM', 'COMMIT', `YAYIN set ${KIRACI}`, `SİPARİŞ-YAYIN set ${KIRACI}`, 'DENETİM', 'BİLDİRİM', 'BİLDİRİM', 'BİLDİRİM']);
    expect(yayinlar.map(y => [y.coll, y.id, y.data])).toEqual([['approvalRequests', talepId, t], ['purchaseOrders', id, s]]);
    const d = await siparisDenetimleri();
    expect(d).toHaveLength(1);
    expect([d[0].action, d[0].details, d[0].companyId, d[0].userId]).toEqual(['Satın alma siparişi açıldı', `${id}, talep ${talepId}`, KIRACI, 'ic-satinalma']);
    expect(JSON.stringify(d)).not.toMatch(/Örnek Tedarik|41\.5|Uydurma not/);
    expect(kilitler()).toEqual(['ADVISORY', 'TEKRAR-SORGU']);
  });

  it('bağ alanı, tarih ve not olmadan (serbest tedarikçi) açılır; satırda o alanlar YOK', async () => {
    const s = await siparis((await acilan()).id);
    for (const alan of ['supplierId', 'mikroCariKod', 'expectedDate', 'notes']) expect(alan in s, alan).toBe(false);
  });

  it('gövde katı: sunucunun alanları, null / boş isteğe bağlı alan, bozuk anahtar ve tarih, aşırı toplam 400', async () => {
    const kalem = { name: 'Örnek', quantity: 1, purchasePrice: 1 };
    const vakalar: Array<[string, Veri]> = [
      ...['totalAmount', 'orderNumber', 'status', 'onay', 'createdBy', 'createdByUid', 'createdAt', 'companyId', 'katkiUidler', 'istekOzeti', 'uydurma']
        .map(a => [a, { [a]: 'x' }] as [string, Veri]),
      ...['supplierId', 'mikroCariKod', 'expectedDate', 'notes'].flatMap(a => [[`${a} null`, { [a]: null }], [`${a} boş`, { [a]: '' }]] as Array<[string, Veri]>),
      ['anahtar yok', { istekKimligi: undefined }], ['anahtar bozuk', { istekKimligi: 'abc' }],
      ['tedarikçi boş', { supplier: '   ' }], ['tedarikçi 201', { supplier: 'a'.repeat(201) }],
      ['kalem yok', { items: [] }], ['201 kalem', { items: Array.from({ length: 201 }, () => kalem) }],
      ['kalem fazla alan', { items: [{ ...kalem, uydurma: 1 }] }], ['ad boş', { items: [{ ...kalem, name: '' }] }],
      ['miktar 0', { items: [{ ...kalem, quantity: 0 }] }], ['fiyat eksi', { items: [{ ...kalem, purchasePrice: -1 }] }],
      ['miktar metin', { items: [{ ...kalem, quantity: '1' }] }], ['fiyat null', { items: [{ ...kalem, purchasePrice: null }] }],
      ['sku null', { items: [{ ...kalem, sku: null }] }], ['olmayan gün', { expectedDate: '2026-02-30' }],
      ['not 4001', { notes: 'a'.repeat(4001) }], ['NUL', { notes: 'a\u0000' }], ['eşsiz vekil', { items: [{ ...kalem, name: 'a\uD83D' }] }],
      ['toplam 1e12', { items: [{ ...kalem, quantity: 1e6, purchasePrice: 1e6 }] }],
      ['toplam sonsuz', { items: [{ ...kalem, quantity: 1e200, purchasePrice: 1e200 }] }],
    ];
    for (const [ad, ek] of vakalar) {
      const r = await siparisIste(siparisGovdesi(ek));
      expect([r.s, r.j], ad).toEqual([400, BICIM]);
    }
    expect([await siparisSayisi(), await talepSayisi()]).toEqual([0, 0]);
  });

  it('toplam bir kez, sonda kuruşa yuvarlanır', async () => {
    const a = await acilan('ic-satinalma', { items: [{ name: 'A', quantity: 1, purchasePrice: 0.004 }, { name: 'B', quantity: 1, purchasePrice: 0.004 }] });
    expect((await siparis(a.id)).totalAmount).toBe(0.01);
  });

  it('ikinci INSERT düşerse ilki de yok: 500 sabit ileti, ROLLBACK, yayın ve denetim yok', async () => {
    const sus = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    G.__onayPatlat = 'siparis-yazim';
    const r = await siparisIste(siparisGovdesi());
    sus.mockRestore();
    expect([r.s, r.j]).toEqual([500, { success: false, error: 'Sipariş açılamadı.' }]);
    expect(r.metin).not.toContain('GİZLİ');
    await geriAlindi([]);
  });

  it('aynı anahtar + aynı gövde: TEK sipariş, TEK talep, aynı yanıt (anahtar sırası ve kenar boşluğu farkı önemsiz); ikinci yayın ve denetim yok', async () => {
    const istekKimligi = randomUUID();
    const ilk = await siparisIste(siparisGovdesi({ istekKimligi }));
    await temizle();
    const ikinci = await siparisIste({ items: KALEMLER, supplier: ' Örnek Tedarik ', istekKimligi });
    expect([ikinci.s, ikinci.j]).toEqual([200, ilk.j]);
    expect([await siparisSayisi(), await talepSayisi()]).toEqual([1, 1]);
    expect(yayinlar).toEqual([]);
    expect(await siparisDenetimleri()).toEqual([]);
  });

  it('aynı anahtar + farklı gövde (kalem sırası dâhil) 409 ve ikinci sipariş yok', async () => {
    const istekKimligi = randomUUID();
    expect((await siparisIste(siparisGovdesi({ istekKimligi }))).s).toBe(200);
    for (const ek of [{ supplier: 'Başka Örnek' }, { notes: 'ek' }, { items: [...KALEMLER].reverse() }]) {
      const r = await siparisIste(siparisGovdesi({ istekKimligi, ...ek }));
      expect([r.s, r.j], JSON.stringify(ek)).toEqual([409, { success: false, error: 'Bu sipariş önceki denemede kaydedildi. Listeyi yenileyip siparişi düzenleyin.' }]);
    }
    expect([await siparisSayisi(), await talepSayisi()]).toEqual([1, 1]);
  });

  it('başka kiracıda aynı anahtar ayrı sipariş açar', async () => {
    const istekKimligi = randomUUID();
    const a = await siparisIste(siparisGovdesi({ istekKimligi }));
    const b = await siparisIste(siparisGovdesi({ istekKimligi }), 'b-admin');
    expect([a.s, b.s], b.metin).toEqual([200, 200]);
    expect(b.j.id).not.toBe(a.j.id);
    expect((await siparis(String(b.j.id))).companyId).toBe(BASKA);
  });

  it('bakım kilidi varken 423 ve hiçbir şey yazılmaz', async () => {
    await belgeKoy('opsLocks', 'bakim', { aciklama: 'uydurma bakım', baslangic: new Date().toISOString() });
    const r = await siparisIste(siparisGovdesi());
    expect([r.s, r.j.success], r.metin).toEqual([423, false]);
    expect(String(r.j.error)).toContain('uydurma bakım');
    expect([await siparisSayisi(), await talepSayisi()]).toEqual([0, 0]);
    expect(yayinlar).toEqual([]);
  });
});

describe('SU5 — sipariş güncelle, yeni talep aç', () => {
  const DUZENLENEMEZ = { success: false, error: 'Bu sipariş artık düzenlenemez.' };
  const YOK = { success: false, error: 'Sipariş bulunamadı.' };
  const SISTEM = 'Sipariş düzenlendi; yeni talep açıldı.';

  it('rol reddi; biçimsiz kimlik ve başka kiracının siparişi 404; `istekKimligi` ve fazla alan 400', async () => {
    const a = await acilan();
    await siparisKoy('s-baska', { companyId: BASKA });
    await temizle();
    const once = await goruntu();
    for (const uid of ['ic-muhasebe', 'ic-satis', 'ic-rolsuz']) expect((await guncelle(a.id, icerik(), uid)).s, uid).toBe(403);
    for (const id of ['yok', 's-baska', 'a'.repeat(65), 'a.b']) {
      const r = await guncelle(id, icerik());
      expect([r.s, r.j], id).toEqual([404, YOK]);
    }
    for (const ek of [{ istekKimligi: randomUUID() }, { status: 'Beklemede' }, { totalAmount: 1 }, { notes: null }]) {
      expect((await guncelle(a.id, icerik(ek))).s, JSON.stringify(ek)).toBe(400);
    }
    expect(await goruntu()).toEqual(once);
    expect(yayinlar).toEqual([]);
  });

  it('bekleyen sipariş: eski talep sistem notuyla kapanır, yeni talep açılır, eski talebe karar 409; kilit sırası talep → sipariş', async () => {
    const a = await acilan();
    const once = await siparis(a.id);
    await temizle();
    const r = await guncelle(a.id, icerik({ supplier: 'Başka Örnek', notes: 'yeni not' }), 'ic-lojistik');
    expect(r.s, r.metin).toBe(200);
    const yeni = String(r.j.talepId);
    expect(r.j).toEqual({ success: true, talepId: yeni });
    expect(yeni).not.toBe(a.talepId);
    const eski = await talep(a.talepId);
    expect(eski).toMatchObject({ status: 'rejected', managerNote: `${SISTEM} (${eposta('ic-lojistik')})` });
    expect(String(eski.resolvedAt)).toMatch(ISO);
    expect(['approvedBy' in eski, 'decidedByUid' in eski]).toEqual([false, false]);
    expect(await talep(yeni)).toMatchObject({
      type: 'purchase_order', status: 'pending', requestedByUid: 'ic-lojistik', requestedByRole: 'Logistics', companyId: KIRACI,
      title: 'Satınalma Talebi: Başka Örnek (2 kalem)', kaynak: { tur: 'purchaseOrders', kimlik: a.id },
    });
    const s = await siparis(a.id);
    expect(s).toMatchObject({ status: 'Taslak', onay: { talepId: yeni, durum: 'pending' }, supplier: 'Başka Örnek', notes: 'yeni not', katkiUidler: ['ic-satinalma', 'ic-lojistik'] });
    for (const alan of ['orderNumber', 'createdBy', 'createdByUid', 'createdAt', 'companyId', 'istekKimligi', 'istekOzeti']) expect(s[alan], alan).toEqual(once[alan]);
    expect(String(s.updatedAt)).toMatch(ISO);
    expect(kilitler()).toEqual(['TALEP-KİLİT', 'SİPARİŞ-KİLİT']);
    await bekle(() => gunluk().includes('DENETİM'), 5_000, 'denetim kaydı');
    expect(gunluk()).toEqual(['BEGIN', 'GÜNCELLEME', 'YAZIM', 'SİPARİŞ-GÜNCELLEME', 'COMMIT', `YAYIN set ${KIRACI}`, `YAYIN set ${KIRACI}`, `SİPARİŞ-YAYIN set ${KIRACI}`, 'DENETİM', 'BİLDİRİM', 'BİLDİRİM', 'BİLDİRİM', 'BİLDİRİM']);
    expect(yayinlar.map(y => y.id)).toEqual([a.talepId, yeni, a.id]);
    expect(yayinlar[0].data).toEqual(eski);
    expect(yayinlar[2].data).toEqual(s);
    const d = await siparisDenetimleri();
    expect([d[0].action, d[0].details]).toEqual(['Satın alma siparişi güncellendi', `${a.id}, talep ${yeni}`]);
    expect(JSON.stringify(d)).not.toMatch(/Başka Örnek|yeni not|41\.5/);
    expect((await karar(a.talepId, { karar: 'approved' })).s).toBe(409);
    // Aynı kişi yeniden düzenlerse katkı listesinde yinelenmez.
    expect((await guncelle(a.id, icerik(), 'ic-lojistik')).s).toBe(200);
    expect((await siparis(a.id)).katkiUidler).toEqual(['ic-satinalma', 'ic-lojistik']);
  });

  it('incelemedeki sipariş `pending`e döner; kapatılan talepten `decidedByUid` düşer', async () => {
    const a = await acilan();
    expect((await karar(a.talepId, { karar: 'in_review' })).s).toBe(200);
    expect((await talep(a.talepId)).decidedByUid).toBe('ic-admin');
    const r = await guncelle(a.id, icerik());
    expect(r.s, r.metin).toBe(200);
    expect('decidedByUid' in await talep(a.talepId)).toBe(false);
    expect((await talep(a.talepId)).status).toBe('rejected');
    expect((await siparis(a.id)).onay).toEqual({ talepId: r.j.talepId, durum: 'pending' });
  });

  it('onaylı, sipariş edilmiş ve teslim alınmış kayıtta 409, hiçbir şey yazılmaz', async () => {
    const a = await onayli();
    for (const hedef of ['Sipariş Edildi', 'Teslim Alındı', null]) {
      await temizle();
      const once = await goruntu();
      const r = await guncelle(a.id, icerik());
      expect([r.s, r.j], String(hedef)).toEqual([409, DUZENLENEMEZ]);
      await geriAlindi(once);
      if (hedef) expect((await durumIste(a.id, hedef)).s).toBe(200);
    }
  });

  it('GERİ ALMA: reddedilmiş siparişte yeni talep açılır, eski reddedilmiş talep DEĞİŞMEZ', async () => {
    const a = await acilan();
    expect((await karar(a.talepId, { karar: 'rejected', not: 'Uygun değil' })).s).toBe(200);
    const eski = await talep(a.talepId);
    const r = await guncelle(a.id, icerik());
    expect(r.s, r.metin).toBe(200);
    expect(await talep(a.talepId)).toEqual(eski);
    expect((await talep(String(r.j.talepId))).status).toBe('pending');
    expect(await siparis(a.id)).toMatchObject({ status: 'Taslak', onay: { talepId: r.j.talepId, durum: 'pending' } });
  });

  it('GERİ ALMA: onay beklerken ve onaylandıktan sonra iptal edilen sipariş; onaylı eski talep DEĞİŞMEZ, yeniden onay gerekir', async () => {
    for (const a of [await acilan(), await onayli()]) {
      expect((await durumIste(a.id, 'İptal Edildi')).s).toBe(200);
      const eski = await talep(a.talepId);
      const r = await guncelle(a.id, icerik());
      expect(r.s, r.metin).toBe(200);
      expect(await talep(a.talepId)).toEqual(eski);
      expect(await siparis(a.id)).toMatchObject({ status: 'Taslak', onay: { talepId: r.j.talepId, durum: 'pending' } });
      expect((await durumIste(a.id, 'Sipariş Edildi')).j.error).toBe('Onaylanmamış sipariş ilerletilemez.');
    }
  });

  it('`onay`sız kayıt (taslak ve iptal edilmiş) için talep açılır; `katkiUidler` olmayan satırda [isteği yapan] yazılır', async () => {
    for (const [id, status] of [['s-taslak', 'Taslak'], ['s-bekleme', 'Beklemede'], ['s-iptal', 'İptal Edildi']] as const) {
      await siparisKoy(id, { status });
      const r = await guncelle(id, icerik());
      expect(r.s, `${id} ${r.metin}`).toBe(200);
      expect(await siparis(id)).toMatchObject({ status: 'Taslak', onay: { talepId: r.j.talepId, durum: 'pending' }, katkiUidler: ['ic-satinalma'], orderNumber: 'PO-ORNEK' });
      expect((await talep(String(r.j.talepId))).requestedByUid).toBe('ic-satinalma');
    }
    expect(await talepSayisi()).toBe(3);
  });

  it('tutarsız bağ: sonuçlanmış talepli `Taslak` 409; talep satırı yoksa `Taslak`ta 409, `İptal Edildi`de yeni talep açılır', async () => {
    await talepKoy('t-bitmis', { type: 'purchase_order', status: 'approved' });
    await siparisKoy('s1', { onay: { talepId: 't-bitmis', durum: 'pending' } });
    await siparisKoy('s2', { onay: { talepId: 't-yok', durum: 'pending' } });
    await siparisKoy('s3', { status: 'İptal Edildi', onay: { talepId: 't-yok', durum: 'cancelled' } });
    for (const [id, ileti] of [['s1', 'Bağlı talep sonuçlanmış.'], ['s2', 'Bağlı talep bulunamadı.']] as const) {
      await temizle();
      const once = await goruntu();
      const r = await guncelle(id, icerik());
      expect([r.s, r.j], id).toEqual([409, { success: false, error: ileti }]);
      await geriAlindi(once);
    }
    const r = await guncelle('s3', icerik());
    expect(r.s, r.metin).toBe(200);
    expect((await siparis('s3')).status).toBe('Taslak');
  });

  it('gövdede olmayan tarih ve not silinir; bağ: ad aynıyken KORUNUR, ad değişince silinir, biri gelirse çift gövdedeki gibi', async () => {
    const a = await acilan('ic-satinalma', { expectedDate: '2026-04-05', notes: 'not', supplierId: 'ted-1', mikroCariKod: 'ORN-CARI-1' });
    expect((await guncelle(a.id, icerik({ supplier: ' Örnek Tedarik ' }), 'ic-lojistik')).s).toBe(200);
    let s = await siparis(a.id);
    expect(['expectedDate' in s, 'notes' in s, s.supplierId, s.mikroCariKod]).toEqual([false, false, 'ted-1', 'ORN-CARI-1']);
    expect((await guncelle(a.id, icerik({ supplierId: 'ted-2' }))).s).toBe(200);
    s = await siparis(a.id);
    expect([s.supplierId, 'mikroCariKod' in s]).toEqual(['ted-2', false]);
    expect((await guncelle(a.id, icerik({ mikroCariKod: 'ORN-CARI-2' }))).s).toBe(200);
    s = await siparis(a.id);
    expect(['supplierId' in s, s.mikroCariKod]).toEqual([false, 'ORN-CARI-2']);
    expect((await guncelle(a.id, icerik({ supplier: 'Başka Örnek' }))).s).toBe(200);
    s = await siparis(a.id);
    expect(['supplierId' in s, 'mikroCariKod' in s]).toEqual([false, false]);
    // Satırdaki ad kenar boşluklu olsa da KIRPILMIŞ hâliyle karşılaştırılır.
    await siparisKoy('s-bosluk', { supplier: '  Örnek Tedarik  ', supplierId: 'ted-9' });
    expect((await guncelle('s-bosluk', icerik())).s).toBe(200);
    expect((await siparis('s-bosluk')).supplierId).toBe('ted-9');
  });

  it('otomatik taslak: `source` ve `inventoryId` kalır, otomatik sipariş aynı ürün için yeni taslak üretmez', async () => {
    await belgeKoy('inventory', 'urun-1', { name: 'Örnek Ürün A', sku: 'ORN-STOK-1', stockLevel: 0, lowStockThreshold: 5, companyId: KIRACI });
    const uret = (): Promise<Yanit> => istek('POST', '/api/inventory/auto-reorder', belirtec('ic-satinalma'), {});
    const ilk = await uret();
    expect([ilk.s, ilk.j.created], ilk.metin).toEqual([200, 1]);
    const id = String((await pg().query("SELECT id FROM docs WHERE coll = 'purchaseOrders'")).rows[0].id);
    const once = await siparis(id);
    const r = await guncelle(id, icerik());
    expect(r.s, r.metin).toBe(200);
    const s = await siparis(id);
    for (const alan of ['source', 'inventoryId', 'productName', 'sku', 'quantity', 'currentStock', 'threshold', 'orderNumber', 'createdAt']) {
      expect(s[alan], alan).toEqual(once[alan]);
    }
    expect((await talep(String(r.j.talepId))).status).toBe('pending');
    const ikinci = await uret();
    expect([ikinci.j.created, await siparisSayisi()], ikinci.metin).toEqual([0, 1]);
  });

  it('okuma ile kilit arasında `onay.talepId` değişirse 409 ve yeni talep yok', async () => {
    const a = await acilan();
    await temizle();
    const once = await goruntu();
    G.__onayKanca = () => pg().query("UPDATE docs SET data = jsonb_set(data, '{onay,talepId}', '\"t-baska-talep\"') WHERE coll = 'purchaseOrders' AND id = $1", [a.id]);
    const r = await guncelle(a.id, icerik());
    expect([r.s, r.j]).toEqual([409, DEGISTI]);
    await geriAlindi(once);
  });

  it('koşullu yazım 0 satır (sipariş ya da eski talep) → 409 ve tam geri alma', async () => {
    const a = await acilan();
    for (const bayrak of ['__onaySiparisSifirSatir', '__onaySifirSatir']) {
      await temizle();
      const once = await goruntu();
      G[bayrak] = true;
      const r = await guncelle(a.id, icerik({ supplier: 'Başka Örnek' }));
      delete G[bayrak];
      expect([r.s, r.j], bayrak).toEqual([409, DEGISTI]);
      await geriAlindi(once);
    }
  });

  it('bakım kilidi varken 423 ve hiçbir şey yazılmaz', async () => {
    const a = await acilan();
    await temizle();
    const once = await goruntu();
    await belgeKoy('opsLocks', 'bakim', { aciklama: 'uydurma bakım', baslangic: new Date().toISOString() });
    const r = await guncelle(a.id, icerik());
    expect([r.s, r.j.success], r.metin).toEqual([423, false]);
    expect(await goruntu()).toEqual(once);
    expect(yayinlar).toEqual([]);
  });
});

describe('SU6 — sipariş durumu', () => {
  const ONAYSIZ = { success: false, error: 'Onaylanmamış sipariş ilerletilemez.' };
  const GECILEMEZ = { success: false, error: 'Sipariş bu duruma geçirilemez.' };

  it('onaysız sipariş ilerletilemez; onaylıda Beklemede → Sipariş Edildi → Teslim Alındı; atlama ve yineleme 409', async () => {
    const a = await acilan();
    for (const d of ['Sipariş Edildi', 'Teslim Alındı']) expect((await durumIste(a.id, d)).j, d).toEqual(ONAYSIZ);
    expect((await karar(a.talepId, { karar: 'approved' })).s).toBe(200);
    expect((await durumIste(a.id, 'Teslim Alındı')).j).toEqual(GECILEMEZ);
    await temizle();
    const r = await durumIste(a.id, 'Sipariş Edildi', 'ic-mudur');
    expect([r.s, r.j, r.basliklar['cache-control']]).toEqual([200, { success: true, status: 'Sipariş Edildi' }, 'no-store']);
    await bekle(() => gunluk().includes('DENETİM'), 5_000, 'denetim kaydı');
    expect(gunluk()).toEqual(['BEGIN', 'SİPARİŞ-GÜNCELLEME', 'COMMIT', `SİPARİŞ-YAYIN set ${KIRACI}`, 'DENETİM']);
    expect(yayinlar[0].data).toEqual(await siparis(a.id));
    const d = await siparisDenetimleri();
    expect([d[0].action, d[0].details]).toEqual(['Satın alma siparişi durumu değişti', `${a.id}: Sipariş Edildi`]);
    expect((await durumIste(a.id, 'Sipariş Edildi')).j).toEqual(GECILEMEZ);
    // Düzenekte stok kartı yok: iki kalem de eşleşmez (GS3).
    expect((await durumIste(a.id, 'Teslim Alındı', 'ic-admin')).j).toEqual({ success: true, status: 'Teslim Alındı', eslesmeyen: ['Örnek Ürün A', 'Örnek Ürün B'] });
    expect(await siparis(a.id)).toMatchObject({ status: 'Teslim Alındı', onay: { talepId: a.talepId, durum: 'approved' } });
  });

  it('Lojistik, Muhasebe ve Satış 403; geçersiz gövde 400; başka kiracı ve biçimsiz kimlik 404', async () => {
    const a = await onayli();
    await siparisKoy('s-baska', { companyId: BASKA });
    for (const uid of ['ic-lojistik', 'ic-muhasebe', 'ic-satis']) {
      for (const d of ['Sipariş Edildi', 'İptal Edildi']) expect((await durumIste(a.id, d, uid)).s, `${uid} ${d}`).toBe(403);
    }
    for (const g of [{}, { durum: 'Beklemede' }, { durum: 'Taslak' }, { durum: 'Sipariş Edildi', ek: 1 }]) {
      const r = await istek('POST', durumYolu(a.id), belirtec('ic-admin'), g);
      expect([r.s, r.j.success], JSON.stringify(g)).toEqual([400, false]);
    }
    for (const id of ['yok', 's-baska', 'a.b']) {
      for (const d of ['Sipariş Edildi', 'İptal Edildi']) expect((await durumIste(id, d)).s, `${id} ${d}`).toBe(404);
    }
    expect((await siparis(a.id)).status).toBe('Beklemede');
  });

  it('bekleyen siparişin iptali: talep sistem notuyla kapanır, `onay.durum` cancelled; kilit sırası talep → sipariş', async () => {
    const a = await acilan();
    expect((await karar(a.talepId, { karar: 'in_review' })).s).toBe(200);
    await temizle();
    const r = await durumIste(a.id, 'İptal Edildi');
    expect([r.s, r.j]).toEqual([200, { success: true, status: 'İptal Edildi' }]);
    const t = await talep(a.talepId);
    expect(t).toMatchObject({ status: 'rejected', managerNote: 'Sipariş iptal edildi. (Uydurma Satın Almacı)' });
    expect(['approvedBy' in t, 'decidedByUid' in t]).toEqual([false, false]);
    expect(String(t.resolvedAt)).toMatch(ISO);
    expect(await siparis(a.id)).toMatchObject({ status: 'İptal Edildi', onay: { talepId: a.talepId, durum: 'cancelled' } });
    expect(kilitler()).toEqual(['TALEP-KİLİT', 'SİPARİŞ-KİLİT']);
    expect(yayinlar.map(y => [y.coll, y.cid])).toEqual([['approvalRequests', KIRACI], ['purchaseOrders', KIRACI]]);
    expect((await durumIste(a.id, 'İptal Edildi')).s).toBe(409);
  });

  it('iptal: bağlı kimlik başka kiracının talebini gösterirse o talep okunmaz ve değişmez', async () => {
    await talepKoy('t-yabanci', { companyId: BASKA });
    const once = await talep('t-yabanci');
    await siparisKoy('s-capraz', { onay: { talepId: 't-yabanci', durum: 'pending' } });
    expect((await durumIste('s-capraz', 'İptal Edildi')).s).toBe(200);
    expect(await talep('t-yabanci')).toEqual(once);
  });

  it('talep satırı yokken iptal yine olur; onaylı siparişte talep ve `onay.durum` değişmez; kapalı siparişte 409', async () => {
    await siparisKoy('s1', { onay: { talepId: 't-yok', durum: 'pending' } });
    expect((await durumIste('s1', 'İptal Edildi')).s).toBe(200);
    expect((await siparis('s1')).onay).toEqual({ talepId: 't-yok', durum: 'cancelled' });
    await siparisKoy('s2');
    expect((await durumIste('s2', 'İptal Edildi')).s).toBe(200);
    expect('onay' in await siparis('s2')).toBe(false);
    const a = await onayli();
    expect((await durumIste(a.id, 'Sipariş Edildi')).s).toBe(200);
    const t = await talep(a.talepId);
    expect((await durumIste(a.id, 'İptal Edildi')).s).toBe(200);
    expect(await talep(a.talepId)).toEqual(t);
    expect((await siparis(a.id)).onay).toEqual({ talepId: a.talepId, durum: 'approved' });
    for (const status of ['Teslim Alındı', 'İptal Edildi']) {
      await siparisKoy('s3', { status });
      const r = await durumIste('s3', 'İptal Edildi');
      expect([r.s, r.j.success], status).toEqual([409, false]);
    }
  });

  it('koşullu yazım 0 satır → 409 ve tam geri alma (ilerletme ve iptal; iptalde sipariş ya da talep)', async () => {
    const a = await onayli();
    const b = await acilan();
    for (const [id, d, bayrak] of [
      [a.id, 'Sipariş Edildi', '__onaySiparisSifirSatir'], [a.id, 'İptal Edildi', '__onaySiparisSifirSatir'],
      [b.id, 'İptal Edildi', '__onaySiparisSifirSatir'], [b.id, 'İptal Edildi', '__onaySifirSatir'],
    ] as const) {
      await temizle();
      const once = await goruntu();
      G[bayrak] = true;
      const r = await durumIste(id, d);
      delete G[bayrak];
      expect([r.s, r.j], `${d} ${bayrak}`).toEqual([409, DEGISTI]);
      await geriAlindi(once);
    }
  });

  it('sipariş yazımı okunan durumu koşul olarak taşır: yazımdan önce durum değişmişse 409 ve tam geri alma', async () => {
    const durumuDegistir = (id: string) => () =>
      pg().query("UPDATE docs SET data = jsonb_set(data, '{status}', '\"Teslim Alındı\"') WHERE coll = 'purchaseOrders' AND id = $1", [id]);
    const a = await onayli();
    const b = await acilan();
    for (const [id, istek] of [
      [a.id, () => durumIste(a.id, 'Sipariş Edildi')],
      [a.id, () => durumIste(a.id, 'İptal Edildi')],
      [b.id, () => guncelle(b.id, icerik({ notes: 'Uydurma not' }))],
      [b.id, () => karar(b.talepId, { karar: 'approved' })],
    ] as const) {
      await temizle();
      const once = await goruntu();
      G.__onayYazimOncesi = durumuDegistir(id);
      const r = await istek();
      expect(G.__onayYazimOncesi, 'kanca koştu').toBeUndefined();
      expect([r.s, r.j]).toEqual([409, DEGISTI]);
      await geriAlindi(once);
    }
  });

  it('iptalde okuma ile kilit arasında `onay.talepId` değişirse 409', async () => {
    const a = await acilan();
    await temizle();
    const once = await goruntu();
    G.__onayKanca = () => pg().query("UPDATE docs SET data = jsonb_set(data, '{onay,talepId}', '\"t-baska-talep\"') WHERE coll = 'purchaseOrders' AND id = $1", [a.id]);
    const r = await durumIste(a.id, 'İptal Edildi');
    expect([r.s, r.j]).toEqual([409, DEGISTI]);
    await geriAlindi(once);
  });
});

describe('SU6 — teslimde stok girişi sunucuda (GS1–GS5)', () => {
  const kartKoy = (id: string, ek: Veri = {}): Promise<unknown> =>
    belgeKoy('inventory', id, { companyId: KIRACI, name: `Kart ${id}`, stockLevel: 10, ...ek });
  const kart = async (id: string): Promise<Veri> =>
    (await pg().query("SELECT data FROM docs WHERE coll = 'inventory' AND id = $1", [id])).rows[0].data as Veri;
  const stok = async (id: string): Promise<unknown> => (await kart(id)).stockLevel;
  const hareketler = async (): Promise<Array<{ id: string; data: Veri }>> =>
    (await pg().query("SELECT id, data FROM docs WHERE coll = 'inventoryMovements' ORDER BY data->>'productId', data->>'quantity'")).rows
      .map(r => ({ id: String(r.id), data: r.data as Veri }));
  const kalem = (ek: Veri): Veri => ({ name: 'Uydurma Kalem', quantity: 2, purchasePrice: 1, ...ek });
  const gecilen = (items: unknown, ek: Veri = {}): Promise<unknown> =>
    siparisKoy('s-teslim', { status: 'Sipariş Edildi', onay: { talepId: 't-teslim', durum: 'approved' }, items, ...ek });
  const teslim = (uid = 'ic-satinalma'): Promise<Yanit> => durumIste('s-teslim', 'Teslim Alındı', uid);
  const girisi = async (): Promise<Array<{ productId: string; miktar: number; hareketId: string }>> =>
    (await siparis('s-teslim')).stokGirisi as Array<{ productId: string; miktar: number; hareketId: string }>;
  const stokGoruntusu = async (): Promise<unknown> =>
    (await pg().query("SELECT coll, id, data FROM docs WHERE coll IN ('purchaseOrders', 'inventory', 'inventoryMovements') ORDER BY coll, id")).rows;
  const TAMAM = { success: true, status: 'Teslim Alındı' };

  it('iki kalem: iki kartın stoku artar, iki hareket yazılır, sipariş satırı bayrak ve `stokGirisi` taşır', async () => {
    await kartKoy('k-b', { stockLevel: 7 });
    await kartKoy('k-a');
    await gecilen([kalem({ id: 'k-b', quantity: 3 }), kalem({ id: 'k-a', quantity: 2.5 })]);
    await temizle();
    G.__onayHavuzStok = [];
    const r = await teslim();
    // Stok okuması, yazımı ve hareket kaydı durum yazımıyla AYNI bağlantıda (GS4).
    expect(G.__onayHavuzStok).toEqual([]);
    expect([r.s, r.j, r.basliklar['cache-control']]).toEqual([200, TAMAM, 'no-store']);
    expect([await stok('k-a'), await stok('k-b')]).toEqual([12.5, 10]);
    const h = await hareketler();
    expect(h).toHaveLength(2);
    for (const [i, [urun, ad, miktar]] of ([['k-a', 'Kart k-a', 2.5], ['k-b', 'Kart k-b', 3]] as const).entries()) {
      expect(String(h[i].data.timestamp)).toMatch(ISO);
      // Belge kimliği GUID biçiminde OLMAZ: stok kodu göçü GUID kimlikli hareketi Mikro satırı sayar ve kartıyla birlikte taşımaz.
      expect(h[i].id).toMatch(/^[A-Za-z0-9]{20}$/);
      expect(bicimliGuidAnahtari(h[i].id)).toBe('');
      expect(h[i].data).toEqual({ productId: urun, productName: ad, type: 'in', quantity: miktar, reason: 'Satın Alma Siparişi #PO-ORNEK',
        notes: 'Tedarikçi: Örnek Tedarik', timestamp: h[i].data.timestamp, companyId: KIRACI });
    }
    const s = await siparis('s-teslim');
    expect([s.status, s.receivedApplied]).toEqual(['Teslim Alındı', true]);
    expect(await girisi()).toEqual([{ productId: 'k-b', miktar: 3, hareketId: h[1].id }, { productId: 'k-a', miktar: 2.5, hareketId: h[0].id }]);
    await bekle(() => gunluk().includes('DENETİM'), 5_000, 'denetim kaydı');
    // Kartlar kalem sırasıyla değil KİMLİK sırasıyla kilitlenir; yayınların hepsi COMMIT'ten sonra.
    expect(gunluk()).toEqual([
      'BEGIN', 'ENVANTER-KİLİT k-a', 'ENVANTER-KİLİT k-b', 'ENVANTER-YAZIM k-b', 'HAREKET-YAZIM', 'ENVANTER-YAZIM k-a', 'HAREKET-YAZIM',
      'SİPARİŞ-GÜNCELLEME', 'COMMIT',
      `SİPARİŞ-YAYIN set ${KIRACI}`, `ENVANTER-YAYIN set ${KIRACI}`, `ENVANTER-YAYIN set ${KIRACI}`, `HAREKET-YAYIN set ${KIRACI}`, `HAREKET-YAYIN set ${KIRACI}`,
      'DENETİM',
    ]);
    expect(yayinlar.find(y => y.coll === 'inventory' && y.id === 'k-a')?.data).toEqual(await kart('k-a'));
    expect(yayinlar.find(y => y.coll === 'purchaseOrders')?.data).toEqual(s);
  });

  it('eşleşme: önce kart kimliği, sonra dolu `sku` (kendi etiketli kart etiketsizden önce, grup içinde kimlik sırası); etiketsiz eski kart da eşleşir', async () => {
    await kartKoy('k-kimlik', { sku: 'BASKA-KOD' });
    await kartKoy('k-koda-gore', { sku: 'ORN-KOD-A' });
    await belgeKoy('inventory', 'a-etiketsiz', { sku: 'ORN-KOD-B', stockLevel: 1 });
    await kartKoy('z-kendi', { sku: 'ORN-KOD-B' });
    await kartKoy('z-kendi-2', { sku: 'ORN-KOD-B' });
    await belgeKoy('inventory', 'eski-etiketsiz', { sku: 'ORN-KOD-C', stockLevel: 1 });
    await gecilen([
      kalem({ id: 'k-kimlik', sku: 'ORN-KOD-A', name: 'bir' }), kalem({ id: 'yok-1', sku: 'ORN-KOD-B', name: 'iki' }),
      kalem({ sku: 'ORN-KOD-C', name: 'üç' }), kalem({ id: 'yok-2', sku: 'ORN-KOD-A', name: 'dört' }),
    ]);
    expect((await teslim()).j).toEqual(TAMAM);
    expect((await girisi()).map(g => g.productId)).toEqual(['k-kimlik', 'z-kendi', 'eski-etiketsiz', 'k-koda-gore']);
    expect([await stok('a-etiketsiz'), await stok('z-kendi'), await stok('z-kendi-2'), await stok('eski-etiketsiz')]).toEqual([1, 12, 10, 3]);
  });

  it('başka kiracının kartına kimlikle de `sku` ile de DOKUNULMAZ', async () => {
    await kartKoy('k-yabanci', { companyId: BASKA, sku: 'ORN-KOD-Y' });
    const once = await kart('k-yabanci');
    await gecilen([kalem({ id: 'k-yabanci', name: 'kimlikle' }), kalem({ sku: 'ORN-KOD-Y', name: 'kodla' })]);
    await temizle();
    expect((await teslim()).j).toEqual({ ...TAMAM, eslesmeyen: ['kimlikle', 'kodla'] });
    expect(await kart('k-yabanci')).toEqual(once);
    expect([await girisi(), await hareketler(), yayinlar.filter(y => y.coll === 'inventory')]).toEqual([[], [], []]);
    expect(gunluk().filter(x => x.startsWith('ENVANTER'))).toEqual([]);
  });

  it('boş `sku` eşleşmez; kartı olmayan kalem `eslesmeyen`de (ad yoksa `sku`) ve öbür kalem yine girer', async () => {
    await kartKoy('k-var');
    await kartKoy('k-kodsuz', { sku: '' });
    await kartKoy('k-hic-kodsuz');
    await gecilen([kalem({ sku: '', name: 'boş kodlu' }), kalem({ name: 'kodsuz' }), { id: 'yok', sku: 'ORN-KOD-YOK', quantity: 1 }, kalem({ id: 'k-var' })]);
    expect((await teslim()).j).toEqual({ ...TAMAM, eslesmeyen: ['boş kodlu', 'kodsuz', 'ORN-KOD-YOK'] });
    expect([await stok('k-var'), await stok('k-kodsuz'), await stok('k-hic-kodsuz')]).toEqual([12, 10, 10]);
  });

  it('miktarı sonlu ve artı sayı olmayan kalem atlanır; kalem listesi dizi değilse de teslim olur', async () => {
    await kartKoy('k-a');
    await gecilen([...[0, -1, '3', null, undefined].map(quantity => kalem({ id: 'k-a', quantity })), null, 'bozuk']);
    expect((await teslim()).j).toEqual(TAMAM);
    expect([await stok('k-a'), await girisi(), (await siparis('s-teslim')).receivedApplied]).toEqual([10, [], true]);
    await gecilen(undefined);
    expect((await teslim()).j).toEqual(TAMAM);
    expect(await girisi()).toEqual([]);
  });

  it('eski stok değeri: yok / null → 0, sayı biçimli metin sayı gibi okunur; eksi stokta kırpma yok', async () => {
    const degerler: Array<[string, unknown, number]> = [
      ['yok', undefined, 2], ['bos', null, 2], ['metin', '5', 7], ['bosluklu', ' 2.5 ', 4.5], ['nokta', '.5', 2.5], ['us', '1e1', 12], ['eksi', -5, -3],
    ];
    for (const [id, stockLevel] of degerler) await kartKoy(id, { stockLevel });
    await gecilen(degerler.map(([id]) => kalem({ id })));
    expect((await teslim()).j).toEqual(TAMAM);
    for (const [id, , sonuc] of degerler) expect(await stok(id), id).toBe(sonuc);
  });

  it('sayıya çevrilemeyen stok değeri: kart YAZILMAZ, kalem `eslesmeyen`de', async () => {
    const bozuk: unknown[] = ['', 'NaN', 'Infinity', '5,5', 'on', true, { adet: 1 }, [1]];
    for (const [i, stockLevel] of bozuk.entries()) await kartKoy(`b-${i}`, { stockLevel });
    await gecilen(bozuk.map((_, i) => kalem({ id: `b-${i}`, name: `bozuk ${i}` })));
    expect((await teslim()).j).toEqual({ ...TAMAM, eslesmeyen: bozuk.map((_, i) => `bozuk ${i}`) });
    for (const [i, stockLevel] of bozuk.entries()) expect(await stok(`b-${i}`), String(i)).toEqual(stockLevel);
    expect([await girisi(), await hareketler()]).toEqual([[], []]);
  });

  it('ondalık miktarlar kaymaz; aynı karta iki kalemin ikisi de girer', async () => {
    await kartKoy('k-a', { stockLevel: 0.1 });
    await gecilen([kalem({ id: 'k-a', quantity: 0.1 }), kalem({ id: 'k-a', quantity: 0.1 })]);
    await temizle();
    expect((await teslim()).j).toEqual(TAMAM);
    expect(await stok('k-a')).toBe(0.3);
    expect((await girisi()).map(g => [g.productId, g.miktar])).toEqual([['k-a', 0.1], ['k-a', 0.1]]);
    expect(await hareketler()).toHaveLength(2);
    expect(gunluk().filter(x => x.startsWith('ENVANTER'))).toEqual(['ENVANTER-KİLİT k-a', 'ENVANTER-YAZIM k-a', 'ENVANTER-YAZIM k-a', `ENVANTER-YAYIN set ${KIRACI}`]);
  });

  it('çözümden sonra silinen kart: stok ve hareket yazılmaz, kalem `eslesmeyen`de', async () => {
    await kartKoy('k-a');
    await kartKoy('k-silinen');
    await gecilen([kalem({ id: 'k-a' }), kalem({ id: 'k-silinen', name: 'silinen' })]);
    G.__onayEnvanterKanca = () => pg().query("DELETE FROM docs WHERE coll = 'inventory' AND id = 'k-silinen'");
    expect((await teslim()).j).toEqual({ ...TAMAM, eslesmeyen: ['silinen'] });
    expect((await girisi()).map(g => g.productId)).toEqual(['k-a']);
    expect((await hareketler()).map(h => h.data.productId)).toEqual(['k-a']);
  });

  it('`receivedApplied` olan satırda durum ilerler; stok, hareket ve `stokGirisi` yazılmaz', async () => {
    await kartKoy('k-a');
    await gecilen([kalem({ id: 'k-a' }), kalem({ id: 'yok' })], { receivedApplied: true });
    expect((await teslim()).j).toEqual(TAMAM);
    const s = await siparis('s-teslim');
    expect([s.status, 'stokGirisi' in s, await stok('k-a'), await hareketler()]).toEqual(['Teslim Alındı', false, 10, []]);
  });

  it('işaretsiz teslim isteği (eski sekme) 409; durum, stok, hareket değişmez', async () => {
    await kartKoy('k-a');
    await gecilen([kalem({ id: 'k-a' })]);
    await temizle();
    const once = await stokGoruntusu();
    const r = await istek('POST', durumYolu('s-teslim'), belirtec('ic-satinalma'), { durum: 'Teslim Alındı' });
    expect([r.s, r.j]).toEqual([409, { success: false, error: 'Uygulama güncellendi; sayfayı yenileyip yeniden deneyin.' }]);
    expect([await stokGoruntusu(), gunluk(), yayinlar]).toEqual([once, [], []]);
  });

  it('bakım kilidi varken teslim 423 ve hiçbir şey yazılmaz', async () => {
    await kartKoy('k-a');
    await gecilen([kalem({ id: 'k-a' })]);
    await belgeKoy('opsLocks', 'bakim', { aciklama: 'uydurma bakım', baslangic: new Date().toISOString() });
    await temizle();
    const once = await stokGoruntusu();
    const r = await teslim();
    expect([r.s, r.j.success, typeof r.j.error]).toEqual([423, false, 'string']);
    expect([await stokGoruntusu(), gunluk(), yayinlar]).toEqual([once, [], []]);
  });

  it('ikinci kalemin yazımı düşerse HİÇBİR şey yazılmaz; yayın ve denetim yok', async () => {
    await kartKoy('k-a');
    await kartKoy('k-b');
    await gecilen([kalem({ id: 'k-a' }), kalem({ id: 'k-b' })]);
    await temizle();
    const once = await stokGoruntusu();
    G.__onayEnvanterDusen = 2;
    const hataCasusu = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const r = await teslim();
    hataCasusu.mockRestore();
    expect([r.s, r.j]).toEqual([500, { success: false, error: 'Sipariş durumu değiştirilemedi.' }]);
    expect(await stokGoruntusu()).toEqual(once);
    expect([gunluk().at(-1), yayinlar, await siparisDenetimleri()]).toEqual(['ROLLBACK', [], []]);
  });

  it('sipariş yazımı 0 satıra düşerse stok da geri alınır (409)', async () => {
    await kartKoy('k-a');
    await gecilen([kalem({ id: 'k-a' })]);
    await temizle();
    const once = await stokGoruntusu();
    G.__onaySiparisSifirSatir = true;
    expect((await teslim()).j).toEqual(DEGISTI);
    expect([await stokGoruntusu(), yayinlar]).toEqual([once, []]);
  });

  describe('bir adım geri (GA3, GA4, GA4b)', () => {
    const GERI_ALINAMAZ = { success: false, error: 'Sipariş bu duruma geri alınamaz.' };
    const KAYIT_YOK = { success: false, error: 'Bu teslimin stok girişi kaydı yok; geri alınamaz.' };
    const KART_YOK = { success: false, error: 'Stok kartı bulunamadı; teslim geri alınamadı.' };
    const BOZUK = { success: false, error: 'Stok değeri bozuk; teslim geri alınamadı.' };
    const geriIste = (id: string, d: 'Beklemede' | 'Sipariş Edildi', uid = 'ic-satinalma'): Promise<Yanit> =>
      istek('POST', durumYolu(id), belirtec(uid), { durum: d, geriAl: true });
    const geriAl = (uid = 'ic-satinalma'): Promise<Yanit> => geriIste('s-teslim', 'Sipariş Edildi', uid);
    /** İki kartlı teslim edilmiş sipariş (uçtan): k-a 10 → 12,5; k-b 7 → 10. */
    const teslimEdilmis = async (ek: Veri = {}): Promise<void> => {
      await kartKoy('k-b', { stockLevel: 7 });
      await kartKoy('k-a');
      await gecilen([kalem({ id: 'k-b', quantity: 3 }), kalem({ id: 'k-a', quantity: 2.5 })], ek);
      expect((await teslim()).j).toEqual(TAMAM);
      await temizle();
    };
    /** Stok girişi kaydı elle yazılmış teslim satırı. */
    const teslimSatiri = (ek: Veri): Promise<unknown> => gecilen([], { status: 'Teslim Alındı', receivedApplied: true, ...ek });
    /** Hiçbir şey yazılmadan reddedildi. */
    const reddedildi = async (ad: string, ileti: Veri, d: 'Beklemede' | 'Sipariş Edildi' = 'Sipariş Edildi'): Promise<void> => {
      await temizle();
      const once = await stokGoruntusu();
      const r = await geriIste('s-teslim', d);
      expect([r.s, r.j], ad).toEqual([409, ileti]);
      expect(await stokGoruntusu(), ad).toEqual(once);
      expect([yayinlar, await siparisDenetimleri()], ad).toEqual([[], []]);
      expect([gunluk().at(-1), gunluk().includes('COMMIT')], ad).toEqual(['ROLLBACK', false]);
    };

    it('`Sipariş Edildi` → `Beklemede`: stok adımı yok, `geriAlmalar` girdisi; onay bağı ve talep aynı; denetim', async () => {
      const a = await onayli();
      await kartKoy('orn-1');
      expect((await durumIste(a.id, 'Sipariş Edildi')).s).toBe(200);
      const [t, once] = [await talep(a.talepId), await siparis(a.id)];
      // Stok yazmayan dal bakım kilidine takılmaz (GS5 yalnız stok yazabilen dallar için).
      await belgeKoy('opsLocks', 'bakim', { aciklama: 'uydurma bakım', baslangic: new Date().toISOString() });
      await temizle();
      const r = await geriIste(a.id, 'Beklemede', 'ic-mudur');
      expect([r.s, r.j, r.basliklar['cache-control']]).toEqual([200, { success: true, status: 'Beklemede' }, 'no-store']);
      const s = await siparis(a.id);
      const [iz] = s.geriAlmalar as Veri[];
      expect(String(iz.zaman)).toMatch(ISO);
      expect(s).toEqual({ ...once, status: 'Beklemede', updatedAt: s.updatedAt, geriAlmalar: [{ adim: 'Sipariş Edildi', zaman: iz.zaman, uid: 'ic-mudur' }] });
      expect([await talep(a.talepId), await stok('orn-1'), bildirimYayinlari]).toEqual([t, 10, []]);
      await bekle(() => gunluk().includes('DENETİM'), 5_000, 'denetim kaydı');
      expect(gunluk()).toEqual(['BEGIN', 'SİPARİŞ-GÜNCELLEME', 'COMMIT', `SİPARİŞ-YAYIN set ${KIRACI}`, 'DENETİM']);
      expect(yayinlar[0].data).toEqual(s);
      const d = (await siparisDenetimleri()).map(x => [x.action, x.details]);
      expect(d).toEqual([['Satın alma siparişi adımı geri alındı', `${a.id}: Sipariş Edildi → Beklemede`]]);
    });

    it('`Teslim Alındı` → `Sipariş Edildi`: stok düşer, hareketler silinir (kiracı etiketli silme olayı), bayrak iner, `stokGirisi` kalkar', async () => {
      await teslimEdilmis();
      const [h, once] = [await hareketler(), await siparis('s-teslim')];
      G.__onayHavuzStok = [];
      const r = await geriAl();
      expect(G.__onayHavuzStok).toEqual([]);
      expect([r.s, r.j]).toEqual([200, { success: true, status: 'Sipariş Edildi' }]);
      expect([await stok('k-a'), await stok('k-b'), await hareketler()]).toEqual([10, 7, []]);
      const s = await siparis('s-teslim');
      const [iz] = s.geriAlmalar as Veri[];
      const beklenen: Veri = { ...once, status: 'Sipariş Edildi', receivedApplied: false, updatedAt: s.updatedAt,
        geriAlmalar: [{ adim: 'Teslim Alındı', zaman: iz.zaman, uid: 'ic-satinalma' }] };
      delete beklenen.stokGirisi;
      expect(s).toEqual(beklenen);
      await bekle(() => gunluk().includes('DENETİM'), 5_000, 'denetim kaydı');
      expect(gunluk()).toEqual([
        'BEGIN', 'ENVANTER-KİLİT k-a', 'ENVANTER-KİLİT k-b', 'ENVANTER-YAZIM k-b', 'HAREKET-SİLME', 'ENVANTER-YAZIM k-a', 'HAREKET-SİLME',
        'SİPARİŞ-GÜNCELLEME', 'COMMIT',
        `SİPARİŞ-YAYIN set ${KIRACI}`, `ENVANTER-YAYIN set ${KIRACI}`, `ENVANTER-YAYIN set ${KIRACI}`,
        `HAREKET-YAYIN delete ${KIRACI}`, `HAREKET-YAYIN delete ${KIRACI}`,
        'DENETİM',
      ]);
      expect(yayinlar.filter(y => y.coll === 'inventoryMovements').map(y => [y.id, 'data' in y]).sort()).toEqual(h.map(x => [x.id, false]).sort());
      expect(yayinlar.find(y => y.coll === 'inventory' && y.id === 'k-a')?.data).toEqual(await kart('k-a'));
      expect((await siparisDenetimleri()).map(x => x.details)).toContain('s-teslim: Teslim Alındı → Sipariş Edildi');
    });

    it('iki sipariş 10’ar teslim, 20 çıkış, ikisi geri alınır ve yeniden teslim alınır: son stok geri almalardan önceki gibi', async () => {
      await kartKoy('k-a', { stockLevel: 0 });
      for (const id of ['s-bir', 's-iki']) {
        await siparisKoy(id, { status: 'Sipariş Edildi', onay: { talepId: 't', durum: 'approved' }, items: [kalem({ id: 'k-a', quantity: 10 })] });
        expect((await durumIste(id, 'Teslim Alındı')).s).toBe(200);
      }
      await kartKoy('k-a', { stockLevel: 0 });
      for (const id of ['s-bir', 's-iki']) expect((await geriIste(id, 'Sipariş Edildi')).s).toBe(200);
      expect(await stok('k-a')).toBe(-20);
      for (const id of ['s-bir', 's-iki']) expect((await durumIste(id, 'Teslim Alındı')).s).toBe(200);
      expect([await stok('k-a'), (await hareketler()).length]).toEqual([0, 2]);
    });

    it('aynı karta iki kalemli teslim: ikisi de ayrı yazımla düşer, ondalık kaymaz', async () => {
      await kartKoy('k-a', { stockLevel: 0.1 });
      await gecilen([kalem({ id: 'k-a', quantity: 0.1 }), kalem({ id: 'k-a', quantity: 0.1 })]);
      expect((await teslim()).j).toEqual(TAMAM);
      await temizle();
      expect((await geriAl()).s).toBe(200);
      expect([await stok('k-a'), await hareketler()]).toEqual([0.1, []]);
      expect(gunluk().filter(x => x.startsWith('ENVANTER'))).toEqual(['ENVANTER-KİLİT k-a', 'ENVANTER-YAZIM k-a', 'ENVANTER-YAZIM k-a', `ENVANTER-YAYIN set ${KIRACI}`]);
    });

    it('stok değeri yok / null → 0 sayılır, metin sayı gibi okunur; etiketsiz eski kart da düşer', async () => {
      await kartKoy('yok', { stockLevel: undefined });
      await kartKoy('bos', { stockLevel: null });
      await kartKoy('metin', { stockLevel: '5' });
      await belgeKoy('inventory', 'eski', { stockLevel: 1 });
      await teslimSatiri({ stokGirisi: ['yok', 'bos', 'metin', 'eski'].map(productId => ({ productId, miktar: 2, hareketId: `h-${productId}` })) });
      expect((await geriAl()).s).toBe(200);
      expect([await stok('yok'), await stok('bos'), await stok('metin'), await stok('eski')]).toEqual([-2, -2, 3, -1]);
    });

    it('boş `stokGirisi` (hiçbir kalem stoka girmemiş) geri alınır', async () => {
      await teslimSatiri({ stokGirisi: [] });
      expect((await geriAl()).j).toEqual({ success: true, status: 'Sipariş Edildi' });
      const s = await siparis('s-teslim');
      expect([s.status, s.receivedApplied, 'stokGirisi' in s]).toEqual(['Sipariş Edildi', false, false]);
    });

    it('stok girişi kaydı olmayan teslim (bayrak yok / `true` değil, `stokGirisi` dizi değil) 409; onay bağına bakılmaz', async () => {
      await kartKoy('k-a');
      const giris = [{ productId: 'k-a', miktar: 2, hareketId: 'h-1' }];
      for (const [ad, ek] of [
        ['bayraksız', { stokGirisi: giris, receivedApplied: undefined }], ['bayrak false', { stokGirisi: giris, receivedApplied: false }],
        ['bayrak metin', { stokGirisi: giris, receivedApplied: 'true' }], ['giriş yok', {}], ['giriş dizi değil', { stokGirisi: {} }],
        ['onaysız ve girişsiz', { onay: undefined }],
      ] as const) {
        await teslimSatiri(ek);
        await reddedildi(ad, KAYIT_YOK);
      }
    });

    it('bozuk `stokGirisi` girdisi: hiçbir şey yazılmaz', async () => {
      await kartKoy('k-a');
      const tam = { productId: 'k-a', miktar: 2, hareketId: 'h-1' };
      for (const bozuk of [null, 'metin', { ...tam, productId: '' }, { ...tam, miktar: '2' }, { ...tam, miktar: -2 }, { ...tam, miktar: undefined }, { ...tam, hareketId: 7 }]) {
        await teslimSatiri({ stokGirisi: [tam, bozuk] });
        await reddedildi(JSON.stringify(bozuk), KAYIT_YOK);
      }
    });

    it('silinmiş ya da başka kiracının kartı: 409 ve hiçbir şey yazılmaz', async () => {
      await teslimEdilmis();
      await pg().query("DELETE FROM docs WHERE coll = 'inventory' AND id = 'k-a'");
      await reddedildi('silinmiş', KART_YOK);
      await kartKoy('k-a', { companyId: BASKA });
      await reddedildi('başka kiracı', KART_YOK);
      expect(gunluk().filter(x => x.startsWith('ENVANTER-YAZIM'))).toEqual([]);
    });

    it('stok değeri bozuk kart: 409 ve hiçbir şey yazılmaz', async () => {
      await teslimEdilmis();
      for (const stockLevel of ['', 'NaN', '5,5', true, { adet: 1 }]) {
        await kartKoy('k-b', { stockLevel });
        await reddedildi(JSON.stringify(stockLevel), BOZUK);
      }
    });

    it('hareket belgesi önceden silinmişse geri alma yine olur; başka kiracının belgesine dokunulmaz', async () => {
      await teslimEdilmis();
      const [bir, iki] = await hareketler();
      await pg().query("DELETE FROM docs WHERE coll = 'inventoryMovements' AND id = $1", [bir.id]);
      await belgeKoy('inventoryMovements', iki.id, { ...iki.data, companyId: BASKA });
      expect((await geriAl()).s).toBe(200);
      expect([await stok('k-a'), await stok('k-b')]).toEqual([10, 7]);
      expect((await hareketler()).map(h => h.id)).toEqual([iki.id]);
      expect(yayinlar.filter(y => y.coll === 'inventoryMovements')).toEqual([]);
    });

    it('bakım kilidi varken teslimin geri alınması 423 ve hiçbir şey yazılmaz', async () => {
      await teslimEdilmis();
      await belgeKoy('opsLocks', 'bakim', { aciklama: 'uydurma bakım', baslangic: new Date().toISOString() });
      const once = await stokGoruntusu();
      const r = await geriAl();
      expect([r.s, r.j.success, typeof r.j.error]).toEqual([423, false, 'string']);
      expect([await stokGoruntusu(), gunluk(), yayinlar]).toEqual([once, [], []]);
    });

    it('yanlış hedef ve onaysız kayıt 409; olmayan ve başka kiracının siparişi 404', async () => {
      await teslimEdilmis();
      await reddedildi('teslim → Beklemede', GERI_ALINAMAZ, 'Beklemede');
      for (const [status, d] of [['Beklemede', 'Beklemede'], ['Beklemede', 'Sipariş Edildi'], ['Sipariş Edildi', 'Sipariş Edildi'], ['İptal Edildi', 'Beklemede'], ['Taslak', 'Beklemede']] as const) {
        await gecilen([], { status });
        await reddedildi(`${status} → ${d}`, GERI_ALINAMAZ, d);
      }
      for (const onay of [undefined, { talepId: 't', durum: 'pending' }, { talepId: 't', durum: 'cancelled' }]) {
        await gecilen([], { onay });
        await reddedildi(`onay ${JSON.stringify(onay)}`, GERI_ALINAMAZ, 'Beklemede');
        await teslimSatiri({ onay, stokGirisi: [] });
        await reddedildi(`teslim, onay ${JSON.stringify(onay)}`, GERI_ALINAMAZ);
      }
      await siparisKoy('s-baska', { companyId: BASKA, status: 'Sipariş Edildi', onay: { talepId: 't', durum: 'approved' } });
      for (const id of ['yok', 's-baska']) {
        for (const d of ['Beklemede', 'Sipariş Edildi'] as const) expect((await geriIste(id, d)).s, `${id} ${d}`).toBe(404);
      }
    });

    it('Lojistik, Muhasebe ve Satış geri alamaz (403)', async () => {
      await teslimEdilmis();
      const once = await stokGoruntusu();
      for (const uid of ['ic-lojistik', 'ic-muhasebe', 'ic-satis']) {
        for (const d of ['Beklemede', 'Sipariş Edildi'] as const) expect((await geriIste('s-teslim', d, uid)).s, `${uid} ${d}`).toBe(403);
      }
      expect([await stokGoruntusu(), yayinlar]).toEqual([once, []]);
    });

    it('koşullu yazım 0 satır → 409 ve tam geri alma (iki dal)', async () => {
      await teslimEdilmis();
      G.__onaySiparisSifirSatir = true;
      await reddedildi('teslim', DEGISTI);
      await gecilen([]);
      await reddedildi('sipariş edildi', DEGISTI, 'Beklemede');
    });

    it('geri alma okunan durumu koşul olarak taşır: yazımdan önce durum değişmişse 409', async () => {
      await gecilen([]);
      await temizle();
      G.__onayYazimOncesi = () => pg().query("UPDATE docs SET data = jsonb_set(data, '{status}', '\"İptal Edildi\"') WHERE coll = 'purchaseOrders' AND id = 's-teslim'");
      const r = await geriIste('s-teslim', 'Beklemede');
      expect(G.__onayYazimOncesi, 'kanca koştu').toBeUndefined();
      expect([r.s, r.j, 'geriAlmalar' in await siparis('s-teslim'), yayinlar]).toEqual([409, DEGISTI, false, []]);
    });

    it('ikinci kartın yazımı düşerse HİÇBİR şey yazılmaz; yayın ve denetim yok', async () => {
      await teslimEdilmis();
      const once = await stokGoruntusu();
      G.__onayEnvanterDusen = 2;
      const hataCasusu = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      const r = await geriAl();
      hataCasusu.mockRestore();
      expect([r.s, r.j]).toEqual([500, { success: false, error: 'Sipariş durumu değiştirilemedi.' }]);
      expect(await stokGoruntusu()).toEqual(once);
      expect([gunluk().at(-1), yayinlar, await siparisDenetimleri()]).toEqual(['ROLLBACK', [], []]);
    });

    it('bayraksız `Sipariş Edildi` isteği (durum `Teslim Alındı`) geri alma SAYILMAZ', async () => {
      await teslimEdilmis();
      const once = await stokGoruntusu();
      const r = await durumIste('s-teslim', 'Sipariş Edildi');
      expect([r.s, r.j]).toEqual([409, { success: false, error: 'Sipariş bu duruma geçirilemez.' }]);
      expect([await stokGoruntusu(), yayinlar]).toEqual([once, []]);
    });

    it('geri alınan sipariş yeniden ilerletilir, stok yeniden girer; aynı geri alma yinelenince 409; iz birikir', async () => {
      await teslimEdilmis();
      expect((await geriAl()).s).toBe(200);
      await reddedildi('yineleme', GERI_ALINAMAZ);
      expect((await teslim()).j).toEqual(TAMAM);
      expect([await stok('k-a'), await stok('k-b'), (await hareketler()).length, (await girisi()).length]).toEqual([12.5, 10, 2, 2]);
      expect((await geriAl()).s).toBe(200);
      expect((await geriIste('s-teslim', 'Beklemede')).s).toBe(200);
      expect((await siparis('s-teslim')).geriAlmalar).toMatchObject([{ adim: 'Teslim Alındı' }, { adim: 'Teslim Alındı' }, { adim: 'Sipariş Edildi' }]);
      expect((await durumIste('s-teslim', 'Sipariş Edildi')).s).toBe(200);
    });
  });
});

describe('SU2 — karar siparişe işlenir', () => {
  const BEKLEMIYOR = { success: false, error: 'Bağlı sipariş onay beklemiyor; talep yalnız reddedilebilir.' };

  it.each([
    ['approved', 'Beklemede', 'approved'], ['rejected', 'İptal Edildi', 'rejected'], ['in_review', 'Taslak', 'in_review'],
  ] as const)('%s → sipariş %s; iki belge tek işlemde, iki yayın; kilit sırası talep → sipariş', async (k, status, bag) => {
    const a = await acilan();
    await temizle();
    const r = await karar(a.talepId, { karar: k });
    expect([r.s, r.j]).toEqual([200, { success: true, status: k }]);
    const s = await siparis(a.id);
    expect(s).toMatchObject({ status, onay: { talepId: a.talepId, durum: bag } });
    expect(String(s.updatedAt)).toMatch(ISO);
    expect(kilitler()).toEqual(['TALEP-KİLİT', 'SİPARİŞ-KİLİT']);
    expect(gunluk().slice(0, 6)).toEqual(['BEGIN', 'GÜNCELLEME', 'SİPARİŞ-GÜNCELLEME', 'COMMIT', `YAYIN set ${KIRACI}`, `SİPARİŞ-YAYIN set ${KIRACI}`]);
    expect(yayinlar[1].data).toEqual(s);
  });

  it('sipariş yazımı düşerse talep de değişmez; 0 satırda 409 ve tam geri alma', async () => {
    const a = await acilan();
    await temizle();
    const once = await goruntu();
    const sus = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    G.__onayPatlat = 'siparis-guncelleme';
    const r = await karar(a.talepId, { karar: 'approved' });
    sus.mockRestore();
    delete G.__onayPatlat;
    expect(r.s).toBe(500);
    await geriAlindi(once);
    gunluk().length = 0;
    G.__onaySiparisSifirSatir = true;
    const s = await karar(a.talepId, { karar: 'approved' });
    expect([s.s, s.j]).toEqual([409, DEGISTI]);
    await geriAlindi(once);
  });

  it.each([
    ['silinmiş sipariş', async (): Promise<unknown> => undefined],
    ['başka kiracının siparişi', (): Promise<unknown> => siparisKoy('s-x', { companyId: BASKA, onay: { talepId: 't-x', durum: 'pending' } })],
    ['başka talebe bağlı', (): Promise<unknown> => siparisKoy('s-x', { onay: { talepId: 't-diger', durum: 'pending' } })],
    ['`Taslak` değil', (): Promise<unknown> => siparisKoy('s-x', { status: 'İptal Edildi', onay: { talepId: 't-x', durum: 'pending' } })],
  ])('%s: onay ve inceleme 409, ret yalnız talebi kapatır', async (_ad, kur) => {
    await talepKoy('t-x', { type: 'purchase_order', kaynak: { tur: 'purchaseOrders', kimlik: 's-x' } });
    await kur();
    const once = await goruntu();
    for (const k of ['approved', 'in_review']) {
      const r = await karar('t-x', { karar: k });
      expect([r.s, r.j], k).toEqual([409, BEKLEMIYOR]);
    }
    expect(await goruntu()).toEqual(once);
    yayinlar = [];
    gunluk().length = 0;
    expect((await karar('t-x', { karar: 'rejected' })).s).toBe(200);
    expect((await talep('t-x')).status).toBe('rejected');
    expect(yayinlar.map(y => y.coll)).toEqual(['approvalRequests']);
    expect(gunluk()).not.toContain('SİPARİŞ-GÜNCELLEME');
  });

  it('`kaynak`sız, başka türde ya da biçimsiz kaynak kimlikli talepte siparişe dokunulmaz', async () => {
    await siparisKoy('s-x', { onay: { talepId: 't1', durum: 'pending' } });
    await talepKoy('t1', { type: 'purchase_order' });
    await talepKoy('t2', { type: 'other', kaynak: { tur: 'purchaseOrders', kimlik: 's-x' } });
    await talepKoy('t3', { type: 'purchase_order', kaynak: { tur: 'purchaseOrders', kimlik: 'a.b' } });
    await talepKoy('t4', { type: 'purchase_order', kaynak: { tur: 'baska', kimlik: 's-x' } });
    const once = await siparis('s-x');
    for (const id of ['t1', 't2', 't3', 't4']) expect((await karar(id, { karar: 'approved' })).s, id).toBe(200);
    expect(await siparis('s-x')).toEqual(once);
    expect(kilitler()).not.toContain('SİPARİŞ-KİLİT');
  });

  it('kendi talebi: açan ve düzenleyen, başka yetkili varken onaylayamaz; üçüncü yetkili onaylar', async () => {
    const a = await acilan('uc-a');
    const r = await guncelle(a.id, icerik(), 'uc-b');
    const yeni = String(r.j.talepId);
    expect((await talep(yeni)).requestedByUid).toBe('uc-b');
    for (const uid of ['uc-a', 'uc-b']) {
      for (const k of ['approved', 'rejected', 'in_review']) expect((await karar(yeni, { karar: k }, uid)).j, `${uid} ${k}`).toEqual(KENDI_TALEBI);
    }
    expect((await karar(yeni, { karar: 'approved' }, 'uc-c')).s).toBe(200);
    expect((await siparis(a.id)).status).toBe('Beklemede');
  });

  it('iki yetkilili kiracıda biri açıp öbürü düzenlediyse ikisi de 403; iptal çalışır', async () => {
    const a = await acilan('duru-admin');
    const yeni = String((await guncelle(a.id, icerik(), 'duru-admin2')).j.talepId);
    for (const uid of ['duru-admin', 'duru-admin2']) expect((await karar(yeni, { karar: 'approved' }, uid)).j, uid).toEqual(KENDI_TALEBI);
    expect((await durumIste(a.id, 'İptal Edildi', 'duru-admin')).s).toBe(200);
  });

  it('A açar, B reddeder, B geri alır: ikisi de yeni talebe karar veremez', async () => {
    const a = await acilan('duru-admin');
    expect((await karar(a.talepId, { karar: 'rejected' }, 'duru-admin2')).s).toBe(200);
    const yeni = String((await guncelle(a.id, icerik(), 'duru-admin2')).j.talepId);
    for (const uid of ['duru-admin', 'duru-admin2']) expect((await karar(yeni, { karar: 'approved' }, uid)).j, uid).toEqual(KENDI_TALEBI);
  });

  it('tek Yönetici’li kiracıda Yönetici kendi siparişini onaylar', async () => {
    const a = await acilan('tek-admin');
    const r = await karar(a.talepId, { karar: 'approved' }, 'tek-admin');
    expect(r.s, r.metin).toBe(200);
    expect((await siparis(a.id)).status).toBe('Beklemede');
  });

  it('`katkiUidler` olmayan ya da dizi olmayan siparişte yalnız talep edene bakılır', async () => {
    for (const [ek, n] of [[{}, 1], [{ katkiUidler: 'ic-mudur' }, 2]] as const) {
      await talepKoy(`t-${n}`, { type: 'purchase_order', kaynak: { tur: 'purchaseOrders', kimlik: `s-${n}` } });
      await siparisKoy(`s-${n}`, { onay: { talepId: `t-${n}`, durum: 'pending' }, ...ek });
      const r = await karar(`t-${n}`, { karar: 'approved' }, 'ic-mudur');
      expect(r.s, r.metin).toBe(200);
    }
  });
});

describe('SU1 — satın alma türü bu yoldan açılmaz', () => {
  it('`purchase_order` 400, yazım yok', async () => {
    const r = await ac(temelTalep({ type: 'purchase_order' }));
    expect([r.s, r.j]).toEqual([400, { success: false, error: 'Talep bilgileri geçersiz.' }]);
    expect(await talepSayisi()).toBe(0);
  });
});

// ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
describe('zil bildirimi (OB / OY)', () => {
  /** `KIRACI`'nın Yönetici ve Müdür hesapları (kimliğe göre sıralı). */
  const YETKILI = ['ic-admin', 'ic-mfa', 'ic-mudur'];
  type Tur = 'info' | 'success' | 'warning';
  type Olay = 'bekliyor' | 'karar' | 'kapandi';
  const BEKLEYEN = 'Onay bekleyen talep', KAPANDI = 'Talebiniz kapandı';

  const bildirimler = async (): Promise<Array<{ id: string; data: Veri }>> =>
    (await pg().query("SELECT id, data FROM docs WHERE coll = 'notifications' ORDER BY data->>'userId', data->'hedef'->>'olay', id")).rows
      .map(r => ({ id: String(r.id), data: r.data as Veri }));
  const hedefi = (b: Veri): { tur: string; talepId: string; olay: string } => b.hedef as { tur: string; talepId: string; olay: string };
  /** «alıcı olay talep okundu» satırları. */
  const ozet = async (): Promise<string[]> =>
    (await bildirimler()).map(b => `${b.data.userId} ${hedefi(b.data).olay} ${hedefi(b.data).talepId} ${b.data.read}`);
  const satir = (uid: string, olay: Olay, talepId: string, okundu = false): string => `${uid} ${olay} ${talepId} ${okundu}`;
  const beklenen = (userId: string, title: string, message: string, type: Tur, talepId: string, olay: Olay, createdAt: unknown): Veri =>
    ({ userId, title, message, type, read: false, createdAt, hedef: { tur: 'onay', talepId, olay } });
  /** Bütün satırlar birebir beklenen belge; `createdAt` ISO dizesi; her satır TEK kez, aynı gövdeyle yayınlanmış. */
  const tamamen = async (alicilar: string[], title: string, message: string, type: Tur, talepId: string, olay: Olay): Promise<void> => {
    const hepsi = (await bildirimler()).filter(b => hedefi(b.data).talepId === talepId && hedefi(b.data).olay === olay);
    expect(hepsi.map(b => b.data.userId), `${olay} alıcıları`).toEqual(alicilar);
    for (const b of hepsi) {
      expect(String(b.data.createdAt)).toMatch(ISO);
      expect(b.data).toEqual(beklenen(String(b.data.userId), title, message, type, talepId, olay, b.data.createdAt));
      const yayin = bildirimYayinlari.filter(y => y.id === b.id);
      expect(yayin.map(y => [y.type, y.uid, y.data])).toEqual([['set', b.data.userId, b.data]]);
    }
  };
  const sessiz = () => vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  /** Yalnız bu modülün uyarıları (sunucunun açılış uyarıları aynı casusta durabilir). */
  const uyarilar = (casus: { mock: { calls: unknown[][] } }): string[] => casus.mock.calls.map(c => String(c[0])).filter(x => x.startsWith('[onay]'));

  it('OB1: yeni talep → kiracının öbür Yönetici / Müdür hesapları; işlemi yapan, başka rol ve başka kiracı almaz', async () => {
    const r = await ac(temelTalep(), 'ic-mudur');
    await tamamen(['ic-admin', 'ic-mfa'], BEKLEYEN, 'Uydurma Müdür: Uydurma talep', 'info', String(r.j.id), 'bekliyor');
    expect(await bildirimler()).toHaveLength(2);
  });

  it('OB2: yeni sipariş → yetkililer; aynı `istekKimligi` tekrarında bildirim yok; ilerletmede bildirim yok', async () => {
    const govde = siparisGovdesi();
    const r = await siparisIste(govde);
    const talepId = String(r.j.talepId);
    await tamamen(YETKILI, BEKLEYEN, 'Uydurma Satın Almacı: Satınalma Talebi: Örnek Tedarik (2 kalem)', 'info', talepId, 'bekliyor');
    await temizle();
    expect((await siparisIste(govde)).s).toBe(200);
    expect([(await bildirimler()).length, bildirimYayinlari, gunluk().includes('BİLDİRİM')]).toEqual([3, [], false]);
    expect((await karar(talepId, { karar: 'approved' })).s).toBe(200);
    await temizle();
    const once = await bildirimler();
    for (const d of ['Sipariş Edildi', 'Teslim Alındı']) expect((await durumIste(String(r.j.id), d)).s, d).toBe(200);
    expect(await bildirimler()).toEqual(once);
    expect(bildirimYayinlari).toEqual([]);
    expect(gunluk()).not.toContain('BİLDİRİM');
  });

  it('OB3 + OB4: yeni talep yetkililere, ESKİ talebin sahibine «kapandı» (eski kimlik ve başlık); eski bekleyenler okundu olur', async () => {
    const a = await acilan();
    await temizle();
    const r = await guncelle(a.id, icerik({ supplier: 'Başka Örnek' }), 'ic-lojistik');
    const yeni = String(r.j.talepId);
    await tamamen(YETKILI, BEKLEYEN, `${eposta('ic-lojistik')}: Satınalma Talebi: Başka Örnek (2 kalem)`, 'info', yeni, 'bekliyor');
    await tamamen(['ic-satinalma'], KAPANDI, 'Sipariş düzenlendi, yeni talep açıldı · Satınalma Talebi: Örnek Tedarik (2 kalem)', 'info', a.talepId, 'kapandi');
    const eskiBekleyen = (await bildirimler()).filter(b => hedefi(b.data).talepId === a.talepId && hedefi(b.data).olay === 'bekliyor');
    expect(eskiBekleyen.map(b => b.data.read)).toEqual([true, true, true]);
    // Kapanan her satır yeni gövdesiyle yayınlanır.
    for (const b of eskiBekleyen) expect(bildirimYayinlari.filter(y => y.id === b.id).map(y => [y.uid, y.data])).toEqual([[b.data.userId, b.data]]);
    expect(await bildirimler()).toHaveLength(7);
  });

  it('OB3 + OB4: tek Yönetici açar, Lojistik düzenler → Yönetici ikisini de alır', async () => {
    const a = await acilan('tek-admin');
    expect(await bildirimler()).toEqual([]);
    const yeni = String((await guncelle(a.id, icerik(), 'tek-lojistik')).j.talepId);
    expect((await ozet()).sort()).toEqual([satir('tek-admin', 'bekliyor', yeni), satir('tek-admin', 'kapandi', a.talepId)].sort());
  });

  it('karar veremeyecek katkıcı yetkili `bekliyor` almaz, yalnız «kapandı» alır', async () => {
    const a = await acilan('davet-mudur');
    await temizle();
    const once = await ozet();
    expect(once).toEqual([satir('davet-admin', 'bekliyor', a.talepId)]);
    const yeni = String((await guncelle(a.id, icerik(), 'davet-lojistik')).j.talepId);
    expect((await ozet()).sort()).toEqual([
      satir('davet-admin', 'bekliyor', a.talepId, true), satir('davet-admin', 'bekliyor', yeni), satir('davet-mudur', 'kapandi', a.talepId),
    ].sort());
  });

  it('bütün yetkililer katkıcıysa `bekliyor` kimseye yazılmaz; sahip kendi düzenlemesinde «kapandı» almaz', async () => {
    const a = await acilan('duru-admin');
    await temizle();
    const yeni = String((await guncelle(a.id, icerik(), 'duru-admin2')).j.talepId);
    expect((await ozet()).filter(x => x.includes(yeni))).toEqual([]);
    expect((await ozet()).filter(x => x.includes('kapandi'))).toEqual([satir('duru-admin', 'kapandi', a.talepId)]);
    const b = await acilan();
    await temizle();
    expect((await guncelle(b.id, icerik())).s).toBe(200);
    expect((await ozet()).filter(x => x.includes(`kapandi ${b.talepId}`))).toEqual([]);
  });

  it('tek yetkilinin kendi talebinde bildirim yok; aynı kiracıda başkasının talebinde o yetkili alır', async () => {
    expect((await ac(temelTalep(), 'tek-admin')).s).toBe(200);
    expect(await bildirimler()).toEqual([]);
    const r = await ac(temelTalep(), 'tek-satis');
    expect(await ozet()).toEqual([satir('tek-admin', 'bekliyor', String(r.j.id))]);
  });

  it.each([
    ['approved', 'success', 'Talebiniz onaylandı', true], ['rejected', 'warning', 'Talebiniz reddedildi', true],
    ['in_review', 'info', 'Talebiniz incelemeye alındı', false],
  ] as const)('OB5–OB7 %s: sahibe %s bildirimi; bekleyenler okundu: %s; not bildirime girmez', async (k, tur, baslik, kapanir) => {
    const t = String((await ac(temelTalep())).j.id);
    const baska = String((await ac(temelTalep())).j.id);
    await temizle();
    expect((await karar(t, { karar: k, not: 'Gizli not metni' })).s).toBe(200);
    await tamamen(['ic-satis'], baslik, 'Uydurma talep', tur, t, 'karar');
    expect((await ozet()).filter(x => x.includes(`bekliyor ${t}`))).toEqual(YETKILI.map(u => satir(u, 'bekliyor', t, kapanir)));
    expect((await ozet()).filter(x => x.includes(baska))).toEqual(YETKILI.map(u => satir(u, 'bekliyor', baska)));
    expect(bildirimYayinlari).toHaveLength(kapanir ? 4 : 1);
    expect(JSON.stringify(await bildirimler())).not.toContain('Gizli not');
  });

  it('iki katkıcılı siparişte karar bildirimi yalnız son gönderene', async () => {
    const a = await acilan();
    const t = String((await guncelle(a.id, icerik(), 'ic-lojistik')).j.talepId);
    expect((await karar(t, { karar: 'approved' })).s).toBe(200);
    expect((await bildirimler()).filter(b => hedefi(b.data).olay === 'karar').map(b => b.data.userId)).toEqual(['ic-lojistik']);
  });

  it('OY3: okunmuş bekleyen yeniden yayınlanmaz', async () => {
    const t = String((await ac(temelTalep())).j.id);
    await pg().query("UPDATE docs SET data = data || '{\"read\": true}'::jsonb WHERE coll = 'notifications' AND data->>'userId' = 'ic-admin'");
    await temizle();
    expect((await karar(t, { karar: 'approved' })).s).toBe(200);
    expect(bildirimYayinlari.filter(y => y.data?.hedef && hedefi(y.data).olay === 'bekliyor').map(y => y.uid).sort()).toEqual(['ic-mfa', 'ic-mudur']);
  });

  it('OB8: iptal → açık talebin sahibine «kapandı», bekleyenler okundu; iptal eden sahipse bildirim yok', async () => {
    const a = await acilan();
    await temizle();
    expect((await durumIste(a.id, 'İptal Edildi', 'ic-mudur')).s).toBe(200);
    // İptalde de bildirim COMMIT, yayın ve denetimden SONRA yazılır.
    expect(gunluk()).toEqual(['BEGIN', 'GÜNCELLEME', 'SİPARİŞ-GÜNCELLEME', 'COMMIT', `YAYIN set ${KIRACI}`, `SİPARİŞ-YAYIN set ${KIRACI}`, 'DENETİM', 'BİLDİRİM']);
    await tamamen(['ic-satinalma'], KAPANDI, 'Sipariş iptal edildi · Satınalma Talebi: Örnek Tedarik (2 kalem)', 'info', a.talepId, 'kapandi');
    expect((await ozet()).filter(x => x.includes('bekliyor'))).toEqual(YETKILI.map(u => satir(u, 'bekliyor', a.talepId, true)));
    const b = await acilan();
    await temizle();
    expect((await durumIste(b.id, 'İptal Edildi')).s).toBe(200);
    expect((await ozet()).filter(x => x.includes(b.talepId))).toEqual(YETKILI.map(u => satir(u, 'bekliyor', b.talepId, true)));
  });

  it('sonuçlanmış talepte «kapandı» yok: reddedilenin yeniden gönderilmesi ve onaylının iptali', async () => {
    const a = await acilan();
    expect((await karar(a.talepId, { karar: 'rejected' })).s).toBe(200);
    expect((await guncelle(a.id, icerik(), 'ic-lojistik')).s).toBe(200);
    const b = await onayli();
    expect((await durumIste(b.id, 'İptal Edildi', 'ic-mudur')).s).toBe(200);
    expect((await ozet()).filter(x => x.includes('kapandi'))).toEqual([]);
  });

  it.each([
    ['başka kiracıya geçmiş', 'b-satis'], ['dış role düşmüş', 'dis-bayi'], ['rolsüz', 'ic-rolsuz'], ['kaydı olmayan', 'yok-uid'], ['boş', ''],
  ])('sahip %s ise karar bildirimi yazılmaz', async (_ad, uid) => {
    await talepKoy('t1', { requestedByUid: uid });
    expect((await karar('t1', { karar: 'rejected' })).s).toBe(200);
    expect(await bildirimler()).toEqual([]);
  });

  it('talep edeni olmayan eski kayıtta hata yok; siparişi silinmiş talepte sahip yine alır', async () => {
    const uyari = sessiz();
    await talepKoy('t-eski', {}, ['requestedByUid']);
    expect((await karar('t-eski', { karar: 'rejected' })).s).toBe(200);
    expect(await bildirimler()).toEqual([]);
    await talepKoy('t-x', { type: 'purchase_order', kaynak: { tur: 'purchaseOrders', kimlik: 's-yok' } });
    expect((await karar('t-x', { karar: 'rejected' })).s).toBe(200);
    expect(await ozet()).toEqual([satir('ic-satis', 'karar', 't-x')]);
    expect(uyarilar(uyari)).toEqual([]);
    uyari.mockRestore();
  });

  it('ret yollarında ve geri alınan işlemde `notifications` değişmez, yayın yok', async () => {
    const a = await acilan();
    const kendi = await acilan('ic-mudur');
    await temizle();
    const once = await bildirimler();
    const sus = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect((await ac(temelTalep({ status: 'approved' }))).s).toBe(400);
    expect((await karar(a.talepId, { karar: 'approved' }, 'ic-satis')).s).toBe(403);
    expect((await karar(kendi.talepId, { karar: 'approved' }, 'ic-mudur')).j).toEqual(KENDI_TALEBI);
    expect((await durumIste(a.id, 'Sipariş Edildi')).s).toBe(409);
    G.__onaySifirSatir = true;
    expect((await karar(a.talepId, { karar: 'approved' })).s).toBe(409);
    expect((await guncelle(a.id, icerik())).s).toBe(409);
    delete G.__onaySifirSatir;
    G.__onayPatlat = 'siparis-yazim';
    expect((await siparisIste(siparisGovdesi())).s).toBe(500);
    sus.mockRestore();
    expect(await bildirimler()).toEqual(once);
    expect(bildirimYayinlari).toEqual([]);
    expect(gunluk()).not.toContain('BİLDİRİM');
  });

  it('ileti 300 birimde kesilir, vekil çifti bölünmez', async () => {
    await belgeKoy('users', 'uzun-satis', { role: 'Sales', companyId: 'KIRACI-TEK', displayName: 'a'.repeat(150) });
    expect((await ac(temelTalep({ title: `${'b'.repeat(147)}😀c` }), 'uzun-satis')).s).toBe(200);
    expect((await bildirimler()).map(b => b.data.message)).toEqual([`${'a'.repeat(150)}: ${'b'.repeat(147)}`]);
  });

  it('bir olayda en çok 50 alıcı: sınır çıkarmalardan SONRA; fazlası için TEK uyarı', async () => {
    for (let i = 0; i < 52; i++) await belgeKoy('users', `cok-${String(i).padStart(2, '0')}`, { role: 'Manager', companyId: 'KIRACI-COK' });
    const uyari = sessiz();
    expect((await ac(temelTalep(), 'cok-00')).s).toBe(200);
    const alicilar = (await bildirimler()).map(b => b.data.userId);
    expect([alicilar.length, alicilar[0], alicilar[49]]).toEqual([50, 'cok-01', 'cok-50']);
    expect(uyarilar(uyari)).toHaveLength(1);
    uyari.mockRestore();
  });

  it('bir alıcının yazımı düşerse kalanlar yazılır; uç 200 döner, sipariş ve talep yerinde', async () => {
    const uyari = sessiz();
    G.__onayBildirimDusen = 'ic-admin';
    const r = await siparisIste(siparisGovdesi());
    expect([r.s, r.metin.includes('GİZLİ')]).toEqual([200, false]);
    expect((await bildirimler()).map(b => b.data.userId)).toEqual(['ic-mfa', 'ic-mudur']);
    expect([await siparisSayisi(), await talepSayisi()]).toEqual([1, 1]);
    expect(uyarilar(uyari)).toHaveLength(1);
    uyari.mockRestore();
  });

  it('alıcı sorgusu düşerse uç 200 döner ve bekleyenler yine kapanır', async () => {
    const a = await acilan();
    await temizle();
    const uyari = sessiz();
    G.__onayPatlat = 'alici-sorgu';
    const r = await karar(a.talepId, { karar: 'approved' });
    expect([r.s, r.j]).toEqual([200, { success: true, status: 'approved' }]);
    expect(await ozet()).toEqual(YETKILI.map(u => satir(u, 'bekliyor', a.talepId, true)));
    expect(uyarilar(uyari)).not.toEqual([]);
    uyari.mockRestore();
    expect((await siparis(a.id)).status).toBe('Beklemede');
  });

  it('bekleyeni kapatma düşerse uç 200 döner ve sahip bildirimi yine yazılır', async () => {
    const a = await acilan();
    await temizle();
    const uyari = sessiz();
    G.__onayPatlat = 'bildirim-kapatma';
    expect((await karar(a.talepId, { karar: 'approved' })).s).toBe(200);
    expect((await ozet()).sort()).toEqual([
      ...YETKILI.map(u => satir(u, 'bekliyor', a.talepId)), satir('ic-satinalma', 'karar', a.talepId),
    ].sort());
    expect(uyarilar(uyari)).not.toEqual([]);
    uyari.mockRestore();
  });

  it('yayın fırlatırsa uç yine 200 döner ve satırlar yazılır', async () => {
    const { dbEvents } = await import('./pgShim');
    const patlak = (o: { coll: string }): void => { if (o.coll === 'notifications') throw new Error('GİZLİ-HAM-İLETİ: yayın düştü'); };
    dbEvents.prependListener('change', patlak);
    const uyari = sessiz();
    const r = await ac(temelTalep());
    dbEvents.off('change', patlak);
    uyari.mockRestore();
    expect([r.s, (await bildirimler()).length]).toEqual([200, 3]);
  });
});
