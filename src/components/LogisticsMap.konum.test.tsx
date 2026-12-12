/**
 * LogisticsMap.konum.test.tsx — konumu eksik / sonlu olmayan sipariş için işaretçi çizilmez, konumsuz durak rota çizgisine girmez
 * (şartname `.wf/SARTNAME-kucuk-duzeltmeler.md` K2 / D2). GERÇEK `LogisticsMap` çizilir; `react-leaflet` işaretçi ve çizgi
 * niteliklerini yakalayan sahtedir. İkinci test GERÇEK `leaflet` ile sonlu olmayan koordinatın fırlatıldığını gösterir
 * (sahtenin saklayacağı sınıfın gerçek olduğunun kanıtı). Örnek veri uydurmadır.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render } from '@testing-library/react';
import L from 'leaflet';
import LogisticsMap from './LogisticsMap';
import { translations } from '../translations';
import type { Order, RouteStop } from '../types';

const yakalanan = vi.hoisted(() => ({ isaretciler: [] as unknown[], cizgiler: [] as unknown[] }));
vi.mock('react-leaflet', () => ({
  MapContainer: ({ children }: { children?: unknown }) => <div>{children as never}</div>,
  TileLayer: () => null,
  Polyline: ({ positions }: { positions: unknown }) => { yakalanan.cizgiler.push(positions); return null; },
  Marker: ({ position, children }: { position: unknown; children?: unknown }) => { yakalanan.isaretciler.push(position); return <section>{children as never}</section>; },
  Popup: ({ children }: { children?: unknown }) => <div>{children as never}</div>,
}));
beforeEach(() => { yakalanan.isaretciler.length = 0; yakalanan.cizgiler.length = 0; });

const siparis = (id: string, location: unknown): Order =>
  ({ id, customerName: `Örnek ${id}`, status: 'Pending', shopifyOrderId: `SH-${id}`, location, totalPrice: 100, lineItems: [] }) as unknown as Order;
const durak = (orderId: string, location: unknown, sequence: number): RouteStop =>
  ({ orderId, customerName: `Örnek ${orderId}`, address: '', location, status: 'Pending', estimatedMinutes: 10, sequence }) as unknown as RouteStop;
const depo = { lat: 36.9, lng: 30.7 };

describe('Harita: eksik / sonlu olmayan konum (D2)', () => {
  it('konumu boş nesne, enlemsiz, boylamsız, NaN ve metin olan sipariş için işaretçi çizilmez; tam kayıt çizilir', () => {
    const { container } = render(
      <LogisticsMap
        orders={[siparis('o1', {}), siparis('o2', { lat: 36.9 }), siparis('o3', { lng: 30.7 }), siparis('o4', { lat: NaN, lng: 30.7 }), siparis('o5', { lat: '36.9', lng: '30.7' }), siparis('o6', { lat: 36.95, lng: 30.71 })]}
        routeStops={[]} depot={depo} currentT={translations.tr}
      />,
    );
    expect(yakalanan.isaretciler).toEqual([[36.95, 30.71]]);
    expect(container.querySelectorAll('section')).toHaveLength(1);
  });
  it('konumsuz durak rota çizgisine girmez; konumlu duraklar sırayla kalır', () => {
    render(
      <LogisticsMap orders={[]} routeStops={[durak('o1', { lat: 36.91, lng: 30.71 }, 1), durak('o2', undefined, 2), durak('o3', {}, 3), durak('o4', { lat: 36.92, lng: 30.72 }, 4)]} depot={depo} currentT={translations.tr} />,
    );
    expect(yakalanan.cizgiler).toEqual([[[36.9, 30.7], [36.91, 30.71], [36.92, 30.72]]]);
  });
  it('yalnız konumsuz duraklar varsa çizgi çizilmez', () => {
    render(<LogisticsMap orders={[]} routeStops={[durak('o1', undefined, 1), durak('o2', {}, 2)]} depot={depo} currentT={translations.tr} />);
    expect(yakalanan.cizgiler).toEqual([]);
  });
  it('gerçek leaflet: işaretçi konumu [undefined, undefined] ve sonlu olmayan sayı fırlatır (kapı gerekli)', () => {
    expect(() => L.latLng([undefined, undefined] as unknown as [number, number])).toThrow();
    expect(() => L.latLng(NaN, 30.7)).toThrow();
  });
});
