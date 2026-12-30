/**
 * reportsRoutes.satinAlma.test.ts: `GET /api/reports/satin-alma-harcamasi` (şartname HU1): kapı zinciri, `aylar` doğrulaması,
 * kiracı, okuma sayısı, yanıt sözleşmesi, 503 / 500. Hesap saf çekirdekte sınanır (server/rapor/satinAlmaHarcamasi.test.ts); gerçek
 * `server.ts` bağlantısı `server/satinAlmaHarcamasi.zincir.test.ts`. Kalıp: reportsRoutes.stokMaliyet.test.ts. Veri uydurmadır.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { reportsRoutes, type ReportsRouteCtx } from './reportsRoutes';

type Katman = (req: unknown, res: unknown, next?: () => void) => Promise<void> | void;
const YOL = '/api/reports/satin-alma-harcamasi';

function sahteApp() {
  const zincirler: Record<string, Katman[]> = {};
  const kaydet = (yol: string, ...mw: Katman[]) => { zincirler[yol] = mw; };
  return { zincirler, get: kaydet, post: kaydet, put: kaydet, patch: kaydet, delete: kaydet };
}
const gecir = (): Katman => (_q, _s, n) => n?.();
const requireAuth = gecir(), requireStaff = gecir(), requireMfaVerified = gecir();
const kapilar: Array<{ kural: string; katman: Katman }> = [];
const kapi = (coll: string, op: 'read'): Katman => { const katman = gecir(); kapilar.push({ kural: `${coll}:${op}`, katman }); return katman; };

const VERI: Record<string, Array<Record<string, unknown>>> = {
  inventory: [{ id: 'k1', sku: 'ORNEK-1', category: 'Boya' }],
  inventoryMovements: [
    { sth_stok_kod: 'ORNEK-1', sth_tarih: '2026-07-01T00:00:00', sth_tip: 0, sth_evraktip: 3, sth_normal_iade: 0, sth_miktar: 10, sth_tutar: 1000, sth_vergi: 162,
      sth_evrakno_seri: 'A', sth_evrakno_sira: 7, sth_cari_kodu: 'CARI-GIZLI' },
  ],
  mikroFaturalar: [{ cha_evrakno_seri: 'A', cha_evrakno_sira: 7, cha_tip: 1, cha_meblag: 1062 }],
};
const loadCompanyDocs = vi.fn(async (coll: string, _cid: string) => VERI[coll] ?? []);
let adminDb: unknown = {};
function kur() {
  const app = sahteApp();
  const C: ReportsRouteCtx = {
    getAdminDb: () => adminDb as ReturnType<ReportsRouteCtx['getAdminDb']>,
    requireAuth, requireStaff, requireMfaVerified,
    getUserCompanyId: async (uid: string) => `kiraci-${uid}`,
    loadCompanyDocs,
    requireCollectionAccess: kapi as unknown as ReportsRouteCtx['requireCollectionAccess'],
  };
  reportsRoutes(app as unknown as Parameters<typeof reportsRoutes>[0], C);
  return app;
}
async function cagir(query: Record<string, unknown>, uid = 'u1') {
  const zincir = kur().zincirler[YOL];
  let durum = 200; let govde: Record<string, unknown> = {};
  const res = { status(s: number) { durum = s; return res; }, json(j: Record<string, unknown>) { govde = j; return res; } };
  await zincir[zincir.length - 1]({ query, uid }, res);
  return { durum, govde };
}

beforeEach(() => { adminDb = {}; kapilar.length = 0; loadCompanyDocs.mockClear(); loadCompanyDocs.mockImplementation(async coll => VERI[coll] ?? []); });

describe('GET /api/reports/satin-alma-harcamasi', () => {
  it('kapı zinciri tam olarak requireAuth → requireMfaVerified → `purchaseBudgets` OKUMA → işleyici', () => {
    const zincir = kur().zincirler[YOL];
    const okuma = kapilar.filter(k => k.kural === 'purchaseBudgets:read');
    expect(okuma).toHaveLength(1);
    expect(zincir).toHaveLength(4);
    expect(zincir[0]).toBe(requireAuth);
    expect(zincir[1]).toBe(requireMfaVerified);
    expect(zincir[2]).toBe(okuma[0].katman);
  });

  it('üç koleksiyon, istek başına BİR kez, çağıranın kiracısıyla (ay sayısı okumayı çoğaltmaz)', async () => {
    await cagir({ aylar: '2026-07,2026-08,2026-09' }, 'ayse');
    expect(loadCompanyDocs.mock.calls.map(c => c[0]).sort()).toEqual(['inventory', 'inventoryMovements', 'mikroFaturalar']);
    expect(loadCompanyDocs.mock.calls.map(c => c[1])).toEqual(['kiraci-ayse', 'kiraci-ayse', 'kiraci-ayse']);
  });

  it('yanıt sözleşmesi: success + gunuOkunamayanSatir + aylar; başlık hakemi çekirdeğe geçer; stok kodu ve cari yok', async () => {
    const { durum, govde } = await cagir({ aylar: '2026-07' });
    expect(durum).toBe(200);
    expect(govde).toEqual({
      success: true, gunuOkunamayanSatir: 0,
      aylar: [{ ay: '2026-07', kategoriler: [{ kategori: 'Boya', tutar: 900 }], kategorisiz: { tutar: 0, stokKodu: 0 }, netiBilinmeyenSatir: 0, faturasizGirisSatiri: 0 }],
    });
    expect(JSON.stringify(govde)).not.toMatch(/ORNEK-1|CARI-GIZLI/);
  });

  it('aynı kodlu kartlarda çağıranın kiracısına etiketli kart önce gelir (çekirdeğe AYNI `cid` geçer)', async () => {
    loadCompanyDocs.mockImplementation(async coll => (coll === 'inventory'
      ? [{ id: 'a', sku: 'ORNEK-1', category: 'Etiketsiz' }, { id: 'z', sku: 'ORNEK-1', category: 'Kendi', companyId: 'kiraci-u1' }]
      : VERI[coll] ?? []));
    const { govde } = await cagir({ aylar: '2026-07' });
    expect((govde.aylar as Array<{ kategoriler: unknown }>)[0].kategoriler).toEqual([{ kategori: 'Kendi', tutar: 900 }]);
  });

  it('24 ay kabul edilir', async () => {
    const aylar = Array.from({ length: 24 }, (_, i) => `${2025 + Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}`);
    const { durum, govde } = await cagir({ aylar: aylar.join(',') });
    expect(durum).toBe(200);
    expect((govde.aylar as Array<{ ay: string }>).map(a => a.ay)).toEqual(aylar);
  });

  it.each<[string, Record<string, unknown>]>([
    ['parametre yok', {}],
    ['boş', { aylar: '' }],
    ['13. ay', { aylar: '2026-13' }],
    ['00. ay', { aylar: '2026-00' }],
    ['gün taşıyan', { aylar: '2026-07-01' }],
    ['boş parça', { aylar: '2026-07,' }],
    ['boşluklu', { aylar: '2026-07, 2026-08' }],
    ['tekrar', { aylar: '2026-07,2026-07' }],
    ['25 ay', { aylar: Array.from({ length: 25 }, (_, i) => `${2024 + Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}`).join(',') }],
    ['dizi parametre', { aylar: ['2026-07', '2026-08'] }],
  ])('400: %s; hiçbir koleksiyon okunmaz', async (_ad, query) => {
    const { durum, govde } = await cagir(query);
    expect(durum).toBe(400);
    expect(govde.success).toBe(false);
    expect(loadCompanyDocs).not.toHaveBeenCalled();
  });

  it('503: veritabanı yoksa', async () => {
    adminDb = null;
    const { durum } = await cagir({ aylar: '2026-07' });
    expect(durum).toBe(503);
    expect(loadCompanyDocs).not.toHaveBeenCalled();
  });

  it('500: genel ileti; iç hata iletisi dönmez', async () => {
    const gunluk = vi.spyOn(console, 'error').mockImplementation(() => {});
    loadCompanyDocs.mockImplementation(async () => { throw new Error('ic-ayrinti-sizmamali'); });
    const { durum, govde } = await cagir({ aylar: '2026-07' });
    expect(durum).toBe(500);
    expect(govde).toEqual({ success: false, error: 'Satın alma harcaması hesaplanamadı.' });
    gunluk.mockRestore();
  });
});
