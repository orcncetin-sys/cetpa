/**
 * stokHareket.ts — Mikro stok hareketini Cetpa biçimine çeviren SAF normalleştirici ve ürün başına SATILAN sayımı.
 *
 * `InventoryView.tsx` içindeydi (hareket tablosu ve ürün detayı); Stok Devir Hızı ile Talep Tahmini kartları (`InventoryPage`)
 * ham Mikro satırını (`sth_*`) Cetpa şemasıyla okuyordu, Mikro hareketleri hiç sayılmıyordu. Artık hepsi bu modülü kullanır.
 */
import type { InventoryItem, InventoryMovement } from '../types';
import { satirNet } from './stokFiyat';
import { hareketSinifi } from './stokHareketSinifi';
import { zamanMs } from '../utils/zaman';

/** SKU → ürün (aynı SKU'lu birden çok kartta İLK kart; eski `inventory.find` davranışı). */
export type UrunHaritasi = ReadonlyMap<string, Pick<InventoryItem, 'id' | 'name'>>;

export function urunHaritasi(inventory: readonly InventoryItem[]): UrunHaritasi {
  const harita = new Map<string, InventoryItem>();
  for (const p of inventory) if (!harita.has(p.sku)) harita.set(p.sku, p);
  return harita;
}

// Mikro'dan çekilen stok hareketleri inventoryMovements'a HAM satır olarak
// düşüyor (sth_stok_kod / sth_miktar / sth_tip / sth_tarih) — panel ise
// Cetpa şeması bekliyor (productName / quantity / type / timestamp). Eşleşme
// olmadığı için tablo "ÇIKIŞ · Mikro · —" diye boş görünüyordu (2026-08-01).
// Ortak normalleştirici — hem global liste hem ÜRÜN DETAY getirimi kullanır.
// sth_tip semantiği server'da sabit: 0 = giriş (alış), 1 = çıkış (satış).
export function normalizeHareket(m: InventoryMovement, urunler: UrunHaritasi): InventoryMovement {
  const raw = m as unknown as Record<string, unknown>;
  const sku = raw.sth_stok_kod;
  if (m.type || typeof sku !== 'string' || !sku) return m; // zaten normalize (Cetpa)
  const prod = urunler.get(sku);
  // Tutar/birim fiyat NET'tir: satır + fatura altı iskontoları düşülmüş (lib/stokFiyat.satirNet — Fiyat Karşılaştırma
  // ile AYNI hesap; eskiden burada brüt sth_tutar/miktar kullanılıyor, aynı evrak iki ekranda iki fiyat basıyordu —
  // 2026-09-18). Hesaplanamayan satırda tutar/birimFiyat TANIMSIZ kalır (ekran '—'), ₺0 uydurulmaz.
  const net = satirNet(raw);
  const miktar = net.miktar ?? 0;   // miktar bilinmiyorsa hareket listesinde 0 adet görünür (tip number; fiyat üretilmez)
  return {
    ...m,
    productId: prod?.id ?? sku,
    productName: prod?.name ?? sku,
    sku,
    quantity: miktar,
    type: Number(raw.sth_tip) === 0 ? 'in' : 'out',
    timestamp: (raw.sth_tarih as string) ?? m.timestamp,
    tutar: net.durum === 'tamam' ? net.net : undefined,
    birimFiyat: net.durum === 'tamam' ? net.birimFiyat : undefined,
    // Hangi cariye giriş/çıkış. Mikro sth_cari_kodu taşır; ad çözülemezse kod.
    cariKod: (raw.sth_cari_kodu as string) ?? (raw.sth_cari_kod as string) ?? '',
  } as InventoryMovement;
}

/**
 * Kartlar için «satılan» etkisi: `{ etki, miktar }` ya da `null` (satır okunamadı: «sınıflandırılamayan» sayacına girer).
 * `normalizeHareket` çıktısı beklenir. `etki`: +1 satış, −1 satış iadesi, 0 satış DEĞİL (alış, alış iadesi, Cetpa girişi).
 * «Satılan» = yalnız SATIŞ satırları, satış iadesi düşülür (D1, 08.12.2026): alış iadesi de «çıkış»tır ama satış değildir.
 *
 * Mikro satırında (`sth_stok_kod` dolu) sınıf `lib/stokHareketSinifi.hareketSinifi` ile (stok maliyet dökümüyle AYNI tablo):
 * sınıf `null` (evrak tipi 3 / 4 dışı, yön tabloya uymuyor, iade bayrağı okunamıyor) → `null`; yönden tahmin YOK.
 * Cetpa biçimli satırda (`sth_stok_kod` yok) iade bilgisi yoktur: `type === 'out'` satıştır, `'in'` değildir. Miktarı okunamayan her satır `null`.
 */
export function hareketSayim(m: InventoryMovement): { etki: 1 | -1 | 0; miktar: number } | null {
  if (typeof m.quantity !== 'number' || !Number.isFinite(m.quantity) || !(m.quantity > 0)) return null;
  const raw = m as unknown as Record<string, unknown>;
  if (typeof raw.sth_stok_kod === 'string' && raw.sth_stok_kod) {
    const sinif = hareketSinifi(raw);
    if (sinif === null) return null;
    return { etki: sinif === 'satis' ? 1 : sinif === 'satisIadesi' ? -1 : 0, miktar: m.quantity };
  }
  if (m.type !== 'in' && m.type !== 'out') return null;
  return { etki: m.type === 'out' ? 1 : 0, miktar: m.quantity };
}

/**
 * Ürün başına SATILAN toplamı (ürün kimliği → adet = satış − satış iadesi), `[enEskiMs, enYeniMs)` aralığında (`enYeniMs` yoksa üst sınır yok).
 * Eşleşme ADLA değil `productId` ile, yoksa `sku` ile (aynı SKU'lu birden çok kartta ilki). Sınıfı / miktarı / tarihi okunamayan
 * ya da hiçbir karta bağlanamayan satır sayılmaz. İade satıştan büyükse (satışı pencere dışında kalmış olabilir) ürün 0 olur, eksiye inmez.
 */
export function satilanMiktarlari(
  hareketler: readonly InventoryMovement[],
  urunler: readonly InventoryItem[],
  enEskiMs: number,
  enYeniMs?: number,
): Map<string, number> {
  const idler = new Set(urunler.map(u => u.id));
  const skuIleId = new Map<string, string>();
  for (const u of urunler) if (u.sku && !skuIleId.has(u.sku)) skuIleId.set(u.sku, u.id);
  const toplam = new Map<string, number>();
  for (const m of hareketler) {
    const sayim = hareketSayim(m);
    if (!sayim || sayim.etki === 0) continue;
    const ts = zamanMs(m.timestamp);
    if (ts === null || ts < enEskiMs || (enYeniMs !== undefined && ts >= enYeniMs)) continue;
    const kimlik = typeof m.productId === 'string' && idler.has(m.productId)
      ? m.productId
      : typeof m.sku === 'string' ? skuIleId.get(m.sku) : undefined;
    if (kimlik === undefined) continue;
    toplam.set(kimlik, (toplam.get(kimlik) ?? 0) + sayim.etki * sayim.miktar);
  }
  for (const [k, v] of toplam) if (v < 0) toplam.set(k, 0);
  return toplam;
}
