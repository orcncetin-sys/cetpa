/**
 * sozlesme.yazan.rota.testDuzenegi.ts — ROTA İÇİNDE kurulan üç yazan gövdenin örnekleri ve defteri (YY-2.2b dilim 2, şartname K1 / K3 / K4; 13.12.2026).
 * Yöntemler: `EArsivIptalV2`, `GelenFaturalarKabulV2`, `GelenFaturalarRedV2`. TEST-ONLY: uygulama kodu bunu içe aktarmaz.
 *
 * Kurucu işlev yoktur: gövde `mikroRoutes.ts` içindeki işleyicide elle kurulur. Bu yüzden gövde yalnız rota üzerinden yakalanabilir.
 * Rota kapıları sahtedir (`duzenekKur`); kapı iddiası yoktur. Ön koşullar (kendi kiracısına ait belge) sahte `adminDb`de kurulur.
 *
 * Dilim 1'in karşılaştırıcısı (`sozlesme.yazan.testDuzenegi.ts`) aynen kullanılır; mevcut dosyalara dokunulmaz. Defter AYRI dizidir (`ROTA_ICI_SAPMALARI`):
 * bu üç yöntemin zarf farkı (`:zarf`) okuyanların defterinde (`BILINEN_SAPMALAR`) zaten durur; burada yalnız alan düzeyi satırları vardır.
 *
 * ZAMANA BAĞLI ALAN: `IptalTarihi` — tarih verilmediğinde çağrı anı (düzenekte `ALTIN_AN`, İstanbul günü). Başka rastgele ya da zamana bağlı alan yoktur.
 */
import type { DefterSatiri } from './sozlesme.testDuzenegi.js';

export interface RotaSenaryo {
  /** `normal-*` ya da `kusur-*` (kayıtta `rota/` önekiyle durur). */
  ad: string;
  /** Rota yolu (POST). */
  uc: string;
  govde: Record<string, unknown>;
  /** `mikroPost`a giden yöntem (tek çağrı). */
  yontem: 'EArsivIptalV2' | 'GelenFaturalarKabulV2' | 'GelenFaturalarRedV2';
  /** Rotanın doğruladığı ön koşul: sahte `adminDb`de bu koleksiyonda, bu kimlikle, kendi kiracısına ait belge. */
  belge?: { koleksiyon: 'eBelgeler' | 'mikroFaturalar'; id: string };
  /** Başarılı yanıttan sonra sahte `adminDb`ye düşmesi beklenen onay alanları (ön koşulun gerçekten koştuğunu gösterir). */
  yazilanAlanlar?: Record<string, unknown>;
}

export const ZAMANA_BAGLI_ROTA_ALANLARI: readonly string[] = [
  'normal-earsiv-iptal-tarihsiz-*: EArsiv.IptalTarihi (tarih verilmediğinde çağrı anı; düzenekte ALTIN_AN, İstanbul günü)',
  'kusur-earsiv-iptal-tarih-iso-disi: EArsiv.IptalTarihi (ISO dışı tarih yok sayılır, çağrı anı yazılır)',
];

const UC = {
  iptal: '/api/mikro/ebelge/earsiv-iptal',
  kabul: '/api/mikro/gelen-fatura/kabul',
  ret: '/api/mikro/gelen-fatura/ret',
} as const;

/** Uydurma, biçimi geçerli kimlik (36 karakter: onaltılık ve tire). */
const UUID_A = '00000000-0000-4000-8000-00000000000a';
const UUID_B = '00000000-0000-4000-8000-00000000000b';
const IPTAL_EBELGESI = { koleksiyon: 'eBelgeler', id: UUID_A } as const;
const ORN_FATURA = { koleksiyon: 'mikroFaturalar', id: 'ORN-FAT-1' } as const;

export const ROTA_SENARYOLARI: readonly RotaSenaryo[] = [
  // e-Arşiv iptali: tarih (verilmiş / verilmemiş) × silme isteği (var / yok).
  {
    ad: 'normal-earsiv-iptal-tarihli-silmeli', uc: UC.iptal, yontem: 'EArsivIptalV2', belge: IPTAL_EBELGESI,
    govde: { uuid: UUID_A, iptalAciklamasi: 'Örnek iptal açıklaması', iptalTarihi: '2026-07-10', faturaSilinsin: true },
  },
  {
    ad: 'normal-earsiv-iptal-tarihli-silmesiz', uc: UC.iptal, yontem: 'EArsivIptalV2', belge: IPTAL_EBELGESI,
    govde: { uuid: UUID_A, iptalAciklamasi: 'Örnek iptal açıklaması', iptalTarihi: '2026-07-10' },
  },
  {
    ad: 'normal-earsiv-iptal-tarihsiz-silmeli', uc: UC.iptal, yontem: 'EArsivIptalV2', belge: IPTAL_EBELGESI,
    govde: { uuid: UUID_A, iptalAciklamasi: 'Örnek iptal açıklaması', faturaSilinsin: true },
  },
  {
    ad: 'normal-earsiv-iptal-tarihsiz-silmesiz', uc: UC.iptal, yontem: 'EArsivIptalV2', belge: IPTAL_EBELGESI,
    govde: { uuid: UUID_A, iptalAciklamasi: 'Örnek iptal açıklaması' },
  },
  // Bugünkü davranış: yalnız mantıksal `true` silme isteği sayılır; ISO dışı tarih yok sayılır.
  {
    ad: 'kusur-earsiv-iptal-silme-istegi-metin', uc: UC.iptal, yontem: 'EArsivIptalV2', belge: IPTAL_EBELGESI,
    govde: { uuid: UUID_A, iptalAciklamasi: 'Örnek iptal açıklaması', iptalTarihi: '2026-07-10', faturaSilinsin: 'true' },
  },
  {
    ad: 'kusur-earsiv-iptal-tarih-iso-disi', uc: UC.iptal, yontem: 'EArsivIptalV2', belge: IPTAL_EBELGESI,
    govde: { uuid: UUID_B, iptalAciklamasi: 'Örnek iptal açıklaması', iptalTarihi: '10.07.2026' },
  },
  // Gelen fatura kabulü (zarf DIŞINDA gider) ve reddi (açıklamalı / açıklamasız).
  {
    ad: 'normal-kabul', uc: UC.kabul, yontem: 'GelenFaturalarKabulV2', belge: ORN_FATURA,
    govde: { faturaGuid: 'ORN-GUID-1', firebaseId: ORN_FATURA.id },
    yazilanAlanlar: { companyId: 'A', gibDurumu: 'kabul' },
  },
  {
    ad: 'normal-ret-aciklamali', uc: UC.ret, yontem: 'GelenFaturalarRedV2', belge: ORN_FATURA,
    govde: { faturaGuid: 'ORN-GUID-2', aciklama: 'Örnek ret açıklaması', firebaseId: ORN_FATURA.id },
    yazilanAlanlar: { companyId: 'A', gibDurumu: 'ret', gibRetAciklama: 'Örnek ret açıklaması' },
  },
  {
    ad: 'normal-ret-aciklamasiz', uc: UC.ret, yontem: 'GelenFaturalarRedV2', belge: ORN_FATURA,
    govde: { faturaGuid: 'ORN-GUID-3', firebaseId: ORN_FATURA.id },
    yazilanAlanlar: { companyId: 'A', gibDurumu: 'ret', gibRetAciklama: null },
  },
];

// ── DEFTER (rota içi üç gövdenin belgeyle alan düzeyindeki ayrışmaları; çözüm (c) adımında) ─────────────────────────────────────────
// Zarf satırları (`GelenFaturalarKabulV2:zarf`, `GelenFaturalarRedV2:zarf`) `BILINEN_SAPMALAR`dadır; burada TEKRAR EDİLMEZ.
const satir = (id: string, not: string): DefterSatiri => ({ id, not, sahip: 'Orçun', karar: 'bekliyor' });

export const ROTA_ICI_SAPMALARI: readonly DefterSatiri[] = [
  satir("GelenFaturalarKabulV2:alan:FaturaGuid", "belgede yok; karar bekliyor (rota içi gövde)"),
  satir("GelenFaturalarRedV2:alan:FaturaGuid", "belgede yok; karar bekliyor (rota içi gövde)"),
  satir("GelenFaturalarRedV2:alan:Aciklama", "belgede yok; karar bekliyor (rota içi gövde)"),
];
