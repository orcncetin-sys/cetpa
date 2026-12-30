/** cha_evrak_tip → okunur hareket tipi etiketi.
 *  Yalnız kanıtlı türler (Mikro V17 Postman DekontKaydet/FaturaKaydet/Tahsilat
 *  örneklerinden): 63 Fatura, 31 Borç Dekontu, 33 Virman, 34 Tahsilat/Tediye,
 *  57 Cari Virman, 58 Banka Virman, 100 Cari Borç Dekontu, 110 Kasa Virman.
 *  29 Açılış fişi — Mikro'nun KENDİ cari ekstresi bu tipi böyle basıyor (2026-09-24,
 *  kullanıcının yapıştırdığı Mikro çıktısı; ekran "Hesap Açılış Fişi (043400)").
 *  LUCA dekontları (572 satır) bu tiptir; eskiden "Hareket (tip 29)" görünüyordu.
 *  35 Havale / EFT — canlı ölçüm (2026-12-30): bu tipteki satırların TAMAMINDA karşı hesap banka ve yön cari borç;
 *  ad kullanıcı kararı (aynı gün). Fatura Detayı'nın «kapatan kayıtlar» tablosunda "Hareket (tip 35)" görünüyordu.
 *  TR-only (kardeşleri gibi; EN karşılığı Mikro'nun İngilizce arayüzünden ÖLÇÜLMEDİ, uydurulmaz).
 *  Bilinmeyen tip ham numarayla gösterilir ("Hareket (tip N)") — uydurmak yok. */
export function hareketTipiEtiket(chaEvrakTip: unknown): string {
  const n = Number(chaEvrakTip);
  switch (n) {
    case 29:  return 'Açılış fişi';
    case 63:  return 'Fatura';
    case 31:  return 'Borç Dekontu';
    case 33:  return 'Virman Dekontu';
    case 34:  return 'Tahsilat/Tediye';
    case 35:  return 'Havale / EFT';
    case 57:  return 'Cari Virman';
    case 58:  return 'Banka Virman';
    case 100: return 'Cari Borç Dekontu';
    case 110: return 'Kasa Virman';
    default:  return Number.isFinite(n) && n >= 0 ? `Hareket (tip ${n})` : 'Hareket';
  }
}
