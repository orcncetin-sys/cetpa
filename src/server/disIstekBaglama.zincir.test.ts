// @vitest-environment node
/**
 * disIstekBaglama.zincir.test.ts — dış istek göndericisinin GERÇEK `server.ts` + GERÇEK express zincirine bağlanışı: webhook sınama
 * ucu, giden webhook işçisi ve SAP (ayardan / ortamdan gelen kimlik).
 *
 * SAHTE OLANLAR (yalnız süreç dışına çıkan her şey): Firebase belirteç doğrulayıcısı (belirteç = "<uid>|<e-posta>"), `pg` havuzu
 * (süreç içi PGlite), pg-boss (işçiler YAKALANIR), node-cron, vite, `dotenv` (hiçbir ortam dosyası yüklenmez), dışarı giden
 * `fetch`, `dns.lookup` ve `*.example` hedefli `https.request`. Ağa çıkılmaz.
 */
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from 'vitest';
import http, { type ClientRequest, type IncomingMessage } from 'node:http';
import https from 'node:https';
import dns from 'node:dns';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { createHmac } from 'node:crypto';
import type { AddressInfo } from 'node:net';

vi.mock('dotenv', () => ({ default: { config: () => ({ parsed: {} }) }, config: () => ({ parsed: {} }) }));
vi.mock('firebase-admin/auth', () => ({
  getAuth: () => ({
    verifyIdToken: async (t: string) => {
      const [uid, email] = String(t).split('|');
      if (!uid || !email) throw new Error('geçersiz belirteç');
      return { uid, email, email_verified: true };
    },
  }),
}));
vi.mock('pg-boss', () => {
  const isciler = new Map<string, (isler: Array<{ data: unknown }>) => Promise<void>>();
  (globalThis as Record<string, unknown>).__disIstekIscileri = isciler;
  return {
    PgBoss: class {
      on() {} async start() {} async createQueue() {} async send() { return null; } async stop() {}
      async work(ad: string, a: unknown, b?: unknown) { isciler.set(ad, (typeof a === 'function' ? a : b) as (isler: Array<{ data: unknown }>) => Promise<void>); }
    },
  };
});
vi.mock('node-cron', () => ({ default: { schedule: () => ({ stop() {}, start() {} }), validate: () => true } }));
vi.mock('vite', () => ({ createServer: async () => ({ middlewares: (_q: unknown, _s: unknown, n: () => void) => n() }) }));
vi.mock('pg', async () => {
  const { PGlite } = await import('@electric-sql/pglite');
  const db = new PGlite();
  (globalThis as Record<string, unknown>).__disIstekPg = db;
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

interface Pg { query: (sql: string, p?: unknown[]) => Promise<{ rows: Array<Record<string, unknown>> }> }
const G = globalThis as Record<string, unknown>;
const pg = (): Pg => G.__disIstekPg as Pg;
const isciler = () => G.__disIstekIscileri as Map<string, (isler: Array<{ data: unknown }>) => Promise<void>>;

const ILETI_ADRES = 'Adres iç ağa çözülüyor ya da geçersiz.';
const ILETI_BAGLANTI = 'Hedefe bağlanılamadı.';
const LOGIN_REDDI = 'SAP B1 Login failed — check SAP_USERNAME, SAP_PASSWORD, SAP_COMPANY_DB';

// ── Sahte ağ ────────────────────────────────────────────────────────────────────────────────────────────────────────────────
/** `*.example`: `yok.` ile başlayan ad → çözücü hatası, öteki her ad → iç adres (gerçek soket hiç açılmaz). Başka ad (dinleme adresi) gerçek çözücüye gider. */
const gercekLookup = dns.lookup;
const cozulen: string[] = [];
function sahteLookup(ad: string, _secenek: unknown, cb: (h: Error | null, a: Array<{ address: string; family: number }>) => void): void {
  if (!ad.endsWith('.example')) { (gercekLookup as unknown as (...a: unknown[]) => void)(ad, _secenek, cb); return; }
  cozulen.push(ad);
  if (ad.startsWith('yok.')) cb(new Error('ENOTFOUND gizli-ayrinti'), []);
  else cb(null, [{ address: '10.0.0.5', family: 4 }]);
}

interface Giden { url: string; yontem: string; basliklar: Record<string, string>; govde: string | undefined; secenek: https.RequestOptions }
type Yaniti = { durum: number; basliklar?: Record<string, string | string[]>; govde?: string } | 'hata' | 'asili' | 'gercek';
const giden: Giden[] = [];
let karar: (g: Giden) => Yaniti = () => 'gercek';
const gercekHttpsIstek = https.request;

/** `*.example` hedefli istek: `karar` yanıtı verir; 'gercek' gerçek `https.request`'e (sahte çözücüyle) bırakır. */
function sahteHttpsIstek(url: URL, secenek: https.RequestOptions, cb: (y: IncomingMessage) => void): ClientRequest {
  const istekNesnesi = new EventEmitter() as EventEmitter & { end: (g?: string) => void; destroy: () => void };
  const kayit: Giden = { url: url.href, yontem: String(secenek.method), basliklar: secenek.headers as Record<string, string>, govde: undefined, secenek };
  const sonuc = karar(kayit);
  giden.push(kayit);
  if (sonuc === 'gercek') {
    const r = gercekHttpsIstek(url, secenek, cb);
    const bitir = r.end.bind(r);
    r.end = ((g?: string) => { kayit.govde = g; return bitir(g); }) as typeof r.end;
    return r;
  }
  istekNesnesi.destroy = () => undefined;
  istekNesnesi.end = (g?: string) => {
    kayit.govde = g;
    if (sonuc === 'asili') return;
    process.nextTick(() => {
      if (sonuc === 'hata') { istekNesnesi.emit('error', Object.assign(new Error('connect ECONNREFUSED gizli-ayrinti'), { code: 'ECONNREFUSED' })); return; }
      const y = new EventEmitter() as EventEmitter & { statusCode: number; headers: Record<string, string | string[]> };
      y.statusCode = sonuc.durum;
      y.headers = sonuc.basliklar ?? {};
      cb(y as unknown as IncomingMessage);
      if (sonuc.govde !== undefined) y.emit('data', Buffer.from(sonuc.govde));
      y.emit('end');
    });
  };
  return istekNesnesi as unknown as ClientRequest;
}

// ── Düzenek ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────
let sunucu: http.Server | undefined;
let kapiNo = 0;
let yuklemeDizini = '';
const gercekFetch = globalThis.fetch;
const fetchCagrilari: Array<{ url: string; init?: RequestInit }> = [];
/** Bu dosyanın hedeflerine giden `fetch` (açılıştaki ilgisiz istekler sayılmaz). */
const hedefFetch = () => fetchCagrilari.filter(c => /\.example|\/b1s\//.test(c.url));
let fetchYaniti: (url: string) => Response = () => new Response('{}', { status: 200 });

interface Yanit { s: number; j: Record<string, unknown>; metin: string }
let ipSayaci = 0;
function istek(yontem: string, yol: string, govde?: unknown): Promise<Yanit> {
  ipSayaci++;
  return new Promise((coz, reddet) => {
    const veri = govde === undefined ? undefined : JSON.stringify(govde);
    const q = http.request({
      host: '127.0.0.1', port: kapiNo, method: yontem, path: yol, agent: false,
      headers: {
        Authorization: 'Bearer yonetici-1|yonetici@example.test', 'X-Forwarded-For': `10.1.0.${ipSayaci}`,
        ...(veri !== undefined ? { 'Content-Type': 'application/json', 'Content-Length': String(Buffer.byteLength(veri)) } : {}),
      },
    }, r => {
      const parcalar: Buffer[] = [];
      r.on('data', (p: Buffer) => parcalar.push(p));
      r.on('end', () => {
        const metin = Buffer.concat(parcalar).toString('utf8');
        coz({ s: r.statusCode as number, j: JSON.parse(metin) as Record<string, unknown>, metin });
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
const belgeKoy = (coll: string, id: string, data: Record<string, unknown>): Promise<unknown> =>
  pg().query('INSERT INTO docs (coll, id, data) VALUES ($1, $2, $3::jsonb) ON CONFLICT (coll, id) DO UPDATE SET data = EXCLUDED.data', [coll, id, JSON.stringify(data)]);

beforeAll(async () => {
  yuklemeDizini = fs.mkdtempSync(path.join(os.tmpdir(), 'dis-istek-baglama-'));
  process.env.PORT = '0';
  process.env.NODE_ENV = 'test';
  process.env.DATABASE_URL = 'postgres://sinama/yok';
  process.env.SESSION_TOKEN_SECRET = 'sinama-sirri';
  process.env.UPLOAD_DIR = yuklemeDizini;
  for (const ad of Object.keys(process.env)) {
    if (/^(SAP_|STRIPE|RESEND|LUCA|SHOPIFY|SMTP|GEMINI|ANTHROPIC|MIKRO|IYZICO|TRENDYOL|HEPSIBURADA|DHL|UPS|FEDEX|YURTICI|MNG|ARAS|WHATSAPP|FIREBASE|GOOGLE_APPLICATION|OPS_|SERVER_TENANT_)/.test(ad)) delete process.env[ad];
  }
  globalThis.fetch = (async (girdi: unknown, init?: RequestInit) => {
    const url = String(girdi);
    fetchCagrilari.push({ url, init });
    return fetchYaniti(url);
  }) as typeof fetch;
  vi.spyOn(dns, 'lookup').mockImplementation(sahteLookup as unknown as typeof dns.lookup);
  vi.spyOn(https, 'request').mockImplementation(((u: URL, s: https.RequestOptions, cb: (y: IncomingMessage) => void) =>
    (u.hostname.endsWith('.example') ? sahteHttpsIstek(u, s, cb) : gercekHttpsIstek(u, s, cb))) as typeof https.request);

  const dinleyiciCasusu = vi.spyOn(http, 'createServer');
  await import('../../server.ts');
  await bekle(() => dinleyiciCasusu.mock.results.some(r => r.type === 'return'), 150_000, 'sunucu dinleyicisi kuruldu');
  const cagri = dinleyiciCasusu.mock.calls.findIndex(a => typeof a[0] === 'function');
  sunucu = dinleyiciCasusu.mock.results[cagri].value as http.Server;
  dinleyiciCasusu.mockRestore();
  await bekle(() => sunucu?.listening === true, 30_000, 'sunucu dinliyor');
  kapiNo = (sunucu.address() as AddressInfo).port;
  await bekle(async () => !!(await pg().query("SELECT to_regclass('docs') AS d")).rows[0].d && isciler().has('outbound-webhook'), 60_000, 'tablolar ve işçi hazır');
  await belgeKoy('users', 'yonetici-1', { email: 'yonetici@example.test', role: 'Admin', companyId: 'CETPA' });
}, 240_000);

afterEach(() => {
  giden.length = 0; cozulen.length = 0; fetchCagrilari.length = 0;
  karar = () => 'gercek';
  fetchYaniti = () => new Response('{}', { status: 200 });
  vi.useRealTimers();
});

afterAll(async () => {
  globalThis.fetch = gercekFetch;
  vi.restoreAllMocks();
  const s = sunucu;
  if (s) { s.closeAllConnections(); await new Promise<void>(r => s.close(() => r())); }
  if (yuklemeDizini) fs.rmSync(yuklemeDizini, { recursive: true, force: true });
}, 30_000);

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
describe('`POST /api/webhooks/test`', () => {
  const sina = (url: string) => istek('POST', '/api/webhooks/test', { url });

  it('iç adrese çözülen hedef: neden kodu + kısa ileti; ham ileti ve adres yok', async () => {
    const r = await sina('https://ic.example/kanca');
    expect([r.s, r.j]).toEqual([200, { ok: false, error: ILETI_ADRES, neden: 'ic-ag' }]);
    expect(cozulen).toEqual(['ic.example']);
    expect(hedefFetch()).toEqual([]);
  });

  it('çözülemeyen ve bağlanılamayan hedef: alttaki hata metni dönmez', async () => {
    expect((await sina('https://yok.example/kanca')).j).toEqual({ ok: false, error: ILETI_BAGLANTI, neden: 'cozum' });
    karar = () => 'hata';
    expect((await sina('https://ornek.example/kanca')).j).toEqual({ ok: false, error: ILETI_BAGLANTI, neden: 'baglanti' });
  });

  it('başarı: aynı iki başlık ve gövde; yanıt biçimi { ok, status }', async () => {
    karar = () => ({ durum: 204 });
    expect((await sina('https://ornek.example/kanca')).j).toEqual({ ok: true, status: 204 });
    expect(giden).toHaveLength(1);
    expect([giden[0].yontem, giden[0].url, giden[0].secenek.agent]).toEqual(['POST', 'https://ornek.example/kanca', false]);
    expect(giden[0].basliklar).toEqual({ 'Content-Type': 'application/json', 'X-Cetpa-Event': 'test', 'User-Agent': 'cetpa', Accept: '*/*' });
    expect(JSON.parse(String(giden[0].govde))).toMatchObject({ event: 'test', data: { message: 'Cetpa webhook test ping' } });
    expect(hedefFetch()).toEqual([]);
  });

  it('yanıt gövdesi okunmaz: büyük gövdeli 2xx başarıdır', async () => {
    karar = () => ({ durum: 200, govde: 'x'.repeat(70_000) });
    expect((await sina('https://ornek.example/kanca')).j).toEqual({ ok: true, status: 200 });
  });

  it('yönlendiren hedef izlenmez; adres yanıtta döner', async () => {
    karar = () => ({ durum: 308, basliklar: { location: 'https://yeni.example/kanca' } });
    expect((await sina('https://ornek.example/kanca')).j).toEqual({ ok: false, status: 308, yonlendirme: 'https://yeni.example/kanca' });
    expect(giden).toHaveLength(1);
  });

  it('metin kapısı 400: iç IP, tek etiketli ad, 1024 altı yabancı kapı', async () => {
    for (const url of ['http://127.0.0.1/x', 'https://sunucuadi/x', 'https://ornek.example:81/x']) {
      const r = await sina(url);
      expect([url, r.s]).toEqual([url, 400]);
    }
    expect(giden).toEqual([]);
  });
});

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
describe('giden webhook işçisi', () => {
  const kos = (url: string, secret?: string): Promise<void> => {
    const isci = isciler().get('outbound-webhook');
    if (!isci) throw new Error('işçi yok');
    return isci([{ data: { url, secret, event: 'order.created', payload: { id: 'S1' } } }]);
  };

  it('kalıcı ret (`ic-ag`, metin kapısı) ÇÖZÜLÜR: yeniden deneme yok', async () => {
    const uyari = vi.spyOn(console, 'warn');
    await expect(kos('https://ic.example/kanca')).resolves.toBeUndefined();
    await expect(kos('https://ornek.example:81/x')).resolves.toBeUndefined();
    expect(giden).toHaveLength(1);
    const satirlar = uyari.mock.calls.filter(a => String(a[0]).startsWith('[webhook]'));
    uyari.mockRestore();
    expect(satirlar).toHaveLength(2);
    // Adres ve olay adı biçim dizgesine gömülmez.
    for (const a of satirlar) { expect(String(a[0])).not.toMatch(/example|order\.created/); expect(a.slice(1, 3)).toEqual(['order.created', expect.stringContaining('example')]); }
  });

  it('geçici hatalar (`cozum`, `baglanti`) REDDEDER', async () => {
    await expect(kos('https://yok.example/kanca')).rejects.toMatchObject({ neden: 'cozum' });
    karar = () => 'hata';
    await expect(kos('https://ornek.example/kanca')).rejects.toMatchObject({ neden: 'baglanti' });
  });

  it('süre aşımı (`zaman`, 10 sn) REDDEDER', async () => {
    karar = () => 'asili';
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    let sonuc = 'bekliyor';
    const is = kos('https://ornek.example/kanca').then(() => { sonuc = 'cozuldu'; }, (e: { neden?: string }) => { sonuc = String(e.neden); });
    await vi.advanceTimersByTimeAsync(9_999);
    expect(sonuc).toBe('bekliyor');
    await vi.advanceTimersByTimeAsync(1);
    await is;
    expect(sonuc).toBe('zaman');
  });

  it('yanıt gövdesi okunmaz: büyük gövdeli 2xx yeniden denenmez', async () => {
    karar = () => ({ durum: 200, govde: 'x'.repeat(70_000) });
    await expect(kos('https://ornek.example/kanca')).resolves.toBeUndefined();
  });

  it('başarıda aynı gövde ve imza başlığı; 3xx / 5xx yanıtı ÇÖZÜLÜR (bugünkü gibi)', async () => {
    karar = () => ({ durum: 200 });
    await kos('https://ornek.example/kanca', 'sinama-imza-sirri');
    const g = giden[0];
    expect(g.basliklar['x-webhook-signature']).toBe(createHmac('sha256', 'sinama-imza-sirri').update(String(g.govde)).digest('hex'));
    expect(JSON.parse(String(g.govde))).toMatchObject({ event: 'order.created', data: { id: 'S1' } });
    for (const durum of [302, 500]) { karar = () => ({ durum }); await expect(kos('https://ornek.example/kanca')).resolves.toBeUndefined(); }
    expect(hedefFetch()).toEqual([]);
  });
});

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
describe('SAP — kimlik AYARDAN', () => {
  let parolaNo = 0;
  /** Her sınama ayrı parola: saklı oturum (adres + kimlik özeti) sınamalar arasında yeniden kullanılmasın. */
  const ayarKoy = (ana: string): Promise<unknown> =>
    belgeKoy('settings', 'sap', { serviceLayerUrl: `https://${ana}/b1s/v1`, username: 'kullanici', password: `parola-${++parolaNo}`, companyDb: 'DB1' });
  const durum = () => istek('GET', '/api/sap/status');
  const oturumAcan = (bilgi: Yaniti) => (g: Giden): Yaniti =>
    g.url.endsWith('/Login') ? { durum: 200, basliklar: { 'set-cookie': ['ROUTEID=.n1; path=/', 'B1SESSION=oturum-1; HttpOnly'] } } : bilgi;

  it('iç adrese çözülen hedef: kısa ileti (Login reddi iletisi DEĞİL), IP yok', async () => {
    await ayarKoy('ic.example');
    const r = await durum();
    expect([r.s, r.j]).toEqual([200, { configured: true, connected: false, error: ILETI_ADRES }]);
    expect(hedefFetch()).toEqual([]);
  });

  it('çözülemeyen hedef: alttaki hata metni dönmez', async () => {
    await ayarKoy('yok.example');
    expect((await durum()).j).toEqual({ configured: true, connected: false, error: ILETI_BAGLANTI });
  });

  it('`try` taşımayan uçta hata Express hata yoluna düşer (500, sabit ileti)', async () => {
    await ayarKoy('ic.example');
    const r = await istek('POST', '/api/sap/import/stok', {});
    expect([r.s, r.j]).toEqual([500, { error: 'Sunucu hatası.' }]);
  });

  it('başarı: `set-cookie` dizisinin her öğesinde oturum aranır; CompanyInfo aynı başlıklarla', async () => {
    await ayarKoy('sap.example');
    karar = oturumAcan({ durum: 200, govde: JSON.stringify({ CompanyName: 'Örnek A.Ş.', Version: '10' }) });
    expect((await durum()).j).toEqual({ configured: true, connected: true, companyDb: 'DB1', sapVersion: '10', companyName: 'Örnek A.Ş.' });
    expect(giden.map(g => [g.yontem, g.url])).toEqual([['POST', 'https://sap.example/b1s/v1/Login'], ['GET', 'https://sap.example/b1s/v1/CompanyInfo']]);
    expect(giden[0].basliklar['Content-Type']).toBe('application/json');
    expect(JSON.parse(String(giden[0].govde))).toEqual({ UserName: 'kullanici', Password: `parola-${parolaNo}`, CompanyDB: 'DB1' });
    expect([giden[1].basliklar.Cookie, giden[1].basliklar.Accept]).toEqual(['B1SESSION=oturum-1', 'application/json']);
    expect(hedefFetch()).toEqual([]);
  });

  it('Login 2xx dışı (401, 307) → bugünkü Login iletisi', async () => {
    for (const kod of [401, 307]) {
      await ayarKoy('sap.example');
      karar = () => ({ durum: kod, basliklar: { 'set-cookie': ['B1SESSION=x; HttpOnly'] }, govde: '{}' });
      expect((await durum()).j).toEqual({ configured: true, connected: false, error: LOGIN_REDDI });
    }
  });

  it('CompanyInfo: 2xx dışı durum kodu; ayrıştırılamayan gövde sabit ileti (gövdeden parça yok)', async () => {
    const bekle_ = async (bilgi: Yaniti, hata: string) => {
      await ayarKoy('sap.example');
      karar = oturumAcan(bilgi);
      expect((await durum()).j).toEqual({ configured: true, connected: false, error: hata });
    };
    await bekle_({ durum: 500, govde: 'x' }, 'SAP Service Layer returned HTTP 500');
    await bekle_({ durum: 200, govde: '<html>gizli-parca</html>' }, 'SAP yanıtı okunamadı.');
    await bekle_({ durum: 200, govde: 'null' }, 'SAP yanıtı okunamadı.');
    await bekle_({ durum: 200, govde: 'x'.repeat(65_537) }, ILETI_BAGLANTI);
  });

  it('CompanyInfo anında iç adrese çözülürse istek gitmez, kısa ileti döner', async () => {
    await ayarKoy('sap.example');
    karar = oturumAcan('gercek');
    expect((await durum()).j).toEqual({ configured: true, connected: false, error: ILETI_ADRES });
    expect(cozulen).toEqual(['sap.example']);
  });
});

describe('SAP — kimlik ORTAMDAN (bugünkü `fetch` yolu; iç ağdaki sunucu meşru)', () => {
  const ORTAM = { SAP_SERVICE_LAYER_URL: 'https://10.0.0.9:50000/b1s/v1', SAP_USERNAME: 'kullanici', SAP_PASSWORD: 'ortam-parolasi', SAP_COMPANY_DB: 'DB2' };

  it('iki istek de `fetch` ile ve yönlendirme izlemeden gider; gönderici kullanılmaz', async () => {
    Object.assign(process.env, ORTAM);
    try {
      fetchYaniti = url => (url.endsWith('/Login')
        ? new Response('{}', { status: 200, headers: { 'set-cookie': 'B1SESSION=oturum-2; HttpOnly' } })
        : new Response(JSON.stringify({ CompanyName: 'Örnek', Version: '9' }), { status: 200 }));
      expect((await istek('GET', '/api/sap/status')).j).toEqual({ configured: true, connected: true, companyDb: 'DB2', sapVersion: '9', companyName: 'Örnek' });
      expect(hedefFetch().map(c => [c.url, c.init?.redirect])).toEqual([
        [`${ORTAM.SAP_SERVICE_LAYER_URL}/Login`, 'manual'], [`${ORTAM.SAP_SERVICE_LAYER_URL}/CompanyInfo`, 'manual'],
      ]);
      expect(giden).toEqual([]);
      expect(cozulen).toEqual([]);
    } finally {
      for (const ad of Object.keys(ORTAM)) delete process.env[ad];
    }
  });
});

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
// Deneme kipi (şartname G1 deneme yalıtımı A3 madde 1 ve 5). Kip çağrı anında okunur: aynı sunucu, kip sınama içinde atanır.
describe('deneme kipi — genel `fetch` sarmalı ve dört dış istek çağrı yeri', () => {
  const KIP_ILETISI = 'Deneme ortamında dış istek kapalı.';
  const SARMAL_ILETISI = 'Deneme ortamında dış sisteme istek kapalı.';
  const sapAyari = (parola: string): Promise<unknown> =>
    belgeKoy('settings', 'sap', { serviceLayerUrl: 'https://ornek.example/b1s/v1', username: 'kullanici', password: parola, companyDb: 'DB1' });
  afterEach(() => { vi.unstubAllEnvs(); });

  it.each(['https://ornek.example/x', 'http://127.0.0.1:1/x', 'http://localhost/x'])('sarmal: %s → reddedilmiş söz; alttaki `fetch` çağrılmaz', async (url) => {
    vi.stubEnv('CETPA_KIP', 'deneme');
    const soz = globalThis.fetch(url);   // eşzamanlı fırlatsaydı bu satır düşerdi
    await expect(soz).rejects.toMatchObject({ name: 'DenemeKipiHatasi' });
    await expect(globalThis.fetch(url, { signal: AbortSignal.timeout(1000) })).rejects.toMatchObject({ name: 'DenemeKipiHatasi' });
    expect(fetchCagrilari).toEqual([]);
  });

  it('sarmal, kip tanımsız: verilen `signal` aynen geçer, yoksa süre sınırı eklenir', async () => {
    const signal = AbortSignal.timeout(1000);
    await globalThis.fetch('https://ornek.example/a', { method: 'POST', signal });
    await globalThis.fetch('https://ornek.example/b', { method: 'POST' });
    expect(fetchCagrilari[0]).toEqual({ url: 'https://ornek.example/a', init: { method: 'POST', signal } });
    expect(fetchCagrilari[1].init?.method).toBe('POST');
    expect(fetchCagrilari[1].init?.signal).toBeInstanceOf(AbortSignal);
  });

  it('webhook sınama ucu: `kip` iletisi; çözücü ve istek çağrılmaz', async () => {
    vi.stubEnv('CETPA_KIP', 'deneme');
    const r = await istek('POST', '/api/webhooks/test', { url: 'https://ornek.example/kanca' });
    expect([r.s, r.j]).toEqual([200, { ok: false, error: KIP_ILETISI, neden: 'kip' }]);
    expect([cozulen, giden, hedefFetch()]).toEqual([[], [], []]);
  });

  it('giden webhook işçisi: `kip` KALICI ret — uyarı yazılır, iş çözülür (yeniden denenmez)', async () => {
    vi.stubEnv('CETPA_KIP', 'deneme');
    const uyari = vi.spyOn(console, 'warn');
    const isci = isciler().get('outbound-webhook');
    if (!isci) throw new Error('işçi yok');
    await expect(isci([{ data: { url: 'https://ornek.example/kanca', event: 'order.created', payload: {} } }])).resolves.toBeUndefined();
    const satirlar = uyari.mock.calls.filter(a => String(a[0]).startsWith('[webhook]'));
    uyari.mockRestore();
    expect(satirlar).toEqual([[expect.stringContaining('ENGELLENDİ'), 'order.created', 'https://ornek.example/kanca', 'kip']]);
    expect([giden, hedefFetch()]).toEqual([[], []]);
  });

  it('SAP oturum açma (kimlik ayardan): `kip` iletisi', async () => {
    await sapAyari('deneme-parola-1');
    vi.stubEnv('CETPA_KIP', 'deneme');
    const r = await istek('GET', '/api/sap/status');
    expect([r.s, r.j]).toEqual([200, { configured: true, connected: false, error: KIP_ILETISI }]);
    expect([giden, hedefFetch()]).toEqual([[], []]);
  });

  it('SAP şirket bilgisi (saklı oturumla): `kip` iletisi', async () => {
    await sapAyari('deneme-parola-2');
    karar = g => (g.url.endsWith('/Login')
      ? { durum: 200, basliklar: { 'set-cookie': ['B1SESSION=oturum-2'] } }
      : { durum: 200, govde: '{"CompanyName":"Örnek","Version":"9"}' });
    expect((await istek('GET', '/api/sap/status')).j).toMatchObject({ connected: true });
    giden.length = 0;
    vi.stubEnv('CETPA_KIP', 'deneme');
    expect((await istek('GET', '/api/sap/status')).j).toEqual({ configured: true, connected: false, error: KIP_ILETISI });
    expect([giden, hedefFetch()]).toEqual([[], []]);
  });

  it('SAP (kimlik ortamdan): `fetch` yolu sarmalda durur', async () => {
    for (const [ad, deger] of [['SAP_SERVICE_LAYER_URL', 'https://ornek.example/b1s/v1'], ['SAP_USERNAME', 'ortam-deneme'], ['SAP_PASSWORD', 'uydurma'], ['SAP_COMPANY_DB', 'DB9']]) vi.stubEnv(ad, deger);
    vi.stubEnv('CETPA_KIP', 'deneme');
    expect((await istek('GET', '/api/sap/status')).j).toEqual({ configured: true, connected: false, error: SARMAL_ILETISI });
    expect([giden, fetchCagrilari]).toEqual([[], []]);
  });
});
