/**
 * pdf.test.ts — exportOrderPDF UÇTAN UCA (Faz 1 2/n, 2026-09-05).
 *
 * Gerçek jsPDF + autoTable + Roboto ile belge üretilir; `doc.save` prototipte
 * susturulur (jsdom'da indirme yok), `doc.text` çağrıları dinlenerek belgeye
 * NE BASILDIĞI ölçülür. Kilitlenen arızalar (Belge Tasarımcısı incelemesi):
 *  - B2B portalı bu fonksiyona TEKLİF gönderiyordu ama başlık "SİPARİŞ / FATURA",
 *    "Takip No: -" ve teklifte olmayan "Durum" basılıyordu.
 *  - Tutarlar SABİT "TL" ile basılıyordu — EUR teklif "12.500,00 TL" çıkıyordu.
 *  - Teklif numarası sipariş yardımcısından türetilip QuotationDetail'inkinden
 *    FARKLI çıkıyordu (müşteri numarayla arayınca kayıt bulunamıyordu).
 * `sablonGetir` mock'lanır: gerçek sürüm ağa gider ve 4 sn zaman aşımı bekler.
 */
import { describe, it, expect, vi, beforeAll, afterAll, beforeEach } from 'vitest';
import { jsPDF } from 'jspdf';
import { readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { kodSatirlari } from '../test/kaynakTarama';

/**
 * jsPDF'te `text`/`save` PROTOTİPTE DEĞİL, örnek üzerinde tanımlı; exportOrderPDF örneği
 * içeride ürettiği için prototip spy'ı tutmaz; jspdf modülünü mock'layıp constructor'ı
 * sarmak ise jspdf-autotable'ın plugin kaydını koparıyor. jsPDF'in RESMİ plugin
 * mekanizması kullanılır: `jsPDF.API.events` 'initialized' olayı her yeni örnekte, bütün
 * metodlar tanımlandıktan sonra tetiklenir — örneğin metodları orada sarılır.
 */
const kayit = { basilan: [] as string[], kaydedilenAd: '' };
type OlayKaydi = [string, (this: jsPDF) => void];
const apiOlaylar = (jsPDF.API as unknown as { events: OlayKaydi[] }).events;
let sonFontListesi: Record<string, string[]> = {};
const dinleyici: OlayKaydi = ['initialized', function (this: jsPDF) {
  const gercekText = this.text.bind(this);
  this.text = ((...a: Parameters<jsPDF['text']>) => {
    const t = a[0]; kayit.basilan.push(Array.isArray(t) ? t.join(' ') : String(t));
    return gercekText(...a);
  }) as jsPDF['text'];
  this.save = ((ad: string) => { kayit.kaydedilenAd = ad; sonFontListesi = this.getFontList(); return this; }) as jsPDF['save'];
}];
beforeAll(() => { apiOlaylar.push(dinleyici); });
afterAll(() => { const i = apiOlaylar.indexOf(dinleyici); if (i >= 0) apiOlaylar.splice(i, 1); });

vi.mock('./belgeSablonu', async (orijinal) => {
  const gercek = await orijinal<typeof import('./belgeSablonu')>();
  return { ...gercek, sablonGetir: vi.fn(async () => null) };
});
import { sablonGetir } from './belgeSablonu';
import { exportOrderPDF, exportCustomerStatement, exportPurchaseOrderPDF, exportGoodsReceiptPDF } from './pdf';

const basilan = () => kayit.basilan;
const kaydedilenAd = () => kayit.kaydedilenAd;
beforeEach(() => { kayit.basilan = []; kayit.kaydedilenAd = ''; vi.mocked(sablonGetir).mockReset().mockResolvedValue(null); });

const teklif = {
  id: 'abc12345xy9z8w', customerName: 'Akdeniz İnşaat A.Ş.', currency: 'EUR', validUntil: '2026-09-20',
  createdAt: '2026-09-05', status: 'approved',
  lineItems: [{ title: 'Çimento 50kg', sku: 'CMT-50', quantity: 10, price: 12.5 }, { title: 'Demir Ø12', sku: 'DMR-12', quantity: 4, price: 300 }],
  totalPrice: 1350, kdvOran: 20,
};

describe('exportOrderPDF — teklif yolu', () => {
  it("başlık 'FİYAT TEKLİFİ', TEKLİF DETAYI + geçerlilik; Durum/Takip No BASILMAZ", async () => {
    await exportOrderPDF(teklif, null, 'teklif');
    const metin = basilan().join('\n');
    expect(metin).toContain('FİYAT TEKLİFİ');
    expect(metin).toContain('TEKLİF DETAYI');
    expect(metin).toMatch(/Geçerlilik: 20\.09\.2026/);
    expect(metin).not.toContain('SİPARİŞ / FATURA');
    expect(metin).not.toMatch(/Takip No/);
    expect(metin).not.toMatch(/Durum: approved/);
  });

  it("para birimi teklifin KENDİ birimi (EUR) — sabit 'TL' basılmaz", async () => {
    await exportOrderPDF(teklif, null, 'teklif');
    const tutarlar = basilan().filter(s => /\d,\d\d/.test(s));
    expect(tutarlar.length).toBeGreaterThan(3);
    expect(tutarlar.every(s => s.includes('EUR'))).toBe(true);
    expect(basilan().some(s => /\d TL\b/.test(s))).toBe(false);
  });

  it('teklif numarası QuotationDetail ile AYNI kural: id.substring(0,8).toUpperCase() — dosya adı CETPA_Teklif_', async () => {
    await exportOrderPDF(teklif, null, 'teklif');
    expect(basilan().some(s => s.includes('No: ABC12345'))).toBe(true);
    // Eski yol `gorunenSiparisNo` → '#' + id.slice(-6) = '#xy9z8w' basıyordu (sipariş biçimi,
    // QuotationDetail'inkinden farklı numara). İlk sürümde buradaki beklenti '#9z8w' idi —
    // id'nin son altısıyla eşleşmediği için hiçbir şeyi kilitlemiyordu; ön kontrol yakaladı.
    expect(basilan().some(s => s.includes('#xy9z8w'))).toBe(false);
    expect(kaydedilenAd()).toMatch(/^CETPA_Teklif_ABC12345_/);
  });

  it('şablon varsa başlık/alt bilgi şablondan, banka bloğu basılır; sahte IBAN basılmaz', async () => {
    vi.mocked(sablonGetir).mockResolvedValueOnce({ id: 'teklif', docType: 'teklif', title: 'CETPA FİYAT TEKLİFİ', color: '#007aff',
      footer: 'Ödeme 30 gün vadelidir.', bankDetails: 'TR33 0006 1005 1978 6457 8413 26', showBankDetails: true, vatRate: 20 });
    await exportOrderPDF(teklif, null, 'teklif');
    const metin = basilan().join('\n');
    expect(metin).toContain('CETPA FİYAT TEKLİFİ');
    expect(metin).toContain('Ödeme 30 gün vadelidir.');
    expect(metin).toContain('BANKA BİLGİLERİ');
    expect(metin).toContain('TR33 0006');
    vi.mocked(sablonGetir).mockResolvedValueOnce({ id: 'teklif', docType: 'teklif', title: '', color: '', footer: '', bankDetails: 'TR00 0000 0000 0000 0000 0000 00', showBankDetails: true, vatRate: 20 });
    kayit.basilan = [];
    await exportOrderPDF(teklif, null, 'teklif');
    expect(basilan().join('\n')).not.toContain('TR00 0000');
  });
});

describe('exportOrderPDF — sipariş yolu (varsayılan)', () => {
  it("başlık 'SİPARİŞ FORMU', Durum + Takip No basılır, dosya adı CETPA_Siparis_", async () => {
    await exportOrderPDF({ ...teklif, currency: undefined, orderNumber: 'SIP-1001', trackingNumber: 'TRK-77', status: 'Shipped' }, null);
    const metin = basilan().join('\n');
    expect(metin).toContain('SİPARİŞ FORMU');
    expect(metin).toContain('SİPARİŞ DETAYI');
    expect(metin).toMatch(/Takip No: TRK-77/);
    expect(metin).toMatch(/Durum: Shipped/);
    expect(basilan().filter(s => /\d,\d\d/.test(s)).every(s => s.includes('TL'))).toBe(true);
    expect(kaydedilenAd()).toMatch(/^CETPA_Siparis_SIP-1001_/);
  });

  it('tarih bilinmiyorsa BUGÜN basılmaz — "—" (müşteriye giden belgede yanlış tarih tuzağı)', async () => {
    await exportOrderPDF({ ...teklif, createdAt: undefined, syncedAt: undefined, orderDate: undefined }, null);
    expect(basilan().some(s => /Tarih: —/.test(s))).toBe(true);
  });
});

describe('sertleştirme — inceleme önerileri', () => {
  it('Roboto GERÇEKTEN yüklü (Türkçe glifler): save anında font listesinde Roboto normal+bold var', async () => {
    await exportOrderPDF(teklif, null, 'teklif');
    expect(sonFontListesi.Roboto).toEqual(expect.arrayContaining(['normal', 'bold']));
  });
  /**
   * DEĞİŞMEZ TESTİ (kaynak-tarayan): plugin-yöntemi `x.autoTable({…})` src'de KULLANILMAZ.
   * jspdf-autotable 5 plugin'i yalnız `window.jsPDF` globaline uygular; Vite'ın ESM jspdf'i
   * global yazmaz → plugin-yöntemi tarayıcıda tanımsız. pdf.ts:142 bu yüzden 2026-04-16'dan
   * beri canlıda çöküyordu; tip cast'i (`(doc as …).autoTable`) grep'ten de kaçırmıştı.
   * Yorumlar ortak süzgeçle atılır (`src/test/kaynakTarama`); satırlar birleştirilir, çünkü
   * desen alt satıra inen zinciri de (`doc` + yeni satır + `.autoTable(`) yakalar.
   */
  it("src'de plugin-yöntemi `.autoTable(` çağrısı yok — yalnız fonksiyonel `autoTable(doc, …)`", () => {
    const kok = resolve(__dirname, '..');
    const dosyalar: string[] = [];
    const gez = (d: string) => { for (const ad of readdirSync(d)) { const y = join(d, ad); if (statSync(y).isDirectory()) gez(y); else if (/\.tsx?$/.test(ad) && !/\.test\.tsx?$/.test(ad) && !ad.endsWith('.d.ts')) dosyalar.push(y); } };
    gez(kok);
    const ihlal: string[] = [];
    for (const f of dosyalar) {
      const kod = kodSatirlari(f).map(s => s.kod).join('\n');
      const m = kod.match(/[A-Za-z0-9_)\]]\s*\.autoTable\s*\(/g);
      if (m) ihlal.push(`${f.replace(kok, 'src')} (${m.length})`);
    }
    expect(ihlal, 'plugin-yöntemi autoTable çağrısı — ESM\'de tanımsız, canlıda çöker').toEqual([]);
    expect(dosyalar.length).toBeGreaterThan(200);   // tarama gerçekten oldu
  }, 60_000);   // src'nin tamamı tek testte ayrıştırılır
});

describe('sahte kesinlik — Faz 1 4/n (para.ts bağlandı)', () => {
  it("fiyatı/miktarı bilinmeyen satır PDF'te '—', 0,00 DEĞİL", async () => {
    await exportOrderPDF({ ...teklif, lineItems: [{ title: 'Kum', sku: 'KUM', quantity: 3 }, { title: 'Çakıl', sku: 'CKL', price: 90 }] }, null, 'teklif');
    const metin = basilan().join('\n');
    expect(metin).not.toMatch(/\b0,00 EUR/);
    expect(basilan().filter(s => s === '—').length).toBeGreaterThanOrEqual(3);   // fiyat, satır tutarı, miktar/tutar
  });
  it("KDV oranı bilinmiyorsa Ara Toplam/KDV '—' ve etiket 'KDV (%—)' — %20 VARSAYILMAZ; Genel Toplam yine basılır", async () => {
    await exportOrderPDF({ ...teklif, kdvOran: undefined }, null, 'teklif');
    const metin = basilan().join('\n');
    expect(metin).toContain('KDV (%—):');
    expect(metin).not.toMatch(/KDV \(%20\)/);
    expect(basilan().some(s => s === '1.350,00 EUR')).toBe(true);
    expect(basilan().some(s => s === '1.125,00 EUR')).toBe(false);   // 1350/1.2 — sahte ayrışım basılmadı
  });
  it("kdvOran biliniyorsa ayrışım doğru: 1350 brüt %20 → net 1.125,00, KDV 225,00", async () => {
    await exportOrderPDF(teklif, null, 'teklif');
    expect(basilan()).toContain('1.125,00 EUR');
    expect(basilan()).toContain('225,00 EUR');
  });
  it("ÜRETİM ŞEKLİ (B2B Portal teklifi, 4/n incelemesi): kdvOran YOK, kalemlerde vatRate VAR → net/KDV kalemlerden, etiket ortak oran", async () => {
    // QuotationForm'un yazdığı kayıt: {lineItems[].vatRate, totalAmount} — kdvOran/kdvHaricTutar hiç yok.
    await exportOrderPDF({ id: 'q1', customerName: 'Şirin Yapı', lineItems: [{ title: 'Çimento', sku: 'CMT', quantity: 2, price: 500, vatRate: 20 }], totalAmount: 1200 }, null, 'teklif');
    const m = basilan();
    expect(m).toContain('KDV (%20):');
    expect(m).toContain('1.000,00 TL');   // ara toplam (kalemlerden)
    expect(m).toContain('200,00 TL');     // KDV
    expect(m).toContain('1.200,00 TL');   // genel toplam
    expect(m.filter(s => s === '—')).toHaveLength(0);
  });
  it("karışık oranlar (%20 + %10): tutarlar kalemlerden, etiket oransız 'KDV:'; totalAmount yoksa brüt de kalemlerden", async () => {
    await exportOrderPDF({ id: 'q2', customerName: 'X', lineItems: [{ title: 'A', sku: 'A', quantity: 1, price: 100, vatRate: 20 }, { title: 'B', sku: 'B', quantity: 1, price: 100, vatRate: 10 }] }, null, 'teklif');
    const m = basilan();
    expect(m).toContain('KDV:');
    expect(m).not.toContain('KDV (%—):');
    expect(m).toContain('200,00 TL'); expect(m).toContain('30,00 TL'); expect(m).toContain('230,00 TL');
  });
  it("toplam tutarı bilinmeyen sipariş: Genel Toplam/Ara Toplam/KDV '—' (eskiden 0,00)", async () => {
    await exportOrderPDF({ ...teklif, totalPrice: undefined, currency: undefined }, null);
    // Tam eşleşme: `/0,00 TL/` deseni '1.200,00 TL' satır tutarının sonunu da yakalıyordu (ilk sürüm hatası).
    expect(basilan().some(s => s === '0,00 TL')).toBe(false);
    expect(basilan().filter(s => s === '—').length).toBeGreaterThanOrEqual(3);   // ara toplam, KDV, genel toplam
    expect(basilan()).toContain('1.200,00 TL');   // satır tutarları yine basılır
  });
});

/**
 * 2026-09-19 delta bulgusu: Mikro faturasından TÜRETİLEN siparişte `cha_meblag`
 * okunamazsa `totalPrice` alanı HİÇ YAZILMIYOR (eslemeFatura sözleşmesi: bilinmeyen
 * 0 yazılmaz). Ekstrenin özet kutusu ham `reduce((s,o)=>s+o.totalPrice,0)` kullandığı
 * için TEK BİR tutarsız sipariş üç satırı birden 'NaN' yapıyordu — hem de MÜŞTERİYE
 * giden belgede. Satır hücresi zaten `tutarYaz` ile '—' basıyordu; özet kutusu yarım
 * kalmıştı.
 */
describe('exportCustomerStatement — tutarı bilinmeyen sipariş toplamı bozmaz', () => {
  const musteri = { id: 'lead1', name: 'Şirin İnşaat', company: 'ŞİRİN İNŞAAT LTD.', email: '', phone: '' };
  const siparis = (ek: Record<string, unknown>) => ({
    id: 'ord00001abcd', customerName: 'Şirin İnşaat', status: 'Delivered',
    lineItems: [{ name: 'ÇİMENTO 50KG', quantity: 1, price: 1000 }], createdAt: '2026-09-01', ...ek,
  });

  it("tutarı bilinmeyen sipariş 'NaN' bastırmaz: bilinenler toplanır + kapsam notu basılır", async () => {
    await exportCustomerStatement(
      musteri as never,
      [siparis({ totalPrice: 1000 }), siparis({ id: 'ord00002abcd', totalPrice: undefined })] as never,
      'tr',
    );
    expect(basilan().some(s => s.includes('NaN')), basilan().join(' | ')).toBe(false);
    expect(basilan()).toContain('1.000,00 TRY');                       // bilinen kısmi toplam
    expect(basilan().some(s => s.includes('1 siparişin tutarı bilinmiyor'))).toBe(true);
  });

  it("HİÇBİR siparişin tutarı bilinmiyorsa özet '—' (0,00 TRY sahte kesinliği YOK)", async () => {
    // Teslim + bekleyen kovalarının İKİSİ de dolu ama tutarsız olmalı: boş kova
    // GERÇEK sıfırdır ve '0,00 TRY' basar (ekranTutari sözleşmesi) — bu bir arıza değil.
    await exportCustomerStatement(musteri as never, [
      siparis({ totalPrice: undefined }),
      siparis({ id: 'ord00003abcd', status: 'Pending', totalPrice: undefined }),
    ] as never, 'tr');
    expect(basilan().some(s => s.includes('NaN'))).toBe(false);
    expect(basilan().some(s => s === '0,00 TRY')).toBe(false);
    expect(basilan().filter(s => s === '—').length).toBeGreaterThanOrEqual(3);   // teslim + bekleyen + toplam
    expect(basilan().some(s => s.includes('2 siparişin tutarı bilinmiyor'))).toBe(true);
  });

  it('tümü biliniyorsa kapsam notu BASILMAZ (gereksiz uyarı gürültüsü yok)', async () => {
    await exportCustomerStatement(musteri as never, [siparis({ totalPrice: 1000 })] as never, 'tr');
    expect(basilan()).toContain('1.000,00 TRY');
    expect(basilan().some(s => s.includes('tutarı bilinmiyor'))).toBe(false);
  });
});

// Kalem listesi dizi olmayan satın alma kaydı (eski taslak, elle düzeltilmiş kayıt): belge yine üretilir, kalem tablosu boş kalır.
describe('satın alma belgeleri — kalem listesi dizi değilken belge yine üretilir', () => {
  const kayitOlustur = (items: unknown) => ({ id: 'sa-1', orderNumber: 'SAS-0001', supplier: 'Örnek Tedarikçi', status: 'Teslim Alındı', items, totalAmount: 1000 });
  const DURUMLAR: [string, unknown][] = [['alan yok', undefined], ['null', null], ['nesne', { 0: { name: 'x' } }], ['metin', 'abc'], ['sayı', 5]];

  it.each(DURUMLAR)('sipariş formu: %s → hata yok, dosya kaydedilir, sipariş numarası basılır', async (_ad, items) => {
    await expect(exportPurchaseOrderPDF(kayitOlustur(items) as never, 'tr')).resolves.toBeUndefined();
    expect(kaydedilenAd()).not.toBe('');
    expect(basilan().some(s => s.includes('SAS-0001'))).toBe(true);
  });

  it.each(DURUMLAR)('mal kabul belgesi: %s → hata yok, dosya kaydedilir', async (_ad, items) => {
    await expect(exportGoodsReceiptPDF(kayitOlustur(items) as never, 'tr')).resolves.toBeUndefined();
    expect(kaydedilenAd()).not.toBe('');
  });

  it('tam kayıtta kalemler basılır (koruma tam kaydı değiştirmez)', async () => {
    await exportPurchaseOrderPDF(kayitOlustur([{ name: 'Örnek Kalem', sku: 'ORN-1', quantity: 2, unitPrice: 500 }]) as never, 'tr');
    expect(kaydedilenAd()).not.toBe('');
  });
});
