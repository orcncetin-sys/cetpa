/**
 * LojistikRapor.tamKayit.test.tsx — KARAKTERİZASYON: Raporlar > Lojistik «Şehir Bazında Teslimat Oranı» bloğu, metin biçiminde teslimat adresiyle
 * bugünkü görünümü (şartname `.wf/SARTNAME-eksik-alan-cokmeleri.md` §5, kapsam tablosu #2). Ürün kodu değişmeden yeşil.
 * Bağlam gerçek hook'tan kurulur (`useReportsData` → `<LojistikRapor {...ctx} />`, `LojistikRapor.test.tsx` düzeneği).
 */
import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import LojistikRapor from './LojistikRapor';
import { raporSiparisleri } from '../../test/raporSozlesmesi.testDuzenegi';
import { useReportsData, type ReportsProps } from './useReportsData';
import type { Order } from '../../types';

function Sarmal(props: ReportsProps) {
  const ctx = useReportsData(props);
  return <LojistikRapor {...ctx} />;
}

let sira = 0;
const siparis = (shippingAddress: string, status: string): Order => {
  sira += 1;
  return { id: `sip-${sira}`, shopifyOrderId: `SHP-${String(sira).padStart(4, '0')}`, customerName: 'Örnek A', totalPrice: 1000, status, customerType: 'B2B', createdAt: new Date(2026, 9, 1, 12), shippingAddress } as unknown as Order;
};

/** Şehir satırları: [şehir, yüzde, sipariş sayısı] — ekran sırasıyla. */
function sehirSatirlari(): string[][] {
  const kart = screen.getByText(/Şehir Bazında Teslimat Oranı/).closest('.apple-card') as HTMLElement;
  return Array.from(kart.querySelectorAll('.space-y-2\\.5 > div')).map(satir => Array.from(satir.querySelectorAll('span')).map(s => s.textContent ?? ''));
}

describe('Lojistik raporu şehir bazında teslimat oranı (#2) — bugünkü davranış', () => {
  it('şehir adresin SON virgül / eğik çizgi / satır parçasıdır; en az 2 siparişli şehirler, sipariş sayısına göre azalan, her biri teslim oranıyla', () => {
    const siparisler = [
      siparis('Mahalle 1, Merkez, Antalya', 'Delivered'), siparis('Mahalle 2, Konyaaltı / Antalya', 'Delivered'),
      siparis('Mahalle 3\nAntalya', 'Pending'), siparis('Mahalle 4, Antalya', 'Delivered'), siparis('Mahalle 5, Antalya', 'Shipped'),
      siparis('Sokak 1, Bornova, İzmir', 'Delivered'), siparis('Sokak 2, İzmir', 'Pending'), siparis('Sokak 3, İzmir', 'Pending'),
      siparis('Cadde 1, Işıdere', 'Delivered'), siparis('Cadde 2, Işıdere', 'Delivered'),
      siparis('Cadde 3, Bursa', 'Delivered'),
    ];
    render(<Sarmal {...raporSiparisleri(siparisler)} inventory={[]} exchangeRates={null} currentT={{}} currentLanguage="tr" employees={[]} externalTab="lojistik" />);
    expect(sehirSatirlari()).toEqual([
      ['Antalya', '%60', '5'],      // 3 / 5
      ['İzmir', '%33', '3'],        // 1 / 3
      ['Işıdere', '%100', '2'],     // 2 / 2
    ]);
  });
});
