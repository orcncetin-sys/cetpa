/**
 * FaturalarTab.odemeSiralama.test.tsx — Durum başlığıyla Mikro satırlarının ödeme durumuna göre sıralanması
 * (şartname «Faturalar sıralama» DS1–DS4, 30.12.2026). Veri uydurmadır.
 */
import { useState } from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, within } from '@testing-library/react';
import FaturalarTab from './FaturalarTab';
import { mapMikroFatura } from '../../hooks/useMikroFaturalar';
import type { FaturaOdemeDurumu, OdemeDurumu } from '../../utils/muhasebe/faturaOdemeDurumu';
import type { OdemeDurumuHali } from '../../hooks/useFaturaOdemeDurumu';

vi.mock('../../lib/dbClient', async () => (await import('../../hooks/useArkaPlanIsi.testDuzenegi')).dbClientSahtesi);
afterEach(cleanup);

const satir = (id: string, tarih: string) => ({
  ...mapMikroFatura(id, { cha_tip: 0, cha_evrakno_seri: '', cha_tarihi: tarih, cha_meblag: 300 }), musteri: id,
});
// Girdi sırası bilerek karışık: beklenen sıraların hiçbiri girdi sırasıyla aynı değil.
const SATIRLAR = [
  satir('F1', '2026-01-05'), satir('F2', '2026-03-01'), satir('F3', '2026-01-10'), satir('F4', '2026-02-01'),
  satir('F8', ''), satir('F5', '2026-02-20'), satir('F6', '2026-04-01'), satir('F7', '2026-02-20'), satir('F9', '2026-03-15'),
];
const GIRDI = ['F1', 'F2', 'F3', 'F4', 'F8', 'F5', 'F6', 'F7', 'F9'];
const durum = (d: OdemeDurumu): FaturaOdemeDurumu => ({ durum: d, acik: d === 'odendi' ? 0 : 100 });
// F2 ve F6'nın durumu yok.
const DURUMLAR = new Map<string, FaturaOdemeDurumu>([
  ['F1', durum('odendi')], ['F9', durum('odendi')], ['F4', durum('kismi')],
  ['F3', durum('odenmedi')], ['F5', durum('odenmedi')], ['F7', durum('odenmedi')], ['F8', durum('odenmedi')],
]);
const ARTAN = ['F5', 'F7', 'F3', 'F8', 'F4', 'F9', 'F1', 'F6', 'F2'];
const AZALAN = ['F9', 'F1', 'F4', 'F5', 'F7', 'F3', 'F8', 'F6', 'F2'];

type Siralama = { key: string; direction: 'asc' | 'desc' };
interface Secenek { hal?: OdemeDurumuHali; durumlar?: ReadonlyMap<string, FaturaOdemeDurumu>; siralama: Siralama }
function Duzenek({ hal, durumlar, siralama }: Secenek) {
  const [sira, setSira] = useState<Siralama>(siralama);
  const bos = () => {};
  return <FaturalarTab
    currentLanguage="tr" isAuthenticated={false}
    showInvoiceModal={false} setShowInvoiceModal={bos}
    invoiceForm={{ faturaNo: '', faturaTipi: 'e-fatura', customerName: '', customerEmail: '', taxId: '', taxOffice: '',
      address: '', kdvOran: 20, date: '', notes: '', orderId: '', tutar: '' }}
    setInvoiceForm={bos} invoiceSource={null} setInvoiceSource={bos} handleCreateInvoice={bos}
    faturaKaynak="hepsi" setFaturaKaynak={bos} faturaYon="hepsi" setFaturaYon={bos} faturaYil="hepsi" setFaturaYil={bos}
    mikroFaturalar={SATIRLAR} mikroFaturaSatirlari={SATIRLAR} invoices={[]}
    invoiceSearch="" setInvoiceSearch={bos} invoiceTypeFilter="all" setInvoiceTypeFilter={bos}
    invoiceSort={sira} setInvoiceSort={setSira} setFaturaDetay={bos}
    odemeDurumlari={durumlar} odemeDurumuHali={hal}
  />;
}
const ciz = (s: Secenek) => render(<Duzenek {...s} />);
const hazir = (direction: 'asc' | 'desc', key = 'status'): Secenek => ({ hal: 'hazir', durumlar: DURUMLAR, siralama: { key, direction } });
const sira = () => [...document.querySelectorAll('[data-odeme-durumu]')].map(e => e.getAttribute('data-odeme-durumu'));

describe('Durum başlığıyla sıralama', () => {
  it('artan: Ödenmedi → Kısmi → Ödendi; eşitte tarih yeniden eskiye (tarihsiz grubun sonunda); durumu olmayan sonda', () => {
    ciz(hazir('asc'));
    expect(sira()).toEqual(ARTAN);
  });
  it('azalan: Ödendi → Kısmi → Ödenmedi; eşitte tarih yine yeniden eskiye; durumu olmayan yine sonda', () => {
    ciz(hazir('desc'));
    expect(sira()).toEqual(AZALAN);
  });
  it('başlığa tıklamak sıralar, ikinci tıklama yönü çevirir', () => {
    ciz(hazir('desc', 'date'));
    const baslik = screen.getByRole('columnheader', { name: 'Durum' });
    fireEvent.click(baslik);
    expect(sira()).toEqual(ARTAN);
    fireEvent.click(baslik);
    expect(sira()).toEqual(AZALAN);
  });
  it.each<[string, OdemeDurumuHali | undefined]>([['yükleniyor', 'yukleniyor'], ['hata', 'hata'], ['yok', 'yok']])(
    'hâl «%s» → harita dolu olsa da girdi sırası', (_ad, hal) => {
      for (const direction of ['asc', 'desc'] as const) {
        ciz({ hal, durumlar: DURUMLAR, siralama: { key: 'status', direction } });
        expect(sira()).toEqual(GIRDI);
        cleanup();
      }
    });
  it('prop verilmemişken girdi sırası', () => {
    ciz({ siralama: { key: 'status', direction: 'asc' } });
    expect(sira()).toEqual(GIRDI);
  });
  it('başka anahtar (tarih) ödeme durumundan etkilenmez; tarihi olmayan fatura (F8) sonda', () => {
    ciz(hazir('asc', 'date'));
    expect(sira()).toEqual(['F1', 'F3', 'F4', 'F5', 'F7', 'F2', 'F9', 'F6', 'F8']);
  });
  it('ödeme süzgeci ile birlikte: yalnız süzülen satırlar, tarih yeniden eskiye', () => {
    ciz(hazir('asc'));
    const cipler = document.querySelector('[data-odeme-suzgeci]') as HTMLElement;
    fireEvent.click(within(cipler).getByRole('button', { name: 'Ödenmedi' }));
    expect(sira()).toEqual(['F5', 'F7', 'F3', 'F8']);
  });
  it('prop dizisi yerinde değişmez', () => {
    ciz(hazir('asc'));
    expect(sira()).toEqual(ARTAN);
    expect(SATIRLAR.map(f => f.id)).toEqual(GIRDI);
  });
});
