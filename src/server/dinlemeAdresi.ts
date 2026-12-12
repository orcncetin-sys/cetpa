/**
 * Sunucunun dinleyeceği ana makine. Üretimde varsayılan YALNIZ yerel adres (bağlantı noktası dışarıya açılmaz; vekil yerel
 * adrese bağlanır); geliştirme ve testte bütün arayüzler. `LISTEN_HOST` ortam değişkeni her iki durumda baskındır (kapsayıcıda
 * `0.0.0.0`, geri alma). Boş / yalnız boşluktan oluşan değer yok sayılır.
 * Ad bilerek özeldir: genel `HOST` değişkenini kabuklar ve araçlar makine adıyla doldurabilir; o değişken OKUNMAZ.
 */
export function dinlemeAnaMakinesi(ortam: Readonly<Record<string, string | undefined>>, uretimMi: boolean): string {
  const istenen = ortam.LISTEN_HOST?.trim();
  if (istenen) return istenen;
  return uretimMi ? '127.0.0.1' : '0.0.0.0';
}

/** Dinleme başladıktan sonra sunucunun `address()` çıktısından ops özetine konan üç alan (sır değildir). */
export interface DinlemeBilgisi { adres: string; kapi: number; aile: string }

/** `server.address()` değerini özet biçimine çevirir; birim soket / henüz dinlemiyor (`null` ya da dize) → `null`. */
export function dinlemeBilgisiOlustur(a: { address: string; port: number; family: string } | string | null): DinlemeBilgisi | null {
  if (a === null || typeof a === 'string') return null;
  return { adres: a.address, kapi: a.port, aile: a.family };
}
