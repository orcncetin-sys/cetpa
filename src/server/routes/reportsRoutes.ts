/**
 * reportsRoutes.ts - Sunucu tarafi RAPOR uclari (3 rota): ozet KPI'lar ve stok/fiyat
 * karsilastirmasi.

 * Bu uclar `loadCompanyDocs` ile kiraci filtresini SQL'e iter — eskiden
 * TUM koleksiyonu bellege cekip JS'te eliyorlardi (2026-07 P8/P9 bulgusu).
 *
 * server.ts'ten AYRILDI (2026-08-26). Onceki rota gruplariyla AYNI desen:
 * bagimliliklar ACIK baglam nesnesiyle gecer, `import` DEGIL - server.ts bu
 * modulu import ettigi icin ters yonde import DONGU olurdu.
 */
import type { Express, Request, Response, RequestHandler } from 'express';
import type { AdminDbLike, DocDaralt } from '../adminDbTypes.js';
import { stokFiyatOzeti, stokFiyatDetay, faturaToplamlari, birimSapmalari, netCozumleri, mikroTutarsizliklari, dogrulanamayanSatirlar } from '../../lib/stokFiyat.js';
import { bilinenSayi } from '../../utils/para.js';
import { cariBakiyeToplamlari } from '../../utils/muhasebe/finansalOranlar.js';
import { gunAnahtari, sonGuncellemeMs, zamanMs } from '../../utils/zaman.js';
import { siparisIptalMi } from '../../utils/siparis.js';
import { mfKaynaksizMi } from '../../lib/mfKaynagi.js';
import { mfKaynaksizSay } from '../../utils/muhasebe/faturasizDisi.js';
import { stokMaliyetDokumu } from '../rapor/stokMaliyetDokumu.js';
import {
  cariNumarasi, cariSatiriMi, donemMaliyeti, faturaGunleriHaritasi, kimlikAnahtari, metin, mikroGideri,
  type KartKalemi, type KartSatiri,
} from '../rapor/donemKarZarar.js';
import { satinAlmaHarcamasi } from '../rapor/satinAlmaHarcamasi.js';
import { masrafKdvOzeti } from '../rapor/masrafKdv.js';
import { siparisKarlari } from '../rapor/siparisKarlari.js';
import { kodaGoreStokKartlari } from '../rapor/stokKartEslemesi.js';
import { alisEvraki } from '../../lib/faturaEvrakKosulu.js';
import { AYAR_AYRACI } from '../../lib/tenantErisim.js';
import { esikleriCoz, ESIK_AYAR_ANAHTARI } from '../../lib/muhasebeEsikleri.js';
import { faturaOdemeAyrintisi, faturaOdemeDurumlari } from '../../utils/muhasebe/faturaOdemeDurumu.js';

type Belge = Record<string, unknown>;

/** Anahtara göre TEK satır; hiç ya da birden çok satır varsa `undefined`. */
function tekSatirlar(satirlar: readonly Belge[], anahtar: (h: Belge) => string | null): (a: string) => Belge | undefined {
  const harita = new Map<string, Belge | null>();
  for (const h of satirlar) {
    const a = anahtar(h);
    if (a) harita.set(a, harita.has(a) ? null : h);
  }
  return a => harita.get(a) ?? undefined;
}

/**
 * Döküm kartlarına stok kartından ad / birim (ilk dolu değer), alış katmanlarına alış başlığından belge no / cari kodu ekler.
 * Başlık önce fatura kimliğiyle, bulunamazsa seri|sıra ile alış evrakları arasında aranır; iç fatura kimliği yanıttan çıkarılır.
 */
function kartSatirlari(kartlar: readonly KartKalemi[], stokKartlari: readonly Belge[], cariHareketler: readonly Belge[], cid: string): KartSatiri[] {
  const kodunKartlari = kodaGoreStokKartlari(stokKartlari, cid);
  const kimlikle = tekSatirlar(cariHareketler, h => kimlikAnahtari(h.cha_Guid));
  const numarayla = tekSatirlar(cariHareketler.filter(h => alisEvraki(h, 6)), cariNumarasi);
  return kartlar.map(kart => {
    const eslesen = kodunKartlari.get(kart.kod) ?? [];
    const ad = eslesen.map(k => metin(k.name)).find(Boolean);
    const birim = eslesen.map(k => metin(k.unit)).find(Boolean);
    const katmanlar = kart.katmanlar.map(({ fatUid, ...katman }) => {
      if (katman.tur !== 'alis') return katman;
      const baslik = (fatUid ? kimlikle(fatUid) : undefined) ?? numarayla(`${katman.seri}|${katman.sira}`);
      if (!baslik) return katman;
      const belgeNo = metin(baslik.cha_belge_no);
      const cariKod = cariSatiriMi(baslik) ? metin(baslik.cha_kod) : '';
      return { ...katman, ...(belgeNo ? { belgeNo } : {}), ...(cariKod ? { cariKod } : {}) };
    });
    return { ...kart, ...(ad ? { ad } : {}), ...(birim ? { birim } : {}), katmanlar };
  });
}

/**
 * Satış satırının müşterisi: satırın kendi cari kodu (cari cinsi 0 iken), yoksa fatura kimliğiyle bulunan TEK başlığın cari kodu,
 * o da yoksa ''. Numarayla eşleme YAPILMAZ: iptal edilip aynı numarayla yeniden kesilen fatura yanlış müşteriye giderdi.
 */
function satirMusterisi(cariHareketler: readonly Belge[]): (h: Belge) => string {
  const kimlikle = tekSatirlar(cariHareketler, h => kimlikAnahtari(h.cha_Guid));
  return h => {
    const kendi = metin(h.sth_cari_cinsi) === '0' ? metin(h.sth_cari_kodu) : '';
    if (kendi) return kendi;
    const kimlik = kimlikAnahtari(h.sth_fat_uid);
    const baslik = kimlik ? kimlikle(kimlik) : undefined;
    return baslik && cariSatiriMi(baslik) ? metin(baslik.cha_kod) : '';
  };
}

/** server.ts'ten ihtiyac duyulan HER SEY - acik liste. */
export interface ReportsRouteCtx {
  getAdminDb: () => AdminDbLike;
  requireAuth: any;
  /** Yalnız iç personel (server.ts requireStaff). */
  requireStaff: any;
  getUserCompanyId: (uid: string) => Promise<string>;
  /** Kiraci filtresini SQL'e iten yardimci - tum-koleksiyon taramasi yapmaz. */
  loadCompanyDocs: (coll: string, cid: string, daralt?: DocDaralt) => Promise<Array<Record<string, unknown>>>;
  /** İki adımlı doğrulaması açık kullanıcıdan doğrulanmış oturum ister (server.ts). */
  requireMfaVerified: RequestHandler;
  /** RBAC koleksiyon kapısı (server.ts) — rapor ucu kaynak koleksiyonun okuma rolleriyle sınırlanır. */
  requireCollectionAccess: (coll: string, op: 'read') => RequestHandler;
}

export function reportsRoutes(app: Express, C: ReportsRouteCtx): void {
  /**
   * GET /api/reports/stok-maliyet-dokumu[?yil=YYYY] — stok kartı başına maliyet dökümü (08.12.2026; kullanıcı: «stok maliyeti de
   * hesapla … ERP dökümü kurulsun»). Stok ekranındaki «Maliyet dökümü» düğmesi bunu indirir (TEK CSV: üstte bilgi, altta satırlar).
   * KAPI: kimlik + `mikroFaturalar` OKUMA (Yönetici, Müdür, Muhasebe): döküm alış tutarlarını ve birim maliyeti taşır (muhasebe
   * verisi). İstemci düğmeyi AYNI kuralla çizer (`isAllowed(rol, 'mikroFaturalar', 'read')`).
   * SALT OKUMA: Cetpa'nın Mikro aynasından (inventory, warehouseItems, inventoryMovements, warehouses, mikroFaturalar); Mikro'ya
   * istek ATILMAZ, hiçbir yere YAZILMAZ. Hesap ve alan anlamları saf çekirdekte: server/rapor/stokMaliyetDokumu.ts.
   * `?yil` GEÇMİŞ YIL (SK5): alış / satış o yılındır, dönem başı o yılın başına geri sarılır (sonraki yılların hareketi de düşülür);
   * miktar ve stok değeri her zaman BUGÜNÜNDÜR. `mikroFaturalar` başlıkları yalnız satır netinin hakemidir (SK1; Fiyat Karşılaştırma
   * ile aynı çözüm: lib/stokFiyat).
   */
  app.get('/api/reports/stok-maliyet-dokumu', C.requireAuth, C.requireCollectionAccess('mikroFaturalar', 'read'), async (req: Request, res: Response) => {
    if (!C.getAdminDb()) return res.status(503).json({ success: false, error: 'Veritabanı kullanılamıyor.' });
    try {
      const cid = await C.getUserCompanyId((req as Request & { uid?: string }).uid || '');
      const simdi = new Date();
      const istenen = Number(req.query.yil);
      const yil = Number.isInteger(istenen) && istenen >= 2000 && istenen <= simdi.getFullYear() ? istenen : simdi.getFullYear();
      const [kartlar, depoKayitlari, hareketler, depolar, basliklar] = await Promise.all([
        C.loadCompanyDocs('inventory', cid),
        C.loadCompanyDocs('warehouseItems', cid),
        C.loadCompanyDocs('inventoryMovements', cid),
        C.loadCompanyDocs('warehouses', cid),
        C.loadCompanyDocs('mikroFaturalar', cid),
      ]);
      const depoAdlari = new Map<string, string>();
      for (const d of depolar) {
        const ad = typeof d.name === 'string' ? d.name.trim() : '';
        if (bilinenSayi(d.depoNo) && ad) depoAdlari.set(String(Number(d.depoNo)), ad);
      }
      res.json({ success: true, ...stokMaliyetDokumu({ kartlar, depoKayitlari, hareketler, depoAdlari, yil, simdi, faturaToplamlari: faturaToplamlari(basliklar) }) });
    } catch (e) {
      console.error('[reports/stok-maliyet-dokumu]', e instanceof Error ? e.message : String(e));
      res.status(500).json({ success: false, error: 'Stok maliyet dökümü üretilemedi.' });
    }
  });

  /**
   * GET /api/reports/donem-kar-zarar?yil=&ay=[&from=&to=][&kart=1] — Muhasebe → Gelir/Gider'in satılan mal maliyeti (FIFO) ve Mikro gideri
   * (şartname kar-zarar v3.1 UC1–UC3; 30.12.2026). `from` + `to` birlikte verilirse dönem o aralıktır; 12 aylık dizi seçili yılındır.
   * KAPI: kimlik + `mikroFaturalar` ve `mikroCariHareketler` OKUMA (ikisi de gerekli: maliyet alış tutarlarını, gider cari hareketi taşır).
   * SALT OKUMA: çağıranın kiracısının aynasından (inventoryMovements, mikroFaturalar, mikroCariHareketler); Mikro'ya istek ATILMAZ,
   * hiçbir yere YAZILMAZ. Hesap saf çekirdekte: server/rapor/donemKarZarar.ts. `mikroFaturalar` başlıkları yalnız satır netinin hakemidir.
   * `ayna`: iki aynadaki Mikro satır sayısı — ekran boş aynayı 0 maliyet / 0 gider sanmasın.
   * `kart=1`: `maliyet`'e karta göre döküm eklenir (`kartlar`, `kartSayisi`, `kartlarKesildi`); ad / birim için çağıranın kiracısının
   * stok kartları (`inventory`) yalnız bu istekte okunur. Aynı istekte müşteri kırılımı da eklenir (`musteriler`; yalnız cari KODU döner).
   */
  app.get('/api/reports/donem-kar-zarar', C.requireAuth, C.requireCollectionAccess('mikroFaturalar', 'read'), C.requireCollectionAccess('mikroCariHareketler', 'read'), async (req: Request, res: Response) => {
    if (!C.getAdminDb()) return res.status(503).json({ success: false, error: 'Veritabanı kullanılamıyor.' });
    const hata = (error: string) => res.status(400).json({ success: false, error });
    const tamSayi = (v: unknown): number => (typeof v === 'string' && /^\d+$/.test(v) ? Number(v) : NaN);
    /** `YYYY-AA-GG` ve takvimde var olan gün. */
    const gunMu = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && gunAnahtari(v) === v;
    const yil = tamSayi(req.query.yil), ay = tamSayi(req.query.ay);
    const { from, to } = req.query;
    if (!(yil >= 2000 && yil <= new Date().getFullYear()) || !(ay >= 1 && ay <= 12)) return hata('Geçersiz yıl ya da ay.');
    let aralik: { from: string; to: string } | null = null;
    if (from !== undefined || to !== undefined) {
      if (!gunMu(from) || !gunMu(to) || from > to) return hata('Geçersiz tarih aralığı.');
      aralik = { from, to };
    }
    const { kart } = req.query;
    if (kart !== undefined && kart !== '1') return hata('Geçersiz kart parametresi.');
    const kartDokumu = kart === '1';
    try {
      const cid = await C.getUserCompanyId((req as Request & { uid?: string }).uid || '');
      const [hareketler, basliklar, cariHareketler, stokKartlari] = await Promise.all([
        C.loadCompanyDocs('inventoryMovements', cid),
        C.loadCompanyDocs('mikroFaturalar', cid),
        C.loadCompanyDocs('mikroCariHareketler', cid),
        kartDokumu ? C.loadCompanyDocs('inventory', cid) : [],
      ]);
      const donem = { yil, ay, aralik };
      const maliyet = donemMaliyeti({
        hareketler, faturaToplamlari: faturaToplamlari(basliklar), faturaGunleri: faturaGunleriHaritasi(cariHareketler), donem, kartDokumu,
        ...(kartDokumu ? { musteriKodu: satirMusterisi(cariHareketler) } : {}),
      });
      res.json({
        success: true,
        maliyet: maliyet.kartlar ? { ...maliyet, kartlar: kartSatirlari(maliyet.kartlar, stokKartlari, cariHareketler, cid) } : maliyet,
        gider: mikroGideri({ hareketler, cariHareketler, donem }),
        ayna: {
          stokHareketSayisi: hareketler.filter(h => String(h.sth_stok_kod ?? '').trim() !== '').length,
          cariHareketSayisi: cariHareketler.filter(h => h.cha_evrak_tip !== undefined).length,
        },
      });
    } catch (e) {
      console.error('[reports/donem-kar-zarar]', e instanceof Error ? e.message : String(e));
      res.status(500).json({ success: false, error: 'Dönem kâr / zarar hesabı üretilemedi.' });
    }
  });

  /**
   * GET /api/reports/satin-alma-harcamasi?aylar=YYYY-MM,YYYY-MM: Satın Alma Bütçesi'nin «Harcanan»ı (şartname HU1, 30.12.2026;
   * kullanıcı: «mikrodan ya da cetpa/app'ten kategori gelmesi gerekmez mi?»). Satın Alma rolü fatura başlıklarını okuyamaz, bu yüzden
   * hesap sunucudadır; yanıt yalnız ay × kategori toplamları ve sayaçlardır (fatura, cari, stok kodu, birim fiyat DÖNMEZ).
   * KAPI: kimlik + iki adımlı doğrulama + `purchaseBudgets` OKUMA (Yönetici, Müdür, Satın Alma, Muhasebe).
   * SALT OKUMA: çağıranın kiracısının aynasından (inventoryMovements, inventory, mikroFaturalar); Mikro'ya istek ATILMAZ, hiçbir yere
   * YAZILMAZ. Hesap saf çekirdekte: server/rapor/satinAlmaHarcamasi.ts. `mikroFaturalar` başlıkları yalnız satır netinin hakemidir.
   */
  app.get('/api/reports/satin-alma-harcamasi', C.requireAuth, C.requireMfaVerified, C.requireCollectionAccess('purchaseBudgets', 'read'), async (req: Request, res: Response) => {
    if (!C.getAdminDb()) return res.status(503).json({ success: false, error: 'Veritabanı kullanılamıyor.' });
    const ham = req.query.aylar;
    const aylar = typeof ham === 'string' ? ham.split(',') : [];
    if (aylar.length < 1 || aylar.length > 24 || new Set(aylar).size !== aylar.length || !aylar.every(a => /^\d{4}-(0[1-9]|1[0-2])$/.test(a))) {
      return res.status(400).json({ success: false, error: 'Geçersiz ay listesi.' });
    }
    try {
      const cid = await C.getUserCompanyId((req as Request & { uid?: string }).uid || '');
      const [hareketler, kartlar, basliklar] = await Promise.all([
        C.loadCompanyDocs('inventoryMovements', cid),
        C.loadCompanyDocs('inventory', cid),
        C.loadCompanyDocs('mikroFaturalar', cid),
      ]);
      res.json({ success: true, ...satinAlmaHarcamasi({ hareketler, kartlar, faturaToplamlari: faturaToplamlari(basliklar), aylar, cid }) });
    } catch (e) {
      console.error('[reports/satin-alma-harcamasi]', e instanceof Error ? e.message : String(e));
      res.status(500).json({ success: false, error: 'Satın alma harcaması hesaplanamadı.' });
    }
  });

  /**
   * GET /api/reports/masraf-kdv?yil=&ay=: KDV sekmesindeki «Masraf ve hizmet faturalarının KDV'si» (şartname «masraf-kdv» MK3;
   * 31.12.2026).
   * KAPI: kimlik + iki adımlı doğrulama + `mikroCariHareketler` OKUMA (Yönetici, Müdür, Muhasebe).
   * SALT OKUMA: yalnız çağıranın kiracısının `mikroCariHareketler` aynası; Mikro'ya istek ATILMAZ, hiçbir yere YAZILMAZ. Yanıtta
   * cari kodu, unvan, belge no, açıklama DÖNMEZ. Hesap saf çekirdekte: server/rapor/masrafKdv.ts.
   * `ayna`: aynadaki Mikro satır sayısı (`donem-kar-zarar` ile aynı ölçüt): ekran boş aynayı 0 KDV sanmasın.
   */
  app.get('/api/reports/masraf-kdv', C.requireAuth, C.requireMfaVerified, C.requireCollectionAccess('mikroCariHareketler', 'read'), async (req: Request, res: Response) => {
    if (!C.getAdminDb()) return res.status(503).json({ success: false, error: 'Veritabanı kullanılamıyor.' });
    const tamSayi = (v: unknown): number => (typeof v === 'string' && /^\d+$/.test(v) ? Number(v) : NaN);
    const yil = tamSayi(req.query.yil), ay = tamSayi(req.query.ay);
    if (!(yil >= 2000 && yil <= new Date().getFullYear()) || !(ay >= 1 && ay <= 12)) {
      return res.status(400).json({ success: false, error: 'Geçersiz yıl ya da ay.' });
    }
    try {
      const cid = await C.getUserCompanyId((req as Request & { uid?: string }).uid || '');
      const cariHareketler = await C.loadCompanyDocs('mikroCariHareketler', cid);
      res.json({
        success: true,
        ...masrafKdvOzeti({ cariHareketler, yil, ay }),
        ayna: { cariHareketSayisi: cariHareketler.filter(h => h.cha_evrak_tip !== undefined).length },
      });
    } catch (e) {
      console.error('[reports/masraf-kdv]', e instanceof Error ? e.message : String(e));
      res.status(500).json({ success: false, error: 'Masraf faturalarının KDV\'si hesaplanamadı.' });
    }
  });

  /**
   * GET /api/reports/siparis-karlari: Siparişler'de Mikro faturalı siparişin maliyete göre kâr / zararı (şartname «siparis-kar» SK3,
   * 30.12.2026). Parametre yok; çağıranın kiracısının bütün çıkış faturaları döner (satır neti, masraf, FIFO maliyeti, neden).
   * KAPI: kimlik + `mikroFaturalar` OKUMA (Yönetici, Müdür, Muhasebe): yanıt maliyet taşır.
   * SALT OKUMA: çağıranın kiracısının aynasından (inventoryMovements, mikroFaturalar); Mikro'ya istek ATILMAZ; maliyet hiçbir yere
   * KAYDEDİLMEZ. Hesap saf çekirdekte: server/rapor/siparisKarlari.ts. `mikroFaturalar` başlıkları yalnız satır netinin hakemidir.
   */
  app.get('/api/reports/siparis-karlari', C.requireAuth, C.requireCollectionAccess('mikroFaturalar', 'read'), async (req: Request, res: Response) => {
    if (!C.getAdminDb()) return res.status(503).json({ success: false, error: 'Veritabanı kullanılamıyor.' });
    try {
      const cid = await C.getUserCompanyId((req as Request & { uid?: string }).uid || '');
      const [hareketler, basliklar] = await Promise.all([
        C.loadCompanyDocs('inventoryMovements', cid),
        C.loadCompanyDocs('mikroFaturalar', cid),
      ]);
      res.json({ success: true, faturalar: siparisKarlari({ hareketler, faturaToplamlari: faturaToplamlari(basliklar) }) });
    } catch (e) {
      console.error('[reports/siparis-karlari]', e instanceof Error ? e.message : String(e));
      res.status(500).json({ success: false, error: 'Sipariş kârları hesaplanamadı.' });
    }
  });

  /**
   * GET /api/muhasebe/esikler — Muhasebe sekmesinin iki eşiği (sipariş onay limiti, tahsilat hatırlatma günleri; D1, 08.12.2026).
   * NEDEN: eşikler `settings/muhasebeEsikleri` belgesinde, `settings` yalnız Yönetici / Müdür'e açık; Muhasebe sekmesinin tam yetkili
   * rolü (Muhasebe) kayıtlı eşiği OKUYAMIYORDU. Bu uç salt okur ve çağıranın KİRACISININ belgesinden yalnız iki alanı döner.
   * KAPI: kimlik + `mikroFaturalar` OKUMA (Yönetici, Müdür, Muhasebe = Muhasebe sekmesini açabilen roller). Yazma kuralı DEĞİŞMEDİ
   * (`/api/db/settings/...`; Yönetici, Müdür). Belge yok / alan geçersiz → o alan varsayılan; `kayitli`: belgeden en az bir geçerli alan okundu.
   * Kiracı kimliği `getUserCompanyId`; belge kimliği `<kiracı>__muhasebeEsikleri` (eski kiracısız global belgeye DÜŞÜLMEZ: başka firmanın eşiği sızmaz).
   */
  app.get('/api/muhasebe/esikler', C.requireAuth, C.requireCollectionAccess('mikroFaturalar', 'read'), async (req: Request, res: Response) => {
    if (!C.getAdminDb()) return res.status(503).json({ success: false, error: 'Veritabanı kullanılamıyor.' });
    try {
      const cid = await C.getUserCompanyId((req as Request & { uid?: string }).uid || '');
      const snap = cid ? await C.getAdminDb().collection('settings').doc(`${cid}${AYAR_AYRACI}${ESIK_AYAR_ANAHTARI}`).get() : null;
      res.json({ success: true, ...esikleriCoz(snap?.exists ? snap.data() : undefined) });
    } catch (e) {
      console.error('[muhasebe/esikler]', e instanceof Error ? e.message : String(e));
      res.status(500).json({ success: false, error: 'Muhasebe eşikleri okunamadı.' });
    }
  });

  /**
   * GET /api/muhasebe/fatura-odeme-durumu — Faturalar sekmesinin ödeme durumu (şartname «Faturalar: ödeme durumu» OD10, OD11; 2026-12-29).
   * KAPI: kimlik + `mikroCariHareketler` OKUMA (Yönetici, Müdür, Muhasebe = Faturalar'da Mikro satırını görebilen roller).
   * SALT OKUMA: çağıranın kiracısının cari hareket aynasından hesaplanır (utils/muhasebe/faturaOdemeDurumu); Mikro'ya istek
   * ATILMAZ, hiçbir yere YAZILMAZ. `bilinmeyenCari` yalnız teşhis içindir.
   */
  app.get('/api/muhasebe/fatura-odeme-durumu', C.requireAuth, C.requireCollectionAccess('mikroCariHareketler', 'read'), async (req: Request, res: Response) => {
    if (!C.getAdminDb()) return res.status(503).json({ success: false, error: 'Veritabanı kullanılamıyor.' });
    try {
      const cid = await C.getUserCompanyId((req as Request & { uid?: string }).uid || '');
      const hareketler = await C.loadCompanyDocs('mikroCariHareketler', cid);
      res.json({ success: true, ...faturaOdemeDurumlari(hareketler) });
    } catch (e) {
      console.error('[muhasebe/fatura-odeme-durumu]', e instanceof Error ? e.message : String(e));
      res.status(500).json({ success: false, error: 'Ödeme durumu hesaplanamadı.' });
    }
  });

  /**
   * GET /api/muhasebe/fatura-odeme-ayrinti?fatura=<id> — Fatura Detayı'nın ödeme kalemleri (şartname OK3, 2026-12-30).
   * KAPI ve kaynak yukarıdaki ödeme durumu ucuyla AYNI; SALT OKUMA (Mikro'ya istek yok, yazma yok). `fatura` = `cha_Guid`.
   * Her kalemde YALNIZ yedi alan döner: cari kodu, kiracı ve ham belge yanıta konmaz.
   */
  app.get('/api/muhasebe/fatura-odeme-ayrinti', C.requireAuth, C.requireCollectionAccess('mikroCariHareketler', 'read'), async (req: Request, res: Response) => {
    if (!C.getAdminDb()) return res.status(503).json({ success: false, error: 'Veritabanı kullanılamıyor.' });
    const { fatura } = req.query;
    if (typeof fatura !== 'string' || !fatura) return res.status(400).json({ success: false, error: 'Fatura kimliği gerekli.' });
    try {
      const cid = await C.getUserCompanyId((req as Request & { uid?: string }).uid || '');
      const hareketler = await C.loadCompanyDocs('mikroCariHareketler', cid);
      const ayrinti = faturaOdemeAyrintisi(hareketler, fatura);
      if (!ayrinti) return res.json({ success: true, bulundu: false });
      const belgeler = new Map(hareketler.map(h => [String(h.id), h]));
      const sayiYaDaNull = (v: unknown): number | null => (bilinenSayi(v) ? Number(v) : null);
      const kalemler = ayrinti.kalemler.map(({ id, tutar }) => {
        const h = belgeler.get(id);
        return {
          tarih: gunAnahtari(h?.cha_tarihi) ?? '',
          evrakTip: sayiYaDaNull(h?.cha_evrak_tip),
          cinsi: sayiYaDaNull(h?.cha_cinsi),
          seri: String(h?.cha_evrakno_seri ?? ''),
          sira: sayiYaDaNull(h?.cha_evrakno_sira),
          aciklama: String(h?.cha_aciklama ?? ''),
          tutar,
        };
      });
      res.json({ success: true, bulundu: true, ...ayrinti, kalemler });
    } catch (e) {
      console.error('[muhasebe/fatura-odeme-ayrinti]', e instanceof Error ? e.message : String(e));
      res.status(500).json({ success: false, error: 'Ödeme durumu hesaplanamadı.' });
    }
  });

  // ── Reports Summary API ────────────────────────────────────────────────────
  // GET /api/reports/summary — aggregated KPIs for the last 30 days vs prior 30 days
  // requireStaff (2026-10-02, sipariş satır süzgeci): yalnız requireAuth'tu — dış rol (B2B / Bayi) /api/db süzgecini bu uçtan aşıyordu (kiracının sipariş sayısı ve CİROSU).
  app.get('/api/reports/summary', C.requireAuth, C.requireStaff, async (req: Request, res: Response) => {
    if (!C.getAdminDb()) return res.status(503).json({ error: 'Firebase Admin unavailable.' });
    try {
      const now       = new Date();
      const d30       = new Date(now); d30.setDate(d30.getDate() - 30);
      const d60       = new Date(now); d60.setDate(d60.getDate() - 60);

      // Kiracı izolasyonu + P8/P9: filtre PG'de, tüm koleksiyon belleğe çekilmez.
      const cid = await C.getUserCompanyId((req as Request & { uid?: string }).uid || '');
      const [orders, leads, inventory] = await Promise.all([
        C.loadCompanyDocs('orders', cid),
        C.loadCompanyDocs('leads', cid),
        C.loadCompanyDocs('inventory', cid),
      ]);

      // `createdAt` ortak yardımcıyla çözülür (08.12.2026). Veri bu uca HAM JSON gelir; uygulamadan açılan siparişin ve Mikro'dan
      // aktarılan carinin tarihi `{_seconds,_nanoseconds}` zarfıdır. Yerel `dateOf` zarfı tanımıyor, kaydı 1970 sayıyordu: sipariş iki
      // pencerenin de dışında kalıyor, Pano rozetleri eksik hesaplanıyordu. Çözülemeyen tarih NaN: karşılaştırması hep false, hiçbir
      // pencereye girmez (uydurma tarih yok).
      const ms = (o: Record<string, unknown>): number => zamanMs(o.createdAt) ?? NaN;
      const t30 = d30.getTime(), t60 = d60.getTime(), tSimdi = now.getTime();

      // İPTAL HARİÇ (K2; inceleme 2026-09-25): Mikro'da faturası iptal edilen MF siparişi artık 'Cancelled' — özet onu
      // sipariş sayısına ve ciroya katıyordu. İptal edilen sipariş satış değildir.
      const iptalsiz = orders.filter(o => !siparisIptalMi(o));
      const thisOrders = iptalsiz.filter(o => ms(o) >= t30 && ms(o) <= tSimdi);
      const prevOrders = iptalsiz.filter(o => ms(o) >= t60 && ms(o) < t30);

      // B2 (şartname «Mikro bağlantı B», 2026-11-05): işaretli kaynaksız MF ciroya GİRMEZ (sipariş SAYISI ham); bu dönemin dışlananı
      // `revenue.kaynaksizDisi`'nde.
      const revenue = (arr: typeof orders) => arr.filter(o => !mfKaynaksizMi(o)).reduce((s, o) => s + ((o.totalPrice as number) || 0), 0);
      const thisRevenue = revenue(thisOrders);
      const prevRevenue = revenue(prevOrders);

      const lowStock = inventory.filter(i => ((i.stockLevel as number) || 0) <= ((i.lowStockThreshold as number) || 5));

      res.json({
        period: { start: d30.toISOString().slice(0, 10), end: now.toISOString().slice(0, 10) },
        orders:     { count: thisOrders.length, prevCount: prevOrders.length, delta: thisOrders.length - prevOrders.length },
        revenue:    { total: thisRevenue, prev: prevRevenue, delta: thisRevenue - prevRevenue, kaynaksizDisi: mfKaynaksizSay(thisOrders) },
        leads:      { total: leads.length, new30: leads.filter(l => ms(l) >= t30).length },
        inventory:  { total: inventory.length, lowStock: lowStock.length },
        delivered:  thisOrders.filter(o => o.status === 'Delivered').length,
      });
    } catch (e) {
      res.status(500).json({ error: e instanceof Error ? e.message : String(e) });
    }
  });

  // ── Stok Fiyat Karşılaştırma (alım vs satım ortalama fiyat) ────────────────
  // Mikro'da hazır bir rapor değil — STOK_HAREKETLERI satır bazlı hareketleri zaten inventoryMovements'a
  // çekiliyor (/api/mikro/import/stok-hareket, SELECT * → tüm sth_ kolonları). Burada SKU+yön bazında
  // NET ağırlıklı ortalama fiyat hesaplanır: Σ(sth_tutar − Σ sth_iskonto<N>) / Σ miktar, KDV hariç,
  // sth_tip 0=giriş/alış, diğerleri çıkış/satış. HESAP TEK KAYNAKTA: src/lib/stokFiyat.ts (testli).
  // 2026-09-18 kullanıcı bildirimi: brüt sth_tutar kullanılıyordu — satır ve fatura altı iskontoları hiç
  // düşülmüyor, iskontolu alımda ortalama alış fiyatı olduğundan yüksek çıkıyordu; ayrıca `|| 0` tutarı
  // bilinmeyen satırı ₺0 tutar + gerçek miktarla ortalamaya sokuyordu. Native (Cetpa) hareketlerde fiyat
  // alanı hiç yok (InventoryMovement tipi) — yalnız Mikro satırları (sth_stok_kod dolu) hesaba katılır.
  // requireStaff (2026-10-07): uç Mikro alım / satım hareketlerinden ALIŞ maliyetini ve bütün müşterilere yapılan satışı döndürür;
  // yalnız requireAuth'tu — dış rol (B2B / Bayi) sipariş satır süzgecini ve alış fiyatı gizliliğini bu uçtan aşabiliyordu.
  // (Hangi İÇ rollerin göreceği ayrı karar: Satın Alma → Fiyat Karşılaştırma şartnamesi.)
  app.get('/api/reports/stok-fiyat-karsilastirma', C.requireAuth, C.requireStaff, async (req: Request, res: Response) => {
    try {
      const cid = await C.getUserCompanyId((req as Request & { uid?: string }).uid || '');
      // mikroFaturalar: fatura BAŞLIKLARI (cha_meblag) — satırdan ayırt edilemeyen iskonto durumlarında hakem (lib/stokFiyat).
      const [movements, inventory, basliklar] = await Promise.all([
        C.loadCompanyDocs('inventoryMovements', cid),
        C.loadCompanyDocs('inventory', cid),
        C.loadCompanyDocs('mikroFaturalar', cid),
      ]);
      const adMap = new Map<string, string>();
      const stokMap = new Map<string, number | null>();
      for (const it of inventory) {
        const rec = it as Record<string, unknown>;
        const sku = String(rec.sku ?? '').trim();
        if (!sku) continue;
        adMap.set(sku, String(rec.name ?? sku));
        // Kalan stok — hareket bazlı alış-satış netine DEĞİL, inventory.stockLevel'a
        // (gerçek/güncel stok) dayanır: hareket penceresi tüm geçmişi kapsamayabilir
        // (açılış bakiyesi, transfer, sayım farkı gibi alış/satış dışı hareketler),
        // stockLevel Mikro gece senkronundan gelen otoriter değer (2026-08-13).
        // stockLevel yoksa 0 DEĞİL bilinmiyor (null → ekran '—'; eski `?? 0` "stok bitti" kırmızısı basıyordu).
        stokMap.set(sku, bilinenSayi(rec.stockLevel) ? Number(rec.stockLevel) : null);
      }

      const secenek = { faturaToplamlari: faturaToplamlari(basliklar) };
      const cozum = netCozumleri(movements, secenek);          // tek tarama — özet, sapma ve tutarsızlık aynı çözümü paylaşır
      const ozet = stokFiyatOzeti(movements, secenek, cozum);
      // Birim sapması (koli/adet karışıklığı — lib/stokFiyat.birimSapmalari, 2026-09-25 kullanıcı isteği: "bu tip fark
      // olanları listelemem gerekli"): liste + ürün başına sayı. Ortalama bu satırları İÇERİR (sessizce ayıklanmaz);
      // ekran rozetle uyarır, düzeltme Mikro'da.
      const sapma = birimSapmalari(movements, secenek, cozum);
      const sapmalar = sapma.satirlar.map(s => ({ ...s, ad: adMap.get(s.sku) ?? s.sku }));
      // Sayaç: DEĞERLENDİRİLEN üründe listede yoksa şüpheli satırı gerçekten yoktur → 0; değerlendirilemeyen
      // üründe (< 3 fiyatı bilinen satır) BİLİNMİYOR → null (ekran '0 şüpheli' demez — inceleme 2026-09-25).
      const sapmaSayisi = new Map<string, number>();
      for (const s of sapmalar) { const n = sapmaSayisi.get(s.sku); sapmaSayisi.set(s.sku, n === undefined ? 1 : n + 1); }
      // "Mikro'da düzeltilecek" (lib/stokFiyat.mikroTutarsizliklari, 2026-09-26 kullanıcı: "net tutar iskontolu halde
      // göstermeli"): Mikro kaydı KENDİ İÇİNDE tutarsız satırlar — iskonto brüte bir kez daha eklenmiş (evrak 420:
      // sth_tutar 398.317,50; gerçek net KDV'den 168.682,50). Birim sapması kalıbıyla BİREBİR: AYNI `cozum` (hareketler
      // iki kez çözülmez), aynı ad eşlemesi, ürün başına sayaç. Cetpa Mikro kaydını düzeltmez — liste kullanıcı içindir.
      const tutarsizlik = mikroTutarsizliklari(movements, secenek, cozum);
      const tutarsizliklar = tutarsizlik.satirlar.map(s => ({ ...s, ad: adMap.get(s.sku) ?? s.sku }));
      // Sayaç: değerlendirilen üründe listede yoksa tutarsız satırı gerçekten yoktur → 0; değerlendirilemeyen üründe
      // (KDV'siz iskontolu satır, başlığın doğrulamadığı imzalı satır…) BİLİNMİYOR → null — 0 DEĞİL.
      const tutarsizlikSayisi = new Map<string, number>();
      for (const s of tutarsizliklar) { const n = tutarsizlikSayisi.get(s.sku); tutarsizlikSayisi.set(s.sku, n === undefined ? 1 : n + 1); }
      // "KDV'yle doğrulanamadı" satırları (2026-10-08 kullanıcı: "46 satır … hangileri, onu da böyle filtrele"): altbilgideki
      // sayının SATIRLARI — AYNI `cozum`, aynı ad eşlemesi. Liste uzunluğu `netKaynaklari.dogrulanamadi` ile eşittir (lib testi).
      const dogrulanamayanlar = dogrulanamayanSatirlar(movements, secenek, cozum).map(s => ({ ...s, ad: adMap.get(s.sku) ?? s.sku }));
      const rows = ozet.satirlar.map(r => {
        const n = sapmaSayisi.get(r.sku);
        const sayi = !sapma.degerlendirilen.has(r.sku) ? null : n === undefined ? 0 : n;
        const t = tutarsizlikSayisi.get(r.sku);
        const tSayi = !tutarsizlik.degerlendirilen.has(r.sku) ? null : t === undefined ? 0 : t;
        // Tur 2 (2026-09-28): bulgulu üründe hüküm verilemeyen BAŞKA satır da varsa sayı ALT SINIRDIR — kesin sayı gibi
        // okunmasın (bulgu kesin olduğu için null da denmez; "en az N").
        const tEnAz = tSayi !== null && tSayi > 0 && tutarsizlik.belirsizUrunler.has(r.sku);
        return { ...r, ad: adMap.get(r.sku) ?? r.sku, kalanStok: stokMap.get(r.sku) ?? null, sapmaSayisi: sayi, tutarsizlikSayisi: tSayi, tutarsizlikEnAz: tEnAz };
      });
      // iskontoKolonlari: aynada GERÇEKTEN bulunan sth_iskonto<N> kolonları — boşsa ekran "iskonto kolonu yok" der.
      res.json({ success: true, rows, toplamSku: rows.length, iskontoKolonlari: ozet.iskontoKolonlari, netKaynaklari: ozet.netKaynaklari, sapmalar, tutarsizliklar, dogrulanamayanlar });
    } catch (e) {
      res.status(500).json({ success: false, error: e instanceof Error ? e.message : String(e) });
    }
  });

  // GET /api/reports/mikro-cari-alacak — Mikro cari bakiyelerinden ALACAK toplamı (2026-09-25 kullanıcı bildirimi:
  // Siparişler "Alacak Toplam" kartı, tüm siparişler Mikro kaynaklıyken '—' basıyordu). Kaynak ve küme Muhasebe ile
  // BİREBİR (MuhasebePage `cariBalances` + finansalOranlar.cariBakiyeToplamlari): /api/mikro/pull/bakiye'nin yazdığı,
  // lead'e bağlı carilerin bakiyesi — iki ekran aynı rakamı basar. Ham hareket aynası KULLANILMAZ: orada cari türü
  // kolonu yok, kasa/banka kodları da toplanırdı (inceleme 2026-09-25). Rol kapısı `cariBalances` okuma rolleri
  // (Admin/Manager/Accounting/Sales) — B2B/bayi gibi dış roller Cetpa'nın alacak toplamını OKUYAMAZ. Yalnız alacak
  // döner (borç ve cari dökümü değil). Veri yoksa `veriYok`; hiçbir bakiye okunamadıysa `alacak: null` — ₺0 DEĞİL.
  app.get('/api/reports/mikro-cari-alacak', C.requireAuth, C.requireCollectionAccess('cariBalances', 'read'), async (req: Request, res: Response) => {
    try {
      const cid = await C.getUserCompanyId((req as Request & { uid?: string }).uid || '');
      const docs = await C.loadCompanyDocs('cariBalances', cid);
      if (docs.length === 0) return res.json({ success: true, veriYok: true, alacak: null, cariSayisi: 0, bilinmeyenCari: 0, guncellemeMs: null });
      const t = cariBakiyeToplamlari(docs.map(d => d.bakiye));
      // En büyük `updatedAt` TEK yardımcıdan (utils/zaman.sonGuncellemeMs; ekran damgaları da onu kullanır).
      const guncellemeMs = sonGuncellemeMs(docs.map(d => d.updatedAt));
      res.json({ success: true, veriYok: false, alacak: t.bilinen > 0 ? t.ar : null, cariSayisi: t.bilinen, bilinmeyenCari: t.bilinmeyen, guncellemeMs });
    } catch (e) {
      res.status(500).json({ success: false, error: e instanceof Error ? e.message : String(e) });
    }
  });

  // GET /api/reports/stok-fiyat-karsilastirma/:sku/detay — bir SKU'nun tüm alım/satım satırları
  // (brüt, iskonto, NET tutar ve net birim fiyat — src/lib/stokFiyat.ts stokFiyatDetay)
  app.get('/api/reports/stok-fiyat-karsilastirma/:sku/detay', C.requireAuth, C.requireStaff, async (req: Request, res: Response) => {
    try {
      const sku = String(req.params['sku'] || '').trim();
      if (!sku) return res.status(400).json({ success: false, error: 'sku gerekli.' });
      const cid = await C.getUserCompanyId((req as Request & { uid?: string }).uid || '');
      const [movements, basliklar] = await Promise.all([
        C.loadCompanyDocs('inventoryMovements', cid),
        C.loadCompanyDocs('mikroFaturalar', cid),
      ]);
      const satirlar = stokFiyatDetay(movements, sku, { faturaToplamlari: faturaToplamlari(basliklar) });
      res.json({ success: true, sku, satirlar, toplam: satirlar.length });
    } catch (e) {
      res.status(500).json({ success: false, error: e instanceof Error ? e.message : String(e) });
    }
  });
}
