// @vitest-environment node
/**
 * /api/ops/module-status → işaret listesi (YE5a). «Yakında» sözcüğü tek başına eksiklik işareti DEĞİLDİR: ekran etiketi
 * («Yakında Biten SKT») çalışan bir modülü «Stub işareti» gösteriyordu. Gerçek rota işleyicisi, geçici dizinde kayıtlı dosya
 * adıyla yazılmış uydurma modül metnini tarar.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import express from 'express';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AddressInfo } from 'node:net';
import { opsRoutes } from './opsRoutes.js';

const geciciler: string[] = [];
afterEach(() => {
  vi.restoreAllMocks();
  for (const d of geciciler.splice(0)) rmSync(d, { recursive: true, force: true });
});

/** Kayıtlı bir modül dosyasının (LotSeriModule) içeriği `metin` iken uç hangi işaretleri bulur. */
async function isaretler(metin: string): Promise<string[]> {
  const kok = mkdtempSync(join(tmpdir(), 'modul-durumu-'));
  geciciler.push(kok);
  mkdirSync(join(kok, 'src', 'components'), { recursive: true });
  writeFileSync(join(kok, 'src', 'components', 'LotSeriModule.tsx'), metin, 'utf8');
  vi.spyOn(process, 'cwd').mockReturnValue(kok);

  const app = express();
  const gec = (_q: unknown, _s: unknown, n: () => void) => n();
  opsRoutes(app, { requireAuth: gec, requireSuperAdmin: gec, requireMfaVerified: gec } as unknown as Parameters<typeof opsRoutes>[1]);
  const sunucu = app.listen(0, '127.0.0.1');
  await new Promise<void>(r => sunucu.once('listening', () => r()));
  try {
    const { port } = sunucu.address() as AddressInfo;
    const yanit = await fetch(`http://127.0.0.1:${port}/api/ops/module-status`);
    const govde = (await yanit.json()) as { modules: Array<{ id: string; exists: boolean; stubMarkers: string[] }> };
    const modul = govde.modules.find(m => m.id === 'lotseri');
    expect(modul?.exists).toBe(true);
    return modul?.stubMarkers ?? [];
  } finally {
    sunucu.close();
  }
}

describe('/api/ops/module-status — işaret listesi', () => {
  it('«Yakında Biten SKT» ekran etiketi işaret üretmez', async () => {
    expect(await isaretler("export const etiket = 'Yakında Biten SKT';")).toEqual([]);
  });

  it.each([
    ['<span>🚧 Yakında</span>', '🚧'],
    ['// Bu sekme çok yakında', 'çok yakında'],
    ['// Dışa aktarma yakında eklenecek', 'yakında eklenecek'],
    ['// Bu ekran yakında gelecek', 'yakında gelecek'],
    ['<span>Coming Soon</span>', 'coming soon'],
  ])('«%s» işaret üretir', async (metin, isaret) => {
    expect(await isaretler(metin)).toEqual([isaret]);
  });
});
