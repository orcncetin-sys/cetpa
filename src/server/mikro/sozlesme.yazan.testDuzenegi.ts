/**
 * sozlesme.yazan.testDuzenegi.ts — YAZAN Mikro yöntemlerinin ALAN SÖZLEŞMESİ düzeneği (YY-2.2b, şartname K2 / K4 / K5; 13.12.2026).
 * TEST-ONLY: uygulama kodu bunu içe aktarmaz. Ağa çıkmaz, dosya okumaz, `vitest` içe aktarmaz (saf işlevler; mutasyonlu girdiyle sınanır).
 *
 * Okuyanların düzeneğine (`sozlesme.testDuzenegi.ts`) DOKUNULMAZ; oradan yalnız `govdeYollari`, `belgeZarfi` ve `DefterSatiri` içe aktarılır.
 * Okuyanlardan farkı: dört sapma türü (`alan`, `alan-buyuk-kucuk`, `tur`, `null`), tam sayı ile ondalık aynı tür ailesi, `null` ve
 * mantıksal değer kuralları, kökte `Mikro` / bağlam adı için SERT hata (deftere yazılamaz).
 *
 * KURALLAR (şartname K2):
 *  - Kodun gönderdiği ama belgede olmayan yol → `alan`; yalnız büyük / küçük harf farkı → `alan-buyuk-kucuk`. Kırpma YAPILMAZ.
 *  - Tür ailesi: `integer` ve `number` tek aile. Aile farkı (metin ↔ sayı, nesne ↔ dizi, mantıksal ↔ her şey) → `tur`. Belgede `integer`
 *    olan yola ondalık değer gitmesi KIRMIZI DEĞİL: `ondalikIntegerBilgisi` listesine düşer. Belge türü `belirsiz` ise tür karşılaştırılmaz.
 *  - `null` (dizi öğesi `null` / `undefined` dâhil): yol belgede VARSA yalnız `null` sapması (aynı yolda dolu değer veren başka örneklerin
 *    türü ayrıca denetlenir); yol belgede YOKSA yalnız `alan`. Sonlu olmayan sayı gövdede sert hatadır.
 *  - Gövdenin kökünde `Mikro` ya da bağlam adı (`BAGLAM_ADLARI`) sert hatadır: deftere yazılamaz.
 *  - Belgede olup hiçbir örnekte gönderilmeyen alanlar `gonderilmeyenAlanlar` ile listelenir (yalnız rapor; hiçbir test sayısını sabitlemez).
 *  - Belgesiz yöntemde alan karşılaştırması YAPILMAZ (karşılaştırılacak belge yok); sert hata denetimi ise her yöntemde koşar.
 */
import type { BelgeOzeti, YontemOzeti } from './belge/ozetUret.js';
import { BAGLAM_ADLARI } from './belge/ozetUret.js';
import type { YontemKaydi } from './yontemler.js';
import { belgeZarfi, govdeYollari, type DefterSatiri } from './sozlesme.testDuzenegi.js';

export type YazanSapmaTuru = 'alan' | 'alan-buyuk-kucuk' | 'tur' | 'null';
export const YAZAN_SAPMA_TURLERI: readonly YazanSapmaTuru[] = ['alan', 'alan-buyuk-kucuk', 'tur', 'null'];

export interface YazanSapma {
  /** `yontem:tur:alanYolu` */
  id: string;
  yontem: string;
  tur: YazanSapmaTuru;
  alanYolu: string;
  ayrinti: string;
}
export interface YazanGovdesi {
  /** Senaryo adı (hata iletisinde görünür). */
  etiket: string;
  /** `mikroPost`a verilen gövde (bağlam eklenmeden önce). */
  govde: unknown;
}
export interface OndalikBilgisi { yontem: string; alanYolu: string; etiket: string }
export interface YazanSonuc {
  sapmalar: YazanSapma[];
  ondalikIntegerBilgisi: OndalikBilgisi[];
  /** Deftere yazılamayan hatalar: kökte `Mikro` / bağlam adı, sonlu olmayan sayı. */
  sertHatalar: string[];
}

export const yazanSapmaKimligi = (yontem: string, tur: YazanSapmaTuru, alanYolu: string): string => `${yontem}:${tur}:${alanYolu}`;

/** Yalnız ASCII büyük harfleri küçültür (`toLowerCase()` Türkçe ortamda `İ` / `I` ile yanıltmasın). */
const asciiKucuk = (s: string): string => s.replace(/[A-Z]/g, c => String.fromCharCode(c.charCodeAt(0) + 32));

/** Tür ailesi: tam sayı ile ondalık aynı aile; `null` bu karşılaştırmaya girmez. */
const aile = (tur: string): string => (tur === 'integer' || tur === 'number' ? 'sayi' : tur);
const turUyar = (govdeTuru: string, belgeTuru: string): boolean => belgeTuru === 'belirsiz' || aile(govdeTuru) === aile(belgeTuru);

/** Alan karşılaştırması yapılacak belge haritası (okuyanlarla aynı kural: belgenin kendi zarf yeri; belirsizse tablonun yeri). */
function belgeAlanlari(kayit: YontemKaydi, y: YontemOzeti): Record<string, string> {
  const yer = kayit.zarf === 'farketmez' ? null : (belgeZarfi(y) ?? kayit.zarf);
  if (yer === 'icinde') return y.ici;
  if (yer === 'disinda') return y.dis;
  return { ...y.dis, ...y.ici };
}

/** Gövdedeki sonlu olmayan sayıların yolları (JSON'a `null` olarak yazılacağı için YAKALAMA anında, ham nesnede aranır). */
export function sonluOlmayanSayilar(govde: unknown): string[] {
  const bulunan: string[] = [];
  const gez = (yol: string, deger: unknown): void => {
    if (typeof deger === 'number') { if (!Number.isFinite(deger)) bulunan.push(yol === '' ? '(kök)' : yol); return; }
    if (Array.isArray(deger)) { for (const oge of deger) gez(`${yol}[]`, oge); return; }
    if (deger !== null && typeof deger === 'object') for (const [ad, v] of Object.entries(deger)) gez(yol === '' ? ad : `${yol}.${ad}`, v);
  };
  gez('', govde);
  return bulunan;
}

/** `undefined` değerli alanların yolları: `JSON.stringify` bunları sessizce düşürür, kayıt bunu göremez. */
export function undefinedYollari(govde: unknown): string[] {
  const bulunan: string[] = [];
  const gez = (yol: string, deger: unknown): void => {
    if (deger === undefined) { bulunan.push(yol === '' ? '(kök)' : yol); return; }
    if (Array.isArray(deger)) { for (const oge of deger) gez(`${yol}[]`, oge); return; }
    if (deger !== null && typeof deger === 'object') for (const [ad, v] of Object.entries(deger)) gez(yol === '' ? ad : `${yol}.${ad}`, v);
  };
  gez('', govde);
  return bulunan;
}

/** Kökte `Mikro` ya da bağlam adı + sonlu olmayan sayı. Her yöntemde ve her gövdede koşar (belgeli ya da belgesiz). */
export function sertHatalar(yontem: string, govdeler: readonly YazanGovdesi[]): string[] {
  const hatalar: string[] = [];
  for (const { etiket, govde } of govdeler) {
    if (govde !== null && typeof govde === 'object' && !Array.isArray(govde)) {
      for (const kok of Object.keys(govde)) {
        if (kok === 'Mikro' || BAGLAM_ADLARI.includes(kok)) hatalar.push(`${yontem} / ${etiket}: gövdenin kökünde '${kok}' var (bağlamı mikroPost ekler)`);
      }
    }
    for (const yol of sonluOlmayanSayilar(govde)) hatalar.push(`${yontem} / ${etiket}: '${yol}' sonlu bir sayı değil`);
  }
  return hatalar;
}

/** Yazan yöntemlerin gövdelerini belgeyle karşılaştırır (K2). Belgesiz ve okuyan yöntemler alan karşılaştırmasından muaftır. */
export function yazanSapmalari(
  tablo: ReadonlyMap<string, YontemKaydi>,
  ozet: BelgeOzeti,
  govdeler: ReadonlyMap<string, readonly YazanGovdesi[]>,
): YazanSonuc {
  const ozette = new Map(ozet.yontemler.map(y => [y.ad, y]));
  const sonuc = new Map<string, YazanSapma>();
  const bilgi = new Map<string, OndalikBilgisi>();
  const hatalar: string[] = [];
  for (const [yontem, liste] of govdeler) hatalar.push(...sertHatalar(yontem, liste));

  const ekle = (yontem: string, tur: YazanSapmaTuru, alanYolu: string, ayrinti: string): void => {
    const id = yazanSapmaKimligi(yontem, tur, alanYolu);
    if (!sonuc.has(id)) sonuc.set(id, { id, yontem, tur, alanYolu, ayrinti });
  };

  for (const [yontem, liste] of govdeler) {
    const kayit = tablo.get(yontem);
    const y = ozette.get(yontem);
    if (!kayit || kayit.tur !== 'yazan' || kayit.belge !== 'var' || !y) continue;
    const alanlar = belgeAlanlari(kayit, y);
    const kucukHarita = new Map(Object.keys(alanlar).map(k => [asciiKucuk(k), k]));
    for (const { etiket, govde } of liste) {
      for (const [yol, turler] of govdeYollari(govde)) {
        const belgeTuru = alanlar[yol];
        if (belgeTuru === undefined) {
          const benzer = kucukHarita.get(asciiKucuk(yol));
          if (benzer !== undefined) ekle(yontem, 'alan-buyuk-kucuk', yol, `${etiket}: '${yol}' belgede '${benzer}' yazılı`);
          else ekle(yontem, 'alan', yol, `${etiket}: '${yol}' belgede yok`);
          continue;
        }
        const dolu = [...turler].filter(t => t !== 'null');
        if (turler.has('null')) ekle(yontem, 'null', yol, `${etiket}: '${yol}' değeri null`);
        if (dolu.some(t => !turUyar(t, belgeTuru))) {
          ekle(yontem, 'tur', yol, `${etiket}: '${yol}' türü ${dolu.join('/')}; belge ${belgeTuru}`);
        }
        if (belgeTuru === 'integer' && dolu.includes('number')) {
          const anahtar = `${yontem}:${yol}`;
          if (!bilgi.has(anahtar)) bilgi.set(anahtar, { yontem, alanYolu: yol, etiket });
        }
      }
    }
  }
  return { sapmalar: [...sonuc.values()], ondalikIntegerBilgisi: [...bilgi.values()], sertHatalar: hatalar };
}

/** Belgede olup verilen gövdelerin hiçbirinde bulunmayan alan yolları (yalnız rapor; sayısı hiçbir testte sabitlenmez). */
export function gonderilmeyenAlanlar(kayit: YontemKaydi, y: YontemOzeti, govdeler: readonly YazanGovdesi[]): string[] {
  const gonderilen = new Set<string>();
  for (const { govde } of govdeler) for (const yol of govdeYollari(govde).keys()) gonderilen.add(yol);
  return Object.keys(belgeAlanlari(kayit, y)).filter(yol => !gonderilen.has(yol));
}

/** Hesaplanan sapma kümesi ↔ defter. `eksik` (defterde olmayan), `bayat` (artık hesaplanmayan) ve `yinelenen` BOŞ olmalı. */
export function yazanDefterFarki(hesaplanan: readonly { id: string }[], defter: readonly DefterSatiri[]): { eksik: string[]; bayat: string[]; yinelenen: string[] } {
  const defterKimlikleri = defter.map(d => d.id);
  const hesapKimlikleri = new Set(hesaplanan.map(s => s.id));
  const defterKumesi = new Set(defterKimlikleri);
  return {
    eksik: [...hesapKimlikleri].filter(id => !defterKumesi.has(id)),
    bayat: [...defterKumesi].filter(id => !hesapKimlikleri.has(id)),
    yinelenen: [...new Set(defterKimlikleri.filter((id, i) => defterKimlikleri.indexOf(id) !== i))],
  };
}

/** Defter satırı geçerliliği: kimlik biçimi, tür, boş olmayan not ve sahip; kökü `Mikro` / bağlam adı olan satır REDDEDİLİR (deftere girmez). */
export function yazanDefterHatalari(defter: readonly DefterSatiri[], yontemler: ReadonlySet<string>): string[] {
  const hatalar: string[] = [];
  for (const d of defter) {
    const [yontem, tur, ...yol] = d.id.split(':');
    const alanYolu = yol.join(':');
    if (!yontemler.has(yontem)) hatalar.push(`${d.id}: yöntem tabloda yok`);
    if (!(YAZAN_SAPMA_TURLERI as readonly string[]).includes(tur)) hatalar.push(`${d.id}: bilinmeyen sapma türü`);
    if (alanYolu === '') hatalar.push(`${d.id}: alan yolu yok`);
    const kok = alanYolu.split(/[.[]/)[0];
    if (kok === 'Mikro' || BAGLAM_ADLARI.includes(kok)) hatalar.push(`${d.id}: kök '${kok}' deftere yazılamaz`);
    if (d.not.trim() === '') hatalar.push(`${d.id}: not boş`);
    if (d.sahip.trim() === '') hatalar.push(`${d.id}: sahip boş`);
    if (d.karar !== 'bekliyor' && d.karar !== 'kabul') hatalar.push(`${d.id}: karar geçersiz`);
  }
  return hatalar;
}

/**
 * Kayıt karşılaştırıcısı (saf): beklenen gövde (kayıttan) ile üretilen gövdeyi JSON METNİ olarak karşılaştırır; anahtar sırası dâhil.
 * Boş dizi = aynı. `altinDogrula` aynı karşılaştırmayı `expect` içinde yapar ve mutasyonla sınanamaz; bu işlev aynı kuralın saf karşılığıdır.
 * `undefined` olmuş alan JSON'da hiç yazılmadığı için kayıttaki alanla karşılaştırıldığında fark olarak görünür.
 */
export function kayitFarki(beklenen: unknown, uretilen: unknown): string[] {
  const b = JSON.stringify(beklenen);
  const u = JSON.stringify(uretilen);
  if (b === u) return [];
  const farklar: string[] = [];
  const beklenenYollar = [...govdeYollari(beklenen).keys()];
  const uretilenYollar = [...govdeYollari(uretilen).keys()];
  for (const yol of beklenenYollar) if (!uretilenYollar.includes(yol)) farklar.push(`kayıtta olan '${yol}' üretilmedi`);
  for (const yol of uretilenYollar) if (!beklenenYollar.includes(yol)) farklar.push(`üretilen '${yol}' kayıtta yok`);
  if (farklar.length === 0) {
    if (beklenenYollar.join('|') !== uretilenYollar.join('|')) farklar.push('anahtar sırası farklı');
    else farklar.push('değerler farklı');
  }
  return farklar;
}

// ── Senaryo tipi ─────────────────────────────────────────────────────────────────────────────────────────────────────────────
/** `normal-*`: olağan girdiler. `kusur-*`: bugünkü davranışı olduğu gibi sabitleyen girdiler (tarafsız adlarla). */
export type SenaryoTuru = 'normal' | 'kusur';
export function senaryoTuru(ad: string): SenaryoTuru | null {
  const parca = ad.includes('/') ? ad.slice(ad.indexOf('/') + 1) : ad;
  if (/^normal-[a-z0-9-]+$/.test(parca)) return 'normal';
  if (/^kusur-[a-z0-9-]+$/.test(parca)) return 'kusur';
  return null;
}

// ── DEFTER (yazan gövdelerin belgeyle ayrıştığı yerler; çözüm (c) adımında) ───────────────────────────────────────────────────
// `karar: 'bekliyor'` = çözüm (c) adımında Orçun'un ve gerekirse Mikro desteğinin kararıyla; bu adımda bayt DEĞİŞMEZ.
// Satır eklemek için önce KURU KOŞU: yöntem başına sayılar raporlanır; satırın nedeni `not` alanında tarafsız yazılır.
const satir = (id: string, not: string): DefterSatiri => ({ id, not, sahip: 'Orçun', karar: 'bekliyor' });

export const YAZAN_SAPMALARI: readonly DefterSatiri[] = [
  satir("DekontKaydetV2:alan:evraklar[].satirlar[].cha_belge_no", "belgede yok; karar bekliyor (cariHareketGovdesi)"),
  satir("DekontKaydetV2:alan:evraklar[].satirlar[].cha_kasa_hizkod", "belgede yok; karar bekliyor (cariHareketGovdesi)"),
  satir("DekontKaydetV2:alan:evraklar[].satirlar[].cha_kasa_hizmet", "belgede yok; karar bekliyor (cariHareketGovdesi)"),
  satir("DekontKaydetV2:null:evraklar[].satirlar[].cha_d_kurtar", "değer null gönderiliyor; belgede tür tanımlı; karar bekliyor (cariHareketGovdesi)"),
  satir("DekontKaydetV2:tur:evraklar[].satirlar[].cha_meblag", "gönderilen tür: tam sayı; belgedeki tür: metin; karar bekliyor (cariHareketGovdesi)"),
  satir("FaturaKaydetV2:alan:evraklar[].cha_ebelge_turu", "belgede yok; karar bekliyor (faturaGovdesi)"),
  satir("FaturaKaydetV2:alan:evraklar[].detay[].sth_vergi_pntr", "belgede yok; karar bekliyor (faturaGovdesi)"),
  satir("FaturaKaydetV2:alan:evraklar[].detay[].sth_vergisiz_fl", "belgede yok; karar bekliyor (faturaGovdesi)"),
  satir("IrsaliyeKaydetV2:alan:evraklar[].satirlar[].sth_aciklama", "belgede yok; karar bekliyor (irsaliyeGovdesi)"),
  satir("IrsaliyeKaydetV2:alan:evraklar[].satirlar[].sth_malkbl_sevk_tarihi", "belgede yok; karar bekliyor (irsaliyeGovdesi)"),
  satir("IrsaliyeKaydetV2:alan:evraklar[].satirlar[].sth_subeno", "belgede yok; karar bekliyor (irsaliyeGovdesi)"),
  satir("IrsaliyeKaydetV2:tur:evraklar[].satirlar[].sth_cari_cinsi", "gönderilen tür: tam sayı; belgedeki tür: metin; karar bekliyor (irsaliyeGovdesi)"),
  satir("IrsaliyeKaydetV2:tur:evraklar[].satirlar[].sth_cins", "gönderilen tür: tam sayı; belgedeki tür: metin; karar bekliyor (irsaliyeGovdesi)"),
  satir("IrsaliyeKaydetV2:tur:evraklar[].satirlar[].sth_evraktip", "gönderilen tür: tam sayı; belgedeki tür: metin; karar bekliyor (irsaliyeGovdesi)"),
  satir("IrsaliyeKaydetV2:tur:evraklar[].satirlar[].sth_normal_iade", "gönderilen tür: tam sayı; belgedeki tür: metin; karar bekliyor (irsaliyeGovdesi)"),
  satir("IrsaliyeKaydetV2:tur:evraklar[].satirlar[].sth_tip", "gönderilen tür: tam sayı; belgedeki tür: metin; karar bekliyor (irsaliyeGovdesi)"),
  satir("IrsaliyeKaydetV2:tur:evraklar[].satirlar[].sth_vergisiz_fl", "gönderilen tür: mantıksal; belgedeki tür: tam sayı; karar bekliyor (irsaliyeGovdesi)"),
  satir("MuhasebeFisKaydetV2:alan:evraklar[].evrak_aciklamalari", "belgede yok; karar bekliyor (yevmiyeGovdesi)"),
  satir("MuhasebeFisKaydetV2:alan:evraklar[].evrak_aciklamalari[]", "belgede yok; karar bekliyor (yevmiyeGovdesi)"),
  satir("MuhasebeFisKaydetV2:alan:evraklar[].evrak_aciklamalari[].aciklama", "belgede yok; karar bekliyor (yevmiyeGovdesi)"),
  satir("MuhasebeFisKaydetV2:tur:evraklar[].satirlar[].fis_hesap_kod", "gönderilen tür: metin; belgedeki tür: tam sayı; karar bekliyor (yevmiyeGovdesi)"),
  satir("SiparisKaydetV2:tur:evraklar[].satirlar[].sip_vergisiz_fl", "gönderilen tür: mantıksal; belgedeki tür: tam sayı; karar bekliyor (siparisGovdesi)"),
  satir("TahsilatTediyeKaydetV2:alan:evraklar[].satirlar[].cha_aciklama", "belgede yok; karar bekliyor (tahsilatGovdesi)"),
  satir("TahsilatTediyeKaydetV2:null:evraklar[].satirlar[].cha_d_kurtar", "değer null gönderiliyor; belgede tür tanımlı; karar bekliyor (tahsilatGovdesi)"),
  satir("TahsilatTediyeKaydetV2:tur:evraklar[].satirlar[].cha_meblag", "gönderilen tür: tam sayı; belgedeki tür: metin; karar bekliyor (tahsilatGovdesi)"),
];
