/**
 * mikroRotaKaydi.testDuzenegi.ts — Mikro rota karakterizasyon kayıtları için küçük düzenek (YY-2.3, A0). TEST-ONLY.
 *
 * Kayıtlar `kayit/` altında okunur JSON'dur: SATIR DİZİSİ (her rota bir satır). Karşılaştırma `toEqual` iledir; kırmızıda
 * hangi satırın eklendiği, silindiği ya da değiştiği satır farkı olarak görünür.
 *
 * Kayıt yoksa ya da farklıysa test KIRMIZIDIR; sessizce yazılmaz. Dosya yalnız açık bayrakla (aynı `ALTIN_KAYIT_YAZ`) üretilir:
 *   ALTIN_KAYIT_YAZ=1 npx vitest run src/server/routes/mikroRoutes.karakterizasyon.test.ts src/server/mikroRotaZinciri.zincir.test.ts
 * Üretilen fark `git diff` ile görülür ve açıklanmadan commit edilmez.
 */
import { expect } from 'vitest';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const KAYIT_DIZINI = join(dirname(fileURLToPath(import.meta.url)), 'kayit');

/** `satirlar`ı `kayit/<ad>.json` ile karşılaştırır. Yazma kipinde dosyayı yazar. */
export function satirKaydiDogrula(ad: string, satirlar: string[]): void {
  const yol = join(KAYIT_DIZINI, `${ad}.json`);
  if (process.env.ALTIN_KAYIT_YAZ === '1') {
    mkdirSync(KAYIT_DIZINI, { recursive: true });
    writeFileSync(yol, `${JSON.stringify(satirlar, null, 2)}\n`);
    return;
  }
  expect(existsSync(yol), `${ad}.json yok — ALTIN_KAYIT_YAZ=1 ile üretilir`).toBe(true);
  expect(satirlar).toEqual(JSON.parse(readFileSync(yol, 'utf8')) as string[]);
}

/** Kayıt satırlarını okur (başka bir test, kayıttaki anahtar kümesinden yararlanır). */
export function satirKaydiOku(ad: string): string[] {
  const yol = join(KAYIT_DIZINI, `${ad}.json`);
  expect(existsSync(yol), `${ad}.json yok`).toBe(true);
  return JSON.parse(readFileSync(yol, 'utf8')) as string[];
}

/** Kod noktası sırası (yerel ayara bağlı değil): kayıtlar her makinede aynı sıralanır. */
export const kodSirasi = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
