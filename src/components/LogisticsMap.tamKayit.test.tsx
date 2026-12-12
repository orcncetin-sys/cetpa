/**
 * LogisticsMap.tamKayit.test.tsx — KARAKTERİZASYON: haritadaki sipariş açılır kutusunun durum satırı TAM kayıtla bugünkü görünümü
 * (şartname `.wf/SARTNAME-eksik-alan-cokmeleri.md` §5, kapsam tablosu #23). Ürün kodu değişmeden yeşil.
 * Harita kütüphanesi jsdom'da çizilmediği için `react-leaflet` taşıyıcı sahteyle değiştirilir; GERÇEK `LogisticsMap` çizilir.
 */
import { describe, it, expect, vi } from 'vitest';
import { render } from '@testing-library/react';
import LogisticsMap from './LogisticsMap';
import { translations } from '../translations';
import type { Order, RouteStop } from '../types';

vi.mock('react-leaflet', () => ({
  MapContainer: ({ children }: { children?: unknown }) => <div>{children as never}</div>,
  TileLayer: () => null,
  Polyline: () => null,
  Marker: ({ children }: { children?: unknown }) => <section>{children as never}</section>,
  Popup: ({ children }: { children?: unknown }) => <div>{children as never}</div>,
}));

const siparis = (id: string, status: string, musteri: string, lat: number): Order =>
  ({ id, customerName: musteri, status, shopifyOrderId: `SH-${id}`, location: { lat, lng: 30.7 }, totalPrice: 100, lineItems: [] }) as unknown as Order;

describe('Harita açılır kutusu durum satırı (#23) — bugünkü davranış', () => {
  it('bilinen durum çeviriyle, bilinmeyen durum olduğu gibi yazılır; konumsuz sipariş çizilmez', () => {
    const konumsuz = { id: 'x', customerName: 'Örnek Konumsuz', status: 'Pending', lineItems: [] } as unknown as Order;
    const duraklar: RouteStop[] = [];
    const { container } = render(
      <LogisticsMap
        orders={[siparis('o1', 'Pending', 'Örnek A', 36.9), siparis('o2', 'Shipped', 'Örnek B', 36.91), siparis('o3', 'Özel Durum', 'Örnek C', 36.92), konumsuz]}
        routeStops={duraklar} depot={{ lat: 36.9, lng: 30.7 }} currentT={translations.tr}
      />,
    );
    const kutular = Array.from(container.querySelectorAll('section')).map(k => k.textContent ?? '');
    expect(kutular).toHaveLength(3);
    expect(kutular[0]).toContain('Örnek A');
    expect(kutular[0]).toContain(`${translations.tr.status}: Bekliyor`);
    expect(kutular[1]).toContain(`${translations.tr.status}: Kargolandı`);
    expect(kutular[2]).toContain(`${translations.tr.status}: Özel Durum`);
    expect(container.textContent).not.toContain('Örnek Konumsuz');
  });
});
