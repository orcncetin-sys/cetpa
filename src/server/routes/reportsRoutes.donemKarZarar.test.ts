/**
 * reportsRoutes.donemKarZarar.test.ts — `GET /api/reports/donem-kar-zarar` (30.12.2026; şartname kar-zarar v3.1 § 1.3 UC1–UC3):
 * kapı zinciri, 503 / 400 kuralları, kiracı, üç koleksiyon ve yanıt sözleşmesi. Hesabın kendisi saf çekirdekte sınanır
 * (server/rapor/donemKarZarar.test.ts). Kalıp: reportsRoutes.stokMaliyet.test.ts (sahte Express). Ağ / DB YOK; veri uydurmadır.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { reportsRoutes, type ReportsRouteCtx } from './reportsRoutes';

type Katman = (req: unknown, res: unknown, next?: () => void) => Promise<void> | void;
const YOL = '/api/reports/donem-kar-zarar';

function sahteApp() {
  const zincirler: Record<string, Katman[]> = {};
  const kaydet = (yol: string, ...mw: Katman[]) => { zincirler[yol] = mw; };
  return { zincirler, get: kaydet, post: kaydet, put: kaydet, patch: kaydet, delete: kaydet };
}
const requireAuth: Katman = (_q, _s, n) => n?.();
const requireStaff: Katman = (_q, _s, n) => n?.();
const kapi = vi.fn((coll: string, op: 'read') => Object.assign(((_q: unknown, _s: unknown, n?: () => void) => n?.()) as Katman, { kural: `${coll}:${op}` }));

const HAREKETLER = [
  { sth_Guid: 'g1', sth_stok_kod: 'ORN-STOK-1', sth_tarih: '2026-02-10T00:00:00', sth_tip: 0, sth_evraktip: 3, sth_normal_iade: 0,
    sth_miktar: 10, sth_tutar: 1000, sth_vergi: 180, sth_evrakno_seri: 'A', sth_evrakno_sira: 7 },
  { sth_Guid: 'g2', sth_stok_kod: 'ORN-STOK-1', sth_tarih: '2026-03-05T00:00:00', sth_tip: 1, sth_evraktip: 4, sth_normal_iade: 0, sth_miktar: 4, sth_tutar: 800 },
  // Cetpa'nın kendi hareketi: `sth_*` taşımaz, sayılmaz.
  { productName: 'Örnek Ürün', quantity: 1 },
];
const MASRAF = { cha_tarihi: '2026-03-12T00:00:00', cha_evrak_tip: 0, cha_cinsi: 8, cha_tip: 1, cha_cari_cins: 0, cha_kasa_hizmet: 5,
  cha_kasa_hizkod: 'ORN-KOD-1', cha_aratoplam: 50, cha_ft_iskonto1: 0, cha_meblag: 60 };
const VERI: Record<string, Array<Record<string, unknown>>> = {
  inventoryMovements: HAREKETLER,
  // Başlık (A-7, 1.180) alış satırını tutuyor → fatura altı iskonto YOK, birim maliyet 100 (başlıksız 90 olurdu).
  mikroFaturalar: [{ cha_evrakno_seri: 'A', cha_evrakno_sira: 7, cha_tip: 1, cha_meblag: 1180 }],
  mikroCariHareketler: [MASRAF, { ...MASRAF, cha_tarihi: '2026-04-02T00:00:00' }, { cariKod: 'alanı olmayan kayıt' }],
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
async function cagir(query: Record<string, unknown> = { yil: '2026', ay: '3' }, uid = 'u1') {
  const zincir = kur().zincirler[YOL];
  let durum = 200; let govde: Record<string, unknown> = {};
  const res = { status(s: number) { durum = s; return res; }, json(j: Record<string, unknown>) { govde = j; return res; } };
  await zincir[zincir.length - 1]({ query, uid }, res);
  return { durum, govde };
}
type Yanit = {
  maliyet: { donem: Record<string, unknown>; aylik: unknown[]; sayaclar: Record<string, unknown> };
  gider: { donem: { toplam: unknown; kirilim: unknown[] }; aylik: unknown[] };
};

beforeEach(() => { adminDb = {}; loadCompanyDocs.mockClear(); kapi.mockClear(); vi.useFakeTimers({ now: new Date('2026-12-30T09:00:00.000Z') }); });
afterEach(() => { vi.useRealTimers(); });

describe('GET /api/reports/donem-kar-zarar', () => {
  it('kapı zinciri: requireAuth → `mikroFaturalar` OKUMA → `mikroCariHareketler` OKUMA → işleyici', () => {
    const zincir = kur().zincirler[YOL];
    expect(zincir).toHaveLength(4);
    expect(zincir[0]).toBe(requireAuth);
    expect(zincir.slice(1, 3).map(k => (k as Katman & { kural?: string }).kural)).toEqual(['mikroFaturalar:read', 'mikroCariHareketler:read']);
  });

  it('yalnız çağıranın kiracısını okur: üç koleksiyon, hepsi aynı kiracı kimliğiyle', async () => {
    await cagir(undefined, 'ayse');
    expect(loadCompanyDocs.mock.calls.map(c => c[0]).sort()).toEqual(['inventoryMovements', 'mikroCariHareketler', 'mikroFaturalar']);
    expect(new Set(loadCompanyDocs.mock.calls.map(c => c[1]))).toEqual(new Set(['kiraci-ayse']));
  });

  it('yanıt sözleşmesi: success + maliyet + gider + ayna (sayılar yalnız Mikro satırları)', async () => {
    const { durum, govde } = await cagir();
    expect(durum).toBe(200);
    expect(Object.keys(govde).sort()).toEqual(['ayna', 'gider', 'maliyet', 'success']);
    expect(govde.success).toBe(true);
    expect(govde.ayna).toEqual({ stokHareketSayisi: 2, cariHareketSayisi: 2 });
    const { maliyet, gider } = govde as unknown as Yanit;
    // Başlık hakemi çekirdeğe geçer: 4 × 100.
    expect(maliyet.donem).toMatchObject({ smm: 400, maliyetliSatisNeti: 800, maliyetliSatir: 1 });
    expect(maliyet.sayaclar).toMatchObject({ hareketSayisi: 2 });
    expect(maliyet.aylik).toHaveLength(12);
    expect(gider.donem.toplam).toEqual({ toplam: 50, bilinen: 1, bilinmeyen: 0 });
    expect(gider.donem.kirilim).toEqual([{ tur: 5, kod: 'ORN-KOD-1', tutar: { toplam: 50, bilinen: 1, bilinmeyen: 0 } }]);
    expect(gider.aylik).toHaveLength(12);
  });

  it('irsaliyenin uyarısı bağlı faturanın dönemine de yazılır (cari hareketteki fatura günü çekirdeğe geçer)', async () => {
    const KIMLIK = 'A1B2C3D4-0000-4000-8000-00000000F001';
    const ek: typeof VERI = {
      inventoryMovements: [...HAREKETLER, { sth_Guid: 'g3', sth_stok_kod: 'ORN-STOK-2', sth_tarih: '2026-03-28T00:00:00', sth_tip: 1,
        sth_evraktip: 1, sth_normal_iade: 0, sth_miktar: 1, sth_tutar: 5, sth_fat_uid: KIMLIK }],
      mikroCariHareketler: [...VERI.mikroCariHareketler, { cha_Guid: KIMLIK, cha_tarihi: '2026-04-02T00:00:00', cha_evrak_tip: 63, cha_tip: 0 }],
    };
    loadCompanyDocs.mockImplementation(async (coll: string) => ek[coll] ?? VERI[coll] ?? []);
    try {
      const nisan = (await cagir({ yil: '2026', ay: '4' })).govde as unknown as Yanit;
      expect(nisan.maliyet.donem).toMatchObject({ okunamayanSatir: 1 });
    } finally {
      loadCompanyDocs.mockImplementation(async (coll: string) => VERI[coll] ?? []);
    }
  });

  it('`from` + `to` aralık modudur; 12 ay yine seçili yıla ait', async () => {
    const g = (await cagir({ yil: '2026', ay: '3', from: '2026-04-01', to: '2026-04-30' })).govde as unknown as Yanit;
    expect(g.gider.donem.toplam).toEqual({ toplam: 50, bilinen: 1, bilinmeyen: 0 });
    expect(g.maliyet.donem).toMatchObject({ smm: 0, maliyetliSatir: 0 });
    expect(g.maliyet.aylik[2]).toMatchObject({ ay: 3, smm: 400 });
    // Tek günlük aralık geçerlidir (from = to).
    expect((await cagir({ yil: '2026', ay: '1', from: '2026-03-05', to: '2026-03-05' })).durum).toBe(200);
  });

  it('parametre 400’leri: yıl, ay, tek uç, biçim, ters aralık; hiçbirinde veri okunmaz', async () => {
    for (const q of [
      {}, { ay: '3' }, { yil: '2026' }, { yil: '1999', ay: '3' }, { yil: '2027', ay: '3' }, { yil: 'abc', ay: '3' }, { yil: '2025.5', ay: '3' },
      { yil: '2026', ay: '0' }, { yil: '2026', ay: '13' }, { yil: '2026', ay: '1.5' }, { yil: ['2026'], ay: '3' },
      { yil: '2026', ay: '3', from: '2026-03-01' }, { yil: '2026', ay: '3', to: '2026-03-31' },
      { yil: '2026', ay: '3', from: '01.03.2026', to: '2026-03-31' }, { yil: '2026', ay: '3', from: '', to: '' },
      { yil: '2026', ay: '3', from: '2026-02-31', to: '2026-03-31' }, { yil: '2026', ay: '3', from: '2026-03-01', to: ['2026-03-31'] },
      { yil: '2026', ay: '3', from: '2026-03-31', to: '2026-03-01' },
    ]) {
      const { durum, govde } = await cagir(q);
      expect(durum, JSON.stringify(q)).toBe(400);
      expect(govde.success).toBe(false);
    }
    expect(loadCompanyDocs).not.toHaveBeenCalled();
    for (const q of [{ yil: '2000', ay: '1' }, { yil: '2026', ay: '12' }]) expect((await cagir(q)).durum, JSON.stringify(q)).toBe(200);
  });

  it('veritabanı yoksa 503, okuma düşerse 500; iç hata metni yanıta sızmaz', async () => {
    adminDb = null;
    expect(await cagir()).toEqual({ durum: 503, govde: { success: false, error: 'Veritabanı kullanılamıyor.' } });
    adminDb = {};
    const sus = vi.spyOn(console, 'error').mockImplementation(() => {});
    loadCompanyDocs.mockRejectedValueOnce(new Error('pg: bağlantı koptu 10.0.0.5'));
    expect(await cagir()).toEqual({ durum: 500, govde: { success: false, error: 'Dönem kâr / zarar hesabı üretilemedi.' } });
    sus.mockRestore();
  });
});

// ── Karta göre döküm (`kart=1`; şartname «karta göre döküm» KU1–KU4) ──

type Kayit = Record<string, unknown>;
type Kalem = {
  kod: string; ad?: string; birim?: string;
  katmanlar: { tur: string; seri: string; sira: string; miktar: number; maliyet: number; belgeNo?: string; cariKod?: string }[];
};
type DokumYaniti = { maliyet: { donem: unknown; aylik: unknown; sayaclar: unknown; kartlar: Kalem[]; kartSayisi: number; kartlarKesildi: boolean } };

const SORGU = { yil: '2026', ay: '3' };
const KART_SORGUSU = { ...SORGU, kart: '1' };
const hareket = (tip: number, evraktip: number, iade: number) => (tarih: string, miktar: number, tutar: number, ek: Kayit = {}): Kayit => ({
  sth_Guid: `h-${tip}-${evraktip}-${iade}-${tarih}-${miktar}`, sth_stok_kod: 'ORN-STOK-1', sth_tarih: `${tarih}T00:00:00`, sth_tip: tip,
  sth_evraktip: evraktip, sth_normal_iade: iade, sth_miktar: miktar, sth_tutar: tutar, ...ek,
});
const alis = hareket(0, 3, 0), satis = hareket(1, 4, 0), satisIadesi = hareket(0, 3, 1);
const A7 = { sth_evrakno_seri: 'A', sth_evrakno_sira: 7 };
const ORNEK_HAREKET = [alis('2026-02-10', 10, 1000, A7), satis('2026-03-05', 4, 800)];
/** Alış başlığı: evrak tipi 0, cinsi 6, `cha_tip` 1. */
const baslik = (ek: Kayit = {}): Kayit => ({
  cha_Guid: 'BASLIK-1', cha_evrakno_seri: 'A', cha_evrakno_sira: 7, cha_evrak_tip: 0, cha_cinsi: 6, cha_tip: 1, cha_cari_cins: 0,
  cha_belge_no: ' ORN-BELGE-1 ', cha_kod: ' ORN-CARI-1 ', ...ek,
});

/** Verilen koleksiyonları değiştirip ucu çağırır; sahte veri sonraki testlere sızmaz. */
async function dokumle(ek: Record<string, Kayit[]>, query: Record<string, unknown> = KART_SORGUSU, uid = 'u1') {
  loadCompanyDocs.mockImplementation(async (coll: string) => ek[coll] ?? VERI[coll] ?? []);
  try {
    return await cagir(query, uid);
  } finally {
    loadCompanyDocs.mockImplementation(async (coll: string) => VERI[coll] ?? []);
  }
}
async function kalemler(ek: Record<string, Kayit[]>): Promise<Kalem[]> {
  const { durum, govde } = await dokumle(ek);
  expect(durum).toBe(200);
  return (govde as unknown as DokumYaniti).maliyet.kartlar;
}

describe('GET /api/reports/donem-kar-zarar?kart=1', () => {
  it('`kart` yokken döküm alanları yok ve stok kartları okunmaz', async () => {
    const { govde } = await cagir(SORGU);
    expect(Object.keys((govde as unknown as DokumYaniti).maliyet).sort()).toEqual(['aylik', 'donem', 'sayaclar']);
    expect(loadCompanyDocs.mock.calls.map(c => c[0])).not.toContain('inventory');
  });

  it('`kart=1` döküm alanlarını ekler; yanıtın geri kalanı `kart` olmayan yanıtla birebir aynı', async () => {
    const duz = (await cagir(SORGU)).govde as unknown as DokumYaniti;
    const { durum, govde } = await cagir(KART_SORGUSU);
    expect(durum).toBe(200);
    const { maliyet, ...kalan } = govde as unknown as DokumYaniti;
    const { kartlar, kartSayisi, kartlarKesildi, musteriler, ...ortak } = maliyet as DokumYaniti['maliyet'] & { musteriler: unknown };
    expect({ maliyet: ortak, ...kalan }).toEqual(duz);
    expect([kartSayisi, kartlarKesildi]).toEqual([1, false]);
    expect(kartlar).toMatchObject([{ kod: 'ORN-STOK-1', smm: 400, maliyetliSatisNeti: 800 }]);
    expect(musteriler).toMatchObject([{ kod: '', smm: 400, maliyetliSatisNeti: 800 }]);
  });

  it('`kart` yalnız `1` olabilir: başka her değer 400 ve veri okunmaz', async () => {
    for (const kart of ['0', 'evet', '', ['1', '1'], ['1']]) {
      expect(await cagir({ ...SORGU, kart }), JSON.stringify(kart))
        .toEqual({ durum: 400, govde: { success: false, error: 'Geçersiz kart parametresi.' } });
    }
    expect(loadCompanyDocs).not.toHaveBeenCalled();
  });

  it('ad ve birim: kod birebir (kırpılmış) eşleşir; dolu değer yoksa alan yazılmaz', async () => {
    const tek = async (inventory: Kayit[]) => (await kalemler({ inventory }))[0];
    expect(await tek([{ id: 'k1', sku: ' ORN-STOK-1 ', name: '  Örnek Ürün ', unit: ' ADET ' }])).toMatchObject({ ad: 'Örnek Ürün', birim: 'ADET' });
    for (const inventory of [[], [{ id: 'k1', sku: 'orn-stok-1', name: 'Örnek Ürün', unit: 'ADET' }], [{ id: 'k1', sku: 'ORN-STOK-1', name: '  ' }]]) {
      const k = await tek(inventory);
      expect([Object.keys(k).includes('ad'), Object.keys(k).includes('birim')], JSON.stringify(inventory)).toEqual([false, false]);
    }
  });

  it('aynı kodlu kartlarda sıra: pasif olmayan, sonra kiracılı, sonra belge kimliği; girdi sırasından bağımsız', async () => {
    const sku = 'ORN-STOK-1', companyId = 'kiraci-u1';
    const envanter: Kayit[] = [
      { id: 'a', companyId, sku, name: 'Pasif Ürün', unit: 'PALET', mikroPasif: {} },
      { id: 'b', sku, name: 'Etiketsiz Ürün', unit: 'KUTU' },
      { id: 'd', companyId, sku, name: 'İkinci Ürün', unit: 'KOLİ' },
      { id: 'c', companyId, sku, name: ' ', unit: 'ADET' },
      { id: 'e', companyId, sku, name: 'Üçüncü Ürün' },
    ];
    for (const inventory of [envanter, [...envanter].reverse()]) {
      // Ad ilk DOLU addan (c boş → d), birim ilk dolu birimden (c).
      expect((await kalemler({ inventory }))[0]).toMatchObject({ ad: 'İkinci Ürün', birim: 'ADET' });
    }
    // Pasiflik kiracı etiketinden önce gelir; yalnız pasif kayıtta dolu olan değer yine alınır.
    const ikili: Kayit[] = [{ id: 'a', companyId, sku, name: 'Pasif Ürün', unit: 'PALET', mikroPasif: {} }, { id: 'z', sku, name: 'Etiketsiz Ürün' }];
    for (const inventory of [ikili, [...ikili].reverse()]) {
      expect((await kalemler({ inventory }))[0]).toMatchObject({ ad: 'Etiketsiz Ürün', birim: 'PALET' });
    }
  });

  it('stok kartları çağıranın kiracısıyla okunur: öbür kiracının kart adı yanıta girmez', async () => {
    const envanter: Record<string, Kayit[]> = {
      'kiraci-u1': [{ id: 'k1', sku: 'ORN-STOK-1', name: 'Birinci Kiracının Ürünü' }],
      'kiraci-u2': [{ id: 'k2', sku: 'ORN-STOK-1', name: 'İkinci Kiracının Ürünü' }],
    };
    loadCompanyDocs.mockImplementation(async (coll: string, cid: string) => (coll === 'inventory' ? envanter[cid] ?? [] : VERI[coll] ?? []));
    try {
      const g = (await cagir(KART_SORGUSU, 'u2')).govde as unknown as DokumYaniti;
      expect(g.maliyet.kartlar[0].ad).toBe('İkinci Kiracının Ürünü');
      expect(JSON.stringify(g)).not.toContain('Birinci Kiracının');
      expect(loadCompanyDocs.mock.calls.map(c => c[0]).sort()).toEqual(['inventory', 'inventoryMovements', 'mikroCariHareketler', 'mikroFaturalar']);
      expect(new Set(loadCompanyDocs.mock.calls.map(c => c[1]))).toEqual(new Set(['kiraci-u2']));
    } finally {
      loadCompanyDocs.mockImplementation(async (coll: string) => VERI[coll] ?? []);
    }
  });
});

describe('GET /api/reports/donem-kar-zarar?kart=1 — alış katmanının belge numarası', () => {
  const bagli = [alis('2026-02-10', 10, 1000, { ...A7, sth_fat_uid: ' Baslik-1 ' }), satis('2026-03-05', 4, 800)];
  const katman = async (mikroCariHareketler: Kayit[], inventoryMovements: Kayit[] = ORNEK_HAREKET) => {
    const k = (await kalemler({ inventoryMovements, mikroCariHareketler }))[0].katmanlar;
    expect(k).toHaveLength(1);
    return k[0];
  };
  const YALIN = { tur: 'alis', tarih: '2026-02-10', seri: 'A', sira: '7', miktar: 4, maliyet: 400 };
  const BULUNAN = { ...YALIN, belgeNo: 'ORN-BELGE-1', cariKod: 'ORN-CARI-1' };

  it('fatura kimliğiyle bulunur (numara yedeğinden önce); yanıtta iç kimlik dönmez', async () => {
    // Kimlikle bulunan satır başka numarada; numarayı taşıyan alış başlığı ise başka belge numarasında.
    const satirlar = [baslik({ cha_evrakno_sira: 99 }), baslik({ cha_Guid: 'BASLIK-2', cha_belge_no: 'ORN-BELGE-2' })];
    for (const s of [satirlar, [...satirlar].reverse()]) expect(await katman(s, bagli)).toStrictEqual(BULUNAN);
  });

  it('kimlik yoksa seri|sıra ile tek alış başlığı; eşleşme yoksa alan yazılmaz', async () => {
    expect(await katman([baslik()])).toStrictEqual(BULUNAN);
    expect(await katman([baslik({ cha_evrakno_sira: 8 })])).toStrictEqual(YALIN);
    expect(await katman([baslik({ cha_Guid: 'BASKA', cha_evrakno_seri: 'B' })], bagli)).toStrictEqual(YALIN);
  });

  it('bir adımda birden çok satır eşleşirse o adım sonuçsuzdur', async () => {
    expect(await katman([baslik(), baslik({ cha_Guid: 'BASLIK-2' })])).toStrictEqual(YALIN);
    // İki satır aynı kimlikte: kimlik adımı sonuçsuz, numaradaki tek alış başlığına düşülür.
    expect(await katman([baslik(), baslik({ cha_evrakno_sira: 99, cha_belge_no: 'ORN-BELGE-2' })], bagli)).toStrictEqual(BULUNAN);
  });

  it('numara yedeği yalnız alış başlığını alır: aynı numaralı satış başlığı eşleşmez', async () => {
    const satisBasligi = baslik({ cha_Guid: 'SATIS-1', cha_evrak_tip: 63, cha_tip: 0, cha_belge_no: 'ORN-BELGE-9', cha_kod: 'ORN-CARI-9' });
    expect(await katman([satisBasligi])).toStrictEqual(YALIN);
    expect(await katman([satisBasligi, baslik()])).toStrictEqual(BULUNAN);
  });

  it('sıra numarası boş katman numarayla eşleşmez', async () => {
    const sirasiz = [alis('2026-02-10', 10, 1000, { sth_evrakno_seri: 'A' }), satis('2026-03-05', 4, 800)];
    expect(await katman([baslik({ cha_evrakno_sira: '' })], sirasiz)).toStrictEqual({ ...YALIN, sira: '' });
  });

  it('cari kodu yalnız cari hesabı satırından; boş alan yazılmaz', async () => {
    expect(await katman([baslik({ cha_cari_cins: 2 })])).toStrictEqual({ ...YALIN, belgeNo: 'ORN-BELGE-1' });
    expect(await katman([baslik({ cha_belge_no: '  ', cha_kod: '' })])).toStrictEqual(YALIN);
    expect(await katman([baslik({ cha_belge_no: undefined })])).toStrictEqual({ ...YALIN, cariKod: 'ORN-CARI-1' });
  });

  it('satış iadesiyle geri giren katmana alan eklenmez', async () => {
    const hareketler = [
      alis('2026-02-10', 10, 1000, A7), satis('2026-02-12', 10, 2000), satisIadesi('2026-02-15', 4, 800, A7), satis('2026-03-05', 4, 800),
    ];
    expect(await katman([baslik()], hareketler))
      .toStrictEqual({ tur: 'iade', tarih: '2026-02-15', seri: 'A', sira: '7', miktar: 4, maliyet: 400 });
  });
});

describe('GET /api/reports/donem-kar-zarar?kart=1 — müşteri kodu (menü grup 3, MG5)', () => {
  type Musteri = { kod: string; maliyetliSatisNeti: number; faturaSayisi: number };
  const musteriler = async (satisEki: Kayit, mikroCariHareketler: Kayit[] = []) => {
    const { durum, govde } = await dokumle({
      inventoryMovements: [alis('2026-02-10', 10, 1000, A7), satis('2026-03-05', 4, 800, satisEki)], mikroCariHareketler,
    });
    expect(durum).toBe(200);
    return (govde as unknown as { maliyet: { musteriler: Musteri[] } }).maliyet.musteriler;
  };
  /** Satış başlığı. */
  const satisBasligi = (ek: Kayit = {}): Kayit => ({
    cha_Guid: 'SATIS-1', cha_evrakno_seri: 'B', cha_evrakno_sira: 3, cha_evrak_tip: 63, cha_tip: 0, cha_cari_cins: 0, cha_kod: ' ORN-CARI-2 ', ...ek,
  });
  const BAGLI = { sth_evrakno_seri: 'B', sth_evrakno_sira: 3, sth_fat_uid: ' Satis-1 ' };
  const kodu = async (satisEki: Kayit, cari: Kayit[] = []) => (await musteriler(satisEki, cari)).map(m => m.kod);

  it('satırın kendi cari kodu (cari cinsi 0 iken) başlıktan önce gelir', async () => {
    const satirda = { ...BAGLI, sth_cari_cinsi: 0, sth_cari_kodu: ' ORN-CARI-1 ' };
    expect(await musteriler(satirda, [satisBasligi()])).toMatchObject([{ kod: 'ORN-CARI-1', maliyetliSatisNeti: 800, faturaSayisi: 1 }]);
  });

  it('satırda yoksa fatura kimliğiyle bulunan tek başlığın `cha_kod`u', async () => {
    expect(await kodu(BAGLI, [satisBasligi()])).toEqual(['ORN-CARI-2']);
    expect(await kodu({ ...BAGLI, sth_cari_cinsi: 0, sth_cari_kodu: '  ' }, [satisBasligi()])).toEqual(['ORN-CARI-2']);
  });

  it('`sth_cari_cinsi` 0 değilse (ya da yoksa) satırdaki kod alınmaz', async () => {
    for (const cins of [2, undefined, null, '']) {
      const ek = { sth_cari_cinsi: cins, sth_cari_kodu: 'ORN-KASA-1' };
      expect(await kodu(ek), String(cins)).toEqual(['']);
      expect(await kodu({ ...BAGLI, ...ek }, [satisBasligi()]), String(cins)).toEqual(['ORN-CARI-2']);
    }
  });

  it('numarayla eşleme YAPILMAZ; birden çok ya da cari olmayan başlıkta kod boş', async () => {
    // Aynı seri|sıra taşıyan başlık var, kimlik bağı yok.
    expect(await kodu({ sth_evrakno_seri: 'B', sth_evrakno_sira: 3 }, [satisBasligi()])).toEqual(['']);
    expect(await kodu({ ...BAGLI, sth_fat_uid: 'IPTAL-1' }, [satisBasligi()])).toEqual(['']);
    expect(await kodu(BAGLI, [satisBasligi(), satisBasligi({ cha_kod: 'ORN-CARI-3' })])).toEqual(['']);
    expect(await kodu(BAGLI, [satisBasligi({ cha_cari_cins: 2 })])).toEqual(['']);
  });
});
