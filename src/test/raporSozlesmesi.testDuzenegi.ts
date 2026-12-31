/**
 * Raporlar sayfa sözleşmesinin TEK test yardımcısı (şartname «iptal raporlar» IR1 / IR4): `tumSiparisler` = liste, `orders` = iptalsizi.
 * Kullanım: `<Sarmal {...raporSiparisleri(liste)} … />` — iki prop'a elle aynı liste yazılmaz.
 */
import { siparisIptalMi } from '../utils/siparis';

export function raporSiparisleri<T extends { status?: unknown }>(liste: readonly T[]): { orders: T[]; tumSiparisler: T[] } {
  return { orders: liste.filter(o => !siparisIptalMi(o)), tumSiparisler: [...liste] };
}
