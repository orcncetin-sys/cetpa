import express, { Request, Response, NextFunction } from "express";
import { PgBoss } from "pg-boss";
import compression from "compression";
import helmet from "helmet";
import {
  initPgShim, dbEvents, genDocId, broadcastDocChange, pgServerTimestamp,
  STREAM_INIT_MAX_ROWS, PgDocRef, PgFirestore,
  resolveSentinels, mergeDocData,
} from "./src/server/pgShim.js";
import { trackingRoutes } from "./src/server/routes/trackingRoutes.js";
import { opsRoutes } from "./src/server/routes/opsRoutes.js";
import { dinlemeAnaMakinesi, dinlemeBilgisiOlustur, type DinlemeBilgisi } from "./src/server/dinlemeAdresi.js";
// Stok kodu göçü kuru koşusu (şartname «Mikro bağlantı D» D1): kendi gövde ayrıştırıcısı genel ayrıştırıcıdan ÖNCE bağlanır.
import { STOK_KOD_GOCU_YOLLARI, stokKodGocuGovdeAyristiricisi, stokKodGocuRoutes } from "./src/server/routes/stokKodGocuRoutes.js";
import { EKSTRE_ICE_AKTAR_YOLU, bankaEkstreGovdeAyristiricisi, bankaEkstreRoutes } from "./src/server/routes/bankaEkstreRoutes.js";
import { onayRoutes } from "./src/server/routes/onayRoutes.js";
import { cariKodTaniRoutes } from "./src/server/routes/cariKodTaniRoutes.js";
import { stokKodGocuAcilisTemizligi } from "./src/server/mikro/stokKodGocuUygula.js";
import { trafikRoutes } from './src/server/routes/trafikRoutes.js';
import { surumRoutes } from './src/server/routes/surumRoutes.js';
// Tarayıcı hata bildirimi (YY-1.1): kendi sınırlayıcısı + 16 KB ayrıştırıcısı genel `apiLimiter`'dan ve genel `express.json`'dan ÖNCE bağlanır.
import { ISTEMCI_HATASI_YOLU, istemciHatasiGovdeAyristiricisi, istemciHatasiRoutes } from './src/server/routes/istemciHatasiRoutes.js';
import { istemciHatasiAyarlari } from './src/server/istemciHatasiTavan.js';
import { SURUM_DOSYASI } from './src/lib/surumKimligi.js';
import { dynamicsRoutes } from "./src/server/routes/dynamicsRoutes.js";
import { epostaRoutes } from "./src/server/routes/epostaRoutes.js";
import { kanalRoutes } from "./src/server/routes/kanalRoutes.js";
import { paymentRoutes } from "./src/server/routes/paymentRoutes.js";
import { reportsRoutes } from "./src/server/routes/reportsRoutes.js";
import { firmaKimligiRoutes } from "./src/server/routes/firmaKimligiRoutes.js";
import { MAKBUZ_EKLERI_YOLU, makbuzEkleriGovdeAyristiricisi, makbuzEkleriRoutes } from "./src/server/routes/makbuzEkleriRoutes.js";
import { tahsilatMakbuzuRoutes } from "./src/server/routes/tahsilatMakbuzuRoutes.js";
import { erpRoutes } from "./src/server/routes/erpRoutes.js";
import { aiRoutes } from "./src/server/routes/aiRoutes.js";
import { ticaretAjaniRoutes } from "./src/server/routes/ticaretAjaniRoutes.js";
import { superadminRoutes } from "./src/server/routes/superadminRoutes.js";
import { mikroRoutes } from "./src/server/routes/mikroRoutes.js";
import { escapeHtml, isValidEmail } from "./src/server/eposta.js";
import type { AdminDbLike, DocDaralt } from "./src/server/adminDbTypes.js";
import { initCrons } from "./src/server/crons.js";
import { yetimIsleriKapat, surecBaslangiciMs, bakimKilidiMesaji } from "./src/server/mikro/arkaPlanIsi.js";
import { initIsKosturucu, yetimKosulariKapat, kuruluKayitlariYaz, kosturucu } from "./src/server/isKosturucu.js";
import { kurIsiCalistir, parseTCMBRate } from "./src/server/kurIsi.js";
import { saklamaIsiCalistir } from "./src/server/saklamaIsi.js";
// Mikro gönderim defteri — açılış işareti (şartname yeniden-deneme v3 K0b; aynı `.js` yolu: uçuş kümesi mikroRoutes'la ortak).
import { olcumAcilisIsareti } from "./src/server/mikro/gonderimDefteri.js";
// Bu sürecin başlangıcı (epoch ms) — modül yüklenirken BİR KEZ. Açılış taraması bundan SONRA kaydolan yazıcı
// kaydını canlı sayar, silmez (delta hakem 2026-09-25: varsayılana bırakılan hesap testle korunmuyordu).
const SUREC_BASLANGICI_MS = surecBaslangiciMs();
import {
  initMikroMirror, initMikroTables,
} from "./src/server/mikroMirror.js";
import {
  initMikroClient,
  getMikroCreds, getMikroToken, mikroTokenCacheMap,
} from "./src/server/mikroClient.js";
import {
  initOpsWatchdog, SAKLAMA_KURALLARI,
} from "./src/server/opsWatchdog.js";
import {
  type AppRole, type DbOp, ADMIN_ROLES, STAFF_ROLES, APPEND_ONLY_COLLECTIONS, PUBLIC_WRITE_COLLECTIONS,
  isAllowed, isSelfDocAccess, blocksRoleEscalation, APP_ROLES, yoneticiRoluneDokunabilir, yalnizYoneticiMi, YONETICI_GEREKLI_YANITI,
  EXTERNAL_ROLES, disRolHesabinaDokunabilir, DIS_ROL_YONETICI_GEREKLI_YANITI } from "./src/lib/rbac.js";
import {
  TENANT_COLLECTIONS as TENANT_COLLECTION_LIST,
  USER_SCOPED_COLLECTIONS as USER_SCOPED_COLLECTION_LIST,
  SERVER_ONLY_COLLECTIONS as SERVER_ONLY_COLLECTION_LIST,
  DIS_ROL_SATIR_ALANI,
  DIS_ROL_YAZAMAZ,
  SAHIP_SATIR_ALANI,
  SUNUCU_TURETILEN_ALANLAR,
} from "./src/lib/collections.js";
import { kiraciWhere, kiraciDamgala, sunucuAlanKorumaSql, sunucuKorumaVar, sunucuTuretilenAlanlar, sesliRetGerekli, baskasininSahipKaydiMi, dokumanSahibiMi, sahiplikDenetimli, akisSatiriGorunur, akisKovalari, ayarSahibi, ayarAnahtari, ayarSatirlari, AYAR_AYRACI, satirAlani, ayrilmisKimlikMi, ayrilmisKimlikAdayi, sahipsizDurumKodu, akisOlayKarari, type KiraciKimligi } from './src/lib/tenantErisim.js';
import { esikBelgesiMi, onayLimitiDegisti } from './src/lib/muhasebeEsikleri.js';
import { rolIcinMaskele, maskeyiGeriYukle, farkDegeriMaskele, ayarAdresAlaniDegisti } from './src/lib/sirMaske.js';
import { kimlikYuzeyiKarari, KIMLIK_YUZEYI_RETLERI, ROL_OKUNAMADI_YANITI } from './src/lib/kimlikYuzeyi.js';
import { izinliTaban, genelHttpsTaban, TabanAdresHatasi, LUCA_TABAN, IYZICO_TABAN } from './src/lib/guvenliTaban.js';
import { genelAdresKati, guvenliIstek, DisIstekHatasi } from './src/server/guvenliDisIstek.js';
import { disIstekIletisi } from './src/server/disIstekIletisi.js';
import { shopifyRoutes, shopifyIsiIsle } from './src/server/routes/shopifyRoutes.js';
import { BAGLANTI_KOLEKSIYONU, baglantiKaydi } from './src/server/kanal/shopifyBaglanti.js';
import { GECERSIZ_MAGAZA_ILETISI, magazaAlani } from './src/server/kanal/magazaAlani.js';
import { MAGAZA_KAYNAGI } from './src/server/kanal/shopifyEsleme.js';
import { takipAdresi } from './src/utils/siparisler/teslimatAdresi.js';
import pg from "pg";
// vite is imported dynamically below — only in development, never in production
import path from "path";
import fs from "fs";
import multer from "multer";
import { fileURLToPath } from "url";
import dotenv from "dotenv";
import { zamanla } from "./src/server/zamanla.js";
// firebase-admin 14 NAMESPACE API'sini KALDIRDI (admin.auth(), admin.firestore(),
// admin.storage(), admin.credential artik yok) — moduler alt-yol importlari sart.
import { initializeApp, cert, type Credential, type App } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore, type Firestore, type Timestamp } from "firebase-admin/firestore";
// Mikro kolon eslestirme: projenin en tehlikeli mantigi, artik TESTLI tek
// kaynakta (src/lib/mikroKolon.ts, 10 test). Eskiden startServer()
// icinde, 9000 satirin ortasinda ve testsizdi.
import { createHmac, createHash, randomUUID, timingSafeEqual } from "crypto";
import { generateSecret as totpSecret, generateURI as totpURI } from "otplib";
import { GoogleGenAI, ThinkingLevel, Type } from "@google/genai";
import Stripe from "stripe";
import rateLimit, { ipKeyGenerator } from "express-rate-limit";
import { akisIstegiIsaretle, akisSorguBelirteci, apiSinirindanMuaf, ipSinirAnahtari, istekBasinaBirKez, kimligeGoreTavan, kullaniciSinirAnahtari, temizIstemciIp, yetkiBelirteci, type SinirBagimliliklari } from './src/server/istemciIp.js';
import { z } from "zod";
// Mağaza (www.cetpa.com.tr) sipariş talebi — dilim 1 (2026-10-08). `magazaRoutes.js` bekçiyle (opsWatchdog) AYNI yoldan içe
// aktarılır: `magazaSayaclari()` modül düzeyi sayaç okur; farklı yoldan ikinci bir modül örneği oluşsa bekçi hep sıfır görürdü.
import { magaza429, magazaIzinliKokenleriCoz, magazaZinciri } from "./src/server/routes/magazaRoutes.js";
// Mağaza dilim 2a (2026-10-10): site paneli alt zinciri + ERP kökenindeki mağaza uçları. Panel modülü de bekçiyle AYNI yoldan
// içe aktarılır (`magazaPanelSayaclari()` modül düzeyi sayaç okur — yukarıdaki notla aynı gerekçe).
import { erpCikisindaPanelIptalEt, magazaPanel429, magazaPanelZinciri } from "./src/server/routes/magazaPanelZinciri.js";
import { magazaBayiHesap429, magazaBayiYetkiKodu429, magazaErpRoutes, magazaIcerik429, magazaYetkiKodu429 } from "./src/server/routes/magazaErpRoutes.js";
// Müşteri / bayi ekranı (2026-10-21, şartname «müşteri siparişlerim»): alt zincir bekçiyle AYNI yoldan içe aktarılır
// (`magazaBayiSayaclari()` modül düzeyi sayaç okur). Bağ uçları ve bağ okuyucu ayrı modüllerde.
import { magazaBayi429, magazaBayiZinciri } from "./src/server/routes/magazaBayiZinciri.js";
import { musteriHesapRoutes } from "./src/server/routes/musteriHesapRoutes.js";
import { musteriHesapOkuyucuKur, MUSTERI_HESAP_KOLEKSIYONU } from "./src/server/musteriHesap.js";
import { panelKullanicisiKur } from "./src/server/kanal/magazaPanelKullanici.js";
import { kodDeposuKur } from "./src/server/kanal/magazaPanelKod.js";
import { iptalKur } from "./src/server/kanal/magazaPanelIptal.js";
import {
  BAYI_BELIRTECI, anahtarTuret, bayiKimlikAnahtariTuret, donusTabaniCoz, donusTabaniCozTur, panelAnahtariTuret, panelSirriVar,
} from "./src/server/kanal/magazaPanelBelirtec.js";
import {
  MAGAZA_BILDIRIM_ISCI_SECENEKLERI, MAGAZA_BILDIRIM_KUYRUGU, magazaBildirimIscisi, magazaBildirimIsteyici, magazaBildirimKacanlariKuyrukla, type MagazaBildirimDeps,
  MAGAZA_REVIZE_KUYRUGU, magazaRevizeBildirimIscisi, magazaRevizeBildirimIsteyici, magazaRevizeKacanlariKuyrukla,
} from "./src/server/kanal/magazaBildirim.js";
import { smtpYapilandirmasi, smtpIletiGonder, postaYapilandirmasi } from "./src/server/smtpPosta.js";
import { ortamdanKiraci, taramadanKiraci } from "./src/server/kiraciOrtami.js";
import { DOCS_INDEKS_DDL, DOCS_TABLOSU_DDL } from "./src/server/docsSema.js";
import { hizOlcer } from "./src/server/hizSayaci.js";
import { HIZ_TABLOSU_DDL, hizBosaltVeYaz } from "./src/server/hizDeposu.js";
import { takipKoduMu, eskiTakipYoluAcik, gorunenTakipNo } from './src/lib/takipKodu.js';
import { takipKoduAlVeyaUret, takipKoduylaSiparis } from './src/server/takipKodu.js';
import { gorulebilirSiparisOku } from './src/server/gorulebilirSiparis.js';
import { yaziciyiIstegeBagla } from './src/server/bakimKilidi.js';
import { mfaCerezAnahtari } from './src/server/mfaAnahtari.js';
import { kodDenetle } from './src/server/dogrulamaKodu.js';
import { calismaKipi, denemeMi, DenemeKipiHatasi, kipAcilisSorunlari } from './src/server/calismaKipi.js';

dotenv.config();

// ── Çalışma kipi (G1 deneme yalıtımı A2): yanlış kip / veritabanı / dinleme adresi eşleşmesinde süreç açılmaz ──
// `NODE_ENV`'den bağımsızdır.
{
  const sorunlar = kipAcilisSorunlari(process.env, dinlemeAnaMakinesi(process.env, process.env.NODE_ENV === 'production'));
  if (sorunlar.length) {
    console.error('KRITIK: calisma kipi yapilandirmasi hatali, cikiliyor:\n  - ' + sorunlar.join('\n  - '));
    process.exit(1);
  }
  if (denemeMi()) console.log('[kip] deneme: dis sisteme istek ve zamanlanmis isler kapali');
}

// ── Global fetch varsayılan timeout (P11) ───────────────────────────────────
// Node fetch varsayılanı SÜRESİZ bekler; asılı bir upstream (Mikro/Shopify/
// Paraşüt/Luca/GIB/kargo...) o isteği/cron'u sonsuza kadar bloke edebilir.
// Açık `signal` verilmemiş her çağrıya 30 sn'lik bir timeout ekliyoruz; kendi
// signal'ını verenlere (ör. TCMB 8 sn) dokunmuyoruz.
const _rawFetch = globalThis.fetch;
globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
  // Deneme kipi: hiçbir istek çıkmaz (istisna listesi yok, geri döngü dâhil); ret eşzamanlı fırlatma değil, reddedilmiş sözdür.
  if (denemeMi()) return Promise.reject(new DenemeKipiHatasi());
  if (init && init.signal) return _rawFetch(input, init);
  return _rawFetch(input, { ...init, signal: AbortSignal.timeout(30000) });
}) as typeof fetch;

// ── Zorunlu prod yapılandırması: hızlı-başarısız (P14) ──────────────────────
// Eksik kritik config'le SESSİZCE bozuk çalışmak yerine açılışta dur. Sadece
// gerçekten zorunlu olanları kontrol ederiz (sağlıklı prod bunları zaten taşır).
if (process.env.NODE_ENV === 'production') {
  const problems: string[] = [];
  if (!process.env.DATABASE_URL) problems.push('DATABASE_URL (uygulama /api/db olmadan calisamaz)');
  // Oturum ve MFA çerezi imza anahtarları bu iki değerden türetilir (MFA sırası: src/server/mfaAnahtari.ts);
  // ikisi de yoksa geliştirme yedeği devreye girerdi, üretimde açılış durur (P2).
  if (!process.env.SESSION_TOKEN_SECRET && !process.env.FIREBASE_PRIVATE_KEY) {
    problems.push('SESSION_TOKEN_SECRET veya FIREBASE_PRIVATE_KEY (yoksa oturum/MFA imzasi sabit sabite duser)');
  }
  if (problems.length) {
    console.error('KRITIK: zorunlu prod yapilandirmasi eksik, cikiliyor:\n  - ' + problems.join('\n  - '));
    process.exit(1);
  }
}

// ── Zod validation schemas & helper ────────────────────────────────────────
function validate<T>(schema: z.ZodSchema<T>, data: unknown, res: Response): T | null {
  const result = schema.safeParse(data);
  if (!result.success) {
    res.status(400).json({ success: false, error: 'Geçersiz istek gövdesi.', details: result.error.flatten() });
    return null;
  }
  return result.data;
}

// EmailSendSchema src/server/schemas.ts'e TASINDI (2026-08-26).




// AiChatSchema src/server/schemas.ts'e TASINDI (2026-08-26) - aiRoutes.ts
// oradan import ediyor; sema ile tipi tek kaynakta tutmak icin.

// ── Firebase Admin SDK ──────────────────────────────────────────────────────
// adminDb is assigned after the PgFirestore class definition below: PostgreSQL
// shim when DATABASE_URL is set, real Firestore otherwise (local-dev fallback).
let adminDb: PgFirestore | null = null;

/**
 * `adminDb`yi ZORUNLU olarak dondurur.
 *
 * `adminDb` bir `let` ve baslangicta null; rotalar init'ten SONRA kosar, yani
 * pratikte doludur — ama tip bunu bilemez ve her cagri yerine null kontrolu
 * serpistirmek 20+ yerde gurultu olurdu. Getter TEK YERDE gurultulu basarisiz
 * olur: `undefined.collection is not a function` yerine ne oldugunu SOYLEYEN
 * bir hata.
 *
 * MODUL DUZEYINDE (2026-08-26): startServer icinde tanimliyken, dosyada DAHA
 * ONCE gelen rota kayitlari ("used before its declaration") onu goremiyordu.
 */
const adminDbZorunlu = (): AdminDbLike => {
  if (!adminDb) throw new Error('adminDb henuz hazir degil (init tamamlanmadan rota calisti)');
  return adminDb;
};
let adminFirestoreFallback: Firestore | null = null;
// Gemini anahtar önbelleği (settings/aiConfig kaynaklı) — modül düzeyinde ki
// hem çözümleyici (resolveGeminiClient) hem de /api/db settings yazma yolu
// erişebilsin. UI'dan yeni anahtar kaydedilince invalidateGeminiKeyCache()
// çağrılır → 5 dk TTL beklenmeden anında etkir.
let geminiKeyCache: { key: string; model: string; ts: number } | null = null;
const invalidateGeminiKeyCache = () => { geminiKeyCache = null; };
// Watchdog'un günlük AI sağlık kontrolü — startServer içindeki resolver'lara
// erişim gerektirdiği için orada kurulur, modül-düzeyi watchdog buradan çağırır.
let aiHealthProbe: (() => Promise<{ ok: boolean; detail: string }>) | null = null;
const FIRESTORE_DB_ID = "ai-studio-d243947a-133d-4934-af2e-eff3bb6aeea7";
const PROJECT_ID = "gen-lang-client-0628151245";

try {
  let credential: Credential | undefined;

  // Option 1: explicit env-var credentials (VDS / any server without ADC)
  const fbEmail = process.env.FIREBASE_CLIENT_EMAIL;
  const fbKey   = process.env.FIREBASE_PRIVATE_KEY?.replace(/\\n/g, '\n');
  if (fbEmail && fbKey) {
    credential = cert({ projectId: PROJECT_ID, clientEmail: fbEmail, privateKey: fbKey });
    console.log("Firebase Admin: using FIREBASE_CLIENT_EMAIL / FIREBASE_PRIVATE_KEY ✓");
  }
  // Option 2: GOOGLE_APPLICATION_CREDENTIALS file (local dev / Cloud Run ADC)
  // Falls through to ADC automatically when credential is undefined

  const adminApp: App = credential
    ? initializeApp({ credential, projectId: PROJECT_ID })
    : initializeApp({ projectId: PROJECT_ID });

  // v13'te adminApp.firestore() vardi; v14'te App uzerinde boyle bir metod yok.
  //
  // databaseId ARTIK ACIK IMZAYLA veriliyor: eskiden `.settings({ databaseId })`
  // ile gecirilliyordu ki bu hicbir zaman belgelenmis bir Firestore ayari
  // degildi. v14 `getFirestore(app, databaseId)` asiri yuklemesini sunuyor —
  // sessizce VARSAYILAN veritabanina baglanma ihtimalini tamamen kaldirir.
  // Yanlis veritabani, hicbir hata vermeden bos/yanlis veri okumak demekti.
  adminFirestoreFallback = getFirestore(adminApp, FIRESTORE_DB_ID);
  console.log("Firebase Admin SDK initialised ✓");
} catch (e) {
  console.warn("Firebase Admin SDK not initialised:", (e as Error).message);
}

// ── Security: Firebase Auth middleware ──────────────────────────────────────
/**
 * Middleware that verifies a Firebase ID token in the Authorization header.
 * Usage: app.post('/api/secret', requireAuth, handler)
 */
async function requireAuth(req: Request, res: Response, next: NextFunction): Promise<void> {
  // Ayıklama hız sınırı anahtarıyla AYNI işlevden (istemciIp.yetkiBelirteci): ayrışırlarsa sınırlayıcının tanımadığı ama bu kapının
  // kabul ettiği yazım kimlikli kullanıcıya IP kovasını da açar (tavan ikiye katlanır).
  const token = yetkiBelirteci(req.headers.authorization);
  if (!token) {
    // Halka açık formlara kimlik doğrulaması olmadan POST atılabilir (ör: demoRequests)
    if (req.method === 'POST' && req.path.startsWith('/api/db/')) {
      const coll = req.path.split('/')[3];
      if (coll && PUBLIC_WRITE_COLLECTIONS.has(coll)) {
        return next();
      }
    }
    res.status(401).json({ error: 'Missing Authorization header.' });
    return;
  }
  try {
    const decoded = await getAuth().verifyIdToken(token);
    (req as Request & { uid: string; userEmail?: string; emailVerified?: boolean }).uid = decoded.uid;
    (req as Request & { uid: string; userEmail?: string; emailVerified?: boolean }).userEmail = decoded.email;
    (req as Request & { uid: string; userEmail?: string; emailVerified?: boolean }).emailVerified = decoded.email_verified === true;
    // Giriş bilgisi (2026-10-21, şartname «müşteri siparişlerim» H1): sağlayıcı ve ERP giriş anı YEREL doğrulamadan — yalnız müşteri
    // ekranı köprüsü okur (routes/magazaErpRoutes `bayiKopruYetkisi`: e-posta + şifre, 12 saat, son iptalden sonra); personel uçları
    // OKUMAZ. Alan yoksa '' / 0 (köprü ikisini de reddeder).
    (req as Request & { girisSaglayici?: string }).girisSaglayici = typeof decoded.firebase?.sign_in_provider === 'string' ? decoded.firebase.sign_in_provider : '';
    (req as Request & { girisZamaniSn?: number }).girisZamaniSn = typeof decoded.auth_time === 'number' ? decoded.auth_time : 0;
    // Askıya alınmış kiracı firmanın kullanıcıları engellenir (süper-admin hariç).
    if (!isSuperAdmin(req)) {
      const cid = await getUserCompanyId(decoded.uid);
      if (await getCompanyStatus(cid) === 'suspended') {
        res.status(403).json({ error: 'Firma hesabınız askıya alınmıştır. Lütfen yönetici ile iletişime geçin.', code: 'COMPANY_SUSPENDED' });
        return;
      }
    }
    // TEK BOĞAZ (2026-10-11): iç rolü olmayan hesap yalnız izin listesindeki uca geçer — ayrıntı hemen aşağıda.
    if (!(await kimlikYuzeyindenGecer(req, res, decoded.uid))) return;
    next();
  } catch {
    res.status(401).json({ error: 'Invalid or expired token.' });
  }
}

/**
 * TEK BOĞAZ — `requireAuth`'un son adımı (2026-10-11, şartname «dış rol kapanışı» D4′).
 *
 * `requireAuth` eskiden yalnız «belirteç geçerli» demekti: giriş ekranından hesap açan yabancı (ROLSÜZ hesap) ve dış rol (B2B,
 * Bayi) rol kapısı taşımayan 37 uca ulaşıyordu (tarama 2026-10-11: tedarikçi kimliği, satış geçmişi, ücretli yapay zekâ kotası,
 * makbuz yükleme, LUCA / Shopify uçları). Kapanış uç başına değil BURADA: belirteç doğrulandıktan ve askı denetiminden sonra
 *   süper yönetici → geçer · rolü `STAFF_ROLES` üyesi → geçer · aksi hâlde yalnız `ROLSUZ_IZINLI_YOLLAR` geçer,
 *   kalanı `403 { error, code: 'ROL_YOK' | 'DIS_ROL' }`.
 * Karar saf işlevde (`src/lib/kimlikYuzeyi.ts` — izin listesi ve testleri orada); burada yalnız isteğin kimliği çözülür.
 * Yeni `requireAuth`'lu uç kendiliğinden kapsanır (kapı zincirin başında). İç roller ve süper yönetici için hiçbir ucun
 * davranışı değişmez; kimliksiz geçen yol (herkese açık form yazımı) `requireAuth`'un başında döner, buraya gelmez.
 *
 *  • YÖNTEM `req.method`'dur: `X-Cetpa-Method` tüneli onu yönlendirmeden ÖNCE yeniden yazar (startServer), yani bu Express'in
 *    rotayı seçtiği GERÇEK yöntemdir — `POST` + `X-Cetpa-Method: DELETE` burada `DELETE` görünür, izin listesini aşamaz.
 *  • YOL `req.originalUrl`'dir (ham hedef): karşılaştırma karakteri karakterine, normalleştirme YOK (gerekçe modül başlığında).
 *  • Rol OKUNAMAZSA ret değil 503: `getUserRole` hatayı yutup `null` döndürür — o okuyucuyla veritabanı arızasında iç personel
 *    «rolsüz» görünür ve 403 alırdı. Bu kapı hatayı yutmayan `rolOkuKati`'yi kullanır. Süper yöneticide rol hiç okunmaz.
 *  • FIRLATMAZ: `requireAuth`'un `try`'ı içinde çağrılır; fırlatsaydı «Invalid or expired token» (401) olarak görünürdü.
 * `true` → çağıran `next()` der. `false` → yanıt YAZILDI (403 / 503); çağıran yalnız döner.
 */
async function kimlikYuzeyindenGecer(req: Request, res: Response, uid: string): Promise<boolean> {
  const superAdmin = isSuperAdmin(req);
  let rol: unknown = null;
  if (!superAdmin) {
    try {
      rol = await rolOkuKati(uid);
    } catch (e) {
      console.error('[kimlik yüzeyi] rol okunamadı:', (e as Error)?.message || e);
      res.status(503).json(ROL_OKUNAMADI_YANITI);
      return false;
    }
  }
  const karar = kimlikYuzeyiKarari({ superAdmin, rol, yontem: req.method, hedef: req.originalUrl, uid });
  if (karar.gecer) return true;
  res.status(403).json(KIMLIK_YUZEYI_RETLERI[karar.kod]);
  return false;
}

/** Actor info extracted from an authenticated request — for audit logging. */
/**
 * Uygulamanin GECERLI rol listesi — TEK KAYNAK.
 *
 * Bu liste src/types.ts'teki UserRole enum'u ve src/lib/rbac.ts'teki AppRole
 * tipiyle birebir ayni olmak ZORUNDA. Daha once /api/admin/invite kendi
 * listesini elle tasiyordu ve uc uydurma rol iceriyordu (Accountant, Warehouse,
 * Viewer) — bunlarla davet edilen kullanici giris yapabiliyor ama RBAC onu
 * tanimadigi icin her yerde sessiz 403 aliyordu. Ayrica 7 gercek rol
 * (Logistics, Accounting, HR, Purchasing, Legal, Corporate, Quality) hic davet
 * edilemiyordu. Yeni rol eklenirken UC yer birlikte guncellenmeli:
 * types.ts UserRole, rbac.ts AppRole ve burasi.
 */

function reqActor(req: Request): { uid: string; email: string } {
  const r = req as Request & { uid?: string; userEmail?: string };
  return { uid: r.uid || 'system', email: r.userEmail || '' };
}


/** Adres denetimi — yalnız genel http(s) adresine izin verir. Metin kapısı; kural ve testleri:
 *  src/server/guvenliDisIstek.ts `genelAdresKati` (tabanı src/lib/guvenliTaban.ts `genelAdresMi`). Bağlanılan IP'yi `guvenliIstek` denetler. */
const isSafePublicUrl = genelAdresKati;

// users/{uid} self-write'ta sunucu-kontrollü kimlik alanlarını koru.
// Cross-tenant escalation engeli: bir kullanıcı kendi users dokümanına
// {companyId:'kurban'} yazıp o firmanın verisine erişemesin. Admin değilse
// companyId/role/status client'tan gelse bile mevcut değere sabitlenir
// (yoksa tamamen düşürülür). Login profil senkronu bu alanları göndermez,
// dolayısıyla normal akış etkilenmez.
const PROTECTED_USER_FIELDS = ['companyId', 'role', 'status'] as const;
async function pinProtectedUserFields(
  uid: string, data: Record<string, unknown>, before: Record<string, unknown> | undefined,
  superAdmin = false,
): Promise<Record<string, unknown>> {
  if (superAdmin) return data; // SaaS operatörü: kiracılar arası taşıma dahil her şey
  const role = await getUserRole(uid);
  const out = { ...data };
  const sabitle = (f: string) => { if (before && f in before) out[f] = before[f]; else delete out[f]; };
  if (role !== 'Admin') {
    for (const f of PROTECTED_USER_FIELDS) sabitle(f);
    return out;
  }
  // KİRACI ADMİN'İ (2026-08-22 denetim bulgusu C7/C19):
  // Eskiden `if (role === 'Admin') return data;` — Admin HER alanı yazabiliyordu,
  // companyId dahil. Bir kiracının Admin'i kendi users/{uid} dokümanına
  // companyId: '<baska-kiraci>' yazıp o kiracının TÜM verisine geçebiliyordu
  // (getUserCompanyId bu alanı okuyor). role/status kendi kiracısı içinde
  // yönetilebilir; companyId ise yalnız süper-admin tarafından değiştirilir.
  sabitle('companyId');
  return out;
}

// ── Sunucu tarafı RBAC (rol bazlı erişim kontrolü) ───────────────────────────
// PostgreSQL göçüyle Firestore güvenlik kuralları kalktı; yetki artık burada
// uygulanır. Politika src/lib/rbac.ts'te (saf, test edilir); rol users/{uid}
// dokümanından okunur (60 sn önbellek).

const roleCache = new Map<string, { role: AppRole; exp: number }>();
async function getUserRole(uid: string): Promise<AppRole | null> {
  const cached = roleCache.get(uid);
  if (cached && cached.exp > Date.now()) return cached.role;
  if (!adminDb) return null;
  try {
    const snap = await adminDb.collection('users').doc(uid).get();
    const role = (snap.exists ? (snap.data()?.role as AppRole) : null) || null;
    if (role) roleCache.set(uid, { role, exp: Date.now() + 60_000 });
    return role;
  } catch { return null; }
}
/**
 * `getUserRole`'un hatayı YUTMAYAN ikizi — yalnız tek boğaz (`kimlikYuzeyindenGecer`) çağırır. Veritabanı hazır değilse ya da
 * okuma başarısızsa FIRLATIR (çağıran 503 döner): `getUserRole` o durumda `null` döndürür ve «rol yok» ile «rol okunamadı»
 * ayırt edilemez — tek boğazda bu, arıza anında bütün personeli reddetmek olurdu. Başarılı okuma `getUserRole` ile AYNI
 * önbelleği (`roleCache`, 60 sn; `users` belgesi değişince düşer) ve AYNI kuralı kullanır: boş rol önbelleğe yazılmaz.
 * İkisi birlikte değişmeli (çitler: lib/kimlikYuzeyi.test.ts «rolOkuKati: hata yakalamaz…» — ortak satırlar birebir;
 * server/kimlikYuzeyi.zincir.test.ts «önbellek paylaşımı» — gerçek zincirde).
 */
async function rolOkuKati(uid: string): Promise<AppRole | null> {
  const cached = roleCache.get(uid);
  if (cached && cached.exp > Date.now()) return cached.role;
  if (!adminDb) throw new Error('veritabanı hazır değil');
  const snap = await adminDb.collection('users').doc(uid).get();
  const role = (snap.exists ? (snap.data()?.role as AppRole) : null) || null;
  if (role) roleCache.set(uid, { role, exp: Date.now() + 60_000 });
  return role;
}

/** Admin/Manager zorunlu middleware — /api/admin/* için. */
async function requireAdmin(req: Request, res: Response, next: NextFunction): Promise<void> {
  const uid = (req as Request & { uid?: string }).uid;
  const role = uid ? await getUserRole(uid) : null;
  if (role && ADMIN_ROLES.includes(role)) { next(); return; }
  res.status(403).json({ error: 'Bu işlem için yönetici yetkisi gerekir.' });
}

/**
 * Rol-bazlı uç koruması (2026-08-22 denetim bulgusu C20/C21/C22).
 *
 * requireAuth yalnız "giriş yapmış" demektir — B2B/Dealer (dış) roller dahil.
 * Bazı uçlar YALNIZ requireAuth ile korunuyordu ve RBAC'ta dar yetkili veriyi
 * (cari hareket, yaşlandırma, e-posta gönderimi) her role açıyordu.
 * Bu fabrika, bir koleksiyon için isAllowed(rol, coll, op) kuralını uca
 * uygular — böylece REST /api/db yolu ile özel uçlar AYNI politikayı paylaşır,
 * kopya bir yetki listesi oluşmaz.
 */
function requireCollectionAccess(coll: string, op: DbOp) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const uid = (req as Request & { uid?: string }).uid || '';
    if (isSuperAdmin(req) || await canAccessCollection(uid, coll, op)) { next(); return; }
    res.status(403).json({ error: 'Bu veri için yetkiniz yok.' });
  };
}
/** Yalnız iç personel (STAFF_ROLES) — dış roller (B2B/Dealer) giremez. */
async function requireStaff(req: Request, res: Response, next: NextFunction): Promise<void> {
  const uid = (req as Request & { uid?: string }).uid;
  const role = uid ? await getUserRole(uid) : null;
  if (isSuperAdmin(req) || (role && STAFF_ROLES.includes(role))) { next(); return; }
  res.status(403).json({ error: 'Bu işlem için personel yetkisi gerekir.' });
}

/** Koleksiyon+operasyon için kullanıcının yetkili olup olmadığını döner. */
async function canAccessCollection(uid: string, coll: string, op: DbOp): Promise<boolean> {
  return isAllowed(await getUserRole(uid), coll, op);
}

// ── Süper-admin (SaaS operatörü) — tüm kiracı firmaları yönetir ──────────────
// E-posta tabanlı, env ile yapılandırılır. Varsayılan: kurulum sahibi.
const SUPER_ADMIN_EMAILS = new Set(
  (process.env.SUPER_ADMIN_EMAILS || 'orcncetin@gmail.com')
    .split(',').map(e => e.trim().toLowerCase()).filter(Boolean),
);
function isSuperAdmin(req: Request): boolean {
  // Yalnız doğrulanmış e-posta güvenilir: e-posta/şifre ile doğrulanmamış bir hesap
  // (örn. SUPER_ADMIN_EMAILS'teki bir adresi ön-kayıtla ele geçirme) yetki kazanamaz.
  const r = req as Request & { userEmail?: string; emailVerified?: boolean };
  if (r.emailVerified !== true) return false;
  return SUPER_ADMIN_EMAILS.has((r.userEmail || '').toLowerCase());
}
/**
 * Kendi `users` belgesini İLK KEZ açmaya çalışan hesabın reddi (2026-10-17, şartname «kayıt kapanışı» A4; kapı: `/api/db` içindeki
 * `kendiKaydiniAcmaEngeli`). İstemcinin aynı durumdaki iletisi (App.tsx `KAYITSIZ_HESAP_ILETISI`) aynı cümledir. `code` reddin
 * nedenini ayırır (tek boğazın `ROL_YOK`'undan ayrı: bu ret izin listesinden GEÇMİŞ isteğe işleyicide verilir).
 */
const KAYIT_YOK_YANITI: Readonly<{ error: string; code: 'KAYIT_YOK' }> = Object.freeze({
  error: "Bu hesap için CETPA'da kullanıcı kaydı yok. Hesabınızı CETPA yöneticiniz açar.",
  code: 'KAYIT_YOK',
});
async function requireSuperAdmin(req: Request, res: Response, next: NextFunction): Promise<void> {
  if (isSuperAdmin(req)) { next(); return; }
  res.status(403).json({ error: 'Bu işlem için süper-admin yetkisi gerekir.' });
}

// Kiracı firma durumu (active/suspended) — 60 sn önbellekli.
const companyStatusCache = new Map<string, { status: string; exp: number }>();
async function getCompanyStatus(cid: string): Promise<string> {
  const c = companyStatusCache.get(cid);
  if (c && c.exp > Date.now()) return c.status;
  let status = 'active';
  if (adminDb) {
    try {
      const snap = await adminDb.collection('companyStatus').doc(cid).get();
      if (snap.exists) status = (snap.data()?.status as string) || 'active';
    } catch { /* varsayılan: active */ }
  }
  companyStatusCache.set(cid, { status, exp: Date.now() + 60_000 });
  return status;
}

// ── PostgreSQL document store (Firestore replacement) ───────────────────────
// One generic `docs` table: (coll, id, data jsonb). The React client talks to
// /api/db/… routes through src/lib/dbClient.ts, which mimics the Firestore API.
// Realtime fan-out is in-process (single server) via an EventEmitter feeding
// the /api/db/stream SSE endpoint.

const pgPool: pg.Pool | null = process.env.DATABASE_URL
  ? new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 10 })
  : null;

export let boss: PgBoss | null = null;

// ── Mağaza talebi bildirimi (e-posta) — bağımlılıklar MODÜL DÜZEYİNDE ──────────────────────────────────────
// İşçi `initDocsTable` içinde, yani modül yüklenirken (startServer'dan ÖNCE) kaydedilir; init'i startServer'a koymak işçiyi
// bağımlılıksız bırakırdı (aşağıdaki «AYNA BAĞIMLILIĞI» notundaki arıza sınıfı). Getter: `pgPool` o an null olsa da sorun yok.
// `appUrl` HAM ortam değeridir — yedek adrese düşen bir yardımcı VERİLMEZ: `https:` değilse / yoksa e-postaya bağlantı konmaz.
const magazaBildirimDeps: MagazaBildirimDeps = {
  getPgPool: () => pgPool,
  broadcastDocChange,
  appUrl: () => process.env.APP_URL,
};
/** `createQueue` + `work` BİTTİKTEN sonra kalkar. `boss` nesnesinin dolu olması «kuyruk hazır» demek DEĞİLDİR: olmayan kuyruğa
 *  `send` iş oluşturmaz; bayrak inikken istek süreç içi gönderime düşer (bildirim sessizce kaybolmaz). */
let magazaBildirimKuyruguHazir = false;
const magazaBildirimIste = magazaBildirimIsteyici(() => (magazaBildirimKuyruguHazir ? boss : null), magazaBildirimDeps);
/** (Mağaza dilim 2b, şartname § 10.2 (e)) Revize bildirimi AYRI kuyruktadır ve bayrağı da AYRIDIR: revize kuyruğunun KENDİ `createQueue` +
 *  `work`'ü bittikten sonra kalkar. İlk kuyruğun bayrağı paylaşılsaydı, revize işçisi bağlanamadığında işler işçisiz kuyruğa girer ve hiç
 *  işlenmezdi (bildirim sessizce gitmezdi); bayrak inikken istek süreç içi gönderime düşer. Yazma bağlamına `revizeBildirimiIste` olarak geçer. */
let magazaRevizeKuyruguHazir = false;
const magazaRevizeBildirimIste = magazaRevizeBildirimIsteyici(() => (magazaRevizeKuyruguHazir ? boss : null), magazaBildirimDeps);

// ── Mağaza paneli «ERP ile bağlan» (dilim 2a, şartname § 3) — TEK örnekler, MODÜL DÜZEYİNDE ──────────────────────────────
// Üçü de BİR kez kurulur ve bütün çağıranlara AYNI tanımlayıcı gider (her modül kendi `Map`'ini kursaydı her kod değişimi 401
// dönerdi; iptal iki ayrı örnekte tutulsaydı ERP çıkışı panel belirteçlerini öldürmezdi):
//  • `magazaPanelKullanici` — panel kapısının ve ERP mağaza uçlarının kullanıcı okuyucusu; hatayı YUTMAZ (kapı 503 döner).
//    Önbelleği ÜÇ yerde düşer: aşağıdaki `dbEvents` dinleyicisinde `users` ve `companyStatus` olayları + MFA yazan üç uç.
//  • `magazaPanelKodDeposu` — yetki kodu: yazan `magazaErpRoutes`, okuyup silen `/api/magaza/panel/oturum`.
//  • `magazaPanelIptal`     — iptal çifti: panel kapısı, panel `cikis` ucu ve ERP `POST /api/db/session/logout` işleyicisi.
// Modül düzeyinde: `dbEvents` dinleyicisi modül yüklenirken kaydedilir. Getter: `adminDb` / `pgPool` o an null olsa da sorun yok.
const magazaPanelKullanici = panelKullanicisiKur({ adminDb: () => adminDb, pgPool: () => pgPool });
const magazaPanelKodDeposu = kodDeposuKur();
const magazaPanelIptal = iptalKur({ adminDb: () => adminDb });
// Müşteri / bayi ekranı köprüsü (2026-10-21): bayi kodları AYRI depo örneğinde (panel kodu bayi oturumunda, bayi kodu panel
// oturumunda bulunmaz); iptal çifti ve kullanıcı okuyucu panelle ORTAK (ERP çıkışı bayi belirteçlerini de öldürür). Bağ okuyucu
// (`musteriHesaplari/{uid}`) önbelleği aşağıdaki `dbEvents` dinleyicisinde `users` ve `musteriHesaplari` olaylarında düşer.
const magazaBayiKodDeposu = kodDeposuKur();
const musteriHesapOkuyucu = musteriHesapOkuyucuKur({ adminDb: () => adminDb });
/** Firebase yenileme belirteçlerinin iptali — TEK yardımcı: ERP çıkışı, mağaza bayi çıkışı ve müşteri erişimini kapatma. */
const firebaseYenilemeIptal = (uid: string): Promise<void> => denemeMi() ? Promise.resolve() : getAuth().revokeRefreshTokens(uid);


// ── Webhook Processors ───────────────────────────────────────────────────

// Shopify olayı: eski `processShopifyWebhook` buradaydı (kiracısız arama, sahte sıfır tutar, kayıt yokken düşen güncelleme,
// hiçbir siparişle eşleşmeyen kargo olayı — ölçüldü 2026-10-02). Yerine: src/server/kanal/shopifyEsleme.ts (saf eşleme) +
// shopifyWebhook.ts (işleyici) + routes/shopifyRoutes.ts (bağlantı uçları, webhook, kuyruk işi `shopifyIsiIsle`).

/** Price config mirroring src/types/subscription.ts — kept in sync manually */
const STRIPE_PLAN_PRICES: Record<string, { monthly: number; yearly: number; name: string }> = {
  starter:      { monthly: 99900,  yearly: 999000,  name: 'Cetpa Başlangıç' },
  professional: { monthly: 249900, yearly: 2499000, name: 'Cetpa Profesyonel' },
  business:     { monthly: 499900, yearly: 4999000, name: 'Cetpa Business' },
};
// Amounts above are in kuruş (TRY minor unit, ×100)

async function processStripeWebhook(event: any) {
  if (!adminDb) return;
  // P5-1: "islendi" isareti handler'dan SONRA yazilir. Onceden ONCE yaziliyordu:
  // handler patlayinca throw -> pg-boss retry -> retry dedup'a takilip sessizce
  // donuyordu, yani odemesi alinan abonelik HIC aktiflesmiyordu ve hicbir yeniden
  // deneme bunu kurtaramiyordu. Eszamanli cift teslimat send() singletonKey'i ile
  // serialize edilir (asagida), bu yuzden isareti sona almak yaris acmaz.
  const evRef = adminDb.collection('stripeEvents').doc(event.id);
  try {
    if ((await evRef.get()).exists) return; // zaten BASARIYLA islenmis
  } catch (e) { console.warn('[Stripe webhook] idempotency okuma hatasi:', (e as Error).message); }

  try {
    if (event.type === 'checkout.session.completed') {
      const session = event.data.object as any;
      const { firebaseUid, plan, cycle } = session.metadata ?? {};
      if (!firebaseUid || !plan || !cycle) return;

      const now   = new Date();
      const end   = new Date(now);
      if (cycle === 'monthly') end.setMonth(end.getMonth() + 1);
      else end.setFullYear(end.getFullYear() + 1);

      const planPrices: any = STRIPE_PLAN_PRICES[plan];
      const amount = planPrices ? (cycle === 'monthly' ? planPrices.monthly / 100 : planPrices.yearly / 100) : 0;

      await adminDb.collection('subscriptions').doc(firebaseUid).set({
        plan, cycle, status: 'active', startDate: now.toISOString(), endDate: end.toISOString(),
        lastPayment: now.toISOString(), stripeCustomerId: session.customer as string ?? '',
        stripeSubscriptionId: session.subscription as string ?? '',
        maxUsers: plan === 'starter' ? 1 : plan === 'professional' ? 5 : plan === 'business' ? 20 : 999,
        currentUsers: 1,
      }, { merge: true });

      await adminDb.collection('payments').add({
        userId: firebaseUid, plan, cycle, amount, currency: 'TRY', status: 'paid',
        stripeSessionId: session.id, stripeCustomerId: session.customer ?? '', date: now.toISOString(),
        createdAt: pgServerTimestamp(),
      });
      console.log(`[Stripe] Subscription activated for uid=${firebaseUid} plan=${plan}/${cycle}`);
    }

    if (event.type === 'customer.subscription.updated') {
      const sub = event.data.object as any;
      const { firebaseUid } = sub.metadata ?? {};
      if (!firebaseUid) return;

      const statusMap: Record<string, string> = { active: 'active', past_due: 'past_due', canceled: 'cancelled', unpaid: 'past_due' };
      await adminDb.collection('subscriptions').doc(firebaseUid).set({ status: statusMap[sub.status] ?? sub.status }, { merge: true });
    }

    if (event.type === 'customer.subscription.deleted') {
      const sub = event.data.object as any;
      const { firebaseUid } = sub.metadata ?? {};
      if (!firebaseUid) return;

      await adminDb.collection('subscriptions').doc(firebaseUid).set({ status: 'cancelled', cancelledAt: new Date().toISOString() }, { merge: true });
      console.log(`[Stripe] Subscription cancelled for uid=${firebaseUid}`);
    }
  } catch (e) {
    console.error('[Stripe webhook] handler error:', e);
    throw e; // isaret YAZILMADI -> pg-boss retry'i gercekten yeniden calisir
  }
  // Buraya yalnizca handler BASARIYLA bittiyse gelinir -> simdi isaretle.
  try { await evRef.set({ type: event.type, processedAt: pgServerTimestamp() }); }
  catch (e) { console.warn('[Stripe webhook] islendi isareti yazilamadi:', (e as Error).message); }
}

async function processOutboundWebhook(data: any) {
  const { url, secret, event, payload } = data;
  // SSRF KAPISI (2026-08-25): `/api/webhooks/test` ucu isSafePublicUrl'den
  // geçiyordu ama GERÇEK gönderim geçmiyordu — yani kapı test yolunda kilitli,
  // asıl yolda açıktı. Admin/Manager `webhookConfigs`'e http://127.0.0.1:.../
  // ya da 169.254.169.254 (bulut metadata) yazıp sunucuya kendi iç ağına
  // istek attırabilirdi. Kuyruğa düşmüş eski kayıtlar da buradan geçer.
  if (!isSafePublicUrl(String(url ?? ''))) {
    console.warn('[webhook] %s → %s ENGELLENDİ: public olmayan/geçersiz URL', event, url);
    return; // throw ETME: pg-boss sonsuz retry'a girmesin, kalıcı bir hata bu
  }
  try {
    const bodyStr = JSON.stringify({ event, data: payload, sentAt: new Date().toISOString() });
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (secret) headers['x-webhook-signature'] = createHmac('sha256', secret).update(bodyStr).digest('hex');
    // Yönlendirme İZLENMEZ: kapıdan geçen genel adres 307 ile iç ağa yönlendirirse gövde + imza başlığı oraya yeniden gönderilir.
    const r = await guvenliIstek(String(url), { yontem: 'POST', basliklar: headers, govde: bodyStr, sureSiniriMs: 10_000, enCokYanitBayt: 0 });
    if (r.durum >= 200 && r.durum <= 299) console.log('[webhook] %s → %s : %s', event, url, r.durum);
    // 3xx = hedef yönlendiriyor (izlenmez): kalıcı yapılandırma hatası — günlükte kod ve hedef görünsün ki nihai adres yazılabilsin.
    else console.warn('[webhook] %s → %s FAILED: %s%s', event, url, r.durum, r.durum >= 300 && r.durum < 400 ? ` (yönlendirme izlenmez → ${r.basliklar.location ?? '?'})` : '');
  } catch (e) {
    if (e instanceof DisIstekHatasi && (e.neden === 'adres' || e.neden === 'ic-ag' || e.neden === 'kip')) {
      console.warn('[webhook] %s → %s ENGELLENDİ: %s', event, url, e.neden);
      return; // kalıcı hata: kuyruk yeniden denemesin
    }
    console.warn('[webhook] %s → %s FAILED:', event, url, (e as Error).message);
    throw e;
  }
}

async function initDocsTable(): Promise<void> {
  if (!pgPool) { console.warn('DATABASE_URL not set — /api/db routes disabled.'); return; }
  // DDL TEK kaynaktan (`src/server/docsSema.ts`): gerçek motor testleri (PGlite) aynı sabiti kurar — kopya yok (dilim 2a, V10).
  await pgPool.query(DOCS_TABLOSU_DDL);
  // Kiracı filtresi indeksleri — gerekçe `docsSema.ts`'te. Hata boot'u DÜŞÜRMEZ: indeks bir optimizasyon, doğruluk koşulu değil.
  for (const ddl of DOCS_INDEKS_DDL) {
    try { await pgPool.query(ddl); }
    catch (e) { console.warn('docs indeks oluşturulamadı (devam ediliyor):', (e as Error).message); }
  }
  // Sunucu hız tabanının tablosu (`hizDeposu.ts`): kendi `try`'ında — açılamazsa yalnız ölçüm yazılamaz, açılış sürer.
  try { await pgPool.query(HIZ_TABLOSU_DDL); }
  catch (e) { console.warn('hız sayacı tablosu oluşturulamadı (devam ediliyor):', (e as Error).message); }
  console.log('PostgreSQL docs table ready ✓');
  await initMikroTables();
  await initMfaTable();
  // Stok kodu göçü (şartname D, DH8): iş süreç içinde koşar; süreç öldüyse `stok-kod-gocu …` kilidi yarım kalır ve TTL'siz kilit
  // saatlik senkronu sessizce durdururdu. Yalnız bu önekli kilit kaldırılır, çalışma başlığı «yarida» olur. Hata boot'u düşürmez.
  // «yarida» işaretlenen çalışma tek denetim satırı bırakır (aktör ve kiracı başlıktan; MKD3 dizin 2).
  try { await stokKodGocuAcilisTemizligi(pgPool, undefined, (aktor, eylem, ayrinti, kiraci) => writeAuditLog(aktor, eylem, ayrinti, undefined, kiraci)); }
  catch (e) { console.warn('stok kodu göçü açılış temizliği yapılamadı:', (e as Error).message); }
  if (process.env.DATABASE_URL && !boss) {
    boss = new PgBoss(process.env.DATABASE_URL);

    // Hata logunu BOĞMA. pg-boss 12'de kuyruk yoksa her yoklama hata üretir;
    // ham console.error 2026-07'de service-err.log'u 1.6 GB'a çıkardı (15.044
    // aynı hata bloğu, 1 Temmuz'dan beri kesintisiz) ve her yoklama ayrıca
    // PostgreSQL'e başarısız bir sorgu attı. Aynı mesajı 5 dakikada bir kez
    // logla, tekrar sayısını da yaz.
    const bossHataSon = new Map<string, { t: number; n: number }>();
    boss.on('error', (error: unknown) => {
      const anahtar = (error as { message?: string })?.message ?? String(error);
      const simdi = Date.now();
      const onceki = bossHataSon.get(anahtar);
      if (onceki && simdi - onceki.t < 5 * 60_000) { onceki.n++; return; }
      const tekrar = onceki?.n ? ` (son 5 dk'da ${onceki.n} kez daha)` : '';
      bossHataSon.set(anahtar, { t: simdi, n: 0 });
      console.error('pg-boss error:', anahtar + tekrar);
    });

    await boss.start();

    // KUYRUKLARI ÖNCE OLUŞTUR. pg-boss 12'de work() kuyruğu kendiliğinden
    // yaratmaz; olmayan kuyruğa işçi bağlamak sonsuz "Queue does not exist"
    // hata döngüsü üretir. Bu üç işçi 2026-07 boyunca tam olarak bunu yaptı.
    // createQueue idempotent — zaten varsa sorun çıkarmaz.
    const kuyruklar = ['shopify-webhook', 'stripe-webhook', 'outbound-webhook', MAGAZA_BILDIRIM_KUYRUGU, MAGAZA_REVIZE_KUYRUGU] as const;
    const olusanKuyruklar = new Set<string>();
    for (const q of kuyruklar) {
      try { await boss.createQueue(q); olusanKuyruklar.add(q); }
      catch (e) { console.warn(`pg-boss kuyruk oluşturulamadı (${q}):`, (e as Error).message); }
    }

    await boss.work('shopify-webhook', async (jobs: any) => {
      // İş `{ topic, body, cid, shopDomain, baglantiSurumu }` taşır; sır / tuz bağlantıdan yeniden okunur (routes/shopifyRoutes.ts). Fırlatırsa pg-boss yeniden dener.
      for (const job of jobs) await shopifyIsiIsle({ getAdminDb: adminDbZorunlu, pgServerTimestamp }, job.data);
    });
    await boss.work('stripe-webhook', async (jobs: any) => {
      for (const job of jobs) await processStripeWebhook(job.data.event);
    });
    await boss.work('outbound-webhook', async (jobs: any) => {
      for (const job of jobs) await processOutboundWebhook(job.data);
    });
    // Mağaza talebi bildirimi: işçi YALNIZ kuyruğu oluşturulabildiyse bağlanır (olmayan kuyruğa işçi = sonsuz hata döngüsü; yukarıdaki
    // not). `MAGAZA_BILDIRIM_ISCI_SECENEKLERI` (includeMetadata) ŞART: iş sayaçları gelmezse yeniden deneme sessizce kapanır.
    // `batchSize` VERİLMEZ (varsayılan 1): bir iş yeniden deneme isterse pg-boss toplu işin tamamını başarısız sayardı.
    // Bayrak en SONDA kalkar; işçi bağlanamazsa bildirim süreç içi yoldan gider (iniyor kalır).
    if (olusanKuyruklar.has(MAGAZA_BILDIRIM_KUYRUGU)) {
      try {
        await boss.work(MAGAZA_BILDIRIM_KUYRUGU, MAGAZA_BILDIRIM_ISCI_SECENEKLERI, magazaBildirimIscisi(magazaBildirimDeps));
        magazaBildirimKuyruguHazir = true;
      } catch (e) { console.warn(`pg-boss işçi bağlanamadı (${MAGAZA_BILDIRIM_KUYRUGU}):`, (e as Error).message); }
    }
    // Mağaza talebi REVİZE bildirimi (dilim 2b): AYNI kurallar (kuyruk oluştuysa, aynı meta seçenekleriyle, `batchSize`sız), AYRI kuyruk,
    // AYRI işçi ve AYRI bayrak — bir kuyruğun işçisi bağlanamazsa öbürünün bildirimi kuyruk yolunda kalır, bağlanamayanınki süreç içi yola düşer.
    if (olusanKuyruklar.has(MAGAZA_REVIZE_KUYRUGU)) {
      try {
        await boss.work(MAGAZA_REVIZE_KUYRUGU, MAGAZA_BILDIRIM_ISCI_SECENEKLERI, magazaRevizeBildirimIscisi(magazaBildirimDeps));
        magazaRevizeKuyruguHazir = true;
      } catch (e) { console.warn(`pg-boss işçi bağlanamadı (${MAGAZA_REVIZE_KUYRUGU}):`, (e as Error).message); }
    }
    // Kaçan bildirimler (SMTP yokken «yapılandırılmamış» kalanlar, yetim «bekliyor»): yalnız işçi bağlandıysa, teslim sondası
    // geçerse, tek SQL ile sahiplenip kuyruğa alır; açılışı beklemez, fırlatmaz, kendi günlüğünü yazar (K6, 2026-10-09).
    if (magazaBildirimKuyruguHazir) void magazaBildirimKacanlariKuyrukla(magazaBildirimDeps, () => boss).catch(() => undefined);
    // Kaçan REVİZE bildirimleri: aynı kurallar, `bildirimRevize` alanı ve revize kuyruğu; ilk bildirimin süpürmesinden bağımsız koşar.
    if (magazaRevizeKuyruguHazir) void magazaRevizeKacanlariKuyrukla(magazaBildirimDeps, () => boss).catch(() => undefined);
    console.log('pg-boss ready ✓ (kuyruklar: ' + [...olusanKuyruklar].join(', ') + ')');
  }
}
// AYNA BAGIMLILIGI MODUL DUZEYINDE BAGLANIR - startServer'da DEGIL.
//
// `initDocsTable()` asagida MODUL YUKLENIRKEN cagriliyor (startServer'dan
// once) ve icinden `initMikroTables()` kosuyor. Init'i startServer'a koyunca
// o cagri `deps()` korumasina carpip hata firlatiyordu; asagidaki `.catch`
// da onu SESSIZ bir uyariya cevirip Mikro ayna tablolarinin HIC olusmamasina
// yol aciyordu. Lokalde DATABASE_URL olmadigi icin initDocsTable erken
// donuyor ve boot testi bunu GIZLIYORDU - hata yalniz canlida gorunurdu.
// Getter kullanildigi icin pgPool o an null olsa bile sorun yok.
initMikroMirror({ getPgPool: () => pgPool });
// Zamanlanmış işlerin koşu kaydı (YY-1.2): modül düzeyinde, ilk zamanlamadan ÖNCE; havuz yoksa (yerel geliştirme) hiç yazılmaz.
initIsKosturucu({ getPgPool: () => pgPool });
// Cron'lar: eskiden bu noktada modul duzeyinde kayitliydi, oyle kaldi
// (kayit sirasi ve zamanlama davranisi birebir korunsun diye).
initCrons({ getAdminDb: adminDbZorunlu, tenantSnap, serverTenantId, pgServerTimestamp, getPgPool: () => pgPool, writeSyncLog });   // getPgPool: bakım kilidi (bakimKilidi.ts); writeSyncLog: saatlik kart senkronunun günlük satırı (08.12.2026)

initDocsTable().catch(e => console.warn('PostgreSQL init failed:', (e as Error).message));

// ── Kendi TOTP 2FA katmanımız (Firebase MFA Blaze gerektirdiği için) ─────────
// Secret'lar yalnız bu server-only tabloda; /api/db hiçbir zaman expose etmez.
async function initMfaTable(): Promise<void> {
  if (!pgPool) return;
  await pgPool.query(`CREATE TABLE IF NOT EXISTS mfa_secrets (
    uid text PRIMARY KEY,
    secret text NOT NULL,
    enabled boolean NOT NULL DEFAULT false,
    updated_at timestamptz NOT NULL DEFAULT now()
  )`);
  console.log('MFA (TOTP) tablosu hazır ✓');
}

const MFA_COOKIE_SECRET = mfaCerezAnahtari(process.env);
const MFA_COOKIE = '__cetpa_mfa';
/** Oturum çerezinin adı — modül düzeyinde: hız sınırı anahtarı da (startServer, /api/db bloğundan ÖNCE) okur. */
const SESSION_COOKIE = '__cetpa_session';
const MFA_COOKIE_MAX_AGE = 5 * 24 * 60 * 60 * 1000; // 5 gün (session ile aynı)

/** uid + exp için HMAC-imzalı token üretir. */
function signMfaToken(uid: string): string {
  const exp = Date.now() + MFA_COOKIE_MAX_AGE;
  const payload = Buffer.from(`${uid}|${exp}`).toString('base64url');
  const sig = createHmac('sha256', MFA_COOKIE_SECRET).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}
/** Token geçerli + uid eşleşiyor + süresi dolmamış mı? */
function verifyMfaToken(token: string | null, uid: string): boolean {
  if (!token) return false;
  const [payload, sig] = token.split('.');
  if (!payload || !sig) return false;
  const expected = createHmac('sha256', MFA_COOKIE_SECRET).update(payload).digest('base64url');
  // Sabit zamanlı; uzunluk BAYTLA karşılaştırılır (`timingSafeEqual` uzunluk farkında fırlatır, çağıranlar try taşımaz).
  const a = Buffer.from(sig), b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return false;
  try {
    const [tUid, tExp] = Buffer.from(payload, 'base64url').toString().split('|');
    return tUid === uid && Number(tExp) > Date.now();
  } catch { return false; }
}

// ── Kendi HMAC oturum token'ımız (Firebase session cookie yerine) ───────────
// requireAuth uid'yi zaten lokal verifyIdToken ile doğruladığından, oturumu
// kendi imzalı token'ımızla taşırız: SSE doğrulaması TAMAMEN LOKAL olur,
// Firebase'e çalışma-zamanı ağ çağrısı kalmaz (createSessionCookie/
// verifySessionCookie gitti). MFA'dan ayrı anahtar.
const SESSION_TOKEN_SECRET = process.env.SESSION_TOKEN_SECRET
  || createHash('sha256').update((process.env.FIREBASE_PRIVATE_KEY || 'cetpa-session-fallback') + ':session').digest('hex');
const SESSION_TOKEN_MAX_AGE = 5 * 24 * 60 * 60 * 1000; // 5 gün

// ── Mağaza paneli: dönüş adresi ve belirteç anahtarı (dilim 2a, şartname § 3.7) — açılışta BİR kez çözülür ────────────────
// Rota modülleri sırrı GÖRMEZ: panel zinciri yalnız türetilmiş anahtarı, ERP yetki kodu ucu yalnız dönüş adresini alır; bekçi
// yalnız VARLIKLARINI okur (`magazaPanelYapilandirmasi`, aşağıda `initOpsWatchdog`).
//  • `MAGAZA_PANEL_DONUS` (varsayılan https://www.cetpa.com.tr/panel.html): https zorunlu (üretim dışında http://localhost de),
//    kullanıcı adı / sorgu / parça yok, kökeni `MAGAZA_IZINLI_KOKENLER` listesinde. Geçersizse `null`. Kullanılan değer KURALLI
//    biçimdir (`origin + pathname`), ham ortam metni değil.
//  • Anahtar = HMAC(SESSION_TOKEN_SECRET, 'magaza-panel-v1' + dönüş adresi + APP_URL): oturum çereziyle AYNI anahtar DEĞİL,
//    ortamı da bağlar. İki sır da (`SESSION_TOKEN_SECRET`, `FIREBASE_PRIVATE_KEY`) boş / tanımsızsa `null` — yukarıdaki sabit
//    yedekle (`cetpa-session-fallback`) panel belirteci ÜRETİLMEZ (NODE_ENV'den bağımsız).
// Biri `null` ise `yetki-kodu` ve bütün `/api/magaza/panel/*` uçları 503 `panel-yapilandirilmamis` döner; bekçi kırmızı gösterir.
const magazaPanelDonusTabani = donusTabaniCoz(process.env.MAGAZA_PANEL_DONUS, {
  uretim: process.env.NODE_ENV === 'production',
  izinliKokenler: magazaIzinliKokenleriCoz(process.env.MAGAZA_IZINLI_KOKENLER),
});
const magazaPanelAnahtari = panelAnahtariTuret({
  sirVar: panelSirriVar(process.env), oturumSirri: SESSION_TOKEN_SECRET, donusTabani: magazaPanelDonusTabani, appUrl: process.env.APP_URL,
});
// ── Müşteri / bayi ekranı: dönüş adresi, belirteç anahtarı, sipariş kimliği anahtarı (2026-10-21, şartname H3) ─────────────────
// Panel satırlarıyla AYNI kurallar, AYRI tür (`BAYI_BELIRTECI`: `mb1-`, `magaza-bayi-v1`, varsayılan bayi.html — boş / boşluklu
// `MAGAZA_BAYI_DONUS` panel.html'e DÜŞMEZ). Sipariş kimliği anahtarı imza anahtarından AYRI türer. Biri `null` ise bayi köprüsünün
// ERP uçları ve bütün `/api/magaza/bayi/*` uçları 503 `bayi-yapilandirilmamis` döner; bekçi kırmızı gösterir.
const magazaBayiDonusTabani = donusTabaniCozTur(BAYI_BELIRTECI, process.env.MAGAZA_BAYI_DONUS, {
  uretim: process.env.NODE_ENV === 'production',
  izinliKokenler: magazaIzinliKokenleriCoz(process.env.MAGAZA_IZINLI_KOKENLER),
});
const magazaBayiAnahtari = anahtarTuret(BAYI_BELIRTECI, {
  sirVar: panelSirriVar(process.env), oturumSirri: SESSION_TOKEN_SECRET, donusTabani: magazaBayiDonusTabani, appUrl: process.env.APP_URL,
});
const magazaBayiKimlikAnahtari = bayiKimlikAnahtariTuret({ sirVar: panelSirriVar(process.env), oturumSirri: SESSION_TOKEN_SECRET, appUrl: process.env.APP_URL });

function signSessionToken(uid: string): string {
  const exp = Date.now() + SESSION_TOKEN_MAX_AGE;
  const payload = Buffer.from(`${uid}|${exp}`).toString('base64url');
  const sig = createHmac('sha256', SESSION_TOKEN_SECRET).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}
/** Token geçerli + süresi dolmamışsa uid döner, yoksa null. */
function verifySessionTokenUid(token: string | null): string | null {
  if (!token) return null;
  const [payload, sig] = token.split('.');
  if (!payload || !sig) return null;
  const expected = createHmac('sha256', SESSION_TOKEN_SECRET).update(payload).digest('base64url');
  // Uzunluk BAYTLA karşılaştırılır: `timingSafeEqual` bayt uzunluğu farkında FIRLATIR. Karakter sayısı aynı ama ASCII dışı
  // karakter taşıyan imza (`oturum=<yük>.%C3%A9aaa…`) eskiden RangeError → akış ucundan 500 üretiyordu (çağıranlar try dışında okur).
  const a = Buffer.from(sig), b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const [tUid, tExp] = Buffer.from(payload, 'base64url').toString().split('|');
    return Number(tExp) > Date.now() ? tUid : null;
  } catch { return null; }
}

// Kullanıcının MFA durumu (60sn önbellek).
const mfaStatusCache = new Map<string, { enabled: boolean; exp: number }>();
async function userHasMfa(uid: string): Promise<boolean> {
  const c = mfaStatusCache.get(uid);
  if (c && c.exp > Date.now()) return c.enabled;
  if (!pgPool) return false;
  try {
    const { rows } = await pgPool.query('SELECT enabled FROM mfa_secrets WHERE uid = $1', [uid]);
    const enabled = !!rows[0]?.enabled;
    mfaStatusCache.set(uid, { enabled, exp: Date.now() + 60_000 });
    return enabled;
  } catch { return false; }
}

/**
 * Bir kullanıcının iki adımlı doğrulama KAYDINI siler (Yönetici sıfırlaması — `POST /api/admin/users/:uid/mfa-sifirla`,
 * epostaRoutes.ts; şartname «dış rol kapanışı» D10). `true` = kayıt vardı ve silindi, `false` = kayıt yoktu,
 * `null` = bu kurulumda iki adımlı doğrulama tablosu yok (PostgreSQL bağlı değil). Hata YUTULMAZ (çağıran 500 döner).
 * İki önbellek de düşer: `mfaStatusCache` (yoksa `requireMfaVerified` 60 sn boyunca eski «açık» durumunu görür ve kullanıcı
 * yeniden kayıt başlatamaz) ve mağaza paneli kullanıcı okuyucusu (MFA durumunu KENDİ önbelleğinden okur).
 */
async function mfaKaydiniSil(uid: string): Promise<boolean | null> {
  if (!pgPool) return null;
  const r = await pgPool.query('DELETE FROM mfa_secrets WHERE uid = $1', [uid]);
  mfaStatusCache.delete(uid); magazaPanelKullanici.dusur(uid);
  return typeof r.rowCount === 'number' && r.rowCount > 0;
}

/** Çerez başlığından ada göre değer okur (modül düzeyi — startServer dışındaki
 *  middleware'ler de kullanabilsin). Bozuk yüzde kaçışı (`oturum=%`) = çerez YOK: `decodeURIComponent` fırlatır ve
 *  çağıranların çoğu (akış işleyicisi, MFA kapıları) bunu try DIŞINDA okur — fırlasaydı uçtan 500 çıkardı. */
function parseCookie(header: string | undefined, name: string): string | null {
  if (!header) return null;
  for (const part of header.split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) { try { return decodeURIComponent(v.join('=')); } catch { return null; } }
  }
  return null;
}

/** MFA açık kullanıcı için doğrulanmış oturum çerezi ister; MFA kapalıysa geçer.
 *  Modül düzeyinde — hem /api/db hem de bağımsız mutasyon rotaları kullanabilsin.
 *  (Önceden yalnız /api/db bloğu içinde tanımlıydı; para/stok yazan Mikro/lojistik/
 *  upload rotaları MFA'sız kalıyordu.) */
async function requireMfaVerified(req: Request, res: Response, next: NextFunction): Promise<void> {
  const uid = (req as Request & { uid?: string }).uid || '';
  if (!(await userHasMfa(uid))) { next(); return; }
  if (verifyMfaToken(parseCookie(req.headers.cookie, MFA_COOKIE), uid)) { next(); return; }
  res.status(403).json({ error: 'İki faktörlü doğrulama gerekli.', mfaRequired: true });
}


/** "Orçun Çetin" → "Orçun Ç." — kimliksiz takip sayfasında müşterinin kendi
 *  siparişi olduğunu teyit etmesine yeter, tam adı ifşa etmez. */
function maskName(name?: string): string {
  const parts = String(name ?? '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '';
  if (parts.length === 1) return parts[0];
  return `${parts.slice(0, -1).join(' ')} ${parts[parts.length - 1][0]}.`;
}

/** Tam adresi kimliksiz uca vermeyip yalnız son iki bileşeni (ilçe, il) döner.
 *  Müşteri doğru şehre gittiğini görür; sokak/kapı/daire bilgisi dışarı çıkmaz.
 *  YALNIZ ESKİ KAYIT içindir (2026-10-10): yapısal adres taşıyan kayıtta (`teslimatSehri` / `teslimatUlke`)
 *  `shippingAddress` «kalan»dır — ilçe, mahalle, sokak — ve son iki parçası sokak düzeyidir; o kayıtta bu işlev
 *  ÇAĞRILMAZ, yanıt `takipAdresi`'nden gelir (bkz. /api/track). */
function maskAddress(addr: unknown): string | null {
  if (typeof addr !== 'string' || !addr.trim()) return null;
  const parts = addr.split(',').map(p => p.trim()).filter(Boolean);
  if (parts.length <= 2) return parts.join(', ') || null;
  return parts.slice(-2).join(', ');
}

/**
 * Kimliksiz takip ucunun (`GET /api/track/:orderId`) yanıt gövdesi — TEK işlev (2026-10-19, şartname «takip kodu + LUCA reddi» TC).
 * Yalnız güvenli alanlar: e-posta, ödeme, iç referans YOK; ad kısaltılır, adres maskelenir. Bağlantı paylaşılabilir / iletilebilir
 * olduğu için PII asgaridir; tam adres ve e-posta oturum açmış personelde kalır.
 *   • KOD YOLU (`eskiYolKimligi` yok): yanıtta doküman kimliği HİÇBİR alanda yoktur — `id` alanı yok, `orderNo` siparişin GÖRÜNEN
 *     numarası (`orderNumber` metni → `shopifyOrderId` → `null`; istemci `null`'da satırı çizmez). MF kimliği
 *     (`mikrofat__<cid>__<seri>-<sıra>`) kiracıyı ve fatura sırasını verirdi.
 *   • ESKİ YOL (`eskiYolKimligi` = isteğin kimliği): gövde 2026-10-19 öncesiyle BİREBİR (`id`, `orderNo` kimlikten türer) —
 *     müşterinin elindeki eski rastgele kimlikli bağlantılar aynı sayfayı görür. Ayrılmış (`__`) kimlik bu yola hiç gelmez.
 * ADRES (2026-10-10, sipariş penceresinde ülke / il seçimi): kayıt YAPISAL adres taşıyorsa (`teslimatSehri` ya da `teslimatUlke`
 * dolu) yanıtın adresi YALNIZ il + (yurt dışıysa) ülke adıdır; `shippingAddress` bu dala HİÇ girmez — o kayıtta alan «kalan»dır
 * (ilçe, mahalle, sokak, kapı no) ve «son iki parça» maskesi sokak düzeyini dışarı verirdi. İl seçilmemiş yurt içi yeni siparişte
 * `metin` null'dur: takip sayfası adres satırı göstermez (bilerek). Yapısal DEĞİLSE (eski kayıt) maske bugünkü hâliyle çalışır —
 * yanıt birebir aynı. Karar tek yerde: utils/siparisler/teslimatAdresi `takipAdresi`; çit: src/server/teslimatAdresi.degismez.test.ts.
 * Kalem `quantity ?? 1` / `price ?? 0`: 2026-10-19 öncesi gövdeden AYNEN taşındı (eski yol birebir kalmalı — TC); takip sayfası
 * tutar hesaplamaz, yalnız gösterir.
 */
function takipYaniti(o: Record<string, unknown>, eskiYolKimligi?: string): Record<string, unknown> {
  const adres = takipAdresi(o);
  const kimlikAlanlari = eskiYolKimligi !== undefined
    ? {
        id:      eskiYolKimligi,
        orderNo: (o.shopifyOrderId as string | undefined) ?? eskiYolKimligi.slice(0, 8).toUpperCase(),
      }
    : { orderNo: gorunenTakipNo(o) };   // görünen numara — lib/takipKodu (e-posta ucuyla TEK tanım)
  return {
    ...kimlikAlanlari,
    customerName:      maskName(o.customerName as string | undefined),
    status:            o.status,
    trackingNumber:    o.trackingNumber ?? null,
    shippingAddress:   adres.yapisal ? adres.metin : maskAddress(o.shippingAddress),
    estimatedDelivery: o.estimatedDelivery ?? null,
    lineItems:         (o.lineItems as unknown[] | undefined)?.map((l: unknown) => {
      const li = l as Record<string, unknown>;
      return { name: li.name ?? li.title ?? li.sku, quantity: li.quantity ?? 1, price: li.price ?? 0 };
    }) ?? [],
    updatedAt: (o.syncedAt as { toDate?: () => Date } | null)?.toDate?.()?.toISOString() ?? null,
    createdAt: (o.createdAt as { toDate?: () => Date } | null)?.toDate?.()?.toISOString() ?? null,
  };
}



// ── Çoklu kiracı izolasyonu (companyId / userId kapsamı) ─────────────────────
// İş verisi koleksiyonları companyId ile, kullanıcı verisi userId ile izole
// edilir. Diğerleri (settings global, users RBAC, append-only loglar) filtresiz.
// Sınıflandırma src/lib/collections.ts'te — server.ts ve backfill scripti aynı
// kaynaktan okur (liste iki yerde elle kopyalanınca 2026-07'de kaydı, bkz. dosya
// başlığı). Yeni koleksiyon eklerken YALNIZ o dosyayı düzenle.
const TENANT_COLLECTIONS = new Set(TENANT_COLLECTION_LIST);
const USER_SCOPED_COLLECTIONS = new Set(USER_SCOPED_COLLECTION_LIST);
const SERVER_ONLY_COLLECTIONS = new Set(SERVER_ONLY_COLLECTION_LIST);
// Firma-bazlı izole edilen ayar anahtarları (settings/{key}). Yalnız UI/config —
// ERP/email/iyzico gibi deployment-seviyesi creds GLOBAL kalır (server cron/API okur).
// docs tablosu PK (coll,id) olduğu için id companyId ile namespace'lenir: `${cid}__{key}`.
// `muhasebeEsikleri` (onay limiti + tahsilat hatırlatma günleri; O4-B3, 08.12.2026): kiracıya özel, global kalırsa firmalar birbirinin eşiğini ezerdi.
const PER_COMPANY_SETTINGS = new Set(['app', 'erpHub', 'workingCapital', 'companyProfile', 'gib', 'muhasebeEsikleri']);

// Kullanıcının firma kimliği: users/{uid}.companyId, yoksa uid (sahip = kendi firması).
const companyIdCache = new Map<string, { cid: string; exp: number }>();
async function getUserCompanyId(uid: string): Promise<string> {
  const c = companyIdCache.get(uid);
  if (c && c.exp > Date.now()) return c.cid;
  let cid = uid;
  if (adminDb) {
    try {
      const snap = await adminDb.collection('users').doc(uid).get();
      cid = (snap.exists ? (snap.data()?.companyId as string) : '') || uid;
    } catch { /* uid fallback */ }
  }
  companyIdCache.set(uid, { cid, exp: Date.now() + 60_000 });
  return cid;
}

// Rol / kiracı önbelleği `users` dokümanı DEĞİŞTİĞİ AN düşer (2026-10-02 incelemesi). Eskiden yalnız 60 sn'lik süre vardı:
// Admin'den düşürülen kullanıcı bir dakika boyunca eski rolle istek atabiliyor, o sırada açtığı akış ise ömrü boyunca eski
// rolle — settings'te DÜZ METİN sırla — yayın alıyordu. Bütün yazma yolları (REST, süper-admin, silme) `broadcastDocChange`
// üzerinden geçtiği için tek dinleyici hepsini kapsar; açık akışı olmayan kullanıcıda da çalışır.
// Mağaza paneli (dilim 2a, § 3.5): panel kullanıcı okuyucusunun KENDİ önbelleği de AYNI dinleyicide düşer — `users` olayında o
// kullanıcı; `companyStatus` olayında TAMAMI (olay kiracı anahtarlıdır, önbellek kullanıcı anahtarlı: tek tek düşürülemez).
// Askıya alınan firmanın ya da rolü düşen kullanıcının panel belirteci 60 sn beklemeden ölür.
dbEvents.on('change', (ev: { coll?: string; id?: string }) => {
  if (ev.coll === 'users' && ev.id) { roleCache.delete(ev.id); companyIdCache.delete(ev.id); }
  if (ev.coll === 'users' && ev.id) magazaPanelKullanici.dusur(ev.id);
  if (ev.coll === 'companyStatus') magazaPanelKullanici.temizle();
  // Müşteri bağı (2026-10-21): bağ yazımı (SERVER_ONLY yazımı da süreç içi olay üretir) ve `users` değişimi bağ önbelleğini düşürür —
  // erişim kapatma / rol düşürme bayi belirtecini 60 sn beklemeden öldürür (kapı bağı ve kullanıcıyı her istekte yeniden okur).
  if ((ev.coll === 'users' || ev.coll === MUSTERI_HESAP_KOLEKSIYONU) && ev.id) musteriHesapOkuyucu.dusur(ev.id);
});

// İstek bağlamında çağıranın firması (sunucu-tarafı doğrudan yazımlara companyId
// enjekte etmek için — /api/db dışı adminDb.collection().add/set çağrıları
// injectTenant'ı atlar; bunlar bu helper ile etiketlenir). getUserCompanyId 60sn
// cache'li, döngü içinde çağrılsa da ucuz.
/**
 * Kiracı-filtreli "snapshot" — `adminDb.collection(coll).get()` ile AYNI
 * şekilde (docs[].id / data() / ref) döner ama YALNIZ verilen kiracının
 * (+ etiketsiz legacy) kayıtlarını içerir.
 *
 * NEDEN (2026-08-22 denetim bulgusu C10): on iki ayrı yerde
 * `adminDb.collection('inventory'|'leads').get()` TÜM kiracıları okuyup
 * SKU/VKN/isim eşleşmesiyle yazıyordu. Saatlik Mikro cron'u, A kiracısıyla
 * aynı SKU'ya sahip B kiracısının ürününü bulup ÜSTÜNE companyId=A yazıyor
 * (ele geçirme) ve stok/maliyetini eziyordu. Import uçları da aynı.
 * Bu yardımcı, mevcut `for (const d of snap.docs)` döngülerine dokunmadan
 * okumayı kiracıya indirger.
 */
async function tenantSnap(coll: string, cid: string, daralt?: DocDaralt): Promise<{ docs: Array<{ id: string; data: () => Record<string, unknown>; ref: PgDocRef }> }> {
  if (!adminDb) return { docs: [] };
  const rows = await loadCompanyDocs(coll, cid, daralt);
  return {
    docs: rows.map(r => {
      const { id, ...data } = r as Record<string, unknown> & { id: string };
      return { id: String(id), data: () => data, ref: adminDb!.collection(coll).doc(String(id)) };
    }),
  };
}

/**
 * Kiracı-farkında deterministik Mikro doc id'si (2026-08-22 denetim bulgusu C11).
 *
 * Import'lar dokümanı Mikro kodundan türetilmiş SABİT id ile yazıyordu:
 * `mikro-<sku>`, `mikro-depo-<no>`, `mikro-<kod>`. docs tablosunun PK'sı
 * (coll, id) — kiracı kolonu YOK. İki kiracı da kendi Mikro'sundan "depo 1"i
 * import edince ikisi de `warehouses/mikro-depo-1`e yazıyor; ikincinin
 * merge:true yazımı birincinin dokümanını (companyId dahil) ELE GEÇİRİYOR.
 *
 * Çözüm: id'ye kısa bir kiracı etiketi gir — `mikro-<tag8>-<kod>`. Ama MEVCUT
 * kiracının verisi çiftlenmesin: bu kiracıya ait (ya da etiketsiz legacy) eski
 * biçimli `mikro-<kod>` dokümanı zaten varsa ONU kullanmaya devam et. Bu
 * karar import başına TEK sorguyla (loadCompanyDocs) alınır; satır başına
 * ek okuma yok.
 */
function tenantTag(cid: string): string {
  return createHash('sha1').update(cid).digest('hex').slice(0, 8);
}
/**
 * Elde ZATEN bulunan doküman id'lerinden çözücü kurar — ek sorgu YOK.
 *
 * Çağıranların çoğu aynı koleksiyonu birkaç satır sonra `tenantSnap` ile
 * tekrar çekiyordu; iki tam gövde taraması (SELECT id, data) tek istekte
 * yapılıyordu. Zaten okunmuş id'ler varsa bunu kullan.
 */
function mikroIdCozucuIds(ids: Iterable<string>, cid: string): (anahtar: string) => string {
  const eskiBicim = new Set<string>();
  for (const raw of ids) {
    const id = String(raw);
    if (id.startsWith('mikro-')) eskiBicim.add(id);
  }
  const onek = `mikro-${tenantTag(cid)}-`;
  return (anahtar: string) => {
    const eski = `mikro-${anahtar}`;
    return eskiBicim.has(eski) ? eski : onek + anahtar;
  };
}

async function mikroIdCozucu(coll: string, cid: string): Promise<(anahtar: string) => string> {
  try {
    // Yalnız id gerekiyor — gövdeler okunmuyor.
    return mikroIdCozucuIds((await loadCompanyDocs(coll, cid)).map(r => String((r as { id: string }).id)), cid);
  } catch {
    /* okunamazsa yeni biçime düş — veri ezmekten güvenli */
    return mikroIdCozucuIds([], cid);
  }
}

/**
 * URL'den gelen bir doküman id'sini SAHİPLİK denetiminden geçirerek okur.
 *
 * `/api/db/*` yolunda sahiplik `ownsDoc` ile zorlanıyor, ama özel uçlar
 * (mutabakat, cari-hareket, makbuz…) id'yi doğrudan URL'den alıp kendi
 * kontrolünü elle yazıyordu — her biri "etiketsiz legacy kaydı kim görebilir"
 * kuralını yeniden ve biraz farklı karara bağlıyordu (2026-08-22 denetim
 * bulgusu). Tek yardımcı: yabancı kiracıda `null` döner; çağıran 404 verir,
 * böylece kaydın VARLIĞI bile sızmaz.
 */
async function sahipliDoc(
  req: Request, coll: string, id: string,
): Promise<Record<string, unknown> | null> {
  if (!adminDb) return null;
  const snap = await adminDb.collection(coll).doc(id).get();
  if (!snap.exists) return null;
  const d = snap.data() as Record<string, unknown>;
  const dc = (d.companyId as string) || '';
  // Etiketsiz (companyId'siz) eski kayıt: /api/db'deki ownsDoc ile AYNI
  // hoşgörü — göç öncesi veriyi erişilemez kılmamak için.
  if (dc && dc !== await reqCompanyId(req)) return null;
  return d;
}

/**
 * İsteği yapan kullanıcının KİRACI kimliği. Import/yazma yollarında damga
 * olarak HER ZAMAN bu kullanılır — ham `uid` DEĞİL.
 *
 * NEDEN (2026-08-22 denetim bulgusu C12/C18/C23): 7 import ucunda
 * `companyId = uid` yazılıyordu. Firmanın kurucusu için ikisi aynı olduğundan
 * hata yıllarca görünmedi; ama DAVETLE katılmış bir Admin/Accounting için
 * uid ≠ companyId'dir. Onun çalıştırdığı import firmanın mevcut kayıtlarını
 * "yabancı" sayıp tüm stok/cariyi GÖRÜNMEZ bir hayalet kiracıya yeniden
 * yazıyordu — kullanıcı "import çalıştı" görüyor, ekranlar boş kalıyordu.
 */
const reqCompanyId = (req: Request): Promise<string> =>
  getUserCompanyId((req as Request & { uid?: string }).uid || '');

// Kullanıcı oturumu OLMAYAN sunucu bağlamı (webhook) için kiracı çözümleyici:
// açık env → tek tenant → '' (çok-kiracıda belirsiz; etiketsiz bırakılır, uyarılır).
async function serverTenantId(): Promise<string> {
  const env = ortamdanKiraci();   // ad listesi tek yerde (bekçi de aynı okuyucuyu kullanır — kiraciOrtami.ts)
  if (env) return env;
  if (!adminDb) return '';
  try {
    const snap = await adminDb.collection('users').get();
    // Yalnız rolü `APP_ROLES` üyesi olan belgeler sayılır (2026-10-11, D12 — kiraciOrtami.rolluKiracilar; crons.ts `cronCompanyId`
    // AYNI yardımcıyı çağırır): giriş ekranından hesap açan yabancının rolsüz `users` belgesi ikinci kiracı sayılıp mağaza
    // sipariş talebi ucunu, site panelini ve haftalık raporu 503'e / atlamaya düşürüyordu.
    return taramadanKiraci(snap.docs.map(d => ({ id: d.id, veri: d.data() })));
  } catch { /* düş */ }
  return '';
}

// Bir koleksiyonun YALNIZ çağıranın firmasına (veya etiketsiz legacy'ye) ait
// dokümanlarını getirir — filtreyi PG'ye iter (P8/P9). Tüm koleksiyonu belleğe
// çekip JS'te elemenin yerine geçer; "lenient" anlam (companyId eşleşir VEYA
// companyId yok) korunur, rapor sayıları değişmez. pgPool yoksa shim'e düşer.
// DocDaralt src/server/adminDbTypes.ts'e TASINDI (2026-08-26) — rota
// modulleri de baglamda kullaniyor; server.ts'ten import DONGU olurdu.

async function loadCompanyDocs(
  coll: string, cid: string, daralt?: DocDaralt,
): Promise<Array<Record<string, unknown>>> {
  if (pgPool) {
    const params: unknown[] = [coll, cid];
    let sql = "SELECT id, data FROM docs WHERE coll = $1 AND (data->>'companyId' = $2 OR NOT (data ? 'companyId'))";
    if (daralt?.durumlar?.length) {
      params.push(daralt.durumlar);
      sql += ` AND data->>'status' = ANY($${params.length}::text[])`;
    }
    if (daralt?.siralaAlanDesc) {
      params.push(daralt.siralaAlanDesc);
      sql += ` ORDER BY data->>$${params.length} DESC`;
    }
    if (daralt?.tavan) {
      params.push(daralt.tavan);
      sql += ` LIMIT $${params.length}`;
    }
    const { rows } = await pgPool.query(sql, params);
    return rows.map(r => ({ id: r.id, ...(r.data as Record<string, unknown>) }));
  }
  if (!adminDb) return [];
  const snap = await adminDb.collection(coll).get();
  let out = snap.docs
    .map(d => ({ id: d.id, ...d.data() } as Record<string, unknown>))
    .filter(x => { const dc = x.companyId as string | undefined; return !dc || dc === cid; });
  // Firestore yedek yolunda aynı daraltma JS'te (lokal dev; veri kümesi küçük).
  if (daralt?.durumlar?.length) {
    const set = new Set(daralt.durumlar);
    out = out.filter(x => set.has(String(x.status ?? '')));
  }
  if (daralt?.siralaAlanDesc) {
    const k = daralt.siralaAlanDesc;
    out = out.sort((a, b) => String(b[k] ?? '').localeCompare(String(a[k] ?? '')));
  }
  if (daralt?.tavan) out = out.slice(0, daralt.tavan);
  return out;
}

// adminDb'nin ORNEKLENDIGI yer. Shim'in kendisi ve NEDEN oyle oldugu
// src/server/pgShim.ts'te — aciklamayi TEK yerde tut, yoksa biri degisince
// digeri bayatlar (2026-08-24 code-review bulgusu).
//
// eslint-disable KALDIRILDI: `no-explicit-any` muafiyeti shim SINIFLARI icindi,
// onlar pgShim.ts'e tasindi. Dosya-ici bir disable o noktadan SONUNA kadar
// gecerlidir; birakilsaydi server.ts'in kalan ~9.600 satirinda (yani cogu yeni
// duzenlemenin indigi rota tanimlarinda) her yeni `any` sessizce serbest
// kalirdi. Olculdu: 1011'den sonra hic any-uyarisi yoktu, yani hicbir seyi
// bastirmiyordu ama kapsami tum dosyaya yayilmisti.
initPgShim({ getPgPool: () => pgPool });

adminDb = pgPool
  ? new PgFirestore(pgPool)
  : (adminFirestoreFallback as unknown as PgFirestore | null);
console.log(pgPool ? 'adminDb → PostgreSQL shim ✓' : 'adminDb → Firestore fallback (DATABASE_URL yok)');

const LUCA_API_URL = process.env.LUCA_API_URL || "https://api.luca.com.tr/v1";
const LUCA_API_KEY = process.env.LUCA_API_KEY || "";
/**
 * CETPA'DAN LUCA'YA YAZIM YOK — LUCA'daki her şey Mikro'dan gelir; Cetpa'dan da gönderilen kayıt LUCA'da ÇİFT kayıt olur.
 *
 * FATURA (2026-10-19, şartname «takip kodu + LUCA reddi» LA; kullanıcı: «LUCA'daki her şey aslında Mikro'da mevcut», «Q serisi
 * LUCA'da yok, olmayacak»). Fatura Mikro'dan kesilir; muhasebeci LUCA'ya Mikro'dan aktarır. İki yol kapandı:
 * `POST /api/luca/sync/fatura` (siparişi LUCA'ya satış faturası olarak yollardı — Mikro faturalı / MF siparişi de ikinci kez
 * gidebiliyordu, uç idempotent değildi) ve `POST /api/luca/fatura-gonder` (`invoices` gövdesini LUCA e-Fatura'ya AYNEN
 * iletiyordu — kayıt okunmuyor, kiracı / durum / tekrar denetimi yoktu). Geri açılırsa Q kaydı (`faturali === false`) yine
 * hiçbir yoldan gitmez (Q şartnamesi).
 * YEVMİYE (2026-10-21, kullanıcı kararı: «Cetpa'daki yevmiye kayıtlarını LUCA'ya gönderen yol da kapatılsın mı? — kapat»).
 * `POST /api/luca/sync/yevmiye` gövdedeki fişleri tek tek LUCA `/yevmiye`'ye yollardı; yevmiye Mikro'da tutulur ve LUCA'ya
 * Mikro'dan aktarılır.
 *
 * ÜÇ UÇ AYNI KALIP: uçlar KAYITLI kalır (eski istemci anlaşılır ileti alır); kapılar ve 503 «yapılandırılmamış» denetimi önde,
 * ardından `lucaYazimiKapali` — 400 + aşağıdaki gövde. Gövde okunmaz, LUCA'ya istek GİTMEZ. İleti ve durum kodu YALNIZ burada
 * (kopya yok). LUCA'dan Cetpa'ya OKUYAN uçlar (`/api/luca/status`, `/api/luca/kontor`, `/api/luca/sync/stok`) açık.
 * Çit: src/server/takipKoduVeLuca.zincir.test.ts («LA», «LY»).
 */
const LUCA_YAZIMI_KAPALI = {
  fatura: {
    success: false,
    kod: 'LUCA_FATURA_KAPALI',
    error: "Fatura Mikro'dan kesilir ve LUCA'ya Mikro'dan aktarılır; Cetpa'dan LUCA'ya fatura gönderilmez.",
  },
  yevmiye: {
    success: false,
    kod: 'LUCA_YEVMIYE_KAPALI',
    error: "Yevmiye Mikro'da tutulur ve LUCA'ya Mikro'dan aktarılır; Cetpa'dan LUCA'ya yevmiye gönderilmez.",
  },
} as const;
/** LUCA'ya yazan kapalı ucun yanıtı (kapı ve 503 denetiminden SONRA çağrılır). */
function lucaYazimiKapali(res: Response, tur: keyof typeof LUCA_YAZIMI_KAPALI): void {
  res.status(400).json(LUCA_YAZIMI_KAPALI[tur]);
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// In-memory cache for exchange rates
let cachedExchangeRates: { rates: Record<string, number>, source: string, updatedAt: string } | null = null;

// Belirli bir tarih için kuru DOĞRUDAN TCMB'nin tarihsel arşivinden çeker
// (kendi arşivimizi tutmak yerine — TCMB arşivi 1996'ya kadar geri gider, bizim
// arşiv ise yalnız bugünden ileri birikebilirdi). Hafta sonu/tatilde o günün
// XML'i yayınlanmadığından en yakın önceki iş gününe (7 güne kadar) kayar.
// Sonuç bellekte cache'lenir — tarihsel kur asla değişmez, sonsuz cache güvenli.
const tcmbHistoricalCache = new Map<string, { USD: number; EUR: number }>();
async function fetchTCMBRateForDate(dateStr: string): Promise<{ USD: number; EUR: number; date: string } | null> {
  const d = new Date(`${dateStr}T12:00:00Z`);
  for (let i = 0; i < 7; i++) {
    const yyyy = d.getUTCFullYear();
    const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
    const dd = String(d.getUTCDate()).padStart(2, '0');
    const key = `${yyyy}-${mm}-${dd}`;
    const cached = tcmbHistoricalCache.get(key);
    if (cached) return { ...cached, date: key };
    const url = `https://www.tcmb.gov.tr/kurlar/${yyyy}${mm}/${dd}${mm}${yyyy}.xml`;
    try {
      const res = await fetch(url, { headers: { Accept: 'application/xml, text/xml' }, signal: AbortSignal.timeout(8000) });
      if (res.ok) {
        const xml = await res.text();
        const usd = parseTCMBRate(xml, 'USD', 'ForexSelling');
        const eur = parseTCMBRate(xml, 'EUR', 'ForexSelling');
        if (usd && eur) {
          const rates = { USD: usd, EUR: eur };
          tcmbHistoricalCache.set(key, rates);
          return { ...rates, date: key };
        }
      }
    } catch { /* sonraki (önceki) güne dene */ }
    d.setUTCDate(d.getUTCDate() - 1);
  }
  return null;
}

// Kur çekimi `src/server/kurIsi.ts`te (YY-1.2 K4): `fetch`, saat ve önbellek parametreyle verilir; iş koşturucudan geçer (her koşu
// `isKosulari`'na iz bırakır). Açılıştaki ilk çekim de aynı koşturucudan geçer.
const kurGovdesi = () => kurIsiCalistir({
  fetch: (url, init) => fetch(url, init),
  simdi: () => Date.now(),
  apiKey: process.env.EXCHANGE_RATE_API_KEY,
  onbellegeYaz: k => { cachedExchangeRates = k; },
});
// Schedule cron job
zamanla('*/30 * * * *', kosturucu('kur', kurGovdesi));
if (!denemeMi()) void kosturucu('kur', kurGovdesi)(); // Initial fetch

// ── Mikro Jump API — Config & Helpers ───────────────────────────────────────
// All Mikro calls MUST originate from this server (whitelisted IP requirement).
// Token: OpenID Connect via onlinekullanici.mikro.com.tr (~6h validity)
// API:   jumpbulutapigw.mikro.com.tr — bearer token + Mikro context in body
//
// ⚠️ İKİ FARKLI DAĞITIM MODELİ (2026-07-27, resmi Postman koleksiyonundan doğrulandı):
//
//  1) LOKAL Jump (V16/V17 sunucuya kurulu — BİZİM DURUMUMUZ):
//     Base: http://localhost:8094/Api/APIMethods   (V16 => 8084)
//     Kimlik: Authorization header YOK (215/215 istekte yok). Kimlik yalnız
//     gövdedeki {Mikro:{FirmaKodu,CalismaYili,KullaniciKodu,Sifre}} ile taşınır.
//     Alias/ApiKey bu modda kullanılmaz (APILogin dışında).
//
//  2) JumpBulut (bulut gateway): https://jumpbulutapigw.mikro.com.tr/ApiJB/ApiMethods
//     Kimlik: onlinekullanici.mikro.com.tr'den OIDC bearer token + Alias.
//     NOT: bu host Cloudflare arkasında; 8084/8094 portlarını PROXY'LEMEZ.
//
// Mod, MIKRO_API_URL'in host'undan otomatik seçilir (localhost/127.0.0.1/özel IP
// => lokal mod: token alma adımı ATLANIR). Gerekirse MIKRO_LOCAL=0/1 ile ezilir.
// Gunde bir, bekciden once (bekci sonucu raporlayabilsin). Gövde `src/server/saklamaIsi.ts`te (YY-1.2 K4).
zamanla('15 8 * * *', kosturucu('saklama', () => saklamaIsiCalistir({ havuz: pgPool, kurallar: SAKLAMA_KURALLARI })));
// Açılışta bir kez: sunucu dolu diskle ayağa kalkmışsa hemen haber ver.

/** Bekçiyi koştur, BOZUK kontrol varsa e-posta at (2026-07-28).
 *  Tamamen kod — AI/token maliyeti YOK. Sessizlik = iyi haber:
 *  her şey yolundaysa posta GÖNDERİLMEZ (gürültü olmasın).
 *  Alıcı: OPS_ALERT_EMAIL (yoksa REPORT_RECIPIENT_EMAIL; kullanılamıyorsa yerel kutu — `uyariAlicisi`).
 *  OPS_ALERT_ALWAYS=true dersen her gün özet gelir (bozuk olmasa da). */
async function writeSyncLog(
  operation: string,
  entityType: string,
  entityId:   string,
  success:    boolean,
  mikroRef:   string | null,
  error:      string | null,
  // null = BİLİNMİYOR (açılış taraması: yarıda kalan işin süresi ölçülemedi — 0 uydurulmaz; panel '—' basar).
  duration:   number | null,
  actor?:     { uid: string; email: string },
  // Tanı ayrıntısı (ör. Mikro yanıtının ANAHTAR yolları — değer değil; mikro/belgeNo.yanitAnahtarYollari).
  ayrinti?:   Record<string, unknown>,
  // İç denetim satırının kiracısı (şartname «fatura gövde + gece MF» § 3, 2026-10-18). Sistem aktörünün (`uid:'system'`)
  // kullanıcı belgesi yok: `getUserCompanyId` uid'ye düşer, satır `companyId:'system'` olur ve kiracının Denetim Kaydı'nda
  // görünmez. Verilmezse BUGÜNKÜ davranış — bugün yalnız gece faturadan-sipariş adımı verir (uç ve öteki gece adımları değişmedi).
  // `denetimsiz` (08.12.2026): syncLog satırı yazılır, iç denetim satırı YAZILMAZ. Saatlik kart senkronu başarılı her koşuda satır
  // yazar; denetim kaydına günde 24 «başarılı» satır düşmesin (başarısız koşu denetime yine yazılır).
  secenek?:   { denetimKiracisi?: string; denetimsiz?: boolean }
): Promise<void> {
  if (!adminDb) return;
  try {
    await adminDb.collection('syncLog').add({
      timestamp:  pgServerTimestamp(),
      operation,
      entityType,
      entityId,
      success,
      mikroRef,
      error,
      duration,
      ...(actor ? { userId: actor.uid, userEmail: actor.email } : {}),
      ...(ayrinti ? { ayrinti } : {}),
    });
  } catch (e) {
    console.warn('syncLog write failed:', e);
  }
  if (actor && !secenek?.denetimsiz) {
    await writeAuditLog(actor, operation, success
      ? `${entityType}/${entityId}${mikroRef ? ` → ${mikroRef}` : ''} (${duration}ms)`
      : `HATA: ${error} — ${entityType}/${entityId}`, undefined, secenek?.denetimKiracisi);
  }
}

/** Write an entry to the auditLog collection — same schema the client's
 *  logAuditAction uses, so server-side operations appear in the audit screen.
 */
// Değişiklik denetimi yapılacak hassas koleksiyonlar (before/after diff).
const AUDITED_COLLECTIONS = new Set(['orders', 'leads', 'inventory', 'users', 'settings', 'priceLists', 'quotations']);
// Silme (DELETE) ve düzenleme her zaman loglanır; sadece gürültülü/efemeral
// koleksiyonlar audit dışı tutulur (presence, bildirim, kuyruk vb.).
const AUDIT_DENYLIST = new Set([
  'auditLog', 'notifications', 'presence', 'workflowTasks', 'userOnboarding',
  'mikroSyncQueue', 'syncRetry', 'chatMessages', 'sessions', 'exchangeRates',
]);
const shouldAudit = (coll: string) => !AUDIT_DENYLIST.has(coll);
// Gürültü/PII azaltmak için diff dışı tutulan alanlar.
const DIFF_IGNORE = new Set(['updatedAt', 'mikroSyncedAt', 'lastLogin', 'createdAt', 'timestamp', 'device', 'photoURL']);

type FieldDiff = Record<string, { from: unknown; to: unknown }>;
/** İki dokümanın üst-seviye alan farkını döner (en çok 20 alan). */
function computeFieldDiff(before: Record<string, unknown>, after: Record<string, unknown>): FieldDiff {
  const diff: FieldDiff = {};
  const keys = new Set([...Object.keys(before || {}), ...Object.keys(after || {})]);
  let n = 0;
  for (const k of keys) {
    if (DIFF_IGNORE.has(k) || n >= 20) continue;
    const a = before?.[k], b = after?.[k];
    if (JSON.stringify(a) !== JSON.stringify(b)) {
      // Uzun değerleri kırp; hassas alanları maskele
      const clip = (v: unknown) => {
        if (typeof v === 'string' && v.length > 120) return v.slice(0, 120) + '…';
        return v;
      };
      // SIR MASKESİ (2026-10-02): eskiden yalnız kırpılıyordu — `settings` denetlenen koleksiyon olduğu için sırrın eski ve yeni
      // değeri auditLog.diff'e DÜZ METİN giriyordu (auditLog'u Admin + Manager okur). Maske alan ADINA göre, koleksiyondan bağımsız.
      diff[k] = { from: clip(farkDegeriMaskele(k, a)), to: clip(farkDegeriMaskele(k, b)) };
      n++;
    }
  }
  return diff;
}

async function writeAuditLog(
  actor:   { uid: string; email: string },
  action:  string,
  details: string,
  diff?:   FieldDiff,
  // Satırın kiracısı açıkça biliniyorsa (sistem aktörü — `writeSyncLog` `secenek.denetimKiracisi`). Verilmezse bugünkü kural.
  kiraci?: string
): Promise<void> {
  if (!adminDb) return;
  try {
    await adminDb.collection('auditLog').add({
      action,
      details,
      ...(diff && Object.keys(diff).length ? { diff } : {}),
      userId:    actor.uid,
      // Kullanıcının uid'i DEĞİL, ait olduğu firmanın id'si. Tek-kullanıcılı
      // hesapta ikisi aynıdır; bir firmaya bağlı çalışanda FARKLIDIR ve uid
      // yazmak satırı firmanın denetim görünümünden düşürür (2026-07-30).
      companyId: kiraci || await getUserCompanyId(actor.uid),
      userName:  actor.email || 'Sunucu',
      userEmail: actor.email,
      source:    'server',
      timestamp: pgServerTimestamp(),
    });
  } catch (e) {
    console.warn('auditLog write failed:', e);
  }
}

// ── Startup env validation ───────────────────────────────────────────────────
// Warn once at boot for missing/placeholder values — never crash, just surface.
function validateEnv() {
  const PLACEHOLDERS = ['your_gemini_api_key_here', 'your_mikro_idm_password', 'your_md5_hash_here', 'TESTAPKEY'];
  const checks: Array<{ key: string; warn: string }> = [
    { key: 'GEMINI_API_KEY',       warn: 'AI features disabled (Vertex AI fallback active if service account present)' },
    { key: 'SHOPIFY_ACCESS_TOKEN', warn: 'Shopify sync devre dışı' },
    { key: 'MIKRO_IDM_PASSWORD',   warn: 'Mikro JumpBulut auth devre dışı' },
    { key: 'MIKRO_SIFRE',          warn: 'Mikro eski API auth devre dışı' },
    { key: 'STRIPE_SECRET_KEY',    warn: 'Stripe ödemeleri devre dışı' },
    { key: 'IYZICO_API_KEY',       warn: 'İyzico ödemeleri devre dışı' },
  ];
  const missing: string[] = [];
  for (const { key, warn } of checks) {
    const val = process.env[key] ?? '';
    if (!val || PLACEHOLDERS.includes(val)) missing.push(`  ⚠️  ${key}: ${warn}`);
  }
  // Mağaza talebi bildirimi (SMTP): eksik anahtar ADLARI tek satırda — bekçi ve işçiyle AYNI okuyucudan (smtpYapilandirmasi).
  const smtp = smtpYapilandirmasi();
  if (!smtp.tamam) missing.push(smtp.kip === 'kapali'
    ? '  ℹ️  MAGAZA_BILDIRIM=kapali: mağaza talebi bildirimi kapalı (hazırlık / geliştirme)'
    : `  ⚠️  ${smtp.eksik.join(', ') || 'SMTP'}: mağaza talebi bildirim e-postası devre dışı (talep yine yazılır) — ${smtp.kip === 'yerel' ? 'yerel kipte APP_URL https olmalı, SMTP_HOST yalnız bu makine, kapı 465 / 587 olamaz; hazırlık / geliştirmede MAGAZA_BILDIRIM=kapali' : 'yarım kimlik: ikisini de doldurun ya da ikisini de silin (yerel kip)'}`);
  // Kip her açılışta görünür (yerel kip varsayılan olduğu için sessizlik «yapılandırılmadı» sanılmasın); sır değeri yok.
  else if (smtp.kip === 'yerel') console.log('mağaza bildirimi: yerel kip — bu makinenin posta sunucusuna (127.0.0.1:25) kimliksiz teslim; alıcı/gönderen iletisim@cetpa.com.tr; hazırlık / geliştirmede MAGAZA_BILDIRIM=kapali yazın');
  else console.log('mağaza bildirimi: kimlikli kip (SMTP_HOST + SMTP_USER + SMTP_PASS)');
  if (!ortamdanKiraci()) missing.push('  ⚠️  SERVER_TENANT_COMPANY_ID: mağaza sipariş talebi ucu kiracıyı taramayla çözer; ikinci hesap açılınca 503 döner');
  if (missing.length) {
    console.warn('\n╔══ ENV WARNINGS (eksik/placeholder değerler) ══╗');
    missing.forEach(m => console.warn(m));
    console.warn('╚═══════════════════════════════════════════════╝\n');
  }
}
validateEnv();

async function startServer() {
  // Bekciyi burada baslat: `pgPool`/`adminDb` bu noktada atanmis oluyor.
  // Modul yuklenirken degil BURADA cagriliyor - cron'lar erken kurulup
  // veritabani hazir olmadan kosmasin.
  // Mikro istemcisi de burada baglanir (bkz. initOpsWatchdog gerekcesi):
  // `adminDb` bu noktada atanmis oluyor.
  // INIT YERI KURALI (2026-08-24, D4 refactor):
  // Bir modulun init'i, TUKETICILERINDEN HERHANGI BIRI modul yuklenirken
  // kosabiliyorsa MODUL DUZEYINDE cagrilmali; aksi halde startServer icinde.
  // mikroMirror bu yuzden asagida, modul duzeyinde baglaniyor: `initDocsTable()`
  // modul yuklenirken kosuyor ve icinden `initMikroTables()` cagiriyor.
  // opsWatchdog ve mikroClient icin startServer yeterli - onlarin tuketicileri
  // yalniz cron'lar ve rotalar (ikisi de olay dongusu bosaldiktan sonra).
  // Yanlis yer SESSIZ kirilma uretir: deps() hatasi bir .catch'e dusup
  // console.warn olur ve lokal boot testi bunu goremez (lokalde DATABASE_URL yok).
  initMikroClient({ getAdminDb: () => adminDb });

  initOpsWatchdog({
    getPgPool: () => pgPool as never,
    getAdminDb: adminDbZorunlu,
    pgServerTimestamp,
    getMikroCreds,
    getCachedExchangeRates: () => cachedExchangeRates,
    getAiHealthProbe: () => aiHealthProbe,
    serverTenantId,
    // Panelin gördüğü AYNI tanımlayıcıların VARLIĞI (değer değil — anahtar sırdır); bekçi ortamdan yeniden türetmez.
    magazaPanelYapilandirmasi: () => ({ anahtarVar: magazaPanelAnahtari !== null, donusVar: magazaPanelDonusTabani !== null }),
    // Müşteri / bayi ekranının AYNI kalıbı: imza + sipariş kimliği anahtarı (ikisi de sırdan) ve dönüş adresi — yalnız VARLIK.
    magazaBayiYapilandirmasi: () => ({ anahtarVar: magazaBayiAnahtari !== null && magazaBayiKimlikAnahtari !== null, donusVar: magazaBayiDonusTabani !== null }),
  });

  const app = express();
  const PORT = parseInt(process.env.PORT || '5173', 10);
  const isProd = process.env.NODE_ENV === 'production';
  const HOST = dinlemeAnaMakinesi(process.env, isProd);
  /** Dinleme başlayınca dolar (ops özetindeki `dinleme`); `opsRoutes` dinlemeden ÖNCE bağlandığı için işlevle okunur. */
  let dinlemeBilgisi: DinlemeBilgisi | null = null;

  // Trust the first proxy (nginx/Cloudflare/IIS ARR) so express-rate-limit reads real IP
  app.set('trust proxy', 1);

  // ── İstemci IP'si KAYNAĞINDA düzeltilir (2026-10-08) ────────────────────────
  // IIS / ARR `X-Forwarded-For`'a istemciyi 'IP:kapı' diye yazar; `req.ip` o dizgeydi. Sonuçları: hız sınırı kovası BAĞLANTI
  // başına sayıyordu (canlıda ölçüldü: üç ayrı bağlantıda kalan hak üçü de 299) ve `req.ip` okuyan her yer — ödeme sağlayıcısına
  // giden alıcı IP alanı dâhil — 'IP:kapı' görüyordu. Kapı burada, HER şeyden önce ayıklanır; IP'ye çözülemeyen değer olduğu gibi
  // kalır (uydurulmaz). 'trust proxy' ve IIS ayarı değişmez. Çekirdek ve testleri: src/server/istemciIp.ts.
  app.use((req, _res, next) => {
    const temiz = temizIstemciIp(req.ip);
    if (temiz !== null && temiz !== req.ip) Object.defineProperty(req, 'ip', { value: temiz, configurable: true, enumerable: true });
    next();
  });

  // ── HTTP metod tünelleme (IIS WebDAV geçici çözümü) ─────────────────────────
  // Öndeki IIS reverse-proxy'nin WebDAV modülü PUT/PATCH/DELETE fiillerini
  // uygulamaya ulaşmadan 403 ile kesiyor (POST/GET geçiyor). İstemci
  // (src/lib/dbClient.ts) bu metotları POST + X-HTTP-Method-Override başlığıyla
  // tünelliyor; burada gerçek metoda geri yazıyoruz (yönlendirmeden ÖNCE).
  // Kalıcı çözüm: deploy/windows/web.config'de WebDAV modülünü kaldırmak.
  // ÖZEL başlık adı (X-Cetpa-Method) kullanılıyor: IIS, bilinen
  // "X-HTTP-Method-Override" başlığını KENDİSİ tanıyıp isteği o metoda göre
  // WebDAV filtresiyle 403'lüyor. Özel/bilinmeyen başlığı IIS es geçer, POST
  // olarak Node'a iletir; gerçek metoda yalnız burada geri yazılır.
  app.use((req, _res, next) => {
    const override = req.headers['x-cetpa-method'];
    if (req.method === 'POST' && typeof override === 'string') {
      const m = override.toUpperCase();
      if (m === 'PATCH' || m === 'PUT' || m === 'DELETE') req.method = m;
    }
    next();
  });

  // ── İstek kimliği (P16: correlation ID) ─────────────────────────────────────
  // Her isteğe kısa bir id ver; hata loglarında ve X-Request-Id yanıt başlığında
  // taşınır, böylece bir hata canlıda log ↔ istemci ↔ upstream izi ile eşlenir.
  app.use((req, res, next) => {
    const rid = (req.headers['x-request-id'] as string | undefined)?.slice(0, 64) || randomUUID().slice(0, 8);
    (req as Request & { rid?: string }).rid = rid;
    res.setHeader('X-Request-Id', rid);
    next();
  });

  // ── Sunucu hız tabanı (`src/server/hizSayaci.ts`): `/api` isteklerinin süresi bellekte sayılır; sınırlayıcı DEĞİLDİR ──────────
  // YERİ: yöntem tünelinden SONRA (gerçek yöntem sayılır), sel korumasından ve `/api/db` rotalarından ÖNCE (daha aşağıya inerse
  // onları ve reddedilen istekleri görmez).
  app.use('/api', hizOlcer);

  // ── Hız sınırı ANAHTARLARI (2026-10-08) — çekirdek, gerekçe ve testler: src/server/istemciIp.ts ──────────────
  // İKİ üretici var ve hangi sınırlayıcının hangisini kullandığı BİLİNÇLİ:
  //  • `userOrIpKey`      — doğrulanmış kullanıcı → 'u:<uid>', değilse IP. Personelin olağan trafiği (/api, /api/db, Mikro):
  //                         aynı ofisteki (tek dış IP) kullanıcılar birbirini kilitlemesin. Kimlik BURADA, anahtar üretilirken yerelde
  //                         doğrulanır — `req.uid`'yi yalnız `requireAuth` yazar ve sınırlayıcıların çoğu ondan ÖNCE çalışır (eskiden
  //                         o dal fiilen ölüydü; anahtar hep 'IP:kapı' idi).
  //  • `yalnizIpAnahtari` — kullanıcıya ASLA yükselmez. Kimliksiz yüzeyi koruyanlar (herkese açık form, sipariş takibi, sayaç, davet,
  //                         ödeme oturumu, webhook, sel koruması): hesap açmak serbest olduğu için doğrulanmış uid ucuz üretilir; kullanıcı anahtarı bu
  //                         sınırlayıcılarda her yeni hesaba taze kova verirdi.
  // Yeni sınırlayıcı yazarken ikisinden birini AÇIKÇA seç; varsayılan üreticiye bırakma (çit: hizSiniri.degismez.test.ts).
  const sinirBagimliliklari: SinirBagimliliklari = {
    belirtecDogrula: (belirtec) => getAuth().verifyIdToken(belirtec).then(d => d.uid),
    cerezdenUid: (cerezBasligi) => verifySessionTokenUid(parseCookie(cerezBasligi, SESSION_COOKIE)),
  };
  const userOrIpKey = (istek: Request): Promise<string> => kullaniciSinirAnahtari(istek, sinirBagimliliklari);
  const yalnizIpAnahtari = (istek: Request): string => ipSinirAnahtari(istek);

  // ── Sel koruması: IP başına kaba üst sınır, HER /api isteğinde, her şeyden ÖNCE ────────────────────────────
  // Kullanıcı başına kovalar çok hesapla aşılabilir (her hesap ayrı kova) ve kullanıcı anahtarı üretilirken belirteç doğrulanır;
  // bu sınır ikisinin de önünde durur: tek IP, kaç hesapla gelirse gelsin, dakikada en çok bu kadar /api isteği atar. Tavan olağan
  // kullanımın çok üstünde (bir kullanıcının açılışı ~15 istek, süreğen kullanımı dakikada birkaç istek) — yüz kişilik ofis de sığar.
  app.use('/api', rateLimit({
    windowMs: 60 * 1000,
    max: 6000,
    standardHeaders: false,
    legacyHeaders: false,
    keyGenerator: yalnizIpAnahtari,
    message: { error: 'Too many requests, please try again later.' },
  }));

  // ── Güvenlik başlıkları (helmet) ──────────────────────────────────────────
  // CSP: React + inline runtime + Firebase Auth/Storage + SSE (self) + harici
  // CDN'lere (gstatic, googleapis) izin verir. Geliştirmede Vite HMR için gevşek.
  app.use(helmet({
    contentSecurityPolicy: isProd ? {
      directives: {
        defaultSrc: ["'self'"],
        // 'unsafe-inline' kaldırıldı (inline SW script harici dosyaya alındı /sw-register.js).
        // style-src'de korunur — Tailwind/motion runtime inline stil enjekte ediyor.
        scriptSrc: ["'self'", 'https://apis.google.com', 'https://www.gstatic.com', 'https://accounts.google.com'],
        styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
        fontSrc: ["'self'", 'https://fonts.gstatic.com', 'data:'],
        imgSrc: ["'self'", 'data:', 'https:', 'blob:'],
        connectSrc: ["'self'", 'https://*.googleapis.com', 'https://*.firebaseio.com',
          'https://identitytoolkit.googleapis.com', 'https://securetoken.googleapis.com',
          'wss://*.firebaseio.com', 'https://api.tcmb.gov.tr', 'https://accounts.google.com',
          // apis.google.com != *.googleapis.com (different domain) - GAPI's own script
          // (loaded for Google Sign-In) makes its own fetch/XHR calls here.
          'https://apis.google.com', 'https://www.gstatic.com'],
        // Google Sign-In (popup/iframe): firebaseapp.com auth handler + Google OAuth
        frameSrc: ["'self'", 'https://*.firebaseapp.com', 'https://accounts.google.com', 'https://apis.google.com'],
        objectSrc: ["'none'"],
        baseUri: ["'self'"],
        formAction: ["'self'", 'https://accounts.google.com', 'https://*.firebaseapp.com'],
      },
    } : false, // dev'de CSP kapalı (Vite HMR/eval)
    crossOriginEmbedderPolicy: false, // harici görseller/Firebase için
    // Google ile giriş (signInWithPopup): popup, accounts.google.com → firebaseapp.com
    // auth handler üzerinden ana pencereye window.opener.postMessage ile döner.
    // Varsayılan COOP "same-origin" bu opener referansını koparır → login takılır.
    // "same-origin-allow-popups" güvenliği korur ama popup'ın haberleşmesine izin verir.
    crossOriginOpenerPolicy: { policy: "same-origin-allow-popups" },
    hsts: isProd ? { maxAge: 31536000, includeSubDomains: true, preload: true } : false,
  }));

  // Gzip compression for all responses (API + static)
  app.use(compression());

  // ── Rate Limiters ────────────────────────────────────────────────────────────
  /** General API — 300 req / 15 min per IP */
  // ── /api/db — PostgreSQL-backed document store ────────────────────────────
  // Registered BEFORE the global apiLimiter: every UI interaction hits these
  // routes, so they get their own (much higher) limit.
  // `dbLimiter` TANIMI `if (pgPool) {` bloğunun DIŞINDADIR (mağaza dilim 2a, 2026-10-10; çit: magazaBaglama.degismez.test.ts):
  // ERP kökenindeki mağaza uçları (`magazaErpRoutes`) AYNI kovayı kullanır ve o modül öbür rota modülleriyle, bloğun dışında,
  // genel gövde ayrıştırıcıdan SONRA kaydolur — bağlama ancak tanım blok dışındaysa geçer. Modülü bloğun içinden kaydetmek onu
  // ayrıştırıcıdan ÖNCEYE alır, POST'ları gövdesiz bırakırdı (mikroRoutes arıza sınıfı). Sınırlayıcı tanımı havuza bağlı değildir.
  const dbLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 2000,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: userOrIpKey,
    message: { error: 'Too many database requests.' },
  });
  if (pgPool) {
    const docsDb = pgPool;
    const publicWriteLimiter = rateLimit({
      windowMs: 15 * 60 * 1000, // 15 minutes
      max: 10, // Max 10 submissions per IP
      standardHeaders: true,
      legacyHeaders: false,
      keyGenerator: yalnizIpAnahtari,
      message: { error: 'Çok fazla form gönderdiniz. Lütfen daha sonra tekrar deneyin.' },
    });
    const conditionalPublicLimiter = (req: Request, res: Response, next: NextFunction) => {
      const coll = String(req.params.coll);
      if (PUBLIC_WRITE_COLLECTIONS.has(coll)) {
        return publicWriteLimiter(req, res, next);
      }
      return next();
    };
    const dbJson = express.json({ limit: '10mb' });
    const COLL_RE = /^[A-Za-z0-9_-]{1,64}$/;
    const validColl = (c: string, res: Response): boolean => {
      if (COLL_RE.test(c)) return true;
      res.status(400).json({ error: 'Invalid collection name.' });
      return false;
    };

    // SSE stream — EventSource cannot set headers, so the ID token arrives as
    // a query param. Verified the same way requireAuth does.
    // httpOnly session cookie — SSE token'ını URL'den çıkarır (güvenlik #8).
    // POST /api/db/session {idToken} → Firebase session cookie (httpOnly+Secure+
    // SameSite) set eder; SSE bunu okur, token query'de taşınmaz.
    const SESSION_MAX_AGE = 5 * 24 * 60 * 60 * 1000; // 5 gün — parseCookie modül düzeyinde
    app.post('/api/db/session', dbLimiter, requireAuth, dbJson, (req: Request, res: Response) => {
      // requireAuth uid'yi zaten lokal verifyIdToken ile doğruladı — Firebase'e
      // ek çağrı (createSessionCookie) YOK. Kendi imzalı token'ımızı veririz.
      const uid = (req as Request & { uid: string }).uid;
      res.cookie(SESSION_COOKIE, signSessionToken(uid), {
        httpOnly: true, secure: isProd, sameSite: 'strict',
        maxAge: SESSION_MAX_AGE, path: '/api/db',
      });
      res.json({ ok: true });
    });
    // Çıkışın kimliği ÖNCE `Authorization: Bearer` belirtecinden (2026-10-21, şartname «müşteri siparişlerim» H2): dış rol akış
    // açmaz (App.tsx), oturum çerezi hiç kurulmaz — çerezden uid bulunamıyor, iptal yazılmıyordu. YEREL doğrulama (`checkRevoked`
    // YOK: çıkış ağ çağrısını beklemesin); bozuk / süresi geçmiş belirteç `null` → çereze düşer. Bearer ÖNCE: başarısız eski bir
    // çıkıştan kalan 5 günlük bayat çerez iptali başka bir uid'ye yazmasın. ASLA fırlatmaz.
    const cikisBearerUid = async (req: Request): Promise<string | null> => {
      const b = yetkiBelirteci(req.headers.authorization);
      if (!b) return null;
      try { return (await getAuth().verifyIdToken(b)).uid || null; } catch { return null; }
    };
    app.post('/api/db/session/logout', dbLimiter, async (req: Request, res: Response) => {
      res.clearCookie(SESSION_COOKIE, { path: '/api/db' });
      res.clearCookie(MFA_COOKIE, { path: '/' });
      // Kimlik önce Bearer'dan, yoksa ÇEREZDEN (uç `requireAuth` taşımaz); okuyucuların hiçbiri fırlatmaz.
      const cikisUid = (await cikisBearerUid(req)) ?? verifySessionTokenUid(parseCookie(req.headers.cookie, SESSION_COOKIE));
      // Mağaza paneli (dilim 2a, § 3.6) ve müşteri ekranı (2026-10-21): ERP çıkışı o kullanıcının BÜTÜN site paneli ve bayi
      // belirteçlerini öldürür (ortak iptal). Kimlik çözülemezse iptal yazılmaz (sayaç artar); yazım başarısız olsa da çıkış
      // tamamlanır (yardımcı fırlatmaz). Refresh token iptalinden BAĞIMSIZ ve ondan ÖNCE: Firebase arızası iptali atlatmasın.
      await erpCikisindaPanelIptalEt(magazaPanelIptal, cikisUid);
      // P2-2: çerezi silmek yetmiyordu — elde kalan Firebase ID token'ı süresi
      // (≤1sa) dolana dek geçerli kalıyordu. Refresh token'ları iptal et ki
      // çalınan/eski oturum YENİ token üretemesin. Best-effort: çıkışı asla başarısız yapma.
      try {
        if (cikisUid) await firebaseYenilemeIptal(cikisUid);
      } catch (e) { console.warn('[logout] revokeRefreshTokens başarısız:', (e as Error).message); }
      res.json({ ok: true });
    });

    // ── TOTP 2FA endpoint'leri (kendi sunucumuz, Spark-uyumlu) ──────────────
    // Kod denetimi `src/server/dogrulamaKodu.ts`'te (şimdiki ve bir önceki 30 saniyelik adım).

    // MFA brute-force kilidi — uid başına ardışık başarısız deneme; 5 hatadan sonra
    // 15 dk kilit (gevşek dbLimiter'a güvenmeyiz). Başarıda sayaç sıfırlanır.
    const mfaFailures = new Map<string, { count: number; until: number }>();
    const MFA_MAX_FAIL = 5, MFA_LOCK_MS = 15 * 60 * 1000;
    const mfaLocked = (uid: string): boolean => { const f = mfaFailures.get(uid); return !!f && f.until > Date.now(); };
    const mfaFail = (uid: string): void => {
      const f = mfaFailures.get(uid) || { count: 0, until: 0 };
      f.count++;
      if (f.count >= MFA_MAX_FAIL) { f.until = Date.now() + MFA_LOCK_MS; f.count = 0; }
      mfaFailures.set(uid, f);
    };
    const mfaLockMsg = { error: 'Çok fazla hatalı kod denemesi. 15 dakika sonra tekrar deneyin.' };

    // Kullanılan adım kaydı (uid başına, üç uçta ortak): aynı gizli anahtarla, kayıtlı adımın ve öncesinin kodu yeniden
    // kabul edilmez; anahtar değiştiyse kayıt yok sayılır. Kayıtta anahtarın kendisi değil SHA-256 özeti durur.
    const mfaKullanilan = new Map<string, { sirOzeti: string; adim: number }>();
    /**
     * Kodu denetler ve adımını AYIRIR. EŞZAMANLIDIR: denetim ile ayırma arasına başka istek giremez.
     * `null` = kod kabul edilmedi (hata sayacı yalnız geçersiz kodda artar, kullanılmış kodda artmaz). Kabul edilirse dönen
     * işlev ayırmayı geri alır (başarı işi hata verirse); araya başka bir kabul girdiyse hiçbir şeye dokunmaz.
     */
    const mfaKodAyir = (uid: string, code: string, secret: string | undefined): (() => void) | null => {
      const s = secret === undefined ? null : kodDenetle(secret, code);
      if (secret === undefined || !s?.gecerli) { mfaFail(uid); return null; }
      const sirOzeti = createHash('sha256').update(secret).digest('hex');
      const onceki = mfaKullanilan.get(uid);
      if (onceki && onceki.sirOzeti === sirOzeti && s.adim <= onceki.adim) return null;
      const yeni = { sirOzeti, adim: s.adim };
      mfaKullanilan.set(uid, yeni);
      mfaFailures.delete(uid);
      return () => {
        if (mfaKullanilan.get(uid) !== yeni) return;
        if (onceki) mfaKullanilan.set(uid, onceki); else mfaKullanilan.delete(uid);
      };
    };

    // Durum: kullanıcının MFA'sı açık mı + bu oturum doğrulanmış mı?
    app.get('/api/mfa/status', dbLimiter, requireAuth, async (req: Request, res: Response) => {
      const uid = (req as Request & { uid: string }).uid;
      const enabled = await userHasMfa(uid);
      const verified = enabled ? verifyMfaToken(parseCookie(req.headers.cookie, MFA_COOKIE), uid) : true;
      res.json({ enabled, verified });
    });

    // Kayıt 1. adım: secret üret (pending), otpauth URL döner.
    // `requireMfaVerified` (2026-10-11, şartname «dış rol kapanışı» D10): bu uç mevcut kaydı `enabled = false` + yeni gizli anahtarla
    // EZER; kapısızken yalnız parolayı (birinci adımı) bilen biri çağırıp kullanıcının iki adımlı doğrulamasını kapatabiliyor,
    // `enroll/verify` ile kendi telefonunu bağlayabiliyordu. Kapı yalnız «açık + bu oturum doğrulanmamış» durumunu keser: ilk
    // kayıt (kayıt yok / beklemede) ve kodla doğrulanmış oturumda cihaz değiştirme AYNEN çalışır. Cihazını kaybeden kullanıcı
    // artık kendi kendine sıfırlayamaz → Yönetici sıfırlar: `POST /api/admin/users/:uid/mfa-sifirla` (epostaRoutes.ts).
    app.post('/api/mfa/enroll/start', dbLimiter, requireAuth, requireMfaVerified, async (req: Request, res: Response) => {
      const r = req as Request & { uid: string; userEmail?: string };
      try {
        const secret = totpSecret();
        await pgPool!.query(
          `INSERT INTO mfa_secrets (uid, secret, enabled) VALUES ($1, $2, false)
           ON CONFLICT (uid) DO UPDATE SET secret = $2, enabled = false, updated_at = now()`,
          [r.uid, secret],
        );
        mfaStatusCache.delete(r.uid); magazaPanelKullanici.dusur(r.uid);   // panel kapısı MFA durumunu KENDİ önbelleğinden okur (mfa_secrets `docs` olayı üretmez)
        const otpauth = totpURI({ strategy: 'totp', issuer: 'CETPA', label: r.userEmail || r.uid, secret });
        res.json({ otpauth, secretKey: secret });
      } catch (e) { console.error('[mfa/enroll/start]', (e as Error).message); res.status(500).json({ error: 'MFA kaydı başlatılamadı.' }); }
    });

    // Kayıt 2. adım: kodu doğrula → enabled=true + bu oturumu doğrula.
    app.post('/api/mfa/enroll/verify', dbLimiter, requireAuth, dbJson, async (req: Request, res: Response) => {
      const uid = (req as Request & { uid: string }).uid;
      const code = String(req.body?.code || '').trim();
      if (mfaLocked(uid)) return res.status(429).json(mfaLockMsg);
      let geriAl: (() => void) | null = null;
      try {
        const { rows } = await pgPool!.query('SELECT secret FROM mfa_secrets WHERE uid = $1', [uid]);
        geriAl = mfaKodAyir(uid, code, rows[0]?.secret || undefined);
        if (!geriAl) return res.status(400).json({ error: 'Kod hatalı veya süresi doldu.' });
        await pgPool!.query('UPDATE mfa_secrets SET enabled = true, updated_at = now() WHERE uid = $1', [uid]);
        mfaStatusCache.delete(uid); magazaPanelKullanici.dusur(uid);
        res.cookie(MFA_COOKIE, signMfaToken(uid), { httpOnly: true, secure: isProd, sameSite: 'strict', maxAge: MFA_COOKIE_MAX_AGE, path: '/' });
        res.json({ ok: true });
      } catch (e) { geriAl?.(); console.error('[mfa/enroll/verify]', (e as Error).message); res.status(500).json({ error: 'Doğrulama başarısız.' }); }
    });

    // Girişte 2FA challenge: kodu doğrula → bu oturumu doğrula (cookie).
    app.post('/api/mfa/verify', dbLimiter, requireAuth, dbJson, async (req: Request, res: Response) => {
      const uid = (req as Request & { uid: string }).uid;
      const code = String(req.body?.code || '').trim();
      if (mfaLocked(uid)) return res.status(429).json(mfaLockMsg);
      try {
        const { rows } = await pgPool!.query('SELECT secret, enabled FROM mfa_secrets WHERE uid = $1', [uid]);
        if (!mfaKodAyir(uid, code, rows[0]?.enabled ? rows[0].secret : undefined)) {
          return res.status(400).json({ error: 'Kod hatalı veya süresi doldu.' });
        }
        res.cookie(MFA_COOKIE, signMfaToken(uid), { httpOnly: true, secure: isProd, sameSite: 'strict', maxAge: MFA_COOKIE_MAX_AGE, path: '/' });
        res.json({ ok: true });
      } catch (e) { console.error('[mfa/verify]', (e as Error).message); res.status(500).json({ error: 'Doğrulama başarısız.' }); }
    });

    // MFA'yı kapat (mevcut koddoğrulamasıyla).
    app.post('/api/mfa/disable', dbLimiter, requireAuth, dbJson, async (req: Request, res: Response) => {
      const uid = (req as Request & { uid: string }).uid;
      const code = String(req.body?.code || '').trim();
      if (mfaLocked(uid)) return res.status(429).json(mfaLockMsg);
      let geriAl: (() => void) | null = null;
      try {
        const { rows } = await pgPool!.query('SELECT secret, enabled FROM mfa_secrets WHERE uid = $1', [uid]);
        geriAl = mfaKodAyir(uid, code, rows[0]?.enabled ? rows[0].secret : undefined);
        if (!geriAl) return res.status(400).json({ error: 'Kod hatalı.' });
        await pgPool!.query('DELETE FROM mfa_secrets WHERE uid = $1', [uid]);
        mfaStatusCache.delete(uid); magazaPanelKullanici.dusur(uid);
        res.clearCookie(MFA_COOKIE, { path: '/' });
        res.json({ ok: true });
      } catch (e) { geriAl?.(); console.error('[mfa/disable]', (e as Error).message); res.status(500).json({ error: 'İşlem başarısız.' }); }
    });

    // requireMfaVerified artık modül düzeyinde tanımlı (userHasMfa yanında).

    // ── settings sır maskeleme — TEK KAYNAK (2026-08-25) ────────────────────
    // Eskiden yalnız REST yolunda (`redactSettings`, aşağıda) vardı. SSE hem
    // init'te ham `r.data`yı hem `broadcastDocChange`in olaya iliştirdiği
    // `data`yı olduğu gibi yayınlıyordu — yani Manager rolü, REST'te
    // ***REDACTED*** gördüğü canlı Mikro/Luca/iyzico kimlik bilgilerini
    // SSE'den DÜZ METİN alıyordu. REST'i maskeleyip akışı açık bırakmak
    // maskelemeyi tamamen anlamsız kılar.
    //
    // Rol akış başında BİR KEZ okunur (`streamRole`), satır başına DB'ye
    // gidilmez — bu yüzden çekirdek SENKRON.
    // Çekirdek `src/lib/sirMaske.ts`'e TAŞINDI (2026-10-02): burada kapanış olarak durduğu için import edilemiyordu ve HİÇ testi
    // yoktu. Alan-adı deseni, derin maskeleme ve "Admin düz / diğerleri maskeli" kuralı artık orada, testli.
    const redactForRole = rolIcinMaskele;

    // `akisIstegiIsaretle` dbLimiter'dan ÖNCE: sınırlayıcı çerezi / `?token=`'ı yalnız işaretli istekte kimlik sayar (istemciIp.ts).
    app.get('/api/db/stream', akisIstegiIsaretle, dbLimiter, async (req: Request, res: Response) => {
      // Önce httpOnly session cookie (tercih edilen), sonra geriye-uyumluluk
      // için query token. İkincisi rollout sonrası kaldırılabilir.
      // Kendi HMAC oturum token'ımızı LOKAL doğrula (Firebase ağ çağrısı yok).
      // Geriye-uyumluluk: çerez yoksa query idToken (yine lokal verifyIdToken).
      let streamUid = verifySessionTokenUid(parseCookie(req.headers.cookie, SESSION_COOKIE));
      if (!streamUid) {
        try { const d = await getAuth().verifyIdToken(akisSorguBelirteci(req.query)); streamUid = d.uid; } catch { /* düş */ }
      }
      if (!streamUid) { res.status(401).json({ error: 'Invalid or expired session.' }); return; }
      // MFA açıksa stream de doğrulanmış oturum ister.
      if (await userHasMfa(streamUid) && !verifyMfaToken(parseCookie(req.headers.cookie, MFA_COOKIE), streamUid)) {
        res.status(403).json({ error: 'İki faktörlü doğrulama gerekli.', mfaRequired: true }); return;
      }
      const requestedColls = String(req.query.colls || '').split(',').filter(c => COLL_RE.test(c));
      if (!requestedColls.length) { res.status(400).json({ error: 'colls query param required.' }); return; }
      // Rol-RBAC: stream, REST /api/db/:coll ile aynı okuma yetkisine uymalı.
      // Aksi halde düşük yetkili bir rol, rolü yasaklasa bile kendi firmasının
      // payrolls/bankAccounts gibi hassas koleksiyonlarını canlı dinleyebilirdi.
      const collChecks = await Promise.all(requestedColls.map(c => canAccessCollection(streamUid!, c, 'read')));
      const colls = requestedColls.filter((_, i) => collChecks[i]);
      if (!colls.length) { res.status(403).json({ error: 'Bu koleksiyonlar üzerinde okuma yetkiniz yok.' }); return; }
      const reddedilen = requestedColls.filter((_, i) => !collChecks[i]);
      // Artımlı init: istemci zaten önbelleğinde olan koleksiyonları tekrar
      // istemez. `init` parametresi verilmezse hepsi gönderilir (geriye uyum).
      //
      // Neden gerekli: StreamManager abone kümesi HER değiştiğinde yeniden
      // bağlanıyor. Bir sekmeye geçip tek bir koleksiyon eklemek, o ana kadar
      // yüklenmiş TÜM koleksiyonların baştan indirilmesine yol açıyordu —
      // sekme gezinmesi boyunca aynı veri defalarca akıyordu.
      // DİKKAT: "parametre yok" ile "parametre boş" AYRI. Boş `init=` meşru bir
      // istektir (istemcinin her şeyi önbellekte var, sadece canlı değişiklik
      // dinleyecek) — bunu "hepsini gönder"e çevirmek hatayı geri getirir.
      // '*' = hepsi (istemci ilk bağlantıda bunu gönderir; koleksiyon listesini
      // sorgu dizesinde İKİ KEZ taşımamak için — IIS maxQueryString sınırı).
      const istenenInit = req.query.init === undefined || req.query.init === '*'
        ? colls
        : colls.filter(c => String(req.query.init).split(',').includes(c));
      res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache, no-transform',
        'Connection': 'keep-alive',
        'X-Accel-Buffering': 'no',
      });
      res.write('retry: 3000\n\n');
      // Okuma yetkisi olmayan koleksiyonlar ilk veri olayı almaz; istemci beklemesin diye adları ayrı olayla, sorgulardan önce bildirilir.
      if (reddedilen.length) res.write(`event: yetkisiz\ndata: ${JSON.stringify(reddedilen)}\n\n`);
      // Kiracı/kullanıcı görünürlüğü (lenient — etiketsiz legacy görünür).
      const streamCid = await getUserCompanyId(streamUid);
      // ROL KONTROLU (2026-08-19). Bu akis eskiden YALNIZ companyId/userId
      // filtreliyordu; REST yolu ise ayni veride `denied()` -> isAllowed() ile
      // rol kontrolu yapiyordu. Sonuc: `GET /api/db/payrolls` bir Sales
      // kullanicisina 403 donerken, AYNI kullanici SSE'ye abone olarak butun
      // bordroyu alabiliyordu. Abonelik listesi ISTEMCIDEN geldigi icin bu
      // teorik degil: devtools'tan `?init=payrolls,bankAccounts` demek yetiyordu.
      // Ayni fonksiyon (isAllowed) kullaniliyor ki iki yol asla ayrisamasin.
      const streamRole = await getUserRole(streamUid);
      // Görünürlük kuralı `akisSatiriGorunur` (src/lib/tenantErisim.ts) — GET yoluyla AYNI modül.
      // 4/n incelemesi (2026-09-05): buradaki kopyada `users` dalı yoktu → kiracı A'nın Admin'i
      // `?init=users` ile tüm kiracıların kullanıcı kayıtlarını alıyordu. Kopya kaldırıldı.
      const akisKimlik = { uid: streamUid, cid: streamCid, rol: streamRole };
      // DIŞ ROL SATIR SÜZGECİ (2026-10-02 — collections.DIS_ROL_SATIR_ALANI): dış rol `orders`'ta yalnız kendi satırını alır.
      // Bu koleksiyonların init'i istemci önbelleğinde olsa da HER bağlantıda yeniden gönderilir: (1) önbellekte süzgeç
      // öncesinden kalan yabancı satır temizlensin, (2) aşağıdaki `gonderilenSatirlar` kümesi eksiksiz kurulsun.
      const satirliColls = colls.filter(c => satirAlani(c, streamRole) !== null);
      const initColls = [...new Set([...istenenInit, ...satirliColls])];
      /** Bu akışa GÖNDERİLMİŞ satır süzgeçli doküman anahtarları (`coll/id`). Satır sahibi değişip görünmez olunca (personel
       *  siparişi başkasına atadı) istemci önbelleğinden düşsün diye yapay `delete` gönderilir — yalnız daha önce gönderilmişse:
       *  görmediği kaydın kimliği dış role sızmaz. */
      const gonderilenSatirlar = new Set<string>();
      const rowVisible = (coll: string, id: string | undefined, data: Record<string, unknown> | undefined): boolean => {
        if (SERVER_ONLY_COLLECTIONS.has(coll)) return false; // sunucuya özel — stream'e asla çıkmaz
        if (!isAllowed(streamRole, coll, 'read')) return false; // rol yetmiyorsa hiç gösterme
        return akisSatiriGorunur(coll, id, data, akisKimlik);
      };
      try {
        // Kiracı filtresini SQL'e it. Eskiden bu sorgu koleksiyonların TÜM
        // satırlarını (her kiracınınkini) çekip JS'te eliyordu — her istemci
        // bağlantısında tüm veritabanı belleğe okunuyordu. Filtre artık
        // WHERE'de ve idx_docs_coll_company/untagged/user indekslerini kullanır.
        // rowVisible ikinci kapı olarak KALIR (derinlemesine savunma + settings
        // gibi SQL'e taşınmayan özel kurallar orada).
        // Yalnız istemcinin önbelleğinde OLMAYAN koleksiyonlar sorgulanır.
        // Rolün okuyamadığı koleksiyonlar diske hiç gitmez; rowVisible ikinci kapı olarak kalır (derinlemesine savunma). Onlar
        // `initColls`ta da yoktur: boş ilk veri olayı gönderilmez («reddedildi» ile «boş» ayrı kalır), yukarıdaki `yetkisiz` bildirir.
        const izinliColls = initColls.filter(c => isAllowed(streamRole, c, 'read'));
        // Kovalar `akisKovalari` (tenantErisim.ts): SERVER_ONLY hiç sorgulanmaz (initColls'ta
        // KALIR ki istemci boş init eventi alıp beklemede kalmasın); `users` KENDİ kovasında —
        // eskiden filtresiz `otherColls`a düşüyordu (4/n incelemesi, kiracılar-arası PII).
        const kova = akisKovalari(izinliColls, streamRole);
        const { rows } = izinliColls.length
          ? await docsDb.query(
              `SELECT coll, id, data FROM docs WHERE
                 (coll = ANY($1) AND (data->>'companyId' = $4 OR NOT (data ? 'companyId')))
              OR (coll = ANY($2) AND (data->>'userId'    = $5 OR NOT (data ? 'userId')))
              OR (coll = ANY($6) AND (data->>'companyId' = $4 OR id = $5))
              OR (coll = ANY($7) AND (position('__' in id) = 0 OR left(id, length($8)) = $8))
              OR (coll = ANY($3))${
                // Dış rol satır kovası: KATI — kendi kiracısı VE sahiplik alanı = uid (etiketsiz satır gelmez). Koleksiyon ve
                // alan adı parametredir ($9+); kova boşsa (iç rol) sorgu birebir eskisi.
                kova.satir.map((_, i) => `\n              OR (coll = $${9 + 2 * i} AND data->>'companyId' = $4 AND data->>$${10 + 2 * i} = $5)`).join('')
              }`,
              [kova.tenant, kova.user, kova.diger, streamCid, streamUid, kova.users, kova.ayar, `${streamCid}${AYAR_AYRACI}`,
                ...kova.satir.flatMap(x => [x.coll, x.alan])],
            )
          : { rows: [] as Array<{ coll: string; id: string; data: unknown }> };
        const byColl: Record<string, Array<{ id: string; data: unknown }>> = {};
        for (const c of initColls) byColl[c] = [];
        // settings: kendi firma-bazlı ayar DÜZ anahtarla gider (istemci `settings/app` dinler; ham `<cid>__app` kimliğiyle
        // gönderilince bulamıyor, sayfa yenilenince bayat global kopyayı gösteriyordu) ve eski global kopyayı gölgeler —
        // REST tek-doküman GET'iyle AYNI öncelik (2026-10-02).
        const gorunur = rows.filter(r => rowVisible(r.coll, String(r.id), r.data as Record<string, unknown>));
        const ayarlar = ayarSatirlari(gorunur.filter(r => r.coll === 'settings').map(r => ({ ...r, id: String(r.id) })), streamCid);
        for (const r of [...gorunur.filter(r => r.coll !== 'settings'), ...ayarlar]) {
          byColl[r.coll].push({ id: r.id, data: redactForRole(streamRole, r.coll, r.data) });
          if (satirAlani(r.coll, streamRole) !== null) gonderilenSatirlar.add(`${r.coll}/${r.id}`);
        }
        for (const c of initColls) {
          const docs = byColl[c];
          // Sessiz kırpma YOK: tavana çarpınca logla ve istemciye bildir.
          const truncated = docs.length > STREAM_INIT_MAX_ROWS;
          if (truncated) {
            console.warn(`[/api/db/stream] ${c}: ${docs.length} satır -> ${STREAM_INIT_MAX_ROWS} ile sınırlandı (uid=${streamUid})`);
          }
          res.write(`event: init\ndata: ${JSON.stringify({
            coll: c,
            docs: truncated ? docs.slice(0, STREAM_INIT_MAX_ROWS) : docs,
            ...(truncated ? { truncated: true, total: docs.length } : {}),
          })}\n\n`);
        }
      } catch (e) {
        res.write(`event: err\ndata: ${JSON.stringify({ error: (e as Error).message })}\n\n`);
      }
      // Akış rolü, kiracıyı ve koleksiyon yetkisini bağlantı AÇILIRKEN bir kez okur. Kullanıcının kendi rolü değişirse (Admin'den
      // düşürüldü, çıkarıldı) ya da başka kiracıya taşınırsa açık akış eski yetkiyle — settings'te DÜZ METİN sırla — yayına devam
      // ediyordu (2026-10-02). Kendi `users` dokümanında rol/kiracı değişince akış kapatılır; istemci yeniden bağlanır.
      let heartbeat: ReturnType<typeof setInterval> | undefined;
      const kapat = () => { if (heartbeat) clearInterval(heartbeat); dbEvents.off('change', onChange); res.end(); };
      const onChange = (ev: { coll: string; id?: string; cid?: string; uid?: string; satirSahibi?: string; type?: string; data?: unknown }) => {
        // Karşılaştırma `getUserRole` / `getUserCompanyId` ile AYNI kuralla (boş → null / uid): ham değer karşılaştırılırsa boş rol
        // alanı her profil güncellemesinde akışı kapatır, istemci sürekli yeniden bağlanırdı. Olay veri taşımıyorsa karar verilmez.
        if (ev.coll === 'users' && ev.id === streamUid && (ev.type === 'delete' || ev.data !== undefined)) {
          const yeni = (ev.type === 'delete' ? {} : ev.data) as { role?: unknown; companyId?: unknown };
          const yeniRol = ev.type === 'delete' ? null : (yeni.role || null);
          const yeniCid = (typeof yeni.companyId === 'string' && yeni.companyId) || streamUid;
          if (yeniRol !== streamRole || (ev.type !== 'delete' && yeniCid !== streamCid)) {
            roleCache.delete(streamUid); companyIdCache.delete(streamUid); kapat(); return;
          }
        }
        if (!colls.includes(ev.coll)) return;
        if (SERVER_ONLY_COLLECTIONS.has(ev.coll)) return; // sunucuya özel — yayınlanmaz
        // Başka kiracının/kullanıcının değişimini bu bağlantıya gönderme.
        if (TENANT_COLLECTIONS.has(ev.coll) && ev.cid && ev.cid !== streamCid) return;
        // Dış rol satır süzgeci: olay etiketi (`satirSahibi`, pgShim.broadcastDocChange) kendi uid'i ve kiracısı değilse gönderilmez
        // — eskiden her sipariş değişikliği dokümanın TAMAMIYLA kiracıdaki dış rollü herkese canlı gidiyordu. Daha önce bu akışa
        // gönderilmiş satır görünmez olduysa (yeniden atama) yalnız kimliğiyle `delete` gider.
        // Karar saf işlevde (lib/tenantErisim.akisOlayKarari — davranışı orada testli); burada yalnız uygulanır.
        const satirKarari = akisOlayKarari(ev, akisKimlik, gonderilenSatirlar);
        if (satirKarari === 'sil' && !res.writableEnded) res.write(`event: change\ndata: ${JSON.stringify({ coll: ev.coll, type: 'delete', id: ev.id })}\n\n`);
        if (satirKarari !== 'gonder') return;
        if (USER_SCOPED_COLLECTIONS.has(ev.coll) && ev.uid && ev.uid !== streamUid) return;
        // settings: kiracı olayın `cid`'inden (REST yazımı açık kapsam verir; sunucu yazımında doküman KİMLİĞİNDEN — pgShim
        // broadcastDocChange); `data.companyId`'den DEĞİL. Sunucunun ham kimlikle (`<cid>__anahtar`) yayınladığı olay da kimlikten
        // süzülür ve istemciye DÜZ anahtarla gider.
        if (ev.coll === 'settings') {
          const sahip = ayarSahibi(ev.id);
          if ((ev.cid && ev.cid !== streamCid) || (sahip !== null && sahip !== streamCid)) return;
          if (sahip !== null && ev.id) ev = { ...ev, id: ayarAnahtari(ev.id) };
          else if (!ev.cid && ev.id && PER_COMPANY_SETTINGS.has(ev.id)) {
            // Eski GLOBAL kopya (`settings/app`) değişti: kiracının KENDİ `<cid>__app` dokümanı varsa o gölgeler (init ve REST
            // GET ile aynı öncelik) — olay gönderilirse istemci önbelleğinde kendi ayarının üstüne eski kopya yazılırdı.
            // Okunamazsa GÖNDERME: bayat ekran, yanlış ayarı gösterip ilk kayıtta onu kalıcılaştırmaktan iyidir.
            const olay = ev;
            void docsDb.query('SELECT 1 FROM docs WHERE coll = $1 AND id = $2', ['settings', `${streamCid}${AYAR_AYRACI}${ev.id}`])
              .then(({ rows }) => { if (!rows.length) yayinla(olay); })
              .catch(() => { /* yukarıdaki not: gönderme */ });
            return;
          }
        }
        // users: kendi kaydı ya da kendi kiracısı — etiketsiz users değişimi de yayınlanmaz
        // (init tarafı `akisSatiriGorunur` ile aynı kural; 4/n incelemesi).
        if (ev.coll === 'users' && !(ev.id === streamUid || (ev.cid && ev.cid === streamCid))) return;
        yayinla(ev);
      };
      const yayinla = (ev: { coll: string; data?: unknown }) => {
        if (res.writableEnded) return;   // gölge denetimi eşzamansız — o arada akış kapanmış olabilir
        // `broadcastDocChange` olaya dokümanın TAMAMINI iliştirir (pgShim.ts:97),
        // yani maskelenmezse sır buradan da akar.
        const gonder = 'data' in ev ? { ...ev, data: redactForRole(streamRole, ev.coll, ev.data) } : ev;
        res.write(`event: change\ndata: ${JSON.stringify(gonder)}\n\n`);
      };
      dbEvents.on('change', onChange);
      heartbeat = setInterval(() => res.write(': hb\n\n'), 25000);
      req.on('close', () => { if (heartbeat) clearInterval(heartbeat); dbEvents.off('change', onChange); });
      // INIT PENCERESİ: rol ve kiracı init sorgusundan ÖNCE okundu, dinleyici SONRA bağlandı — arada gelen rol değişikliğini bu
      // akış görmedi. Dinleyici bağlandıktan sonra yeniden okunur (yukarıdaki süreç dinleyicisi önbelleği düşürdüğü için taze);
      // uyuşmuyorsa akış kapatılır, istemci yeni rolle bağlanır.
      const [guncelRol, guncelCid] = await Promise.all([getUserRole(streamUid), getUserCompanyId(streamUid)]);
      if (guncelRol !== streamRole || guncelCid !== streamCid) kapat();
    });

    // Ham hata mesajlarını sunucu loglarında tut, istemciye generic döndür.
    // Request id ile logla (P16) + istemciye de ver ki destek talebinde eşlensin.
    const dbErr = (e: unknown, res: Response, op: string, coll: string, req?: Request) => {
      const rid = req ? (req as Request & { rid?: string }).rid : undefined;
      console.error('[/api/db %s %s]%s', op, coll, rid ? ' rid=' + rid : '', (e as Error).message);
      res.status(500).json({ error: 'Veritabanı işlemi başarısız.', ...(rid ? { requestId: rid } : {}) });
    };
    // Yetki kapısı — yetkisizse 403 döner ve true verir (çağıran return etmeli).
    // docId verilirse 'kendi kaydı' istisnası uygulanır (users/{uid}).
    const denied = async (
      req: Request, res: Response, coll: string, op: 'read' | 'write' | 'delete', docId?: string,
    ): Promise<boolean> => {
      // Sunucuya özel koleksiyonlar hiçbir /api/db operasyonuna açık değil —
      // rbac'ın "tanımsız koleksiyonu staff okur / kiracı Admin'i yazar"
      // fallback'i bunlara uygulanmamalı (kiracılar-arası sızıntı olur).
      if (SERVER_ONLY_COLLECTIONS.has(coll)) {
        res.status(403).json({ error: 'Bu koleksiyon sunucuya özeldir.' });
        return true;
      }
      const uid = (req as Request & { uid?: string }).uid || '';
      // Kendi kullanıcı dokümanı istisnası (login profil senkronu) — 'role'
      // alanı guardRoleEscalation ile ayrıca korunur.
      if (isSelfDocAccess(coll, docId, uid, op)) return false;
      if (await canAccessCollection(uid, coll, op)) return false;
      res.status(403).json({ error: `Bu koleksiyon üzerinde '${op}' yetkiniz yok.` });
      return true;
    };
    // Yetki yükseltme engeli: kendi users dokümanına 'role' yazılmasını,
    // yazan kişi Admin değilse reddet.
    // SÜPER YÖNETİCİNİN KENDİ BELGESİ MUAF (2026-10-17, şartname «kayıt kapanışı ve kuruş» R5 / R5′): sahibin ilk kurulumu
    // (istemcinin sahip dalı, `setDoc(users/<uid>, { role: 'Admin' })`) bu kapıya takılıyordu — belgesi yok → rolü `null` → 403;
    // istemci rolü hiç atamıyor, arayüz Satış varsayılanında kalıyordu. Koşul HARFİYEN `coll === 'users' && docId === uid &&
    // isSuperAdmin(req)`: `isSuperAdmin` kayıt kapısının (`kendiKaydiniAcmaEngeli`) AYNI işlevidir — e-posta DOĞRULANMIŞ olmalı
    // (ön kayıtla ele geçirilen adres muaf DEĞİL); başkasının belgesine rol yazımı muaf DEĞİL. Sunucu süper yöneticiyi zaten rolüne
    // bakmadan geçirir (tek boğaz; `src/lib/mikroUcKapilari.ts` SINIR notu) — muafiyet bunu kurtarma yoluna da taşır. Başka hiçbir
    // hesap için davranış değişmez. Dört çağıran (PUT, PATCH, `/increment`, `/cas`) aynı işlevi kullanır.
    // DIŞ ROL YALNIZ HESAP AÇILIRKEN (2026-10-21, şartname «müşteri siparişlerim» H8): `users` belgesine dış rol (B2B / Bayi)
    // yazmak `/api/db` yolundan HERKESE (Yönetici ve süper yönetici DÂHİL) kapalı — müşteri rolü yalnız `POST /api/admin/users`
    // ile, cari bağıyla birlikte verilir; var olan personel hesabı bu dilimde müşteri hesabına çevrilmez. Süper yönetici
    // muafiyetinden ÖNCE; dört yazma yolu (PUT, PATCH, `/cas`, `/increment`) bu işlevden geçer.
    const guardRoleEscalation = async (req: Request, res: Response, coll: string, docId: string, body: Record<string, unknown>): Promise<boolean> => {
      const uid = (req as Request & { uid?: string }).uid || '';
      if (coll === 'users' && typeof body.role === 'string' && (EXTERNAL_ROLES as readonly string[]).includes(body.role)) {
        res.status(403).json({ error: 'Müşteri rolü yalnız «Kullanıcı Ekle» ekranından, cariyle birlikte verilir.', code: 'DIS_ROL_UCLA' });
        return true;
      }
      if (coll === 'users' && docId === uid && isSuperAdmin(req)) return false;
      const role = await getUserRole(uid);
      if (!blocksRoleEscalation(coll, role, body)) return false;
      res.status(403).json({ error: 'Rol değişikliği için yönetici yetkisi gerekir.' });
      return true;
    };

    // ── settings gizli alan maskeleme (P4-2) ────────────────────────────────
    // settings/{mikro,luca,iyzico,email,trendyol...} entegrasyon parolalarını/
    // apiKey'lerini DÜZ METİN tutuyor. RBAC settings okumasını Admin+Manager'a
    // açtığından, Manager canlı ERP kimlik bilgilerini okuyabiliyordu.
    // Admin gerçek değeri görür (config ekranları çalışmaya devam eder);
    // Admin olmayan maskeli görür. Yazarken maske ASLA geri yazılmaz — aksi
    // halde maskeli formu kaydeden biri gerçek secret'i '***' ile ezerdi.
    // REST yolu: rolü isteğe göre okur, maskeleme çekirdeği yukarıdaki
    // `redactForRole` ile ORTAK — iki ayrı kopya kaçınılmaz olarak sapardı.
    const redactSettings = async (req: Request, coll: string, data: Record<string, unknown> | undefined) => {
      if (coll !== 'settings' || !data) return data;
      const uid = (req as Request & { uid?: string }).uid || '';
      return redactForRole(await getUserRole(uid), coll, data) as Record<string, unknown>;
    };
    // Maskeli (***REDACTED***) gelen alan: `maskeyiGeriYukle` (lib/sirMaske) önceki değeri geri koyar — DERİN. Eski `stripRedacted`
    // yalnız üst düzeye bakıyordu: iç içe nesnedeki maske gerçek sırrın ÜZERİNE yazılıyordu (2026-10-02).

    // Kiracı/kullanıcı kapsam kuralları `src/lib/tenantErisim.ts`'e TAŞINDI (Faz 1 4/n,
    // 2026-09-05) — saf ve testli (tenantErisim.test.ts); gerekçe yorumları da oraya gitti
    // (users PII sızıntısı, koşulsuz userId damgası, sahiplikDenetimli'nin neden tek yerde
    // olduğu, etiketsiz users dokümanı kuralı). Buradakiler yalnız isteğin kimliğini çözen
    // ince sarmalayıcılar; `cid` TEMBEL getter: USER_SCOPED/sınıfsız koleksiyonlarda
    // getUserCompanyId hiç çağrılmaz (eski davranış korunur).
    /** Sahiplik / kapsam alanları — atomik artırma bunlara dokunamaz. */
    // + DIS_ROL_YAZAMAZ alanları (2026-10-09): pazar yeri eşleştirme kimlikleri sayıya çevrilemez — dış rol `/increment` ile
    //   damgadan geçmeden bu alanlara sayı yazabiliyordu (eşleşmeyi geçemezdi: pgShim `===`, metin ≠ sayı; yine de kapalı).
    // + SAHIP_SATIR_ALANI alanları (K10, 2026-10-11): kuyruk işinin sahibi (`syncJobs.sahipUid`) sayıya çevrilirse iş «damgasız
    //   eski iş» sınıfına düşer ve Yönetici oturumuna çalıştırılır. Sahip süzgecinin KENDİSİ buraya bağlı değil: liste, tek okuma,
    //   altı yazma yolu ve akış aşağıdaki sarmalayıcılardan (tenantErisim.satirAlani / kiraciDamgala / dokumanSahibiMi) okur.
    // + SUNUCU_TURETILEN_ALANLAR (2026-10-17, şartname «e-Fatura çift kesim» D3): e-Fatura gönderim işareti yalnız sunucunundur —
    //   sayıya çevrilirse «işaret yok» sayılıp ikinci resmî belgenin yolu açılırdı (kural tek yerde: lib/tenantErisim).
    const SAHIPLIK_ALANLARI = new Set<string>(['companyId', 'userId', ...DIS_ROL_SATIR_ALANI.values(), ...SAHIP_SATIR_ALANI.values(), ...[...DIS_ROL_YAZAMAZ.values()].flat(), ...[...SUNUCU_TURETILEN_ALANLAR.keys()].flatMap(c => sunucuTuretilenAlanlar(c))]);
    const reqKimlik = (req: Request): KiraciKimligi => {
      const uid = (req as Request & { uid?: string }).uid || '';
      // `rol` TEMBEL: yalnız satır süzgeçli koleksiyonda (orders — collections.DIS_ROL_SATIR_ALANI; syncJobs — SAHIP_SATIR_ALANI)
      // sorulur; `denied()` rolü zaten okuduğu için önbellek sıcaktır.
      return { uid, cid: () => getUserCompanyId(uid), superAdmin: isSuperAdmin(req), rol: () => getUserRole(uid) };
    };
    // AYRILMIŞ KİMLİK (2026-10-02): `__` içeren kimlikleri sunucu üretir (`mikrofat__<cid>__<seri>-<sıra>`, `shopify__<özet>`) ve
    // tahmin edilebilir olanları vardır. Satır süzgeçli koleksiyonda DIŞ ROL henüz var olmayan böyle bir kimliği önceden açarsa
    // (kimlik kapma), sunucunun sonradan AYNI kimliğe yazdığı sipariş — damgalanan `assignedTo` yüzünden — ona görünür olurdu.
    // MF öneki (`mikrofat__`, lib/mfKaynagi — 2026-10-19, şartname «sipariş kaynak kapısı» K2) İÇ ROLE DE kapalıdır: önceden açılan
    // kayıt gece türetmesinde «zaten var» sayılıp MF siparişini hiç doğurmazdı. Var olan (görünen) kayda yazım değişmez.
    // Karar VE ön eleme saf işlevde (lib/tenantErisim.ayrilmisKimlikMi / ayrilmisKimlikAdayi — testli). `gorunur` = kayıt var VE bu
    // kullanıcıya görünür: "yok" ile "var ama görünmez" AYNI yanıtı alır (ileti farkı tahmin edilebilir kimliklerin varlığını sızdırırdı).
    const ayrilmisKimlikEngeli = async (req: Request, res: Response, coll: string, id: string, gorunur: boolean): Promise<boolean> => {
      if (!ayrilmisKimlikAdayi(coll, id, gorunur)) return false;   // ucuz ön eleme: rol yalnız aday ise sorulur
      const uid = (req as Request & { uid?: string }).uid || '';
      if (!ayrilmisKimlikMi(coll, id, await getUserRole(uid), gorunur)) return false;
      res.status(403).json({ error: 'Bu kimlikle kayıt açılamaz.' });
      return true;
    };
    /** Sahiplik denetimi başarısız: satır süzgeçli koleksiyonda dış role "yok" ile AYNI yanıt (404 — varlık sızmaz; tek GET
     *  ve Luca ucu da öyle), diğer durumlarda bugünkü 403. Hangisi: lib/tenantErisim.sahipsizDurumKodu (saf, testli). */
    const sahipsizYanit = async (req: Request, res: Response, coll: string): Promise<void> => {
      const uid = (req as Request & { uid?: string }).uid || '';
      if (sahipsizDurumKodu(coll, await getUserRole(uid)) === 404) { res.status(404).json({ error: 'Not found.' }); return; }
      res.status(403).json({ error: 'Bu kayıt başka bir firmaya ait.' });
    };
    const tenantWhere = (req: Request, coll: string) => kiraciWhere(coll, reqKimlik(req));
    const injectTenant = (req: Request, coll: string, data: Record<string, unknown>, onceki?: Record<string, unknown>) => kiraciDamgala(coll, data, reqKimlik(req), onceki);
    const ownsDoc = (req: Request, coll: string, docData: Record<string, unknown> | undefined, docId?: string) =>
      dokumanSahibiMi(coll, docData, reqKimlik(req), docId);
    // settings/{key} → firma-bazlı gerçek id. perCompany ise GET'te legacy global'e fallback edilir.
    const settingsRealId = async (req: Request, coll: string, id: string): Promise<{ realId: string; perCompany: boolean; cid: string }> => {
      if (coll === 'settings' && PER_COMPANY_SETTINGS.has(id)) {
        const uid = (req as Request & { uid?: string }).uid || '';
        const cid = await getUserCompanyId(uid);
        return { realId: `${cid}__${id}`, perCompany: true, cid };
      }
      return { realId: id, perCompany: false, cid: '' };
    };
    // Doğrudan namespaced ayar erişimini engelle (client yalnız 'app','mikro' gibi düz anahtar ister).
    const rejectNamespacedSettings = (coll: string, id: string, res: Response): boolean => {
      if (coll === 'settings' && id.includes('__')) { res.status(400).json({ error: 'Geçersiz ayar anahtarı.' }); return true; }
      return false;
    };
    // YALNIZ SUNUCUNUN YAZDIĞI AYAR (şartname «e-belge gece» EG4 / EK3, 08.12.2026): `settings/gib` durum bloklarını gece çekimi ve
    // GİB taraması yazar (`C.getAdminDb()` üzerinden; `/api/db`'den geçmez). İstemci yazabilseydi Yönetici / Müdür elle hazırlanmış
    // istekle `durumSorgu: { basarili: true }` yazıp Pano kartına ve Merkez rozetine «GİB bağlı» dedirtirdi; silme de kapalı (belge
    // silinince «son çekim başarısız» satırı da kaybolur). Okuma değişmez. `/increment` ve `/cas` ayarlarda zaten kapalı; POST
    // rastgele kimlik üretir (`gib` olamaz).
    const sunucuAyariYazimEngeli = (coll: string, id: string, res: Response): boolean => {
      if (coll !== 'settings' || id !== 'gib') return false;
      res.status(403).json({ error: 'Bu ayar yalnız sunucu tarafından yazılır.' });
      return true;
    };
    // settings değişiklik olayının KİRACI KAPSAMI açıkça verilir (`data.companyId`'den türetilmez — Luca firma kimliği de o adı
    // taşıyor; pgShim.broadcastDocChange): firma-bazlı ayar → çağıranın kiracısı; global ayar → kapsamsız (`null`).
    const ayarKapsami = (coll: string, perCompany: boolean, cid: string): { cid: string | null } | undefined =>
      coll === 'settings' ? { cid: perCompany ? cid : null } : undefined;
    // Atomik artırma / koşullu yazma `settings` için KAPALI (2026-10-02): bu iki uç `rejectNamespacedSettings` / `settingsRealId` /
    // sahiplik / maske kapılarının HİÇBİRİNDEN geçmiyor ve dokümanın tamamını döndürüyordu — başka kiracının `<cid>__app` ayarı
    // okunup yazılabiliyor, Manager maskeyi aşabiliyordu. settings'te sayaç ya da "claim" kullanan kod yok (ölçüldü).
    const ayarAtomikYasak = (coll: string, res: Response): boolean => {
      if (coll !== 'settings') return false;
      res.status(400).json({ error: 'Bu işlem ayarlar üzerinde desteklenmez.' });
      return true;
    };
    // BAĞLANTI ADRESİ yalnız Yönetici'nin (2026-10-02): Manager sırrı maskeli görür ama ayarı YAZABİLİR — entegrasyonun taban
    // adresini kendi sunucusuna çevirince sunucu saklı kimlik bilgisini oraya KENDİSİ gönderiyordu (Luca, SAP, iyzico). Adres /
    // sunucu / uç alanı (`ayarAdresAlaniDegisti`, lib/sirMaske) değişiyorsa Admin (ya da süper-admin) gerekir.
    const ayarYazimiEngeli = async (req: Request, res: Response, coll: string, gelen: Record<string, unknown>, onceki: Record<string, unknown>): Promise<boolean> => {
      if (coll !== 'settings' || isSuperAdmin(req)) return false;
      const uid = (req as Request & { uid?: string }).uid || '';
      if (await getUserRole(uid) === 'Admin') return false;
      const alan = ayarAdresAlaniDegisti(gelen, onceki);
      if (!alan) return false;
      res.status(403).json({ error: `Bağlantı adresi (${alan}) yalnız Yönetici tarafından değiştirilebilir.` });
      return true;
    };
    // ONAY LİMİTİ YALNIZ YÖNETİCİ'NİN (13.12.2026): `settings` yazma hakkı Yönetici + Müdür'dedir; ama `muhasebeEsikleri` belgesinde
    // `onayLimiti` DEĞERİNİ değiştiren yazma (PUT / PATCH: SONUÇ belgedeki değer öncekinden farklı; alanın düşmesi dâhil) ve belgeyi
    // SİLME (limit varsayılana döner) Yönetici ya da süper yönetici ister. `hatirlatmaGunleri` ve limitin aynı kaldığı yazma Müdür'e
    // açık kalır. Belge GERÇEK (çözülmüş) kimlikle tanınır: kiracıya özel `<kiracı>__muhasebeEsikleri`. Çağrı yeri: kiracı / maske /
    // adres kapılarından SONRA, yazma ya da silmeden ÖNCE. Karşılaştırmanın tabanı belgenin KENDİSİDİR (okuma ucunun baktığı belge);
    // belge henüz yoksa taban boştur: birleştirme tabanı olarak okunan eski ortak belgedeki limit «değişmedi» sayılmaz.
    const onayLimitiEngeli = async (req: Request, res: Response, coll: string, realId: string, degisiyor: boolean): Promise<boolean> => {
      if (coll !== 'settings' || !esikBelgesiMi(realId) || !degisiyor) return false;
      if (yalnizYoneticiMi(await getUserRole((req as Request & { uid?: string }).uid || ''), isSuperAdmin(req))) return false;
      res.status(403).json({ error: 'Onay limiti yalnız Yönetici tarafından değiştirilebilir.' });
      return true;
    };
    // YÖNETİCİ KAYDI (şartname «dış rol kapanışı» D11 — «Yönetici rolüne yalnız Yönetici dokunur»): hedef `users` belgesinin ÖNCEKİ
    // rolü `Admin` ise yazma ve silme yalnız Yönetici'ye ya da süper yöneticiye açık; aksi hâlde `YONETICI_GEREKLI_YANITI` (403 —
    // `/api/admin/users` ve davet uçlarıyla AYNI gövde). `users` yazabilen tek Yönetici-dışı iç rol Müdür'dür (`ADMIN_ONLY_COLLECTIONS`):
    // rol / durum / kiracı alanları zaten sabitleniyordu (`pinProtectedUserFields`), ama PUT belgeyi baştan yazdığı için ad, e-posta
    // ve diğer alanlar silinebiliyor, PATCH / koşullu yazma / artırma değiştirebiliyordu (2026-10-17 ölçümü; silme aynı gün kapandı).
    // Kendi belgesi istisnası `isSelfDocAccess` ile AYNI kuraldır (oturum açılışı senkronu; silme istisnaya girmez).
    // ÇAĞRI YERİ: dört yazma yolunda (PUT, PATCH, `/cas`, `/increment`) ve silmede SAHİPLİK denetiminden SONRA — başka kiracıdaki
    // belgenin varlığı / rolü bu yanıttan sızmasın. `X-Cetpa-Method` tüneli yöntemi yönlendirmeden önce yazar: aynı rotalar.
    const yoneticiKaydiYazimEngeli = async (
      req: Request, res: Response, coll: string, realId: string, before: Record<string, unknown> | undefined, op: 'write' | 'delete',
    ): Promise<boolean> => {
      if (coll !== 'users') return false;
      const uid = (req as Request & { uid?: string }).uid || '';
      if (isSelfDocAccess(coll, realId, uid, op)) return false;
      // Çağıranın rolü BİR kez okunur; iki kural sırayla: Yönetici kaydı (D11) → dış rol kaydı (2026-10-21, H6 — Müdür bayi /
      // müşteri belgesini yazamaz / silemez; `lib/rbac.disRolHesabinaDokunabilir`).
      const cagiranRol = await getUserRole(uid);
      const superAdmin = isSuperAdmin(req);
      if (!yoneticiRoluneDokunabilir(cagiranRol, superAdmin, before?.role)) { res.status(403).json(YONETICI_GEREKLI_YANITI); return true; }
      if (!disRolHesabinaDokunabilir(cagiranRol, superAdmin, before?.role)) { res.status(403).json(DIS_ROL_YONETICI_GEREKLI_YANITI); return true; }
      return false;
    };
    // KENDİ KAYDINI AÇMA (2026-10-17, şartname «kayıt kapanışı» A4 — derinlemesine savunma): `users/<kendi uid'i>` belgesi YOKSA PUT
    // ve PATCH onu OLUŞTURURDU (ikisi de upsert). Herkese açık kayıt kapandı (A1 / A2): hesabı yönetici açar ve belgeyi SUNUCU yazar
    // (`/api/admin/users`; davet kabulü `/api/invites/redeem`) — ikisi de bu yoldan geçmez, etkilenmez. Belgesi olmayan hesabın rolü
    // de yoktur (rol bu belgeden okunur): tek boğazın izin listesiyle buraya gelen ROLSÜZ hesaptır, ilk yazımı reddedilir. İstisna
    // yalnız süper yönetici (doğrulanmış `SUPER_ADMIN_EMAILS` e-postası = kurulum sahibi; istemcinin sahip kurulum dalı bu yazımı
    // yapar). Var olan belgeye yazım (oturum açılışının `lastLogin` / cihaz güncellemesi) DEĞİŞMEZ; başkasının belgesini açmak
    // (Yönetici) bu kapının konusu değil — o yol rol kapısından geçer. Oluşturma / güncelleme ayrımı işleyicinin KENDİ okuduğu önceki
    // satırdandır (`kayitVar`: yazımın dayandığı okumayla aynı). `/cas` ve `/increment` belge yoksa 404 döner (oluşturmaz): kapı
    // gerekmez. `X-Cetpa-Method` tüneli yöntemi yönlendirmeden önce yazar: tünelli PUT / PATCH aynı işleyiciye, aynı kapıya gelir.
    const kendiKaydiniAcmaEngeli = (req: Request, res: Response, coll: string, realId: string, kayitVar: boolean): boolean => {
      if (coll !== 'users' || kayitVar) return false;
      const uid = (req as Request & { uid?: string }).uid || '';
      if (!uid || realId !== uid) return false;
      if (isSuperAdmin(req)) return false;
      res.status(403).json(KAYIT_YOK_YANITI);
      return true;
    };

    app.get('/api/db/:coll', dbLimiter, requireAuth, requireMfaVerified, async (req: Request, res: Response) => {
      const coll = String(req.params.coll);
      if (!validColl(coll, res)) return;
      if (await denied(req, res, coll, 'read')) return;
      try {
        const t = await tenantWhere(req, coll);
        const { rows } = await docsDb.query(`SELECT id, data FROM docs WHERE coll = $1${t.sql}`, [coll, ...t.params]);
        // settings: SQL süzgeci (kiraciWhere) yabancı kiracının firma-bazlı ayarını zaten getirmez; `ayarSatirlari` kendi firma-bazlı
        // ayarı DÜZ anahtara çevirir ve eski global kopyayı gölgeler (akışla AYNI görünüm). P4-2: Admin olmayana maskeli.
        if (coll === 'settings') {
          const kendi = ayarSatirlari(rows as Array<{ id: string; data: unknown }>, await reqKimlik(req).cid());
          for (const r of kendi) r.data = await redactSettings(req, coll, r.data as Record<string, unknown>);
          res.json({ docs: kendi });
          return;
        }
        res.json({ docs: rows });
      } catch (e) { dbErr(e, res, 'GET', coll); }
    });

    app.get('/api/db/:coll/:id', dbLimiter, requireAuth, requireMfaVerified, async (req: Request, res: Response) => {
      const coll = String(req.params.coll), id = String(req.params.id);
      if (!validColl(coll, res)) return;
      if (rejectNamespacedSettings(coll, id, res)) return;
      if (await denied(req, res, coll, 'read', id)) return;
      try {
        const { realId, perCompany } = await settingsRealId(req, coll, id);
        let { rows } = await docsDb.query('SELECT data FROM docs WHERE coll = $1 AND id = $2', [coll, realId]);
        // Firma-bazlı ayar henüz oluşmamışsa legacy global ayara düş (mevcut firma kaybetmesin).
        if (!rows.length && perCompany) {
          ({ rows } = await docsDb.query('SELECT data FROM docs WHERE coll = $1 AND id = $2', [coll, id]));
        }
        if (!rows.length || !(await ownsDoc(req, coll, rows[0].data as Record<string, unknown>, id))) { res.status(404).json({ error: 'Not found.' }); return; }
        res.json({ data: await redactSettings(req, coll, rows[0].data as Record<string, unknown>) }); // P4-2
      } catch (e) { dbErr(e, res, 'GET', coll); }
    });

    // ── Data Integrity (Zod Schemas for DB Writes) ──────────────────────────────
    const dbSchemas: Record<string, z.ZodSchema> = {
      users: z.object({
        name: z.string().max(100).optional(),
        email: z.string().email().optional(),
        role: z.enum(['Admin', 'Manager', 'Sales', 'Logistics', 'Accounting', 'HR', 'Purchasing', 'B2B', 'Dealer', 'Legal', 'Corporate', 'Quality']).optional(),
        suspended: z.boolean().optional(),
      }).passthrough(),
      projects: z.object({
        name: z.string().max(200).optional(),
        client: z.string().max(100).optional(),
        manager: z.string().max(100).optional(),
        status: z.enum(['Active', 'Completed', 'On-Hold', 'Planning']).optional(),
        priority: z.enum(['High', 'Medium', 'Low']).optional(),
      }).passthrough(),
      tasks: z.object({
        projectId: z.string().optional(),
        title: z.string().max(200).optional(),
        assignee: z.string().max(100).optional(),
        status: z.enum(['Todo', 'In-Progress', 'Review', 'Done']).optional(),
        priority: z.enum(['High', 'Medium', 'Low']).optional(),
      }).passthrough(),
    };

    function validateCollectionWrite(coll: string, data: unknown, res: Response): boolean {
      if (coll in dbSchemas) {
        const result = dbSchemas[coll].safeParse(data);
        if (!result.success) {
          res.status(400).json({ error: `Geçersiz veri: ${coll}`, details: result.error.flatten() });
          return false;
        }
      }
      return true;
    }

    // SESLİ RET (şartname «Onay Yönetimi C2» SD3; küme ve yüklem: lib/collections + lib/tenantErisim.sesliRetGerekli): yanıt 409 ve
    // hiçbir şey yazılmaz. Rolden bağımsız; yetki (`denied`) ve sahiplik kapılarından SONRA sorulur.
    const sesliRet = (res: Response, coll: string, hamGovde: unknown, satirVar: boolean): boolean => {
      if (!sesliRetGerekli(coll, hamGovde, satirVar)) return false;
      res.status(409).json({ error: 'Bu kayıt bu yoldan yazılamaz. Sayfayı yenileyin.' });
      return true;
    };

    app.post('/api/db/:coll', dbLimiter, conditionalPublicLimiter, requireAuth, requireMfaVerified, dbJson, async (req: Request, res: Response) => {
      const coll = String(req.params.coll);
      if (!validColl(coll, res)) return;
      if (!validateCollectionWrite(coll, req.body, res)) return;
      if (await denied(req, res, coll, 'write')) return;
      if (sesliRet(res, coll, req.body, false)) return;   // POST hep yeni satır açar
      try {
        const id = genDocId();
        let data = await injectTenant(req, coll, resolveSentinels(req.body ?? {}) as Record<string, unknown>);
        if (coll === 'users') data = await pinProtectedUserFields((req as Request & { uid?: string }).uid || '', data, undefined, isSuperAdmin(req)); // companyId/role/status escalation engeli
        if (coll === 'auditLog') {
          // Sahtecilik engeli: actor alanları sunucu-doğrulanmış kimlikle override (client "kim" diye yalan söyleyemez).
          const actor = reqActor(req);
          data = { ...data, userId: actor.uid, userEmail: actor.email, userName: data.userName || actor.email, source: 'client', timestamp: pgServerTimestamp() };
        }
        await docsDb.query(
          'INSERT INTO docs (coll, id, data) VALUES ($1, $2, $3)',
          [coll, id, JSON.stringify(data)],
        );
        broadcastDocChange(coll, 'set', id, data);
        res.json({ id, data: await redactSettings(req, coll, data) });   // yanıt da maskeli (2026-10-02)
      } catch (e) { dbErr(e, res, 'POST', coll); }
    });

    // setDoc — full replace, or deep-ish merge with ?merge=1
    app.put('/api/db/:coll/:id', dbLimiter, requireAuth, requireMfaVerified, dbJson, async (req: Request, res: Response) => {
      const coll = String(req.params.coll), id = String(req.params.id);
      if (!validColl(coll, res)) return;
      if (!validateCollectionWrite(coll, req.body, res)) return;
      // Append-only koleksiyonlarda mevcut kaydın üzerine yazma yok
      if (APPEND_ONLY_COLLECTIONS.has(coll)) { res.status(403).json({ error: 'Bu koleksiyon değiştirilemez (append-only).' }); return; }
      if (rejectNamespacedSettings(coll, id, res)) return;
      if (sunucuAyariYazimEngeli(coll, id, res)) return;
      if (await denied(req, res, coll, 'write', id)) return;
      if (await guardRoleEscalation(req, res, coll, id, (req.body ?? {}) as Record<string, unknown>)) return;
      try {
        const { realId, perCompany, cid } = await settingsRealId(req, coll, id);
        const ham = resolveSentinels(req.body ?? {}) as Record<string, unknown>;
        let incoming = ham;
        let data = incoming;
        let before: Record<string, unknown> = {};
        const audited = AUDITED_COLLECTIONS.has(coll);
        const scoped = sahiplikDenetimli(coll);
        // Sahiplik: kapsamlı/audit/merge için mevcut kaydı çek. settings HER ZAMAN (maskeli alanın geri yüklenmesi öncekine bakar).
        if (req.query.merge === '1' || audited || scoped || coll === 'settings') {
          let { rows } = await docsDb.query('SELECT data FROM docs WHERE coll = $1 AND id = $2', [coll, realId]);
          const kendiBelgesiVar = rows.length > 0;   // onay limiti karşılaştırmasının tabanı (aşağıda): eski ortak belge DEĞİL
          if (!rows.length && perCompany) ({ rows } = await docsDb.query('SELECT data FROM docs WHERE coll = $1 AND id = $2', [coll, id])); // merge tabanı: legacy global
          before = (rows[0]?.data as Record<string, unknown>) ?? {};
          const gorunur = rows.length > 0 && await ownsDoc(req, coll, before, realId);
          if (await ayrilmisKimlikEngeli(req, res, coll, realId, gorunur)) return;   // sahiplik yanıtından ÖNCE (varlık sızmasın)
          if (rows.length && !gorunur) { res.status(403).json({ error: 'Bu kayıt başka bir firmaya ait.' }); return; }
          // Tam değiştirme başkasının SAHİP damgalı kaydına yazamaz — Yönetici dâhil (sahip devredilmez; gövde önceki sahibe düşerdi).
          if (baskasininSahipKaydiMi(coll, before, (req as Request & { uid?: string }).uid || '')) { res.status(403).json({ error: 'Bu kayıt başka bir kullanıcıya ait.' }); return; }
          if (await yoneticiKaydiYazimEngeli(req, res, coll, realId, before, 'write')) return;   // `users` sahiplikDenetimli: bu blok hep koşar
          if (kendiKaydiniAcmaEngeli(req, res, coll, realId, rows.length > 0)) return;          // A4: rolsüz hesap kendi belgesini AÇAMAZ
          if (sesliRet(res, coll, req.body, rows.length > 0)) return;
          // P4-2: maskeli (***REDACTED***) gelen gizli alan gerçek sırrı EZMEZ ve SİLMEZ — önceki değer geri konur (derin).
          incoming = maskeyiGeriYukle(coll, ham, before);
          if (await ayarYazimiEngeli(req, res, coll, incoming, before)) return;
          data = req.query.merge === '1' ? mergeDocData(before, incoming) : incoming;
          if (await onayLimitiEngeli(req, res, coll, realId, onayLimitiDegisti(kendiBelgesiVar ? before : {}, data))) return;
        }
        data = await injectTenant(req, coll, data, before); // companyId/userId enjekte; dış rolün yazamadığı alanlar öncekinden korunur
        if (perCompany) data = { ...data, companyId: cid }; // firma-bazlı ayar damgası (sahiplik KİMLİKTEN okunur — bkz. tenantErisim.ayarSahibi)
        if (coll === 'users') data = await pinProtectedUserFields((req as Request & { uid?: string }).uid || '', data, before, isSuperAdmin(req)); // companyId/role/status escalation engeli
        // SUNUCUNUN TÜRETTİĞİ ALAN (D3, lib/tenantErisim.sunucuAlanKorumaSql): alan `injectTenant`'ta gövdeden düştü; çakışma dalında
        // YAZIM ANINDAKİ satır değeri SQL'de korunur. Yayın ve yanıt yazılan GERÇEK satırdan (RETURNING): JS verisi işareti
        // taşımadığından yayın istemcinin canlı listesinden işareti silerdi. Korumasız koleksiyonda ifade `EXCLUDED.data`.
        // + SUNUCUNUN KORUDUĞU KAYNAK DEĞERİ (2026-10-19, `orders.source` MF / mağaza — collections.SUNUCU_KAYNAK_DEGERLERI): aynı
        //   ifade ve aynı kural; satır korunan değeri taşıyorsa yazımdan sonra da taşır (koşul: tenantErisim.sunucuKorumaVar).
        const putYazim = await docsDb.query(
          `INSERT INTO docs (coll, id, data) VALUES ($1, $2, $3)
           ON CONFLICT (coll, id) DO UPDATE SET data = ${sunucuAlanKorumaSql(coll)}, updated_at = now() RETURNING data`,
          [coll, realId, JSON.stringify(data)],
        );
        if (sunucuKorumaVar(coll) && putYazim.rows[0]?.data) data = putYazim.rows[0].data as Record<string, unknown>;
        if (coll === 'settings' && realId === 'aiConfig') invalidateGeminiKeyCache(); // yeni anahtar anında etkir
        broadcastDocChange(coll, 'set', id, data, ayarKapsami(coll, perCompany, cid)); // orijinal id ile yayınla (client settings/{id} dinler)
        // before yalnızca audited/scoped/merge'de çekildiği için logu bununla sınırla
        // (aksi halde diff tüm alanları "yeni" gösterir = gürültü).
        if (shouldAudit(coll) && (audited || scoped || req.query.merge === '1')) {
          const fd = computeFieldDiff(before, data);
          if (Object.keys(fd).length) void writeAuditLog(reqActor(req), `${coll} kaydedildi`, `${coll}/${id}`, fd);
        }
        // Yanıt da maskeli (2026-10-02): eskiden birleştirilmiş doküman MASKESİZ dönüyordu — Manager maskeyi bu yanıtla aşıyordu.
        res.json({ id, data: await redactSettings(req, coll, data) });
      } catch (e) { dbErr(e, res, 'PUT', coll); }
    });

    // updateDoc — shallow merge with dot-path support (lenient upsert)
    app.patch('/api/db/:coll/:id', dbLimiter, requireAuth, requireMfaVerified, dbJson, async (req: Request, res: Response) => {
      const coll = String(req.params.coll), id = String(req.params.id);
      if (!validColl(coll, res)) return;
      if (!validateCollectionWrite(coll, req.body, res)) return;
      if (APPEND_ONLY_COLLECTIONS.has(coll)) { res.status(403).json({ error: 'Bu koleksiyon değiştirilemez (append-only).' }); return; }
      if (rejectNamespacedSettings(coll, id, res)) return;
      if (sunucuAyariYazimEngeli(coll, id, res)) return;
      if (await denied(req, res, coll, 'write', id)) return;
      if (await guardRoleEscalation(req, res, coll, id, (req.body ?? {}) as Record<string, unknown>)) return;
      try {
        const { realId, perCompany, cid } = await settingsRealId(req, coll, id);
        let { rows } = await docsDb.query('SELECT data FROM docs WHERE coll = $1 AND id = $2', [coll, realId]);
        const kendiBelgesiVar = rows.length > 0;   // onay limiti karşılaştırmasının tabanı (aşağıda): eski ortak belge DEĞİL
        if (!rows.length && perCompany) ({ rows } = await docsDb.query('SELECT data FROM docs WHERE coll = $1 AND id = $2', [coll, id])); // merge tabanı: legacy global
        const before = (rows[0]?.data as Record<string, unknown>) ?? {};
        const gorunur = rows.length > 0 && await ownsDoc(req, coll, before, realId);
        if (await ayrilmisKimlikEngeli(req, res, coll, realId, gorunur)) return;   // sahiplik yanıtından ÖNCE (varlık sızmasın)
        if (rows.length && !gorunur) { res.status(403).json({ error: 'Bu kayıt başka bir firmaya ait.' }); return; }
        if (await yoneticiKaydiYazimEngeli(req, res, coll, realId, before, 'write')) return;
        if (kendiKaydiniAcmaEngeli(req, res, coll, realId, rows.length > 0)) return;   // A4: rolsüz hesap kendi belgesini AÇAMAZ
        if (sesliRet(res, coll, req.body, rows.length > 0)) return;
        // P4-2: maskeli gelen gizli alan gerçek sırrı EZMEZ ve SİLMEZ — önceki değer geri konur (derin; lib/sirMaske).
        const patch = maskeyiGeriYukle(coll, resolveSentinels(req.body ?? {}) as Record<string, unknown>, before);
        if (await ayarYazimiEngeli(req, res, coll, patch, before)) return;
        let data = mergeDocData(before, patch);
        if (await onayLimitiEngeli(req, res, coll, realId, onayLimitiDegisti(kendiBelgesiVar ? before : {}, data))) return;
        data = await injectTenant(req, coll, data, before); // companyId/userId enjekte; dış rolün yazamadığı alanlar öncekinden korunur
        if (perCompany) data = { ...data, companyId: cid }; // firma-bazlı ayar damgası (sahiplik KİMLİKTEN okunur)
        if (coll === 'users') data = await pinProtectedUserFields((req as Request & { uid?: string }).uid || '', data, before, isSuperAdmin(req)); // companyId/role/status escalation engeli
        // SUNUCUNUN TÜRETTİĞİ ALAN (D3): PUT ile AYNI ifade ve AYNI kural (yayın / yanıt yazılan gerçek satırdan).
        const patchYazim = await docsDb.query(
          `INSERT INTO docs (coll, id, data) VALUES ($1, $2, $3)
           ON CONFLICT (coll, id) DO UPDATE SET data = ${sunucuAlanKorumaSql(coll)}, updated_at = now() RETURNING data`,
          [coll, realId, JSON.stringify(data)],
        );
        if (sunucuKorumaVar(coll) && patchYazim.rows[0]?.data) data = patchYazim.rows[0].data as Record<string, unknown>;
        if (coll === 'settings' && realId === 'aiConfig') invalidateGeminiKeyCache(); // yeni anahtar anında etkir
        broadcastDocChange(coll, 'set', id, data, ayarKapsami(coll, perCompany, cid)); // orijinal id ile yayınla
        // 'kim neyi değiştirdi' diff'i kaydet (bloklamadan); before her zaman çekildi.
        if (shouldAudit(coll)) {
          const fd = computeFieldDiff(before, data);
          if (Object.keys(fd).length) void writeAuditLog(reqActor(req), `${coll} güncellendi`, `${coll}/${id}`, fd);
        }
        res.json({ id, data: await redactSettings(req, coll, data) });   // yanıt da maskeli (2026-10-02)
      } catch (e) { dbErr(e, res, 'PATCH', coll); }
    });

    app.delete('/api/db/:coll/:id', dbLimiter, requireAuth, requireMfaVerified, async (req: Request, res: Response) => {
      const coll = String(req.params.coll), id = String(req.params.id);
      if (!validColl(coll, res)) return;
      if (APPEND_ONLY_COLLECTIONS.has(coll)) { res.status(403).json({ error: 'Bu koleksiyon silinemez (append-only).' }); return; }
      if (rejectNamespacedSettings(coll, id, res)) return;
      if (sunucuAyariYazimEngeli(coll, id, res)) return;
      if (await denied(req, res, coll, 'delete')) return;
      try {
        const { realId } = await settingsRealId(req, coll, id);
        // Silinecek kaydın bir kopyasını al (audit ve sahiplik kontrolü için).
        const { rows: existing } = await docsDb.query('SELECT data FROM docs WHERE coll = $1 AND id = $2', [coll, realId]);
        const prevData = (existing[0]?.data as Record<string, unknown>) || {};
        // Sahiplik: başka firmanın kaydı silinemez
        if (sahiplikDenetimli(coll)) {
          if (existing.length && !(await ownsDoc(req, coll, prevData, realId))) { res.status(403).json({ error: 'Bu kayıt başka bir firmaya ait.' }); return; }
        }
        // Yönetici'nin `users` belgesini yalnız Yönetici (ya da süper yönetici) siler — Müdür silemez (şartname «dış rol
        // kapanışı» D11; `DELETE /api/admin/users/:uid` ile AYNI kural ve AYNI gövde; yazma yollarıyla AYNI yardımcı). Sahiplikten
        // SONRA: başka kiracıdaki belgenin rolü bu yanıttan sızmaz. İstemcinin toplu yazımı (`writeBatch`) sunucuda ayrı bir uç
        // değildir — her silme bu rotadan geçer.
        if (await yoneticiKaydiYazimEngeli(req, res, coll, realId, prevData, 'delete')) return;
        if (await onayLimitiEngeli(req, res, coll, realId, true)) return;   // belge silinince limit varsayılana döner
        await docsDb.query('DELETE FROM docs WHERE coll = $1 AND id = $2', [coll, realId]);
        { const a = await settingsRealId(req, coll, id);
          broadcastDocChange(coll, 'delete', id, prevData, ayarKapsami(coll, a.perCompany, a.cid)); }   // kiracı/kullanıcı ETİKETİ için; içerik olaya iliştirilmez
        // Silme işlemini her zaman logla (efemeral koleksiyonlar hariç).
        if (shouldAudit(coll)) {
          const label = (prevData.name || prevData.title || prevData.adi || prevData.musteriAdi || id) as string;
          void writeAuditLog(reqActor(req), `${coll} silindi`, `${coll}/${id} (${label})`);
        }
        res.json({ ok: true });
      } catch (e) { dbErr(e, res, 'DELETE', coll); }
    });

    // Atomik sayısal artırma (stok hareketleri için yarış koşulu yok).
    // Body: { field, delta, min? } → data[field] = max(min ?? -∞, (data[field] ?? 0) + delta)
    // Tek SQL UPDATE; oku-değiştir-yaz yok.
    app.patch('/api/db/:coll/:id/increment', dbLimiter, requireAuth, requireMfaVerified, dbJson, async (req: Request, res: Response) => {
      const coll = String(req.params.coll), id = String(req.params.id);
      if (!validColl(coll, res)) return;
      if (ayarAtomikYasak(coll, res)) return;
      if (APPEND_ONLY_COLLECTIONS.has(coll)) { res.status(403).json({ error: 'Bu koleksiyon değiştirilemez (append-only).' }); return; }
      const { field, delta, min } = (req.body ?? {}) as { field?: string; delta?: number; min?: number };
      if (typeof field !== 'string' || !/^[A-Za-z0-9_]{1,40}$/.test(field) || typeof delta !== 'number' || !Number.isFinite(delta)) {
        return res.status(400).json({ error: 'field (alfasayısal) ve delta (sayı) gerekli.' });
      }
      // `users` BELGESİ (2026-10-11, şartname «dış rol kapanışı» D9): POST / PUT / PATCH / cas yollarındaki rol yükseltme
      // (`guardRoleEscalation`) ve korunan alan (`pinProtectedUserFields`) kapılarının İKİSİ de bu yolda yoktu — rolü olmayan hesap
      // kendi belgesinde `role` alanını sayıya çevirebiliyor (o değer «rolü var» sayılıp kullanıcı kapsamlı koleksiyonları ve
      // kiracı taramasını etkiliyordu), `status` her hesapça sayıya çevrilebiliyordu. Artırmada «önceki değere sabitle» anlamsızdır:
      // korunan alanlar (`PROTECTED_USER_FIELDS`: companyId / role / status) HİÇ KİMSE için artırılamaz — hiçbiri sayaç değil,
      // Yönetici için de meşru kullanımı yok. Aşağıdaki sahiplik denetiminden ÖNCE durur ki üçü de aynı yanıtı (403) alsın.
      if (coll === 'users') {
        if (await guardRoleEscalation(req, res, coll, id, { [field]: delta })) return;
        if ((PROTECTED_USER_FIELDS as readonly string[]).includes(field)) return res.status(403).json({ error: 'Bu alan artırılamaz.' });
      }
      // SAHİPLİK ALANLARI artırılamaz (2026-10-02): `companyId` / `userId` / satır sahibi alanı sayıya çevrilirse doküman
      // sahipsizleşir ya da başka bir kapsamın "etiketsiz" kaydı gibi görünür.
      if (SAHIPLIK_ALANLARI.has(field)) return res.status(400).json({ error: 'Bu alan artırılamaz.' });
      // Koleksiyona özel sunucu alanları yalnız kendi koleksiyonunda artırılamaz (collections.KOLEKSIYON_SUNUCU_ALANLARI).
      if (sunucuTuretilenAlanlar(coll).includes(field)) return res.status(400).json({ error: 'Bu alan artırılamaz.' });
      if (await denied(req, res, coll, 'write', id)) return;
      try {
        // Sahiplik kontrolü
        const { rows } = await docsDb.query('SELECT data FROM docs WHERE coll = $1 AND id = $2', [coll, id]);
        if (!rows.length) return res.status(404).json({ error: 'Not found.' });
        if (sahiplikDenetimli(coll) && !(await ownsDoc(req, coll, rows[0].data as Record<string, unknown>, id))) {
          return sahipsizYanit(req, res, coll);
        }
        if (await yoneticiKaydiYazimEngeli(req, res, coll, id, rows[0].data as Record<string, unknown>, 'write')) return;
        const floor = typeof min === 'number' && Number.isFinite(min) ? min : -1e18;
        const upd = await docsDb.query(
          `UPDATE docs SET data = jsonb_set(data, ARRAY[$3],
             to_jsonb( GREATEST($5::numeric, COALESCE((data->>$3)::numeric, 0) + $4::numeric) )),
             updated_at = now()
           WHERE coll = $1 AND id = $2 RETURNING data`,
          [coll, id, field, delta, floor],
        );
        const data = upd.rows[0]?.data;
        broadcastDocChange(coll, 'set', id, data as Record<string, unknown>);
        res.json({ id, data });
      } catch (e) {
        // Alan sayıya çevrilemiyor (PG `22P02`, ör. `orders.source` metni — korunan kaynak değeri `mikro-fatura` dâhil; şartname
        // «sipariş kaynak kapısı» H6): istemci hatası, 500 DEĞİL. İleti alana özgü değil (alan adı öğretmez); UPDATE tek deyim,
        // satır değişmez. Korunan değer bu yoldan ÜRETİLEMEZ (sonuç hep sayıdır).
        if ((e as { code?: unknown } | null)?.code === '22P02') { res.status(400).json({ error: 'Bu alan artırılamaz.' }); return; }
        dbErr(e, res, 'INCREMENT', coll);
      }
    });

    // Atomik compare-and-set (CAS) — yarış koşulsuz "claim" için.
    // Body: { field, expect, set } → set uygulanır YALNIZCA data[field] === expect ise.
    // claimed=true (güncellendi) / false (koşul tutmadı, başkası aldı). Tek SQL UPDATE.
    app.patch('/api/db/:coll/:id/cas', dbLimiter, requireAuth, requireMfaVerified, dbJson, async (req: Request, res: Response) => {
      const coll = String(req.params.coll), id = String(req.params.id);
      if (!validColl(coll, res)) return;
      if (ayarAtomikYasak(coll, res)) return;
      if (APPEND_ONLY_COLLECTIONS.has(coll)) { res.status(403).json({ error: 'Bu koleksiyon değiştirilemez (append-only).' }); return; }
      const { field, expect, set } = (req.body ?? {}) as { field?: string; expect?: unknown; set?: Record<string, unknown> };
      if (typeof field !== 'string' || !/^[A-Za-z0-9_]{1,40}$/.test(field) || typeof set !== 'object' || set === null) {
        return res.status(400).json({ error: 'field (alfasayısal) ve set (nesne) gerekli.' });
      }
      if (await denied(req, res, coll, 'write', id)) return;
      // CAS `set` gövdesi PUT/PATCH gibi keyfi alan yazar — aynı yetki-yükseltme
      // kapısından geçmeli, yoksa kullanıcı kendi users/{uid} dokümanına
      // set:{role:'Admin'} yazıp Admin'e yükselebilir (self-doc yazma izinli).
      if (await guardRoleEscalation(req, res, coll, id, set as Record<string, unknown>)) return;
      try {
        const { rows } = await docsDb.query('SELECT data FROM docs WHERE coll = $1 AND id = $2', [coll, id]);
        if (!rows.length) return res.status(404).json({ error: 'Not found.' });
        if (sahiplikDenetimli(coll) && !(await ownsDoc(req, coll, rows[0].data as Record<string, unknown>, id))) {
          return sahipsizYanit(req, res, coll);
        }
        if (await yoneticiKaydiYazimEngeli(req, res, coll, id, rows[0].data as Record<string, unknown>, 'write')) return;
        if (sesliRet(res, coll, set, true)) return;
        // KİRACI SINIRI (2026-08-25 denetimi): CAS'in `set` gövdesi POST/PUT/PATCH
        // gibi keyfi alan yazar, ama o üçünün aksine `pinProtectedUserFields`ten
        // GEÇMİYORDU. Üstteki `guardRoleEscalation` yalnız 'role' alanına bakar
        // (rbac.ts:321-325) — 'companyId' ve 'status' süzgeçsiz geçiyordu.
        // Sonuç: self-doc yazma izni olan herhangi bir kullanıcı
        //   PATCH /api/db/users/<kendi-uid>/cas  { field:'x', expect:.., set:{companyId:'<kurban>'} }
        // ile kendini başka kiracıya taşıyabiliyordu (getUserCompanyId bu alanı
        // okur). Diğer üç yazma yolundaki kapının aynısı buraya da kondu.
        // 2026-10-02: `users` dışındaki koleksiyonlarda `set` gövdesi HİÇBİR damgadan geçmiyordu — `orders` yazma yetkisi olan
        // herhangi bir rol `set: { companyId: '<başka kiracı>' }` ile siparişi başka kiracıya taşıyabiliyor, dış rol
        // `assignedTo`'yu değiştirebiliyordu. PUT / PATCH ile AYNI damga (`injectTenant` → tenantErisim.kiraciDamgala).
        const setYazilacak = coll === 'users'
          ? await pinProtectedUserFields(
              (req as Request & { uid?: string }).uid || '',
              set as Record<string, unknown>,
              rows[0].data as Record<string, unknown>,
              isSuperAdmin(req),
            )
          : await injectTenant(req, coll, set as Record<string, unknown>, rows[0].data as Record<string, unknown>);
        // YAZIM ANINDA koruma (2026-10-19, şartname «sipariş kaynak kapısı» H4): PUT / PATCH ile AYNI yardımcı — sunucunun türettiği
        // alan ve koruduğu kaynak değeri (`orders.source` MF / mağaza) satırdaki GÜNCEL değerden korunur; `set` ile SELECT arasına
        // düşen sunucu yazımı ezilmez. Korumasız koleksiyonda ifade `(docs.data || $4::jsonb)` (davranış birebir eski).
        const upd = await docsDb.query(
          `UPDATE docs SET data = ${sunucuAlanKorumaSql(coll, '(docs.data || $4::jsonb)')}, updated_at = now()
           WHERE coll = $1 AND id = $2 AND data->>$3 = $5 RETURNING data`,
          [coll, id, field, JSON.stringify(setYazilacak), String(expect)],
        );
        const claimed = upd.rows.length > 0;
        if (claimed) broadcastDocChange(coll, 'set', id, upd.rows[0].data as Record<string, unknown>);
        res.json({ claimed, data: claimed ? upd.rows[0].data : null });
      } catch (e) { dbErr(e, res, 'CAS', coll); }
    });
  }

  /** Genel /api — kullanıcı başına 600, kimliksizde IP başına 300 istek / 15 dk (iki tavanın gerekçesi: istemciIp.kimligeGoreTavan).
   *  Kendi sınırlayıcısı olan yollar muaf (istemciIp.API_SINIRINDAN_MUAF_YOLLAR). */
  const apiLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: kimligeGoreTavan(sinirBagimliliklari, 300, 600),
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: userOrIpKey,
    skip: apiSinirindanMuaf,
    message: { error: 'Too many requests, please try again later.' },
  });

  /** Auth endpoints — stricter: 20 req / 15 min per IP */
  const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 20,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: yalnizIpAnahtari,
    message: { error: 'Too many authentication attempts, please try again later.' },
  });

  /**
   * Stripe / payment — very strict: 10 req / 10 min per IP.
   * YALNIZ IP (kullanıcıya yükselmez): `/api/stripe/create-checkout` rol kapısı taşımıyor ve hesap açmak serbest — kullanıcı
   * anahtarında her yeni hesap 10 ödeme oturumluk taze kova alırdı (tasarım kapısı 2026-10-08).
   */
  const paymentLimiter = rateLimit({
    windowMs: 10 * 60 * 1000,
    max: 10,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: yalnizIpAnahtari,
    message: { error: 'Too many payment requests, please try again later.' },
  });

  /** Mikro ERP senkron işlemleri — kullanıcı başına 60, kimliksizde IP başına 30 istek / 5 dk (ağır API çağrıları).
   *  İSTEK BAŞINA BİR KEZ sayar: aynı örnek hem aşağıdaki önekle hem mikroRoutes'ta rota zincirinde bağlı; ikisi de aynı kovayı
   *  artırınca tavan sessizce yarıya iniyordu (eskiden iki geçiş farklı anahtar ürettiği için görünmüyordu). */
  const mikroLimiter = istekBasinaBirKez(rateLimit({
    windowMs: 5 * 60 * 1000,
    max: kimligeGoreTavan(sinirBagimliliklari, 30, 60),
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: userOrIpKey,
    message: { error: 'Çok fazla Mikro senkron isteği, lütfen biraz bekleyin.' },
  }));



  /** Kimliksiz sipariş takibi — 40 req / 15 dk per IP. Sipariş id'si zaten
   *  ~119 bitlik rastgele bir sır, yani sayım riski yok; bu limit sızmış bir
   *  id listesinin toplu kazınmasını yavaşlatmak ve ucu ucuz bir DoS yüzeyi
   *  olmaktan çıkarmak için. Genel apiLimiter (300/15dk) bunun için gevşek. */
  const trackLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 40,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: yalnizIpAnahtari,
    message: { success: false, error: 'Çok fazla takip sorgusu, lütfen biraz bekleyin.' },
  });

  /** İmzalı sağlayıcı webhook'ları — IP başına 1200 istek / dk. Genel /api sınırlayıcısından muaftırlar (toplu teslimat tek çıkış
   *  IP'sinden gelir); imzasız sel bu sınırla durur, imza doğrulaması asıl kapıdır. */
  const webhookLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 1200,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: yalnizIpAnahtari,
    message: { error: 'Too many webhook deliveries.' },
  });
  app.use(['/api/shopify/webhook', '/api/stripe/webhook'], webhookLimiter);

  // ── Mağaza (www.cetpa.com.tr) uçları — TEK zincir, kendi köken kapısı / sınırlayıcı / gövde ayrıştırıcı / hata yakalayıcısıyla ──
  // NEDEN BURADA (rota modüllerinin olağan yerinde, dosyanın sonunda DEĞİL): zincir kimliksizdir ve her isteği KENDİSİ sonlandırır.
  //  • Genel sınırlayıcıdan (`app.use('/api', apiLimiter)`) ÖNCE: köken kapısı önce çalışsın (izinsiz köken ve OPTIONS genel ve mağaza
  //    kovalarına sayılmasın (sel koruması zincirden önce koşar ve onları da sayar)); genel sınırlayıcı zincirin İÇİNDE, köken kapısından sonra koşar (mağaza muaf DEĞİL).
  //  • Genel gövde ayrıştırıcıdan (`app.use(express.json(…))`) ÖNCE: zincirin 64 KB sınırı ancak önce çalışırsa uygulanır; sonra
  //    bağlanan ayrıştırıcı sınır koyamaz (ölçüldü). Ayrıştırma hatası da zincirin kendi yakalayıcısına düşer — genel yakalayıcı
  //    hata iletisini (gövdenin ilk karakterleri) günlüğe basar ve 500 döndürürdü.
  // Sınırlayıcılar BURADA kurulur (rota modülünde `rateLimit(` yok — çit: hizSiniri.degismez.test.ts); 429'u `magaza429` yazar
  // (sayaç + sabit gövde). Talep ve durum AYRI kova, yalnız IP. Bu sel korumasıdır; iş sınırı (adet / günlük kota) YOKTUR (kullanıcı kararı).
  const magazaTalepLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 30,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: yalnizIpAnahtari,
    handler: magaza429,
  });
  // Takip sorgusu (dilim 2a, V11): IP başına 20 / 15 dk — dilim 1'in 60'ı BİLEREK daraltıldı (uç artık gerçek yanıt veriyor;
  // bilinen telefon ve gün için tam tarama IP başına 291 günden 875 güne çıkar).
  const magazaDurumLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 20,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: yalnizIpAnahtari,
    handler: magaza429,
  });
  // Site paneli (dilim 2a, § 4): kod → belirteç değişimi 20 / 15 dk; öbür panel uçları 600 / 15 dk (panel 25 sn'de bir sorar:
  // sekme başına 36 istek / 15 dk, aynı dış IP'den 16 sekme; kalem teslim ve etiket de BU kovadadır — «tümünü işaretle» TEK
  // istektir). İkisi de yalnız IP (belirteç `mp1-…` Firebase doğrulayıcısına gitmez); 429'u `magazaPanel429` yazar (panel sayacı).
  const magazaPanelOturumLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 20,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: yalnizIpAnahtari,
    handler: magazaPanel429,
  });
  const magazaPanelLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 600,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: yalnizIpAnahtari,
    handler: magazaPanel429,
  });
  // «ERP ile bağlan» yetki kodu (ERP kökeni, kimlikli): kullanıcı başına 10 / 15 dk. `magazaErpRoutes` bağlamına gider (aşağıda,
  // öbür rota modülleriyle); 429 gövdesi `{ ok: false, kod: 'sinir' }` (onay sayfası `kod`'dan tanır).
  const magazaYetkiKoduLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 10,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: userOrIpKey,
    handler: magazaYetkiKodu429,
  });
  // Mağaza talebi İÇERİK uçları (dilim 2b, ERP kökeni, kimlikli): elle talep + içerik düzenleme + silme / geri alma TEK kovada,
  // kullanıcı başına 60 / 15 dk. Bu üç uç e-posta bildirimi üretebilir (elle talep → ilk bildirim, içerik → revize bildirimi);
  // gevşek `dbLimiter` (2.000 / dk) buna sel koruması olmaz. `magazaErpRoutes` bağlamına gider; 429 gövdesi `{ ok: false, kod: 'sinir' }`.
  const magazaIcerikLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 60,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: userOrIpKey,
    handler: magazaIcerik429,
  });
  // Müşteri / bayi ekranı (2026-10-21, şartname «müşteri siparişlerim» H11) — DÖRT kova, panelinkilerle PAYLAŞILMAZ:
  //  • site kökeni (kimliksiz kod takası + belirteçli uçlar): `oturum` 20 / 15 dk, öbürleri 600 / 15 dk — yalnız IP (belirteç
  //    `mb1-…` Firebase doğrulayıcısına gitmez); 429'u `magazaBayi429` yazar (bayi sayacı);
  //  • ERP kökeni (kimlikli köprü): yetki kodu 10 / 15 dk, firma okuma 60 / 15 dk — kullanıcı anahtarlı; ayrı kovalar (onay
  //    sayfasının açılışı kod kotasını yemez). `magazaYetkiKoduLimiter` paylaşılmaz.
  const magazaBayiOturumLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 20,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: yalnizIpAnahtari,
    handler: magazaBayi429,
  });
  const magazaBayiLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 600,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: yalnizIpAnahtari,
    handler: magazaBayi429,
  });
  const magazaBayiYetkiKoduLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 10,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: userOrIpKey,
    handler: magazaBayiYetkiKodu429,
  });
  const magazaBayiHesapLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 60,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: userOrIpKey,
    handler: magazaBayiHesap429,
  });
  // Panel alt zinciri AYRI modüldedir (`magazaPanelZinciri.ts`); mağaza zinciri onu yalnız `/panel` önekine bağlar — köken
  // kapısından ve genel sınırlayıcıdan ÖNCE (panel kendi köken kapısını ve kovalarını taşır, her isteği kendisi sonlandırır).
  const magazaPanel = magazaPanelZinciri({
    panelOturumSinirlayici: magazaPanelOturumLimiter, panelSinirlayici: magazaPanelLimiter, panelAnahtari: magazaPanelAnahtari,
    panelKullanicisi: magazaPanelKullanici.panelKullanicisi, kodDeposu: magazaPanelKodDeposu, iptal: magazaPanelIptal,
    getPgPool: () => pgPool, serverTenantId, broadcastDocChange, writeAuditLog, bildirimIste: magazaBildirimIste,
    degisiklikDinle: (dinleyici) => { dbEvents.on('change', dinleyici); },
  });
  // Bayi alt zinciri de AYRI modüldedir (`magazaBayiZinciri.ts`); mağaza zinciri onu `/bayi` önekine panelin ALTINDA, köken
  // kapısından ÖNCE bağlar. Kod deposu bayiye özgü; iptal çifti ve kullanıcı okuyucu panelle ORTAK örnek.
  const magazaBayi = magazaBayiZinciri({
    bayiOturumSinirlayici: magazaBayiOturumLimiter, bayiSinirlayici: magazaBayiLimiter,
    bayiAnahtari: magazaBayiAnahtari, bayiKimlikAnahtari: magazaBayiKimlikAnahtari,
    panelKullanicisi: magazaPanelKullanici.panelKullanicisi, musteriHesabi: musteriHesapOkuyucu.musteriHesabi,
    kodDeposu: magazaBayiKodDeposu, iptal: magazaPanelIptal, firebaseYenilemeIptal,
    getPgPool: () => pgPool, serverTenantId, writeAuditLog,
  });
  app.use('/api/magaza', magazaZinciri({
    apiLimiter, talepSinirlayici: magazaTalepLimiter, durumSinirlayici: magazaDurumLimiter, panelZinciri: magazaPanel,
    bayiZinciri: magazaBayi,
    getPgPool: () => pgPool, serverTenantId, broadcastDocChange, bildirimIste: magazaBildirimIste,
  }));

  // ── «Yeni sürüm var, yenile» bildirimi: GET /api/surum (kimliksiz; ayrıntı surumRoutes.ts başlığı) ──────────────────────────
  // Genel sınırlayıcıdan ÖNCE ve KENDİ kovasıyla: açık her sekme 5 dakikada bir (ve yeniden görünür olduğunda, en çok dakikada bir)
  // sorar; bir ofisin bütün sekmeleri aynı dış IP'dendir. Genel kimliksiz kovada (IP başına 300 / 15 dk) sayılsaydı aynı IP'nin
  // kur / takip / form isteklerini 429'a düşürebilirdi. Yalnız IP: uç kimlik taşımaz (istemci çerezsiz sorar). GET; gövde yok.
  // Dosya, statik bölümün verdiği `dist/` ile AYNI dizinden okunur (derleme eklentisi yazar: src/derleme/surumEklentisi.ts).
  const surumLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 120,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: yalnizIpAnahtari,
    message: { error: 'Too many requests, please try again later.' },
  });
  surumRoutes(app, { surumLimiter, surumDosyasi: path.join(process.cwd(), 'dist', SURUM_DOSYASI) });

  // ── Tarayıcı hata bildirimi (YY-1.1; routes/istemciHatasiRoutes.ts başlığı): TEK doğru sıra ───────────────────────────────────────
  // IP sel koruması (yukarıda) → BU `app.use` → rota işleyicisi (`istemciHatasiRoutes`, `trafikRoutes` yanında). Sınırlayıcı kimlik doğrulamasından ve
  // ayrıştırıcıdan ÖNCE: kimliksiz sel belirteç doğrulamasına ve işleyiciye ulaşmaz; hata seli genel `apiLimiter` kovasını TÜKETMEZ (uç muaftır:
  // istemciIp.API_SINIRINDAN_MUAF_YOLLAR, yalnız POST). Anahtar `userOrIpKey`: uç `requireAuth` arkasında, kullanıcı başına sınır savunulabilir.
  // Sınır ve pencere `istemciHatasiAyarlari` nesnesinden HER İSTEKTE okunur (test küçültebilsin). 16 KB ayrıştırıcı genel `express.json`'dan ÖNCE
  // olmak ZORUNDA (sonra olsaydı gövde 100 KB'a kadar okunmuş olurdu) ve kendi hatalarını JSON yanıtlar (genel yakalayıcı 500 verirdi).
  const istemciHataLimiter = rateLimit({
    windowMs: istemciHatasiAyarlari.pencereMs,
    max: () => istemciHatasiAyarlari.kullaniciIstekSayisi,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: userOrIpKey,
    message: { error: 'Çok fazla hata bildirimi, lütfen biraz sonra tekrar deneyin.' },
  });
  app.use(ISTEMCI_HATASI_YOLU, istemciHataLimiter, ...istemciHatasiGovdeAyristiricisi());

  // Apply general limiter to every /api/… route
  app.use('/api', apiLimiter);
  // Mikro yazma/senkron uçlarına ek kullanıcı-bazlı limit (import/kaydet/pull)
  app.use(['/api/mikro/import', '/api/mikro/stok', '/api/mikro/cari', '/api/mikro/fatura',
    '/api/mikro/irsaliye', '/api/mikro/siparis', '/api/mikro/yevmiye', '/api/mikro/tahsilat',
    '/api/mikro/pull', '/api/mikro/cari-hareket', '/api/mikro/evrak'], mikroLimiter);

  // Capture raw body for Shopify webhook HMAC verification (must come before express.json)
  const hamGovdeYakala = (req: Request & { rawBody?: Buffer }, _res: Response, buf: Buffer) => { req.rawBody = buf; };
  // Shopify webhook gövdesi: çok kalemli sipariş varsayılan 100 KB sınırını aşar (413 → Shopify sekiz denemeden sonra webhook'u
  // siler). Bu yol için sınır ayrıca yükseltilir; gövdesi ayrıştırılmış isteği aşağıdaki genel ayrıştırıcı yeniden okumaz.
  // Sınırlayıcı (`webhookLimiter`, yukarıda bağlı) gövde ayrıştırıcıdan ÖNCE: sınırı aşan istek 5 MB'lık gövdeyi hiç okutmasın.
  app.use('/api/shopify/webhook', express.json({ limit: '5mb', verify: hamGovdeYakala }));
  // Stok kodu göçü (şartname «Mikro bağlantı D» D1 / DH16): 2.000 satırlık onay listesi 100 KB genel sınırı aşabilir; bozuk JSON
  // 400 (genel yakalayıcı 500 verirdi). Sınırlayıcı yukarıda bağlı; rotalar aşağıda (stokKodGocuRoutes) ayrıştırıcıdan SONRA.
  app.use(STOK_KOD_GOCU_YOLLARI, ...stokKodGocuGovdeAyristiricisi());
  // Banka ekstresi içe aktarma: 5.000 satırlık gövde 100 KB genel sınırı aşar (yalnız bu yol için 4 MB); bozuk JSON 400.
  app.use(EKSTRE_ICE_AKTAR_YOLU, ...bankaEkstreGovdeAyristiricisi());
  // Makbuz ekleri: kaşe görseli 100 KB genel sınırı aşar (yalnız bu yol için 700 KB); bozuk JSON 400, büyük gövde 413.
  app.use(MAKBUZ_EKLERI_YOLU, ...makbuzEkleriGovdeAyristiricisi());
  app.use(express.json({ verify: hamGovdeYakala }));

  // ... (keep existing routes)
  

  // Get Exchange Rates
  app.get("/api/settings/exchange-rates", async (req: Request, res: Response) => {
    try {
      if (!cachedExchangeRates) {
        return res.status(404).json({ error: "Exchange rates not found" });
      }
      res.json(cachedExchangeRates);
    } catch (error) {
      console.error("Failed to fetch exchange rates:", error);
      res.status(500).json({ error: "Failed to fetch exchange rates" });
    }
  });

  // GIB VKN Sorgulama
  app.get("/api/gib/vkn/:vkt", requireAuth, async (req: Request, res: Response) => {
    const vkt = Array.isArray(req.params.vkt) ? req.params.vkt[0] : req.params.vkt;
    const apiKey = req.headers["x-gib-api-key"] as string;
    const integratorVkn = req.headers["x-gib-integrator-vkn"] as string;

    // If no credentials configured, return a clear error — never fake data
    if (!apiKey || apiKey.trim() === '') {
      return res.status(503).json({
        success: false,
        notConfigured: true,
        error: 'GİB API anahtarı yapılandırılmamış. Lütfen LUCA_API_KEY ortam değişkenini ayarlayın.'
      });
    }

    try {
      console.log(`Querying GİB API for VKN/TCKN: ${vkt}`);

      // GİB e-Beyanname entegratör API endpoint
      const gibUrl = `https://ebeyanapi.gib.gov.tr/mukellef/detay-list?vkt=${encodeURIComponent(vkt)}`;

      const response = await fetch(gibUrl, {
        method: 'GET',
        headers: {
          'x-gib-api-key': apiKey,
          'x-gib-integrator-vkn': integratorVkn || '',
          'Content-Type': 'application/json',
          'Accept': 'application/json'
        }
      });

      const raw = await response.text();
      console.log(`GİB API response status: ${response.status}, body: ${raw.substring(0, 300)}`);

      if (!response.ok) {
        let errorMsg = `GİB API Hatası (${response.status})`;
        try {
          const errObj = JSON.parse(raw);
          errorMsg = errObj.message || errObj.error || errorMsg;
        } catch {}
        return res.status(response.status).json({ success: false, error: errorMsg });
      }

      let data: Record<string, unknown>;
      try {
        data = JSON.parse(raw);
      } catch {
        return res.status(502).json({ success: false, error: "GİB'den geçersiz yanıt alındı." });
      }

      // GİB API sometimes wraps in { data: [...] } or returns array directly
      const dataField = data.data || data;
      const mukellef = Array.isArray(dataField) ? dataField[0] : (typeof dataField === 'object' && dataField !== null ? dataField : null);

      if (!mukellef) {
        return res.status(404).json({ success: false, error: "Mükellef kaydı bulunamadı." });
      }

      res.json({
        success: true,
        data: {
          vknTckn: (mukellef as Record<string, unknown>).vkn || (mukellef as Record<string, unknown>).tckn || vkt,
          unvan: (mukellef as Record<string, unknown>).unvan || (mukellef as Record<string, unknown>).adSoyad || "Bilinmiyor",
          vergiDairesi: (mukellef as Record<string, unknown>).vergiDairesiAdi || "Bilinmiyor",
          il: (mukellef as Record<string, unknown>).ilAdi || "",
          durum: (mukellef as Record<string, unknown>).durum || "Aktif"
        }
      });
    } catch (error) {
      console.error("GIB VKN lookup error:", error);
      res.status(500).json({ success: false, error: "Sorgulama sırasında sunucu hatası oluştu." });
    }
  });

  // ── Luca Kontör Bakiyesi ─────────────────────────────────────────────────
  // Rol kapısı (2026-10-17, iç rol daraltma L1): e-belge gönderim kredisi — e-Belge Merkezi'nin okuma kümesi (`eBelgeler` okuma).
  // Kapı ortak tablodan sorulur (src/lib/entegrasyonUcKapilari.ts); MFA'sız (GET kalıbı).
  app.get("/api/luca/kontor", requireAuth, requireCollectionAccess('eBelgeler', 'read'), async (_req: Request, res: Response) => {
    if (!LUCA_API_KEY) {
      return res.status(503).json({
        success: false,
        notConfigured: true,
        error: 'LUCA_API_KEY ortam değişkeni ayarlanmamış. e-Fatura entegrasyonu devre dışı.'
      });
    }
    try {
      const r = await fetch(`${LUCA_API_URL}/einvoice/kontor`, {
        headers: { 'Authorization': `Bearer ${LUCA_API_KEY}`, 'Content-Type': 'application/json' }
      });
      const data = await r.json();
      if (!r.ok) return res.status(r.status).json({ success: false, error: data.message || 'Luca API hatası' });
      res.json({ success: true, data });
    } catch (err) {
      console.error('Luca kontor error:', err);
      res.status(500).json({ success: false, error: 'Luca API bağlantı hatası' });
    }
  });

  // ── Luca e-Fatura Gönderimi — KAPALI (2026-10-19, LA: `LUCA_YAZIMI_KAPALI.fatura`) ─────────────────────────────────────────
  // Rol kapısı (2026-10-17, iç rol daraltma L2): resmî belge muhasebenindir (İ5) — `invoices` yazma. Kapı ve 503 önde kalır
  // (entegrasyonUcKapilari.zincir matrisi); ardından her istek 400. Gövde OKUNMAZ, LUCA'ya istek GİTMEZ.
  app.post("/api/luca/fatura-gonder", requireAuth, requireMfaVerified, requireCollectionAccess('invoices', 'write'), async (_req: Request, res: Response) => {
    if (!LUCA_API_KEY) {
      return res.status(503).json({
        success: false,
        notConfigured: true,
        error: 'LUCA_API_KEY ortam değişkeni ayarlanmamış. Fatura gönderilemedi.'
      });
    }
    lucaYazimiKapali(res, 'fatura');
  });

  // POST /api/inventory/auto-reorder — scan inventory, create draft POs for low-stock items
  /** GET /api/exchange-rates/at?date=YYYY-MM-DD — o tarihin TCMB kuru.
   *  Doğrudan TCMB tarihsel arşivinden çeker (kendi arşivimizi tutmayız). Hafta
   *  sonu/tatilde en yakın önceki iş gününe kayar. Bugün/gelecek tarih istenirse
   *  bellekteki güncel kuru döner (TCMB o günü henüz yayınlamamış olabilir). */
  app.get('/api/exchange-rates/at', requireAuth, async (req: Request, res: Response) => {
    const date = String(req.query.date || '').slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return res.status(400).json({ success: false, error: 'date=YYYY-MM-DD gerekli.' });
    const today = new Date().toISOString().slice(0, 10);
    if (date >= today && cachedExchangeRates) {
      return res.json({ success: true, date: today, rates: cachedExchangeRates.rates, source: 'current' });
    }
    try {
      const r = await fetchTCMBRateForDate(date);
      if (r) return res.json({ success: true, date: r.date, rates: { USD: r.USD, EUR: r.EUR }, source: 'tcmb-historical' });
    } catch { /* aşağıdaki fallback'e düş */ }
    res.json({ success: true, date, rates: cachedExchangeRates?.rates || {}, source: 'fallback' });
  });


  /** POST /api/logistics/transfer — konum-bazlı stok transferi (atomik).
   *  Body: { productId, sku?, productName?, quantity, from?, to?, note? }
   *    from/to: { type:'warehouse'|'vehicle', id, name? } | null
   *    - from+to dolu  → gerçek transfer (depo↔depo, araç↔depo, depo↔araç)
   *    - from null     → lokasyona giriş (başlangıç stok atama / mal kabul)
   *    - to null       → lokasyondan çıkış (sevkiyat/fire)
   *  locationStocks doc id biçimi: `<type>__<locationId>__<productId>`.
   *  Global inventory.stockLevel'a DOKUNMAZ — transfer toplam stoğu değiştirmez,
   *  yalnız lokasyon dağılımını günceller (bkz. Faz 2 kararı). Tek PG
   *  transaction'da: kaynak azalt (yetersizse rollback) + hedef artır/oluştur +
   *  inventoryMovements kaydı. */
  // ── Tahsilat makbuz fotoğrafı — SUNUCU DİSKİ upload (kullanıcı tercihi) ──────
  // Dosyalar C:\cetpa\uploads\tahsilat\<companyId>\ altına yazılır. Erişim
  // requireAuth + companyId sahiplik kontrolü ile korunur (public static DEĞİL).
  // NOT: bu klasör off-server yedeklemeye (pg_dump → Firebase Storage) DAHİL
  // DEĞİL; sunucu diski ODEA'da askıya alınırsa erişilemez (kullanıcıya bildirildi).
  const UPLOAD_ROOT = process.env.UPLOAD_DIR || path.join(process.cwd(), 'uploads');
  const TAHSILAT_UPLOAD_DIR = path.join(UPLOAD_ROOT, 'tahsilat');
  try { fs.mkdirSync(TAHSILAT_UPLOAD_DIR, { recursive: true }); } catch { /* zaten var */ }

  const makbuzUpload = multer({
    storage: multer.diskStorage({
      destination: (req, _file, cb) => {
        const uid = (req as Request & { uid?: string }).uid || 'unknown';
        const dir = path.join(TAHSILAT_UPLOAD_DIR, uid.replace(/[^A-Za-z0-9_-]/g, ''));
        fs.mkdir(dir, { recursive: true }, (err) => cb(err, dir));
      },
      filename: (_req, file, cb) => {
        const ext = (path.extname(file.originalname || '').toLowerCase().match(/^\.(jpe?g|png|webp|heic|pdf)$/) || ['.jpg'])[0];
        cb(null, `${randomUUID()}${ext}`);
      },
    }),
    limits: { fileSize: 10 * 1024 * 1024 }, // 10 MB
    fileFilter: (_req, file, cb) => {
      const ok = /^(image\/(jpe?g|png|webp|heic)|application\/pdf)$/.test(file.mimetype);
      if (ok) cb(null, true);
      else cb(new Error('Yalnız görsel (jpg/png/webp/heic) veya PDF yüklenebilir.'));
    },
  });

  // requireStaff (2026-10-11, şartname «dış rol kapanışı» D13 — tek boğaz `requireAuth`'ta; bu, boğaz sökülse de kapalı kalsın
  // diye ucun KENDİ kapısı): yalnız `requireAuth`'tu — hesap açan herkes 10 MB'lık dosyaları sunucu diskine yazabiliyordu (kota /
  // temizlik yok; dolu disk PostgreSQL + uygulama + Mikro'yu birlikte durdurur). Kapı `multer`'dan ÖNCE koşar: reddedilen istek
  // diske dokunmaz. İç roller arasında daraltma YOK.
  app.post('/api/upload/tahsilat', requireAuth, requireStaff, requireMfaVerified, (req: Request, res: Response) => {
    makbuzUpload.single('file')(req, res, (err) => {
      if (err) return res.status(400).json({ success: false, error: err instanceof Error ? err.message : String(err) });
      const f = (req as Request & { file?: { filename: string } }).file;
      if (!f) return res.status(400).json({ success: false, error: 'Dosya bulunamadı.' });
      const uid = (req as Request & { uid: string }).uid;
      const safeUid = uid.replace(/[^A-Za-z0-9_-]/g, '');
      // Dönen URL korumalı serve endpoint'ine işaret eder (public path değil).
      res.json({ success: true, url: `/api/uploads/tahsilat/${safeUid}/${f.filename}`, filename: f.filename });
    });
  });

  // Korumalı makbuz servis — sadece kendi firmasının dosyalarına erişim.
  app.get('/api/uploads/tahsilat/:uid/:file', requireAuth, async (req: Request, res: Response) => {
    const reqUid = (req as Request & { uid: string }).uid.replace(/[^A-Za-z0-9_-]/g, '');
    const uid = String(req.params.uid).replace(/[^A-Za-z0-9_-]/g, '');
    const file = String(req.params.file).replace(/[^A-Za-z0-9_.-]/g, '');
    // SAHİPLİK FİRMA BAZINDA (2026-08-22 denetim bulgusu C24). Eskiden
    // `uid !== reqUid → 403` idi: makbuzu yükleyen kişi dışında aynı firmadaki
    // muhasebeci bile açamıyordu — oysa yukarıdaki yorum "kendi firmasının
    // dosyaları" diyordu. Klasör uid'ye göre (yükleyen), yetki ise yükleyenin
    // firması == isteyenin firması.
    if (uid !== reqUid) {
      const [sahipCid, isteyenCid] = await Promise.all([getUserCompanyId(uid), getUserCompanyId(reqUid)]);
      if (!sahipCid || sahipCid !== isteyenCid) return res.status(403).json({ error: 'Bu dosyaya erişim yetkiniz yok.' });
    }
    const filePath = path.join(TAHSILAT_UPLOAD_DIR, uid, file);
    // Path traversal koruması: çözülen yol klasörün içinde mi?
    if (!filePath.startsWith(path.join(TAHSILAT_UPLOAD_DIR, uid) + path.sep)) return res.status(400).json({ error: 'Geçersiz yol.' });
    if (!fs.existsSync(filePath)) return res.status(404).json({ error: 'Dosya bulunamadı.' });
    res.sendFile(filePath);
  });

  app.post('/api/logistics/transfer', requireAuth, requireMfaVerified, async (req: Request, res: Response) => {
    if (!pgPool) return res.status(503).json({ success: false, error: 'Veritabanı yok.' });
    const uid = (req as Request & { uid: string }).uid;
    // P3-6: rol kontrolü — bu rota requireAuth+MFA dışında RBAC uygulamıyordu,
    // yani B2B/Dealer dahil HERHANGİ bir oturum stok hareketi yazabiliyordu.
    if (!(await canAccessCollection(uid, 'inventory', 'write'))) {
      return res.status(403).json({ success: false, error: 'Stok hareketi için yetkiniz yok.' });
    }
    const companyId = await getUserCompanyId(uid);
    const b = (req.body ?? {}) as {
      productId?: string; sku?: string; productName?: string; quantity?: number; note?: string;
      transferId?: string;
      from?: { type: 'warehouse' | 'vehicle'; id: string; name?: string } | null;
      to?:   { type: 'warehouse' | 'vehicle'; id: string; name?: string } | null;
    };
    const qty = Number(b.quantity);
    if (!b.productId || !Number.isFinite(qty) || qty <= 0) {
      return res.status(400).json({ success: false, error: 'productId ve pozitif quantity gerekli.' });
    }
    if (!b.from && !b.to) {
      return res.status(400).json({ success: false, error: 'En az bir taraf (from veya to) gerekli.' });
    }
    const locId = (loc: { type: string; id: string }) => `${loc.type}__${loc.id}__${b.productId}`;
    // P12: istemci transferId gönderirse aynı transfer iki kez uygulanmaz (retry/çift-tık/replay).
    const idemKey = (typeof b.transferId === 'string' && b.transferId) ? `${companyId}:${b.transferId}`.slice(0, 200) : null;
    // P13: SSE yayınları COMMIT başarılı olmadan ateşlenmez — yoksa ROLLBACK'te
    // istemciler geri alınan stok değişimini görür.
    const pending: Array<() => void> = [];

    // Bakım kilidi (Y29 son inceleme bulgu 4, 06.11.2026): stok kodu göçü (`stokKodGocuUygula`, DH8) kilit altındaki kuru koşunun
    // görüntüsündeki `locationStocks` belgelerini taşır. Göç sürerken bu uç eski kart kimliğiyle konum belgesi açarsa belge
    // görüntüde olmadığı için taşınmaz, silinen karta bağlı kalırdı. Kilit varken yazım YOK; istemci `error`'u gösterir.
    // Uç YAZICI olarak kaydolur (Y29b delta): göçün `yazicilariBekle` beklemesi süren transferi görür; kayıt yanıt bitince silinir.
    // Ad istek başına benzersiz (aynı milisaniyedeki iki istekte biri ötekinin kaydını silmesin). Metin öteki kilitli uçlarla aynı.
    {
      const kilit = await yaziciyiIstegeBagla(pgPool, `logistics-transfer:${randomUUID()}`, res);
      if (kilit) return res.status(423).json({ success: false, error: bakimKilidiMesaji(kilit) });
    }

    const client = await pgPool.connect();
    try {
      await client.query('BEGIN');

      // P12: aynı anahtarlı eşzamanlı istekleri serialize et + zaten uygulanmışsa dön.
      if (idemKey) {
        await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [idemKey]);
        const dup = await client.query(
          "SELECT id FROM docs WHERE coll = 'inventoryMovements' AND data->>'idempotencyKey' = $1 LIMIT 1",
          [idemKey],
        );
        if (dup.rows.length) {
          await client.query('COMMIT'); // yalnız advisory lock'u bırak; veri değişmedi
          return res.json({ success: true, movementId: dup.rows[0].id, idempotent: true });
        }
      }

      // Kaynak: yeterli stok kontrolü + azalt (locationStock yoksa 0 kabul → hata)
      if (b.from) {
        const fromDocId = locId(b.from);
        const r = await client.query('SELECT data FROM docs WHERE coll = $1 AND id = $2 FOR UPDATE', ['locationStocks', fromDocId]);
        const cur = r.rows.length ? Number((r.rows[0].data as Record<string, unknown>).quantity) || 0 : 0;
        if (cur < qty) {
          await client.query('ROLLBACK');
          return res.status(409).json({ success: false, error: `Kaynak lokasyonda yeterli stok yok (mevcut: ${cur}, istenen: ${qty}).`, available: cur });
        }
        const fromData = {
          id: fromDocId, locationType: b.from.type, locationId: b.from.id, locationName: b.from.name ?? '',
          productId: b.productId, sku: b.sku ?? '', productName: b.productName ?? '',
          quantity: cur - qty, companyId, updatedAt: new Date().toISOString(),
        };
        await client.query(
          `INSERT INTO docs (coll, id, data) VALUES ($1, $2, $3)
           ON CONFLICT (coll, id) DO UPDATE SET data = EXCLUDED.data, updated_at = now()`,
          ['locationStocks', fromDocId, JSON.stringify(fromData)],
        );
        pending.push(() => broadcastDocChange('locationStocks', 'set', fromDocId, fromData));
      }

      // Hedef: artır (yoksa oluştur)
      if (b.to) {
        const toDocId = locId(b.to);
        const r = await client.query('SELECT data FROM docs WHERE coll = $1 AND id = $2 FOR UPDATE', ['locationStocks', toDocId]);
        const cur = r.rows.length ? Number((r.rows[0].data as Record<string, unknown>).quantity) || 0 : 0;
        const toData = {
          id: toDocId, locationType: b.to.type, locationId: b.to.id, locationName: b.to.name ?? '',
          productId: b.productId, sku: b.sku ?? '', productName: b.productName ?? '',
          quantity: cur + qty, companyId, updatedAt: new Date().toISOString(),
        };
        await client.query(
          `INSERT INTO docs (coll, id, data) VALUES ($1, $2, $3)
           ON CONFLICT (coll, id) DO UPDATE SET data = EXCLUDED.data, updated_at = now()`,
          ['locationStocks', toDocId, JSON.stringify(toData)],
        );
        pending.push(() => broadcastDocChange('locationStocks', 'set', toDocId, toData));
      }

      // Hareket kaydı (kategori: her iki taraf da lokasyonsa transfer; biri araçsa arac_transfer)
      const involvesVehicle = b.from?.type === 'vehicle' || b.to?.type === 'vehicle';
      const category = !b.from ? 'lokasyon_atama' : involvesVehicle ? 'arac_transfer' : 'depo_transfer';
      const fromLabel = b.from ? (b.from.name || b.from.id) : 'Dış';
      const toLabel = b.to ? (b.to.name || b.to.id) : 'Dış';
      const movId = randomUUID();
      const movData = {
        id: movId, type: b.to ? 'in' : 'out', productId: b.productId, sku: b.sku ?? '',
        productName: b.productName ?? '', quantity: qty, category,
        reason: `Transfer: ${fromLabel} → ${toLabel}`, note: b.note ?? '',
        fromLocation: b.from ?? null, toLocation: b.to ?? null,
        companyId, timestamp: new Date().toISOString(),
        ...(idemKey ? { idempotencyKey: idemKey } : {}),
      };
      await client.query('INSERT INTO docs (coll, id, data) VALUES ($1, $2, $3)', ['inventoryMovements', movId, JSON.stringify(movData)]);
      pending.push(() => broadcastDocChange('inventoryMovements', 'set', movId, movData));

      await client.query('COMMIT');
      pending.forEach(fn => fn()); // P13: yalnız COMMIT başarıldıysa yayınla
      res.json({ success: true, movementId: movId, category });
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      console.error('[logistics/transfer]', err);
      res.status(500).json({ success: false, error: err instanceof Error ? err.message : String(err) });
    } finally {
      client.release();
    }
  });

  /** SKU → son ALIŞ (giriş) hareketinin carisi (2026-08-31 kullanıcı isteği:
   *  "tedarikçiyi elle girmeyelim, datadan çekelim"). Kaynak: mikro_stok_hareketleri
   *  aynası; sth_tip=0 GİRİŞ konvansiyonu ÖLÇÜLMÜŞ (mikroRoutes depo-import
   *  sorguları aynı ayrımı kullanır), iptaller dışarıda. sth_tarih ISO metin —
   *  string DESC sıralaması doğru. PG yoksa (lokal dev) boş harita döner. */
  const sonAlisTedarikcileri = async (skular: string[]): Promise<Map<string, { kod: string; unvan: string; tarih: string }>> => {
    const harita = new Map<string, { kod: string; unvan: string; tarih: string }>();
    if (!pgPool || skular.length === 0) return harita;
    const r = await pgPool.query(
      `SELECT DISTINCT ON (h.sth_stok_kod)
              h.sth_stok_kod AS sku, h.sth_cari_kodu AS kod,
              COALESCE(h.sth_tarih, '') AS tarih, COALESCE(c.cari_unvan1, '') AS unvan
         FROM mikro_stok_hareketleri h
         LEFT JOIN mikro_cari_hesaplar c ON c.cari_kod = h.sth_cari_kodu
        WHERE COALESCE((h.veri->>'sth_tip')::int, -1) = 0
          AND COALESCE((h.veri->>'sth_iptal')::int, 0) = 0
          AND COALESCE(h.sth_cari_kodu, '') <> ''
          AND h.sth_stok_kod = ANY($1)
        ORDER BY h.sth_stok_kod, h.sth_tarih DESC`,
      [skular],
    );
    for (const row of r.rows) harita.set(String(row.sku), { kod: String(row.kod), unvan: String(row.unvan), tarih: String(row.tarih).slice(0, 10) });
    return harita;
  };

  /** Ürün kartındaki "Tedarikçi: Belirtilmemiş" boşluğunu veriden doldurur. */
  // requireStaff (2026-10-11, D13): yalnız `requireAuth`'tu — kaynak Mikro aynasıdır ve kiracı kolonu yoktur; hesap açan herkes
  // stok koduyla o malın son alındığı tedarikçinin cari kodunu, unvanını ve alış tarihini okuyabiliyordu.
  app.get('/api/inventory/son-alis-tedarikci', requireAuth, requireStaff, async (req: Request, res: Response) => {
    const stokKod = String(req.query.stokKod ?? '').trim();
    if (!stokKod) return res.status(400).json({ success: false, error: 'stokKod gerekli' });
    try {
      const harita = await sonAlisTedarikcileri([stokKod]);
      res.json({ success: true, tedarikci: harita.get(stokKod) ?? null, pg: !!pgPool });
    } catch (e) {
      res.status(500).json({ success: false, error: e instanceof Error ? e.message : String(e) });
    }
  });

  // requireStaff (2026-10-11, D13): yalnız `requireAuth`'tu — dış rol (B2B / Bayi) /api/db'de hiç yetkisi olmayan `purchaseOrders`'a
  // bu uçtan toplu taslak SAS yazabiliyor, yanıtta kritik ürün adlarını alıyordu.
  // Rol kapısı (2026-10-17, iç rol daraltma A1): `requireStaff`'ın yerine `purchaseOrders` yazma (İ1 — uç taslak SAS yazar).
  // Kilitlenen: Lojistik (Stok sekmesi tam yetkili), Muhasebe ve Satış (salt okunur) — düğme bu rollerde çizilmez.
  app.post('/api/inventory/auto-reorder', requireAuth, requireCollectionAccess('purchaseOrders', 'write'), requireMfaVerified, async (req: Request, res: Response) => {
    if (!adminDb) return res.status(503).json({ success: false, error: 'Firebase Admin unavailable.' });
    try {
      // Kiracı izolasyonu: yalnız çağıranın firmasının (veya etiketsiz legacy)
      // envanterini tara ve SAS'ları o firmaya etiketle — aksi halde tüm
      // kiracıların stoğu okunur ve başka firmaya taslak sipariş yazılırdı.
      const cid = await getUserCompanyId((req as Request & { uid?: string }).uid || '');
      const lowStock: { id: string; name: string; sku: string; stockLevel: number; lowStockThreshold: number; supplier?: string }[] = [];
      for (const item of await loadCompanyDocs('inventory', cid)) { // P8/P9: filtre PG'de
        const stock = Number(item.stockLevel ?? item.quantity ?? 0);
        const threshold = Number(item.lowStockThreshold ?? item.minStock ?? 5);
        if (stock < threshold) {
          lowStock.push({
            id: String(item.id),
            name: String(item.name ?? ''),
            sku:  String(item.sku ?? ''),
            stockLevel: stock,
            lowStockThreshold: threshold,
            supplier: item.supplier as string | undefined,
          });
        }
      }

      if (lowStock.length === 0) {
        return res.json({ success: true, created: 0, message: 'Tüm ürünler stok limitinin üzerinde.' });
      }

      // TEKRARLAMA KORUMASI (2026-08-31 canlı bulgu): ilk çalıştırma 2218 kritik
      // ürün için 2218 taslak yazdı; dedup olmadığından ikinci tıklama bunu
      // İKİYE katlardı. Aynı ürün için AÇIK (Taslak) bir otomatik SAS varken
      // yenisi üretilmez. Ayrıca her taslağa artık bir sipariş numarası verilir —
      // numarasız kayıtlar listede '#' + '??' olarak görünüyordu.
      const mevcutPOlar = await loadCompanyDocs('purchaseOrders', cid);
      const acikOtoUrunler = new Set(
        mevcutPOlar
          .filter(p => p.source === 'auto-reorder' && p.status === 'Taslak')
          .map(p => String(p.inventoryId ?? '')),
      );
      const yeniler = lowStock.filter(i => !acikOtoUrunler.has(i.id));
      if (yeniler.length === 0) {
        return res.json({
          success: true, created: 0, lowStockCount: lowStock.length,
          message: `${lowStock.length} kritik ürünün tamamı için zaten açık taslak SAS var — yeni taslak üretilmedi.`,
        });
      }

      const gunDamgasi = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Istanbul' })
        .format(new Date()).replace(/-/g, '');
      // Tedarikçi VERİDEN: envanter kartında elle girilmemişse son alış (giriş)
      // hareketinin carisi kullanılır (2026-08-31 kullanıcı isteği).
      const alisTedarikci = await sonAlisTedarikcileri(yeniler.map(i => i.sku).filter(Boolean));
      const batch = adminDb.batch();
      const poRef = adminDb.collection('purchaseOrders');
      const created: string[] = [];

      for (const [sira, item] of yeniler.entries()) {
        const reorderQty = Math.max(item.lowStockThreshold * 3, 10);
        const newRef = poRef.doc();
        batch.set(newRef, {
          status:      'Taslak',
          source:      'auto-reorder',
          orderNumber: `SAS-${gunDamgasi}-${String(sira + 1).padStart(4, '0')}`,
          companyId:   cid, // sunucu-tarafı yazım /api/db injectTenant'ı atlar; elle etiketle
          inventoryId: item.id,
          productName: item.name,
          sku:         item.sku,
          supplier:    item.supplier || alisTedarikci.get(item.sku)?.unvan || '',
          quantity:    reorderQty,
          currentStock: item.stockLevel,
          threshold:   item.lowStockThreshold,
          createdAt:   pgServerTimestamp(),
        });
        created.push(newRef.id);
      }
      await batch.commit();

      await writeAuditLog(reqActor(req), 'Otomatik Sipariş', `${created.length} taslak SAS oluşturuldu (${lowStock.length} kritik stok)`);
      res.json({ success: true, created: created.length, lowStockCount: lowStock.length, items: lowStock.map(i => i.name) });
    } catch (e) {
      res.status(500).json({ success: false, error: e instanceof Error ? e.message : String(e) });
    }
  });


  // Mikro rota grubu (36 uc) src/server/routes/mikroRoutes.ts'te.
  //
  // KONUM KRITIK: bu cagri, Mikro ara katmanlarindan SONRA olmali.
  // Ilk denemede mikroLimiter TANIMININ hemen ardina konmustu (degisken
  // hazir olsun diye) - ama `app.use(['/api/mikro/...'], mikroLimiter)` ve
  // `app.use(express.json(...))` DAHA SONRA kayitli. Express'te app.use
  // yalniz KENDINDEN SONRA kaydedilen rotalara uygulanir; yani 36 rotanin
  // hicbirinde hiz sinirlamasi VE GOVDE AYRISTIRMA calismiyordu (req.body
  // undefined). Testlerde 401 gorunuyordu cunku requireAuth govdeye
  // bakmadan reddediyor - hata gizleniyordu.
  //
  // Bagimliliklar ACIK baglam nesnesiyle geciyor - `import` edilseydi
  // server.ts <-> mikroRoutes DONGUSU olusurdu (bkz. modulun basligi).
  mikroRoutes(app, {
    reqActor, writeSyncLog, reqCompanyId, writeAuditLog, tenantSnap,
    mikroIdCozucu, loadCompanyDocs, mikroLimiter, requireCollectionAccess,
    requireAuth, requireMfaVerified, requireStaff,
    // Sonradan atanan baglantilar GETTER ile (bkz. diger modullerdeki gerekce).
    getAdminDb: adminDbZorunlu, getPgPool: () => pgPool,
    getUserCompanyId, mikroIdCozucuIds, validate, getBoss: () => boss, getUserRole,
    broadcastDocChange,
  });



  /** GET /api/integrations/health — tüm entegrasyonların anahtar/yapılandırma durumu.
   *  Yalnızca boolean durum döner, anahtar değerleri asla dönmez.
   */
  app.get('/api/integrations/health', requireAuth, async (req: Request, res: Response) => {
    const has = (...keys: string[]) => keys.every(k => !!process.env[k]);
    // Mağaza sipariş bildirimi ortam değişkeniyle değil, çağıranın KİRACI bağlantısıyla kurulur (Ayarlar → Entegrasyonlar).
    const magazaBagli = await (async () => {
      try {
        if (!adminDb) return false;
        const snap = await adminDb.collection(BAGLANTI_KOLEKSIYONU).doc(await reqCompanyId(req)).get();
        return baglantiKaydi(snap.exists ? snap.data() : undefined) !== null;
      } catch { return false; }
    })();
    const posta = postaYapilandirmasi();
    res.json({
      integrations: [
        { id: 'mikro',       name: 'Mikro ERP (JumpBulut)', configured: has('MIKRO_IDM_EMAIL', 'MIKRO_IDM_PASSWORD', 'MIKRO_API_KEY', 'MIKRO_ALIAS'), requiredKeys: ['MIKRO_IDM_EMAIL', 'MIKRO_IDM_PASSWORD', 'MIKRO_API_KEY', 'MIKRO_ALIAS'], affects: 'Stok/cari/sipariş senkronizasyonu' },
        { id: 'parasut',     name: 'Paraşüt', configured: has('PARASUT_CLIENT_ID', 'PARASUT_CLIENT_SECRET', 'PARASUT_USERNAME', 'PARASUT_PASSWORD', 'PARASUT_COMPANY_ID'), requiredKeys: ['PARASUT_CLIENT_ID', 'PARASUT_CLIENT_SECRET', 'PARASUT_USERNAME', 'PARASUT_PASSWORD', 'PARASUT_COMPANY_ID'], affects: 'Cari/ürün (fiyat dahil)/fatura senkronizasyonu' },
        { id: 'shopify',     name: 'Shopify',               configured: has('SHOPIFY_ACCESS_TOKEN'),                 requiredKeys: ['SHOPIFY_ACCESS_TOKEN'],                 affects: 'Ürün/sipariş sync + SKU otomatik eşleştirme' },
        { id: 'shopify-webhook', name: 'Shopify sipariş bildirimi', configured: magazaBagli, requiredKeys: ['Ayarlar → Entegrasyonlar → Shopify bağlantısı'], affects: 'Online siparişlerin Cetpa\'ya düşmesi (Online Siparişler ekranı)' },
        { id: 'smtp',        name: 'E-posta (kendi sunucumuz)', configured: posta.tamam,                                        requiredKeys: posta.kip === 'kapali' ? ['MAGAZA_BILDIRIM=kapali'] : posta.eksik, affects: 'Uyarı, rapor ve davet postaları. Yerel kipte yalnız şirket alan adındaki kutulara teslim edilir.' },
        { id: 'stripe',      name: 'Stripe',                configured: has('STRIPE_SECRET_KEY'),                    requiredKeys: ['STRIPE_SECRET_KEY', 'STRIPE_WEBHOOK_SECRET'], affects: 'Abonelik ve online ödeme' },
        { id: 'iyzico',      name: 'İyzico',                configured: has('IYZICO_API_KEY', 'IYZICO_SECRET_KEY'),  requiredKeys: ['IYZICO_API_KEY', 'IYZICO_SECRET_KEY'],  affects: 'Ödeme linki oluşturma' },
        { id: 'whatsapp',    name: 'WhatsApp',              configured: has('WHATSAPP_360DIALOG_API_KEY') || has('TWILIO_ACCOUNT_SID', 'TWILIO_AUTH_TOKEN'), requiredKeys: ['WHATSAPP_360DIALOG_API_KEY (veya Twilio çifti)'], affects: 'Müşteri mesajları ve sipariş bildirimleri' },
        { id: 'luca',        name: 'Luca Muhasebe',         configured: has('LUCA_API_KEY'),                         requiredKeys: ['LUCA_API_KEY', 'LUCA_COMPANY_ID'],      affects: 'kontör sorgusu, stok çekme (fatura ve yevmiye gönderimi kapalı — Mikro)' },
        { id: 'trendyol',    name: 'Trendyol',              configured: has('TRENDYOL_SUPPLIER_ID', 'TRENDYOL_API_KEY', 'TRENDYOL_API_SECRET'), requiredKeys: ['TRENDYOL_SUPPLIER_ID', 'TRENDYOL_API_KEY', 'TRENDYOL_API_SECRET'], affects: 'Pazaryeri sipariş senkronizasyonu' },
        { id: 'hepsiburada', name: 'Hepsiburada',           configured: has('HEPSIBURADA_MERCHANT_ID', 'HEPSIBURADA_USERNAME', 'HEPSIBURADA_PASSWORD'), requiredKeys: ['HEPSIBURADA_MERCHANT_ID', 'HEPSIBURADA_USERNAME', 'HEPSIBURADA_PASSWORD'], affects: 'Pazaryeri sipariş senkronizasyonu' },
        { id: 'dhl',         name: 'DHL Takip',             configured: has('DHL_API_KEY'),                          requiredKeys: ['DHL_API_KEY'],                          affects: 'DHL kargo takibi' },
        { id: 'ups',         name: 'UPS Takip',             configured: has('UPS_CLIENT_ID', 'UPS_CLIENT_SECRET'),   requiredKeys: ['UPS_CLIENT_ID', 'UPS_CLIENT_SECRET'],   affects: 'UPS kargo takibi' },
        { id: 'fedex',       name: 'FedEx Takip',           configured: has('FEDEX_CLIENT_ID', 'FEDEX_CLIENT_SECRET'), requiredKeys: ['FEDEX_CLIENT_ID', 'FEDEX_CLIENT_SECRET'], affects: 'FedEx kargo takibi' },
        { id: 'gemini',      name: 'Gemini AI',             configured: has('GEMINI_API_KEY'),                       requiredKeys: ['GEMINI_API_KEY'],                       affects: 'AI sohbet, lead skorlama, talep tahmini' },
      ],
    });
  });

  /** POST /api/mikro/token — IDM token al/yenile (env veya Firestore creds ile).
   *  Token client'a DÖNDÜRÜLMEZ — yalnızca alınabildiği bilgisi + süre döner.
   *  2026-10-02: YALNIZ yönetici (eskiden her role açıktı — B2B/Dealer dâhil herkes Cetpa'nın Mikro kimliğiyle IDM oturumu
   *  yeniletebiliyordu); token ön izlemesi (ilk 10 karakter) ve ham IDM hata metni artık DÖNMEZ — ayrıntı sunucu günlüğünde.
   */
  app.post('/api/mikro/token', requireAuth, requireMfaVerified, requireAdmin, async (req: Request, res: Response) => {
    const creds = await getMikroCreds();
    if (!creds) return res.status(503).json({ success: false, notConfigured: true });
    try {
      // Cache'i atla — kullanıcı bilinçli yenileme istedi
      mikroTokenCacheMap.delete(`${creds.idmEmail}|${creds.alias}`);
      await getMikroToken(creds);
      await writeAuditLog(reqActor(req), 'Mikro Token Yenileme', 'IDM access token yenilendi');
      res.json({ success: true, expiresInHours: 6 });
    } catch (e) {
      console.error('[/api/mikro/token]', e instanceof Error ? e.message : String(e));
      res.json({ success: false, error: 'Mikro IDM oturumu yenilenemedi. Ayrıntı sunucu günlüğünde.' });
    }
  });

  /** POST /api/admin/cleanup-dummy-inventory — kaynaksız (dummy seed) ürünleri sil.
   *  source alanı OLAN her şey korunur: mikro_import, csv, manual, shopify vb.
   *  Body: { dryRun?: boolean } — dryRun=true yalnızca sayım döner, silmez.
   */
  app.post('/api/admin/cleanup-dummy-inventory', requireAuth, requireMfaVerified, requireAdmin, async (req: Request, res: Response) => {
    if (!adminDb) return res.status(503).json({ success: false, error: 'Firebase Admin başlatılamadı.' });
    const dryRun = !!(req.body as { dryRun?: boolean })?.dryRun;
    try {
      // YALNIZ ÇAĞIRANIN KİRACISI (2026-08-22 denetim bulgusu C8).
      // Eskiden `adminDb.collection('inventory').get()` — TÜM kiracıların
      // envanteri okunuyor ve `source` alanı olmayan HER ürün siliniyordu.
      // Bu uç requireAdmin'li, yani herhangi bir kiracının Admin'i basabilir;
      // basınca başka kiracıların elle girilmiş (source'suz) ürünleri de
      // gidiyordu. Filtre artık SQL'de (loadCompanyDocs). Etiketsiz eski
      // kayıtlar çağıranın kiracısına sayılır (legacy uyumu), ama yabancı
      // kiracının etiketli verisi hiç okunmaz.
      const cid = await reqCompanyId(req);
      const docs = await loadCompanyDocs('inventory', cid);
      const dummies: { ref: PgDocRef; name: string }[] = [];
      const keptBySource = new Map<string, number>();
      for (const d of docs) {
        const source = (d.source as string) || '';
        if (!source) dummies.push({ ref: adminDb.collection('inventory').doc(String(d.id)), name: (d.name as string) || String(d.id) });
        else keptBySource.set(source, (keptBySource.get(source) ?? 0) + 1);
      }

      if (!dryRun && dummies.length > 0) {
        let batch = adminDb.batch(); let ops = 0;
        for (const { ref } of dummies) {
          batch.delete(ref);
          if (++ops >= 450) { await batch.commit(); batch = adminDb.batch(); ops = 0; }
        }
        if (ops > 0) await batch.commit();
        await writeAuditLog(reqActor(req), 'Dummy Ürün Temizliği',
          `${dummies.length} kaynaksız ürün silindi (korunan: ${[...keptBySource].map(([s, n]) => `${s}:${n}`).join(', ') || 'yok'})`);
      }

      res.json({
        success: true,
        dryRun,
        dummyCount: dummies.length,
        deleted: dryRun ? 0 : dummies.length,
        kept: Object.fromEntries(keptBySource),
        sample: dummies.slice(0, 10).map(d => d.name),
      });
    } catch (err) {
      res.status(500).json({ success: false, error: err instanceof Error ? err.message : String(err) });
    }
  });

  // ── SKU Eşleştirme: Mikro ↔ Shopify ↔ pazaryerleri ──────────────────────────
  /** POST /api/sku-mapping/auto-match — envanter SKU'larını Shopify ürünleriyle
   *  normalize ederek eşleştirir, skuMappings koleksiyonuna yazar.
   */
  // requireStaff (2026-10-11, D13): yalnız `requireAuth`'tu — her çağrı ortam düzeyindeki Shopify belirteciyle ürün listesi çeker;
  // dış rol çağırınca gerçek kiracının bütün `skuMappings` belgeleri yeniden yazılıyor, elle eşleşmeler eziliyordu.
  // Rol kapısı (2026-10-17, iç rol daraltma S3): `requireStaff`'ın yerine `skuMappings` yazma (İ1).
  app.post('/api/sku-mapping/auto-match', requireAuth, requireCollectionAccess('skuMappings', 'write'), requireMfaVerified, async (req: Request, res: Response) => {
    if (!adminDb) return res.status(503).json({ success: false, error: 'Firebase Admin başlatılamadı.' });
    const t0 = Date.now();
    const norm = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, '');

    try {
      // 1. Envanterdeki Mikro SKU'ları — P3-5: yalnız çağıranın firması.
      //    Önceden TÜM kiracıların envanteri okunup skuMappings ETİKETSİZ
      //    yazılıyordu (başka firmanın SKU'ları eşleştirilip görünür oluyordu).
      const cid = await getUserCompanyId((req as Request & { uid?: string }).uid || '');
      const invItems: { sku: string; name: string }[] = [];
      for (const item of await loadCompanyDocs('inventory', cid)) {
        const sku = ((item.sku as string) || '').trim();
        if (sku) invItems.push({ sku, name: (item.name as string) || sku });
      }

      // 2. Shopify ürün varyantları (varsa)
      const shopifyToken  = process.env.SHOPIFY_ACCESS_TOKEN;
      const shopifyDomain = process.env.SHOPIFY_STORE_DOMAIN || 'cetpa.myshopify.com';
      const shopifyBySku = new Map<string, { sku: string; productId: number; variantId: number; title: string }>();
      if (shopifyToken) {
        // Geçersiz alanda dış istek de eşleme yazımı da yok. Ham ortam değeri günlüğe BASILMAZ.
        const alan = magazaAlani(shopifyDomain);
        if (!alan) {
          console.warn('[sku-mapping] Mağaza alan adı geçersiz; eşleme yazılmadı.');
          return res.status(400).json({ success: false, error: GECERSIZ_MAGAZA_ILETISI });
        }
        const koken = new URL(`https://${alan}`).origin;
        let pageUrl: string | null = `https://${alan}/admin/api/2024-01/products.json?limit=250&fields=id,title,variants`;
        let pages = 0;
        while (pageUrl && pages < 20) {
          const r: globalThis.Response = await fetch(pageUrl, { headers: { 'X-Shopify-Access-Token': shopifyToken } });
          if (!r.ok) break;
          const pd = await r.json() as { products?: { id: number; title: string; variants?: { id: number; sku?: string }[] }[] };
          for (const prod of pd.products ?? []) {
            for (const v of prod.variants ?? []) {
              const vsku = (v.sku || '').trim();
              if (vsku) shopifyBySku.set(norm(vsku), { sku: vsku, productId: prod.id, variantId: v.id, title: prod.title });
            }
          }
          const linkHeader = r.headers.get('link') || '';
          const nextMatch = linkHeader.match(/<([^>]+)>;\s*rel="next"/);
          pageUrl = nextMatch ? nextMatch[1] : null;
          // Belirteç yalnız mağazanın kendi kökenine gider. Eşleme yazımından ÖNCE hata: yarım ürün listesiyle yazılırsa
          // kalan kalemler «eşleşmedi» diye ezilirdi.
          if (pageUrl && (!URL.canParse(pageUrl) || new URL(pageUrl).origin !== koken)) {
            throw new Error('Shopify sonraki sayfa adresi mağaza alan adıyla eşleşmiyor.');
          }
          pages++;
        }
      }

      // 3. Eşleştir + batched yaz
      let matched = 0, unmatched = 0;
      let batch = adminDb.batch();
      let ops = 0;
      for (const item of invItems) {
        const key = norm(item.sku);
        if (!key) continue;
        const hit = shopifyBySku.get(key);
        const ref = adminDb.collection('skuMappings').doc(key);
        batch.set(ref, {
          mikroSku:    item.sku,
          productName: item.name,
          companyId:   cid, // P3-5: sunucu-taraflı batch write companyId enjekte ETMEZ, elle etiketle
          ...(hit ? {
            shopifySku:       hit.sku,
            shopifyProductId: hit.productId,
            shopifyVariantId: hit.variantId,
            status:           'matched',
            matchType:        'auto',
          } : { status: 'unmatched' }),
          updatedAt: pgServerTimestamp(),
        }, { merge: true });
        hit ? matched++ : unmatched++;
        if (++ops >= 450) { await batch.commit(); batch = adminDb.batch(); ops = 0; }
      }
      if (ops > 0) await batch.commit();

      await writeAuditLog(reqActor(req), 'SKU Otomatik Eşleştirme',
        `${matched} eşleşti, ${unmatched} eşleşmedi (Shopify: ${shopifyBySku.size} varyant)`);
      res.json({ success: true, matched, unmatched, shopifyVariants: shopifyBySku.size, duration: Date.now() - t0 });
    } catch (err) {
      res.status(500).json({ success: false, error: err instanceof Error ? err.message : String(err) });
    }
  });


  // ── Mutabakat PDF Generation ─────────────────────────────────────────────────
  // GET /api/mutabakat/:leadId  — returns JSON data for client-side PDF generation
  // The client (MutabakatPanel) renders the PDF using jsPDF
  app.get('/api/mutabakat/:leadId', requireAuth, requireCollectionAccess('leads', 'read'), async (req: Request, res: Response) => {
    if (!adminDb) return res.status(503).json({ error: 'Firebase Admin başlatılamadı.' });
    try {
      const leadId = req.params.leadId as string;
      const period     = (req.query.period as string) || new Date().getFullYear().toString();

      // Fetch lead
      // KİRACI SAHİPLİĞİ (C21): leadId URL'den geliyor — başka firmanın müşteri
      // id'siyle onun PII'si, bakiyesi ve sipariş geçmişi okunabiliyordu (IDOR).
      // Yok VEYA yabancı → aynı 404, ki kaydın varlığı bile sızmasın.
      const lead = await sahipliDoc(req, 'leads', leadId);
      if (!lead) return res.status(404).json({ error: 'Müşteri bulunamadı.' });

      // Fetch open orders
      const ordersSnap = await adminDb.collection('orders')
        .where('leadId', '==', leadId)
        .where('status', 'in', ['Pending', 'Processing', 'Shipped'])
        .orderBy('createdAt', 'desc')
        .limit(100)
        .get();

      const orders = ordersSnap.docs.map(d => {
        const o = d.data() as Record<string, unknown>;
        const ts = (o.createdAt as Timestamp);
        return {
          id:           d.id,
          orderNo:      (o.shopifyOrderId || o.trendyolOrderNo || o.mikroEvrakNo || d.id.substring(0,8)) as string,
          date:         ts?.toDate?.()?.toISOString().split('T')[0] ?? '',
          amount:       Number(o.totalPrice ?? o.totalAmount ?? 0),
          status:       o.status as string,
          faturaNo:     (o.mikroFaturaNo ?? '') as string,
        };
      });

      const totalAmount = orders.reduce((s, o) => s + o.amount, 0);
      const bakiye      = Number((lead.bakiye as number) ?? 0);

      res.json({
        success: true,
        lead: {
          id:       leadId,
          name:     lead.name as string,
          company:  lead.company as string,
          email:    lead.email as string,
          phone:    lead.phone as string,
          taxId:    lead.taxId as string,
          cariKod:  lead.mikroCariKod as string,
          bakiye,
        },
        orders,
        totalAmount,
        period,
        generatedAt: new Date().toISOString(),
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });


  // ══ Paraşüt entegrasyonu (Mikro alternatifi, OAuth2 v4 API) ════════════════
  // ERPHubPanel'de activeErp tekil olduğu için Mikro ile karşılıklı dışlamalı.
  // Mikro V16'nın aksine ürün fiyatını + cari bakiyeyi API'den verir.
  interface ParasutCreds { clientId: string; clientSecret: string; username: string; password: string; companyId: string; }
  async function getParasutCreds(): Promise<ParasutCreds | null> {
    if (process.env.PARASUT_CLIENT_ID && process.env.PARASUT_CLIENT_SECRET
        && process.env.PARASUT_USERNAME && process.env.PARASUT_PASSWORD && process.env.PARASUT_COMPANY_ID) {
      return {
        clientId: process.env.PARASUT_CLIENT_ID, clientSecret: process.env.PARASUT_CLIENT_SECRET,
        username: process.env.PARASUT_USERNAME, password: process.env.PARASUT_PASSWORD,
        companyId: process.env.PARASUT_COMPANY_ID,
      };
    }
    if (!adminDb) return null;
    try {
      const snap = await adminDb.collection('settings').doc('parasut').get();
      if (!snap.exists) return null;
      const d = snap.data() as Record<string, unknown>;
      const c = {
        clientId: d.clientId as string, clientSecret: d.clientSecret as string,
        username: d.username as string, password: d.password as string, companyId: d.companyId as string,
      };
      return c.clientId && c.clientSecret && c.username && c.password && c.companyId ? c : null;
    } catch { return null; }
  }

  let parasutToken: { access: string; refresh: string; exp: number } | null = null;
  const PARASUT_BASE = 'https://api.parasut.com';
  async function getParasutToken(creds: ParasutCreds): Promise<string> {
    if (parasutToken && parasutToken.exp > Date.now() + 60_000) return parasutToken.access;
    const body = parasutToken?.refresh
      ? { grant_type: 'refresh_token', client_id: creds.clientId, client_secret: creds.clientSecret, refresh_token: parasutToken.refresh }
      : { grant_type: 'password', client_id: creds.clientId, client_secret: creds.clientSecret, username: creds.username, password: creds.password, redirect_uri: 'urn:ietf:wg:oauth:2.0:oob' };
    let res = await fetch(`${PARASUT_BASE}/oauth/token`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
    if (!res.ok && parasutToken?.refresh) {
      parasutToken = null;
      res = await fetch(`${PARASUT_BASE}/oauth/token`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ grant_type: 'password', client_id: creds.clientId, client_secret: creds.clientSecret, username: creds.username, password: creds.password, redirect_uri: 'urn:ietf:wg:oauth:2.0:oob' }),
      });
    }
    if (!res.ok) throw new Error(`Paraşüt token alınamadı: HTTP ${res.status}`);
    const j = await res.json() as { access_token: string; refresh_token: string; expires_in: number };
    parasutToken = { access: j.access_token, refresh: j.refresh_token, exp: Date.now() + (j.expires_in * 1000) };
    return parasutToken.access;
  }

  async function parasutGetAll(creds: ParasutCreds, resource: string, params = ''): Promise<Record<string, unknown>[]> {
    const token = await getParasutToken(creds);
    const out: Record<string, unknown>[] = [];
    for (let page = 1; page <= 200; page++) {
      const url = `${PARASUT_BASE}/v4/${creds.companyId}/${resource}?page[number]=${page}&page[size]=25${params}`;
      const res = await fetch(url, { headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' } });
      if (!res.ok) break;
      const j = await res.json() as { data?: Record<string, unknown>[] };
      const rows = j.data ?? [];
      if (!rows.length) break;
      out.push(...rows);
      if (rows.length < 25) break;
    }
    return out;
  }


  // ── Trendyol Seller API ─────────────────────────────────────────────────────
  // Credentials: TRENDYOL_SUPPLIER_ID, TRENDYOL_API_KEY, TRENDYOL_API_SECRET
  // Or stored in Firestore settings/trendyol: { supplierId, apiKey, apiSecret }

  async function getTrendyolCreds(): Promise<{ supplierId: string; apiKey: string; apiSecret: string } | null> {
    if (process.env.TRENDYOL_SUPPLIER_ID && process.env.TRENDYOL_API_KEY && process.env.TRENDYOL_API_SECRET) {
      return { supplierId: process.env.TRENDYOL_SUPPLIER_ID, apiKey: process.env.TRENDYOL_API_KEY, apiSecret: process.env.TRENDYOL_API_SECRET };
    }
    if (!adminDb) return null;
    try {
      const snap = await adminDb.collection('settings').doc('trendyol').get();
      if (!snap.exists) return null;
      const d = snap.data() as Record<string, unknown>;
      const supplierId = d.supplierId as string | undefined;
      const apiKey     = d.apiKey     as string | undefined;
      const apiSecret  = d.apiSecret  as string | undefined;
      if (!supplierId || !apiKey || !apiSecret) return null;
      return { supplierId, apiKey, apiSecret };
    } catch { return null; }
  }


  // ── Hepsiburada Merchant API ────────────────────────────────────────────────
  // Credentials: HEPSIBURADA_MERCHANT_ID, HEPSIBURADA_USERNAME, HEPSIBURADA_PASSWORD

  async function getHepsiburadaCreds(): Promise<{ merchantId: string; username: string; password: string } | null> {
    if (process.env.HEPSIBURADA_MERCHANT_ID && process.env.HEPSIBURADA_USERNAME && process.env.HEPSIBURADA_PASSWORD) {
      return { merchantId: process.env.HEPSIBURADA_MERCHANT_ID, username: process.env.HEPSIBURADA_USERNAME, password: process.env.HEPSIBURADA_PASSWORD };
    }
    if (!adminDb) return null;
    try {
      const snap = await adminDb.collection('settings').doc('hepsiburada').get();
      if (!snap.exists) return null;
      const d = snap.data() as Record<string, unknown>;
      const merchantId = d.merchantId as string | undefined;
      const username   = d.username   as string | undefined;
      const password   = d.password   as string | undefined;
      if (!merchantId || !username || !password) return null;
      return { merchantId, username, password };
    } catch { return null; }
  }


  // ── WhatsApp Business API ───────────────────────────────────────────────────
  // Supports 360dialog (primary) and Twilio (fallback)
  // Credentials: WHATSAPP_API_KEY (360dialog) or TWILIO_ACCOUNT_SID + TWILIO_AUTH_TOKEN + TWATSAPP_FROM

  /** POST /api/whatsapp/send — send a text or template message */
  // requireStaff (2026-10-02, sipariş satır süzgeci): yalnız requireAuth'tu — dış rol (B2B / Bayi) /api/db süzgecini bu uçtan aşıyordu (firmanın WhatsApp hattından keyfi kişiye ileti).
  app.post('/api/whatsapp/send', requireAuth, requireMfaVerified, requireStaff, async (req: Request, res: Response) => {
    const { to, message, templateName, templateParams } = req.body as {
      to: string; message?: string; templateName?: string; templateParams?: string[];
    };
    if (!to) return res.status(400).json({ success: false, error: 'to phone number required' });

    // Normalise phone: ensure + prefix, digits only
    const phone = to.startsWith('+') ? to.replace(/[^+\d]/g, '') : `+${to.replace(/\D/g, '')}`;

    // --- 360dialog ---
    const dialogApiKey = process.env.WHATSAPP_360DIALOG_API_KEY;
    if (dialogApiKey) {
      try {
        const body: Record<string, unknown> = { messaging_product: 'whatsapp', to: phone };
        if (templateName) {
          body.type = 'template';
          body.template = {
            name: templateName, language: { code: 'tr' },
            components: templateParams ? [{ type: 'body', parameters: templateParams.map(p => ({ type: 'text', text: p })) }] : [],
          };
        } else {
          body.type = 'text';
          body.text = { body: message ?? '' };
        }
        const r = await fetch('https://waba.360dialog.io/v1/messages', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'D360-API-KEY': dialogApiKey },
          body: JSON.stringify(body),
        });
        const data = await r.json();
        if (!r.ok) return res.status(r.status).json({ success: false, error: JSON.stringify(data).substring(0, 200) });
        // Log to Firebase
        if (adminDb) {
          await adminDb.collection('whatsappMessages').add({
            companyId: await reqCompanyId(req),
            to: phone, message: message ?? templateName ?? '', status: 'sent',
            provider: '360dialog', messageId: (data as Record<string, unknown>).messages,
            createdAt: pgServerTimestamp(),
          });
        }
        await writeAuditLog(reqActor(req), 'WhatsApp Mesaj', `${phone} numarasına gönderildi (360dialog)`);
        return res.json({ success: true, provider: '360dialog', data });
      } catch (e) {
        return res.status(500).json({ success: false, error: e instanceof Error ? e.message : String(e) });
      }
    }

    // --- Twilio WhatsApp fallback ---
    const twilioSid    = process.env.TWILIO_ACCOUNT_SID;
    const twilioToken  = process.env.TWILIO_AUTH_TOKEN;
    const twilioFrom   = process.env.TWILIO_WHATSAPP_FROM ?? 'whatsapp:+14155238886';
    if (twilioSid && twilioToken) {
      try {
        const token = Buffer.from(`${twilioSid}:${twilioToken}`).toString('base64');
        const form  = new URLSearchParams({ From: twilioFrom, To: `whatsapp:${phone}`, Body: message ?? templateName ?? '' });
        const r = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${twilioSid}/Messages.json`, {
          method: 'POST', headers: { Authorization: `Basic ${token}`, 'Content-Type': 'application/x-www-form-urlencoded' }, body: form.toString(),
        });
        const data = await r.json();
        if (!r.ok) return res.status(r.status).json({ success: false, error: (data as Record<string,unknown>).message });
        if (adminDb) {
          await adminDb.collection('whatsappMessages').add({
            companyId: await reqCompanyId(req),
            to: phone, message: message ?? '', status: 'sent',
            provider: 'twilio', messageId: (data as Record<string, unknown>).sid,
            createdAt: pgServerTimestamp(),
          });
        }
        await writeAuditLog(reqActor(req), 'WhatsApp Mesaj', `${phone} numarasına gönderildi (Twilio)`);
        return res.json({ success: true, provider: 'twilio', data });
      } catch (e) {
        return res.status(500).json({ success: false, error: e instanceof Error ? e.message : String(e) });
      }
    }

    // No provider configured
    return res.status(503).json({ success: false, notConfigured: true,
      error: 'WhatsApp sağlayıcısı yapılandırılmamış. WHATSAPP_360DIALOG_API_KEY veya TWILIO_* env değişkenlerini ayarlayın.' });
  });

  // ── AR Aging API ─────────────────────────────────────────────────────────────
  // Pure Firebase aggregation — no Mikro needed

  /** GET /api/aging — AR aging buckets for all customers (or ?customerId=X for one) */
  // requireStaff (2026-10-02, sipariş satır süzgeci): yalnız requireAuth'tu — dış rol (B2B / Bayi) /api/db süzgecini bu uçtan aşıyordu (kiracının açık siparişleri satır satır: müşteri, tutar, yaş).
  app.get('/api/aging', requireAuth, requireStaff, requireCollectionAccess('orders', 'read'), async (req: Request, res: Response) => {
    if (!adminDb) return res.status(503).json({ error: 'Firebase Admin not initialised' });
    try {
      const customerId = req.query.customerId as string | undefined;
      // KİRACI FİLTRESİ SORGUDA, DÖNGÜDE DEĞİL (2026-08-22 denetim bulgusu C21).
      //
      // Bu uç eskiden TÜM firmaların açık siparişlerini (müşteri adı, tutar)
      // döndürüyordu. İlk düzeltme filtreyi döngüye koymuştu — ama `.limit(500)`
      // filtreden ÖNCE çalıştığı için 500'lük pencere bütün kiracılar arasında
      // paylaşılıyordu: ikinci kiracının hacmi arttığında A'nın ESKİ açık
      // alacakları pencereden düşüyor ve A'nın yaşlandırma raporu sessizce
      // eksik çıkıyordu (gecikmiş alacak olduğundan az görünür). tenantSnap
      // kiracıyı SQL'de süzer; 500 tavanı artık yalnız çağıranın kendi
      // siparişlerine uygulanır.
      const cidAging = await reqCompanyId(req);
      const ACIK_DURUMLAR = ['Pending', 'Processing', 'Shipped'];
      // Durum + tavan SQL'DE: kiracı düzeltmesi yapılırken eski sorgunun
      // `status IN (...) ORDER BY createdAt DESC LIMIT 500` kısmı düşmüştü ve
      // uç, kiracının TÜM sipariş geçmişini (her satırın lineItems gövdesiyle)
      // Node'a çekip JS'te süzüyordu (code-review bulgusu). Tavan yine 500 ama
      // artık kiracı-içi ve DB tarafında.
      const tumu = await tenantSnap('orders', cidAging, {
        durumlar: ACIK_DURUMLAR, siralaAlanDesc: 'createdAt', tavan: 500,
      });
      const now = Date.now();
      const zaman = (v: unknown): number => {
        const t = (v as Timestamp)?.toMillis?.();
        if (typeof t === 'number') return t;
        if (typeof v === 'number') return v;
        const ms = Date.parse(String(v ?? ''));
        return Number.isFinite(ms) ? ms : now;
      };
      // Durum/tavan yukarıda SQL'de uygulandı; burada yalnız isteğe bağlı
      // müşteri süzgeci ve createdAt'in üç biçimini (Timestamp/ISO/epoch)
      // doğru karşılaştıran kesin sıralama kalıyor.
      const secili = tumu.docs
        .filter(d => !customerId || d.data().leadId === customerId)
        .sort((a, b) => zaman(b.data().createdAt) - zaman(a.data().createdAt));
      const buckets = { current: 0, d30: 0, d60: 0, d90: 0, over90: 0 };
      const rows: Record<string, unknown>[] = [];
      for (const doc of secili) {
        const o = doc.data() as Record<string, unknown>;
        const createdMs = zaman(o.createdAt);
        const ageD = Math.floor((now - createdMs) / 86400000);
        const amount = Number(o.totalPrice ?? o.totalAmount ?? 0);
        if (ageD <= 30)      buckets.current += amount;
        else if (ageD <= 60) buckets.d30     += amount;
        else if (ageD <= 90) buckets.d60     += amount;
        else if (ageD <= 120) buckets.d90    += amount;
        else                  buckets.over90 += amount;
        rows.push({ id: doc.id, customerName: o.customerName, amount, ageD, status: o.status, createdAt: (o.createdAt as Timestamp)?.toDate?.()?.toISOString() });
      }
      res.json({ success: true, buckets, rows });
    } catch (e) {
      res.status(500).json({ success: false, error: e instanceof Error ? e.message : String(e) });
    }
  });

  // ── E-posta ───────────────────────────────────────────────────────────────────
  // Giden posta yalnız kendi posta sunucumuzdan (src/server/smtpPosta.ts; 26.12.2026: Resend kaldırıldı). Gönderen
  // çağırandan ALINMAZ. Asla yeniden denenmez; neden kapalı kümeden döner (lib/postaNedeni).
  function sendEmail(to: string, subject: string, html: string, replyTo?: string) {
    return smtpIletiGonder({ alici: to, konu: subject, html, ...(replyTo ? { yanitAdresi: replyTo } : {}) });
  }


  // ── Outbound Webhooks (Phase 649) ─────────────────────────────────────────

  /**
   * Fires all enabled webhookConfigs that subscribe to `event`.
   * Called internally when Cetpa events happen (order created, payment, etc.)
   */
  async function fireWebhooks(event: string, payload: Record<string, unknown>) {
    if (!adminDb) return;
    try {
      const snap = await adminDb.collection('webhookConfigs').where('enabled', '==', true).get();
      const configs = snap.docs.map(d => ({ id: d.id, ...d.data() } as { id: string; url: string; events: string[]; enabled: boolean; secret?: string }));
      const targets = configs.filter(c => (c.events ?? []).includes(event));
      await Promise.allSettled(targets.map(async c => {
        if (boss) {
          await boss.send('outbound-webhook', { url: c.url, secret: c.secret, event, payload });
        } else {
          await processOutboundWebhook({ url: c.url, secret: c.secret, event, payload }).catch(() => {});
        }
      }));
    } catch (e) {
      console.error('[fireWebhooks]', e);
    }
  }

  /**
   * POST /api/webhooks/test
   * Body: { url }
   * Sends a test ping to the given URL and returns { ok, status }.
   */
  // Rol kapısı = webhook tanımlama yetkisi (rbac `webhookConfigs` yazma). Eskiden oturum açan HERKES (dış roller dâhil) sunucuya
  // keyfi adrese istek attırabiliyordu (2026-10-02).
  app.post('/api/webhooks/test', requireAuth, requireMfaVerified, requireCollectionAccess('webhookConfigs', 'write'), async (req: Request, res: Response) => {
    const { url } = req.body as { url: string };
    if (!url || !isSafePublicUrl(url)) return res.status(400).json({ error: 'Geçerli bir public http(s) URL gerekli (iç ağ adresleri engellidir).' });
    try {
      // 3xx izlenmez — yanıt { ok: false, status: 30x } (iç ağ için kapı / durum kâhini olmasın)
      const r = await guvenliIstek(url, {
        yontem: 'POST',
        basliklar: { 'Content-Type': 'application/json', 'X-Cetpa-Event': 'test' },
        govde: JSON.stringify({ event: 'test', data: { message: 'Cetpa webhook test ping' }, sentAt: new Date().toISOString() }),
        sureSiniriMs: 5000,
        enCokYanitBayt: 0,
      });
      // Yönlendiren hedef: nihai adres yanıtta döner — kullanıcı "✗ 308"den nedenini anlayamıyordu.
      const yonlendirme = r.durum >= 300 && r.durum < 400 ? r.basliklar.location : undefined;
      return res.json({ ok: r.durum >= 200 && r.durum <= 299, status: r.durum, ...(yonlendirme ? { yonlendirme } : {}) });
    } catch (e) {
      const neden = e instanceof DisIstekHatasi ? e.neden : 'baglanti';
      return res.json({ ok: false, error: disIstekIletisi(neden), neden });
    }
  });

  // Make fireWebhooks available to Shopify webhook handler (order create fires it)
  // Re-export via closure — the Shopify route calls it directly since it's in the same scope.
  // Usage: await fireWebhooks('order.created', { id, customerName, total });


  // ── Public Order Tracking ──────────────────────────────────────────────────
  // GET /api/track/:orderId — kimlik doğrulaması YOK. Parametre: takip kodu YA DA eski rastgele kimlik (2026-10-19, şartname
  // «takip kodu + LUCA reddi» TC; rota adı çitler için `:orderId` kalır). Tek sır parametrenin kendisidir:
  //   (1) `TAKIP_KODU_BICIMI`'ne uyuyorsa kodla TEK SQL (server/takipKodu — pgShim `where` koleksiyonu belleğe çekerdi; havuz
  //       yoksa bu yol atlanır). Kod küresel tekil, ~131 bit, yalnız sunucu yazar;
  //   (2) bulunamadıysa ve parametre `__` İÇERMİYORSA eski yol: doküman kimliğiyle okuma (müşterinin elindeki eski bağlantılar);
  //   (3) `__` içeren kimlik (`mikrofat__<cid>__…`, `shopify__…` — sunucu üretir, MF'ninki tahmin edilebilir) → 404, «yok» ile AYNI
  //       yanıt (varlık sızmaz). Biçime uymayan parametre kod olarak veritabanına SORULMAZ.
  // Hız sınırı `trackLimiter` (IP başına). Yanıt gövdesi tek işlevde: `takipYaniti`.
  app.get('/api/track/:orderId', trackLimiter, async (req: Request, res: Response) => {
    if (!adminDb) return res.status(503).json({ success: false, error: 'Firebase Admin unavailable.' });
    const orderId = req.params['orderId'] as string;   // takip kodu YA DA eski rastgele kimlik
    try {
      let o: Record<string, unknown> | undefined;
      let eskiYolKimligi: string | undefined;
      const kodla = pgPool && takipKoduMu(orderId) ? await takipKoduylaSiparis(pgPool, orderId) : null;
      if (kodla) o = kodla.data;
      else if (eskiTakipYoluAcik(orderId)) {
        const snap = await adminDb.collection('orders').doc(orderId).get();
        if (snap.exists) { o = snap.data() as Record<string, unknown>; eskiYolKimligi = orderId; }
      }
      if (!o) return res.status(404).json({ success: false, error: 'Sipariş bulunamadı.' });
      // Çevrim içi mağaza siparişi bu KİMLİKSİZ uçtan İKİ YOLDA da gösterilmez: takip bağlantısını Shopify kendi yollar; doküman
      // kimliği tahmin edilemez kurulsa da (shopifyEsleme) uç hiç yanıt vermez — 'bulunamadı' ile aynı yanıt, varlık sızmaz.
      if (o.source === MAGAZA_KAYNAGI) return res.status(404).json({ success: false, error: 'Sipariş bulunamadı.' });
      res.json({ success: true, order: takipYaniti(o, eskiYolKimligi) });
    } catch (e) {
      // Kimliksiz uç — ham hata metni (SQL/şema ipuçları) dışarı verilmez.
      console.error('[/api/track]', e instanceof Error ? e.message : String(e));
      res.status(500).json({ success: false, error: 'Sipariş bilgisi alınamadı.' });
    }
  });

  // ── Takip kodu alma (2026-10-19, şartname «takip kodu + LUCA reddi» T2 / TB) ──────────────────────────────────────────────────
  // POST /api/siparis/:orderId/takip-kodu → `{ success: true, takipKodu }`. Siparişler ekranının iki takip bağlantısı üreticisi
  // (lib/takipBaglantisi) bunu çağırır; sipariş durum e-postası aynı işlevi sunucuda kendisi çağırır (routes/epostaRoutes).
  // Kapı: siparişi GÖREBİLEN iç rol — kimlik + MFA + personel + `orders` okuma + `siparisGorebilir` (kiracı); dış rol yok (boğaz).
  // Yok / yabancı kiracı → 404 (varlık sızmaz); mağaza siparişi → 400 (bağlantıyı mağaza kendisi yollar; takip ucu ona 404 döner).
  // Kod varsa o, yoksa koşullu atomik SQL ile yeni kod (iki eşzamanlı istek AYNI kodu alır). Denetim satırı YOK (gizli değer).
  app.post('/api/siparis/:orderId/takip-kodu', requireAuth, requireMfaVerified, requireStaff, requireCollectionAccess('orders', 'read'), async (req: Request, res: Response) => {
    if (!adminDb || !pgPool) return res.status(503).json({ success: false, error: 'Takip kodu bu kurulumda üretilemez (veritabanı bağlı değil).' });
    const orderId = req.params['orderId'] as string;
    const uid = (req as Request & { uid?: string }).uid || '';
    const cid = await reqCompanyId(req);
    const o = await gorulebilirSiparisOku(adminDb, await getUserRole(uid), { uid, cid }, orderId);   // kiracı + siparisGorebilir (tek kalıp)
    if (!o) return res.status(404).json({ success: false, error: 'Sipariş bulunamadı.' });
    if (o.source === MAGAZA_KAYNAGI) {
      return res.status(400).json({ success: false, error: 'Çevrim içi mağaza siparişinin takip bağlantısını mağaza kendisi gönderir.' });
    }
    try {
      const kod = await takipKoduAlVeyaUret(pgPool, cid, orderId);
      if (!kod) return res.status(404).json({ success: false, error: 'Sipariş bulunamadı.' });
      res.json({ success: true, takipKodu: kod });
    } catch (e) {
      console.error('[takip-kodu]', e instanceof Error ? e.message : String(e));
      res.status(500).json({ success: false, error: 'Takip kodu alınamadı.' });
    }
  });

  // ── Luca Muhasebe API ────────────────────────────────────────────────────────
  // Credentials from env (LUCA_API_KEY, LUCA_COMPANY_ID, LUCA_BASE_URL)
  // or Firestore settings/luca.

  type LucaCreds = { apiKey: string; companyId: string; baseUrl: string };

  async function getLucaCreds(): Promise<LucaCreds | null> {
    const apiKey    = process.env.LUCA_API_KEY;
    const companyId = process.env.LUCA_COMPANY_ID;
    const baseUrl   = process.env.LUCA_BASE_URL || 'https://api.luca.com.tr';
    if (apiKey && companyId) return { apiKey, companyId, baseUrl };
    if (!adminDb) return null;
    const snap = await adminDb.collection('settings').doc('luca').get();
    if (!snap.exists) return null;
    const d = snap.data() as Record<string, string>;
    if (!d.apiKey || !d.companyId) return null;
    // Ayardan gelen taban adres izin listesinden geçer (guvenliTaban.ts): yoksa Bearer anahtarı yazılan adrese giderdi.
    return { apiKey: d.apiKey, companyId: d.companyId, baseUrl: izinliTaban(d.baseUrl, LUCA_TABAN) };
  }

  function lucaHeaders(creds: LucaCreds): Record<string, string> {
    return {
      Authorization: `Bearer ${creds.apiKey}`,
      'X-Company-Id': creds.companyId,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    };
  }

  /** POST /api/luca/sync/yevmiye — KAPALI (2026-10-21, kullanıcı kararı «… yevmiye kayıtlarını LUCA'ya gönderen yol da kapatılsın
   *  mı? — kapat»; `LUCA_YAZIMI_KAPALI.yevmiye`). Eskiden gövdedeki `entries` fişlerini tek tek LUCA `/yevmiye`'ye yollar, kabul
   *  edilenlerin kimliklerini (`syncedIds`) döner ve denetim satırı yazardı. Yevmiye Mikro'da tutulur ve LUCA'ya Mikro'dan aktarılır —
   *  buradan da gitseydi LUCA'da çift kayıt olurdu. Rol kapısı (2026-10-17, iç rol daraltma L3): yevmiye muhasebenindir (İ5) —
   *  `journalEntries` yazma. Kapı ve 503 «yapılandırılmamış» önde kalır (entegrasyonUcKapilari.zincir matrisi); ardından her istek
   *  400. Gövde OKUNMAZ, LUCA'ya istek GİTMEZ, denetim satırı yazılmaz. Uç kayıtlı kalır; istemcide çağıranı YOK
   *  (entegrasyonRolIstemci.cit Ç-E2).
   */
  app.post('/api/luca/sync/yevmiye', requireAuth, requireMfaVerified, requireCollectionAccess('journalEntries', 'write'), async (_req: Request, res: Response) => {
    const creds = await getLucaCreds();
    if (!creds) return res.status(503).json({ success: false, notConfigured: true });
    lucaYazimiKapali(res, 'yevmiye');
  });

  // GET /api/luca/status — test connection
  // requireAuth + requireStaff (2026-10-02): durum uçları kimliksizdi — internetteki herkes saklı kimlik bilgisiyle dış çağrı tetikleyip ayar türevi bilgi alıyordu.
  app.get('/api/luca/status', requireAuth, requireStaff, async (_req: Request, res: Response) => {
    try {
      const creds = await getLucaCreds();   // try İÇİNDE: taban adres kuralı çiğnenmişse (TabanAdresHatasi) 'bağlı değil + neden' döner
      if (!creds) return res.json({ configured: false, connected: false });
      const r = await fetch(`${creds.baseUrl}/v1/company`, {
        headers: lucaHeaders(creds),
        signal: AbortSignal.timeout(8000),
      });
      if (r.ok) {
        const d = await r.json() as Record<string, unknown>;
        res.json({ configured: true, connected: true, companyName: d.name ?? d.companyName ?? d.unvan ?? 'OK' });
      } else {
        res.json({ configured: true, connected: false, error: `HTTP ${r.status}` });
      }
    } catch (e) {
      res.json({ configured: true, connected: false, error: e instanceof Error ? e.message : String(e) });
    }
  });

  // POST /api/luca/sync/fatura — KAPALI (2026-10-19, LA: `LUCA_YAZIMI_KAPALI.fatura`).
  // Eskiden siparişi okuyup LUCA'ya satış faturası olarak yollar, başarıda siparişe `lucaFaturaNo` / `lucaSynced` / `lucaSyncedAt`
  // / `hasInvoice` yazardı. O işaretlerin tek yazıcısı buydu; bugün yalnız eski kayıtlarda kalırlar ve `/api/db` yazamaz
  // (collections.SUNUCU_TURETILEN_ALANLAR). e-Fatura talebi onlarla Mikro'ya ikinci faturayı reddeder (LB).
  // requireStaff (2026-10-02, sipariş satır süzgeci) → rol kapısı (2026-10-17, iç rol daraltma L5 / K4): `invoices` yazma. Kapı ve
  // 503 «yapılandırılmamış» önde kalır; ardından her istek 400. Sipariş OKUNMAZ, LUCA'ya istek GİTMEZ.
  app.post('/api/luca/sync/fatura', requireAuth, requireMfaVerified, requireCollectionAccess('invoices', 'write'), async (_req: Request, res: Response) => {
    const creds = await getLucaCreds();
    if (!creds) return res.status(503).json({ success: false, notConfigured: true });
    lucaYazimiKapali(res, 'fatura');
  });

  // POST /api/luca/sync/stok — pull products from Luca → Firebase inventory (upsert)
  // Rol kapısı (2026-10-17, iç rol daraltma L4): `inventory`'ye yazar (İ1) — `inventory` yazma. Eskiden yalnız kimlik + MFA.
  app.post('/api/luca/sync/stok', requireAuth, requireMfaVerified, requireCollectionAccess('inventory', 'write'), async (req: Request, res: Response) => {
    const creds = await getLucaCreds();
    if (!creds) return res.status(503).json({ success: false, notConfigured: true });
    if (!adminDb) return res.status(503).json({ success: false, error: 'Firebase Admin unavailable.' });

    try {
      const t0 = Date.now();
      const r = await fetch(`${creds.baseUrl}/v1/stoklar?limit=500`, {
        headers: lucaHeaders(creds),
        signal: AbortSignal.timeout(20000),
      });
      if (!r.ok) return res.json({ success: false, error: `Luca HTTP ${r.status}` });

      const data = await r.json() as { items?: Record<string, unknown>[] };
      const items = data.items ?? (Array.isArray(data) ? data as Record<string, unknown>[] : []);

      // KİRACI SINIRI (2026-10-17, iç rol daraltma L4): belge kimliği `luca-<sku>` kiracısızdır. Eskiden var olan belgenin
      // `companyId`'si çağıranınkiyle EZİLİYORDU (tarama deneyi: `inventory/luca-DYO-1` companyId GERCEK → p1) — başka
      // kiracının stok kartı çağıranın kiracısına taşınıyordu. Desen (CLAUDE.md, import ucu kuralı): var olan belgenin
      // `companyId`'si doluysa ve çağıranınkinden farklıysa ATLA (sayaç `yabanci`, yanıtta); etiketsiz eski kaydı onar.
      // Kimlik biçimi DEĞİŞMEDİ (göç yok).
      const cid = await reqCompanyId(req);
      let created = 0; let updated = 0; let yabanci = 0;
      const batch = adminDb.batch();
      for (const item of items) {
        const sku  = (item.stokKodu ?? item.kod ?? item.code) as string | undefined;
        if (!sku) continue;
        const ref = adminDb.collection('inventory').doc(`luca-${sku}`);
        const snap = await ref.get();
        if (snap.exists) {
          const dc = String((snap.data() as { companyId?: unknown } | undefined)?.companyId ?? '');
          if (dc && dc !== cid) { yabanci++; continue; }
        }
        const data2 = {
          name:       item.stokAdi ?? item.ad ?? item.name ?? sku,
          sku,
          quantity:   Number(item.miktar ?? item.stock ?? 0),
          source:     'luca',
          lucaSynced: true,
          updatedAt:  pgServerTimestamp(),
          companyId:  cid, // tenant etiketi (create + update; etiketsiz eski kaydı onarır)
        };
        if (snap.exists) { batch.update(ref, data2); updated++; }
        else             { batch.set(ref, { ...data2, createdAt: pgServerTimestamp() }); created++; }
      }
      await batch.commit();
      await writeAuditLog(reqActor(req), 'Luca Stok Sync', `${items.length} ürün — ${created} yeni, ${updated} güncellendi${yabanci ? `, ${yabanci} başka firmaya ait kart atlandı` : ''}`);
      res.json({ success: true, total: items.length, created, updated, yabanci, duration: Date.now() - t0 });
    } catch (e) {
      res.status(500).json({ success: false, error: e instanceof Error ? e.message : String(e) });
    }
  });

  // ── iyzico Payment Gateway ───────────────────────────────────────────────────
  // Reads credentials from env (IYZICO_API_KEY, IYZICO_SECRET_KEY, IYZICO_BASE_URL)
  // or Firestore settings/iyzico (apiKey, secretKey, baseUrl).

  type IyzicoCreds = { apiKey: string; secretKey: string; baseUrl: string };

  async function getIyzicoCreds(): Promise<IyzicoCreds | null> {
    const apiKey    = process.env.IYZICO_API_KEY;
    const secretKey = process.env.IYZICO_SECRET_KEY;
    const baseUrl   = process.env.IYZICO_BASE_URL || 'https://sandbox-api.iyzipay.com';
    if (apiKey && secretKey) return { apiKey, secretKey, baseUrl };
    if (!adminDb) return null;
    const snap = await adminDb.collection('settings').doc('iyzico').get();
    if (!snap.exists) return null;
    const d = snap.data() as Record<string, string>;
    if (!d.apiKey || !d.secretKey) return null;
    // Ayardan gelen taban adres izin listesinden geçer (guvenliTaban.ts) — imzalı istek yabancı sunucuya gitmesin.
    return { apiKey: d.apiKey, secretKey: d.secretKey, baseUrl: izinliTaban(d.baseUrl, IYZICO_TABAN) };
  }

  // HMAC-SHA256 Authorization header for iyzico v2
  function iyzicoAuth(creds: IyzicoCreds, randomStr: string, pkiStr: string): string {
    const msgToHash = creds.apiKey + randomStr + creds.secretKey + pkiStr;
    const hash = createHmac('sha256', creds.secretKey).update(msgToHash).digest('base64');
    return `IYZWS apiKey:${creds.apiKey}&hash:${hash}`;
  }

  // Serialize a JS object into iyzico's PKI string format
  function toPkiString(obj: Record<string, unknown>): string {
    return Object.entries(obj)
      .filter(([, v]) => v !== null && v !== undefined && v !== '')
      .map(([k, v]) => {
        if (Array.isArray(v)) {
          const inner = v.map(item =>
            typeof item === 'object' && item !== null
              ? `[${toPkiString(item as Record<string, unknown>)}]`
              : String(item)
          ).join(',');
          return `${k}=[${inner}]`;
        }
        if (typeof v === 'object') return `${k}=[${toPkiString(v as Record<string, unknown>)}]`;
        return `${k}=${v}`;
      })
      .join(',');
  }

  function randStr(len = 12): string {
    return Math.random().toString(36).slice(2, 2 + len).padEnd(len, '0');
  }


  // ── WhatsApp Business Cloud API ─────────────────────────────────────────────
  // Reads credentials from env vars or Firestore settings/whatsapp:
  //   phoneNumberId  — from Meta Developer Console
  //   accessToken    — System User Permanent Token
  //   templateName   — pre-approved message template (default: "order_status_update")
  //   templateLang   — BCP-47 code (default: "tr")

  type WACreds = { phoneNumberId: string; accessToken: string; templateName: string; templateLang: string };

  async function getWACreds(): Promise<WACreds | null> {
    const phoneNumberId = process.env.WA_PHONE_NUMBER_ID;
    const accessToken   = process.env.WA_ACCESS_TOKEN;
    if (phoneNumberId && accessToken) {
      return {
        phoneNumberId,
        accessToken,
        templateName: process.env.WA_TEMPLATE_NAME || 'order_status_update',
        templateLang: process.env.WA_TEMPLATE_LANG || 'tr',
      };
    }
    if (!adminDb) return null;
    const snap = await adminDb.collection('settings').doc('whatsapp').get();
    if (!snap.exists) return null;
    const d = snap.data() as Record<string, string>;
    if (!d.phoneNumberId || !d.accessToken) return null;
    return {
      phoneNumberId: d.phoneNumberId,
      accessToken:   d.accessToken,
      templateName:  d.templateName || 'order_status_update',
      templateLang:  d.templateLang || 'tr',
    };
  }

  // Send a WhatsApp template message
  async function sendWhatsApp(creds: WACreds, to: string, components: object[]): Promise<{ messageId?: string; error?: string }> {
    // Normalize phone: strip non-digits, ensure leading country code
    const phone = to.replace(/\D/g, '').replace(/^0/, '90');
    if (phone.length < 10) return { error: 'Geçersiz telefon numarası.' };

    const body = {
      messaging_product: 'whatsapp',
      to:                phone,
      type:              'template',
      template: {
        name:     creds.templateName,
        language: { code: creds.templateLang },
        components,
      },
    };

    const r = await fetch(`https://graph.facebook.com/v19.0/${creds.phoneNumberId}/messages`, {
      method:  'POST',
      headers: {
        'Authorization': `Bearer ${creds.accessToken}`,
        'Content-Type':  'application/json',
      },
      body:   JSON.stringify(body),
      signal: AbortSignal.timeout(10000),
    });
    const data = await r.json() as Record<string, unknown>;
    if (!r.ok) return { error: JSON.stringify(data) };
    const msgs = data.messages as Array<{ id?: string }> | undefined;
    return { messageId: msgs?.[0]?.id };
  }

  // GET /api/whatsapp/status — requireAuth + requireStaff (2026-10-02): durum uçları kimliksizdi — internetteki herkes saklı kimlik bilgisiyle dış çağrı tetikleyip ayar türevi bilgi alıyordu.
  app.get('/api/whatsapp/status', requireAuth, requireStaff, async (_req: Request, res: Response) => {
    const creds = await getWACreds();
    if (!creds) return res.json({ configured: false });
    // Verify the token by hitting the phone number endpoint
    try {
      const r = await fetch(`https://graph.facebook.com/v19.0/${creds.phoneNumberId}`, {
        headers: { 'Authorization': `Bearer ${creds.accessToken}` },
        signal:  AbortSignal.timeout(6000),
      });
      const d = await r.json() as Record<string, unknown>;
      res.json({ configured: true, connected: r.ok, displayPhoneNumber: d.display_phone_number, error: r.ok ? undefined : d.error });
    } catch (e) {
      res.json({ configured: true, connected: false, error: e instanceof Error ? e.message : String(e) });
    }
  });

  // POST /api/whatsapp/order-notification
  // Body: { orderId, status, phone, customerName, orderNo?, lang } — `orderNo` gövde tipinde kalır (istemci App.tsx hâlâ gönderiyor)
  // ama OKUNMAZ (aşağıdaki not).
  // Fire-and-forget safe — always 200 even if WA not configured (istemci App.tsx yanıtı durum koduna bakmadan `r.json()` ile okur,
  // yalnız `success`'te bildirim gösterir; ret de 200 + `success: false` döner).
  // requireStaff (2026-10-02, sipariş satır süzgeci): yalnız requireAuth'tu — dış rol (B2B / Bayi) /api/db süzgecini bu uçtan aşıyordu.
  // SİPARİŞ NUMARASI (2026-10-21, kullanıcı: «WhatsApp durum mesajında Mikro faturası siparişlerinin numarası hâlâ «MIKROFAT» —
  // tamamla»): uç siparişi OKUMUYORDU; numara istemcinin `orderNo`'su (App.tsx `shopifyOrderId` yollar — MF'de yok) ya da
  // `orderId.slice(0, 8).toUpperCase()` idi: MF kimliği `mikrofat__<cid>__…` olduğundan müşteri «MIKROFAT» görüyordu. Artık sipariş
  // okunur (server/gorulebilirSiparis — takip kodu alma ucu ve durum e-postasıyla AYNI işlev: kiracı + `siparisGorebilir`); yok /
  // yabancı kiracının / görünmez → ileti GİTMEZ, `{ success: false, error: 'Sipariş bulunamadı.' }`. Numara lib/takipKodu
  // `gorunenTakipNo` (e-postadaki «SİPARİŞ NO» ve takip sayfasıyla BİREBİR); görünen numarası yoksa '—' (kimlikten numara
  // türetilmez). `orderId` ZORUNLU (istemcinin tek çağrısı her zaman verir — `handleUpdateOrderStatus(orderId: string)`).
  // Uç artık siparişi okuduğu için kapısı durum e-postasıyla eşit: `orders` okuma kuralı (çağıran durum güncellemesi `orders`
  // yazma ister — o rollerin hepsi okur).
  app.post('/api/whatsapp/order-notification', requireAuth, requireMfaVerified, requireStaff, requireCollectionAccess('orders', 'read'), async (req: Request, res: Response) => {
    const creds = await getWACreds();
    if (!creds) return res.json({ success: false, notConfigured: true });

    const { orderId, status, phone, customerName, lang = 'tr' } = req.body as {
      orderId?: string; status: string; phone: string; customerName?: string; orderNo?: string; lang?: string;
    };
    if (!phone || !status) return res.json({ success: false, error: 'phone ve status zorunludur.' });
    if (typeof orderId !== 'string' || orderId.trim() === '') return res.json({ success: false, error: 'orderId zorunludur.' });
    const uid = reqActor(req).uid;
    const cid = await reqCompanyId(req);
    const siparis = await gorulebilirSiparisOku(adminDbZorunlu(), await getUserRole(uid), { uid, cid }, orderId);   // kiracı + siparisGorebilir (tek kalıp)
    if (!siparis) return res.json({ success: false, error: 'Sipariş bulunamadı.' });

    const statusLabels: Record<string, { tr: string; en: string }> = {
      Pending:    { tr: 'Sipariş Alındı',    en: 'Order Received'  },
      Processing: { tr: 'Hazırlanıyor',       en: 'Processing'      },
      Shipped:    { tr: 'Kargoya Verildi',    en: 'Shipped'         },
      Delivered:  { tr: 'Teslim Edildi',      en: 'Delivered'       },
      Cancelled:  { tr: 'İptal Edildi',       en: 'Cancelled'       },
    };
    const statusLabel = (statusLabels[status]?.[lang as 'tr' | 'en']) ?? status;
    const no = gorunenTakipNo(siparis) ?? '—';

    const components = [{
      type:       'body',
      parameters: [
        { type: 'text', text: no },
        { type: 'text', text: statusLabel },
        { type: 'text', text: customerName ?? '' },
      ],
    }];

    try {
      const result = await sendWhatsApp(creds, phone, components);
      if (adminDb) {
        await adminDb.collection('waMessageLog').add({
          companyId: cid,
          to: phone, orderId, orderNo: no, status,
          messageId:  result.messageId ?? null,
          error:      result.error ?? null,
          sentAt:     pgServerTimestamp(),
        });
      }
      if (!result.error) await writeAuditLog(reqActor(req), 'WhatsApp Sipariş Bildirimi', `${phone} — sipariş durumu: ${status}`);
      res.json({ success: !result.error, messageId: result.messageId, error: result.error });
    } catch (e) {
      res.status(500).json({ success: false, error: e instanceof Error ? e.message : String(e) });
    }
  });

  // ── Gemini AI Proxy — key never leaves the server ────────────────────────
  // Öncelik (2026-07-20'de TERS ÇEVRİLDİ): Firestore settings/aiConfig (UI) →
  // GEMINI_API_KEY env → Vertex AI. Neden: env anahtarının projesi bayatlayınca
  // (free-tier kotası 0'a çekildi) kullanıcı UI'dan yeni anahtar girip RDP'siz
  // düzeltemiyordu — env, UI anahtarını gölgeliyordu. Artık UI kazanır.
  const PLACEHOLDERS_GEMINI = ['your_gemini_api_key_here', ''];
  const geminiApiKeyEnv = process.env.GEMINI_API_KEY ?? '';
  let geminiClient: GoogleGenAI | null = null;

  // Varsayılan model: 'latest' alias'ı — Google eski modelleri emekliye ayırınca
  // (2026-07: gemini-2.0-flash free-tier kotası 0'a çekildi → tüm AI çağrıları
  // 429) alias otomatik güncel modele kayar. Override: env GEMINI_MODEL veya
  // settings/aiConfig.geminiModel.
  const DEFAULT_GEMINI_MODEL = process.env.GEMINI_MODEL || 'gemini-flash-latest';
  // MODEL SUNUCUDA (2026-10-17, iç rol daraltma Y1 / K2): istekteki `model` artık HİÇ okunmaz — parametre kaldırıldı, gövdeden
  // model geçiren çağrı derlenmez. Eskiden gövdedeki ad (emekli 1.x / 2.0 dışında) olduğu gibi kullanılıyordu: her iç rol ücretli
  // en pahalı modeli seçerek firmanın kotasını harcayabiliyordu. İstemcide `model` geçiren çağıran yoktu (ölçüldü). Emekli model
  // süzgeci (eski istemci paketinden gelen ad) bu yüzden gereksizleşti ve kalktı. Çözüm sırası DEĞİŞMEDİ:
  // `settings/aiConfig.geminiModel` → `GEMINI_MODEL` → `gemini-flash-latest`. Bir özellik gerçekten başka model isterse
  // sunucuda adlandırılmış izin listesi (özellik adı → model) yazılır; istemci yalnız özellik adını gönderir.
  const resolveGeminiModel = (): string => geminiKeyCache?.model || DEFAULT_GEMINI_MODEL;

  // Sunucunun anahtarı hangi kaynaktan aldığını (firestore/env/vertex) raporlar.
  const geminiKeySource = (): 'env' | 'vertex' | 'firestore' | 'none' => {
    if (geminiKeyCache?.key) return 'firestore';
    if (geminiApiKeyEnv && !PLACEHOLDERS_GEMINI.includes(geminiApiKeyEnv)) return 'env';
    if (process.env.GOOGLE_APPLICATION_CREDENTIALS) return 'vertex';
    return 'none';
  };

  async function resolveGeminiClient(): Promise<GoogleGenAI | null> {
    // Deneme kipi: ayar okunmadan, üç anahtar dalından ÖNCE. Bulut kimlikli yol `fetch` sarmalıyla kapanmaz; kapı burasıdır.
    if (denemeMi()) return null;
    // 1. UI'dan kaydedilen anahtar ÖNCELİKLİ (settings/aiConfig; 5 dk cache,
    //    kayıt anında invalidateGeminiKeyCache ile tazelenir).
    if (adminDb) {
      const now = Date.now();
      if (!geminiKeyCache || now - geminiKeyCache.ts > 5 * 60 * 1000) {
        try {
          const snap = await adminDb.collection('settings').doc('aiConfig').get();
          geminiKeyCache = {
            key: (snap.data()?.geminiApiKey as string) ?? '',
            model: (snap.data()?.geminiModel as string) ?? '',
            ts: now,
          };
          if (geminiKeyCache.key) console.log('Gemini client: Firestore key mode ✓');
        } catch { geminiKeyCache = { key: '', model: '', ts: now }; }
      }
      if (geminiKeyCache?.key) return new GoogleGenAI({ apiKey: geminiKeyCache.key });
    }
    // 2. Env
    if (geminiApiKeyEnv && !PLACEHOLDERS_GEMINI.includes(geminiApiKeyEnv)) {
      return geminiClient ?? (geminiClient = new GoogleGenAI({ apiKey: geminiApiKeyEnv }));
    }
    // 3. Vertex AI
    if (process.env.GOOGLE_APPLICATION_CREDENTIALS) {
      return geminiClient ?? (geminiClient = new GoogleGenAI({ vertexai: true, project: PROJECT_ID, location: 'us-central1' }));
    }
    return null;
  }

  if (geminiApiKeyEnv && !PLACEHOLDERS_GEMINI.includes(geminiApiKeyEnv)) {
    geminiClient = new GoogleGenAI({ apiKey: geminiApiKeyEnv });
    console.log('Gemini client: env anahtarı mevcut (yedek — UI/settings anahtarı önceliklidir) ✓');
  } else if (process.env.GOOGLE_APPLICATION_CREDENTIALS) {
    try {
      geminiClient = new GoogleGenAI({ vertexai: true, project: PROJECT_ID, location: 'us-central1' });
      console.log('Gemini client: Vertex AI mode (service account) ✓');
    } catch (e) {
      console.warn('Gemini Vertex AI init failed:', (e as Error).message);
    }
  } else {
    console.log('Gemini: no env key — will read from Firestore settings/aiConfig on first request');
  }

  /**
   * GET /api/ai/status — hangi kaynaktan anahtar kullanılıyor (env/vertex/firestore/none).
   * Canlı API çağrısı YOK (bedelsiz). UI'da "hangi anahtar geçerli" göstermek için.
   * Önemli: env veya vertex varsa, UI'dan (settings/aiConfig) kaydedilen anahtar
   * GÖLGELENİR (kullanılmaz) — bu uç bunu açığa çıkarır.
   */
  // Hata mesajından anahtar-benzeri materyali temizle (Google GenAI hataları bazen
  // ?key=AIza... içerir). requireAdmin ile birlikte savunma-derinliği.
  const safeAiError = (msg: string) => msg
    .replace(/AIza[0-9A-Za-z_\-]{10,}/g, 'AIza***')
    .replace(/key=[^&\s"']+/gi, 'key=***');


  // ── Stripe Payment Integration ───────────────────────────────────────────
  const stripeClient = process.env.STRIPE_SECRET_KEY
    ? new Stripe(process.env.STRIPE_SECRET_KEY, { apiVersion: '2026-04-22.dahlia' })
    : null;


  // ── Health & Stats endpoints (all modes) ──────────────────────────────────

  // GET /api/health — liveness probe + integration status (no key values disclosed)
  app.get('/api/health', async (_req: Request, res: Response) => {
    const timeout = <T>(p: Promise<T>, ms: number, fallback: T): Promise<T> =>
      Promise.race([p, new Promise<T>(r => setTimeout(() => r(fallback), ms))]);

    // ── Veritabanı: hafif okuma, 4 s timeout (adminDb = PostgreSQL shim) ────
    let firebaseOk = !!adminDb; // assume ok if init'd; read confirms connectivity
    if (adminDb) {
      firebaseOk = await timeout(
        adminDb.collection('settings').doc('__health__').get().then(() => true).catch(() => true),
        4000, false
      );
    }
    // ── PostgreSQL: docs tablosundan GERÇEK okuma — 'SELECT 1' ping'i tablo
    //    izni koptuğunda da (permission denied for table docs vakası) yeşil
    //    kalıyordu; bu sorgu uygulamanın fiilen veri okuyabildiğini kanıtlar. ──
    const postgresOk = pgPool
      ? await timeout(pgPool.query('SELECT 1 FROM docs LIMIT 1').then(() => true).catch(() => false), 4000, false)
      : false;

    // ── E-posta ──────────────────────────────────────────────────────────────
    // Yalnız yapılandırma ve kip (dış çağrı yok, değer / adres dönmez). Teslimin kendisi bekçinin `uyari_hatti`
    // kontrolünde sınanır (26.12.2026: Resend kaldırıldı).
    const posta = postaYapilandirmasi();

    // ── WhatsApp ─────────────────────────────────────────────────────────────
    const whatsappOk =
      !!(process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN) ||
      !!process.env.WHATSAPP_360DIALOG_API_KEY;

    // ── İyzico: env var OR Firestore settings/iyzico ─────────────────────────
    let iyzicoOk = !!(process.env.IYZICO_API_KEY && process.env.IYZICO_SECRET_KEY);
    if (!iyzicoOk && adminDb) {
      iyzicoOk = await timeout(
        adminDb.collection('settings').doc('iyzico').get()
          .then(s => { const d = s.data(); return !!(d?.apiKey && d?.secretKey); }).catch(() => false),
        2000, false
      );
    }

    res.json({
      status: 'ok',
      timestamp: new Date().toISOString(),
      uptime: Math.floor(process.uptime()),
      env: process.env.NODE_ENV ?? 'development',
      kip: calismaKipi(),
      firebase: firebaseOk,
      postgres: postgresOk,
      posta: posta.tamam,
      postaKipi: posta.kip,
      whatsapp: whatsappOk,
      iyzico: iyzicoOk,
    });
  });

  // GET /api/admin/stats — Firestore collection doc counts (admin only)
  app.get('/api/admin/stats', requireAuth, requireAdmin, async (_req: Request, res: Response) => {
    if (!adminDb) return res.status(503).json({ error: 'Firebase Admin unavailable.' });
    const COLLECTIONS = [
      'inventory', 'orders', 'leads', 'shipments', 'purchaseOrders',
      'quotations', 'payments', 'notifications', 'auditLog',
      'inventoryMovements', 'priceLists', 'bom',
    ];
    try {
      const counts: Record<string, number> = {};
      await Promise.all(
        COLLECTIONS.map(async col => {
          const snap = await adminDb!.collection(col).count().get();
          counts[col] = snap.data().count;
        })
      );
      return res.json({ counts, timestamp: new Date().toISOString() });
    } catch (err) {
      return res.status(500).json({ error: String(err) });
    }
  });

  // ─────────────────────────────────────────────────────────────────────────────
  // SÜPER-ADMIN (SaaS operatörü) — kiracı firma yönetimi
  // ─────────────────────────────────────────────────────────────────────────────

  // Plan fiyatları (TRY) — src/types/subscription.ts PLANS ile elle senkron.
  const PLAN_PRICES_TRY: Record<string, { monthly: number; yearly: number }> = {
    starter:      { monthly: 999,  yearly: 9990 },
    professional: { monthly: 2499, yearly: 24990 },
    business:     { monthly: 4999, yearly: 49990 },
    enterprise:   { monthly: 0,    yearly: 0 },
    free:         { monthly: 0,    yearly: 0 },
  };

  // Super-admin rota grubu (10 uc) src/server/routes/superadminRoutes.ts'te.
  // KONUM: blogun ORIJINAL yeri. Cagri yukari alinirsa PLAN_PRICES_TRY
  // HENUZ TANIMLI OLMAZ (tsc yakaladi) ve ara katman sirasi da
  // bozulur - mikroRoutes'ta tam bu hata canliyi kirmisti.
  superadminRoutes(app, {
    getAdminDb: adminDbZorunlu, pgServerTimestamp, reqActor, writeAuditLog,
    getPgPool: () => pgPool,
    requireAuth, requireSuperAdmin, requireMfaVerified, isSuperAdmin,
    sendEmail, iyzicoAuth, PLAN_PRICES_TRY,
    getIyzicoCreds, randStr, toPkiString,
    getCompanyStatus, companyStatusCache, APP_ROLES, escapeHtml, isValidEmail,
  });

  // KONUM: superadminRoutes ile AYNI nokta - ara katmanlardan (express.json,
  // limitler) SONRA ve tum kapanis degiskenleri kapsamda. Bu konum
  // kanitlanmis: yukari alinirsa hem app.use zinciri hem degisken kapsami
  // bozuluyor (mikroRoutes'ta tam bu hata canliyi kirmisti).
  trackingRoutes(app, {
    requireAuth, requireMfaVerified,
  });

  // Mağaza taleplerinin ERP kökenindeki uçları (dilim 2a): «ERP ile bağlan» yetki kodu + aşama / kalem teslim / elle bildirim;
  // (dilim 2b) elle talep + içerik düzenleme + yumuşak silme / geri alma + revize bildirimini yeniden gönderme.
  // KONUM: öbür rota modülleriyle AYNI nokta — genel gövde ayrıştırıcıdan ve `app.use('/api', apiLimiter)`'dan SONRA (öne
  // alınırsa bütün POST'lar gövdesiz kalır). `dbLimiter` bu yüzden `if (pgPool) {` bloğunun DIŞINDA tanımlı. Kod deposu ve kullanıcı
  // okuyucu panel zinciriyle (`magazaPanelZinciri`, yukarıda) AYNI örneklerdir; `panelDonus` panel yapılandırılmamışsa `null`.
  // `belirtecIptalDenetle`: Firebase belirtecinin İPTAL denetimli doğrulaması (ağ çağrısı) — YALNIZ yetki kodu ucunda,
  // sınırlayıcıdan sonra çağrılır; `requireAuth` yerel doğrulamada kalır (inceleme 2026-10-10; ayrıntı modül başlığında).
  // `revizeBildirimiIste`: revize bildiriminin AYRI kuyruğunun isteyicisi (modül düzeyinde, kendi «hazır» bayrağıyla kurulur).
  // Müşteri / bayi ekranı köprüsü (2026-10-21): bayi kod deposu (AYRI), bağ okuyucu ve ORTAK iptal çifti açıkça verilir; `bayiDonus`
  // bayi yapılandırılmamışsa (dönüş adresi ya da iki anahtardan biri yok) `null`.
  magazaErpRoutes(app, {
    requireAuth, requireMfaVerified, dbLimiter, magazaYetkiKoduLimiter, magazaIcerikLimiter,
    belirtecIptalDenetle: (belirtec) => getAuth().verifyIdToken(belirtec, true),
    panelKullanicisi: magazaPanelKullanici.panelKullanicisi, kodDeposu: magazaPanelKodDeposu,
    getPgPool: () => pgPool, broadcastDocChange, writeAuditLog, bildirimIste: magazaBildirimIste, revizeBildirimiIste: magazaRevizeBildirimIste,
    smtpYapilandirmasi: () => smtpYapilandirmasi(), serverTenantId,
    panelDonus: magazaPanelAnahtari === null ? null : magazaPanelDonusTabani,
    iptal: magazaPanelIptal, magazaBayiYetkiKoduLimiter, magazaBayiHesapLimiter,
    bayiKodDeposu: magazaBayiKodDeposu, musteriHesabi: musteriHesapOkuyucu.musteriHesabi,
    bayiDonus: magazaBayiAnahtari === null || magazaBayiKimlikAnahtari === null ? null : magazaBayiDonusTabani,
  });

  opsRoutes(app, {
    getPgPool: () => pgPool,   // bakım kilidi / yazıcı kaydı / ops yayını (bakimKilidi.ts, opsRoutes)
    getAdminDb: adminDbZorunlu, requireAuth, requireMfaVerified, requireSuperAdmin, serverTenantId,
    dinlemeBilgisi: () => dinlemeBilgisi,
  });

  // Stok kodu göçü (şartname «Mikro bağlantı D»): KURU KOŞU (D1, salt okuma) + UYGULAMA / GERİ ALMA / PASİF LİSTE (D4 / D5).
  // Her biri ops jetonlu + Yönetici ucu, tek gövde. Denetim satırı ve açık istemci yayını server.ts'ten (ham SQL yazımı).
  stokKodGocuRoutes(app, {
    getPgPool: () => pgPool, requireAuth, requireMfaVerified, getUserRole, isSuperAdmin, reqCompanyId, mikroIdCozucuIds,
    writeAuditLog, broadcastDocChange, reqActor,
  });

  // Banka hareketleri ekstreden: içe aktarma (tek PG işlemi, yinelenebilir) + yükleme partisini geri alma.
  bankaEkstreRoutes(app, {
    getPgPool: () => pgPool, requireAuth, requireMfaVerified, requireCollectionAccess, reqCompanyId, reqActor, sahipliDoc,
    writeAuditLog, broadcastDocChange,
  });

  // Tahsilat makbuzu (basım bilgisi, önizleme, verme) ve makbuz ekleri. KONUM: express.json + apiLimiter'dan SONRA.
  tahsilatMakbuzuRoutes(app, {
    getAdminDb: adminDbZorunlu, getPgPool: () => pgPool, requireAuth, requireMfaVerified, requireCollectionAccess, getUserRole,
    reqCompanyId, reqActor, serverTenantId, writeAuditLog, broadcastDocChange,
  });
  makbuzEkleriRoutes(app, {
    getAdminDb: adminDbZorunlu, requireAuth, requireMfaVerified, getUserRole, isSuperAdmin, reqCompanyId,
  });

  // Onay talepleri (Onay Yönetimi C1a): `POST /api/onay/talep`, `POST /api/onay/:id/karar`, `GET /api/onay/talepler`.
  // Satın alma siparişi (C2): `POST /api/satin-alma/siparis`, `…/:id`, `…/:id/durum` (sipariş onay talebiyle birlikte doğar).
  // KONUM: express.json + apiLimiter'dan SONRA. Ayrıntı: routes/onayRoutes.ts.
  onayRoutes(app, {
    getPgPool: () => pgPool, requireAuth, requireMfaVerified, requireStaff, requireCollectionAccess, getUserRole, reqCompanyId, reqActor,
    writeAuditLog, broadcastDocChange, genDocId,
  });

  // Aynı VKN'li Mikro carileri ÖLÇÜSÜ (şartname «Mikro bağlantı B» B3-a; SALT OKUMA, ops jetonu): `GET /api/ops/cari-kod-tani`.
  cariKodTaniRoutes(app, { getPgPool: () => pgPool });

  // Tarayıcı hata bildirimi (YY-1.1): `POST /api/istemci-hatasi` (tek yazan) + `GET /api/istemci-hatalari` (Yönetici kartı).
  // Sınırlayıcı ve 16 KB ayrıştırıcı YUKARIDA (genel `apiLimiter`'dan önce) bağlı; burada yalnız rotalar. Ayrıntı: routes/istemciHatasiRoutes.ts.
  istemciHatasiRoutes(app, {
    getPgPool: () => pgPool, requireAuth, requireMfaVerified, getUserRole, reqCompanyId, genDocId,
  });

  // Cerezsiz trafik sayaci - /api/hit (kimliksiz, kendi hiz limitiyle) +
  // /api/trafik/ozet (super-admin). Ayrinti: trafikRoutes.ts basligi.
  trafikRoutes(app, {
    getAdminDb: adminDbZorunlu, requireAuth, requireSuperAdmin,
    hitLimiter: rateLimit({
      // IP başına 120 / dk (eskiden 30): kova artık gerçekten IP başına — bir ofisin bütün sayfa geçişleri tek kovada (sayaç kimlik
      // taşıyamaz). 30, on kişilik ofiste dakikada üçer geçişle doluyordu; aşan istek yalnız sayım kaybıdır ama boşuna kaybetmeyelim.
      windowMs: 60 * 1000, max: 120, standardHeaders: true, legacyHeaders: false,
      // IP yalniz bellek ici limit anahtari - diske yazilmaz (KVKK notu
      // trafikRoutes.ts basliginda).
      keyGenerator: yalnizIpAnahtari,
      message: { error: 'Too many hits' },
    }),
    pgServerTimestamp,
  });

  // ⚠ Shopify ve Stripe webhook'lari `req.rawBody` ile HMAC/imza dogrular.
  // rawBody `app.use(express.json({ verify }))` tarafindan yakalanir; bu
  // cagrilar ondan SONRA kayitli oldugu icin imza calisir. Yukari alinirsa
  // rawBody undefined olur ve TUM webhook'lar sessizce 401 doner.
  kanalRoutes(app, {
    getAdminDb: adminDbZorunlu, getBoss: () => boss,
    requireAuth, requireMfaVerified, requireStaff, requireCollectionAccess, reqActor, reqCompanyId, writeAuditLog, pgServerTimestamp,
    getTrendyolCreds, getHepsiburadaCreds, getAmazonCreds,
  });

  // Çevrim içi mağaza (Shopify) bağlantısı + webhook. Gövde ayrıştırıcısı ve ham gövde yakalama YUKARIDA kayıtlı olmalı
  // (bu çağrı ondan SONRA — `app.use` yalnız kendinden sonra kaydedilen rotalara uygulanır).
  shopifyRoutes(app, {
    getAdminDb: adminDbZorunlu, getBoss: () => boss,
    requireAuth, requireMfaVerified, requireStaff, requireCollectionAccess,
    getUserRole, isSuperAdmin, reqActor, reqCompanyId, writeAuditLog, pgServerTimestamp,
  });

  paymentRoutes(app, {
    getAdminDb: adminDbZorunlu, getBoss: () => boss, getStripeClient: () => denemeMi() ? null : stripeClient,
    requireAuth, requireMfaVerified, requireStaff, paymentLimiter,
    reqActor, reqCompanyId, writeAuditLog, pgServerTimestamp,
    processStripeWebhook, getIyzicoCreds, iyzicoAuth, toPkiString, randStr,
    STRIPE_PLAN_PRICES,
  });

  epostaRoutes(app, {
    getAdminDb: adminDbZorunlu, requireAuth, requireMfaVerified, requireAdmin, requireStaff,
    // Sipariş durum e-postasının takip bağlantısı (2026-10-19, TF): `orders` okuma kapısı + takip kodu havuzu (server/takipKodu).
    requireCollectionAccess, getPgPool: () => pgPool,
    authLimiter, reqActor, reqCompanyId, writeAuditLog, pgServerTimestamp, validate,
    sendEmail,
    // «Yönetici rolüne yalnız Yönetici dokunur» (D11) ve iki adımlı doğrulama sıfırlama ucu (D10) — ayrıntı modülde.
    getUserRole, isSuperAdmin, mfaSifirla: mfaKaydiniSil,
    authYonetimi: {
      // Deneme kipinde ikinci kat (birinci kat uçlardadır): kimlik deposuna yazan çağrı kipi ÇAĞRI anında okur.
      createUser: (d) => denemeMi() ? Promise.reject(new DenemeKipiHatasi()) : getAuth().createUser(d),
      deleteUser: (uid) => denemeMi() ? Promise.reject(new DenemeKipiHatasi()) : getAuth().deleteUser(uid),
      generatePasswordResetLink: (email) => denemeMi() ? Promise.reject(new DenemeKipiHatasi()) : getAuth().generatePasswordResetLink(email),
    },
    // Müşteri hesabı (2026-10-21, H8): dış rol hesabı cari bağıyla açılır; silinirken önce erişim kapanır (ortak iptal örneği).
    iptal: magazaPanelIptal,
  });

  // Müşteri / bayi hesabının cari bağı — YALNIZ Yönetici (2026-10-21, şartname «müşteri siparişlerim» H9; ayrıntı modülde).
  // KONUM: öbür rota modülleriyle AYNI nokta (genel gövde ayrıştırıcıdan SONRA). İptal çifti ve Firebase yenileme iptali ORTAK.
  musteriHesapRoutes(app, {
    getAdminDb: adminDbZorunlu, getPgPool: () => pgPool, authLimiter, requireAuth, requireMfaVerified,
    getUserRole, isSuperAdmin, reqActor, reqCompanyId, writeAuditLog,
    iptal: magazaPanelIptal, firebaseYenilemeIptal,
  });

  reportsRoutes(app, {
    getAdminDb: adminDbZorunlu, requireAuth, requireMfaVerified, requireStaff, getUserCompanyId, loadCompanyDocs, requireCollectionAccess,
  });

  // Firma kimliği (`GET /api/firma-kimligi`): Şirket Bilgileri formunun okuduğu kapalı alan listesi.
  firmaKimligiRoutes(app, {
    getAdminDb: adminDbZorunlu, requireAuth, requireMfaVerified, requireCollectionAccess, getUserCompanyId, serverTenantId,
  });

  // KONUM: digerleriyle AYNI nokta - express.json + apiLimiter'dan SONRA.
  erpRoutes(app, {
    getPgPool: () => pgPool,   // bakım kilidi / yazıcı kaydı / ops yayını (bakimKilidi.ts, opsRoutes)
    getAdminDb: adminDbZorunlu, requireAuth, requireMfaVerified, requireAdmin, requireStaff, requireCollectionAccess,
    reqActor, reqCompanyId, writeAuditLog, writeSyncLog, pgServerTimestamp, tenantSnap,
    getParasutCreds, getParasutToken, parasutGetAll,
    getLogoCreds, getSAPSession, getSAPCredsFromFirestore,
  });

  aiRoutes(app, {
    requireAuth, requireMfaVerified, requireAdmin, requireStaff, validate,
    resolveGeminiClient, resolveGeminiModel, safeAiError, geminiKeySource,
    // Modul, server.ts'teki `let aiHealthProbe`a YAZAR (bekci onu okuyor).
    setAiHealthProbe: (fn) => { aiHealthProbe = fn; },
  });

  // Claude ticaret ajanları (commerce-agents blueprint uyarlaması, 2026-09-01).
  // ANTHROPIC_API_KEY yoksa uçlar 503 döner — otomatik harcama yok.
  ticaretAjaniRoutes(app, {
    requireAuth, requireMfaVerified, requireCollectionAccess, reqCompanyId, reqActor, writeAuditLog,
    loadCompanyDocs, getPgPool: () => pgPool,
    resolveGeminiClient, resolveGeminiModel,
  });

  dynamicsRoutes(app, {
    getPgPool: () => pgPool,   // bakım kilidi / yazıcı kaydı / ops yayını (bakimKilidi.ts, opsRoutes)
    getAdminDb: adminDbZorunlu, requireAuth, requireMfaVerified, requireAdmin, requireStaff, reqActor, reqCompanyId,
    writeAuditLog, pgServerTimestamp, tenantSnap,
    getDynamicsToken, dynamicsGetAll, getDynamicsBase, getDynamicsCredsFromFirestore,
  });


  // ─────────────────────────────────────────────────────────────────────────────
  // PAZARYERİ FİYAT İSTİHBARATI — Trendyol + Amazon SP-API (env-gated, ERP deseni)
  // Rakip fiyatları çeker; pricingEngine (client) fiyatlandırma önerisi üretir.
  // Creds yoksa { configured:false } döner; client manuel fiyat girişine düşer.
  // ─────────────────────────────────────────────────────────────────────────────
  // getTrendyolCreds yukarıda zaten tanımlı (Trendyol Seller API) — tekrar kullanılır.
  type AmazonCreds = { clientId: string; clientSecret: string; refreshToken: string; marketplaceId: string; region: string };
  async function getAmazonCreds(): Promise<AmazonCreds | null> {
    const clientId = process.env.AMAZON_SP_CLIENT_ID, clientSecret = process.env.AMAZON_SP_CLIENT_SECRET, refreshToken = process.env.AMAZON_SP_REFRESH_TOKEN;
    const marketplaceId = process.env.AMAZON_SP_MARKETPLACE_ID || 'A33AVAJ2PDY3EV'; // Amazon TR
    const region = process.env.AMAZON_SP_REGION || 'eu';
    if (clientId && clientSecret && refreshToken) return { clientId, clientSecret, refreshToken, marketplaceId, region };
    if (!adminDb) return null;
    const snap = await adminDb.collection('settings').doc('amazon').get();
    if (!snap.exists) return null;
    const d = snap.data() as Record<string, string>;
    if (!d.clientId || !d.clientSecret || !d.refreshToken) return null;
    return { clientId: d.clientId, clientSecret: d.clientSecret, refreshToken: d.refreshToken, marketplaceId: d.marketplaceId || marketplaceId, region: d.region || region };
  }


  // ─────────────────────────────────────────────────────────────────────────────
  // ERP PLUGIN ROUTES
  // Each ERP follows the same contract:
  //   GET  /api/{erpId}/status          → { configured, connected, error? }
  //   POST /api/{erpId}/import/stok     → ErpImportResult
  //   POST /api/{erpId}/import/cari     → ErpImportResult
  //   POST /api/{erpId}/export/siparis  { orderId } → { success, {erpId}OrderNo }
  //   POST /api/{erpId}/export/fatura   { orderId } → { success, {erpId}InvoiceNo }
  //
  // Status: stubs return notImplemented=true until real API adapters are built.
  // Credentials live in server env vars — never sent to browser.
  // ─────────────────────────────────────────────────────────────────────────────

  // ── Logo Tiger / Go / Start ──────────────────────────────────────────────────
  // Docs: https://developer.logo.com.tr
  // Auth: API Key header (X-Logo-ApiKey) + LOGO_FIRM_NO in request body
  // Base: LOGO_API_URL env var (self-hosted or Logo cloud)

  type LogoCreds = { apiUrl: string; apiKey: string; firmNo: string };
  async function getLogoCreds(): Promise<LogoCreds | null> {
    if (process.env.LOGO_API_URL && process.env.LOGO_API_KEY && process.env.LOGO_FIRM_NO)
      return { apiUrl: process.env.LOGO_API_URL, apiKey: process.env.LOGO_API_KEY, firmNo: process.env.LOGO_FIRM_NO };
    if (!adminDb) return null;
    const snap = await adminDb.collection('settings').doc('logo').get();
    if (!snap.exists) return null;
    const d = snap.data() as Record<string, string>;
    if (!d.logoApiUrl && !d.apiUrl) return null;
    return { apiUrl: d.logoApiUrl || d.apiUrl || '', apiKey: d.logoApiKey || d.apiKey || '', firmNo: d.logoFirmNo || d.firmNo || '1' };
  }


  // ── Microsoft Dynamics 365 Business Central ──────────────────────────────────
  // Docs: https://learn.microsoft.com/en-us/dynamics365/business-central/dev-itpro/api-reference/v2.0/
  // Auth: Azure AD OAuth2 client_credentials → Bearer token
  // Base: https://api.businesscentral.dynamics.com/v2.0/{DYNAMICS_TENANT_ID}/{DYNAMICS_ENVIRONMENT}/api/v2.0/companies({DYNAMICS_COMPANY_ID})/

  const DYNAMICS_TOKEN_CACHE: { token?: string; expiresAt?: number } = {};

  type DynamicsCreds = { tenantId: string; clientId: string; clientSecret: string; companyId: string; environment: string };
  async function getDynamicsCredsFromFirestore(): Promise<DynamicsCreds | null> {
    if (!adminDb) return null;
    const snap = await adminDb.collection('settings').doc('dynamics365').get();
    if (!snap.exists) return null;
    const d = snap.data() as Record<string, string>;
    if (!d.dynamicsTenantId && !d.tenantId) return null;
    return {
      tenantId:     d.dynamicsTenantId || d.tenantId || '',
      clientId:     d.dynamicsClientId || d.clientId || '',
      clientSecret: d.dynamicsClientSecret || d.clientSecret || '',
      companyId:    d.dynamicsCompanyId || d.companyId || '',
      environment:  d.dynamicsEnvironment || d.environment || 'production',
    };
  }

  async function getDynamicsToken(): Promise<string | null> {
    const now = Date.now();
    if (DYNAMICS_TOKEN_CACHE.token && DYNAMICS_TOKEN_CACHE.expiresAt && now < DYNAMICS_TOKEN_CACHE.expiresAt - 60_000) {
      return DYNAMICS_TOKEN_CACHE.token;
    }
    let tenantId = process.env.DYNAMICS_TENANT_ID ?? '';
    let clientId = process.env.DYNAMICS_CLIENT_ID ?? '';
    let clientSecret = process.env.DYNAMICS_CLIENT_SECRET ?? '';
    if (!(tenantId && clientId && clientSecret)) {
      const fsCreds = await getDynamicsCredsFromFirestore();
      if (!fsCreds) return null;
      tenantId = fsCreds.tenantId; clientId = fsCreds.clientId; clientSecret = fsCreds.clientSecret;
    }
    if (!(tenantId && clientId && clientSecret)) return null;
    const url = `https://login.microsoftonline.com/${tenantId}/oauth2/v2.0/token`;
    const body = new URLSearchParams({
      grant_type:    'client_credentials',
      client_id:     clientId,
      client_secret: clientSecret,
      scope:         'https://api.businesscentral.dynamics.com/.default',
    });
    const r = await fetch(url, { method: 'POST', body, headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
    if (!r.ok) return null;
    const d = await r.json() as { access_token: string; expires_in: number };
    DYNAMICS_TOKEN_CACHE.token     = d.access_token;
    DYNAMICS_TOKEN_CACHE.expiresAt = now + d.expires_in * 1000;
    return d.access_token;
  }

  function getDynamicsBase(): string {
    const env = process.env.DYNAMICS_ENVIRONMENT ?? 'production';
    return `https://api.businesscentral.dynamics.com/v2.0/${process.env.DYNAMICS_TENANT_ID}/${env}/api/v2.0/companies(${process.env.DYNAMICS_COMPANY_ID})`;
  }

  // BC OData: sayfa sayfa çek (@odata.nextLink izle). 30sn timeout global fetch
  // sarmalayıcıda var; sayfa döngüsü 200 ile sınırlı (güvenlik freni).
  async function dynamicsGetAll(token: string, entity: string): Promise<Record<string, unknown>[]> {
    const out: Record<string, unknown>[] = [];
    let url: string | null = `${getDynamicsBase()}/${entity}?$top=1000`;
    let pages = 0;
    while (url && pages < 200) {
      const r: globalThis.Response = await fetch(url, { headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' } });
      if (!r.ok) throw new Error(`Dynamics ${entity} HTTP ${r.status}`);
      const pd = await r.json() as { value?: Record<string, unknown>[]; '@odata.nextLink'?: string };
      if (Array.isArray(pd.value)) out.push(...pd.value);
      const next = pd['@odata.nextLink'] ?? null;
      // Bearer token'ı yalnız Microsoft BC host'una gönder — yanıttan gelen
      // nextLink başka bir host'a işaret ederse token sızmasın (SSRF savunması).
      if (next && !next.startsWith('https://api.businesscentral.dynamics.com/')) {
        throw new Error('Dynamics nextLink beklenmeyen host — sayfalama durduruldu');
      }
      url = next;
      pages++;
    }
    return out;
  }


  // ── SAP Business One (Service Layer) ─────────────────────────────────────────
  // Docs: https://help.sap.com/docs/SAP_BUSINESS_ONE/b1
  // Auth: POST /b1s/v1/Login { UserName, Password, CompanyDB } → Set-Cookie: B1SESSION
  // The session has a 5-minute idle timeout; server renews it automatically.

  // `anahtar`: oturumun HANGİ adres + kimlikle alındığı (özet). Adres / kullanıcı / parola değişince eski sunucunun oturum
  // çerezi yeni adrese gönderilmesin ve 'bağlı' yanlış çıkmasın (2026-10-02 incelemesi).
  const SAP_SESSION: { sessionId?: string; lastUsed?: number; anahtar?: string } = {};

  type SAPCreds = { serviceLayerUrl: string; username: string; password: string; companyDb: string };
  async function getSAPCredsFromFirestore(): Promise<SAPCreds | null> {
    if (!adminDb) return null;
    const snap = await adminDb.collection('settings').doc('sap').get();
    if (!snap.exists) return null;
    const d = snap.data() as Record<string, string>;
    if (!d.sapServiceLayerUrl && !d.serviceLayerUrl) return null;
    return {
      // Müşterinin kendi sunucusu → izin listesi olmaz; https + genel ağ adresi şartı (guvenliTaban.ts). `/Login` çağrısı
      // kullanıcı adı + parolayı DÜZ METİN gönderir; adres ayardan geldiği için iç ağa/yabancı http'ye gidemesin.
      serviceLayerUrl: genelHttpsTaban(d.sapServiceLayerUrl || d.serviceLayerUrl, 'SAP', isSafePublicUrl),
      username:        d.sapUsername || d.username || '',
      password:        d.sapPassword || d.password || '',
      companyDb:       d.sapCompanyDb || d.companyDb || '',
    };
  }

  async function getSAPSession(): Promise<string | null> {
    let serviceLayerUrl = process.env.SAP_SERVICE_LAYER_URL ?? '';
    let username        = process.env.SAP_USERNAME ?? '';
    let password        = process.env.SAP_PASSWORD ?? '';
    let companyDb       = process.env.SAP_COMPANY_DB ?? '';
    // Kimliğin kaynağı: ortamı sunucu işletmecisi yazar (iç ağdaki SAP meşru); ayardan gelen adres dış istek göndericisinden gider.
    const ortamdan = !!(serviceLayerUrl && username && password && companyDb);
    if (!ortamdan) {
      const fsCreds = await getSAPCredsFromFirestore();
      if (!fsCreds) return null;
      serviceLayerUrl = fsCreds.serviceLayerUrl; username = fsCreds.username; password = fsCreds.password; companyDb = fsCreds.companyDb;
    }
    if (!(serviceLayerUrl && username && password && companyDb)) return null;
    // If session is younger than 4 minutes, reuse it (SAP timeout is 5 min idle)
    const now = Date.now();
    const anahtar = createHash('sha256').update([serviceLayerUrl, username, companyDb, password].join('\n')).digest('hex');
    if (SAP_SESSION.sessionId && SAP_SESSION.anahtar === anahtar && SAP_SESSION.lastUsed && now - SAP_SESSION.lastUsed < 4 * 60 * 1000) {
      SAP_SESSION.lastUsed = now;
      return SAP_SESSION.sessionId;
    }
    const govde = JSON.stringify({ UserName: username, Password: password, CompanyDB: companyDb });
    let cookie: string;
    // Yönlendirme İZLENMEZ: 307/308'de gövde (kullanıcı adı + parola) yeni adrese YENİDEN gönderilir — doğrulanan adres ile
    // isteğin gittiği adres ayrışır (iç ağa / düz http'ye). 3xx yanıtı başarısız sayılır → oturum yok.
    if (ortamdan) {
      const r = await fetch(`${serviceLayerUrl}/Login`, {
        method:  'POST',
        headers: { 'Content-Type': 'application/json' },
        body:    govde,
        redirect: 'manual',
      });
      if (!r.ok) return null;
      cookie = r.headers.get('set-cookie') ?? '';
    } else {
      // Gönderici hatası burada YAKALANMAZ: `null` dönmek engellenen adresi «parola yanlış» diye gösterirdi.
      const r = await guvenliIstek(`${serviceLayerUrl}/Login`, {
        yontem: 'POST', basliklar: { 'Content-Type': 'application/json' }, govde, sureSiniriMs: 15_000, enCokYanitBayt: 65_536,
      });
      if (r.durum < 200 || r.durum > 299) return null;
      cookie = (r.basliklar['set-cookie'] ?? []).join('; ');
    }
    const match  = cookie.match(/B1SESSION=([^;]+)/);
    if (!match) return null;
    SAP_SESSION.sessionId = match[1];
    SAP_SESSION.lastUsed  = now;
    SAP_SESSION.anahtar   = anahtar;
    return SAP_SESSION.sessionId;
  }


  // ─────────────────────────────────────────────────────────────────────────────
  // END ERP PLUGIN ROUTES
  // ─────────────────────────────────────────────────────────────────────────────

  // --- Vite Middleware ---
  if (process.env.NODE_ENV !== "production") {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
      optimizeDeps: { force: true },
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    // Hashed assets (JS/CSS with content hash in filename) — cache 1 year
    app.use('/assets', express.static(path.join(distPath, 'assets'), {
      maxAge: '1y',
      immutable: true,
    }));
    // Everything else (index.html, manifest, etc.) — no cache so new deploys are picked up.
    // Exception: images/fonts under public/ have no content hash but rarely change on
    // redeploy, so give them a short cache instead of forcing a re-fetch on every visit.
    app.use(express.static(distPath, {
      maxAge: 0,
      setHeaders: (res, filePath) => {
        if (/\.(png|jpe?g|webp|avif|svg|ico|woff2?)$/.test(filePath)) {
          res.setHeader('Cache-Control', 'public, max-age=86400');
        }
      },
    }));
    app.use((req, res) => {
      // Eşleşmeyen /api/… isteği → SPA index.html DEĞİL, JSON 404 (HTML-as-JSON karışıklığı engeli).
      if (req.path.startsWith('/api/')) {
        res.status(404).json({ error: 'Not found' });
        return;
      }
      // Missing hashed assets MUST 404 — returning index.html here poisons
      // browsers/service workers with HTML-as-JS ("Unexpected token '<'")
      // after every deploy that changes chunk hashes.
      if (req.path.startsWith('/assets/') || /\.(js|css|map|woff2?)$/.test(req.path)) {
        res.status(404).type('text/plain').send('Not found');
        return;
      }
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  // Global Express hata yakalayıcı — yakalanmamış route hataları + body-parser hataları
  // generic JSON 500 döner (stack/secret sızdırmaz; ham hata sunucu logunda).
  app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
    console.error('[express error]', err?.message || err);
    if (res.headersSent) return;
    // Gövde ayrıştırıcının sınırı aşılmış: istemci nedeni bilsin (500 «Sunucu hatası.» nedeni gizliyordu).
    if ((err as Error & { type?: string }).type === 'entity.too.large') { res.status(413).json({ error: 'İstek gövdesi çok büyük.' }); return; }
    // Ayardaki taban adres kuralı çiğnenmiş (guvenliTaban.ts): metin yalnız kuralı söyler, sır/adres yankılamaz → kullanıcıya açık.
    if (err instanceof TabanAdresHatasi) { res.status(400).json({ success: false, error: err.message }); return; }
    res.status(500).json({ error: 'Sunucu hatası.' });
  });

  // ── Yarıda kalan arka plan işleri (mikro-import-arkaplan delta hakem 2026-09-25, bulgu 1/11) ──────────
  // `calisanlar` (src/server/mikro/arkaPlanIsi.ts) süreçle sıfırlanır ama jobs/<isAdi> running:true KALIR
  // (deploy = Stop/Restart-Service, çökme): kart sonsuza dek 'Çalışıyor…', bekleyen Tümünü Çek adımı 30 dk
  // asılı, syncLog'da o koşunun satırı yok, `yazici:mikro-import:*` 2 saat aktif sayılıyor. NSSM TEK süreç →
  // açılışta running:true = kesin yetim. DİNLEMEDEN ÖNCE kapatılır (yeni başlayan bir iş ezilmesin). Yalnız
  // PG yolunda: Firestore fallback (lokal geliştirme) canlı Firestore'a açılışta yazmasın. PG asılırsa
  // açılış 10 sn'den fazla beklemez, tarama arkada sürer (koşan işleri atlar). Staging AYRI veritabanında
  // (deploy/windows/setup-staging.ps1) — staging açılışı canlı işleri kapatamaz.
  if (pgPool && adminDb) {
    const tarama = yetimIsleriKapat({ db: adminDbZorunlu(), pgPool, writeSyncLog, surecBaslangici: SUREC_BASLANGICI_MS });
    let taramaSayaci: ReturnType<typeof setTimeout> | undefined;
    const taramaSuresi = new Promise<null>(r => { taramaSayaci = setTimeout(() => r(null), 10_000); });
    const taramaSonucu = await Promise.race([tarama, taramaSuresi]);
    clearTimeout(taramaSayaci);
    if (taramaSonucu === null) console.warn('[arkaPlanIsi] açılış taraması 10 sn içinde bitmedi — dinleme başlıyor, tarama arkada sürüyor');
  }

  // Yarıda kalan zamanlanmış iş koşuları (YY-1.2): bu süreçten ÖNCE başlamış `kosuyor` kayıtları kapatılır. Açılışı BEKLETMEZ, reddetmez.
  if (pgPool) void yetimKosulariKapat({ havuz: pgPool, surecBaslangici: SUREC_BASLANGICI_MS });
  // Etkin her işin `kuruldu_<is>` kaydı (yoksa yazılır; bekçinin «hiç tamam yok» çıpası). Açılışı BEKLETMEZ, reddetmez.
  if (pgPool) void kuruluKayitlariYaz({ havuz: pgPool });
  // Hız sayaçları 60 sn'de bir tabloya eklenir (istek yolunda yazım yoktur; kapanışta boşaltılmaz). Önceki yazım sürüyorsa tur
  // atlanır. İş kataloğunda (`zamanla`) DEĞİLDİR: koşu kaydı tutulacak bir iş değil.
  if (pgPool) {
    const havuz = pgPool;
    let yaziliyor = false;
    const hizTuru = (): void => {
      if (yaziliyor) return;
      yaziliyor = true;
      void hizBosaltVeYaz(havuz).finally(() => { yaziliyor = false; });
    };
    setInterval(hizTuru, 60_000).unref();
  }

  // Dinlenen ana makine: üretimde varsayılan yalnız yerel adres, `LISTEN_HOST` baskın (dinlemeAdresi.ts). Tek dinleyici.
  const server = app.listen(PORT, HOST, () => {
    dinlemeBilgisi = dinlemeBilgisiOlustur(server.address());
    console.log(`Server running on http://${dinlemeBilgisi?.adres ?? HOST}:${dinlemeBilgisi?.kapi ?? PORT}`);
  });

  // ── Mikro gönderim defteri: açılış işareti (şartname yeniden-deneme v3 K0b / v2 K11; Dilim 0) ─────────────────────────
  // Önceki süreçte Mikro çağrısı sürerken kesilen ölçüm kaydı (`suruyor`) `kesildi` olur — yayın başına kesilen gönderim (C9).
  // Dinlemeyi BEKLETMEZ (dinlemeden SONRA, arkada): süreç başlangıcı + uçuş kümesi süzgeci bu süreçte açılan kayda dokunmaz.
  // Bildirim yok. Yalnız PG yolunda (lokal Firestore yedeğinde defter yok). İşlev fırlatmaz; `catch` yalnız emniyet.
  if (pgPool) {
    void olcumAcilisIsareti(pgPool, SUREC_BASLANGICI_MS)
      .then(r => { if (r.kesilen) console.warn(`[mikroGonderim] açılış işareti: ${r.kesilen} ölçüm kaydı «kesildi»`); })
      .catch((e: unknown) => console.error('[mikroGonderim] açılış işareti:', e instanceof Error ? e.message : String(e)));
  }

  // Yakalanmamış hata/promise reddi process'i çökertmesin (cron fire-and-forget dahil).
  process.on('unhandledRejection', (reason) => { console.error('[unhandledRejection]', reason); });
  process.on('uncaughtException', (err) => { console.error('[uncaughtException]', err); });

  // Graceful shutdown — Docker/systemd sends SIGTERM before SIGKILL
  process.on('SIGTERM', () => {
    console.log('SIGTERM received, shutting down gracefully...');
    server.close(() => {
      console.log('Server closed.');
      process.exit(0);
    });
  });
}

startServer();
