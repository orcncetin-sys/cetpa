/**
 * envanterCsv.ts: src/components/InventoryView.tsx CSV yüklemesinin metinleri (ELLE yazıldı; CS1-CS4).
 * Kullanım: `envanterCsvMetni(currentLanguage).<anahtar>`.
 */
const TR = {
  utf8_degil: 'Dosya UTF-8 değil; Excel\'de «CSV UTF-8» olarak kaydedin.',
  fazla_hucre: 'Bazı satırlarda başlıktan fazla hücre var; hiçbir şey yazılmadı. Virgüllü sayıları tırnak içine alın ya da dosyayı noktalı virgülle ayırın.',
  taninan_sutun_yok: 'Tanınan sütun yok',
  taninmayan_basliklar: (adlar: string) => `Tanınmayan sütunlar: ${adlar}`,
  onizleme_ekler: (n: number) => `${n} satır: SKU eşleşirse güncellenir, yoksa eklenir`,
  onizleme_eklemez: (n: number) => `${n} satır: SKU eşleşirse güncellenir; «name» sütunu olmadığı için eşleşmeyenler atlanır`,
  yeni_sku_eklenecek: 'Yeni SKU: eklenecek',
  yeni_sku_atlanacak: 'Yeni SKU: atlanacak',
  sonuc: (g: number, y: number, a: number) => `${g} kart güncellendi, ${y} kart eklendi, ${a} satır atlandı`,
  okunamayan_hucre: (n: number) => `${n} hücre okunamadı`,
  ayni_kodlu: (kodlar: string) => `Aynı SKU birden çok kartta, atlandı: ${kodlar}`,
  durdu: (sira: number, sku: string, hata: string) => `Aktarım ${sira}. veri satırında (SKU ${sku}) durdu: ${hata}`,
};

const EN: typeof TR = {
  utf8_degil: 'The file is not UTF-8; save it from Excel as “CSV UTF-8”.',
  fazla_hucre: 'Some rows have more cells than the header; nothing was written. Quote numbers with a decimal comma, or separate the file with semicolons.',
  taninan_sutun_yok: 'No recognised columns',
  taninmayan_basliklar: adlar => `Unrecognised columns: ${adlar}`,
  onizleme_ekler: n => `${n} rows: existing SKUs will be updated, new ones added`,
  onizleme_eklemez: n => `${n} rows: existing SKUs will be updated; without a “name” column the rest are skipped`,
  yeni_sku_eklenecek: 'New SKU: will be added',
  yeni_sku_atlanacak: 'New SKU: will be skipped',
  sonuc: (g, y, a) => `${g} cards updated, ${y} cards added, ${a} rows skipped`,
  okunamayan_hucre: n => `${n} cells could not be read`,
  ayni_kodlu: kodlar => `Same SKU on more than one card, skipped: ${kodlar}`,
  durdu: (sira, sku, hata) => `Import stopped at data row ${sira} (SKU ${sku}): ${hata}`,
};

export const envanterCsvMetni = (dil: string): typeof TR => (dil === 'tr' ? TR : EN);
