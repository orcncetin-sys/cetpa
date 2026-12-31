/**
 * makbuzEkleriRoutes.ts: makbuzun firmaya özel ekleri (kaşe ve imza görseli, ticaret sicil no, slogan, kısa ad) —
 * `GET` / `PUT /api/firma-kimligi/makbuz-ekleri` (şartname «Tahsilat makbuzu» MK15).
 *
 * `settings`'e YAZILMAZ (genel ayar listesi ve canlı akış yayar): `makbuzEkleri/{kiracı}` sunucuya özel koleksiyondur; yalnız bu
 * iki uç ve makbuzun `basim` ucu okur. KAPI yalnız Yönetici ya da süper yönetici (`settings` yazma kapısı Müdür'e de açık).
 *
 * İstemci PUT'u `X-Cetpa-Method` ile tüneller (öndeki IIS düz fiili keser).
 *
 * GÖVDE AYRIŞTIRICISI: görsel genel 100 KB sınırını aşar; bu yol için 700 KB'lık ayrıştırıcı GENEL `express.json`'dan ÖNCE
 * bağlanır (server.ts; `bankaEkstreGovdeAyristiricisi` deseni).
 */
import express, { type Express, type NextFunction, type Request, type RequestHandler, type Response } from 'express';
import { z } from 'zod';
import { yalnizYoneticiMi, type AppRole } from '../../lib/rbac.js';
import type { AdminDbLike } from '../adminDbTypes.js';
import { gorselBasligiOku } from '../gorselBasligi.js';

export const MAKBUZ_EKLERI_YOLU = '/api/firma-kimligi/makbuz-ekleri';
export const MAKBUZ_EKLERI_KOLEKSIYONU = 'makbuzEkleri';
/** Çözülmüş görsel: en çok 400 KB, en çok 2000 × 1000 px. */
const GORSEL_EN_COK_BAYT = 400 * 1024;
const GORSEL_EN_COK_EN = 2000;
const GORSEL_EN_COK_BOY = 1000;

export function makbuzEkleriGovdeAyristiricisi(): Array<RequestHandler | ((err: unknown, req: Request, res: Response, next: NextFunction) => void)> {
  return [
    express.json({ limit: '700kb' }),
    (err: unknown, _req: Request, res: Response, next: NextFunction): void => {
      const tur = err && typeof err === 'object' ? (err as { type?: unknown }).type : undefined;
      if (tur === 'entity.parse.failed') { res.status(400).json({ success: false, error: 'Gövde JSON olarak okunamadı.' }); return; }
      if (tur === 'entity.too.large') { res.status(413).json({ success: false, error: 'Gövde çok büyük (görsel en çok 400 KB).' }); return; }
      next(err);
    },
  ];
}

export interface MakbuzEkleri { kase: string | null; sicilNo: string | null; slogan: string | null; kisaAd: string | null }

/** Kiracının ekleri, istemciye giden biçimde (görsel veri adresi). Belge yoksa hepsi `null`. */
export async function makbuzEkleriOku(db: AdminDbLike, cid: string): Promise<MakbuzEkleri> {
  const snap = await db.collection(MAKBUZ_EKLERI_KOLEKSIYONU).doc(cid).get();
  const d = (snap.exists ? snap.data() : undefined) ?? {};
  const metin = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null);
  const kase = d.kase as { tur?: unknown; veri?: unknown } | null | undefined;
  const tur = metin(kase?.tur), veri = metin(kase?.veri);
  return {
    kase: tur && veri ? `data:${tur};base64,${veri}` : null,
    sicilNo: metin(d.sicilNo), slogan: metin(d.slogan), kisaAd: metin(d.kisaAd),
  };
}

/** Kırpılır; boş metin `null` (siler). Gönderilmeyen alan `undefined` kalır (DEĞİŞMEZ). */
const ekMetni = (enCok: number) => z.string().trim().max(enCok).transform(s => s || null).nullable().optional();
const Govde = z.strictObject({
  kase: z.string().nullable().optional(),
  sicilNo: ekMetni(40),
  slogan: ekMetni(80),
  kisaAd: ekMetni(40),
});

type KaseSonucu = { kase: { tur: string; veri: string } } | { hata: string };
function kaseCoz(veri: string): KaseSonucu {
  if (veri.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(veri)) return { hata: 'Görsel okunamadı.' };
  const bayt = Buffer.from(veri, 'base64');
  if (bayt.length > GORSEL_EN_COK_BAYT) return { hata: 'Görsel en çok 400 KB olabilir.' };
  const baslik = gorselBasligiOku(bayt);
  if (!baslik) return { hata: 'Yalnız PNG ya da JPEG görsel yüklenebilir.' };
  if (baslik.en > GORSEL_EN_COK_EN || baslik.boy > GORSEL_EN_COK_BOY) return { hata: 'Görsel en çok 2000 × 1000 piksel olabilir.' };
  return { kase: { tur: baslik.tur, veri } };
}

export interface MakbuzEkleriRouteCtx {
  getAdminDb: () => AdminDbLike;
  requireAuth: RequestHandler;
  requireMfaVerified: RequestHandler;
  getUserRole: (uid: string) => Promise<AppRole | null>;
  isSuperAdmin: (req: Request) => boolean;
  reqCompanyId: (req: Request) => Promise<string>;
}

export function makbuzEkleriRoutes(app: Express, C: MakbuzEkleriRouteCtx): void {
  const yoneticiKapisi: RequestHandler = async (req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      if (yalnizYoneticiMi(await C.getUserRole((req as Request & { uid?: string }).uid || ''), C.isSuperAdmin(req))) { next(); return; }
      res.status(403).json({ success: false, error: 'Makbuz eklerini yalnız Yönetici görebilir ve değiştirebilir.' });
    } catch (e) {
      console.error('[makbuz-ekleri]', e instanceof Error ? e.message : String(e));
      res.status(500).json({ success: false, error: 'Yetki okunamadı.' });
    }
  };

  app.get(MAKBUZ_EKLERI_YOLU, C.requireAuth, C.requireMfaVerified, yoneticiKapisi, async (req: Request, res: Response) => {
    try {
      res.json({ success: true, ek: await makbuzEkleriOku(C.getAdminDb(), await C.reqCompanyId(req)) });
    } catch (e) {
      console.error('[makbuz-ekleri]', e instanceof Error ? e.message : String(e));
      res.status(500).json({ success: false, error: 'Makbuz ekleri okunamadı.' });
    }
  });

  app.put(MAKBUZ_EKLERI_YOLU, C.requireAuth, C.requireMfaVerified, yoneticiKapisi, async (req: Request, res: Response) => {
    // Gövdeden değer ya da bilinmeyen anahtarın adı yankılanmaz: yalnız ilk sorunun yolu döner.
    const cozum = Govde.safeParse(req.body);
    if (!cozum.success) {
      res.status(400).json({ success: false, error: 'Makbuz ekleri gövdesi geçersiz.', alan: cozum.error.issues[0].path.join('.') });
      return;
    }
    const { kase, ...metinler } = cozum.data;
    // Yalnız gövdede bulunan anahtarlar yazılır.
    const yama: Record<string, unknown> = Object.fromEntries(Object.entries(metinler).filter(([, v]) => v !== undefined));
    if (kase === null) yama.kase = null;
    else if (kase !== undefined) {
      const sonuc = kaseCoz(kase);
      if ('hata' in sonuc) { res.status(400).json({ success: false, error: sonuc.hata, alan: 'kase' }); return; }
      yama.kase = sonuc.kase;
    }
    try {
      const cid = await C.reqCompanyId(req);
      const db = C.getAdminDb();
      // `set(merge)`, `update` DEĞİL: belge yokken `update` sessizce hiçbir şey yazmaz.
      await db.collection(MAKBUZ_EKLERI_KOLEKSIYONU).doc(cid).set({ ...yama, guncellendi: new Date().toISOString() }, { merge: true });
      res.json({ success: true, ek: await makbuzEkleriOku(db, cid) });
    } catch (e) {
      console.error('[makbuz-ekleri]', e instanceof Error ? e.message : String(e));
      res.status(500).json({ success: false, error: 'Makbuz ekleri kaydedilemedi.' });
    }
  });
}
