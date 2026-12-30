import { describe, it, expect } from 'vitest';
import { alanMetni, metinSirala, sutunSirala } from './eksikAlan';

describe('alanMetni', () => {
  it('metin kendisi; sonlu sayı metne çevrilir', () => {
    expect(alanMetni('Örnek')).toBe('Örnek');
    expect(alanMetni('')).toBe('');
    expect(alanMetni(42)).toBe('42');
    expect(alanMetni(0)).toBe('0');
  });
  it('geri kalan her şey boş metin', () => {
    for (const d of [null, undefined, NaN, Infinity, {}, { a: 1 }, [], ['a'], true, false, { seconds: 1, nanoseconds: 0 }, new Date(0)]) {
      expect(alanMetni(d)).toBe('');
    }
  });
});

describe('metinSirala', () => {
  // Array.sort `undefined` öğeleri karşılaştırıcıya hiç vermez; öğeleri kutulayıp gerçek karşılaştırmayı sınarız.
  const sirala = (dizi: unknown[], azalan = false, yerel?: string) =>
    dizi.map(d => ({ d })).sort((a, b) => metinSirala(a.d, b.d, azalan, yerel)).map(k => k.d);
  it('iki yönde eksik değer sonda; eksikler kendi arasında kararlı', () => {
    const dizi = [undefined, 'b', null, 'a', '', 'c'];
    expect(sirala(dizi)).toEqual(['a', 'b', 'c', undefined, null, '']);
    expect(sirala(dizi, true)).toEqual(['c', 'b', 'a', undefined, null, '']);
  });
  it('eksik değer başta, ortada, sonda: sonuç aynı', () => {
    expect(sirala([undefined, 'a', 'b'])).toEqual(['a', 'b', undefined]);
    expect(sirala(['a', undefined, 'b'], true)).toEqual(['b', 'a', undefined]);
    expect(sirala(['a', 'b', undefined])).toEqual(['a', 'b', undefined]);
  });
  it('iki eksik değer 0 döner', () => {
    expect(metinSirala(undefined, '')).toBe(0);
    expect(metinSirala(null, {})).toBe(0);
  });
  it('tam kayıtta düz localeCompare ile aynı işaret (yerelli ve yerelsiz)', () => {
    const ornek = ['Işık', 'ipek', 'İpek', 'Ali', 'çam', 'Cem'];
    for (const x of ornek) for (const y of ornek) {
      expect(Math.sign(metinSirala(x, y, false, 'tr'))).toBe(Math.sign(x.localeCompare(y, 'tr')));
      expect(Math.sign(metinSirala(x, y))).toBe(Math.sign(x.localeCompare(y)));
      expect(Math.sign(metinSirala(x, y, true, 'tr'))).toBe(-Math.sign(x.localeCompare(y, 'tr')));
    }
  });
});

describe('sutunSirala — tablo sütunu', () => {
  const sirala = (dizi: unknown[], azalan = false) => dizi.map(d => ({ d })).sort((a, b) => sutunSirala(a.d, b.d, azalan)).map(k => k.d);
  it('belge numarası sayı gibi sıralanır: 1, 2, 10, 100', () => {
    expect(sirala(['1', '10', '100', '2', '21', '3'])).toEqual(['1', '2', '3', '10', '21', '100']);
    expect(sirala(['1', '10', '100', '2', '21', '3'], true)).toEqual(['100', '21', '10', '3', '2', '1']);
  });
  it('harfli seride de sayı kısmı sayı gibi; salt sayılar harflilerden önce', () => {
    expect(sirala(['A-10', 'A-9', 'ORN2026000000101', 'ORN2026000000099', '7'])).toEqual(['7', 'A-9', 'A-10', 'ORN2026000000099', 'ORN2026000000101']);
  });
  it('ad Türk alfabesiyle sıralanır, büyük / küçük harf ayırmaz', () => {
    const ad = ['Zeki', 'Şirin', 'çelik', 'İnce', 'Işık', 'Demir', 'Çınar', 'Sarı', 'Ünal', 'ali'];
    expect(sirala(ad)).toEqual(['ali', 'çelik', 'Çınar', 'Demir', 'Işık', 'İnce', 'Sarı', 'Şirin', 'Ünal', 'Zeki']);
  });
  it('gün metni (YYYY-AA-GG) zaman sırasında', () => {
    expect(sirala(['2026-10-02', '2026-09-30', '2025-12-31'])).toEqual(['2025-12-31', '2026-09-30', '2026-10-02']);
  });
  it('sayılar sayı olarak (eksi ve ondalık dâhil)', () => {
    expect(sirala([10, -5, 2.5, -40, 0])).toEqual([-40, -5, 0, 2.5, 10]);
    expect(sirala([10, -5, 2.5, -40, 0], true)).toEqual([10, 2.5, 0, -5, -40]);
  });
  it('bilinmeyen değer iki yönde de sonda, bilinenlerin sırasını bozmaz', () => {
    expect(sirala(['10', '', '2', null, '1', undefined])).toEqual(['1', '2', '10', '', null, undefined]);
    expect(sirala(['10', '', '2', null, '1', undefined], true)).toEqual(['10', '2', '1', '', null, undefined]);
    expect(sirala([5, NaN, 1, null, 3])).toEqual([1, 3, 5, NaN, null]);
    expect(sirala([5, NaN, 1, null, 3], true)).toEqual([5, 3, 1, NaN, null]);
  });
  it('«—» yer tutucusu da bilinmeyendir: iki yönde de sonda; tire içeren gerçek değer sırasında kalır', () => {
    expect(sirala(['Zeki', '—', 'Ahmet'])).toEqual(['Ahmet', 'Zeki', '—']);
    expect(sirala(['Zeki', '—', 'Ahmet'], true)).toEqual(['Zeki', 'Ahmet', '—']);
    expect(sirala(['B — şube', 'C', 'A'])).toEqual(['A', 'B — şube', 'C']);
  });
});
