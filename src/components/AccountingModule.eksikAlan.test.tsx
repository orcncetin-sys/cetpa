/**
 * AccountingModule.eksikAlan.test.tsx — EKSİK ALANLI kayıtla Muhasebe modülü: sıralama alanı olmayan kayıt ekranı düşürmez, kayıt listede
 * kalır ve HER İKİ yönde SONA gider (şartname `.wf/SARTNAME-eksik-alan-cokmeleri.md` K1, K2, K3; kapsam tablosu #5, #6, #9, #11, #12).
 * GERÇEK `AccountingModule` çizilir (düzenek: `AccountingModule.adsizDepo.test.tsx`). Örnek veri uydurmadır.
 * Sonraki parçalar (B ve C sınıfı yerler) aynı dosyaya eklenir.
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

/** `tabloNo`. tablonun gövde satırlarının tüm metni (görünüm sırasıyla). */
const satirMetinleri = (tabloNo = 0) =>
  Array.from(document.querySelectorAll('table')[tabloNo].querySelectorAll('tbody tr'))
    .filter(tr => tr.querySelectorAll('td').length > 1)
    .map(tr => tr.textContent ?? '');
function basligaBas(etiket: string) {
  const baslik = within(document.querySelectorAll('table')[0] as HTMLElement).getAllByRole('columnheader')
    .find(th => (th.textContent ?? '').trim().startsWith(etiket));
  if (!baslik) throw new Error(`«${etiket}» başlığı yok`);
  fireEvent.click(baslik);
}
async function ciz(sekme: string, ekstra: Record<string, unknown> = {}) {
  render(<AccountingModule orders={[]} currentLanguage="tr" isAuthenticated userRole="Admin" initialTab={sekme} {...ekstra} />);
  // Dinleyicilerin ilk görüntüsü mikro görevde gelir: çizimden hemen sonra, araya bekleme girmeden `act` içinde işlenir
  // (dışarıda işlenirse satırların çizimi zamanlamaya bağlı kalır).
  await act(async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); });
  await screen.findAllByRole('table');
}

/** Satırın kimliği: metninde geçen ilk işaret (111 / 222 / 333). */
const kimlikler = (isaretler: string[], tabloNo = 0) =>
  satirMetinleri(tabloNo).map(m => isaretler.find(i => m.includes(i)) ?? `?${m}`);

// Eksik alanlı kayıt başta, ortada, sonda
const KONUMLAR = [0, 1, 2] as const;
/** [küçük, büyük, eksik] kayıtlarını verilen konumlara dizer: eksik kayıt `konum`. sırada. */
function diz<T>(kucuk: T, buyuk: T, eksik: T, konum: number): T[] {
  const dizi = [kucuk, buyuk];
  dizi.splice(konum, 0, eksik);
  return dizi;
}

// ── Mizan (#5, #6) ───────────────────────────────────────────────────────────────────────────────
describe('Mizan: hesabı olmayan satır (#5, #6)', () => {
  const fis = (i: number, ek: Kayit) => ({ aciklama: `Fiş ${i}`, 'fiş': `F${i}`, kategori: 'Gelir', borc: i, alacak: i, date: '2026-12-01', ...ek });
  const hesaplar = () => satirMetinleri().map(m => m.split(/\d{1,3}(?:[.,]\d+)*\s?₺|₺/)[0]).filter(Boolean);
  const FISLER = (konum: number) => diz(
    fis(1, { debitHesap: '100 - Ali', alacakHesap: '600 - Satışlar' }),
    fis(2, { debitHesap: '100 - Ilgaz', alacakHesap: '600 - Satışlar' }),
    fis(3, { alacakHesap: '600 - Satışlar' }),   // borç hesabı yok
    konum,
  );
  it.each(KONUMLAR)('eksik hesaplı fiş %i. sırada: ekran düşmez; «—» satırı iki yönde sonda (yalnız «—» satırı toplama kalır)', async konum => {
    kayitlar('journalEntries', FISLER(konum)); await ciz('mizan');
    const gorunen = () => satirMetinleri().filter(m => !m.startsWith('TOPLAM'));
    const adlar = () => gorunen().map(m => (['100 - Ali', '100 - Ilgaz', '600 - Satışlar', '—'].find(a => m.startsWith(a)) ?? `?${m}`));
    expect(adlar()).toEqual(['100 - Ali', '100 - Ilgaz', '600 - Satışlar', '—']);
    basligaBas('Hesap Kodu');
    expect(adlar()).toEqual(['600 - Satışlar', '100 - Ilgaz', '100 - Ali', '—']);
    basligaBas('Hesap Kodu');
    expect(adlar()).toEqual(['100 - Ali', '100 - Ilgaz', '600 - Satışlar', '—']);
    expect(hesaplar().length).toBeGreaterThan(0);
  });
  it('arama: hesabı olmayan satır aramayı düşürmez; «—» ile bulunur, öteki sorgularda elenir', async () => {
    kayitlar('journalEntries', FISLER(1)); await ciz('mizan');
    fireEvent.change(screen.getByPlaceholderText('Hesap ara...'), { target: { value: 'ilgaz' } });
    expect(satirMetinleri().filter(m => !m.startsWith('TOPLAM')).map(m => m.slice(0, 10))).toEqual(['100 - Ilga']);
    fireEvent.change(screen.getByPlaceholderText('Hesap ara...'), { target: { value: '—' } });
    expect(satirMetinleri().filter(m => !m.startsWith('TOPLAM')).length).toBe(1);
  });
  it('toplamlar değişmez: eksik hesaplı fişin tutarı toplama girer (borç 6, alacak 6)', async () => {
    kayitlar('journalEntries', FISLER(2)); await ciz('mizan');
    const toplam = satirMetinleri().find(m => m.startsWith('TOPLAM')) ?? '';
    expect(toplam).toContain('6,00');
  });
});

// ── Transfer (#9) ────────────────────────────────────────────────────────────────────────────────
describe('Transfer sıralaması: alanı olmayan kayıt (#9)', () => {
  const TAM = { productName: 'Ürün', fromWarehouse: 'Depo', toWarehouse: 'Depo', status: 'Yolda', date: '2026-12-01' };
  const ANAHTARLAR: { alan: keyof typeof TAM; baslik: string; kucuk: string; buyuk: string }[] = [
    { alan: 'date', baslik: 'Tarih', kucuk: '2026-12-01', buyuk: '2026-12-02' },
    { alan: 'status', baslik: 'Durum', kucuk: 'Bekliyor', buyuk: 'Yolda' },
    { alan: 'fromWarehouse', baslik: 'Çıkış Deposu', kucuk: 'Depo A', buyuk: 'Depo B' },
    { alan: 'toWarehouse', baslik: 'Giriş Deposu', kucuk: 'Depo A', buyuk: 'Depo B' },
    { alan: 'productName', baslik: 'Ürün', kucuk: 'Ali Tel', buyuk: 'Vida' },
  ];
  const KIM = ['111', '222', '333'];
  const kayit = (kimlik: number, ek: Kayit) => ({ ...TAM, quantity: kimlik, ...ek });
  for (const k of ANAHTARLAR) {
    it.each(KONUMLAR)(`${k.baslik}: eksik kayıt %i. sırada; düğmeyle iki yönde sonda, kayıt listede`, async konum => {
      const eksik = { ...kayit(333, {}) } as Kayit; delete eksik[k.alan];
      kayitlar('transfers', diz(kayit(111, { [k.alan]: k.kucuk }), kayit(222, { [k.alan]: k.buyuk }), eksik, konum));
      await ciz('transfer');
      expect(satirMetinleri().length).toBe(3);
      if (k.alan === 'date') expect(kimlikler(KIM)).toEqual(['222', '111', '333']);   // varsayılan: tarihe göre azalan
      basligaBas(k.baslik);
      expect(kimlikler(KIM)).toEqual(['111', '222', '333']);
      basligaBas(k.baslik);
      expect(kimlikler(KIM)).toEqual(['222', '111', '333']);
    });
  }
});

// ── Çek (#11) ────────────────────────────────────────────────────────────────────────────────────
describe('Çek sıralaması: alanı olmayan kayıt (#11)', () => {
  const TAM = { checkNo: 'A-1', drawer: 'Örnek A', bankName: 'Banka', dueDate: '2026-12-01', type: 'Alınan' };
  const ANAHTARLAR: { alan: keyof typeof TAM; baslik: string; kucuk: string; buyuk: string }[] = [
    { alan: 'dueDate', baslik: 'Vade Tarihi', kucuk: '2026-12-01', buyuk: '2026-12-02' },
    { alan: 'type', baslik: 'Çek Türü', kucuk: 'Alınan', buyuk: 'Verilen' },
    { alan: 'checkNo', baslik: 'Çek No', kucuk: 'A-1', buyuk: 'B-2' },
    { alan: 'bankName', baslik: 'Banka', kucuk: 'Akbank', buyuk: 'Ziraat' },
    { alan: 'drawer', baslik: 'Lehtar/Borçlu', kucuk: 'Ali', buyuk: 'Vedat' },
  ];
  const KIM = ['111,00', '222,00', '333,00'];
  const kayit = (tutar: number, ek: Kayit) => ({ ...TAM, amount: tutar, ...ek });
  for (const k of ANAHTARLAR) {
    it.each(KONUMLAR)(`${k.baslik}: eksik kayıt %i. sırada; iki yönde sonda, kayıt listede`, async konum => {
      const eksik = { ...kayit(333, {}) } as Kayit; delete eksik[k.alan];
      kayitlar('checks', diz(kayit(111, { [k.alan]: k.kucuk }), kayit(222, { [k.alan]: k.buyuk }), eksik, konum));
      await ciz('cekler');
      expect(satirMetinleri().length).toBe(3);
      if (k.alan === 'dueDate') {   // varsayılan: vadeye göre artan
        expect(kimlikler(KIM)).toEqual(['111,00', '222,00', '333,00']);
        basligaBas(k.baslik);
        expect(kimlikler(KIM)).toEqual(['222,00', '111,00', '333,00']);
        basligaBas(k.baslik);
        expect(kimlikler(KIM)).toEqual(['111,00', '222,00', '333,00']);
        return;
      }
      basligaBas(k.baslik);
      expect(kimlikler(KIM)).toEqual(['111,00', '222,00', '333,00']);
      basligaBas(k.baslik);
      expect(kimlikler(KIM)).toEqual(['222,00', '111,00', '333,00']);
    });
  }
});

// ── Çalışan (#12) ────────────────────────────────────────────────────────────────────────────────
describe('Çalışan sıralaması: alanı olmayan kayıt (#12)', () => {
  const TAM = { position: 'Uzman', department: 'Genel', startDate: '2026-01-01', name: 'Örnek', email: '', phone: '', status: 'Aktif', role: 'Employee', city: '' };
  const ANAHTARLAR: { alan: 'name' | 'department' | 'startDate'; baslik: string; kucuk: string; buyuk: string }[] = [
    { alan: 'name', baslik: 'Ad', kucuk: 'Ali Kaya', buyuk: 'Vedat Kaya' },
    { alan: 'department', baslik: 'Departman', kucuk: 'Depo', buyuk: 'Satış' },
    { alan: 'startDate', baslik: 'Başlangıç', kucuk: '2026-01-01', buyuk: '2026-02-01' },
  ];
  const KIM = ['111,00', '222,00', '333,00'];
  const kisi = (id: string, maas: number, ek: Kayit) => ({ ...TAM, id, salary: maas, ...ek } as unknown as Employee);
  for (const k of ANAHTARLAR) {
    it.each(KONUMLAR)(`${k.baslik}: eksik kayıt %i. sırada; iki yönde sonda, kayıt listede`, async konum => {
      const eksik = kisi('e3', 333, {}) as unknown as Kayit; delete eksik[k.alan];
      const calisanlar = diz(kisi('e1', 111, { [k.alan]: k.kucuk }), kisi('e2', 222, { [k.alan]: k.buyuk }), eksik as unknown as Employee, konum);
      await ciz('calisanlar', { employees: calisanlar });
      expect(satirMetinleri().length).toBe(3);
      if (k.alan === 'name') {   // varsayılan: ada göre artan
        expect(kimlikler(KIM)).toEqual(['111,00', '222,00', '333,00']);
        basligaBas(k.baslik);
        expect(kimlikler(KIM)).toEqual(['222,00', '111,00', '333,00']);
        basligaBas(k.baslik);
        expect(kimlikler(KIM)).toEqual(['111,00', '222,00', '333,00']);
        return;
      }
      basligaBas(k.baslik);
      expect(kimlikler(KIM)).toEqual(['111,00', '222,00', '333,00']);
      basligaBas(k.baslik);
      expect(kimlikler(KIM)).toEqual(['222,00', '111,00', '333,00']);
    });
  }
});

// ── İrsaliye sıralaması (#14) ────────────────────────────────────────────────────────────────────
describe('İrsaliye sıralaması: alanı olmayan kayıt (#14)', () => {
  const TAM = { type: 'giden', waybillNo: 'IR-1', party: 'Örnek A', date: '2026-12-01', status: 'Bekliyor' };
  const ANAHTARLAR: { alan: 'date' | 'status' | 'party' | 'waybillNo'; baslik: string; kucuk: string; buyuk: string }[] = [
    { alan: 'date', baslik: 'Tarih', kucuk: '2026-12-01', buyuk: '2026-12-02' },
    { alan: 'status', baslik: 'Durum', kucuk: 'Bekliyor', buyuk: 'Yolda' },
    { alan: 'party', baslik: 'Müşteri', kucuk: 'Ali Ltd', buyuk: 'Vedat AŞ' },
    { alan: 'waybillNo', baslik: 'İrsaliye No', kucuk: 'IR-1', buyuk: 'IR-2' },
  ];
  const KIM = ['111,00', '222,00', '333,00'];
  const kayit = (tutar: number, ek: Kayit) => ({ ...TAM, total: tutar, ...ek });
  for (const k of ANAHTARLAR) {
    it.each(KONUMLAR)(`${k.baslik}: eksik kayıt %i. sırada; düğmeyle iki yönde sonda, kayıt listede`, async konum => {
      const eksik = { ...kayit(333, {}) } as Kayit; delete eksik[k.alan];
      kayitlar('waybills', diz(kayit(111, { [k.alan]: k.kucuk }), kayit(222, { [k.alan]: k.buyuk }), eksik, konum));
      await ciz('giden_irsaliye');
      expect(satirMetinleri().length).toBe(3);
      if (k.alan === 'date') expect(kimlikler(KIM)).toEqual(['222,00', '111,00', '333,00']);   // varsayılan: tarihe göre azalan
      basligaBas(k.baslik);
      expect(kimlikler(KIM)).toEqual(['111,00', '222,00', '333,00']);
      basligaBas(k.baslik);
      expect(kimlikler(KIM)).toEqual(['222,00', '111,00', '333,00']);
    });
  }
  it('Gelen sekmesi: tarihi olmayan kayıt ekranı düşürmez, iki yönde sonda', async () => {
    const gelen = (tutar: number, ek: Kayit) => ({ ...TAM, type: 'gelen', total: tutar, ...ek });
    const eksik = { ...gelen(333, {}) } as Kayit; delete eksik.date;
    kayitlar('waybills', [eksik, gelen(111, { date: '2026-12-01' }), gelen(222, { date: '2026-12-02' })]);
    await ciz('gelen_irsaliye');
    expect(kimlikler(KIM)).toEqual(['222,00', '111,00', '333,00']);
    basligaBas('Tarih');
    expect(kimlikler(KIM)).toEqual(['111,00', '222,00', '333,00']);
  });
});

// ── Tahsilat «en son ödeme» seçimi (#17) ─────────────────────────────────────────────────────────
describe('Tahsilat ortalama süresi: tarihsiz ödeme (#17)', () => {
  const kayit = (no: string, fatura: string) => ({ durum: 'Tahsil Edildi', musteriAdi: `Örnek ${no}`, belgeNo: no, toplamTutar: 10, tahsilEdilen: 10, faturaTarihi: fatura, vadeTarihi: '2026-11-30', currency: 'TRY' });
  const KAYITLAR = [kayit('B-1', '2026-11-01'), kayit('B-2', '2026-11-10')];
  async function sureKarti(odemeler: Kayit[]) {
    kayitlar('tahsilatKayitlari', KAYITLAR); kayitlar('tahsilatOdemeleri', odemeler);
    render(<AccountingModule orders={[]} currentLanguage="tr" isAuthenticated userRole="Admin" initialTab="tahsilat" />);
    await screen.findByText('Örnek B-1');
    return (await screen.findByText('Ort. Tahsilat Süresi')).parentElement as HTMLElement;
  }
  it.each([['başta', 0], ['sonda', 2], ['ortada', 1]])('tarihsiz ödeme listede %s: ekran düşmez, süre tarihli ödemeden hesaplanır (19 ve 30 gün → 25)', async (_ad, konum) => {
    const odemeler = diz<Kayit>({ kaydiId: 'k1', tarih: '2026-11-20', tutar: 5 }, { kaydiId: 'k2', tarih: '2026-12-10', tutar: 20 }, { kaydiId: 'k1', tutar: 5 }, konum);
    const kart = await sureKarti(odemeler);
    await vi.waitFor(() => expect(kart.textContent).toContain('25'));
  });
  it('tarihsiz ödeme, tarihli ödemeden sonra gelse de «en son ödeme» seçimini bozmaz (ortalama tam kayıtlıyla aynı)', async () => {
    const kart = await sureKarti([{ kaydiId: 'k1', tarih: '2026-11-11', tutar: 5 }, { kaydiId: 'k1', tarih: '2026-11-20', tutar: 5 }, { kaydiId: 'k1', tutar: 1 }, { kaydiId: 'k2', tarih: '2026-12-10', tutar: 20 }]);
    await vi.waitFor(() => expect(kart.textContent).toContain('25'));
  });
  // Bilinçli güncelleme (D6/K6): hiç tarihli ödemesi olmayan kayıt ÖLÇÜLEMEZ; ortalamaya girmez (B-2: 30 gün → ortalama 30; eski beklenti 15, kayıt 0 gün sayılıyordu).
  it.each<[string, Kayit]>([
    ['tarih alanı yok', { kaydiId: 'k1', tutar: 5 }],
    ['tarih boş metin', { kaydiId: 'k1', tarih: '', tutar: 5 }],
    ['tarih metin değil', { kaydiId: 'k1', tarih: null, tutar: 5 }],
  ])('bir kaydın bütün ödemeleri tarihsiz (%s): ekran düşmez, o kayıt ortalamaya girmez, ortalama 30 (bilinçli güncelleme)', async (_ad, tarihsiz) => {
    const kart = await sureKarti([tarihsiz, { ...tarihsiz }, { kaydiId: 'k2', tarih: '2026-12-10', tutar: 20 }]);
    await vi.waitFor(() => expect(kart.textContent).toContain('30'));
    expect(kart.textContent).not.toContain('15');
  });
  it('kaydın ödemesi hiç yok: ölçülemez, ortalamaya girmez (ortalama 30)', async () => {
    const kart = await sureKarti([{ kaydiId: 'k2', tarih: '2026-12-10', tutar: 20 }]);
    await vi.waitFor(() => expect(kart.textContent).toContain('30'));
  });
  it('hiçbir tahsil edilmiş kaydın süresi ölçülemiyor: «—», birimsiz', async () => {
    const kart = await sureKarti([{ kaydiId: 'k1', tutar: 5 }]);
    await vi.waitFor(() => expect(kart.textContent).toContain('—'));
    expect(kart.textContent).not.toContain('gün');
    expect(kart.textContent).not.toContain('0');
  });
  it('tahsil edilmiş kayıt yok: «—», birimsiz', async () => {
    kayitlar('tahsilatKayitlari', [{ durum: 'Bekliyor', musteriAdi: 'Örnek B-1', belgeNo: 'B-1', toplamTutar: 10, tahsilEdilen: 0, faturaTarihi: '2026-11-01', vadeTarihi: '2026-11-30', currency: 'TRY' }]);
    kayitlar('tahsilatOdemeleri', []);
    render(<AccountingModule orders={[]} currentLanguage="tr" isAuthenticated userRole="Admin" initialTab="tahsilat" />);
    await screen.findByText('Örnek B-1');
    const kart = (await screen.findByText('Ort. Tahsilat Süresi')).parentElement as HTMLElement;
    expect(kart.textContent).toContain('—');
    expect(kart.textContent).not.toContain('gün');
  });
});

// ── Maliyet merkezi ay listesi (#19) ─────────────────────────────────────────────────────────────
describe('Maliyet merkezi ay seçenekleri: tarihi olmayan kalem (#19)', () => {
  const MERKEZ = [{ kod: 'M1', ad: 'Merkez 1', departman: 'Satış', butce: 100, sorumlu: 'Örnek A', aktif: true }];
  const kalem = (aciklama: string, ek: Kayit) => ({ merkezId: 'k1', merkezAd: 'Merkez 1', kategori: 'Kira', aciklama, tutar: 5, belgeTipi: 'Fatura', belgeNo: 'FT-1', onaylandi: true, ...ek });
  async function ac(kalemler: Kayit[]) {
    kayitlar('maliyetMerkezleri', MERKEZ); kayitlar('maliyetKalemleri', kalemler);
    render(<AccountingModule orders={[]} currentLanguage="tr" isAuthenticated userRole="Admin" initialTab="maliyet_merkezi" />);
    fireEvent.click(await screen.findByRole('button', { name: /Gider Kalemleri/ }));
  }
  const aylar = () => Array.from(screen.getByDisplayValue('Tüm Aylar').querySelectorAll('option')).map(o => o.textContent);
  it('TEK kalem ve tarihi yok: ekran düşmez, kalem listede, ay seçeneklerinde boş ay yok', async () => {
    await ac([kalem('Tarihsiz gider', {})]);
    await screen.findByText('Tarihsiz gider');
    expect(aylar()).toEqual(['Tüm Aylar']);
  });
  it('tarihli ve tarihsiz kalem birlikte: yalnız gerçek aylar seçenek olur', async () => {
    await ac([kalem('Tarihsiz gider', {}), kalem('Aralık gideri', { tarih: '2026-12-05' })]);
    await screen.findByText('Tarihsiz gider');
    expect(aylar()).toEqual(['Tüm Aylar', '2026-12']);
  });
});

// ── Arama süzgeçleri (#3, #4, #7, #8, #10, #13, #15, #18, #34) ──────────────────────────────────
// Her aranan alan için o alanı olmayan kayıt: arama boşken kayıt listede; arama doluyken ekran düşmez ve eksik alanlı kayıt eşleşmez.
function yaz(yerTutucu: string | RegExp, metin: string, sira = 0) {
  fireEvent.change(screen.getAllByPlaceholderText(yerTutucu)[sira], { target: { value: metin } });
}
const ISARETLER = ['111', '222', '333'];
/** Üç kayıt: «ali» içeren (111), «vedat» içeren (222) ve `alan` alanı olmayan (333, öteki aranan alanlar «zzz»). */
function ucKayit(aranan: string[], tam: Kayit, alan: string): Kayit[] {
  const doldur = (deger: string) => Object.fromEntries(aranan.map(a => [a, deger]));
  const eksik: Kayit = { ...tam, ...doldur('zzz'), isaret: 333 }; delete eksik[alan];
  return [{ ...tam, ...doldur('ali x'), isaret: 111 }, { ...tam, ...doldur('vedat x'), isaret: 222 }, eksik];
}
/** Görünen kayıtların işaretleri (sıradan bağımsız). */
const gorunen = (tabloNo = 0) => kimlikler(ISARETLER, tabloNo).sort();
async function aramaDene(sekme: string, koleksiyon: string, yerTutucu: string, aranan: string[], tam: Kayit, isaretAlani: string, alan: string, tabloNo = 0) {
  const kayitlariYaz = (liste: Kayit[]) => kayitlar(koleksiyon, liste.map(({ isaret, ...oge }) => ({ ...oge, [isaretAlani]: isaret })));
  kayitlariYaz(ucKayit(aranan, tam, alan)); await ciz(sekme);
  expect(gorunen(tabloNo)).toEqual(['111', '222', '333']);       // arama boşken eksik alanlı kayıt listede
  yaz(yerTutucu, 'ali');
  expect(gorunen(tabloNo)).toEqual(['111']);                       // eksik alanlı kayıt eşleşmez, ekran düşmez
  yaz(yerTutucu, 'zzz');
  expect(gorunen(tabloNo).includes('222')).toBe(false);
  yaz(yerTutucu, '');
  expect(gorunen(tabloNo)).toEqual(['111', '222', '333']);
}

describe('Arama: aranan alanı olmayan kayıt (#3, #4, #7, #8, #10, #13, #15)', () => {
  const BANKA = ['bankName', 'accountHolder', 'iban', 'accountType'];
  it.each(BANKA)('Banka hesapları: «%s» alanı olmayan hesap', async alan => {
    await aramaDene('banka', 'bankAccounts', 'Hesap ara...', BANKA, { currency: 'TRY' }, 'balance', alan);
  });
  const FIS = ['aciklama', 'fiş', 'debitHesap', 'alacakHesap', 'kategori'];
  it.each(FIS)('Yevmiye: «%s» alanı olmayan fiş', async alan => {
    await aramaDene('yevmiye', 'journalEntries', 'Kayıt ara...', FIS, { date: '2026-12-01' }, 'borc', alan);
  });
  it.each(['name', 'code'])('Hizmet ve Ürünler: «%s» alanı olmayan kayıt', async alan => {
    await aramaDene('urunler', 'services', 'Ad...', ['name', 'code'], { vatRate: 20 }, 'unitPrice', alan);
  });
  it('Transfer: ürün adı olmayan kayıt', async () => {
    await aramaDene('transfer', 'transfers', 'Ürün...', ['productName'], { fromWarehouse: 'Depo', toWarehouse: 'Depo', status: 'Yolda', date: '2026-12-01' }, 'quantity', 'productName');
  });
  it.each(['checkNo', 'drawer'])('Çek: «%s» alanı olmayan çek', async alan => {
    await aramaDene('cekler', 'checks', 'Çek No...', ['checkNo', 'drawer'], { bankName: 'Banka', dueDate: '2026-12-01', type: 'Alınan' }, 'amount', alan);
  });
  it.each(['waybillNo', 'party'])('İrsaliye: «%s» alanı olmayan irsaliye', async alan => {
    await aramaDene('giden_irsaliye', 'waybills', 'İrsaliye No...', ['waybillNo', 'party'], { type: 'giden', date: '2026-12-01', status: 'Bekliyor' }, 'total', alan);
  });
  it.each(['description', 'accountName'])('Banka hareketi: «%s» alanı olmayan hareket', async alan => {
    const tam = { accountId: 'h1', date: '2026-12-01', type: 'credit', currency: 'TRY', balance: 90, reference: 'REF-1', source: 'manual' };
    await aramaDene('banka', 'bankTransactions', 'Hareket ara...', ['description', 'accountName'], tam, 'amount', alan, 1);
  });
});

describe('Tahsilat araması: müşteri adı ya da belge no olmayan kayıt (#18)', () => {
  it.each(['musteriAdi', 'belgeNo'])('«%s» alanı olmayan kayıt', async alan => {
    const tam = { durum: 'Bekliyor', tahsilEdilen: 0, faturaTarihi: '2026-11-01', vadeTarihi: '2026-12-30', currency: 'TRY' };
    kayitlar('tahsilatKayitlari', ucKayit(['musteriAdi', 'belgeNo'], tam, alan).map(({ isaret, ...oge }) => ({ ...oge, toplamTutar: isaret })));
    render(<AccountingModule orders={[]} currentLanguage="tr" isAuthenticated userRole="Admin" initialTab="tahsilat" />);
    await screen.findByPlaceholderText('Müşteri veya belge no ara…');
    expect(gorunen()).toEqual(['111', '222', '333']);
    yaz('Müşteri veya belge no ara…', 'ali');
    expect(gorunen()).toEqual(['111']);
  });
});

describe('Maliyet merkezi gider kalemleri: tarihi, açıklaması ya da belge no\'su olmayan kalem (#34)', () => {
  const MERKEZ = [{ kod: 'M1', ad: 'Merkez 1', departman: 'Satış', butce: 100, sorumlu: 'Örnek A', aktif: true }];
  const TAM = { merkezId: 'k1', merkezAd: 'Merkez 1', kategori: 'Kira', belgeTipi: 'Fatura', onaylandi: true };
  async function ac(kalemler: Kayit[]) {
    kayitlar('maliyetMerkezleri', MERKEZ); kayitlar('maliyetKalemleri', kalemler.map(({ isaret, ...oge }) => ({ ...oge, tutar: isaret })));
    render(<AccountingModule orders={[]} currentLanguage="tr" isAuthenticated userRole="Admin" initialTab="maliyet_merkezi" />);
    fireEvent.click(await screen.findByRole('button', { name: /Gider Kalemleri/ }));
    await screen.findByPlaceholderText('Arayın...');
  }
  it.each(['aciklama', 'belgeNo'])('arama: «%s» alanı olmayan kalem', async alan => {
    await ac(ucKayit(['aciklama', 'belgeNo'], { ...TAM, tarih: '2026-12-05' }, alan));
    expect(gorunen()).toEqual(['111', '222', '333']);
    yaz('Arayın...', 'ali');
    expect(gorunen()).toEqual(['111']);
  });
  it('ay süzgeci: tarihi olmayan kalem ay seçilince ekranı düşürmez ve elenir; «Tüm Aylar»da listede', async () => {
    const kalem = (isaret: number, ek: Kayit): Kayit => ({ ...TAM, aciklama: `Gider ${isaret}`, belgeNo: `FT-${isaret}`, isaret, ...ek });
    await ac([kalem(111, { tarih: '2026-12-05' }), kalem(222, { tarih: '2026-11-05' }), kalem(333, {})]);
    expect(gorunen()).toEqual(['111', '222', '333']);
    fireEvent.change(screen.getByDisplayValue('Tüm Aylar'), { target: { value: '2026-12' } });
    expect(gorunen()).toEqual(['111']);
  });
  it('Analiz sekmesi: tarihi olmayan kalem ay seçilince ekranı düşürmez; toplama yalnız o ayın kalemleri girer', async () => {
    await ac([{ ...TAM, aciklama: 'A', belgeNo: 'FT-1', tarih: '2026-12-05', isaret: 5 }, { ...TAM, aciklama: 'B', belgeNo: 'FT-2', isaret: 7 }]);
    fireEvent.click(screen.getByRole('button', { name: /Analiz/ }));
    const kart = (await screen.findByText('Kategori Bazlı Gider Dağılımı')).closest('.apple-card') as HTMLElement;
    fireEvent.change(screen.getByDisplayValue('Tüm Aylar'), { target: { value: '2026-12' } });
    expect(kart.textContent).toContain('₺5');
    expect(kart.textContent).not.toContain('₺12');
  });
});
