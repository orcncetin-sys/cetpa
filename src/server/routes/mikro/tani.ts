import type { Express, Request, Response } from 'express';
import { opsJetonuGecerli } from '../../opsJeton.js';
import {
  getMikroCreds,
  mikroBugun,
  mikroHata,
  mikroKolonlar,
  mikroPost,
  mikroSatirlar,
  mikroSql,
  listeZamanAsimiMs,
  mikroVergiOranlari,
  kolonBul,
  sqlTanimlayici,
} from '../../mikroClient.js';
import { eBelgeDurumSorgulama, eBelgeXml, faturaPdf, gelenFaturaPdf, type OkuyanSecenek, type OkuyanYaniti } from '../../mikro/okuyanIstemci.js';
import { kesimTarihi, kimlikBicimi, maskele, sondaOzeti, yasGun, type GovdeTuru } from '../../mikro/ebelgeGovde.js';
import { birimSapmasiRaporu } from '../../mikro/birimSapmasi.js';
import { matrahTaniRaporu } from '../../mikro/matrahTani.js';
import { faturaListesiSorgusu } from '../../mikro/faturaListesiSorgusu.js';
import { onizlemeSorgulari, baglantiSorgulari, onizlemeSatiri } from '../../mikro/matrahOnizleme.js';
import { FT_ISKONTO_DESENI, SATIR_MASRAF_DESENI, gercekAd } from '../../../lib/faturaMatrahi.js';
import { guidParantezsiz } from '../../../lib/ettn.js';
import { yetimRaporu, guidBicimli, guidAnahtari, type CetpaFatura } from '../../mikro/faturaTani.js';
import { durumDenemesiOzeti, ettnGecerli, hucreleriKes, type DurumDenemesi } from '../../mikro/ebelgeDurumTani.js';
import {
  CETPA_FATURA_SORGUSU,
  CETPA_SIPARIS_SORGUSU,
  SATIR_BAGI,
  chaPlani,
  sthPlani,
  seriGecerli,
  serilerSorgusu,
  eBelgeSorgusu,
  sonBasliklarSorgusu,
  satirOzetiSorgusu,
  serilerBicimle,
  eBelgeBicimle,
  sonBasliklarBicimle,
  cetpaFaturaOzeti,
  cetpaSiparisOzeti,
  sthEkPlani,
  chaEkPlani,
  vergiDeseniSorgusu,
  vergiDeseniBicimle,
  qSatirDeseniSorgusu,
  qSatirDeseniBicimle,
  qBaslikDeseniSorgusu,
  qBaslikDeseniBicimle,
  vergiKolonAdlari,
  vergiTablosuOzeti,
  kuyrukEttnSorgusu,
  kuyrukEttnBicimle,
  FATURASIZ_SIPARIS_SORGUSU,
  leadCariSorgusu,
  leadCariHaritasi,
  faturasizHavuzOzeti,
  SUBE_SORGUSU,
  subeOzeti,
  qIkizAdaylari,
  MF_IKIZ_SIPARIS_SORGUSU,
  MF_IKIZ_FATURA_SORGUSU,
  CETPA_EVRAK_SORGUSU,
  satisCiftSayimOlcumu,
  type SorguPlani,
  type SthPlani,
  type PgSorgu,
  type BaslikOzeti,
} from '../../mikro/seriOzet.js';
import { zamanAsimiMi } from '../../mikro/adaptifSayfalama.js';
import { OB1_SORGULARI } from '../../mikro/bankaKasaBakiye.js';
import { OLCUM_SORGULARI, stokGrupKolonlari, stokGrupDoluluguSql } from '../../mikro/olcumSorgulari.js';
import { iskontoTutarsizlikRaporu, satirKolonPlani } from '../../mikro/iskontoTutarsizlik.js';
import type { MikroRouteCtx } from '../mikroRoutes.js';
import type { ortakKur } from './ortak.js';

export function taniRoutes(app: Express, C: MikroRouteCtx, ortak: ReturnType<typeof ortakKur>): void {
  const { FATURA_EVRAK_KOSULU } = ortak;
  /** GET /api/mikro/sema-kesif — Mikro şemasını keşfetmek için SABİT sorgular.
   *
   *  Neden var: bu şemayı keşfetmek için sürekli sunucuda PowerShell koşturmak
   *  gerekiyordu ve her seferinde bir şey ters gidiyordu (fonksiyon tanımsız,
   *  cd işlememiş, .env bulunamamış). Aynı bilgiyi uygulamadan almak hem hızlı
   *  hem tekrarlanabilir.
   *
   *  GÜVENLİK: sorgular KODDA SABİT, istemciden hiçbir SQL parçası alınmaz —
   *  enjeksiyon yüzeyi yok. /api/ops/summary ile aynı token korumasında.
   *  Yalnız şema/örnek veri döner; toplu iş verisi dökmez (TOP 3/5).
   */
  app.get('/api/mikro/sema-kesif', async (req: Request, res: Response) => {
    if (!opsJetonuGecerli(req, res)) return;
    if (!(await getMikroCreds())) return res.status(503).json({ success: false, notConfigured: true });

    const sorgular: Array<{ ad: string; sql: string }> = [
      { ad: 'faturaBasliklari',
        sql: 'SELECT TOP 3 cha_evrakno_seri, cha_evrakno_sira, cha_evrak_tip, cha_meblag, cha_tarihi FROM CARI_HESAP_HAREKETLERI WHERE cha_evrak_tip = 63 ORDER BY cha_tarihi DESC' },
      { ad: 'satirEvrakTipleri',
        sql: 'SELECT sth_evraktip, COUNT(*) AS adet FROM STOK_HAREKETLERI GROUP BY sth_evraktip ORDER BY COUNT(*) DESC' },
      { ad: 'satirOrnegi',
        sql: 'SELECT TOP 5 sth_evrakno_seri, sth_evrakno_sira, sth_evraktip, sth_vergi, sth_tutar, sth_vergi_pntr, sth_stok_kod FROM STOK_HAREKETLERI ORDER BY sth_tarih DESC' },
      { ad: 'depolar',
        sql: 'SELECT dep_no, dep_adi FROM DEPOLAR ORDER BY dep_no' },
      { ad: 'stokDepoKoduDagilimi',
        sql: "SELECT sto_yer_kod, COUNT(*) AS adet FROM STOKLAR GROUP BY sto_yer_kod ORDER BY COUNT(*) DESC" },
      // code-review #7 DOGRULAMA: STOK_HAREKETLERI'nden per-depo stok (aday tek SQL).
      // Bu ciktinin stok-miktar import'unun depoBreakdown'iyla (GenelAmacliMaliyet
      // polling) ESLESMESI halinde, agir per-SKU-per-depo polling yerine tek grup-SQL'e
      // gecilir. Once sema burada dogrulanmadan import DEGISTIRILMEZ (envanter riski).
      { ad: 'sthDepoKolonOrnegi',
        sql: 'SELECT TOP 5 sth_stok_kod, sth_tip, sth_miktar, sth_giris_depo_no, sth_cikis_depo_no, sth_iptal FROM STOK_HAREKETLERI ORDER BY sth_tarih DESC' },
      // 2026-08-11 MUTABAKAT ARTIĞI: 2367 üründen 2365'i tuttu (semantik DOĞRULANDI),
      // 2'si eksik kaldı — YPR-4160 (327 vs 527) ve VITRA-800-2030 (63 vs 95). İkisi de
      // aynı yönde (dağılım < toplam) → stok var ama bir depoya yazılmamış. Hipotez:
      // depo no NULL/0 ya da sth_tip 0/1 dışında. Bu iki sorgu onu ÖLÇER (tahmin değil).
      // SABİT KIYMET + MALİYET MERKEZİ tablo KEŞFİ (2026-08-11).
      // Bu iki modül için hiç import yok; kullanıcı "ileride kullanacağım" dedi.
      // Tablo adlarını TAHMİN ETMEK yerine INFORMATION_SCHEMA'ya sordurulur —
      // yanlış tablo adı "Invalid object name" ile sorguyu öldürür (cha_vergi /
      // cha_ettn arıza sınıfının tablo sürümü). Çıktı gelince import yazılacak.
      { ad: 'sabitKiymetTabloAdaylari',
        sql: "SELECT TABLE_NAME, (SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS c " +
             "WHERE c.TABLE_NAME = t.TABLE_NAME) AS kolonSayisi " +
             'FROM INFORMATION_SCHEMA.TABLES t WHERE ' +
             "t.TABLE_NAME LIKE '%DEMIRBAS%' OR t.TABLE_NAME LIKE '%SABIT%' OR " +
             "t.TABLE_NAME LIKE '%AMORTISMAN%' OR t.TABLE_NAME LIKE '%KIYMET%' " +
             'ORDER BY TABLE_NAME' },
      { ad: 'maliyetMerkeziTabloAdaylari',
        sql: "SELECT TABLE_NAME, (SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS c " +
             "WHERE c.TABLE_NAME = t.TABLE_NAME) AS kolonSayisi " +
             'FROM INFORMATION_SCHEMA.TABLES t WHERE ' +
             "t.TABLE_NAME LIKE '%MASRAF%' OR t.TABLE_NAME LIKE '%MALIYET%' OR " +
             "t.TABLE_NAME LIKE '%MERKEZ%' OR t.TABLE_NAME LIKE '%PROJE%' " +
             'ORDER BY TABLE_NAME' },
      // FİYAT KAYNAĞI (2026-08-11): 2367 ürünün tamamı ekranda "0 TL" görünüyor.
      // Import iki kaynağı deniyor (satis_fiyatlari[] ve sto_satis_fiyat1..4);
      // bu kurulumda hangisi DOLU, ölçelim — tahminle fiyat yazılmaz.
      { ad: 'fiyatListesiOzet',
        sql: 'SELECT COUNT(*) AS satir, COUNT(DISTINCT sfiyat_stokkod) AS urun, ' +
             'MIN(sfiyat_listesirano) AS minListe, MAX(sfiyat_listesirano) AS maxListe ' +
             'FROM STOK_SATIS_FIYAT_LISTELERI' },
      { ad: 'fiyatListesiOrnek',
        sql: 'SELECT TOP 10 sfiyat_stokkod, sfiyat_listesirano, sfiyat_fiyati ' +
             'FROM STOK_SATIS_FIYAT_LISTELERI WHERE sfiyat_fiyati > 0 ORDER BY sfiyat_stokkod' },
      { ad: 'stokKartiFiyatDolulugu',
        sql: 'SELECT COUNT(*) AS toplamUrun, ' +
             'SUM(CASE WHEN ISNULL(sto_satis_fiyat1,0) > 0 THEN 1 ELSE 0 END) AS fiyat1Dolu, ' +
             'SUM(CASE WHEN ISNULL(sto_satis_fiyat2,0) > 0 THEN 1 ELSE 0 END) AS fiyat2Dolu, ' +
             'SUM(CASE WHEN ISNULL(sto_satis_fiyat3,0) > 0 THEN 1 ELSE 0 END) AS fiyat3Dolu, ' +
             'SUM(CASE WHEN ISNULL(sto_satis_fiyat4,0) > 0 THEN 1 ELSE 0 END) AS fiyat4Dolu ' +
             'FROM STOKLAR' },
      { ad: 'artikDepoNoDagilimi',
        sql: "SELECT sth_tip, ISNULL(CAST(sth_giris_depo_no AS VARCHAR(10)),'NULL') AS giris, " +
             "ISNULL(CAST(sth_cikis_depo_no AS VARCHAR(10)),'NULL') AS cikis, COUNT(*) AS adet, SUM(sth_miktar) AS miktar " +
             "FROM STOK_HAREKETLERI WHERE sth_stok_kod IN ('YPR-4160','VITRA-800-2030') AND ISNULL(sth_iptal,0)=0 " +
             'GROUP BY sth_tip, sth_giris_depo_no, sth_cikis_depo_no ORDER BY sth_tip' },
      { ad: 'artikTipDagilimi',
        sql: 'SELECT sth_stok_kod, sth_tip, COUNT(*) AS adet, SUM(sth_miktar) AS miktar ' +
             "FROM STOK_HAREKETLERI WHERE sth_stok_kod IN ('YPR-4160','VITRA-800-2030') AND ISNULL(sth_iptal,0)=0 " +
             'GROUP BY sth_stok_kod, sth_tip ORDER BY sth_stok_kod, sth_tip' },
      { ad: 'perDepoStokAday',
        sql: 'SELECT TOP 40 sth_stok_kod, depo, SUM(net) AS bakiye FROM (' +
             'SELECT sth_stok_kod, sth_giris_depo_no AS depo, sth_miktar AS net FROM STOK_HAREKETLERI WHERE sth_tip = 0 AND ISNULL(sth_iptal, 0) = 0 ' +
             'UNION ALL ' +
             'SELECT sth_stok_kod, sth_cikis_depo_no AS depo, -sth_miktar AS net FROM STOK_HAREKETLERI WHERE sth_tip = 1 AND ISNULL(sth_iptal, 0) = 0' +
             ') t GROUP BY sth_stok_kod, depo HAVING SUM(net) <> 0 ORDER BY sth_stok_kod' },
      // Gelen (alış) fatura doğrulaması: cha_tip 1 başlığı ile sth_evraktip 3
      // satırı aynı evrak numarasında buluşuyor mu, toplamlar tutuyor mu?
      // İSKONTO KEŞFİ (2026-09-18, kullanıcı bildirimi: fatura altı iskontosu ortalama alış fiyatına girmiyordu).
      // src/lib/stokFiyat.ts satır NET tutarını ayna dokümanındaki `sth_iskonto<N>` alanlarından hesaplıyor; bu
      // sorgular kolonların GERÇEKTEN var olduğunu, TUTAR (₺) taşıdığını ve fatura altı iskontosunun satırlara
      // dağıtıldığını (Σ satır iskontosu ≈ başlık iskontosu) canlı veriyle teyit etmek için. Kolon adı uydurulmaz:
      // ilk iki sorgu INFORMATION_SCHEMA'dan okur; örnek sorgular yoksa "Invalid column" ile yüksek sesle düşer.
      { ad: 'sthIskontoKolonlari',
        sql: "SELECT COLUMN_NAME, DATA_TYPE FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'STOK_HAREKETLERI' " +
             "AND (COLUMN_NAME LIKE 'sth[_]isk%' OR COLUMN_NAME LIKE 'sth[_]masraf%') ORDER BY COLUMN_NAME" },
      { ad: 'chaIskontoKolonlari',
        sql: "SELECT COLUMN_NAME, DATA_TYPE FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'CARI_HESAP_HAREKETLERI' " +
             "AND (COLUMN_NAME LIKE '%isk%' OR COLUMN_NAME LIKE '%aratoplam%') ORDER BY COLUMN_NAME" },
      { ad: 'iskontoluAlisSatirOrnegi',
        sql: 'SELECT TOP 8 sth_evrakno_seri, sth_evrakno_sira, sth_stok_kod, sth_miktar, sth_tutar, sth_vergi, ' +
             'sth_iskonto1, sth_iskonto2, sth_iskonto3, sth_iskonto4, sth_iskonto5, sth_iskonto6 ' +
             'FROM STOK_HAREKETLERI WHERE sth_evraktip = 3 AND ISNULL(sth_iptal, 0) = 0 AND ' +
             '(sth_iskonto1 <> 0 OR sth_iskonto2 <> 0 OR sth_iskonto3 <> 0 OR sth_iskonto4 <> 0 OR sth_iskonto5 <> 0 OR sth_iskonto6 <> 0) ' +
             'ORDER BY sth_tarih DESC' },
      { ad: 'iskontoluAlisBaslikOrnegi',
        sql: 'SELECT TOP 5 cha_evrakno_seri, cha_evrakno_sira, cha_aratoplam, cha_meblag, ' +
             'cha_ft_iskonto1, cha_ft_iskonto2, cha_ft_iskonto3, cha_ft_iskonto4, cha_ft_iskonto5, cha_ft_iskonto6 ' +
             'FROM CARI_HESAP_HAREKETLERI WHERE cha_evrak_tip = 63 AND cha_tip = 1 AND ISNULL(cha_iptal, 0) = 0 AND ' +
             '(cha_ft_iskonto1 <> 0 OR cha_ft_iskonto2 <> 0 OR cha_ft_iskonto3 <> 0 OR cha_ft_iskonto4 <> 0 OR cha_ft_iskonto5 <> 0 OR cha_ft_iskonto6 <> 0) ' +
             'ORDER BY cha_tarihi DESC' },
      { ad: 'alisFaturaBasliklari',
        sql: 'SELECT TOP 3 cha_evrakno_seri, cha_evrakno_sira, cha_tip, cha_meblag, cha_tarihi FROM CARI_HESAP_HAREKETLERI WHERE cha_evrak_tip = 63 AND cha_tip = 1 ORDER BY cha_tarihi DESC' },
      { ad: 'alisSatirOrnegi',
        sql: 'SELECT TOP 5 sth_evrakno_seri, sth_evrakno_sira, sth_evraktip, sth_vergi, sth_tutar, sth_vergi_pntr FROM STOK_HAREKETLERI WHERE sth_evraktip = 3 ORDER BY sth_tarih DESC' },
      // Alış faturası başlığı hangi cha_evrak_tip'te? 63 yalnız satışı tutuyor.
      { ad: 'evrakTipDagilimi',
        sql: 'SELECT cha_evrak_tip, cha_tip, COUNT(*) AS adet, SUM(cha_meblag) AS toplam FROM CARI_HESAP_HAREKETLERI GROUP BY cha_evrak_tip, cha_tip ORDER BY COUNT(*) DESC' },
      // 377/378/380 alış satırlarının başlığı hangi kayıtta? Evrak no ile ara.
      { ad: 'alisEvrakNoBasliklari',
        sql: 'SELECT cha_evrak_tip, cha_tip, cha_evrakno_sira, cha_kod, cha_meblag FROM CARI_HESAP_HAREKETLERI WHERE cha_evrakno_sira IN (377, 378, 380) ORDER BY cha_evrakno_sira' },
      // evrak_tip 0 / tip 1 içindeki 567 kaydın KAÇI gerçekten alış faturası?
      // Gerçek fatura STOK_HAREKETLERI'nde satırı olandır; tahsilat/virman gibi
      // hareketlerin stok satırı OLMAZ. Bu ayrım filtrenin doğruluğunu belirler.
      { ad: 'evrakTip0SatirEslesmesi',
        sql: 'SELECT CASE WHEN sat.sth_evrakno_sira IS NULL THEN 0 ELSE 1 END AS satiriVar, ' +
             'COUNT(*) AS adet, SUM(cha.cha_meblag) AS toplam ' +
             'FROM CARI_HESAP_HAREKETLERI cha ' +
             'LEFT JOIN (SELECT DISTINCT sth_evrakno_seri, sth_evrakno_sira FROM STOK_HAREKETLERI WHERE sth_evraktip = 3) sat ' +
             'ON sat.sth_evrakno_seri = cha.cha_evrakno_seri AND sat.sth_evrakno_sira = cha.cha_evrakno_sira ' +
             'WHERE cha.cha_evrak_tip = 0 AND cha.cha_tip = 1 ' +
             'GROUP BY CASE WHEN sat.sth_evrakno_sira IS NULL THEN 0 ELSE 1 END' },
      // evrak_tip 0 içinde başka ayırt edici alan var mı (cha_cinsi kırılımı)
      { ad: 'evrakTip0CinsDagilimi',
        sql: 'SELECT cha_cinsi, COUNT(*) AS adet, SUM(cha_meblag) AS toplam FROM CARI_HESAP_HAREKETLERI ' +
             'WHERE cha_evrak_tip = 0 AND cha_tip = 1 GROUP BY cha_cinsi ORDER BY COUNT(*) DESC' },
      { ad: 'faturaYonDagilimi',
        sql: 'SELECT cha_tip, COUNT(*) AS adet FROM CARI_HESAP_HAREKETLERI WHERE cha_evrak_tip = 63 GROUP BY cha_tip' },

      // ── 2026-08-01: TARİH FİLTRESİ OLMAYAN SORGULARIN BEDELİ ───────────────
      // Yukarıdaki kırılımlar TÜM tabloyu tarıyor. Ben bunların çıktısını
      // "2026 cirosu" diye sundum; kullanıcı Mikro'nun kendi 01.01.2026–bugün
      // raporuyla karşılaştırınca tutmadı:
      //   Mikro portal raporu (2026) → GELEN 220 belge 13.907.047 ₺
      //                                GİDEN 188 belge  9.360.355 ₺
      //   Benim (tarihsiz) rakamım   → ALIŞ  269 belge 132.737.531 ₺  ✗ 10 kat
      //                                SATIŞ 320 belge  15.630.595 ₺
      // Giden raporda 2026 evrak sıra aralığı 120→321. Yani 2026'da 202 satış
      // belgesi var; "320" bu DB'deki ÖNCEKİ yılları da kapsıyor. Aynı şey alış
      // tarafında da geçerli, üstüne cha_cinsi=6'nın belge başına ortalaması
      // (493k) portal ortalamasının (63k) 8 katı — filtre de şüpheli.
      //
      // Bu yüzden aşağıdaki sorgular YIL BAZLI. Sonuç portal raporuyla
      // karşılaştırılabilir olmadan hiçbir ciro rakamı sunulmayacak.
      { ad: 'y2026_satisOzet',
        sql: "SELECT COUNT(*) AS adet, SUM(cha_meblag) AS toplam, MIN(cha_evrakno_sira) AS ilkSira, " +
             "MAX(cha_evrakno_sira) AS sonSira FROM CARI_HESAP_HAREKETLERI " +
             "WHERE cha_evrak_tip = 63 AND cha_tarihi >= '20260101' AND cha_tarihi < '20270101'" },
      { ad: 'y2026_alisCinsDagilimi',
        sql: "SELECT cha_cinsi, COUNT(*) AS adet, SUM(cha_meblag) AS toplam FROM CARI_HESAP_HAREKETLERI " +
             "WHERE cha_evrak_tip = 0 AND cha_tip = 1 AND cha_tarihi >= '20260101' AND cha_tarihi < '20270101' " +
             "GROUP BY cha_cinsi ORDER BY COUNT(*) DESC" },
      // cha_cinsi=6 GERÇEKTEN alış faturası mı? Örnek satırlara bakmadan
      // "evet" demeyeceğim — bir önceki sefer tam burada yanıldım. En büyük 5
      // kayda bakılıyor: ortalamayı 8 kat şişiren şey buradaysa görünür.
      { ad: 'y2026_cinsi6EnBuyuk',
        sql: "SELECT TOP 5 cha_evrakno_seri, cha_evrakno_sira, cha_kod, cha_meblag, cha_tarihi, " +
             "cha_ebelge_turu, cha_aciklama " +
             "FROM CARI_HESAP_HAREKETLERI WHERE cha_evrak_tip = 0 AND cha_tip = 1 AND cha_cinsi = 6 " +
             "AND cha_tarihi >= '20260101' AND cha_tarihi < '20270101' ORDER BY cha_meblag DESC" },
      // Portal raporu YALNIZ e-faturayı kapsar (e-arşiv ve kağıt fatura orada
      // görünmez). Bu yüzden tie-out'un anahtarı cha_ebelge_turu kırılımı:
      // e-fatura satırlarının toplamı 220 belge/13,9M (alış) ve 188/9,36M
      // (satış) ile örtüşmeli; artan kısım e-arşiv+kağıt olarak açıklanmalı.
      { ad: 'y2026_ebelgeTuruDagilimi',
        sql: "SELECT cha_evrak_tip, cha_tip, cha_ebelge_turu, COUNT(*) AS adet, SUM(cha_meblag) AS toplam " +
             "FROM CARI_HESAP_HAREKETLERI " +
             "WHERE cha_tarihi >= '20260101' AND cha_tarihi < '20270101' " +
             "AND (cha_evrak_tip = 63 OR (cha_evrak_tip = 0 AND cha_cinsi = 6)) " +
             "GROUP BY cha_evrak_tip, cha_tip, cha_ebelge_turu ORDER BY COUNT(*) DESC" },
      { ad: 'tabloSatirSayilari',
        sql: "SELECT 'CARI_HESAP_HAREKETLERI' t, COUNT(*) n FROM CARI_HESAP_HAREKETLERI " +
             "UNION ALL SELECT 'STOK_HAREKETLERI', COUNT(*) FROM STOK_HAREKETLERI " +
             "UNION ALL SELECT 'CARI_HESAPLAR', COUNT(*) FROM CARI_HESAPLAR " +
             "UNION ALL SELECT 'STOKLAR', COUNT(*) FROM STOKLAR " +
             "UNION ALL SELECT 'EBELGE_EVRAK_HAREKETLERI', COUNT(*) FROM EBELGE_EVRAK_HAREKETLERI" },
      // Mikro sipariş fişi sayısı (şartname «Mikro bağlantı A» A7 / AH16, 2026-11-05): «Mikro Siparişleri» sekmesi boş
      // (`mikroSiparisler` 0; `SQL:SIPARISLER` her gece başarılı, 0 kayıt) ve bu sayıyı hiçbir tanı ucu ölçmüyordu; sekmenin
      // kaderi (kullanıcıya soru 16) buna bağlı. AYRI sorgu, yukarıdaki UNION'a EKLENMEZ: tablo okunamazsa yalnız BU satır
      // `{ hata }` döner, öteki sayımlar etkilenmez. Yalnız COUNT; yeni kolon adı yok (tablo adı gece importunda kanıtlı).
      { ad: 'siparisSatirSayisi',
        sql: "SELECT 'SIPARISLER' t, COUNT(*) n FROM SIPARISLER" },
      // GİB / İPTAL KEŞFİ (2026-09-25 kullanıcı isteği: "GİB'den kabul edilmeyen faturaları da çekelim, iptal
      // faturaları iptal olarak görünsün ama başka bir hesaplamaya dahil olmasın"). Bir faturanın GİB ya da alıcı
      // tarafından reddedildiği bilgisi kodun HİÇBİR yerinde okunmuyor; kolon adı TAHMİN EDİLMEZ (cha_vergi /
      // cha_ettn dersi) — önce şema. Yalnız INFORMATION_SCHEMA + kodda zaten kullanılan cha_* kolonları.
      { ad: 'ebelgeTabloAdaylari',
        sql: "SELECT TABLE_NAME, (SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS c WHERE c.TABLE_NAME = t.TABLE_NAME) AS kolonSayisi " +
             "FROM INFORMATION_SCHEMA.TABLES t WHERE t.TABLE_NAME LIKE '%EBELGE%' OR t.TABLE_NAME LIKE '%EFATURA%' " +
             "OR t.TABLE_NAME LIKE '%EARSIV%' OR t.TABLE_NAME LIKE '%GIB%' OR t.TABLE_NAME LIKE '%ZARF%' ORDER BY TABLE_NAME" },
      { ad: 'ebelgeEvrakKolonlari',
        sql: "SELECT COLUMN_NAME, DATA_TYPE FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'EBELGE_EVRAK_HAREKETLERI' ORDER BY ORDINAL_POSITION" },
      { ad: 'ebelgeEvrakOrnek',
        sql: 'SELECT TOP 3 * FROM EBELGE_EVRAK_HAREKETLERI' },
      // TÜM kolonlar (süzgeçsiz): ad deseni Türkçe harmanlamada 'I'/'ı' farkıyla kolon kaçırıp sahte "kolon yok"
      // sonucu verebilirdi (inceleme 2026-09-25). Teşhis ucu — ebelgeEvrakKolonlari ile aynı biçim.
      { ad: 'chaKolonlari',
        sql: "SELECT COLUMN_NAME, DATA_TYPE FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'CARI_HESAP_HAREKETLERI' ORDER BY ORDINAL_POSITION" },
      // Fatura-listesi importuyla AYNI evrak koşulu; iptal kırılımı (bugün iptaller importta elenir, süpürgeyle silinir).
      { ad: 'iptalFaturaDagilimi',
        sql: "SELECT ISNULL(cha_iptal, 0) AS iptal, cha_tip, cha_ebelge_turu, COUNT(*) AS adet, SUM(cha_meblag) AS toplam " +
             "FROM CARI_HESAP_HAREKETLERI WHERE (cha_evrak_tip = 63 OR (cha_evrak_tip = 0 AND cha_cinsi = 6)) " +
             "GROUP BY ISNULL(cha_iptal, 0), cha_tip, cha_ebelge_turu ORDER BY 1, 2, 3" },
      { ad: 'iptalFaturaOrnek',
        sql: "SELECT TOP 10 cha_evrakno_seri, cha_evrakno_sira, cha_evrak_tip, cha_tip, cha_tarihi, cha_meblag, cha_ebelge_turu, cha_kod, cha_aciklama " +
             "FROM CARI_HESAP_HAREKETLERI WHERE ISNULL(cha_iptal, 0) <> 0 AND (cha_evrak_tip = 63 OR (cha_evrak_tip = 0 AND cha_cinsi = 6)) " +
             "ORDER BY cha_tarihi DESC" },
      // Fatura satırlarının iptal kırılımı (sth_iptal ve sth_evraktip kodda zaten kullanılıyor): iptal edilen faturanın
      // satırları da iptal mi işaretleniyor — kalem kaynağı (inventoryMovements) iptalleri importta eliyor.
      { ad: 'faturaSatirIptalDagilimi',
        sql: "SELECT sth_evraktip, ISNULL(sth_iptal, 0) AS iptal, COUNT(*) AS adet FROM STOK_HAREKETLERI " +
             "WHERE sth_evraktip IN (3, 4) GROUP BY sth_evraktip, ISNULL(sth_iptal, 0) ORDER BY 1, 2" },
      // STOK HAREKETİ SINIF DAĞILIMI (SK4, şartname «stok maliyet dökümü» 08.12.2026). Döküm (server/rapor/stokMaliyetDokumu) iadeyi
      // `sth_normal_iade` ile sınıflar ve depo transferini (evrak tipi 2) sınıflandırmaz: transferin `sth_tip` değeri ve iade bayrağının
      // gerçek dağılımı canlıda ÖLÇÜLMEDİ. Bu sorgu onu ölçer; transfer ve iade kuralı çıktıya göre kesinleşir. `depoFarkli`: 1 = giriş
      // deposu ≠ çıkış deposu, 0 = aynı, NULL = depolardan biri boş. Kolon adları kodda kullanılan gerçek adlar (sth_cins /
      // sth_normal_iade: server/mikro/govdeFaturaIrsaliye.ts, seriOzet.ts; depo kolonları: yukarıdaki `sthDepoKolonOrnegi`).
      { ad: 'sthSinifDagilimi',
        sql: 'SELECT sth_evraktip, sth_tip, sth_cins, sth_normal_iade, ' +
             'CASE WHEN sth_giris_depo_no = sth_cikis_depo_no THEN 0 WHEN sth_giris_depo_no <> sth_cikis_depo_no THEN 1 END AS depoFarkli, ' +
             'COUNT(*) AS adet, SUM(sth_miktar) AS miktar FROM STOK_HAREKETLERI WHERE ISNULL(sth_iptal, 0) = 0 ' +
             'GROUP BY sth_evraktip, sth_tip, sth_cins, sth_normal_iade, ' +
             'CASE WHEN sth_giris_depo_no = sth_cikis_depo_no THEN 0 WHEN sth_giris_depo_no <> sth_cikis_depo_no THEN 1 END ' +
             'ORDER BY sth_evraktip, sth_tip, sth_cins, sth_normal_iade' },
      // Ö-B1 (şartname «Mikro bağlantı B» § 3.2 + BH3–BH6, 05.11.2026): banka / kasa bakiye kuralı yazılmadan önceki ölçü. Sorgular
      // ve kolon kanıtı tek yerde (server/mikro/bankaKasaBakiye `OB1_SORGULARI`; çit bankaKasaBakiye.test T-B1-8). Salt okuma.
      ...OB1_SORGULARI,
      // Şartname «ölçüm eki» OE2 (30.12.2026): vade, stok grup ve iş emri ölçüleri (server/mikro/olcumSorgulari). Salt okuma.
      ...OLCUM_SORGULARI,
    ];

    const sonuc: Record<string, unknown> = {};
    for (const q of sorgular) {
      const { rows, hata } = await mikroSql(q.sql);
      sonuc[q.ad] = hata ? { hata } : rows;
    }
    // OE3: grup kolonlarının doluluğu. Kolon adı tahmin edilmez: canlı şemadan süzülür, sonra TEK SELECT (yalnız sayılar).
    const grupKolonlari = stokGrupKolonlari(await mikroKolonlar('STOKLAR'));
    if (grupKolonlari.length) {
      const { rows, hata } = await mikroSql(stokGrupDoluluguSql(grupKolonlari));
      sonuc.stoklarGrupDolulugu = hata ? { hata } : rows;
    } else {
      sonuc.stoklarGrupDolulugu = { hata: 'sema okunamadi' };
    }
    res.json({ success: true, sonuc });
  });
  /** GET /api/mikro/iskonto-tutarsizlik — "Mikro'da iskonto brüte bir kez daha eklenmiş" faturaların TÜM GEÇMİŞİ.
   *
   *  Kullanıcı (2026-09-28): "başka böyle bir kayıt var mı bana bilgi ver". Evrak 420 (SİZGEN) Mikro'da 317.236,50,
   *  e-faturası 202.419 — satır tutarına iskonto bir kez daha eklenmiş. Cetpa'nın stok hareketi aynası yalnız son ~90
   *  günü tuttuğu için Fiyat Karşılaştırma listesi eski faturaları GÖREMEZ; bu uç Mikro'nun kendi tablolarını okur.
   *  sema-kesif ile AYNI token koruması (yalnız başlık — sorgu dizesindeki jeton IIS günlüğüne düşerdi); SALT OKUMA
   *  (SqlVeriOkuV2) — Mikro'ya hiçbir şey YAZMAZ. Kural tek kaynak: lib/stokFiyat.mikroTutarsizliklari
   *  (mikro/iskontoTutarsizlik.ts gruplar). Kolonlar ŞEMADAN (mikroKolonlar): temel kolon eksikse rapor koşmaz, eksikler
   *  adıyla döner — kolon adı TAHMİN EDİLMEZ. Başlık hakemi evrakın TÜM satırlarını ister: iskontolu satırı olan
   *  faturaların bütün satırları okunur. */
  app.get('/api/mikro/iskonto-tutarsizlik', async (req: Request, res: Response) => {
    if (!opsJetonuGecerli(req, res)) return;
    if (!(await getMikroCreds())) return res.status(503).json({ success: false, notConfigured: true });
    try {
      const semaKolonlari = await mikroKolonlar('STOK_HAREKETLERI');
      // STOK_HAREKETLERI'nin sıfır kolonu OLAMAZ: boş liste = şema okunamadı (Mikro erişilemedi / INFORMATION_SCHEMA hatası —
      // mikroKolonlar hatayı yutup [] döner). "Kolon yok" demek sahte bir şema hükmü olur ve kolon adı değiştirmeye yöneltir.
      if (!semaKolonlari.length) {
        return res.status(502).json({ success: false, error: 'Mikro şeması okunamadı (INFORMATION_SCHEMA yanıtı boş/hatalı) — Mikro erişimini/kilidini kontrol edin; kolon adlarını DEĞİŞTİRMEYİN.' });
      }
      const plan = satirKolonPlani(semaKolonlari);
      if (plan.eksik.length) {
        return res.status(500).json({ success: false, error: `STOK_HAREKETLERI şemasında beklenen kolon yok: ${plan.eksik.join(', ')}` });
      }
      if (!plan.iskonto.length) return res.json({ success: true, iskontoKolonuYok: true, faturalar: [], ozet: null });
      // Kolon adları şemadan geldi ve katı desenle süzüldü (^sth_iskonto<rakam>$) — SQL'e yalnız bunlar girer.
      const iskKosul = plan.iskonto.map(k => `ISNULL(x.${k}, 0) <> 0`).join(' OR ');
      const SINIR = 50000;
      const satir = await mikroSql(
        `SELECT TOP ${SINIR} ${plan.secim.map(k => `s.${k}`).join(', ')} FROM STOK_HAREKETLERI s ` +
        'WHERE s.sth_evraktip IN (3, 4) AND ISNULL(s.sth_iptal, 0) = 0 AND EXISTS (SELECT 1 FROM STOK_HAREKETLERI x ' +
        'WHERE x.sth_evraktip = s.sth_evraktip AND x.sth_evrakno_seri = s.sth_evrakno_seri AND x.sth_evrakno_sira = s.sth_evrakno_sira ' +
        `AND ISNULL(x.sth_iptal, 0) = 0 AND (${iskKosul})) ORDER BY s.sth_tarih DESC`,
        // Tüm geçmişi tarayan ağır okuma: global 30 sn değil import sayfalarının uzun zaman aşımı (inceleme 2026-09-28).
        { zamanAsimiMs: listeZamanAsimiMs() },
      );
      if (satir.hata) return res.status(502).json({ success: false, error: `Satırlar okunamadı: ${satir.hata}` });
      const baslik = await mikroSql(
        'SELECT cha.cha_evrakno_seri, cha.cha_evrakno_sira, cha.cha_tip, cha.cha_meblag, cha.cha_iptal, cha.cha_tarihi, cha.cha_kod ' +
        `FROM CARI_HESAP_HAREKETLERI cha WHERE ${FATURA_EVRAK_KOSULU} AND EXISTS (SELECT 1 FROM STOK_HAREKETLERI x ` +
        'WHERE x.sth_evrakno_seri = cha.cha_evrakno_seri AND x.sth_evrakno_sira = cha.cha_evrakno_sira ' +
        `AND x.sth_evraktip = CASE WHEN cha.cha_tip = 0 THEN 4 ELSE 3 END AND ISNULL(x.sth_iptal, 0) = 0 AND (${iskKosul}))`,
        { zamanAsimiMs: listeZamanAsimiMs() },
      );
      if (baslik.hata) return res.status(502).json({ success: false, error: `Fatura başlıkları okunamadı: ${baslik.hata}` });
      const rapor = iskontoTutarsizlikRaporu(satir.rows, baslik.rows);
      // Sınıra dayandıysa en eski faturaların satırları eksik olabilir (başlık hakemi eksik satırla yanlış hüküm verebilir).
      res.json({ success: true, kesildi: satir.rows.length >= SINIR, iskontoKolonlari: plan.iskonto, ...rapor });
    } catch (e) {
      console.error('[mikro/iskonto-tutarsizlik]', e);
      res.status(500).json({ success: false, error: 'Rapor üretilemedi.' });
    }
  });
  /** GET /api/mikro/birim-sapmasi — koli/paket ↔ adet karışıklığı şüphesi taşıyan fatura satırlarının TÜM GEÇMİŞİ.
   *
   *  Kullanıcı (2026-09-28): "DAYSON-DYS.029 alış faturaları 410 ve 394 adet olması gerekirken paket girilmiş. bu tip hata
   *  var mı?". Fiyat Karşılaştırma'nın koli/adet listesi ~90 günlük aynayı okur; bu uç Mikro'nun kendi tablolarını.
   *  iskonto-tutarsizlik ile AYNI kapı ve kolon planı; SALT OKUMA (SqlVeriOkuV2). Kural tek kaynak: lib/stokFiyat.birimSapmalari
   *  (mikro/birimSapmasi.ts rapora çevirir). Medyan ürünün BÜTÜN satırlarını ister → iptal olmayan tüm fatura satırları;
   *  net çözümü (başlık hakemi) için tüm fatura başlıkları. Ürün adı STOKLAR'dan, yalnız şemada sto_kod + sto_isim varsa ve
   *  yalnız listedeki ürünler için; okunamazsa ad null + adHatasi (rapor düşmez). */
  app.get('/api/mikro/birim-sapmasi', async (req: Request, res: Response) => {
    if (!opsJetonuGecerli(req, res)) return;
    if (!(await getMikroCreds())) return res.status(503).json({ success: false, notConfigured: true });
    try {
      const semaKolonlari = await mikroKolonlar('STOK_HAREKETLERI');
      if (!semaKolonlari.length) {
        return res.status(502).json({ success: false, error: 'Mikro şeması okunamadı (INFORMATION_SCHEMA yanıtı boş/hatalı) — Mikro erişimini/kilidini kontrol edin; kolon adlarını DEĞİŞTİRMEYİN.' });
      }
      const plan = satirKolonPlani(semaKolonlari);
      if (plan.eksik.length) {
        return res.status(500).json({ success: false, error: `STOK_HAREKETLERI şemasında beklenen kolon yok: ${plan.eksik.join(', ')}` });
      }
      const SINIR = 50000;
      const satir = await mikroSql(
        `SELECT TOP ${SINIR} ${plan.secim.join(', ')} FROM STOK_HAREKETLERI ` +
        // İkincil sıralama: kesilirse sınır evrak düzeyinde koşudan koşuya aynı kalsın (aynı evrakın satırları arası sıra
        // sabit DEĞİL — sınır bir faturanın ortasına düşebilir; bu durumda zaten kesildi: true ve ürün sayaçları null).
        'WHERE sth_evraktip IN (3, 4) AND ISNULL(sth_iptal, 0) = 0 ORDER BY sth_tarih DESC, sth_evrakno_seri, sth_evrakno_sira DESC',
        { zamanAsimiMs: listeZamanAsimiMs() },
      );
      if (satir.hata) return res.status(502).json({ success: false, error: `Satırlar okunamadı: ${satir.hata}` });
      const baslik = await mikroSql(
        'SELECT cha.cha_evrakno_seri, cha.cha_evrakno_sira, cha.cha_tip, cha.cha_meblag, cha.cha_iptal, cha.cha_tarihi, cha.cha_kod ' +
        `FROM CARI_HESAP_HAREKETLERI cha WHERE ${FATURA_EVRAK_KOSULU}`,
        { zamanAsimiMs: listeZamanAsimiMs() },
      );
      if (baslik.hata) return res.status(502).json({ success: false, error: `Fatura başlıkları okunamadı: ${baslik.hata}` });
      // Sınıra dayandıysa en eski satırlar okunmadı: ürün sayaçları (temiz / değerlendirilemeyen) null döner — medyan eksik
      // satırla hesaplandı ve yalnız eski satırlarda geçen ürün hiçbir sayaçta görünmez (inceleme 2026-09-28).
      const kesildi = satir.rows.length >= SINIR;
      const rapor = birimSapmasiRaporu(satir.rows, baslik.rows, { kesildi });

      const adlar = new Map<string, string>();
      let adHatasi: string | null = null;
      const skular = [...new Set(rapor.satirlar.map(s => s.sku))];
      if (skular.length) {
        const stokKolonlari = await mikroKolonlar('STOKLAR');
        const gercekAd = new Map(stokKolonlari.map(k => [k.toLowerCase(), k]));
        const kodKolonu = gercekAd.get('sto_kod'), adKolonu = gercekAd.get('sto_isim');
        if (kodKolonu && adKolonu) {
          // Değerler Mikro'nun kendi stok kodları; yine de tek tırnak kaçırılır (N'' — Türkçe karakterli kod).
          const kodlar = skular.map(s => `N'${s.replace(/'/g, "''")}'`).join(', ');
          const ad = await mikroSql(`SELECT ${kodKolonu} AS kod, ${adKolonu} AS ad FROM STOKLAR WHERE ${kodKolonu} IN (${kodlar})`);
          if (ad.hata) adHatasi = ad.hata;
          else for (const r of ad.rows) {
            const kod = String(r.kod ?? '').trim(), isim = String(r.ad ?? '').trim();
            if (kod && isim) adlar.set(kod, isim);
          }
        } else adHatasi = stokKolonlari.length ? 'STOKLAR şemasında sto_kod / sto_isim yok' : 'STOKLAR şeması okunamadı';
      }
      res.json({
        success: true, kesildi, adHatasi,
        satirlar: rapor.satirlar.map(s => ({ ...s, ad: adlar.get(s.sku) ?? null })), ozet: rapor.ozet,
      });
    } catch (e) {
      console.error('[mikro/birim-sapmasi]', e);
      res.status(500).json({ success: false, error: 'Rapor üretilemedi.' });
    }
  });
  /** GET /api/mikro/ebelge-durum-tani — GİB durum sorgusunun HAM yanıtı + e-belge kod dağılımı + gönderim kuyruğu günlüğü.
   *
   *  Kullanıcı (2026-09-25): "GİB'den kabul edilmeyen faturaları da çekelim". Ölçüm (sema-kesif 2026-09-28): muhasebe
   *  tablolarında GİB red kolonu YOK; durum EBelgeDurumSorgulamaV2'den gelir ama yanıt alanları hiç ölçülmedi
   *  (mikro/ebelgeDurumTani.ts). Bu uç kural YAZMAZ — ölçer: (1) EBELGE_GONDERIM_KUYRUK_LOG kolonları + son 10 kayıt (durum
   *  sorgularından ÖNCE okunur: tanının kendi izi "son 10"u doldurmasın); (2) giden/gelen faturaların cha_ebelge_turu /
   *  cha_efatura_belge_tipi / cha_ebelge_Islemturu / ETTN var-yok dağılımı; (3) her (tür, belge tipi) grubundan son 2 giden
   *  faturanın durum yanıtı — EBelgeTipi 0 (e-fatura) VE 1 (e-arşiv) HER İKİSİ sorulur, yanıtlar yan yana döner; hangi kodun
   *  hangi türe denk düştüğünü okuyan çıkarır (ilk "başarılı"da durmak, yanlış türün IsError:true döneceği ÖLÇÜLMEMİŞ
   *  varsayımına dayanıyordu — inceleme 2026-09-28). Aynı jeton kapısı; Mikro'ya YAZMAZ, Cetpa'ya YAZMAZ. Kolon adları şemadan
   *  GERÇEK yazımıyla (Türkçe harmanlamada 'cha_ebelge_Islemturu' ≠ küçük harfli yazım). Süre: IIS/ARR ~120 sn'de 502 verir
   *  ve yanıt tek `res.json` ile gittiği için o ana kadarki her şey kaybolur — bütçe İSTEĞİN BAŞINDAN sayılır (100 sn; düzeltme
   *  turu 2026-09-28: önce yalnız durum faziydi, öncesindeki 5 okuma dışarıda kalıyordu). Her SQL okuması en çok 20 sn, her
   *  durum sorgusu en çok 15 sn ve ikisi de KALAN süreyle sınırlı; süre dolunca kalan adımlar "süre bütçesi doldu" ile döner.
   *  Durum sorguları sırayla (Mikro kilidi); zaman aşımında aynı ETTN'nin öbür tipi sorulmaz (tip reddi değil). Sınır:
   *  mikroKolonlar seçenek almaz (genel 30 sn, 10 dk önbellek) — iki şema okuması bütçenin başını yiyebilir, sonrası kısalır.
   *  Bulut modunda stub yanıtında mikroPost bir kez daha dener (çağrı ~2×15 sn); canlı LOKAL modda bu yol yok. */
  app.get('/api/mikro/ebelge-durum-tani', async (req: Request, res: Response) => {
    if (!opsJetonuGecerli(req, res)) return;
    if (!(await getMikroCreds())) return res.status(503).json({ success: false, notConfigured: true });
    const baslangic = new Date().toISOString();
    const TOPLAM_MS = 100000, SQL_MS = 20000, CAGRI_MS = 15000, istekT0 = Date.now();
    const kalan = () => TOPLAM_MS - (Date.now() - istekT0);
    const sureler: Record<string, number> = {};
    try {
      const chaKolonlari = await mikroKolonlar('CARI_HESAP_HAREKETLERI');
      if (!chaKolonlari.length) {
        return res.status(502).json({ success: false, error: 'Mikro şeması okunamadı (INFORMATION_SCHEMA yanıtı boş/hatalı) — kolon adlarını DEĞİŞTİRMEYİN.' });
      }

      // Her okuma kendi hatasını taşır (fırlayan zaman aşımı dâhil): biri düşerse tanının geri kalanı kaybolmasın (inceleme 2026-09-28).
      const sqlGuvenli = async (sql: string, adim: string): Promise<{ rows: Record<string, unknown>[]; hata: string | null }> => {
        if (kalan() < 5000) return { rows: [], hata: 'süre bütçesi doldu — okunmadı' };
        const a0 = Date.now();
        try { return await mikroSql(sql, { zamanAsimiMs: Math.min(SQL_MS, kalan()) }); }
        catch (e) { return { rows: [], hata: e instanceof Error ? `${e.name}: ${e.message}` : String(e) }; }
        finally { sureler[adim] = (sureler[adim] ?? 0) + Date.now() - a0; }
      };

      // (1) Gönderim kuyruğu günlüğü.
      const kuyrukKolonlari = await mikroKolonlar('EBELGE_GONDERIM_KUYRUK_LOG').catch(() => [] as string[]);
      sureler.semaMs = Date.now() - istekT0;                           // iki şema okuması (CHA + kuyruk)
      const kuyruk: Record<string, unknown> = { kolonlar: kuyrukKolonlari, okunamadi: !kuyrukKolonlari.length };
      if (kuyrukKolonlari.length) {
        const sirala = kolonBul(kuyrukKolonlari, /create_date$/i) ?? kolonBul(kuyrukKolonlari, /tarih|date/i);
        const siraGuvenli = sirala && sqlTanimlayici(sirala) ? sirala : null;
        kuyruk.siralama = siraGuvenli;
        const oku = async (sql: string) => { const r = await sqlGuvenli(sql, 'kuyrukMs'); return r.hata ? { hata: r.hata } : hucreleriKes(r.rows); };
        kuyruk.adet = await oku('SELECT COUNT(*) AS adet FROM EBELGE_GONDERIM_KUYRUK_LOG');
        kuyruk.son = await oku(`SELECT TOP 10 * FROM EBELGE_GONDERIM_KUYRUK_LOG${siraGuvenli ? ` ORDER BY ${siraGuvenli} DESC` : ''}`);
      }

      const gercek = new Map(chaKolonlari.map(k => [k.toLowerCase(), k]));
      const kol = (ad: string) => gercek.get(ad.toLowerCase());
      const uuidK = kol('cha_uuid'), turK = kol('cha_ebelge_turu'), tipK = kol('cha_efatura_belge_tipi'), islemK = kol('cha_ebelge_Islemturu');
      const eksik = [['cha_uuid', uuidK], ['cha_ebelge_turu', turK], ['cha_efatura_belge_tipi', tipK], ['cha_ebelge_Islemturu', islemK]]
        .filter(([, k]) => !k).map(([ad]) => ad as string);
      const kodlar = [turK, tipK, islemK].filter((k): k is string => !!k);
      // ETTN tipi ölçülmedi (nvarchar / uniqueidentifier) — metne çevirerek karşılaştır, tip ne olursa olsun çalışsın.
      const ettnMetin = uuidK ? `ISNULL(CAST(cha.${uuidK} AS nvarchar(40)), '')` : null;

      // (2) Dağılım — ETTN var/yok ve iptal kırılımıyla. Sabit ifade GROUP BY'a giremez (SQL Server) — ETTN yoksa kırılım da yok.
      const ettnVar = ettnMetin ? `CASE WHEN ${ettnMetin} = '' THEN 0 ELSE 1 END` : null;
      const grup = ['cha.cha_tip', ...kodlar.map(k => `cha.${k}`), ...(ettnVar ? [ettnVar] : []), 'ISNULL(cha.cha_iptal, 0)'];
      const dagilim = await sqlGuvenli(
        `SELECT cha.cha_tip, ${kodlar.map(k => `cha.${k} AS ${k}, `).join('')}${ettnVar ? `${ettnVar} AS ettnVar, ` : ''}` +
        `ISNULL(cha.cha_iptal, 0) AS iptal, COUNT(*) AS adet, SUM(cha.cha_meblag) AS toplam ` +
        `FROM CARI_HESAP_HAREKETLERI cha WHERE ${FATURA_EVRAK_KOSULU} GROUP BY ${grup.join(', ')} ORDER BY ${grup.join(', ')}`,
        'dagilimMs',
      );

      // (3) Örnek giden faturalar + durum sorgusu (iki tip de; süre bütçeli).
      const ornekler: Array<Record<string, unknown>> = [];
      let ornekHata: string | null = null;
      let t0 = Date.now();
      if (ettnMetin) {
        // Üç kodun HEPSİYLE bölümle: ilk ölçümde (2026-09-28) yalnız tür+belge tipi vardı, 37 faturalık işlem türü 2 grubu örneğe girmedi.
        const bolum = kodlar.length ? `PARTITION BY ${kodlar.map(k => `cha.${k}`).join(', ')} ` : '';
        const orn = await sqlGuvenli(
          `SELECT TOP 8 * FROM (SELECT cha.cha_evrakno_seri, cha.cha_evrakno_sira, cha.cha_tarihi, cha.cha_kod, cha.cha_meblag, ` +
          `${kodlar.map(k => `cha.${k} AS ${k}, `).join('')}${ettnMetin} AS ettn, ` +
          `ROW_NUMBER() OVER (${bolum}ORDER BY cha.cha_tarihi DESC, cha.cha_evrakno_sira DESC) AS sn ` +
          `FROM CARI_HESAP_HAREKETLERI cha WHERE ${FATURA_EVRAK_KOSULU} AND cha.cha_tip = 0 AND ISNULL(cha.cha_iptal, 0) = 0 ` +
          `AND ${ettnMetin} <> '') t WHERE t.sn <= 2 ORDER BY t.sn, t.cha_tarihi DESC`,
          'ornekMs',
        );
        t0 = Date.now();                                               // durumMs yalnız durum sorgularını ölçer
        if (orn.hata) ornekHata = orn.hata;
        for (const f of orn.rows) {
          const ettn = String(f.ettn ?? '').trim();
          const denemeler: DurumDenemesi[] = [];
          const atlanan: Array<{ eBelgeTipi: 0 | 1; neden: string }> = [];
          if (ettnGecerli(ettn)) {
            for (const eBelgeTipi of [0, 1] as const) {
              if (kalan() < CAGRI_MS) { atlanan.push({ eBelgeTipi, neden: 'süre bütçesi doldu' }); continue; }
              const c0 = Date.now();
              try {
                const sonuc = await eBelgeDurumSorgulama({ EBelge: { EFaturaTipi: 0, EBelgeTipi: eBelgeTipi, UUID: ettn } }, { zamanAsimiMs: Math.min(CAGRI_MS, kalan()) });
                denemeler.push({ ...durumDenemesiOzeti(eBelgeTipi, sonuc), sureMs: Date.now() - c0 });
              } catch (e) {
                denemeler.push({ eBelgeTipi, httpOk: false, httpDurum: 0, zarfTuru: 'bos', isError: null,
                  hata: e instanceof Error ? `${e.name}: ${e.message}` : String(e),
                  ustAnahtarlar: [], r0Anahtarlari: [], dataAnahtarlari: [], dataHam: null, govdeHam: null, sureMs: Date.now() - c0 });
                if (zamanAsimiMi(e)) { if (eBelgeTipi === 0) atlanan.push({ eBelgeTipi: 1, neden: 'tip 0 zaman aşımı — tip reddi değil' }); break; }
              }
            }
          }
          ornekler.push({ ...f, ettnGecerli: ettnGecerli(ettn), denemeler, ...(atlanan.length ? { atlanan } : {}) });
        }
      }

      res.json({
        success: true, baslangic, sureler: { ...sureler, durumMs: Date.now() - t0, toplamMs: Date.now() - istekT0 }, eksikKolonlar: eksik,
        dagilim: dagilim.hata ? { hata: dagilim.hata } : dagilim.rows,
        ornekHata, ornekler, kuyruk,
      });
    } catch (e) {
      console.error('[mikro/ebelge-durum-tani]', e);
      res.status(500).json({ success: false, error: 'Tanı üretilemedi.' });
    }
  });
  /** GET /api/mikro/seri-ozet[?seri=S] — «Q serisi» işinin ADIM 0'ı: evrak SERİSİ dağılımının ÖLÇÜMÜ (mikro/seriOzet.ts).
   *
   *  Kullanıcı: Cetpa'da faturasız satış, Mikro'da evrak serisi «Q» olan bir satış faturası kaydıdır. Seri ayarı, yazım ve
   *  raporlar bu ucun CANLI çıktısından SONRA yazılacak (şartname `.wf/SARTNAME-q-serisi-v2.md` Q1-7, Y14, T8). Bu uç kural
   *  YAZMAZ — ölçer; beş bölüm döner:
   *    (1) `seriler`: TÜM seriler için seri × evrak tipi × cinsi × yön → adet, toplam, en eski / en yeni tarih, iptal adedi
   *        (fatura koşulu ÖNCEDEN uygulanmaz; 'F' ve boş serinin gerçek kullanımı da burada — Q2-6);
   *    (2) `eBelge`: istenen seride e-belge kodları × ETTN var / yok × iptal → adet;
   *    (3) `sonBasliklar`: istenen serinin 20 başlığı — «son 20 kayıt» DEĞİL: fatura koşuluna uyanlar ÖNCE, sonra tarih / sıra
   *        (yeniden eskiye); uygulanan kural yanıtta `siralama` — + fatura koşuluna uyan her başlığın stok hareket satır özeti (koşul dışı başlıkta özet YOK, satırlar
   *        `bagDisiSatirlar`'da: evrak tipi + adet + iptal adedi; aynı özeti paylaşan ikiz başlık `satirOzetiPaylasanBaslik` ile işaretli) (Σ tutar, Σ vergi, vergi
   *        işaretçisi ve depo dağılımı — Açık sorular 1: mevcut Q faturaları KDV'li mi);
   *    (4) `cetpa.mikroFaturalar`: Cetpa'daki aynı serili fatura kopyası adedi (kiracı kırılımıyla);
   *    (5) `cetpa.siparisler`: o seriden türemiş MF siparişleri ve `faturali` değer dağılımı (Q6-4 onarımının kapsamı);
   *        `seriYok`: `mikroEvrak.seri`'si olmayan MF adedi (geri doldurma hedefi `true` — QH5-5, yayın notuna).
   *  EK (2026-11-05, şartname `.wf/SARTNAME-q-serisi-v3.md` § 4.3 + QH8-4 / QH8-5 — Dilim 1 sonrası, Dilim 2'den önce okunur):
   *    `olcum.vergiDeseni` (6) giden satış satırı vergi işaretçisi × `sth_vergisiz_fl` × (KDV = 0) — Q3-3 karar kuralı;
   *    `olcum.qSatirDeseni` / `olcum.qBaslikDeseni` (7) serinin satır / başlık sabitleri, gövde sabitlerinden farkı;
   *    `olcum.vergiKolonlari` (8) adı vergi / kdv / istisna içeren kolon ADLARI; `olcum.vergiTablosu` (9) VergiListesiV2 + %0 işaretçisi;
   *    `olcum.kuyrukEttn` (14) serinin fatura başlıklarının ETTN / GUID'i e-belge kuyruğunda geçen satır adedi;
   *    `cetpa.faturasizHavuz` (10) faturasız sipariş ön koşul kapsamı; `cetpa.subeler` (11) kodu 0 şube; `cetpa.qIkizAdayi` (12)
   *    aynı cari + ay faturasız sipariş; `cetpa.satisCiftSayim` (13) Satışlar çift sayımının kesin boyutu. Kimlik dökülmez.
   *  Kolon adları çalışma anında şemadan (mikroKolonlar) GERÇEK yazımıyla; şemada olmayan ad `eksikKolonlar`'da, ona bağlı
   *  bölüm `atlandi` ile döner — sessiz sıfır yok. Her bölüm kendi hatasını taşır (`hata`): biri düşerse diğerleri yine döner;
   *  şema okunamazsa (boş liste ≠ «kolon yok») üç Mikro bölümü `hata` ile döner, `eksikKolonlar` DOLDURULMAZ. Aynı jeton kapısı
   *  (yalnız başlıkta); salt okuma — Mikro'ya yalnız SELECT (SqlVeriOkuV2), Cetpa'ya yalnız SELECT. Kiracı süzgeci YOK (ops
   *  düzeyi ölçüm). Süre: bütçe İSTEĞİN BAŞINDAN 100 sn (IIS/ARR ~120 sn'de 502 verir ve tek `res.json` ile giden yanıtın
   *  tamamı kaybolur), okuma başına ≤ 20 sn ve KALAN süreyle sınırlı; süre dolunca kalan okumalar «süre bütçesi doldu» ile
   *  döner. Cetpa (PG) okumaları Mikro okumalarıyla EŞ ZAMANLI koşar (Mikro bütçeyi yerse PG bölümleri kaybolmasın). Şema:
   *  mikroKolonlar seçenek almaz (genel 30 sn, 10 dk önbellek) — her şema okuması KALAN süreyle yarıştırılır. İlk okuma
   *  bütçenin başını yiyebilir (≤ 30 sn); sondaki (STOK_HAREKETLERI, başlıklardan SONRA) bütçeyi aşamaz: süre dolarsa satır
   *  özeti «süre bütçesi doldu — şema okuması tamamlanmadı» ile döner, tablo `semaOkunamadi`'ya EKLENMEZ (okunamadı değil,
   *  yarıda kesildi; arka plandaki okuma sürer, başarırsa önbelleği doldurur). */
  app.get('/api/mikro/seri-ozet', async (req: Request, res: Response) => {
    if (!opsJetonuGecerli(req, res)) return;
    if (!(await getMikroCreds())) return res.status(503).json({ success: false, notConfigured: true });
    // `seri` verilmezse 'Q' varsayılır — ayar Adım 1a'da gelince `settings/mikro`'dan okunacak.
    const seri = req.query.seri === undefined ? 'Q' : req.query.seri;
    if (!seriGecerli(seri)) {
      return res.status(400).json({ success: false, error: 'seri yalnız İngilizce harf ve rakamdan oluşabilir (1-20 karakter).' });
    }
    const TOPLAM_MS = 100000, OKUMA_MS = 20000, istekT0 = Date.now();
    const kalan = () => TOPLAM_MS - (Date.now() - istekT0);
    const sureler: Record<string, number> = {};
    const hataMetni = (e: unknown) => (e instanceof Error ? `${e.name}: ${e.message}` : String(e));
    type Okuma = { rows: Record<string, unknown>[]; hata: string | null };
    // Her okuma kendi hatasını taşır (fırlayan zaman aşımı dâhil): biri düşerse ölçümün geri kalanı kaybolmasın.
    const mikroOku = async (sql: string, adim: string): Promise<Okuma> => {
      if (kalan() < 5000) return { rows: [], hata: 'süre bütçesi doldu — okunmadı' };
      const a0 = Date.now();
      try { return await mikroSql(sql, { zamanAsimiMs: Math.min(OKUMA_MS, kalan()) }); }
      catch (e) { return { rows: [], hata: hataMetni(e) }; }
      finally { sureler[adim] = Date.now() - a0; }
    };
    // PG havuzu zaman aşımsız kurulu — tıkalıyken istek ARR sınırına kadar asılı kalmasın (fatura-tani kalıbı).
    const pool = C.getPgPool?.();
    const pgOku = async (sorgu: PgSorgu, adim: string): Promise<Okuma> => {
      if (!pool) return { rows: [], hata: 'DATABASE_URL tanımlı değil — Cetpa tarafı okunamadı' };
      if (kalan() < 5000) return { rows: [], hata: 'süre bütçesi doldu — okunmadı' };
      const a0 = Date.now(), sure = Math.max(1000, Math.min(OKUMA_MS, kalan()));
      let sayac: ReturnType<typeof setTimeout> | undefined;
      try {
        const { rows } = await Promise.race([
          pool.query(sorgu.sql, sorgu.params) as Promise<{ rows: Record<string, unknown>[] }>,
          new Promise<never>((_, reddet) => { sayac = setTimeout(() => reddet(new Error(`Cetpa (PG) ${Math.round(sure / 1000)} sn içinde yanıt vermedi`)), sure); }),
        ]);
        return { rows, hata: null };
      } catch (e) { return { rows: [], hata: hataMetni(e) }; }
      finally { clearTimeout(sayac); sureler[adim] = Date.now() - a0; }
    };
    // Bölüm sonucu: okuma hatası → { hata }; biçimleyici fırlatırsa (beklenmeyen satır biçimi) yine yalnız o bölüm düşer.
    const bolumYap = <T extends object>(okuma: Okuma, bicimle: (rows: Record<string, unknown>[]) => T): T | { hata: string } => {
      if (okuma.hata) return { hata: okuma.hata };
      try { return bicimle(okuma.rows); } catch (e) { return { hata: hataMetni(e) }; }
    };
    try {
      // (4) + (5) Cetpa tarafı — Mikro okumalarıyla eş zamanlı; pgOku fırlatmaz.
      const cetpaSozu = Promise.all([pgOku(CETPA_FATURA_SORGUSU, 'pgFaturaMs'), pgOku(CETPA_SIPARIS_SORGUSU, 'pgSiparisMs')]);
      // (10)(11)(13) Cetpa tarafı — aynı şekilde eş zamanlı. (10)'un müşteri kayıtları ancak sipariş satırları gelince okunur.
      const ekCetpaSozu = Promise.all([
        pgOku(FATURASIZ_SIPARIS_SORGUSU, 'pgFaturasizMs').then(async siparisler => {
          const idler = siparisler.hata ? [] : [...new Set(siparisler.rows.map(r => String(r.leadId ?? '').trim()).filter(Boolean))];
          return { siparisler, leadler: idler.length ? await pgOku(leadCariSorgusu(idler), 'pgLeadMs') : null };
        }),
        pgOku(SUBE_SORGUSU, 'pgSubeMs'),
        pgOku(MF_IKIZ_SIPARIS_SORGUSU, 'pgMfMs'), pgOku(MF_IKIZ_FATURA_SORGUSU, 'pgMfFaturaMs'), pgOku(CETPA_EVRAK_SORGUSU, 'pgEvrakMs'),
      ]);

      const eksik = new Set<string>();
      const semaOkunamadi: string[] = [];
      // Şema okuması da hatasını taşır. BOŞ liste "kolon yok" DEMEK DEĞİLDİR (mikroKolonlar SQL hatasını yutup [] döner).
      const semaOku = async (tablo: string, adim: string): Promise<{ kolonlar: string[]; hata: string | null }> => {
        if (kalan() < 5000) return { kolonlar: [], hata: 'süre bütçesi doldu — şema okunmadı' };
        const a0 = Date.now();
        let kolonlar: string[] = [], neden = 'INFORMATION_SCHEMA yanıtı boş/hatalı';
        // mikroKolonlar seçenek almaz (genel 30 sn): KALAN süreyle yarıştırılır — sondaki şema okuması bütçeyi ARR sınırına taşımasın.
        let sayac: ReturnType<typeof setTimeout> | undefined, sureDoldu = false;
        try {
          kolonlar = await Promise.race([
            mikroKolonlar(tablo),
            new Promise<string[]>(coz => { sayac = setTimeout(() => { sureDoldu = true; coz([]); }, Math.max(0, kalan())); }),
          ]);
        } catch (e) { neden = hataMetni(e); }
        finally { clearTimeout(sayac); }
        sureler[adim] = Date.now() - a0;
        if (kolonlar.length) return { kolonlar, hata: null };
        if (sureDoldu) return { kolonlar: [], hata: 'süre bütçesi doldu — şema okuması tamamlanmadı' };
        semaOkunamadi.push(tablo);
        return { kolonlar: [], hata: `Mikro şeması okunamadı (${tablo}: ${neden}) — kolon adlarını DEĞİŞTİRMEYİN.` };
      };
      const sorguCalistir = async <T extends object>(plan: SorguPlani, adim: string, bicimle: (rows: Record<string, unknown>[]) => T) => {
        if ('atlandi' in plan) return { atlandi: plan.atlandi };
        const sonuc = bolumYap(await mikroOku(plan.sql, adim), bicimle);
        return 'hata' in sonuc || !Object.keys(plan.atlananAlanlar).length ? sonuc : { ...sonuc, atlananAlanlar: plan.atlananAlanlar };
      };

      let seriler: object, eBelge: object, sonBasliklar: object;
      // (3)'ün alt okuması: başlıklar dönse de satırlar okunamamış olabilir — nedeni burada, `hataliBolumler`'e de girer.
      let satirDurumu: object | null = null;
      // STOK_HAREKETLERI şeması TEK kez okunur: (3b) ve (6)(7a)(8) aynı sonucu paylaşır (`semaOkunamadi` iki kez yazılmasın).
      let sthSema: { kolonlar: string[]; hata: string | null } | null = null;
      const sthSemaAl = async () => (sthSema ??= await semaOku('STOK_HAREKETLERI', 'sthSemaMs'));
      // (12) ikiz adayı (3)'ün başlıklarını okur.
      let basliklarOzeti: BaslikOzeti[] | null = null;
      const cha = await semaOku('CARI_HESAP_HAREKETLERI', 'chaSemaMs');
      if (cha.hata) {
        seriler = eBelge = sonBasliklar = { hata: cha.hata };
      } else {
        const plan = chaPlani(cha.kolonlar);
        for (const k of plan.eksik) eksik.add(k);
        // (1) Tüm seriler.
        seriler = await sorguCalistir(serilerSorgusu(plan), 'serilerMs', rows => ({ satirlar: serilerBicimle(rows) }));
        // (2) İstenen seride e-belge kodları × ETTN × iptal.
        eBelge = await sorguCalistir(eBelgeSorgusu(plan, seri), 'eBelgeMs', rows => ({ satirlar: eBelgeBicimle(rows) }));
        // (3) Son başlıklar + stok hareket satır özeti. Başlık okuması düşerse satırlar hiç sorulmaz.
        const baslikPlani = sonBasliklarSorgusu(plan, seri);
        if ('atlandi' in baslikPlani) {
          sonBasliklar = { atlandi: baslikPlani.atlandi };
        } else {
          const basliklar = await mikroOku(baslikPlani.sql, 'basliklarMs');
          if (basliklar.hata) {
            sonBasliklar = { hata: basliklar.hata };
          } else {
            satirDurumu = { atlandi: 'seride başlık yok — satırlar sorulmadı' };
            let satirlar: { gruplar: Record<string, unknown>[]; plan: SthPlani } | null = null;
            if (basliklar.rows.length) {
              const sth = await sthSemaAl();
              if (sth.hata) {
                satirDurumu = { hata: sth.hata };
              } else {
                const satirPlani = sthPlani(sth.kolonlar);
                for (const k of satirPlani.eksik) eksik.add(k);
                const sorgu = satirOzetiSorgusu(satirPlani, seri, basliklar.rows.map(r => r.sira));
                if ('atlandi' in sorgu) {
                  satirDurumu = { atlandi: sorgu.atlandi };
                } else {
                  const okunan = await mikroOku(sorgu.sql, 'satirlarMs');
                  if (okunan.hata) satirDurumu = { hata: okunan.hata };
                  else {
                    satirlar = { gruplar: okunan.rows, plan: satirPlani };
                    satirDurumu = { okundu: true, grupSayisi: okunan.rows.length, bag: SATIR_BAGI,
                      ...(Object.keys(sorgu.atlananAlanlar).length ? { atlananAlanlar: sorgu.atlananAlanlar } : {}) };
                  }
                }
              }
            }
            const ozet = bolumYap(basliklar, rows => ({ satirlar: sonBasliklarBicimle(rows, plan, satirlar) }));
            if (!('hata' in ozet)) basliklarOzeti = ozet.satirlar;
            sonBasliklar = 'hata' in ozet ? ozet : {
              ...ozet, satirOzeti: satirDurumu, ...(baslikPlani.siralama ? { siralama: baslikPlani.siralama } : {}),
              ...(Object.keys(baslikPlani.atlananAlanlar).length ? { atlananAlanlar: baslikPlani.atlananAlanlar } : {}),
            };
          }
        }
      }

      // ── (6)–(9), (14): Dilim 1 sonrası ölçümler (şartname q-serisi v3 § 4.3 + QH8-4 / QH8-5). (3)'ten SONRA, aynı bütçeyle:
      // bütçe dolduysa her biri «süre bütçesi doldu» ile döner (mikroOku / semaOku kapıları). Kolonlar şemadan; olmayan ad
      // `eksikKolonlar`'da, bağlı alan `atlananAlanlar`'da.
      // Anahtar sırası SABİT (yanıt ve `hataliBolumler` okunurken sıra kaymasın): (6), (7a), (7b), (14), (8), (9).
      const olcum: Record<string, object> = { vergiDeseni: {}, qSatirDeseni: {}, qBaslikDeseni: {}, kuyrukEttn: {}, vergiKolonlari: {}, vergiTablosu: {} };
      const sth = await sthSemaAl();
      if (cha.hata) {
        olcum.qBaslikDeseni = { hata: cha.hata };
        olcum.kuyrukEttn = { hata: cha.hata };
      }
      if (sth.hata) {
        olcum.vergiDeseni = { hata: sth.hata };
        olcum.qSatirDeseni = { hata: sth.hata };
      } else {
        const sp = sthPlani(sth.kolonlar), se = sthEkPlani(sth.kolonlar);
        for (const k of [...sp.eksik, ...se.eksik]) eksik.add(k);
        // (6) KDV'siz satış satırlarının deseni (Q3-3).
        olcum.vergiDeseni = await sorguCalistir(vergiDeseniSorgusu(sp, se), 'vergiDeseniMs', rows => vergiDeseniBicimle(rows, sp, se));
        // (7a) Q satırlarının sabitleri.
        olcum.qSatirDeseni = await sorguCalistir(qSatirDeseniSorgusu(sp, se, seri), 'qSatirDeseniMs', rows => ({ satirlar: qSatirDeseniBicimle(rows) }));
      }
      if (!cha.hata) {
        const cp = chaPlani(cha.kolonlar), ce = chaEkPlani(cha.kolonlar);
        for (const k of ce.eksik) eksik.add(k);
        // (7b) Q başlıklarının sabitleri.
        olcum.qBaslikDeseni = await sorguCalistir(qBaslikDeseniSorgusu(cp, ce, seri), 'qBaslikDeseniMs', rows => ({ satirlar: qBaslikDeseniBicimle(rows) }));
        // (14) Q başlıklarının ETTN / GUID'i e-belge gönderim kuyruğunda geçiyor mu (k1 öneri 1).
        const kuyruk = await semaOku('EBELGE_GONDERIM_KUYRUK_LOG', 'kuyrukSemaMs');
        olcum.kuyrukEttn = kuyruk.hata ? { hata: kuyruk.hata }
          : await sorguCalistir(kuyrukEttnSorgusu(cp, ce, kuyruk.kolonlar, seri), 'kuyrukEttnMs', kuyrukEttnBicimle);
      }
      // (8) Adı vergi / kdv / istisna içeren kolonların ADLARI — yalnız okunan şemalardan (okunamayan tablo `hata`).
      olcum.vergiKolonlari = cha.hata || sth.hata
        ? { hata: [cha.hata, sth.hata].filter(Boolean).join(' · ') }
        : { CARI_HESAP_HAREKETLERI: vergiKolonAdlari(cha.kolonlar), STOK_HAREKETLERI: vergiKolonAdlari(sth.kolonlar) };
      // (9) VergiListesiV2 tablosu + %0 işaretçisi. `mikroVergiOranlari` hatayı yutar ve boş tablo döner — boş tablo «ölçülemedi».
      if (kalan() < 5000) olcum.vergiTablosu = { hata: 'süre bütçesi doldu — okunmadı' };
      else {
        const v0 = Date.now();
        let sayac: ReturnType<typeof setTimeout> | undefined;
        try {
          const tablo = await Promise.race([
            mikroVergiOranlari(),
            new Promise<never>((_, reddet) => { sayac = setTimeout(() => reddet(new Error('vergi tablosu süre bütçesinde okunamadı')), Math.min(OKUMA_MS, kalan())); }),
          ]);
          olcum.vergiTablosu = tablo.size ? vergiTablosuOzeti(tablo) : { atlandi: 'vergi tablosu boş — VergiListesiV2 okunamadı ya da satırsız' };
        } catch (e) { olcum.vergiTablosu = { hata: hataMetni(e) }; }
        finally { clearTimeout(sayac); sureler.vergiTablosuMs = Date.now() - v0; }
      }

      const [pgFatura, pgSiparis] = await cetpaSozu;
      const [faturasiz, pgSube, pgMf, pgMfFatura, pgEvrak] = await ekCetpaSozu;
      // (10) Faturasız sipariş havuzu; (12) ikiz adayı bu havuzun satırlarından (kimlik dökülmez).
      const havuz = faturasiz.siparisler.hata ? { hata: faturasiz.siparisler.hata }
        : faturasiz.leadler?.hata ? { hata: `müşteri kayıtları okunamadı: ${faturasiz.leadler.hata}` }
          : bolumYap(faturasiz.siparisler, rows => faturasizHavuzOzeti(rows, leadCariHaritasi(faturasiz.leadler?.rows ?? [])));
      const cetpa = {
        mikroFaturalar: bolumYap(pgFatura, rows => cetpaFaturaOzeti(rows, seri)),
        siparisler: bolumYap(pgSiparis, rows => cetpaSiparisOzeti(rows, seri)),
        faturasizHavuz: 'hata' in havuz ? havuz : { kiracilar: havuz.kiracilar },
        subeler: bolumYap(pgSube, rows => ({ kiracilar: subeOzeti(rows) })),
        qIkizAdayi: 'hata' in havuz ? { hata: havuz.hata }
          : basliklarOzeti ? { basliklar: qIkizAdaylari(basliklarOzeti, havuz.adaylar) } : { atlandi: '(3) başlıkları okunamadı — ikiz adayı aranmadı' },
        satisCiftSayim: pgMf.hata || pgMfFatura.hata || pgEvrak.hata
          ? { hata: [pgMf.hata, pgMfFatura.hata, pgEvrak.hata].filter(Boolean).join(' · ') }
          : bolumYap(pgMf, rows => ({ kiracilar: satisCiftSayimOlcumu(rows, pgMfFatura.rows, pgEvrak.rows) })),
      };
      const bolumler: Record<string, object> = {
        seriler, eBelge, sonBasliklar, ...(satirDurumu ? { 'sonBasliklar.satirOzeti': satirDurumu } : {}),
        'cetpa.mikroFaturalar': cetpa.mikroFaturalar, 'cetpa.siparisler': cetpa.siparisler,
        ...Object.fromEntries(Object.entries(olcum).map(([ad, b]) => [`olcum.${ad}`, b])),
        'cetpa.faturasizHavuz': cetpa.faturasizHavuz, 'cetpa.subeler': cetpa.subeler, 'cetpa.qIkizAdayi': cetpa.qIkizAdayi,
        'cetpa.satisCiftSayim': cetpa.satisCiftSayim,
      };
      res.json({
        success: true, seri, sureMs: Date.now() - istekT0, sureler,
        eksikKolonlar: [...eksik].sort(), semaOkunamadi,
        hataliBolumler: Object.keys(bolumler).filter(ad => 'hata' in bolumler[ad]),
        seriler, eBelge, sonBasliklar, cetpa, olcum,
      });
    } catch (e) {
      console.error('[mikro/seri-ozet]', e);
      res.status(500).json({ success: false, error: 'Ölçüm üretilemedi.' });
    }
  });
  /** GET /api/mikro/matrah-tani — fatura MATRAHININ doğru tanımını ölçer (mikro/matrahTani.ts). Salt okuma, kural yazmaz.
   *
   *  fatura-listesi importu `SUM(sth_tutar) AS matrah` yazıyor ve sth_tutar BRÜT (canlı ölçüm 2026-09-28) — iskontolu faturada
   *  matrah şişik. Düzeltmeden önce: başlık toplamı satırlardan hangi formülle çıkıyor (iskonto düşülür mü, masraf ve masraf
   *  KDV'si ekleniyor mu), cha_aratoplam ne, kaç fatura satırsız, kaçında başlık satırlardan AZ (fatura altı iskonto / tevkifat).
   *  İki SQL okuması (iptalsiz fatura satırları fatura başına toplanmış + tüm fatura başlıkları); kolonlar ŞEMADAN gerçek
   *  yazımıyla (iskonto/masraf aileleri katı desenle, sth_masraf_vergi / cha_aratoplam / cha_ft_iskonto<N> yalnız varsa).
   *  NULL tutar/vergi 0 sayılmaz — o fatura 'satirBilinmiyor'. Aynı jeton kapısı; Mikro'ya ve Cetpa'ya YAZMAZ. */
  app.get('/api/mikro/matrah-tani', async (req: Request, res: Response) => {
    if (!opsJetonuGecerli(req, res)) return;
    const istekT0 = Date.now();
    if (!(await getMikroCreds())) return res.status(503).json({ success: false, notConfigured: true });
    try {
      const [sthKolonlari, chaKolonlari] = [await mikroKolonlar('STOK_HAREKETLERI'), await mikroKolonlar('CARI_HESAP_HAREKETLERI')];
      if (!sthKolonlari.length || !chaKolonlari.length) {
        return res.status(502).json({ success: false, error: 'Mikro şeması okunamadı (INFORMATION_SCHEMA yanıtı boş/hatalı) — kolon adlarını DEĞİŞTİRMEYİN.' });
      }
      const plan = satirKolonPlani(sthKolonlari);
      if (plan.eksik.length) return res.status(500).json({ success: false, error: `STOK_HAREKETLERI şemasında beklenen kolon yok: ${plan.eksik.join(', ')}` });
      // ?onizleme=1 — matrah düzeltmesinin 1. aşaması (şartname v2 kapı E1/E3): importun YENİ SELECT'i (faturaListesiSorgusu)
      // gerçek motorda, HİÇBİR ŞEY YAZMADAN koşar + fatura dışı satırların faturaya bağlantısı ölçülür. Her okuma kendi hatasını
      // taşır (fırlatmaz); bütçe İSTEK BAŞINDAN 100 sn (IIS/ARR ~120 sn — ebelge-durum-tani kalıbı), okuma başına ≤ 20 sn.
      if (req.query.onizleme === '1') {
        const kalan = () => 100000 - (Date.now() - istekT0);
        const oku = async (sql: string | null) => {
          if (!sql) return null;
          if (kalan() < 5000) return { hata: 'süre bütçesi doldu — okunmadı' };
          try { const r = await mikroSql(sql, { zamanAsimiMs: Math.min(20000, kalan()) }); return r.hata ? { hata: r.hata } : r.rows; }
          catch (e) { return { hata: e instanceof Error ? `${e.name}: ${e.message}` : String(e) }; }
        };
        const q = faturaListesiSorgusu({ ana: chaKolonlari, satir: sthKolonlari });
        const o = onizlemeSorgulari(q, FATURA_EVRAK_KOSULU);
        const b = baglantiSorgulari(sthKolonlari);
        const ornek = await oku(o.ornek);
        return res.json({
          success: true, onizleme: true, sorgu: { matrahYazilir: q.matrahYazilir, notlar: q.notlar },
          ornek: Array.isArray(ornek) ? ornek.map(onizlemeSatiri) : ornek,
          genel: await oku(o.genel), tutmayan: await oku(o.tutmayan),
          baglanti: { bagKolonu: b.bagKolonu, adaylar: b.adaylar, dagilim: await oku(b.dagilim),
            bagliFaturalar: await oku(b.bagliFaturalar), irsaliyeOrnek: await oku(b.irsaliyeOrnek) },
        });
      }
      const sthGercek = new Map(sthKolonlari.map(k => [k.toLowerCase(), k]));
      const chaGercek = new Map(chaKolonlari.map(k => [k.toLowerCase(), k]));
      const masrafK = sthKolonlari.filter(k => SATIR_MASRAF_DESENI.test(k));
      const masrafVergiK = sthGercek.get('sth_masraf_vergi');
      const aratoplamK = chaGercek.get('cha_aratoplam');
      const ftIskK = chaKolonlari.filter(k => FT_ISKONTO_DESENI.test(k));
      // Kolon adları şemadan geldi ve katı desenle süzüldü — SQL'e yalnız bunlar girer.
      const topla = (kolonlar: readonly string[], on = '') => (kolonlar.length ? kolonlar.map(k => `ISNULL(${on}${k}, 0)`).join(' + ') : '0');
      // İptal süzgeci toplamların İÇİNDE (inceleme 2026-09-28): fatura-listesi importunun satır JOIN'i iptal süzmüyor — tanı
      // iptalsizleri toplar, iptal satırlarını ayrıca sayar; yalnız iptal satırlı grup da görünür (WHERE'de süzülse kaybolurdu).
      const aktif = (ifade: string, degilse = 'ELSE 0 ') => `CASE WHEN ISNULL(sth_iptal, 0) = 0 THEN ${ifade} ${degilse}END`;
      const negatif = plan.iskonto.length ? plan.iskonto.map(k => `ISNULL(${k}, 0) < 0`).join(' OR ') : null;
      const satir = await mikroSql(
        'SELECT sth_evraktip, sth_evrakno_seri, sth_evrakno_sira, ' +
        `SUM(${aktif('1')}) AS n, SUM(${aktif('sth_tutar', '')}) AS tutar, ` +
        `SUM(${aktif(`(${topla(plan.iskonto)})`)}) AS isk, SUM(${aktif(`(${topla(masrafK)})`)}) AS masraf, SUM(${aktif('sth_vergi', '')}) AS vergi, ` +
        'SUM(CASE WHEN ISNULL(sth_iptal, 0) = 0 AND (sth_tutar IS NULL OR sth_vergi IS NULL) THEN 1 ELSE 0 END) AS bilinmeyen, ' +
        'SUM(CASE WHEN ISNULL(sth_iptal, 0) <> 0 THEN 1 ELSE 0 END) AS iptalSatir, ' +
        'SUM(CASE WHEN ISNULL(sth_iptal, 0) <> 0 THEN ISNULL(sth_tutar, 0) ELSE 0 END) AS iptalTutar, ' +
        `SUM(${negatif ? `CASE WHEN ISNULL(sth_iptal, 0) = 0 AND (${negatif}) THEN 1 ELSE 0 END` : '0'}) AS negatifIsk` +
        `${masrafVergiK ? `, SUM(${aktif(`ISNULL(${masrafVergiK}, 0)`)}) AS masrafVergi` : ''} ` +
        'FROM STOK_HAREKETLERI WHERE sth_evraktip IN (3, 4) GROUP BY sth_evraktip, sth_evrakno_seri, sth_evrakno_sira',
        { zamanAsimiMs: listeZamanAsimiMs() },
      );
      if (satir.hata) return res.status(502).json({ success: false, error: `Satırlar okunamadı: ${satir.hata}` });
      const baslik = await mikroSql(
        'SELECT cha.cha_tip, cha.cha_evrakno_seri, cha.cha_evrakno_sira, cha.cha_tarihi, cha.cha_kod, cha.cha_meblag, ' +
        `${aratoplamK ? `cha.${aratoplamK}` : 'NULL'} AS aratoplam, ${ftIskK.length ? `(${topla(ftIskK, 'cha.')})` : 'NULL'} AS ftIsk, ` +
        `ISNULL(cha.cha_iptal, 0) AS iptal FROM CARI_HESAP_HAREKETLERI cha WHERE ${FATURA_EVRAK_KOSULU}`,
        { zamanAsimiMs: listeZamanAsimiMs() },
      );
      if (baslik.hata) return res.status(502).json({ success: false, error: `Fatura başlıkları okunamadı: ${baslik.hata}` });
      const rapor = matrahTaniRaporu(satir.rows, baslik.rows);
      res.json({
        success: true,
        kolonlar: { iskonto: plan.iskonto, masraf: masrafK, masrafVergi: masrafVergiK ?? null, aratoplam: aratoplamK ?? null, ftIskonto: ftIskK },
        okunan: { faturaSatirGrubu: satir.rows.length, baslik: baslik.rows.length },
        ...rapor,
      });
    } catch (e) {
      console.error('[mikro/matrah-tani]', e);
      res.status(500).json({ success: false, error: 'Tanı üretilemedi.' });
    }
  });
  /** GET /api/mikro/fatura-tani[?sira=N] — Cetpa'daki fatura kopyaları (mikroFaturalar) ↔ Mikro'nun GÜNCEL fatura kümesi.
   *
   *  Kullanıcı (2026-10-02, fatura 389): "bu fatura Mikro'da iptal oldu, Cetpa'da hâlâ duruyor". Canlı ölçüm: 708 başlığın
   *  hiçbirinde cha_iptal ≠ 0 yok → ya kayıt Mikro'dan SİLİNDİ (fatura-listesi yalnız iptal bayraklı GUID'i süpürür, silineni
   *  görmez → yetim kopya) ya da iptal e-belge tarafında. Bu uç kural YAZMAZ — ayırt eder (mikro/faturaTani.ts):
   *    (1) yetim / iptalKalan / yazım farkı / Cetpa'da eksik sayıları + en yeni 50 yetim;
   *    (2) yetim kimlikler Mikro'da BAŞKA evrak tipiyle duruyor mu (fatura koşulundan çıkmış kayıt silinmiş sayılmasın);
   *    (3) ?sira=N (ya da ?ettn=<GUID>) verilirse o evrağın Mikro'daki TÜM başlıkları (fatura koşuluna uyup uymadığıyla), Cetpa kopyaları
   *        (gibRed / GİB belge koduyla), evrağa bağlı Cetpa SİPARİŞLERİ ve giden faturaysa GİB durum yanıtı (EBelgeTipi 0 ve 1).
   *  Salt okuma: Mikro'ya ve Cetpa'ya YAZMAZ. Jeton yalnız başlıkta. Kiracı süzgeci YOK (ops düzeyi tanı; kırılım `kiracilar`da).
   *  Mikro listesi BOŞ dönerse yetim hesabı yapılmaz (okunamayan Mikro her kopyayı yetim gösterirdi). Bütçe istek başından 100 sn. */
  app.get('/api/mikro/fatura-tani', async (req: Request, res: Response) => {
    if (!opsJetonuGecerli(req, res)) return;
    if (!(await getMikroCreds())) return res.status(503).json({ success: false, notConfigured: true });
    const pool = C.getPgPool?.();
    if (!pool) return res.status(503).json({ success: false, error: 'DATABASE_URL tanımlı değil — Cetpa tarafı okunamaz.' });
    const siraHam = req.query.sira;
    if (siraHam !== undefined && (typeof siraHam !== 'string' || !/^\d{1,9}$/.test(siraHam))) {
      return res.status(400).json({ success: false, error: 'sira yalnız rakam olabilir (en çok 9 hane).' });
    }
    // ?ettn=<GUID>: PDF'ten ETTN'si bilinen faturayı evrak numarası bilinmeden bulmak için (ör. CTA serili e-Arşiv). İkisi birden olmaz.
    const ettnHam = req.query.ettn;
    const ettnParam = typeof ettnHam === 'string' ? guidAnahtari(ettnHam) : '';
    if (ettnHam !== undefined && (!guidBicimli(ettnParam) || siraHam !== undefined)) {
      return res.status(400).json({ success: false, error: 'ettn 36 karakterlik GUID olmalı ve sira ile birlikte verilemez.' });
    }
    const istekT0 = Date.now();
    const kalan = () => 100000 - (Date.now() - istekT0);
    const oku = async (sql: string): Promise<{ rows: Record<string, unknown>[]; hata: string | null }> => {
      if (kalan() < 5000) return { rows: [], hata: 'süre bütçesi doldu — okunmadı' };
      try { return await mikroSql(sql, { zamanAsimiMs: Math.min(20000, kalan()) }); }
      catch (e) { return { rows: [], hata: e instanceof Error ? `${e.name}: ${e.message}` : String(e) }; }
    };
    try {
      const chaKolonlari = await mikroKolonlar('CARI_HESAP_HAREKETLERI');
      if (!chaKolonlari.length) {
        return res.status(502).json({ success: false, error: 'Mikro şeması okunamadı (INFORMATION_SCHEMA yanıtı boş/hatalı) — kolon adlarını DEĞİŞTİRMEYİN.' });
      }
      const guidK = gercekAd(chaKolonlari, 'cha_Guid');
      if (!guidK || !sqlTanimlayici(guidK)) return res.status(500).json({ success: false, error: 'CARI_HESAP_HAREKETLERI şemasında cha_Guid yok.' });

      const mikro = await oku(`SELECT cha.${guidK} AS guid, ISNULL(cha.cha_iptal, 0) AS iptal FROM CARI_HESAP_HAREKETLERI cha WHERE ${FATURA_EVRAK_KOSULU}`);
      if (mikro.hata) return res.status(502).json({ success: false, error: `Mikro fatura kimlikleri okunamadı: ${mikro.hata}` });
      if (!mikro.rows.length) return res.status(502).json({ success: false, error: 'Mikro fatura listesi BOŞ döndü — yetim hesabı yapılmadı (okunamamış olabilir).' });

      // PG okuması da bütçeye bağlı: havuz zaman aşımsız kurulu — tıkalıyken istek ARR sınırına kadar asılı kalır ve o ana kadar
      // okunan her şey nedeni belirsiz bir 502'ye gömülürdü (inceleme 2026-10-02).
      let pgSayaci: ReturnType<typeof setTimeout> | undefined;
      const pgSuresi = Math.max(1000, Math.min(20000, kalan()));
      let cetpaHam: unknown[];
      try {
        ({ rows: cetpaHam } = await Promise.race([
          pool.query(
            `SELECT id, data->>'companyId' AS "companyId", data->>'cha_evrakno_seri' AS seri, data->>'cha_evrakno_sira' AS sira,
                    data->>'cha_tip' AS tip, data->>'cha_tarihi' AS tarih, data->>'cha_meblag' AS meblag, updated_at::text AS guncelleme,
                    data->>'gibRed' AS "gibRed", data->'gibDurum'->>'belgeKodu' AS "gibBelgeKodu"
               FROM docs WHERE coll = $1`, ['mikroFaturalar']) as Promise<{ rows: unknown[] }>,
          new Promise<never>((_, reddet) => { pgSayaci = setTimeout(() => reddet(new Error('PG_ZAMAN_ASIMI')), pgSuresi); }),
        ]));
      } catch (e) {
        if (e instanceof Error && e.message === 'PG_ZAMAN_ASIMI') {
          return res.status(504).json({ success: false, error: `Cetpa (PG) fatura kopyaları ${Math.round(pgSuresi / 1000)} sn içinde okunamadı.` });
        }
        throw e;
      } finally { clearTimeout(pgSayaci); }
      const cetpa = cetpaHam as CetpaFatura[];
      const rapor = yetimRaporu(cetpa, mikro.rows);

      // (2) Yetim kimlikler Mikro'da fatura koşulu DIŞINDA duruyor mu? Kimlik PG'den gelir; yine de GUID biçimine uymayan SQL'e girmez.
      // Kimlikler Mikro'dan SÜSLÜ PARANTEZLE gelir (`{…}`, 38 karakter): soyulmadan biçim denetimi HEPSİNİ eliyor ve bu sorgu hiç
      // koşmuyordu — ilk ölçümdeki `yetimMikroDurumu: []` bu yüzden kanıt DEĞİLDİ (şartname kapısı 2026-10-02).
      const yetimKimlikleri = rapor.yetim.map(f => guidAnahtari(f.id)).filter(guidBicimli);
      const yetimMikroDurumu = yetimKimlikleri.length
        ? await oku(`SELECT cha.${guidK} AS guid, cha.cha_evrak_tip, cha.cha_cinsi, cha.cha_tip, cha.cha_evrakno_sira, ISNULL(cha.cha_iptal, 0) AS iptal ` +
            `FROM CARI_HESAP_HAREKETLERI cha WHERE cha.${guidK} IN (${yetimKimlikleri.map(g => `'${g}'`).join(', ')})`)
        : { rows: [], hata: null };

      // (3) Tek evrak numarası.
      let evrak: Record<string, unknown> | null = null;
      if (typeof siraHam === 'string' || ettnParam) {
        // Tek normalleştirilmiş değer: '0389' Mikro'da 389, Cetpa'da '0389' aranırsa kopya "yok" görünürdü (inceleme 2026-10-02).
        const siraNo = typeof siraHam === 'string' ? Number(siraHam) : null;
        const gercek = new Map(chaKolonlari.map(k => [k.toLowerCase(), k]));
        const istege = ['cha_uuid', 'cha_ebelge_turu', 'cha_efatura_belge_tipi', 'cha_ebelge_Islemturu']
          .map(ad => gercek.get(ad.toLowerCase())).filter((k): k is string => !!k && sqlTanimlayici(k) !== null);
        const uuidK = istege.find(k => k.toLowerCase() === 'cha_uuid');
        const m = await oku(
          `SELECT TOP 20 cha.${guidK} AS guid, cha.cha_tip, cha.cha_evrak_tip, cha.cha_cinsi, cha.cha_evrakno_seri, cha.cha_evrakno_sira, cha.cha_tarihi, ` +
          `cha.cha_kod, cha.cha_meblag, ISNULL(cha.cha_iptal, 0) AS iptal, CASE WHEN ${FATURA_EVRAK_KOSULU} THEN 1 ELSE 0 END AS faturaKosulu` +
          `${istege.filter(k => k !== uuidK).map(k => `, cha.${k} AS ${k}`).join('')}` +
          `${uuidK ? `, ISNULL(CAST(cha.${uuidK} AS nvarchar(40)), '') AS ettn` : ''} ` +
          `FROM CARI_HESAP_HAREKETLERI cha WHERE ${siraNo !== null ? `cha.cha_evrakno_sira = ${siraNo}`
            : uuidK ? `CAST(cha.${uuidK} AS nvarchar(40)) = '${ettnParam}'` : '1 = 0'} ORDER BY cha.cha_tarihi DESC`);
        // ETTN ile arandıysa Cetpa tarafı, bulunan Mikro başlığının evrak numarasıyla eşlenir.
        const siralar = new Set(siraNo !== null ? [String(siraNo)] : m.rows.map(r => String(r.cha_evrakno_sira ?? '').trim()).filter(Boolean));
        // Bu evrağa bağlı Cetpa SİPARİŞLERİ (MF mi, Cetpa'dan mı kesilmiş; durumu ne) — red/iptal sonrası kapanış ölçüsü.
        let siparisler: unknown = [];
        // ETTN ile arandıysa Mikro başlığı bulunamasa da sipariş araması KOŞAR (sipariş ETTN'yle eşleşebilir — hakem 2026-10-02).
        if (siralar.size || ettnParam) {
          try {
            // Eşleme: MF siparişi `mikroEvrak.sira`, Cetpa'dan kesilmiş fatura `ettn` (kesin anahtar) ya da `mikroFaturaNo`. `mikroEvrakNo`
            // SİPARİŞ evrak numarasıdır (fatura bağı değil) — eşlemede KULLANILMAZ, yalnız gösterilir. Seri de döner: aynı sırada
            // farklı serili evraklar olabilir, okuyan hangisinin eşleştiğini görsün.
            const ettnler = [...new Set([ettnParam, ...m.rows.map(r => guidAnahtari(r.ettn))].filter(guidBicimli))];
            const { rows: sip } = await pool.query(
              `SELECT id, data->>'companyId' AS "companyId", data->>'orderNumber' AS "orderNumber", data->>'source' AS source, data->>'status' AS status,
                      data->>'iptalKaynagi' AS "iptalKaynagi", data->>'mikroEvrakNo' AS "mikroEvrakNo", data->>'mikroFaturaNo' AS "mikroFaturaNo",
                      data->'mikroEvrak'->>'seri' AS "mikroSeri", data->'mikroEvrak'->>'sira' AS "mikroSira", data->>'ettn' AS ettn
                 FROM docs WHERE coll = 'orders' AND (data->'mikroEvrak'->>'sira' = ANY($1::text[]) OR data->>'mikroFaturaNo' = ANY($1::text[])
                       OR lower(btrim(data->>'ettn', '{}')) = ANY($2::text[]))
                 ORDER BY updated_at DESC LIMIT 20`, [[...siralar], ettnler]);
            siparisler = sip;
          } catch (e) { siparisler = { hata: e instanceof Error ? e.message : String(e) }; }
        }
        const durumlar: Array<Record<string, unknown>> = [];
        for (const f of m.rows) {
          const ettn = String(f.ettn ?? '').trim();
          if (Number(f.cha_tip) !== 0 || Number(f.faturaKosulu) !== 1 || !ettnGecerli(ettn)) continue;
          const denemeler: DurumDenemesi[] = [];
          for (const eBelgeTipi of [0, 1] as const) {
            if (kalan() < 15000) break;
            const c0 = Date.now();
            try {
              const sonuc = await eBelgeDurumSorgulama({ EBelge: { EFaturaTipi: 0, EBelgeTipi: eBelgeTipi, UUID: ettn } }, { zamanAsimiMs: Math.min(15000, kalan()) });
              denemeler.push({ ...durumDenemesiOzeti(eBelgeTipi, sonuc), sureMs: Date.now() - c0 });
            } catch (e) {
              denemeler.push({ eBelgeTipi, httpOk: false, httpDurum: 0, zarfTuru: 'bos', isError: null,
                hata: e instanceof Error ? `${e.name}: ${e.message}` : String(e),
                ustAnahtarlar: [], r0Anahtarlari: [], dataAnahtarlari: [], dataHam: null, govdeHam: null, sureMs: Date.now() - c0 });
              if (zamanAsimiMi(e)) break;
            }
          }
          durumlar.push({ guid: f.guid, denemeler });
        }
        const cetpaKopyalari = cetpaHam.filter(f => siralar.has(String((f as CetpaFatura).sira ?? '')));
        evrak = {
          sira: siraNo, ettn: ettnParam || null,
          mikro: m.hata ? { hata: m.hata } : hucreleriKes(m.rows),
          cetpa: cetpaKopyalari,
          siparisler,
          durumlar,
        };
      }

      res.json({
        success: true, sureMs: Date.now() - istekT0, ...rapor,
        yetimMikroDurumu: yetimMikroDurumu.hata ? { hata: yetimMikroDurumu.hata } : yetimMikroDurumu.rows,
        evrak,
      });
    } catch (e) {
      console.error('[mikro/fatura-tani]', e);
      res.status(500).json({ success: false, error: 'Tanı üretilemedi.' });
    }
  });
  /** GET /api/mikro/ebelge-tani — GelenFaturalarV2'nin HAM yanıtını döndürür.
   *
   *  E-Belge Merkezi'nde "Gelen" çekince "İstenilen aralıktaki kayıtlar
   *  getirilirken hata oluştu" dönüyor — bu Mikro'nun KENDİ hatası, kod hatası
   *  değil. Ham yanıtı görmeden kök neden bilinemez; tahminle parametre
   *  değiştirmek (geçen sefer cha_cinsi'de yanıldığım hata sınıfı) yanlış olur.
   *
   *  Bu uç 3 farklı parametre setiyle metodu dener ve ham data'yı döndürür:
   *  hangisi çalışıyor / Mikro tam olarak ne diyor görülür. sema-kesif ile
   *  aynı token koruması; toplu veri dökmez (Size 5). */
  app.get('/api/mikro/ebelge-tani', async (req: Request, res: Response) => {
    if (!opsJetonuGecerli(req, res)) return;
    if (!(await getMikroCreds())) return res.status(503).json({ success: false, notConfigured: true });

    const istekT0 = Date.now();
    const yil = new Date().getFullYear();
    const bugun = mikroBugun();
    // Kullanıcı Mikro programından e-faturalara ERİŞEBİLİYOR → GİB bağlantısı var,
    // sorun büyük olasılıkla parametre. Tek denenmemiş: VKNo (firma VKN'si).
    // ?vkn=... ile geç; E/F denemeleri onu kullanır.
    const vkn = String(req.query.vkn ?? '').replace(/\D/g, '').slice(0, 11);
    const denemeler: Array<{ ad: string; p: Record<string, unknown> }> = [
      { ad: 'A_tam_parametre', p: { IlkTarih: `${yil}-07-01`, SonTarih: bugun, GIBFaturaNo: '', VKNo: '', Size: 5, Index: 0 } },
      { ad: 'B_size_index_yok', p: { IlkTarih: `${yil}-07-01`, SonTarih: bugun, GIBFaturaNo: '', VKNo: '' } },
      { ad: 'C_gibfaturano_yok', p: { IlkTarih: `${yil}-07-01`, SonTarih: bugun, VKNo: '', Size: 5, Index: 0 } },
      { ad: 'D_dar_aralik_1gun', p: { IlkTarih: bugun, SonTarih: bugun, GIBFaturaNo: '', VKNo: '', Size: 5, Index: 0 } },
      ...(vkn ? [
        { ad: 'E_vkn_ile', p: { IlkTarih: `${yil}-07-01`, SonTarih: bugun, GIBFaturaNo: '', VKNo: vkn, Size: 5, Index: 0 } },
        { ad: 'F_vkn_dar_aralik', p: { IlkTarih: bugun, SonTarih: bugun, GIBFaturaNo: '', VKNo: vkn, Size: 5, Index: 0 } },
      ] : []),
    ];
    const sonuc: Record<string, unknown> = {};
    // `hata` yalnız hata VARKEN dolar: `mikroHata` hata metni bulamayınca yedek metnini («Mikro API yanıt vermedi.») döndürür;
    // başarılı yanıtta koşulsuz çağrılınca ölçüm kendini yalanlıyordu (ok: true + dolu ham + «yanıt vermedi»).
    const taniHatasi = (ok: boolean, data: unknown): string | null => {
      const r0 = ((data as Record<string, unknown> | null)?.result as Record<string, unknown>[] | undefined)?.[0];
      return !ok || !r0 || r0.IsError ? mikroHata(data) : null;
    };
    for (const d of denemeler) {
      try {
        const { ok, status, data } = await mikroPost('GelenFaturalarV2', d.p);
        sonuc[d.ad] = { ok, status, hata: taniHatasi(ok, data), ham: data };
      } catch (e) {
        sonuc[d.ad] = { hata: (e as Error).message };
      }
    }
    // ZARF İÇİ denemeler (şartname «e-belge gece» EG13, 08.12.2026). A–F denemeleri parametreleri `Mikro` zarfının DIŞINDA gönderir;
    // API belgesinde ise zarfın İÇİNDEDİR. Dördü de aynı hatayı aldığı için «Mikro'nun kendi hatası» sanıldı: ölçüm kördü. G, çekme
    // ucunun ve gece adımının bugün gönderdiği biçimdir; A ile yan yana okununca kök neden canlıda tek istekle görülür.
    // e-İrsaliye listesi: gelen yön 13.12.2026'da ölçüldü (alan adları gece çekiminin eşleyicisinde); giden yön ölçülmedi (o yönde
    // veri yok). İki yön (EIrsaliyeTipi 0 = giden, 1 = gelen). Hepsi son 90 gün, Size 5.
    const doksanGunOnce = new Date(Date.now() - 90 * 864e5).toISOString().slice(0, 10);
    const zarfIci: Array<{ ad: string; yontem: 'GelenFaturalarV2' | 'EIrsaliyeListesiV2'; p: Record<string, unknown> }> = [
      { ad: 'G_zarf_ici', yontem: 'GelenFaturalarV2', p: { IlkTarih: doksanGunOnce, SonTarih: bugun, GIBFaturaNo: '', VKNo: '', Size: 5, Index: 0 } },
      { ad: 'I_eirsaliye_giden', yontem: 'EIrsaliyeListesiV2', p: { IlkTarih: doksanGunOnce, SonTarih: bugun, Size: 5, Index: 0, EIrsaliyeTipi: 0 } },
      { ad: 'J_eirsaliye_gelen', yontem: 'EIrsaliyeListesiV2', p: { IlkTarih: doksanGunOnce, SonTarih: bugun, Size: 5, Index: 0, EIrsaliyeTipi: 1 } },
    ];
    let gYaniti: { ok: boolean; data: unknown } | null = null;       // K7 sondası G'nin ham yanıtını okur
    let jYaniti: { ok: boolean; data: unknown } | null = null;       // irsaliye sondası J'nin ham yanıtını okur
    for (const d of zarfIci) {
      try {
        const { ok, status, data } = await mikroPost(d.yontem, d.p, true);
        sonuc[d.ad] = { ok, status, hata: taniHatasi(ok, data), ham: data };
        if (d.ad === 'G_zarf_ici') gYaniti = { ok, data };
        if (d.ad === 'J_eirsaliye_gelen') jYaniti = { ok, data };
      } catch (e) {
        sonuc[d.ad] = { hata: (e as Error).message };
      }
    }
    /** Bir liste yanıtının ilk satırı (kimlik ve PDF sondaları ortak kullanır): yanıt hatalıysa `hatalı`, satır yoksa `satır yok`. */
    const ilkSatir = (yanit: { ok: boolean; data: unknown } | null): { satir: Record<string, unknown> } | { neden: 'hatalı' | 'satır yok' } => {
      if (!yanit || taniHatasi(yanit.ok, yanit.data) !== null) return { neden: 'hatalı' };
      const ilk = mikroSatirlar(yanit.data)[0];
      return !ilk || typeof ilk !== 'object' || Array.isArray(ilk) ? { neden: 'satır yok' } : { satir: ilk };
    };
    // Kimlik sondası (yalnız `?kimlik=1`): listenin ilk satırındaki `guid` ve `zarfID`, durum sorgusunun tanıyıp tanımadığını ölçer
    // (belge durumuna yan etkisi olmayan okuma; PDF yöntemleri çağrılmaz). Kimlik kırpılır, harf büyüklüğü ve tireler korunur:
    // amaç Mikro'nun kendi döndürdüğü kimliği olduğu gibi sınamak. Fatura (G, tür 0) ve e-irsaliye (J, tür 2) aynı yerel
    // yardımcıdan geçer; her çağrı kendi neden dizisini tutar. Sıra: önce fatura (guid, zarfID), sonra e-irsaliye.
    if (req.query.kimlik === '1') {
      const kimlikSondasi = async (
        yanit: { ok: boolean; data: unknown } | null, hataNedeni: string, eBelgeTipi: 0 | 2,
        anahtarlar: { guid: string; zarf: string; atlandi: string },
      ): Promise<void> => {
        const neden: string[] = [];
        const o = ilkSatir(yanit);
        if ('neden' in o) neden.push(o.neden === 'hatalı' ? hataNedeni : o.neden);
        else {
          const ilk = o.satir;
          for (const [alan, anahtar] of [['guid', anahtarlar.guid], ['zarfID', anahtarlar.zarf]] as const) {
            const ham = ilk[alan];
            const kimlik = typeof ham === 'string' ? ham.trim() : '';
            if (!ettnGecerli(kimlik)) { neden.push(`${alan} biçimsiz`); continue; }
            try {
              const o = durumDenemesiOzeti(eBelgeTipi, await eBelgeDurumSorgulama({ EBelge: { EFaturaTipi: 1, EBelgeTipi: eBelgeTipi, UUID: kimlik } }, { zamanAsimiMs: 15000 }));
              sonuc[anahtar] = { httpOk: o.httpOk, httpDurum: o.httpDurum, isError: o.isError, hata: o.hata, dataAnahtarlari: o.dataAnahtarlari };
            } catch (e) {
              sonuc[anahtar] = { httpOk: false, httpDurum: 0, isError: null, hata: e instanceof Error ? `${e.name}: ${e.message}` : String(e), dataAnahtarlari: [] };
            }
          }
        }
        if (!(anahtarlar.guid in sonuc) && !(anahtarlar.zarf in sonuc)) sonuc[anahtarlar.atlandi] = neden;
      };
      await kimlikSondasi(gYaniti, 'G hatalı', 0, { guid: 'K_durum_guid', zarf: 'K_durum_zarf', atlandi: 'K_durum_atlandi' });
      await kimlikSondasi(jYaniti, 'J hatalı', 2, { guid: 'K_durum_irs_guid', zarf: 'K_durum_irs_zarf', atlandi: 'K_durum_irs_atlandi' });
    }
    // PDF / XML sondası (yalnız `?pdf=1`; şartname `.wf/SARTNAME-ebelge-pdf.md` P3): belge yöntemlerinin yanıt ŞEKLİNİ ve kimliklerin BİÇİMİNİ ölçer.
    // Yazma YOK; kimlik ve belge içeriği DEĞERİ çıktıya girmez (`sondaOzeti`, `kimlikBicimi`, `maskele`). Mikro'ya yalnız tipli okuyan istemciyle
    // gidilir. Bütçe İSTEĞİN BAŞINDAN 80 sn (IIS / ARR ~120 sn'de 502 verir, tek `res.json` ile giden yanıt kaybolur); kalan 10 sn'nin altında
    // yeni çağrı yapılmaz. Bütün blok hata sarmalındadır: beklenmeyen hata `K_pdf_hata` olur, A–J ve `K_durum_*` yine döner.
    if (req.query.pdf === '1') {
      const atlandi: string[] = [];
      const atla = (neden: string): void => { if (!atlandi.includes(neden)) atlandi.push(neden); };
      const hataMetni = (e: unknown): string => maskele(e instanceof Error ? `${e.name}: ${e.message}` : String(e));
      const kalan = (): number => 80000 - (Date.now() - istekT0);
      const BUTCE_ALT = 10000;
      /** Mikro'ya yalnız bu biçimdeki kimlik gider; harf büyüklüğü KORUNUR (`guidAnahtari` küçültür: o yalnız karşılaştırmada kullanılır). */
      const gecerliKimlik = (v: unknown): string | null => { const k = guidParantezsiz(v); return guidBicimli(k) && ettnGecerli(k) ? k : null; };
      const askiKucuk = (v: string): string => v.replace(/[A-Z]/g, c => String.fromCharCode(c.charCodeAt(0) + 32));
      const sayiya = (v: unknown): number | null =>
        typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && /^\d{1,3}$/.test(v.trim()) ? Number(v.trim()) : null;
      type SqlOkuma = { rows: Record<string, unknown>[]; hata: string | null };
      /** Okuma sorgusu: fırlayan hata `hata` sayılır (`mikroSql` yalnız Mikro reddini / HTTP hatasını `hata` yapar); bütçe doluysa `null`. */
      const oku = async (sql: string, anahtar: string): Promise<SqlOkuma | null> => {
        if (kalan() < BUTCE_ALT) { atla(`${anahtar}: süre bütçesi doldu`); return null; }
        try { return await mikroSql(sql, { zamanAsimiMs: Math.min(20000, Math.floor(kalan() / 2)) }); }
        catch (e) { return { rows: [], hata: e instanceof Error ? `${e.name}: ${e.message}` : String(e) }; }
      };
      const belgeCagrisi = async (anahtar: string, tur: GovdeTuru, cagri: (secenek: OkuyanSecenek) => Promise<OkuyanYaniti>): Promise<void> => {
        if (kalan() < BUTCE_ALT) { atla(`${anahtar}: süre bütçesi doldu`); return; }
        try { sonuc[anahtar] = sondaOzeti(tur, await cagri({ zamanAsimiMs: Math.min(30000, Math.floor(kalan() / 2)) })); }
        catch (e) {
          sonuc[anahtar] = { httpOk: false, httpDurum: 0, isError: null, hata: hataMetni(e), sekil: 'yok', govdeVar: false, enUzunDizgi: null, icerikGibi: null, icerikSinifi: null, metinler: [] };
        }
      };
      try {
        // (1) Şema. Boş dönerse ya da süre dolarsa 2–4 ve kimliğe bağlı çağrılar atlanır; kutu çağrıları yine koşar.
        let sayac: ReturnType<typeof setTimeout> | undefined;
        let kolonlar: string[] = [];
        const semaDenendi = kalan() >= BUTCE_ALT;
        if (semaDenendi) {
          try {
            kolonlar = await Promise.race([
              mikroKolonlar('CARI_HESAP_HAREKETLERI'),
              new Promise<string[]>(coz => { sayac = setTimeout(() => coz([]), Math.min(20000, kalan())); }),
            ]);
          } finally { clearTimeout(sayac); }
        }
        const kolon = (ad: string): string | null => { const k = gercekAd(kolonlar, ad); return k && sqlTanimlayici(k) ? k : null; };
        let guidK: string | null = null, uuidK: string | null = null, belgeNoK: string | null = null, turK: string | null = null, iadeK: string | null = null;
        if (!semaDenendi) atla('şema: süre bütçesi doldu');
        else if (!kolonlar.length) atla('şema okunamadı');
        else {
          guidK = kolon('cha_Guid'); uuidK = kolon('cha_uuid'); belgeNoK = kolon('cha_belge_no'); turK = kolon('cha_ebelge_turu'); iadeK = kolon('cha_normal_Iade');
        }
        const kutu = ilkSatir(gYaniti);
        const kutuGuid = 'satir' in kutu ? gecerliKimlik(kutu.satir.guid) : null;

        // (2) Eşleme ölçümü: kutu satırlarının belge numarası cari harekette var mı, `uuid` kutu `guid`'iyle aynı mı. Sayılar KUTU SATIRI bazındadır.
        if (kolonlar.length) {
          if (!uuidK) atla('cha_uuid kolonu yok');
          if (!belgeNoK) atla('cha_belge_no kolonu yok');
        }
        if (uuidK && belgeNoK) {
          if ('neden' in kutu) atla(kutu.neden === 'hatalı' ? 'G hatalı' : 'kutu satırı yok');
          else {
            const kutuSatirlari = mikroSatirlar(gYaniti?.data).slice(0, 5).filter((r): r is Record<string, unknown> => !!r && typeof r === 'object' && !Array.isArray(r));
            const belgeNoAlani = (r: Record<string, unknown>): string | null => {
              const anahtar = Object.keys(r).find(k => k.toLowerCase() === 'efaturaid');
              const deger = anahtar === undefined ? undefined : r[anahtar];
              return typeof deger === 'string' && /^[A-Za-z0-9]{16}$/.test(deger.trim()) ? deger.trim() : null;
            };
            const numaralar = [...new Set(kutuSatirlari.map(belgeNoAlani).filter((n): n is string => n !== null))];
            if (!numaralar.length) atla('kutuda geçerli belge numarası yok');
            else {
              const o = await oku(
                `SELECT LTRIM(RTRIM(CAST(cha.${belgeNoK} AS nvarchar(50)))) AS belgeNo, cha.cha_tip AS tip, CAST(cha.${uuidK} AS nvarchar(40)) AS uuid ` +
                `FROM CARI_HESAP_HAREKETLERI cha WHERE ${FATURA_EVRAK_KOSULU} AND ISNULL(cha.cha_iptal, 0) = 0 AND ` +
                `LTRIM(RTRIM(CAST(cha.${belgeNoK} AS nvarchar(50)))) IN (${numaralar.map(n => `'${n}'`).join(', ')})`,
                'K_esleme_kutu',
              );
              if (o) {
                if (o.hata !== null) sonuc.K_esleme_kutu = { hata: maskele(o.hata) };
                else {
                  const cari = (n: string) => o.rows.filter(r => askiKucuk(String(r.belgeNo ?? '').trim()) === askiKucuk(n));
                  const ozet = { kutuSatiri: kutuSatirlari.length, belgeNoGecerli: 0, defterdeBulunan: 0, uuidDolu: 0, uuidKutuGuidiyleAyni: 0, alisSatiri: 0 };
                  for (const satir of kutuSatirlari) {
                    const no = belgeNoAlani(satir);
                    if (no === null) continue;
                    ozet.belgeNoGecerli += 1;
                    const eslesen = cari(no);
                    if (!eslesen.length) continue;
                    ozet.defterdeBulunan += 1;
                    if (eslesen.some(r => gecerliKimlik(r.uuid) !== null)) ozet.uuidDolu += 1;
                    const kendi = guidAnahtari(satir.guid);
                    if (kendi !== '' && eslesen.some(r => guidAnahtari(r.uuid) === kendi)) ozet.uuidKutuGuidiyleAyni += 1;
                    if (eslesen.some(r => String(r.tip ?? '').trim() === '1')) ozet.alisSatiri += 1;
                  }
                  sonuc.K_esleme_kutu = ozet;
                }
              }
            }
          }
        }

        // (3, 4) Satış (`cha_tip = 0`) ve alış (`cha_tip = 1`) okuması: TEK satır seçilir (uuid'li ve guid'li ilk satır; yoksa guid'li ilk satır).
        const kimlikOku = async (yon: 0 | 1, anahtar: string, ad: 'satış' | 'alış', ekAd: 'satışta' | 'alışta'): Promise<{ guid: string; uuid: string | null } | null> => {
          if (!guidK) return null;
          const secim = [
            `cha.${guidK} AS guid`,
            ...(uuidK ? [`CAST(cha.${uuidK} AS nvarchar(40)) AS uuid`, `cha.${uuidK} AS uuidHam`] : []),
            ...(turK ? [`cha.${turK} AS belgeTuru`] : []),
            ...(iadeK ? [`cha.${iadeK} AS iade`] : []),
            'cha.cha_tarihi AS tarih',
          ];
          const o = await oku(
            `SELECT TOP 30 ${secim.join(', ')} FROM CARI_HESAP_HAREKETLERI cha WHERE ${FATURA_EVRAK_KOSULU} AND cha.cha_tip = ${yon} AND ` +
            `ISNULL(cha.cha_iptal, 0) = 0${kesimKosulu} ` +
            'ORDER BY cha.cha_tarihi DESC, cha.cha_evrakno_sira DESC',
            anahtar,
          );
          if (!o) return null;
          if (o.hata !== null) { atla(`${ad} okuması hatalı: ${maskele(o.hata)}`); return null; }
          const satirlar = o.rows;
          const uuidDolu = satirlar.filter(r => gecerliKimlik(r.uuid) !== null).length;
          const uuidliSira = satirlar.findIndex(r => gecerliKimlik(r.guid) !== null && gecerliKimlik(r.uuid) !== null);
          const sira = uuidliSira >= 0 ? uuidliSira : satirlar.findIndex(r => gecerliKimlik(r.guid) !== null);
          const secilen = sira >= 0 ? satirlar[sira] : null;
          sonuc[anahtar] = {
            okunan: satirlar.length,
            uuidDolu,
            secilenSira: secilen ? sira : null,
            secilenUuidli: secilen ? uuidliSira >= 0 : null,
            guid: secilen ? kimlikBicimi(secilen.guid) : null,
            uuidHam: secilen ? kimlikBicimi(secilen.uuidHam) : null,
            uuid: secilen ? kimlikBicimi(secilen.uuid) : null,
            belgeTuru: secilen ? sayiya(secilen.belgeTuru) : null,
            iade: secilen ? sayiya(secilen.iade) : null,
            yasGun: secilen ? yasGun(secilen.tarih, Date.now()) : null,
          };
          if (!satirlar.length) { atla(`${ad} faturası yok`); return null; }
          if (!secilen) { atla(`${ad} kimliği biçimsiz`); return null; }
          if (uuidliSira < 0 && uuidK) atla(`${ekAd} uuid dolu satır yok`);
          return { guid: gecerliKimlik(secilen.guid) as string, uuid: uuidliSira >= 0 ? gecerliKimlik(secilen.uuid) : null };
        };
        if (kolonlar.length && !guidK) atla('cha_Guid kolonu yok');
        // Satış / alış okuması GİB'e gönderilmiş olması beklenen faturayı seçer: kesim gününden (dün) ÖNCEKİ faturalar (en yeni aday en az iki takvim günü yaşında).
        const kesim = kesimTarihi(bugun, 1);
        if (kesim === null) atla('kesim tarihi hesaplanamadı');
        const kesimKosulu = kesim === null ? '' : ` AND cha.cha_tarihi < '${kesim}'`;
        const satis = await kimlikOku(0, 'K_kimlik_satis', 'satış', 'satışta');
        const alis = await kimlikOku(1, 'K_kimlik_alis', 'alış', 'alışta');

        // (5) PDF çağrıları, (6) XML çağrıları: kimliği olmayan çağrı sessizce atlanır (neden kimliğin okunduğu adımda yazıldı).
        const kutuNedeni = (): void => {
          if ('neden' in kutu) atla(kutu.neden === 'hatalı' ? 'G hatalı' : 'kutu satırı yok');
          else if (!kutuGuid) atla('kutu guid biçimsiz');
        };
        if (satis) await belgeCagrisi('K_pdf_satis', 'pdf', s => faturaPdf({ Fatura_Guid: satis.guid }, s));
        if (alis?.uuid) await belgeCagrisi('K_pdf_alis_uuid', 'pdf', s => gelenFaturaPdf({ UUID: alis.uuid as string }, s));
        if (alis) await belgeCagrisi('K_pdf_alis_guid', 'pdf', s => faturaPdf({ Fatura_Guid: alis.guid }, s));
        if (kutuGuid) await belgeCagrisi('K_pdf_kutu', 'pdf', s => gelenFaturaPdf({ UUID: kutuGuid }, s)); else kutuNedeni();
        if (satis?.uuid) {
          for (const [anahtar, eBelgeTipi] of [['K_xml_satis_e0', 0], ['K_xml_satis_e1', 1]] as const) {
            await belgeCagrisi(anahtar, 'xml', s => eBelgeXml({ EBelge: { EFaturaTipi: 0, EBelgeTipi: eBelgeTipi, UUID: satis.uuid as string } }, s));
          }
        }
        if (alis?.uuid) await belgeCagrisi('K_xml_alis', 'xml', s => eBelgeXml({ EBelge: { EFaturaTipi: 1, EBelgeTipi: 0, UUID: alis.uuid as string } }, s));
        if (kutuGuid) await belgeCagrisi('K_xml_kutu', 'xml', s => eBelgeXml({ EBelge: { EFaturaTipi: 1, EBelgeTipi: 0, UUID: kutuGuid } }, s));
      } catch (e) {
        sonuc.K_pdf_hata = hataMetni(e);
      }
      if (atlandi.length) sonuc.K_pdf_atlandi = atlandi;
    }
    res.json({ success: true, sonuc });
  });
}
