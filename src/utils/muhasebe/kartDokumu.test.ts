/**
 * kartDokumu.test.ts — karta göre brüt kâr dökümünün saf istemci tarafı: satır türetimi, sıralama, arama, özet, iki CSV.
 * Veri uydurmadır.
 */
import { describe, it, expect } from 'vitest';
import {
  dokumBrutKari, dokumDonemAdi, evrakNo, gunYazisi, kartDokumuCsv, kartKatmanlariCsv, kartSatirGorunumu, satirlariSec,
  type SiralamaAnahtari,
} from './kartDokumu';
import { ac } from '../../i18n/accounting';
import type { KartSatiri } from '../../server/rapor/donemKarZarar';

const kart = (ek: Partial<KartSatiri> = {}): KartSatiri => ({
  kod: 'ORN-STOK-1', ad: 'Örnek Ürün', birim: 'ADET', smm: 600, maliyetliSatisNeti: 1000, maliyetsizSatisNeti: 0, maliyetliMiktar: 4,
  maliyetsizMiktar: 0, maliyetliSatir: 1, maliyetsizSatir: 0, netiBilinmeyenSatir: 0, maliyetsizSatisIadesi: 0, kapali: false,
  katmanlar: [], digerKatman: null, satislar: [], digerSatis: null, ...ek,
});
const katman = (sira: string, maliyet: number, ek: Partial<KartSatiri['katmanlar'][number]> = {}): KartSatiri['katmanlar'][number] =>
  ({ tur: 'alis', tarih: '2026-03-05', seri: 'ORN', sira, miktar: 2, maliyet, ...ek });
const g = (ek: Partial<KartSatiri> = {}) => kartSatirGorunumu(kart(ek));
const usd = { birim: 'USD', kurlar: { USD: 40 } };

describe('satır türetimi', () => {
  it('sayılar maliyeti bilinen kısımdan; brüt kâr, marj ve birim değerler', () => {
    expect(g()).toMatchObject({ miktar: 4, net: 1000, maliyet: 600, brut: 400, marj: 40, birimSatis: 250, birimMaliyet: 150, notlar: [] });
  });
  it('marj yalnız satış neti > 0 iken', () => {
    expect(g({ maliyetliSatisNeti: -100, smm: -60 }).marj).toBeNaN();
    expect(g({ maliyetliSatisNeti: 0 }).marj).toBeNaN();
    expect(g({ maliyetliSatisNeti: 0 }).brut).toBe(-600);
  });
  it.each([0, -2])('birim değerler yalnız miktar > 0 iken (%d)', miktar => {
    const s = g({ maliyetliMiktar: miktar });
    expect([s.birimSatis, s.birimMaliyet]).toEqual([NaN, NaN]);
    expect(s.net).toBe(1000);
  });
  it('maliyetli payı olmayan kartta bütün sayılar bilinmiyor', () => {
    const s = g({ smm: 0, maliyetliSatisNeti: 0, maliyetliMiktar: 0, maliyetliSatir: 0, maliyetsizSatir: 2, maliyetsizSatisNeti: 90, maliyetsizMiktar: 3 });
    expect([s.miktar, s.net, s.maliyet, s.brut, s.marj, s.birimSatis, s.birimMaliyet]).toEqual(Array(7).fill(NaN));
    expect(s.notlar).toEqual([{ kod: 'maliyetsizSatir', adet: 2, tutar: 90, miktar: 3 }]);
  });
  it('maliyeti 0 olan maliyetli iade sayılı satırdır', () => {
    expect(g({ smm: 0, maliyetliSatisNeti: -50, maliyetliMiktar: -1, maliyetliSatir: 0 }).brut).toBe(-50);
  });
  it('not koşulları: hepsi birlikte, sıfır sayaç not üretmez', () => {
    expect(g({ netiBilinmeyenSatir: 1, maliyetsizSatisIadesi: 3, kapali: true }).notlar)
      .toEqual([{ kod: 'netiBilinmeyenSatir', adet: 1 }, { kod: 'maliyetsizSatisIadesi', adet: 3 }, { kod: 'kapali' }]);
  });
  it('gün ve evrak numarası yazımı', () => {
    expect(gunYazisi('2026-03-05')).toBe('05.03.2026');
    expect([evrakNo('ORN', '7'), evrakNo('', '7'), evrakNo('ORN', '')]).toEqual(['ORN7', '7', '']);
  });
});

describe('sıralama ve arama', () => {
  const liste = [
    g({ kod: 'ORN-Ç', ad: 'Ççç' }),
    g({ kod: 'ORN-C', ad: undefined, maliyetliSatisNeti: 700 }),
    g({ kod: 'ORN-D', ad: 'Örnek İnce', smm: 0, maliyetliSatisNeti: 0, maliyetliMiktar: 0, maliyetliSatir: 0 }),
    g({ kod: 'ORN-A', ad: 'Aaa', maliyetliSatisNeti: 900 }),
    g({ kod: 'ORN-B', ad: 'Bbb', maliyetliSatisNeti: 900 }),
  ];
  const kodlar = (arama: string, anahtar?: SiralamaAnahtari, azalan = false) =>
    satirlariSec(liste, arama, anahtar ? { anahtar, azalan } : null).map(s => s.kod.slice(4)).join('');
  it('anahtar yoksa sunucu sırası', () => expect(kodlar('')).toBe('ÇCDAB'));
  it('sayı sütununda bilinmeyen iki yönde de sonda, eşitlikte sunucu sırası', () => {
    expect(kodlar('', 'brut')).toBe('CABÇD');
    expect(kodlar('', 'brut', true)).toBe('ÇABCD');
  });
  it('kod Türkçe sırayla', () => {
    expect(kodlar('', 'kod')).toBe('ABCÇD');
    expect(kodlar('', 'kod', true)).toBe('DÇCBA');
  });
  it('adsız kart iki yönde de sonda', () => {
    expect(kodlar('', 'ad')).toBe('ABÇDC');
    expect(kodlar('', 'ad', true)).toBe('DÇBAC');
  });
  it('arama kodda ve adda', () => {
    expect(kodlar('orn-b')).toBe('B');
    expect(kodlar('ince')).toBe('D');
    expect(kodlar('yok')).toBe('');
  });
});

it('özet brüt kâr dönem toplamından gelir (kuruş, eksi sıfır yok)', () => {
  expect(dokumBrutKari({ maliyetliSatisNeti: 5000.015, smm: 1000, maliyetliSatir: 1 })).toBe(4000.02);
  expect(Object.is(dokumBrutKari({ maliyetliSatisNeti: 1, smm: 1.0000001, maliyetliSatir: 1 }), 0)).toBe(true);
});
it('maliyeti bilinen satış yokken özet brüt kâr bilinmiyor (0 değil)', () => {
  expect(dokumBrutKari({ maliyetliSatisNeti: 0, smm: 0, maliyetliSatir: 0 })).toBeNaN();
  // Satır varken 0 gerçek sonuçtur.
  expect(dokumBrutKari({ maliyetliSatisNeti: 0, smm: 0, maliyetliSatir: 2 })).toBe(0);
});

it('dosya adı dönemi: ay ya da aralık', () => {
  expect(dokumDonemAdi(2026, 3, null)).toBe('2026-03');
  expect(dokumDonemAdi(2026, 3, { from: '2026-01-02', to: '2026-02-03' })).toBe('2026-01-02_2026-02-03');
});

describe('CSV', () => {
  const k = ac('tr');
  const kayip = g({ kod: 'ORN-STOK-2', ad: undefined, birim: undefined, smm: 0, maliyetliSatisNeti: 0, maliyetliMiktar: 0, maliyetliSatir: 0, maliyetsizSatir: 1, maliyetsizSatisNeti: 80, maliyetsizMiktar: 1 });
  it('kartlar: başlıkta birim kodu, para 2 hane, miktar 4 hane, bilinmeyen boş', () => {
    const c = kartDokumuCsv([g({ smm: 100, maliyetliMiktar: 3.1234 }), kayip], usd, k);
    expect(c.basliklar).toEqual(['Stok kodu', 'Ad', 'Satış miktarı', 'Birim', 'Satış neti (USD)', 'Maliyet (USD)', 'Brüt kâr (USD)',
      'Marj %', 'Birim satış (USD)', 'Birim maliyet (USD)', 'Maliyetsiz satır', 'Maliyetsiz satış tutarı (USD)']);
    expect(c.satirlar).toEqual([
      ['ORN-STOK-1', 'Örnek Ürün', 3.1234, 'ADET', 25, 2.5, 22.5, 90, 8, 0.8, 0, 0],
      ['ORN-STOK-2', '', '', '', '', '', '', '', '', '', 1, 2],
    ]);
  });
  it('kur yoksa para hücreleri boş; TL tutar yabancı başlık altında yazılmaz', () => {
    const c = kartDokumuCsv([g()], { birim: 'EUR', kurlar: {} }, k);
    expect(c.satirlar[0]).toEqual(['ORN-STOK-1', 'Örnek Ürün', 4, 'ADET', '', '', '', 40, '', '', 0, '']);
    const t = kartKatmanlariCsv([g({ katmanlar: [katman('1', 600)], digerKatman: { adet: 1, maliyet: 5 } })], { birim: 'EUR' }, k);
    expect(t.satirlar.map(s => s.slice(8))).toEqual([['', ''], ['', '']]);
  });
  it('katmanlar: sütunlar, iade türü, altıncı katman «diğer» satırı, toplam kart maliyetine eşit', () => {
    const katmanlar = [katman('1', 200, { belgeNo: 'ORN-BELGE-1', cariKod: 'ORN-CARI-1' }), katman('', 120, { tur: 'iade', seri: '' }),
      katman('3', 100), katman('4', 90), katman('5', 60)];
    const c = kartKatmanlariCsv([g({ katmanlar, digerKatman: { adet: 1, maliyet: 30 } })], { birim: 'TRY' }, k);
    expect(c.basliklar).toEqual(['Stok kodu', 'Ad', 'Tür', 'Tarih', 'Evrak no', 'Belge no', 'Cari kodu', 'Miktar', 'Birim maliyet (TRY)', 'Maliyet (TRY)']);
    expect(c.satirlar[0]).toEqual(['ORN-STOK-1', 'Örnek Ürün', 'alış', '05.03.2026', 'ORN1', 'ORN-BELGE-1', 'ORN-CARI-1', 2, 100, 200]);
    expect(c.satirlar[1]).toEqual(['ORN-STOK-1', 'Örnek Ürün', 'satış iadesi', '05.03.2026', '', '', '', 2, 60, 120]);
    expect(c.satirlar[5]).toEqual(['ORN-STOK-1', 'Örnek Ürün', 'diğer (1 katman)', '', '', '', '', '', '', 30]);
    expect(c.satirlar.reduce((t, s) => t + Number(s[9]), 0)).toBe(600);
  });
});
