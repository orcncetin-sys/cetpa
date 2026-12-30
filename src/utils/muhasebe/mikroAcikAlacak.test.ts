/**
 * mikroAcikAlacak — Tahsilat ekranının Mikro açık alacak listesi (şartname «Tahsilat ekranı kapama kuralı» § 3).
 * Veri uydurmadır. `cha_tarihi` saat dilimi eki TAŞIMAZ; «bugün» her örnekte parametre olarak verilir.
 */
import { describe, it, expect, vi, afterAll, beforeAll } from 'vitest';
import { renderHook } from '@testing-library/react';
import { mikroAcikAlacaklar, VADE_GUNU } from './mikroAcikAlacak';
import { useMikroTahsilat } from '../../hooks/useMikroTahsilat';

type Belge = Record<string, unknown>;

const depo = vi.hoisted((): { belgeler: { id: string; veri: Record<string, unknown> }[] } => ({ belgeler: [] }));
vi.mock('../../firebase', () => ({ db: {} }));
vi.mock('../../lib/dbClient', () => ({
  collection: () => ({}),
  onSnapshot: (_r: unknown, ileri: (s: unknown) => void) => {
    ileri({ docs: depo.belgeler.map(b => ({ id: b.id, data: () => b.veri })) });
    return () => {};
  },
}));

const CARI = 'ORNEK-CARI-1';
const BUGUN = new Date(2026, 1, 15, 12, 0, 0);
const gun = (g: number): string => `2026-01-${String(g).padStart(2, '0')}T00:00:00`;

function satir(id: string, ek: Belge): Belge {
  return { id, cha_kod: CARI, cha_tarihi: gun(10), cha_evrakno_seri: 'A', cha_evrakno_sira: 1, ...ek };
}
/** Borç: satış faturası. */
const B = (id: string, tutar: unknown, ek: Belge = {}) => satir(id, { cha_evrak_tip: 63, cha_cinsi: 6, cha_tip: 0, cha_meblag: tutar, ...ek });
/** Alacak: tahsilat. */
const A = (id: string, tutar: unknown, ek: Belge = {}) => satir(id, { cha_evrak_tip: 34, cha_cinsi: 0, cha_tip: 1, cha_meblag: tutar, ...ek });

const hesapla = (belgeler: Belge[]) => mikroAcikAlacaklar(belgeler, BUGUN);
const aciklar = (belgeler: Belge[]) => hesapla(belgeler).acikAlacaklar.map(a => [a.id, a.acik]);

describe('mikroAcikAlacaklar — kapama', () => {
  it('kısmi ödeme: B1000, A400 → açık 600, tahsil edilen 400', () => {
    const [kalem, ...fazla] = hesapla([B('f', 1000, { cha_tarihi: gun(1), cha_aciklama: ' örnek ' }), A('o', 400, { cha_tarihi: gun(2) })]).acikAlacaklar;
    expect(fazla).toEqual([]);
    expect(kalem).toEqual({
      id: 'f', cariKod: CARI, belgeNo: 'A-1', aciklama: 'örnek', tarih: '2026-01-01', vade: '2026-01-31',
      tutar: 1000, tahsilEdilen: 400, acik: 600, gecikmeGun: 15, belgeTipi: 'Fatura',
    });
  });

  it('çok faturalı: B100, B200, A150 → ilki listede yok, ikincisi 150', () => {
    expect(aciklar([B('f1', 100, { cha_tarihi: gun(1) }), B('f2', 200, { cha_tarihi: gun(2) }), A('o', 150, { cha_tarihi: gun(3) })]))
      .toEqual([['f2', 150]]);
  });

  it('avans: A500, B800 → açık 300, tahsil edilen 500', () => {
    const liste = hesapla([A('o', 500, { cha_tarihi: gun(1) }), B('f', 800, { cha_tarihi: gun(2) })]).acikAlacaklar;
    expect(liste.map(a => [a.acik, a.tahsilEdilen])).toEqual([[300, 500]]);
  });

  it('tedarikçi: A1000 alış, sonra B1000 ödeme → liste boş', () => {
    expect(aciklar([
      A('alis', 1000, { cha_evrak_tip: 0, cha_cinsi: 6, cha_tarihi: gun(1) }),
      B('odeme', 1000, { cha_evrak_tip: 35, cha_cinsi: 0, cha_tarihi: gun(2) }),
    ])).toEqual([]);
  });

  it('fazla ödeme sonra satış: B100, A300, B150 → liste boş', () => {
    expect(aciklar([B('f1', 100, { cha_tarihi: gun(1) }), A('o', 300, { cha_tarihi: gun(2) }), B('f2', 150, { cha_tarihi: gun(3) })]))
      .toEqual([]);
  });

  it('iade faturadan önce: A200, B1000 → açık 800', () => {
    expect(aciklar([A('iade', 200, { cha_tarihi: gun(1) }), B('f', 1000, { cha_tarihi: gun(2) })])).toEqual([['f', 800]]);
  });

  it('aynı gün ödeme ve fatura: girdi sırasından bağımsız boş', () => {
    const fatura = B('f', 100);
    const odeme = A('o', 100);
    expect(aciklar([fatura, odeme])).toEqual([]);
    expect(aciklar([odeme, fatura])).toEqual([]);
  });

  it('kuruş: 0,1 + 0,2 ödemesi 0,3 faturayı kalıntısız kapatır', () => {
    expect(aciklar([B('f', 0.3), A('o1', 0.1), A('o2', 0.2)])).toEqual([]);
    expect(aciklar([B('f1', 0.1), B('f2', 0.2), A('o', 0.3)])).toEqual([]);
  });

  it('liste gecikme günü azalan sıradadır', () => {
    expect(aciklar([B('yeni', 1, { cha_tarihi: gun(20), cha_kod: 'ORNEK-CARI-2' }), B('eski', 2, { cha_tarihi: gun(2) })]))
      .toEqual([['eski', 2], ['yeni', 1]]);
  });
});

describe('mikroAcikAlacaklar — hesaplanamayan cari ve cari dışı satır', () => {
  const DIGER = B('diger', 70, { cha_kod: 'ORNEK-CARI-2' });

  it.each([
    ['dövizli satır', A('x', 5, { cha_d_cins: 1 })],
    ['boş tutar', A('x', null)],
    ['eksi tutar', A('x', -5)],
    ['okunamayan yön', A('x', 5, { cha_tip: undefined })],
    ['okunamayan tarih', A('x', 5, { cha_tarihi: '' })],
  ])('%s: carinin TL kalemleri de listede yok, sayaç 1; öbür cari etkilenmez', (_ad, bozuk) => {
    const sonuc = hesapla([B('f', 100), bozuk, DIGER]);
    expect(sonuc.acikAlacaklar.map(a => a.id)).toEqual(['diger']);
    expect(sonuc.hesaplanamayanCari).toBe(1);
  });

  it('cari hesabı olmayan satır hesaba girmez ve cariyi hesaplanamaz yapmaz', () => {
    const sonuc = hesapla([B('f', 100), A('banka', 100, { cha_cari_cins: 2 }), B('kasa', null, { cha_cari_cins: 4 })]);
    expect(sonuc.acikAlacaklar.map(a => [a.id, a.acik])).toEqual([['f', 100]]);
    expect(sonuc.hesaplanamayanCari).toBe(0);
  });

  it('boş girdi: liste boş, sayaç 0', () => {
    expect(hesapla([])).toEqual({ acikAlacaklar: [], hesaplanamayanCari: 0 });
  });
});

describe('mikroAcikAlacaklar — belge tipi', () => {
  it('fatura evrakı «Fatura», açılış fişi ve tanınmayan tür kendi etiketiyle', () => {
    const tipi = (ek: Belge) => hesapla([B('f', 1, ek)]).acikAlacaklar[0].belgeTipi;
    expect(tipi({})).toBe('Fatura');
    expect(tipi({ cha_evrak_tip: 0, cha_cinsi: 6 })).toBe('Fatura');
    expect(tipi({ cha_evrak_tip: 29, cha_cinsi: 0 })).toBe('Açılış fişi');
    expect(tipi({ cha_evrak_tip: 999, cha_cinsi: 0 })).toBe('Hareket (tip 999)');
  });
});

describe('mikroAcikAlacaklar — vade (Europe/Istanbul)', () => {
  beforeAll(() => { vi.stubEnv('TZ', 'Europe/Istanbul'); });
  afterAll(() => { vi.unstubAllEnvs(); });

  const kalem = (tarih: string, bugun: Date) =>
    mikroAcikAlacaklar([B('f', 100, { cha_tarihi: `${tarih}T00:00:00` })], bugun).acikAlacaklar[0];

  it('saat dilimi gerçekten uygulanıyor', () => {
    expect(new Date(2026, 0, 1).getTimezoneOffset()).toBe(-180);
  });

  it('01.11.2026 tarihli kalemin vadesi 01.12.2026; gecikme günü bugüne göre', () => {
    expect(VADE_GUNU).toBe(30);
    expect(kalem('2026-11-01', new Date(2026, 11, 15, 12)).vade).toBe('2026-12-01');
    expect(kalem('2026-11-01', new Date(2026, 11, 15, 12)).gecikmeGun).toBe(14);
    expect(kalem('2026-11-01', new Date(2026, 11, 1, 12)).gecikmeGun).toBe(0);
    expect(kalem('2026-11-01', new Date(2026, 11, 2, 0, 30)).gecikmeGun).toBe(1);
    expect(kalem('2026-11-01', new Date(2026, 10, 20, 12)).gecikmeGun).toBe(-11);
  });

  it('ay ve yıl sonu', () => {
    expect(kalem('2027-01-31', BUGUN).vade).toBe('2027-03-02');
    expect(kalem('2026-12-15', BUGUN).vade).toBe('2027-01-14');
  });
});

describe('useMikroTahsilat — ham belge ve kimlik', () => {
  it('veri alanındaki aynı `id` belge kimliğini ezmez: iki satır kendi belge no ve tutarıyla listelenir', () => {
    const veri = (kod: string, sira: number, tutar: number) => ({
      id: 'AYNI', cha_kod: kod, cha_tip: 0, cha_meblag: tutar, cha_tarihi: gun(1), cha_evrakno_seri: 'A', cha_evrakno_sira: sira,
    });
    depo.belgeler = [{ id: 'belge-1', veri: veri('ORNEK-CARI-1', 1, 100) }, { id: 'belge-2', veri: veri('ORNEK-CARI-2', 2, 200) }];
    const { result } = renderHook(() => useMikroTahsilat(true));
    expect(result.current.acikAlacaklar.map(a => [a.id, a.belgeNo, a.tutar]))
      .toEqual([['belge-1', 'A-1', 100], ['belge-2', 'A-2', 200]]);
    expect(result.current.hesaplanamayanCari).toBe(0);
    expect(result.current.yuklendi).toBe(true);
  });
});
