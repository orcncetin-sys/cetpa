/** `deploy/windows/*.ps1` benzetimlerinin ortak parçaları: `pwsh` bulma ve geçici klasörler. */
import { spawnSync } from 'child_process';
import { existsSync, mkdtempSync, realpathSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { delimiter, join } from 'path';

export const WIN = process.platform === 'win32';
/**
 * `PATH`teki `pwsh`in tam yolu (benzetim dar bir `PATH` ile koşar); yoksa `null`. Sürecin kendi yolu değil `PATH`teki giriş
 * alınır: bazı kurulumlarda o giriş çalışma ortamını ayarlayan bir sarmalayıcıdır.
 */
export const PWSH: string | null = (() => {
  if (WIN) return null;
  const aday = (process.env.PATH ?? '').split(delimiter).filter(Boolean).map(k => join(k, 'pwsh')).find(y => existsSync(y));
  return aday && spawnSync(aday, ['-NoProfile', '-NonInteractive', '-Command', 'exit 0'], { encoding: 'utf8' }).status === 0 ? aday : null;
})();

const gecici: string[] = [];
export function geciciKlasor(onEk: string): string {
  const k = realpathSync(mkdtempSync(join(tmpdir(), onEk)));
  gecici.push(k);
  return k;
}
export const temizle = () => { for (const k of gecici.splice(0)) rmSync(k, { recursive: true, force: true }); };
