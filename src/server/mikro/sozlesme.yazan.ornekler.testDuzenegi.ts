/**
 * sozlesme.yazan.ornekler.testDuzenegi.ts — YAZAN Mikro yöntemlerinin SUNUCU gövdeleri için örnek istekler (YY-2.2b, şartname K3; 13.12.2026).
 * TEST-ONLY: uygulama kodu bunu içe aktarmaz; test dosyalarından içe aktarılmaz (örnekler bu dosyada KOPYADIR, ikinci `describe` koşusu doğmasın).
 *
 * Her senaryo, bir sunucu ucuna gönderilecek İSTEK gövdesidir; ucun `mikroPost`a verdiği TAM çağrı (yöntem, gövde, zarf, seçenek) kayda girer.
 * Girdilerde gerçek firma, kişi, vergi numarası ya da IBAN yoktur.
 *
 * ZAMANA BAĞLI ALANLAR (`ZAMANA_BAGLI_ALANLAR`): kayıt, düzeneğin sabit anıyla (`ALTIN_AN`, saat dilimi İstanbul) üretilir.
 * Örnek tarihleri yıl sınırından uzaktır (Temmuz 2026). Rastgele, GUID, belge no ya da sıra no üreten alan yoktur.
 */

/** Müşteri vergi tablosu (sıra no → yüzde): `sth_vergi_pntr` / `sip_vergi_pntr` / `sto_*_vergi` bu tablodan çözülür. */
export const VERGI_TABLOSU: ReadonlyArray<readonly [number, number]> = [[1, 0], [2, 1], [3, 10], [4, 20]];

export interface SunucuSenaryo {
  /** `normal-*` ya da `kusur-*` (kayıtta `sunucu/` önekiyle durur). */
  ad: string;
  /** Rota yolu (POST). */
  uc: string;
  /** İstek gövdesi. */
  govde: Record<string, unknown>;
  /** `mikroPost`a gitmesi beklenen yöntemler, çağrı sırasıyla. */
  yontemler: readonly string[];
  /** Yalnız fatura: ortamın Mikro sürümü (varsayılan 17). */
  surum?: 16 | 17;
}

/** Kayıttaki değerlerin zamana ya da saat dilimine bağlandığı yerler (adıyla). */
export const ZAMANA_BAGLI_ALANLAR: readonly string[] = [
  'normal-siparis-baslik-kdv-tarihsiz: sip_tarih (siparişte tarih yoksa çağrı anı; düzenekte ALTIN_AN, yerel gün)',
  'normal-fatura-s17-earsiv-tarihsiz-kesirli-miktar: cha_tarihi ve sth_tarih (faturada tarih yoksa çağrı anı)',
  'normal-irsaliye-bos-alanli-tarihsiz: sth_tarih ve sth_malkbl_sevk_tarihi (sevkiyatta tarih yoksa çağrı anı)',
  'tarihli senaryolar: tarih yalnız YYYY-MM-DD metni olarak verilir; yerel güne çevrilir (saat dilimi İstanbul)',
];

const UC = {
  stok: '/api/mikro/stok/kaydet',
  cari: '/api/mikro/cari/kaydet',
  siparis: '/api/mikro/siparis/kaydet',
  fatura: '/api/mikro/fatura/kaydet',
  irsaliye: '/api/mikro/irsaliye/kaydet',
  dekont: '/api/mikro/cari-hareket/kaydet',
  yevmiye: '/api/mikro/yevmiye/kaydet',
  tahsilat: '/api/mikro/tahsilat/kaydet',
} as const;

// ── Stok ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
const STOK_DORT_KADEME = { sku: 'ORN-1', name: 'Örnek Ürün A 50 kg', unit: 'ADET', vatRate: 20, prices: { Retail: 189.9, 'B2B Standard': 172.5, 'B2B Premium': 165, Dealer: 158.25 } };
const STOK_TEK_KADEME = { sku: 'ORN-2', name: 'Örnek Ürün B için yirmi dört karakterden uzun bir ad', unit: 'TON', vatRate: 10, prices: { Retail: 1250.5 } };

// ── Cari ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
const CARI_TAM = {
  mikroCariKod: 'ORN-C1', company: 'Örnek Firma A', name: 'Örnek A', email: 'a@ornek.test', phone: '0000', taxId: '0000000000', taxOffice: 'Örnek Vergi Dairesi',
  eFaturaKayitli: true, address: 'Örnek Cadde 1', district: 'Örnek İlçe', city: 'Örnek İl', contactName: 'Örnek Kişi A',
};

// ── Fatura ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────
const FATURA_KALEMI = { sku: 'ORN-1', name: 'Örnek Ürün A', quantity: 40, price: 312.5 };
/** Satır KDV'si kayıtlı kalem (40 × 312,50 = 12.500; %20 = 2.500). */
const FATURA_KALEMI_KDVLI = { ...FATURA_KALEMI, kdv: 2500 };
const faturaIstegi = (kimlik: string, ek: Record<string, unknown>, kalem: Record<string, unknown>) => ({
  firebaseId: kimlik,
  order: { mikroCariKod: 'ORN-C1', lineItems: [kalem], faturaTipi: 'e-arsiv', kdvOran: 20, createdAt: '2026-07-15', depoNo: 2, ...ek },
});

// ── İrsaliye ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────
const IRSALIYE_KALEMLERI = [
  { sku: 'ORN-1', name: 'Örnek Ürün A', quantity: 40, price: 312.5 },
  { sku: 'ORN-3', name: 'Örnek Ürün C', quantity: 2.5, price: 1249.5 },
];

// ── Dekont: iki kaynak (istemci üreticisinin biçimi; betiğin `cha_belge_no` taşıyan biçimi) ──────────────────────────────────────
const DEKONT_SATIRI = {
  cha_tarihi: '15.07.2026', cha_tip: 0, cha_normal_Iade: 0, cha_evrak_tip: 29, cha_evrakno_seri: 'CTP', cha_cari_cins: 0, cha_kod: 'ORN-C1',
  cha_d_kurtar: null, cha_d_cins: 0, cha_d_kur: 1, cha_srmrkkodu: '', cha_projekodu: '', cha_kasa_hizmet: 0, cha_kasa_hizkod: '', cha_meblag: 12500,
};

export const SUNUCU_SENARYOLARI: readonly SunucuSenaryo[] = [
  // Stok: fiyat kademesi (dört / tek), vergi işaretçisi (20 → 4, 10 → 3), kısa ad kırpması.
  { ad: 'normal-stok-dort-kademe', uc: UC.stok, govde: { item: STOK_DORT_KADEME, firebaseId: 'inv-1' }, yontemler: ['StokKaydetV2'] },
  { ad: 'normal-stok-tek-kademe-kdv-10', uc: UC.stok, govde: { item: STOK_TEK_KADEME, firebaseId: 'inv-2' }, yontemler: ['StokKaydetV2'] },

  // Cari: tam kart (yetkili, e-fatura işareti) / yalnız ad (kod kimlikten türer, yetkili yok).
  { ad: 'normal-cari-tam', uc: UC.cari, govde: { lead: CARI_TAM, firebaseId: 'lead-1' }, yontemler: ['CariKaydetV2'] },
  { ad: 'normal-cari-yalniz-ad-kimlikten-kod', uc: UC.cari, govde: { lead: { name: 'Örnek Firma B' }, firebaseId: 'abc123xyz', collection: 'suppliers' }, yontemler: ['CariKaydetV2'] },

  // Sipariş: kalem fiyatı / toplamı, kalem KDV'si; başlık KDV'si, ürün kimliği, ikincil depo alanı, tarihsiz (çağrı anı).
  {
    ad: 'normal-siparis-iki-kalem', uc: UC.siparis, yontemler: ['SiparisKaydetV2'],
    govde: {
      firebaseId: 'ord-1',
      order: {
        mikroCariKod: 'ORN-C1', createdAt: '2026-07-15', depoNo: 2,
        lineItems: [
          { sku: 'ORN-1', name: 'Örnek Ürün A', quantity: 3, price: 150, vatRate: 20 },
          { sku: 'ORN-4', name: 'Örnek Ürün D', quantity: 2, unitPrice: 55, total: 100, vatRate: 10 },
        ],
      },
    },
  },
  {
    ad: 'normal-siparis-baslik-kdv-tarihsiz', uc: UC.siparis, yontemler: ['SiparisKaydetV2'],
    govde: { firebaseId: 'ord-2', order: { mikroCariKod: 'ORN-C1', kdvOran: 20, mikroDepoNo: 3, lineItems: [{ productId: 'ORN-5', quantity: 2.5, price: 80 }] } },
  },

  // Fatura: sürüm × belge tipi × kalem KDV'si × depo. İhracat e-Fatura ile aynı gövdeyi üretir (tek örnek).
  { ad: 'normal-fatura-s17-earsiv-kdvsiz-depolu', uc: UC.fatura, surum: 17, yontemler: ['FaturaKaydetV2'], govde: faturaIstegi('ord-f1', { faturaTipi: 'e-arsiv' }, FATURA_KALEMI) },
  { ad: 'normal-fatura-s17-efatura-kdvli-depolu', uc: UC.fatura, surum: 17, yontemler: ['FaturaKaydetV2'], govde: faturaIstegi('ord-f2', { faturaTipi: 'e-fatura' }, FATURA_KALEMI_KDVLI) },
  { ad: 'normal-fatura-s16-earsiv-kdvli-depolu', uc: UC.fatura, surum: 16, yontemler: ['FaturaKaydetV2'], govde: faturaIstegi('ord-f3', { faturaTipi: 'e-arsiv' }, FATURA_KALEMI_KDVLI) },
  { ad: 'normal-fatura-s16-efatura-kdvsiz-depolu', uc: UC.fatura, surum: 16, yontemler: ['FaturaKaydetV2'], govde: faturaIstegi('ord-f4', { faturaTipi: 'e-fatura' }, FATURA_KALEMI) },
  { ad: 'normal-fatura-s17-ihracat-kdv-0', uc: UC.fatura, surum: 17, yontemler: ['FaturaKaydetV2'], govde: faturaIstegi('ord-f5', { faturaTipi: 'ihracat', kdvOran: 0 }, { ...FATURA_KALEMI, kdv: 0 }) },
  {
    ad: 'normal-fatura-s17-earsiv-tarihsiz-kesirli-miktar', uc: UC.fatura, surum: 17, yontemler: ['FaturaKaydetV2'],
    govde: faturaIstegi('ord-f6', { createdAt: undefined }, { sku: 'ORN-3', name: 'Örnek Ürün C', quantity: 2.5, price: 175.07 }),
  },
  // Depo verilmediğinde satır depoları 1 olarak gönderilir (bugünkü davranış; kayıt bunu sabitler).
  { ad: 'kusur-fatura-depo-verilmedi', uc: UC.fatura, surum: 17, yontemler: ['FaturaKaydetV2'], govde: faturaIstegi('ord-f7', { depoNo: undefined }, FATURA_KALEMI) },

  // İrsaliye: tam sevkiyat / boş isteğe bağlı alanlar, tarihsiz, başka depo ve oran.
  {
    ad: 'normal-irsaliye-tam', uc: UC.irsaliye, yontemler: ['IrsaliyeKaydetV2'],
    govde: {
      firebaseId: 'shp-1',
      shipment: { mikroCariKod: 'ORN-C1', customerName: 'Örnek Firma A', destination: 'Örnek Adres 1', trackingNo: '00 ORN 000', cargoFirm: 'ORNEK', items: IRSALIYE_KALEMLERI, date: '2026-07-15', kdvOran: 20, depoNo: 2 },
    },
  },
  {
    ad: 'normal-irsaliye-bos-alanli-tarihsiz', uc: UC.irsaliye, yontemler: ['IrsaliyeKaydetV2'],
    govde: { firebaseId: 'shp-2', shipment: { mikroCariKod: 'ORN-C1', items: [{ sku: 'ORN-1', name: 'Örnek Ürün A', quantity: 1, price: 100 }], kdvOran: 10, depoNo: 3 } },
  },

  // Dekont (cari hareket ucu): istemci üreticisinin biçimi; ISO tarihli ve açıklamalı alacak; betiğin `cha_belge_no` taşıyan biçimi.
  { ad: 'normal-dekont-hareket-istemci-bicimi', uc: UC.dekont, govde: { hareket: DEKONT_SATIRI }, yontemler: ['DekontKaydetV2'] },
  { ad: 'normal-dekont-hareket-iso-tarihli-aciklamali', uc: UC.dekont, govde: { hareket: { ...DEKONT_SATIRI, cha_tarihi: '2026-07-15', cha_tip: 1 }, aciklama: 'Örnek açıklama' }, yontemler: ['DekontKaydetV2'] },
  { ad: 'normal-dekont-hareket-belge-no-alanli', uc: UC.dekont, govde: { hareket: { ...DEKONT_SATIRI, cha_tarihi: '2026-07-15', cha_belge_no: 'ORN-B1' } }, yontemler: ['DekontKaydetV2'] },

  // Yevmiye: borç ve alacak eşit / yalnız alacak / yalnız borç; belge no iki anahtar adıyla; açıklamalı / açıklamasız.
  {
    ad: 'normal-yevmiye-borc-ve-alacak', uc: UC.yevmiye, yontemler: ['MuhasebeFisKaydetV2'],
    govde: { entries: [{ id: 'fis-1', date: '2026-07-15', 'fiş': 'ORN-F1', aciklama: 'Örnek fiş açıklaması', debitHesap: '120 - Alıcılar', alacakHesap: '600 - Yurt İçi Satışlar', borc: 45000, alacak: 45000 }] },
  },
  {
    ad: 'normal-yevmiye-tek-tarafli-iki-fis', uc: UC.yevmiye, yontemler: ['MuhasebeFisKaydetV2', 'MuhasebeFisKaydetV2'],
    govde: {
      entries: [
        { id: 'fis-2', date: '2026-07-15', fisNo: 'ORN-F2', aciklama: 'Örnek alacak fişi', debitHesap: '320-01 Satıcılar', alacakHesap: '100 - Kasa', alacak: 1250.5 },
        { id: 'fis-3', date: '2026-07-16', debitHesap: '100 - Kasa', alacakHesap: '120 - Alıcılar', borc: 300 },
      ],
    },
  },

  // Tahsilat / tediye: yön (seri ve tip değişir), açıklamalı / açıklamasız.
  { ad: 'normal-tahsilat-tahsilat-aciklamali', uc: UC.tahsilat, govde: { tahsilat: { cariKod: 'ORN-C1', tutar: 45000, tarih: '2026-07-15', aciklama: 'Örnek tahsilat açıklaması', tip: 'tahsilat' } }, yontemler: ['TahsilatTediyeKaydetV2'] },
  { ad: 'normal-tahsilat-tediye-aciklamasiz', uc: UC.tahsilat, govde: { tahsilat: { cariKod: 'ORN-C1', tutar: 1250.5, tarih: '2026-07-16', tip: 'tediye' } }, yontemler: ['TahsilatTediyeKaydetV2'] },
];
