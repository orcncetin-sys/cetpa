// @vitest-environment node
/**
 * magazaAlani.test.ts — ortak işlevin girdi tabloları. «eski» değerler, iki ucun önceki satırları aynı girdilerle
 * çalıştırılarak ÖLÇÜLDÜ (senkron ve taslak sipariş ayrı normalleştiriyordu).
 */
import { describe, it, expect } from 'vitest';
import { magazaAlani } from './magazaAlani';

/** Senkron: eski karar = yeni karar (null = 400). */
const SENKRON_AYNI: ReadonlyArray<[string, string | null]> = [
  ['magaza', 'magaza.myshopify.com'],
  ['Magaza', 'Magaza.myshopify.com'],
  ['ornek-magaza', 'ornek-magaza.myshopify.com'],
  ['magaza.myshopify.com', 'magaza.myshopify.com'],
  ['Magaza.myshopify.com', 'Magaza.myshopify.com'],
  ['https://magaza.myshopify.com', 'magaza.myshopify.com'],
  ['http://magaza.myshopify.com', 'magaza.myshopify.com'],
  ['magaza.myshopify.com/', 'magaza.myshopify.com'],
  ['https://magaza.myshopify.com/', 'magaza.myshopify.com'],
  ['https://magaza', 'magaza.myshopify.com'],
  ['magaza/', 'magaza.myshopify.com'],
  ['kisi@example.com', 'cetpa.myshopify.com'],
  ['magaza@myshopify.com', 'cetpa.myshopify.com'],
  ['cetpa.com.tr', 'cetpa.myshopify.com'],
  ['www.cetpa.com.tr', 'cetpa.myshopify.com'],
  ['https://cetpa.com.tr/', 'cetpa.myshopify.com'],
  ['https://cetpa.com.tr/yol', 'cetpa.myshopify.com'],
  ['magaza.com', null],
  ['www.magaza.com', null],
  ['magaza.com/yol', null],
  ['www.x', null],
  ['www.x.myshopify.com', null],
  ['x.myshopify.com:443', null],
  ['myshopify.com', null],
  ['magazamyshopify.com', null],
  ['magaza-myshopify.com', null],
  ['magaza.myshopify.com.example', null],
  ['example/magaza.myshopify.com', null],
  ['magaza.myshopify.com/yol', null],
  ['magaza.myshopify.com?a=1', null],
  ['magaza.myshopify.com//', null],
  ['magaza.MYSHOPIFY.COM', null],
  ['HTTPS://magaza.myshopify.com', null],
  ['magaza_bir', null],
  ['-magaza', null],
  ['mağaza', null],
  ['magaza ornek', null],
  ['ornek.example', null],
  ['magaza.myshopify.com.', null],
  ['', null],
];

/** Senkron: BİLEREK değişen tek grup — baştaki / sondaki boşluk ve satır sonu (eski: 400; yeni: kırpılıp kabul). */
const SENKRON_KIRPILAN: ReadonlyArray<[string, string]> = [
  [' magaza', 'magaza.myshopify.com'],
  ['magaza ', 'magaza.myshopify.com'],
  [' magaza.myshopify.com ', 'magaza.myshopify.com'],
  ['magaza.myshopify.com\n', 'magaza.myshopify.com'],
  ['\tmagaza', 'magaza.myshopify.com'],
  ['https://magaza.myshopify.com/\r\n', 'magaza.myshopify.com'],
];

/** Taslak sipariş, BİLEREK değişen: [girdi, eski ana makine]. Eskiden çalışabilen, artık 400. */
const TASLAK_ARTIK_RET: ReadonlyArray<[string, string]> = [
  ['magaza.com', 'magaza.myshopify.com'],
  ['www.magaza.com', 'magaza.myshopify.com'],
  ['magaza.com/yol', 'magaza.myshopify.com'],
  ['www.x', 'x.myshopify.com'],
  ['www.x.myshopify.com', 'www.x.myshopify.com'],
  ['x.myshopify.com:443', 'x.myshopify.com:443'],
];

/** Taslak sipariş: [girdi, eski (bozuk) ana makine, yeni]. Eskiden bozuk, artık kabul. */
const TASLAK_ARTIK_KABUL: ReadonlyArray<[string, string, string]> = [
  ['http://magaza.myshopify.com', 'http://magaza.myshopify.com', 'magaza.myshopify.com'],
  ['https://magaza.myshopify.com', 'https://magaza.myshopify.com', 'magaza.myshopify.com'],
  ['magaza.myshopify.com/', 'magaza.myshopify.com/', 'magaza.myshopify.com'],
  [' magaza.myshopify.com', ' magaza.myshopify.com', 'magaza.myshopify.com'],
  ['magaza.myshopify.com ', 'magaza.myshopify.com ', 'magaza.myshopify.com'],
  ['magaza.myshopify.com\n', 'magaza.myshopify.com\n', 'magaza.myshopify.com'],
  ['https://cetpa.com.tr/', 'https://cetpa.myshopify.com', 'cetpa.myshopify.com'],
];

/** Taslak sipariş: [girdi, eski (bozuk) ana makine]. Eskiden bozuk, artık 400 (dış istek yok). */
const TASLAK_BOZUK_RET: ReadonlyArray<[string, string]> = [
  ['myshopify.com', 'myshopify.com'],
  ['magaza.myshopify.com/yol', 'magaza.myshopify.com/yol'],
  ['magaza.myshopify.com?a=1', 'magaza.myshopify.com?a=1'],
  ['magaza.MYSHOPIFY.COM', 'magaza.MYSHOPIFY.COM.myshopify.com'],
  ['HTTPS://magaza.myshopify.com', 'HTTPS://magaza.myshopify.com'],
  ['magaza_bir', 'magaza_bir.myshopify.com'],
  ['magaza ornek', 'magaza ornek.myshopify.com'],
  ['mağaza', 'mağaza.myshopify.com'],
];

describe('magazaAlani — senkron tablosu', () => {
  it.each(SENKRON_AYNI)('%j → %j (eskiyle aynı)', (girdi, beklenen) => {
    expect(magazaAlani(girdi)).toBe(beklenen);
  });
  it.each(SENKRON_KIRPILAN)('%j → %j (kırpılır)', (girdi, beklenen) => {
    expect(magazaAlani(girdi)).toBe(beklenen);
  });
});

describe('magazaAlani — taslak sipariş tablosu (bilerek değişen girdiler)', () => {
  it.each(TASLAK_ARTIK_RET)('%j (eski: %j) → null', girdi => {
    expect(magazaAlani(girdi)).toBeNull();
  });
  it.each(TASLAK_ARTIK_KABUL)('%j (eski: %j) → %j', (girdi, eski, yeni) => {
    expect(magazaAlani(girdi)).toBe(yeni);
    expect(eski).not.toBe(yeni);
  });
  it.each(TASLAK_BOZUK_RET)('%j (eski: %j) → null', girdi => {
    expect(magazaAlani(girdi)).toBeNull();
  });
});
