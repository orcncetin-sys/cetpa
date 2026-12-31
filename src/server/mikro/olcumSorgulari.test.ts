/**
 * Şartname `.wf/SARTNAME-olcum-eki.md` (OE1–OE4): `GET /api/mikro/sema-kesif` yanıtına eklenen salt okunur ölçü sorguları.
 * İki yarı: (1) sorgu metinlerinin çiti (salt okuma, kişisel / ticari kimlik kolonu yok); (2) ucun gerçek işleyicisi.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { duzenekKur, type Duzenek } from '../routes/mikroRoutes.testDuzenegi';
import { mikroSql, mikroKolonlar } from '../mikroClient.js';
import { OLCUM_SORGULARI, OLCUM_KANITI, stokGrupKolonlari, stokGrupDoluluguSql } from './olcumSorgulari.js';
import { OB1_SORGULARI } from './bankaKasaBakiye.js';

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
    mikroSql: vi.fn(async () => ({ rows: [] as Record<string, unknown>[], hata: null })),
    mikroKolonlar: vi.fn(async () => [] as string[]),
  };
});

const ADLAR = ['chaVadeSinifDagilimi', 'chaVadeDegerleri', 'odemePlanlariKolonlari', 'sthKolonlari', 'stoklarGrupKolonlari',
  'stokGrupTabloAdaylari', 'chaProjeSiparisDolulugu', 'faturaVergiAlanlari', 'masrafVergiKolonDagilimi', 'masrafVergiAylik'];
const sqlOf = (ad: string): string => OLCUM_SORGULARI.find(q => q.ad === ad)?.sql ?? '';
const tumSql = (): string => [...OLCUM_SORGULARI.map(q => q.sql), stokGrupDoluluguSql(['sto_marka_kodu'])].join('\n');

const SRC_KOK = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const kaynakDosyalari = (kok: string): string[] => readdirSync(kok, { withFileTypes: true }).flatMap(g => {
  const yol = join(kok, g.name);
  if (g.isDirectory()) return kaynakDosyalari(yol);
  return /\.tsx?$/.test(g.name) && !/\.(test|testDuzenegi)\.tsx?$/.test(g.name) ? [yol] : [];
});

describe('ölçüm ek sorguları: çit (salt okuma, kimlik kolonu yok, kolon adı tahmini yok)', () => {
  it('adlar sırayla, tekil ve ucun var olan adlarıyla çakışmıyor', () => {
    expect(OLCUM_SORGULARI.map(q => q.ad)).toEqual(ADLAR);
    const uc = readFileSync(join(SRC_KOK, 'server', 'routes', 'mikro', 'tani.ts'), 'utf-8');
    const varOlan = new Set([...[...uc.matchAll(/\bad: '([A-Za-z0-9_]+)'/g)].map(m => m[1]), ...OB1_SORGULARI.map(q => q.ad)]);
    for (const ad of [...ADLAR, 'stoklarGrupDolulugu']) expect(varOlan.has(ad), ad).toBe(false);
  });

  it('her sorgu (doluluk dâhil) SELECT, tek deyim, ASCII; yazım sözcüğü ve `SELECT *` yok', () => {
    for (const sql of [...OLCUM_SORGULARI.map(q => q.sql), stokGrupDoluluguSql(['sto_marka_kodu'])]) {
      expect(sql).toMatch(/^SELECT /);
      expect(sql).not.toMatch(/\b(INSERT|UPDATE|DELETE|MERGE|EXEC|EXECUTE|DROP|ALTER|TRUNCATE|CREATE|GRANT|INTO)\b/i);
      expect(sql).not.toContain(';');
      expect(sql).not.toContain('--');
      expect(sql).not.toMatch(/[^\x20-\x7E]/);
      expect(sql).not.toMatch(/SELECT (TOP \d+ )?\*/);
    }
  });

  it('cari kodu, unvan, açıklama, belge no, stok kodu / adı seçilmiyor', () => {
    expect(tumSql()).not.toMatch(/cha_kod|cha_kasa_hizkod|cha_satici_kodu|unvan|aciklama|evrakno|belge_no|sto_kod|sto_isim|stok_kod|cari_kod/i);
  });

  it('her `cha_*` adı depoda (bu modül hariç) geçer ya da canlı şema ölçüsünde kanıtlı (OE4)', () => {
    const sirali = (on: string, n: number): string[] => Array.from({ length: n }, (_, i) => `${on}${i + 1}`);
    expect(Object.keys(OLCUM_KANITI).sort()).toEqual(['cha_projekodu', 'cha_sip_uid', 'cha_vade', 'cha_kdv_toplam', 'cha_vergipntr',
      'cha_yuvarlama', 'cha_stopaj', 'cha_otvtutari', 'cha_oivtutari', 'cha_oiv_vergi', 'cha_tevkifat_toplam', 'cha_vergifon_toplam',
      ...sirali('cha_vergi', 20), ...sirali('cha_ft_masraf', 4), ...sirali('cha_ilave_edilecek_kdv', 20)].sort());
    // Rakamlı adlar da (`cha_vergi1`) denetlenir: desen eskiden onları hiç yakalamıyordu.
    const adlar = [...new Set(tumSql().match(/\bcha_[A-Za-z0-9_]+\b/g) ?? [])];
    const kaynaklar = kaynakDosyalari(SRC_KOK).filter(y => !y.endsWith(join('mikro', 'olcumSorgulari.ts'))).map(y => readFileSync(y, 'utf-8'));
    const kanitsiz = adlar.filter(ad => !(ad in OLCUM_KANITI) && !kaynaklar.some(m => new RegExp(`(?<![A-Za-z0-9_])${ad}(?![A-Za-z0-9_])`).test(m)));
    expect(kanitsiz).toEqual([]);
  });

  it('vade sorguları: sınıflar, iptalsiz satır, fatura koşulu ve ilk 40', () => {
    const sinif = sqlOf('chaVadeSinifDagilimi');
    for (const s of ["'bos'", "'sifir'", "'eksi'", "'gun'", "'tarih'", "'diger'"]) expect(sinif).toContain(s);
    expect(sinif).toContain('WHERE ISNULL(cha_iptal, 0) = 0');
    expect(sinif).toContain('MIN(cha_vade)');
    expect(sinif).toContain('MAX(cha_vade)');
    expect(sinif).toContain('cha_vade = YEAR(cha_tarihi) * 10000 + MONTH(cha_tarihi) * 100 + DAY(cha_tarihi)');
    const deger = sqlOf('chaVadeDegerleri');
    expect(deger).toMatch(/^SELECT TOP 40 /);
    expect(deger).toContain('(cha_evrak_tip = 63 OR (cha_evrak_tip = 0 AND cha_cinsi IN (6, 8)))');
    expect(deger).toContain('ORDER BY COUNT(*) DESC');
  });

  it('fatura vergi ölçüsü: iki KDV adayı ayrı ayrı, farka karışan kalemler görünür; masraf ölçüleri yalnız 0 + cinsi 8', () => {
    const ozet = sqlOf('faturaVergiAlanlari');
    expect(ozet).toContain('(cha_evrak_tip = 63 OR (cha_evrak_tip = 0 AND cha_cinsi IN (6, 8, 14, 15)))');
    for (const s of ["'bilinmiyor'", "'farkYok'", "'ikisi'", "'kdvToplam'", "'vergiKolonlari'", "'tutmuyor'"]) expect(ozet).toContain(s);
    for (const ad of ['cha_oivtutari', 'cha_tevkifat_toplam', 'cha_yuvarlama', 'ftMasraf', 'ilaveKdv']) expect(ozet).toContain(` AS ${ad}`);
    expect(ozet).toContain('GROUP BY cha_evrak_tip, cha_cinsi, cha_tip, cha_vergipntr, cha_normal_Iade, dovizli, cariDisi, sinif ORDER BY');
    for (const ad of ['faturaVergiAlanlari', 'masrafVergiKolonDagilimi', 'masrafVergiAylik']) {
      expect(sqlOf(ad), ad).toContain('ISNULL(cha_iptal, 0) = 0');
      expect(sqlOf(ad), ad).toContain('ISNULL(cha_vergi20, 0)');
      expect(sqlOf(ad), ad).not.toContain('cha_vergi21');
    }
    for (const ad of ['masrafVergiKolonDagilimi', 'masrafVergiAylik']) expect(sqlOf(ad)).toContain('cha_evrak_tip = 0 AND cha_cinsi = 8');
  });

  it('stok grup kolonları: yalnız `sto_` ile başlayan, ölçüte uyan, güvenli adlar; en çok 20', () => {
    expect(stokGrupKolonlari(['sto_kod', 'sto_isim', 'sto_anagrup_kod', 'sto_Kategori_kodu', 'sto_marka_kodu', 'sto_reyon_kodu',
      'sto_sektor_kodu', 'sto_uretici_kodu', 'xyz_marka', 'sto_marka]; DROP', 'sto_Guid']))
      .toEqual(['sto_anagrup_kod', 'sto_Kategori_kodu', 'sto_marka_kodu', 'sto_reyon_kodu', 'sto_sektor_kodu', 'sto_uretici_kodu']);
    expect(stokGrupKolonlari(Array.from({ length: 30 }, (_, i) => `sto_grup_${i}`))).toHaveLength(20);
  });
});

describe('GET /api/mikro/sema-kesif · ölçüm ekleri', () => {
  const JETON = 'test-jetonu-abc';
  const yedek = process.env.OPS_SUMMARY_TOKEN;
  const bos = (async () => ({ rows: [] as Record<string, unknown>[], hata: null })) as unknown as typeof mikroSql;
  let d: Duzenek;
  beforeEach(() => {
    process.env.OPS_SUMMARY_TOKEN = JETON;
    d = duzenekKur();
    vi.mocked(mikroSql).mockReset().mockImplementation(bos);
    vi.mocked(mikroKolonlar).mockReset().mockResolvedValue([]);
  });
  afterEach(() => { if (yedek === undefined) delete process.env.OPS_SUMMARY_TOKEN; else process.env.OPS_SUMMARY_TOKEN = yedek; });

  const cagir = async (): Promise<Record<string, unknown>> => {
    const r = await d.cagir('GET', '/api/mikro/sema-kesif', undefined, undefined, { headers: { 'x-ops-token': JETON } });
    expect(r.kod).toBe(200);
    return (r.govde as { sonuc: Record<string, unknown> }).sonuc;
  };
  const giden = (): string[] => vi.mocked(mikroSql).mock.calls.map(c => String(c[0]));

  it('yeni adlar yanıtta, var olanların ARDINDAN; her sorgu bir kez', async () => {
    const sonuc = await cagir();
    expect(Object.keys(sonuc).slice(-ADLAR.length - 1)).toEqual([...ADLAR, 'stoklarGrupDolulugu']);
    expect(Object.keys(sonuc)[0]).toBe('faturaBasliklari');
    for (const q of OLCUM_SORGULARI) expect(giden().filter(s => s === q.sql), q.ad).toHaveLength(1);
  });

  it('bir sorgu hata verirse yalnız o satır `{ hata }`; öbürleri döner', async () => {
    vi.mocked(mikroSql).mockImplementation((async (sql: string) => (sql === sqlOf('chaProjeSiparisDolulugu')
      ? { rows: [], hata: 'ornek hata' }
      : { rows: [{ adet: 1 }], hata: null })) as unknown as typeof mikroSql);
    const sonuc = await cagir();
    expect(sonuc.chaProjeSiparisDolulugu).toEqual({ hata: 'ornek hata' });
    expect(sonuc.chaVadeDegerleri).toEqual([{ adet: 1 }]);
    expect(sonuc.stokGrupTabloAdaylari).toEqual([{ adet: 1 }]);
  });

  it('şema okunamazsa doluluk hata nesnesi; STOKLAR doluluk sorgusu gitmez', async () => {
    const sonuc = await cagir();
    expect(sonuc.stoklarGrupDolulugu).toEqual({ hata: 'sema okunamadi' });
    expect(mikroKolonlar).toHaveBeenCalledWith('STOKLAR');
    expect(giden().filter(s => s.includes('_farkli'))).toEqual([]);
  });

  it('şema doluysa TEK SELECT: toplam + kolon başına dolu ve farklı SAYISI', async () => {
    vi.mocked(mikroKolonlar).mockResolvedValue(['sto_kod', 'sto_marka_kodu', 'sto_reyon_kodu']);
    const beklenen = stokGrupDoluluguSql(['sto_marka_kodu', 'sto_reyon_kodu']);
    vi.mocked(mikroSql).mockImplementation((async (sql: string) => ({ rows: sql === beklenen ? [{ toplam: 3 }] : [], hata: null })) as unknown as typeof mikroSql);
    const sonuc = await cagir();
    expect(giden().filter(s => s.includes('_farkli'))).toEqual([beklenen]);
    expect(sonuc.stoklarGrupDolulugu).toEqual([{ toplam: 3 }]);
    expect(beklenen).toContain('COUNT(*) AS toplam');
    for (const k of ['sto_marka_kodu', 'sto_reyon_kodu']) {
      expect(beklenen).toContain(`AS ${k}_dolu`);
      expect(beklenen).toContain(`COUNT(DISTINCT NULLIF(CAST(${k} AS NVARCHAR(200)), '')) AS ${k}_farkli`);
    }
    expect(beklenen).not.toContain('GROUP BY');
  });
});
