/**
 * mikroRoutes.alisIadesi.test.ts — tedarikçiye kesilen iade faturası (alış iadesi) sipariş SAYILMAZ (kullanıcı kararı 31.12.2026;
 * yüklem lib/alisIadesi). Faturadan-sipariş ondan sipariş türetmez; mevcut MF siparişi silinmeden 'İptal' olur, işaret kalkınca geri döner.
 * Fikstür canlı biçimde: `cha_tip: '0'`, `cha_normal_Iade: '1'`. Veri uydurmadır.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { duzenekKur, type Duzenek } from './mikroRoutes.testDuzenegi';
import { mikroPost, mikroSql, v17MetoduKullanilabilir } from '../mikroClient.js';

vi.mock('node-cron', () => ({ default: { schedule: vi.fn() } }));
vi.mock('../pgShim.js', () => ({ pgServerTimestamp: () => 'TS' }));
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
    mikroVergiOranlari: vi.fn(async () => ({})),
    vergiOraniCoz: vi.fn(() => null),
    v17MetoduKullanilabilir: vi.fn(async () => true),
    mikroSql: vi.fn(async () => ({ rows: [] as Record<string, unknown>[], hata: null })),
    mikroKolonlar: vi.fn(async () => [] as string[]),
  };
});

type Satir = Record<string, unknown>;
const YOL = '/api/mikro/import/faturadan-siparis';
const fatura = (sira: number, o: Satir = {}) => ({
  id: `G${sira}`, cha_tip: '0', cha_normal_Iade: '0', cha_evrakno_seri: '', cha_evrakno_sira: sira,
  cha_tarihi: '2026-08-01T00:00:00', cha_meblag: 1200, cha_kod: '120 01', ...o,
});
const iade = (sira: number, o: Satir = {}) => fatura(sira, { cha_normal_Iade: '1', ...o });
const MF = (sira: number, p: Satir = {}) => ({ id: `mikrofat__A__-${sira}`, source: 'mikro-fatura', orderNumber: `MF-${sira}`,
  status: 'Shipped', faturali: true, mikroFaturaNo: String(sira), mikroEvrak: { seri: '', sira: String(sira) }, lineItems: [{ kalemSurumu: 2 }], ...p });
const IPTALLI = { status: 'Cancelled', iptalKaynagi: 'mikro', iptalOncekiDurum: 'Shipped', iptalNedeni: 'alisIadesi' };
const IADE_NOTU = "1 MF siparişi tedarikçiye kesilen iade faturası olduğu için 'İptal' yapıldı";

let d: Duzenek;
const kur = (faturalar: Satir[], mevcut: Satir[], iptaller: Satir[] = []) => {
  vi.mocked(d.C.loadCompanyDocs).mockImplementation((async (coll: string) =>
    coll === 'mikroFaturalar' ? faturalar : coll === 'mikroIptalFaturalar' ? iptaller : coll === 'orders' ? mevcut : []) as typeof d.C.loadCompanyDocs);
};
const kos = async () => {
  const res = await d.cagir('POST', YOL);
  return { res, govde: res.govde as Satir & { note?: string | null }, not: String((res.govde as { note?: string | null }).note ?? '') };
};
const yazimlar = (sira: number) => d.koleksiyon('orders').filter(y => y.ref.id === `mikrofat__A__-${sira}`);

beforeEach(() => {
  d = duzenekKur();
  vi.mocked(v17MetoduKullanilabilir).mockResolvedValue(true);
  vi.mocked(mikroPost).mockReset();
  vi.mocked(mikroSql).mockClear();
});

describe('faturadan-siparis — alış iadesi faturası', () => {
  it('iadeli başlıktan MF DOĞMAZ; toplam ve değişmez yalnız satış faturasını sayar; yanıt anahtarları aynı', async () => {
    kur([fatura(321), iade(400)], []);
    const { govde } = await kos();
    expect(d.koleksiyon('orders').map(y => y.ref.id)).toEqual(['mikrofat__A__-321']);
    expect(govde).toMatchObject({ created: 1, skipped: 0, total: 1, iptalEdilen: 0 });
    expect(Object.keys(govde).sort()).toEqual(['bosDoldurulan', 'created', 'duration', 'iptalBelirsiz', 'iptalEdilen', 'iptalGeriAlinan',
      'kalemAzalan', 'kalemOrnek', 'kalemYenilenecek', 'kalemYenilenen', 'kaynaksizBekleyen', 'note', 'onarilan', 'skipped', 'success', 'total',
      'yenileMiktarsiz', 'yenileTutarsiz']);
  });

  it("mevcut MF 'Cancelled' olur, önceki durum ve iptalNedeni yazılır; not iadeyi ayrı söyler; ikinci koşu YAZMAZ", async () => {
    kur([fatura(321), iade(400)], [MF(321), MF(400)]);
    const { govde, not } = await kos();
    expect(yazimlar(400)).toHaveLength(1);
    expect(yazimlar(400)[0]).toMatchObject({ op: 'update', data: { ...IPTALLI, mikroIptalGoruldu: 'TS' } });
    expect(govde).toMatchObject({ iptalEdilen: 1, iptalGeriAlinan: 0, iptalBelirsiz: 0 });
    expect(not).toContain(IADE_NOTU);
    expect(not).not.toMatch(/Mikro'da faturası iptal edildiği için|alıcı reddettiği/);
    d.sifirla();
    kur([fatura(321), iade(400)], [MF(321), MF(400, IPTALLI)]);
    const ikinci = await kos();
    expect(yazimlar(400)).toEqual([]);
    expect(ikinci.govde).toMatchObject({ iptalEdilen: 0, iptalGeriAlinan: 0 });
    expect(ikinci.not).not.toMatch(/iade faturası/);
  });

  it('iade işareti kalkınca sipariş önceki durumuna döner ve iptalNedeni AÇIKÇA null', async () => {
    kur([fatura(321), fatura(400)], [MF(321), MF(400, IPTALLI)]);
    const { govde } = await kos();
    expect(yazimlar(400)[0]).toMatchObject({ op: 'update', data: { status: 'Shipped', iptalKaynagi: null, iptalOncekiDurum: null, iptalNedeni: null, mikroIptalGoruldu: null } });
    expect(govde).toMatchObject({ iptalGeriAlinan: 1 });
  });

  it('yalnız iade faturası varken (erken dönüş) da iptal koşar', async () => {
    kur([iade(400)], [MF(400)]);
    const { govde, not } = await kos();
    expect(govde).toMatchObject({ created: 0, total: 0 });
    expect(yazimlar(400)[0]).toMatchObject({ data: IPTALLI });
    expect(not).toContain(IADE_NOTU);
  });

  it('aynı numarada iade + normal satış başlığı → dokunulmaz, belirsiz 1 ve not kalıcılığını söyler', async () => {
    kur([fatura(321), iade(400), fatura(400, { id: 'G400b' })], [MF(321), MF(400)]);
    const { govde, not } = await kos();
    expect(yazimlar(400)).toEqual([]);
    expect(govde).toMatchObject({ iptalEdilen: 0, iptalBelirsiz: 1 });
    expect(not).toContain('1 evrak numarasında hem geçerli hem iptal/reddedilmiş/iade başlık var — sipariş durumuna DOKUNULMADI');
    expect(not).toContain('; aynı numarada iade ve satış başlığı varsa bu not kalıcıdır)');
  });

  it('aynı numaradaki iki başlığın ikisi de iade → tek iptal, belirsiz 0', async () => {
    kur([fatura(321), iade(400), iade(400, { id: 'G400b' })], [MF(321), MF(400)]);
    const { govde, not } = await kos();
    expect(yazimlar(400)).toHaveLength(1);
    expect(govde).toMatchObject({ iptalEdilen: 1, iptalBelirsiz: 0 });
    expect(not).toContain(IADE_NOTU);
  });

  it('iade başlığının KENDİSİ reddedilmiş → yalnız red sayılır, iptalNedeni null', async () => {
    kur([fatura(321), iade(400, { gibRed: true })], [MF(321), MF(400)]);
    const { govde, not } = await kos();
    expect(yazimlar(400)[0]).toMatchObject({ data: { status: 'Cancelled', iptalNedeni: null } });
    expect(govde).toMatchObject({ iptalEdilen: 1 });
    expect(not).toContain('1 MF siparişi faturasını alıcı reddettiği (GİB 2002)');
    expect(not).not.toMatch(/iade faturası|Mikro'da faturası iptal edildiği için/);
  });

  it('aynı numarada geçerli iade başlığı + ayrı reddedilmiş başlık → iptal, red sayacı, iptalNedeni alisIadesi', async () => {
    kur([fatura(321), iade(400), fatura(400, { id: 'G400b', gibRed: true })], [MF(321), MF(400)]);
    const { govde, not } = await kos();
    expect(yazimlar(400)[0]).toMatchObject({ data: IPTALLI });
    expect(govde).toMatchObject({ iptalEdilen: 1, iptalBelirsiz: 0 });
    expect(not).toContain('1 MF siparişi faturasını alıcı reddettiği (GİB 2002)');
    expect(not).not.toMatch(/iade faturası|Mikro'da faturası iptal edildiği için/);
  });

  it('aynı numara hem Mikro iptal listesinde hem geçerli iade → Mikro iptali olarak sayılır (bir kez), iptalNedeni alisIadesi', async () => {
    kur([fatura(321), iade(400)], [MF(321), MF(400)], [{ cha_tip: '0', cha_evrakno_seri: '', cha_evrakno_sira: 400 }]);
    const { govde, not } = await kos();
    expect(yazimlar(400)[0]).toMatchObject({ data: IPTALLI });
    expect(govde).toMatchObject({ iptalEdilen: 1 });
    expect(not).toContain("1 MF siparişi Mikro'da faturası iptal edildiği için 'İptal' yapıldı");
    expect(not).not.toMatch(/iade faturası olduğu için/);
  });

  it('iade iptalliyken fatura Mikro iptal listesine geçer → YALNIZ iptalNedeni null olur; iptal / geri alma sayılmaz', async () => {
    kur([fatura(321)], [MF(321), MF(400, IPTALLI)], [{ cha_tip: '0', cha_evrakno_seri: '', cha_evrakno_sira: 400 }]);
    const { govde, not } = await kos();
    expect(yazimlar(400)).toHaveLength(1);
    expect(yazimlar(400)[0].data).toEqual({ iptalNedeni: null });
    expect(govde).toMatchObject({ iptalEdilen: 0, iptalGeriAlinan: 0 });
    expect(not).not.toMatch(/'İptal' yapıldı|geri alındı/);
  });

  it("neden alanı hiç olmayan eski Mikro iptaline yazım YOK (undefined ile null aynı)", async () => {
    kur([fatura(321)], [MF(321), MF(400, { status: 'Cancelled', iptalKaynagi: 'mikro', iptalOncekiDurum: 'Shipped' })],
      [{ cha_tip: '0', cha_evrakno_seri: '', cha_evrakno_sira: 400 }]);
    await kos();
    expect(yazimlar(400)).toEqual([]);
  });

  it('kaynaksız işaretli iade siparişi iptal olur; kaynaksız SAYILMAZ (işaretin kalkması için kaynak GÖRÜLÜR)', async () => {
    const sorgular: Array<{ sql: string; params: unknown[] }> = [];
    d.pgAyarla(async (sql: string, params?: unknown[]) => { sorgular.push({ sql, params: params ?? [] }); return { rows: [] }; });
    kur([fatura(321), iade(400)], [MF(321), MF(400, { mfKaynaksiz: true })]);
    const { govde, not } = await kos();
    expect(yazimlar(400)[0]).toMatchObject({ data: IPTALLI });
    expect(govde).toMatchObject({ iptalEdilen: 1 });
    expect(not).not.toMatch(/kaynağı Mikro fatura listesinde yok/);
    const isaret = sorgular.filter(s => s.sql.includes('mfKaynaksiz') && /^\s*(UPDATE|WITH)/i.test(s.sql));
    // Tek işaret yazımı KALDIRMA (`- 'mfKaynaksiz'`); koyma (`mfKaynaksizGoruldu` yazan) yok.
    expect(isaret.map(s => JSON.stringify(s.params)).join()).toContain('mikrofat__A__-400');
    expect(isaret.filter(s => s.sql.includes('jsonb_build_object'))).toEqual([]);
  });
});

describe('faturadan-siparis — iade faturası Mikro\'dan SİLİNMİŞ', () => {
  const isaretlenenler = async (siparis: Satir) => {
    const sorgular: Array<{ sql: string; params: unknown[] }> = [];
    d.pgAyarla(async (sql: string, params?: unknown[]) => { sorgular.push({ sql, params: params ?? [] }); return { rows: [] }; });
    kur([fatura(321)], [MF(321), MF(400, siparis)]);
    const { not } = await kos();
    expect(yazimlar(400)).toEqual([]);
    return { not, koyma: sorgular.filter(s => s.sql.includes('jsonb_build_object') && s.sql.includes('mfKaynaksiz')).map(s => s.params[0]) };
  };
  it('iade yüzünden iptal olan sipariş kaynaksız işaretlenir (KDV önerisinde kalmasın)', async () => {
    const { not, koyma } = await isaretlenenler(IPTALLI);
    expect(koyma).toEqual([['mikrofat__A__-400']]);
    expect(not).toMatch(/kaynağı Mikro fatura listesinde yok/);
  });
  it('önceden de iptal olan ya da başka nedenle iptal sipariş işaretlenmez, not düşmez', async () => {
    for (const s of [{ ...IPTALLI, iptalOncekiDurum: 'Cancelled' }, { ...IPTALLI, iptalNedeni: null }]) {
      const { not, koyma } = await isaretlenenler(s);
      expect(koyma).toEqual([]);
      expect(not).not.toMatch(/kaynağı Mikro fatura listesinde yok/);
    }
  });
});

describe('gib-durum yolu — reddedilmiş bir fatura + iadeli MF', () => {
  it('GİB taraması eşlemesi iade siparişini de iptal eder ve not o satırda görünür', async () => {
    kur([fatura(389, { gibRed: true, gibDurum: { belgeKodu: '2002' } }), iade(400)], [MF(389), MF(400)]);
    const res = await d.cagir('POST', '/api/mikro/import/gib-durum');
    expect(yazimlar(400)[0]).toMatchObject({ data: IPTALLI });
    const not = String((res.govde as { note?: string }).note);
    expect(not).toContain(IADE_NOTU);
    expect(not).toContain('1 MF siparişi faturasını alıcı reddettiği (GİB 2002)');
    expect(mikroPost).not.toHaveBeenCalled();
  });
});
