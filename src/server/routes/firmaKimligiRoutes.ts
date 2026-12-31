/**
 * firmaKimligiRoutes.ts — `GET /api/firma-kimligi`: çağıranın kiracısının firma kimliği (kapalı listede dokuz alan) + saf
 * seçici ve envanter ölçümünün doluluk yardımcıları.
 *
 * NEDEN AYRI UÇ: ayar nesnesinde düz metin sır alanları var; Şirket Bilgileri formu bütün nesneyi değil yalnız bu listeyi alır
 * (utils/noktaYolluYama.ts başlığı). Salt okuma, yan etki yok.
 *
 * Bağımlılıklar bağlam nesnesiyle gelir: server.ts bu modülü içe aktardığı için ters yönde `import` döngü olurdu.
 */
import type { Express, Request, Response, RequestHandler } from 'express';
import type { AdminDbLike } from '../adminDbTypes.js';
import { hataSinifi } from '../acilisTani.js';
import { AYAR_AYRACI } from '../../lib/tenantErisim.js';

/** Yanıta girebilen alanların TAMAMI. Ayar nesnesindeki başka hiçbir alan dönmez. */
export const FIRMA_KIMLIGI_ALANLARI = [
  'companyName', 'taxNo', 'taxOffice', 'address', 'email', 'phone', 'iban', 'website', 'signature',
] as const;
export type FirmaKimligiAlani = (typeof FIRMA_KIMLIGI_ALANLARI)[number];
export type FirmaKimligi = Record<FirmaKimligiAlani, string | null>;

/** Süper yönetici panelinin kopyasında (`<kiracı>__companyProfile`) imza yoktur. */
const PROFIL_ALANLARI = FIRMA_KIMLIGI_ALANLARI.filter(a => a !== 'signature');

const nesneMi = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/**
 * Alanları taşıyan NESNEDEN (belgeden değil: `__app` ve genel kopyada `companySettings`, profil belgesinde belgenin kendisi)
 * dokuz alanı seçer. Kayıtlı ve dize ise kırpılmış hâli; değilse (boş / yalnız boşluk dâhil) `null`.
 */
export function firmaKimligiSec(alanNesnesi: unknown): FirmaKimligi {
  const kaynak = nesneMi(alanNesnesi) ? alanNesnesi : {};
  const al = (alan: FirmaKimligiAlani): string | null => {
    const deger = kaynak[alan];
    return typeof deger === 'string' && deger.trim() !== '' ? deger.trim() : null;
  };
  return {
    companyName: al('companyName'), taxNo: al('taxNo'), taxOffice: al('taxOffice'), address: al('address'), email: al('email'),
    phone: al('phone'), iban: al('iban'), website: al('website'), signature: al('signature'),
  };
}

// ── Envanter ölçümü (GET /api/ops/envanter): yalnız DOLU MU, değer dönmez ───────────────────────────────────────────────
export interface KaynakDolulugu { belgeVar: boolean; alanlar: Partial<Record<FirmaKimligiAlani, boolean>> }
/** Kaynak `null`: okunamadı ya da kiracı gerektiren kaynakta kiracı çözülemedi. */
export interface FirmaKimligiOlcumu {
  kiraciCozuldu: boolean;
  kiraci: KaynakDolulugu | null;
  genel: KaynakDolulugu | null;
  profil: KaynakDolulugu | null;
}

/** Fırlatmaz. Günlüğe yalnız hata sınıfı yazılır (ileti, belge kimliği, değer yazılmaz). */
export async function firmaKimligiOlc(C: {
  getAdminDb: () => AdminDbLike;
  serverTenantId?: () => Promise<string>;
}): Promise<FirmaKimligiOlcumu> {
  const gunle = (e: unknown): void => {
    console.error('[/api/ops/envanter]', 'firmaKimligi', hataSinifi(e instanceof Error ? e.message : String(e)) ?? 'diger');
  };
  let kiraciKimligi = '';
  try {
    kiraciKimligi = C.serverTenantId ? await C.serverTenantId() : '';
  } catch (e) {
    gunle(e);
  }
  const oku = async (
    belgeKimligi: string, alanlar: readonly FirmaKimligiAlani[], ustDuzey: boolean,
  ): Promise<KaynakDolulugu | null> => {
    try {
      const db = C.getAdminDb();
      if (!db) return null;
      const snap = await db.collection('settings').doc(belgeKimligi).get();
      const belge = snap.exists ? snap.data() : undefined;
      const secilen = firmaKimligiSec(ustDuzey ? belge : belge?.companySettings);
      return { belgeVar: snap.exists, alanlar: Object.fromEntries(alanlar.map(a => [a, secilen[a] !== null])) };
    } catch (e) {
      gunle(e);
      return null;
    }
  };
  return {
    kiraciCozuldu: kiraciKimligi !== '',
    kiraci: kiraciKimligi ? await oku(`${kiraciKimligi}${AYAR_AYRACI}app`, FIRMA_KIMLIGI_ALANLARI, false) : null,
    genel: await oku('app', FIRMA_KIMLIGI_ALANLARI, false),
    profil: kiraciKimligi ? await oku(`${kiraciKimligi}${AYAR_AYRACI}companyProfile`, PROFIL_ALANLARI, true) : null,
  };
}

/**
 * Çağıranın kiracısının firma kimliği (bu uç ve makbuzun `basim` ucu AYNI kuralı kullanır). KİRACI: `<kiracı>__app`. Belge YOKSA
 * eski genel `settings/app` yalnız sunucunun KENDİ kiracısı için okunur (başka firmanın bilgisi sızmaz). Düşme belge
 * düzeyindedir: kiracı belgesi varsa alan bazında genel kopyaya bakılmaz.
 */
export async function firmaKimligiOku(db: AdminDbLike, cid: string, serverTenantId: () => Promise<string>): Promise<FirmaKimligi> {
  const ayarlar = db.collection('settings');
  let snap = await ayarlar.doc(`${cid}${AYAR_AYRACI}app`).get();
  if (!snap.exists) {
    const sunucuKiracisi = await serverTenantId();
    if (sunucuKiracisi && cid === sunucuKiracisi) snap = await ayarlar.doc('app').get();
  }
  return firmaKimligiSec(snap.exists ? snap.data()?.companySettings : undefined);
}

/** server.ts'ten ihtiyaç duyulan her şey — açık liste. */
export interface FirmaKimligiRouteCtx {
  getAdminDb: () => AdminDbLike;
  requireAuth: RequestHandler;
  requireMfaVerified: RequestHandler;
  requireCollectionAccess: (coll: string, op: 'read') => RequestHandler;
  getUserCompanyId: (uid: string) => Promise<string>;
  serverTenantId: () => Promise<string>;
}

export function firmaKimligiRoutes(app: Express, C: FirmaKimligiRouteCtx): void {
  /**
   * GET /api/firma-kimligi — `{ success, kimlik }`. KAPI: genel ayar okumasının kapısı (`settings` okuma: Yönetici, Müdür +
   * iki adımlı doğrulama); süper yönetici rolüne bakılmadan geçer, kiracısı yine `getUserCompanyId` ile çözülür.
   * KİRACI kuralı: `firmaKimligiOku`.
   */
  app.get('/api/firma-kimligi', C.requireAuth, C.requireMfaVerified, C.requireCollectionAccess('settings', 'read'),
    async (req: Request, res: Response) => {
      res.setHeader('Cache-Control', 'no-store');
      try {
        const cid = await C.getUserCompanyId((req as Request & { uid?: string }).uid || '');
        res.json({ success: true, kimlik: await firmaKimligiOku(C.getAdminDb(), cid, C.serverTenantId) });
      } catch (e) {
        console.error('[firma-kimligi]', e instanceof Error ? e.message : String(e));
        res.status(500).json({ success: false, error: 'Firma bilgileri okunamadı.' });
      }
    });
}
