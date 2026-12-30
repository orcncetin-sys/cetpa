/**
 * odemeTakvimi.ts — src/components/satinAlma/OdemeTakvimi.tsx modülünün KENDİ çeviri sözlüğü (2026-12-30; ELLE yazıldı,
 * biçimi scripts/modul-sozluk-kodmod.py'nin ürettiği sözlüklerle AYNI — modulSozluk.degismez.test.ts bu dosyayı da tarar).
 * `{n}`, `{t}`, `{tutar}` yer tutucuları bileşende doldurulur.
 * Kullanım: `odemeTakvimiMetni(currentLanguage).<anahtar>`.
 * Kapsam: src/components/satinAlma/OdemeTakvimi.tsx
 */
export const ODEME_TAKVIMI = {
  tr: {
    baslik: 'Tedarikçi Ödeme Takvimi',
    vade_notu: 'Vade, fatura tarihinden 30 gün sonrası sayılır; Mikro\'daki vade bilgisi henüz okunmuyor.',
    yetki_yok: 'Mikro borçlarını görme yetkiniz yok.',
    yukleniyor: 'Yükleniyor…',
    yuklenemedi: 'Mikro borçları yüklenemedi; sayfayı yenileyin.',
    bekleyen_odeme_yok: 'Bekleyen ödeme yok.',
    listelenecek_fatura_yok: 'Listelenecek fatura yok',
    hesaplanamayan: '{n} cari hesaplanamadı; borçları listede ve toplamlarda yok.',
    disarida: 'Tedarikçi carilerinde fatura dışı {n} alacak kaydı ({tutar}) listede yok; borç olabilir, Cari Ekstre\'den bakın.',
    vadesi_gecmis: 'Vadesi geçmiş',
    onumuzdeki_30_gun: 'Önümüzdeki 30 gün',
    ara: 'Tedarikçi adı ya da belge no ara',
    eslesen_yok: 'Aramayla eşleşen fatura yok.',
    gun_gecikti: '{n} gün gecikti',
    bugun: 'Vadesi bugün',
    gun_kaldi: '{n} gün kaldı',
    fatura_tarihi: 'Fatura: {t}',
    vade: 'Vade: {t}',
    ilk_tutar: 'İlk tutar: {tutar}',
    alis_faturasi: 'Alış faturası',
    gider_faturasi: 'Gider faturası',
    fatura_detayi: 'Fatura detayını görüntüle',
    siparis_bolumu: 'Sipariş (faturası gelmedi)',
    tahmini_tarih: 'Tahmini: {t}',
    tarihsiz_siparis: '{n} siparişin tarihi çözülemedi; listede yok.',
  },
  en: {
    baslik: 'Vendor Payment Schedule',
    vade_notu: 'The due date is taken as 30 days after the invoice date; the due date in Mikro is not read yet.',
    yetki_yok: 'You are not allowed to see Mikro payables.',
    yukleniyor: 'Loading…',
    yuklenemedi: 'Mikro payables could not be loaded; reload the page.',
    bekleyen_odeme_yok: 'No pending payments.',
    listelenecek_fatura_yok: 'No invoices to list',
    hesaplanamayan: '{n} accounts could not be calculated; their payables are not in the list or the totals.',
    disarida: '{n} non-invoice credit entries ({tutar}) on supplier accounts are not listed; they may be payables, check the account statement.',
    vadesi_gecmis: 'Overdue',
    onumuzdeki_30_gun: 'Next 30 days',
    ara: 'Search supplier name or document no',
    eslesen_yok: 'No invoices match the search.',
    gun_gecikti: '{n} days overdue',
    bugun: 'Due today',
    gun_kaldi: '{n} days left',
    fatura_tarihi: 'Invoice: {t}',
    vade: 'Due: {t}',
    ilk_tutar: 'Original: {tutar}',
    alis_faturasi: 'Purchase invoice',
    gider_faturasi: 'Expense invoice',
    fatura_detayi: 'View invoice details',
    siparis_bolumu: 'Orders (not invoiced yet)',
    tahmini_tarih: 'Estimated: {t}',
    tarihsiz_siparis: '{n} orders have no readable date; not listed.',
  },
} as const;

export type OdemeTakvimiAnahtar = keyof typeof ODEME_TAKVIMI.tr;
type Sozluk = { readonly [K in OdemeTakvimiAnahtar]: string };

export function odemeTakvimiMetni(dil: 'tr' | 'en'): Sozluk {
  return (dil === 'tr' ? ODEME_TAKVIMI.tr : ODEME_TAKVIMI.en) as Sozluk;
}
