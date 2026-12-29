/**
 * opsRoutes.envanter.test.ts — `GET /api/ops/envanter`: jeton kapısı, havuz yoksa 503, bölüm bazında hata ve günlük satırı,
 * tam hatada 500, yanıtta değer / kimlik bulunmaması, istekten bağımsız değişken okunmaması. Sahte havuz; gerçek SQL
 * `envanterOlcumu.pglite.test.ts`'te.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { Express } from 'express';
import { opsRoutes, type OpsRouteCtx } from './opsRoutes';
import { KIRILIM_SORGUSU, KULLANICI_SORGUSU } from '../envanterKiraci';
import { DEPO_SORGUSU, HAREKET_SORGUSU, KART_SORGUSU, KONUM_SORGUSU } from '../envanterStok';

vi.mock('../pgShim.js', () => ({ broadcastDocChange: vi.fn() }));
vi.mock('../opsWatchdog.js', () => ({ runOpsWatchdog: vi.fn(), diskNobetcisi: vi.fn() }));
vi.mock('../mikroClient.js', () => ({ MIKRO_API_BASE: 'x', MIKRO_JUMP_SURUM: 16, MIKRO_LOCAL_MODE: false }));

type Handler = (req: unknown, res: unknown) => Promise<unknown> | unknown;
function sahteApp() {
  const handlers: Record<string, Handler> = {};
  const sira: string[] = [];
  const zincir: Record<string, number> = {};
  const kaydet = (yol: string, ...mw: unknown[]) => { handlers[yol] = mw[mw.length - 1] as Handler; sira.push(yol); zincir[yol] = mw.length; };
  return { handlers, sira, zincir, get: kaydet, post: kaydet, put: kaydet, patch: kaydet, delete: kaydet, use: kaydet };
}
const gecir = () => (_r: unknown, _s: unknown, next: () => void) => next();
const JETON = 'uydurma-jeton-env';
const YOL = '/api/ops/envanter';
const SABIT_ILETI = { success: false, error: 'Ölçüm yapılamadı. Ayrıntı sunucu günlüğünde.' };
const VERITABANI = 'SELECT current_database() AS ad';
const STOK_SORGULARI: string[] = [KART_SORGUSU, DEPO_SORGUSU, KONUM_SORGUSU, HAREKET_SORGUSU];

type Bolum = 'kume' | 'kiraci' | 'stok' | 'yapilandirma';
type Satir = Record<string, unknown>;
const bolumu = (sql: string): Bolum => {
  if (sql === KULLANICI_SORGUSU) return 'kume';
  if (sql === KIRILIM_SORGUSU) return 'kiraci';
  if (STOK_SORGULARI.includes(sql)) return 'stok';
  if (sql === VERITABANI) return 'yapilandirma';
  throw new Error(`beklenmeyen sorgu: ${sql}`);
};
const VARSAYILAN: Record<Bolum, Satir[]> = {
  kume: [{ id: 'kul-1', rol: 'Admin', cid: 'kiraci-z' }],
  kiraci: [{ coll: 'checks', bicim: 'dolu', damga: 'kiraci-z', satir: 2 }],
  stok: [],
  yapilandirma: [{ ad: 'taban' }],
};
/** `ezme`: bölümün satırları ya da fırlatılacak hata. */
function havuz(ezme: Partial<Record<Bolum, Satir[] | Error>> = {}) {
  const sorgular: string[] = [];
  return {
    sorgular,
    pool: {
      query: async (sql: string) => {
        sorgular.push(sql);
        const b = bolumu(sql);
        const sonuc = ezme[b] ?? VARSAYILAN[b];
        if (sonuc instanceof Error) throw sonuc;
        return { rows: sonuc };
      },
    },
  };
}
const baglam = (pool: unknown): OpsRouteCtx => ({
  getAdminDb: () => null as never, requireAuth: gecir(), requireMfaVerified: gecir(), requireSuperAdmin: gecir(),
  getPgPool: () => pool as never, serverTenantId: async () => 'kiraci-z',
});
const yanit = () => {
  const res = { kod: 200, govde: null as unknown, json(b: unknown) { res.govde = b; return res; }, status(n: number) { res.kod = n; return res; } };
  return res;
};
async function calistir(token: string | undefined, c: OpsRouteCtx, query: Record<string, unknown> = {}) {
  const app = sahteApp(); opsRoutes(app as unknown as Express, c);
  const res = yanit();
  await app.handlers[YOL]({ headers: token === undefined ? {} : { 'x-ops-token': token }, query, body: {} }, res);
  return res;
}
interface Govde { success: boolean; uretim: string; kiraci: unknown; stok: unknown; yapilandirma: unknown; ozet: { bolum: number; olculen: number; hatali: string[] } }

const yedek = process.env.OPS_SUMMARY_TOKEN;
let hataGunlugu: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  process.env.OPS_SUMMARY_TOKEN = JETON;
  hataGunlugu = vi.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => {
  hataGunlugu.mockRestore();
  if (yedek === undefined) delete process.env.OPS_SUMMARY_TOKEN; else process.env.OPS_SUMMARY_TOKEN = yedek;
});

describe('GET /api/ops/envanter — kapı', () => {
  it('tek halka; `alan-sayimi`den sonra, `summary`den önce kayıtlı', () => {
    const app = sahteApp(); opsRoutes(app as unknown as Express, baglam(null));
    expect(app.zincir[YOL]).toBe(1);
    const i = app.sira.indexOf(YOL);
    expect([app.sira[i - 1], app.sira[i + 1]]).toEqual(['/api/ops/alan-sayimi', '/api/ops/summary']);
  });
  it('jeton yok / yanlış → 401; jeton tanımsız → 503; hiçbir sorgu koşmaz', async () => {
    const h = havuz();
    expect((await calistir(undefined, baglam(h.pool))).kod).toBe(401);
    expect((await calistir('yanlis', baglam(h.pool))).kod).toBe(401);
    // Kapı havuz denetiminden önce gelir: havuz yokken de jetonsuz istek 401 alır.
    expect((await calistir(undefined, baglam(null))).kod).toBe(401);
    delete process.env.OPS_SUMMARY_TOKEN;
    expect((await calistir('x', baglam(h.pool))).kod).toBe(503);
    expect(h.sorgular).toEqual([]);
  });
  it('sorgu dizesindeki jeton kabul edilmez', async () => {
    const h = havuz();
    expect((await calistir(undefined, baglam(h.pool), { token: JETON })).kod).toBe(401);
    expect(h.sorgular).toEqual([]);
  });
  it('havuz yok → 503', async () => {
    const r = await calistir(JETON, baglam(null));
    expect(r.kod).toBe(503);
    expect(r.govde).toEqual({ error: 'pg havuzu yok (lokal Firestore fallback)' });
  });
  it('istekten sorgu dizesi, gövde ve yol değişkeni okunmaz', async () => {
    const app = sahteApp(); opsRoutes(app as unknown as Express, baglam(havuz().pool));
    const res = yanit();
    const yasak = (ad: string) => ({ get: () => { throw new Error(`okundu: ${ad}`); } });
    const req = Object.defineProperties({ headers: { 'x-ops-token': JETON } }, { query: yasak('query'), body: yasak('body'), params: yasak('params') });
    await app.handlers[YOL](req, res);
    expect(res.kod).toBe(200);
  });
});

describe('GET /api/ops/envanter — yanıt ve hata', () => {
  it('başarılı yanıt: yedi anahtar, üç bölüm ölçülür, günlük boş', async () => {
    const r = await calistir(JETON, baglam(havuz().pool));
    expect(r.kod).toBe(200);
    const g = r.govde as Govde;
    expect(Object.keys(g)).toEqual(['success', 'uretim', 'kiraci', 'stok', 'yapilandirma', 'ozet', 'firmaKimligi']);
    expect(g.success).toBe(true);
    expect(new Date(g.uretim).toISOString()).toBe(g.uretim);
    expect(g.ozet).toEqual({ bolum: 3, olculen: 3, hatali: [] });
    expect(g.kiraci).toMatchObject({ canliKiraci: expect.any(Number) });
    expect(hataGunlugu).not.toHaveBeenCalled();
  });

  it.each(['kiraci', 'stok', 'yapilandirma'] as const)('%s sorgusu fırlatınca öteki bölümler gelir; bir kez günlenir', async bolum => {
    const r = await calistir(JETON, baglam(havuz({ [bolum]: new Error('beklenmeyen durum') }).pool));
    expect(r.kod).toBe(200);
    const g = r.govde as Govde;
    expect(g.ozet).toEqual({ bolum: 3, olculen: 2, hatali: [bolum] });
    for (const b of ['kiraci', 'stok', 'yapilandirma'] as const) {
      if (b === bolum) expect(g[b]).toEqual({ hata: true }); else expect(g[b]).not.toHaveProperty('hata');
    }
    expect(hataGunlugu.mock.calls).toEqual([['[/api/ops/envanter]', bolum, 'diger']]);
  });

  it('kullanıcı sorgusu fırlatınca `kiraci` ve `stok` hatalı; günlükte tek satır `kume`; öteki sorgular koşmaz', async () => {
    const h = havuz({ kume: new Error('beklenmeyen durum') });
    const r = await calistir(JETON, baglam(h.pool));
    expect(r.kod).toBe(200);
    const g = r.govde as Govde;
    expect([g.kiraci, g.stok]).toEqual([{ hata: true }, { hata: true }]);
    expect(g.yapilandirma).toHaveProperty('ortam');
    expect(g.ozet).toEqual({ bolum: 3, olculen: 1, hatali: ['kiraci', 'stok'] });
    expect(h.sorgular).toEqual([KULLANICI_SORGUSU, VERITABANI]);
    expect(hataGunlugu.mock.calls).toEqual([['[/api/ops/envanter]', 'kume', 'diger']]);
  });

  it.each([
    ['kiraci', [{ coll: 'checks', bicim: 'yok', damga: null, satir: null }]],
    ['yapilandirma', [{ ad: null }]],
  ] as Array<['kiraci' | 'yapilandirma', Satir[]]>)('%s fırlatmadan `hata` dönerse günlükte `sayac`', async (bolum, satirlar) => {
    const r = await calistir(JETON, baglam(havuz({ [bolum]: satirlar }).pool));
    const g = r.govde as Govde;
    expect(g[bolum]).toEqual({ hata: true });
    expect(g.ozet).toEqual({ bolum: 3, olculen: 2, hatali: [bolum] });
    expect(hataGunlugu.mock.calls).toEqual([['[/api/ops/envanter]', bolum, 'sayac']]);
  });

  it('hiçbir bölüm ölçülemezse 500 ve sabit ileti', async () => {
    const hata = new Error('hepsi gitti');
    const r = await calistir(JETON, baglam(havuz({ kume: hata, yapilandirma: hata }).pool));
    expect(r.kod).toBe(500);
    expect(r.govde).toEqual(SABIT_ILETI);
  });

  it('zaman aşımı günlüğe sınıfıyla yazılır; ileti ne günlükte ne yanıtta', async () => {
    const ISARET = 'ileti-isareti-77';
    const r = await calistir(JETON, baglam(havuz({ kiraci: new Error(`statement timeout ${ISARET}`) }).pool));
    expect(hataGunlugu.mock.calls).toEqual([['[/api/ops/envanter]', 'kiraci', 'zamanAsimi']]);
    expect(JSON.stringify(r.govde)).not.toContain(ISARET);
  });

  it('havuz fazladan alan döndürse de yanıtta değer, kimlik, ad yok', async () => {
    const fazla = { data: { not: 'icerik-isareti' }, docId: 'belge-isareti' };
    const h = havuz({
      kume: [{ id: 'kullanici-isareti', rol: 'Admin', cid: 'damga-isareti', ...fazla }],
      kiraci: [{ coll: 'checks', bicim: 'dolu', damga: 'damga-isareti', satir: 1, ...fazla }, { coll: 'checks', bicim: 'dolu', damga: 'eski-isareti', satir: 1 }],
      stok: [{ id: 'kart-isareti', cid: 'damga-isareti', sku: 'sku-isareti', sl: 987654, q: 'miktar-isareti', urun: 'urun-isareti', tur: 'tur-isareti', ...fazla }],
      yapilandirma: [{ ad: 'veritabani-isareti_deneme', ...fazla }],
    });
    const r = await calistir(JETON, baglam(h.pool));
    expect(r.kod).toBe(200);
    const metin = JSON.stringify(r.govde);
    expect(metin).not.toContain('isareti');
    expect(metin).not.toContain('987654');
    expect((r.govde as Govde).yapilandirma).toMatchObject({ veritabani: { denemeSonEki: true } });
  });
});
