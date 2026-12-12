/**
 * kur.ts — `npm run test:e2e:kur`: Chromium'u projeye özel mutlak yola kurar (koşumla AYNI yol: `tarayiciYolu.ts`).
 * Ek bağımsız değişkenler olduğu gibi geçer (CI'da: `npm run test:e2e:kur -- --with-deps`).
 */
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { tarayiciYolu } from './duzenek/tarayiciYolu';

const kok = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const yol = tarayiciYolu();
console.log(`Tarayıcı kurulum yolu: ${yol}`);
const s = spawnSync(path.join(kok, 'node_modules', '.bin', 'playwright-core'), ['install', 'chromium', ...process.argv.slice(2)], {
  stdio: 'inherit', env: { ...process.env, PLAYWRIGHT_BROWSERS_PATH: yol },
});
process.exit(s.status ?? 1);
