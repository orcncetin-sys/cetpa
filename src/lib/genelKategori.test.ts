import { describe, it, expect } from 'vitest';
import { genelKategoriMi } from './genelKategori';

describe('genelKategoriMi («Genel» yüklemi)', () => {
  it('kırpar ve Türkçe küçültür: «Genel», « GENEL », «genel» tanınır', () => {
    for (const v of ['Genel', ' GENEL ', 'genel', '\tGeNeL\n']) expect(genelKategoriMi(v), JSON.stringify(v)).toBe(true);
  });
  it('başka kategori, boş metin ve «Genel Giderler» tanınmaz', () => {
    for (const v of ['', 'Boya', 'Genel Giderler', 'Genelge']) expect(genelKategoriMi(v), v).toBe(false);
  });
});
