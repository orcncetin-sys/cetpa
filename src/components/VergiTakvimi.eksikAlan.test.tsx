/**
 * VergiTakvimi.eksikAlan.test.tsx — vergi türü olmayan takvim satırı, tahmini tutarı da yokken ekranı düşürmez; satır listede kalır
 * (şartname `.wf/SARTNAME-eksik-alan-cokmeleri.md` K4; kapsam tablosu #35). GERÇEK `VergiTakvimi` çizilir (düzenek: `VergiTakvimi.tamKayit.test.tsx`).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import VergiTakvimi from './VergiTakvimi';
import { ToastProvider } from './Toast';
import { koleksiyonAyarla, sifirla } from '../hooks/useArkaPlanIsi.testDuzenegi';

vi.mock('../lib/dbClient', async () => ({
  ...(await import('../hooks/useArkaPlanIsi.testDuzenegi')).dbClientSahtesi,
  getDocs: async () => ({ docs: [], size: 0, empty: true }),
  addDoc: vi.fn(async () => ({ id: 'yeni' })),
  updateDoc: vi.fn(async () => {}),
  serverTimestamp: () => 'TS',
}));

beforeEach(() => sifirla());

const SATIRLAR: Record<string, unknown>[] = [
  { vergiTuru: 'KDV Beyannamesi', sonTarih: '2099-02-26', donem: '2099/02', durum: 'Yapılacak', sorumlu: 'Mali Müşavir' },
  { sonTarih: '2099-03-26', donem: '2099/03', durum: 'Yapılacak', sorumlu: 'Mali Müşavir' },           // vergi türü yok
  { vergiTuru: 7, sonTarih: '2099-04-26', donem: '2099/04', durum: 'Yapılacak', sorumlu: 'Mali Müşavir' }, // vergi türü metin değil
];

describe('Vergi takvimi tutar hücresi: vergi türü olmayan satır (#35)', () => {
  it.each([0, 1, 2])('türsüz satır %i. sırada: takvim düşmez, tüm satırlar listede ve tutarı olmayan satırda «+ tutar» yazar', async konum => {
    const sirali = [SATIRLAR[0], SATIRLAR[2]];
    sirali.splice(konum, 0, SATIRLAR[1]);
    koleksiyonAyarla('vergiTakvimi', sirali.map((veri, i) => ({ id: `v${i + 1}`, veri })));
    render(<ToastProvider><VergiTakvimi currentLanguage="tr" isAuthenticated orders={[]} /></ToastProvider>);
    fireEvent.click(await screen.findByRole('button', { name: 'Tümü' }));
    await screen.findByText('KDV Beyannamesi');
    expect(document.querySelectorAll('div.rounded-xl.border-l-4')).toHaveLength(3);
    expect(screen.getAllByText('+ tutar')).toHaveLength(3);
  });

  it('türsüz satırda «+ tutar» düğmesi tutar girişini açar (tıklamada düşmez)', async () => {
    koleksiyonAyarla('vergiTakvimi', [{ id: 'v1', veri: SATIRLAR[1] }, { id: 'v2', veri: SATIRLAR[2] }]);
    render(<ToastProvider><VergiTakvimi currentLanguage="tr" isAuthenticated orders={[]} /></ToastProvider>);
    fireEvent.click(await screen.findByRole('button', { name: 'Tümü' }));
    const dugmeler = await screen.findAllByText('+ tutar');
    fireEvent.click(dugmeler[0]);
    expect(document.querySelectorAll('div.rounded-xl.border-l-4')).toHaveLength(2);
    expect(document.querySelector('input[type="number"], input[inputmode]')).not.toBeNull();
  });
});
