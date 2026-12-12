/**
 * muhasebeEsikleri.test.ts — onay limiti yetki kapısının saf yardımcıları: hangi belge kimliği eşik belgesidir, limit değişti mi.
 */
import { describe, it, expect } from 'vitest';
import { esikBelgesiMi, onayLimitiDegisti } from './muhasebeEsikleri';

describe('esikBelgesiMi — çözülmüş GERÇEK belge kimliği', () => {
  it('düz anahtar ve kiracıya özel anahtar eşik belgesidir', () => {
    expect(esikBelgesiMi('muhasebeEsikleri')).toBe(true);
    expect(esikBelgesiMi('FIRMA-A__muhasebeEsikleri')).toBe(true);
  });
  it('öteki ayar belgeleri ve benzer adlar değildir', () => {
    expect(esikBelgesiMi('app')).toBe(false);
    expect(esikBelgesiMi('FIRMA-A__app')).toBe(false);
    expect(esikBelgesiMi('muhasebeEsikleriYedek')).toBe(false);
    expect(esikBelgesiMi('FIRMA-A__muhasebeEsikleri__x')).toBe(false);
    expect(esikBelgesiMi('')).toBe(false);
  });
});

describe('onayLimitiDegisti — Object.is karşılaştırması', () => {
  it('aynı değer → değişmedi (başka alanlar önemsiz)', () => {
    expect(onayLimitiDegisti({ onayLimiti: 5, hatirlatmaGunleri: [1] }, { onayLimiti: 5, hatirlatmaGunleri: [2] })).toBe(false);
  });
  it('farklı değer → değişti', () => {
    expect(onayLimitiDegisti({ onayLimiti: 5 }, { onayLimiti: 6 })).toBe(true);
    expect(onayLimitiDegisti({ onayLimiti: 5 }, { onayLimiti: '5' })).toBe(true);   // tür değişimi de değişikliktir
  });
  it('alan düştü ya da ilk kez geldi → değişti; ikisinde de yok → değişmedi', () => {
    expect(onayLimitiDegisti({ onayLimiti: 5 }, {})).toBe(true);
    expect(onayLimitiDegisti({}, { onayLimiti: 5 })).toBe(true);
    expect(onayLimitiDegisti({}, { hatirlatmaGunleri: [1] })).toBe(false);
  });
  it('0 ile yok ve null ile yok ayrı değerlerdir', () => {
    expect(onayLimitiDegisti({}, { onayLimiti: 0 })).toBe(true);
    expect(onayLimitiDegisti({ onayLimiti: null }, {})).toBe(true);
  });
});
