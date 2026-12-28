// @vitest-environment node
/**
 * envanterYapilandirma.test.ts — ortam adı bayrakları, veritabanı adı son eki ve envanter modüllerinin kaynak çitleri.
 */
import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DENEME_SON_EKI, ORTAM_ADLARI, yapilandirmaVarligi, type YapilandirmaVarligi } from './envanterYapilandirma';

const olc = (ad: unknown, ortam: Record<string, string | undefined> = {}): YapilandirmaVarligi => {
  const r = yapilandirmaVarligi(ad, ortam);
  if ('hata' in r) throw new Error('bölüm ölçülemedi');
  return r;
};

describe('ortam bayrakları', () => {
  it('liste ve sırası sabit', () => {
    expect(Object.keys(olc('x').ortam)).toEqual([
      'CETPA_KIP', 'LISTEN_HOST', 'SESSION_TOKEN_SECRET', 'MFA_COOKIE_SECRET', 'FIREBASE_PRIVATE_KEY', 'FIREBASE_CLIENT_EMAIL',
      'GOOGLE_APPLICATION_CREDENTIALS', 'SUPER_ADMIN_EMAILS', 'SERVER_TENANT_COMPANY_ID', 'MIKRO_CRON_COMPANY_ID', 'MIKRO_CRON_SYNC',
      'STRIPE_SECRET_KEY', 'STRIPE_WEBHOOK_SECRET', 'SAP_SERVICE_LAYER_URL',
    ]);
    expect(Object.values(olc('x').ortam)).toEqual(ORTAM_ADLARI.map(() => false));
  });
  it('dolu değer `true`; boş, yalnız boşluk ve tanımsız `false`; liste dışı ad ve değer yanıtta yok', () => {
    const r = olc('x', {
      CETPA_KIP: 'deger-isareti-1', LISTEN_HOST: '', SESSION_TOKEN_SECRET: '   ', MFA_COOKIE_SECRET: undefined,
      MIKRO_CRON_SYNC: 'false', LISTE_DISI_AD: 'deger-isareti-2',
    });
    expect(r.ortam.CETPA_KIP).toBe(true);
    expect(r.ortam.MIKRO_CRON_SYNC).toBe(true);                  // tanımlı olmak yeter
    expect(r.ortam.LISTEN_HOST).toBe(false);
    expect(r.ortam.SESSION_TOKEN_SECRET).toBe(false);
    expect(r.ortam.MFA_COOKIE_SECRET).toBe(false);
    const metin = JSON.stringify(r);
    for (const yasak of ['deger-isareti-1', 'deger-isareti-2', 'LISTE_DISI_AD']) expect(metin).not.toContain(yasak);
  });
});

describe('veritabanı adı son eki', () => {
  it.each([
    ['x_staging', true], ['x_deneme', true], ['x_deneme_eski', false], ['x_staging2', false], ['deneme', false], ['x', false],
  ])('%s → %s', (ad, beklenen) => {
    expect(olc(ad).veritabani).toEqual({ denemeSonEki: beklenen });
  });
  it('ad yanıta girmez; metin olmayan ad bölümü düşürür', () => {
    expect(JSON.stringify(olc('uydurma_taban_deneme'))).not.toContain('uydurma_taban');
    for (const ad of [undefined, null, 5, {}]) expect(yapilandirmaVarligi(ad, {})).toEqual({ hata: true });
  });
});

describe('kaynak çitleri', () => {
  it.each(['envanterKiraci.ts', 'envanterStok.ts', 'envanterYapilandirma.ts', 'envanterOlcumu.ts'])(
    '%s: yazan / şema değiştiren SQL sözcüğü yok (yorumlar dâhil)', dosya => {
      const kaynak = readFileSync(join(__dirname, dosya), 'utf8');
      expect(kaynak.length).toBeGreaterThan(0);
      expect(kaynak).not.toMatch(/\b(INSERT|UPDATE|DELETE|ALTER|DROP|TRUNCATE|CREATE)\b/);
    });

  // Aynı kural çalışma kipi modülünde de yazılıdır; o dosya varsa iki desen bağlı kalır.
  const KIP_MODULU = join(__dirname, 'calismaKipi.ts');
  it.skipIf(!existsSync(KIP_MODULU))('calismaKipi.ts aynı veritabanı adı desenini kullanır', () => {
    expect(readFileSync(KIP_MODULU, 'utf8')).toContain(DENEME_SON_EKI.source);
  });
});
