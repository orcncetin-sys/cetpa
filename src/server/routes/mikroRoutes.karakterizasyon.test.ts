// @vitest-environment node
/**
 * mikroRoutes.karakterizasyon.test.ts — YY-2.3 A0: `mikroRoutes()` KAYIT KARAKTERİZASYONU (sahte uygulama düzeyi).
 *
 * `mikroRoutes.ts` bölünürken rota kümesi, her rotanın kapı zinciri ve birkaç sıra değişmezi AYNI kalmalıdır. Bu dosya o
 * değişmezleri taşımadan ÖNCE kilitler. Üretim kodu ve paylaşılan düzenek (`mikroRoutes.testDuzenegi.ts`) değişmez.
 *
 *  • Kayıt (`kayit/mikro-rota-kumesi.json`): `(yöntem, yol) → etiketli zincir`, yola göre sıralı, SIRADAN bağımsız. Etiketler testin
 *    KENDİ bağlamından gelir: `requireAuth` → auth, `requireMfaVerified` → mfa, `mikroLimiter` → lim, `requireStaff` → staff,
 *    `requireCollectionAccess(k, i)` → `k:i`, yerel kapılar işlev adı, son halka H. Yalnız uzunluk değil SIRA da kayıtlıdır.
 *  • Sarmalayıcı `app` KENDİ nesnemizdir (paylaşılan düzenek yinelenen kaydı sessizce ezer; Express'te ilk kayıt kazanır):
 *    aynı `(yöntem, yol)` ikinci kez kaydedilirse ve `use` / `all` / `route` çağrılırsa FIRLATIR.
 *  • Sıra değişmezleri koddadır, kayıtta değil: `cari-hareket/turler` `:cariKod`'dan önce; 13 SQL tanımının göreli sırası
 *    (aylık iş sahte `mikroSql` ile koşturulur, kayıt günlüğündeki `SQL:` satırları gözlenir; Mikro'ya istek YOK); zamanlama kayıtları.
 *
 * Yenileme: `ALTIN_KAYIT_YAZ=1 npx vitest run src/server/routes/mikroRoutes.karakterizasyon.test.ts` (fark `git diff` ile görülür).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import cron from 'node-cron';
import type { Express } from 'express';
import { duzenekKur, type Duzenek } from './mikroRoutes.testDuzenegi';
import { mikroRoutes, type MikroRouteCtx } from './mikroRoutes';
import { kodSirasi, satirKaydiDogrula } from './mikroRotaKaydi.testDuzenegi';
import { getMikroCreds, mikroKolonlar, mikroPost, mikroSql, v17MetoduKullanilabilir } from '../mikroClient.js';

vi.mock('node-cron', () => ({ default: { schedule: vi.fn() } }));
vi.mock('../pgShim.js', () => ({ pgServerTimestamp: () => 'TS', resolveSentinels: (v: unknown) => v }));
vi.mock('../mikroMirror.js', () => ({
  CHA_COLS: {}, STH_COLS: {}, FIS_COLS: {}, SIP_COLS: {},
  mirrorMikroCariler: vi.fn(async () => {}), mirrorMikroInsert: vi.fn(async () => {}), mirrorMikroStoklar: vi.fn(async () => {}),
}));
vi.mock('../mikroClient.js', async (orig) => {
  const gercek = await orig<typeof import('../mikroClient.js')>();
  return {
    ...gercek,
    getMikroCreds: vi.fn(async () => ({ firmaKodu: 'F' })),
    mikroPost: vi.fn(),
    mikroSql: vi.fn(),
    mikroKolonlar: vi.fn(async () => [] as string[]),
    v17MetoduKullanilabilir: vi.fn(async (_metot: string, yokla: () => Promise<boolean>) => yokla()),
    mikroVergiOranlari: vi.fn(async () => new Map<number, number>()),
    vergiOraniCoz: vi.fn(() => null),
  };
});

// ── Etiketli bağlam ve sarmalayıcı uygulama ──────────────────────────────────────────────────────────────────────────────
type Halka = ((r: unknown, s: unknown, n: () => void) => void) & { etiket?: string };
const halka = (etiket: string): Halka => Object.assign((_r: unknown, _s: unknown, next: () => void): void => next(), { etiket });

/** Testin KENDİ bağlamı: kapılar kendi etiketini taşır; geri kalan alanlar paylaşılan düzenekten gelir (kayıt sırasında çağrılmaz). */
function etiketliBaglam(C: MikroRouteCtx): MikroRouteCtx {
  return {
    ...C,
    requireAuth: halka('auth'),
    requireMfaVerified: halka('mfa'),
    mikroLimiter: halka('lim'),
    requireStaff: halka('staff'),
    requireCollectionAccess: (koleksiyon, islem) => halka(`${koleksiyon}:${islem}`),
  };
}

interface Kayit { metot: string; yol: string; zincir: unknown[] }
interface Sarmalayici { app: Express; kayitlar: Kayit[]; yasakCagrilari: string[] }

/** Yinelenen `(yöntem, yol)` ve `use` / `all` / `route` çağrısında FIRLATAN sarmalayıcı. `put` / `patch` / `delete` da kayıtlıdır. */
function sarmalayiciKur(): Sarmalayici {
  const kayitlar: Kayit[] = [];
  const gorulen = new Set<string>();
  const yasakCagrilari: string[] = [];
  const kaydet = (metot: string) => (yol: unknown, ...zincir: unknown[]): void => {
    if (typeof yol !== 'string') throw new Error(`${metot}: yol dize değil`);
    const anahtar = `${metot} ${yol}`;
    if (gorulen.has(anahtar)) throw new Error(`Çift kayıt: ${anahtar}`);
    gorulen.add(anahtar);
    kayitlar.push({ metot, yol, zincir });
  };
  const yasak = (ad: string) => (): never => { yasakCagrilari.push(ad); throw new Error(`mikroRoutes app.${ad} çağıramaz`); };
  const app = {
    get: kaydet('GET'), post: kaydet('POST'), put: kaydet('PUT'), patch: kaydet('PATCH'), delete: kaydet('DELETE'),
    use: yasak('use'), all: yasak('all'), route: yasak('route'),
  } as unknown as Express;
  return { app, kayitlar, yasakCagrilari };
}

const halkaAdi = (f: unknown): string => {
  const etiket = (f as Halka | undefined)?.etiket;
  if (etiket) return etiket;
  return typeof f === 'function' && f.name ? f.name : '<adsız>';
};
/** Rota satırı: `POST /yol :: auth > mfa > k:i > H` (son halka işleyicidir). */
const zincirMetni = (zincir: unknown[]): string => zincir.map((f, i) => (i === zincir.length - 1 ? 'H' : halkaAdi(f))).join(' > ');
const rotaSatiri = (k: Kayit): string => `${k.metot} ${k.yol} :: ${zincirMetni(k.zincir)}`;

/** Gerçek `mikroRoutes()`'u etiketli bağlam + sarmalayıcıyla kaydeder. Ortam bayrağı çağıranın stub'ıdır. */
function kaydet(): Sarmalayici & { d: Duzenek } {
  const s = sarmalayiciKur();
  const d = duzenekKur({ kayit: (_app, C) => mikroRoutes(s.app, etiketliBaglam(C)) });
  return { ...s, d };
}

beforeEach(() => {
  vi.stubEnv('MIKRO_CRON_SYNC', 'false');
  vi.stubEnv('MIKRO_CRON_COMPANY_ID', 'A');
  vi.mocked(cron.schedule).mockClear();
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); });

describe('rota kümesi ve zincirler', () => {
  it('63 rota (50 sabit yol + 13 SQL fabrikası); kayıt dosyasıyla birebir (yola göre sıralı, etiketli zincir)', () => {
    const { kayitlar, yasakCagrilari } = kaydet();
    expect(kayitlar).toHaveLength(63);
    expect(kayitlar.filter(k => /^\/api\/mikro\/import\/(siparis|fatura-listesi|iptal-faturalar|cari-hareket|stok-hareket|banka|kasa|odeme-plan|depo|barkod|fiyat|demirbas|maliyet-merkezi)$/.test(k.yol))).toHaveLength(13);
    expect(yasakCagrilari).toEqual([]);
    const satirlar = [...kayitlar].sort((a, b) => kodSirasi(a.yol, b.yol) || kodSirasi(a.metot, b.metot)).map(rotaSatiri);
    satirKaydiDogrula('mikro-rota-kumesi', satirlar);
  });

  it('her rota Mikro yolu; her zincirin ilk halkası kimlik ya da ops jetonlu uçta (zincir boş) yalnız işleyici', () => {
    const { kayitlar } = kaydet();
    for (const k of kayitlar) {
      expect(k.yol, rotaSatiri(k)).toMatch(/^\/api\/mikro\//);
      const ilk = k.zincir.length === 1 ? 'H' : halkaAdi(k.zincir[0]);
      expect(['auth', 'H'], rotaSatiri(k)).toContain(ilk);
      expect(typeof k.zincir[k.zincir.length - 1], rotaSatiri(k)).toBe('function');
    }
    // Ops jetonlu tanı uçları: zincir boş, ilk satırları `opsJetonuGecerli` (rol kapısı çitinin tek istisnası).
    expect(kayitlar.filter(k => k.zincir.length === 1).map(k => `${k.metot} ${k.yol}`).sort()).toEqual([
      'GET /api/mikro/birim-sapmasi', 'GET /api/mikro/ebelge-durum-tani', 'GET /api/mikro/ebelge-tani', 'GET /api/mikro/fatura-tani',
      'GET /api/mikro/iskonto-tutarsizlik', 'GET /api/mikro/matrah-tani', 'GET /api/mikro/sema-kesif', 'GET /api/mikro/seri-ozet',
    ]);
  });
});

describe('çift kayıt ve app.use / all / route', () => {
  it('sarmalayıcı yinelenen (yöntem, yol) kaydında fırlatır; use / all / route çağrısında da', () => {
    const s = sarmalayiciKur();
    const h = (): void => {};
    (s.app as unknown as { get: (y: string, f: () => void) => void }).get('/a', h);
    expect(() => (s.app as unknown as { get: (y: string, f: () => void) => void }).get('/a', h)).toThrow(/Çift kayıt: GET \/a/);
    (s.app as unknown as { post: (y: string, f: () => void) => void }).post('/a', h);          // aynı yol, başka yöntem: çift değil
    for (const ad of ['use', 'all', 'route'] as const) expect(() => (s.app as unknown as Record<string, () => void>)[ad]()).toThrow(/çağıramaz/);
    expect(s.yasakCagrilari).toEqual(['use', 'all', 'route']);
  });

  it('gerçek mikroRoutes kaydı: çift kayıt yok, app.use / all / route çağrısı 0', () => {
    const { kayitlar, yasakCagrilari } = kaydet();
    const anahtarlar = kayitlar.map(k => `${k.metot} ${k.yol}`);
    expect(new Set(anahtarlar).size).toBe(anahtarlar.length);
    expect(yasakCagrilari).toHaveLength(0);
  });
});

describe('sıra değişmezleri', () => {
  it('GET cari-hareket/turler, GET cari-hareket/:cariKod\'dan ÖNCE kaydedilir (Express ilk eşleşeni koşturur)', () => {
    const { kayitlar } = kaydet();
    const sira = kayitlar.map(k => `${k.metot} ${k.yol}`);
    const turler = sira.indexOf('GET /api/mikro/cari-hareket/turler');
    const cariKod = sira.indexOf('GET /api/mikro/cari-hareket/:cariKod');
    expect(turler).toBeGreaterThanOrEqual(0);
    expect(cariKod).toBeGreaterThanOrEqual(0);
    expect(turler).toBeLessThan(cariKod);
  });

  it('13 fabrika yolu kendi aralarında tanım sırasıyla kaydedilir', () => {
    const { kayitlar } = kaydet();
    const fabrika = kayitlar.map(k => k.yol).filter(y => y.startsWith('/api/mikro/import/') && FABRIKA_YOLLARI.includes(y));
    expect(fabrika).toEqual(FABRIKA_YOLLARI);
  });
});

/** 13 SQL tanımının kayıt (= dizi = gece / aylık koşu) sırası: AÇIK liste. */
const FABRIKA_YOLLARI = [
  'siparis', 'fatura-listesi', 'iptal-faturalar', 'cari-hareket', 'stok-hareket', 'banka', 'kasa', 'odeme-plan', 'depo', 'barkod', 'fiyat',
  'demirbas', 'maliyet-merkezi',
].map(s => `/api/mikro/import/${s}`);

describe('SQL tanım sırası (aylık iş, sahte mikroSql)', () => {
  it('aylık tam senkron 13 tanımı beklenen sırayla koşar (kayıt günlüğündeki `SQL:` satırları)', async () => {
    vi.stubEnv('MIKRO_CRON_SYNC', 'true');
    vi.mocked(getMikroCreds).mockResolvedValue({ firmaKodu: 'F' } as Awaited<ReturnType<typeof getMikroCreds>>);
    vi.mocked(mikroSql).mockReset();
    vi.mocked(mikroSql).mockImplementation((async () => ({ rows: [], hata: null })) as unknown as typeof mikroSql);
    vi.mocked(mikroKolonlar).mockResolvedValue([]);
    vi.mocked(v17MetoduKullanilabilir).mockClear();
    vi.mocked(mikroPost).mockReset();
    const d = duzenekKur();
    const aylik = vi.mocked(cron.schedule).mock.calls.find(c => c[0] === '0 2 1 * *');
    if (!aylik) throw new Error('aylık iş kayıtlı değil');
    await (aylik[1] as () => Promise<void>)();
    const sql = d.syncLog.mock.calls
      .filter(c => typeof c[0] === 'string' && (c[0] as string).startsWith('SQL:'))
      .map(c => `${String(c[0]).slice(4)} → ${String(c[1])}`);
    expect(sql).toEqual(BEKLENEN_SQL_SIRASI);
    expect(vi.mocked(mikroPost)).not.toHaveBeenCalled();         // Mikro'ya istek yok
  });
});

/** `SQL_IMPORT_TANIMLARI` sırası: `SQL:<tablo> → <hedef koleksiyon>` (tablo adı tekil değil: fatura-listesi / iptal-faturalar aynı tabloyu okur). */
const BEKLENEN_SQL_SIRASI = [
  'SIPARISLER → mikroSiparisler',
  'CARI_HESAP_HAREKETLERI cha → mikroFaturalar',
  'CARI_HESAP_HAREKETLERI cha → mikroIptalFaturalar',
  'CARI_HESAP_HAREKETLERI → mikroCariHareketler',
  'STOK_HAREKETLERI → inventoryMovements',
  'BANKALAR → mikroBankalar',
  'KASALAR → mikroKasalar',
  'ODEME_PLANLARI → odemePlanlari',
  'DEPOLAR → mikroDepolar',
  'BARKOD_TANIMLARI → barkodlar',
  'STOK_SATIS_FIYAT_LISTELERI → mikroFiyatListeleri',
  'DEMIRBASLAR → mikroDemirbaslar',
  'SORUMLULUK_MERKEZLERI → mikroMaliyetMerkezleri',
];

describe('zamanlama kayıtları', () => {
  const ZAMANLAR = [['20 3 * * *', { timezone: 'Europe/Istanbul' }], ['0 2 1 * *', { timezone: 'Europe/Istanbul' }]];
  it('bayrak açık: tam ifade + saat dilimi + sıra (önce gece 03:20, sonra aylık 02:00)', () => {
    vi.stubEnv('MIKRO_CRON_SYNC', 'true');
    kaydet();
    const cagrilar = vi.mocked(cron.schedule).mock.calls;
    expect(cagrilar.map(c => [c[0], c[2]])).toEqual(ZAMANLAR);
    for (const c of cagrilar) expect(typeof c[1]).toBe('function');
  });

  it('bayrak kapalı ya da tanımsız: hiç zamanlama kaydı yok', () => {
    for (const deger of ['false', '', '1', 'TRUE']) {
      vi.stubEnv('MIKRO_CRON_SYNC', deger);
      vi.mocked(cron.schedule).mockClear();
      kaydet();
      expect(vi.mocked(cron.schedule).mock.calls, `MIKRO_CRON_SYNC=${JSON.stringify(deger)}`).toHaveLength(0);
    }
    vi.unstubAllEnvs();
    delete process.env.MIKRO_CRON_SYNC;
    vi.mocked(cron.schedule).mockClear();
    kaydet();
    expect(vi.mocked(cron.schedule).mock.calls).toHaveLength(0);
  });
});
