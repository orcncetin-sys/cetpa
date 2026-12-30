/**
 * onayKurali.ts — onay talebinin SAF kuralları (Onay Yönetimi C1).
 *
 * Kapalı kümeler, durum geçişleri, «kendi talebi» kuralı ve `priority` türetimi burada tek yerdedir; `src/types.ts`'teki
 * onay tipleri bu kümelerden türer. Yaprak modül: ne sunucuyu ne istemciyi içe aktarır.
 */
import type { OnayDurumu, OnayOnceligi, OnayTuru, HukukAciliyeti } from '../types';

export const ONAY_DURUMLARI = ['pending', 'in_review', 'approved', 'rejected'] as const;
export const ONAY_TURLERI = [
  'purchase_order', 'inventory_adjustment', 'leave_request', 'expense_request',
  'price_change', 'discount_approval', 'other', 'legal',
] as const;
export const ONAY_ONCELIKLERI = ['low', 'medium', 'high'] as const;
export const HUKUK_KATEGORILERI = ['Sözleşme', 'Belge', 'Hukuki', 'Uyum', 'Diğer'] as const;
export const HUKUK_ACILIYETLERI = ['Düşük', 'Orta', 'Yüksek', 'Kritik'] as const;

/** Geçiş tablosu (TS1). Sonuçlanmış kayıt değişmez. */
export const ONAY_GECISLERI: Readonly<Record<OnayDurumu, readonly OnayDurumu[]>> = {
  pending: ['in_review', 'approved', 'rejected'],
  in_review: ['approved', 'rejected'],
  approved: [],
  rejected: [],
};

/** Saklanan durumu okur. Eski Hukuk ekranının `'Bekliyor'` değeri `pending` sayılır; tanınmayan değer `null`. */
export function onayDurumuOku(ham: unknown): OnayDurumu | null {
  if (ham === 'Bekliyor') return 'pending';
  return ONAY_DURUMLARI.find(d => d === ham) ?? null;
}

/**
 * Kayıt `hedef` durumuna geçebilir mi. Talep edeni bilinmeyen (`requestedByUid`'siz) kayıt yalnız reddedilir:
 * «kendi talebi» kuralı onda işletilemez.
 */
export function onayGecisiGecerli(kayit: { status?: unknown; requestedByUid?: unknown }, hedef: OnayDurumu): boolean {
  const onceki = onayDurumuOku(kayit.status);
  if (onceki === null || !ONAY_GECISLERI[onceki].includes(hedef)) return false;
  const talepEdenBiliniyor = typeof kayit.requestedByUid === 'string' && kayit.requestedByUid !== '';
  return talepEdenBiliniyor || hedef === 'rejected';
}

/** Talebe karar verebilen roller: yalnız Yönetici ve Müdür. */
export const ONAY_KARAR_ROLLERI: readonly string[] = ['Admin', 'Manager'];

export function onayKararRoluMu(rol: unknown): boolean {
  return ONAY_KARAR_ROLLERI.some(r => r === rol);
}

/**
 * «Kendi talebi» kuralı: talep eden kendi talebine yalnız Yönetici ise ve kiracıda BAŞKA Yönetici / Müdür yoksa karar
 * verir. Başkasının talebinde `true` döner; rol kapısı (`onayKararRoluMu`) ayrıca uygulanır.
 */
export function kendiTalebineKararVerebilir(girdi: {
  rol: unknown;
  talepEdenMi: boolean;
  baskaYetkiliSayisi: number;
}): boolean {
  if (!girdi.talepEdenMi) return true;
  return girdi.rol === 'Admin' && girdi.baskaYetkiliSayisi === 0;
}

/** Talepte `priority` gönderilmediyse yazılacak değer: `legal`'de aciliyetten, öbür türlerde `medium`. */
export function onayOnceligi(tur: OnayTuru, aciliyet?: HukukAciliyeti): OnayOnceligi {
  if (tur !== 'legal') return 'medium';
  if (aciliyet === 'Düşük') return 'low';
  if (aciliyet === 'Yüksek' || aciliyet === 'Kritik') return 'high';
  return 'medium';
}
