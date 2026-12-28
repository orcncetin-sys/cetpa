// @vitest-environment node
/**
 * dogrulamaKodu.test.ts — iki adımlı doğrulama kodunun denetimi: biçim, saat toleransı ve dönen adım.
 * Saat her vakada `simdiSn` ile sabittir; gizli anahtarlar uydurmadır.
 */
import { describe, it, expect } from 'vitest';
import { generateSync } from 'otplib';
import { kodDenetle } from './dogrulamaKodu';

const ANAHTAR = 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP';
const ADIM = 56_666_667;
const ADIM_BASI = ADIM * 30;

/** `ADIM`e göre `fark` adım ötesinde üretilen kod. */
const kod = (fark: number): string => generateSync({ secret: ANAHTAR, epoch: ADIM_BASI + fark * 30 });

describe('kodDenetle — şimdiki ve bir önceki adım kabul edilir', () => {
  it.each([0, 15, 29])('adımın %i. saniyesinde: önceki ve şimdiki kabul; iki önceki, sonraki ve iki sonraki ret', (saniye) => {
    const sonuc = (fark: number) => kodDenetle(ANAHTAR, kod(fark), ADIM_BASI + saniye);
    expect(sonuc(-2)).toEqual({ gecerli: false });
    expect(sonuc(-1)).toEqual({ gecerli: true, adim: ADIM - 1 });
    expect(sonuc(0)).toEqual({ gecerli: true, adim: ADIM });
    expect(sonuc(1)).toEqual({ gecerli: false });
    expect(sonuc(2)).toEqual({ gecerli: false });
  });

  it('dönen adım kodun üretildiği adımdır, denetlendiği adım değil', () => {
    expect(kodDenetle(ANAHTAR, kod(0), ADIM_BASI + 30)).toEqual({ gecerli: true, adim: ADIM });
  });

  it('`simdiSn` verilmezse bugünkü saat kullanılır', () => {
    const sonuc = kodDenetle(ANAHTAR, generateSync({ secret: ANAHTAR }));
    expect(sonuc.gecerli).toBe(true);
  });
});

describe('kodDenetle — biçim ve gizli anahtar', () => {
  it.each(['', 'abcdef', '12345a', '12345', '1234567', '123 45', ' 123456', '123456 ', '123456\n'])(
    'altı rakam olmayan kod %j: geçersiz döner, fırlatmaz',
    (token) => {
      expect(kodDenetle(ANAHTAR, token, ADIM_BASI)).toEqual({ gecerli: false });
    },
  );

  it.each(['', 'KISA', '!!!!'])('kullanılamayan gizli anahtar %j: hata yakalanmaz', (anahtar) => {
    expect(() => kodDenetle(anahtar, '123456', ADIM_BASI)).toThrow();
  });
});
