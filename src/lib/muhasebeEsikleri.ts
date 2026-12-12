/**
 * muhasebeEsikleri.ts — Muhasebe'deki iki eşiğin (sipariş onay limiti, tahsilat hatırlatma günleri) TEK geçerlilik kuralı ve
 * varsayılanları (D1, 08.12.2026). Sunucu ucu (`GET /api/muhasebe/esikler`) ve istemci kancası (`useMuhasebeEsikleri`) AYNI işlevi
 * kullanır: kural iki yerde yazılırsa biri kayar ve iki kullanıcı farklı «onay bekleyen» listesi görür. Saf modül.
 */
export const ONAY_LIMITI_VARSAYILAN = 50000;
export const HATIRLATMA_GUNLERI_VARSAYILAN: readonly number[] = [7, 14, 30];
/** `settings` belgesinin düz anahtarı (sunucuda `<kiracı>__muhasebeEsikleri`; `PER_COMPANY_SETTINGS`). */
export const ESIK_AYAR_ANAHTARI = 'muhasebeEsikleri';

/** Çözülmüş GERÇEK `settings` belge kimliği eşik belgesi mi (düz `muhasebeEsikleri` ya da kiracıya özel `<kiracı>__muhasebeEsikleri`). */
export const esikBelgesiMi = (gercekKimlik: string): boolean =>
  gercekKimlik === ESIK_AYAR_ANAHTARI || gercekKimlik.endsWith(`__${ESIK_AYAR_ANAHTARI}`);

/** Yazmanın sonucu `onayLimiti` değerini öncekinden farklı bırakıyor mu (alanın düşmesi ya da ilk kez gelmesi dâhil). Yalnız bu alana bakar. */
export const onayLimitiDegisti = (onceki: Record<string, unknown>, sonraki: Record<string, unknown>): boolean =>
  !Object.is(onceki.onayLimiti, sonraki.onayLimiti);

export const esikSayisiGecerli = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n >= 0;
export const esikGunleriGecerli = (g: unknown): g is number[] => Array.isArray(g) && g.length > 0 && g.every(esikSayisiGecerli);

export interface MuhasebeEsikleri { onayLimiti: number; hatirlatmaGunleri: number[]; kayitli: boolean }

/**
 * Ham belge (ya da uç yanıtı) → eşikler. Geçersiz ya da eksik alan YALNIZ kendisi için varsayılana düşer; `kayitli` en az bir alan
 * belgeden geçerli okunduysa true (belge yok / hiçbir alan geçerli değil → false).
 */
export function esikleriCoz(ham: unknown): MuhasebeEsikleri {
  const d = ham && typeof ham === 'object' && !Array.isArray(ham) ? ham as Record<string, unknown> : {};
  const limitVar = esikSayisiGecerli(d.onayLimiti);
  const gunVar = esikGunleriGecerli(d.hatirlatmaGunleri);
  return {
    onayLimiti: limitVar ? d.onayLimiti as number : ONAY_LIMITI_VARSAYILAN,
    hatirlatmaGunleri: gunVar ? [...(d.hatirlatmaGunleri as number[])] : [...HATIRLATMA_GUNLERI_VARSAYILAN],
    kayitli: limitVar || gunVar,
  };
}
