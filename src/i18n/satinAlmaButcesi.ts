/**
 * satinAlmaButcesi.ts — src/components/satinAlma/SatinAlmaButcesi.tsx modülünün KENDİ çeviri sözlüğü (2026-12-30; ELLE yazıldı,
 * biçimi scripts/modul-sozluk-kodmod.py'nin ürettiği sözlüklerle AYNI — modulSozluk.degismez.test.ts bu dosyayı da tarar).
 * `{n}`, `{ay}`, `{tutar}` yer tutucuları bileşende doldurulur. Ortak sözlükte olan ifadeler (Kaydet, Kategori…) `oc`dan gelir.
 * Kullanım: `satinAlmaButcesiMetni(currentLanguage).<anahtar>`.
 * Kapsam: src/components/satinAlma/SatinAlmaButcesi.tsx
 */
export const SATIN_ALMA_BUTCESI = {
  tr: {
    alt_baslik: 'Kategori bazında satın alma bütçesi ve harcama takibi',
    butce_ekle: 'Bütçe Ekle',
    bos_liste: 'Satın alma bütçesi ekleyin.',
    yetki_yok: 'Bütçeleri görme yetkiniz yok.',
    yukleniyor: 'Bütçeler yükleniyor…',
    ay: 'Ay',
    kategori_secin: 'Kategori seçin.',
    ay_secin: 'Ayı seçin (YYYY-AA).',
    butce_pozitif: 'Bütçe sıfırdan büyük bir sayı olmalı.',
    butce_var: 'Bu ay için bu kategoride bütçe var.',
    butce_silinmis: 'Bu bütçe silinmiş; kaydedilmedi.',
    eklendi: 'Bütçe eklendi.',
    guncellendi: 'Bütçe güncellendi.',
    kartlar_okunamadi: 'Stok kartları yükleniyor ya da okunamadı.',
    kartlarda_kategori_yok: 'Stok kartlarında kategori yok: Envanter\'de kategorileri doldurun.',
    kategori_kartlarda_yok: 'Bu kategori stok kartlarında yok; düzenleyip listeden seçin.',
    son_24_ay: 'Toplamlar son 24 bütçe ayını kapsar.',
    gecersiz_kayit: '{n} bütçe kaydının ayı ya da tutarı geçersiz; toplamlara girmedi.',
    kategorisiz_alis: '{ay}: kategorisi olmayan ürünlerde {tutar} alış var; bütçelere girmedi.',
    neti_bilinmeyen: '{ay}: {n} alış satırının neti okunamadı; harcanana girmedi.',
    faturasiz_giris: '{ay}: {n} stok girişi fatura satırı değil (irsaliye ya da fiş); harcanana girmedi.',
    tarihi_okunamayan: '{n} alış satırının tarihi okunamadı; hiçbir aya girmedi.',
    kaynak_notu: 'Harcanan, Mikro alış faturalarındaki KDV hariç net tutar ile satır masrafının toplamıdır; hizmet ve gider faturaları dâhil değildir.',
  },
  en: {
    alt_baslik: 'Purchase budget tracking by category',
    butce_ekle: 'Add Budget',
    bos_liste: 'Add purchase budgets to track spending.',
    yetki_yok: 'You are not allowed to see budgets.',
    yukleniyor: 'Loading budgets…',
    ay: 'Month',
    kategori_secin: 'Choose a category.',
    ay_secin: 'Choose a month (YYYY-MM).',
    butce_pozitif: 'The budget must be a number greater than zero.',
    butce_var: 'There is already a budget for this category in this month.',
    butce_silinmis: 'This budget was deleted; not saved.',
    eklendi: 'Budget added.',
    guncellendi: 'Budget updated.',
    kartlar_okunamadi: 'Stock cards are loading or could not be read.',
    kartlarda_kategori_yok: 'Stock cards have no category: fill in the categories in Inventory.',
    kategori_kartlarda_yok: 'This category is not on any stock card; edit and choose from the list.',
    son_24_ay: 'Totals cover the latest 24 budget months.',
    gecersiz_kayit: '{n} budget records have an invalid month or amount; not included in the totals.',
    kategorisiz_alis: '{ay}: {tutar} of purchases are on products without a category; not counted in any budget.',
    neti_bilinmeyen: '{ay}: the net amount of {n} purchase lines could not be read; not counted as spent.',
    faturasiz_giris: '{ay}: {n} stock receipts are not invoice lines (delivery note or slip); not counted as spent.',
    tarihi_okunamayan: 'The date of {n} purchase lines could not be read; not counted in any month.',
    kaynak_notu: 'Spent is the net amount excluding VAT on Mikro purchase invoices plus line expenses; service and expense invoices are not included.',
  },
} as const;

export type SatinAlmaButcesiAnahtar = keyof typeof SATIN_ALMA_BUTCESI.tr;
type Sozluk = { readonly [K in SatinAlmaButcesiAnahtar]: string };

export function satinAlmaButcesiMetni(dil: 'tr' | 'en'): Sozluk {
  return (dil === 'tr' ? SATIN_ALMA_BUTCESI.tr : SATIN_ALMA_BUTCESI.en) as Sozluk;
}
