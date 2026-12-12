/**
 * CanliSevkiyatPanel.eksikAlan.test.tsx — enlemi / boylamı olmayan konum belgesi paneli düşürmez: koordinat yerine «—» yazılır ve «Haritada aç» bağlantısı çizilmez
 * (şartname `.wf/SARTNAME-eksik-alan-cokmeleri.md` K4; kapsam tablosu #29). GERÇEK `CanliSevkiyatPanel` çizilir (düzenek: `CanliSevkiyatPanel.tamKayit.test.tsx`).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import CanliSevkiyatPanel from './CanliSevkiyatPanel';
import { ToastProvider } from './Toast';
import type { Shipment, Vehicle, VehiclePosition } from '../types';

vi.mock('../lib/dbClient', async () => ({
  ...(await import('../hooks/useArkaPlanIsi.testDuzenegi')).dbClientSahtesi,
  setDoc: vi.fn(), serverTimestamp: () => 'TS',
}));

const SIMDI = new Date(2026, 11, 8, 10, 0, 0);
beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(SIMDI); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

const sevkiyat: Shipment = { id: 's1', customerName: 'Örnek A', destination: 'Adres 1', driver: 'Sürücü', cargoFirm: 'Örnek Kargo', date: '2026-12-08', status: 'In Transit', trackingNo: 'T-1', vehicleId: 'v1' } as Shipment;
const arac = { id: 'v1', plate: '07 AB 123', driver: 'Sürücü' } as unknown as Vehicle;
const konum = (ek: Record<string, unknown>) =>
  ({ id: 'v1', vehicleId: 'v1', accuracyM: 12, updatedAt: new Date(SIMDI.getTime() - 30_000).toISOString(), ...ek }) as unknown as VehiclePosition;
const ciz = (k: VehiclePosition) => render(
  <ToastProvider><CanliSevkiyatPanel currentLanguage="tr" konumYazabilir={false} shipments={[sevkiyat]} vehicles={[arac]} warehouses={[]} aracKonumlari={[k]} /></ToastProvider>,
);

describe('Canlı sevkiyat koordinat satırı: enlemi / boylamı olmayan konum (#29)', () => {
  it.each([
    ['enlem yok', { lng: 30.7 }], ['boylam yok', { lat: 36.9 }], ['ikisi de yok', {}], ['enlem metin', { lat: '36.9', lng: 30.7 }], ['enlem sayı değil', { lat: Number.NaN, lng: 30.7 }],
  ])('%s: panel düşmez, «—» yazılır, «Haritada aç» çizilmez', (_ad, ek) => {
    ciz(konum(ek));
    expect(document.querySelector('span.font-mono')?.textContent).toMatch(/^—/);
    expect(screen.queryByRole('link', { name: /Haritada aç/ })).toBeNull();
    expect(document.body.textContent).not.toContain('undefined');
    expect(document.body.textContent).not.toContain('NaN');
  });
});
