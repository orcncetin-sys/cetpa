import { defineConfig } from 'vitest/config';
import path from 'path';
import { fileURLToPath } from 'url';
import { tarayiciYolu } from './e2e/duzenek/tarayiciYolu';

/**
 * Uçtan uca (gerçek tarayıcı) testleri: yalnız `e2e/**\/*.e2e.test.ts`. Varsayılan `vitest.config.ts` (`src/**` deseni) bu
 * dosyaları GÖRMEZ; `npx vitest run` etkilenmez. Koşum: `npm run test:e2e` (önce `npm run build` ve bir kez `npm run test:e2e:kur`).
 * Yollar bu dosyanın konumuna göre çözülür. Tarayıcı önbelleği projeye özel ve mutlaktır (`tarayiciYolu.ts`; kurulumla aynı değer).
 */
const kok = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  root: kok,
  test: {
    environment: 'node',
    globals: false,
    include: ['e2e/**/*.e2e.test.ts'],
    setupFiles: [path.join(kok, 'e2e/duzenek/sahteler.ts')],
    // `process.chdir` (noktalı dizin çözümü, `sunucu.ts`) yalnız `forks` havuzunda çalışır; tek işçi, dosyalar sırayla.
    pool: 'forks',
    fileParallelism: false,
    maxWorkers: 1,
    testTimeout: 180_000,
    hookTimeout: 240_000,
    env: { PLAYWRIGHT_BROWSERS_PATH: tarayiciYolu() },
  },
  resolve: {
    alias: { '@': kok },
  },
});
