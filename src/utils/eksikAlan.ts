import { sayiSirala } from './para';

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

const DOGAL_SIRA = new Intl.Collator('tr', { numeric: true });
/** «—»: eşlemelerin adı / numarası olmayan kayda koyduğu yer tutucu (ör. carisi boş Mikro faturası); sıralamada bilinmeyendir. */
const bilinenMetin = (v: unknown): string => { const m = alanMetni(v); return m.trim() === '—' ? '' : m; };

/** Tablo sütunu sıralaması (başlığa tıklama). Sayı sayı gibi; metin Türk alfabesiyle ve içindeki sayı parçası sayı gibi:
 *  fatura no 1, 2, 10, 100 dizilir (ham `<` 1, 10, 100, 2 veriyordu) ve «Çelik», «Zeki»den önce gelir. Bilinmeyen değer iki yönde
 *  de SONDA; yön `-sonuç` ile çevrilmez. Yerel gün metni (YYYY-AA-GG) de doğru sıralanır. */
export function sutunSirala(a: unknown, b: unknown, azalan = false): number {
  if (typeof a === 'number' && typeof b === 'number') return sayiSirala(a, b, azalan);
  const x = bilinenMetin(a);
  const y = bilinenMetin(b);
  if (!x || !y) return x === y ? 0 : x ? -1 : 1;
  const c = DOGAL_SIRA.compare(x, y);
  return azalan ? -c : c;
}
