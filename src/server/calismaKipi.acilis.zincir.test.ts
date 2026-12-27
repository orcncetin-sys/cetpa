// @vitest-environment node
/**
 * calismaKipi — açılış bağlantısı: GERÇEK `server.ts`, kip `deneme` + ek taşımayan veritabanı adıyla içe aktarılınca süreç
 * `process.exit(1)` ile durur (şartname G1 deneme yalıtımı A2). `process.exit` fırlatan taklittir: içe aktarma orada kesilir.
 * Üretim kipi DEĞİLDİR (blok `NODE_ENV`'den bağımsız olmalı). Sahteler yalnız süreç dışına çıkanlar; denetim kalkarsa sunucu
 * açılır ve `afterAll` kapatır. Gerçek ortam dosyası yüklenmez (taklit yalnız iki uydurma değer kurar), dışarıya istek gitmez.
 */
import { describe, it, expect, afterAll, vi } from 'vitest';
import http from 'node:http';

// Kip ve veritabanı adresi YALNIZ ortam dosyası taklidinden gelir: açılış bloğu `dotenv.config()`'in önüne alınırsa kipi göremez,
// süreç açılır ve bu test kırmızı olur.
vi.mock('dotenv', () => {
  const config = () => {
    process.env.CETPA_KIP = 'deneme';
    process.env.DATABASE_URL = 'postgres://kullanici:uydurma-parola@vt.ornek.test/uydurma';
    return { parsed: {} };
  };
  return { default: { config }, config };
});
vi.mock('firebase-admin/auth', () => ({
  getAuth: () => ({ verifyIdToken: async () => { throw new Error('belirteç yok'); }, revokeRefreshTokens: async () => undefined }),
}));
vi.mock('pg-boss', () => ({
  PgBoss: class { on() {} async start() {} async createQueue() {} async work() {} async send() { return null; } async stop() {} },
}));
vi.mock('node-cron', () => ({ default: { schedule: () => ({ stop() {}, start() {} }), validate: () => true } }));
vi.mock('vite', () => ({ createServer: async () => ({ middlewares: (_q: unknown, _s: unknown, n: () => void) => n() }) }));
vi.mock('pg', () => {
  const q = async () => ({ rows: [], rowCount: 0 });
  class Pool { query = q; async connect() { return { query: q, release() {} }; } on() {} async end() {} }
  class Client { query = q; async connect() {} async end() {} on() {} }
  return { default: { Pool, Client }, Pool, Client };
});

const gercekFetch = globalThis.fetch;
const casus = vi.spyOn(http, 'createServer');

afterAll(async () => {
  for (const r of casus.mock.results) {
    const s = r.value as http.Server | undefined;
    if (s?.listening) { s.closeAllConnections(); await new Promise<void>(coz => s.close(() => coz())); }
  }
  casus.mockRestore();
  globalThis.fetch = gercekFetch;
  delete process.env.CETPA_KIP;
  delete process.env.DATABASE_URL;
});

describe('açılış — deneme kipi + ek taşımayan veritabanı adı', () => {
  it('`process.exit(1)`; sunucu kurulmaz; ileti adres ve parola taşımaz', { timeout: 240_000 }, async () => {
    process.env.PORT = '0';
    process.env.NODE_ENV = 'test';
    delete process.env.CETPA_KIP;
    process.env.LISTEN_HOST = '127.0.0.1';
    delete process.env.DATABASE_URL;
    process.env.SESSION_TOKEN_SECRET = 'sinama-sirri';
    globalThis.fetch = (async () => new Response('{}', { status: 200 })) as typeof fetch;
    const hata = vi.spyOn(console, 'error').mockImplementation(() => {});
    const cikis = vi.spyOn(process, 'exit').mockImplementation((kod => { throw new Error(`cikis ${String(kod)}`); }) as typeof process.exit);
    try {
      await expect(import('../../server.ts')).rejects.toThrow('cikis 1');
      expect(cikis).toHaveBeenCalledExactlyOnceWith(1);
      expect(casus).not.toHaveBeenCalled();
      const metin = hata.mock.calls.map(a => a.map(String).join(' ')).join('\n');
      expect(metin).toContain('_deneme ile bitmeli');
      expect(metin).not.toMatch(/uydurma-parola|ornek\.test/);
    } finally {
      cikis.mockRestore();
      hata.mockRestore();
    }
  });
});
