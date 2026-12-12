/**
 * istemciHatasiRoutes.ts — tarayıcı hata bildirimi (YY-1.1, K1 · K2 · K5 · K6; 12.12.2026). İKİ uç:
 *
 *  • `POST /api/istemci-hatasi` — TEK yazan. `requireAuth` arkasında; `companyId`, `userId`, `rol` SUNUCUDA damgalanır (gövdedeki aynı adlı
 *    alanlar yok sayılır). Dış rol (Bayi / B2B) bildirebilir: yol YALNIZ `DIS_ROL_IZINLI_YOLLAR`'dadır (`src/lib/kimlikYuzeyi.ts`); rolsüz
 *    hesap 403 `ROL_YOK` alır. Kiracı `GET` ile AYNI çözücüden gelir (`reqCompanyId`); çözücü boş dönerse kayıt YAZILMAZ (202 `kiraci-yok`).
 *    Günlük tavan, ÖNCE kullanıcı başına (çekirdek 50 / gürültü 20), SONRA kiracı başına (çekirdek 400 / gürültü 100): aşımda kayıt YAZILMAZ
 *    (202 `gunluk-tavan`); kullanıcı tavanına takılan istek kiracı kovasından düşmez. Dış rol (Bayi / B2B) bildirimi `tur` ne olursa olsun
 *    GÜRÜLTÜ kovasında sayılır (`bildirimKovasi`); çekirdek ve gürültü AYRI kova — `istemciHatasiTavan.ts`. Sunucu yazarı SSE yayını YAPMAZ
 *    (`broadcastDocChange` çağrılmaz): kayıt yalnız Yönetici kartının GET ucundan okunur.
 *  • `GET /api/istemci-hatalari` — Yönetici kartı: en yeni 100 kayıt + son 24 saat ve 7 gün için sekme × sürüm sayımları. `requireAuth` +
 *    `requireMfaVerified`; yetki `isAllowed(rol, 'clientErrors', 'read')` (elle rol listesi YOK). Kiracı süzgeci KATI eşitlik: etiketsiz
 *    eski belge (kiracı alanı olmayan) hiçbir kiracıya dönmez (`/api/db`'nin `OR NOT (data ? 'companyId')` kolu burada YOK).
 *
 * ARA KATMAN SIRASI (`server.ts`; tek doğru sıra): IP sel koruması → `app.use('/api/istemci-hatasi', istemciHataLimiter, …ayrıştırıcı)`
 * (genel `apiLimiter`'dan ve genel `express.json`'dan ÖNCE) → bu modülün rotaları (`requireAuth` + işleyici, `trafikRoutes` yanında).
 * Sınırlayıcı kimlikten ÖNCE: kimliksiz sel belirteç doğrulamasına ve işleyiciye ulaşmaz. Ayrıştırıcı 16 KB'tır ve KENDİ hatalarını JSON
 * ile yanıtlar (genel yakalayıcı `entity.too.large`'ı 500'e çevirirdi). Uç genel `apiLimiter` kovasından MUAFTIR (istemciIp.ts).
 *
 * Bağımlılıklar açık bağlam nesnesiyle gelir (`import` değil: server.ts bu modülü import eder; ters yön döngü olurdu).
 */
import express, { type Express, type NextFunction, type Request, type RequestHandler, type Response } from 'express';
import { isAllowed, type AppRole } from '../../lib/rbac.js';
import { HATA_GOVDE_SINIRI_BAYT, type IstemciHatalariYaniti, type IstemciHatasiSayimi } from '../../lib/istemciHatasi.js';
import { CEKIRDEK_HATA_SQL, bildirimKovasi, eskiSemayiEsle, istemciHatasiBelgesi } from '../istemciHatasiBelgesi.js';
import { bugununAnahtari, istanbulGunBaslangici, istemciHatasiAyarlari, kullaniciSayaci, tavanSayaci, type GunlukTavan, type TavanSonucu } from '../istemciHatasiTavan.js';

/** `docs` tablosuna ham sorgu (pg.Pool buna uyar). */
export interface IstemciHatasiHavuzu {
  query: (sql: string, params?: unknown[]) => Promise<{ rows: Array<Record<string, unknown>> }>;
}

/** server.ts'ten ihtiyaç duyulan HER ŞEY — açık liste. */
export interface IstemciHatasiRouteCtx {
  getPgPool: () => IstemciHatasiHavuzu | null;
  requireAuth: RequestHandler;
  requireMfaVerified: RequestHandler;
  /** `users/<uid>.role` (60 sn önbellekli). */
  getUserRole: (uid: string) => Promise<AppRole | null>;
  /**
   * Kiracı çözücüsü (`reqCompanyId` = `getUserCompanyId`): `users/<uid>.companyId`, yoksa kullanıcının kendi kimliği (kiracının sahibi). POST ve
   * GET AYNI çözücüyü kullanır: yazılan kayıt, aynı hesabın kartında görünen kayıttır (D1-b).
   */
  reqCompanyId: (req: Request) => Promise<string>;
  genDocId: () => string;
}

/** Bu yolun gövde ayrıştırıcısının bağlandığı yol (server.ts `app.use(ISTEMCI_HATASI_YOLU, …)`; rota gövdesi aşağıda ayrıca LİTERAL yazılıdır). */
export const ISTEMCI_HATASI_YOLU = '/api/istemci-hatasi';
const GOVDE_SINIRI = `${HATA_GOVDE_SINIRI_BAYT / 1024}kb`;

/** 16 KB gövde ayrıştırıcısı + YALNIZ kendi hatalarını yanıtlayan hata ara katmanı (kalanı genel yakalayıcıya). Emsal: stokKodGocuRoutes. */
export function istemciHatasiGovdeAyristiricisi(): Array<RequestHandler | ((err: unknown, req: Request, res: Response, next: NextFunction) => void)> {
  return [
    express.json({ limit: GOVDE_SINIRI }),
    (err: unknown, _req: Request, res: Response, next: NextFunction): void => {
      const tur = err && typeof err === 'object' ? (err as { type?: unknown }).type : undefined;
      if (tur === 'entity.parse.failed') { res.status(400).json({ error: 'Gövde JSON olarak okunamadı.' }); return; }
      if (tur === 'entity.too.large') { res.status(413).json({ error: `Gövde çok büyük (en çok ${GOVDE_SINIRI}).` }); return; }
      next(err);
    },
  ];
}

const LISTE_SINIRI = 100;
const mesaj = (e: unknown): string => (e instanceof Error ? e.message : String(e)).replace(/\s+/g, ' ').slice(0, 300);

/** Kiracının İstanbul günündeki kayıt sayısı, kova başına (sayaç tohumu; eski şemalı kayıtlar `kind` ile). */
async function gunlukMevcut(havuz: IstemciHatasiHavuzu, kiraci: string, gun: string): Promise<GunlukTavan> {
  const { rows } = await havuz.query(
    `SELECT COALESCE(data->>'tur', data->>'kind', '') AS tur, COALESCE(data->>'rol', '') AS rol, count(*)::int AS n FROM docs
      WHERE coll = 'clientErrors' AND data->>'companyId' = $1 AND updated_at >= $2::timestamptz GROUP BY 1, 2`,
    [kiraci, istanbulGunBaslangici(gun).toISOString()]);
  const sayi: GunlukTavan = { cekirdek: 0, gurultu: 0 };
  for (const r of rows) sayi[bildirimKovasi(r.tur, r.rol)] += Number(r.n);
  return sayi;
}

export function istemciHatasiRoutes(app: Express, C: IstemciHatasiRouteCtx): void {
  const sayac = tavanSayaci();
  const kullanici = kullaniciSayaci();

  app.post('/api/istemci-hatasi', C.requireAuth, async (req: Request, res: Response) => {
    try {
      const uid = (req as Request & { uid?: string }).uid ?? '';
      // 1) Gövde (tip → süz → kırp). Geçersiz gövde tavandan DÜŞMEZ; kiracı çözümünden ÖNCE reddedilir.
      const sonuc = istemciHatasiBelgesi(req.body, { companyId: '', userId: uid, rol: '' });
      if (!sonuc.ok) { res.status(400).json({ error: sonuc.hata }); return; }
      // 2) Kiracı: GET ile aynı çözücü; boş dönerse kayıt yazılmaz.
      const kiraci = await C.reqCompanyId(req);
      if (!kiraci) { res.status(202).json({ kaydedildi: false, neden: 'kiraci-yok' }); return; }
      const havuz = C.getPgPool();
      if (!havuz) { res.status(503).json({ error: 'Veritabanı hazır değil.' }); return; }
      const rol = (await C.getUserRole(uid)) ?? '';
      const belge = { ...sonuc.belge, companyId: kiraci, rol };
      // 3) Günlük tavan: ÖNCE kullanıcı (tek hesap ortak tavanı doldurmasın), SONRA kiracı. Dış rol `tur` ne olursa olsun gürültü kovasındadır.
      //    Kiracı için ilk görülen (kiracı, gün) o günün kayıtlarından tohumlanır; kontrol + artırma tek senkron adım. Kullanıcı tavanına takılan
      //    istek kiracı kovasına HİÇ dokunmaz; kiracıya takılan ya da yazımı başarısız olan istek kullanıcı payını geri verir.
      const kova = bildirimKovasi(belge.tur, rol);
      const kullaniciGunu = bugununAnahtari();
      if (kullanici.dene(uid, kova, kullaniciGunu, istemciHatasiAyarlari.kullaniciGunlukTavan) === 'dolu') {
        res.status(202).json({ kaydedildi: false, neden: 'gunluk-tavan' });
        return;
      }
      const kullaniciIade = (): void => kullanici.iade(uid, kova, kullaniciGunu);
      let gun = bugununAnahtari();
      let tavan: TavanSonucu;
      try {
        tavan = sayac.dene(kiraci, kova, gun, istemciHatasiAyarlari.gunlukTavan);
        if (tavan === 'tohumsuz') {
          sayac.tohumla(kiraci, gun, await gunlukMevcut(havuz, kiraci, gun));
          gun = bugununAnahtari();                                       // tohum sorgusu gece yarısını geçtiyse yeni günle yeniden dene
          if (!sayac.tohumlu(kiraci, gun)) sayac.tohumla(kiraci, gun, await gunlukMevcut(havuz, kiraci, gun));
          tavan = sayac.dene(kiraci, kova, gun, istemciHatasiAyarlari.gunlukTavan);
        }
      } catch (e) { kullaniciIade(); throw e; }
      if (tavan !== 'tamam') {
        kullaniciIade();
        if (tavan === 'dolu') { res.status(202).json({ kaydedildi: false, neden: 'gunluk-tavan' }); return; }
        res.status(503).json({ error: 'Hata kaydı şu anda yazılamıyor.' });
        return;
      }
      // 4) Yaz (SSE yayını YOK). Yazım başarısızsa ayrılan yer geri verilir.
      try {
        await havuz.query('INSERT INTO docs (coll, id, data) VALUES ($1, $2, $3::jsonb)', ['clientErrors', C.genDocId(), JSON.stringify(belge)]);
      } catch (e) {
        sayac.iade(kiraci, kova, gun);
        kullaniciIade();
        throw e;
      }
      res.json({ kaydedildi: true });
    } catch (e) {
      console.error('[istemci-hatasi] yazılamadı:', mesaj(e));
      if (!res.headersSent) res.status(500).json({ error: 'Hata kaydı yazılamadı.' });
    }
  });

  app.get('/api/istemci-hatalari', C.requireAuth, C.requireMfaVerified, async (req: Request, res: Response) => {
    try {
      const uid = (req as Request & { uid?: string }).uid ?? '';
      const rol = await C.getUserRole(uid);
      if (!isAllowed(rol, 'clientErrors', 'read')) { res.status(403).json({ error: 'Bu kayıtları görme yetkiniz yok.' }); return; }
      const havuz = C.getPgPool();
      if (!havuz) { res.status(503).json({ error: 'Veritabanı hazır değil.' }); return; }
      const kiraci = await C.reqCompanyId(req);
      // KATI eşitlik: etiketsiz eski belge hiçbir kiracıya dönmez.
      const [liste, sayim] = await Promise.all([
        havuz.query(
          `SELECT id, data, updated_at FROM docs WHERE coll = 'clientErrors' AND data->>'companyId' = $1 ORDER BY updated_at DESC, id DESC LIMIT ${LISTE_SINIRI}`,
          [kiraci]),
        // Tek sorgu, 7 günle sınırlı pencere: 7 günlük toplam + 24 saatlik süzülmüş toplam; sekme / sürüm boşsa `bilinmiyor`.
        havuz.query(
          `SELECT COALESCE(NULLIF(data->>'sekme', ''), 'bilinmiyor') AS sekme,
                  COALESCE(NULLIF(data->>'surum', ''), 'bilinmiyor') AS surum,
                  count(*)::int AS g7,
                  (count(*) FILTER (WHERE ${CEKIRDEK_HATA_SQL}))::int AS c7,
                  (count(*) FILTER (WHERE updated_at > now() - interval '24 hours'))::int AS g24,
                  (count(*) FILTER (WHERE updated_at > now() - interval '24 hours' AND ${CEKIRDEK_HATA_SQL}))::int AS c24
             FROM docs WHERE coll = 'clientErrors' AND data->>'companyId' = $1 AND updated_at > now() - interval '7 days'
            GROUP BY 1, 2`,
          [kiraci]),
      ]);
      const kayitlar = liste.rows.map(r => {
        const veri = r.data !== null && typeof r.data === 'object' ? (r.data as Record<string, unknown>) : {};
        return eskiSemayiEsle(String(r.id), veri, new Date(r.updated_at as string | Date).toISOString());
      });
      const satirlar = (toplam: 'g7' | 'g24', cekirdek: 'c7' | 'c24'): IstemciHatasiSayimi[] =>
        sayim.rows
          .filter(r => Number(r[toplam]) > 0)
          .map(r => ({ sekme: String(r.sekme), surum: String(r.surum), sayi: Number(r[toplam]), cekirdek: Number(r[cekirdek]) }))
          .sort((a, b) => b.sayi - a.sayi || a.sekme.localeCompare(b.sekme, 'tr') || a.surum.localeCompare(b.surum));
      const yanit: IstemciHatalariYaniti = { kayitlar, sayimlar: { son24Saat: satirlar('g24', 'c24'), son7Gun: satirlar('g7', 'c7') } };
      res.setHeader('Cache-Control', 'no-store');
      res.json(yanit);
    } catch (e) {
      console.error('[istemci-hatalari] okunamadı:', mesaj(e));
      if (!res.headersSent) res.status(500).json({ error: 'Hata kayıtları okunamadı.' });
    }
  });
}
