/**
 * tarayiciYolu.ts — tarayıcı ikililerinin projeye özel, MUTLAK önbellek yolu. Tek kaynak: hem `vitest.e2e.config.ts` (koşum) hem
 * `e2e/kur.ts` (kurulum) bunu kullanır; ikisi aynı değeri görür. Ortak `~/Library/Caches/ms-playwright` klasörüne dokunulmaz.
 * `PLAYWRIGHT_BROWSERS_PATH` önceden verilmişse (CI) o kullanılır; göreli yol kabul edilmez (çalışma dizini değişebilir).
 */
import os from 'node:os';
import path from 'node:path';

export function tarayiciYolu(): string {
  const verilen = process.env.PLAYWRIGHT_BROWSERS_PATH;
  if (verilen === undefined || verilen === '') return path.join(os.homedir(), '.cache', 'cetpa-playwright');
  if (!path.isAbsolute(verilen)) throw new Error(`PLAYWRIGHT_BROWSERS_PATH mutlak yol olmalı: «${verilen}»`);
  return verilen;
}
