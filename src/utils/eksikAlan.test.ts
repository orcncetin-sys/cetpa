import { describe, it, expect } from 'vitest';
import { alanMetni, metinSirala } from './eksikAlan';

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
