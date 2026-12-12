// @vitest-environment node
/**
 * Sunucunun dinleyeceği ana makine (şartname «dinleme adresi» K1): üretimde varsayılan yalnız yerel adres,
 * geliştirme ve testte bütün arayüzler; `LISTEN_HOST` her iki durumda baskın, boş değer yok sayılır; genel `HOST` değişkeni okunmaz.
 * Kaynak çiti: `server.ts` içindeki `listen(` çağrısında ana makine sabit dize olamaz.
 */
import { describe, it, expect } from 'vitest';
import { join } from 'node:path';
import { dinlemeAnaMakinesi } from './dinlemeAdresi';
import { kodSatirlari, SRC_KOK } from '../test/kaynakTarama';

describe('dinlemeAnaMakinesi', () => {
  it('üretim + LISTEN_HOST yok → yalnız yerel adres', () => {
    expect(dinlemeAnaMakinesi({}, true)).toBe('127.0.0.1');
  });
  it('üretim + LISTEN_HOST=0.0.0.0 → bütün arayüzler (kapsayıcı / geri alma)', () => {
    expect(dinlemeAnaMakinesi({ LISTEN_HOST: '0.0.0.0' }, true)).toBe('0.0.0.0');
  });
  it('geliştirme / test → bütün arayüzler (bugünkü davranış)', () => {
    expect(dinlemeAnaMakinesi({}, false)).toBe('0.0.0.0');
  });
  it('geliştirmede de LISTEN_HOST baskın', () => {
    expect(dinlemeAnaMakinesi({ LISTEN_HOST: '127.0.0.1' }, false)).toBe('127.0.0.1');
  });
  it('boş ya da yalnız boşluktan oluşan LISTEN_HOST yok sayılır', () => {
    expect(dinlemeAnaMakinesi({ LISTEN_HOST: '' }, true)).toBe('127.0.0.1');
    expect(dinlemeAnaMakinesi({ LISTEN_HOST: '   ' }, true)).toBe('127.0.0.1');
    expect(dinlemeAnaMakinesi({ LISTEN_HOST: '' }, false)).toBe('0.0.0.0');
  });
  it('genel `HOST` değişkeni OKUNMAZ (kabuklar ve araçlar onu makine adıyla doldurabilir)', () => {
    expect(dinlemeAnaMakinesi({ HOST: 'ornek-makine.test' }, true)).toBe('127.0.0.1');
    expect(dinlemeAnaMakinesi({ HOST: 'ornek-makine.test' }, false)).toBe('0.0.0.0');
  });
  it('LISTEN_HOST değerinin çevresindeki boşluk atılır', () => {
    expect(dinlemeAnaMakinesi({ LISTEN_HOST: ' 0.0.0.0 ' }, true)).toBe('0.0.0.0');
  });
});

describe('server.ts — dinleme çağrısı kaynak çiti', () => {
  const kod = kodSatirlari(join(SRC_KOK, '..', 'server.ts'));
  const dinleme = kod.filter(s => /\.listen\(/.test(s.kod));

  it('tek dinleme çağrısı var ve ana makine sabit dize değil', () => {
    expect(dinleme).toHaveLength(1);
    const satir = dinleme[0].kod;
    expect(satir).toMatch(/\.listen\(PORT,\s*HOST\b/);
    expect(satir).not.toMatch(/\.listen\([^)]*['"`][0-9a-zA-Z.:]+['"`]/);
  });
  it('HOST yalnız dinlemeAnaMakinesi ile üretilir', () => {
    const metin = kod.map(s => s.kod).join('\n');
    expect(metin).toMatch(/const HOST = dinlemeAnaMakinesi\(process\.env, isProd\)/);
  });
});
