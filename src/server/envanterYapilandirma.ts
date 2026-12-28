/**
 * envanterYapilandirma.ts — envanter ölçümünün yapılandırma bölümü: sabit listedeki ortam adları tanımlı mı, veritabanı adı
 * deneme son eki taşıyor mu. Yaprak modül: içe aktarım yok; ortam parametre olarak gelir, modül yüklenirken okunmaz.
 *
 * Bayrak yalnız adın TANIMLI (kırpılınca boş olmayan) olduğunu söyler, özelliğin açık olduğunu söylemez: `MIKRO_CRON_SYNC` yalnız
 * tam `true` iken açıktır; `CETPA_KIP` henüz hiçbir kod tarafından okunmuyor. Değer, uzunluk, önek ve veritabanı adı döndürülmez.
 */
export const ORTAM_ADLARI = [
  'CETPA_KIP', 'LISTEN_HOST', 'SESSION_TOKEN_SECRET', 'MFA_COOKIE_SECRET', 'FIREBASE_PRIVATE_KEY', 'FIREBASE_CLIENT_EMAIL',
  'GOOGLE_APPLICATION_CREDENTIALS', 'SUPER_ADMIN_EMAILS', 'SERVER_TENANT_COMPANY_ID', 'MIKRO_CRON_COMPANY_ID', 'MIKRO_CRON_SYNC',
  'STRIPE_SECRET_KEY', 'STRIPE_WEBHOOK_SECRET', 'SAP_SERVICE_LAYER_URL',
] as const;

export const DENEME_SON_EKI = /_(staging|deneme)$/;

export interface YapilandirmaVarligi { veritabani: { denemeSonEki: boolean }; ortam: Record<string, boolean> }

/** `veritabaniAdi` metin değilse bölüm `{ hata: true }` olur. */
export function yapilandirmaVarligi(
  veritabaniAdi: unknown,
  ortam: Readonly<Record<string, string | undefined>>,
): YapilandirmaVarligi | { hata: true } {
  if (typeof veritabaniAdi !== 'string') return { hata: true };
  return {
    veritabani: { denemeSonEki: DENEME_SON_EKI.test(veritabaniAdi) },
    ortam: Object.fromEntries(ORTAM_ADLARI.map(ad => {
      const deger = ortam[ad];
      return [ad, typeof deger === 'string' && deger.trim() !== ''];
    })),
  };
}
