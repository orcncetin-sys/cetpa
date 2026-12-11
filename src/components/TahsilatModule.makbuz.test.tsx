/**
 * TahsilatModule.makbuz.test.tsx — vazgeçilen ödemenin makbuzu sonraki ödemeye yapışmasın (onarım 4, O4-A2).
 * `openPaymentForm` makbuz adresini sıfırlamıyordu: A kaydı için yüklenen makbuzdan vazgeçilince B kaydının ödemesine yazılıyordu.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import TahsilatModule from './TahsilatModule';
import { authFetch } from '../services/authFetch';
import { addDoc } from '../lib/dbClient';
import { useAppStore } from '../store/appStore';
import { UserRole } from '../types';
import { sifirla, koleksiyonAyarla } from '../hooks/useArkaPlanIsi.testDuzenegi';

vi.mock('../lib/dbClient', async () => ({
  ...(await import('../hooks/useArkaPlanIsi.testDuzenegi')).dbClientSahtesi,
  addDoc: vi.fn(() => Promise.resolve({ id: 'odeme-1' })),
  updateDoc: vi.fn(() => Promise.resolve()),
  deleteDoc: vi.fn(() => Promise.resolve()),
  serverTimestamp: vi.fn(() => 'şimdi'),
}));
vi.mock('../services/authFetch', () => ({ authFetch: vi.fn() }));

const istek = vi.mocked(authFetch);
const yaz = vi.mocked(addDoc);
const bekle = async () => { await act(async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); }); };
const kayit = (belgeNo: string) => ({
  musteriAdi: 'Şahin Yapı', belgeTipi: 'Fatura', belgeNo, toplamTutar: 1000, tahsilEdilen: 0,
  vadeTarihi: '2026-12-31', faturaTarihi: '2026-10-01', durum: 'Bekliyor', notlar: '', faizOrani: 0, currency: 'TRY',
});

beforeEach(() => {
  sifirla();
  istek.mockReset();
  istek.mockImplementation(() => Promise.resolve(new Response(JSON.stringify({ success: true, url: '/api/files/makbuz-a.png' }), { status: 200 })));
  yaz.mockClear();
  useAppStore.setState({ userRole: UserRole.Admin });
});

describe('TahsilatModule — makbuz durumu her pencere açılışında temizlenir', () => {
  it('makbuz yükle → vazgeç → başka kayıt için aç → kaydet: yazılan kayıtta makbuz adresi boş', async () => {
    koleksiyonAyarla('tahsilatKayitlari', [{ id: 'k1', veri: kayit('F-1') }, { id: 'k2', veri: kayit('F-2') }]);
    const { container } = render(<TahsilatModule currentLanguage="tr" isAuthenticated />);
    await bekle();
    const dugmeler = screen.getAllByTitle('Tahsilat Ekle');
    expect(dugmeler.length).toBeGreaterThanOrEqual(2);

    // 1. kayıt: makbuz yükle, sonra vazgeç.
    fireEvent.click(dugmeler[0]);
    await bekle();
    const dosya = container.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(dosya, { target: { files: [new File(['x'], 'makbuz.png', { type: 'image/png' })] } });
    await bekle();
    expect(screen.getByText(/Makbuz yüklendi/)).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole('button', { name: /İptal/ }).at(-1)!);
    await bekle();

    // 2. kayıt: makbuz seçmeden ödeme kaydet.
    fireEvent.click(screen.getAllByTitle('Tahsilat Ekle')[1]);
    await bekle();
    expect(screen.queryByText(/Makbuz yüklendi/)).toBeNull();
    const tutar = container.querySelector('input[type="number"][step="0.01"]') as HTMLInputElement;
    fireEvent.change(tutar, { target: { value: '100' } });
    fireEvent.click(screen.getByRole('button', { name: /Ödeme Kaydet/ }));
    await bekle();
    expect(yaz).toHaveBeenCalledTimes(1);
    expect(yaz.mock.calls[0][1]).toMatchObject({ kaydiId: 'k2', makbuzUrl: '' });
  });
});
