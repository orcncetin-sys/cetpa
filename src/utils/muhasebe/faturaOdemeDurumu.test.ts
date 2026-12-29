/**
 * faturaOdemeDurumu — «eskiden yeniye» ödeme dağıtımı (şartname «Faturalar: ödeme durumu» § 2.1, OD0–OD9).
 * Veri uydurmadır. `cha_tarihi` saat dilimi eki TAŞIMAZ: sonuç koşucunun saat diliminden bağımsız kalır.
 */
import { describe, it, expect } from 'vitest';
import { faturaOdemeDurumlari, odemeleriDagit } from './faturaOdemeDurumu';

type Belge = Record<string, unknown>;

const CARI = 'ORNEK-CARI-1';
const gun = (g: number): string => `2026-01-${String(g).padStart(2, '0')}T00:00:00`;

function satir(id: string, ek: Belge): Belge {
  return { id, cha_kod: CARI, cha_tarihi: gun(10), cha_evrakno_seri: 'A', cha_evrakno_sira: 1, ...ek };
}
/** Satış faturası (63, borç). */
const satis = (id: string, tutar: unknown, ek: Belge = {}) => satir(id, { cha_evrak_tip: 63, cha_cinsi: 6, cha_tip: 0, cha_meblag: tutar, ...ek });
/** Alış faturası (0 + cinsi 6, alacak). */
const alis = (id: string, tutar: unknown, ek: Belge = {}) => satir(id, { cha_evrak_tip: 0, cha_cinsi: 6, cha_tip: 1, cha_meblag: tutar, ...ek });
/** Tahsilat (34, alacak). */
const tahsilat = (id: string, tutar: unknown, ek: Belge = {}) => satir(id, { cha_evrak_tip: 34, cha_cinsi: 0, cha_tip: 1, cha_meblag: tutar, ...ek });
/** Tediye (35, borç). */
const tediye = (id: string, tutar: unknown, ek: Belge = {}) => satir(id, { cha_evrak_tip: 35, cha_cinsi: 0, cha_tip: 0, cha_meblag: tutar, ...ek });

const durumlar = (belgeler: Belge[]) => faturaOdemeDurumlari(belgeler).durumlar;
const odendi = { durum: 'odendi', acik: 0 };
const odenmedi = (acik: number) => ({ durum: 'odenmedi', acik });
const kismi = (acik: number) => ({ durum: 'kismi', acik });

describe('faturaOdemeDurumlari — eskiden yeniye dağıtım', () => {
  it('1: üç satış faturası + 250 ödeme → ödendi, kısmi (açık 50), ödenmedi', () => {
    expect(durumlar([
      satis('f1', 100, { cha_tarihi: gun(1) }),
      satis('f2', 200, { cha_tarihi: gun(2) }),
      satis('f3', 300, { cha_tarihi: gun(3) }),
      tahsilat('o1', 250, { cha_tarihi: gun(20) }),
    ])).toEqual({ f1: odendi, f2: kismi(50), f3: odenmedi(300) });
  });

  it('2: faturadan önce tarihli ödeme faturayı kapatır', () => {
    expect(durumlar([tahsilat('o1', 100, { cha_tarihi: gun(1) }), satis('f1', 100, { cha_tarihi: gun(20) })]))
      .toEqual({ f1: odendi });
  });

  it('3: daha eski borç dekontu ödemeyi önce tüketir; kendisi çıktıda yoktur', () => {
    expect(durumlar([
      satir('d1', { cha_evrak_tip: 29, cha_cinsi: 0, cha_tip: 0, cha_meblag: 80, cha_tarihi: gun(1) }),
      satis('f1', 100, { cha_tarihi: gun(2) }),
      tahsilat('o1', 100, { cha_tarihi: gun(3) }),
    ])).toEqual({ f1: kismi(80) });
  });

  it('4: tedarikçide tediye en eski alış faturasını kapatır', () => {
    expect(durumlar([
      alis('a2', 100, { cha_tarihi: gun(5) }),
      alis('a1', 100, { cha_tarihi: gun(1) }),
      tediye('o1', 100, { cha_tarihi: gun(9) }),
    ])).toEqual({ a1: odendi, a2: odenmedi(100) });
  });

  it('5: mahsup — eşit tutarlı satış ve alış faturası, ödeme yok → ikisi de ödendi', () => {
    expect(durumlar([satis('f1', 500), alis('a1', 500)])).toEqual({ f1: odendi, a1: odendi });
  });

  it('6: iadeler karşı yöndeki en eski faturayı kapatır', () => {
    expect(durumlar([
      alis('a1', 100, { cha_tarihi: gun(1) }),
      alis('a2', 100, { cha_tarihi: gun(2) }),
      satis('tedarikciyeIade', 100, { cha_normal_Iade: 1, cha_tarihi: gun(3) }),
    ])).toEqual({ a1: odendi, a2: odenmedi(100), tedarikciyeIade: odendi });
    expect(durumlar([
      satis('f1', 100, { cha_tarihi: gun(1) }),
      satis('f2', 100, { cha_tarihi: gun(2) }),
      alis('musteridenIade', 100, { cha_normal_Iade: 1, cha_tarihi: gun(3) }),
    ])).toEqual({ f1: odendi, f2: odenmedi(100), musteridenIade: odendi });
  });

  it('7: masraf alış faturası (0 + cinsi 8) kuyrukta yer tutar, çıktıda yoktur', () => {
    expect(durumlar([
      satir('m1', { cha_evrak_tip: 0, cha_cinsi: 8, cha_tip: 1, cha_meblag: 100, cha_tarihi: gun(1) }),
      alis('a1', 100, { cha_tarihi: gun(2) }),
      tediye('o1', 100, { cha_tarihi: gun(3) }),
    ])).toEqual({ a1: odenmedi(100) });
  });

  it('8: aynı gün seri, sonra sıra, sonra id; girdi sırası sonucu değiştirmez', () => {
    const faturalar = [
      satis('f1', 10, { cha_evrakno_seri: 'A', cha_evrakno_sira: 2 }),
      satis('f2', 10, { cha_evrakno_seri: 'A', cha_evrakno_sira: '10' }),
      satis('f3', 10, { cha_evrakno_seri: 'B', cha_evrakno_sira: 1 }),
      satis('f4', 10, { cha_evrakno_seri: 'B', cha_evrakno_sira: 1 }),
    ];
    const odemeler = [1, 2, 3, 4].map(n => tahsilat(`o${n}`, 5, { cha_tarihi: gun(20) }));
    // 15 ödeme: f1 kapanır, f2 kısmi; f3 ve f4 açık.
    const beklenen = { f1: odendi, f2: kismi(5), f3: odenmedi(10), f4: odenmedi(10) };
    const uc = odemeler.slice(0, 3);
    expect(durumlar([...faturalar, ...uc])).toEqual(beklenen);
    expect(durumlar([...uc, ...faturalar].reverse())).toEqual(beklenen);
    expect(durumlar([faturalar[2], faturalar[0], ...uc, faturalar[3], faturalar[1]])).toEqual(beklenen);
    // 35'lik ödemede id ayırır: f3 kapanır, f4 kısmi.
    const yedi = [...odemeler, ...[5, 6, 7].map(n => tahsilat(`o${n}`, 5, { cha_tarihi: gun(20) }))];
    expect(durumlar([faturalar[3], faturalar[2], faturalar[1], faturalar[0], ...yedi]))
      .toEqual({ f1: odendi, f2: odendi, f3: odendi, f4: kismi(5) });
  });

  it('9: fazla ödeme → hepsi ödendi, açık hiç eksi değil', () => {
    const b = [satis('f1', 100), satis('f2', 50), tahsilat('o1', 1000)];
    expect(durumlar(b)).toEqual({ f1: odendi, f2: odendi });
    for (const k of odemeleriDagit(b).cariler.get(CARI) ?? []) expect(k.acikKurus).toBeGreaterThanOrEqual(0);
  });

  it('10: sıfır tutarlı fatura → ödendi', () => {
    expect(durumlar([satis('f1', 0)])).toEqual({ f1: odendi });
  });

  it.each([null, '', 'abc', NaN, -5, undefined])('11: tutarı bilinmeyen / eksi (%s) → yalnız o carinin durumu yok', (bozuk) => {
    const s = faturaOdemeDurumlari([
      satis('f1', 100),
      tahsilat('o1', bozuk),
      satis('f2', 100, { cha_kod: 'ORNEK-CARI-2' }),
    ]);
    expect(s).toEqual({ durumlar: { f2: odenmedi(100) }, bilinmeyenCari: 1 });
  });

  it.each([
    ['cha_tip 2', { cha_tip: 2 }],
    ['cha_tip null', { cha_tip: null }],
    ['tarih boş', { cha_tarihi: null }],
    ['tarih okunamıyor', { cha_tarihi: 'abc' }],
  ])('12: %s → cari bilinmiyor', (_ad, ek) => {
    expect(faturaOdemeDurumlari([satis('f1', 100), tahsilat('o1', 100, ek)])).toEqual({ durumlar: {}, bilinmeyenCari: 1 });
  });

  it('13: dövizli satır cariyi bilinmiyor yapar; 0 ve alan yok normaldir', () => {
    expect(faturaOdemeDurumlari([satis('f1', 100), tahsilat('o1', 100, { cha_d_cins: 1 })]))
      .toEqual({ durumlar: {}, bilinmeyenCari: 1 });
    expect(faturaOdemeDurumlari([satis('f1', 100, { cha_d_cins: 0 }), tahsilat('o1', 100)]))
      .toEqual({ durumlar: { f1: odendi }, bilinmeyenCari: 0 });
  });

  it('14: cari hesabı olmayan (cari_cins 2) aynı kodlu satır havuza girmez ve durum almaz', () => {
    // Satır bozuk tutar taşısa da cariyi bilinmiyor yapmaz: hiç hesaba girmez.
    const s = faturaOdemeDurumlari([
      satis('f1', 100),
      tahsilat('o1', 100, { cha_cari_cins: 2 }),
      satis('x1', null, { cha_cari_cins: '2' }),
    ]);
    expect(s).toEqual({ durumlar: { f1: odenmedi(100) }, bilinmeyenCari: 0 });
  });

  it('15: kuruş — 0,1 + 0,2 ödeme 0,3 faturayı kapatır; üç ondalık yuvarlanır; 1 kuruş açık «kısmi»', () => {
    expect(durumlar([satis('f1', 0.3), tahsilat('o1', 0.1), tahsilat('o2', 0.2)])).toEqual({ f1: odendi });
    // 437,675 → 437,68 (kayan nokta artığı 437,67'ye indirmez).
    expect(durumlar([satis('f1', 437.675), tahsilat('o1', 437.67)])).toEqual({ f1: kismi(0.01) });
    expect(durumlar([satis('f1', 2.5 * 175.07), tahsilat('o1', 437.67)])).toEqual({ f1: kismi(0.01) });
    expect(durumlar([satis('f1', 1.005), tahsilat('o1', 1)])).toEqual({ f1: kismi(0.01) });
    expect(durumlar([satis('f1', 100), tahsilat('o1', 99.99)])).toEqual({ f1: kismi(0.01) });
    // Öbür sınır: 1 kuruş ödenmiş fatura «ödenmedi» sayılmaz (tolerans yok).
    expect(durumlar([satis('f1', 100), tahsilat('o1', 0.01)])).toEqual({ f1: kismi(99.99) });
  });

  it('17: boş kodlu satır yok sayılır; kod kırpılır; boş (null) seri ile \'\' seri aynı yerdedir', () => {
    const s = faturaOdemeDurumlari([
      satis('b1', 100, { cha_kod: '' }),
      satis('b2', 100, { cha_kod: '   ' }),
      satis('b3', null, { cha_kod: null }),
      satis('f1', 100, { cha_kod: ' X ' }),
      tahsilat('o1', 100, { cha_kod: 'X' }),
    ]);
    expect(s).toEqual({ durumlar: { f1: odendi }, bilinmeyenCari: 0 });
    // null seri '' sayılır (sırayı sıra numarası belirler), «null» metni olsaydı «A»dan sonra gelirdi.
    expect(durumlar([
      satis('f2', 10, { cha_evrakno_seri: '', cha_evrakno_sira: 2 }),
      satis('f1', 10, { cha_evrakno_seri: null, cha_evrakno_sira: 1 }),
      satis('f3', 10, { cha_evrakno_seri: 'A', cha_evrakno_sira: 0 }),
      tahsilat('o1', 10),
    ])).toEqual({ f1: odendi, f2: odenmedi(10), f3: odenmedi(10) });
  });

  it('18: sayısal metin işlenir; boş cha_tip bilinmiyor; boş cari_cins / null d_cins «alan yok» gibidir', () => {
    expect(durumlar([satis('f1', '100', { cha_tip: '0' }), tahsilat('o1', '100', { cha_tip: '1' })]))
      .toEqual({ f1: odendi });
    expect(faturaOdemeDurumlari([satis('f1', 100, { cha_tip: '' })])).toEqual({ durumlar: {}, bilinmeyenCari: 1 });
    expect(faturaOdemeDurumlari([satis('f1', 100, { cha_cari_cins: '', cha_d_cins: null }), tahsilat('o1', 100)]))
      .toEqual({ durumlar: { f1: odendi }, bilinmeyenCari: 0 });
  });

  it('19: toplamlar farklıysa küçük taraf tümüyle kapanır, büyük tarafta en yeniler açık kalır', () => {
    expect(durumlar([
      satis('f1', 100, { cha_tarihi: gun(1) }),
      alis('a1', 150, { cha_tarihi: gun(2) }),
      satis('f2', 100, { cha_tarihi: gun(3) }),
      satis('f3', 100, { cha_tarihi: gun(4) }),
    ])).toEqual({ a1: odendi, f1: odendi, f2: kismi(50), f3: odenmedi(100) });
  });

  it('20: iade satırının kendisi de fatura evrakıdır ve durum alır', () => {
    expect(durumlar([satis('iade', 40, { cha_normal_Iade: 1 })])).toEqual({ iade: odenmedi(40) });
  });

  it('21: sırası bilinmeyen satır aynı gün ve seride sona gider; saat sırayı değiştirmez', () => {
    expect(durumlar([
      satis('a-sirasiz', 10, { cha_evrakno_sira: '' }),
      satis('z-sirali', 10, { cha_evrakno_sira: 999 }),
      tahsilat('o1', 10),
    ])).toEqual({ 'z-sirali': odendi, 'a-sirasiz': odenmedi(10) });
    expect(durumlar([
      satis('f1', 10, { cha_evrakno_sira: 1, cha_tarihi: '2026-01-10T18:00:00' }),
      satis('f2', 10, { cha_evrakno_sira: 2, cha_tarihi: '2026-01-10 08:00:00' }),
      tahsilat('o1', 10),
    ])).toEqual({ f1: odendi, f2: odenmedi(10) });
  });
});

describe('odemeleriDagit — bütün kalemler', () => {
  const veri: Belge[] = [
    satis('f1', 100.1), satis('f2', 250), tahsilat('o1', 75.55),
    satir('d1', { cha_evrak_tip: 29, cha_cinsi: 0, cha_tip: 1, cha_meblag: 12.34 }),
    alis('a1', 900, { cha_kod: 'ORNEK-CARI-2' }), tediye('o2', 1000, { cha_kod: 'ORNEK-CARI-2' }),
    satir('m1', { cha_kod: 'ORNEK-CARI-2', cha_evrak_tip: 0, cha_cinsi: 8, cha_tip: 1, cha_meblag: 33.33 }),
    satis('f3', 500, { cha_kod: 'ORNEK-CARI-3' }), alis('a2', 120.07, { cha_kod: 'ORNEK-CARI-3' }),
    satir('v1', { cha_kod: 'ORNEK-CARI-3', cha_evrak_tip: 57, cha_cinsi: 0, cha_tip: 0, cha_meblag: 0.01 }),
  ];

  it('16: her caride Σ açık(borç) − Σ açık(alacak) = Σ borç − Σ alacak (kuruş)', () => {
    const { cariler } = odemeleriDagit(veri);
    expect(cariler.size).toBe(3);
    for (const [kod, kalemler] of cariler) {
      const fark = (alan: 'tutarKurus' | 'acikKurus') => kalemler.reduce((t, k) => t + (k.tip === 0 ? k[alan] : -k[alan]), 0);
      expect(fark('acikKurus'), kod).toBe(fark('tutarKurus'));
      expect(kalemler.every(k => Number.isInteger(k.tutarKurus) && Number.isInteger(k.acikKurus)), kod).toBe(true);
      // Küçük taraf tümüyle kapanır.
      expect(kalemler.some(k => k.tip === 0 && k.acikKurus > 0) && kalemler.some(k => k.tip === 1 && k.acikKurus > 0), kod).toBe(false);
    }
  });

  it('22: fatura süzgeci dağıtımı değiştirmez; çıktı kalemlerin alt kümesidir', () => {
    const once = odemeleriDagit(veri);
    const { durumlar: cikti } = faturaOdemeDurumlari(veri);
    expect(odemeleriDagit(veri)).toEqual(once);
    const kalemler = new Map([...once.cariler.values()].flat().map(k => [k.id, k]));
    expect(kalemler.size).toBe(veri.length);
    expect(Object.keys(cikti).sort()).toEqual(['a1', 'a2', 'f1', 'f2', 'f3']);
    for (const [id, d] of Object.entries(cikti)) expect(d.acik).toBe((kalemler.get(id)?.acikKurus ?? NaN) / 100);
  });
});
