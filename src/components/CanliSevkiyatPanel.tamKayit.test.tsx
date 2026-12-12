/**
 * CanliSevkiyatPanel.tamKayit.test.tsx — KARAKTERİZASYON: canlı sevkiyat panelinde tam konum belgesiyle görünen koordinat, bağlantı ve durum
 * metni (şartname `.wf/SARTNAME-eksik-alan-cokmeleri.md` §5, kapsam tablosu #29). Ürün kodu değişmeden yeşil.
 * GERÇEK `CanliSevkiyatPanel` çizilir; konum yaşı için yalnız `Date` sahte (zamanlayıcılar gerçek, gerçek zamanlı bekleme yok).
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

const sevkiyat = (id: string, status: Shipment['status'], vehicleId: string | undefined, musteri: string): Shipment =>
  ({ id, customerName: musteri, destination: `Adres ${id}`, driver: 'Sürücü', cargoFirm: 'Örnek Kargo', date: '2026-12-08', status, trackingNo: `T-${id}`, ...(vehicleId ? { vehicleId } : {}) });
const arac = (id: string, plate: string): Vehicle => ({ id, plate, driver: 'Sürücü' }) as unknown as Vehicle;
const konum = (vehicleId: string, lat: number, lng: number, saniyeOnce: number): VehiclePosition =>
  ({ id: vehicleId, vehicleId, lat, lng, accuracyM: 12, updatedAt: new Date(SIMDI.getTime() - saniyeOnce * 1000).toISOString() });

function ciz(konumlar: VehiclePosition[], sevkiyatlar: Shipment[]) {
  render(
    <ToastProvider>
      <CanliSevkiyatPanel currentLanguage="tr" konumYazabilir={false} shipments={sevkiyatlar} vehicles={[arac('v1', '07 AB 123'), arac('v2', '07 CD 456')]} warehouses={[]} aracKonumlari={konumlar} />
    </ToastProvider>,
  );
}

describe('Canlı sevkiyat paneli koordinat satırı (#29) — bugünkü davranış', () => {
  it('tam konum: koordinat beş ondalıkla, doğruluk, «canlı» rozeti ve «Haritada aç» bağlantısı', () => {
    ciz([konum('v1', 36.89123456, 30.70987654, 30)], [sevkiyat('s1', 'In Transit', 'v1', 'Örnek A')]);
    expect(screen.getByText(/36\.89123, 30\.70988/)).toBeInTheDocument();
    expect(screen.getByText(/±12m/)).toBeInTheDocument();
    expect(screen.getByText(/canlı · 30s/)).toBeInTheDocument();
    const baglanti = screen.getByRole('link', { name: /Haritada aç/ });
    expect(baglanti.getAttribute('href')).toBe('https://www.openstreetmap.org/?mlat=36.89123456&mlon=30.70987654#map=15/36.89123456/30.70987654');
  });
  it('eski konum: «konum bayat · N dk» rozeti; koordinat yine yazılır', () => {
    ciz([konum('v1', 36.9, 30.7, 600)], [sevkiyat('s1', 'Pending', 'v1', 'Örnek A')]);
    expect(screen.getByText(/36\.90000, 30\.70000/)).toBeInTheDocument();
    expect(screen.getByText(/konum bayat · 10 dk/)).toBeInTheDocument();
  });
  it('araç atanmamış sevkiyat ve konum paylaşmamış araç: koordinat satırı yerine durum metni', () => {
    ciz([], [sevkiyat('s1', 'Pending', undefined, 'Örnek A')]);
    expect(screen.getByText(/Bu sevkiyata araç atanmamış/)).toBeInTheDocument();
    cleanup();
    ciz([konum('v2', 36.9, 30.7, 5)], [sevkiyat('s1', 'Pending', 'v1', 'Örnek A')]);
    expect(screen.getByText(/07 AB 123 henüz konum paylaşmadı/)).toBeInTheDocument();
  });
  it('birden çok aktif sevkiyat: ilk sevkiyatın aracının konumu; teslim edilmiş sevkiyat listede yok', () => {
    ciz([konum('v1', 36.8, 30.6, 10), konum('v2', 36.7, 30.5, 10)], [
      sevkiyat('s1', 'In Transit', 'v1', 'Örnek A'), sevkiyat('s2', 'Pending', 'v2', 'Örnek B'), sevkiyat('s3', 'Delivered', 'v1', 'Örnek C'),
    ]);
    expect(screen.getByText(/36\.80000, 30\.60000/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Örnek C' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Örnek B' })).toBeInTheDocument();
  });
});
