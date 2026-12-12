/**
 * govdeAnahtarKapisi.ts — evrak gövdesinin ÜST düzey anahtarlarında ayrılmış alan adı denetimi. TEK TANIM (saf; `mikroClient` içe AKTARILMAZ).
 *
 * Ayrılmış adlar: sekiz bağlam alanı + `Mikro` + `__proto__`. Bağlam kısmı `belge/ozetUret.ts` `BAGLAM_ADLARI` ile küme olarak eşittir
 * (çit: `govdeAnahtarKapisi.test.ts`). Karşılaştırma `faturaEvrakKosulu.anahtarKatla` ile yapılır (NFKC + İ / ı → i + küçük harf +
 * U+0307 ayıklama); ondan önce anahtarın biçim denetim karakterleri (`\p{Cf}`: sıfır genişlikli, BOM) silinir ve uçlarındaki boşluk kırpılır.
 * Karşı tarafın anahtar eşlemesi ÖLÇÜLMEDİ: denetim güvenli tarafta kalır. Yalnız ÜST düzey, yalnız kendi sayılabilir anahtarlar.
 * Çağıran: `routes/mikroRoutes.ts` `POST /api/mikro/evrak/kaydet`.
 */
import { anahtarKatla } from '../../lib/faturaEvrakKosulu.js';

export const AYRILMIS_GOVDE_ANAHTARLARI: readonly string[] = [
  'Alias', 'ApiKey', 'CalismaYili', 'FirmaKodu', 'FirmaNo', 'KullaniciKodu', 'Sifre', 'SubeNo', 'Mikro', '__proto__',
];

const katla = (k: string): string => anahtarKatla(k.replace(/\p{Cf}/gu, '').trim());
const KATLANMIS: ReadonlyMap<string, string> = new Map(AYRILMIS_GOVDE_ANAHTARLARI.map(a => [katla(a), a]));

/** Gövdenin üst düzey anahtarlarından biri ayrılmış bir adla eşleşirse LİSTEDEKİ kurallı adı (isteğin yazımını değil), yoksa `null`. */
export function ayrilmisGovdeAnahtari(govde: Readonly<Record<string, unknown>>): string | null {
  for (const k of Object.keys(govde)) {
    const kurali = KATLANMIS.get(katla(k));
    if (kurali) return kurali;
  }
  return null;
}
