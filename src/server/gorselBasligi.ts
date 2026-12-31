/**
 * gorselBasligi.ts: yüklenen görselin türü ve ölçüsü, dosyanın KENDİ başlığından (PNG IHDR / JPEG SOF) okunur (saf; şartname
 * «Tahsilat makbuzu» MK15). İstemcinin söylediği tür ya da dosya adı kullanılmaz. Okunamayan, SVG ve öbür türler → `null`.
 * Yalnız başlık okunur; görselin tamamı çözülmez.
 */
export interface GorselBasligi { tur: 'image/png' | 'image/jpeg'; en: number; boy: number }

const PNG_IMZASI = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function pngOlcusu(b: Buffer): GorselBasligi | null {
  if (b.length < 24 || b.readUInt32BE(8) !== 13 || b.toString('latin1', 12, 16) !== 'IHDR') return null;
  const en = b.readUInt32BE(16), boy = b.readUInt32BE(20);
  return en > 0 && boy > 0 ? { tur: 'image/png', en, boy } : null;
}

function jpegOlcusu(b: Buffer): GorselBasligi | null {
  let i = 2;
  while (i + 4 <= b.length) {
    if (b[i] !== 0xff) return null;
    const isaret = b[i + 1];
    if (isaret === 0xff) { i += 1; continue; }                                        // dolgu baytı
    if (isaret === 0x01 || (isaret >= 0xd0 && isaret <= 0xd8)) { i += 2; continue; }  // uzunluksuz işaret
    if (isaret === 0xd9 || isaret === 0xda) return null;                              // ölçüden önce veri / son
    const uzunluk = b.readUInt16BE(i + 2);
    // SOF0–SOF15; C4 (Huffman), C8 (ayrılmış) ve CC (aritmetik) ölçü taşımaz.
    if (isaret >= 0xc0 && isaret <= 0xcf && isaret !== 0xc4 && isaret !== 0xc8 && isaret !== 0xcc) {
      if (uzunluk < 7 || i + 9 > b.length) return null;
      const boy = b.readUInt16BE(i + 5), en = b.readUInt16BE(i + 7);
      return en > 0 && boy > 0 ? { tur: 'image/jpeg', en, boy } : null;
    }
    if (uzunluk < 2) return null;
    i += 2 + uzunluk;
  }
  return null;
}

export function gorselBasligiOku(b: Buffer): GorselBasligi | null {
  if (b.length >= 8 && b.subarray(0, 8).equals(PNG_IMZASI)) return pngOlcusu(b);
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return jpegOlcusu(b);
  return null;
}
