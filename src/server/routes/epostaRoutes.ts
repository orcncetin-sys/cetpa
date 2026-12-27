/**
 * epostaRoutes.ts - E-POSTA, DAVET ve KULLANICI YÖNETİMİ uçları.
 *
 *   /api/email/status · send · order-notification · bulk-campaign
 *   /api/admin/invite    - davet olusturur VE davet postasini gonderir
 *   /api/invites/redeem  - daveti kabul eder
 *   /api/admin/users (POST) · /api/admin/users/:uid (DELETE) — elle hesap açma / silme
 *   /api/admin/users/:uid/mfa-sifirla (POST) — iki adımlı doğrulamayı Yönetici sıfırlar (2026-10-11)
 *
 * YÖNETİCİ ROLÜNE YALNIZ YÖNETİCİ DOKUNUR (2026-10-11, şartname «dış rol kapanışı» D11): `requireAdmin` Yönetici + Müdür
 * demektir ve uçlar istenen / hedef rolün `Admin` olup olmadığına bakmıyordu — Müdür kendine Yönetici rollü ikinci bir hesap
 * açabiliyor (ya da davet edebiliyor), Yönetici'nin hesabını silebiliyordu. Kural tek saf işlevde: lib/rbac
 * `yoneticiRoluneDokunabilir`; ret gövdesi tek sabitte: lib/rbac `YONETICI_GEREKLI_YANITI`. Müdür'ün diğer rollerdeki
 * kullanıcı yönetimi DEĞİŞMEDİ. /api/db'de rol YAZIMI zaten yalnız Yönetici'ye açıktı (`blocksRoleEscalation`); SİLME ise
 * açıktı (Müdür `DELETE /api/db/users/<Yönetici>`) — 2026-10-17'den beri o yol da aynı işlev ve aynı gövdeyle kapılı (server.ts).
 *
 * NEDEN AYNI DOSYA: davet uclari ilk bakista "yabanci" gorunuyor (farkli yol
 * oneki) ama isleri e-postanin ta kendisi — `admin/invite` bir davet postasi
 * gonderir, `invites/redeem` o postadaki jetonu kabul eder.
 *
 * `sendEmail` server.ts'te KALDI (baglamdan geliyor):
 * superadminRoutes de `sendEmail`i kullaniyor, buraya tasinsa server.ts'in
 * bu modulu import etmesi gerekirdi ve bu DONGU olurdu.
 *
 * server.ts'ten AYRILDI (2026-08-26). Onceki rota gruplariyla AYNI desen.
 */
import type { Express, Request, RequestHandler, Response } from 'express';
import { davetKoduUret } from '../davetKodu.js';
import { DAVET_POSTASI } from '../davetPostasi.js';
import type { AdminDbLike } from '../adminDbTypes.js';
import type { Sema } from '../schemas.js';
import { EmailSendSchema } from '../schemas.js';
// Yaprak moduller — dongu yok.
import { escapeHtml, isValidEmail } from '../eposta.js';
import { denemeMi, DenemeKipiHatasi } from '../calismaKipi.js';
import { postaYapilandirmasi } from '../smtpPosta.js';
import { KAMPANYA_ALICI_TAVANI, postaNedeniMetni, type KampanyaNedeni, type PostaNedeni } from '../../lib/postaNedeni.js';
import {
  APP_ROLES, DIS_ROL_DAVETLE_ACILMAZ_YANITI, DIS_ROL_YONETICI_GEREKLI_YANITI, YONETICI_GEREKLI_YANITI, disRolDegeriMi, disRolHesabinaDokunabilir,
  yalnizYoneticiMi, yoneticiRoluneDokunabilir, type AppRole,
} from '../../lib/rbac.js';
import type { PanelIptalCifti } from '../kanal/magazaPanelIptal.js';
import { musteriBagiKur, musteriHesapDurumuYaz, musteriLeadiDogrula, type MusteriHesapDeps } from '../musteriHesap.js';
import { gorulebilirSiparisOku } from '../gorulebilirSiparis.js';
import { MAGAZA_KAYNAGI } from '../../lib/magazaKaynagi.js';
import { takipKoduAlVeyaUret, type TakipHavuzu } from '../takipKodu.js';
import { gorunenTakipNo } from '../../lib/takipKodu.js';

/** server.ts'ten ihtiyac duyulan HER SEY - acik liste. */
export interface EpostaRouteCtx {
  getAdminDb: () => AdminDbLike;
  requireAuth: any;
  requireMfaVerified: any;
  requireAdmin: any;
  requireStaff: any;
  /** Koleksiyon kuralı kapısı (server.ts `requireCollectionAccess`) — sipariş durum e-postası `orders` okuma ister (TF). */
  requireCollectionAccess: (coll: string, op: 'read' | 'write') => RequestHandler;
  /** PostgreSQL havuzu (takip kodu — server/takipKodu); bağlı değilse `null`. */
  getPgPool: () => TakipHavuzu | null;
  authLimiter: any;
  reqActor: (req: Request) => { uid: string; email: string };
  reqCompanyId: (req: Request) => Promise<string>;
  writeAuditLog: (...a: any[]) => Promise<unknown>;
  pgServerTimestamp: () => any;
  validate: <T>(sema: Sema<T>, veri: unknown, res: Response) => T | null;
  /** Firebase Auth yönetimi — DAR yüzey (yalnız kullanıcı yönetimi uçları
   *  için). Parola HİÇBİR yerde tutulmaz/gösterilmez: hesap rastgele parolayla
   *  açılır, kullanıcı kendi parolasını sıfırlama LİNKİ ile belirler. */
  authYonetimi: {
    createUser: (d: { email: string; displayName?: string; password: string }) => Promise<{ uid: string }>;
    deleteUser: (uid: string) => Promise<void>;
    generatePasswordResetLink: (email: string) => Promise<string>;
  };
  /** server.ts `sendEmail` (kendi posta sunucumuz). Fırlatmaz; gönderen çağırandan alınmaz. */
  sendEmail: (to: string, subject: string, html: string, replyTo?: string)
    => Promise<{ ok: true } | { ok: false; neden: PostaNedeni }>;
  /** Çağıranın rolü (60 sn önbellek; `requireAuth` + `requireAdmin` az önce okuduğu için sıcaktır). D10 / D11 kapıları için. */
  getUserRole: (uid: string) => Promise<AppRole | null>;
  /** Doğrulanmış e-postası süper yönetici listesinde mi (SaaS operatörü). */
  isSuperAdmin: (req: Request) => boolean;
  /**
   * İki adımlı doğrulama kaydını siler + önbellekleri düşürür (server.ts `mfaKaydiniSil` — tablo ve önbellek orada kaldı).
   * `true` = kayıt vardı, `false` = yoktu, `null` = bu kurulumda tablo yok (PostgreSQL bağlı değil). Hata fırlatır (yutmaz).
   */
  mfaSifirla: (uid: string) => Promise<boolean | null>;
  /**
   * İptal çifti — mağaza panel / bayi zincirleri ve ERP çıkışıyla ORTAK örnek (2026-10-21, H8). Dış rol hesabı silinirken önce
   * bağ kapatılır, sonra bu örnekle o kişinin mağaza belirteçleri öldürülür, en son Auth hesabı ve `users` belgesi silinir.
   */
  iptal: PanelIptalCifti;
}

/** Toplu kampanya sınırları: süre bütçesi + tek iletinin 45 sn sınırı vekilin yaklaşık 120 sn'lik sınırının altında kalır. */
const KAMPANYA_SURE_BUTCESI_MS = 60_000;
const KAMPANYA_ART_ARDA_HATA = 3;
const KAMPANYA_BEKLEME_MS = 350; // ~3 istek / sn

/** Posta gönderemeyen ucun yanıtı: kapalı kümeden neden + Türkçe metni (istemci `neden`'den kendi dilinde üretir). */
function postaHatasi(res: Response, neden: PostaNedeni) {
  const durum = neden === 'gecersiz-alici' ? 400
    : neden === 'yapilandirilmamis' || neden === 'kapali' || neden === 'dis-alici' ? 503 : 502;
  return res.status(durum).json({ success: false, error: postaNedeniMetni(neden, 'tr'), neden });
}

const kampanyaAlicisiMi = (a: unknown): a is { name?: string; email: string } =>
  typeof a === 'object' && a !== null && typeof (a as { email?: unknown }).email === 'string';

export function epostaRoutes(app: Express, C: EpostaRouteCtx): void {
  /** Gönderimi süren kampanya kimlikleri (süreç belleği): aynı kayıt ikinci kez gönderilmez. */
  const surenKampanyalar = new Set<string>();
  /** Çağıran, `ilgiliRol` rolünü verebilir / o roldeki hesabı silebilir mi (D11)? Yalnız `Admin` için Yönetici / süper yönetici arar. */
  const yoneticiyeDokunabilir = async (req: Request, ilgiliRol: unknown): Promise<boolean> =>
    yoneticiRoluneDokunabilir(await C.getUserRole(C.reqActor(req).uid), C.isSuperAdmin(req), ilgiliRol);
  /** Çağıran, dış rol (B2B / Bayi) hesabını açabilir / silebilir mi (2026-10-21, H6)? Yalnız Yönetici / süper yönetici. */
  const disRolYonetebilir = async (req: Request, ilgiliRol: unknown): Promise<boolean> =>
    disRolHesabinaDokunabilir(await C.getUserRole(C.reqActor(req).uid), C.isSuperAdmin(req), ilgiliRol);
  /** Müşteri bağı çekirdeğinin bağımlılığı (src/server/musteriHesap.ts). */
  const musteriDeps: MusteriHesapDeps = { adminDb: () => C.getAdminDb() };

  // GET /api/email/status
  // requireAuth + requireStaff (2026-10-02): durum uçları kimliksizdi — internetteki herkes saklı kimlik bilgisiyle dış çağrı tetikleyip ayar türevi bilgi alıyordu.
  app.get('/api/email/status', C.requireAuth, C.requireStaff, async (_req: Request, res: Response) => {
    const { tamam, kip } = postaYapilandirmasi();
    // Dış alıcıya posta yalnız kimlikli kipte mümkün (yerel kip yalnız şirket alan adına teslim eder).
    res.json({ configured: tamam, kip, disAliciMumkun: kip === 'kimlikli' });
  });

  // POST /api/email/send — generic send (used by UI, requires auth)
  // Body: { to, subject, html }
  app.post('/api/email/send', C.requireAuth, C.requireMfaVerified, C.requireStaff, async (req: Request, res: Response) => {
    const body = C.validate(EmailSendSchema, req.body, res);
    if (!body) return;
    const result = await C.sendEmail(body.to, body.subject, body.html, body.replyTo);
    if (!result.ok) return postaHatasi(res, result.neden);
    res.json({ success: true });
  });

  // POST /api/email/order-notification
  // Body: { orderId, status, customerEmail } — sends branded status email
  // requireStaff (2026-10-02, sipariş satır süzgeci): yalnız requireAuth'tu — dış rol (B2B / Bayi) /api/db süzgecini bu uçtan aşıyordu (firmanın alan adından keyfi alıcıya ileti).
  // TAKİP BAĞLANTISI (2026-10-19, şartname «takip kodu + LUCA reddi» TF): uç siparişi hiç OKUMUYORDU ve bağlantıya doküman kimliğini
  // koyuyordu (MF kimliği kiracıyı verir; mağaza siparişine ölü bağlantı giderdi). Artık sipariş okunur — yok / yabancı kiracı /
  // görünmez → 404 ve e-posta GİTMEZ —, bağlantı takip koduyla kurulur (server/takipKodu `takipKoduAlVeyaUret`, kod alma ucuyla
  // AYNI işlev). Mağaza siparişinde e-postada takip bağlantısı YOK. Kod üretmek kod alma ucunun işiyle eşdeğer olduğundan kapıya
  // aynı `orders` okuma kuralı eklendi (ucu çağıran durum güncellemesi `orders` yazma ister — o rollerin hepsi okur).
  // SİPARİŞ NUMARASI (2026-10-20): konu satırı ve «SİPARİŞ NO» bloğu takip sayfasının kod yolundakiyle AYNI numarayı basar
  // (lib/takipKodu `gorunenTakipNo` — tek tanım). İstemcinin gönderdiği `orderNo` ve `orderId.slice(0, 8)` KULLANILMAZ: MF'de
  // kimliğin ilk 8 karakteri «MIKROFAT»tı, bağlantının açtığı sayfa ise `MF-…` gösteriyordu. Görünen numarası olmayan siparişte
  // konu numarasız, blok çizilmez (doküman kimliğinden numara türetilmez).
  app.post('/api/email/order-notification', C.requireAuth, C.requireMfaVerified, C.requireStaff, C.requireCollectionAccess('orders', 'read'), async (req: Request, res: Response) => {
    // `orderNo` gövde tipinde kalır (istemci App.tsx hâlâ gönderiyor) ama OKUNMAZ — numara siparişten (yukarıdaki not).
    const { orderId, status, customerEmail, customerName, lang = 'tr' } =
      req.body as { orderId: string; status: string; customerEmail: string; customerName: string; orderNo?: string; lang?: string };
    if (!customerEmail) return res.status(400).json({ success: false, error: 'customerEmail gerekli.' });
    if (typeof orderId !== 'string' || orderId.trim() === '') return res.status(400).json({ success: false, error: 'orderId gerekli.' });

    const havuz = C.getPgPool();
    if (!havuz) return res.status(503).json({ success: false, error: 'Takip bağlantısı bu kurulumda üretilemez (veritabanı bağlı değil).' });
    const uid = C.reqActor(req).uid;
    const cid = await C.reqCompanyId(req);
    const siparis = await gorulebilirSiparisOku(C.getAdminDb(), await C.getUserRole(uid), { uid, cid }, orderId);   // kiracı + siparisGorebilir (tek kalıp)
    if (!siparis) return res.status(404).json({ success: false, error: 'Sipariş bulunamadı.' });
    let trackUrl: string | null = null;
    if (siparis.source !== MAGAZA_KAYNAGI) {
      const kod = await takipKoduAlVeyaUret(havuz, cid, orderId);
      if (!kod) return res.status(404).json({ success: false, error: 'Sipariş bulunamadı.' });
      trackUrl = `${req.protocol}://${req.get('host')}/?track=${encodeURIComponent(kod)}`;
    }
    const tr = lang === 'tr';
    const eName = escapeHtml(customerName); // HTML injection engeli
    const gorunenNo = gorunenTakipNo(siparis);
    const eOrderNo = gorunenNo === null ? null : escapeHtml(gorunenNo);

    const statusLabel: Record<string, { tr: string; en: string; color: string }> = {
      Pending:    { tr: 'Sipariş Alındı',   en: 'Order Received',  color: '#f59e0b' },
      Processing: { tr: 'Hazırlanıyor',     en: 'Processing',      color: '#8b5cf6' },
      Shipped:    { tr: 'Kargoya Verildi',  en: 'Shipped',         color: '#3b82f6' },
      Delivered:  { tr: 'Teslim Edildi',    en: 'Delivered',       color: '#10b981' },
      Cancelled:  { tr: 'İptal Edildi',     en: 'Cancelled',       color: '#ef4444' },
    };
    const lbl = statusLabel[status] ?? { tr: status, en: status, color: '#6b7280' };
    const subjectText = tr
      ? `Siparişiniz güncellendi: ${lbl.tr}${gorunenNo ? ` — #${gorunenNo}` : ''}`
      : `Order update: ${lbl.en}${gorunenNo ? ` — #${gorunenNo}` : ''}`;

    const html = `
<!DOCTYPE html><html><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:0;background:#f3f4f6;font-family:Arial,sans-serif;">
<div style="max-width:560px;margin:32px auto;background:#fff;border-radius:16px;overflow:hidden;box-shadow:0 4px 24px rgba(0,0,0,.08)">
  <!-- Header -->
  <div style="background:#1a3a5c;padding:24px 32px;">
    <p style="margin:0;color:#fff;font-size:22px;font-weight:800;">CETPA</p>
    <p style="margin:4px 0 0;color:rgba(255,255,255,.7);font-size:12px;">${tr ? 'Sipariş Bilgilendirme' : 'Order Notification'}</p>
  </div>
  <!-- Body -->
  <div style="padding:32px;">
    <p style="margin:0 0 8px;font-size:14px;color:#374151;">${tr ? `Sayın ${eName},` : `Dear ${eName},`}</p>
    <p style="margin:0 0 24px;font-size:14px;color:#6b7280;">${tr ? 'Siparişinizin durumu güncellendi.' : 'Your order status has been updated.'}</p>
    <!-- Status badge -->
    <div style="text-align:center;margin:0 0 24px;">
      <span style="display:inline-block;background:${lbl.color}1a;color:${lbl.color};font-size:15px;font-weight:700;padding:10px 28px;border-radius:999px;border:2px solid ${lbl.color}44;">
        ${tr ? lbl.tr : lbl.en}
      </span>
    </div>
    ${eOrderNo !== null ? `<!-- Order no -->
    <div style="background:#f9fafb;border-radius:12px;padding:16px;margin-bottom:24px;text-align:center;">
      <p style="margin:0;font-size:11px;color:#9ca3af;font-weight:700;letter-spacing:.08em;">${tr ? 'SİPARİŞ NO' : 'ORDER NO'}</p>
      <p style="margin:4px 0 0;font-size:20px;font-weight:800;color:#1a3a5c;font-family:monospace;">#${eOrderNo}</p>
    </div>` : ''}
    ${trackUrl ? `<!-- CTA -->
    <div style="text-align:center;margin-bottom:24px;">
      <a href="${trackUrl}" style="display:inline-block;background:#1a3a5c;color:#fff;font-size:13px;font-weight:700;padding:12px 28px;border-radius:999px;text-decoration:none;">
        ${tr ? '📦 Siparişimi Takip Et' : '📦 Track My Order'}
      </a>
    </div>` : ''}
    <p style="margin:0;font-size:12px;color:#9ca3af;text-align:center;">${tr ? 'Sorularınız için bize ulaşabilirsiniz.' : 'Feel free to contact us with any questions.'}</p>
  </div>
  <div style="background:#f9fafb;padding:16px 32px;text-align:center;">
    <p style="margin:0;font-size:11px;color:#d1d5db;">© ${new Date().getFullYear()} Cetpa Yazılım A.Ş.</p>
  </div>
</div></body></html>`;

    const result = await C.sendEmail(customerEmail, subjectText, html);
    if (!result.ok) return postaHatasi(res, result.neden);

    // Log to Firestore
    if (C.getAdminDb()) {
      await C.getAdminDb().collection('emailLog').add({
        companyId: await C.reqCompanyId(req),
        orderId, to: customerEmail, subject: subjectText, status, sentAt: C.pgServerTimestamp(),
      });
    }
    res.json({ success: true });
  });

  // ── Davet Kullanimi (redeem) ──────────────────────────────────────────────
  // POST /api/invites/redeem  Body: { token }
  //
  // Bu uc EKSIKTI: /api/admin/invite ve super-admin daveti `invites/{token}`
  // dokumanini YAZIYOR ama hicbir yer OKUMUYORDU. Sonuc: davetteki rol ve
  // companyId hicbir zaman uygulanmiyor, davetle gelen herkes App.tsx'teki
  // varsayilan dala dusup 'Sales' + kendi uid'i ile aciliyordu (rolsuz hesap
  // kapisi eklendikten sonra ise dogrudan "rol atanmamis" ekranina).
  //
  // requireAdmin YOK — daveti kullanan kisi hentiz rolsuz normal bir
  // kullanicidir; yetki kontrolu davetin KENDISIDIR (token + e-posta esmesi).
  app.post('/api/invites/redeem', C.authLimiter, C.requireAuth, async (req: Request, res: Response) => {
    const { token } = (req.body ?? {}) as { token?: string };
    if (!token || typeof token !== 'string') {
      return res.status(400).json({ success: false, error: 'Davet kodu gerekli.' });
    }
    if (!C.getAdminDb()) return res.status(503).json({ success: false, error: 'Veritabanı kullanılamıyor.' });

    const { uid, email } = C.reqActor(req);
    try {
      const snap = await C.getAdminDb().collection('invites').doc(token).get();
      if (!snap.exists) return res.status(404).json({ success: false, error: 'Davet bulunamadı.' });
      const inv = snap.data() as { email?: string; role?: string; companyId?: string; expiresAt?: string; used?: boolean };

      if (inv.used) return res.status(409).json({ success: false, error: 'Bu davet daha önce kullanılmış.' });
      if (inv.expiresAt && new Date(inv.expiresAt).getTime() < Date.now()) {
        return res.status(410).json({ success: false, error: 'Davetin süresi dolmuş.' });
      }
      // E-POSTA ESLESMESI ZORUNLU: davet baglantisi ele gecirilse bile baskasi
      // kullanamaz. Kucuk/buyuk harf duyarsiz karsilastirma.
      const davetEposta = (inv.email || '').trim().toLowerCase();
      const girenEposta = (email || '').trim().toLowerCase();
      if (!davetEposta || !girenEposta || davetEposta !== girenEposta) {
        return res.status(403).json({ success: false, error: 'Bu davet başka bir e-posta adresi için oluşturulmuş.' });
      }
      // Rol, davet yazilirken dogrulanmisti; yine de burada TEKRAR dogrula —
      // eski/bozuk bir davet dokumani uydurma rol tasiyor olabilir (Accountant,
      // Warehouse, Viewer gibi; bkz. APP_ROLES yorumu).
      if (!inv.role || !(APP_ROLES as readonly string[]).includes(inv.role)) {
        return res.status(422).json({ success: false, error: 'Davetteki rol artık geçerli değil. Yöneticinizden yeni davet isteyin.' });
      }
      // Dış rol (B2B / Bayi) davetle açılmaz (2026-10-21, H7): bu kuraldan ÖNCE yazılmış eski davet de uygulanmaz — `users`
      // yazılmaz, davet `used` YAPILMAZ (Yönetici hesabı «Kullanıcı Ekle» ile, cari seçerek açar). 409: istemci yeniden denemez.
      // (Gövde açık yazılır: kalıcı hüküm çiti — invite.test — her reddin `success: false` taşıdığını kaynakta okur.)
      if (disRolDegeriMi(inv.role)) {
        return res.status(409).json({ success: false, code: DIS_ROL_DAVETLE_ACILMAZ_YANITI.code, error: DIS_ROL_DAVETLE_ACILMAZ_YANITI.error });
      }
      // Dış rol HESABI iç rol davetini kullanamaz (H6: dış rol hesabına yalnız Yönetici dokunur). Müdür müşterinin e-postasına Satış /
      // Müdür daveti açabilir (davet ucu yalnız Yönetici rolünü engeller) ya da Yönetici yanlış davetten sonra hesabı elle açmış olabilir;
      // kabul, kabul edenin rolünü okumadan yazsaydı B2B / Bayi hesabı iç role geçerdi. Aynı kod (istemci kalıcı hüküm sayar, belirteci
      // atar); metin bu duruma özgü. `users` yazılmaz, davet `used` YAPILMAZ.
      const mevcutSnap = await C.getAdminDb().collection('users').doc(uid).get();
      if (mevcutSnap.exists && disRolDegeriMi((mevcutSnap.data() as { role?: unknown } | undefined)?.role)) {
        return res.status(409).json({ success: false, code: DIS_ROL_DAVETLE_ACILMAZ_YANITI.code, error: 'Bu hesap müşteri / bayi hesabı; davet bu hesaba uygulanmaz. Rol değişikliği için Yöneticinize başvurun.' });
      }

      const guncelleme: Record<string, unknown> = { role: inv.role };
      // companyId davet dokumanindan gelir — istemciden ASLA alinmaz, aksi
      // halde kullanici istedigi kiraciya katilabilirdi.
      if (inv.companyId) guncelleme.companyId = inv.companyId;

      await C.getAdminDb().collection('users').doc(uid).set(guncelleme, { merge: true });
      await C.getAdminDb().collection('invites').doc(token).set(
        { used: true, usedAt: C.pgServerTimestamp(), usedBy: uid },
        { merge: true },
      );

      void C.writeAuditLog({ uid, email }, 'Davet kullanıldı', `${email} → ${inv.role}${inv.companyId ? ` (firma: ${inv.companyId})` : ''}`);
      return res.json({ success: true, role: inv.role, companyId: inv.companyId ?? null });
    } catch (e) {
      console.error('Davet kullanım hatası:', (e as Error).message);
      return res.status(500).json({ success: false, error: 'Davet işlenemedi.' });
    }
  });

  // ── Admin: User Invite ────────────────────────────────────────────────────
  // POST /api/admin/invite — stores invite doc in Firestore, then sends the invite email
  // Body: { email, role }
  // ── Manuel kullanıcı oluşturma (2026-08-28 kullanıcı isteği) ────────────
  // Davetten farkı: hesap HEMEN açılır, kullanıcının kayıt akışına girmesi
  // gerekmez. Parola akışı postaya BAĞIMLI DEĞİL: rastgele parolayla açılır,
  // dönen parola-belirleme LİNKİNİ admin istediği kanaldan (WhatsApp vb.)
  // iletir. Parola hiçbir yerde görünmez.
  // MÜŞTERİ HESABI (2026-10-21, şartname «müşteri siparişlerim» H6 / H8): dış rol (B2B / Bayi) hesabını YALNIZ Yönetici açar ve
  // gövdede `leadId` (cari) ZORUNLUDUR (yoksa 400). Lead doğrulaması (yok / `companyId`'siz / başka kiracı → 404) Auth hesabı
  // AÇILMADAN önce yapılır: geçmezse hesap açılmaz. Bağ AYNI işleyicide ortak çekirdekle yazılır (`musteriBagiKur`); bağ yazımı
  // hata verirse hesap kalır ve yanıt `{ success: true, uid, bagYok: true }` olur (Yönetici ekranı «Cari bağla» gösterir).
  app.post('/api/admin/users', C.authLimiter, C.requireAuth, C.requireMfaVerified, C.requireAdmin, async (req: Request, res: Response) => {
    const { email, displayName = '', role = 'Sales', leadId } = req.body as { email?: string; displayName?: string; role?: string; leadId?: unknown };
    if (!email || !isValidEmail(email)) { res.status(400).json({ success: false, error: 'Geçerli e-posta gerekli.' }); return; }
    if (!(APP_ROLES as readonly string[]).includes(role)) {
      res.status(400).json({ success: false, error: `Geçersiz rol. Geçerli roller: ${APP_ROLES.join(', ')}` }); return;
    }
    // Yönetici rollü hesabı yalnız Yönetici (ya da süper yönetici) açar — hesap AÇILMADAN önce (D11).
    if (!(await yoneticiyeDokunabilir(req, role))) { res.status(403).json(YONETICI_GEREKLI_YANITI); return; }
    // Dış rol hesabını da yalnız Yönetici (ya da süper yönetici) açar — Müdür AÇAMAZ (H6).
    if (!(await disRolYonetebilir(req, role))) { res.status(403).json(DIS_ROL_YONETICI_GEREKLI_YANITI); return; }
    const disRol = disRolDegeriMi(role);
    const kiraci = await C.reqCompanyId(req);
    if (disRol) {
      if (!(typeof leadId === 'string' && leadId.trim() !== '')) {
        res.status(400).json({ success: false, code: 'CARI_GEREKLI', error: 'Müşteri (B2B / Bayi) hesabı için cari seçilmeli.' }); return;
      }
      const lead = await musteriLeadiDogrula(musteriDeps, { kiraci, leadId });
      if (!lead.ok) { res.status(lead.kod).json({ success: false, error: lead.kod === 400 ? 'Geçerli bir cari seçin.' : 'Seçilen cari bulunamadı.' }); return; }
    }
    // Deneme kipi: kimlik deposu ortaktır; kapılardan SONRA, herhangi bir yazmadan ÖNCE reddedilir (G1 A3 madde 6).
    if (denemeMi()) { res.status(503).json({ success: false, error: new DenemeKipiHatasi().message }); return; }
    try {
      // Rastgele parola — kimseye gösterilmez; kullanıcı linkle kendininkini koyar.
      const geciciParola = Array.from(crypto.getRandomValues(new Uint8Array(24)), b => 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789'[b % 55]).join('');
      const yeni = await C.authYonetimi.createUser({ email, displayName: displayName || undefined, password: geciciParola });
      await C.getAdminDb().collection('users').doc(yeni.uid).set({
        email, displayName, role,
        companyId: kiraci,
        status: 'active',
        createdAt: C.pgServerTimestamp(),
        createdBy: C.reqActor(req).uid,
      }, { merge: true });
      // Dış rol: cari bağı (ortak çekirdek; lead YENİDEN okunur). Yazım hatası hesabı geri ALMAZ — `bagYok` işareti döner.
      let bagYok = false;
      if (disRol) {
        try {
          const bag = await musteriBagiKur(musteriDeps, { uid: yeni.uid, kiraci, leadId, olusturan: C.reqActor(req).uid });
          bagYok = bag.sonuc !== 'tamam';
          if (bag.sonuc === 'tamam') {
            await C.writeAuditLog(C.reqActor(req), 'musteri_hesap_bag', `${yeni.uid}: lead — → ${bag.kayit.leadId} · cari — → ${bag.kayit.cariKod ?? '—'}`);
          }
        } catch (e) {
          bagYok = true;
          console.error('[admin/users] müşteri bağı yazılamadı:', e instanceof Error ? e.message : String(e));
        }
      }
      const parolaLinki = await C.authYonetimi.generatePasswordResetLink(email);
      await C.writeAuditLog(req, 'admin_user_create', { email, role, uid: yeni.uid });
      res.json({ success: true, uid: yeni.uid, parolaLinki, ...(bagYok ? { bagYok: true } : {}) });
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      // Firebase 'email-already-exists' gibi hataları olduğu gibi göster — admin
      // teşhis edebilmeli (genel "hata oldu" bu ekranda işe yaramaz).
      res.status(400).json({ success: false, error: msg });
    }
  });

  // ── Kullanıcı silme — Auth hesabı DAHİL ─────────────────────────────────
  // Eski istemci-tarafı silme yalnız `users` dokümanını siliyordu; Firebase
  // Auth hesabı YAŞIYORDU. Rol kaydı olmadığı için giriş açıkça durduruluyor
  // (2026-08-17 düzeltmesi) ama hesap yetim kalıyordu. Artık ikisi birlikte.
  app.delete('/api/admin/users/:uid', C.authLimiter, C.requireAuth, C.requireMfaVerified, C.requireAdmin, async (req: Request, res: Response) => {
    const uid = String(req.params.uid || '');
    if (!uid) { res.status(400).json({ success: false, error: 'uid gerekli' }); return; }
    if (uid === C.reqActor(req).uid) { res.status(400).json({ success: false, error: 'Kendi hesabınızı silemezsiniz.' }); return; }
    // Kiracı sınırı: yalnız kendi firmasının kullanıcısını silebilir.
    const docSnap = await C.getAdminDb().collection('users').doc(uid).get();
    const veri = (docSnap?.exists ? docSnap.data() : null) as { companyId?: string; role?: unknown } | null;
    // users dokümanı YOKSA hangi firmaya ait olduğu BİLİNEMEZ — silme reddedilir.
    // (Aksi hâlde kiracı kontrolü atlanır ve bir Admin, BAŞKA firmanın yetim
    // Auth hesabını uid tahmin ederek silebilirdi.)
    if (!veri) { res.status(404).json({ success: false, error: 'Kullanıcı kaydı bulunamadı.' }); return; }
    const cid = await C.reqCompanyId(req);
    if (veri.companyId && veri.companyId !== cid) {
      res.status(403).json({ success: false, error: 'Bu kullanıcı başka bir firmaya ait.' }); return;
    }
    // Yönetici'nin hesabını yalnız Yönetici (ya da süper yönetici) siler — Müdür silemez (D11).
    if (!(await yoneticiyeDokunabilir(req, veri.role))) { res.status(403).json(YONETICI_GEREKLI_YANITI); return; }
    // Dış rol hesabını da yalnız Yönetici (ya da süper yönetici) siler (H6).
    if (!(await disRolYonetebilir(req, veri.role))) { res.status(403).json(DIS_ROL_YONETICI_GEREKLI_YANITI); return; }
    // Deneme kipi: bağ kapatma, iptal, Auth ve `users` yazımlarının HİÇBİRİ olmaz (G1 A3 madde 6).
    if (denemeMi()) { res.status(503).json({ success: false, error: new DenemeKipiHatasi().message }); return; }
    try {
      // Dış rol (H8): ÖNCE erişim kapanır — bağ `kapali` → o kişinin mağaza belirteçleri ölür (ortak iptal) → Auth hesabı → `users`.
      // Yarıda kesilirse erişim zaten kapalıdır; bağ SİLİNMEZ (denetim izi). Bağ yoksa yazım da yoktur.
      if (disRolDegeriMi(veri.role)) {
        await musteriHesapDurumuYaz(musteriDeps, { uid, durum: 'kapali' });
        await C.iptal.iptalEt(uid, cid);
      }
      try { await C.authYonetimi.deleteUser(uid); }
      catch (e) {
        // Auth'ta yoksa (yalniz doc kalmis yetim kayit) devam — doc silinsin.
        if (!(e instanceof Error && /no user record|user-not-found/i.test(e.message))) throw e;
      }
      await C.getAdminDb().collection('users').doc(uid).delete();
      await C.writeAuditLog(req, 'admin_user_delete', { uid });
      res.json({ success: true });
    } catch (e) {
      res.status(500).json({ success: false, error: e instanceof Error ? e.message : String(e) });
    }
  });

  // ── İki adımlı doğrulamayı Yönetici sıfırlar (2026-10-11, şartname «dış rol kapanışı» D10) ─────────────────────────────
  // POST /api/admin/users/:uid/mfa-sifirla — gövde okunmaz.
  //
  // NEDEN VAR: `POST /api/mfa/enroll/start` artık `requireMfaVerified` taşıyor (ikinci adım girilmeden doğrulama
  // sıfırlanamasın diye). Yan etkisi: telefonunu kaybeden kullanıcı kendi kendine sıfırlayamaz — `mfa_secrets`'e dokunan başka
  // yol yoktu, kurtarma elle SQL olurdu. Bu uç o kurtarma yoludur: kaydı SİLER; kullanıcı bir sonraki girişte kodsuz girer ve
  // isterse yeniden kaydolur.
  //
  // KAPI: YALNIZ Yönetici (rol `Admin`) ya da süper yönetici — Müdür DEĞİL. `requireAdmin` Müdür'ü de geçirdiği için KULLANILMADI
  // (aksi hâlde Müdür, Yönetici'nin ikinci adımını kapatıp parolasını bildiği hesaba girebilirdi). `requireMfaVerified`: çağıranın
  // KENDİ ikinci adımı doğrulanmış olmalı (yalnız parolası sızmış Yönetici hesabı başkasının doğrulamasını kapatamaz).
  // KENDİ HESABI İÇİN DEĞİL (400): kendi doğrulamasını kapatmanın yolu kod isteyen `/api/mfa/disable`'dır.
  // KİRACI SINIRI: hedefin kiracısı çağıranınkiyle AYNI olmalı. Hedefin kiracısı `getUserCompanyId` ile aynı kuraldır
  // (`companyId` alanı, yoksa kendi kimliği) — alanı olmayan belge «herkesin» SAYILMAZ. Süper yönetici (SaaS operatörü)
  // kiracılar arası çalışır: bir firmanın TEK Yönetici'si telefonunu kaybederse başka kurtarıcı yoktur.
  app.post('/api/admin/users/:uid/mfa-sifirla', C.authLimiter, C.requireAuth, C.requireMfaVerified, async (req: Request, res: Response) => {
    const cagiran = C.reqActor(req);
    const superAdmin = C.isSuperAdmin(req);
    if (!yalnizYoneticiMi(await C.getUserRole(cagiran.uid), superAdmin)) {
      res.status(403).json({ success: false, error: 'İki faktörlü doğrulamayı (2FA) yalnız Yönetici sıfırlayabilir.', code: 'YONETICI_GEREKLI' }); return;
    }
    const hedef = String(req.params.uid || '');
    if (!hedef) { res.status(400).json({ success: false, error: 'uid gerekli' }); return; }
    if (hedef === cagiran.uid) {
      res.status(400).json({ success: false, error: 'Kendi iki faktörlü doğrulamanızı buradan sıfırlayamazsınız. Güvenlik (2FA) ekranından kodunuzla kapatın.' }); return;
    }
    try {
      const snap = await C.getAdminDb().collection('users').doc(hedef).get();
      const veri = (snap?.exists ? snap.data() : null) as { companyId?: unknown; email?: unknown } | null;
      // users belgesi YOKSA hangi firmaya ait olduğu BİLİNEMEZ — sıfırlama reddedilir (silme ucuyla aynı kural).
      if (!veri) { res.status(404).json({ success: false, error: 'Kullanıcı kaydı bulunamadı.' }); return; }
      if (!superAdmin) {
        const hedefKiraci = typeof veri.companyId === 'string' && veri.companyId !== '' ? veri.companyId : hedef;
        if (hedefKiraci !== await C.reqCompanyId(req)) {
          res.status(403).json({ success: false, error: 'Bu kullanıcı başka bir firmaya ait.' }); return;
        }
      }
      const kayitVardi = await C.mfaSifirla(hedef);
      if (kayitVardi === null) { res.status(503).json({ success: false, error: 'İki faktörlü doğrulama bu kurulumda kullanılamıyor.' }); return; }
      const kim = typeof veri.email === 'string' && veri.email !== '' ? `${veri.email} (${hedef})` : hedef;
      await C.writeAuditLog(cagiran, 'İki faktörlü doğrulama sıfırlandı', `${kim}${kayitVardi ? '' : ' — kayıt yoktu'}`);
      res.json({ success: true, kayitVardi });
    } catch (e) {
      console.error('[admin/mfa-sifirla]', e instanceof Error ? e.message : String(e));
      res.status(500).json({ success: false, error: 'İki faktörlü doğrulama sıfırlanamadı.' });
    }
  });

  app.post('/api/admin/invite', C.authLimiter, C.requireAuth, C.requireMfaVerified, C.requireAdmin, async (req: Request, res: Response) => {
    const { email, role = 'Sales' } = req.body as { email: string; role?: string };
    if (!email || !isValidEmail(email)) return res.status(400).json({ success: false, error: 'Geçerli e-posta gerekli.' });
    if (!(APP_ROLES as readonly string[]).includes(role)) {
      return res.status(400).json({ success: false, error: `Geçersiz rol. Geçerli roller: ${APP_ROLES.join(', ')}` });
    }
    // Dış rol davetle açılmaz (2026-10-21, H7) — davet YAZILMADAN önce.
    if (disRolDegeriMi(role)) return res.status(400).json(DIS_ROL_DAVETLE_ACILMAZ_YANITI);
    // Yönetici rollü daveti yalnız Yönetici (ya da süper yönetici) açar — davet YAZILMADAN önce (D11).
    if (!(await yoneticiyeDokunabilir(req, role))) return res.status(403).json(YONETICI_GEREKLI_YANITI);

    // Davet kodu: işletim sisteminin güvenli rastgele kaynağından 32 bayt → 64 onaltılık hane (2026-10-11). Eskiden
    // `Math.random().toString(36)` × 2 idi: aynı üreteç belge kimliklerini de üretir ve o kimlikler istemciye döner (kimliksiz
    // form yazımı) — üreteç durumu çıkarılırsa sonraki davet kodları tahmin edilebilirdi. Kod aynı zamanda `invites` belge kimliğidir.
    // Üreteç TEK yerde (davetKodu.ts): süper yöneticinin kiracı daveti (superadminRoutes.ts) AYNI işlevi çağırır.
    const token = davetKoduUret();
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(); // 7 days

    // Davet YAZILAMADIYSA bağlantı hiçbir işe yaramaz: posta denenmez, `inviteUrl` dönmez (26.12.2026).
    if (!C.getAdminDb()) return res.status(503).json({ success: false, error: 'Veritabanı kullanılamıyor.' });
    try {
      await C.getAdminDb().collection('invites').doc(token).set({
        companyId: await C.reqCompanyId(req),
        email, role, token, expiresAt,
        createdAt: C.pgServerTimestamp(),
        used: false,
      });
    } catch (e) {
      console.warn('Could not write invite to Firestore:', (e as Error).message);
      return res.status(500).json({ success: false, error: 'Davet kaydedilemedi.' });
    }

    // Determine app URL for invite link
    const appUrl = process.env.APP_URL || `https://gen-lang-client-0628151245.web.app`;
    const inviteUrl = `${appUrl}/?invite=${token}`;

    const html = `
<!DOCTYPE html><html><head><meta charset="utf-8"></head>
<body style="font-family:system-ui,sans-serif;background:#f5f5f7;margin:0;padding:24px;">
  <div style="max-width:480px;margin:auto;background:#fff;border-radius:20px;overflow:hidden;box-shadow:0 4px 24px rgba(0,0,0,.08);">
    <div style="background:#ff4000;padding:28px 32px;">
      <h1 style="color:#fff;margin:0;font-size:22px;font-weight:800;letter-spacing:-.5px;">CETPA'ya Davet Edildiniz</h1>
    </div>
    <div style="padding:28px 32px;">
      <p style="font-size:14px;color:#1d1d1f;margin:0 0 16px;">Merhaba,</p>
      <p style="font-size:14px;color:#1d1d1f;margin:0 0 24px;">
        CETPA B2B platformuna <strong>${escapeHtml(role)}</strong> rolüyle davet edildiniz.
        ${DAVET_POSTASI.yonerge}
      </p>
      <a href="${inviteUrl}" style="display:inline-block;background:#ff4000;color:#fff;padding:14px 28px;border-radius:12px;font-weight:700;font-size:14px;text-decoration:none;letter-spacing:-.2px;">
        ${DAVET_POSTASI.dugme}
      </a>
      <p style="font-size:12px;color:#1d1d1f;margin:20px 0 0;">${DAVET_POSTASI.sifreNotu}</p>
      <p style="font-size:11px;color:#86868b;margin:12px 0 0;">Bu bağlantı 7 gün geçerlidir. Eğer bu daveti beklemiyor idiyseniz görmezden gelebilirsiniz.</p>
    </div>
    <div style="background:#f5f5f7;padding:16px 32px;text-align:center;">
      <p style="font-size:11px;color:#86868b;margin:0;">CETPA B2B SaaS Platform</p>
    </div>
  </div>
</body></html>`;

    // Posta gitmese de davet geçerlidir: bağlantı döner, yönetici kendisi iletir.
    const er = await C.sendEmail(email, `CETPA'ya Davet Edildiniz — ${role} Rolü`, html);
    return res.json({ success: true, emailSent: er.ok, inviteUrl, ...(er.ok ? {} : { neden: er.neden }) });
  });

  /**
   * POST /api/email/bulk-campaign
   * Body: { subject, body, recipients: {name, email}[], campaignId? }
   * Her alıcıya `{{name}}` doldurulmuş ayrı ileti. Sınırlar: en çok `KAMPANYA_ALICI_TAVANI` alıcı; süre bütçesi dolunca
   * yeni gönderim başlatılmaz; art arda bağlantı hatasında döngü durur; yeniden deneme YOK.
   * 200 yanıtı her durumda `{ sent, failed, nedenler: { <neden>: adet } }`.
   */
  app.post('/api/email/bulk-campaign', C.requireAuth, C.requireMfaVerified, C.requireStaff, async (req: Request, res: Response) => {
    const { subject, body, recipients, campaignId } =
      (req.body ?? {}) as { subject?: unknown; body?: unknown; recipients?: unknown; campaignId?: unknown };

    if (typeof subject !== 'string' || !subject || typeof body !== 'string' || !body || !Array.isArray(recipients) || recipients.length === 0) {
      return res.status(400).json({ error: 'subject, body, and recipients[] required.' });
    }
    if (recipients.length > KAMPANYA_ALICI_TAVANI) {
      return res.status(400).json({ error: `Tek seferde en çok ${KAMPANYA_ALICI_TAVANI} alıcıya gönderilebilir.` });
    }
    if (!recipients.every(kampanyaAlicisiMi) || (campaignId && typeof campaignId !== 'string')) {
      return res.status(400).json({ error: 'Geçersiz istek gövdesi.' });
    }

    // Kayıt gönderimden ÖNCE okunur. Yabancı kiracının kaydı «yok» sayılır; damgasız eski kayıt kabul edilir.
    const kimlik = typeof campaignId === 'string' && campaignId ? campaignId : null;
    const kayit = kimlik === null ? null : C.getAdminDb().collection('campaigns').doc(kimlik);
    if (kimlik !== null && kayit !== null) {
      const snap = await kayit.get();
      if (!snap.exists) return res.status(404).json({ error: 'Kampanya bulunamadı.' });
      const veri = snap.data() as { companyId?: string; status?: string };
      const reqCompanyId = await C.reqCompanyId(req);
      const dc = veri.companyId || '';
      if (dc && dc !== reqCompanyId) return res.status(404).json({ error: 'Kampanya bulunamadı.' });
      // Denetim ile ekleme arasında `await` YOK: aynı anda gelen ikinci istek araya giremez.
      if (veri.status === 'sent' || veri.status === 'failed' || surenKampanyalar.has(kimlik)) {
        return res.status(409).json({ error: 'Bu kampanya zaten gönderildi ya da gönderiliyor.' });
      }
      surenKampanyalar.add(kimlik);
    }

    try {
      let sent = 0;
      const dusenler: KampanyaNedeni[] = [];
      const yapilandirma = postaYapilandirmasi();
      if (!yapilandirma.tamam) {
        const neden = yapilandirma.kip === 'kapali' ? 'kapali' : 'yapilandirilmamis';
        for (let i = 0; i < recipients.length; i++) dusenler.push(neden);
      } else {
        const bitis = Date.now() + KAMPANYA_SURE_BUTCESI_MS;
        let artArdaHata = 0;
        for (const [sira, recipient] of recipients.entries()) {
          const durma = artArdaHata >= KAMPANYA_ART_ARDA_HATA ? 'durduruldu' : Date.now() >= bitis ? 'sure-doldu' : null;
          if (durma !== null) {
            for (let i = sira; i < recipients.length; i++) dusenler.push(durma);
            break;
          }
          const personalised = body.replace(/\{\{name\}\}/gi, recipient.name || recipient.email.split('@')[0]);
          // Ad ve gövde birlikte kaçışlanır (alıcı adı kayıttan gelir), sonra satır sonları `<br>` olur.
          const html = `<!DOCTYPE html><html><body style="font-family:sans-serif;max-width:600px;margin:0 auto;padding:24px">
        <p>${escapeHtml(personalised).replace(/\n/g, '<br>')}</p>
        <hr style="border:none;border-top:1px solid #eee;margin:24px 0">
        <p style="font-size:11px;color:#999">Bu e-posta Cetpa ERP tarafından gönderilmiştir. Abonelikten çıkmak için lütfen bizimle iletişime geçin.</p>
      </body></html>`;
          const result = await C.sendEmail(recipient.email, subject, html);
          if (result.ok) {
            sent++;
            artArdaHata = 0;
          } else {
            dusenler.push(result.neden);
            artArdaHata = result.neden === 'baglanti' || result.neden === 'belirsiz' ? artArdaHata + 1 : 0;
            // Adres reddi bağlantı kurmadan döner: beklemeye gerek yok.
            if (result.neden === 'dis-alici' || result.neden === 'gecersiz-alici') continue;
          }
          await new Promise(r => setTimeout(r, KAMPANYA_BEKLEME_MS));
        }
      }
      const failed = dusenler.length;
      const nedenler = Object.fromEntries([...new Set(dusenler)].map(n => [n, dusenler.filter(d => d === n).length]));

      // Update campaign record if ID provided
      if (kayit !== null) {
        await kayit.update({
          sent,
          failed,
          completedAt: C.pgServerTimestamp(),
          status: sent > 0 ? 'sent' : 'failed',
        }).catch(() => {});
      }

      console.log(`[bulk-campaign] sent=${sent} failed=${failed} total=${recipients.length}`);
      return res.json({ sent, failed, nedenler });
    } finally {
      if (kimlik !== null) surenKampanyalar.delete(kimlik);
    }
  });
}
