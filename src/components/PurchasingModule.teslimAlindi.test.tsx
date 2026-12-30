/**
 * PurchasingModule.teslimAlindi.test.tsx — kalem listesi olmayan taslak sipariş «Teslim Alındı» yapılır: hata bildirimi çıkmaz,
 * `receivedApplied` yazılır, stok hareketi yazılmaz (şartname `.wf/SARTNAME-kucuk-duzeltmeler.md` K3 / D3).
 * GERÇEK `PurchasingModule` çizilir (düzenek: `PurchasingModule.eksikAlan.test.tsx`). Örnek veri uydurmadır.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act, waitFor } from '@testing-library/react';
import PurchasingModule from './PurchasingModule';
import { useAppStore } from '../store/appStore';
import { UserRole } from '../types';
import { sifirla, koleksiyonAyarla } from '../hooks/useArkaPlanIsi.testDuzenegi';
import { updateDoc, addDoc, incrementField } from '../lib/dbClient';

vi.mock('../lib/dbClient', async () => ({
  ...(await import('../hooks/useArkaPlanIsi.testDuzenegi')).dbClientSahtesi,
  addDoc: vi.fn(), updateDoc: vi.fn(), setDoc: vi.fn(), deleteDoc: vi.fn(),
  serverTimestamp: vi.fn(() => 's'), incrementField: vi.fn((n: number) => n),
}));
vi.mock('./MikroPushButton', () => ({ default: () => null }));
// Durum geçişi sunucu ucundadır; stok adımları uç başarılı dönünce koşar.
vi.mock('../services/authFetch', () => ({
  authFetch: async () => ({ status: 200, ok: true, json: async () => ({ success: true, status: 'Teslim Alındı' }) }),
}));
beforeEach(() => { sifirla(); vi.clearAllMocks(); });
afterEach(() => vi.restoreAllMocks());

describe('Satın alma siparişi «Teslim Alındı»: kalem listesi olmayan taslak (D3)', () => {
  it.each<[string, Record<string, unknown>]>([['alan yok', {}], ['metin', { items: 'abc' }], ['nesne', { items: {} }]])(
    'kalem listesi %s: hata bildirimi çıkmaz, receivedApplied yazılır, stok hareketi yazılmaz',
    async (_ad, ek) => {
      const hata = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      koleksiyonAyarla('purchaseOrders', [{ id: 'po1', veri: { status: 'Sipariş Edildi', onay: { talepId: 't1', durum: 'approved' }, orderNumber: 'SAS-1', supplier: 'Örnek Tedarikçi', totalAmount: 0, notes: '', ...ek } }]);
      useAppStore.setState({ userRole: UserRole.Admin });
      render(<PurchasingModule currentLanguage="tr" isAuthenticated userRole={UserRole.Admin} inventory={[]} orders={[]} />);
      await act(async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); });
      fireEvent.click(await screen.findByTitle('Teslim Alındı'));
      await waitFor(() => expect(updateDoc).toHaveBeenCalledTimes(1));
      expect(vi.mocked(updateDoc).mock.calls[0][1]).toEqual({ receivedApplied: true });
      expect(addDoc).not.toHaveBeenCalled();
      expect(incrementField).not.toHaveBeenCalled();
      expect(hata).not.toHaveBeenCalled();
    },
  );
});
