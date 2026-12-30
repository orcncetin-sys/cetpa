/**
 * PurchasingModule.teslimAlindi.test.tsx — kalem listesi olmayan taslak sipariş «Teslim Alındı» yapılır: hata bildirimi çıkmaz
 * (şartname `.wf/SARTNAME-kucuk-duzeltmeler.md` K3 / D3). Stok ve `receivedApplied` sunucuda yazılır; ekran veri yazmaz
 * (sunucu tarafı: `src/server/onay.zincir.test.ts`).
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
// Durum geçişi ve stok girişi sunucu ucundadır.
const authFetch = vi.hoisted(() => vi.fn(async (_adres: string, _secenek?: { body?: string }) =>
  ({ status: 200, ok: true, json: async () => ({ success: true, status: 'Teslim Alındı' }) })));
vi.mock('../services/authFetch', () => ({ authFetch }));
beforeEach(() => { sifirla(); vi.clearAllMocks(); });
afterEach(() => vi.restoreAllMocks());

describe('Satın alma siparişi «Teslim Alındı»: kalem listesi olmayan taslak (D3)', () => {
  it.each<[string, Record<string, unknown>]>([['alan yok', {}], ['metin', { items: 'abc' }], ['nesne', { items: {} }]])(
    'kalem listesi %s: hata bildirimi çıkmaz, uç `stokSunucuda` ile çağrılır, ekran stok / bayrak yazmaz',
    async (_ad, ek) => {
      const hata = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      koleksiyonAyarla('purchaseOrders', [{ id: 'po1', veri: { status: 'Sipariş Edildi', onay: { talepId: 't1', durum: 'approved' }, orderNumber: 'SAS-1', supplier: 'Örnek Tedarikçi', totalAmount: 0, notes: '', ...ek } }]);
      useAppStore.setState({ userRole: UserRole.Admin });
      render(<PurchasingModule currentLanguage="tr" isAuthenticated userRole={UserRole.Admin} inventory={[]} orders={[]} />);
      await act(async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); });
      fireEvent.click(await screen.findByTitle('Teslim Alındı'));
      await waitFor(() => expect(authFetch).toHaveBeenCalledTimes(1));
      await act(async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); });
      expect(JSON.parse(String(authFetch.mock.calls[0][1]?.body))).toEqual({ durum: 'Teslim Alındı', stokSunucuda: true });
      expect(updateDoc).not.toHaveBeenCalled();
      expect(addDoc).not.toHaveBeenCalled();
      expect(incrementField).not.toHaveBeenCalled();
      expect(hata).not.toHaveBeenCalled();
    },
  );
});
