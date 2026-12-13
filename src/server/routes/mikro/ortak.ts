import type { Request, Response, NextFunction } from 'express';
import { MIKRO_EVRAK_KAPILARI, evrakKapiKosullari, evrakYontemi } from '../../../lib/mikroEvrakKapilari.js';
import { bakimKilidiMesaji, type ArkaPlanBagimlilik, type BaslatSonucu } from '../../mikro/arkaPlanIsi.js';
import { type SayfaSayaclari } from '../../mikro/adaptifSayfalama.js';
import { faturaKosuluIfadesi } from '../../mikro/seriOzet.js';
import type { MikroRouteCtx } from '../mikroRoutes.js';

export function ortakKur(C: MikroRouteCtx) {
  /**
   * İSTEMCİDEN GELEN doküman id'sinin sahipliği (2026-09-19, Faz 3 3/n kapanışı). Yedi rota `firebaseId`'yi
   * doğrulamadan o dokümana yazıyordu; dördü üstüne çağıranın `companyId`'sini DAMGALIYORDU — başka kiracının
   * fatura/sipariş dokümanının id'sini bilen kullanıcı onu sahiplenebiliyordu (2026-08-12'de 8 uçta kapatılan
   * sınıfın kaçan üyeleri). Desen aynı: etiketsiz (companyId'siz) eski kayıt 'kendi' sayılır.
   *   'kendi'   → yazılabilir        'yabanci' → 404, Mikro'ya da GİDİLMEZ
   *   'yok'     → doküman yok: `set(merge)` ile KENDİ dokümanını yaratan rotalarda serbest (irsaliye → shipments),
   *               var olması GEREKEN dokümanda (gelen fatura) 404.
   * Kontrol `mikroPost`'tan ÖNCE yapılır — dış sisteme (GİB/Mikro) giden işlem, sonradan reddedilecek bir
   * doküman için başlatılmaz.
   */
  const belgeSahipligi = async (coll: string, id: string | undefined, companyId: string): Promise<'kendi' | 'yabanci' | 'yok' | 'idsiz'> => {
    if (!id || !C.getAdminDb()) return 'idsiz';
    const snap = await C.getAdminDb().collection(coll).doc(id).get();
    if (!snap.exists) return 'yok';
    const dc = ((snap.data() as Record<string, unknown> | undefined)?.companyId as string | undefined) || '';
    return dc && dc !== companyId ? 'yabanci' : 'kendi';
  };
  const YABANCI_BELGE = { success: false, error: 'Kayıt bulunamadı.' } as const;   // varlığı sızdırmamak için 'yabanci' ve 'yok' aynı yanıt
  // ── ROL KAPILARI (2026-10-10; karar turu 2026-10-11) ─────────────────────────
  // KURAL: bu dosyadaki HER `/api/mikro/*` kaydı kimlikten SONRA bir rol kapısı taşır — `C.requireStaff`,
  // `C.requireCollectionAccess(…)` ya da aşağıdaki gövdeye bağlı iki kapıdan biri. Tek istisna ops jetonu kapılı sekiz tanı
  // ucudur (zincirleri boş, ilk satırları `opsJetonuGecerli`). Zincir sırası: kimlik → MFA → ROL KAPISI → hız sınırı →
  // işleyici. `requireAuth` yalnız «oturum açmış» der (dış rol dâhil); `requireMfaVerified` MFA kurmamış hesabı geçirir —
  // ikisi de rol kapısı DEĞİLDİR. Kapının koleksiyonu = ucun Cetpa'daki EŞDEĞER işleminin kuralı (rbac.ts):
  //   İ1 — Cetpa'ya ya da Mikro'ya YAZAN uç o koleksiyonun YAZMA kuralını ister;  İ2 — yalnız OKUYAN uç OKUMA kuralını.
  // Karar turu bazı iç rolleri BİLEREK kilitler (rota satırlarının üstündeki «kilitlenen» notları); o rolde düğme çizilmez,
  // çağrı hiç yapılmaz (İ3). İstemcinin sorduğu ORTAK tablolar: uç düzeyi `src/lib/mikroUcKapilari.ts`, yöntem düzeyi
  // `src/lib/mikroEvrakKapilari.ts` (İ4). Rota satırındaki kapı DÜZ METİN kalır; tabloyla eşitliğini çit sınar.
  // `requireAdmin` BİLEREK kullanılmaz: süper yöneticiyi geçirmez, sahip hesabı ise Ayarlar'ı rolünden bağımsız görür.
  // Kapısız yeni uç eklenirse çit kırılır: mikroRoutes.rolKapisi.test.ts.

  /** `cari/kaydet` hedef koleksiyonu. Kapı ve işleyici AYNI ayıklayıcıyı kullanır — ayrışırlarsa kapı `leads`'e bakarken
   *  işleyici `suppliers`'a yazar. Beyaz liste: tanınmayan değer `leads`. */
  const cariHedefKoleksiyonu = (govde: unknown): 'leads' | 'suppliers' =>
    (govde as { collection?: unknown } | undefined)?.collection === 'suppliers' ? 'suppliers' : 'leads';
  /** Eşdeğer işlemin kapısı: müşteri → `leads` yazma, tedarikçi → `suppliers` yazma (rbac.ts). Sabit `leads` yazma kapısı
   *  Satın Alma'yı sessizce kilitlerdi (yeni tedarikçi Cetpa'da açılır, Mikro'ya hiç gitmez). Mikro tarafında cari havuzu
   *  tektir: etkin kapı iki kuralın BİRLEŞİMİDİR; gövdedeki `collection` yalnız Cetpa damgasının hedefini belirler. */
  const cariHedefKapisi = (req: Request, res: Response, next: NextFunction) =>
    C.requireCollectionAccess(cariHedefKoleksiyonu(req.body), 'write')(req, res, next);
  /** `cari/listesi` arama metni (boş = TAM cari importu, dolu = ada göre arama). Yalnız İŞLEYİCİ okur: karar turundan
   *  (2026-10-11, K1) beri kapı gövdeye BAĞLI DEĞİL — iki dal da `leads`'e yazdığı için uç tek sabit `leads` yazma kapısında
   *  (tam import 10.000 cariye, arama istek başına 200 cariye kadar upsert eder). Arama dalının TEK sayfa çekmesi ve LIKE
   *  jokerlerini (`%`, `_`, `[`) düz karaktere çevirmesi KALIR: `%` araması artık kapı düşürmez ama tek istekte tam import
   *  kadar Mikro yükü ve `leads` yazımı üretmesin (2026-10-10 inceleme bulgusu; mikroRoutes.eslemeCari.test.ts). */
  const cariAramaMetni = (govde: unknown): string => {
    const m = (govde as { nameSearch?: unknown } | undefined)?.nameSearch;
    return typeof m === 'string' ? m.trim().slice(0, 100) : '';
  };
  /** `evrak/kaydet`: kapı YÖNTEME göre (tablo: src/lib/mikroEvrakKapilari.ts). Koşullar tablodan çözülür: iç personel şartı
   *  (varsa) ÖNCE, eşdeğer koleksiyonun yazma kuralı (varsa) SONRA — `VerilenTeklifKaydetV2` ikisini BİRLİKTE ister (kuralı
   *  dış rol de içerir, H4). İstemci aynı çözümü `evrakKapisindanGecer` ile sorar. Tanınmayan yöntem iç personel kapısına
   *  düşer; işleyici onu 400 ile reddeder (dış rol 403'te kalır — beyaz listeyi yoklayamaz). */
  const evrakYontemKapisi = (req: Request, res: Response, next: NextFunction) => {
    const { icRol, kural } = evrakKapiKosullari(MIKRO_EVRAK_KAPILARI.get(evrakYontemi(req.body)));
    // Kural halkası, personel halkasının `next`'i olarak da koşar: express o çağrının sözünü GÖRMEZ → reddi elle `next`'e
    // taşınır (yoksa kural okunurken fırlayan hata isteği yanıtsız asılı bırakır).
    const kuralKapisi = (hata?: unknown): void => {
      if (hata || !kural) { next(hata); return; }
      Promise.resolve(C.requireCollectionAccess(kural[0], kural[1])(req, res, next)).catch(next);
    };
    return icRol ? C.requireStaff(req, res, kuralKapisi) : kuralKapisi();
  };
  // ── Mikro Full Import Routes ─────────────────────────────────────────────────
  // These UPSERT — create new Firebase docs for items that don't exist yet,
  // update existing ones. Paginates automatically until all records are fetched.

  // ── Arka plan import işi (mikro-import-arkaplan, 2026-09-24) ─────────────────
  // Teşhis (CONFIRMED): iş HTTP isteğinin İÇİNDE bitiyordu, IIS/ARR ~120 sn'de kesip 502 dönüyordu.
  // 15 import ucu (stok, cari, stok-miktar, 12 SQL fabrika; 4 çağrı yeri) `src/server/mikro/arkaPlanIsi.ts` TEK
  // yardımcısına bağlanır: yanıt anında `{ success, started:true, job }` (job = ÖNEKSİZ isAdi, sözlük
  // `src/lib/mikroIsAdi.ts`), ilerleme/sonuç `jobs/<job>` dokümanında (istemci `useArkaPlanIsi` dinler).
  // Bağımlılık her istekte kurulur: `C.getAdminDb()`/`getPgPool()` server.ts'te SONRADAN atanan
  // getter'lardır, rota kayıt anında değer yok.
  const arkaPlanDep = (): ArkaPlanBagimlilik => ({
    db: C.getAdminDb(), writeSyncLog: C.writeSyncLog, writeAuditLog: C.writeAuditLog, pgPool: C.getPgPool?.(),
  });
  /** BaslatSonucu → HTTP. 423 metni `bakimKilidiMesaji` (rotalardaki kopyayla birebir; SQL uçları kilide
   *  bağlı olmadığı için o dal orada hiç düşmez); alreadyRunning'de `job` = ÇALIŞAN iş (K-C). */
  const arkaPlanYaniti = (res: Response, sonuc: BaslatSonucu) => {
    if ('kilit' in sonuc) return res.status(423).json({ success: false, error: bakimKilidiMesaji(sonuc.kilit) });
    if (!sonuc.started) return res.json({ success: true, started: false, alreadyRunning: true, job: sonuc.job });
    return res.json({ success: true, started: true, job: sonuc.job });
  };
  /** Sayfalama sayaçlarının özet eki: zaman aşımı ile bozuk kayıt AYRI söylenir (özet yalan söylemesin). */
  const zamanAsimiEki = (sayac: SayfaSayaclari): string =>
    (sayac.zamanAsimiSayfa ? ` / ${sayac.zamanAsimiSayfa} Mikro çağrısı zaman aşımı (daraltıldı)` : '') +
    (sayac.zamanAsimiKayit ? ` / ${sayac.zamanAsimiKayit} kayıt zaman aşımıyla ATLANDI — import EKSİK, yeniden çalıştırın` : '');
  /** KARAR: bozuk kayıt (Mikro tarafında kalıcı) bugün gibi success:true; zaman aşımı kaybı (geçici,
   *  tekrar denenebilir) success:false — özet "tamamlandı" deyip eksik bırakmasın. */
  const zamanAsimiHatasi = (sayac: SayfaSayaclari): string | null =>
    sayac.zamanAsimiKayit ? `${sayac.zamanAsimiKayit} kayıt zaman aşımıyla atlandı` : null;
  /** Fatura başlığı koşulu (takma ad `cha`): SATIŞ = cha_evrak_tip 63, ALIŞ = cha_evrak_tip 0 + cha_cinsi 6 (2026-08-01
   *  keşfi). TEK tanım — fatura-listesi ve iptal-faturalar AYNI kümeyi görür (şartname kapısı D1: düz metin kopyası). Metin
   *  `seriOzet.faturaKosuluIfadesi`'nden TÜRETİLİR (şartname «Mikro bağlantı A» A6.4 / AH10, 2026-11-05): eskiden aynı küme burada
   *  ikinci kez literal yazılıydı. Çıktı bayt bayt aynı (`lib/faturaEvrakKosulu.test.ts`); takma adlı literal geri gelirse
   *  `seriOzet.test.ts` çiti kırmızı. Takma adsız tanı sorgularındaki `cha_evrak_tip = 63` kopyaları bu dilimde kalır. */
  const FATURA_EVRAK_KOSULU = faturaKosuluIfadesi('cha_evrak_tip', 'cha_cinsi');
  return {
    belgeSahipligi,
    YABANCI_BELGE,
    cariHedefKoleksiyonu,
    cariHedefKapisi,
    cariAramaMetni,
    evrakYontemKapisi,
    arkaPlanDep,
    arkaPlanYaniti,
    zamanAsimiEki,
    zamanAsimiHatasi,
    FATURA_EVRAK_KOSULU,
  };
}
