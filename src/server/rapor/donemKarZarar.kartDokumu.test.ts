// @vitest-environment node
/**
 * donemKarZarar.kartDokumu.test.ts — dönem brüt kârının stok kartı bazında dökümü (şartname kar-zarar karta göre döküm § 1.1
 * KD1–KD5, § 3 «Çekirdek»).
 * Test verisi uydurmadır.
 */
import { describe, expect, it } from 'vitest';
import { donemMaliyeti, type DonemMaliyetiGirdisi, type KartKalemi } from './donemKarZarar';

type Satir = Record<string, unknown>;
let no = 0;
const satir = (tip: number, evrak: number, iade: number) => (gun: string, miktar: unknown, tutar: unknown, ek: Satir = {}): Satir => ({
  sth_Guid: `g-${String(++no).padStart(5, '0')}`, sth_stok_kod: 'ORN-STOK-1', sth_tarih: gun ? `${gun}T00:00:00` : '',
  sth_tip: tip, sth_evraktip: evrak, sth_normal_iade: iade, sth_miktar: miktar, sth_tutar: tutar, ...ek,
});
const alis = satir(0, 3, 0);
const satis = satir(1, 4, 0);
const satisIadesi = satir(0, 3, 1);
const no_ = (seri: string, sira: unknown): Satir => ({ sth_evrakno_seri: seri, sth_evrakno_sira: sira });
const Q = { sth_evrakno_seri: 'Q' };
const kod = (n: number | string): Satir => ({ sth_stok_kod: `ORN-STOK-${n}` });

const DONEM = { yil: 2026, ay: 3 };
const hesapla = (hareketler: readonly Satir[], ek: Partial<DonemMaliyetiGirdisi> = {}) =>
  donemMaliyeti({ hareketler, donem: DONEM, kartDokumu: true, ...ek });
const kartlar = (hareketler: readonly Satir[], ek: Partial<DonemMaliyetiGirdisi> = {}): KartKalemi[] => {
  const k = hesapla(hareketler, ek).kartlar;
  if (!k) throw new Error('kart dökümü yok');
  return k;
};
const tek = (hareketler: readonly Satir[], ek: Partial<DonemMaliyetiGirdisi> = {}): KartKalemi => {
  const k = kartlar(hareketler, ek);
  expect(k).toHaveLength(1);
  return k[0];
};
const katmanToplami = (k: KartKalemi): number => k.katmanlar.reduce((t, x) => t + x.maliyet, 0) + (k.digerKatman ? k.digerKatman.maliyet : 0);
const SAYACLAR = ['maliyetliSatir', 'maliyetsizSatir', 'netiBilinmeyenSatir', 'maliyetsizSatisIadesi'] as const;
const TUTARLAR = ['smm', 'maliyetliSatisNeti', 'maliyetsizSatisNeti'] as const;
const toplam = (k: readonly KartKalemi[], alan: (typeof SAYACLAR)[number] | (typeof TUTARLAR)[number]): number =>
  k.reduce((t, x) => t + x[alan], 0);

/** Dört kart: maliyetli + iade, maliyetsiz, neti bilinmeyen, faturasız + kapalı. */
const karisik = (): Satir[] => [
  alis('2026-03-01', 10, 100), satis('2026-03-02', 4, 80), satisIadesi('2026-03-03', 1, 20), satis('2026-03-04', 2, 30, Q),
  satis('2026-03-02', 3, 45, kod(2)), satisIadesi('2026-03-03', 1, 15, kod(2)),
  alis('2026-03-01', 10, 70, kod(3)), satis('2026-03-02', 2, null, kod(3)), satis('2026-03-03', 2, 40, kod(3)),
  alis('2026-02-01', 10, 50, kod(4)), satis('2026-03-02', 1, 9, kod(4)), satis('2026-03-05', null, 5, kod(4)),
  satis('2026-04-01', 1, 99),
];

describe('tek hesap (KD2) ve etkisizlik (KD5)', () => {
  it('kart sayaçları ve tutarları dönem kovasıyla tam eşittir (tam temsil edilen örnek)', () => {
    const d = hesapla(karisik());
    const k = d.kartlar ?? [];
    expect(k).toHaveLength(4);
    expect(d.kartSayisi).toBe(4);
    expect(d.kartlarKesildi).toBe(false);
    for (const alan of [...SAYACLAR, ...TUTARLAR]) expect(toplam(k, alan), alan).toBe(d.donem[alan]);
  });

  it('kesirli örnekte tutar farkı en çok (kart sayısı + 1) × 0,005; sayaçlar tam', () => {
    const h: Satir[] = [];
    for (let i = 1; i <= 7; i++) h.push(alis('2026-03-01', 3, 10, kod(i)), satis('2026-03-02', 1, 3.337, kod(i)), satis('2026-03-03', 1, 4, kod(i)));
    const d = hesapla(h);
    const k = d.kartlar ?? [];
    for (const alan of TUTARLAR) expect(Math.abs(toplam(k, alan) - d.donem[alan])).toBeLessThanOrEqual((k.length + 1) * 0.005);
    for (const alan of SAYACLAR) expect(toplam(k, alan)).toBe(d.donem[alan]);
  });

  it('döküm istenmezse üç anahtar çıktıda yoktur; iki kipte donem / aylik / sayaclar birebir aynıdır', () => {
    const h = karisik();
    const acik = hesapla(h);
    for (const ek of [{ kartDokumu: false }, { kartDokumu: undefined }]) {
      const kapali = hesapla(h, ek);
      expect(Object.keys(kapali)).toEqual(['donem', 'aylik', 'sayaclar']);
      expect(acik.donem).toStrictEqual(kapali.donem);
      expect(acik.aylik).toStrictEqual(kapali.aylik);
      expect(acik.sayaclar).toStrictEqual(kapali.sayaclar);
    }
    expect(Object.keys(acik)).toEqual(['donem', 'aylik', 'sayaclar', 'kartlar', 'kartSayisi', 'kartlarKesildi']);
  });
});

describe('karta giren olaylar (KD2)', () => {
  it('yalnız seçili dönemin olayları girer (yıl ayına düşen ama aralık dışı satış girmez); dönem dışı alış katmanı listede görünür', () => {
    const k = tek(
      [alis('2025-11-01', 10, 100, no_('A', 1)), satis('2026-03-12', 2, 50), satis('2026-03-25', 3, 90), satis('2026-04-05', 1, 70)],
      { donem: { yil: 2026, ay: 3, aralik: { from: '2026-03-10', to: '2026-03-20' } } },
    );
    expect(k).toMatchObject({ smm: 20, maliyetliSatisNeti: 50, maliyetliMiktar: 2, maliyetliSatir: 1 });
    expect(k.katmanlar).toEqual([{ tur: 'alis', tarih: '2025-11-01', seri: 'A', sira: '1', miktar: 2, maliyet: 20 }]);
    expect(k.satislar).toHaveLength(1);
  });

  it('faturasız seri girmez; yalnız faturasız satışı ya da dönemde olayı olmayan kart listede yoktur', () => {
    const d = hesapla([
      alis('2026-03-01', 10, 100), satis('2026-03-02', 1, 30, Q), satisIadesi('2026-03-03', 1, 30, Q),
      alis('2026-03-01', 10, 100, kod(2)), satis('2026-04-02', 1, 30, kod(2)),
      alis('2026-03-01', 10, 100, kod(3)),
    ]);
    expect(d.kartlar).toEqual([]);
    expect(d.kartSayisi).toBe(0);
    expect(d.kartlarKesildi).toBe(false);
  });

  it('karışık kart: katman listesi yalnız maliyeti yazılan satışların parçalarını taşır ve toplamı maliyettir', () => {
    const k = tek([
      alis('2026-03-01', 2, 20, no_('A', 1)), alis('2026-03-02', 2, null, no_('A', 2)), alis('2026-03-03', 2, 60, no_('A', 3)),
      alis('2026-03-04', 4, 400, no_('A', 4)),
      satis('2026-03-05', 1, 50),                 // A1'den 10
      satis('2026-03-06', 1, 9, Q),               // A1'in kalanı: faturasız
      satis('2026-03-07', 3, 90),                 // A2 (bilinmiyor) + A3'ten 1: maliyetsiz
      satis('2026-03-08', 1, null),               // A3'ün kalanı: neti bilinmiyor
      satis('2026-03-09', 1, 150),                // A4'ten 100
    ]);
    expect(k).toMatchObject({
      smm: 110, maliyetliSatisNeti: 200, maliyetliMiktar: 2, maliyetliSatir: 2,
      maliyetsizSatisNeti: 90, maliyetsizMiktar: 3, maliyetsizSatir: 1, netiBilinmeyenSatir: 1, kapali: false, digerKatman: null,
    });
    expect(k.katmanlar.map(x => [x.sira, x.miktar, x.maliyet])).toEqual([['4', 1, 100], ['1', 1, 10]]);
    expect(katmanToplami(k)).toBe(k.smm);
    expect(k.satislar.map(x => [x.tarih, x.miktar, x.net, x.maliyet])).toEqual([['2026-03-05', 1, 50, 10], ['2026-03-09', 1, 150, 100]]);
  });

  it('kapalı kart: maliyet yok, katman ve satış listesi boş', () => {
    const k = tek([alis('2026-03-01', 10, 100), satis('2026-03-02', 2, 40), satis('2026-03-03', -1, 5)]);
    expect(k).toStrictEqual({
      kod: 'ORN-STOK-1', smm: 0, maliyetliSatisNeti: 0, maliyetsizSatisNeti: 40, maliyetliMiktar: 0, maliyetsizMiktar: 2,
      maliyetliSatir: 0, maliyetsizSatir: 1, netiBilinmeyenSatir: 0, maliyetsizSatisIadesi: 0, kapali: true,
      katmanlar: [], digerKatman: null, satislar: [], digerSatis: null,
    });
  });

  it('satış iadesi: miktar eksi, katmana ve satışlara yazılmaz; geri giren katman sonraki satışta «iade» görünür', () => {
    const k = tek([
      alis('2026-02-01', 1, 10), satis('2026-02-02', 1, 30),
      satisIadesi('2026-03-01', 1, 30, no_('IA', 7)), satis('2026-03-02', 1, 45), satisIadesi('2026-03-03', 1, 45, no_('IA', 8)),
      satisIadesi('2026-03-04', 1, 20, no_('IA', 9)),
    ]);
    // Satış 45/10; üç iade −95 net, −30 maliyet.
    expect(k).toMatchObject({ smm: -20, maliyetliSatisNeti: -50, maliyetliMiktar: -2, maliyetliSatir: 1 });
    expect(k.katmanlar).toStrictEqual([{ tur: 'iade', tarih: '2026-03-01', seri: 'IA', sira: '7', miktar: 1, maliyet: 10 }]);
    expect(k.satislar).toHaveLength(1);
    expect(k.digerSatis).toBeNull();
    expect(katmanToplami(k)).not.toBe(k.smm);       // iadenin değeri katmanlara yazılmaz
  });

  it('maliyeti bilinmeyen iade maliyetsiz miktarı eksiltir; neti bilinmeyen satır iki miktara da girmez', () => {
    const k = tek([satisIadesi('2026-03-01', 2, 40), satis('2026-03-02', 1, null)]);
    expect(k).toMatchObject({ maliyetliMiktar: 0, maliyetsizMiktar: -2, maliyetsizSatisNeti: -40, maliyetsizSatisIadesi: 1, netiBilinmeyenSatir: 1 });
  });
});

describe('tüketilen katmanlar (KD3)', () => {
  it('aynı evrak iki satışta tek satır; miktar ve maliyet toplanır', () => {
    const k = tek([alis('2026-03-01', 10, 100, no_('A', 1)), satis('2026-03-02', 2, 40), satis('2026-03-03', 3, 60)]);
    expect(k.katmanlar).toStrictEqual([{ tur: 'alis', tarih: '2026-03-01', seri: 'A', sira: '1', miktar: 5, maliyet: 50 }]);
  });

  it('anahtarda tür ve tarih vardır: aynı seri ve sıra farklı günde ya da iade katmanında ayrı satırdır', () => {
    const gunler = tek([alis('2026-03-01', 1, 10, no_('A', 1)), alis('2026-03-02', 1, 20, no_('A', 1)), satis('2026-03-03', 2, 50)]);
    expect(gunler.katmanlar.map(x => [x.tarih, x.maliyet])).toEqual([['2026-03-02', 20], ['2026-03-01', 10]]);
    const turler = tek([
      alis('2026-02-01', 1, 10), satis('2026-02-02', 1, 30),
      satisIadesi('2026-03-01', 1, 30, no_('A', 1)), alis('2026-03-01', 1, 20, no_('A', 1)), satis('2026-03-02', 2, 80),
    ]);
    expect(turler.katmanlar.map(x => [x.tur, x.maliyet])).toEqual([['alis', 20], ['iade', 10]]);
  });

  it('aynı günde iki sırasız alış iki satırdır; anahtarda sıra vardır', () => {
    for (const sira of ['', null]) {
      const k = tek([alis('2026-03-01', 1, 10, no_('A', sira)), alis('2026-03-01', 1, 20, no_('A', sira)), satis('2026-03-02', 2, 50)]);
      expect(k.katmanlar.map(x => x.maliyet)).toEqual([20, 10]);
    }
    const k = tek([alis('2026-03-01', 1, 10, no_('A', 1)), alis('2026-03-01', 1, 20, no_('A', 2)), satis('2026-03-02', 2, 50)]);
    expect(k.katmanlar.map(x => [x.sira, x.maliyet])).toEqual([['2', 20], ['1', 10]]);
  });

  it('`fatUid`: tek faturada dolu (kırpılmış, küçük harf); hiçbiri dolu değilse alan yok; iade katmanında yok', () => {
    const k = (a: Satir, b: Satir) => tek([
      alis('2026-03-01', 1, 10, { ...no_('A', 1), ...a }), alis('2026-03-01', 1, 10, { ...no_('A', 1), ...b }), satis('2026-03-02', 2, 50),
    ]).katmanlar;
    expect(k({ sth_fat_uid: ' ORN-KIMLIK-1 ' }, { sth_fat_uid: 'orn-kimlik-1' })).toEqual([expect.objectContaining({ fatUid: 'orn-kimlik-1' })]);
    expect(Object.keys(k({}, { sth_fat_uid: ' ' })[0])).not.toContain('fatUid');
    const iade = tek([
      alis('2026-02-01', 1, 10, { sth_fat_uid: 'ORN-KIMLIK-1' }), satis('2026-02-02', 1, 30),
      satisIadesi('2026-03-01', 1, 30, { sth_fat_uid: 'ORN-KIMLIK-2' }), satis('2026-03-02', 1, 45),
    ]).katmanlar;
    expect(iade.map(x => [x.tur, Object.keys(x).includes('fatUid')])).toEqual([['iade', false]]);
  });

  it('`fatUid` karışıkta yok: farklı kimlik ya da biri boş, iki satır sırasıyla da', () => {
    for (const [a, b] of [['ORN-KIMLIK-1', 'ORN-KIMLIK-2'], ['ORN-KIMLIK-2', 'ORN-KIMLIK-1'], ['ORN-KIMLIK-1', ''], ['', 'ORN-KIMLIK-1']]) {
      const k = tek([
        alis('2026-03-01', 1, 10, { ...no_('A', 1), sth_fat_uid: a, sth_Guid: 'a' }),
        alis('2026-03-01', 1, 10, { ...no_('A', 1), sth_fat_uid: b, sth_Guid: 'b' }), satis('2026-03-02', 2, 50),
      ]);
      expect(Object.keys(k.katmanlar[0]), `${a}|${b}`).not.toContain('fatUid');
    }
  });

  it('en çok 5 katman, maliyete göre büyükten küçüğe (eşitlikte tarih); kalanı `digerKatman`', () => {
    const tutarlar = [3, 9, 1, 7, 9, 5, 2, 4];
    const h = tutarlar.map((t, i) => alis(`2026-03-0${i + 1}`, 1, t, no_('A', i + 1)));
    const k = tek([...h, satis('2026-03-20', tutarlar.length, 100)]);
    expect(k.katmanlar.map(x => [x.maliyet, x.sira])).toEqual([[9, '2'], [9, '5'], [7, '4'], [5, '6'], [4, '8']]);
    expect(k.digerKatman).toEqual({ adet: 3, maliyet: 6 });
    expect(katmanToplami(k)).toBe(k.smm);
    const bes = tek([...h.slice(0, 5), satis('2026-03-20', 5, 100)]);
    expect(bes.katmanlar).toHaveLength(5);
    expect(bes.digerKatman).toBeNull();
  });
});

describe('en düşük kârlı satışlar (KD3b)', () => {
  it('net − maliyet artan, eşitlikte tarih / seri / sıra / guid; en çok 5; kalanı `digerSatis`; maliyetsiz ve neti bilinmeyen yok', () => {
    const k = tek([
      alis('2026-03-01', 8, 80),
      satis('2026-03-09', 1, 50), satis('2026-03-08', 1, 4), satis('2026-03-07', 1, 30),
      satis('2026-03-06', 1, 12, no_('S', 2)), satis('2026-03-06', 1, 12, no_('S', 1)), satis('2026-03-05', 1, 12, no_('T', 1)),
      satis('2026-03-10', 1, 100), satis('2026-03-11', 1, null), satis('2026-03-12', 5, 500),
    ]);
    expect(k.satislar.map(x => [x.tarih, x.seri, x.sira, x.net - x.maliyet])).toEqual([
      ['2026-03-08', '', '', -6], ['2026-03-05', 'T', '1', 2], ['2026-03-06', 'S', '1', 2], ['2026-03-06', 'S', '2', 2], ['2026-03-07', '', '', 20],
    ]);
    expect(k.satislar[0]).toStrictEqual({ tarih: '2026-03-08', seri: '', sira: '', miktar: 1, net: 4, maliyet: 10 });
    expect(k.digerSatis).toEqual({ adet: 2, net: 150, maliyet: 20 });
  });
});

describe('sıra ve sınır (KD4)', () => {
  it('önce maliyetli kartlar brüt kâra göre artan, sonra kalanlar maliyetsiz satış netine göre azalan; eşitlikte kod', () => {
    const k = kartlar([
      // Maliyetli öbek
      alis('2026-03-01', 1, 10, kod('B')), satis('2026-03-02', 1, 30, kod('B')),
      alis('2026-03-01', 1, 10, kod('A')), satis('2026-03-02', 1, 30, kod('A')),
      alis('2026-03-01', 1, 90, kod('Z')), satis('2026-03-02', 1, 30, kod('Z')),
      // Maliyeti 0 olan maliyetli iade (net ve miktar eksi)
      alis('2026-02-01', 1, 0, kod('I')), satis('2026-02-02', 1, 5, kod('I')), satisIadesi('2026-03-02', 1, 0, kod('I')),
      // İkinci öbek
      satis('2026-03-02', 1, null, kod('N')),
      satisIadesi('2026-03-02', 1, 40, kod('R')),
      satis('2026-03-02', 1, 70, kod('S')),
      satis('2026-03-02', 1, 70, kod('M')),
    ]);
    expect(k.map(x => x.kod.slice('ORN-STOK-'.length))).toEqual(['Z', 'I', 'A', 'B', 'M', 'S', 'N', 'R']);
  });

  it('maliyetli satışı ve iadesi birbirini götüren kart maliyetli öbektedir', () => {
    const k = kartlar([
      satis('2026-03-02', 1, 70, kod('A')),
      alis('2026-03-01', 1, 10, kod('B')), satis('2026-03-02', 1, 30, kod('B')), satisIadesi('2026-03-03', 1, 30, kod('B')),
    ]);
    expect(k.map(x => x.kod)).toEqual(['ORN-STOK-B', 'ORN-STOK-A']);
  });

  it('en çok 500 kart: fazlası listenin sonundan kesilir', () => {
    const h: Satir[] = [];
    for (let i = 0; i < 501; i++) h.push(satis('2026-03-02', 1, 1000 - i, kod(String(i).padStart(3, '0'))));
    const d = hesapla(h);
    expect(d.kartlar).toHaveLength(500);
    expect(d.kartSayisi).toBe(501);
    expect(d.kartlarKesildi).toBe(true);
    expect(d.kartlar?.[499].kod).toBe('ORN-STOK-499');
    expect(d.donem.maliyetsizSatir).toBe(501);
    const tam = hesapla(h.slice(0, 500));
    expect([tam.kartSayisi, tam.kartlarKesildi]).toEqual([500, false]);
  });

  it('para 2, miktar 4 haneye yuvarlanır', () => {
    const k = tek([alis('2026-03-01', 3, 10), satis('2026-03-02', 0.33333, 1.005001), satis('2026-03-03', 0.33333, 1)]);
    expect([k.smm, k.maliyetliSatisNeti, k.maliyetliMiktar]).toEqual([2.22, 2.01, 0.6667]);
    expect(k.katmanlar[0].maliyet).toBe(2.22);
    expect(k.satislar.every(x => x.miktar === 0.3333 && x.maliyet === 1.11)).toBe(true);
  });

  it('girdi karıştırılınca aynı döküm', () => {
    const h = karisik();
    expect(hesapla([...h].reverse()).kartlar).toStrictEqual(hesapla(h).kartlar);
  });
});
