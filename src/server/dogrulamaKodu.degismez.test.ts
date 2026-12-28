// @vitest-environment node
/**
 * dogrulamaKodu.degismez.test.ts — kaynak çiti: doğrulama kodu denetiminin `server.ts`'e nasıl bağlandığı. Davranışı
 * `dogrulamaKodu.zincir.test.ts` ölçer; burada kaynağın biçimi sabitlenir. Yorum satırları sayılmaz.
 */
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const KOK = path.resolve(__dirname, '../..');
const kodu = (dosya: string): string =>
  fs.readFileSync(path.join(KOK, dosya), 'utf8').split('\n').filter(s => !/^\s*(\/\/|\/\*|\*)/.test(s)).join('\n');
const sunucu = kodu('server.ts');
/** `bas` ile `son` arasındaki parça; ikisi de bulunmak zorunda. */
function parca(bas: string, son: string): string {
  const a = sunucu.indexOf(bas);
  const b = sunucu.indexOf(son, a + bas.length);
  expect([bas, a >= 0, b > a]).toEqual([bas, true, true]);
  return sunucu.slice(a, b);
}
function kaynaklar(dizin: string): string[] {
  return fs.readdirSync(path.join(KOK, dizin), { withFileTypes: true }).flatMap(g => {
    const yol = `${dizin}/${g.name}`;
    if (g.isDirectory()) return kaynaklar(yol);
    return /\.tsx?$/.test(g.name) && !/\.test\.tsx?$/.test(g.name) ? [yol] : [];
  });
}

describe('doğrulama kodu denetimi — kaynak çiti', () => {
  it('`server.ts` içinde `window:` seçeneği ve tip zorlaması yok', () => {
    expect(sunucu).not.toMatch(/\bwindow\s*:/);
    expect(sunucu).not.toContain('as Parameters<typeof');
  });

  it('kitaplığın doğrulama işlevi yalnız `dogrulamaKodu.ts` içinde çağrılır', () => {
    // Kitaplığın alt yolları (`otplib/…`) da sayılır.
    const KITAPLIK = /['"]otplib(\/[^'"]*)?['"]/g;
    const kullananlar = ['server.ts', ...kaynaklar('src')].filter(d => kodu(d).match(KITAPLIK) !== null);
    expect(kullananlar.sort()).toEqual(['server.ts', 'src/server/dogrulamaKodu.ts']);
    expect(sunucu.match(KITAPLIK)).toHaveLength(1);
    expect(kodu('src/server/dogrulamaKodu.ts').match(KITAPLIK)).toEqual(["'otplib'"]);
    expect(sunucu).toContain('import { generateSecret as totpSecret, generateURI as totpURI } from "otplib";');
  });

  it('denetim ve ayırma tek EŞZAMANLI işlevdedir', () => {
    const islev = parca('const mfaKodAyir = (', '\n    };');
    expect(islev).not.toMatch(/\basync\b|\bawait\b/);
    for (const adim of ['kodDenetle(secret, code)', 'mfaKullanilan.get(uid)', 'mfaKullanilan.set(uid, yeni)']) expect(islev).toContain(adim);
    expect(sunucu.match(/\bkodDenetle\(/g)).toHaveLength(1);
  });

  it('kayıt doğrulama ve kapatmada denetim, güncelleme / silme sorgusundan önce gelir; giriş de aynı işlevi kullanır', () => {
    for (const [uc, sonraki, sorgu] of [
      ["app.post('/api/mfa/enroll/verify'", "app.post('/api/mfa/verify'", 'UPDATE mfa_secrets SET enabled = true'],
      ["app.post('/api/mfa/disable'", "app.get('/api/db/stream'", 'DELETE FROM mfa_secrets'],
    ]) {
      const govde = parca(uc, sonraki);
      expect([uc, govde.indexOf('mfaKodAyir(') >= 0, govde.indexOf('mfaKodAyir(') < govde.indexOf(sorgu)]).toEqual([uc, true, true]);
    }
    expect(parca("app.post('/api/mfa/verify'", "app.post('/api/mfa/disable'")).toContain('mfaKodAyir(');
  });

  it('kullanılan adım kaydında gizli anahtarın kendisi tutulmaz (yalnız özeti)', () => {
    expect(sunucu).toContain('const mfaKullanilan = new Map<string, { sirOzeti: string; adim: number }>();');
    expect(sunucu).toContain("const sirOzeti = createHash('sha256').update(secret).digest('hex');");
    expect(sunucu).toContain('const yeni = { sirOzeti, adim: s.adim };');
    expect([...sunucu.matchAll(/mfaKullanilan\.set\(uid, (\w+)\)/g)].map(m => m[1]).sort()).toEqual(['onceki', 'yeni']);
  });
});
