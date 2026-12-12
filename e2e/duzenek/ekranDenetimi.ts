/**
 * ekranDenetimi.ts — ekran senaryolarının ortak son adımı: `ortakDenetimler` (izinli gürültü listesi, sunucu günlüğü dâhil) + «izin
 * satırı kullanılmadı» denetimi (liste şişmesin). Sunucu günlüğü satırları makineye bağlıdır (disk nöbetçisi): kullanılmayan sayılmaz.
 * Ekrana özgü muafiyet (ör. Lojistik'te harita döşemeleri yalnız harita açılan alt sekmede istenir) çağıranın verdiği kalıplarla yapılır.
 */
import { expect } from 'vitest';
import { ortakDenetimler, type DenetimSecenegi } from './denetimler';
import type { EkranKimligi } from './izinliGurultu';
import type { DuzenekSayfa, Duzenek } from './dosya';

export async function ekranDenetimi(
  d: Duzenek, s: DuzenekSayfa, ekran: EkranKimligi | undefined, muaf: RegExp[] = [], ek: Partial<DenetimSecenegi> = {},
): Promise<void> {
  const { kullanilmayan } = await ortakDenetimler(s, { ekran, sunucuKonsol: d.sunucu.konsol, sunucuKonsolBas: s.sunucuKonsolBas, ...ek });
  const gercek = kullanilmayan.filter(k => !k.startsWith('sunucu günlüğü') && !muaf.some(m => m.test(k)));
  expect(gercek, `izinli listede olup hiç görülmeyen satırlar (${ekran ?? 'genel'}): liste şişmesin`).toEqual([]);
}
