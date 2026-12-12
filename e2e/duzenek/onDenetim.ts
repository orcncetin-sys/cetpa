/**
 * onDenetim.ts — sunucu açılmadan ÖNCE koşan ön denetimler. Atlama YOK: eksik olan, ne yapılacağını söyleyen iletiyle KIRMIZI düşer.
 *  1. Tarayıcı başlatılabiliyor mu (`chromium.launch`; yalnız `executablePath()` varlığına bakılmaz: başsız kabuk ayrı bir ikilidir).
 *  2. `dist/` var mı ve kaynaktan eski değil mi (bayat derlemeye karşı yeşil çıkmasın).
 */
import fs from 'node:fs';
import path from 'node:path';
import type { Browser } from 'playwright-core';
import { tarayiciBaslat } from './tarayici';
import { tarayiciYolu } from './tarayiciYolu';
import { KOK } from './yollar';

const testDosyasi = /\.(test|spec)\.tsx?$/;

/** Derlemeyi etkileyen en yeni kaynak değişim zamanı (ms): `src/**` (testler hariç), `index.html`, `vite.config.ts`. */
export function enYeniKaynakZamani(kok: string = KOK): { ms: number; dosya: string } {
  let ms = 0; let dosya = '';
  const bak = (yol: string): void => {
    const z = fs.statSync(yol).mtimeMs;
    if (z > ms) { ms = z; dosya = path.relative(kok, yol); }
  };
  const src = path.join(kok, 'src');
  for (const e of fs.readdirSync(src, { recursive: true, withFileTypes: true })) {
    if (!e.isFile() || testDosyasi.test(e.name)) continue;
    const yol = path.join(e.parentPath, e.name);
    if (path.relative(src, yol).split(path.sep)[0] === 'test') continue;
    bak(yol);
  }
  for (const f of ['index.html', 'vite.config.ts']) bak(path.join(kok, f));
  return { ms, dosya };
}

/** `dist` eksikse ya da kaynaktan eskiyse açık iletiyle fırlatır. */
export function distiDenetle(kok: string = KOK): void {
  const dist = path.join(kok, 'dist');
  const indeks = path.join(dist, 'index.html');
  if (!fs.existsSync(indeks) || !fs.existsSync(path.join(dist, 'surum.json'))) {
    throw new Error('dist yok ya da eksik (index.html / surum.json): önce `npm run build`');
  }
  const { ms, dosya } = enYeniKaynakZamani(kok);
  if (fs.statSync(indeks).mtimeMs < ms) throw new Error(`dist bayat (kaynak daha yeni: ${dosya}): önce \`npm run build\``);
}

/** Sunucu açılmadan önce: dist denetimi, sonra tarayıcı başlatma denemesi. Başarılıysa AÇIK tarayıcıyı döndürür. */
export async function onDenetimler(): Promise<Browser> {
  distiDenetle();
  try {
    return await tarayiciBaslat();
  } catch (e) {
    const ayrinti = e instanceof Error ? e.message.split('\n')[0] : String(e);
    throw new Error(`Tarayıcı yok ya da başlatılamadı (${ayrinti}). Kurulum: PLAYWRIGHT_BROWSERS_PATH=${tarayiciYolu()} npx playwright-core install chromium (kısayol: npm run test:e2e:kur)`);
  }
}
