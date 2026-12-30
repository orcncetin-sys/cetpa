/**
 * `SatinAlmaDurumGovdesi` — satın alma durum ucunun üç gövde biçimi (şartname «geri alma» GA2). Veriler uydurmadır.
 */
import { describe, it, expect } from 'vitest';
import { SatinAlmaDurumGovdesi } from './schemas';

const gecer = (g: unknown): boolean => SatinAlmaDurumGovdesi.safeParse(g).success;

describe('SatinAlmaDurumGovdesi', () => {
  it('ileri adım ve iptal: yalnız `durum`', () => {
    for (const durum of ['Sipariş Edildi', 'İptal Edildi']) expect(gecer({ durum }), durum).toBe(true);
  });
  it('teslim: `stokSunucuda: true`; işaretsiz gövde de şemadan geçer (409 kararı uçtadır)', () => {
    expect(SatinAlmaDurumGovdesi.parse({ durum: 'Teslim Alındı', stokSunucuda: true })).toEqual({ durum: 'Teslim Alındı', stokSunucuda: true });
    expect(SatinAlmaDurumGovdesi.parse({ durum: 'Teslim Alındı' })).toEqual({ durum: 'Teslim Alındı' });
  });
  it('geri alma: iki hedef, `geriAl: true`', () => {
    for (const durum of ['Beklemede', 'Sipariş Edildi']) expect(SatinAlmaDurumGovdesi.parse({ durum, geriAl: true })).toEqual({ durum, geriAl: true });
  });
  it.each([
    ['bayraksız Beklemede', { durum: 'Beklemede' }],
    ['geriAl false', { durum: 'Beklemede', geriAl: false }],
    ['geriAl false (Sipariş Edildi)', { durum: 'Sipariş Edildi', geriAl: false }],
    ['geriAl + teslim', { durum: 'Teslim Alındı', geriAl: true }],
    ['geriAl + iptal', { durum: 'İptal Edildi', geriAl: true }],
    ['stokSunucuda false', { durum: 'Teslim Alındı', stokSunucuda: false }],
    ['stokSunucuda teslim dışında', { durum: 'Sipariş Edildi', stokSunucuda: true }],
    ['iki bayrak', { durum: 'Sipariş Edildi', geriAl: true, stokSunucuda: true }],
    ['fazla alan', { durum: 'Sipariş Edildi', ek: 1 }],
    ['fazla alan (teslim)', { durum: 'Teslim Alındı', stokSunucuda: true, ek: 1 }],
    ['fazla alan (geri alma)', { durum: 'Beklemede', geriAl: true, ek: 1 }],
    ['küme dışı durum', { durum: 'Taslak' }],
    ['durumsuz', { geriAl: true }],
    ['boş', {}],
  ])('%s: ret', (_ad, g) => {
    expect(gecer(g)).toBe(false);
  });
});
