/**
 * mikroRoutes.ts - Mikro (Jump) HTTP uclari: 21 rota + SQL import motoru.
 *
 * server.ts'ten AYRILDI (2026-08-24) - D4'un 6. ve EN BUYUK parcasi
 * (2.792 satir). Onceki bes parca ALTYAPIYDI (opsWatchdog, mikroClient,
 * mikroMirror, crons, pgShim); bu ilk ROTA grubu.
 *
 * NEDEN BAGLAM NESNESI, `import` DEGIL:
 * Bu rotalar server.ts'te tanimli 11 yardimciya bagli (reqActor, writeSyncLog,
 * tenantSnap, ...). Onlari import etseydik DONGUSEL BAGIMLILIK olurdu:
 * server.ts bu modulu import ediyor, bu modul de server.ts'i. ES modulleri
 * donguye izin verir ama kirilgandir - `const` bildiriminde TDZ hatasi,
 * fonksiyon bildiriminde yukleme sirasina bagli sessiz `undefined`. Acik bir
 * baglam nesnesi donguyu tamamen kaldirir ve modulun neye bagli oldugunu tek
 * bakista gorunur yapar.
 *
 * ICERIDE KALAN (olculdu - yalniz bu rotalar kullaniyor): SQL import motoru
 * (mikroSqlImportCalistir, makeMikroSqlImport, makeMikroListImport,
 * SQL_IMPORT_TANIMLARI), firstArrayIn (evrak beyaz listesi artık src/lib/mikroEvrakKapilari.ts). (stok-miktar'in
 * eski surec-ici kilit bayragi 2026-09-24'te src/server/mikro/arkaPlanIsi.ts
 * surec-geneli kilidine tasindi — 15 import ucu (stok, cari, stok-miktar, 12 SQL
 * fabrika; 4 cagri yeri) o yardimciya baglanir.)
 *
 * SINIR SECIMI: blok, bolum basligindan son rotanin kapanisina kadar alindi.
 * `/api/integrations/health` (mikro DEGIL) bu araligin hemen ardinda kaldi;
 * dahil edilmedi, blok o rotadan ONCE kesildi. Ilk denemede sinirlar rota
 * BASLANGIC satirlarindan alinmisti ve hem ilk rotalarin doc yorumlari hem son
 * rotanin GOVDESI geride kalmisti - bu yuzden blok basi/sonu artik yorum
 * blogundan kapanis `});`ine kadar hesaplaniyor.
 */
import type { AdminDbLike, AdminDocRef, DocDaralt } from '../adminDbTypes.js';
import type { Express, Request, Response, NextFunction } from 'express';
import { randomUUID } from 'node:crypto';
import { FaturaKaydetSchema, FaturaSonucSchema, IrsaliyeKaydetSchema, GelenFaturaActionSchema, MikroCariAraGovdesi, type Sema } from '../schemas.js';
import { zamanla, isGunu } from '../zamanla.js';
import { kosturucu, type GovdeDonusu } from '../isKosturucu.js';
import { etkinMi } from '../isKatalogu.js';
import { opsJetonuGecerli } from '../opsJeton.js';
import { findKey, kolonSec } from '../../lib/mikroKolon.js';
import {
  MIKRO_API_BASE, MIKRO_JUMP_SURUM, MIKRO_LOCAL_MODE, detectMikroGatewayBlock, v17MetoduKullanilabilir,
  getMikroCreds, mikroBugun, mikroData, mikroGonderilmediMi, mikroHata, mikroKolonlar, mikroLikeKacisi, mikroPost,
  mikroSatirlar, mikroSql, mikroStokMiktari, listeZamanAsimiMs,
  mikroVergiOranlari, sqlTarih, kolonBul, sqlTanimlayici,
} from '../mikroClient.js';
// Mikro'dan OKUYAN yöntemlerin tipli istemcisi (YY-2.2a K4): okuyan yöntem adıyla ham `mikroPost` çağrısı yazılmaz (çit: yazimSecenegi.degismez.test.ts).
import {
  healthCheck, stokListesi, cariListesi, sqlVeriOku, genelAmacliMaliyetListesi, gelenFaturalar, eIrsaliyeListesi,
  eBelgeDurumSorgulama, eBelgeXml, eMukellefSorgulama, gelenFaturaPdf, faturaPdf,
  type GelenFaturalarGovdesi, type EIrsaliyeListesiGovdesi,
} from '../mikro/okuyanIstemci.js';
// Yazan her `mikroPost` çağrısının 4. argümanı + stub iletisi (şartname yeniden-deneme v3 K0a; çit: yazimSecenegi.degismez.test.ts).
import { MIKRO_YAZIM_SECENEGI, MIKRO_STUB_METNI, mikroStubMu, yazimHataMetni } from '../mikro/yazimSecenegi.js';
// Gönderim defterinin ölçüm parçası (Dilim 0; evrak işleyicisi). Modül düzeyindeki kip önbelleği ve uçuş kümesi server.ts ile
// AYNI yoldan (`.js`) içe aktarılır — ikinci bir modül örneği oluşmasın.
import { gonderimKipiOku, olcumBaslat } from '../mikro/gonderimDefteri.js';
import {
  CHA_COLS, STH_COLS, FIS_COLS, SIP_COLS, mirrorMikroCariler, mirrorMikroInsert,
  mirrorMikroStoklar,
} from '../mikroMirror.js';
import { pgServerTimestamp, resolveSentinels } from '../pgShim.js';
import { AYAR_AYRACI } from '../../lib/tenantErisim.js';
import { faturaEttnEkle, faturaGecisiYaz, faturaGuncelIsareti, faturaSonucunuYaz, faturaTalebiniGeriAl, faturaTalepEt, type FaturaBaglami, type FaturaHavuzu, type SonucYazimi, type TalepSonucu } from '../mikro/faturaGonderimi.js';
import { cetpaEttnAnahtari } from '../../lib/ettn.js';
import { FATURA_GONDERIM_ALANI } from '../../lib/faturaGonderimi.js';
import { MF_KAYNAGI, MF_KIMLIK_ONEKI, mfKaynaksizMi } from '../../lib/mfKaynagi.js';
import { faturasizSeriMi } from '../../lib/faturasizSeri.js';
import { dekontGovdesiFaturaHatasi } from '../../lib/faturaEvrakKosulu.js';
import { ayrilmisGovdeAnahtari } from '../mikro/govdeAnahtarKapisi.js';
import { mikroGovdeHatasiMi } from '../mikro/govdeHatasi.js';
import { stokGovdesi, cariGovdesi } from '../mikro/govdeStokCari.js';
import { siparisGovdesi } from '../mikro/govdeSiparis.js';
import { faturaGovdesi, irsaliyeGovdesi } from '../mikro/govdeFaturaIrsaliye.js';
import {
  yevmiyeGovdesi, tahsilatGovdesi, cariHareketGovdesi,
  type YevmiyeGovde, type TahsilatGovde, type CariHareketGovde,
} from '../mikro/govdeMuhasebe.js';
import { isimAnahtari, firmaAnahtari } from '../../lib/isimAnahtari.js';
import { aktifYazicilar, yaziciyiIstegeBagla, yaziciOlarakCalistir } from '../bakimKilidi.js';
import { EXTERNAL_ROLES, type AppRole } from '../../lib/rbac.js';
import { rolluKiracilar } from '../kiraciOrtami.js';
import { mikroIsAdi } from '../../lib/mikroIsAdi.js';
import { MIKRO_EVRAK_KAPILARI, evrakKapiKosullari, evrakYontemi } from '../../lib/mikroEvrakKapilari.js';
import { arkaPlanIsiBaslat, arkaPlanIsiBekle, arkaPlanOnKontrol, arkaPlanYaziciAdi, arkaPlanIsiKosan, bakimKilidiMesaji, type Aktor, type ArkaPlanBagimlilik, type ArkaPlanIsi, type BaslatSonucu } from '../mikro/arkaPlanIsi.js';
import { araligiTopla, ALT_STOK, ALT_CARI, type SayfaSayaclari } from '../mikro/adaptifSayfalama.js';
import { bilinenSayi } from '../../utils/para.js';
import { birimSapmasiRaporu } from '../mikro/birimSapmasi.js';
import { matrahTaniRaporu } from '../mikro/matrahTani.js';
import { faturaListesiSorgusu, faturaListesiSaglamasi } from '../mikro/faturaListesiSorgusu.js';
import { onizlemeSorgulari, baglantiSorgulari, onizlemeSatiri } from '../mikro/matrahOnizleme.js';
import { FT_ISKONTO_DESENI, SATIR_MASRAF_DESENI, gercekAd } from '../../lib/faturaMatrahi.js';
import { kdvOzetSorgusu } from '../mikro/kdvOzetSorgusu.js';
import { yetimRaporu, guidBicimli, guidAnahtari, type CetpaFatura } from '../mikro/faturaTani.js';
import { bekletmeKarari, cariAnahtari, cetpaBaglariniKur } from '../mikro/faturaBekletme.js';
import { gibDurumTara, taramaNotu, type TaramaFaturasi } from '../mikro/gibDurumTarama.js';
import { gibDurumCoz, gibRedMi, gibReddedildi, faturaEttn } from '../../lib/gibDurum.js';
import { durumDenemesiOzeti, ettnGecerli, hucreleriKes, type DurumDenemesi } from '../mikro/ebelgeDurumTani.js';
import {
  CETPA_FATURA_SORGUSU, CETPA_SIPARIS_SORGUSU, SATIR_BAGI, chaPlani, sthPlani, seriGecerli,
  serilerSorgusu, eBelgeSorgusu, sonBasliklarSorgusu, satirOzetiSorgusu, faturaKosuluIfadesi,
  serilerBicimle, eBelgeBicimle, sonBasliklarBicimle, cetpaFaturaOzeti, cetpaSiparisOzeti,
  sthEkPlani, chaEkPlani, vergiDeseniSorgusu, vergiDeseniBicimle, qSatirDeseniSorgusu, qSatirDeseniBicimle,
  qBaslikDeseniSorgusu, qBaslikDeseniBicimle, vergiKolonAdlari, vergiTablosuOzeti, kuyrukEttnSorgusu, kuyrukEttnBicimle,
  FATURASIZ_SIPARIS_SORGUSU, leadCariSorgusu, leadCariHaritasi, faturasizHavuzOzeti, SUBE_SORGUSU, subeOzeti, qIkizAdaylari,
  MF_IKIZ_SIPARIS_SORGUSU, MF_IKIZ_FATURA_SORGUSU, CETPA_EVRAK_SORGUSU, satisCiftSayimOlcumu,
  type SorguPlani, type SthPlani, type PgSorgu, type BaslikOzeti,
} from '../mikro/seriOzet.js';
import { zamanAsimiMi } from '../mikro/adaptifSayfalama.js';
// Varlık eşlemeleri TEK KAYNAK (saf + testli): src/server/mikro/eslemeVarlik.ts
// (demirbaş / maliyet merkezi / personel / üretim reçetesi import gövdeleri)
// ALIAS GEREKÇESİ: `okumaArizasi`/`okumaArizasiUyarisi` adları bu dosyada ZATEN
// kullanılıyor — `okumaArizasiUyarisi` eslemeFatura'dan import edilmiş (satır ~69),
// `okumaArizasi` ise bakiyeHaritasi'nın destructure edilen alanı (pull/bakiye rotası).
// Takma ad koymadan biri diğerini sessizce gölgelerdi.
import {
  demirbasEsle, maliyetMerkeziEsle, personelEsle, receteKalemiEsle, receteBilesen,
  mikroKod, ozetBaslat, ozetEkle, bilinmeyenNotu,
  okumaArizasi as varlikArizalari, okumaArizasiUyarisi as varlikArizaUyarisi,
  // Okuma arızası YALNIZ kritik alanlarda aranır (2026-09-19): meşru olarak boş
  // kalabilen alanlar (personelde e-posta/TC/maaş, reçetede birim) her senkronda
  // "kolon adı/şema kontrol edin" yanlış alarmı üretiyordu.
  DEMIRBAS_KRITIK, MALIYET_MERKEZI_KRITIK, PERSONEL_KRITIK, RECETE_KRITIK,
  type ReceteKalemi,
} from '../mikro/eslemeVarlik.js';
// Cari eşlemeleri TEK KAYNAK (saf + testli): src/server/mikro/eslemeCari.ts
import {
  cariEsle, cariEslemeOzeti, bakiyeHaritasi, cariBakiyesi,
  adresSec, adresGuncellemesi, adresOzeti, type CariEsleme,
} from '../mikro/eslemeCari.js';
import {
  stokEsle, fiyatEsle, stokMiktarEsle, depoSatiriCoz,
  sayacOlustur, sayacaEkle, sayacNotu, okumaArizalari, okumaArizasiNotu,
  // Okuma arızası YALNIZ kritik alanlarda aranır (2026-09-19 delta bulgusu):
  // StokListesiV2 anlık miktar TAŞIMAZ ve bu kurulumda fiyat ayrı tablodadır, bu
  // yüzden süzgeçsiz tarama HER stok import'unda "kolon adı/şema kontrol edin"
  // yanlış alarmı üretiyordu. Her çağrı kendi kritik kümesini verir.
  STOK_KRITIK, FIYAT_KRITIK, STOK_MIKTAR_KRITIK, DEPO_KRITIK,
  // Mikro kaynaklı stok kartı (`mikro_import` | `mikro_cron`) TEK kural (şartname «Mikro bağlantı A» A2).
  mikroStokKartiMi,
} from '../mikro/eslemeStok.js';
// Fatura eşlemeleri TEK KAYNAK (saf + testli): src/server/mikro/eslemeFatura.ts
import {
  faturaYonu, faturalariEsle, faturadanSiparis, siparisTuretmeNotu,
  satisFaturasiHareketleri, mfKalemleri, kalemYenilenmeli,
  kalemleriBirimle, okumaArizasiUyarisi, OKUMA_ARIZASI_ESIK, type SiparisSatiri,
} from '../mikro/eslemeFatura.js';
import { eBelgeleriNormalize, cariHareketYonOzeti } from '../mikro/eBelge.js';
import { ilkBes, kaynaksizNotu, kaynaksizIsaretNotu, kaynaksizEsikNotu } from '../mikro/faturadanSiparisNotu.js';
import { MF_KAYNAKSIZ_ESIGI, mfKaynaksizIsaretle } from '../mikro/mfKaynaksizIsareti.js';
import { OB1_SORGULARI, BANKA_KASA_ISLEM, BANKA_KASA_YAZICI, bankaKasaGecisiCalistir, bankaKasaGecisNotu } from '../mikro/bankaKasaBakiye.js';
import { belgeNoMetni, yanitAnahtarYollari } from '../mikro/belgeNo.js';
import { iskontoTutarsizlikRaporu, satirKolonPlani } from '../mikro/iskontoTutarsizlik.js';
// KDV özeti / mizan eşlemeleri TEK KAYNAK (saf + testli): src/server/mikro/raporKdvMizan.ts
import { kdvKirilimi, mizanSatirlari, mizanToplami } from '../mikro/raporKdvMizan.js';
import { ortakKur } from './mikro/ortak.js';
import { okumaRoutes } from './mikro/okuma.js';
import { taniRoutes } from './mikro/tani.js';
import { sqlImportRoutes } from './mikro/sqlImport.js';
import { iceAktarmaRoutes } from './mikro/iceAktarma.js';
import { pullRoutes } from './mikro/pull.js';
import type { SqlImportOpts } from './mikro/turler.js';


/** Bu rota grubunun server.ts'ten ihtiyac duydugu HER SEY - acik liste. */
export interface MikroRouteCtx {
  reqActor: (req: Request) => { uid: string; email: string };
  writeSyncLog: (...a: any[]) => Promise<unknown>;
  reqCompanyId: (req: Request) => Promise<string>;
  writeAuditLog: (...a: any[]) => Promise<unknown>;
  tenantSnap: (coll: string, cid: string, daralt?: DocDaralt) => Promise<{ docs: any[] }>;
  mikroIdCozucu: (coll: string, cid: string) => Promise<(anahtar: string) => string>;
  loadCompanyDocs: (coll: string, cid: string, daralt?: DocDaralt) => Promise<Array<Record<string, unknown>>>;
  mikroLimiter: any;
  requireCollectionAccess: (coll: string, op: 'read' | 'write' | 'delete') => any;
  requireAuth: any;
  requireMfaVerified: any;
  /** Yalnız iç personel (server.ts requireStaff) — entegrasyon durum ucu için (2026-10-02). */
  requireStaff: any;
  /** server.ts'te SONRADAN atanan `let` - deger degil GETTER. */
  getAdminDb: () => AdminDbLike;
  getPgPool: () => any;
  getUserCompanyId: (uid: string) => Promise<string>;
  mikroIdCozucuIds: (ids: Iterable<string>, cid: string) => (anahtar: string) => string;
  /** zod dogrulama yardimcisi (server.ts'te). SEMALAR baglamda DEGIL,
   *  '../schemas.js'ten IMPORT ediliyor: tipleri elle yazmak yerine semadan
   *  turusun, sema degisince sessizce bayatlamasin. Sema tipi `any` olamaz -
   *  T cikarilamayinca `{}` olur ve alanlar 'does not exist' hatasi verir. */
  validate: <T>(sema: Sema<T>, veri: unknown, res: Response) => T | null;
  /** pg-boss kuyrugu (server.ts'te sonradan atanir) - GETTER. */
  getBoss: () => any;
  /** Kullanıcının rolü (server.ts getUserRole) — rota düzeyinde ek yetki kararı için (ör. iç rol şartı). */
  getUserRole: (uid: string) => Promise<AppRole | null>;
  /** pgShim `broadcastDocChange` — doğrudan SQL yazımlarının (e-Fatura gönderim işareti) RETURNING verisiyle canlı yayını. */
  broadcastDocChange: (coll: string, type: 'set' | 'delete', id: string, data?: unknown) => void;
}

export function mikroRoutes(app: Express, C: MikroRouteCtx): void {
  const ortak = ortakKur(C);
  const { belgeSahipligi, YABANCI_BELGE, cariHedefKoleksiyonu, cariHedefKapisi, evrakYontemKapisi, arkaPlanDep } = ortak;




  okumaRoutes(app, C);


  /** POST /api/mikro/stok/kaydet — push inventory item → Mikro StokKaydetV2 */
  // Rol kapısı (2026-10-10): yalnız kimlik + MFA idi — dış rol (B2B / Bayi) ve rolsüz hesap dâhil oturum açmış herkese açıktı. Kapı = eşdeğer işlem (`inventory` yazma).
  app.post('/api/mikro/stok/kaydet', C.requireAuth, C.requireMfaVerified, C.requireCollectionAccess('inventory', 'write'), async (req: Request, res: Response) => {
    if (!(await getMikroCreds())) return res.status(503).json({ success: false, notConfigured: true });

    const { item, firebaseId } = req.body as { item: Record<string, unknown>; firebaseId: string };
    if (await belgeSahipligi('inventory', firebaseId, await C.reqCompanyId(req)) === 'yabanci') return res.status(404).json(YABANCI_BELGE);
    const t0 = Date.now();

    try {
      // Gövde TEK KAYNAKTA: src/server/mikro/govdeStokCari.ts (stokGovdesi) — Faz 3 3/n.
      // `sto_perakende_vergi` YÜZDE DEĞİL, VergiListesiV2 sıra no'suna İŞARETÇİdir
      // (mikroClient.ts mikroVergiOranlari başlığı, 2026-07-31 canlı bulgusu): eski sabit 20
      // müşterinin tablosunda OLMAYAN bir sıraydı. Oran→işaretçi ters araması için tablo geçilir.
      // Bilinmeyen SKU/ad/birim/KDV oranı/fiyat → MikroGovdeHatasi → 400 (mikroPost çağrılmaz).
      const stok = stokGovdesi(item, await mikroVergiOranlari());

      const { ok, data, status } = await mikroPost('StokKaydetV2', { stoklar: [stok] }, true, MIKRO_YAZIM_SECENEGI); // V17: stoklar Mikro objesi İÇİNDE (inMikro)
      const duration = Date.now() - t0;
      const envelope = (data as Record<string, unknown>)?.result as Record<string, unknown>[] | undefined;
      const r0 = envelope?.[0] as Record<string, unknown> | undefined;
      const success = ok && !!r0 && !r0.IsError; // r0 YOKSA basari DEGIL: result anahtarsiz 200 (stub/"Api Server Error") eskiden basari sayiliyordu (C13)
      const mikroStoKod = stok.sto_kod;
      const errorMsg = success ? null : yazimHataMetni(ok, status, data);   // stub → «OLABİLİR» iletisi (K0a)

      await C.writeSyncLog('StokKaydetV2', 'inventory', firebaseId, success, mikroStoKod, errorMsg, duration, C.reqActor(req));
      if (success) void mirrorMikroStoklar([stok]);

      if (C.getAdminDb() && firebaseId && success) {
        await C.getAdminDb().collection('inventory').doc(firebaseId).update({
          mikroStoKod,
          mikroSynced:   true,
          mikroSyncedAt: pgServerTimestamp(),
        });
      }

      res.json({ success, mikroStoKod, error: errorMsg, data, duration });
    } catch (err) {
      const duration = Date.now() - t0;
      const errorMsg = err instanceof Error ? err.message : String(err);
      await C.writeSyncLog('StokKaydetV2', 'inventory', firebaseId || 'unknown', false, null, errorMsg, duration, C.reqActor(req));
      if (mikroGovdeHatasiMi(err)) {   // gövde kurulamadı → Mikro'ya HİÇ gidilmedi: istemci hatası, sunucu arızası değil
        console.warn('Mikro StokKaydetV2 gövdesi kurulamadı:', errorMsg);
        return res.status(400).json({ success: false, error: errorMsg });
      }
      console.error('Mikro StokKaydetV2 hatası:', err);
      res.status(500).json({ success: false, error: errorMsg });
    }
  });

  const { stokMiktarV17Var, stokMiktarIsi } = iceAktarmaRoutes(app, C, ortak);

  /** POST /api/mikro/cari/kaydet — push lead/customer/supplier → Mikro CariKaydetV2.
   *  `collection` (varsayilan 'leads') hangi Firebase koleksiyonuna mikroCariKod
   *  yazilacagini belirler - 'suppliers' icin de kullanilabilir (Satinalma
   *  modulundeki tedarikci-Mikro eslestirme). */
  // Rol kapısı (2026-10-10): yalnız kimlik + MFA idi — dış rol (B2B / Bayi) ve rolsüz hesap dâhil oturum açmış herkese açıktı. Kapı gövdedeki hedefe göre: `leads` ya da `suppliers` yazma.
  app.post('/api/mikro/cari/kaydet', C.requireAuth, C.requireMfaVerified, cariHedefKapisi, async (req: Request, res: Response) => {
    if (!(await getMikroCreds())) return res.status(503).json({ success: false, notConfigured: true });

    const { lead, firebaseId } = req.body as { lead: Record<string, unknown>; firebaseId: string };
    // Koleksiyon adı ÇALIŞMA ANINDA beyaz listeden: eski `as { collection?: 'leads' | 'suppliers' }` yalnız bir TİP
    // iddiasıydı — istemci `collection: 'settings'` gönderip adminDb ile (RBAC dışı) herhangi bir koleksiyondaki
    // dokümana mikroSynced/mikroCariKod yazdırabiliyordu (2026-09-19).
    const targetCollection = cariHedefKoleksiyonu(req.body);   // rol kapısıyla (cariHedefKapisi) AYNI ayıklayıcı
    if (await belgeSahipligi(targetCollection, firebaseId, await C.reqCompanyId(req)) === 'yabanci') return res.status(404).json(YABANCI_BELGE);
    const t0 = Date.now();

    try {
      // Gövde TEK KAYNAKTA: src/server/mikro/govdeStokCari.ts (cariGovdesi) — Faz 3 3/n.
      // Cari kodu (mikroCariKod yoksa CAR+firebaseId ilk 6) ve unvan orada ZORUNLU:
      // firebaseId de yoksa zaman damgasından kod UYDURULMAZ, 400 döner.
      const cari = cariGovdesi(lead, firebaseId);
      const cariKod = cari.cari_kod;

      // inMikro: V17 evrak kalıbı — payload (cariler) Mikro objesi İÇİNDE gider.
      const { ok, data, status } = await mikroPost('CariKaydetV2', { cariler: [cari] }, true, MIKRO_YAZIM_SECENEGI);
      const duration = Date.now() - t0;
      const envelope = (data as Record<string, unknown>)?.result as Record<string, unknown>[] | undefined;
      const r0 = envelope?.[0] as Record<string, unknown> | undefined;
      const success = ok && !!r0 && !r0.IsError; // r0 YOKSA basari DEGIL: result anahtarsiz 200 (stub/"Api Server Error") eskiden basari sayiliyordu (C13)
      const errorMsg = success ? null : yazimHataMetni(ok, status, data);   // stub → «OLABİLİR» iletisi (K0a)

      await C.writeSyncLog('CariKaydetV2', targetCollection === 'suppliers' ? 'supplier' : 'lead', firebaseId, success, cariKod, errorMsg, duration, C.reqActor(req));
      if (success) void mirrorMikroCariler([cari]);

      if (C.getAdminDb() && firebaseId && success) {
        await C.getAdminDb().collection(targetCollection).doc(firebaseId).update({
          mikroCariKod:  cariKod,
          mikroSynced:   true,
          mikroSyncedAt: pgServerTimestamp(),
          // e-Fatura kaydı BİLİNMEDEN gönderilen cari: gövdeye `cari_efatura_fl: 0` gitti ve saatlik cron onu
          // `eFaturaKayitli: false` = "kayıtlı değil, BİLİNİYOR" diye geri yazacak. O bilgi sahtedir ve artık belge
          // tipini (e-Arşiv!) belirliyor — işaretle ki `musteriBelgeTipi` güvenmesin (utils/siparisler/belgeTipi).
          ...(typeof lead.eFaturaKayitli === 'boolean' ? {} : { eFaturaKaydiTeyitsiz: true }),
        });
      }

      res.json({ success, cariKod, error: errorMsg, data, duration });
    } catch (err) {
      const duration = Date.now() - t0;
      const errorMsg = err instanceof Error ? err.message : String(err);
      await C.writeSyncLog('CariKaydetV2', targetCollection === 'suppliers' ? 'supplier' : 'lead', firebaseId || 'unknown', false, null, errorMsg, duration, C.reqActor(req));
      if (mikroGovdeHatasiMi(err)) {   // gövde kurulamadı → Mikro'ya HİÇ gidilmedi
        console.warn('Mikro CariKaydetV2 gövdesi kurulamadı:', errorMsg);
        return res.status(400).json({ success: false, error: errorMsg });
      }
      console.error('Mikro CariKaydetV2 hatası:', err);
      res.status(500).json({ success: false, error: errorMsg });
    }
  });




  /** POST /api/mikro/siparis/kaydet — push order → Mikro SiparisKaydetV2 */
  // requireStaff (2026-10-02, sipariş satır süzgeci): yalnız requireAuth'tu — dış rol (B2B / Bayi) /api/db süzgecini bu uçtan aşıyordu (Mikro'ya satış siparişi + kiracıdaki herhangi bir siparişe damga).
  // Rol kapısı (2026-10-10): iç personel şartına `orders` yazma eklendi (kural dış rol içerdiği için `requireStaff` KALIR) — uca yalnız siparişi Cetpa'ya yazabilen rol ulaşıyor.
  app.post('/api/mikro/siparis/kaydet', C.requireAuth, C.requireMfaVerified, C.requireStaff, C.requireCollectionAccess('orders', 'write'), async (req: Request, res: Response) => {
    if (!(await getMikroCreds())) return res.status(503).json({ success: false, notConfigured: true });

    const { order, firebaseId } = req.body as { order: Record<string, unknown>; firebaseId: string };
    if (await belgeSahipligi('orders', firebaseId, await C.reqCompanyId(req)) === 'yabanci') return res.status(404).json(YABANCI_BELGE);
    const t0 = Date.now();

    try {
      const lineItems = (order.lineItems || []) as Record<string, unknown>[];
      if (lineItems.length === 0) {
        return res.status(400).json({ success: false, error: 'Sipariş satırı bulunamadı.' });
      }

      // Gövde TEK KAYNAKTA: src/server/mikro/govdeSiparis.ts (siparisGovdesi) — Faz 3 3/n.
      // Alan adları, sıra ve Mikro sabitleri (sip_tip '0' = SATIŞ / C14 canlı doğrulama
      // notu dahil) orada; testi govdeSiparis.test.ts. Kapatılan sahte varsayılanlar:
      //   sip_b_fiyat  price||0        → fiyatsız satır 0 TL yazılıyordu
      //   sip_miktar   quantity||1     → miktarsız satır 1 adet
      //   sip_tutar    total || (0*1)  → iki uydurmanın çarpımı
      //   sip_vergi_pntr sabit 4       → artık kalemin KDV oranından TERS arama (VergiListesiV2)
      //   sip_depono   sabit 1         → 2026-09-05: depo 1 = HAVALİMANI, stok depo 2'de
      // ve `new Date(Timestamp)` → "NaN.NaN.NaN" tarihi. Bilinmeyen alan artık
      // MikroGovdeHatasi fırlatır → aşağıdaki catch 400 döner, mikroPost HİÇ çağrılmaz.
      //
      // `mikroVergiOranlari()` bir AĞ çağrısıdır ve bilerek try içindedir: okunamazsa BOŞ
      // Map döner ve gövde kurucu "vergi işaretçisi bilinmiyor (Mikro vergi tablosu
      // okunamadı — VergiListesiV2)" ile 400 verir — sessizce 4 (=%20) yazmaz.
      const vergiTablosu = await mikroVergiOranlari();
      const { satirlar, govde } = siparisGovdesi(order, { vergiTablosu });

      // inMikro: V17 evrak kalıbı — payload (evraklar) Mikro objesi İÇİNDE gider.
      // `govde.evraklar[0].satirlar === satirlar` (modül testiyle kilitli) — aşağıdaki
      // ayna çağrısı aynı diziyi yazar.
      const { ok, data, status } = await mikroPost('SiparisKaydetV2', govde, true, MIKRO_YAZIM_SECENEGI);

      const duration = Date.now() - t0;
      const envelope = (data as Record<string, unknown>)?.result as Record<string, unknown>[] | undefined;
      const r0 = envelope?.[0] as Record<string, unknown> | undefined;
      const success = ok && !!r0 && !r0.IsError; // r0 YOKSA basari DEGIL: result anahtarsiz 200 (stub/"Api Server Error") eskiden basari sayiliyordu (C13)
      const md = (r0?.Data ?? r0?.data ?? {}) as Record<string, unknown>;
      // Numara METNE normalize edilir (sayısal Mikro yanıtı sessizce düşmesin): src/server/mikro/belgeNo.ts
      const mikroEvrakNo = belgeNoMetni(md?.evrakNo, md?.EvrakNo, md?.id);
      const errorMsg = success ? null : yazimHataMetni(ok, status, data);   // stub → «OLABİLİR» iletisi (K0a)

      await C.writeSyncLog('SiparisKaydetV2', 'order', firebaseId, success, mikroEvrakNo, errorMsg, duration, C.reqActor(req));
      if (success) void mirrorMikroInsert('mikro_siparisler', satirlar as unknown as Record<string, unknown>[], SIP_COLS);

      if (C.getAdminDb() && firebaseId && success) {
        await C.getAdminDb().collection('orders').doc(firebaseId).update({
          mikroEvrakNo,
          mikroSynced:   true,
          mikroSyncedAt: pgServerTimestamp(),
        });
      }

      res.json({ success, mikroEvrakNo, error: errorMsg, data, duration });
    } catch (err) {
      const duration = Date.now() - t0;
      const errorMsg = err instanceof Error ? err.message : String(err);
      await C.writeSyncLog('SiparisKaydetV2', 'order', firebaseId || 'unknown', false, null, errorMsg, duration, C.reqActor(req));
      if (mikroGovdeHatasiMi(err)) {   // gövde kurulamadı → Mikro'ya HİÇ gidilmedi: veri eksik, sunucu arızası değil
        // 500 "sunucu bozuk, tekrar dene" demek olurdu; burada eksik olan SİPARİŞTİR ve
        // kullanıcı alanı doldurmadan tekrar denemenin anlamı yok. İstemci
        // (mikroService.syncOrderToMikro → App.tsx syncOrderWithCari) `error` metnini toast'ta gösterir.
        console.warn('Mikro SiparisKaydetV2 gövdesi kurulamadı:', errorMsg);
        return res.status(400).json({ success: false, error: errorMsg });
      }
      console.error('Mikro SiparisKaydetV2 hatası:', err);
      res.status(500).json({ success: false, error: errorMsg });
    }
  });






  const { mikroSqlImportCalistir, SQL_IMPORT_TANIMLARI } = sqlImportRoutes(app, C, ortak);












  taniRoutes(app, C, ortak);






  /** GİB / alıcı durumu taraması — gece cron'u ve `POST /api/mikro/import/gib-durum` AYNI gövdeyi koşar (mikro/gibDurumTarama.ts,
   *  kural lib/gibDurum.ts). Yalnız kiracının kendi `mikroFaturalar` dokümanlarını okur ve yalnız `gibDurum` + `gibRed` yazar;
   *  `update` var olmayan dokümanı diriltmez (pgShim). Mikro'ya YAZMAZ (durum sorgusu salt okuma). */
  async function gibDurumTaramasi(companyId: string, butceMs: number, actor: { uid: string; email: string }, denetimKiracisi?: string) {
    const t0 = Date.now();
    const faturalar = (await C.loadCompanyDocs('mikroFaturalar', companyId)) as unknown as TaramaFaturasi[];
    const s = await gibDurumTara({
      faturalar, simdi: () => Date.now(), butceMs,
      sorgula: (ettn, eBelgeTipi, ms) => eBelgeDurumSorgulama({ EBelge: { EFaturaTipi: 0, EBelgeTipi: eBelgeTipi, UUID: ettn } }, { zamanAsimiMs: ms }),
      yaz: async (id, alanlar) => { await C.getAdminDb().collection('mikroFaturalar').doc(id).update(alanlar); },
    });
    let not = taramaNotu(s);
    // Red durumu DEĞİŞTİYSE ya da koleksiyonda reddedilmiş fatura VARSA MF siparişleri eşlenir (faturadan-sipariş'in iptal eşlemesiyle
    // AYNI gövde): gece taraması bayrağı yazıp siparişi 'Teslim edildi' bırakırsa sipariş tabanlı ciro, "Faturadan Sipariş Türet" elle
    // koşulana kadar reddedilen faturayı saymaya devam ederdi (şartname kapısı 2026-10-02). Tetik OLAYA değil DURUMA bağlı (inceleme
    // 2026-10-02): eşleme reddin ilk görüldüğü koşuda atlanır / hata alırsa, fatura 'kesin' olduğu için bir daha aday olmaz ve olay
    // bir daha doğmazdı. `mfIptalEsle` idempotent (işaretli siparişe ikinci yazım yok). Yönü okunamayan fatura varsa eşleme ATLANIR
    // (belirsiz koruması — aynı kural). Kalıcı uyarılar (belirsiz başlık, Cetpa siparişli red) her gece nota YIĞILMAZ: ek not yalnız
    // red değiştiğinde ya da bir sipariş gerçekten değiştiğinde yazılır.
    const degisti = s.yeniRed > 0 || s.redKalkti > 0;
    if (degisti || faturalar.some(f => gibReddedildi(f))) {
      try {
        const guncel = await C.loadCompanyDocs('mikroFaturalar', companyId);
        if (guncel.some(f => faturaYonu(f as Record<string, unknown>) === null)) { if (degisti) not += ' · sipariş eşlemesi ATLANDI (yönü okunamayan fatura var)'; }
        else {
          const iptal = await mfIptalEsle(companyId, guncel as Record<string, unknown>[], await C.loadCompanyDocs('orders', companyId), false);
          const ek = iptalNotlari(iptal);
          if (ek.length && (degisti || iptal.iptalEdilen > 0 || iptal.iptalGeriAlinan > 0 || (iptal.kaynaksizIsaret !== null && iptal.kaynaksizIsaret.kaldirilan > 0))) not += ` · ${ek.join(' · ')}`;
        }
      } catch (e) { not += ` · ⚠ sipariş eşlemesi başarısız: ${e instanceof Error ? e.message : String(e)}`; }
    }
    // Hiç yanıt alınamadıysa (aday var, hepsi hata) koşu BAŞARISIZ yazılır — Senkronizasyon Geçmişi yeşil görünmesin.
    const basarisiz = s.aday > 0 && s.soruldu === 0 && s.hata > 0;
    // `denetimKiracisi` YALNIZ gece çağrısında verilir (YY-1.2 K4): sistem aktörünün kullanıcı belgesi yok, denetim satırı `'system'`
    // kiracısına düşüp hedef kiracının Denetim Kaydı'nda görünmüyordu. Elle uçta çağrı biçimi DEĞİŞMEZ.
    if (denetimKiracisi) await C.writeSyncLog('EBelgeDurumSorgulamaV2', 'mikroFaturalar', `GİB durum taraması: ${not}`, !basarisiz, null, basarisiz ? s.ilkHata : null, Date.now() - t0, actor, undefined, { denetimKiracisi });
    else await C.writeSyncLog('EBelgeDurumSorgulamaV2', 'mikroFaturalar', `GİB durum taraması: ${not}`, !basarisiz, null, basarisiz ? s.ilkHata : null, Date.now() - t0, actor);
    return { s, not, basarisiz };
  }
  /** Tarama + e-Belge durum belgesinin `durumSorgu` bloğu (şartname «e-belge gece» EG4, 08.12.2026): Pano E-Belge kartı ve e-Belge
   *  Merkezi rozeti bu bloğu okur (eskiden elle tıklanan `settings/gib.connected`). TEK yerde, gece ve elle uç için AYNI ölçüt:
   *    • Mikro en az bir belgeye durum döndü (`soruldu > 0`) → başarılı (kısmi hata ve kalan sayısı notta);
   *    • aday var, hiçbiri yanıt almadı (`basarisiz`: syncLog ile aynı ölçüt) → başarısız;
   *    • ikisi de değilse (aday yok) blok YAZILMAZ: sorgu yapılmadan «GİB bağlı» denmez, önceki kayıt kendi zamanıyla kalır;
   *    • istisna → başarısız yazılır, istisna çağırana AYNEN ulaşır (gece adımının ve ucun `catch` davranışı değişmez). */
  async function gibDurumCalistir(companyId: string, butceMs: number, actor: { uid: string; email: string }, denetimKiracisi?: string) {
    try {
      const r = await gibDurumTaramasi(companyId, butceMs, actor, denetimKiracisi);
      if (r.s.soruldu > 0) await eBelgeDurumYaz(companyId, 'durumSorgu', true, r.not);
      else if (r.basarisiz) await eBelgeDurumYaz(companyId, 'durumSorgu', false, r.not);
      return r;
    } catch (e) {
      await eBelgeDurumYaz(companyId, 'durumSorgu', false, (e instanceof Error ? e.message : String(e)).slice(0, 200));
      throw e;
    }
  }

  /** POST /api/mikro/import/gib-durum — satış e-belgelerinin GİB / alıcı durumunu şimdi sorgula (Entegrasyon ekranı düğmesi).
   *  Senkron: bütçe 90 sn (IIS/ARR ~120 sn); yetmezse `note` kaç belgenin kaldığını söyler, yeniden basılır (sorulanlar yazıldı).
   *  KAPI = eşdeğer işlemin kapısı (fatura-listesi importu): MFA + `mikroFaturalar` YAZMA rolü + hız sınırı + bakım kilidi.
   *  Arka plan importu koşarken 409: pgShim'de merge/update atomik değil (oku → tüm JSON'u geri yaz) — tarama ile fatura-listesi
   *  aynı dokümana eşzamanlı yazarsa biri ötekinin alanlarını (gibRed ya da cha_*) ezerdi. Aynı anda ikinci tarama da 409. */
  let gibTaramasiKosuyor = false;
  app.post('/api/mikro/import/gib-durum', C.requireAuth, C.requireMfaVerified, C.requireCollectionAccess('mikroFaturalar', 'write'), C.mikroLimiter, async (req: Request, res: Response) => {
    if (!(await getMikroCreds())) return res.status(503).json({ success: false, notConfigured: true });
    { const kilit = await yaziciyiIstegeBagla(C.getPgPool?.(), `mikro-import:gib-durum:${Date.now().toString(36)}`, res); if (kilit) return res.status(423).json({ success: false, error: `Bakım kilidi: ${kilit.aciklama} (${kilit.baslangic}) — veri bakımı bitince tekrar deneyin.` }); }
    const kosan = arkaPlanIsiKosan();
    if (kosan || gibTaramasiKosuyor) {
      return res.status(409).json({ success: false, error: kosan ? `Şu an bir Mikro importu çalışıyor (${kosan}) — bitince tekrar deneyin.` : 'GİB durum taraması zaten çalışıyor.' });
    }
    gibTaramasiKosuyor = true;
    const t0 = Date.now();
    try {
      const cid = await C.reqCompanyId(req);
      const { s, not, basarisiz } = await gibDurumCalistir(cid, 90_000, C.reqActor(req));
      await C.writeAuditLog(C.reqActor(req), 'GİB Durum Taraması', not);
      // Hiç yanıt alınamadıysa BAŞARILI denmez (inceleme 2026-10-02: kart yeşil "0 kayıt" basıyor, Tümünü Çek adımı "tamam" sayıyordu).
      // HTTP 200 kalır: 5xx, IIS/ARR hata sayfasına dönüşüp istemcinin `r.json()`'unu patlatabilir; istemci `success`'e bakar.
      if (basarisiz) return res.json({ success: false, error: `GİB durumları sorgulanamadı — ${not}`, total: 0, kalan: s.kalan, hata: s.hata });
      // `eksik`: tarama yarım (süre doldu / bazı sorgular düştü) — sorulanlar yazıldı ama adım "tamam" DEĞİL.
      res.json({ success: true, eksik: s.kalan > 0 || s.hata > 0, total: s.soruldu, note: not, red: s.red, yeniRed: s.yeniRed, kalan: s.kalan, hata: s.hata, duration: Date.now() - t0 });
    } catch (err) {
      console.error('[mikro/import/gib-durum]', err);
      res.status(500).json({ success: false, error: 'GİB durumları sorgulanamadı.' });
    } finally { gibTaramasiKosuyor = false; }
  });













  // ── Gece SQL senkronu (MIKRO_CRON_SYNC=true ise) ─────────────────────────
  // Kullanıcı her seferinde Ayarlar > ERP Hub'a girip tek tek düğmeye basmak
  // zorunda kalmasın diye (2026-07-31 talebi). Login tetiklemesi YERİNE cron:
  // login'de çalıştırmak her kullanıcı girişinde tüm veriyi yeniden çeker,
  // birkaç kişi aynı anda girince Mikro'ya kat kat yük biner ve kullanıcı
  // bekler. Mikro tek servis ve eşzamanlı yükte çöktüğü biliniyor.
  //
  // Adımlar SIRAYLA koşar (paralel değil, aynı gerekçe). Bir adım patlarsa
  // durmaz; her adım syncLog'a kendi sonucunu yazar.
  if (etkinMi('gece-mikro')) {
    const sqlSenkronHedefTenant = async (): Promise<string> => {
      if (process.env.MIKRO_CRON_COMPANY_ID) return process.env.MIKRO_CRON_COMPANY_ID;
      if (!C.getAdminDb()) return '';
      const snap = await C.getAdminDb().collection('users').get();
      // Kiracı kümesi `serverTenantId` (server.ts) ve `cronCompanyId` (crons.ts) ile AYNI saf yardımcıdan
      // (kiraciOrtami.rolluKiracilar; 2026-10-11, şartname «dış rol kapanışı» D12): yalnız rolü `APP_ROLES` üyesi olan `users`
      // belgeleri sayılır. Bu ÜÇÜNCÜ kopyaydı ve her belgeyi sayıyordu — giriş ekranından hesap açan yabancının rolsüz belgesi
      // ikinci kiracı sayılıp gece SQL senkronunu «hedef kiracı belirsiz» diye atlatıyordu (öbür iki kopya düzeltilmiş, bu kalmıştı).
      const kiracilar = rolluKiracilar(snap.docs.map((d: { data: () => Record<string, unknown>; id: string }) => ({ id: d.id, veri: d.data() })));
      if (kiracilar.length === 1) return kiracilar[0];
      console.error(`Mikro SQL senkron: ${kiracilar.length} tenant var ve MIKRO_CRON_COMPANY_ID tanımsız → atlandı.`);
      return '';
    };

    // Gece penceresi TANIM BAŞINA (K-B, 2026-09-24): `gecePenceresi:'tam'` → tüm geçmiş; yoksa son
    // GECE_PENCERESI_GUN gün. 90 = POLİTİKA (tam geçmişi her gece yeniden çekmek gereksiz yük; ilk dolum
    // elle ERP Hub'dan, cron tazeler), ölçüm değil. Tarih kolonu olmayan 8 tanımda etkisiz.
    const GECE_PENCERESI_GUN = 90;
    /** Gece e-belge çekiminin ORTAK süre bütçesi (üç çekim birlikte; şartname «e-belge gece» EG6). Emsal: GİB taraması 10 dk. */
    const EBELGE_GECE_BUTCE_MS = 10 * 60_000;
    const geceIlkTarih = (pencere: SqlImportOpts['gecePenceresi']): string =>
      pencere === 'tam'
        ? '2000-01-01'
        : new Date(Date.now() - (pencere ? pencere.gun : GECE_PENCERESI_GUN) * 864e5).toISOString().slice(0, 10);

    // 03:20 İstanbul (zamanla.ts). Yedek görevi 03:30 SUNUCU-yerel saattedir;
    // sunucu dilimi düzeltilene kadar ikisi arasında sıra ilişkisi yoktur.
    // CRON ÇAĞRI DESENİ DEĞİŞMEZ: SQL_IMPORT_TANIMLARI → mikroSqlImportCalistir DOĞRUDAN; arka plan
    // yardımcısına (arkaPlanIsiBaslat) BAĞLANMAZ, kilit ALMAZ, `ilerle` geçmez (parite testi d). Bu kural YALNIZ SQL tanımları
    // içindir. Ardından gelen beş adım YAZICIDIR ve bakım kilidine uyar (şartname «Mikro bağlantı A», 2026-11-05; «Mikro bağlantı
    // B» BH17; «e-belge gece» EG6, 08.12.2026): cari bakiye (`yaziciOlarakCalistir`), banka / kasa bakiyesi (aynı), faturadan sipariş
    // (aynı), e-belge çekimi (aynı) ve SON adım stok miktarı (arka plan işi; kilit + yazıcı kaydı `arkaPlanIsiBaslat`'ta). SIRA: SQL
    // döngüsü → cari bakiye → banka / kasa bakiyesi → GİB taraması → faturadan sipariş → e-belge çekimi → stok miktarı.
    // BİLİNÇLİ FARK (S5/K-A ortak gövde, 2026-09-25): sayfa sorgusu + iptal süpürgesi listeZamanAsimiMs()
    // kullanır → burada da sayfa zaman aşımı 30 sn → 120 sn (env ile en çok 600 sn). SQL yolunda devre
    // kesici YOK (yalnız stok/cari adaptif sayfalamada): Mikro bağlantıyı kabul edip yanıt vermezse her
    // tanım bir zaman aşımıyla düşer → 12 × 120 sn ≈ 24 dk (HEAD ≈ 6 dk; 600 sn'de ≈ 2 saat). Veri kaybı yok
    // (tanım syncLog'a false yazar, sıradakine geçer); kilit almadığı için bu sürede elle başlatılan arka
    // plan işi de aynı asılı servise gider. Değer parite testi (d)'de kilitli.
    // YY-1.2 K3: gövdenin TAMAMI koşturucudadır (`isKosturucu.ts`); iki erken dönüş artık `atlandi` satırı bırakır. `adim` / `dusen`
    // sayaçları yedi adımı sayar (SQL döngüsü, cari bakiye, banka / kasa, GİB, faturadan sipariş, e-belge, stok miktarı); adım bazlı
    // syncLog satırları DEĞİŞMEDİ.
    zamanla('20 3 * * *', kosturucu('gece-mikro', async (): Promise<GovdeDonusu> => {
      const companyId = await sqlSenkronHedefTenant();
      if (!companyId) return { sonuc: 'atlandi', neden: 'kiraci-belirsiz' };
      if (!(await getMikroCreds())) { console.warn('Mikro SQL senkron: kimlik yok, atlandı.'); return { sonuc: 'atlandi', neden: 'mikro-kimligi-yok', kiraci: companyId }; }
      let adim = 0, dusen = 0, gibDustu = 0;
      const adimSay = (basarili: boolean): void => { adim++; if (!basarili) dusen++; };
      const actor = { uid: 'system', email: '' };
      // Yazıcı adımlarının (cari bakiye, banka / kasa bakiyesi, faturadan sipariş, stok miktarı) ORTAK günlüğü: adıma ulaşan her koşuda TAM BİR sistem
      // syncLog satırı; denetim satırı da TEK (writeSyncLog'un içindeki) ve HEDEF KİRACIYA yazılır (`'system'` kiracısı yok).
      // Günlük yazılamazsa adım düşmez, yalnız uyarı basılır.
      const GECE_ADIMI = 'gece senkronu';
      const geceKilitMetni = (k: { aciklama: string }) => `bakım kilidi: ${k.aciklama}`;
      type GeceSatiri = { ozet: string; basarili: boolean; hata: string | null };
      const geceGunlugu = async (islem: string, hedef: string, etiket: string, satir: GeceSatiri, t: number): Promise<void> => {
        if (satir.basarili) console.log(`  ${etiket}: ${satir.ozet}`);
        else console.warn(`  ${etiket}: ${satir.hata}`);
        try {
          await C.writeSyncLog(islem, hedef, satir.ozet, satir.basarili, null, satir.hata, Date.now() - t, actor,
            undefined, { denetimKiracisi: companyId });
        } catch (e) { console.warn(`  ${etiket} günlüğü yazılamadı:`, e instanceof Error ? e.message : String(e)); }
      };
      // Üst sınır YOK (son = null): eski `mikroBugun()` sınırı ileri tarihli kaydı (30.09.2026 LUCA
      // satırı) düşürüyordu; `tarihKosulu` `>=` üretir.
      const son = null;
      console.log(`Mikro SQL senkron başlıyor (pencere tanım başına: 'tam' | ${GECE_PENCERESI_GUN} gün, üst sınır yok, ${SQL_IMPORT_TANIMLARI.length} adım)`);
      let ok = 0, hata = 0;
      for (const opts of SQL_IMPORT_TANIMLARI) {
        const ilk = geceIlkTarih(opts.gecePenceresi);
        try {
          const r = await mikroSqlImportCalistir(opts, companyId, ilk, son, actor);
          if (r.ok) { ok++; console.log(`  ${opts.label}: ${r.total} kayıt`); }
          else { hata++; console.warn(`  ${opts.label}: ${r.error}`); }
        } catch (e) { hata++; console.warn(`  ${opts.label} istisna:`, e instanceof Error ? e.message : String(e)); }
      }
      console.log(`Mikro SQL senkron bitti: ${ok} başarılı, ${hata} hatalı`);
      adimSay(hata === 0);
      // CARİ BAKİYE (şartname «Mikro bağlantı A» A3 / AH6 / AH12, 2026-11-05). `cariBalances` + `leads.bakiye` yalnız elle «Bakiye
      // Çek» düğmesiyle tazeleniyordu (canlı son yazım 17.10.2026; Risk, Muhasebe AR/AP, Alacak Toplam 19 günlük bakiye
      // gösteriyordu). SIRA: SQL tanımlarından SONRA (cari hareket aynası taze), GİB taramasından ÖNCE; ayrı try. Mikro'dan yalnız
      // OKUMA (SqlVeriOkuV2 SELECT); yazım Cetpa önbelleğine. Elle uçla AYNI işlev (`bakiyeCekCalistir`), AYNI kiracı. GÜNLÜK:
      // `tamam` satırını işlev KENDİ yazar (hedef kiracı, ayrı denetim satırı YOK); öteki her sonuç burada TEK satıra çevrilir:
      // okuma hatası / bakım kilidi / saatlik senkron koşuyor / istisna → başarısız; Mikro satır döndürmedi → başarılı «satır yok;
      // bakiye yazılmadı».
      // SAATLİK SENKRON KAPISI (inceleme MBS #1, 2026-11-05): bakiye ve stok adımlarının ORTAK yardımcısı. Saatlik iş `leads`'e
      // `batch.update`, bakiye adımı `batch.set(merge)` ile yazar; pgShim ikisini de kilitsiz SELECT + bütün belge yazımıyla yapar
      // (aynı belgeye eşzamanlı iki yazıcıdan biri alan kaybeder). PG havuzu yoksa kapı yok (`yaziciOlarakCalistir` paritesi);
      // `'mikro-cron:…'` önekli gece adımı kayıtları kapıya girmez (ad TAM `'mikro-cron'`).
      const saatlikKosuyor = async (): Promise<boolean> => {
        const havuz = C.getPgPool?.() ?? null;
        return havuz !== null && (await aktifYazicilar(havuz, Date.now())).some(y => y.ad === 'mikro-cron');
      };
      {
        const tB = Date.now();
        let satir: GeceSatiri | null = null;
        try {
          // ÖNCE KAYDOL, SONRA BAK: kapı yazıcı kaydından SONRA, geri çağrının içinde (stok adımındaki MBA1 #2 kalıbı). Saatlik
          // taraf da kendi kaydından sonra `'mikro-cron:pull-bakiye'` kaydına bakar (crons.ts): ikisinden biri ötekini görür.
          const y = await yaziciOlarakCalistir(C.getPgPool?.() ?? null, 'mikro-cron:pull-bakiye',
            async () => ((await saatlikKosuyor()) ? null : bakiyeCekCalistir(companyId, actor, { denetimKiracisi: companyId })));
          if ('kilit' in y) satir = { ozet: GECE_ADIMI, basarili: false, hata: geceKilitMetni(y.kilit) };
          else if (y.sonuc === null) satir = { ozet: GECE_ADIMI, basarili: false, hata: 'atlandı: saatlik senkron koşuyor' };
          else if (y.sonuc.tur === 'okumaHatasi') satir = { ozet: GECE_ADIMI, basarili: false, hata: y.sonuc.mesaj };
          else if (y.sonuc.tur === 'bos') satir = { ozet: 'satır yok; bakiye yazılmadı', basarili: true, hata: null };
          else console.log(`  Cari bakiye: ${y.sonuc.updated} cari güncellendi`);
        } catch (e) {
          satir = { ozet: GECE_ADIMI, basarili: false, hata: e instanceof Error ? e.message : String(e) };
        }
        if (satir) await geceGunlugu('SQL:CARI_HESAP_HAREKETLERI', 'cariBalances', 'Cari bakiye', satir, tB);
        adimSay(satir === null || satir.basarili);
      }
      // BANKA / KASA BAKİYESİ (şartname «Mikro bağlantı B» B1 § 3.4–3.5 + BH2 / BH7 / BH17 / BH20, 05.11.2026). Kullanıcı kararı:
      // bakiye «Mikro'dan, her gece»; bugünkü ₺0 «—» olur. SIRA (A + B tek liste): SQL döngüsü (banka / kasa importu `mikroKod`
      // yazar) → cari bakiye → BU ADIM → GİB → faturadan sipariş → stok miktarı. YAZICIDIR: bakım kilidine uyar (kilit varsa geçiş de
      // yapılmaz). İLK YAYINDA YALNIZ 0 → null GEÇİŞİ koşar (doğrudan SQL, kiracılı, idempotent, elle değer korunur; ayrıntı
      // server/mikro/bankaKasaBakiye); Mikro'ya istek YOK. Hareketlerden bakiye hesabı Ö-B1 ölçüsü canlıda alındıktan ve kullanıcı
      // Mikro'ya açılış fişini girdikten sonra (B1-b) bu adıma eklenir. GÜNLÜK: adıma ulaşan her koşuda TAM BİR sistem satırı.
      {
        const tK = Date.now();
        let satir: GeceSatiri;
        try {
          const havuz = C.getPgPool?.() ?? null;
          const y = await yaziciOlarakCalistir(havuz, BANKA_KASA_YAZICI,
            () => bankaKasaGecisiCalistir(havuz, companyId, (coll, id, data) => C.broadcastDocChange(coll, 'set', id, data)));
          if ('kilit' in y) satir = { ozet: GECE_ADIMI, basarili: false, hata: geceKilitMetni(y.kilit) };
          else if (y.sonuc.tur === 'havuzYok') satir = { ozet: GECE_ADIMI, basarili: false, hata: 'PG havuzu yok: 0 → null geçişi yapılmadı' };
          else satir = { ozet: bankaKasaGecisNotu(y.sonuc.hesaplar), basarili: true, hata: null };
        } catch (e) {
          satir = { ozet: GECE_ADIMI, basarili: false, hata: e instanceof Error ? e.message : String(e) };
        }
        await geceGunlugu(BANKA_KASA_ISLEM, 'bankAccounts', 'Banka / kasa bakiyesi', satir, tK);
        adimSay(satir.basarili);
      }
      // GİB / alıcı durumu taraması — fatura-listesi İNDİKTEN SONRA (yeni faturalar aday olsun). Alıcının reddettiği e-Fatura
      // Mikro'da iptal bayrağı taşımaz (389, ölçüm 2026-10-02); durum yalnız buradan öğrenilir. Bütçe 10 dk: ilk dolum ~400
      // belge × ~0,4 sn; sonraki geceler yalnız son 45 günün kesinleşmemişleri.
      try {
        // `denetimKiracisi`: gece satırı hedef kiracının denetim kaydına düşer (YY-1.2 K4; elle uç vermez).
        const { not, basarisiz } = await gibDurumCalistir(companyId, 10 * 60_000, actor, companyId);
        console.log(`  GİB durum taraması: ${not}`);
        // Aday var, hiçbiri yanıt almadı: günlük satırı zaten başarısız; koşu kaydı da aynı ölçütü kullanır (D1-a).
        adimSay(!basarisiz);
        if (basarisiz) gibDustu = 1;
      } catch (e) { console.warn('  GİB durum taraması istisna:', e instanceof Error ? e.message : String(e)); adimSay(false); gibDustu = 1; }
      // FATURADAN SİPARİŞ TÜRETME (şartname «fatura gövde + gece MF» G3 / G3a, § 3; 2026-10-18). Kullanıcı: «son evrak 16.10
      // görünüyor, otomatik olarak çalışmıyor demekki cron» — MF siparişleri yalnız panelin «Faturadan Sipariş Türet» / «Tümünü
      // Çek»iyle oluşuyordu. SIRA: 13 SQL tanımının (fatura aynası, iptal faturaları, stok hareketleri — kalemler
      // `inventoryMovements`'tan) VE GİB taramasının (alıcının reddettiği faturaya hiç sipariş türetilmez) ARDINDAN, ayrı try.
      // Önkoşul / atlama kuralı YOK: varsayılan mod boş kalemi ertesi koşuda doldurur. Panel ucuyla AYNI işlev, AYNI kiracı
      // (yukarıda çözülen `companyId`), sistem aktörü; `kalemYenile` VERİLMEZ (kalem yenileme yalnız elle önizle → uygula).
      // BAKIM KİLİDİ: kilide bakan beş adımdan biri (cari bakiye, banka / kasa bakiyesi, faturadan sipariş, e-belge çekimi, stok
      // miktarı; 13 tanım ve GİB taraması bakmıyor).
      // GÜNLÜK: adıma ulaşan her koşuda TAM BİR sistem syncLog satırı — tamam → true; satış faturası yok → true (yönsüz > 0 ise
      // false), nedeni metinde; bakım kilidi → false «bakım kilidi: …»; istisna → false, hata metni. Denetim satırı da TEK
      // (writeSyncLog'un içindeki) ve HEDEF KİRACIYA yazılır — ucun ayrı denetimi gecede yazılmaz, `'system'` kiracısı yok.
      {
        const t1 = Date.now();
        let satir: GeceSatiri;
        try {
          const y = await yaziciOlarakCalistir(C.getPgPool?.() ?? null, 'mikro-cron:faturadan-siparis',
            () => faturadanSiparisCalistir(companyId, {}));
          if ('kilit' in y) satir = { ozet: GECE_ADIMI, basarili: false, hata: geceKilitMetni(y.kilit) };
          else if (y.sonuc.tur === 'tamam') satir = { ozet: y.sonuc.denetimOzeti, basarili: true, hata: null };
          else if (y.sonuc.tur === 'faturaYok') {
            const metin = `${y.sonuc.message}${y.sonuc.note ? ` — ${y.sonuc.note}` : ''}`;
            satir = y.sonuc.yonsuz > 0 ? { ozet: metin, basarili: false, hata: metin } : { ozet: metin, basarili: true, hata: null };
          } else satir = { ozet: GECE_ADIMI, basarili: false, hata: 'önizleme sonucu beklenmiyordu — gece kalem yenilemesi koşmaz' };
        } catch (e) {
          satir = { ozet: GECE_ADIMI, basarili: false, hata: e instanceof Error ? e.message : String(e) };
        }
        await geceGunlugu('faturadan-siparis', 'orders', 'Faturadan sipariş', satir, t1);
        adimSay(satir.basarili);
      }
      // E-BELGE ÇEKİMİ (şartname «e-belge gece» EG6, 08.12.2026; kullanıcı 20.11.2026: «e-Belge Merkezi her gece çeksin: çek»).
      // e-Belge Merkezi'nin çekme düğmeleriyle AYNI işlevler (`eBelgeGelenCek`, `eBelgeIrsaliyeCek`), AYNI kiracı. SIRA: faturadan
      // siparişten SONRA (GİB taraması → faturadan sipariş zincirine araya iş girmez), stok miktarından ÖNCE (stok SON adım kalır).
      // YAZICIDIR: bakım kilidine uyar. Pencere: son 90 gün → bugün. Üç çekim sırayla (gelen e-fatura; e-irsaliye giden; e-irsaliye
      // gelen); biri düşerse ötekiler yine koşar. SÜRE BÜTÇESİ: üçü ORTAK 10 dk (emsal GİB taraması); dolunca süren çekim hiçbir
      // belge yazmadan düşer, başlamamış çekim Mikro'ya istek ATMAZ. Bütçesiz üst sınır 3 × 50 sayfa × 30 sn = 75 dk olurdu ve stok
      // adımı 04:00 saatlik senkronuna çarpardı. Mikro'dan yalnız OKUMA.
      // GÜNLÜK: adıma ulaşan her koşuda TAM İKİ sistem satırı: `GelenFaturalarV2` ve `EIrsaliyeListesiV2` (hedef `eBelgeler`). Özet
      // «N kayıt» ile başlar (açılış tanısının `kayit` deseni). e-İrsaliye satırı TEKTİR: iki yön de tamam → başarılı; en az biri
      // düştü → başarısız, hata yalnız düşen yönleri sayar, özet tamamlanan yönün yazdığını taşır («yarım liste yazılmaz» çekim
      // başınadır). Durum blokları (kart / rozet) çekim işlevinin içinde, yön başına ayrı yazılır.
      // BİLİNEN (ölçü 08.12.2026): Mikro `GelenFaturalarV2`'yi kendi hatasıyla reddediyor; gelen satırı Mikro tarafı düzelene kadar
      // her gece başarısız yazılır. Bilerek: durum gerçeği gösterir, Mikro düzelince kod değişmeden çalışır.
      {
        const tE = Date.now();
        const hataMetni = (e: unknown): string => (e instanceof Error ? e.message : String(e));
        type GeceCekimi = EBelgeCekimSonucu | { tur: 'kosmadi'; mesaj: string };
        let gelen: GeceCekimi, irsGiden: GeceCekimi, irsGelen: GeceCekimi;
        try {
          const y = await yaziciOlarakCalistir(C.getPgPool?.() ?? null, 'mikro-cron:ebelge', async () => {
            const ilkTarih = geceIlkTarih(undefined);
            const sonTarih = mikroBugun();
            const sonZaman = Date.now() + EBELGE_GECE_BUTCE_MS;
            const kos = async (is: () => Promise<EBelgeCekimSonucu>): Promise<GeceCekimi> => {
              try { return await is(); } catch (e) { return { tur: 'mikroHata', mesaj: hataMetni(e) }; }
            };
            return {
              g: await kos(() => eBelgeGelenCek(companyId, ilkTarih, sonTarih, '', sonZaman)),
              ig: await kos(() => eBelgeIrsaliyeCek(companyId, ilkTarih, sonTarih, 'giden', sonZaman)),
              il: await kos(() => eBelgeIrsaliyeCek(companyId, ilkTarih, sonTarih, 'gelen', sonZaman)),
            };
          });
          if ('kilit' in y) { const k: GeceCekimi = { tur: 'kosmadi', mesaj: geceKilitMetni(y.kilit) }; gelen = k; irsGiden = k; irsGelen = k; }
          else { gelen = y.sonuc.g; irsGiden = y.sonuc.ig; irsGelen = y.sonuc.il; }
        } catch (e) {
          const k: GeceCekimi = { tur: 'kosmadi', mesaj: hataMetni(e) }; gelen = k; irsGiden = k; irsGelen = k;
        }
        const notEki = (s: GeceCekimi): string => (s.tur === 'tamam' && s.not ? ` — ${s.not}` : '');
        await geceGunlugu('GelenFaturalarV2', 'eBelgeler', 'Gelen e-fatura',
          gelen.tur === 'tamam' ? { ozet: `${gelen.yazilan} kayıt${notEki(gelen)}`, basarili: true, hata: null } : { ozet: GECE_ADIMI, basarili: false, hata: gelen.mesaj }, tE);
        const yazG = irsGiden.tur === 'tamam' ? irsGiden.yazilan : null;
        const yazL = irsGelen.tur === 'tamam' ? irsGelen.yazilan : null;
        const parcalar = [yazG !== null ? `giden ${yazG}` : null, yazL !== null ? `gelen ${yazL}` : null].filter((x): x is string => !!x);
        const irsOzet = `${(yazG === null ? 0 : yazG) + (yazL === null ? 0 : yazL)} kayıt${parcalar.length ? ` (${parcalar.join(', ')})` : ''}${notEki(irsGiden)}${notEki(irsGelen)}`;
        const dusen = [irsGiden.tur !== 'tamam' ? `giden: ${irsGiden.mesaj}` : null, irsGelen.tur !== 'tamam' ? `gelen: ${irsGelen.mesaj}` : null].filter((x): x is string => !!x);
        // Adım hiç koşmadıysa (bakım kilidi / istisna) iki yönün nedeni aynıdır: özet «0 kayıt» DEĞİL adım adı, neden TEK kez yazılır.
        const irsSatiri: GeceSatiri = dusen.length === 0 ? { ozet: irsOzet, basarili: true, hata: null }
          : irsGiden.tur === 'kosmadi' && irsGelen.tur === 'kosmadi' ? { ozet: GECE_ADIMI, basarili: false, hata: irsGiden.mesaj }
          : { ozet: irsOzet, basarili: false, hata: dusen.join(' · ') };
        await geceGunlugu('EIrsaliyeListesiV2', 'eBelgeler', 'e-İrsaliye', irsSatiri, tE);
        adimSay(gelen.tur === 'tamam' && irsSatiri.basarili);
      }
      // STOK MİKTAR / MALİYET: gecenin SON adımı (şartname «Mikro bağlantı A» A1 + AH1 / AH4, 2026-11-05). Eskiden ayrı 04:00
      // cron'uydu (crons.ts) ve `MIKRO_JUMP_SURUM < 17` bayrağıyla ilk satırda dönüyordu: canlıda sürüm 16 olduğu için 17.10'dan beri
      // hiç koşmadı (`warehouseItems` bayat). Elle uçla AYNI yoklama (`stokMiktarV17Var`) ve AYNI iş tanımı (`stokMiktarIsi`);
      // SIRALI: iş bitene kadar beklenir (`arkaPlanIsiBekle`, reject etmez). Ayrı saate konmadı: 03:20 bloğu uzayabilir ve
      // pgShim `set(merge)` / `update` kilitsiz SELECT + bütün belge yazımıdır, aynı `inventory` belgesine eşzamanlı iki yazıcıdan
      // biri alan kaybeder. KAPILAR (sırayla; koşmayan her dal TEK başarısız satır, tek eşleyici `geceIsBaslamadi`):
      //   1. saatlik kart senkronu (`'mikro-cron'` yazıcı kaydı) koşuyor → atlanır (havuz yoksa kapı yok: yaziciOlarakCalistir paritesi);
      //   2. koşan arka plan işi / bakım kilidi (`arkaPlanOnKontrol`);
      //   3. V17 yoklaması geçmedi;
      //   4. `arkaPlanIsiBaslat` başlatmadı (kısa devre ya da yazıcı kaydından sonra görülen kilit).
      // İş başlarsa bitiş satırını İŞİN KENDİSİ yazar (hedef kiracı; ayrı denetim satırı YOK, arkaPlanIsi `denetimKiracisi`).
      // Ters yön: saatlik geri çağrı arka plan işi koşarken o saati atlar (crons.ts). Mikro'dan yalnız OKUMA.
      {
        const tS = Date.now();
        const geceIsBaslamadi = (s: BaslatSonucu): string | null =>
          'kilit' in s ? geceKilitMetni(s.kilit) : s.started ? null : `atlandı: başka iş koşuyor (${s.job})`;
        let neden: string | null = null;
        try {
          if (await saatlikKosuyor()) {
            neden = 'atlandı: saatlik senkron koşuyor';
          } else {
            const onKontrol = await arkaPlanOnKontrol(arkaPlanDep(), { bakimKilidi: true });
            if (onKontrol) neden = geceIsBaslamadi(onKontrol);
            else if (!(await stokMiktarV17Var(companyId))) neden = 'V17 yoklaması geçmedi; stok miktarı çekilmedi';
            // V17 yoklaması ağ çağrısıdır: o arada saatlik senkron başlamış olabilir. `arkaPlanIsiBaslat`'tan HEMEN önce yeniden
            // bakılır (arada ağ çağrısı yok; başlatıcının rezervasyonu ilk await'ten önce). Saatlik taraf da kaydolduktan SONRA
            // arka plan işine bakar (crons.ts): pencere tek PG gidiş-dönüşüne iner (inceleme MBA1 #2, 2026-11-05).
            else if (await saatlikKosuyor()) neden = 'atlandı: saatlik senkron koşuyor';
            else {
              const sonuc = await arkaPlanIsiBaslat(arkaPlanDep(), stokMiktarIsi(companyId, actor, { denetimKiracisi: companyId }));
              if (sonuc.started) {
                await arkaPlanIsiBekle(sonuc.job);
                console.log('  Stok miktarı: iş bitti (sonuç syncLog GenelAmacliMaliyetListesiV2 satırında)');
              } else neden = geceIsBaslamadi(sonuc);
            }
          }
        } catch (e) {
          neden = e instanceof Error ? e.message : String(e);
        }
        if (neden !== null) await geceGunlugu('GenelAmacliMaliyetListesiV2', 'inventory', 'Stok miktarı', { ozet: GECE_ADIMI, basarili: false, hata: neden }, tS);
        adimSay(neden === null);
      }
      // Hiçbir adım başarılı olmadıysa koşu `hata` (Mikro tamamen erişilemez); yalnız bazı adımlar düştüyse `tamam` + `dusen` sayısı.
      const hicYok = adim > 0 && dusen === adim;
      return { sonuc: hicYok ? 'hata' : 'tamam', ...(hicYok ? { neden: 'adim-hatasi' as const } : {}), kiraci: companyId,
        ozet: { adim, dusen, ...(gibDustu ? { gibDustu } : {}) } };
    }));

    // ── Ayda bir TAM senkron (ayın 1'i, 02:00) ────────────────────────────
    // Gecelik koşu son 90 günü tazeliyor; onun dışında kalan eski kayıtlar
    // hiç güncellenmiyordu. Mikro kayıt SİLMEZ, `iptal=1` diye işaretler —
    // yani eski bir faturanın iptal edilmesi 90 günü geçtiyse bize hiç
    // yansımıyordu. Tam senkron bunu kapatır.
    //
    // 02:00 İstanbul: gecelik SQL senkronundan (03:20 İstanbul) ÖNCE biter. Yedek
    // görevi sunucu-yerel 03:30'dadır (yukarıdaki not), onunla sıra ilişkisi kurulmaz.
    // Ayda bir olduğu için yükü kabul edilebilir.
    zamanla('0 2 1 * *', kosturucu('aylik-tam-senkron', async (): Promise<GovdeDonusu> => {
      const companyId = await sqlSenkronHedefTenant();
      if (!companyId) return { sonuc: 'atlandi', neden: 'kiraci-belirsiz' };
      if (!(await getMikroCreds())) { console.warn('Mikro TAM senkron: kimlik yok, atlandı.'); return { sonuc: 'atlandi', neden: 'mikro-kimligi-yok', kiraci: companyId }; }
      const actor = { uid: 'system', email: '' };
      const son = null;           // üst sınır yok (gece cron ile aynı gerekçe)
      const ilk = '2000-01-01';   // tüm geçmiş
      console.log(`Mikro TAM senkron başlıyor (${ilk} → sınırsız, ${SQL_IMPORT_TANIMLARI.length} adım)`);
      let ok = 0, hata = 0, tavan = 0;
      for (const opts of SQL_IMPORT_TANIMLARI) {
        try {
          const r = await mikroSqlImportCalistir(opts, companyId, ilk, son, actor);
          if (r.ok) { ok++; if (r.truncated) tavan++; console.log(`  ${opts.label}: ${r.total} kayıt${r.truncated ? ' (TAVANA ÇARPTI)' : ''}`); }
          else { hata++; console.warn(`  ${opts.label}: ${r.error}`); }
        } catch (e) { hata++; console.warn(`  ${opts.label} istisna:`, e instanceof Error ? e.message : String(e)); }
      }
      console.log(`Mikro TAM senkron bitti: ${ok} başarılı, ${hata} hatalı`);
      // Tavana takılan tanım bu adımda sonucu DEĞİŞTİRMEZ, yalnız sayılır (şartname açık soru S3); düşen tanım `hata`.
      return { sonuc: hata > 0 ? 'hata' : 'tamam', ...(hata > 0 ? { neden: 'adim-hatasi' as const } : {}), kiraci: companyId, ozet: { tamam: ok, hata, tavan } };
    }));
  }







  /** POST /api/mikro/cari-hareket/kaydet — cari hareket (dekont) → Mikro
   *  Body: { hareket: Record<string, unknown>, aciklama?: string }
   *  Gövde tek kaynakta: server/mikro/govdeMuhasebe.ts → `cariHareketGovdesi`
   *  (V17 DekontKaydetV2 zarfı + zorunlu beşli denetimi; 2026-07-30 canlı-doğrulama
   *  notu oraya TAŞINDI).
   */
  // Rol kapısı (2026-10-10): yalnız kimlik + MFA idi — dış rol (B2B / Bayi) ve rolsüz hesap dâhil oturum açmış herkese açıktı. Kapı = eşdeğer işlem (`mikroCariHareketler` yazma).
  app.post('/api/mikro/cari-hareket/kaydet', C.requireAuth, C.requireMfaVerified, C.requireCollectionAccess('mikroCariHareketler', 'write'), async (req: Request, res: Response) => {
    if (!(await getMikroCreds())) return res.status(503).json({ success: false, notConfigured: true });
    const { hareket, aciklama } = req.body as { hareket: Record<string, unknown>; aciklama?: string };
    if (!hareket || typeof hareket !== 'object') return res.status(400).json({ success: false, error: 'hareket alanı zorunlu.' });
    const t0 = Date.now();
    let govde: CariHareketGovde;
    try {
      govde = cariHareketGovdesi(hareket, aciklama);
    } catch (e) {
      if (!mikroGovdeHatasiMi(e)) {
        console.error('[cari-hareket/kaydet] gövde', e);
        return res.status(500).json({ success: false, error: 'Cari hareket kaydedilemedi.' });
      }
      // Sessiz kalmasın: gövde hatasında mikroPost çağrılmıyor, tek iz syncLog.
      await C.writeSyncLog('DekontKaydetV2', 'payment', String(hareket.cha_kod ?? 'bilinmiyor'), false, null, e.message, Date.now() - t0, C.reqActor(req));
      return res.status(400).json({ success: false, error: e.message });
    }
    try {
      const { ok, data, status } = await mikroPost('DekontKaydetV2', govde.payload, true, MIKRO_YAZIM_SECENEGI); // inMikro: V17 evrak kalıbı — alanlar Mikro objesi İÇİNDE
      const r0 = ((data as Record<string, unknown>)?.result as Record<string, unknown>[])?.[0];
      const success = ok && !!r0 && !r0.IsError; // r0 YOKSA basari DEGIL: result anahtarsiz 200 (stub/"Api Server Error") eskiden basari sayiliyordu (C13)
      const errorMsg = success ? null : yazimHataMetni(ok, status, data);   // stub → «OLABİLİR» iletisi (K0a)
      await C.writeSyncLog('DekontKaydetV2', 'payment', govde.cariKod, success, null, errorMsg, Date.now() - t0, C.reqActor(req));
      if (success) void mirrorMikroInsert('mikro_cari_hesap_hareketleri', [{ ...govde.satir, __kaynak: 'hareket_push' }], CHA_COLS);
      res.json({ success, error: errorMsg, data });
    } catch (err) {
      console.error('[cari-hareket/kaydet]', err);
      res.status(500).json({ success: false, error: 'Cari hareket kaydedilemedi.' });
    }
  });

  // ── Genel Mikro Evrak Push ────────────────────────────────────────────────
  // V17 Kaydet endpoint'leri için tek kapı. Alan eşlemesi client'taki
  // mikroEvrak.ts eşleyicilerinde yapılır; server yalnızca whitelist'i
  // doğrular, Mikro'ya iletir (payload Mikro objesi İÇİNDE) ve loglar.
  // Beyaz liste + yöntem başına rol kapısı TEK tabloda: src/lib/mikroEvrakKapilari.ts (kapısız yöntem eklenemez).

  // Rol kapısı (2026-10-10): yalnız kimlik + MFA idi — dış rol (B2B / Bayi) ve rolsüz hesap dâhil oturum açmış herkese açıktı. Kapı yönteme göre (src/lib/mikroEvrakKapilari.ts).
  app.post('/api/mikro/evrak/kaydet', C.requireAuth, C.requireMfaVerified, evrakYontemKapisi, async (req: Request, res: Response) => {
    if (!(await getMikroCreds())) return res.status(503).json({ success: false, notConfigured: true });
    const { method: hamYontem, payload, entityType, entityId } = req.body as {
      method?: unknown; payload: Record<string, unknown>; entityType?: string; entityId?: string;
    };
    const method = evrakYontemi(req.body);   // rol kapısıyla (evrakYontemKapisi) AYNI ayıklayıcı
    if (!MIKRO_EVRAK_KAPILARI.has(method)) {
      return res.status(400).json({ success: false, error: `Geçersiz veya izinsiz method: ${String(hamYontem)}` });
    }
    if (!payload || typeof payload !== 'object') {
      return res.status(400).json({ success: false, error: 'payload zorunlu.' });
    }
    // Gövdenin ÜST düzeyinde ayrılmış alan adı (katlanmış yazımlar dâhil) ve dizi gövde reddedilir: ölçüm defterinden ve Mikro'dan ÖNCE.
    if (Array.isArray(payload)) return res.status(400).json({ success: false, error: 'payload nesne olmalı.' });
    const ayrilmis = ayrilmisGovdeAnahtari(payload);
    if (ayrilmis) return res.status(400).json({ success: false, error: `payload şu alanı içeremez: ${ayrilmis}` });
    // Dekont yolu FATURA evrakı yazamaz (şartname q-serisi v3 Q13 / QH9, 2026-11-05): HER `evraklar[i].satirlar[j]` satırı
    // denetlenir (lib/faturaEvrakKosulu); dizi olmayan gövde de reddedilir. 400 denetimlerinin İÇİNDE, ölçüm defterinden ÖNCE:
    // reddedilen gövde ölçüm kaydı açmaz, Mikro'ya gitmez (yeniden deneme kuyruğu da bu uçtan geçer).
    if (method === 'DekontKaydetV2') {
      const ret = dekontGovdesiFaturaHatasi(payload);
      if (ret) return res.status(400).json({ success: false, error: ret });
    }
    // ÖLÇÜM DEFTERİ (şartname yeniden-deneme v3 K0b, Dilim 0): kip yapılandırma ve 400 denetimlerinden SONRA, süre ölçümünden
    // ÖNCE okunur (10 sn önbellek; havuz yok / okunamadı → `kapali`). `kapali` (varsayılan): yol ve yanıt bugünküyle BİREBİR.
    // `olcum`: gövdesiz bir ölçüm kaydı Mikro çağrısını BEKLETMEDEN açılır, sonucu arkadan yazılır; ölçüm hatası yutulur ve
    // yanıtı ASLA değiştirmez (src/server/mikro/gonderimDefteri.ts). Kiracı bugünkü okumadan (`reqCompanyId`; ölçüm karar vermez).
    const olcum = (await gonderimKipiOku(C.getPgPool())) === 'olcum'
      ? olcumBaslat(C.getPgPool(), { companyId: C.reqCompanyId(req), uc: '/api/mikro/evrak/kaydet', method, entityType, entityId, payload })
      : null;
    const t0 = Date.now();
    try {
      const yanit = await mikroPost(method, payload, true, MIKRO_YAZIM_SECENEGI);
      const { ok, data, status } = yanit;
      void olcum?.bitir({ tur: 'yanit', yanit, gonderilmedi: yanit.gonderilmedi === true, stub: ok && mikroStubMu(data), sureMs: Date.now() - t0 });
      const r0 = ((data as Record<string, unknown>)?.result as Record<string, unknown>[])?.[0];
      const success = ok && !!r0 && !r0.IsError;
      const errorMsg = success ? null : yazimHataMetni(ok, status, data);   // stub → «OLABİLİR» iletisi (K0a)
      await C.writeSyncLog(method, entityType || 'evrak', entityId || 'unknown', success, null, errorMsg, Date.now() - t0, C.reqActor(req));
      res.json({ success, error: errorMsg, data: r0?.Data ?? null });
    } catch (err) {
      void olcum?.bitir({ tur: 'hata', hata: err, gonderilmedi: mikroGonderilmediMi(err), sureMs: Date.now() - t0 });
      const msg = err instanceof Error ? err.message : String(err);
      await C.writeSyncLog(method, entityType || 'evrak', entityId || 'unknown', false, null, msg, Date.now() - t0, C.reqActor(req));
      res.status(500).json({ success: false, error: msg });
    }
  });

  /** POST /api/mikro/yevmiye/kaydet — yevmiye fişlerini Mikro'ya aktar (MuhasebeFisKaydetV2).
   *  Body: { entries: [{id, date(YYYY-MM-DD), aciklama, debitHesap, alacakHesap, borc, alacak}] }
   *  Her kayıt çift taraflı 2 satır olur: borç satırı (+meblag) ve alacak satırı (-meblag).
   *  Yalnızca Mikro'nun kabul ettiği fişlerin id'leri syncedIds olarak döner.
   *  Gövde tek kaynakta: server/mikro/govdeMuhasebe.ts → yevmiyeGovdesi
   */
  // Rol kapısı (2026-10-10): yalnız kimlik + MFA idi — dış rol (B2B / Bayi) ve rolsüz hesap dâhil oturum açmış herkese açıktı. Kapı = eşdeğer işlem (`journalEntries` yazma).
  app.post('/api/mikro/yevmiye/kaydet', C.requireAuth, C.requireMfaVerified, C.requireCollectionAccess('journalEntries', 'write'), async (req: Request, res: Response) => {
    if (!(await getMikroCreds())) return res.status(503).json({ success: false, notConfigured: true });
    const { entries } = req.body as { entries: Record<string, unknown>[] };
    if (!Array.isArray(entries) || entries.length === 0) {
      return res.status(400).json({ success: false, error: 'entries dizisi zorunlu.' });
    }
    const t0 = Date.now();
    const syncedIds: string[] = [];
    const errors: { id: string; error: string }[] = [];
    try {
      let sira = 0;
      for (const e of entries) {
        sira++;
        // Gövde tek kaynakta (server/mikro/govdeMuhasebe.ts → yevmiyeGovdesi): tutar,
        // hesap kodu ya da tarih bilinmiyorsa bu fiş Mikro'ya HİÇ gitmez; hata errors[]'a
        // düşer ve toplu aktarım kalan fişlerle sürer (rotanın mevcut per-fiş sözleşmesi).
        // Eski `?? 0` ₺0 fiş, eski `|| '100'` hayalet 100-KASA kaydı yazıyordu.
        let govde: YevmiyeGovde;
        try {
          govde = yevmiyeGovdesi(e, sira);
        } catch (ge) {
          if (!mikroGovdeHatasiMi(ge)) throw ge;
          errors.push({ id: String(e.id), error: ge.message });
          continue;
        }
        const { ok, data, status } = await mikroPost('MuhasebeFisKaydetV2', govde.payload, true, MIKRO_YAZIM_SECENEGI);
        const r0 = ((data as Record<string, unknown>)?.result as Record<string, unknown>[])?.[0];
        if (ok && r0 && !r0.IsError) {
          syncedIds.push(String(e.id));
          void mirrorMikroInsert('mikro_muhasebe_fisleri', govde.satirlar, FIS_COLS);
        }
        else errors.push({ id: String(e.id), error: yazimHataMetni(ok, status, data) });   // stub → «OLABİLİR» iletisi (K0a)
      }
      await C.writeAuditLog(C.reqActor(req), 'Mikro Yevmiye Aktarımı',
        `${syncedIds.length}/${entries.length} fiş aktarıldı${errors.length ? `, ${errors.length} hata: ${errors[0].error.slice(0, 80)}` : ''}`);
      res.json({ success: errors.length === 0, syncedIds, errors, duration: Date.now() - t0 });
    } catch (err) {
      res.status(500).json({ success: false, error: err instanceof Error ? err.message : String(err), syncedIds, errors });
    }
  });

  /** POST /api/mikro/tahsilat/kaydet — kasa tahsilat/tediye → Mikro (TahsilatTediyeKaydetV2).
   *  Body: { tahsilat: { cariKod, tutar, tarih(YYYY-MM-DD), aciklama?, tip: 'tahsilat'|'tediye' } }
   *  Gövde tek kaynakta: server/mikro/govdeMuhasebe.ts → `tahsilatGovdesi`
   *  ("alan eşlemesi V17 örneğinden — DENEYSEL" notu oraya TAŞINDI).
   */
  // Rol kapısı (2026-10-10): yalnız kimlik + MFA idi — dış rol (B2B / Bayi) ve rolsüz hesap dâhil oturum açmış herkese açıktı. Mikro işlemi KASA hareketidir (tediye de yazar) → `kasaHareketleri` yazma; `tahsilatOdemeleri` yazma Satış'ı geçirirdi.
  // Karar turu (2026-10-11, K9): kapı DEĞİŞMEZ — Satış'a tahsilat gönderimi AÇILMAZ. İstemcideki sessiz çağrı koşulunu ortak tablodan sorar (src/lib/mikroUcKapilari.ts).
  app.post('/api/mikro/tahsilat/kaydet', C.requireAuth, C.requireMfaVerified, C.requireCollectionAccess('kasaHareketleri', 'write'), async (req: Request, res: Response) => {
    if (!(await getMikroCreds())) return res.status(503).json({ success: false, notConfigured: true });
    const { tahsilat } = req.body as { tahsilat: Record<string, unknown> };
    if (!tahsilat || typeof tahsilat !== 'object') {
      return res.status(400).json({ success: false, error: 'tahsilat alanı zorunlu.' });
    }
    const t0 = Date.now();
    let govde: TahsilatGovde;
    try {
      govde = tahsilatGovdesi(tahsilat);
    } catch (e) {
      if (!mikroGovdeHatasiMi(e)) {
        console.error('[tahsilat/kaydet] gövde', e);
        return res.status(500).json({ success: false, error: 'Tahsilat kaydedilemedi.' });
      }
      // İstemci (TahsilatModule) bu çağrıyı `.catch(() => {})` ile yutuyor — tek iz syncLog.
      await C.writeSyncLog('TahsilatTediyeKaydetV2', 'payment', String(tahsilat.cariKod ?? 'bilinmiyor'), false, null, e.message, Date.now() - t0, C.reqActor(req));
      return res.status(400).json({ success: false, error: e.message });
    }
    try {
      const { ok, data, status } = await mikroPost('TahsilatTediyeKaydetV2', govde.payload, true, MIKRO_YAZIM_SECENEGI);
      const r0 = ((data as Record<string, unknown>)?.result as Record<string, unknown>[])?.[0];
      const success = ok && !!r0 && !r0.IsError;
      const errorMsg = success ? null : yazimHataMetni(ok, status, data);   // stub → «OLABİLİR» iletisi (K0a)
      await C.writeSyncLog('TahsilatTediyeKaydetV2', 'payment', govde.cariKod, success, null, errorMsg, Date.now() - t0, C.reqActor(req));
      if (success) void mirrorMikroInsert('mikro_cari_hesap_hareketleri', [{ ...govde.satir, __kaynak: 'tahsilat_push' }], CHA_COLS);
      res.json({ success, error: errorMsg, data });
    } catch (err) {
      res.status(500).json({ success: false, error: err instanceof Error ? err.message : String(err) });
    }
  });


  const { bakiyeCekCalistir } = pullRoutes(app, C, ortak);



  // ── e-Belge Merkezi: listeleme / durum / mükellef / PDF ─────────────────────
  //
  // 2026-07-30'da eklendi. Buraya kadar EBelgeMerkezi ekranı TAMAMEN ELLE
  // giriliyordu (belge no/alıcı/tutar kullanıcı yazıyordu, "gönder" yalnız
  // yerel bir alanı 'Gönderildi' yapıyordu) — Mikro/GİB ile hiç konuşmuyordu.
  //
  // V17'de yön başına farklı yol var:
  //   GELEN e-fatura  → GelenFaturalarV2 (GİB listesi, resmi metot)
  //   GİDEN e-fatura/e-arşiv → liste metodu YOK, SqlVeriOkuV2 ile
  //                            EBELGE_EVRAK_HAREKETLERI tablosundan
  //   e-irsaliye (iki yön) → EIrsaliyeListesiV2
  // Hepsi `eBelgeler` koleksiyonuna yazılır; `yon` ve `tur` alanlarıyla ayrışır.

  // İPTAL EDİLEN SATIŞ FATURASI (2026-09-25 kullanıcı isteği + şartname v2 D2, VARSAYILAN): kaynağı Mikro'da iptal
  // edilen MF siparişi 'Cancelled' olur ("başka bir hesaplamaya dahil olmasın" — K2 iptal hariç: pano ciro grafikleri,
  // /api/reports/summary ve haftalık e-posta iptali DIŞLAR, 2026-09-25; `utils/siparis.siparisIptalMi`); önceki durum
  // saklanır, iptal GERİ ALINIRSA (fatura yeniden geçerli listede, iptal listesinde değil) o duruma döner. Yalnız
  // SATIŞ (cha_tip 0) eşlenir; aynı anahtar hem geçerli hem iptal listesindeyse DOKUNULMAZ, sayılır. İşaret alanı
  // (`iptalKaynagi:'mikro'`) tekrar koşuda durumu yeniden yazmayı önler. Kalem modunda koşmaz. Hiç geçerli satış
  // faturası kalmasa da (erken dönüş) KOŞAR — hepsi iptal edildiyse de siparişler 'İptal' olmalı (inceleme 2026-09-25).
  // ALICI REDDİ (2026-10-02, fatura 389 — lib/gibDurum): reddedilen satış faturası İPTAL kümesine katılır; yalnız SATIŞ
  // başlıklarından kurulur (aynı sıra numarasında alış başlıkları var: 389). Aynı anahtarda hem reddedilmiş/iptal hem
  // geçerli başlık varsa (aynı numaralı iki başlık — 246) siparişe DOKUNULMAZ, sayılır.
  // KAYNAKSIZ: MF siparişinin faturası ne geçerli ne iptal/red listesinde (Mikro'dan silinmiş fatura — 325). Bu turda durum
  // DEĞİŞTİRİLMEZ, yalnız sayılır (kaç tane ve neden ölçülmedi). CETPA SİPARİŞLİ RED: reddedilen fatura Cetpa'dan kesilmiş
  // (kaynağı 'mikro-fatura' olmayan, `ettn`'si reddedilen faturanın ETTN'siyle eşleşen) siparişe bağlıysa sipariş durumu DEĞİŞMEZ
  // (elle açılmış siparişi kendiliğinden iptal etmek kullanıcı kararı ister) — sayılır ve notta söylenir.
  // KAYNAKSIZ İŞARETİ (şartname «Mikro bağlantı B» B2, 05.11.2026; kullanıcı kararı «Rozet + ciro dışı»): kaynaksız MF siparişine
  // sunucunun türettiği `mfKaynaksiz` işareti yazılır (ciro / KDV okuyucuları onu dışlar: lib/mfKaynagi.mfKaynaksizMi); kaynak geri
  // gelirse (geçerli YA DA iptal listesinde, belirsiz dal dâhil) işaret kalkar. Kaldırma `kaynaksizSay` false iken de (GİB taraması)
  // yapılır: listede görünen fatura kanıttır. Yazıcı doğrudan SQL, olağandışılık eşiği ve kiracı / kaynak koşulları:
  // server/mikro/mfKaynaksizIsareti. Durum, silme, iptal YOK.
  type IptalSonucu = {
    iptalEdilen: number; iptalGeriAlinan: number; iptalBelirsiz: number; redIptal: number; kaynaksiz: string[]; cetpaSiparisliRed: string[];
    /** İşaret sonucu; havuz yoksa (lokal) ya da koşmadıysa `null`. */
    kaynaksizIsaret: { isaretlenen: number; kaldirilan: number; esikAsildi: number | null } | null;
  };
  const BOS_IPTAL: IptalSonucu = { iptalEdilen: 0, iptalGeriAlinan: 0, iptalBelirsiz: 0, redIptal: 0, kaynaksiz: [], cetpaSiparisliRed: [], kaynaksizIsaret: null };
  /** Notta siparişin adı: sipariş numarası, yoksa kimliği (`mfIptalEsle` ve faturadan-sipariş G3a ortak). */
  const siparisAdi = (o: Record<string, unknown>) => (typeof o.orderNumber === 'string' && o.orderNumber ? o.orderNumber : String(o.id));
  async function mfIptalEsle(
    cid: string, hamFaturalar: readonly Record<string, unknown>[], mevcutSip: readonly Record<string, unknown>[], kaynaksizSay: boolean,
  ): Promise<IptalSonucu> {
    let iptalEdilen = 0, iptalGeriAlinan = 0, iptalBelirsiz = 0, redIptal = 0;
    const anahtarOf = (seri: unknown, sira: unknown) => `${String(seri ?? '').trim()}|${String(sira ?? '').trim()}`;
    const faturaAnahtari = (f: Record<string, unknown>) => anahtarOf(f.cha_evrakno_seri, f.cha_evrakno_sira);
    const satis = hamFaturalar.filter(f => faturaYonu(f) === 'satis');
    const reddedilen = satis.filter(gibReddedildi);
    const mikroIptal = (await C.loadCompanyDocs('mikroIptalFaturalar', cid)).filter(f => faturaYonu(f as Record<string, unknown>) === 'satis');
    const redAnahtarlari = new Set(reddedilen.map(faturaAnahtari));
    const iptalSatis = new Set([...mikroIptal.map(f => faturaAnahtari(f as Record<string, unknown>)), ...redAnahtarlari]);
    const gecerliSatis = new Set(satis.filter(f => !gibReddedildi(f)).map(faturaAnahtari));
    // Cetpa'dan kesilmiş faturanın siparişi ETTN ile eşlenir (`/api/mikro/fatura/kaydet` siparişe `ettn` yazar). Numara alanları
    // KULLANILMAZ (inceleme 2026-10-02): `mikroEvrakNo` SİPARİŞ evrakının numarasıdır (fatura sayacından bağımsız) ve
    // `mikroFaturaNo`'nun seri/sıra biçimi ölçülmedi — numarayla eşlemek ilgisiz, geçerli bir siparişi "elle iptal edin" diye gösterebilirdi.
    // Anahtar `guidAnahtari` (mikro/faturaTani — süslü parantez + küçük harf); burada duran yerel kopya G3a'da (2026-10-18) kaldırıldı:
    // faturadan-sipariş'in «Cetpa siparişine bağlı» dışlaması AYNI işlevi çağırır, iki eşleme ayrışamaz.
    const redEttnleri = new Set(reddedilen.map(f => guidAnahtari(faturaEttn(f))).filter(Boolean));
    const kaynaksiz: string[] = [], cetpaSiparisliRed: string[] = [];
    const isaretAdaylari: string[] = [], isaretKaldir: string[] = [];
    let iBatch = C.getAdminDb().batch(); let iOps = 0;
    for (const o of mevcutSip) {
      if (o.source !== MF_KAYNAGI) {
        const ettn = guidAnahtari(o.ettn);
        if (ettn && redEttnleri.has(ettn) && o.status !== 'Cancelled') {
          cetpaSiparisliRed.push(`${siparisAdi(o)}${typeof o.mikroFaturaNo === 'string' && o.mikroFaturaNo ? ` (fatura ${o.mikroFaturaNo})` : ''}`);
        }
        continue;
      }
      const ev = (o.mikroEvrak ?? {}) as { seri?: unknown; sira?: unknown };
      if (ev.sira == null) continue;
      const k = anahtarOf(ev.seri, ev.sira);
      const iptalde = iptalSatis.has(k), gecerlide = gecerliSatis.has(k);
      // Kaynağı listede görünen işaretli sipariş: işaret kalkar (belirsiz dal dâhil; `kaynaksizSay`'dan bağımsız).
      if ((iptalde || gecerlide) && mfKaynaksizMi(o)) isaretKaldir.push(String(o.id));
      if (iptalde && gecerlide) { iptalBelirsiz++; continue; }
      // Zaten iptal edilmiş sipariş hesaplara girmiyor — her koşuda yeniden uyarı üretmesin (inceleme 2026-10-02).
      if (!iptalde && !gecerlide) {
        if (kaynaksizSay && o.status !== 'Cancelled') { kaynaksiz.push(siparisAdi(o)); isaretAdaylari.push(String(o.id)); }
        continue;
      }
      const ref = C.getAdminDb().collection('orders').doc(String(o.id));
      if (iptalde && o.iptalKaynagi !== 'mikro') {
        iBatch.update(ref, { status: 'Cancelled', iptalKaynagi: 'mikro',
          iptalOncekiDurum: typeof o.status === 'string' ? o.status : null, mikroIptalGoruldu: pgServerTimestamp() });
        iptalEdilen++;
        if (redAnahtarlari.has(k)) redIptal++;
      } else if (!iptalde && gecerlide && o.iptalKaynagi === 'mikro') {
        // Önceki durum bilinmiyorsa MF siparişinin OLUŞTURMA durumu ('Delivered', eslemeFatura.faturadanSiparis).
        iBatch.update(ref, { status: typeof o.iptalOncekiDurum === 'string' ? o.iptalOncekiDurum : 'Delivered',
          iptalKaynagi: null, iptalOncekiDurum: null, mikroIptalGoruldu: null });
        iptalGeriAlinan++;
      } else continue;
      if (++iOps >= 450) { await iBatch.commit(); iBatch = C.getAdminDb().batch(); iOps = 0; }
    }
    if (iOps > 0) await iBatch.commit();
    const kaynaksizIsaret = await mfKaynaksizIsaretle(C.getPgPool?.() ?? null, cid,
      { adaylar: isaretAdaylari, kaldirilacak: isaretKaldir, simdiIso: new Date().toISOString() },
      (id, data) => C.broadcastDocChange('orders', 'set', id, data));
    return { iptalEdilen, iptalGeriAlinan, iptalBelirsiz, redIptal, kaynaksiz, cetpaSiparisliRed, kaynaksizIsaret };
  }
  const iptalNotlari = (r: IptalSonucu) => [
    r.iptalEdilen - r.redIptal > 0 ? `${r.iptalEdilen - r.redIptal} MF siparişi Mikro'da faturası iptal edildiği için 'İptal' yapıldı` : null,
    r.redIptal > 0 ? `${r.redIptal} MF siparişi faturasını alıcı reddettiği (GİB 2002) için 'İptal' yapıldı` : null,
    r.iptalGeriAlinan > 0 ? `${r.iptalGeriAlinan} MF siparişinin iptali geri alındı (fatura yeniden geçerli)` : null,
    r.iptalBelirsiz > 0 ? `${r.iptalBelirsiz} evrak numarasında hem geçerli hem iptal/reddedilmiş başlık var — sipariş durumuna DOKUNULMADI (faturaları yeniden çekin, GİB taramasını yeniden çalıştırın)` : null,
    r.cetpaSiparisliRed.length > 0 ? `⚠ ${r.cetpaSiparisliRed.length} reddedilen fatura Cetpa'dan kesilmiş siparişe bağlı: ${ilkBes(r.cetpaSiparisliRed)} — siparişi elle iptal edin` : null,
    // Üretici + açılış tanısının ayrıştırıcısı TEK modülde (mikro/faturadanSiparisNotu; şartname «Mikro bağlantı A» A8).
    r.kaynaksiz.length > 0 ? kaynaksizNotu(r.kaynaksiz.length, r.kaynaksiz) : null,
    // B2 işaret notları (aynı modül; BH21): eşik aşıldıysa ⚠, işaret değiştiyse sayılar. Ayrı syncLog satırı açılmaz.
    r.kaynaksizIsaret?.esikAsildi != null ? kaynaksizEsikNotu(r.kaynaksizIsaret.esikAsildi, MF_KAYNAKSIZ_ESIGI) : null,
    r.kaynaksizIsaret && (r.kaynaksizIsaret.isaretlenen > 0 || r.kaynaksizIsaret.kaldirilan > 0)
      ? kaynaksizIsaretNotu(r.kaynaksizIsaret.isaretlenen, r.kaynaksizIsaret.kaldirilan) : null,
  ].filter((x): x is string => x !== null);

  /** POST /api/mikro/import/faturadan-siparis — SATIŞ faturalarından Cetpa
   *  siparişi türetir (2026-09-01 kullanıcı isteği: "faturasını kestiğim her
   *  şeyin siparişi olmalı; fatura tarihiyle işlensin").
   *
   *  KAYNAK: `mikroFaturalar` koleksiyonu (fatura-listesi importunun yazdığı
   *  ham cha_* başlıkları; cha_tip 0 = GİDEN/satış — useMikroFaturalar ile
   *  aynı konvansiyon). Kalemler: mikro_stok_hareketleri aynası,
   *  sth_evraktip = 4 + seri/sıra anahtarı (2026-08-01'de canlıda doğrulanan
   *  birleştirme — bkz. fatura-listesi başlığı).
   *
   *  ÇİFT SAYIM TASARIMI: türetilen sipariş `source:'mikro-fatura'` damgası
   *  taşır; "native + Mikro" toplayan ciro kartları (Dashboard, Finans Paneli,
   *  Finansal Oranlar) native tarafında bu damgayı DIŞLAR — aynı fatura iki
   *  kez sayılmaz. Salt-native raporlar ise satışları artık görür; kapanan
   *  boşluk tam olarak 2026-08-01 "Mikro↔Cetpa kopukluğu" bulgusuydu.
   *
   *  İDEMPOTENT: doc id `mikrofat__<cid>__<seri>-<sira>` (kiracı önekli —
   *  eBelgeYaz dersi: evrak no küresel benzersiz DEĞİL); mevcut id atlanır,
   *  tekrar çalıştırmak kopya üretmez. Mevcut NATIVE siparişlere dokunulmaz
   *  (Mikro'ya bağlarken EKLE, YERİNE KOYMA).
   *
   *  KALEMLER (2026-09-25, K-KALEM/K-İSKONTO + MF-383 kök nedeni): kaynak kiracının `inventoryMovements`'ı
   *  (stok-hareket importu), hesap lib/stokFiyat — KDV hariç net + iskonto ayrı (sürüm 2). Eski kaynak PG aynası
   *  YALNIZ push'ta doluyordu → Mikro'da kesilen faturanın siparişi kalemsizdi. MEVCUT MF siparişinin kalemi yalnız
   *  açık istekle yenilenir: body `kalemYenile: 'onizle'` HİÇBİR ŞEY YAZMAZ (sayaç + örnek döner), `'uygula'` yazar
   *  (yalnız `lineItems` — durum, not, sevkiyat dokunulmaz; kaynak boşsa dokunulmaz).
   *
   *  CETPA'DAN KESİLMİŞ FATURA (2026-10-18 / 19, şartname «fatura gövde + gece MF» § 4 G3a, § 8 H1, § 9): Cetpa siparişine
   *  GEÇERLİ ETTN ile bağlı fatura türetilmez; bağı BİLİNMEYEN (gönderiliyor / belirsiz / gonderildi + ETTN yok) Cetpa
   *  siparişi varken aynı carinin talep gününden sonraki yeni faturası BEKLETİLİR (türetilmez, sayılır, nota düşer) — ayrıntı
   *  `faturadanSiparisCalistir` içindeki G3a / H1 notunda ve server/mikro/faturaBekletme. */
  /** POST /api/mikro/siparis/sil — K-MF-SİL (kullanıcı 2026-09-25: "sildiğim tekrar gelsin ama yanına not düşsün
   *  silinmişti diye"). Yalnız faturadan türeyen MF siparişi (`source:'mikro-fatura'`, id `mikrofat__<kiracı>__…`),
   *  yalnız çağıranın kiracısı, yalnız İÇ roller: `orders` yazma yetkisi B2B/Dealer'ı da kapsıyor (şartname kapısı C1).
   *  Sıra: MEZAR yaz → siparişi sil (mezar yazılamazsa silme YAPILMAZ). Mezar SERVER_ONLY (`siparisMezarlari`):
   *  istemci okuyamaz/yazamaz. faturadan-sipariş importu mezarlı faturayı yeniden yaratır, ayrı `sistemNotu` düşer. */
  // Kapı 'delete' (Admin/Manager — /api/db'nin sipariş silme kuralıyla AYNI): 'write' Satış/Lojistik'e /api/db'nin
  // vermediği silme yetkisini veriyordu (inceleme 2026-09-25, CONFIRMED).
  app.post('/api/mikro/siparis/sil', C.requireAuth, C.requireMfaVerified, C.requireCollectionAccess('orders', 'delete'), async (req: Request, res: Response) => {
    try {
      const actor = C.reqActor(req);
      const rol = await C.getUserRole(actor.uid);
      if (!rol || EXTERNAL_ROLES.includes(rol)) return res.status(403).json({ success: false, error: 'Bu işlem için yetkiniz yok.' });
      const cid = await C.reqCompanyId(req);
      const id = String((req.body as { id?: unknown } | undefined)?.id ?? '');
      if (!id.startsWith(`${MF_KIMLIK_ONEKI}${cid}__`)) {
        return res.status(400).json({ success: false, error: 'Yalnız Mikro faturasından türeyen sipariş bu yolla silinir.' });
      }
      const ref = C.getAdminDb().collection('orders').doc(id);
      const snap = await ref.get();
      const o = (snap.exists ? snap.data() : undefined) as Record<string, unknown> | undefined;
      // Başka kiracının kaydı "yok" gibi görünür (varlığı sızmaz).
      if (!o || o.companyId !== cid) return res.status(404).json({ success: false, error: 'Sipariş bulunamadı.' });
      if (o.source !== MF_KAYNAGI) return res.status(400).json({ success: false, error: 'Yalnız Mikro faturasından türeyen sipariş bu yolla silinir.' });
      // Notta e-posta DEĞİL görünen ad (kişisel veri sipariş okuyan herkese açılmasın); yoksa "bir kullanıcı".
      let silenAd: string | null = null;
      try {
        const u = await C.getAdminDb().collection('users').doc(actor.uid).get();
        const ud = (u.exists ? u.data() : undefined) as Record<string, unknown> | undefined;
        const aday = [ud?.displayName, ud?.name].find(x => typeof x === 'string' && x.trim());
        silenAd = typeof aday === 'string' ? aday.trim() : null;
      } catch { /* ad okunamazsa "bir kullanıcı" */ }
      const mezarRef = C.getAdminDb().collection('siparisMezarlari').doc(id);
      await mezarRef.set({
        orderId: id, companyId: cid,
        orderNumber: typeof o.orderNumber === 'string' ? o.orderNumber : null,
        mikroEvrak: o.mikroEvrak ?? null,
        silenUid: actor.uid, silenAd,
        // İstanbul günü (zamanla.isGunu): UTC günü TR 00:00-03:00 silmesini bir gün geri yazıyordu (inceleme 2026-09-25).
        silinmeZamani: pgServerTimestamp(), silinmeGunu: isGunu(),
        silinenNot: typeof o.notes === 'string' && o.notes.trim() ? o.notes : null,
        geriGeldi: false,
      });
      // Silme başarısızsa mezar GERİ ALINIR: sipariş yerinde kalıp `geriGeldi:false` hayalet mezar, ileride başka bir yoldan
      // silinen siparişe yanlış kişi/gün notu düşürürdü (inceleme 2026-09-25).
      try { await ref.delete(); } catch (e) { await mezarRef.delete().catch(() => {}); throw e; }
      await C.writeAuditLog(actor, 'Mikro siparişi silindi',
        `orders/${id} (${typeof o.orderNumber === 'string' ? o.orderNumber : id}) — faturadan-sipariş importu notla geri getirir`);
      res.json({ success: true });
    } catch (err) {
      console.error('[mikro/siparis/sil]', err);
      res.status(500).json({ success: false, error: 'Sipariş silinemedi — tekrar deneyin.' });
    }
  });

  // ── Faturadan sipariş türetme — TEK GÖVDE, İKİ ÇAĞIRAN (şartname «fatura gövde + gece MF» G3 / § 3, 2026-10-18) ──────────
  // Panel ucu (`MikroSyncPanel` «Faturadan Sipariş Türet» / «Tümünü Çek») ve 03:20 gece işi AYNI işlevi koşar (`gibDurumCalistir`
  // deseni). Gövdenin ayrıntısı yukarıdaki `POST /api/mikro/import/faturadan-siparis` belgesinde. İşlev HTTP'ye, bakım kilidine,
  // syncLog'a ve denetim kaydına DOKUNMAZ — onlar çağıranın sözleşmesi: uçta mevcut davranış aynen (423 kilidi, başarıda denetim +
  // syncLog), gecede `yaziciOlarakCalistir` + her koşuda TAM BİR sistem syncLog satırı (tek denetim, hedef kiracıya). Kalem yenileme
  // (`kalemYenile: 'onizle' | 'uygula'`) yalnız uçtan gelir; gece verilmez.
  type FaturadanSiparisSonucu =
    /** Geçerli satış faturası yok (erken dönüş). `yonsuz` > 0: faturalar var ama yönü okunamadı. */
    | { tur: 'faturaYok'; yonsuz: number; note: string | null; message: string }
    | { tur: 'onizleme'; govde: Record<string, unknown> }
    | { tur: 'tamam'; created: number; denetimOzeti: string; govde: Record<string, unknown> };
  async function faturadanSiparisCalistir(cid: string, secenek: { kalemYenile?: unknown }): Promise<FaturadanSiparisSonucu> {
    const pool = C.getPgPool();
    const ham = await C.loadCompanyDocs('mikroFaturalar', cid);
    // Yönü okunamayan fatura SATIŞ SAYILMAZ: eski `?? 0` bir ALIŞ faturasından
    // sipariş türetip ciroyu şişiriyordu (server/mikro/eslemeFatura.faturaYonu).
    const yonlu = ham.map(f => ({ f, yon: faturaYonu(f as Record<string, unknown>) }));
    // ALICININ REDDETTİĞİ satış e-Faturası (GİB 2002, lib/gibDurum — fatura 389, 2026-10-02) Mikro'da iptal bayrağı TAŞIMAZ ve
    // fatura-listesi'nde geçerli görünür. Kullanıcı kararı (2026-09-25): hesaplara girmez → yeni MF siparişi TÜRETİLMEZ, mevcut
    // MF siparişi iptal eşlemesinde iptal edilen faturayla AYNI muameleyi görür.
    const satisFaturalari = yonlu.filter(y => y.yon === 'satis' && !gibReddedildi(y.f as Record<string, unknown>)).map(y => y.f);
    const yonsuz = yonlu.filter(y => y.yon === null).length;
    const kalemYenile = secenek.kalemYenile;
    const onizleme = kalemYenile === 'onizle';
    // KALEM MODU (önizle/uygula): YALNIZ mevcut MF siparişinin kalemi — yeni sipariş oluşturulmaz, eski alan onarımı
    // yapılmaz (inceleme 2026-09-25: 'uygula' tüm importu koşturuyor, önizleme ise yalnız kalem sayısını gösteriyordu).
    const yalnizKalem = kalemYenile === 'onizle' || kalemYenile === 'uygula';
    // İptal / red eşlemesi üst düzey `mfIptalEsle`'de (gece GİB taraması da aynı gövdeyi koşar). Kaynaksız sayımı yalnız geçerli
    // satış faturası VARKEN: hiç fatura çekilmemişken tüm MF siparişleri "kaynaksız" görünürdü (şartname kapısı 2026-10-02).
    const iptalEsle = (mevcutSip: readonly Record<string, unknown>[]) => mfIptalEsle(cid, ham, mevcutSip, satisFaturalari.length > 0);
    if (!satisFaturalari.length) {
      // ERKEN DÖNÜŞ SAYACI YUTMAZ (2026-09-19 hakem bulgusu): yönü okunamayan N fatura
      // tek iz bırakmadan "Satış faturası bulunamadı — önce Faturaları Çek çalıştırın"
      // mesajına dönüşüyordu; kullanıcı ZATEN yaptığı adıma geri yollanıyor, gerçek
      // neden (cha_tip okunamıyor) hiçbir yerde görünmüyordu. Üstelik MikroSyncPanel
      // .handleExtraPull yalnız `note`u basar — `message` ekranda HİÇ görünmez.
      const erkenNot: string[] = [];
      // Faturaların TAMAMI yönsüz ve yeterince satır varsa bu veri değil okuma arızasıdır.
      if (yonsuz === ham.length && ham.length >= OKUMA_ARIZASI_ESIK) {
        const uyari = okumaArizasiUyarisi(['cha_tip']);
        if (uyari) { console.warn('[faturadan-siparis]', uyari); erkenNot.push(uyari); }
      }
      const sayac = siparisTuretmeNotu({ turetilen: 0, tutarsiz: 0, yonsuz,
        miktarsizKalem: 0, tutarsizKalem: 0, kalemKaynagiYok: 0, pgYok: !pool });
      if (sayac) erkenNot.push(sayac);
      // Yalnız GERÇEKTEN geçerli satış faturası yoksa: yön okunamadığı için buraya düşüldüyse (yonsuz > 0) geçerli küme
      // boş görünür ve "hem geçerli hem iptal → dokunma" koruması devre dışı kalır (delta hakem 2026-09-25).
      if (!yalnizKalem && yonsuz === 0) erkenNot.push(...iptalNotlari(await iptalEsle(await C.loadCompanyDocs('orders', cid))));
      return { tur: 'faturaYok', yonsuz,
        note: erkenNot.join(' · ') || null,
        message: yonsuz > 0
          ? `${yonsuz} faturanın yönü okunamadı — satış faturası ayırt edilemedi.`
          : 'Satış faturası bulunamadı — önce "Faturaları Çek" çalıştırın.' };
    }

    const mevcutSiparisler = await C.loadCompanyDocs('orders', cid);
    const mevcutIdler = new Set(mevcutSiparisler.map(o => String(o.id ?? '')));
    // BACKFILL (2026-09-03 code review): `faturali`/`mikroFaturaNo` alanları bu uca
    // sonradan eklendi; idempotent atlama yüzünden ÖNCEKİ koşuların yazdığı kayıtlara
    // hiç ulaşmıyordu. Sonuç: aynı listede kimi sipariş "MİKRO FATURA", kimi
    // "FATURASIZ" görünüyor ve zaten Mikro'da kesilmiş faturada "Mikro'ya e-Fatura
    // gönder" düğmesi duruyordu. Eksik alanı olan eski kayıtları onar.
    // HEDEF SERİDEN (şartname q-serisi v3 QH5, 2026-11-05): seri Q MF faturasızdır (`false`), diğeri `true` — `faturadanSiparis`
    // ile AYNI kural (lib/faturasizSeri). Seçim de hedefle karşılaştırır: yalnız `faturali !== true` kalsaydı yeni Q MF'si `false`
    // doğar, ertesi gece `true`'ya çevrilirdi (her yeni Q bir gece faturasız, sonra kalıcı faturalı; MF-Q1 hiç dönmezdi).
    // `mikroEvrak` yoksa hedef bugünkü gibi `true` (parite). Hedefiyle aynı kayda yazılmaz (iki ardışık koşu: ikincisi 0 yazım).
    const faturaliHedefi = (x: Record<string, unknown>): boolean => {
      const ev = x.mikroEvrak;
      return ev && typeof ev === 'object' ? !faturasizSeriMi((ev as { seri?: unknown }).seri) : true;
    };
    const backfillGerekli = mevcutSiparisler.filter(o => {
      const x = o as Record<string, unknown>;
      return x.source === MF_KAYNAGI && (x.faturali !== faturaliHedefi(x) || !x.mikroFaturaNo);
    });

    // Cari adları: PG aynası (tek sorgu). Kalemler: kiracının stok hareketleri + stok adları (fatura başına sorgu YOK).
    const cariAd = new Map<string, string>();
    if (pool) {
      const cr = await pool.query(`SELECT cari_kod, COALESCE(cari_unvan1, '') AS unvan FROM mikro_cari_hesaplar`);
      for (const row of cr.rows) cariAd.set(String(row.cari_kod), String(row.unvan));
    }
    const hareketler = satisFaturasiHareketleri(await C.loadCompanyDocs('inventoryMovements', cid));
    const stokAdlari = new Map<string, string>();
    for (const u of await C.loadCompanyDocs('inventory', cid)) {
      const sku = String((u as Record<string, unknown>).sku ?? '').trim();
      const ad = String((u as Record<string, unknown>).name ?? '').trim();
      if (sku && ad && !stokAdlari.has(sku)) stokAdlari.set(sku, ad);
    }
    const mevcutMf = new Map(mevcutSiparisler
      .filter(o => (o as Record<string, unknown>).source === MF_KAYNAGI)
      .map(o => [String(o.id ?? ''), o as Record<string, unknown>]));
    // Kalem sayaçları YAZILAN kalemler için (yeni sipariş + otomatik doldurulan); yenileme adayları AYRI sayılır.
    let miktarsizKalem = 0, tutarsizKalem = 0, kalemKaynagiYok = 0, bosDoldurulan = 0;
    let kalemYenilenecek = 0, kalemYenilenen = 0, yenileMiktarsiz = 0, yenileTutarsiz = 0, kalemAzalan = 0, kaynaksizBekleyen = 0;
    // K-MF-SİL: Cetpa'da silinmiş MF siparişlerinin mezarları — yeniden yaratılırken not düşülür (kalem modunda okunmaz).
    const mezarlar = yalnizKalem ? new Map<string, Record<string, unknown>>()
      : new Map((await C.loadCompanyDocs('siparisMezarlari', cid)).map(m => [String(m.id ?? ''), m as Record<string, unknown>]));
    let geriGelen = 0;
    const kalemOrnek: Array<{ orderNumber: string; eski: number; yeni: number }> = [];

    let batch = C.getAdminDb().batch();
    let ops = 0, created = 0, skipped = 0, onarilan = 0, tutarsizSiparis = 0;
    for (const o of yalnizKalem ? [] : backfillGerekli) {
      const x = o as Record<string, unknown>;
      const ev = (x.mikroEvrak ?? {}) as { seri?: unknown; sira?: unknown };
      // Evrak no yalnız mikroEvrak'tan türetilir; yoksa alan yazılmaz (uydurma yok).
      const evrakNo = ev.sira != null ? `${String(ev.seri ?? '')}${String(ev.sira)}` : null;
      batch.update(C.getAdminDb().collection('orders').doc(String(x.id)), {
        faturali: faturaliHedefi(x),
        ...(evrakNo ? { mikroFaturaNo: evrakNo } : {}),
      });
      onarilan++;
      if (++ops >= 450) { await batch.commit(); batch = C.getAdminDb().batch(); ops = 0; }
    }
    // G3a — CETPA'DAN KESİLMİŞ FATURA TÜRETİLMEZ (şartname «fatura gövde + gece MF» § 4, 2026-10-18; kapı bulgusu gece-isi-1).
    // `/api/mikro/fatura/kaydet` Cetpa siparişine `ettn` yazar; o fatura gece fatura-listesiyle `mikroFaturalar`'a düşer. Dışlama
    // yokken aynı satış için ikinci (MF) sipariş türüyor, silinse mezar notuyla ertesi koşuda geri geliyordu (çift ciro, çift sevkiyat).
    // Eşleme YALNIZ ETTN ile — `mfIptalEsle`'nin «Cetpa siparişli red» eşlemesiyle AYNI anahtar (`guidAnahtari`: süslü parantez ve
    // harf büyüklüğü farkı tutmayı bozmaz). `mikroFaturaNo` / `mikroEvrak` KULLANILMAZ: biçimi ölçülmedi / sipariş evrakının numarası.
    // `hasInvoice: true` ama geçerli ETTN'si olmayan Cetpa siparişi (kaydet yolu ETTN okuyamadı) tahminle EŞLENMEZ — ayrı sayılır,
    // nota örnekle düşer. Cetpa kümesine yalnız GEÇERLİ ETTN girer (`cetpaEttnAnahtari`; § 8 H4 — sıfır ETTN'li tek sipariş `cha_uuid`'i
    // sıfır olan TÜM faturaları bastırırdı). Küme ETTN → { işaretteki cari, sipariş } (§ 9.B B3): ETTN tutuyor ama iki cari de
    // biliniyor ve FARKLIYSA fatura bastırılmaz (bağ kurulmaz, nota düşer), bekletme kuralından geçer.
    //
    // H1 — BEKLETME (§ 8 İ-1 + § 9.A A1–A6, 2026-10-19): Mikro'ya gönderilmiş ama hangi faturaya karşılık geldiği BİLİNMEYEN Cetpa
    // siparişi (işaret `gonderiliyor` / `belirsiz`, ya da `gonderildi` + geçerli ETTN yok) varken aynı carinin talep gününden sonraki
    // YENİ faturası türetilmez — o sipariş Mikro'da kesildiyse ikinci (MF) sipariş türerdi. Tahminle eşleme YOK; bekletme geçicidir:
    // sonuç çözülünce («Mikro'da var» + ETTN, «ETTN ekle», «Mikro'da yok») sonraki koşuda türer ya da G3a ile bağlanır. Kural ve
    // kümeler server/mikro/faturaBekletme (saf). Küme yalnız varsayılan modda kurulur; mevcut MF siparişlerine (kalem doldurma, iptal
    // eşlemesi) dokunmaz; mezarlı fatura da bekletilir (geri getirilmez). Sayaç `skipped`'e KATILMAZ. Değişmez (varsayılan mod):
    // created + skipped + cetpaSiparisineBagli + bekletilen === satisFaturalari.length. Yanıt sözleşmesi DEĞİŞMEZ (A6): sayı yalnız
    // `not`a girer (denetim özetine ve gece syncLog'una kendiliğinden düşer).
    const baglar = cetpaBaglariniKur(mevcutSiparisler, siparisAdi, { bekletme: !yalnizKalem, simdi: new Date() });
    // § 9.A A7 — ETTN'si GEÇERLİ ama hiçbir Mikro faturasıyla tutmayan yeni Cetpa siparişi: ne bekletilir ne bağlanır (ayna 90
    // günlük pencere — bekletme kuralına çevrilseydi eski siparişler kalıcı bekletmeye düşerdi). Yalnız sayılır. Küme GİB reddi
    // süzgecinden ÖNCEKİ tüm satış faturalarından (reddedilen fatura da «tutar»).
    const satisEttnleri = new Set(yonlu.filter(y => y.yon === 'satis').map(y => guidAnahtari(faturaEttn(y.f as Record<string, unknown>))).filter(Boolean));
    const ettnTutmayan = yalnizKalem ? [] : baglar.yakinGonderilen.filter(g => !satisEttnleri.has(g.ettn)).map(g => g.siparis);
    let cetpaSiparisineBagli = 0;
    const bekletilen = { cari: 0, carisiBilinmeyen: 0 };
    const bekletenSiparisler = { cari: new Set<string>(), carisiBilinmeyen: new Set<string>() };
    const cariCeliskili: string[] = [];
    for (const f of satisFaturalari) {
      const x = f as Record<string, unknown>;
      const anahtar = `${String(x.cha_evrakno_seri ?? '').trim()}|${String(x.cha_evrakno_sira ?? '').trim()}`;
      // Gövde tek kaynakta (server/mikro/eslemeFatura.faturadanSiparis): doküman id
      // biçimi ve tüm alanlar BİREBİR aynı; tek fark tutar bilinmiyorsa totalPrice
      // alanının HİÇ YAZILMAMASI. Okuyan tarafın durumu (hangi yüzey `siparisTutari`
      // kullanıyor, hangisi hâlâ ham topluyor) eslemeFatura.ts'teki uyarıda.
      const hareket = hareketler.get(anahtar) ?? [];
      const k = mfKalemleri(hareket, x.cha_meblag, sku => stokAdlari.get(sku));
      const t = faturadanSiparis(x, k.kalemler,
        { companyId: cid, cariUnvan: cariAd.get(String(x.cha_kod ?? '').trim()) });
      if (!t) { skipped++; continue; }                  // evrak sıra no yok
      if (mevcutIdler.has(t.id)) {
        skipped++;
        const mevcut = mevcutMf.get(t.id);
        if (!mevcut) continue;
        // Kaynak BOŞSA kıyas yapılamaz: yalnız sürüme bakılır (kaynaksız bekleyen sayılır).
        if (!kalemYenilenmeli(mevcut.lineItems, k.kalemler.length > 0 ? k.kalemler : undefined)) continue;
        const eskiSayi = Array.isArray(mevcut.lineItems) ? mevcut.lineItems.length : 0;
        // Kaynak yok: yazılacak kalem yok — sessiz kalmaz, sayılır ("önce Stok Hareketleri").
        if (k.kalemler.length === 0) { kaynaksizBekleyen++; continue; }
        if (!yalnizKalem && eskiSayi === 0) {
          // VARSAYILAN MOD: BOŞ kalemi doldurmak ekleme — kullanıcı verisini değiştirmez; Tümünü Çek'in ana yolu
          // (inceleme 2026-09-25, CONFIRMED: sipariş stok hareketinden önce türediyse bir daha hiç dolmuyordu).
          batch.update(C.getAdminDb().collection('orders').doc(t.id), { lineItems: k.kalemler });
          bosDoldurulan++;
          miktarsizKalem += k.miktarsiz; tutarsizKalem += k.tutarsiz;
          if (++ops >= 450) { await batch.commit(); batch = C.getAdminDb().batch(); ops = 0; }
          continue;
        }
        // Mevcut kalemi DEĞİŞTİRMEK (eski biçim → sürüm 2) ya da kalem modunda boşu doldurmak: yalnız açık
        // önizle → uygula ile; satır eşleme yok, kalemler kaynaktan BÜTÜNÜYLE yazılır.
        kalemYenilenecek++;
        yenileMiktarsiz += k.miktarsiz; yenileTutarsiz += k.tutarsiz;
        if (k.kalemler.length < eskiSayi) kalemAzalan++;
        if (kalemOrnek.length < 10) kalemOrnek.push({ orderNumber: String(mevcut.orderNumber ?? t.id), eski: eskiSayi, yeni: k.kalemler.length });
        if (kalemYenile === 'uygula') {
          batch.update(C.getAdminDb().collection('orders').doc(t.id), { lineItems: k.kalemler });
          kalemYenilenen++;
          if (++ops >= 450) { await batch.commit(); batch = C.getAdminDb().batch(); ops = 0; }
        }
        continue;
      }
      if (yalnizKalem) continue;                        // kalem modunda yeni sipariş OLUŞTURULMAZ
      // G3a (yukarıda): fatura bir Cetpa siparişine ETTN ile bağlıysa MF siparişi YARATILMAZ — mezarlı olsa da geri getirilmez.
      // Cari çelişkisi (B3): iki cari de biliniyor ve farklı → bağ KURULMAZ, fatura bekletme kuralından geçer.
      const faturaEttnKimligi = guidAnahtari(faturaEttn(x));
      const bag = faturaEttnKimligi ? baglar.ettnler.get(faturaEttnKimligi) : undefined;
      if (bag) {
        const faturaCarisi = cariAnahtari(t.doc.mikroCariKod), siparisCarisi = cariAnahtari(bag.cariKod);
        if (faturaCarisi && siparisCarisi && faturaCarisi !== siparisCarisi) cariCeliskili.push(bag.siparis);
        else { cetpaSiparisineBagli++; continue; }
      }
      // H1 bekletme (yukarıda) — G3a'nın hemen ardında, kalem sayaçlarından / `created`'dan / mezar bloğundan ÖNCE.
      const bekleten = bekletmeKarari(baglar, t.doc.mikroCariKod, t.doc.orderDate);
      if (bekleten) {
        bekletilen[bekleten.neden]++;
        for (const ad of bekleten.siparisler) bekletenSiparisler[bekleten.neden].add(ad);
        continue;
      }
      if (hareket.length === 0) kalemKaynagiYok++;
      miktarsizKalem += k.miktarsiz; tutarsizKalem += k.tutarsiz;
      if (t.tutarBilinmiyor) tutarsizSiparis++;
      created++;
      // Cetpa'da silinmişti → notla geri gelir (sistem notu AYRI alan; kullanıcının iç notu `notes`a geri konur).
      const mezar = mezarlar.get(t.id);
      const geriGelis = mezar && mezar.geriGeldi !== true ? {
        sistemNotu: `Cetpa'da ${typeof mezar.silinmeGunu === 'string' ? mezar.silinmeGunu : 'bilinmeyen bir tarihte'} `
          + `${typeof mezar.silenAd === 'string' && mezar.silenAd ? mezar.silenAd : 'bir kullanıcı'} tarafından silinmişti — Mikro'dan yeniden geldi.`,
        ...(typeof mezar.silinenNot === 'string' && mezar.silinenNot ? { notes: mezar.silinenNot } : {}),
      } : {};
      batch.set(C.getAdminDb().collection('orders').doc(t.id), {
        ...t.doc,
        ...geriGelis,
        // Fatura tarihi sipariş tarihi olarak işlenir (kullanıcının isteği).
        createdAt: t.olusturmaTarihi ?? pgServerTimestamp(),
      });
      if (mezar && mezar.geriGeldi !== true) {
        batch.update(C.getAdminDb().collection('siparisMezarlari').doc(t.id), { geriGeldi: true, geriGelmeZamani: pgServerTimestamp() });
        geriGelen++;
        if (++ops >= 450) { await batch.commit(); batch = C.getAdminDb().batch(); ops = 0; }
      }
      if (++ops >= 450) { await batch.commit(); batch = C.getAdminDb().batch(); ops = 0; }
    }
    if (ops > 0) { await batch.commit(); batch = C.getAdminDb().batch(); ops = 0; }
    // Yönü okunamayan fatura varken (yonsuz > 0) iptal eşlemesi KOŞMAZ: o fatura geçerli kümede görünmez, "hem geçerli hem
    // iptal → dokunma" koruması onun için devre dışı kalırdı (son hakem 2026-09-25, PLAUSIBLE). Not bunu söyler.
    const iptalAtlandi = !yalnizKalem && yonsuz > 0;
    const iptal: IptalSonucu = yalnizKalem || iptalAtlandi ? BOS_IPTAL : await iptalEsle(mevcutSiparisler);
    const { iptalEdilen, iptalGeriAlinan, iptalBelirsiz } = iptal;
    if (ops > 0) await batch.commit();

    // (Ad `kalemKaynaksizNotu`: içe aktarılan `kaynaksizNotu` (fatura kaynağı yok) ile karışmasın; bu not KALEM kaynağı içindir.)
    const kalemKaynaksizNotu = kaynaksizBekleyen > 0
      ? `${kaynaksizBekleyen} MF siparişinin kalemi boş/eski ama stok hareketi yok — önce "Stok Hareketleri"ni çekin` : null;
    const not = (yalnizKalem
      ? [
          yenileTutarsiz > 0 ? `${yenileTutarsiz} kalemin tutarı çözülemiyor — yenilenirse '—' görünür` : null,
          yenileMiktarsiz > 0 ? `${yenileMiktarsiz} kalemin miktarı bilinmiyor` : null,
          kalemAzalan > 0 ? `${kalemAzalan} siparişte kalem sayısı AZALIYOR — örnekleri kontrol edin` : null,
          kalemKaynaksizNotu,
        ]
      : [
          siparisTuretmeNotu({ turetilen: created, tutarsiz: tutarsizSiparis, yonsuz,
            miktarsizKalem, tutarsizKalem, kalemKaynagiYok, pgYok: !pool }),
          cetpaSiparisineBagli > 0 ? `${cetpaSiparisineBagli} fatura Cetpa siparişine bağlı (ETTN) — türetilmedi` : null,
          // İki dal AYNI «N fatura bekletildi» alt dizesiyle ve `⚠` ile başlar (§ 9.A A6 — açılış tanısı satırı uyarılı gösterir).
          bekletilen.cari > 0
            ? `⚠ ${bekletilen.cari} fatura bekletildi: aynı müşterinin Mikro'ya gönderilmiş ama hangi faturaya karşılık geldiği bilinmeyen Cetpa siparişi var (${ilkBes([...bekletenSiparisler.cari])}) — Siparişler'de sonucu çözün ya da ETTN ekleyin; çözülünce sonraki koşuda türer`
            : null,
          bekletilen.carisiBilinmeyen > 0
            ? `⚠ ${bekletilen.carisiBilinmeyen} fatura bekletildi: carisi okunamayan, Mikro'ya gönderilmiş ve sonucu bilinmeyen Cetpa siparişi var (${ilkBes([...bekletenSiparisler.carisiBilinmeyen])}) — bu yüzden tarih koşulunu sağlayan TÜM yeni faturalar bekletildi; Siparişler'de sonucu çözün ya da ETTN ekleyin; çözülünce sonraki koşuda türer`
            : null,
          cariCeliskili.length > 0
            ? `⚠ ${cariCeliskili.length} fatura: ETTN bir Cetpa siparişiyle tutuyor ama carisi farklı (${ilkBes(cariCeliskili)}) — bağ kurulmadı; siparişin ETTN'sini denetleyin`
            : null,
          ettnTutmayan.length > 0 ? `ETTN'si hiçbir Mikro faturasıyla tutmayan Cetpa siparişi: ${ettnTutmayan.length} (${ilkBes(ettnTutmayan)})` : null,
          baglar.ettnsizFaturali.length > 0
            ? `ETTN'siz Cetpa faturalı sipariş: ${baglar.ettnsizFaturali.length} (${ilkBes(baglar.ettnsizFaturali)}) — hiçbir faturayla eşlenmedi (tahmin edilmez); faturası Mikro'da hangisi, kontrol edin`
            : null,
          bosDoldurulan > 0 ? `${bosDoldurulan} kalemsiz MF siparişinin kalemi dolduruldu` : null,
          geriGelen > 0 ? `${geriGelen} silinmiş MF siparişi Mikro'dan notla yeniden geldi` : null,
          ...iptalNotlari(iptal),
          iptalAtlandi ? `${yonsuz} faturanın yönü okunamadığı için iptal eşlemesi ATLANDI — faturaları yeniden çekin` : null,
          kalemYenilenecek > 0 ? `${kalemYenilenecek} MF siparişinin kalemi eski biçimde ya da Mikro'daki satırlarla TUTMUYOR (eksik/değişmiş) — Entegrasyon → "MF Sipariş Kalemlerini Yenile"` : null,
          kalemKaynaksizNotu,
        ]).filter(Boolean).join(' · ') || null;
    if (not?.startsWith('UYARI:')) console.warn('[faturadan-siparis]', not);
    if (onizleme) {
      return { tur: 'onizleme', govde: { kalemYenilenecek, kalemOrnek, yenileTutarsiz, yenileMiktarsiz,
        kalemAzalan, kaynaksizBekleyen, total: satisFaturalari.length, note: not } };
    }
    return {
      tur: 'tamam', created,
      denetimOzeti: `${created} sipariş türetildi, ${skipped} atlandı, ${onarilan} eski kayıt onarıldı, ${bosDoldurulan} kalemsiz sipariş dolduruldu, ${kalemYenilenen} siparişin kalemi yenilendi, ${iptalEdilen} iptal edildi, ${iptalGeriAlinan} iptali geri alındı (${satisFaturalari.length} satış faturası)${not ? ` — ${not}` : ''}`,
      govde: { created, skipped, onarilan, bosDoldurulan, iptalEdilen, iptalGeriAlinan, iptalBelirsiz, kalemYenilenecek, kalemYenilenen, kalemOrnek,
        yenileTutarsiz, yenileMiktarsiz, kalemAzalan, kaynaksizBekleyen, total: satisFaturalari.length,
        // `kalemsiz` alanı KALDIRILDI: MikroSyncPanel jenerik kartı yalnız `note`u basıyor
        // (handleExtraPull, MikroSyncPanel.tsx 328-333) — bu uyarı ekranda HİÇ GÖRÜNMÜYORDU.
        // Artık aynı cümle `note` içinde, diğer sayaçlarla birlikte.
        note: not },
    };
  }

  // requireStaff (2026-10-02, sipariş satır süzgeci): yalnız requireAuth'tu — dış rol (B2B / Bayi) /api/db süzgecini bu uçtan aşıyordu.
  // Rol kapısı (2026-10-10): iç personel şartına `orders` yazma eklendi (kural dış rol içerdiği için `requireStaff` KALIR) — uç `orders` yazar; çağıran yalnız Ayarlar paneli.
  app.post('/api/mikro/import/faturadan-siparis', C.requireAuth, C.requireMfaVerified, C.requireStaff, C.requireCollectionAccess('orders', 'write'), C.mikroLimiter, async (req: Request, res: Response) => {
    { const kilit = await yaziciyiIstegeBagla(C.getPgPool?.(), `mikro-import:${Date.now().toString(36)}`, res); if (kilit) return res.status(423).json({ success: false, error: `Bakım kilidi: ${kilit.aciklama} (${kilit.baslangic}) — veri bakımı bitince tekrar deneyin.` }); }   // lead yazıcısı: bakım scripti bunun bitmesini bekler (bakimKilidi.ts)
    const t0 = Date.now();
    try {
      const cid = await C.reqCompanyId(req);
      const r = await faturadanSiparisCalistir(cid, { kalemYenile: (req.body as { kalemYenile?: unknown } | undefined)?.kalemYenile });
      if (r.tur === 'faturaYok') return res.json({ success: true, created: 0, skipped: 0, total: 0, note: r.note, message: r.message });
      if (r.tur === 'onizleme') return res.json({ success: true, onizleme: true, ...r.govde, duration: Date.now() - t0 });
      await C.writeAuditLog(C.reqActor(req), 'Faturadan Sipariş', r.denetimOzeti);
      await C.writeSyncLog('faturadan-siparis', 'orders', String(r.created), true, null, null, Date.now() - t0, C.reqActor(req));
      res.json({ success: true, ...r.govde, duration: Date.now() - t0 });
    } catch (err) {
      console.error('[faturadan-siparis]', err);
      res.status(500).json({ success: false, error: err instanceof Error ? err.message : String(err) });
    }
  });

  // e-belge satırı → `eBelgeler` şeması: tek kaynak server/mikro/eBelge.ts (eBelgeNormalize/eBelgeleriNormalize).
  // Eski yerel işlev tutarı GEVŞEK regex'le (`/tutar|meblag|toplam/` — kdv_tutar / tutar_Guid de eşleşir) arayıp
  // okunamayan tutara ₺0 yazıyordu; artık ödenecek tutar en-spesifikten-genele seçilir, okunamazsa `tutar`
  // HİÇ yazılmaz ve yanıtın `note`una sayaç / okuma arızası uyarısı düşer.

  /** e-Belge durum belgesi (şartname «e-belge gece» EG4, 08.12.2026): kiracıya ait `settings/<cid>__gib`. DÖRT DÜZ blok, her biri
   *  `{ basarili, zaman, not }`; iç içe nesne YOK (`mergeDocData` sığ birleştirir: iç içe blokta tek yön yazımı öteki yönü silerdi).
   *  Her yazıcı YALNIZ kendi bloğunu yazar. Belgedeki eski `connected` / `lastCheck` alanları (ekrandan elle tıklanan anahtar)
   *  okunmaz ve yazılmaz. `settings` yalnız Yönetici / Müdür'e açık olduğu için ekranlar bu belgeyi `/api/db` ile DEĞİL,
   *  `GET /api/mikro/ebelge/ozet` ile okur (Muhasebe de görsün). */
  type EBelgeDurumBlogu = 'durumSorgu' | 'gelen' | 'eIrsaliyeGiden' | 'eIrsaliyeGelen';
  const EBELGE_DURUM_BLOKLARI: readonly EBelgeDurumBlogu[] = ['durumSorgu', 'gelen', 'eIrsaliyeGiden', 'eIrsaliyeGelen'];
  const eBelgeDurumBelgesi = (companyId: string) => C.getAdminDb().collection('settings').doc(`${companyId}${AYAR_AYRACI}gib`);
  /** Durum bloğunu yaz. Yazılamazsa çağıran DÜŞMEZ (uyarı basılır). Kiracı boşsa YAZILMAZ: `__gib` kimliği kiracısız sayılır
   *  (`ayarSahibi`) ve akış olayı bütün kiracılara giderdi. */
  async function eBelgeDurumYaz(companyId: string, blok: EBelgeDurumBlogu, basarili: boolean, not: string): Promise<void> {
    if (!companyId || !C.getAdminDb()) return;
    try {
      await eBelgeDurumBelgesi(companyId).set({ [blok]: { basarili, zaman: new Date().toISOString(), not: not.slice(0, 500) } }, { merge: true });
    } catch (e) { console.warn(`[ebelge/durum-kaydi] ${blok} yazılamadı:`, e instanceof Error ? e.message : String(e)); }
  }

  /** Belgenin kalıcı kimliği var mı: GİB UUID'si ya da belge numarası. */
  const eBelgeKimlikli = (k: Record<string, unknown>): boolean => !!(String(k.uuid || '').trim() || String(k.belgeNo || '').trim());

  /** Normalize edilmiş belgeleri eBelgeler'e yaz. UUID varsa doc id olur
   *  (idempotent — aynı belge tekrar çekilince kopyalanmaz).
   *  KİMLİKSİZ SATIR YAZILMAZ (EG2, 08.12.2026): UUID'si de belge numarası da okunamayan satıra eskiden RASTGELE kimlik veriliyordu;
   *  aynı satır her çekimde yeni belge oluyordu (gece çekiminde her gece birikirdi). Çağıran kimliksizleri `eBelgeKimlikli` ile sayar. */
  async function eBelgeYaz(
    kayitlar: Record<string, unknown>[], companyId: string,
  ): Promise<number> {
    if (!C.getAdminDb() || !kayitlar.length) return 0;
    let batch = C.getAdminDb().batch(); let ops = 0, n = 0;
    for (const k of kayitlar) {
      const uuid = String(k.uuid || '').trim();
      const belgeNo = String(k.belgeNo || '').trim();
      if (!uuid && !belgeNo) continue;
      // UUID (GİB ETTN) küresel benzersizdir, doğrudan id olabilir. belgeNo
      // DEĞİLDİR ("EF-2026-0001" her firmada olabilir) — docs tablosunun PK'sı
      // (coll,id) olduğu için kiracı öneki olmadan iki firma birbirinin
      // belgesini ezer. Bu, recurringBilling'de bir kez yaşandı.
      const id = uuid || `${companyId}__${k.yon}-${belgeNo}`;
      batch.set(C.getAdminDb().collection('eBelgeler').doc(id.replace(/[/\\]/g, '_')), {
        ...k, companyId, syncedAt: pgServerTimestamp(),
      }, { merge: true });
      n++;
      if (++ops >= 450) { await batch.commit(); batch = C.getAdminDb().batch(); ops = 0; }
    }
    if (ops > 0) await batch.commit();
    return n;
  }

  // e-belge satırı → `eBelgeler` şeması: tek kaynak server/mikro/eBelge.ts (yukarıdaki not).
  /** Ortak e-belge liste çekimi (EG1): elle uç ve 03:20 gece adımı AYNI gövdeyi koşar. `req` almaz, denetim satırı YAZMAZ (uçtaki
   *  `writeAuditLog` uçta kalır; gecede tek denetim `geceGunlugu` içindekidir).
   *    • «Yarım liste yazılmaz»: bir sayfa hata verirse o çekimde HİÇBİR belge yazılmaz (`mikroHata`).
   *    • Mikro satır döndürdüğü hâlde satırların HEPSİ kimliksizse bu veri değil OKUMA ARIZASIDIR (alan adı değişmiş): `okumaArizasi`.
   *      Kısmi kimliksizde sonuç `tamam` kalır, nota «⚠ K satır kimliksiz, yazılmadı» eklenir.
   *    • Mikro hatasız yanıt verdi, `Data` dolu ama içinde satır DİZİSİ yoksa bu da `okumaArizasi`dır (EK1); boş dizi / boş nesne meşru «0 kayıt».
   *    • Sayfa tavanına (50) ulaşan çekim `tamam` kalır, nota «⚠ SAYFA TAVANINA ÇARPTI, veri eksik olabilir» eklenir (EK2).
   *    • `sonZaman` (epoch ms; YALNIZ gece verir, EG6 süre bütçesi): her sayfa çağrısından ÖNCE bakılır; dolduysa hiçbir belge
   *      yazılmadan `mikroHata` «süre bütçesi doldu». Sayfa başına seçeneksiz `mikroPost` (genel zaman aşımı 30 sn) × 50 sayfa
   *      bütçesiz 25 dk sürebilirdi.
   *    • Durum bloğunu (EG4) işlev KENDİ yazar: `basarili` yalnız `tamam` iken true. İstisnada blok başarısız yazılır, istisna
   *      çağırana ulaşır. Mikro'dan yalnız OKUMA. */
  type EBelgeCekimSonucu =
    | { tur: 'tamam'; yazilan: number; kimliksiz: number; not: string | null }
    | { tur: 'mikroHata'; mesaj: string }
    | { tur: 'okumaArizasi'; satir: number; mesaj: string };
  const EBELGE_SAYFA = 100;
  const EBELGE_SAYFA_TAVANI = 50;
  async function eBelgeListeCek(p: {
    tur: 'e-fatura' | 'e-irsaliye'; yon: 'gelen' | 'giden';
    companyId: string; blok: EBelgeDurumBlogu; hataOneki: string; etiket: string; sonZaman?: number;
  } & ({ yontem: 'GelenFaturalarV2'; govde: GelenFaturalarGovdesi } | { yontem: 'EIrsaliyeListesiV2'; govde: EIrsaliyeListesiGovdesi })): Promise<EBelgeCekimSonucu> {
    const bitir = async (s: EBelgeCekimSonucu): Promise<EBelgeCekimSonucu> => {
      await eBelgeDurumYaz(p.companyId, p.blok, s.tur === 'tamam', s.tur === 'tamam' ? `${s.yazilan} kayıt${s.not ? ` — ${s.not}` : ''}` : s.mesaj);
      return s;
    };
    try {
      const tumu: Record<string, unknown>[] = [];
      let tavanaCarpti = false;
      for (let index = 0; index < EBELGE_SAYFA_TAVANI; index++) {
        if (p.sonZaman !== undefined && Date.now() >= p.sonZaman) return await bitir({ tur: 'mikroHata', mesaj: `süre bütçesi doldu (${index} sayfa okundu)` });
        // ZARF İÇİ (EG12, 08.12.2026): Mikro API belgesinde bu iki liste yönteminin parametreleri (IlkTarih, SonTarih, Size, Index …)
        // `Mikro` nesnesinin İÇİNDEDİR. 30.07.2026'dan beri zarfın DIŞINDA gönderiliyordu: Mikro tarih aralığını görmüyor, her
        // çağrıya «İstenilen aralıktaki kayıtlar getirilirken hata oluştu» diyordu (e-Belge Merkezi «Gelen» hiç çalışmadı).
        const sayfa = { Size: EBELGE_SAYFA, Index: index };
        const { ok, data } = p.yontem === 'GelenFaturalarV2' ? await gelenFaturalar(p.govde, sayfa) : await eIrsaliyeListesi(p.govde, sayfa);
        const r0 = ((data as Record<string, unknown>)?.result as Record<string, unknown>[])?.[0];
        // Hiçbir şey yazma — yarım liste "tam liste" gibi görünmesin.
        if (!ok || !r0 || r0.IsError) return await bitir({ tur: 'mikroHata', mesaj: `${p.hataOneki}: ${mikroHata(data)}` });
        const rows = mikroSatirlar(data);
        if (!rows.length) {
          // «Satır dizisi boş» (meşru 0 kayıt) ≠ «yanıt dolu, satır dizisi bulunamadı» (EK1): bu iki yöntemin BAŞARILI yanıt şekli
          // canlıda hiç ölçülmedi (Ö2, Ö5). Satırlar sarmalsız düz dizi gelirse (`Data: [{UUID…}, …]`) `mikroSatirlar` dış diziyi
          // sarmal sayıp [] döner; koruma olmasa çekim sessizce «0 kayıt, başarılı» yazardı. Boş dizi / boş nesne meşru 0'dır.
          const d = (r0.Data ?? r0.data ?? {}) as unknown;
          const parcalar = (Array.isArray(d) ? d : [d]).filter((x): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x));
          const diziVar = (Array.isArray(d) && d.some(Array.isArray)) || parcalar.some(x => Object.values(x).some(Array.isArray));
          const anahtarlar = [...new Set(parcalar.flatMap(x => Object.keys(x)))];
          if (!diziVar && anahtarlar.length) return await bitir({ tur: 'okumaArizasi', satir: 0, mesaj: `Mikro yanıtında satır dizisi bulunamadı (Data anahtarları: ${anahtarlar.slice(0, 8).join(', ')})` });
          break;
        }
        tumu.push(...rows);
        if (rows.length < EBELGE_SAYFA) break;
        if (index === EBELGE_SAYFA_TAVANI - 1) tavanaCarpti = true;
      }
      const n = eBelgeleriNormalize(tumu, p.tur, p.yon);
      if (n.okumaArizasi) console.warn(`[${p.etiket}] okuma arızası:`, n.not);
      const kimlikli = n.kayitlar.filter(eBelgeKimlikli);
      const kimliksiz = n.kayitlar.length - kimlikli.length;
      if (n.kayitlar.length > 0 && kimlikli.length === 0) {
        const mesaj = `${n.kayitlar.length} satırın hiçbirinde UUID / belge no okunamadı — Mikro alan adlarını kontrol edin`;
        console.warn(`[${p.etiket}] okuma arızası:`, mesaj);
        return await bitir({ tur: 'okumaArizasi', satir: n.kayitlar.length, mesaj });
      }
      const yazilan = await eBelgeYaz(kimlikli, p.companyId);
      // Sayfa tavanı (EK2): 50 sayfanın hepsi dolu geldiyse liste kesilmiş olabilir; koşu başarılı kalır, not uyarır (dosyadaki `tavanaCarpti` deseni).
      const notlar = [n.not, kimliksiz > 0 ? `⚠ ${kimliksiz} satır kimliksiz, yazılmadı` : null, tavanaCarpti ? '⚠ SAYFA TAVANINA ÇARPTI, veri eksik olabilir' : null].filter((x): x is string => !!x);
      return await bitir({ tur: 'tamam', yazilan, kimliksiz, not: notlar.length ? notlar.join(' · ') : null });
    } catch (e) {
      await eBelgeDurumYaz(p.companyId, p.blok, false, (e instanceof Error ? e.message : String(e)).slice(0, 200));
      throw e;
    }
  }
  /** Gelen e-fatura listesi (GİB gelen kutusu, `GelenFaturalarV2`). */
  const eBelgeGelenCek = (companyId: string, ilk: string, son: string, vkn: string, sonZaman?: number): Promise<EBelgeCekimSonucu> =>
    eBelgeListeCek({ yontem: 'GelenFaturalarV2', govde: { IlkTarih: ilk, SonTarih: son, GIBFaturaNo: '', VKNo: vkn }, tur: 'e-fatura', yon: 'gelen',
      companyId, blok: 'gelen', hataOneki: 'Gelen e-fatura listesi alınamadı', etiket: 'ebelge/gelen', sonZaman });
  /** e-İrsaliye listesi (`EIrsaliyeListesiV2`; EIrsaliyeTipi 0 = giden, 1 = gelen). Her yön KENDİ durum bloğunu yazar. */
  const eBelgeIrsaliyeCek = (companyId: string, ilk: string, son: string, yon: 'gelen' | 'giden', sonZaman?: number): Promise<EBelgeCekimSonucu> =>
    eBelgeListeCek({ yontem: 'EIrsaliyeListesiV2', govde: { IlkTarih: ilk, SonTarih: son, EIrsaliyeTipi: yon === 'gelen' ? 1 : 0 }, tur: 'e-irsaliye', yon,
      companyId, blok: yon === 'gelen' ? 'eIrsaliyeGelen' : 'eIrsaliyeGiden', hataOneki: 'e-İrsaliye listesi alınamadı', etiket: 'ebelge/eirsaliye', sonZaman });

  /** POST /api/mikro/ebelge/gelen — GİB'den gelen e-faturaları listele → eBelgeler
   *  Body: { ilkTarih?: 'YYYY-MM-DD', sonTarih?: 'YYYY-MM-DD', vkn?: string } */
  // Rol kapısı (2026-10-10): yalnız kimlik + MFA idi — dış rol (B2B / Bayi) ve rolsüz hesap dâhil oturum açmış herkese açıktı.
  // Karar turu (2026-10-11, K6): İ1 — uç `eBelgeler`'e yazar → yazma kapısı; kilitlenen: Satış, Lojistik (bilerek — İ5: gelen e-fatura tedarikçi fatura numarasını taşır).
  app.post('/api/mikro/ebelge/gelen', C.requireAuth, C.requireMfaVerified, C.requireCollectionAccess('eBelgeler', 'write'), C.mikroLimiter, async (req: Request, res: Response) => {
    if (!(await getMikroCreds())) return res.status(503).json({ success: false, notConfigured: true });
    if (!C.getAdminDb()) return res.status(503).json({ success: false, error: 'Firebase Admin başlatılamadı.' });
    const t0 = Date.now();
    const ilk = sqlTarih(req.body?.ilkTarih, `${new Date().getFullYear()}-01-01`);
    const son = sqlTarih(req.body?.sonTarih, mikroBugun());
    const vkn = String(req.body?.vkn ?? '').replace(/\D/g, '').slice(0, 11);
    try {
      const s = await eBelgeGelenCek(await C.reqCompanyId(req), ilk, son, vkn);
      if (s.tur !== 'tamam') return res.status(502).json({ success: false, error: s.mesaj });
      await C.writeAuditLog(C.reqActor(req), 'Gelen e-Fatura Listesi', `${s.yazilan} belge (${ilk} → ${son})${s.not ? ' — ' + s.not : ''}`);
      res.json({ success: true, total: s.yazilan, ilkTarih: ilk, sonTarih: son, ...(s.not ? { note: s.not } : {}), duration: Date.now() - t0 });
    } catch (err) {
      console.error('[ebelge/gelen]', err);
      res.status(500).json({ success: false, error: 'Gelen e-fatura listesi alınamadı.' });
    }
  });

  // GİDEN e-fatura / e-arşiv ÇEKME UCU KALDIRILDI (şartname «e-belge gece» EG3, 08.12.2026). `/api/mikro/ebelge/giden`
  // `EBELGE_EVRAK_HAREKETLERI` tablosunu okuyordu; o tablo giden belge listesi DEĞİL, e-belgenin ödeme / sevk ek bilgisidir (canlıda
  // 40 satır, `ebh_*` kolonları) ve uç tarih süzgecini `ebh_gonderi_tarihi` üstünden kurduğu için hiç satır dönmüyordu. Giden
  // e-Fatura / e-Arşiv'in kaynağı fatura aynasıdır (`mikroFaturalar`; her gece çekilir, GİB durumu gece taramasıyla işlenir):
  // e-Belge Merkezi onu doğrudan okur (istemci `utils/ebelge/gidenBelgeler`), kopya yazılmaz.

  /** POST /api/mikro/ebelge/eirsaliye — e-irsaliye listesi → eBelgeler
   *  Body: { ilkTarih?, sonTarih?, yon?: 'gelen'|'giden' }  (EIrsaliyeTipi 0=giden, 1=gelen) */
  // Rol kapısı (2026-10-10): yalnız kimlik + MFA idi — dış rol (B2B / Bayi) ve rolsüz hesap dâhil oturum açmış herkese açıktı.
  // Karar turu (2026-10-11, K6): İ1 — uç `eBelgeler`'e yazar → yazma kapısı; kilitlenen: Satış, Lojistik (bilerek).
  app.post('/api/mikro/ebelge/eirsaliye', C.requireAuth, C.requireMfaVerified, C.requireCollectionAccess('eBelgeler', 'write'), C.mikroLimiter, async (req: Request, res: Response) => {
    if (!(await getMikroCreds())) return res.status(503).json({ success: false, notConfigured: true });
    if (!C.getAdminDb()) return res.status(503).json({ success: false, error: 'Firebase Admin başlatılamadı.' });
    const t0 = Date.now();
    const ilk = sqlTarih(req.body?.ilkTarih, `${new Date().getFullYear()}-01-01`);
    const son = sqlTarih(req.body?.sonTarih, mikroBugun());
    const yon: 'gelen' | 'giden' = req.body?.yon === 'gelen' ? 'gelen' : 'giden';
    try {
      const s = await eBelgeIrsaliyeCek(await C.reqCompanyId(req), ilk, son, yon);
      if (s.tur !== 'tamam') return res.status(502).json({ success: false, error: s.mesaj });
      await C.writeAuditLog(C.reqActor(req), 'e-İrsaliye Listesi', `${s.yazilan} belge (${yon}, ${ilk} → ${son})${s.not ? ' — ' + s.not : ''}`);
      res.json({ success: true, total: s.yazilan, yon, ...(s.not ? { note: s.not } : {}), duration: Date.now() - t0 });
    } catch (err) {
      console.error('[ebelge/eirsaliye]', err);
      res.status(500).json({ success: false, error: 'e-İrsaliye listesi alınamadı.' });
    }
  });

  /** GET /api/mikro/ebelge/ozet — e-belge durum belgesinin dört bloğu (EG5, 08.12.2026): Pano E-Belge kartı ve e-Belge Merkezi
   *  rozeti buradan okur. Çağıranın kiracısının belgesinden YALNIZ blokları döner (yoksa `null`); eski `connected` alanı DÖNMEZ.
   *  ZİNCİR: kimlik + `eBelgeler` OKUMA (Yönetici, Müdür, Muhasebe = e-Belge sekmesini gören roller). MFA halkası ve hız sınırı
   *  YOK (bilerek): salt okuma, yalnız PostgreSQL, Mikro'ya istek yok (emsal `GET /api/mikro/tablolar`). */
  app.get('/api/mikro/ebelge/ozet', C.requireAuth, C.requireCollectionAccess('eBelgeler', 'read'), async (req: Request, res: Response) => {
    if (!C.getAdminDb()) return res.status(503).json({ success: false, error: 'Firebase Admin başlatılamadı.' });
    try {
      const cid = await C.reqCompanyId(req);
      const snap = cid ? await eBelgeDurumBelgesi(cid).get() : null;
      const d = (snap?.exists ? snap.data() : undefined) ?? {};
      const blok = (v: unknown): { basarili: boolean; zaman: string; not: string } | null => {
        if (!v || typeof v !== 'object') return null;
        const o = v as Record<string, unknown>;
        if (typeof o.basarili !== 'boolean' || typeof o.zaman !== 'string') return null;
        return { basarili: o.basarili, zaman: o.zaman, not: typeof o.not === 'string' ? o.not : '' };
      };
      res.json({ success: true, ...Object.fromEntries(EBELGE_DURUM_BLOKLARI.map(b => [b, blok((d as Record<string, unknown>)[b])])) });
    } catch (err) {
      console.error('[ebelge/ozet]', err);
      res.status(500).json({ success: false, error: 'e-Belge durumu okunamadı.' });
    }
  });

  /** POST /api/mikro/ebelge/durum — GİB durum sorgusu (EBelgeDurumSorgulamaV2)
   *  Body: { uuid: string, tur?: 'e-fatura'|'e-arsiv', yon?: 'gelen'|'giden' } */
  // Rol kapısı (2026-10-10): yalnız kimlik + MFA idi — dış rol (B2B / Bayi) ve rolsüz hesap dâhil oturum açmış herkese açıktı. Uç `eBelgeler` yazar → `eBelgeler` yazma.
  app.post('/api/mikro/ebelge/durum', C.requireAuth, C.requireMfaVerified, C.requireCollectionAccess('eBelgeler', 'write'), C.mikroLimiter, async (req: Request, res: Response) => {
    if (!(await getMikroCreds())) return res.status(503).json({ success: false, notConfigured: true });
    const uuid = String(req.body?.uuid ?? '').trim();
    if (!/^[0-9a-fA-F-]{36}$/.test(uuid)) return res.status(400).json({ success: false, error: 'Geçerli bir UUID gerekli.' });
    try {
      const { ok, data } = await eBelgeDurumSorgulama({
        EBelge: {
          EFaturaTipi: req.body?.yon === 'gelen' ? 1 : 0,   // 0 gönderilen, 1 gelen
          EBelgeTipi:  req.body?.tur === 'e-arsiv' ? 1 : 0, // 0 e-fatura, 1 e-arşiv
          UUID: uuid,
        },
      });
      const r0 = ((data as Record<string, unknown>)?.result as Record<string, unknown>[])?.[0];
      if (!ok || !r0 || r0.IsError) return res.status(502).json({ success: false, error: mikroHata(data) });
      const d = (r0.Data ?? {}) as Record<string, unknown>;
      // Durumu belgeye işle — GERÇEK alanlarla (ölçüm 2026-09-28/10-02: BelgeDurumKodu / BelgeDurumAciklamasi / GIBDurumKodu …;
      // eskiden aranan `Durum` / `DurumKodu` yanıtta YOK, yani bu yazım hiç çalışmıyordu). Alan yoksa UYDURMA: hiçbir şey yazılmaz.
      const durum = gibDurumCoz(d, req.body?.tur === 'e-arsiv' ? 1 : 0);
      if (C.getAdminDb() && durum) {
        // SAHİPLİK: doc id ham UUID olduğu için başka bir kiracının belgesinin
        // UUID'sini bilen biri onun kaydını değiştirebilirdi. Var olan kaydın
        // companyId'si farklıysa yerel yazmayı ATLA (Mikro yanıtı yine döner).
        const mevcut = await C.getAdminDb().collection('eBelgeler').doc(uuid).get().catch(() => null);
        const sahibi = mevcut?.exists ? (mevcut.data()?.companyId as string | undefined) : undefined;
        const cid = await C.reqCompanyId(req);
        if (!sahibi || sahibi === cid) {
          await C.getAdminDb().collection('eBelgeler').doc(uuid).set({
            companyId: cid,
            gibDurumu: durum.belgeAciklama,
            gibDurumKodu: durum.belgeKodu,
            gibRed: gibRedMi(durum),
            gibSorguZamani: pgServerTimestamp(),
          }, { merge: true }).catch(() => { /* yazamazsak sorgu sonucu yine döner */ });
        }
      }
      res.json({ success: true, data: d });
    } catch (err) {
      console.error('[ebelge/durum]', err);
      res.status(500).json({ success: false, error: 'Durum sorgulanamadı.' });
    }
  });

  /** GET /api/mikro/ebelge/mukellef/:vkn — VKN e-fatura mükellefi mi?
   *  Fatura kesilirken e-fatura mı e-arşiv mi seçileceğini belirler. */
  // Rol kapısı (2026-10-10): yalnız kimlikti — dış rol Cetpa'nın Mikro kimliğiyle mükellef sorgulayabiliyordu.
  app.get('/api/mikro/ebelge/mukellef/:vkn', C.requireAuth, C.requireStaff, C.mikroLimiter, async (req: Request, res: Response) => {
    if (!(await getMikroCreds())) return res.status(503).json({ success: false, notConfigured: true });
    const vkn = String(req.params.vkn ?? '').replace(/\D/g, '');
    if (vkn.length !== 10 && vkn.length !== 11) {
      return res.status(400).json({ success: false, error: 'VKN 10, TCKN 11 haneli olmalı.' });
    }
    try {
      const { ok, data } = await eMukellefSorgulama({ EMukellef: { VKN_TCKN: vkn } });
      const r0 = ((data as Record<string, unknown>)?.result as Record<string, unknown>[])?.[0];
      if (!ok || !r0 || r0.IsError) return res.status(502).json({ success: false, error: mikroHata(data) });
      res.json({ success: true, vkn, data: r0.Data ?? {} });
    } catch (err) {
      console.error('[ebelge/mukellef]', err);
      res.status(500).json({ success: false, error: 'Mükellef sorgulanamadı.' });
    }
  });

  /** Mikro e-belge yanıtından belge gövdesini (base64 PDF / UBL XML) çıkar.
   *  Alan adı Mikro sürümüne göre değiştiği için en uzun string alan aranır. */
  const ebelgeGovdesi = (data: unknown, minUzunluk: number): string | null => {
    if (typeof data === 'string') return data.length > minUzunluk ? data : null;
    if (data && typeof data === 'object') {
      for (const v of Object.values(data)) {
        if (typeof v === 'string' && v.length > minUzunluk) return v;
      }
    }
    return null;
  };

  /** Mikro "başarılı ama BOŞ" dönebiliyor: IsError=false, Data={} — istek kabul
   *  edilmiş ama belge gelmemiştir. Bunu success:true olarak geçirirsek istemci
   *  "Yanıt beklenen biçimde değil" gibi anlamsız bir hata gösteriyor. Gerçek
   *  sebebi burada, tek yerde söylüyoruz (iki uç da aynı metni kullanır). */
  const EBELGE_BOS_HATA =
    'Mikro isteği kabul etti ama belge içeriği dönmedi. En olası neden: Mikro SRV ' +
    'kullanıcısında GİB e-fatura yetkisi yok (aynı kök neden e-belge uçlarındaki ' +
    '400 hatalarını da açıklıyor). Mikro tarafında SRV kullanıcısına e-belge ' +
    'yetkisi verildikten sonra tekrar deneyin.';

  /** POST /api/mikro/ebelge/pdf — belgenin RESMİ PDF'i (base64)
   *  Body: { uuid?: string, faturaGuid?: string }
   *  uuid → GelenFaturaPdfV2 (gelen), faturaGuid → FaturaPdfV2 (giden).
   *  Not: uygulamanın jsPDF çıktısı resmi nüsha DEĞİLDİR; bu uç gerçek olanı verir. */
  // Rol kapısı (2026-10-10): yalnız kimlik + MFA idi — dış rol (B2B / Bayi) ve rolsüz hesap dâhil oturum açmış herkese açıktı.
  // Karar turu (2026-10-11, K7 / H1 / İ5): alış belgesi muhasebenindir → İKİ YÖNDE de tek sabit `mikroFaturalar` okuma kapısı; kilitlenen: Satış, Lojistik, Satın Alma (bilerek).
  // «Giden belge Satış'a açık» dalı BİLEREK yazılmadı: sunucu belgenin yönünü bilemez (bu gövdede yön alanı yok; `uuid` giden belgede de gelir). Doğrulanmış yönle Satış'a satış faturası PDF'i ayrı iş.
  app.post('/api/mikro/ebelge/pdf', C.requireAuth, C.requireMfaVerified, C.requireCollectionAccess('mikroFaturalar', 'read'), C.mikroLimiter, async (req: Request, res: Response) => {
    if (!(await getMikroCreds())) return res.status(503).json({ success: false, notConfigured: true });
    const uuid = String(req.body?.uuid ?? '').trim();
    const guid = String(req.body?.faturaGuid ?? '').trim();
    const gecerli = (v: string) => /^[0-9a-fA-F-]{36}$/.test(v);
    if (!gecerli(uuid) && !gecerli(guid)) {
      return res.status(400).json({ success: false, error: 'uuid (gelen) veya faturaGuid (giden) gerekli.' });
    }
    try {
      const { ok, data } = gecerli(uuid)
        ? await gelenFaturaPdf({ UUID: uuid })
        : await faturaPdf({ Fatura_Guid: guid });
      const r0 = ((data as Record<string, unknown>)?.result as Record<string, unknown>[])?.[0];
      if (!ok || !r0 || r0.IsError) return res.status(502).json({ success: false, error: mikroHata(data) });
      if (!ebelgeGovdesi(r0.Data, 500)) return res.status(502).json({ success: false, error: EBELGE_BOS_HATA });
      res.json({ success: true, data: r0.Data });
    } catch (err) {
      console.error('[ebelge/pdf]', err);
      res.status(500).json({ success: false, error: 'PDF alınamadı.' });
    }
  });

  /** POST /api/mikro/ebelge/xml — belgenin resmi UBL/XML'i (EBelgeXMLV2)
   *  Body: { uuid, tur?: 'e-fatura'|'e-arsiv'|'e-irsaliye', yon?: 'gelen'|'giden' }
   *
   *  XML, e-belgenin YASAL aslıdır (PDF yalnız görüntüsüdür). Mali müşavire
   *  gönderirken veya arşivlerken istenen budur.
   *  Spec: EFaturaTipi 0=gönderilen 1=gelen · EBelgeTipi 0=EFatura 1=EArsiv 2=EIrsaliye
   */
  // Rol kapısı (2026-10-10): yalnız kimlik + MFA idi — dış rol (B2B / Bayi) ve rolsüz hesap dâhil oturum açmış herkese açıktı.
  // Karar turu (2026-10-11, K7 / H1 / İ5): alış belgesi muhasebenindir → İKİ YÖNDE de tek sabit `mikroFaturalar` okuma kapısı; kilitlenen: Satış, Lojistik, Satın Alma (bilerek).
  // Gövdedeki `yon` istemci BEYANIDIR (Mikro'ya `EFaturaTipi` olarak gider) — kapı kararına GİRMEZ.
  app.post('/api/mikro/ebelge/xml', C.requireAuth, C.requireMfaVerified, C.requireCollectionAccess('mikroFaturalar', 'read'), C.mikroLimiter, async (req: Request, res: Response) => {
    if (!(await getMikroCreds())) return res.status(503).json({ success: false, notConfigured: true });
    const uuid = String(req.body?.uuid ?? '').trim();
    if (!/^[0-9a-fA-F-]{36}$/.test(uuid)) return res.status(400).json({ success: false, error: 'Geçerli bir UUID gerekli.' });
    const belgeTipi = req.body?.tur === 'e-arsiv' ? 1 : req.body?.tur === 'e-irsaliye' ? 2 : 0;
    try {
      const { ok, data } = await eBelgeXml({
        EBelge: {
          EFaturaTipi: req.body?.yon === 'gelen' ? 1 : 0,
          EBelgeTipi:  belgeTipi,
          UUID: uuid,
        },
      });
      const r0 = ((data as Record<string, unknown>)?.result as Record<string, unknown>[])?.[0];
      if (!ok || !r0 || r0.IsError) return res.status(502).json({ success: false, error: mikroHata(data) });
      if (!ebelgeGovdesi(r0.Data, 200)) return res.status(502).json({ success: false, error: EBELGE_BOS_HATA });
      res.json({ success: true, data: r0.Data });
    } catch (err) {
      console.error('[ebelge/xml]', err);
      res.status(500).json({ success: false, error: 'XML alınamadı.' });
    }
  });

  /** POST /api/mikro/ebelge/earsiv-iptal — e-arşiv faturası iptali (EArsivIptalV2)
   *  Body: { uuid, iptalAciklamasi, iptalTarihi?, faturaSilinsin? }
   *  Yasal işlem — MFA istenir. */
  // Rol kapısı (2026-10-10): yalnız kimlik + MFA idi — dış rol (B2B / Bayi) ve rolsüz hesap dâhil oturum açmış herkese açıktı. Yasal işlem (GİB) → fatura yazma kapısı (`eBelgeler` yazma).
  app.post('/api/mikro/ebelge/earsiv-iptal', C.requireAuth, C.requireMfaVerified, C.requireCollectionAccess('eBelgeler', 'write'), C.mikroLimiter, async (req: Request, res: Response) => {
    if (!(await getMikroCreds())) return res.status(503).json({ success: false, notConfigured: true });
    const uuid = String(req.body?.uuid ?? '').trim();
    const aciklama = String(req.body?.iptalAciklamasi ?? '').trim();
    if (!/^[0-9a-fA-F-]{36}$/.test(uuid)) return res.status(400).json({ success: false, error: 'Geçerli bir UUID gerekli.' });
    if (!aciklama) return res.status(400).json({ success: false, error: 'İptal açıklaması zorunlu.' });
    try {
      const { ok, data } = await mikroPost('EArsivIptalV2', {
        EArsiv: {
          UUID: uuid,
          IptalTarihi: sqlTarih(req.body?.iptalTarihi, mikroBugun()),
          IptalAciklamasi: aciklama,
          FaturaSilinsin: req.body?.faturaSilinsin === true ? 'true' : 'false',
        },
      }, true, MIKRO_YAZIM_SECENEGI);
      const r0 = ((data as Record<string, unknown>)?.result as Record<string, unknown>[])?.[0];
      // Stub (HTTP başarılı + `result` yok): iptal Mikro'da işlenmiş OLABİLİR — kullanıcıya bunu söyleyen metin (K0a).
      if (!ok || !r0 || r0.IsError) return res.status(502).json({ success: false, error: ok && mikroStubMu(data) ? MIKRO_STUB_METNI : mikroHata(data) });
      if (C.getAdminDb()) {
        // Sahiplik kontrolü — bkz. /ebelge/durum'daki aynı gerekçe.
        const mevcut = await C.getAdminDb().collection('eBelgeler').doc(uuid).get().catch(() => null);
        const sahibi = mevcut?.exists ? (mevcut.data()?.companyId as string | undefined) : undefined;
        const cid = await C.reqCompanyId(req);
        if (!sahibi || sahibi === cid) {
          await C.getAdminDb().collection('eBelgeler').doc(uuid).set({
            companyId: cid, durum: 'İptal', iptalAciklamasi: aciklama, iptalZamani: pgServerTimestamp(),
          }, { merge: true }).catch(() => {});
        }
      }
      await C.writeAuditLog(C.reqActor(req), 'e-Arşiv İptal', `${uuid} iptal edildi: ${aciklama}`);
      res.json({ success: true, data: r0.Data ?? {} });
    } catch (err) {
      console.error('[ebelge/earsiv-iptal]', err);
      res.status(500).json({ success: false, error: 'e-Arşiv iptali başarısız.' });
    }
  });

  // ── Mikro Gelen e-Fatura Kabul / Ret ────────────────────────────────────────
  // POST /api/mikro/gelen-fatura/kabul  — GİB üzerinden gelen e-faturayı kabul et
  // POST /api/mikro/gelen-fatura/ret    — GİB üzerinden gelen e-faturayı reddet
  // Body: { faturaGuid: string, firebaseId?: string }   (ret için: aciklama?: string)
  // Endpoint'ler Mikro destek tarafından 2026-06-11'de onaylandı.

  // Rol kapısı (2026-10-10): yalnız kimlik + MFA idi — dış rol (B2B / Bayi) ve rolsüz hesap dâhil oturum açmış herkese açıktı. Yasal işlem (GİB) → fatura yazma kapısı (`mikroFaturalar` yazma).
  app.post('/api/mikro/gelen-fatura/kabul', C.requireAuth, C.requireMfaVerified, C.requireCollectionAccess('mikroFaturalar', 'write'), async (req: Request, res: Response) => {
    if (!(await getMikroCreds())) return res.status(503).json({ success: false, notConfigured: true });
    const parsed = C.validate(GelenFaturaActionSchema, req.body, res);
    if (!parsed) return;
    const { faturaGuid, firebaseId } = parsed;
    { const sahip = await belgeSahipligi('mikroFaturalar', firebaseId, await C.reqCompanyId(req));
      if (sahip === 'yabanci' || sahip === 'yok') return res.status(404).json(YABANCI_BELGE); }   // GİB'e gitmeden ÖNCE
    const t0 = Date.now();
    try {
      const { ok, data, status } = await mikroPost('GelenFaturalarKabulV2', { FaturaGuid: faturaGuid }, false, MIKRO_YAZIM_SECENEGI);
      const envelope = (data as Record<string, unknown>)?.result as Record<string, unknown>[] | undefined;
      const r0       = envelope?.[0] as Record<string, unknown> | undefined;
      const isOk     = ok && !!r0 && !r0.IsError; // r0 YOKSA basari DEGIL: result anahtarsiz 200 (stub/"Api Server Error") eskiden basari sayiliyordu (C13)
      const errorMsg = isOk ? null : yazimHataMetni(ok, status, data);   // stub → «OLABİLİR» iletisi (K0a)

      await C.writeSyncLog('GelenFaturalarKabulV2', 'gelenFatura', faturaGuid, isOk, faturaGuid, errorMsg, Date.now() - t0, C.reqActor(req));

      if (C.getAdminDb() && firebaseId && isOk) {
        await C.getAdminDb().collection('mikroFaturalar').doc(firebaseId).set({
          companyId: await C.reqCompanyId(req),
          gibDurumu: 'kabul',
          gibKabulAt: pgServerTimestamp(),
        }, { merge: true });
      }

      res.json({ success: isOk, data: r0?.Data ?? null, duration: Date.now() - t0, error: errorMsg });
    } catch (err) {
      res.status(500).json({ success: false, error: err instanceof Error ? err.message : String(err) });
    }
  });

  // Rol kapısı (2026-10-10): yalnız kimlik + MFA idi — dış rol (B2B / Bayi) ve rolsüz hesap dâhil oturum açmış herkese açıktı. Yasal işlem (GİB) → fatura yazma kapısı (`mikroFaturalar` yazma).
  app.post('/api/mikro/gelen-fatura/ret', C.requireAuth, C.requireMfaVerified, C.requireCollectionAccess('mikroFaturalar', 'write'), async (req: Request, res: Response) => {
    if (!(await getMikroCreds())) return res.status(503).json({ success: false, notConfigured: true });
    const parsed = C.validate(GelenFaturaActionSchema, req.body, res);
    if (!parsed) return;
    const { faturaGuid, aciklama, firebaseId } = parsed;
    { const sahip = await belgeSahipligi('mikroFaturalar', firebaseId, await C.reqCompanyId(req));
      if (sahip === 'yabanci' || sahip === 'yok') return res.status(404).json(YABANCI_BELGE); }   // GİB'e gitmeden ÖNCE
    const t0 = Date.now();
    try {
      const { ok, data, status } = await mikroPost('GelenFaturalarRedV2', {
        FaturaGuid: faturaGuid,
        Aciklama:   aciklama || 'Fatura reddedildi.',
      }, false, MIKRO_YAZIM_SECENEGI);
      const envelope = (data as Record<string, unknown>)?.result as Record<string, unknown>[] | undefined;
      const r0       = envelope?.[0] as Record<string, unknown> | undefined;
      const isOk     = ok && !!r0 && !r0.IsError; // r0 YOKSA basari DEGIL: result anahtarsiz 200 (stub/"Api Server Error") eskiden basari sayiliyordu (C13)
      const errorMsg = isOk ? null : yazimHataMetni(ok, status, data);   // stub → «OLABİLİR» iletisi (K0a)

      await C.writeSyncLog('GelenFaturalarRedV2', 'gelenFatura', faturaGuid, isOk, faturaGuid, errorMsg, Date.now() - t0, C.reqActor(req));

      if (C.getAdminDb() && firebaseId && isOk) {
        await C.getAdminDb().collection('mikroFaturalar').doc(firebaseId).set({
          companyId: await C.reqCompanyId(req),
          gibDurumu: 'ret',
          gibRetAciklama: aciklama || null,
          gibRetAt: pgServerTimestamp(),
        }, { merge: true });
      }

      res.json({ success: isOk, data: r0?.Data ?? null, duration: Date.now() - t0, error: errorMsg });
    } catch (err) {
      res.status(500).json({ success: false, error: err instanceof Error ? err.message : String(err) });
    }
  });

  // ── UCUNCU GRUP (D4 adim 8): e-Fatura / e-Arsiv uclari ────────────────
  // ── Mikro e-Fatura / e-Arşiv ─────────────────────────────────────────────────
  // POST /api/mikro/fatura/kaydet  — push order/invoice to Mikro as e-Fatura or e-Arşiv
  // Body: { order: Record<string, unknown>, firebaseId: string }   (`firebaseId` ZORUNLU — şartname «e-Fatura çift kesim» E2)
  //   order must have: mikroCariKod, lineItems[], totalPrice, faturaTipi ('e-fatura'|'e-arsiv'|'ihracat')
  // On success writes back: mikroFaturaNo, ettn, mikroFaturaDate to orders/{firebaseId}
  // requireStaff (2026-10-02, sipariş satır süzgeci): yalnız requireAuth'tu — dış rol (B2B / Bayi) /api/db süzgecini bu uçtan aşıyordu (RESMÎ BELGE — e-Fatura / e-Arşiv kesimi; kardeş irsaliye rotasında rol kapısı vardı, bunda yoktu).
  //
  // ÇİFT KESİM KORUMASI (2026-10-17, şartname `.wf/SARTNAME-efatura-cift-kesim.md` § 7): aynı sipariş için İKİ resmî e-Fatura
  // kesilebiliyordu — rota «zaten faturalandı mı» bakmıyordu. Artık siparişin KENDİ belgesinde sunucu işareti var
  // (`mikroFaturaGonderimi`, lib/faturaGonderimi; atomik yazımlar server/mikro/faturaGonderimi):
  //   1. şema + E2 → 2. kimlik bilgisi (503) → 3. gövde (Mikro'ya gidilmeden kurulur; hata 400) → 4. TALEP (D1: tek koşullu
  //      SQL; tutmazsa Mikro'ya HİÇ istek gitmez — 404 / 400 / 409) → 5. `mikroPost` (stub tekrarı KAPALI) → 6. sonuç (D2):
  //      başarı → `gonderildi` (numara okunamasa da) · Mikro reddi (200 + IsError) → `reddedildi` (yeniden gönderilebilir) ·
  //      gönderim BAŞLAMADAN düşen hata (kimlik / belirteç) → işaret GERİ ALINIR · geri kalan her şey (ağ, zaman aşımı, HTTP
  //      4xx / 5xx, stub, `result: []`, JSON olmayan gövde) → `belirsiz` (kullanıcı Mikro'dan bakıp `fatura/sonuc` ile çözer).
  // Her yanıt `kod` (istemcinin iletisi bundan seçilir — D9) ve güncel işareti (D8) taşır. Mikro'ya yazan gövde o işte DEĞİŞMEDİ;
  // 2026-10-18'de yalnız seri '' ve cha_cinsi 6 oldu (govdeFaturaIrsaliye başlığı, 6. fark — sıra yine GÖNDERİLMEZ).
  app.post('/api/mikro/fatura/kaydet', C.requireAuth, C.requireMfaVerified, C.requireStaff, async (req: Request, res: Response) => {
    // (1) Şema + E2. `C.validate` yerine doğrudan: yanıt aynı gövdeye `kod` ekler (gönderim başlamadı → «gönderilmedi» iletisi).
    const parsed = FaturaKaydetSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ success: false, kod: 'FATURA_GONDERILMEDI', error: 'Geçersiz istek gövdesi.', details: parsed.error.flatten() });
    }
    // (2) Kimlik bilgisi.
    if (!(await getMikroCreds())) {
      return res.status(503).json({ success: false, notConfigured: true, kod: 'FATURA_GONDERILMEDI', error: 'Mikro bağlantısı yapılandırılmamış.' });
    }
    // Talep TEK SQL'dir (D1): PostgreSQL yoksa (lokal Firestore yedeği) işaret atomik yazılamaz → resmî belge GÖNDERİLMEZ.
    const havuz = C.getPgPool() as FaturaHavuzu | null;
    if (!havuz) {
      return res.status(503).json({ success: false, kod: 'FATURA_GONDERILMEDI', error: 'Veritabanı (PostgreSQL) bağlı değil — gönderim işareti yazılamadığı için fatura gönderilmedi.' });
    }
    const { order, firebaseId } = parsed.data;
    const actor = C.reqActor(req);
    const B: FaturaBaglami = {
      havuz, id: firebaseId, companyId: await C.reqCompanyId(req),
      yayinla: (id, data) => C.broadcastDocChange('orders', 'set', id, data),
    };
    // P5-3: fatura Mikro'da olustuktan SONRAKI yerel guncelleme hatasi istegi
    // basarisiz yapmaz (yoksa kullanici tekrar dener -> cift e-Fatura).
    let localUpdateFailed = false;
    const t0 = Date.now();

    // (3) Gövde — Mikro'ya HİÇ gidilmeden, talepten ÖNCE kurulur (işaretten sonraki ağ bütçesi = belirteç + FaturaKaydetV2; D5).
    let govde: ReturnType<typeof faturaGovdesi>;
    try {
      // Gövde TEK KAYNAKTA: src/server/mikro/govdeFaturaIrsaliye.ts (faturaGovdesi).
      // V17 evrak formatı, cha_ebelge_turu'nun 2026-08-25 düzeltmesi ve onu sabitleyen
      // iki bağımsız kaynak (okuma tarafı tie-out'u + Mikro API spec'i) o dosyanın
      // başlığına TAŞINDI — silinmedi. Testi govdeFaturaIrsaliye.test.ts.
      //
      // Varsayılan YOK — bilinmeyen fiyat/miktar/KDV oranı/cari kod/tarih ya da
      // kalemsiz fatura throw eder; aşağıdaki catch 400 döner ve mikroPost HİÇ
      // çağrılmaz. Kapatılan sahte varsayılanlar:
      //   sth_tutar     price ?? 0 × quantity ?? 1  → fiyatsız satır 0 TL, miktarsız 1 adet
      //   sth_vergi     kdvOran ?? 20               → KDV TUTARI %20 varsayımıyla uyduruluyordu
      //   sth_vergi_pntr kdvOran>=20?4:>=10?3:1     → artık Mikro'nun KENDİ vergi tablosundan
      //                                               (VergiListesiV2) TERS arama
      //   sth_stok_kod  sku boşsa ''                → SKU'suz kalem Mikro defterine kodu
      //                                               boş, SAHİPSİZ stok hareketi yazıyordu
      //                                               (şema `sku`yu optional bırakıyor)
      // ve `new Date(bozuk)` → "NaN.NaN.NaN" tarihi.
      //
      // `mikroVergiOranlari()` bir AĞ çağrısıdır ve bilerek try içindedir: okunamazsa
      // BOŞ Map döner ve gövde kurucu "vergi işaretçisi bilinmiyor (… VergiListesiV2
      // okunamadı …)" ile 400 verir — sessizce 4 (=%20) yazmaz.
      //
      // AÇIK MADDE: fatura satırındaki sth_giris/cikis_depo_no hâlâ 1 (parite). Hiçbir
      // çağıran depo göndermiyor ve throw'a çevirmek e-Fatura kesmeyi (yasal belge)
      // tamamen durdururdu; depo kaynağı çözülünce `{ depoNo }` ile tek satırda bağlanır.
      govde = faturaGovdesi(order, {
        vergiTablosu: await mikroVergiOranlari(),
        jumpSurum:    MIKRO_JUMP_SURUM,
        // Siparişte SEVK DEPOSU seçilmişse fatura satırı da o depoya yazılır (2026-09-19). Seçilmemişse gövde
        // pariteye (1) düşer — throw e-Fatura kesmeyi tamamen durdururdu; kullanıcı kararı Açık İşler'de.
        depoNo:       order.depoNo,
      });
    } catch (err) {
      const errorMsg = err instanceof Error ? err.message : String(err);
      await C.writeSyncLog('FaturaKaydetV2', 'order', firebaseId, false, null, errorMsg, Date.now() - t0, actor);
      if (mikroGovdeHatasiMi(err)) {   // gövde kurulamadı → Mikro'ya HİÇ gidilmedi
        // Eksik/bilinmeyen alan İSTEMCİ hatasıdır: 500 "sunucu bozuk, tekrar dene"
        // demek olurdu, oysa tekrar denemek işe yaramaz — kullanıcı eksik alanı
        // doldurmalı. İstemci (App.tsx handleMikroFatura) iletiyi `kod`dan seçer, `error` metnini gösterir.
        console.warn('Mikro FaturaKaydetV2 gövdesi kurulamadı:', errorMsg);
        return res.status(400).json({ success: false, kod: 'FATURA_GONDERILMEDI', error: errorMsg });
      }
      return res.status(500).json({ success: false, kod: 'FATURA_GONDERILMEDI', error: errorMsg });
    }
    const { evrak, satirlar, toplamTutar, faturaDate } = govde;

    // (4) TALEP (D1). `istekNo` SUNUCUDA üretilir (D13): gövdede gelse de şema onu düşürür.
    const istekNo = randomUUID();
    let talep: TalepSonucu;
    try {
      // `cariKod` / `faturaTarihi` (§ 9.A A1, 2026-10-19): gövdeye YAZILAN `cha_kod` ve `cha_tarihi` — gece faturadan-sipariş
      // bekletmesi «aynı müşterinin talep gününden sonraki faturası» kararını bunlarla verir. Başka sunucu kaynağı yok (değer
      // istemcinin müşteri kartından geliyor ve saklanmıyordu); geçiş ve sonuç SQL'leri işareti `(ISARET) || $5` ile birleştirir,
      // alanlar korunur. Müşteri kartından yeniden türetmek YASAK (istemci formülünün kopyası olurdu).
      talep = await faturaTalepEt(B, {
        durum: 'gonderiliyor', istekNo, zaman: new Date().toISOString(), kim: actor.email || actor.uid,
        cariKod: String(evrak.cha_kod), faturaTarihi: evrak.cha_tarihi,
      });
    } catch (err) {
      console.error('[FaturaKaydetV2] gönderim işareti yazılamadı — Mikro\'ya GİDİLMEDİ:', err);
      return res.status(500).json({ success: false, kod: 'FATURA_GONDERILMEDI', error: 'Gönderim işareti yazılamadı; fatura gönderilmedi.' });
    }
    if (!talep.tamam) return res.status(talep.karar.durum).json(talep.karar.govde);
    /** Yanıta konan GÜNCEL işaret (D8): her yazımın RETURNING verisinden; yazım TUTMAZSA satır yeniden okunur (`guncelIsaretiAl`) —
     *  talebin bayat `gonderiliyor`u istemcide o arada çözülmüş işareti ezmesin (inceleme 1, İ1-2). */
    let isaret: unknown = talep.data[FATURA_GONDERIM_ALANI] ?? null;
    const guncelIsaretiAl = async (): Promise<void> => {
      try { isaret = await faturaGuncelIsareti(B); } catch (e) { console.error('[FaturaKaydetV2] güncel işaret okunamadı:', e); }
    };
    /** Geçiş 0 satır döndü: sipariş uçuşta silindi, işaret artık bu isteğin değil ya da durumu geçişe kapalı (geç ret / belirsiz
     *  «Mikro'da var» ile çözülmüş `gonderildi`yi ezmez — İ1-2). Satır YARATILMAZ; Mikro'nun cevabı izsiz kalmasın. */
    const gecYanit = async (durum: string, duration: number, numara: string | null, ettnNo: string | null): Promise<void> => {
      console.error(`[FaturaKaydetV2] geç yanıt (${durum}) siparişe yazılamadı — orders/${firebaseId}: sipariş silinmiş, işaret başka bir isteğe ait ya da sonuç o arada çözülmüş`, { istekNo, numara, ettn: ettnNo });
      await C.writeSyncLog('gec_yanit', 'order', firebaseId, durum === 'gonderildi', numara,
        `FaturaKaydetV2 yanıtı (${durum}) siparişe yazılamadı: sipariş silinmiş, gönderim işareti başka bir isteğe ait ya da sonuç o arada çözülmüş`, duration, actor,
        { yontem: 'FaturaKaydetV2', durum, istekNo, ...(numara ? { numara } : {}), ...(ettnNo ? { ettn: ettnNo } : {}) });
      await guncelIsaretiAl();
    };

    try {
      // (5) Mikro. Stub tekrarı KAPALI (D2): `result` anahtarsız 200 «Mikro isteği aldı mı» sorusunu yanıtlamaz — aynı gövdeyi
      // ikinci kez göndermek ikinci resmî belge olabilir; stub `belirsiz` sayılır.
      // inMikro: V17 evrak kalıbı — payload (evraklar) Mikro objesi İÇİNDE gider.
      let yanit: Awaited<ReturnType<typeof mikroPost>>;
      try {
        yanit = await mikroPost('FaturaKaydetV2', { evraklar: [evrak] }, true, MIKRO_YAZIM_SECENEGI);
      } catch (err) {
        const duration = Date.now() - t0;
        const errorMsg = err instanceof Error ? err.message : String(err);
        await C.writeSyncLog('FaturaKaydetV2', 'order', firebaseId, false, null, errorMsg, duration, actor);
        if (mikroGonderilmediMi(err)) {
          // Gönderim BAŞLAMADI (kimlik bilgisi / belirteç — `fetch` öncesi): talep geri alınır, yeniden gönderilebilir.
          // Geri alma yalnız `gonderiliyor` üstüne (İ1-2): o arada «Mikro'da var» ile çözülmüşse işaret kalır, yanıt onu taşır.
          const geri = await faturaTalebiniGeriAl(B, istekNo).catch((e: unknown) => { console.error('[FaturaKaydetV2] talep geri alınamadı:', e); return null; });
          if (geri) isaret = geri[FATURA_GONDERIM_ALANI] ?? null; else await guncelIsaretiAl();
          return res.status(502).json({ success: false, kod: 'FATURA_GONDERILMEDI', error: errorMsg, mikroFaturaGonderimi: isaret, duration });
        }
        // `fetch` BAŞLADI (ağ, zaman aşımı, bağlantı reddi — ayırt edilemez): sonuç BİLİNMİYOR.
        const yazilan = await faturaGecisiYaz(B, istekNo, { durum: 'belirsiz' });
        if (yazilan) isaret = yazilan[FATURA_GONDERIM_ALANI] ?? null; else await gecYanit('belirsiz', duration, null, null);
        return res.status(zamanAsimiMi(err) ? 504 : 502).json({ success: false, kod: 'FATURA_SONUCU_BILINMIYOR', error: errorMsg, mikroFaturaGonderimi: isaret, duration });
      }
      if (yanit.gonderilmedi) {
        // İstek ağa HİÇ çıkmadı (V17'de olmayan yöntem — mikroPost'un kendi kısa devresi): talep geri alınır.
        const geri = await faturaTalebiniGeriAl(B, istekNo).catch((e: unknown) => { console.error('[FaturaKaydetV2] talep geri alınamadı:', e); return null; });
        if (geri) isaret = geri[FATURA_GONDERIM_ALANI] ?? null; else await guncelIsaretiAl();
        const errorMsg = mikroHata(yanit.data, 'FaturaKaydetV2 gönderilmedi.');
        await C.writeSyncLog('FaturaKaydetV2', 'order', firebaseId, false, null, errorMsg, Date.now() - t0, actor);
        return res.status(502).json({ success: false, kod: 'FATURA_GONDERILMEDI', error: errorMsg, mikroFaturaGonderimi: isaret });
      }

      // (6) Sonuç sınıflandırması (D2).
      const { ok, data, status } = yanit;
      const duration   = Date.now() - t0;
      const envelope   = (data as Record<string, unknown> | null | undefined)?.result;
      const ilk: unknown = Array.isArray(envelope) ? envelope[0] : undefined;
      const r0         = ilk && typeof ilk === 'object' && !Array.isArray(ilk) ? ilk as Record<string, unknown> : undefined;
      // r0 YOKSA basari DEGIL: result anahtarsiz 200 (stub/"Api Server Error") eskiden basari sayiliyordu (C13). HTTP 4xx / 5xx
      // da ret DEĞİL (Mikro isteği işleyip işlemediği bilinmiyor): yalnız 200 + `IsError === true` Mikro'nun açık reddidir.
      const sinif: 'basari' | 'ret' | 'belirsiz' = !ok || !r0 ? 'belirsiz' : r0.IsError === true ? 'ret' : !r0.IsError ? 'basari' : 'belirsiz';
      const success    = sinif === 'basari';
      const md         = (r0?.Data ?? r0?.data ?? {}) as Record<string, unknown>;
      // Numara/ETTN METNE normalize edilir (`as string` yalnız derleme zamanı dökümüydü; sayısal
      // evrak no istemcinin metin kapısında sessizce düşüyordu) — src/server/mikro/belgeNo.ts
      const mikroFaturaNo = belgeNoMetni(md?.faturaNo, md?.FaturaNo, md?.evrakNo, md?.EvrakNo, md?.id);
      const ettn          = belgeNoMetni(md?.ettn, md?.Ettn, md?.uuid);
      const errorMsg   = success ? null : ((r0?.ErrorMessage || `HTTP ${status}${sinif === 'belirsiz' ? ' — Mikro yanıtı sonuç taşımıyor' : ''}`) as string);

      // İkiz ölçümü (I2): yanıtın yalnız ANAHTAR yolları — evrak sırası hangi anahtarda, önce ölçülür (tahmin yok).
      // Tanı yardımcısı YASAL BELGE yolunu asla düşürmez: fatura Mikro'da ARTIK VAR — burada fırlayan hata 500 → kullanıcı
      // tekrar dener → ikinci e-Fatura (P5-3 ile aynı sınıf). Çıkarılamazsa işaret yazılır.
      let yanitAnahtarlari: string[];
      try { yanitAnahtarlari = yanitAnahtarYollari(data); } catch { yanitAnahtarlari = ['…(yol çıkarılamadı)']; }
      await C.writeSyncLog('FaturaKaydetV2', 'order', firebaseId, success, mikroFaturaNo, errorMsg, duration, actor,
        { yanitAnahtarlari });
      if (success) {
        if (C.getPgPool()) {
          try {
            const client = await C.getPgPool().connect();
            try {
              await client.query('BEGIN');
              await mirrorMikroInsert('mikro_stok_hareketleri',
                (satirlar as unknown as Record<string, unknown>[]).map(s => ({ ...s, __kaynak: 'fatura_push' })), STH_COLS, client);
              await mirrorMikroInsert('mikro_cari_hesap_hareketleri',
                [{ ...evrak, detay: undefined, cha_meblag: toplamTutar, cha_belge_no: mikroFaturaNo, __kaynak: 'fatura_push' }], CHA_COLS, client);
              await client.query('COMMIT');
            } catch (dbErr) {
              await client.query('ROLLBACK');
              console.error('[FaturaKaydetV2] local db transaction failed:', dbErr);
              // Invoice is in Mikro, but local DB mirror failed. We can queue a retry if boss is available.
              // ÖLÜ, YENİDEN DENEME İŞİ ELE ALACAK (şartname «e-Fatura çift kesim» SV-5 alt kolu; karar 2026-10-17: bu turda
              // DOKUNULMAZ): `outbound-webhook` işçisi adressiz olayı ATIYOR (server.ts) — bu telafi kuyruğu bugün hiçbir şey
              // yapmıyor. Kaldırılması ya da gerçek işçiye bağlanması sunucu tarafı yeniden deneme işinin (ayrı şartname) konusu.
              if (C.getBoss()) await C.getBoss().send('outbound-webhook', { event: 'fatura_mirror_failed', payload: { mikroFaturaNo } });
            } finally {
              client.release();
            }
          } catch (aynaHatasi) {
            // Ayna bağlantısı kurulamadı: fatura Mikro'da ARTIK VAR — istek BAŞARISIZ YAPILMAZ (P5-3).
            console.error('[FaturaKaydetV2] ayna bağlantısı kurulamadı (FATURA MIKRO\'DA OLUŞTU):', aynaHatasi);
          }
        }
        // D4: başarı yazımı TEK SQL — işaret `gonderildi` (numara okunamasa da) + numara / ETTN / hasInvoice / tarih aynı ifadede,
        // yalnız işaret hâlâ BU isteğinse. Eski set-merge (pgShim oku-değiştir-yaz) KALDIRILDI: araya düşen yazımı silerdi.
        try {
          const yazilan = await faturaGecisiYaz(B, istekNo, { durum: 'gonderildi', ...(mikroFaturaNo ? { numara: mikroFaturaNo } : {}) }, {
            ...(mikroFaturaNo ? { mikroFaturaNo } : {}),
            ...(ettn ? { ettn } : {}),
            hasInvoice:      true,
            mikroFaturaDate: faturaDate,
            mikroSynced:     true,
            mikroSyncedAt:   resolveSentinels(pgServerTimestamp()),
          });
          if (yazilan) {
            isaret = yazilan[FATURA_GONDERIM_ALANI] ?? null;
          } else {
            localUpdateFailed = true;
            await gecYanit('gonderildi', duration, mikroFaturaNo, ettn);
          }
        } catch (updErr) {
          // P5-3 KRITIK: fatura Mikro'da ARTIK VAR. Burada hatayi yukari birakip
          // 500 donersek kullanici "başarısız" gorup tekrar dener ve AYNI siparis
          // icin IKINCI bir yasal e-Fatura kesilir. Bu yuzden yerel guncelleme
          // hatasi istegi basarisiz YAPMAZ: loglanir, telafi kuyruguna alinir ve
          // yanitta localUpdateFailed ile bildirilir. (İşaret `gonderiliyor` kalır → bayatlayınca `belirsiz` → 409; D5.)
          // ÖLÜ, YENİDEN DENEME İŞİ ELE ALACAK (SV-5 alt kolu; bu turda DOKUNULMAZ): `outbound-webhook` işçisi bu olayı atıyor —
          // telafi kuyruğu hiçbir şey yapmıyor; çağrı yerinde bırakıldı (sunucu tarafı yeniden deneme işi kaldırır ya da bağlar).
          localUpdateFailed = true;
          console.error('[FaturaKaydetV2] yerel siparis guncellemesi basarisiz (FATURA MIKRO\'DA OLUSTU):', updErr);
          if (C.getBoss()) {
            await C.getBoss().send('outbound-webhook',
              { event: 'fatura_order_update_failed', payload: { firebaseId, mikroFaturaNo, ettn } },
            ).catch(() => {});
          }
        }
        // `belgeTipiIletildi`: belge tipi (e-Fatura/e-Arşiv) Mikro gövdesine YALNIZ V17 zarfında (`cha_ebelge_turu`) girer.
        // Ortamda MIKRO_JUMP_SURUM 16 ise seçim Mikro'ya HİÇ gitmez — istemci kullanıcıyı uyarır (sessiz kalmasın).
        // SINIR (ölçüm 2026-10-02): bu bayrak yalnız alanın GÖVDEYE GİRDİĞİNİ söyler; Mikro'nun türü ona göre belirlediğini
        // KANITLAMAZ. Canlıda tür `cha_ebelge_Islemturu`'nda duruyor ve `cha_ebelge_turu = 1` olan 6 giden faturanın hepsi GİB'de
        // e-Fatura çıktı (utils/muhasebe/ebelgeTuru.ts). Cetpa'dan kesilmiş bir e-Arşiv faturası `GET /api/mikro/fatura-tani?sira=N`
        // ile ölçülene kadar gövde DEĞİŞTİRİLMEDİ (alan adı tahmini olurdu) — Açık İşler.
        return res.json({ success, mikroFaturaNo, ettn, localUpdateFailed, belgeTipiIletildi: MIKRO_JUMP_SURUM >= 17, error: errorMsg, data, duration, mikroFaturaGonderimi: isaret });
      }
      // Ret ya da belirsiz: işaret AYNI kalıpla (istekNo koşullu) yazılır.
      const durum = sinif === 'ret' ? 'reddedildi' : 'belirsiz';
      try {
        const yazilan = await faturaGecisiYaz(B, istekNo, { durum });
        if (yazilan) isaret = yazilan[FATURA_GONDERIM_ALANI] ?? null; else await gecYanit(durum, duration, null, null);
      } catch (e) {
        // Yazılamadı: işaret `gonderiliyor` kalır → bayatlayınca `belirsiz` (yeniden gönderim YOLU KAPALI kalır — güvenli yön).
        console.error(`[FaturaKaydetV2] '${durum}' işareti yazılamadı:`, e);
      }
      if (sinif === 'ret') {
        return res.json({ success: false, kod: 'FATURA_REDDEDILDI', error: errorMsg, mikroFaturaGonderimi: isaret, data, duration });
      }
      return res.status(502).json({ success: false, kod: 'FATURA_SONUCU_BILINMIYOR', error: errorMsg, mikroFaturaGonderimi: isaret, data, duration });
    } catch (err) {
      // Talepten SONRA beklenmeyen hata: gönderimin akıbeti bilinmiyor (işaret `gonderiliyor` → bayatlayınca `belirsiz`).
      const errorMsg = err instanceof Error ? err.message : String(err);
      console.error('[FaturaKaydetV2] talepten sonra beklenmeyen hata:', err);
      if (res.headersSent) return;
      return res.status(500).json({ success: false, kod: 'FATURA_SONUCU_BILINMIYOR', error: errorMsg, mikroFaturaGonderimi: isaret });
    }
  });

  // POST /api/mikro/fatura/sonuc — `belirsiz` (ya da bayat `gonderiliyor`) e-Fatura kaydını ÇÖZER (şartname «e-Fatura çift kesim»
  // E3 + § 7 D6). Body: { firebaseId, karar: 'mikrodaVar' | 'mikrodaYok' | 'ettnEkle', numara?, ettn? }.
  //   mikrodaVar → `gonderildi` (numara verilirse işarete ve `mikroFaturaNo`'ya; ETTN verilirse `ettn`'ye) · mikrodaYok → işaret
  //   SİLİNİR (yeniden gönderilebilir) · ettnEkle (2026-10-19, şartname «fatura gövde + gece MF» § 9.B B2) → `gonderildi` ama
  //   geçerli ETTN'si olmayan siparişe ETTN yazar (karşılaştır-yaz). ETTN yazılınca gece faturadan-sipariş bekletmesi o sipariş
  //   için kalkar ve G3a bağı kurulur. Biçim `cetpaEttnAnahtari` ile sınanır (geçersiz → 400 `FATURA_ETTN_GECERSIZ`); siparişe ham
  //   girdi değil ANAHTAR yazılır (küçük harf, parantezsiz). Yazımdan önce B3 denetimi: aynı ETTN başka Cetpa siparişinde → 409
  //   `FATURA_ETTN_BASKA_SIPARISTE`; fatura aynasına göre alış faturası / başka cari → 409 `FATURA_ETTN_BASKA_CARI`; aynı carinin
  //   talep sınırından önceki faturası → 409 `FATURA_ETTN_ONCEKI_FATURA` (gece bekletme ölçütüyle aynı); aynada yok /
  //   doğrulanamadı → KABUL + `uyari`. Ön denetim ile yazım arasındaki pencere: ETTN yazan UPDATE, (kiracı, ETTN) danışma kilidiyle
  //   AYNI işlemde koşar (`BEGIN` → kilit → UPDATE → `COMMIT`) — UPDATE'in `NOT EXISTS`'i READ COMMITTED'da eşzamanlı iki yazımı
  //   TEK BAŞINA durdurmaz; kilit ikinciyi birincinin işlenmiş yazımını görecek şekilde sıraya sokar (faturaGonderimi `ettnKilidiyleYaz`).
  // KAPI = KESİM KAPISI (D6 — E3'teki `invoices:write` YERİNE): yanlış `mikrodaYok` ikinci resmî belgeyi doğurur, yani işlem kesimle
  // EŞDEĞERDİR; zincir `fatura/kaydet` ile AYNI (kimlik → MFA → iç personel) + kiracı (yabancı / olmayan sipariş 404). `ettnEkle`
  // AYNI uçtadır: kapısı yapı gereği birebir. Kabul yalnız `belirsiz` / bayat `gonderiliyor` (`ettnEkle`: `gonderildi`); koşul tek
  // SQL'in WHERE'inde (iki eşzamanlı `sonuc`'tan biri uygulanır, öteki 409). Denetim kaydı `writeSyncLog` + oturum (→ auditLog);
  // ayrıntı `{ karar, numara?, ettn?, ettnOnceki?, uyari? }`. İstemci `istekNo` göndermez (D13): arka arkaya iki belirsiz denemede
  // ikinci `sonuc` yenisini çözer — onay metnindeki işaret `zaman`ı bunu görünür kılar (bilinçli kalıntı).
  app.post('/api/mikro/fatura/sonuc', C.requireAuth, C.requireMfaVerified, C.requireStaff, async (req: Request, res: Response) => {
    const parsed = FaturaSonucSchema.safeParse(req.body);
    // Uçtaki öteki kalıpla aynı: ilk sorunun iletisi (şemadaki tüm iletiler Türkçe).
    if (!parsed.success) return res.status(400).json({ success: false, error: parsed.error.issues[0]?.message ?? 'Geçersiz istek gövdesi.', details: parsed.error.flatten() });
    const havuz = C.getPgPool() as FaturaHavuzu | null;
    if (!havuz) return res.status(503).json({ success: false, error: 'Veritabanı (PostgreSQL) bağlı değil.' });
    const { firebaseId, karar } = parsed.data;
    const numara = karar === 'mikrodaVar' ? parsed.data.numara : undefined;
    // `mikrodaYok` + `ettn` şemada reddedildi; `ettnEkle` + ETTN'siz de.
    const ettnHam = karar === 'mikrodaYok' ? undefined : parsed.data.ettn;
    const ettn = ettnHam === undefined ? undefined : cetpaEttnAnahtari(ettnHam);
    const ettnGecersiz = () => res.status(400).json({ success: false, kod: 'FATURA_ETTN_GECERSIZ',
      error: 'ETTN geçersiz: Mikro\'da e-Fatura ekranındaki 36 karakterlik ETTN\'yi girin (sıfır ETTN kabul edilmez).' });
    if (ettn === '') return ettnGecersiz();
    const actor = C.reqActor(req);
    const t0 = Date.now();
    try {
      const cid = await C.reqCompanyId(req);
      const B: FaturaBaglami = { havuz, id: firebaseId, companyId: cid, yayinla: (id, data) => C.broadcastDocChange('orders', 'set', id, data) };
      const ettnGirdisi = ettn ? { ettn, aynaOku: () => C.loadCompanyDocs('mikroFaturalar', cid) } : undefined;
      let sonuc: SonucYazimi;
      if (karar === 'ettnEkle') {
        if (!ettnGirdisi) return ettnGecersiz();   // şema ETTN'siz `ettnEkle`yi zaten reddeder; tip daraltması için
        sonuc = await faturaEttnEkle(B, ettnGirdisi);
      } else {
        sonuc = await faturaSonucunuYaz(B, karar, numara, ettnGirdisi);
      }
      if (!sonuc.tamam) return res.status(sonuc.karar.durum).json(sonuc.karar.govde);
      const isaret = sonuc.data[FATURA_GONDERIM_ALANI] ?? null;
      // Yanıttaki ETTN YAZILAN satırdan (gövdeden değil): istemci yerel yamasını bununla yapar.
      const yazilanEttn = typeof sonuc.data.ettn === 'string' && sonuc.data.ettn !== '' ? sonuc.data.ettn : undefined;
      const ek = {
        ...(numara ? { numara } : {}),
        ...(yazilanEttn ? { ettn: yazilanEttn } : {}),
        ...(sonuc.ettnOnceki ? { ettnOnceki: sonuc.ettnOnceki } : {}),
        ...(sonuc.uyari ? { uyari: sonuc.uyari } : {}),
      };
      await C.writeSyncLog('FaturaSonucCozumu', 'order', firebaseId, true, numara ?? null, null, Date.now() - t0, actor, { karar, ...ek });
      return res.json({ success: true, karar, mikroFaturaGonderimi: isaret, ...ek });
    } catch (err) {
      console.error('[fatura/sonuc] yazılamadı:', err);
      return res.status(500).json({ success: false, error: err instanceof Error ? err.message : String(err) });
    }
  });

  // ── Mikro e-İrsaliye ─────────────────────────────────────────────────────────
  // POST /api/mikro/irsaliye/kaydet  — push shipment as e-İrsaliye to Mikro
  // Body: { shipment: Record<string, unknown>, firebaseId: string }
  //   shipment must have: mikroCariKod, customerName, destination, trackingNo, items[]
  // On success writes back: irsaliyeNo, irsaliyeEttn to shipments/{firebaseId}
  // ROL KAPISI (2026-09-19 uçtan uca inceleme): rota yalnız requireAuth + MFA istiyordu — `orders`ı salt-okunur gören
  // (Muhasebe/Satın Alma) ya da DIŞ rol (B2B/Dealer; `orders` yazma yetkileri var!) RESMÎ belge kesebiliyordu.
  // e-İrsaliye bir SEVKİYAT işlemidir → `shipments` yazma yetkisi (Admin/Manager/Logistics — src/lib/rbac.ts).
  // Satış rolü de kessin istenirse rbac'ta `shipments.write`'a eklenir; burada ayrı liste tutulmaz.
  app.post('/api/mikro/irsaliye/kaydet', C.requireAuth, C.requireMfaVerified, C.requireCollectionAccess('shipments', 'write'), async (req: Request, res: Response) => {
    if (!(await getMikroCreds())) return res.status(503).json({ success: false, notConfigured: true });
    const parsed = C.validate(IrsaliyeKaydetSchema, req.body, res);
    if (!parsed) return;
    const { shipment, firebaseId } = parsed;
    if (await belgeSahipligi('shipments', firebaseId, await C.reqCompanyId(req)) === 'yabanci') return res.status(404).json(YABANCI_BELGE);
    // `firebaseId` SİPARİŞ id'sidir (istemci `orders/{id}` gönderir): o siparişin sahipliği de doğrulanır, çünkü başarıda
    // işaret `orders/{id}`'ye SUNUCU tarafından yazılır (aşağıda). 'yok' serbest — id bir sipariş olmayabilir.
    const siparisSahipligi = await belgeSahipligi('orders', firebaseId, await C.reqCompanyId(req));
    if (siparisSahipligi === 'yabanci') return res.status(404).json(YABANCI_BELGE);
    // FATURASIZ sevkiyat Mikro'ya YAZILMAZ (savunma katmanı; asıl kapı istemcide — App.tsx Shipped akışı).
    // Eskiden bu rota her istekte gövde hatasıyla 400 dönüyordu (sku/kdvOran/depoNo gönderilmiyordu) ve açık
    // görünmüyordu; gövde geçerli hâle gelince faturasız sipariş e-İrsaliye olarak resmî deftere düşmeye başlardı.
    if (shipment.faturali === false) return res.status(400).json({ success: false, error: "Faturasız sevkiyat Mikro'ya yazılmaz." });
    // ── MÜKERRER RESMÎ BELGE KAPISI (2026-09-19) ─────────────────────────────
    // Bu rota başarıda `shipments/{firebaseId}`ye `mikroSynced`/`irsaliyeNo` yazıyordu ama
    // GÖNDERİM ÖNCESİ kimse okumuyordu: tek koruma istemcideki uçuş kilidiydi (bellekte,
    // sekmeye özel). Sekme yenileme, proxy 502'si, ikinci sekme ya da ikinci kullanıcı o
    // kilidi aşıyor ve aynı sevkiyat için Mikro'da İKİNCİ resmî e-İrsaliye oluşuyordu
    // (gövdedeki `date` her istekte farklı olduğu için Mikro da ayırt edemiyor).
    // İstemci 409'u `zatenGonderildi` ile tanır, siparişteki işareti yazıp durumu ONARIR.
    // SINIR: bu kapı TAMAMLANMIŞ gönderimi görür, UÇUŞTAKİNİ değil — iki eşzamanlı istek
    // için `mikroPost` öncesi atomik "gönderiliyor" kaydı gerekir (PG transaction; açık iş).
    if (C.getAdminDb() && firebaseId) {
      const snap = await C.getAdminDb().collection('shipments').doc(firebaseId).get();
      const onceki = snap.exists ? (snap.data() as Record<string, unknown> | undefined) : undefined;
      // Aynı normalizasyon: eski kayıtlarda numara SAYI olarak damgalanmış olabilir; `typeof
      // === 'string'` kapısı onu görmeyip mükerrer belge riskini geri açardı.
      const oncekiNo = belgeNoMetni(onceki?.irsaliyeNo) ?? '';
      // İKİNCİ KAYNAK: siparişin kendi işareti. `shipments/{id}` Lojistik → Sevkiyatlar tablosunda görünen ve oradan
      // SİLİNEBİLEN bir satırdır; yalnız ona bakan kapı, satır silinince kalkıyordu (2026-09-19 uçtan uca inceleme).
      const sipSnap = siparisSahipligi === 'kendi' ? await C.getAdminDb().collection('orders').doc(firebaseId).get() : null;
      const sip = sipSnap?.exists ? (sipSnap.data() as Record<string, unknown> | undefined) : undefined;
      const sipNo = belgeNoMetni(sip?.irsaliyeNo) ?? '';
      const kesilmisNo = oncekiNo !== '' ? oncekiNo : sipNo;
      if ((onceki && (onceki.mikroSynced === true || oncekiNo !== '')) || (sip && (sip.irsaliyeGonderildi === true || sipNo !== ''))) {
        return res.status(409).json({
          success: false,
          zatenGonderildi: true,
          ...(kesilmisNo !== '' ? { irsaliyeNo: kesilmisNo } : {}),
          error: 'Bu sevkiyat için e-İrsaliye zaten kesilmiş.',
        });
      }
    }
    const t0 = Date.now();
    try {
      // Gövde TEK KAYNAKTA: src/server/mikro/govdeFaturaIrsaliye.ts (irsaliyeGovdesi).
      // V17 satır formatı (sth_evraktip=1, kargo bilgisi e_irsaliye_detaylari'nda) ve
      // 2026-06-12 Postman doğrulaması o dosyanın başlığına TAŞINDI. Testi
      // govdeFaturaIrsaliye.test.ts.
      //
      // Varsayılan YOK: depo (eski SABİT 1 = HAVALİMANI, 2026-09-05), fiyat, miktar ve
      // KDV oranı bilinmiyorsa throw → catch 400, mikroPost HİÇ çağrılmaz. Kalemsiz
      // sevkiyat artık tek satırlık, stok kodsuz, 1 adet, 0 TL'lik SAHTE belge üretmez.
      // Kalemin kendi STOK KODU da boş geçemez (2026-09-19): kalemsiz sevkiyatı kapatan
      // gerekçe tek tek kalemler için de geçerli — kodsuz sth_* satırı sahipsiz harekettir.
      // sth_vergi_pntr sabit 4 değil, Mikro'nun kendi VergiListesiV2 tablosundan.
      const { evrak, satirlar } = irsaliyeGovdesi(shipment, {
        vergiTablosu: await mikroVergiOranlari(),
        depoNo:       shipment.depoNo,
      });

      // inMikro: V17 evrak kalıbı — payload (evraklar) Mikro objesi İÇİNDE gider.
      const { ok, data, status } = await mikroPost('IrsaliyeKaydetV2', { evraklar: [evrak] }, true, MIKRO_YAZIM_SECENEGI);
      const duration      = Date.now() - t0;
      const envelope      = (data as Record<string, unknown>)?.result as Record<string, unknown>[] | undefined;
      const r0            = envelope?.[0] as Record<string, unknown> | undefined;
      const success       = ok && !!r0 && !r0.IsError; // r0 YOKSA basari DEGIL: result anahtarsiz 200 (stub/"Api Server Error") eskiden basari sayiliyordu (C13)
      const md            = (r0?.Data ?? r0?.data ?? {}) as Record<string, unknown>;
      // Numara/ETTN METNE normalize edilir — src/server/mikro/belgeNo.ts. Sayısal `EvrakNo`
      // döndüğünde eskiden numara istemciye sayı olarak gidiyor, `orders.irsaliyeNo` hiç
      // yazılmıyor ve rozet kalıcı "gönderildi — numara gelmedi" diyordu (2026-09-19 kapanış).
      const irsaliyeNo    = belgeNoMetni(md?.irsaliyeNo, md?.IrsaliyeNo, md?.evrakNo, md?.EvrakNo, md?.id);
      const irsaliyeEttn  = belgeNoMetni(md?.ettn, md?.Ettn, md?.uuid);
      const errorMsg      = success ? null : yazimHataMetni(ok, status, data);   // stub → «OLABİLİR» iletisi (K0a)

      await C.writeSyncLog('IrsaliyeKaydetV2', 'shipment', firebaseId || 'unknown', success, irsaliyeNo, errorMsg, duration, C.reqActor(req));
      if (success) void mirrorMikroInsert('mikro_stok_hareketleri',
        (satirlar as unknown as Record<string, unknown>[]).map(s => ({ ...s, __kaynak: 'irsaliye_push' })), STH_COLS);
      // YEREL YAZIMLAR KENDİ try/catch'inde (fatura rotasındaki `localUpdateFailed` deseni): Mikro BAŞARILI olduktan
      // sonra bir DB yazımı düşerse rota 500 dönüyor, kullanıcı "hata" görüp YENİDEN gönderiyor ve Mikro'da İKİNCİ resmî
      // e-İrsaliye oluşuyordu (işaret yazılamadığı için 409 kapısı da kördü). Artık yanıt success:true kalır, istemci
      // işareti kendisi de dener; o da düşerse App.tsx "YENİDEN GÖNDERMEYİN" der (2026-09-19 son parti incelemesi).
      let localUpdateFailed = false;
      if (C.getAdminDb() && firebaseId && success) {
        try {
          await C.getAdminDb().collection('shipments').doc(firebaseId).set({
            companyId: await C.reqCompanyId(req),
            // Sevkiyatlar tablosunda BOŞ iskelet satır olmasın: gövdede gelen tanımlayıcı alanlar da yazılır
            // (yalnız DOLU olanlar — merge mevcut değeri korur).
            ...(shipment.customerName ? { customerName: shipment.customerName } : {}),
            ...(shipment.destination ? { destination: shipment.destination } : {}),
            ...(shipment.trackingNo ? { trackingNo: shipment.trackingNo } : {}),
            orderId: firebaseId,
            irsaliyeNo,
            irsaliyeEttn,
            mikroSynced:     true,
            mikroSyncedAt:   pgServerTimestamp(),
          }, { merge: true });
          // SİPARİŞ işaretini SUNUCU yazar: istemcinin `updateDoc(orders/{id})` yazımı RBAC'a takılırsa (ya da sekme
          // kapanırsa) işaret hiç düşmüyor, düğme yeniden etkin görünüyordu. Yalnız çağıranın KENDİ siparişine ve
          // `update` ile (set-merge DEĞİL): sahiplik kontrolü `mikroPost`'tan ÖNCE yapıldı; arada silinmiş siparişi
          // upsert 3 alanlı, companyId'siz zombi olarak diriltirdi (pgShim.update var olmayan dokümana yazmaz).
          if (siparisSahipligi === 'kendi') {
            await C.getAdminDb().collection('orders').doc(firebaseId).update({
              irsaliyeGonderildi: true,
              ...(irsaliyeNo ? { irsaliyeNo } : {}),
              irsaliyeGonderimAt: pgServerTimestamp(),
            });
          }
        } catch (yazimHatasi) {
          localUpdateFailed = true;
          console.error(`[irsaliye/kaydet] e-İRSALİYE MİKRO'DA OLUŞTU (no: ${irsaliyeNo ?? '—'}) ama yerel işaret yazılamadı — sipariş ${firebaseId}:`, yazimHatasi);
        }
      }
      // `error`: Mikro'nun REDDİ (IsError) HTTP 200 + success:false döner; alan yokken istemci toast'ı `d.error`
      // şartına takılıp reddi SESSİZ geçiyordu (2026-09-19 son parti incelemesi). Diğer kaydet rotalarıyla aynı sözleşme.
      res.json({ success, irsaliyeNo, irsaliyeEttn, localUpdateFailed, error: errorMsg, data, duration });
    } catch (err) {
      const duration = Date.now() - t0;
      const errorMsg = err instanceof Error ? err.message : String(err);
      await C.writeSyncLog('IrsaliyeKaydetV2', 'shipment', firebaseId || 'unknown', false, null, errorMsg, duration, C.reqActor(req));
      if (mikroGovdeHatasiMi(err)) {   // gövde kurulamadı → Mikro'ya HİÇ gidilmedi
        // İstemci hatası (400). Bu rota App.tsx'te fire-and-forget çağrılıyor; hatanın
        // kullanıcıya ulaşması için oradaki `.then` de 400'ü toast'lar (aynı düzeltmede).
        console.warn('Mikro IrsaliyeKaydetV2 gövdesi kurulamadı:', errorMsg);
        return res.status(400).json({ success: false, error: errorMsg });
      }
      res.status(500).json({ success: false, error: errorMsg });
    }
  });





}
