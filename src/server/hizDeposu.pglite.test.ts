// @vitest-environment node
/**
 * hizDeposu.pglite.test.ts — hız tabanı tablosu GERÇEK PostgreSQL motorunda (PGlite): DDL, toplayan yazım, budama, tablo yokken
 * davranış ve ops özeti okuması. Canlı sürücünün tür farkı (büyük tam sayı dize döner) taklit havuzla sınanır. Veri uydurmadır.
 */
import { readFileSync } from 'node:fs';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { PGlite } from '@electric-sql/pglite';
import type { SqlCalistirici } from './bakimKilidi';
import { DOCS_TABLOSU_DDL } from './docsSema';
import { HIZ_TABLOSU_DDL, hizBosaltVeYaz, hizOzetiOku, hizYaz, type HizOzeti } from './hizDeposu';
import { KOVA_SURUMU, SONUC_4XX, SONUC_5XX, SONUC_KOPAN, hizSayaci, kovaNo, type HizSatiri } from './hizSayaci';
import { saklamaIsiCalistir } from './saklamaIsi';

let db: PGlite;
let sorgular: string[] = [];
const havuz: SqlCalistirici = {
  query: async (sql, params) => {
    sorgular.push(sql);
    const r = await db.query<Record<string, unknown>>(sql, params);
    return { rows: r.rows, rowCount: r.affectedRows };
  },
};
/** Her sorguya aynı satırları döndüren havuz (canlı sürücünün tür davranışı için). */
const taklit = (rows: Array<Record<string, unknown>>): SqlCalistirici => ({ query: async () => ({ rows }) });

/** 28.12.2026 12:00 İstanbul. */
const SIMDI = new Date('2026-12-28T09:00:00.000Z');
const BUGUN = '2026-12-28';
const gun = (once: number): string => new Date(Date.parse(`${BUGUN}T00:00:00Z`) - once * 86_400_000).toISOString().slice(0, 10);
const s = (sinif: string, etiket: string, kova: number, adet: number): HizSatiri => ({ sinif, etiket, kova, adet });
const tablo = async (): Promise<Array<Record<string, unknown>>> =>
  (await db.query<Record<string, unknown>>(
    'SELECT gun::text AS gun, kaynak, surum, sinif, etiket, kova, adet::int AS adet FROM hiz_sayaclari ORDER BY gun, sinif, etiket, kova',
  )).rows;
const oku = async (h: SqlCalistirici = havuz): Promise<HizOzeti> => {
  const r = await hizOzetiOku(h, SIMDI);
  if ('hata' in r) throw new Error('tablo yok');
  return r;
};

beforeAll(async () => { db = new PGlite(); await db.exec(DOCS_TABLOSU_DDL); }, 60_000);
afterAll(async () => { await db.close(); });
beforeEach(async () => {
  await db.exec(`DROP TABLE IF EXISTS hiz_sayaclari; ${HIZ_TABLOSU_DDL}`);
  hizSayaci.bosalt();
  sorgular = [];
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});
afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });

describe('tablo ve yazım', () => {
  it('DDL ikinci kez koşunca hata vermez; anahtar altı sütundur', async () => {
    await db.exec(HIZ_TABLOSU_DDL);
    const r = await db.query<{ tanim: string }>(
      `SELECT pg_get_constraintdef(oid) AS tanim FROM pg_constraint WHERE conrelid = 'hiz_sayaclari'::regclass AND contype = 'p'`);
    expect(r.rows[0].tanim).toBe('PRIMARY KEY (gun, kaynak, surum, sinif, etiket, kova)');
  });

  it('iki ardışık yazım aynı anahtarda TOPLAR; farklı gün ayrı satırdır; yazım tek sorgudur ve tabloyu okumaz', async () => {
    await hizYaz(havuz, gun(1), [s('db-yazma', 'PUT orders', 3, 2), s('okuma', 'GET /api/x', 3, 1)]);
    expect(sorgular).toHaveLength(1);
    expect(sorgular[0]).not.toMatch(/\bFROM\s+hiz_sayaclari\b/i);
    await hizYaz(havuz, gun(1), [s('db-yazma', 'PUT orders', 3, 5)]);
    await hizYaz(havuz, gun(0), [s('db-yazma', 'PUT orders', 3, 1)]);
    expect((await tablo()).map(r => [r.gun, r.kaynak, r.surum, r.etiket, r.adet])).toEqual([
      [gun(1), 'sunucu', KOVA_SURUMU, 'PUT orders', 7],
      [gun(1), 'sunucu', KOVA_SURUMU, 'GET /api/x', 1],
      [gun(0), 'sunucu', KOVA_SURUMU, 'PUT orders', 1],
    ]);
  });

  it('boşaltma bellekteki sayıları yazım anındaki İSTANBUL günüyle yazar; boşsa sorgu atmaz', async () => {
    // İstanbul'da 29.12, UTC'de hâlâ 28.12: gün UTC'den alınırsa satır bir önceki güne düşer.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-28T22:30:00Z'));
    await hizBosaltVeYaz(havuz);
    expect(sorgular).toEqual([]);
    hizSayaci.kaydet('db-yazma', 'PUT orders', 4);
    hizSayaci.kaydet('db-yazma', 'PUT orders', 4);
    await hizBosaltVeYaz(havuz);
    expect(await tablo()).toMatchObject([{ gun: '2026-12-29', etiket: 'PUT orders', kova: 4, adet: 2 }]);
    expect(hizSayaci.anahtarSayisi).toBe(0);
  });

  it('tablo yokken: yazım fırlatır; boşaltma fırlatmaz, sayılar bellekte kalır ve sonraki turda yazılır', async () => {
    await db.exec('DROP TABLE hiz_sayaclari');
    await expect(hizYaz(havuz, gun(0), [s('okuma', 'GET /api/x', 1, 1)])).rejects.toMatchObject({ code: '42P01' });
    hizSayaci.kaydet('db-yazma', 'PUT orders', 4);
    await expect(hizBosaltVeYaz(havuz)).resolves.toBeUndefined();
    hizSayaci.kaydet('db-yazma', 'PUT orders', 4);
    await hizBosaltVeYaz(havuz);
    expect(hizSayaci.anahtarSayisi).toBe(1);
    await db.exec(HIZ_TABLOSU_DDL);
    await hizBosaltVeYaz(havuz);
    expect(await tablo()).toMatchObject([{ kova: 4, adet: 2 }]);
  });

  it('ardışık aynı hata 10 dakikada bir tek satır uyarı yazar; farklı hata hemen yazar', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(SIMDI);
    hizSayaci.kaydet('okuma', 'GET /api/x', 1);
    await hizBosaltVeYaz(havuz);   // başarılı yazım uyarı durumunu sıfırlar
    const uyari = vi.mocked(console.warn);
    const bozuk = (code: string): SqlCalistirici => ({ query: async () => { throw Object.assign(new Error('düştü'), { code }); } });
    hizSayaci.kaydet('okuma', 'GET /api/x', 1);
    await hizBosaltVeYaz(bozuk('57P01'));
    vi.advanceTimersByTime(9 * 60_000);
    await hizBosaltVeYaz(bozuk('57P01'));
    expect(uyari).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(60_000);
    await hizBosaltVeYaz(bozuk('57P01'));
    expect(uyari).toHaveBeenCalledTimes(2);
    await hizBosaltVeYaz(bozuk('53300'));
    expect(uyari).toHaveBeenCalledTimes(3);
    expect(String(uyari.mock.calls[2][0])).toContain('53300');
  });
});

describe('budama (saklama işi)', () => {
  const calistir = (h: SqlCalistirici = havuz) => saklamaIsiCalistir({ havuz: h, kurallar: [] });
  beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(SIMDI); });

  it('90 günden eski günleri siler, 90. güne ve yenisine dokunmaz; sayı özette', async () => {
    for (const once of [200, 91, 90, 1]) await hizYaz(havuz, gun(once), [s('okuma', 'GET /api/x', 1, 1)]);
    expect(await calistir()).toEqual({ sonuc: 'tamam', ozet: { silinen: 0, kosuKaydiSilinen: 0, hizSilinen: 2 } });
    expect((await tablo()).map(r => r.gun)).toEqual([gun(90), gun(1)]);
  });

  it('tablo yokken işin sonucu değişmez', async () => {
    await db.exec('DROP TABLE hiz_sayaclari');
    expect(await calistir()).toEqual({ sonuc: 'tamam', ozet: { silinen: 0, kosuKaydiSilinen: 0, hizSilinen: 0 } });
    expect(console.error).not.toHaveBeenCalled();
  });

  it('tablo yokluğu dışındaki hata adım hatasıdır', async () => {
    const h: SqlCalistirici = {
      query: async (sql, p) => {
        if (sql.includes('hiz_sayaclari')) throw Object.assign(new Error('kilit'), { code: '55P03' });
        return havuz.query(sql, p);
      },
    };
    expect(await calistir(h)).toEqual({ sonuc: 'hata', neden: 'adim-hatasi', ozet: { silinen: 0, kosuKaydiSilinen: 0, hizSilinen: 0 } });
  });
});

describe('ops özeti okuması', () => {
  const K = kovaNo(100) as number;

  it('pencere bugünü dışarıda bırakan 7 gündür; günler kaymaz; sınıf toplamları ve eşikler doğru', async () => {
    await hizYaz(havuz, gun(0), [s('db-yazma', 'PUT orders', K, 3)]);
    await hizYaz(havuz, gun(1), [
      s('db-yazma', 'PUT orders', K, 150), s('db-yazma', 'PUT orders', SONUC_4XX, 2),
      s('db-yazma', 'PUT orders', SONUC_5XX, 3), s('db-yazma', 'PUT orders', SONUC_KOPAN, 4),
    ]);
    await hizYaz(havuz, gun(7), [s('ic-yazma', 'POST /api/y', K, 30)]);
    await hizYaz(havuz, gun(8), [s('db-yazma', 'PUT orders', K, 40)]);
    await hizYaz(havuz, gun(14), [s('db-yazma', 'PUT orders', K, 5)]);
    await hizYaz(havuz, gun(15), [s('db-yazma', 'PUT orders', K, 1000)]);
    const r = await oku();
    expect(r.kovaSurumu).toBe(KOVA_SURUMU);
    expect(r.pencere).toEqual({ ilkGun: gun(7), sonGun: gun(1), orneklenenGun: 2 });
    expect(r.siniflar['db-yazma']).toMatchObject({ n: 150, hata4: 2, hata5: 3, kopan: 4 });
    for (const p of [r.siniflar['db-yazma']?.p50, r.siniflar['db-yazma']?.p95]) {
      expect(p).toBeGreaterThan(90);
      expect(p).toBeLessThan(111);
    }
    expect(r.siniflar['ic-yazma']).toMatchObject({ n: 30, p95: null });
    expect(r.bugun).toEqual({ 'db-yazma': { n: 3, p50: null, p95: null, hata4: 0, hata5: 0, kopan: 0 } });
    expect(r.gunluk['db-yazma']?.map(g => [g.gun, g.n])).toEqual([[gun(14), 5], [gun(8), 40], [gun(1), 150]]);
    expect(Object.keys(r.gunluk['db-yazma']?.[0] ?? {})).toEqual(['gun', 'n', 'p50', 'p95']);
    expect(r.etiketler.map(e => [e.sinif, e.etiket, e.n])).toEqual([['db-yazma', 'PUT orders', 150], ['ic-yazma', 'POST /api/y', 30]]);
  });

  it('sağlık yoklaması, okuma ve yalnız hatalı yazma bir günü «örnekli» yapmaz', async () => {
    await hizYaz(havuz, gun(1), [s('sistem', 'GET /api/health', 3, 500), s('db-okuma', 'GET orders', 3, 500)]);
    await hizYaz(havuz, gun(2), [s('db-yazma', 'PUT orders', SONUC_5XX, 9), s('ic-yazma', 'POST /api/y', SONUC_KOPAN, 9)]);
    expect((await oku()).pencere.orneklenenGun).toBe(0);
  });

  it('etiketler TOPLAMA göre ilk 30’dur', async () => {
    const satirlar = Array.from({ length: 31 }, (_, i) => s('okuma', `GET /api/u${i}`, 3, i + 2));
    // En az başarılı ama en çok toplam: sıralama yalnız `n`e bakmaz.
    satirlar.push(s('okuma', 'GET /api/hatali', SONUC_4XX, 900));
    await hizYaz(havuz, gun(1), satirlar);
    const r = await oku();
    expect(r.etiketler).toHaveLength(30);
    expect(r.etiketler[0]).toMatchObject({ etiket: 'GET /api/hatali', n: 0, hata4: 900 });
    expect(r.etiketler.map(e => e.etiket)).not.toContain('GET /api/u0');
    expect(r.etiketler.map(e => e.etiket)).not.toContain('GET /api/u1');
  });

  it('başka kaynak ve başka kova sürümü hiçbir alanda görünmez', async () => {
    const elle = (g: string, kaynak: string, surum: number) => db.query(
      `INSERT INTO hiz_sayaclari VALUES ($1::date, $2, $3, 'db-yazma', $4, 3, 50)`, [g, kaynak, surum, `PUT ${kaynak}-${surum}`]);
    for (const once of [0, 1]) {
      await elle(gun(once), 'istemci', KOVA_SURUMU);
      await elle(gun(once), 'sunucu', KOVA_SURUMU + 1);
    }
    const r = await oku();
    expect([r.siniflar, r.bugun, r.gunluk, r.etiketler, r.pencere.orneklenenGun]).toEqual([{}, {}, {}, [], 0]);
  });

  it('büyük tam sayıyı dize döndüren sürücüde toplamlar sayı olarak toplanır', async () => {
    const satir = (kova: number, adet: string) => ({ gun: gun(1), sinif: 'db-yazma', etiket: 'PUT orders', kova, adet });
    const r = await oku(taklit([satir(3, '60'), satir(4, '70'), satir(SONUC_4XX, '5')]));
    expect(r.siniflar['db-yazma']).toMatchObject({ n: 130, hata4: 5 });
  });

  it('uymayan satır atlanır; fazladan sütun yanıta girmez', async () => {
    const iyi = { gun: gun(1), sinif: 'db-yazma', etiket: 'PUT orders', kova: 3, adet: '2', companyId: 'kiraci-q7', yol: '/gizli-q7' };
    const r = await oku(taklit([
      iyi,
      { ...iyi, gun: null }, { ...iyi, gun: new Date(SIMDI) }, { ...iyi, gun: '28.12.2026' },
      { ...iyi, sinif: 'uydurma' }, { ...iyi, sinif: 'constructor' }, { ...iyi, etiket: 7 },
      { ...iyi, kova: null }, { ...iyi, kova: 2.5 }, { ...iyi, kova: 117 }, { ...iyi, kova: -2 },
      { ...iyi, adet: null }, { ...iyi, adet: '' }, { ...iyi, adet: 'çok' },
      { id: 'alakasız-q7', data: { ad: 'kişi-q7' } },
    ]));
    expect(r.siniflar).toEqual({ 'db-yazma': { n: 2, p50: null, p95: null, hata4: 0, hata5: 0, kopan: 0 } });
    expect(r.etiketler).toHaveLength(1);
    expect(JSON.stringify(r)).not.toContain('q7');
  });

  it('bellek alanı yazılmamış anahtar sayısını ve atılan kaydı verir', async () => {
    const once = hizSayaci.atilan;
    hizSayaci.kaydet('okuma', 'GET /api/x', 1);
    hizSayaci.kaydet('okuma', 'GET /api/x', null);
    expect((await oku()).bellek).toEqual({ anahtar: 1, atilan: once + 1 });
  });

  it('tablo yoksa `tablo-yok`; öteki hata fırlatılır', async () => {
    await db.exec('DROP TABLE hiz_sayaclari');
    expect(await hizOzetiOku(havuz, SIMDI)).toEqual({ hata: 'tablo-yok' });
    await expect(hizOzetiOku({ query: async () => { throw new Error('bağlantı'); } }, SIMDI)).rejects.toThrow('bağlantı');
  });

  // Test motoru `date`i canlı sürücüden farklı döndürür: gün kayması ancak kaynakta sabitlenebilir.
  it('kaynak çiti: okuma sorgusu `gun::text AS gun` seçer', () => {
    expect(readFileSync(new URL('./hizDeposu.ts', import.meta.url), 'utf8')).toContain('SELECT gun::text AS gun');
  });
});
