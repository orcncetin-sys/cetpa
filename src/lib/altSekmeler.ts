/**
 * altSekmeler.ts — alt sekme ADRESLERİNİN tek kaynağı (YY-1.3, K1 + K2; 12.12.2026). Saf modül; durum ve React yok.
 *
 * Adres biçimi: `/<üst>/<alt>`. Ek parça yalnız altı üst sekmede vardır (CRM, Lojistik, Muhasebe, Satın Alma, Raporlar, Admin).
 * Varsayılan alt sekmede ek parça YAZILMAZ (`/crm` = Müşteri Adayları, `/muhasebe` = Faturalar): bugünkü adresler aynen geçerlidir.
 *
 *  • Ek parça sekmenin KİMLİĞİDİR; `ADRES_ADLARI`nda Türkçe adı olan kimlikte adrese o ad yazılır (TA1–TA4). Ad yalnız adres
 *    çubuğundadır: kod, yetki ve saklanan tercihler kimlikle çalışır.
 *  • Muhasebe'de kimlik MENÜ KİMLİĞİDİR (`MUHASEBE_MENU[].id`, tek katman): `banka` (ERP) ile `banka-mutabakat` (rapor) ayrışır.
 *    Ayrı üst sekme olan altı menü ögesi (`ebelge`, `vergi`, `finance`, `dunning`, `holding`, `gelirtanima`) alt sekme DEĞİLDİR.
 *  • Muhasebe ve Satın Alma listeleri mevcut menü kaynaklarından TÜRETİLİR; CRM, Lojistik, Raporlar, Admin listeleri burada bir kez
 *    yazılır (kenar menü ile mobil çubuktaki kimliklerin BİRLEŞİMİ; çit: `altSekmeler.test.ts`).
 *  • Alt kimlik kümesi `TOP_LEVEL_TABS`e KARIŞMAZ (modül sayısı ve sunucu kovası onu okur); `yoldanSekme` alt kimliği yalnız İKİNCİ
 *    parçada arar. Sunucu bu dosyayı içe AKTARMAZ.
 */
import { TOP_LEVEL_TABS } from './topLevelTabs';
import { MUHASEBE_MENU } from './muhasebeMenu';
import { SATIN_ALMA_MENU, type SatinAlmaSekmesi } from './satinAlmaMenu';

export const CRM_SEKMELERI = [
  'leads', 'musteriler', 'siparisler', 'b2b', 'komisyon', 'tickets', 'kampanya', 'sozlesmeler', 'fiyat-onay', 'pipeline', 'hedefler',
] as const;
export type CrmSekmesi = typeof CRM_SEKMELERI[number];

export const LOJISTIK_SEKMELERI = [
  'sevkiyat', 'kargo_takip', 'depo', 'wms', 'transfer', 'qr-transfer', 'giden_irsaliye', 'gelen_irsaliye',
  'tedarik-kpi', 'arac-takip', 'canli', 'ihracat-gumruk',
] as const;
export type LojistikSekmesi = typeof LOJISTIK_SEKMELERI[number];

export const RAPOR_SEKMELERI = ['genel', 'crm', 'envanter', 'lojistik', 'ik', 'urunler', 'analitik'] as const;
export type RaporSekmesi = typeof RAPOR_SEKMELERI[number];

export const ADMIN_SEKMELERI = ['overview', 'users', 'access', 'auditlog', 'system', 'company', 'evrak', 'tenants'] as const;
export type AdminSekmesi = typeof ADMIN_SEKMELERI[number];

/** Muhasebe menü kimlikleri: iç sekme (`accounting`) ve rapor (`muhasebe`) hedefli 45 öge; ayrı üst sekmeler (`app`) HARİÇ. */
export const MUHASEBE_KIMLIKLERI: readonly string[] = MUHASEBE_MENU.filter(m => m.target.kind !== 'app').map(m => m.id);

export const SATIN_ALMA_SEKMELERI: readonly SatinAlmaSekmesi[] = SATIN_ALMA_MENU.map(m => m.key);

export interface AltSekmeTanimi {
  readonly varsayilan: string;
  readonly kimlikler: readonly string[];
}

export const ALT_SEKMELER = {
  crm: { varsayilan: 'leads', kimlikler: CRM_SEKMELERI },
  lojistik: { varsayilan: 'sevkiyat', kimlikler: LOJISTIK_SEKMELERI },
  muhasebe: { varsayilan: 'faturalar', kimlikler: MUHASEBE_KIMLIKLERI },
  'satin-alma': { varsayilan: 'pos', kimlikler: SATIN_ALMA_SEKMELERI },
  reports: { varsayilan: 'genel', kimlikler: RAPOR_SEKMELERI },
  admin: { varsayilan: 'overview', kimlikler: ADMIN_SEKMELERI },
} as const satisfies Record<string, AltSekmeTanimi>;

export type AltSekmeliUst = keyof typeof ALT_SEKMELER;

export const ALT_SEKMELI_USTLER = Object.keys(ALT_SEKMELER) as AltSekmeliUst[];

// ── Tip koruyucuları ─────────────────────────────────────────────────────────────────────────────
export const altSekmeliUstMu = (s: unknown): s is AltSekmeliUst =>
  typeof s === 'string' && Object.prototype.hasOwnProperty.call(ALT_SEKMELER, s);
export const crmSekmesiMi = (s: unknown): s is CrmSekmesi => (CRM_SEKMELERI as readonly unknown[]).includes(s);
export const lojistikSekmesiMi = (s: unknown): s is LojistikSekmesi => (LOJISTIK_SEKMELERI as readonly unknown[]).includes(s);
export const raporSekmesiMi = (s: unknown): s is RaporSekmesi => (RAPOR_SEKMELERI as readonly unknown[]).includes(s);
export const adminSekmesiMi = (s: unknown): s is AdminSekmesi => (ADMIN_SEKMELERI as readonly unknown[]).includes(s);
export const satinAlmaSekmesiMi = (s: unknown): s is SatinAlmaSekmesi => (SATIN_ALMA_SEKMELERI as readonly unknown[]).includes(s);
export const muhasebeKimligiMi = (s: unknown): boolean => (MUHASEBE_KIMLIKLERI as readonly unknown[]).includes(s);

/** `alt`, `ust` üst sekmesinin tanınan alt kimliği mi? (Alt sekmesi olmayan üst sekmede her zaman hayır.) */
export function altSekmeMi(ust: string, alt: string): boolean {
  return altSekmeliUstMu(ust) && (ALT_SEKMELER[ust].kimlikler as readonly string[]).includes(alt);
}

// ── Adres adları (TA1, TA2) ─────────────────────────────────────────────────────────────────────
type UstTablosu = Readonly<Partial<Record<AltSekmeliUst, Readonly<Record<string, string>>>>>;

/** Yaşayan kimlik → adres adı. Tabloda olmayan kimliğin adresi kendisidir; varsayılan alt sekmenin adresine ek parça yazılmaz. */
export const ADRES_ADLARI: UstTablosu = {
  crm: { tickets: 'destek-talepleri', pipeline: 'firsatlar' },
  muhasebe: { warehouses: 'depo-tanimlari', 'ar-aging': 'alacak-yaslandirma', ap: 'borc-yonetimi' },
  'satin-alma': { suppliers: 'tedarikciler', scorecard: 'tedarikci-performansi', 'satin-butce': 'butce' },
  admin: {
    users: 'kullanicilar', access: 'erisim-yonetimi', auditlog: 'denetim-kaydi', system: 'sistem', company: 'sirket',
    tenants: 'musteri-yonetimi',
  },
};

/** Artık yazılmayan adres parçası → yaşayan kimlik (kimliğin kendisi zaten tanınır; o burada YAZILMAZ). */
export const ESKI_ADRESLER: UstTablosu = {
  // Menüden kaldırılan kimlik (menü birleştirme grup 2): eski yer imi sessizce Faturalar'a düşmesin.
  // «P & L» «Gelir/Gider»in içine birleşti (menü birleştirme grup 3): kurallı eski adres ve kimlik biçimi.
  // «KDV Analizi» ile «KDV Mutabakat» «KDV»nin içine birleşti (menü birleştirme grup 4).
  muhasebe: { 'tahsilat-takip': 'tahsilat', 'kar-zarar': 'gelir', pnl: 'gelir', 'kdv-analiz': 'kdv', 'kdv-mutabakat': 'kdv' },
};

const kendi = (tablo: Readonly<Record<string, string>> | undefined, anahtar: string): string | undefined =>
  tablo && Object.prototype.hasOwnProperty.call(tablo, anahtar) ? tablo[anahtar] : undefined;

/** Adres parçası → kimlik adayı: yeni ad → eski adres → parçanın kendisi. Tablolar HER ZAMAN üst sekmeye göre okunur. */
function adrestenKimlige(ust: AltSekmeliUst, parca: string): string {
  const yeni = Object.entries(ADRES_ADLARI[ust] ?? {}).find(([, ad]) => ad === parca)?.[0];
  return yeni ?? kendi(ESKI_ADRESLER[ust], parca) ?? parca;
}

// ── Adres ↔ sekme ───────────────────────────────────────────────────────────────────────────────
export interface SekmeCifti {
  /** `/` → `dashboard`; `TOP_LEVEL_TABS` üyesi olmayan ilk parça → `null` (kanca bu adrese dokunmaz). */
  ust: string | null;
  /** Alt sekmesi olan üst sekmede tanınan kimlik ya da VARSAYILAN; alt sekmesi olmayan üst sekmede ''. */
  alt: string;
}

/** `pathname` → (üst, alt). Üçüncü ve sonraki parçalar, bilinmeyen alt parça ve alt listesi olmayan üst sekmedeki ek parça yok sayılır. */
export function yoldanSekme(yol: string): SekmeCifti {
  const parcalar = yol.split(/[?#]/)[0].split('/').filter(p => p !== '');
  if (parcalar.length === 0) return { ust: 'dashboard', alt: '' };
  const ust = parcalar[0];
  if (!TOP_LEVEL_TABS.has(ust)) return { ust: null, alt: '' };
  if (!altSekmeliUstMu(ust)) return { ust, alt: '' };
  const aday = adrestenKimlige(ust, parcalar[1] ?? '');
  return { ust, alt: altSekmeMi(ust, aday) ? aday : ALT_SEKMELER[ust].varsayilan };
}

/** (üst, alt) → kurallı yol. Varsayılan ya da bilinmeyen / boş alt sekmede ek parça yazılmaz; `dashboard` = `/`. */
export function sekmedenYol({ ust, alt }: { ust: string; alt: string }): string {
  if (ust === 'dashboard') return '/';
  if (altSekmeliUstMu(ust) && alt !== ALT_SEKMELER[ust].varsayilan && altSekmeMi(ust, alt)) {
    return `/${ust}/${kendi(ADRES_ADLARI[ust], alt) ?? alt}`;
  }
  return `/${ust}`;
}

/** Yolun kurallı biçimi; üst sekme tanınmıyorsa (`/xyz`, genel sayfalar, `/magaza-*`) `null`. */
export function kanonikYol(yol: string): string | null {
  const c = yoldanSekme(yol);
  return c.ust === null ? null : sekmedenYol({ ust: c.ust, alt: c.alt });
}

// ── Muhasebe: menü kimliği ↔ durum çifti ─────────────────────────────────────────────────────────
// `muhasebeTab` + `muhasebeAccountingTab` iki katmanlıdır ve her durum menüde yoktur (`kasa`, `sabit-kiymet`, `maliyet`).
const ICSEKME_KIMLIGI = new Map<string, string>();
const RAPOR_KIMLIGI = new Map<string, string>();
for (const m of MUHASEBE_MENU) {
  if (m.target.kind === 'accounting') ICSEKME_KIMLIGI.set(m.target.tab, m.id);
  else if (m.target.kind === 'muhasebe' && !RAPOR_KIMLIGI.has(m.target.tab)) RAPOR_KIMLIGI.set(m.target.tab, m.id);
}

export interface MuhasebeDurumu {
  muhasebeTab: string;
  /** Yalnız iç sekme kimliklerinde dolu; rapor kimliklerinde `undefined` (kenar menü de iç sekmeye dokunmaz). */
  muhasebeAccountingTab?: string;
}

/** Menü kimliği → durum (kenar menünün tıklama davranışıyla aynı). Tanınmayan kimlik (ayrı üst sekmeler dâhil) → `null`. */
export function muhasebeDurumunuKimliktenBul(kimlik: string): MuhasebeDurumu | null {
  const m = MUHASEBE_MENU.find(o => o.id === kimlik);
  if (!m || m.target.kind === 'app') return null;
  return m.target.kind === 'accounting'
    ? { muhasebeTab: 'genel', muhasebeAccountingTab: m.target.tab }
    : { muhasebeTab: m.target.tab };
}

/** Durum çifti → menü kimliği; menüde karşılığı olmayan durumda (`kasa`, `sabit-kiymet`, `maliyet`, listede olmayan iç sekme) ''. */
export function muhasebeKimliginiDurumdanBul(muhasebeTab: string, muhasebeAccountingTab: string): string {
  return (muhasebeTab === 'genel' ? ICSEKME_KIMLIGI.get(muhasebeAccountingTab) : RAPOR_KIMLIGI.get(muhasebeTab)) ?? '';
}
