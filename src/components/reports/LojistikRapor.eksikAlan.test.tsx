/**
 * LojistikRapor.eksikAlan.test.tsx — teslimat adresi metin olmayan sipariş Raporlar > Lojistik'i düşürmez: şehir bloğunda o sipariş atlanır, öteki siparişler sayılır
 * (şartname `.wf/SARTNAME-eksik-alan-cokmeleri.md` K4; kapsam tablosu #2). GERÇEK bileşen, gerçek `useReportsData` ile çizilir (düzenek: `LojistikRapor.tamKayit.test.tsx`).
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
const siparis = (shippingAddress: unknown, status: string): Order => {
  sira += 1;
  return { id: `sip-${sira}`, shopifyOrderId: `SHP-${String(sira).padStart(4, '0')}`, customerName: 'Örnek A', totalPrice: 1000, status, customerType: 'B2B', createdAt: new Date(2026, 9, 1, 12), shippingAddress } as unknown as Order;
};
function sehirSatirlari(): string[][] {
  const kart = screen.getByText(/Şehir Bazında Teslimat Oranı/).closest('.apple-card') as HTMLElement;
  return Array.from(kart.querySelectorAll('.space-y-2\\.5 > div')).map(satir => Array.from(satir.querySelectorAll('span')).map(s => s.textContent ?? ''));
}

describe('Lojistik raporu şehir bloğu: metin olmayan teslimat adresi (#2)', () => {
  it.each([{ ad: 'nesne', deger: { sokak: 'Örnek Sokak' } }, { ad: 'sayı', deger: 12345 }, { ad: 'dizi', deger: ['Örnek Mahalle', 'Antalya'] }, { ad: 'mantıksal', deger: true }])(
    'adres $ad olan sipariş: rapor düşmez, o sipariş atlanır; metin adresli siparişler sayılır',
    ({ deger }) => {
      const siparisler = [siparis('Mahalle 1, Antalya', 'Delivered'), siparis(deger, 'Delivered'), siparis('Mahalle 2, Antalya', 'Pending'), siparis(deger, 'Pending')];
      render(<Sarmal {...raporSiparisleri(siparisler)} inventory={[]} exchangeRates={null} currentT={{}} currentLanguage="tr" employees={[]} externalTab="lojistik" />);
      expect(sehirSatirlari()).toEqual([['Antalya', '%50', '2']]);
    },
  );
});
