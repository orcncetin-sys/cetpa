/**
 * useMuhasebeEsikleri.kaynak.test.ts — D1 kaynak çiti: kanca değeri sunucu ucundan okur; `settings` belgesine istemci DİNLEYİCİSİ yok
 * (yetkisiz rol dinleyicide sessizce varsayılana düşüyordu). Yazma `settings`'e `setDoc` ile kalır (kuralı değişmedi).
 */
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const kod = fs.readFileSync(path.resolve(__dirname, 'useMuhasebeEsikleri.ts'), 'utf8')
  .replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

describe('useMuhasebeEsikleri — kaynak çiti (D1)', () => {
  it('`settings` belgesine dinleyici yok (onSnapshot / getDoc içe aktarılmaz, çağrılmaz)', () => {
    expect(kod).not.toMatch(/onSnapshot/);
    expect(kod).not.toMatch(/\bgetDoc\b/);
  });
  it('okuma `/api/muhasebe/esikler` ucundan; geçerlilik kuralı ortak modülden (kanca kendi kuralını yazmaz)', () => {
    expect(kod).toMatch(/\/api\/muhasebe\/esikler/);
    expect(kod).toMatch(/from '\.\.\/lib\/muhasebeEsikleri'/);
    expect(kod).not.toMatch(/Number\.isFinite/);
  });
  it('yazma yetkisi rbac işlevinden sorulur; kancada rol adı gömülü değil', () => {
    expect(kod).toMatch(/isAllowed\(/);
    expect(kod).not.toMatch(/'(Admin|Manager|Accounting)'/);
  });
});
