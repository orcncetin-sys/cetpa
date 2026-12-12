// @vitest-environment node
/**
 * /api/ops/summary → `dinleme` alanı (şartname «dinleme adresi» K3): bağlam işlevinin değeri aynen, işlev yoksa / dinleme başlamadan önce `null`;
 * alan yalnız üç alt alan taşır. Gerçek `server.ts` ile uçtan uca sınama: dinlemeAdresi.*.zincir.test.ts.
 */
import { describe, it, expect, vi } from 'vitest';
import express from 'express';
import type { AddressInfo } from 'node:net';

vi.mock('../smtpPosta.js', () => ({ smtpYapilandirmasi: vi.fn(() => ({ tamam: true, eksik: [], kip: 'yerel' })) }));
vi.mock('../mikroClient.js', () => ({ MIKRO_API_BASE: 'x', MIKRO_JUMP_SURUM: 17, MIKRO_LOCAL_MODE: false, getMikroCreds: async () => null, mikroSql: async () => [] }));
vi.mock('../saatTanisi.js', () => ({ saatTanisi: async () => ({}) }));
vi.mock('../opsWatchdog.js', () => ({ runOpsWatchdog: vi.fn(), diskNobetcisi: vi.fn() }));
vi.mock('../opsJeton.js', () => ({ opsJetonuGecerli: vi.fn(() => true) }));
vi.mock('../pgShim.js', () => ({ broadcastDocChange: vi.fn() }));
vi.mock('./magazaRoutes.js', () => ({ magazaSayaclari: vi.fn(), magazaTakipSayaclari: vi.fn() }));
vi.mock('./magazaPanelZinciri.js', () => ({ magazaPanelSayaclari: vi.fn() }));

import { opsJetonuGecerli } from '../opsJeton.js';
import { opsRoutes } from './opsRoutes.js';


type Bilgi = { adres: string; kapi: number; aile: string } | null;
async function ozet(dinlemeBilgisi?: () => Bilgi): Promise<Record<string, unknown>> {
  const app = express();
  opsRoutes(app, {
    requireAuth: (_q: unknown, _s: unknown, n: () => void) => n(), requireSuperAdmin: (_q: unknown, _s: unknown, n: () => void) => n(), requireMfaVerified: (_q: unknown, _s: unknown, n: () => void) => n(),
    getAdminDb: () => null, getPgPool: () => null, dinlemeBilgisi,
  } as unknown as Parameters<typeof opsRoutes>[1]);
  const sunucu = app.listen(0, '127.0.0.1');
  await new Promise<void>(r => sunucu.once('listening', () => r()));
  try {
    const { port } = sunucu.address() as AddressInfo;
    const yanit = await fetch(`http://127.0.0.1:${port}/api/ops/summary`, { headers: { 'X-Ops-Token': 'x' } });
    expect(yanit.status).toBe(200);
    return (await yanit.json()) as Record<string, unknown>;
  } finally {
    sunucu.close();
  }
}

describe('/api/ops/summary — dinleme alanı', () => {
  it('bağlam işlevinin değerini aynen verir; yalnız üç alt alan', async () => {
    const g = await ozet(() => ({ adres: '127.0.0.1', kapi: 5173, aile: 'IPv4' }));
    expect(g.dinleme).toEqual({ adres: '127.0.0.1', kapi: 5173, aile: 'IPv4' });
    expect(Object.keys(g.dinleme as object).sort()).toEqual(['adres', 'aile', 'kapi']);
  });
  it('dinleme başlamadan önce (işlev null döner) ya da işlev verilmemişse `null`', async () => {
    expect((await ozet(() => null)).dinleme).toBeNull();
    expect((await ozet()).dinleme).toBeNull();
  });
  it('mevcut alanlar yerinde kalır', async () => {
    const g = await ozet(() => null);
    for (const ad of ['generatedAt', 'uptimeSeconds', 'env', 'magazaBildirim', 'magaza', 'zamanliIsler', 'watchdog', 'mikro', 'saat']) expect(g, ad).toHaveProperty(ad);
  });
});
