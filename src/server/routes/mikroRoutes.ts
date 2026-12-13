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
import { ebelgeRoutes } from './mikro/ebelge.js';
import type { SqlImportOpts, EBelgeCekimSonucu } from './mikro/turler.js';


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






  const { gibDurumCalistir, faturadanSiparisCalistir, eBelgeGelenCek, eBelgeIrsaliyeCek } = ebelgeRoutes(app, C);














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
