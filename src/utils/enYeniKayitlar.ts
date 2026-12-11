/**
 * enYeniKayitlar.ts — «sırasız limit» yerine: ÖNCE sırala, SONRA kes (08.12.2026).
 *
 * NEDEN: `lib/dbClient` `limit(n)`i istemcide, önbelleğin EKLEME sırasıyla keser (`applyConstraints`); sunucunun ilk karesi de
 * ORDER BY'sızdır. `orderBy`sız `limit` bu yüzden «en yeni n» değil «baştaki n» verir ve oturum içinde eklenen kayıt
 * (önbelleğin sonuna düşer) dilime hiç girmez. `App.tsx`'te üç yerde aynı arıza vardı: bildirim zili (`limit(10)`), stok
 * hareketleri (`limit(200)`), otomatik bildirimin 24 saat tekilleştirmesi (`limit(1)`).
 *
 * Sorguya `orderBy` eklemek çözüm DEĞİL: `dbClient.cmpValues` karışık türde (damga + ISO metin) metin karşılaştırmasına düşer.
 * Buradaki işlevler zamanı milisaniyeye çevirip karşılaştırır.
 */
import { sortByCreatedAt } from './fsSort';
import { sonGuncellemeMs, zamanMs } from './zaman';

/** Bildirim zilinde gösterilen kayıt sayısı (özgün tasarım: en yeni 10). */
export const ZIL_BILDIRIM_SAYISI = 10;

/**
 * Stok sayfasına giden hareket sayısı. `InventoryView`'ın hareket kartı aldığı listenin TAMAMINI basar (her satırda envanter
 * araması); kart kendi içinde kesilene kadar sayfaya en yeni 200 hareket gider. Raporlar listenin tamamını alır.
 */
export const STOK_SAYFASI_HAREKET_SAYISI = 200;

/** Zilde gösterilecek bildirimler: `createdAt`e göre yeniden eskiye, en çok `ZIL_BILDIRIM_SAYISI` kayıt. */
export function zilBildirimleri<T>(bildirimler: T[]): T[] {
  return sortByCreatedAt(bildirimler).slice(0, ZIL_BILDIRIM_SAYISI);
}

/**
 * Hareketin zamanı. Cetpa kaydında `timestamp`; ham Mikro satırında (`type` yok, `sth_stok_kod` dolu) `sth_tarih`.
 * `InventoryView.normalizeHareket` ile AYNI seçim: kart bu zamanı basar, sıra da ona göre olmalı.
 */
function hareketZamani(hareket: unknown): number | null {
  const h = hareket as Record<string, unknown>;
  const hamMikro = !h.type && typeof h.sth_stok_kod === 'string' && h.sth_stok_kod !== '';
  return zamanMs(hamMikro ? (h.sth_tarih ?? h.timestamp) : h.timestamp);
}

/**
 * Stok hareketleri yeniden eskiye; hiçbir kayıt DÜŞÜRÜLMEZ. Zamanı çözülemeyen kayıt sona gider (1970 ya da «şimdi» sayılmaz).
 * Zaman kayıt başına bir kez çözülür: dinleyici her değişiklikte koşar, karşılaştırma başına tarih ayrıştırmak pahalı.
 */
export function hareketleriYenidenEskiye<T>(hareketler: readonly T[]): T[] {
  return hareketler
    .map(hareket => ({ hareket, ms: hareketZamani(hareket) }))
    .sort((a, b) => {
      if (a.ms === null) return b.ms === null ? 0 : 1;
      if (b.ms === null) return -1;
      return b.ms - a.ms;
    })
    .map(x => x.hareket);
}

/**
 * Damgaların EN YENİSİ `simdi`den geriye `pencereMs` içinde mi? Okunamayan damga atlanır; hiç okunabilen yoksa `false`.
 * Tekilleştirme için: «bu başlıkla son 24 saatte bildirim yazıldı mı» sorusu ilk eşleşmeye değil en yeni eşleşmeye sorulur.
 */
export function pencereIcindeYazildi(damgalar: readonly unknown[], simdi: number, pencereMs: number): boolean {
  const enYeni = sonGuncellemeMs(damgalar);
  return enYeni !== null && simdi - enYeni < pencereMs;
}
