/**
 * dogrulamaKodu.ts — iki adımlı doğrulama kodunun denetimi (saf modül; yalnız `otplib`).
 *
 * Kabul edilen: şimdiki 30 saniyelik adımın ve bir önceki adımın kodu (kodu okuma ile gönderme arasındaki gecikme için).
 * Sonraki adımın kodu kabul edilmez: saati ileri olan cihazın kodu geçmez.
 */
import { verifySync } from 'otplib';

/** `adim`: kodun üretildiği 30 saniyelik adım. */
export type KodSonucu = { gecerli: true; adim: number } | { gecerli: false };

/**
 * Altı rakam olmayan kod geçersizdir. Kullanılamayan gizli anahtarda kitaplığın hatası çağırana gider.
 * `simdiSn` yalnız test içindir (Unix saniyesi; verilmezse bugünkü saat).
 */
export function kodDenetle(secret: string, token: string, simdiSn?: number): KodSonucu {
  if (!/^\d{6}$/.test(token)) return { gecerli: false };
  const s = verifySync({ secret, token, epochTolerance: [30, 0], epoch: simdiSn });
  return s.valid && 'timeStep' in s ? { gecerli: true, adim: s.timeStep } : { gecerli: false };
}
