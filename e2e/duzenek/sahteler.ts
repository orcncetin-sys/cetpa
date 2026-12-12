/**
 * sahteler.ts — uçtan uca testlerin ortak sahteleri (`setupFiles`: her test dosyasından ÖNCE, aynı modül kaydında koşar).
 * Sahte olanlar yalnız süreç dışına çıkanlardır (zincir testleriyle AYNI küme): Firebase belirteç doğrulayıcısı, `pg` havuzu
 * (= süreç içi PGlite), pg-boss, node-cron, vite (dev ara katmanı), dotenv. Ürün koduna dokunulmaz.
 *
 * GÜVENLİK: koşu başına RASTGELE bir sır belirtece katılır ve sahte doğrulayıcıda denetlenir: sırrı bilmeyen kabul edilmez.
 * Belirteç gerçek belirteç biçimindedir (üç parça; `belirtec.ts`); doğrulayıcı yükü ayrıştırır.
 */
import { vi } from 'vitest';
import { randomBytes } from 'node:crypto';

const g = globalThis as Record<string, unknown>;
g.__e2eSir = randomBytes(24).toString('hex');

vi.mock('dotenv', () => ({ default: { config: () => ({ parsed: {} }) }, config: () => ({ parsed: {} }) }));
vi.mock('firebase-admin/auth', () => ({
  getAuth: () => ({
    verifyIdToken: async (t: string) => {
      const { belirtecCoz } = await import('./belirtec');
      const y = belirtecCoz(t);
      if (!y || y.sir !== (globalThis as Record<string, unknown>).__e2eSir) throw new Error('geçersiz belirteç');
      return { uid: y.uid, email: y.email, email_verified: y.email_verified };
    },
    revokeRefreshTokens: async () => undefined,
  }),
}));
vi.mock('pg-boss', () => ({
  PgBoss: class { on() {} async start() {} async createQueue() {} async work() {} async send() { return null; } async stop() {} },
}));
vi.mock('node-cron', () => ({ default: { schedule: () => ({ stop() {}, start() {} }), validate: () => true } }));
vi.mock('vite', () => ({ createServer: async () => ({ middlewares: (_q: unknown, _s: unknown, n: () => void) => n() }) }));
vi.mock('pg', async () => {
  const { PGlite } = await import('@electric-sql/pglite');
  const db = new PGlite();
  (globalThis as Record<string, unknown>).__e2ePg = db;
  const q = async (text: unknown, params?: unknown[]) => {
    let sql = String(text); let p = params;
    if (text && typeof text === 'object') { const o = text as { text: string; values?: unknown[] }; sql = o.text; p = o.values; }
    if (!p || p.length === 0) {
      const r = await db.exec(sql);
      const son = r[r.length - 1];
      if (!son) return { rows: [], rowCount: null };
      return { rows: son.rows, rowCount: son.affectedRows ?? son.rows.length };
    }
    const r = await db.query(sql, p);
    return { rows: r.rows, rowCount: r.affectedRows ?? r.rows.length };
  };
  class Pool { query = q; async connect() { return { query: q, release() {} }; } on() {} async end() {} }
  class Client { query = q; async connect() {} async end() {} on() {} }
  return { default: { Pool, Client }, Pool, Client };
});
