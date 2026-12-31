/**
 * LojistikRapor.bilinmeyenTutar.test.tsx — tutarı bilinmeyen sipariş Lojistik raporunun toplamlarını NaN yapmasın (onarım 4, O4-A5).
 * Mikro faturasından türeyen tutarsız sipariş `totalPrice` yazmaz; `reduce((s,o)=>s+o.totalPrice,0)` NaN verirdi. Toplamlar yalnız
 * bilinen tutarları toplar, kart kaç siparişin tutarının bilinmediğini söyler (sessiz 0 yok).
 */
import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import LojistikRapor from './LojistikRapor';
import { raporSiparisleri } from '../../test/raporSozlesmesi.testDuzenegi';
import { useReportsData, type ReportsProps } from './useReportsData';
import type { Order } from '../../types';
import { oc } from '../../i18n/ortak';

function Sarmal(props: ReportsProps) {
  const ctx = useReportsData(props);
  return <LojistikRapor {...ctx} />;
}
const simdi = new Date();
let sira = 0;
const siparis = (ek: Partial<Order>): Order => {
  sira += 1;
  return { id: `s-${sira}`, shopifyOrderId: `SHP-${sira}`, customerName: 'Şirin İnşaat', totalPrice: 1000, status: 'Pending', customerType: 'B2B', createdAt: simdi, ...ek };
};
function kart(baslik: string | RegExp): HTMLElement {
  const k = screen.getByText(baslik).closest('.apple-card');
  if (!(k instanceof HTMLElement)) throw new Error(`kart bulunamadı: ${String(baslik)}`);
  return k;
}
const tutarsiz = (): Order => { const o = siparis({ status: 'Pending' }); delete (o as { totalPrice?: number }).totalPrice; return o; };

describe('LojistikRapor — bilinmeyen tutar', () => {
  const siparisler = [
    siparis({ status: 'Pending', totalPrice: 1000 }), siparis({ status: 'Pending', totalPrice: 500 }), tutarsiz(),
    siparis({ status: 'Delivered', totalPrice: 2000 }), siparis({ status: 'Cancelled', totalPrice: 300 }),
    // İptalsiz listede 5 kayıt kalsın: panel kapıları `orders.length >= 5` (yardımcı iptali `orders`dan çıkarır).
    siparis({ status: 'Delivered', totalPrice: 700 }),
  ];
  const ciz = () => render(<Sarmal {...raporSiparisleri(siparisler)} inventory={[]} exchangeRates={null} currentT={{}} currentLanguage="tr" employees={[]} externalTab="lojistik" />);

  it('Beklemedeki Sipariş Tutarı: toplam iki siparişin toplamı, NaN yok, not «1 siparişin tutarı bilinmiyor»', () => {
    ciz();
    const k = kart('Beklemedeki Sipariş Tutarı');
    expect(k.textContent).not.toMatch(/NaN/);
    expect(k.textContent).toMatch(/3 orders holding[^·]*1\.500/);
    expect(k.textContent).toContain('1 siparişin tutarı bilinmiyor');
  });
  it('Açık sipariş öncelik sırası: kova tutarları NaN değil', () => {
    ciz();
    const k = kart(oc('tr').acik_siparis_oncelik_sirasi);
    expect(k.textContent).not.toMatch(/NaN/);
    expect(k.textContent).toContain('1 siparişin tutarı bilinmiyor');
  });
  it('Aylık iptal kaybı: toplam / iptal tutarı NaN değil, not var', () => {
    ciz();
    const k = kart(/Cancellation Revenue Loss/);
    expect(k.textContent).not.toMatch(/NaN/);
    expect(k.textContent).toMatch(/Total lost revenue \(6mo\):[^0-9]*300/);
    expect(k.textContent).toContain('1 siparişin tutarı bilinmiyor');
  });
});
