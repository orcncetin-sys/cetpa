/**
 * LogisticsMap.eksikAlan.test.tsx — durumu olmayan konumlu sipariş haritayı düşürmez: açılır kutuda durum «—» yazılır
 * (şartname `.wf/SARTNAME-eksik-alan-cokmeleri.md` K1; kapsam tablosu #23). GERÇEK `LogisticsMap` çizilir; yalnız `react-leaflet` taşıyıcı sahte.
 */
import { describe, it, expect, vi } from 'vitest';
import { render } from '@testing-library/react';
import LogisticsMap from './LogisticsMap';
import { translations } from '../translations';
import type { Order } from '../types';

vi.mock('react-leaflet', () => ({
  MapContainer: ({ children }: { children?: unknown }) => <div>{children as never}</div>,
  TileLayer: () => null,
  Polyline: () => null,
  Marker: ({ children }: { children?: unknown }) => <section>{children as never}</section>,
  Popup: ({ children }: { children?: unknown }) => <div>{children as never}</div>,
}));

const siparis = (id: string, musteri: string, status?: unknown): Order => {
  const o: Record<string, unknown> = { id, customerName: musteri, shopifyOrderId: `SH-${id}`, location: { lat: 36.9, lng: 30.7 }, totalPrice: 100, lineItems: [] };
  if (status !== undefined) o.status = status;
  return o as unknown as Order;
};

describe('Harita açılır kutusu: durumu olmayan sipariş (#23)', () => {
  it('TEK durumsuz sipariş: harita düşmez, kutu «—» ile çizilir', () => {
    const { container } = render(<LogisticsMap orders={[siparis('o1', 'Örnek A')]} routeStops={[]} depot={{ lat: 36.9, lng: 30.7 }} currentT={translations.tr} />);
    const kutular = Array.from(container.querySelectorAll('section')).map(k => k.textContent ?? '');
    expect(kutular).toHaveLength(1);
    expect(kutular[0]).toContain(`${translations.tr.status}: —`);
  });
  it('durum null / nesne / sayı olan siparişler «—» (sayı: kendisi) yazar; durumlu komşu etkilenmez', () => {
    const { container } = render(
      <LogisticsMap orders={[siparis('o1', 'Örnek A', null), siparis('o2', 'Örnek B', {}), siparis('o3', 'Örnek C', 7), siparis('o4', 'Örnek D', 'Pending')]} routeStops={[]} depot={{ lat: 36.9, lng: 30.7 }} currentT={translations.tr} />,
    );
    const kutular = Array.from(container.querySelectorAll('section')).map(k => k.textContent ?? '');
    expect(kutular.map(k => k.split(`${translations.tr.status}: `)[1]?.slice(0, 8))).toEqual(['—', '—', '7', 'Bekliyor']);
  });
});
