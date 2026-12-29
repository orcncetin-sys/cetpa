/**
 * FaturalarTab.odemeDurumu.test.tsx — Durum hücresi, ödeme süzgeci, notlar (şartname «Faturalar ödeme durumu» OD16–OD19).
 * Veri uydurmadır.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, within } from '@testing-library/react';
import FaturalarTab from './FaturalarTab';
import { mapMikroFatura } from '../../hooks/useMikroFaturalar';
import type { FaturaOdemeDurumu } from '../../utils/muhasebe/faturaOdemeDurumu';
import type { OdemeDurumuHali } from '../../hooks/useFaturaOdemeDurumu';
import { paraYaz } from '../../utils/currency';

vi.mock('../../lib/dbClient', async () => (await import('../../hooks/useArkaPlanIsi.testDuzenegi')).dbClientSahtesi);
afterEach(cleanup);

const HAM = { cha_tip: 0, cha_evrakno_seri: '', cha_tarihi: '2026-01-15', cha_meblag: 300 };
const satir = (id: string, ek: Record<string, unknown> = {}) => ({ ...mapMikroFatura(id, { ...HAM, ...ek }), musteri: id });
const SATIRLAR = [satir('ORNEK-CARI-1'), satir('ORNEK-CARI-2'), satir('ORNEK-CARI-3'), satir('ORNEK-CARI-4')];
const DURUMLAR = new Map<string, FaturaOdemeDurumu>([
  ['ORNEK-CARI-1', { durum: 'odendi', acik: 0 }],
  ['ORNEK-CARI-2', { durum: 'kismi', acik: 50 }],
  ['ORNEK-CARI-3', { durum: 'odenmedi', acik: 300 }],
]);
const CETPA = [{ id: 'cetpa-1', faturaNo: 'ORNEK-1', customerName: 'Örnek Yapı', faturaTipi: 'e-fatura', date: '2026-01-10' }];

interface Secenek {
  hal?: OdemeDurumuHali; durumlar?: ReadonlyMap<string, FaturaOdemeDurumu>; kaynak?: 'cetpa' | 'mikro' | 'hepsi';
  dil?: string; satirlar?: ReturnType<typeof satir>[]; cetpa?: Record<string, unknown>[]; arama?: string; tur?: 'all' | 'e-fatura';
}
function agac(s: Secenek) {
  const bos = () => {};
  const satirlar = s.satirlar ?? SATIRLAR;
  return <FaturalarTab
    currentLanguage={s.dil ?? 'tr'} isAuthenticated={false}
    showInvoiceModal={false} setShowInvoiceModal={bos}
    invoiceForm={{ faturaNo: '', faturaTipi: 'e-fatura', customerName: '', customerEmail: '', taxId: '', taxOffice: '',
      address: '', kdvOran: 20, date: '', notes: '', orderId: '', tutar: '' }}
    setInvoiceForm={bos} invoiceSource={null} setInvoiceSource={bos} handleCreateInvoice={bos}
    faturaKaynak={s.kaynak ?? 'hepsi'} setFaturaKaynak={bos} faturaYon="hepsi" setFaturaYon={bos} faturaYil="hepsi" setFaturaYil={bos}
    mikroFaturalar={satirlar} mikroFaturaSatirlari={satirlar} invoices={s.cetpa ?? CETPA}
    invoiceSearch={s.arama ?? ''} setInvoiceSearch={bos} invoiceTypeFilter={s.tur ?? 'all'} setInvoiceTypeFilter={bos}
    invoiceSort={{ key: 'date', direction: 'desc' }} setInvoiceSort={bos} setFaturaDetay={bos}
    odemeDurumlari={s.durumlar} odemeDurumuHali={s.hal}
  />;
}
const ciz = (s: Secenek = {}) => render(agac(s));
const HAZIR: Secenek = { hal: 'hazir', durumlar: DURUMLAR };
const hucre = (id: string) => document.querySelector(`[data-odeme-durumu="${id}"]`) as HTMLElement;
const cipler = () => document.querySelector('[data-odeme-suzgeci]') as HTMLElement | null;
const sec = (ad: string) => fireEvent.click(within(cipler() as HTMLElement).getByRole('button', { name: ad }));
const gorunenler = () => SATIRLAR.map(f => f.id).filter(id => hucre(id) !== null);

describe('Durum hücresi', () => {
  it('üç rozet; kısmide «Açık: …»; girişsiz satırda «—» (hesaplanamadı)', () => {
    ciz(HAZIR);
    expect(within(hucre('ORNEK-CARI-1')).getByText('Ödendi').className).toContain('bg-green-100 text-green-600');
    expect(within(hucre('ORNEK-CARI-2')).getByText('Kısmi').className).toContain('bg-amber-100 text-amber-700');
    expect(hucre('ORNEK-CARI-2').textContent).toContain(`Açık: ${paraYaz(50)}`);
    expect(within(hucre('ORNEK-CARI-3')).getByText('Ödenmedi').className).toContain('bg-red-100 text-red-600');
    expect(hucre('ORNEK-CARI-3').textContent).not.toContain('Açık');
    expect(within(hucre('ORNEK-CARI-4')).getByTitle('hesaplanamadı').textContent).toBe('—');
    expect(hucre('ORNEK-CARI-1').textContent).not.toContain('Mikro');
  });
  it('yükleniyor → «…», harita dolu olsa da rozet yok', () => {
    ciz({ hal: 'yukleniyor', durumlar: DURUMLAR });
    expect(within(hucre('ORNEK-CARI-1')).getByTitle('hesaplanıyor').textContent).toBe('…');
    expect(screen.queryByText('Ödendi')).toBeNull();
  });
  it('hata → «—» (hesaplanamadı), harita dolu olsa da rozet yok', () => {
    ciz({ hal: 'hata', durumlar: DURUMLAR });
    expect(within(hucre('ORNEK-CARI-1')).getByTitle('hesaplanamadı').textContent).toBe('—');
    expect(screen.queryByText('Ödendi')).toBeNull();
  });
  it.each<[string, Secenek]>([['yok', { hal: 'yok', durumlar: DURUMLAR }], ['prop verilmemiş', {}]])(
    '%s → «—», title yok', (_ad, s) => {
      ciz(s);
      expect(hucre('ORNEK-CARI-1').textContent).toBe('—');
      expect(hucre('ORNEK-CARI-1').querySelector('[title]')).toBeNull();
    });
  it('Cetpa satırı değişmez: «Kesildi»', () => {
    ciz(HAZIR);
    expect(within(screen.getByText('Örnek Yapı').closest('tr') as HTMLElement).getByText('Kesildi')).toBeTruthy();
  });
});

describe('Ödeme süzgeci', () => {
  it('çipler yalnız hazır ve kaynak «Cetpa» değilken çizilir', () => {
    ciz(HAZIR);
    expect(within(cipler() as HTMLElement).getAllByRole('button').map(b => b.textContent)).toEqual(['Tümü', 'Ödenmedi', 'Kısmi', 'Ödendi']);
    expect(cipler()?.textContent).toContain('Ödeme:');
    cleanup();
    for (const s of [{ hal: 'hata' as const }, { hal: 'yukleniyor' as const }, {}, { ...HAZIR, kaynak: 'cetpa' as const }]) {
      ciz(s);
      expect(cipler()).toBeNull();
      cleanup();
    }
  });
  it('her çip doğru satırları bırakır; Cetpa satırı gizlenir; «Tümü» geri getirir', () => {
    ciz(HAZIR);
    for (const [ad, id] of [['Ödenmedi', 'ORNEK-CARI-3'], ['Kısmi', 'ORNEK-CARI-2'], ['Ödendi', 'ORNEK-CARI-1']]) {
      sec(ad);
      expect(gorunenler()).toEqual([id]);
      expect(screen.queryByText('Örnek Yapı')).toBeNull();
      expect(screen.queryByText('Bu ödeme durumunda fatura yok')).toBeNull();
    }
    sec('Tümü');
    expect(gorunenler()).toHaveLength(4);
    expect(screen.getByText('Örnek Yapı')).toBeTruthy();
  });
  it('seçim «Ödenmedi»yken kaynak «Cetpa» → Cetpa satırları görünür', () => {
    const { rerender } = ciz(HAZIR);
    sec('Ödenmedi');
    rerender(agac({ ...HAZIR, kaynak: 'cetpa' }));
    expect(screen.getByText('Örnek Yapı')).toBeTruthy();
    expect(screen.queryByText('Bu ödeme durumunda fatura yok')).toBeNull();
  });
  it('seçim yapılmışken hâl «hata» → süzgeç uygulanmaz', () => {
    const { rerender } = ciz(HAZIR);
    sec('Ödenmedi');
    rerender(agac({ ...HAZIR, hal: 'hata' }));
    expect(gorunenler()).toHaveLength(4);
    expect(screen.getByText('Örnek Yapı')).toBeTruthy();
  });
  it('boş sonuç: tek satır; «Henüz fatura kesilmedi» çizilmez; açıklama kalır', () => {
    ciz({ hal: 'hazir', durumlar: new Map(), cetpa: [] , satirlar: [satir('ORNEK-CARI-4')] });
    sec('Ödendi');
    expect(screen.getByText('Bu ödeme durumunda fatura yok').getAttribute('colspan')).toBe('9');
    expect(screen.queryByText('Henüz fatura kesilmedi.')).toBeNull();
    expect(screen.getByText(/Mikro cari hareketlerinden hesaplanır/)).toBeTruthy();
  });
  it('Mikro satırı hiç yokken süzgeçte «Henüz fatura kesilmedi» çizilmez', () => {
    ciz({ ...HAZIR, cetpa: [], satirlar: [] });
    sec('Ödendi');
    expect(screen.getByText('Bu ödeme durumunda fatura yok')).toBeTruthy();
    expect(screen.queryByText('Henüz fatura kesilmedi.')).toBeNull();
  });
});

describe('Notlar', () => {
  it('«hesaplanamadı» notu yalnız süzgeç açıkken ve süzgeçten ÖNCEKİ kümeyi sayar', () => {
    const satirlar = [...SATIRLAR, satir('ORNEK-CARI-5')];
    ciz({ ...HAZIR, satirlar });
    expect(screen.queryByText(/hesaplanamadı; bu süzgeçte/)).toBeNull();
    sec('Ödendi');
    expect(screen.getByText('2 Mikro faturasının ödeme durumu hesaplanamadı; bu süzgeçte görünmez.')).toBeTruthy();
  });
  it('not aramayla süzülmüş kümeyi sayar; girişsiz yoksa çıkmaz', () => {
    ciz({ ...HAZIR, arama: 'ORNEK-CARI-1' });
    sec('Ödendi');
    expect(screen.queryByText(/hesaplanamadı; bu süzgeçte/)).toBeNull();
  });
  it('«türü bilinmiyor» notu ödeme süzgecinden SONRAKİ kümeyi sayar', () => {
    const satirlar = [satir('ORNEK-CARI-1'), satir('ORNEK-CARI-2'), satir('ORNEK-CARI-3')];
    ciz({ ...HAZIR, satirlar, tur: 'e-fatura' });
    expect(screen.getByText(/e-belge türü bilinmiyor/).textContent).toContain('Bu listedeki 3 ');
    sec('Kısmi');
    expect(screen.getByText(/e-belge türü bilinmiyor/).textContent).toContain('Bu listedeki 1 ');
  });
  it('açıklama satırı hazır değilken ve kaynak «Cetpa»yken yok', () => {
    ciz(HAZIR);
    expect(screen.getByText(/Mikro'da fatura ile ödeme eşleştirilmediği için sıra varsayımdır/)).toBeTruthy();
    cleanup();
    for (const s of [{ hal: 'yukleniyor' as const }, { hal: 'hata' as const }, {}, { ...HAZIR, kaynak: 'cetpa' as const }]) {
      ciz(s);
      expect(screen.queryByText(/Mikro cari hareketlerinden hesaplanır/)).toBeNull();
      cleanup();
    }
  });
  it('yeni metinlerin İngilizce dalı', () => {
    ciz({ ...HAZIR, dil: 'en' });
    expect(within(cipler() as HTMLElement).getAllByRole('button').map(b => b.textContent)).toEqual(['All', 'Unpaid', 'Partial', 'Paid']);
    expect(cipler()?.textContent).toContain('Payment:');
    expect(hucre('ORNEK-CARI-2').textContent).toContain(`Open: ${paraYaz(50)}`);
    expect(within(hucre('ORNEK-CARI-3')).getByText('Unpaid')).toBeTruthy();
    expect(within(hucre('ORNEK-CARI-4')).getByTitle('could not be calculated')).toBeTruthy();
    expect(screen.getByText(/calculated from Mikro account movements/)).toBeTruthy();
    sec('Paid');
    expect(screen.getByText('The payment status of 1 Mikro invoices could not be calculated; they are hidden by this filter.')).toBeTruthy();
    cleanup();
    ciz({ hal: 'yukleniyor', dil: 'en' });
    expect(within(hucre('ORNEK-CARI-1')).getByTitle('calculating')).toBeTruthy();
    cleanup();
    ciz({ ...HAZIR, dil: 'en', durumlar: new Map(), cetpa: [] });
    sec('Paid');
    expect(screen.getByText('No invoices with this payment status')).toBeTruthy();
  });
});
