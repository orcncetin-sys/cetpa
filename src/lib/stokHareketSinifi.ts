/**
 * stokHareketSinifi.ts — Mikro stok hareketinin TEK sınıflayıcısı (alış / satış / iadeleri).
 *
 * Stok maliyet dökümü (`server/rapor/stokMaliyetDokumu.ts`) ile Stok sayfasının Devir Hızı ve Talep Tahmini kartları (`lib/stokHareket.ts`)
 * AYNI tabloyu kullanır: iki ekran aynı satırı farklı sınıflandıramaz. İkinci bir tablo / kopya YAZILMAZ (08.12.2026, onarım turu 2, D1).
 */
import { bilinenSayi } from '../utils/para';

const sayi = (x: unknown): number | null => (bilinenSayi(x) ? Number(x) : null);

/** SK2 sınıfları. `stok`: kartın miktarına etkisi (+1 giriş, −1 çıkış); `isaret`: kendi sütununa (alış / satış) eklenir mi düşer mi. */
export const SINIFLAR = {
  alis:        { taraf: 'alis',  isaret: 1,  stok: 1 },
  satis:       { taraf: 'satis', isaret: 1,  stok: -1 },
  alisIadesi:  { taraf: 'alis',  isaret: -1, stok: -1 },
  satisIadesi: { taraf: 'satis', isaret: -1, stok: 1 },
} as const;
export type HareketSinifi = keyof typeof SINIFLAR;

/** SK2 tablosu, TAHMİNSİZ: evrak tipi + yön + `sth_normal_iade` üçü de tabloda olmalı; değilse `null` (sınıflandırılmaz). */
export function hareketSinifi(h: Readonly<Record<string, unknown>>): HareketSinifi | null {
  const evrakTipi = sayi(h.sth_evraktip), tip = sayi(h.sth_tip);
  // Bayrak aynada sayı (0 / 1) ya da mantıksal gelebilir (`sth_iptal` ikisiyle de geliyor: lib/stokFiyat.iptalMi); başka her değer = okunamadı.
  const iade = h.sth_normal_iade === false ? 0 : h.sth_normal_iade === true ? 1 : sayi(h.sth_normal_iade);
  if (evrakTipi === 3 && tip === 0) return iade === 0 ? 'alis' : iade === 1 ? 'satisIadesi' : null;
  if (evrakTipi === 4 && tip === 1) return iade === 0 ? 'satis' : iade === 1 ? 'alisIadesi' : null;
  return null;
}
