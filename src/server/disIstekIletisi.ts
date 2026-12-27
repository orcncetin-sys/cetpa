import type { DisIstekNedeni } from './guvenliDisIstek.js';

/** Dış istek hatasında çağırana dönen sabit, kısa ileti: adres, kapı ya da alttaki hata taşınmaz. */
export function disIstekIletisi(neden: DisIstekNedeni): string {
  if (neden === 'ic-ag' || neden === 'adres') return 'Adres iç ağa çözülüyor ya da geçersiz.';
  if (neden === 'kip') return 'Deneme ortamında dış istek kapalı.';
  if (neden === 'zaman') return 'Hedef süresinde yanıt vermedi.';
  return 'Hedefe bağlanılamadı.';
}
