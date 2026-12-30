// @vitest-environment node
/**
 * reportsRoutes.ozet.test.ts — `GET /api/reports/summary` cirosu kaynaksız MF'yi (Mikro'da satış faturası olmayan, sunucunun
 * işaretlediği MF siparişi) DIŞLAR; sipariş SAYISI ham kalır (şartname «Mikro bağlantı B» B2; MB1 okuyucu sayımı (4) #23,
 * 05.11.2026). Kalıp: reportsRoutes.stokFiyat.test.ts (sahte Express, handler yakalama). Ağ / DB YOK.
 * Mutasyon (yapılıp geri alındı, raporda): `revenue` içindeki `.filter(o => !mfKaynaksizMi(o))` silinir → kırmızı.
 */
import { describe, it, expect } from 'vitest';
import { reportsRoutes, type ReportsRouteCtx } from './reportsRoutes';
import { MF_KAYNAGI } from '../../lib/mfKaynagi.js';

type Handler = (req: unknown, res: unknown) => Promise<void> | void;
function sahteApp() {
  const handlers: Record<string, Handler> = {};
  const kaydet = (yol: string, ...mw: unknown[]) => { handlers[yol] = mw[mw.length - 1] as Handler; };
  return { handlers, get: kaydet, post: kaydet, put: kaydet, patch: kaydet, delete: kaydet };
}
const gecir = (_r: unknown, _s: unknown, next: () => void) => next();

const DUN = new Date(Date.now() - 86400000).toISOString();
const SIPARISLER = [
  { id: 'mikrofat__A__-325', source: MF_KAYNAGI, mfKaynaksiz: true, status: 'Delivered', totalPrice: 1000, createdAt: DUN },
  { id: 'mikrofat__A__-400', source: MF_KAYNAGI, status: 'Delivered', totalPrice: 300, createdAt: DUN },
  { id: 'ord-1', status: 'Delivered', totalPrice: 600, createdAt: DUN },
];

async function ozet(siparisler: Array<Record<string, unknown>>, cariler: Array<Record<string, unknown>> = []) {
  const app = sahteApp();
  const C: ReportsRouteCtx = {
    getAdminDb: () => ({}) as ReturnType<ReportsRouteCtx['getAdminDb']>,
    requireAuth: gecir, requireStaff: gecir, requireMfaVerified: gecir,
    getUserCompanyId: async () => 'cid-1',
    loadCompanyDocs: async (coll: string) => (coll === 'orders' ? siparisler : coll === 'leads' ? cariler : []),
    requireCollectionAccess: () => gecir,
  };
  reportsRoutes(app as unknown as Parameters<typeof reportsRoutes>[0], C);
  let govde: Record<string, unknown> = {}; let kod = 200;
  const res = { json: (b: Record<string, unknown>) => { govde = b; return res; }, status: (n: number) => { kod = n; return res; } };
  await app.handlers['/api/reports/summary']({ uid: 'u1' }, res);
  return { govde, kod };
}

describe('GET /api/reports/summary — kaynaksız MF ciro dışı (B2)', () => {
  it('ciro yalnız işaretsiz MF + yerel; sipariş sayısı 3; `revenue.kaynaksizDisi` 1', async () => {
    const { govde, kod } = await ozet(SIPARISLER);
    expect(kod).toBe(200);
    expect(govde.orders).toMatchObject({ count: 3 });
    expect(govde.revenue).toMatchObject({ total: 900, prev: 0, delta: 900 });
    expect((govde.revenue as { kaynaksizDisi: unknown }).kaynaksizDisi).toEqual({ adet: 1, tutar: { toplam: 1000, bilinen: 1, bilinmeyen: 0 } });
  });
  it('işaretli MF yoksa sayaç 0 ve ciro bugünkü gibi', async () => {
    const { govde } = await ozet(SIPARISLER.slice(1));
    expect(govde.revenue).toMatchObject({ total: 900, kaynaksizDisi: { adet: 0 } });
  });
});

// Damga biçimli `createdAt` (08.12.2026). Veri bu uca HAM JSON gelir (`loadCompanyDocs` canlandırmaz); uygulamadan açılan sipariş ve
// Mikro'dan aktarılan cari tarihini `{_seconds,_nanoseconds}` zarfı olarak saklar. Yerel `dateOf` zarfı tanımıyor, kaydı 1970 sayıyordu:
// sipariş ne «son 30 gün»e ne «önceki 30 gün»e giriyor, Pano rozetleri o siparişler yokmuş gibi hesaplanıyordu.
// Mutasyon (yapılıp geri alındı, raporda): `zamanMs(o.createdAt)` yerine yalnız metni çözen eski davranış → ilk iki test ve cari testi
// kırmızı; `?? NaN` yerine `?? now.getTime()` → «tarihi olmayan» testi ve cari testi kırmızı; `<= tSimdi` silinir → sınır testi kırmızı;
// cari penceresi `t60` yapılır → cari testi kırmızı.
const damga = (gunOnce: number) => ({ _seconds: Math.floor((Date.now() - gunOnce * 86400000) / 1000), _nanoseconds: 0 });

describe('GET /api/reports/summary — damga biçimli createdAt (ham `{_seconds,_nanoseconds}`)', () => {
  it('dünkü damgalı sipariş «son 30 gün» sayısına, cirosuna ve teslim sayısına girer', async () => {
    const { govde, kod } = await ozet([{ id: 'ord-d1', status: 'Delivered', totalPrice: 250, createdAt: damga(1) }]);
    expect(kod).toBe(200);
    expect(govde.orders).toEqual({ count: 1, prevCount: 0, delta: 1 });
    expect(govde.revenue).toMatchObject({ total: 250, prev: 0, delta: 250 });
    expect(govde.delivered).toBe(1);
  });

  it('pencere sınırları damgada da aynı: 45 gün önceki «önceki 30 gün»e girer; 75 gün önceki ve yarınki hiçbirine girmez', async () => {
    const { govde } = await ozet([
      { id: 'ord-d1', status: 'Pending', totalPrice: 250, createdAt: damga(1) },
      { id: 'ord-d45', status: 'Delivered', totalPrice: 400, createdAt: damga(45) },
      { id: 'ord-d75', status: 'Delivered', totalPrice: 5000, createdAt: damga(75) },
      { id: 'ord-yarin', status: 'Pending', totalPrice: 7000, createdAt: damga(-1) },
    ]);
    expect(govde.orders).toEqual({ count: 1, prevCount: 1, delta: 0 });
    expect(govde.revenue).toMatchObject({ total: 250, prev: 400, delta: -150 });
  });

  it('tarihi olmayan ya da çözülemeyen sipariş iki pencereye de girmez (uydurma tarih yok)', async () => {
    const { govde } = await ozet([
      { id: 'ord-tarihsiz', status: 'Delivered', totalPrice: 900 },
      { id: 'ord-bozuk', status: 'Delivered', totalPrice: 900, createdAt: 'tarih değil' },
      { id: 'ord-bos-zarf', status: 'Delivered', totalPrice: 900, createdAt: {} },
    ]);
    expect(govde.orders).toEqual({ count: 0, prevCount: 0, delta: 0 });
    expect(govde.revenue).toMatchObject({ total: 0, prev: 0, delta: 0 });
  });

  it('`leads.new30`: damgalı cari son 30 günde sayılır; 40 gün önceki ve tarihsiz sayılmaz', async () => {
    const { govde } = await ozet([], [{ id: 'c-3', createdAt: damga(3) }, { id: 'c-40', createdAt: damga(40) }, { id: 'c-tarihsiz' }]);
    expect(govde.leads).toEqual({ total: 3, new30: 1 });
  });
});
