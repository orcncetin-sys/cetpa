/**
 * AccountingModule.cekler.test.tsx — Çek / senet kaydı GERÇEK `AccountingModule` ile (şartname
 * `.wf/SARTNAME-cekler-senet-ve-ciro.md` CK7, CK8, CK10, CK12): `addDoc` / `updateDoc` gövdesi, numara iletisi, «Ekle», arama.
 * Düzenek: `AccountingModule.tamKayit.test.tsx`. Örnek veri uydurmadır.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, render, screen, fireEvent, within, waitFor } from '@testing-library/react';
import AccountingModule from './AccountingModule';
import GlobalConfirm from './GlobalConfirm';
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

async function ciz(veriler: Kayit[] = []) {
  koleksiyonAyarla('checks', veriler.map((veri, i) => ({ id: `k${i + 1}`, veri })));
  render(<AccountingModule orders={[]} currentLanguage="tr" isAuthenticated userRole="Admin" initialTab="cekler" />);
  await act(async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); });
  await screen.findAllByRole('table');
}
const satirlar = () => Array.from(document.querySelectorAll('tbody tr')).filter(tr => tr.querySelectorAll('td').length > 1);
const duzenle = (dugme: number) => fireEvent.click(within(satirlar()[0].querySelectorAll('td')[7] as HTMLElement).getAllByRole('button')[dugme]);
const ekle = () => fireEvent.click(screen.getByRole('button', { name: 'Ekle' }));
const yaz = (etiket: string, deger: string) => fireEvent.change(screen.getByLabelText(etiket), { target: { value: deger } });
/** Cari alanı serbest metin almaz: yazılır ve listeden seçilir. */
function cariSec(etiket: string, ad: string) {
  yaz(etiket, ad);
  fireEvent.mouseDown(screen.getByRole('option', { name: new RegExp(ad) }));
}
async function kaydet() {
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Kaydet' })); });
}
const numaraYaz = (v: string) => fireEvent.change(screen.getByPlaceholderText('ÇEK-001'), { target: { value: v } });
const tutarYaz = (v: string) => fireEvent.change(document.querySelector('input[type="number"]') as HTMLInputElement, { target: { value: v } });
const govde = (sahte: typeof addDoc | typeof updateDoc) => vi.mocked(sahte).mock.calls[0][1] as unknown as Kayit;

describe('kayıt gövdesi', () => {
  it('numara boşken yeni ileti; kayıt yok', async () => {
    await ciz();
    ekle(); tutarYaz('50');
    await kaydet();
    expect(screen.getByText('Çek / senet numarası gerekli.')).toBeInTheDocument();
    expect(addDoc).not.toHaveBeenCalled();
  });

  it('yeni kayıt: boş yeni alan ve gizlenen ciro girdisi gövdede YOK; belge türü var', async () => {
    koleksiyonAyarla('suppliers', [{ id: 's1', veri: { name: 'Örnek Satıcı' } }]);
    await ciz();
    ekle(); numaraYaz('ORN-9'); tutarYaz('50');
    yaz('Vade Tarihi', '2026-04-01');
    yaz('Durum', 'Ciro Edildi'); cariSec('Ciro Edilen', 'Örnek Satıcı'); yaz('Ciro Tarihi', '2026-02-09'); yaz('Durum', 'Aktif');
    await kaydet();
    expect(govde(addDoc)).toStrictEqual({
      checkNo: 'ORN-9', bankName: '', amount: 50, dueDate: '2026-04-01', drawer: '', belgeTuru: 'cek', type: 'Alınan', status: 'Aktif',
      createdAt: 'şimdi',
    });
    expect(updateDoc).not.toHaveBeenCalled();
  });

  it.each([['göz', 0], ['kalem', 1]])('%s ile açıp değiştirmeden kaydet: bütün alanlar korunur', async (_ad, dugme) => {
    const dolu = { ...TEMEL, belgeTuru: 'senet', status: 'Ciro Edildi', alinanKisi: 'Örnek Veren', not: 'Örnek not', ciroEdilen: 'Örnek Satıcı', ciroTarihi: '2026-02-09' };
    await ciz([dolu]);
    duzenle(dugme as number);
    await kaydet();
    expect(govde(updateDoc)).toStrictEqual({ ...dolu, alinanKisiCariKod: null, ciroEdilenCariKod: null, updatedAt: 'şimdi' });
    expect(addDoc).not.toHaveBeenCalled();
  });

  it('eski kayıt değiştirilmeden: belgeTuru «cek», boş yeni alanlar açık null', async () => {
    await ciz([TEMEL]);
    duzenle(1);
    await kaydet();
    expect(govde(updateDoc)).toStrictEqual({
      ...TEMEL, belgeTuru: 'cek', alinanKisi: null, not: null, ciroEdilen: null, ciroTarihi: null,
      alinanKisiCariKod: null, ciroEdilenCariKod: null, updatedAt: 'şimdi',
    });
  });

  it('bilinmeyen tür ve durum: gövdede type / status / ciro alanı yok', async () => {
    await ciz([{ ...TEMEL, type: 'Teminat', status: 'Yolda' }]);
    duzenle(1);
    await kaydet();
    const g = govde(updateDoc);
    for (const alan of ['type', 'status', 'ciroEdilen', 'ciroTarihi']) expect(g).not.toHaveProperty(alan);
  });

  it('tutarı olmayan kayıt: tutar iletisiyle durur', async () => {
    await ciz([{ ...TEMEL, amount: undefined }]);
    duzenle(1);
    await kaydet();
    expect(screen.getByText('Çek tutarı sıfırdan büyük olmalı')).toBeInTheDocument();
    expect(updateDoc).not.toHaveBeenCalled();
  });

  it('düzenle → kapat → «Ekle» → kaydet: yeni kayıt açılır, eskisinin üstüne yazılmaz', async () => {
    await ciz([TEMEL]);
    duzenle(1);
    fireEvent.click(screen.getByRole('button', { name: 'İptal' }));
    await waitFor(() => expect(screen.queryByLabelText('Not')).toBeNull());
    ekle(); numaraYaz('ORN-2'); tutarYaz('75');
    await kaydet();
    expect(updateDoc).not.toHaveBeenCalled();
    expect(govde(addDoc).checkNo).toBe('ORN-2');
  });
});

describe('bildirim metinleri', () => {
  it('yeni kayıt ve güncelleme bildirimi çek / senet der («hesap» demez)', async () => {
    await ciz([TEMEL]);
    ekle(); numaraYaz('ORN-9'); tutarYaz('50');
    await kaydet();
    expect(await screen.findByText('Çek / senet kaydedildi.')).toBeInTheDocument();
    duzenle(1);
    await kaydet();
    expect(await screen.findByText('Çek / senet güncellendi.')).toBeInTheDocument();
    expect(screen.queryByText(/Hesap (eklendi|güncellendi)/)).toBeNull();
  });
});

describe('silme metinleri', () => {
  it('onay başlığı ve bildirim çek / senet der', async () => {
    await ciz([TEMEL]);
    render(<GlobalConfirm />);
    duzenle(2);
    expect(await screen.findByText('Çek / senet kaydını sil')).toBeInTheDocument();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Sil' })); });
    expect(await screen.findByText('Çek / senet silindi.')).toBeInTheDocument();
  });
});

describe('arama', () => {
  it('«Kimden» ve ciro edilen alanlarından da bulur; null / eksik alan düşürmez', async () => {
    await ciz([
      { ...TEMEL, checkNo: 'ORN-1', alinanKisi: 'Deneme Veren' },
      { ...TEMEL, checkNo: 'ORN-2', status: 'Ciro Edildi', ciroEdilen: 'Deneme Satan' },
      { ...TEMEL, checkNo: 'ORN-3', alinanKisi: null, ciroEdilen: null },
    ]);
    const numaralar = () => satirlar().map(tr => tr.querySelector('td')?.textContent);
    const ara = (v: string) => fireEvent.change(screen.getByPlaceholderText('Çek No...'), { target: { value: v } });
    ara('VEREN');
    expect(numaralar()).toEqual(['ORN-1']);
    ara('satan');
    expect(numaralar()).toEqual(['ORN-2']);
  });
});
