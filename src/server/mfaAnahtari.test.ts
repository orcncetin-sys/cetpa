// @vitest-environment node
/**
 * mfaAnahtari.test.ts — iki adımlı doğrulama çerezinin imza anahtarı: seçim sırası + `server.ts` bağlama çitleri.
 * Davranış (sahte sırlar, gerçek sunucu) `mfaCerezi.zincir.test.ts`'te. Buradaki sır değerlerinin hepsi uydurmadır.
 */
import { describe, it, expect } from 'vitest';
import { createHash, createHmac } from 'node:crypto';
import { join } from 'node:path';
import { mfaCerezAnahtari } from './mfaAnahtari';
import { kodSatirlari, SRC_KOK } from '../test/kaynakTarama';

const CEREZ_SIRRI = 'uydurma-cerez-sirri';
const FIREBASE = '-----BEGIN PRIVATE KEY-----\nuydurma-deger\n-----END PRIVATE KEY-----\n';
const OTURUM = 'uydurma-oturum-sirri';

/** `server.ts`'te bugüne kadar duran ifade, AYRICA yazılmıştır (mevcut kurulumun anahtarı değişmemeli). */
const oncekiIfade = (o: { MFA_COOKIE_SECRET?: string; FIREBASE_PRIVATE_KEY?: string }): string =>
  o.MFA_COOKIE_SECRET
  || createHash('sha256').update(o.FIREBASE_PRIVATE_KEY || 'cetpa-mfa-fallback').digest('hex');

const oturumdanTureyen = createHmac('sha256', OTURUM).update('cetpa-mfa-cerezi-v1').digest('hex');
const GELISTIRME_YEDEGI = createHash('sha256').update('cetpa-mfa-fallback').digest('hex');

describe('mfaCerezAnahtari — dört durum', () => {
  it('(1) çerez sırrı tanımlıysa o (önceki ifadeyle aynı)', () => {
    const o = { MFA_COOKIE_SECRET: CEREZ_SIRRI };
    expect(mfaCerezAnahtari(o)).toBe(CEREZ_SIRRI);
    expect(mfaCerezAnahtari(o)).toBe(oncekiIfade(o));
  });
  it('(2) Firebase anahtarı tanımlıysa özeti (önceki ifadeyle bayt bayt aynı)', () => {
    const o = { FIREBASE_PRIVATE_KEY: FIREBASE };
    expect(mfaCerezAnahtari(o)).toBe(createHash('sha256').update(FIREBASE).digest('hex'));
    expect(Buffer.from(mfaCerezAnahtari(o)).equals(Buffer.from(oncekiIfade(o)))).toBe(true);
  });
  it('(3) yalnız oturum sırrı: ondan türetilir; sabit yedekten ve sırrın kendisinden farklı, kararlı', () => {
    const a = mfaCerezAnahtari({ SESSION_TOKEN_SECRET: OTURUM });
    expect(a).toBe(oturumdanTureyen);
    expect(a).not.toBe(GELISTIRME_YEDEGI);
    expect(a).not.toBe(OTURUM);
    expect(mfaCerezAnahtari({ SESSION_TOKEN_SECRET: OTURUM })).toBe(a);
    expect(mfaCerezAnahtari({ SESSION_TOKEN_SECRET: `${OTURUM}-2` })).not.toBe(a);
  });
  it('(4) hiçbiri yoksa geliştirme yedeği', () => {
    expect(mfaCerezAnahtari({})).toBe(GELISTIRME_YEDEGI);
    expect(mfaCerezAnahtari({})).toBe(oncekiIfade({}));
  });
});

describe('mfaCerezAnahtari — boş dize tanımsız gibidir, boşluk kırpılmaz', () => {
  it('boş çerez sırrı → sıradaki kaynak', () => {
    expect(mfaCerezAnahtari({ MFA_COOKIE_SECRET: '', FIREBASE_PRIVATE_KEY: FIREBASE })).toBe(oncekiIfade({ FIREBASE_PRIVATE_KEY: FIREBASE }));
    expect(mfaCerezAnahtari({ MFA_COOKIE_SECRET: '', SESSION_TOKEN_SECRET: OTURUM })).toBe(oturumdanTureyen);
  });
  it('boş Firebase anahtarı → oturum sırrı', () => {
    expect(mfaCerezAnahtari({ FIREBASE_PRIVATE_KEY: '', SESSION_TOKEN_SECRET: OTURUM })).toBe(oturumdanTureyen);
  });
  it('üçü de boş → geliştirme yedeği', () => {
    expect(mfaCerezAnahtari({ MFA_COOKIE_SECRET: '', FIREBASE_PRIVATE_KEY: '', SESSION_TOKEN_SECRET: '' })).toBe(GELISTIRME_YEDEGI);
  });
  it('yalnız boşluktan oluşan çerez sırrı önceki ifadedeki gibi dolu sayılır', () => {
    const o = { MFA_COOKIE_SECRET: ' ', SESSION_TOKEN_SECRET: OTURUM };
    expect(mfaCerezAnahtari(o)).toBe(' ');
    expect(mfaCerezAnahtari(o)).toBe(oncekiIfade(o));
  });
});

describe('mfaCerezAnahtari — öncelik', () => {
  it('üçü de doluyken çerez sırrı', () => {
    expect(mfaCerezAnahtari({ MFA_COOKIE_SECRET: CEREZ_SIRRI, FIREBASE_PRIVATE_KEY: FIREBASE, SESSION_TOKEN_SECRET: OTURUM })).toBe(CEREZ_SIRRI);
  });
  it('Firebase anahtarı ile oturum sırrı doluyken Firebase özeti', () => {
    expect(mfaCerezAnahtari({ FIREBASE_PRIVATE_KEY: FIREBASE, SESSION_TOKEN_SECRET: OTURUM }))
      .toBe(createHash('sha256').update(FIREBASE).digest('hex'));
  });
});

describe('bağlama çitleri (yorumsuz kod)', () => {
  const sunucu = kodSatirlari(join(SRC_KOK, '..', 'server.ts'));
  const eslesen = (desen: RegExp): number[] => sunucu.filter(s => desen.test(s.kod)).map(s => s.n);

  it('`server.ts` geliştirme yedeğini adıyla taşımaz', () => {
    expect(eslesen(/cetpa-mfa-fallback/)).toEqual([]);
  });
  it('anahtar TEK satırda bu modülden gelir', () => {
    expect(eslesen(/^\s*const MFA_COOKIE_SECRET = mfaCerezAnahtari\(process\.env\);\s*$/)).toHaveLength(1);
    expect(eslesen(/\bMFA_COOKIE_SECRET\s*=[^=]/)).toHaveLength(1);
  });
  it('çerez imzası dize eşitliğiyle karşılaştırılmaz', () => {
    expect(eslesen(/sig\s*[!=]==?\s*expected|expected\s*[!=]==?\s*sig/)).toEqual([]);
  });
  it('çerez imzası bayt uzunluğu korumalı sabit zamanlı karşılaştırılır (TEK satır)', () => {
    expect(eslesen(/if \(a\.length !== b\.length \|\| !timingSafeEqual\(a, b\)\) return false;/)).toHaveLength(1);
  });
  it('modül ortamı kendisi okumaz', () => {
    expect(kodSatirlari(join(SRC_KOK, 'server', 'mfaAnahtari.ts')).filter(s => /process\.env/.test(s.kod))).toEqual([]);
  });
});
