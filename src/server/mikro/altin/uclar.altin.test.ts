// @vitest-environment node
/**
 * uclar.altin.test.ts — YY-2.2a ALTIN TEST (A): OKUYAN çağrı yollarından UÇLAR (şartname K6; 12.12.2026).
 *
 * `mikroPost` / `mikroSql` / `mikroKolonlar` sahtesine gelen her çağrı kaydedilir (yöntem, gövde METNİ, etkin zarf, seçenek metni) ve
 * `kayit/uclar.json` ile METİN olarak karşılaştırılır (düzenek: `altin.testDuzenegi.ts`). Ürün kodu DEĞİŞMEDEN yeşildir; taşımadan sonra
 * AYNI test DEĞİŞMEDEN yeşil kalmalı, kayıt dosyası değişmemelidir.
 *
 * Sürülen ağ kapısı: gerçek `mikroRoutes.ts` + sahte app / sahte adminDb (`mikroRoutes.testDuzenegi`). Mikro'ya, Firebase'e, canlıya istek YOK.
 * vi.mock blokları BURADA kalmak zorunda (vitest hoisting) — tarif: `mikroMockTarifi`.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { duzenekKur, type Duzenek } from '../../routes/mikroRoutes.testDuzenegi';
import { getMikroCreds, mikroKolonlar, mikroPost, mikroSql, v17MetoduKullanilabilir } from '../../mikroClient.js';
import { TEMEL_SATIR_KOLONLARI } from '../iskontoTutarsizlik';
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
    // Önbellek (10 dk) bu dosyanın senaryo sırasına bağımlı olmasın: yoklama HER ÇAĞRIDA koşar (yoklama gövdesi kayda girer).
    v17MetoduKullanilabilir: vi.fn(async (_metot: string, yokla: () => Promise<boolean>) => yokla()),
    mikroVergiOranlari: vi.fn(async () => new Map<number, number>()),
    vergiOraniCoz: vi.fn(() => null),
  };
});

const DOSYA = 'uclar';
const JETON = 'test-jetonu-abc';
type Yanit = { ok: boolean; status: number; data: unknown };
const tamam = (Data: unknown): Yanit => ({ ok: true, status: 200, data: { result: [{ StatusCode: 200, IsError: false, ErrorMessage: null, Data }] } });
const mikroReddi = (mesaj: string): Yanit => ({ ok: true, status: 200, data: { result: [{ StatusCode: 400, IsError: true, ErrorMessage: mesaj }] } });
const HATA: Yanit = { ok: false, status: 500, data: null };
const BOS: Yanit = tamam([]);
type Govde = Record<string, unknown>;
/** Yöntem adına göre yanıt; tanımsız yöntem boş döner. Çağrı sırası (yöntemin kaçıncı çağrısı) verilir. */
function mikroKur(yanitlar: Record<string, Yanit | ((govde: Govde, n: number) => Yanit)>): void {
  const sayac: Record<string, number> = {};
  vi.mocked(mikroPost).mockReset();
  vi.mocked(mikroPost).mockImplementation((async (yontem: string, govde: Govde) => {
    const n = sayac[yontem] === undefined ? 0 : sayac[yontem]; sayac[yontem] = n + 1;
    const y = yanitlar[yontem];
    return y === undefined ? BOS : typeof y === 'function' ? y(govde, n) : y;
  }) as unknown as typeof mikroPost);
}
const sqlBos = async () => ({ rows: [] as Record<string, unknown>[], hata: null });
const kayit = (): ReturnType<typeof cagriKaydi> => cagriKaydi({ mikroPost: vi.mocked(mikroPost), mikroSql: vi.mocked(mikroSql), mikroKolonlar: vi.mocked(mikroKolonlar) });
const dogrula = (senaryo: string): void => {
  const k = kayit();
  expect(k.mikroPost.length + k.mikroSql.length + k.mikroKolonlar.length, `${senaryo}: senaryo hiç Mikro çağrısı üretmedi`).toBeGreaterThan(0);
  altinDogrula(DOSYA, senaryo, k);
};

let d: Duzenek;
beforeEach(() => {
  sabitOrtam();
  vi.stubEnv('OPS_SUMMARY_TOKEN', JETON);
  vi.stubEnv('MIKRO_CRON_SYNC', '');
  d = duzenekKur();
  vi.mocked(getMikroCreds).mockReset();
  vi.mocked(getMikroCreds).mockResolvedValue({ firmaKodu: 'F' } as Awaited<ReturnType<typeof getMikroCreds>>);
  vi.mocked(mikroPost).mockReset();
  vi.mocked(mikroSql).mockReset();
  vi.mocked(mikroSql).mockImplementation(sqlBos as unknown as typeof mikroSql);
  vi.mocked(mikroKolonlar).mockReset();
  vi.mocked(mikroKolonlar).mockResolvedValue([]);
  vi.mocked(v17MetoduKullanilabilir).mockClear();
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => { ortamiBirak(); vi.restoreAllMocks(); vi.unstubAllEnvs(); });

const U = (n: number): string => `AAAAAAAA-0000-4000-8000-${String(n).padStart(12, '0')}`;
const stokSatiri = (n: number): Govde => ({ sto_kod: `CMT-${String(n).padStart(3, '0')}`, sto_isim: `Çimento ${n}`, sto_birim1_ad: 'ADET', sto_perakende_vergi: 4 });
const cariSatiri = (n: number): Govde => ({
  cari_kod: `120.01.${String(n).padStart(4, '0')}`, cari_unvan1: `Şirin Yapı ${n}`, cari_EMail: `c${n}@example.test`, cari_CepTel: '0000',
  cari_vdaire_no: `12345${String(n).padStart(5, '0')}`, cari_vdaire_adi: 'SINAMA', cari_efatura_fl: 0, cari_hareket_tipi: 0,
});

describe('A1 — bağlantı durumu ve liste uçları', () => {
  it('GET status: HealthCheck başarılı', async () => {
    mikroKur({ HealthCheck: tamam({ Durum: 'OK' }) });
    const y = await d.cagir('GET', '/api/mikro/status');
    expect(y.kod).toBe(200);
    dogrula('status-healthcheck-tamam');
  });

  it('GET status: HealthCheck hata → StokListesiV2 yedeği', async () => {
    mikroKur({ HealthCheck: mikroReddi('yok'), StokListesiV2: tamam({ StokListesi: [stokSatiri(1)] }) });
    await d.cagir('GET', '/api/mikro/status');
    dogrula('status-healthcheck-yedek');
  });

  it('POST stok/listesi: varsayılan gövde', async () => {
    mikroKur({ StokListesiV2: tamam({ StokListesi: [] }) });
    await d.cagir('POST', '/api/mikro/stok/listesi', {});
    dogrula('stok-listesi-varsayilan');
  });

  it('POST stok/listesi: gövdeden stokKod / ilkTarih / size / index', async () => {
    mikroKur({ StokListesiV2: tamam({ StokListesi: [] }) });
    await d.cagir('POST', '/api/mikro/stok/listesi', { stokKod: 'CMT-001', ilkTarih: '2025-03-01', size: 25, index: 3 });
    dogrula('stok-listesi-govdeli');
  });

  it('POST cari/listesi: tam import, iki sayfa (200 + 1)', async () => {
    mikroKur({ CariListesiV2: (_g, n) => tamam({ CariListesi: n === 0 ? Array.from({ length: 200 }, (_, i) => cariSatiri(i + 1)) : [cariSatiri(201)] }) });
    const y = await d.cagir('POST', '/api/mikro/cari/listesi', {});
    expect(y.kod).toBe(200);
    dogrula('cari-listesi-tam-iki-sayfa');
  });

  it('POST cari/listesi: ad araması (tek sayfa, WhereStr LIKE)', async () => {
    mikroKur({ CariListesiV2: tamam({ CariListesi: [cariSatiri(1)] }) });
    await d.cagir('POST', '/api/mikro/cari/listesi', { aranan: "Şirin 'Yapı", nameSearch: "Şirin 'Yapı", arama: "Şirin 'Yapı", q: "Şirin 'Yapı", metin: "Şirin 'Yapı" });
    dogrula('cari-listesi-arama');
  });

  it('POST cari/ara: arama metni, 20 sn süre sınırı', async () => {
    mikroKur({ CariListesiV2: tamam({ CariListesi: [cariSatiri(1)] }) });
    const y = await d.cagir('POST', '/api/mikro/cari/ara', { metin: 'şirin yapı' });
    expect(y.kod).toBe(200);
    dogrula('cari-ara');
  });
});

describe('A2 — arka plan içe aktarma uçları (stok / cari / stok miktarı)', () => {
  it('POST import/stok: iki sayfa (100 + 1), sayfa başına 120 sn süre sınırı', async () => {
    mikroKur({ StokListesiV2: (_g, n) => tamam({ StokListesi: n === 0 ? Array.from({ length: 100 }, (_, i) => stokSatiri(i + 1)) : [stokSatiri(101)] }) });
    const y = await d.cagir('POST', '/api/mikro/import/stok');
    expect(y.govde).toMatchObject({ started: true });
    await d.isBitisi('mikroImport-stok');
    dogrula('import-stok-iki-sayfa');
  });

  it('POST import/stok: ilk sayfa hata → adaptif daraltma baytları', async () => {
    mikroKur({ StokListesiV2: (_g, n) => (n === 0 ? HATA : tamam({ StokListesi: [stokSatiri(1)] })) });
    await d.cagir('POST', '/api/mikro/import/stok');
    await d.isBitisi('mikroImport-stok');
    dogrula('import-stok-daraltma');
  });

  it('POST import/cari: tek sayfa', async () => {
    mikroKur({ CariListesiV2: tamam({ CariListesi: [cariSatiri(1)] }) });
    await d.cagir('POST', '/api/mikro/import/cari');
    await d.isBitisi('mikroImport-cari');
    dogrula('import-cari-tek-sayfa');
  });

  it('POST import/cari: ilk sayfa hata → adaptif daraltma baytları', async () => {
    mikroKur({ CariListesiV2: (_g, n) => (n === 0 ? HATA : tamam({ CariListesi: [cariSatiri(1)] })) });
    await d.cagir('POST', '/api/mikro/import/cari');
    await d.isBitisi('mikroImport-cari');
    dogrula('import-cari-daraltma');
  });

  it('POST import/stok-miktar: V17 yoklaması + ürün başına toplam + depo dağılımı', async () => {
    d.snapAyarla('inventory', {
      u1: { sku: 'CMT-1', companyId: 'A', source: 'mikro_import' },
      u2: { sku: 'CMT-2', companyId: 'A', source: 'mikro_import' },
    });
    mikroKur({ GenelAmacliMaliyetListesiV2: tamam({ EldekiMiktar: 10, MaliyetBedeli: 50 }) });
    const y = await d.cagir('POST', '/api/mikro/import/stok-miktar');
    expect(y.govde).toMatchObject({ started: true });
    await d.isBitisi('stokMiktarImport');
    dogrula('import-stok-miktar');
  });
});

describe('A3 — e-belge uçları', () => {
  const ebelgeYonu = (n: number) => ({ Liste: [{ FaturaNo: `TDR2026${String(n).padStart(9, '0')}`, UUID: U(n), GonderenUnvan: 'Şirin Yapı', VKN: '1234567890', OdenecekTutar: 1000 + n, FaturaTarihi: '2026-07-01T00:00:00' }] });

  it('POST ebelge/gelen: varsayılan tarih aralığı', async () => {
    mikroKur({ GelenFaturalarV2: tamam(ebelgeYonu(1)) });
    const y = await d.cagir('POST', '/api/mikro/ebelge/gelen', {});
    expect(y.kod).toBe(200);
    dogrula('ebelge-gelen-varsayilan');
  });

  it('POST ebelge/gelen: gövdeden tarih + VKN, iki sayfa (100 + 1)', async () => {
    mikroKur({ GelenFaturalarV2: (_g, n) => tamam({ Liste: n === 0 ? Array.from({ length: 100 }, (_, i) => ebelgeYonu(i + 1).Liste[0]) : ebelgeYonu(101).Liste }) });
    await d.cagir('POST', '/api/mikro/ebelge/gelen', { ilkTarih: '2026-06-01', sonTarih: '2026-06-30', vkn: '123-456-7890' });
    dogrula('ebelge-gelen-govdeli-iki-sayfa');
  });

  it('POST ebelge/eirsaliye: giden (varsayılan)', async () => {
    mikroKur({ EIrsaliyeListesiV2: tamam({ Liste: [{ BelgeNo: 'IRS1', UUID: U(11), AliciUnvan: 'Çelik İnşaat', IrsaliyeTarihi: '2026-07-02T00:00:00' }] }) });
    await d.cagir('POST', '/api/mikro/ebelge/eirsaliye', {});
    dogrula('ebelge-eirsaliye-giden');
  });

  it('POST ebelge/eirsaliye: gelen, gövdeden tarih', async () => {
    mikroKur({ EIrsaliyeListesiV2: tamam({ Liste: [{ BelgeNo: 'IRS2', UUID: U(12), AliciUnvan: 'Çelik İnşaat', IrsaliyeTarihi: '2026-07-02T00:00:00' }] }) });
    await d.cagir('POST', '/api/mikro/ebelge/eirsaliye', { yon: 'gelen', ilkTarih: '2026-05-01', sonTarih: '2026-05-31' });
    dogrula('ebelge-eirsaliye-gelen');
  });

  it('POST ebelge/durum: giden e-fatura (varsayılan) ve gelen e-arşiv', async () => {
    mikroKur({ EBelgeDurumSorgulamaV2: tamam({ BelgeDurumKodu: '1002', BelgeDurumAciklamasi: 'Fatura zarflandı' }) });
    await d.cagir('POST', '/api/mikro/ebelge/durum', { uuid: U(21) });
    await d.cagir('POST', '/api/mikro/ebelge/durum', { uuid: U(22), yon: 'gelen', tur: 'e-arsiv' });
    dogrula('ebelge-durum');
  });

  it('GET ebelge/mukellef/:vkn', async () => {
    mikroKur({ EMukellefSorgulamaV2: tamam({ Mukellef: true }) });
    const y = await d.cagir('GET', '/api/mikro/ebelge/mukellef/:vkn', undefined, undefined, { params: { vkn: '1234567890' } });
    expect(y.kod).toBe(200);
    dogrula('ebelge-mukellef');
  });

  it('POST ebelge/pdf: gelen (uuid) ve giden (faturaGuid)', async () => {
    const buyuk = 'A'.repeat(600);
    mikroKur({ GelenFaturaPdfV2: tamam({ PDF: buyuk }), FaturaPdfV2: tamam({ PDF: buyuk }) });
    await d.cagir('POST', '/api/mikro/ebelge/pdf', { uuid: U(31) });
    await d.cagir('POST', '/api/mikro/ebelge/pdf', { faturaGuid: U(32) });
    dogrula('ebelge-pdf');
  });

  it('POST ebelge/xml: e-fatura giden, e-arşiv gelen, e-irsaliye', async () => {
    const buyuk = '<xml>'.padEnd(300, 'x');
    mikroKur({ EBelgeXMLV2: tamam({ XML: buyuk }) });
    await d.cagir('POST', '/api/mikro/ebelge/xml', { uuid: U(41) });
    await d.cagir('POST', '/api/mikro/ebelge/xml', { uuid: U(42), tur: 'e-arsiv', yon: 'gelen' });
    await d.cagir('POST', '/api/mikro/ebelge/xml', { uuid: U(43), tur: 'e-irsaliye' });
    dogrula('ebelge-xml');
  });
});

describe('A4 — GİB durum sorgusu ve tanı uçları', () => {
  const E = (n: number): string => `BBBBBBBB-1111-2222-3333-${String(n).padStart(12, '0')}`;
  const satisFaturasi = (sira: number): Record<string, unknown> => ({
    id: `{G${sira}}`, companyId: 'A', cha_tip: '0', cha_ebelge_Islemturu: '1', cha_uuid: `{${E(sira)}}`, cha_evrakno_seri: '', cha_evrakno_sira: sira,
    cha_tarihi: '2026-07-01 00:00:00', cha_kod: '120.01.0042', cha_meblag: 8500,
  });

  it('POST import/gib-durum: iki adaylı tarama (süre sınırı bütçeden)', async () => {
    vi.mocked(d.C.loadCompanyDocs).mockImplementation((async (coll: string) => (coll === 'mikroFaturalar' ? [satisFaturasi(389), satisFaturasi(396)] : [])) as typeof d.C.loadCompanyDocs);
    mikroKur({ EBelgeDurumSorgulamaV2: tamam({ BelgeDurumKodu: '1002', BelgeDurumAciklamasi: 'Fatura zarflandı', ZarfDurumKodu: '1001', GIBDurumKodu: '1300' }) });
    const y = await d.cagir('POST', '/api/mikro/import/gib-durum', {});
    expect(y.kod).toBe(200);
    dogrula('import-gib-durum');
  });

  it('GET ebelge-durum-tani: ETTN başına EBelgeTipi 0 ve 1', async () => {
    const CHA = ['cha_tip', 'cha_evrak_tip', 'cha_cinsi', 'cha_iptal', 'cha_meblag', 'cha_uuid', 'cha_ebelge_turu', 'cha_efatura_belge_tipi', 'cha_ebelge_Islemturu'];
    vi.mocked(mikroKolonlar).mockImplementation(async (t: string) => (t === 'CARI_HESAP_HAREKETLERI' ? CHA : t === 'EBELGE_GONDERIM_KUYRUK_LOG' ? ['kyr_Guid', 'kyr_create_date', 'kyr_durum'] : []));
    vi.mocked(mikroSql)
      .mockResolvedValueOnce({ rows: [{ adet: 3 }], hata: null })
      .mockResolvedValueOnce({ rows: [{ kyr_durum: 2 }], hata: null })
      .mockResolvedValueOnce({ rows: [{ cha_tip: 0, adet: 5 }], hata: null })
      .mockResolvedValueOnce({ rows: [{ cha_evrakno_sira: 101, ettn: E(101) }, { cha_evrakno_sira: 102, ettn: E(102) }], hata: null });
    mikroKur({ EBelgeDurumSorgulamaV2: tamam({ Durum: 'KABUL' }) });
    const y = await d.cagir('GET', '/api/mikro/ebelge-durum-tani', undefined, undefined, { headers: { 'x-ops-token': JETON }, query: {} });
    expect(y.kod).toBe(200);
    dogrula('ebelge-durum-tani');
  });

  it('GET fatura-tani?sira=: Mikro başlıkları + giden faturanın GİB durumu (EBelgeTipi 0 ve 1)', async () => {
    d.pgAyarla(async () => ({ rows: [] }));
    vi.mocked(mikroKolonlar).mockResolvedValue(['CHA_GUID', 'cha_tip', 'cha_iptal', 'cha_uuid', 'cha_ebelge_turu', 'cha_ebelge_Islemturu']);
    mikroKur({ EBelgeDurumSorgulamaV2: tamam({ Durum: 'KABUL' }) });
    vi.mocked(mikroSql).mockImplementation((async (sorgu: string) => {
      if (/^SELECT cha\.CHA_GUID AS guid, ISNULL/.test(sorgu)) return { rows: [{ guid: `{${E(1)}}`, iptal: 0 }], hata: null };
      return { rows: [{ guid: `{${E(389)}}`, ettn: E(389), cha_tip: 0, faturaKosulu: 1, cha_evrakno_sira: 389 }], hata: null };
    }) as unknown as typeof mikroSql);
    const y = await d.cagir('GET', '/api/mikro/fatura-tani', undefined, undefined, { headers: { 'x-ops-token': JETON }, query: { sira: '389' } });
    expect([200, 502]).toContain(y.kod);
    dogrula('fatura-tani-sira');
  });
});

describe('A5 — SQL ile okuyan ham SqlVeriOkuV2 çağrıları ve maliyet listesi', () => {
  it('POST import/faturalar: tek SELECT (TOP 2000), seçeneksiz', async () => {
    mikroKur({ SqlVeriOkuV2: tamam([{ SQLResult1: [] }]) });
    const y = await d.cagir('POST', '/api/mikro/import/faturalar', {});
    expect([200, 502]).toContain(y.kod);
    dogrula('import-faturalar-ham-sql');
  });

  it('POST pull/bakiye: cari bakiye SELECT (ham SqlVeriOkuV2)', async () => {
    mikroKur({ SqlVeriOkuV2: tamam([{ SQLResult1: [] }]) });
    await d.cagir('POST', '/api/mikro/pull/bakiye', {});
    dogrula('pull-bakiye-ham-sql');
  });
});

describe('A6 — yalnız mikroSql / mikroKolonlar kullanan okuyan uçlar (taşınmaz: imzaları değişmez; SQL metni ve süre seçeneği kaydı)', () => {
  const STH = [...TEMEL_SATIR_KOLONLARI, 'sth_iskonto1', 'sth_iskonto2', 'sth_masraf1', 'sth_masraf2', 'sth_masraf_vergi', 'sth_isk_mas1', 'sth_masraf_vergi_pntr', 'sth_aciklama'];
  const CHA = ['cha_tip', 'cha_meblag', 'cha_aratoplam', 'cha_ft_iskonto1', 'cha_ft_iskonto2', 'cha_isk_mas1'];
  const STOK = ['STO_KOD', 'STO_ISIM', 'sto_Guid'];
  const sema = () => vi.mocked(mikroKolonlar).mockImplementation(async (t: string) => (t === 'STOK_HAREKETLERI' ? STH : t === 'CARI_HESAP_HAREKETLERI' ? CHA : t === 'STOKLAR' ? STOK : []));
  const ops = { headers: { 'x-ops-token': JETON }, query: {} as Record<string, unknown> };

  it('GET cari-hareket/turler ve /:cariKod', async () => {
    await d.cagir('GET', '/api/mikro/cari-hareket/turler');
    await d.cagir('GET', '/api/mikro/cari-hareket/:cariKod', undefined, undefined, { params: { cariKod: '120.01.0001' } });
    dogrula('cari-hareket-okuma');
  });

  it('POST fatura/kalemler', async () => {
    await d.cagir('POST', '/api/mikro/fatura/kalemler', { seri: 'A', sira: 389 });
    dogrula('fatura-kalemler');
  });

  it('GET sema-kesif (ops jetonu)', async () => {
    await d.cagir('GET', '/api/mikro/sema-kesif', undefined, undefined, { ...ops, query: { tablo: 'STOKLAR' } });
    dogrula('sema-kesif');
  });

  it('GET iskonto-tutarsizlik, birim-sapmasi, matrah-tani (şema bilinir)', async () => {
    sema();
    await d.cagir('GET', '/api/mikro/iskonto-tutarsizlik', undefined, undefined, ops);
    await d.cagir('GET', '/api/mikro/birim-sapmasi', undefined, undefined, ops);
    await d.cagir('GET', '/api/mikro/matrah-tani', undefined, undefined, ops);
    dogrula('iskonto-birim-matrah-tani');
  });

  it('GET seri-ozet (ops jetonu, PG sahte)', async () => {
    d.pgAyarla(async () => ({ rows: [] }));
    await d.cagir('GET', '/api/mikro/seri-ozet', undefined, undefined, ops);
    dogrula('seri-ozet');
  });

  it('POST pull/kdv, pull/personel, pull/uretim-receteleri, pull/cari-adres, pull/mizan (şema okunamayınca 502 yolu da kayıtlı)', async () => {
    for (const yol of ['kdv', 'personel', 'uretim-receteleri', 'cari-adres', 'mizan']) await d.cagir('POST', `/api/mikro/pull/${yol}`, { period: '2026-06' });
    dogrula('pull-sql-uclari');
  });
});

altinKapat(DOSYA);
describe('kayıt dosyası', () => {
  it('bayat senaryo yok: kayit/uclar.json içindeki her senaryo bu dosyada sürülüyor', () => {
    if (process.env.ALTIN_KAYIT_YAZ === '1') return;
    expect(diskSenaryolari(DOSYA).sort()).toEqual(kullanilanSenaryolar(DOSYA).sort());
  });
});
