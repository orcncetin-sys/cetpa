/**
 * reportsRoutes.masrafKdv.test.ts: `GET /api/reports/masraf-kdv` (şartname «masraf-kdv» MK3): kapı zinciri, dönem doğrulaması,
 * kiracı, okuma sayısı, yanıt sözleşmesi, 503 / 500. Hesap saf çekirdekte sınanır (server/rapor/masrafKdv.test.ts); gerçek
 * `server.ts` bağlantısı `server/masrafKdv.zincir.test.ts`. Kalıp: reportsRoutes.satinAlma.test.ts. Veri uydurmadır.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { reportsRoutes, type ReportsRouteCtx } from './reportsRoutes';

type Katman = (req: unknown, res: unknown, next?: () => void) => Promise<void> | void;
const YOL = '/api/reports/masraf-kdv';

function sahteApp() {
  const zincirler: Record<string, Katman[]> = {};
  const kaydet = (yol: string, ...mw: Katman[]) => { zincirler[yol] = mw; };
  return { zincirler, get: kaydet, post: kaydet, put: kaydet, patch: kaydet, delete: kaydet };
}
const gecir = (): Katman => (_q, _s, n) => n?.();
const requireAuth = gecir(), requireStaff = gecir(), requireMfaVerified = gecir();
const kapilar: Array<{ kural: string; katman: Katman }> = [];
const kapi = (coll: string, op: 'read'): Katman => { const katman = gecir(); kapilar.push({ kural: `${coll}:${op}`, katman }); return katman; };

const satir = {
  cha_evrak_tip: 0, cha_cinsi: 8, cha_tip: 1, cha_tarihi: '2026-07-10T00:00:00', cha_kasa_hizmet: 5, cha_kasa_hizkod: 'ORNEK-KART',
  cha_kdv_toplam: 20, cha_kod: 'CARI-GIZLI', cha_belge_no: 'BELGE-GIZLI', cha_aciklama: 'UNVAN-GIZLI', cha_evrakno_seri: 'SERI-GIZLI',
};
const VERI: Record<string, Array<Record<string, unknown>>> = {
  mikroCariHareketler: [satir, { ...satir, cha_cinsi: 6 }, { id: 'evrak-tipsiz' }],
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
const DONEM = { yil: '2026', ay: '7' };

beforeEach(() => { adminDb = {}; kapilar.length = 0; loadCompanyDocs.mockClear(); loadCompanyDocs.mockImplementation(async coll => VERI[coll] ?? []); });

describe('GET /api/reports/masraf-kdv', () => {
  it('kapı zinciri tam olarak requireAuth → requireMfaVerified → `mikroCariHareketler` OKUMA → işleyici', () => {
    const zincir = kur().zincirler[YOL];
    expect(zincir).toHaveLength(4);
    expect(zincir[0]).toBe(requireAuth);
    expect(zincir[1]).toBe(requireMfaVerified);
    const kapiKaydi = kapilar.find(k => k.katman === zincir[2]);
    expect(kapiKaydi?.kural).toBe('mikroCariHareketler:read');
  });

  it('yalnız `mikroCariHareketler`, bir kez, çağıranın kiracısıyla okunur', async () => {
    await cagir(DONEM, 'ayse');
    expect(loadCompanyDocs.mock.calls).toEqual([['mikroCariHareketler', 'kiraci-ayse']]);
  });

  it('yanıt sözleşmesi; cari kodu, unvan, belge no ve açıklama dönmez', async () => {
    const { durum, govde } = await cagir(DONEM);
    expect(durum).toBe(200);
    expect(govde).toEqual({
      success: true, kdv: { toplam: 20, bilinen: 1, bilinmeyen: 0 }, adet: 1, alanYok: 0, tarihsiz: 0,
      kirilim: [{ tur: 5, kod: 'ORNEK-KART', adet: 1, kdv: { toplam: 20, bilinen: 1, bilinmeyen: 0 } }],
      ayna: { cariHareketSayisi: 2 },
    });
    expect(JSON.stringify(govde)).not.toMatch(/GIZLI/);
  });

  it('boş aynada sayım 0', async () => {
    loadCompanyDocs.mockImplementation(async () => []);
    const { govde } = await cagir(DONEM);
    expect(govde.ayna).toEqual({ cariHareketSayisi: 0 });
    expect(govde.adet).toBe(0);
  });

  it.each<[string, Record<string, unknown>]>([
    ['parametre yok', {}],
    ['yıl yok', { ay: '7' }],
    ['ay yok', { yil: '2026' }],
    ['ay 0', { yil: '2026', ay: '0' }],
    ['ay 13', { yil: '2026', ay: '13' }],
    ['ondalık ay', { yil: '2026', ay: '7.5' }],
    ['boş ay', { yil: '2026', ay: '' }],
    ['yıl 1999', { yil: '1999', ay: '7' }],
    ['gelecek yıl', { yil: String(new Date().getFullYear() + 1), ay: '1' }],
    ['üslü yazım', { yil: '2e3', ay: '7' }],
    ['dizi parametre', { yil: ['2026'], ay: '7' }],
  ])('400: %s; hiçbir koleksiyon okunmaz', async (_ad, query) => {
    const { durum, govde } = await cagir(query);
    expect(durum).toBe(400);
    expect(govde.success).toBe(false);
    expect(loadCompanyDocs).not.toHaveBeenCalled();
  });

  it('503: veritabanı yoksa', async () => {
    adminDb = null;
    const { durum, govde } = await cagir(DONEM);
    expect(durum).toBe(503);
    expect(govde).toEqual({ success: false, error: 'Veritabanı kullanılamıyor.' });
    expect(loadCompanyDocs).not.toHaveBeenCalled();
  });

  it('500: sabit ileti; iç hata iletisi dönmez', async () => {
    const gunluk = vi.spyOn(console, 'error').mockImplementation(() => {});
    loadCompanyDocs.mockImplementation(async () => { throw new Error('ic-ayrinti-sizmamali'); });
    const { durum, govde } = await cagir(DONEM);
    expect(durum).toBe(500);
    expect(govde).toEqual({ success: false, error: 'Masraf faturalarının KDV\'si hesaplanamadı.' });
    gunluk.mockRestore();
  });
});
