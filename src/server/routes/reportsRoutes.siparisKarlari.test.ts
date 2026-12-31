/**
 * reportsRoutes.siparisKarlari.test.ts: `GET /api/reports/siparis-karlari` (şartname «siparis-kar» SK3): kapı zinciri, kiracı,
 * okuma sayısı, yanıt sözleşmesi, 503 / 500. Hesap saf çekirdekte sınanır (server/rapor/siparisKarlari.test.ts); gerçek `server.ts`
 * bağlantısı `server/siparisKarlari.zincir.test.ts`. Kalıp: reportsRoutes.satinAlma.test.ts. Veri uydurmadır.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { reportsRoutes, type ReportsRouteCtx } from './reportsRoutes';

type Katman = (req: unknown, res: unknown, next?: () => void) => Promise<void> | void;
const YOL = '/api/reports/siparis-karlari';

function sahteApp() {
  const zincirler: Record<string, Katman[]> = {};
  const kaydet = (yol: string, ...mw: Katman[]) => { zincirler[yol] = mw; };
  return { zincirler, get: kaydet, post: kaydet, put: kaydet, patch: kaydet, delete: kaydet };
}
const gecir = (): Katman => (_q, _s, n) => n?.();
const requireAuth = gecir(), requireStaff = gecir(), requireMfaVerified = gecir();
const kapi = (coll: string, op: 'read'): Katman => Object.assign(gecir(), { kural: `${coll}:${op}` });

const satir = { sth_stok_kod: 'ORNEK-1', sth_normal_iade: 0, sth_miktar: 2, sth_evrakno_seri: 'A', sth_evrakno_sira: 7 };
const VERI: Record<string, Array<Record<string, unknown>>> = {
  inventoryMovements: [
    { ...satir, sth_tarih: '2026-07-01T00:00:00', sth_tip: 0, sth_evraktip: 3, sth_tutar: 1000, sth_vergi: 162, sth_miktar: 10 },
    { ...satir, sth_tarih: '2026-07-02T00:00:00', sth_tip: 1, sth_evraktip: 4, sth_tutar: 800, sth_cari_kodu: 'CARI-GIZLI', sth_Guid: 'GUID-GIZLI' },
  ],
  // Başlık (A-7, gelen, 1.062) alış satırını 900 + 162 olarak doğrular: başlık hakemi çekirdeğe geçer.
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
async function cagir(uid = 'u1') {
  const zincir = kur().zincirler[YOL];
  let durum = 200; let govde: Record<string, unknown> = {};
  const res = { status(s: number) { durum = s; return res; }, json(j: Record<string, unknown>) { govde = j; return res; } };
  await zincir[zincir.length - 1]({ query: {}, uid }, res);
  return { durum, govde };
}

beforeEach(() => { adminDb = {}; loadCompanyDocs.mockClear(); loadCompanyDocs.mockImplementation(async coll => VERI[coll] ?? []); });

describe('GET /api/reports/siparis-karlari', () => {
  it('kapı zinciri: requireAuth → `mikroFaturalar` OKUMA → işleyici', () => {
    const zincir = kur().zincirler[YOL];
    expect(zincir).toHaveLength(3);
    expect(zincir[0]).toBe(requireAuth);
    expect((zincir[1] as Katman & { kural?: string }).kural).toBe('mikroFaturalar:read');
  });

  it('yalnız çağıranın kiracısını okur: iki koleksiyon', async () => {
    await cagir('ayse');
    expect(loadCompanyDocs.mock.calls).toEqual([['inventoryMovements', 'kiraci-ayse'], ['mikroFaturalar', 'kiraci-ayse']]);
  });

  it('yanıt: success + faturalar; başlık hakemi geçer; GUID / cari yok', async () => {
    const { durum, govde } = await cagir();
    expect(durum).toBe(200);
    expect(Object.keys(govde).sort()).toEqual(['faturalar', 'success']);
    expect(govde.faturalar).toMatchObject([{ yil: 2026, seri: 'A', sira: '7', net: 800, maliyet: 180 }]);
    expect(JSON.stringify(govde)).not.toContain('GIZLI');
  });

  it('veritabanı yoksa 503, okuma düşerse 500 (hata metni sızmaz)', async () => {
    adminDb = null;
    expect((await cagir()).durum).toBe(503);
    expect(loadCompanyDocs).not.toHaveBeenCalled();
    adminDb = {};
    loadCompanyDocs.mockImplementation(async () => { throw new Error('gizli-ic-hata'); });
    const sus = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { durum, govde } = await cagir();
    sus.mockRestore();
    expect(durum).toBe(500);
    expect(govde).toEqual({ success: false, error: 'Sipariş kârları hesaplanamadı.' });
  });
});
