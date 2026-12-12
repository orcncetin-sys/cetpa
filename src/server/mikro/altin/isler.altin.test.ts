// @vitest-environment node
/**
 * isler.altin.test.ts — YY-2.2a ALTIN TEST (A): OKUYAN çağrı yollarından İŞLER (şartname K6; 12.12.2026).
 *
 * Zamanlanmış işler GERÇEK `zamanla` kaydından (node-cron sahtesi) yakalanıp elle koşturulur (kalıp: `mikroRoutes.ebelgeGece.test.ts`):
 * 03:20 gece işi (SQL listeleri + iptal süpürgesi, cari bakiye, GİB durum taraması, e-belge çekimi, stok miktarı), ayda bir tam senkron
 * (02:00, ayın 1'i) ve `GET /api/ops/cari-kod-tani` (iki Mikro okuması; `mikroListeTumu` gerçek). Saatlik kart senkronu `crons.ts`'te
 * yaşar: `saatlik.altin.test.ts`. Kayıtlar `kayit/isler.json`. Ağ YOK.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import cron from 'node-cron';
import { duzenekKur, type Duzenek } from '../../routes/mikroRoutes.testDuzenegi';
import { cariKodTaniRoutes } from '../../routes/cariKodTaniRoutes';
import { getMikroCreds, mikroKolonlar, mikroPost, mikroSql, v17MetoduKullanilabilir } from '../../mikroClient.js';
import { altinDogrula, altinKapat, cagriKaydi, diskSenaryolari, kullanilanSenaryolar, ortamiBirak, sabitOrtam } from './altin.testDuzenegi';

vi.mock('node-cron', () => ({ default: { schedule: vi.fn() } }));
vi.mock('../../pgShim.js', () => ({ pgServerTimestamp: () => 'TS', resolveSentinels: (v: unknown) => v }));
vi.mock('../../mikroMirror.js', () => ({
  CHA_COLS: {}, STH_COLS: {}, FIS_COLS: {}, SIP_COLS: {},
  mirrorMikroCariler: vi.fn(async () => {}), mirrorMikroInsert: vi.fn(async () => {}), mirrorMikroStoklar: vi.fn(async () => {}),
}));
vi.mock('../../mikroClient.js', async (orig) => {
  const gercek = await orig<typeof import('../../mikroClient.js')>();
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

const DOSYA = 'isler';
const GECE = '20 3 * * *';
const AYLIK = '0 2 1 * *';
const JETON = 'test-jetonu-isler';
type Yanit = { ok: boolean; status: number; data: unknown };
type Govde = Record<string, unknown>;
const tamam = (Data: unknown): Yanit => ({ ok: true, status: 200, data: { result: [{ StatusCode: 200, IsError: false, ErrorMessage: null, Data }] } });
const BOS: Yanit = tamam([]);
const U = (n: number): string => `AAAAAAAA-0000-4000-8000-${String(n).padStart(12, '0')}`;
const E = (n: number): string => `BBBBBBBB-1111-2222-3333-${String(n).padStart(12, '0')}`;
const satisFaturasi = (sira: number): Record<string, unknown> => ({
  id: `{G${sira}}`, companyId: 'A', cha_tip: '0', cha_ebelge_Islemturu: '1', cha_uuid: `{${E(sira)}}`, cha_evrakno_seri: '', cha_evrakno_sira: sira,
  cha_tarihi: '2026-07-01 00:00:00', cha_kod: '120.01.0042', cha_meblag: 8500,
});

/** Yönteme göre yanıt; sahnede olmayan yöntem boş döner. */
function mikroKur(yanitlar: Record<string, Yanit | ((govde: Govde, n: number) => Yanit)> = {}): void {
  const sayac: Record<string, number> = {};
  vi.mocked(mikroPost).mockReset();
  vi.mocked(mikroPost).mockImplementation((async (yontem: string, govde: Govde) => {
    const n = sayac[yontem] === undefined ? 0 : sayac[yontem]; sayac[yontem] = n + 1;
    const y = yanitlar[yontem];
    return y === undefined ? BOS : typeof y === 'function' ? y(govde, n) : y;
  }) as unknown as typeof mikroPost);
}
const kayit = (): ReturnType<typeof cagriKaydi> => cagriKaydi({ mikroPost: vi.mocked(mikroPost), mikroSql: vi.mocked(mikroSql), mikroKolonlar: vi.mocked(mikroKolonlar) });
const dogrula = (senaryo: string): void => {
  const k = kayit();
  expect(k.mikroPost.length + k.mikroSql.length, `${senaryo}: senaryo hiç Mikro çağrısı üretmedi`).toBeGreaterThan(0);
  altinDogrula(DOSYA, senaryo, k);
};

interface IsSecenegi {
  belgeler?: Record<string, Array<Record<string, unknown>>>;
  hazirla?: (d: Duzenek) => void;
}
/** Rotaları GERÇEK modülle kurar; işi KOŞTURMAZ (çağıran `kostur()` der). */
function isKur(ifade: string, s: IsSecenegi = {}): { d: Duzenek; kostur: () => Promise<void> } {
  vi.mocked(cron.schedule).mockClear();
  const d = duzenekKur();
  vi.mocked(d.C.loadCompanyDocs).mockImplementation(async (coll: string) => s.belgeler?.[coll] ?? []);
  s.hazirla?.(d);
  const k = vi.mocked(cron.schedule).mock.calls.find(c => c[0] === ifade);
  if (!k) throw new Error(`${ifade} işi kayıtlı değil`);
  return { d, kostur: () => (k[1] as () => Promise<void>)() };
}

beforeEach(() => {
  sabitOrtam();
  vi.stubEnv('MIKRO_CRON_SYNC', 'true');
  vi.stubEnv('MIKRO_CRON_COMPANY_ID', 'A');
  vi.stubEnv('OPS_SUMMARY_TOKEN', JETON);
  vi.mocked(getMikroCreds).mockReset();
  vi.mocked(getMikroCreds).mockResolvedValue({ firmaKodu: 'F' } as Awaited<ReturnType<typeof getMikroCreds>>);
  vi.mocked(mikroSql).mockReset();
  vi.mocked(mikroSql).mockImplementation((async () => ({ rows: [], hata: null })) as unknown as typeof mikroSql);
  vi.mocked(mikroKolonlar).mockReset();
  vi.mocked(mikroKolonlar).mockResolvedValue([]);
  vi.mocked(v17MetoduKullanilabilir).mockClear();
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => { ortamiBirak(); vi.restoreAllMocks(); vi.unstubAllEnvs(); });

/** İptal süpürgesi çalışsın: iptal kolonu olan üç tablonun şeması bilinir (kolon adı TAHMİN EDİLMEZ: testin kendi sahtesi). */
const sema = async (t: string): Promise<string[]> =>
  (t === 'CARI_HESAP_HAREKETLERI' ? ['cha_Guid', 'cha_iptal', 'cha_tarihi'] : t === 'STOK_HAREKETLERI' ? ['sth_Guid', 'sth_iptal', 'sth_tarihi'] : []);

describe('03:20 gece işi', () => {
  const GECE_MIKRO = {
    GelenFaturalarV2: tamam({ Liste: [{ FaturaNo: 'TDR1', UUID: U(1), GonderenUnvan: 'Şirin Yapı', VKN: '1234567890', OdenecekTutar: 1000, FaturaTarihi: '2026-07-01T00:00:00' }] }),
    EIrsaliyeListesiV2: tamam({ Liste: [{ BelgeNo: 'IRS1', UUID: U(11), AliciUnvan: 'Çelik İnşaat', IrsaliyeTarihi: '2026-07-02T00:00:00' }] }),
    EBelgeDurumSorgulamaV2: tamam({ BelgeDurumKodu: '1002', BelgeDurumAciklamasi: 'Fatura zarflandı', ZarfDurumKodu: '1001', GIBDurumKodu: '1300' }),
    GenelAmacliMaliyetListesiV2: tamam({ EldekiMiktar: 10, MaliyetBedeli: 50 }),
  };
  const hazirla = (d: Duzenek): void => {
    d.snapAyarla('inventory', { u1: { sku: 'CMT-1', companyId: 'A', source: 'mikro_import' }, u2: { sku: 'CMT-2', companyId: 'A', source: 'mikro_import' } });
  };

  it('şema bilinmiyor: SQL listeleri `SELECT *` biçiminde, e-belge + GİB + stok miktarı', async () => {
    mikroKur(GECE_MIKRO);
    const { d, kostur } = isKur(GECE, { belgeler: { mikroFaturalar: [satisFaturasi(389)] }, hazirla });
    await kostur();
    await d.isBitisi('stokMiktarImport');
    dogrula('gece-sema-yok');
  });

  it('şema biliniyor: iptal süpürgesi (ham SqlVeriOkuV2) + kolon süzme', async () => {
    vi.mocked(mikroKolonlar).mockImplementation(sema);
    mikroKur(GECE_MIKRO);
    const { d, kostur } = isKur(GECE, { belgeler: { mikroFaturalar: [satisFaturasi(389)] }, hazirla });
    await kostur();
    await d.isBitisi('stokMiktarImport');
    dogrula('gece-sema-biliniyor-supurge');
  });

  it('SQL sayfalama: ilk tablo 500 satır döner → OFFSET 500 ikinci sayfa', async () => {
    let ilk = true;
    vi.mocked(mikroSql).mockImplementation((async () => {
      if (ilk) { ilk = false; return { rows: Array.from({ length: 500 }, (_, i) => ({ x_Guid: `G${i}` })), hata: null }; }
      return { rows: [], hata: null };
    }) as unknown as typeof mikroSql);
    mikroKur(GECE_MIKRO);
    const { d, kostur } = isKur(GECE, { hazirla });
    await kostur();
    await d.isBitisi('stokMiktarImport');
    dogrula('gece-sql-sayfalama');
  });

  it('e-belge çekimi iki sayfa (100 + 1) ve e-irsaliye iki yön', async () => {
    const satir = (n: number) => ({ FaturaNo: `TDR${n}`, UUID: U(n), GonderenUnvan: 'Şirin Yapı', VKN: '1234567890', OdenecekTutar: 1000, FaturaTarihi: '2026-07-01T00:00:00' });
    mikroKur({
      ...GECE_MIKRO,
      GelenFaturalarV2: (_g, n) => tamam({ Liste: n === 0 ? Array.from({ length: 100 }, (_, i) => satir(i + 1)) : [satir(101)] }),
    });
    const { d, kostur } = isKur(GECE, { hazirla });
    await kostur();
    await d.isBitisi('stokMiktarImport');
    dogrula('gece-ebelge-iki-sayfa');
  });
});

describe('ayda bir tam senkron (02:00, ayın 1\'i)', () => {
  it('13 SQL tanımı, tüm geçmiş penceresi; iptal süpürgesi şemayla', async () => {
    vi.mocked(mikroKolonlar).mockImplementation(sema);
    mikroKur();
    const { kostur } = isKur(AYLIK);
    await kostur();
    dogrula('aylik-tam-senkron');
  });
});

describe('GET /api/ops/cari-kod-tani', () => {
  it('canlı kod kümesi (mikroSql) + CariListesiV2 iki sayfa (500 + 1), seçeneksiz', async () => {
    const cari = (n: number) => ({ cari_kod: `120.01.${n}`, cari_unvan1: 'X', cari_vdaire_no: `12345${String(n).padStart(5, '0')}`, cari_efatura_fl: 1, cari_hareket_tipi: 0 });
    mikroKur({ CariListesiV2: (_g, n) => tamam({ CariListesi: n === 0 ? Array.from({ length: 500 }, (_, i) => cari(i)) : [cari(500)] }) });
    vi.mocked(mikroSql).mockResolvedValue({ rows: [{ cari_kod: '120.01.0' }], hata: null });
    const d = duzenekKur({ kayit: app => cariKodTaniRoutes(app, { getPgPool: () => ({ query: async () => ({ rows: [] }) }) }) });
    const y = await d.cagir('GET', '/api/ops/cari-kod-tani', undefined, undefined, { headers: { 'x-ops-token': JETON }, query: {} });
    expect(y.kod).toBe(200);
    dogrula('cari-kod-tani');
  });
});

altinKapat(DOSYA);
describe('kayıt dosyası', () => {
  it('bayat senaryo yok: kayit/isler.json içindeki her senaryo bu dosyada sürülüyor', () => {
    if (process.env.ALTIN_KAYIT_YAZ === '1') return;
    expect(diskSenaryolari(DOSYA).sort()).toEqual(kullanilanSenaryolar(DOSYA).sort());
  });
});
