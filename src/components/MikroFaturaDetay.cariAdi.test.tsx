/**
 * MikroFaturaDetay.cariAdi.test.tsx — «Müşteri / Cari» satırında cari ADI (CA1–CA4, 2026-12-29).
 *
 * Stok hareketinden açılan faturada üretici adı bilmez: `musteri` alanına cari KODU (ya da «—») koyar. Pencere adı
 * küresel depodaki cari kayıtlarından çözer. Bileşen GERÇEKTEN çizilir; yalnız `authFetch` sahtedir. Veri uydurmadır.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, act } from '@testing-library/react';
import MikroFaturaDetay, { type MikroFaturaDetayVerisi } from './MikroFaturaDetay';
import { useDataStore } from '../store/dataStore';
import type { Lead } from '../types';

const authFetch = vi.fn();
vi.mock('../services/authFetch', () => ({ authFetch: (...a: unknown[]) => authFetch(...a) }));

const fatura: MikroFaturaDetayVerisi = {
  id: 'f1', faturaNo: '7', belgeNo: undefined, musteri: '120.01', cariKod: '120.01', tarih: '2026-09-03',
  tutar: 120, kdv: 20, matrah: 100, oran: 20, yon: 'giden',
};

/** Depodaki cari kaydı — yalnız ad ve Mikro kodu okunur; kod depoda sayı olarak da durabilir. */
const kayit = (name: string | undefined, mikroCariKod: unknown): Lead =>
  ({ id: `l-${String(mikroCariKod)}`, name, mikroCariKod }) as unknown as Lead;

const depoyaYaz = (...leads: Lead[]) => useDataStore.setState({ leads });

/** Üst bilgi satırının değeri (etiketin kardeşi). */
const deger = (etiket: string) => screen.getByText(etiket).nextElementSibling?.textContent;

async function ciz(parca: Partial<MikroFaturaDetayVerisi> = {}) {
  render(<MikroFaturaDetay fatura={{ ...fatura, ...parca }} currentLanguage="tr" onClose={() => {}} />);
  await screen.findByText(/Kalemler/);
  await act(async () => {});
}

beforeEach(() => {
  authFetch.mockReset();
  authFetch.mockResolvedValue({ ok: true, json: () => Promise.resolve({ success: true, kalemler: [] }) });
  useDataStore.setState({ leads: [] });
});
afterEach(() => { useDataStore.setState({ leads: [] }); });

describe('MikroFaturaDetay — cari adı', () => {
  it('üretici kodu vermişse satırda AD, «Cari kodu» satırında KOD yazar', async () => {
    depoyaYaz(kayit('Örnek Yapı A.Ş.', '120.01'));
    await ciz();
    expect(deger('Müşteri / Cari')).toBe('Örnek Yapı A.Ş.');
    expect(deger('Cari kodu')).toBe('120.01');
  });

  it.each([['—'], [''], ['   '], [' 120.01 ']])('üretici değeri ad değilse (%j) depodaki ad yazar', async (musteri) => {
    depoyaYaz(kayit('Örnek Yapı A.Ş.', '120.01'));
    await ciz({ musteri });
    expect(deger('Müşteri / Cari')).toBe('Örnek Yapı A.Ş.');
  });

  it('depoda o kodlu kayıt yoksa bugünkü değer (kod) kalır, ad uydurulmaz', async () => {
    depoyaYaz(kayit('Deneme İnşaat Ltd.', '120.99'));
    await ciz();
    expect(deger('Müşteri / Cari')).toBe('120.01');
    expect(deger('Cari kodu')).toBe('120.01');
  });

  it('üretici gerçek ad vermişse depodaki başka ad onu ezmez', async () => {
    depoyaYaz(kayit('Depodaki Başka Ad', '120.01'));
    await ciz({ musteri: 'Örnek Yapı A.Ş.' });
    expect(deger('Müşteri / Cari')).toBe('Örnek Yapı A.Ş.');
  });

  it('depodaki kodun çevresinde boşluk olsa da eşleşir', async () => {
    depoyaYaz(kayit('Örnek Yapı A.Ş.', '  120.01  '));
    await ciz();
    expect(deger('Müşteri / Cari')).toBe('Örnek Yapı A.Ş.');
  });

  it('depodaki kod sayı olarak saklanmışsa da eşleşir', async () => {
    depoyaYaz(kayit('Örnek Yapı A.Ş.', 12001));
    await ciz({ musteri: '12001', cariKod: '12001' });
    expect(deger('Müşteri / Cari')).toBe('Örnek Yapı A.Ş.');
  });

  it('faturadaki kodun çevresinde boşluk olsa da eşleşir', async () => {
    depoyaYaz(kayit('Örnek Yapı A.Ş.', '120.01'));
    await ciz({ musteri: '120.01', cariKod: ' 120.01 ' });
    expect(deger('Müşteri / Cari')).toBe('Örnek Yapı A.Ş.');
  });

  it('depodaki kaydın adı yoksa kod görünür', async () => {
    depoyaYaz(kayit(undefined, '120.01'));
    await ciz();
    expect(deger('Müşteri / Cari')).toBe('120.01');
  });

  it('cari kodu boşsa bugünkü değer kalır (kodsuz kayıt eşleşmez)', async () => {
    depoyaYaz(kayit('Kodsuz Kayıt', ''));
    await ciz({ musteri: '—', cariKod: '' });
    expect(deger('Müşteri / Cari')).toBe('—');
    expect(deger('Cari kodu')).toBe('—');
  });

  it('cari listesi pencere açıkken gelirse ad sonradan yerine oturur', async () => {
    await ciz();
    expect(deger('Müşteri / Cari')).toBe('120.01');
    act(() => { depoyaYaz(kayit('Örnek Yapı A.Ş.', '120.01')); });
    expect(deger('Müşteri / Cari')).toBe('Örnek Yapı A.Ş.');
  });
});
