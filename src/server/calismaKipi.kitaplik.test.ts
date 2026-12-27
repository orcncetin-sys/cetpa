// @vitest-environment node
/**
 * Deneme kipi boğazları (şartname G1 deneme yalıtımı A3, madde 6–9): bekçi ve disk nöbetçisi, ticaret ajanı istemcisi, yedek
 * betikleri ve kimlik deposu ikinci katı. Davranış boğazları İKİ yönde sınanır; ağa çıkılmaz.
 */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type { Express, Request, Response } from 'express';
import { kodSatirlari } from '../test/kaynakTarama';
import { diskNobetcisi, initOpsWatchdog, runOpsWatchdog, runOpsWatchdogAndAlert, type OpsDeps } from './opsWatchdog';
import { isGunu } from './zamanla';
import type { AdminDbLike, AdminDocRef } from './adminDbTypes';
import { ticaretAjaniRoutes, type TicaretAjaniCtx } from './routes/ticaretAjaniRoutes';

const sahte = await vi.hoisted(async () => {
  const fsm = await import('node:fs');
  const osm = await import('node:os');
  const yol = await import('node:path');
  // Günlük budaması gerçekten aday bulsun: bütçesi aşılmış geçici bir klasör (modül klasörü yüklenirken okur).
  const gunlukDizini = fsm.mkdtempSync(yol.join(osm.tmpdir(), 'kip-gunluk-'));
  fsm.writeFileSync(yol.join(gunlukDizini, 'service-err-eski.log'), 'x'.repeat(4096));
  process.env.CETPA_LOG_DIR = gunlukDizini;
  process.env.CETPA_LOG_BUDGET_MB = '0.000001';
  return { gunlukDizini, tlsBaglan: vi.fn(), anthropicKur: vi.fn(), anthropicCagri: vi.fn() };
});
vi.mock('tls', async () => {
  const { EventEmitter } = await import('node:events');
  const connect = (...a: unknown[]) => {
    sahte.tlsBaglan(...a);
    const soket = new EventEmitter();
    queueMicrotask(() => soket.emit('error', new Error('taklit: TLS yok')));
    return soket;
  };
  return { default: { connect }, connect };
});
vi.mock('pg', () => {
  class Client {
    connect() { return Promise.reject(new Error('taklit: bağlantı yok')); }
    end() { return Promise.resolve(); }
  }
  return { default: { Client }, Client };
});
vi.mock('./pgShim.js', () => ({ broadcastDocChange: vi.fn() }));
vi.mock('@anthropic-ai/sdk', () => ({
  default: class { messages = { parse: sahte.anthropicCagri }; constructor() { sahte.anthropicKur(); } },
}));

const deneme = (): void => { vi.stubEnv('CETPA_KIP', 'deneme'); };
afterAll(() => fs.rmSync(sahte.gunlukDizini, { recursive: true, force: true }));

// ── Bekçi ve disk nöbetçisi ────────────────────────────────────────────────────────────────────────────────────────────────
const yazilan: string[] = [];
const sahteDb: AdminDbLike = {
  collection(ad: string) {
    const ref = (id: string): AdminDocRef => ({
      id, get: async () => ({ exists: false, id, data: () => undefined }),
      set: async () => { yazilan.push(`${ad}/${id}`); }, update: async () => undefined, delete: async () => undefined,
    });
    const sorgu = { where: () => sorgu, orderBy: () => sorgu, limit: () => sorgu, get: async () => ({ docs: [], empty: true, size: 0 }) };
    return { ...sorgu, doc: (id?: string) => ref(id ?? 'yeni'), add: async () => ref('yeni') };
  },
  batch: () => ({ set: () => undefined, update: () => undefined, delete: () => undefined, commit: async () => undefined }),
};
const havuzIstegi = vi.fn(() => null);
const BAGIMLILIKLAR: OpsDeps = {
  getPgPool: havuzIstegi,
  getAdminDb: () => sahteDb,
  pgServerTimestamp: () => 'taklit-zaman',
  getMikroCreds: async () => null,
  getCachedExchangeRates: () => null,
  getAiHealthProbe: () => null,
  serverTenantId: async () => 'kiraci-1',
  magazaPanelYapilandirmasi: () => ({ anahtarVar: true, donusVar: true }),
  magazaBayiYapilandirmasi: () => ({ anahtarVar: true, donusVar: true }),
};

describe('bekçi ve disk nöbetçisi', () => {
  const ag = vi.fn(async () => new Response('{}', { status: 200 }));
  let statfs: ReturnType<typeof vi.spyOn>;
  let sil: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    vi.stubEnv('CETPA_KIP', undefined);
    vi.stubEnv('MAGAZA_BILDIRIM', 'kapali');   // posta kapalı: hiçbir posta sunucusuna bağlantı açılmaz
    vi.stubEnv('APP_URL', 'https://ornek.test');
    vi.stubGlobal('fetch', ag);
    for (const y of ['log', 'warn', 'error'] as const) vi.spyOn(console, y).mockImplementation(() => undefined);
    statfs = vi.spyOn(fs.promises, 'statfs').mockResolvedValue({ blocks: 1000, bsize: 4096, bavail: 10 } as never);   // %1 boş
    sil = vi.spyOn(fs.promises, 'unlink').mockResolvedValue(undefined);
    vi.useFakeTimers({ toFake: ['setTimeout'] });
    vi.spyOn(globalThis, 'setTimeout');
    initOpsWatchdogSessiz();
    vi.useRealTimers();
    yazilan.length = 0;
    havuzIstegi.mockClear();
  });
  afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.restoreAllMocks(); vi.clearAllMocks(); });

  /** Bağımlılıkları bağlar; kayıt yan etkileri (cron, 30 sn'lik ilk ölçüm) deneme kipinde hiç oluşmaz. */
  function initOpsWatchdogSessiz(): void {
    vi.stubEnv('CETPA_KIP', 'deneme');
    initOpsWatchdog(BAGIMLILIKLAR);
    vi.stubEnv('CETPA_KIP', undefined);
  }

  it('deneme: `runOpsWatchdog` hiçbir denetim koşturmaz ve `opsChecks` yazmaz', async () => {
    deneme();
    await expect(runOpsWatchdog()).resolves.toEqual({ date: isGunu(new Date()), ok: false, checks: [], stockRatio: null });
    expect(ag).not.toHaveBeenCalled();
    expect(sahte.tlsBaglan).not.toHaveBeenCalled();
    expect(statfs).not.toHaveBeenCalled();
    expect(havuzIstegi).not.toHaveBeenCalled();
    expect(yazilan).toEqual([]);
  });

  it('deneme: `runOpsWatchdogAndAlert` atlandı döner', async () => {
    vi.stubEnv('OPS_ALERT_ALWAYS', 'true');
    deneme();
    await expect(runOpsWatchdogAndAlert()).resolves.toEqual({ sonuc: 'atlandi' });
    expect(ag).not.toHaveBeenCalled();
    expect(yazilan).toEqual([]);
  });

  it.each([false, true])('deneme: `diskNobetcisi(%s)` ölçmez, budamaz', async zorla => {
    deneme();
    await expect(diskNobetcisi(zorla)).resolves.toEqual({
      freeGB: 0, totalGB: 0, freePct: 0, seviye: 'BILINMIYOR', postaDenendi: false, atlandi: 'kapali',
    });
    expect(statfs).not.toHaveBeenCalled();
    expect(sil).not.toHaveBeenCalled();
  });

  it('kip tanımsız: bekçi denetimleri koşar, sertifikaya bağlanır ve `opsChecks` yazar', async () => {
    const r = await runOpsWatchdog();
    expect(r.checks.length).toBeGreaterThan(5);
    expect(sahte.tlsBaglan).toHaveBeenCalledWith(expect.objectContaining({ port: 443 }), expect.any(Function));
    expect(yazilan).toEqual([`opsChecks/${r.date}`]);
  });

  it('kip tanımsız: disk nöbetçisi ölçer ve dar diskte döndürülmüş günlüğü siler', async () => {
    const r = await diskNobetcisi();
    expect(r.seviye).toBe('KRITIK');
    expect(statfs).toHaveBeenCalled();
    expect(sil).toHaveBeenCalledWith(path.join(sahte.gunlukDizini, 'service-err-eski.log'));
  });
});

// ── Ticaret ajanı: sağlayıcı istemcisi ─────────────────────────────────────────────────────────────────────────────────────
describe('ticaret ajanı `istemci()`', () => {
  const gemini = vi.fn(async () => null);
  let isle: ((req: Request, res: Response) => Promise<unknown>) | undefined;

  beforeEach(() => {
    vi.stubEnv('CETPA_KIP', undefined);
    vi.stubEnv('ANTHROPIC_API_KEY', 'uydurma-anahtar');
    for (const y of ['log', 'warn', 'error'] as const) vi.spyOn(console, y).mockImplementation(() => undefined);
    sahte.anthropicCagri.mockResolvedValue({
      parsed_output: { ozet: 'özet', oneriler: [], riskNotlari: [] }, stop_reason: 'end_turn',
    });
    const gec = (_q: unknown, _s: unknown, n: () => void) => n();
    const C: TicaretAjaniCtx = {
      requireAuth: gec, requireMfaVerified: gec, requireCollectionAccess: () => gec,
      reqCompanyId: async () => 'KIRACI-A', reqActor: () => ({ uid: 'u1', email: 'u@ornek.test' }),
      writeAuditLog: async () => undefined,
      loadCompanyDocs: async (coll: string) => coll === 'inventoryMovements'
        ? [{ sth_stok_kod: 'A1', sth_cari_kodu: 'C1', sth_miktar: 3, sth_tarih: '2026-11-01', sth_evraktip: 4, sth_tip: 1, sth_normal_iade: 0 }]
        : coll === 'inventory' ? [{ sku: 'A1', name: 'Ürün A1', stockLevel: 1 }] : [],
      getPgPool: () => null, resolveGeminiModel: () => 'sahte-model', resolveGeminiClient: gemini,
    } as unknown as TicaretAjaniCtx;
    const app = {
      get: () => undefined,
      post: (yol: string, ...z: unknown[]) => { if (yol === '/api/ai/satis-ajani') isle = z[z.length - 1] as typeof isle; },
    } as unknown as Express;
    ticaretAjaniRoutes(app, C);
  });
  afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); vi.clearAllMocks(); });

  const cagir = async (): Promise<{ kod: number; govde: Record<string, unknown> }> => {
    const y = {
      kod: 200, govde: {} as Record<string, unknown>,
      status(n: number) { y.kod = n; return y; }, json(g: Record<string, unknown>) { y.govde = g; return y; },
    };
    if (!isle) throw new Error('rota kaydedilmedi');
    await isle({ body: { cariKod: 'C1' } } as Request, y as unknown as Response);
    return y;
  };

  it('deneme: anahtar olsa da istemci kurulmaz, «yapılandırılmamış» 503', async () => {
    deneme();
    const y = await cagir();
    expect(y.kod).toBe(503);
    expect(String(y.govde.error)).toContain('AI yapılandırılmamış');
    expect(sahte.anthropicKur).not.toHaveBeenCalled();
    expect(sahte.anthropicCagri).not.toHaveBeenCalled();
  });

  it('kip tanımsız: istemci kurulur ve model çağrılır', async () => {
    const y = await cagir();
    expect(y.kod, JSON.stringify(y.govde)).toBe(200);
    expect(sahte.anthropicKur).toHaveBeenCalledTimes(1);
    expect(sahte.anthropicCagri).toHaveBeenCalledTimes(1);
  });
});

// ── Yedek betikleri ────────────────────────────────────────────────────────────────────────────────────────────────────────
const BETIKLER = ['backup-tenants.mjs', 'backup-db-offsite.mjs', 'backup-setup.mjs'] as const;
const betikYolu = (ad: string): string => path.resolve(__dirname, '../../scripts', ad);
// Alt süreç geçici dizinde koşar; yükleyici bu yüzden mutlak adresle verilir.
const YUKLEYICI = pathToFileURL(createRequire(import.meta.url).resolve('tsx')).href;
const KIP_SATIRI = /^if \(process\.env\.CETPA_KIP === 'deneme'\) \{ console\.log\(.*\); process\.exit\(0\); \}$/;

describe('yedek betikleri', () => {
  let dizin: string;
  beforeEach(() => { dizin = fs.mkdtempSync(path.join(os.tmpdir(), 'kip-yedek-')); });
  afterEach(() => fs.rmSync(dizin, { recursive: true, force: true }));

  /** Ortam SIFIRDAN kurulur; çalışma klasörü boş geçici dizindir (depo ortam dosyası yüklenmez). */
  const kos = (ad: string, ortam: Record<string, string>) => spawnSync(process.execPath, ['--import', YUKLEYICI, betikYolu(ad)], {
    cwd: dizin, encoding: 'utf8', timeout: 60_000, env: { PATH: process.env.PATH, ...ortam } as unknown as NodeJS.ProcessEnv,
  });

  it.each(BETIKLER)('%s — deneme + boş ortam: tek satır, çıkış 0, hiçbir klasör / dosya oluşmaz', ad => {
    const r = kos(ad, { CETPA_KIP: 'deneme' });
    expect([r.status, r.stderr]).toEqual([0, '']);
    // `dotenv`'in kendi bilgi satırı (bir betikte `quiet` yok) betiğin çıktısı sayılmaz.
    expect(r.stdout.trim().split('\n').filter(l => !l.startsWith('[dotenv'))).toEqual([expect.stringContaining('CETPA_KIP=deneme')]);
    expect(fs.readdirSync(dizin)).toEqual([]);
  }, 90_000);

  it.each(BETIKLER)('%s — kip ortam dosyasından gelse de, veritabanı ve yedek klasörü verilmişken de çıkar', ad => {
    fs.writeFileSync(path.join(dizin, '.env'), 'CETPA_KIP=deneme\n');
    const r = kos(ad, { DATABASE_URL: 'postgresql://sinama:uydurma@127.0.0.1:1/sinama_deneme', BACKUP_DIR: path.join(dizin, 'yedek') });
    expect([r.status, r.stderr]).toEqual([0, '']);
    expect(fs.readdirSync(dizin)).toEqual(['.env']);
  }, 90_000);

  it.each(BETIKLER)('%s — kip tanımsız: bugünkü yol (boş ortamda veritabanı adresi ister)', ad => {
    const r = kos(ad, {});
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('DATABASE_URL eksik.');
  }, 90_000);

  it.each(BETIKLER)('ÇİT: %s — kip satırı bir kez, ortam dosyası yüklendikten sonra ve ilk işlemden önce', ad => {
    const satirlar = kodSatirlari(betikYolu(ad));
    const no = (desen: RegExp): number[] => satirlar.filter(s => desen.test(s.kod.trim())).map(s => s.n);
    const kip = no(KIP_SATIRI);
    expect(kip).toHaveLength(1);
    expect(kip[0]).toBeGreaterThan(no(/^dotenv\.config\(/)[0]);
    const islemler = no(/mkdirSync\(|new pg\.(Pool|Client)\(|execFileAsync\(|initializeApp\(|DATABASE_URL = /);
    expect(islemler.length).toBeGreaterThan(0);
    // İşlev gövdelerindeki çağrılar da sonradadır: bu betiklerde ortam dosyasından önce işlem yoktur.
    expect(Math.min(...islemler)).toBeGreaterThan(kip[0]);
  });
});

// ── Kimlik deposu: ikinci kat ──────────────────────────────────────────────────────────────────────────────────────────────
// Davranış testi YOK: uçlardaki birinci kat bu satırlardan önce döner. Üç satırı bu kaynak çiti sabitler.
describe('ÇİT: `authYonetimi` üç yöntemi kipi ÇAĞRI anında okur', () => {
  it.each([
    'createUser: (d) => denemeMi() ? Promise.reject(new DenemeKipiHatasi()) : getAuth().createUser(d),',
    'deleteUser: (uid) => denemeMi() ? Promise.reject(new DenemeKipiHatasi()) : getAuth().deleteUser(uid),',
    'generatePasswordResetLink: (email) => denemeMi() ? Promise.reject(new DenemeKipiHatasi()) : getAuth().generatePasswordResetLink(email),',
  ])('%s', satir => {
    expect(kodSatirlari(path.resolve(__dirname, '../../server.ts')).filter(s => s.kod.trim() === satir)).toHaveLength(1);
  });
});
