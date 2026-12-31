/**
 * pdfTheme.ts — TÜM PDF çıktılarının TEK stil kaynağı.
 *
 * Kullanıcı isteği (2026-08-17): "raporları tek tip olmalı renkler, fontlar —
 * kırmızı arkaplan olan iyi."
 *
 * ÖNCEKİ DURUM (2026-08-21 ölçümü): 11 ayrı yerde `new jsPDF()` çağrılıyor ve
 * her biri kendi renk sabitlerini + başlık çizim kodunu yeniden yazıyordu.
 * Sonuç gözle görülür ayrışma:
 *
 *   sipariş / teklif   → marka kırmızısı #ff4000, 32 mm bant
 *   mutabakat          → LACİVERT #1a3a5c, 28 mm bant
 *   raporlar           → LACİVERT #1a3a5c
 *
 * Aynı firmanın aynı gün ürettiği iki belge farklı kurumsal kimlik taşıyordu.
 * Buradaki yardımcılar tek kaynaktır; PDF üreten hiçbir yer kendi başlık
 * markup'ını yazmaz.
 *
 * FAZ 2 3/n (2026-09-12): "tek kaynak" iddiası ölçüldü — pdf.ts'in 4 üreticisi,
 * QuotationDetail, AccountingModule ve OrdersPage fişi HÂLÂ kendi bandını yazıyordu
 * (6 dosyada renk sabiti kopyası, 21 elle rect). Buraya `renk` (şablon rengi),
 * bant modlu `pdfAltBilgi` ve `pdfBilgiKutusu` eklendi; belgeSablonu'nun RGB tipi
 * buradan türer. Sözleşme: pdfTheme.test.ts; kaynak-tarayan değişmez: pdfTheme.degismez.test.ts.
 */
import type { jsPDF } from 'jspdf';
import type { CellHookData, UserOptions } from 'jspdf-autotable';
import { tarihYaz, type ArayuzDili } from './zaman';

export type RGB = [number, number, number];

/** Marka paleti — index.css'teki --color-brand (#ff4000) ile aynı. */
export const PDF_RENK = {
  brand: [255, 64, 0] as RGB,
  /** Başlık bandındaki ikincil metin (marka üstünde okunur açık ton). */
  brandSoft: [255, 200, 180] as RGB,
  brandMeta: [255, 220, 210] as RGB,
  dark: [29, 29, 31] as RGB,
  grey: [134, 134, 139] as RGB,
  light: [245, 245, 247] as RGB,
  white: [255, 255, 255] as RGB,
  /** Olumlu/tamamlanmış durumlar (ör. mal kabul). Tailwind green-600 — mal kabul belgesinin 2026-09-12 öncesi rengi (görünüm korundu). */
  green: [22, 163, 74] as RGB,
} as const;

export const PDF_BANT_YUKSEKLIK = 32;

const ayniRenk = (a: RGB, b: RGB): boolean => a[0] === b[0] && a[1] === b[1] && a[2] === b[2];
/** Bant üstündeki ikincil yazı tonu: marka bandında sabit şeftali tonları; başka renkte (lacivert ekstre,
 *  yeşil mal kabul) BEYAZLA KARIŞTIRILMIŞ aynı renk — turuncu tonlu yazı lacivert zemine binmesin (3/n hakemi). */
export function ikincilTon(renk: RGB, oran: 0.75 | 0.85): RGB {
  if (ayniRenk(renk, PDF_RENK.brand)) return oran === 0.75 ? PDF_RENK.brandSoft : PDF_RENK.brandMeta;
  return [Math.round(renk[0] + (255 - renk[0]) * oran), Math.round(renk[1] + (255 - renk[1]) * oran), Math.round(renk[2] + (255 - renk[2]) * oran)] as RGB;
}

export interface PdfBaslikOpts {
  /** Sağ üstteki belge adı, ör. 'TEKLİF' / 'SİPARİŞ / FATURA'. */
  belgeAdi: string;
  /** Sağ altta küçük satır, ör. 'No: 123 | Tarih: 01.01.2026'. */
  meta?: string;
  /** Sol üstteki alt başlık. Varsayılan kurumsal alt başlık. */
  altBaslik?: string;
  /** Bant rengi — Belge Tasarımcısı şablonu (`sablonRengi`) ya da belge türü rengi (mal kabul yeşil). Varsayılan marka. */
  renk?: RGB;
  /** Marka logosu. Verilmezse `pdfLogoHazirla`nın önbelleği; `null` = logo yerine "CETPA" yazısı (bilerek). */
  logo?: PdfLogo | null;
}

/**
 * Marka başlık bandını çizer ve gövdenin başlayabileceği Y konumunu döndürür.
 * Font olarak Roboto bekler — çağıran taraf `registerTurkishFont(doc)`
 * çağırmış olmalı (jsPDF'in gömülü fontları ş/ğ/ı/İ taşımıyor).
 */
// ── Marka logosu ─────────────────────────────────────────────────────────────────────────────────────
/** Başlık bandındaki logo: PNG dataURL + en/boy oranı. */
export interface PdfLogo { dataUrl: string; oran: number }
let logoOnbellek: { url: string; logo: PdfLogo } | null = null;

/**
 * Marka logosunu (varsayılan `/cetpalogo.avif`, uygulama başlığıyla AYNI dosya) PNG'ye çevirip önbelleğe alır.
 * Neden (2026-09-25 kullanıcı bildirimi "fiş te logo hatalı"): bant logonun yerine düz Roboto "CETPA" yazıyordu.
 * jsPDF AVIF gömemez → tarayıcı çözer, canvas PNG verir. Başarısızlık (ağ, eski tarayıcı, test ortamı) önbelleğe
 * YAZILMAZ ve fırlatmaz — bant yazıyla basılır, PDF yine üretilir. `registerTurkishFont` her belgede bunu çağırır.
 */
export async function pdfLogoHazirla(url = '/cetpalogo.avif'): Promise<PdfLogo | null> {
  if (logoOnbellek?.url === url) return logoOnbellek.logo;
  try {
    if (typeof document === 'undefined' || typeof createImageBitmap !== 'function') return null;
    const yanit = await fetch(url);
    if (!yanit.ok) throw new Error(`HTTP ${yanit.status}`);
    const bmp = await createImageBitmap(await yanit.blob());
    const tuval = document.createElement('canvas');
    tuval.width = bmp.width; tuval.height = bmp.height;
    const ctx = tuval.getContext('2d');
    if (!ctx || !(bmp.width > 0) || !(bmp.height > 0)) throw new Error('logo çizilemedi');
    ctx.drawImage(bmp, 0, 0);
    const logo = { dataUrl: tuval.toDataURL('image/png'), oran: bmp.width / bmp.height };
    logoOnbellek = { url, logo };
    return logo;
  } catch (e) {
    console.warn('[pdfTheme] logo yüklenemedi, başlık yazıyla basılır:', e);
    return null;
  }
}

/** Logo yüksekliği (mm) ve beyaz zemin iç boşluğu — logo kırmızı; renkli bantta okunsun diye beyaz rozet üstünde. */
const LOGO_YUKSEKLIK = 9;
const LOGO_BOSLUK = 2.5;

export function pdfBaslik(doc: jsPDF, opts: PdfBaslikOpts): number {
  const W = doc.internal.pageSize.getWidth();

  const renk = opts.renk ?? PDF_RENK.brand;
  doc.setFillColor(...renk);
  doc.rect(0, 0, W, PDF_BANT_YUKSEKLIK, 'F');

  // `logo` verilmezse önbellekteki (registerTurkishFont'un hazırladığı); `null` = bilerek yazı.
  const logo = opts.logo === undefined ? logoOnbellek?.logo ?? null : opts.logo;
  if (logo) {
    const lw = LOGO_YUKSEKLIK * logo.oran;
    doc.setFillColor(...PDF_RENK.white);
    doc.roundedRect(14 - LOGO_BOSLUK, 5, lw + 2 * LOGO_BOSLUK, LOGO_YUKSEKLIK + 2 * LOGO_BOSLUK, 2, 2, 'F');
    doc.addImage(logo.dataUrl, 'PNG', 14, 5 + LOGO_BOSLUK, lw, LOGO_YUKSEKLIK);
  } else {
    doc.setFont('Roboto', 'bold');
    doc.setFontSize(22);
    doc.setTextColor(...PDF_RENK.white);
    doc.text('CETPA', 14, 15);
  }

  doc.setFontSize(8);
  doc.setFont('Roboto', 'normal');
  doc.setTextColor(...ikincilTon(renk, 0.75));
  doc.text(opts.altBaslik ?? 'SATIŞ & LOJİSTİK', 14, logo ? 25.5 : 21);

  doc.setFontSize(16);
  doc.setFont('Roboto', 'bold');
  doc.setTextColor(...PDF_RENK.white);
  doc.text(opts.belgeAdi, W - 14, 15, { align: 'right' });

  if (opts.meta) {
    doc.setFontSize(8);
    doc.setFont('Roboto', 'normal');
    doc.setTextColor(...ikincilTon(renk, 0.85));
    doc.text(opts.meta, W - 14, 26, { align: 'right' });
  }

  return PDF_BANT_YUKSEKLIK + 6;   // gövde bu Y'den başlar
}

/**
 * Alt bilgi — TÜM sayfalara yazar ve gerçek sayfa sayısını kullanır.
 * Eskiden bazı belgeler sabit "Sayfa 1" yazıyordu; çok sayfalı bir teklifte
 * bu yanlış bilgidir.
 */
export interface PdfAltBilgiOpts {
  /** Düz modda sol alttaki not (ör. 'Kaynak: Mikro'). */
  ekNot?: string;
  /** Verilirse MÜŞTERİYE GİDEN belge modu: her sayfanın altına 14 mm renkli bant (şablon/belge rengi). */
  bant?: RGB;
  /** Bant modunda soldaki metin (şablon footer'ı). Tek satıra kırpılır — sağdaki sayfa etiketiyle çakışmasın. */
  solMetin?: string;
}
export const PDF_ALT_BANT_YUKSEKLIK = 14;

export function pdfAltBilgi(doc: jsPDF, secenek?: string | PdfAltBilgiOpts): void {
  const o: PdfAltBilgiOpts = typeof secenek === 'string' ? { ekNot: secenek } : (secenek ?? {});
  const W = doc.internal.pageSize.getWidth();
  const H = doc.internal.pageSize.getHeight();
  const toplam = doc.getNumberOfPages();
  // Bant modunda sol metin TEK satır: eskiden pdf.ts/QuotationDetail ikisi de bunu kendi yazıyordu.
  const sol = o.bant && o.solMetin ? ((doc.splitTextToSize(o.solMetin, W - 90) as string[])[0] ?? '') : '';
  for (let i = 1; i <= toplam; i++) {
    doc.setPage(i);
    if (o.bant) {
      doc.setFillColor(...o.bant);
      doc.rect(0, H - PDF_ALT_BANT_YUKSEKLIK, W, PDF_ALT_BANT_YUKSEKLIK, 'F');
      doc.setFont('Roboto', 'normal');
      doc.setFontSize(7.5);
      if (sol) { doc.setTextColor(...ikincilTon(o.bant, 0.85)); doc.text(sol, 14, H - 6); }
      doc.setTextColor(...PDF_RENK.white);
    } else {
      doc.setFont('Roboto', 'normal');
      doc.setFontSize(7);
      doc.setTextColor(...PDF_RENK.grey);
      if (o.ekNot) doc.text(o.ekNot, 14, H - 6);
    }
    doc.text(`CETPA  •  cetpa.com.tr  •  Sayfa ${i} / ${toplam}`, W - 14, H - 6, { align: 'right' });
  }
}

export interface PdfBilgiSatiri {
  metin: string;
  /** Kutu üstünden mm (ör. 13, 20, 26). */
  dy: number;
  boyut: number;
  renk?: RGB;
  maxWidth?: number;
}
export interface PdfBilgiKutusuOpts {
  x: number; y: number; w: number; h: number;
  /** Küçük renkli başlık: 'MÜŞTERİ BİLGİLERİ', 'SATICI BİLGİLERİ', 'SİPARİŞ DETAYI'… */
  baslik: string;
  /** Başlık rengi (şablon/belge rengi). Varsayılan marka. */
  renk?: RGB;
  satirlar: PdfBilgiSatiri[];
}

/** Açık zeminli yuvarlak köşeli bilgi kutusu — müşteri/satıcı/belge detayı. pdf.ts ×6 ve QuotationDetail ×2 aynı kutuyu elle çiziyordu. */
export function pdfBilgiKutusu(doc: jsPDF, o: PdfBilgiKutusuOpts): void {
  doc.setFillColor(...PDF_RENK.light);
  doc.roundedRect(o.x, o.y, o.w, o.h, 2, 2, 'F');
  doc.setFont('Roboto', 'bold');
  doc.setFontSize(7);
  doc.setTextColor(...(o.renk ?? PDF_RENK.brand));
  doc.text(o.baslik, o.x + 4, o.y + 6);
  doc.setFont('Roboto', 'normal');
  for (const s of o.satirlar) {
    doc.setFontSize(s.boyut);
    doc.setTextColor(...(s.renk ?? PDF_RENK.dark));
    if (s.maxWidth) doc.text(s.metin, o.x + 4, o.y + s.dy, { maxWidth: s.maxWidth }); else doc.text(s.metin, o.x + 4, o.y + s.dy);
  }
}

/** autoTable için ortak stil — başlık satırı marka renginde. */
export function pdfTabloStili(vurgu: RGB = PDF_RENK.brand) {
  return {
    theme: 'grid' as const,
    styles: { font: 'Roboto', fontSize: 8, cellPadding: 3, textColor: PDF_RENK.dark },
    headStyles: { fillColor: vurgu, textColor: PDF_RENK.white, fontStyle: 'bold' as const, fontSize: 8, cellPadding: 3 },
    alternateRowStyles: { fillColor: PDF_RENK.light },
  };
}

// ── CETPA rapor kabuğu (RK1–RK6, 2026-12-30) ─────────────────────────────────────────────────────────
// Muhasebe raporlarının ortak biçimi: A4 dikey, bant yok. Yukarıdaki `pdfBaslik` ailesi form çıktıları için aynen durur.

export const CETPA_RENK = {
  metin: [27, 27, 26] as RGB,
  ikincil: [82, 81, 78] as RGB,
  soluk: [138, 137, 132] as RGB,
  dolgu: [246, 245, 242] as RGB,
  baslikCizgisi: [207, 206, 201] as RGB,
  satirCizgisi: [233, 232, 228] as RGB,
  marka: [236, 27, 36] as RGB,
} as const;

/** Sayfa kenarları (mm). */
const KENAR = { ust: 11, yan: 11, alt: 14 } as const;
const PT_MM = 25.4 / 72;
const SATIR_ARALIGI = 1.32;
/** `pt` boyutlu metnin satır yüksekliği (mm). */
const satirYuksekligi = (pt: number): number => pt * PT_MM * SATIR_ARALIGI;
/** Sarılmış metin: `ust` ilk satırın üst kenarıdır, satır aralığı boşluğu metnin altına ve üstüne bölünür. */
function sarilmisYaz(doc: jsPDF, satirlar: string[], x: number, ust: number, pt: number): void {
  doc.text(satirlar, x, ust + (satirYuksekligi(pt) - pt * PT_MM) / 2, { baseline: 'top', lineHeightFactor: SATIR_ARALIGI });
}

const GIZLILIK: Record<ArayuzDili, string> = { tr: 'Şirket içi, gizli', en: 'Internal, confidential' };
const SAYFA: Record<ArayuzDili, string> = { tr: 'Sayfa', en: 'Page' };
const RAPOR_LOGO_YUKSEKLIK = 11;

export interface RaporBasligiOpts {
  belgeAdi: string;
  baslik: string;
  giris: string;
  dil: ArayuzDili;
  /** `pdfBaslik` ile aynı anlam: verilmezse önbellek, `null` = bilerek yazı. */
  logo?: PdfLogo | null;
}

/** Rapor üst bilgisi: solda logo, sağda belge adı / tarih / gizlilik, altında başlık ve giriş. Gövdenin Y'sini döndürür. */
export function raporBasligi(doc: jsPDF, o: RaporBasligiOpts): number {
  const W = doc.internal.pageSize.getWidth();
  const sag = W - KENAR.yan;
  const logo = o.logo === undefined ? logoOnbellek?.logo ?? null : o.logo;
  if (logo) {
    doc.addImage(logo.dataUrl, 'PNG', KENAR.yan, KENAR.ust, RAPOR_LOGO_YUKSEKLIK * logo.oran, RAPOR_LOGO_YUKSEKLIK);
  } else {
    doc.setFont('Roboto', 'bold');
    doc.setFontSize(22);
    doc.setTextColor(...CETPA_RENK.marka);
    doc.text('CETPA', KENAR.yan, KENAR.ust, { baseline: 'top' });
  }

  let y: number = KENAR.ust;
  doc.setFont('Roboto', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(...CETPA_RENK.metin);
  doc.text(o.belgeAdi, sag, y, { align: 'right', baseline: 'top' });
  y += satirYuksekligi(10);
  doc.setFont('Roboto', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(...CETPA_RENK.ikincil);
  for (const satir of [tarihYaz(new Date()), GIZLILIK[o.dil]]) {
    doc.text(satir, sag, y, { align: 'right', baseline: 'top' });
    y += satirYuksekligi(8);
  }

  y += 4;
  doc.setFont('Roboto', 'bold');
  doc.setFontSize(17);
  doc.setTextColor(...CETPA_RENK.metin);
  doc.text(o.baslik, KENAR.yan, y, { baseline: 'top' });
  y += satirYuksekligi(17) + 1.5;

  doc.setFont('Roboto', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(...CETPA_RENK.ikincil);
  const giris = doc.splitTextToSize(o.giris, W - 2 * KENAR.yan) as string[];
  sarilmisYaz(doc, giris, KENAR.yan, y, 8.5);
  return y + giris.length * satirYuksekligi(8.5) + 3.5;
}

/** Numaralı bölüm başlığı. `y` bloğun üst kenarı; dönen değer bloğun altı + boşluk. Sayfada yer yoksa yeni sayfaya geçer. */
export function raporBolumu(doc: jsPDF, y: number, no: number, baslik: string): number {
  let ust = y;
  if (ust + 30 > doc.internal.pageSize.getHeight() - KENAR.alt) {
    doc.addPage();
    ust = KENAR.ust;
  }
  doc.setFont('Roboto', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(...CETPA_RENK.marka);
  const numara = String(no);
  doc.text(numara, KENAR.yan, ust, { baseline: 'top' });
  const x = KENAR.yan + doc.getTextWidth(numara) + 2;
  doc.setTextColor(...CETPA_RENK.metin);
  doc.text(baslik, x, ust, { baseline: 'top' });
  return ust + satirYuksekligi(11) + 1.2;
}

/**
 * autoTable görünümünün TAMAMI: çağıran `styles` / `headStyles` / `bodyStyles` / `columnStyles` / `didParseCell` yazmaz.
 * `sagSutunlar` başlık ve gövdede sağa yaslanır (`columnStyles` başlığa uygulanmaz).
 * Uzun ad bütün sütunları daraltmasın: `sagSutunlar` (tutar) ile `tekSatirSutunlar` (durum gibi boşluklu kısa metin)
 * içeriği kadar yer alır, sarılan öbür sütunlardır.
 */
export function raporTabloStili(sagSutunlar: number[] = [], tekSatirSutunlar: number[] = []) {
  return {
    theme: 'plain' as const,
    margin: { top: KENAR.ust, right: KENAR.yan, bottom: KENAR.alt, left: KENAR.yan },
    styles: { font: 'Roboto', fontSize: 8.2, textColor: CETPA_RENK.metin, cellPadding: { top: 1.05, bottom: 1.05, left: 1.4, right: 1.4 } },
    headStyles: { fontStyle: 'bold' as const, fontSize: 7.2, textColor: CETPA_RENK.ikincil, fillColor: false as const, lineWidth: { bottom: 0.26 }, lineColor: CETPA_RENK.baslikCizgisi },
    bodyStyles: { lineWidth: { bottom: 0.26 }, lineColor: CETPA_RENK.satirCizgisi },
    showHead: 'everyPage' as const,
    rowPageBreak: 'avoid' as const,
    didParseCell: (d: CellHookData) => {
      const sag = sagSutunlar.includes(d.column.index);
      if (sag) d.cell.styles.halign = 'right';
      if (sag || tekSatirSutunlar.includes(d.column.index)) d.cell.styles.cellWidth = 'wrap';
    },
  } satisfies UserOptions;
}

/**
 * Açıklama notu: dolgulu yuvarlak kutu. `y` kutunun üst kenarı; sığmazsa yeni sayfaya geçer.
 * Sonraki içeriğin Y'si YALNIZ dönen değerdir (not sayfa değiştirmiş olabilir; önceki tablonun `finalY`'si geçersizdir).
 */
export function raporNotu(doc: jsPDF, y: number, metin: string): number {
  const W = doc.internal.pageSize.getWidth();
  const ic = { x: 3.4, y: 2.6 };
  doc.setFont('Roboto', 'normal');
  doc.setFontSize(7.9);   // sarma bu boyuta göre ölçülür
  const satirlar = doc.splitTextToSize(metin, W - 2 * (KENAR.yan + ic.x)) as string[];
  const h = satirlar.length * satirYuksekligi(7.9) + 2 * ic.y;
  let ust = y;
  if (ust + h > doc.internal.pageSize.getHeight() - KENAR.alt) {
    doc.addPage();
    ust = KENAR.ust;
  }
  doc.setFillColor(...CETPA_RENK.dolgu);
  doc.roundedRect(KENAR.yan, ust, W - 2 * KENAR.yan, h, 2, 2, 'F');
  doc.setTextColor(...CETPA_RENK.ikincil);
  sarilmisYaz(doc, satirlar, KENAR.yan + ic.x, ust + ic.y, 7.9);
  return ust + h + 2;
}

/** Rapor alt bilgisi — her sayfaya; bant yok. */
export function raporAltBilgisi(doc: jsPDF, o: { belgeAdi: string; dil: ArayuzDili }): void {
  const W = doc.internal.pageSize.getWidth();
  const y = doc.internal.pageSize.getHeight() - 7;
  const toplam = doc.getNumberOfPages();
  for (let i = 1; i <= toplam; i++) {
    doc.setPage(i);
    doc.setFont('Roboto', 'normal');
    doc.setFontSize(7);
    doc.setTextColor(...CETPA_RENK.soluk);
    doc.text(`ÇETPA · ${o.belgeAdi} · ${GIZLILIK[o.dil]}`, KENAR.yan, y);
    doc.text(`${SAYFA[o.dil]} ${i} / ${toplam}`, W - KENAR.yan, y, { align: 'right' });
  }
}
