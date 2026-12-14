// @vitest-environment node
/**
 * mikroRoutes.ebelgeGece.test.ts — e-Belge Merkezi her gece çeker + e-belge durum belgesi (şartname `.wf/SARTNAME-ebelge-gece.md`
 * EG1–EG7; § 6 «v2: kapı sonrası» öncekilerin yerine geçer; 08.12.2026).
 *
 * NEDEN VAR: canlıda `eBelgeler` koleksiyonu BOŞTU (çekim yalnız elle düğmeyle), Pano E-Belge kartı hiçbir kodun yazmadığı bir alanı
 * okuyup hep «GİB Bağlı Değil» diyordu, «giden» ucu yanlış tabloyu okuyordu ve `eBelgeYaz` kimliği okunamayan satıra RASTGELE kimlik
 * verip aynı satırı her çekimde yeni belge yapıyordu. Bu dosya dört sözü sınar:
 *   1. 03:20 gece işi faturadan siparişten SONRA, stok miktarından ÖNCE e-belge çeker; adıma ulaşan her koşuda TAM İKİ günlük satırı.
 *   2. Elle uçlar (`ebelge/gelen`, `ebelge/eirsaliye`) AYNI işlevi koşar, HTTP davranışları değişmedi; `ebelge/giden` kalktı.
 *   3. Durum belgesi `settings/<kiracı>__gib`: dört DÜZ blok, her yazıcı YALNIZ kendi bloğunu yazar; `GET ebelge/ozet` yalnız onları döner.
 *   4. Kimliksiz satır yazılmaz; satırların HEPSİ kimliksizse bu veri değil okuma arızasıdır.
 *
 * SAHTE OLANLAR (yalnız süreç dışına çıkanlar): `mikroPost` / `mikroSql` (Mikro'ya hiç istek gitmez), `node-cron` (03:20 işi GERÇEK
 * `zamanla` kaydından yakalanıp elle koşturulur), saat (`Date`; süre bütçesi ve `zaman` damgası için). Yazımlar sahte adminDb'nin
 * belleğine düşer (mikroRoutes.testDuzenegi). Gerçek `server.ts` zinciri + gerçek SQL: src/server/geceFaturadanSiparis.zincir.test.ts.
 *
 * vi.mock blokları BURADA kalmak zorunda (vitest hoisting) — tarif: mikroRoutes.testDuzenegi `mikroMockTarifi`.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import express, { type RequestHandler } from 'express';
import http from 'node:http';
import cron from 'node-cron';
import { duzenekKur, type Duzenek, type Yazim } from './mikroRoutes.testDuzenegi';
import type { MikroRouteCtx } from './mikroRoutes.js';
import { getMikroCreds, mikroBugun, mikroKolonlar, mikroPost, mikroSql, v17MetoduKullanilabilir } from '../mikroClient.js';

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
    // Gerçek işlevi sarar (`mockReset()` özgün gerçekleştirimi geri getirir); sonda testleri `mockReturnValue` ile bozuk gün verebilir.
    mikroBugun: vi.fn(gercek.mikroBugun),
    mikroPost: vi.fn(),
    mikroSql: vi.fn(async () => ({ rows: [] as Record<string, unknown>[], hata: null })),
    mikroKolonlar: vi.fn(async () => [] as string[]),
    mikroVergiOranlari: vi.fn(async () => new Map<number, number>()),
    vergiOraniCoz: vi.fn(() => null),
    // Gece stok miktarı adımının yoklaması AÇIKÇA «geçmedi»: adım yine TEK satır yazar (adıma ulaşıldığının kanıtı), iş başlatmaz.
    v17MetoduKullanilabilir: vi.fn(async () => false),
  };
});

// ════════════════════════════════════════════════════════════════════════════
// SABİTLER + SAHTE MİKRO
// ════════════════════════════════════════════════════════════════════════════

const GECE = '20 3 * * *';
/** Öğlen (UTC): `mikroBugun()` makinenin saat diliminden bağımsız aynı günü verir. */
const SIMDI = new Date('2026-12-08T09:00:00.000Z');
const SIMDI_ISO = '2026-12-08T09:00:00.000Z';
/** Gece penceresi: son 90 gün → bugün. */
const PENCERE = { IlkTarih: '2026-09-09', SonTarih: '2026-12-08' };
const DAKIKA = 60_000;
const SISTEM = { uid: 'system', email: '' };
const CAGIRAN = { uid: 'u1', email: 'a@cetpa.com.tr' };
const YOL_GELEN = '/api/mikro/ebelge/gelen';
const YOL_IRSALIYE = '/api/mikro/ebelge/eirsaliye';
const YOL_OZET = '/api/mikro/ebelge/ozet';
const YOL_GIB = '/api/mikro/import/gib-durum';
/** Mikro'nun zarf DIŞINDA gönderilen istekte (eski istek biçimi) verdiği yanıt (ölçü 08.12.2026). */
const MIKRO_METNI = 'İstenilen aralıktaki kayıtlar getirilirken hata oluştu. Lütfen tekrar deneyin.';
/** Sayfa tavanına (50 dolu sayfa) ulaşan çekimin notu (EK2). */
const TAVAN_NOTU = '⚠ SAYFA TAVANINA ÇARPTI, veri eksik olabilir';

type MikroYanit = { ok: boolean; status: number; data: unknown };
/** Sabit yanıt ya da (gövde, o yöntemin kaçıncı çağrısı) → yanıt. İşlev fırlatabilir (ağ hatası). */
type Cevap = MikroYanit | ((govde: Record<string, unknown>, cagri: number) => MikroYanit | Promise<MikroYanit>);
interface MikroSahnesi {
  /** `GelenFaturalarV2`. Verilmezse boş liste. */
  gelen?: Cevap;
  /** `EIrsaliyeListesiV2`, `EIrsaliyeTipi: 0`. */
  irsGiden?: Cevap;
  /** `EIrsaliyeListesiV2`, `EIrsaliyeTipi: 1`. */
  irsGelen?: Cevap;
  /** `EBelgeDurumSorgulamaV2` (GİB durum taraması). */
  durum?: Cevap;
  /** `GelenFaturaPdfV2` (tanı ucu `?pdf=1` sondası). */
  pdfGelen?: Cevap;
  /** `FaturaPdfV2` (tanı ucu `?pdf=1` sondası). */
  pdfFatura?: Cevap;
  /** `EBelgeXMLV2` (tanı ucu `?pdf=1` sondası). */
  xml?: Cevap;
}

/** Liste yöntemlerinin zarfı: `Data = { <Liste>: [...] }` (mikroClient.mikroSatirlar). */
const liste = (satirlar: Record<string, unknown>[]): MikroYanit =>
  ({ ok: true, status: 200, data: { result: [{ StatusCode: 200, IsError: false, ErrorMessage: null, Data: { Liste: satirlar } }] } });
/** Mikro'nun KENDİ reddi: HTTP 200 + `IsError: true`. */
const mikroReddi = (mesaj: string): MikroYanit => ({ ok: true, status: 200, data: { result: [{ StatusCode: 400, IsError: true, ErrorMessage: mesaj }] } });
const BOS: MikroYanit = { ok: true, status: 200, data: { result: [{ Data: [] }] } };

const U = (n: number): string => `AAAAAAAA-0000-4000-8000-${String(n).padStart(12, '0')}`;
const I = (n: number): string => `CCCCCCCC-0000-4000-8000-${String(n).padStart(12, '0')}`;
const gelenSatiri = (n: number, ek: Record<string, unknown> = {}): Record<string, unknown> => ({
  FaturaNo: `TDR2026${String(n).padStart(9, '0')}`, UUID: U(n), GonderenUnvan: 'Şirin Yapı Malzemeleri', VKN: '1234567890',
  OdenecekTutar: 1000 + n, FaturaTarihi: '2026-12-01T00:00:00', ...ek,
});
const irsaliyeSatiri = (n: number, ek: Record<string, unknown> = {}): Record<string, unknown> => ({
  BelgeNo: `IRS2026${String(n).padStart(9, '0')}`, UUID: I(n), AliciUnvan: 'Çelik İnşaat', IrsaliyeTarihi: '2026-12-02T00:00:00', ...ek,
});
/** UUID'si de belge numarası da OKUNAMAYAN satır (alan adı değişmiş / boş gelmiş): yazılmaz, sayılır (EG2). */
const kimliksizSatir = (n: number, ek: Record<string, unknown> = {}): Record<string, unknown> => ({
  GonderenUnvan: `Kimliği Okunamayan ${n}`, VKN: '9876543210', OdenecekTutar: 50 + n, FaturaTarihi: '2026-12-03T00:00:00', ...ek,
});
const gelenSayfasi = (taban: number, adet: number): MikroYanit => liste(Array.from({ length: adet }, (_, i) => gelenSatiri(taban + i)));
const irsaliyeSayfasi = (taban: number, adet: number): MikroYanit => liste(Array.from({ length: adet }, (_, i) => irsaliyeSatiri(taban + i)));

/** GİB taramasının ADAYI olan satış e-faturası (`mikroFaturalar` ham cha_* biçimi; kalıp: mikroRoutes.gibDurum.test.ts). */
const E = (n: number): string => `BBBBBBBB-1111-2222-3333-${String(n).padStart(12, '0')}`;
const satisFaturasi = (sira: number): Record<string, unknown> => ({
  id: `{G${sira}}`, companyId: 'A', cha_tip: '0', cha_ebelge_Islemturu: '1', cha_uuid: `{${E(sira)}}`, cha_evrakno_seri: '', cha_evrakno_sira: sira,
  cha_tarihi: '2026-12-01 00:00:00', cha_kod: '120.01.0042', cha_meblag: 8500,
});
const gibYaniti = (kod: string, aciklama: string): MikroYanit => ({ ok: true, status: 200, data: { result: [{ StatusCode: 200, IsError: false, ErrorMessage: null,
  Data: { BelgeDurumKodu: kod, BelgeDurumAciklamasi: aciklama, ZarfDurumKodu: '1001', ZarfDurumAciklamasi: 'Zarf gönderildi', GIBDurumKodu: '1300', GIBDurumAciklamasi: 'BAŞARIYLA TAMAMLANDI' } }] } });

/** `mikroPost` sahtesi: yöntem (ve e-irsaliyede yön) başına sahne yanıtı. Sahnede olmayan her çağrı boş döner. */
function mikroKur(s: MikroSahnesi = {}): void {
  const sayac = { gelen: 0, irsGiden: 0, irsGelen: 0, durum: 0, pdfGelen: 0, pdfFatura: 0, xml: 0 };
  const coz = async (c: Cevap | undefined, govde: Record<string, unknown>, n: number): Promise<MikroYanit> =>
    (c === undefined ? liste([]) : typeof c === 'function' ? c(govde, n) : c);
  vi.mocked(mikroPost).mockReset();
  vi.mocked(mikroPost).mockImplementation((async (yontem: string, govde: Record<string, unknown>) => {
    if (yontem === 'GelenFaturalarV2') return coz(s.gelen, govde, sayac.gelen++);
    if (yontem === 'EIrsaliyeListesiV2') return govde.EIrsaliyeTipi === 1 ? coz(s.irsGelen, govde, sayac.irsGelen++) : coz(s.irsGiden, govde, sayac.irsGiden++);
    if (yontem === 'EBelgeDurumSorgulamaV2') return s.durum === undefined ? BOS : coz(s.durum, govde, sayac.durum++);
    if (yontem === 'GelenFaturaPdfV2') return s.pdfGelen === undefined ? BOS : coz(s.pdfGelen, govde, sayac.pdfGelen++);
    if (yontem === 'FaturaPdfV2') return s.pdfFatura === undefined ? BOS : coz(s.pdfFatura, govde, sayac.pdfFatura++);
    if (yontem === 'EBelgeXMLV2') return s.xml === undefined ? BOS : coz(s.xml, govde, sayac.xml++);
    return BOS;   // SqlVeriOkuV2 (gece cari bakiye sorgusu, iptal süpürgesi): boş
  }) as unknown as typeof mikroPost);
}
/** Bir Mikro yönteminin çağrıları: [yöntem, gövde] (seçeneksiz çağrı: argüman sayısı ayrıca sınanır). */
const mikroCagrilari = (...yontemler: string[]): Array<[string, Record<string, unknown>]> =>
  vi.mocked(mikroPost).mock.calls.filter(c => yontemler.includes(c[0])).map(c => [c[0], c[1]]);
const EBELGE_YONTEMLERI = ['GelenFaturalarV2', 'EIrsaliyeListesiV2'];

// ── Düzenek yardımcıları ─────────────────────────────────────────────────────

interface GeceSecenegi extends MikroSahnesi {
  /** `loadCompanyDocs` sahtesi: koleksiyon → dokümanlar (yoksa []). */
  belgeler?: Record<string, Array<Record<string, unknown>>>;
  /** Hedef kiracı (`MIKRO_CRON_COMPANY_ID`); varsayılan 'A'. */
  ortamKiracisi?: string;
  kilit?: { aciklama: string; baslangic: string };
  /** Rotalar kaydedildikten SONRA, iş koşmadan ÖNCE (havuz, snapshot, sahte db). */
  hazirla?: (d: Duzenek) => void;
}
/** Rotaları GERÇEK modülle kurar; 03:20 işini KOŞTURMAZ (çağıran `kostur()` der). */
function geceKur(s: GeceSecenegi = {}): { d: Duzenek; kostur: () => Promise<void> } {
  vi.stubEnv('MIKRO_CRON_SYNC', 'true');
  vi.stubEnv('MIKRO_CRON_COMPANY_ID', s.ortamKiracisi ?? 'A');
  vi.mocked(cron.schedule).mockClear();
  const d = duzenekKur();
  if (s.kilit) d.kilitAyarla(s.kilit);
  mikroKur(s);
  vi.mocked(d.C.loadCompanyDocs).mockImplementation(async (coll: string) => s.belgeler?.[coll] ?? []);
  s.hazirla?.(d);
  const kayit = vi.mocked(cron.schedule).mock.calls.find(c => c[0] === GECE);
  if (!kayit) throw new Error(`${GECE} işi kayıtlı değil`);
  return { d, kostur: () => (kayit[1] as () => Promise<void>)() };
}
async function geceKostur(s: GeceSecenegi = {}): Promise<Duzenek> {
  const { d, kostur } = geceKur(s);
  await kostur();
  return d;
}
/** Elle uç testleri: gece işi KAYITSIZ düzenek + sahte Mikro. */
function ucKur(s: MikroSahnesi = {}): Duzenek {
  const d = duzenekKur();
  mikroKur(s);
  return d;
}

const islemler = (d: Duzenek): string[] => d.syncLog.mock.calls.map(c => String(c[0]));
const gunlukSatirlari = (d: Duzenek, islem: string): unknown[][] => d.syncLog.mock.calls.filter(c => c[0] === islem);
/** Gece günlük satırının TAM şekli (sistem aktörü, denetim hedef kiracıda). */
const gunluk = (islem: string, ozet: unknown, basarili: boolean, hata: unknown, kiraci = 'A'): unknown[] =>
  [islem, 'eBelgeler', ozet, basarili, null, hata, expect.any(Number), SISTEM, undefined, { denetimKiracisi: kiraci }];
/** [özet, başarılı, hata] — satırın sözü. */
const soz = (c: unknown[]): unknown[] => [c[2], c[3], c[5]];
const SON_DORT = ['faturadan-siparis', 'GelenFaturalarV2', 'EIrsaliyeListesiV2', 'GenelAmacliMaliyetListesiV2'];

/** `eBelgeler`'e düşen yazımların kimlikleri (sıralı, yinelenenler dâhil). */
const belgeKimlikleri = (d: Duzenek): string[] => d.koleksiyon('eBelgeler').map(y => y.ref.id);
const durumYazimlari = (d: Duzenek, kiraci = 'A'): Yazim[] => d.koleksiyon('settings').filter(y => y.ref.id === `${kiraci}__gib`);
/** Durum belgesinin BİRİKMİŞ hâli: her yazım `set(merge)` → sığ birleşim (pgShim `mergeDocData` paritesi). */
const durumBelgesi = (d: Duzenek, kiraci = 'A'): Record<string, unknown> =>
  durumYazimlari(d, kiraci).reduce<Record<string, unknown>>((dok, y) => ({ ...dok, ...(y.data ?? {}) }), {});
const blok = (basarili: boolean, not: unknown, zaman: string = SIMDI_ISO): Record<string, unknown> => ({ basarili, zaman, not });
/** EG4 değişmezi: `settings`'e düşen HER yazım kiracının `__gib` belgesine, `set(merge)` ile ve TEK DÜZ blok taşıyarak gider.
 *  Merge'siz ya da çok anahtarlı yazım öteki blokları silerdi (iç içe `eIrsaliye` nesnesi tam bunu yapardı). */
function duzBlokIddiasi(d: Duzenek, kiraci = 'A'): void {
  const yazimlar = d.koleksiyon('settings');
  expect(yazimlar.map(y => y.ref.id).filter(id => id !== `${kiraci}__gib`), 'başka `settings` belgesine yazım').toEqual([]);
  for (const y of yazimlar) {
    expect([y.op, d.mergeMi(y)], JSON.stringify(y.data)).toEqual(['set', true]);
    const anahtarlar = Object.keys(y.data ?? {});
    expect(anahtarlar).toHaveLength(1);
    expect(['durumSorgu', 'gelen', 'eIrsaliyeGiden', 'eIrsaliyeGelen']).toContain(anahtarlar[0]);
    expect(Object.keys((y.data ?? {})[anahtarlar[0]] as Record<string, unknown>).sort()).toEqual(['basarili', 'not', 'zaman']);
  }
}
/** `settings` koleksiyonuna yazım / okuma FIRLATSIN (öteki koleksiyonlar gerçek sahteye gider). */
function ayarlarPatlasin(d: Duzenek, mesaj: string): void {
  const gercek = d.C.getAdminDb();
  const sahte = {
    ...gercek,
    collection: (coll: string) => {
      const k = gercek.collection(coll);
      if (coll !== 'settings') return k;
      return { ...k, doc: (id?: string) => ({ ...k.doc(id), set: async () => { throw new Error(mesaj); }, get: async () => { throw new Error(mesaj); } }) };
    },
  };
  d.C.getAdminDb = () => sahte as unknown as ReturnType<MikroRouteCtx['getAdminDb']>;
}
const denetimler = (d: Duzenek): unknown[][] => vi.mocked(d.C.writeAuditLog).mock.calls;
const sira = <T extends unknown[]>(m: { calls: T[]; invocationCallOrder: number[] }, sec: (c: T) => boolean): number[] =>
  m.calls.map((c, i) => (sec(c) ? m.invocationCallOrder[i] : -1)).filter(n => n >= 0);

let uyari: ReturnType<typeof vi.spyOn>;
let hataCiktisi: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: SIMDI });
  vi.mocked(getMikroCreds).mockReset();
  vi.mocked(getMikroCreds).mockImplementation((async () => ({ firmaKodu: 'F' })) as unknown as typeof getMikroCreds);
  vi.mocked(mikroBugun).mockReset();
  vi.mocked(mikroSql).mockReset();
  vi.mocked(mikroSql).mockImplementation((async () => ({ rows: [], hata: null })) as unknown as typeof mikroSql);
  vi.mocked(v17MetoduKullanilabilir).mockReset();
  vi.mocked(v17MetoduKullanilabilir).mockResolvedValue(false);
  vi.mocked(mikroKolonlar).mockReset();
  vi.mocked(mikroKolonlar).mockImplementation((async () => []) as unknown as typeof mikroKolonlar);
  vi.spyOn(console, 'log').mockImplementation(() => {});
  uyari = vi.spyOn(console, 'warn').mockImplementation(() => {});
  hataCiktisi = vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllEnvs(); });

// ════════════════════════════════════════════════════════════════════════════
// 1. GECE ADIMI
// ════════════════════════════════════════════════════════════════════════════

describe('03:20 gece işi — e-belge çekimi adımı (EG6)', () => {
  it('başarılı çekim (gelen 2; e-irsaliye giden 1, gelen 0): belgeler hedef kiracıya, iki günlük satırı TAM metinle, durum belgesinde dört DÜZ blok', async () => {
    const d = await geceKostur({
      gelen: liste([gelenSatiri(1), gelenSatiri(2)]), irsGiden: liste([irsaliyeSatiri(1)]), irsGelen: liste([]),
      // GİB taramasının bir adayı olsun: `durumSorgu` bloğu yalnız Mikro en az bir belgeye durum döndüğünde yazılır.
      belgeler: { mikroFaturalar: [satisFaturasi(389)] }, durum: gibYaniti('1002', 'Fatura zarflandı'),
    });
    // Belgeler: kimlik = UUID; kiracı damgası; eşleyicinin alanları (tek kaynak server/mikro/eBelge.ts).
    expect(d.koleksiyon('eBelgeler').map(y => [y.op, y.ref.id, y.data?.companyId, y.data?.tur, y.data?.yon, y.data?.belgeNo])).toEqual([
      ['set', U(1), 'A', 'e-fatura', 'gelen', 'TDR2026000000001'],
      ['set', U(2), 'A', 'e-fatura', 'gelen', 'TDR2026000000002'],
      ['set', I(1), 'A', 'e-irsaliye', 'giden', 'IRS2026000000001'],
    ]);
    expect(d.koleksiyon('eBelgeler')[0].data).toMatchObject({
      uuid: U(1), alici: 'Şirin Yapı Malzemeleri', vergiNo: '1234567890', tutar: 1001, belgeDate: '2026-12-01', durum: 'Bekliyor', kaynak: 'mikro', syncedAt: 'TS',
    });
    // Günlük: adıma ulaşan koşuda TAM İKİ sistem satırı; özet «N kayıt» ile başlar (açılış tanısının `kayit` deseni).
    expect(gunlukSatirlari(d, 'GelenFaturalarV2')).toEqual([gunluk('GelenFaturalarV2', '2 kayıt', true, null)]);
    expect(gunlukSatirlari(d, 'EIrsaliyeListesiV2')).toEqual([gunluk('EIrsaliyeListesiV2', '1 kayıt (giden 1, gelen 0)', true, null)]);
    // Sıra (EH1): faturadan sipariş → gelen e-fatura → e-irsaliye → stok miktarı; gece 18 → 20 satır.
    expect(islemler(d).slice(-4)).toEqual(SON_DORT);
    expect(islemler(d)).toHaveLength(20);
    // Durum belgesi `settings/A__gib`: dört DÜZ blok, her biri { basarili, zaman, not }.
    expect(durumBelgesi(d)).toEqual({
      durumSorgu: blok(true, '1 belge soruldu · kodlar: 1002×1'),
      gelen: blok(true, '2 kayıt'),
      eIrsaliyeGiden: blok(true, '1 kayıt'),
      eIrsaliyeGelen: blok(true, '0 kayıt'),
    });
    expect(durumYazimlari(d).map(y => Object.keys(y.data ?? {})[0])).toEqual(['durumSorgu', 'gelen', 'eIrsaliyeGiden', 'eIrsaliyeGelen']);
    duzBlokIddiasi(d);
    // Gecede ucun ayrı denetim satırı YAZILMAZ (ortak işlev denetim yazmaz; tek denetim günlüğün içindeki, hedef kiracıda).
    expect(denetimler(d).map(c => c[1]).filter(a => a === 'Gelen e-Fatura Listesi' || a === 'e-İrsaliye Listesi')).toEqual([]);
  });

  it('pencere son 90 gün → bugün; sırayla gelen e-fatura, e-irsaliye giden (tip 0), e-irsaliye gelen (tip 1); Mikro\'dan yalnız OKUMA', async () => {
    const d = await geceKostur();
    expect(mikroCagrilari(...EBELGE_YONTEMLERI)).toEqual([
      ['GelenFaturalarV2', { ...PENCERE, GIBFaturaNo: '', VKNo: '', Size: 100, Index: 0 }],
      ['EIrsaliyeListesiV2', { ...PENCERE, EIrsaliyeTipi: 0, Size: 100, Index: 0 }],
      ['EIrsaliyeListesiV2', { ...PENCERE, EIrsaliyeTipi: 1, Size: 100, Index: 0 }],
    ]);
    // ZARF İÇİ (EG12): parametreler `Mikro` nesnesinin İÇİNDE gider (`mikroPost` üçüncü argümanı true). 30.07.2026'dan beri zarfın
    // DIŞINDA gönderiliyordu; Mikro tarih aralığını görmüyor, her çağrıya «İstenilen aralıktaki kayıtlar getirilirken hata oluştu»
    // diyordu (e-Belge Merkezi «Gelen» hiç çalışmadı). Dördüncü argüman (yazım seçeneği / zaman aşımı) yok.
    expect(vi.mocked(mikroPost).mock.calls.filter(c => EBELGE_YONTEMLERI.includes(c[0])).map(c => c.slice(2))).toEqual([[true], [true], [true]]);
    // Bütün gecede Mikro'ya giden yöntemler salt okur: kaydet / sil / iptal yöntemi yok.
    expect([...new Set(vi.mocked(mikroPost).mock.calls.map(c => c[0]))].sort()).toEqual(['EIrsaliyeListesiV2', 'GelenFaturalarV2', 'SqlVeriOkuV2']);
    // Boş liste arıza DEĞİL: iki satır da başarılı «0 kayıt».
    expect(gunlukSatirlari(d, 'GelenFaturalarV2').map(soz)).toEqual([['0 kayıt', true, null]]);
    expect(gunlukSatirlari(d, 'EIrsaliyeListesiV2').map(soz)).toEqual([['0 kayıt (giden 0, gelen 0)', true, null]]);
    expect(d.koleksiyon('eBelgeler')).toEqual([]);
    // GİB taramasının adayı yoktu: `durumSorgu` bloğu YAZILMADI (sorgu yapılmadan «GİB bağlı» denmez).
    expect(durumBelgesi(d)).toEqual({ gelen: blok(true, '0 kayıt'), eIrsaliyeGiden: blok(true, '0 kayıt'), eIrsaliyeGelen: blok(true, '0 kayıt') });
  });

  it('SIRA (işin kendisi, yalnız günlük değil): faturadan-siparis satırı < ilk e-belge isteği < iki e-belge satırı < stok miktarı yoklaması', async () => {
    const d = await geceKostur({ gelen: liste([gelenSatiri(1)]) });
    const gunlukSirasi = (islem: string): number[] => sira(d.syncLog.mock, c => c[0] === islem);
    const mf = gunlukSirasi('faturadan-siparis'), gib = gunlukSirasi('EBelgeDurumSorgulamaV2');
    const istek = sira(vi.mocked(mikroPost).mock, c => EBELGE_YONTEMLERI.includes(c[0]));
    const gelen = gunlukSirasi('GelenFaturalarV2'), irsaliye = gunlukSirasi('EIrsaliyeListesiV2');
    const yoklama = vi.mocked(v17MetoduKullanilabilir).mock.invocationCallOrder, stok = gunlukSirasi('GenelAmacliMaliyetListesiV2');
    expect([gib.length, mf.length, istek.length, gelen.length, irsaliye.length, yoklama.length, stok.length]).toEqual([1, 1, 3, 1, 1, 1, 1]);
    const zincir = [gib[0], mf[0], istek[0], istek[2], gelen[0], irsaliye[0], yoklama[0], stok[0]];
    expect([...zincir].sort((a, b) => a - b)).toEqual(zincir);
    // GİB taraması → faturadan sipariş zincirine araya iş GİRMEZ: iki satır günlükte ardışıktır.
    const ad = islemler(d);
    expect(ad.indexOf('faturadan-siparis') - ad.indexOf('EBelgeDurumSorgulamaV2')).toBe(1);
  });

  it('hedef kiracı işin çözdüğü kiracıdır (EH2): belgeler, durum belgesi ve denetim kiracısı `MIKRO_CRON_COMPANY_ID`', async () => {
    const d = await geceKostur({ ortamKiracisi: 'ORTAM', gelen: liste([gelenSatiri(1), gelenSatiri(2, { UUID: '' })]) });
    // UUID'siz belge kiracı önekli kimlik alır: `<kiracı>__<yön>-<tür>-<vergiNo>-<belgeNo>` (belge numarası küresel benzersiz DEĞİL).
    expect(d.koleksiyon('eBelgeler').map(y => [y.ref.id, y.data?.companyId])).toEqual([[U(1), 'ORTAM'], ['ORTAM__gelen-e-fatura-1234567890-TDR2026000000002', 'ORTAM']]);
    expect(gunlukSatirlari(d, 'GelenFaturalarV2')).toEqual([gunluk('GelenFaturalarV2', '2 kayıt', true, null, 'ORTAM')]);
    expect(gunlukSatirlari(d, 'EIrsaliyeListesiV2')).toEqual([gunluk('EIrsaliyeListesiV2', '0 kayıt (giden 0, gelen 0)', true, null, 'ORTAM')]);
    expect(durumBelgesi(d, 'ORTAM')).toMatchObject({ gelen: blok(true, '2 kayıt') });
    duzBlokIddiasi(d, 'ORTAM');
  });

  it('Mikro hatası (gelen `IsError`): gelen satırı BAŞARISIZ + Mikro\'nun metni, hiçbir gelen belge yazılmaz, blok `basarili: false`; e-irsaliye yine koşar', async () => {
    const d = await geceKostur({ gelen: mikroReddi(MIKRO_METNI), irsGiden: liste([irsaliyeSatiri(1), irsaliyeSatiri(2)]), irsGelen: liste([irsaliyeSatiri(3)]) });
    const HATA = `Gelen e-fatura listesi alınamadı: ${MIKRO_METNI}`;
    expect(gunlukSatirlari(d, 'GelenFaturalarV2')).toEqual([gunluk('GelenFaturalarV2', 'gece senkronu', false, HATA)]);
    expect(d.koleksiyon('eBelgeler').filter(y => y.data?.tur === 'e-fatura')).toEqual([]);
    // Biri düştü, ötekiler koştu: e-irsaliyenin iki yönü de çekildi ve yazıldı.
    expect(mikroCagrilari('EIrsaliyeListesiV2').map(c => c[1].EIrsaliyeTipi)).toEqual([0, 1]);
    expect(d.koleksiyon('eBelgeler').map(y => [y.ref.id, y.data?.tur, y.data?.yon])).toEqual([[I(1), 'e-irsaliye', 'giden'], [I(2), 'e-irsaliye', 'giden'], [I(3), 'e-irsaliye', 'gelen']]);
    expect(gunlukSatirlari(d, 'EIrsaliyeListesiV2')).toEqual([gunluk('EIrsaliyeListesiV2', '3 kayıt (giden 2, gelen 1)', true, null)]);
    expect(durumBelgesi(d)).toEqual({ gelen: blok(false, HATA), eIrsaliyeGiden: blok(true, '2 kayıt'), eIrsaliyeGelen: blok(true, '1 kayıt') });
    duzBlokIddiasi(d);
    expect(islemler(d).slice(-4)).toEqual(SON_DORT);
  });

  it('gelen çekiminde istisna (ağ koptu): satır başarısız + hata metni, blok başarısız; e-irsaliye ve stok adımı yine koşar', async () => {
    const d = await geceKostur({ gelen: () => { throw new Error('ağ koptu'); }, irsGiden: liste([irsaliyeSatiri(1)]) });
    expect(gunlukSatirlari(d, 'GelenFaturalarV2')).toEqual([gunluk('GelenFaturalarV2', 'gece senkronu', false, 'ağ koptu')]);
    expect(gunlukSatirlari(d, 'EIrsaliyeListesiV2').map(soz)).toEqual([['1 kayıt (giden 1, gelen 0)', true, null]]);
    expect(durumBelgesi(d)).toEqual({ gelen: blok(false, 'ağ koptu'), eIrsaliyeGiden: blok(true, '1 kayıt'), eIrsaliyeGelen: blok(true, '0 kayıt') });
    expect(belgeKimlikleri(d)).toEqual([I(1)]);
    expect(islemler(d).slice(-4)).toEqual(SON_DORT);
  });

  it('«yarım liste yazılmaz»: ikinci sayfa hata verirse ilk sayfanın 100 belgesi de YAZILMAZ', async () => {
    const d = await geceKostur({ gelen: (_g, n) => (n === 0 ? gelenSayfasi(1, 100) : mikroReddi('Zaman aşımı')) });
    expect(mikroCagrilari('GelenFaturalarV2').map(c => c[1].Index)).toEqual([0, 1]);
    expect(d.koleksiyon('eBelgeler')).toEqual([]);
    expect(gunlukSatirlari(d, 'GelenFaturalarV2').map(soz)).toEqual([['gece senkronu', false, 'Gelen e-fatura listesi alınamadı: Zaman aşımı']]);
    expect(durumBelgesi(d).gelen).toEqual(blok(false, 'Gelen e-fatura listesi alınamadı: Zaman aşımı'));
  });

  it('e-irsaliye giden TAMAM + gelen Mikro hatası → TEK satır BAŞARISIZ, hata yalnız «gelen: …», özet «N kayıt (giden N)»; giden belgeleri yazılmış, iki blok ayrı değerde', async () => {
    const d = await geceKostur({ irsGiden: liste([irsaliyeSatiri(1), irsaliyeSatiri(2), irsaliyeSatiri(3)]), irsGelen: mikroReddi('Yetki yok') });
    expect(gunlukSatirlari(d, 'EIrsaliyeListesiV2')).toEqual([
      gunluk('EIrsaliyeListesiV2', '3 kayıt (giden 3)', false, 'gelen: e-İrsaliye listesi alınamadı: Yetki yok'),
    ]);
    expect(d.koleksiyon('eBelgeler').map(y => [y.ref.id, y.data?.yon, y.data?.companyId])).toEqual([[I(1), 'giden', 'A'], [I(2), 'giden', 'A'], [I(3), 'giden', 'A']]);
    expect(durumBelgesi(d)).toMatchObject({ eIrsaliyeGiden: blok(true, '3 kayıt'), eIrsaliyeGelen: blok(false, 'e-İrsaliye listesi alınamadı: Yetki yok') });
    duzBlokIddiasi(d);
    // Gelen e-fatura satırı etkilenmez.
    expect(gunlukSatirlari(d, 'GelenFaturalarV2').map(soz)).toEqual([['0 kayıt', true, null]]);
  });

  it('e-irsaliye giden hatası + gelen TAMAM → hata yalnız «giden: …», özet «N kayıt (gelen N)»; ikisi de düşerse hata «giden: … · gelen: …» ve hiçbir yön sayılmaz', async () => {
    const d = await geceKostur({ irsGiden: mikroReddi('Servis kapalı'), irsGelen: liste([irsaliyeSatiri(7), irsaliyeSatiri(8)]) });
    expect(gunlukSatirlari(d, 'EIrsaliyeListesiV2').map(soz)).toEqual([['2 kayıt (gelen 2)', false, 'giden: e-İrsaliye listesi alınamadı: Servis kapalı']]);
    expect(d.koleksiyon('eBelgeler').map(y => [y.ref.id, y.data?.yon])).toEqual([[I(7), 'gelen'], [I(8), 'gelen']]);
    expect(durumBelgesi(d)).toMatchObject({ eIrsaliyeGiden: blok(false, 'e-İrsaliye listesi alınamadı: Servis kapalı'), eIrsaliyeGelen: blok(true, '2 kayıt') });

    const ikisi = await geceKostur({ irsGiden: mikroReddi('Servis kapalı'), irsGelen: mikroReddi('Yetki yok') });
    const satir = gunlukSatirlari(ikisi, 'EIrsaliyeListesiV2');
    expect(satir).toHaveLength(1);
    expect([satir[0][3], satir[0][5]]).toEqual([false, 'giden: e-İrsaliye listesi alınamadı: Servis kapalı · gelen: e-İrsaliye listesi alınamadı: Yetki yok']);
    // Tamamlanan yön yok: özet hiçbir yön için sayı SÖYLEMEZ.
    expect(String(satir[0][2])).not.toMatch(/giden|gelen/);
    expect(ikisi.koleksiyon('eBelgeler')).toEqual([]);
    expect(durumBelgesi(ikisi)).toMatchObject({ eIrsaliyeGiden: { basarili: false }, eIrsaliyeGelen: { basarili: false } });
  });

  it('kimlik: satırların HEPSİ kimliksiz → okuma arızası (gelen satırı BAŞARISIZ, hiçbir belge yazılmaz, blok başarısız)', async () => {
    const d = await geceKostur({ gelen: liste([kimliksizSatir(1), kimliksizSatir(2), kimliksizSatir(3, { UUID: '   ', FaturaNo: '  ' })]) });
    const ARIZA = '3 satırın hiçbirinde UUID / belge no okunamadı — Mikro alan adlarını kontrol edin';
    expect(gunlukSatirlari(d, 'GelenFaturalarV2')).toEqual([gunluk('GelenFaturalarV2', 'gece senkronu', false, ARIZA)]);
    expect(d.koleksiyon('eBelgeler')).toEqual([]);
    expect(durumBelgesi(d).gelen).toEqual(blok(false, ARIZA));
    // e-İrsaliye yönünde de aynı kural: düşen yön olarak sayılır.
    const irs = await geceKostur({ irsGiden: liste([{ AliciUnvan: 'Çelik İnşaat', IrsaliyeTarihi: '2026-12-02' }]) });
    expect(gunlukSatirlari(irs, 'EIrsaliyeListesiV2').map(soz)).toEqual([
      ['0 kayıt (gelen 0)', false, 'giden: 1 satırın hiçbirinde UUID / belge no okunamadı — Mikro alan adlarını kontrol edin'],
    ]);
    expect(irs.koleksiyon('eBelgeler')).toEqual([]);
  });

  it('EK1 — zarf içi ilk gerçek yanıtta satır dizisi bulunamazsa gece «0 kayıt, başarılı» YAZMAZ: satır BAŞARISIZ, blok başarısız, belge yok (gelen + e-irsaliye iki yön)', async () => {
    const duz = (satirlar: Record<string, unknown>[]): MikroYanit => ({ ok: true, status: 200, data: { result: [{ StatusCode: 200, IsError: false, ErrorMessage: null, Data: satirlar }] } });
    const d = await geceKostur({ gelen: duz([gelenSatiri(1), gelenSatiri(2)]), irsGiden: duz([irsaliyeSatiri(1)]), irsGelen: liste([irsaliyeSatiri(2)]) });
    const GELEN = 'Mikro yanıtında satır dizisi bulunamadı (Data anahtarları: FaturaNo, UUID, GonderenUnvan, VKN, OdenecekTutar, FaturaTarihi)';
    const IRS = 'Mikro yanıtında satır dizisi bulunamadı (Data anahtarları: BelgeNo, UUID, AliciUnvan, IrsaliyeTarihi)';
    expect(gunlukSatirlari(d, 'GelenFaturalarV2')).toEqual([gunluk('GelenFaturalarV2', 'gece senkronu', false, GELEN)]);
    expect(gunlukSatirlari(d, 'EIrsaliyeListesiV2')).toEqual([gunluk('EIrsaliyeListesiV2', '1 kayıt (gelen 1)', false, `giden: ${IRS}`)]);
    // Düz dizinin satırları YAZILMADI; yalnız sağlam yönün (e-irsaliye gelen) belgesi var.
    expect(belgeKimlikleri(d)).toEqual([I(2)]);
    expect(durumBelgesi(d)).toEqual({ gelen: blok(false, GELEN), eIrsaliyeGiden: blok(false, IRS), eIrsaliyeGelen: blok(true, '1 kayıt') });
    duzBlokIddiasi(d);
    expect(islemler(d).slice(-4)).toEqual(SON_DORT);
  });

  it('EK2 — sayfa tavanına çarpan gece çekimi BAŞARILI kalır, günlük satırı ve blok «⚠ SAYFA TAVANINA ÇARPTI» der (gelen + e-irsaliye)', async () => {
    const d = await geceKostur({ gelen: (_g, n) => gelenSayfasi(n * 100 + 1, 100), irsGiden: (_g, n) => irsaliyeSayfasi(n * 100 + 1, 100), irsGelen: liste([irsaliyeSatiri(9001)]) });
    expect(mikroCagrilari('GelenFaturalarV2')).toHaveLength(50);
    expect(gunlukSatirlari(d, 'GelenFaturalarV2')).toEqual([gunluk('GelenFaturalarV2', `5000 kayıt — ${TAVAN_NOTU}`, true, null)]);
    expect(gunlukSatirlari(d, 'EIrsaliyeListesiV2')).toEqual([gunluk('EIrsaliyeListesiV2', `5001 kayıt (giden 5000, gelen 1) — ${TAVAN_NOTU}`, true, null)]);
    expect(durumBelgesi(d)).toEqual({
      gelen: blok(true, `5000 kayıt — ${TAVAN_NOTU}`), eIrsaliyeGiden: blok(true, `5000 kayıt — ${TAVAN_NOTU}`), eIrsaliyeGelen: blok(true, '1 kayıt'),
    });
  });

  it('kimlik: KISMİ kimliksiz → satır BAŞARILI, özet «N kayıt — ⚠ K satır kimliksiz, yazılmadı», yalnız kimlikliler yazılır', async () => {
    const d = await geceKostur({ gelen: liste([gelenSatiri(1), kimliksizSatir(1), gelenSatiri(2), kimliksizSatir(2)]) });
    expect(gunlukSatirlari(d, 'GelenFaturalarV2')).toEqual([gunluk('GelenFaturalarV2', '2 kayıt — ⚠ 2 satır kimliksiz, yazılmadı', true, null)]);
    expect(belgeKimlikleri(d)).toEqual([U(1), U(2)]);
    expect(durumBelgesi(d).gelen).toEqual(blok(true, '2 kayıt — ⚠ 2 satır kimliksiz, yazılmadı'));
    // Rastgele kimlik dalı KALKTI: sahte adminDb'nin ürettiği `yeni-N` kimliğiyle yazım yok.
    expect(d.yazilan.filter(y => /^yeni-/.test(y.ref.id))).toEqual([]);
  });

  it('süre bütçesi çekim SÜRERKEN doldu: süren çekim hiçbir belge yazmaz («N sayfa okundu»), başlamamış çekimler Mikro\'ya istek ATMAZ; satırlar ve bloklar başarısız; stok adımı yine koşar', async () => {
    // Gelen e-faturanın ilk sayfası 11 dk sürdü (bütçe 10 dk); sayfa DOLU (100 satır) → ikinci sayfadan ÖNCE bütçeye bakılır.
    const d = await geceKostur({ gelen: () => { vi.setSystemTime(Date.now() + 11 * DAKIKA); return gelenSayfasi(1, 100); } });
    expect(mikroCagrilari('GelenFaturalarV2').map(c => c[1].Index)).toEqual([0]);
    expect(mikroCagrilari('EIrsaliyeListesiV2')).toEqual([]);
    expect(d.koleksiyon('eBelgeler')).toEqual([]);
    expect(gunlukSatirlari(d, 'GelenFaturalarV2')).toEqual([gunluk('GelenFaturalarV2', 'gece senkronu', false, 'süre bütçesi doldu (1 sayfa okundu)')]);
    const irs = gunlukSatirlari(d, 'EIrsaliyeListesiV2');
    expect(irs).toHaveLength(1);
    expect([irs[0][3], irs[0][5]]).toEqual([false, 'giden: süre bütçesi doldu (0 sayfa okundu) · gelen: süre bütçesi doldu (0 sayfa okundu)']);
    const SONRA = new Date(SIMDI.getTime() + 11 * DAKIKA).toISOString();
    expect(durumBelgesi(d)).toEqual({
      gelen: blok(false, 'süre bütçesi doldu (1 sayfa okundu)', SONRA),
      eIrsaliyeGiden: blok(false, 'süre bütçesi doldu (0 sayfa okundu)', SONRA),
      eIrsaliyeGelen: blok(false, 'süre bütçesi doldu (0 sayfa okundu)', SONRA),
    });
    // Stok miktarı adımı HER durumda koşar: yoklamasını yaptı, satırını yazdı; gece yine 20 satır.
    expect(v17MetoduKullanilabilir).toHaveBeenCalledTimes(1);
    expect(islemler(d).slice(-4)).toEqual(SON_DORT);
    expect(islemler(d)).toHaveLength(20);
  });

  it('süre bütçesi üç çekimin ORTAĞIDIR (10 dk): gelen 6 dk + e-irsaliye giden 5 dk → giden yarıda kesilir, gelen yönü hiç başlamaz; tamamlanan çekimin belgeleri kalır', async () => {
    const d = await geceKostur({
      gelen: () => { vi.setSystemTime(Date.now() + 6 * DAKIKA); return liste([gelenSatiri(1)]); },
      irsGiden: () => { vi.setSystemTime(Date.now() + 5 * DAKIKA); return irsaliyeSayfasi(1, 100); },
    });
    expect(gunlukSatirlari(d, 'GelenFaturalarV2').map(soz)).toEqual([['1 kayıt', true, null]]);
    expect(mikroCagrilari('EIrsaliyeListesiV2').map(c => [c[1].EIrsaliyeTipi, c[1].Index])).toEqual([[0, 0]]);
    const irs = gunlukSatirlari(d, 'EIrsaliyeListesiV2');
    expect([irs[0][3], irs[0][5]]).toEqual([false, 'giden: süre bütçesi doldu (1 sayfa okundu) · gelen: süre bütçesi doldu (0 sayfa okundu)']);
    expect(belgeKimlikleri(d)).toEqual([U(1)]);
    expect(durumBelgesi(d)).toMatchObject({ gelen: { basarili: true, not: '1 kayıt' }, eIrsaliyeGiden: { basarili: false }, eIrsaliyeGelen: { basarili: false } });
  });

  it.each([
    [10 * DAKIKA - 1, 'bütçenin 1 ms altında → çekim sürer'],
    [10 * DAKIKA, 'tam 10 dk → bütçe dolmuştur'],
  ])('süre bütçesi sınırı: ilk sayfa %d ms sürdü (%s)', async (ms) => {
    const d = await geceKostur({ gelen: (_g, n) => { if (n > 0) return gelenSayfasi(101, 3); vi.setSystemTime(Date.now() + ms); return gelenSayfasi(1, 100); } });
    const doldu = ms >= 10 * DAKIKA;
    expect(mikroCagrilari('GelenFaturalarV2').map(c => c[1].Index)).toEqual(doldu ? [0] : [0, 1]);
    expect(belgeKimlikleri(d)).toHaveLength(doldu ? 0 : 103);
    expect(gunlukSatirlari(d, 'GelenFaturalarV2').map(soz)).toEqual([doldu ? ['gece senkronu', false, 'süre bütçesi doldu (1 sayfa okundu)'] : ['103 kayıt', true, null]]);
  });

  it('bakım kilidi: çekim YAPILMAZ (Mikro\'ya e-belge isteği yok, belge yazılmaz); iki satır da başarısız «bakım kilidi: …»; hiçbir blok «başarılı» yazılmaz', async () => {
    const d = await geceKostur({
      kilit: { aciklama: 'lead birleştirme', baslangic: '2026-12-08T08:00:00.000Z' },
      gelen: liste([gelenSatiri(1)]), irsGiden: liste([irsaliyeSatiri(1)]), irsGelen: liste([irsaliyeSatiri(2)]),
    });
    expect(mikroCagrilari(...EBELGE_YONTEMLERI)).toEqual([]);
    expect(d.koleksiyon('eBelgeler')).toEqual([]);
    expect(gunlukSatirlari(d, 'GelenFaturalarV2')).toEqual([gunluk('GelenFaturalarV2', 'gece senkronu', false, 'bakım kilidi: lead birleştirme')]);
    const irs = gunlukSatirlari(d, 'EIrsaliyeListesiV2');
    expect(irs).toHaveLength(1);
    expect(irs[0].slice(0, 2)).toEqual(['EIrsaliyeListesiV2', 'eBelgeler']);
    expect(irs[0][3]).toBe(false);
    expect(String(irs[0][5])).toContain('bakım kilidi: lead birleştirme');
    expect(irs[0].slice(7)).toEqual([SISTEM, undefined, { denetimKiracisi: 'A' }]);
    // Çekilmeyen hiçbir şey «başarılı» sayılmaz (`basarili` yalnız çekim tamamken true).
    expect(d.koleksiyon('settings').filter(y => Object.values(y.data ?? {}).some(b => (b as { basarili?: unknown }).basarili === true))).toEqual([]);
    expect(islemler(d).slice(-4)).toEqual(SON_DORT);
  });

  it("YAZICIDIR: `'mikro-cron:ebelge'` kaydı çekimden ÖNCE açılır, kilide bakılır, üç çekimden SONRA silinir", async () => {
    const olaylar: string[] = [];
    await geceKostur({
      hazirla: x => x.pgAyarla(async (sql: string, params: unknown[] = []) => {
        if (params[1] === 'yazici:mikro-cron:ebelge') olaylar.push(/^INSERT/.test(sql) ? 'kaydol' : /^DELETE/.test(sql) ? 'sil' : 'başka');
        else if (olaylar.at(-1) === 'kaydol' && params[1] === 'bakim') olaylar.push('kilide bak');
        return { rows: [] };
      }),
      gelen: () => { olaylar.push('gelen'); return liste([]); },
      irsGiden: () => { olaylar.push('e-irsaliye giden'); return liste([]); },
      irsGelen: () => { olaylar.push('e-irsaliye gelen'); return liste([]); },
    });
    expect(olaylar).toEqual(['kaydol', 'kilide bak', 'gelen', 'e-irsaliye giden', 'e-irsaliye gelen', 'sil']);
  });

  it('durum kaydı yazılamazsa adım DÜŞMEZ: belgeler yazılır, iki satır başarılı, uyarı basılır, gece sürer', async () => {
    const d = await geceKostur({ hazirla: x => ayarlarPatlasin(x, 'disk dolu'), gelen: liste([gelenSatiri(1)]), irsGiden: liste([irsaliyeSatiri(1)]) });
    expect(belgeKimlikleri(d)).toEqual([U(1), I(1)]);
    expect(gunlukSatirlari(d, 'GelenFaturalarV2').map(soz)).toEqual([['1 kayıt', true, null]]);
    expect(gunlukSatirlari(d, 'EIrsaliyeListesiV2').map(soz)).toEqual([['1 kayıt (giden 1, gelen 0)', true, null]]);
    expect(uyari.mock.calls.filter((c: unknown[]) => String(c[0]).startsWith('[ebelge/durum-kaydi]')).map((c: unknown[]) => [c[0], c[1]])).toEqual([
      ['[ebelge/durum-kaydi] gelen yazılamadı:', 'disk dolu'],
      ['[ebelge/durum-kaydi] eIrsaliyeGiden yazılamadı:', 'disk dolu'],
      ['[ebelge/durum-kaydi] eIrsaliyeGelen yazılamadı:', 'disk dolu'],
    ]);
    expect(islemler(d).slice(-4)).toEqual(SON_DORT);
  });
});

// ════════════════════════════════════════════════════════════════════════════
// 2. ELLE UÇLAR — davranış paritesi
// ════════════════════════════════════════════════════════════════════════════

describe('POST /api/mikro/ebelge/gelen — ortak işlevi koşar, HTTP davranışı değişmedi (EG1)', () => {
  it('200: gövde alanları total / ilkTarih / sonTarih (+ duration), `note` yalnız not varken; denetim eski metinle; syncLog YAZILMAZ; `gelen` bloğu yazılır', async () => {
    const d = ucKur({ gelen: liste([gelenSatiri(1), gelenSatiri(2)]) });
    const res = await d.cagir('POST', YOL_GELEN, { ilkTarih: '2026-11-01', sonTarih: '2026-11-30', vkn: '123 456-7890 12' });
    expect(res.kod).toBe(200);
    expect(res.govde).toEqual({ success: true, total: 2, ilkTarih: '2026-11-01', sonTarih: '2026-11-30', duration: expect.any(Number) });
    // VKN yalnız rakam, en çok 11 hane; uç süre bütçesi VERMEZ ama aynı sayfa gövdesini gönderir.
    expect(mikroCagrilari(...EBELGE_YONTEMLERI)).toEqual([
      ['GelenFaturalarV2', { IlkTarih: '2026-11-01', SonTarih: '2026-11-30', GIBFaturaNo: '', VKNo: '12345678901', Size: 100, Index: 0 }],
    ]);
    expect(d.koleksiyon('eBelgeler').map(y => [y.ref.id, y.data?.companyId, y.data?.tur, y.data?.yon])).toEqual([[U(1), 'A', 'e-fatura', 'gelen'], [U(2), 'A', 'e-fatura', 'gelen']]);
    expect(denetimler(d)).toEqual([[CAGIRAN, 'Gelen e-Fatura Listesi', '2 belge (2026-11-01 → 2026-11-30)']]);
    expect(d.syncLog).not.toHaveBeenCalled();
    expect(d.koleksiyon('settings')).toEqual([{ op: 'set', ref: { id: 'A__gib', coll: 'settings' }, data: { gelen: blok(true, '2 kayıt') } }]);
    duzBlokIddiasi(d);
  });

  it('tarih verilmezse / biçimi bozuksa varsayılan pencere: yılın ilk günü → bugün; VKN boş', async () => {
    const d = ucKur();
    const VARSAYILAN = { IlkTarih: '2026-01-01', SonTarih: '2026-12-08', GIBFaturaNo: '', VKNo: '', Size: 100, Index: 0 };
    expect((await d.cagir('POST', YOL_GELEN, {})).govde).toEqual({ success: true, total: 0, ilkTarih: '2026-01-01', sonTarih: '2026-12-08', duration: expect.any(Number) });
    expect((await d.cagir('POST', YOL_GELEN, { ilkTarih: '01.11.2026', sonTarih: "2026-11-30'; DROP", vkn: null })).govde).toMatchObject({ ilkTarih: '2026-01-01', sonTarih: '2026-12-08' });
    expect(mikroCagrilari('GelenFaturalarV2').map(c => c[1])).toEqual([VARSAYILAN, VARSAYILAN]);
    // Boş liste arıza değil: denetim «0 belge», blok başarılı «0 kayıt».
    expect(denetimler(d).map(c => c[2])).toEqual(['0 belge (2026-01-01 → 2026-12-08)', '0 belge (2026-01-01 → 2026-12-08)']);
    expect(durumBelgesi(d)).toEqual({ gelen: blok(true, '0 kayıt') });
  });

  it.each<[string, MikroYanit, string]>([
    ['Mikro\'nun kendi reddi (HTTP 200 + IsError)', mikroReddi(MIKRO_METNI), `Gelen e-fatura listesi alınamadı: ${MIKRO_METNI}`],
    ['HTTP hatası (düz metin gövde)', { ok: false, status: 500, data: 'Internal Server Error' }, 'Gelen e-fatura listesi alınamadı: Internal Server Error'],
    ['stub yanıt (`result` anahtarı yok)', { ok: true, status: 200, data: { Method: 'GelenFaturalarV2' } }, 'Gelen e-fatura listesi alınamadı: Mikro API yanıt vermedi.'],
  ])('502 — %s: gövde { success: false, error: aynı hata metni }; belge ve denetim YAZILMAZ; blok başarısız', async (_ad, yanit, hata) => {
    const d = ucKur({ gelen: yanit });
    const res = await d.cagir('POST', YOL_GELEN, { ilkTarih: '2026-11-01', sonTarih: '2026-11-30' });
    expect(res.kod).toBe(502);
    expect(res.govde).toEqual({ success: false, error: hata });
    expect(d.koleksiyon('eBelgeler')).toEqual([]);
    expect(denetimler(d)).toEqual([]);
    expect(d.syncLog).not.toHaveBeenCalled();
    expect(durumBelgesi(d)).toEqual({ gelen: blok(false, hata) });
  });

  it('istisna (ağ hatası) → 500 genel metin (ham hata istemciye sızmaz); denetim yok; blok başarısız ve nedeni taşır', async () => {
    const d = ucKur({ gelen: () => { throw new Error('ECONNRESET 10.0.0.5:8094'); } });
    const res = await d.cagir('POST', YOL_GELEN, {});
    expect(res.kod).toBe(500);
    expect(res.govde).toEqual({ success: false, error: 'Gelen e-fatura listesi alınamadı.' });
    expect(denetimler(d)).toEqual([]);
    expect(durumBelgesi(d)).toEqual({ gelen: blok(false, 'ECONNRESET 10.0.0.5:8094') });
    expect(hataCiktisi).toHaveBeenCalledWith('[ebelge/gelen]', expect.any(Error));
  });

  it('Mikro kimliği yoksa 503 `notConfigured`: Mikro\'ya gidilmez, hiçbir şey yazılmaz (iki çekme ucunda da)', async () => {
    const d = ucKur({ gelen: liste([gelenSatiri(1)]), irsGiden: liste([irsaliyeSatiri(1)]) });
    for (const yol of [YOL_GELEN, YOL_IRSALIYE]) {
      vi.mocked(getMikroCreds).mockResolvedValueOnce(null);
      const res = await d.cagir('POST', yol, {});
      expect([res.kod, res.govde], yol).toEqual([503, { success: false, notConfigured: true }]);
    }
    expect(mikroPost).not.toHaveBeenCalled();
    expect(d.yazilan).toEqual([]);
  });

  it('kimlik: satırların HEPSİ kimliksiz → 502 okuma arızası (bilinçli yeni davranış); belge ve denetim yazılmaz', async () => {
    const d = ucKur({ gelen: liste([kimliksizSatir(1), kimliksizSatir(2)]) });
    const res = await d.cagir('POST', YOL_GELEN, {});
    const ARIZA = '2 satırın hiçbirinde UUID / belge no okunamadı — Mikro alan adlarını kontrol edin';
    expect([res.kod, res.govde]).toEqual([502, { success: false, error: ARIZA }]);
    expect(d.koleksiyon('eBelgeler')).toEqual([]);
    expect(denetimler(d)).toEqual([]);
    expect(durumBelgesi(d)).toEqual({ gelen: blok(false, ARIZA) });
  });

  it('kimlik: KISMİ kimliksiz → 200, `note` «⚠ K satır kimliksiz, yazılmadı», yalnız kimlikliler yazılır; tutarı okunamayan belgenin notu ÖNCE gelir, tutarı ₺0 yazılmaz', async () => {
    const d = ucKur({ gelen: liste([gelenSatiri(1), kimliksizSatir(1)]) });
    const res = await d.cagir('POST', YOL_GELEN, { ilkTarih: '2026-11-01', sonTarih: '2026-11-30' });
    expect(res.govde).toEqual({ success: true, total: 1, ilkTarih: '2026-11-01', sonTarih: '2026-11-30', note: '⚠ 1 satır kimliksiz, yazılmadı', duration: expect.any(Number) });
    expect(belgeKimlikleri(d)).toEqual([U(1)]);
    expect(denetimler(d).map(c => c.slice(1))).toEqual([['Gelen e-Fatura Listesi', '1 belge (2026-11-01 → 2026-11-30) — ⚠ 1 satır kimliksiz, yazılmadı']]);
    expect(durumBelgesi(d)).toEqual({ gelen: blok(true, '1 kayıt — ⚠ 1 satır kimliksiz, yazılmadı') });

    const iki = ucKur({ gelen: liste([gelenSatiri(1), gelenSatiri(2, { OdenecekTutar: undefined }), kimliksizSatir(1)]) });
    const res2 = await iki.cagir('POST', YOL_GELEN, {});
    expect(res2.govde).toMatchObject({ success: true, total: 2, note: '1 belgenin tutarı okunamadı · ⚠ 1 satır kimliksiz, yazılmadı' });
    const tutarsiz = iki.koleksiyon('eBelgeler').find(y => y.ref.id === U(2));
    expect(tutarsiz?.data).toBeDefined();
    expect(tutarsiz?.data).not.toHaveProperty('tutar');
  });

  it('aynı çekim İKİ kez → belge sayısı ARTMAZ: kimlik UUID ya da `<kiracı>__<yön>-<tür>-<vergiNo>-<belgeNo>` (eğik çizgi `_` olur); kimliksiz satır iki çekimde de yazılmaz', async () => {
    const SATIRLAR = [gelenSatiri(1), gelenSatiri(2, { UUID: null, FaturaNo: 'KGT/2026\\7' }), kimliksizSatir(1), gelenSatiri(3, { FaturaNo: '' })];
    const d = ucKur({ gelen: liste(SATIRLAR) });
    const BEKLENEN = [U(1), 'A__gelen-e-fatura-1234567890-KGT_2026_7', U(3)];
    expect((await d.cagir('POST', YOL_GELEN, {})).govde).toMatchObject({ success: true, total: 3, note: '⚠ 1 satır kimliksiz, yazılmadı' });
    expect(belgeKimlikleri(d)).toEqual(BEKLENEN);
    expect((await d.cagir('POST', YOL_GELEN, {})).govde).toMatchObject({ success: true, total: 3 });
    // İkinci çekim AYNI kimliklere yazar: ayrık belge sayısı 3 kalır (eskiden kimliksiz satır her çekimde yeni rastgele kimlik alıyordu).
    expect(belgeKimlikleri(d)).toEqual([...BEKLENEN, ...BEKLENEN]);
    expect(new Set(belgeKimlikleri(d)).size).toBe(3);
    expect(d.koleksiyon('eBelgeler').filter(y => y.data?.alici === 'Kimliği Okunamayan 1')).toEqual([]);
    expect(d.koleksiyon('eBelgeler').every(y => y.op === 'set' && y.data?.companyId === 'A')).toBe(true);
  });

  it('uç süre bütçesi VERMEZ: sayfa arasında saat 1 saat ilerlese de sıradaki sayfa okunur ve hepsi yazılır', async () => {
    const d = ucKur({ gelen: (_g, n) => { if (n > 0) return gelenSayfasi(101, 2); vi.setSystemTime(Date.now() + 60 * DAKIKA); return gelenSayfasi(1, 100); } });
    const res = await d.cagir('POST', YOL_GELEN, {});
    expect(res.govde).toMatchObject({ success: true, total: 102 });
    expect(mikroCagrilari('GelenFaturalarV2').map(c => [c[1].Index, c[1].Size])).toEqual([[0, 100], [1, 100]]);
    expect(new Set(belgeKimlikleri(d)).size).toBe(102);
  });

  it('sayfa tavanı: Mikro hep DOLU sayfa dönerse 50 sayfada durur (sonsuz döngü yok), okunan 5.000 belge yazılır; kesildiğini SÖYLER (EK2): `note`, denetim ve blok «⚠ SAYFA TAVANINA ÇARPTI»', async () => {
    const d = ucKur({ gelen: (_g, n) => gelenSayfasi(n * 100 + 1, 100) });
    const res = await d.cagir('POST', YOL_GELEN, {});
    expect(mikroCagrilari('GelenFaturalarV2').map(c => c[1].Index)).toEqual(Array.from({ length: 50 }, (_, i) => i));
    // Koşu başarılı KALIR (200, 5.000 belge yazılı); kesilmiş olabileceğini not söyler.
    expect([res.kod, res.govde]).toEqual([200, { success: true, total: 5000, ilkTarih: '2026-01-01', sonTarih: '2026-12-08', note: TAVAN_NOTU, duration: expect.any(Number) }]);
    expect(new Set(belgeKimlikleri(d)).size).toBe(5000);
    expect(denetimler(d).map(c => c[2])).toEqual([`5000 belge (2026-01-01 → 2026-12-08) — ${TAVAN_NOTU}`]);
    expect(durumBelgesi(d)).toEqual({ gelen: blok(true, `5000 kayıt — ${TAVAN_NOTU}`) });
  });

  it.each<[string, number]>([
    ['49 dolu sayfa + 7 satırlık 50. sayfa (liste tavanda ama dolmadan bitti)', 7],
    ['49 dolu sayfa + BOŞ 50. sayfa', 0],
  ])('sayfa tavanının ALTINDA not YOK (yanlış alarm yok) — %s', async (_ad, sonSayfa) => {
    const d = ucKur({ gelen: (_g, n) => (n < 49 ? gelenSayfasi(n * 100 + 1, 100) : gelenSayfasi(4901, sonSayfa)) });
    const res = await d.cagir('POST', YOL_GELEN, {});
    expect(mikroCagrilari('GelenFaturalarV2').map(c => c[1].Index)).toEqual(Array.from({ length: 50 }, (_, i) => i));
    expect(res.govde).toEqual({ success: true, total: 4900 + sonSayfa, ilkTarih: '2026-01-01', sonTarih: '2026-12-08', duration: expect.any(Number) });
    expect(durumBelgesi(d)).toEqual({ gelen: blok(true, `${4900 + sonSayfa} kayıt`) });
  });

  it('sayfa tavanı notu öteki notların SONUNA eklenir (kimliksiz satır notuyla birlikte)', async () => {
    const d = ucKur({ gelen: (_g, n) => (n === 0 ? liste([kimliksizSatir(1), ...Array.from({ length: 99 }, (_, i) => gelenSatiri(i + 1))]) : gelenSayfasi(n * 100 + 1, 100)) });
    expect((await d.cagir('POST', YOL_GELEN, {})).govde).toMatchObject({ success: true, total: 4999, note: `⚠ 1 satır kimliksiz, yazılmadı · ${TAVAN_NOTU}` });
  });

  // ── EK1: «satır dizisi boş» (meşru 0) ≠ «yanıt dolu, satır dizisi bulunamadı» ──
  it.each<[string, unknown, string]>([
    ['satırlar sarmalsız DÜZ dizi (`Data: [{UUID…}, {…}]`)', [gelenSatiri(1), gelenSatiri(2)], 'FaturaNo, UUID, GonderenUnvan, VKN, OdenecekTutar, FaturaTarihi'],
    ['dizisiz nesne (`Data: { Mesaj }`)', { Mesaj: 'kayıt yok' }, 'Mesaj'],
    ['dizi sarmalında dizisiz nesne (`Data: [{ Toplam, Sayfa }]`)', [{ Toplam: 2, Sayfa: 0 }], 'Toplam, Sayfa'],
  ])('EK1 — Mikro HATASIZ yanıt verdi ama satır dizisi bulunamadı → 502 okuma arızası, hiçbir belge yazılmaz, blok başarısız — %s', async (_ad, veri, anahtarlar) => {
    const d = ucKur({ gelen: { ok: true, status: 200, data: { result: [{ StatusCode: 200, IsError: false, ErrorMessage: null, Data: veri }] } } });
    const res = await d.cagir('POST', YOL_GELEN, {});
    const ARIZA = `Mikro yanıtında satır dizisi bulunamadı (Data anahtarları: ${anahtarlar})`;
    expect([res.kod, res.govde]).toEqual([502, { success: false, error: ARIZA }]);
    expect(mikroCagrilari('GelenFaturalarV2')).toHaveLength(1);
    expect(d.koleksiyon('eBelgeler')).toEqual([]);
    expect(denetimler(d)).toEqual([]);
    expect(durumBelgesi(d)).toEqual({ gelen: blok(false, ARIZA) });
  });

  it.each<[string, Record<string, unknown>]>([
    ['`Data: []`', { Data: [] }],
    ['`Data: {}`', { Data: {} }],
    ['`Data` anahtarı yok', {}],
    ['`Data: null`', { Data: null }],
    ['`Data: { Liste: [] }`', { Data: { Liste: [] } }],
    ['`Data: [{ Liste: [] }]` (dizi sarmalı)', { Data: [{ Liste: [] }] }],
    ['`Data: [[]]` (iç içe boş dizi)', { Data: [[]] }],
    ['küçük harfli `data: { Liste: [] }`', { data: { Liste: [] } }],
    ['boş listenin yanında sayaç alanı (`Data: { Liste: [], Toplam: 0 }`)', { Data: { Liste: [], Toplam: 0 } }],
  ])('EK1 — boş dizi / boş nesne MEŞRU «0 kayıt»tır (arıza DEĞİL): %s → 200, blok başarılı', async (_ad, zarf) => {
    const d = ucKur({ gelen: { ok: true, status: 200, data: { result: [{ StatusCode: 200, IsError: false, ErrorMessage: null, ...zarf }] } } });
    const res = await d.cagir('POST', YOL_GELEN, {});
    expect([res.kod, res.govde]).toEqual([200, { success: true, total: 0, ilkTarih: '2026-01-01', sonTarih: '2026-12-08', duration: expect.any(Number) }]);
    expect(durumBelgesi(d)).toEqual({ gelen: blok(true, '0 kayıt') });
  });

  it('EK1 — arıza İKİNCİ sayfada: ilk sayfanın 100 belgesi de YAZILMAZ («yarım liste yazılmaz»); anahtar adı en çok 8 tane basılır', async () => {
    const DOKUZ = Object.fromEntries(Array.from({ length: 9 }, (_, i) => [`Alan${i + 1}`, i]));
    const d = ucKur({ gelen: (_g, n) => (n === 0 ? gelenSayfasi(1, 100) : { ok: true, status: 200, data: { result: [{ IsError: false, Data: DOKUZ }] } }) });
    const res = await d.cagir('POST', YOL_GELEN, {});
    expect([res.kod, res.govde]).toEqual([502, { success: false, error: 'Mikro yanıtında satır dizisi bulunamadı (Data anahtarları: Alan1, Alan2, Alan3, Alan4, Alan5, Alan6, Alan7, Alan8)' }]);
    expect(mikroCagrilari('GelenFaturalarV2').map(c => c[1].Index)).toEqual([0, 1]);
    expect(d.koleksiyon('eBelgeler')).toEqual([]);
  });

  it('kiracı çağıranın kiracısıdır (EH2): B kullanıcısının çekimi B\'ye yazılır, durum belgesi `B__gib`; kiracısı çözülemeyen çağrıda durum belgesi YAZILMAZ', async () => {
    const d = ucKur({ gelen: liste([gelenSatiri(1), gelenSatiri(2, { UUID: '' })]) });
    await d.cagir('POST', YOL_GELEN, {}, { companyId: 'B' });
    expect(d.koleksiyon('eBelgeler').map(y => [y.ref.id, y.data?.companyId])).toEqual([[U(1), 'B'], ['B__gelen-e-fatura-1234567890-TDR2026000000002', 'B']]);
    expect(d.koleksiyon('settings').map(y => y.ref.id)).toEqual(['B__gib']);
    duzBlokIddiasi(d, 'B');
    // `__gib` kimliği kiracısız sayılır (`ayarSahibi`): akış olayı bütün kiracılara giderdi.
    const kiracisiz = ucKur({ gelen: liste([gelenSatiri(1)]) });
    expect((await kiracisiz.cagir('POST', YOL_GELEN, {}, { companyId: '' })).kod).toBe(200);
    expect(kiracisiz.koleksiyon('settings')).toEqual([]);
  });

  it('durum kaydı yazılamazsa uç DÜŞMEZ: 200, belgeler yazılı, uyarı basılı', async () => {
    const d = ucKur({ gelen: liste([gelenSatiri(1)]) });
    ayarlarPatlasin(d, 'disk dolu');
    const res = await d.cagir('POST', YOL_GELEN, {});
    expect([res.kod, (res.govde as { total?: unknown }).total]).toEqual([200, 1]);
    expect(belgeKimlikleri(d)).toEqual([U(1)]);
    expect(uyari).toHaveBeenCalledWith('[ebelge/durum-kaydi] gelen yazılamadı:', 'disk dolu');
  });
});

describe('POST /api/mikro/ebelge/eirsaliye — ortak işlevi koşar, HTTP davranışı değişmedi (EG1)', () => {
  it('200: gövde alanları total / yon (+ duration; tarih alanı YOK); yön gövdeden, varsayılan «giden»; denetim eski metinle; syncLog YAZILMAZ', async () => {
    const d = ucKur({ irsGiden: liste([irsaliyeSatiri(1), irsaliyeSatiri(2, { UUID: '' })]), irsGelen: liste([irsaliyeSatiri(3)]) });
    const TARIH = { ilkTarih: '2026-11-01', sonTarih: '2026-11-30' };
    const giden = await d.cagir('POST', YOL_IRSALIYE, TARIH);
    expect([giden.kod, giden.govde]).toEqual([200, { success: true, total: 2, yon: 'giden', duration: expect.any(Number) }]);
    const gelen = await d.cagir('POST', YOL_IRSALIYE, { ...TARIH, yon: 'gelen' });
    expect([gelen.kod, gelen.govde]).toEqual([200, { success: true, total: 1, yon: 'gelen', duration: expect.any(Number) }]);
    // Tanınmayan yön «giden» sayılır (eski davranış).
    expect((await d.cagir('POST', YOL_IRSALIYE, { ...TARIH, yon: 'GELEN' })).govde).toMatchObject({ yon: 'giden' });
    const GOVDE = { IlkTarih: '2026-11-01', SonTarih: '2026-11-30', Size: 100, Index: 0 };
    expect(mikroCagrilari(...EBELGE_YONTEMLERI)).toEqual([
      ['EIrsaliyeListesiV2', { ...GOVDE, EIrsaliyeTipi: 0 }], ['EIrsaliyeListesiV2', { ...GOVDE, EIrsaliyeTipi: 1 }], ['EIrsaliyeListesiV2', { ...GOVDE, EIrsaliyeTipi: 0 }],
    ]);
    expect(d.koleksiyon('eBelgeler').slice(0, 3).map(y => [y.ref.id, y.data?.tur, y.data?.yon, y.data?.companyId])).toEqual([
      [I(1), 'e-irsaliye', 'giden', 'A'], ['A__giden-e-irsaliye-IRS2026000000002', 'e-irsaliye', 'giden', 'A'], [I(3), 'e-irsaliye', 'gelen', 'A'],
    ]);
    // e-İrsaliye sevk belgesidir: tutar alanı yazılmaz, «tutarı okunamadı» notu da üretilmez.
    expect(d.koleksiyon('eBelgeler').filter(y => 'tutar' in (y.data ?? {}))).toEqual([]);
    expect(denetimler(d)).toEqual([
      [CAGIRAN, 'e-İrsaliye Listesi', '2 belge (giden, 2026-11-01 → 2026-11-30)'],
      [CAGIRAN, 'e-İrsaliye Listesi', '1 belge (gelen, 2026-11-01 → 2026-11-30)'],
      [CAGIRAN, 'e-İrsaliye Listesi', '2 belge (giden, 2026-11-01 → 2026-11-30)'],
    ]);
    expect(d.syncLog).not.toHaveBeenCalled();
  });

  it('502 — Mikro hatası: gövde { success: false, error: aynı hata metni }; belge ve denetim yazılmaz; yalnız o yönün bloğu başarısız', async () => {
    const d = ucKur({ irsGelen: mikroReddi('Yetki yok') });
    const res = await d.cagir('POST', YOL_IRSALIYE, { yon: 'gelen' });
    expect([res.kod, res.govde]).toEqual([502, { success: false, error: 'e-İrsaliye listesi alınamadı: Yetki yok' }]);
    expect(d.koleksiyon('eBelgeler')).toEqual([]);
    expect(denetimler(d)).toEqual([]);
    expect(d.koleksiyon('settings')).toEqual([{ op: 'set', ref: { id: 'A__gib', coll: 'settings' }, data: { eIrsaliyeGelen: blok(false, 'e-İrsaliye listesi alınamadı: Yetki yok') } }]);
  });

  it('kimlik: HEPSİ kimliksiz → 502 okuma arızası; kısmi → 200 + `note`; istisna → 500 genel metin', async () => {
    const hepsi = ucKur({ irsGiden: liste([{ AliciUnvan: 'Çelik İnşaat' }, { AliciUnvan: 'Örnek Yapı' }]) });
    expect([(await hepsi.cagir('POST', YOL_IRSALIYE, {})).kod, hepsi.koleksiyon('eBelgeler')]).toEqual([502, []]);
    const kismi = ucKur({ irsGiden: liste([irsaliyeSatiri(1), { AliciUnvan: 'Çelik İnşaat' }]) });
    expect((await kismi.cagir('POST', YOL_IRSALIYE, {})).govde).toEqual({ success: true, total: 1, yon: 'giden', note: '⚠ 1 satır kimliksiz, yazılmadı', duration: expect.any(Number) });
    expect(belgeKimlikleri(kismi)).toEqual([I(1)]);
    const patlak = ucKur({ irsGiden: () => { throw new Error('ağ koptu'); } });
    const res = await patlak.cagir('POST', YOL_IRSALIYE, {});
    expect([res.kod, res.govde]).toEqual([500, { success: false, error: 'e-İrsaliye listesi alınamadı.' }]);
    expect(durumBelgesi(patlak)).toEqual({ eIrsaliyeGiden: blok(false, 'ağ koptu') });
  });

  it('her çekim YALNIZ kendi bloğunu yazar: elle e-irsaliye (giden) çekimi `eIrsaliyeGelen` ve `gelen` bloklarına DOKUNMAZ', async () => {
    const d = ucKur({ irsGiden: liste([irsaliyeSatiri(1)]), irsGelen: liste([irsaliyeSatiri(2)]), gelen: liste([gelenSatiri(1)]) });
    await d.cagir('POST', YOL_IRSALIYE, { yon: 'giden' });
    expect(d.koleksiyon('settings').map(y => y.data)).toEqual([{ eIrsaliyeGiden: blok(true, '1 kayıt') }]);
    await d.cagir('POST', YOL_IRSALIYE, { yon: 'gelen' });
    await d.cagir('POST', YOL_GELEN, {});
    expect(d.koleksiyon('settings').map(y => Object.keys(y.data ?? {}))).toEqual([['eIrsaliyeGiden'], ['eIrsaliyeGelen'], ['gelen']]);
    duzBlokIddiasi(d);
    // Hiçbir çekme ucu `durumSorgu` bloğunu yazmaz (o blok yalnız GİB durum taramasınındır).
    expect(durumBelgesi(d)).not.toHaveProperty('durumSorgu');
  });
});

describe('POST /api/mikro/ebelge/giden KALKTI (EG3) — gerçek express yönlendirmesinde', () => {
  it('kayıtlı uçlar arasında yok; gerçek express\'te 404 (komşu uçlar yerinde: özet 200, gelen 200)', async () => {
    vi.useRealTimers();   // gerçek HTTP gidiş-dönüşü
    const d = ucKur({ gelen: liste([gelenSatiri(1)]) });
    expect(Object.keys(d.app.handlers).filter(a => a.includes('/ebelge/'))).toEqual(expect.arrayContaining([`POST ${YOL_GELEN}`, `POST ${YOL_IRSALIYE}`, `GET ${YOL_OZET}`]));
    expect(Object.keys(d.app.handlers).filter(a => a.includes('ebelge/giden'))).toEqual([]);
    await expect(d.cagir('POST', '/api/mikro/ebelge/giden', {})).rejects.toThrow(/Rota kayıtlı değil/);

    const app = express();
    app.use(express.json());
    for (const [anahtar, zincir] of Object.entries(d.app.zincirler)) {
      const [yontem, yol] = anahtar.split(' ');
      if (yontem === 'GET') app.get(yol, ...(zincir as RequestHandler[]));
      else if (yontem === 'POST') app.post(yol, ...(zincir as RequestHandler[]));
    }
    const sunucu = http.createServer(app);
    await new Promise<void>(r => sunucu.listen(0, '127.0.0.1', () => r()));
    try {
      const adres = sunucu.address();
      if (!adres || typeof adres === 'string') throw new Error('test sunucusu dinlemiyor');
      const taban = `http://127.0.0.1:${adres.port}`;
      const gonder = (yontem: string, yol: string): Promise<globalThis.Response> =>
        fetch(taban + yol, { method: yontem, ...(yontem === 'POST' ? { headers: { 'Content-Type': 'application/json' }, body: '{}' } : {}), signal: AbortSignal.timeout(5000) });
      expect((await gonder('POST', '/api/mikro/ebelge/giden')).status).toBe(404);
      expect(mikroPost).not.toHaveBeenCalled();
      const ozet = await gonder('GET', YOL_OZET);
      expect([ozet.status, await ozet.json()]).toEqual([200, { success: true, durumSorgu: null, gelen: null, eIrsaliyeGiden: null, eIrsaliyeGelen: null }]);
      const gelen = await gonder('POST', YOL_GELEN);
      expect([gelen.status, await gelen.json()]).toEqual([200, expect.objectContaining({ success: true, total: 1 })]);
    } finally { await new Promise<void>(r => sunucu.close(() => r())); }
  });
});

// ════════════════════════════════════════════════════════════════════════════
// 3. ÖZET UCU
// ════════════════════════════════════════════════════════════════════════════

describe('GET /api/mikro/ebelge/ozet — durum belgesinin dört bloğu (EG5)', () => {
  const D = blok(true, '12 belge soruldu · kodlar: 1002×12', '2026-12-08T00:21:07.000Z');
  const G = blok(false, `Gelen e-fatura listesi alınamadı: ${MIKRO_METNI}`, '2026-12-08T00:31:12.000Z');
  const IG = blok(true, '4 kayıt', '2026-12-08T00:31:15.000Z');
  const IL = blok(true, '0 kayıt', '2026-12-08T00:31:16.000Z');

  it('zincir: kimlik + `eBelgeler` OKUMA kapısı, başka halka yok (3 halka: kimlik, rol, işleyici)', () => {
    const d = ucKur();
    const zincir = d.app.zincirler[`GET ${YOL_OZET}`] as Array<{ erisimKapisi?: string }>;
    expect(zincir).toHaveLength(3);
    expect(zincir.map(m => m?.erisimKapisi)).toEqual([undefined, 'eBelgeler:read', undefined]);
    // Çekme uçları yazma kapısında kaldı (EH3).
    for (const yol of [YOL_GELEN, YOL_IRSALIYE]) {
      expect((d.app.zincirler[`POST ${yol}`] as Array<{ erisimKapisi?: string }>).map(m => m?.erisimKapisi).filter(Boolean), yol).toEqual(['eBelgeler:write']);
    }
  });

  it('dört bloğu döner; eski `connected` / `lastCheck` alanları ve belgedeki başka alanlar DÖNMEZ', async () => {
    const d = ucKur();
    d.snapAyarla('settings', { A__gib: { connected: true, lastCheck: '2026-10-01T10:00:00.000Z', companyId: 'A', gizli: 'x', durumSorgu: D, gelen: G, eIrsaliyeGiden: IG, eIrsaliyeGelen: IL } });
    const res = await d.cagir('GET', YOL_OZET);
    expect(res.kod).toBe(200);
    expect(res.govde).toEqual({ success: true, durumSorgu: D, gelen: G, eIrsaliyeGiden: IG, eIrsaliyeGelen: IL });
    expect(Object.keys(res.govde as Record<string, unknown>).sort()).toEqual(['durumSorgu', 'eIrsaliyeGelen', 'eIrsaliyeGiden', 'gelen', 'success']);
  });

  it('blok yoksa `null` (belge hiç yokken dördü de null): bilinmeyen durum «bağlı» ya da «başarısız» diye uydurulmaz', async () => {
    const d = ucKur();
    expect((await d.cagir('GET', YOL_OZET)).govde).toEqual({ success: true, durumSorgu: null, gelen: null, eIrsaliyeGiden: null, eIrsaliyeGelen: null });
    // Elle tıklanan eski anahtar tek başına hiçbir bloğu doldurmaz.
    d.snapAyarla('settings', { A__gib: { connected: true, lastCheck: '2026-10-01T10:00:00.000Z', gelen: G } });
    expect((await d.cagir('GET', YOL_OZET)).govde).toEqual({ success: true, durumSorgu: null, gelen: G, eIrsaliyeGiden: null, eIrsaliyeGelen: null });
  });

  it('başka kiracının belgesi DÖNMEZ; belgesi olmayan kiracı global / kiracısız belgeye DÜŞMEZ', async () => {
    const d = ucKur();
    d.snapAyarla('settings', {
      A__gib: { durumSorgu: D, gelen: G },
      B__gib: { durumSorgu: blok(false, 'B kiracısının taraması', '2026-12-07T00:21:00.000Z'), eIrsaliyeGiden: IG },
      gib: { connected: true, durumSorgu: blok(true, 'global eski belge', '2026-01-01T00:00:00.000Z') },
      __gib: { durumSorgu: blok(true, 'kiracısız belge', '2026-01-01T00:00:00.000Z') },
    });
    expect((await d.cagir('GET', YOL_OZET)).govde).toEqual({ success: true, durumSorgu: D, gelen: G, eIrsaliyeGiden: null, eIrsaliyeGelen: null });
    expect((await d.cagir('GET', YOL_OZET, undefined, { companyId: 'B' })).govde).toEqual({
      success: true, durumSorgu: blok(false, 'B kiracısının taraması', '2026-12-07T00:21:00.000Z'), gelen: null, eIrsaliyeGiden: IG, eIrsaliyeGelen: null,
    });
    const BOS_OZET = { success: true, durumSorgu: null, gelen: null, eIrsaliyeGiden: null, eIrsaliyeGelen: null };
    expect((await d.cagir('GET', YOL_OZET, undefined, { companyId: 'C' })).govde).toEqual(BOS_OZET);
    expect((await d.cagir('GET', YOL_OZET, undefined, { companyId: '' })).govde).toEqual(BOS_OZET);
  });

  it('bozuk blok `null` döner (`basarili` boolean değil, `zaman` yok, nesne değil); `not` yoksa boş metin; blok içi fazla alan dönmez', async () => {
    const d = ucKur();
    d.snapAyarla('settings', { A__gib: {
      durumSorgu: { basarili: 'evet', zaman: '2026-12-08T00:21:07.000Z', not: 'x' },
      gelen: { basarili: true, not: 'zamansız' },
      eIrsaliyeGiden: 'başarılı',
      eIrsaliyeGelen: { basarili: false, zaman: '2026-12-08T00:31:16.000Z', not: 42, ic: { gizli: 1 } },
    } });
    expect((await d.cagir('GET', YOL_OZET)).govde).toEqual({
      success: true, durumSorgu: null, gelen: null, eIrsaliyeGiden: null, eIrsaliyeGelen: { basarili: false, zaman: '2026-12-08T00:31:16.000Z', not: '' },
    });
  });

  it('salt okur: Mikro\'ya istek YOK, yazım YOK, denetim / günlük YOK; Mikro kimliği tanımsızken de döner', async () => {
    const d = ucKur();
    d.snapAyarla('settings', { A__gib: { durumSorgu: D } });
    vi.mocked(getMikroCreds).mockResolvedValue(null);
    const res = await d.cagir('GET', YOL_OZET);
    expect([res.kod, (res.govde as { durumSorgu?: unknown }).durumSorgu]).toEqual([200, D]);
    expect(mikroPost).not.toHaveBeenCalled();
    expect(mikroSql).not.toHaveBeenCalled();
    expect(d.yazilan).toEqual([]);
    expect(denetimler(d)).toEqual([]);
    expect(d.syncLog).not.toHaveBeenCalled();
  });

  it('yazan ↔ okuyan aynı şekli konuşur: gecenin yazdığı durum belgesi özet ucundan AYNEN okunur', async () => {
    const d = await geceKostur({
      gelen: mikroReddi(MIKRO_METNI), irsGiden: liste([irsaliyeSatiri(1)]),
      belgeler: { mikroFaturalar: [satisFaturasi(389)] }, durum: gibYaniti('1002', 'Fatura zarflandı'),
    });
    const yazilan = durumBelgesi(d);
    expect(Object.keys(yazilan).sort()).toEqual(['durumSorgu', 'eIrsaliyeGelen', 'eIrsaliyeGiden', 'gelen']);
    d.snapAyarla('settings', { A__gib: yazilan });
    expect((await d.cagir('GET', YOL_OZET, undefined, { companyId: 'A' })).govde).toEqual({ success: true, ...yazilan });
    expect((yazilan.gelen as { basarili: boolean }).basarili).toBe(false);
  });

  it('belge okunamazsa 500 genel metin (ham hata sızmaz)', async () => {
    const d = ucKur();
    ayarlarPatlasin(d, 'PG bağlantısı koptu');
    const res = await d.cagir('GET', YOL_OZET);
    expect([res.kod, res.govde]).toEqual([500, { success: false, error: 'e-Belge durumu okunamadı.' }]);
  });
});

// ════════════════════════════════════════════════════════════════════════════
// 4. GİB DURUM TARAMASI → `durumSorgu` BLOĞU
// ════════════════════════════════════════════════════════════════════════════

describe('gibDurumCalistir → `durumSorgu` bloğu (EG4): gece ve elle uç AYNI ölçüt', () => {
  /** Elle uç düzeneği: `mikroFaturalar` okuması verilen faturaları döner (ya da fırlatır). */
  function gibKur(faturalar: Array<Record<string, unknown>> | (() => never), durum: Cevap): Duzenek {
    const d = ucKur({ durum });
    vi.mocked(d.C.loadCompanyDocs).mockImplementation(async (coll: string) => {
      if (coll !== 'mikroFaturalar') return [];
      return typeof faturalar === 'function' ? faturalar() : faturalar;
    });
    return d;
  }
  const durumBloklari = (d: Duzenek): unknown[] => d.koleksiyon('settings').map(y => y.data);

  it('en az bir yanıt → `basarili: true`; kısmi hata notta; not ucun döndürdüğü notla AYNI', async () => {
    const d = gibKur([satisFaturasi(389), satisFaturasi(396)],
      govde => ((govde.EBelge as { UUID: string }).UUID === E(389) ? gibYaniti('1002', 'Fatura zarflandı') : { ok: false, status: 500, data: null }));
    const res = await d.cagir('POST', YOL_GIB);
    expect(res.govde).toMatchObject({ success: true, eksik: true, total: 1, hata: 1 });
    const not = String((res.govde as { note: string }).note);
    expect(not).toContain('1 belge soruldu');
    expect(not).toContain('⚠ 1 sorgu başarısız');
    expect(durumBloklari(d)).toEqual([{ durumSorgu: blok(true, not) }]);
    duzBlokIddiasi(d);
  });

  it('adayların HEPSİ hata → `basarili: false` (günlük satırıyla aynı ölçüt); uç yine HTTP 200 + success:false döner', async () => {
    const d = gibKur([satisFaturasi(389), satisFaturasi(396)], { ok: false, status: 500, data: null });
    const res = await d.cagir('POST', YOL_GIB);
    expect(res.kod).toBe(200);
    expect(res.govde).toMatchObject({ success: false, total: 0, hata: 2 });
    const bloklar = durumBloklari(d);
    expect(bloklar).toEqual([{ durumSorgu: blok(false, expect.stringContaining('⚠ 2 sorgu başarısız')) }]);
    expect(d.syncLog).toHaveBeenCalledWith('EBelgeDurumSorgulamaV2', 'mikroFaturalar', expect.any(String), false, null, expect.stringContaining('389'), expect.any(Number), CAGIRAN);
  });

  it('aday YOK → blok YAZILMAZ: önceki kayıt kendi zamanıyla kalır (sorgu yapılmadan «GİB bağlı» da «başarısız» da denmez)', async () => {
    // Alış faturası (satış değil) ve ETTN'siz satış faturası aday olmaz.
    const d = gibKur([{ ...satisFaturasi(389), cha_tip: '1', cha_ebelge_Islemturu: null }, { ...satisFaturasi(396), cha_uuid: '' }], gibYaniti('1002', 'Fatura zarflandı'));
    const ONCEKI = blok(true, '3 belge soruldu · kodlar: 1002×3', '2026-12-07T00:21:00.000Z');
    d.snapAyarla('settings', { A__gib: { durumSorgu: ONCEKI } });
    const res = await d.cagir('POST', YOL_GIB);
    expect(res.govde).toMatchObject({ success: true, total: 0 });
    expect(mikroCagrilari('EBelgeDurumSorgulamaV2')).toEqual([]);
    expect(d.koleksiyon('settings')).toEqual([]);
    expect((await d.cagir('GET', YOL_OZET)).govde).toMatchObject({ durumSorgu: ONCEKI });
    // Koleksiyon tamamen boşken de aynı.
    const bos = gibKur([], gibYaniti('1002', 'Fatura zarflandı'));
    await bos.cagir('POST', YOL_GIB);
    expect(bos.koleksiyon('settings')).toEqual([]);
  });

  it('istisna → `basarili: false` + hata metni (en çok 200 karakter) yazılır VE istisna uca ulaşır: uç eskisi gibi 500 döner, sonraki tarama kilitli kalmaz', async () => {
    const d = gibKur(() => { throw new Error('PG bağlantısı koptu'); }, gibYaniti('1002', 'Fatura zarflandı'));
    const res = await d.cagir('POST', YOL_GIB);
    expect([res.kod, res.govde]).toEqual([500, { success: false, error: 'GİB durumları sorgulanamadı.' }]);
    expect(durumBloklari(d)).toEqual([{ durumSorgu: blok(false, 'PG bağlantısı koptu') }]);
    expect(denetimler(d)).toEqual([]);
    // `finally` çalıştı: ikinci istek «zaten çalışıyor» (409) almaz.
    expect((await d.cagir('POST', YOL_GIB)).kod).toBe(500);

    const uzun = gibKur(() => { throw new Error('x'.repeat(300)); }, gibYaniti('1002', 'Fatura zarflandı'));
    await uzun.cagir('POST', YOL_GIB);
    expect(durumBloklari(uzun)).toEqual([{ durumSorgu: blok(false, 'x'.repeat(200)) }]);
  });

  it('gece: tarama istisnası `durumSorgu`yu başarısız yazar, gece DURMAZ (faturadan sipariş, e-belge çekimi ve stok adımı koşar; tarama satırı yok → 19 satır)', async () => {
    const { d, kostur } = geceKur({ gelen: liste([gelenSatiri(1)]) });
    let okuma = 0;
    vi.mocked(d.C.loadCompanyDocs).mockImplementation(async (coll: string) => {
      // Gecede `mikroFaturalar`ın İLK okuması GİB taramasınındır; yalnız o fırlar.
      if (coll === 'mikroFaturalar' && okuma++ === 0) throw new Error('PG bağlantısı koptu');
      return [];
    });
    await kostur();
    expect(durumBelgesi(d)).toEqual({ durumSorgu: blok(false, 'PG bağlantısı koptu'), gelen: blok(true, '1 kayıt'), eIrsaliyeGiden: blok(true, '0 kayıt'), eIrsaliyeGelen: blok(true, '0 kayıt') });
    expect(uyari).toHaveBeenCalledWith('  GİB durum taraması istisna:', 'PG bağlantısı koptu');
    const ad = islemler(d);
    expect(ad).not.toContain('EBelgeDurumSorgulamaV2');
    expect(ad).toHaveLength(19);
    expect(ad.slice(-4)).toEqual(SON_DORT);
    expect(gunlukSatirlari(d, 'faturadan-siparis').map(c => c[3])).toEqual([true]);
  });

  it('gece: adayların hepsi hata → `durumSorgu` başarısız; aday yok → blok yazılmaz', async () => {
    const hata = await geceKostur({ belgeler: { mikroFaturalar: [satisFaturasi(389)] }, durum: mikroReddi('İlgili e-belge bulunamadı') });
    expect(durumBelgesi(hata).durumSorgu).toEqual(blok(false, expect.stringContaining('⚠ 1 sorgu başarısız')));
    expect(gunlukSatirlari(hata, 'EBelgeDurumSorgulamaV2').map(c => c[3])).toEqual([false]);
    const adaysiz = await geceKostur({ belgeler: { mikroFaturalar: [] } });
    expect(durumBelgesi(adaysiz)).not.toHaveProperty('durumSorgu');
    expect(gunlukSatirlari(adaysiz, 'EBelgeDurumSorgulamaV2').map(c => c[3])).toEqual([true]);
  });
});

// ════════════════════════════════════════════════════════════════════════════
// 5. TANI UCU
// ════════════════════════════════════════════════════════════════════════════

describe('GET /api/mikro/ebelge-tani — e-irsaliye ham ölçümü (EG7)', () => {
  const JETON = 'ebelge-gece-test-jetonu';

  it('yanıta `EIrsaliyeListesiV2` ham yanıtı iki yönle eklenir (tip 0 ve 1, son 90 gün, Size 5); bir yön fırlasa da öteki ölçülür; hiçbir şey yazılmaz', async () => {
    vi.stubEnv('OPS_SUMMARY_TOKEN', JETON);
    const GIDEN = liste([irsaliyeSatiri(1)]);
    const d = ucKur({ gelen: mikroReddi(MIKRO_METNI), irsGiden: GIDEN, irsGelen: () => { throw new Error('zaman aşımı'); } });
    const res = await d.cagir('GET', '/api/mikro/ebelge-tani', undefined, undefined, { headers: { 'x-ops-token': JETON } });
    expect(res.kod).toBe(200);
    const sonuc = (res.govde as { sonuc: Record<string, unknown> }).sonuc;
    // Ham yanıt AYNEN döner (alan adları buradan ölçülecek; eşleyici desenle arıyor).
    expect(sonuc.I_eirsaliye_giden).toMatchObject({ ok: true, status: 200, ham: GIDEN.data });
    expect(sonuc.J_eirsaliye_gelen).toEqual({ hata: 'zaman aşımı' });
    expect(mikroCagrilari('EIrsaliyeListesiV2')).toEqual([
      ['EIrsaliyeListesiV2', { ...PENCERE, Size: 5, Index: 0, EIrsaliyeTipi: 0 }],
      ['EIrsaliyeListesiV2', { ...PENCERE, Size: 5, Index: 0, EIrsaliyeTipi: 1 }],
    ]);
    // Gelen e-fatura denemeleri yerinde (eski davranış): Mikro'nun metni ham yanıtla birlikte döner.
    expect(sonuc.A_tam_parametre).toMatchObject({ ok: true, status: 200, hata: MIKRO_METNI });
    expect(d.yazilan).toEqual([]);
  });

  // EG13: A–F denemeleri parametreleri zarfın DIŞINDA gönderir (eski, kör ölçüm); G ve e-irsaliye denemeleri zarfın İÇİNDE. İkisi yan
  // yana okununca kök neden canlıda tek istekle görülür.
  it('zarf içi denemeler: G (gelen) ve iki e-irsaliye yönü `Mikro` zarfının İÇİNDE gider; A–D zarfın DIŞINDA kalır (karşılaştırma)', async () => {
    vi.stubEnv('OPS_SUMMARY_TOKEN', JETON);
    const GELEN = liste([gelenSatiri(1)]);
    const d = ucKur({ gelen: GELEN, irsGiden: liste([]), irsGelen: liste([]) });
    const res = await d.cagir('GET', '/api/mikro/ebelge-tani', undefined, undefined, { headers: { 'x-ops-token': JETON } });
    const sonuc = (res.govde as { sonuc: Record<string, { ok?: unknown; hata?: unknown; ham?: unknown }> }).sonuc;
    const cagri = vi.mocked(mikroPost).mock.calls;
    const gelen = cagri.filter(c => c[0] === 'GelenFaturalarV2');
    expect(gelen.map(c => c[2] === true)).toEqual([false, false, false, false, true]);          // A, B, C, D dışarıda; G içeride
    expect(gelen[4][1]).toEqual({ ...PENCERE, GIBFaturaNo: '', VKNo: '', Size: 5, Index: 0 });
    expect(cagri.filter(c => c[0] === 'EIrsaliyeListesiV2').map(c => c[2])).toEqual([true, true]);
    expect(sonuc.G_zarf_ici).toEqual({ ok: true, status: 200, hata: null, ham: GELEN.data });
    expect(Object.keys(sonuc)).toEqual(['A_tam_parametre', 'B_size_index_yok', 'C_gibfaturano_yok', 'D_dar_aralik_1gun', 'G_zarf_ici', 'I_eirsaliye_giden', 'J_eirsaliye_gelen']);
    expect(d.yazilan).toEqual([]);
  });

  it('`hata` alanı yalnız hata VARKEN dolar: başarılı yanıtta null, Mikro reddinde Mikro\'nun metni', async () => {
    vi.stubEnv('OPS_SUMMARY_TOKEN', JETON);
    const d = ucKur({ gelen: mikroReddi(MIKRO_METNI), irsGiden: liste([irsaliyeSatiri(1)]), irsGelen: liste([]) });
    const res = await d.cagir('GET', '/api/mikro/ebelge-tani', undefined, undefined, { headers: { 'x-ops-token': JETON } });
    const sonuc = (res.govde as { sonuc: Record<string, { hata?: unknown }> }).sonuc;
    expect([sonuc.A_tam_parametre.hata, sonuc.G_zarf_ici.hata, sonuc.I_eirsaliye_giden.hata, sonuc.J_eirsaliye_gelen.hata]).toEqual([MIKRO_METNI, MIKRO_METNI, null, null]);
  });

  // Tanı çıktısını okuyan (insan ya da ajan) `hata` alanına bakar. Mikro'nun BAŞARIYLA yanıtladığı ölçümde bu alan «Mikro API yanıt
  // vermedi.» derse (`mikroHata`'nın hata metni olmayan zarftaki yedek metni) ölçüm kendi kendini yalanlar: `ok: true` + dolu `ham` +
  // «yanıt vermedi». e-İrsaliye ölçümü tam da başarılı yanıtın alan adlarını görmek için eklendi (şartname Ö5 / EG7).
  it('başarılı e-irsaliye ölçümünde `hata` alanı hata SÖYLEMEZ («Mikro API yanıt vermedi.» yedek metni başarılı yanıta yapışmaz)', async () => {
    vi.stubEnv('OPS_SUMMARY_TOKEN', JETON);
    const d = ucKur({ irsGiden: liste([irsaliyeSatiri(1)]), irsGelen: liste([]) });
    const res = await d.cagir('GET', '/api/mikro/ebelge-tani', undefined, undefined, { headers: { 'x-ops-token': JETON } });
    const sonuc = (res.govde as { sonuc: Record<string, { ok?: unknown; hata?: unknown }> }).sonuc;
    for (const ad of ['I_eirsaliye_giden', 'J_eirsaliye_gelen']) {
      expect(sonuc[ad].ok, ad).toBe(true);
      expect(String(sonuc[ad].hata ?? ''), ad).not.toContain('yanıt vermedi');
    }
  });

  it('jetonsuz 401: Mikro\'ya gidilmez', async () => {
    vi.stubEnv('OPS_SUMMARY_TOKEN', JETON);
    const d = ucKur();
    expect((await d.cagir('GET', '/api/mikro/ebelge-tani')).kod).toBe(401);
    expect(mikroPost).not.toHaveBeenCalled();
  });

  // ── K7: isteğe bağlı kimlik sondası (`?kimlik=1`) ─────────────────────────────────────────────────────────────────────────
  describe('kimlik sondası (K7)', () => {
    const GUID_HAM = 'AAAAAAAA-0000-4000-8000-000000000001';
    const ZARF_HAM = 'ccccCCCC-0000-4000-8000-00000000000a';
    const BESLI = ['dataAnahtarlari', 'hata', 'httpDurum', 'httpOk', 'isError'];
    const tani = async (d: Duzenek, query?: Record<string, unknown>) => {
      const res = await d.cagir('GET', '/api/mikro/ebelge-tani', undefined, undefined, { headers: { 'x-ops-token': JETON }, query });
      expect(res.kod).toBe(200);
      return (res.govde as { sonuc: Record<string, unknown> }).sonuc;
    };
    const durumCagrilari = () => vi.mocked(mikroPost).mock.calls.filter(c => c[0] === 'EBelgeDurumSorgulamaV2');
    /** Gövdedeki kimliğe göre ayrılan sahte durum yanıtı: guid → durum yanıtı, zarfID → «bulunamadı» reddi. */
    const durumYaniti = (govde: Record<string, unknown>): MikroYanit => {
      const uuid = (govde.EBelge as { UUID: string }).UUID;
      return uuid === GUID_HAM ? gibYaniti('1300', 'Başarıyla tamamlandı') : mikroReddi('Kayıt bulunamadı');
    };
    const GELEN_SATIR = (ek: Record<string, unknown> = {}) => olculenListe([olculenFatura(1, ek)]);
    const KIMLIKLI = { guid: `  ${GUID_HAM}  `, zarfID: ` ${ZARF_HAM}\t` };

    it('bayraksız çağrı: durum sorgusu HİÇ çağrılmaz, anahtarlar bugünkü küme; `?kimlik=0` ve `?kimlik=true` bayrak sayılmaz', async () => {
      vi.stubEnv('OPS_SUMMARY_TOKEN', JETON);
      for (const query of [undefined, { kimlik: '0' }, { kimlik: 'true' }]) {
        const d = ucKur({ gelen: GELEN_SATIR(KIMLIKLI), durum: durumYaniti });
        const sonuc = await tani(d, query);
        expect(Object.keys(sonuc), JSON.stringify(query)).toEqual(['A_tam_parametre', 'B_size_index_yok', 'C_gibfaturano_yok', 'D_dar_aralik_1gun', 'G_zarf_ici', 'I_eirsaliye_giden', 'J_eirsaliye_gelen']);
        expect(mikroCagrilari('EBelgeDurumSorgulamaV2'), JSON.stringify(query)).toEqual([]);
      }
    });

    it('`?kimlik=1`: tam iki çağrı sırayla guid, zarfID; değer kırpılmış, harf büyüklüğü KORUNMUŞ; seçenek 15 sn; beş alan; PDF çağrısı ve yazım yok', async () => {
      vi.stubEnv('OPS_SUMMARY_TOKEN', JETON);
      const d = ucKur({ gelen: GELEN_SATIR(KIMLIKLI), durum: durumYaniti });
      const sonuc = await tani(d, { kimlik: '1' });
      const cagri = durumCagrilari();
      expect(cagri.map(c => c[1])).toEqual([
        { EBelge: { EFaturaTipi: 1, EBelgeTipi: 0, UUID: GUID_HAM } },
        { EBelge: { EFaturaTipi: 1, EBelgeTipi: 0, UUID: ZARF_HAM } },
      ]);
      expect(cagri.map(c => c[3])).toEqual([{ zamanAsimiMs: 15000 }, { zamanAsimiMs: 15000 }]);
      expect(Object.keys(sonuc.K_durum_guid as object).sort()).toEqual(BESLI);
      expect(Object.keys(sonuc.K_durum_zarf as object).sort()).toEqual(BESLI);
      expect(sonuc.K_durum_guid).toEqual({ httpOk: true, httpDurum: 200, isError: false, hata: null,
        dataAnahtarlari: ['BelgeDurumKodu', 'BelgeDurumAciklamasi', 'ZarfDurumKodu', 'ZarfDurumAciklamasi', 'GIBDurumKodu', 'GIBDurumAciklamasi'] });
      expect(sonuc.K_durum_zarf).toEqual({ httpOk: true, httpDurum: 200, isError: true, hata: 'Kayıt bulunamadı', dataAnahtarlari: [] });
      expect('K_durum_atlandi' in sonuc).toBe(false);
      expect(vi.mocked(mikroPost).mock.calls.filter(c => /Pdf/.test(String(c[0])))).toEqual([]);
      expect(d.yazilan).toEqual([]);
    });

    it('yalnız guid geçerli (zarfID 36 karakter değil): tek çağrı, yalnız `K_durum_guid`, `K_durum_atlandi` yok', async () => {
      vi.stubEnv('OPS_SUMMARY_TOKEN', JETON);
      const d = ucKur({ gelen: GELEN_SATIR({ guid: GUID_HAM, zarfID: 'kisa-kimlik' }), durum: durumYaniti });
      const sonuc = await tani(d, { kimlik: '1' });
      expect(durumCagrilari().map(c => (c[1].EBelge as { UUID: string }).UUID)).toEqual([GUID_HAM]);
      expect('K_durum_guid' in sonuc).toBe(true);
      expect('K_durum_zarf' in sonuc).toBe(false);
      expect('K_durum_atlandi' in sonuc).toBe(false);
    });

    it('hiçbir sonda çalışmazsa `K_durum_atlandi` nedeni söyler: G hatalı; satır yok; iki değer de biçimsiz', async () => {
      vi.stubEnv('OPS_SUMMARY_TOKEN', JETON);
      const durumlar: Array<[string, MikroSahnesi, string[]]> = [
        ['G hatalı', { gelen: mikroReddi(MIKRO_METNI), durum: durumYaniti }, ['G hatalı']],
        ['satır yok', { gelen: olculenListe([]), durum: durumYaniti }, ['satır yok']],
        ['iki değer biçimsiz', { gelen: GELEN_SATIR({ guid: 'biçimsiz', zarfID: 42 }), durum: durumYaniti }, ['guid biçimsiz', 'zarfID biçimsiz']],
      ];
      for (const [ad, sahne, beklenen] of durumlar) {
        const d = ucKur(sahne);
        const sonuc = await tani(d, { kimlik: '1' });
        expect(sonuc.K_durum_atlandi, ad).toEqual(beklenen);
        expect(['K_durum_guid' in sonuc, 'K_durum_zarf' in sonuc], ad).toEqual([false, false]);
        expect(mikroCagrilari('EBelgeDurumSorgulamaV2'), ad).toEqual([]);
      }
    });

    it('tipli istemci fırlatırsa her sonda için beş alanlı istisna nesnesi yazılır', async () => {
      vi.stubEnv('OPS_SUMMARY_TOKEN', JETON);
      const d = ucKur({ gelen: GELEN_SATIR(KIMLIKLI), durum: () => { throw new Error('zaman aşımı'); } });
      const sonuc = await tani(d, { kimlik: '1' });
      const istisna = { httpOk: false, httpDurum: 0, isError: null, hata: 'Error: zaman aşımı', dataAnahtarlari: [] };
      expect(sonuc.K_durum_guid).toEqual(istisna);
      expect(sonuc.K_durum_zarf).toEqual(istisna);
      expect('K_durum_atlandi' in sonuc).toBe(false);
    });

    // ── U3: e-irsaliye için aynı sonda (`EBelgeTipi: 2`) ──────────────────────────────────────────────────────────────────
    // Fatura ve irsaliye FARKLI numaralarla kurulur; sahte durum yanıtı gövdedeki `EBelgeTipi` ve `UUID` ikilisine göre ayrılır:
    // yalnız doğru tür + doğru kimlik «başarılı» döner, tür yanlışsa kimlik doğru olsa da ret gelir.
    const FATURA_NO = 1;
    const IRSALIYE_NO = 2;
    const durumTurlu = (govde: Record<string, unknown>): MikroYanit => {
      const e = govde.EBelge as { EBelgeTipi: number; UUID: string };
      const dogru = (e.EBelgeTipi === 0 && e.UUID === U(FATURA_NO)) || (e.EBelgeTipi === 2 && e.UUID === U(IRSALIYE_NO));
      return dogru ? gibYaniti('1300', 'Başarıyla tamamlandı') : mikroReddi('Kayıt bulunamadı');
    };
    const ikiListe = (): MikroSahnesi => ({ gelen: olculenListe([olculenFatura(FATURA_NO)]), irsGelen: olculenListe([olculenIrsaliye(IRSALIYE_NO)]), durum: durumTurlu });
    const cift = (c: ReturnType<typeof durumCagrilari>[number]) => [(c[1].EBelge as { EBelgeTipi: number }).EBelgeTipi, (c[1].EBelge as { UUID: string }).UUID];

    it('`?kimlik=1` iki listede de satır varken: durum çağrıları tam olarak [tür, kimlik] çiftleriyle fatura guid, fatura zarf, irsaliye guid, irsaliye zarf (bu sırayla)', async () => {
      vi.stubEnv('OPS_SUMMARY_TOKEN', JETON);
      const d = ucKur(ikiListe());
      const sonuc = await tani(d, { kimlik: '1' });
      const cagri = durumCagrilari();
      expect(cagri.map(cift)).toEqual([[0, U(FATURA_NO)], [0, I(FATURA_NO)], [2, U(IRSALIYE_NO)], [2, I(IRSALIYE_NO)]]);
      expect(cagri.map(c => (c[1].EBelge as { EFaturaTipi: number }).EFaturaTipi)).toEqual([1, 1, 1, 1]);
      expect(cagri.map(c => c[3])).toEqual(Array(4).fill({ zamanAsimiMs: 15000 }));
      for (const anahtar of ['K_durum_guid', 'K_durum_zarf', 'K_durum_irs_guid', 'K_durum_irs_zarf']) {
        expect(Object.keys(sonuc[anahtar] as object).sort(), anahtar).toEqual(BESLI);
      }
      expect((sonuc.K_durum_guid as { isError: unknown }).isError).toBe(false);
      expect((sonuc.K_durum_zarf as { isError: unknown }).isError).toBe(true);
      expect((sonuc.K_durum_irs_guid as { isError: unknown }).isError).toBe(false);
      expect((sonuc.K_durum_irs_zarf as { isError: unknown }).isError).toBe(true);
      expect(['K_durum_atlandi' in sonuc, 'K_durum_irs_atlandi' in sonuc]).toEqual([false, false]);
      expect(vi.mocked(mikroPost).mock.calls.filter(c => /Pdf/.test(String(c[0])))).toEqual([]);
      expect(d.yazilan).toEqual([]);
    });

    it('`K_durum_irs_atlandi` nedenleri: J hatalı; satır yok; iki değer de biçimsiz; fatura sondası bu sırada kendi sonucunu verir', async () => {
      vi.stubEnv('OPS_SUMMARY_TOKEN', JETON);
      const gelen = olculenListe([olculenFatura(FATURA_NO)]);
      const durumlar: Array<[string, MikroSahnesi, string[]]> = [
        ['J hatalı', { gelen, irsGelen: mikroReddi(MIKRO_METNI), durum: durumTurlu }, ['J hatalı']],
        ['satır yok', { gelen, irsGelen: olculenListe([]), durum: durumTurlu }, ['satır yok']],
        ['iki değer biçimsiz', { gelen, irsGelen: olculenListe([olculenIrsaliye(IRSALIYE_NO, { guid: 'biçimsiz', zarfID: 42 })]), durum: durumTurlu }, ['guid biçimsiz', 'zarfID biçimsiz']],
      ];
      for (const [ad, sahne, beklenen] of durumlar) {
        const d = ucKur(sahne);
        const sonuc = await tani(d, { kimlik: '1' });
        expect(sonuc.K_durum_irs_atlandi, ad).toEqual(beklenen);
        expect(['K_durum_irs_guid' in sonuc, 'K_durum_irs_zarf' in sonuc], ad).toEqual([false, false]);
        expect(['K_durum_guid' in sonuc, 'K_durum_zarf' in sonuc, 'K_durum_atlandi' in sonuc], ad).toEqual([true, true, false]);
        expect(durumCagrilari().map(cift), ad).toEqual([[0, U(FATURA_NO)], [0, I(FATURA_NO)]]);
      }
    });

    it('iki sonda birbirinden bağımsız: fatura sondası atlanırken irsaliye sondası çalışır ve tersi; nedenler karışmaz', async () => {
      vi.stubEnv('OPS_SUMMARY_TOKEN', JETON);
      const faturasiz = ucKur({ ...ikiListe(), gelen: mikroReddi(MIKRO_METNI) });
      const a = await tani(faturasiz, { kimlik: '1' });
      expect(a.K_durum_atlandi).toEqual(['G hatalı']);
      expect(['K_durum_guid' in a, 'K_durum_zarf' in a, 'K_durum_irs_guid' in a, 'K_durum_irs_zarf' in a, 'K_durum_irs_atlandi' in a]).toEqual([false, false, true, true, false]);
      expect(durumCagrilari().map(cift)).toEqual([[2, U(IRSALIYE_NO)], [2, I(IRSALIYE_NO)]]);

      const irsaliyesiz = ucKur({ ...ikiListe(), irsGelen: olculenListe([]) });
      const b = await tani(irsaliyesiz, { kimlik: '1' });
      expect(b.K_durum_irs_atlandi).toEqual(['satır yok']);
      expect(['K_durum_guid' in b, 'K_durum_zarf' in b, 'K_durum_atlandi' in b, 'K_durum_irs_guid' in b, 'K_durum_irs_zarf' in b]).toEqual([true, true, false, false, false]);
      expect(durumCagrilari().map(cift)).toEqual([[0, U(FATURA_NO)], [0, I(FATURA_NO)]]);

      const ikisiYok = ucKur({ gelen: olculenListe([]), irsGelen: mikroReddi('Yetki yok') });
      const c = await tani(ikisiYok, { kimlik: '1' });
      expect([c.K_durum_atlandi, c.K_durum_irs_atlandi]).toEqual([['satır yok'], ['J hatalı']]);
    });

    it('bayraksız çağrıda iki listede de satır olsa durum sorgusu çağrılmaz; irsaliye anahtarları çıkmaz; anahtar kümesi bugünkü küme', async () => {
      vi.stubEnv('OPS_SUMMARY_TOKEN', JETON);
      const d = ucKur(ikiListe());
      const sonuc = await tani(d);
      expect(durumCagrilari()).toEqual([]);
      expect(Object.keys(sonuc)).toEqual(['A_tam_parametre', 'B_size_index_yok', 'C_gibfaturano_yok', 'D_dar_aralik_1gun', 'G_zarf_ici', 'I_eirsaliye_giden', 'J_eirsaliye_gelen']);
    });

    it('tipli istemci irsaliye sondasında fırlatırsa o sonda için beş alanlı istisna nesnesi yazılır', async () => {
      vi.stubEnv('OPS_SUMMARY_TOKEN', JETON);
      const d = ucKur({ ...ikiListe(), durum: g => { if ((g.EBelge as { EBelgeTipi: number }).EBelgeTipi === 2) throw new Error('zaman aşımı'); return durumTurlu(g); } });
      const sonuc = await tani(d, { kimlik: '1' });
      const istisna = { httpOk: false, httpDurum: 0, isError: null, hata: 'Error: zaman aşımı', dataAnahtarlari: [] };
      expect([sonuc.K_durum_irs_guid, sonuc.K_durum_irs_zarf]).toEqual([istisna, istisna]);
      expect((sonuc.K_durum_guid as { isError: unknown }).isError).toBe(false);
    });
  });
});

// ════════════════════════════════════════════════════════════════════════════
// 7. CANLI YANIT ŞEKLİ (13.12.2026): `Data = { list: [...] }`, ölçülen alan adları, «veri yok» yanıtı
//    Şartname `.wf/SARTNAME-ebelge-liste-sekli.md` K2, K5 (T2). Fikstür değerleri uydurmadır; alan adları ve sırası ölçülendir.
// ════════════════════════════════════════════════════════════════════════════

/** Ölçülen başarılı yanıt şekli: `Data` bir NESNE, satırlar `list` anahtarında. */
const olculenListe = (satirlar: Record<string, unknown>[]): MikroYanit =>
  ({ ok: true, status: 200, data: { result: [{ StatusCode: 200, IsError: false, ErrorMessage: '', Data: { list: satirlar } }] } });
const VERI_YOK = 'Listelenecek veri bulunamadı!';
/** Mikro'nun boş liste için verdiği ret: HTTP 200 + `IsError: true` (giden e-irsaliyede ölçüldü). */
const veriYok = (): MikroYanit => mikroReddi(VERI_YOK);
const VERI_YOK_NOTU = 'Mikro: listelenecek veri yok';
const SABIT_VKN = '1234567890';
/** Satır numarasına göre değişen, açıkça uydurma on haneli vergi no. */
const vknOrnek = (n: number): string => `12345${String(n).padStart(5, '0')}`;
const belgeNoOrnek = (n: number): string => `TST2026${String(n).padStart(9, '0')}`;
/** Gelen e-fatura satırı: Ö4'teki alanlar, o sırayla. */
const olculenFatura = (n: number, ek: Record<string, unknown> = {}): Record<string, unknown> => ({
  guid: U(n), zarfID: I(n), faturaTipi: 'TEMEL', eFaturaID: belgeNoOrnek(n), faturaTuru: 'SATIS', faturaDurumKodu: '1000',
  faturaDurumAciklamasi: 'Fatura oluşturuldu', vergiKimlikNo: vknOrnek(n), cariUnvan: 'ÖRNEK YAPI A.Ş.', gIBDurumKodu: '1300', gIBDurumAciklamasi: 'Başarıyla tamamlandı', ...ek,
});
/** Gelen e-irsaliye satırı: Ö5'teki alanlar, o sırayla. */
const olculenIrsaliye = (n: number, ek: Record<string, unknown> = {}): Record<string, unknown> => ({
  guid: U(n), zarfID: I(n), irsaliyeTipi: 'SEVK', eIrsaliyeID: belgeNoOrnek(n), irsaliyeTuru: 'NORMAL', irsaliyeDurumKodu: '1200',
  irsaliyeDurumAciklamasi: 'İrsaliye oluşturuldu', vergiKimlikNo: vknOrnek(n), cariUnvan: 'DENEME LTD. ŞTİ.', gIBDurumKodu: '1300', gIBDurumAciklamasi: 'Zarf başarıyla işlendi', ...ek,
});
/** `guid` alanı olmayan (boş) ölçülen fatura satırı: belge UUID'siz kimlikle yazılır. */
const guidsizFatura = (n: number, ek: Record<string, unknown> = {}): Record<string, unknown> => olculenFatura(n, { guid: null, ...ek });
const guidsizFaturalar = (taban: number, adet: number): Record<string, unknown>[] => Array.from({ length: adet }, (_, i) => guidsizFatura(taban + i));
const olculenFaturalar = (taban: number, adet: number): Record<string, unknown>[] => Array.from({ length: adet }, (_, i) => olculenFatura(taban + i));
const olculenIrsaliyeler = (taban: number, adet: number): Record<string, unknown>[] => Array.from({ length: adet }, (_, i) => olculenIrsaliye(taban + i));
const faturaKimligi = (n: number, kiraci = 'A'): string => `${kiraci}__gelen-e-fatura-${vknOrnek(n)}-${belgeNoOrnek(n)}`;

describe('canlı yanıt şekli: ölçülen alan adları (K1 / K2 / K4 uçtan uca, gece)', () => {
  it('gelen e-fatura N ölçülen satır (guid boş) → satır BAŞARILI, özet «N kayıt» (tutar notu YOK), kimlik `<kiracı>__gelen-e-fatura-<vergiNo>-<eFaturaID>`, durum bloğu başarılı', async () => {
    const d = await geceKostur({ gelen: olculenListe(guidsizFaturalar(1, 3)) });
    expect(gunlukSatirlari(d, 'GelenFaturalarV2')).toEqual([gunluk('GelenFaturalarV2', '3 kayıt', true, null)]);
    expect(belgeKimlikleri(d)).toEqual([faturaKimligi(1), faturaKimligi(2), faturaKimligi(3)]);
    expect(durumBelgesi(d)).toMatchObject({ gelen: blok(true, '3 kayıt') });
    const ilk = d.koleksiyon('eBelgeler')[0].data ?? {};
    expect(ilk).toMatchObject({ belgeNo: belgeNoOrnek(1), uuid: '', vergiNo: vknOrnek(1), alici: 'ÖRNEK YAPI A.Ş.', durum: 'Fatura oluşturuldu', tur: 'e-fatura', yon: 'gelen' });
    expect(ilk).not.toHaveProperty('tutar');
    duzBlokIddiasi(d);
  });

  it('gelen e-irsaliye ölçülen satırlar → kimlik `…__gelen-e-irsaliye-<vergiNo>-<eIrsaliyeID>`; satır «N kayıt (giden 0, gelen N)», tutar notu YOK', async () => {
    const d = await geceKostur({ irsGelen: olculenListe(olculenIrsaliyeler(1, 2)) });
    expect(gunlukSatirlari(d, 'EIrsaliyeListesiV2')).toEqual([gunluk('EIrsaliyeListesiV2', '2 kayıt (giden 0, gelen 2)', true, null)]);
    expect(belgeKimlikleri(d)).toEqual([1, 2].map(n => `A__gelen-e-irsaliye-${vknOrnek(n)}-${belgeNoOrnek(n)}`));
    expect(d.koleksiyon('eBelgeler')[0].data).toMatchObject({ durum: 'İrsaliye oluşturuldu', tur: 'e-irsaliye' });
  });

  it('kimlik çakışması YOK: aynı numara + farklı vergi no → İKİ belge; aynı numara + aynı vergi no, e-fatura ile e-irsaliye → İKİ belge', async () => {
    const ayniNo = { eFaturaID: belgeNoOrnek(7) };
    const d1 = await geceKostur({ gelen: olculenListe([guidsizFatura(1, ayniNo), guidsizFatura(2, ayniNo)]) });
    expect(gunlukSatirlari(d1, 'GelenFaturalarV2')).toEqual([gunluk('GelenFaturalarV2', '2 kayıt', true, null)]);
    expect(belgeKimlikleri(d1)).toEqual([`A__gelen-e-fatura-${vknOrnek(1)}-${belgeNoOrnek(7)}`, `A__gelen-e-fatura-${vknOrnek(2)}-${belgeNoOrnek(7)}`]);
    expect(new Set(belgeKimlikleri(d1)).size).toBe(2);

    const d2 = await geceKostur({
      gelen: olculenListe([guidsizFatura(1, { vergiKimlikNo: SABIT_VKN, eFaturaID: belgeNoOrnek(9) })]),
      irsGelen: olculenListe([olculenIrsaliye(1, { vergiKimlikNo: SABIT_VKN, eIrsaliyeID: belgeNoOrnek(9) })]),
    });
    expect(belgeKimlikleri(d2)).toEqual([`A__gelen-e-fatura-${SABIT_VKN}-${belgeNoOrnek(9)}`, `A__gelen-e-irsaliye-${SABIT_VKN}-${belgeNoOrnek(9)}`]);
    expect(new Set(belgeKimlikleri(d2)).size).toBe(2);
  });
});

describe('gelen e-faturada belge kimliği liste satırının guid alanıdır (U1, gece)', () => {
  it('gece N ölçülen satır (guid dolu) → belge kimlikleri guid değerleri, kayıtta uuid = guid; kimlik harfi harfine uuid', async () => {
    const d = await geceKostur({ gelen: olculenListe(olculenFaturalar(1, 3)) });
    expect(belgeKimlikleri(d)).toEqual([U(1), U(2), U(3)]);
    const kayitlar = d.koleksiyon('eBelgeler').map(y => y.data ?? {});
    expect(kayitlar.map(k => k.uuid)).toEqual([U(1), U(2), U(3)]);
    expect(kayitlar[0]).toMatchObject({ belgeNo: belgeNoOrnek(1), vergiNo: vknOrnek(1), tur: 'e-fatura', yon: 'gelen' });
    expect(gunlukSatirlari(d, 'GelenFaturalarV2')).toEqual([gunluk('GelenFaturalarV2', '3 kayıt', true, null)]);
    expect(d.koleksiyon('eBelgeler')).toHaveLength(3);
  });

  it('zarfID kimlik olmaz: guid boşken kimlik UUID\'siz biçimdedir, zarfID kimlikte yer almaz', async () => {
    const d = await geceKostur({ gelen: olculenListe([guidsizFatura(1)]) });
    expect(belgeKimlikleri(d)).toEqual([faturaKimligi(1)]);
    expect(d.koleksiyon('eBelgeler')[0].data).toMatchObject({ uuid: '' });
  });

  it('guid dolu ve boş satır aynı çekimde: dolu olan guid kimliğiyle, boş olan UUID\'siz kimlikle yazılır', async () => {
    const d = await geceKostur({ gelen: olculenListe([olculenFatura(1), guidsizFatura(2)]) });
    expect(belgeKimlikleri(d)).toEqual([U(1), faturaKimligi(2)]);
  });

  it('e-irsaliye satırı guid taşısa da kimlik bugünkü gibi UUID\'siz biçimdedir ve uuid boştur', async () => {
    const d = await geceKostur({ irsGelen: olculenListe(olculenIrsaliyeler(1, 2)) });
    expect(belgeKimlikleri(d)).toEqual([1, 2].map(n => `A__gelen-e-irsaliye-${vknOrnek(n)}-${belgeNoOrnek(n)}`));
    expect(d.koleksiyon('eBelgeler').map(y => y.data?.uuid)).toEqual(['', '']);
  });

  it('yazım kayıtlarında silme işlemi yok', async () => {
    const d = await geceKostur({ gelen: olculenListe(olculenFaturalar(1, 2)), irsGelen: olculenListe(olculenIrsaliyeler(1, 1)) });
    expect(d.koleksiyon('eBelgeler').length).toBeGreaterThan(0);
    expect(d.koleksiyon('eBelgeler').filter(y => y.op === 'delete')).toEqual([]);
  });
});

describe('«Listelenecek veri bulunamadı!» meşru boş sayfadır (K5)', () => {
  it('e-irsaliye giden «veri yok» + gelen M ölçülen satır → TEK satır BAŞARILI, özet tam «M kayıt (giden 0, gelen M) — Mikro: listelenecek veri yok»; iki blok başarılı', async () => {
    const d = await geceKostur({ irsGiden: veriYok(), irsGelen: olculenListe(olculenIrsaliyeler(1, 3)) });
    expect(gunlukSatirlari(d, 'EIrsaliyeListesiV2')).toEqual([gunluk('EIrsaliyeListesiV2', `3 kayıt (giden 0, gelen 3) — ${VERI_YOK_NOTU}`, true, null)]);
    expect(durumBelgesi(d)).toMatchObject({ eIrsaliyeGiden: blok(true, `0 kayıt — ${VERI_YOK_NOTU}`), eIrsaliyeGelen: blok(true, '3 kayıt') });
    expect(belgeKimlikleri(d)).toHaveLength(3);
    duzBlokIddiasi(d);
  });

  it('e-irsaliye iki yön de «veri yok» → özet tam «0 kayıt (giden 0, gelen 0) — Mikro: listelenecek veri yok» (not TEK kez)', async () => {
    const d = await geceKostur({ irsGiden: veriYok(), irsGelen: veriYok() });
    expect(gunlukSatirlari(d, 'EIrsaliyeListesiV2')).toEqual([gunluk('EIrsaliyeListesiV2', `0 kayıt (giden 0, gelen 0) — ${VERI_YOK_NOTU}`, true, null)]);
    expect(durumBelgesi(d)).toMatchObject({ eIrsaliyeGiden: blok(true, `0 kayıt — ${VERI_YOK_NOTU}`), eIrsaliyeGelen: blok(true, `0 kayıt — ${VERI_YOK_NOTU}`) });
    expect(belgeKimlikleri(d)).toEqual([]);
  });

  it('gelen e-fatura ilk sayfada «veri yok» → satır BAŞARILI, özet tam «0 kayıt — Mikro: listelenecek veri yok»; blok başarılı', async () => {
    const d = await geceKostur({ gelen: veriYok() });
    expect(gunlukSatirlari(d, 'GelenFaturalarV2')).toEqual([gunluk('GelenFaturalarV2', `0 kayıt — ${VERI_YOK_NOTU}`, true, null)]);
    expect(durumBelgesi(d)).toMatchObject({ gelen: blok(true, `0 kayıt — ${VERI_YOK_NOTU}`) });
    expect(d.koleksiyon('eBelgeler')).toEqual([]);
    expect(mikroCagrilari('GelenFaturalarV2')).toHaveLength(1);
  });

  it('sayfalama: ilk sayfa TAM 100 ölçülen satır, ikinci sayfa «veri yok» → 100 belge yazılır, çekim tamam, `Index` değerleri tam [0, 1]', async () => {
    const d = await geceKostur({ gelen: (_g, cagri) => (cagri === 0 ? olculenListe(olculenFaturalar(1, 100)) : veriYok()) });
    expect(mikroCagrilari('GelenFaturalarV2').map(c => c[1].Index)).toEqual([0, 1]);
    expect(gunlukSatirlari(d, 'GelenFaturalarV2')).toEqual([gunluk('GelenFaturalarV2', '100 kayıt', true, null)]);
    expect(belgeKimlikleri(d)).toHaveLength(100);
    expect(durumBelgesi(d)).toMatchObject({ gelen: blok(true, '100 kayıt') });
  });

  it('yakın kaçış: ünlemsiz / başka harf büyüklüğü / başka metin / `ok: false` / sayı iletisi → bugünkü gibi 502, hiçbir belge yazılmaz', async () => {
    const sapmalar: MikroYanit[] = [
      mikroReddi('Listelenecek veri bulunamadı'),
      mikroReddi('LİSTELENECEK VERİ BULUNAMADI!'),
      mikroReddi('listelenecek veri bulunamadı!'),
      mikroReddi('Listelenecek veri bulunamadı! Lütfen tekrar deneyin.'),
      mikroReddi('Kayıt bulunamadı!'),
      { ...mikroReddi(VERI_YOK), ok: false },
      { ok: true, status: 200, data: { result: [{ StatusCode: 400, IsError: true, ErrorMessage: 404 }] } },
    ];
    for (const yanit of sapmalar) {
      const d = ucKur({ gelen: yanit });
      const res = await d.cagir('POST', YOL_GELEN, {});
      expect([res.kod, (res.govde as { success: boolean }).success], JSON.stringify(yanit)).toEqual([502, false]);
      expect(d.koleksiyon('eBelgeler'), JSON.stringify(yanit)).toEqual([]);
      expect(durumBelgesi(d), JSON.stringify(yanit)).toMatchObject({ gelen: { basarili: false } });
    }
  });

  it('kırpma: baş / son boşluklu tam metin de «veri yok» sayılır; `IsError: false` + `Data: null` bugünkü gibi tamam ve notsuz', async () => {
    const bosluklu = ucKur({ gelen: mikroReddi(`  ${VERI_YOK}\n`) });
    const r1 = await bosluklu.cagir('POST', YOL_GELEN, {});
    expect([r1.kod, r1.govde]).toEqual([200, { success: true, total: 0, ilkTarih: expect.any(String), sonTarih: expect.any(String), note: VERI_YOK_NOTU, duration: expect.any(Number) }]);
    const veriNull = ucKur({ gelen: { ok: true, status: 200, data: { result: [{ StatusCode: 200, IsError: false, ErrorMessage: '', Data: null }] } } });
    const r2 = await veriNull.cagir('POST', YOL_GELEN, {});
    expect(r2.kod).toBe(200);
    expect(r2.govde).toMatchObject({ success: true, total: 0 });
    expect(r2.govde).not.toHaveProperty('note');
  });

  it('`IsError: false` ile gelen aynı metin «veri yok» SAYILMAZ: yanıttaki satırlar normal yoldan yazılır (koşul `IsError === true` ister)', async () => {
    const d = ucKur({ gelen: { ok: true, status: 200, data: { result: [{ StatusCode: 200, IsError: false, ErrorMessage: VERI_YOK, Data: { list: guidsizFaturalar(1, 2) } }] } } });
    const res = await d.cagir('POST', YOL_GELEN, {});
    expect(res.kod).toBe(200);
    expect(res.govde).toMatchObject({ success: true, total: 2 });
    expect(res.govde).not.toHaveProperty('note');
    expect(belgeKimlikleri(d)).toEqual([faturaKimligi(1), faturaKimligi(2)]);
    expect(durumBelgesi(d)).toMatchObject({ gelen: blok(true, '2 kayıt') });
  });

  it('elle uç: `POST /ebelge/eirsaliye` giden + «veri yok» → 200, success true, total 0, `note` «Mikro: listelenecek veri yok»; blok başarılı', async () => {
    const d = ucKur({ irsGiden: veriYok() });
    const res = await d.cagir('POST', YOL_IRSALIYE, { yon: 'giden' });
    expect([res.kod, res.govde]).toEqual([200, { success: true, total: 0, yon: 'giden', note: VERI_YOK_NOTU, duration: expect.any(Number) }]);
    expect(d.koleksiyon('eBelgeler')).toEqual([]);
    expect(durumBelgesi(d)).toEqual({ eIrsaliyeGiden: blok(true, `0 kayıt — ${VERI_YOK_NOTU}`) });
  });

  it('gece: iki e-irsaliye yönünde de «⚠ 1 satır kimliksiz, yazılmadı» notu → özette İKİ kez geçer (yalnız «veri yok» notu tekilleştirilir)', async () => {
    const kimliksiz = { AliciUnvan: 'Kimliği Okunamayan' };
    const d = await geceKostur({ irsGiden: liste([irsaliyeSatiri(1), kimliksiz]), irsGelen: liste([irsaliyeSatiri(2), kimliksiz]) });
    const NOT = '⚠ 1 satır kimliksiz, yazılmadı';
    expect(gunlukSatirlari(d, 'EIrsaliyeListesiV2')).toEqual([gunluk('EIrsaliyeListesiV2', `2 kayıt (giden 1, gelen 1) — ${NOT} — ${NOT}`, true, null)]);
  });
});

describe('UUID\'siz belge kimliğinde vergi no kuralı (K2)', () => {
  const kimlikGelen = async (vergi: string, n = 1): Promise<string> => {
    const d = ucKur({ gelen: liste([gelenSatiri(n, { UUID: '', VKN: vergi })]) });
    expect((await d.cagir('POST', YOL_GELEN, {})).kod).toBe(200);
    return belgeKimlikleri(d)[0];
  };
  const NO = 'TDR2026000000001';

  it('metin ya da araları boşluklu rakam → kimlik `<kiracı>__<yön>-<tür>-<belgeNo>` (vergi no kimliğe GİRMEZ); kayıttaki `vergiNo` alanı değişmez', async () => {
    expect(await kimlikGelen('Örnek Vergi Dairesi')).toBe(`A__gelen-e-fatura-${NO}`);
    expect(await kimlikGelen('123 456 7890')).toBe(`A__gelen-e-fatura-${NO}`);
    expect(await kimlikGelen('')).toBe(`A__gelen-e-fatura-${NO}`);
    const d = ucKur({ gelen: liste([gelenSatiri(1, { UUID: '', VKN: 'Örnek Vergi Dairesi' })]) });
    await d.cagir('POST', YOL_GELEN, {});
    expect(d.koleksiyon('eBelgeler')[0].data).toMatchObject({ vergiNo: 'Örnek Vergi Dairesi' });
  });

  it('on haneli ve on bir haneli rakam kimliğe girer (baş / son boşluk kırpılır); dokuz ve on iki hane girmez', async () => {
    expect(await kimlikGelen('1234567890')).toBe(`A__gelen-e-fatura-1234567890-${NO}`);
    expect(await kimlikGelen('12345678901')).toBe(`A__gelen-e-fatura-12345678901-${NO}`);
    expect(await kimlikGelen(' 1234567890 ')).toBe(`A__gelen-e-fatura-1234567890-${NO}`);
    expect(await kimlikGelen('123456789')).toBe(`A__gelen-e-fatura-${NO}`);
    expect(await kimlikGelen('123456789012')).toBe(`A__gelen-e-fatura-${NO}`);
  });

  it('tür kimliğe girer: aynı numara ve aynı vergi no ile e-fatura ile e-irsaliye UUID\'siz iki ayrı belge olur', async () => {
    const d = ucKur({
      gelen: liste([gelenSatiri(1, { UUID: '', FaturaNo: 'ORTAK-1' })]),
      irsGelen: liste([irsaliyeSatiri(1, { UUID: '', BelgeNo: 'ORTAK-1', VKN: '1234567890' })]),
    });
    await d.cagir('POST', YOL_GELEN, {});
    await d.cagir('POST', YOL_IRSALIYE, { yon: 'gelen' });
    expect(belgeKimlikleri(d)).toEqual(['A__gelen-e-fatura-1234567890-ORTAK-1', 'A__gelen-e-irsaliye-1234567890-ORTAK-1']);
  });
});

// ════════════════════════════════════════════════════════════════════════════
// 8. TANI UCU: PDF / XML yanıt şekli ve kimlik sondası (`?pdf=1`; şartname `.wf/SARTNAME-ebelge-pdf.md` P3, T3; 13.12.2026)
//    Fikstür kimlikleri ve belge numaraları uydurmadır; hepsi birbirinden FARKLI.
// ════════════════════════════════════════════════════════════════════════════

describe('GET /api/mikro/ebelge-tani?pdf=1 — PDF / XML yanıt şekli ve kimlik sondası (P3)', () => {
  const JETON = 'ebelge-pdf-test-jetonu';
  const SATIS_GUID = 'AAAA1111-0000-4000-8000-000000000001';
  const SATIS_UUID = 'AAAA2222-0000-4000-8000-000000000002';
  const ALIS_GUID = 'AAAA3333-0000-4000-8000-000000000003';
  const ALIS_UUID = 'AAAA4444-0000-4000-8000-000000000004';
  const KUTU_GUID = U(1);
  const TUM_KOLONLAR = ['cha_Guid', 'cha_uuid', 'cha_belge_no', 'cha_ebelge_turu', 'cha_normal_Iade', 'cha_tip', 'cha_iptal', 'cha_tarihi'];
  const ESKI_ANAHTARLAR = ['A_tam_parametre', 'B_size_index_yok', 'C_gibfaturano_yok', 'D_dar_aralik_1gun', 'G_zarf_ici', 'I_eirsaliye_giden', 'J_eirsaliye_gelen'];
  const ON = ['enUzunDizgi', 'govdeVar', 'hata', 'httpDurum', 'httpOk', 'icerikGibi', 'icerikSinifi', 'isError', 'metinler', 'sekil'];
  const PDF_ICERIK = 'JVBERi0' + 'GIZLIICERIK'.repeat(80);
  const XML_ICERIK = '<?xml version="1.0"?><Invoice>' + 'GIZLIXML'.repeat(60) + '</Invoice>';
  const SATIR_SIRASI = ['K_pdf_satis', 'K_pdf_alis_uuid', 'K_pdf_alis_guid', 'K_pdf_kutu', 'K_xml_satis_e0', 'K_xml_satis_e1', 'K_xml_alis', 'K_xml_kutu'];

  const belge = (data: unknown): MikroYanit => ({ ok: true, status: 200, data: { result: [{ IsError: false, Data: data }] } });
  const cariSatiri = (guid: string, uuid: string | null, ek: Record<string, unknown> = {}): Record<string, unknown> =>
    ({ guid: `{${guid}}`, uuid: uuid === null ? null : `{${uuid}}`, uuidHam: uuid === null ? null : `{${uuid}}`, belgeTuru: '1', iade: 0, tarih: '2026-12-01 00:00:00', ...ek });
  const SATIS_SATIRI = cariSatiri(SATIS_GUID, SATIS_UUID);
  const ALIS_SATIRI = cariSatiri(ALIS_GUID, ALIS_UUID);

  type SqlSonucu = { rows: Record<string, unknown>[]; hata: string | null };
  interface SqlSahnesi { esleme?: SqlSonucu | (() => SqlSonucu); satis?: SqlSonucu | (() => SqlSonucu); alis?: SqlSonucu | (() => SqlSonucu) }
  const tamam = (rows: Record<string, unknown>[]): SqlSonucu => ({ rows, hata: null });
  /** Sorgu metnine göre yönlendiren sahte `mikroSql` (eşleme `IN (`, satış `cha_tip = 0`, alış `cha_tip = 1`). */
  function sqlKur(s: SqlSahnesi = {}): void {
    const al = (v: SqlSonucu | (() => SqlSonucu) | undefined): SqlSonucu => (v === undefined ? tamam([]) : typeof v === 'function' ? v() : v);
    vi.mocked(mikroSql).mockImplementation((async (sql: string) => {
      if (/\bIN \(/.test(sql)) return al(s.esleme);
      if (/cha\.cha_tip = 0\b/.test(sql)) return al(s.satis);
      if (/cha\.cha_tip = 1\b/.test(sql)) return al(s.alis);
      return tamam([]);
    }) as unknown as typeof mikroSql);
  }
  const sqlMetinleri = (): string[] => vi.mocked(mikroSql).mock.calls.map(c => String(c[0]));
  const belgeCagrilari = (): Array<[string, Record<string, unknown>]> =>
    mikroCagrilari('FaturaPdfV2', 'GelenFaturaPdfV2', 'EBelgeXMLV2');

  /** Mutlu yol sahnesi: kutuda iki satır, cari tarafta her yön için bir satır, her belge çağrısı gövdeli. */
  const mutlu = (ek: MikroSahnesi = {}): MikroSahnesi => ({
    gelen: olculenListe([olculenFatura(1), olculenFatura(2)]),
    pdfGelen: belge({ list: [{ pdf: PDF_ICERIK }] }),
    pdfFatura: belge(PDF_ICERIK),
    xml: belge({ xml: XML_ICERIK }),
    ...ek,
  });
  const mutluSql = (): SqlSahnesi => ({
    esleme: tamam([
      { belgeNo: belgeNoOrnek(1), tip: 1, uuid: `{${ALIS_UUID}}` },
      { belgeNo: belgeNoOrnek(1), tip: 0, uuid: null },
    ]),
    satis: tamam([SATIS_SATIRI]),
    alis: tamam([ALIS_SATIRI]),
  });
  async function tani(sahne: MikroSahnesi, sql: SqlSahnesi, kolonlar: string[] | (() => Promise<string[]>) = TUM_KOLONLAR, query: Record<string, unknown> = { pdf: '1' }) {
    vi.stubEnv('OPS_SUMMARY_TOKEN', JETON);
    const d = ucKur(sahne);
    vi.mocked(mikroKolonlar).mockImplementation((typeof kolonlar === 'function' ? kolonlar : async () => kolonlar) as unknown as typeof mikroKolonlar);
    sqlKur(sql);
    const res = await d.cagir('GET', '/api/mikro/ebelge-tani', undefined, undefined, { headers: { 'x-ops-token': JETON }, query });
    expect(res.kod).toBe(200);
    return { d, sonuc: (res.govde as { sonuc: Record<string, unknown> }).sonuc };
  }
  const atlandi = (sonuc: Record<string, unknown>): unknown => sonuc.K_pdf_atlandi;

  it('bayraksız, `?pdf=0`, `?pdf=true` ve yalnız `?kimlik=1` çağrısında şema okuması, yeni sorgular ve PDF / XML yöntemleri HİÇ çağrılmaz', async () => {
    for (const query of [{}, { pdf: '0' }, { pdf: 'true' }, { kimlik: '1' }]) {
      vi.mocked(mikroPost).mockReset(); vi.mocked(mikroKolonlar).mockClear(); vi.mocked(mikroSql).mockClear();
      const { d, sonuc } = await tani(mutlu(), mutluSql(), TUM_KOLONLAR, query);
      expect(belgeCagrilari(), JSON.stringify(query)).toEqual([]);
      expect(mikroKolonlar, JSON.stringify(query)).not.toHaveBeenCalled();
      expect(mikroSql, JSON.stringify(query)).not.toHaveBeenCalled();
      expect(Object.keys(sonuc).filter(k => /^K_(pdf|xml|esleme|kimlik)_/.test(k)), JSON.stringify(query)).toEqual([]);
      expect(d.yazilan).toEqual([]);
    }
  });

  it('mutlu yol: anahtar sırası adım sırası, `K_pdf_atlandi` yok; her belge anahtarı TAM on alan', async () => {
    const { sonuc } = await tani(mutlu(), mutluSql());
    expect(Object.keys(sonuc)).toEqual([...ESKI_ANAHTARLAR, 'K_esleme_kutu', 'K_kimlik_satis', 'K_kimlik_alis', ...SATIR_SIRASI]);
    for (const a of SATIR_SIRASI) expect(Object.keys(sonuc[a] as object).sort(), a).toEqual(ON);
    expect(sonuc.K_pdf_satis).toEqual({ httpOk: true, httpDurum: 200, isError: false, hata: null, sekil: 'nesne{IsError: mantıksal, Data: dizgi(' + PDF_ICERIK.length + ')}',
      govdeVar: true, enUzunDizgi: PDF_ICERIK.length, icerikGibi: true, icerikSinifi: 'pdf-base64', metinler: [] });
    expect((sonuc.K_pdf_alis_uuid as { sekil: string }).sekil).toBe(`nesne{IsError: mantıksal, Data: nesne{list: dizi(1)[nesne{pdf: dizgi(${PDF_ICERIK.length})}]}}`);
    expect((sonuc.K_xml_kutu as { govdeVar: boolean }).govdeVar).toBe(true);
  });

  it('belge çağrıları: gövde, sıra ve seçenek; kimlik harf büyüklüğü KORUNUR, süslü parantez soyulur; seçenek sayı, belge ≤ 30000, sorgu ≤ 20000', async () => {
    await tani(mutlu(), mutluSql());
    expect(belgeCagrilari()).toEqual([
      ['FaturaPdfV2', { Fatura_Guid: SATIS_GUID }],
      ['GelenFaturaPdfV2', { UUID: ALIS_UUID }],
      ['FaturaPdfV2', { Fatura_Guid: ALIS_GUID }],
      ['GelenFaturaPdfV2', { UUID: KUTU_GUID }],
      ['EBelgeXMLV2', { EBelge: { EFaturaTipi: 0, EBelgeTipi: 0, UUID: SATIS_UUID } }],
      ['EBelgeXMLV2', { EBelge: { EFaturaTipi: 0, EBelgeTipi: 1, UUID: SATIS_UUID } }],
      ['EBelgeXMLV2', { EBelge: { EFaturaTipi: 1, EBelgeTipi: 0, UUID: ALIS_UUID } }],
      ['EBelgeXMLV2', { EBelge: { EFaturaTipi: 1, EBelgeTipi: 0, UUID: KUTU_GUID } }],
    ]);
    const secenekler = vi.mocked(mikroPost).mock.calls.filter(c => /Pdf|XML/.test(String(c[0]))).map(c => c[3] as { zamanAsimiMs: number });
    expect(secenekler).toHaveLength(8);
    for (const o of secenekler) { expect(typeof o.zamanAsimiMs).toBe('number'); expect(o.zamanAsimiMs).toBeLessThanOrEqual(30000); expect(o.zamanAsimiMs).toBeGreaterThan(0); }
    const sorgular = vi.mocked(mikroSql).mock.calls.map(c => c[1] as { zamanAsimiMs: number });
    expect(sorgular).toHaveLength(3);
    for (const o of sorgular) { expect(typeof o.zamanAsimiMs).toBe('number'); expect(o.zamanAsimiMs).toBeLessThanOrEqual(20000); expect(o.zamanAsimiMs).toBeGreaterThan(0); }
  });

  it('üç okuma sorgusunun metni: tip 0 / 1, TOP 30, CAST, iptal koşulu, sıralama; eşleme sorgusunda IN listesi ve LTRIM(RTRIM(CAST(', async () => {
    await tani(mutlu(), mutluSql());
    const [esleme, satis, alis] = sqlMetinleri();
    expect(esleme).toContain('LTRIM(RTRIM(CAST(cha.cha_belge_no AS nvarchar(50)))) AS belgeNo');
    expect(esleme).toContain('CAST(cha.cha_uuid AS nvarchar(40)) AS uuid');
    expect(esleme).toContain('ISNULL(cha.cha_iptal, 0) = 0');
    expect(esleme).toContain(`LTRIM(RTRIM(CAST(cha.cha_belge_no AS nvarchar(50)))) IN ('${belgeNoOrnek(1)}', '${belgeNoOrnek(2)}')`);
    for (const [sql, tip] of [[satis, 0], [alis, 1]] as const) {
      expect(sql).toContain('SELECT TOP 30 cha.cha_Guid AS guid');
      expect(sql).toContain('CAST(cha.cha_uuid AS nvarchar(40)) AS uuid, cha.cha_uuid AS uuidHam');
      expect(sql).toContain('cha.cha_ebelge_turu AS belgeTuru');
      expect(sql).toContain('cha.cha_normal_Iade AS iade');
      expect(sql).toContain(`cha.cha_tip = ${tip} AND ISNULL(cha.cha_iptal, 0) = 0`);
      expect(sql).toContain('ORDER BY cha.cha_tarihi DESC, cha.cha_evrakno_sira DESC');
    }
  });

  it('satış ve alış okuma sorgusunda TAM parça: iptal koşulu, kesim günü DIŞLANIR (`<`), ORDER BY; kesim sahte saatten (bugün − 1 gün) hesaplanır; eşleme sorgusunda `cha_tarihi <` YOK', async () => {
    await tani(mutlu(), mutluSql());
    const [esleme, satis, alis] = sqlMetinleri();
    const parca = "ISNULL(cha.cha_iptal, 0) = 0 AND cha.cha_tarihi < '20261207' ORDER BY cha.cha_tarihi DESC, cha.cha_evrakno_sira DESC";
    expect(satis).toContain(`cha.cha_tip = 0 AND ${parca}`);
    expect(alis).toContain(`cha.cha_tip = 1 AND ${parca}`);
    expect(esleme).not.toContain('cha_tarihi <');
  });

  it('kesim hesaplanamazsa (`mikroBugun` bozuk): iki sorguda `cha_tarihi <` YOK, metin eski sabit metin; neden `K_pdf_atlandi` içinde BİR kez; belge çağrıları yine koşar', async () => {
    vi.mocked(mikroBugun).mockReturnValue('bozuk');
    const { sonuc } = await tani(mutlu(), mutluSql());
    const [esleme, satis, alis] = sqlMetinleri();
    expect(esleme).not.toContain('cha_tarihi <');
    expect(satis).not.toContain('cha_tarihi <');
    expect(alis).not.toContain('cha_tarihi <');
    expect(satis).toContain('cha.cha_tip = 0 AND ISNULL(cha.cha_iptal, 0) = 0 ORDER BY cha.cha_tarihi DESC, cha.cha_evrakno_sira DESC');
    expect(alis).toContain('cha.cha_tip = 1 AND ISNULL(cha.cha_iptal, 0) = 0 ORDER BY cha.cha_tarihi DESC, cha.cha_evrakno_sira DESC');
    expect((atlandi(sonuc) as string[]).filter(n => n === 'kesim tarihi hesaplanamadı')).toEqual(['kesim tarihi hesaplanamadı']);
    expect(belgeCagrilari()).toHaveLength(8);
  });

  it('kesim değeri sonda çıktısına girmez (yalnız sorgu metnindedir)', async () => {
    const { sonuc } = await tani(mutlu(), mutluSql());
    expect(JSON.stringify(sonuc)).not.toContain('20261207');
  });

  it('mutlu yolda `icerikSinifi`: PDF gövdeleri `pdf-base64`, düz XML gövdesi `xml-duz`', async () => {
    const { sonuc } = await tani(mutlu(), mutluSql());
    for (const a of ['K_pdf_satis', 'K_pdf_alis_uuid', 'K_pdf_alis_guid', 'K_pdf_kutu']) expect((sonuc[a] as { icerikSinifi: unknown }).icerikSinifi, a).toBe('pdf-base64');
    for (const a of ['K_xml_satis_e0', 'K_xml_satis_e1', 'K_xml_alis', 'K_xml_kutu']) expect((sonuc[a] as { icerikSinifi: unknown }).icerikSinifi, a).toBe('xml-duz');
  });

  it('500 karakterden kısa PDF ön ekli gövde: `govdeVar: false` ama `icerikSinifi: pdf-base64`', async () => {
    const { sonuc } = await tani(mutlu({ pdfFatura: belge('JVBERi0' + 'KISAICERIK'.repeat(5)) }), mutluSql());
    const o = sonuc.K_pdf_satis as { govdeVar: boolean; icerikSinifi: unknown };
    expect([o.govdeVar, o.icerikSinifi]).toEqual([false, 'pdf-base64']);
  });

  it('`K_kimlik_*` TAM alanlar: biçim, uzunluk, parantez, harf; sayılar; yaş (gün); eşleme sayıları kutu satırı bazında (aynı belge numarası iki cari satırında bir kez)', async () => {
    const { sonuc } = await tani(mutlu(), mutluSql());
    const bicim = { uzunluk: 38, parantezli: true, harf: 'büyük' };
    expect(sonuc.K_kimlik_satis).toEqual({ okunan: 1, uuidDolu: 1, secilenSira: 0, secilenUuidli: true, guid: bicim, uuidHam: bicim, uuid: bicim, belgeTuru: 1, iade: 0, yasGun: 7 });
    expect(sonuc.K_kimlik_alis).toEqual({ okunan: 1, uuidDolu: 1, secilenSira: 0, secilenUuidli: true, guid: bicim, uuidHam: bicim, uuid: bicim, belgeTuru: 1, iade: 0, yasGun: 7 });
    expect(sonuc.K_esleme_kutu).toEqual({ kutuSatiri: 2, belgeNoGecerli: 2, defterdeBulunan: 1, uuidDolu: 1, uuidKutuGuidiyleAyni: 0, alisSatiri: 1 });
    expect('K_pdf_atlandi' in sonuc).toBe(false);
  });

  it('eşleme: cari uuid kutunun kendi guid\'ine eşitse (parantez ve harf büyüklüğü yok sayılarak) `uuidKutuGuidiyleAyni` sayılır', async () => {
    const sql = mutluSql();
    sql.esleme = tamam([{ belgeNo: belgeNoOrnek(2), tip: 0, uuid: `{${U(2).toLowerCase()}}` }]);
    const { sonuc } = await tani(mutlu(), sql);
    expect(sonuc.K_esleme_kutu).toEqual({ kutuSatiri: 2, belgeNoGecerli: 2, defterdeBulunan: 1, uuidDolu: 1, uuidKutuGuidiyleAyni: 1, alisSatiri: 0 });
  });

  it('eşleme: belge numarası alanı harf duyarsız bulunur (`EFATURAID`, `efaturaId`)', async () => {
    const adiDegis = (r: Record<string, unknown>, yeni: string): Record<string, unknown> =>
      Object.fromEntries(Object.entries(r).map(([k, v]) => [k === 'eFaturaID' ? yeni : k, v]));
    const kutu = olculenListe([adiDegis(olculenFatura(1), 'EFATURAID'), adiDegis(olculenFatura(2), 'efaturaId')]);
    const { sonuc } = await tani(mutlu({ gelen: kutu }), mutluSql());
    expect(sqlMetinleri()[0]).toContain(`IN ('${belgeNoOrnek(1)}', '${belgeNoOrnek(2)}')`);
    expect(sonuc.K_esleme_kutu).toMatchObject({ kutuSatiri: 2, belgeNoGecerli: 2 });
  });

  it('eşleme: aynı belge numarası iki kutu satırında → sorguya bir kez girer, her kutu satırı ayrı sayılır; `tip` dizgi `\'1\'` de alış sayılır', async () => {
    const kutu = olculenListe([olculenFatura(1), olculenFatura(2, { eFaturaID: belgeNoOrnek(1) })]);
    const sql = mutluSql();
    sql.esleme = tamam([{ belgeNo: belgeNoOrnek(1), tip: '1', uuid: `{${U(2)}}` }]);
    const { sonuc } = await tani(mutlu({ gelen: kutu }), sql);
    expect(sqlMetinleri()[0]).toContain(`IN ('${belgeNoOrnek(1)}')`);
    expect(sonuc.K_esleme_kutu).toEqual({ kutuSatiri: 2, belgeNoGecerli: 2, defterdeBulunan: 2, uuidDolu: 2, uuidKutuGuidiyleAyni: 1, alisSatiri: 2 });
  });

  it('içerik ve kimlik sızıntısı: yalnız `K_(pdf|xml|kimlik|esleme)_` anahtarlarında fikstür gövdesi ve kimlikleri geçmez (Mikro ErrorMessage ve sorgu hata metni dâhil)', async () => {
    const hatali = (id: string): MikroYanit => ({ ok: true, status: 200, data: { result: [{ IsError: true, ErrorMessage: `Kayıt ${id} bulunamadı`, Data: { pdf: PDF_ICERIK } }] } });
    const sahne = mutlu({ pdfGelen: hatali(ALIS_UUID), pdfFatura: hatali(SATIS_GUID), xml: belge({ xml: XML_ICERIK, id: KUTU_GUID }) });
    const sql = mutluSql();
    sql.alis = { rows: [], hata: `Invalid object ${ALIS_GUID} ${ALIS_UUID}` };
    sql.esleme = { rows: [], hata: `Conversion failed ${KUTU_GUID} ${belgeNoOrnek(1)}` };
    const { sonuc } = await tani(sahne, sql);
    const yalniz = Object.fromEntries(Object.entries(sonuc).filter(([k]) => /^K_(pdf|xml|kimlik|esleme)_/.test(k)));
    const metin = JSON.stringify(yalniz).toLowerCase();
    for (const gizli of [SATIS_GUID, SATIS_UUID, ALIS_GUID, ALIS_UUID, KUTU_GUID, belgeNoOrnek(1), 'gizliicerik', 'gizlixml']) expect(metin, gizli).not.toContain(gizli.toLowerCase());
    expect(Object.keys(yalniz).length).toBeGreaterThan(5);
    expect(metin).toContain('alış okuması hatalı: invalid object <kimlik> <kimlik>');
    expect(sonuc.K_esleme_kutu).toEqual({ hata: 'Conversion failed <kimlik> <no>' });
  });

  describe('atlanma nedenleri', () => {
    it('G hatalı: tek kez; kutu anahtarları yok; satış ve alış çağrıları koşar', async () => {
      const { sonuc } = await tani(mutlu({ gelen: mikroReddi(MIKRO_METNI) }), mutluSql());
      expect(atlandi(sonuc)).toEqual(['G hatalı']);
      expect(['K_esleme_kutu' in sonuc, 'K_pdf_kutu' in sonuc, 'K_xml_kutu' in sonuc]).toEqual([false, false, false]);
      expect(['K_pdf_satis' in sonuc, 'K_pdf_alis_uuid' in sonuc, 'K_xml_alis' in sonuc]).toEqual([true, true, true]);
      expect(Object.keys(sonuc).at(-1)).toBe('K_pdf_atlandi');
    });

    it('kutu satırı yok', async () => {
      const { sonuc } = await tani(mutlu({ gelen: olculenListe([]) }), mutluSql());
      expect(atlandi(sonuc)).toEqual(['kutu satırı yok']);
      expect(['K_esleme_kutu' in sonuc, 'K_pdf_kutu' in sonuc, 'K_xml_kutu' in sonuc]).toEqual([false, false, false]);
    });

    it('kutu guid biçimsiz: eşleme yine koşar, kutu belge çağrıları gitmez', async () => {
      const { sonuc } = await tani(mutlu({ gelen: olculenListe([olculenFatura(1, { guid: 'kisa-kimlik' })]) }), mutluSql());
      expect(atlandi(sonuc)).toEqual(['kutu guid biçimsiz']);
      expect('K_esleme_kutu' in sonuc).toBe(true);
      expect(['K_pdf_kutu' in sonuc, 'K_xml_kutu' in sonuc]).toEqual([false, false]);
    });

    it('geçersiz belge numarası sorguya girmez; hiçbiri geçerli değilse eşleme sorgusu hiç gitmez', async () => {
      const karisik = olculenListe([olculenFatura(1), olculenFatura(2, { eFaturaID: "BAD'ID" }), olculenFatura(3, { eFaturaID: 42 })]);
      await tani(mutlu({ gelen: karisik }), mutluSql());
      const esleme = sqlMetinleri()[0];
      expect(esleme).toContain(`IN ('${belgeNoOrnek(1)}')`);
      expect(esleme).not.toContain('BAD');
      vi.mocked(mikroSql).mockClear();
      const { sonuc } = await tani(mutlu({ gelen: olculenListe([olculenFatura(1, { eFaturaID: 'KISA' })]) }), mutluSql());
      expect(sqlMetinleri().filter(s => /\bIN \(/.test(s))).toEqual([]);
      expect(atlandi(sonuc)).toEqual(['kutuda geçerli belge numarası yok']);
      expect('K_esleme_kutu' in sonuc).toBe(false);
    });

    it('şema okunamadı: tek neden; hiç sorgu gitmez; kutu çağrıları yine koşar', async () => {
      const { sonuc } = await tani(mutlu(), mutluSql(), []);
      expect(atlandi(sonuc)).toEqual(['şema okunamadı']);
      expect(sqlMetinleri()).toEqual([]);
      expect(belgeCagrilari().map(c => c[0])).toEqual(['GelenFaturaPdfV2', 'EBelgeXMLV2']);
      expect(['K_pdf_kutu' in sonuc, 'K_xml_kutu' in sonuc, 'K_pdf_satis' in sonuc, 'K_esleme_kutu' in sonuc]).toEqual([true, true, false, false]);
    });

    it('şema okuması ASILI kalırsa zamanlayıcı yarışı kazanır: `şema okunamadı`, kutu çağrıları yine koşar, sayaç geride kalmaz', async () => {
      vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'], now: SIMDI });
      const istek = tani(mutlu(), mutluSql(), () => new Promise<string[]>(() => { /* hiç çözülmez */ }));
      await vi.advanceTimersByTimeAsync(20_000);
      const { sonuc } = await istek;
      expect(atlandi(sonuc)).toEqual(['şema okunamadı']);
      expect(sqlMetinleri()).toEqual([]);
      expect(belgeCagrilari().map(c => c[0])).toEqual(['GelenFaturaPdfV2', 'EBelgeXMLV2']);
      expect(vi.getTimerCount()).toBe(0);
    });

    it('şema zamanında gelirse yarış sayacı temizlenir (geride zamanlayıcı kalmaz)', async () => {
      vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'], now: SIMDI });
      const { sonuc } = await tani(mutlu(), mutluSql());
      expect('K_pdf_atlandi' in sonuc).toBe(false);
      expect(vi.getTimerCount()).toBe(0);
    });

    it('sıfır GUID kimlik sayılmaz (kutu, satış, alış): neden «biçimsiz», belge çağrısı gitmez', async () => {
      const SIFIR = '00000000-0000-0000-0000-000000000000';
      const sql = mutluSql();
      sql.satis = tamam([cariSatiri(SIFIR, SATIS_UUID)]);
      sql.alis = tamam([cariSatiri(SIFIR, ALIS_UUID)]);
      const { sonuc } = await tani(mutlu({ gelen: olculenListe([olculenFatura(1, { guid: SIFIR })]) }), sql);
      expect(atlandi(sonuc)).toEqual(['satış kimliği biçimsiz', 'alış kimliği biçimsiz', 'kutu guid biçimsiz']);
      expect(belgeCagrilari()).toEqual([]);
    });

    it('`cha_Guid` kolonu yok: satış / alış okuması ve onlara bağlı çağrılar atlanır; eşleme ve kutu koşar', async () => {
      const { sonuc } = await tani(mutlu(), mutluSql(), TUM_KOLONLAR.filter(k => k !== 'cha_Guid'));
      expect(atlandi(sonuc)).toEqual(['cha_Guid kolonu yok']);
      expect(['K_kimlik_satis' in sonuc, 'K_kimlik_alis' in sonuc, 'K_pdf_satis' in sonuc, 'K_esleme_kutu' in sonuc, 'K_pdf_kutu' in sonuc]).toEqual([false, false, false, true, true]);
    });

    it('`cha_uuid` kolonu yok: eşleme ve uuid isteyen çağrılar atlanır, guid çağrıları koşar; sorguda uuid yok; «uuid dolu satır yok» eklenmez', async () => {
      const sql = mutluSql();
      sql.satis = tamam([cariSatiri(SATIS_GUID, null)]);          // sorguda uuid kolonu olmadığı için sahte satırda da uuid yok
      sql.alis = tamam([cariSatiri(ALIS_GUID, null)]);
      const { sonuc } = await tani(mutlu(), sql, TUM_KOLONLAR.filter(k => k !== 'cha_uuid'));
      expect(atlandi(sonuc)).toEqual(['cha_uuid kolonu yok']);
      expect(sqlMetinleri().every(s => !/uuid/i.test(s))).toBe(true);
      expect(['K_esleme_kutu' in sonuc, 'K_pdf_satis' in sonuc, 'K_pdf_alis_guid' in sonuc, 'K_pdf_alis_uuid' in sonuc, 'K_xml_satis_e0' in sonuc, 'K_xml_alis' in sonuc, 'K_pdf_kutu' in sonuc, 'K_xml_kutu' in sonuc])
        .toEqual([false, true, true, false, false, false, true, true]);
    });

    it('`cha_belge_no` kolonu yok: yalnız eşleme atlanır', async () => {
      const { sonuc } = await tani(mutlu(), mutluSql(), TUM_KOLONLAR.filter(k => k !== 'cha_belge_no'));
      expect(atlandi(sonuc)).toEqual(['cha_belge_no kolonu yok']);
      expect(['K_esleme_kutu' in sonuc, 'K_pdf_satis' in sonuc, 'K_xml_kutu' in sonuc]).toEqual([false, true, true]);
    });

    it('okuma hatalı (`hata` dolu; `K_kimlik_*` yok) ile fatura yok (`hata` boş, satır yok; `K_kimlik_*` `okunan: 0`) AYRI nedenlerdir', async () => {
      const a = await tani(mutlu(), { ...mutluSql(), satis: { rows: [], hata: `Mikro reddi ${SATIS_GUID}` } });
      expect(atlandi(a.sonuc)).toEqual(['satış okuması hatalı: Mikro reddi <kimlik>']);
      expect('K_kimlik_satis' in a.sonuc).toBe(false);
      expect('K_kimlik_alis' in a.sonuc).toBe(true);
      const b = await tani(mutlu(), { ...mutluSql(), alis: tamam([]) });
      expect(atlandi(b.sonuc)).toEqual(['alış faturası yok']);
      expect(b.sonuc.K_kimlik_alis).toEqual({ okunan: 0, uuidDolu: 0, secilenSira: null, secilenUuidli: null, guid: null, uuidHam: null, uuid: null, belgeTuru: null, iade: null, yasGun: null });
    });

    it('sorgu FIRLATIRSA okuma hatası sayılır ve öteki sonuçlar döner', async () => {
      const sql = mutluSql();
      sql.satis = () => { throw new Error('zaman aşımı'); };
      const { sonuc } = await tani(mutlu(), sql);
      expect(atlandi(sonuc)).toEqual(['satış okuması hatalı: Error: zaman aşımı']);
      expect(['K_kimlik_satis' in sonuc, 'K_kimlik_alis' in sonuc, 'K_esleme_kutu' in sonuc, 'K_pdf_alis_uuid' in sonuc, 'K_pdf_kutu' in sonuc]).toEqual([false, true, true, true, true]);
      expect('K_pdf_hata' in sonuc).toBe(false);
    });

    it('uuid dolu satır yokken guid çağrıları koşar, uuid çağrıları atlanır; seçim uuid\'li ilk satırdır', async () => {
      const sql = mutluSql();
      sql.satis = tamam([cariSatiri(SATIS_GUID, null)]);
      const a = await tani(mutlu(), sql);
      expect(atlandi(a.sonuc)).toEqual(['satışta uuid dolu satır yok']);
      expect(a.sonuc.K_kimlik_satis).toMatchObject({ okunan: 1, uuidDolu: 0, secilenSira: 0, secilenUuidli: false, uuid: null });
      expect(belgeCagrilari().filter(c => c[0] === 'FaturaPdfV2')[0][1]).toEqual({ Fatura_Guid: SATIS_GUID });
      expect(belgeCagrilari().filter(c => c[0] === 'EBelgeXMLV2' && (c[1].EBelge as { EFaturaTipi: number }).EFaturaTipi === 0)).toEqual([]);
      vi.mocked(mikroPost).mockClear();
      const sql2 = mutluSql();
      sql2.alis = tamam([cariSatiri(U(7), null), ALIS_SATIRI]);
      const b = await tani(mutlu(), sql2);
      expect(b.sonuc.K_kimlik_alis).toMatchObject({ okunan: 2, uuidDolu: 1, secilenSira: 1, secilenUuidli: true });
      expect(belgeCagrilari()[1]).toEqual(['GelenFaturaPdfV2', { UUID: ALIS_UUID }]);
      expect(atlandi(b.sonuc)).toBeUndefined();
    });

    it('kimlik biçimsiz: seçim yok; biçim alanları null', async () => {
      const sql = mutluSql();
      sql.satis = tamam([cariSatiri('kisa-kimlik', SATIS_UUID, { tarih: 'bozuk' })]);
      const { sonuc } = await tani(mutlu(), sql);
      expect(atlandi(sonuc)).toEqual(['satış kimliği biçimsiz']);
      expect(sonuc.K_kimlik_satis).toEqual({ okunan: 1, uuidDolu: 1, secilenSira: null, secilenUuidli: null, guid: null, uuidHam: null, uuid: null, belgeTuru: null, iade: null, yasGun: null });
      expect('K_pdf_satis' in sonuc).toBe(false);
    });

    it('`belgeTuru` / `iade` sayı ya da 1–3 haneli rakam dizgisi; başkası null', async () => {
      const sql = mutluSql();
      sql.satis = tamam([cariSatiri(SATIS_GUID, SATIS_UUID, { belgeTuru: '12', iade: 'x', tarih: '2026-12-08 10:00:00' })]);
      sql.alis = tamam([cariSatiri(ALIS_GUID, ALIS_UUID, { belgeTuru: 3, iade: '1234', tarih: '2027-01-01' })]);
      const { sonuc } = await tani(mutlu(), sql);
      expect(sonuc.K_kimlik_satis).toMatchObject({ belgeTuru: 12, iade: null, yasGun: 0 });
      expect(sonuc.K_kimlik_alis).toMatchObject({ belgeTuru: 3, iade: null, yasGun: null });
    });
  });

  describe('süre bütçesi (istek başından 80 sn)', () => {
    it('bütçe dolunca yeni çağrı yapılmaz; her anahtar için neden yazılır', async () => {
      const sql = mutluSql();
      sql.alis = () => { vi.setSystemTime(Date.now() + 75_000); return tamam([ALIS_SATIRI]); };
      const { sonuc } = await tani(mutlu(), sql);
      expect(atlandi(sonuc)).toEqual(SATIR_SIRASI.map(a => `${a}: süre bütçesi doldu`));
      expect(belgeCagrilari()).toEqual([]);
      expect(SATIR_SIRASI.some(a => a in sonuc)).toBe(false);
    });

    it('belge çağrısının seçeneği kalan sürenin yarısıyla sınırlanır (kalan 50 sn → 25 sn)', async () => {
      const sql = mutluSql();
      sql.alis = () => { vi.setSystemTime(Date.now() + 30_000); return tamam([ALIS_SATIRI]); };
      await tani(mutlu(), sql);
      const secenekler = vi.mocked(mikroPost).mock.calls.filter(c => /Pdf|XML/.test(String(c[0]))).map(c => (c[3] as { zamanAsimiMs: number }).zamanAsimiMs);
      expect(secenekler).toHaveLength(8);
      expect(secenekler.every(ms => ms === 25_000)).toBe(true);
    });

    it('bütçe sonda başlamadan dolmuşsa şema OKUNMAZ: neden `şema: süre bütçesi doldu` («şema okunamadı» DEĞİL); sorgu gitmez', async () => {
      const kutu = olculenListe([olculenFatura(1), olculenFatura(2)]);
      const { sonuc } = await tani(mutlu({ gelen: (_g, n) => { if (n === 0) vi.setSystemTime(Date.now() + 75_000); return kutu; } }), mutluSql());
      expect(atlandi(sonuc)).toEqual(['şema: süre bütçesi doldu', 'K_pdf_kutu: süre bütçesi doldu', 'K_xml_kutu: süre bütçesi doldu']);
      expect(vi.mocked(mikroKolonlar)).not.toHaveBeenCalled();
      expect(sqlMetinleri()).toEqual([]);
      expect(belgeCagrilari()).toEqual([]);
    });

    it('sorgu bütçesi dolmuşken okuma yapılmaz: neden `<anahtar>: süre bütçesi doldu`', async () => {
      const sql = mutluSql();
      sql.esleme = () => { vi.setSystemTime(Date.now() + 75_000); return tamam([]); };
      const { sonuc } = await tani(mutlu(), sql);
      expect(atlandi(sonuc)).toEqual(expect.arrayContaining(['K_kimlik_satis: süre bütçesi doldu', 'K_kimlik_alis: süre bütçesi doldu']));
      expect(sqlMetinleri()).toHaveLength(1);
    });
  });

  it('belge çağrısı fırlatırsa on alanlı istisna nesnesi yazılır (kalan çağrılar sürer)', async () => {
    const { sonuc } = await tani(mutlu({ pdfFatura: () => { throw new Error('ağ koptu'); } }), mutluSql());
    const istisna = { httpOk: false, httpDurum: 0, isError: null, hata: 'Error: ağ koptu', sekil: 'yok', govdeVar: false, enUzunDizgi: null, icerikGibi: null, icerikSinifi: null, metinler: [] };
    expect([sonuc.K_pdf_satis, sonuc.K_pdf_alis_guid]).toEqual([istisna, istisna]);
    expect((sonuc.K_pdf_alis_uuid as { govdeVar: boolean }).govdeVar).toBe(true);
  });

  it('sonda bloğunda beklenmeyen hata → `K_pdf_hata`; A–J sonuçları yine döner', async () => {
    vi.stubEnv('OPS_SUMMARY_TOKEN', JETON);
    const d = ucKur(mutlu());
    vi.mocked(mikroKolonlar).mockImplementation((async () => { throw new Error(`şema patladı ${SATIS_GUID}`); }) as unknown as typeof mikroKolonlar);
    sqlKur(mutluSql());
    const res = await d.cagir('GET', '/api/mikro/ebelge-tani', undefined, undefined, { headers: { 'x-ops-token': JETON }, query: { pdf: '1' } });
    expect(res.kod).toBe(200);
    const sonuc = (res.govde as { sonuc: Record<string, unknown> }).sonuc;
    expect(sonuc.K_pdf_hata).toBe('Error: şema patladı <kimlik>');
    expect(Object.keys(sonuc).slice(0, 7)).toEqual(ESKI_ANAHTARLAR);
    expect((sonuc.G_zarf_ici as { ok: boolean }).ok).toBe(true);
  });

  it('`?pdf=1&kimlik=1` birlikte: iki küme de var, sıra korunur (A–J, K_durum_*, sonra sondalar); yazım yok', async () => {
    const { d, sonuc } = await tani(mutlu({ durum: gibYaniti('1300', 'Başarıyla tamamlandı') }), mutluSql(), TUM_KOLONLAR, { pdf: '1', kimlik: '1' });
    expect(Object.keys(sonuc)).toEqual([...ESKI_ANAHTARLAR, 'K_durum_guid', 'K_durum_zarf', 'K_durum_irs_atlandi', 'K_esleme_kutu', 'K_kimlik_satis', 'K_kimlik_alis', ...SATIR_SIRASI]);
    expect(d.yazilan).toEqual([]);
    expect(denetimler(d)).toEqual([]);
  });

  it('`?kimlik=1` davranışı: `K_durum_*` anahtarları yeni anahtarlar olmadan aynen gelir', async () => {
    const { sonuc } = await tani(mutlu({ durum: gibYaniti('1300', 'Başarıyla tamamlandı') }), mutluSql(), TUM_KOLONLAR, { kimlik: '1' });
    expect(Object.keys(sonuc).slice(0, 9)).toEqual([...ESKI_ANAHTARLAR, 'K_durum_guid', 'K_durum_zarf']);
  });
});
