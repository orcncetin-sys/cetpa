/**
 * tahsilatMakbuzuPdf.ts: tahsilat makbuzunun PDF'i (şartname «Tahsilat makbuzu» MK11, MK15 «Basım», 31.12.2026). A5 yatay,
 * onaylı formun düzeni; TEMBEL yüklenir (`await import`).
 *
 * Veri yalnız saklanan makbuzdan ve `basim` yanıtından gelir. `basim` düşerse çağıran bu modülü ÇAĞIRMAZ. Firmaya özel
 * metin (unvan, slogan, ticaret sicil no, kısa ad) ve kaşe KODDA DURMAZ. Form metinleri arayüz dili EN olsa da Türkçedir.
 * Gölge, saydamlık, döndürme yok.
 */
import { jsPDF } from 'jspdf';
import type { MakbuzYontemi } from '../server/rapor/tahsilatMakbuzuAdaylari';
import { TAHSILAT_MAKBUZU, type TahsilatMakbuzuAnahtar } from '../i18n/tahsilatMakbuzu';
import { registerTurkishFont } from './pdfFont';
import { PDF_RENK, pdfLogoHazirla, type PdfLogo, type RGB } from './pdfTheme';
import { tutarYazisi } from './tutarYazisi';

/** `tahsilatMakbuzlari` belgesinden basılan alanlar. */
export interface BasilacakMakbuz {
  seri: string;
  sira: number;
  no: string;
  tarih: string;
  tutar: number;
  cariAd: string;
  vergiNo: string;
  yontem: MakbuzYontemi | null;
  banka: string;
  odenenFirma: string;
  durum: 'gecerli' | 'iptal';
}

/** `GET /api/muhasebe/tahsilat-makbuzu/basim` yanıtı. */
export interface MakbuzBasim {
  firma: { unvan?: string; adres?: string; telefon?: string; eposta?: string; web?: string; vergiDairesi?: string; vergiNo?: string };
  ek: { kase: string | null; sicilNo: string | null; slogan: string | null; kisaAd: string | null };
}

export interface MakbuzPdfSecenek {
  /** Verilmezse uygulama logosu (`pdfLogoHazirla`); `null` = logosuz. */
  logo?: PdfLogo | null;
}

export const EN_COK_MAKBUZ = 200;

/** Kullanıcıya söylenecek hata; arayüz `tahsilatMakbuzuMetni(dil)[kod]` ile kendi dilinde yazar. */
export class MakbuzPdfHatasi extends Error {
  readonly kod: TahsilatMakbuzuAnahtar;
  constructor(kod: TahsilatMakbuzuAnahtar) {
    super(TAHSILAT_MAKBUZU.tr[kod]);
    this.kod = kod;
  }
}

/** Sıra numarası ve İPTAL damgası (onaylı formun kırmızısı). */
const MAKBUZ_KIRMIZI: RGB = [216, 52, 31];

const EN_KUCUK_PUNTO = 6;
const MM_PUNTO = 0.3528;
const SOL = 11;
const SAG = 199;
/** Üst bölümün sol sütunu (logo, firma, müşteri) burada biter; sağ sütun `SAG_SUTUN`da başlar. */
const SOL_SUTUN_SAGI = 104;
const SAG_SUTUN = 113;
const TUTAR_SUTUNU = 159.7;
const TABLO_ALTI = 64.2;
const IMZA_CIZGISI = 131.2;
const DOKUM_SUTUNLARI: ReadonlyArray<[string, number]> = [
  ['BANKA', 11], ['ŞUBE', 43], ['ÇEK NO / İŞLEM REF.', 71.4], ['HESAP NO / KART SON 4', 112.6], ['VADE', 152.6], ['TUTAR (TL)', 172.8],
];
const ODEME_SATIRLARI: ReadonlyArray<[string, MakbuzYontemi | null]> = [
  ['NAKİT', null], ['ÇEK', 'cek'], ['SENET', null], ['KREDİ KARTI', 'kart'], ['HAVALE / EFT', 'havale'],
];

interface Bicim {
  boyut: number;
  kalin?: boolean;
  renk?: RGB;
  hizala?: 'center' | 'right';
}

function bicimle(doc: jsPDF, b: Bicim): void {
  doc.setFont('Roboto', b.kalin ? 'bold' : 'normal');
  doc.setFontSize(b.boyut);
  doc.setTextColor(...(b.renk ?? PDF_RENK.dark));
}

function yaz(doc: jsPDF, metin: string, x: number, y: number, b: Bicim): void {
  if (!metin) return;
  bicimle(doc, b);
  doc.text(metin, x, y, b.hizala ? { align: b.hizala } : undefined);
}

/** Sözcük parçası; `bitisik` = öncekine boşluksuz eklenir (yazıyla tutarın «milyon» / «bin» bölme yeri). */
interface Parca { metin: string; bitisik: boolean }

function satirla(doc: jsPDF, parcalar: readonly Parca[], enGenis: number): string[] | null {
  const satirlar: string[] = [];
  let satir = '';
  for (const p of parcalar) {
    if (doc.getTextWidth(p.metin) > enGenis) return null;
    const aday = satir ? `${satir}${p.bitisik ? '' : ' '}${p.metin}` : p.metin;
    if (doc.getTextWidth(aday) <= enGenis) satir = aday;
    else { satirlar.push(satir); satir = p.metin; }
  }
  if (satir) satirlar.push(satir);
  return satirlar;
}

/**
 * Metni kutusuna sığdırır: önce punto küçülür (en az 6), sonra uzun sayı sözcüğü «milyon» / «bin» sonrasından bölünür.
 * Yine sığmayan (yalnız olağan dışı uzun ad) 6 puntoda kesilip «…» alır.
 */
function sigdir(doc: jsPDF, metin: string, enGenis: number, enCokSatir: number, b: Bicim): { boyut: number; satirlar: string[] } {
  const sozcukler = metin.split(/\s+/).filter(Boolean);
  const butun = sozcukler.map(s => ({ metin: s, bitisik: false }));
  const bolunmus = sozcukler.flatMap(s => s.split(/(?<=milyon|bin)(?=.)/).map((m, i) => ({ metin: m, bitisik: i > 0 })));
  for (const parcalar of [butun, bolunmus]) {
    for (let onda = Math.round(b.boyut * 10); onda >= EN_KUCUK_PUNTO * 10; onda -= 2) {
      bicimle(doc, { ...b, boyut: onda / 10 });
      const satirlar = satirla(doc, parcalar, enGenis);
      if (satirlar && satirlar.length <= enCokSatir) return { boyut: onda / 10, satirlar };
    }
  }
  bicimle(doc, { ...b, boyut: EN_KUCUK_PUNTO });
  const hepsi = doc.splitTextToSize(metin, enGenis) as string[];
  const satirlar = hepsi.slice(0, enCokSatir);
  if (hepsi.length > enCokSatir) {
    let son = satirlar[enCokSatir - 1];
    while (son && doc.getTextWidth(`${son}…`) > enGenis) son = son.slice(0, -1);
    satirlar[enCokSatir - 1] = `${son}…`;
  }
  return { boyut: EN_KUCUK_PUNTO, satirlar };
}

/**
 * Sabit yükseklikli yuvaya (tablo hücresi, ödenen firma) yazı: önce tek satırda punto küçülür; 6 puntoda da sığmazsa iki
 * satır 6 punto ile tek satırlık yerin ortasına toplanır (iki büyük satır hücreden taşardı).
 */
function yuvayaYaz(doc: jsPDF, metin: string, x: number, y: number, enGenis: number, b: Bicim): void {
  bicimle(doc, { ...b, boyut: EN_KUCUK_PUNTO });
  const tek = doc.getTextWidth(metin) <= enGenis;
  const s = sigdir(doc, metin, enGenis, tek ? 1 : 2, tek ? b : { ...b, boyut: EN_KUCUK_PUNTO });
  const aralik = s.boyut * MM_PUNTO * 1.1;
  s.satirlar.forEach((satir, i) => yaz(doc, satir, x, y + (i - (s.satirlar.length - 1) / 2) * aralik, { ...b, boyut: s.boyut }));
}

function noktaliCizgi(doc: jsPDF, x1: number, x2: number, y: number): void {
  doc.setDrawColor(...PDF_RENK.grey);
  doc.setLineWidth(0.2);
  doc.setLineDashPattern([0.2, 0.6], 0);
  doc.line(x1, y, x2, y);
  doc.setLineDashPattern([], 0);
}

/** Etiket + noktalı çizgi; değerin başlayacağı x'i döndürür. `boyut` yalnız uzun kısa adlı cümlede küçülür. */
function etiket(doc: jsPDF, metin: string, x: number, y: number, sag: number, boyut = 8.6): number {
  yaz(doc, metin, x, y, { boyut });
  const deger = x + doc.getTextWidth(metin) + 2;
  noktaliCizgi(doc, deger, sag, y + 1.5);
  return deger;
}

function hucre(doc: jsPDF, x: number, y: number, en: number, boy: number, dolgu = false): void {
  doc.setDrawColor(...PDF_RENK.grey);
  doc.setFillColor(...PDF_RENK.light);
  doc.setLineWidth(0.25);
  doc.rect(x, y, en, boy, dolgu ? 'FD' : 'S');
}

const paraMetni = (tutar: number): string => tutar.toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const tarihMetni = (gun: string): string => gun.split('-').reverse().join('.');

function vergiSatiri(basim: MakbuzBasim): string {
  const { vergiDairesi = '', vergiNo = '' } = basim.firma;
  const daire = vergiDairesi && !vergiDairesi.includes('V.D.') ? `${vergiDairesi} V.D.` : vergiDairesi;
  return [
    [daire, vergiNo].filter(Boolean).join(' '),
    basim.ek.sicilNo ? `Ticaret Sicil No: ${basim.ek.sicilNo}` : '',
  ].filter(Boolean).join(' · ');
}

/** Sol sütun: logo, slogan, firma, müşteri. Sağ tablonun altını aşan miktarı (mm) döndürür; alt bölüm o kadar kayar. */
function solSutun(doc: jsPDF, m: BasilacakMakbuz | null, basim: MakbuzBasim, logo: PdfLogo | null): number {
  const en = SOL_SUTUN_SAGI - SOL;
  if (logo) {
    const lw = Math.min(42, 8.4 * logo.oran);
    const bicim = logo.dataUrl.startsWith('data:image/jpeg') ? 'JPEG' : 'PNG';
    doc.addImage(logo.dataUrl, bicim, SOL, 9.2, lw, lw / logo.oran, 'logo');
  }
  if (basim.ek.slogan) {
    // Onaylı formda 5,6 punto; en küçük punto kuralıyla 6. 80 karakterlik slogan ikinci satıra geçer.
    const b: Bicim = { boyut: EN_KUCUK_PUNTO, kalin: true };
    sigdir(doc, basim.ek.slogan, en, 2, b).satirlar.forEach((satir, i) => yaz(doc, satir, SOL, 19.9 + i * 2.4, b));
  }

  let y = 26.1;
  /** Bir öğe (en çok `enCok` satır); `y` son satırın altına ilerler. */
  const blok = (metin: string, enCok: number, aralik: number, b: Bicim): void => {
    if (!metin) return;
    const s = sigdir(doc, metin, en, enCok, b);
    for (const satir of s.satirlar) {
      yaz(doc, satir, SOL, y, { ...b, boyut: s.boyut });
      y += aralik;
    }
  };
  blok(basim.firma.unvan ?? '', 2, 4.2, { boyut: 8.6, kalin: true });
  blok(basim.firma.adres ?? '', 2, 3.85, { boyut: 7.8 });
  blok([basim.firma.telefon, basim.firma.eposta, basim.firma.web].filter(Boolean).join(' · '), 2, 3.85, { boyut: 7.8 });
  blok(vergiSatiri(basim), 1, 3.85, { boyut: 7.8 });

  // Sayın: ilk taban çizgisi onaylı formda 49 mm; firma bloğu uzarsa aşağı iner.
  y = Math.max(y + 3.05, 49);
  let x = etiket(doc, 'Sayın:', SOL, y, SOL_SUTUN_SAGI);
  if (m) {
    const s = sigdir(doc, m.cariAd, SOL_SUTUN_SAGI - x, 2, { boyut: 8.6, kalin: true });
    s.satirlar.forEach((satir, i) => {
      if (i) { y += 5; noktaliCizgi(doc, x, SOL_SUTUN_SAGI, y + 1.5); }
      yaz(doc, satir, x, y, { boyut: s.boyut, kalin: true });
    });
  }
  y += 6.2;
  x = etiket(doc, 'VKN / TCKN:', SOL, y, SOL_SUTUN_SAGI);
  if (m) yaz(doc, m.vergiNo, x, y, { boyut: 8.6, kalin: true });
  y += 6.2;
  etiket(doc, 'İlgili fatura:', SOL, y, SOL_SUTUN_SAGI);
  return Math.max(0, y + 1.5 - TABLO_ALTI);
}

/** Sağ sütun: başlık, seri / sıra / tarih, ödeme türü tablosu. */
function sagSutun(doc: jsPDF, m: BasilacakMakbuz | null): void {
  yaz(doc, 'TAHSİLAT MAKBUZU', SAG_SUTUN, 13.5, { boyut: 15, kalin: true });
  yaz(doc, 'SERİ:', SAG_SUTUN, 20.6, { boyut: 8.6 });
  yaz(doc, 'SIRA:', 133.1, 20.6, { boyut: 8.6 });
  yaz(doc, 'Tarih:', 165.4, 20.6, { boyut: 8.6 });
  if (m) {
    yaz(doc, m.seri, 121.9, 20.6, { boyut: 10.5, kalin: true });
    yaz(doc, String(m.sira).padStart(6, '0'), 142.5, 20.6, { boyut: 10.5, kalin: true, renk: MAKBUZ_KIRMIZI });
    yaz(doc, tarihMetni(m.tarih), 175.2, 20.6, { boyut: 10.5, kalin: true });
  }

  let y = 25.4;
  const satir = (ad: string, tutar: string, b: Bicim, dolgu: boolean): void => {
    hucre(doc, SAG_SUTUN, y, TUTAR_SUTUNU - SAG_SUTUN, 5.5, dolgu);
    hucre(doc, TUTAR_SUTUNU, y, SAG - TUTAR_SUTUNU, 5.5, dolgu);
    yaz(doc, ad, SAG_SUTUN + 2.2, y + 3.65, b);
    yaz(doc, tutar, SAG - 2.2, y + 3.65, { ...b, hizala: 'right' });
    y += 5.5;
  };
  satir('AÇIKLAMA', 'TUTAR (TL)', { boyut: 7 }, true);
  for (const [ad, yontem] of ODEME_SATIRLARI) satir(ad, m && yontem && m.yontem === yontem ? paraMetni(m.tutar) : '', { boyut: 8.6 }, false);
  satir('TOPLAM', m ? paraMetni(m.tutar) : '', { boyut: 8.6, kalin: true }, true);
}

/** Alt bölüm: beyan, döküm, ödenen firma, «Yalnız», notlar, imzalar. `k` kadar aşağı kayar (imza çizgisi sabit). */
function altBolum(doc: jsPDF, m: BasilacakMakbuz | null, basim: MakbuzBasim, k: number): void {
  yaz(doc, 'Aşağıda dökümü yazılı meblağ nezdimizdeki hesabınıza alacak olarak kaydedilmiştir.', (SOL + SAG) / 2, 70.2 + k,
    { boyut: 8.6, hizala: 'center' });

  let y = 73.1 + k;
  for (let satir = 0; satir < 4; satir++) {
    const boy = satir ? 5.6 : 5.5;
    DOKUM_SUTUNLARI.forEach(([baslik, x], i) => {
      const sag = DOKUM_SUTUNLARI[i + 1]?.[1] ?? SAG;
      const tutar = i === DOKUM_SUTUNLARI.length - 1;
      hucre(doc, x, y, sag - x, boy, satir === 0);
      if (satir === 0) yaz(doc, baslik, tutar ? sag - 2.2 : x + 2.2, y + 3.65, { boyut: 7, ...(tutar ? { hizala: 'right' as const } : {}) });
      // Yöntemi bilinmeyen ödemede döküm boş kalır.
      else if (satir === 1 && m && m.yontem) {
        if (i === 0) yuvayaYaz(doc, m.banka, x + 2.2, y + 3.7, sag - x - 4.4, { boyut: 8.6 });
        if (tutar) yaz(doc, paraMetni(m.tutar), sag - 2.2, y + 3.7, { boyut: 8.6, hizala: 'right' });
      }
    });
    y += boy;
  }

  const kutu = 97.9 + k;
  hucre(doc, SOL, kutu, SAG - SOL, 8.7);
  const cumle = `Ödeme ${basim.ek.kisaAd ? `${basim.ek.kisaAd} adına` : 'firmamız adına'} doğrudan tedarikçiye yapıldıysa, ödenen firma:`;
  // Cümle en çok 115 mm: kalan yer ödenen firmanın adınadır.
  const cumleBoyu = sigdir(doc, cumle, 115, 1, { boyut: 8.6 }).boyut;
  const firmaX = etiket(doc, cumle, SOL + 2.2, kutu + 5.1, SAG - 2.2, cumleBoyu);
  if (m) yuvayaYaz(doc, m.odenenFirma, firmaX, kutu + 5.1, SAG - 2.2 - firmaX, { boyut: 8.6, kalin: true });

  let taban = 112.5 + k;
  const yaziX = etiket(doc, 'Yalnız:', SOL, taban, 90);
  const yazi = m ? sigdir(doc, tutarYazisi(m.tutar) ?? '', 90 - yaziX, 3, { boyut: 8.6, kalin: true }) : null;
  yazi?.satirlar.forEach((satir, i) => {
    if (i) { taban += 5; noktaliCizgi(doc, yaziX, 90, taban + 1.5); }
    yaz(doc, satir, yaziX, taban, { boyut: yazi.boyut, kalin: true });
  });
  yaz(doc, 'Çek ve senetler, bedelleri tahsil edildiğinde ödeme sayılır.', SOL, taban + 6.4, { boyut: 7, renk: PDF_RENK.grey });
  yaz(doc, 'Bu makbuz fatura yerine geçmez.', SOL, taban + 10.1, { boyut: 7, renk: PDF_RENK.grey });

  for (const [x1, x2, kim, alt] of [
    [96, 141, 'Ödemeyi yapan', 'Adı soyadı, imza'],
    [147, SAG, 'Tahsilatı yapan', 'Adı soyadı, kaşe, imza'],
  ] as const) {
    doc.setDrawColor(...PDF_RENK.grey);
    doc.setLineWidth(0.25);
    doc.line(x1, IMZA_CIZGISI, x2, IMZA_CIZGISI);
    yaz(doc, kim, (x1 + x2) / 2, IMZA_CIZGISI + 4.1, { boyut: 7.6, kalin: true, hizala: 'center' });
    yaz(doc, alt, (x1 + x2) / 2, IMZA_CIZGISI + 7.8, { boyut: 7.6, hizala: 'center' });
  }

  // Kaşe yalnız geçerli makbuzun «Tahsilatı yapan» tarafına: oranı korunur, en çok 44 × 18 mm, ödenen firma kutusuna girmez.
  if (m && m.durum !== 'iptal' && basim.ek.kase) {
    const { width, height } = doc.getImageProperties(basim.ek.kase);
    const altKenar = IMZA_CIZGISI - 0.6;
    const olcek = Math.min(44 / width, Math.min(18, altKenar - (kutu + 9.1)) / height);
    const en = width * olcek, boy = height * olcek;
    const bicim = basim.ek.kase.startsWith('data:image/jpeg') ? 'JPEG' : 'PNG';
    doc.addImage(basim.ek.kase, bicim, 173 - en / 2, altKenar - boy, en, boy, 'kase');
  }
}

/**
 * Logo saydam ve geniş kenar boşluklu PNG'dir: PDF'e saydamlık maskesi girmesin diye beyaz zemine düzleştirilir ve onaylı
 * formdaki boyda basılabilsin diye boş kenarları kırpılır (tuval yoksa olduğu gibi).
 */
async function duzLogo(logo: PdfLogo | null): Promise<PdfLogo | null> {
  if (!logo || typeof document === 'undefined' || typeof createImageBitmap !== 'function') return logo;
  try {
    const bmp = await createImageBitmap(await (await fetch(logo.dataUrl)).blob());
    const { width: w, height: h } = bmp;
    const tuval = document.createElement('canvas');
    tuval.width = w; tuval.height = h;
    const ctx = tuval.getContext('2d');
    if (!ctx) return logo;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(bmp, 0, 0);
    const { data } = ctx.getImageData(0, 0, w, h);
    let x0 = w, y0 = h, x1 = -1, y1 = -1;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        if (data[i] < 250 || data[i + 1] < 250 || data[i + 2] < 250) {
          x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
        }
      }
    }
    if (x1 < 0) return logo;
    const kirpik = document.createElement('canvas');
    kirpik.width = x1 - x0 + 1; kirpik.height = y1 - y0 + 1;
    const k = kirpik.getContext('2d');
    if (!k) return logo;
    k.drawImage(tuval, x0, y0, kirpik.width, kirpik.height, 0, 0, kirpik.width, kirpik.height);
    return { dataUrl: kirpik.toDataURL('image/jpeg', 0.95), oran: kirpik.width / kirpik.height };
  } catch (e) {
    console.warn('[tahsilatMakbuzuPdf] logo düzleştirilemedi:', e);
    return logo;
  }
}

/** Her öğe bir sayfa; `null` = boş form. */
async function belge(sayfalar: ReadonlyArray<BasilacakMakbuz | null>, basim: MakbuzBasim, secenek: MakbuzPdfSecenek): Promise<jsPDF> {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a5', compress: true });
  await registerTurkishFont(doc);
  // `registerTurkishFont` hatada Helvetica'ya düşer; makbuzda Türkçe harfi bozuk belge VERİLMEZ.
  const stiller = doc.getFontList().Roboto ?? [];
  if (!stiller.includes('normal') || !stiller.includes('bold')) throw new MakbuzPdfHatasi('font');
  const logo = await duzLogo(secenek.logo === undefined ? await pdfLogoHazirla() : secenek.logo);
  sayfalar.forEach((m, i) => {
    if (i) doc.addPage('a5', 'landscape');
    if (m?.durum === 'iptal') yaz(doc, 'İPTAL', SOL, 7.4, { boyut: 14, kalin: true, renk: MAKBUZ_KIRMIZI });
    const k = solSutun(doc, m, basim, logo);
    sagSutun(doc, m);
    altBolum(doc, m, basim, k);
  });
  return doc;
}

/** Seçilen makbuzlar tek PDF, sıra numarasına göre, her sayfada bir makbuz. */
export async function tahsilatMakbuzuPdfIndir(
  makbuzlar: readonly BasilacakMakbuz[], basim: MakbuzBasim, secenek: MakbuzPdfSecenek = {},
): Promise<void> {
  if (makbuzlar.length > EN_COK_MAKBUZ) throw new MakbuzPdfHatasi('enCok');
  if (!makbuzlar.length) return;
  const sirali = [...makbuzlar].sort((a, b) => a.sira - b.sira);
  const doc = await belge(sirali, basim, secenek);
  doc.save(sirali.length === 1
    ? `Tahsilat Makbuzu ${sirali[0].no}.pdf`
    : `Tahsilat Makbuzları ${sirali[0].no} - ${sirali[sirali.length - 1].no} (${sirali.length} adet).pdf`);
}

/** Elle doldurulacak boş form: firma bilgisi basılır, kaşe BASILMAZ. */
export async function bosMakbuzPdfIndir(basim: MakbuzBasim, secenek: MakbuzPdfSecenek = {}): Promise<void> {
  (await belge([null], basim, secenek)).save('Tahsilat Makbuzu (boş).pdf');
}
