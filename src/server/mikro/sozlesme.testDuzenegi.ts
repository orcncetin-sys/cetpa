/**
 * sozlesme.testDuzenegi.ts — Mikro SÖZLEŞME denetiminin SAF işlevleri ve BİLİNEN SAPMA DEFTERİ (YY-2.2a, şartname K3; 12.12.2026).
 * TEST-ONLY: uygulama kodu bunu içe aktarmaz (`*.testDuzenegi.ts` kaynak taramalarının dışındadır). Ağa çıkmaz, dosya okumaz.
 *
 * İKİ İŞLEV:
 *  - `tabloHatalari(tablo, ozet)`      : tablo ↔ belge TUTARLILIĞI (madde 1): «belge: var» yöntem özette yok / «belge: yok» yöntem özette var /
 *                                       belgesizde boş kanıt. Bunlar SAPMA değil, tablonun YANLIŞIDIR → test kırmızı.
 *  - `hesaplananSapmalar(tablo, ozet, istemciGovdeleri)`: kodun belgeden AYRIŞTIĞI yerler (madde 2, 3, 4): zarf, HTTP yöntemi, alan.
 *    Belgesiz yöntem her zaman `belgede-yok` sapmasıdır (madde 1'in gereği).
 *  - `defterFarki(hesaplanan, defter)`  : hesaplanan sapma kümesi ↔ `BILINEN_SAPMALAR` (madde 5). `eksik` (defterde olmayan sapma),
 *                                       `bayat` (artık geçerli olmayan defter satırı) ve `yinelenen` BOŞ olmalı.
 *
 * `istemciGovdeleri`: yöntem adı → tipli işlevlerin temsilî girdiyle `mikroPost`a verdiği GÖVDELER (Mikro bağlamı olmadan, tablonun
 * `zarf` yerine konacak alanlar). Bu adımda (K3'ün 4. maddesi sonraki parça) boş verilir; imza o maddeyi sonradan alacak biçimdedir.
 *
 * Alan denetimi kuralları (K3.4): her yaprak ve ara düğüm YOLU (`EBelge.EFaturaTipi`; dizi öğesi `[]`) belgede AYNI yerde ve AYNI türde
 * aranır. Karşılaştırma harf duyarlı ve kırpmasızdır; nesne ↔ dizi farkı sapmadır; yalnız büyük / küçük harf farkı ayrı tür
 * (`alan-buyuk-kucuk`) bildirilir. Belgesiz yöntemde alan denetimi ATLANIR (belgede karşılaştırılacak şey yok). `Mikro` anahtarı ve
 * bağlam alanları belge `ici` / `dis` haritalarında bulunmaz → gövdede çıkarsa `alan` sapması olur.
 * Sözleşmenin DIŞINDA (bilerek): `CalismaYili` türü (belgede bir yerde metin, başka yerde sayı), bağlamın ek alanları
 * (`Alias`, `FirmaNo`, `SubeNo`), `required`, V3 sürümleri.
 */
import type { BelgeOzeti, YontemOzeti } from './belge/ozetUret.js';
import type { YontemKaydi } from './yontemler.js';

export type SapmaTuru = 'belgede-yok' | 'zarf' | 'http' | 'alan' | 'alan-buyuk-kucuk';
export const SAPMA_TURLERI: readonly SapmaTuru[] = ['belgede-yok', 'zarf', 'http', 'alan', 'alan-buyuk-kucuk'];

export interface Sapma {
  /** `yontem:tur` ya da `yontem:tur:alanYolu` */
  id: string;
  yontem: string;
  tur: SapmaTuru;
  alanYolu?: string;
  ayrinti: string;
}
export interface DefterSatiri {
  id: string;
  /** Ne olduğu ve neden bilindiği. */
  not: string;
  /** Kararı kim verecek. */
  sahip: string;
  karar: 'bekliyor' | 'kabul';
}
export interface IstemciGovdesi {
  /** Hangi tipli işlev / temsilî girdi (hata iletisinde görünür). */
  etiket: string;
  govde: unknown;
}
export type YontemTablosu = ReadonlyMap<string, YontemKaydi>;

export const sapmaKimligi = (yontem: string, tur: SapmaTuru, alanYolu?: string): string =>
  alanYolu === undefined ? `${yontem}:${tur}` : `${yontem}:${tur}:${alanYolu}`;

const ozetteAra = (ozet: BelgeOzeti): Map<string, YontemOzeti> => new Map(ozet.yontemler.map(y => [y.ad, y]));

/** Tablo ↔ belge tutarlılığı (K3.1). Boş dizi = tutarlı. */
export function tabloHatalari(tablo: YontemTablosu, ozet: BelgeOzeti): string[] {
  const ozette = ozetteAra(ozet);
  const hatalar: string[] = [];
  for (const [ad, k] of tablo) {
    if (k.belge === 'var') {
      if (!ozette.has(ad)) hatalar.push(`${ad}: tabloda «belge: var» ama özette yok`);
      if (k.kanit !== undefined) hatalar.push(`${ad}: «belge: var» iken kanıt notu olmamalı`);
    } else {
      if (ozette.has(ad)) hatalar.push(`${ad}: tabloda «belge: yok» ama özette var`);
      if (!k.kanit) hatalar.push(`${ad}: belgesiz yöntemde kanıt notu yok`);
      else if (k.kanit.kaynak.trim() === '') hatalar.push(`${ad}: kanit.kaynak boş`);
      else if (k.kanit.tur === 'canli-olcum' && !/^\d{4}-\d{2}-\d{2}$/.test(k.kanit.tarih)) hatalar.push(`${ad}: canlı ölçüm kanıtında tarih yok`);
    }
  }
  return hatalar;
}

/** Belgenin zarf yeri: `icinde` / `disinda`; belirlenemiyorsa (alansız, `Mikro` belirsiz ya da iki yerde de alan var) `null`. */
export function belgeZarfi(y: YontemOzeti): 'icinde' | 'disinda' | null {
  if (y.zarfBelirsiz) return null;
  const ici = Object.keys(y.ici).length > 0;
  const dis = Object.keys(y.dis).length > 0;
  if (ici && !dis) return 'icinde';
  if (dis && !ici) return 'disinda';
  return null;
}

/** Yalnız ASCII büyük harfleri küçültür: `toLowerCase()` Türkçe çalışma ortamında `İ` / `I` ile yanıltmasın. */
const asciiKucuk = (s: string): string => s.replace(/[A-Z]/g, c => String.fromCharCode(c.charCodeAt(0) + 32));

/** Gövdedeki her düğümün yolu → türler (aynı yol dizide birden çok öğeden gelebilir). Tür adları özetle AYNI: object / array / string / integer / number. */
export function govdeYollari(govde: unknown): Map<string, Set<string>> {
  const yollar = new Map<string, Set<string>>();
  const yaz = (yol: string, tip: string): void => {
    const kume = yollar.get(yol);
    if (kume) kume.add(tip); else yollar.set(yol, new Set([tip]));
  };
  const gez = (yol: string, deger: unknown): void => {
    if (deger === undefined || typeof deger === 'function') return; // JSON.stringify bu alanı hiç yazmaz
    if (Array.isArray(deger)) {
      if (yol !== '') yaz(yol, 'array');
      for (const oge of deger) gez(`${yol}[]`, oge === undefined ? null : oge);
    } else if (deger !== null && typeof deger === 'object') {
      if (yol !== '') yaz(yol, 'object');
      for (const [ad, v] of Object.entries(deger)) gez(yol === '' ? ad : `${yol}.${ad}`, v);
    } else {
      yaz(yol, deger === null ? 'null' : typeof deger === 'number' ? (Number.isInteger(deger) ? 'integer' : 'number') : typeof deger);
    }
  };
  gez('', govde);
  return yollar;
}

/** Gövde türü belge türüne uyar mı? Tam sayı değerli sayı, belgede `number` olan alana da girer; tersi (ondalık → `integer`) girmez. */
const turUyar = (govdeTuru: string, belgeTuru: string): boolean =>
  govdeTuru === belgeTuru || (govdeTuru === 'integer' && belgeTuru === 'number');

/** Alan karşılaştırması yapılacak belge haritası: tablonun zarf yeri; belgeyle zarf AYRIŞIYORSA (ayrı sapma) belgenin yeri; `farketmez` → ikisi. */
function belgeAlanlari(kayit: YontemKaydi, y: YontemOzeti): Record<string, string> {
  const yer = kayit.zarf === 'farketmez' ? null : (belgeZarfi(y) ?? kayit.zarf);
  if (yer === 'icinde') return y.ici;
  if (yer === 'disinda') return y.dis;
  return { ...y.dis, ...y.ici };
}

export function hesaplananSapmalar(
  tablo: YontemTablosu,
  ozet: BelgeOzeti,
  istemciGovdeleri: ReadonlyMap<string, readonly IstemciGovdesi[]>,
): Sapma[] {
  const ozette = ozetteAra(ozet);
  const sonuc = new Map<string, Sapma>();
  const ekle = (yontem: string, tur: SapmaTuru, ayrinti: string, alanYolu?: string): void => {
    const id = sapmaKimligi(yontem, tur, alanYolu);
    if (!sonuc.has(id)) sonuc.set(id, { id, yontem, tur, alanYolu, ayrinti });
  };
  for (const [ad, kayit] of tablo) {
    const y = ozette.get(ad);
    if (kayit.belge === 'yok' || !y) {
      if (kayit.belge === 'yok') ekle(ad, 'belgede-yok', `belgede yok; kanıt: ${kayit.kanit?.tur ?? 'yok'}`);
      continue; // belgesizde zarf / http / alan karşılaştırılacak şey yok (tablo tutarsızlığı `tabloHatalari`nda)
    }
    if (y.http !== 'post') ekle(ad, 'http', `kod POST gönderir; belge '${y.http}' diyor`);
    const belgedeki = belgeZarfi(y);
    if (kayit.zarf !== 'farketmez' && belgedeki !== null && belgedeki !== kayit.zarf) {
      ekle(ad, 'zarf', `kod parametreleri Mikro ${kayit.zarf === 'icinde' ? 'İÇİNDE' : 'DIŞINDA'} gönderir; belge ${belgedeki === 'icinde' ? 'İÇİNDE' : 'DIŞINDA'} diyor`);
    }
    const govdeler = istemciGovdeleri.get(ad) ?? [];
    if (govdeler.length === 0) continue;
    const alanlar = belgeAlanlari(kayit, y);
    const kucukHarita = new Map(Object.keys(alanlar).map(k => [asciiKucuk(k), k]));
    for (const { etiket, govde } of govdeler) {
      for (const [yol, turler] of govdeYollari(govde)) {
        const belgeTuru = alanlar[yol];
        if (belgeTuru === undefined) {
          const benzer = kucukHarita.get(asciiKucuk(yol));
          if (benzer !== undefined) ekle(ad, 'alan-buyuk-kucuk', `${etiket}: '${yol}' belgede '${benzer}' yazılı`, yol);
          else ekle(ad, 'alan', `${etiket}: '${yol}' belgede yok`, yol);
        } else if (![...turler].every(t => turUyar(t, belgeTuru))) {
          ekle(ad, 'alan', `${etiket}: '${yol}' türü ${[...turler].join('/')}; belge ${belgeTuru} diyor`, yol);
        }
      }
    }
  }
  return [...sonuc.values()];
}

export function defterFarki(hesaplanan: readonly Sapma[], defter: readonly DefterSatiri[]): { eksik: string[]; bayat: string[]; yinelenen: string[] } {
  const defterKimlikleri = defter.map(d => d.id);
  const hesapKimlikleri = new Set(hesaplanan.map(s => s.id));
  const defterKumesi = new Set(defterKimlikleri);
  const yinelenen = [...new Set(defterKimlikleri.filter((id, i) => defterKimlikleri.indexOf(id) !== i))];
  return {
    eksik: [...hesapKimlikleri].filter(id => !defterKumesi.has(id)),
    bayat: [...defterKumesi].filter(id => !hesapKimlikleri.has(id)),
    yinelenen,
  };
}

// ── BİLİNEN SAPMA DEFTERİ ────────────────────────────────────────────────────────────────────────────────────────────────────
// 14 satır: 2 zarf + 1 http + 11 belgede-yok. Okuyanlarda ALAN sapması çıkarsa deftere EKLENMEZ: iş durur, şartname güncellenir.
// `karar: 'bekliyor'` = çözüm (c) adımında Orçun'un ve gerekirse Mikro desteğinin kararıyla; bu adımda bayt DEĞİŞMEZ.
const BELGESIZ_NOTU = 'Belgede yolu yok; kodda kullanılıyor. Canlıda çalıştığına dair elde kanıt yok (yöntem tablosundaki kanıt notu); (c) adımında Mikro desteğe sorulur.';
const belgesiz = (yontem: string, not: string = BELGESIZ_NOTU): DefterSatiri => ({ id: sapmaKimligi(yontem, 'belgede-yok'), not, sahip: 'Orçun', karar: 'bekliyor' });

export const BILINEN_SAPMALAR: readonly DefterSatiri[] = [
  { id: sapmaKimligi('GelenFaturalarKabulV2', 'zarf'), not: 'Belge parametreleri Mikro İÇİNDE (EBelge[]) ister; kod DIŞINDA gönderir (şartname S2: Mikro hangi kimliği ve biçimi bekliyor?).', sahip: 'Orçun', karar: 'bekliyor' },
  { id: sapmaKimligi('GelenFaturalarRedV2', 'zarf'), not: 'Belge parametreleri Mikro İÇİNDE (EBelge[]) ister; kod DIŞINDA gönderir (şartname S2).', sahip: 'Orçun', karar: 'bekliyor' },
  { id: sapmaKimligi('HealthCheck', 'http'), not: 'Belge GET (gövdesiz) der; kod POST gönderir (şartname S4: bugün çalışıyor mu, yoksa hep yedek yoklamaya mı düşüyor?). GET\'e çevirme bu adımın dışında.', sahip: 'Orçun', karar: 'bekliyor' },
  belgesiz('GenelAmacliMaliyetListesiV2', 'Belgede yolu yok; kodda stok miktarının kaynağı. Canlı ölçüm var: 2026-07-30, SonTarih=bugün → yanıt veriyor (yöntem tablosundaki kanıt).'),
  belgesiz('ZiyaretKaydetV2'),
  belgesiz('ServisIsEmriKaydetV2'),
  belgesiz('ServisFormuKaydetV2'),
  belgesiz('ServisMalzemePlanKaydetV2'),
  belgesiz('ServisRotaPlanKaydetV2'),
  belgesiz('BakimHareketleriKaydetV2'),
  belgesiz('BakimSarfiyatlariKaydetV2'),
  belgesiz('BakimSozlesmeKaydetV2'),
  belgesiz('BakimTalepKaydetV2'),
  belgesiz('PersonelIzinTalepKaydetV2'),
];
