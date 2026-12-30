/**
 * Sekme yetki tablosu — TEK KAYNAK (O4-B4, 08.12.2026). Eskiden `App.tsx`'in modül-özel sabitiydi; Admin → «Departman Erişim
 * Matrisi» yetkileri bu tablodan okusun diye paylaşılan modüle TAŞINDI (kopyalanmadı). `App.tsx` `canAccess` / `hasFullAccess` ve
 * Admin sayfasındaki matris aynı nesneyi okur. Satır metni değişmedi; kaynak okuyan çitler (`DisRolEkrani.uygulama`,
 * `onlineSiparisKaydi.degismez`, `entegrasyonRolIstemci.cit`, `EBelgeDurumKarti`) bu dosyayı okur.
 */
import { UserRole } from '../types';

// --- Permission Matrix ---
// 'full' = full read+write access, 'readonly' = read-only view
// DIŞ ROL (B2B / Bayi) bu tabloda YER ALMAZ (2026-10-11, şartname dış-rol-kapanışı D5): dış rol ERP kabuğunu görmez,
// `canAccess` ona her sekmede `false` döner. Çit: components/DisRolEkrani.uygulama.test.tsx.
export const TAB_PERMISSIONS: Record<string, { full: UserRole[]; readonly: UserRole[] }> = {
  dashboard:     { full: [UserRole.Admin, UserRole.Manager, UserRole.Sales, UserRole.Logistics, UserRole.Accounting, UserRole.HR, UserRole.Purchasing], readonly: [] },
  crm:           { full: [UserRole.Admin, UserRole.Manager, UserRole.Sales], readonly: [UserRole.Accounting, UserRole.Purchasing] },
  orders:        { full: [UserRole.Admin, UserRole.Manager, UserRole.Sales], readonly: [UserRole.Accounting, UserRole.Purchasing] },
  // Online Siparişler: `orders` ile AYNI roller (şartname online-siparis §4). Bu satır ŞART — kayıtsız sekme `canAccess`te
  // "bilinmeyen sekme: izin ver" dalına düşer ve her İÇ role açılır (dış rol 2026-10-11'den beri hiçbir sekmeyi görmez).
  // Değişmez: onlineSiparisKaydi.degismez.test.ts.
  'online-siparisler': { full: [UserRole.Admin, UserRole.Manager, UserRole.Sales], readonly: [UserRole.Accounting, UserRole.Purchasing] },
  inventory:     { full: [UserRole.Admin, UserRole.Manager, UserRole.Logistics, UserRole.Purchasing], readonly: [UserRole.Accounting, UserRole.Sales] },
  lojistik:      { full: [UserRole.Admin, UserRole.Manager, UserRole.Logistics, UserRole.Purchasing], readonly: [UserRole.Accounting, UserRole.Sales] },
  muhasebe:      { full: [UserRole.Admin, UserRole.Accounting], readonly: [UserRole.Manager] },
  'satin-alma':  { full: [UserRole.Admin, UserRole.Manager, UserRole.Logistics, UserRole.Purchasing], readonly: [UserRole.Accounting] },
  ik:            { full: [UserRole.Admin, UserRole.Manager, UserRole.HR], readonly: [UserRole.Accounting] },
  hukuk:         { full: [UserRole.Admin, UserRole.Manager], readonly: [UserRole.Accounting, UserRole.HR] },
  proje:         { full: [UserRole.Admin, UserRole.Manager], readonly: [UserRole.Sales, UserRole.Logistics, UserRole.Purchasing] },
  kalite:        { full: [UserRole.Admin, UserRole.Manager], readonly: [UserRole.Logistics, UserRole.Purchasing] },
  production:    { full: [UserRole.Admin, UserRole.Manager, UserRole.Logistics], readonly: [UserRole.Purchasing, UserRole.Quality] },
  b2b:           { full: [UserRole.Admin, UserRole.Manager, UserRole.Sales], readonly: [UserRole.Accounting] },
  risk:          { full: [UserRole.Admin, UserRole.Manager, UserRole.Accounting, UserRole.Purchasing], readonly: [UserRole.Sales, UserRole.Logistics] },
  reports:       { full: [UserRole.Admin, UserRole.Manager, UserRole.Accounting], readonly: [UserRole.Sales, UserRole.Logistics, UserRole.HR, UserRole.Purchasing] },
  integrations:  { full: [UserRole.Admin], readonly: [UserRole.Manager] },
  admin:         { full: [UserRole.Admin], readonly: [] },
  settings:      { full: [UserRole.Admin, UserRole.Manager], readonly: [] },
  finance:       { full: [UserRole.Admin, UserRole.Accounting, UserRole.Manager], readonly: [UserRole.Sales, UserRole.Logistics, UserRole.Purchasing] },
  analytics:     { full: [UserRole.Admin, UserRole.Manager, UserRole.Accounting, UserRole.Sales], readonly: [UserRole.Logistics, UserRole.HR, UserRole.Purchasing] },
  // Onay talebi her iç rolden açılır ve izlenir; karar yetkisi (Yönetici / Müdür) sunucudadır (`/api/onay/:id/karar`).
  onaylar:       { full: [UserRole.Admin, UserRole.Manager, UserRole.Sales, UserRole.Logistics, UserRole.Accounting, UserRole.HR, UserRole.Purchasing, UserRole.Legal, UserRole.Corporate, UserRole.Quality], readonly: [] },
  // New ERP modules
  ebelge:        { full: [UserRole.Admin, UserRole.Accounting, UserRole.Manager], readonly: [] },   // H2 / İ5 (2026-10-11): Satış ve Lojistik sekmeyi GÖRMEZ — liste gelen e-faturayı (tedarikçi fatura no) taşır; küme = rbac.ts `eBelgeler` okuma. Çit: mikroRoutes.rolKapisi.test.ts
  bakim:         { full: [UserRole.Admin, UserRole.Manager, UserRole.Logistics], readonly: [UserRole.Purchasing] },
  servis:        { full: [UserRole.Admin, UserRole.Manager, UserRole.Sales], readonly: [UserRole.Logistics] },
  ihracat:       { full: [UserRole.Admin, UserRole.Manager, UserRole.Logistics, UserRole.Purchasing], readonly: [UserRole.Accounting] },
  sube:          { full: [UserRole.Admin, UserRole.Manager], readonly: [UserRole.Accounting, UserRole.Sales] },
  vergi:         { full: [UserRole.Admin, UserRole.Accounting], readonly: [UserRole.Manager] },
  lotseri:       { full: [UserRole.Admin, UserRole.Manager, UserRole.Logistics], readonly: [UserRole.Purchasing, UserRole.Sales] },
};

/**
 * Admin → «Departman Erişim Matrisi» (O4-B4): matris `TAB_PERMISSIONS`'tan TÜRETİLİR, ayrı bir tablo tutulmaz. Bölüm → sekme
 * eşlemesi ve sütun (rol) sırası burada; hücre değeri `erisimDegeri`. 📊 «kendi departmanı» sınıfı tabloda karşılığı olmadığı
 * için matristen kalktı (eski elle yazılmış matris onu uyduruyordu).
 */
export type ErisimDegeri = 'full' | 'readonly' | 'yok';

export const ERISIM_MATRISI_ROLLERI: ReadonlyArray<{ etiket: string; rol: UserRole }> = [
  { etiket: 'Admin', rol: UserRole.Admin }, { etiket: 'Manager', rol: UserRole.Manager }, { etiket: 'Muhasebe', rol: UserRole.Accounting },
  { etiket: 'Satış', rol: UserRole.Sales }, { etiket: 'Depo', rol: UserRole.Logistics }, { etiket: 'IK', rol: UserRole.HR },
  { etiket: 'Satın Alma', rol: UserRole.Purchasing },
];

export const ERISIM_MATRISI_BOLUMLERI: ReadonlyArray<{ bolum: string; sekme: string }> = [
  { bolum: 'Dashboard', sekme: 'dashboard' }, { bolum: 'CRM & Satış', sekme: 'crm' }, { bolum: 'Envanter', sekme: 'inventory' },
  { bolum: 'Lojistik & Depo', sekme: 'lojistik' }, { bolum: 'Muhasebe & Finans', sekme: 'muhasebe' }, { bolum: 'Satın Alma', sekme: 'satin-alma' },
  { bolum: 'İnsan Kaynakları', sekme: 'ik' }, { bolum: 'Risk & Uyarılar', sekme: 'risk' }, { bolum: 'Raporlar', sekme: 'reports' },
  { bolum: 'Entegrasyonlar', sekme: 'integrations' }, { bolum: 'Admin', sekme: 'admin' },
];

/** Tablodaki satırdan bir rolün sekmedeki yetkisi. Satırı olmayan sekme `canAccess`te herkese açıktır; matriste böyle bölüm yok. */
export function erisimDegeri(sekme: string, rol: UserRole): ErisimDegeri {
  const t = TAB_PERMISSIONS[sekme];
  if (!t) return 'yok';
  return t.full.includes(rol) ? 'full' : t.readonly.includes(rol) ? 'readonly' : 'yok';
}
