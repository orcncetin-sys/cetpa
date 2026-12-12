/** Kayıt alanını güvenle metne çevirir: metinse kendisi; sonlu sayıysa String(sayı); başka her şey ('', null, undefined, nesne,
 *  dizi, boolean, NaN, zaman damgası) boş metin. Nesne metne ÇEVRİLMEZ («[object Object]» ne sıraya ne ekrana girer). */
export function alanMetni(deger: unknown): string {
  if (typeof deger === 'string') return deger;
  if (typeof deger === 'number' && Number.isFinite(deger)) return String(deger);
  return '';
}

/** Metin sıralaması: eksik (boş) değer HER İKİ yönde sona gider; yön `-cmp` ile çevrilmez. `para.sayiSirala`nın metin karşılığı. */
export function metinSirala(a: unknown, b: unknown, azalan = false, yerel?: string): number {
  const x = alanMetni(a);
  const y = alanMetni(b);
  if (!x || !y) return x === y ? 0 : x ? -1 : 1;
  const c = yerel === undefined ? x.localeCompare(y) : x.localeCompare(y, yerel);
  return azalan ? -c : c;
}
