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
 *   • Bilinmeyen sayı 0 DEĞİL `null`dır (çekirdekte ve uç yanıtında `null`; indirilen dosyanın değer sütunlarında «bilinmiyor»).
 *   • Dönem başı miktar = bugünkü miktar − dönem yılının başından BUGÜNE girişler + çıkışlar (geçmiş yıl istenirse sonraki yılların
 *     hareketi de geri sarılır, SK5). Kartın bu aralıkta SINIFLANDIRILMAMIŞ hareketi varsa dönem başı HESAPLANMAZ (`null`) ve notta
 *     söylenir: o satırların stok etkisi bilinmiyor. Miktar ve stok değeri her zaman BUGÜNÜNDÜR (dönem sonunun değil).
 *   • Stok değeri yalnız miktar > 0 VE birim maliyet TL olarak biliniyorsa. Negatif stoklu ve maliyeti dövizli kart değerlenmez, sayılır.
 *   • «Mikro maliyet listesi» etiketi yalnız `mikroMaliyet === costPrice` olan karttadır; değilse «stok kartı (Mikro'dan doğrulanmadı)».
 *   • Dönem başı DEĞERİ bugünkü birim maliyetle çarpılır (31.12 maliyeti aynada yok) — `bilgi.uyarilar` bunu yazar.
 *   • Satılan malın maliyeti dökümde YOKTUR; toplamlardan türetilen bir «yaklaşık» formül de VERİLMEZ (SK3: dönem başı boş kart
 *     varken toplamlarla tutmuyor).
 *   • Maliyet yönteminin Mikro'daki adı (FIFO / ortalama) ÖLÇÜLMEDİ: `bilgi.yontem` «ölçülmedi» der.
 *
 * FATURADAN FIFO (SK10–SK13): Mikro'nun rakamı ve toplamı DEĞİŞMEZ; yanına alış faturalarından hesaplanan FIFO değeri AYRI alanlarda
 * eklenir, iki değer tek toplamda karıştırılmaz. LIFO yok: eldeki stok en eski katman olurdu, o da çoğunlukla maliyetsiz devirdir.
 * Ayna açılış / devir stoğunu taşımaz: karşılanmayan kısım değerlenmez. Katmanı eksik ya da belirsiz kartta FIFO hiç hesaplanmaz.
 * Alış iadesi (SK20–SK23): iade tarihinden önceki (aynı gün dâhil) en yakın tarihli alıştan geriye doğru düşülür; katmanın birim neti
 * korunur, iadenin tutarı kullanılmaz. İadenin hangi faturaya ait olduğu aynada yok: bu bir VARSAYIMDIR, kart notu, uyarı ve yöntem
 * maddesi böyle söyler. Önceki alışlarla karşılanmayan ya da okunamayan iade kartı kapatır. Varsayımla küçültülmüş katman yöntem
 * sınamasına (SK13) girmez.
 *
 * SAYIM (SK14, SK15): negatif stoklu ve maliyeti dövizli kart `sayim` ile işaretlenir; dövizli değer kendi para biriminde kalır.
 */
import { bilinenSayi } from '../../utils/para.js';
import { netCozumleri, satirMasrafi, type NetCozumleri } from '../../lib/stokFiyat.js';
import { SINIFLAR, hareketSinifi } from '../../lib/stokHareketSinifi.js';

// SK2 tablosu ortak modülde (`lib/stokHareketSinifi.ts`): Stok sayfası kartları da aynısını kullanır. Dışa aktarım adı korunur.
export { hareketSinifi };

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

/** Kartın neden sayım listesinde olduğu (SK14). */
export type SayimNedeni = 'negatif-stok' | 'dovizli-maliyet';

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
  /** FIFO (SK11): yalnız miktar > 0 kartta. Hesaplanmayan kartta üç sayı `null`, katman metni boş. */
  fifoKarsilanan: number | null;
  fifoDegeri: number | null;
  fifoBirimMaliyet: number | null;
  fifoKatmanlari: string;
  /** Boş dizi = sayım nedeni yok. */
  sayim: SayimNedeni[];
  /** Yalnız dövizli kartta (SK15): karttaki para birimi metni ve birim maliyet; TL'ye ÇEVRİLMEZ. */
  kartParaBirimi: string | null;
  kartMaliyeti: number | null;
  dovizDegeri: number | null;
  not: string;
}

/** SK12: FIFO toplamları. Sayaçlar yalnız stoklu (miktar > 0) kart satırları içindir; `enEskiAlisTarihi` aynanın bütününe bakar. */
export interface StokFifoOzeti {
  tamKart: number; tamDeger: number;
  kismiKart: number; kismiDeger: number;
  karsilanmayanKart: number;
  /** Alış iadesi YÜZÜNDEN (karşılanmayan ya da okunamayan iade) FIFO hesaplanmayan stoklu kart (SK22). */
  iadeliKart: number;
  eksikSatirliKart: number;
  /** İadesi alış katmanlarından düşülen stoklu kart: beş sayacın toplamının DIŞINDA (kart tam / kısmi / karşılanmayanda da sayılır). */
  iadeDusulenKart: number;
  kdvDogrulanamayanKart: number;
  enEskiAlisTarihi: string | null;
}

/** SK13: Mikro birim maliyetinin iki adayla (FIFO, alış ortalaması) karşılaştırması. Ölçümdür, hüküm değildir. */
export interface StokYontemSinamasi {
  sinanan: number; fifoyaYakin: number; ortalamayaYakin: number; ikisineDe: number; hicbirine: number;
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
  fifo: StokFifoOzeti;
  yontemSinamasi: StokYontemSinamasi;
  /** `sayim` dizisi boş olmayan dökümdeki kart sayısı. */
  sayilacakKart: number;
  /** Para birimi → dövizli değeri olan kartlar (SK15); TL toplamlarına girmez. */
  dovizToplamlari: Record<string, { kart: number; deger: number }>;
  yontem: string[];
  /** Önce KALICI uyarılar (her dökümde aynı), sonra veriye bağlı olanlar. */
  uyarilar: string[];
  /** `uyarilar`'ın başındaki kalıcı uyarı sayısı: ekran «N uyarı» derken yalnız veriye bağlı olanları sayar. */
  kaliciUyariSayisi: number;
}

export interface StokDokumu { satirlar: StokDokumSatiri[]; depolar: Array<{ no: string; ad: string }>; bilgi: StokDokumBilgisi }

const sayi = (x: unknown): number | null => (bilinenSayi(x) ? Number(x) : null);
const metin = (x: unknown): string => (typeof x === 'string' ? x.trim() : typeof x === 'number' ? String(x) : '');
export const yuvarla = (n: number, hane: number): number => { const c = 10 ** hane; return Math.round(n * c) / c; };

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

/**
 * Satır neti (SK1): Mikro'nun okuması `duz`; lib çözdüyse onun neti. Lib tutarı MUTLAK değerle çözer: eksi tutarlı satırda işaret tahmin
 * edilmez, Mikro'nun okuması kalır. Masraf: lib neti masrafsızdır, eklenir; 'faturaAltiKdvden' neti KDV ÷ oran'dır ve KDV matrahı
 * masrafı içerebilir, orada EKLENMEZ (çift sayılmaz). `c`, satırın `netCozumleri` sonucudur. Dönem maliyeti (`donemKarZarar.ts`) de bunu çağırır.
 */
export function cozulmusSatirNeti(h: Readonly<Record<string, unknown>>, c: ReturnType<NetCozumleri['get']>): { duz: number | null; net: number | null; kdvIleSaglandi: boolean } {
  const duz = satirNeti(h);
  let net = duz, kdvIleSaglandi = false;
  if (duz !== null && c && c.ok && Number(h.sth_tutar) >= 0) {
    net = c.net + (c.kaynak === 'faturaAltiKdvden' ? 0 : satirMasrafi(h));
    kdvIleSaglandi = c.kaynak !== 'dogrulanamadi';
  }
  return { duz, net, kdvIleSaglandi };
}

/** Bir alış katmanı (SK11). `net` KDV hariç satır (ya da birleşik satırlar) toplamı; birim net = net ÷ miktar. */
export interface FifoKatmani { tarih: string; seri: string; sira: string; miktar: number; net: number; kdvDogrulanmadi: boolean }

/** Aynı (tarih, seri, sıra) satırları TEK katmandır; sıra numarası boş olan satır birleştirilmez. Girdi değiştirilmez. */
export function katmanlariBirlestir<K extends FifoKatmani>(ham: readonly K[]): K[] {
  const sonuc: K[] = [];
  const anahtarli = new Map<string, K>();
  for (const k of ham) {
    const anahtar = k.sira ? JSON.stringify([k.tarih, k.seri, k.sira]) : null;
    const mevcut = anahtar === null ? undefined : anahtarli.get(anahtar);
    if (mevcut) { mevcut.miktar += k.miktar; mevcut.net += k.net; mevcut.kdvDogrulanmadi ||= k.kdvDogrulanmadi; continue; }
    const kopya = { ...k };
    sonuc.push(kopya);
    if (anahtar !== null) anahtarli.set(anahtar, kopya);
  }
  return sonuc;
}

/** Sıra numarası SAYI olarak; boş ya da sayı olmayan `null` (`Number('')` 0 verdiği için boşluk ayrıca denetlenir). */
const siraSayisi = (s: string): number | null => (s !== '' && Number.isFinite(Number(s)) ? Number(s) : null);

/** En yeni önce (girdi sırası kullanılmaz): tarih, sıra numarası (sayı; sayı olmayan en sonda), seri, birim net, miktar — hepsi azalan. */
export function yeniOnce(a: FifoKatmani, b: FifoKatmani): number {
  if (a.tarih !== b.tarih) return a.tarih < b.tarih ? 1 : -1;
  const x = siraSayisi(a.sira), y = siraSayisi(b.sira);
  if (x !== y) {
    if (x === null) return 1;
    if (y === null) return -1;
    return y - x;
  }
  // Birim net 6 haneye yuvarlanarak karşılaştırılır: iadeyle küçülen katmanda `net ÷ miktar` son basamakta oynar (3 yerine
  // 2,9999999999999996) ve eşit fiyatlı katmanlar arasında miktar anahtarına hiç gelinmezdi.
  return b.seri.localeCompare(a.seri, 'tr') || yuvarla(b.net / b.miktar, 6) - yuvarla(a.net / a.miktar, 6) || b.miktar - a.miktar;
}

/** Geçerli alış iadesi (SK20): yalnız tarih ve miktar; iadenin tutarı / neti kullanılmaz. */
interface AlisIadesi { tarih: string; miktar: number }

/** TEK iadeyi `sira` sırasındaki katmanlardan (YERİNDE) düşer; karşılanmayan miktarı döner. İade tarihinden SONRAKİ katmana dokunmaz,
 *  katmanın birim neti korunur. Dönem maliyeti (`donemKarZarar.ts`) de bunu çağırır. */
export function iadeyiDus(sira: readonly FifoKatmani[], iade: Readonly<AlisIadesi>): number {
  let kalan = iade.miktar;
  for (const k of sira) {
    if (kalan <= 0) break;
    if (k.tarih > iade.tarih || k.miktar <= 0) continue;
    const al = Math.min(kalan, k.miktar);
    const yeni = yuvarla(k.miktar - al, 4);
    k.net *= yeni / k.miktar;
    k.miktar = yeni;
    kalan = yuvarla(kalan - al, 4);
  }
  return kalan;
}

/**
 * İadeleri alış katmanlarından düşer (SK20): her iade, kendi tarihinden sonraki OLMAYAN katmanlardan en yeni önce; katmanın birim neti
 * korunur, miktarı 0'a inen katman listeden çıkar. İadelerden biri karşılanmıyorsa `null` (kalan devirden düşülmüş SAYILMAZ).
 * `katmanlar` YERİNDE küçültülür: yalnız `katmanlariBirlestir`'in döndürdüğü kopyalarla çağrılır.
 */
function iadeleriDus(katmanlar: FifoKatmani[], iadeler: readonly AlisIadesi[]): { katmanlar: FifoKatmani[]; dusulen: number } | null {
  // Sıra iadelerden önce BİR KEZ kurulur: `yeniOnce`'nin son anahtarı miktardır; küçülen katmanı yeniden sıralamak sonucu iade sırasına bağlardı.
  const sira = [...katmanlar].sort(yeniOnce);
  let dusulen = 0;
  for (const iade of iadeler) {
    if (iadeyiDus(sira, iade) > 0) return null;
    dusulen += iade.miktar;
  }
  return { katmanlar: katmanlar.filter(k => k.miktar > 0), dusulen: yuvarla(dusulen, 4) };
}

const KATMAN_TAVANI = 5;

/** Bugünkü miktarı katmanlara en yeniden eskiye dağıtır (SK11). Yalnız `miktar > 0` ile çağrılır. */
function fifoDoldur(miktar: number, katmanlar: readonly FifoKatmani[]) {
  let kalan = miktar, deger = 0, kullanilan = 0, kdvDogrulanmadi = false;
  const metinler: string[] = [];
  for (const k of [...katmanlar].sort(yeniOnce)) {
    if (kalan <= 0) break;
    const al = Math.min(kalan, k.miktar);
    const birim = k.net / k.miktar;
    deger += al * birim;
    kullanilan += al;
    kalan = yuvarla(kalan - al, 4);      // yuvarlanmazsa kayan nokta artığı fazladan bir katman daha kullanır
    kdvDogrulanmadi ||= k.kdvDogrulanmadi;
    const faturaNo = [k.seri, k.sira].filter(Boolean).join('-') || 'fatura no okunamadı';
    metinler.push(`${faturaNo} (${k.tarih}): ${yuvarla(al, 4)} × ${yuvarla(birim, 4)}`);
  }
  const hic = metinler.length === 0;
  const fazla = metinler.length - KATMAN_TAVANI;
  return {
    durum: hic ? 'karsilanmayan' as const : kalan === 0 ? 'tam' as const : 'kismi' as const,
    karsilanan: yuvarla(miktar - kalan, 4),
    deger: hic ? null : yuvarla(deger, 2),
    birim: hic ? null : yuvarla(deger / kullanilan, 4),
    katmanMetni: metinler.slice(0, KATMAN_TAVANI).join(' | ') + (fazla > 0 ? ` | … +${fazla} katman` : ''),
    kdvDogrulanmadi,
  };
}

/** SK13 yakınlık ölçüsü: fark en çok %1 (ya da 1 kuruş). İki yan 6 haneye yuvarlanır: tam sınırdaki fark (0,51 − 0,50) kayan
 *  noktada 0,01'den kıl payı büyük çıkar ve «yakın değil» sayılırdı. */
const yakinMi = (birimMaliyet: number, aday: number): boolean =>
  yuvarla(Math.abs(birimMaliyet - aday), 6) <= yuvarla(Math.max(0.01, aday * 0.01), 6);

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
  /** FIFO (SK11, SK20): bütün yılların geçerli alış katmanları ve alış iadeleri; okunamayan satır kartın FIFO'sunu kapatır. */
  katmanlar: FifoKatmani[];
  alisIadeleri: AlisIadesi[];
  okunamayanIadeVar: boolean;
  okunamayanAlisVar: boolean;
}
const bosToplam = (): KartToplami => ({ alisMiktari: 0, alisTutari: 0, satisMiktari: 0, satisTutari: 0, netGiris: 0, siniflandirilmayan: 0,
  sonrasiNet: 0, sonrasiSiniflandirilmayan: 0, yilIci: 0, sonAlis: null, katmanlar: [], alisIadeleri: [], okunamayanIadeVar: false, okunamayanAlisVar: false });

export function stokMaliyetDokumu(g: StokDokumGirdisi): StokDokumu {
  const toplamlar = new Map<string, KartToplami>();
  const evrakTipiDagilimi: Record<string, number> = {};
  let yilIciHareket = 0, siniflandirilmayanHareket = 0, sonrasiSiniflandirilmayan = 0, tarihsizHareket = 0;
  const cozum = netCozumleri(g.hareketler, g.faturaToplamlari ? { faturaToplamlari: g.faturaToplamlari } : undefined);
  let netiDuzeltilen = 0, netFarki = 0, kdvDogrulanamayan = 0;
  let enEskiAlisTarihi: string | null = null;

  for (const h of g.hareketler) {
    const kod = metin(h.sth_stok_kod);
    if (!kod) continue;
    const t = toplamlar.get(kod) ?? bosToplam();
    toplamlar.set(kod, t);
    const tarih = metin(h.sth_tarih).slice(0, 10);
    const evrakTipi = sayi(h.sth_evraktip);
    const miktar = sayi(h.sth_miktar);
    const sinif = hareketSinifi(h);
    const c = cozum.get(h);
    const { duz, net, kdvIleSaglandi } = cozulmusSatirNeti(h, c);
    // Son alış: bütün yıllar; YALNIZ «alış (+)» satırı (iade girmez), miktarı ve neti bilinen.
    if (sinif === 'alis' && miktar !== null && miktar > 0 && net !== null && tarih && (!t.sonAlis || tarih > t.sonAlis.tarih)) {
      t.sonAlis = { tarih, fiyat: yuvarla(net / miktar, 4) };
    }
    // FIFO (SK11): bütün yıllar, yıl süzgecinden ÖNCE. İptal satırını lib çözümü atlar (`c` yok): ne katman ne kapatma nedeni.
    if (c) {
      if (sinif === 'alisIadesi') {
        // İadede `c.ok`, tutar ve net ARANMAZ: miktarıyla düşülür. Miktarı 0 olan satır yalnız atlanır.
        if (miktar !== null && miktar > 0 && /^\d{4}-\d{2}-\d{2}$/.test(tarih)) t.alisIadeleri.push({ tarih, miktar });
        else if (miktar !== 0) t.okunamayanIadeVar = true;
      }
      else if (sinif === 'alis') {
        if (miktar !== null && miktar > 0 && /^\d{4}-\d{2}-\d{2}$/.test(tarih) && Number(h.sth_tutar) >= 0 && c.ok && net !== null && net >= 0) {
          t.katmanlar.push({ tarih, seri: metin(h.sth_evrakno_seri), sira: metin(h.sth_evrakno_sira), miktar, net, kdvDogrulanmadi: !kdvIleSaglandi });
          if (enEskiAlisTarihi === null || tarih < enEskiAlisTarihi) enEskiAlisTarihi = tarih;
        } else if (miktar !== 0) t.okunamayanAlisVar = true;      // miktarı 0 olan satır yalnız atlanır
      } else if (sinif === null && (evrakTipi === 3 || evrakTipi === 4)) t.okunamayanAlisVar = true;
    }
    const satirYili = /^\d{4}-\d{2}-\d{2}$/.test(tarih) ? Number(tarih.slice(0, 4)) : null;
    // Dönem yılından SONRAKİ hareket (SK5): yıl toplamlarına girmez; bugünkü miktar dönem başına geri sarılırken düşülür.
    if (satirYili !== null && satirYili > g.yil) {
      if (sinif === null || miktar === null) { t.sonrasiSiniflandirilmayan++; sonrasiSiniflandirilmayan++; }
      else t.sonrasiNet += SINIFLAR[sinif].stok * miktar;
      continue;
    }
    // Tarihi okunamayan satır (boş / biçimsiz) ne yıl içi ne sonrası sayılabilir; stok etkisi dönem başından düşülemez. Sessizce
    // atlanırsa kartın dönem başı DOLU ama yanlış çıkar (sahte kesinlik): sınıflandırılmayan sayılır, kartın dönem başı hesaplanmaz.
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
  const fifoOzeti: StokFifoOzeti = { tamKart: 0, tamDeger: 0, kismiKart: 0, kismiDeger: 0, karsilanmayanKart: 0, iadeliKart: 0,
    eksikSatirliKart: 0, iadeDusulenKart: 0, kdvDogrulanamayanKart: 0, enEskiAlisTarihi };
  const sinama: StokYontemSinamasi = { sinanan: 0, fifoyaYakin: 0, ortalamayaYakin: 0, ikisineDe: 0, hicbirine: 0 };
  const dovizToplamlari = new Map<string, { kart: number; deger: number }>();
  let sayilacakKart = 0;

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

    // FIFO (SK11, SK12, SK21): notu mevcut notların SONUNA eklenir; kart başına en çok bir FIFO notu, ilk tutan durum uygulanır.
    // Okunamayan alış iadeden ÖNCE gelir: katman listesi eksikken iade düşmenin anlamı yok.
    let fifo: ReturnType<typeof fifoDoldur> | null = null;
    if (miktar !== null && miktar > 0) {
      if (t.okunamayanAlisVar) { fifoOzeti.eksikSatirliKart++; notlar.push('okunamayan alış satırı var: FIFO katmanı eksik'); }
      else if (t.okunamayanIadeVar) { fifoOzeti.iadeliKart++; notlar.push('okunamayan alış iadesi satırı var: FIFO katmanı belirsiz'); }
      else {
        // Birleştirme her çağrıda kopya döndürür: aynı kodlu ikinci kart satırı küçültülmüş katmanı görmez.
        const dusum = iadeleriDus(katmanlariBirlestir(t.katmanlar), t.alisIadeleri);
        if (dusum === null) { fifoOzeti.iadeliKart++; notlar.push('alış iadesi önceki alışlarla karşılanmıyor: FIFO katmanı belirsiz'); }
        else {
          const { katmanlar } = dusum;
          const iadeDusuldu = t.alisIadeleri.length > 0;
          fifo = fifoDoldur(miktar, katmanlar);
          if (fifo.durum === 'karsilanmayan') fifoOzeti.karsilanmayanKart++;
          else if (fifo.deger !== null) {
            if (fifo.durum === 'tam') { fifoOzeti.tamKart++; fifoOzeti.tamDeger += fifo.deger; }
            else { fifoOzeti.kismiKart++; fifoOzeti.kismiDeger += fifo.deger; }
          }
          if (fifo.kdvDogrulanmadi) fifoOzeti.kdvDogrulanamayanKart++;
          if (iadeDusuldu) { fifoOzeti.iadeDusulenKart++; notlar.push(`alış iadesi en yakın tarihli alıştan düşüldü (varsayım): ${dusum.dusulen}`); }
          // SK13: kullanılmayanlar dâhil BÜTÜN katmanlar (ortalama adayı hepsinden hesaplanır). SK23: sınama ölçümdür, iadesi düşülen kart girmez.
          if (!iadeDusuldu && fifo.durum === 'tam' && fifo.birim !== null && birimMaliyet !== null && maliyetKaynagi === 'mikro-maliyet-listesi'
            && !katmanlar.some(x => x.kdvDogrulanmadi) && new Set(katmanlar.map(x => yuvarla(x.net / x.miktar, 4))).size >= 2) {
            const ortalama = katmanlar.reduce((n, x) => n + x.net, 0) / katmanlar.reduce((n, x) => n + x.miktar, 0);
            const f = yakinMi(birimMaliyet, fifo.birim), o = yakinMi(birimMaliyet, ortalama);
            sinama.sinanan++;
            if (f && o) sinama.ikisineDe++; else if (f) sinama.fifoyaYakin++; else if (o) sinama.ortalamayaYakin++; else sinama.hicbirine++;
          }
        }
      }
    }

    // Sayım işareti (SK14) ve dövizli kartın kendi para biriminde değeri (SK15).
    const sayim: SayimNedeni[] = [];
    if (miktar !== null && miktar < 0) sayim.push('negatif-stok');
    if (dovizli && miktar !== 0) sayim.push('dovizli-maliyet');
    if (sayim.length > 0) sayilacakKart++;
    const dovizDegeri = dovizli && miktar !== null && miktar > 0 ? yuvarla(miktar * kartMaliyeti, 2) : null;
    if (dovizDegeri !== null) {
      const onceki = dovizToplamlari.get(paraBirimi);
      if (onceki) { onceki.kart++; onceki.deger += dovizDegeri; }
      else dovizToplamlari.set(paraBirimi, { kart: 1, deger: dovizDegeri });
    }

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
      fifoKarsilanan: fifo ? fifo.karsilanan : null, fifoDegeri: fifo ? fifo.deger : null,
      fifoBirimMaliyet: fifo ? fifo.birim : null, fifoKatmanlari: fifo ? fifo.katmanMetni : '',
      sayim, kartParaBirimi: dovizli ? paraBirimi : null, kartMaliyeti: dovizli ? kartMaliyeti : null, dovizDegeri,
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
  if (g.yil < g.simdi.getFullYear()) uyarilar.push(`Bugünkü miktar ve stok değeri BUGÜNÜN durumudur (31.12.${g.yil} değil); ${g.yil} sonrasının hareketleri dönem başını geri sarmak ve FIFO katmanları için okundu; FIFO sütunları da BUGÜNÜNDÜR.`);
  if (tarihsizHareket > 0) uyarilar.push(`${tarihsizHareket} hareketin tarihi okunamadı; hangi yıla ait olduğu bilinmediği için sınıflandırılmadı ve kartının dönem başı miktarı hesaplanmadı.`);
  if (siniflandirilmayanHareket > 0) uyarilar.push(`${siniflandirilmayanHareket} yıl içi hareket sınıflandırılmadı (evrak tipi 3 / 4 dışı${digerTipler.length ? `: ${digerTipler.join(', ')}` : ''}, iade bayrağı okunamadı, yön evrak tipine uymuyor ya da miktarı / tutarı okunamadı).`);
  if (sonrasiSiniflandirilmayan > 0) uyarilar.push(`${g.yil} sonrasındaki ${sonrasiSiniflandirilmayan} hareket sınıflandırılmadı.`);
  if (donemBasiHesaplanamayanKart > 0) uyarilar.push(`${donemBasiHesaplanamayanKart} kartın dönem başı miktarı hesaplanmadı: sınıflandırılmayan hareketinin stok etkisi bilinmiyor.`);
  if (netiDuzeltilen > 0) uyarilar.push(`${netiDuzeltilen} yıl içi satırın neti Mikro'nun «tutar − iskonto» okumasından farklı: net satırın KDV'siyle (başlığı olan faturada başlık toplamıyla) sağlandı; fark toplam ${yuvarla(netFarki, 2)} TL. Ayrıntı: Fiyat Karşılaştırma ekranı.`);
  if (kdvDogrulanamayan > 0) uyarilar.push(`${kdvDogrulanamayan} yıl içi satırın neti KDV ile doğrulanamadı; Mikro'nun «tutar − iskonto» okuması olduğu gibi alındı.`);
  if (kartsizHareket > 0) uyarilar.push(`${kartsizHareket} yıl içi hareketin stok kartı bulunamadı; toplamlara girmedi.`);
  if (negatifStokluKart > 0) uyarilar.push(`${negatifStokluKart} kartın stoğu negatif; değerlenmedi.`);
  if (maliyetiOlmayanStokluKart > 0) uyarilar.push(`${maliyetiOlmayanStokluKart} stoklu kartın birim maliyeti yok; stok değerine girmedi.`);
  if (dovizMaliyetliKart > 0) uyarilar.push(`${dovizMaliyetliKart} stoklu kartın maliyeti TL dışı (${[...dovizler].sort().join(', ')}); TL stok değerine girmedi.`);
  if (kaynagiBelirsizMaliyetliKart > 0) uyarilar.push(`${kaynagiBelirsizMaliyetliKart} kartın birim maliyeti kartta var ama son gece Mikro maliyet listesinden yazılmadı (elle girilmiş, Mikro dışı kart ya da bayat); stok değerinin ${yuvarla(kaynagiBelirsizStokDegeri, 2)} TL'si bu kartlardan.`);
  const fifoEksikKarsilanan = fifoOzeti.kismiKart + fifoOzeti.karsilanmayanKart;
  const fifoHesaplanmayan = fifoOzeti.iadeliKart + fifoOzeti.eksikSatirliKart;
  if (fifoEksikKarsilanan > 0) uyarilar.push(`${fifoEksikKarsilanan} stoklu kartın stoğu alış faturalarıyla tam karşılanmıyor (devir ya da faturasız giriş); FIFO değeri yalnız karşılanan kısım içindir.`);
  if (fifoHesaplanmayan > 0) uyarilar.push(`${fifoHesaplanmayan} stoklu kartta FIFO hesaplanmadı (önceki alışlarla karşılanmayan ya da okunamayan alış iadesi, ya da okunamayan alış satırı).`);
  if (fifoOzeti.iadeDusulenKart > 0) uyarilar.push(`${fifoOzeti.iadeDusulenKart} stoklu kartta alış iadesi, iade tarihinden önceki (aynı gün dâhil) en yakın tarihli alış faturalarından geriye doğru düşüldü (iadenin hangi faturaya ait olduğu kayıtta yok: varsayımdır).`);
  if (fifoOzeti.kdvDogrulanamayanKart > 0) uyarilar.push(`${fifoOzeti.kdvDogrulanamayanKart} kartın FIFO değerinde neti KDV ile doğrulanamayan fatura satırı var.`);
  if (sayilacakKart > 0) uyarilar.push(`${sayilacakKart} kart sayım için işaretlendi («Sayım» sütunu).`);

  const sinamaMetni = sinama.sinanan === 0
    ? 'Mikro maliyetinin alış faturalarıyla karşılaştırması: karşılaştırılabilen kart yok.'
    : `Mikro maliyetinin alış faturalarıyla karşılaştırması (bir ölçümdür, hüküm değildir): ${sinama.sinanan} kart sınandı; yalnız FIFO birim maliyetine yakın ${sinama.fifoyaYakin}, yalnız alış ortalamasına yakın ${sinama.ortalamayaYakin}, ikisine de yakın ${sinama.ikisineDe}, hiçbirine yakın olmayan ${sinama.hicbirine}.`;

  return {
    satirlar, depolar,
    bilgi: {
      okumaZamani: g.simdi.toISOString(), yil: g.yil,
      kartSayisi: kartKodlari.size, dokumdekiKart: satirlar.length, stokluKart, negatifStokluKart, maliyetiOlmayanStokluKart,
      dovizMaliyetliKart, kaynagiBelirsizMaliyetliKart, kaynagiBelirsizStokDegeri: yuvarla(kaynagiBelirsizStokDegeri, 2),
      stokDegeriToplami: yuvarla(stokDegeriToplami, 2), donemBasiDegeriToplami: yuvarla(donemBasiDegeriToplami, 2),
      donemBasiHesaplanamayanKart, hareketSayisi: g.hareketler.length, yilIciHareket, evrakTipiDagilimi,
      siniflandirilmayanHareket, kartsizHareket,
      fifo: { ...fifoOzeti, tamDeger: yuvarla(fifoOzeti.tamDeger, 2), kismiDeger: yuvarla(fifoOzeti.kismiDeger, 2) },
      yontemSinamasi: sinama, sayilacakKart,
      dovizToplamlari: Object.fromEntries([...dovizToplamlari].map(([pb, d]) => [pb, { kart: d.kart, deger: yuvarla(d.deger, 2) }])),
      alis: { miktar: yuvarla(alis.miktar, 4), tutar: yuvarla(alis.tutar, 2) },
      satis: { miktar: yuvarla(satis.miktar, 4), tutar: yuvarla(satis.tutar, 2) },
      kaynaklar: [
        'Stok kartı, bugünkü miktar ve birim maliyet: Cetpa `inventory` (miktar Mikro GenelAmacliMaliyetListesiV2\'den her gece 03:20; maliyetin kaynağı «Maliyet Kaynağı» sütununda).',
        'Depo dağılımı: Cetpa `warehouseItems.depoBreakdown` (Mikro stok hareketlerinden; her gece).',
        'Alış / satış miktar ve tutar, son alış: Cetpa `inventoryMovements` (Mikro STOK_HAREKETLERI). İptal edilenler ayıklanır: son 90 gün her gece, öncesi ayın 1\'inde; Mikro\'dan SİLİNEN satır aynada kalır.',
        ...(g.faturaToplamlari?.size ? ['Satır netinin hakemi (fatura başlık toplamı): Cetpa `mikroFaturalar` (Mikro CARI_HESAP_HAREKETLERI).'] : []),
      ],
      yontem: [
        'Birim maliyet: stok kartının maliyet alanı. «Mikro maliyet listesi» yalnız son gece işinin Mikro\'dan yazdığı değerle AYNI olan karttadır (MaliyetBedeli TOPLAM ÷ miktar); değilse «stok kartı (Mikro\'dan doğrulanmadı)». Yöntemin Mikro\'daki adı (FIFO / ağırlıklı ortalama): ölçülmedi. ' + sinamaMetni,
        'Kartta maliyet yoksa: yıl içi alışların ağırlıklı ortalaması (net tutar ÷ miktar). Maliyeti TL dışı kart TL stok değerine girmez.',
        'Tutarlar KDV HARİÇ. Satır neti satırın KDV\'siyle (başlığı olan faturada başlık toplamıyla) sağlanır; sağlanamayan satırda sth_tutar − Σsth_iskonto alınır ve sayılır. Masraf (Σsth_masraf) eklenir; neti doğrudan KDV\'den türeyen satırda eklenmez. KDV (sth_vergi) dâhil değil.',
        'Sınıflandırma (evrak tipi / yön / sth_normal_iade): 3 / giriş / normal = alış; 4 / çıkış / normal = satış; 4 / çıkış / iade = alış iadesi (alıştan düşer); 3 / giriş / iade = satış iadesi (satıştan düşer). Bunların dışındaki her satır (depo transferi dâhil) sınıflandırılmaz.',
        `Dönem başı miktar (31.12.${g.yil - 1}) = bugünkü miktar − ${g.yil} başından bugüne girişler + çıkışlar.`,
        'FIFO sütunları (kart maliyetinden ayrıdır, stok değeri toplamına karışmaz): bütün yılların alış faturaları bugünkü miktara en yeni faturadan geriye doğru dağıtılır. Alış iadesi, iade tarihinden önceki (aynı gün dâhil) en yakın tarihli alış faturasından geriye doğru düşülür (iadenin hangi faturaya ait olduğu kayıtta yok: varsayımdır). Önceki alışlarla karşılanmayan ya da okunamayan alış iadesi olan, ya da okunamayan alış satırı olan kartta hesaplanmaz; devirden kalan (alış faturasıyla karşılanmayan) kısım değerlenmez. FIFO sütunları BUGÜNÜNDÜR.',
        'İndirilen dosyada (yalnız dosya için geçerlidir) değer sütunlarında boş hücre yoktur: «bilinmiyor», değerin okunamadığı ya da hesaplanamadığı anlamına gelir. Açıklama sütunlarında (Stok Kodu, Stok Adı, Birim, Grup, FIFO Katmanları, Sayım, Dövizli Maliyet, Not) boş hücre, yazılacak bir şey olmadığı anlamına gelir.',
      ],
      uyarilar, kaliciUyariSayisi: kalici.length,
    },
  };
}
