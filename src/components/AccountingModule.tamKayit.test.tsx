/**
 * AccountingModule.tamKayit.test.tsx — KARAKTERİZASYON: Muhasebe modülündeki sıralama ve süzgeçlerin TAM (eksiksiz) kayıtlarla
 * bugünkü davranışı (şartname `.wf/SARTNAME-eksik-alan-cokmeleri.md` §5, kapsam tablosu #3–#15, #17–#19, #34).
 * Ürün kodu değişmeden yeşil; sonraki parçalar (eksik alan koruması) bu testleri DEĞİŞTİRMEDEN yeşil bırakmak zorundadır.
 *
 * Arama süzgeçleri `toLowerCase()` ile çalışır (Türkçe harf katlaması YOK): «İ» → «i» + birleşik nokta, «I» → «i». Bu dosya bugünkü
 * sonucu kilitler; düzeltme değildir. Örnek veri uydurmadır. GERÇEK `AccountingModule` çizilir (düzenek: `AccountingModule.adsizDepo.test.tsx`).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, render, screen, fireEvent, within } from '@testing-library/react';
import AccountingModule from './AccountingModule';
import { koleksiyonAyarla, sifirla } from '../hooks/useArkaPlanIsi.testDuzenegi';
import type { Employee } from '../types';

vi.mock('../lib/dbClient', async () => ({
  ...(await import('../hooks/useArkaPlanIsi.testDuzenegi')).dbClientSahtesi,
  addDoc: vi.fn(() => Promise.resolve({ id: 'yeni' })),
  updateDoc: vi.fn(() => Promise.resolve()),
  deleteDoc: vi.fn(() => Promise.resolve()),
  getDocs: vi.fn(() => Promise.resolve({ docs: [] })),
  serverTimestamp: vi.fn(() => 'şimdi'),
}));
vi.mock('../services/authFetch', () => ({ authFetch: vi.fn(() => Promise.resolve(new Response('{}', { status: 200 }))) }));

type Kayit = Record<string, unknown>;
const kayitlar = (ad: string, veriler: Kayit[]) => koleksiyonAyarla(ad, veriler.map((veri, i) => ({ id: `k${i + 1}`, veri })));

beforeEach(() => sifirla());

/** `tabloNo`. tablonun gövde satırlarında `kolon`. hücrenin metni (görünüm sırasıyla). */
const hucreler = (kolon = 0, tabloNo = 0) =>
  Array.from(document.querySelectorAll('table')[tabloNo].querySelectorAll('tbody tr'))
    .filter(tr => tr.querySelectorAll('td').length > 1)   // «kayıt yok» satırı tek geniş hücredir
    .map(tr => tr.querySelectorAll('td')[kolon]?.textContent ?? '');
/** Başlığı `etiket` ile başlayan sütunun sıralama düğmesine basar. */
function basligaBas(etiket: string, tabloNo = 0) {
  const baslik = within(document.querySelectorAll('table')[tabloNo] as HTMLElement).getAllByRole('columnheader')
    .find(th => (th.textContent ?? '').trim().startsWith(etiket));
  if (!baslik) throw new Error(`«${etiket}» başlığı yok`);
  fireEvent.click(baslik);
}
function yaz(yerTutucu: string | RegExp, metin: string, sira = 0) {
  fireEvent.change(screen.getAllByPlaceholderText(yerTutucu)[sira], { target: { value: metin } });
}
async function ciz(sekme: string, ekstra: Record<string, unknown> = {}) {
  render(<AccountingModule orders={[]} currentLanguage="tr" isAuthenticated userRole="Admin" initialTab={sekme} {...ekstra} />);
  // Dinleyicilerin ilk görüntüsü mikro görevde gelir: çizimden hemen sonra, araya bekleme girmeden `act` içinde işlenir
  // (dışarıda işlenirse satırların çizimi zamanlamaya bağlı kalır).
  await act(async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); });
  await screen.findAllByRole('table');
}

// ── Banka hesapları (#3) ─────────────────────────────────────────────────────────────────────────
describe('Banka hesapları araması (#3) — bugünkü davranış', () => {
  const HESAPLAR = [
    { bankName: 'Ziraat Bankası', accountHolder: 'Örnek A', iban: 'TR01', accountType: 'Vadesiz', currency: 'TRY', balance: 10 },
    { bankName: 'İş Örnek', accountHolder: 'Işık Ltd', iban: 'TR02', accountType: 'Vadeli', currency: 'TRY', balance: 20 },
    { bankName: 'Akbank', accountHolder: 'Ilgaz AŞ', iban: 'TR03', accountType: 'Vadesiz', currency: 'TRY', balance: 30 },
    { bankName: 'Şeker Banka', accountHolder: 'İpek AŞ', iban: 'TR04', accountType: 'Vadeli', currency: 'TRY', balance: 40 },
  ];
  const ARA = 'Hesap ara...';
  it('süzgeçsiz: banka adına göre artan', async () => {
    kayitlar('bankAccounts', HESAPLAR); await ciz('banka');
    expect(hucreler()).toEqual(['AkbankIlgaz AŞ', 'İş ÖrnekIşık Ltd', 'Şeker Banka\u0130pek AŞ', 'Ziraat BankasıÖrnek A']);
  });
  it('karışık harfli sorgu «ZiRaaT» eşleşir (I/İ yok)', async () => {
    kayitlar('bankAccounts', HESAPLAR); await ciz('banka');
    yaz(ARA, 'ZiRaaT');
    expect(hucreler()).toEqual(['Ziraat BankasıÖrnek A']);
  });
  it('«ILGAZ» → «ilgaz» (I → i) kullanıcı adı alanında eşleşir; IBAN ve hesap türü de aranır', async () => {
    kayitlar('bankAccounts', HESAPLAR); await ciz('banka');
    yaz(ARA, 'ILGAZ');
    expect(hucreler()).toEqual(['AkbankIlgaz AŞ']);
    yaz(ARA, 'tr04');
    expect(hucreler()).toEqual(['Şeker Banka\u0130pek AŞ']);
    yaz(ARA, 'VADELİ');
    expect(hucreler()).toEqual([]);   // «İ» küçültülünce «i» + birleşik nokta olur: «vadeli» ile eşleşmez
  });
  it('«İ» içeren sorgu: «İPEK» kendi alanını bulur (iki yan da noktalı küçülür); «ipek» ve «ıp» bulamaz; «ZİRAAT» bulamaz', async () => {
    kayitlar('bankAccounts', HESAPLAR); await ciz('banka');
    yaz(ARA, 'İPEK');
    expect(hucreler()).toEqual(['Şeker Banka\u0130pek AŞ']);
    yaz(ARA, 'ipek');
    expect(hucreler()).toEqual([]);
    yaz(ARA, 'ıpek');
    expect(hucreler()).toEqual([]);
    yaz(ARA, 'ZİRAAT');
    expect(hucreler()).toEqual([]);
  });
  it('«ıŞ» (ı içeren) bankayı bulamaz; «İŞ» bulur', async () => {
    kayitlar('bankAccounts', HESAPLAR); await ciz('banka');
    yaz(ARA, 'ışık');
    expect(hucreler()).toEqual([]);
    yaz(ARA, 'İŞ');
    expect(hucreler()).toEqual(['İş ÖrnekIşık Ltd']);
  });
});

describe('Banka hesapları sıralaması (30.12.2026)', () => {
  it('banka adındaki sayı, sayı gibi sıralanır; adı olmayan hesap iki yönde de sonda', async () => {
    kayitlar('bankAccounts', ['Örnek 10', '', 'Örnek 9', 'Örnek 100'].map((bankName, i) => ({ bankName, accountHolder: 'Örnek A', iban: `TR0${i}`, accountType: 'Vadesiz', currency: 'TRY', balance: i })));
    await ciz('banka');
    const adlar = () => hucreler(0).map(m => m.match(/Örnek \d+/)?.[0] ?? '');
    expect(adlar()).toEqual(['Örnek 9', 'Örnek 10', 'Örnek 100', '']);
    basligaBas('Banka');
    expect(adlar()).toEqual(['Örnek 100', 'Örnek 10', 'Örnek 9', '']);
  });
});

// ── Yevmiye (#4) ─────────────────────────────────────────────────────────────────────────────────
describe('Yevmiye araması (#4) — bugünkü davranış', () => {
  const FISLER = [
    { aciklama: 'Kira bedeli', 'fiş': 'FİŞ-1', debitHesap: '770', alacakHesap: '100', kategori: 'Gider', borc: 5, alacak: 5, date: '2026-12-01' },
    { aciklama: 'Işık faturası', 'fiş': 'FIS-2', debitHesap: '770', alacakHesap: '320', kategori: 'Gider', borc: 7, alacak: 7, date: '2026-12-02' },
    { aciklama: 'Satış geliri', 'fiş': 'FS-3', debitHesap: '120', alacakHesap: '600', kategori: 'Gelir', borc: 9, alacak: 9, date: '2026-12-03' },
    { aciklama: 'İpek avansı', 'fiş': 'FS-4', debitHesap: '195', alacakHesap: '100', kategori: 'Avans', borc: 11, alacak: 11, date: '2026-12-04' },
  ];
  const ARA = 'Kayıt ara...';
  it('fiş no sayı gibi sıralanır (FŞ-2, FŞ-9, FŞ-10), numarasız kayıt iki yönde de sonda', async () => {
    kayitlar('journalEntries', ['FŞ-10', '', 'FŞ-9', 'FŞ-2'].map((no, i) => ({ ...FISLER[i], 'fiş': no })));
    await ciz('yevmiye');
    basligaBas('Fiş');
    expect(hucreler(1).map(m => m.trim())).toEqual(['FŞ-10', 'FŞ-9', 'FŞ-2', '']);
    basligaBas('Fiş');
    expect(hucreler(1).map(m => m.trim())).toEqual(['FŞ-2', 'FŞ-9', 'FŞ-10', '']);
  });
  it('süzgeçsiz: tarihe göre azalan (varsayılan)', async () => {
    kayitlar('journalEntries', FISLER); await ciz('yevmiye');
    expect(hucreler(2)).toEqual(['İpek avansı', 'Satış geliri', 'Işık faturası', 'Kira bedeli']);
  });
  it('karışık harfli sorgu «SaTıŞ» eşleşir; hesap kodu ve kategori de aranır; «GİDER» noktalı küçülür, eşleşmez', async () => {
    kayitlar('journalEntries', FISLER); await ciz('yevmiye');
    yaz(ARA, 'SaTıŞ');
    expect(hucreler(2)).toEqual(['Satış geliri']);
    yaz(ARA, '320');
    expect(hucreler(2)).toEqual(['Işık faturası']);
    yaz(ARA, 'GIDER');
    expect(hucreler(2)).toEqual(['Işık faturası', 'Kira bedeli']);
    yaz(ARA, 'GİDER');
    expect(hucreler(2)).toEqual([]);
  });
  it('«İ» / «ı» içeren sorgular: «İPEK» bulur; «ipek» ve «ışık» bulamaz; «FİŞ» ve «fis-2» bulur', async () => {
    kayitlar('journalEntries', FISLER); await ciz('yevmiye');
    yaz(ARA, 'İPEK');
    expect(hucreler(2)).toEqual(['İpek avansı']);
    yaz(ARA, 'ipek');
    expect(hucreler(2)).toEqual([]);
    yaz(ARA, 'ışık');
    expect(hucreler(2)).toEqual([]);
    yaz(ARA, 'FİŞ');
    expect(hucreler(2)).toEqual(['Kira bedeli']);
    yaz(ARA, 'fis-2');
    expect(hucreler(2)).toEqual(['Işık faturası']);
  });
});

// ── Mizan (#5 sıralama, #6 süzgeç) ───────────────────────────────────────────────────────────────
describe('Mizan sıralaması ve araması (#5, #6) — bugünkü davranış', () => {
  // Her fişin alacak hesabı aynı («600 - Satışlar»); borç hesapları kodu aynı, adı farklı: sıra YALNIZ ada bağlı (tr)
  const FISLER = ['100 - Işık', '100 - İpek', '100 - Ilgaz', '100 - Ali'].map((debitHesap, i) => (
    { aciklama: `Fiş ${i}`, 'fiş': `F${i}`, debitHesap, alacakHesap: '600 - Satışlar', kategori: 'Gelir', borc: i + 1, alacak: i + 1, date: '2026-12-01' }
  ));
  const hesaplar = () => hucreler(0).filter(h => h !== 'TOPLAM');
  it('varsayılan: hesap kodu ve adına göre artan (Türkçe: Ali, Ilgaz, Işık, İpek)', async () => {
    kayitlar('journalEntries', FISLER); await ciz('mizan');
    expect(hesaplar()).toEqual(['100 - Ali', '100 - Ilgaz', '100 - Işık', '100 - İpek', '600 - Satışlar']);
  });
  it('hesap başlığına basınca azalan; tekrar basınca artan', async () => {
    kayitlar('journalEntries', FISLER); await ciz('mizan');
    basligaBas('Hesap Kodu');
    expect(hesaplar()).toEqual(['600 - Satışlar', '100 - İpek', '100 - Işık', '100 - Ilgaz', '100 - Ali']);
    basligaBas('Hesap Kodu');
    expect(hesaplar()).toEqual(['100 - Ali', '100 - Ilgaz', '100 - Işık', '100 - İpek', '600 - Satışlar']);
  });
  it('arama: «ILGAZ» ve «ışık» / «IŞıK»; «İPEK» noktalı küçülür ve bulur; «ipek» bulamaz', async () => {
    kayitlar('journalEntries', FISLER); await ciz('mizan');
    yaz('Hesap ara...', 'ILGAZ');
    expect(hesaplar()).toEqual(['100 - Ilgaz']);
    yaz('Hesap ara...', 'ışık');
    expect(hesaplar()).toEqual([]);
    yaz('Hesap ara...', 'IŞIK');
    expect(hesaplar()).toEqual([]);   // «I» → «i» (ı değil): «işik» ≠ «işık»
    yaz('Hesap ara...', 'IŞıK');
    expect(hesaplar()).toEqual(['100 - Işık']);
    yaz('Hesap ara...', 'İPEK');
    expect(hesaplar()).toEqual(['100 - İpek']);
    yaz('Hesap ara...', 'ipek');
    expect(hesaplar()).toEqual([]);
  });
});

// ── Hizmet ve Ürünler (#7) ───────────────────────────────────────────────────────────────────────
describe('Hizmet ve Ürünler araması (#7) — bugünkü davranış', () => {
  const URUNLER = [
    { name: 'Işık Vida', code: 'ÇV-1', unitPrice: 5, vatRate: 20 },
    { name: 'İpek Bant', code: 'IB-2', unitPrice: 6, vatRate: 20 },
    { name: 'Ali Tel', code: 'AT-3', unitPrice: 7, vatRate: 10 },
    { name: 'Ilgaz Çivi', code: 'ÇC-4', unitPrice: 8, vatRate: 20 },
  ];
  it('kod sayı gibi sıralanır: VD-2, VD-10, VD-100', async () => {
    kayitlar('services', ['VD-10', 'VD-100', 'VD-2'].map((code, i) => ({ ...URUNLER[i], code }))); await ciz('urunler');
    basligaBas('Kod');
    expect(hucreler(0)).toEqual(['VD-2', 'VD-10', 'VD-100']);
    basligaBas('Kod');
    expect(hucreler(0)).toEqual(['VD-100', 'VD-10', 'VD-2']);
  });
  it('süzgeçsiz: ada göre artan (tr)', async () => {
    kayitlar('services', URUNLER); await ciz('urunler');
    expect(hucreler(1)).toEqual(['Ali Tel', 'Ilgaz Çivi', 'Işık Vida', 'İpek Bant']);
  });
  it('karışık harfli sorgu: «aLi tEl» ve kod «çv»; «ÇC-4» (Ç → ç)', async () => {
    kayitlar('services', URUNLER); await ciz('urunler');
    yaz('Ad...', 'aLi tEl');
    expect(hucreler(1)).toEqual(['Ali Tel']);
    yaz('Ad...', 'ÇV');
    expect(hucreler(1)).toEqual(['Işık Vida']);
    yaz('Ad...', 'ÇC-4');
    expect(hucreler(1)).toEqual(['Ilgaz Çivi']);
  });
  it('«İ» / «ı» sorguları: «İPEK» bulur, «ipek» bulamaz; «ILGAZ» bulur, «ıl» bulamaz; «IŞıK» bulur, «IŞIK» ve «ışık» bulamaz', async () => {
    kayitlar('services', URUNLER); await ciz('urunler');
    yaz('Ad...', 'İPEK');
    expect(hucreler(1)).toEqual(['İpek Bant']);
    yaz('Ad...', 'ipek');
    expect(hucreler(1)).toEqual([]);
    yaz('Ad...', 'ILGAZ');
    expect(hucreler(1)).toEqual(['Ilgaz Çivi']);
    yaz('Ad...', 'ıl');
    expect(hucreler(1)).toEqual([]);
    yaz('Ad...', 'IŞIK');
    expect(hucreler(1)).toEqual([]);   // «I» → «i» (ı değil): «işik» ≠ «işık»
    yaz('Ad...', 'IŞıK');
    expect(hucreler(1)).toEqual(['Işık Vida']);
    yaz('Ad...', 'ışık');
    expect(hucreler(1)).toEqual([]);
  });
});

// ── Depo stokları (30.12.2026) ───────────────────────────────────────────────────────────────────
describe('Depo stokları sıralaması', () => {
  it('SKU ve ürün adındaki sayı, sayı gibi sıralanır; adı / kodu olmayan satır iki yönde de sonda', async () => {
    kayitlar('warehouseItems', [
      { sku: 'VD-10', productName: 'Vida 10 mm', quantity: 1 }, { productName: 'Vida 9 mm', quantity: 2 },
      { sku: 'VD-9', productName: 'Vida 100 mm', quantity: 3 }, { sku: 'VD-2', quantity: 4 },
    ]);
    await ciz('depo');
    expect(hucreler(2)).toEqual(['2', '1', '3', '4']);   // varsayılan: ad artan; adsız satır sonda
    basligaBas('SKU');
    expect(hucreler(1)).toEqual(['VD-2', 'VD-9', 'VD-10', '—']);
    basligaBas('SKU');
    expect(hucreler(1)).toEqual(['VD-10', 'VD-9', 'VD-2', '—']);
  });
});

// ── Depolar arası transfer (#8 süzgeç, #9 sıralama) ──────────────────────────────────────────────
describe('Transfer araması ve sıralaması (#8, #9) — bugünkü davranış', () => {
  const TRANSFERLER = [
    { productName: 'Işık Çivi', fromWarehouse: 'Depo İpek', toWarehouse: 'Depo Ali', status: 'Yolda', date: '2026-12-03', quantity: 1 },
    { productName: 'İpek Vida', fromWarehouse: 'Depo Ali', toWarehouse: 'Depo Işık', status: 'Bekliyor', date: '2026-12-01', quantity: 2 },
    { productName: 'Ali Tel', fromWarehouse: 'Depo Işık', toWarehouse: 'Depo İpek', status: 'İptal', date: '2026-12-04', quantity: 3 },
    { productName: 'Ilgaz Bant', fromWarehouse: 'Depo Ilgaz', toWarehouse: 'Depo Ilgaz', status: 'Tamamlandı', date: '2026-12-02', quantity: 4 },
  ];
  const urunler = () => hucreler(0);
  it('varsayılan: tarihe göre azalan; tarih başlığına basınca artan, tekrar basınca azalan', async () => {
    kayitlar('transfers', TRANSFERLER); await ciz('transfer');
    expect(urunler()).toEqual(['Ali Tel', 'Işık Çivi', 'Ilgaz Bant', 'İpek Vida']);
    basligaBas('Tarih');
    expect(urunler()).toEqual(['İpek Vida', 'Ilgaz Bant', 'Işık Çivi', 'Ali Tel']);
    basligaBas('Tarih');
    expect(urunler()).toEqual(['Ali Tel', 'Işık Çivi', 'Ilgaz Bant', 'İpek Vida']);
  });
  it('durum: artan, sonra azalan', async () => {
    kayitlar('transfers', TRANSFERLER); await ciz('transfer');
    basligaBas('Durum');
    expect(urunler()).toEqual(['İpek Vida', 'Ali Tel', 'Ilgaz Bant', 'Işık Çivi']);
    basligaBas('Durum');
    expect(urunler()).toEqual(['Işık Çivi', 'Ilgaz Bant', 'Ali Tel', 'İpek Vida']);
  });
  it('çıkış deposu: artan, sonra azalan (tr: Ali, Ilgaz, Işık, İpek)', async () => {
    kayitlar('transfers', TRANSFERLER); await ciz('transfer');
    basligaBas('Çıkış Deposu');
    expect(urunler()).toEqual(['İpek Vida', 'Ilgaz Bant', 'Ali Tel', 'Işık Çivi']);
    basligaBas('Çıkış Deposu');
    expect(urunler()).toEqual(['Işık Çivi', 'Ali Tel', 'Ilgaz Bant', 'İpek Vida']);
  });
  it('giriş deposu: artan, sonra azalan', async () => {
    kayitlar('transfers', TRANSFERLER); await ciz('transfer');
    basligaBas('Giriş Deposu');
    expect(urunler()).toEqual(['Işık Çivi', 'Ilgaz Bant', 'İpek Vida', 'Ali Tel']);
    basligaBas('Giriş Deposu');
    expect(urunler()).toEqual(['Ali Tel', 'İpek Vida', 'Ilgaz Bant', 'Işık Çivi']);
  });
  it('ürün adı: artan, sonra azalan (tr: Ali, Ilgaz, Işık, İpek)', async () => {
    kayitlar('transfers', TRANSFERLER); await ciz('transfer');
    basligaBas('Ürün');
    expect(urunler()).toEqual(['Ali Tel', 'Ilgaz Bant', 'Işık Çivi', 'İpek Vida']);
    basligaBas('Ürün');
    expect(urunler()).toEqual(['İpek Vida', 'Işık Çivi', 'Ilgaz Bant', 'Ali Tel']);
  });
  it('arama: karışık harf «aLi», «ILGAZ»; «İPEK» bulur, «ipek» ve «ışık» bulamaz, «IŞıK» bulur, «IŞIK» bulamaz', async () => {
    kayitlar('transfers', TRANSFERLER); await ciz('transfer');
    yaz('Ürün...', 'aLi');
    expect(urunler()).toEqual(['Ali Tel']);
    yaz('Ürün...', 'ILGAZ');
    expect(urunler()).toEqual(['Ilgaz Bant']);
    yaz('Ürün...', 'İPEK');
    expect(urunler()).toEqual(['İpek Vida']);
    yaz('Ürün...', 'ipek');
    expect(urunler()).toEqual([]);
    yaz('Ürün...', 'ışık');
    expect(urunler()).toEqual([]);
    yaz('Ürün...', 'IŞIK');
    expect(urunler()).toEqual([]);   // «I» → «i» (ı değil): «işik» ≠ «işık»
    yaz('Ürün...', 'IŞıK');
    expect(urunler()).toEqual(['Işık Çivi']);
  });
});

// ── Çekler (#10 süzgeç, #11 sıralama) ────────────────────────────────────────────────────────────
describe('Çek araması ve sıralaması (#10, #11) — bugünkü davranış', () => {
  const CEKLER = [
    { checkNo: 'B-1', drawer: 'Işık Ltd', bankName: 'Ziraat', amount: 10, dueDate: '2026-12-03', type: 'Verilen' },
    { checkNo: 'A-9', drawer: 'İpek AŞ', bankName: 'Akbank', amount: 20, dueDate: '2026-12-01', type: 'Alınan' },
    { checkNo: 'Ç-2', drawer: 'Ilgaz AŞ', bankName: 'Garanti', amount: 30, dueDate: '2026-12-04', type: 'Teminat' },
    { checkNo: 'A-10', drawer: 'Örnek A', bankName: 'Şeker', amount: 40, dueDate: '2026-12-02', type: 'Ciro' },
  ];
  const cekNolari = () => hucreler(0);
  it('varsayılan: vadeye göre artan; vade başlığına basınca azalan, tekrar basınca artan', async () => {
    kayitlar('checks', CEKLER); await ciz('cekler');
    expect(cekNolari()).toEqual(['A-9', 'A-10', 'B-1', 'Ç-2']);
    basligaBas('Vade Tarihi');
    expect(cekNolari()).toEqual(['Ç-2', 'B-1', 'A-10', 'A-9']);
    basligaBas('Vade Tarihi');
    expect(cekNolari()).toEqual(['A-9', 'A-10', 'B-1', 'Ç-2']);
  });
  it('çek türü: artan, sonra azalan', async () => {
    kayitlar('checks', CEKLER); await ciz('cekler');
    basligaBas('Çek Türü');
    expect(cekNolari()).toEqual(['A-9', 'A-10', 'Ç-2', 'B-1']);
    basligaBas('Çek Türü');
    expect(cekNolari()).toEqual(['B-1', 'Ç-2', 'A-10', 'A-9']);
  });
  it('çek no: sayı kısmı sayı gibi, artan (A-9, A-10, B-1, Ç-2), sonra azalan', async () => {
    kayitlar('checks', CEKLER); await ciz('cekler');
    basligaBas('Çek No');
    expect(cekNolari()).toEqual(['A-9', 'A-10', 'B-1', 'Ç-2']);
    basligaBas('Çek No');
    expect(cekNolari()).toEqual(['Ç-2', 'B-1', 'A-10', 'A-9']);
  });
  it('arama: çek no («a-9», «B-1» büyük harfli) ve keşideci; «İPEK» bulur, «ipek» / «ışık» bulamaz, «IŞıK» bulur, «IŞIK» bulamaz', async () => {
    kayitlar('checks', CEKLER); await ciz('cekler');
    yaz('Çek No...', 'a-9');
    expect(cekNolari()).toEqual(['A-9']);
    yaz('Çek No...', 'ILGAZ');
    expect(cekNolari()).toEqual(['Ç-2']);
    yaz('Çek No...', 'İPEK');
    expect(cekNolari()).toEqual(['A-9']);
    yaz('Çek No...', 'ipek');
    expect(cekNolari()).toEqual([]);
    yaz('Çek No...', 'ışık');
    expect(cekNolari()).toEqual([]);
    yaz('Çek No...', 'IŞIK');
    expect(cekNolari()).toEqual([]);   // «I» → «i» (ı değil): «işik» ≠ «işık»
    yaz('Çek No...', 'IŞıK');
    expect(cekNolari()).toEqual(['B-1']);
  });
});

// ── Çalışanlar (#12 sıralama) ────────────────────────────────────────────────────────────────────
describe('Çalışan sıralaması (#12) — bugünkü davranış', () => {
  const kisi = (id: string, name: string) =>
    ({ id, name, position: 'Uzman', department: 'Genel', salary: 100, startDate: '2026-01-01', email: '', phone: '', status: 'Aktif', role: 'Employee', city: '' } as unknown as Employee);
  const CALISANLAR = [kisi('e1', 'Işık Kaya'), kisi('e2', 'İpek Kaya'), kisi('e3', 'Ilgaz Kaya'), kisi('e4', 'Ali Kaya')];
  const adlar = () => hucreler(0).map(m => CALISANLAR.find(c => m.includes(c.name))?.name ?? m);
  it('varsayılan: ada göre artan (tr: Ali, Ilgaz, Işık, İpek); başlığa basınca azalan, tekrar artan', async () => {
    await ciz('calisanlar', { employees: CALISANLAR });
    expect(adlar()).toEqual(['Ali Kaya', 'Ilgaz Kaya', 'Işık Kaya', 'İpek Kaya']);
    basligaBas('Ad');
    expect(adlar()).toEqual(['İpek Kaya', 'Işık Kaya', 'Ilgaz Kaya', 'Ali Kaya']);
    basligaBas('Ad');
    expect(adlar()).toEqual(['Ali Kaya', 'Ilgaz Kaya', 'Işık Kaya', 'İpek Kaya']);
  });
});

// ── Giden / Gelen İrsaliye (#13 süzgeç, #14 sıralama) ────────────────────────────────────────────
describe('İrsaliye araması ve sıralaması (#13, #14) — bugünkü davranış', () => {
  const IRSALIYELER = [
    { type: 'giden', waybillNo: 'IR-B', party: 'Işık Ltd', date: '2026-12-03', status: 'Yolda', total: 10 },
    { type: 'giden', waybillNo: 'IR-A', party: 'İpek AŞ', date: '2026-12-01', status: 'Bekliyor', total: 20 },
    { type: 'giden', waybillNo: 'IR-D', party: 'Ali Ltd', date: '2026-12-04', status: 'İptal', total: 30 },
    { type: 'giden', waybillNo: 'IR-C', party: 'Ilgaz AŞ', date: '2026-12-02', status: 'Tamamlandı', total: 40 },
    { type: 'gelen', waybillNo: 'GL-9', party: 'Gelen Tedarikçi', date: '2026-12-05', status: 'Bekliyor', total: 50 },
  ];
  const numaralar = () => hucreler(0);
  it('giden: varsayılan tarihe göre azalan; tarih başlığına basınca artan, tekrar azalan; gelen kayıt görünmez', async () => {
    kayitlar('waybills', IRSALIYELER); await ciz('giden_irsaliye');
    expect(numaralar()).toEqual(['IR-D', 'IR-B', 'IR-C', 'IR-A']);
    basligaBas('Tarih');
    expect(numaralar()).toEqual(['IR-A', 'IR-C', 'IR-B', 'IR-D']);
    basligaBas('Tarih');
    expect(numaralar()).toEqual(['IR-D', 'IR-B', 'IR-C', 'IR-A']);
  });
  it('giden: irsaliye no sayı gibi sıralanır (IR-2, IR-9, IR-10)', async () => {
    kayitlar('waybills', ['IR-10', 'IR-9', 'IR-2'].map((waybillNo, i) => ({ ...IRSALIYELER[i], waybillNo }))); await ciz('giden_irsaliye');
    basligaBas('İrsaliye');
    expect(numaralar()).toEqual(['IR-2', 'IR-9', 'IR-10']);
    basligaBas('İrsaliye');
    expect(numaralar()).toEqual(['IR-10', 'IR-9', 'IR-2']);
  });
  it('giden: durum artan / azalan', async () => {
    kayitlar('waybills', IRSALIYELER); await ciz('giden_irsaliye');
    basligaBas('Durum');
    expect(numaralar()).toEqual(['IR-A', 'IR-D', 'IR-C', 'IR-B']);
    basligaBas('Durum');
    expect(numaralar()).toEqual(['IR-B', 'IR-C', 'IR-D', 'IR-A']);
  });
  it('giden: müşteri artan / azalan (tr: Ali, Ilgaz, Işık, İpek)', async () => {
    kayitlar('waybills', IRSALIYELER); await ciz('giden_irsaliye');
    basligaBas('Müşteri');
    expect(numaralar()).toEqual(['IR-D', 'IR-C', 'IR-B', 'IR-A']);
    basligaBas('Müşteri');
    expect(numaralar()).toEqual(['IR-A', 'IR-B', 'IR-C', 'IR-D']);
  });
  it('giden: irsaliye no artan / azalan', async () => {
    kayitlar('waybills', IRSALIYELER); await ciz('giden_irsaliye');
    basligaBas('İrsaliye No');
    expect(numaralar()).toEqual(['IR-A', 'IR-B', 'IR-C', 'IR-D']);
    basligaBas('İrsaliye No');
    expect(numaralar()).toEqual(['IR-D', 'IR-C', 'IR-B', 'IR-A']);
  });
  it('gelen sekmesi: yalnız gelen kayıt; varsayılan sıra ve tarih başlığı', async () => {
    kayitlar('waybills', [...IRSALIYELER, { type: 'gelen', waybillNo: 'GL-1', party: 'Başka Tedarikçi', date: '2026-12-01', status: 'Bekliyor', total: 5 }]);
    await ciz('gelen_irsaliye');
    expect(numaralar()).toEqual(['GL-9', 'GL-1']);
    basligaBas('Tarih');
    expect(numaralar()).toEqual(['GL-1', 'GL-9']);
  });
  it('arama (giden): no ve taraf; «iR-c» eşleşir, «İPEK» bulur, «ipek» / «ışık» bulamaz, «IŞıK» bulur, «IŞIK» bulamaz', async () => {
    kayitlar('waybills', IRSALIYELER); await ciz('giden_irsaliye');
    yaz('İrsaliye No...', 'iR-c');
    expect(numaralar()).toEqual(['IR-C']);
    yaz('İrsaliye No...', 'İPEK');
    expect(numaralar()).toEqual(['IR-A']);
    yaz('İrsaliye No...', 'ipek');
    expect(numaralar()).toEqual([]);
    yaz('İrsaliye No...', 'ışık');
    expect(numaralar()).toEqual([]);
    yaz('İrsaliye No...', 'IŞIK');
    expect(numaralar()).toEqual([]);
    yaz('İrsaliye No...', 'IŞıK');
    expect(numaralar()).toEqual(['IR-B']);
  });
});

// ── Banka hareketleri araması (#15) ──────────────────────────────────────────────────────────────
describe('Banka hareketi araması (#15) — bugünkü davranış', () => {
  const HAREKETLER = [
    { accountId: 'h1', accountName: 'Ziraat Vadesiz', date: '2026-12-01', description: 'Kira ödemesi', amount: 10, type: 'debit', currency: 'TRY', balance: 90, reference: 'REF-1', source: 'manual' },
    { accountId: 'h1', accountName: 'Ziraat Vadesiz', date: '2026-12-02', description: 'Işık tahsilatı', amount: 20, type: 'credit', currency: 'TRY', balance: 110, reference: 'REF-2', source: 'manual' },
    { accountId: 'h2', accountName: 'İş Vadeli', date: '2026-12-03', description: 'İpek havalesi', amount: 30, type: 'credit', currency: 'TRY', balance: 140, reference: 'REF-3', source: 'manual' },
    { accountId: 'h2', accountName: 'Akbank Ilgaz', date: '2026-12-04', description: 'Satış', amount: 40, type: 'credit', currency: 'TRY', balance: 180, reference: 'REF-4', source: 'manual' },
  ];
  const aciklamalar = () => hucreler(2, 1);
  it('süzgeçsiz: tarihe göre azalan (varsayılan)', async () => {
    kayitlar('bankTransactions', HAREKETLER); await ciz('banka');
    expect(aciklamalar()).toEqual(['Satış', 'İpek havalesi', 'Işık tahsilatı', 'Kira ödemesi']);
  });
  it('karışık harfli sorgu «kİRa» eşleşmez (noktalı i), «KiRA» eşleşir; hesap adı ve referans da aranır', async () => {
    kayitlar('bankTransactions', HAREKETLER); await ciz('banka');
    yaz('Hareket ara...', 'kİRa');
    expect(aciklamalar()).toEqual([]);
    yaz('Hareket ara...', 'KiRA');
    expect(aciklamalar()).toEqual(['Kira ödemesi']);
    yaz('Hareket ara...', 'ilgaz');
    expect(aciklamalar()).toEqual(['Satış']);
    yaz('Hareket ara...', 'ref-3');
    expect(aciklamalar()).toEqual(['İpek havalesi']);
  });
  it('«İ» / «ı» sorguları: «İPEK» bulur, «ipek» bulamaz; «IŞıK» bulur, «IŞIK» / «ışık» bulamaz; «İŞ» hesap adını bulur', async () => {
    kayitlar('bankTransactions', HAREKETLER); await ciz('banka');
    yaz('Hareket ara...', 'İPEK');
    expect(aciklamalar()).toEqual(['İpek havalesi']);
    yaz('Hareket ara...', 'ipek');
    expect(aciklamalar()).toEqual([]);
    yaz('Hareket ara...', 'IŞıK');
    expect(aciklamalar()).toEqual(['Işık tahsilatı']);
    yaz('Hareket ara...', 'IŞIK');
    expect(aciklamalar()).toEqual([]);
    yaz('Hareket ara...', 'ışık');
    expect(aciklamalar()).toEqual([]);
    yaz('Hareket ara...', 'İŞ');
    expect(aciklamalar()).toEqual(['İpek havalesi']);
  });
});

// ── Tahsilat (#17 ortalama tahsilat süresi, #18 arama) ───────────────────────────────────────────
describe('Tahsilat modülü (#17, #18) — bugünkü davranış', () => {
  const KAYITLAR = [
    { durum: 'Tahsil Edildi', musteriAdi: 'Örnek A', belgeNo: 'B-1', toplamTutar: 10, tahsilEdilen: 10, faturaTarihi: '2026-11-01', vadeTarihi: '2026-11-30', currency: 'TRY' },
    { durum: 'Tahsil Edildi', musteriAdi: 'Işık Ltd', belgeNo: 'B-2', toplamTutar: 20, tahsilEdilen: 20, faturaTarihi: '2026-11-10', vadeTarihi: '2026-11-30', currency: 'TRY' },
    { durum: 'Bekliyor', musteriAdi: 'İpek AŞ', belgeNo: 'B-3', toplamTutar: 30, tahsilEdilen: 0, faturaTarihi: '2026-11-10', vadeTarihi: '2026-12-30', currency: 'TRY' },
    { durum: 'Bekliyor', musteriAdi: 'Ilgaz AŞ', belgeNo: 'C-4', toplamTutar: 40, tahsilEdilen: 0, faturaTarihi: '2026-11-12', vadeTarihi: '2026-12-31', currency: 'TRY' },
  ];
  // Kayıt 1: iki ödeme, SONRAKİ tarihli olan listede önce (en son ödeme 20.11 → fatura gününden 19 gün); kayıt 2: tek ödeme (30 gün)
  const ODEMELER = [
    { kaydiId: 'k1', tarih: '2026-11-20', tutar: 5 }, { kaydiId: 'k1', tarih: '2026-11-11', tutar: 5 }, { kaydiId: 'k2', tarih: '2026-12-10', tutar: 20 },
  ];
  const musteriler = () => hucreler(0);
  async function tahsilat() {
    kayitlar('tahsilatKayitlari', KAYITLAR); kayitlar('tahsilatOdemeleri', ODEMELER);
    render(<AccountingModule orders={[]} currentLanguage="tr" isAuthenticated userRole="Admin" initialTab="tahsilat" />);
    await screen.findByText('Örnek A');
  }
  it('«Ort. Tahsilat Süresi» kartı: tahsil edilen kayıtların SON ödemesinden fatura gününe gün farkı, yuvarlanmış ortalama (19 ve 30 → 25)', async () => {
    await tahsilat();
    const kart = (await screen.findByText('Ort. Tahsilat Süresi')).parentElement as HTMLElement;
    await vi.waitFor(() => expect(kart.textContent).toContain('25'));
    expect(kart.textContent).toContain('gün');
  });
  it('arama: «Işık» / «ILGAZ» / belge no; «İPEK» bulur, «ipek» bulamaz; «IŞıK» bulur, «IŞIK» bulamaz', async () => {
    await tahsilat();
    const ARA = 'Müşteri veya belge no ara…';
    yaz(ARA, 'iŞıK');
    expect(musteriler()).toEqual(['Işık Ltd']);
    yaz(ARA, 'ILGAZ');
    expect(musteriler()).toEqual(['Ilgaz AŞ']);
    yaz(ARA, 'c-4');
    expect(musteriler()).toEqual(['Ilgaz AŞ']);
    yaz(ARA, 'İPEK');
    expect(musteriler()).toEqual(['İpek AŞ']);
    yaz(ARA, 'ipek');
    expect(musteriler()).toEqual([]);
    yaz(ARA, 'IŞIK');
    expect(musteriler()).toEqual([]);
  });
});

// ── Maliyet merkezi (#19 ay seçenekleri, #34 ay ve arama süzgeçleri) ────────────────────────────
describe('Maliyet merkezi gider kalemleri (#19, #34) — bugünkü davranış', () => {
  const MERKEZ = [{ kod: 'M1', ad: 'Merkez 1', departman: 'Satış', butce: 100, sorumlu: 'Örnek A', aktif: true }];
  const kalem = (tarih: string, aciklama: string, belgeNo: string, tutar: number) =>
    ({ merkezId: 'k1', merkezAd: 'Merkez 1', tarih, kategori: 'Kira', aciklama, tutar, belgeTipi: 'Fatura', belgeNo, onaylandi: true });
  const KALEMLER = [
    kalem('2026-12-05', 'Işık gideri', 'FT-1', 5),
    kalem('2026-11-05', 'İpek gideri', 'FT-2', 6),
    kalem('2026-11-20', 'Ilgaz gideri', 'ft-3', 7),
    kalem('2025-12-01', 'Eski gider', 'FT-4', 8),
  ];
  async function kalemlerSekmesi() {
    kayitlar('maliyetMerkezleri', MERKEZ); kayitlar('maliyetKalemleri', KALEMLER);
    render(<AccountingModule orders={[]} currentLanguage="tr" isAuthenticated userRole="Admin" initialTab="maliyet_merkezi" />);
    fireEvent.click(await screen.findByRole('button', { name: /Gider Kalemleri/ }));
    await screen.findByText('Işık gideri');
  }
  const aylar = () => Array.from(screen.getByDisplayValue('Tüm Aylar').querySelectorAll('option')).map(o => o.textContent);
  const aciklamalar = () => hucreler(3);
  it('ay seçenekleri: tekrarsız, en yeni ay önce; ay seçilince yalnız o ayın kalemleri', async () => {
    await kalemlerSekmesi();
    expect(aylar()).toEqual(['Tüm Aylar', '2026-12', '2026-11', '2025-12']);
    // Bilinçli güncelleme (D4/K4): varsayılan sıralama `tarih` azalan, TAM tarihe göre (eskiden yalnız yıl; aynı yıl giriş sırasında kalıyordu:
    // Işık, İpek, Ilgaz, Eski → şimdi Işık, Ilgaz, İpek, Eski)
    expect(aciklamalar()).toEqual(['Işık gideri', 'Ilgaz gideri', 'İpek gideri', 'Eski gider']);
    fireEvent.change(screen.getByDisplayValue('Tüm Aylar'), { target: { value: '2026-11' } });
    expect(aciklamalar()).toEqual(['Ilgaz gideri', 'İpek gideri']);   // bilinçli güncelleme (D4/K4): eski ['İpek gideri', 'Ilgaz gideri']
  });
  it('tarih sütunu tam tarihe göre sıralanır: azalan, artan; tarihsiz kalem her iki yönde sonda; belge no sırası aynen (D4)', async () => {
    kayitlar('maliyetMerkezleri', MERKEZ);
    kayitlar('maliyetKalemleri', [...KALEMLER.slice(0, 3), { merkezId: 'k1', merkezAd: 'Merkez 1', kategori: 'Kira', aciklama: 'Tarihsiz gider', tutar: 9, belgeTipi: 'Fatura', belgeNo: 'FT-5', onaylandi: true }]);
    render(<AccountingModule orders={[]} currentLanguage="tr" isAuthenticated userRole="Admin" initialTab="maliyet_merkezi" />);
    fireEvent.click(await screen.findByRole('button', { name: /Gider Kalemleri/ }));
    await screen.findByText('Işık gideri');
    expect(aciklamalar()).toEqual(['Işık gideri', 'Ilgaz gideri', 'İpek gideri', 'Tarihsiz gider']);
    basligaBas('Tarih');
    expect(aciklamalar()).toEqual(['İpek gideri', 'Ilgaz gideri', 'Işık gideri', 'Tarihsiz gider']);
    basligaBas('Tarih');
    expect(aciklamalar()).toEqual(['Işık gideri', 'Ilgaz gideri', 'İpek gideri', 'Tarihsiz gider']);
  });
  it('arama: açıklama ve belge no (karışık harf); «İPEK» bulur, «ipek» bulamaz; «IŞıK» bulur, «IŞIK» bulamaz', async () => {
    await kalemlerSekmesi();
    yaz('Arayın...', 'Ft-3');
    expect(aciklamalar()).toEqual(['Ilgaz gideri']);
    yaz('Arayın...', 'ESKİ');
    expect(aciklamalar()).toEqual([]);
    yaz('Arayın...', 'ESKi');
    expect(aciklamalar()).toEqual(['Eski gider']);
    yaz('Arayın...', 'İPEK');
    expect(aciklamalar()).toEqual(['İpek gideri']);
    yaz('Arayın...', 'ipek');
    expect(aciklamalar()).toEqual([]);
    yaz('Arayın...', 'IŞıK');
    expect(aciklamalar()).toEqual(['Işık gideri']);
    yaz('Arayın...', 'IŞIK');
    expect(aciklamalar()).toEqual([]);
  });
  it('Analiz sekmesinde ay seçilince kategori toplamı yalnız o ayın kalemlerini sayar', async () => {
    await kalemlerSekmesi();
    fireEvent.click(screen.getByRole('button', { name: /Analiz/ }));
    const kart = (await screen.findByText('Kategori Bazlı Gider Dağılımı')).closest('.apple-card') as HTMLElement;
    expect(kart.textContent).toContain('₺26');   // tüm aylar: 5 + 6 + 7 + 8
    fireEvent.change(screen.getByDisplayValue('Tüm Aylar'), { target: { value: '2026-11' } });
    expect(kart.textContent).toContain('₺13');   // yalnız 2026-11: 6 + 7
    expect(kart.textContent).not.toContain('₺26');
  });
});
