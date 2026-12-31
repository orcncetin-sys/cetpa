/**
 * tutarYazisi.ts: tutarın yazıyla karşılığı (tahsilat makbuzunun «Yalnız» satırı; şartname «Tahsilat makbuzu» MK12, 30.12.2026).
 * Bitişik yazım: «İkibinikiyüzelli Türk lirası Beş Kuruş». 0,01 ile 999.999.999,99 dışı ve bilinmeyen tutar `null` (satır boş kalır).
 */
import { bilinenSayi, kurusaYuvarla } from './para';

const BIRLER = ['', 'bir', 'iki', 'üç', 'dört', 'beş', 'altı', 'yedi', 'sekiz', 'dokuz'];
const ONLAR = ['', 'on', 'yirmi', 'otuz', 'kırk', 'elli', 'altmış', 'yetmiş', 'seksen', 'doksan'];
const EN_BUYUK_KURUS = 99_999_999_999;

/** 0–999 (0 → boş metin). «biryüz» değil «yüz». */
function ucBasamak(n: number): string {
  const yuz = Math.floor(n / 100);
  const yuzler = yuz === 0 ? '' : `${yuz === 1 ? '' : BIRLER[yuz]}yüz`;
  return `${yuzler}${ONLAR[Math.floor((n % 100) / 10)]}${BIRLER[n % 10]}`;
}

/** 1 ile 999.999.999 arası, bitişik; «birbin» değil «bin». İlk harf Türkçe kuralla büyür. */
function sayiYazisi(n: number): string {
  const milyon = Math.floor(n / 1_000_000);
  const bin = Math.floor(n / 1000) % 1000;
  const metin = (milyon ? `${ucBasamak(milyon)}milyon` : '')
    + (bin ? `${bin === 1 ? '' : ucBasamak(bin)}bin` : '')
    + ucBasamak(n % 1000);
  return metin.charAt(0).toLocaleUpperCase('tr-TR') + metin.slice(1);
}

export function tutarYazisi(tutar: unknown): string | null {
  if (!bilinenSayi(tutar)) return null;
  const toplam = Math.round(kurusaYuvarla(Number(tutar)) * 100);
  if (toplam < 1 || toplam > EN_BUYUK_KURUS) return null;
  const lira = Math.floor(toplam / 100);
  const kurus = toplam % 100;
  return [lira ? `${sayiYazisi(lira)} Türk lirası` : '', kurus ? `${sayiYazisi(kurus)} Kuruş` : ''].filter(Boolean).join(' ');
}
