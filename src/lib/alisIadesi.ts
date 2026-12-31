/**
 * alisIadesi.ts — tedarikçiye kesilen iade faturası (alış iadesi): TEK KAYNAK (sunucu eşlemesi + istemci süzgeçleri), 31.12.2026.
 *
 * Kullanıcı kararı (31.12.2026): bu faturalar sipariş ve ciro SAYILMAZ; onlardan oluşmuş MF siparişleri silinmeden iptal işaretlenir.
 * Karar KDV'yi KAPSAMAZ (KDV beyanı / analizi / mutabakatı bugünkü sonucu verir).
 *
 * Tanım: satış başlığı (`cha_tip` 0) + `cha_normal_Iade` 1 (kolon adı şema keşfiyle ölçüldü: büyük I, tinyint, yanıtta metin).
 * Alan yoksa ya da okunamıyorsa iade DEĞİLDİR. Seri ayrımı yok. Saf modül (emsal lib/gibDurum).
 */
import { bilinenSayi } from '../utils/para.js';
import { MF_KAYNAGI } from './mfKaynagi.js';

/** `orders.iptalNedeni` değeri: iptalin nedeni alış iadesi faturası (yazıcı yalnız sunucu eşlemesi, routes/mikro/ebelge). */
export const ALIS_IADESI_NEDENI = 'alisIadesi';

/** Ham Mikro başlığı (`mikroFaturalar` dokümanı) alış iadesi mi. */
export function alisIadesiBasligiMi(row: Record<string, unknown>): boolean {
  if (!bilinenSayi(row.cha_tip) || Number(row.cha_tip) !== 0) return false;
  const iade = row.cha_normal_Iade;
  return iade === true || (bilinenSayi(iade) && Number(iade) === 1);
}

/** İstemci satırı (`useMikroFaturalar`): giden yönlü iade faturası. */
export function alisIadesiMi(f: { yon?: unknown; iade?: unknown }): boolean {
  return f.yon === 'giden' && f.iade === true;
}

/** Alış iadesi faturasından doğduğu için iptal edilmiş MF siparişi. Kaynak alanı istemciye kapalı: elle açılan sipariş geçemez. */
export function alisIadesiSiparisiMi(o: { source?: unknown; status?: unknown; iptalNedeni?: unknown }): boolean {
  return o.source === MF_KAYNAGI && o.status === 'Cancelled' && o.iptalNedeni === ALIS_IADESI_NEDENI;
}

/** İptalinin TEK nedeni alış iadesi kuralı mı (kural olmasa geçerli sayılacaktı). Eşlemeden önce de iptal olan sipariş değildir. */
export function yalnizIadedenIptalMi(o: Parameters<typeof alisIadesiSiparisiMi>[0] & { iptalOncekiDurum?: unknown }): boolean {
  return alisIadesiSiparisiMi(o) && o.iptalOncekiDurum !== 'Cancelled';
}
