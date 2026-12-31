/**
 * musteriAnaliz.ts — Pano (DashboardPage) müşteri analizi panellerinin TEK hesabı
 * (Faz 3 5/n, grup "musteriAnaliz"). Test: `musteriAnaliz.test.ts` (önce yazıldı, kırmızı görüldü).
 *
 * ## NEDEN VAR — sahte kesinlik siteleri (DashboardPage.tsx, taşımadan önceki satırlar)
 *
 *  • ~1325/1334 **Phase 160 Müşteri Ödeme Davranışı**
 *      `custPay[name].totalPaid += o.totalPrice || 0;`
 *      `custUnpaid[name] = (custUnpaid[name] ?? 0) + (o.totalPrice || 0);`
 *      `Object.values(custPay).sort((a, b) => b.totalPaid - a.totalPaid)`
 *    Tutarı okunamayan sipariş ₺0 sayılıyordu: müşteri "hiç ödememiş" gibi listenin dibine
 *    düşüyor, "Ödenmemiş Alacak" kartı da gerçekte olduğundan küçük görünüyordu.
 *
 *  • ~1467-1468 **Phase 79 B2B vs Perakende Ciro**
 *      `b2bRev = filteredOrders.filter(...).reduce((s, o) => s + (o.totalPrice || 0), 0)`
 *      `b2bPct = Math.round((b2bRev / totalRev) * 100); retailPct = 100 - b2bPct;`
 *    Pay yüzdesi EKSİK bir toplamdan türetiliyordu; çubuk yine de %100 doluyordu.
 *
 *  • ~1514-1516 **Phase 106 Müşteri Tipine Göre Ciro (halka)** — aynı `|| 0` üç kez; halka
 *    dilimleri (`pct = s.rev / total106`), merkez rozeti ve üç ilerleme çubuğu kısmi toplamdan.
 *
 *  • ~1604 **Phase 124 Segment Kârlılığı**
 *      `segMap[type].revenue += o.totalPrice || 0;`
 *      `(inv ? itemCostTRY(inv, exchangeRates) : li.price * 0.6) * li.quantity`
 *      `margin = s.revenue > 0 ? Math.round(((revenue - cogs) / revenue) * 100) : 0`
 *      `maxRev = Math.max(...segs.map(s => s.revenue))`
 *    Üç ayrı uydurma: maliyeti bilinmeyen kalem için **%60 sabit maliyet oranı** (hiçbir veriye
 *    dayanmıyor); `itemCostTRY` kuru çevrilemeyen kalem için 0 döndüğünden o kalem sessizce
 *    "bedelsiz" olup marjı şişiriyordu; cirosu bilinmeyen segment "%0 marj" kırmızı rozeti alıyordu.
 *
 *  • ~2122 **Phase 77 En İyi Müşteriler**
 *      `custMap[k].revenue += o.totalPrice || 0;` · `maxRev = top5[0].revenue`
 *      `pct = Math.round((c.revenue / maxRev) * 100)`
 *    Ölçek çubuğu, bilinmeyeni ₺0 sayan bir tepe değere göre çiziliyordu.
 *
 * ## PARİTE (bilinen girdide sayı eskiyle birebir)
 * Tüm siparişlerin tutarı bilinen bir veri setinde ciro toplamları, yüzdeler, marj, ortalama
 * sipariş ve çubuk oranları eski blokların verdiği sayının AYNISI. Biçimlendirme (Math.round,
 * `fmtKpi`, '%') ÇAĞIRANDA kalır — bu modül ham sayı döner.
 *
 * ## İKİ SÖZLEŞME (src/utils/para.ts — karıştırma)
 *  • `ciro` / `tutar` alanları **EKRAN** toplamıdır (`ekranTutari`): bilinenlerin KISMİ toplamı;
 *    hiç bilinen yoksa NaN → ekranda '—'. Yanına `tutarsiz*` sayacı gelir ("N kayıt tutarsız").
 *  • `yuzde`, `marjYuzde`, `ortalamaSiparis`, `barOrani` ve `kar`/`maliyet` **TÜRETMEDİR**
 *    (`tamTutar`): tek girdi bile bilinmiyorsa hesaplanmaz (`null` / NaN) ve ekranda yüzde
 *    çubuğu/rozet ÇİZİLMEZ.
 *
 * ## BİLİNÇLİ FARKLAR
 *  1. **%60 uydurma maliyet oranı kaldırıldı.** Segment marjı `siparisKarlilik.siparisKarliligi`
 *     üzerinden gelir: bir kalemin maliyeti bilinmiyorsa o siparişin maliyeti NaN, dolayısıyla
 *     segmentin marjı hesaplanmaz. Ekran `maliyetsizSiparis` sayısını yazar.
 *  2. **Kalemin kendi `costPrice`'ı önce okunur**, stok kartı yalnız o yoksa. Eski blok kalemin
 *     kaydedilmiş maliyetini hiç okumuyor, doğrudan GÜNCEL stok kartına bakıyordu — sipariş anındaki
 *     maliyeti bugünün kartıyla değiştirmek geçmiş marjı kur/zam hareketi kadar kaydırıyordu.
 *     (Aynı sözleşme OrdersPage'de Faz 3 4/n ile kuruldu.)
 *  3. **Stok kartı maliyeti `itemCostTRY` ile DOĞRUDAN çözülmez.** `itemCostTRY` çevrilemeyen
 *     kalem için 0 döner (cost.ts'te belgeli) ve 0 "bedelsiz" demektir, "bilinmiyor" değil.
 *     Sayfa `kartMaliyetiTL` (null döner) kullanmalı; çözücü sözleşmesi `KalemMaliyetCozucu`.
 *  4. **Adı olmayan müşteriler TEK kovada** toplanır (`ad === null` → ekranda '—'). Phase 77
 *     `custMap[o.customerName]` yazıyordu: adı olmayan siparişler "undefined" adlı SAHTE bir
 *     müşteri üretiyordu. Phase 160 zaten `o.customerName || '—'` ile aynı şeyi yapıyordu.
 *  5. **Ölçek çubuğu, tepe değer kısmiyse çizilmez** (`barOrani === null`, `olcekGecerli`).
 *     Kısmi bir tepeye göre çizilen çubuk, alt satırları olduğundan uzun gösterir. İstisna: BİLİNEN
 *     ₺0 satır ölçekten bağımsız `barOrani: 0` alır (boş ray — `cubuk.cubukOrani`, 6b inceleme
 *     2026-09-25; "gerçek 0 = boş", taralı "bilinmiyor" değil).
 *  6. `tipSegmenti` boşluktan ibaret `customerType`'ı da 'Retail' sayar (eski `|| 'Retail'`
 *     yalnız boş dizgiyi yakalıyordu); tanınmayan DOLU değer aynen korunur, kendi satırını alır.
 *  7. **Marjın paydası KALEM cirosudur, başlık tutarı değil** — ekranda GÖRÜNÜR değişiklik
 *     (2026-09-19 hakem turunda tespit edildi; test fikstürleri başlık = kalem toplamı olduğu
 *     için farkı gizliyordu). Eski Phase 124 `(revenue − cogs) / revenue` hesabını başlık
 *     `totalPrice` üzerinden yapıyordu; maliyet ise kalemlerden geliyordu. Mikro faturasından
 *     türeyen siparişte başlık KDV DAHİLdir (`src/server/mikro/eslemeFatura.ts`), dolayısıyla
 *     eski marj ~KDV oranı kadar ŞİŞİKTİ. Örnek: başlık ₺120.000, kalem toplamı ₺100.000,
 *     maliyet ₺80.000 → eski %33,3, yeni %20. `ciro` alanı (ekranda gösterilen tutar) başlık
 *     tabanında KALDI — yalnız marjın paydası değişti.
 *
 * ## İPTAL (Cancelled) FİLTRESİ NEREDE — eski bloklarla birebir
 *  • `odemeDavranisi`  → iptalleri ELER (Phase 160 `if (... o.status === 'Cancelled') continue`).
 *  • `segmentKarliligi`→ iptalleri ELER (Phase 124 `continue`).
 *  • `enIyiMusteriler` → iptalleri ELER (kullanıcı kararı K2 «iptal ciroya girmez»; ciro ve sipariş adedi).
 *  • `segmentCirosu` → ELEMEZ (Phase 79/106 de elemiyordu). Listeyi çağıran süzer; sayfa bugün
 *    `filteredOrders` (Phase 79) ve `orders` (106) veriyor.
 *
 * ## 6c EKİ (2026-10-17, Faz 3 6/n Genel II) — ADDITIVE; yukarıdaki gövdelerin davranışı DEĞİŞMEDİ
 * ### `odemeYontemiSegmenti` (+ `ODEME_YONTEMI_BELIRTILMEMIS`, `OdemeYontemliSiparis`) — orkestratör kararı O3
 * Neden var — iki rapor bloğu ödeme yöntemini İKİ ayrı kopyayla segmentliyordu:
 *   • GenelBloklar2 P249: `(m.paymentMethod as string) || (m.payment as string) || (oc(currentLanguage).belirtilmemis)`
 *     — `payment` HAYALET alan (kodda yazıcısı yok); anahtar ÇEVRİLMİŞ metin (dil değişince anahtar değişir);
 *     `methodMap[method].rev += o.totalPrice || 0` tutarı bilinmeyeni ₺0 sayıyor; `totalRev249 > 0 ? … : 0` sahte "%0".
 *   • GenelBloklar4 P270: `… .paymentMethod || … .payment_method || 'Other'` — `payment_method` HAYALET; `'Other'` ile
 *     gerçek `'other'` İKİ ayrı satır oluyor; iptal süzgeci de yok. K14 genel kuralı ("aynı işi yapan çift paneller →
 *     kaldır") gereği bu panel KALKAR, GB2 paneli bu yardımcıya bağlanır — tek tanım burada.
 * Kural: YALNIZ kodda yazıcısı olan ENUM alan `paymentMethod` okunur (yazıcı `siparisler/odemeYontemi.odemeAlindiYamasi`;
 * "ödeme geri alındı" yaması `paymentMethod: null` yazar). Tanıma TEK liste `siparisler/odemeYontemi.ODEME_YONTEMLERI`
 * üzerinden `odemeYontemiMi` ile yapılır — burada ikinci bir yöntem listesi YOKTUR. `shopifyRaw.odemeYontemi` serbest
 * metindir (enum değil), OKUNMAZ: mağaza siparişi «belirtilmemiş» satırına düşer (parite). "Belirtilmemiş" bir SATIRDIR,
 * not değil (O3). `status` okumaz — K2 süzgeci çağıranda.
 * ### `segmentCirosu` 4 parametreli AŞIRI YÜK `{ tutarSec, anahtarsizSay? }` (+ `SegmentCiroSecenek`) — O10, O22
 * Neden var — GenelBloklar4 P495 kategori paneli KALEM listesini `li.category || 'Other'` + `(li.price || li.unitPrice || 0)
 * * (li.quantity || 1)` ile elle kovalıyordu (hayalet alan, uydurma kategori, `|| 0` / `|| 1`), payda ilk 7 kategorinin
 * toplamıydı (K21 ihlali); P238 şehir paneli şehri olmayan siparişi `if (!city) return;` ile SESSİZCE düşürüyordu.
 *   • Mevcut 3 parametreli imza, kısıtı ve davranışı AYNEN (DashboardPage'in iki çağrısı + `iptalHaric.degismez` metni).
 *   • 4 parametreli biçimde `O` KISITSIZDIR (kalem de geçer — `OrderLineItem` `SegmentSiparisi` ile ortak alan taşımaz)
 *     ve `tutarSec` ZORUNLUDUR (kalemin tutarı `stokSevkiyat.kalemTutari`'dır, `siparisTutari` değil). Genel toplam ve
 *     segment toplamı AYNI seçiciyle okunur (farklı seçici yüzdeleri 100'ün üstüne taşırdı — yarım düzeltme).
 *   • `anahtarsizSay: true` → `segmentle` `null` dönen kayıt hiçbir segmente girmez, `anahtarsiz`da SAYILIR ve yüzde
 *     paydasında KALIR. K21 "İlk N" paydası → kullanıcı: "Tüm ciro". Bayraksız `null` → throw (uydurma segment yok).
 *   • DEĞİŞMEZ: `Σ segmentler.siparisSayisi + (anahtarsiz ? anahtarsiz.adet : 0) === siparisler.length`.
 *     `anahtarsiz.tutarsiz` üst düzey `tutarsiz`ın ALT KÜMESİDİR — çağıran ikisini TOPLAMAZ.
 * ### TRY dışı sipariş (O21) — ayrım ÇAĞIRANDA
 * Bu modül `dovizTutar` / `paraBirimi` OKUMAZ (kur çevrimi yok, sessiz ₺0 yok). TRY dışı mağaza siparişi (`totalPrice`
 * yazılmaz) buraya verilirse «tutarı bilinmeyen» sayılır; kalem düzeyinde daha kötüsü `kalemTutari` dövizli kalemin
 * `netTutar`ını TL sanıp toplar (kalemde birim yok). Çağıran `siparisler/magazaSiparisi.tryDisiMi` ile siparişi
 * `flatMap`'ten ÖNCE ayırır, `dovizli` sayısını kendi notunda verir.
 *
 * Saf modül: React/DB yok, kullanıcı metni yok (dil ve biçim çağıranda).
 */
import { toplaBilinen, ekranTutari, tamTutar, sayiSirala } from '../para';
import { olcekReferansi, cubukOrani, type CubukSatiri } from './cubuk';
import { siparisTutari, odemeTakipli, siparisIptalMi, type SiparisTutarAlanlari } from '../siparis';
import type { SiparisKarlilik } from '../siparisler/siparisKarlilik';
import { odemeYontemiMi, type OdemeYontemi } from '../siparisler/odemeYontemi';
import { mfKaynaksizMi } from '../../lib/mfKaynagi';
import { mfKaynaksizSay, type MfKaynaksizDisi } from '../muhasebe/faturasizDisi';

/** Ciroya giren kayıt: işaretli kaynaksız MF DIŞARIDA (şartname «Mikro bağlantı B» B2, 2026-11-05; BH15 deseni — kapı işlevin
 *  içinde). Yalnız TUTAR toplamlarını süzer; `siparisSayisi` ham grup. Kaynak alanı olmayan kayıt (ör. sipariş kalemi) etkilenmez. */
const ciroya = <O,>(o: O): boolean => !mfKaynaksizMi(o as { source?: unknown; mfKaynaksiz?: unknown });

/* ── Yapısal girdi tipleri ────────────────────────────────────────────────────
 * Kanonik `Order`a BAĞLI DEĞİL (bkz. siparis.ts): bazı bileşenler kendi daraltılmış
 * sipariş arayüzünü tanımlıyor; her fonksiyon GERÇEKTEN okuduğu alanları ister. */

/** Ciro/segment hesaplarının okuduğu alanlar. */
export interface SegmentSiparisi extends SiparisTutarAlanlari {
  status?: string;
  /** Kaynaksız MF kapısı (`ciroya`) okur. */
  source?: string;
  mfKaynaksiz?: unknown;
}

/** Müşteri kırılımının okuduğu alanlar. */
export interface MusteriSiparisi extends SegmentSiparisi {
  customerName?: unknown;
  paid?: boolean;
  source?: string;
}

/** `customerType` okuyan segmentleyicilerin girdisi. */
export interface TipliSiparis {
  customerType?: unknown;
}

/** `paymentMethod` okuyan segmentleyicinin girdisi — yapısal (src/types.ts `Order.paymentMethod` uyar). */
export interface OdemeYontemliSiparis {
  paymentMethod?: unknown;
}

/* ── Segment anahtarları ──────────────────────────────────────────────────── */

/**
 * Phase 124'ün `o.customerType || 'Retail'` kuralı: dolu bir değer AYNEN korunur
 * (tanınmayan tip kendi satırını alır), boş/boşluk/metin olmayan → 'Retail'.
 */
export function tipSegmenti(o: TipliSiparis): string {
  const t = typeof o.customerType === 'string' ? o.customerType.trim() : '';
  return t === '' ? 'Retail' : t;
}

/** Phase 106'nın üç kovası: B2B / Dealer / geri kalan her şey (boş dâhil). */
export function donutSegmenti(o: TipliSiparis): 'B2B' | 'Dealer' | 'Retail' {
  const t = tipSegmenti(o);
  return t === 'B2B' ? 'B2B' : t === 'Dealer' ? 'Dealer' : 'Retail';
}

/** Phase 79'un iki kovası: B2B / B2B olmayan (etiketi sayfa koyar: "Perakende"). */
export function b2bSegmenti(o: TipliSiparis): 'B2B' | 'Diger' {
  return tipSegmenti(o) === 'B2B' ? 'B2B' : 'Diger';
}

/** Ödeme yöntemi girilmemiş siparişin segment ANAHTARI. Ekran etiketini SAYFA koyar: `oc(dil).belirtilmemis`. */
export const ODEME_YONTEMI_BELIRTILMEMIS = 'belirtilmemis';

/**
 * Siparişin ödeme yöntemi segmenti (6c eki, O3). YALNIZ kodda yazıcısı olan ENUM alan okunur (`paymentMethod`);
 * `payment` / `payment_method` hayalet alanlardır (yazıcı yok), `shopifyRaw.odemeYontemi` serbest metindir
 * (enum değil) — ikisi de OKUNMAZ.
 * Kırpılmış değer `odemeYontemiMi` ile tanınırsa (TEK liste: `utils/siparisler/odemeYontemi.ts` `ODEME_YONTEMLERI`)
 * AYNEN döner; boş / boşluk / null / metin olmayan / listede OLMAYAN → `ODEME_YONTEMI_BELIRTILMEMIS`.
 * "Belirtilmemiş" bir SATIRDIR (parite), not değil: payı tüm ciro içinde görünür. Gerçek `'other'` kendi satırıdır.
 */
export function odemeYontemiSegmenti(o: OdemeYontemliSiparis): OdemeYontemi | typeof ODEME_YONTEMI_BELIRTILMEMIS {
  const y: unknown = typeof o.paymentMethod === 'string' ? o.paymentMethod.trim() : o.paymentMethod;
  return odemeYontemiMi(y) ? y : ODEME_YONTEMI_BELIRTILMEMIS;
}

/* ── Ortak yardımcılar ────────────────────────────────────────────────────── */

/** Müşteri adı — dolu metin değilse `null` (ekranda '—'); tüm adsızlar TEK kovada toplanır. */
function musteriAdi(o: { customerName?: unknown }): string | null {
  return typeof o.customerName === 'string' && o.customerName.trim() !== '' ? o.customerName : null;
}

/* Ölçek çubuğu kuralı (`CubukSatiri` / `olcekReferansi` / `cubukOrani`) BURADAN ÇIKARILDI
 * (2026-09-19 hakem turu): aynı sayfadaki "En Çok Satan Ürünler" paneli kendi, ÇELİŞEN
 * kuralını kuruyordu (kısmi tepeden ölçek + kısmi satırdan çubuk). Kural artık iki modülün
 * de okuduğu tek kaynakta: `./cubuk` (yorumlar da oraya taşındı). */

/** Listeyi anahtara göre kovalara ayırır; kova sırası ilk görülme sırasıdır. */
function kovala<O, K>(liste: readonly O[], anahtar: (o: O) => K): Map<K, O[]> {
  const kovalar = new Map<K, O[]>();
  for (const o of liste) {
    const k = anahtar(o);
    const mevcut = kovalar.get(k);
    if (mevcut) mevcut.push(o); else kovalar.set(k, [o]);
  }
  return kovalar;
}

/* ────────────────────────────────────────────────────────────────────────────
 * Phase 160 — Müşteri ödeme davranışı
 * ──────────────────────────────────────────────────────────────────────────── */

/** Bir müşterinin ekrana giden tutarı + kaç kaydının tutarının bilinmediği. */
export interface MusteriTutari {
  /** Dolu ad ya da `null` (ekranda '—'). */
  ad: string | null;
  /** EKRAN toplamı: bilinenlerin kısmi toplamı; hiç bilinen yoksa NaN → '—'. */
  tutar: number;
  siparisSayisi: number;
  /** Tutarı bilinmeyen sipariş sayısı — ekran "N kayıt tutarsız" der. */
  tutarsizSiparis: number;
}

export interface OdemeDavranisiSonucu {
  /** En çok ödeme yapanlar (azalan; tutarı bilinmeyen müşteri SONDA). */
  odeyenler: MusteriTutari[];
  /** Ödenmemiş alacak — yalnız ödemesi Cetpa'da izlenen siparişler (`odemeTakipli`). */
  borclular: MusteriTutari[];
  /** Ödenmiş tarafta tutarı bilinmeyen sipariş sayısı (kart geneli). */
  odeyenTutarsiz: number;
  /** Alacak tarafında tutarı bilinmeyen sipariş sayısı (kart geneli). */
  borcluTutarsiz: number;
}

function musteriKirilimi<O extends MusteriSiparisi>(siparisler: readonly O[], n: number): { satirlar: MusteriTutari[]; tutarsiz: number } {
  const kovalar = kovala(siparisler, musteriAdi);
  const satirlar: MusteriTutari[] = [];
  let tutarsiz = 0;
  for (const [ad, grup] of kovalar) {
    const t = toplaBilinen(grup.filter(ciroya), siparisTutari);
    tutarsiz += t.bilinmeyen;
    satirlar.push({ ad, tutar: ekranTutari(t), siparisSayisi: grup.length, tutarsizSiparis: t.bilinmeyen });
  }
  satirlar.sort((a, b) => sayiSirala(a.tutar, b.tutar, true));
  return { satirlar: satirlar.slice(0, n), tutarsiz };
}

/**
 * Phase 160: en çok ödeme yapanlar + ödenmemiş alacak.
 * İptal edilen siparişler her iki tarafta da elenir (eski blokla aynı); alacak tarafında
 * ayrıca Mikro kaynaklı kayıtlar elenir — onların tahsilat gerçeği Mikro cari hesapta yaşar.
 */
export function odemeDavranisi<O extends MusteriSiparisi>(siparisler: readonly O[], n = 5): OdemeDavranisiSonucu {
  const canli = siparisler.filter(o => o.status !== 'Cancelled');
  const odenen = musteriKirilimi(canli.filter(o => o.paid === true), n);
  const borc = musteriKirilimi(canli.filter(o => o.paid !== true && odemeTakipli(o)), n);
  return {
    odeyenler: odenen.satirlar,
    borclular: borc.satirlar,
    odeyenTutarsiz: odenen.tutarsiz,
    borcluTutarsiz: borc.tutarsiz,
  };
}

/* ────────────────────────────────────────────────────────────────────────────
 * Phase 79 + Phase 106 — Segment cirosu ve pay yüzdeleri
 * ──────────────────────────────────────────────────────────────────────────── */

export interface SegmentCiro {
  anahtar: string;
  /** EKRAN toplamı (kısmi olabilir; hiç bilinen yoksa NaN → '—'). Siparişi yoksa gerçek 0. */
  ciro: number;
  /** Bu segmentte tutarı bilinmeyen sipariş sayısı. */
  tutarsiz: number;
  siparisSayisi: number;
  /**
   * Genel toplamdaki pay (%), HAM (yuvarlama çağıranda). TÜRETME: genel toplamın TAMAMI
   * bilinmiyorsa ya da 0 ise `null` → dilim/çubuk/rozet ÇİZİLMEZ.
   */
  yuzde: number | null;
}

export interface SegmentCiroSonucu {
  /** `anahtarlar` verildiyse o sırada (eksikler 0 ciroyla dâhil); yoksa azalan ciroya göre. */
  segmentler: SegmentCiro[];
  /** EKRAN geneli — kısmi olabilir; hiç bilinen yoksa NaN. */
  toplam: number;
  /** TÜRETME geneli — tek tutar bile bilinmiyorsa NaN. Yüzdelerin paydası budur. */
  tamToplam: number;
  /** Tutarı bilinmeyen sipariş sayısı (genel). */
  tutarsiz: number;
  /** Yüzdeler hesaplanabildi mi? (`tamToplam` sonlu ve > 0) */
  yuzdelerGecerli: boolean;
  /** Halkanın merkezine yazılan en büyük segment; cirosu bilinmiyorsa `null`. */
  enBuyuk: SegmentCiro | null;
  /** B2: girdide ciroya GİRMEYEN işaretli kaynaksız MF (işlev iptal elemez; çağıranlar iptali dışarıda eler). */
  kaynaksizDisi: MfKaynaksizDisi;
  /**
   * YALNIZ 4 parametreli biçimde `anahtarsizSay: true` iken VAR (3 parametreli çağrının sonuç şekli DEĞİŞMEZ).
   * `segmentle`ın `null` döndürdüğü kayıtlar: hiçbir segmente girmez, yüzde paydasında (`tamToplam`) KALIR.
   * `ciro` EKRAN toplamıdır (`ekranTutari`); `tutarsiz` üst düzey `tutarsiz`ın ALT KÜMESİDİR — ikisi TOPLANMAZ.
   */
  anahtarsiz?: { adet: number; ciro: number; tutarsiz: number };
}

/** `segmentCirosu`'nun 4 parametreli biçiminin seçeneği (6c eki, O10). */
export interface SegmentCiroSecenek<O> {
  /** Tutar seçicisi — ZORUNLU; genel toplam VE segment toplamı AYNI seçiciyle okunur. Bilinmeyen → NaN/null/undefined. */
  tutarSec: (o: O) => unknown;
  /**
   * true → `segmentle` `null` dönerse kayıt HİÇBİR segmente girmez, `anahtarsiz`da SAYILIR; genel toplama
   * (yüzde paydası) GİRER.
   * K21 "İlk N" paydası → kullanıcı: "Tüm ciro".
   */
  anahtarsizSay?: boolean;
}

/**
 * Phase 79 (`b2bSegmenti`) ve Phase 106 (`donutSegmenti`) için ciro dağılımı.
 * Pay yüzdesi TÜRETMEDİR: tek siparişin tutarı bile bilinmiyorsa hiçbir yüzde üretilmez —
 * eksik bir toplamdan çıkarılan "%100 B2B" sahte kesinliktir.
 *
 * (1) MEVCUT biçim — imza, kısıt ve davranış AYNEN.
 */
export function segmentCirosu<O extends SegmentSiparisi>(
  siparisler: readonly O[],
  segmentle: (o: O) => string,
  anahtarlar?: readonly string[],
): SegmentCiroSonucu;
/**
 * (2) 6c eki (O10) — kısıtsız `O` (sipariş KALEMİ de geçer), `tutarSec` ZORUNLU, segmentleyici `null` dönebilir
 * (yalnız `anahtarsizSay: true` ile; bayraksız `null` → throw). GenelBloklar4 kategori (kalem) ve şehir panelleri.
 */
export function segmentCirosu<O>(
  siparisler: readonly O[],
  segmentle: (o: O) => string | null,
  anahtarlar: readonly string[] | undefined,
  secenek: SegmentCiroSecenek<O>,
): SegmentCiroSonucu;
export function segmentCirosu<O>(
  siparisler: readonly O[],
  segmentle: (o: O) => string | null,
  anahtarlar?: readonly string[],
  secenek?: SegmentCiroSecenek<O>,
): SegmentCiroSonucu {
  // `secenek` yokken çağrı (1) numaralı aşırı yükten gelir; o biçim `O`'yu `SegmentSiparisi`'ne kısıtlar.
  // Genel toplam ve segment toplamı AYNI seçiciyi okur (farklı seçici yüzdeleri 100'ün üstüne taşırdı).
  const sec: (o: O) => unknown = secenek ? secenek.tutarSec : (o => siparisTutari(o as SiparisTutarAlanlari));
  const genel = toplaBilinen(siparisler.filter(ciroya), sec);
  const toplam = ekranTutari(genel);
  const tamToplam = tamTutar(genel);
  const yuzdelerGecerli = Number.isFinite(tamToplam) && tamToplam > 0;

  // Anahtarsız (`null`) kayıtlar metin kovalarından AYRILIR: `anahtarlar` yolu ve serbest yol yalnız METİN anahtar görür,
  // `enBuyuk` anahtarsızı ASLA seçmez. Kova sırası (ilk görülme) metin anahtarları için AYNEN korunur.
  const kovalar = new Map<string, O[]>();
  let anahtarsizlar: O[] = [];
  for (const [k, g] of kovala(siparisler, segmentle)) {
    if (k === null) anahtarsizlar = g; else kovalar.set(k, g);
  }
  if (anahtarsizlar.length > 0 && secenek?.anahtarsizSay !== true) {
    throw new Error('segmentCirosu: segmentle null döndü ama anahtarsizSay verilmedi');
  }
  const yap = (anahtar: string, grup: readonly O[]): SegmentCiro => {
    const t = toplaBilinen(grup.filter(ciroya), sec);
    const ciro = ekranTutari(t);
    return {
      anahtar,
      ciro,
      tutarsiz: t.bilinmeyen,
      siparisSayisi: grup.length,
      yuzde: yuzdelerGecerli && Number.isFinite(ciro) ? (ciro / tamToplam) * 100 : null,
    };
  };

  let segmentler: SegmentCiro[];
  if (anahtarlar) {
    // Sabit sıra (halka efsanesi/çubuk sırası sayfada sabit): istenen anahtarlar önce,
    // beklenmedik bir tip çıkarsa sonuna azalan ciroyla eklenir — sessizce YUTULMAZ.
    const kalanlar = [...kovalar.keys()].filter(k => !anahtarlar.includes(k));
    segmentler = [
      ...anahtarlar.map(k => yap(k, kovalar.get(k) ?? [])),
      ...kalanlar.map(k => yap(k, kovalar.get(k) ?? [])).sort((a, b) => sayiSirala(a.ciro, b.ciro, true)),
    ];
  } else {
    segmentler = [...kovalar.entries()].map(([k, g]) => yap(k, g)).sort((a, b) => sayiSirala(a.ciro, b.ciro, true));
  }

  let enBuyuk: SegmentCiro | null = null;
  for (const s of segmentler) {
    if (enBuyuk === null || sayiSirala(s.ciro, enBuyuk.ciro, true) < 0) enBuyuk = s;
  }
  if (enBuyuk !== null && !Number.isFinite(enBuyuk.ciro)) enBuyuk = null;

  const sonuc: SegmentCiroSonucu = { segmentler, toplam, tamToplam, tutarsiz: genel.bilinmeyen, yuzdelerGecerli, enBuyuk,
    // `ciroya` ile aynı yapısal okuma (O kısıtsız genel tür; aşırı yükler `SegmentSiparisi` verir).
    kaynaksizDisi: mfKaynaksizSay(siparisler as readonly { source?: unknown; mfKaynaksiz?: unknown; totalPrice?: unknown }[]) };
  // `anahtarsiz` alanı bayrağa göre ya HİÇ konmaz (3 parametreli çağrının sonuç şekli aynen) ya da TAM konur.
  if (secenek?.anahtarsizSay === true) {
    const a = toplaBilinen(anahtarsizlar.filter(ciroya), sec);
    sonuc.anahtarsiz = { adet: anahtarsizlar.length, ciro: ekranTutari(a), tutarsiz: a.bilinmeyen };
  }
  return sonuc;
}

/* ────────────────────────────────────────────────────────────────────────────
 * Phase 77 — En iyi müşteriler
 * ──────────────────────────────────────────────────────────────────────────── */

export interface MusteriCiro extends CubukSatiri {
  ad: string | null;
  siparisSayisi: number;
  /** Ölçek çubuğunun genişliği (%); ölçek ya da satır kısmiyse `null` → çubuk çizilmez. */
  barOrani: number | null;
}

export interface EnIyiMusterilerSonucu {
  /** Azalan ciro; tutarı bilinmeyen müşteri SONDA. En fazla `n` satır. */
  musteriler: MusteriCiro[];
  /** Çubuk ölçeği güvenilir mi? false ise pozitif/kısmi satırların çubuğu çizilmez (tepe değer kısmi/bilinmiyor);
   *  bilinen ₺0 satır yine `barOrani: 0` (boş ray) alır. */
  olcekGecerli: boolean;
  /** Tutarı bilinmeyen sipariş sayısı (liste geneli). */
  tutarsiz: number;
  /** B2: girdi listesinde ciroya GİRMEYEN işaretli kaynaksız MF (iptal olanlar hariç) — Pano P77 notu. */
  kaynaksizDisi: MfKaynaksizDisi;
}

/**
 * Phase 77: cirosu en yüksek müşteriler. İptal edilen sipariş satış DEĞİLDİR (K2): ciroya ve `siparisSayisi`na
 * girmez; yalnız iptal siparişi olan müşteri listede yer almaz.
 */
export function enIyiMusteriler<O extends MusteriSiparisi>(siparisler: readonly O[], n = 5): EnIyiMusterilerSonucu {
  const canli = siparisler.filter(o => !siparisIptalMi(o));
  const kovalar = kovala(canli, musteriAdi);
  const satirlar: Omit<MusteriCiro, 'barOrani'>[] = [];
  let tutarsiz = 0;
  for (const [ad, grup] of kovalar) {
    const t = toplaBilinen(grup.filter(ciroya), siparisTutari);
    tutarsiz += t.bilinmeyen;
    satirlar.push({ ad, ciro: ekranTutari(t), siparisSayisi: grup.length, tutarsizSiparis: t.bilinmeyen });
  }
  satirlar.sort((a, b) => sayiSirala(a.ciro, b.ciro, true));
  const ilkN = satirlar.slice(0, n);
  const referans = olcekReferansi(ilkN);
  return {
    musteriler: ilkN.map(s => ({ ...s, barOrani: cubukOrani(s, referans) })),
    olcekGecerli: Number.isFinite(referans),
    tutarsiz,
    kaynaksizDisi: mfKaynaksizSay(canli),
  };
}

/* ────────────────────────────────────────────────────────────────────────────
 * Phase 124 — Segment kârlılığı
 * ──────────────────────────────────────────────────────────────────────────── */

export interface SegmentKar extends CubukSatiri {
  anahtar: string;
  siparisSayisi: number;
  /** Segmentin COGS'u — TÜRETME: tek siparişin maliyeti bile bilinmiyorsa NaN. */
  maliyet: number;
  /** ciro − maliyet (kalem tabanlı) — biri bilinmiyorsa NaN. */
  kar: number;
  /** Ham marj yüzdesi; `null` → rozet ve renk ÇİZİLMEZ ('—'). */
  marjYuzde: number | null;
  /** Ortalama sipariş tutarı — TÜRETME: tek tutar bile bilinmiyorsa `null`. */
  ortalamaSiparis: number | null;
  /** Maliyeti çıkarılamayan sipariş sayısı — ekran "N siparişin maliyeti bilinmiyor" der. */
  maliyetsizSiparis: number;
  /** Çubuk genişliği (%); ölçek ya da satır kısmiyse `null`. */
  barOrani: number | null;
}

export interface SegmentKarSonucu {
  /** Azalan ciro (eski `sort((a,b) => b.revenue - a.revenue)`); cirosu bilinmeyen segment SONDA. */
  segmentler: SegmentKar[];
  /** Çubuk ölçeği güvenilir mi? */
  olcekGecerli: boolean;
  /** B2: iptal hariç girdide ciro / kâra GİRMEYEN işaretli kaynaksız MF — Pano P124 notu. */
  kaynaksizDisi: MfKaynaksizDisi;
}

/**
 * Phase 124: segment bazlı ciro / maliyet / marj.
 *
 * `karHesapla` siparişin kârlılığını verir; sayfa bunu `siparisKarlilik.siparisKarliligi` ile
 * kurar (maliyet çözücüsü stok kartından gelir ve BİLİNMEYENİ `null` bildirmelidir —
 * `itemCostTRY` 0 döndüğü için doğrudan kullanılamaz; `kartMaliyetiTL` kullanılır).
 * Maliyet tek yerden gelsin diye burada ikinci bir COGS kopyası YAZILMAZ.
 *
 * Gösterilen `ciro` başlık tutarından (`siparisTutari`) gelir — Phase 79/106/77 ile aynı taban,
 * eski blokla parite. Marj ise TAMAMEN kalem tabanında (`siparisKarliligi.ciro` / `.maliyet`)
 * hesaplanır: kârın iki tarafı aynı tabanda olmak zorundadır (bkz. siparisKarlilik.ts).
 */
export function segmentKarliligi<O extends SegmentSiparisi>(
  siparisler: readonly O[],
  segmentle: (o: O) => string,
  karHesapla: (o: O) => SiparisKarlilik,
): SegmentKarSonucu {
  const canli = siparisler.filter(o => o.status !== 'Cancelled');
  const kovalar = kovala(canli, segmentle);

  const segmentler: SegmentKar[] = [...kovalar.entries()].map(([anahtar, grup]) => {
    // Ciro, kâr ve ortalama ciroya giren gruptan (kaynaksız MF dışarıda); `siparisSayisi` ham grup.
    const ciroGrubu = grup.filter(ciroya);
    const t = toplaBilinen(ciroGrubu, siparisTutari);
    const tam = tamTutar(t);
    const karlar = ciroGrubu.map(karHesapla);

    const maliyet = tamTutar(toplaBilinen(karlar, k => k.maliyet));
    const kalemCirosu = tamTutar(toplaBilinen(karlar, k => k.ciro));
    const kar = tamTutar(toplaBilinen(karlar, k => k.kar));

    return {
      anahtar,
      ciro: ekranTutari(t),
      tutarsizSiparis: t.bilinmeyen,
      siparisSayisi: grup.length,
      maliyet,
      kar,
      marjYuzde: Number.isFinite(kar) && Number.isFinite(kalemCirosu) && kalemCirosu > 0
        ? (kar / kalemCirosu) * 100
        : null,
      ortalamaSiparis: Number.isFinite(tam) && ciroGrubu.length > 0 ? tam / ciroGrubu.length : null,
      maliyetsizSiparis: karlar.reduce((s, k) => (Number.isFinite(k.maliyet) ? s : s + 1), 0),
      barOrani: null,   // ölçek tüm segmentler çıkınca belli olur (aşağıda doldurulur)
    };
  });

  segmentler.sort((a, b) => sayiSirala(a.ciro, b.ciro, true));
  const referans = olcekReferansi(segmentler);
  for (const s of segmentler) s.barOrani = cubukOrani(s, referans);

  return { segmentler, olcekGecerli: Number.isFinite(referans), kaynaksizDisi: mfKaynaksizSay(canli) };
}
