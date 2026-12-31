/** tutarYazisi.test.ts: tutarın yazıyla karşılığı (şartname «Tahsilat makbuzu» MK12). */
import { describe, it, expect } from 'vitest';
import { tutarYazisi } from './tutarYazisi';

describe('tutarYazisi', () => {
  it.each([
    [0.01, 'Bir Kuruş'],
    [0.5, 'Elli Kuruş'],
    [1, 'Bir Türk lirası'],
    [1000, 'Bin Türk lirası'],
    [1000000, 'Birmilyon Türk lirası'],
    [2250.05, 'İkibinikiyüzelli Türk lirası Beş Kuruş'],
    [101101.11, 'Yüzbirbinyüzbir Türk lirası Onbir Kuruş'],
    [6.6, 'Altı Türk lirası Altmış Kuruş'],
    [3.04, 'Üç Türk lirası Dört Kuruş'],
    [1001000.1, 'Birmilyonbin Türk lirası On Kuruş'],
    [999999999.99, 'Dokuzyüzdoksandokuzmilyondokuzyüzdoksandokuzbindokuzyüzdoksandokuz Türk lirası Doksandokuz Kuruş'],
  ])('%s', (tutar, metin) => expect(tutarYazisi(tutar)).toBe(metin));

  it('sayısal metin de okunur, kayan nokta artığı kuruşa yuvarlanır', () => {
    expect(tutarYazisi('41250.00')).toBe('Kırkbirbinikiyüzelli Türk lirası');
    expect(tutarYazisi(1.005)).toBe('Bir Türk lirası Bir Kuruş');
  });

  it.each([0, 0.004, -1, 1000000000, 999999999.995, NaN, Infinity, null, undefined, '', 'on'])('aralık dışı ya da bilinmeyen: %s → null', (x) =>
    expect(tutarYazisi(x)).toBeNull());
});
