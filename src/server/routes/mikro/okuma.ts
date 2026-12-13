import type { Express, Request, Response } from 'express';
import { MikroCariAraGovdesi } from '../../schemas.js';
import {
  MIKRO_API_BASE,
  MIKRO_LOCAL_MODE,
  detectMikroGatewayBlock,
  getMikroCreds,
  mikroBugun,
  mikroData,
  mikroHata,
  mikroKolonlar,
  mikroLikeKacisi,
  mikroSql,
} from '../../mikroClient.js';
import { healthCheck, stokListesi, cariListesi } from '../../mikro/okuyanIstemci.js';
import { zamanAsimiMi } from '../../mikro/adaptifSayfalama.js';
import { kalemleriBirimle } from '../../mikro/eslemeFatura.js';
import type { MikroRouteCtx } from '../mikroRoutes.js';

export function okumaRoutes(app: Express, C: MikroRouteCtx): void {
  // ── Mikro Jump API Routes ────────────────────────────────────────────────────

  /** GET /api/mikro/status — is Mikro configured and the FULL API context working?
   *  Makes a real StokListesiV2 call (Size=1) so wrong KullaniciKodu/Sifre/Alias
   *  surface here instead of silently failing during imports.
   */
  /** GET /api/mikro/tablolar — Mikro tablo aynası: eşleşme kayıtları + canlı satır sayıları. */
  // Rol kapısı (2026-10-10): yalnız kimlikti — dış rol dâhil herkes Mikro ayna tablolarının dökümünü okuyordu. Bakım ucu: Yönetici + Müdür (`settings` okuma kuralı).
  app.get('/api/mikro/tablolar', C.requireAuth, C.requireCollectionAccess('settings', 'read'), async (_req: Request, res: Response) => {
    if (!C.getPgPool()) return res.status(503).json({ success: false, error: 'DATABASE_URL tanımlı değil.' });
    try {
      const { rows: eslesme } = await C.getPgPool().query('SELECT * FROM mikro_tablo_eslesme ORDER BY mikro_tablo');
      const tablolar: Record<string, number> = {};
      for (const e of eslesme) {
        const { rows } = await C.getPgPool().query(`SELECT count(*)::int AS n FROM ${e.pg_tablo}`);
        tablolar[e.pg_tablo] = rows[0].n;
      }
      res.json({ success: true, eslesme, satirSayilari: tablolar });
    } catch (err) {
      res.status(500).json({ success: false, error: err instanceof Error ? err.message : String(err) });
    }
  });
  // requireAuth + requireStaff (2026-10-02): durum uçları kimliksizdi — internetteki herkes saklı kimlik bilgisiyle dış çağrı tetikleyip ayar türevi bilgi alıyordu.
  app.get('/api/mikro/status', C.requireAuth, C.requireStaff, async (_req: Request, res: Response) => {
    const statusCreds = await getMikroCreds();
    if (!statusCreds) {
      // Hangi alanın eksik olduğunu MODA göre söyle (secret DEĞERİ asla yazma).
      const missing = MIKRO_LOCAL_MODE
        ? ['MIKRO_SIFRE'].filter(k => !process.env[k])
        : ['MIKRO_IDM_EMAIL', 'MIKRO_IDM_PASSWORD', 'MIKRO_API_KEY', 'MIKRO_ALIAS'].filter(k => !process.env[k]);
      return res.json({
        configured: false, connected: false,
        mode: MIKRO_LOCAL_MODE ? 'local' : 'cloud',
        message: `Mikro kimlik bilgileri yapılandırılmamış (${MIKRO_LOCAL_MODE ? 'LOKAL' : 'BULUT'} mod). ` +
          (missing.length
            ? `Sunucu .env'inde eksik: ${missing.join(', ')}. `
            : 'Ayarlar > Mikro ERP bölümünden girin veya sunucu .env değerlerini kontrol edin. ') +
          (MIKRO_LOCAL_MODE ? 'Lokal modda Alias/ApiKey/IDM gerekmez; KullaniciKodu boşsa SRV varsayılır.' : ''),
      });
    }
    try {
      // Bağlantı testi için HealthCheck kullanılır — StokListesiV2 ile 5 kayıt
      // çekmek gereksiz iş ve stok tablosu boşsa yanıltıcı (2026-07-30).
      // HealthCheck yoksa/eski sürümse StokListesiV2'ye düşülür.
      let { ok, data } = await healthCheck();
      const r0h = ((data as Record<string, unknown>)?.result as Record<string, unknown>[])?.[0];
      if (!ok || !r0h || r0h.IsError) {
        ({ ok, data } = await stokListesi({
          StokKod: '', TarihTipi: 2,
          IlkTarih: '2000-01-01', SonTarih: mikroBugun(),
          Sort: 'sto_kod', Size: '5', Index: 0,
        }));
      }
      const r0 = ((data as Record<string, unknown>)?.result as Record<string, unknown>[])?.[0];
      if (ok && r0 && !r0.IsError) {
        return res.json({
          configured: true, connected: true,
          mode: MIKRO_LOCAL_MODE ? 'local' : 'cloud', apiBase: MIKRO_API_BASE,
          // Otomatik senkron GERÇEKTEN kurulu mu? Ayarın .env'e yazılmış olması
          // çalıştığı anlamına gelmiyor — süreç yeniden başlamadıysa eski değeri
          // taşır. Bunu dışarıdan görebilmek 2026-07-31'de gerekti.
          cronSync: {
            enabled: process.env.MIKRO_CRON_SYNC === 'true',
            program: process.env.MIKRO_CRON_SYNC === 'true'
              ? ['saatlik: stok+cari kartları', '03:20 SQL listeleri (90 gün)', '03:20 son adım: stok miktar/maliyet']
              : [],
          },
        });
      }
      // Cloudflare/WAF/gateway HTML hata sayfasını anlaşılır mesaja çevir (v17 IP-block)
      const gatewayBlock = detectMikroGatewayBlock(data);
      console.warn('Mikro status probe failed:', gatewayBlock || JSON.stringify(data)?.slice(0, 300));
      res.json({
        configured: true, connected: false,
        mode: MIKRO_LOCAL_MODE ? 'local' : 'cloud', apiBase: MIKRO_API_BASE,
        gatewayBlocked: !!gatewayBlock,
        error: gatewayBlock || (r0?.ErrorMessage as string) || `Mikro API bağlantı hatası (HTTP ${ok ? 200 : 'err'}: ${JSON.stringify(data)?.slice(0, 120)})`,
      });
    } catch (err) {
      // Ağ seviyesi hata (fetch failed / ECONNREFUSED / timeout): kullanıcıya
      // ham mesaj yerine ne yapacağını söyle. Port kullanılıyorsa TCP hiç
      // açılmıyor demektir (Cloudflare bu portları proxy'lemez / IP whitelist).
      const raw = err instanceof Error ? err.message : String(err);
      const portMatch = MIKRO_API_BASE.match(/:(\d+)/)?.[1];
      const netFail = /fetch failed|ECONNREFUSED|ETIMEDOUT|EHOSTUNREACH|ENOTFOUND|socket hang up|network/i.test(raw);
      const hint = netFail
        ? (portMatch
            ? `Mikro API'ye TCP bağlantısı kurulamadı (port ${portMatch}). ` +
              `Bu host Cloudflare arkasında ve Cloudflare ${portMatch} portunu YAYINLAMAZ — ya Mikro'nun verdiği ` +
              `port için DOĞRU HOST adresini (ör. firma-özel origin adresi) kullanın, ya da sunucu IP'nizin ` +
              `o port için whitelist'e eklendiğini Mikro destekten teyit edin. Ham hata: ${raw}`
            : `Mikro API'ye ulaşılamadı. MIKRO_API_URL portsuz görünüyor; Mikro'nun verdiği portu (V17=8094, V16=8084) ekleyin. Ham hata: ${raw}`)
        : raw;
      console.warn('Mikro status probe error:', raw, '| base:', MIKRO_API_BASE);
      res.json({ configured: true, connected: false, mode: MIKRO_LOCAL_MODE ? 'local' : 'cloud', apiBase: MIKRO_API_BASE, networkError: netFail, error: hint });
    }
  });
  // ── Salt okuyan Mikro cari araması (şartname `.wf/SARTNAME-mikro-cari-arama.md` A1, 2026-10-17) ─────────────────────────
  /** CariListesiV2'den istenen ve yanıta giren ALTI kolon — hepsi canlıdaki `cari/listesi` FieldName'inde var. WhereStr'de
   *  yalnız `cari_kod`, `cari_unvan1`, `cari_unvan2`, `cari_vdaire_no` kullanılır (`cari_kod` canlıda WHERE'de kullanıldı —
   *  scripts/luca-dekont-aktar.ts; `cari_unvan2` WHERE'de canlıda ÖLÇÜLMEDİ, § 5 / H11: hata zarfı dönerse ad dalı bozuktur).
   *  Müşteri / tedarikçi ayrımı (`cari_baglanti_tipi`) anlamı ölçülmeden süzgece GİRMEZ (§ 6). */
  const CARI_ARAMA_KOLONLARI = ['cari_kod', 'cari_unvan1', 'cari_unvan2', 'cari_vdaire_no', 'cari_EMail', 'cari_CepTel'] as const;
  type CariAramaSatiri = Partial<Record<(typeof CARI_ARAMA_KOLONLARI)[number], string>> & { cari_kod: string; cari_unvan1: string };
  /** Ekranda gösterilen en çok sonuç. Mikro'dan BİR fazlası istenir: 21. satır yalnız taşmayı yoklar, yanıta girmez (H7). */
  const CARI_ARAMA_SINIRI = 20;
  /** WhereStr. Boşluk / nokta / tire atılınca YALNIZ rakam ve 10–11 hane → VKN / TCKN dalı (kart unvanı ticari adla uyuşmayabilir;
   *  kod genelde VKN'nin aynısıdır — H5). Aksi hâlde üç kolonda LIKE (parantezli: sonradan eklenecek koşul OR'u bölmesin).
   *  Rakamlar `\d` ile sınanmış ASCII'dir — dalda kaçış gerekmez; ad dalı TEK kaçış işlevinden geçer (`mikroLikeKacisi`). */
  const cariAramaKosulu = (metin: string): string => {
    const rakamlar = metin.replace(/[\s.-]/g, '');
    if (/^\d{10,11}$/.test(rakamlar)) return `(cari_vdaire_no = '${rakamlar}' OR cari_kod = '${rakamlar}')`;
    const x = mikroLikeKacisi(metin);
    return `(cari_unvan1 LIKE '%${x}%' OR cari_unvan2 LIKE '%${x}%' OR cari_kod LIKE '%${x}%')`;
  };
  /** Mikro satırından yanıt satırı: yalnız altı kolon; dize olmayan / boş değer YOK sayılır (boş dize uydurulmaz). Kodu ya da
   *  unvanı olmayan satır atlanır — ne bağlanabilir ne içe aktarılabilir (istemci tipi `MikroCariItem` ikisini zorunlu sayar). */
  const cariAramaSatiri = (ham: unknown): CariAramaSatiri | null => {
    if (!ham || typeof ham !== 'object') return null;
    const kaynak = ham as Record<string, unknown>;
    const alanlar: Partial<Record<(typeof CARI_ARAMA_KOLONLARI)[number], string>> = {};
    for (const kolon of CARI_ARAMA_KOLONLARI) {
      const deger = kaynak[kolon];
      if (typeof deger === 'string' && deger.trim()) alanlar[kolon] = deger.trim();
    }
    const { cari_kod, cari_unvan1 } = alanlar;
    return cari_kod && cari_unvan1 ? { ...alanlar, cari_kod, cari_unvan1 } : null;
  };
  /** POST /api/mikro/cari/ara — Mikro cari kartlarında ad / kod / VKN araması. YAZMAZ (C5): `leads`, `suppliers`, Mikro aynası
   *  (`mirrorMikroCariler`), `syncLog`, denetim kaydı ve bakım kilidi YOK; günlüğe arama metni ve sonuç yazılmaz. Sonraki adımı
   *  (tedarikçi içe aktarma, adayı bağlama) istemci kendi yetkisiyle `/api/db` üzerinden yazar.
   *  Yanıt: `{ success: true, data, sinirli }`; hata: gövde 400 (iletisiyle), yapılandırılmamış 503 `{ success:false, notConfigured:true }`,
   *  Mikro reddi 502 (HTTP 200 + `IsError` ve zarfsız yanıt da RET'tir — «sonuç yok» sayılmaz, H6), istisna 500 (20 sn zaman aşımı
   *  Türkçe iletiyle). */
  // Kapı (İ2 — yalnız OKUR): `leads` okuma — Mikro cari havuzu tektir (müşteri ve tedarikçi aynı listede). `leads` okuma kümesi iki
  // kutunun yazma kümesini (`suppliers` yazma, `leads` yazma) KAPSAR; çit: mikroRoutes.rolKapisi.test.ts Ç18. Geçen: Yönetici, Müdür,
  // Satış, Muhasebe, Satın Alma. Hız sınırı server.ts `/api/mikro/cari` öneki (mikroLimiter); kimlik yüzeyi izin listesinde YOK.
  app.post('/api/mikro/cari/ara', C.requireAuth, C.requireMfaVerified, C.requireCollectionAccess('leads', 'read'), async (req: Request, res: Response) => {
    const govde = MikroCariAraGovdesi.safeParse(req.body);
    if (!govde.success) return res.status(400).json({ success: false, error: govde.error.issues[0]?.message ?? 'Geçersiz istek gövdesi.' });
    if (!(await getMikroCreds())) return res.status(503).json({ success: false, notConfigured: true });
    try {
      // Süre kapısı çağrıya özel 20 sn (seri-ozet'in `mikroOku`'su paylaşılan bir kapı değil — § 7); Mikro bağlamı gövdenin
      // KÖKÜNDE (liste metodu kalıbı, `inMikro = false`).
      const { ok, data } = await cariListesi({
        FieldName: CARI_ARAMA_KOLONLARI.join(','),
        WhereStr:  cariAramaKosulu(govde.data.metin),
        Sort:      'cari_unvan1',
        Size:      String(CARI_ARAMA_SINIRI + 1),
        Index:     0,
      }, { zamanAsimiMs: 20000 });
      // Başarı ölçütü tam import kalıbı (`import/cari` getir): HTTP hatası / düz metin → ret; zarf yok ya da `IsError` → ret.
      if (!ok || typeof data === 'string') return res.status(502).json({ success: false, error: mikroHata(data) });
      const r0 = ((data as Record<string, unknown> | null)?.result as Record<string, unknown>[] | undefined)?.[0];
      if (!r0 || r0.IsError) return res.status(502).json({ success: false, error: mikroHata(data) });
      // Liste alanı YOKSA boş sonuç (tam import paritesi); alan var ama dizi değilse tanınmayan yanıt — boş sonuç gibi gösterilmez.
      const liste: unknown = mikroData(data).CariListesi ?? [];
      if (!Array.isArray(liste)) return res.status(502).json({ success: false, error: 'Mikro yanıtında cari listesi tanınmadı.' });
      const satirlar = liste.map(cariAramaSatiri).filter((s): s is CariAramaSatiri => s !== null);
      res.json({ success: true, data: satirlar.slice(0, CARI_ARAMA_SINIRI), sinirli: liste.length > CARI_ARAMA_SINIRI });
    } catch (err) {
      // 20 sn süre kapısı (`AbortSignal.timeout` → DOMException name='TimeoutError'): çalışma zamanının İngilizce iletisi
      // («The operation was aborted due to timeout») ekrana gitmez; kullanıcıya ne yapacağı Türkçe söylenir (inceleme 1).
      if (zamanAsimiMi(err)) {
        console.error('Mikro cari araması zaman aşımı (20 sn)');
        return res.status(500).json({ success: false, error: 'Mikro 20 saniyede yanıt vermedi; aramayı daraltıp yeniden deneyin.' });
      }
      const ileti = err instanceof Error ? err.message : String(err);
      console.error('Mikro cari araması hatası:', ileti);   // yalnız ileti — istek gövdesi (arama metni) günlüğe girmez
      res.status(500).json({ success: false, error: ileti });
    }
  });
  /** POST /api/mikro/fatura/kalemler — bir faturanın SATIRLARI (kalemleri).
   *  Body: { seri?: string, sira: number|string, yon: 'gelen'|'giden' }
   *
   *  Mikro Jump'ta fatura açılınca kalemler görülüyor; uygulamada yalnız başlık
   *  vardı (matrah/KDV/toplam). Satırlar STOK_HAREKETLERI'nde; birleştirme
   *  anahtarı fatura import'unda canlıda DOĞRULANMIŞTIR:
   *    sth_evraktip = 4 (satış satırı) / 3 (alış satırı) — yön eşleşmesi ŞART,
   *    çünkü seri boş olduğunda satış ve alış aynı evrak numarasını kullanabiliyor.
   *
   *  Kolon adları çalışma anında şemadan süzülür (mikroKolonlar) — elle yazılan
   *  yanlış bir ad tüm sorguyu öldürmesin (cha_vergi/cha_ettn arıza sınıfı).
   */
  // requireStaff (2026-10-02, sipariş satır süzgeci): yalnız requireAuth'tu — dış rol (B2B / Bayi) /api/db süzgecini bu uçtan aşıyordu (sıra numarasıyla herhangi bir faturanın kalemleri).
  app.post('/api/mikro/fatura/kalemler', C.requireAuth, C.requireStaff, C.mikroLimiter, async (req: Request, res: Response) => {
    if (!(await getMikroCreds())) return res.status(503).json({ success: false, notConfigured: true });

    const sira = String(req.body?.sira ?? '').trim();
    if (!/^\d{1,12}$/.test(sira)) return res.status(400).json({ success: false, error: 'Geçerli bir evrak sıra no gerekli.' });
    // Seri harf/rakam olabilir; SQL'e girdiği için katı süz (enjeksiyon yüzeyi yok).
    const seri = String(req.body?.seri ?? '').trim();
    if (seri && !/^[A-Za-z0-9]{0,20}$/.test(seri)) return res.status(400).json({ success: false, error: 'Geçersiz evrak seri.' });
    const evrakTip = req.body?.yon === 'gelen' ? 3 : 4;

    // İstenen kolonlar — şemada olmayanlar düşürülür (ad TAHMİN EDİLMEZ).
    const istenen = ['sth_stok_kod', 'sth_miktar', 'sth_birim_pntr', 'sth_tutar',
                     'sth_vergi', 'sth_vergi_pntr', 'sth_iskonto1', 'sth_aciklama',
                     'sth_evrakno_seri', 'sth_evrakno_sira', 'sth_tarih', 'sth_satir_no'];
    const sthCols = await mikroKolonlar('STOK_HAREKETLERI');
    const sthSet  = new Set(sthCols.map(c => c.toLowerCase()));
    // İskonto/masraf kolonları ŞEMADAN (ad tahmini yok): yalnız `sth_iskonto1` isteniyordu — fatura altı iskontosunun
    // düştüğü diğer alanlar modala hiç gelmiyor, kalem tutarı BRÜT basılıyordu (2026-09-18). Net hesap lib/stokFiyat.
    const iskMas = sthCols.filter(c => /^sth_(iskonto|masraf)\d+$/i.test(c));
    const secim = sthCols.length
      ? [...new Set([...istenen.filter(c => sthSet.has(c.toLowerCase())), ...iskMas])]
      : istenen;
    if (!secim.length) return res.status(502).json({ success: false, error: 'STOK_HAREKETLERI şeması okunamadı.' });

    // Satır sırası: sth_satir_no varsa gerçek kalem sırası; yoksa sth_Guid ile
    // en azından DETERMİNİSTİK sırala (sayfa yenilendikçe sıra değişmesin).
    const siralama = sthSet.has('sth_satir_no') ? 'sth.sth_satir_no'
                   : sthSet.has('sth_guid')     ? 'sth.sth_Guid' : 'sth.sth_stok_kod';

    // Ürün adı ayrı tabloda (STOKLAR). Kolon yoksa JOIN'siz devam et — kalemler
    // ürün adı olmadan da gösterilir, sorgunun tamamı ölmesin.
    const stoCols  = await mikroKolonlar('STOKLAR');
    const stoSet   = new Set(stoCols.map(c => c.toLowerCase()));
    const adVar    = stoSet.has('sto_isim') && stoSet.has('sto_kod');
    // Birim ADI (2026-08-31 kullanıcı isteği: "BİRİM'i de ekle"): sth_birim_pntr
    // 1-3 arası bir işaretçidir, adı STOKLAR'daki sto_birimX_ad kolonundadır.
    // Kolonlar şemadan doğrulanır — yoksa birim alanı hiç üretilmez (tahmin yok).
    const birimKolonlari = adVar
      ? ['sto_birim1_ad', 'sto_birim2_ad', 'sto_birim3_ad'].filter(c => stoSet.has(c))
      : [];

    try {
      const { rows, hata } = await mikroSql(
        `SELECT ${secim.map(c => `sth.${c}`).join(', ')}` +
        (adVar ? ', sto.sto_isim AS urunAdi' : '') +
        birimKolonlari.map(c => `, sto.${c}`).join('') + ' ' +
        'FROM STOK_HAREKETLERI sth ' +
        (adVar ? 'LEFT JOIN STOKLAR sto ON sto.sto_kod = sth.sth_stok_kod ' : '') +
        `WHERE sth.sth_evraktip = ${evrakTip} AND sth.sth_evrakno_sira = ${sira} ` +
        `AND ISNULL(sth.sth_evrakno_seri, '') = '${seri}' ` +
        `ORDER BY ${siralama}`,
      );
      if (hata) return res.status(502).json({ success: false, error: hata });
      // Birimi sunucuda çöz — istemci işaretçi aritmetiği bilmesin.
      // Gövde tek kaynakta (server/mikro/eslemeFatura.kalemleriBirimle).
      const birimli = kalemleriBirimle(rows);
      res.json({ success: true, kalemler: birimli, total: birimli.length });
    } catch (err) {
      console.error('[fatura/kalemler]', err);
      res.status(500).json({ success: false, error: 'Fatura kalemleri alınamadı.' });
    }
  });
  /** GET /api/mikro/cari-hareket/turler — bu firmanın GERÇEKTEN kullandığı
   *  cari hareket türleri (cha_evrak_tip dağılımı) + her tür için örnek alan
   *  değerleri.
   *
   *  Neden: Mikro'da onlarca evrak tipi var ama her firma birkaçını kullanır.
   *  Dekont ekranına sabit bir tür listesi gömmek tahmin olurdu; bunun yerine
   *  kullanıcının kendi verisinden okuyoruz. Örnek alanlar da dönüyor ki
   *  DekontKaydetV2 gövdesini onların kullandığı kalıba göre dolduralım.
   */
  // Rol kapısı (2026-10-10): yalnız kimlikti.
  // Karar turu (2026-10-11, K2): İ2 — uç Mikro cari hareketlerini yalnız OKUR → `mikroCariHareketler` okuma kapısı; kilitlenen: Satış, Satın Alma (bilerek). Tek çağıranı dekont penceresi; o pencereyi açan düğme aynı rollerde çizilmez (K3-a).
  app.get('/api/mikro/cari-hareket/turler', C.requireAuth, C.requireCollectionAccess('mikroCariHareketler', 'read'), C.mikroLimiter, async (_req: Request, res: Response) => {
    if (!(await getMikroCreds())) return res.status(503).json({ success: false, notConfigured: true });
    try {
      const { rows, hata } = await mikroSql(
        `SELECT cha_evrak_tip, cha_cinsi, cha_tip, ` +
        `COUNT(*) AS adet, MIN(cha_evrakno_seri) AS ornekSeri, ` +
        `MIN(cha_cari_cins) AS ornekCariCins, MIN(cha_d_cins) AS ornekDovizCins ` +
        `FROM CARI_HESAP_HAREKETLERI ` +
        `GROUP BY cha_evrak_tip, cha_cinsi, cha_tip ` +
        `ORDER BY COUNT(*) DESC`,
      );
      if (hata) return res.status(502).json({ success: false, error: hata });
      res.json({ success: true, turler: rows });
    } catch (err) {
      console.error('[cari-hareket/turler]', err);
      res.status(500).json({ success: false, error: 'Hareket türleri okunamadı.' });
    }
  });
  /** GET /api/mikro/cari-hareket/:cariKod — tek carinin TÜM hesap hareketleri.
   *
   *  Neden: CariEkstrePanel.tsx eskiden onSnapshot(collection(db,'mikroCariHareketler'),
   *  where('cha_kod','==',cariKod)) kullanıyordu — dbClient shim'de where() SUNUCUDA
   *  değil İSTEMCİDE filtreleniyor (src/lib/dbClient.ts onSnapshot: stream.getDocs(coll)
   *  TÜM koleksiyonu döker, applyConstraints tarayıcıda filtreler). mikroCariHareketler
   *  şirket-geneli tüm carilerin tüm hareketlerini tuttuğundan, TEK cari ekstresi
   *  açılırken şirketin TÜM Mikro cari hareket geçmişi tarayıcıya indiriliyordu —
   *  "çok yavaş" şikayetinin sebebi (2026-08-13). Filtre burada, sunucuda, sadece
   *  bu tenant'ın verisi üstünde (loadCompanyDocs zaten companyId'ye göre daralt-
   *  ıyor) yapılıyor; tele yalnız eşleşen satırlar gidiyor. Canlılık (yeni hareket
   *  gelince otomatik güncelleme) kayboluyor — kısa süreli açılan bir detay ekranı
   *  için kabul edilebilir bir ödün, aynı /api/reports/stok-fiyat-karsilastirma/:sku/detay
   *  deseniyle tutarlı.
   */
  app.get('/api/mikro/cari-hareket/:cariKod', C.requireAuth, C.requireCollectionAccess('mikroCariHareketler', 'read'), async (req: Request, res: Response) => {
    try {
      const cariKod = String(req.params['cariKod'] || '').trim();
      if (!cariKod) return res.status(400).json({ success: false, error: 'cariKod gerekli.' });
      const cid = await C.getUserCompanyId((req as Request & { uid?: string }).uid || '');
      const docs = await C.loadCompanyDocs('mikroCariHareketler', cid);
      const satirlar = docs.filter(d => String(d.cha_kod ?? '').trim() === cariKod);
      res.json({ success: true, cariKod, satirlar, toplam: satirlar.length });
    } catch (e) {
      res.status(500).json({ success: false, error: e instanceof Error ? e.message : String(e) });
    }
  });
}
