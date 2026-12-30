/**
 * AccountingModule.satisFatura.test.tsx — GERÇEK `AccountingModule` + GERÇEK Fatura Detayı: Satışlar satırından ve kart ayrıntı
 * listelerinden fatura açma, pencere katmanı (şartname «Muhasebe · … Satışlar satırından Fatura Detayı» ST3, ST5). Siparişler ve
 * faturalar modülün kendi yolundan gelir (prop + dinleyici). Veri uydurmadır.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import AccountingModule from './AccountingModule';
import { ac } from '../i18n/accounting';
import { oc } from '../i18n/ortak';
import { MF_KAYNAGI } from '../lib/mfKaynagi';
import { koleksiyonAyarla, sifirla } from '../hooks/useArkaPlanIsi.testDuzenegi';
import type { Order } from '../types';

vi.mock('../lib/dbClient', async () => ({
  ...(await import('../hooks/useArkaPlanIsi.testDuzenegi')).dbClientSahtesi,
  addDoc: vi.fn(() => Promise.resolve({ id: 'yeni' })),
  updateDoc: vi.fn(() => Promise.resolve()),
  deleteDoc: vi.fn(() => Promise.resolve()),
  getDocs: vi.fn(() => Promise.resolve({ docs: [] })),
  serverTimestamp: vi.fn(() => 'şimdi'),
}));
vi.mock('../services/authFetch', () => ({ authFetch: vi.fn(() => Promise.resolve(new Response('{}', { status: 200 }))) }));

const YIL = new Date().getFullYear();
const fatura = (id: string, sira: number, ek: Record<string, unknown> = {}) => ({
  id, veri: { cha_tip: 0, cha_evrakno_seri: '', cha_evrakno_sira: sira, cha_tarihi: `${YIL}-01-15`, cha_meblag: 1200,
    cha_kod: 'ORNEK-CARI-1', kdvTutari: 200, matrah: 1000, vergiPntr: 4, oranSayisi: 1, ...ek },
});
const siparis = (id: string, ad: string, ek: Record<string, unknown> = {}) =>
  ({ id, customerName: ad, totalPrice: 50, status: 'Delivered', faturali: true, createdAt: `${YIL}-01-10T09:00:00Z`, ...ek } as unknown as Order);
const mf = (id: string, ad: string, sira: string) => siparis(id, ad, { source: MF_KAYNAGI, mikroEvrak: { seri: '', sira } });

// 101 / 102: aynı carinin iki faturası; 90: GEÇEN YIL (yıl süzgecinin dışında); Q-7: faturasız seri.
const FATURALAR = [
  fatura('f101', 101, { cha_meblag: 1101 }), fatura('f102', 102, { cha_meblag: 1102 }),
  fatura('f90', 90, { cha_tarihi: `${YIL - 1}-06-15` }),
  fatura('q7', 7, { cha_evrakno_seri: 'Q' }),
];
const SIPARISLER = [mf('s101', 'MF Bu Yıl', '101'), mf('s90', 'MF Geçen Yıl', '90'), siparis('sx', 'Faturasız Kalan Sipariş')];

beforeEach(() => {
  vi.clearAllMocks();
  sifirla();
  koleksiyonAyarla('mikroFaturalar', FATURALAR);
});

async function ciz(tab = 'satislar') {
  render(<AccountingModule orders={SIPARISLER} currentLanguage="tr" isAuthenticated userRole="Admin" initialTab={tab}
    />);
  await act(async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); });
}
const tablo = () => screen.getByPlaceholderText(ac('tr').musteri_tutar_veya_fatura_no_ara).closest('.rounded-2xl') as HTMLElement;
const satirlar = () => Array.from(tablo().querySelectorAll('tbody tr')) as HTMLTableRowElement[];
const satir = (...metin: string[]) => satirlar().find(tr => metin.every(m => tr.textContent?.includes(m))) as HTMLTableRowElement;
/** Fatura Detayı'nın kök örtüsü (kapalıysa null). */
const detay = () => screen.queryByRole('button', { name: oc('tr').kapat })?.closest('.fixed') as HTMLElement | null ?? null;
const detayNo = (no: string) => within(detay() as HTMLElement).queryAllByText(no, { exact: true }).length > 0;
const kapat = () => fireEvent.click(screen.getByRole('button', { name: oc('tr').kapat }));
const cetpaGorunumu = () => fireEvent.click(within(tablo()).getByRole('button', { name: /^Cetpa \(/ }));
const kartaBas = (ad: string | RegExp) => fireEvent.click(screen.getByText(ad).closest('.apple-card') as HTMLElement);
const listePenceresi = (baslik: string) => screen.queryByRole('heading', { name: baslik })?.closest('.fixed') as HTMLElement | null ?? null;
const listeSatirlari = (baslik: string) => Array.from((listePenceresi(baslik) as HTMLElement).querySelectorAll('tbody tr')) as HTMLTableRowElement[];
const z = (el: HTMLElement) => Number(/(?:^|\s)z-\[(\d+)\]/.exec(el.className)?.[1]);

const KARTLAR = [
  ['Toplam Sipariş', oc('tr').tum_siparisler],
  [/Faturalı \/ Faturasız/, ac('tr').faturali_siparisler],
  [/^Faturalı Ciro/, ac('tr').faturali_ciro_detayi],
  [/Ortalama Sipariş/, ac('tr').ortalama_siparis_analizi],
] as const;

describe('AccountingModule · Satışlar satırından Fatura Detayı (ST3)', () => {
  it('üç adım: «Tümü»de Mikro satırı; «Cetpa»da MF siparişi; faturası GEÇEN YIL olan sipariş', async () => {
    await ciz();
    expect(detay()).toBeNull();
    // 1) varsayılan «Tümü»: Mikro satırı
    fireEvent.click(satir('MİKRO', '102'));
    expect(detayNo('102')).toBe(true);
    expect(detayNo('101')).toBe(false);
    expect(z(detay() as HTMLElement)).toBe(60);
    kapat();
    expect(detay()).toBeNull();
    // 2) «Cetpa»: Mikro faturasından üretilmiş sipariş
    cetpaGorunumu();
    fireEvent.click(satir('MF Bu Yıl'));
    expect(detayNo('101')).toBe(true);
    expect(z(detay() as HTMLElement)).toBe(60);
    kapat();
    // 3) faturası yıl süzgecinin dışında
    fireEvent.click(satir('MF Geçen Yıl'));
    expect(detayNo('90')).toBe(true);
    kapat();
    fireEvent.click(satir('Faturasız Kalan Sipariş'));
    expect(detay()).toBeNull();
  });
});

describe('AccountingModule · kart ayrıntı listesinden Fatura Detayı (ST5)', () => {
  it('Mikro satırı: tüm / faturalı / faturalı ciro / ortalama listelerinde her satır KENDİ faturasını açar; liste yerinde kalır', async () => {
    await ciz();
    for (const [kart, baslik] of KARTLAR) {
      kartaBas(kart);
      const mikroSatirlari = () => listeSatirlari(baslik).filter(tr => tr.textContent?.includes('ORNEK-CARI-1'));
      // Faturasız seri Q yalnız tüm ve ortalama listelerinde; faturalı olanlar 101 / 102.
      const adet = mikroSatirlari().length;
      expect(adet).toBeGreaterThanOrEqual(2);
      const acilan: string[] = [];
      for (let i = 0; i < adet; i++) {
        fireEvent.click(mikroSatirlari()[i]);
        const kok = detay() as HTMLElement;
        const no = ['101', '102', 'Q-7'].filter(detayNo).join('+');
        // Aynı carinin iki faturası: satırın tutarı açılan faturanınki olmalı (küme eşitliği yer değiştirmeyi görmez).
        if (no !== 'Q-7') expect(mikroSatirlari()[i].textContent).toContain(`1.${no}`);
        acilan.push(no);
        const listeKoku = listePenceresi(baslik) as HTMLElement;
        expect(listeKoku).not.toBeNull();
        expect(z(kok)).toBeGreaterThan(z(listeKoku));
        expect(z(kok)).toBeLessThan(100);
        // Örtüye tıklama yalnız Fatura Detayı'nı kapatır.
        fireEvent.click(kok);
        expect(detay()).toBeNull();
        expect(listePenceresi(baslik)).not.toBeNull();
      }
      expect([...acilan].sort()).toEqual(adet === 3 ? ['101', '102', 'Q-7'] : ['101', '102']);
      fireEvent.click((listePenceresi(baslik) as HTMLElement).querySelector('button') as HTMLElement);
      await act(async () => { await new Promise(r => setTimeout(r, 400)); });
    }
  });

  it('sipariş satırından açılan pencerede cari adı: haritadaki ad; yoksa cari kodu; o da yoksa «—» (ST2)', async () => {
    const musteri = () => within(detay() as HTMLElement).getByText('Müşteri / Cari').parentElement?.lastElementChild?.textContent;
    const acilanAd = async () => {
      await ciz();
      cetpaGorunumu();
      fireEvent.click(satir('MF Bu Yıl'));
      const ad = musteri();
      cleanup();
      return ad;
    };
    koleksiyonAyarla('leads', [{ id: 'c1', veri: { mikroCariKod: 'ORNEK-CARI-1', name: 'Örnek Cari Ünvanı' } }]);
    expect(await acilanAd()).toBe('Örnek Cari Ünvanı');
    koleksiyonAyarla('leads', []);
    expect(await acilanAd()).toBe('ORNEK-CARI-1');
    koleksiyonAyarla('mikroFaturalar', [fatura('f101', 101, { cha_kod: '' })]);
    expect(await acilanAd()).toBe('—');
  });

  it('faturasız ciro listesinde faturasız seri faturası kendi Fatura Detayı\'nı açar', async () => {
    await ciz();
    kartaBas(/Faturasız Ciro/);
    const baslik = ac('tr').faturasiz_ciro_detayi;
    const rows = listeSatirlari(baslik);
    expect(rows).toHaveLength(1);
    fireEvent.click(rows[0]);
    expect(detayNo('Q-7')).toBe(true);
  });

  it('«Cetpa» görünümünde eşleşen sipariş açar, eşleşmeyen tıklanamaz', async () => {
    await ciz();
    cetpaGorunumu();
    kartaBas('Toplam Sipariş');
    const baslik = oc('tr').tum_siparisler;
    const bul = (ad: string) => listeSatirlari(baslik).find(tr => tr.textContent?.includes(ad)) as HTMLTableRowElement;
    expect(bul('Faturasız Kalan Sipariş').getAttribute('title')).toBeNull();
    expect(bul('Faturasız Kalan Sipariş').className).not.toContain('cursor-pointer');
    fireEvent.click(bul('Faturasız Kalan Sipariş'));
    expect(detay()).toBeNull();
    expect(bul('MF Geçen Yıl').getAttribute('title')).toBe(ac('tr').detay_ve_xml_pdf_icin_tiklayin);
    expect(bul('MF Geçen Yıl').className).toContain('cursor-pointer');
    fireEvent.click(bul('MF Geçen Yıl'));
    expect(detayNo('90')).toBe(true);
  });

  it('kırılım listelerinde hiçbir satır tıklanmaz', async () => {
    await ciz();
    for (const [kart, baslik] of [[/^Toplam Ciro/, ac('tr').musteri_bazli_ciro], [/^Toplam KDV/, ac('tr').kdv_oranlarina_gore]] as const) {
      kartaBas(kart);
      const rows = listeSatirlari(baslik);
      expect(rows.length).toBeGreaterThan(0);
      for (const tr of rows) {
        expect(tr.getAttribute('title')).toBeNull();
        expect(tr.className).not.toContain('cursor-pointer');
        fireEvent.click(tr);
      }
      expect(detay()).toBeNull();
    }
  });

  it('başka sekmenin (Banka) ayrıntı listesi bugünkü gibi', async () => {
    koleksiyonAyarla('bankAccounts', [{ id: 'A', veri: { bankName: 'Örnek Banka', currency: 'TRY', balance: 10, accountType: 'Vadesiz' } }]);
    await ciz('banka');
    fireEvent.click(screen.getByText(ac('tr').tryBalance).closest('button') as HTMLButtonElement);
    const tr = (screen.getByRole('heading', { name: '₺ TRY Hesaplar' }).closest('.fixed') as HTMLElement).querySelector('tbody tr') as HTMLElement;
    expect(tr.getAttribute('title')).toBeNull();
    expect(tr.className).toBe('border-b border-gray-50 hover:bg-gray-50');
  });
});
