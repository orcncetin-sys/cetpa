/**
 * sozlesme.yazan.istemci.testDuzenegi.ts — İSTEMCİ üreticilerinin (`src/services/mikroEvrak.ts`) örnekleri, `üretici → yöntem` tablosu,
 * defteri ve örnek kapsaması çitinin saf işlevleri (YY-2.2b dilim 3, şartname K1 / K3 / K4 / K5; 13.12.2026).
 * TEST-ONLY: uygulama kodu bunu içe aktarmaz; test dosyalarından içe aktarılmaz (örnekler bu dosyada KOPYADIR).
 *
 * Gövde, üreticinin ÇIKTISIDIR (`{ evraklar: [...] }` gibi); istemci bunu `POST /api/mikro/evrak/kaydet` ile `{ method, payload }` olarak
 * sunucuya verir ve sunucu gövdeyi olduğu gibi `mikroPost`a geçirir. Bu yüzden kayıt `mikroPost` çağrısı değil, üretici çıktısıdır.
 *
 * ZAMANA BAĞLI ALANLAR (`ZAMANA_BAGLI_ISTEMCI_ALANLARI`): kayıt, düzeneğin sabit anıyla (`ALTIN_AN`, saat dilimi İstanbul) üretilir.
 * `an` verilen senaryo kendi anını kullanır. Rastgele, GUID ya da sıra no üreten alan yoktur.
 * Girdilerde gerçek firma, kişi, vergi numarası ya da IBAN yoktur.
 */
import ts from 'typescript';
import { kodSatirlari, SRC_KOK } from '../../test/kaynakTarama';
import {
  teklifPayload, sayimPayload, stokHareketPayload, izinTalepPayload, satinAlmaTalepPayload, depoTransferPayload, bakimTalepPayload,
  bakimSarfiyatPayload, servisIsEmriPayload, servisMalzemePayload, uretimTalepPayload, uretimIsEmriPayload, recetePayload, etiketPayload,
  ziyaretPayload, dekontPayload,
} from '../../services/mikroEvrak';
import { govdeYollari, type DefterSatiri } from './sozlesme.testDuzenegi';

// ── Üretici → yöntem tablosu ─────────────────────────────────────────────────────────────────────────────────────────────────
export interface UreticiKaydi {
  /** `mikroEvrak.ts` dışa aktarma adı. */
  uretici: string;
  /** Gövdenin gideceği Mikro yöntemi. */
  yontem: string;
  /** Çağıran dosya notu; çağıranı olmayan üretici için boş (yöntem adı ad benzerliğinden ve beyaz listeden gelir). */
  cagiranlar: readonly string[];
}

export const ISTEMCI_URETICILERI: readonly UreticiKaydi[] = [
  { uretici: 'teklifPayload', yontem: 'VerilenTeklifKaydetV2', cagiranlar: ['src/components/QuotationDetail.tsx'] },
  { uretici: 'sayimPayload', yontem: 'SayimSonuclariKaydetV2', cagiranlar: ['src/components/MobileWMSModule.tsx'] },
  { uretici: 'stokHareketPayload', yontem: 'DahiliStokHareketKaydetV2', cagiranlar: ['src/components/InventoryView.tsx'] },
  { uretici: 'izinTalepPayload', yontem: 'PersonelIzinTalepKaydetV2', cagiranlar: ['src/components/HRModule.tsx', 'src/pages/IKPage.tsx'] },
  { uretici: 'satinAlmaTalepPayload', yontem: 'SatinAlmaTalepKaydetV2', cagiranlar: ['src/components/PurchasingModule.tsx', 'src/components/MRPModule.tsx'] },
  { uretici: 'depoTransferPayload', yontem: 'DepolarArasiSiparisKaydetV2', cagiranlar: ['src/components/accounting/TransferTab.tsx'] },
  { uretici: 'bakimTalepPayload', yontem: 'BakimTalepKaydetV2', cagiranlar: ['src/components/BakimModule.tsx'] },
  { uretici: 'bakimSarfiyatPayload', yontem: 'BakimSarfiyatlariKaydetV2', cagiranlar: [] },
  { uretici: 'servisIsEmriPayload', yontem: 'ServisIsEmriKaydetV2', cagiranlar: ['src/components/ServisModule.tsx'] },
  { uretici: 'servisMalzemePayload', yontem: 'ServisMalzemePlanKaydetV2', cagiranlar: [] },
  { uretici: 'uretimTalepPayload', yontem: 'UretimTalepKaydetV2', cagiranlar: ['src/components/ProductionModule.tsx', 'src/components/MRPModule.tsx'] },
  { uretici: 'uretimIsEmriPayload', yontem: 'UretimIsEmriOlusturV2', cagiranlar: ['src/components/ProductionModule.tsx'] },
  { uretici: 'recetePayload', yontem: 'UrunReceteKaydetV2', cagiranlar: ['src/components/BOMPanel.tsx'] },
  { uretici: 'etiketPayload', yontem: 'EtiketBasimKaydetV2', cagiranlar: ['src/components/LabelSheetModal.tsx'] },
  { uretici: 'ziyaretPayload', yontem: 'ZiyaretKaydetV2', cagiranlar: ['src/pages/CRMPage.tsx'] },
  { uretici: 'dekontPayload', yontem: 'DekontKaydetV2', cagiranlar: ['src/components/DekontModal.tsx'] },
];

/** Sunucuda kurulan (kurucu ya da rota) yazan yöntemler: sekiz saf kurucu + rota içinde elle kurulan üç gövde. */
export const SUNUCU_YONTEMLERI: readonly string[] = [
  'StokKaydetV2', 'CariKaydetV2', 'SiparisKaydetV2', 'FaturaKaydetV2', 'IrsaliyeKaydetV2', 'DekontKaydetV2', 'MuhasebeFisKaydetV2', 'TahsilatTediyeKaydetV2',
  'EArsivIptalV2', 'GelenFaturalarKabulV2', 'GelenFaturalarRedV2',
];

// ── Senaryolar ───────────────────────────────────────────────────────────────────────────────────────────────────────────────
export interface IstemciSenaryo {
  /** `normal-*` ya da `kusur-*` (kayıtta `istemci/` önekiyle durur); üretici adını içerir ki ad tekil olsun. */
  ad: string;
  uretici: string;
  /** Üreticiyi çağırır. */
  uret: () => unknown;
  /** Yalnız bu senaryo için dondurulan an (ISO); verilmezse `ALTIN_AN`. */
  an?: string;
  /** Üretilen nesnede `undefined` değerli yollar (JSON'a girmez); yalnız bilinçli kusur senaryolarında doludur. */
  beklenenUndefined?: readonly string[];
}
export interface FirlatanSenaryo {
  ad: string;
  uretici: string;
  /** Üreticiyi çağırır; çağrı FIRLATMALIDIR (ileti sabitlenmez, kayda gövde yazılmaz). */
  uret: () => unknown;
}

export const ZAMANA_BAGLI_ISTEMCI_ALANLARI: readonly string[] = [
  'tarih argümanı verilmeyen her senaryo: tarih alanları çağrı anının UTC gününden gelir (düzenekte ALTIN_AN)',
  'izinTalepPayload: pit_mali_yil çağrı anının YEREL yılıdır (İstanbul); pit_talep_tarihi UTC gününden gelir',
  'kusur-*-utc-gece-yarisi ve kusur-izin-talep-yil-siniri: kendi an alanları (UTC gün ile İstanbul günü ayrışır)',
];

const T = '2026-07-10';

// Tür dönüştürme yardımcısı: çalışma anında eksik gelen alanı (tipte zorunlu) taklit eder; `as any` kullanılmaz.
const eksik = <A>(): A => undefined as unknown as A;

export const ISTEMCI_SENARYOLARI: readonly IstemciSenaryo[] = [
  // ── teklifPayload ──
  {
    ad: 'normal-teklif-iki-satir-notlu-tarihli', uretici: 'teklifPayload',
    uret: () => teklifPayload({
      date: T, cariKod: 'ORN-C1', belgeNo: 'ORN-T1', notes: 'Örnek teklif notu',
      lineItems: [{ sku: 'ORN-1', quantity: 40, price: 312.5, title: 'Örnek Ürün A' }, { sku: 'ORN-2', quantity: 3, price: 1250.5, title: 'Örnek Ürün B' }],
    }),
  },
  {
    ad: 'normal-teklif-notsuz-tarihsiz-uzun-ad', uretici: 'teklifPayload',
    uret: () => teklifPayload({
      cariKod: 'ORN-C1', lineItems: [{ sku: 'ORN-1', quantity: 1, price: 0, title: 'Örnek ürün adı elli karakterden belirgin biçimde daha uzun bir metindir' }],
    }),
  },
  {
    ad: 'kusur-teklif-sku-yok', uretici: 'teklifPayload',
    uret: () => teklifPayload({ date: T, cariKod: 'ORN-C1', lineItems: [{ quantity: 2, price: 10, title: 'Örnek satır' }] }),
  },
  {
    ad: 'kusur-teklif-tarih-iso-disi', uretici: 'teklifPayload',
    uret: () => teklifPayload({ date: '10.07.2026', cariKod: 'ORN-C1', lineItems: [{ sku: 'ORN-1', quantity: 1, price: 10 }] }),
  },
  {
    ad: 'kusur-teklif-utc-gece-yarisi', uretici: 'teklifPayload', an: '2026-07-15T22:30:00.000Z',
    uret: () => teklifPayload({ cariKod: 'ORN-C1', lineItems: [{ sku: 'ORN-1', quantity: 1, price: 10 }] }),
  },
  // ── sayimPayload ──
  {
    ad: 'normal-sayim-depolu-barkodlu-tarihli', uretici: 'sayimPayload',
    uret: () => sayimPayload([{ sku: 'ORN-1', counted: 12, depoNo: 2, barkod: '0000000000001', date: T }, { sku: 'ORN-2', counted: 0, depoNo: 2 }]),
  },
  // ── stokHareketPayload ──
  {
    ad: 'normal-stok-hareket-giris-depolu', uretici: 'stokHareketPayload',
    uret: () => stokHareketPayload({ sku: 'ORN-1', quantity: 5, type: 'in', depoNo: 2, date: T, note: 'Örnek not' }),
  },
  {
    ad: 'normal-stok-hareket-cikis-tarihsiz', uretici: 'stokHareketPayload',
    uret: () => stokHareketPayload({ sku: 'ORN-1', quantity: 2.5, type: 'out', depoNo: 3 }),
  },
  // ── izinTalepPayload ──
  {
    ad: 'normal-izin-talep-yillik', uretici: 'izinTalepPayload',
    uret: () => izinTalepPayload({ persKod: 'ORN-P1', startDate: '2026-07-20', days: 5, izinTuru: 'Yıllık İzin', reason: 'Örnek gerekçe' }),
  },
  {
    ad: 'normal-izin-talep-hastalik-gerekcesiz', uretici: 'izinTalepPayload',
    uret: () => izinTalepPayload({ persKod: 'ORN-P1', startDate: '2026-07-20', days: 1.5, izinTuru: 'sick' }),
  },
  {
    ad: 'kusur-izin-talep-baslangic-tarihi-iso-disi', uretici: 'izinTalepPayload',
    uret: () => izinTalepPayload({ persKod: 'ORN-P1', startDate: '20.07.2026', days: 2, izinTuru: 'Mazeret' }),
  },
  {
    ad: 'kusur-izin-talep-yil-siniri', uretici: 'izinTalepPayload', an: '2026-12-31T22:30:00.000Z',
    uret: () => izinTalepPayload({ persKod: 'ORN-P1', startDate: '2027-01-10', days: 3, izinTuru: 'Diğer' }),
  },
  // ── satinAlmaTalepPayload ──
  {
    ad: 'normal-satin-alma-talep-tam', uretici: 'satinAlmaTalepPayload',
    uret: () => satinAlmaTalepPayload({ sku: 'ORN-1', quantity: 20, supplierCode: 'ORN-S1', deliveryDate: '2026-08-01', requestedBy: 'Örnek Tedarikçi A', belgeNo: 'ORN-SA1' }),
  },
  {
    ad: 'normal-satin-alma-talep-yalniz-zorunlu', uretici: 'satinAlmaTalepPayload',
    uret: () => satinAlmaTalepPayload({ sku: 'ORN-1', quantity: 1 }),
  },
  {
    ad: 'kusur-satin-alma-talep-miktar-verilmedi', uretici: 'satinAlmaTalepPayload', beklenenUndefined: ['evraklar[].satirlar[].stl_miktari'],
    uret: () => satinAlmaTalepPayload({ sku: 'ORN-1', quantity: eksik<number>() }),
  },
  // ── depoTransferPayload ──
  {
    ad: 'normal-depo-transfer-tam', uretici: 'depoTransferPayload',
    uret: () => depoTransferPayload({ sku: 'ORN-1', quantity: 8, fromDepo: 2, toDepo: 3, date: T, note: 'Örnek not' }),
  },
  {
    ad: 'normal-depo-transfer-tarihsiz-notsuz', uretici: 'depoTransferPayload',
    uret: () => depoTransferPayload({ sku: 'ORN-1', quantity: 1, fromDepo: 3, toDepo: 2 }),
  },
  {
    ad: 'kusur-depo-transfer-miktar-verilmedi', uretici: 'depoTransferPayload', beklenenUndefined: ['evraklar[].satirlar[].ssip_miktar'],
    uret: () => depoTransferPayload({ sku: 'ORN-1', quantity: eksik<number>(), fromDepo: 2, toDepo: 3, date: T }),
  },
  // ── bakimTalepPayload ──
  {
    ad: 'normal-bakim-talep-tam', uretici: 'bakimTalepPayload',
    uret: () => bakimTalepPayload({ tuketiciKod: 'ORN-C1', stokKod: 'ORN-1', quantity: 2, note: 'Örnek not', date: T, depoNo: 2 }),
  },
  {
    ad: 'normal-bakim-talep-miktarsiz-yalniz-depo', uretici: 'bakimTalepPayload',
    uret: () => bakimTalepPayload({ depoNo: 2 }),
  },
  // ── bakimSarfiyatPayload ──
  {
    ad: 'normal-bakim-sarfiyat-tam', uretici: 'bakimSarfiyatPayload',
    uret: () => bakimSarfiyatPayload({ isEmri: 'ORN-IE1', sku: 'ORN-1', quantity: 3, note: 'Örnek not', date: T }),
  },
  {
    ad: 'normal-bakim-sarfiyat-tarihsiz-notsuz', uretici: 'bakimSarfiyatPayload',
    uret: () => bakimSarfiyatPayload({ isEmri: 'ORN-IE1', sku: 'ORN-1', quantity: 1 }),
  },
  // ── servisIsEmriPayload ──
  {
    ad: 'normal-servis-is-emri-tam', uretici: 'servisIsEmriPayload',
    uret: () => servisIsEmriPayload({
      kod: 'ORN-SRV1', ad: 'Örnek servis işi', cariKod: 'ORN-C1', cihazSeriNo: 'ORN-SN1', stokKod: 'ORN-1', yetkili: 'Örnek Kişi A', aciklama: 'Örnek açıklama', date: T,
    }),
  },
  {
    ad: 'normal-servis-is-emri-yalniz-zorunlu', uretici: 'servisIsEmriPayload',
    uret: () => servisIsEmriPayload({ kod: 'ORN-SRV2', ad: 'Örnek servis işi' }),
  },
  {
    ad: 'kusur-servis-is-emri-kod-kirpilir', uretici: 'servisIsEmriPayload',
    uret: () => servisIsEmriPayload({ kod: 'ORN-SRV-KOD-yirmi-bes-karakterden-uzun', ad: 'Örnek servis işi', date: T }),
  },
  // ── servisMalzemePayload ──
  {
    ad: 'normal-servis-malzeme-tam', uretici: 'servisMalzemePayload',
    uret: () => servisMalzemePayload({ isEmriKod: 'ORN-SRV1', sku: 'ORN-1', quantity: 2, depoNo: 2, note: 'Örnek not', date: T }),
  },
  {
    ad: 'normal-servis-malzeme-tarihsiz-notsuz', uretici: 'servisMalzemePayload',
    uret: () => servisMalzemePayload({ isEmriKod: 'ORN-SRV1', sku: 'ORN-1', quantity: 1, depoNo: 3 }),
  },
  // ── uretimTalepPayload ──
  {
    ad: 'normal-uretim-talep-tam', uretici: 'uretimTalepPayload',
    uret: () => uretimTalepPayload({ sku: 'ORN-1', quantity: 100, deliveryDate: '2026-08-15', depoNo: 2, belgeNo: 'ORN-UT1' }),
  },
  {
    ad: 'normal-uretim-talep-yalniz-zorunlu', uretici: 'uretimTalepPayload',
    uret: () => uretimTalepPayload({ sku: 'ORN-1', quantity: 1, depoNo: 2 }),
  },
  // ── uretimIsEmriPayload ──
  {
    ad: 'normal-uretim-is-emri-tek', uretici: 'uretimIsEmriPayload',
    uret: () => uretimIsEmriPayload({ sku: 'ORN-1', quantity: 25 }),
  },
  // ── recetePayload ──
  {
    ad: 'normal-recete-iki-bilesen', uretici: 'recetePayload',
    uret: () => recetePayload({ anaKod: 'ORN-A1', anaMiktar: 1, bilesenler: [{ sku: 'ORN-1', miktar: 2 }, { sku: 'ORN-2', miktar: 0.5 }] }),
  },
  // ── etiketPayload ──
  {
    ad: 'normal-etiket-iki-kalem-depolu', uretici: 'etiketPayload',
    uret: () => etiketPayload([{ sku: 'ORN-1', adet: 10 }, { sku: 'ORN-2', adet: 4 }], 2),
  },
  // ── ziyaretPayload ──
  {
    ad: 'normal-ziyaret-tam', uretici: 'ziyaretPayload',
    uret: () => ziyaretPayload({ cariKod: 'ORN-C1', basZamani: '2026-07-10T09:00:00.000Z', bitZamani: '2026-07-10T10:00:00.000Z', personelKod: 'ORN-P1', kod: 'ORN-Z1' }),
  },
  {
    ad: 'normal-ziyaret-yalniz-zorunlu', uretici: 'ziyaretPayload',
    uret: () => ziyaretPayload({ cariKod: 'ORN-C1', basZamani: '2026-07-10T09:00:00.000Z' }),
  },
  {
    ad: 'kusur-ziyaret-kod-kirpilir', uretici: 'ziyaretPayload',
    uret: () => ziyaretPayload({ cariKod: 'ORN-C-UZUN-KOD-yirmi-dort-karakteri-asar', basZamani: '2026-07-10T09:00:00.000Z' }),
  },
  // ── dekontPayload ──
  {
    ad: 'normal-dekont-borc-aciklamali-tarihli', uretici: 'dekontPayload',
    uret: () => dekontPayload({ cariKod: 'ORN-C1', tutar: 1250.5, tip: 'borc', date: T, aciklama: 'Örnek dekont açıklaması' }),
  },
  {
    ad: 'normal-dekont-alacak-tarihsiz-aciklamasiz', uretici: 'dekontPayload',
    uret: () => dekontPayload({ cariKod: 'ORN-C1', tutar: 100, tip: 'alacak' }),
  },
  {
    ad: 'normal-dekont-evrak-tipi-ve-seri-verilmis', uretici: 'dekontPayload',
    uret: () => dekontPayload({ cariKod: 'ORN-C1', tutar: 100, tip: 'borc', date: T, evrakTip: 1, seri: 'ORN' }),
  },
  {
    ad: 'kusur-dekont-tarih-iso-disi', uretici: 'dekontPayload',
    uret: () => dekontPayload({ cariKod: 'ORN-C1', tutar: 100, tip: 'borc', date: '10.07.2026' }),
  },
  {
    ad: 'kusur-dekont-utc-gece-yarisi', uretici: 'dekontPayload', an: '2026-07-15T22:30:00.000Z',
    uret: () => dekontPayload({ cariKod: 'ORN-C1', tutar: 100, tip: 'alacak' }),
  },
];

/** Üreticinin koruma denetimleri: bu girdilerde ÇAĞRI FIRLATIR (kayda gövde yazılmaz, ileti sabitlenmez). */
export const FIRLATAN_SENARYOLAR: readonly FirlatanSenaryo[] = [
  { ad: 'firlatir-teklif-fiyat-yok', uretici: 'teklifPayload', uret: () => teklifPayload({ cariKod: 'ORN-C1', lineItems: [{ sku: 'ORN-1', quantity: 1 }] }) },
  { ad: 'firlatir-teklif-miktar-yok', uretici: 'teklifPayload', uret: () => teklifPayload({ cariKod: 'ORN-C1', lineItems: [{ sku: 'ORN-1', price: 1 }] }) },
  { ad: 'firlatir-sayim-depo-verilmedi', uretici: 'sayimPayload', uret: () => sayimPayload([{ sku: 'ORN-1', counted: 1 }]) },
  { ad: 'firlatir-stok-hareket-depo-verilmedi', uretici: 'stokHareketPayload', uret: () => stokHareketPayload({ sku: 'ORN-1', quantity: 1, type: 'in' }) },
  { ad: 'firlatir-stok-hareket-miktar-negatif', uretici: 'stokHareketPayload', uret: () => stokHareketPayload({ sku: 'ORN-1', quantity: -4, type: 'out', depoNo: 2 }) },
  { ad: 'firlatir-stok-hareket-miktar-sifir', uretici: 'stokHareketPayload', uret: () => stokHareketPayload({ sku: 'ORN-1', quantity: 0, type: 'in', depoNo: 2 }) },
  { ad: 'firlatir-izin-talep-bilinmeyen-tur', uretici: 'izinTalepPayload', uret: () => izinTalepPayload({ persKod: 'ORN-P1', startDate: T, days: 1, izinTuru: 'Örnek bilinmeyen tür' }) },
  { ad: 'firlatir-izin-talep-gun-yok', uretici: 'izinTalepPayload', uret: () => izinTalepPayload({ persKod: 'ORN-P1', startDate: T, days: NaN, izinTuru: 'Yıllık İzin' }) },
  { ad: 'firlatir-depo-transfer-cikis-deposu-yok', uretici: 'depoTransferPayload', uret: () => depoTransferPayload({ sku: 'ORN-1', quantity: 1, toDepo: 2 }) },
  { ad: 'firlatir-depo-transfer-giris-deposu-yok', uretici: 'depoTransferPayload', uret: () => depoTransferPayload({ sku: 'ORN-1', quantity: 1, fromDepo: 2 }) },
  { ad: 'firlatir-bakim-talep-depo-verilmedi', uretici: 'bakimTalepPayload', uret: () => bakimTalepPayload({ stokKod: 'ORN-1' }) },
  { ad: 'firlatir-servis-malzeme-depo-verilmedi', uretici: 'servisMalzemePayload', uret: () => servisMalzemePayload({ isEmriKod: 'ORN-SRV1', sku: 'ORN-1', quantity: 1 }) },
  { ad: 'firlatir-uretim-talep-depo-verilmedi', uretici: 'uretimTalepPayload', uret: () => uretimTalepPayload({ sku: 'ORN-1', quantity: 1 }) },
  { ad: 'firlatir-recete-bilesen-yok', uretici: 'recetePayload', uret: () => recetePayload({ anaKod: 'ORN-A1', anaMiktar: 1, bilesenler: [] }) },
  { ad: 'firlatir-recete-ana-miktar-sifir', uretici: 'recetePayload', uret: () => recetePayload({ anaKod: 'ORN-A1', anaMiktar: 0, bilesenler: [{ sku: 'ORN-1', miktar: 1 }] }) },
  { ad: 'firlatir-recete-bilesen-miktari-yok', uretici: 'recetePayload', uret: () => recetePayload({ anaKod: 'ORN-A1', anaMiktar: 1, bilesenler: [{ sku: 'ORN-1', miktar: eksik<number>() }] }) },
  { ad: 'firlatir-etiket-depo-verilmedi', uretici: 'etiketPayload', uret: () => etiketPayload([{ sku: 'ORN-1', adet: 1 }]) },
];

// ── Örnek kapsaması çiti (K3) ────────────────────────────────────────────────────────────────────────────────────────────────
/**
 * Bir işlevin GÖVDE aralığı (imza ve parametre tür açıklamaları hariç). `satirlar` yorumsuz kod satırlarıdır (`kodSatirlari`).
 * Başlangıç: `export function <ad>` satırı; gövde, ondan sonraki ilk `) {` ya da `): Tür {` ile biten satırdan sonra başlar ve satır başındaki
 * `}` ile biter. Bulunamazsa `null` (çağıran kırmızı yapar: sessizce boş aralık dönmez).
 */
export function islevGovdesi(satirlar: readonly string[], ad: string): string | null {
  const bas = satirlar.findIndex(s => new RegExp(`^export function ${ad}\\b`).test(s));
  if (bas < 0) return null;
  let govdeBasi = -1;
  for (let i = bas; i < satirlar.length; i++) {
    if (/\)\s*(:\s*[^{;]*)?\{\s*$/.test(satirlar[i])) { govdeBasi = i + 1; break; }
  }
  if (govdeBasi < 0) return null;
  for (let j = govdeBasi; j < satirlar.length; j++) {
    if (/^\}\s*$/.test(satirlar[j])) return satirlar.slice(govdeBasi, j).join('\n');
  }
  return null;
}

/** Adı kaynaktan okunamayan (hesaplanan) anahtarın yer tutucusu: hiçbir örnekte üretilemez, bu yüzden kapsama çitinde hep görünür. */
export const HESAPLANAN_ANAHTAR = '[hesaplanan anahtar]';

/**
 * Gövde aralığındaki nesne değişmezlerinde anahtar olarak yazılan adlar. Sözdizimi ağacından okunur: düz (`ad: …`), tırnaklı
 * (`'ad': …`), kısa yazım (`{ ad }`) ve yöntem (`ad() {}`) anahtarları adıyla; hesaplanan anahtar (`[ifade]: …`) yer tutucuyla.
 * İmza ve tür açıklamalarındaki `ad: Tür` kalıpları, üçlü işleç ve dizge içi metin anahtar DEĞİLDİR (ağaçta nesne özelliği değiller).
 */
export function nesneAnahtarlari(govde: string): Set<string> {
  const bulunan = new Set<string>();
  const kaynak = ts.createSourceFile('govde.ts', `function _govde() {\n${govde}\n}`, ts.ScriptTarget.Latest, true);
  const gez = (dugum: ts.Node): void => {
    if (ts.isObjectLiteralExpression(dugum)) {
      for (const ozellik of dugum.properties) {
        if (ts.isShorthandPropertyAssignment(ozellik)) { bulunan.add(ozellik.name.text); continue; }
        if (!ts.isPropertyAssignment(ozellik) && !ts.isMethodDeclaration(ozellik)) continue;   // yayılım (`...x`) ve erişimciler ad taşımaz
        const ad = ozellik.name;
        if (ts.isIdentifier(ad) || ts.isStringLiteralLike(ad) || ts.isNumericLiteral(ad)) bulunan.add(ad.text);
        else if (ts.isComputedPropertyName(ad)) bulunan.add(HESAPLANAN_ANAHTAR);
      }
    }
    ts.forEachChild(dugum, gez);
  };
  gez(kaynak);
  return bulunan;
}

/** Gövdelerdeki yol adlarının son parçaları (`evraklar[].satirlar[].tkl_miktar` → `tkl_miktar`). */
export function yaprakAdlari(govdeler: readonly unknown[]): Set<string> {
  const adlar = new Set<string>();
  for (const g of govdeler) for (const yol of govdeYollari(g).keys()) adlar.add(yol.split('.').pop()?.replace(/\[\]$/, '') ?? '');
  return adlar;
}

export interface Muaf { ad: string; gerekce: string }

/** Kaynakta anahtar olarak yazılıp hiçbir örnekte üretilmeyen ve muaf listesinde olmayan adlar. */
export function kapsamaEksikleri(govde: string, uretilen: ReadonlySet<string>, muaf: readonly Muaf[]): string[] {
  const muafAdlari = new Set(muaf.map(m => m.ad));
  return [...nesneAnahtarlari(govde)].filter(ad => !uretilen.has(ad) && !muafAdlari.has(ad));
}

/** `mikroEvrak.ts` ve sunucu kurucu dosyalarının yorumsuz satırları (yol: `src` köküne göre). */
export const kaynakSatirlari = (srcGoreli: string): string[] => kodSatirlari(`${SRC_KOK}/${srcGoreli}`).map(s => s.kod);

/** Gövde dışı anahtarlar (üreticinin iç denetim nesneleri); her satırın gerekçesi vardır ve çit, muafın gerçekten kaynakta olduğunu da sınar. */
export const ISTEMCI_MUAF: Readonly<Record<string, readonly Muaf[]>> = {
  teklifPayload: [
    { ad: 'i', gerekce: 'eksik satır denetiminin geçici nesnesi (kısa yazımlı anahtar); gövdeye girmez' },
    { ad: 'fiyat', gerekce: 'eksik satır denetiminin geçici nesnesi; gövdeye girmez' },
    { ad: 'miktar', gerekce: 'eksik satır denetiminin geçici nesnesi; gövdeye girmez' },
  ],
  recetePayload: [
    { ad: 'sku', gerekce: 'bileşen ara nesnesi (doğrulanmış miktarla eşlenir); gövdeye girmez' },
    { ad: 'miktar', gerekce: 'bileşen ara nesnesi (doğrulanmış miktarla eşlenir); gövdeye girmez' },
  ],
};

/** Sunucu kurucuları: kaynak dosya (src köküne göre), işlev adı ve gövdelerin geldiği yöntem. */
export const SUNUCU_KURUCULARI: readonly { dosya: string; islev: string; yontem: string }[] = [
  { dosya: 'server/mikro/govdeStokCari.ts', islev: 'stokGovdesi', yontem: 'StokKaydetV2' },
  { dosya: 'server/mikro/govdeStokCari.ts', islev: 'cariGovdesi', yontem: 'CariKaydetV2' },
  { dosya: 'server/mikro/govdeSiparis.ts', islev: 'siparisGovdesi', yontem: 'SiparisKaydetV2' },
  { dosya: 'server/mikro/govdeFaturaIrsaliye.ts', islev: 'faturaGovdesi', yontem: 'FaturaKaydetV2' },
  { dosya: 'server/mikro/govdeFaturaIrsaliye.ts', islev: 'irsaliyeGovdesi', yontem: 'IrsaliyeKaydetV2' },
  { dosya: 'server/mikro/govdeMuhasebe.ts', islev: 'cariHareketGovdesi', yontem: 'DekontKaydetV2' },
  { dosya: 'server/mikro/govdeMuhasebe.ts', islev: 'yevmiyeGovdesi', yontem: 'MuhasebeFisKaydetV2' },
  { dosya: 'server/mikro/govdeMuhasebe.ts', islev: 'tahsilatGovdesi', yontem: 'TahsilatTediyeKaydetV2' },
];
export const SUNUCU_MUAF: Readonly<Record<string, readonly Muaf[]>> = {
  cariHareketGovdesi: [
    { ad: 'payload', gerekce: 'kurucu sonucunun sarma alanı; Mikro\'ya giden gövde bu alanın içidir' },
    { ad: 'satir', gerekce: 'kurucu sonucunun yan alanı (ayna kaydı için satırın kendisi); gövdede `satirlar` içinde gider' },
    { ad: 'cariKod', gerekce: 'kurucu sonucunun yan alanı; gövdede `cha_kod` olarak gider' },
  ],
  yevmiyeGovdesi: [{ ad: 'payload', gerekce: 'kurucu sonucunun sarma alanı; Mikro\'ya giden gövde bu alanın içidir' }],
  tahsilatGovdesi: [
    { ad: 'payload', gerekce: 'kurucu sonucunun sarma alanı; Mikro\'ya giden gövde bu alanın içidir' },
    { ad: 'satir', gerekce: 'kurucu sonucunun yan alanı (ayna kaydı için satırın kendisi); gövdede `satirlar` içinde gider' },
    { ad: 'cariKod', gerekce: 'kurucu sonucunun yan alanı; gövdede `cha_kod` olarak gider' },
  ],
  siparisGovdesi: [{ ad: 'govde', gerekce: 'kurucu sonucunun sarma alanı; Mikro\'ya giden gövde bu alanın içidir' }],
  faturaGovdesi: [
    { ad: 'e-fatura', gerekce: 'fatura tipi → belge türü eşleme tablosunun anahtarı; gövdeye girmez' },
    { ad: 'e-arsiv', gerekce: 'fatura tipi → belge türü eşleme tablosunun anahtarı; gövdeye girmez' },
    { ad: 'ihracat', gerekce: 'fatura tipi → belge türü eşleme tablosunun anahtarı; gövdeye girmez' },
    { ad: 'evrak', gerekce: 'kurucu sonucunun alanı (rota bunu `evraklar` dizisine sarar)' },
    { ad: 'satirlar', gerekce: 'kurucu sonucunun yan alanı; gövdede satırlar `detay` içinde gider' },
    { ad: 'toplamTutar', gerekce: 'kurucu sonucunun yan alanı; gövdeye girmez' },
    { ad: 'faturaDate', gerekce: 'kurucu sonucunun yan alanı; gövdede tarih alanlarına yazılmış hâliyle gider' },
  ],
  irsaliyeGovdesi: [
    { ad: 'evrak', gerekce: 'kurucu sonucunun alanı (rota bunu `evraklar` dizisine sarar)' },
    { ad: 'irsDate', gerekce: 'kurucu sonucunun yan alanı; gövdede tarih alanlarına yazılmış hâliyle gider' },
  ],
};

// ── DEFTER (istemci gövdelerinin belgeyle ayrıştığı yerler; çözüm (c) adımında) ──────────────────────────────────────────────────
// Yalnız İSTEMCİ kaynağından gelen ve sunucu / rota defterlerinde bulunmayan satırlar. `DekontKaydetV2` iki kaynaktan gelir; ortak satırlar
// `YAZAN_SAPMALARI`dadır ve burada TEKRAR EDİLMEZ.
const satir = (id: string, not: string): DefterSatiri => ({ id, not, sahip: 'Orçun', karar: 'bekliyor' });
export const ISTEMCI_SAPMALARI: readonly DefterSatiri[] = [
  satir("DahiliStokHareketKaydetV2:tur:evraklar[].satirlar[].sth_tip", "gönderilen tür: tam sayı; belgedeki tür: metin; karar bekliyor (stokHareketPayload)"),
  satir("DahiliStokHareketKaydetV2:tur:evraklar[].satirlar[].sth_cins", "gönderilen tür: tam sayı; belgedeki tür: metin; karar bekliyor (stokHareketPayload)"),
  satir("DahiliStokHareketKaydetV2:tur:evraklar[].satirlar[].sth_normal_iade", "gönderilen tür: tam sayı; belgedeki tür: metin; karar bekliyor (stokHareketPayload)"),
  satir("DahiliStokHareketKaydetV2:tur:evraklar[].satirlar[].sth_evraktip", "gönderilen tür: tam sayı; belgedeki tür: metin; karar bekliyor (stokHareketPayload)"),
  satir("DahiliStokHareketKaydetV2:tur:evraklar[].satirlar[].sth_cari_cinsi", "gönderilen tür: tam sayı; belgedeki tür: metin; karar bekliyor (stokHareketPayload)"),
  satir("UretimIsEmriOlusturV2:alan-buyuk-kucuk:Satirlar", "belgede küçük harfle yazılı; karar bekliyor (uretimIsEmriPayload)"),
  satir("UretimIsEmriOlusturV2:alan-buyuk-kucuk:Satirlar[]", "belgede küçük harfle yazılı; karar bekliyor (uretimIsEmriPayload)"),
  satir("UretimIsEmriOlusturV2:alan:Satirlar[].UrunKodu", "belgede yok; karar bekliyor (uretimIsEmriPayload)"),
  satir("UretimIsEmriOlusturV2:alan:Satirlar[].UretilecekMiktar", "belgede yok; karar bekliyor (uretimIsEmriPayload)"),
];
