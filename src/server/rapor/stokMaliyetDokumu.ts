/**
 * stokMaliyetDokumu.ts — stok kartı başına MALİYET DÖKÜMÜ (saf çekirdek; uç: `GET /api/reports/stok-maliyet-dokumu`).
 *
 * NEDEN VAR — kullanıcı (08.12.2026, Muhasebe oturumu üzerinden): «stok maliyeti de hesapla, Mikro'dan veri çekip … ERP dökümü
 * kurulsun». Yönetici özeti için stok değeri, satılan malın maliyeti ve brüt kâr isteniyor; uygulamadaki stok CSV'sinde birim ve
 * maliyet sütunu, hareket CSV'sinde tutar YOKTU. Ops jetonlu uçlar bilerek iş verisi dökmez: döküm oturumlu ve rol kapılı bir uçtur.
 *
 * KAYNAK: Cetpa'nın Mikro AYNASI (Mikro'ya istek ATILMAZ, Mikro'ya YAZILMAZ):
 *   • `inventory`           — stok kartı; `stockLevel` her gece 03:20 bloğunun son adımında Mikro maliyet listesinden yazılır
 *                             (`GenelAmacliMaliyetListesiV2`). `costPrice` aynı adımda YALNIZ Mikro `MaliyetBedeli` verdiyse yazılır
 *                             (TOPLAM ÷ miktar) ve o gece aynı değer `mikroMaliyet` damgasına kopyalanır; vermediği gece damga
 *                             boşaltılır (SK6). `costPrice` ürün formundan ve CSV içe aktarımından da yazılabilir (dövizli olabilir).
 *   • `warehouseItems`      — depo dağılımı (`depoBreakdown`: depo no → miktar; `__devir` = depoya bağlanamayan devir kısmı).
 *   • `inventoryMovements`  — Mikro `STOK_HAREKETLERI` satırları HAM (`sth_*`). İptal edilenler ayıklanır (son 90 gün her gece,
 *                             öncesi ayın 1'indeki tam koşuda); Mikro'dan SİLİNEN evrakın satırı aynada KALIR (SK7, kalıcı uyarı).
 *   • `mikroFaturalar`      — fatura başlıkları; yalnız satır netinin hakemi olarak (`lib/stokFiyat.faturaToplamlari`).
 *
 * ALAN ANLAMLARI (ölçüldü; sema-kesif 20.11.2026 — tahmin değil):
 *   • `sth_evraktip`: 4 = satış faturası satırı (913), 3 = alış faturası satırı (625); 2 (45) ve 1 (2) SINIFLANDIRILMAZ. Depo transferi
 *     (evrak tipi 2) «etkisiz» SAYILMAZ: `sth_tip` değeri canlıda ölçülmedi (SK3; ölçü ucu: sema-kesif `sthSinifDagilimi`).
 *   • `sth_tip`: 0 = giriş, 1 = çıkış. İade `sth_normal_iade` ile okunur (0 normal, 1 iade), YÖNDEN TAHMİN EDİLMEZ. Mikro'da iade
 *     faturası KARŞI yönün evrakıdır (ölçü: fatura 246 = tedarikçiye alış iadesi, satış evrakıyla kesilmiş). SK2 tablosu:
 *       3 / giriş / normal → alış (+)        4 / çıkış / iade → alış iadesi (alıştan düşer)
 *       4 / çıkış / normal → satış (+)       3 / giriş / iade → satış iadesi (satıştan düşer)
 *     Tablo dışındaki HER satır (bayrağı okunamayan, yönü evrak tipine uymayan, evrak tipi 1 / 2) sınıflandırılmaz.
 *   • Tutar KDV HARİÇTİR. Satır neti `lib/stokFiyat.netCozumleri` ile çözülür (SK1): satırın KDV'siyle (`sth_vergi`), başlığı olan
 *     faturada başlık toplamıyla sağlanır. Mikro'nun okuması (`sth_tutar − Σsth_iskontoN`) KDV'ye oturmuyorsa net KDV'nin ele verdiği
 *     matrahtır (ölçü: evrak 420, iskonto brüte bir kez daha eklenmiş: 283.500 değil 168.682,50). Sağlanamayan satırda Mikro'nun
 *     okuması alınır ve SAYILIR. Masraf (`Σsth_masrafN`) nete eklenir; neti doğrudan KDV'den türeyen satırda eklenmez (çift sayım).
 *
 * SAHTE KESİNLİK YOK:
 *   • Bilinmeyen sayı 0 DEĞİL `null`dır (CSV'de boş hücre).
 *   • Dönem başı miktar = bugünkü miktar − dönem yılının başından BUGÜNE girişler + çıkışlar (geçmiş yıl istenirse sonraki yılların
 *     hareketi de geri sarılır, SK5). Kartın bu aralıkta SINIFLANDIRILMAMIŞ hareketi varsa dönem başı HESAPLANMAZ (`null`) ve notta
 *     söylenir: o satırların stok etkisi bilinmiyor. Miktar ve stok değeri her zaman BUGÜNÜNDÜR (dönem sonunun değil).
 *   • Stok değeri yalnız miktar > 0 VE birim maliyet TL olarak biliniyorsa. Negatif stoklu ve maliyeti dövizli kart değerlenmez, sayılır.
 *   • «Mikro maliyet listesi» etiketi yalnız `mikroMaliyet === costPrice` olan karttadır; değilse «stok kartı (Mikro'dan doğrulanmadı)».
 *   • Dönem başı DEĞERİ bugünkü birim maliyetle çarpılır (31.12 maliyeti aynada yok) — `bilgi.uyarilar` bunu yazar.
 *   • Satılan malın maliyeti dökümde YOKTUR; toplamlardan türetilen bir «yaklaşık» formül de VERİLMEZ (SK3: dönem başı boş kart
 *     varken toplamlarla tutmuyor).
 *   • Maliyet yönteminin Mikro'daki adı (FIFO / ortalama) ÖLÇÜLMEDİ: `bilgi.yontem` «ölçülmedi» der.
 */
import { bilinenSayi } from '../../utils/para.js';
import { netCozumleri, satirMasrafi } from '../../lib/stokFiyat.js';

export interface StokDokumGirdisi {
  kartlar: readonly Record<string, unknown>[];
  depoKayitlari: readonly Record<string, unknown>[];
  hareketler: readonly Record<string, unknown>[];
  /** Depo no → ad (`warehouses` / Mikro depo tanımları). Bulunamayan depo «Depo <no>» diye adlanır. */
  depoAdlari: ReadonlyMap<string, string>;
  /** Dönem yılı (ör. 2026): alış / satış toplamları ve dönem başı bu yıla göredir. */
  yil: number;
  simdi: Date;
  /** Başlık hakemi (`lib/stokFiyat.faturaToplamlari`, `mikroFaturalar` başlıklarından); yoksa net yalnız satırın KDV'siyle sağlanır. */
  faturaToplamlari?: ReadonlyMap<string, number>;
}

/** `kart-belirsiz`: kartta maliyet var ama son gece işinin Mikro'dan yazdığı değer DEĞİL (elle girilmiş, Mikro dışı kart ya da bayat). */
export type MaliyetKaynagi = 'mikro-maliyet-listesi' | 'kart-belirsiz' | 'alis-ortalamasi';

export interface StokDokumSatiri {
  kod: string; ad: string; birim: string; grup: string;
  miktar: number | null;
  /** Depo no → miktar (yalnız bilinen dağılım). */
  depoMiktarlari: Record<string, number>;
  donemBasiMiktar: number | null;
  birimMaliyet: number | null;
  maliyetKaynagi: MaliyetKaynagi | null;
  stokDegeri: number | null;
  donemBasiDegeri: number | null;
  sonAlisFiyati: number | null;
  sonAlisTarihi: string | null;
  alisMiktari: number; alisTutari: number;
  satisMiktari: number; satisTutari: number;
  not: string;
}

export interface StokDokumBilgisi {
  okumaZamani: string;
  yil: number;
  kartSayisi: number;
  dokumdekiKart: number;
  stokluKart: number;
  negatifStokluKart: number;
  maliyetiOlmayanStokluKart: number;
  /** Maliyeti TL dışı (USD / EUR) stoklu kart: TL stok değerine GİRMEZ, `maliyetiOlmayanStokluKart`'a da girmez. */
  dovizMaliyetliKart: number;
  /** Stok değerine giren ama maliyeti Mikro'dan doğrulanmayan (`kart-belirsiz`) kart ve o kartların stok değeri (toplamın içinde). */
  kaynagiBelirsizMaliyetliKart: number;
  kaynagiBelirsizStokDegeri: number;
  stokDegeriToplami: number;
  donemBasiDegeriToplami: number;
  donemBasiHesaplanamayanKart: number;
  hareketSayisi: number;
  yilIciHareket: number;
  /** Yıl içi hareketlerin evrak tipi dağılımı (`'3'`, `'4'`, …; okunamayan `'?'`). */
  evrakTipiDagilimi: Record<string, number>;
  siniflandirilmayanHareket: number;
  /** Stok kartı bulunamayan (koda bağlanamayan) yıl içi hareket satırı. */
  kartsizHareket: number;
  alis: { miktar: number; tutar: number };
  satis: { miktar: number; tutar: number };
  kaynaklar: string[];
  yontem: string[];
  /** Önce KALICI uyarılar (her dökümde aynı), sonra veriye bağlı olanlar. */
  uyarilar: string[];
  /** `uyarilar`'ın başındaki kalıcı uyarı sayısı: ekran «N uyarı» derken yalnız veriye bağlı olanları sayar. */
  kaliciUyariSayisi: number;
}

export interface StokDokumu { satirlar: StokDokumSatiri[]; depolar: Array<{ no: string; ad: string }>; bilgi: StokDokumBilgisi }

const sayi = (x: unknown): number | null => (bilinenSayi(x) ? Number(x) : null);
const metin = (x: unknown): string => (typeof x === 'string' ? x.trim() : typeof x === 'number' ? String(x) : '');
const yuvarla = (n: number, hane: number): number => { const c = 10 ** hane; return Math.round(n * c) / c; };

const ISKONTO = /^sth_iskonto\d+$/i;
const MASRAF = /^sth_masraf\d+$/i;
/** MİKRO'NUN OKUMASI (KDV hariç): tutar − Σiskonto + Σmasraf. Tutar okunamıyorsa null. Boş (NULL) iskonto / masraf kolonu «yok» demektir
 *  (Mikro bu kolonları 0 ile açar; `lib/faturaMatrahi.satirNetSql` ile aynı kural). Dökümün neti bu DEĞİL: `stokMaliyetDokumu` neti
 *  `lib/stokFiyat.netCozumleri` ile KDV'den sağlar (SK1); bu okuma yalnız sağlanamayan satırda ve fark ölçüsünde kullanılır. */
export function satirNeti(h: Readonly<Record<string, unknown>>): number | null {
  const tutar = sayi(h.sth_tutar);
  if (tutar === null) return null;
  let net = tutar;
  for (const [k, v] of Object.entries(h)) {
    const s = sayi(v);
    if (s === null) continue;
    if (ISKONTO.test(k)) net -= s; else if (MASRAF.test(k)) net += s;
  }
  return net;
}

/** SK2 sınıfları. `stok`: kartın miktarına etkisi (+1 giriş, −1 çıkış); `isaret`: kendi sütununa (alış / satış) eklenir mi düşer mi. */
const SINIFLAR = {
  alis:        { taraf: 'alis',  isaret: 1,  stok: 1 },
  satis:       { taraf: 'satis', isaret: 1,  stok: -1 },
  alisIadesi:  { taraf: 'alis',  isaret: -1, stok: -1 },
  satisIadesi: { taraf: 'satis', isaret: -1, stok: 1 },
} as const;
type HareketSinifi = keyof typeof SINIFLAR;

/** SK2 tablosu, TAHMİNSİZ: evrak tipi + yön + `sth_normal_iade` üçü de tabloda olmalı; değilse `null` (sınıflandırılmaz). */
export function hareketSinifi(h: Readonly<Record<string, unknown>>): HareketSinifi | null {
  const evrakTipi = sayi(h.sth_evraktip), tip = sayi(h.sth_tip);
  // Bayrak aynada sayı (0 / 1) ya da mantıksal gelebilir (`sth_iptal` ikisiyle de geliyor: lib/stokFiyat.iptalMi); başka her değer = okunamadı.
  const iade = h.sth_normal_iade === false ? 0 : h.sth_normal_iade === true ? 1 : sayi(h.sth_normal_iade);
  if (evrakTipi === 3 && tip === 0) return iade === 0 ? 'alis' : iade === 1 ? 'satisIadesi' : null;
  if (evrakTipi === 4 && tip === 1) return iade === 0 ? 'satis' : iade === 1 ? 'alisIadesi' : null;
  return null;
}

interface KartToplami {
  alisMiktari: number; alisTutari: number; satisMiktari: number; satisTutari: number;
  /** Dönem yılı içi net stok etkisi (giriş − çıkış), yalnız sınıflandırılan satırlardan. */
  netGiris: number;
  siniflandirilmayan: number;
  /** Dönem yılından SONRAKİ yılların net stok etkisi ve sınıflandırılmayan satırı (SK5: dönem başını geri sarmak için). */
  sonrasiNet: number;
  sonrasiSiniflandirilmayan: number;
  yilIci: number;
  sonAlis: { tarih: string; fiyat: number } | null;
}
const bosToplam = (): KartToplami => ({ alisMiktari: 0, alisTutari: 0, satisMiktari: 0, satisTutari: 0, netGiris: 0, siniflandirilmayan: 0,
  sonrasiNet: 0, sonrasiSiniflandirilmayan: 0, yilIci: 0, sonAlis: null });

export function stokMaliyetDokumu(g: StokDokumGirdisi): StokDokumu {
  const toplamlar = new Map<string, KartToplami>();
  const evrakTipiDagilimi: Record<string, number> = {};
  let yilIciHareket = 0, siniflandirilmayanHareket = 0, sonrasiSiniflandirilmayan = 0, tarihsizHareket = 0;
  const cozum = netCozumleri(g.hareketler, g.faturaToplamlari ? { faturaToplamlari: g.faturaToplamlari } : undefined);
  let netiDuzeltilen = 0, netFarki = 0, kdvDogrulanamayan = 0;

  for (const h of g.hareketler) {
    const kod = metin(h.sth_stok_kod);
    if (!kod) continue;
    const t = toplamlar.get(kod) ?? bosToplam();
    toplamlar.set(kod, t);
    const tarih = metin(h.sth_tarih).slice(0, 10);
    const evrakTipi = sayi(h.sth_evraktip);
    const miktar = sayi(h.sth_miktar);
    const sinif = hareketSinifi(h);
    // Net (SK1): Mikro'nun okuması `duz`; lib çözdüyse onun neti. Lib tutarı MUTLAK değerle çözer: eksi tutarlı satırda işaret tahmin
    // edilmez, Mikro'nun okuması kalır. Masraf: lib neti masrafsızdır, eklenir; 'faturaAltiKdvden' neti KDV ÷ oran'dır ve KDV matrahı
    // masrafı içerebilir, orada EKLENMEZ (çift sayılmaz).
    const duz = satirNeti(h);
    const c = cozum.get(h);
    let net = duz, kdvIleSaglandi = false;
    if (duz !== null && c && c.ok && Number(h.sth_tutar) >= 0) {
      net = c.net + (c.kaynak === 'faturaAltiKdvden' ? 0 : satirMasrafi(h));
      kdvIleSaglandi = c.kaynak !== 'dogrulanamadi';
    }
    // Son alış: bütün yıllar; YALNIZ «alış (+)» satırı (iade girmez), miktarı ve neti bilinen.
    if (sinif === 'alis' && miktar !== null && miktar > 0 && net !== null && tarih && (!t.sonAlis || tarih > t.sonAlis.tarih)) {
      t.sonAlis = { tarih, fiyat: yuvarla(net / miktar, 4) };
    }
    const satirYili = /^\d{4}-\d{2}-\d{2}$/.test(tarih) ? Number(tarih.slice(0, 4)) : null;
    // Dönem yılından SONRAKİ hareket (SK5): yıl toplamlarına girmez; bugünkü miktar dönem başına geri sarılırken düşülür.
    if (satirYili !== null && satirYili > g.yil) {
      if (sinif === null || miktar === null) { t.sonrasiSiniflandirilmayan++; sonrasiSiniflandirilmayan++; }
      else t.sonrasiNet += SINIFLAR[sinif].stok * miktar;
      continue;
    }
    // Tarihi okunamayan satır (boş / biçimsiz) ne yıl içi ne sonrası sayılabilir; stok etkisi dönem başından düşülemez. Sessizce
    // atlanırsa kartın dönem başı DOLU ama yanlış çıkar (sahte kesinlik): sınıflandırılmayan sayılır, kartın dönem başı boş kalır.
    if (satirYili === null) { siniflandirilmayanHareket++; t.siniflandirilmayan++; tarihsizHareket++; continue; }
    if (satirYili !== g.yil) continue;
    yilIciHareket++;
    t.yilIci++;
    const tipAdi = evrakTipi === null ? '?' : String(evrakTipi);
    evrakTipiDagilimi[tipAdi] = (evrakTipiDagilimi[tipAdi] ?? 0) + 1;
    if (sinif === null || miktar === null || net === null || duz === null) {
      siniflandirilmayanHareket++;
      t.siniflandirilmayan++;
      continue;
    }
    if (!kdvIleSaglandi) kdvDogrulanamayan++;
    else if (Math.abs(duz - net) > 0.05) { netiDuzeltilen++; netFarki += Math.abs(duz - net); }
    const s = SINIFLAR[sinif];
    t.netGiris += s.stok * miktar;
    if (s.taraf === 'alis') { t.alisMiktari += s.isaret * miktar; t.alisTutari += s.isaret * net; }
    else { t.satisMiktari += s.isaret * miktar; t.satisTutari += s.isaret * net; }
  }

  const depoKaydi = new Map<string, Record<string, number>>();
  for (const d of g.depoKayitlari) {
    const kod = metin(d.sku);
    const dagilim = d.depoBreakdown;
    if (!kod || !dagilim || typeof dagilim !== 'object') continue;
    const temiz: Record<string, number> = {};
    for (const [no, v] of Object.entries(dagilim as Record<string, unknown>)) { const s = sayi(v); if (s !== null) temiz[no] = s; }
    depoKaydi.set(kod, temiz);
  }

  const satirlar: StokDokumSatiri[] = [];
  const depoNolari = new Set<string>();
  const kartKodlari = new Set<string>();
  let stokluKart = 0, negatifStokluKart = 0, maliyetiOlmayanStokluKart = 0, donemBasiHesaplanamayanKart = 0;
  let dovizMaliyetliKart = 0, kaynagiBelirsizMaliyetliKart = 0, kaynagiBelirsizStokDegeri = 0;
  const dovizler = new Set<string>();
  let stokDegeriToplami = 0, donemBasiDegeriToplami = 0;
  const alis = { miktar: 0, tutar: 0 }, satis = { miktar: 0, tutar: 0 };

  for (const k of g.kartlar) {
    const kod = metin(k.sku);
    if (!kod) continue;
    kartKodlari.add(kod);
    const miktar = sayi(k.stockLevel);
    const t = toplamlar.get(kod) ?? bosToplam();
    if (miktar !== null && miktar > 0) stokluKart++;
    if (miktar !== null && miktar < 0) negatifStokluKart++;
    // Kapsam: miktarı sıfır olmayan YA DA yıl içinde hareketi olan kart.
    if (!((miktar !== null && miktar !== 0) || t.yilIci > 0)) continue;

    // Maliyet kaynağı (SK6): kartın maliyeti TL DEĞİLSE TL stok değerine girmez (kur uydurulmaz); TL ise «Mikro maliyet listesi» etiketi
    // yalnız gece işinin damgası (`mikroMaliyet`) karttaki değere EŞİTSE. Damga yok / farklı = elle girilmiş, Mikro dışı kart ya da bayat.
    // Damga eşitse `costCurrency` YOK SAYILIR (delta incelemesi 08.12.2026): gece işi maliyeti Mikro'dan TL olarak yazar ama kartta
    // elle girilmiş eski para birimi alanına dokunmaz; damgalı TL maliyet «dövizli» sayılıp stok değerinden düşüyordu.
    const kartMaliyeti = sayi(k.costPrice);
    const paraBirimi = metin(k.costCurrency) || 'TRY';
    const mikroDamgali = kartMaliyeti !== null && kartMaliyeti > 0 && sayi(k.mikroMaliyet) === kartMaliyeti;
    const dovizli = kartMaliyeti !== null && kartMaliyeti > 0 && paraBirimi !== 'TRY' && !mikroDamgali;
    let birimMaliyet: number | null = null;
    let maliyetKaynagi: MaliyetKaynagi | null = null;
    if (!dovizli) {
      if (kartMaliyeti !== null && kartMaliyeti > 0) { birimMaliyet = kartMaliyeti; maliyetKaynagi = sayi(k.mikroMaliyet) === kartMaliyeti ? 'mikro-maliyet-listesi' : 'kart-belirsiz'; }
      else if (t.alisMiktari > 0 && t.alisTutari > 0) { birimMaliyet = yuvarla(t.alisTutari / t.alisMiktari, 4); maliyetKaynagi = 'alis-ortalamasi'; }
    }

    const notlar: string[] = [];
    let donemBasiMiktar: number | null = null;
    const siniflandirilmayan = t.siniflandirilmayan + t.sonrasiSiniflandirilmayan;
    if (miktar === null) notlar.push('bugünkü miktar okunamadı');
    else if (siniflandirilmayan > 0) { donemBasiHesaplanamayanKart++; notlar.push(`dönem başı hesaplanamadı: ${siniflandirilmayan} sınıflandırılmayan hareket`); }
    else donemBasiMiktar = yuvarla(miktar - t.sonrasiNet - t.netGiris, 4);
    if (miktar !== null && miktar < 0) notlar.push('negatif stok: değerlenmedi');
    if (dovizli) {
      notlar.push(`kart maliyeti ${paraBirimi}: TL stok değerine girmedi`);
      if (miktar !== null && miktar > 0) { dovizMaliyetliKart++; dovizler.add(paraBirimi); }
    } else if (miktar !== null && miktar > 0 && birimMaliyet === null) { maliyetiOlmayanStokluKart++; notlar.push('birim maliyet yok'); }

    const stokDegeri = miktar !== null && miktar > 0 && birimMaliyet !== null ? yuvarla(miktar * birimMaliyet, 2) : null;
    const donemBasiDegeri = donemBasiMiktar !== null && donemBasiMiktar > 0 && birimMaliyet !== null ? yuvarla(donemBasiMiktar * birimMaliyet, 2) : null;
    if (stokDegeri !== null) stokDegeriToplami += stokDegeri;
    if (stokDegeri !== null && maliyetKaynagi === 'kart-belirsiz') { kaynagiBelirsizMaliyetliKart++; kaynagiBelirsizStokDegeri += stokDegeri; }
    if (donemBasiDegeri !== null) donemBasiDegeriToplami += donemBasiDegeri;
    alis.miktar += t.alisMiktari; alis.tutar += t.alisTutari;
    satis.miktar += t.satisMiktari; satis.tutar += t.satisTutari;

    const depoMiktarlari = depoKaydi.get(kod) ?? {};
    for (const no of Object.keys(depoMiktarlari)) depoNolari.add(no);
    satirlar.push({
      kod, ad: metin(k.name), birim: metin(k.unit), grup: metin(k.category),
      miktar, depoMiktarlari, donemBasiMiktar, birimMaliyet, maliyetKaynagi, stokDegeri, donemBasiDegeri,
      sonAlisFiyati: t.sonAlis ? t.sonAlis.fiyat : null, sonAlisTarihi: t.sonAlis ? t.sonAlis.tarih : null,
      alisMiktari: yuvarla(t.alisMiktari, 4), alisTutari: yuvarla(t.alisTutari, 2),
      satisMiktari: yuvarla(t.satisMiktari, 4), satisTutari: yuvarla(t.satisTutari, 2),
      not: notlar.join(' · '),
    });
  }
  satirlar.sort((a, b) => a.kod.localeCompare(b.kod, 'tr'));

  let kartsizHareket = 0;
  for (const [kod, t] of toplamlar) if (!kartKodlari.has(kod)) kartsizHareket += t.yilIci;

  const depolar = [...depoNolari].sort((a, b) => a.localeCompare(b, 'tr', { numeric: true }))
    .map(no => ({ no, ad: no === '__devir' ? 'Devir (depo belirsiz)' : (g.depoAdlari.get(no) || `Depo ${no}`) }));
  const digerTipler = Object.entries(evrakTipiDagilimi).filter(([tip]) => tip !== '3' && tip !== '4').map(([tip, n]) => `${tip}: ${n}`);
  // KALICI uyarılar (her dökümde aynı; sıra sabit, `kaliciUyariSayisi` bunları sayar). Veriye bağlı olanlar arkadan eklenir.
  const kalici: string[] = [
    `Dönem başı değeri BUGÜNKÜ birim maliyetle hesaplandı (31.12.${g.yil - 1} günü maliyeti aynada yok).`,
    'Satılan malın maliyeti bu dökümde YOK: satış satırlarında maliyet alanı aynalanmıyor.',
    'Hareket aynası Mikro\'dan SİLİNEN evrakın satırını ayıklamaz: böyle bir satır alış / satış toplamına girer ve dönem başı miktarını o kadar kaydırır.',
  ];
  const uyarilar: string[] = [...kalici];
  if (g.yil < g.simdi.getFullYear()) uyarilar.push(`Bugünkü miktar ve stok değeri BUGÜNÜN durumudur (31.12.${g.yil} değil); ${g.yil} sonrasının hareketleri yalnız dönem başını geri sarmak için okundu.`);
  if (tarihsizHareket > 0) uyarilar.push(`${tarihsizHareket} hareketin tarihi okunamadı; hangi yıla ait olduğu bilinmediği için sınıflandırılmadı ve kartının dönem başı miktarı boş bırakıldı.`);
  if (siniflandirilmayanHareket > 0) uyarilar.push(`${siniflandirilmayanHareket} yıl içi hareket sınıflandırılmadı (evrak tipi 3 / 4 dışı${digerTipler.length ? `: ${digerTipler.join(', ')}` : ''}, iade bayrağı okunamadı, yön evrak tipine uymuyor ya da miktarı / tutarı okunamadı).`);
  if (sonrasiSiniflandirilmayan > 0) uyarilar.push(`${g.yil} sonrasındaki ${sonrasiSiniflandirilmayan} hareket sınıflandırılmadı.`);
  if (donemBasiHesaplanamayanKart > 0) uyarilar.push(`${donemBasiHesaplanamayanKart} kartın dönem başı miktarı boş bırakıldı: sınıflandırılmayan hareketinin stok etkisi bilinmiyor.`);
  if (netiDuzeltilen > 0) uyarilar.push(`${netiDuzeltilen} yıl içi satırın neti Mikro'nun «tutar − iskonto» okumasından farklı: net satırın KDV'siyle (başlığı olan faturada başlık toplamıyla) sağlandı; fark toplam ${yuvarla(netFarki, 2)} TL. Ayrıntı: Fiyat Karşılaştırma ekranı.`);
  if (kdvDogrulanamayan > 0) uyarilar.push(`${kdvDogrulanamayan} yıl içi satırın neti KDV ile doğrulanamadı; Mikro'nun «tutar − iskonto» okuması olduğu gibi alındı.`);
  if (kartsizHareket > 0) uyarilar.push(`${kartsizHareket} yıl içi hareketin stok kartı bulunamadı; toplamlara girmedi.`);
  if (negatifStokluKart > 0) uyarilar.push(`${negatifStokluKart} kartın stoğu negatif; değerlenmedi.`);
  if (maliyetiOlmayanStokluKart > 0) uyarilar.push(`${maliyetiOlmayanStokluKart} stoklu kartın birim maliyeti yok; stok değerine girmedi.`);
  if (dovizMaliyetliKart > 0) uyarilar.push(`${dovizMaliyetliKart} stoklu kartın maliyeti TL dışı (${[...dovizler].sort().join(', ')}); TL stok değerine girmedi.`);
  if (kaynagiBelirsizMaliyetliKart > 0) uyarilar.push(`${kaynagiBelirsizMaliyetliKart} kartın birim maliyeti kartta var ama son gece Mikro maliyet listesinden yazılmadı (elle girilmiş, Mikro dışı kart ya da bayat); stok değerinin ${yuvarla(kaynagiBelirsizStokDegeri, 2)} TL'si bu kartlardan.`);

  return {
    satirlar, depolar,
    bilgi: {
      okumaZamani: g.simdi.toISOString(), yil: g.yil,
      kartSayisi: kartKodlari.size, dokumdekiKart: satirlar.length, stokluKart, negatifStokluKart, maliyetiOlmayanStokluKart,
      dovizMaliyetliKart, kaynagiBelirsizMaliyetliKart, kaynagiBelirsizStokDegeri: yuvarla(kaynagiBelirsizStokDegeri, 2),
      stokDegeriToplami: yuvarla(stokDegeriToplami, 2), donemBasiDegeriToplami: yuvarla(donemBasiDegeriToplami, 2),
      donemBasiHesaplanamayanKart, hareketSayisi: g.hareketler.length, yilIciHareket, evrakTipiDagilimi,
      siniflandirilmayanHareket, kartsizHareket,
      alis: { miktar: yuvarla(alis.miktar, 4), tutar: yuvarla(alis.tutar, 2) },
      satis: { miktar: yuvarla(satis.miktar, 4), tutar: yuvarla(satis.tutar, 2) },
      kaynaklar: [
        'Stok kartı, bugünkü miktar ve birim maliyet: Cetpa `inventory` (miktar Mikro GenelAmacliMaliyetListesiV2\'den her gece 03:20; maliyetin kaynağı «Maliyet Kaynağı» sütununda).',
        'Depo dağılımı: Cetpa `warehouseItems.depoBreakdown` (Mikro stok hareketlerinden; her gece).',
        'Alış / satış miktar ve tutar, son alış: Cetpa `inventoryMovements` (Mikro STOK_HAREKETLERI). İptal edilenler ayıklanır: son 90 gün her gece, öncesi ayın 1\'inde; Mikro\'dan SİLİNEN satır aynada kalır.',
        ...(g.faturaToplamlari?.size ? ['Satır netinin hakemi (fatura başlık toplamı): Cetpa `mikroFaturalar` (Mikro CARI_HESAP_HAREKETLERI).'] : []),
      ],
      yontem: [
        'Birim maliyet: stok kartının maliyet alanı. «Mikro maliyet listesi» yalnız son gece işinin Mikro\'dan yazdığı değerle AYNI olan karttadır (MaliyetBedeli TOPLAM ÷ miktar); değilse «stok kartı (Mikro\'dan doğrulanmadı)». Yöntemin Mikro\'daki adı (FIFO / ağırlıklı ortalama): ölçülmedi.',
        'Kartta maliyet yoksa: yıl içi alışların ağırlıklı ortalaması (net tutar ÷ miktar). Maliyeti TL dışı kart TL stok değerine girmez.',
        'Tutarlar KDV HARİÇ. Satır neti satırın KDV\'siyle (başlığı olan faturada başlık toplamıyla) sağlanır; sağlanamayan satırda sth_tutar − Σsth_iskonto alınır ve sayılır. Masraf (Σsth_masraf) eklenir; neti doğrudan KDV\'den türeyen satırda eklenmez. KDV (sth_vergi) dâhil değil.',
        'Sınıflandırma (evrak tipi / yön / sth_normal_iade): 3 / giriş / normal = alış; 4 / çıkış / normal = satış; 4 / çıkış / iade = alış iadesi (alıştan düşer); 3 / giriş / iade = satış iadesi (satıştan düşer). Bunların dışındaki her satır (depo transferi dâhil) sınıflandırılmaz.',
        `Dönem başı miktar (31.12.${g.yil - 1}) = bugünkü miktar − ${g.yil} başından bugüne girişler + çıkışlar.`,
      ],
      uyarilar, kaliciUyariSayisi: kalici.length,
    },
  };
}
