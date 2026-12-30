/**
 * reportsRoutes.odemeDurumu.test.ts — `GET /api/muhasebe/fatura-odeme-durumu` (şartname «Faturalar: ödeme durumu» § 2.2, OD10–OD11):
 * kapı zinciri, kiracı, 503 / 500 ve yanıt biçimi. Hesabın kendisi saf çekirdekte sınanır (utils/muhasebe/faturaOdemeDurumu.test.ts).
 * Kalıp: reportsRoutes.stokMaliyet.test.ts (sahte Express, işleyici yakalama). Ağ / DB YOK; veriler uydurmadır.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { reportsRoutes, type ReportsRouteCtx } from './reportsRoutes';

type Katman = (req: unknown, res: unknown, next?: () => void) => Promise<void> | void;
const YOL = '/api/muhasebe/fatura-odeme-durumu';

function sahteApp() {
  const zincirler: Record<string, Katman[]> = {};
  const kaydet = (yol: string, ...mw: Katman[]) => { zincirler[yol] = mw; };
  return { zincirler, get: kaydet, post: kaydet, put: kaydet, patch: kaydet, delete: kaydet };
}
const requireAuth: Katman = (_q, _s, n) => n?.();
const requireStaff: Katman = (_q, _s, n) => n?.();
/** `requireCollectionAccess(coll, op)` → o kuralı ADIYLA taşıyan katman. */
const kapi = vi.fn((coll: string, op: 'read') => Object.assign(((_q: unknown, _s: unknown, n?: () => void) => n?.()) as Katman, { kural: `${coll}:${op}` }));

const HAREKETLER: Array<Record<string, unknown>> = [
  { id: 'f1', cha_kod: 'ORNEK-CARI-1', cha_tip: 0, cha_evrak_tip: 63, cha_meblag: 100, cha_tarihi: '2026-01-05T00:00:00' },
  { id: 'f2', cha_kod: 'ORNEK-CARI-1', cha_tip: 0, cha_evrak_tip: 63, cha_meblag: 200, cha_tarihi: '2026-02-05T00:00:00' },
  { id: 't1', cha_kod: 'ORNEK-CARI-1', cha_tip: 1, cha_evrak_tip: 34, cha_meblag: 150, cha_tarihi: '2026-03-05T00:00:00' },
  // Tutarı bilinmeyen satır taşıyan cari: faturasına durum üretilmez.
  { id: 'f3', cha_kod: 'ORNEK-CARI-2', cha_tip: 0, cha_evrak_tip: 63, cha_meblag: null, cha_tarihi: '2026-01-05T00:00:00' },
];
const loadCompanyDocs = vi.fn(async (_coll: string, _cid: string) => HAREKETLER);
let adminDb: unknown = {};
const ctx = (): ReportsRouteCtx => ({
  getAdminDb: () => adminDb as ReturnType<ReportsRouteCtx['getAdminDb']>,
  requireAuth, requireStaff, requireMfaVerified: requireAuth,
  getUserCompanyId: async (uid: string) => `kiraci-${uid}`,
  loadCompanyDocs,
  requireCollectionAccess: kapi as unknown as ReportsRouteCtx['requireCollectionAccess'],
});
function kur() { const app = sahteApp(); reportsRoutes(app as unknown as Parameters<typeof reportsRoutes>[0], ctx()); return app; }
async function cagir(uid = 'u1') {
  const zincir = kur().zincirler[YOL];
  let durum = 200; let govde: Record<string, unknown> = {};
  const res = { status(s: number) { durum = s; return res; }, json(j: Record<string, unknown>) { govde = j; return res; } };
  await zincir[zincir.length - 1]({ query: {}, uid }, res);
  return { durum, govde };
}

beforeEach(() => { adminDb = {}; loadCompanyDocs.mockClear(); kapi.mockClear(); });

describe('GET /api/muhasebe/fatura-odeme-durumu', () => {
  it('kapı zinciri: requireAuth → `mikroCariHareketler` OKUMA → işleyici (başka katman yok)', () => {
    const zincir = kur().zincirler[YOL];
    expect(zincir).toHaveLength(3);
    expect(zincir[0]).toBe(requireAuth);
    expect((zincir[1] as Katman & { kural?: string }).kural).toBe('mikroCariHareketler:read');
    expect(kapi).toHaveBeenCalledWith('mikroCariHareketler', 'read');
  });

  it('yalnız çağıranın kiracısının cari hareketlerini, tek çağrıyla okur', async () => {
    await cagir('ayse');
    expect(loadCompanyDocs.mock.calls).toEqual([['mikroCariHareketler', 'kiraci-ayse']]);
  });

  it('yanıt sözleşmesi: success + durumlar (her girişte yalnız `durum` ve `acik`) + bilinmeyenCari', async () => {
    const { durum, govde } = await cagir();
    expect(durum).toBe(200);
    expect(govde).toStrictEqual({
      success: true,
      durumlar: { f1: { durum: 'odendi', acik: 0 }, f2: { durum: 'kismi', acik: 150 } },
      bilinmeyenCari: 1,
    });
  });

  it('veritabanı yoksa 503 ve hiçbir şey okunmaz', async () => {
    adminDb = null;
    expect(await cagir()).toEqual({ durum: 503, govde: { success: false, error: 'Veritabanı kullanılamıyor.' } });
    expect(loadCompanyDocs).not.toHaveBeenCalled();
  });

  it('okuma düşerse 500 + sabit ileti; ham hata iletisi yanıta konmaz, günlüğe yazılır', async () => {
    const gunluk = vi.spyOn(console, 'error').mockImplementation(() => {});
    loadCompanyDocs.mockRejectedValueOnce(new Error('pg: ornek-ic-hata'));
    expect(await cagir()).toEqual({ durum: 500, govde: { success: false, error: 'Ödeme durumu hesaplanamadı.' } });
    expect(gunluk).toHaveBeenCalledWith('[muhasebe/fatura-odeme-durumu]', 'pg: ornek-ic-hata');
    gunluk.mockRestore();
  });
});
