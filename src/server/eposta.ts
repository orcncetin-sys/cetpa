/**
 * eposta.ts — giden postanın ortak metin yardımcıları (yaprak modül; server.ts'i import ETMEZ). Gönderim `smtpPosta.ts`'te.
 * 26.12.2026: Resend kaldırıldı; gönderici, anahtar ve sağlık yardımcıları bu dosyadan silindi. `escapeHtml` ve
 * `isValidEmail` kalır.
 */

/**
 * Giden e-posta HTML'ine gomulen KIRACI KAYNAKLI metni guvenli hale getirir.
 * server.ts'ten TASINDI (2026-08-26) — epostaRoutes de kullaniyor ve
 * server.ts'ten import DONGU olurdu.
 */
export function escapeHtml(v: unknown): string {
  return String(v ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

/**
 * Basit e-posta biçim kontrolü. Alan adı etiketleri nokta İÇERMEZ: desen üstel geri izleme yapmaz ve çift noktalı
 * alan adını reddeder (26.12.2026).
 */
export function isValidEmail(e: string): boolean {
  return /^[^@\s]+@[^@\s.]+(?:\.[^@\s.]+)+$/.test(e);
}
