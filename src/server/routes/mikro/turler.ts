
  /** Satırda regex ile alan anahtarı bul (örnek satırdan tespit) */

  /** Kolon seç: desenleri SIRAYLA dener, ilk eşleşeni döndürür. En SPESİFİK desen
   *  başa yazılır.
   *
   *  Neden gerekli: `findKey` tek bir gevşek desenle ilk eşleşen kolonu döndürür ve
   *  bu sessizce YANLIŞ kolonu seçebilir. Gerçek örnek (2026-08-11'de yakalandı):
   *      findKey(row, /sfiyat_fiyati|fiyat/i)  ->  'sfiyat_Guid'
   *  çünkü "s·fiyat·_Guid" de "fiyat" içeriyor ve Guid ilk kolon. Sonuç:
   *  Number(guid) = NaN -> her satır elenir -> HİÇ fiyat yazılmaz ama iş "başarılı"
   *  görünür. Tam olarak bu projede tekrarlayan sessiz-sıfır arıza sınıfı.
   *
   *  Ek koruma: değer alanı ararken `*_Guid` kolonları atlanır (kimlik alanı asla
   *  tutar/ad/kod değildir). `guidDahil` ile bilinçli olarak açılabilir.
   */

  /** SqlVeriOkuV2 tabanlı liste import — V17'de karşılığı OLMAYAN liste
   *  metotlarının yerine geçer.
   *
   *  Neden: `SiparisListesiV2`, `FaturaListesiV2`, `StokHareketListesiV2`,
   *  `BankaListesiV2`, `KasaListesiV2`, `OdemePlanListesiV2`, `BarkodListesiV2`
   *  Mikro Jump V17'de YOK (Postman koleksiyonu + OpenAPI spec, ikisi de).
   *  V17'nin liste yüzeyi yalnız Stok/Cari listesi + SqlVeriOkuV2. Bu uçlar
   *  eskiden var olmayan metodu çağırıp sessizce boş dönüyordu.
   *
   *  `SELECT *` kullanılıyor: kolon adlarını önceden bilmeye gerek yok, satırlar
   *  ham haliyle saklanır ve mevcut postProcess/findKey alan tespiti aynen çalışır.
   *  Sayfalama SQL Server'ın OFFSET/FETCH'i ile (ORDER BY zorunlu).
   *
   *  GÜVENLİK: sorgu ham SQL olarak Mikro'ya gider. Tablo/sıralama adı sabit
   *  (kod içinde), tarih ve sayfa boyutu sqlTarih/sqlTamsayi ile KATI doğrulanır.
   *  İstemciden gelen hiçbir string doğrudan sorguya girmez.
   */
  /** SQL import'un ÇEKİRDEĞİ — hem HTTP route'u hem gece cron'u bunu çağırır.
   *  2026-07-31'de route handler'ından ayrıldı: cron'dan da koşabilmesi için.
   *  Ayrıntılı gerekçe makeMikroSqlImport'ta. */
  export type SqlImportOpts = {
    route?:       string;
    tablo:        string;              // takma ad içerebilir: "TABLO t"
    siralama:     string;
    collection:   string;
    label:        string;
    tarihKolonu?: string;
    ekKosul?:     string;
    /** SELECT listesi (varsayılan '*'). JOIN'li sorgularda "t.*, x AS y" gibi. */
    secim?:       string;
    /** İstenen kolon adları — çalışma anında INFORMATION_SCHEMA'ya karşı süzülür;
     *  şemada OLMAYAN kolonlar düşürülür, import patlamaz. `secim` yerine kullanılır.
     *  Neden: elle yazılan tek bir yanlış kolon adı ("Invalid column name") TÜM
     *  import'u öldürüyordu — cha_vergi ve cha_ettn ile iki kez yaşandı. */
    secimKolonlari?: string[];
    /** FROM'a eklenecek JOIN ifadesi. Kod içinde SABİT — istemciden gelmez. */
    fromEk?:      string;
    /** SELECT + JOIN'i çalışma anında ŞEMAYA göre üretir (`secim`/`fromEk`'in yerine geçer; kod içinde — istemciden gelmez).
     *  `sema(tablo)` FIRLATMAZ: okunamayan şema `[]` döner — üretici "okunamadı" ile "kolon yok"u AYIRIR (fatura-listesi:
     *  şema okunamadıysa matrah/KDV hiç seçilmez, merge önceki değerleri korur). Notlar koşu özetine (syncLog) eklenir.
     *  Neden (matrah, 2026-09-28): iskonto/masraf/fatura altı iskonto kolon aileleri şemadan gelmeli — sabit metin tahmin olurdu. */
    secimUret?: (sema: (tablo: string) => Promise<string[]>) => Promise<{ secim: string; fromEk: string; notlar: string[] }>;
    /**
     * İptal bayrağı kolonu (ör. 'cha_iptal', 'sth_iptal'). Verilirse import
     * sonrası "iptal süpürgesi" koşar: aynı tarih penceresinde Mikro'da İPTAL
     * EDİLMİŞ satırların GUID'leri çekilir ve yerel kopyaları silinir.
     *
     * NEDEN GEREKLİ (2026-08-22 denetim bulgusu C17): ekKosul iptalleri dışlar,
     * yani bir kayıt önce geçerliyken inip SONRADAN Mikro'da iptal edilirse
     * import onu bir daha HİÇ görmez — `merge: true` de asla silmez. Yerel kopya
     * HAYALET olarak kalır ve ciro/KDV/stok rakamlarına sonsuza dek katılır.
     * Filtre tek başına bu sınıfı çözmez; süpürge çözer.
     */
    iptalKolonu?: string;
    /** Gece cron penceresi (K-B, 2026-09-24): 'tam' = tüm geçmiş her gece; { gun } = son N gün; yoksa cron
     *  politikası (90 gün). Tarih kolonu OLMAYAN 8 tanımda etkisiz (koşul hiç eklenmez → zaten tam).
     *  cari-hareket + fatura-listesi 'tam' (ÖLÇÜLDÜ: 1.594 satır); SIPARISLER/STOK_HAREKETLERI ÖLÇÜLMEDİ →
     *  90 gün KALIR, `SELECT COUNT(*)` ölçülünce 'tam'a alınır. */
    gecePenceresi?: 'tam' | { gun: number };
    /** TERS süpürge (2026-09-25 `mikroIptalFaturalar`; 2026-10-02 `mikroFaturalar`; 2026-11-05 `mikroCariHareketler`; 2026-11-06 `mikroFiyatListeleri`): koşu başarılıysa, sayfa tavanına ÇARPMADIYSA,
     *  üst sınır YOKSA, tüm satırlar GUID taşıyorsa VE Mikro'daki satır SAYISI okunanla tutuyorsa — bu koşunun tarih penceresine
     *  düşen ama sonuçta OLMAYAN kiracı dokümanı silinir (Mikro'da kayıt silindi / koşuldan çıktı / iptali geri alındı).
     *  NEDEN mikroFaturalar'da da: Mikro kayıt SİLEBİLİYOR (satış 325, ölçüm 2026-10-02 — Cetpa'da 709, Mikro'da 708 fatura);
     *  iptal süpürgesi yalnız `<> 0` GUID'leri görür, silinen kayıt yetim kalıp ciro/KDV'ye sonsuza dek katılıyordu.
     *  `iptalKolonu` ile birlikte: iptal listesini TUTAN koleksiyonda KULLANILMAZ (iptal süpürgesi `<> 0` GUID'leri sildiği için
     *  kendi yazdığını silerdi — şartname kapısı D1); geçerli kayıt listesinde (ekKosul `= 0`) güvenlidir, ters süpürge iptal
     *  süpürgesinin sildiğinin üst kümesini siler.
     *  KÜME SAĞLAMASI (şartname kapısı + inceleme 2026-10-02): sayfalar bittikten sonra `SELECT <guid> FROM <tablo> <aynı WHERE>` ile
     *  okunan anlık GUID kümesi, sayfalardan toplanan kümeyle BİREBİR aynı değilse süpürge ATLANIR. Sayfa döngüsü boş sayfada biter;
     *  Mikro bir ara sayfayı hatasız ama BOŞ dönerse ya da koşu sırasında kayıt eklenip silinirse (OFFSET kayması) `allRows` eksik
     *  kalır ve eksik sonuca bakıp silmek geçerli faturaları götürürdü (yalnız adet karşılaştırmak silme yönündeki kaymayı kaçırır).
     *  Küme sorgusu `fromEk`'siz koşar: ters süpürgeli tanımın `ekKosul`u yalnız ANA tabloya başvurmalı (başvurmazsa sorgu hata verir
     *  ve süpürge atlanır — güvenli yön). SİLME TAVANI: 20'den fazla VE pencere içindekilerin %10'undan fazlası silinecekse hiçbiri
     *  silinmez (Mikro bağlantısı yanlış firmaya dönerse tüm kopyaların silinmesine karşı). */
    tersSupurge?: boolean;
    /** Ters süpürge özetinde silinen sayıdan SONRAKİ bütün ifade (ör. `fiyat satırı Mikro'da artık yok, kaldırıldı` →
     *  « — 4 fiyat satırı Mikro'da artık yok, kaldırıldı»). Verilmezse eski iki dal birebir: `iptalKolonu`'lu tanımda «Mikro'da artık
     *  yok (silinmiş ya da koşuldan çıkmış)», `iptalKolonu`'suz tanımda «artık sonuçta yok (iptali geri alındı / silindi)». İkincisi
     *  iptal listesi (`mikroIptalFaturalar`) için yazıldı; iptal kavramı olmayan bir aynada yanlış neden söylerdi (şartname
     *  `.wf/SARTNAME-fiyat-ters-supurge.md` FH8). */
    tersSupurgeNedeni?: string;
    postProcess?: (rows: Record<string, unknown>[], companyId: string) => Promise<string | null>;
  };
  // e-belge satırı → `eBelgeler` şeması: tek kaynak server/mikro/eBelge.ts (yukarıdaki not).
  /** Ortak e-belge liste çekimi (EG1): elle uç ve 03:20 gece adımı AYNI gövdeyi koşar. `req` almaz, denetim satırı YAZMAZ (uçtaki
   *  `writeAuditLog` uçta kalır; gecede tek denetim `geceGunlugu` içindekidir).
   *    • «Yarım liste yazılmaz»: bir sayfa hata verirse o çekimde HİÇBİR belge yazılmaz (`mikroHata`).
   *    • Mikro satır döndürdüğü hâlde satırların HEPSİ kimliksizse bu veri değil OKUMA ARIZASIDIR (alan adı değişmiş): `okumaArizasi`.
   *      Kısmi kimliksizde sonuç `tamam` kalır, nota «⚠ K satır kimliksiz, yazılmadı» eklenir.
   *    • Mikro hatasız yanıt verdi, `Data` dolu ama içinde satır DİZİSİ yoksa bu da `okumaArizasi`dır (EK1); boş dizi / boş nesne meşru «0 kayıt».
   *    • Sayfa tavanına (50) ulaşan çekim `tamam` kalır, nota «⚠ SAYFA TAVANINA ÇARPTI, veri eksik olabilir» eklenir (EK2).
   *    • Mikro `IsError` + tam metin «Listelenecek veri bulunamadı!» yanıtı (13.12.2026'da ölçüldü) meşru boş sayfadır: `tamam`, 0 kayıt.
   *    • `sonZaman` (epoch ms; YALNIZ gece verir, EG6 süre bütçesi): her sayfa çağrısından ÖNCE bakılır; dolduysa hiçbir belge
   *      yazılmadan `mikroHata` «süre bütçesi doldu». Sayfa başına seçeneksiz `mikroPost` (genel zaman aşımı 30 sn) × 50 sayfa
   *      bütçesiz 25 dk sürebilirdi.
   *    • Durum bloğunu (EG4) işlev KENDİ yazar: `basarili` yalnız `tamam` iken true. İstisnada blok başarısız yazılır, istisna
   *      çağırana ulaşır. Mikro'dan yalnız OKUMA. */
  export type EBelgeCekimSonucu =
    | { tur: 'tamam'; yazilan: number; kimliksiz: number; not: string | null }
    | { tur: 'mikroHata'; mesaj: string }
    | { tur: 'okumaArizasi'; satir: number; mesaj: string };
