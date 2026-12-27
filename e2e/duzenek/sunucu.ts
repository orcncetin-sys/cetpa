/**
 * sunucu.ts — GERÇEK `server.ts`'i üretim kipinde, süreç içinde, yalnız 127.0.0.1'de ayağa kaldırır (zincir testleriyle aynı düzenek:
 * sahtelerin hepsi `sahteler.ts`'te). Gerçek CSP, gerçek statik sunum (`dist`), SPA yedeği, HSTS, `Secure` çerez.
 * Canlıya, Firebase'e, Mikro'ya istek YOK: dışarı giden `fetch` yerel sahtedir.
 *
 * Dosya = sunucu ömrü: her `*.e2e.test.ts` dosyası `sunucuBaslat`ı BİR kez çağırır (modül kaydı dosya başına tazedir).
 */
import http from 'node:http';
import net from 'node:net';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { vi } from 'vitest';
import { KOK } from './yollar';

export interface Pg { query: (sql: string, p?: unknown[]) => Promise<{ rows: Array<Record<string, unknown>> }> }

export interface Sunucu {
  port: number;
  /** Sunucunun gerçekten dinlediği adres (güvenlik ölçüsü: `127.0.0.1`). */
  adres: string;
  pg: Pg;
  /** Koşu sırrı (belirtece katılır; `sahteler.ts`). */
  sir: string;
  /** Sunucunun `console.error` / `console.warn` çıktısı: «E ...» / «W ...» (süreç içi). */
  konsol: string[];
  kapat: () => Promise<void>;
}

export const bekle = async (kosul: () => boolean | Promise<boolean>, ms: number, ne: string): Promise<void> => {
  const son = Date.now() + ms;
  while (Date.now() < son) { if (await kosul()) return; await new Promise(r => setTimeout(r, 50)); }
  throw new Error(`beklenen olmadı (${ms} ms): ${ne}`);
};

export async function sunucuBaslat(): Promise<Sunucu> {
  const g = globalThis as Record<string, unknown>;
  const yuklemeDizini = fs.mkdtempSync(path.join(os.tmpdir(), 'e2e-yukleme-'));
  process.env.PORT = '0';
  process.env.NODE_ENV = 'production';
  process.env.DATABASE_URL = 'postgres://sinama/yok';
  // Oturum çerezi imza sırrı koşu başına rastgele: depoda sabit sır yok.
  process.env.SESSION_TOKEN_SECRET = randomBytes(24).toString('hex');
  process.env.UPLOAD_DIR = yuklemeDizini;
  delete process.env.SUPER_ADMIN_EMAILS;
  delete process.env.CETPA_KIP;
  for (const ad of Object.keys(process.env)) {
    if (/^(STRIPE|RESEND|LUCA|SHOPIFY|SMTP|GEMINI|ANTHROPIC|MIKRO|IYZICO|TRENDYOL|HEPSIBURADA|DHL|UPS|FEDEX|YURTICI|MNG|ARAS|WHATSAPP|FIREBASE|GOOGLE_APPLICATION|OPS_|SERVER_TENANT_)/.test(ad)) delete process.env[ad];
  }

  // Çalışma dizini: sunucu `dist`i `process.cwd()` altında arar. Dizin dosyanın konumuna göre kurulur.
  // TUZAK (ölçüldü): SPA yedeği `res.sendFile(<mutlak yol>)` ile verilir; Express `send`, yolda noktayla başlayan bir dizin
  // (`~/.cache/...`) görürse 404 döner. Yalnız böyle bir yolda (CI'da ve canlıda yol noktasız: devreye GİRMEZ) `dist` bağıyla
  // noktasız geçici bir çalışma dizinine geçilir; kapanışta geri dönülür. `process.chdir` yalnız `forks` havuzunda çalışır.
  const eskiCwd = process.cwd();
  let gecici: string | undefined;
  if (KOK.split(path.sep).some(p => p.length > 1 && p.startsWith('.'))) {
    gecici = fs.mkdtempSync(path.join(os.tmpdir(), 'e2e-kok-'));
    fs.symlinkSync(path.join(KOK, 'dist'), path.join(gecici, 'dist'));
    process.chdir(gecici);
  } else if (eskiCwd !== KOK) {
    process.chdir(KOK);
  }
  const gercekFetch = globalThis.fetch;
  globalThis.fetch = (async () => new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } })) as typeof fetch;

  const konsol: string[] = [];
  const hata = vi.spyOn(console, 'error').mockImplementation((...a: unknown[]) => { konsol.push('E ' + a.map(String).join(' ')); });
  const uyari = vi.spyOn(console, 'warn').mockImplementation((...a: unknown[]) => { konsol.push('W ' + a.map(String).join(' ')); });

  // Dinleme çağrısı sarmalanır: ürün kodu `app.listen(PORT, "0.0.0.0")` der; burada host yalnız 127.0.0.1'e çevrilir (kapanışta geri alınır).
  const asilDinle = net.Server.prototype.listen;
  net.Server.prototype.listen = function listen(this: net.Server, ...a: unknown[]): net.Server {
    if (a[1] === '0.0.0.0' || a[1] === '::') a[1] = '127.0.0.1';
    return (asilDinle as (...x: unknown[]) => net.Server).apply(this, a);
  } as typeof net.Server.prototype.listen;
  const dinleyiciCasusu = vi.spyOn(http, 'createServer');
  try {
    await import('../../server.ts');
    await bekle(() => dinleyiciCasusu.mock.results.some(r => r.type === 'return'), 150_000, 'sunucu dinleyicisi kuruldu');
  } catch (e) {
    net.Server.prototype.listen = asilDinle; dinleyiciCasusu.mockRestore(); throw e;
  }
  const cagri = dinleyiciCasusu.mock.calls.findIndex(a => typeof a[0] === 'function');
  const sunucu = dinleyiciCasusu.mock.results[cagri].value as http.Server;
  dinleyiciCasusu.mockRestore();
  await bekle(() => sunucu.listening === true, 30_000, 'sunucu dinliyor');
  const { address, port } = sunucu.address() as AddressInfo;
  if (address !== '127.0.0.1') { sunucu.closeAllConnections(); sunucu.close(); net.Server.prototype.listen = asilDinle; throw new Error(`sunucu yalnız 127.0.0.1'i dinlemeli, dinlenen adres: ${address}`); }
  const pg = g.__e2ePg as Pg;
  await bekle(async () => {
    const r = await pg.query("SELECT to_regclass('docs') AS d, to_regclass('mfa_secrets') AS m");
    return !!(r.rows[0].d && r.rows[0].m);
  }, 60_000, 'tablolar hazır');

  return {
    port, adres: address, pg, sir: String(g.__e2eSir), konsol,
    kapat: async () => {
      // Önce açık bağlantılar (SSE akışı `close()`'u asılı bırakır), sonra dinleyici.
      sunucu.closeAllConnections();
      await new Promise<void>(coz => sunucu.close(() => coz()));
      net.Server.prototype.listen = asilDinle;
      globalThis.fetch = gercekFetch;
      if (gecici) { fs.rmSync(gecici, { recursive: true, force: true }); }
      if (process.cwd() !== eskiCwd) process.chdir(eskiCwd);
      hata.mockRestore(); uyari.mockRestore();
      fs.rmSync(yuklemeDizini, { recursive: true, force: true });
    },
  };
}
