/**
 * VergiTakvimi.donem.test.tsx: ekranda dönem etiketi ve KDV önerisi bir önceki aydan gelir (onarım turu 3, O3-3).
 * Kayıtlı `donem` alanı değişmez; yeni üretilen satırların `donem` alanı da bu turda değişmez.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import VergiTakvimi, { generateDeadlines } from './VergiTakvimi';
import { ToastProvider } from './Toast';
import { sifirla, koleksiyonAyarla } from '../hooks/useArkaPlanIsi.testDuzenegi';

vi.mock('../lib/dbClient', async () => ({
  ...(await import('../hooks/useArkaPlanIsi.testDuzenegi')).dbClientSahtesi,
  getDocs: async () => ({ docs: [], size: 0, empty: true }),
  addDoc: vi.fn(),
  updateDoc: vi.fn(),
  serverTimestamp: () => 'TS',
}));

const siparis = (tarih: string, toplam: number) => ({ totalPrice: toplam, kdvOran: 20, createdAt: tarih });
const SIPARISLER = [siparis('2026-11-10T09:00:00', 1000), siparis('2026-12-05T09:00:00', 5000)];

const satirlar = (liste: Record<string, unknown>[]) => koleksiyonAyarla('vergiTakvimi', liste.map((veri, i) => ({ id: `v${i}`, veri })));

describe('VergiTakvimi · dönem etiketi ve KDV önerisi', () => {
  beforeEach(() => { sifirla(); });

  const ac = () => render(<ToastProvider><VergiTakvimi currentLanguage="tr" isAuthenticated={false} orders={SIPARISLER} /></ToastProvider>);

  it('son tarihi 2026-12-26 olan KDV satırı: etiket 2026/11, öneri Kasım siparişinden (Aralık siparişi girmez)', async () => {
    satirlar([{ vergiTuru: 'KDV Beyannamesi', sonTarih: '2026-12-26', donem: '2026/12', durum: 'Yapılacak', sorumlu: 'Mali Müşavir' }]);
    ac();
    // Varsayılan süzgeç geçmiş son tarihli satırı göstermez: satır bugünden bağımsız görünsün diye ÖNCE «Tümü» seçilir
    // (27.12.2026: süzgeçten önce satırı bekleyen satır, son tarih geçince testi düşürdü).
    (await screen.findByRole('button', { name: /Tümü/ })).click();
    expect(await screen.findByText(/Dönem:?\s*2026\/11/)).toBeInTheDocument();
    expect(screen.queryByText(/2026\/12/)).toBeNull();
    // Kasım: 1000 × %20 = 200 (Aralık: 5000 × %20 = 1.000 olurdu)
    expect(screen.getByText(/≈/).textContent).toMatch(/200/);
    expect(screen.getByText(/≈/).textContent).not.toMatch(/1\.000/);
  });

  it('son tarihi 2027-01-26 olan KDV satırı: etiket 2026/12; Geçici Vergi etiketi aynen', async () => {
    satirlar([
      { vergiTuru: 'KDV Beyannamesi', sonTarih: '2027-01-26', donem: '2027/01', durum: 'Yapılacak', sorumlu: 'Mali Müşavir' },
      { vergiTuru: 'Geçici Vergi', sonTarih: '2026-12-17', donem: '2026 Q', durum: 'Yapılacak', sorumlu: 'Mali Müşavir' },
    ]);
    ac();
    (await screen.findByRole('button', { name: /Tümü/ })).click();
    expect(await screen.findByText(/2026\/12/)).toBeInTheDocument();
    expect(screen.getByText(/2026 Q/)).toBeInTheDocument();
    expect(screen.queryByText(/2027\/01/)).toBeNull();
  });

  it('siparişi olmayan iade faturası öneriye Mikro faturalarından girer (31.12.2026)', async () => {
    satirlar([{ vergiTuru: 'KDV Beyannamesi', sonTarih: '2026-12-26', donem: '2026/12', durum: 'Yapılacak', sorumlu: 'Mali Müşavir' }]);
    koleksiyonAyarla('mikroFaturalar', [{ id: 'f1', veri: { cha_tip: '0', cha_normal_Iade: '1', cha_evrakno_seri: '', cha_evrakno_sira: 7, cha_tarihi: '2026-11-20', cha_meblag: 500, cha_kod: 'ORNEK' } }]);
    ac();
    (await screen.findByRole('button', { name: /Tümü/ })).click();
    // Kasım: (1000 + 500) × %20 = 300.
    expect((await screen.findByText(/≈/)).textContent).toMatch(/300/);
  });

  it('yalnız Kasım siparişi varken son tarihi 2026-12-26 olan KDV satırı: öneri görünür ve düzenleme taslağı Kasım önerisiyle dolar', async () => {
    satirlar([{ vergiTuru: 'KDV Beyannamesi', sonTarih: '2026-12-26', donem: '2026/12', durum: 'Yapılacak', sorumlu: 'Mali Müşavir' }]);
    render(<ToastProvider><VergiTakvimi currentLanguage="tr" isAuthenticated orders={[siparis('2026-11-10T09:00:00', 1000)]} /></ToastProvider>);
    (await screen.findByRole('button', { name: /Tümü/ })).click();
    // Kayıtlı `donem` (2026/12) için sipariş yok: öneri yalnız beyan dönemi (Kasım) sorulursa çıkar.
    const oneri = await screen.findByText(/≈/);
    expect(oneri.textContent).toMatch(/200/);
    fireEvent.click(oneri.closest('button') as HTMLElement);
    expect((await screen.findByPlaceholderText('0') as HTMLInputElement).value).toBe('200');
  });

  it('üretim kaydı DEĞİŞMEDİ: generateDeadlines hâlâ ödeme ayını `donem` yazar (veri iki biçimli olmasın)', () => {
    const kdv = generateDeadlines(2026).find(s => s.vergiTuru === 'KDV Beyannamesi' && s.sonTarih === '2026-12-26');
    expect(kdv?.donem).toBe('2026/12');
  });
});
