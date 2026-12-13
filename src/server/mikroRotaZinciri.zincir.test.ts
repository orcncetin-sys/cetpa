// @vitest-environment node
/**
 * mikroRotaZinciri.zincir.test.ts — YY-2.3 A0: `/api/mikro/*` rotalarının GERÇEK Express zinciri (gerçek `server.ts`).
 *
 * `mikroRoutes.karakterizasyon.test.ts` sahte uygulamada kayıt kümesini ve etiketli zincirleri kilitler; bu dosya aynı rotaların GERÇEK
 * yönlendirici yığınındaki durumunu kilitler (kalıp: `kimlikYuzeyi.zincir.test.ts`; sahteler yalnız süreç dışına çıkanlardır, hiçbir
 * ortam dosyası yüklenmez, Mikro'ya / dış servise istek gitmez):
 *  • Dökümde `/api/mikro/*` TÜM rota katmanları vardır (kimlik süzgeci YOK); her rotanın zincir AD dizisi (adsız işlev `<anonymous>`).
 *    `mikroRoutes` dışında kaydedilen `/api/mikro/*` rotaları (`POST /api/mikro/token`) kümeden ayrı işaretlenir.
 *  • Her somut yol için rota katmanından ÖNCE gelen ve o yolu eşleyen genel katmanların adları sırayla kaydedilir; gövde ayrıştırıcı
 *    ve sınırlayıcılar rotadan ÖNCE olmalıdır (açık iddia; rota ayrıştırıcıdan önce kaydedilirse gövdesiz ve sınırsız kalır).
 *  • Gölgeleme yok: bir yöntemi ve somut yolu eşleyen İLK rota katmanı rotanın kendisidir (`turler` / `:cariKod` sırası bunu görür).
 *
 * Yenileme: `ALTIN_KAYIT_YAZ=1 npx vitest run src/server/routes/mikroRoutes.karakterizasyon.test.ts src/server/mikroRotaZinciri.zincir.test.ts`.
 */
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { kodSirasi, satirKaydiDogrula, satirKaydiOku } from './routes/mikroRotaKaydi.testDuzenegi';

// ── Sahteler (yalnız süreç dışına çıkanlar; kalıp: kimlikYuzeyi.zincir.test.ts) ────────────────────────────────────────────
vi.mock('dotenv', () => ({ default: { config: () => ({ parsed: {} }) }, config: () => ({ parsed: {} }) }));
vi.mock('firebase-admin/auth', () => ({
  getAuth: () => ({
    verifyIdToken: async () => { throw new Error('belirteç doğrulanamaz (sınama)'); },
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

// ── Yönlendirici yığını ────────────────────────────────────────────────────────────────────────────────────────────────────
interface Katman {
  name?: string;
  handle: unknown;
  route?: { path: unknown; methods: Record<string, boolean>; stack: Array<{ name?: string; method?: string }> };
  match: (yol: string) => boolean;
}
interface Uygulama { router: { stack: Katman[] } }

let sunucu: http.Server | undefined;
let uygulama: Uygulama | undefined;
let yuklemeDizini = '';
const gercekFetch = globalThis.fetch;

beforeAll(async () => {
  yuklemeDizini = fs.mkdtempSync(path.join(os.tmpdir(), 'mikro-rota-zinciri-'));
  process.env.PORT = '0';
  process.env.NODE_ENV = 'test';
  process.env.DATABASE_URL = 'postgres://sinama/yok';
  process.env.SESSION_TOKEN_SECRET = 'sinama-sirri';
  process.env.UPLOAD_DIR = yuklemeDizini;
  process.env.SERVER_TENANT_COMPANY_ID = 'SINAMA';
  for (const ad of Object.keys(process.env)) {
    if (/^(STRIPE|RESEND|LUCA|SHOPIFY|SMTP|GEMINI|ANTHROPIC|MIKRO|IYZICO|TRENDYOL|HEPSIBURADA|DHL|UPS|FEDEX|YURTICI|MNG|ARAS|WHATSAPP|FIREBASE|GOOGLE_APPLICATION|OPS_)/.test(ad)) delete process.env[ad];
  }
  // Açılışta denenen dış istekler HİÇBİR YERE gitmez (sahte yanıt).
  globalThis.fetch = (async () => new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } })) as typeof fetch;

  const dinleyiciCasusu = vi.spyOn(http, 'createServer');
  await import('../../server.ts');
  const bekle = async (kosul: () => boolean, ms: number, ne: string): Promise<void> => {
    const son = Date.now() + ms;
    while (Date.now() < son) { if (kosul()) return; await new Promise(r => setTimeout(r, 50)); }
    throw new Error(`beklenen olmadı (${ms} ms): ${ne}`);
  };
  await bekle(() => dinleyiciCasusu.mock.results.some(r => r.type === 'return'), 150_000, 'sunucu dinleyicisi kuruldu');
  const cagri = dinleyiciCasusu.mock.calls.findIndex(a => typeof a[0] === 'function');
  uygulama = dinleyiciCasusu.mock.calls[cagri][0] as unknown as Uygulama;
  sunucu = dinleyiciCasusu.mock.results[cagri].value as http.Server;
  dinleyiciCasusu.mockRestore();
  await bekle(() => sunucu?.listening === true, 30_000, 'sunucu dinliyor');
}, 240_000);

afterAll(async () => {
  globalThis.fetch = gercekFetch;
  const s = sunucu;
  if (s) { s.closeAllConnections(); await new Promise<void>(r => s.close(() => r())); }
  if (yuklemeDizini) fs.rmSync(yuklemeDizini, { recursive: true, force: true });
}, 30_000);

// ── Döküm ──────────────────────────────────────────────────────────────────────────────────────────────────────────────────
const somutYol = (desen: string): string => desen.replace(/:([A-Za-z0-9_]+)/g, 'x1');
const ad = (n: string | undefined): string => n || '<anonymous>';
/** Genel katman adı: express-rate-limit örnekleri adsızdır ama `resetKey` taşır (kalıp: kimlikYuzeyi.zincir.test.ts); öteki adsızlar `<anonymous>`. */
const genelAd = (k: Katman): string =>
  typeof (k.handle as { resetKey?: unknown }).resetKey === 'function' ? 'rateLimit' : ad(k.name);

interface Uc { yontem: string; desen: string; zincir: string[]; onceki: string[]; ilkEsleyen: Katman | undefined; katman: Katman }

function dokum(): Uc[] {
  if (!uygulama) throw new Error('uygulama yakalanmadı');
  const yigin = uygulama.router.stack;
  const uclar: Uc[] = [];
  yigin.forEach((k, i) => {
    if (!k.route) return;
    const yollar = Array.isArray(k.route.path) ? k.route.path : [k.route.path];
    for (const y of yollar) {
      if (typeof y !== 'string' || !y.startsWith('/api/mikro/')) continue;
      for (const [m, acik] of Object.entries(k.route.methods)) {
        if (!acik) continue;
        const somut = somutYol(y);
        const zincir = k.route.stack.filter(s => !s.method || s.method === m).map(s => ad(s.name));
        // Rotadan ÖNCE gelen, somut yolu eşleyen genel katmanlar (rota olmayanlar), sırayla.
        const onceki = yigin.slice(0, i).filter(g => !g.route && g.match(somut)).map(genelAd);
        // O yöntemi ve somut yolu eşleyen İLK rota katmanı.
        const ilkEsleyen = yigin.find(g => g.route && g.route.methods[m] && g.match(somut));
        uclar.push({ yontem: m.toUpperCase(), desen: y, zincir, onceki, ilkEsleyen, katman: k });
      }
    }
  });
  return uclar;
}

/** `mikroRoutes.karakterizasyon` kaydındaki 63 `YÖNTEM yol` anahtarı. */
function mikroRoutesAnahtarlari(): Set<string> {
  return new Set(satirKaydiOku('mikro-rota-kumesi').map(s => s.split(' :: ')[0]));
}

describe('/api/mikro/* gerçek yönlendirici yığını', () => {
  it('63 mikroRoutes rotasının TAMAMI gerçek yığında; dışarıdan kaydedilen /api/mikro/* rotaları ayrı işaretli', () => {
    const uclar = dokum();
    const kume = mikroRoutesAnahtarlari();
    expect(kume.size).toBe(63);
    const gercek = new Set(uclar.map(u => `${u.yontem} ${u.desen}`));
    expect([...kume].filter(a => !gercek.has(a))).toEqual([]);                       // kayıtsız kalan rota (çağrılmamış kaydedici)
    const disarida = uclar.filter(u => !kume.has(`${u.yontem} ${u.desen}`)).map(u => `${u.yontem} ${u.desen}`).sort();
    expect(disarida).toEqual(['POST /api/mikro/token']);
    expect(uclar.filter(u => kume.has(`${u.yontem} ${u.desen}`))).toHaveLength(63); // çift kayıt (aynı anahtar iki katman) yok
  });

  it('gövde ayrıştırıcı ve sınırlayıcılar HER Mikro rotasından ÖNCE gelir; Mikro kullanıcı sınırlayıcısı yalnız önek listesindeki yollarda ek katmandır', () => {
    // `server.ts`: `app.use(['/api/mikro/import', …], mikroLimiter)` (adsız katman). Liste burada AÇIK yazılır: genişler / daralırsa kırmızı.
    const SINIRLAYICI_ONEKLERI = ['/api/mikro/import', '/api/mikro/stok', '/api/mikro/cari', '/api/mikro/fatura', '/api/mikro/irsaliye',
      '/api/mikro/siparis', '/api/mikro/yevmiye', '/api/mikro/tahsilat', '/api/mikro/pull', '/api/mikro/cari-hareket', '/api/mikro/evrak'];
    const uclar = dokum();
    const temel = uclar.find(u => u.yontem === 'GET' && u.desen === '/api/mikro/tablolar');   // önek listesinde değil
    if (!temel) throw new Error('GET /api/mikro/tablolar dökümde yok');
    let onekli = 0;
    for (const u of uclar) {
      const etiket = `${u.yontem} ${u.desen}`;
      expect(u.onceki, etiket).toContain('jsonParser');                // genel gövde ayrıştırıcı rotadan ÖNCE
      expect(u.onceki, etiket).toContain('rateLimit');                 // `/api` genel sınırlayıcı rotadan ÖNCE
      const onekliMi = SINIRLAYICI_ONEKLERI.some(o => u.desen === o || u.desen.startsWith(`${o}/`));
      if (onekliMi) onekli++;
      expect(u.onceki.length, etiket).toBe(temel.onceki.length + (onekliMi ? 1 : 0));
    }
    expect(onekli).toBeGreaterThan(30);                                 // önek listesi gerçekten rota yakalıyor
  });

  it('gölgeleme yok: her (yöntem, somut yol) için eşleyen İLK rota katmanı rotanın kendisidir', () => {
    for (const u of dokum()) expect(u.ilkEsleyen === u.katman, `${u.yontem} ${u.desen}`).toBe(true);
  });

  it('döküm kayıt dosyasıyla birebir: yola göre sıralı `YÖNTEM yol [dış] :: genel katmanlar :: zincir adları`', () => {
    const kume = mikroRoutesAnahtarlari();
    const satirlar = dokum()
      .sort((a, b) => kodSirasi(a.desen, b.desen) || kodSirasi(a.yontem, b.yontem))
      .map(u => `${u.yontem} ${u.desen}${kume.has(`${u.yontem} ${u.desen}`) ? '' : ' [mikroRoutes dışı]'} :: ${u.onceki.join(' > ')} :: ${u.zincir.join(' > ')}`);
    satirKaydiDogrula('mikro-rota-zinciri', satirlar);
  });
});
