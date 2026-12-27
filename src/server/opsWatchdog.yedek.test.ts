// @vitest-environment node
/**
 * opsWatchdog.yedek.test.ts — bekçinin iki yedek satırı: `backup_db` (yerel tam dökümün yaşı ve sonucu) ve
 * `backup_tenants` (sunucu dışı firma yedeği). İkisi de GERÇEK giriş noktasından (`runOpsWatchdog`) koşar; döküm
 * klasörü geçici dizinde gerçek dosyalarla kurulur, `kiraciOrtami` ve `tamDokum` gerçektir. Ağ, TLS, `pg`, posta
 * sunucusu ve zamanlayıcı taklittir. Bütün kimlikler uydurmadır.
 */
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { initOpsWatchdog, runOpsWatchdog, type OpsDeps } from './opsWatchdog';
import type { AdminDbLike, AdminDocRef } from './adminDbTypes';

vi.mock('./smtpPosta.js', async (asil) => ({
  ...(await asil<typeof import('./smtpPosta')>()),
  postaSondasi: vi.fn(async () => ({ ok: true })), smtpIletiGonder: vi.fn(async () => ({ ok: true })), smtpDogrula: vi.fn(async () => ({ ok: true })),
}));
vi.mock('./zamanla.js', async (asil) => ({ ...(await asil<typeof import('./zamanla')>()), zamanla: vi.fn() }));
vi.mock('tls', async () => {
  const { EventEmitter } = await import('events');
  const connect = () => {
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

const GIZLI = 'gizli-ileti-uydurma';
const hata = (code: string) => Object.assign(new Error(`${GIZLI} /uydurma/yol`), { code });

const durum: {
  havuzVar: boolean;
  havuzHatasi: Error | null;
  /** `users` belgeleri; `Error` ise okuma düşer. */
  kullanicilar: Array<{ id: string; veri: Record<string, unknown> }> | Error;
  dbVar: boolean;
  damgalar: string[];
  ayarlar: Array<Record<string, unknown>>;
  damgaHatasi: Error | null;
} = { havuzVar: true, havuzHatasi: null, kullanicilar: [], dbVar: true, damgalar: [], ayarlar: [], damgaHatasi: null };

const havuz = {
  query: async (sql: string) => {
    if (sql.includes('SELECT DISTINCT')) {
      if (durum.damgaHatasi) throw durum.damgaHatasi;
      return { rows: durum.damgalar.map(cid => ({ cid })) };
    }
    if (sql.includes("coll = 'backupConfigs'")) return { rows: durum.ayarlar.map(data => ({ data })) };
    return { rows: [] };
  },
};
const sahteDb: AdminDbLike = {
  collection(ad: string) {
    const ref = (id: string): AdminDocRef => ({
      id, get: async () => ({ exists: false, id, data: () => undefined }),
      set: async () => undefined, update: async () => undefined, delete: async () => undefined,
    });
    const sorgu = {
      where: () => sorgu, orderBy: () => sorgu, limit: () => sorgu,
      get: async () => {
        if (ad !== 'users') return { docs: [], empty: true, size: 0 };
        const k = durum.kullanicilar;
        if (k instanceof Error) throw k;
        const docs = k.map(b => ({ id: b.id, exists: true, data: () => b.veri, ref: ref(b.id) }));
        return { docs, empty: docs.length === 0, size: docs.length };
      },
    };
    return { ...sorgu, doc: (id?: string) => ref(id ?? 'yeni'), add: async () => ref('yeni') };
  },
  batch: () => ({ set: () => undefined, update: () => undefined, delete: () => undefined, commit: async () => undefined }),
};
const BAGIMLILIKLAR: OpsDeps = {
  getPgPool: () => { if (durum.havuzHatasi) throw durum.havuzHatasi; return durum.havuzVar ? havuz : null; },
  getAdminDb: () => (durum.dbVar ? sahteDb : null),
  pgServerTimestamp: () => 'taklit-zaman',
  getMikroCreds: async () => null,
  getCachedExchangeRates: () => null,
  getAiHealthProbe: () => null,
  serverTenantId: async () => '',
  magazaPanelYapilandirmasi: () => ({ anahtarVar: true, donusVar: true }),
  magazaBayiYapilandirmasi: () => ({ anahtarVar: true, donusVar: true }),
};

/** Koşunun tek bir satırı; satırın TAM BİR kez eklendiğini de doğrular. */
async function satir(anahtar: 'backup_db' | 'backup_tenants') {
  const { checks } = await runOpsWatchdog();
  const bulunan = checks.filter(c => c.key === anahtar);
  expect(bulunan).toHaveLength(1);
  return bulunan[0];
}

beforeAll(() => {
  vi.useFakeTimers();
  initOpsWatchdog(BAGIMLILIKLAR);
  vi.clearAllTimers();
  vi.useRealTimers();
});

let kok = '';
let tam = '';
beforeEach(() => {
  kok = fs.mkdtempSync(path.join(os.tmpdir(), 'bekci-yedek-'));
  tam = path.join(kok, 'tam');
  // Değer içe aktarımdan SONRA verilir: modül sabitine alınsaydı testler onu görmezdi.
  vi.stubEnv('BACKUP_DIR', kok);
  vi.stubEnv('SERVER_TENANT_COMPANY_ID', undefined);
  vi.stubEnv('MIKRO_CRON_COMPANY_ID', undefined);
  durum.havuzVar = true;
  durum.havuzHatasi = null;
  durum.dbVar = true;
  durum.kullanicilar = [];
  durum.damgalar = [];
  durum.ayarlar = [];
  durum.damgaHatasi = null;
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
  // Bekçinin öteki kontrolleri (bant genişliği, kur, yapay zekâ) ağa çıkmasın: her koşu gerçek indirme / yükleme yapardı.
  vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('taklit: ağ yok'); }));
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  fs.rmSync(kok, { recursive: true, force: true });
});

const SAAT = 3_600_000;
function dokumYaz(ad = 'cetpa_tam_uydurma.dump', saatOnce = 5, bayt = 20 * 1024): void {
  fs.mkdirSync(tam, { recursive: true });
  const yol = path.join(tam, ad);
  fs.writeFileSync(yol, Buffer.alloc(bayt));
  const zaman = new Date(Date.now() - saatOnce * SAAT);
  fs.utimesSync(yol, zaman, zaman);
}
const durumYaz = (icerik: string): void => { fs.mkdirSync(tam, { recursive: true }); fs.writeFileSync(path.join(tam, 'durum.json'), icerik); };

describe('bekçi `backup_db` — yerel tam döküm', () => {
  it('taze döküm ve `tamam` durumu: yeşil; yalnız `cetpa_tam_*.dump` dosyaları sayılır', async () => {
    dokumYaz('cetpa_tam_a.dump', 5);
    dokumYaz('cetpa_tam_b.dump', 29);
    dokumYaz('cetpa_tam_c.dump.tmp', 1);
    dokumYaz('baska_dosya.dump', 1);
    fs.mkdirSync(path.join(tam, 'cetpa_tam_klasor.dump'));
    durumYaz(JSON.stringify({ zaman: new Date(Date.now() - 5 * SAAT).toISOString(), sonuc: 'tamam' }));
    const s = await satir('backup_db');
    expect(s.ok).toBe(true);
    expect(s.detail).toBe('son döküm 5 saat önce, 0.0 MB; tutulan 2 döküm, toplam 0.0 MB');
  });

  it('klasör yok: kırmızı «yok»', async () => {
    const s = await satir('backup_db');
    expect(s).toMatchObject({ ok: false, detail: 'döküm yok; gece görevi henüz koşmadı ya da döküm üretmedi' });
  });

  it('döküm yok, durum hata sınıfı: nedeni yazar', async () => {
    durumYaz(JSON.stringify({ zaman: new Date().toISOString(), sonuc: 'pg_dump-yok' }));
    expect(await satir('backup_db')).toMatchObject({ ok: false, detail: 'döküm yok; pg_dump bulunamadı' });
  });

  it('`tam` bir dosya (ENOTDIR): kırmızı «okunamadı», ayrıntıda yol yok', async () => {
    fs.writeFileSync(tam, 'x');
    const s = await satir('backup_db');
    expect(s).toMatchObject({ ok: false, detail: 'yedek klasörü okunamadı (hizmet hesabının izni)' });
    expect(s.detail).not.toContain(kok);
  });

  // Yönetici (root) izin bitlerinden etkilenmez: orada bu yol kurulamaz.
  it.skipIf(process.platform === 'win32' || process.getuid?.() === 0)('`tam` okuma izni yok (EACCES): kırmızı «okunamadı», «döküm yok» DEĞİL', async () => {
    fs.mkdirSync(tam);
    fs.chmodSync(tam, 0o000);
    try {
      const s = await satir('backup_db');
      expect(s).toMatchObject({ ok: false, detail: 'yedek klasörü okunamadı (hizmet hesabının izni)' });
    } finally {
      fs.chmodSync(tam, 0o700);
    }
  });

  it.each([
    ['yarım', '{"zaman":"2026-'],
    ['nesne değil', '"tamam"'],
    ['null', 'null'],
    ['dizi', '[]'],
    ['sonuc dizge değil', '{"zaman":"2030-01-01T00:00:00.000Z","sonuc":5}'],
    ['zaman yok', '{"sonuc":"disk-yetersiz"}'],
  ])('bozuk `durum.json` (%s) + taze döküm: yeşil «durum kaydı yok»', async (_ad, icerik) => {
    dokumYaz();
    durumYaz(icerik);
    const s = await satir('backup_db');
    expect(s.ok).toBe(true);
    expect(s.detail.endsWith('; durum kaydı yok')).toBe(true);
  });

  it('listeleme ile okuma arasında silinen dosya atlanır; başka kodda «okunamadı»', async () => {
    dokumYaz('cetpa_tam_a.dump', 5);
    dokumYaz('cetpa_tam_b.dump', 6);
    const asil = fs.statSync.bind(fs);
    let kod = 'ENOENT';
    vi.spyOn(fs, 'statSync').mockImplementation(((yol: fs.PathLike) => {
      if (String(yol).endsWith('cetpa_tam_a.dump')) throw hata(kod);
      return asil(yol);
    }) as typeof fs.statSync);
    const atlanan = await satir('backup_db');
    expect(atlanan.ok).toBe(true);
    expect(atlanan.detail).toContain('tutulan 1 döküm');
    kod = 'EPERM';
    expect(await satir('backup_db')).toMatchObject({ ok: false, detail: 'yedek klasörü okunamadı (hizmet hesabının izni)' });
  });

  it('havuz yok: yeşil «atlandı»; havuz okuyucusu fırlarsa yalnız kod yazılır', async () => {
    durum.havuzVar = false;
    expect(await satir('backup_db')).toMatchObject({ ok: true, detail: 'deps().getPgPool() yok, atlandı' });
    durum.havuzHatasi = hata('ECONNREFUSED');
    expect(await satir('backup_db')).toMatchObject({ ok: false, detail: 'kontrol edilemedi: ECONNREFUSED' });
  });

  it('`backup_db` satırı `backup_tenants` satırından hemen önce gelir', async () => {
    const anahtarlar = (await runOpsWatchdog()).checks.map(c => c.key);
    expect(anahtarlar.indexOf('backup_tenants')).toBe(anahtarlar.indexOf('backup_db') + 1);
  });
});

const FIRMA = 'firma-uydurma-a';
const IKINCI = 'firma-uydurma-b';
const ESKI = ['damga-uydurma-1', 'damga-uydurma-2'];
const yonetici = (id: string) => ({ id, veri: { role: 'Admin' } });
const ayar = (cid: string, ek: Record<string, unknown> = {}) => ({
  companyId: cid, rcloneRemote: 'uzak:yedek', lastStatus: 'ok', lastRunAt: new Date(Date.now() - 2 * SAAT).toISOString(), ...ek,
});
const SON_EK = 'sunucu dışı kopya, yerel döküm için "Yerel tam döküm" satırı';
function kimlikYok(detail: string): void {
  for (const kimlik of [FIRMA, IKINCI, ...ESKI, 'yabanci-uydurma']) expect(detail).not.toContain(kimlik);
}

describe('bekçi `backup_tenants` — gerçek firmalar, kimliksiz ayrıntı', () => {
  beforeEach(() => {
    durum.kullanicilar = [yonetici(FIRMA), { id: 'yabanci-uydurma', veri: { name: 'rolsüz' } }];
    durum.damgalar = [FIRMA, ...ESKI];
    durum.ayarlar = [ayar(FIRMA)];
  });

  it('rollü tek firma (taze) + iki eski damga: yeşil, yalnız adet', async () => {
    const s = await satir('backup_tenants');
    expect(s).toMatchObject({ ok: true, detail: `1 firma: 1 taze, 0 kurulum yok, 0 bayat, 0 hatalı, 0 kapalı; +2 eski damga; ${SON_EK}` });
    kimlikYok(s.detail);
  });

  it('ortamdaki sunucu kiracısı da kümeye girer', async () => {
    vi.stubEnv('SERVER_TENANT_COMPANY_ID', IKINCI);
    const s = await satir('backup_tenants');
    expect(s.ok).toBe(false);
    expect(s.detail).toContain('2 firma: 1 taze, 1 kurulum yok');
    kimlikYok(s.detail);
  });

  it.each([
    ['kurulumsuz (kayıt yok)', [], '1 kurulum yok'],
    ['hedefi boş', [ayar(FIRMA, { rcloneRemote: '' })], '1 kurulum yok'],
    ['bayat', [ayar(FIRMA, { lastRunAt: new Date(Date.now() - 27 * SAAT).toISOString() })], '1 bayat'],
    ['hiç koşmamış', [ayar(FIRMA, { lastRunAt: undefined })], '1 bayat'],
    ['hatalı', [ayar(FIRMA, { lastStatus: 'error' })], '1 hatalı'],
  ])('%s firma: kırmızı, kimlik yok', async (_ad, ayarlar, parca) => {
    durum.ayarlar = ayarlar;
    const s = await satir('backup_tenants');
    expect(s.ok).toBe(false);
    expect(s.detail).toContain(parca);
    kimlikYok(s.detail);
  });

  it('`enabled: false` ve hedefi boş firma: bilerek kapalı, kırmızı değil', async () => {
    durum.ayarlar = [ayar(FIRMA, { enabled: false, rcloneRemote: '', lastStatus: 'error' })];
    const s = await satir('backup_tenants');
    expect(s.ok).toBe(true);
    expect(s.detail).toContain('0 kurulum yok, 0 bayat, 0 hatalı, 1 kapalı');
  });

  it('hedef durumdan önce bakılır: hedefi boş ve son koşusu hatalı firma «kurulum yok» sayılır', async () => {
    durum.ayarlar = [ayar(FIRMA, { rcloneRemote: '', lastStatus: 'error' })];
    expect((await satir('backup_tenants')).detail).toContain('1 kurulum yok, 0 bayat, 0 hatalı');
  });

  it('son koşu tam 26 saat önceyse bayat, bir dakika daha yeniyse taze', async () => {
    const simdi = Date.parse('2030-01-02T12:00:00.000Z');
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(simdi);
    try {
      durum.ayarlar = [ayar(FIRMA, { lastRunAt: new Date(simdi - 26 * SAAT).toISOString() })];
      expect((await satir('backup_tenants')).detail).toContain('0 taze, 0 kurulum yok, 1 bayat');
      durum.ayarlar = [ayar(FIRMA, { lastRunAt: new Date(simdi - 26 * SAAT + 60_000).toISOString() })];
      expect((await satir('backup_tenants')).detail).toContain('1 taze, 0 kurulum yok, 0 bayat');
    } finally {
      vi.useRealTimers();
    }
  });

  it('firma kümesi boş: kırmızı (eski damgalar firma sayılmaz)', async () => {
    durum.kullanicilar = [{ id: 'yabanci-uydurma', veri: {} }];
    expect(await satir('backup_tenants')).toMatchObject({ ok: false, detail: 'firma kümesi boş' });
  });

  it('`users` okuması fırlar ya da AdminDb yok: kırmızı, hata iletisi yok', async () => {
    durum.kullanicilar = hata('EUYDURMA');
    expect(await satir('backup_tenants')).toMatchObject({ ok: false, detail: 'kullanıcı kaydı okunamadı' });
    durum.dbVar = false;
    expect(await satir('backup_tenants')).toMatchObject({ ok: false, detail: 'kullanıcı kaydı okunamadı' });
  });

  it('sorgu düşerse yalnız hata kodu yazılır', async () => {
    durum.damgaHatasi = hata('42P01');
    expect(await satir('backup_tenants')).toMatchObject({ ok: false, detail: 'kontrol edilemedi: 42P01' });
  });
});
