/**
 * hataParcaDeseni.test.ts — «eksik paket / tembel yükleme hatası» tanımının tek yeri (YY-1.1, K2 `parca` türü).
 */
import { describe, it, expect } from 'vitest';
import { PARCA_HATASI_DESENI, parcaHatasiMi } from './hataParcaDeseni';

describe('parcaHatasiMi', () => {
  it('tarayıcıların eksik paket / tembel yükleme iletileri → true (büyük / küçük harf fark etmez)', () => {
    for (const ileti of [
      'Failed to fetch dynamically imported module: https://app.cetpa.com.tr/assets/MuhasebePage-DXcj3p0a.js',
      'Loading chunk 42 failed.',
      'error loading dynamically imported module',
      'Importing a module script failed.',
      'TypeError: Failed to fetch',
      'LOADING CHUNK 7 FAILED',
    ]) expect(parcaHatasiMi(ileti), ileti).toBe(true);
  });

  it('gerçek uygulama hataları → false; metin olmayan girdi → false', () => {
    for (const ileti of ['Cannot read properties of undefined (reading \'localeCompare\')', 'x is not a function', 'Unexpected token < in JSON', '']) expect(parcaHatasiMi(ileti), ileti).toBe(false);
    for (const g of [undefined, null, 5, {}, ['Loading chunk'], new Error('Loading chunk 1 failed')]) expect(parcaHatasiMi(g)).toBe(false);
  });

  it('desen `g` bayrağı taşımaz (taşısaydı `test` çağrıları arasında `lastIndex` sızar, ikinci çağrı yanlış false verirdi)', () => {
    expect(PARCA_HATASI_DESENI.global).toBe(false);
    expect([parcaHatasiMi('Loading chunk 1 failed'), parcaHatasiMi('Loading chunk 1 failed')]).toEqual([true, true]);
  });
});
