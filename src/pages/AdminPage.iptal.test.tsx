// @vitest-environment jsdom
/**
 * AdminPage.iptal.test.tsx — Yönetim genel bakışı: sipariş / müşteri adedi ve ciro iptalsiz; «Geciken ödeme» Pano uyarısıyla aynı
 * işlev ve eşik (şartname «iptal sipariş» IC2.2). GERÇEK `AdminPage`. Veri uydurmadır.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import type React from 'react';

vi.mock('../services/authFetch', () => ({ authFetch: vi.fn(async () => new Response('{}', { status: 404 })) }));
vi.mock('../firebase', () => ({
  db: {}, storage: {},
  auth: { currentUser: { uid: 'yonetici-1', getIdToken: async () => 'belirtec' }, onAuthStateChanged: () => () => {} },
}));
vi.mock('../lib/dbClient', async (asil) => {
  const a = await asil<typeof import('../lib/dbClient')>();
  return { ...a, onSnapshot: vi.fn(() => () => {}) };
});
vi.mock('../components/DocumentDesigner', () => ({ default: () => null }));
vi.mock('../components/SuperAdminPanel', () => ({ default: () => null }));

import AdminPage from './AdminPage';
import { oc } from '../i18n/ortak';
import { GECIKME_ESIK_GUN } from '../utils/pano/finansKpi';
import type { Order } from '../types';
import { MF_KAYNAGI } from '../lib/mfKaynagi';

type AdminProps = React.ComponentProps<typeof AdminPage>;
const bos = () => {};
beforeEach(() => { vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 503 }))); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const gunOnce = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString();
const siparis = (id: string, ek: Record<string, unknown>) =>
  ({ id, customerName: 'Örnek', totalPrice: 100, status: 'Delivered', paid: true, createdAt: gunOnce(1), ...ek }) as unknown as Order;

async function ciz(orders: Order[]) {
  const p = {
    adminTab: 'overview', setAdminTab: bos, isSuperAdmin: false, kpiCurrency: 'TRY', setKpiCurrency: bos,
    canAccess: () => true, hasFullAccess: () => true, currentLanguage: 'tr', currentT: {},
    orders, leads: [], inventory: [], exchangeRates: null, employees: [], inventoryMovements: [],
    userRole: 'Admin', user: { uid: 'yonetici-1', email: 'yonetici@ornek.test' }, isOwnerAdmin: false,
    auditLogs: [], companySettings: {}, setCompanySettings: bos, notifPrefs: {}, toggleNotifPref: bos,
    firestoreUsers: [], mikroSettings: {}, lucaSettings: {},
    setUserRole: bos, openConfirm: bos, toast: bos, logAuditAction: async () => {}, setActiveTab: bos,
  } as unknown as AdminProps;
  render(<AdminPage {...p} />);
  await act(async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); });
}
const yaninda = (etiket: string) => screen.getByText(etiket, { selector: 'span' }).nextElementSibling?.textContent?.trim();
const kart = (etiket: string) => screen.getByText(etiket, { selector: 'span' }).parentElement?.nextElementSibling?.textContent?.trim();

describe('AdminPage — iptal sipariş (IC2.2)', () => {
  it('adetler, ciro ve geciken ödeme iptalsiz', async () => {
    await ciz([
      siparis('a', {}),
      siparis('b', { paid: false, createdAt: gunOnce(GECIKME_ESIK_GUN + 5) }),        // geciken
      siparis('c', { paid: false, createdAt: gunOnce(GECIKME_ESIK_GUN - 5) }),        // vadesi içinde
      siparis('d', { status: 'Cancelled', paid: false, totalPrice: 90000, customerName: 'Vazgeçen', createdAt: gunOnce(90) }),
      siparis('e', { status: 'Cancelled', totalPrice: 90000, customerName: 'Vazgeçen' }),
    ]);
    expect(kart(oc('tr').toplam_siparis)).toBe('3');
    expect(kart(oc('tr').aktif_musteri)).toBe('1');
    expect(screen.getByText('₺300')).toBeInTheDocument();
    expect(yaninda(oc('tr').crm_satis)).toBe(`3 ${oc('tr').siparis}`);
    expect(yaninda('Geciken ödeme')).toBe('1');
  });
  it('kaynaksız notu iptal siparişi saymaz', async () => {
    const isaretli = { source: MF_KAYNAGI, mfKaynaksiz: true };
    await ciz([siparis('a', {}), siparis('mf1', isaretli), siparis('mf2', { ...isaretli, status: 'Cancelled' })]);
    expect(document.querySelector('[data-mf-kaynaksiz-notu="admin-ciro"]')?.textContent).toContain('· 1 kayıt');
  });
});
