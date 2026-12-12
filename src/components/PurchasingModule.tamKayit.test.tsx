/**
 * PurchasingModule.tamKayit.test.tsx — KARAKTERİZASYON: satın alma siparişinin «Düzenle» penceresi, kalem listesi TAM olan siparişle bugünkü görünümü
 * (şartname `.wf/SARTNAME-eksik-alan-cokmeleri.md` §5, kapsam tablosu #30). Ürün kodu değişmeden yeşil.
 * GERÇEK `PurchasingModule` çizilir (düzenek: `PurchasingModule.rol.test.tsx`).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import PurchasingModule from './PurchasingModule';
import { useAppStore } from '../store/appStore';
import { UserRole } from '../types';
import { sifirla, koleksiyonAyarla } from '../hooks/useArkaPlanIsi.testDuzenegi';

vi.mock('../lib/dbClient', async () => ({
  ...(await import('../hooks/useArkaPlanIsi.testDuzenegi')).dbClientSahtesi,
  addDoc: vi.fn(), updateDoc: vi.fn(), setDoc: vi.fn(), deleteDoc: vi.fn(),
  serverTimestamp: vi.fn(() => 's'), incrementField: vi.fn((n: number) => n),
}));
vi.mock('./MikroPushButton', () => ({ default: () => null }));
beforeEach(() => sifirla());

const KALEMLER = [
  { id: 'u1', name: 'Örnek Vida', sku: 'VD-1', quantity: 10, costPrice: 5 },
  { id: 'u2', name: 'Örnek Bant', sku: 'BN-2', quantity: 3, costPrice: 20 },
];

describe('Satın alma siparişi düzenleme penceresi (#30) — bugünkü davranış', () => {
  it('kalemleri olan taslak sipariş: «Düzenle» pencereyi açar; «2 kalem seçildi» ve iki kalem satırı görünür', async () => {
    koleksiyonAyarla('purchaseOrders', [{ id: 'po1', veri: { status: 'Taslak', orderNumber: 'SAS-1', supplier: 'Örnek Tedarikçi', items: KALEMLER, totalAmount: 110, notes: '' } }]);
    useAppStore.setState({ userRole: UserRole.Admin });
    render(<PurchasingModule currentLanguage="tr" isAuthenticated userRole={UserRole.Admin} inventory={[]} orders={[]} />);
    await act(async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); });
    fireEvent.click(await screen.findByTitle('Düzenle'));
    expect(await screen.findByText('2 kalem seçildi')).toBeInTheDocument();
    expect(screen.getByText('Örnek Vida')).toBeInTheDocument();
    expect(screen.getByText('Örnek Bant')).toBeInTheDocument();
    expect(screen.getByText('VD-1')).toBeInTheDocument();
  });
});
