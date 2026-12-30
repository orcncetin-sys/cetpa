/**
 * reportsRoutes.stokMaliyet.test.ts — `GET /api/reports/stok-maliyet-dokumu` (08.12.2026): kapı zinciri, kiracı, yıl seçimi,
 * depo adları ve yanıt sözleşmesi. Hesabın kendisi saf çekirdekte sınanır (server/rapor/stokMaliyetDokumu.test.ts).
 * Kalıp: reportsRoutes.stokFiyat.test.ts (sahte Express, işleyici yakalama). Ağ / DB YOK.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { reportsRoutes, type ReportsRouteCtx } from './reportsRoutes';

type Katman = (req: unknown, res: unknown, next?: () => void) => Promise<void> | void;
const YOL = '/api/reports/stok-maliyet-dokumu';

function sahteApp() {
  const zincirler: Record<string, Katman[]> = {};
  const kaydet = (yol: string, ...mw: Katman[]) => { zincirler[yol] = mw; };
  return { zincirler, get: kaydet, post: kaydet, put: kaydet, patch: kaydet, delete: kaydet };
}
const requireAuth: Katman = (_q, _s, n) => n?.();
const requireStaff: Katman = (_q, _s, n) => n?.();
/** `requireCollectionAccess(coll, op)` → o kuralı ADIYLA taşıyan katman (zincirde hangisinin durduğu görülsün). */
const kapi = vi.fn((coll: string, op: 'read') => Object.assign(((_q: unknown, _s: unknown, n?: () => void) => n?.()) as Katman, { kural: `${coll}:${op}` }));

const VERI: Record<string, Array<Record<string, unknown>>> = {
  inventory: [
    { sku: 'VITRA-1', name: 'Vitra Klozet', unit: 'ADET', category: 'Vitrifiye', stockLevel: 30, costPrice: 120, mikroMaliyet: 120 },
    { sku: 'HAKEM-1', name: 'Başlıkla hakemlenen', stockLevel: 10 },
  ],
  warehouseItems: [{ sku: 'VITRA-1', depoBreakdown: { '2': 30 } }],
  inventoryMovements: [
    { sth_stok_kod: 'VITRA-1', sth_tarih: '2026-02-10T00:00:00', sth_tip: 0, sth_evraktip: 3, sth_normal_iade: 0, sth_miktar: 40, sth_tutar: 4800, sth_iskonto1: 800 },
    { sth_stok_kod: 'VITRA-1', sth_tarih: '2025-02-10T00:00:00', sth_tip: 1, sth_evraktip: 4, sth_normal_iade: 0, sth_miktar: 3, sth_tutar: 600 },
    // Satırın KDV'si tek başına «fatura altı iskonto» der (net 900); başlık (A-7, 1.180) satırı tutuyor → iskonto YOK, net 1.000.
    { sth_stok_kod: 'HAKEM-1', sth_tarih: '2026-04-01T00:00:00', sth_tip: 0, sth_evraktip: 3, sth_normal_iade: 0, sth_miktar: 10, sth_tutar: 1000, sth_vergi: 180,
      sth_evrakno_seri: 'A', sth_evrakno_sira: 7 },
  ],
  warehouses: [{ name: 'MERKEZ', depoNo: 2 }, { name: '', depoNo: 3 }, { name: 'Numarasız' }],
  mikroFaturalar: [{ cha_evrakno_seri: 'A', cha_evrakno_sira: 7, cha_tip: 1, cha_meblag: 1180 }],
};
const loadCompanyDocs = vi.fn(async (coll: string, _cid: string) => VERI[coll] ?? []);
let adminDb: unknown = {};
const ctx = (): ReportsRouteCtx => ({
  getAdminDb: () => adminDb as ReturnType<ReportsRouteCtx['getAdminDb']>,
  requireAuth, requireStaff, requireMfaVerified: requireAuth,
  getUserCompanyId: async (uid: string) => `kiraci-${uid}`,
  loadCompanyDocs,
  requireCollectionAccess: kapi as unknown as ReportsRouteCtx['requireCollectionAccess'],
});
function kur() { const app = sahteApp(); reportsRoutes(app as unknown as Parameters<typeof reportsRoutes>[0], ctx()); return app; }
async function cagir(query: Record<string, string> = {}, uid = 'u1') {
  const app = kur();
  const zincir = app.zincirler[YOL];
  let durum = 200; let govde: Record<string, unknown> = {};
  const res = { status(s: number) { durum = s; return res; }, json(j: Record<string, unknown>) { govde = j; return res; } };
  await zincir[zincir.length - 1]({ query, uid }, res);
  return { durum, govde };
}

beforeEach(() => { adminDb = {}; loadCompanyDocs.mockClear(); kapi.mockClear(); vi.useFakeTimers({ now: new Date('2026-12-08T09:00:00.000Z') }); });
afterEach(() => { vi.useRealTimers(); });

describe('GET /api/reports/stok-maliyet-dokumu', () => {
  it('kapı zinciri: requireAuth → `mikroFaturalar` OKUMA → işleyici (başka katman yok; requireStaff tek başına yetmezdi)', () => {
    const zincir = kur().zincirler[YOL];
    expect(zincir).toHaveLength(3);
    expect(zincir[0]).toBe(requireAuth);
    expect((zincir[1] as Katman & { kural?: string }).kural).toBe('mikroFaturalar:read');
    expect(kapi).toHaveBeenCalledWith('mikroFaturalar', 'read');
  });

  it('yalnız çağıranın kiracısını okur: beş koleksiyon (başlıklar dâhil), hepsi aynı kiracı kimliğiyle; başka koleksiyon okunmaz', async () => {
    await cagir({}, 'ayse');
    expect(loadCompanyDocs.mock.calls.map(c => c[0]).sort()).toEqual(['inventory', 'inventoryMovements', 'mikroFaturalar', 'warehouseItems', 'warehouses']);
    expect(new Set(loadCompanyDocs.mock.calls.map(c => c[1]))).toEqual(new Set(['kiraci-ayse']));
  });

  it('yanıt sözleşmesi: success + satirlar + depolar + bilgi; depo adı `warehouses`tan, yıl varsayılanı bu yıl', async () => {
    const { durum, govde } = await cagir();
    expect(durum).toBe(200);
    expect(govde.success).toBe(true);
    expect(govde.depolar).toEqual([{ no: '2', ad: 'MERKEZ' }]);
    expect(govde.satirlar).toEqual([
      expect.objectContaining({ kod: 'HAKEM-1' }),
      expect.objectContaining({
        kod: 'VITRA-1', miktar: 30, depoMiktarlari: { '2': 30 }, birimMaliyet: 120, maliyetKaynagi: 'mikro-maliyet-listesi', stokDegeri: 3600,
        alisMiktari: 40, alisTutari: 4000, satisMiktari: 0, satisTutari: 0, donemBasiMiktar: -10,
      }),
    ]);
    expect(govde.bilgi).toMatchObject({ yil: 2026, okumaZamani: '2026-12-08T09:00:00.000Z', yilIciHareket: 2, hareketSayisi: 3, kaliciUyariSayisi: 3 });
  });

  it('SK1: `mikroFaturalar` başlıkları çekirdeğe HAKEM olarak geçer (başlıksız 900 olurdu, başlık satırı tutuyor → 1.000)', async () => {
    const satirlar = (await cagir()).govde.satirlar as Array<Record<string, unknown>>;
    expect(satirlar.find(s => s.kod === 'HAKEM-1')).toMatchObject({ alisMiktari: 10, alisTutari: 1000, sonAlisFiyati: 100 });
    // İptal başlık hakem OLAMAZ: satır kendi KDV'sinden çözülür (900).
    VERI.mikroFaturalar[0].cha_iptal = 1;
    try {
      const iptalli = (await cagir()).govde.satirlar as Array<Record<string, unknown>>;
      expect(iptalli.find(s => s.kod === 'HAKEM-1')).toMatchObject({ alisTutari: 900, sonAlisFiyati: 90 });
    } finally { delete VERI.mikroFaturalar[0].cha_iptal; }
  });

  it('?yil: geçerli geçmiş yıl kullanılır (dönem başı sonraki yılın hareketini de geri sarar); gelecek yıl, metin ve kesirli değer bu yıla düşer', async () => {
    const g = (await cagir({ yil: '2025' })).govde;
    expect(g.bilgi).toMatchObject({ yil: 2025, yilIciHareket: 1, satis: { miktar: 3, tutar: 600 } });
    // SK5: 30 − 40 (2026 alışı) + 3 (2025 satışı) = −7; eskiden 2026 alışı düşülmüyor, 33 dönüyordu.
    expect((g.satirlar as Array<Record<string, unknown>>).find(s => s.kod === 'VITRA-1')).toMatchObject({ donemBasiMiktar: -7, alisMiktari: 0, satisMiktari: 3, miktar: 30 });
    for (const yil of ['2027', 'abc', '2025.5', '1999', '']) expect((await cagir({ yil })).govde.bilgi, yil).toMatchObject({ yil: 2026 });
  });

  it('veritabanı yoksa 503, okuma düşerse 500; ikisinde de iç hata metni yanıta sızmaz', async () => {
    adminDb = null;
    expect(await cagir()).toEqual({ durum: 503, govde: { success: false, error: 'Veritabanı kullanılamıyor.' } });
    adminDb = {};
    const sus = vi.spyOn(console, 'error').mockImplementation(() => {});
    loadCompanyDocs.mockRejectedValueOnce(new Error('pg: bağlantı koptu 10.0.0.5'));
    expect(await cagir()).toEqual({ durum: 500, govde: { success: false, error: 'Stok maliyet dökümü üretilemedi.' } });
    sus.mockRestore();
  });
});
