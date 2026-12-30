/**
 * satinAlmaDurumu.ts — satın alma siparişinin durum kuralları (Onay Yönetimi C2). TEK KAYNAK; sunucu ve istemci kullanır.
 *
 * Saklanan `status` kümesi beş değerdir; onay bağı ayrı `onay` alanındadır. Ekranda görünen durum ikisinden türetilir.
 * Yaprak modül: yalnız tip içe aktarır. Eksik ya da bozuk alanlı kayıtta hiçbir işlev fırlatmaz.
 */
import type { OnayDurumu } from '../types';

export type SiparisDurumu = 'Taslak' | 'Beklemede' | 'Sipariş Edildi' | 'Teslim Alındı' | 'İptal Edildi';
/** Onay bağının durumu: talebin durumları + sipariş iptaliyle kapanan bağ. */
export type OnayBagiDurumu = OnayDurumu | 'cancelled';
export interface SiparisOnayBagi { talepId: string; durum: OnayBagiDurumu }

export type GorunenDurum =
  | 'taslak' | 'onayBekliyor' | 'incelemede' | 'onaylandi' | 'siparisEdildi' | 'teslimAlindi' | 'reddedildi' | 'iptal' | 'diger';

/** Kuralların baktığı iki alan; kayıt veritabanından geldiği için tipleri bilinmez. */
export type SiparisDurumGirdisi = { status?: unknown; onay?: unknown } | null | undefined;

/** Sipariş açabilen ve düzenleyebilen roller. */
export const SIPARIS_ACAN_ROLLER: readonly string[] = ['Admin', 'Manager', 'Purchasing', 'Logistics'];

const bagYok = (s: SiparisDurumGirdisi): boolean => s?.onay === undefined || s.onay === null;
/** `onay.durum`; bağ yoksa ya da nesne değilse `undefined`. */
const bagDurumu = (s: SiparisDurumGirdisi): unknown =>
  typeof s?.onay === 'object' && s.onay !== null ? (s.onay as { durum?: unknown }).durum : undefined;

export function gorunenDurum(siparis: SiparisDurumGirdisi): GorunenDurum {
  const status = siparis?.status;
  const durum = bagDurumu(siparis);
  if (status === 'Teslim Alındı') return 'teslimAlindi';
  if (status === 'İptal Edildi') return durum === 'rejected' ? 'reddedildi' : 'iptal';
  if ((status === 'Taslak' || status === 'Beklemede') && bagYok(siparis)) return 'taslak';
  if (status === 'Taslak' && durum === 'pending') return 'onayBekliyor';
  if (status === 'Taslak' && durum === 'in_review') return 'incelemede';
  if (status === 'Beklemede' && durum === 'approved') return 'onaylandi';
  if (status === 'Sipariş Edildi' && durum === 'approved') return 'siparisEdildi';
  return 'diger';
}

/** İçerik düzenlenebilir mi. İptal Edildi (reddedilen dâhil) sipariş düzenlenerek geri alınır ve yeniden onaya gönderilir. */
export function duzenlenebilir(siparis: SiparisDurumGirdisi): boolean {
  const g = gorunenDurum(siparis);
  return g === 'taslak' || g === 'onayBekliyor' || g === 'incelemede' || g === 'reddedildi' || g === 'iptal';
}

export function onayliMi(siparis: SiparisDurumGirdisi): boolean {
  const status = siparis?.status;
  return bagDurumu(siparis) === 'approved'
    && (status === 'Beklemede' || status === 'Sipariş Edildi' || status === 'Teslim Alındı');
}

/** Siparişin geçebileceği sonraki adım; yoksa `null`. */
export function sonrakiDurum(siparis: SiparisDurumGirdisi): 'Sipariş Edildi' | 'Teslim Alındı' | null {
  if (!onayliMi(siparis)) return null;
  if (siparis?.status === 'Beklemede') return 'Sipariş Edildi';
  return siparis?.status === 'Sipariş Edildi' ? 'Teslim Alındı' : null;
}

/**
 * Yanlış basılan adımın geri döneceği durum; yoksa `null`. «Teslim Alındı» yalnız stok girişi kaydı (`receivedApplied` +
 * `stokGirisi`) olan satırda geri alınabilir. Onay bağına dokunulmaz.
 */
export function oncekiDurum(
  siparis: (SiparisDurumGirdisi & { receivedApplied?: unknown; stokGirisi?: unknown }) | null | undefined,
): 'Beklemede' | 'Sipariş Edildi' | null {
  if (!onayliMi(siparis)) return null;
  if (siparis?.status === 'Sipariş Edildi') return 'Beklemede';
  return siparis?.status === 'Teslim Alındı' && siparis.receivedApplied === true && Array.isArray(siparis.stokGirisi)
    ? 'Sipariş Edildi' : null;
}

export function iptalEdilebilir(siparis: SiparisDurumGirdisi): boolean {
  const status = siparis?.status;
  return status === 'Taslak' || status === 'Beklemede' || status === 'Sipariş Edildi';
}

/*
 * Para ve skor hesabının iki kümesi (şartname satın alma sayıları SS1, SS2) — TEK KAYNAK. İkisi de YALNIZ saklanan `status`'a
 * bakar, `onay`'a bakmaz: sunucu onaysız siparişi ilerletmez ve `status` korunan alandır; onay bağı olmayan eski kayıt da
 * durumuna göre sayılır.
 */
/** Sipariş tedarikçiye geçildi mi (teslim alınmışlar dâhil). Taslak, onay bekleyen, `Beklemede`, iptal / ret ve bilinmeyen: hayır. */
export function tedarikciyeGecildi(siparis: { status?: unknown } | null | undefined): boolean {
  return siparis?.status === 'Sipariş Edildi' || siparis?.status === 'Teslim Alındı';
}
/** Açık taahhüt (borç sayılan): tedarikçiye geçilmiş, teslim alınmamış. */
export function acikTaahhut(siparis: { status?: unknown } | null | undefined): boolean {
  return siparis?.status === 'Sipariş Edildi';
}
