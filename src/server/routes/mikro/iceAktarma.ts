import type { AdminDocRef } from '../../adminDbTypes.js';
import type { Express, Request, Response } from 'express';
import {
  MIKRO_JUMP_SURUM,
  v17MetoduKullanilabilir,
  getMikroCreds,
  mikroBugun,
  mikroData,
  mikroHata,
  mikroLikeKacisi,
  mikroSatirlar,
  mikroSql,
  mikroStokMiktari,
  listeZamanAsimiMs,
  mikroVergiOranlari,
} from '../../mikroClient.js';
import { stokListesi, cariListesi, sqlVeriOku, genelAmacliMaliyetListesi } from '../../mikro/okuyanIstemci.js';
import { CHA_COLS, mirrorMikroCariler, mirrorMikroInsert, mirrorMikroStoklar } from '../../mikroMirror.js';
import { pgServerTimestamp } from '../../pgShim.js';
import { isimAnahtari, firmaAnahtari } from '../../../lib/isimAnahtari.js';
import { yaziciyiIstegeBagla } from '../../bakimKilidi.js';
import { mikroIsAdi } from '../../../lib/mikroIsAdi.js';
import { arkaPlanIsiBaslat, arkaPlanOnKontrol, arkaPlanYaziciAdi, type Aktor, type ArkaPlanIsi } from '../../mikro/arkaPlanIsi.js';
import { araligiTopla, ALT_STOK, ALT_CARI, type SayfaSayaclari } from '../../mikro/adaptifSayfalama.js';
import { bilinenSayi } from '../../../utils/para.js';
import { cariEsle, cariEslemeOzeti, type CariEsleme } from '../../mikro/eslemeCari.js';
import {
  stokEsle,
  stokMiktarEsle,
  depoSatiriCoz,
  sayacOlustur,
  sayacaEkle,
  sayacNotu,
  okumaArizalari,
  okumaArizasiNotu,
  STOK_KRITIK,
  STOK_MIKTAR_KRITIK,
  DEPO_KRITIK,
  mikroStokKartiMi,
} from '../../mikro/eslemeStok.js';
import { faturalariEsle, okumaArizasiUyarisi } from '../../mikro/eslemeFatura.js';
import type { MikroRouteCtx } from '../mikroRoutes.js';
import type { ortakKur } from './ortak.js';

export function iceAktarmaRoutes(app: Express, C: MikroRouteCtx, ortak: ReturnType<typeof ortakKur>) {
  const { cariAramaMetni, arkaPlanDep, arkaPlanYaniti, zamanAsimiEki, zamanAsimiHatasi } = ortak;
  /** POST /api/mikro/stok/listesi — pull Mikro StokListesiV2 → Firebase */
  // Rol kapısı (2026-10-10): yalnız kimlik + MFA idi — dış rol (B2B / Bayi) ve rolsüz hesap dâhil oturum açmış herkese açıktı. Uç `inventory.stockLevel` yazar → `inventory` yazma.
  app.post('/api/mikro/stok/listesi', C.requireAuth, C.requireMfaVerified, C.requireCollectionAccess('inventory', 'write'), async (req: Request, res: Response) => {
    if (!(await getMikroCreds())) return res.status(503).json({ success: false, notConfigured: true });

    const { stokKod = '', ilkTarih = '2020-01-01', size = 100, index = 0 } = req.body || {};
    const t0 = Date.now();

    try {
      const { ok, data, status } = await stokListesi({
        StokKod:   stokKod,
        TarihTipi: 2,
        IlkTarih:  ilkTarih,
        SonTarih:  `${new Date().getFullYear() + 1}-12-31`,
        Sort:      'sto_kod',
        Size:      String(size),
        Index:     index,
      });

      if (!ok) return res.status(status).json({ success: false, error: data });

      const stoklar = (mikroData(data).StokListesi ?? []) as Record<string, unknown>[];
      void mirrorMikroStoklar(stoklar);

      // Mirror matched items back to Firebase
      if (C.getAdminDb() && Array.isArray(stoklar)) {
        const stokCompanyId = await C.reqCompanyId(req);
        for (const s of stoklar) {
          const sku = s.sto_kod as string;
          if (!sku) continue;
          // KİRACI İZOLASYONU (2026-09-19): eski `.limit(1)` ilk eşleşeni alıyordu — aynı SKU başka kiracıda da
          // varsa ONUN ürününe stockLevel yazılabiliyordu. Çağıranın (ya da etiketsiz eski) kaydı seçilir.
          const snap = await C.getAdminDb().collection('inventory').where('sku', '==', sku).get();
          const hedef = snap.docs.find(dk => {
            const dc = ((dk.data() as Record<string, unknown>).companyId as string | undefined) || '';
            return !dc || dc === stokCompanyId;
          });
          if (hedef) {
            const qty = mikroStokMiktari(s);
            await hedef.ref.update({
              mikroStoKod:   sku,
              mikroSynced:   true,
              // Miktar alanı yoksa mevcut stockLevel'i EZME (bkz. mikroStokMiktari).
              ...(qty !== null ? { stockLevel: qty } : {}),
              mikroSyncedAt: pgServerTimestamp(),
            });
          }
        }
      }

      await C.writeAuditLog(C.reqActor(req), 'Mikro Stok Listesi Çekme', `${Array.isArray(stoklar) ? stoklar.length : 0} stok kaydı çekildi`);
      res.json({ success: true, count: Array.isArray(stoklar) ? stoklar.length : 0, data: stoklar, duration: Date.now() - t0 });
    } catch (err) {
      console.error('Mikro StokListesiV2 hatası:', err);
      res.status(500).json({ success: false, error: err instanceof Error ? err.message : String(err) });
    }
  });
  /** POST /api/mikro/cari/listesi — pull Mikro CariListesiV2 → Firebase.
   *  `nameSearch` (serbest kullanici girdisi, ornegin tedarikci arama kutusu)
   *  ISTEMCIDEN GELEN whereStr'i GECERSIZ KILAR ve sunucu tarafinda tek tirnak
   *  escape edilerek guvenli bir LIKE filtresine cevrilir - Mikro'nun kendi
   *  WhereStr'i serbest SQL parcasi kabul ettigi icin (SqlVeriOkuV2/ListesiV2
   *  ortak deseni) dogrudan client whereStr'i arama girdisiyle beslemek
   *  Mikro'nun sorgusuna enjeksiyon acardi. */
  // Rol kapısı (2026-10-10): yalnız kimlik + MFA idi — dış rol (B2B / Bayi) ve rolsüz hesap dâhil oturum açmış herkese açıktı.
  // Karar turu (2026-10-11, K1): İ1 — iki dal da (tam import ve arama) `leads`'e yazar → tek sabit `leads` yazma kapısı; kilitlenen: Satın Alma, Lojistik, Muhasebe (bilerek). Arama artık `cari/ara`'da (salt okur, aşağıda); bu ucun arama dalının istemcide çağıranı yok.
  app.post('/api/mikro/cari/listesi', C.requireAuth, C.requireMfaVerified, C.requireCollectionAccess('leads', 'write'), async (req: Request, res: Response) => {
    { const kilit = await yaziciyiIstegeBagla(C.getPgPool?.(), `mikro-cari-listesi:${Date.now().toString(36)}`, res); if (kilit) return res.status(423).json({ success: false, error: `Bakım kilidi: ${kilit.aciklama} (${kilit.baslangic}) — veri bakımı bitince tekrar deneyin.` }); }   // lead yazıcısı: bakım scripti bunun bitmesini bekler (bakimKilidi.ts)
    if (!(await getMikroCreds())) return res.status(503).json({ success: false, notConfigured: true });
    if (!C.getAdminDb()) return res.status(503).json({ success: false, error: 'Firebase Admin başlatılamadı.' });

    // 2026-07-31'de YENİDEN YAZILDI. Eski hali iki yönden eksikti:
    //  1) SAYFALAMA YOKTU — tek çağrı, `index` hiç artmıyordu. Bugün Mikro'da
    //     tam 200 cari olduğu için zarar görünmüyordu (sayfa boyutu da 200),
    //     ama 201. cari eklendiği gün gerisi SESSİZCE kaybolacaktı.
    //  2) YENİ MÜŞTERİ OLUŞTURMUYORDU — yalnız mikroCariKod'u eşleşen mevcut
    //     lead'i güncelliyordu; eşleşmeyen atlanıyordu. "Oluşturuldu: 0" bundan.
    // Artık gece cron'uyla AYNI mantık: tam sayfalama + upsert, eşleme
    // önceliği mikroCariKod → VKN → isim (elle oluşturulmuş kayıtların
    // mikroCariKod'u olmadığı için salt-kod eşleşme onları ikinci kez yaratırdı).
    const nameSearch = cariAramaMetni(req.body);   // kapı gövdeye bağlı değil (K1): iki dal da `leads` yazma kapısının arkasında
    // Mikro WhereStr serbest SQL parçası kabul eder; istemci whereStr'i ASLA
    // doğrudan geçirilmez (enjeksiyon). nameSearch escape'li LIKE'a çevrilir — kaçış TEK işlevden (`mikroLikeKacisi`,
    // `cari/ara` ile ortak; 2026-10-17'den beri tırnak benzerlerini de `_` jokerine çevirir).
    const whereStr = nameSearch
      ? `cari_unvan1 LIKE '%${mikroLikeKacisi(nameSearch)}%'`
      : "cari_baglanti_tipi=0 and cari_lastup_date > '2000/01/01'";
    const SAYFA = 200;
    const MAKS_SAYFA = nameSearch ? 1 : 50;   // arama tek sayfa (en çok 200 cari); tam import 10.000 cari tavanı
    const t0 = Date.now();

    try {
      const cariler: Record<string, unknown>[] = [];
      let tavanaCarpti = false;
      for (let index = 0; index < MAKS_SAYFA; index++) {
        const { ok, data, status } = await cariListesi({
          FieldName: 'cari_kod,cari_unvan1,cari_unvan2,cari_vdaire_no,cari_vdaire_adi,cari_EMail,cari_CepTel,cari_efatura_fl,cari_hareket_tipi,cari_baglanti_tipi',
          WhereStr:  whereStr,
          Sort:      'cari_kod',
          Size:      String(SAYFA),
          Index:     index,
        });
        if (!ok) return res.status(status).json({ success: false, error: mikroHata(data) });
        const sayfa = (mikroData(data).CariListesi ?? []) as Record<string, unknown>[];
        if (!sayfa.length) break;
        cariler.push(...sayfa);
        if (sayfa.length < SAYFA) break;
        if (index === MAKS_SAYFA - 1) tavanaCarpti = true;
      }
      void mirrorMikroCariler(cariler);

      // ── Upsert: eşleşen güncellenir, eşleşmeyen OLUŞTURULUR ──
      const companyId = await C.reqCompanyId(req);
      // KİRACI SINIRI: VKN (vergi no) eşleşmesi özellikle riskli — iki FARKLI
      // kiracının aynı gerçek firmayla müşteri ilişkisi olması gayet olası.
      // Filtre yoksa Kiracı A'nın senkronu Kiracı B'nin cari kaydını sessizce
      // ele geçirirdi (stok import'unda bugün bulunan sınıfın aynısı).
      const leadSnap = await C.tenantSnap('leads', companyId);
      const leadByKod = new Map<string, AdminDocRef>();
      const leadByVkn = new Map<string, AdminDocRef>();
      const leadByName = new Map<string, AdminDocRef>();
      const vknNorm = (v?: string) => (v || '').replace(/\D/g, '');
      for (const d of leadSnap.docs) {
        const data = d.data();
        const dc = (data.companyId as string | undefined) || '';
        if (dc && dc !== companyId) continue;
        const kod = (data.mikroCariKod as string)?.trim();
        if (kod && !leadByKod.has(kod)) leadByKod.set(kod, d.ref);
        const vkn = vknNorm((data.taxId as string) || (data.taxNo as string));
        if (vkn && !leadByVkn.has(vkn)) leadByVkn.set(vkn, d.ref);
        // İsim anahtarı TEK KAYNAK (isimAnahtari.ts, Türkçe locale) — gelen taraf da aynı fonksiyon.
        const nameKey = firmaAnahtari(data);
        if (nameKey && !leadByName.has(nameKey)) leadByName.set(nameKey, d.ref);
      }

      let yeni = 0, guncel = 0;
      let batch = C.getAdminDb().batch(); let ops = 0;
      const flush = async () => { if (ops > 0) { await batch.commit(); batch = C.getAdminDb()!.batch(); ops = 0; } };
      // Gövde/eşleme TEK KAYNAKTA (server/mikro/eslemeCari.ts): bilinmeyen alan
      // YAZILMAZ (update mevcut değeri korur), `status` YALNIZ yeni kayıtta.
      const eslemeler: CariEsleme[] = [];
      for (const c of cariler) {
        const esleme = cariEsle(c, { companyId, zamanDamgasi: pgServerTimestamp() });
        if (!esleme) continue;                       // cari_kod yok → satır atlanır (eski `if (!kod) continue`)
        eslemeler.push(esleme);
        const { cariKod: kod, alanlar } = esleme;
        const vkn = vknNorm(typeof alanlar.taxId === 'string' ? alanlar.taxId : '');
        const nameKey = isimAnahtari(alanlar.name);
        const ref = leadByKod.get(kod)
          || (vkn ? leadByVkn.get(vkn) : undefined)
          || (nameKey ? leadByName.get(nameKey) : undefined);
        if (ref) { batch.update(ref, alanlar); guncel++; }
        else {
          const newRef = C.getAdminDb().collection('leads').doc();
          batch.set(newRef, { ...alanlar, ...esleme.yeniKayitAlanlari, source: 'mikro_import', createdAt: pgServerTimestamp() });
          leadByKod.set(kod, newRef);
          yeni++;
        }
        if (++ops >= 400) await flush();
      }
      await flush();
      const eslemeOzeti = cariEslemeOzeti(eslemeler);
      if (eslemeOzeti.okumaArizasi.length) console.warn('[cari/listesi] okuma arızası:', eslemeOzeti.not);

      const duration = Date.now() - t0;
      const ozet = `${cariler.length} cari çekildi — ${yeni} yeni, ${guncel} güncellendi${tavanaCarpti ? (nameSearch ? ` — arama ilk ${SAYFA} eşleşmeyle sınırlandı` : ' — SAYFA TAVANINA ÇARPTI, veri eksik') : ''}${eslemeOzeti.not ? ` — ${eslemeOzeti.not}` : ''}`;
      await C.writeSyncLog('CariListesiV2', 'lead', ozet, true, null, null, duration, C.reqActor(req));
      await C.writeAuditLog(C.reqActor(req), 'Mikro Cari Listesi Çekme', ozet);
      res.json({ success: true, count: cariler.length, created: yeni, updated: guncel,
                 ...(tavanaCarpti ? { truncated: true, limit: MAKS_SAYFA * SAYFA } : {}),
                 ...(eslemeOzeti.not ? { note: eslemeOzeti.not } : {}), duration });
    } catch (err) {
      console.error('Mikro CariListesiV2 hatası:', err);
      res.status(500).json({ success: false, error: err instanceof Error ? err.message : String(err) });
    }
  });
  /** POST /api/mikro/import/stok — import ALL Mikro stock → Firebase inventory.
   *  ARKA PLAN İŞİ (2026-09-24): yanıt anında `{ started:true, job:'mikroImport-stok' }`; ilerleme/sonuç
   *  `jobs/mikroImport-stok` (created/updated/errors/bozukKayit/zamanAsimiSayfa/zamanAsimiKayit/fiyatliUrun/
   *  note/offset/sonSayfaMs/durationMs/error). Eski `{created,…}` yanıtı istemci şartnamesine devredildi. */
  // Rol kapısı (2026-10-10): yalnız kimlik + MFA idi — dış rol (B2B / Bayi) ve rolsüz hesap dâhil oturum açmış herkese açıktı. Kapı = hedef koleksiyon (`inventory` yazma).
  app.post('/api/mikro/import/stok', C.requireAuth, C.requireMfaVerified, C.requireCollectionAccess('inventory', 'write'), async (req: Request, res: Response) => {
    if (!(await getMikroCreds())) return res.status(503).json({ success: false, notConfigured: true });
    if (!C.getAdminDb()) return res.status(503).json({ success: false, error: 'Firebase Admin başlatılamadı.' });

    // Data is scoped by companyId (= uid of the account owner) — the app's
    // inventory listener filters on it, so imports MUST set it or items are invisible.
    // Kiracı = reqCompanyId, ham uid DEĞİL (gerekçe: reqCompanyId tanımı).
    // req YALNIZ burada okunur (yanıt ÖNCESİ); `calistir` gövdesi req/res bilmez.
    const companyId = await C.reqCompanyId(req);
    const actor = C.reqActor(req);
    const isAdi = mikroIsAdi('/api/mikro/import/stok');   // 'mikroImport-stok' — src/lib/mikroIsAdi.ts TEK sözlük
    const sonuc = await arkaPlanIsiBaslat(arkaPlanDep(), {
      isAdi, companyId, actor,
      senkronKaydi: { operation: 'ImportStok', entityType: 'inventory' },
      // lead yazıcısı: bakım scripti bunun bitmesini bekler (bakimKilidi.ts). Kayıt artık İŞ ömrünce
      // durur (eski `yaziciyiIstegeBagla` yanıt bitince siliyordu — anında yanıtla bu, işi ilk saniyede
      // "yazıcı değil" sayardı).
      yaziciAdi: arkaPlanYaziciAdi(isAdi, Date.now()),
      calistir: async (ilerle) => {
      // Snapshot'lar aşağıda zaten çekiliyor; çözücüler ONLARIN id'lerinden
      // kurulur — aynı koleksiyonu istek başına iki kez tam gövdeyle taramamak
      // için (2026-08-22 verimlilik bulgusu). (Yanıt <1 sn kalsın diye ~2.367 doküman artık
      // `calistir` içinde, yanıttan SONRA okunur.)
      const invSnapOnce  = await C.tenantSnap('inventory', companyId);
      const depoSnapOnce = await C.tenantSnap('warehouses', companyId);
      const invId  = C.mikroIdCozucuIds(invSnapOnce.docs.map(d => d.id), companyId);
      const depoId = C.mikroIdCozucuIds(depoSnapOnce.docs.map(d => d.id), companyId);
      // ÇÖZÜCÜ, YAZILAN KOLEKSİYONUN KENDİSİNDEN kurulmalı: "eski biçimli id var mı"
      // kararı o koleksiyonun id'lerine bakar. Aşağıda warehouseItems ve
      // wmsLocations'a da yazılıyor; onlar için inventory/warehouses çözücüsünü
      // kullanmak kararı YANLIŞ koleksiyona sordurur ve C11'in kapatmaya
      // çalıştığı kiracılar-arası id çakışmasını geri getirir (code-review).
      const whItemId = await C.mikroIdCozucu('warehouseItems', companyId);

      const t0 = Date.now();   // yalnız log için; durationMs helper'da
      let created = 0, updated = 0, errors = 0;
      /** Sayfalama sayaçları (adaptifSayfalama.ts): bozuk kayıt ≠ zaman aşımı. */
      const sayac: SayfaSayaclari = { bozukKayit: 0, zamanAsimiSayfa: 0, zamanAsimiKayit: 0 };
      /** Mikro'dan en az bir satış fiyatı gelen ürün sayısı (özet raporlanır). */
      let fiyatliUrun = 0;
      /** Mikro'nun vermediği alanların satır sayacı — import notuna ve okuma arızası uyarısına girer. */
      const stokSayac = sayacOlustur();
      /** Görünen ad/kategori: stokEsle yazmıyorsa MEVCUT dokümandaki değeri kullan (warehouseItems
       *  + kategori senkronu için lazım); o da yoksa undefined → alan hiç yazılmaz (merge:true
       *  bayat değeri korur; '' ya da 'Genel' UYDURULMAZ). */
      const coz = (yeni: string | undefined, eski: unknown): string | undefined =>
        yeni ?? (typeof eski === 'string' && eski.trim() ? eski : undefined);

      // Prefetch ALL inventory docs → Map<sku, ref>. ETİKETSİZ (companyId boş)
      // eski kayıtlar bilerek dahil — SKU ile eşleşip iyileştirilir (companyId
      // yazılır), çoğaltılmaz. Ama BAŞKA kiracıya ait (companyId DOLU ve farklı)
      // kayıt haritaya HİÇ girmez: aşağıdaki `batch.update(existingRef, item)`
      // item.companyId'yi KOŞULSUZ yazıyor — filtre olmasa eşleşen yabancı doküman
      // bu kiracıya SESSİZCE devredilirdi (2026-08-11'de bulundu; en sık kullanılan
      // "Stokları İçeri Al" düğmesi). Yabancı SKU haritada yoksa YENİ doküman
      // açılır — kiracı başına ayrı kayıt, doğru multi-tenant davranışı.
      const existingSnap = invSnapOnce;   // yukarıda bir kez çekildi
      // Değer artık {ref, veri}: stokEsle MEVCUT dokümanı görmeli — Mikro bir alanı boş
      // döndüğünde elle düzeltilmiş ad/kategori/birim ve kullanıcının girdiği stok eşiği
      // EZİLMESİN diye (bkz. server/mikro/eslemeStok.ts başlığı, "bilinçli farklar").
      const existingBySku = new Map<string, { ref: AdminDocRef; veri?: Record<string, unknown> }>();
      for (const docSnap of existingSnap.docs) {
        const veri = docSnap.data() as Record<string, unknown>;
        const dc = (veri.companyId as string | undefined) || '';
        if (dc && dc !== companyId) continue;
        const sku = (veri.sku as string)?.trim();
        if (sku && !existingBySku.has(sku)) existingBySku.set(sku, { ref: docSnap.ref, veri });
      }

      // Vergi tablosunu bir kez çek: sto_perakende_vergi indeksini gerçek
      // yüzdeye çevirmek için gerekli (bkz. vergiOraniCoz).
      const vergiTablosu = await mikroVergiOranlari();

      // Depo adları — "Depo 2" yerine "ESKI SANAYI" gösterebilmek için.
      // Depo Tanımları import'u çalıştıysa warehouses'ta mikro-depo-<no> id'li
      // dokümanlar vardır. Yoksa harita boş kalır ve kod numarası gösterilir.
      const depoAdlari = new Map<string, string>();
      try {
        const depoSnap = depoSnapOnce;    // yukarıda bir kez çekildi
        for (const d of depoSnap.docs) {
          const x = d.data() as Record<string, unknown>;
          const no = x.depoNo;
          if (no != null && x.name) depoAdlari.set(String(no), String(x.name));
        }
      } catch { /* depo adı çözülemezse kod gösterilir */ }

      let batch = C.getAdminDb().batch();
      let batchOps = 0;
      const commitBatch = async () => {
        if (batchOps > 0) { await batch.commit(); batch = C.getAdminDb()!.batch(); batchOps = 0; }
      };

      // Mikro depo kodları (sto_yer_kod) → warehouses + wmsLocations + warehouseItems
      const depotCodes = new Map<string, number>(); // kod → ürün sayısı
      // Mikro'dan gelen gerçek kategoriler — import sonunda dummy chip'leri değiştirir
      const categorySet = new Set<string>();

      // ── Adaptif sayfalama ───────────────────────────────────────────────────
      // Gövde TEK KAYNAKTA: server/mikro/adaptifSayfalama.ts (araligiTopla). Bozuk aralık
      // 100 → 20 → 5 → 1 daraltılır; zaman aşımı (listeZamanAsimiMs()) AYRI sayılır.
      // try/catch YOK: throw'u `araligiTopla` sınıflar (TimeoutError → daralt, diğer → işi düşür;
      // Mikro hiç yanıt vermiyorsa devre kesici `MikroYanitVermiyorHatasi`, sürekli null/IsError dönüyorsa
      // `MikroVeriVermiyorHatasi` → iş error ile biter, kilit açılır).
      // Index = offset / size (Mikro Index sayfa numarasıdır).
      const fetchRange = async (offset: number, size: number): Promise<Record<string, unknown>[] | null> => {
        const { ok, data } = await stokListesi({
          StokKod: '', TarihTipi: 2,
          IlkTarih: '2000-01-01',
          SonTarih: `${new Date().getFullYear() + 1}-12-31`,
          Sort: 'sto_kod', Size: String(size), Index: offset / size,
        }, { zamanAsimiMs: listeZamanAsimiMs() });
        if (!ok || typeof data === 'string') return null; // "Api Server Error" vb.
        const r0 = ((data as Record<string, unknown>)?.result as Record<string, unknown>[])?.[0];
        if (!r0 || r0.IsError) return null;
        const rows = mikroData(data).StokListesi;
        return Array.isArray(rows) ? (rows as Record<string, unknown>[]) : null;
      };

      const CHUNK = 100;
      let offset = 0;
      let reachedEnd = false;
      while (!reachedEnd && offset < 50000) {
        // K-A: sonSayfaMs = bu CHUNK'ın TÜM Mikro süresi (daraltma alt çağrıları DÂHİL);
        // MIKRO_LISTE_ZAMAN_ASIMI_MS ayarı için ilk canlı koşuda jobs dokümanından okunur.
        const t = Date.now();
        const { rows: stoklar, end } = await araligiTopla(fetchRange, offset, CHUNK, ALT_STOK, sayac);
        const sonSayfaMs = Date.now() - t;
        void mirrorMikroStoklar(stoklar);
        reachedEnd = end;
        offset += CHUNK;
        if (stoklar.length === 0) { if (end) break; else continue; }

        for (const s of stoklar) {
          const sku = (s.sto_kod as string)?.trim();
          if (!sku) continue;

          try {
            // Gövde tek kaynakta (server/mikro/eslemeStok.ts → stokEsle): bilinmeyen alan
            // YAZILMAZ (update mevcut değeri korur) ve sayaca girer. Taşınan canlı-doğrulama
            // notları (sto_perakende_vergi İNDEKStir, fiyat kaynağı ayrı tablodur, boş `prices`
            // elle girilen fiyatı ezerdi, Retail yoksa `price: 0` uydurulmaz) o dosyanın
            // başlığında ve fonksiyon içi yorumlarında duruyor.
            const mevcutKayit = existingBySku.get(sku);
            const { alanlar, bilinmeyen } = stokEsle(s, mevcutKayit?.veri, { vergiTablosu });
            sayacaEkle(stokSayac, bilinmeyen);
            if (alanlar.prices) fiyatliUrun++;
            const qty = alanlar.stockLevel ?? null;
            const item = { companyId, ...alanlar, mikroSyncedAt: pgServerTimestamp() };

            const urunAdi     = coz(alanlar.name,     mevcutKayit?.veri?.name);
            const kategoriAdi = coz(alanlar.category, mevcutKayit?.veri?.category);

            // Upsert via batch: update if exists, create if not
            if (mevcutKayit) {
              batch.update(mevcutKayit.ref, item);
              updated++;
            } else {
              const newRef = C.getAdminDb().collection('inventory').doc();
              batch.set(newRef, { stockLevel: 0, ...item, createdAt: pgServerTimestamp() });
              // guard against duplicate SKUs across pages — ikinci kez YENİ doküman açılmasın
              existingBySku.set(sku, { ref: newRef, veri: item as Record<string, unknown> });
              created++;
            }
            batchOps++;

            if (kategoriAdi) categorySet.add(kategoriAdi);

            // Depo kaydı: Depo sekmesi warehouseItems koleksiyonundan okur
            // sto_yer_kod BOŞSA '1' UYDURMA (2026-08-01 düzeltmesi). Eski kod
            // `|| '1'` yapıyordu; Mikro'da bu alan doldurulmadığı için TÜM
            // ürünler "Depo 1"de görünüyordu, oysa stok fiilen 2 numarada.
            // Bilinmiyorsa bilinmiyor yazılır — yanlış depo göstermek, depo
            // göstermemekten kötüdür.
            const yerKod = String(s.sto_yer_kod ?? '').trim();
            if (yerKod) depotCodes.set(yerKod, (depotCodes.get(yerKod) ?? 0) + 1);
            const depoAdi = yerKod
              ? (depoAdlari.get(yerKod) || `Depo ${yerKod}`)
              : 'Depo belirtilmemiş';
            const whItemRef = C.getAdminDb().collection('warehouseItems')
              .doc(whItemId(sku.replace(/[/\\]/g, '_')));
            batch.set(whItemRef, {
              companyId,
              // Ad/kategori bilinmiyorsa (Mikro boş döndü, kayıt da yeni değil) alan
              // yazılmaz — merge:true mevcut adı korur; boş metin yazmak ekranda
              // ürünü isimsiz gösterirdi.
              ...(urunAdi ? { productName: urunAdi } : {}),
              sku,
              // Miktar bilinmiyorsa depo kaydının quantity'sini de EZME.
              ...(qty !== null ? { quantity: qty } : {}),
              ...(yerKod ? { warehouseId: `mikro-depo-${yerKod}` } : {}),
              location:    depoAdi,
              ...(kategoriAdi ? { category: kategoriAdi } : {}),
              source:      'mikro_import',
              updatedAt:   pgServerTimestamp(),
            }, { merge: true });
            batchOps++;

            if (batchOps >= 440) await commitBatch();
          } catch (itemErr) {
            console.warn(`Stok import hatası (${sku}):`, itemErr);
            errors++;
          }
        }

        console.log(`Stok import: offset ${offset} — toplam ${created + updated} işlendi${sayac.bozukKayit ? `, ${sayac.bozukKayit} bozuk kayıt atlandı` : ''}`);
        await ilerle({ processed: created + updated, created, updated, errors,
                       bozukKayit: sayac.bozukKayit, zamanAsimiSayfa: sayac.zamanAsimiSayfa, zamanAsimiKayit: sayac.zamanAsimiKayit,
                       offset, sonSayfaMs });
      }

      await commitBatch();

      // Depoları yaz: Depo sekmesi (warehouses) + Mobil WMS (wmsLocations)
      for (const [kod, itemCount] of depotCodes) {
        await C.getAdminDb().collection('warehouses').doc(depoId(`depo-${kod}`)).set({
          companyId,
          name:      `Depo ${kod}`,
          code:      kod,
          source:    'mikro_import',
          itemCount,
          updatedAt: pgServerTimestamp(),
        }, { merge: true });
        // wmsLocations BURADAN YAZILMIYOR (2026-08-28).
        // Bu döngü `sto_yer_kod` üzerinden dönüyor; o alan bu kurulumda tüm
        // ürünlerde boş, yani döngü hiç çalışmıyordu — Mobil WMS aylarca boş
        // kaldı. Üstelik buradaki kayıt `warehouseId` taşımıyordu, dolayısıyla
        // yazılsa bile ekranda Depo sütunu "—" görünürdü.
        // Yetkili kaynak: /api/mikro/import/depo (DEPOLAR tablosu), gerçek
        // depo adı + warehouseId ile yazar ve eski kayıtları temizler.
      }

      // Kategorileri senkronize et: Mikro kategorilerini ekle, kullanılmayan
      // (dummy seed) kategorileri kaldır. Chip listesi categories koleksiyonu +
      // envanterdeki gerçek kategorilerden türediği için bu güvenlidir.
      if (categorySet.size > 0) {
        // YALNIZ BU KİRACININ kategorileri (2026-08-22 denetim bulgusu C9).
        // Eskiden `collection('categories').get()` TÜM kiracıların kategorilerini
        // okuyor ve Mikro setinde olmayan HER kategoriyi siliyordu — B kiracısı
        // import çalıştırınca A kiracısının elle açtığı kategoriler gidiyordu.
        // Yeni kategoriler de companyId'siz yazılıyordu (herkese görünür).
        const mevcutKats = await C.loadCompanyDocs('categories', companyId);
        const catBatch = C.getAdminDb().batch();
        const seen = new Set<string>();
        for (const cat of mevcutKats) {
          const name = (cat.name as string) || '';
          // Yalnız Mikro'dan gelmiş (source:'mikro_import') olup artık Mikro'da
          // olmayanı sil — kullanıcının ELLE açtığı kategoriye dokunma. Eski
          // davranış "Mikro setinde yoksa sil" idi ve elle açılanları da yutuyordu.
          const mikroKaynakli = (cat.source as string) === 'mikro_import';
          if (!categorySet.has(name)) {
            if (mikroKaynakli) catBatch.delete(C.getAdminDb().collection('categories').doc(String(cat.id)));
          } else seen.add(name);
        }
        for (const name of categorySet) {
          if (!seen.has(name)) {
            catBatch.set(C.getAdminDb().collection('categories').doc(), {
              name, source: 'mikro_import', companyId,
              createdAt: pgServerTimestamp(),
            });
          }
        }
        await catBatch.commit();
      }

      const duration = Date.now() - t0;
      // Fiyat kapsamı GÖRÜNÜR olmalı: import "2367 güncellendi" deyip fiyatların
      // hiç gelmediğini gizliyordu (kullanıcı ekranda 0 TL görünce fark etti).
      // fiyatliUrun = 0 ise sorun Cetpa'da değil, Mikro kartlarında fiyat yok demektir.
      const fiyatNot = `${fiyatliUrun}/${created + updated} üründe satış fiyatı bulundu`;
      // Bilinmeyen alan sayacı + OKUMA ARIZASI: bir alan satırların TAMAMINDA boşsa bu veri
      // değil kolon adı/şema sorunudur — uyarı notun BAŞINA girer (sessiz-sıfır sınıfının
      // import karşılığı; ekranda "2367 güncellendi" deyip alanın hiç gelmediğini gizlemesin).
      // KRİTİK küme: STOK_KRITIK (ürün adı + KDV oranı). Miktar ve fiyat BİLEREK dışarıda —
      // liste ucu miktar taşımıyor, fiyat kapsamını `fiyatNot` zaten ayrıca söylüyor.
      const stokArizalari = okumaArizalari(stokSayac, STOK_KRITIK);
      const uyari = okumaArizasiNotu(stokArizalari);
      if (uyari) console.warn('[import/stok]', uyari);
      const sayacMetni = sayacNotu(stokSayac, stokArizalari);
      const note = [uyari, fiyatNot, sayacMetni].filter(Boolean).join(' — ');
      const ozet = `${created} yeni / ${updated} güncel — ${note}${sayac.bozukKayit ? ` / ${sayac.bozukKayit} bozuk atlandı` : ''}${zamanAsimiEki(sayac)}`;
      console.log(`Stok import tamamlandı — oluşturuldu: ${created}, güncellendi: ${updated}, ${note}, hata: ${errors}, bozuk atlanan: ${sayac.bozukKayit}, zaman aşımı: ${sayac.zamanAsimiKayit}, süre: ${duration}ms`);
      // syncLog'u helper yazar (aynı argümanlar: ImportStok / inventory / ozet / success / duration / actor).
      return {
        jobAlanlari: { created, updated, errors, bozukKayit: sayac.bozukKayit, zamanAsimiSayfa: sayac.zamanAsimiSayfa,
                       zamanAsimiKayit: sayac.zamanAsimiKayit, fiyatliUrun, note },
        ozet, basarili: sayac.zamanAsimiKayit === 0, hata: zamanAsimiHatasi(sayac),
      };
      },
    });
    return arkaPlanYaniti(res, sonuc);
  });
  /** POST /api/mikro/import/cari — import ALL Mikro cari → Firebase leads.
   *  ARKA PLAN İŞİ (2026-09-24): yanıt anında `{ started:true, job:'mikroImport-cari' }`; ilerleme/sonuç
   *  `jobs/mikroImport-cari` (created/updated/errors/bozukKayit/zamanAsimiSayfa/zamanAsimiKayit/sayfa/sonSayfaMs/note/error). */
  // Rol kapısı (2026-10-10): yalnız kimlik + MFA idi — dış rol (B2B / Bayi) ve rolsüz hesap dâhil oturum açmış herkese açıktı. Kapı = hedef koleksiyon (`leads` yazma).
  app.post('/api/mikro/import/cari', C.requireAuth, C.requireMfaVerified, C.requireCollectionAccess('leads', 'write'), async (req: Request, res: Response) => {
    if (!(await getMikroCreds())) return res.status(503).json({ success: false, notConfigured: true });
    if (!C.getAdminDb()) return res.status(503).json({ success: false, error: 'Firebase Admin başlatılamadı.' });

    // Data is scoped by companyId — the app's leads listener filters on it.
    // Kiracı = reqCompanyId, ham uid DEĞİL (gerekçe: reqCompanyId tanımı).
    // req YALNIZ burada okunur (yanıt ÖNCESİ); `calistir` gövdesi req/res bilmez.
    const companyId = await C.reqCompanyId(req);
    const actor = C.reqActor(req);
    const isAdi = mikroIsAdi('/api/mikro/import/cari');   // 'mikroImport-cari' — src/lib/mikroIsAdi.ts TEK sözlük
    const sonuc = await arkaPlanIsiBaslat(arkaPlanDep(), {
      isAdi, companyId, actor,
      senkronKaydi: { operation: 'ImportCari', entityType: 'lead' },
      // lead yazıcısı: bakım scripti bunun bitmesini bekler (bakimKilidi.ts); kayıt İŞ ömrünce durur.
      yaziciAdi: arkaPlanYaziciAdi(isAdi, Date.now()),
      calistir: async (ilerle) => {
      const t0 = Date.now();   // yalnız log için; durationMs helper'da
      let created = 0, updated = 0, errors = 0;
      const PAGE_SIZE = 500;
      /** Sayfalama sayaçları (adaptifSayfalama.ts): bozuk kayıt ≠ zaman aşımı. */
      const sayac: SayfaSayaclari = { bozukKayit: 0, zamanAsimiSayfa: 0, zamanAsimiKayit: 0 };

      // Prefetch ALL leads → Map<mikroCariKod, ref> + Map<VKN, ref> + Map<isim, ref>.
      // ETİKETSİZ (companyId boş) eski kayıtlar bilerek dahil — cari koduyla
      // eşleşip iyileştirilir. VKN/isim fallback'i şart: manuel oluşturulmuş
      // (CRM/Muhasebe/B2B formları) bir lead'in hiç mikroCariKod'u olmaz.
      // KİRACI SINIRI: BAŞKA kiracıya ait (companyId DOLU ve farklı) kayıt
      // haritaya girmez — VKN eşleşmesi özellikle riskli, iki farklı kiracının
      // aynı gerçek firmayla müşteri ilişkisi olması olası (2026-08-11'de bulundu).
      const normalizeVkn = (v?: string) => (v || '').replace(/\D/g, '');
      const existingSnap = await C.tenantSnap('leads', companyId);
      const existingByKod = new Map<string, AdminDocRef>();
      const existingByVkn = new Map<string, AdminDocRef>();
      const existingByName = new Map<string, AdminDocRef>();
      for (const docSnap of existingSnap.docs) {
        const data = docSnap.data();
        const dc = (data.companyId as string | undefined) || '';
        if (dc && dc !== companyId) continue;
        const kod = (data.mikroCariKod as string)?.trim();
        if (kod && !existingByKod.has(kod)) existingByKod.set(kod, docSnap.ref);
        const vkn = normalizeVkn((data.taxId as string) || (data.taxNo as string));
        if (vkn && !existingByVkn.has(vkn)) existingByVkn.set(vkn, docSnap.ref);
        // İsim anahtarı TEK KAYNAK (isimAnahtari.ts, Türkçe locale) — gelen taraf da aynı fonksiyon.
        const nameKey = firmaAnahtari(data);
        if (nameKey && !existingByName.has(nameKey)) existingByName.set(nameKey, docSnap.ref);
      }

      let batch = C.getAdminDb().batch();
      let batchOps = 0;
      const commitBatch = async () => {
        if (batchOps > 0) { await batch.commit(); batch = C.getAdminDb()!.batch(); batchOps = 0; }
      };

      // Tüm sayfaların eşlemeleri — döngü bitince `cariEslemeOzeti` ile sayaç/uyarı
      // üretilir. Sayfalama döngüsünün DIŞINDA durmalı: içeride tanımlanırsa her
      // sayfa sayacı sıfırlar ve "hiçbir satırda okunamadı" kararı yanlış çıkar.
      const eslemeler: CariEsleme[] = [];

      // ── Sayfalama: TEK KAYNAK server/mikro/adaptifSayfalama.ts (stok import'uyla aynı) ──
      // GÖRÜNÜR fark (kabul edilen sapma 3): eski `if (!ok) break;` sayfalamayı SESSİZCE bitiriyordu,
      // kısmi import "tamamlandı" görünüyordu. Artık bozuk aralık 500 → 100 → 20 → 5 → 1 daraltılır,
      // gerçekten bozuk kayıt sayılır, devam edilir (Mikro hiç yanıt vermiyorsa devre kesici işi
      // `MikroYanitVermiyorHatasi`, SÜREKLİ null/IsError dönüyorsa `MikroVeriVermiyorHatasi` ile bitirir —
      // adaptifSayfalama.ts; eskiden 63.100 çağrı + "50000 bozuk atlandı" success:true). Gövde (FieldName/WhereStr/Sort) BİREBİR;
      // Index = offset / size (500'lük ilk seviyede eski `index`e eşit).
      const getir = async (offset: number, size: number): Promise<Record<string, unknown>[] | null> => {
        const { ok, data } = await cariListesi({
          FieldName: 'cari_kod,cari_unvan1,cari_unvan2,cari_vdaire_no,cari_vdaire_adi,cari_EMail,cari_CepTel,cari_efatura_fl,cari_hareket_tipi,cari_baglanti_tipi,cari_muh_kod',
          WhereStr: "cari_baglanti_tipi=0 and cari_lastup_date > '2000/01/01'",
          Sort: 'cari_kod', Size: String(size), Index: offset / size,
        }, { zamanAsimiMs: listeZamanAsimiMs() });
        if (!ok || typeof data === 'string') return null;   // "Api Server Error" vb. → daralt
        const r0 = ((data as Record<string, unknown>)?.result as Record<string, unknown>[])?.[0];
        if (!r0 || r0.IsError) return null;
        // Eski kodun `CariListesi ?? []` paritesi: OK yanıtta liste alanı yoksa "sayfa boş" (liste bitti)
        // sayılır, daraltmaya DÜŞÜRÜLMEZ (bilinçli fark: stok `fetchRange` orada null döner — 709 paritesi).
        const rows = mikroData(data).CariListesi ?? [];
        return Array.isArray(rows) ? (rows as Record<string, unknown>[]) : null;
      };

      let offset = 0;
      let end = false;
      while (!end && offset < 50000) {
        // K-A: sonSayfaMs = bu sayfanın TÜM Mikro süresi (daraltma alt çağrıları DÂHİL).
        const t = Date.now();
        const sayfaSonucu = await araligiTopla(getir, offset, PAGE_SIZE, ALT_CARI, sayac);
        const sonSayfaMs = Date.now() - t;
        const cariler = sayfaSonucu.rows;
        end = sayfaSonucu.end;
        offset += PAGE_SIZE;
        void mirrorMikroCariler(cariler);
        if (cariler.length === 0) { if (end) break; else continue; }

        for (const c of cariler) {
          // Gövde/eşleme TEK KAYNAKTA (server/mikro/eslemeCari.ts).
          const esleme = cariEsle(c, { companyId, zamanDamgasi: pgServerTimestamp() });
          if (!esleme) continue;                     // cari_kod yok → satır atlanır
          const { cariKod, alanlar } = esleme;       // `try` DIŞINDA: catch mesajı cariKod'u kullanıyor

          try {
            eslemeler.push(esleme);
            // Upsert oncelik sirasi: mikroCariKod (zaten Mikro'yla eslesmis) ->
            // VKN (en guvenilir kimlik) -> case-insensitive isim.
            const vkn = normalizeVkn(typeof alanlar.taxId === 'string' ? alanlar.taxId : '');
            const nameKey = isimAnahtari(alanlar.name);
            const existingRef = existingByKod.get(cariKod)
              || (vkn ? existingByVkn.get(vkn) : undefined)
              || (nameKey ? existingByName.get(nameKey) : undefined);

            const targetRef = existingRef ?? C.getAdminDb().collection('leads').doc();
            if (existingRef) {
              batch.update(targetRef, alanlar);      // companyId zaten alanlar'da (self-heal)
              updated++;
            } else {
              // `source`/`status` YALNIZ yeni kayıtta: güncellemede elle açılan lead'in kökeni
              // ve kullanıcının işaretlediği durum EZİLMEZ. `source` için bu 2026-09-05
              // incelemesinde düzeltilmişti (import'a bir kez yakalanan elle lead 'mikro_import'
              // oluyor, birleştirme scripti onu Mikro kopyası sanıp SİLEBİLİRDİ); `status`
              // aynı sınıftaydı ve atlanmıştı — her import kullanıcının işaretlediği durumu
              // 'Active'e geri alıyordu. Artık ikisi de `yeniKayitAlanlari`/burada.
              batch.set(targetRef, { ...alanlar, ...esleme.yeniKayitAlanlari, source: 'mikro_import', createdAt: pgServerTimestamp() });
              created++;
            }
            existingByKod.set(cariKod, targetRef);
            if (vkn) existingByVkn.set(vkn, targetRef);
            if (nameKey) existingByName.set(nameKey, targetRef);
            batchOps++;
            if (batchOps >= 450) await commitBatch();
          } catch (itemErr) {
            console.warn(`Cari import hatası (${cariKod}):`, itemErr);
            errors++;
          }
        }

        console.log(`Cari import: sayfa ${offset / PAGE_SIZE} tamamlandı — toplam ${created + updated} işlendi`);
        await ilerle({ processed: created + updated, created, updated, errors, sayfa: offset / PAGE_SIZE,
                       bozukKayit: sayac.bozukKayit, zamanAsimiSayfa: sayac.zamanAsimiSayfa, zamanAsimiKayit: sayac.zamanAsimiKayit,
                       sonSayfaMs });
      }

      await commitBatch();

      const duration = Date.now() - t0;
      const eslemeOzeti = cariEslemeOzeti(eslemeler);
      if (eslemeOzeti.okumaArizasi.length) console.warn('[import/cari] okuma arızası:', eslemeOzeti.not);
      const ozet = `${created} yeni / ${updated} güncel${eslemeOzeti.not ? ` — ${eslemeOzeti.not}` : ''}` +
        `${sayac.bozukKayit ? ` / ${sayac.bozukKayit} bozuk atlandı` : ''}${zamanAsimiEki(sayac)}`;
      console.log(`Cari import tamamlandı — oluşturuldu: ${created}, güncellendi: ${updated}, hata: ${errors}, bozuk: ${sayac.bozukKayit}, zaman aşımı: ${sayac.zamanAsimiKayit}, süre: ${duration}ms`);
      // syncLog'u helper yazar (ImportCari / lead / ozet / success / duration / actor).
      return {
        jobAlanlari: { created, updated, errors, bozukKayit: sayac.bozukKayit, zamanAsimiSayfa: sayac.zamanAsimiSayfa,
                       zamanAsimiKayit: sayac.zamanAsimiKayit, note: eslemeOzeti.not ?? null },
        ozet, basarili: sayac.zamanAsimiKayit === 0, hata: zamanAsimiHatasi(sayac),
      };
      },
    });
    return arkaPlanYaniti(res, sonuc);
  });
  // ── Mikro Genel Liste Import'ları ────────────────────────────────────────────
  // Mikro list methodlarının yanıt alan adları belgelenmemiş — Data içindeki ilk
  // diziyi alır, satırları ham haliyle hedef koleksiyona yazar. Doc id: _Guid ile
  // biten ilk alan, yoksa otomatik. UI panelleri ham alanları gösterebilir.

  /** Data objesi içindeki ilk diziyi döndür (anahtar adı ne olursa olsun) */
  /** @deprecated mikroSatirlar kullan — o, dizi-sarmalı zarfı da açar.
   *  Burada yalnız geriye uyum için duruyor; çağıranlar mikroSatirlar'a geçti. */
  function firstArrayIn(d: Record<string, unknown>): Record<string, unknown>[] {
    for (const v of Object.values(d)) if (Array.isArray(v)) return v as Record<string, unknown>[];
    return [];
  }
  void firstArrayIn;
  /** POST /api/mikro/tamir/ham-satir-temizle — UI koleksiyonlarına yanlışlıkla
   *  dökülmüş HAM Mikro satırlarını siler.
   *
   *  2026-08-01: banka/kasa import'ları ham Mikro satırlarını doğrudan
   *  `bankAccounts` ve `kasalar`a yazıyordu. O satırlarda `balance`/`bakiye`
   *  yok; ekran `acc.balance.toLocaleString()` dediği için Muhasebe modülü
   *  komple çöküyordu. Import düzeltildi ama CANLIDA yazılmış satırlar duruyor.
   *
   *  Yalnız `source: 'mikro_sql'` damgalı (yani o hatalı import'un yazdığı)
   *  dokümanları siler — elle girilmiş veya düzeltilmiş kayıtlara (source:'mikro')
   *  DOKUNMAZ.
   */
  // Rol kapısı (2026-10-10): yalnız kimlik + MFA idi — dış rol (B2B / Bayi) ve rolsüz hesap dâhil oturum açmış herkese açıktı. Uç Cetpa'dan SİLER → `/api/db` silme kuralı (Yönetici + Müdür; kalıp: `siparis/sil`).
  app.post('/api/mikro/tamir/ham-satir-temizle', C.requireAuth, C.requireMfaVerified, C.requireCollectionAccess('bankAccounts', 'delete'), async (req: Request, res: Response) => {
    if (!C.getAdminDb()) return res.status(503).json({ success: false, error: 'Firebase Admin başlatılamadı.' });
    const hedefler = ['bankAccounts', 'kasalar', 'warehouses'];
    const sonuc: Record<string, number> = {};
    try {
      const cid = await C.reqCompanyId(req);
      for (const coll of hedefler) {
        const snap = await C.getAdminDb().collection(coll).get();
        let batch = C.getAdminDb().batch(); let ops = 0, silinen = 0;
        for (const d of snap.docs) {
          const x = d.data() as Record<string, unknown>;
          if (x.source !== 'mikro_sql') continue;              // yalnız hatalı import
          if (x.companyId && x.companyId !== cid) continue;    // başka kiracıya dokunma
          batch.delete(d.ref); silinen++;
          if (++ops >= 450) { await batch.commit(); batch = C.getAdminDb().batch(); ops = 0; }
        }
        if (ops > 0) await batch.commit();
        sonuc[coll] = silinen;
      }
      const ozet = Object.entries(sonuc).map(([k, v]) => `${k}: ${v}`).join(', ');
      await C.writeAuditLog(C.reqActor(req), 'Ham Satır Temizliği', ozet);
      res.json({ success: true, silinen: sonuc, not: `Silinen ham satırlar — ${ozet}. İlgili import'ları yeniden çalıştırın.` });
    } catch (err) {
      console.error('[tamir/ham-satir-temizle]', err);
      res.status(500).json({ success: false, error: 'Temizlik başarısız.' });
    }
  });
  /** POST /api/mikro/import/stok-miktar — stok miktarlarını Mikro'dan çek.
   *  StokListesiV2 miktar DÖNDÜRMEZ; tek kaynak GenelAmacliMaliyetListesiV2
   *  (SKU başına tek çağrı, EldekiMiktar + MaliyetBedeli döner).
   *  1700+ SKU = uzun iş → hemen { started: true, job: 'stokMiktarImport' } döner, ilerleme
   *  jobs/stokMiktarImport dokümanına canlı yazılır (panel onSnapshot ile izler).
   *  2026-09-24: arka plan deseni (kilit + IIFE + jobs + anında yanıt) buradan
   *  src/server/mikro/arkaPlanIsi.ts'e ÇIKARILDI — 15 import ucu aynı yardımcıyı kullanır;
   *  doküman id'si/alanları AYNEN (panel paritesi), +companyId/isAdi damgası.
   */
  /** V17 yoklaması: elle uç ve gece 03:20 bloğunun son adımı ORTAK (şartname «Mikro bağlantı A» A1.1, 2026-11-05). Gece
   *  işi eskiden `MIKRO_JUMP_SURUM < 17` bayrağıyla ilk satırda dönüyordu (canlıda 16: 17.10'dan beri hiç koşmadı); elle uç
   *  aynı durumda metodu canlı yokluyor ve geçiyordu. Artık ikisi de bu yoklamadan geçer (10 dk önbellek mikroClient'ta ortak).
   *  Yoklama kartı iş gövdesiyle AYNI kuraldan seçilir (`mikroStokKartiMi`, A2): kiracı süzgeci sorguda, kaynak süzgeci JS'te
   *  (docs shim'inde `in` doğrulanmadı; şartname ortak kural 12). Süzgeçten ÖNCE `limit` YOK (AH13): ilk kart elle açılmışsa
   *  `limit(1)` yoklamayı yanlışlıkla «geçmedi»ye düşürürdü. */
  function stokMiktarV17Var(companyId: string): Promise<boolean> {
    // Bayrak "hayır" derse metodu GERÇEKTEN yokla (önbellekli — bkz. mikroClient).
    return v17MetoduKullanilabilir('GenelAmacliMaliyetListesiV2', async () => {
      // Yoklama KENDİ kiracısının SKU'suyla yapılır (CLAUDE.md tenant deseni);
      // dönen SKU hata metnine girmez — kiracılar arası ad sızıntısı olmasın.
      const probeSnap = await C.getAdminDb().collection('inventory').where('companyId', '==', companyId).get();
      const probeSku = probeSnap.docs
        .map(d => d.data() as Record<string, unknown>)
        .filter(v => mikroStokKartiMi(v.source))
        .map(v => ((v.sku as string) || '').trim())
        .find(sku => sku !== '');
      if (!probeSku) return false;
      const { ok, data } = await genelAmacliMaliyetListesi({
        StokKod: probeSku, IlkTarih: '2000-01-01',
        SonTarih: new Date().toISOString().slice(0, 10), Depolar: '1',
      });
      const r0 = ((data as Record<string, unknown>)?.result as Record<string, unknown>[])?.[0];
      const d = (r0?.Data ?? {}) as Record<string, unknown>;
      return ok && !!r0 && !r0.IsError && d.EldekiMiktar != null;
    });
  }
  /** Stok miktarı / maliyet İŞ TANIMI: elle uç ve gece adımı ORTAK (şartname «Mikro bağlantı A» A1.2, 2026-11-05). `calistir`
   *  gövdesi TEK: iş adı `stokMiktarImport`, `senkronKaydi` `GenelAmacliMaliyetListesiV2` / `inventory`, `jobAlanlari` şekli
   *  panel paritesi. `secenek.denetimKiracisi` yalnız sistem aktörlü gece koşusunda verilir (arkaPlanIsi.ArkaPlanIsi). */
  function stokMiktarIsi(companyId: string, actor: Aktor, secenek: { denetimKiracisi?: string } = {}): ArkaPlanIsi {
    // 'stokMiktarImport' — panel paritesi, sözlük istisnası (src/lib/mikroIsAdi.ts).
    const isAdi = mikroIsAdi('/api/mikro/import/stok-miktar');
    return {
      isAdi, companyId, actor,
      senkronKaydi: { operation: 'GenelAmacliMaliyetListesiV2', entityType: 'inventory', denetimEtiketi: 'Mikro Stok Miktarları' },
      // lead yazıcısı: bakım scripti bunun bitmesini bekler (bakimKilidi.ts); kayıt İŞ ömrünce durur.
      yaziciAdi: arkaPlanYaziciAdi(isAdi, Date.now()),
      ...(secenek.denetimKiracisi ? { denetimKiracisi: secenek.denetimKiracisi } : {}),
      calistir: async (ilerle) => {
        const t0 = Date.now();
        let processed = 0, updated = 0, failed = 0;
        /** Cetpa'daki BİLİNEN stockLevel'ı Mikro'dan farklı olan kart sayısı (şartname «Mikro bağlantı A» AH2): Mikro değeri yine
         *  yazılır (ezme kararı kullanıcıda, soru 19); yalnız SAYI özetlenir, kart adı / SKU yazılmaz. */
        let cetpaFarkli = 0;
        /** Mikro yanıtında okunamayan alanların satır sayacı (miktar/maliyet). */
        const miktarSayac = sayacOlustur();
        // Per-depo dağılımı otoriter toplamla tutmayan SKU sayısı (bkz. mutabakat kontrolü).
        let depoUyusmazlik = 0;
        /** Dağılımı yazılan ürün sayısı — hareketi olmayan ürün hiç kontrol edilmez. */
        let depoDagilimliUrun = 0;
        /** Dağılımına `__devir` kovası eklenen ürün sayısı (açılış stoğu defterde yok). */
        let depoDevirli = 0;
        const uyusmazlikOrnek: { sku: string; toplam: number; beklenen: number }[] = [];
        // Kiracı süzgeci ŞART (inceleme bulgusu 2026-09-25): eskiden yalnız `source` ile
        // okunuyordu → iş, başka kiracının Mikro ürünlerine de bu kiracının Mikro'sundan
        // okunan miktarı yazardı. Yoklama (`stokMiktarV17Var`) ile AYNI koşul: kiracı sorguda, Mikro kaynağı
        // (`mikro_import` | `mikro_cron`, A2) JS'te tek yüklemle.
        const invSnap = await C.getAdminDb().collection('inventory').where('companyId', '==', companyId).get();
        const items = invSnap.docs
          .filter(d => mikroStokKartiMi(d.data().source))
          // `mevcut`: Cetpa'daki stockLevel (AH2 sayacı); bilinmiyorsa sayılmaz.
          // `ad`: stok kartının adı (`name`); depo satırına `productName` olarak yazılır (adsız satır Depo ekranını çökertmişti, 11.12.2026).
          .map(d => ({ ref: d.ref, sku: ((d.data().sku as string) || '').trim(), mevcut: d.data().stockLevel as unknown, ad: typeof d.data().name === 'string' ? (d.data().name as string).trim() : '' }))
          .filter(x => x.sku);
        const total = items.length;
        // Depo listesi bir kez (döngü içinde tekrar tekrar değil). Kiracı ÇAĞIRANDA çözüldü
        // (elle uç: reqCompanyId; gece: sqlSenkronHedefTenant); `calistir` gövdesi req/res bilmez.
        const wiId = await C.mikroIdCozucu('warehouseItems', companyId);
        // Depo numaraları warehouses'tan (mikro-depo-<n>). Kart sto_yer_kod GÜVENİLMEZ
        // (hepsi HAVALIMANI); gerçek stok yeri per-depo miktarla bulunur.
        const depoSnap = await C.getAdminDb()!.collection('warehouses').where('companyId', '==', companyId).get();
        const fetchedDepoNos = depoSnap.docs.map(d => d.id).filter(id => id.startsWith('mikro-depo-')).map(id => id.slice('mikro-depo-'.length)).filter(Boolean);
        // AGGREGATE (stockLevel) HİÇBİR ZAMAN eski '1,2,3,4,5' kapsamından dar
        // OLMAMALI — warehouses eksik doluysa toplam stok az sayılırdı (code-review
        // bulgusu). Union: bilinen 1-5 + warehouses'taki ek depolar. Olmayan depo
        // sorgusu 0 döner (zararsız).
        const depoNos = Array.from(new Set([...fetchedDepoNos, '1', '2', '3', '4', '5']));
        
        // code-review #7: per-depo stok miktarını tek bir SQL ile toptan çek (polling engelle)
        // Her SKU için ayrı ayrı GenelAmacliMaliyetListesiV2 çağırmak O(SKU * Depo) maliyetliydi.
        const sqlPerDepo = 'SELECT sth_stok_kod, depo, SUM(net) AS bakiye FROM (' +
             'SELECT sth_stok_kod, sth_giris_depo_no AS depo, sth_miktar AS net FROM STOK_HAREKETLERI WHERE sth_tip = 0 AND ISNULL(sth_iptal, 0) = 0 ' +
             'UNION ALL ' +
             'SELECT sth_stok_kod, sth_cikis_depo_no AS depo, -sth_miktar AS net FROM STOK_HAREKETLERI WHERE sth_tip = 1 AND ISNULL(sth_iptal, 0) = 0' +
             ') t GROUP BY sth_stok_kod, depo HAVING SUM(net) <> 0';
        const { rows: perDepoRows, hata: sqlHata } = await mikroSql(sqlPerDepo);
        // Dağılım BİLİNMİYOR: SQL hata verdiyse YA DA boş döndüyse. `mikroSql` veri dizisi taşımayan bir yanıtı da `rows: []`
        // döndürür («gerçekten sıfır» ile «okunamadı» ayırt edilemez; ters süpürgedeki `allRows.length === 0` notu); STOK_HAREKETLERI
        // fatura satırı taşıdığı için boş sonuç pratikte «okunamadı» demektir (inceleme MBS #0, 2026-11-05). Yalnız YAZMA koruması:
        // özet metni yalnız `sqlHata`yı söyler (AH2 parite testleri başarılı SQL'i boş satırla taklit ediyor).
        const depoBilinmiyor = !!sqlHata || perDepoRows.length === 0;
        const depoMap = new Map<string, Record<string, number>>();
        if (!sqlHata && perDepoRows) {
            // Gövde tek kaynakta (server/mikro/eslemeStok.ts → depoSatiriCoz): bakiye SAYI
            // DEĞİLSE satır atlanır ve sayılır — eski `Number(row.bakiye ?? 0)` metin/NaN
            // durumunda `NaN === 0` false olduğu için satırı ELEYEMİYOR ve depoBreakdown'a
            // NaN düşürüyordu. Bakiye gerçekten 0 ise atlanır ama bilinmeyen SAYILMAZ.
            const depoSayac = sayacOlustur();
            for (const row of perDepoRows) {
                const { satir, bilinmeyen } = depoSatiriCoz(row);
                sayacaEkle(depoSayac, bilinmeyen);
                if (!satir) continue;
                if (!depoMap.has(satir.sku)) depoMap.set(satir.sku, {});
                depoMap.get(satir.sku)![satir.depoNo] = satir.bakiye;
            }
            const depoArizasi = okumaArizasiNotu(okumaArizalari(depoSayac, DEPO_KRITIK));
            if (depoArizasi) console.warn('[import/stok-miktar] per-depo:', depoArizasi);
        } else if (sqlHata) console.warn('[import/stok-miktar] per-depo SQL:', sqlHata);
        
        // Helper başlangıç dokümanı (running/startedAt/finishedAt:null/error:null/companyId/isAdi) + bu
        // merge = eski 2671 alanları. GÖRÜNÜR fark: running:true birkaç sn ERKEN yazılır (envanter
        // snapshot + per-depo SQL öncesi); panel `total ?? '?'` bunu zaten karşılıyor.
        await ilerle({ processed: 0, updated: 0, failed: 0, total });

        const sonTarih = mikroBugun();
        const CONCURRENCY = 8;
        // DEVRE KESİCİ (inceleme MBS #2, 2026-11-05; GİB taramasıyla aynı anlam): art arda KESICI_TUR turda turun BÜTÜN çağrıları
        // FIRLATIRSA (zaman aşımı / bağlantı) iş durur. Yoksa asılı Mikro'da ~2.700 SKU / 8 ≈ 340 tur × 30 sn ≈ 2,8 saat sürer; bu
        // sürede arka plan işi kapısı saatlik kart senkronunu ve elle importları atlatır. `IsError` / `ok:false` yanıtı kesiciyi
        // TETİKLEMEZ: Mikro yanıt veriyor demektir. Kesilen koşu başarısızdır, özet kaç üründe durduğunu söyler.
        const KESICI_TUR = 3;
        let ardisikFirlatan = 0;
        let kesildi = false;
        let batch = C.getAdminDb()!.batch(); let ops = 0;
        const commitBatch = async () => { if (ops > 0) { await batch.commit(); batch = C.getAdminDb()!.batch(); ops = 0; } };

        for (let i = 0; i < items.length; i += CONCURRENCY) {
          const slice = items.slice(i, i + CONCURRENCY);
          const results = await Promise.all(slice.map(async (it) => {
            // `okunamadi`: Mikro yanıtı HİÇ okunamadı (ağ/IsError/istisna) — bu satır
            // "alan eksik" DEĞİL, "satır yok" demektir ve bilinmeyen-alan sayacına
            // GİRMEZ. Girerse payda şişer (`n === satır` bozulur) ve "hiçbir satırda
            // okunamadı" kapısı tek bir ağ hatasıyla susar: 2365 SKU'luk koşuda 1 SKU
            // düşerse maliyet arızası uyarısı hiç basılmazdı (hakem bulgusu 2026-09-19).
            // Satır yine `failed` sayılır (aşağıda `qty === null`), yani kaybolmaz.
            const bos = { it, qty: null as number | null, cost: null as number | null, depoQtys: null as Record<string, number> | null,
                          uyusmazlik: null as { sku: string; toplam: number; beklenen: number } | null,
                          devirli: false, bilinmeyen: [] as string[], okunamadi: true, firlatti: false };
            try {
              // 1) Toplam (tüm depolar) — stockLevel + maliyet. AUTHORITATIVE, değişmez.
              const { ok, data } = await genelAmacliMaliyetListesi({
                StokKod: it.sku, IlkTarih: '2000-01-01', SonTarih: sonTarih, Depolar: depoNos.join(','),
              });
              const r0 = ((data as Record<string, unknown>)?.result as Record<string, unknown>[])?.[0];
              if (!ok || !r0 || r0.IsError) return bos;
              const d = (r0.Data ?? {}) as Record<string, unknown>;
              // Gövde tek kaynakta (server/mikro/eslemeStok.ts → stokMiktarEsle): miktar alanı
              // hiç yoksa "0 stok" DEĞİL "yanıt okunamadı" demektir (0 yazıp başarılı saymak
              // gerçek stoğu siler); MaliyetBedeli yoksa costPrice YAZILMAZ — eski `?? 0`
              // ürünün gerçek maliyetini 0 TL yapıyordu (kâr/zarar ve teklif marjı bunu okur).
              // Birim maliyet = toplam/miktar ve 2 hane yuvarlama da o modülde.
              const { alanlar: miktarAlan, bilinmeyen } = stokMiktarEsle(d);
              const qty = miktarAlan.stockLevel;
              // Yanıt OKUNDU ama miktar alanı yok: bu satır sayaca GİRER (alan gerçekten
              // eksik), yalnız yazım yapılmaz ve `failed` sayılır.
              if (qty === undefined) return { ...bos, bilinmeyen, okunamadi: false };
              const cost = miktarAlan.costPrice ?? null;

              // 2) Per-depo: stok GERÇEKTE nerede? code-review #7 ile tek bir SQL'de
              // STOK_HAREKETLERI'nden toplu çekildi (ağır polling yerine O(1) maliyet).
              //
              // MUTABAKAT + DEVİR KOVASI (2026-08-11)
              //
              // Semantik canlı veriyle DOĞRULANDI: hareketi olan ürünlerde dağılımın
              // toplamı otoriter toplama oturuyor. Ama kaynak EKSİK: STOK_HAREKETLERI
              // yalnız FATURA satırlarını taşıyor (1090 satır = 602 satış + 486 alış + 2),
              // açılış/devir stoğu bu tabloda YOK. Devri olan üründe hareket defterinden
              // türetilen dağılım sistematik olarak eksik kalıyor
              // (YPR-4160: 551-224=327 ama Mikro 527 → 200 devir).
              //
              // Ürünü tamamen gizlemek yerine farkı DÜRÜSTÇE ayrı kovada gösteriyoruz:
              // `__devir` = otoriter toplam - hareket defteri toplamı. Böylece dağılım
              // toplamı her zaman gerçek stoğa eşit olur ve kullanıcı stoğun nerede
              // OLMADIĞINI değil, neresinin BİLİNMEDİĞİNİ görür.
              //
              // Ters yön (defter gerçek stoktan FAZLA diyorsa) devirle açıklanamaz —
              // orada hâlâ hiç dağılım yazılmaz ve uyuşmazlık olarak raporlanır.
              let depoQtys: Record<string, number> | null = null;
              let uyusmazlik: { sku: string; toplam: number; beklenen: number } | null = null;
              let devirli = false;
              if (qty > 0) {
                const fromMap = depoMap.get(it.sku);
                if (fromMap && Object.keys(fromMap).length > 0) {
                  const toplam = Object.values(fromMap).reduce((a, b) => a + b, 0);
                  // Tolerans: kesirli miktarlarda kayan nokta + Mikro yuvarlaması.
                  const tolerans = Math.max(0.01, Math.abs(qty) * 0.001);
                  const fark = qty - toplam;
                  if (Math.abs(fark) <= tolerans) {
                    depoQtys = fromMap;                       // birebir tutuyor
                  } else if (fark > 0) {
                    depoQtys = { ...fromMap, __devir: fark }; // eksik kısım = devir
                    devirli = true;
                  } else {
                    uyusmazlik = { sku: it.sku, toplam, beklenen: qty };
                  }
                }
              }

              return { it, qty, cost, depoQtys, uyusmazlik, devirli, bilinmeyen, okunamadi: false, firlatti: false };
            } catch { return { ...bos, firlatti: true }; }
          }));

          for (const r of results) {
            processed++;
            // Yanıtı okunabilen satırlar sayaca girer (bkz. `okunamadi` gerekçesi).
            if (!r.okunamadi) sayacaEkle(miktarSayac, r.bilinmeyen);
            if (r.uyusmazlik) {
              depoUyusmazlik++;
              // İlk birkaç örneği sakla — teşhis için (hepsini tutmak gereksiz).
              if (uyusmazlikOrnek.length < 5) uyusmazlikOrnek.push(r.uyusmazlik);
            }
            if (r.devirli) depoDevirli++;
            // Dağılımı OLAN ürün sayısı: "2365 doğrulandı" yanılgısını önler —
            // hareket kaydı olmayan ürün kontrol EDİLMEZ, atlanır (1090 hareket
            // satırı 2367 ürüne yayılıyor, çoğunun hiç hareketi yok).
            if (r.depoQtys) depoDagilimliUrun++;
            if (r.qty === null) { failed++; continue; }
            if (bilinenSayi(r.it.mevcut) && Number(r.it.mevcut) !== r.qty) cetpaFarkli++;
            batch.update(r.it.ref, {
              stockLevel: r.qty,
              // Yuvarlama (2 hane) stokMiktarEsle'de yapılıyor — burada tekrar yuvarlanmaz.
              // `mikroMaliyet` DAMGASI (SK6, 08.12.2026): maliyeti yazdığımız gece AYNI değer damgaya da yazılır, yazmadığımız gece damga
              // boşaltılır. Stok maliyet dökümü (server/rapor/stokMaliyetDokumu) «Mikro maliyet listesi» etiketini yalnız
              // `mikroMaliyet === costPrice` iken verir: elle girilen, Mikro dışı ya da bu gece Mikro'nun vermediği (bayat) maliyet ayrışır.
              ...(r.cost !== null ? { costPrice: r.cost, mikroMaliyet: r.cost } : { mikroMaliyet: null }),
              mikroSyncedAt: pgServerTimestamp(),
            });
            ops++;
            // Depo sekmesindeki kayıt: TEK birincil depo YOK — stoğu olan HER depo
            // depoBreakdown'da (ekran her depoyu ayrı gösterir). Eski tek-depo atamasını
            // temizle (warehouseId:null) ki bayat HAVALIMANI kaydı kalmasın; depoBreakdown
            // güvenilirse onu yaz, değilse (guard) yalnız temizle. Depo SQL'i HATA verdiyse YA DA boş döndüyse (`depoBilinmiyor`)
            // ve stok > 0 ise dağılım BİLİNMİYOR: alan hiç yazılmaz (merge dokunmaz, son bilinen dağılım kalır); null'a ezmek «hiçbir
            // depoda stok yok» demek olurdu (inceleme MBA1 #1 + MBS #0, 2026-11-05). Stok ≤ 0 ise dağılım SQL'siz de bilinir (hiçbir depoda
            // yok; yukarıda `qty > 0` dışında `depoQtys` hep null): null yazılır, bayat dağılım kalmaz (inceleme MBA2 #2).
            batch.set(C.getAdminDb()!.collection('warehouseItems').doc(wiId(r.it.sku.replace(/[/\\]/g, '_'))), {
              companyId,
              // Kimlik: SKU her zaman, ad yalnız bilinen ve doluysa (merge mevcut adı ezmez, boş metin yazılmaz).
              sku: r.it.sku,
              ...(r.it.ad ? { productName: r.it.ad } : {}),
              quantity: r.qty,
              warehouseId: null,
              ...(depoBilinmiyor && r.qty > 0 ? {} : { depoBreakdown: r.depoQtys ?? null }),
              updatedAt: pgServerTimestamp(),
            }, { merge: true });
            ops++;
            updated++;
            if (ops >= 400) await commitBatch();
          }
          if (processed % 48 === 0 || processed === total) {
            await commitBatch();
            await ilerle({ processed, updated, failed, total });
          }
          if (results.every(r => r.firlatti)) {
            if (++ardisikFirlatan >= KESICI_TUR) {
              kesildi = true;
              await commitBatch();
              await ilerle({ processed, updated, failed, total });
              break;
            }
          } else ardisikFirlatan = 0;
        }
        await commitBatch();
        const duration = Date.now() - t0;
        const depoNot =
          `, ${depoDagilimliUrun} üründe depo dağılımı yazıldı` +
          (depoDevirli > 0 ? ` (${depoDevirli}'inde devir kovası)` : '') +
          (depoUyusmazlik > 0 ? `, ${depoUyusmazlik} üründe toplam tutmadı (dağılım yazılmadı)` : '') +
          // SQL başarılıyken metin bayt bayt aynı (AH2 parite testleri).
          (sqlHata ? ', depo dağılımı okunamadı (stoğu olan üründe değiştirilmedi)' : '');
        // Burada miktar KRİTİKTİR: rotanın tek işi odur (stok kartı import'unun aksine).
        const miktarArizaAlanlari = okumaArizalari(miktarSayac, STOK_MIKTAR_KRITIK);
        const miktarArizasi = okumaArizasiNotu(miktarArizaAlanlari);
        if (miktarArizasi) console.warn('[import/stok-miktar]', miktarArizasi);
        const miktarSayacMetni = sayacNotu(miktarSayac, miktarArizaAlanlari);
        // Sayaç 0 iken metin bugünküyle BAYT BAYT aynı (AH2).
        const farkNotu = cetpaFarkli > 0 ? `${cetpaFarkli} kartta Cetpa miktarı Mikro'dan farklıydı; Mikro değeri yazıldı` : null;
        // Kesici açılmazsa metin bayt bayt aynı (AH2).
        const kesiciNotu = kesildi
          ? `Mikro yanıt vermedi, ${processed} üründe durdu (art arda ${KESICI_TUR} turda bütün çağrılar zaman aşımı / bağlantı hatası verdi; ${total} üründen ${total - processed} ürün sorulmadı). `
          : '';
        const miktarOzet = kesiciNotu + (miktarArizasi ? `${miktarArizasi} ` : '') +
          `${updated} ürünün miktarı güncellendi, ${failed} hata${depoNot}` +
          (miktarSayacMetni ? `, ${miktarSayacMetni}` : '') +
          ` (${Math.round(duration / 1000)}sn)` +
          (farkNotu ? ` · ${farkNotu}` : '');
        console.log(`Stok miktar import bitti: ${updated} güncellendi, ${failed} hata, depo uyuşmazlık ${depoUyusmazlik}, ${duration}ms`);
        if (kesildi) console.warn(`[import/stok-miktar] devre kesici: Mikro yanıt vermedi, ${processed}/${total} üründe durdu`);
        if (uyusmazlikOrnek.length) console.warn('Depo dağılımı uyuşmazlık örnekleri:', uyusmazlikOrnek);
        // Bitiş dokümanı `jobs/stokMiktarImport` (helper merge'ler; şekil 2798-2803 ile BİREBİR — panel okur).
        // syncLog (2819) + audit 'Mikro Stok Miktarları' (2820) helper'da aynı argümanlarla.
        return {
          jobAlanlari: {
            processed, updated, failed,
            // Panel bunu gösterir. depoDagilimliUrun ŞART: hareketi olmayan ürün hiç
            // kontrol edilmediği için "uyuşmazlık 0" tek başına "hepsi doğrulandı"
            // ANLAMINA GELMEZ — kapsamı da göstermeliyiz.
            depoUyusmazlik, depoDagilimliUrun, depoDevirli, uyusmazlikOrnek,
            // Kart `note`u basar (useArkaPlanIsi); sayaç 0 iken alan YAZILMAZ (bitiş dokümanı şekli değişmez).
            ...(farkNotu ? { cetpaFarkli, note: farkNotu } : {}),
          },
          // Kesilen koşu zaten başarısız: kesici ancak art arda KESICI_TUR tamamen fırlatan turla açılır (`failed` ≥ KESICI_TUR).
          ozet: miktarOzet, basarili: failed === 0,
          hata: kesildi ? `Mikro yanıt vermedi (${processed}/${total} SKU soruldu)` : failed ? `${failed} SKU okunamadı` : null,
          // Okunamayan SKU İŞ HATASI DEĞİL (hakem 2026-09-25, parite): sayısı `failed`da, syncLog yukarıdaki
          // gibi success:false + 'N SKU okunamadı' (2819 AYNEN); jobs `error` null kalır — HEAD bitiş merge'i
          // (2798-2803) error'a dokunmuyordu. Dolu olsa kart '⚠ N hata · tamamlandı' yerine 'Son koşu hatası'
          // basar, Tümünü Çek adımı HATA sayılırdı. (Kısmi SKU arızası iş hatası mı: kullanıcı kararı, açık soru.)
          isHatasi: null,
        };
      },
    };
  }
  // Rol kapısı (2026-10-10): yalnız kimlik + MFA idi — dış rol (B2B / Bayi) ve rolsüz hesap dâhil oturum açmış herkese açıktı. Kapı = hedef koleksiyon (`inventory` yazma).
  app.post('/api/mikro/import/stok-miktar', C.requireAuth, C.requireMfaVerified, C.requireCollectionAccess('inventory', 'write'), async (req: Request, res: Response) => {
    if (!(await getMikroCreds())) return res.status(503).json({ success: false, notConfigured: true });
    if (!C.getAdminDb()) return res.status(503).json({ success: false, error: 'Firebase Admin başlatılamadı.' });
    // Kısa devre ÖNCE (HEAD 2582 kuralı): iş zaten koşuyorsa ya da bakım kilidi varsa hiçbir yoklama/sorgu
    // maliyeti ödeme. Delta hakem 2026-09-25 (bulgu 3/8): kısa devre helper'a taşınınca V17 yoklamasının
    // ARKASINA kaymıştı — kilit doluyken yoklama koşan işe paralel Mikro'ya gidiyor, yük altında düşerse
    // `false` 10 dk önbelleğe giriyor ve kullanıcı "Başka bir iş çalışıyor" yerine yanıltıcı 501 görüyordu.
    // Otorite yine arkaPlanIsiBaslat (yoklama sürerken durum değişebilir); bu yalnız maliyet kısa devresi.
    const onKontrol = await arkaPlanOnKontrol(arkaPlanDep(), { bakimKilidi: true });
    if (onKontrol) return arkaPlanYaniti(res, onKontrol);
    const cidStok = await C.reqCompanyId(req);
    if (!(await stokMiktarV17Var(cidStok))) {
      return res.status(501).json({
        success: false,
        error: 'Stok miktarı/maliyet çekimi GenelAmacliMaliyetListesiV2 gerektirir — bu method yalnız Mikro Jump V17+ kurulumlarında var. ' +
               'Mikro Jump V17 güncellemesi sonrası .env\'e MIKRO_JUMP_SURUM=17 ekleyin. (Canlı yoklama da doğrulayamadı.)',
        requiresVersion: 17, currentVersion: MIKRO_JUMP_SURUM,
      });
    }
    // Kısa devre (alreadyRunning) + bakım kilidi (423) yoklamadan ÖNCE `arkaPlanOnKontrol` ile soruldu; helper aynı
    // kararı yetkili olarak yeniden verir (yazıcı kaydıyla birlikte). İş tanımı gece adımıyla ORTAK (`stokMiktarIsi`).
    const sonuc = await arkaPlanIsiBaslat(arkaPlanDep(), stokMiktarIsi(cidStok, C.reqActor(req)));
    return arkaPlanYaniti(res, sonuc);
  });
  /** POST /api/mikro/import/faturalar — kesilen + gelen faturaları SqlVeriOkuV2 ile çek.
   *  Mikro şeması: CARI_HESAP_HAREKETLERI, cha_evrak_tip=63 (fatura).
   *  cha_tip: 0 = borç (satış/kestiğimiz), 1 = alacak (alış/gelen).
   *  NOT: Mikro test ortamında 'MikroApiLoginForSelect' SQL kullanıcısı eksikse
   *  401 döner — Mikro destek tenant DB'de tanımlayınca çalışır.
   */
  // Rol kapısı (2026-10-10): yalnız kimlik + MFA idi — dış rol (B2B / Bayi) ve rolsüz hesap dâhil oturum açmış herkese açıktı. Kapı = hedef koleksiyon (`mikroFaturalar` yazma).
  app.post('/api/mikro/import/faturalar', C.requireAuth, C.requireMfaVerified, C.requireCollectionAccess('mikroFaturalar', 'write'), async (req: Request, res: Response) => {
    { const kilit = await yaziciyiIstegeBagla(C.getPgPool?.(), `mikro-import:${Date.now().toString(36)}`, res); if (kilit) return res.status(423).json({ success: false, error: `Bakım kilidi: ${kilit.aciklama} (${kilit.baslangic}) — veri bakımı bitince tekrar deneyin.` }); }   // lead yazıcısı: bakım scripti bunun bitmesini bekler (bakimKilidi.ts)
    if (!(await getMikroCreds())) return res.status(503).json({ success: false, notConfigured: true });
    if (!C.getAdminDb()) return res.status(503).json({ success: false, error: 'Firebase Admin başlatılamadı.' });
    // Kiracı = reqCompanyId, ham uid DEĞİL (gerekçe: reqCompanyId tanımı).
    const companyId = await C.reqCompanyId(req);
    // Bayrak düşmüş olabilir (2026-09-03) — SqlVeriOkuV2'yi de gerçekten yokla.
    const sqlV17Var = await v17MetoduKullanilabilir('SqlVeriOkuV2', async () => {
      const { rows, hata } = await mikroSql('SELECT TOP 1 1 AS deneme');
      return !hata && Array.isArray(rows);
    });
    if (!sqlV17Var) {
      return res.status(501).json({
        success: false,
        error: 'SqlVeriOkuV2 yalnız Mikro Jump V17+ kurulumlarında mevcut (V16 koleksiyonunda yok). ' +
               'Fatura çekimi için Mikro Jump V17 güncellemesi gerekir; sonrasında .env\'e MIKRO_JUMP_SURUM=17 ekleyin.',
        requiresVersion: 17, currentVersion: MIKRO_JUMP_SURUM,
      });
    }
    const t0 = Date.now();
    try {
      const sql =
        "SELECT TOP 2000 cha_Guid, cha_evrakno_seri, cha_evrakno_sira, cha_tarihi, cha_tip, cha_cinsi, " +
        "cha_kod, cha_aciklama, cha_meblag, cha_aratoplam, cha_ebelge_turu, cha_belge_no, cha_kasa_hizkod, cha_kasa_hizmet " +
        "FROM CARI_HESAP_HAREKETLERI WHERE cha_evrak_tip = 63 AND ISNULL(cha_iptal, 0) = 0 ORDER BY cha_tarihi DESC";
      const { ok, data, status } = await sqlVeriOku({ SQLSorgu: sql });
      const r0 = ((data as Record<string, unknown>)?.result as Record<string, unknown>[])?.[0];
      if (!ok || !r0 || r0.IsError) {
        return res.status(502).json({ success: false, error: (r0?.ErrorMessage as string) || `HTTP ${status}` });
      }
      const rows = mikroSatirlar(data);
      void mirrorMikroInsert('mikro_cari_hesap_hareketleri',
        rows.map(r => ({ ...r, __kaynak: 'sql_import' })), CHA_COLS);
      // Gövde tek kaynakta (server/mikro/eslemeFatura.faturalariEsle): yönü okunamayan
      // fatura SATIŞ SAYILMAZ ve null kolonlar merge:true ile mevcut değerleri EZMEZ.
      const ozet = faturalariEsle(rows);
      const { satis, alis } = ozet;
      let batch = C.getAdminDb().batch(); let ops = 0;
      for (const k of ozet.kayitlar) {
        const guid = k.guid || C.getAdminDb().collection('mikroFaturalar').doc().id;
        batch.set(C.getAdminDb().collection('mikroFaturalar').doc(guid), {
          ...k.doc, companyId,
          source: 'mikro_import',
          syncedAt: pgServerTimestamp(),
        }, { merge: true });
        if (++ops >= 450) { await batch.commit(); batch = C.getAdminDb().batch(); ops = 0; }
      }
      if (ops > 0) await batch.commit();
      if (ozet.okumaArizasi.length) console.warn('[import/faturalar]', okumaArizasiUyarisi(ozet.okumaArizasi));
      await C.writeAuditLog(C.reqActor(req), 'Mikro Fatura Çekme',
        `${satis} satış + ${alis} alış faturası çekildi${ozet.not ? ` — ${ozet.not}` : ''}`);
      res.json({ success: true, total: rows.length, satis, alis, note: ozet.not, duration: Date.now() - t0 });
    } catch (err) {
      res.status(500).json({ success: false, error: err instanceof Error ? err.message : String(err) });
    }
  });
  return { stokMiktarV17Var, stokMiktarIsi };
}
