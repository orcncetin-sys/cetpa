// @vitest-environment node
/**
 * geceFaturadanSiparis.zincir.test.ts — 03:20 gece Mikro işinin faturadan-sipariş adımı, GERÇEK `server.ts` + GERÇEK express
 * zinciri + GERÇEK SQL (şartname `.wf/SARTNAME-fatura-govde-ve-gece-mf.md` § 3 «Audit» yönetici kararı, § 4 G3a, § 6, G4).
 *
 * NEDEN GERÇEK ZİNCİR: denetim satırının kiracısı `server.ts`'teki `writeSyncLog` → `writeAuditLog` içinde belirlenir; rota
 * düzeneği (mikroRoutes.testDuzenegi) bu yazıcıları sahteyle değiştirdiği için «gece koşusu başına TEK denetim satırı ve
 * `companyId` = hedef kiracı, `'system'` DEĞİL» sözü yalnız burada ölçülebilir. Aynı koşuda: G3a (Cetpa'dan kesilmiş fatura
 * türetilmez), `acilis-tani`'nin yeni satırı kod değişikliği OLMADAN sayması (G4: 14 → 15) ve panel ucunun denetim davranışının
 * DEĞİŞMEDİĞİ (iki satır, çağıranın kiracısı) ölçülür. 08.12.2026 (şartname «e-belge gece» EG6 / EG4): aynı koşunun e-belge çekimi
 * adımı da burada ölçülür: iki günlük satırı, denetimin kiracısı, `eBelgeler` yazımı ve `settings/<kiracı>__gib` durum blokları.
 *
 * SAHTE OLANLAR (yalnız süreç dışına çıkan her şey): Firebase belirteç doğrulayıcısı (belirteç = "<uid>|<e-posta>|<1|0>"), `pg`
 * havuzu (süreç içi PGlite), pg-boss, node-cron (zamanlanan işler YAKALANIR, elle koşturulur — gerçek `zamanla` kaydı), vite,
 * `dotenv` (hiçbir ortam dosyası YÜKLENMEZ) ve dışarı giden `fetch`: Mikro LOKAL modda (belirteç adımı yok) sahte bir uca
 * konuşur — her SQL sorgusu boş döner; hiçbir istek makineden çıkmaz. Canlıya, Firebase'e, Mikro'ya istek YOK.
 */
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';

// ── Sahteler (yalnız süreç dışına çıkanlar) ────────────────────────────────────────────────────────────────────────────────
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
// Zamanlanan işler YAKALANIR (gerçek `zamanla` → `cron.schedule` kaydı); hiçbiri kendiliğinden koşmaz.
vi.mock('node-cron', () => {
  const g = globalThis as Record<string, unknown>;
  const isler: Array<{ ifade: string; is: () => unknown }> = [];
  g.__geceMfIsler = isler;
  return { default: { schedule: (ifade: string, is: () => unknown) => { isler.push({ ifade, is }); return { stop() {}, start() {} }; }, validate: () => true } };
});
vi.mock('vite', () => ({ createServer: async () => ({ middlewares: (_q: unknown, _s: unknown, n: () => void) => n() }) }));
vi.mock('pg', async () => {
  const { PGlite } = await import('@electric-sql/pglite');
  const db = new PGlite();
  const g = globalThis as Record<string, unknown>;
  g.__geceMfPg = db;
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

vi.setConfig({ testTimeout: 120_000 });

// ── Düzenek ────────────────────────────────────────────────────────────────────────────────────────────────────────────────
interface Pg { query: (sql: string, p?: unknown[]) => Promise<{ rows: Array<Record<string, unknown>> }> }
const G = globalThis as Record<string, unknown>;
const pg = (): Pg => G.__geceMfPg as Pg;
const isler = (): Array<{ ifade: string; is: () => unknown }> => G.__geceMfIsler as Array<{ ifade: string; is: () => unknown }>;

let sunucu: http.Server | undefined;
let kapiNo = 0;
let yuklemeDizini = '';
const gercekFetch = globalThis.fetch;
/** Sunucunun dışarı yapmaya çalıştığı her istek (hiçbiri gitmez). */
const disari: string[] = [];

const KIRACI = 'CETPA';
const OPS_JETONU = 'sinama-ops-jetonu-gece-mf-0123456789';
const MIKRO_TABAN = 'http://mikro.ornek.test:8094/Api/APIMethods';
const ETTN = 'ABCDEF12-3456-7890-ABCD-EF1234567890';
/** e-belge gece adımı (şartname «e-belge gece» EG6, 08.12.2026): sahte Mikro gelen kutusunda 2 e-fatura, e-irsaliye GİDEN 1, GELEN 0. */
const GELEN_UUID = ['AAAAAAAA-0000-4000-8000-000000000001', 'AAAAAAAA-0000-4000-8000-000000000002'];
const IRSALIYE_UUID = 'CCCCCCCC-0000-4000-8000-000000000001';
const eposta = (uid: string): string => `${uid.toLowerCase()}@example.test`;
const YONETICI = { Authorization: `Bearer ic-Admin|${eposta('ic-Admin')}|1` };

interface Yanit { s: number; j: Record<string, unknown>; metin: string }
let ipSayaci = 0;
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
        coz({ s: durum, j, metin });
      });
    });
    q.setTimeout(60_000, () => q.destroy(new Error(`zaman aşımı: ${yontem} ${yol}`)));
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
const satirlar = async (coll: string, alan: string, deger: string): Promise<Array<Record<string, unknown>>> =>
  (await pg().query(`SELECT data FROM docs WHERE coll = $1 AND data->>'${alan}' = $2`, [coll, deger])).rows.map(r => r.data as Record<string, unknown>);
const belgeVar = async (coll: string, id: string): Promise<boolean> =>
  (await pg().query('SELECT 1 FROM docs WHERE coll = $1 AND id = $2', [coll, id])).rows.length > 0;

/** `mikroFaturalar` satış başlığı (fatura-listesi importunun yazdığı ham cha_* biçimi). */
const satisFaturasi = (sira: number, ek: Record<string, unknown> = {}) => ({
  cha_Guid: `{00000000-0000-0000-0000-000000000${sira}}`, cha_evrakno_seri: '', cha_evrakno_sira: sira, cha_tarihi: '2026-10-17T00:00:00',
  cha_tip: 0, cha_evrak_tip: 63, cha_cinsi: 6, cha_kod: '120.01.0042', cha_meblag: 15000, yon: 'satis', companyId: KIRACI, source: 'mikro_import', ...ek,
});

beforeAll(async () => {
  yuklemeDizini = fs.mkdtempSync(path.join(os.tmpdir(), 'gece-mf-'));
  process.env.PORT = '0';
  process.env.NODE_ENV = 'test';
  process.env.DATABASE_URL = 'postgres://sinama/yok';      // yalnız «PG var» dalını açar; havuz PGlite
  process.env.SESSION_TOKEN_SECRET = 'sinama-sirri';
  process.env.UPLOAD_DIR = yuklemeDizini;
  for (const ad of Object.keys(process.env)) {
    if (/^(STRIPE|RESEND|LUCA|SHOPIFY|SMTP|GEMINI|ANTHROPIC|MIKRO|IYZICO|TRENDYOL|HEPSIBURADA|DHL|UPS|FEDEX|YURTICI|MNG|ARAS|WHATSAPP|FIREBASE|GOOGLE_APPLICATION|OPS_|SERVER_TENANT_|SUPER_ADMIN)/.test(ad)) delete process.env[ad];
  }
  // Gece işi KAYDEDİLSİN (modül yüklenirken okunur) ve hedef kiracı ortamdan gelsin. Mikro LOKAL mod: belirteç adımı yok.
  process.env.MIKRO_CRON_SYNC = 'true';
  process.env.MIKRO_CRON_COMPANY_ID = KIRACI;
  process.env.MIKRO_API_URL = MIKRO_TABAN;
  process.env.MIKRO_LOCAL = '1';
  process.env.OPS_SUMMARY_TOKEN = OPS_JETONU;
  globalThis.fetch = (async (girdi: unknown, init?: RequestInit) => {
    const url = String(typeof girdi === 'string' ? girdi : (girdi as { url?: string }).url ?? girdi);
    disari.push(`${init?.method ?? 'GET'} ${url.replace(/\?.*$/, '')}`);
    if (url === `${MIKRO_TABAN}/SqlVeriOkuV2`) {
      return new Response(JSON.stringify({ result: [{ IsError: false, Data: [{ SQLResult1: [] }] }] }), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    // e-belge çekimi (gece adımı): liste yöntemlerinin zarfı `Data = { <Liste>: [...] }`.
    // SAHTE MİKRO GERÇEĞİ GİBİ KATI (EG12, 08.12.2026): parametreler (IlkTarih, SonTarih, EIrsaliyeTipi …) `Mikro` nesnesinin İÇİNDE
    // değilse canlıdaki yanıtın AYNISINI döner. 30.07.2026'dan beri kod onları zarfın DIŞINDA gönderiyordu; canlı Mikro her çağrıya
    // bu hatayı veriyordu ve e-Belge Merkezi «Gelen» hiç çalışmadı. Zarf dışı gövde bu testte de artık belge yazdırmaz.
    if (url === `${MIKRO_TABAN}/GelenFaturalarV2` || url === `${MIKRO_TABAN}/EIrsaliyeListesiV2`) {
      const mikro = ((JSON.parse(String(init?.body)) as { Mikro?: Record<string, unknown> }).Mikro ?? {});
      if (typeof mikro.IlkTarih !== 'string' || typeof mikro.SonTarih !== 'string') {
        return new Response(JSON.stringify({ result: [{ StatusCode: 400, IsError: true, ErrorMessage: 'İstenilen aralıktaki kayıtlar getirilirken hata oluştu. Lütfen tekrar deneyin.', Data: null }] }),
          { status: 200, headers: { 'content-type': 'application/json' } });
      }
      if (url === `${MIKRO_TABAN}/GelenFaturalarV2`) {
        const satirlar = GELEN_UUID.map((uuid, i) => ({ FaturaNo: `TDR202600000000${i + 1}`, UUID: uuid, GonderenUnvan: 'Şirin Yapı Malzemeleri', VKN: '1234567890',
          OdenecekTutar: 1200 + i, FaturaTarihi: '2026-12-01T00:00:00' }));
        return new Response(JSON.stringify({ result: [{ IsError: false, Data: { GelenFaturalar: satirlar } }] }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      const satirlar = mikro.EIrsaliyeTipi === 0 ? [{ BelgeNo: 'IRS2026000000001', UUID: IRSALIYE_UUID, AliciUnvan: 'Çelik İnşaat', IrsaliyeTarihi: '2026-12-02T00:00:00' }] : [];
      return new Response(JSON.stringify({ result: [{ IsError: false, Data: { EIrsaliyeListesi: satirlar } }] }), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    return new Response(JSON.stringify({ result: [{ IsError: false, Data: [] }] }), { status: 200, headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;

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

  await belgeKoy('users', 'ic-Admin', { email: eposta('ic-Admin'), role: 'Admin', companyId: KIRACI });
  // «Mikro bağlantı B» B1-a (05.11.2026): canlıdaki gibi sahte ₺0 taşıyan Mikro banka / kasa belgesi + elle girilmiş değer. Gece
  // adımının 0 → null geçişi server.ts'in GERÇEK PG havuzuyla koşar (rota düzeneğinde havuz yok → «PG havuzu yok» dalı).
  await belgeKoy('bankAccounts', 'mb-sifir', { companyId: KIRACI, source: 'mikro', bankName: 'ZİRAAT', balance: 0 });
  await belgeKoy('bankAccounts', 'mb-elle', { companyId: KIRACI, source: 'mikro', bankName: 'İŞ', balance: 125000, mikroKod: '102.02' });
  await belgeKoy('kasalar', 'mk-sifir', { companyId: KIRACI, source: 'mikro', kasaAdi: 'MERKEZ', bakiye: 0 });
  // 501: Cetpa'dan kesilmiş fatura (Cetpa siparişi ETTN'i süslü parantezli + BÜYÜK harf, faturada küçük harf) → türetilmez (G3a).
  // 502: Mikro masaüstünden kesilmiş fatura → MF siparişi türetilir.
  await belgeKoy('mikroFaturalar', 'f501', satisFaturasi(501, { cha_uuid: ETTN.toLowerCase() }));
  await belgeKoy('mikroFaturalar', 'f502', satisFaturasi(502, { cha_uuid: '11111111-2222-3333-4444-555555555555' }));
  await belgeKoy('orders', 'cetpa-sip-1', { companyId: KIRACI, orderNumber: 'SIP-0001', customerName: 'Şirin Yapı Malzemeleri', status: 'Delivered',
    hasInvoice: true, ettn: `{${ETTN}}`, mikroFaturaNo: 'CTP2026000000001', totalPrice: 15000 });
  // İnceleme 1, İ-1 (§ 8 H1 / § 9.A, 2026-10-19): kaydet sonucu BELİRSİZ kalan Cetpa siparişi (ETTN yok) + aynı carinin talep
  // gününden sonraki Mikro faturası (503) → gece MF siparişi TÜRETİLMEZ, «⚠ 1 fatura bekletildi» (çift MF yok).
  await belgeKoy('orders', 'cetpa-sip-2', { companyId: KIRACI, orderNumber: 'SIP-0002', customerName: 'Örnek İnşaat', status: 'Processing',
    mikroFaturaGonderimi: { durum: 'belirsiz', istekNo: 'gece-belirsiz', zaman: '2026-10-16T08:00:00.000Z', kim: 'satis@example.test',
      cariKod: '120.01.0077', faturaTarihi: '16.10.2026' } });
  await belgeKoy('mikroFaturalar', 'f503', satisFaturasi(503, { cha_kod: '120.01.0077', cha_uuid: '22222222-3333-4444-5555-666666666666' }));
}, 240_000);

afterAll(async () => {
  globalThis.fetch = gercekFetch;
  const s = sunucu;
  if (s) { s.closeAllConnections(); await new Promise<void>(r => s.close(() => r())); }
  if (yuklemeDizini) fs.rmSync(yuklemeDizini, { recursive: true, force: true });
}, 30_000);

// ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
describe('03:20 gece işi (gerçek kayıt, elle koşturuldu) — faturadan-sipariş adımı', () => {
  it('iş GERÇEK `zamanla` kaydından yakalanır; koşu sonunda MF siparişi türer, Cetpa\'ya ETTN ile bağlı fatura türetilmez (G3a), belirsiz Cetpa siparişinin carisinin faturası BEKLER (İ-1)', async () => {
    const gece = isler().filter(i => i.ifade === '20 3 * * *');
    expect(gece).toHaveLength(1);
    await gece[0].is();
    expect(await belgeVar('orders', `mikrofat__${KIRACI}__-502`)).toBe(true);
    expect(await belgeVar('orders', `mikrofat__${KIRACI}__-501`)).toBe(false);
    expect(await belgeVar('orders', `mikrofat__${KIRACI}__-503`)).toBe(false);
    // Mikro'ya giden her istek SAHTE uca (LOKAL mod: belirteç sunucusuna istek yok). `fetch` sahte — hiçbir istek makineden çıkmaz.
    const mikroIstekleri = disari.filter(u => /mikro/i.test(u));
    expect(mikroIstekleri.length).toBeGreaterThan(0);
    expect(mikroIstekleri.every(u => u.slice(u.indexOf(' ') + 1).startsWith(MIKRO_TABAN + '/')), mikroIstekleri.join('\n')).toBe(true);
  });

  it('syncLog: TAM BİR sistem satırı (userId system, başarılı), notta G3a sayacı', async () => {
    const s = await satirlar('syncLog', 'operation', 'faturadan-siparis');
    expect(s).toHaveLength(1);
    expect(s[0]).toMatchObject({ entityType: 'orders', success: true, error: null, userId: 'system', userEmail: '' });
    expect(String(s[0].entityId)).toContain('1 sipariş türetildi');
    expect(String(s[0].entityId)).toContain('1 fatura Cetpa siparişine bağlı (ETTN) — türetilmedi');
    // Bekletme gece satırını BAŞARISIZ yapmaz (iş doğru koştu); sayı nota girer (§ 9.A A6).
    expect(String(s[0].entityId)).toContain("⚠ 1 fatura bekletildi: aynı müşterinin Mikro'ya gönderilmiş ama hangi faturaya karşılık geldiği bilinmeyen Cetpa siparişi var (SIP-0002)");
  });

  it("denetim: gece koşusu başına TEK satır ve `companyId` = HEDEF KİRACI ('system' DEĞİL); ucun «Faturadan Sipariş» satırı yazılmaz", async () => {
    const d = await satirlar('auditLog', 'action', 'faturadan-siparis');
    expect(d).toHaveLength(1);
    expect(d[0]).toMatchObject({ companyId: KIRACI, userId: 'system', source: 'server' });
    expect(await satirlar('auditLog', 'action', 'Faturadan Sipariş')).toEqual([]);
    // GİB taraması da (YY-1.2 K4: gece çağrısı `denetimKiracisi` verir) hedef kiracının denetim kaydına düşer, 'system'e DEĞİL.
    const gib = await satirlar('auditLog', 'action', 'EBelgeDurumSorgulamaV2');
    expect(gib.length).toBeGreaterThan(0);
    expect(gib.every(r => r.companyId === KIRACI)).toBe(true);
  });

  // «Mikro bağlantı A» (2026-11-05): gece işine iki adım eklendi: cari bakiye (Mikro boş döner → «satır yok», başarılı) ve SON adım
  // stok miktarı (sürüm 16 + Mikro kartı yok → «V17 yoklaması geçmedi», başarısız). 15 → 17. «Mikro bağlantı B» BH17 (2026-11-05):
  // banka / kasa bakiyesi adımı (0 → null geçişi; bu düzenekte 1 banka + 1 kasa sahte ₺0 taşıyor, başarılı). 17 → 18. «e-belge gece»
  // EG6 (08.12.2026): e-belge çekimi İKİ satır (gelen e-fatura + e-irsaliye; ikisi de başarılı). 18 → 20.
  it('G4 — `acilis-tani` kod değişikliği OLMADAN sayar: satır `faturadan-siparis` / sistem; gün özetinde sistem satırı 20 (14 → 15 → 17 → 18 → 20)', async () => {
    const sistemSatiri = (await pg().query("SELECT count(*)::int AS n FROM docs WHERE coll = 'syncLog' AND data->>'userId' = 'system'")).rows[0].n;
    expect(sistemSatiri).toBe(20);
    const r = await istek('GET', '/api/ops/acilis-tani', { 'X-Ops-Token': OPS_JETONU });
    expect(r.s, r.metin).toBe(200);
    const senkron = r.j.senkron as { satirlar: Array<Record<string, unknown>>; gunler: Array<{ basarili: number; hatali: number }> };
    // `⚠` (bekletme notu) açılış tanısında satırı UYARILI gösterir; satır yine başarılı (§ 9.A A6).
    expect(senkron.satirlar.filter(x => x.islem === 'faturadan-siparis')).toEqual([expect.objectContaining({ islem: 'faturadan-siparis', hedef: 'orders', sistem: true, basarili: true, uyari: true })]);
    expect(senkron.gunler.reduce((t, g) => t + g.basarili + g.hatali, 0)).toBe(20);
  });

  // «e-belge gece» EG6 / EG4 / EH2 (08.12.2026): e-belge çekimi gerçek zincirde. Sahte Mikro: gelen kutusu 2 belge, e-irsaliye giden 1,
  // gelen 0. Günlük satırı çekim başına DEĞİL yöntem başına TEK (e-irsaliyenin iki yönü tek satır); denetim HEDEF KİRACIDA.
  it("e-belge gece adımı: iki syncLog satırı (GelenFaturalarV2, EIrsaliyeListesiV2 → eBelgeler) TEK ve sistem; denetim TEK ve `companyId` = HEDEF KİRACI ('system' DEĞİL)", async () => {
    const gelen = await satirlar('syncLog', 'operation', 'GelenFaturalarV2');
    expect(gelen.map(x => [x.entityType, x.entityId, x.success, x.error, x.userId, x.userEmail])).toEqual([['eBelgeler', '2 kayıt', true, null, 'system', '']]);
    const irsaliye = await satirlar('syncLog', 'operation', 'EIrsaliyeListesiV2');
    expect(irsaliye.map(x => [x.entityType, x.entityId, x.success, x.error, x.userId, x.userEmail])).toEqual([['eBelgeler', '1 kayıt (giden 1, gelen 0)', true, null, 'system', '']]);
    expect((await satirlar('auditLog', 'action', 'GelenFaturalarV2')).map(x => [x.companyId, x.userId, x.source])).toEqual([[KIRACI, 'system', 'server']]);
    expect((await satirlar('auditLog', 'action', 'EIrsaliyeListesiV2')).map(x => [x.companyId, x.userId, x.source])).toEqual([[KIRACI, 'system', 'server']]);
    // Ucun denetim satırları («Gelen e-Fatura Listesi», «e-İrsaliye Listesi») gecede YAZILMAZ: ortak işlev denetim yazmaz (EG1).
    expect([await satirlar('auditLog', 'action', 'Gelen e-Fatura Listesi'), await satirlar('auditLog', 'action', 'e-İrsaliye Listesi')]).toEqual([[], []]);
    // Sıra (EH1): faturadan sipariş → gelen e-fatura → e-irsaliye → stok miktarı. Damga ms çözünürlüklü (pgShim): aynı ms'ye düşen
    // iki satır ayırt edilemez, bu yüzden iddia «geriye gitmez»dir; kesin sıra rota düzeneğinde (mikroRoutes.ebelgeGece.test.ts).
    const ms = async (islem: string): Promise<number> => {
      const t = (await satirlar('syncLog', 'operation', islem))[0]?.timestamp as { _seconds?: unknown; _nanoseconds?: unknown } | undefined;
      return Number(t?._seconds) * 1000 + Number(t?._nanoseconds) / 1e6;
    };
    const sira = [await ms('faturadan-siparis'), await ms('GelenFaturalarV2'), await ms('EIrsaliyeListesiV2'), await ms('GenelAmacliMaliyetListesiV2')];
    expect(sira.every(z => Number.isFinite(z)), sira.join(' · ')).toBe(true);
    expect([...sira].sort((x, y) => x - y)).toEqual(sira);
  });

  it('e-belge gece adımı: belgeler HEDEF KİRACIYA yazılır (kimlik = UUID); `settings/<KİRACI>__gib` belgesinde gelen / eIrsaliyeGiden / eIrsaliyeGelen blokları DÜZ ve ayrı', async () => {
    const belge = async (coll: string, id: string): Promise<Record<string, unknown> | undefined> =>
      (await pg().query('SELECT data FROM docs WHERE coll = $1 AND id = $2', [coll, id])).rows[0]?.data as Record<string, unknown> | undefined;
    const yazilan = (await pg().query("SELECT id, data FROM docs WHERE coll = 'eBelgeler' ORDER BY id")).rows;
    expect(yazilan.map(r => [r.id, (r.data as Record<string, unknown>).companyId, (r.data as Record<string, unknown>).tur, (r.data as Record<string, unknown>).yon,
      (r.data as Record<string, unknown>).belgeNo])).toEqual([
      [GELEN_UUID[0], KIRACI, 'e-fatura', 'gelen', 'TDR2026000000001'],
      [GELEN_UUID[1], KIRACI, 'e-fatura', 'gelen', 'TDR2026000000002'],
      [IRSALIYE_UUID, KIRACI, 'e-irsaliye', 'giden', 'IRS2026000000001'],
    ]);
    expect((await belge('eBelgeler', GELEN_UUID[0]))?.tutar).toBe(1200);
    const durum = await belge('settings', `${KIRACI}__gib`);
    expect(durum, 'durum belgesi yazıldı').toBeDefined();
    const ISO = expect.stringMatching(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
    expect(durum?.gelen).toEqual({ basarili: true, zaman: ISO, not: '2 kayıt' });
    expect(durum?.eIrsaliyeGiden).toEqual({ basarili: true, zaman: ISO, not: '1 kayıt' });
    expect(durum?.eIrsaliyeGelen).toEqual({ basarili: true, zaman: ISO, not: '0 kayıt' });
    // İç içe `eIrsaliye` nesnesi YOK (pgShim sığ birleştirir: tek yön yazımı öteki yönü silerdi); elle tıklanan eski alanlar yazılmaz.
    expect(Object.keys(durum ?? {}).filter(k => !['durumSorgu', 'gelen', 'eIrsaliyeGiden', 'eIrsaliyeGelen'].includes(k))).toEqual([]);
    // Kiracısız (`__gib`) ya da global (`gib`) belge YAZILMAZ: akış olayı bütün kiracılara giderdi.
    expect((await pg().query("SELECT id FROM docs WHERE coll = 'settings' AND id LIKE '%gib'")).rows.map(r => r.id)).toEqual([`${KIRACI}__gib`]);
  });

  // «Mikro bağlantı A» A1.5 / A3 / AH12 (2026-11-05): yeni iki gece adımının denetim satırı da gerçek zincirde TEK ve HEDEF KİRACIDA.
  it("yeni gece adımları (cari bakiye, stok miktarı): syncLog satırı TEK; denetim satırı TEK ve `companyId` = HEDEF KİRACI ('system' DEĞİL)", async () => {
    const stok = await satirlar('syncLog', 'operation', 'GenelAmacliMaliyetListesiV2');
    expect(stok.map(x => [x.entityType, x.success, x.error, x.userId])).toEqual([['inventory', false, 'V17 yoklaması geçmedi; stok miktarı çekilmedi', 'system']]);
    const stokDenetim = await satirlar('auditLog', 'action', 'GenelAmacliMaliyetListesiV2');
    expect(stokDenetim.map(x => [x.companyId, x.userId])).toEqual([[KIRACI, 'system']]);
    const bakiye = (await satirlar('syncLog', 'operation', 'SQL:CARI_HESAP_HAREKETLERI')).filter(x => x.entityType === 'cariBalances');
    expect(bakiye.map(x => [x.entityId, x.success, x.userId])).toEqual([['satır yok; bakiye yazılmadı', true, 'system']]);
    const bakiyeDenetim = (await satirlar('auditLog', 'action', 'SQL:CARI_HESAP_HAREKETLERI')).filter(x => String(x.details).startsWith('cariBalances/'));
    expect(bakiyeDenetim.map(x => x.companyId)).toEqual([KIRACI]);
    expect(await satirlar('auditLog', 'action', 'Mikro Bakiye Çekme')).toEqual([]);
    // «Mikro bağlantı B» BH17 / § 3.5: banka / kasa adımı da TEK satır (server.ts'in GERÇEK havuzu; geçiş koştu), denetimi HEDEF
    // KİRACIDA. Sahte ₺0 → null; elle girilmiş 125000 KALIR ve özette sayılır (BH2).
    const bk = await satirlar('syncLog', 'operation', 'banka-kasa-bakiye');
    expect(bk.map(x => [x.entityType, x.success, x.userId])).toEqual([['bankAccounts', true, 'system']]);
    expect(String(bk[0].entityId)).toContain('0 → null geçişi: 1 banka (mb-sifir) · 1 kasa (mk-sifir) · elle girilmiş değer korundu: 1 (banka mb-elle [102.02]: 125000)');
    const deger = async (coll: string, id: string, alan: string): Promise<unknown> =>
      ((await pg().query('SELECT data FROM docs WHERE coll = $1 AND id = $2', [coll, id])).rows[0]?.data as Record<string, unknown> | undefined)?.[alan];
    expect([await deger('bankAccounts', 'mb-sifir', 'balance'), await deger('bankAccounts', 'mb-elle', 'balance'), await deger('kasalar', 'mk-sifir', 'bakiye')])
      .toEqual([null, 125000, null]);
    expect((await satirlar('auditLog', 'action', 'banka-kasa-bakiye')).map(x => x.companyId)).toEqual([KIRACI]);
    expect(await satirlar('auditLog', 'action', 'Mikro Stok Miktarları')).toEqual([]);
  });

  // «e-belge gece» EG1 / EG2 / EG3 / EG5 gerçek zincirde: elle uç gecenin koştuğu AYNI işlevi koşar (aynı kimliklere yazar → belge
  // sayısı artmaz), özet ucu server.ts'in GERÇEK kapılarının arkasındadır («yazıldı ama bağlanmadı» çiti) ve kalkan uç 404'tür.
  it('e-belge uçları gerçek zincirde: elle «gelen» çekimi belge sayısını ARTIRMAZ ve denetimi çağıranın kiracısına yazar; `GET ebelge/ozet` Muhasebe\'ye açık, Satış\'a ve kimliksize kapalı; `POST ebelge/giden` 404', async () => {
    const belgeSayisi = async (): Promise<number> => Number((await pg().query("SELECT count(*)::int AS n FROM docs WHERE coll = 'eBelgeler'")).rows[0].n);
    const sistemSatiri = async (): Promise<number> => Number((await pg().query("SELECT count(*)::int AS n FROM docs WHERE coll = 'syncLog' AND data->>'userId' = 'system'")).rows[0].n);
    expect(await belgeSayisi()).toBe(3);
    const sistemOnce = await sistemSatiri();
    const r = await istek('POST', '/api/mikro/ebelge/gelen', YONETICI, {});
    expect(r.s, r.metin).toBe(200);
    expect(r.j).toMatchObject({ success: true, total: 2 });
    expect(Object.keys(r.j).sort()).toEqual(['duration', 'ilkTarih', 'sonTarih', 'success', 'total']);
    expect(await belgeSayisi()).toBe(3);
    // Uç günlük (syncLog) satırı YAZMAZ; denetimi eski metinle, çağıranın adına ve kiracısına yazar.
    expect(await sistemSatiri()).toBe(sistemOnce);
    const denetim = await satirlar('auditLog', 'action', 'Gelen e-Fatura Listesi');
    expect(denetim.map(x => [x.companyId, x.userId])).toEqual([[KIRACI, 'ic-Admin']]);
    expect(String(denetim[0].details)).toMatch(/^2 belge \(\d{4}-01-01 → \d{4}-\d{2}-\d{2}\)$/);

    // Özet ucu: `settings` yalnız Yönetici / Müdür'e açıkken Muhasebe durum bloklarını BU uçtan okur; Satış ve kimliksiz ulaşamaz.
    await belgeKoy('users', 'ic-Accounting', { email: eposta('ic-Accounting'), role: 'Accounting', companyId: KIRACI });
    await belgeKoy('users', 'ic-Sales', { email: eposta('ic-Sales'), role: 'Sales', companyId: KIRACI });
    await belgeKoy('users', 'ic-Yabanci', { email: eposta('ic-Yabanci'), role: 'Admin', companyId: 'BASKA-KIRACI' });
    const kimlik = (uid: string): Record<string, string> => ({ Authorization: `Bearer ${uid}|${eposta(uid)}|1` });
    const ISO = expect.stringMatching(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
    const ozet = await istek('GET', '/api/mikro/ebelge/ozet', kimlik('ic-Accounting'));
    expect(ozet.s, ozet.metin).toBe(200);
    expect(Object.keys(ozet.j).sort()).toEqual(['durumSorgu', 'eIrsaliyeGelen', 'eIrsaliyeGiden', 'gelen', 'success']);
    expect(ozet.j).toMatchObject({
      success: true, gelen: { basarili: true, zaman: ISO, not: '2 kayıt' },
      eIrsaliyeGiden: { basarili: true, zaman: ISO, not: '1 kayıt' }, eIrsaliyeGelen: { basarili: true, zaman: ISO, not: '0 kayıt' },
    });
    expect((await istek('GET', '/api/mikro/ebelge/ozet', kimlik('ic-Sales'))).s).toBe(403);
    expect((await istek('GET', '/api/mikro/ebelge/ozet')).s).toBe(401);
    // Başka kiracının yöneticisi bu kiracının bloklarını GÖRMEZ (kendi belgesi yok → dördü de null).
    const yabanci = await istek('GET', '/api/mikro/ebelge/ozet', kimlik('ic-Yabanci'));
    expect(yabanci.s, yabanci.metin).toBe(200);
    expect(yabanci.j).toEqual({ success: true, durumSorgu: null, gelen: null, eIrsaliyeGiden: null, eIrsaliyeGelen: null });
    // EG3: kalkan uç gerçek sunucuda da yok (kimlikli istek kapıya değil 404'e düşer; çekme uçları yerinde).
    expect((await istek('POST', '/api/mikro/ebelge/giden', YONETICI, {})).s).toBe(404);
    expect(await belgeSayisi()).toBe(3);
    // Bu testin eklediği kullanıcılar sonraki testlerin kiracı kümesini değiştirmesin (ikinci kiracı = «hedef kiracı belirsiz»).
    await pg().query("DELETE FROM docs WHERE coll = 'users' AND id = ANY($1)", [['ic-Accounting', 'ic-Sales', 'ic-Yabanci']]);
  });

  // EK3 (inceleme 1, bulgu 3): `settings/gib` YALNIZ sunucunun yazdığı ayardır. Arayüzdeki elle «GİB bağlı» anahtarı kalkmıştı ama
  // Yönetici / Müdür elle hazırlanmış `/api/db` isteğiyle `durumSorgu: { basarili: true }` yazıp kartı ve rozeti «bağlı» gösterebiliyordu.
  it('EK3 — `settings/gib` istemciye YAZILAMAZ: Yönetici ve Müdür için PUT / PATCH / DELETE → 403; durum belgesi ve `ebelge/ozet` DEĞİŞMEZ; okuma ve öteki ayarın yazımı değişmez', async () => {
    const belge = async (id: string): Promise<Record<string, unknown> | undefined> =>
      (await pg().query("SELECT data FROM docs WHERE coll = 'settings' AND id = $1", [id])).rows[0]?.data as Record<string, unknown> | undefined;
    const ayarKimlikleri = async (): Promise<unknown[]> => (await pg().query("SELECT id FROM docs WHERE coll = 'settings' AND id LIKE '%gib' ORDER BY id")).rows.map(r => r.id);
    await belgeKoy('users', 'ic-Manager', { email: eposta('ic-Manager'), role: 'Manager', companyId: KIRACI });
    const MUDUR = { Authorization: `Bearer ic-Manager|${eposta('ic-Manager')}|1` };
    const once = await belge(`${KIRACI}__gib`);
    expect(once?.gelen, 'gece adımı durum belgesini yazmıştı').toMatchObject({ basarili: true });
    const ozetOnce = await istek('GET', '/api/mikro/ebelge/ozet', YONETICI);
    expect(ozetOnce.s, ozetOnce.metin).toBe(200);

    // Sahte «GİB bağlı»: ileri tarihli başarılı tarama bloğu + bir çekim bloğunun üstüne yazma denemesi.
    const SAHTE = { durumSorgu: { basarili: true, zaman: '2099-01-01T00:00:00.000Z', not: '' }, gelen: { basarili: true, zaman: '2099-01-01T00:00:00.000Z', not: 'sahte' } };
    const RED = { error: 'Bu ayar yalnız sunucu tarafından yazılır.' };
    for (const [ad, kim] of [['Yönetici', YONETICI], ['Müdür', MUDUR]] as const) {
      for (const [yontem, yol, govde] of [
        ['PUT', '/api/db/settings/gib?merge=1', SAHTE], ['PUT', '/api/db/settings/gib', SAHTE],
        ['PATCH', '/api/db/settings/gib', SAHTE], ['DELETE', '/api/db/settings/gib', undefined],
      ] as const) {
        const r = await istek(yontem, yol, kim, govde);
        expect([r.s, r.j], `${ad} ${yontem} ${yol}`).toEqual([403, RED]);
      }
    }
    // Hiçbir şey değişmedi: kiracının belgesi aynı, kiracısız / global `gib` belgesi DOĞMADI, özet ucu aynı blokları döner.
    expect(await belge(`${KIRACI}__gib`)).toEqual(once);
    expect(await ayarKimlikleri()).toEqual([`${KIRACI}__gib`]);
    expect((await istek('GET', '/api/mikro/ebelge/ozet', YONETICI)).j).toEqual(ozetOnce.j);

    // Okuma DEĞİŞMEZ (Yönetici belgeyi `/api/db` ile de okur); engel yalnız `gib` anahtarınadır: öteki firma ayarı yazılır.
    const oku = await istek('GET', '/api/db/settings/gib', YONETICI);
    expect(oku.s, oku.metin).toBe(200);
    expect((oku.j.data as Record<string, unknown>).gelen).toEqual(once?.gelen);
    const oteki = await istek('PUT', '/api/db/settings/workingCapital?merge=1', MUDUR, { sinamaAlani: 1 });
    expect(oteki.s, oteki.metin).toBe(200);
    expect(await belge(`${KIRACI}__workingCapital`)).toMatchObject({ sinamaAlani: 1 });

    await pg().query("DELETE FROM docs WHERE (coll = 'users' AND id = 'ic-Manager') OR (coll = 'settings' AND id = $1)", [`${KIRACI}__workingCapital`]);
  });

  it('panel ucu DEĞİŞMEDİ: aynı işlevi koşar, denetim İKİ satır (uç + writeSyncLog içi) ve çağıranın kiracısıyla; ikinci koşu kopya üretmez', async () => {
    // Yeni satırlar KİMLİKLE ayrılır: sırasız sorgunun sonundan dilim almak, PostgreSQL yeni satırı boşalan sayfa yerine yazınca
    // eski bir satırı «yeni» sayardı (birleşik ağaçta 08.12.2026'da tam bu oldu: «Gelen e-Fatura Listesi» dilime girdi).
    const yoneticiDenetimi = async (): Promise<Array<{ id: string; data: Record<string, unknown> }>> =>
      (await pg().query("SELECT id, data FROM docs WHERE coll = 'auditLog' AND data->>'userId' = 'ic-Admin'")).rows
        .map(s => ({ id: String(s.id), data: s.data as Record<string, unknown> }));
    const once = new Set((await yoneticiDenetimi()).map(s => s.id));
    const r = await istek('POST', '/api/mikro/import/faturadan-siparis', YONETICI, {});
    expect(r.s, r.metin).toBe(200);
    expect(r.j).toMatchObject({ success: true, created: 0, total: 3 });                 // 502 zaten var (idempotent), 501 Cetpa'ya bağlı, 503 bekler
    expect(String(r.j.note)).toContain('1 fatura Cetpa siparişine bağlı');
    const yeni = (await yoneticiDenetimi()).filter(s => !once.has(s.id)).map(s => s.data);
    expect(yeni.map(x => [x.action, x.companyId]).sort()).toEqual([['Faturadan Sipariş', KIRACI], ['faturadan-siparis', KIRACI]]);
    expect(await belgeVar('orders', `mikrofat__${KIRACI}__-501`)).toBe(false);
  });
});

// «Mikro bağlantı B» B3-a (05.11.2026): `GET /api/ops/cari-kod-tani` GERÇEK server.ts'te kayıtlı («yazıldı ama bağlanmadı» çiti) ve
// GERÇEK zincirde ops jetonu kapısının arkasında. Salt okuma: `docs`'a satır eklenmez. Mikro sahte uç boş döner → canlı küme dalı
// kapalı, kuru koşu atlanır (ölçünün geri kalanı yine döner).
describe('B3-a · cari-kod-tani gerçek zincirde', () => {
  it('jetonsuz 401; jetonla 200 ve ölçü şekli; kuru koşu atlandı; docs satır sayısı değişmez', async () => {
    const say = async (): Promise<number> => Number((await pg().query('SELECT count(*)::int AS n FROM docs')).rows[0].n);
    const once = await say();
    expect((await istek('GET', '/api/ops/cari-kod-tani')).s).toBe(401);
    const r = await istek('GET', '/api/ops/cari-kod-tani', { 'X-Ops-Token': OPS_JETONU });
    expect(r.s, r.metin).toBe(200);
    expect(r.j).toMatchObject({ success: true, kiraci: KIRACI, mikrodaOlmayanLeadKodu: null, ayniVknCokKodluGrup: 0 });
    expect(Object.keys(r.j)).toEqual(expect.arrayContaining(['mikroKod', 'leadKod', 'kendiLeadiOlmayanKodlar', 'bagliCetpaVerisi', 'gruplar', 'kuruKosu', 'kaynak']));
    expect(r.j.kuruKosu).toEqual({ atlandi: expect.stringContaining('kuru koşu yapılmadı') });
    expect(await say()).toBe(once);
  });
});
