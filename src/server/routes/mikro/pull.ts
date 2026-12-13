import type { Express, Request, Response } from 'express';
import { kolonSec } from '../../../lib/mikroKolon.js';
import { getMikroCreds, mikroKolonlar, mikroSatirlar, mikroSql, mikroVergiOranlari, kolonBul, sqlTanimlayici } from '../../mikroClient.js';
import { sqlVeriOku } from '../../mikro/okuyanIstemci.js';
import { pgServerTimestamp } from '../../pgShim.js';
import { yaziciyiIstegeBagla } from '../../bakimKilidi.js';
import { type Aktor } from '../../mikro/arkaPlanIsi.js';
import { kdvOzetSorgusu } from '../../mikro/kdvOzetSorgusu.js';
import {
  personelEsle,
  receteKalemiEsle,
  receteBilesen,
  mikroKod,
  ozetBaslat,
  ozetEkle,
  bilinmeyenNotu,
  okumaArizasi as varlikArizalari,
  okumaArizasiUyarisi as varlikArizaUyarisi,
  PERSONEL_KRITIK,
  RECETE_KRITIK,
  type ReceteKalemi,
} from '../../mikro/eslemeVarlik.js';
import { bakiyeHaritasi, cariBakiyesi, adresSec, adresGuncellemesi, adresOzeti } from '../../mikro/eslemeCari.js';
import { kdvKirilimi, mizanSatirlari, mizanToplami } from '../../mikro/raporKdvMizan.js';
import type { MikroRouteCtx } from '../mikroRoutes.js';
import type { ortakKur } from './ortak.js';

export function pullRoutes(app: Express, C: MikroRouteCtx, ortak: ReturnType<typeof ortakKur>) {
  const { FATURA_EVRAK_KOSULU } = ortak;
  // ── IKINCI GRUP (2026-08-24, D4 adim 7) ────────────────────────────────
  // server.ts'te ayri bir kumede duran 13 Mikro ucu (KDV ozeti, Ba-Bs,
  // e-belge, gelen fatura...). Ayri dosya ACILMADI: tum Mikro rotalari tek
  // yerde dursun, "bu uc nerede" sorusunun tek cevabi olsun.
  // ── KDV Özet Pull ─────────────────────────────────────────────────────────────
  // POST /api/mikro/pull/kdv  — aylık KDV özeti → taxSummary
  //
  // 2026-07-31'de İKİNCİ KEZ yeniden yazıldı. Önce KdvOzetV2 çağırıyordu (V17'de
  // yok, sıfır yazıyordu), sonra muhasebe hesaplarından (191/391) türetiyordu —
  // ama bu kurulumda MUHASEBE_FISLERI BOŞ (muhasebe Mikro'da tutulmuyor).
  //
  // Doğru kaynak: STOK_HAREKETLERI. Fatura satırları orada ve `sth_vergi` her
  // satırın GERÇEK KDV tutarını taşıyor. Ürün kartındaki orandan hesaplamak
  // YANLIŞ olurdu: gelen faturalarda satır satır farklı oran olabilir
  // (kullanıcı 2026-07-31'de bunu özellikle belirtti).
  //
  // sth_tip: 0 = giriş (alış → indirilecek KDV), 1 = çıkış (satış → hesaplanan).
  // Sorgu tek üreticide (src/server/mikro/kdvOzetSorgusu.ts, 2026-09-29): MATRAH iskonto düşülerek (tek kaynak satır neti —
  // eskiden SUM(sth_tutar) BRÜT idi), YALNIZ fatura satırları + faturaya bağlı irsaliye satırları (depo transferi satırları
  // alış matrahına giriyordu — canlı ölçüm). `sth_vergisiz_fl` SÜZÜLMÜYOR (eski yorum "dışarıda bırakılır" diyordu; ölçülmedi).
  //
  // ⚠️ Bu bir TÜRETME'dir. Tevkifat, iade, devreden KDV ve ÖTV/OİV beyannamede
  // ayrıca işlenir — bu özet onları KAPSAMAZ. Beyan öncesi Mikro'nun kendi KDV
  // raporuyla karşılaştırılmalıdır; yanıt ve kayıt bunu açıkça söyler.
  // Rol kapısı (2026-10-10): yalnız kimlik + MFA idi — dış rol (B2B / Bayi) ve rolsüz hesap dâhil oturum açmış herkese açıktı. Kapı = hedef koleksiyon (`taxSummary` yazma).
  app.post('/api/mikro/pull/kdv', C.requireAuth, C.requireMfaVerified, C.requireCollectionAccess('taxSummary', 'write'), async (req: Request, res: Response) => {
    if (!(await getMikroCreds())) return res.status(503).json({ success: false, notConfigured: true });
    if (!C.getAdminDb()) return res.status(503).json({ success: false, error: 'Firebase Admin başlatılamadı.' });
    const t0 = Date.now();
    try {
      const now    = new Date();
      const period = (req.body?.period as string) || `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}`;
      if (!/^\d{4}-\d{2}$/.test(period)) return res.status(400).json({ success: false, error: 'period YYYY-MM olmalı.' });
      const [yil, ay] = period.split('-').map(Number);
      const ilkTarih  = `${yil}-${String(ay).padStart(2,'0')}-01`;
      const lastDay   = new Date(yil, ay, 0).getDate();
      const sonTarih  = `${yil}-${String(ay).padStart(2,'0')}-${lastDay}`;

      const cols = await mikroKolonlar('STOK_HAREKETLERI');
      if (!cols.length) return res.status(502).json({ success: false, error: 'STOK_HAREKETLERI okunamadı (SqlVeriOkuV2 izni?).' });
      const sorgu = kdvOzetSorgusu(cols, ilkTarih, sonTarih, FATURA_EVRAK_KOSULU);
      if (!sorgu.ok) return res.status(sorgu.hata === 'Geçersiz kolon adı.' ? 500 : 502).json({ success: false, error: sorgu.hata });
      const { rows, hata } = await mikroSql(sorgu.sql);
      if (hata) return res.status(502).json({ success: false, error: `KDV sorgusu başarısız: ${hata}. taxSummary'ye dokunulmadı.` });

      if (!rows.length) {
        return res.status(502).json({ success: false,
          error: `${period} döneminde STOK_HAREKETLERI'nde kayıt yok — taxSummary DEĞİŞTİRİLMEDİ.` });
      }

      // Gövde/eşleme TEK KAYNAKTA: src/server/mikro/raporKdvMizan.ts (kdvKirilimi).
      // Satır oranını gerçek yüzdeye çevir (pntr indekstir, yüzde değil).
      // Bilinmeyen KDV/yön ₺0 sayılmaz: satır kırılıma girmez, `note` sayacına düşer.
      const vergiTablosu = await mikroVergiOranlari();
      const kdvSonuc = kdvKirilimi(rows, { vergiTablosu, oranKolonuVar: sorgu.oranKolonuVar });
      const { kirilim, kdvHesaplanan, kdvIndirilecek } = kdvSonuc;
      const kdvNot = [kdvSonuc.ozet.not, ...sorgu.notlar].filter(Boolean).join(' · ') || null;
      if (kdvSonuc.ozet.okumaArizasi.length) {
        console.warn('[pull/kdv] okuma arızası:', kdvSonuc.ozet.okumaArizasi.join(', '), '— kolon adı/şema kontrol edin');
      }

      // Satır VAR ama hiçbirinin KDV'si/yönü okunamadıysa bu "₺0 KDV'li dönem" DEĞİL,
      // okuma arızasıdır — taxSummary'yi sıfırlarla ezme (rotanın mevcut iki 'dur'
      // kapısıyla aynı çizgide üçüncü kapı).
      if (!kirilim.length) {
        return res.status(502).json({ success: false,
          error: `${period} döneminde okunabilen KDV satırı yok (${kdvSonuc.atlananSatir} satırın KDV'si/yönü alınamadı) — taxSummary DEĞİŞTİRİLMEDİ.`,
          note: kdvNot || null });
      }

      await C.getAdminDb().collection('taxSummary').doc(period).set({
        companyId: await C.reqCompanyId(req),
        period, yil, ay,
        kdvHesaplanan, kdvIndirilecek,
        kdvOdenmesi: kdvSonuc.kdvOdenmesi,
        devredenKdv: kdvSonuc.devredenKdv,
        oranKirilimi: kirilim,
        kaynak: `SQL:STOK_HAREKETLERI (sth_vergi${sorgu.oranKolonuVar ? '/sth_vergi_pntr' : ''}; matrah iskonto düşülmüş; fatura + faturaya bağlı irsaliye satırları) — TÜRETİLMİŞTİR; tevkifat/iade/devreden KAPSAM DIŞI, beyan öncesi Mikro KDV raporuyla karşılaştırın`,
        syncedAt: pgServerTimestamp(),
      }, { merge: true });

      const kdvOzet = `${period} — hesaplanan ${kdvHesaplanan.toFixed(2)}, indirilecek ${kdvIndirilecek.toFixed(2)} (${kirilim.length} oran kırılımı)` +
                      (kdvNot ? ` · ${kdvNot}` : '');
      await C.writeSyncLog('SQL:STOK_HAREKETLERI(KDV)', 'taxSummary', kdvOzet, true, null, null, Date.now() - t0, C.reqActor(req));
      await C.writeAuditLog(C.reqActor(req), 'Mikro KDV Özeti Çekme', kdvOzet);
      // `|| 0` KALDIRILDI: matrahı okunamayan oran kovası ₺0 sayılıp satış matrahını
      // OLDUĞUNDAN AZ gösteriyordu. Hiç bilinen yoksa NaN → yanıtta null → istemci '—'.
      // Matrah TANIMI 2026-09-29'da düzeldi: iskonto düşülmüş satır neti (kdvOzetSorgusu — ölçüm faz3-2n-specs/matrah-2026-09-28).
      const kdvMatrahiSatis = kdvSonuc.matrahSatis;
      res.json({ success: true, period, kdvHesaplanan, kdvIndirilecek,
                 kdvOdenmesi: kdvSonuc.kdvOdenmesi,
                 oranKirilimi: kirilim,
                 kdvMatrahi: Number.isFinite(kdvMatrahiSatis) ? kdvMatrahiSatis : null,
                 note: kdvNot || null,
                 hesaplananKdv: kdvHesaplanan,
                 uyari: 'Türetilmiş özet — tevkifat/iade/devreden kapsam dışı. Beyan öncesi Mikro KDV raporuyla karşılaştırın.',
                 duration: Date.now() - t0 });
    } catch (err) {
      console.error('[pull/kdv]', err);
      res.status(500).json({ success: false, error: 'KDV özeti çekimi başarısız. taxSummary değişmedi.' });
    }
  });
  // ── Personel ───────────────────────────────────────────────────────────
  // Rol kapısı (2026-10-10): yalnız kimlik + MFA idi — dış rol (B2B / Bayi) ve rolsüz hesap dâhil oturum açmış herkese açıktı.
  // Karar turu (2026-10-11, K4): İ1 — uç `employees`'e yazar → yazma kapısı; kilitlenen: Müdür, Muhasebe (bilerek). Zamanlanmış işi yok: personel yalnız Yönetici / İK oturumundan tazelenir.
  app.post('/api/mikro/pull/personel', C.requireAuth, C.requireMfaVerified, C.requireCollectionAccess('employees', 'write'), async (req: Request, res: Response) => {
    if (!(await getMikroCreds())) return res.status(503).json({ success: false, notConfigured: true });

    try {
      // Kolon adları TAHMİN EDİLMEZ — şemadan çözülür. Bu SELECT eskiden
      // per_kodu/per_adi/... adlarını sabit yazıyordu; Mikro'da bunlardan biri
      // farklıysa "Invalid column name" ile TÜM sorgu ölürdü (cha_vergi ve
      // cha_ettn ile iki kez yaşanan arıza sınıfı). Bulunamayan alan sessizce
      // atlanır, hangileri çözüldüğü yanıtta bildirilir.
      const perCols = await mikroKolonlar('PERSONEL_TANIMLARI');
      if (!perCols.length) {
        return res.status(502).json({ success: false, error: 'PERSONEL_TANIMLARI okunamadı veya SqlVeriOkuV2 izni yok.' });
      }
      const perAlan: Array<[string, RegExp]> = [
        ['mikroPersKod', /^per_(kodu|kod)$/i],
        ['name',         /^per_(adi|ad)$/i],
        ['surname',      /^per_soyadi$/i],
        ['email',        /^per_(eposta|email|mail)$/i],
        ['phone',        /^per_(ceptel|tel|telefon)$/i],
        ['department',   /^per_departman/i],
        ['position',     /^per_(gorevi|gorev|unvan)$/i],
        ['salary',       /^per_(maas|ucret)$/i],
        ['startDate',    /^per_isegiris/i],
        ['status',       /^per_(durumu|durum|aktif)$/i],
        ['tcId',         /^per_tc/i],
      ];
      const perSecim: string[] = [];
      const cozulen: string[] = [];
      const eksik: string[] = [];
      for (const [alias, re] of perAlan) {
        const k = kolonBul(perCols, re);
        if (k) { perSecim.push(`${k} AS ${alias}`); cozulen.push(alias); }
        else eksik.push(alias);
      }
      if (!cozulen.includes('mikroPersKod')) {
        return res.status(502).json({
          success: false,
          error: `PERSONEL_TANIMLARI'nda personel kodu kolonu bulunamadi. Mevcut kolonlar: ${perCols.slice(0, 25).join(', ')}`,
        });
      }
      const perSql = `SELECT ${perSecim.join(', ')} FROM PERSONEL_TANIMLARI`;
      // mikroSql `{ rows, hata }` döner — DİZİ DEĞİL. Eskiden dönen nesne olduğu
      // gibi `data`ya konuyordu (istemci dizi bekler) ve `hata` HİÇ kontrol
      // edilmiyordu: SQL patlasa bile `success: true` dönüyordu. Bugün kapatılan
      // sessiz-sıfır arıza sınıfının aynısı (kardeş uç pull/uretim-receteleri
      // bunu doğru yapıyordu — iki uç ayrışmıştı).
      const { rows, hata } = await mikroSql(perSql);
      if (hata) return res.status(502).json({ success: false, error: hata });

      // Veriyi KOLEKSİYONA YAZ. Eskiden yalnız istemciye döndürülüyordu ve hiçbir
      // istemci bu ucu çağırmıyordu — yani uç ölü koddu, İK ekranı (`employees`)
      // hep boş kalıyordu. doc id `mikro-<per_kodu>`: tekrar çekimde çoğaltmaz.
      if (!C.getAdminDb()) return res.status(503).json({ success: false, error: 'Firebase Admin başlatılamadı.' });
      const companyId = await C.reqCompanyId(req);
      // NEDEN mevcut id'ler okunuyor: HRModule.tsx arama filtresi
      // `e.position.toLowerCase()` / `e.department.toLowerCase()` çağırıyor (fallback
      // yok) — YENİ bir personel Mikro'da bu alanları boş bırakmışsa alan hiç
      // yazılmasaydı doküman `undefined` ile oluşur ve arama kutusuna yazılınca
      // TypeError ile çökerdi (BOM'daki `components` çökmesiyle aynı sınıf). Yalnız
      // YENİ kayıtta '' varsayılanı yazılır; var olan kayda dokunulmaz (mevcut değer
      // ezilmesin). Kararı `yeniKayit` bayrağıyla `personelEsle` veriyor — bu snapshot
      // o bayrağın tek girdisi.
      const mevcutEmpSnap = await C.tenantSnap('employees', companyId);
      // Aynı koleksiyonu ikinci kez ÇEKME — yukarıdaki snapshot'ın id'leri yeter.
      const empId = C.mikroIdCozucuIds(mevcutEmpSnap.docs.map(d => d.id), companyId);
      const mevcutEmpIds = new Set(mevcutEmpSnap.docs.map(d => d.id));
      let batch = C.getAdminDb().batch(); let ops = 0; let yazilan = 0;
      // Gövde TEK KAYNAKTA: src/server/mikro/eslemeVarlik.ts (personelEsle) — maaş/TC/durum
      // bilinmiyorsa alan YAZILMAZ (0 ve null yok), satır bazlı boşaltma guard'ı orada.
      // AD ÇAKIŞMASI: bu kapsamda `ozet` adlı bir yerel değişken ZATEN var (yanıt metni),
      // sayaç bu yüzden `ozetPer`.
      const ozetPer = ozetBaslat();
      for (const r of rows) {
        const kod = mikroKod(r, 'mikroPersKod');
        if (!kod) continue;
        const docId = empId(kod.replace(/[/\\]/g, '_'));
        const { alanlar } = ozetEkle(ozetPer, personelEsle(r, !mevcutEmpIds.has(docId)));
        batch.set(C.getAdminDb().collection('employees').doc(docId), {
          companyId,
          ...alanlar,
          mikroSyncedAt: pgServerTimestamp(),
        }, { merge: true });
        yazilan++;
        if (++ops >= 400) { await batch.commit(); batch = C.getAdminDb().batch(); ops = 0; }
      }
      if (ops > 0) await batch.commit();

      const perAriza = varlikArizalari(ozetPer, PERSONEL_KRITIK);
      if (perAriza.length) console.warn(`[pull/personel] ${varlikArizaUyarisi(perAriza)}`);
      const perSayac = bilinmeyenNotu(ozetPer, perAriza);
      const ozet = (perAriza.length ? `${varlikArizaUyarisi(perAriza)} ` : '')
        + `${yazilan} personel employees koleksiyonuna yazıldı`
        + (eksik.length ? ` — şemada bulunamayan alanlar atlandı: ${eksik.join(', ')}` : '')
        + (perSayac ? ` · ${perSayac}` : '');
      await C.writeSyncLog('SQL:PERSONEL_TANIMLARI', 'employees', ozet, true, null, null, 0, C.reqActor(req));
      await C.writeAuditLog(C.reqActor(req), 'Mikro Personel', ozet);
      res.json({ success: true, total: rows.length, note: ozet, written: yazilan,
                 cozulenAlanlar: cozulen, eksikAlanlar: eksik, okumaArizasi: perAriza });
    } catch (err) {
      console.error('[pull/personel]', err);
      res.status(500).json({ success: false, error: 'Personel çekimi başarısız.' });
    }
  });
  // ── Uretim Receteleri (BOM) ────────────────────────────────────────────────
  // Rol kapısı (2026-10-10): yalnız kimlik + MFA idi — dış rol (B2B / Bayi) ve rolsüz hesap dâhil oturum açmış herkese açıktı.
  // Karar turu (2026-10-11, K5): İ1 — uç `bom`'a yazar → yazma kapısı; kilitlenen: Kalite (bilerek).
  app.post('/api/mikro/pull/uretim-receteleri', C.requireAuth, C.requireMfaVerified, C.requireCollectionAccess('bom', 'write'), async (req: Request, res: Response) => {
    if (!(await getMikroCreds())) return res.status(503).json({ success: false, notConfigured: true });
    
    try {
      const cols = await mikroKolonlar('STOK_URETIM_RECETELERI');
      if (!cols.length) {
        return res.status(502).json({ success: false, error: 'STOK_URETIM_RECETELERI tablosu okunamadı veya SqlVeriOkuV2 izni yok.' });
      }

      // We select all BOM definitions.
      const sql = 'SELECT * FROM STOK_URETIM_RECETELERI ORDER BY rec_create_date DESC OFFSET 0 ROWS FETCH NEXT 5000 ROWS ONLY';
      const { rows, hata } = await mikroSql(sql);
      if (hata) return res.status(502).json({ success: false, error: hata });

      // Veriyi KOLEKSİYONA YAZ. Eskiden yalnız istemciye döndürülüyordu ve hiçbir
      // istemci bu ucu çağırmıyordu → uç ölü koddu, Üretim/BOM ekranı (`bom`)
      // hep boş kalıyordu.
      //
      // rec_* kolon adları TAHMİN EDİLMEZ, şemadan (cols) çözülür. Çözülemeyen
      // alan yazılmaz; ham satır `mikroHam` altında saklanır ki veri kaybolmasın
      // ve eşleme sonradan kolon adı öğrenilince düzeltilebilsin.
      if (!C.getAdminDb()) return res.status(503).json({ success: false, error: 'Firebase Admin başlatılamadı.' });
      // Desenler AYRIŞIK olmalı: eski hâlde /^rec_(ana_)?stok_kod$/ ve
      // /^rec_(alt_)?stok_kod$/ İKİSİ de 'rec_stok_kod'u eşliyordu. Tabloda o kolon
      // varsa ana ve alt AYNI kolona bağlanır ve her reçete "X, X içerir" olur —
      // sessizce çöp veri. Artık ayrı desenler + eşitlik guard'ı.
      let anaKod  = kolonSec(cols, [/^rec_ana_stok_kod$/i, /^rec_ust_stok_kod$/i, /ana_stok_kod$/i]);
      let altKod  = kolonSec(cols, [/^rec_alt_stok_kod$/i, /^rec_bilesen_stok_kod$/i, /(alt|bilesen)_stok_kod$/i]);
      const miktarK = kolonSec(cols, [/^rec_miktar$/i, /_miktari?$/i, /miktar$/i]);
      const birimK  = kolonSec(cols, [/^rec_birim$/i, /_birimi?$/i, /birim$/i]);
      // Aynı kolona düştülerse eşleme GÜVENİLMEZ — ikisini de çöz(e)medik say.
      // Yanlış reçete göstermektense hiç gösterme (ham veri mikroHam'da durur).
      if (anaKod && anaKod === altKod) { anaKod = null; altKod = null; }
      const guidK   = kolonBul(cols, /_Guid$/i);

      // ŞEKİL DÜZELTME (2026-08-11, ilk sürüm hiç canlıda çalıştırılmadan yakalandı):
      // `bom` koleksiyonunun tek tüketicisi BOMPanel.tsx TEK doküman/ürün + içinde
      // `components: BOMComponent[]` dizisi bekliyor (satır 39-47). İlk sürüm her
      // (ana, bileşen) satırını AYRI düz doküman yazıyordu — `components` hiç
      // yoktu. BOMPanel `bom.components.length` okuyunca (satır 304) undefined
      // üzerinde patlardı: ekranı doldurmak için yazılan uç, ekranı çökertiyordu.
      //
      // Doğru şekil: Mikro satırları ÖNCE ana ürüne göre grupla, sonra ürün başına
      // TEK doküman yaz. docId artık guid değil `mikro-<productSku>` — guid
      // satır bazlıydı (rastgele üretimi tetikliyordu, her senkron reçeteyi
      // çoğaltırdı); productSku ürün bazlı ve KARARLI, tekrar senkron ÜZERİNE yazar.
      const gruplar = new Map<string, ReceteKalemi[]>();
      // Gövde TEK KAYNAKTA: src/server/mikro/eslemeVarlik.ts (receteKalemiEsle) — miktar
      // bilinmiyorsa `quantity` ANAHTARI hiç yazılmaz ("0 çuval çimento" reçetesi üretilmez).
      const ozetRec = ozetBaslat();
      for (const r of rows) {
        const { ana, kalem } = ozetEkle(ozetRec,
          receteKalemiEsle(r, { ana: anaKod, alt: altKod, miktar: miktarK, birim: birimK }));
        if (!kalem) continue;   // eşleme çözülemediyse reçete satırı anlamsız
        const liste = gruplar.get(ana) ?? [];
        liste.push(kalem);
        gruplar.set(ana, liste);
      }

      // Bileşen adı/inventoryId için envanterden eşle (BOMComponent.name/inventoryId
      // BOMPanel'in UI'da göstermesi için ZORUNLU değil ama boşsa "—" görünür).
      // Kiracı sınırı: fiyat import'unda yakalanan sızıntının aynısı — companyId'si
      // DOLU ve BAŞKA kiracıya ait kayıt eşlemede kullanılmaz.
      const companyId = await C.reqCompanyId(req);
      const bomId = await C.mikroIdCozucu('bom', companyId);
      const invSnap = await C.tenantSnap('inventory', companyId);
      const invBySku = new Map<string, { id: string; name: string }>();
      for (const d of invSnap.docs) {
        const veri = d.data() as Record<string, unknown>;
        const dc = (veri.companyId as string | undefined) || '';
        if (dc && dc !== companyId) continue;
        const sku = ((veri.sku as string) || '').trim();
        if (sku && !invBySku.has(sku)) invBySku.set(sku, { id: d.id, name: (veri.name as string) || sku });
      }

      let batch = C.getAdminDb().batch(); let ops = 0; let yazilan = 0;
      for (const [productSku, bilesenler] of gruplar) {
        const urun = invBySku.get(productSku);
        batch.set(C.getAdminDb().collection('bom').doc(bomId(productSku.replace(/[/\\]/g, '_'))), {
          companyId,
          productName: urun?.name || productSku,
          productSku,
          unit: '',
          description: '',
          // `receteBilesen` miktarı bilinmiyorsa `quantity` anahtarını HİÇ yazmaz
          // (undefined/null JSON'a sızmaz) — `merge:true` dizi İÇİNİ korumadığı için
          // tek koruma budur.
          components: bilesenler.map(b => receteBilesen(b, invBySku.get(b.sku))),
          source: 'mikro_import',
          mikroSyncedAt: pgServerTimestamp(),
        }, { merge: true });
        yazilan++;
        if (++ops >= 400) { await batch.commit(); batch = C.getAdminDb().batch(); ops = 0; }
      }
      if (ops > 0) await batch.commit();
      void guidK; // artık satır bazlı guid kullanılmıyor — ürün bazlı sku id yeterli

      const cozulemeyen = [
        !anaKod  ? 'productSku'   : null,
        !altKod  ? 'componentSku' : null,
        !miktarK ? 'quantity'     : null,
        !birimK  ? 'unit'         : null,
      ].filter(Boolean);
      const recAriza = varlikArizalari(ozetRec, RECETE_KRITIK);
      if (recAriza.length) console.warn(`[pull/uretim-receteleri] ${varlikArizaUyarisi(recAriza)}`);
      const recSayac = bilinmeyenNotu(ozetRec, recAriza);
      const ozet = (recAriza.length ? `${varlikArizaUyarisi(recAriza)} ` : '')
        + `${yazilan} ürün reçetesi (${rows.length} satırdan) bom koleksiyonuna yazıldı`
        + (cozulemeyen.length ? ` — kolonu çözülemeyen alanlar: ${cozulemeyen.join(', ')} (ham veri satır düzeyinde kaybolmuş olabilir)` : '')
        + (recSayac ? ` · ${recSayac}` : '');
      await C.writeSyncLog('SQL:STOK_URETIM_RECETELERI', 'bom', ozet, true, null, null, 0, C.reqActor(req));
      await C.writeAuditLog(C.reqActor(req), 'Mikro Üretim Reçeteleri', ozet);
      res.json({ success: true, total: rows.length, note: ozet, written: yazilan,
                 cozulemeyenAlanlar: cozulemeyen, okumaArizasi: recAriza });
    } catch (err) {
      console.error('[pull/uretim-receteleri]', err);
      res.status(500).json({ success: false, error: 'Reçete çekimi başarısız.' });
    }
  });
  // ── Mikro Pull: Cari Bakiye ──────────────────────────────────────────────────
  // POST /api/mikro/pull/bakiye — cari bakiyelerini Mikro'dan çek → cariBalances
  //
  // 2026-07-30'da BAŞTAN YAZILDI. Eski hali `CariHareketListesiV2`yi cari başına
  // bir kez çağırıyordu; o metot Mikro Jump V17'de HİÇ YOK (resmi Postman
  // koleksiyonunda 161 endpoint arasında bulunmuyor — liste yüzeyi yalnız
  // Stok/Cari listesi + SqlVeriOkuV2). Yani her çağrı boşa gidiyor, ardından
  // `Number(md?.bakiye ?? 0)` devreye girip TÜM carilerin bakiyesini 0 yazıyordu.
  // Aynı sessiz-sıfır deseni stok tarafında da vardı (bkz. mikroStokMiktari).
  //
  // Yeni yol: SqlVeriOkuV2 (SELECT-only SQL kapısı) ile TEK sorguda tüm cari
  // bakiyeleri. cha_tip 0 = borç (satış), 1 = alacak — bakiye = borç - alacak.
  // N çağrı yerine 1 çağrı; ayrıca 100'lük limit gereksiz kalıyor.
  
// KALDIRILDI (2026-08-11): /api/mikro/test-personel geçici hata ayıklama ucu.
// `requireAuth` YOKTU ve PERSONEL_TANIMLARI'nı ham dökmeye çalışıyordu — yani TC
// kimlik no, maaş, telefon, e-posta. Bugün 500 veriyordu çünkü import ettiği
// `./src/services/mikroSql` modülü hiç yok; o modül bir gün oluşturulsaydı uç
// anında KİMLİKSİZ bir PII sızıntısına dönüşecekti. Kalıcı karşılığı zaten var:
// POST /api/mikro/pull/personel (requireAuth + requireMfaVerified).

/** Cari bakiye çekiminin SONUCU (şartname «Mikro bağlantı A» A3.1). `okumaHatasi` ve `bos` dallarında HİÇBİR yazım yoktur. */
type BakiyeCekSonucu =
  | { tur: 'okumaHatasi'; mesaj: string }
  | { tur: 'bos'; not: string }
  | { tur: 'tamam'; total: number; updated: number; skipped: number; unreadable: number; yabanciAtlanan: number; mikroRows: number; note?: string };
/** Cari bakiye çekimi: elle uç (`POST /api/mikro/pull/bakiye`) ve gece 03:20 adımı ORTAK (şartname «Mikro bağlantı A» A3.1,
 *  2026-11-05). Kiracı süzgeçli lead döngüsü, `okunamayanKodlar` atlaması, `cariBakiyesi`, `cariBalances` + `leads.bakiye`
 *  yazımı ve başarı syncLog'u burada; bakım kilidi, kimlik ve adminDb kontrolleri ÇAĞIRANDA. `secenek.denetimKiracisi` yalnız
 *  sistem aktörlü gece koşusunda verilir: syncLog satırı hedef kiracıya düşer, ayrı `'Mikro Bakiye Çekme'` denetimi YAZILMAZ. */
async function bakiyeCekCalistir(companyId: string, actor: Aktor, secenek: { denetimKiracisi?: string } = {}): Promise<BakiyeCekSonucu> {
    const t0 = Date.now();
    const { ok, data } = await sqlVeriOku({
      SQLSorgu:
        'SELECT cha_kod, ' +
        'SUM(CASE WHEN cha_tip = 0 THEN cha_meblag ELSE -cha_meblag END) AS bakiye ' +
        // ISNULL(cha_iptal,0)=0 ZORUNLU (2026-08-22 denetim bulgusu C16):
        // iptal edilmiş cari hareketler de toplama giriyordu — cari bakiyesi
        // iptal edilen her fatura/tahsilat kadar yanlış çıkıyordu. Bu tablonun
        // diğer okumaları (import/cari-hareket ekKosul, evrak_tip 63 listesi)
        // zaten iptali dışlıyor; bu sorgu tek istisnaydı.
        'FROM CARI_HESAP_HAREKETLERI WHERE ISNULL(cha_iptal, 0) = 0 GROUP BY cha_kod',
    });
    const r0 = ((data as Record<string, unknown>)?.result as Record<string, unknown>[])?.[0];
    if (!ok || !r0 || r0.IsError) {
      // HİÇBİR ŞEY YAZMA. Sorgu başarısızsa bakiyeleri sıfırlamak, bilgi
      // vermemekten çok daha kötü — tahsilat kararları bu rakama bakıyor.
      const msg = (r0?.ErrorMessage as string) || 'Mikro SqlVeriOkuV2 yanıt vermedi.';
      console.warn('[pull/bakiye] SqlVeriOkuV2 başarısız:', msg);
      return { tur: 'okumaHatasi', mesaj: `Bakiye sorgusu çalıştırılamadı: ${msg}. Hiçbir bakiye değiştirilmedi.` };
    }

    const rows = mikroSatirlar(data);
    if (!rows.length) return { tur: 'bos', not: 'Mikro hiç cari hareketi döndürmedi — bakiye yazılmadı.' };

    // Eşleme TEK KAYNAKTA (server/mikro/eslemeCari.ts): işaret KORUNUR (eksi = CETPA
    // borçlu, `Math.abs` yok), bilinmeyen bakiye 0 değil — haritaya hiç girmez ve sayılır.
    // `''` artık okunamayan sayılıyor: eski `Number.isFinite(Number(''))` BOŞ hücreyi
    // geçerli sıfır bakiye kabul ediyordu (Number('') === 0).
    const { harita: bakiyeByKod, okunamayan: unreadable, okunamayanKodlar, okumaArizasi, not: eslemeNotu } = bakiyeHaritasi(rows);
    // TOPLU SIFIRLAMA KAPISI: bakiye HİÇBİR satırda okunamadıysa bu veri değil OKUMA
    // ARIZASIDIR (kolon adı/şema değişmiş). Aşağıdaki döngü haritada olmayan her cariye
    // 0 yazar, yani TÜM bakiyeleri sıfırlardı — uyarıp devam etmek yetmez. Rotanın kendi
    // ilkesi zaten bu: "Sorgu başarısızsa bakiyeleri sıfırlamak, bilgi vermemekten çok
    // daha kötü — tahsilat kararları bu rakama bakıyor."
    if (okumaArizasi.length) {
      console.warn('[pull/bakiye] okuma arızası:', eslemeNotu);
      return { tur: 'okumaHatasi', mesaj: `${eslemeNotu}. Hiçbir bakiye değiştirilmedi.` };
    }

    const leadsSnap = await C.getAdminDb().collection('leads').where('mikroCariKod', '!=', '').get();
    let updated = 0, skipped = 0;
    let batch = C.getAdminDb().batch(); let ops = 0;
    const flush = async () => { if (ops > 0) { await batch.commit(); batch = C.getAdminDb()!.batch(); ops = 0; } };

    let bakiyeYabanci = 0;
    for (const leadDoc of leadsSnap.docs) {
      const leadVeri = leadDoc.data() as Record<string, unknown>;
      // KİRACI İZOLASYONU (2026-09-19): sorgu TÜM kiracıların lead'lerini döndürür; yabancı kiracının kaydına
      // bakiye YAZILMAZ (aynı cari kodu iki firmada olabilir). Etiketsiz eski kayıt hâlâ güncellenir.
      const dc = (leadVeri.companyId as string | undefined) || '';
      if (dc && dc !== companyId) { bakiyeYabanci++; continue; }
      const cariKod = String(leadVeri.mikroCariKod ?? '').trim();
      if (!cariKod) { skipped++; continue; }
      // Satırı GELDİ ama bakiyesi okunamadı → bu cariye HİÇ DOKUNMA. Aşağıdaki
      // `cariBakiyesi` haritada olmayana 0 döner; o 0 yalnız "Mikro'da hiç hareketi
      // yok" hâlinde doğrudur. İki hâl ayrılmazsa 48.000 TL borçlu bir cari tahsilat
      // ekranında sıfır görünür (hakem bulgusu 2026-09-19). Yanıttaki `unreadable`
      // ve `note` bunu zaten sayıyor; burada susup mevcut bakiyeyi KORUYORUZ
      // ("bayat değer, silinmiş değerden iyidir").
      if (okunamayanKodlar.has(cariKod)) { skipped++; continue; }
      // Mikro'da hiç hareketi olmayan cari: SQL'de satırı yok. Bu GERÇEKTEN
      // sıfır bakiyedir (hareket yok = borç yok), tespit edilememiş değil —
      // sorgu başarılı döndüğü için bunu yazmak doğru. (`cariBakiyesi` tam olarak bu
      // kararı uygular — aynı gerekçe fonksiyonun doc yorumunda da duruyor.)
      const bakiye = cariBakiyesi(bakiyeByKod, cariKod);
      batch.set(C.getAdminDb().collection('cariBalances').doc(cariKod), {
        companyId, cariKod, bakiye, updatedAt: pgServerTimestamp(),
      }, { merge: true });
      ops++;
      batch.set(leadDoc.ref, { bakiye }, { merge: true });
      ops++;
      updated++;
      if (ops >= 400) await flush();
    }
    await flush();

    const ozet = `${updated} cari bakiyesi güncellendi (Mikro'dan ${rows.length} satır, ${unreadable} okunamayan)`;
    // Gece (denetimKiracisi): satır HEDEF kiracıya, denetim satırı TEK (writeSyncLog'un içindeki; AH12). Elle: bugünkü iki çağrı.
    await C.writeSyncLog('SQL:CARI_HESAP_HAREKETLERI', 'cariBalances', ozet, true, null, null, Date.now() - t0, actor,
      ...(secenek.denetimKiracisi ? [undefined, { denetimKiracisi: secenek.denetimKiracisi }] : []));
    if (!secenek.denetimKiracisi) await C.writeAuditLog(actor, 'Mikro Bakiye Çekme', ozet);
    // `eslemeNotu` burada yalnız KISMİ eksiği anlatır ("3 satırın bakiye alanı
    // bilinmiyor") — tam okuma arızası yukarıda `okumaHatasi` ile dönmüştür.
    return { tur: 'tamam', total: leadsSnap.size, updated, skipped, unreadable, yabanciAtlanan: bakiyeYabanci,
             mikroRows: rows.length, ...(eslemeNotu ? { note: eslemeNotu } : {}) };
}
// Rol kapısı (2026-10-10): yalnız kimlik + MFA idi — dış rol (B2B / Bayi) ve rolsüz hesap dâhil oturum açmış herkese açıktı. Kapı = hedef koleksiyon (`cariBalances` yazma).
app.post('/api/mikro/pull/bakiye', C.requireAuth, C.requireMfaVerified, C.requireCollectionAccess('cariBalances', 'write'), async (req: Request, res: Response) => {
    { const kilit = await yaziciyiIstegeBagla(C.getPgPool?.(), `mikro-pull-bakiye:${Date.now().toString(36)}`, res); if (kilit) return res.status(423).json({ success: false, error: `Bakım kilidi: ${kilit.aciklama} (${kilit.baslangic}) — veri bakımı bitince tekrar deneyin.` }); }   // lead yazıcısı: bakım scripti bunun bitmesini bekler (bakimKilidi.ts)
    if (!(await getMikroCreds())) return res.status(503).json({ success: false, notConfigured: true });
    if (!C.getAdminDb()) return res.status(503).json({ success: false, error: 'Firebase Admin başlatılamadı.' });
    const t0 = Date.now();
    try {
      // Gövde gece adımıyla ORTAK (`bakiyeCekCalistir`); sonuç bugünkü HTTP yanıtlarına BİREBİR çevrilir.
      const sonuc = await bakiyeCekCalistir(await C.reqCompanyId(req), C.reqActor(req));
      if (sonuc.tur === 'okumaHatasi') return res.status(502).json({ success: false, error: sonuc.mesaj });
      if (sonuc.tur === 'bos') {
        return res.json({ success: true, total: 0, updated: 0, skipped: 0, duration: Date.now() - t0, note: sonuc.not });
      }
      res.json({ success: true, total: sonuc.total, updated: sonuc.updated, skipped: sonuc.skipped, unreadable: sonuc.unreadable,
                 yabanciAtlanan: sonuc.yabanciAtlanan, mikroRows: sonuc.mikroRows, duration: Date.now() - t0,
                 ...(sonuc.note ? { note: sonuc.note } : {}) });
    } catch (err) {
      console.error('[pull/bakiye]', err);
      res.status(500).json({ success: false, error: 'Bakiye çekimi başarısız. Hiçbir bakiye değiştirilmedi.' });
    }
  });
  // ── Mikro Pull: Cari Adresleri ───────────────────────────────────────────
  // POST /api/mikro/pull/cari-adres
  //
  // Önceden yalnız PUSH vardı (leads.address/city/district → Mikro, bkz.
  // CariKaydetV2 push payload). PULL yoktu — Mikro'da (elle veya push ile)
  // girilmiş adresler Cetpa'ya hiç geri gelmiyordu (2026-08-17 kullanıcı
  // isteği: "müşterilerin adreslerini mikroya kaydediyoruz, otomatik al ve
  // bölgelerine koy" — Satış Bölgesi'nin otomatik atama yapabilmesi için şart).
  //
  // Kolonlar TAHMİN EDİLMİYOR — mikroKolonlar ile şemadan süzülüyor (adr_cadde/
  // adr_ilce/adr_il/adr_ulke/adr_adres_no zaten mikro_cari_hesap_adresleri
  // aynasında doğrulanmış — bkz. CREATE TABLE, ~satır 1092). Bir cari'nin
  // birden çok adresi olabilir (sevk/fatura/vb, adr_adres_no ile ayrılır);
  // en düşük adres no'yu (genelde varsayılan/ilk girilen) alıyoruz.
  //
  // SADECE BOŞ ALANLARI DOLDURUR — elle düzeltilmiş bir city/address varsa
  // ÜZERİNE YAZMAZ (EKLE, YERİNE KOYMA ilkesi; bu alan için "ekleme" = eksik
  // olanı doldurmak).
  // Rol kapısı (2026-10-10): yalnız kimlik + MFA idi — dış rol (B2B / Bayi) ve rolsüz hesap dâhil oturum açmış herkese açıktı. Kapı = hedef koleksiyon (`leads` yazma).
  app.post('/api/mikro/pull/cari-adres', C.requireAuth, C.requireMfaVerified, C.requireCollectionAccess('leads', 'write'), async (req: Request, res: Response) => {
    { const kilit = await yaziciyiIstegeBagla(C.getPgPool?.(), `mikro-pull-cari-adres:${Date.now().toString(36)}`, res); if (kilit) return res.status(423).json({ success: false, error: `Bakım kilidi: ${kilit.aciklama} (${kilit.baslangic}) — veri bakımı bitince tekrar deneyin.` }); }   // lead yazıcısı: bakım scripti bunun bitmesini bekler (bakimKilidi.ts)
    if (!(await getMikroCreds())) return res.status(503).json({ success: false, notConfigured: true });
    if (!C.getAdminDb()) return res.status(503).json({ success: false, error: 'Firebase Admin başlatılamadı.' });
    const t0 = Date.now();
    try {
      const cols = await mikroKolonlar('CARI_HESAP_ADRESLERI');
      if (!cols.length) {
        return res.status(502).json({ success: false, error: 'CARI_HESAP_ADRESLERI şeması okunamadı.' });
      }
      const istenen = ['adr_cari_kod', 'adr_adres_no', 'adr_cadde', 'adr_ilce', 'adr_il', 'adr_ulke'];
      const colSet = new Set(cols.map(c => c.toLowerCase()));
      const secim = istenen.filter(c => colSet.has(c.toLowerCase()));
      if (!secim.includes('adr_cari_kod') || secim.length < 2) {
        return res.status(502).json({ success: false, error: 'CARI_HESAP_ADRESLERI beklenen kolonları taşımıyor — hiçbir adres değiştirilmedi.' });
      }

      // ORDER BY şart: adr_adres_no şemada yoksa (aşağıdaki gruplama her satırı
      // eşit "0" görür) ya da iki satır aynı adres no'yu taşıyorsa (Mikro bunu
      // garanti etmiyor), sıralamasız sonuç SQL Server'ın keyfi dönüş sırasına
      // kalır — her çalıştırmada FARKLI adres seçilebilir (code-review bulgusu).
      const siraliMi = secim.includes('adr_adres_no');
      const { rows, hata } = await mikroSql(
        `SELECT ${secim.join(', ')} FROM CARI_HESAP_ADRESLERI` +
        (siraliMi ? ' ORDER BY adr_cari_kod, adr_adres_no' : ''),
      );
      if (hata) {
        return res.status(502).json({ success: false, error: `Adres sorgusu çalıştırılamadı: ${hata}. Hiçbir adres değiştirilmedi.` });
      }

      // cari_kod başına en küçük BİLİNEN adr_adres_no'lu satır; adres no'su okunamayan
      // satır EN SONA gider (eski `Number(row.adr_adres_no ?? 0)` onu 0 sayıp yarışı
      // DAİMA kazandırıyordu — şube adresi merkezin yerine geçiyordu). Eşitlikte ilk
      // satır kalır; yukarıdaki ORDER BY o sırayı kararlı yapar. Seçim TEK KAYNAKTA:
      // server/mikro/eslemeCari.ts
      const byKod = adresSec(rows);
      // Adres import'u hiçbir şeyi silmediği için burada durdurmaz, yalnız uyarır.
      const adresOzet = adresOzeti(rows);
      if (adresOzet.okumaArizasi.length) console.warn('[pull/cari-adres] okuma arızası:', adresOzet.not);

      const companyId = await C.reqCompanyId(req);
      const leadsSnap = await C.getAdminDb().collection('leads').where('mikroCariKod', '!=', '').get();
      let updated = 0, skipped = 0, yabanciAtlanan = 0;
      let batch = C.getAdminDb().batch(); let ops = 0;
      const flush = async () => { if (ops > 0) { await batch.commit(); batch = C.getAdminDb()!.batch(); ops = 0; } };

      for (const leadDoc of leadsSnap.docs) {
        const veri = leadDoc.data() as Record<string, unknown>;
        const dc = (veri.companyId as string | undefined) || '';
        if (dc && dc !== companyId) { yabanciAtlanan++; continue; }
        const cariKod = String(veri.mikroCariKod ?? '').trim();
        const adres = cariKod ? byKod.get(cariKod) : undefined;
        if (!adres) { skipped++; continue; }

        // SADECE BOŞ ALANLARI DOLDURUR (EKLE, YERİNE KOYMA) + kaynak izi
        // (`addressSource: 'mikro-heuristic'` — "en düşük adres no = varsayılan" TAHMİNDİR,
        // Mikro'da doğrulanmış bir kural değil; Satış Bölgesi otomatik ataması bu alanı
        // okuyacak, task #31). "Boş" sayılan: undefined/null/'' ve YALNIZ BOŞLUKTAN
        // oluşan değer — salt falsy kontrolü ' ' gibi anlamsız-ama-truthy değeri "zaten
        // dolu" sanıp doldurmayı atlıyordu (code-review bulgusu). Kural + gerekçeler TEK
        // KAYNAKTA: server/mikro/eslemeCari.ts (Mikro'dan gelen değer orada ayrıca
        // kırpılır ve yalnız boşluktan oluşan Mikro değeri yazılmaz).
        const guncelleme = adresGuncellemesi(veri, adres);
        if (!guncelleme) { skipped++; continue; }

        batch.set(leadDoc.ref, guncelleme, { merge: true });
        ops++; updated++;
        if (ops >= 400) await flush();
      }
      await flush();

      const ozet = `${updated} cari adresi dolduruldu (Mikro'dan ${rows.length} adres satırı, ${yabanciAtlanan} yabancı kiracı atlandı)`;
      await C.writeSyncLog('SQL:CARI_HESAP_ADRESLERI', 'leads', ozet, true, null, null, Date.now() - t0, C.reqActor(req));
      await C.writeAuditLog(C.reqActor(req), 'Mikro Cari Adres Çekme', ozet);
      // Okuma arızası uyarısı notun BAŞINA gelir (kural).
      res.json({ success: true, total: leadsSnap.size, updated, skipped, yabanciAtlanan,
                 mikroRows: rows.length, duration: Date.now() - t0,
                 note: [adresOzet.not, `${updated} dolduruldu, ${skipped} atlandı`].filter(Boolean).join(' — ') });
    } catch (err) {
      console.error('[pull/cari-adres]', err);
      res.status(500).json({ success: false, error: 'Adres çekimi başarısız. Hiçbir adres değiştirilmedi.' });
    }
  });
  // ── Mikro Pull: Mizan (Trial Balance) ───────────────────────────────────────
  // POST /api/mikro/pull/mizan  — aylık mizan → accountingPeriods
  // Body: { period?: 'YYYY-MM' }
  //
  // 2026-07-30'da YENİDEN YAZILDI: eski hali `MizanV2` çağırıyordu, o metot
  // V17'de YOK. Artık SqlVeriOkuV2 ile MUHASEBE_FIS_DETAYLARI üzerinden hesap
  // bazında borç/alacak toplamı alınıyor.
  //
  // Kolon adları TAHMİN EDİLMİYOR: INFORMATION_SCHEMA'dan okunup regex ile
  // eşleştiriliyor (mikroKolonlar/kolonBul). Eşleşme bulunamazsa hangi kolonun
  // bulunamadığını söyleyip 502 döner — sessizce boş/yanlış mizan yazmaz.
  // Rol kapısı (2026-10-10): yalnız kimlik + MFA idi — dış rol (B2B / Bayi) ve rolsüz hesap dâhil oturum açmış herkese açıktı. Kapı = hedef koleksiyon (`accountingPeriods` yazma).
  app.post('/api/mikro/pull/mizan', C.requireAuth, C.requireMfaVerified, C.requireCollectionAccess('accountingPeriods', 'write'), async (req: Request, res: Response) => {
    if (!(await getMikroCreds())) return res.status(503).json({ success: false, notConfigured: true });
    if (!C.getAdminDb()) return res.status(503).json({ success: false, error: 'Firebase Admin başlatılamadı.' });
    const t0 = Date.now();
    try {
      const now    = new Date();
      const period = (req.body?.period as string) || `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}`;
      if (!/^\d{4}-\d{2}$/.test(period)) return res.status(400).json({ success: false, error: 'period YYYY-MM olmalı.' });
      const [yil, ay] = period.split('-').map(Number);
      const ilkTarih  = `${yil}-${String(ay).padStart(2,'0')}-01`;
      const lastDay   = new Date(yil, ay, 0).getDate();
      const sonTarih  = `${yil}-${String(ay).padStart(2,'0')}-${lastDay}`;

      const cols     = await mikroKolonlar('MUHASEBE_FISLERI');
      if (!cols.length) return res.status(502).json({ success: false, error: 'MUHASEBE_FISLERI tablosu okunamadı (SqlVeriOkuV2 izni?).' });
      // Mikro'da ayrı borç/alacak kolonu YOK: fis_meblag0 İŞARETLİ tutulur
      // (borç +, alacak −). MUHASEBE_FISLERI_OZET'teki mfo_Grp0_B_Meblag /
      // mfo_Grp0_A_Meblag ayrımı bu kuralı bağımsız olarak doğruluyor.
      // Grup 0 = genel muhasebe seti (1-6 mali/UFRS/enflasyon alternatifleri).
      const hesapCol  = kolonBul(cols, /hesap_kod/i);
      const meblagCol = kolonBul(cols, /meblag0$/i);
      const tarihCol  = kolonBul(cols, /tarih$/i);
      const iptalCol  = kolonBul(cols, /_iptal$/i);
      if (!hesapCol || !meblagCol) {
        return res.status(502).json({ success: false,
          error: `Mizan kolonları eşleşmedi (hesap=${hesapCol}, meblağ=${meblagCol}). Hiçbir şey yazılmadı.` });
      }
      for (const c of [hesapCol, meblagCol, tarihCol, iptalCol].filter(Boolean)) {
        if (!sqlTanimlayici(c)) return res.status(500).json({ success: false, error: 'Geçersiz kolon adı.' });
      }

      const kosul: string[] = [];
      if (tarihCol) kosul.push(`${tarihCol} BETWEEN '${ilkTarih}' AND '${sonTarih}'`);
      if (iptalCol) kosul.push(`ISNULL(${iptalCol}, 0) = 0`)   /* ISNULL: sabit kardesler (1530/1574/1593) ile ayni kural; hakem 2026-09-24 */;   // iptal edilmiş fişler mizana girmez
      const where = kosul.length ? ` WHERE ${kosul.join(' AND ')}` : '';
      const { rows, hata } = await mikroSql(
        `SELECT ${hesapCol} AS hesapKodu, ` +
        `SUM(CASE WHEN ${meblagCol} > 0 THEN ${meblagCol} ELSE 0 END) AS borc, ` +
        `SUM(CASE WHEN ${meblagCol} < 0 THEN -${meblagCol} ELSE 0 END) AS alacak ` +
        `FROM MUHASEBE_FISLERI${where} GROUP BY ${hesapCol} ORDER BY ${hesapCol}`,
      );
      if (hata) return res.status(502).json({ success: false, error: `Mizan sorgusu başarısız: ${hata}. Hiçbir şey yazılmadı.` });

      // Gövde/eşleme TEK KAYNAKTA: src/server/mikro/raporKdvMizan.ts (mizanSatirlari).
      // Okunamayan borç/alacak 0 DEĞİL null; bakiye de null (eski kod çöp değerde NaN yazıyordu).
      const mizan = mizanSatirlari(rows);
      const satirlar = mizan.satirlar;
      if (mizan.ozet.okumaArizasi.length) {
        console.warn('[pull/mizan] okuma arızası:', mizan.ozet.okumaArizasi.join(', '), '— kolon adı/şema kontrol edin');
      }

      // Hiç satır yoksa BOŞ MİZAN YAZMA. Bu "dönemde hareket yok" da olabilir,
      // "muhasebe modülü hiç kullanılmıyor / yanlış tablo" da — ikisi arasında
      // ayrım yapamadığımız için var olan mizanı boşla ezmek kabul edilemez.
      if (!satirlar.length) {
        return res.status(502).json({ success: false,
          error: `${period} döneminde MUHASEBE_FISLERI'nde hiç kayıt bulunamadı. ` +
                 `Muhasebe fişleri Mikro'ya işlenmiyor olabilir — mizan DEĞİŞTİRİLMEDİ.` });
      }

      // ÇİFT TARAFLI KAYIT DENETİMİ — mizan tanımı gereği borç toplamı alacak
      // toplamına EŞİT olmalıdır. Tutmuyorsa işaret varsayımım (meblag>0=borç)
      // ya da grup seçimi yanlış demektir; yanlış mizan yazmaktansa dur.
      const toplam = mizanToplami(satirlar);
      if (toplam.hata) {
        // İki "dur" hâli: (a) tutarı okunamayan satır var → 0 sayılan satırlarla denge
        // HİÇBİR ŞEY İSPAT ETMEZ (eski kod böyle "dengeli" deyip eksik mizan yazıyordu);
        // (b) bilinen toplamlar tutmuyor → işaret/grup varsayımı yanlış.
        if (toplam.bilinmeyenSatir) console.warn('[pull/mizan]', toplam.hata);
        return res.status(502).json({ success: false, error: toplam.hata, note: mizan.ozet.not || null });
      }
      const toplamBorc = toplam.borc, toplamAlacak = toplam.alacak;

      await C.getAdminDb().collection('accountingPeriods').doc(period).set({
        companyId: await C.reqCompanyId(req),
        period, yil, ay, rows: satirlar,
        toplam: { borc: toplamBorc, alacak: toplamAlacak },
        kaynak: `SQL:MUHASEBE_FISLERI (${hesapCol}/${meblagCol}, işaretli meblağ, denge doğrulandı)`,
        syncedAt: pgServerTimestamp(),
      }, { merge: true });

      // Sayaç senkron geçmişine de düşsün (kdvOzet ile aynı gerekçe): hesap kodu
      // okunamadığı için DÜŞEN satırlar yalnız o anki yanıtta değil, `syncLogs`te de görünsün.
      const mizanOzet = `${period} dönemi — ${satirlar.length} hesap satırı` +
                        (mizan.ozet.not ? ` · ${mizan.ozet.not}` : '');
      await C.writeSyncLog('SQL:MUHASEBE_FISLERI', 'accountingPeriods', mizanOzet, true, null, null, Date.now() - t0, C.reqActor(req));
      await C.writeAuditLog(C.reqActor(req), 'Mikro Mizan Çekme', mizanOzet);
      res.json({ success: true, period, rowCount: satirlar.length, note: mizan.ozet.not || null, duration: Date.now() - t0 });
    } catch (err) {
      console.error('[pull/mizan]', err);
      res.status(500).json({ success: false, error: 'Mizan çekimi başarısız. Hiçbir şey yazılmadı.' });
    }
  });
  return { bakiyeCekCalistir };
}
