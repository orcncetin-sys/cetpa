import type { MikroFaturaGonderimi } from './lib/faturaGonderimi';
import type {
  ONAY_DURUMLARI, ONAY_TURLERI, ONAY_ONCELIKLERI, HUKUK_KATEGORILERI, HUKUK_ACILIYETLERI,
} from './lib/onayKurali';
export enum UserRole {
  Admin = 'Admin',
  Manager = 'Manager',
  Sales = 'Sales',
  Logistics = 'Logistics',
  Accounting = 'Accounting',
  HR = 'HR',
  Purchasing = 'Purchasing',
  B2B = 'B2B',
  Dealer = 'Dealer',
  Legal = 'Legal',
  Corporate = 'Corporate',
  Quality = 'Quality'
}

export type CustomerType = 'B2B' | 'Retail';
export type PriceTier = 'Retail' | 'B2B Standard' | 'B2B Premium' | 'Dealer';

export interface Shipment {
  id: string;
  /** Hızlı Sevkiyat'la siparişten açıldıysa o sipariş (OrdersPage yazar) — "siparişin açık sevkiyatı var" kapısı okur. */
  orderId?: string;
  customerName: string;
  destination: string;
  driver: string;
  /** Sevkiyatı taşıyan araç — canlı konum bununla eşleşir. */
  vehicleId?: string;
  /** Sürücü telefonu (araç kaydından kopyalanır). */
  driverPhone?: string;
  cargoFirm: string;
  date: string;
  status: 'Pending' | 'In Transit' | 'Delivered' | 'Cancelled';
  trackingNo: string;
}

export interface InventoryItem {
  id: string;
  sku: string;
  name: string;
  category?: string;
  stockLevel: number;
  quantity?: number;
  lowStockThreshold: number;
  minStock?: number;
  prices: Record<string, number>;
  price?: number;
  costPrice: number;
  costCurrency?: 'TRY' | 'USD' | 'EUR';
  /** Maliyetin dayandığı FATURA TARİHİ (YYYY-MM-DD). Döviz maliyette TL
   *  karşılığı BU tarihin kuruyla hesaplanır — bugünkü kurla değil
   *  (kullanıcı kararı 2026-08-26). Yoksa güncel kura düşülür ve bu
   *  kullanıcıya bildirilir (bkz. src/utils/cost.ts). */
  costDate?: string;
  cost?: number;
  priceCurrency?: 'TRY' | 'USD' | 'EUR';
  location?: string;
  batchNumber?: string;
  expiryDate?: string;
  supplier?: string;
  supplierSku?: string;
  syncedAt?: unknown;
  warehouseId?: string;
  description?: string;
  image?: string;
  [key: string]: unknown;
}

export interface QuotationItem {
  id: string;
  sku: string;
  name: string;
  quantity: number;
  price: number;
  vatRate: number;
  inventoryId?: string;
}

export interface Quotation {
  id: string;
  customerName: string;
  customerEmail?: string;
  items?: QuotationItem[];
  lineItems?: QuotationItem[]; // Some parts use lineItems instead of items
  totalAmount?: number;
  currency?: string;
  status: 'pending' | 'approved' | 'Converted to Order' | string;
  createdAt?: unknown; // Using unknown to handle both Timestamp and string/Date
  leadId?: string;
  notes?: string;
  [key: string]: unknown;
}

export interface OrderLineItem {
  id: string;
  sku: string;
  name: string;
  title?: string;
  quantity: number;
  /** Mikro faturasından türeyen kalemde YOK (çalışma anında `undefined`) — tutar `total`dadır. Okurken `kalemTutari` /
   *  `kalemBirimFiyati` (utils/pano/stokSevkiyat) kullanın, `price × quantity` değil. */
  price: number;
  /** Mikro faturasından türeyen kalemin satır tutarı (KDV DÂHİL — server/mikro/eslemeFatura SiparisSatiri). */
  total?: number | null;
  /** Satır tutarları — KDV hariç; bilinmeyen null. Yazanlar: sürüm-2 Mikro kalemi (eslemeFatura MF_KALEM_SURUMU, 2026-09-25)
   *  ve sipariş penceresi (faturalı sipariş: `netTutar` = satır matrahı, `kdv` = satır KDV'si — fatura gövdesi bu KDV'yi
   *  gönderir; utils/siparisler/siparisKalemFiyati.kayitAlanlari). */
  brutTutar?: number | null;
  iskonto?: number | null;
  netTutar?: number | null;
  kdv?: number | null;
  masraf?: number | null;
  /** Sipariş penceresinden açılan FATURALI siparişin kalemi (utils/siparisler/siparisKalemFiyati.kayitAlanlari): fiyatın
   *  GİRİLDİĞİ birim. `price` her durumda KDV hariç net birimdir; çapa, oran değişince neyin sabit kalacağını belirler. */
  fiyatBirimi?: 'kdvHaric' | 'kdvDahil';
  /** `fiyatBirimi === 'kdvDahil'` iken kullanıcının YAZDIĞI KDV dâhil birim fiyat (yazılan toplam korunur). */
  dahilFiyat?: number;
  /** lib/stokFiyat NetKaynagi — net tutarın nasıl belirlendiği. */
  netKaynagi?: string | null;
  birim?: string | null;
  kalemSurumu?: number;
  costPrice?: number;
  vatRate?: number;
  inventoryId?: string;
  variantId?: string;
}

/**
 * Çevrim içi mağazanın (Shopify) HAM durumları — sunucu webhook eşleyicisi `orders.shopifyRaw`a olduğu gibi yazar.
 * Hepsi `null` olabilir (Shopify alanı boş yollar: gönderilmemiş siparişte `fulfillmentStatus` null'dur).
 * Ekran etiketi: utils/durumEtiketi `odemeDurumuEtiketi` / `kargoDurumuEtiketi` — ham değer ekrana basılmaz.
 */
export interface ShopifyHamDurum {
  /** Shopify `financial_status`: pending | authorized | partially_paid | paid | partially_refunded | refunded | voided. */
  financialStatus?: string | null;
  /** Shopify `fulfillment_status`: null (gönderilmedi) | partial | fulfilled | restocked. */
  fulfillmentStatus?: string | null;
  cancelReason?: string | null;
  cancelledAt?: string | null;
  /** Ödeme geçidinin adı (serbest metin; Shopify `payment_gateway_names`). */
  odemeYontemi?: string | null;
  /** Siparişin toplam vergisi (siparişin KENDİ para biriminde). */
  vergi?: number | null;
  /** Mağaza fiyatları vergi dâhil mi (`taxes_included`). */
  vergiDahil?: boolean | null;
}

export interface Order {
  id: string;
  /**
   * Görünen sipariş no. Çevrim içi mağaza siparişinde Shopify'ın adı ("#1001"); AMA elle girilen sipariş de bu alanı
   * yazar ("SHP-…") — mağaza siparişini ayırt etmek için KULLANILMAZ; ayırt edici `source === 'shopify_webhook'`
   * (utils/siparisler/magazaSiparisi `magazaSiparisiMi`).
   */
  shopifyOrderId?: string;
  /** Cetpa-native sipariş no (ör. SAS-.., MF-<seri><sira>). Shopify siparişinde yok. */
  orderNumber?: string;
  /** Fatura tarihi (YYYY-MM-DD) — faturadan türetilen siparişlerde dolu. */
  orderDate?: string;
  /** 'mikro-fatura' = satış faturasından türetildi (POST /api/mikro/import/faturadan-siparis).
   *  'shopify_webhook' = çevrim içi mağaza siparişi (POST /api/shopify/webhook). */
  source?: string;
  mikroEvrak?: { seri: string; sira: string };
  /** Kaynaksız MF işareti: Mikro'da aynı numarada SATIŞ faturası yok (şartname «Mikro bağlantı B» B2). YALNIZ sunucu yazar / siler
   *  (collections.SUNUCU_TURETILEN_ALANLAR); okuyucular `lib/mfKaynagi.mfKaynaksizMi` ile sorar. `mfKaynaksizGoruldu`: ilk görülme (ISO). */
  mfKaynaksiz?: boolean;
  mfKaynaksizGoruldu?: string;
  customerName: string;
  /**
   * TL tutar. Tip zorunlu diyor ama çalışma anında YOK olabilir: TRY dışı çevrim içi mağaza siparişinde sunucu bu alanı
   * YAZMAZ (tutar `dovizTutar` + `paraBirimi`ndedir; kullanıcı kararı «kur yoksa uydurma yok»). Toplarken
   * `toplaBilinen` / `siparisTutari` kullanın — `?? 0` sahte sıfırdır.
   */
  totalPrice: number;
  status: 'Pending' | 'Processing' | 'Shipped' | 'Delivered' | 'Cancelled';
  trackingNumber?: string;
  /**
   * Teslimat adresinin «KALAN»ı: ilçe, mahalle, sokak (serbest metin). İl `teslimatSehri`nde, ülke `teslimatUlke`dedir.
   * Eski kayıtta ve müşteriden gelen oto-adreste il / ülke de içerebilir (ayrıştırılmaz, göç yok). İSTİSNA — çevrim içi
   * mağaza siparişinde (`source === 'shopify_webhook'`) TAM adres metnidir.
   * TAM ADRES gereken HER yerde `teslimatAdresiMetni(order)` okunur (utils/siparisler/teslimatAdresi) — bu alanı
   * doğrudan basmak ili / ülkeyi düşürür.
   */
  shippingAddress?: string;
  /**
   * Teslimat ÜLKESİ — ISO 3166-1 alpha-2, büyük harf ('TR', 'DE'; Satış Bölgesi `countryCode` ile aynı biçim).
   * Sipariş penceresi yeni kayıtta HER ZAMAN yazar ('TR' dâhil). Kayıtta YOKSA (bu alandan önceki sipariş) okuyan
   * taraf 'TR' sayar: `etkinUlke(order.teslimatUlke)` — doğrudan `=== 'TR'` karşılaştırması eski kaydı kaçırır.
   * Mağaza siparişinde yalnız Shopify `shipping_address.country_code` geçerliyse yazılır; yoksa ülke BİLİNMİYORDUR
   * (düzenleme penceresi «—» gösterir, 'TR' varsaymaz).
   */
  teslimatUlke?: string;
  /**
   * Teslimat İLİ / ŞEHRİ. Sipariş penceresinin yazdığı kayıtta: Türkiye'de 81 il listesinden (src/data/iller) seçilen
   * il adı, başka ülkede serbest yazılan şehir. İSTİSNA — mağaza siparişinde «ilçe / il» metnidir (Online Siparişler
   * liste sütunu); il olarak OKUNMAZ, yapısal şehir için `siparisSehri(order)` kullanılır (mağaza kaydında `null`).
   * Tip `string` ama kayıtta `null` bulunabilir (mağaza eşleyicisi boşalan alanı `null` yazar; düzenlemede boşaltılan il
   * de `null` yazılır) — okuyan taraf `null`'ı ve yalnız boşluktan oluşan metni BOŞ sayar.
   */
  teslimatSehri?: string;
  location?: { lat: number; lng: number };
  syncedAt?: unknown;
  leadId?: string;
  notes?: string;
  /** Sistemin yazdığı, kullanıcının düzenlemediği not (K-MF-SİL): Cetpa'da silinip Mikro'dan yeniden gelen MF
   *  siparişine "… tarafından silinmişti — Mikro'dan yeniden geldi" (POST /api/mikro/import/faturadan-siparis). */
  sistemNotu?: string;
  lineItems?: OrderLineItem[];
  customerType: CustomerType;
  cargoCompany?: string;
  estimatedDelivery?: unknown;
  deliveryZone?: string;
  assignedDriver?: string;
  deliveryPhoto?: string;
  failedReason?: string;
  createdAt?: unknown;
  customerEmail?: string;
  assignedTo?: string | null;
  totalAmount?: number;
  faturali?: boolean;
  faturaTipi?: 'e-fatura' | 'e-arsiv' | 'ihracat' | null;
  kdvOran?: number;
  kdvTutari?: number;
  kdvHaricTutar?: number;
  /** Sipariş penceresinin İŞARETİ (2026-10-03): faturalı sipariş bu pencereden açıldı → kalemlerin `price`'ı KDV HARİÇ net
   *  birimdir ve tutarlar kalemlerden türer (düzenleme formu oran değişince bunu kullanır). DEĞERİ yalnız görünüm notudur:
   *  kayıt anında seçili giriş birimi — kopyası aynı görünümle açılır; tutar hesabını ETKİLEMEZ. Faturasız siparişte yoktur. */
  fiyatGirisi?: 'kdvHaric' | 'kdvDahil';
  /**
   * Mikro `dep_no` — siparişin/sevkiyatın SEVK DEPOSU. `sip_depono` ve
   * `sth_giris/cikis_depo_no` bu değerden yazılır; sunucu bilinmiyorsa 400 döner
   * (VARSAYILAN YOK — 2026-09-05'te sabit `1` her kaydı HAVALİMANI deposuna
   * yazıyordu, stok depo 2'deydi). Kullanıcı AddOrderModal'daki depo seçicisinden
   * seçer; seçilmemiş eski/kanal siparişlerinde alan YOKTUR ve Mikro'ya yazım
   * bilerek reddedilir. Tip dökümü YOK: alan burada ilan edilir (CLAUDE.md).
   */
  depoNo?: number;
  hasInvoice?: boolean;
  mikroFaturaNo?: string;
  mikroFaturaDate?: string;
  ettn?: string;
  /**
   * e-Fatura GÖNDERİM İŞARETİ (2026-10-17, şartname «e-Fatura çift kesim» E1). YALNIZ sunucu yazar ve siler (`/api/db` ile
   * yazılamaz — collections.SUNUCU_TURETILEN_ALANLAR); istemci yalnız okur (düğme, rozet, düzenleme kilidi). Tanım ve bayatlık
   * türetmesi: lib/faturaGonderimi. Alan yok = Mikro'ya hiç gönderilmedi ya da gönderim geri alındı.
   */
  mikroFaturaGonderimi?: MikroFaturaGonderimi;
  irsaliyeNo?: string;
  irsaliyeEttn?: string;
  /**
   * "Bu sevkiyat için Mikro'ya e-İrsaliye YAZILDI." `irsaliyeNo`dan AYRI, çünkü Mikro
   * başarı dönüp numara döndürmeyebilir; o durumda numara uydurulamaz ama mükerrer
   * gönderim de açık bırakılamaz. Tek yazıcısı `irsaliyeSonucYamasi`
   * (src/utils/siparisler/irsaliyeGonder.ts).
   */
  irsaliyeGonderildi?: boolean;
  mikroSynced?: boolean;
  iyzicoPaymentUrl?: string;
  iyzicoToken?: string;
  iyzicoSandbox?: boolean;
  lucaFaturaNo?: string;
  lucaSynced?: boolean;
  // Phase 89: payment tracking
  paid?: boolean;
  paidAt?: unknown;
  paymentMethod?: 'cash' | 'bank_transfer' | 'credit_card' | 'check' | 'other';
  // ── Çevrim içi mağaza siparişi (2026-10-02; yalnız `source === 'shopify_webhook'` kayıtlarında dolu) ──────────
  // Yazıcısı sunucudaki webhook eşleyicisidir (server/kanal/shopifyEsleme); istemci bu alanları YALNIZ okur.
  // Bu siparişlerde `faturali` / `kdvOran` / `kdvTutari` / `kdvHaricTutar` YAZILMAZ: undefined = "fatura durumu
  // Cetpa'da izlenmiyor" (false = "faturasız satış" demek olurdu ve fatura / e-İrsaliye yollarını kapatırdı).
  // Kalemlerde `price` YOKTUR, `quantity` / `total` / `kdv` / `netTutar` null olabilir (okunamayan alan 0 yazılmaz).
  /** Shopify'ın değişmez sayısal sipariş kimliği (`body.id`). Görünen no `shopifyOrderId`dir. */
  shopifyId?: number | string;
  /** Shopify `updated_at` (ISO) — bayat olay karşılaştırması sunucuda; ekranda gösterilmez. */
  shopifyGuncelleme?: string;
  customerPhone?: string;
  // `teslimatSehri` / `teslimatUlke` bu blokta DEĞİL: sipariş penceresi de yazar — `shippingAddress`in yanında ilan edildi
  // (mağaza siparişindeki anlamları orada yazılı).
  /** Müşterinin siparişe yazdığı not (Shopify `note`). İç not `notes`tan AYRIDIR, düzenlenmez. */
  musteriNotu?: string;
  /** Siparişin para birimi (ISO kodu, ör. 'TRY'). */
  paraBirimi?: string;
  /** TRY DIŞI siparişin tutarı, `paraBirimi` cinsinden. Doluysa `totalPrice` YOKTUR (kur çevrilmez). */
  dovizTutar?: number;
  kargoUcreti?: number;
  iskontoToplami?: number;
  shopifyRaw?: ShopifyHamDurum;
}

export type InventoryMovementCategory =
  | 'numune_promosyon'
  | 'fire_hasar'
  | 'konsinye_cikis'
  | 'konsinye_iade'
  | 'sayim_duzeltme'
  | 'depo_transfer'
  | 'arac_transfer'
  | 'lokasyon_atama';

export interface InventoryMovement {
  id: string;
  type: 'in' | 'out';
  productId?: string;
  productName: string;
  sku?: string;
  quantity: number;
  reason?: string;
  note?: string;
  // Yalnizca yeni kayitlarda dolu - eski hareketler icin undefined (geriye donuk uyumlu).
  category?: InventoryMovementCategory;
  companyId?: string | null;
  timestamp: unknown;
  [key: string]: unknown;
}

export interface Consignment {
  id: string;
  productId: string;
  sku: string;
  productName: string;
  recipientName: string;
  quantitySent: number;
  quantitySold: number;
  quantityReturned: number;
  status: 'active' | 'closed';
  notes?: string;
  companyId?: string | null;
  createdAt: unknown;
  updatedAt?: unknown;
}

export interface StockDiscrepancy {
  id: string;
  productId: string;
  sku: string;
  productName: string;
  ourQty: number;
  mikroQty: number;
  diff: number;
  resolved: boolean;
  companyId?: string | null;
  detectedAt: unknown;
}

export interface LeadActivity {
  id: string;
  type: 'Call' | 'Email' | 'Meeting' | 'Note' | 'Visit';
  description: string;
  date: unknown;
  user?: string;
}

export interface VoiceNote {
  id: string;
  url: string;
  createdAt: unknown;
}

export interface Lead {
  id: string;
  name: string;
  company: string;
  email: string;
  phone: string;
  status: 'New' | 'Contacted' | 'Qualified' | 'Proposal' | 'Negotiation' | 'Closed' | 'Closed Won' | 'Closed Lost';
  score?: number;
  notes?: string;
  assignedTo: string;
  createdAt?: unknown;
  updatedAt?: unknown;
  activities?: LeadActivity[];
  customerType: CustomerType;
  taxId?: string;
  taxOffice?: string;
  address?: string;
  /**
   * Müşterinin İLİ — serbest metin, dokümanda bulunabilir: Mikro cari-adres importu `adr_il`'i buraya yazar
   * (server/mikro/eslemeCari; yazım Mikro'daki gibidir — büyük harf, kısaltma, eski ad olabilir; canlı veride
   * ÖLÇÜLMEDİ; adres «en düşük adres no = varsayılan» sezgisiyle seçilir, `addressSource: 'mikro-heuristic'`),
   * ERP / Dynamics cari importları da yazar. Müşteri kartında il girdisi YOKTUR (elle açılan müşteride alan yok).
   * Yeni Sipariş penceresi bundan ili yalnız BİREBİR eşleşmede türetir (`ilBul`, src/data/iller) — emin olunamayan
   * yazımda il boş kalır, kullanıcı seçer.
   */
  city?: string;
  authorizedContact?: string;
  creditLimit?: number;
  paymentTerms?: string;
  sector?: string;
  priceTier?: string;
  voiceNotes?: VoiceNote[];
  nextFollowUpDate?: unknown;
  /**
   * Mikro cari kodu. GERÇEK alan adı `mikroCariKod` — cari import bunu yazıyor
   * (server.ts, Mikro cari upsert'i). `cariKod` tipte duruyordu ama hiçbir
   * yazıcı onu doldurmuyor: e-Fatura/e-İrsaliye gönderiminde `lead.cariKod`
   * daima undefined kalıp cari kodu müşteri ADINA düşüyordu (2026-08-22
   * denetim bulgusu C15). Eski adı geriye dönük uyumluluk için bıraktım.
   */
  mikroCariKod?: string;
  /**
   * Müşteri e-Fatura'ya KAYITLI mı (Mikro `cari_efatura_fl` aynası — cari importu yazar; okunamazsa alan HİÇ yazılmaz).
   * Satış belgesinin tipini bu belirler: kayıtlı → e-Fatura, kayıtsız → e-Arşiv, bilinmiyor → kullanıcıya sorulur
   * (src/utils/siparisler/belgeTipi.ts). Tipte yoktu; okuyanlar cast kullanıyordu.
   */
  eFaturaKayitli?: boolean;
  /** Cari Cetpa'dan Mikro'ya e-Fatura kaydı BİLİNMEDEN gönderildi; `eFaturaKayitli:false` teyitsizdir (belgeTipi.ts). */
  eFaturaKaydiTeyitsiz?: boolean;
  /** @deprecated Yazılmıyor — `mikroCariKod` kullan. */
  cariKod?: string;
}

export type OnayDurumu = (typeof ONAY_DURUMLARI)[number];
export type OnayTuru = (typeof ONAY_TURLERI)[number];
export type OnayOnceligi = (typeof ONAY_ONCELIKLERI)[number];
export type HukukKategorisi = (typeof HUKUK_KATEGORILERI)[number];
export type HukukAciliyeti = (typeof HUKUK_ACILIYETLERI)[number];

/** Onay talebinin tek şeması (`approvalRequests`). Zaman alanları ISO dizesidir. */
export interface OnayTalebi {
  id: string;
  type: OnayTuru;
  title: string;
  description: string;
  status: OnayDurumu;
  priority: OnayOnceligi;
  amount?: number;
  payload?: Record<string, string | number>;
  /** Talebi doğuran kayıt; yalnız sunucu yazar. */
  kaynak?: { tur: string; kimlik: string };
  /** `category` ve `urgency` ile dosya alanları yalnız `type: 'legal'` kaydında bulunur. */
  category?: HukukKategorisi;
  urgency?: HukukAciliyeti;
  fileUrl?: string;
  fileName?: string;
  fileSize?: number;
  requestedByUid: string;
  /** Görünen ad. */
  requestedBy: string;
  requestedByRole: string;
  decidedByUid?: string;
  /** Görünen ad. */
  approvedBy?: string;
  managerNote?: string;
  createdAt: string;
  resolvedAt?: string;
  companyId: string;
}

export interface Employee {
  id: string;
  employeeId?: string;
  mikroPersKod?: string;
  tcId?: string;
  name: string;
  position: string;
  department: string;
  salary: number;
  salaryCurrency?: string;
  startDate: string;
  email: string;
  phone: string;
  status: 'Aktif' | 'Ayrıldı' | 'İzinli';
  role: 'Admin' | 'Manager' | 'Employee';
  city: string;
  createdAt?: unknown;
}

export interface PerformanceReview {
  id: string;
  employeeId: string;
  employeeName: string;
  reviewer: string;
  date: string;
  score: number;
  comments: string;
  status: 'Bekliyor' | 'Onaylandı' | 'Reddedildi';
  approvalStatus: 'Bekliyor' | 'Onaylandı' | 'Reddedildi';
  createdAt?: unknown;
}

export interface Training {
  id: string;
  employeeId: string;
  employeeName: string;
  title: string;
  date: string;
  provider: string;
  status: 'Tamamlandı' | 'Devam Ediyor' | 'Planlandı';
  createdAt?: unknown;
}

export interface TravelRequest {
  id: string;
  employeeId: string;
  employeeName: string;
  destination: string;
  city: string;
  startDate: string;
  endDate: string;
  advanceAmount: number;
  status: 'Bekliyor' | 'Onaylandı' | 'Reddedildi';
  approvalStatus: 'Bekliyor' | 'Onaylandı' | 'Reddedildi';
  notes?: string;
  createdAt?: unknown;
}

export interface LeaveRequest {
  id: string;
  employeeId: string;
  employeeName: string;
  type: 'Yıllık İzin' | 'Hastalık' | 'Mazeret' | 'Diğer';
  startDate: string;
  endDate: string;
  days: number;
  status: 'Bekliyor' | 'Onaylandı' | 'Reddedildi';
  approvalStatus: 'Bekliyor' | 'Onaylandı' | 'Reddedildi';
  notes?: string;
  createdAt?: unknown;
}

export interface Payroll {
  id: string;
  employeeId: string;
  employeeName: string;
  month: number;
  year: number;
  baseSalary: number;
  bonus: number;
  deductions: number;
  deduction?: number; // Added for compatibility with HRModule
  netSalary: number;
  status: 'Ödendi' | 'Bekliyor' | 'Taslak';
  currency?: string;
  createdAt?: unknown;
}

export interface Contract {
  id: string;
  no: string;
  title: string;
  party: string;
  type: string;
  startDate: string;
  endDate: string;
  status: 'Aktif' | 'Yenileme Bekliyor' | 'Süresi Dolan' | 'Taslak';
  value: number;
  currency: string;
  createdAt?: unknown;
}

export interface LegalCase {
  id: string;
  no: string;
  title: string;
  type: string;
  court: string;
  plaintiff: string;
  defendant: string;
  lawyer: string;
  status: 'Devam Ediyor' | 'Kazanılan' | 'Kaybedilen' | 'Temyiz';
  nextHearing?: string;
  amount: number;
  description: string;
  createdAt?: unknown;
}

export interface ComplianceItem {
  id: string;
  title: string;
  isCritical: boolean;
  responsible: string;
  nextDate: string;
  description: string;
  status: 'Uyumlu' | 'Uyumsuz' | 'İncelemede' | 'Planlı';
  createdAt?: unknown;
}

export interface BankAccount {
  id: string;
  bankName: string;
  branch: string;
  accountHolder: string;
  accountNumber: string;
  iban: string;
  currency: 'TRY' | 'USD' | 'EUR';
  /** Bakiye; `null` / yok = BİLİNMİYOR (ekran «—», toplama girmez). Mikro hesabında (`source: 'mikro'`) yalnız gece adımı yazar
   *  (form kilitli; şartname «Mikro bağlantı B» § 3.6). Eski tip `number` yalan söylüyordu: Mikro'nun açtığı hesap `null` taşır. */
  balance?: number | null;
  /** `'mikro'`: Mikro banka tanımından açıldı (import). Elle açılan hesapta yok. */
  source?: string;
  /** Mikro banka hesap kodu (import yazar; gece bakiye eşleşmesinin anahtarı). */
  mikroKod?: string;
  /** Listelerden gizlendi; yalnız `true` gizli sayılır (utils/muhasebe/bankaHesap.gorunurHesapMi). Gece aktarımı yazmaz. */
  gizli?: boolean;
  /** Kartı Mikro'dan silinmiş (yalnız banka aktarımı yazar; kart geri gelirse `false`). */
  mikrodaYok?: boolean;
  mikrodaYokTarihi?: unknown;
  /** Gece bakiye adımının izi (yalnız sunucu yazar — collections.BAKIYE_TURETILEN_ALANLAR). */
  bakiyeZamani?: unknown;
  bakiyeNotu?: string | null;
  accountType: 'Vadesiz' | 'Vadeli' | 'Kredi' | 'Kasa';
  openingBalance?: number;   // dönem/hesap açılış (devir) bakiyesi — hesabın kendi para biriminde
  openingDate?: string;      // açılış bakiyesinin geçerli olduğu tarih (YYYY-MM-DD)
  updatedAt?: unknown;
}

export interface BankTransaction {
  id: string;
  accountId: string;
  accountName: string;
  date: string;
  description: string;
  amount: number;
  type: 'credit' | 'debit';
  /** İşlem sonrası bakiye — kaynak (Mikro/CSV) vermediyse anahtar YOK, ekran '—' (utils/muhasebe/bankaHesap.ts; 2026-09-14). DB'den null da gelebilir: okuyan taraf bilinenSayi ile elesin. */
  balance?: number;
  currency: 'TRY' | 'USD' | 'EUR';
  reference?: string;
  source: 'mikro' | 'manual' | 'import';
  costCenterId?: string;     // maliyet/sorumluluk merkezi (opsiyonel)
  costCenterName?: string;
  /** İşlem saati (`SS:DD`); ekstre vermediyse anahtar yok. */
  time?: string;
  /** Aynı yüklemede, aynı gün içindeki zaman sırası (0'dan). Sunucu yazar. */
  daySeq?: number;
  /** Ekstre yükleme partisi kimliği (geri alma buna bakar). Sunucu yazar. */
  importBatch?: string;
  /** Yüklenen ekstrenin dosya adı. Sunucu yazar. */
  importFile?: string;
  companyId?: string | null;
  createdAt?: unknown;
}

// Banka bakiye raporu kayıtlı filtre şablonu (kaydet/yükle).
export interface BankReportPreset {
  id: string;
  name: string;
  asOf?: string;
  costCenterId?: string;
  companyId?: string | null;
  createdAt?: unknown;
}

export interface JournalEntry {
  id: string;
  date: string;
  fiş: string;
  aciklama: string;
  debitHesap: string;
  alacakHesap: string;
  borc: number;
  alacak: number;
  kdvOran?: number;
  kategori: 'Satış' | 'Alış' | 'Gider' | 'Tahsilat' | 'Ödeme' | 'Diğer';
  isSynced?: boolean;
  createdAt?: unknown;
}

export interface Customer { id: string; name: string; company?: string; email?: string; phone?: string; address?: string; taxNo?: string; taxOffice?: string; notes?: string; createdAt?: unknown; creditLimit?: number; balance?: number; riskGroup?: 'Düşük' | 'Orta' | 'Yüksek'; /** Mikro cari kodu — fatura satırlarında müşteri adını çözmek için. */ mikroCariKod?: string; /** Mikro kartının ikinci unvan satırı. */ unvan2?: string; }
export interface Supplier { id: string; name: string; company?: string; email?: string; phone?: string; address?: string; taxNo?: string; taxOffice?: string; notes?: string; createdAt?: unknown; mikroCariKod?: string; balance?: number; riskGroup?: 'Düşük' | 'Orta' | 'Yüksek'; /** Son cari hareket tarihi (ISO, Mikro faturalarından türetilir — 2026-08-31). */ sonIslem?: string; /** Mikro kartının ikinci unvan satırı. */ unvan2?: string; }
export interface Service { id: string; code: string; name: string; type: 'Ürün' | 'Hizmet'; unitPrice: number; vatRate: number; unit: string; notes?: string; createdAt?: unknown; }
export interface WarehouseItem { id: string; productName: string; sku?: string; quantity: number; warehouseId?: string; location?: string; category?: string; notes?: string; updatedAt?: unknown; }
export interface Transfer { id: string; fromWarehouse: string; toWarehouse: string; productName: string; quantity: number; date: string; notes?: string; status: 'Bekliyor' | 'Tamamlandı' | 'İptal'; createdAt?: unknown; }
export interface Check { id: string; checkNo: string; bankName: string; amount: number; dueDate: string; drawer: string; type: 'Alınan' | 'Verilen'; status: 'Aktif' | 'Bankada' | 'Ciro Edildi' | 'Tahsil Edildi' | 'İade';
  /** Alan yoksa çek sayılır. */ belgeTuru?: 'cek' | 'senet';
  /** Belgeyi veren; keşideci / borçludan farklı olabilir. Silinen metin alanı `null` yazılır (güncelleme birleştirir). */ alinanKisi?: string | null;
  not?: string | null;
  /** Ciro bilgisi yalnız durum «Ciro Edildi» iken doludur; tarih 'YYYY-AA-GG'. */ ciroEdilen?: string | null; ciroTarihi?: string | null;
  /** Listeden seçilen carinin Mikro cari kodu (`alinanKisi` / `ciroEdilen` ile birlikte yazılır). */ alinanKisiCariKod?: string | null; ciroEdilenCariKod?: string | null;
  createdAt?: unknown; }
export interface WaybillItem { productName: string; sku: string; quantity: number; unitPrice: number; taxRate: number; }
export interface Waybill { id: string; waybillNo: string; invoiceNo?: string; party: string; date: string; items: WaybillItem[]; total?: number; status: 'Bekliyor' | 'Tamamlandı' | 'İptal'; type: 'giden' | 'gelen'; warehouseId?: string; createdAt?: unknown; }
export interface Budget { id: string; category: string; amount: number; period: string; }
/** `depoNo`: Mikro `dep_no` — Depo Tanımları import'u yazar (mikroRoutes `warehouses` upsert'i).
 *  Elle açılan depoda YOKTUR; çözümü `utils/muhasebe/depoNo.mikroDepoNo` yapar. */
export interface Warehouse { id: string; name: string; location?: string; manager?: string; notes?: string; depoNo?: number; createdAt?: unknown; }

// Araç filosu — kalıcı (Firestore 'vehicles'). QR-tabanlı depo/araç transferinde
// araçlar da bir "lokasyon" olarak kullanılır (bkz. locationQrValue / parseLocationQr).
export interface Vehicle {
  id: string;
  plate: string;
  driver?: string;
  /** Sürücü telefonu — canlı sevkiyat kartındaki "Ara" düğmesi için.
   *  Araç kaydına DENORMALIZE edilir; `employees` koleksiyonundan OKUNMAZ:
   *  o koleksiyonun RBAC okuma listesinde 'Logistics' yok (rbac.ts), yani
   *  lojistik personeli için sessizce boş gelirdi. */
  driverPhone?: string;
  model?: string;
  status: 'Müsait' | 'Yolda' | 'Bakımda' | 'Arızalı';
  lastService?: string;
  nextService?: string;
  km?: number;
  fuel?: 'Benzin' | 'Dizel' | 'LPG' | 'Elektrik';
  companyId?: string | null;
  createdAt?: unknown;
}

/**
 * Aracın SON bilinen konumu — canlı sevkiyat takibi (2026-08-28).
 *
 * Kaynak: sürücünün telefonundaki tarayıcı GPS'i (kullanıcı kararı). Doküman
 * kimliği = `vehicleId`, yani araç başına TEK kayıt tutulur; izlek (geçmiş
 * rota) SAKLANMAZ. Bu bilinçli: konum geçmişi tutmak KVKK'da ayrı bir
 * aydınlatma ve saklama süresi sorusu doğurur, ve operasyon için "şu an
 * nerede" yetiyor.
 *
 * `updatedAt` KRİTİK: tarayıcı GPS'i yalnız sayfa ön plandayken çalışır;
 * iOS Safari'de sekme arka plana düşünce veya ekran kilitlenince PRATİKTE
 * DURUR. O yüzden arayüz konumun YAŞINA bakar ve eskiyse "konum bayat" der —
 * donmuş bir kurye ikonunu canlıymış gibi göstermez (CLAUDE.md: sahte
 * kesinlik gösterme).
 */
export interface VehiclePosition {
  /** = vehicleId (doküman kimliği) */
  id: string;
  vehicleId: string;
  plate?: string;
  lat: number;
  lng: number;
  /** GPS doğruluk yarıçapı (metre) — tarayıcı verir. */
  accuracyM?: number;
  /** Son güncelleme — bayatlık bunun üzerinden ölçülür. */
  updatedAt?: unknown;
  /** Konumu paylaşan kullanıcı — araç-kullanıcı bağı yok, izlenebilirlik için. */
  sharedByUid?: string | null;
  companyId?: string | null;
}

// Konum-bazlı stok — her depo/araç + ürün için ayrı miktar (Faz 2). Global
// InventoryItem.stockLevel = tüm locationStocks'un toplamı olarak korunur.
export interface LocationStock {
  id: string;              // `${locationType}:${locationId}:${productId}`
  locationType: 'warehouse' | 'vehicle';
  locationId: string;
  locationName?: string;
  productId: string;
  sku?: string;
  productName?: string;
  quantity: number;
  companyId?: string | null;
  updatedAt?: unknown;
}
export interface BoardMeeting { id: string; title: string; date: string; location: string; attendees: string; decisions: string; status: 'Planlandı' | 'Tamamlandı' | 'İptal'; createdAt?: unknown; updatedAt?: unknown; }
export interface AssemblyMeeting { id: string; title: string; date: string; type: 'Olağan' | 'Olağanüstü'; decisions: string; attendees: string; createdAt?: unknown; }
export interface Shareholder { id: string; name: string; shareCount: number; sharePercentage: number; type: 'Gerçek Kişi' | 'Tüzel Kişi'; contact?: string; createdAt?: unknown; updatedAt?: unknown; }
export interface LegalDoc { id: string; title: string; type: string; date: string; status: string; notes?: string; fileUrl?: string; fileName?: string; fileSize?: number; uploadedBy?: string; createdAt?: unknown; }

export interface PriceListItem {
  productId: string;
  name: string;
  sku: string;
  basePrice: number;
  customPrice: number;
}

export interface RouteStop {
  orderId: string;
  customerName: string;
  address: string;
  location: { lat: number; lng: number };
  status: string;
  estimatedMinutes: number;
  sequence: number;
}

export interface PriceList {
  id: string;
  productId?: string;
  productName?: string;
  name?: string;
  description?: string;
  isActive?: boolean;
  items?: PriceListItem[];
  prices?: Record<string, number>;
  notes?: string;
  [key: string]: unknown;
}

export interface LucaConfig {
  apiKey: string;
  companyId: string;
  baseUrl: string;
  lastSync?: string | null;
  connected?: boolean;
  enabled?: boolean;
  updatedAt?: any;
}

export interface MikroConfig {
  enabled: boolean;
  // IDM credentials (Online İşlem Merkezi login → Bearer token)
  idmEmail?: string;
  idmPassword?: string;      // "1234..." from Online İşlem Merkezi
  // Mikro Jump API context (body of every request)
  alias?: string;            // e.g. "XCXY-8332"
  firmaKodu?: string;        // e.g. "01"
  calismaYili?: string;      // e.g. "2026"
  apiKey?: string;           // from Mikro admin portal
  kullaniciKodu?: string;    // e.g. "SRV"
  sifre?: string;            // MD5-hashed server user password
  firmaNo?: number;
  subeNo?: number;
  // Status & metadata
  lastSync?: string | null;
  syncedCount?: number;
  connected?: boolean;
  updatedAt?: unknown;
  // Legacy compat
  accessToken?: string;      // maps to idmPassword
  endpoint?: string;
}

/** Giden webhook yapilandirmasi.
 *  App.tsx ve SettingsPage'de AYRI AYRI tanimliydi (2026-08-26'da birlestirildi);
 *  iki kopya kacinilmaz olarak sapar. */
export type WebhookConfig = { id: string; url: string; events: string[]; enabled: boolean; createdAt?: unknown };
