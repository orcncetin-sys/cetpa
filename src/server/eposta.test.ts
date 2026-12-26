// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { isValidEmail } from './eposta';

describe('isValidEmail — biçim kontrolü', () => {
  it.each(['a@ornek.test', 'a.b+c@alt.ornek.test'])('kabul: %s', (adres) => {
    expect(isValidEmail(adres)).toBe(true);
  });

  it.each(['a@ornek', 'a@ornek..test', 'a@.ornek.test', 'a@ornek.test.', 'a b@ornek.test', 'a@b@ornek.test'])('ret: %s', (adres) => {
    expect(isValidEmail(adres)).toBe(false);
  });

  it('noktalı uzun girdide üstel / karesel geri izleme yok', () => {
    const girdi = 'a@' + '.'.repeat(60_000) + ' ';
    const bas = performance.now();
    expect(isValidEmail(girdi)).toBe(false);
    expect(performance.now() - bas).toBeLessThan(500);
  });
});
