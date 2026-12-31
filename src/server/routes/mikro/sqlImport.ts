import type { AdminDocRef } from '../../adminDbTypes.js';
import type { Express, Request, Response } from 'express';
import { findKey, kolonSec } from '../../../lib/mikroKolon.js';
import { getMikroCreds, mikroKolonlar, mikroPost, mikroSatirlar, mikroSql, listeZamanAsimiMs, sqlTarih, sqlTanimlayici } from '../../mikroClient.js';
import { sqlVeriOku } from '../../mikro/okuyanIstemci.js';
import { CHA_COLS, mirrorMikroInsert } from '../../mikroMirror.js';
import { pgServerTimestamp } from '../../pgShim.js';
import { mikroIsAdi } from '../../../lib/mikroIsAdi.js';
import { arkaPlanIsiBaslat } from '../../mikro/arkaPlanIsi.js';
import { bilinenSayi } from '../../../utils/para.js';
import { faturaListesiSorgusu, faturaListesiSaglamasi } from '../../mikro/faturaListesiSorgusu.js';
import {
  demirbasEsle,
  maliyetMerkeziEsle,
  mikroKod,
  ozetBaslat,
  ozetEkle,
  bilinmeyenNotu,
  okumaArizasi as varlikArizalari,
  okumaArizasiUyarisi as varlikArizaUyarisi,
  DEMIRBAS_KRITIK,
  MALIYET_MERKEZI_KRITIK,
} from '../../mikro/eslemeVarlik.js';
import { fiyatEsle, sayacOlustur, sayacaEkle, sayacNotu, okumaArizalari, okumaArizasiNotu, FIYAT_KRITIK } from '../../mikro/eslemeStok.js';
import { cariHareketYonOzeti } from '../../mikro/eBelge.js';
import type { MikroRouteCtx } from '../mikroRoutes.js';
import type { ortakKur } from './ortak.js';
import type { SqlImportOpts } from './turler.js';

/**
 * Süren cari hareket (`mikroCariHareketler`) aktarımı sayısı. Ayna yazılırken / süpürülürken yarımdır: tahsilat makbuzu bu
 * sırada numara vermez (şartname «Tahsilat makbuzu» MK9). Süreç içi: cron, aylık koşu ve HTTP yolu aynı gövdeden geçer.
 */
let cariAktarimSayaci = 0;
export const cariAktarimKosuyor = (): boolean => cariAktarimSayaci > 0;

export function sqlImportRoutes(app: Express, C: MikroRouteCtx, ortak: ReturnType<typeof ortakKur>) {
  const { arkaPlanDep, arkaPlanYaniti, FATURA_EVRAK_KOSULU } = ortak;
  /** Tarih penceresi koşulu — sayfa sorgusu VE iptal süpürgesi AYNI üreticiyi kullanır (iki yerde yazılmaz).
   *  `son === null` → ÜST SINIR YOK: eski `mikroBugun()` sınırı 30.09.2026 tarihli LUCA satırını düşürüyordu
   *  (teşhis ölçümü: aralık 23.04.2025..30.09.2026); cron da null geçer. */
  const tarihKosulu = (kolon: string, ilk: string, son: string | null): string =>
    son === null ? `${kolon} >= '${ilk}'` : `${kolon} BETWEEN '${ilk}' AND '${son}'`;
  /** Gövdedeki `sonTarih`: geçerli YYYY-MM-DD ise o, yoksa (boş/geçersiz) null = üst sınır YOK. */
  const ustSinir = (v: unknown): string | null => { const t = sqlTarih(v, ''); return t === '' ? null : t; };
  /** Ayrık birleşim (hakem 2026-09-25): sayımlar YALNIZ `ok:true` dalında var. Eski tek şekil hata
   *  dönüşlerinde `total: 0, truncated: false` yazıyordu — sahte kesinlik: sayfa 1'in 500 satırı PG'ye
   *  yazılmışken sayfa 2 düşünce "toplam 0" derdi ve arka plan işi bunu jobs dokümanına taşıyordu
   *  (kart '500/0 işlendi'). Tüketiciler (S4 fabrika, 2 cron) `ok` ile daraltmadan sayıya ERİŞEMEZ. */
  type SqlImportSonucu =
    | { ok: true; total: number; note: string | null; truncated: boolean; duration: number; guidsizSatir: number;
        /** İptal süpürgesi düştü ya da ters süpürge atlandı: aynada Mikro'da artık olmayan satır kalmış olabilir. */
        supurgeEksik: boolean }
    | { ok: false; error: string; duration: number };
  async function mikroSqlImportCalistir(...girdi: Parameters<typeof sqlImportGovdesi>): Promise<SqlImportSonucu> {
    if (girdi[0].collection !== 'mikroCariHareketler') return sqlImportGovdesi(...girdi);
    cariAktarimSayaci++;
    try {
      return await sqlImportGovdesi(...girdi);
    } finally {
      cariAktarimSayaci--;
    }
  }
  async function sqlImportGovdesi(
    opts: SqlImportOpts,
    companyId: string,
    ilkTarih: string,
    sonTarih: string | null,   // null = üst sınır yok (tarihKosulu)
    actor: { uid: string; email: string },
    /** Sayfa başına ilerleme — HTTP arka plan yolu (S4) verir, cron GEÇMEZ. Yük jobs alan adı bilmez
     *  (cron ile ortak gövde); `sonSayfaMs` ZORUNLU alan (K-A): opsiyonel yapılırsa S4 `...a` ile
     *  sessizce düşer ve listeZamanAsimiMs() hiç ölçülemez. */
    ilerle?: (a: { sayfa: number; satir: number; sonSayfaMs: number }) => Promise<void>,
  ): Promise<SqlImportSonucu> {
    const t0 = Date.now();
    // O4-C1 (08.12.2026): sistem aktörünün (`uid:'system'`, gece + aylık tam senkron) kullanıcı belgesi yok; kiracı verilmezse denetim
    // satırı `companyId:'system'` yazılır ve kiracının Denetim Kaydı'nda görünmez. Importun KOŞTUĞU kiracı açıkça verilir. Panel
    // (kullanıcı aktörü) çağrılarında davranış DEĞİŞMEZ: satır çağıranın kiracısıyla yazılır. Satır sayısı değişmez.
    const sistemKiraci = actor.uid === 'system' && companyId ? companyId : undefined;
    const syncLogKiraci = sistemKiraci ? [undefined, { denetimKiracisi: sistemKiraci }] : [];
    // Kararli kimligi (GUID) olmayan satir sayisi — mukerrer kayit riski.
    let guidsizSatir = 0;
    const SAYFA = 500;
    const MAKS_SAYFA = 40; // 20.000 satır tavanı — sessiz değil: syncLog özetinde 'SAYFA TAVANINA ÇARPTI' (cron dâhil) + HTTP yolunda jobs/<isAdi> truncated/limit
    if (!C.getAdminDb()) return { ok: false, error: 'Firebase Admin başlatılamadı.', duration: 0 };

    const kosullar: string[] = [];
    if (opts.ekKosul) kosullar.push(opts.ekKosul);
    if (opts.tarihKolonu) kosullar.push(tarihKosulu(opts.tarihKolonu, ilkTarih, sonTarih));
    const where = kosullar.length ? ` WHERE ${kosullar.join(' AND ')}` : '';

    // SELECT listesi. secimKolonlari verilmişse GERÇEK şemaya karşı süzülür:
    // Mikro sürümleri arasında kolon adları değişiyor ve elle yazılmış tek bir
    // yanlış ad ("Invalid column name 'cha_ettn'") tüm import'u öldürüyordu.
    // Artık olmayan kolon sessizce düşer — o alan eksik gelir, veri akmaya devam eder.
    let secim = opts.secim ?? '*';
    let dusenKolonlar: string[] = [];
    if (opts.secimKolonlari?.length) {
      const anaTablo = opts.tablo.trim().split(/\s+/)[0];
      const gercek = await mikroKolonlar(anaTablo);
      if (gercek.length) {
        const gercekSet = new Set(gercek.map(c => c.toLowerCase()));
        const kalan = opts.secimKolonlari.filter(c => gercekSet.has(c.toLowerCase()));
        dusenKolonlar   = opts.secimKolonlari.filter(c => !gercekSet.has(c.toLowerCase()));
        secim = kalan.length ? kalan.join(', ') : '*';
      }
      // Şema okunamadıysa '*' ile devam — daraltılmış liste uydurmaktan güvenli.
    }
    let fromEk = opts.fromEk ?? '';
    let uretNotlari: string[] = [];
    if (opts.secimUret) {
      const sema = async (t: string): Promise<string[]> => { try { return await mikroKolonlar(t); } catch { return []; } };
      const u = await opts.secimUret(sema);
      secim = u.secim; fromEk = u.fromEk; uretNotlari = u.notlar;
    }

    // ORDER BY kolonu da şemaya karşı doğrulanır: OFFSET/FETCH için ZORUNLU
    // olduğundan yanlış tek bir ad ("Invalid column name 'dbs_Guid'") ilk sayfayı,
    // dolayısıyla TÜM import'u öldürür — SELECT tarafında az önce kapatılan arıza
    // sınıfının aynısı (demirbas/maliyet-merkezi import'larının dbs_Guid/som_Guid
    // sıralaması hiç doğrulanmamıştı). Yalnız SADE tanımlayıcılar denetlenir;
    // "cha_tarihi DESC, cha_Guid" gibi bileşik ifadeler dokunulmadan geçer.
    let siralama = opts.siralama;
    if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(siralama)) {
      const anaTablo2 = opts.tablo.trim().split(/\s+/)[0];
      const semaCols = await mikroKolonlar(anaTablo2);   // 10 dk önbellekli, ek maliyet yok
      if (semaCols.length && !semaCols.some(c => c.toLowerCase() === siralama.toLowerCase())) {
        const yedek = semaCols.find(c => /_Guid$/i.test(c)) ?? semaCols[0];
        console.warn(`[sqlImport ${anaTablo2}] sıralama kolonu '${siralama}' şemada yok → '${yedek}' kullanılıyor`);
        siralama = yedek;
      }
      // Şema okunamadıysa yazılan adla devam — uydurma kolon seçmekten güvenli.
    }

    const allRows: Record<string, unknown>[] = [];
    let sayfa = 0, total = 0, tavanaCarpti = false;
    try {
      while (sayfa < MAKS_SAYFA) {
        const offset = sayfa * SAYFA;
        // K-A: sonSayfaMs = YALNIZ Mikro sayfa süresi — aşağıdaki PG batch DAHİL DEĞİL
        // (MIKRO_LISTE_ZAMAN_ASIMI_MS ayarı bunu okur). Zaman aşımı `hata` olarak değil throw olarak
        // gelir (DOMException TimeoutError) → catch → syncLog(false), ok:false.
        const sayfaT0 = Date.now();
        const { rows, hata } = await mikroSql(
          `SELECT ${secim} FROM ${opts.tablo}${fromEk}${where} ` +
          `ORDER BY ${siralama} OFFSET ${offset} ROWS FETCH NEXT ${SAYFA} ROWS ONLY`,
          { zamanAsimiMs: listeZamanAsimiMs() },
        );
        const sonSayfaMs = Date.now() - sayfaT0;
        if (hata) {
          // Başarısızsa hiçbir şey yazma — yarım/boş veri gerçek veriyi ezmesin.
          await C.writeSyncLog(`SQL:${opts.tablo}`, opts.collection, opts.label, false, null, hata, Date.now() - t0, actor, ...syncLogKiraci);
          return { ok: false, error: `${opts.label}: ${hata}`, duration: Date.now() - t0 };
        }
        if (!rows.length) break;

        let batch = C.getAdminDb().batch(); let ops = 0;
        for (const row of rows) {
          const guidKey = findKey(row, /_Guid$/i);
          // KARARLI KIMLIK YOKSA MUKERRER KAYIT URETILIR.
          // docId GUID'den turetilir; GUID yoksa RASTGELE id atanir ve bu
          // durumda import her calistirildiginda AYNI Mikro satiri YENI bir
          // dokuman olarak eklenir — 5 kosuda 5 kopya. Hicbir hata vermez,
          // yalnizca kayit sayisi sessizce sisip raporlari bozar. Bu yuzden
          // sayiliyor ve ozette YUKSEK SESLE bildiriliyor (2026-08-18).
          const kararliId = !!(guidKey && row[guidKey]);
          if (!kararliId) guidsizSatir++;
          const docId = kararliId
            ? String(row[guidKey as string])
            : C.getAdminDb().collection(opts.collection).doc().id;
          batch.set(C.getAdminDb().collection(opts.collection).doc(docId), {
            ...row, companyId, source: 'mikro_sql', syncedAt: pgServerTimestamp(),
          }, { merge: true });
          if (++ops >= 450) { await batch.commit(); batch = C.getAdminDb().batch(); ops = 0; }
        }
        if (ops > 0) await batch.commit();

        allRows.push(...rows);
        total += rows.length;
        // İlerleme (HTTP yolu): alanlar olduğu gibi jobs'a geçer (S4 `...a`), `processed: satir` eşlemesi orada.
        if (ilerle) await ilerle({ sayfa: sayfa + 1, satir: total, sonSayfaMs }).catch(() => {});
        if (rows.length < SAYFA) break;
        sayfa++;
        if (sayfa >= MAKS_SAYFA) tavanaCarpti = true;
      }

      let postNote: string | null = null;
      if (opts.postProcess && allRows.length > 0) postNote = await opts.postProcess(allRows, companyId);

      // ── İptal süpürgesi (C17) ────────────────────────────────────────────
      // Mikro'da SONRADAN iptal edilmiş satırların yerel hayalet kopyalarını
      // sil. ekKosul onları çektiğimiz veriden çıkarır; bu adım daha önce
      // çekilmiş olanları temizler. Süpürge başarısız olursa import'u
      // düşürmüyoruz (veri zaten indi) ama özette YÜKSEK SESLE bildiriyoruz —
      // sessizce atlarsak hayalet sorunu geri gelir ve kimse görmez.
      let supurulen = 0; let supurgeHata: string | null = null;
      if (opts.iptalKolonu && opts.tarihKolonu) {
        try {
          const anaTablo  = opts.tablo.trim().split(/\s+/)[0];
          // TAKMA AD SOYULUR: fatura-listesi tanımı `tablo: 'CARI_HESAP_HAREKETLERI cha'`
          // ve `tarihKolonu: 'cha.cha_tarihi'` kullanıyor. Süpürge sorgusu takma
          // adsız FROM yazdığı için `cha.` öneki "The multi-part identifier
          // could not be bound" hatası verirdi — süpürge her koşuda sessizce
          // (aslında özette gürültülü) başarısız olurdu.
          const tarihKol  = opts.tarihKolonu.includes('.')
            ? opts.tarihKolonu.slice(opts.tarihKolonu.lastIndexOf('.') + 1)
            : opts.tarihKolonu;
          const iptalKol  = opts.iptalKolonu.includes('.')
            ? opts.iptalKolonu.slice(opts.iptalKolonu.lastIndexOf('.') + 1)
            : opts.iptalKolonu;
          const semaCols  = await mikroKolonlar(anaTablo);
          const guidKolon = semaCols.find(c => /_Guid$/i.test(c));
          const semaSet = new Set(semaCols.map(c => c.toLowerCase()));
          if (!guidKolon) {
            supurgeHata = `${anaTablo}: GUID kolonu yok, iptal süpürgesi çalışamaz`;
          } else if (semaCols.length && !semaSet.has(iptalKol.toLowerCase())) {
            // CLAUDE.md: Mikro kolon adı TAHMİN ETME — şemada yoksa yüksek sesle
            // başarısız ol, "hiç iptal yok" gibi sessiz bir sonuç üretme.
            supurgeHata = `${anaTablo}.${iptalKol} şemada yok — iptal süpürgesi atlandı`;
          } else {
            // Aynı pencere (tarihKosulu) — sayfa sorgusuyla İKİ AYRI koşul üreticisi olmasın (hakem 7).
            const { ok: sOk, data: sData } = await sqlVeriOku({
              SQLSorgu: `SELECT ${guidKolon} FROM ${anaTablo} WHERE ISNULL(${iptalKol}, 0) <> 0 `
                + `AND ${tarihKosulu(tarihKol, ilkTarih, sonTarih)}`,
            }, { zamanAsimiMs: listeZamanAsimiMs() });
            const sr0 = ((sData as Record<string, unknown>)?.result as Record<string, unknown>[])?.[0];
            if (!sOk || !sr0 || sr0.IsError) {
              supurgeHata = String(sr0?.ErrorMessage || 'Mikro iptal sorgusu başarısız');
            } else {
              const iptalRows = (sr0.Data ?? sr0.data ?? []) as Record<string, unknown>[];
              // docId = GUID (yukarıdaki yazma ile AYNI türetim) — sapmaması şart.
              const ids = iptalRows.map(r => String(r[guidKolon] ?? '')).filter(Boolean);

              // SİLİNECEKLERİ TEK SORGUYLA BUL (satır başına `ref.get()` DEĞİL).
              // Bir mali yıl penceresinde binlerce iptal satırı olabiliyor;
              // her biri için ayrı SELECT, HTTP isteği içinde binlerce sıralı
              // gidiş-dönüş demekti ve tamamı ZATEN SİLİNMİŞ olsa bile her
              // import'ta tekrar koşuyordu (var-yok bilgisi ancak get() ile
              // öğreniliyordu). Tek sorgu hem var olanı hem sahipliği süzer;
              // etiketsiz (companyId'siz) eski kayıt yine eşleşir, yabancı
              // kiracınınki hiç dönmez.
              const silinecek: string[] = [];
              if (C.getPgPool()) {
                const PARCA = 1000;   // ANY($2) için makul parti boyu
                for (let i = 0; i < ids.length; i += PARCA) {
                  const { rows: bulunan } = await C.getPgPool().query(
                    `SELECT id FROM docs WHERE coll = $1 AND id = ANY($2::text[])
                       AND (data->>'companyId' = $3 OR NOT (data ? 'companyId'))`,
                    [opts.collection, ids.slice(i, i + PARCA), companyId],
                  );
                  for (const r of bulunan) silinecek.push(String((r as { id: string }).id));
                }
              } else {
                // Firestore yedek yolu (lokal dev): toplu sorgu yok, tek tek bak.
                for (const id of ids) {
                  const mevcut = await C.getAdminDb().collection(opts.collection).doc(id).get();
                  if (!mevcut.exists) continue;
                  const dc = ((mevcut.data() as Record<string, unknown> | undefined)?.companyId as string) || '';
                  if (dc && dc !== companyId) continue;
                  silinecek.push(id);
                }
              }
              let sBatch = C.getAdminDb().batch(); let sOps = 0;
              for (const id of silinecek) {
                sBatch.delete(C.getAdminDb().collection(opts.collection).doc(id)); supurulen++;
                if (++sOps >= 450) { await sBatch.commit(); sBatch = C.getAdminDb().batch(); sOps = 0; }
              }
              if (sOps > 0) await sBatch.commit();
            }
          }
        } catch (sErr) {
          supurgeHata = sErr instanceof Error ? sErr.message : String(sErr);
        }
      }

      // TERS SÜPÜRGE (opts.tersSupurge): yalnız bu pencerenin EKSİKSİZ sonucuyla (tavan yok, üst sınır yok, GUID'siz
      // satır yok) — aksi hâlde eksik sonuca bakıp kayıt silmek veri kaybıdır. Pencere dışındaki (daha eski) kayıt ve
      // tarihi okunamayan kayıt DOKUNULMAZ. Yalnız PG yolunda (toplu sorgu); lokal Firestore'da atlanır ve söylenir.
      let tersSupurulen = 0, tersSupurgeNotu: string | null = null;
      if (opts.tersSupurge) {
        if (tavanaCarpti || sonTarih !== null || guidsizSatir > 0) {
          tersSupurgeNotu = 'ters süpürge atlandı (sonuç eksiksiz değil)';
        } else if (allRows.length === 0) {
          // BOŞ sonuçla silme YAPILMAZ (inceleme 2026-09-25, PLAUSIBLE): mikroSql veri dizisi taşımayan bir yanıtı da
          // `rows: []` döndürür — "gerçekten sıfır iptal" ile "okunamadı" ayırt edilemez; yanlışlıkla tüm liste silinirdi.
          tersSupurgeNotu = 'ters süpürge atlandı (sonuç boş — Mikro okunamamış olabilir)';
        } else if (!C.getPgPool()) {
          tersSupurgeNotu = 'ters süpürge atlandı (PG yok)';
        } else {
          try {
            const guncel = new Set(allRows.map(r => { const k = findKey(r, /_Guid$/i); return k && r[k] ? String(r[k]) : ''; }).filter(Boolean));
            // KÜME SAĞLAMASI — eksik / kaymış sonuçla silme YAPILMAZ (bkz. SqlImportOpts.tersSupurge). Sayfalar bittikten SONRA tek,
            // sayfasız sorguyla Mikro'nun ANLIK GUID kümesi okunur ve sayfalardan toplanan kümeyle BİREBİR aynı olmalıdır. Yalnız
            // adet karşılaştırmak yetmez (inceleme 2026-10-02): iki sayfa arasında bir kayıt silinirse OFFSET kayar, bir geçerli
            // kayıt hiç okunmaz ama adet yine tutar (bir eksilme + bir atlama birbirini götürür) ve o geçerli kayıt silinirdi.
            const guidKolon = allRows.map(r => findKey(r, /_Guid$/i)).find((k): k is string => !!k);
            if (!guidKolon || !sqlTanimlayici(guidKolon)) throw new Error('GUID kolonu belirlenemedi');
            const kume = await mikroSql(`SELECT ${opts.tablo.trim().includes(' ') ? `${opts.tablo.trim().split(/\s+/)[1]}.` : ''}${guidKolon} AS guid FROM ${opts.tablo}${where}`, { zamanAsimiMs: listeZamanAsimiMs() });
            if (kume.hata || !kume.rows.length) throw new Error(`Mikro'nun anlık kümesi okunamadı${kume.hata ? `: ${kume.hata}` : ''}`);
            const anlik = new Set(kume.rows.map(r => (r.guid ? String(r.guid) : '')).filter(Boolean));
            if (anlik.size !== guncel.size || [...guncel].some(g => !anlik.has(g))) {
              throw new Error(`Mikro'daki küme okunanla aynı değil (Mikro ${anlik.size}, okunan ${guncel.size}) — sonuç eksik/kaymış olabilir, silme yapılmadı`);
            }
            const tarihAlani = opts.tarihKolonu
              ? opts.tarihKolonu.slice(opts.tarihKolonu.lastIndexOf('.') + 1)
              : null;
            const { rows: mevcut } = await C.getPgPool().query(
              `SELECT id, data FROM docs WHERE coll = $1 AND data->>'companyId' = $2`, [opts.collection, companyId]);
            // İki geçiş: önce silinecekler ve pencere içindeki toplam sayılır. SİLME TAVANI (inceleme 2026-10-02): küme sağlaması
            // okunanın KENDİ kaynağıyla tutarlılığını ölçer, Cetpa'daki kümeyle ilişkisini değil — Mikro bağlantısı başka firmaya /
            // eksik veritabanına dönerse sağlama geçer ve kiracının TÜM kopyaları tek koşuda silinirdi. Olağan durumda silinen bir
            // avuç kayıttır; 20'den fazla VE pencere içindekilerin %10'undan fazlası silinecekse hiçbiri silinmez, yüksek sesle yazılır.
            const silinecek: string[] = []; let pencerede = 0;
            for (const r of mevcut as Array<{ id: string; data: Record<string, unknown> }>) {
              if (tarihAlani) {
                const tarih = r.data?.[tarihAlani];
                if (typeof tarih !== 'string' || tarih.slice(0, 10) < ilkTarih.slice(0, 10)) continue;   // pencere dışı / okunamıyor
              }
              pencerede++;
              if (!guncel.has(String(r.id))) silinecek.push(String(r.id));
            }
            if (silinecek.length > 20 && silinecek.length > pencerede * 0.10) {
              throw new Error(`${silinecek.length} / ${pencerede} kayıt silinecekti — OLAĞANDIŞI (Mikro bağlantısı başka firmaya mı bakıyor?), hiçbiri silinmedi; elle doğrulayın`);
            }
            let tBatch = C.getAdminDb().batch(); let tOps = 0;
            for (const id of silinecek) {
              tBatch.delete(C.getAdminDb().collection(opts.collection).doc(id)); tersSupurulen++;
              if (++tOps >= 450) { await tBatch.commit(); tBatch = C.getAdminDb().batch(); tOps = 0; }
            }
            if (tOps > 0) await tBatch.commit();
          } catch (tErr) {
            tersSupurgeNotu = `ters süpürge atlandı: ${tErr instanceof Error ? tErr.message : String(tErr)}`;
          }
        }
      }

      const duration = Date.now() - t0;
      const ozet = `${total} kayıt${tavanaCarpti ? ' — SAYFA TAVANINA ÇARPTI, veri eksik' : ''}` +
        `${dusenKolonlar.length ? ` — şemada olmayan kolonlar atlandı: ${dusenKolonlar.join(', ')}` : ''}` +
        `${uretNotlari.length ? ` — ${uretNotlari.join('; ')}` : ''}` +
        `${siralama !== opts.siralama ? ` — sıralama kolonu '${opts.siralama}' bulunamadı, '${siralama}' kullanıldı` : ''}` +
        `${postNote ? ` — ${postNote}` : ''}` +
        `${supurulen ? ` — ${supurulen} iptal edilmiş kayıt silindi` : ''}` +
        `${supurgeHata ? ` — ⚠ iptal süpürgesi başarısız: ${supurgeHata}` : ''}` +
        (guidsizSatir
          ? ` — ⚠ ${guidsizSatir} satırda GUID yok: bu satırlar her çalıştırmada MÜKERRER kayıt oluşturur`
            + `${guidsizSatir === total ? ' (TÜM satırlar — tabloda GUID kolonu yok, import tekrarlanmamalı)' : ''}`
          : '')
        + (tersSupurulen > 0
          // Tanım kendi nedenini verdiyse o (FH8); yoksa: geçerli kayıt listesinde (iptalKolonu'lu tanım) "sonuçta yok" = Mikro'dan
          // silinmiş / fatura koşulundan çıkmış.
          ? (opts.tersSupurgeNedeni
            ? ` — ${tersSupurulen} ${opts.tersSupurgeNedeni}`
            : opts.iptalKolonu
              ? ` — ${tersSupurulen} kayıt Mikro'da artık yok (silinmiş ya da koşuldan çıkmış), kaldırıldı`
              : ` — ${tersSupurulen} kayıt artık sonuçta yok (iptali geri alındı / silindi), kaldırıldı`)
          : '')
        + (tersSupurgeNotu ? ` — ${tersSupurgeNotu}` : '');
      // Senkronizasyon Geçmişi bu koleksiyonu okur — import'lar 2026-07-31'e
      // kadar buraya HİÇ yazmıyordu, panel bu yüzden boş görünüyordu.
      await C.writeSyncLog(`SQL:${opts.tablo}`, opts.collection, ozet, true, null, null, duration, actor, ...syncLogKiraci);
      await C.writeAuditLog(actor, opts.label, `${ozet} (SQL: ${opts.tablo})`, ...(sistemKiraci ? [undefined, sistemKiraci] : []));
      // İş kartı (HTTP yolu) da üretici notlarını görsün (şema okunamadı / kolon yok) — yalnız syncLog'da kalmasın.
      return { ok: true, total, note: [...uretNotlari, postNote].filter(Boolean).join(' — ') || null, truncated: tavanaCarpti, duration, guidsizSatir, supurgeEksik: supurgeHata !== null || tersSupurgeNotu !== null };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error(`[sqlImport ${opts.tablo}]`, msg);
      await C.writeSyncLog(`SQL:${opts.tablo}`, opts.collection, opts.label, false, null, msg, Date.now() - t0, actor, ...syncLogKiraci);
      return { ok: false, error: `${opts.label} başarısız.`, duration: Date.now() - t0 };
    }
  }
  /** SqlVeriOkuV2 tabanlı liste import — V17'de karşılığı OLMAYAN liste
   *  metotlarının yerine geçer.
   *
   *  Neden: `SiparisListesiV2`, `FaturaListesiV2`, `StokHareketListesiV2`,
   *  `BankaListesiV2`, `KasaListesiV2`, `OdemePlanListesiV2`, `BarkodListesiV2`
   *  Mikro Jump V17'de YOK (Postman koleksiyonu + OpenAPI spec, ikisi de).
   *
   *  `SELECT *` kullanılıyor: kolon adlarını önceden bilmeye gerek yok.
   *  Sayfalama SQL Server'ın OFFSET/FETCH'i ile (ORDER BY zorunlu).
   *
   *  GÜVENLİK: tablo/sıralama adı sabit (kod içinde), tarih sqlTarih ile KATI
   *  doğrulanır. İstemciden gelen hiçbir string doğrudan sorguya girmez.
   */
  const SQL_IMPORT_TANIMLARI: SqlImportOpts[] = [];
  function makeMikroSqlImport(opts: SqlImportOpts) {
    SQL_IMPORT_TANIMLARI.push(opts);   // cron da aynı tanımları kullanır
    if (!opts.route) return;
    // İş adı KAYIT KAPSAMINDA, rota başına 1 kez (kapı yaması 5): `route?: string` daraltması nested
    // async handler'a TAŞINMAZ (handler içinde TS2345 string | undefined — tsc ile ÖLÇÜLDÜ) ve `!` /
    // `?? ''` kural dışı. Yan etki İSTENEN: bilinmeyen önek boot'ta throw = fail-fast (12 tanımın hepsi
    // /api/mikro/import/<slug>). 'mikroImport-<slug>' — src/lib/mikroIsAdi.ts TEK sözlük.
    const isAdi = mikroIsAdi(opts.route);
    // MFA + ROL KAPISI (2026-08-25 denetimi): bu fabrika 12 import ucu kaydeder
    // (siparis, fatura-listesi, cari-hareket, stok-hareket, banka, kasa,
    // odeme-plan, depo, barkod, fiyat, demirbas, maliyet-merkezi) ve UCUNDE de
    // yalnizca `requireAuth` vardi. Iki ayri bosluk:
    //   1) MFA yok — kardes Mikro uclarinin (stok/kaydet, cari/kaydet,
    //      ebelge/earsiv-iptal) hepsinde requireMfaVerified var; burada atlanmis.
    //   2) ROL yok — B2B/Dealer rolu bile toplu import tetikleyebiliyordu.
    //      `opts.collection` hedef koleksiyondur, dolayisiyla yetki o
    //      koleksiyonun YAZMA kuralindan turetilir; ayri bir liste tutulmaz.
    // Hiz siniri (mikroLimiter) rota zincirine BILEREK eklenmedi; yine de '/api/mikro/import' ONEKIYLE uygulanir
    // (server.ts) - bu yorum eskiden "uygulanmiyor" diyordu, yanlisti. "Tumunu Cek" 24 istek atar; kimlikli tavan
    // (60 / 5 dk, kullanici basina) iki tam kosuyu kaldirir.
    app.post(opts.route, C.requireAuth, C.requireMfaVerified,
             C.requireCollectionAccess(opts.collection, 'write'),
             async (req: Request, res: Response) => {
      if (!(await getMikroCreds())) return res.status(503).json({ success: false, notConfigured: true });
      // ARKA PLAN İŞİ (2026-09-24): eski kod SQL import çekirdeğini `await` ile isteğin içinde bitiriyor, tek bayt
      // dönmüyordu → IIS/ARR 502 (teşhis, CONFIRMED). req YALNIZ burada okunur (yanıt ÖNCESİ).
      const companyId = await C.reqCompanyId(req);
      const actor = C.reqActor(req);
      const ilk = sqlTarih(req.body?.ilkTarih, '2020-01-01');
      const son = ustSinir(req.body?.sonTarih);   // yoksa null = üst sınır yok (tarihKosulu gerekçesi)
      const sonuc = await arkaPlanIsiBaslat(arkaPlanDep(), {
        isAdi, companyId, actor,
        // kendiYazar: mikroSqlImportCalistir syncLog/audit'i KENDİSİ yazar (cron paritesi) — helper çift satır atmaz.
        senkronKaydi: { operation: `SQL:${opts.tablo}`, entityType: opts.collection, kendiYazar: true },
        // yaziciAdi YOK: bugün bu uçlarda bakım kilidi yok (parite; açık soru 5).
        calistir: async (ilerle) => {
          // `...a`: S5'in verdiği HER alan (sayfa, satir, sonSayfaMs — K-A) OLDUĞU GİBİ jobs'a geçer;
          // sarmalayıcı alan adı SAYMAZ (eski `({ sayfa, satir }) => …` imzası yeni alanı sessizce
          // DÜŞÜRÜRDÜ — kapı:4). processed = satir: istemci çubuğu okur; total koşarken BİLİNMİYOR →
          // YAZILMAZ (belirsiz çubuk, K-J).
          const s = await mikroSqlImportCalistir(opts, companyId, ilk, son, actor, a => ilerle({ ...a, processed: a.satir }));
          if (!s.ok) {
            // Başarısız koşu SAYILMADI: total/truncated/guidsizSatir YAZILMAZ (yazılmayan = bilinmiyor —
            // istemci `total?`; eski yanıt `?? 0`, ara sürüm `total: 0` yazıyordu → kart '500/0 işlendi').
            // Koşu sırasında yazılan processed/satir/sayfa dokümanda KALIR (gerçekten yazılan satırlar).
            // Mikro reddi zaten HTTP 200 sınıfıydı; hata artık 502 yerine jobs/<isAdi>.error'da.
            return { jobAlanlari: { tablo: opts.tablo }, ozet: s.error, basarili: false, hata: s.error };
          }
          return {
            jobAlanlari: {
              total: s.total, note: s.note, tablo: opts.tablo,
              guidsizSatir: s.guidsizSatir,   // başarıda HER ZAMAN sayılır (0 = gerçek sayım)
              truncated: s.truncated, ...(s.truncated ? { limit: 40 * 500 } : {}),
            },
            ozet: `${s.total} kayıt`, basarili: true, hata: null,
          };
        },
      });
      return arkaPlanYaniti(res, sonuc);
    });
  }
  function makeMikroListImport(opts: {
    route:       string;
    method:      string;                          // Mikro API method adı
    collection:  string;                          // hedef Firestore koleksiyonu
    label:       string;                          // audit log etiketi
    extraBody?:  Record<string, unknown>;         // method'a özel ek parametreler
    postProcess?: (rows: Record<string, unknown>[], companyId: string) => Promise<string | null>;
  }) {
    // Rol kapısı (2026-10-10): bu fabrikanın ÇAĞIRANI YOK (ölü kod); çağrıldığı gün MFA'sız ve rolsüz bir import ucu doğmasın
    // diye zinciri `makeMikroSqlImport` ile aynı.
    app.post(opts.route, C.requireAuth, C.requireMfaVerified, C.requireCollectionAccess(opts.collection, 'write'), async (req: Request, res: Response) => {
      if (!(await getMikroCreds())) return res.status(503).json({ success: false, notConfigured: true });
      if (!C.getAdminDb()) return res.status(503).json({ success: false, error: 'Firebase Admin başlatılamadı.' });
      // Kullanıcının uid'i DEĞİL, ait olduğu firmanın id'si (bkz. writeAuditLog
      // aynı hatası, 2026-07-30). Çalışanın çektiği kayıtlar firmanın değil
      // çalışanın id'siyle damgalanıyordu.
      const companyId = await C.reqCompanyId(req);
      const t0 = Date.now();
      const PAGE_SIZE = 500;
      let index = 0, hasMore = true, total = 0;
      const allRows: Record<string, unknown>[] = [];

      try {
        while (hasMore) {
          const { ok, data } = await mikroPost(opts.method, {
            Size: String(PAGE_SIZE), Index: index, ...(opts.extraBody ?? {}),
          });
          if (!ok) break;
          const r0 = ((data as Record<string, unknown>)?.result as Record<string, unknown>[])?.[0];
          if (r0?.IsError) {
            return res.status(502).json({ success: false, error: (r0.ErrorMessage as string) || `${opts.method} hatası` });
          }
          const rows = mikroSatirlar(data);
          if (rows.length === 0) break;

          let batch = C.getAdminDb().batch();
          let ops = 0;
          for (const row of rows) {
            const guidKey = findKey(row, /_Guid$/i);
            const docId = guidKey && row[guidKey]
              ? String(row[guidKey])
              : C.getAdminDb().collection(opts.collection).doc().id;
            batch.set(C.getAdminDb().collection(opts.collection).doc(docId), {
              ...row,
              companyId,
              source:    'mikro_import',
              syncedAt:  pgServerTimestamp(),
            }, { merge: true });
            if (++ops >= 450) { await batch.commit(); batch = C.getAdminDb().batch(); ops = 0; }
          }
          if (ops > 0) await batch.commit();

          allRows.push(...rows);
          total += rows.length;
          hasMore = rows.length === PAGE_SIZE;
          index += 1; // Mikro Index = sayfa numarası
        }

        let postNote: string | null = null;
        if (opts.postProcess && allRows.length > 0) {
          postNote = await opts.postProcess(allRows, companyId);
        }

        const duration = Date.now() - t0;
        await C.writeAuditLog(C.reqActor(req), opts.label, `${total} kayıt çekildi${postNote ? ` — ${postNote}` : ''}`);
        res.json({ success: true, total, note: postNote, duration });
      } catch (err) {
        res.status(500).json({ success: false, error: err instanceof Error ? err.message : String(err) });
      }
    });
  }
  // ── V17'de metodu OLMAYAN listeler: SqlVeriOkuV2 üzerinden ────────────────
  // Tablo adları müşterinin veritabanından INFORMATION_SCHEMA ile doğrulandı
  // (2026-07-30) — tahmin değil.

  // 1. Siparişler → mikroSiparisler   (eski: SiparisListesiV2, V17'de YOK)
  makeMikroSqlImport({
    route: '/api/mikro/import/siparis', tablo: 'SIPARISLER', siralama: 'sip_Guid',
    collection: 'mikroSiparisler', label: 'Mikro Sipariş Listesi',
    tarihKolonu: 'sip_tarih',
  });
  // 2. Faturalar → mikroFaturalar     (eski: FaturaListesiV2, V17'de YOK)
  //
  // Fatura BAŞLIĞI = CARI_HESAP_HAREKETLERI, cha_evrak_tip 63.
  // KDV SATIRLARDA (STOK_HAREKETLERI) — satırlar fatura bazında toplanıp başlığa JOIN'leniyor.
  // MATRAH (2026-09-28 ölçüldü, şartname faz3-2n-specs/matrah-2026-09-28): eskiden `SUM(sth_tutar)` yazılıyordu ama sth_tutar
  // BRÜT → iskontolu faturada matrah iskonto kadar şişikti (Mizan 600/153, KDV kırılımı, 617, Gelir/Gider, Faturalar). Başlık
  // matrahı taşır: cha_aratoplam (BRÜT) − Σcha_ft_iskonto (= Σ satır iskontosu) → 693/700 fatura + satırsız + aynı numaralı iki
  // başlık (giden 246 — satır JOIN'i ikisine de matrah/KDV'yi ÇİFT yazıyordu) + tevkifat doğru. SELECT/JOIN metni tek üreticide:
  // src/server/mikro/faturaListesiSorgusu.ts (şema → kolon aileleri; önizleme `matrah-tani?onizleme=1` aynı metni gerçek motorda sınar).
  //
  // Birleştirme anahtarı canlıda DOĞRULANDI (2026-08-01):
  //   sth_evraktip = 4 (satış faturası satırı), sth_evrakno_sira = cha_evrakno_sira
  //   Fatura 321: başlık 21.600 = satır 18.000 (matrah) + 3.600 (KDV) ✓
  //   Fatura 322: başlık 13.062 = 10.885 + 2.177 ✓
  // Seri bu kurulumda boş; yine de anahtara dahil (başka kurulumda dolu olabilir).
  //
  // vergiPntr İNDEKStir, yüzde değil — vergiOraniCoz ile çevrilir (bkz. o fonksiyon).
  makeMikroSqlImport({
    route: '/api/mikro/import/fatura-listesi',
    tablo: 'CARI_HESAP_HAREKETLERI cha',
    // Seçim + JOIN şemadan üretilir (secimUret): başlık matrahı (aratoplam − Σft iskonto), satır KDV'si, karma KDV tespiti
    // (oranSayisi — 2026-08-17; CAST ÖNCE ISNULL SONRA: tinyint taşması tüm importu öldürüyordu, 2026-08-18), yön eşleşmeli
    // satır JOIN'i (satış ve alış aynı evrak numarasını kullanabiliyor), iptal satırı süzgeci. Şema OKUNAMADIYSA matrah/KDV hiç
    // seçilmez → merge önceki değerleri korur (yanlış/brüt değer doğru değerin üstüne yazılmaz). NULL yedek yok: bilinmeyen
    // matrah/KDV NULL iner, mapMikroFatura NaN (= bilinmiyor) yapar — ekranda '—' + sayaç (Faz 3 2/n, 2026-09-18 kuralı korunur).
    secimUret: async (sema) => {
      const q = faturaListesiSorgusu({ ana: await sema('CARI_HESAP_HAREKETLERI'), satir: await sema('STOK_HAREKETLERI') });
      return { secim: q.secim, fromEk: q.fromEk, notlar: q.notlar };
    },
    siralama: 'cha.cha_Guid',
    collection: 'mikroFaturalar', label: 'Mikro Fatura Listesi',
    tarihKolonu: 'cha.cha_tarihi',
    // ALIŞ FATURALARI 63'TE DEĞİL (2026-08-01 keşfi):
    //   SATIŞ  = cha_evrak_tip 63
    //   ALIŞ   = cha_evrak_tip 0, cha_cinsi 6
    //
    // Satır eşleşmesi doğrulandı: fatura 378 başlık 155.088 = satır 129.240
    // matrah + 25.848 KDV ✓ · fatura 380: 36.000 = 30.000 + 6.000 ✓
    //
    // ⚠️ AÇIK BULGU — cha_cinsi=6 filtresi HENÜZ CİRO OLARAK DOĞRULANMADI.
    // Kullanıcının Mikro portal raporuyla (01.01.2026–01.08.2026) tie-out:
    //   portal GELEN 220 belge 13.907.047 ₺ · GİDEN 188 belge 9.360.355 ₺
    // Benim cinsi=6 üzerinden verdiğim 269 belge / 132.737.531 ₺ belge başına
    // 493k ortalama demek; portal ortalaması 63k. 8 kat fark filtreyle de
    // açıklanamaz, tarih kapsamıyla da (bkz. aşağı).
    //
    // Hatanın kökü: bu rakamları ürettiğim keşif sorgularının HİÇBİRİNDE tarih
    // filtresi yoktu — tüm tabloyu tarıyorlardı. Giden raporda 2026 evrak sıra
    // aralığı 120→321 (202 belge) iken benim "320 satış" rakamım önceki yılları
    // da kapsıyor. Yıl bazlı doğrulama sorguları sema-kesif'e eklendi
    // (y2026_satisOzet / y2026_alisCinsDagilimi / y2026_cinsi6Ornek).
    // O çıktı portal raporuna oturmadan bu filtreden ciro rakamı SUNULMAYACAK.
    //
    // Not: import'un kendisi zaten tarih aralığıyla çalışıyor (tarihKolonu),
    // yani listelenen faturalar doğru; şüpheli olan yalnız cinsi=6 kapsamı.
    // ISNULL(cha.cha_iptal,0)=0: iptal edilmiş faturalar da geçerli fatura
    // olarak iniyordu (2026-08-22 denetim bulgusu C17) — KDV/Ba-Bs/ciro
    // rakamları iptal edilen her fatura kadar şişiyordu.
    ekKosul: `${FATURA_EVRAK_KOSULU} AND ISNULL(cha.cha_iptal, 0) = 0`,
    iptalKolonu: 'cha_iptal',
    // Mikro'dan SİLİNEN fatura (ölçüm 2026-10-02: satış 325) iptal süpürgesine görünmez → ters süpürge kaldırır (sayım sağlamalı).
    tersSupurge: true,
    // K-B eki (orkestratör onaylı 2026-09-24): aynı tablonun (CARI_HESAP_HAREKETLERI, ölçüldü 1.594
    // satır) alt kümesi ≤ 1.594 → her gece TAM; geriye tarihli fatura da 90 günde düşmesin.
    gecePenceresi: 'tam',
    postProcess: async (rows) => {
      // Şema okunamadığı koşuda seçim matrah/KDV İÇERMEZ (secimUret E2) — sayaçlar "BİLİNMİYOR" dememeli (değerler korunuyor).
      if (!rows.some(r => 'kdvTutari' in r)) return 'matrah/KDV bu koşuda seçilmedi (şema okunamadı) — önceki değerler korunuyor';
      // Tanilama sayaci: `Number(r.kdvTutari ?? 0) > 0` hem NULL'u hem mesru ₺0'i "eslesmedi"
      // sayiyordu ve ikisini AYIRT EDEMIYORDU. `bilinenSayi` ile uc kova ayrilir: KDV'si okunan
      // (0 dahil), KDV'si 0 OLAN, KDV'si hic okunamayan (NULL -> istemcide NaN).
      const bilinen  = rows.filter(r => bilinenSayi(r.kdvTutari)).length;
      const sifir    = rows.filter(r => bilinenSayi(r.kdvTutari) && Number(r.kdvTutari) === 0).length;
      const okunmaz  = rows.length - bilinen;
      const saglama = faturaListesiSaglamasi(rows);
      return `${bilinen}/${rows.length} faturada KDV okundu` +
             (sifir > 0 ? ` (${sifir}'i ₺0)` : '') +
             (okunmaz > 0 ? ` · ${okunmaz} faturada KDV BİLİNMİYOR` : '') +
             (saglama ? ` · ${saglama}` : '');
    },
  });
  // 2a. İPTAL EDİLEN faturalar → mikroIptalFaturalar (2026-09-25 kullanıcı isteği: "iptal faturaları da iptal olarak
  // görünsün ama başka bir hesaplamaya dahil olmasın (iptal edilen faturalar olarak ve iptal iade sayfasında
  // görünebilir)"). Fatura-listesi iptalleri importta ELER ve süpürgeyle SİLER (C17) — orada kalmaları KDV/ciro'yu
  // şişirirdi. Burada AYRI koleksiyon: hiçbir hesap onu okumaz, yalnız İptal & İade listesi.
  //   • Evrak koşulu fatura-listesiyle AYNI sabit; `cha_iptal` kodda zaten ISNULL ile kullanılıyor (tahmin değil).
  //   • `iptalKolonu` VERİLMEZ: iptal süpürgesi `<> 0` GUID'leri siler — bu koleksiyonda KENDİ yazdığını silerdi.
  //   • Mikro'da iptal GERİ ALINIRSA kayıt `tersSupurge` ile kalkar (yalnız eksiksiz, üst sınırsız, tavansız koşuda).
  //   • Satış ve alış birlikte (yön `cha_tip`; ekran yön sütunu basar).
  makeMikroSqlImport({
    route: '/api/mikro/import/iptal-faturalar',
    tablo: 'CARI_HESAP_HAREKETLERI cha',
    secim: 'cha.*',
    siralama: 'cha.cha_Guid',
    collection: 'mikroIptalFaturalar', label: 'Mikro İptal Edilen Faturalar',
    tarihKolonu: 'cha.cha_tarihi',
    ekKosul: `${FATURA_EVRAK_KOSULU} AND ISNULL(cha.cha_iptal, 0) <> 0`,
    gecePenceresi: 'tam',
    tersSupurge: true,
  });
  // 2b. TÜM cari hareketler → mikroCariHareketler
  //
  // fatura-listesi YALNIZ fatura hareketlerini çeker (cha_evrak_tip 63 / cinsi 6).
  // Fatura-OLMAYAN hareketi olan cariler (7 MEHMET: sadece masraf; A BALIK) Cari
  // Ekstre'de BOŞ görünüyordu — cariBalances'ta bakiye var ama gösterilecek fatura
  // yok. Bu import evrak_tip filtresiz TÜM CARI_HESAP_HAREKETLERI'ni (fatura +
  // masraf + dekont + tahsilat + virman) çeker; Cari Ekstre bunu okur.
  //
  // Sıralama cha_tarihi DESC + cha_Guid (benzersiz tiebreak): OFFSET/FETCH sayfalama
  // deterministik kalır VE 20k tavanına çarparsa en ESKİ hareketler düşer (en az
  // ilgili olan). Bakiye = SUM(cha_tip=0 ? +meblag : -meblag) — eksi = Cetpa borçlu.
  // Yürüyen bakiye/etiket (hareketTipi) istemcide cha_evrak_tip'ten türetilir.
  makeMikroSqlImport({
    route: '/api/mikro/import/cari-hareket',
    tablo: 'CARI_HESAP_HAREKETLERI',
    // Kolon adları çalışma anında şemaya karşı süzülür (secimKolonlari) — Mikro
    // kurulumunda olmayan bir ad artık import'u öldürmez, yalnız o alan gelmez.
    // cha_ettn (e-belge GİB kimliği) bu kurulumda YOK; listede kalması zararsız,
    // başka kurulumda varsa otomatik gelir.
    secimKolonlari: ['cha_Guid', 'cha_evrakno_seri', 'cha_evrakno_sira', 'cha_tarihi',
                     'cha_tip', 'cha_cinsi', 'cha_evrak_tip', 'cha_kod', 'cha_aciklama',
                     'cha_meblag', 'cha_aratoplam', 'cha_ebelge_turu', 'cha_belge_no',
                     'cha_kasa_hizkod', 'cha_kasa_hizmet', 'cha_ettn', 'cha_uuid',
                     // Vade: Tahsilat bu alanı okumaz; vade belge tarihi + 30 gün sayılır (utils/muhasebe/mikroAcikAlacak).
                     'cha_vade_tarihi',
                     // Ödeme durumu hesabı (utils/muhasebe/faturaOdemeDurumu) cari hesabı olmayan ve dövizli satırı bunlardan tanır.
                     'cha_cari_cins', 'cha_d_cins',
                     // Masraf faturasının KDV'si (KDV sekmesi); `meblağ − matrah` ile türetilmez, fark özel iletişim vergisi de olabilir.
                     'cha_kdv_toplam',
                     // Fatura altı iskonto tutarları (matrah 2026-09-29): Cari Ekstre'nin fatura detayı matrahı
                     // lib/faturaMatrahi.baslikMatrahi ile cha_aratoplam (BRÜT) − Σcha_ft_iskonto olarak türetir.
                     ...Array.from({ length: 6 }, (_, i) => `cha_ft_iskonto${i + 1}`)],
    siralama: 'cha_tarihi DESC, cha_Guid',
    // ISNULL: cha_iptal NULL olan satir (or. API ile yazilan LUCA dekontlari) SESSIZCE
    // elenmesin — kardes sorgular (1530, 1791, 4337) ve denetim C16 ile ayni kural. 2026-09-24.
    ekKosul: 'ISNULL(cha_iptal, 0) = 0',
    iptalKolonu: 'cha_iptal',
    tarihKolonu: 'cha_tarihi',
    // ÖLÇÜLDÜ 2026-09-24: CARI_HESAP_HAREKETLERI toplam 1.594 satır (LUCA 572) = 4 sayfa; 90 gün
    // penceresi `cha_tarihi`'ye baktığı için GERİYE TARİHLİ dekontu (Hesap Açılış Fişi, 2025) HİÇ
    // getirmiyordu — ödemeler müşteri ekranına gelmiyordu (teşhis kök neden c). Her gece TAM.
    gecePenceresi: 'tam',
    // Mikro'dan FİZİKSEL silinen hareket (şartname «Mikro bağlantı A» A9, 2026-11-05; canlı Cetpa 1.699 / Mikro 1.695) iptal
    // süpürgesine görünmez (yalnız `<> 0` GUID'leri görür) ve Cari Ekstre / Tahsilat'ta sonsuza dek sayılırdı. Koleksiyon SAF
    // ayna: tek yazıcı bu import (`grep -rn mikroCariHareketler src`). `ekKosul` yalnız ana tabloya başvurur (takma adsız),
    // küme sorgusu `fromEk`'siz güvenle koşar. Koruma tanımın ortak gövdesindedir (SqlImportOpts.tersSupurge): eksik / tavanlı /
    // üst sınırlı / GUID'siz / boş sonuçta, küme uyuşmazlığında ve silme tavanında HİÇBİR şey silinmez; `cha_tarihi` taşımayan
    // ya da pencere dışı belge aday değildir.
    tersSupurge: true,
    collection: 'mikroCariHareketler', label: 'Mikro Cari Hareketleri',
    postProcess: async (rows) => {
      // PG aynası (off-server yedek + raporlama). Fatura import'uyla aynı tablo.
      await mirrorMikroInsert('mikro_cari_hesap_hareketleri',
        rows.map(r => ({ ...r, __kaynak: 'cari_hareket_import' })), CHA_COLS);
      // Yönü okunamayan hareket borç SAYILMAZ (eski `?? 0`): tek kaynak server/mikro/eBelge.cariHareketYonOzeti.
      return cariHareketYonOzeti(rows);
    },
  });
  // 3. Stok hareketleri → inventoryMovements  (eski: StokHareketListesiV2, V17'de YOK)
  makeMikroSqlImport({
    route: '/api/mikro/import/stok-hareket', tablo: 'STOK_HAREKETLERI', siralama: 'sth_Guid',
    // İptal edilmiş stok hareketleri de iniyordu (C17): stok miktarı ve
    // hareket dökümü iptal edilen her irsaliye/fatura kadar sapıyordu.
    // Diğer STOK_HAREKETLERI sorguları zaten ISNULL(sth_iptal,0)=0 kullanıyor.
    ekKosul: 'ISNULL(sth_iptal, 0) = 0',
    iptalKolonu: 'sth_iptal',
    collection: 'inventoryMovements', label: 'Mikro Stok Hareketleri',
    tarihKolonu: 'sth_tarih',
    postProcess: async (rows) => {
      const sample = rows[0];
      const skuKey = findKey(sample, /st[ho]_?stok_?kod|sto_kod|stok_kod/i);
      const qtyKey = findKey(sample, /miktar/i);
      return `alanlar: sku=${skuKey ?? '?'}, miktar=${qtyKey ?? '?'}`;
    },
  });
  /** Kiracı anlık görüntüsünden BU kiracının (ve etiketsiz eski) belge id'leri: CLAUDE.md deseni, yabancı kiracı atlanır.
   *  `tenantSnap` üretimde zaten süzer; burada çağıran tarafta da süzülür (iki katman, «var olan» kararı yabancı belgeye kaymasın). */
  const bizimBelgeIdleri = (snap: { docs: Array<{ id: string; data: () => Record<string, unknown> }> }, companyId: string): string[] =>
    snap.docs.filter(d => { const dc = (d.data().companyId as string | undefined) || ''; return !dc || dc === companyId; }).map(d => String(d.id));
  /** Banka / kasa belgesinin `mikroKod` alanı: Mikro hesap kodu metin ya da sonlu sayıysa kırpılmış metin; boş / bilinmiyorsa alan
   *  HİÇ yazılmaz (merge önceki değere dokunmaz). Büyük / küçük harf değişmez (kod eşleşmesi birebir). */
  const mikroKodAlani = (ham: unknown): { mikroKod?: string } => {
    const metin = typeof ham === 'string' ? ham.trim() : typeof ham === 'number' && Number.isFinite(ham) ? String(ham) : '';
    return metin ? { mikroKod: metin } : {};
  };
  // 4. Bankalar → mikroBankalar (ham) + bankAccounts (temiz)
  //
  // ⚠️ 2026-08-01 DÜZELTMESİ: ham ban_* satırları DOĞRUDAN `bankAccounts`a
  // yazılıyordu. O koleksiyon tipli bir UI koleksiyonu ve ekran
  // `acc.balance.toLocaleString()` diyor — ham satırda `balance` alanı YOK,
  // dolayısıyla Muhasebe modülü komple çöküyordu
  // ("Cannot read properties of undefined (reading 'toLocaleString')").
  // Aynı hatayı DEPOLAR'da fark edip ayırmıştım, banka/kasa'yı atlamışım.
  makeMikroSqlImport({
    route: '/api/mikro/import/banka', tablo: 'BANKALAR', siralama: 'ban_Guid',
    collection: 'mikroBankalar', label: 'Mikro Banka Listesi',
    postProcess: async (rows, companyId) => {
      if (!C.getAdminDb()) return null;
      // Var olan hesaplar BİR KEZ okunur (demirbaş deseni): çözücü aynı id'lerden kurulur (ikinci okuma yok) ve bakiye
      // kararı bunlara bakar (aşağıda). Yabancı kiracının belgesi «var olan» SAYILMAZ (etiketsiz eski kayıt sayılır).
      const bankaSnap = await C.tenantSnap('bankAccounts', companyId);
      const mevcutBankaIdleri = new Set(bizimBelgeIdleri(bankaSnap, companyId));
      const bankaId = C.mikroIdCozucuIds(mevcutBankaIdleri, companyId);
      // Alan adları çalışma anında bulunur — tahmin yok, bulunamazsa bildirilir.
      // Ad ve hesap numarası TAM sütun adıyla seçilir (BA1 / BA2), gevşek yedek YOK: `ban_.*ad` «vade» içindeki «ad» ile
      // `ban_vade_fark_yuzde` sütununu banka adı, `iban` deseni de IBAN sütununu hesap numarası sanıyordu. IBAN `accountNo`'ya yazılmaz.
      const ornek = rows[0];
      const adKey  = findKey(ornek, /^ban_(ismi|isim|adi|ad)$/i);
      const noKey  = findKey(ornek, /ban_no$/i) ?? findKey(ornek, /ban_kod/i);
      const hspKey = findKey(ornek, /^ban_(hesapno|hesap_no)$/i);
      if (!adKey) return `banka adı alanı bulunamadı — bankAccounts'a yazılmadı`;
      let batch = C.getAdminDb().batch(); let ops = 0, n = 0, kimliksiz = 0;
      const yazilanIdler = new Set<string>();
      for (const r of rows) {
        const guidKey = findKey(r, /_Guid$/i);
        const id = guidKey && r[guidKey] ? String(r[guidKey]) : null;
        if (!id) { kimliksiz++; continue; }
        const belgeId = bankaId(id);
        yazilanIdler.add(belgeId);
        batch.set(C.getAdminDb().collection('bankAccounts').doc(belgeId), {
          companyId,
          bankName:      String(r[adKey] ?? '').trim() || `Banka ${noKey ? r[noKey] : ''}`.trim(),
          // Bakiye Mikro'nun banka TANIMINDA YOK (hareketlerdedir). Eski `balance: 0` her gece «bakiye sıfır» yazıyordu ve
          // `merge: true` elle girilen bakiyeyi de ertesi gece 0'a eziyordu; 0 bilinen sayı sayıldığı için «tutarsız» notu da
          // çıkmıyordu (şartname «Mikro bağlantı A» A5, 2026-11-05). Var olan belgede kullanıcının girdiği alanlara (bakiye, döviz,
          // hesap türü, hesap sahibi) DOKUNULMAZ: anahtar hiç konmaz, merge alana dokunmaz. Döviz de bu yüzden yalnız yeni belgede:
          // her gece `currency: 'TRY'` yazmak korunan USD / EUR bakiyesini TRY toplamına sokuyordu (inceleme MBA1 #3). Yeni belgede
          // `balance: null` = BİLİNMİYOR (ekran «—»). Mikro'nun döviz kolonu bu dilimde okunmaz (ad tahmin edilmez; gerekirse Dilim B'de
          // şemadan `findKey` / `secimKolonlari`). Mikro'dan gece bakiye hesaplama ayrı dilimde (kullanıcı kararı, Dilim B).
          // `currency: 'TRY'` SABİT: Mikro'nun döviz kolonu ölçülmedi (bilinmiyor; sabit TRY), yalnız YENİ belgeye (BH5 / BH18).
          ...(mevcutBankaIdleri.has(belgeId) ? {} : { accountType: 'Vadesiz', accountHolder: '', currency: 'TRY', balance: null }),
          ...(hspKey && r[hspKey] ? { accountNo: String(r[hspKey]) } : {}),
          // Mikro hesap kodu (şartname «Mikro bağlantı B» § 3.4): gece bakiye adımı hareketleri bu kodla eşler. Alan bulunamazsa YAZILMAZ.
          ...mikroKodAlani(noKey ? r[noKey] : undefined),
          source: 'mikro', syncedAt: pgServerTimestamp(),
          mikrodaYok: false,   // kart Mikro'ya geri geldiyse işaret kalkar
        }, { merge: true });
        n++;
        if (++ops >= 450) { await batch.commit(); batch = C.getAdminDb().batch(); ops = 0; }
      }
      // Kartı Mikro'dan silinen hesap SİLİNMEZ, işaretlenir (şartname «Mikro'dan kalkan hesap» MK1–MK3). Yalnız BU kiracının
      // Mikro hesapları (etiketsiz hariç). `update`: arada silinen belge yeniden doğmaz.
      const mikroHesaplari = bankaSnap.docs.filter(h => h.data().companyId === companyId && h.data().source === 'mikro');
      const kalkanlar = mikroHesaplari.filter(h => !yazilanIdler.has(String(h.id)));
      const adaylar = kalkanlar.filter(h => h.data().mikrodaYok !== true);
      // Liste güvenilir değilse yeni işaret yok: kimliksiz satır, sayfalanmış okuma ya da hiç eşleşmeme (başka veritabanı).
      const durdu = adaylar.length > 0
        && (kimliksiz > 0 || rows.length >= 500 || !mikroHesaplari.some(h => yazilanIdler.has(String(h.id))));
      let isaretli = kalkanlar.length - adaylar.length;
      for (const h of durdu ? [] : adaylar) {
        batch.update(C.getAdminDb().collection('bankAccounts').doc(String(h.id)), { mikrodaYok: true, mikrodaYokTarihi: pgServerTimestamp() });
        isaretli++;
        if (++ops >= 450) { await batch.commit(); batch = C.getAdminDb().batch(); ops = 0; }
      }
      if (ops > 0) await batch.commit();
      return [
        `${n} banka bankAccounts'a yazıldı (${adKey})`,
        ...(isaretli > 0 ? [`${isaretli} hesap Mikro'da artık yok`] : []),
        ...(durdu ? [`Mikro'da olmayan hesaplar işaretlenmedi: liste güvenilir okunamadı`] : []),
      ].join(' · ');
    },
  });
  // 5. Kasalar → mikroKasalar (ham) + kasalar (temiz) — bkz. banka gerekçesi
  makeMikroSqlImport({
    route: '/api/mikro/import/kasa', tablo: 'KASALAR', siralama: 'kas_Guid',
    collection: 'mikroKasalar', label: 'Mikro Kasa Listesi',
    postProcess: async (rows, companyId) => {
      if (!C.getAdminDb()) return null;
      // Banka ile AYNI kural (A5): var olan kasada `bakiye` anahtarı konmaz, yeni kasada `null`.
      const mevcutKasaIdleri = new Set(bizimBelgeIdleri(await C.tenantSnap('kasalar', companyId), companyId));
      const kasaId = C.mikroIdCozucuIds(mevcutKasaIdleri, companyId);
      const ornek = rows[0];
      const adKey = findKey(ornek, /kas_(adi|isim|ad)$/i) ?? findKey(ornek, /kas_.*ad/i);
      const noKey = findKey(ornek, /kas_no$/i) ?? findKey(ornek, /kas_kod/i);
      if (!adKey) return `kasa adı alanı bulunamadı — kasalar'a yazılmadı`;
      let batch = C.getAdminDb().batch(); let ops = 0, n = 0;
      for (const r of rows) {
        const guidKey = findKey(r, /_Guid$/i);
        const id = guidKey && r[guidKey] ? String(r[guidKey]) : null;
        if (!id) continue;
        const belgeId = kasaId(id);
        batch.set(C.getAdminDb().collection('kasalar').doc(belgeId), {
          companyId,
          kasaAdi:  String(r[adKey] ?? '').trim() || `Kasa ${noKey ? r[noKey] : ''}`.trim(),
          // Kasa bakiyesi Mikro'nun kasa TANIMINDA yok; eski `bakiye: 0` her gece sahte sıfır yazıyordu (banka gerekçesi).
          // Döviz de yalnız YENİ belgede (şartname «Mikro bağlantı B» BH18 + BH5): `currency: 'TRY'` SABİT (Mikro'nun döviz kolonu
          // ölçülmedi; bilinmiyor; sabit TRY); var olan kasada elle düzeltilen döviz ertesi gece TRY'ye dönmez.
          ...(mevcutKasaIdleri.has(belgeId) ? {} : { currency: 'TRY', bakiye: null }),
          ...mikroKodAlani(noKey ? r[noKey] : undefined),
          source: 'mikro', syncedAt: pgServerTimestamp(),
        }, { merge: true });
        n++;
        if (++ops >= 450) { await batch.commit(); batch = C.getAdminDb().batch(); ops = 0; }
      }
      if (ops > 0) await batch.commit();
      return `${n} kasa kasalar'a yazıldı (${adKey})`;
    },
  });
  // 6. Ödeme planları → odemePlanlari (eski: OdemePlanListesiV2, V17'de YOK)
  makeMikroSqlImport({
    route: '/api/mikro/import/odeme-plan', tablo: 'ODEME_PLANLARI', siralama: 'odp_Guid',
    collection: 'odemePlanlari', label: 'Mikro Ödeme Planları',
  });
  // 8. Depolar → mikroDepolar (ham) + warehouses (temiz)
  //
  // Mikro'da DEPOLAR tablosu var ama hiç çekilmiyordu; Depo Tanımları ekranı
  // yalnız elle girilmiş "Depo 1"i gösteriyordu. Müşterinin 5 deposu var:
  // 1 HAVALIMANI · 2 ESKI SANAYI · 3 "34 CGC 119" · 4 "07 AGU 291" · 5 "07 ACR 832"
  // (3-5 araç plakası — QR transfer sistemindeki araçlarla aynı numaralar).
  //
  // Ham satır `mikroDepolar`a, temiz doküman `warehouses`a yazılır: genel
  // importer ham satırı olduğu gibi döküyor ve 80 dep_* alanı tipli bir UI
  // koleksiyonunu kirletirdi.
  makeMikroSqlImport({
    route: '/api/mikro/import/depo', tablo: 'DEPOLAR', siralama: 'dep_Guid',
    collection: 'mikroDepolar', label: 'Mikro Depo Tanımları',
    postProcess: async (rows, companyId) => {
      if (!C.getAdminDb()) return null;
      const depoId = await C.mikroIdCozucu('warehouses', companyId);
      // Mobil WMS de aynı depolardan beslenmeli — bkz. (B) notu.
      const wmsId = await C.mikroIdCozucu('wmsLocations', companyId);
      const aracId = await C.mikroIdCozucu('vehicles', companyId);
      // TR plaka deseni — utils/filo.ts'teki istemci birlesimiyle AYNI kural.
      const PLAKA = /^\d{2}\s?[A-Z\u00c7\u011e\u0130\u00d6\u015e\u00dc]{1,3}\s?\d{2,4}$/;
      const yazilanWmsKodlari = new Set<string>();
      let batch = C.getAdminDb().batch(); let ops = 0, yazilan = 0;
      for (const r of rows) {
        const depoNo = Number(r.dep_no);
        const ad     = String(r.dep_adi ?? '').trim();
        if (!Number.isFinite(depoNo)) continue;
        // Adres parçalarını yalnız DOLU olanlardan kur — boşları birleştirip
        // ", , TÜRKİYE" gibi anlamsız bir konum üretme.
        const konum = [r.dep_Ilce, r.dep_Il, r.dep_Ulke]
          .map(x => String(x ?? '').trim()).filter(Boolean).join(', ');
        const yetkili = String(r.dep_yetkili_email ?? '').trim();
        // Depo no'yu doc id yap: locationStocks ve QR transfer sistemi depo
        // kodlarını (1-5) kullanıyor, GUID değil — eşleşsinler.
        batch.set(C.getAdminDb().collection('warehouses').doc(depoId(`depo-${depoNo}`)), {
          companyId,
          name: ad || `Depo ${depoNo}`,
          depoNo,
          ...(konum   ? { location: konum } : {}),
          ...(yetkili ? { manager: yetkili } : {}),
          source: 'mikro',
          syncedAt: pgServerTimestamp(),
        }, { merge: true });

        // ── Mobil WMS konumu ────────────────────────────────────────────
        // Mobil Depo Yönetimi ekranı `wmsLocations`tan okur. O koleksiyona
        // yazan TEK kod stok import'undaki `depotCodes` döngüsüydü; o döngü
        // `sto_yer_kod` üzerinde dönüyor ve bu kurulumda o alan ürünlerin
        // TAMAMINDA boş, yani döngü HİÇ dönmüyordu (2026-08-28 teşhisi).
        // Ekrandaki tek `DEPO-1` satırı, kaldırılmış `|| '1'` kodunun
        // merge:true yüzünden geri alınmayan artığıydı ve `warehouseId`
        // taşımadığı için Depo sütunu "—" görünüyordu.
        // Yetkili kaynak burasıdır: gerçek depo adı ve warehouseId ile.
        // ── Plaka-adli depo = ARAC ──────────────────────────────────────
        // Mikro'da arac filosu ayri tablo degil: depolarin 3'u arac plakasi
        // (07 AGU 291, 07 ACR 832, 34 CGC 119 — QR transfer de bunlari
        // kullaniyor). vehicles'ta yalniz elle eklenen kayit vardi; Canli
        // Sevkiyat 1 arac gosteriyordu (2026-08-28 bildirimi). Plaka-adli depo
        // artik vehicles'a da yazilir — idempotent (id plakadan turer), merge
        // ile elle girilen surucu/telefon EZILMEZ.
        if (PLAKA.test(ad.toUpperCase())) {
          batch.set(C.getAdminDb().collection('vehicles').doc(aracId(`plaka-${ad.replace(/\s+/g, '-').toLowerCase()}`)), {
            companyId,
            plate: ad.toUpperCase(),
            status: 'M\u00fcsait',
            source: 'mikro',
            syncedAt: pgServerTimestamp(),
          }, { merge: true });
          ops++;
        }

        const wmsKod = `DEPO-${depoNo}`;
        yazilanWmsKodlari.add(wmsKod);
        batch.set(C.getAdminDb().collection('wmsLocations').doc(wmsId(`depo-${depoNo}`)), {
          companyId,
          code: wmsKod,
          // Depo sütununun dolması için ŞART: warehouses doküman kimliği.
          warehouseId: depoId(`depo-${depoNo}`),
          aisle: String(depoNo), rack: '00', level: '00',
          zone: 'storage',
          active: true,
          source: 'mikro',
          syncedAt: pgServerTimestamp(),
        }, { merge: true });
        ops++;

        yazilan++;
        if (++ops >= 450) { await batch.commit(); batch = C.getAdminDb().batch(); ops = 0; }
      }
      if (ops > 0) await batch.commit();

      // ── Hayalet konum temizliği ──────────────────────────────────────────
      // Mikro'dan TÜRETİLMİŞ (source: mikro/mikro_import) ama artık gerçek bir
      // depoya karşılık gelmeyen konumları sil — ekrandaki eski `DEPO-1` böyle
      // kalmıştı. Kullanıcının ELLE eklediği konumlara DOKUNULMAZ: onlarda
      // `source` alanı yoktur.
      let silinen = 0;
      try {
        const mevcut = await C.getAdminDb().collection('wmsLocations')
          .where('companyId', '==', companyId).get();
        for (const d of mevcut.docs) {
          const v = d.data() as { code?: string; source?: string };
          if (v.source !== 'mikro' && v.source !== 'mikro_import') continue;
          if (v.code && yazilanWmsKodlari.has(v.code)) continue;
          await d.ref.delete();
          silinen++;
        }
      } catch (e) {
        console.warn('[depo import] wmsLocations temizligi atlandi:', e);
      }

      return `${yazilan} depo tanımı warehouses + wmsLocations'a yazıldı`
        + (silinen ? `, ${silinen} eski Mikro konumu temizlendi` : '');
    },
  });
  // 7. Barkodlar → barkodlar + envanter ürünlerine barcode alanı yaz
  makeMikroSqlImport({
    route: '/api/mikro/import/barkod', tablo: 'BARKOD_TANIMLARI', siralama: 'bar_Guid',
    collection: 'barkodlar', label: 'Mikro Barkod Listesi',
    postProcess: async (rows, companyId) => {
      if (!C.getAdminDb()) return null;
      const sample = rows[0];
      const skuKey = findKey(sample, /sto_?kod|stok_?kod/i);
      const barKey = findKey(sample, /bar_?kod(?!u_)|barkod/i);
      if (!skuKey || !barKey) return `eşleme alanları bulunamadı (sku=${skuKey}, barkod=${barKey})`;
      // KİRACI SINIRI (fiyat/BOM import'unda bugün bulunan sınıfın aynısı, burada
      // da vardı): companyId filtresi YOKTU — Tenant A'nın barkod senkronu Tenant
      // B'nin aynı SKU'lu ürününün barcode alanını sessizce ezebilirdi.
      const invSnap = await C.tenantSnap('inventory', companyId);
      const bySku = new Map<string, AdminDocRef>();
      for (const d of invSnap.docs) {
        const veri = d.data() as Record<string, unknown>;
        const dc = (veri.companyId as string | undefined) || '';
        if (dc && dc !== companyId) continue;
        const sku = ((veri.sku as string) || '').trim();
        if (sku) bySku.set(sku, d.ref);
      }
      let batch = C.getAdminDb().batch(); let ops = 0; let matched = 0;
      for (const row of rows) {
        const ref = bySku.get(String(row[skuKey] ?? '').trim());
        const barcode = String(row[barKey] ?? '').trim();
        if (!ref || !barcode) continue;
        batch.update(ref, { barcode });
        matched++;
        if (++ops >= 450) { await batch.commit(); batch = C.getAdminDb()!.batch(); ops = 0; }
      }
      if (ops > 0) await batch.commit();
      return `${matched} ürüne barkod yazıldı`;
    },
  });
  // 8. Satış fiyatları → inventory.prices  (DOĞRU KAYNAK, 2026-08-11)
  //
  // Ürünler ekranda "0 TL" görünüyordu. Hem cron hem manuel stok import'u fiyatı
  // stok KARTINDAN (`sto_satis_fiyat1..4`) okumaya çalışıyordu — ama sema-kesif
  // kanıtladı ki bu kurulumda o kolon HİÇ YOK:
  //     stokKartiFiyatDolulugu -> "Invalid column name 'sto_satis_fiyat1'"
  // Fiyatlar ayrı tabloda ve DOLU:
  //     fiyatListesiOzet -> 2075 satır / 2075 ürün, listesirano 1..1
  // Yani tek fiyat listesi (Retail) var; 2/3/4 kademeleri bu kurulumda tanımsız.
  //
  // Bu import fiyatı asıl kaynağından çeker ve inventory.prices'a işler.
  makeMikroSqlImport({
    route: '/api/mikro/import/fiyat',
    tablo: 'STOK_SATIS_FIYAT_LISTELERI',
    // SIRALAMA TEKİL OLMALI (2026-08-24 denetim bulgusu P6 → doğrulandı).
    //
    // Sayfalama `ORDER BY <siralama> OFFSET n ROWS FETCH NEXT 500` ile yapılıyor.
    // SQL Server'da ORDER BY tekil DEĞİLSE sayfalar arası sıra GARANTİ EDİLMEZ:
    // aynı satır iki sayfada çıkabilir, başka bir satır hiç çıkmayabilir.
    // `sfiyat_stokkod` tekil değil: bir SKU'nun birden çok fiyat satırı olabilir.
    // Bir SKU'nun satırları sayfa sınırına denk geldiğinde bazıları MÜKERRER inip
    // bazıları HİÇ İNMİYORDU — yani ürün fiyatı sessizce yanlış/eksik
    // güncelleniyordu.
    //
    // (sfiyat_stokkod, sfiyat_listesirano) çifti de tekil SAYILMAZ (şartname
    // fiyat-ters-supurge FH12, 2026-11-20): bu tablonun anahtarı ÖLÇÜLMEDİ. Mikro
    // fiyat gövdesi depo sıra no ve ödeme planı da taşır (`govdeStokCari.ts`
    // `MikroStokFiyatSatiri`); aynı (kod, liste) altında ikinci satır açılırsa
    // sayfa sınırında sıra yine belirsizleşir ve küme sağlaması ters süpürgeyi
    // atlar. Tekillik GUID ile sağlanır: son eşitlik bozucu `sfiyat_Guid`
    // (secimKolonlari'nda var). `postProcess`'teki «İLKİ kalır» seçimi de böylece
    // her koşuda aynı satırı seçer.
    // SONUCU (bilerek): bileşik sıralama şema denetiminden geçmez; `sfiyat_Guid`
    // şemada YOKSA ilk sayfa sorgusu hatayla düşer ve import hiçbir şey yazmaz.
    // Eskiden GUID'siz satırlarla sürer, her koşuda MÜKERRER belge üretirdi;
    // sessiz mükerrer yerine yüksek sesli hata. Canlıda kolon var (belge kimliği).
    siralama: 'sfiyat_stokkod, sfiyat_listesirano, sfiyat_Guid',
    collection: 'mikroFiyatListeleri',
    label: 'Mikro Satış Fiyat Listeleri',
    // Kolon adları çalışma anında şemaya karşı süzülür (olmayan ad import'u öldürmez).
    // Her iki döviz adı adayı da istenir ('sfiyat_doviz' repo'nun geri kalanında
    // kullandığı ad — PG ayna DDL'i, StokKaydetV2 push payload'u; 'sfiyat_doviz_cinsi'
    // yedek — süzgeç olmayanı zaten düşürür).
    secimKolonlari: ['sfiyat_Guid', 'sfiyat_stokkod', 'sfiyat_listesirano', 'sfiyat_fiyati',
                     'sfiyat_doviz', 'sfiyat_doviz_cinsi', 'sfiyat_deposu', 'sfiyat_iskonto1'],
    // TERS SÜPÜRGE (2026-11-06, şartname `.wf/SARTNAME-fiyat-ters-supurge.md`): `mikroFiyatListeleri` saf Mikro aynasıdır ve import
    // yalnız `set(merge)` yapar; Mikro'dan silinen fiyat satırının kopyası sonsuza dek kalıyordu (ölçüm 06.11.2026: aynada 2.079,
    // Mikro'da 2.075; fark stok kodu göçünde Mikro'nun kaldırdığı 4 eski IZMIRFIRCA kodu). Belge kimliği `sfiyat_Guid`'dir (yazımdaki
    // `findKey(/_Guid$/)` ile aynı türetim; GUID düşerse satır GUID'siz sayılır ve süpürge atlanır). Tanımda `tarihKolonu` YOK: pencere
    // kiracının bütün belgeleri; etiketsiz ve başka kiracının belgesi aday değildir. Ortak gövdenin bütün güvenlik koşulları geçerli
    // (tavan, üst sınır, boş sonuç, küme sağlaması, silme tavanı). KART FİYATINA DOKUNULMAZ: `postProcess` Mikro'nun taze satırlarından
    // yazar; Mikro'dan silinen fiyat karttan düşürülmez (elle girilmiş fiyat korunur, ayrı iş kararı — FH5).
    tersSupurge: true,
    tersSupurgeNedeni: "fiyat satırı Mikro'da artık yok, kaldırıldı",
    postProcess: async (rows, companyId) => {
      if (!C.getAdminDb()) return null;
      // Desenler SABİTLENMİŞ ve en spesifikten başlar. Gevşek /fiyat/i kullanılamaz:
      // 'sfiyat_Guid' ve 'sfiyat_stokkod' de "fiyat" içerir ve yanlış kolon seçilirse
      // Number(...) NaN olur, tüm satırlar elenir ve HİÇ fiyat yazılmadan iş başarılı
      // görünür (2026-08-11'de bu şekilde yakalandı).
      const cols    = Object.keys(rows[0]);
      const skuKey  = kolonSec(cols, [/^sfiyat_stokkod$/i, /stok_?kodu?$/i]);
      const listKey = kolonSec(cols, [/^sfiyat_listesirano$/i, /listesi_?rano$/i]);
      const fiyKey  = kolonSec(cols, [/^sfiyat_fiyati$/i, /_fiyati$/i, /fiyat$/i]);
      // Döviz cinsi: satır TL DIŞINDA bir birimde yazılıysa (0=TL varsayımı;
      // bkz. StokKaydetV2 push payload'u `sfiyat_doviz: 0`) fiyatı okuyup
      // doğrudan TL sanmak ~kur kadar (onlarca kat) yanlış tutar demektir. Kolon
      // çözülemezse hepsi TL sayılır — bu, tahmin değil, dosyanın kendi kabul
      // ettiği en iyi bilgi; sonuç panelde açıkça "UYARI" ile bildirilir.
      const dovKey  = kolonSec(cols, [/^sfiyat_doviz$/i, /^sfiyat_doviz_cinsi$/i, /doviz/i]);
      if (!skuKey || !fiyKey) {
        return `eşleme alanları bulunamadı (sku=${skuKey}, fiyat=${fiyKey}) — kolonlar: ${cols.join(', ')}`;
      }

      // Mikro liste no -> Cetpa kademesi. Liste no yoksa tek liste varsayılır (Retail).
      const TIER: Record<string, string> = { '1': 'Retail', '2': 'B2B Standard', '3': 'B2B Premium', '4': 'Dealer' };
      const bySku = new Map<string, Record<string, number>>();
      let atlananDoviz = 0;
      /** Liste no DOLU ama TIER'de karşılığı olmayan satır sayısı (ör. liste 5). */
      let atlananListe = 0;
      for (const r of rows) {
        const sku = String(r[skuKey] ?? '').trim();
        const fiyat = Number(r[fiyKey]);
        // 0 ve negatif "fiyat YOK" sayılır — yazılırsa ekranda yine 0 TL görünür
        // ve elle girilmiş fiyatı ezer (bugün kapatılan sessiz-sıfır sınıfı).
        if (!sku || !Number.isFinite(fiyat) || fiyat <= 0) continue;
        const dov = dovKey ? Number(r[dovKey]) : 0;
        if (dovKey && Number.isFinite(dov) && dov !== 0) { atlananDoviz++; continue; }
        // Liste no ÇÖZÜLEMEDİYSE (kolon yok ya da değer boş) tek liste varsayımı
        // KORUNUR — bu kurulumda yalnız liste 1 dolu (2026-08-11 şema keşfi).
        // AMA değer DOLU ve TIER'de karşılığı yoksa (ör. liste 5) eski `?? 'Retail'`
        // o fiyatı SESSİZCE perakendeye yazıyordu: var olmayan bir kademenin fiyatı
        // gerçek perakende fiyatını eziyordu. Böyle satır artık ATLANIR ve sayılır —
        // yanlış kademeye yazmak, yazmamaktan kötüdür (sahte kesinlik).
        const listeHam = listKey ? r[listKey] : null;
        const listeNo = listeHam == null || String(listeHam).trim() === '' ? '1' : String(listeHam).trim();
        const tier = TIER[listeNo];
        if (!tier) { atlananListe++; continue; }
        const cur = bySku.get(sku) ?? {};
        // Aynı kademede birden çok satır varsa (depo/döviz kırılımı) İLKİ kalır.
        if (cur[tier] == null) { cur[tier] = fiyat; bySku.set(sku, cur); }
      }

      // KİRACI SINIRI: PG shim'de .get() koleksiyonun TÜM kiracılarını döner
      // (docs tablosunda kiracı kolonu yok, ayrım yalnız data.companyId'de ve
      // aşağıda .where() YOKTU). companyId'si DOLU ve BAŞKA kiracıya ait ürüne
      // DOKUNULMAZ — yoksa A kiracısının Mikro fiyatı B kiracısının elle girdiği
      // fiyatı sessizce ezer (2026-08-11'de yakalandı). companyId'si BOŞ eski
      // kayıtlar bilerek dahil (SKU ile iyileştirme, mevcut stok import deseniyle
      // tutarlı).
      const invSnap = await C.tenantSnap('inventory', companyId);
      let batch = C.getAdminDb().batch(); let ops = 0; let eslesen = 0; let yabanciAtlanan = 0;
      const fiyatSayac = sayacOlustur();
      for (const d of invSnap.docs) {
        const veri = d.data() as Record<string, unknown>;
        const dc = (veri.companyId as string | undefined) || '';
        if (dc && dc !== companyId) { yabanciAtlanan++; continue; }
        const sku = ((veri.sku as string) || '').trim();
        const yeni = sku ? bySku.get(sku) : undefined;
        if (!yeni) continue;
        // MERGE: Mikro'dan gelmeyen kademe mevcut değeriyle kalır (elle girilmiş
        // fiyat senkronla silinmemeli).
        const mevcut = (veri.prices as Record<string, number>) || {};
        const birlesik = { ...mevcut, ...yeni };
        // Gövde tek kaynakta (server/mikro/eslemeStok.ts → fiyatEsle): Retail HİÇ
        // bilinmiyorsa `price` alanı YAZILMAZ — eski `?? 0` yalnız bayi/B2B kademesi
        // tanımlı üründe elle girilen perakende fiyatını her senkronda 0 TL yapıyordu.
        // priceCurrency:'TRY' sabiti ve gerekçesi (döviz satırları elendiği için TL'ye
        // SABİTLEME, yoksa ekran TL tutarı bir kez daha kurla çarpar) o modülde.
        const { alanlar: fiyatAlan, bilinmeyen } = fiyatEsle(birlesik, mevcut);
        sayacaEkle(fiyatSayac, bilinmeyen);
        batch.update(d.ref, { ...fiyatAlan, mikroFiyatSyncedAt: pgServerTimestamp() });
        eslesen++;
        if (++ops >= 400) { await batch.commit(); batch = C.getAdminDb().batch(); ops = 0; }
      }
      if (ops > 0) await batch.commit();
      const fiyatArizaAlanlari = okumaArizalari(fiyatSayac, FIYAT_KRITIK);
      const fiyatArizasi = okumaArizasiNotu(fiyatArizaAlanlari);
      if (fiyatArizasi) console.warn('[import/fiyat]', fiyatArizasi);
      const fiyatSayacMetni = sayacNotu(fiyatSayac, fiyatArizaAlanlari);
      return (fiyatArizasi ? `${fiyatArizasi} ` : '') +
        `${eslesen} ürünün fiyatı güncellendi (${bySku.size} SKU'da fiyat bulundu)` +
        (fiyatSayacMetni ? ` — ${fiyatSayacMetni}` : '') +
        (atlananDoviz ? ` — ${atlananDoviz} satır TL dışı döviz olduğu için atlandı` : '') +
        (atlananListe ? ` — ${atlananListe} satır tanınmayan fiyat listesi no'su taşıdığı için atlandı (kademe eşlemesi 1-4)` : '') +
        (dovKey ? '' : ' — UYARI: döviz kolonu çözülemedi, tüm tutarlar TL varsayıldı') +
        (yabanciAtlanan ? ` — ${yabanciAtlanan} ürün başka kiracıya ait olduğu için atlandı` : '');
    },
  });
  // 9. Sabit kıymetler (demirbaşlar) → sabitKiymetler
  //
  // Tablo adı TAHMİN EDİLMEDİ: sema-kesif `sabitKiymetTabloAdaylari` çıktısında
  // DEMIRBASLAR (135 kolon) ana tablo olarak göründü (yanındaki *_CHOOSE_* Mikro'nun
  // iç lookup görünümleri, DEMIRBAS_GRUPLARI grup tanımı, DEMIRBAS_MALIYIL_TANIMLARI
  // mali yıl/amortisman detayı). Kolon adları da tahmin edilmez — 135 kolon içinden
  // çalışma anında `kolonBul` ile çözülür, çözülemeyen alan yazılmaz ve raporlanır.
  makeMikroSqlImport({
    route: '/api/mikro/import/demirbas',
    tablo: 'DEMIRBASLAR',
    siralama: 'dem_Guid',
    collection: 'mikroDemirbaslar',
    label: 'Mikro Demirbaş Listesi',
    postProcess: async (rows, companyId) => {
      if (!C.getAdminDb() || !rows.length) return null;
      // 2026-08-11: gerçek önek 'dbs_' DEĞİL 'dem_' çıktı — bu, sema-kesif'in
      // "kod kolonu bulunamadı" güvenli hata yolunun CANLIDA doğrulanmış kanıtı
      // (dbs_ tahmini yanlıştı ama import veri BOZMADI, açık hata verdi).
      // Kesin bilinen: dem_Guid, dem_kod, dem_isim, dem_aciklama, dem_firmano,
      // dem_subeno (canlı hata mesajından). alış tarihi/bedeli/ömür/grup 135
      // kolonun görünmeyen kısmında — adları HÂLÂ bilinmiyor, tahmin edilmez;
      // bulunamazsa alan boş kalır (mikroHam'da ham veri durur, veri kaybolmaz).
      const cols  = Object.keys(rows[0]);
      const kod   = kolonSec(cols, [/^dem_kod$/i, /^dem_kodu$/i, /^dem_demirbas_kodu$/i, /^dem_.*kodu$/i]);
      const ad    = kolonSec(cols, [/^dem_isim$/i, /^dem_adi$/i, /^dem_.*(isim|adi)$/i]);
      const aciklama = kolonSec(cols, [/^dem_aciklama$/i]);
      const tarih = kolonSec(cols, [/^dem_alis_tarihi$/i, /^dem_.*alis_tarihi$/i, /^dem_.*giris_tarihi$/i]);
      const bedel = kolonSec(cols, [/^dem_alis_bedeli$/i, /^dem_.*(alis_bedeli|alis_tutari|alis_fiyati)$/i]);
      const omur  = kolonSec(cols, [/^dem_faydali_omur$/i, /^dem_.*faydali_omur$/i]);
      const grup  = kolonSec(cols, [/^dem_grup_kodu$/i, /^dem_.*grup_kodu$/i]);
      if (!kod) return `demirbaş kodu kolonu bulunamadı — mevcut: ${cols.slice(0, 30).join(', ')}`;
      // ÇAKIŞMA GUARD'I: 135 kolonun 105'i hâlâ görülmedi (yalnız hata mesajından
      // sızan ilk 30'u bilinen). `kod`'un yedek deseni (/^dem_.*kodu$/i) başka bir
      // alanı yakalayabilir. `kod` DOKÜMAN ID'sidir; çakışırsa aynı gruptaki TÜM
      // demirbaşlar AYNI docId'ye düşüp birbirini SESSİZCE ezer — import DURDURULUR.
      if ([ad, aciklama, tarih, bedel, omur, grup].includes(kod)) {
        return `demirbaş kodu kolonu ('${kod}') başka bir alanla çakışıyor — eşleme güvenilmez, veri yazılmadı. Mevcut kolonlar: ${cols.slice(0, 30).join(', ')}`;
      }

      // Mevcut kayıtları bir kez oku: (a) YENİ dokümana zorunlu alanları varsayılanla
      // yaz (ekran çökmesin), (b) VAR OLAN dokümanda kullanıcının elle girdiği
      // durum/amortYontemi/departman gibi alanları EZME.
      const mevcutSnap = await C.tenantSnap('sabitKiymetler', companyId);
      // Aynı koleksiyonu ikinci kez ÇEKME — yukarıdaki snapshot'ın id'leri yeter.
      const dbsId = C.mikroIdCozucuIds(mevcutSnap.docs.map(d => d.id), companyId);
      const mevcut = new Map(mevcutSnap.docs.map(d => [d.id, d.data() as Record<string, unknown>]));

      let batch = C.getAdminDb().batch(); let ops = 0; let yazilan = 0;
      // Gövde TEK KAYNAKTA: src/server/mikro/eslemeVarlik.ts (demirbasEsle).
      // Bilinmeyen sayı 0 YAZILMAZ (alisBedeli/faydaliOmur artık `|| 0` değil — amortisman
      // 0 bedelden hesaplanmasın); sayaç note'a girer, tüm satırlarda bilinmeyen bir alan
      // okuma arızası olarak note'un BAŞINA uyarı basar.
      const ozetDem = ozetBaslat();
      for (const r of rows) {
        const k = mikroKod(r, kod);
        if (!k) continue;
        const docId = dbsId(k.replace(/[/\\]/g, '_'));
        const { alanlar } = ozetEkle(ozetDem,
          demirbasEsle(r, { kod, ad, tarih, bedel, omur, grup }, mevcut.get(docId)));
        batch.set(C.getAdminDb().collection('sabitKiymetler').doc(docId), {
          companyId,
          ...alanlar,
          mikroSyncedAt: pgServerTimestamp(),
        }, { merge: true });
        yazilan++;
        if (++ops >= 400) { await batch.commit(); batch = C.getAdminDb().batch(); ops = 0; }
      }
      if (ops > 0) await batch.commit();

      // İKİ FARKLI EKSİKLİK, İKİSİ DE GÖSTERİLİR:
      //   `eksik`    = kolon ŞEMADA hiç çözülemedi (desen tutmadı),
      //   `demSayac` = kolon var ama N satırda DEĞER yok (satır bazlı bilinmezlik).
      const demAriza = varlikArizalari(ozetDem, DEMIRBAS_KRITIK);
      if (demAriza.length) console.warn(`[import/demirbas] ${varlikArizaUyarisi(demAriza)}`);
      const demOnEk  = demAriza.length ? `${varlikArizaUyarisi(demAriza)} ` : '';
      const demSayac = bilinmeyenNotu(ozetDem, demAriza);
      const eksik = [!ad && 'ad', !tarih && 'alisTarihi', !bedel && 'alisBedeli', !omur && 'faydaliOmur', !grup && 'kategori']
        .filter(Boolean).join(', ');
      if (!eksik) return `${demOnEk}${yazilan} demirbaş sabitKiymetler'e yazıldı` + (demSayac ? ` — ${demSayac}` : '');

      // ÇIKMAZ SOKAK DEĞİL, KANIT ÜRET: eskiden mesaj yalnız "şu alanlar
      // çözülemedi" diyordu ve DEMIRBASLAR'ın 135 kolonundan hangilerinin
      // aday olduğu hiç görünmüyordu — desenleri düzeltmek için elde kanıt
      // yoktu (2026-08-18). Artık çözülemeyen her alan için, adı o alana
      // benzeyen GERÇEK kolonlar listeleniyor. Kolon adı hâlâ TAHMİN
      // EDİLMİYOR; yalnızca aday isimler gösteriliyor ki desen kanıta
      // dayanarak yazılabilsin.
      const adaylar = (desen: RegExp) => cols.filter(c => desen.test(c)).slice(0, 8);
      const ipucu = [
        !tarih && `alisTarihi adayları: ${adaylar(/tarih|date/i).join(', ') || '(yok)'}`,
        !bedel && `alisBedeli adayları: ${adaylar(/bedel|tutar|fiyat|maliyet|deger/i).join(', ') || '(yok)'}`,
        !omur  && `faydaliOmur adayları: ${adaylar(/omur|sure|yil|amort/i).join(', ') || '(yok)'}`,
        !grup  && `kategori adayları: ${adaylar(/grup|kategori|tip|cins|sinif/i).join(', ') || '(yok)'}`,
        !ad    && `ad adayları: ${adaylar(/isim|ad|aciklama|tanim/i).join(', ') || '(yok)'}`,
      ].filter(Boolean).join(' · ');

      return `${demOnEk}${yazilan} demirbaş sabitKiymetler'e yazıldı — kolonu çözülemeyen alanlar: ${eksik}`
        + (demSayac ? ` · ${demSayac}` : '')
        + ` (ham veri mikroHam'da). Toplam ${cols.length} kolon. ${ipucu}`;
    },
  });
  // 10. Maliyet merkezleri → maliyetMerkezleri
  //
  // Mikro'da "maliyet merkezi" karşılığı SORUMLULUK_MERKEZLERI'dir (sema-kesif
  // `maliyetMerkeziTabloAdaylari`: 35 kolon). Aynı listede IS_MERKEZLERI (üretim iş
  // merkezi), MASRAF_HESAPLARI (masraf hesap planı) ve PROJELER de var — onlar farklı
  // kavramlar, bilerek seçilmedi.
  makeMikroSqlImport({
    route: '/api/mikro/import/maliyet-merkezi',
    tablo: 'SORUMLULUK_MERKEZLERI',
    siralama: 'som_Guid',
    collection: 'mikroMaliyetMerkezleri',
    label: 'Mikro Maliyet Merkezleri',
    postProcess: async (rows, companyId) => {
      if (!C.getAdminDb() || !rows.length) return null;
      // Demirbaş importundaki desen: TEK snapshot hem id çözücüyü hem VAR OLAN doküman
      // verisini besler (mikroIdCozucu zaten aynı koleksiyonu okuyordu — ek sorgu YOK).
      // Mevcut doküman verisi `aktif: true`yi yalnız YENİ kayda yazabilmek için gerekli:
      // kullanıcının MaliyetMerkeziModule'den pasife aldığı merkez her senkronda diriliyordu.
      const mmSnap   = await C.tenantSnap('maliyetMerkezleri', companyId);
      const mmId     = C.mikroIdCozucuIds(mmSnap.docs.map(d => d.id), companyId);
      const mmMevcut = new Map(mmSnap.docs.map(d => [d.id, d.data() as Record<string, unknown>]));
      const cols = Object.keys(rows[0]);
      const kod  = kolonSec(cols, [/^som_kodu$/i, /^som_kod$/i, /^som_.*kodu$/i, /kodu$/i]);
      const ad   = kolonSec(cols, [/^som_adi$/i, /^som_isim$/i, /^som_.*(isim|adi)$/i, /(isim|adi)$/i]);
      if (!kod) return `maliyet merkezi kodu kolonu bulunamadı — mevcut: ${cols.slice(0, 30).join(', ')}`;
      // ÇAKIŞMA GUARD'I: SORUMLULUK_MERKEZLERI'nin 35 kolonunun GERÇEK adları hiç
      // görülmedi; `kod`/`ad`'ın en geniş yedekleri (/kodu$/i, /(isim|adi)$/i) aynı
      // kolona ya da birbirine yanlışlıkla bağlanabilir. `kod` DOKÜMAN ID'sidir —
      // çakışırsa farklı maliyet merkezleri AYNI docId'ye düşüp birbirini SESSİZCE
      // ezer (demirbaş import'unda kanıtlanan sınıfın aynısı). Çakışırsa DURDURULUR.
      if (kod === ad) {
        return `maliyet merkezi kodu kolonu ('${kod}') ad alanıyla çakışıyor — eşleme güvenilmez, veri yazılmadı. Mevcut kolonlar: ${cols.slice(0, 30).join(', ')}`;
      }

      let batch = C.getAdminDb().batch(); let ops = 0; let yazilan = 0;
      // Gövde TEK KAYNAKTA: src/server/mikro/eslemeVarlik.ts (maliyetMerkeziEsle)
      const ozetMM = ozetBaslat();
      for (const r of rows) {
        const k = mikroKod(r, kod);
        if (!k) continue;
        const docId = mmId(k.replace(/[/\\]/g, '_'));
        const { alanlar } = ozetEkle(ozetMM, maliyetMerkeziEsle(r, { kod, ad }, mmMevcut.get(docId)));
        batch.set(C.getAdminDb().collection('maliyetMerkezleri').doc(docId), {
          companyId,
          ...alanlar,
          mikroSyncedAt: pgServerTimestamp(),
        }, { merge: true });
        yazilan++;
        if (++ops >= 400) { await batch.commit(); batch = C.getAdminDb().batch(); ops = 0; }
      }
      if (ops > 0) await batch.commit();
      const mmAriza = varlikArizalari(ozetMM, MALIYET_MERKEZI_KRITIK);
      if (mmAriza.length) console.warn(`[import/maliyet-merkezi] ${varlikArizaUyarisi(mmAriza)}`);
      const mmSayac = bilinmeyenNotu(ozetMM, mmAriza);
      return (mmAriza.length ? `${varlikArizaUyarisi(mmAriza)} ` : '')
        + `${yazilan} maliyet merkezi maliyetMerkezleri'ne yazıldı`
        + (ad ? '' : ' — ad kolonu çözülemedi (ham veri mikroHam\'da)')
        + (mmSayac ? ` · ${mmSayac}` : '');
    },
  });
  return { mikroSqlImportCalistir, SQL_IMPORT_TANIMLARI };
}
