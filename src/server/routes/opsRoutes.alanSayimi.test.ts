/**
 * opsRoutes.alanSayimi.test.ts — `GET /api/ops/alan-sayimi` (YY-2.5a): jeton kapısı, havuz yoksa 503, yalnız sayaç anahtarları,
 * kısmi ve tam hata, hata iletisinin yanıta / günlüğe sızmaması, `orders` sayımı. Sahte havuz; gerçek SQL ayrı zincir testinde.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { Express } from 'express';
import { opsRoutes, type OpsRouteCtx } from './opsRoutes';
import { EKRAN_ALAN_VARSAYIMI } from '../../lib/ekranAlanVarsayimi';

vi.mock('../pgShim.js', () => ({ broadcastDocChange: vi.fn() }));
vi.mock('../opsWatchdog.js', () => ({ runOpsWatchdog: vi.fn(), diskNobetcisi: vi.fn() }));
vi.mock('../mikroClient.js', () => ({ MIKRO_API_BASE: 'x', MIKRO_JUMP_SURUM: 16, MIKRO_LOCAL_MODE: false }));

type Handler = (req: unknown, res: unknown) => Promise<unknown> | unknown;
function sahteApp() {
  const handlers: Record<string, Handler> = {};
  const kaydet = (yol: string, ...mw: unknown[]) => { handlers[yol] = mw[mw.length - 1] as Handler; };
  return { handlers, get: kaydet, post: kaydet, put: kaydet, patch: kaydet, delete: kaydet, use: kaydet };
}
const gecir = () => (_r: unknown, _s: unknown, next: () => void) => next();
const JETON = 'uydurma-jeton-abc';
const YOL = '/api/ops/alan-sayimi';
const KOLEKSIYONLAR = Object.keys(EKRAN_ALAN_VARSAYIMI);

interface Sorgu { sql: string; parametreler: unknown[] }
type Satir = Record<string, unknown>;

/** Koleksiyon için tüm sayaçları 0 olan satır; `ek` ile ezilir. */
function bosSatir(koleksiyon: string, ek: Satir = {}): Satir {
  const satir: Satir = { toplam: 0, etiketsiz: 0, uygunsuz_satir: 0 };
  EKRAN_ALAN_VARSAYIMI[koleksiyon].forEach((_a, i) => {
    for (const ad of ['yok', 'nul', 'metin', 'bos', 'sayi', 'mantiksal', 'nesne', 'dizi', 'uygunsuz']) satir[`a${i}_${ad}`] = 0;
  });
  return { ...satir, ...ek };
}

function havuz(davranis: (koleksiyon: string) => Satir | Error) {
  const sorgular: Sorgu[] = [];
  return {
    sorgular,
    pool: {
      query: async (sql: string, parametreler: unknown[]) => {
        sorgular.push({ sql, parametreler });
        const sonuc = davranis(String(parametreler[0]));
        if (sonuc instanceof Error) throw sonuc;
        return { rows: [sonuc] };
      },
    },
  };
}
const baglam = (pool: unknown): OpsRouteCtx => ({
  getAdminDb: () => null as never, requireAuth: gecir(), requireMfaVerified: gecir(), requireSuperAdmin: gecir(),
  getPgPool: () => pool as never,
});
async function calistir(token: string | undefined, c: OpsRouteCtx, query: Record<string, unknown> = {}) {
  const app = sahteApp(); opsRoutes(app as unknown as Express, c);
  const res = { kod: 200, govde: null as unknown, json(b: unknown) { res.govde = b; return res; }, status(n: number) { res.kod = n; return res; } };
  await app.handlers[YOL]({ headers: token === undefined ? {} : { 'x-ops-token': token }, query, body: {} }, res);
  return res;
}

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

describe('GET /api/ops/alan-sayimi — kapı', () => {
  it('jeton yok / yanlış → 401; ortam değişkeni yok → 503; hiçbir sorgu koşmaz', async () => {
    const h = havuz(k => bosSatir(k));
    expect((await calistir(undefined, baglam(h.pool))).kod).toBe(401);
    expect((await calistir('yanlis', baglam(h.pool))).kod).toBe(401);
    delete process.env.OPS_SUMMARY_TOKEN;
    expect((await calistir('x', baglam(h.pool))).kod).toBe(503);
    expect(h.sorgular).toEqual([]);
  });
  it('sorgu dizesindeki jeton kabul edilmez: 401 ve hiçbir sorgu koşmaz', async () => {
    const h = havuz(k => bosSatir(k));
    const r = await calistir(undefined, baglam(h.pool), { token: JETON });
    expect(r.kod).toBe(401);
    expect(h.sorgular).toEqual([]);
  });
  it('pg havuzu yok → 503', async () => {
    expect((await calistir(JETON, { ...baglam(null), getPgPool: () => null })).kod).toBe(503);
  });
});

describe('GET /api/ops/alan-sayimi — yanıt', () => {
  it('her koleksiyon için TEK sorgu, sıralı; koleksiyon adı parametre olarak gider; özet tüm tabloyu kapsar', async () => {
    const h = havuz(k => bosSatir(k));
    const r = await calistir(JETON, baglam(h.pool));
    expect(r.kod).toBe(200);
    expect(h.sorgular.map(s => s.parametreler[0])).toEqual(KOLEKSIYONLAR);
    const ozet = (r.govde as { ozet: Record<string, unknown> }).ozet;
    expect(ozet).toMatchObject({ koleksiyon: KOLEKSIYONLAR.length, olculen: KOLEKSIYONLAR.length, bos: KOLEKSIYONLAR.length, hatali: [], tamam: true });
  });
  it('sahte havuz fazladan alan döndürse de yanıtta yalnız sayaç anahtarları var (değer, kimlik, kiracı yok)', async () => {
    const h = havuz(k => bosSatir(k, { toplam: 2, id: 'kayit-gizli-1', data: { iban: 'DEGER-GIZLI' }, company_id: 'kiraci-gizli', a0_deger: 'DEGER-GIZLI' }));
    const r = await calistir(JETON, baglam(h.pool));
    const metin = JSON.stringify(r.govde);
    for (const yasak of ['kayit-gizli-1', 'DEGER-GIZLI', 'kiraci-gizli', 'a0_deger', 'company_id']) expect(metin).not.toContain(yasak);
    const bank = (r.govde as { koleksiyonlar: Record<string, { alanlar: Record<string, Record<string, unknown>> }> }).koleksiyonlar.bankAccounts;
    expect(Object.keys(bank).sort()).toEqual(['alanlar', 'etiketsiz', 'toplam', 'uygunsuzSatir']);
    expect(Object.keys(bank.alanlar.iban).sort()).toEqual(
      ['beklenen', 'bos', 'dizi', 'mantiksal', 'metin', 'nesne', 'nul', 'sayi', 'uygunsuz', 'yok', 'zorunlu']);
  });
  it('iki koleksiyon düşünce öbürleri sayılır; `ozet.hatali` ikisini içerir; `tamam: false`; 200', async () => {
    const h = havuz(k => (k === 'checks' || k === 'leads' ? new Error('bağlantı kesildi') : bosSatir(k, { toplam: 1 })));
    const r = await calistir(JETON, baglam(h.pool));
    expect(r.kod).toBe(200);
    const g = r.govde as { koleksiyonlar: Record<string, unknown>; ozet: { hatali: string[]; tamam: boolean; olculen: number } };
    expect(g.koleksiyonlar.checks).toEqual({ hata: true });
    expect(g.koleksiyonlar.leads).toEqual({ hata: true });
    expect(g.koleksiyonlar.orders).toMatchObject({ toplam: 1 });
    expect(g.ozet.hatali).toEqual(['checks', 'leads']);
    expect(g.ozet.tamam).toBe(false);
    expect(g.ozet.olculen).toBe(KOLEKSIYONLAR.length - 2);
  });
  it('sayaç sonlu değilse koleksiyon düşer (bilinmeyen sıfıra çevrilmez)', async () => {
    const h = havuz(k => (k === 'employees' ? bosSatir(k, { toplam: 'x' }) : bosSatir(k)));
    const g = (await calistir(JETON, baglam(h.pool))).govde as { koleksiyonlar: Record<string, unknown>; ozet: { hatali: string[] } };
    expect(g.koleksiyonlar.employees).toEqual({ hata: true });
    expect(g.ozet.hatali).toEqual(['employees']);
  });
  it('hepsi düşünce 500 ve sabit metin', async () => {
    const h = havuz(() => new Error('hepsi gitti'));
    const r = await calistir(JETON, baglam(h.pool));
    expect(r.kod).toBe(500);
    expect(r.govde).toEqual({ success: false, error: 'Ölçüm yapılamadı. Ayrıntı sunucu günlüğünde.' });
    expect(h.sorgular).toHaveLength(KOLEKSIYONLAR.length);
  });
  it('fırlatılan iletideki metin NE yanıtta NE günlükte geçer; günlük koleksiyon adını içerir', async () => {
    const SIR = 'ileti-icindeki-gizli-metin-77';
    const h = havuz(k => (k === 'checks' ? new Error(`relation docs ${SIR} timeout`) : bosSatir(k)));
    const r = await calistir(JETON, baglam(h.pool));
    expect(JSON.stringify(r.govde)).not.toContain(SIR);
    const gunluk: unknown[][] = hataGunlugu.mock.calls;
    expect(JSON.stringify(gunluk)).not.toContain(SIR);
    expect(gunluk.some(a => a.some(x => x === 'checks'))).toBe(true);
    expect(gunluk.some(a => a[0] === '[/api/ops/alan-sayimi]')).toBe(true);
  });
  it('`orders` sayımı: ops jetonu kapılı, yalnız sayaç, satır ve kiracı kimliği dönmez', async () => {
    const h = havuz(k => (k === 'orders' ? bosSatir(k, { toplam: 5, etiketsiz: 1, uygunsuz_satir: 2, a0_yok: 2, a0_uygunsuz: 2, siparis_no: 'SIP-GIZLI', companyId: 'kiraci-gizli' }) : bosSatir(k)));
    expect((await calistir(undefined, baglam(h.pool))).kod).toBe(401);
    expect(h.sorgular).toEqual([]);
    const r = await calistir(JETON, baglam(h.pool));
    const g = r.govde as { koleksiyonlar: Record<string, { toplam: number; alanlar: Record<string, { yok: number }> }> };
    expect(g.koleksiyonlar.orders.toplam).toBe(5);
    expect(g.koleksiyonlar.orders.alanlar.status.yok).toBe(2);
    const metin = JSON.stringify(r.govde);
    expect(metin).not.toContain('SIP-GIZLI');
    expect(metin).not.toContain('kiraci-gizli');
    const orders = h.sorgular.find(s => s.parametreler[0] === 'orders');
    expect(orders?.sql).not.toContain("'orders'");
  });
});
