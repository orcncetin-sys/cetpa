/**
 * mfaAnahtari.ts — iki adımlı doğrulama çerezinin imza anahtarı. Saf: ortam parametreyle gelir, modül yüklenirken OKUNMAZ
 * (ortam dosyası `server.ts` içinde sonradan yüklenir).
 */
import { createHash, createHmac } from 'node:crypto';

/**
 * MFA doğrulama çerezi için imzalama anahtarı (restart'larda stabil olmalı). Sıra: `MFA_COOKIE_SECRET` → `FIREBASE_PRIVATE_KEY`
 * özeti → `SESSION_TOKEN_SECRET`'ten etiketle türetilen değer → geliştirme yedeği (üretimde açılış kapısı bu duruma izin vermez).
 * Boş dize tanımsız gibidir; değerler kırpılmaz. İlk iki durumun ürettiği değer değişirse açık oturumlar yeniden kod ister.
 */
export function mfaCerezAnahtari(ortam: {
  MFA_COOKIE_SECRET?: string;
  FIREBASE_PRIVATE_KEY?: string;
  SESSION_TOKEN_SECRET?: string;
}): string {
  if (ortam.MFA_COOKIE_SECRET) return ortam.MFA_COOKIE_SECRET;
  if (ortam.FIREBASE_PRIVATE_KEY) return createHash('sha256').update(ortam.FIREBASE_PRIVATE_KEY).digest('hex');
  if (ortam.SESSION_TOKEN_SECRET) return createHmac('sha256', ortam.SESSION_TOKEN_SECRET).update('cetpa-mfa-cerezi-v1').digest('hex');
  return createHash('sha256').update('cetpa-mfa-fallback').digest('hex');
}
