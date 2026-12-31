/**
 * collections.ts — Koleksiyon görünürlük sınıflandırmasının TEK KAYNAĞI.
 *
 * Hem `server.ts` (çalışma zamanı izolasyonu) hem `scripts/backfill-tenant-companyid.ts`
 * (geriye dönük damgalama) buradan okur. Daha önce liste iki yerde elle
 * kopyalanıyordu ve KAYMIŞTI: 2026-07 boyunca eklenen ~40 koleksiyon backfill
 * scriptine hiç işlenmemişti, yani o koleksiyonların eski satırları etiketsiz
 * kaldı. Yeni koleksiyon eklerken YALNIZ bu dosyayı düzenle.
 *
 * Sınıflar:
 *  - TENANT     → `companyId` ile izole. Etiketsiz eski satır lenient kuralla
 *                 görünür kalır; bu yüzden backfill scripti şart.
 *  - USER_SCOPED→ `userId` ile izole (kullanıcının kendi verisi).
 *  - SERVER_ONLY→ /api/db ve SSE'ye TAMAMEN kapalı. Yalnız sunucu yazar/okur.
 *
 * Hiçbirinde OLMAYAN koleksiyon FİLTRESİZDİR — her kiracıya açıktır. Bu bilinçli
 * bir seçim olmalı (settings, users, subscriptions gibi platform verisi), kaza
 * olmamalı. Kaza olduğunda ne oluyor: 2026-07-30 denetimi cariBalances /
 * stockDiscrepancies / syncJobs / auditLog'u tam bu durumda buldu.
 */
import { FATURA_GONDERIM_ALANI } from './faturaGonderimi';
import { MF_KAYNAGI, MF_KAYNAKSIZ_ALANI, MF_KAYNAKSIZ_GORULDU_ALANI } from './mfKaynagi';
import { MAGAZA_KAYNAGI } from './magazaKaynagi';
import { TAKIP_KODU_ALANI } from './takipKodu';

/** İş verisi — `companyId` ile kiracı bazında izole edilir. */
export const TENANT_COLLECTIONS: readonly string[] = [
  // ── Çekirdek satış/stok/lojistik ──
  'inventory', 'leads', 'orders', 'quotations', 'shipments', 'warehouseItems',
  'warehouses', 'employees', 'customerRisks', 'inventoryMovements', 'priceLists',
  'priceOverrides', 'suppliers', 'purchaseOrders', 'returns', 'recurringOrders',
  'recurringBilling', 'revenueContracts', 'contracts', 'supportTickets',
  'demandRequests', 'productionOrders', 'projectCosts', 'projectTimelines',
  'capacityLines', 'letterOfCredit', 'intercompanyTxns', 'approvalRequests',
  'payrolls', 'leaveRequests', 'warranties', 'workflowTasks', 'categories',
  'commissionRules', 'subeler', 'vergiTakvimi', 'mikroFaturalar', 'mikroCariHareketler',
  // 2026-09-25: Mikro'da İPTAL edilen faturalar — yalnız İptal & İade listesinde okunur, hiçbir hesap okumaz.
  'mikroIptalFaturalar',
  // 2026-08-18: 'mikroSiparisler' ve 'stockCounts' BU LISTEDE DEGILDI —
  // capraz-kiraci sizintisi. Her ikisi de companyId ile DOGRU yaziliyordu
  // (mikroSiparisler'i makeMikroSqlImport, stockCounts'u istemci), ama liste
  // disinda kaldiklari icin OKURKEN hic filtrelenmiyorlardi: B kiracisinin
  // istemcisi A kiracisinin Mikro siparislerini ve sayim kayitlarini
  // gorebiliyordu. Kardes koleksiyonlar (mikroFaturalar, mikroCariHareketler)
  // listedeydi, bu ikisi atlanmisti.
  // Ikinci fayda: injectTenant artik companyId'yi SUNUCUDA zorla dogrusuyla
  // damgaliyor — stockCounts istemcide `companyId: user?.uid` yaziyordu ve
  // davetle baska kiraciya katilmis kullanicida bu deger YANLIS oluyordu.
  'mikroSiparisler', 'stockCounts',
  // Her kiracinin KENDI yedek hedefi (2026-08-21 karari: "her sirket kendi
  // hesabina yedeklesin"). Kiracı-bazli olmak ZORUNDA — A firmasinin yedek
  // ayari B firmasina gorunmemeli. Icerdigi rclone remote ADI sir degildir
  // (jeton sunucudaki rclone.conf'ta durur) ama yine de Admin-only.
  'backupConfigs', 'mikroFiyatListeleri', 'mikroDemirbaslar', 'mikroMaliyetMerkezleri', 'transfers',
  'checks', 'budgets', 'waybills', 'services', 'accountingPeriods', 'taxSummary',
  'productionMetrics', // Phase 615 üretim kalite metrikleri (yerelden kalıcıya, 2026-07-21)
  // Demo→kalıcı göçü batch 2 (2026-07-21): satın alma bütçe/risk, tedarikçi
  // konsinyesi (giden 'consignments'tan FARKLI — gelen mal), kampanya metrikleri
  'purchaseBudgets', 'supplierRisks', 'supplierRatings', 'reportTargets', 'supplierConsignments', 'campaignMetrics',
  'autoInvoiceSchedules', // p591 Oto.Fatura (p640'ın recurringBilling'inden ayrı — şema farklı)
  // Batch 3 (2026-07-21): Siparişler yerel tabloları — mevcut gerçek akışlardan
  // (rmaRequests/orderReturns, supportTickets, ihracatlar) BİLEREK ayrı şemalar
  'salesReturns', 'serviceRequests', 'helpdeskTickets', 'exportShipments',
  'rfqQuotes', 'stockBatches', 'pricingRules', 'qualityChecklist',
  // Batch 4 (2026-07-21): koşu-anlık-görüntüsü + oturum kalıcılığı
  'payrollRuns', 'bankMatchRuns', 'revExpBudgets', 'stockCountSessions',
  'wmsLocations', 'dataRequests', 'vehicles', 'vehiclePositions', 'locationStocks', 'bankReportPresets',
  // ── 2026-06-22 review: eksik tenant-private iş koleksiyonları eklendi ──
  'akreditifler', 'amortismanKayitlari', 'arizalar', 'assemblyMeetings', 'auditItems',
  'bankAccounts', 'bankTransactions', 'boardMeetings', 'bom', 'campaigns', 'cargoTracking',
  'complaints', 'complianceItems', 'cpqQuotes', 'cpqTemplates', 'ctpatRecords',
  'documentTemplates', 'dunningInvoices', 'dunningPolicies', 'eBelgeler', 'eightDRecords',
  'ekipmanlar', 'fiveSRecords', 'fmeaRecords', 'garantiler', 'gumrukBeyannameleri',
  'holdingAccounts', 'holdingEntities', 'holdingIntercompany', 'ihracatlar', 'invoices',
  'isEmirleri', 'ithalatlar', 'jobs', 'journalEntries', 'kaizenRecords', 'kasaHareketleri',
  'kasaKapanislar', 'kasalar', 'legalCases', 'legalDocs', 'lotHareketleri', 'lotKayitlari',
  'machines', 'maliyetKalemleri', 'maliyetMerkezleri', 'masraflar', 'orderReturns',
  'payments', 'payrollEntries', 'performanceReviews', 'pfmeaRecords', 'projects',
  'qcRecords', 'resources', 'revenueSchedules', 'rmaRequests', 'routingTemplates',
  'sabitKiymetBakim', 'sabitKiymetSigorta', 'sabitKiymetler', 'seriNolar', 'servisTalepleri',
  'shareholders', 'skuMappings', 'subeTransferler', 'tahsilatKayitlari', 'tahsilatOdemeleri',
  'tasks', 'taxDeclarations', 'teknisyenler', 'territories', 'timeAttendance', 'trainings',
  'urunAgaclari',
  'travelRequests', 'warehouseBins', 'webhookConfigs', 'wmsCycleCounts', 'wmsTasks', 'workCenters',
  // Entegrasyon senkron logları (firma-bazlı)
  'dynamicsSyncLog', 'logoSyncLog', 'lucaSyncLog', 'sapSyncLog', 'syncLog',
  // İstemci hata logu — append-only; firma-bazlı okuma izolasyonu (PII/stack sızıntısı)
  'clientErrors',
  // ── 2026-07-30 mimari denetimi: filtre DIŞINDA kalmış iş koleksiyonları ──
  // Hepsi zaten companyId yazıyordu; eksik olan tek şey bu kayıttı.
  'cariBalances',        // müşteri bakiyeleri — rakip kiracıya açıktı
  'stockDiscrepancies',  // sayım farkları (istemci zaten companyId ile sorguluyor)
  'syncJobs',            // istemci-yazımlı retry kuyruğu (injectTenant artık damgalar)
  'auditLog',            // denetim kaydı — actor e-postası + alan diff'leri taşır
  // Mikro ham veri aynaları (2026-07-31). Kirli/ham satırlar tipli UI
  // koleksiyonlarını kirletmesin diye ayrı tutulur; temiz doküman postProcess
  // ile ilgili UI koleksiyonuna yazılır.
  'mikroDepolar', 'mikroBankalar', 'mikroKasalar',
  // Ayni Mikro ayna ailesinin atlanmis iki uyesi (2026-08-25 kod incelemesi).
  // Kardeslerinin (mikroDepolar/mikroBankalar/mikroKasalar) hepsi listedeydi,
  // bu ikisi degildi -> filtresiz, yani her kiraci digerinin barkodlarini ve
  // odeme planlarini okuyabiliyordu. Ikisi de /api/mikro/import/{barkod,
  // odeme-plan} ile yaziliyor.
  'barkodlar', 'odemePlanlari',
  // ── 2026-08-25 denetimi: sinifi HIC olmayan iki is koleksiyonu ──
  // Ikisi de "filtresiz" dalina dusuyordu (tenantWhere WHERE eki eklemiyor,
  // rowVisible sonunda `true` donuyor) — yani her kiraci digerlerininkini
  // okuyabiliyordu. Ikisi de ZATEN companyId yaziyordu; eksik olan tek sey
  // bu kayitti. Kardes koleksiyon 'supplierConsignments' (GELEN mal) listedeydi,
  // 'consignments' (GIDEN konsinye: musteri adi + urun + miktar) atlanmisti.
  'consignments',
  // subscriptions: doc id = kullanicinin uid'i. ADMIN_ONLY oldugu icin yalniz
  // Admin/Manager okur, ama kiraci filtresi YOKTU: bir firmanin Admin'i
  // GET /api/db/subscriptions ile TUM firmalarin abonelik/plan kaydini
  // listeleyebiliyordu.
  'subscriptions',
  // companies: firma profili (unvan/sektor/buyukluk), doc id = kurucunun uid'i.
  // App.tsx:1128 onboarding'de yazar. Sinifsiz oldugu icin her kiraci
  // digerlerinin firma bilgisini okuyabiliyordu.
  'companies',
  // Mağaza sipariş talepleri (2026-10-08, kullanıcı kararı K1): talep `orders`'a YAZILMAZ, ayrı koleksiyondur.
  // Kimliksiz mağaza ucu (/api/magaza/siparis-talebi) ham SQL ile yazar ve `companyId`'yi SUNUCU damgalar;
  // istemci yalnız OKUR (rbac.ts `SUNUCU_YAZAR_COLLECTIONS` — yazma / silme Yönetici dâhil herkese kapalı).
  // Müşteri adı / telefonu / adresi taşır: sınıfsız kalsaydı her kiracıya açık olurdu. Kiracı yedeğine dâhildir.
  // Listenin SONUNDA durur — `tenantErisim.test.ts` ilk elemanı örnek kiracı koleksiyonu olarak alıyor.
  'magazaTalepleri',
  // Verilmiş tahsilat makbuzları (şartname «Tahsilat makbuzu» MK6): numara ve içerik sunucuda dondurulur, istemci yalnız OKUR
  // (rbac.ts `SUNUCU_YAZAR_COLLECTIONS`). Müşteri adı / vergi no / tutar taşır. Kiracı yedeğine dâhildir.
  'tahsilatMakbuzlari',
];

/** Kullanıcının kendi verisi — `userId` ile izole. */
/**
 * DIŞ ROL SATIR SÜZGECİ (2026-10-02): koleksiyon → "kaydın sahibi kullanıcı" alanı. Bu koleksiyonlarda dış roller (B2B, Bayi —
 * rbac.EXTERNAL_ROLES; rolü çözülemeyen kullanıcı da) YALNIZ bu alanı kendi uid'ine eşit olan satırı görür / değiştirir; alanı
 * olmayan (etiketsiz) satır dış role GÖRÜNMEZ. İç roller etkilenmez. Kural tek yerde: lib/tenantErisim (`satirAlani`).
 *
 * NEDEN: `orders` dış rollere okuma + yazma açıktı ve sunucuda yalnız KİRACI süzgeci vardı. Bayi kısıtı istemci sorgusundaydı
 * (`where('assignedTo','==',uid)`) — o sorgu sunucuya hiç gitmez, tarayıcı önbelleğinde uygulanır: dış rollü kullanıcı
 * kiracının BÜTÜN siparişlerini (müşteri adı, adres, tutar, e-posta, telefon) alıyor ve değiştirebiliyordu.
 * Her anahtar TENANT koleksiyonu olmalı (collections.test).
 */
export const DIS_ROL_SATIR_ALANI: ReadonlyMap<string, string> = new Map([
  ['orders', 'assignedTo'],
]);

/**
 * DIŞ ROLÜN YAZAMADIĞI ALANLAR (2026-10-09, etkileşim incelemesi): satır süzgeçli koleksiyonda SUNUCUNUN eşleştirme için
 * kullandığı alanlar. Pazar yeri senkronu (`kanalRoutes` Trendyol / Hepsiburada; Shopify webhook işleyicisi server.ts) gelen
 * siparişi `where(<alan>,'==',…)` ile bulup `merge: true` / `update` ile ÜSTÜNE yazar; dış rol bu alanı kendi (assignedTo damgalı) kaydına önceden yazarsa gerçek siparişin
 * müşteri verisi onun kaydına akar. `__` kimlik kapısı bu yolu görmez (eşleşme kimlikle değil alanla). Yazımda bu alanlar
 * dış rol için SESSİZCE düşer (bayi ekranı bunları zaten göndermez; 400 ile ret istemciye alan adlarını öğretirdi); kayıtta
 * ÖNCEDEN varsa önceki değer korunur (PATCH / PUT-merge «yazamaz» demek, «siler» değil). İç rol etkilenmez. Her anahtar DIS_ROL_SATIR_ALANI'nda olmalı (tenantErisim.test). Kural tek yerde: lib/tenantErisim (`kiraciDamgala`).
 */
export const DIS_ROL_YAZAMAZ: ReadonlyMap<string, readonly string[]> = new Map([
  ['orders', ['trendyolOrderNo', 'hepsiburadaOrderId', 'shopifyOrderId']],
]);

/**
 * SAHİP SATIR SÜZGECİ (K10, 2026-10-11): koleksiyon → «kaydı OLUŞTURAN kullanıcı» alanı. Bu koleksiyonlarda kayıt SAHİBİNİNDİR:
 *   • alanı SUNUCU damgalar — oluşturmada oturumun kullanıcısı; istemcinin gönderdiği değer yok sayılır (sessizce ezilir);
 *   • alan güncellemeyle DEĞİŞMEZ (Yönetici de başkasının kaydını kendine alamaz);
 *   • kaydı yalnız sahibi ve Yönetici (rol `Admin`) GÖRÜR / değiştirir / siler — okuma = yazma kuralı, canlı akış dâhil;
 *   • damgasız (kuraldan önce yazılmış) kayıt yalnız Yönetici'ye görünür; Yönetici dokununca sahibi olur.
 * DIS_ROL_SATIR_ALANI'ndan farkı: süzgeç İÇ rollere de uygulanır (Müdür dâhil); muaf tek rol Yönetici'dir.
 *
 * NEDEN (`syncJobs` — yeniden deneme kuyruğu): kuyruğa yazabilen her iç rol, `{ type: 'mikro', payload: { method: 'DekontKaydetV2' … } }`
 * yazıp işi YETKİLİ bir rolün açık oturumuna çalıştırtabiliyordu (yürütücü işi KENDİ kimliğiyle gönderir) — yöntem başına rol
 * kapısı kuyruktan aşılıyordu. Kuyruk gövdesi ayrıca rolün başka yoldan okuyamadığı veriyi taşır (izin talebi, dekont tutarı):
 * okuma da sahibe daraldı. Hedef mimari kuyruğun sunucuya taşınmasıdır (ayrı iş); bu ara çözümdür.
 *
 * Her anahtar TENANT koleksiyonu olmalı ve DIS_ROL_SATIR_ALANI ile kesişmemeli (collections.test). Kural tek yerde:
 * lib/tenantErisim (`satirAlani`, `kiraciDamgala`); istemci yürütücüsü ve bekçi lib/kuyrukSahipligi'nden okur.
 */
export const SAHIP_SATIR_ALANI: ReadonlyMap<string, string> = new Map([
  ['syncJobs', 'sahipUid'],
]);

/** Gece banka / kasa adımının (server/mikro/bankaKasaBakiye) bakiye izi: kaynak (`'mikro-gece'`), zaman, hareket adedi, not.
 *  `bankAccounts` ve `kasalar` için AYNI dört alan; yalnız sunucu yazar (`SUNUCU_TURETILEN_ALANLAR`, şartname «Mikro bağlantı B» BH20). */
export const BAKIYE_TURETILEN_ALANLAR = ['bakiyeKaynagi', 'bakiyeZamani', 'bakiyeHareketAdedi', 'bakiyeNotu'] as const;

/**
 * SUNUCUNUN TÜRETTİĞİ ALANLAR (2026-10-17, şartname «e-Fatura çift kesim» D3): koleksiyon → yalnız SUNUCUNUN yazıp sildiği
 * alanlar. `orders.mikroFaturaGonderimi` e-Fatura gönderim işaretidir (lib/faturaGonderimi): çift resmî belge güvenliği ona
 * dayanır — `/api/db` ile silinse ya da `reddedildi` yazılsa uçuştaki ya da kesilmiş faturanın ikinci kez kesilmesinin yolu
 * açılırdı. Kural (`SAHIP_SATIR_ALANI` kalıbı): ROLDEN BAĞIMSIZ (Yönetici ve süper yönetici dâhil), SESSİZ (403 yok, alan adı
 * öğretilmez), önceki değer KALIR:
 *   • POST — gövdedeki alan düşer;
 *   • PUT / PUT?merge=1 / PATCH (nokta yolu dâhil) — alan gövdeden düşer, çakışma dalında YAZIM ANINDAKİ satır değeri SQL'de
 *     korunur (tenantErisim.sunucuAlanKorumaSql; JS'te okunan önceki değerden geri KONMAZ — araya düşen talebi silerdi);
 *   • cas — `set`'ten düşer; yazım ifadesi de aynı yardımcıdan (`sunucuAlanKorumaSql(coll, '(docs.data || $4::jsonb)')`);
 *   • increment — 400 (server.ts SAHIPLIK_ALANLARI).
 * Sunucunun kendi yazımları doğrudan SQL'dir, bu süzgeçten geçmez. Alan adları SQL'e gömüldüğü için yalnız `[A-Za-z0-9_]`
 * (collections.test). Kural tek yerde: lib/tenantErisim (`kiraciDamgala`, `sunucuAlanKorumaSql`); çit:
 * server/faturaCiftKesim.zincir.test (T23–T25, B1).
 *
 * `ettn` 2026-10-19'dan beri korunur (şartname «fatura gövde + gece MF» § 9.B B1): G3a / H1 onu MF türetme kararında okur —
 * istemcinin yazdığı bir ETTN gece Mikro faturasını bir Cetpa siparişine bağlar ya da bekletmeyi kaldırırdı. İstemcide
 * `orders.ettn` yazan yer yok (EBelgeMerkezi `invoices`'a yazar; ölçüm 2026-10-19). Yazıcılar kaydet geçişi (`faturaGecisiYaz`),
 * `sonuc mikrodaVar` ve `sonuc ettnEkle`; üçü de doğrudan SQL (server/mikro/faturaGonderimi). pgShim `set` / `update` üzerinden
 * `orders.ettn` yazan sunucu yolu yok (grep ölçümü 2026-10-19) — olsaydı bu korumayla sessizce düşerdi. Önceki «meşru istemci
 * yazıcısı» istisnası ölçüyle çürüdü. `mikroFaturaNo` / `hasInvoice` listeye ALINMAZ.
 *
 * 2026-10-19 (şartname «takip kodu + LUCA reddi» TA / LB):
 *   • `takipKodu` (lib/takipKodu) — kimliksiz takip bağlantısının tek sırrı: istemci yazabilseydi bilinen bir kodu başka bir
 *     siparişe koyup o siparişi kimliksiz okuyabilir ya da müşterinin elindeki bağlantıyı öldürebilirdi. Tek yazıcı doğrudan SQL
 *     (server/takipKodu `takipKoduAlVeyaUret`); sunucu içi pgShim yazıcıları değeri korur (silemez).
 *   • `lucaSynced`, `lucaFaturaNo`, `lucaSyncedAt` — LUCA'ya Cetpa'dan aktarılmış siparişin işaretleri; e-Fatura talebi
 *     (server/mikro/faturaGonderimi `FATURA_TALEP_SQL`) bunlarla Mikro'ya ikinci faturayı REDDEDER. Ölçüm 2026-10-19: istemcide bu
 *     alanları YAZAN yer yok (yalnız okuyanlar: MuhasebePage, faturaDurumu, faturaUstBilgisi); sunucunun TEK yazıcısı
 *     `/api/luca/sync/fatura` idi ve LA ile kapandı (uç kayıtlı, 400 döner). İşaretler bundan sonra yalnız eski kayıtlarda kalır.
 *
 * 2026-11-05 (şartname «Mikro bağlantı B» B2 § 4.2, BH20):
 *   • `orders.mfKaynaksiz` / `mfKaynaksizGoruldu` (lib/mfKaynagi): Mikro'da aynı numarada SATIŞ faturası olmayan MF siparişinin
 *     işareti: ciro ve KDV okuyucuları onu dışlar (`mfKaynaksizMi`). İstemci yazabilseydi bir MF siparişini ciroya sokar ya da
 *     ciro dışı bırakırdı. Tek yazıcı / silici doğrudan SQL (routes/mikroRoutes `mfIptalEsle`); pgShim yazıcıları değeri korur.
 *   • `bankAccounts` / `kasalar` bakiye türetme alanları (`BAKIYE_TURETILEN_ALANLAR`): gece banka / kasa adımının izi
 *     (server/mikro/bankaKasaBakiye). 0 → null geçişi ve elle değer koruması (BH2) bu alanlara dayanır; istemci yazabilseydi
 *     korumayı aşardı. Elle açılan hesap bu alanları hiç taşımaz. `balance` / `bakiye` LİSTEYE ALINMAZ: elle hesapta istemcinin
 *     meşru değeridir (Mikro hesabında form kilitler, BH20 bilinçli kabul).
 *
 * 2026-12-29 (şartname «banka hareketleri ekstreden» BE1):
 *   • `bankTransactions.importBatch` / `importFile` / `daySeq`: ekstre yüklemesinin parti izi ve gün içi sırası. Geri alma ucu
 *     parti kimliğine güvenir; istemci yazabilseydi başka satırları bir partiye katabilirdi. Tek yazıcı / silici doğrudan SQL
 *     (server/routes/bankaEkstreRoutes).
 */
export const SUNUCU_TURETILEN_ALANLAR: ReadonlyMap<string, readonly string[]> = new Map<string, readonly string[]>([
  ['orders', [FATURA_GONDERIM_ALANI, 'ettn', TAKIP_KODU_ALANI, 'lucaSynced', 'lucaFaturaNo', 'lucaSyncedAt', MF_KAYNAKSIZ_ALANI, MF_KAYNAKSIZ_GORULDU_ALANI]],
  ['bankAccounts', BAKIYE_TURETILEN_ALANLAR],
  ['kasalar', BAKIYE_TURETILEN_ALANLAR],
  ['bankTransactions', ['importBatch', 'importFile', 'daySeq']],
]);

/**
 * KOLEKSİYONA ÖZEL SUNUCU ALANLARI (2026-12-30, şartname «Onay Yönetimi C2» SD3): `SUNUCU_TURETILEN_ALANLAR` ile aynı koruma
 * (gövdeden düşürme, yazım anı SQL koruması, pgShim, artırma reddi — hepsi tenantErisim.sunucuTuretilenAlanlar'dan), ama yalnız
 * KENDİ koleksiyonunda. Ayrı harita: buradaki adlar (`status`, `items` …) başka koleksiyonlarda da geçen genel adlardır; öbür
 * haritanın anahtarları artırma yasağını BÜTÜN koleksiyonlara yayar (server.ts SAHIPLIK_ALANLARI).
 *   • `purchaseOrders`: sipariş onay talebiyle birlikte doğar; durum, onay bağı, içerik, tekrar anahtarı ve teslim / geri alma izi sunucunundur.
 */
export const KOLEKSIYON_SUNUCU_ALANLARI: ReadonlyMap<string, readonly string[]> = new Map<string, readonly string[]>([
  ['purchaseOrders', ['status', 'onay', 'items', 'totalAmount', 'supplier', 'supplierId', 'mikroCariKod', 'orderNumber', 'istekKimligi', 'istekOzeti', 'katkiUidler', 'receivedApplied', 'stokGirisi', 'geriAlmalar']],
]);

/**
 * SESLİ RET (aynı şartname): bu koleksiyonlarda genel `/api/db` yolu yeni satır açmaz ve sunucu alanı taşıyan gövdeyi 409 ile
 * geri çevirir (tenantErisim.sesliRetGerekli); yazım sessizce düşmez. Üyeler TENANT koleksiyonu olmalı (satinAlmaAlanKorumasi.test).
 */
export const SESLI_RET_KOLEKSIYONLARI: ReadonlySet<string> = new Set(['purchaseOrders']);

/**
 * SUNUCUNUN KORUDUĞU KAYNAK DEĞERLERİ (2026-10-19, şartname «sipariş kaynak kapısı» H2): koleksiyon → bir alan ve o alanın YALNIZ
 * SUNUCUNUN yazdığı değerleri. Alan BÜTÜNÜYLE korunmaz (öteki değerler — `Trendyol`, `manual` … — istemciye açık kalır); korunan
 * değerler güvenlik kararı verir:
 *   • `MF_KAYNAGI` ('mikro-fatura', lib/mfKaynagi) — Mikro faturasından türeyen sipariş: raporlar çift sayımı, gece türetmesi
 *     (routes/mikroRoutes) Cetpa siparişini, e-Fatura talebi (server/mikro/faturaGonderimi) ikinci resmî belgeyi bununla ayırır;
 *   • `MAGAZA_KAYNAGI` ('shopify_webhook', lib/magazaKaynagi) — çevrim içi mağaza siparişi: e-Fatura reddi, kimliksiz takip ucunda
 *     gizleme ve LUCA reddi (server.ts) bununla karar verir.
 * Kural (`SUNUCU_TURETILEN_ALANLAR` ile AYNI katman; ROLDEN BAĞIMSIZ — Yönetici ve süper yönetici dâhil —, SESSİZ):
 *   • gelen korunan değer HER yazımda düşer (POST, PUT, PUT?merge=1, PATCH — nokta yolu dâhil —, cas); JS'te asla EKLENMEZ;
 *   • satırda korunan değer VARSA yazımdan sonra da KALIR (gelen başka değer, `null`, tam değiştirmede alanın yokluğu fark etmez):
 *     YAZIM ANINDAKİ satırdan SQL'de (tenantErisim.sunucuAlanKorumaSql — TEK YÖNLÜ: yalnız `docs.data`ya bakar, gelen tarafa bakan
 *     dal YOK; pgShim de aynı ifadeyi kullanır ve sunucunun kendi `MF_KAYNAGI` yazımı bozulmaz) ve okunan satırdan JS'te
 *     (tenantErisim.kaynakDegeriniUygula — INSERT dalı: satır okuma ile yazım arasında silindiyse kayıt korunan değerle döner);
 *   • satırda korunan değer YOKSA gelen korunan değer düştükten sonra önceki değer (ya da alanın yokluğu) korunur;
 *   • increment — korunan değer metindir, sayıya çevrilemez: 400 (server.ts, PG `22P02`).
 * Alan adı ve değerler SQL'e gömülür: alan yalnız `[A-Za-z0-9_]`, değer yalnız `[A-Za-z0-9_-]` (aksi fırlatır —
 * tenantErisim.sunucuKaynakDegerleri). Çit: server/siparisKaynakKapisi.zincir.test.
 */
export const SUNUCU_KAYNAK_DEGERLERI: ReadonlyMap<string, { alan: string; degerler: readonly string[] }> = new Map([
  ['orders', { alan: 'source', degerler: [MF_KAYNAGI, MAGAZA_KAYNAGI] }],
]);

export const USER_SCOPED_COLLECTIONS: readonly string[] = [
  'notifications', 'userPrefs', 'userOnboarding', 'aiConsents',
];

/**
 * Yalnız sunucunun yazıp okuduğu koleksiyonlar — /api/db'den ve SSE stream'den
 * TAMAMEN kapalı. Okuma gerekiyorsa süper-admin'e özel bir uç yazılır
 * (örn. opsChecks → GET /api/ops/watchdog).
 *
 * PII taşıyan gönderim logları (alıcı e-postası / telefon / mesaj metni) TENANT
 * yerine buraya konur: ileride bir ekran gerekirse 403 ile GÜRÜLTÜLÜ patlar ve
 * o zaman alanı kırpılmış özel bir uç yazılır — sessizce sızmaz.
 */
export const SERVER_ONLY_COLLECTIONS: readonly string[] = [
  'opsLocks',          // bakım kilidi (bakimKilidi.ts) — script koyar, cron/import uyar; API'ye kapalı
  // 2026-10-02: çevrim içi mağaza (Shopify) bağlantısı — webhook imza sırrı + sipariş kimliği tuzu + bildirim durumu.
  // `settings` sır için güvenli değildi (istemci okuyabiliyor); bu koleksiyonu yalnız routes/shopifyRoutes.ts okur / yazar.
  'shopifyBaglantilari',
  // 2026-09-25 K-MF-SİL: silinen Mikro faturası siparişinin mezarı (silen kişi, zaman, iç not). Yalnız sunucu yazar
  // (/api/mikro/siparis/sil) ve okur (faturadan-sipariş importu) — istemci sahte mezar yazamaz, e-posta dışarı çıkmaz.
  'siparisMezarlari',
  'opsChecks', 'emailLog', 'whatsappMessages', 'waMessageLog',
  // 2026-12-12 YY-1.2: zamanlanmış işlerin koşu kaydı (`server/isKosturucu.ts`) — iş başına başlangıç / bitiş / sonuç / kapalı neden kodu /
  // sayaçlar. Kiracısız: belgede `companyId` / `userId` OLMAZ; kiracı yedeğine girmez. Okuma: bekçi ve ops ucu (`server/isKosulari.ts`).
  'isKosulari',
  // Cerezsiz trafik sayaci (2026-08-28) - gunluk toplamlar, kisisel veri yok.
  // Istemci /api/db'den okuyamaz; super-admin GET /api/trafik/ozet ile okur.
  'trafikGunluk',
  // ── 2026-08-25: SaaS platform verisi — istemcide HIC kullanilmiyor ──
  // Ucu de yalniz super-admin rotalarinca `adminDb` ile yaziliyor (adminDb
  // /api/db'yi ve RBAC'i baypas eder), ama koleksiyonlar /api/db'ye ACIKTI ve
  // hicbir kiraci filtresi yoktu. Olculdu: src/ altinda (server haric) sifir
  // kullanim, yani kapatmak hicbir ekrani kirmaz.
  //   tenantInvoices — iyzicoToken + odeme sayfasi linki + tutar + musteri
  //     e-postasi tasir; ADMIN_ONLY'de DE degildi, yani zero-trust yedegiyle
  //     HERHANGI bir personel rolu (Sales, HR...) tum kiracilarin odeme
  //     linklerini okuyabiliyordu.
  //   companyStatus — kiraci askiya alma durumu.
  //   invites — davet JETONU (bearer benzeri sir) + davetli e-postasi.
  //     Yalniz server.ts:3768/3798 ve superadminRoutes.ts:364 yazar,
  //     /api/invites/redeem okur; hepsi adminDb uzerinden.
  'tenantInvoices', 'companyStatus', 'invites',
  // 2026-10-09 (mağaza dilim 2a, § 3.6): panel belirteci iptali — `magazaPanelIptal/{uid}` = `{ gecersizOnce, companyId }`.
  // Yalnız `src/server/kanal/magazaPanelIptal.ts` okur / yazar (adminDb upsert); /api/db ve akışa kapalı.
  'magazaPanelIptal',
  // 2026-10-21 (şartname «müşteri siparişlerim» K2 / H15): müşteri / bayi hesabının cari BAĞI — `musteriHesaplari/{uid}` =
  // `{ companyId, leadId, cariKod, firma, durum, olusturan, olusturma, guncelleme }`. Yalnız sunucu yazar (src/server/musteriHesap.ts
  // `musteriBagiKur` — `/api/admin/users` ve `/api/admin/musteri-hesaplari/*`) ve okur (mağaza bayi köprüsü). Kiracı yedeğine
  // GİRMEZ (bilinçli): yedekten dönüşte erişim kapalı başlar, Yönetici yeniden bağlar — yedeğe alınsaydı yedekten SONRA kapatılmış
  // erişimler dönüşte yeniden açılırdı. `users` belgesine cari alanı KONMAZ (kişi kendi `users` belgesini yazabiliyor).
  'musteriHesaplari',
  'mikroGonderimleri',   // 2026-10-18 Mikro gönderim defteri (src/server/mikro/gonderimDefteri.ts; şartname yeniden-deneme v3) — yalnız sunucu
  // 2026-11-05 stok kodu göçü (şartname «Mikro bağlantı D» D3 / D4 / DH10): kod eşleri ve geri alma kaydı (tam önce-görüntüler — ürün
  // adı dâhil). Yalnız sunucu yazar / okur (src/server/mikro/stokKodGocuUygula.ts, stokKodGocuKuru.ts); her belge `companyId` taşır,
  // okuyan her sorgu kiracı süzgeçlidir. DH10 «TENANT_COLLECTIONS'a da girer» hükmünden SAPMA: bir koleksiyon iki sınıfta olamaz
  // (collections.test «hiçbir koleksiyon iki sınıfta birden değil»); emsal `mikroGonderimleri`. COLLECTION_PERMISSIONS'a GİRMEZ
  // (DH10: `isAllowed` Admin'e kuraldan önce `true` döner) — /api/db'ye Yönetici dâhil herkese 403.
  'stokKodEsleri', 'stokKodGocuKayitlari',
  // Makbuz ekleri (kaşe ve imza görseli, ticaret sicil no, slogan, kısa ad; belge kimliği kiracı). `settings`'e KONMAZ: genel
  // ayar listesi ve akış yayardı. Yalnız routes/makbuzEkleriRoutes.ts ve makbuzun `basim` ucu okur. Kiracı yedeğine öbür
  // SERVER_ONLY üyeleri gibi GİRMEZ (bilinçli: imza görseli yedek dosyasıyla dışarı çıkmaz); geri yüklemeden sonra yeniden girilir.
  'makbuzEkleri',
];

/**
 * BILEREK SINIFSIZ birakilanlar (2026-08-25 denetiminde tek tek gecildi).
 *
 * Bu dosyanin basligi "sinifsiz koleksiyon her kiraciya aciktir; bu bilincli
 * bir secim olmali, kaza olmamali" diyor — ama o ana kadar bilinclileri
 * kazalardan ayiran bir KAYIT yoktu, dolayisiyla her denetimde ayni adaylar
 * bastan inceleniyordu. Liste artik burada:
 *
 *   users, settings   — platform verisi; kendi sahiplik/maskeleme mantiklari
 *                       var (ownsDoc, pinProtectedUserFields, redactSettings).
 *   paymentHistory    — ADMIN_ONLY; odeme kaydi.
 *   demoRequests,
 *   partnerApplications — PUBLIC_WRITE: kimliksiz halka acik formlar.
 *   testimonials      — pazarlama icerigi. GIRIS ONCESI acilis sayfasindan
 *                       okunur (LandingPage.tsx:1129), yani kiraci kavrami
 *                       yok; TENANT yapmak acilis sayfasini kirardi.
 */
export const DELIBERATELY_UNSCOPED_COLLECTIONS: readonly string[] = [
  'users', 'settings', 'paymentHistory', 'demoRequests', 'partnerApplications', 'testimonials',
];
