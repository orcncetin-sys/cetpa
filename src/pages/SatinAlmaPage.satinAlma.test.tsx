/**
 * SatinAlmaPage.satinAlma.test.tsx — sayfa bağlantısı (şartname onay C2 § 1.4 PM8 / SA1). GERÇEK `SatinAlmaPage` çizilir;
 * `PurchasingModule` sahtedir, aldığı prop'lar okunur. Veri uydurmadır.
 */
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, act } from '@testing-library/react';
import SatinAlmaPage from './SatinAlmaPage';
import { sifirla } from '../hooks/useArkaPlanIsi.testDuzenegi';

const modul = vi.hoisted(() => ({ prop: null as null | { siparisOkuyabilir?: boolean; isAuthenticated?: boolean } }));

vi.mock('../lib/dbClient', async () => ({
  ...(await import('../hooks/useArkaPlanIsi.testDuzenegi')).dbClientSahtesi,
  addDoc: vi.fn(), updateDoc: vi.fn(), deleteDoc: vi.fn(), serverTimestamp: () => 's',
}));
vi.mock('../components/PurchasingModule', () => ({
  default: (p: { siparisOkuyabilir?: boolean; isAuthenticated?: boolean }) => { modul.prop = p; return null; },
}));
vi.mock('../components/SatinAlmaAjaniPanel', () => ({ default: () => null }));

beforeEach(() => { sifirla(); modul.prop = null; Element.prototype.scrollTo = () => {}; });

const SUPPLIERS: never[] = [];
async function ciz(userRole: string | null, tamYetki: boolean, user: { uid: string } | null = { uid: 'u1' }) {
  const temel: Record<string, unknown> = {
    currentLanguage: 'tr', canAccess: () => true, hasFullAccess: () => tamYetki, user, userRole,
    orders: [], inventory: [], suppliers: SUPPLIERS, companyId: 'ornek-sirket', exchangeRates: null, fmtKpi: (v: number) => String(v),
    kpiCurrency: 'TRY', purchasingSubTab: 'pos', quickPOProduct: null,
    apPurchaseOrders: [{ id: 'po1', orderNumber: 'PO-0000ORNK', supplier: 'Örnek Tedarik', status: 'Taslak', totalAmount: 90_000 }],
  };
  const ozellikler = new Proxy(temel, { get: (t, k) => (k in t ? t[k as string] : () => {}) }) as unknown as React.ComponentProps<typeof SatinAlmaPage>;
  render(<React.Suspense fallback={null}><SatinAlmaPage {...ozellikler} /></React.Suspense>);
  await act(async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); });
  await vi.waitFor(() => expect(modul.prop).not.toBeNull());
}

describe('SatinAlmaPage', () => {
  it.each<[string | null, boolean]>([['Accounting', true], ['Logistics', true], ['Purchasing', true], ['Sales', false], [null, false]])(
    '%s: PurchasingModule siparisOkuyabilir=%s alır', async (rol, okur) => {
      await ciz(rol, false);
      expect(modul.prop?.siparisOkuyabilir).toBe(okur);
      expect(modul.prop?.isAuthenticated).toBe(false);
    });

  it('oturum yoksa siparisOkuyabilir false', async () => {
    await ciz('Admin', true, null);
    expect(modul.prop?.siparisOkuyabilir).toBe(false);
  });

  it('«Onay İş Akışı» bölümü ve eşik girdisi yok', async () => {
    await ciz('Admin', true);
    expect(screen.queryByText(/Onay İş Akışı/)).toBeNull();
    expect(screen.queryByText('Eşik:')).toBeNull();
  });
});
