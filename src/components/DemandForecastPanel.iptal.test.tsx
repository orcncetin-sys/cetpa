/**
 * DemandForecastPanel.iptal.test.tsx — iptal sipariş talep tahminine GİRMEZ: modele giden istek gövdesi iptal siparişle değişmez
 * (şartname «iptal sipariş» IC2.4). Panel GERÇEKTEN çizilir. Veri uydurmadır.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react';
import DemandForecastPanel from './DemandForecastPanel';

const { veri } = vi.hoisted(() => ({ veri: {} as Record<string, Record<string, unknown>[]> }));

vi.mock('../lib/dbClient', () => ({
  collection: (_db: unknown, ad: string) => ({ ad }),
  query: (hedef: { ad: string }) => hedef,
  where: () => ({}),
  limit: () => ({}),
  Timestamp: { fromDate: (d: Date) => d },
  getDocs: (hedef: { ad: string }) => Promise.resolve({
    docs: (veri[hedef.ad] ?? []).map((v, i) => ({ id: String(i), data: () => v })),
  }),
}));
vi.mock('../firebase', () => ({ db: {}, storage: {}, auth: { currentUser: { getIdToken: () => Promise.resolve('sınama-jetonu') } } }));

afterEach(() => { cleanup(); vi.unstubAllGlobals(); for (const k of Object.keys(veri)) delete veri[k]; });

const siparis = (ek: Record<string, unknown> = {}) => ({
  customerName: 'Örnek', totalPrice: 1000, status: 'Delivered', syncedAt: '2026-06-15T09:00:00',
  lineItems: [{ title: 'Örnek Ürün', quantity: 3, price: 100 }], ...ek,
});
const IPTAL = siparis({ status: 'Cancelled', totalPrice: 90000, lineItems: [{ title: 'İptal Ürünü', quantity: 500, price: 100 }] });

async function calistir(orders: Record<string, unknown>[]) {
  veri.orders = orders;
  const istek = vi.fn((_u: unknown, _i?: RequestInit) => Promise.resolve(new Response('{"error":"dur"}', { status: 500 })));
  vi.stubGlobal('fetch', istek);
  render(<DemandForecastPanel currentLanguage="tr" />);
  fireEvent.click(screen.getByRole('button', { name: /Tahmin Oluştur/ }));
  await waitFor(() => expect(screen.getByText(/^(dur|Son 90 günde veri bulunamadı)/)).toBeInTheDocument());
  return istek;
}
const govde = (istek: Awaited<ReturnType<typeof calistir>>) => JSON.parse(String(istek.mock.calls[0][1]?.body)) as Record<string, unknown>;

describe('DemandForecastPanel — iptal sipariş', () => {
  it('istek gövdesi (adet, aylık ciro, ürünler) iptal siparişle DEĞİŞMEZ', async () => {
    const yalniz = govde(await calistir([siparis()]));
    cleanup(); vi.unstubAllGlobals();
    const iptalli = govde(await calistir([siparis(), IPTAL]));
    expect(iptalli).toEqual(yalniz);
    expect(iptalli.ordersCount).toBe(1);
  });
  it('yalnız iptal sipariş varsa «veri yok»: modele istek gitmez', async () => {
    const istek = await calistir([IPTAL]);
    expect(istek).not.toHaveBeenCalled();
    expect(screen.getByText(/Son 90 günde veri bulunamadı/)).toBeInTheDocument();
  });
});
