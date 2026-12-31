// @vitest-environment node
/**
 * donemKarZarar.test.ts — dönem maliyeti (FIFO) ve Mikro gideri saf çekirdeği (30.12.2026; şartname kar-zarar v3.1 § 1.1 DM1–DM10,
 * § 1.2 GD1–GD5, § 3 «Çekirdek» ve «Gider»).
 * Test verisi uydurmadır.
 */
import { describe, expect, it } from 'vitest';
import { donemMaliyeti, faturaGunleriHaritasi, mikroGideri, type DonemKalemi, type DonemMaliyetiGirdisi, type MikroGideriGirdisi } from './donemKarZarar';
import { faturaToplamlari } from '../../lib/stokFiyat';

type Satir = Record<string, unknown>;
let no = 0;
const satir = (tip: number, evrak: number, iade: number) => (gun: string, miktar: unknown, tutar: unknown, ek: Satir = {}): Satir => ({
  sth_Guid: `g-${String(++no).padStart(4, '0')}`, sth_stok_kod: 'ORN-STOK-1', sth_tarih: gun ? `${gun}T00:00:00` : '',
  sth_tip: tip, sth_evraktip: evrak, sth_normal_iade: iade, sth_miktar: miktar, sth_tutar: tutar, ...ek,
});
const alis = satir(0, 3, 0);
const satis = satir(1, 4, 0);
const alisIadesi = satir(1, 4, 1);
const satisIadesi = satir(0, 3, 1);
const no_ = (seri: string, sira: unknown): Satir => ({ sth_evrakno_seri: seri, sth_evrakno_sira: sira });
const Q = { sth_evrakno_seri: 'Q' };

const hesapla = (hareketler: readonly Satir[], ek: Partial<DonemMaliyetiGirdisi> = {}) =>
  donemMaliyeti({ hareketler, donem: { yil: 2026, ay: 3 }, ...ek });
const BOS: DonemKalemi = {
  smm: 0, maliyetliSatisNeti: 0, maliyetsizSatisNeti: 0, maliyetliSatir: 0, maliyetsizSatir: 0, netiBilinmeyenSatir: 0,
  maliyetsizSatisIadesi: 0, okunamayanSatir: 0, faturasiz: { maliyet: 0, satir: 0, maliyetsizSatir: 0 },
};
const kalem = (k: Partial<DonemKalemi>): DonemKalemi => ({ ...BOS, ...k });
/** Sabit karıştırma (rastgele değil): girdi sırasının sonucu değiştirmediği üç ayrı dizilişle sınanır. */
const karisimlar = <T,>(l: readonly T[]): T[][] => [[...l].reverse(), [...l.slice(1), ...l.slice(0, 1)], [...l].sort((_, b) => (l.indexOf(b) % 2 ? 1 : -1))];

describe('katman ve satış (DM4, DM5)', () => {
  it('tek katman, tek satış', () => {
    const d = hesapla([alis('2026-03-01', 10, 100), satis('2026-03-05', 4, 80)]);
    expect(d.donem).toEqual(kalem({ smm: 40, maliyetliSatisNeti: 80, maliyetliSatir: 1 }));
  });

  it('iki katman: en eski önce tüketilir', () => {
    const d = hesapla([alis('2026-03-02', 10, 500), alis('2026-03-01', 10, 100), satis('2026-03-05', 12, 900)]);
    expect(d.donem.smm).toBe(200);      // 10 × 10 + 2 × 50
  });

  it('katman biterse satır maliyetsizdir: karşılanan bölüm toplama GİRMEZ ama katman yine tüketilir', () => {
    const d = hesapla([
      alis('2026-03-01', 10, 100), satis('2026-03-02', 15, 300), alis('2026-03-03', 5, 100), satis('2026-03-04', 5, 90),
    ]);
    // İlk satış 10'u karşılanır (maliyeti sayılmaz, katman biter); ikinci satış yeni katmandan 20'den.
    expect(d.donem).toEqual(kalem({ smm: 100, maliyetliSatisNeti: 90, maliyetliSatir: 1, maliyetsizSatisNeti: 300, maliyetsizSatir: 1 }));
  });

  it('maliyeti bilinmeyen katmana dokunan satış maliyetsizdir; katman yine tüketilir', () => {
    const d = hesapla([
      alis('2026-03-01', 5, 50), alis('2026-03-02', 5, null), alis('2026-03-03', 5, 100),
      satis('2026-03-04', 7, 210), satis('2026-03-05', 3, 60), satis('2026-03-06', 2, 70),
    ]);
    // 7 = 5 bilinen + 2 bilinmeyen; 3 = bilinmeyenin kalanı; 2 = 20'lik katman.
    expect(d.donem).toEqual(kalem({ smm: 40, maliyetliSatisNeti: 70, maliyetliSatir: 1, maliyetsizSatisNeti: 270, maliyetsizSatir: 2 }));
    expect(d.sayaclar).toMatchObject({ bilinmeyenKatman: 1, kapaliKart: 0 });
  });

  it('iskontosu tutarından büyük ve masrafı farkı kapatan alış (neti artı ama çözüm ok değil) bilinmeyen katmandır', () => {
    const d = hesapla([alis('2026-03-01', 5, 100, { sth_iskonto1: 150, sth_masraf1: 80 }), satis('2026-03-02', 1, 50)]);
    expect(d.donem).toEqual(kalem({ maliyetsizSatisNeti: 50, maliyetsizSatir: 1 }));
    expect(d.sayaclar.bilinmeyenKatman).toBe(1);
  });

  it('neti bilinmeyen alış kartı KAPATMAZ: önceki katmandan satış maliyetlidir', () => {
    const d = hesapla([alis('2026-03-01', 5, 50), alis('2026-03-02', 5, -10), satis('2026-03-03', 5, 90)]);
    expect(d.donem).toEqual(kalem({ smm: 50, maliyetliSatisNeti: 90, maliyetliSatir: 1 }));
    expect(d.sayaclar.kapaliKart).toBe(0);
  });

  it('satır neti döküm tanımıdır: iskonto düşer, masraf eklenir; başlık toplamı (faturaToplamlari) hakemlik eder', () => {
    expect(hesapla([alis('2026-03-01', 10, 100, { sth_iskonto1: 20, sth_masraf1: 5 }), satis('2026-03-02', 10, 200)]).donem.smm).toBe(85);
    const h = [alis('2026-03-01', 10, 1000, { ...no_('A', 5), sth_vergi: 180 }), satis('2026-03-02', 10, 2000)];
    expect(hesapla(h).donem.smm).toBe(900);
    const toplamlar = faturaToplamlari([{ cha_evrakno_seri: 'A', cha_evrakno_sira: 5, cha_tip: 1, cha_meblag: 1180 }]);
    expect(hesapla(h, { faturaToplamlari: toplamlar }).donem.smm).toBe(1000);
  });
});

describe('sıra (DM3)', () => {
  it('aynı gün: sıra numarası artan (sayısal), sayı olmayan sıra EN ÖNDE; eşit sırada seri artan — dökümün sırasının tersi', () => {
    const ilk = (a: Satir, b: Satir) => hesapla([a, b, satis('2026-03-02', 1, 100)]).donem.smm;
    expect(ilk(alis('2026-03-01', 1, 10, no_('A', 10)), alis('2026-03-01', 1, 20, no_('B', 9)))).toBe(20);
    expect(ilk(alis('2026-03-01', 1, 10, no_('B', 7)), alis('2026-03-01', 1, 20, no_('A', 7)))).toBe(20);
    expect(ilk(alis('2026-03-01', 1, 10, no_('A', 1)), alis('2026-03-01', 1, 20, no_('A', 'x')))).toBe(20);
  });

  it('eşit (gün, sıra, seri) katmanlarda en küçük sth_Guid öndedir (sırasız satırlar ve bilinen + bilinmeyen dâhil)', () => {
    const a = alis('2026-03-01', 1, 20, { sth_Guid: 'b' });
    const b = alis('2026-03-01', 1, 10, { sth_Guid: 'a' });
    for (const h of [[a, b], [b, a]]) expect(hesapla([...h, satis('2026-03-02', 1, 100)]).donem.smm).toBe(10);
    // Aynı faturada bilinen (birleşik; en küçük Guid 'c') ve bilinmeyen ('a') katman: bilinmeyen öndedir.
    const h = [alis('2026-03-01', 1, 10, { ...no_('A', 1), sth_Guid: 'c' }), alis('2026-03-01', 1, null, { ...no_('A', 1), sth_Guid: 'a' })];
    expect(hesapla([...h, satis('2026-03-02', 1, 100)]).donem.maliyetsizSatir).toBe(1);
    // Birleşik katmanın anahtarı satırlarının EN KÜÇÜĞÜdür (ilk gelenin değil).
    const k = [alis('2026-03-01', 1, 10, { ...no_('A', 1), sth_Guid: 'z' }), alis('2026-03-01', 1, null, { ...no_('A', 1), sth_Guid: 'm' }),
      alis('2026-03-01', 1, 10, { ...no_('A', 1), sth_Guid: 'b' })];
    expect(hesapla([...k, satis('2026-03-02', 2, 100)]).donem.smm).toBe(20);
  });

  it('aynı gün alış + satış: alış önce işlenir', () => {
    expect(hesapla([satis('2026-03-01', 2, 50), alis('2026-03-01', 2, 20)]).donem.smm).toBe(20);
  });

  it('aynı gün alış iadesi satıştan ÖNCE işlenir (maliyet sıraya göre değişir)', () => {
    const d = hesapla([
      alis('2026-03-01', 10, 10), alis('2026-03-02', 10, 50), satis('2026-03-03', 15, 300), alisIadesi('2026-03-03', 10, 50),
    ]);
    // Satış önce olsaydı 35 maliyetli çıkardı; iade önce olduğu için yalnız 10 adet kalır ve satır maliyetsizdir.
    expect(d.donem).toEqual(kalem({ maliyetsizSatisNeti: 300, maliyetsizSatir: 1 }));
    expect(d.sayaclar.karsilanmayanAlisIadesi).toBe(0);
  });

  it('aynı gün satış + satış iadesi: satış önce; iade o satışın birimiyle girer', () => {
    const d = hesapla([
      alis('2026-03-01', 1, 10), alis('2026-03-02', 9, 450), satisIadesi('2026-03-03', 1, 30), satis('2026-03-03', 2, 100),
    ]);
    // Satış 10 + 50 = 60 (birim 30); iade 30 düşer.
    expect(d.donem).toEqual(kalem({ smm: 30, maliyetliSatisNeti: 70, maliyetliSatir: 1 }));
  });

  it('girdi karıştırılınca AYNI sonuç (aynı faturada farklı fiyatlı satırlar; aynı faturada bilinen + bilinmeyen + bilinen)', () => {
    const h = [
      alis('2026-03-01', 2, 10, no_('A', 1)), alis('2026-03-01', 2, null, no_('A', 1)), alis('2026-03-01', 2, 50, no_('A', 1)),
      alis('2026-03-02', 4, 400, no_('A', 2)), alis('2026-03-02', 4, 4000, no_('B', 2)),
      satis('2026-03-03', 3, 90, no_('S', 1)), satis('2026-03-03', 1, 20, no_('S', 1)), satis('2026-03-03', 6, 700, no_('S', 2)),
      satisIadesi('2026-03-04', 1, 15, no_('S', 1)), alisIadesi('2026-03-04', 3, 1), alisIadesi('2026-03-04', 9, 1), satis('2026-03-05', 2, 80),
    ];
    const beklenen = hesapla(h);
    for (const k of karisimlar(h)) expect(hesapla(k)).toEqual(beklenen);
  });

  it('satış olaylarının gün içi sırası: sıra numarası (sayı olmayan SONDA), seri — iade en son satırın birimini alır', () => {
    const d = (sonSatis: Satir, ilkSatis: Satir) => hesapla([
      alis('2026-02-01', 1, 10), alis('2026-02-02', 1, 30), sonSatis, ilkSatis, satisIadesi('2026-03-04', 1, 0),
    ], { donem: { yil: 2026, ay: 3 } }).donem.smm;
    expect(d(satis('2026-02-03', 1, 1, no_('S', 2)), satis('2026-02-03', 1, 1, no_('S', 10)))).toBe(-30);
    expect(d(satis('2026-02-03', 1, 1, no_('S', 'x')), satis('2026-02-03', 1, 1, no_('S', 9)))).toBe(-30);   // 'x' sonda: en son = 30'luk katman
    expect(d(satis('2026-02-03', 1, 1, no_('B', 1)), satis('2026-02-03', 1, 1, no_('A', 1)))).toBe(-30);
  });
});

describe('birleşik katman (DM4)', () => {
  it('aynı (gün, seri, sıra) iki alış satırı TEK katmandır; sırası boş satır birleştirilmez', () => {
    const h = (ek: Satir) => [alis('2026-03-01', 10, 10, { ...ek, sth_Guid: 'a' }), alis('2026-03-01', 10, 30, { ...ek, sth_Guid: 'b' }), satis('2026-03-02', 10, 99)];
    expect(hesapla(h(no_('A', 1))).donem.smm).toBe(20);
    expect(hesapla(h(no_('A', ''))).donem.smm).toBe(10);
  });

  it('aynı faturada bilinen + neti bilinmeyen + bilinen satır: bilinenler birleşir, kısmi satış bilinen katmandan', () => {
    const h = [
      alis('2026-03-01', 4, 40, { ...no_('A', 1), sth_Guid: 'a' }), alis('2026-03-01', 4, null, { ...no_('A', 1), sth_Guid: 'b' }),
      alis('2026-03-01', 4, 120, { ...no_('A', 1), sth_Guid: 'c' }), satis('2026-03-02', 6, 99),
    ];
    expect(hesapla(h).donem.smm).toBe(120);       // 8 adet 160 → birim 20
    for (const k of karisimlar(h)) expect(hesapla(k).donem.smm).toBe(120);
  });
});

describe('alış iadesi (DM6)', () => {
  it('en yeni katmandan başa doğru düşülür', () => {
    const d = hesapla([alis('2026-03-01', 5, 5), alis('2026-03-02', 5, 50), alisIadesi('2026-03-03', 6, 1), satis('2026-03-04', 4, 99)]);
    expect(d.donem.smm).toBe(4);
    expect(d.sayaclar.karsilanmayanAlisIadesi).toBe(0);
  });

  it('gününden sonraki katmana dokunmaz; karşılanmayan iade ADET olarak sayılır', () => {
    const d = hesapla([alis('2026-03-01', 5, 5), alisIadesi('2026-03-02', 8, 1), alis('2026-03-03', 5, 50), satis('2026-03-04', 5, 99)]);
    expect(d.donem.smm).toBe(50);
    expect(d.sayaclar.karsilanmayanAlisIadesi).toBe(1);
  });

  it('karşılanmayan iade sayısı satır sırasından bağımsızdır', () => {
    const h = [alis('2026-03-01', 6, 6), alisIadesi('2026-03-02', 5, 1, no_('I', 1)), alisIadesi('2026-03-02', 7, 1, no_('I', 2))];
    expect(hesapla(h).sayaclar.karsilanmayanAlisIadesi).toBe(1);
    expect(hesapla([...h].reverse()).sayaclar.karsilanmayanAlisIadesi).toBe(1);
  });

  it('alış katmanları bitmeden satış iadesiyle geri giren katmana dokunmaz; bitince en son tüketilecek olandan başlar', () => {
    const temel = [
      alis('2026-03-01', 1, 10), satis('2026-03-02', 1, 99),           // birim 10
      satisIadesi('2026-03-03', 1, 0),                                  // geri giren ①: 10
      alis('2026-03-04', 1, 40), satis('2026-03-05', 2, 99),            // 10 + 40 = 50 → birim 25
      satisIadesi('2026-03-06', 1, 0), satisIadesi('2026-03-07', 1, 0), // kuyruk: [③ 25, ② 25]
    ];
    const once = hesapla(temel).donem.smm;
    // Alış katmanı varken: iade alıştan düşer, geri girenler durur.
    const d = hesapla([...temel, alis('2026-03-08', 1, 700), alisIadesi('2026-03-09', 1, 1), satis('2026-03-10', 2, 99)]);
    expect(d.donem.smm).toBe(once + 50);
    // Alış katmanı yokken: iade geri girenlerin en SONUNDAKİNDEN düşer; en baştaki (en son giren) kalır.
    const farkli = [
      alis('2026-03-01', 2, 20), alis('2026-03-02', 1, 90), satis('2026-03-03', 2, 99), satisIadesi('2026-03-04', 1, 0),   // ① birim 10
      satis('2026-03-05', 1, 99), satis('2026-03-06', 1, 99), satisIadesi('2026-03-07', 1, 0), satisIadesi('2026-03-08', 1, 0),
    ];
    // ikinci tur: 10 (①) + 90 satıldı; geri girenler birim 90, 90
    const s = hesapla([...farkli, alisIadesi('2026-03-09', 1, 1), satis('2026-03-10', 1, 99)]);
    expect(s.donem.smm).toBe(hesapla(farkli).donem.smm + 90);
    expect(s.sayaclar.karsilanmayanAlisIadesi).toBe(0);
  });
});

describe('satış iadesi (DM7)', () => {
  it('kuyruğun BAŞINA girer ve sonraki satış onu önce tüketir; en son giren en öndedir', () => {
    const h = [
      alis('2026-02-01', 1, 10), alis('2026-02-02', 1, 30), alis('2026-02-03', 5, 500),
      satis('2026-02-04', 1, 99), satisIadesi('2026-02-05', 1, 15),     // geri: 10
      satis('2026-02-06', 1, 99),                                        // 10'luk geri giren
      satis('2026-02-07', 1, 99),                                        // 30
      satisIadesi('2026-02-08', 1, 15),                                  // geri: 30
    ];
    const d = hesapla([...h, satis('2026-03-01', 1, 99)]);
    expect(d.donem.smm).toBe(30);
    expect(d.aylik[1].smm).toBe(10);        // 10 − 10 + 10 + 30 − 30
    const iki = hesapla([
      alis('2026-02-01', 1, 10), alis('2026-02-02', 1, 30), satis('2026-02-03', 1, 99), satisIadesi('2026-02-04', 1, 0),
      satis('2026-02-05', 2, 99), satisIadesi('2026-02-06', 1, 0),       // birim 20
      satis('2026-03-01', 1, 99),
    ]);
    expect(iki.donem.smm).toBe(20);
  });

  it('iade miktarı son satıştan büyük olsa da aynı birimle girer', () => {
    const d = hesapla([alis('2026-02-01', 2, 20), satis('2026-02-02', 2, 99), satisIadesi('2026-03-01', 5, 100)]);
    expect(d.donem).toEqual(kalem({ smm: -50, maliyetliSatisNeti: -100 }));
    expect(d.sayaclar.bilinmeyenKatman).toBe(0);
  });

  it('önceki maliyetli satışı olmayan iade: bilinmeyen katman, sayaç, neti maliyetsiz kovadan düşer', () => {
    const d = hesapla([satisIadesi('2026-03-01', 1, 40), satis('2026-03-02', 1, 60)]);
    expect(d.donem).toEqual(kalem({ maliyetsizSatisNeti: 20, maliyetsizSatisIadesi: 1, maliyetsizSatir: 1 }));
    expect(d.sayaclar.bilinmeyenKatman).toBe(1);
  });

  it('iade satır sayılarını değiştirmez', () => {
    const d = hesapla([alis('2026-03-01', 3, 30), satis('2026-03-02', 2, 50), satisIadesi('2026-03-03', 1, 25)]);
    expect(d.donem).toEqual(kalem({ smm: 10, maliyetliSatisNeti: 25, maliyetliSatir: 1 }));
  });

  it('neti bilinmeyen satış ve iade: yalnız sayaç; katman yine işlenir', () => {
    const d = hesapla([
      alis('2026-03-01', 1, 10), alis('2026-03-02', 5, 100), satis('2026-03-03', 1, null), satisIadesi('2026-03-04', 1, null),
      satis('2026-03-05', 1, 70),
    ]);
    // İade, neti bilinmeyen ama MALİYETLİ satışın birimiyle (10) girer ve sonraki satış onu tüketir.
    expect(d.donem).toEqual(kalem({ smm: 10, maliyetliSatisNeti: 70, maliyetliSatir: 1, netiBilinmeyenSatir: 2 }));
  });
});

describe('faturasız (DM8)', () => {
  it('seri Q satış ve iade ana toplama girmez, katman işlenir (küçük harf ve boşluk)', () => {
    const d = hesapla([
      alis('2026-03-01', 3, 30), alis('2026-03-02', 3, 90),
      satis('2026-03-03', 2, 500, { sth_evrakno_seri: ' q ' }), satisIadesi('2026-03-04', 1, 100, Q),
      satis('2026-03-05', 2, 70), satis('2026-03-06', 9, 1, { sth_evrakno_seri: 'q' }),
    ]);
    expect(d.donem).toEqual(kalem({ smm: 20, maliyetliSatisNeti: 70, maliyetliSatir: 1, faturasiz: { maliyet: 10, satir: 1, maliyetsizSatir: 1 } }));
  });

  it('seri Q satış katmanı tüketir: sonraki resmî satış kalan katmandan maliyetlenir', () => {
    expect(hesapla([alis('2026-03-01', 2, 20), alis('2026-03-02', 2, 60), satis('2026-03-03', 2, 99, Q), satis('2026-03-04', 1, 99)]).donem.smm).toBe(30);
  });

  it('seri Q + neti bilinmeyen satır ve maliyeti bilinmeyen Q iadesi yalnız faturasız kovadadır', () => {
    const d = hesapla([
      satisIadesi('2026-03-01', 1, 40, Q), alis('2026-03-02', 5, 50), satis('2026-03-03', 2, null, Q), satisIadesi('2026-03-04', 1, null, Q),
    ]);
    expect(d.donem).toEqual(kalem({ faturasiz: { maliyet: 0, satir: 0, maliyetsizSatir: 1 } }));
    const n = hesapla([alis('2026-03-02', 5, 50), satis('2026-03-03', 2, null, Q), satisIadesi('2026-03-04', 1, null, Q)]);
    expect(n.donem).toEqual(kalem({ faturasiz: { maliyet: 10, satir: 1, maliyetsizSatir: 0 } }));
  });

  it('faturasız satış, iadenin birim maliyeti için adaydır', () => {
    const d = hesapla([alis('2026-03-01', 2, 20), satis('2026-03-02', 1, 99, Q), satisIadesi('2026-03-03', 1, 30)]);
    expect(d.donem.smm).toBe(-10);
  });
});

describe('kapsam ve kart kapatma (DM2)', () => {
  it('iptal, kodsuz, sth_* taşımayan, miktarı 0 ve transfer satırı sessizce atlanır', () => {
    const d = hesapla([
      alis('2026-03-01', 5, 50), satis('2026-03-02', 1, 30),
      satis('2026-03-02', 4, 99, { sth_iptal: 1 }),
      satis('2026-03-02', null, 99, { sth_stok_kod: '  ' }),
      { productId: 'x', quantity: -3 },
      satis('', 0, 99, { sth_normal_iade: null }),
      satis('', null, 99, { sth_evraktip: 2 }),
      satis('', -1, 99, { sth_evraktip: null }),
    ]);
    expect(d.donem).toEqual(kalem({ smm: 10, maliyetliSatisNeti: 30, maliyetliSatir: 1 }));
    expect(d.sayaclar).toEqual({ siniflanmayan: 0, kapaliKart: 0, karsilanmayanAlisIadesi: 0, bilinmeyenKatman: 0, gunuOkunamayan: 0,
      hareketSayisi: 2, ilkGun: '2026-03-01', sonGun: '2026-03-02' });
  });

  const KAPATAN: Array<[string, Satir]> = [
    ['miktar okunamıyor', satis('2026-03-20', null, 5)],
    ['miktar negatif', satis('2026-03-20', -1, 5)],
    ['sınıfsız satış evrakı', satis('2026-03-20', 1, 5, { sth_normal_iade: null })],
    ['çıkış irsaliyesi (evrak tipi 1)', satis('2026-03-20', 1, 5, { sth_evraktip: 1 })],
  ];
  it.each(KAPATAN)('%s: kartın bütün dönemlerdeki satışları maliyetsiz; öbür kart etkilenmez; satır yalnız okunamayanSatir', (_ad, kapatan) => {
    const diger = { sth_stok_kod: 'ORN-STOK-2' };
    const d = hesapla([
      alis('2026-01-01', 10, 100), satis('2026-02-01', 1, 30), satis('2026-03-01', 1, 40), satisIadesi('2026-03-02', 1, 15),
      satis('2026-03-03', 1, 7, Q), kapatan,
      alis('2026-01-01', 10, 100, diger), satis('2026-03-01', 2, 50, diger),
    ]);
    expect(d.donem).toEqual(kalem({
      smm: 20, maliyetliSatisNeti: 50, maliyetliSatir: 1, maliyetsizSatisNeti: 25, maliyetsizSatir: 1, maliyetsizSatisIadesi: 1,
      okunamayanSatir: 1, faturasiz: { maliyet: 0, satir: 0, maliyetsizSatir: 1 },
    }));
    expect(d.aylik[1]).toEqual({ ay: 2, ...kalem({ maliyetsizSatisNeti: 30, maliyetsizSatir: 1 }) });
    expect(d.sayaclar).toMatchObject({ kapaliKart: 1, gunuOkunamayan: 0 });
  });

  describe('irsaliyeden faturalanan satış: uyarı fatura dönemine de yazılır', () => {
    const KIMLIK = 'A1B2C3D4-0000-4000-8000-00000000F001';
    const irsaliye = (gun: string, ek: Satir = {}) => satis(gun, 1, 5, { sth_evraktip: 1, sth_fat_uid: KIMLIK, ...ek });
    const gunler = (faturaGunu: string) => faturaGunleriHaritasi([{ cha_Guid: ` ${KIMLIK.toLowerCase()} `, cha_tarihi: `${faturaGunu}T00:00:00` }]);
    const aylar = (hareketler: Satir[], faturaGunleri?: ReadonlyMap<string, string>) =>
      hesapla(hareketler, { faturaGunleri }).aylik.map(a => a.okunamayanSatir);

    it('irsaliye Mart, fatura Nisan: iki ay da uyarılır; seçili dönem (Mart) bir kez', () => {
      const d = hesapla([irsaliye('2026-03-28')], { faturaGunleri: gunler('2026-04-02') });
      expect(d.aylik.map(a => a.okunamayanSatir)).toEqual([0, 0, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0]);
      expect(d.donem.okunamayanSatir).toBe(1);
    });
    it('fatura dönemi seçiliyken (Nisan) irsaliye Mart günlü olsa da sayılır', () => {
      const d = donemMaliyeti({ hareketler: [irsaliye('2026-03-28')], faturaGunleri: gunler('2026-04-02'), donem: { yil: 2026, ay: 4 } });
      expect(d.donem.okunamayanSatir).toBe(1);
    });
    it('irsaliye ile faturası aynı ayda: tek sayım', () => {
      expect(aylar([irsaliye('2026-03-10')], gunler('2026-03-12'))).toEqual([0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
    });
    it('fatura haritada yoksa, harita verilmediyse ya da bağ boşsa yalnız irsaliyenin ayı', () => {
      const yalnizMart = [0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0];
      expect(aylar([irsaliye('2026-03-28')], new Map())).toEqual(yalnizMart);
      expect(aylar([irsaliye('2026-03-28')])).toEqual(yalnizMart);
      expect(aylar([irsaliye('2026-03-28', { sth_fat_uid: '' })], gunler('2026-04-02'))).toEqual(yalnizMart);
    });
    it('bağ yalnız irsaliyede okunur: fatura satırı (evrak tipi 4) kapatırsa fatura günü aranmaz', () => {
      expect(aylar([satis('2026-03-28', -1, 5, { sth_fat_uid: KIMLIK })], gunler('2026-04-02'))).toEqual([0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
    });
    it('harita: kimliği ya da günü okunamayan cari satır girmez', () => {
      expect([...faturaGunleriHaritasi([{ cha_Guid: '', cha_tarihi: '2026-04-02' }, { cha_Guid: KIMLIK, cha_tarihi: '' }, { cha_tarihi: '2026-04-02' }])]).toEqual([]);
    });
  });

  it('sınıflanmayan satır sayılır', () => {
    expect(hesapla([satis('2026-03-20', 1, 5, { sth_normal_iade: null })]).sayaclar.siniflanmayan).toBe(1);
    expect(hesapla([satis('2026-03-20', -1, 5)]).sayaclar.siniflanmayan).toBe(0);
    expect(hesapla([satis('2026-03-20', 1, 5, { sth_evraktip: 1 })]).sayaclar.siniflanmayan).toBe(1);
  });

  it('günü okunamayan satış satırı gunuOkunamayan sayılır, hiçbir döneme girmez', () => {
    const d = hesapla([alis('2026-03-01', 5, 50), satis('', 1, 30), satisIadesi('', 1, 30), satis('2026-03-02', 1, 40)]);
    expect(d.donem).toEqual(kalem({ maliyetsizSatisNeti: 40, maliyetsizSatir: 1 }));
    expect(d.sayaclar).toMatchObject({ gunuOkunamayan: 2, kapaliKart: 1 });
  });

  it('günü okunamayan ALIŞ İADESİ ve ALIŞ kartı kapatır ama satış sayaçlarına yazılmaz', () => {
    // Giriş yönlü irsaliye (evrak tipi 1) de kartı kapatır: sınıfı yoktur, satış tarafı sayılmaz.
    for (const kapatan of [alisIadesi('', 1, 5), alis('2026-03-01', null, 5), alis('2026-03-01', -2, 5), alis('2026-03-01', 3, 5, { sth_evraktip: 1 })]) {
      const d = hesapla([alis('2026-03-01', 5, 50), kapatan, satis('2026-03-02', 1, 40)]);
      expect(d.donem).toEqual(kalem({ maliyetsizSatisNeti: 40, maliyetsizSatir: 1 }));
      expect(d.sayaclar).toMatchObject({ gunuOkunamayan: 0, kapaliKart: 1 });
    }
  });

  it('seri Q kapatan satır iki sayaca da yazılmaz', () => {
    const d = hesapla([satis('', 1, 30, Q), satis('2026-03-02', -1, 30, Q), satis('2026-03-03', 1, 30, { ...Q, sth_evraktip: 1 }), satis('2026-03-02', 1, 40)]);
    expect(d.donem).toEqual(kalem({ maliyetsizSatisNeti: 40, maliyetsizSatir: 1 }));
    expect(d.sayaclar).toMatchObject({ gunuOkunamayan: 0, kapaliKart: 1 });
  });

  it('sınıfsız satırda satış tarafı evrak tipi 4\'tür (3 alış tarafı: sayaca yazılmaz)', () => {
    const d = hesapla([satis('2026-03-02', 1, 30, { sth_evraktip: 3 })]);   // evrak tipi 3 + çıkış: sınıfsız
    expect(d.donem.okunamayanSatir).toBe(0);
    expect(d.sayaclar).toMatchObject({ siniflanmayan: 1, kapaliKart: 1 });
  });
});

describe('dönem, ay, yuvarlama (DM9, DM10)', () => {
  const h = [
    alis('2025-12-01', 100, 1000), satis('2025-12-31', 1, 11), satis('2026-01-01', 2, 22), satis('2026-03-31', 3, 33),
    satis('2026-04-01', 4, 44), satis('2027-01-15', 5, 55),
  ];

  it('ay modu, yıl sınırı ve 12 ay seçili YILA ait', () => {
    const d = hesapla(h);
    expect(d.donem.smm).toBe(30);
    expect(d.aylik.map(a => a.ay)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    expect(d.aylik.map(a => a.smm)).toEqual([20, 0, 30, 40, 0, 0, 0, 0, 0, 0, 0, 0]);
    expect(d.sayaclar).toMatchObject({ hareketSayisi: 6, ilkGun: '2025-12-01', sonGun: '2027-01-15' });
  });

  it('aralık modu dönemi belirler; 12 ay aralıktan bağımsız', () => {
    const d = hesapla(h, { donem: { yil: 2026, ay: 3, aralik: { from: '2025-12-31', to: '2026-01-31' } } });
    expect(d.donem.smm).toBe(30);        // 10 + 20
    expect(d.donem.maliyetliSatisNeti).toBe(33);
    expect(d.aylik[2].smm).toBe(30);
    expect(d.aylik[11].smm).toBe(0);
  });

  it('kesirli miktarda kayan nokta artığı fazladan katman kullandırmaz; para 2 haneye yuvarlanır', () => {
    const d = hesapla([
      alis('2026-03-01', 0.1, 1), alis('2026-03-02', 0.2, 2), satis('2026-03-03', 0.3, 9), satis('2026-03-04', 0.1, 5),
    ]);
    expect(d.donem).toEqual(kalem({ smm: 3, maliyetliSatisNeti: 9, maliyetliSatir: 1, maliyetsizSatisNeti: 5, maliyetsizSatir: 1 }));
    const y = hesapla([alis('2026-03-01', 3, 10), satis('2026-03-02', 1, 0.1), satis('2026-03-03', 1, 0.2)]);
    expect(y.donem.smm).toBe(6.67);
    expect(y.donem.maliyetliSatisNeti).toBe(0.3);
  });

  it('katman miktarlarının toplamı satışı tam karşılıyorsa kayan nokta artığı satırı maliyetsiz yapmaz', () => {
    const d = hesapla([alis('2026-03-01', 0.7, 7), alis('2026-03-02', 0.1, 1), satis('2026-03-03', 0.8, 20)]);   // 0,8 − 0,7 > 0,1
    expect(d.donem).toEqual(kalem({ smm: 8, maliyetliSatisNeti: 20, maliyetliSatir: 1 }));
  });

  it('girdi değişmez', () => {
    const g = [alis('2026-03-01', 5, 50, no_('A', 1)), alis('2026-03-01', 5, 60, no_('A', 1)), satis('2026-03-02', 3, 40),
      satisIadesi('2026-03-03', 1, 10), alisIadesi('2026-03-04', 2, 1)].map(x => Object.freeze(x));
    const kopya = JSON.stringify(g);
    hesapla(Object.freeze(g));
    expect(JSON.stringify(g)).toBe(kopya);
  });

  it('boş girdi', () => {
    const d = hesapla([]);
    expect(d.donem).toEqual(BOS);
    expect(d.sayaclar).toMatchObject({ hareketSayisi: 0, ilkGun: null, sonGun: null });
  });
});

/** Uydurma masraf / hizmet faturası satırı (cari hareket): evrak tipi 0, cinsi 8, `cha_tip` 1, KDV hariç = ara toplam. */
const masraf = (gun: string, tutar: unknown, ek: Satir = {}): Satir => ({
  cha_tarihi: gun ? `${gun}T00:00:00` : '', cha_evrak_tip: 0, cha_cinsi: 8, cha_tip: 1, cha_cari_cins: 0, cha_d_cins: 0,
  cha_kasa_hizmet: 5, cha_kasa_hizkod: 'ORN-KOD-1', cha_aratoplam: tutar, cha_ft_iskonto1: 0,
  cha_meblag: typeof tutar === 'number' ? tutar * 1.2 : 120, ...ek,
});
/** Masrafla aynı numaralı mal alışı BAŞLIĞI (cinsi 6). */
const baslik = (ek: Satir = {}): Satir => masraf('2026-03-01', 500, { cha_cinsi: 6, cha_evrakno_seri: 'A', cha_evrakno_sira: 7, ...ek });
const A7 = { cha_evrakno_seri: 'A', cha_evrakno_sira: 7 };
const gider = (cariHareketler: readonly Satir[], ek: Partial<MikroGideriGirdisi> = {}) =>
  mikroGideri({ hareketler: [], cariHareketler, donem: { yil: 2026, ay: 3 }, ...ek });
const T = (toplam: number, bilinen: number, bilinmeyen = 0) => ({ toplam, bilinen, bilinmeyen });
const YOK = { adet: 0, tutar: T(0, 0) };

describe('gider kümesi (GD1)', () => {
  it('evrak tipi 0 + cinsi 8 + cha_tip 1 gider olur; kodlar metin de gelse okunur; tutar KDV hariç', () => {
    const d = gider([masraf('2026-03-05', 100), masraf('2026-03-06', 50, { cha_evrak_tip: '0', cha_cinsi: '8', cha_tip: '1', cha_cari_cins: '0' })]);
    expect(d.donem.toplam).toEqual(T(150, 2));
    expect(d).toMatchObject({ tarihsiz: 0, cariDisi: YOK, donem: { stokluMasraf: YOK } });
  });

  it('cinsi 6 (mal alışı), ödeme evrakı ve satış yönü (cha_tip 0) gider değildir', () => {
    const d = gider([
      masraf('2026-03-05', 100, { cha_cinsi: 6 }), masraf('2026-03-05', 100, { cha_evrak_tip: 1 }),
      masraf('2026-03-05', 100, { cha_tip: 0 }), masraf('2026-03-05', 100, { cha_evrak_tip: 63 }),
    ]);
    expect(d.donem).toEqual({ toplam: T(0, 0), kirilim: [], stokluMasraf: YOK });
    expect(d.cariDisi).toEqual(YOK);
  });

  it('`cha_cari_cins` alanı olmayan satır İÇERİDE; 0’dan farklı satır gidere girmez, `cariDisi`nde sayılır (yalnız seçili dönem)', () => {
    const { cha_cari_cins: _yok, ...alansiz } = masraf('2026-03-05', 100);
    const d = gider([alansiz, masraf('2026-03-06', 40, { cha_cari_cins: 4 }), masraf('2026-04-06', 70, { cha_cari_cins: 4 })]);
    expect(d.donem.toplam).toEqual(T(100, 1));
    expect(d.cariDisi).toEqual({ adet: 1, tutar: T(40, 1) });
    expect(d.aylik[3].toplam).toEqual(T(0, 0));
  });

  it('günü okunamayan satır hiçbir döneme girmez, `tarihsiz` sayılır', () => {
    const d = gider([masraf('', 100), masraf('2026-03-05', 10), masraf('', 5, { cha_cinsi: 6 })]);
    expect(d.tarihsiz).toBe(1);
    expect(d.donem.toplam).toEqual(T(10, 1));
    expect(d.aylik.reduce((s, a) => s + a.toplam.bilinen, 0)).toBe(1);
  });
});

describe('stoklu masraf (GD2)', () => {
  const stok = [alis('2026-03-01', 1, 10, no_('A', 7))];
  const d = (cari: Satir[], hareketler: Satir[] = stok) => gider(cari, { hareketler }).donem;

  it('aynı numarada alış stok satırı var, alış başlığı yok: gidere GİRMEZ, ayrıca sayılır', () => {
    expect(d([masraf('2026-03-05', 100, A7)])).toEqual({ toplam: T(0, 0), kirilim: [], stokluMasraf: { adet: 1, tutar: T(100, 1) } });
  });

  it('dönem dışı günlü stoklu masraf seçili döneme sayılmaz', () => {
    expect(d([masraf('2025-03-05', 100, A7)])).toEqual({ toplam: T(0, 0), kirilim: [], stokluMasraf: YOK });
  });

  it('numara iki tarafta kırpılmış seri + sıra: boşluklu ve metin yazım eşleşir; seri ya da sıra farklıysa eşleşmez', () => {
    expect(d([masraf('2026-03-05', 100, { cha_evrakno_seri: ' A ', cha_evrakno_sira: ' 7 ' })]).stokluMasraf.adet).toBe(1);
    expect(d([masraf('2026-03-05', 100, { ...A7, cha_evrakno_seri: 'B' })]).toplam).toEqual(T(100, 1));
    expect(d([masraf('2026-03-05', 100, { ...A7, cha_evrakno_sira: 8 })]).toplam).toEqual(T(100, 1));
  });

  it('alış başlığı (cinsi 6, evrak tipi 0, cha_tip 1, cari satırı) varsa masraf İÇERİDE', () => {
    expect(d([masraf('2026-03-05', 100, A7), baslik()])).toMatchObject({ toplam: T(100, 1), stokluMasraf: YOK });
    const { cha_cari_cins: _yok, ...alansiz } = baslik();
    expect(d([masraf('2026-03-05', 100, A7), alansiz]).toplam).toEqual(T(100, 1));
  });

  it('başlık sayılmayanlar: satış faturası, evrak tipi 0 olmayan, cha_tip 0 ve cari olmayan cinsi 6 satırı', () => {
    for (const sahte of [baslik({ cha_evrak_tip: 63, cha_tip: 0 }), baslik({ cha_evrak_tip: 63 }), baslik({ cha_tip: 0 }), baslik({ cha_cari_cins: 2 })]) {
      expect(d([masraf('2026-03-05', 100, A7), sahte]), JSON.stringify(sahte)).toMatchObject({ toplam: T(0, 0), stokluMasraf: { adet: 1 } });
    }
  });

  it('stok tarafında yalnız ALIŞ satırı sayılır: satış iadesi, satış, sınıfsız, iptal ve kodsuz satır varsa masraf İÇERİDE', () => {
    const n = no_('A', 7);
    for (const h of [
      satisIadesi('2026-03-01', 1, 10, n), satis('2026-03-01', 1, 10, n), alis('2026-03-01', 1, 10, { ...n, sth_normal_iade: null }),
      alis('2026-03-01', 1, 10, { ...n, sth_iptal: 1 }), alis('2026-03-01', 1, 10, { ...n, sth_stok_kod: ' ' }),
    ]) expect(d([masraf('2026-03-05', 100, A7)], [h]), JSON.stringify(h)).toMatchObject({ toplam: T(100, 1), stokluMasraf: YOK });
  });

  it('sırası boş satır hiçbir şeyle eşleşmez', () => {
    expect(d([masraf('2026-03-05', 100, { cha_evrakno_seri: 'A', cha_evrakno_sira: '' })], [alis('2026-03-01', 1, 10, no_('A', ''))]).toplam)
      .toEqual(T(100, 1));
  });
});

describe('demirbaş alışı (GD6)', () => {
  const DB = { cha_kasa_hizkod: 'DEMIRBAS' };

  it('gidere, kırılıma ve 12 aya GİRMEZ; adedi ve KDV hariç tutarı ayrıca sayılır; öbür masraf yerinde', () => {
    const d = gider([masraf('2026-03-05', 1000, DB), masraf('2026-03-06', 500, DB), masraf('2026-03-07', 100)]);
    expect(d.demirbas).toEqual({ adet: 2, tutar: T(1500, 2) });
    expect(d.donem).toEqual({ toplam: T(100, 1), kirilim: [{ tur: 5, kod: 'ORN-KOD-1', tutar: T(100, 1) }], stokluMasraf: YOK });
    expect(d.aylik[2].toplam).toEqual(T(100, 1));
  });

  it('kod kırpılır, harf büyüklüğü ve noktalı / noktasız i fark etmez; kart türü metin de gelse okunur', () => {
    for (const ek of [{ cha_kasa_hizkod: ' demirbas ' }, { cha_kasa_hizkod: 'Demirbas' }, { cha_kasa_hizkod: 'DEMİRBAS' }, { cha_kasa_hizkod: 'demırbas' }, { ...DB, cha_kasa_hizmet: '5' }]) {
      expect(gider([masraf('2026-03-05', 100, ek)]), JSON.stringify(ek)).toMatchObject({ demirbas: { adet: 1 }, donem: { toplam: T(0, 0) } });
    }
  });

  it('başka kod ya da masraf kartı olmayan satır (hizmet kartı, türsüz) gider kalır', () => {
    for (const ek of [{ cha_kasa_hizkod: 'DEMİRBAŞ' }, { cha_kasa_hizkod: 'DEMIRBAS-2' }, { cha_kasa_hizkod: 'ORN-DEMIRBAS' }, { ...DB, cha_kasa_hizmet: 3 }, { ...DB, cha_kasa_hizmet: null }]) {
      expect(gider([masraf('2026-03-05', 100, ek)]), JSON.stringify(ek)).toMatchObject({ demirbas: YOK, donem: { toplam: T(100, 1) } });
    }
  });

  it('dönem dışı demirbaş ne sayımda ne kendi ayının giderinde', () => {
    const d = gider([masraf('2026-04-05', 100, DB)]);
    expect(d.demirbas).toEqual(YOK);
    expect(d.aylik[3].toplam).toEqual(T(0, 0));
  });

  it('sıra: cari dışı ve tarihsiz kendi sayımında; stok alışıyla aynı numara demirbaşı DEĞİŞTİRMEZ', () => {
    expect(gider([masraf('2026-03-05', 100, { ...DB, cha_cari_cins: 4 })])).toMatchObject({ demirbas: YOK, cariDisi: { adet: 1 } });
    expect(gider([masraf('', 100, DB)])).toMatchObject({ demirbas: YOK, tarihsiz: 1 });
    expect(gider([masraf('2026-03-05', 100, { ...DB, ...A7 })], { hareketler: [alis('2026-03-01', 1, 10, no_('A', 7))] }))
      .toMatchObject({ demirbas: { adet: 1, tutar: T(100, 1) }, donem: { toplam: T(0, 0), stokluMasraf: YOK } });
  });

  it('tutarı doğrulanamayan demirbaş sayılır, 0 yazılmaz; gider toplamını bilinmeyen yapmaz', () => {
    const d = gider([masraf('2026-03-05', 100, { ...DB, cha_meblag: null }), masraf('2026-03-06', 40)]);
    expect(d.demirbas).toEqual({ adet: 1, tutar: T(0, 0, 1) });
    expect(d.donem.toplam).toEqual(T(40, 1));
  });
});

describe('gider tutarı (GD3)', () => {
  const tek = (ek: Satir) => gider([masraf('2026-03-05', 100, ek)]).donem.toplam;

  it('iskonto düşülür; meblağdan 0,01 fazlası kabul', () => {
    expect(tek({ cha_ft_iskonto1: 15, cha_meblag: 102 })).toEqual(T(85, 1));
    expect(tek({ cha_meblag: 99.99 })).toEqual(T(100, 1));
    expect(tek({ cha_meblag: 100 })).toEqual(T(100, 1));
  });

  it('meblağ da matrah da 0 ise gerçek 0', () => {
    expect(tek({ cha_aratoplam: 0, cha_meblag: 0 })).toEqual(T(0, 1));
    expect(tek({ cha_aratoplam: 0.3, cha_ft_iskonto1: 0.1, cha_ft_iskonto2: 0.2, cha_meblag: 0 })).toEqual(T(0, 1));
  });

  it('doğrulanamayan her dal toplama girmez ve sayılır (0 yazılmaz)', () => {
    for (const ek of [
      { cha_aratoplam: null }, { cha_ft_iskonto1: null }, { cha_meblag: null }, { cha_meblag: '' }, { cha_aratoplam: 0, cha_meblag: null }, { cha_aratoplam: -5, cha_meblag: 0 },
      { cha_meblag: 99.98 }, { cha_aratoplam: 0, cha_meblag: 120 }, { cha_ft_iskonto1: 100, cha_meblag: 120 }, { cha_d_cins: 1 }, { cha_d_cins: '2' },
    ]) expect(tek(ek), JSON.stringify(ek)).toEqual(T(0, 0, 1));
  });

  it('döviz cinsi bilinmiyorsa (alan yok) satır TL sayılır', () => {
    expect(tek({ cha_d_cins: null })).toEqual(T(100, 1));
    expect(tek({ cha_d_cins: undefined })).toEqual(T(100, 1));
  });

  it('stoklu ve cari dışı satırın tutarı da aynı kuralla hesaplanır', () => {
    const d = gider([masraf('2026-03-05', 100, { ...A7, cha_meblag: null }), masraf('2026-03-05', 100, { cha_cari_cins: 4, cha_d_cins: 1 })],
      { hareketler: [alis('2026-03-01', 1, 10, no_('A', 7))] });
    expect(d.donem.stokluMasraf).toEqual({ adet: 1, tutar: T(0, 0, 1) });
    expect(d.cariDisi).toEqual({ adet: 1, tutar: T(0, 0, 1) });
    expect(d.donem.toplam).toEqual(T(0, 0));
  });
});

describe('gider kırılımı, dönem ve aylar (GD4, GD5)', () => {
  it('anahtar (tür, kod) çifti: aynı kod iki kart türünde ayrı satır; kod kırpılır, boş kod «kodsuz»; bilinmeyen satır sayılır', () => {
    const d = gider([
      masraf('2026-03-01', 10, { cha_kasa_hizmet: 5 }), masraf('2026-03-02', 20, { cha_kasa_hizmet: 3 }),
      masraf('2026-03-03', 30, { cha_kasa_hizmet: '5', cha_kasa_hizkod: ' ORN-KOD-1 ' }),
      masraf('2026-03-04', 40, { cha_kasa_hizkod: '  ' }), masraf('2026-03-05', 50, { cha_kasa_hizkod: null, cha_meblag: null }),
      masraf('2026-03-06', 60, { cha_kasa_hizmet: null }),
    ]);
    expect(d.donem.kirilim).toEqual([
      { tur: null, kod: 'ORN-KOD-1', tutar: T(60, 1) },
      { tur: 3, kod: 'ORN-KOD-1', tutar: T(20, 1) },
      { tur: 5, kod: 'kodsuz', tutar: T(40, 1, 1) },
      { tur: 5, kod: 'ORN-KOD-1', tutar: T(40, 2) },
    ]);
  });

  it('dönem seçili aydır; 12 ay seçili YILA aittir; toplam kuruşa yuvarlanır', () => {
    const d = gider([masraf('2025-03-05', 999), masraf('2026-01-31', 0.1), masraf('2026-03-01', 0.1), masraf('2026-03-31', 0.2), masraf('2026-04-01', 7)]);
    expect(d.donem.toplam).toEqual(T(0.3, 2));
    expect(d.aylik.map(a => a.ay)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    expect([d.aylik[0].toplam, d.aylik[2].toplam, d.aylik[3].toplam, d.aylik[4].toplam]).toEqual([T(0.1, 1), T(0.3, 2), T(7, 1), T(0, 0)]);
  });

  it('aralık modu: dönem aralığı izler, aylık dizi yine seçili yılın ayları', () => {
    const d = gider([masraf('2026-02-10', 5), masraf('2026-03-10', 7), masraf('2025-12-20', 11)],
      { donem: { yil: 2026, ay: 3, aralik: { from: '2025-12-01', to: '2026-02-28' } } });
    expect(d.donem.toplam).toEqual(T(16, 2));
    expect([d.aylik[1].toplam, d.aylik[2].toplam, d.aylik[11].toplam]).toEqual([T(5, 1), T(7, 1), T(0, 0)]);
  });

  it('girdi değişmez; boş girdi', () => {
    const g = Object.freeze([masraf('2026-03-05', 100)].map(x => Object.freeze(x)));
    const kopya = JSON.stringify(g);
    gider(g);
    expect(JSON.stringify(g)).toBe(kopya);
    expect(gider([])).toMatchObject({ donem: { toplam: T(0, 0), kirilim: [], stokluMasraf: YOK }, tarihsiz: 0, cariDisi: YOK });
  });
});

// ── Müşteriye göre brüt kâr (şartname menü grup 3, MG5) ──

describe('müşteri dökümü (`kartDokumu` + `musteriKodu`)', () => {
  const musteri = (kod: string): Satir => ({ musteri: kod });
  const musteriKodu = (h: Satir): string => String(h.musteri ?? '');
  const dok = (hareketler: readonly Satir[]) => hesapla(hareketler, { kartDokumu: true, musteriKodu });
  const M1 = musteri('ORN-CARI-1'), M2 = musteri('ORN-CARI-2');
  const HAREKET = [
    alis('2026-01-01', 100, 1000), alis('2026-01-01', 10, 300, { sth_stok_kod: 'ORN-STOK-2' }),
    satis('2026-03-02', 10, 200, { ...M1, ...no_('A', 1) }),
    satis('2026-03-02', 5, 90, { ...M1, ...no_('A', 1), sth_stok_kod: 'ORN-STOK-2' }),
    satis('2026-03-03', 4, 70, { ...M2, ...no_('A', 2) }),
    satis('2026-03-04', 2, 60, { ...M1, ...no_('A', 3) }),
    satisIadesi('2026-03-05', 3, 50, { ...M2, ...no_('A', 9) }),
    satis('2026-03-06', 1, 11.115, M2),
    satis('2026-03-07', 7, 500, { ...M1, ...Q, sth_evrakno_sira: 4 }),
    satis('2026-03-08', 1, 40),
    satis('2026-03-09', 999, 999, { ...musteri('ORN-CARI-3'), ...no_('A', 5), sth_stok_kod: 'ORN-STOK-2' }),
    satis('2026-04-02', 1, 25, { ...M1, ...no_('A', 6) }),
  ];
  const ALANLAR = [
    'smm', 'maliyetliSatisNeti', 'maliyetsizSatisNeti', 'maliyetliSatir', 'maliyetsizSatir', 'netiBilinmeyenSatir', 'maliyetsizSatisIadesi',
  ] as const;
  const bul = (d: ReturnType<typeof dok>, kod: string) => d.musteriler?.find(m => m.kod === kod);

  it('DEĞİŞMEZ: müşteri toplamı dönemin aynı alanlarıdır', () => {
    const d = dok(HAREKET);
    for (const alan of ALANLAR) expect(d.musteriler?.reduce((t, m) => t + m[alan], 0), alan).toBeCloseTo(d.donem[alan], 1);
  });

  it('seri Q ve dönem dışı satır girmez; iade doğru müşteriden düşer; kodu bulunamayan satır boş kodda', () => {
    const d = dok(HAREKET);
    expect(d.musteriler?.map(m => m.kod).sort()).toEqual(['', 'ORN-CARI-1', 'ORN-CARI-2', 'ORN-CARI-3']);
    expect(bul(d, 'ORN-CARI-1')).toEqual({
      kod: 'ORN-CARI-1', faturaSayisi: 2, smm: 270, maliyetliSatisNeti: 350, maliyetsizSatisNeti: 0, maliyetliSatir: 3, maliyetsizSatir: 0,
      netiBilinmeyenSatir: 0, maliyetsizSatisIadesi: 0,
    });
    // M2: 4 + 1 satış, 3 iade; iade satırı satır sayacına ve fatura sayısına girmez, sırası boş satır fatura sayılmaz.
    expect(bul(d, 'ORN-CARI-2')).toMatchObject({ faturaSayisi: 1, maliyetliSatisNeti: 31.12, smm: 20, maliyetliSatir: 2 });
    expect(bul(d, '')).toMatchObject({ faturaSayisi: 0, maliyetliSatisNeti: 40 });
    // Yalnız maliyetsiz satışı olan müşteri de listededir.
    expect(bul(d, 'ORN-CARI-3')).toMatchObject({ faturaSayisi: 1, maliyetliSatir: 0, maliyetsizSatir: 1, maliyetsizSatisNeti: 999 });
  });

  it('aynı seri + sıra farklı yılda ayrı faturadır (aralık iki yıla yayılınca)', () => {
    const d = donemMaliyeti({
      hareketler: [satis('2025-12-30', 1, 5, { ...M1, ...no_('A', 1) }), satis('2026-01-02', 1, 5, { ...M1, ...no_('A', 1) })],
      donem: { yil: 2026, ay: 1, aralik: { from: '2025-12-01', to: '2026-01-31' } }, kartDokumu: true, musteriKodu,
    });
    expect(d.musteriler).toMatchObject([{ kod: 'ORN-CARI-1', faturaSayisi: 2 }]);
  });

  it('sıra kartlarla aynı kuraldır; girdi sırası sonucu değiştirmez', () => {
    const d = dok(HAREKET);
    // Maliyetliler brüt kâr artan (M2 11,12 · boş 30 · M1 80), sonra yalnız maliyetsiz olan.
    expect(d.musteriler?.map(m => m.kod)).toEqual(['ORN-CARI-2', '', 'ORN-CARI-1', 'ORN-CARI-3']);
    for (const l of karisimlar(HAREKET)) expect(dok(l).musteriler).toEqual(d.musteriler);
  });

  it('`musteriKodu` ya da `kartDokumu` yoksa `musteriler` alanı yoktur', () => {
    for (const d of [hesapla(HAREKET), hesapla(HAREKET, { kartDokumu: true }), hesapla(HAREKET, { musteriKodu })]) {
      expect(Object.keys(d)).not.toContain('musteriler');
    }
  });
});
