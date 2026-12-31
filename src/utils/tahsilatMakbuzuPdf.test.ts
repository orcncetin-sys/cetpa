/**
 * tahsilatMakbuzuPdf.test.ts: makbuz PDF'i (şartname «Tahsilat makbuzu» MK11, MK15 «Basım»). Gerçek jsPDF + gömülü Roboto;
 * `text`, `addImage` ve `save` örnek üzerinde sarılır (`pdf.test.ts` kalıbı), belgeye NE, NEREYE basıldığı ölçülür.
 * Bütün veriler uydurmadır; kaşe görseli kodla üretilmiş küçük PNG'dir.
 */
import { describe, it, expect, vi, beforeAll, afterAll, beforeEach, afterEach } from 'vitest';
import { jsPDF } from 'jspdf';
import { crc32, deflateSync } from 'node:zlib';

const fontsuz = vi.hoisted(() => ({ acik: false }));
vi.mock('./pdfFont', async orijinal => {
  const gercek = await orijinal<typeof import('./pdfFont')>();
  return { registerTurkishFont: async (doc: jsPDF) => { if (!fontsuz.acik) await gercek.registerTurkishFont(doc); } };
});

import {
  bosMakbuzPdfIndir, tahsilatMakbuzuPdfIndir, MakbuzPdfHatasi, type BasilacakMakbuz, type MakbuzBasim,
} from './tahsilatMakbuzuPdf';
import { tutarYazisi } from './tutarYazisi';
import { TAHSILAT_MAKBUZU, tahsilatMakbuzuMetni } from '../i18n/tahsilatMakbuzu';

interface Yazi { metin: string; x: number; y: number; sol: number; sag: number; boyut: number; renk: string; sayfa: number }
interface Gorsel { x: number; y: number; en: number; boy: number; ad: string; bicim: string; sayfa: number }
const kayit = {
  yazilar: [] as Yazi[], gorseller: [] as Gorsel[], dosyalar: [] as string[], sayfa: 0, olcu: [] as number[][],
};

type OlayKaydi = [string, (this: jsPDF) => void];
const apiOlaylar = (jsPDF.API as unknown as { events: OlayKaydi[] }).events;
const dinleyici: OlayKaydi = ['initialized', function (this: jsPDF) {
  const sayfaNo = () => this.getCurrentPageInfo().pageNumber;
  const gercekText = this.text.bind(this);
  this.text = ((...a: Parameters<jsPDF['text']>) => {
    const [t, x, y, secenek] = a as [string, number, number, { align?: string } | undefined];
    const en = this.getTextWidth(t);
    const sol = secenek?.align === 'right' ? x - en : secenek?.align === 'center' ? x - en / 2 : x;
    kayit.yazilar.push({ metin: t, x, y, sol, sag: sol + en, boyut: this.getFontSize(), renk: this.getTextColor(), sayfa: sayfaNo() });
    return gercekText(...a);
  }) as jsPDF['text'];
  const gercekGorsel = this.addImage.bind(this) as (...a: unknown[]) => jsPDF;
  this.addImage = ((...a: unknown[]) => {
    const [, bicim, x, y, en, boy, ad] = a as [string, string, number, number, number, number, string];
    kayit.gorseller.push({ bicim, x, y, en, boy, ad, sayfa: sayfaNo() });
    return gercekGorsel(...a);
  }) as jsPDF['addImage'];
  this.save = ((ad: string) => {
    kayit.dosyalar.push(ad);
    kayit.sayfa = this.getNumberOfPages();
    kayit.olcu = Array.from({ length: kayit.sayfa }, (_, i) => {
      this.setPage(i + 1);
      return [Math.round(this.internal.pageSize.getWidth()), Math.round(this.internal.pageSize.getHeight())];
    });
    return this;
  }) as jsPDF['save'];
}];
beforeAll(() => { apiOlaylar.push(dinleyici); });
afterAll(() => { const i = apiOlaylar.indexOf(dinleyici); if (i >= 0) apiOlaylar.splice(i, 1); });
beforeEach(() => { kayit.yazilar = []; kayit.gorseller = []; kayit.dosyalar = []; kayit.sayfa = 0; kayit.olcu = []; fontsuz.acik = false; });
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

/** Tek renk küçük PNG (RGB, saydamlıksız). */
function png(en: number, boy: number): string {
  const parca = (tur: string, veri: Buffer): Buffer => {
    const govde = Buffer.concat([Buffer.from(tur), veri]);
    const uzunluk = Buffer.alloc(4); uzunluk.writeUInt32BE(veri.length);
    const ozet = Buffer.alloc(4); ozet.writeUInt32BE(crc32(govde));
    return Buffer.concat([uzunluk, govde, ozet]);
  };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(en, 0); ihdr.writeUInt32BE(boy, 4); ihdr[8] = 8; ihdr[9] = 2;
  const ham = Buffer.alloc((en * 3 + 1) * boy, 90);
  for (let y = 0; y < boy; y++) ham[y * (en * 3 + 1)] = 0;
  const dosya = Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'), parca('IHDR', ihdr), parca('IDAT', deflateSync(ham)), parca('IEND', Buffer.alloc(0)),
  ]);
  return `data:image/png;base64,${dosya.toString('base64')}`;
}

const basim: MakbuzBasim = {
  firma: {
    unvan: 'ÖRNEK YAPI MALZEMELERİ SANAYİ VE TİCARET ANONİM ŞİRKETİ', adres: 'Deneme Mah. Uydurma Cad. No: 1 Merkez / ŞEHİR',
    telefon: '+90 000 000 00 00', eposta: 'bilgi@ornek.test', web: 'www.ornek.test', vergiDairesi: 'Merkez', vergiNo: '1111111111',
  },
  ek: { kase: png(88, 36), sicilNo: '000000', slogan: 'UYDURMA SLOGAN', kisaAd: 'ÖRNEK' },
};
const eksiz: MakbuzBasim = { firma: basim.firma, ek: { kase: null, sicilNo: null, slogan: null, kisaAd: null } };
const makbuz: BasilacakMakbuz = {
  seri: 'TM', sira: 1, no: 'TM-000001', tarih: '2026-06-18', tutar: 41250, cariAd: 'Deneme Hırdavat İnşaat Ltd. Şti.',
  vergiNo: '2222222222', yontem: 'kart', banka: 'Uydurma Bank', odenenFirma: 'Kurgu Yapı Ltd. Şti.', durum: 'gecerli',
};
const sira = (n: number, ek: Partial<BasilacakMakbuz> = {}): BasilacakMakbuz =>
  ({ ...makbuz, sira: n, no: `TM-${String(n).padStart(6, '0')}`, ...ek });

const bas = (m: Partial<BasilacakMakbuz> = {}, b: MakbuzBasim = basim) =>
  tahsilatMakbuzuPdfIndir([{ ...makbuz, ...m }], b, { logo: null });
const metinler = (): string[] => kayit.yazilar.map(y => y.metin);
const hepsi = (): string => metinler().join('\n');
const bul = (metin: string): Yazi[] => kayit.yazilar.filter(y => y.metin === metin);
const kaseler = (): Gorsel[] => kayit.gorseller.filter(g => g.ad === 'kase');

describe('tahsilat makbuzu PDF: dolu form', () => {
  it('A5 yatay tek sayfa, sabit metinler ve makbuzun alanları basılır', async () => {
    await bas();
    expect(kayit.dosyalar).toEqual(['Tahsilat Makbuzu TM-000001.pdf']);
    expect(kayit.olcu).toEqual([[210, 148]]);
    for (const t of ['TAHSİLAT MAKBUZU', 'SERİ:', 'TM', 'SIRA:', '000001', 'Tarih:', '18.06.2026', 'AÇIKLAMA', 'NAKİT', 'ÇEK', 'SENET',
      'KREDİ KARTI', 'HAVALE / EFT', 'TOPLAM', 'Sayın:', 'VKN / TCKN:', '2222222222', 'İlgili fatura:', 'BANKA', 'ŞUBE',
      'ÇEK NO / İŞLEM REF.', 'HESAP NO / KART SON 4', 'VADE', 'Uydurma Bank', 'Kurgu Yapı Ltd. Şti.', 'Yalnız:',
      'Kırkbirbinikiyüzelli Türk lirası', 'Bu makbuz fatura yerine geçmez.', 'Ödemeyi yapan', 'Tahsilatı yapan', 'UYDURMA SLOGAN',
      'Merkez V.D. 1111111111 · Ticaret Sicil No: 000000', '+90 000 000 00 00 · bilgi@ornek.test · www.ornek.test',
      'Ödeme ÖRNEK adına doğrudan tedarikçiye yapıldıysa, ödenen firma:']) expect(metinler()).toContain(t);
    expect(metinler()).not.toContain('İPTAL');
  });

  it.each([['havale', 'HAVALE / EFT'], ['kart', 'KREDİ KARTI'], ['cek', 'ÇEK']] as const)(
    'yöntem %s: tutar o satırda, TOPLAM satırında ve dökümde', async (yontem, satir) => {
      await bas({ yontem });
      const tutarlar = bul('41.250,00');
      expect(tutarlar).toHaveLength(3);
      expect(tutarlar[0].y).toBeCloseTo(bul(satir)[0].y, 3);
      expect(tutarlar[1].y).toBeCloseTo(bul('TOPLAM')[0].y, 3);
      expect(bul('Uydurma Bank')).toHaveLength(1);
    });

  it('yöntem bilinmiyorsa yalnız TOPLAM dolar; döküm ve banka boş', async () => {
    await bas({ yontem: null });
    expect(bul('41.250,00')).toHaveLength(1);
    expect(bul('41.250,00')[0].y).toBeCloseTo(bul('TOPLAM')[0].y, 3);
    expect(metinler()).not.toContain('Uydurma Bank');
  });

  it('virman: ödenen firma alt kutuda', async () => {
    await bas({ yontem: null, banka: '', odenenFirma: 'Kurgu Tedarik A.Ş.' });
    const cumle = bul('Ödeme ÖRNEK adına doğrudan tedarikçiye yapıldıysa, ödenen firma:')[0];
    const firma = bul('Kurgu Tedarik A.Ş.')[0];
    expect(firma.y).toBeCloseTo(cumle.y, 3);
    expect(firma.sol).toBeGreaterThan(cumle.sag);
  });

  it('ek boşsa slogan ve sicil no basılmaz, cümle «firmamız adına»; boş firma alanı atlanır', async () => {
    await bas({}, { firma: { unvan: 'ÖRNEK A.Ş.', telefon: '', eposta: 'bilgi@ornek.test', vergiDairesi: 'Merkez V.D.', vergiNo: '1111111111' }, ek: eksiz.ek });
    expect(hepsi()).not.toContain('SLOGAN');
    expect(hepsi()).not.toContain('Sicil');
    expect(hepsi()).not.toMatch(/undefined|null/);
    expect(metinler()).toContain('bilgi@ornek.test');
    expect(metinler()).toContain('Merkez V.D. 1111111111');
    expect(metinler()).toContain('Ödeme firmamız adına doğrudan tedarikçiye yapıldıysa, ödenen firma:');
    expect(kaseler()).toEqual([]);
  });
});

describe('tahsilat makbuzu PDF: kaşe ve iptal', () => {
  it.each([[88, 36], [400, 40], [40, 200]])('kaşe %ix%i: oranı korunur, 44 × 18 mm içinde, «Tahsilatı yapan» çizgisinin üstünde', async (en, boy) => {
    await bas({}, { ...basim, ek: { ...basim.ek, kase: png(en, boy) } });
    const [k] = kaseler();
    expect(kaseler()).toHaveLength(1);
    expect(k.en / k.boy).toBeCloseTo(en / boy, 3);
    expect(k.en).toBeLessThanOrEqual(44.001);
    expect(k.boy).toBeLessThanOrEqual(18.001);
    expect(k.x).toBeGreaterThanOrEqual(147);
    expect(k.x + k.en).toBeLessThanOrEqual(199);
    expect(k.y + k.boy).toBeLessThanOrEqual(131.2);
  });

  it('kayıtlı görsel JPEG ise JPEG olarak basılır', async () => {
    // 1×1 gri JPEG.
    const jpeg = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=';
    await bas({}, { ...basim, ek: { ...basim.ek, kase: jpeg } });
    expect(kaseler().map(k => k.bicim)).toEqual(['JPEG']);
  });

  it('iptal makbuzda kırmızı «İPTAL» üstte, kaşe basılmaz', async () => {
    await bas({ durum: 'iptal' });
    const [iptal] = bul('İPTAL');
    expect(iptal.y).toBeLessThan(9);
    expect(iptal.renk).toBe(bul('000001')[0].renk);
    expect(iptal.renk).not.toBe(bul('TOPLAM')[0].renk);
    expect(kaseler()).toEqual([]);
  });
});

describe('tahsilat makbuzu PDF: boş form', () => {
  it('firma bilgisi ve ek metinler basılır; numara, tutar ve kaşe yok', async () => {
    await bosMakbuzPdfIndir(basim, { logo: null });
    expect(kayit.dosyalar).toEqual(['Tahsilat Makbuzu (boş).pdf']);
    expect(kayit.olcu).toEqual([[210, 148]]);
    for (const t of ['UYDURMA SLOGAN', 'SERİ:', 'Sayın:', 'Yalnız:', 'Merkez V.D. 1111111111 · Ticaret Sicil No: 000000',
      'Ödeme ÖRNEK adına doğrudan tedarikçiye yapıldıysa, ödenen firma:']) expect(metinler()).toContain(t);
    expect(metinler()).not.toContain('TM');
    expect(hepsi()).not.toMatch(/Türk lirası|\d,\d\d|İPTAL/);
    expect(kaseler()).toEqual([]);
  });
});

describe('tahsilat makbuzu PDF: çok makbuz', () => {
  it('tek PDF, sıra numarasına göre, her sayfada bir makbuz', async () => {
    await tahsilatMakbuzuPdfIndir([sira(20), sira(3, { durum: 'iptal' }), sira(5)], basim, { logo: null });
    expect(kayit.dosyalar).toEqual(['Tahsilat Makbuzları TM-000003 - TM-000020 (3 adet).pdf']);
    expect(kayit.olcu).toEqual([[210, 148], [210, 148], [210, 148]]);
    expect(kayit.yazilar.filter(y => /^0000\d\d$/.test(y.metin)).map(y => [y.sayfa, y.metin])).toEqual([[1, '000003'], [2, '000005'], [3, '000020']]);
    expect(bul('İPTAL').map(y => y.sayfa)).toEqual([1]);
    expect(kaseler().map(k => k.sayfa)).toEqual([2, 3]);
  });

  it('200 makbuz basılır; 201 «En çok 200 makbuz seçin.» der ve dosya kaydetmez', async () => {
    const liste = Array.from({ length: 201 }, (_, i) => sira(i + 1));
    const hata = await tahsilatMakbuzuPdfIndir(liste, eksiz, { logo: null }).catch((e: unknown) => e);
    expect(hata).toBeInstanceOf(MakbuzPdfHatasi);
    expect((hata as MakbuzPdfHatasi).kod).toBe('enCok');
    expect((hata as MakbuzPdfHatasi).message).toBe('En çok 200 makbuz seçin.');
    expect(kayit.dosyalar).toEqual([]);
    await tahsilatMakbuzuPdfIndir(liste.slice(1), eksiz, { logo: null });
    expect(kayit.sayfa).toBe(200);
  }, 60_000);

  it('boş seçimde dosya yok', async () => {
    await tahsilatMakbuzuPdfIndir([], basim, { logo: null });
    expect(kayit.dosyalar).toEqual([]);
  });
});

describe('tahsilat makbuzu PDF: yazı tipi', () => {
  it('Roboto yüklenemezse dosya KAYDEDİLMEZ ve hata söylenir', async () => {
    fontsuz.acik = true;
    await expect(bas()).rejects.toMatchObject({ kod: 'font', message: TAHSILAT_MAKBUZU.tr.font });
    await expect(bosMakbuzPdfIndir(basim, { logo: null })).rejects.toBeInstanceOf(MakbuzPdfHatasi);
    expect(kayit.dosyalar).toEqual([]);
  });

  it('hata metinleri iki dilde', () => {
    expect(Object.keys(TAHSILAT_MAKBUZU.en)).toEqual(Object.keys(TAHSILAT_MAKBUZU.tr));
    expect(tahsilatMakbuzuMetni('en').enCok).toBe('Select at most 200 receipts.');
  });
});

/** Taşma ölçütü: her metin sayfada ve kendi kutusunda; punto en az 6. */
function sigmaDenetimi(): void {
  for (const y of kayit.yazilar) {
    expect(y.boyut, y.metin).toBeGreaterThanOrEqual(6);
    expect(y.sol, y.metin).toBeGreaterThanOrEqual(11 - 0.01);
    expect(y.sag, y.metin).toBeLessThanOrEqual(199 + 0.01);
    expect(y.y, y.metin).toBeLessThanOrEqual(141);
    // Üst bölümde sol sütun sağ sütuna taşmaz.
    if (y.y < 64 && y.x < 104) expect(y.sag, y.metin).toBeLessThanOrEqual(104.01);
  }
  // Alt notlar imza bölgesine inmez.
  expect(bul('Bu makbuz fatura yerine geçmez.')[0].y).toBeLessThanOrEqual(140);
}

describe('tahsilat makbuzu PDF: taşma', () => {
  const ad60 = 'Şüpheli Uzunlukta İnşaat Gıda Turizm Nakliyat Ticaret Ltd. Ş';
  const enUzun = 999_999_999.99;
  const agir: MakbuzBasim = {
    firma: {
      ...basim.firma,
      unvan: 'ÖRNEK YAPI MALZEMELERİ HIRDAVAT İNŞAAT NAKLİYAT SANAYİ VE DIŞ TİCARET ANONİM ŞİRKETİ',
      adres: 'Deneme Organize Sanayi Bölgesi Uydurma Mahallesi Çok Uzun Adlı Bulvar 12345. Sokak No: 123/45 Kat: 6 Merkez / ŞEHİR',
    },
    ek: { ...basim.ek, slogan: 'UYDURMA SLOGAN '.repeat(5).trim(), kisaAd: 'K'.repeat(40) },
  };

  it('en ağır girdi: 60 karakterlik unvanlar ve en uzun «Yalnız» kutularında kalır', async () => {
    expect(ad60).toHaveLength(60);
    await bas({ tutar: enUzun, cariAd: ad60, odenenFirma: ad60, banka: 'Türkiye Uydurma Kalkınma Bankası' }, agir);
    sigmaDenetimi();
    const x = bul('Yalnız:')[0];
    const notY = bul('Çek ve senetler, bedelleri tahsil edildiğinde ödeme sayılır.')[0].y;
    const yazi = kayit.yazilar.filter(y => y.x > x.sag && y.x < 40 && y.y >= x.y - 0.01 && y.y < notY);
    expect(yazi.length).toBeLessThanOrEqual(3);
    for (const s of yazi) expect(s.sag).toBeLessThanOrEqual(90.01);
    // Tutar yazısı KESİLMEZ.
    expect(yazi.map(s => s.metin).join('').replace(/ /g, '')).toBe(String(tutarYazisi(enUzun)).replace(/ /g, ''));
    // Banka hücresi (11..43 mm) dışına çıkmaz; iki satırsa 5,6 mm'lik satıra sığar.
    const banka = kayit.yazilar.filter(y => /Uydurma Kalkınma|Bankası/.test(y.metin));
    for (const s of banka) expect(s.sag).toBeLessThanOrEqual(43);
    expect(Math.max(...banka.map(s => s.y)) - Math.min(...banka.map(s => s.y))).toBeLessThan(2.5);
    // Ödenen firma, cümlenin sağında ve kutunun içinde.
    const [cumle] = kayit.yazilar.filter(y => y.metin.startsWith('Ödeme K'));
    for (const s of kayit.yazilar.filter(y => Math.abs(y.y - cumle.y) < 3 && y !== cumle)) expect(s.sol).toBeGreaterThanOrEqual(cumle.sag);
  });

  it('boşluksuz çok uzun ad en çok 2 satır kalır', async () => {
    await bas({ cariAd: 'A'.repeat(160), odenenFirma: 'B'.repeat(160) }, agir);
    sigmaDenetimi();
    expect(kayit.yazilar.filter(y => y.metin.startsWith('AAAA'))).toHaveLength(2);
    expect(kayit.yazilar.filter(y => y.metin.startsWith('BBBB')).length).toBeLessThanOrEqual(2);
  });

  it('ikinci satıra geçen ad alt satırları ve alt bölümü birlikte aşağı iter', async () => {
    await bas();
    const tek = { vkn: bul('VKN / TCKN:')[0].y, dok: bul('BANKA')[0].y, imza: bul('Ödemeyi yapan')[0].y };
    kayit.yazilar = [];
    await bas({ cariAd: 'Deneme Uydurma Kurgu Örnek Hırdavat İnşaat Malzemeleri Turizm Nakliyat Sanayi ve Ticaret Limited Şirketi' });
    expect(bul('VKN / TCKN:')[0].y).toBeCloseTo(tek.vkn + 5, 3);
    expect(bul('BANKA')[0].y).toBeGreaterThan(tek.dok);
    expect(bul('Ödemeyi yapan')[0].y).toBe(tek.imza);
    sigmaDenetimi();
  });
});

describe('tahsilat makbuzu PDF: logo', () => {
  it('saydam logo beyaz zemine düzleştirilir, boş kenarı kırpılır ve JPEG basılır', async () => {
    // 10 × 6 tuval; dolu bölge x 2..7, y 2..3.
    const veri = new Uint8ClampedArray(10 * 6 * 4).fill(255);
    for (const [x, y] of [[2, 2], [7, 3]]) veri.set([200, 0, 0, 255], (y * 10 + x) * 4);
    const fillRect = vi.fn();
    vi.stubGlobal('createImageBitmap', vi.fn(async () => ({ width: 10, height: 6 })));
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, blob: async () => new Blob() })));
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
      { fillStyle: '', fillRect, drawImage: vi.fn(), getImageData: () => ({ data: veri }) } as unknown as CanvasRenderingContext2D);
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockImplementation(function (this: HTMLCanvasElement) {
      // 1×1 gri JPEG: jsPDF gerçekten gömer.
      return 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=';
    });
    await tahsilatMakbuzuPdfIndir([makbuz], eksiz, { logo: { dataUrl: png(10, 6), oran: 10 / 6 } });
    expect(fillRect).toHaveBeenCalledWith(0, 0, 10, 6);
    const [logo] = kayit.gorseller;
    expect(logo.bicim).toBe('JPEG');
    expect(logo.en / logo.boy).toBeCloseTo(6 / 2, 3);
    expect(logo.en).toBeLessThanOrEqual(42);
    expect(logo.boy).toBeLessThanOrEqual(8.4001);
  });
});
