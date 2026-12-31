/**
 * pdfTheme.test.ts — PDF bandı / alt bilgi / bilgi kutusu TEK KAYNAK sözleşmesi (Faz 2 3/n, 2026-09-12). ÖNCE YAZILDI.
 *
 * Faz 0: pdfTheme.ts "tek stil kaynağı" ilan etmişti ama pdf.ts'in 4 üreticisi, QuotationDetail, AccountingModule
 * ve OrdersPage fişi kendi bandını/rengini/alt bandını yazıyordu (6 dosyada BRAND/DARK/GREY/LIGHT kopyası, 21 rect).
 * Bu dosya: (1) `pdfBaslik` şablon rengi alır; (2) `pdfAltBilgi` iki modda — düz gri satır (raporlar) ya da renkli
 * 14 mm bant (müşteriye giden belgeler) — HER sayfaya yazar; (3) `pdfBilgiKutusu` müşteri/satıcı kutusu;
 * (4) marka rengi index.css `--color-brand` ile AYNI (iki kaynak sapmasın).
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import { jsPDF } from 'jspdf';
import autoTable, { type Table } from 'jspdf-autotable';
import { pdfBaslik, pdfAltBilgi, pdfBilgiKutusu, pdfTabloStili, ikincilTon, PDF_RENK, PDF_BANT_YUKSEKLIK,
  CETPA_RENK, raporBasligi, raporBolumu, raporTabloStili, raporNotu, raporAltBilgisi } from './pdfTheme';
import { registerTurkishFont } from './pdfFont';

/** Çağrıları kaydeden sahte jsPDF — A4 (210×297), `sayfa` kadar sayfa. */
function sahteDoc(sayfa = 1) {
  const c: Array<[string, ...unknown[]]> = [];
  const kaydet = (ad: string) => (...a: unknown[]) => { c.push([ad, ...a]); };
  return {
    c, internal: { pageSize: { getWidth: () => 210, getHeight: () => 297 } },
    getNumberOfPages: () => sayfa, setPage: kaydet('setPage'),
    setFillColor: kaydet('setFillColor'), rect: kaydet('rect'), roundedRect: kaydet('roundedRect'), addImage: kaydet('addImage'),
    setFont: kaydet('setFont'), setFontSize: kaydet('setFontSize'), setTextColor: kaydet('setTextColor'), text: kaydet('text'),
    splitTextToSize: (t: string) => [t],
    addPage: kaydet('addPage'), setDrawColor: kaydet('setDrawColor'), setLineWidth: kaydet('setLineWidth'), line: kaydet('line'),
    getTextWidth: (t: string) => t.length * 2,
  };
}
const metinler = (d: ReturnType<typeof sahteDoc>) => d.c.filter(x => x[0] === 'text').map(x => ({ metin: x[1], x: x[2], y: x[3], opts: x[4] as Record<string, unknown> | undefined }));

describe('pdfBaslik', () => {
  it("varsayılan: marka bandı 32 mm, 'CETPA' + alt başlık solda, belge adı sağda; gövde Y = 38", () => {
    const d = sahteDoc();
    const y = pdfBaslik(d as never, { belgeAdi: 'SİPARİŞ FORMU', meta: 'No: SIP-1 | Tarih: 05.09.2026' });
    expect(y).toBe(PDF_BANT_YUKSEKLIK + 6);
    expect(d.c[0]).toEqual(['setFillColor', ...PDF_RENK.brand]);
    expect(d.c[1]).toEqual(['rect', 0, 0, 210, 32, 'F']);
    const m = metinler(d);
    expect(m[0]).toMatchObject({ metin: 'CETPA', x: 14, y: 15 });
    expect(m[1]).toMatchObject({ metin: 'SATIŞ & LOJİSTİK', x: 14, y: 21 });
    expect(m[2]).toMatchObject({ metin: 'SİPARİŞ FORMU', x: 196, y: 15, opts: { align: 'right' } });
    expect(m[3]).toMatchObject({ metin: 'No: SIP-1 | Tarih: 05.09.2026', y: 26 });
  });
  it("logo verilince 'CETPA' YAZISI yerine gerçek logo, renkli bantta beyaz rozet üstünde (2026-09-25 \"fiş te logo hatalı\")", () => {
    const d = sahteDoc();
    pdfBaslik(d as never, { belgeAdi: 'SİPARİŞ FİŞİ', logo: { dataUrl: 'data:image/png;base64,AAAA', oran: 3 } });
    const resim = d.c.filter(x => x[0] === 'addImage');
    expect(resim).toHaveLength(1);
    expect(resim[0].slice(1, 3)).toEqual(['data:image/png;base64,AAAA', 'PNG']);
    expect(resim[0][5]).toBeCloseTo(27, 5);                              // genişlik = yükseklik (9 mm) × oran
    expect(d.c.some(x => x[0] === 'roundedRect')).toBe(true);           // beyaz zemin
    expect(metinler(d).some(m => m.metin === 'CETPA')).toBe(false);
    expect(metinler(d).find(m => m.metin === 'SATIŞ & LOJİSTİK')?.y).toBeGreaterThan(21);   // rozetin altında
  });
  it("logo: null → bilerek yazı ('CETPA')", () => {
    const d = sahteDoc();
    pdfBaslik(d as never, { belgeAdi: 'X', logo: null });
    expect(d.c.some(x => x[0] === 'addImage')).toBe(false);
    expect(metinler(d)[0]).toMatchObject({ metin: 'CETPA' });
  });
  it('şablon rengi (Belge Tasarımcısı) bandı boyar — marka DEĞİL; meta yoksa 3 metin', () => {
    const d = sahteDoc();
    pdfBaslik(d as never, { belgeAdi: 'FİYAT TEKLİFİ', renk: [0, 122, 255] });
    expect(d.c[0]).toEqual(['setFillColor', 0, 122, 255]);
    expect(metinler(d)).toHaveLength(3);
  });
});

describe('ikincil ton — lacivert/yeşil bantta marka-şeftali yazı OLMAZ (3/n hakemi)', () => {
  it('marka bandında sabit şeftali tonları; başka renkte beyazla karıştırılmış aynı renk', () => {
    expect(ikincilTon(PDF_RENK.brand, 0.75)).toEqual(PDF_RENK.brandSoft);
    expect(ikincilTon(PDF_RENK.brand, 0.85)).toEqual(PDF_RENK.brandMeta);
    expect(ikincilTon([26, 58, 92], 0.75)).toEqual([198, 206, 214]);
    expect(ikincilTon([22, 163, 74], 0.85)).toEqual([220, 241, 228]);
  });
  it('pdfBaslik lacivert bantta alt başlık/meta rengi türetilmiş tondur, brandSoft değil', () => {
    const d = sahteDoc();
    pdfBaslik(d as never, { belgeAdi: 'CARİ EKSTRE', meta: 'x', renk: [26, 58, 92] });
    const renkler = d.c.filter(x => x[0] === 'setTextColor').map(x => x.slice(1));
    expect(renkler).not.toContainEqual([...PDF_RENK.brandSoft]);
    expect(renkler).toContainEqual([198, 206, 214]);
  });
});

describe('pdfAltBilgi — HER sayfaya', () => {
  it("düz mod (raporlar): bant YOK, gri 'CETPA • cetpa.com.tr • Sayfa i / n' sağda; ek not solda", () => {
    const d = sahteDoc(3);
    pdfAltBilgi(d as never, 'Kaynak: Mikro');
    expect(d.c.filter(x => x[0] === 'setPage').map(x => x[1])).toEqual([1, 2, 3]);
    expect(d.c.some(x => x[0] === 'rect')).toBe(false);
    const m = metinler(d);
    expect(m.filter(x => String(x.metin).includes('Sayfa')).map(x => x.metin)).toEqual(['CETPA  •  cetpa.com.tr  •  Sayfa 1 / 3', 'CETPA  •  cetpa.com.tr  •  Sayfa 2 / 3', 'CETPA  •  cetpa.com.tr  •  Sayfa 3 / 3']);
    expect(m.filter(x => x.metin === 'Kaynak: Mikro')).toHaveLength(3);
  });
  it('bant modu (müşteriye giden belge): her sayfada H-14..H renkli bant, sol metin (şablon footer) + sağda sayfa numarası', () => {
    const d = sahteDoc(2);
    pdfAltBilgi(d as never, { bant: [26, 58, 92], solMetin: 'Bu belge elektronik olarak oluşturulmuştur.' });
    const bantlar = d.c.filter(x => x[0] === 'rect');
    expect(bantlar).toHaveLength(2);
    expect(bantlar[0]).toEqual(['rect', 0, 283, 210, 14, 'F']);
    expect(d.c.filter(x => x[0] === 'setFillColor').every(x => x[1] === 26 && x[2] === 58 && x[3] === 92)).toBe(true);
    const m = metinler(d);
    expect(m.filter(x => x.metin === 'Bu belge elektronik olarak oluşturulmuştur.').map(x => x.y)).toEqual([291, 291]);
    expect(m.filter(x => String(x.metin).endsWith('Sayfa 2 / 2'))).toHaveLength(1);
  });
  it('bant modunda uzun sol metin TEK satıra kırpılır (sağdaki sayfa etiketiyle çakışmasın)', () => {
    const d = sahteDoc(1);
    d.splitTextToSize = (t: string) => [t.slice(0, 20), t.slice(20)];
    pdfAltBilgi(d as never, { bant: PDF_RENK.brand, solMetin: 'x'.repeat(40) });
    expect(metinler(d)[0].metin).toBe('x'.repeat(20));
  });
});

describe('pdfBilgiKutusu — müşteri / satıcı kutusu', () => {
  it('açık kutu + renkli başlık + verilen satırlar (y ofsetleri çağıranın); maxWidth geçer', () => {
    const d = sahteDoc();
    pdfBilgiKutusu(d as never, { x: 14, y: 38, w: 87, h: 32, baslik: 'MÜŞTERİ BİLGİLERİ', renk: [0, 122, 255], satirlar: [
      { metin: 'Akdeniz İnşaat', dy: 13, boyut: 9, renk: PDF_RENK.dark },
      { metin: 'Kadıköy, İstanbul', dy: 20, boyut: 8, renk: PDF_RENK.grey, maxWidth: 79 },
    ] });
    expect(d.c[0]).toEqual(['setFillColor', ...PDF_RENK.light]);
    expect(d.c[1]).toEqual(['roundedRect', 14, 38, 87, 32, 2, 2, 'F']);
    const m = metinler(d);
    expect(m[0]).toMatchObject({ metin: 'MÜŞTERİ BİLGİLERİ', x: 18, y: 44 });
    expect(d.c.find(x => x[0] === 'setTextColor')).toEqual(['setTextColor', 0, 122, 255]);
    expect(m[1]).toMatchObject({ metin: 'Akdeniz İnşaat', x: 18, y: 51 });
    expect(m[2]).toMatchObject({ metin: 'Kadıköy, İstanbul', y: 58, opts: { maxWidth: 79 } });
  });
});

describe('tek kaynak değişmezleri', () => {
  it('PDF_RENK.brand = index.css --color-brand (iki kaynak sapmasın)', () => {
    const css = readFileSync(join(__dirname, '..', 'index.css'), 'utf-8');
    const hex = /--color-brand:\s*#([0-9a-fA-F]{6})/.exec(css)?.[1] ?? '';
    expect(hex).not.toBe('');
    expect(PDF_RENK.brand).toEqual([parseInt(hex.slice(0, 2), 16), parseInt(hex.slice(2, 4), 16), parseInt(hex.slice(4, 6), 16)]);
  });
  it('pdfTabloStili: Roboto, marka başlık, açık zebra; vurgu rengi geçilebilir', () => {
    expect(pdfTabloStili().headStyles.fillColor).toEqual(PDF_RENK.brand);
    expect(pdfTabloStili([1, 2, 3]).headStyles.fillColor).toEqual([1, 2, 3]);
    expect(pdfTabloStili().styles.font).toBe('Roboto');
  });
});

// ── CETPA rapor kabuğu (RK1–RK6) ─────────────────────────────────────────────────────────────────────
type Sahte = ReturnType<typeof sahteDoc>;
const renkAtOnce = (d: Sahte, metin: unknown) => {
  const i = d.c.findIndex(x => x[0] === 'text' && x[1] === metin);
  return d.c.slice(0, i).filter(x => x[0] === 'setTextColor').at(-1)?.slice(1);
};
const boyutAtOnce = (d: Sahte, metin: unknown) => {
  const i = d.c.findIndex(x => x[0] === 'text' && x[1] === metin);
  return d.c.slice(0, i).filter(x => x[0] === 'setFontSize').at(-1)?.[1];
};

describe('CETPA_RENK', () => {
  it('CETPA raporlarının renkleri', () => {
    const hex = (h: string) => [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16));
    expect(CETPA_RENK).toEqual({
      metin: hex('1b1b1a'), ikincil: hex('52514e'), soluk: hex('8a8984'), dolgu: hex('f6f5f2'),
      baslikCizgisi: hex('cfcec9'), satirCizgisi: hex('e9e8e4'), marka: hex('EC1B24'),
    });
  });
});

describe('raporBasligi', () => {
  const opts = { belgeAdi: 'Satış Raporu', baslik: 'Satış raporu', giris: '3 kayıt.', dil: 'tr' as const, logo: null };
  it("bant çizilmez; logo yoksa marka renginde 'CETPA'; başlık 17 pt, giriş 8,5 pt ikincil", () => {
    const d = sahteDoc();
    const y = raporBasligi(d as never, opts);
    expect(d.c.some(x => x[0] === 'rect' || x[0] === 'roundedRect' || x[0] === 'addImage')).toBe(false);
    const m = metinler(d);
    expect(m[0]).toMatchObject({ metin: 'CETPA', x: 11, y: 11, opts: { baseline: 'top' } });
    expect(renkAtOnce(d, 'CETPA')).toEqual(CETPA_RENK.marka);
    expect(boyutAtOnce(d, 'Satış raporu')).toBe(17);
    const giris = m.find(x => JSON.stringify(x.metin) === JSON.stringify(['3 kayıt.']))!;
    expect(giris.x).toBe(11);
    expect(Number(giris.y)).toBeGreaterThan(Number(m.find(x => x.metin === 'Satış raporu')!.y));
    expect(y).toBeGreaterThan(Number(giris.y));
  });
  it('sağ blok: belge adı (10 pt kalın), üretim tarihi GG.AA.YYYY, gizlilik; sağa yaslı ve alt alta', () => {
    const d = sahteDoc();
    raporBasligi(d as never, opts);
    const sag = metinler(d).filter(x => x.x === 199);
    expect(sag).toHaveLength(3);
    expect(sag[0].metin).toBe('Satış Raporu');
    expect(String(sag[1].metin)).toMatch(/^\d{2}\.\d{2}\.\d{4}$/);
    expect(sag[2].metin).toBe('Şirket içi, gizli');
    expect(sag.every(x => x.opts?.align === 'right')).toBe(true);
    expect(sag.map(x => Number(x.y))).toEqual([...sag.map(x => Number(x.y))].sort((a, b) => a - b));
    expect(new Set(sag.map(x => x.y)).size).toBe(3);
    expect(boyutAtOnce(d, 'Satış Raporu')).toBe(10);
    expect(boyutAtOnce(d, 'Şirket içi, gizli')).toBe(8);
    expect(renkAtOnce(d, 'Şirket içi, gizli')).toEqual(CETPA_RENK.ikincil);
  });
  it("EN: 'Internal, confidential'; tarih yine GG.AA.YYYY", () => {
    const d = sahteDoc();
    raporBasligi(d as never, { ...opts, dil: 'en' });
    const sag = metinler(d).filter(x => x.x === 199);
    expect(String(sag[1].metin)).toMatch(/^\d{2}\.\d{2}\.\d{4}$/);
    expect(sag[2].metin).toBe('Internal, confidential');
  });
  it("logo verilince 11 mm yükseklikte, x = 11 mm; 'CETPA' yazısı yok", () => {
    const d = sahteDoc();
    raporBasligi(d as never, { ...opts, logo: { dataUrl: 'data:image/png;base64,AAAA', oran: 3 } });
    expect(d.c.find(x => x[0] === 'addImage')).toEqual(['addImage', 'data:image/png;base64,AAAA', 'PNG', 11, 11, 33, 11]);
    expect(metinler(d).some(x => x.metin === 'CETPA')).toBe(false);
  });
  it('giriş sarılınca gövde Y ilerler', () => {
    const tek = raporBasligi(sahteDoc() as never, opts);
    const d = sahteDoc();
    d.splitTextToSize = () => ['a', 'b', 'c'];
    expect(raporBasligi(d as never, opts)).toBeGreaterThan(tek + 5);
  });
});

describe('raporBolumu', () => {
  it('marka renginde numara + 11 pt kalın başlık; y üst kenar, dönen Y bloğun altında', () => {
    const d = sahteDoc();
    const y = raporBolumu(d as never, 100, 2, 'Oranlara göre');
    const m = metinler(d);
    expect(m[0]).toMatchObject({ metin: '2', x: 11, y: 100, opts: { baseline: 'top' } });
    expect(m[1]).toMatchObject({ metin: 'Oranlara göre', y: 100 });
    expect(Number(m[1].x)).toBeGreaterThan(13);
    expect(renkAtOnce(d, '2')).toEqual(CETPA_RENK.marka);
    expect(renkAtOnce(d, 'Oranlara göre')).toEqual(CETPA_RENK.metin);
    expect(boyutAtOnce(d, 'Oranlara göre')).toBe(11);
    expect(d.c.some(x => x[0] === 'addPage')).toBe(false);
    expect(y).toBeGreaterThan(104);
  });
  it('eşik: y + 30 = sayfa − 14 aynı sayfada; aşınca yeni sayfa, başlık 11 mm’de', () => {
    const sinirda = sahteDoc();
    raporBolumu(sinirda as never, 253, 1, 'Özet');
    expect(sinirda.c.some(x => x[0] === 'addPage')).toBe(false);
    const asan = sahteDoc();
    const y = raporBolumu(asan as never, 253.5, 1, 'Özet');
    expect(asan.c.filter(x => x[0] === 'addPage')).toHaveLength(1);
    expect(metinler(asan).every(x => x.y === 11)).toBe(true);
    expect(y).toBeGreaterThan(11);
    expect(y).toBeLessThan(30);
  });
});

describe('raporNotu', () => {
  it('dolgu renginde yuvarlak kutu, 7,9 pt ikincil; sarma boyut ayarlandıktan SONRA', () => {
    const d = sahteDoc();
    let sarmadakiBoyut: unknown;
    d.splitTextToSize = () => { sarmadakiBoyut = d.c.filter(x => x[0] === 'setFontSize').at(-1)?.[1]; return ['bir', 'iki']; };
    const y = raporNotu(d as never, 50, 'uzun not');
    expect(sarmadakiBoyut).toBe(7.9);
    const kutu = d.c.find(x => x[0] === 'roundedRect')!;
    expect(kutu.slice(1, 4)).toEqual([11, 50, 188]);
    expect(d.c.find(x => x[0] === 'setFillColor')!.slice(1)).toEqual(CETPA_RENK.dolgu);
    const m = metinler(d)[0];
    expect(m.metin).toEqual(['bir', 'iki']);
    expect(Number(m.y)).toBeGreaterThan(50);
    expect(renkAtOnce(d, m.metin)).toEqual(CETPA_RENK.ikincil);
    expect(y).toBeGreaterThan(50 + Number(kutu[4]));
    expect(d.c.some(x => x[0] === 'addPage')).toBe(false);
  });
  it('altı sayfa − 14’ü aşacaksa yeni sayfa; kutu 11 mm’de, dönen Y o sayfaya ait', () => {
    const d = sahteDoc();
    const y = raporNotu(d as never, 280, 'not');
    expect(d.c.filter(x => x[0] === 'addPage')).toHaveLength(1);
    expect(d.c.findIndex(x => x[0] === 'addPage')).toBeLessThan(d.c.findIndex(x => x[0] === 'roundedRect'));
    expect(d.c.find(x => x[0] === 'roundedRect')![2]).toBe(11);
    expect(y).toBeGreaterThan(11);
    expect(y).toBeLessThan(40);
  });
});

describe('raporAltBilgisi — HER sayfaya, bant yok', () => {
  it.each([
    ['tr' as const, 'ÇETPA · Satış Raporu · Şirket içi, gizli', 'Sayfa'],
    ['en' as const, 'ÇETPA · Satış Raporu · Internal, confidential', 'Page'],
  ])('%s', (dil, sol, sayfa) => {
    const d = sahteDoc(3);
    raporAltBilgisi(d as never, { belgeAdi: 'Satış Raporu', dil });
    expect(d.c.filter(x => x[0] === 'setPage').map(x => x[1])).toEqual([1, 2, 3]);
    expect(d.c.some(x => x[0] === 'rect')).toBe(false);
    const m = metinler(d);
    expect(m.filter(x => x.metin === sol).map(x => x.x)).toEqual([11, 11, 11]);
    expect(m.filter(x => x.x === 199).map(x => x.metin)).toEqual([1, 2, 3].map(i => `${sayfa} ${i} / 3`));
    expect(boyutAtOnce(d, sol)).toBe(7);
    expect(renkAtOnce(d, sol)).toEqual(CETPA_RENK.soluk);
    expect(m.some(x => String(x.metin).includes('cetpa.com.tr'))).toBe(false);
  });
});

describe('raporTabloStili — gerçek autoTable', () => {
  const ciz = async (satir: number) => {
    const doc = new jsPDF();
    await registerTurkishFont(doc);
    const basliklar: { sayfa: number; y: number }[] = [];
    autoTable(doc, {
      ...raporTabloStili([1]), startY: 40,
      head: [['Ad', 'Tutar']], body: Array.from({ length: satir }, (_, i) => [`Satır ${i + 1}`, '1.234,56 TL']),
      didDrawCell: d => { if (d.section === 'head' && d.column.index === 0) basliklar.push({ sayfa: doc.getCurrentPageInfo().pageNumber, y: d.cell.y }); },
    });
    return { doc, basliklar, tablo: (doc as unknown as { lastAutoTable: Table }).lastAutoTable };
  };
  it('1. sütunun başlık ve gövde hücresi sağa yaslı, 0. sütun sola', async () => {
    const { tablo } = await ciz(2);
    expect(tablo.head[0].cells[1].styles.halign).toBe('right');
    expect(tablo.body[0].cells[1].styles.halign).toBe('right');
    expect(tablo.head[0].cells[0].styles.halign).toBe('left');
    expect(tablo.body[0].cells[0].styles.halign).toBe('left');
  });
  it('görünümün tamamı stilden: Roboto 8,2 pt, dolgusuz başlık, yalnız alt çizgi', async () => {
    const { tablo } = await ciz(1);
    const bas = tablo.head[0].cells[0].styles, govde = tablo.body[0].cells[0].styles;
    expect(govde).toMatchObject({ font: 'Roboto', fontSize: 8.2, textColor: CETPA_RENK.metin, lineColor: CETPA_RENK.satirCizgisi });
    expect(bas).toMatchObject({ font: 'Roboto', fontStyle: 'bold', fontSize: 7.2, textColor: CETPA_RENK.ikincil, fillColor: false, lineColor: CETPA_RENK.baslikCizgisi });
    expect(Object.keys(bas.lineWidth as object)).toEqual(['bottom']);
    expect(Object.keys(govde.lineWidth as object)).toEqual(['bottom']);
    expect(govde.fillColor).toBe(false);
    expect(tablo.settings.margin).toEqual({ top: 11, right: 11, bottom: 14, left: 11 });
    expect(tablo.settings.showHead).toBe('everyPage');
    expect(tablo.settings.rowPageBreak).toBe('avoid');
  });
  it('ikinci sayfada tablo 11 mm’den başlar, başlık yinelenir', async () => {
    const { basliklar } = await ciz(80);
    expect(basliklar.map(b => b.sayfa).slice(0, 2)).toEqual([1, 2]);
    expect(basliklar[1].y).toBeCloseTo(11, 5);
  });
  it('çok uzun ad yalnız kendi sütununda sarılır: tutar ve bölünmez sütun tek satır kalır', async () => {
    const doc = new jsPDF();
    await registerTurkishFont(doc);
    autoTable(doc, {
      ...raporTabloStili([1], [2]), startY: 40,
      head: [['Müşteri', 'Tutar', 'Durum']],
      body: [['ÖRNEK YAPI MALZEMELERİ SANAYİ VE TİCARET '.repeat(6).trim(), '1.234.567,89 TL', 'Teslim Edildi'], ['Örnek', '1.000,00 TL', 'İptal Edildi']],
    });
    const { body } = (doc as unknown as { lastAutoTable: Table }).lastAutoTable;
    expect(body[0].cells[0].text.length).toBeGreaterThan(1);
    expect(body.map(r => [r.cells[1].text, r.cells[2].text])).toEqual([
      [['1.234.567,89 TL'], ['Teslim Edildi']], [['1.000,00 TL'], ['İptal Edildi']],
    ]);
  });
});
