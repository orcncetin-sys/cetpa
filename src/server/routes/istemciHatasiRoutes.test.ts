// @vitest-environment node
/**
 * istemciHatasiRoutes.test.ts — POST ucunun kiracı çözümü (YY-1.1 D1-b), sahte bağlamla. Gerçek zincirdeki karşılığı `../istemciHatasi.zincir.test.ts`.
 * 202 `kiraci-yok` YALNIZ çözücü (`reqCompanyId`; GET ile aynı) boş dönerse; POST ayrı bir kiracı okuyucusu kullanmaz.
 */
import { describe, it, expect } from 'vitest';
import express from 'express';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { istemciHatasiRoutes, istemciHatasiGovdeAyristiricisi, ISTEMCI_HATASI_YOLU, type IstemciHatasiRouteCtx } from './istemciHatasiRoutes';

async function kos(coz: (uid: string) => Promise<string>) {
  const sorgular: Array<{ sql: string; p?: unknown[] }> = [];
  const cagrilar: string[] = [];
  const ctx: IstemciHatasiRouteCtx = {
    getPgPool: () => ({ query: async (sql, p) => { sorgular.push({ sql, p }); return { rows: [] }; } }),
    requireAuth: (req, _res, next) => { (req as unknown as { uid: string }).uid = 'u-1'; next(); },
    requireMfaVerified: (_q, _s, next) => next(),
    getUserRole: async () => 'Admin',
    reqCompanyId: async req => { const uid = (req as unknown as { uid: string }).uid; cagrilar.push(uid); return coz(uid); },
    genDocId: () => 'doc-1',
  };
  const app = express();
  app.use(ISTEMCI_HATASI_YOLU, ...istemciHatasiGovdeAyristiricisi());
  istemciHatasiRoutes(app, ctx);
  const sunucu = http.createServer(app);
  await new Promise<void>(r => sunucu.listen(0, '127.0.0.1', r));
  const port = (sunucu.address() as AddressInfo).port;
  const post = (): Promise<{ s: number; j: unknown }> => new Promise((coz2, red) => {
    const g = JSON.stringify({ ileti: 'x' });
    const q = http.request({ host: '127.0.0.1', port, method: 'POST', path: '/api/istemci-hatasi', headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(g) } }, r => {
      const p: Buffer[] = []; r.on('data', (c: Buffer) => p.push(c)); r.on('end', () => coz2({ s: r.statusCode ?? 0, j: JSON.parse(Buffer.concat(p).toString('utf8')) }));
    });
    q.on('error', red); q.end(g);
  });
  return { post, sorgular, cagrilar, kapat: () => new Promise<void>(r => sunucu.close(() => r())) };
}

describe('POST /api/istemci-hatasi — kiracı çözücüsü', () => {
  it('çözücü kimliği döndürür (alan yoksa uid yedeği) → 200 ve ÇÖZÜCÜ çağrılır', async () => {
    const t = await kos(async uid => uid);
    try {
      expect(await t.post()).toEqual({ s: 200, j: { kaydedildi: true } });
      expect(t.cagrilar).toEqual(['u-1']);
      const ekle = t.sorgular.find(q => q.sql.startsWith('INSERT'));
      expect(JSON.parse(String(ekle?.p?.[2]))).toMatchObject({ companyId: 'u-1', userId: 'u-1' });
    } finally { await t.kapat(); }
  });
  it('çözücü BOŞ dönerse → 202 `kiraci-yok`, hiçbir şey yazılmaz', async () => {
    const t = await kos(async () => '');
    try {
      expect(await t.post()).toEqual({ s: 202, j: { kaydedildi: false, neden: 'kiraci-yok' } });
      expect(t.sorgular.filter(q => q.sql.startsWith('INSERT'))).toEqual([]);
    } finally { await t.kapat(); }
  });
});
