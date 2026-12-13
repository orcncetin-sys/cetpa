/**
 * yetkiKaydi.testDuzenegi.ts — yetki kayıtları için küçük düzenek. TEST-ONLY.
 *
 * Kayıt biçimi: JSON dizi (dize satırları); ilk öğe `#` ile başlayan tek açıklama satırı, öteki satırlar kayıt satırlarıdır.
 * Bayraksız koşuda dosya yoksa ya da içeriği farklıysa test kırmızıdır; dosya yalnız açık bayrakla yazılır:
 *   YETKI_KAYIT_YAZ=1 npx vitest run <test dosyası>
 */
import { expect } from 'vitest';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

/** Kod noktası sırası (yerel ayara bağlı değil): kayıtlar her makinede aynı sıralanır. */
export const kodSirasi = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

const dizeDizisiMi = (v: unknown): v is string[] => Array.isArray(v) && v.every(o => typeof o === 'string');

/** Açıklama satırı sözleşmesi: en az iki öğe, ilk öğe `#` ile başlar, başka öğe `#` ile başlamaz. */
function bicimiSina(satirlar: string[]): void {
  expect(satirlar.length, 'kayıt en az iki öğe taşır').toBeGreaterThanOrEqual(2);
  expect(satirlar[0].startsWith('#'), 'ilk öğe açıklama satırı').toBe(true);
  expect(satirlar.slice(1).filter(s => s.startsWith('#')), 'başka açıklama satırı yok').toEqual([]);
}

/** Açıklama satırı birebir; öteki her satır `desen`e uyar (kayıtlarda serbest metin yoktur). */
export function dilBilgisiniSina(satirlar: string[], aciklama: string, desen: RegExp): void {
  expect(satirlar[0]).toBe(aciklama);
  expect(satirlar.slice(1).filter(s => !desen.test(s)), 'dil bilgisine uymayan satırlar').toEqual([]);
}

/** `satirlar`ı kayıt dosyasıyla karşılaştırır. Yazma yalnız `YETKI_KAYIT_YAZ=1` iken. */
export function kayitDogrula(dosyaYolu: string, satirlar: string[]): void {
  bicimiSina(satirlar);
  if (process.env.YETKI_KAYIT_YAZ === '1') {
    mkdirSync(dirname(dosyaYolu), { recursive: true });
    writeFileSync(dosyaYolu, `${JSON.stringify(satirlar, null, 2)}\n`);
    return;
  }
  expect(existsSync(dosyaYolu), 'kayıt dosyası yok; YETKI_KAYIT_YAZ=1 ile üretilir').toBe(true);
  const kayit: unknown = JSON.parse(readFileSync(dosyaYolu, 'utf8'));
  if (!dizeDizisiMi(kayit)) throw new Error('kayıt dize dizisi değil');
  bicimiSina(kayit);
  expect(satirlar).toEqual(kayit);
}
