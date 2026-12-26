/**
 * metinler.ts — testlerin aradığı arayüz metinleri, TEK yerde. Çeviri modüllerinden içe aktarılabilen metin oradan alınır
 * (`src/i18n/*`, `src/translations.ts`, `src/lib/muhasebeMenu.tsx`): arayüz metni değişince test kendiliğinden izler. `App.tsx`
 * bileşen içi sabittir ve içe aktarılamaz: o dizeler burada elle yazılır, her birinin KAYNAK SATIRI yorumdadır (kaynak değişince
 * ilk bakılacak yer burası). Elle yazılan her dize ayrıca bağımsız bir doğrulayıcıdır: içe aktarılan metin tanımsız çıkarsa
 * `metinleriDenetle()` kırmızı verir (tablodan okunan etiket kendini doğrulamasın).
 * Kapsamdaki dil: Türkçe (uygulamanın ilk değeri).
 */
import { oc } from '../../src/i18n/ortak';
import { ac } from '../../src/i18n/accounting';
import { op } from '../../src/i18n/orders';
import { dc } from '../../src/i18n/dashboard';
import { translations } from '../../src/translations';
import { MUHASEBE_MENU } from '../../src/lib/muhasebeMenu';

const tr = translations.tr;
const muhasebeMenuEtiketi = (id: string): string => MUHASEBE_MENU.find(m => m.id === id)?.tr ?? '';

export const METIN = {
  /** Kenar menü: grup düğmeleri (`aside`). */
  menu: {
    pano: oc(true).panel,                       // src/i18n/ortak.ts: panel
    crmSatis: oc(true).crm_satis,               // src/i18n/ortak.ts: crm_satis
    siparisler: oc(true).siparisler,            // src/i18n/ortak.ts: siparisler (CRM grubunun alt ögesi)
    satinAlma: oc(true).satin_alma,             // src/i18n/ortak.ts: satin_alma
    depo: oc(true).depo,                        // src/i18n/ortak.ts: depo (Lojistik grubunun alt ögesi)
    yevmiye: muhasebeMenuEtiketi('yevmiye'),    // src/lib/muhasebeMenu.tsx: MUHASEBE_MENU 'yevmiye'
    mizan: muhasebeMenuEtiketi('mizan'),        // src/lib/muhasebeMenu.tsx: MUHASEBE_MENU 'mizan'
    // Düz dizeler (App.tsx, `sidebarGroups`; içe aktarılamaz):
    lojistikDepo: 'Lojistik & Depo',            // src/App.tsx:5135 civarı (id 'lojistik')
    muhasebeFinans: 'Muhasebe & Finans',        // src/App.tsx:5190 civarı (id 'muhasebe')
    stokYonetimi: 'Stok Yönetimi',              // src/App.tsx:5106 civarı (Envanter grubunun alt ögesi; grup adı oc.envanter)
    envanterGrubu: oc(true).envanter,           // src/i18n/ortak.ts: envanter
  },
  /** Ekran başlıkları (`main` içinde). */
  baslik: {
    pano: 'Cetpa Satış & Lojistik — Genel Özet',        // src/App.tsx:714 (dashT.subtitle; bileşen içi sabit)
    muhasebe: oc(true).muhasebe_finans,                  // src/pages/MuhasebePage.tsx:326 (ModuleHeader başlığı)
    lojistik: oc(true).lojistik_depo,                    // src/pages/OrdersPage.tsx:3122 (ModuleHeader başlığı)
    siparisler: tr.all_orders,                           // src/pages/OrdersPage.tsx:822
    stok: tr.inventory,                                  // src/components/InventoryView.tsx:623
    crm: tr.sales_pipeline,                              // src/pages/CRMPage.tsx:1866
    satinAlma: 'Satınalma Yönetimi',                     // src/components/PurchasingModule.tsx:646 (bileşen içi sabit)
    yevmiyeDefteri: ac(true).journalBook,                // src/i18n/accounting.ts:31
    mizan: ac(true).trialBalance,                        // src/i18n/accounting.ts:13 (sekme başlığı «Mizan»)
  },
  /** Pano «Sipariş Durumu» kartı. */
  siparisDurumu: {
    baslik: oc(true).siparis_durumu,                     // src/i18n/ortak.ts: siparis_durumu
    tumunuGor: dc(true).tumunu_gor_2,                    // src/i18n/dashboard.ts: tumunu_gor_2
    bekliyor: 'Bekliyor',                                // src/pages/DashboardPage.tsx (`statusConfig` labelTR; bileşen içi sabit)
    kargoda: 'Kargoda',                                  // src/pages/DashboardPage.tsx (`statusConfig` labelTR) ve OrdersPage.tsx çipi
  },
  /** Pano «Hızlı Erişim» ve açtığı sipariş penceresi; sipariş listesinin «Tümü» çipi. */
  hizliErisim: {
    baslik: 'Hızlı Erişim',                              // src/App.tsx:717 (dashT.quick_access; bileşen içi sabit)
    yeniSiparis: 'Yeni Sipariş',                         // src/App.tsx:717 (dashT.new_order; bileşen içi sabit)
    muhasebe: 'Muhasebe',                                // src/pages/DashboardPage.tsx (hızlı erişim dizisi)
    pencereBasligi: tr.create_new_order,                 // src/components/AddOrderModal.tsx (translations.ts: create_new_order)
  },
  tumuCipi: 'Tümü',                                      // src/pages/OrdersPage.tsx (durum çipleri `labelTR`)
  /** Ekran içi arama kutuları (yer tutucu) ve bir okuma eyleminin görünür sonucu. */
  ara: {
    adaylar: tr.search_leads,                            // src/pages/CRMPage.tsx (aday arama kutusu; translations.ts: search_leads)
    siparisler: tr.search_orders,                        // src/pages/OrdersPage.tsx:833
    stok: tr.search,                                     // src/components/InventoryView.tsx:653
    depo: `${ac(true).product}...`,                      // src/components/accounting/DepoTab.tsx:46 (`t.product + '...'`)
    mizan: 'Hesap ara...',                               // src/components/accounting/MizanTab.tsx:119 (bileşen içi sabit)
    satinAlma: 'Sipariş no veya tedarikçi ara...',       // src/components/PurchasingModule.tsx:653 (bileşen içi sabit)
  },
  sonuc: {
    adayYok: tr.no_leads_found,                          // translations.ts: no_leads_found (aramaya uyan aday yok)
    mikroFisYok: op(true).mikro_dan_siparis_fisi_gelmedi, // src/i18n/orders.ts: «Mikro Siparişleri» sekmesinin boş durumu
    stokTablosu: tr.product_sku,                         // translations.ts: product_sku («Ürün / SKU» sütun başlığı: ürün listesi tablosu)
    mikroSiparisleri: op(true).mikro_siparisleri,        // src/pages/OrdersPage.tsx:891 (kaynak düğmesi)
    cetpaSiparisleri: op(true).cetpa_siparisleri,        // src/pages/OrdersPage.tsx (kaynak düğmesi; varsayılan sekme)
    // Düz dize (DashboardPage.tsx:675: `${sayi} siparişte ${tutar} ödeme bekliyor`; tutar para birimine göre değişir).
    odemeBekliyor: 'ödeme bekliyor',
  },
  /** Hata sınırı ve yükleniyor metinleri. */
  hata: {
    // src/App.tsx:451: `${tabName} modülünde bir hata oluştu` (sekme düzeyi sınır)
    sekmeSiniri: /modülünde bir hata oluştu/,
    // src/App.tsx:381: «Hata Oluştu» (en üst sınır: bütün uygulama)
    ustSinir: /Hata Oluştu/,
  },
  yukleniyor: 'Modül yükleniyor…',                       // src/App.tsx:5619 (Suspense yedeği; çeviri tablosunda yok)
};

/** Hata sınırı metni (iki düzey): görünürse ekran çökmüştür. */
export const HATA_SINIRI = new RegExp(`${METIN.hata.ustSinir.source}|${METIN.hata.sekmeSiniri.source}`);

/** İçe aktarılan her metin boş olmayan dize olmalı; tanımsız anahtar her düğmeyle eşleşirdi. Ad yolu ile birlikte döner. */
export function metinleriDenetle(): string[] {
  const sorunlar: string[] = [];
  const gez = (ad: string, d: unknown): void => {
    if (typeof d === 'string') { if (d.trim() === '') sorunlar.push(`${ad}: boş dize`); return; }
    if (d instanceof RegExp) return;
    if (d && typeof d === 'object') { for (const [k, v] of Object.entries(d)) gez(`${ad}.${k}`, v); return; }
    sorunlar.push(`${ad}: dize değil (${typeof d})`);
  };
  gez('METIN', METIN);
  return sorunlar;
}
