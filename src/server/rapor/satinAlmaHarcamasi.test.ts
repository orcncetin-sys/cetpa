/**
 * satinAlmaHarcamasi.test.ts: Satın Alma Bütçesi «Harcanan» çekirdeği (şartname HU2 / HU3, § 3 «Çekirdek» ve «Ay süzmesi»).
 * Bütün veriler uydurmadır; beklenen sayılar elle hesaplanmıştır.
 */
import { describe, it, expect } from 'vitest';
import { satinAlmaHarcamasi, type HarcamaGirdisi } from './satinAlmaHarcamasi';
import { faturaToplamlari } from '../../lib/stokFiyat';

type Belge = Record<string, unknown>;
const CID = 'kiraci';

/** Alış faturası satırı (evrak tipi 3, giriş, normal). */
const alis = (kod: string, tarih: string, tutar: number, ek: Belge = {}): Belge => ({
  sth_stok_kod: kod, sth_tarih: `${tarih}T00:00:00`, sth_tip: 0, sth_evraktip: 3, sth_normal_iade: 0, sth_miktar: 1, sth_tutar: tutar, ...ek,
});
/** Alış iadesi (evrak tipi 4, çıkış, iade). */
const iade = (kod: string, tarih: string, tutar: number, ek: Belge = {}): Belge =>
  alis(kod, tarih, tutar, { sth_tip: 1, sth_evraktip: 4, sth_normal_iade: 1, ...ek });
const kart = (sku: string, category: unknown, ek: Belge = {}): Belge => ({ id: `kart-${sku}`, sku, category, companyId: CID, ...ek });

const KARTLAR = [kart('BOYA-1', ' Boya '), kart('SERAMIK-1', 'Seramik'), kart('BOS-1', '  '), kart('GNL-1', 'Genel'), kart('GNL-2', 'GENEL')];
const hesapla = (hareketler: Belge[], aylar: string[] = ['2026-07'], ek: Partial<HarcamaGirdisi> = {}) =>
  satinAlmaHarcamasi({ hareketler, kartlar: KARTLAR, aylar, cid: CID, ...ek });
const ayniBosAy = (ay: string) => ({ ay, kategoriler: [], kategorisiz: { tutar: 0, stokKodu: 0 }, netiBilinmeyenSatir: 0, faturasizGirisSatiri: 0 });

describe('satinAlmaHarcamasi; toplam', () => {
  it('Σ kategoriler + kategorisiz = alış − iade (satır iskontosu düşülür, satır masrafı eklenir)', () => {
    const s = hesapla([
      alis('BOYA-1', '2026-07-03', 1000, { sth_iskonto1: 100 }),   // 900
      alis('BOYA-1', '2026-07-04', 500, { sth_masraf1: 50 }),      // 550
      alis('SERAMIK-1', '2026-07-05', 2000.105),                   // 2000.105
      iade('BOYA-1', '2026-07-20', 200),                           // −200
      alis('BOS-1', '2026-07-06', 70),                             // kategorisiz
      alis('GNL-1', '2026-07-06', 30),                             // «Genel» → kategorisiz
    ]);
    expect(s.gunuOkunamayanSatir).toBe(0);
    expect(s.aylar).toEqual([{
      ay: '2026-07',
      kategoriler: [{ kategori: 'Boya', tutar: 1250 }, { kategori: 'Seramik', tutar: 2000.11 }],
      kategorisiz: { tutar: 100, stokKodu: 2 }, netiBilinmeyenSatir: 0, faturasizGirisSatiri: 0,
    }]);
  });

  it('iade KENDİ ayından düşer (tutar eksi olabilir); ay sınırı: 31 Temmuz ile 1 Ağustos ayrı aylar', () => {
    const s = hesapla([alis('BOYA-1', '2026-07-31', 100), alis('BOYA-1', '2026-08-01', 40), iade('BOYA-1', '2026-08-15', 90)], ['2026-08', '2026-07']);
    expect(s.aylar.map(a => [a.ay, a.kategoriler])).toEqual([
      ['2026-08', [{ kategori: 'Boya', tutar: -50 }]],
      ['2026-07', [{ kategori: 'Boya', tutar: 100 }]],
    ]);
  });

  it('istenen her ay döner (verisi olmasa da), istek sırasında; istenmeyen ayın satırı hiçbir yere yazılmaz', () => {
    const s = hesapla([
      alis('BOYA-1', '2026-03-01', 100), alis('YOK-1', '2026-03-01', 5), iade('BOYA-1', '2026-03-02', 40), iade('YOK-1', '2026-03-02', 2),
    ], ['2026-09', '2026-01']);
    expect(s).toEqual({ gunuOkunamayanSatir: 0, aylar: [ayniBosAy('2026-09'), ayniBosAy('2026-01')] });
  });

  it('iptal satırı hiçbir sayaca girmez (alış, sınıfsız, faturasız, tarihsiz)', () => {
    const iptal = { sth_iptal: 1 };
    const s = hesapla([
      alis('BOYA-1', '2026-07-03', 100, iptal), alis('BOYA-1', '2026-07-03', 100, { sth_iptal: true }),
      alis('BOYA-1', '2026-07-03', 100, { ...iptal, sth_normal_iade: null }),
      alis('BOYA-1', '2026-07-03', 100, { ...iptal, sth_evraktip: 1 }),
      alis('BOYA-1', '2026-07-03', 100, { ...iptal, sth_tarih: '' }),
    ]);
    expect(s).toEqual({ gunuOkunamayanSatir: 0, aylar: [ayniBosAy('2026-07')] });
  });

  it('miktarı 0 olan (fiyat farkı) satır toplanır', () => {
    const s = hesapla([alis('BOYA-1', '2026-07-03', 100), alis('BOYA-1', '2026-07-03', 25, { sth_miktar: 0 })]);
    expect(s.aylar[0].kategoriler).toEqual([{ kategori: 'Boya', tutar: 125 }]);
  });

  it('girdi değiştirilmez; yanıtta stok kodu, cari, fatura yoktur', () => {
    const hareketler = [alis('GIZLI-KOD-9', '2026-07-03', 10, { sth_cari_kodu: 'CARI-GIZLI', sth_evrakno_seri: 'SERI-GIZLI', sth_evrakno_sira: 5 })];
    const once = JSON.stringify(hareketler);
    const s = hesapla(hareketler);
    expect(JSON.stringify(hareketler)).toBe(once);
    expect(JSON.stringify(s)).not.toMatch(/GIZLI/);
  });
});

describe('satinAlmaHarcamasi; bilinmeyen satırlar', () => {
  it('eksi tutarlı satır, masrafı onu artıya çevirse de toplama girmez', () => {
    const s = hesapla([alis('BOYA-1', '2026-07-03', -40, { sth_masraf1: 50 }), alis('BOYA-1', '2026-07-04', 100)]);
    expect(s.aylar[0]).toMatchObject({ kategoriler: [{ kategori: 'Boya', tutar: 100 }], netiBilinmeyenSatir: 1 });
  });

  it('iskonto > tutar, eksi tutar, tutarı okunamayan alış / iade toplama girmez, kendi ayında sayılır', () => {
    const s = hesapla([
      alis('BOYA-1', '2026-07-03', 100),
      alis('BOYA-1', '2026-07-03', 100, { sth_iskonto1: 150 }),
      alis('BOYA-1', '2026-07-03', -40),
      iade('BOYA-1', '2026-07-03', 100, { sth_tutar: null }),
      alis('BOYA-1', '2026-08-03', 100, { sth_tutar: '' }),
    ], ['2026-07', '2026-08']);
    expect(s.aylar[0]).toMatchObject({ kategoriler: [{ kategori: 'Boya', tutar: 100 }], netiBilinmeyenSatir: 3 });
    expect(s.aylar[1]).toMatchObject({ kategoriler: [], netiBilinmeyenSatir: 1 });
  });

  it('evrak tipi 3 / 4 olup sınıfı okunamayan HER satır (yönü ne olursa olsun) sayılır, toplama girmez', () => {
    const s = hesapla([
      alis('BOYA-1', '2026-07-03', 100, { sth_normal_iade: null }),
      alis('BOYA-1', '2026-07-03', 100, { sth_tip: '' }),
      alis('BOYA-1', '2026-07-03', 100, { sth_tip: 1, sth_evraktip: 4, sth_normal_iade: undefined }),
      alis('BOYA-1', '2026-07-03', 100, { sth_tip: 1, sth_evraktip: 3 }),
    ]);
    expect(s.aylar[0]).toEqual({ ...ayniBosAy('2026-07'), netiBilinmeyenSatir: 4 });
  });

  it('satış ve satış iadesi hiçbir sayaca girmez', () => {
    const s = hesapla([
      alis('BOYA-1', '2026-07-03', 100, { sth_tip: 1, sth_evraktip: 4 }),
      alis('BOYA-1', '2026-07-03', 100, { sth_normal_iade: 1 }),
      alis('BOYA-1', '', 100, { sth_tip: 1, sth_evraktip: 4 }),
    ]);
    expect(s).toEqual({ gunuOkunamayanSatir: 0, aylar: [ayniBosAy('2026-07')] });
  });

  it('günü okunamayan alış / iade / sınıfsız (3, 4) satır hiçbir aya yazılmaz; üst düzeyde bir kez sayılır', () => {
    const s = hesapla([
      alis('BOYA-1', '', 100), iade('BOYA-1', 'bozuk', 100), alis('BOYA-1', '', 100, { sth_normal_iade: null }),
    ], ['2026-07', '2026-08']);
    expect(s).toEqual({ gunuOkunamayanSatir: 3, aylar: [ayniBosAy('2026-07'), ayniBosAy('2026-08')] });
  });

  it('faturasız giriş: evrak tipi 2 / 3 / 4 dışında, yönü 0 ve normal olan satır sayılır; satış iadesi irsaliyesi, boş alan ve Cetpa hareketi SAYILMAZ', () => {
    const giris = (ek: Belge) => alis('BOYA-1', '2026-07-03', 100, { sth_evraktip: 13, ...ek });
    const s = hesapla([
      giris({}), giris({ sth_evraktip: 1, sth_normal_iade: false }),                                   // sayılır: 2
      giris({ sth_evraktip: 2 }),                                                                      // transfer
      giris({ sth_normal_iade: 1 }),                                                                   // satış iadesi irsaliyesi
      giris({ sth_normal_iade: null }), giris({ sth_tip: '' }), giris({ sth_tip: undefined }), giris({ sth_tip: 1 }),
      giris({ sth_evraktip: null }),
      { type: 'in', quantity: 4, productId: 'x', timestamp: '2026-07-03' },                            // Cetpa hareketi
    ]);
    expect(s.aylar[0]).toEqual({ ...ayniBosAy('2026-07'), faturasizGirisSatiri: 2 });
  });
});

describe('satinAlmaHarcamasi; kategori (HU3)', () => {
  it('kartsız, boş, «Genel», «GENEL» ve stok kodu boş satır kategorisizdir; `stokKodu` farklı kırpılmış kod sayısıdır', () => {
    const s = hesapla([
      alis('KARTSIZ-1', '2026-07-01', 1), alis(' KARTSIZ-1 ', '2026-07-01', 2), alis('BOS-1', '2026-07-01', 4),
      alis('GNL-1', '2026-07-01', 8), alis('GNL-2', '2026-07-01', 16), alis('', '2026-07-01', 32),
    ]);
    expect(s.aylar[0].kategoriler).toEqual([]);
    expect(s.aylar[0].kategorisiz).toEqual({ tutar: 63, stokKodu: 4 });
  });

  it('öncelikli kartın kategorisi boş ya da «Genel» ise sıradaki kartın değeri; sıra: pasif olmayan, kendi kiracısı, belge kimliği', () => {
    const kartlar = [
      { id: 'a', sku: 'K1', category: '', companyId: CID }, { id: 'b', sku: 'K1', category: 'Genel', companyId: CID },
      { id: 'c', sku: ' K1 ', category: ' Yalıtım ', companyId: CID },
      { id: 'a2', sku: 'K2', category: 'Pasif Kategori', companyId: CID, mikroPasif: {} }, { id: 'z2', sku: 'K2', category: 'Etkin', companyId: CID },
      { id: 'a3', sku: 'K3', category: 'Etiketsiz' }, { id: 'z3', sku: 'K3', category: 'Kendi', companyId: CID },
    ];
    const s = hesapla([alis('K1', '2026-07-01', 1), alis('K2', '2026-07-01', 2), alis('K3', '2026-07-01', 3)], ['2026-07'], { kartlar });
    expect(s.aylar[0].kategoriler).toEqual([{ kategori: 'Etkin', tutar: 2 }, { kategori: 'Kendi', tutar: 3 }, { kategori: 'Yalıtım', tutar: 1 }]);
  });
});

describe('satinAlmaHarcamasi; başlık hakemi ve ay süzmesi', () => {
  /** Aynı fatura (seri A, sıra 7, evrak tipi 3), iki satır FARKLI aylarda. Başlık: 2.000 − %10 fatura altı = 1.800 + KDV 324. */
  const satirlar = [
    alis('BOYA-1', '2026-07-31', 1000, { sth_vergi: 162, sth_evrakno_seri: 'A', sth_evrakno_sira: 7 }),
    alis('BOYA-1', '2026-08-01', 1000, { sth_vergi: 162, sth_evrakno_seri: 'A', sth_evrakno_sira: 7 }),
  ];
  const toplamlar = faturaToplamlari([{ cha_evrakno_seri: 'A', cha_evrakno_sira: 7, cha_tip: 1, cha_meblag: 2124 }]);

  it('net bütün hareketlerle bir kez çözülür: tek ay istense de satır iki satırlık hakemlik değerindedir (900)', () => {
    for (const [ay, diger] of [['2026-07', '2026-08'], ['2026-08', '2026-07']]) {
      const s = hesapla(satirlar, [ay], { faturaToplamlari: toplamlar });
      expect(s.aylar[0].kategoriler, `${ay} (öbür ay ${diger})`).toEqual([{ kategori: 'Boya', tutar: 900 }]);
    }
  });

  it('başlık verilmezse sonuç başkadır (yalnız KDV okuması: 162 ÷ 0,20 = 810): 900 gerçekten hakemden gelir', () => {
    expect(hesapla(satirlar).aylar[0].kategoriler).toEqual([{ kategori: 'Boya', tutar: 810 }]);
  });
});
