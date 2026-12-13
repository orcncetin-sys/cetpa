// @vitest-environment node
/**
 * mikroRoutes.isKosulari.test.ts — YY-1.2 K3 / K4: gece 03:20 bloğu ve aylık tam senkron sonuçlarını koşturucuya TAŞIR (her koşu
 * `isKosulari`'na bir satır bırakır; erken dönüşler artık iz bırakır) + GİB taraması gece çağrısında hedef kiracının denetimine yazar.
 *
 * SAHTE OLANLAR (yalnız süreç dışına çıkanlar): `mikroPost` / `mikroSql` (Mikro'ya istek YOK), `node-cron` (işler `zamanla`
 * kaydından yakalanıp elle koşturulur). Koşturucu GERÇEK; kayıt yazımı sahte havuza düşer ve belge olarak toplanır.
 * Düzenek: mikroRoutes.ebelgeGece.test.ts ile aynı kalıp.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import cron from 'node-cron';
import { duzenekKur, type Duzenek } from './mikroRoutes.testDuzenegi';
import { getMikroCreds, mikroPost, mikroSql, v17MetoduKullanilabilir } from '../mikroClient.js';
import { initIsKosturucu, isKosturucuTestSifirla } from '../isKosturucu.js';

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
    mikroSql: vi.fn(async () => ({ rows: [] as Record<string, unknown>[], hata: null as string | null })),
    mikroKolonlar: vi.fn(async () => [] as string[]),
    mikroVergiOranlari: vi.fn(async () => new Map<number, number>()),
    vergiOraniCoz: vi.fn(() => null),
    v17MetoduKullanilabilir: vi.fn(async () => false),
  };
});

type MikroYanit = { ok: boolean; status: number; data: unknown };
const BOS: MikroYanit = { ok: true, status: 200, data: { result: [{ Data: [] }] } };
const GECE = '20 3 * * *';
const AYLIK = '0 2 1 * *';

const kayitlar: Array<Record<string, unknown>> = [];
const bitenKayit = (): Record<string, unknown> | undefined => {
  const biten = kayitlar.filter(k => k.sonuc !== 'kosuyor');
  return biten[biten.length - 1];
};

function isiKur(ifade: string, secenek: { ortamKiracisi?: string; hazirla?: (d: Duzenek) => void } = {}): { d: Duzenek; kostur: () => Promise<void> } {
  vi.stubEnv('MIKRO_CRON_SYNC', 'true');
  vi.stubEnv('MIKRO_CRON_COMPANY_ID', secenek.ortamKiracisi ?? 'A');
  vi.mocked(cron.schedule).mockClear();
  const d = duzenekKur();
  secenek.hazirla?.(d);
  const kayit = vi.mocked(cron.schedule).mock.calls.find(c => c[0] === ifade);
  if (!kayit) throw new Error(`${ifade} işi kayıtlı değil`);
  return { d, kostur: () => (kayit[1] as () => Promise<void>)() };
}

beforeEach(() => {
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  isKosturucuTestSifirla();
  kayitlar.length = 0;
  initIsKosturucu({ getPgPool: () => ({ query: async (_s: string, p?: unknown[]) => { kayitlar.push(JSON.parse(String(p?.[2]))); return { rows: [] }; } }) });
  vi.mocked(mikroPost).mockReset().mockResolvedValue(BOS);
  vi.mocked(mikroSql).mockReset().mockResolvedValue({ rows: [], hata: null });
  vi.mocked(getMikroCreds).mockReset().mockResolvedValue({ firmaKodu: 'F' } as never);
  vi.mocked(v17MetoduKullanilabilir).mockReset().mockResolvedValue(false);
});
afterEach(() => { isKosturucuTestSifirla(); vi.unstubAllEnvs(); vi.restoreAllMocks(); });

describe('YY-1.2 K3 · gece 03:20: gövdenin tamamı koşturucuda', () => {
  it('hedef kiracı belirsiz (iki gerçek kiracı, ortam kiracısı yok): atlandi + kiraci-belirsiz (bugün HİÇ iz yok)', async () => {
    const { kostur } = isiKur(GECE, { ortamKiracisi: '', hazirla: d => d.snapAyarla('users', { u1: { role: 'Admin' }, u2: { role: 'Admin' } }) });
    await kostur();
    expect(bitenKayit()).toMatchObject({ is: 'gece-mikro', sonuc: 'atlandi', neden: 'kiraci-belirsiz' });
    expect(mikroPost).not.toHaveBeenCalled();
  });

  it('Mikro kimliği yok: atlandi + mikro-kimligi-yok', async () => {
    vi.mocked(getMikroCreds).mockResolvedValue(null as never);
    const { kostur } = isiKur(GECE);
    await kostur();
    expect(bitenKayit()).toMatchObject({ sonuc: 'atlandi', neden: 'mikro-kimligi-yok', kiraci: 'A' });
    expect(mikroPost).not.toHaveBeenCalled();
  });

  it('gövde fırlatırsa: hata + istisna:<sınıf>; ham ileti kayıtta YOK', async () => {
    vi.mocked(getMikroCreds).mockRejectedValue(new RangeError('Zeynep Yıldız 12.345,67 TL'));
    const { kostur } = isiKur(GECE);
    await kostur();
    expect(bitenKayit()).toMatchObject({ sonuc: 'hata', neden: 'istisna:RangeError' });
    expect(JSON.stringify(kayitlar)).not.toMatch(/Zeynep|12\.345/);
  });

  it('adımların çoğu çalışır, yalnız bazıları düşer: tamam + {adim, dusen}; kayıt hedef kiracıyla', async () => {
    const { kostur } = isiKur(GECE);
    await kostur();
    // Bu düzenekte PG havuzu YOK (banka / kasa geçişi yapılamaz) ve V17 yoklaması geçmez (stok miktarı): iki adım düşer, beşi çalışır.
    expect(bitenKayit()).toMatchObject({ sonuc: 'tamam', kiraci: 'A', ozet: { adim: 7, dusen: 2 } });
    expect(bitenKayit()?.neden).toBeUndefined();
  });

  it('yalnız BİR adım düşer: tamam + dusen: 1', async () => {
    const { kostur } = isiKur(GECE, { hazirla: d => d.pgAyarla(async () => ({ rows: [], rowCount: 0 })) });
    await kostur();
    // PG havuzu varken banka / kasa geçişi koşar; geriye yalnız stok miktarı (V17 yoklaması geçmedi) düşer.
    expect(bitenKayit()).toMatchObject({ sonuc: 'tamam', ozet: { adim: 7, dusen: 1 } });
  });

  it('e-belge adımı canlı yanıt şekliyle (giden e-irsaliye «veri yok», gelenlerde `Data.list`) DÜŞMEZ: yalnız stok miktarı düşer → dusen: 1', async () => {
    // Taban «yalnız BİR adım düşer» ile aynı: PG havuzu ayarlı; stok miktarı adımı bu düzenekte her zaman düşer (V17 yoklaması geçmedi).
    const satir = (n: number, ek: Record<string, unknown>): Record<string, unknown> => ({
      guid: `AAAAAAAA-0000-4000-8000-00000000000${n}`, zarfID: `CCCCCCCC-0000-4000-8000-00000000000${n}`, vergiKimlikNo: `1234500${n}00`, cariUnvan: 'ÖRNEK YAPI A.Ş.', ...ek,
    });
    const liste = (satirlar: Record<string, unknown>[]): MikroYanit => ({ ok: true, status: 200, data: { result: [{ StatusCode: 200, IsError: false, ErrorMessage: '', Data: { list: satirlar } }] } });
    vi.mocked(mikroPost).mockImplementation((async (yontem: string, govde: Record<string, unknown>) => {
      if (yontem === 'GelenFaturalarV2') return liste([satir(1, { eFaturaID: 'TST2026000000001', faturaDurumAciklamasi: 'Fatura oluşturuldu' })]);
      if (yontem === 'EIrsaliyeListesiV2') {
        return govde.EIrsaliyeTipi === 1
          ? liste([satir(2, { eIrsaliyeID: 'TST2026000000002', irsaliyeDurumAciklamasi: 'İrsaliye oluşturuldu' })])
          : { ok: true, status: 200, data: { result: [{ StatusCode: 400, IsError: true, ErrorMessage: 'Listelenecek veri bulunamadı!' }] } };
      }
      return BOS;
    }) as never);
    const { kostur } = isiKur(GECE, { hazirla: d => d.pgAyarla(async () => ({ rows: [], rowCount: 0 })) });
    await kostur();
    expect(bitenKayit()).toMatchObject({ sonuc: 'tamam', ozet: { adim: 7, dusen: 1 } });
  });

  it('hiçbir adım başarılı olmadıysa: hata + adim-hatasi; GİB taraması düştüyse gibDustu: 1', async () => {
    vi.mocked(mikroPost).mockResolvedValue({ ok: false, status: 500, data: null });
    vi.mocked(mikroSql).mockResolvedValue({ rows: [], hata: 'Mikro erişilemiyor' });
    const { kostur } = isiKur(GECE, { hazirla: d => { vi.mocked(d.C.loadCompanyDocs).mockRejectedValue(new Error('okunamadı')); } });
    await kostur();
    expect(bitenKayit()).toMatchObject({ sonuc: 'hata', neden: 'adim-hatasi', ozet: { adim: 7, dusen: 7, gibDustu: 1 } });
  });

  it('adım bazlı günlük satırları DEĞİŞMEDİ: koşturucu syncLog\'a ek satır yazmaz', async () => {
    const { d, kostur } = isiKur(GECE);
    await kostur();
    const islemler = d.syncLog.mock.calls.map(c => String(c[0]));
    expect(islemler).not.toContain('gece-mikro');
    expect(islemler.filter(i => i === 'faturadan-siparis')).toHaveLength(1);
  });
});

describe('YY-1.2 D1-a · gece GİB adımı: istisnasız `basarisiz` DÜŞEN sayılır', () => {
  const GIB_FATURASI = { id: 'G1', cha_tip: '0', cha_ebelge_Islemturu: '1', cha_uuid: 'BBBBBBBB-1111-2222-3333-000000000001', cha_evrakno_seri: '', cha_evrakno_sira: 1, cha_tarihi: '2026-12-01T00:00:00' };
  /** GİB sorgusu fırlatmaz: Mikro HTTP 500 döner → aday var, soruldu 0, hata > 0 (`basarisiz`). `okunacak`: faturalar yalnız GİB taramasının okumasında. */
  const gibAdayli = (d: Duzenek, oteki: 'hata' | 'bos'): void => {
    let ilk = true;
    vi.mocked(d.C.loadCompanyDocs).mockImplementation((async (coll: string) => {
      if (coll === 'mikroFaturalar' && ilk) { ilk = false; return [GIB_FATURASI]; }
      if (oteki === 'hata') throw new Error('okunamadı');
      return [];
    }) as never);
  };

  it('GİB adayları var ve hepsi hata, öteki adımlar da düşmüş: hata + adim-hatasi, gibDustu: 1', async () => {
    vi.mocked(mikroPost).mockResolvedValue({ ok: false, status: 500, data: null });
    vi.mocked(mikroSql).mockResolvedValue({ rows: [], hata: 'Mikro erişilemiyor' });
    const { kostur } = isiKur(GECE, { hazirla: d => gibAdayli(d, 'hata') });
    await kostur();
    expect(bitenKayit()).toMatchObject({ sonuc: 'hata', neden: 'adim-hatasi', ozet: { gibDustu: 1 } });
    const o = bitenKayit()?.ozet as { adim: number; dusen: number };
    expect(o.dusen).toBe(o.adim);
  });

  it('yalnız GİB `basarisiz`, öteki adımlar başarılı: tamam ve dusen 1 artar', async () => {
    const { kostur } = isiKur(GECE, { hazirla: d => { d.pgAyarla(async () => ({ rows: [], rowCount: 0 })); gibAdayli(d, 'bos'); } });
    vi.mocked(mikroPost).mockImplementation((async (yol: string) => (yol === 'EBelgeDurumSorgulamaV2' ? { ok: false, status: 500, data: null } : BOS)) as never);
    await kostur();
    // Taban (yukarıdaki «yalnız BİR adım düşer»): dusen 1 (stok miktarı). GİB düşünce 2.
    expect(bitenKayit()).toMatchObject({ sonuc: 'tamam', ozet: { adim: 7, dusen: 2, gibDustu: 1 } });
  });
});

describe('YY-1.2 K4 · GİB taraması: gece çağrısı hedef kiracının denetimine yazar', () => {
  it('gece çağrısı: EBelgeDurumSorgulamaV2 satırı { denetimKiracisi: hedef kiracı } taşır', async () => {
    const { d, kostur } = isiKur(GECE);
    await kostur();
    const gib = d.syncLog.mock.calls.filter(c => c[0] === 'EBelgeDurumSorgulamaV2');
    expect(gib).toHaveLength(1);
    expect(gib[0].slice(7)).toEqual([{ uid: 'system', email: '' }, undefined, { denetimKiracisi: 'A' }]);
  });
});

describe('YY-1.2 K3 · aylık tam senkron', () => {
  it('hedef kiracı belirsiz → atlandi; Mikro kimliği yok → atlandi', async () => {
    const a = isiKur(AYLIK, { ortamKiracisi: '', hazirla: d => d.snapAyarla('users', { u1: { role: 'Admin' }, u2: { role: 'Admin' } }) });
    await a.kostur();
    expect(bitenKayit()).toMatchObject({ is: 'aylik-tam-senkron', sonuc: 'atlandi', neden: 'kiraci-belirsiz' });
    vi.mocked(getMikroCreds).mockResolvedValue(null as never);
    const b = isiKur(AYLIK);
    await b.kostur();
    expect(bitenKayit()).toMatchObject({ sonuc: 'atlandi', neden: 'mikro-kimligi-yok' });
  });

  it('hepsi çalışır: tamam + { tamam, hata: 0, tavan: 0 }', async () => {
    const { kostur } = isiKur(AYLIK);
    await kostur();
    const ozet = bitenKayit()?.ozet as { tamam: number; hata: number; tavan: number };
    expect(bitenKayit()).toMatchObject({ sonuc: 'tamam', kiraci: 'A' });
    expect(ozet.hata).toBe(0);
    expect(ozet.tavan).toBe(0);
    expect(ozet.tamam).toBeGreaterThan(5);
  });

  it('bir tanım bile düşerse: hata + adim-hatasi ve sayılar özette', async () => {
    let n = 0;
    vi.mocked(mikroSql).mockImplementation((async () => (++n === 1 ? { rows: [], hata: 'tanım düştü' } : { rows: [], hata: null })) as never);
    const { kostur } = isiKur(AYLIK);
    await kostur();
    expect(bitenKayit()).toMatchObject({ sonuc: 'hata', neden: 'adim-hatasi', ozet: { hata: 1 } });
    expect((bitenKayit()?.ozet as { tamam: number }).tamam).toBeGreaterThan(5);
  });

  it('satır tavanına (40 dolu sayfa) takılan tanım `tavan` sayacında; sonuç DEĞİŞMEZ (S3)', async () => {
    vi.mocked(mikroSql).mockImplementation((async (sql: string) => (
      /FROM STOK_HAREKETLERI WHERE/.test(sql) && !/COUNT|GROUP BY/i.test(sql)
        ? { rows: Array.from({ length: 500 }, (_, i) => ({ sth_Guid: `G${i}` })), hata: null }
        : { rows: [], hata: null })) as never);
    const { kostur } = isiKur(AYLIK);
    await kostur();
    expect(bitenKayit()).toMatchObject({ sonuc: 'tamam' });
    expect((bitenKayit()?.ozet as { tavan: number }).tavan).toBeGreaterThanOrEqual(1);
  });
});
