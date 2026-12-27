/**
 * opsWatchdog.ts - Operasyon Bekcisi + disk nobetcisi.
 *
 * server.ts'ten AYRILDI (2026-08-24). O dosya 12.754 satira ulasmisti ve
 * buyumeye devam ediyordu; bolunmesi acik teknik borctu.
 *
 * ILK CIKARILAN PARCA BU, cunku RISKI EN DUSUK olan: bekci istek yolunda
 * degil - iki cron ve tek bir okuma rotasi. Bozulsa bile uygulama hizmet
 * vermeye devam eder. Ayni desen (bagimliliklari acik parametreyle gecir,
 * yan etkileri init'te topla) sonraki cikarmalarda tekrarlanacak.
 *
 * BAGIMLILIKLAR NEDEN GETTER: `pgPool` ve `adminDb` server.ts'te sonradan
 * atanan `let` baglantilari. Deger olarak gecilseydi init aninda null
 * olurlardi. Getter ile her cagride guncel deger okunur ve veritabani
 * baslatma koduna HIC dokunmadan ayrilma yapilabildi.
 */
import type { AdminDbLike } from './adminDbTypes.js';
import { zamanla, isGunu } from './zamanla.js';
import { denemeMi } from './calismaKipi.js';
import { kosturucu, isDurumlari, suankiKosuId, type GovdeDonusu } from './isKosturucu.js';
import { kosulariOku, zamanliIsleriDegerlendir } from './isKosulari.js';
// Mağaza talep kontrolünün okudukları. Hiçbiri bu modülü (ve server.ts'i) içe
// AKTARMAZ — döngü yok (ölçüldü 2026-10-08; çiti: opsWatchdog.magazaTalep.test.ts).
// Sayaç okuyucuları rota modülleriyle AYNI yoldan (`.js`) içe aktarılır: sayaçlar modül düzeyindedir, farklı yoldan
// ikinci bir modül örneği oluşsa bekçi hep sıfır görürdü (server.ts içe aktarım notu).
import {
  smtpYapilandirmasi, smtpDogrula, smtpIletiGonder, postaSondasi, postaYapilandirmasi, uyariAlicisi, magazaKutusu,
} from './smtpPosta.js';
import { ortamdanKiraci, rolluKiracilar } from './kiraciOrtami.js';
import { tamDokumHukmu } from '../lib/tamDokum.js';
import { bakimKilidiDenetimi, bakimKilidiVar } from './bakimKilidi.js';
import { BEKCI_CEKIRDEK_SQL, CEKIRDEK_HATA_SQL, DIS_ROL_KAYDI_SQL } from './istemciHatasiBelgesi.js';
import { magazaSayaclari, magazaTakipSayaclari } from './routes/magazaRoutes.js';
import { magazaPanelSayaclari } from './routes/magazaPanelZinciri.js';
import { magazaBayiSayaclari } from './routes/magazaBayiZinciri.js';
import {
  magazaAcikSayimi, magazaSilinmisSayimi, magazaYasMetni, MAGAZA_SILINMIS_PENCERESI_GUN, type MagazaAcikSayimi,
} from './kanal/magazaAcikSayim.js';
// Bildirim durumlarının kapalı kümesi TEK yerde tanımlıdır (ops özetinin sayım modülü); bekçi içe aktarır, kopyalamaz.
import { MAGAZA_BILDIRIM_DURUMLARI } from './kanal/magazaBildirimSayim.js';
// «Silinmemiş» ölçütü de TEK sabittir (yazma yolları, açık sayımı ve kaçan süpürmesiyle AYNI); bekçi kopya ölçüt yazmaz.
import { MAGAZA_SILINMEMIS_SQL } from './kanal/magazaDurum.js';
import {
  MAGAZA_TALEP_KOLEKSIYONU, MAGAZA_BILDIRIM_BEKLEME_SINIRI_MS, MAGAZA_BILDIRIM_HATA_SINIFLARI,
  type MagazaBildirimDurumu, type MagazaBildirimHataSinifi,
} from '../lib/magazaTalep.js';
// Yeniden deneme kuyruğunun sahiplik kuralı (K10) — saf modül; istemci yürütücüsüyle AYNI kaynak.
import { KUYRUK_KOLEKSIYONU, bekleyenIsSinifi, isSahibi, type KuyrukIsi } from '../lib/kuyrukSahipligi.js';
import { APP_ROLES, type AppRole } from '../lib/rbac.js';
import fs from 'fs';
import path from 'path';
import tls from 'tls';
import pg from 'pg';

export interface OpsDeps {
  // Sorgu sonucu server.ts'teki kullanimla ayni gevseklikte: satirlar dinamik
  // JSONB gövdeleri tasiyor, dar bir tip burada yalnizca cast gurultusu uretir.
  getPgPool: () => { query: (sql: string, params?: unknown[]) => Promise<{ rows: any[] }> } | null;
  /** `any` DEGIL: yapisal tip, tip denetimini korur (bkz. adminDbTypes.ts). */
  getAdminDb: () => AdminDbLike | null;
  pgServerTimestamp: () => any;
  getMikroCreds: () => Promise<unknown>;
  /** Kur onbellegi - tazelik kontrolu icin. Sonradan atanan bir `let`, getter. */
  getCachedExchangeRates: () => { rates: Record<string, number>; source: string; updatedAt: string } | null;
  /** Gemini saglik sondasi. Rota katmani tarafindan atanir; null ise kontrol atlanir. */
  getAiHealthProbe: () => (() => Promise<{ ok: boolean; detail: string }>) | null;
  /**
   * Oturumsuz sunucu bağlamının kiracı çözümleyicisi (server.ts `serverTenantId`);
   * boş dizge = çözülemedi. Mağaza talep ucu AYNI çözümleyiciyle yazar: boşsa uç
   * 503 döner ve mağaza bunu görmez — bekçi buradan ölçer (`magaza_talep`).
   */
  serverTenantId: () => Promise<string>;
  /**
   * Site paneli («ERP ile bağlan», mağaza dilim 2a § 3.7) yapılandırması: panel anahtarı ve dönüş adresi VAR mı.
   * server.ts'te BİR kez çözülen değerlerin (panelin gördüğü AYNI tanımlayıcılar) varlığıdır; bekçi ortamdan yeniden
   * türetmez — ikinci bir türetme panelin gördüğünden ayrışabilirdi. Değer DEĞİL yalnız varlık: anahtar sırdır.
   * Biri yoksa `yetki-kodu` ve bütün `/api/magaza/panel/*` uçları 503 `panel-yapilandirilmamis` döner.
   */
  magazaPanelYapilandirmasi: () => { anahtarVar: boolean; donusVar: boolean };
  /**
   * Müşteri / bayi ekranı (2026-10-21, şartname «müşteri siparişlerim» H3) — AYNI kalıp: imza + sipariş kimliği anahtarı ikisi de
   * VAR mı (`anahtarVar`) ve dönüş adresi (`MAGAZA_BAYI_DONUS`, varsayılan bayi.html) geçerli mi (`donusVar`). Yalnız varlık.
   * Biri yoksa bayi köprüsünün ERP uçları ve bütün `/api/magaza/bayi/*` uçları 503 `bayi-yapilandirilmamis` döner.
   */
  magazaBayiYapilandirmasi: () => { anahtarVar: boolean; donusVar: boolean };
}

/** `client_errors` kontrolünün geçti / kaldı eşiği: son 24 saatte ÇEKİRDEK hata sayısı. */
export const CLIENT_HATA_ESIGI = 50;

/**
 * `client_errors` sonucu (saf; YY-1.1): eşik yalnız çekirdek hata sayısıdır, gürültü ve sekme × sürüm kırılımı BİLGİdir.
 * Kırılım boşsa (çekirdek hata yok) metne eklenmez.
 */
export function istemciHatasiBekciSonucu(cekirdek: number, gurultu: number, enCok: ReadonlyArray<{ sekme: string; surum: string; n: number }>, disRol?: number): { ok: boolean; detail: string } {
  const kirilim = enCok.length ? `; en çok: ${enCok.map(e => `${e.sekme}/${e.surum} ${e.n}`).join(', ')}` : '';
  return { ok: cekirdek <= CLIENT_HATA_ESIGI, detail: `son 24 saatte ${cekirdek} çekirdek client hatası (eşik ≤${CLIENT_HATA_ESIGI}); gürültü ${gurultu} (bilgi)${disRol ? `; dış rol çekirdek türü ${disRol} (eşiğe katılmaz)` : ''}${kirilim}` };
}

/** Kayit saklama sureleri. Hem bekci (asim var mi?) hem saklamaSuresiUygula
 *  (silme) bunu okur - tek kaynak. */
export const SAKLAMA_KURALLARI: Array<{ coll: string; gun: number }> = [
  { coll: 'clientErrors', gun: 90 },
  { coll: 'auditLog', gun: 730 },
];

let D: OpsDeps;

/**
 * Bagimliliklara guvenli erisim. `D` atanmadan bir islev cagrilirsa
 * `Cannot read properties of undefined` gibi ANLAMSIZ bir hata yerine ne
 * yapilmasi gerektigini SOYLEYEN bir hata verir.
 *
 * Bugun tum cagiranlar initOpsWatchdog'dan sonra kosuyor; bu koruma gelecek
 * icin: bu modul, server.ts'in kalan parcalarini ayirmak icin SABLON olarak
 * duruyor ve bir sonraki modul bunu kendi yuklenme aninda cagirirsa hata
 * kaynagini gostermeden coker.
 */
function deps(): OpsDeps {
  if (!D) throw new Error('opsWatchdog: initOpsWatchdog() cagrilmadan kullanilamaz.');
  return D;
}

export interface OpsCheckResult { key: string; ok: boolean; detail: string }

/** Ayrıntıya ve günlüğe ADRES yazılmaz; yalnız alan adı. */
const alanAdi = (adres: string): string => adres.slice(adres.lastIndexOf('@') + 1);

/**
 * `uyari_hatti` (26.12.2026: Resend kaldırıldı; uyarı postası kendi sunucumuzdan). Satırlar SIRAYLA sınanır, ilk uyan
 * hüküm verir. Ayrıntıya adres ve ham sunucu metni yazılmaz (yalnız alan adı, anahtar ADI, neden kodu).
 */
async function uyariHattiKontrolu(): Promise<{ ok: boolean; detail: string }> {
  const yapi = postaYapilandirmasi();
  if (yapi.kip === 'kapali') {
    return /^https:\/\//i.test((process.env.APP_URL ?? '').trim())
      ? { ok: false, detail: 'BÜTÜN POSTA KAPALI (MAGAZA_BILDIRIM=kapali): uyarı, disk, rapor ve davet postası gitmiyor' }
      : { ok: true, detail: 'posta kapalı (hazırlık)' };
  }
  if (!yapi.tamam) {
    const adlar = yapi.eksik.map(ortamAnahtarAdi).join(', ');
    return { ok: false, detail: `posta taşıma ayarı eksik: ${adlar || 'anahtar adı bildirilmedi'}` };
  }
  const alici = uyariAlicisi();
  const sonda = await postaSondasi(alici.adres);
  const hat = `SMTP ${yapi.kip} · alıcı alanı: ${alanAdi(alici.adres)}`
    + (sonda.ok && yapi.kip === 'kimlikli' ? ' · bağlantı ve kimlik doğrulandı (alıcı kabulü sınanmaz)' : '');
  const yedek = alici.kaynak === 'yerel-kutu' ? ' · yerel kutu kullanılıyor' : '';
  if (!sonda.ok) return { ok: false, detail: `posta sondası başarısız: ${sonda.neden} · ${hat}${yedek}` };
  if (alici.sorun === 'gecersiz') return { ok: false, detail: `yapılandırılan uyarı adresi geçersiz · ${hat}${yedek}` };
  if (alici.sorun === 'dis-alan') {
    return { ok: true, detail: `yapılandırılan uyarı adresi şirket alan adının dışında; bu kipte ulaşılamıyor, uyarılar yerel kutuya gidiyor · ${hat}` };
  }
  if (alici.kaynak === 'yerel-kutu' && magazaKutusu() === null) {
    return { ok: false, detail: `yerel kutu yedeği kullanılamıyor: MAGAZA_BILDIRIM_ALICI geçersiz · ${hat}${yedek}` };
  }
  if (alici.sorun === 'tanimsiz') return { ok: true, detail: `uyarı adresi tanımlı değil, uyarılar yerel kutuya gidiyor · ${hat}` };
  return { ok: true, detail: hat };
}

function opsToMs(v: unknown): number {
  if (!v) return 0;
  if (v instanceof Date) return v.getTime();
  if (typeof v === 'number') return v;
  if (typeof v === 'string') { const t = new Date(v).getTime(); return Number.isFinite(t) ? t : 0; }
  if (typeof v === 'object' && 'seconds' in (v as Record<string, unknown>)) return Number((v as Record<string, unknown>).seconds) * 1000;
  return 0;
}

// ── Mağaza sipariş talebi kontrolü (`magaza_talep`) ───────────────────────────
//
// NEDEN VAR: `POST /api/magaza/siparis-talebi` KİMLİKSİZ bir uçtur ve mağaza
// (www.cetpa.com.tr) yanıtı OKUMAZ. Uç 503'e düşerse ya da bildirim e-postası
// gitmezse müşteri «talebiniz alındı» görür, içeride kimse bir şey görmez —
// bu projenin en pahalı hata sınıfı (sessiz başarısızlık). Üç şey ölçülür,
// TEK sonuç üretilir:
//   (a) Yapılandırma — talep sayısından BAĞIMSIZ. SMTP anahtarı eksikse kırmızı
//       (her sabah kırmızı görünmesi gürültü değil kurulum eksiğidir; `uyari_hatti`
//       emsali). Tamsa bağlantı gerçekten denenir (posta GÖNDERİLMEZ).
//   (b) Sayım — ölçüt `updated_at` DEĞİL `data->>'olusturma'`: bildirim sonucu
//       yazılırken `updated_at` ilerler, eski talep «yeni» sayılırdı. Gitmeyen
//       bildirim (gönderilemedi / yapılandırılmamış / takılı bekleyen) YALNIZ son
//       7 günün talebindeyse kırmızıdır; daha eskisi ayrıntıda bilgi olarak sayılır.
//       Süresiz sayımda tek eski satır kontrolü kalıcı kırmızıda tutuyordu ve her
//       sabahki aynı kırmızı YENİ arızayı ayırt edilemez kılıyordu. Satırı kapatmanın
//       yolu ERP'deki «Yeniden gönder»dir (dilim 2a, `POST /api/magaza-talepleri/:id/bildirim-gonder`):
//       talebi `bekliyor`a alır, işçi sonucu yazınca sayımdan düşer. Elle gönderim bu
//       sayıma DOKUNMAZ — yaş `olusturma`dan ölçülür, tazelenen `bildirim.zaman`dan değil
//       (bkz. `magazaTalepSayimSql`). Yaşı okunamayan satır «eski» sayılmaz.
//       SİLİNMİŞ TALEP (inceleme 2b, bulgu 8): yumuşak silinen talebin gitmeyen bildirimi kırmızıya SAYILMAZ (üç kırmızı
//       sütun silinmişi dışlar; iki alanda da). Silinmiş talepte «Yeniden gönder» 409 `silindi` döner ve kaçan süpürmesi
//       onu sahiplenmez — sayılsaydı satır 7 gün boyunca kapatılamayan bir kırmızı olurdu. Talep geri alınırsa bildirimi
//       yeniden sayılır; silinmişler «silinmiş: N (son 30 gün)» parçasında görünmeye devam eder.
//       REVİZE BİLDİRİMİ (dilim 2b, § 10.7): içerik revizyonunun AYRI bildirimi (`bildirimRevize`) AYNI
//       kalıptan üretilen ikinci sorguyla, AYRI parçada sayılır («revize bildirimi: …»); yaşı revizyonun
//       zamanından (`icerikZamani`) ölçülür. İki alandan biri eşiği aşarsa kırmızıdır; kapalı kipte
//       `yapilandirilmamis` iki alanda da bilgidir. Satırı kapatmanın yolu yine ERP'deki «Yeniden gönder»dir
//       (revize rozeti; aynı uç, `?tur=revize`).
//   (c) Kullanılabilirlik — kiracı çözülemiyorsa, çözülen kimlik hiçbir kiracıyla
//       eşleşmiyorsa (hayalet kiracı) ya da pg havuzu yoksa uç yazamaz. Uç süreç
//       başından beri 500 döndüyse de kırmızı (öbür uç sayaçları yalnız bilgidir).
//   (d) Site paneli (dilim 2a) — panel anahtarı ya da dönüş adresi yoksa panel HİÇ
//       çalışmaz (bütün panel uçları 503 `panel-yapilandirilmamis`); kırmızı. Kiracı
//       çözülemiyorsa panel de 503 verir: (c)'nin kırmızısı ikisini de kapsar.
//   (e) Açık talepler (dilim 2a) — sayı, aşama dağılımı ve en eski açık talebin yaşı.
//       BİLGİDİR (eşik yok — alarm eşiği kullanıcı kararı); yalnız okunamayan sayım
//       kırmızıdır. Ölçüt panel listesiyle aynı sabit (`MAGAZA_ACIK_SQL`); kalem teslim
//       işaretleri ve «etiket basıldı» açıklığı da yaşı da değiştirmez. Dilim 2b: yumuşak SİLİNEN
//       talep açık SAYILMAZ (aynı sabit silinmemiş koşulunu da taşır); ayrı parçada «silinmiş: N
//       (son 30 gün)» yazılır — o da bilgidir, yalnız okunamayan sayım kırmızıdır.
// Üç sayaç okuyucusu ÜÇ AYRI parçada yazılır: `magazaSayaclari()` (dilim 1 uçları),
// `magazaPanelSayaclari()` (panel + ERP uçları) ve `magazaTakipSayaclari()` (takip sorgusu).
//
// AYRINTIYA NE YAZILMAZ: kişisel veri, sır DEĞERİ, hata METNİ. Ayrıntı
// `opsChecks`'e kaydedilir ve uyarı e-postasıyla gider. Eksik anahtarın yalnız
// ADI, SMTP hatasının yalnız SINIFI, yakalanan hatanın yalnız KODU yazılır.

/** `smtpDogrula()` için bekçinin KENDİ üst sınırı: doğrulayıcının iç süre sınırları
 *  (bağlantı / karşılama / soket) art arda işleyebilir; bekçi koşusu ona takılmaz. */
const SMTP_DOGRULAMA_SINIRI_MS = 10_000;
const SURE_DOLDU = Symbol('süre doldu');
const GUN_MS = 86_400_000;
/**
 * Gitmeyen bildirimin KIRMIZI sayıldığı pencere (talebin `olusturma`sına göre); daha eskisi yalnız bilgidir.
 * Alt sınır teknik: bekçi günde bir koşar (24 saat) + kuyruğun yeniden deneme ufku (yaklaşık 2 saat) + kaçan bir koşu —
 * daha kısa pencere arızayı HİÇ kırmızı göstermeden düşürebilir. 7 gün: inceleme turu kararı (2026-10-08).
 * Pencere hiçbir satırı silmez / değiştirmez; talep sekmede «bildirim gönderilmedi» uyarısıyla görünmeye devam eder.
 */
const MAGAZA_BILDIRIM_KIRMIZI_PENCERESI_MS = 7 * GUN_MS;
/** `olusturma` bu sunucunun saatiyle yazılır; «şimdi»nin bu kadar ilerisi hâlâ geçerli zaman sayılır. */
const SAAT_TOLERANSI_MS = 5 * 60_000;

/** Sayılan bildirim alanı: `bildirim` = talebin ilk bildirimi · `bildirimRevize` = içerik revizyonu bildirimi (dilim 2b). */
export type MagazaSayimYolu = 'bildirim' | 'bildirimRevize';

/**
 * Bildirimin YAŞ alanı — yoldan türetilir (§ 10.7; kapı 4, Y2): ilk bildirimde talebin `olusturma`sı, revizede revizyonun
 * zamanı `icerikZamani` (revizenin `olusturma` eşdeğeri; ekran rozetinin `taban`ıyla aynı dayanak). İKİSİ DE işçi
 * yazımlarıyla İLERLEMEZ. `<yol>.zaman` yaş alanı DEĞİLDİR: işçi her yeniden denemede, ERP'deki «Yeniden gönder» her
 * tıklamada onu tazeler — yaş ondan ölçülseydi «bekleyen» penceresi her denemede sıfırlanır, eski revize hiç «pencereden
 * eski» olmaz ve bekçi 8 deneme (≈ 2 sa 22 dk) boyunca susardı.
 */
const SAYIM_YAS_ALANI: Readonly<Record<MagazaSayimYolu, string>> = { bildirim: 'olusturma', bildirimRevize: 'icerikZamani' };

/**
 * Yaş alanı kırmızı penceresinden KANITLI eski mi ($5 = pencerenin başı): sunucunun yazdığı biçimde (`toISOString()`) VE
 * $5'ten küçük. Eksik (NULL) ya da biçimsiz değer «eski» SAYILMAZ (`COALESCE(…, false)`) — yaşı okunamayan satır bilgiye
 * düşmez, kırmızıda kalır. Biçim denetimi ŞART: yalnız metin karşılaştırmasında boş dizge ya da '0' / '2020-bozuk' gibi
 * bir değer bayt sırasında eşikten «küçük» çıkar ve sessizce bilgiye düşerdi (ölçüldü 2026-10-08). Desende ters bölü YOK
 * (`[.]`, `[0-9]`): şablon dizgesi ters bölüyü yutardı.
 */
const penceredenEskiSql = (yasAlani: string): string => `COALESCE((data->>'${yasAlani}') COLLATE "C" ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}[.][0-9]{3}Z$'
              AND (data->>'${yasAlani}') COLLATE "C" < $5, false)`;

/**
 * Bekçinin saydığı durumlar = kapalı küme − `gitti` (dört dizgeden ÜÇÜ; `gitti` sayılmaz, dört değer dışında sütun yok).
 * Dizgeler `MAGAZA_BILDIRIM_DURUMLARI`'ndan SÜZÜLÜR (ikinci bir liste yazılmaz); `Record` tipi kümeye kilitlidir — kapalı
 * kümeye beşinci bir durum eklenirse burası DERLENMEZ (yeni durumun kırmızı mı bilgi mi olduğuna bilerek karar verilir).
 * Sıra sütun sırasıdır ve `eski_gitmeyen` sütununun `IN (…)` listesinin sırasıdır.
 */
type GitmeyenDurum = Exclude<MagazaBildirimDurumu, 'gitti'>;
const GITMEYEN_SIRASI: Readonly<Record<GitmeyenDurum, number>> = { gonderilemedi: 0, yapilandirilmamis: 1, bekliyor: 2 };
const GITMEYEN_DURUMLAR: readonly GitmeyenDurum[] = MAGAZA_BILDIRIM_DURUMLARI
  .filter((d): d is GitmeyenDurum => d !== 'gitti')
  .sort((a, b) => GITMEYEN_SIRASI[a] - GITMEYEN_SIRASI[b]);

/**
 * $1 koleksiyon · $2 «son 24 saat» eşiği · $3 bekleme eşiği · $4 üst sınır (şimdi + tolerans) ·
 * $5 kırmızı penceresinin başı (şimdi − MAGAZA_BILDIRIM_KIRMIZI_PENCERESI_MS).
 *
 * Yaş alanı (`olusturma` / `icerikZamani`) ISO-8601 UTC METİNDİR (`toISOString()`): aynı biçimdeki iki metnin
 * bayt sırası zaman sırasıdır; `COLLATE "C"` veritabanının dil sıralamasını devreden
 * çıkarır. Karşılaştırma BİLEREK metin: `::timestamptz` dönüşümü tek bozuk satırda
 * bütün sorguyu düşürürdü.
 *
 * «Bekleyen» = TAZE olduğu KANITLANAMAYAN `bekliyor`. Yaş alanı eksik ya da
 * zaman olmayan satır bekleyen sayılır — bilinmeyen yaş sessizce «taze» sayılmaz.
 *
 * Kırmızıya giren üç sayım (`gonderilemedi`, `yapilandirilmamis`, `bekleyen`) pencereden KANITLI eski satırı saymaz;
 * o satırlar `eski_gitmeyen` sütununda toplanır (ayrıntıda bilgi). Gitmeyen her satır bu dört sütundan EN ÇOK birine
 * düşer (taze `bekliyor` hiçbirine). Yaşı okunamayan satır iki yönde de kanıtsızdır: ne «taze» ne «pencereden eski»
 * sayılır, kırmızıda kalır.
 *
 * ÜRETİCİ (dilim 2a § 6 → dilim 2b § 10.7): `yol` belgedeki bildirim alanıdır. İki alan AYNI kalıptan üretilir (iki kopya
 * sorgu YOK): `'bildirim'` çıktısı dilim 1'in sorgusudur + (inceleme 2b, bulgu 8) üç kırmızı sütunda silinmemiş koşulu;
 * `'bildirimRevize'` aynı metnin `data->'bildirimRevize'` ve `icerikZamani` yaşıyla sürümüdür (`toplam` her iki çıktıda
 * koleksiyonun satır sayısıdır; revize çıktısında `son24` = son 24 saatte REVİZE edilen talep).
 *
 * SİLİNMİŞ TALEP: kırmızıya giren üç sayım yumuşak silinen talebi SAYMAZ (`MAGAZA_SILINMEMIS_SQL` — her yerdeki AYNI
 * sabit; geri alınmış `silindi: null` silinmemiştir, yeniden sayılır). `toplam`, `son24` ve `eski_gitmeyen` (bilgi)
 * silinmişi dışlamaz: üçü de kırmızı üretmez.
 *
 * YAŞ yolun KENDİ yaş alanıyla ölçülür (`SAYIM_YAS_ALANI`), `<yol>.zaman` ile DEĞİL: işçi her denemede, ERP'deki elle
 * «Yeniden gönder» her tıklamada `<yol>.zaman`ı tazeler. Yaş ondan ölçülseydi bir günlük gitmeyen bildirim her tazelemede
 * «taze» görünür, bekçi susardı. Ekranın `max(taban, <yol>.zaman)` kuralı (rozet «gönderiliyor» der) ekran içindir,
 * bekçiye taşınmaz.
 */
export function magazaTalepSayimSql(yol: MagazaSayimYolu): string {
  const yas = SAYIM_YAS_ALANI[yol];
  const eski = penceredenEskiSql(yas);
  const kirmiziSutunlari = GITMEYEN_DURUMLAR.map(d => (d === 'bekliyor'
    ? `(count(*) FILTER (WHERE data->'${yol}'->>'durum' = '${d}'
            AND NOT COALESCE((data->>'${yas}') COLLATE "C" BETWEEN $3 AND $4, false)
            AND NOT ${eski}
            AND ${MAGAZA_SILINMEMIS_SQL}))::int AS bekleyen`
    : `(count(*) FILTER (WHERE data->'${yol}'->>'durum' = '${d}'
            AND NOT ${eski}
            AND ${MAGAZA_SILINMEMIS_SQL}))::int AS ${d}`));
  return `
  SELECT count(*)::int AS toplam,
         (count(*) FILTER (WHERE (data->>'${yas}') COLLATE "C" BETWEEN $2 AND $4))::int AS son24,
         ${kirmiziSutunlari.join(',\n         ')},
         (count(*) FILTER (WHERE data->'${yol}'->>'durum' IN (${GITMEYEN_DURUMLAR.map(d => `'${d}'`).join(', ')})
            AND ${eski}))::int AS eski_gitmeyen
    FROM docs WHERE coll = $1`;
}
const MAGAZA_TALEP_SAYIM_SQL = magazaTalepSayimSql('bildirim');
/** (2b) Revize bildiriminin sayımı: aynı üretici, aynı beş parametre; yaş `icerikZamani`. */
const MAGAZA_REVIZE_SAYIM_SQL = magazaTalepSayimSql('bildirimRevize');

/**
 * Hayalet kiracı sorgusu. Kiracı kimliği = `companyId`, o yoksa kullanıcının kendi
 * kimliği (server.ts `getUserCompanyId` / `serverTenantId` ile AYNI formül). Davetle
 * katılmış bir kullanıcının kimliği kiracı DEĞİLDİR; ortam değişkenine o yazılmışsa
 * talepler kimsenin görmediği bir kiracıya düşer.
 */
const MAGAZA_KIRACI_ESLESME_SQL =
  "SELECT count(*)::int AS n FROM docs WHERE coll = 'users' AND COALESCE(NULLIF(data->>'companyId', ''), id) = $1";

/**
 * Hata nesnesinden YALNIZ kod ya da tür adı — İLETİ DEĞİL.
 * pg hata nesnesinin `message` / `detail` / `where` alanı JSON verisinden parça
 * taşıyabilir (mağaza talebinde ad, telefon, adres). pg: SQLSTATE (`42P01`);
 * Node: `ECONNREFUSED` vb. Desene uymayan değer yazılmaz.
 */
function hataKodu(e: unknown): string {
  const guvenli = (v: unknown): string | null =>
    typeof v === 'string' && /^[A-Za-z0-9_]{1,40}$/.test(v) ? v : null;
  if (typeof e !== 'object' || e === null) return 'bilinmeyen hata';
  const h = e as { code?: unknown; name?: unknown };
  return guvenli(h.code) ?? guvenli(h.name) ?? 'bilinmeyen hata';
}

/** Gece görevinin durum kaydı. Yoksa, okunamıyorsa ya da biçimi tutmuyorsa `null`; hata iletisi hiçbir yere yazılmaz. */
function dokumDurumu(dosya: string): { zaman: string; sonuc: string } | null {
  try {
    const veri: unknown = JSON.parse(fs.readFileSync(dosya, 'utf8'));
    if (typeof veri !== 'object' || veri === null) return null;
    const { zaman, sonuc } = veri as { zaman?: unknown; sonuc?: unknown };
    return typeof zaman === 'string' && typeof sonuc === 'string' ? { zaman, sonuc } : null;
  } catch { return null; }
}

/**
 * `backup_db`: gece yedeğinin yerel tam dökümünün yaşı ve sonucu (hüküm: lib/tamDokum `tamDokumHukmu`). Yalnız OKUR.
 * Klasör KOŞU ANINDA okunur. `existsSync` KULLANILMAZ: izin hatasını da «yok» gösterirdi. Ayrıntıya yol, dosya adı,
 * ham hata iletisi yazılmaz.
 */
function yerelDokumKontrolu(): { ok: boolean; detail: string } {
  const tam = path.join(process.env.BACKUP_DIR || 'C:\\cetpa\\backups', 'tam');
  const okunamadi = { ok: false, detail: 'yedek klasörü okunamadı (hizmet hesabının izni)' };
  const yokMu = (e: unknown): boolean => (e as { code?: unknown } | null)?.code === 'ENOENT';
  let girdiler: fs.Dirent[] = [];
  try {
    girdiler = fs.readdirSync(tam, { withFileTypes: true });
  } catch (e) {
    if (!yokMu(e)) return okunamadi;
  }
  const dokumler: { bayt: number; zamanMs: number }[] = [];
  for (const g of girdiler) {
    if (!g.isFile() || !g.name.startsWith('cetpa_tam_') || !g.name.endsWith('.dump')) continue;
    try {
      const s = fs.statSync(path.join(tam, g.name));
      dokumler.push({ bayt: s.size, zamanMs: s.mtimeMs });
    } catch (e) {
      // Listeleme ile okuma arasında silinen dosya (saklama kuralı) atlanır.
      if (!yokMu(e)) return okunamadi;
    }
  }
  const hukum = tamDokumHukmu({ durum: dokumDurumu(path.join(tam, 'durum.json')), dokumler, simdiMs: Date.now() });
  return { ok: hukum.ok, detail: hukum.ayrinti };
}

/** Ortam değişkeni ADI biçiminde olmayan değer ayrıntıya girmez (`ANAHTAR=değer` gibi bir metin sızmasın). */
function ortamAnahtarAdi(ad: unknown): string {
  return typeof ad === 'string' && /^[A-Z][A-Z0-9_]{0,63}$/.test(ad) ? ad : '?';
}

/** Kapalı kümenin ayrıntıdaki karşılığı. Kümede OLMAYAN değer (ör. yanlışlıkla hata metni) «diğer» yazılır. */
const SMTP_HATA_SINIFI_ETIKETI: Record<MagazaBildirimHataSinifi, string> = {
  kimlik: 'kimlik doğrulama', tls: 'TLS / sertifika', baglanti: 'bağlantı', 'gonderen-reddi': 'gönderen reddi (MAIL FROM)', 'alici-reddi': 'alıcı reddi', diger: 'diğer',
};
/**
 * Yerel kipte (bu makinenin posta sunucusuna kimliksiz teslim) reddin EN OLASI nedeni ve operatörün yolu. Sır / değer yok.
 * Kaynak: MailEnable belgeleri ve KB me020032 (şartname kapısı 2026-10-09).
 */
const YEREL_RET_IPUCU: Partial<Record<MagazaBildirimHataSinifi, string>> = {
  'gonderen-reddi': ' — posta sunucusu kimliksiz yerel göndereni reddetti (MailEnable SMTP → Security → Address spoofing: «Authorized connections» + Privileged IPs listesinde 127.0.0.1); ya da kimlikli kipe geçin: SMTP_HOST=mail.cetpa.com.tr, SMTP_USER, SMTP_PASS (SMTP_FROM boş)',
  'alici-reddi': ' — alıcı reddedildi: cetpa.com.tr posta sunucusunda yerel alan mı (Plesk → Domains → Mail açık) ve iletisim@ posta KUTUSU var mı (yönlendirme değil)',
  baglanti: ' — bu makinede 25 numaralı kapıda SMTP dinlemiyor (posta hizmeti kapalı ya da yalnız dış adrese bağlı)',
};
function yerelRetIpucu(sinif: unknown): string {
  const bilinen = (MAGAZA_BILDIRIM_HATA_SINIFLARI as readonly string[]).includes(String(sinif)) ? (sinif as MagazaBildirimHataSinifi) : null;
  return (bilinen && YEREL_RET_IPUCU[bilinen]) ?? '';
}

function smtpSinifEtiketi(sinif: unknown): string {
  const bilinen = MAGAZA_BILDIRIM_HATA_SINIFLARI.find(s => s === sinif);
  return SMTP_HATA_SINIFI_ETIKETI[bilinen ?? 'diger'];
}

/** Sayım hücresi: eksi olmayan tam sayı; başka her şey BİLİNMİYOR (`null`) — sıfır DEĞİL. */
function sayimHucresi(satir: unknown, ad: string): number | null {
  if (typeof satir !== 'object' || satir === null) return null;
  const v = (satir as Record<string, unknown>)[ad];
  return typeof v === 'number' && Number.isInteger(v) && v >= 0 ? v : null;
}
const sayiYaz = (n: number | null): string => (n === null ? '—' : String(n));

/**
 * Sayım satırının (iki yolun da AYNI dört sütunu) hükmü ve metni — ilk bildirim ile revize bildirimi AYNI kuraldan geçer
 * (kopya kural yok). `eski_gitmeyen` kırmızı YAPMAZ (pencereden eski satır bilgidir) ama okunamazsa sayım okunamamıştır.
 * Kapalı kipte `yapilandirilmamis` beklenen durumdur (bilgi); `gonderilemedi` / `bekleyen` kapalıyken de kırmızıdır
 * (yazılıyorsa gerçek arıza). Okunamayan hücre sıfır SAYILMAZ («—»).
 */
function gitmeyenBildirimOzeti(satir: unknown, kapali: boolean): { okunamadi: boolean; gitmeyen: boolean; metin: string } {
  const gonderilemedi = sayimHucresi(satir, 'gonderilemedi');
  const yapilandirilmamis = sayimHucresi(satir, 'yapilandirilmamis');
  const bekleyen = sayimHucresi(satir, 'bekleyen');
  const eskiGitmeyen = sayimHucresi(satir, 'eski_gitmeyen');
  return {
    okunamadi: [gonderilemedi, yapilandirilmamis, bekleyen, eskiGitmeyen].some(n => n === null),
    gitmeyen: [gonderilemedi, kapali ? 0 : yapilandirilmamis, bekleyen].some(n => n !== null && n > 0),
    metin: `gönderilemedi ${sayiYaz(gonderilemedi)}, yapılandırılmamış ${sayiYaz(yapilandirilmamis)}${kapali ? ' (kapalı kip, bilgi)' : ''}`
      + `, ${MAGAZA_BILDIRIM_BEKLEME_SINIRI_MS / 60_000} dk+ bekleyen ${sayiYaz(bekleyen)}`
      + `, ${MAGAZA_BILDIRIM_KIRMIZI_PENCERESI_MS / GUN_MS} günden eski gitmeyen ${sayiYaz(eskiGitmeyen)} (bilgi)`,
  };
}

/** `soz` süre içinde bitmezse `SURE_DOLDU`. Geç gelen ret yakalanmamış kalmaz (`race` dinliyor). */
async function sureSinirli<T>(soz: Promise<T>, ms: number): Promise<T | typeof SURE_DOLDU> {
  let zamanlayici: ReturnType<typeof setTimeout> | undefined;
  const sinir = new Promise<typeof SURE_DOLDU>(coz => { zamanlayici = setTimeout(() => coz(SURE_DOLDU), ms); });
  try { return await Promise.race([soz, sinir]); } finally { clearTimeout(zamanlayici); }
}

/** `magazaSayaclari()` anahtarları (sözleşme: routes/magazaRoutes.ts) ve ayrıntıdaki karşılıkları. */
const MAGAZA_SAYAC_ETIKETLERI: ReadonlyArray<readonly [anahtar: string, etiket: string]> = [
  ['eklenen', 'eklenen'], ['cakisan', 'çakışan'],
  ['r400', '400'], ['r403', '403'], ['r404', '404'], ['r413', '413'], ['r415', '415'],
  ['r429', '429'], ['r500', '500'], ['r503', '503'],
];

/** Açık aşamaların (ve aşaması okunamayanın) ayrıntıdaki karşılığı — anahtar kümesi tipe kilitli, sıra yazım sırasıdır. */
const ACIK_ASAMA_ETIKETLERI: ReadonlyArray<readonly [anahtar: keyof MagazaAcikSayimi['asama'], etiket: string]> = [
  ['yeni', 'yeni'], ['teyit', 'teyit'], ['hazirlaniyor', 'hazırlanıyor'], ['sevk', 'sevk'], ['bilinmiyor', 'aşaması bilinmeyen'],
];

/**
 * «Açık talep» parçasının metni (saf). Yaş `olusturma`dan ölçülür (bkz. kanal/magazaAcikSayim.ts). Açık talep yoksa yaş
 * yazılmaz; açık var ama hiçbirinin tarihi okunamıyorsa bu AÇIKÇA söylenir (uydurma yaş yok).
 */
function acikTalepMetni(acik: MagazaAcikSayimi, simdiMs: number): string {
  if (acik.toplam === 0) return 'açık talep 0';
  const dagilim = ACIK_ASAMA_ETIKETLERI.map(([anahtar, etiket]) => `${etiket} ${acik.asama[anahtar]}`).join(', ');
  const enEskiMs = acik.enEski === null ? Number.NaN : Date.parse(acik.enEski);
  const yas = Number.isFinite(enEskiMs) ? `en eski açığın yaşı ${magazaYasMetni(simdiMs - enEskiMs)}` : 'en eski açığın yaşı okunamadı';
  return `açık talep ${acik.toplam} (${dagilim}) — ${yas}${acik.tarihsiz > 0 ? `, tarihi okunamayan ${acik.tarihsiz}` : ''}`;
}

/**
 * Panel ve takip sayaçlarının ayrıntıdaki karşılıkları (sözleşme: routes/magazaPanelZinciri.ts `magazaPanelSayaclari()`,
 * routes/magazaRoutes.ts `magazaTakipSayaclari()`). Tabloda OLMAYAN anahtar ham adıyla yazılır (yeni sayaç sessizce
 * düşmez); tablo ile gerçek anahtar kümesinin EŞİTLİĞİ sözleşme testinde kilitlidir (opsWatchdog.magazaTalep.test.ts) —
 * sayaç eklenir / yeniden adlandırılırsa o test önce kırılır.
 */
export const MAGAZA_PANEL_SAYAC_ETIKETLERI: Readonly<Record<string, string>> = {
  oturum: 'panel oturumu', oturum401: 'oturum reddi (401)', oturum503: 'oturum 503',
  yetkiKodu: 'yetki kodu', yetkiKoduRet: 'yetki kodu reddi',
  yetkiKoduIptalDenetimsiz: 'yetki kodu Firebase iptal denetimi YAPILAMADAN verildi',
  durumPanel: 'aşama (panel)', durumPanel409: 'aşama 409 (panel)', durumErp: 'aşama (ERP)', durumErp409: 'aşama 409 (ERP)',
  kalemTeslimPanel: 'kalem teslim (panel)', kalemTeslimPanel409: 'kalem teslim 409 (panel)',
  kalemTeslimErp: 'kalem teslim (ERP)', kalemTeslimErp409: 'kalem teslim 409 (ERP)',
  etiketBasildi: 'etiket basıldı', etiketBasildi404: 'etiket 404', etiketBasildi409: 'etiket 409',
  bildirimGonder: 'elle bildirim', bildirimGonder409: 'elle bildirim 409',
  // Dilim 2b (§ 10.7): revize bildirimi AYRI anahtarlarda (ilk bildirim sayaçlarına karışmaz) + içerik / silme / elle talep.
  // `revizeBildirimIstenemedi` kuyruğa ekleme hatası DEĞİLDİR (o durumda isteyici süreç içi gönderime düşer ve «istendi»
  // sayılır): isteyicinin sözleşmesine aykırı REDDETTİĞİ çağrıdır — sıfırdan büyükse bildirim hiç başlatılmamıştır.
  bildirimGonderRevize: 'elle revize bildirimi', bildirimGonderRevize409: 'elle revize bildirimi 409',
  revizeBildirimIstendi: 'revize bildirimi istendi', revizeBildirimIstenemedi: 'revize bildirimi isteği BAŞARISIZ (isteyici reddetti)',
  icerik: 'içerik yazımı', icerikDegisiklikYok: 'içerik (değişiklik yok)', icerik409: 'içerik 409', icerik400: 'içerik 400',
  icerik503: 'içerik 503 (ürün KDV oranı okunamadı)', icerik429: 'içerik uçları 429',
  silPanel: 'silme (panel)', silPanel409: 'silme 409 (panel)', silErp: 'silme (ERP)', silErp409: 'silme 409 (ERP)',
  geriAl: 'geri alma', geriAl409: 'geri alma 409',
  elleTalep: 'elle talep', elleTalepCakisti: 'elle talep numara çakışması (503)',
  cikisUidsiz: 'ERP çıkışında panel iptali atlandı (çıkış kimliği çözülemedi)',
  r401: 'panel 401', r403: 'panel 403', r404: 'panel 404', r429: 'panel 429', r500: 'panel 500', r503: 'panel 503',
};
/**
 * Müşteri / bayi ekranı sayaçları (2026-10-21; sözleşme: routes/magazaBayiZinciri.ts `magazaBayiSayaclari()` — panel kümesinden
 * AYRI). `yetkiKoduIptalDenetlenemedi` sıfırdan büyükse bayi köprüsü Firebase iptal denetimini YAPAMAMIŞ ve kod VERMEMİŞTİR (503).
 */
export const MAGAZA_BAYI_SAYAC_ETIKETLERI: Readonly<Record<string, string>> = {
  oturum: 'bayi oturumu', oturum401: 'bayi oturum reddi (401)', oturum503: 'bayi oturum 503',
  yetkiKodu: 'bayi yetki kodu', yetkiKoduRet: 'bayi yetki kodu reddi',
  yetkiKoduIptalDenetlenemedi: 'bayi yetki kodu Firebase iptal denetimi YAPILAMADI (kod verilmedi)',
  hesap: 'bayi firma okuma', hesapRet: 'bayi firma okuma reddi',
  ben: 'bayi hesap özeti', siparisler: 'bayi sipariş listesi', siparisAdayFazla: 'bayi listesi aday sınırı aşıldı',
  cikis: 'bayi çıkışı', cikisFirebaseIptalYazilamadi: 'bayi çıkışında Firebase yenileme iptali yazılamadı',
  r401: 'bayi 401', r403: 'bayi 403', r404: 'bayi 404', r429: 'bayi 429', r500: 'bayi 500', r503: 'bayi 503',
};
export const MAGAZA_TAKIP_SAYAC_ETIKETLERI: Readonly<Record<string, string>> = { bulundu: 'bulundu', bulunamadi: 'bulunamadı', silindi: 'silinmiş' };

/**
 * Süreç içi sayaç nesnesinin bilgi metni (saf): sıfırdan büyük ve OKUNAMAYAN (`—`) sayaçlar tek tek, sıfır olanlar
 * yalnız adetle yazılır — yirmiyi aşkın sayacın her sabah «0» diye sıralanması ayrıntıyı okunmaz kılardı. Sayaç adı
 * kod kimliği biçiminde değilse yazılmaz (`?`). Nesne değilse ya da hiç sayaç taşımıyorsa `null` (çağıran kırmızı yazar).
 */
function sayacOzeti(sayaclar: unknown, etiketler: Readonly<Record<string, string>>): string | null {
  if (typeof sayaclar !== 'object' || sayaclar === null || Array.isArray(sayaclar)) return null;
  const anahtarlar = Object.keys(sayaclar);
  if (anahtarlar.length === 0) return null;
  const yazilan: string[] = [];
  let sifir = 0;
  for (const anahtar of anahtarlar) {
    const deger = sayimHucresi(sayaclar, anahtar);
    if (deger === 0) { sifir += 1; continue; }
    const ad = Object.hasOwn(etiketler, anahtar) ? etiketler[anahtar] : (/^[A-Za-z][A-Za-z0-9_]{0,39}$/.test(anahtar) ? anahtar : '?');
    yazilan.push(`${ad}: ${sayiYaz(deger)}`);
  }
  if (yazilan.length === 0) return `hepsi 0 (${sifir} sayaç)`;
  return yazilan.join(', ') + (sifir > 0 ? `; diğer ${sifir} sayaç 0` : '');
}

async function magazaTalepKontrolu(): Promise<{ ok: boolean; detail: string }> {
  const parcalar: Array<{ ok: boolean; metin: string }> = [];
  const havuz = deps().getPgPool();

  // (c) Kullanılabilirlik. Uç pg havuzu yokken `adminDb`'ye DÜŞMEZ, 503 döner.
  if (!havuz) parcalar.push({ ok: false, metin: 'PG HAVUZU YOK — mağaza ucu 503 döner (talep yazılmaz); sayım yapılamadı' });
  try {
    const kimlik = await deps().serverTenantId();
    if (typeof kimlik !== 'string' || kimlik === '') {
      parcalar.push({ ok: false,
        metin: 'KİRACI ÇÖZÜLEMİYOR — mağaza ucu ve site paneli 503 döner, mağaza bunu görmez (sunucuda SERVER_TENANT_COMPANY_ID tanımlı mı?)' });
    } else if (havuz) {
      // Kimlik ayrıntıya YAZILMAZ; uçla aynı değer (kırpılmadan) sorgulanır.
      const { rows } = await havuz.query(MAGAZA_KIRACI_ESLESME_SQL, [kimlik]);
      const eslesen = sayimHucresi(rows[0], 'n');
      if (eslesen === null) parcalar.push({ ok: false, metin: 'kiracı eşleşmesi OKUNAMADI' });
      else if (eslesen === 0) {
        parcalar.push({ ok: false,
          // Hayalet yalnız ortam değişkeninden gelebilir: `users` taramasından çözülen kimlik tanım gereği eşleşir.
          metin: 'HAYALET KİRACI — çözülen kiracı kimliği `users` içinde hiçbir kiracıyla eşleşmiyor; talepler kimsenin görmediği kiracıya yazılır (SERVER_TENANT_COMPANY_ID, o yoksa MIKRO_CRON_COMPANY_ID değerini kontrol et)' });
      } else if (ortamdanKiraci() === '') {
        // Kimlik ortam değişkeninden DEĞİL `users` taramasından geldi (tek kiracı). Bugün çalışır; kayıt açık olduğu için davetsiz
        // ikinci bir hesap açıldığı an kiracı belirsizleşir ve uç 503 döner — o an değil, bugünden görünmeli (kurulum eksiği).
        parcalar.push({ ok: false,
          metin: 'KİRACI TARAMAYLA ÇÖZÜLÜYOR — SERVER_TENANT_COMPANY_ID tanımlı değil; ikinci bir hesap açıldığı an mağaza ucu 503 döner ve mağaza bunu görmez' });
      } else parcalar.push({ ok: true, metin: 'kiracı çözüldü' });
    }
  } catch (e) {
    parcalar.push({ ok: false, metin: `kiracı kontrol edilemedi (${hataKodu(e)})` });
  }

  // (a) Yapılandırma + günde bir bağlantı doğrulaması (bağlan + TLS + EHLO + AUTH).
  // Kip (b) sayımında da okunur: kapalı kipte her talep `yapilandirilmamis` yazılır, o sayım kırmızı yapmaz (bilgi).
  let kip: string | null = null;
  try {
    const yapi = smtpYapilandirmasi();
    kip = yapi.kip;
    if (yapi.kip === 'kapali') {
      // Bilerek kapalı (hazırlık / geliştirme): her sabah kırmızı gürültü olmasın; talep yine yazılır, bildirim gitmez.
      parcalar.push({ ok: true, metin: 'bildirim KAPALI (MAGAZA_BILDIRIM=kapali)' });
    } else if (!yapi.tamam) {
      const adlar = yapi.eksik.map(ortamAnahtarAdi).join(', ');
      parcalar.push({ ok: false, metin: `SMTP yapılandırılmamış — eksik: ${adlar || 'anahtar adı bildirilmedi'}${yapi.kip === 'yerel' ? ' (yerel kip: APP_URL https olmalı, SMTP_HOST yalnız bu makine olabilir, kapı 465 / 587 olamaz; hazırlık / geliştirmede MAGAZA_BILDIRIM=kapali)' : ' (yarım kimlik: ikisini de doldurun ya da ikisini de silin — yerel kip)'}` });
    } else {
      // Yerel kipte doğrulama posta göndermeyen TESLİM sondasıdır (EHLO + MAIL FROM + RCPT TO): «bağlandı ama kabul
      // etmiyor» (MailEnable Address spoofing 551 / alan yerel değil 503 / kutu yok 550) burada görünür.
      const yerel = yapi.kip === 'yerel';
      const sonuc = await sureSinirli(smtpDogrula(), SMTP_DOGRULAMA_SINIRI_MS);
      if (sonuc === SURE_DOLDU) {
        parcalar.push({ ok: false,
          metin: `SMTP doğrulaması BAŞARISIZ — hata sınıfı: ${SMTP_HATA_SINIFI_ETIKETI.baglanti} (${SMTP_DOGRULAMA_SINIRI_MS / 1000} sn içinde yanıt yok)` });
      } else if (sonuc.ok === true) {
        parcalar.push({ ok: true, metin: yerel ? 'SMTP hazır — yerel kip (bu makinenin posta sunucusu, kimliksiz): teslim sondası geçti (MAIL FROM + RCPT TO kabul edildi)' : 'SMTP hazır (bağlantı ve kimlik doğrulandı)' });
      } else if ('yapilandirilmamis' in sonuc) parcalar.push({ ok: false, metin: 'SMTP yapılandırılmamış' });
      else parcalar.push({ ok: false, metin: `SMTP doğrulaması BAŞARISIZ — hata sınıfı: ${smtpSinifEtiketi(sonuc.sinif)}${yerel ? yerelRetIpucu(sonuc.sinif) : ''}` });
    }
  } catch (e) {
    parcalar.push({ ok: false, metin: `SMTP kontrol edilemedi (${hataKodu(e)})` });
  }

  // (d) Site paneli ve müşteri / bayi ekranı yapılandırması — TEK işlev, iki çağrı (2026-10-21, H3). Anahtar dönüş adresinden
  // türer (kanal/magazaPanelBelirtec.ts `anahtarTuret`): adres geçersizse anahtar da yoktur — o durumda kök neden adrestir, sır
  // hakkında hüküm verilmez. Ayrıntıya DEĞER yazılmaz (anahtar sırdır, adres ortam ayarıdır); yalnız hangisinin eksik olduğu ve
  // ortam değişkeninin ADI. Okuyucu fırlatırsa ya da sözleşme dışı değer dönerse kırmızı.
  const yapilandirmaParcasi = (g: { ad: string; baslik: string; oku: () => unknown; donusMetni: string; ucMetni: string; yesilMetni: string }): void => {
    try {
      const yapi: unknown = g.oku();
      const alan = (ad: string): unknown => (typeof yapi === 'object' && yapi !== null ? (yapi as Record<string, unknown>)[ad] : undefined);
      const donusVar = alan('donusVar');
      const anahtarVar = alan('anahtarVar');
      if (typeof donusVar !== 'boolean' || typeof anahtarVar !== 'boolean') {
        parcalar.push({ ok: false, metin: `${g.ad} yapılandırması OKUNAMADI` });
      } else if (!donusVar) {
        parcalar.push({ ok: false, metin: `${g.baslik} — ${g.donusMetni}; ${g.ucMetni}` });
      } else if (!anahtarVar) {
        parcalar.push({ ok: false, metin: `${g.baslik} — oturum sırrı yok (SESSION_TOKEN_SECRET ya da FIREBASE_PRIVATE_KEY tanımlı değil); ${g.ucMetni}` });
      } else parcalar.push({ ok: true, metin: g.yesilMetni });
    } catch (e) {
      parcalar.push({ ok: false, metin: `${g.ad} yapılandırması kontrol edilemedi (${hataKodu(e)})` });
    }
  };
  yapilandirmaParcasi({
    ad: 'site paneli', baslik: 'SİTE PANELİ ÇALIŞMIYOR', oku: () => deps().magazaPanelYapilandirmasi(),
    donusMetni: 'dönüş adresi geçersiz: MAGAZA_PANEL_DONUS https olmalı, kullanıcı adı / sorgu / parça taşımamalı ve kökeni MAGAZA_IZINLI_KOKENLER listesinde bulunmalı',
    ucMetni: 'panel uçları 503 «panel-yapilandirilmamis» döner',
    yesilMetni: 'site paneli yapılandırılmış (anahtar ve dönüş adresi var)',
  });
  yapilandirmaParcasi({
    ad: 'site bayi ekranı', baslik: 'SİTE BAYİ EKRANI ÇALIŞMIYOR', oku: () => deps().magazaBayiYapilandirmasi(),
    donusMetni: 'dönüş adresi geçersiz: MAGAZA_BAYI_DONUS https olmalı, sorgu / parça taşımamalı, kökeni MAGAZA_IZINLI_KOKENLER listesinde olmalı',
    ucMetni: 'bayi uçları 503 «bayi-yapilandirilmamis» döner',
    yesilMetni: 'site bayi ekranı yapılandırılmış (anahtarlar ve dönüş adresi var)',
  });

  // (b) Sayım. Kırmızı penceresindeki (son 7 gün ya da yaşı okunamayan) üç gitmeyen sayısından biri > 0 ise kırmızı;
  // pencereden eski gitmeyenler yalnız bilgi. Okunamayan sayı (bilgi sütunu dâhil) da kırmızıdır. İKİ alan AYRI sorguyla
  // ve AYRI parçada sayılır (ilk bildirim · revize bildirimi); biri düşerse öbürü yine yazılır. Parametreler ORTAKTIR
  // (tek «şimdi»): iki sayım aynı anın eşikleriyle ölçülür.
  if (havuz) {
    const simdi = Date.now();
    const kapali = kip === 'kapali';
    const parametreler = [
      MAGAZA_TALEP_KOLEKSIYONU,
      new Date(simdi - GUN_MS).toISOString(),
      new Date(simdi - MAGAZA_BILDIRIM_BEKLEME_SINIRI_MS).toISOString(),
      new Date(simdi + SAAT_TOLERANSI_MS).toISOString(),
      new Date(simdi - MAGAZA_BILDIRIM_KIRMIZI_PENCERESI_MS).toISOString(),
    ];
    try {
      const { rows } = await havuz.query(MAGAZA_TALEP_SAYIM_SQL, parametreler);
      const satir: unknown = rows[0];
      const toplam = sayimHucresi(satir, 'toplam');
      const son24 = sayimHucresi(satir, 'son24');
      const ozet = gitmeyenBildirimOzeti(satir, kapali);
      const okunamadi = ozet.okunamadi || toplam === null || son24 === null;
      parcalar.push({ ok: !okunamadi && !ozet.gitmeyen,
        metin: `${sayiYaz(toplam)} talep, son 24 saatte ${sayiYaz(son24)} — bildirim: ${ozet.metin}`
          + (okunamadi ? ' (SAYIM OKUNAMADI)' : '') });
    } catch (e) {
      parcalar.push({ ok: false, metin: `sayım yapılamadı (${hataKodu(e)})` });
    }
    // Revize bildirimi (dilim 2b): aynı dört sütun, aynı hüküm; yaş `icerikZamani`. `toplam` / `son24` bu parçada yazılmaz
    // (ilk parçada talep sayısı zaten var; revize sayısı ayrı bir sayım değildir).
    try {
      const { rows } = await havuz.query(MAGAZA_REVIZE_SAYIM_SQL, parametreler);
      const ozet = gitmeyenBildirimOzeti(rows[0], kapali);
      parcalar.push({ ok: !ozet.okunamadi && !ozet.gitmeyen,
        metin: `revize bildirimi: ${ozet.metin}` + (ozet.okunamadi ? ' (REVİZE SAYIMI OKUNAMADI)' : '') });
    } catch (e) {
      parcalar.push({ ok: false, metin: `revize bildirimi sayımı yapılamadı (${hataKodu(e)})` });
    }
  }

  // (e) Açık talepler: sayı + aşama dağılımı + en eski açığın yaşı. BİLGİ (eşik yok); okunamayan sayım kırmızıdır.
  if (havuz) {
    try {
      const acik = await magazaAcikSayimi(havuz);
      if (acik === null) parcalar.push({ ok: false, metin: 'açık talep sayımı OKUNAMADI' });
      else parcalar.push({ ok: true, metin: acikTalepMetni(acik, Date.now()) });
    } catch (e) {
      parcalar.push({ ok: false, metin: `açık talep sayımı yapılamadı (${hataKodu(e)})` });
    }
    // Silinmiş talepler (dilim 2b): açık sayımdan DÜŞEN taleplerin izi — son 30 günde silinip hâlâ silinmiş duranlar.
    // BİLGİ (eşik yok); okunamayan sayım kırmızıdır. Silinme zamanı okunamayan satır pencereye girmez, ayrıca sayılır.
    try {
      const silinmis = await magazaSilinmisSayimi(havuz, Date.now());
      if (silinmis === null) parcalar.push({ ok: false, metin: 'silinmiş talep sayımı OKUNAMADI' });
      else {
        parcalar.push({ ok: true,
          metin: `silinmiş: ${silinmis.pencerede} (son ${MAGAZA_SILINMIS_PENCERESI_GUN} gün)${silinmis.tarihsiz > 0 ? `, silinme zamanı okunamayan ${silinmis.tarihsiz}` : ''}` });
      }
    } catch (e) {
      parcalar.push({ ok: false, metin: `silinmiş talep sayımı yapılamadı (${hataKodu(e)})` });
    }
  }

  // Uç sayaçları: süreç belleğinde, yeniden başlatmada sıfırlanır. 500 DIŞINDAKİLER yalnız bilgi
  // (eşik yok — alarm eşiği kullanıcı kararı); okuyucu fırlatırsa kırmızı.
  try {
    const sayaclar: unknown = magazaSayaclari();
    // 500'ün zararsız açıklaması yok: şemadan geçmiş talep yazılamadı (ya da zincir beklenmedik hata verdi) ve mağaza yanıtı
    // okumadı. Kırmızı YAPIŞKANDIR: sayaç süreç yeniden başlayana kadar sıfırlanmaz. Okunamayan (`null`) 500 sayacı burada
    // kırmızı yapmaz; aşağıdaki bilgi satırında «—» görünür.
    const r500 = sayimHucresi(sayaclar, 'r500');
    if (r500 !== null && r500 > 0) {
      parcalar.push({ ok: false,
        metin: `UÇ ${r500} KEZ 500 DÖNDÜ (süreç başından beri) — talep yazılamadı, mağaza bunu görmez; süreç günlüğünde «[magaza]» satırlarına bak` });
    }
    parcalar.push({ ok: true,
      metin: 'uç sayaçları (süreç başından beri) — '
        + MAGAZA_SAYAC_ETIKETLERI.map(([anahtar, etiket]) => `${etiket}: ${sayiYaz(sayimHucresi(sayaclar, anahtar))}`).join(', ') });
  } catch (e) {
    parcalar.push({ ok: false, metin: `uç sayaçları okunamadı (${hataKodu(e)})` });
  }

  // Panel + ERP uç sayaçları (panel oturumu, yetki kodu, aşama / kalem teslim / etiket yazımları, elle bildirim, panel
  // retleri, ERP çıkışında uid'siz iptal atlaması; dilim 2b: içerik, silme / geri alma, elle talep, revize bildirimi isteği
  // ve elle yeniden gönderimi) ve takip sorgusu sayaçları (dilim 2b: + silinmiş): AYRI okuyucular, AYRI parçalar. İkisi de
  // yalnız BİLGİDİR (eşik yok); okuyucu fırlatırsa ya da sayaç nesnesi dönmezse kırmızı.
  const sayacParcasi = (ad: string, oku: () => unknown, etiketler: Readonly<Record<string, string>>): void => {
    try {
      const ozet = sayacOzeti(oku(), etiketler);
      if (ozet === null) parcalar.push({ ok: false, metin: `${ad} okunamadı (sayaç nesnesi dönmedi)` });
      else parcalar.push({ ok: true, metin: `${ad} (süreç başından beri) — ${ozet}` });
    } catch (e) {
      parcalar.push({ ok: false, metin: `${ad} okunamadı (${hataKodu(e)})` });
    }
  };
  sayacParcasi('panel sayaçları', magazaPanelSayaclari, MAGAZA_PANEL_SAYAC_ETIKETLERI);
  sayacParcasi('takip sayaçları', magazaTakipSayaclari, MAGAZA_TAKIP_SAYAC_ETIKETLERI);
  sayacParcasi('bayi sayaçları', magazaBayiSayaclari, MAGAZA_BAYI_SAYAC_ETIKETLERI);

  // Bozuk parçalar başa: uyarı e-postasında satırın ilk okunan yeri neden olsun.
  const sirali = [...parcalar.filter(p => !p.ok), ...parcalar.filter(p => p.ok)];
  return { ok: parcalar.every(p => p.ok), detail: sirali.map(p => p.metin).join(' · ') };
}

export async function runOpsWatchdog(): Promise<{ date: string; ok: boolean; checks: OpsCheckResult[]; stockRatio: number | null }> {
  // Deneme kipi: hiçbir denetim koşmaz, `opsChecks` yazılmaz (G1 A3 madde 8).
  if (denemeMi()) return { date: isGunu(new Date()), ok: false, checks: [], stockRatio: null };
  const checks: OpsCheckResult[] = [];
  // Kontrol SAYISINI yoruma / metne ELLE YAZMA (her eklemede bayatlar), ölç:
  //   grep -oE "add\('[a-z_]+'" src/server/opsWatchdog.ts | sort -u | wc -l
  const add = (key: string, ok: boolean, detail: string) => { checks.push({ key, ok, detail }); };
  const hoursAgo = (t: number) => (Date.now() - t) / 3_600_000;

  // 1) Yerel tam döküm (`backup_db`): gece görevinin sunucudaki dökümü. Sunucu dışı kopya AYRI satırdır (aşağıda).
  try {
    const sonuc = deps().getPgPool() ? yerelDokumKontrolu() : { ok: true, detail: 'deps().getPgPool() yok, atlandı' };
    add('backup_db', sonuc.ok, sonuc.detail);
  } catch (e) {
    add('backup_db', false, `kontrol edilemedi: ${hataKodu(e)}`);
  }

  // 1) Offsite yedek tazeliği — KİRACI BAZINDA (2026-08-21).
  //
  // Eskiden tek bir Firebase Storage bucket'ı listeleniyordu, çünkü yedek de
  // tekti (tüm kiracılar birlikte). Artık her kiracı KENDİ rclone remote'una
  // yedekleniyor, dolayısıyla tek bir yer listelemek anlamsız — kontrol
  // backupConfigs'teki her kiracının SON KOŞU damgasına bakıyor.
  //
  // FİRMA KÜMESİ (27.12.2026): rolü olan `users` belgelerinin firmaları + ortamdaki sunucu kiracısı. Belgelerdeki
  // `companyId` damgaları firma SAYILMAZ (yalnız «eski damga» adedi). Ayrıntıda kimlik YOK, yalnız adet.
  //
  // KURULUM YAPMAMIŞ KİRACI DA ARIZADIR: "yedeklendiğini sanan ama
  // yedeklenmeyen müşteri" bu projedeki en pahalı hata sınıfının (sessiz
  // başarısızlık) tam örneği. O yüzden ayrıca sayılıp FAIL üretiyor.
  try {
    const havuz = deps().getPgPool();
    if (!havuz) add('backup_tenants', true, 'deps().getPgPool() yok, atlandı');
    else {
      // `users` AdminDb'den okunur (crons.ts deseni), SQL ile değil.
      let kullanicilar: { id: string; veri: Record<string, unknown> }[] | null = null;
      try {
        const db = deps().getAdminDb();
        if (db) {
          const snap = await db.collection('users').get();
          kullanicilar = snap.docs.map((d: { data: () => Record<string, unknown>; id: string }) => ({ id: d.id, veri: d.data() }));
        }
      } catch { kullanicilar = null; }   // ham ileti yazılmaz
      if (!kullanicilar) add('backup_tenants', false, 'kullanıcı kaydı okunamadı');
      else {
        const firmalar = new Set([...rolluKiracilar(kullanicilar), ortamdanKiraci()].filter(Boolean));
        if (firmalar.size === 0) add('backup_tenants', false, 'firma kümesi boş');
        else {
          const { rows: damgalar } = await havuz.query(
            "SELECT DISTINCT data->>'companyId' AS cid FROM docs WHERE data ? 'companyId' AND data->>'companyId' <> ''",
          );
          const { rows: ayarlar } = await havuz.query(
            "SELECT data FROM docs WHERE coll = 'backupConfigs'",
          );
          const ayarMap = new Map(
            ayarlar.map((r: { data: Record<string, unknown> }) => [String(r.data.companyId ?? ''), r.data]),
          );
          const eskiDamga = (damgalar as Array<{ cid: string }>).filter(d => !firmalar.has(d.cid)).length;

          let taze = 0, kurulumYok = 0, bayat = 0, hatali = 0, kapali = 0;
          for (const cid of firmalar) {
            const a = ayarMap.get(cid);
            if (a?.enabled === false) { kapali++; continue; }  // bilerek kapatılmış
            const remote = a?.rcloneRemote as string | undefined;
            if (!remote || !String(remote).includes(':')) { kurulumYok++; continue; }
            if (a?.lastStatus === 'error') { hatali++; continue; }
            const son = opsToMs(a?.lastRunAt);
            if (!son || hoursAgo(son) >= 26) bayat++; else taze++;
          }

          add('backup_tenants', kurulumYok + bayat + hatali === 0,
            `${firmalar.size} firma: ${taze} taze, ${kurulumYok} kurulum yok, ${bayat} bayat, ${hatali} hatalı, ${kapali} kapalı; `
            + `+${eskiDamga} eski damga; sunucu dışı kopya, yerel döküm için "Yerel tam döküm" satırı`);
        }
      }
    }
  } catch (e) {
    add('backup_tenants', false, `kontrol edilemedi: ${hataKodu(e)}`);
  }

  // 1b) KVKK saklama sureleri gercekten uygulaniyor mu?
  //
  // Cron'un kosmasi yetmez — silme sessizce basarisiz olursa (yetki, kilit,
  // sema degisikligi) musterilere VAAT EDILEN sure asilir ve kimse fark etmez.
  // Burada dogrudan VERIYE bakiyoruz: suresi gecmis kayit KALDI MI?
  try {
    const havuz = deps().getPgPool();
    if (!havuz) add('kvkk_saklama', true, 'deps().getPgPool() yok, atlandı');
    else {
      const asanlar: string[] = [];
      for (const { coll, gun } of SAKLAMA_KURALLARI) {
        const { rows } = await havuz.query(
          `SELECT count(*)::int AS n FROM docs WHERE coll = $1 AND updated_at < now() - ($2 || ' days')::interval`,
          [coll, String(gun)],
        );
        const n = rows[0]?.n ?? 0;
        if (n > 0) asanlar.push(`${coll}: ${n} kayıt >${gun} gün`);
      }
      add('kvkk_saklama', asanlar.length === 0,
        asanlar.length
          ? `SÜRESİ AŞAN KAYIT VAR — ${asanlar.join(' · ')} (KVKK metninde bu süreler müşteriye vaat ediliyor)`
          : SAKLAMA_KURALLARI.map(k => `${k.coll} ≤${k.gun}g`).join(' · '));
    }
  } catch (e) { add('kvkk_saklama', false, e instanceof Error ? e.message : String(e)); }

  // 2) Mikro ayna tazeliği — saatlik sync mikro_stoklar.guncelleme'yi ilerletiyor mu?
  //    (Yaşanan arıza sınıfı: cron haftalarca "başarıyla" koşup veri yazmamıştı.)
  try {
    const creds = await deps().getMikroCreds();
    const havuz = deps().getPgPool();
    if (!creds) add('mikro_sync', true, 'Mikro yapılandırılmamış, atlandı');
    else if (!havuz) add('mikro_sync', false, 'deps().getPgPool() yok');
    else {
      const { rows } = await havuz.query('SELECT max(guncelleme) AS g, count(*)::int AS n FROM mikro_stoklar');
      const g = rows[0]?.g ? new Date(rows[0].g).getTime() : 0;
      if (!g) add('mikro_sync', false, 'mikro_stoklar boş — sync hiç yazmamış');
      else add('mikro_sync', hoursAgo(g) < 26, `${rows[0].n} kayıt, son güncelleme ${hoursAgo(g).toFixed(1)} saat önce`);
    }
  } catch (e) { add('mikro_sync', false, e instanceof Error ? e.message : String(e)); }

  // 3) Stok oranı çöküşü — stoklu ürün oranı bir gecede >30 puan düşerse alarm
  //    (2.347 ürünün "kritik stok" göründüğü stockLevel arızasının imzası).
  let stockRatio: number | null = null;
  try {
    const db = deps().getAdminDb();
    if (!db) add('stock_ratio', false, 'deps().getAdminDb() yok');
    else {
      const snap = await db.collection('inventory').get();
      const total = snap.docs.length;
      if (total === 0) add('stock_ratio', true, 'envanter boş, atlandı');
      else {
        const withStock = snap.docs.filter(d => Number((d.data() as Record<string, unknown>).stockLevel) > 0).length;
        stockRatio = withStock / total;
        const ydStr = isGunu(new Date(Date.now() - 86_400_000));   // dünün İstanbul günü (zamanla.ts)
        const prev = await db.collection('opsChecks').doc(ydStr).get();
        const prevRatio = prev.exists ? Number((prev.data() as Record<string, unknown>).stockRatio) : NaN;
        const drop = Number.isFinite(prevRatio) ? prevRatio - stockRatio : 0;
        add('stock_ratio', drop <= 0.3,
          `stoklu ürün %${(stockRatio * 100).toFixed(0)} (${withStock}/${total})` +
          (Number.isFinite(prevRatio) ? `, dün %${(prevRatio * 100).toFixed(0)}` : ', dünkü veri yok'));
      }
    }
  } catch (e) { add('stock_ratio', false, e instanceof Error ? e.message : String(e)); }

  // 4) Mikro retry kuyruğu — işlemci yalnız bir kullanıcı login'ken çalışır;
  //    24 saatten eski queued iş = kuyruk tıkalı, ölü iş birikimi = temizlik gerek.
  //    K10 (2026-10-11): iş SAHİBİNİNDİR — yalnız kuyruğa KOYAN kullanıcının oturumu yeniden dener. Bekleyen işin iki sınıfı
  //    AYRI sayılır, çünkü ikisi de kendiliğinden çözülmez:
  //      • damgasız eski iş (sahip damgası yok — kuraldan önce yazılmış): yalnız Yönetici oturumu çalıştırır;
  //      • sahibi gönderemeyen iş (sahibinin BUGÜNKÜ rolü yöntemin kapısından geçmiyor, hesabı / rolü yok ya da iş kimliği
  //        sahibini taşımıyor): hiçbir oturum çalıştırmaz — Yönetici Ayarlar → Mikro'daki kuyruk kartından kapatır.
  //    Sınıf kuralı istemci yürütücüsüyle AYNI işlevde (lib/kuyrukSahipligi.bekleyenIsSinifi). Geçti / kaldı koşulu DEĞİŞMEDİ.
  try {
    const db = deps().getAdminDb();
    if (!db) add('retry_queue', false, 'deps().getAdminDb() yok');
    else {
      const snap = await db.collection(KUYRUK_KOLEKSIYONU).get();
      let queued = 0, dead = 0, stuck = 0, yarimKalan = 0, sahipsiz = 0, sahibiGonderemez = 0;
      const bekleyenler: KuyrukIsi[] = [];
      for (const d of snap.docs) {
        const j = d.data() as Record<string, unknown>;
        if (j.status === 'dead') dead++;
        else if (j.status === 'queued' || j.status === 'in-progress') {
          queued++;
          const created = opsToMs(j.createdAt);
          const takili = !!created && hoursAgo(created) > 24;
          if (takili) stuck++;
          // Sınıf sayımı ve «Yönetici çıkışı» ipucu YALNIZ `queued` işten: yürütücü, kuyruk kartı ve «Takılanları Kapat» yalnız
          // `queued` işe dokunur. Gönderimde yarım kalan (`in-progress`, 24s+) iş ayrı adla sayılır — panelde çıkışı yok.
          if (j.status === 'queued') bekleyenler.push({ ...j, id: d.id });   // kimlik BELGEDEN (gövdedeki `id` alanı istemci yazımıdır)
          else if (takili) yarimKalan++;
        }
      }
      // Sahip sınıfı AYRI bir denemede: kullanıcı kaydı okunamazsa sayım (ve geçti / kaldı kararı) yine raporlanır — sınıf
      // «okunamadı» yazılır, uydurma sayı basılmaz.
      let sinifMetni: string;
      try {
        // Sahiplerin bugünkü rolü: kullanıcı başına TEK okuma (kuyruk kısa; iş sayısı kadar değil, sahip sayısı kadar sorgu).
        const roller = new Map<string, AppRole | null>();
        for (const uid of new Set(bekleyenler.map(isSahibi).filter((u): u is string => u !== null))) {
          const kullanici = await db.collection('users').doc(uid).get();
          const rol = kullanici.exists ? kullanici.data()?.role : null;
          roller.set(uid, APP_ROLES.find(r => r === rol) ?? null);
        }
        for (const j of bekleyenler) {
          const sahip = isSahibi(j);
          const sinif = bekleyenIsSinifi(j, sahip === null ? null : roller.get(sahip));
          if (sinif === 'sahipsiz') sahipsiz++;
          else if (sinif === 'sahibiGonderemez') sahibiGonderemez++;
        }
        sinifMetni = `damgasız eski ${sahipsiz}, sahibi gönderemeyen ${sahibiGonderemez}`;
      } catch (e) {
        sinifMetni = `sahip sınıfı okunamadı: ${e instanceof Error ? e.message : String(e)}`;
      }
      add('retry_queue', stuck === 0 && dead <= 10,
        `bekleyen ${queued} (24s+ takılı ${stuck}; ${sinifMetni}${yarimKalan > 0 ? `, gönderimde yarım kalan ${yarimKalan}` : ''}), ölü ${dead}` +
        (sahipsiz + sahibiGonderemez > 0 ? ' — damgasız eski işi Yönetici oturumu gönderir; sahibi gönderemeyen işi Yönetici Ayarlar → Mikro kuyruk kartından kapatır' : '') +
        (yarimKalan > 0 ? ' — gönderimde yarım kalan işi kuyruk kartı saymaz, kapatmaz (panelde çıkışı yok)' : ''));
    }
  } catch (e) { add('retry_queue', false, e instanceof Error ? e.message : String(e)); }

  // 5) Kur tazeliği — 30 dakikalık kur cron'u bellek önbelleğini ilerletiyor mu?
  // Tek anlik goruntu: getter sonradan atanan bir `let` okur, dort ayri
  // cagri kontrol ile mesaji farkli kur setlerinden uretebilirdi.
  const kurlar = deps().getCachedExchangeRates();
  if (!kurlar) add('exchange_rates', false, 'bellekte kur yok');
  else {
    const age = hoursAgo(opsToMs(kurlar.updatedAt));
    add('exchange_rates', age < 2, `USD ${kurlar.rates.USD ?? '?'} (${kurlar.source}, ${age.toFixed(1)} saat önce)`);
  }

  // 6) Bant genişliği self-testi — 2026-07-20 arızası: sunucunun TÜM ağ hattı
  //    ~40 KB/sn'ye düştü (sağlayıcı tarafı), uygulama bundle indiremediği için
  //    boot edemedi; küçük /api/health yanıtları ise "sağlıklı" göründü. Bu test
  //    gerçek veri akıtarak ölçer: Cloudflare'den 5 MB indir (8 sn bütçe) +
  //    1 MB yükle. Kendi signal'ımızı verdiğimiz için 30 sn'lik global fetch
  //    timeout'una takılmayız.
  try {
    const dlKBs = await (async () => {
      const ctrl = new AbortController();
      const t0 = Date.now();
      let bytes = 0;
      const timer = setTimeout(() => ctrl.abort(), 8000);
      try {
        const res = await fetch('https://speed.cloudflare.com/__down?bytes=5000000', { signal: ctrl.signal });
        const reader = res.body?.getReader();
        if (reader) for (;;) { const { done, value } = await reader.read(); if (done) break; bytes += value?.length ?? 0; }
      } catch { /* abort = 8 sn'lik ölçüm penceresi doldu; sayılan bayt yeterli */ }
      clearTimeout(timer);
      return bytes / Math.max(0.3, (Date.now() - t0) / 1000) / 1024;
    })();
    const upKBs = await (async () => {
      const t0 = Date.now();
      try {
        const res = await fetch('https://speed.cloudflare.com/__up', { method: 'POST', body: new Uint8Array(1_000_000), signal: AbortSignal.timeout(15000) });
        if (!res.ok) return -1; // uç arızası (4xx/5xx) — ağ sinyali değil, ölçümü atla
        void res.arrayBuffer().catch(() => {});
        return 1_000_000 / Math.max(0.2, (Date.now() - t0) / 1000) / 1024;
      } catch { return 0; } // timeout/bağlantı hatası = gerçek yavaşlık sinyali
    })();
    const fmt = (k: number) => k >= 1024 ? `${(k / 1024).toFixed(1)} MB/sn` : `${k.toFixed(0)} KB/sn`;
    add('bandwidth', dlKBs >= 512 && (upKBs === -1 || upKBs >= 256),
      `indirme ${fmt(dlKBs)}, ` + (upKBs === -1 ? 'yükleme ölçülemedi (uç hatası)' : `yükleme ${fmt(upKBs)}`) +
      ' — eşik ↓512/↑256 KB/sn; düşükse sağlayıcı (ODEA) hat sorunu olabilir');
  } catch (e) { add('bandwidth', false, e instanceof Error ? e.message : String(e)); }

  // 7) Gemini AI sağlığı — 2026-07-20 arızası: Google eski modellerin free-tier
  //    kotasını sıfırladı, her AI çağrısı 429 dönüyordu ama kimse fark etmedi
  //    ("Üzgünüm, şu an yanıt veremiyorum"). Günde 1 mini çağrıyla anahtar +
  //    model + kota üçünü birden doğrula. (Probe startServer'da kurulur.)
  try {
    const probe = deps().getAiHealthProbe();
    // PROBE YOKSA BU BİR ARIZADIR — 'atlandı' diye YEŞİL geçmez.
    // Eskiden `add('ai_gemini', true, ...)` idi: probe hiç kurulmamış olsa da
    // kontrol BAŞARILI görünüyordu, yani "izleme var sanılan yerde izleme
    // yok" sınıfı. Probe `aiRoutes(app, C)` çağrısında kurulur (server.ts) ve
    // bekçi startServer'dan saatler sonra koşar; o noktada null olması,
    // kayıt zincirinin kırıldığı anlamına gelir.
    if (!probe) add('ai_gemini', false, 'AI sağlık sondası KURULMAMIŞ — aiRoutes kaydı yapılmamış olabilir (setAiHealthProbe hiç çağrılmadı)');
    else { const r = await probe(); add('ai_gemini', r.ok, r.detail); }
  } catch (e) { add('ai_gemini', false, e instanceof Error ? e.message : String(e)); }

  // 8) SSL sertifika — kamuya SUNULAN sertifikanın kalan ömrü + host eşleşmesi + zincir doğrulaması.
  //    (Geçmiş arıza: Plesk default *.plesk.page sertifikası sunarken yeşil CI
  //    bunu haftalarca maskeledi.) rejectUnauthorized:false bilinçli — bozuk/
  //    uymayan sertifikayı hata yerine BULGU olarak raporlamak istiyoruz.
  try {
    const host = 'app.cetpa.com.tr';
    const { cert, zincirHatasi } = await new Promise<{ cert: { valid_to?: string; subject?: { CN?: string }; subjectaltname?: string }; zincirHatasi: string | null }>((resolve, reject) => {
      const sock = tls.connect({ host, port: 443, servername: host, rejectUnauthorized: false, timeout: 8000 }, () => {
        const c = sock.getPeerCertificate();
        // `authorizationError` çalışma anında DİZE kodudur; tür tanımı `Error` der: ikisi de karşılanır.
        const hata: unknown = sock.authorized ? null : sock.authorizationError;
        const zincirHatasi = sock.authorized ? null : hata instanceof Error ? hata.message : String(hata);
        sock.end();
        resolve({ cert: c as never, zincirHatasi });
      });
      sock.on('error', reject);
      sock.on('timeout', () => { sock.destroy(); reject(new Error('TLS bağlantı zaman aşımı')); });
    });
    const days = cert.valid_to ? (new Date(cert.valid_to).getTime() - Date.now()) / 86_400_000 : 0;
    const cn = cert.subject?.CN ?? '';
    const san = cert.subjectaltname ?? '';
    const hostMatch = san.includes(host) || cn === host || san.includes('*.cetpa.com.tr') || cn === '*.cetpa.com.tr';
    add('ssl_cert', days > 14 && hostMatch && zincirHatasi === null,
      `${cn || 'CN?'} — ${days.toFixed(0)} gün kaldı` +
      (hostMatch ? '' : ` — SERTİFİKA ${host} İLE UYUŞMUYOR (Plesk default cert olabilir)`) +
      (zincirHatasi === null ? '' : ` — zincir doğrulanamadı: ${zincirHatasi}`));
  } catch (e) { add('ssl_cert', false, 'TLS bağlantısı kurulamadı: ' + (e instanceof Error ? e.message : String(e))); }

  // 9) Disk doluluğu — yedekler (C:\cetpa\backups) + WAL + loglar birikirse
  //    PG yazamaz hale gelir; %8 veya 10 GB altı = müdahale zamanı.
  try {
    const st = await fs.promises.statfs(process.cwd());
    const totalGB = (Number(st.blocks) * Number(st.bsize)) / 1024 ** 3;
    const freeGB = (Number(st.bavail) * Number(st.bsize)) / 1024 ** 3;
    const freePct = totalGB > 0 ? (freeGB / totalGB) * 100 : 0;
    add('disk_space', freeGB > 10 && freePct > 8,
      `boş ${freeGB.toFixed(1)} GB / ${totalGB.toFixed(0)} GB (%${freePct.toFixed(0)}) — eşik: >10 GB ve >%8`);
  } catch (e) { add('disk_space', false, 'statfs başarısız: ' + (e instanceof Error ? e.message : String(e))); }

  // ── Mikro ayna tablolari olustu mu ────────────────────────────────────────
  //
  // NEDEN (2026-08-24): `initMikroTables()` MODUL YUKLENIRKEN kosuyor ve
  // hatasi `initDocsTable().catch(...)` tarafindan SESSIZ bir console.warn'a
  // ceviriliyor. D4 refactor'unde tam bu yol bir kez kirildi: init sirasi
  // yanlis oldugu icin tablolar olusmayacakti ve kimse fark etmeyecekti -
  // lokal boot testi de goremez, cunku lokalde DATABASE_URL yok ve o kod yolu
  // hic kosmuyor. Sessiz bir "tablo yok" durumu, Mikro verisinin yerel
  // aynasinin (off-server yedek + raporlama) tamamen bos kalmasi demek.
  try {
    const havuz = deps().getPgPool();
    if (!havuz) {
      add('mikro_ayna_tablolari', true, 'PG yok (Firestore yedek modu) - kontrol atlandi');
    } else {
      const { rows } = await havuz.query(
        `SELECT count(*)::int AS n FROM information_schema.tables
          WHERE table_schema = 'public' AND table_name LIKE 'mikro\\_%'`,
      );
      const n = Number(rows[0]?.n ?? 0);
      // Bos ayna sayisi BILGI (O4-C2, 08.12.2026): kontrolun SONUCU degismez (yalniz tablo varligi; init arizasini yakalar). Canlida 15
      // aynanin 12'si bostu ve kimse gormuyordu. Sayilamazsa kontrol dusmez.
      let bosBilgisi = '';
      if (n > 0) {
        try {
          const adlar = (await havuz.query(
            `SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_name LIKE 'mikro\\_%'`,
          )).rows.map(r => String(r.table_name)).filter(a => /^mikro_[a-z0-9_]+$/.test(a));
          let bos = 0;
          for (const ad of adlar) {
            const dolu = (await havuz.query(`SELECT EXISTS (SELECT 1 FROM "${ad}") AS dolu`)).rows[0]?.dolu;
            if (dolu !== true) bos++;
          }
          bosBilgisi = ` — bilgi: ${bos}/${adlar.length} ayna boş`;
        } catch { bosBilgisi = ' — bilgi: boş ayna sayılamadı'; }
      }
      add('mikro_ayna_tablolari', n > 0,
        n > 0 ? `${n} mikro_* tablosu mevcut${bosBilgisi}`
              : 'HIC mikro_* tablosu YOK - initMikroTables() bootta sessizce basarisiz olmus olabilir '
                + '(service-err.log icinde "PostgreSQL init failed" ara)');
    }
  } catch (e) {
    add('mikro_ayna_tablolari', false, 'kontrol edilemedi: ' + (e instanceof Error ? e.message : String(e)));
  }

  // ── Veritabani super kullanici VARSAYILAN parolasi ────────────────────────
  //
  // NEDEN (2026-08-24): PostgreSQL bu kutuya Chocolatey ile `/Password:postgres`
  // ile kuruldu ve GECICI varsayilan parola hic degistirilmedi. Projenin kendi
  // RUNBOOK'u bunu iki ayri yerde yazmisti ("gecici postgres/postgres parolasini
  // guclu bir parolayla degistir" ve "gecici parola OLMADIGINI dogrula") — iki
  // ay boyunca kimse fark etmedi. Yazili bir talimat, KONTROL EDILMIYORSA
  // yapilmis sayilmaz; bu yuzden bekciye tasindi.
  //
  // Bu kontrol parola SAKLAMAZ. Yalnizca BILINEN-KOTU varsayilanla baglanmayi
  // dener: baglanti BASARILI olursa varsayilan hala yururlukte demektir ve
  // kontrol FAIL verir. Basarisiz olursa (beklenen durum) her sey yolundadir.
  // 5432 su an disariya kapali, yani uzaktan somurulemez; ama kutuda herhangi
  // bir yer edinen biri dogrudan veritabani super kullanicisi olur.
  try {
    const dbHost = process.env.PGHOST || 'localhost';
    const dbPort = Number(process.env.PGPORT || 5432);
    const deneme = new pg.Client({
      host: dbHost, port: dbPort, user: 'postgres', password: 'postgres',
      database: 'postgres', connectionTimeoutMillis: 4000,
    });
    let varsayilanGecerli = false;
    try {
      await deneme.connect();
      varsayilanGecerli = true;              // BAGLANDI => varsayilan parola hala aktif
      await deneme.end();
    } catch {
      varsayilanGecerli = false;             // reddedildi => beklenen, iyi
      try { await deneme.end(); } catch { /* zaten kapali */ }
    }
    add('db_default_password', !varsayilanGecerli,
      varsayilanGecerli
        ? "postgres super kullanicisi VARSAYILAN 'postgres' parolasiyla giris kabul ediyor — "
          + "ALTER USER postgres WITH PASSWORD '<guclu>' ile degistir (uygulama etkilenmez, o 'cetpa' ile baglaniyor)"
        : 'varsayilan super kullanici parolasi kullanimda degil');
  } catch (e) {
    add('db_default_password', false, 'kontrol edilemedi: ' + (e instanceof Error ? e.message : String(e)));
  }

  // 10) Client hata birikimi — son 24 saatte anormal frontend hatası =
  //     kullanıcıların yaşadığı ama bildirmediği kırıklık sinyali.
  try {
    const havuz = deps().getPgPool();
    if (!havuz) add('client_errors', true, 'deps().getPgPool() yok, atlandı');
    else {
      // YY-1.1 (12.12.2026): eşik YALNIZ çekirdek türleri sayar (`error`, `unhandledrejection`, `react-sinir`; eski şemalı kayıt çekirdek sayılır);
      // `sessiz` / `parca` / `diger` gürültüdür ve yalnız BİLGİ olarak eklenir. Geçti / kaldı eşiği (≤ 50) DEĞİŞMEDİ. Ayrıntıya son 24 saatin
      // en çok hata veren üç sekmesi × sürümü girer (bütün kiracılar toplamı: bekçi operatör görünümüdür).
      const sayilar = await havuz.query(
        `SELECT (count(*) FILTER (WHERE ${BEKCI_CEKIRDEK_SQL}))::int AS cekirdek, (count(*) FILTER (WHERE NOT ${BEKCI_CEKIRDEK_SQL}))::int AS gurultu,
                (count(*) FILTER (WHERE ${CEKIRDEK_HATA_SQL} AND ${DIS_ROL_KAYDI_SQL}))::int AS dis_rol
           FROM docs WHERE coll = 'clientErrors' AND updated_at > now() - interval '24 hours'`);
      const en = await havuz.query(
        `SELECT COALESCE(NULLIF(data->>'sekme', ''), 'bilinmiyor') AS sekme, COALESCE(NULLIF(data->>'surum', ''), 'bilinmiyor') AS surum, count(*)::int AS n
           FROM docs WHERE coll = 'clientErrors' AND updated_at > now() - interval '24 hours' AND ${BEKCI_CEKIRDEK_SQL}
          GROUP BY 1, 2 ORDER BY n DESC, sekme, surum LIMIT 3`);
      const satir = sayilar.rows[0];
      if (!satir) throw new Error('client_errors sayımı satır döndürmedi');   // toplulaştırma sorgusu her zaman TEK satır döner; yoksa sessizce 0 sayılmaz
      const r = istemciHatasiBekciSonucu(Number(satir.cekirdek), Number(satir.gurultu),
        en.rows.map(x => ({ sekme: String(x.sekme), surum: String(x.surum), n: Number(x.n) })), Number(satir.dis_rol));
      add('client_errors', r.ok, r.detail);
    }
  } catch (e) { add('client_errors', false, e instanceof Error ? e.message : String(e)); }

  // 10b) Bakım kilidi (2026-11-05, stok kodu göçü DH8): kilitte TTL yok; 2 saatten eski kilit yarım kalmış bakımdır ve saatlik
  //      Mikro senkronunu / importları sessizce durdurur. Kural: bakimKilidi.ts `bakimKilidiDenetimi`.
  try {
    const havuz = deps().getPgPool();
    if (!havuz) add('bakim_kilidi', true, 'deps().getPgPool() yok, atlandı');
    else { const r = bakimKilidiDenetimi(await bakimKilidiVar(havuz), Date.now()); add('bakim_kilidi', r.ok, r.detail); }
  } catch (e) { add('bakim_kilidi', false, e instanceof Error ? e.message : String(e)); }

  // 11) Veritabanı büyüme anomalisi — docs satır sayısı bir günde 2×+ VE
  //     10k+ artarsa kaçak yazan döngü/sync var demektir (dünkü değer
  //     opsChecks'ten; stock_ratio ile aynı desen).
  let docsCount: number | null = null;
  try {
    const havuz = deps().getPgPool();
    if (!havuz) add('pg_growth', true, 'deps().getPgPool() yok, atlandı');
    else {
      const { rows } = await havuz.query("SELECT count(*)::int AS n, pg_total_relation_size('docs') AS b FROM docs");
      docsCount = rows[0]?.n ?? 0;
      const mb = Number(rows[0]?.b ?? 0) / 1024 ** 2;
      const yd2Str = isGunu(new Date(Date.now() - 86_400_000));   // dünün İstanbul günü (zamanla.ts)
      const db = deps().getAdminDb();
      const prev = db ? await db.collection('opsChecks').doc(yd2Str).get() : null;
      const prevCount = prev?.exists ? Number((prev.data() as Record<string, unknown>).docsCount) : NaN;
      const anomaly = Number.isFinite(prevCount) && prevCount > 0 && (docsCount ?? 0) > prevCount * 2 && (docsCount ?? 0) - prevCount > 10_000;
      add('pg_growth', !anomaly,
        `${docsCount} satır, ${mb.toFixed(0)} MB` +
        (Number.isFinite(prevCount) ? `, dün ${prevCount} satır` : ', dünkü veri yok (yarından itibaren kıyaslanır)'));
    }
  } catch (e) { add('pg_growth', false, e instanceof Error ? e.message : String(e)); }

  // Zamanlanmış işler (YY-1.2 K5): her işin son koşu kaydı beklenen sürede mi, takılı mı, üst üste hata mı. Kurallar, sınırlar ve
  // «henüz koşmadı» çıpası `isKosulari.ts` / `isKatalogu.ts`te; burada yalnız okuma bağlanır. Her yolda TAM BİR sonuç: havuz yok →
  // atlandı, okuma düşerse → kırmızı (yalnız hata KODU). Bekçinin kendi süren koşusunun kaydı değerlendirmeden çıkarılır.
  try {
    const havuz = deps().getPgPool();
    if (!havuz) add('zamanli_isler', true, 'deps().getPgPool() yok, atlandı');
    else {
      const mikroKimligiVar = Boolean(await deps().getMikroCreds());
      const okuma = await kosulariOku(havuz, { haricId: suankiKosuId('bekci') });
      const r = zamanliIsleriDegerlendir({
        okuma, bellek: isDurumlari(), simdi: Date.now, mikroKimligiVar,
        surecBaslangici: Date.now() - process.uptime() * 1000,
      });
      // Kırmızılar başa (uyarı e-postasında satırın ilk okunan yeri).
      const sirali = [...r.isler.filter(i => !i.ok), ...r.isler.filter(i => i.ok)];
      add('zamanli_isler', r.ok, sirali.map(i => i.detay).join(' · '));
    }
  } catch (e) { add('zamanli_isler', false, 'kontrol edilemedi: ' + hataKodu(e)); }

  // Mağaza sipariş talebi: uç ayakta mı, bildirim gidiyor mu (bkz. magazaTalepKontrolu).
  try {
    const m = await magazaTalepKontrolu();
    add('magaza_talep', m.ok, m.detail);
  } catch (e) {
    // Ham hata iletisi YAZILMAZ (pg iletisi veri parçası taşıyabilir) — yalnız kod.
    add('magaza_talep', false, 'kontrol edilemedi: ' + hataKodu(e));
  }

  // UYARI HATTININ KENDİSİ. Diğer kontroller bir arızayı bulur; bu kontrol
  //     "bulduğunu HABER VEREBİLİYOR MUSUN?" sorusunu sorar. Bekçi postayı
  //     gönderemezse sonuç yalnızca aşağıdaki günlük satırıdır — kimse görmez,
  //     yani izleme var sanılan yerde izleme YOKTUR. Bu kontrol de aynı e-postayla
  //     bildirilemez (tavuk-yumurta) ama süper-admin panelindeki bekçi kartında
  //     ve GET /api/ops/watchdog'da KIRMIZI görünür.
  //     Günde bir kez tek bir posta sondası (posta GÖNDERMEZ).
  try {
    const u = await uyariHattiKontrolu();
    add('uyari_hatti', u.ok, u.detail);
  } catch (e) {
    add('uyari_hatti', false, 'kontrol edilemedi: ' + hataKodu(e));
  }

  const d = new Date();
  const date = isGunu(d);   // opsChecks/<İstanbul günü> — tetik de İstanbul (zamanla.ts)
  const ok = checks.every(c => c.ok);
  try {
    const db = deps().getAdminDb();
    if (db) await db.collection('opsChecks').doc(date).set({ date, ok, checks, stockRatio, docsCount, ranAt: deps().pgServerTimestamp() });
  } catch (e) { console.warn('opsChecks yazılamadı:', e instanceof Error ? e.message : String(e)); }
  console.log(`Ops watchdog: ${ok ? 'PASS' : 'FAIL'} — ${checks.map(c => `${c.ok ? '+' : '!'}${c.key}`).join(' ')}`);
  return { date, ok, checks, stockRatio };
}
/** ── Disk nöbetçisi: SAATLİK, PostgreSQL'e BAĞIMSIZ ──────────────────────────
 *
 *  Neden ayrı: 2026-07-31'de disk %100 doldu (sistem-yönetimli sayfa dosyası
 *  şişti) ve uygulama tamamen yanıt veremez oldu. Bekçi'nin `disk_space`
 *  kontrolü doğru yazılmıştı ama HABER VEREMEDİ:
 *    - günde bir kez (08:30) koşuyor — saatler içinde dolan diski kaçırır
 *    - sonucu opsChecks'e PostgreSQL üzerinden yazıyor; disk dolunca PG de
 *      yanıt vermiyordu, yani izleme tam da izlediği şey bozulunca bozuluyordu
 *
 *  Bu nöbetçi hiçbir şey yazmaz, sadece doğrudan e-posta atar. İki eşik:
 *  uyarı (<%15) ve kritik (<%8). Aynı seviye için 6 saatte bir kez postalar —
 *  disk dolu kaldığı sürece dakikada bir posta atmasın.
 */
let diskUyariSon: { seviye: string; t: number } | null = null;

/**
 * DÖNDÜRÜLMÜŞ LOG DOSYALARINI BUDA — alanı deploy beklemeden geri al.
 *
 * NEDEN VAR (2026-08-24, üçüncü disk kesintisi):
 * Log büyümesine karşı iki önlem vardı ve İKİSİ DE alanı geri veremiyordu:
 *   1. NSSM `AppRotateFiles` dosyayı 50 MB'ta yeniden ADLANDIRIR — eskisini
 *      SİLMEZ. Yani 1 tane 1,6 GB'lık dosya yerine sınırsız sayıda 50 MB'lık
 *      dosya birikir. Daha yavaş dolar ama yine dolar.
 *   2. Logları silen TEK yer `deploy.ps1` — yani alan ancak DEPLOY ederken
 *      geri gelir. Disk dolduğunda ise deploy'un kendisi SSH adımında düşüyor
 *      (sunucu yanıt veremiyor), dolayısıyla temizlik tam gerektiği anda
 *      çalışamıyor. Kısır döngü: dolu disk → deploy yok → temizlik yok → dolu disk.
 *      Bu döngüyü bugüne kadar hep ELLE yeniden başlatma kırdı.
 * Bekçi de yalnız UYARIYORDU (e-posta), hiçbir şey silmiyordu.
 *
 * Bu işlev döngüyü içeriden kırar: bütçeyi aşan DÖNDÜRÜLMÜŞ dosyaları
 * eskiden yeniye siler. AKTİF dosyaya (service-err.log / service-out.log)
 * ASLA dokunmaz — NSSM onları açık tutuyor; silmek alanı geri vermez, yalnız
 * canlı günlüğü kaybettirir.
 */
const LOG_DIZINI     = process.env.CETPA_LOG_DIR || 'C:\\cetpa\\logs';
const LOG_BUTCE_MB   = Number(process.env.CETPA_LOG_BUDGET_MB || 500);

export async function donmusLoglariBuda(): Promise<{ silinen: number; kazanilanMB: number; hata?: string }> {
  try {
    if (!fs.existsSync(LOG_DIZINI)) return { silinen: 0, kazanilanMB: 0 };
    const adlar = await fs.promises.readdir(LOG_DIZINI);
    const aday: Array<{ yol: string; boyut: number; mtime: number }> = [];
    for (const ad of adlar) {
      // AKTİF log'u KORU: NSSM aktif dosyaları tam olarak bu iki adla tutar;
      // döndürülmüşler ada zaman damgası ekler (service-err-2026....log).
      if (ad === 'service-err.log' || ad === 'service-out.log') continue;
      if (!/\.log$/i.test(ad)) continue;
      const yol = path.join(LOG_DIZINI, ad);
      try {
        const st = await fs.promises.stat(yol);
        if (st.isFile()) aday.push({ yol, boyut: st.size, mtime: st.mtimeMs });
      } catch { /* okunamayanı atla */ }
    }
    const toplam = aday.reduce((t, a) => t + a.boyut, 0);
    const butce  = LOG_BUTCE_MB * 1024 * 1024;
    if (toplam <= butce) return { silinen: 0, kazanilanMB: 0 };

    aday.sort((a, b) => a.mtime - b.mtime);   // en ESKİ önce gider
    let kalan = toplam, silinen = 0, kazanilan = 0;
    for (const a of aday) {
      if (kalan <= butce) break;
      try {
        await fs.promises.unlink(a.yol);
        kalan -= a.boyut; kazanilan += a.boyut; silinen++;
      } catch { /* kilitliyse atla — bir sonraki turda dener */ }
    }
    if (silinen) {
      console.warn(`[log-budama] ${silinen} döndürülmüş log silindi, ${(kazanilan / 1e6).toFixed(0)} MB geri alındı.`);
    }
    return { silinen, kazanilanMB: kazanilan / 1e6 };
  } catch (e) {
    return { silinen: 0, kazanilanMB: 0, hata: e instanceof Error ? e.message : String(e) };
  }
}

export async function diskNobetcisi(zorla = false): Promise<{
  freeGB: number; totalGB: number; freePct: number; seviye: string; postaDenendi: boolean; hata?: string;
  /** Posta (deneme kipinde nöbetçinin kendisi) bilerek kapalı: denenmedi, hata da değil. */
  atlandi?: 'kapali';
  /** Uyarının gittiği / gideceği alan adı (adres DÖNMEZ) ve alıcının kaynağı. */
  aliciAlani?: string; kaynak?: 'ortam' | 'yerel-kutu';
}> {
  const bos = { freeGB: 0, totalGB: 0, freePct: 0, seviye: 'BILINMIYOR', postaDenendi: false };
  // Deneme kipi: ölçüm de log budaması da yapılmaz (`zorla` dâhil).
  if (denemeMi()) return { ...bos, atlandi: 'kapali' };
  try {
    const st = await fs.promises.statfs(process.platform === 'win32' ? 'C:\\' : '/');
    const totalGB = (st.blocks * st.bsize) / 1e9;
    const freeGB  = (st.bavail * st.bsize) / 1e9;
    const freePct = totalGB > 0 ? (freeGB / totalGB) * 100 : 0;

    // ÖNCE TEMİZLE, SONRA KARAR VER: bekçi eskiden yalnız uyarıyordu ve
    // temizlik deploy'a bağlıydı (bkz. donmusLoglariBuda gerekçesi). Artık
    // sıkışma anında alanı KENDİ geri alıyor; hâlâ yetersizse uyarı gider.
    let budama = { silinen: 0, kazanilanMB: 0 } as { silinen: number; kazanilanMB: number; hata?: string };
    let freeGB2 = freeGB, freePct2 = freePct;
    if (freePct < 15) {
      budama = await donmusLoglariBuda();
      if (budama.silinen > 0) {
        try {
          const st2 = await fs.promises.statfs(process.platform === 'win32' ? 'C:\\' : '/');
          freeGB2  = (st2.bavail * st2.bsize) / 1e9;
          freePct2 = totalGB > 0 ? (freeGB2 / totalGB) * 100 : 0;
        } catch { /* yeniden ölçülemezse ilk ölçümle devam */ }
      }
    }

    const gercekSeviye = freePct2 < 8 ? 'KRITIK' : freePct2 < 15 ? 'UYARI' : 'OK';
    const seviye = zorla ? 'TEST' : gercekSeviye;
    if (!zorla && gercekSeviye === 'OK') { diskUyariSon = null; return { freeGB: freeGB2, totalGB, freePct: freePct2, seviye: gercekSeviye, postaDenendi: false }; }

    // Aynı seviyeyi 6 saatte bir kez bildir. (zorla=true bunu atlar — test yolu)
    const simdi = Date.now();
    if (!zorla && diskUyariSon && diskUyariSon.seviye === seviye && simdi - diskUyariSon.t < 6 * 3600_000) {
      return { freeGB: freeGB2, totalGB, freePct: freePct2, seviye, postaDenendi: false };
    }
    if (!zorla) diskUyariSon = { seviye, t: simdi };

    const mesaj = `Disk ${seviye}: boş ${freeGB2.toFixed(1)} GB / ${totalGB.toFixed(0)} GB (%${freePct2.toFixed(1)})`
      + (budama.silinen ? ` — ${budama.silinen} eski log silindi, ${budama.kazanilanMB.toFixed(0)} MB geri alındı`
         + ` (öncesi: %${freePct.toFixed(1)})` : '')
      + (budama.hata ? ` — ⚠ log budama hatası: ${budama.hata}` : '');
    console.error('[disk-nobetcisi]', mesaj);

    const alici = uyariAlicisi();
    const olcum = {
      freeGB: freeGB2, totalGB, freePct: freePct2, seviye,
      aliciAlani: alanAdi(alici.adres), kaynak: alici.kaynak,
    };
    if (postaYapilandirmasi().kip === 'kapali') return { ...olcum, postaDenendi: false, atlandi: 'kapali' };
    // Yerel (ortak) kutuya ham hata metni yazılmaz; tam ayrıntı yalnız ortam adresine gider.
    const postaMesaji = alici.kaynak === 'ortam' || !budama.hata ? mesaj : mesaj.replace(` — ⚠ log budama hatası: ${budama.hata}`, '');

    const posta = await smtpIletiGonder({
      alici: alici.adres,
      konu: zorla
        ? '✅ CETPA disk uyarı TESTİ — bu posta geldiyse uyarı yolu çalışıyor'
        : `${seviye === 'KRITIK' ? '🔴' : '⚠️'} CETPA sunucu diski: %${freePct.toFixed(0)} boş`,
      html: `<div style="font-family:-apple-system,Segoe UI,sans-serif">
          ${zorla ? '<p style="background:#e8f5e9;padding:8px 12px;border-radius:8px;color:#1b5e20"><b>Bu bir TESTTİR.</b> Elle tetiklendi; disk durumu normal olabilir. Bu postayı aldıysanız uyarı yolu çalışıyor demektir.</p>' : ''}
          <h2 style="margin:0 0 8px">Sunucu disk durumu</h2>
          <p style="font-size:15px"><b>${postaMesaji}</b></p>
          <p style="color:#555;font-size:13px">Disk dolduğunda PostgreSQL yazamaz ve uygulama tamamen durur
          (2026-07-31'de yaşandı). Bakılacaklar: <code>C:\\cetpa\\logs</code> boyutu,
          <code>pagefile.sys</code>, yedek klasörleri.</p>
          <p style="font-size:11px;color:#888">Saatlik otomatik kontrol. AI kullanılmaz.</p>
        </div>`,
    });
    // SONUCU OKU: gönderilmemiş postayı "gönderildi" saymak izlemenin sessiz
    // kalmasıdır (2026-07-31 testinde yakalandı).
    if (!posta.ok) {
      const hata = `posta ${posta.neden}`;
      console.error('[disk-nobetcisi]', hata);
      return { ...olcum, postaDenendi: false, hata };
    }
    return { ...olcum, postaDenendi: true };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    console.warn('[disk-nobetcisi] çalışamadı:', msg);
    return { ...bos, postaDenendi: false, hata: msg };
  }
}

// Saatte bir — Bekçi'den bağımsız, PostgreSQL gerektirmez.

/** ── KVKK saklama sureleri — VAAT EDILEN GERCEKTEN UYGULANIR ────────────────
 *
 * BULGU (2026-08-21): LegalModule'deki KVKK aydinlatma metni musterilere
 * saklama sureleri VAAT EDIYOR —
 *     "Hata kayitlari (clientErrors): 90 gun"
 *     "Denetim/erisim kayitlari (auditLog): 2 yil"
 * — ama bunlari silen HICBIR KOD YOKTU. Yani kamuya acik bir uyumluluk
 * iddiasi karsiliksizdi. KVKK acisindan "gerekli sureden uzun saklamama"
 * yukumlulugu ihlal ediliyordu; ayrica clientErrors kullanici e-postasi ve
 * gezinti yolu tasiyor, yani suresiz biriken bir kisisel veri yigini.
 *
 * TICARI KAYITLARA DOKUNULMAZ: fatura/siparis/cari 10 yil (VUK/TTK) — bu is
 * yalnizca yukaridaki IKI koleksiyonu temizler, baskasina genisletilmemeli.
 */

export async function runOpsWatchdogAndAlert(): Promise<GovdeDonusu> {
  if (denemeMi()) return { sonuc: 'atlandi' };
  let result: Awaited<ReturnType<typeof runOpsWatchdog>>;
  try { result = await runOpsWatchdog(); } catch (e) { console.error('Ops watchdog hatası:', e); return { sonuc: 'hata', neden: 'adim-hatasi' }; }

  const failing = result.checks.filter(c => !c.ok);
  const ozet = { kontrol: result.checks.length, kirmizi: failing.length };
  const always = process.env.OPS_ALERT_ALWAYS === 'true';
  if (!failing.length && !always) return { sonuc: 'tamam', ozet }; // sessizlik = iyi haber

  // Uyarı bilerek kapalı: denenmez (26.12.2026: MAGAZA_BILDIRIM=kapali bütün postayı kapatır).
  if (postaYapilandirmasi().kip === 'kapali') return { sonuc: 'atlandi', ozet };
  const alici = uyariAlicisi();
  // Yerel (ortak) kutuya düşen ileti AYRINTI TAŞIMAZ; tam ayrıntı yalnız ortam adresine gider.
  const ayrintili = alici.kaynak === 'ortam';
  const esc = (s: string) => String(s).replace(/[<>&]/g, ch => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' }[ch] as string));
  const row = (c: { key: string; ok: boolean; detail: string }) =>
    `<tr><td style="padding:6px 10px;border-bottom:1px solid #eee;">${c.ok ? '✅' : '❌'} <b>${esc(c.key)}</b></td>` +
    (ayrintili ? `<td style="padding:6px 10px;border-bottom:1px solid #eee;color:#555;">${esc(c.detail)}</td>` : '') + '</tr>';
  const html = `<div style="font-family:-apple-system,Segoe UI,sans-serif;max-width:640px">
    <h2 style="margin:0 0 4px">CETPA Operasyon Bekçisi — ${esc(result.date)}</h2>
    <p style="color:#666;margin:0 0 14px">${failing.length ? `<b style="color:#c00">${failing.length} kontrol başarısız</b>` : 'Tüm kontroller başarılı'}</p>
    <table style="border-collapse:collapse;width:100%;font-size:13px">
      ${failing.map(row).join('')}${failing.length && always ? '<tr><td colspan="2" style="height:10px"></td></tr>' : ''}
      ${always ? result.checks.filter(c => c.ok).map(row).join('') : ''}
    </table>
    <p style="font-size:11px;color:#888;margin-top:14px">Ayrıntı: Yönetim paneli → Operasyon Bekçisi. Bu e-posta sunucudan otomatik gönderildi (AI kullanılmaz).</p>
  </div>`;
  const r = await smtpIletiGonder({
    alici: alici.adres,
    konu: failing.length
      ? `⚠️ CETPA: ${failing.length} kontrol başarısız (${failing.map(c => c.key).join(', ')})`
      : `✅ CETPA: tüm kontroller başarılı — ${result.date}`,
    html,
  });
  // Sonucu oku — reddedilen postayı "gönderildi" saymak, izlemenin
  // sessiz kalmasının ta kendisidir (2026-07-31 dersi).
  if (r.ok) {
    console.log(`Ops uyarısı gönderildi → alan: ${alanAdi(alici.adres)} (bozuk: ${failing.length})`);
    return { sonuc: 'tamam', ozet };
  }
  console.error(`Ops uyarısı gönderilemedi: posta ${r.neden}. Bozuk: ${failing.map(c => c.key).join(', ') || 'yok'}`);
  // Uyarı yolu yapılandırılmamış ve bildirilecek kırmızı da yok: bugünkü gibi «tamam». Kırmızı varken «tamam» demek
  // sessiz yalan olurdu (YY-1.2 K3).
  if (r.neden === 'yapilandirilmamis' && !failing.length) return { sonuc: 'tamam', ozet };
  return { sonuc: 'hata', neden: r.neden === 'baglanti' || r.neden === 'belirsiz' ? 'ag-hatasi' : 'posta-reddedildi', ozet };
}

// In-memory token cache keyed by IDM email (invalidates if user changes creds)

/**
 * Bekciyi baslatir: bagimliliklari baglar ve zamanlanmis isleri kaydeder.
 * server.ts bunu bir kez cagirir. Yan etkiler (cron/setTimeout) modul
 * yuklenirken DEGIL, burada olusur - boylece modul test edilebilir kalir.
 */
export function initOpsWatchdog(d: OpsDeps): void {
  D = d;
  // Her sabah 08:30 İstanbul (zamanla.ts) — gece Mikro cron'ları (02:00/03:20 İstanbul; stok
  // miktarı 2026-11-05'ten beri 03:20 bloğunun son adımı) ve 08:15 saklama süresi bittikten sonra. Off-site yedek görevi
  // 03:30 SUNUCU-yerel saattedir; bekçi bir önceki yedeği en fazla ~19 saat
  // yaşında görür, 26 saatlik eşik tutar.
  zamanla('30 8 * * *', kosturucu('bekci', runOpsWatchdogAndAlert));
  // Disk nöbetçisi koşturucudan geçer ama kaydı YALNIZ bellekte tutulur (katalog `kayit: 'bellek'`): PostgreSQL'den bağımsız kalır.
  // Elle koşu (`diskNobetcisi(true)`, ops ucu) kayda girmez. Açılıştan 30 sn sonraki ilk ölçüm de aynı koşturucudan geçer.
  const diskGovdesi = async (): Promise<GovdeDonusu> => {
    const r = await diskNobetcisi();
    if (r.atlandi) return { sonuc: 'atlandi' };
    if (!r.hata) return { sonuc: 'tamam' };
    return { sonuc: 'hata', neden: r.seviye === 'BILINMIYOR' ? 'adim-hatasi' : 'posta-reddedildi' };
  };
  zamanla('7 * * * *', kosturucu('disk-nobetcisi', diskGovdesi));
  if (!denemeMi()) setTimeout(() => { void kosturucu('disk-nobetcisi', diskGovdesi)(); }, 30_000);
}
