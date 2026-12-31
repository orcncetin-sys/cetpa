/**
 * raporBelgesi.ts — CETPA rapor kabuğundaki dört PDF raporunun belge metinleri (2026-12-30; ELLE yazıldı,
 * biçimi scripts/modul-sozluk-kodmod.py'nin ürettiği sözlüklerle AYNI — modulSozluk.degismez.test.ts bu dosyayı da tarar).
 * Sayı ve dönem alan girdiler işlevdir. Gizlilik ve sayfa metinleri `utils/pdfTheme` içindedir.
 * Kullanım: `raporBelgesiMetni(dil).<anahtar>`; KDV özeti her zaman 'tr' ile çağırır (resmî dönem belgesi Türkçedir).
 * Kapsam: src/pages/OrdersPage.tsx, src/pages/RaporlarPage.tsx, src/components/reports/useReportsData.ts, src/components/AccountingModule.tsx
 */
export const RAPOR_BELGESI = {
  tr: {
    siparis_belge_adi: 'Sipariş Listesi',
    siparis_baslik: 'Sipariş listesi',
    siparis_giris_cetpa: (n: number) => `Seçilen ${n} sipariş. Kaynak: CETPA uygulaması.`,
    siparis_giris_mikro: (n: number) => `Seçilen ${n} sipariş. Kaynak: Mikro.`,
    yonetim_belge_adi: 'Yönetim Raporu',
    yonetim_baslik: 'Yönetim raporu',
    yonetim_giris: 'Sipariş durumları, en yüksek cirolu müşteriler ve kritik stok. Kaynak: CETPA uygulaması siparişleri ve bu yılın Mikro satış faturaları.',
    yonetim_siparis_ozeti: 'Sipariş özeti',
    yonetim_musteriler: 'En yüksek cirolu müşteriler',
    yonetim_kritik_stok: 'Kritik stok uyarıları',
    satis_belge_adi: 'Satış Raporu',
    satis_baslik: 'Satış raporu',
    satis_giris: (n: number) => `${n} kayıt. Kaynak: CETPA uygulaması siparişleri ve bu yılın Mikro satış faturaları.`,
    kdv_belge_adi: 'KDV Beyannamesi Özeti',
    kdv_baslik: 'KDV beyannamesi özeti',
    kdv_giris: (ay: number | string, yil: number | string) => `Dönem: ${ay}/${yil}. Resmî beyanname değildir. Kaynak: CETPA uygulaması yevmiye kayıtları ve Mikro faturaları.`,
    kdv_ozet: 'Özet',
    kdv_oranlara_gore: 'Oranlara göre',
    kdv_masraf_satiri: "Masraf ve hizmet faturalarının KDV'si (toplama eklenmedi)",
    kdv_hepsi_inerse_satiri: 'Hepsi indirilirse ödenecek/iade KDV',
    kdv_tutarsiz_notu: (n: number) => `${n} kayıt tutarsız: net hesaplanamadı.`,
  },
  en: {
    siparis_belge_adi: 'Order List',
    siparis_baslik: 'Order list',
    siparis_giris_cetpa: (n: number) => `Selected orders: ${n}. Source: CETPA app.`,
    siparis_giris_mikro: (n: number) => `Selected orders: ${n}. Source: Mikro.`,
    yonetim_belge_adi: 'Management Report',
    yonetim_baslik: 'Management report',
    yonetim_giris: 'Order statuses, top customers by revenue and critical stock. Source: CETPA app orders and this year\'s Mikro sales invoices.',
    yonetim_siparis_ozeti: 'Order summary',
    yonetim_musteriler: 'Top customers by revenue',
    yonetim_kritik_stok: 'Critical stock alerts',
    satis_belge_adi: 'Sales Report',
    satis_baslik: 'Sales report',
    satis_giris: (n: number) => `Records: ${n}. Source: CETPA app orders and this year's Mikro sales invoices.`,
    kdv_belge_adi: 'VAT Return Summary',
    kdv_baslik: 'VAT return summary',
    kdv_giris: (ay: number | string, yil: number | string) => `Period: ${ay}/${yil}. Not an official return. Source: CETPA app journal entries and Mikro invoices.`,
    kdv_ozet: 'Summary',
    kdv_oranlara_gore: 'By rate',
    kdv_masraf_satiri: 'VAT on expense and service invoices (not added to the total)',
    kdv_hepsi_inerse_satiri: 'VAT payable/refundable if all is deducted',
    kdv_tutarsiz_notu: (n: number) => `Inconsistent records: ${n}; net could not be computed.`,
  },
} as const;

type Sozluk = { readonly [K in keyof typeof RAPOR_BELGESI.tr]: (typeof RAPOR_BELGESI.tr)[K] extends string ? string : (typeof RAPOR_BELGESI.tr)[K] };

export function raporBelgesiMetni(dil: 'tr' | 'en'): Sozluk {
  return dil === 'tr' ? RAPOR_BELGESI.tr : RAPOR_BELGESI.en;
}
