/**
 * donemKarZarar.ts — Gelir/Gider sekmesinin dönem hesabı, saf çekirdek (DB / ağ yok). Şartname kar-zarar v3.1; test: donemKarZarar.test.ts.
 *
 * NEDEN VAR — kullanıcı (30.12.2026): «kar zarar hesabı yanlış, fifo yaptık, aynısını kur, gider de hesaplamamış». Sekmede satılan malın
 * maliyeti yoktu.
 *
 * KAYNAK: Cetpa'nın Mikro aynasındaki stok hareketleri (`sth_*`) ve cari hareketler (`cha_*`). Mikro'ya istek atılmaz, hiçbir yere
 * yazılmaz.
 *
 * ── SATILAN MALIN MALİYETİ (DM1–DM10) ──
 * Satır neti, katman birleştirme ve alış iadesinin düşülmesi stok maliyet dökümüyle ORTAKTIR (`stokMaliyetDokumu.ts`); formül burada
 * kopyalanmaz. Tüketim FIFO'dur: satış EN ESKİ alış katmanından düşer. Bilinmeyen maliyet 0 DEĞİLDİR: o satış «maliyetsiz» sayılır.
 * Dökümden bilerek ayrılan nokta: neti bilinmeyen alış kartı kapatmaz (bilinmeyen katman olur); miktarı ya da günü okunamayan satış /
 * satış iadesi ise kapatır. İrsaliye satırı (evrak tipi 1) sınıflandırılmaz ve kartı kapatır.
 * VARSAYIMLAR (aynada kayıt yok): alış iadesi en yeni alış katmanından düşülür; satış iadesi son maliyetli satışın birimiyle geri girer.
 *
 * ── MİKRO GİDERİ (GD1–GD5) ──
 * Masraf / hizmet alış faturaları (cari hareket, evrak tipi 0 + cinsi 8), KDV hariç. Mal alışı (cinsi 6) ve ödemeler gider değildir.
 * Stok alışıyla aynı evraktaki masraf gidere girmez (maliyeti katmandan gelir; çift sayılmaz). Doğrulanamayan tutar 0 DEĞİLDİR.
 */
import { bilinenSayi, toplaBilinen, type Tutar } from '../../utils/para.js';
import { gunAnahtari } from '../../utils/zaman.js';
import { donemSuzgeci, type GgDonem } from '../../utils/muhasebe/gelirGider.js';
import { faturaAnahtari, netCozumleri, type NetCozumleri } from '../../lib/stokFiyat.js';
import { hareketSinifi, type HareketSinifi } from '../../lib/stokHareketSinifi.js';
import { faturasizSeriMi } from '../../lib/faturasizSeri.js';
import { evrakKodu } from '../../lib/faturaEvrakKosulu.js';
import { baslikMatrahi } from '../../lib/faturaMatrahi.js';
import { cozulmusSatirNeti, iadeyiDus, katmanlariBirlestir, yuvarla, type FifoKatmani } from './stokMaliyetDokumu.js';

export interface DonemKalemi {
  /** Satılan malın maliyeti: maliyetli satışlar − birim maliyeti bilinen iadeler (faturasız hariç). */
  smm: number;
  maliyetliSatisNeti: number;
  maliyetsizSatisNeti: number;
  /** İki satır sayacı yalnız SATIŞ satırı sayar; iade değiştirmez. */
  maliyetliSatir: number;
  maliyetsizSatir: number;
  netiBilinmeyenSatir: number;
  maliyetsizSatisIadesi: number;
  /** Kartı kapatan, günü okunan satış tarafı satırı (geliri faturada olan satışın maliyeti eksik). */
  okunamayanSatir: number;
  faturasiz: { maliyet: number; satir: number; maliyetsizSatir: number };
}
export interface DonemAyi extends DonemKalemi { ay: number }

/** Dönemsiz sayaçlar; hepsi ADET. */
export interface DonemSayaclari {
  siniflanmayan: number;
  kapaliKart: number;
  karsilanmayanAlisIadesi: number;
  bilinmeyenKatman: number;
  gunuOkunamayan: number;
  /** Hesaba giren (sessizce atlanmayan) Mikro stok satırı. */
  hareketSayisi: number;
  ilkGun: string | null;
  sonGun: string | null;
}

export interface DonemMaliyetiGirdisi {
  hareketler: readonly Record<string, unknown>[];
  /** Başlık hakemi (`lib/stokFiyat.faturaToplamlari`). */
  faturaToplamlari?: ReadonlyMap<string, number>;
  /** Fatura kimliği → fatura günü (`faturaGunleriHaritasi`): irsaliyenin bağlı olduğu faturanın dönemini bulmak için. */
  faturaGunleri?: ReadonlyMap<string, string>;
  donem: GgDonem;
}
export interface DonemMaliyeti { donem: DonemKalemi; aylik: DonemAyi[]; sayaclar: DonemSayaclari }

interface Olay {
  sinif: HareketSinifi;
  gun: string;
  miktar: number;
  /** `null` = satırın neti bilinmiyor. */
  net: number | null;
  seri: string;
  sira: string;
  guid: string;
}
/** `net` NaN = maliyeti bilinmeyen katman (miktarı stokta sayılır; 0 maliyet SAYILMAZ). */
type Katman = FifoKatmani & { guid: string };
interface Kart { olaylar: Olay[]; kapali: boolean }

const sayi = (x: unknown): number | null => (bilinenSayi(x) ? Number(x) : null);
const metin = (x: unknown): string => (typeof x === 'string' ? x.trim() : typeof x === 'number' ? String(x) : '');
/** Mikro kimliği (GUID) karşılaştırma anahtarı: kırpılmış, küçük harf (onaltılık kod; yerel ayar gerekmez). */
const kimlikAnahtari = (x: unknown): string => metin(x).toLowerCase();

/** Cari hareketlerden fatura kimliği (`cha_Guid`) → fatura günü. Kimliği ya da günü okunamayan satır girmez. */
export function faturaGunleriHaritasi(cariHareketler: readonly Record<string, unknown>[]): Map<string, string> {
  const harita = new Map<string, string>();
  for (const h of cariHareketler) {
    const kimlik = kimlikAnahtari(h.cha_Guid), gun = gunAnahtari(h.cha_tarihi);
    if (kimlik && gun !== null) harita.set(kimlik, gun);
  }
  return harita;
}

/** Kod kimliği sırası (yerel ayarsız). */
const kodSirasi = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** Sıra numarası sayısal, artan; sayı olmayan `sayiOlmayan` yönünde (−1: en önde, 1: en sonda). */
function siraSirasi(a: string, b: string, sayiOlmayan: -1 | 1): number {
  const x = sayi(a), y = sayi(b);
  if (x === null) return y === null ? 0 : sayiOlmayan;
  return y === null ? -sayiOlmayan : x - y;
}

/** Aynı günün alış katmanları: dökümün «en yeni önce» sırasının tersi (sıra, seri), eşitlikte en küçük `sth_Guid`. */
const katmanSirasi = (a: Katman, b: Katman): number =>
  siraSirasi(a.sira, b.sira, -1) || a.seri.localeCompare(b.seri, 'tr') || kodSirasi(a.guid, b.guid);

/** Satış ve iade olaylarının gün içi sırası. */
const olaySirasi = (a: Olay, b: Olay): number =>
  siraSirasi(a.sira, b.sira, 1) || a.seri.localeCompare(b.seri, 'tr') || kodSirasi(a.guid, b.guid)
  || a.miktar - b.miktar || (a.net ?? Infinity) - (b.net ?? Infinity) || 0;

const bosKalem = (): DonemKalemi => ({
  smm: 0, maliyetliSatisNeti: 0, maliyetsizSatisNeti: 0, maliyetliSatir: 0, maliyetsizSatir: 0, netiBilinmeyenSatir: 0,
  maliyetsizSatisIadesi: 0, okunamayanSatir: 0, faturasiz: { maliyet: 0, satir: 0, maliyetsizSatir: 0 },
});
/** Para 2 haneye; `+ 0` eksi sıfırı temizler. */
const para = (n: number): number => yuvarla(n, 2) + 0;
const yuvarlanmis = <K extends DonemKalemi>(k: K): K => ({
  ...k, smm: para(k.smm), maliyetliSatisNeti: para(k.maliyetliSatisNeti), maliyetsizSatisNeti: para(k.maliyetsizSatisNeti),
  faturasiz: { ...k.faturasiz, maliyet: para(k.faturasiz.maliyet) },
});

/** Kartlara ayırır, kapsam dışını atlar, kartı kapatan satırı sayar (DM2). */
function kartlaraAyir(
  hareketler: readonly Record<string, unknown>[], cozum: NetCozumleri, sayaclar: DonemSayaclari, kalemleri: (gun: string) => DonemKalemi[],
  faturaGunleri: ReadonlyMap<string, string> | undefined,
): Map<string, Kart> {
  const kartlar = new Map<string, Kart>();
  for (const h of hareketler) {
    const c = cozum.get(h);
    if (!c) continue;                                             // iptal
    const kod = metin(h.sth_stok_kod);
    if (!kod) continue;
    const evrakTipi = sayi(h.sth_evraktip);
    // İrsaliye (evrak tipi 1) atlanmaz: stoğu değiştirir ama sınıfı yoktur, aşağıda kartı kapatır. Atlansaydı irsaliyeden
    // faturalanan satışın geliri sayılır, maliyeti uyarısız dışarıda kalırdı. Öbür tipler (depo transferi vb.) atlanır.
    if (evrakTipi !== 1 && evrakTipi !== 3 && evrakTipi !== 4) continue;
    const miktar = sayi(h.sth_miktar);
    if (miktar === 0) continue;
    const gun = gunAnahtari(h.sth_tarih);
    const sinif = hareketSinifi(h);
    const seri = metin(h.sth_evrakno_seri);
    sayaclar.hareketSayisi++;
    if (gun !== null) {
      if (sayaclar.ilkGun === null || gun < sayaclar.ilkGun) sayaclar.ilkGun = gun;
      if (sayaclar.sonGun === null || gun > sayaclar.sonGun) sayaclar.sonGun = gun;
    }
    if (sinif === null) sayaclar.siniflanmayan++;
    const kart = kartlar.get(kod) ?? { olaylar: [], kapali: false };
    kartlar.set(kod, kart);
    if (miktar === null || miktar < 0 || gun === null || sinif === null) {
      kart.kapali = true;
      // Yalnız satış tarafı sayılır (faturasız hariç): alış satırı ile seri Q satırı kartı kapatır ama Brüt Kâr'ı kapatmaz.
      // Çıkış yönlü irsaliye de satış tarafıdır (geliri faturasında olabilir).
      const satisTarafi = sinif === 'satis' || sinif === 'satisIadesi'
        || (sinif === null && (evrakTipi === 4 || (evrakTipi === 1 && sayi(h.sth_tip) === 1)));
      if (!satisTarafi || faturasizSeriMi(seri)) continue;
      if (gun === null) sayaclar.gunuOkunamayan++;
      else {
        // İrsaliye bir dönemde, faturası sonraki dönemde olabilir: gelirin sayıldığı fatura dönemi de uyarılır (aynı kova bir kez).
        const faturaGunu = evrakTipi === 1 ? faturaGunleri?.get(kimlikAnahtari(h.sth_fat_uid)) : undefined;
        for (const k of new Set([...kalemleri(gun), ...(faturaGunu ? kalemleri(faturaGunu) : [])])) k.okunamayanSatir++;
      }
      continue;
    }
    const { net } = cozulmusSatirNeti(h, c);
    const netBilinir = Number(h.sth_tutar) >= 0 && c.ok && net !== null && net >= 0;
    kart.olaylar.push({ sinif, gun, miktar, net: netBilinir ? net : null, seri, sira: metin(h.sth_evrakno_sira), guid: metin(h.sth_Guid) });
  }
  return kartlar;
}

/** Bir satış / satış iadesi satırını kovasına yazar (DM8, DM10). `maliyet` null = bilinmiyor. */
function satisYaz(k: DonemKalemi, o: Olay, maliyet: number | null): void {
  const iade = o.sinif === 'satisIadesi';
  const isaret = iade ? -1 : 1;
  if (faturasizSeriMi(o.seri)) {
    if (maliyet !== null) { k.faturasiz.maliyet += isaret * maliyet; if (!iade) k.faturasiz.satir++; }
    else if (!iade) k.faturasiz.maliyetsizSatir++;
  } else if (o.net === null) k.netiBilinmeyenSatir++;
  else if (maliyet !== null) {
    k.smm += isaret * maliyet;
    k.maliyetliSatisNeti += isaret * o.net;
    if (!iade) k.maliyetliSatir++;
  } else {
    k.maliyetsizSatisNeti += isaret * o.net;
    if (iade) k.maliyetsizSatisIadesi++; else k.maliyetsizSatir++;
  }
}

/** Satışı kuyruğun BAŞINDAN tüketir (DM5); miktarın tamamı maliyeti bilinen katmandan karşılanmazsa `null` (katman yine tüketilir). */
function tuket(kuyruk: Katman[], miktar: number): number | null {
  let kalan = miktar, maliyet = 0, bilinir = true;
  while (kalan > 0 && kuyruk.length > 0) {
    const k = kuyruk[0];
    const al = Math.min(kalan, k.miktar);
    if (Number.isFinite(k.net)) maliyet += al * (k.net / k.miktar); else bilinir = false;
    const yeni = yuvarla(k.miktar - al, 4);
    k.net *= yeni / k.miktar;
    k.miktar = yeni;
    kalan = yuvarla(kalan - al, 4);                               // yuvarlanmazsa kayan nokta artığı fazladan katman arar
    if (yeni <= 0) kuyruk.shift();
  }
  return bilinir && kalan <= 0 ? maliyet : null;
}

/** Bir kartın olaylarını güne göre işler: aynı gün alış → alış iadesi → satış → satış iadesi (DM3–DM7). */
function kartiIsle(kart: Kart, sayaclar: DonemSayaclari, yaz: (o: Olay, maliyet: number | null) => void): void {
  const gunler = new Map<string, Olay[]>();
  for (const o of kart.olaylar) {
    const liste = gunler.get(o.gun);
    if (liste) liste.push(o); else gunler.set(o.gun, [o]);
  }
  /** Baş = en önce tüketilecek: satış iadesiyle geri girenler, ardından alışlar eskiden yeniye. */
  let kuyruk: Katman[] = [];
  let sonBirim: number | null = null;
  for (const [gun, olaylar] of [...gunler].sort((a, b) => kodSirasi(a[0], b[0]))) {
    const turu = (s: HareketSinifi): Olay[] => olaylar.filter(o => o.sinif === s).sort(olaySirasi);
    if (!kart.kapali) {
      const katman = (o: Olay, net: number): Katman =>
        ({ tarih: gun, seri: o.seri, sira: o.sira, miktar: o.miktar, net, kdvDogrulanmadi: false, guid: o.guid });
      const bilinen: Katman[] = [], bilinmeyen: Katman[] = [];
      for (const o of turu('alis')) {
        if (o.net === null) bilinmeyen.push(katman(o, NaN)); else bilinen.push(katman(o, o.net));
      }
      // `turu` aynı faturanın satırlarını Guid sırasında verir: birleşik katman en küçük Guid'i taşır, toplam girdi sırasına bağlı kalmaz.
      kuyruk.push(...[...katmanlariBirlestir(bilinen), ...bilinmeyen].sort(katmanSirasi));
      sayaclar.bilinmeyenKatman += bilinmeyen.length;

      for (const o of turu('alisIadesi')) {
        // Kuyruğun SONUNDAN başa (DM6): önce en yeni alış, alışlar bitince en son tüketilecek geri giren katman.
        if (iadeyiDus([...kuyruk].reverse(), { tarih: gun, miktar: o.miktar }) > 0) sayaclar.karsilanmayanAlisIadesi++;
        kuyruk = kuyruk.filter(k => k.miktar > 0);
      }
    }
    for (const o of turu('satis')) {
      const maliyet = kart.kapali ? null : tuket(kuyruk, o.miktar);
      if (maliyet !== null) sonBirim = maliyet / o.miktar;
      yaz(o, maliyet);
    }
    for (const o of turu('satisIadesi')) {
      const maliyet = sonBirim === null ? null : sonBirim * o.miktar;
      if (!kart.kapali) {
        kuyruk.unshift({ tarih: gun, seri: o.seri, sira: o.sira, miktar: o.miktar, net: maliyet ?? NaN, kdvDogrulanmadi: false, guid: o.guid });
        if (maliyet === null) sayaclar.bilinmeyenKatman++;
      }
      yaz(o, maliyet);
    }
  }
}

/** Seçili dönemin ve seçili YILIN 12 ayının satılan mal maliyeti (FIFO). Girdi değiştirilmez. */
export function donemMaliyeti(g: DonemMaliyetiGirdisi): DonemMaliyeti {
  const donem = bosKalem();
  const aylik: DonemAyi[] = Array.from({ length: 12 }, (_, i) => ({ ay: i + 1, ...bosKalem() }));
  const sayaclar: DonemSayaclari = {
    siniflanmayan: 0, kapaliKart: 0, karsilanmayanAlisIadesi: 0, bilinmeyenKatman: 0, gunuOkunamayan: 0, hareketSayisi: 0,
    ilkGun: null, sonGun: null,
  };
  const donemde = donemSuzgeci(g.donem);
  const yilOnEki = `${g.donem.yil}-`;
  /** Günün yazılacağı kovalar: seçili dönem ve/veya seçili yılın ayı. */
  const kalemleri = (gun: string): DonemKalemi[] => [
    ...(donemde(gun) ? [donem] : []),
    ...(gun.startsWith(yilOnEki) ? [aylik[Number(gun.slice(5, 7)) - 1]] : []),
  ];
  // Net bütün hareketlerle, süzmeden ÖNCE ve BİR kez çözülür (DM1): başlık hakemi faturanın bütün satırlarını ister.
  const cozum = netCozumleri(g.hareketler, g.faturaToplamlari ? { faturaToplamlari: g.faturaToplamlari } : undefined);
  const kartlar = kartlaraAyir(g.hareketler, cozum, sayaclar, kalemleri, g.faturaGunleri);
  // Kartlar sabit sırayla işlenir: kesirli toplamlar girdi sırasına bağlı kalmaz.
  for (const [, kart] of [...kartlar].sort((a, b) => kodSirasi(a[0], b[0]))) {
    if (kart.kapali) sayaclar.kapaliKart++;
    kartiIsle(kart, sayaclar, (o, maliyet) => { for (const k of kalemleri(o.gun)) satisYaz(k, o, maliyet); });
  }
  return { donem: yuvarlanmis(donem), aylik: aylik.map(yuvarlanmis), sayaclar };
}

// ── Mikro gideri (GD1–GD5) ──

export interface GiderKirilimi {
  /** `cha_kasa_hizmet` (kart türü); okunamıyorsa `null`. */
  tur: number | null;
  /** `cha_kasa_hizkod`; boşsa «kodsuz» (kod adı aynada yok). */
  kod: string;
  tutar: Tutar;
}
export interface GiderSayimi { adet: number; tutar: Tutar }
export interface MikroGideri {
  donem: { toplam: Tutar; kirilim: GiderKirilimi[]; stokluMasraf: GiderSayimi };
  aylik: { ay: number; toplam: Tutar }[];
  /** Kümeye giren, günü okunamayan satır (adet). */
  tarihsiz: number;
  /** Seçili dönemin cari hesaba yazılmamış masraf satırları: gidere GİRMEZ, sessizce düşmesin diye sayılır. */
  cariDisi: GiderSayimi;
}
export interface MikroGideriGirdisi {
  /** Stok hareketleri: yalnız stoklu masraf denetimi (GD2) için okunur. */
  hareketler: readonly Record<string, unknown>[];
  cariHareketler: readonly Record<string, unknown>[];
  donem: GgDonem;
}

type CariSatir = Record<string, unknown>;

/** Alış yönlü (evrak tipi 0, `cha_tip` 1) verilen cinsten fatura satırı. */
const alisEvraki = (h: CariSatir, cinsi: number): boolean =>
  evrakKodu(h.cha_evrak_tip) === 0 && evrakKodu(h.cha_cinsi) === cinsi && evrakKodu(h.cha_tip) === 1;
/** Cari hesabı satırı: `cha_cari_cins` alanı yok ya da 0 (emsal: faturaOdemeDurumu). */
const cariSatiriMi = (h: CariSatir): boolean => h.cha_cari_cins === undefined || h.cha_cari_cins === null || evrakKodu(h.cha_cari_cins) === 0;
/** Cari satırının numara anahtarı; sırası boş satır `null` (hiçbir şeyle eşleşmez). Biçim `faturaAnahtari` ile aynı: seri|sıra. */
const cariNumarasi = (h: CariSatir): string | null => {
  const sira = String(h.cha_evrakno_sira ?? '').trim();
  return sira ? `${String(h.cha_evrakno_seri ?? '').trim()}|${sira}` : null;
};

/** KDV hariç masraf tutarı; doğrulanamıyorsa NaN (GD3: 0 yazılmaz). */
function masrafTutari(h: CariSatir): number {
  const ham = baslikMatrahi(h), meblag = sayi(h.cha_meblag), doviz = sayi(h.cha_d_cins);
  if (ham === null || meblag === null || (doviz !== null && doviz !== 0)) return NaN;
  const matrah = yuvarla(ham, 4) + 0;                             // çıkarmanın kayan nokta artığı eksi tutar sayılmasın
  if (matrah < 0 || yuvarla(matrah - meblag, 4) > 0.01 || (meblag > 0 && matrah <= 0)) return NaN;
  return matrah;
}

const giderToplami = (satirlar: readonly CariSatir[]): Tutar => {
  const t = toplaBilinen(satirlar, masrafTutari);
  return { ...t, toplam: para(t.toplam) };
};
const giderSayimi = (satirlar: readonly CariSatir[]): GiderSayimi => ({ adet: satirlar.length, tutar: giderToplami(satirlar) });

/** Stok alışıyla aynı numarayı taşıyan ve mal alışı başlığı (cinsi 6) OLMAYAN numaralar (GD2). */
function stokluNumaralar(hareketler: readonly Record<string, unknown>[], cariHareketler: readonly CariSatir[]): Set<string> {
  const cozum = netCozumleri(hareketler);                         // iptal satırın çözümü yoktur
  const numaralar = new Set<string>();
  for (const h of hareketler) {
    if (!cozum.has(h) || !metin(h.sth_stok_kod) || hareketSinifi(h) !== 'alis') continue;
    const f = faturaAnahtari(h);
    if (f) numaralar.add(`${f.seri}|${f.sira}`);
  }
  for (const h of cariHareketler) {
    const n = cariNumarasi(h);
    if (n !== null && alisEvraki(h, 6) && cariSatiriMi(h)) numaralar.delete(n);
  }
  return numaralar;
}

function giderKirilimi(satirlar: readonly CariSatir[]): GiderKirilimi[] {
  const gruplar = new Map<string, { tur: number | null; kod: string; satirlar: CariSatir[] }>();
  for (const h of satirlar) {
    const tur = sayi(h.cha_kasa_hizmet);
    const kod = metin(h.cha_kasa_hizkod) || 'kodsuz';
    const anahtar = JSON.stringify([tur, kod]);
    const grup = gruplar.get(anahtar) ?? { tur, kod, satirlar: [] };
    gruplar.set(anahtar, grup);
    grup.satirlar.push(h);
  }
  return [...gruplar.values()]
    .sort((a, b) => (a.tur ?? -1) - (b.tur ?? -1) || a.kod.localeCompare(b.kod, 'tr'))
    .map(g => ({ tur: g.tur, kod: g.kod, tutar: giderToplami(g.satirlar) }));
}

/** Seçili dönemin ve seçili YILIN 12 ayının Mikro masraf / hizmet gideri. Girdi değiştirilmez. */
export function mikroGideri(g: MikroGideriGirdisi): MikroGideri {
  const stoklu = stokluNumaralar(g.hareketler, g.cariHareketler);
  const donemde = donemSuzgeci(g.donem);
  const gider: CariSatir[] = [], stokluMasraf: CariSatir[] = [], cariDisi: CariSatir[] = [];
  const aylar: CariSatir[][] = Array.from({ length: 12 }, () => []);
  let tarihsiz = 0;
  for (const h of g.cariHareketler) {
    if (!alisEvraki(h, 8)) continue;
    const gun = gunAnahtari(h.cha_tarihi);
    if (!cariSatiriMi(h)) {
      if (gun !== null && donemde(gun)) cariDisi.push(h);
      continue;
    }
    if (gun === null) { tarihsiz++; continue; }
    const n = cariNumarasi(h);
    if (n !== null && stoklu.has(n)) {
      if (donemde(gun)) stokluMasraf.push(h);
      continue;
    }
    if (donemde(gun)) gider.push(h);
    if (gun.startsWith(`${g.donem.yil}-`)) aylar[Number(gun.slice(5, 7)) - 1].push(h);
  }
  return {
    donem: { toplam: giderToplami(gider), kirilim: giderKirilimi(gider), stokluMasraf: giderSayimi(stokluMasraf) },
    aylik: aylar.map((satirlar, i) => ({ ay: i + 1, toplam: giderToplami(satirlar) })),
    tarihsiz,
    cariDisi: giderSayimi(cariDisi),
  };
}
