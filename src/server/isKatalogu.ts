/**
 * isKatalogu.ts — zamanlanmış işlerin TEK KAYNAĞI (YY-1.2, K1; 12.12.2026).
 *
 * Koşturucu (`isKosturucu.ts`), bekçi okuyucusu (`isKosulari.ts`) ve ileride ops ucu işin adını, takvimini, bayrağını ve
 * sınırlarını yalnız buradan okur; bekçi koduna sayı gömülmez.
 *
 * - `takvim`: bugünkü cron ifadeleridir, DEĞİŞMEZ. İfade çağrı yerinde (`zamanla('20 3 * * *', kosturucu('gece-mikro', …))`)
 *   LİTERAL de durur: mevcut testler zamanlamayı ifadeyle yakalar; katalog çiti ikisinin aynı olduğunu doğrular.
 * - `enUzunSessizlikMs` / `enUzunSureMs`: ÖLÇÜ DEĞİL, BAŞLANGIÇ VARSAYIMIDIR (şartname K1, açık soru S5). Yayından sonra ilk iki
 *   haftanın `isKosulari.sureMs` dağılımından yeniden ayarlanır.
 * - `etkin()`: bayraklı işte bugünkü koşul İFADESİ birebir; anlamı değişmez. Bayraksız işte her zaman true.
 *   Tek ek koşul: deneme kipinde hepsi false.
 */

import { denemeMi } from './calismaKipi.js';

export type IsAdi =
  | 'saatlik-kart-senkronu' | 'gece-mikro' | 'aylik-tam-senkron' | 'haftalik-rapor'
  | 'kur' | 'saklama' | 'bekci' | 'disk-nobetcisi';

export interface IsTanimi {
  readonly ad: IsAdi;
  readonly takvim: string;
  /** Mikro kimliği gerektirir mi (kimlik yoksa bekçi «beklenmiyor» der; mevcut `mikro_sync` kontrolüyle aynı tutum). */
  readonly mikro: boolean;
  readonly etkin: () => boolean;
  /** Son `tamam` koşusundan bu yana geçebilecek en uzun süre (varsayım). */
  readonly enUzunSessizlikMs: number;
  /** Bir koşunun sürebileceği en uzun süre (varsayım). */
  readonly enUzunSureMs: number;
  /** `bellek`: kayıt veritabanına HİÇ yazılmaz (disk nöbetçisi PostgreSQL'den bağımsız kalmalı). */
  readonly kayit: 'veritabani' | 'bellek';
}

const DK = 60_000;
const SAAT = 60 * DK;
const GUN = 24 * SAAT;
// Deneme kipinde hiçbir iş etkin değildir (bayraksız olanlar dâhil).
const hep = (): boolean => !denemeMi();
// Bugünkü bayrak koşulları (crons.ts:115 / crons.ts:418; mikroRoutes.ts:3906) — metin aynen taşındı.
const mikroSenkron = (): boolean => process.env.MIKRO_CRON_SYNC === 'true' && !denemeMi();
const haftalikRapor = (): boolean => process.env.WEEKLY_REPORT_ENABLED === 'true' && !denemeMi();

export const IS_KATALOGU: readonly IsTanimi[] = [
  { ad: 'saatlik-kart-senkronu', takvim: '0 * * * *', mikro: true, etkin: mikroSenkron, enUzunSessizlikMs: 3 * SAAT, enUzunSureMs: 30 * DK, kayit: 'veritabani' },
  { ad: 'gece-mikro', takvim: '20 3 * * *', mikro: true, etkin: mikroSenkron, enUzunSessizlikMs: 26 * SAAT, enUzunSureMs: 4 * SAAT, kayit: 'veritabani' },
  { ad: 'aylik-tam-senkron', takvim: '0 2 1 * *', mikro: true, etkin: mikroSenkron, enUzunSessizlikMs: 32 * GUN, enUzunSureMs: 6 * SAAT, kayit: 'veritabani' },
  { ad: 'haftalik-rapor', takvim: '0 8 * * 1', mikro: false, etkin: haftalikRapor, enUzunSessizlikMs: 8 * GUN, enUzunSureMs: 30 * DK, kayit: 'veritabani' },
  { ad: 'kur', takvim: '*/30 * * * *', mikro: false, etkin: hep, enUzunSessizlikMs: 2 * SAAT, enUzunSureMs: 5 * DK, kayit: 'veritabani' },
  { ad: 'saklama', takvim: '15 8 * * *', mikro: false, etkin: hep, enUzunSessizlikMs: 26 * SAAT, enUzunSureMs: 30 * DK, kayit: 'veritabani' },
  { ad: 'bekci', takvim: '30 8 * * *', mikro: false, etkin: hep, enUzunSessizlikMs: 30 * SAAT, enUzunSureMs: 30 * DK, kayit: 'veritabani' },
  { ad: 'disk-nobetcisi', takvim: '7 * * * *', mikro: false, etkin: hep, enUzunSessizlikMs: 3 * SAAT, enUzunSureMs: 5 * DK, kayit: 'bellek' },
];

export function isTanimiVarMi(ad: string): ad is IsAdi {
  return IS_KATALOGU.some(i => i.ad === ad);
}

export function isTanimi(ad: IsAdi): IsTanimi {
  const t = IS_KATALOGU.find(i => i.ad === ad);
  if (!t) throw new Error(`İş katalogda yok: ${ad}`);
  return t;
}

/** Bayraklı işte bugünkü koşul; bayraksız işte `true`; deneme kipinde hep `false`. Çağrı yerlerindeki `process.env…` koşulunun yerini alır. */
export function etkinMi(ad: IsAdi): boolean {
  return isTanimi(ad).etkin();
}
