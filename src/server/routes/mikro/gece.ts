import type { Express } from 'express';
import { zamanla } from '../../zamanla.js';
import { kosturucu, type GovdeDonusu } from '../../isKosturucu.js';
import { etkinMi } from '../../isKatalogu.js';
import { getMikroCreds, mikroBugun } from '../../mikroClient.js';
import { aktifYazicilar, yaziciOlarakCalistir } from '../../bakimKilidi.js';
import { rolluKiracilar } from '../../kiraciOrtami.js';
import { arkaPlanIsiBaslat, arkaPlanIsiBekle, arkaPlanOnKontrol, type BaslatSonucu } from '../../mikro/arkaPlanIsi.js';
import { BANKA_KASA_ISLEM, BANKA_KASA_YAZICI, bankaKasaGecisiCalistir, bankaKasaGecisNotu } from '../../mikro/bankaKasaBakiye.js';
import type { MikroRouteCtx } from '../mikroRoutes.js';
import type { ortakKur } from './ortak.js';
import type { sqlImportRoutes } from './sqlImport.js';
import type { iceAktarmaRoutes } from './iceAktarma.js';
import type { pullRoutes } from './pull.js';
import type { ebelgeRoutes } from './ebelge.js';
import { makbuzUygula, verilenMetni, TAHSILAT_MAKBUZU_KOLEKSIYONU } from '../tahsilatMakbuzuRoutes.js';
import type { SqlImportOpts, EBelgeCekimSonucu } from './turler.js';

export function geceRoutes(app: Express, C: MikroRouteCtx, ortak: ReturnType<typeof ortakKur>, sqlImport: ReturnType<typeof sqlImportRoutes>, iceAktarma: ReturnType<typeof iceAktarmaRoutes>, pull: ReturnType<typeof pullRoutes>, ebelge: ReturnType<typeof ebelgeRoutes>): void {
  const { arkaPlanDep } = ortak;
  const { mikroSqlImportCalistir, SQL_IMPORT_TANIMLARI } = sqlImport;
  const { stokMiktarV17Var, stokMiktarIsi } = iceAktarma;
  const { bakiyeCekCalistir } = pull;
  const { gibDurumCalistir, faturadanSiparisCalistir, eBelgeGelenCek, eBelgeIrsaliyeCek } = ebelge;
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
      // Tahsilat makbuzu adımının önkoşulu: bu geceki cari hareket aynası EKSİKSİZ mi (`null` = eksiksiz).
      let cariEksigi: string | null = 'cari hareket aktarımı koşmadı';
      for (const opts of SQL_IMPORT_TANIMLARI) {
        const ilk = geceIlkTarih(opts.gecePenceresi);
        const cariMi = opts.collection === 'mikroCariHareketler';
        if (cariMi) cariEksigi = 'cari hareket aktarımı hata verdi';
        try {
          const r = await mikroSqlImportCalistir(opts, companyId, ilk, son, actor);
          if (cariMi && r.ok) {
            cariEksigi = r.truncated ? 'cari hareket aktarımı sayfa tavanına çarptı'
              : r.guidsizSatir > 0 ? 'cari hareket aktarımında GUID\'siz satır var'
              : r.supurgeEksik ? 'cari hareket aktarımında süpürge eksik kaldı' : null;
          }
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
      // ÖLÇÜ (13.12.2026): zarf içi istek çalışıyor; Mikro «listelenecek veri yok» yanıtı verirse bu meşru boş sayfadır (çekim
      // `tamam`, 0 kayıt). İki e-irsaliye yönü de bu notu taşırsa özete TEK kez yazılır; öteki notlar yöne özgü sayılar taşıdığı
      // için iki yön ayrı ayrı eklenir.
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
        /** `ebelge.ts` `VERI_YOK_NOTU` ile AYNI metin (yalnız bu sabit tekilleştirilir). */
        const VERI_YOK_NOTU = 'Mikro: listelenecek veri yok';
        const notVeriYok = (s: GeceCekimi): boolean => s.tur === 'tamam' && s.not === VERI_YOK_NOTU;
        await geceGunlugu('GelenFaturalarV2', 'eBelgeler', 'Gelen e-fatura',
          gelen.tur === 'tamam' ? { ozet: `${gelen.yazilan} kayıt${notEki(gelen)}`, basarili: true, hata: null } : { ozet: GECE_ADIMI, basarili: false, hata: gelen.mesaj }, tE);
        const yazG = irsGiden.tur === 'tamam' ? irsGiden.yazilan : null;
        const yazL = irsGelen.tur === 'tamam' ? irsGelen.yazilan : null;
        const parcalar = [yazG !== null ? `giden ${yazG}` : null, yazL !== null ? `gelen ${yazL}` : null].filter((x): x is string => !!x);
        const irsOzet = `${(yazG === null ? 0 : yazG) + (yazL === null ? 0 : yazL)} kayıt${parcalar.length ? ` (${parcalar.join(', ')})` : ''}${notEki(irsGiden)}${notVeriYok(irsGiden) && notVeriYok(irsGelen) ? '' : notEki(irsGelen)}`;
        const dusen = [irsGiden.tur !== 'tamam' ? `giden: ${irsGiden.mesaj}` : null, irsGelen.tur !== 'tamam' ? `gelen: ${irsGelen.mesaj}` : null].filter((x): x is string => !!x);
        // Adım hiç koşmadıysa (bakım kilidi / istisna) iki yönün nedeni aynıdır: özet «0 kayıt» DEĞİL adım adı, neden TEK kez yazılır.
        const irsSatiri: GeceSatiri = dusen.length === 0 ? { ozet: irsOzet, basarili: true, hata: null }
          : irsGiden.tur === 'kosmadi' && irsGelen.tur === 'kosmadi' ? { ozet: GECE_ADIMI, basarili: false, hata: irsGiden.mesaj }
          : { ozet: irsOzet, basarili: false, hata: dusen.join(' · ') };
        await geceGunlugu('EIrsaliyeListesiV2', 'eBelgeler', 'e-İrsaliye', irsSatiri, tE);
        adimSay(gelen.tur === 'tamam' && irsSatiri.basarili);
      }
      // TAHSİLAT MAKBUZU (şartname «Tahsilat makbuzu» MK10): SQL döngüsünden SONRA (cari aynası taze), stok miktarından ÖNCE.
      // Kiracının HİÇ makbuzu yoksa ne adım sayılır ne günlük satırı yazılır (ilk toplu verme insan onayı ister). Gece taşımaz,
      // iptal etmez (`makbuzUygula` gece kipi). Cari aynası eksikse numara verilmez. Mikro'ya istek YOK. Yazıcıdır: bakım kilidi.
      {
        const tM = Date.now();
        let satir: GeceSatiri | null = null;
        try {
          const havuz = C.getPgPool?.() ?? null;
          // Sayım sütunu yoksa (beklenmeyen yanıt) «makbuz var» SAYILMAZ: `Number(undefined) > 0` yanlıştır.
          const makbuzVar = havuz !== null && Number((await havuz.query(
            "SELECT COUNT(*) AS adet FROM docs WHERE coll = $1 AND data->>'companyId' = $2", [TAHSILAT_MAKBUZU_KOLEKSIYONU, companyId],
          )).rows[0]?.adet) > 0;
          if (havuz !== null && makbuzVar) {
            const atlandi = (neden: string): GeceSatiri => ({ ozet: GECE_ADIMI, basarili: false, hata: `numaralama atlandı: ${neden}` });
            if (cariEksigi !== null) satir = atlandi(cariEksigi);
            else {
              const y = await yaziciOlarakCalistir(havuz, 'mikro-cron:tahsilat-makbuzu', () => makbuzUygula(
                { havuz, broadcastDocChange: C.broadcastDocChange, veren: actor.uid }, companyId, { tur: 'gece' }));
              if ('kilit' in y) satir = { ozet: GECE_ADIMI, basarili: false, hata: geceKilitMetni(y.kilit) };
              else if (y.sonuc.tur !== 'tamam') satir = atlandi('cari hareket aktarımı koşuyor');
              else {
                const b = y.sonuc.bekleyen;
                const denetim = b.tasima || b.iptal || b.olasiYineleme
                  ? `; denetim bekliyor: ${b.tasima} taşıma, ${b.iptal} iptal, ${b.olasiYineleme} olası yineleme` : '';
                satir = { ozet: `${verilenMetni(y.sonuc)}${denetim}`, basarili: true, hata: null };
              }
            }
          }
        } catch (e) {
          console.error('[gece tahsilat makbuzu]', e instanceof Error ? e.message : String(e));
          satir = { ozet: GECE_ADIMI, basarili: false, hata: 'tahsilat makbuzu adımı hata verdi' };
        }
        if (satir) {
          await geceGunlugu('tahsilat-makbuzu', TAHSILAT_MAKBUZU_KOLEKSIYONU, 'Tahsilat makbuzu', satir, tM);
          adimSay(satir.basarili);
        }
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
}
