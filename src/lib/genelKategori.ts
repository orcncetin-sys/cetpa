/**
 * genelKategori.ts: «Genel» kategorisi yüklemi (TEK işlev; şartname «Satın Alma Bütçesi» HU3 / BE1 / BE2).
 *
 * Yeni stok kartı «Genel» ile açılır: bu değer «kategori seçilmemiş» demektir. Harcama ucu (kategorisiz sayar) ve bütçe ekranı
 * (seçenek yapmaz) AYNI yüklemi çağırır. Küçültme Türkçe yerel ayarıyla: «GENEL» de tanınır.
 */
export const genelKategoriMi = (kategori: string): boolean => kategori.trim().toLocaleLowerCase('tr-TR') === 'genel';
