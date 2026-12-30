/**
 * reportsRoutes.odemeAyrinti.test.ts — `GET /api/muhasebe/fatura-odeme-ayrinti?fatura=<id>` (şartname «Faturalar — … ödeme kalemi»
 * § 1.2, OK3): kapı zinciri, kiracı, 503 / 400 / 500 ve yanıt biçimi. Hesabın kendisi utils/muhasebe/faturaOdemeDurumu.test.ts'te.
 * Kalıp: reportsRoutes.odemeDurumu.test.ts (sahte Express, işleyici yakalama). Ağ / DB YOK; veriler uydurmadır.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { reportsRoutes, type ReportsRouteCtx } from './reportsRoutes';

type Katman = (req: unknown, res: unknown, next?: () => void) => Promise<void> | void;
const YOL = '/api/muhasebe/fatura-odeme-ayrinti';

function sahteApp() {
  const zincirler: Record<string, Katman[]> = {};
  const kaydet = (yol: string, ...mw: Katman[]) => { zincirler[yol] = mw; };
  return { zincirler, get: kaydet, post: kaydet, put: kaydet, patch: kaydet, delete: kaydet };
}
const requireAuth: Katman = (_q, _s, n) => n?.();
const requireStaff: Katman = (_q, _s, n) => n?.();
const kapi = vi.fn((coll: string, op: 'read') => Object.assign(((_q: unknown, _s: unknown, n?: () => void) => n?.()) as Katman, { kural: `${coll}:${op}` }));

const ortak = { cha_kod: 'ORNEK-CARI-1', companyId: 'kiraci-u1', cha_cari_cins: 0 };
const HAREKETLER: Array<Record<string, unknown>> = [
  { ...ortak, id: 'f1', cha_tip: 0, cha_evrak_tip: 63, cha_cinsi: 6, cha_meblag: 200, cha_tarihi: '2026-01-05T00:00:00', cha_evrakno_seri: 'A', cha_evrakno_sira: 1 },
  { ...ortak, id: 't1', cha_tip: 1, cha_evrak_tip: 34, cha_cinsi: '0', cha_meblag: 150, cha_tarihi: '2026-03-05T00:00:00', cha_evrakno_seri: 'T', cha_evrakno_sira: '7', cha_aciklama: 'Örnek tahsilat' },
  // Cinsi, sıra, seri ve açıklaması olmayan ödeme.
  { ...ortak, id: 't2', cha_tip: 1, cha_evrak_tip: 34, cha_meblag: 10, cha_tarihi: '2026-04-05T00:00:00' },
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
async function cagir(query: Record<string, unknown> = { fatura: 'f1' }, uid = 'u1') {
  const zincir = kur().zincirler[YOL];
  let durum = 200; let govde: Record<string, unknown> = {};
  const res = { status(s: number) { durum = s; return res; }, json(j: Record<string, unknown>) { govde = j; return res; } };
  await zincir[zincir.length - 1]({ query, uid }, res);
  return { durum, govde };
}

beforeEach(() => { adminDb = {}; loadCompanyDocs.mockClear(); kapi.mockClear(); });

describe('GET /api/muhasebe/fatura-odeme-ayrinti', () => {
  it('kapı zinciri: requireAuth → `mikroCariHareketler` OKUMA → işleyici (başka katman yok)', () => {
    const zincir = kur().zincirler[YOL];
    expect(zincir).toHaveLength(3);
    expect(zincir[0]).toBe(requireAuth);
    expect((zincir[1] as Katman & { kural?: string }).kural).toBe('mikroCariHareketler:read');
  });

  it('yalnız çağıranın kiracısının cari hareketlerini, tek çağrıyla okur', async () => {
    await cagir({ fatura: 'f1' }, 'ayse');
    expect(loadCompanyDocs.mock.calls).toEqual([['mikroCariHareketler', 'kiraci-ayse']]);
  });

  it('yanıt: durum + tutarlar + kalemler; her kalemde YALNIZ yedi alan (cari kodu, kiracı, ham belge yok)', async () => {
    const { durum, govde } = await cagir();
    expect(durum).toBe(200);
    expect(govde).toStrictEqual({
      success: true, bulundu: true, durum: 'kismi', tutar: 200, acik: 40, odenen: 160,
      kalemler: [
        { tarih: '2026-03-05', evrakTip: 34, cinsi: 0, seri: 'T', sira: 7, aciklama: 'Örnek tahsilat', tutar: 150 },
        { tarih: '2026-04-05', evrakTip: 34, cinsi: null, seri: '', sira: null, aciklama: '', tutar: 10 },
      ],
    });
  });

  it.each(['yok', 't1'])('bulunamayan ya da fatura olmayan kimlik (%s) → yalnız `bulundu: false`', async (fatura) => {
    expect(await cagir({ fatura })).toStrictEqual({ durum: 200, govde: { success: true, bulundu: false } });
  });

  it.each([
    ['yok', {}],
    ['boş', { fatura: '' }],
    ['yinelenen (dizi)', { fatura: ['f1', 'f1'] }],
    ['nesne', { fatura: { a: 'f1' } }],
  ])('`fatura` %s → 400 ve hiçbir şey okunmaz', async (_ad, query) => {
    expect(await cagir(query)).toStrictEqual({ durum: 400, govde: { success: false, error: 'Fatura kimliği gerekli.' } });
    expect(loadCompanyDocs).not.toHaveBeenCalled();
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
    expect(gunluk).toHaveBeenCalledWith('[muhasebe/fatura-odeme-ayrinti]', 'pg: ornek-ic-hata');
    gunluk.mockRestore();
  });
});
