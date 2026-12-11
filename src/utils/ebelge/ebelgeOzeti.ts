/**
 * ebelgeOzeti.ts — e-belge durum özetinin (sunucu: `GET /api/mikro/ebelge/ozet`) istemci tarafı: biçim, çözümleme ve «GİB sorgusu»
 * durumunun TEK kuralı (şartname «e-belge gece» EG4 / EG9, 08.12.2026).
 *
 * NEDEN VAR — Pano'daki E-Belge kartı hiçbir kodun yazmadığı bir depo alanını (`gibConnected`) okuyordu: kart her zaman «GİB Bağlı
 * Değil» gösteriyordu. e-Belge Merkezi'ndeki rozet ise ekrandan ELLE tıklanan bir anahtardı. İkisi de artık sunucunun yazdığı
 * gerçek sonuca bağlı: gece (ve elle) GİB durum taramasının, gelen kutusu ve e-irsaliye çekimlerinin son sonucu.
 *
 * Kural (kart ve rozet AYNI işlevi okur):
 *   • blok yok                         → «henüz sorgulanmadı» (bağlı da değil, kopuk da değil: bilinmiyor);
 *   • başarılı ve 36 saatten taze      → «bağlı»;
 *   • başarılı ama 36 saatten eski     → «bayat» (bayat başarı «bağlı» SAYILMAZ; eşik `SonSenkronRozeti` ile aynı: bir gecenin
 *                                         kaçırılmasına tolerans, iki gece üst üste kaçarsa uyarı);
 *   • başarısız                        → «son sorgu başarısız».
 */

export interface EBelgeDurumBlogu { basarili: boolean; zaman: string; not: string }

/** Sunucunun dört düz bloğu; hiç yazılmamış blok `null`. */
export interface EBelgeOzeti {
  durumSorgu: EBelgeDurumBlogu | null;
  gelen: EBelgeDurumBlogu | null;
  eIrsaliyeGiden: EBelgeDurumBlogu | null;
  eIrsaliyeGelen: EBelgeDurumBlogu | null;
}

const blokCoz = (v: unknown): EBelgeDurumBlogu | null => {
  if (!v || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>;
  if (typeof o.basarili !== 'boolean' || typeof o.zaman !== 'string') return null;
  return { basarili: o.basarili, zaman: o.zaman, not: typeof o.not === 'string' ? o.not : '' };
};

/** Ham yanıt → özet. Yanıt başarılı değilse `null` (çağıran «alınamadı» der; «bağlı değil» DEMEZ). */
export function ozetCoz(j: unknown): EBelgeOzeti | null {
  if (!j || typeof j !== 'object') return null;
  const o = j as Record<string, unknown>;
  if (o.success !== true) return null;
  return { durumSorgu: blokCoz(o.durumSorgu), gelen: blokCoz(o.gelen), eIrsaliyeGiden: blokCoz(o.eIrsaliyeGiden), eIrsaliyeGelen: blokCoz(o.eIrsaliyeGelen) };
}

/** Başarılı sorgunun «bağlı» sayıldığı süre (saat). */
export const GIB_BAYAT_SAAT = 36;

export type GibSorguDurumu =
  | { tur: 'yok' }
  | { tur: 'bagli'; zaman: Date }
  | { tur: 'bayat'; zaman: Date; gun: number }
  | { tur: 'basarisiz'; zaman: Date };

export function gibSorguDurumu(blok: EBelgeDurumBlogu | null, simdiMs: number): GibSorguDurumu {
  if (!blok) return { tur: 'yok' };
  const ms = Date.parse(blok.zaman);
  if (!Number.isFinite(ms)) return { tur: 'yok' };
  const zaman = new Date(ms);
  if (!blok.basarili) return { tur: 'basarisiz', zaman };
  const saat = (simdiMs - ms) / 3_600_000;
  if (saat >= GIB_BAYAT_SAAT) return { tur: 'bayat', zaman, gun: Math.floor(saat / 24) };
  return { tur: 'bagli', zaman };
}

/** `GG.AA SS:DD`, İstanbul saatiyle (tarayıcının dilimi ne olursa olsun). */
export function kisaZaman(d: Date): string {
  const p = new Intl.DateTimeFormat('tr-TR', { timeZone: 'Europe/Istanbul', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(d);
  const al = (t: Intl.DateTimeFormatPartTypes): string => p.find(x => x.type === t)?.value ?? '';
  return `${al('day')}.${al('month')} ${al('hour')}:${al('minute')}`;
}

/** Başarısız çekim blokları (e-Belge Merkezi başlığının altındaki uyarı satırları): her başarısız blok AYRI satır. */
export function basarisizCekimler(o: EBelgeOzeti): Array<{ ad: 'gelen' | 'eIrsaliyeGiden' | 'eIrsaliyeGelen'; zaman: string; not: string }> {
  const adlar = ['gelen', 'eIrsaliyeGiden', 'eIrsaliyeGelen'] as const;
  return adlar.flatMap(ad => { const b = o[ad]; return b && !b.basarili ? [{ ad, zaman: b.zaman, not: b.not }] : []; });
}
