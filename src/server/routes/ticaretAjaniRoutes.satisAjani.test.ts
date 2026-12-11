// @vitest-environment node
/**
 * ticaretAjaniRoutes.satisAjani.test.ts — O4-C2 (onarım turu 4): Satış Ajanı satış geçmişini `inventoryMovements`'tan (gece inen
 * hareketler, kiracı süzgeçli) okur; `mikro_stok_hareketleri` aynası (canlıda boş, kiracı kolonu yok) KULLANILMAZ. ÖNCE YAZILDI.
 *
 * Sahte olan yalnız süreç dışına çıkanlar: yapay zekâ istemcisi (girdiyi yakalar, hiçbir yere gitmez) ve doküman okuyucusu.
 * Rota GERÇEK `ticaretAjaniRoutes` (kayıt + gövde); PG havuzu BİLEREK `null` — rota artık aynaya dokunmaz.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { Express, Request, Response } from 'express';
import { ticaretAjaniRoutes, type TicaretAjaniCtx } from './ticaretAjaniRoutes';

type Hareket = Record<string, unknown>;
const satis = (sku: string, cari: string, miktar: number, tarih: string): Hareket =>
  ({ sth_stok_kod: sku, sth_cari_kodu: cari, sth_miktar: miktar, sth_tarih: tarih, sth_evraktip: 4, sth_tip: 1, sth_normal_iade: 0 });
const satisIadesi = (sku: string, cari: string, miktar: number, tarih: string): Hareket =>
  ({ sth_stok_kod: sku, sth_cari_kodu: cari, sth_miktar: miktar, sth_tarih: tarih, sth_evraktip: 3, sth_tip: 0, sth_normal_iade: 1 });
const alisIadesi = (sku: string, cari: string, miktar: number, tarih: string): Hareket =>
  ({ sth_stok_kod: sku, sth_cari_kodu: cari, sth_miktar: miktar, sth_tarih: tarih, sth_evraktip: 4, sth_tip: 1, sth_normal_iade: 1 });

const KIRACI = 'KIRACI-A';
const BASKA = 'KIRACI-B';
const hareketler: Record<string, Hareket[]> = {
  [KIRACI]: [
    satis('A1', 'C1', 10, '2026-11-01'), satis('A1', 'C1', 5, '2026-11-10'), satisIadesi('A1', 'C1', 3, '2026-11-12'),
    alisIadesi('A1', 'C1', 2, '2026-11-15'),                                     // aynı ürünün alış iadesi: net satışı DÜŞÜRMEZ, son tarihi de değiştirmez
    alisIadesi('A2', 'C1', 100, '2026-11-11'),                                   // alış iadesi: SATIŞ değil (eski sorgu evraktip=4 diye sayardı)
    { ...satis('A3', 'C1', 7, '2026-11-02'), sth_normal_iade: undefined },       // sınıflandırılamayan: sayılmaz
    satis('A5', 'C1', 4, '2026-11-03'), satisIadesi('A5', 'C1', 4, '2026-11-04'),  // net 0: listeye girmez
    satis('A4', 'C2', 50, '2026-11-09'),                                          // başka cari
  ],
  [BASKA]: [satis('A1', 'C1', 999, '2026-11-20'), satis('B9', 'C1', 8, '2026-11-21')],   // başka KİRACI, aynı cari kodu
};
const envanter: Record<string, Hareket[]> = {
  [KIRACI]: ['A1', 'A2', 'A3', 'A4', 'A5'].map((sku, i) => ({ sku, name: `Ürün ${sku}`, stockLevel: i + 1 })),
};

let gonderilen: Array<Record<string, unknown>> = [];
let handler!: (req: Request, res: Response) => Promise<unknown>;
let gemini = 0;

function ctxKur(): TicaretAjaniCtx {
  return {
    requireAuth: (_q: unknown, _s: unknown, n: () => void) => n(),
    requireMfaVerified: (_q: unknown, _s: unknown, n: () => void) => n(),
    requireCollectionAccess: () => (_q, _s, n) => n(),
    reqCompanyId: async () => KIRACI,
    reqActor: () => ({ uid: 'u1', email: 'u@x.test' }),
    writeAuditLog: vi.fn(async () => undefined),
    loadCompanyDocs: vi.fn(async (coll: string, cid: string) =>
      (coll === 'inventoryMovements' ? hareketler[cid] : coll === 'inventory' ? envanter[cid] : undefined) ?? []),
    getPgPool: () => null,                      // ayna YOK: rota PG'ye bağımlı kalmamalı
    resolveGeminiModel: () => 'sahte-model',
    resolveGeminiClient: async () => ({
      models: {
        generateContent: async (a: { contents: string }) => {
          gemini++;
          gonderilen.push(JSON.parse(a.contents.split('GİRDİ (JSON):\n')[1]));
          return { text: JSON.stringify({ ozet: 'özet', oneriler: [{ sku: 'A1', oneriTipi: 'yeniden-siparis', onerilenMiktar: 2, gerekce: 'g' }], riskNotlari: [] }) };
        },
      },
    }) as never,
  };
}

function yanitSahtesi() {
  const y = { kod: 200, govde: undefined as unknown,
    status(n: number) { y.kod = n; return y; }, json(b: unknown) { y.govde = b; return y; } };
  return y;
}
async function cagir(cariKod: string) {
  const y = yanitSahtesi();
  await handler({ body: { cariKod } } as Request, y as unknown as Response);
  return y;
}

beforeEach(() => {
  gonderilen = []; gemini = 0;
  vi.stubEnv('ANTHROPIC_API_KEY', '');
  const kayit: Record<string, (...a: never[]) => unknown> = {};
  const app = { post: (yol: string, ...mw: Array<(...a: never[]) => unknown>) => { kayit[yol] = mw[mw.length - 1]; } };
  ticaretAjaniRoutes(app as unknown as Express, ctxKur());
  handler = kayit['/api/ai/satis-ajani'] as typeof handler;
});
afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); });

describe('O4-C2 · Satış Ajanı kaynağı inventoryMovements', () => {
  it('ajan girdisi yalnız çağıran kiracının NET satışı: satış toplanır, satış iadesi düşer; alış iadesi / sınıflandırılamayan / başka cari / başka kiracı / net 0 yok', async () => {
    const y = await cagir('C1');
    expect(y.kod).toBe(200);
    expect(gemini).toBe(1);
    const girdi = gonderilen[0];
    expect(girdi.musteriSatisGecmisi).toEqual([{ sku: 'A1', urun: 'Ürün A1', toplamMiktar: 12, sonAlim: '2026-11-10', guncelStok: 1 }]);
    // Çapraz satış havuzu: bu carinin almadığı, stokta olan ürünler (A1 hariç); alınmayanlar kataloğa göre.
    expect((girdi.stoktaOlanDigerUrunler as Array<{ sku: string }>).map(u => u.sku)).toEqual(['A2', 'A3', 'A4', 'A5']);
    expect(JSON.stringify(girdi)).not.toContain('B9');
    expect(JSON.stringify(girdi)).not.toContain('999');
  });

  it('yapay zekâya giden alan KÜMESİ ve yanıt biçimi değişmedi', async () => {
    const y = await cagir('C1');
    expect(Object.keys(gonderilen[0]).sort()).toEqual(['gorev', 'musteriSatisGecmisi', 'stoktaOlanDigerUrunler']);
    expect(Object.keys((gonderilen[0].musteriSatisGecmisi as object[])[0]).sort()).toEqual(['guncelStok', 'sku', 'sonAlim', 'toplamMiktar', 'urun']);
    expect(y.govde).toMatchObject({ success: true, saglayici: 'gemini', ozet: 'özet', riskNotlari: [], elenenOneri: 0 });
    expect(Object.keys(y.govde as object).sort()).toEqual(['elenenOneri', 'oneriler', 'ozet', 'riskNotlari', 'saglayici', 'success']);
  });

  it('hareket yoksa bugünkü «bulunamadı» yanıtı; model ÇAĞRILMAZ', async () => {
    const y = await cagir('YOK');
    expect(y.govde).toEqual({ success: true, bos: true,
      mesaj: 'Bu cari için Mikro satış hareketi bulunamadı — öneri üretmek için geçmiş veri gerekli ("Stok Hareketleri" çekilmiş mi?).' });
    expect(gemini).toBe(0);
  });

  it('yalnız alış iadesi / sınıflandırılamayan satırı olan cari de «bulunamadı» (sahte satış geçmişi yok)', async () => {
    hareketler[KIRACI].push(alisIadesi('Z1', 'C9', 5, '2026-11-01'));
    const y = await cagir('C9');
    expect((y.govde as { bos?: boolean }).bos).toBe(true);
    expect(gemini).toBe(0);
    hareketler[KIRACI].pop();
  });

  it('başka kiracının satırı o kiracının kullanıcısına gitmez, kendi kiracısında görünür (aynı cari kodu)', async () => {
    const ctx = ctxKur(); ctx.reqCompanyId = async () => BASKA;
    const kayit: Record<string, (...a: never[]) => unknown> = {};
    ticaretAjaniRoutes({ post: (yol: string, ...mw: Array<(...a: never[]) => unknown>) => { kayit[yol] = mw[mw.length - 1]; } } as unknown as Express, ctx);
    const y = yanitSahtesi();
    await (kayit['/api/ai/satis-ajani'] as typeof handler)({ body: { cariKod: 'C1' } } as Request, y as unknown as Response);
    // BASKA kiracının kataloğu yok → SKU'lar katalogda olmasa da geçmiş ÖZETİ B kiracısının satırlarından kurulur.
    expect((gonderilen[0].musteriSatisGecmisi as Array<{ sku: string; toplamMiktar: number }>).map(g => [g.sku, g.toplamMiktar]).sort())
      .toEqual([['A1', 999], ['B9', 8]]);
  });
});
