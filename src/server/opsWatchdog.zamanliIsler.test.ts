// @vitest-environment node
/**
 * opsWatchdog.zamanliIsler.test.ts — bekçinin `zamanli_isler` kontrolü (YY-1.2 K5), bekçinin GERÇEK giriş noktasından
 * (`runOpsWatchdog`): okuma ve kurallar `isKosulari.ts`ten, katalog `isKatalogu.ts`ten gelir; burada kontrolün bekçiye
 * BAĞLANDIĞI ve her yolda TAM BİR sonuç ürettiği kanıtlanır («yazıldı ama bağlanmadı» çiti).
 * Veritabanı GERÇEK SQL (PGlite); diğer kontrollerin dış dünyaya çıkan yolları taklittir (opsWatchdog.bakimKilidi.test deseni).
 */
import { describe, it, expect, vi, beforeAll, afterAll, beforeEach, afterEach } from 'vitest';
import { PGlite } from '@electric-sql/pglite';
import { DOCS_TABLOSU_DDL } from './docsSema';
import { initOpsWatchdog, runOpsWatchdog, type OpsDeps } from './opsWatchdog';
import type { AdminDbLike, AdminDocRef } from './adminDbTypes';
import { smtpYapilandirmasi, smtpDogrula } from './smtpPosta.js';
import { magazaSayaclari, magazaTakipSayaclari } from './routes/magazaRoutes.js';
import { magazaPanelSayaclari } from './routes/magazaPanelZinciri.js';
import { ortamdanKiraci } from './kiraciOrtami.js';
import { initIsKosturucu, isKosturucuTestSifirla, kosturucu } from './isKosturucu';

vi.mock('./smtpPosta.js', () => ({
  smtpYapilandirmasi: vi.fn(), smtpDogrula: vi.fn(),
  // Uyarı hattı ve uyarı postası (düz işlevler: `restoreAllMocks` / `mockReset` bunları sıfırlamaz).
  postaYapilandirmasi: () => ({ tamam: true, eksik: [], kip: 'kimlikli' }),
  postaSondasi: async () => ({ ok: true }),
  smtpIletiGonder: async () => ({ ok: true }),
  uyariAlicisi: () => ({ adres: 'ops@ornek.test', kaynak: 'ortam' }),
  magazaKutusu: () => 'kutu@ornek.test',
}));
vi.mock('./routes/magazaRoutes.js', () => ({ magazaSayaclari: vi.fn(), magazaTakipSayaclari: vi.fn() }));
vi.mock('./routes/magazaPanelZinciri.js', () => ({ magazaPanelSayaclari: vi.fn() }));
vi.mock('./kiraciOrtami.js', () => ({ ortamdanKiraci: vi.fn(), rolluKiracilar: vi.fn(() => []) }));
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

const db = new PGlite();
type Havuz = { query: (sql: string, p?: unknown[]) => Promise<{ rows: any[] }> };
const havuzu: { havuz: Havuz | null; mikro: boolean; mikroFirlat: boolean } = { havuz: null, mikro: true, mikroFirlat: false };
const pgHavuz: Havuz = { query: async (sql, p) => ({ rows: (await db.query(sql, p)).rows as any[] }) };

const SIMDI = new Date('2026-12-12T09:00:00.000Z').getTime();
const SAAT = 3_600_000;
const GUN = 24 * SAAT;
const iso = (oncekiMs: number) => new Date(SIMDI - oncekiMs).toISOString();
let sayac = 0;
const kayit = (is: string, oncekiMs: number, sonuc: string, ek: Record<string, unknown> = {}) => {
  const baslangic = iso(oncekiMs);
  const veri: Record<string, unknown> = { is, baslangic, sonuc, ...ek };
  if (sonuc !== 'kosuyor') { veri.bitis = new Date(Date.parse(baslangic) + 1000).toISOString(); veri.sureMs = 1000; }
  return db.query("INSERT INTO docs (coll, id, data) VALUES ('isKosulari', $1, $2::jsonb)", [`${is}_${++sayac}`, JSON.stringify(veri)]);
};

const sahteDb: AdminDbLike = {
  collection() {
    const ref = (id: string): AdminDocRef => ({
      id, get: async () => ({ exists: false, id, data: () => undefined }),
      set: async () => undefined, update: async () => undefined, delete: async () => undefined,
    });
    const sorgu = { where: () => sorgu, orderBy: () => sorgu, limit: () => sorgu, get: async () => ({ docs: [], empty: true, size: 0 }) };
    return { ...sorgu, doc: (id?: string) => ref(id ?? 'yeni'), add: async () => ref('yeni') };
  },
  batch: () => ({ set: () => undefined, update: () => undefined, delete: () => undefined, commit: async () => undefined }),
};
const BAGIMLILIKLAR: OpsDeps = {
  getPgPool: () => havuzu.havuz,
  getAdminDb: () => sahteDb,
  pgServerTimestamp: () => 'taklit-zaman',
  getMikroCreds: async () => { if (havuzu.mikroFirlat) throw new Error('taklit'); return havuzu.mikro ? { var: true } : null; },
  getCachedExchangeRates: () => null,
  getAiHealthProbe: () => null,
  serverTenantId: async () => 'kiraci-1',
  magazaPanelYapilandirmasi: () => ({ anahtarVar: true, donusVar: true }),
  magazaBayiYapilandirmasi: () => ({ anahtarVar: true, donusVar: true }),
};

/** Bekçiyi koşturur; `zamanli_isler` sonucunun TAM BİR tane olduğunu doğrulayıp döndürür. */
async function kos() {
  const sonuc = await runOpsWatchdog();
  const bulunan = sonuc.checks.filter(c => c.key === 'zamanli_isler');
  expect(bulunan).toHaveLength(1);
  return bulunan[0];
}
const BAYRAKLAR = ['MIKRO_CRON_SYNC', 'WEEKLY_REPORT_ENABLED'] as const;
const eskiBayrak: Record<string, string | undefined> = {};

beforeAll(async () => {
  await db.exec(DOCS_TABLOSU_DDL);
  vi.useFakeTimers();
  initOpsWatchdog(BAGIMLILIKLAR);
  vi.clearAllTimers();
  vi.useRealTimers();
});
afterAll(async () => { await db.close(); });
beforeEach(async () => {
  await db.query('DELETE FROM docs');
  havuzu.havuz = pgHavuz; havuzu.mikro = true; havuzu.mikroFirlat = false;
  isKosturucuTestSifirla();
  for (const b of BAYRAKLAR) { eskiBayrak[b] = process.env[b]; delete process.env[b]; }
  vi.mocked(smtpYapilandirmasi).mockReset().mockReturnValue({ tamam: true, eksik: [], kip: 'kimlikli' });
  vi.mocked(smtpDogrula).mockReset().mockResolvedValue({ ok: true });
  vi.mocked(magazaSayaclari).mockReset().mockReturnValue({ eklenen: 0, cakisan: 0, r400: 0, r403: 0, r404: 0, r413: 0, r415: 0, r429: 0, r500: 0, r503: 0 });
  vi.mocked(magazaPanelSayaclari).mockReset().mockReturnValue({} as ReturnType<typeof magazaPanelSayaclari>);
  vi.mocked(magazaTakipSayaclari).mockReset().mockReturnValue({ bulundu: 0, bulunamadi: 0 });
  vi.mocked(ortamdanKiraci).mockReset().mockReturnValue('kiraci-1');
  vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('taklit: ağ yok'); }));
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(SIMDI);
});
afterEach(() => {
  vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks();
  for (const b of BAYRAKLAR) { if (eskiBayrak[b] === undefined) delete process.env[b]; else process.env[b] = eskiBayrak[b]; }
});

// Her işin taze `tamam` kaydı (disk nöbetçisi bellekten; test ayrıca vermedikçe «henüz koşmadı» kalır).
const hepsiTaze = async (oncekiMs = 10 * 60_000) => {
  for (const is of ['kur', 'saklama', 'bekci']) await kayit(is, oncekiMs, 'tamam');
};

describe('zamanli_isler — bekçinin gerçek giriş noktasından (K5)', () => {
  it('tablo boş → YEŞİL: etkin her iş «henüz koşmadı»', async () => {
    const m = await kos();
    expect(m.ok).toBe(true);
    expect(m.detail).toContain('kur: henüz koşmadı');
    expect(m.detail).not.toContain('KIRMIZI');
  });

  it('taze `tamam` → YEŞİL; ayrıntıda son başarılı koşu zamanı ve sayaçlar görünür', async () => {
    await hepsiTaze();
    await kayit('kur', 20 * 60_000, 'tamam', { ozet: { birincilDustu: 1 } });
    const m = await kos();
    expect(m.ok).toBe(true);
    expect(m.detail).toMatch(/kur: son başarılı: 2026-12-12T0[0-9]:\d\d:\d\d/);
  });

  it('eski `tamam` (kurun sınırı 2 saat; son başarılı 5 saat önce) → KIRMIZI', async () => {
    await hepsiTaze();
    await db.query("DELETE FROM docs WHERE id LIKE 'kur_%'");
    await kayit('kur', 5 * SAAT, 'tamam');
    const m = await kos();
    expect(m.ok).toBe(false);
    expect(m.detail).toContain('kur: KIRMIZI');
  });

  it('son kayıt takılı `kosuyor` (kurun sınırı 5 dk; 90 dakikadır sürüyor) → KIRMIZI', async () => {
    await hepsiTaze(100 * 60_000);
    await kayit('kur', 90 * 60_000, 'kosuyor');
    const m = await kos();
    expect(m.ok).toBe(false);
    expect(m.detail).toContain('sürüyor');
  });

  it('yetim `kosuyor` (eski) + yeni `tamam` → YEŞİL: yalnız işin SON kaydı sayılır', async () => {
    await kayit('kur', 3 * GUN, 'kosuyor');
    await hepsiTaze();
    const m = await kos();
    expect(m.ok).toBe(true);
  });

  it('tek `hata` → YEŞİL ama ayrıntıda görünür; üst üste iki `hata` → KIRMIZI', async () => {
    await hepsiTaze(100 * 60_000);
    await kayit('kur', 40 * 60_000, 'hata', { neden: 'kaynak-yok' });
    const bir = await kos();
    expect(bir.ok).toBe(true);
    expect(bir.detail).toContain('son sonuç: hata (kaynak-yok)');
    await kayit('kur', 20 * 60_000, 'hata', { neden: 'kaynak-yok' });
    const iki = await kos();
    expect(iki.ok).toBe(false);
    expect(iki.detail).toContain('son iki koşu da hata');
  });

  it('bayrağı kapalı iş «beklenmiyor» yazılır, kırmızı yapmaz; Mikro kimliği yokken üç Mikro işi de «beklenmiyor»', async () => {
    await hepsiTaze();
    process.env.MIKRO_CRON_SYNC = 'true';
    // Bayrak AÇIK + Mikro kimliği VAR + işin hiç kaydı yok → «henüz koşmadı».
    let m = await kos();
    expect(m.detail).toContain('gece-mikro: henüz koşmadı');
    havuzu.mikro = false;
    m = await kos();
    expect(m.detail).toContain('gece-mikro: beklenmiyor (Mikro kimliği yok)');
    expect(m.detail).toContain('saatlik-kart-senkronu: beklenmiyor');
    expect(m.detail).toContain('aylik-tam-senkron: beklenmiyor');
    delete process.env.MIKRO_CRON_SYNC;
    m = await kos();
    expect(m.detail).toContain('gece-mikro: beklenmiyor (bayrak kapalı)');
    expect(m.detail).toContain('haftalik-rapor: beklenmiyor (bayrak kapalı)');
    expect(m.ok).toBe(true);
  });

  it('hiç kaydı olmayan iş: çıpa işin `kuruldu` kaydıdır; tazeyken YEŞİL, 40 gün eskiyken aylık iş KIRMIZI', async () => {
    process.env.MIKRO_CRON_SYNC = 'true';
    await hepsiTaze();
    await kayit('kur', 40 * GUN, 'tamam');               // başka işin eski kaydı çıpayı TAŞIMAZ (eskiden tablonun en eskisiydi)
    const kuruldu = (is: string, oncekiMs: number) =>
      db.query("INSERT INTO docs (coll, id, data) VALUES ('isKosulari', $1, $2::jsonb)", [`kuruldu_${is}`, JSON.stringify({ is, baslangic: iso(oncekiMs), sonuc: 'kuruldu' })]);
    for (const is of ['saatlik-kart-senkronu', 'gece-mikro', 'aylik-tam-senkron']) await kuruldu(is, 10 * 60_000);
    expect((await kos()).ok).toBe(true);
    await db.query("DELETE FROM docs WHERE id IN ('kuruldu_aylik-tam-senkron', 'kuruldu_gece-mikro')");
    await kuruldu('aylik-tam-senkron', 40 * GUN); await kuruldu('gece-mikro', 40 * GUN);   // aylık iş (sınır 32 gün) hiç `tamam` yazmadı
    const m = await kos();
    expect(m.ok).toBe(false);
    expect(m.detail).toContain('aylik-tam-senkron: KIRMIZI — hiç başarılı koşu yok');
    expect(m.detail).toContain('gece-mikro: KIRMIZI');   // 26 saat sınırı de aşıldı
    expect(m.detail).not.toContain('saatlik-kart-senkronu: KIRMIZI');
  });

  it('okuma hatası → yine TEK sonuç, kırmızı; hata iletisi (kişisel veri taşıyabilir) ayrıntıya girmez', async () => {
    havuzu.havuz = { query: async () => { throw Object.assign(new Error('Zeynep Yıldız 12.345,67 TL a@b.com'), { code: '57014' }); } };
    const m = await kos();
    expect(m.ok).toBe(false);
    expect(m.detail).toContain('57014');
    expect(m.detail).not.toMatch(/Zeynep|12\.345|a@b\.com/);
  });

  it('Mikro kimliği okunamazsa da TEK sonuç (kırmızı)', async () => {
    havuzu.mikroFirlat = true;
    const m = await kos();
    expect(m.ok).toBe(false);
  });

  it('havuz yoksa TEK sonuç (yeşil, atlandı: diğer kontroller gibi)', async () => {
    havuzu.havuz = null;
    const m = await kos();
    expect(m.ok).toBe(true);
    expect(m.detail).toContain('atlandı');
  });

  it('disk nöbetçisi bellekten okunur: 4 saat önceki son `tamam` → KIRMIZI; veritabanında disk satırı aranmaz', async () => {
    await hepsiTaze();
    initIsKosturucu({ getPgPool: () => null, simdi: () => SIMDI - 4 * SAAT });
    await kosturucu('disk-nobetcisi', async () => ({ sonuc: 'tamam' }))();
    const m = await kos();
    expect(m.ok).toBe(false);
    expect(m.detail).toContain('disk-nobetcisi: KIRMIZI');
  });

  it('bekçinin KENDİ süren kaydı alarm üretmez (kendi `kosuyor` satırı 2 saat önceden başlamış görünse bile)', async () => {
    await kayit('kur', 10 * 60_000, 'tamam'); await kayit('saklama', 10 * 60_000, 'tamam');
    initIsKosturucu({ getPgPool: () => havuzu.havuz, simdi: () => SIMDI - 2 * SAAT });
    let m: { key: string; ok: boolean; detail: string } | undefined;
    await kosturucu('bekci', async () => {
      await new Promise(r => setTimeout(r, 300));          // başlangıç yazımı (beklenmez) satırı yazsın
      expect((await db.query("SELECT 1 FROM docs WHERE coll = 'isKosulari' AND data->>'is' = 'bekci' AND data->>'sonuc' = 'kosuyor'")).rows).toHaveLength(1);
      m = await kos();
      return { sonuc: 'tamam' };
    })();
    expect(m?.ok).toBe(true);
    expect(m?.detail).toContain('bekci: henüz koşmadı');
  });
});
