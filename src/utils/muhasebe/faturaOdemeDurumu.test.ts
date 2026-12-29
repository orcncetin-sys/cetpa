/**
 * faturaOdemeDurumu — «eskiden yeniye» ödeme dağıtımı (şartname «Faturalar: ödeme durumu» § 2.1, OD0–OD9).
 * Veri uydurmadır. `cha_tarihi` saat dilimi eki TAŞIMAZ: sonuç koşucunun saat diliminden bağımsız kalır.
 */
import { describe, it, expect } from 'vitest';
import { faturaOdemeAyrintisi, faturaOdemeDurumlari, odemeleriDagit } from './faturaOdemeDurumu';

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

// Fatura Detayı'ndaki ödeme kalemleri (şartname «Faturalar — … ödeme kalemi» § 1.2, OK1–OK2).
describe('faturaOdemeAyrintisi — faturayı kapatan kayıtlar', () => {
  const uc = [
    satis('f1', 100, { cha_tarihi: gun(1) }),
    satis('f2', 200, { cha_tarihi: gun(2) }),
    satis('f3', 300, { cha_tarihi: gun(3) }),
    tahsilat('o1', 150, { cha_tarihi: gun(20) }),
    tahsilat('o2', 100, { cha_tarihi: gun(21) }),
  ];

  it('1: üç fatura + iki ödeme → her faturaya düşen kalemler ve paylar, eskiden yeniye', () => {
    expect(faturaOdemeAyrintisi(uc, 'f1')).toStrictEqual({ durum: 'odendi', tutar: 100, acik: 0, odenen: 100, kalemler: [{ id: 'o1', tutar: 100 }] });
    expect(faturaOdemeAyrintisi(uc, 'f2')).toStrictEqual({ durum: 'kismi', tutar: 200, acik: 50, odenen: 150, kalemler: [{ id: 'o1', tutar: 50 }, { id: 'o2', tutar: 100 }] });
    expect(faturaOdemeAyrintisi(uc, 'f3')).toStrictEqual({ durum: 'odenmedi', tutar: 300, acik: 300, odenen: 0, kalemler: [] });
    // Girdi sırası sonucu değiştirmez.
    expect(faturaOdemeAyrintisi([...uc].reverse(), 'f2')).toStrictEqual(faturaOdemeAyrintisi(uc, 'f2'));
  });

  it('2: bir ödeme iki faturaya bölünür', () => {
    const v = [satis('f1', 60, { cha_tarihi: gun(1) }), satis('f2', 60, { cha_tarihi: gun(2) }), tahsilat('o1', 100, { cha_tarihi: gun(3) })];
    expect(faturaOdemeAyrintisi(v, 'f1')?.kalemler).toEqual([{ id: 'o1', tutar: 60 }]);
    expect(faturaOdemeAyrintisi(v, 'f2')?.kalemler).toEqual([{ id: 'o1', tutar: 40 }]);
  });

  it('3: faturadan önce tarihli ödeme kalem olarak görünür', () => {
    expect(faturaOdemeAyrintisi([tahsilat('o1', 100, { cha_tarihi: gun(1) }), satis('f1', 100, { cha_tarihi: gun(20) })], 'f1'))
      .toMatchObject({ durum: 'odendi', kalemler: [{ id: 'o1', tutar: 100 }] });
  });

  it('4: fatura olmayan eski borç ödemeyi önce tüketir; o ödeme faturanın kalemlerinde görünmez', () => {
    const v = [
      satir('d1', { cha_evrak_tip: 29, cha_cinsi: 0, cha_tip: 0, cha_meblag: 80, cha_tarihi: gun(1) }),
      satis('f1', 100, { cha_tarihi: gun(2) }),
      tahsilat('o1', 80, { cha_tarihi: gun(3) }),
      tahsilat('o2', 20, { cha_tarihi: gun(4) }),
    ];
    expect(faturaOdemeAyrintisi(v, 'f1')).toStrictEqual({ durum: 'kismi', tutar: 100, acik: 80, odenen: 20, kalemler: [{ id: 'o2', tutar: 20 }] });
  });

  it('5: alış faturası + tediye', () => {
    expect(faturaOdemeAyrintisi([alis('a1', 100), tediye('o1', 40)], 'a1'))
      .toStrictEqual({ durum: 'kismi', tutar: 100, acik: 60, odenen: 40, kalemler: [{ id: 'o1', tutar: 40 }] });
  });

  it('6: mahsupta karşı yöndeki fatura kalem olarak görünür', () => {
    const v = [satis('f1', 500), alis('a1', 500)];
    expect(faturaOdemeAyrintisi(v, 'f1')?.kalemler).toEqual([{ id: 'a1', tutar: 500 }]);
    expect(faturaOdemeAyrintisi(v, 'a1')?.kalemler).toEqual([{ id: 'f1', tutar: 500 }]);
  });

  it('7: OK2 — üç carili veri kümesinde HER kalem için eşleştirme açığı = havuz açığı ve Σ pay = tutar − açık', () => {
    const c2 = { cha_kod: 'ORNEK-CARI-2' };
    const c3 = { cha_kod: 'ORNEK-CARI-3' };
    // Her satır fatura evrakıdır (cinsi 6); fatura olmayan yön de sorgulanabilsin diye ayrıca fatura olmayan satırlar var.
    const veri = [
      satis('f1', 100.1, { cha_tarihi: gun(1) }), satis('f2', 250, { cha_tarihi: gun(4) }), tahsilat('o1', 75.55, { cha_tarihi: gun(2) }),
      satir('d1', { cha_evrak_tip: 29, cha_cinsi: 0, cha_tip: 1, cha_meblag: 12.34, cha_tarihi: gun(3) }),
      tahsilat('o2', 0, { cha_tarihi: gun(1) }), tahsilat('o3', 50.2, { cha_tarihi: gun(9) }),
      alis('a1', 900, c2), tediye('o4', 1000, c2), satis('f4', 0, c2),
      satir('m1', { ...c2, cha_evrak_tip: 0, cha_cinsi: 8, cha_tip: 1, cha_meblag: 33.33 }),
      satis('f3', 500, c3), alis('a2', 120.07, c3),
      satir('v1', { ...c3, cha_evrak_tip: 57, cha_cinsi: 0, cha_tip: 0, cha_meblag: 0.01 }),
    ];
    const kalemler = [...odemeleriDagit(veri).cariler.values()].flat();
    expect(kalemler).toHaveLength(veri.length);
    const durumHaritasi = durumlar(veri);
    let sinanan = 0;
    for (const k of kalemler) {
      // Eşleştirme açığı her kalemde ölçülsün diye sorulan satır fatura evrakı yapılır (tutar, yön ve sıra aynı kalır).
      const faturaYapilmis = veri.map(h => (h.id === k.id ? { ...h, cha_evrak_tip: 63 } : h));
      const a = faturaOdemeAyrintisi(faturaYapilmis, k.id);
      expect(a, k.id).not.toBeNull();
      // Aşağıdaki `a!`: null olmadığı bir üst satırda sınandı.
      expect(Math.round(a!.acik * 100), k.id).toBe(k.acikKurus);
      expect(a!.kalemler.reduce((t, x) => t + Math.round(x.tutar * 100), 0), k.id).toBe(k.tutarKurus - k.acikKurus);
      expect(Math.round(a!.odenen * 100), k.id).toBe(k.tutarKurus - k.acikKurus);
      expect(a!.kalemler.every(x => x.tutar > 0), k.id).toBe(true);
      sinanan++;
    }
    expect(sinanan).toBe(veri.length);
    for (const [id, d] of Object.entries(durumHaritasi)) {
      expect(faturaOdemeAyrintisi(veri, id), id).toMatchObject(d);
    }
  });

  it('7b: ayrıntı hesabı dağıtımı ve durumları değiştirmez', () => {
    const once = { d: odemeleriDagit(uc), s: faturaOdemeDurumlari(uc) };
    faturaOdemeAyrintisi(uc, 'f2');
    expect({ d: odemeleriDagit(uc), s: faturaOdemeDurumlari(uc) }).toEqual(once);
  });

  it('8: bilinmeyen cari, fatura olmayan id, bulunamayan id, cari hesabı olmayan satır → null', () => {
    expect(faturaOdemeAyrintisi([satis('f1', 100), tahsilat('o1', null)], 'f1')).toBeNull();
    expect(faturaOdemeAyrintisi(uc, 'o1')).toBeNull();
    expect(faturaOdemeAyrintisi(uc, 'yok')).toBeNull();
    expect(faturaOdemeAyrintisi([satis('f1', 100, { cha_cari_cins: 2 }), satis('f2', 100)], 'f1')).toBeNull();
  });

  it('9: kuruş — paylar tam kuruştan gelir, toplamı tutarı aşmaz', () => {
    const v = [satis('f1', 0.3), tahsilat('o1', 0.1), tahsilat('o2', 0.1), tahsilat('o3', 0.7)];
    const a = faturaOdemeAyrintisi(v, 'f1');
    expect(a).toStrictEqual({ durum: 'odendi', tutar: 0.3, acik: 0, odenen: 0.3, kalemler: [{ id: 'o1', tutar: 0.1 }, { id: 'o2', tutar: 0.1 }, { id: 'o3', tutar: 0.1 }] });
    // `a!`: null olsaydı yukarıdaki `toStrictEqual` düşerdi.
    expect(a!.kalemler.reduce((t, x) => t + Math.round(x.tutar * 100), 0)).toBe(30);
  });

  it('10: sıfır tutarlı fatura → ödendi, kalem yok; sıfır tutarlı kayıtlar döngüyü tıkamaz', () => {
    const v = [satis('f0', 0, { cha_tarihi: gun(1) }), tahsilat('o0', 0, { cha_tarihi: gun(1) }), satis('f1', 10, { cha_tarihi: gun(2) }), tahsilat('o1', 10, { cha_tarihi: gun(2) })];
    expect(faturaOdemeAyrintisi(v, 'f0')).toStrictEqual({ durum: 'odendi', tutar: 0, acik: 0, odenen: 0, kalemler: [] });
    expect(faturaOdemeAyrintisi(v, 'f1')?.kalemler).toEqual([{ id: 'o1', tutar: 10 }]);
  });
});
