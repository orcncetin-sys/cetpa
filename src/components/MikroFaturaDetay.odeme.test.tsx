/**
 * MikroFaturaDetay.odeme.test.tsx — Fatura Detayı'nın «Ödeme» bölümü (şartname OK5 / OK7, 2026-12-30).
 * Bileşen GERÇEKTEN çizilir; yalnız `authFetch` sahte. Veri uydurmadır.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, within, waitFor, act } from '@testing-library/react';
import MikroFaturaDetay, { type MikroFaturaDetayVerisi } from './MikroFaturaDetay';
import { useAppStore } from '../store/appStore';
import { ORTAK } from '../i18n/ortak';
import { ACCOUNTING } from '../i18n/accounting';
import { UserRole } from '../types';

const authFetch = vi.fn();
vi.mock('../services/authFetch', () => ({ authFetch: (...a: unknown[]) => authFetch(...a) }));
vi.mock('../services/ebelgeIndir', () => ({ eBelgeIndir: vi.fn() }));

const fatura: MikroFaturaDetayVerisi = {
  id: 'ORNEK/1 a&b=c', faturaNo: 'A-12', belgeNo: undefined, musteri: 'Örnek Yapı', cariKod: 'ORNEK-CARI-1', tarih: '2026-03-01',
  tutar: 1000, kdv: 0, matrah: 1000, oran: null, yon: 'giden',
};

const yanit = (govde: unknown, ok = true) => ({ ok, json: () => Promise.resolve(govde) });
const bulundu = (ek: Record<string, unknown> = {}) => ({
  success: true, bulundu: true, durum: 'kismi', tutar: 1000, acik: 250, odenen: 750,
  kalemler: [
    { tarih: '2026-03-05', evrakTip: 34, cinsi: 0, seri: 'T', sira: 7, aciklama: 'Havale', tutar: 500 },
    { tarih: '2026-03-09', evrakTip: 63, cinsi: 6, seri: '', sira: 8, aciklama: '', tutar: 150 },
    { tarih: '', evrakTip: 0, cinsi: 6, seri: '', sira: null, aciklama: '', tutar: 75 },
    { tarih: '2026-03-10', evrakTip: null, cinsi: null, seri: '', sira: null, aciklama: '', tutar: 25 },
  ],
  ...ek,
});

/** Kalem çekimi boş liste döner; ödeme ucu `odeme()` ne verirse onu. */
const kur = (odeme: () => unknown) => {
  authFetch.mockImplementation((yol: string) => (yol.startsWith('/api/muhasebe/')
    ? Promise.resolve(odeme())
    : Promise.resolve(yanit({ success: true, kalemler: [] }))));
};
const odemeCagrilari = () => authFetch.mock.calls.map(c => String(c[0])).filter(y => y.startsWith('/api/muhasebe/'));
const ciz = (f: MikroFaturaDetayVerisi = fatura, dil = 'tr') => render(<MikroFaturaDetay fatura={f} currentLanguage={dil} onClose={() => {}} />);
const bolum = () => screen.getByTestId('odeme-bolumu');
const satirMetni = (etiket: string) => within(bolum()).getByText(etiket).parentElement?.textContent;
const hucreler = () => within(within(bolum()).getByRole('table')).getAllByRole('row').slice(1)
  .map(r => within(r).getAllByRole('cell').map(c => c.textContent));

beforeEach(() => {
  authFetch.mockReset();
  useAppStore.setState({ userRole: UserRole.Accounting });
});

describe('MikroFaturaDetay — Ödeme bölümü', () => {
  it('istek kimlik kodlanarak BİR kez atılır; yanıt gelene dek «yükleniyor»', async () => {
    authFetch.mockImplementation((yol: string) => (yol.startsWith('/api/muhasebe/')
      ? new Promise(() => {})
      : Promise.resolve(yanit({ success: true, kalemler: [] }))));
    const r = ciz();
    expect(within(bolum()).getByText('Ödeme bilgisi yükleniyor…')).toBeTruthy();
    await screen.findByText(/stok satırı yok/);
    r.rerender(<MikroFaturaDetay fatura={{ ...fatura }} currentLanguage="tr" onClose={() => {}} />);
    expect(odemeCagrilari()).toEqual([`/api/muhasebe/fatura-odeme-ayrinti?fatura=${encodeURIComponent(fatura.id)}`]);
  });

  it('bulundu: rozet, ödenen / açık, kalem tablosu ve not; «Toplam» satırından SONRA', async () => {
    kur(() => yanit(bulundu()));
    ciz();
    expect(await within(bolum()).findByText('Kısmi')).toBeTruthy();
    expect(within(bolum()).getByText('Kısmi').className).toContain('bg-amber-100 text-amber-700');
    expect(satirMetni('Ödenen')).toBe('Ödenen₺750,00');
    expect(satirMetni('Açık kalan')).toBe('Açık kalan₺250,00');
    expect(within(bolum()).getByText('Bu faturayı kapatan kayıtlar')).toBeTruthy();
    expect(within(bolum()).getAllByRole('columnheader').map(h => h.textContent)).toEqual(['Tarih', 'Tür', 'Evrak', 'Açıklama', 'Tutar']);
    expect(hucreler()).toEqual([
      ['05.03.2026', 'Tahsilat/Tediye', 'T-7', 'Havale', '₺500,00'],
      ['09.03.2026', 'Satış Faturası', '8', '—', '₺150,00'],
      ['—', 'Alış Faturası', '—', '—', '₺75,00'],
      ['10.03.2026', 'Hareket', '—', '—', '₺25,00'],
    ]);
    expect(within(bolum()).getByText('Eşleştirme hesaptır: ödemeler en eski borçtan başlanarak düşülür.')).toBeTruthy();
    const toplam = screen.getByText('Toplam');
    expect(toplam.compareDocumentPosition(bolum()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('kalem yoksa tablo yerine «Bu faturaya düşen ödeme yok.»', async () => {
    kur(() => yanit(bulundu({ durum: 'odenmedi', acik: 1000, odenen: 0, kalemler: [] })));
    ciz();
    expect(await within(bolum()).findByText('Bu faturaya düşen ödeme yok.')).toBeTruthy();
    expect(within(bolum()).queryByRole('table')).toBeNull();
    expect(within(bolum()).getByText('Ödenmedi')).toBeTruthy();
  });

  it.each([
    ['bulundu: false', () => yanit({ success: true, bulundu: false })],
    ['HTTP hatası', () => yanit(bulundu(), false)],
    ['success: false', () => yanit(bulundu({ success: false }))],
    ['`bulundu` alanı olmayan 200 gövdesi', () => yanit(bulundu({ bulundu: undefined }))],
    ['kalemler dizi değil', () => yanit(bulundu({ kalemler: undefined }))],
    ['bilinmeyen durum', () => yanit(bulundu({ durum: undefined }))],
    ['gövde null', () => yanit(null)],
    ['gövde JSON değil', () => ({ ok: true, json: () => Promise.reject(new Error('JSON')) })],
  ] as const)('%s → «Ödeme durumu hesaplanamadı.», rozet / tutar / tablo yok', async (_ad, odeme) => {
    kur(odeme);
    ciz();
    expect(await within(bolum()).findByText('Ödeme durumu hesaplanamadı.')).toBeTruthy();
    expect(within(bolum()).queryByRole('table')).toBeNull();
    expect(within(bolum()).queryByText(/₺|Kısmi|Ödenmedi|Ödendi|Açık kalan/)).toBeNull();
  });

  it('istek reddedilirse hata yakalanır → «hesaplanamadı»', async () => {
    authFetch.mockImplementation((yol: string) => (yol.startsWith('/api/muhasebe/')
      ? Promise.reject(new Error('ağ'))
      : Promise.resolve(yanit({ success: true, kalemler: [] }))));
    ciz();
    expect(await within(bolum()).findByText('Ödeme durumu hesaplanamadı.')).toBeTruthy();
  });

  it.each([
    ['yetkisiz rol', UserRole.Sales, fatura],
    ['başlıksız fatura', UserRole.Accounting, { ...fatura, id: 'hareket|giden||12', baslikYok: true }],
    ['boş kimlik', UserRole.Accounting, { ...fatura, id: '' }],
  ] as const)('%s: bölüm YOK, istek YOK', async (_ad, rol, f) => {
    useAppStore.setState({ userRole: rol });
    kur(() => yanit(bulundu()));
    ciz(f);
    await screen.findByText(/stok satırı yok/);
    expect(screen.queryByTestId('odeme-bolumu')).toBeNull();
    expect(odemeCagrilari()).toEqual([]);
  });

  it('pencere başka faturayla yeniden çizilir: eski sonuç görünmez, geç gelen eski yanıt yenisini ezmez', async () => {
    const bekleyen: Array<(v: unknown) => void> = [];
    authFetch.mockImplementation((yol: string) => (yol.startsWith('/api/muhasebe/')
      ? new Promise(coz => { bekleyen.push(coz); })
      : Promise.resolve(yanit({ success: true, kalemler: [] }))));
    const r = ciz();
    r.rerender(<MikroFaturaDetay fatura={{ ...fatura, id: 'ikinci' }} currentLanguage="tr" onClose={() => {}} />);
    await waitFor(() => expect(bekleyen).toHaveLength(2));
    await act(async () => { bekleyen[1](yanit(bulundu({ odenen: 222, acik: 778, kalemler: [] }))); });
    await act(async () => { bekleyen[0](yanit(bulundu({ odenen: 111, acik: 889, kalemler: [] }))); });
    expect(satirMetni('Ödenen')).toBe('Ödenen₺222,00');
    expect(satirMetni('Açık kalan')).toBe('Açık kalan₺778,00');
  });

  it('fatura değişince yeni yanıt gelene dek eski faturanın tutarları basılmaz', async () => {
    kur(() => yanit(bulundu()));
    const r = ciz();
    await within(bolum()).findByText('Kısmi');
    authFetch.mockImplementation(() => new Promise(() => {}));
    r.rerender(<MikroFaturaDetay fatura={{ ...fatura, id: 'ikinci' }} currentLanguage="tr" onClose={() => {}} />);
    expect(within(bolum()).getByText('Ödeme bilgisi yükleniyor…')).toBeTruthy();
    expect(within(bolum()).queryByText(/₺|Kısmi/)).toBeNull();
  });

  it('İngilizce: başlıklar İngilizce; fatura dışı tür etiketi Türkçe KALIR', async () => {
    kur(() => yanit(bulundu()));
    ciz(fatura, 'en');
    expect(await within(bolum()).findByText('Partial')).toBeTruthy();
    expect(within(bolum()).getByText('Payment')).toBeTruthy();
    expect(within(bolum()).getByText('Payment status')).toBeTruthy();
    expect(within(bolum()).getByText('Records that close this invoice')).toBeTruthy();
    expect(within(bolum()).getAllByRole('columnheader').map(h => h.textContent)).toEqual(['Date', 'Type', 'Document', 'Description', 'Amount']);
    expect(hucreler().map(h => h[1])).toEqual(['Tahsilat/Tediye', 'Sales Invoice', 'Purchase Invoice', 'Hareket']);
    expect(satirMetni('Open amount')).toBe('Open amount₺250,00');
  });

  it.each((['tr', 'en'] as const).flatMap(dil => ([
    [dil, 'odendi', ORTAK[dil].odendi, 'bg-green-100 text-green-600'],
    [dil, 'kismi', ORTAK[dil].kismi, 'bg-amber-100 text-amber-700'],
    [dil, 'odenmedi', ACCOUNTING[dil].odenmedi_duz, 'bg-red-100 text-red-600'],
  ] as const)))('rozet %s / %s: Faturalar sekmesinin sözlüklerindeki metin ve renk', async (dil, durum, metin, renk) => {
    kur(() => yanit(bulundu({ durum, kalemler: [] })));
    ciz(fatura, dil);
    const rozet = await within(bolum()).findByText(metin, { selector: 'span.rounded-full' });
    expect(rozet.className).toContain(renk);
  });
});
