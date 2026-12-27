/**
 * magazaAlani.ts — sunucu ortamındaki mağaza alan adı → isteğin gideceği `<ad>.myshopify.com` ana makinesi (2026-12-27).
 *
 * Mağaza erişim belirtecini taşıyan uçların (`/api/shopify/sync`, `/api/shopify/draft-order`, ürün eşleme) ORTAK işlevi.
 * Bağlantı kaydının alan adı (`shopifyBaglanti.alanAdiNormallestir`) ayrıdır: orada değer kullanıcıdan gelir ve küçültülür;
 * burada harf büyüklüğü DEĞİŞTİRİLMEZ.
 */
export const GECERSIZ_MAGAZA_ILETISI = 'Geçersiz Shopify mağaza alan adı (yalnız *.myshopify.com).';

/** Şema ve sondaki `/` atılır; son eki yoksa eklenir; sonuç desene uymuyorsa null. */
export function magazaAlani(ham: string): string | null {
  // Clean up domain if it has https://
  let alan = ham.trim().replace(/^https?:\/{2}/, '').replace(/\/$/, '');

  // If the user accidentally pasted an email or service account into the domain secret
  if (alan.includes('@')) {
    alan = 'cetpa.myshopify.com';
  }

  // Ensure the domain is properly formatted
  if (alan.includes('cetpa.com.tr')) {
    alan = 'cetpa.myshopify.com';
  } else if (!alan.endsWith('.myshopify.com')) {
    alan = `${alan}.myshopify.com`;
  }

  // Erişim belirteci yalnız geçerli <ad>.myshopify.com ana makinesine gönderilir: alt dizge değil, son ek ve desen denetimi.
  return /^[a-z0-9][a-z0-9-]*\.myshopify\.com$/i.test(alan) ? alan : null;
}
