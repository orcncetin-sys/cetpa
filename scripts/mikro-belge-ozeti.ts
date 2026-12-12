/**
 * mikro-belge-ozeti.ts — Mikro belgesinden istek-şeması özetini üretir / denetler (YY-2.2a, şartname K2).
 * Yalnız dosya okur / yazar; üretim mantığı `src/server/mikro/belge/ozetUret.ts` (saf).
 *
 * KULLANIM (depo kökünden; `package.json` DEĞİŞMEZ):
 *   npx tsx scripts/mikro-belge-ozeti.ts [belge.json]             # özeti yeniden yazar
 *   npx tsx scripts/mikro-belge-ozeti.ts --kontrol [belge.json]   # yazmaz; depodaki dosya ile BAYT eşitliğini sınar (çıkış 1: fark)
 * Belge yolu sırası: argüman, `MIKRO_BELGE_YOLU` ortam değişkeni. Belge depo DIŞINDADIR; yolu depoya yazılmaz.
 * Özet YALNIZ yöntem tablosundaki (`src/server/mikro/yontemler.ts`) adları içerir.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { belgedenOzet, ozetMetni } from '../src/server/mikro/belge/ozetUret.js';
import { YONTEM_TABLOSU } from '../src/server/mikro/yontemler.js';

const OZET_YOLU = fileURLToPath(new URL('../src/server/mikro/belge/mikroBelgeOzeti.json', import.meta.url));
const argumanlar = process.argv.slice(2);
const kontrol = argumanlar.includes('--kontrol');
const bilinmeyen = argumanlar.filter(a => a.startsWith('--') && a !== '--kontrol');
if (bilinmeyen.length > 0) { console.error(`Bilinmeyen bayrak: ${bilinmeyen.join(' ')}`); process.exit(2); }
const belgeYolu = argumanlar.find(a => !a.startsWith('--')) ?? process.env.MIKRO_BELGE_YOLU;
if (!belgeYolu) { console.error('Belge yolu verilmedi: argüman olarak ya da MIKRO_BELGE_YOLU ile verin.'); process.exit(2); }

const uretilen = ozetMetni(belgedenOzet(readFileSync(belgeYolu, 'utf-8'), new Set(YONTEM_TABLOSU.keys())));
if (kontrol) {
  const depodaki = readFileSync(OZET_YOLU, 'utf-8');
  if (depodaki !== uretilen) { console.error('FARK: depodaki mikroBelgeOzeti.json belgeden üretilenle aynı değil.'); process.exit(1); }
  console.log('Tamam: depodaki özet belgeden üretilenle bayt bayt aynı.');
} else {
  writeFileSync(OZET_YOLU, uretilen, 'utf-8');
  console.log(`Yazıldı: ${OZET_YOLU}`);
}
