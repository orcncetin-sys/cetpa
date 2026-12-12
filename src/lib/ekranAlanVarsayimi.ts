/**
 * ekranAlanVarsayimi.ts — ekranların koşulsuz kullandığı alanlar (tek kaynak; YY-2.5a).
 *
 * Bu tablo EKRANLARIN koşulsuz kullandığı alanlardır; yazma şeması DEĞİLDİR. Yazma sınırı (YY-2.5b) bu tabloyu başlangıç
 * alabilir ama zorunluluk orada koleksiyon koleksiyon ayrıca kararlaştırılır (gece içe aktarımları yazamaz hâle gelmesin).
 *
 * `zorunlu: false` = alanın yokluğu ekranı bozmaz, yanlış türü bozar. Yeni tür (enum, tarih) EKLENMEZ.
 * İç içe alan (ör. `leads.activities[].type`) bu sürümde SAYILMAZ. Tabloyu yalnız `src/server/alanSayimi.ts` ve testler içe aktarır.
 */
export type AlanTuru = 'metin' | 'sayi' | 'dizi';
export interface AlanVarsayimi { alan: string; tur: AlanTuru; zorunlu: boolean }

const m = (alan: string): AlanVarsayimi => ({ alan, tur: 'metin', zorunlu: true });
const sayi = (alan: string): AlanVarsayimi => ({ alan, tur: 'sayi', zorunlu: true });
const dizi = (alan: string, zorunlu = true): AlanVarsayimi => ({ alan, tur: 'dizi', zorunlu });
const istege = (alan: string): AlanVarsayimi => ({ alan, tur: 'metin', zorunlu: false });

export const EKRAN_ALAN_VARSAYIMI: Readonly<Record<string, readonly AlanVarsayimi[]>> = {
  workflowTasks: [m('dueDate'), m('priority')],
  orders: [m('status'), istege('shippingAddress')],
  bankAccounts: [m('bankName'), m('accountHolder'), m('iban'), m('accountType')],
  journalEntries: [m('aciklama'), m('fiş'), m('debitHesap'), m('alacakHesap'), m('kategori')],
  services: [m('name'), m('code')],
  transfers: [m('date'), m('status'), m('fromWarehouse'), m('toWarehouse'), m('productName')],
  checks: [m('checkNo'), m('drawer'), m('dueDate'), m('type')],
  employees: [m('name')],
  waybills: [m('waybillNo'), m('party'), m('date'), m('status')],
  bankTransactions: [m('description'), m('accountName')],
  letterOfCredit: [m('expiryDate')],
  tahsilatOdemeleri: [m('tarih')],
  tahsilatKayitlari: [m('musteriAdi'), m('belgeNo')],
  maliyetKalemleri: [m('tarih'), m('aciklama'), m('belgeNo')],
  exportShipments: [m('exportDate')],
  stockBatches: [m('productName'), m('batchNo'), m('sku')],
  inventory: [m('name')],
  // Ekran `2eeefc4`ten beri korumalı; sayım, adsız belge doğuran yolun sürüp sürmediğini ölçer.
  warehouseItems: [m('productName')],
  locationStocks: [m('locationId'), istege('locationName')],
  vehiclePositions: [sayi('lat'), sayi('lng')],
  purchaseOrders: [dizi('items')],
  leads: [m('name'), dizi('activities', false)],
  campaignMetrics: [m('sentDate'), sayi('recipients')],
  vergiTakvimi: [m('vergiTuru'), m('sonTarih')],
};
