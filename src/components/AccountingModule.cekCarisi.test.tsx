/**
 * AccountingModule.cekCarisi.test.tsx — çek formunda cari listeden seçilir, GERÇEK `AccountingModule` ile
 * (şartname `.wf/SARTNAME-cek-cari-secimi.md` CC1–CC5). Örnek veri uydurmadır.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, render, screen, fireEvent, within } from '@testing-library/react';
import AccountingModule from './AccountingModule';
import { koleksiyonAyarla, sifirla } from '../hooks/useArkaPlanIsi.testDuzenegi';
import { addDoc, updateDoc } from '../lib/dbClient';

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
const TEMEL = { checkNo: 'ORN-1', bankName: 'Örnek Banka', amount: 100, dueDate: '2026-03-05', drawer: 'Örnek Borçlu', type: 'Alınan', status: 'Aktif' };

beforeEach(() => { sifirla(); vi.mocked(addDoc).mockClear(); vi.mocked(updateDoc).mockClear(); });

async function ciz(cekler: Kayit[] = []) {
  koleksiyonAyarla('leads', [
    { id: 'l1', veri: { name: 'Örnek Müşteri', mikroCariKod: 'ORN.M1' } },
    { id: 'l2', veri: { name: 'Örnek Mikro Tedarikçi', type: 'Supplier', mikroCariKod: 'ORN.T1' } },
  ]);
  koleksiyonAyarla('suppliers', [{ id: 's1', veri: { name: 'Elle Girilen Tedarikçi' } }]);
  koleksiyonAyarla('checks', cekler.map((veri, i) => ({ id: `k${i + 1}`, veri })));
  render(<AccountingModule orders={[]} currentLanguage="tr" isAuthenticated userRole="Admin" initialTab="cekler" />);
  await act(async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); });
  await screen.findAllByRole('table');
}
const satirlar = () => Array.from(document.querySelectorAll('tbody tr')).filter(tr => tr.querySelectorAll('td').length > 1);
const duzenle = () => fireEvent.click(within(satirlar()[0].querySelectorAll('td')[7] as HTMLElement).getAllByRole('button')[1]);
const alan = (etiket: string) => screen.getByLabelText(etiket) as HTMLInputElement;
const yaz = (etiket: string, deger: string) => fireEvent.change(alan(etiket), { target: { value: deger } });
function sec(etiket: string, ad: string) {
  fireEvent.focus(alan(etiket));
  yaz(etiket, ad);
  fireEvent.mouseDown(screen.getByRole('option', { name: new RegExp(ad) }));
}
const temizle = () => fireEvent.click(screen.getByRole('button', { name: 'Temizle' }));
async function kaydet() {
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Kaydet' })); });
}
const govde = (sahte: typeof addDoc | typeof updateDoc) => vi.mocked(sahte).mock.calls[0][1] as unknown as Kayit;
function yeniKayit() {
  fireEvent.click(screen.getByRole('button', { name: 'Ekle' }));
  fireEvent.change(screen.getByPlaceholderText('ÇEK-001'), { target: { value: 'ORN-9' } });
  fireEvent.change(document.querySelector('input[type="number"]') as HTMLInputElement, { target: { value: '50' } });
}

describe('çek formunda cari seçimi', () => {
  it('üç kaynak da seçilebilir: müşteri, type=Supplier lead, elle girilen tedarikçi', async () => {
    await ciz();
    yeniKayit();
    fireEvent.focus(alan('Kimden Alındı'));
    for (const ad of ['Örnek Müşteri', 'Örnek Mikro Tedarikçi', 'Elle Girilen Tedarikçi']) {
      expect(screen.getByRole('option', { name: new RegExp(ad) })).toBeInTheDocument();
    }
  });

  it('seçim ad ve cari kodunu yazar (iki alanda da)', async () => {
    await ciz();
    yeniKayit();
    yaz('Durum', 'Ciro Edildi');
    sec('Kimden Alındı', 'Örnek Müşteri');
    sec('Ciro Edilen', 'Örnek Mikro Tedarikçi');
    await kaydet();
    expect(govde(addDoc)).toMatchObject({
      alinanKisi: 'Örnek Müşteri', alinanKisiCariKod: 'ORN.M1',
      ciroEdilen: 'Örnek Mikro Tedarikçi', ciroEdilenCariKod: 'ORN.T1',
    });
  });

  it('serbest metin kaydedilmez', async () => {
    await ciz();
    yeniKayit();
    fireEvent.focus(alan('Kimden Alındı'));
    yaz('Kimden Alındı', 'Listede Olmayan');
    fireEvent.blur(alan('Kimden Alındı'));
    await kaydet();
    expect(govde(addDoc)).not.toHaveProperty('alinanKisi');
    expect(govde(addDoc)).not.toHaveProperty('alinanKisiCariKod');
  });

  const BAGLI = {
    ...TEMEL, status: 'Ciro Edildi', alinanKisi: 'Örnek Müşteri', alinanKisiCariKod: 'ORN.M1',
    ciroEdilen: 'Örnek Mikro Tedarikçi', ciroEdilenCariKod: 'ORN.T1',
  };

  it('kodlu cariden kodsuza geçince eski kod `null`', async () => {
    await ciz([BAGLI]);
    duzenle();
    sec('Ciro Edilen', 'Elle Girilen Tedarikçi');
    await kaydet();
    expect(govde(updateDoc)).toMatchObject({ ciroEdilen: 'Elle Girilen Tedarikçi', ciroEdilenCariKod: null, alinanKisiCariKod: 'ORN.M1' });
  });

  it('«Temizle» ad ile kodu `null` yazar', async () => {
    await ciz([{ ...BAGLI, status: 'Aktif' }]);
    duzenle();
    temizle();
    await kaydet();
    expect(govde(updateDoc)).toMatchObject({ alinanKisi: null, alinanKisiCariKod: null });
  });

  it('eski serbest ad dokunulmadan korunur ve not görünür', async () => {
    await ciz([{ ...TEMEL, alinanKisi: 'Eski Serbest Ad' }]);
    duzenle();
    expect(alan('Kimden Alındı').value).toBe('Eski Serbest Ad');
    expect(screen.getByText('Mikro cari koduna bağlı değil.')).toBeInTheDocument();
    await kaydet();
    expect(govde(updateDoc)).toMatchObject({ alinanKisi: 'Eski Serbest Ad', alinanKisiCariKod: null });
  });

  it('durum «Ciro Edildi»den çıkınca ciro kodu da `null`; keşideci serbest metin kalır', async () => {
    await ciz([BAGLI]);
    duzenle();
    expect(screen.getByPlaceholderText('Lehtar / Borçlu adı')).not.toHaveAttribute('role', 'combobox');
    fireEvent.change(screen.getByPlaceholderText('Lehtar / Borçlu adı'), { target: { value: 'Serbest Keşideci' } });
    yaz('Durum', 'Tahsil Edildi');
    await kaydet();
    expect(govde(updateDoc)).toMatchObject({ drawer: 'Serbest Keşideci', ciroEdilen: null, ciroEdilenCariKod: null });
  });
});
