/**
 * PurchasingModule.eksikAlan.test.tsx — kalem listesi olmayan taslak siparişin «Düzenle» penceresi açılır; «Onaya Gönder» «kalem yok» kapısında kalır
 * (şartname `.wf/SARTNAME-eksik-alan-cokmeleri.md` K3; kapsam tablosu #30). GERÇEK `PurchasingModule` çizilir (düzenek: `PurchasingModule.tamKayit.test.tsx`).
 * Örnek veri uydurmadır.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import PurchasingModule from './PurchasingModule';
import { useAppStore } from '../store/appStore';
import { UserRole } from '../types';
import { sifirla, koleksiyonAyarla } from '../hooks/useArkaPlanIsi.testDuzenegi';
import { updateDoc } from '../lib/dbClient';

vi.mock('../lib/dbClient', async () => ({
  ...(await import('../hooks/useArkaPlanIsi.testDuzenegi')).dbClientSahtesi,
  addDoc: vi.fn(), updateDoc: vi.fn(), setDoc: vi.fn(), deleteDoc: vi.fn(),
  serverTimestamp: vi.fn(() => 's'), incrementField: vi.fn((n: number) => n),
}));
vi.mock('./MikroPushButton', () => ({ default: () => null }));
const istek = vi.hoisted(() => vi.fn());
vi.mock('../services/authFetch', () => ({ authFetch: istek }));
beforeEach(() => sifirla());

describe('Satın alma siparişi düzenleme penceresi: kalem listesi olmayan taslak (#30)', () => {
  it('«Düzenle» pencereyi açar («0 kalem seçildi»); «Onaya Gönder» kalem kapısında durur, kayıt yazılmaz', async () => {
    koleksiyonAyarla('purchaseOrders', [{ id: 'po1', veri: { status: 'Taslak', orderNumber: 'SAS-1', supplier: 'Örnek Tedarikçi', totalAmount: 0, notes: '' } }]);
    useAppStore.setState({ userRole: UserRole.Admin });
    render(<PurchasingModule currentLanguage="tr" isAuthenticated userRole={UserRole.Admin} inventory={[]} orders={[]} />);
    await act(async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); });
    fireEvent.click(await screen.findByTitle('Düzenle'));
    expect(await screen.findByText('0 kalem seçildi')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Onaya Gönder' }));
    expect(await screen.findByText('Lütfen en az bir ürün seçin.')).toBeInTheDocument();
    expect(updateDoc).not.toHaveBeenCalled();
    expect(istek).not.toHaveBeenCalled();
  });
  it.each<[string, unknown]>([['metin', 'abc'], ['nesne', {}]])('kalem listesi dizi değilse (%s) pencere yine açılır ve «0 kalem seçildi» der; kayıt yazılmaz', async (_ad, items) => {
    koleksiyonAyarla('purchaseOrders', [{ id: 'po1', veri: { status: 'Taslak', orderNumber: 'SAS-1', supplier: 'Örnek Tedarikçi', totalAmount: 0, notes: '', items } }]);
    useAppStore.setState({ userRole: UserRole.Admin });
    render(<PurchasingModule currentLanguage="tr" isAuthenticated userRole={UserRole.Admin} inventory={[]} orders={[]} />);
    await act(async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); });
    fireEvent.click(await screen.findByTitle('Düzenle'));
    expect(await screen.findByText('0 kalem seçildi')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Onaya Gönder' }));
    expect(await screen.findByText('Lütfen en az bir ürün seçin.')).toBeInTheDocument();
    expect(updateDoc).not.toHaveBeenCalled();
    expect(istek).not.toHaveBeenCalled();
  });
});
