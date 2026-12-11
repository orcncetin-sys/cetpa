// @vitest-environment jsdom
/**
 * GlobalSearch.test.tsx — genel arama (⌘K / pano arama çubuğu) Türkçe-duyarlı ve ASCII-bağışlayıcı (utils/arama `katla`).
 *
 * NEDEN (08.12.2026): sipariş, müşteri adayı ve ürün puanlarının üçü de `fieldScore`'dan geçer; dil ayarsız `toLowerCase`
 * büyük «İ»yi «i + U+0307», «I»yı «i» yapar. «izmir» yazan «İZMİR FIRÇA»yı, «ısı» yazan «ISI YALITIM»ı bulamıyor, arama
 * «sonuç bulunamadı» diyordu. Düz `toLocaleLowerCase('tr-TR')` de çözüm DEĞİL: «SIKA-107» ↔ «sika», «SIP-000123» ↔ «sip»,
 * «Shipped» ↔ «SHIP» eşleşmelerini bozar (I → ı). İki yönü de `katla` tutar.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import GlobalSearch from './GlobalSearch';
import type { InventoryItem, Lead, Order } from '../types';

afterEach(cleanup);

const siparis = (id: string, customerName: string, ek: Partial<Order> = {}): Order => ({
  id, customerName, customerType: 'B2B', totalPrice: 100, status: 'Pending', ...ek,
});

const aday = (id: string, name: string, company = ''): Lead => ({
  id, name, company, email: '', phone: '', status: 'New', assignedTo: '', customerType: 'B2B',
});

const urun = (id: string, name: string, sku: string): InventoryItem => ({
  id, name, sku, stockLevel: 12, lowStockThreshold: 5, prices: {}, costPrice: 1,
});

const SIPARISLER: Order[] = [
  siparis('s-insaat', 'YAPI İNŞAAT A.Ş.'),
  siparis('s-no', 'Deniz Boya Ltd.', { shopifyOrderId: 'SIP-000123', status: 'Shipped' }),
];

const ADAYLAR: Lead[] = [
  aday('l-buyuk', 'İZMİR FIRÇA'),
  aday('l-karisik', 'Ahmet Usta', 'İzmir Fırça'),
  aday('l-kucuk', 'Mehmet Kaya', 'izmir fırça'),
];

const URUNLER: InventoryItem[] = [
  urun('u-isi', 'ISI YALITIM', 'YLT-001'),
  urun('u-sika', 'Derz Dolgu', 'SIKA-107'),
];

/** Sorguyu yazar; görünen sonuç başlıklarını (liste sırasıyla) döner. */
function ara(sorgu: string): string[] {
  cleanup();
  render(
    <GlobalSearch
      orders={SIPARISLER}
      leads={ADAYLAR}
      inventory={URUNLER}
      onSelectOrder={() => {}}
      onSelectLead={() => {}}
      onSelectProduct={() => {}}
      onClose={() => {}}
    />,
  );
  fireEvent.change(screen.getByPlaceholderText('Sipariş, müşteri veya ürün ara…'), { target: { value: sorgu } });
  return Array.from(document.querySelectorAll('button[data-idx] p.font-semibold')).map(p => p.textContent ?? '');
}

describe('GlobalSearch — Türkçe-duyarlı arama', () => {
  it('«izmir» büyük «İ» ile yazılmış müşteri adayını da bulur (ad ve firma)', () => {
    expect(ara('izmir').sort()).toEqual(['Ahmet Usta', 'Mehmet Kaya', 'İZMİR FIRÇA'].sort());
  });

  it('«İZMİR» küçük harfle yazılmış firmayı da bulur', () => {
    expect(ara('İZMİR').sort()).toEqual(['Ahmet Usta', 'Mehmet Kaya', 'İZMİR FIRÇA'].sort());
  });

  it.each(['inşaat', 'insaat', 'İNŞAAT'])('«YAPI İNŞAAT A.Ş.» siparişi «%s» ile bulunur', sorgu => {
    expect(ara(sorgu)).toEqual(['YAPI İNŞAAT A.Ş.']);
  });

  it.each(['ısı', 'isi', 'ISI'])('«ISI YALITIM» ürünü «%s» ile bulunur', sorgu => {
    expect(ara(sorgu)).toEqual(['ISI YALITIM']);
  });

  it('gerileme yok: ASCII «I» içeren SKU, sipariş no ve durum küçük / büyük harfle bulunmaya devam eder', () => {
    expect(ara('sika')).toEqual(['Derz Dolgu']);
    expect(ara('sip')).toEqual(['Deniz Boya Ltd.']);
    expect(ara('SHIP')).toEqual(['Deniz Boya Ltd.']);
  });

  it('eşleşmeyen sorgu «sonuç bulunamadı» der', () => {
    expect(ara('çimento')).toEqual([]);
    expect(screen.getByText('"çimento" için sonuç bulunamadı.')).toBeInTheDocument();
  });

  it('ürün sonucuna tıklamak seçilen kalemin kendisini iletir', () => {
    cleanup();
    const onSelectProduct = vi.fn();
    render(
      <GlobalSearch
        orders={[]}
        leads={[]}
        inventory={URUNLER}
        onSelectOrder={() => {}}
        onSelectLead={() => {}}
        onSelectProduct={onSelectProduct}
        onClose={() => {}}
      />,
    );
    fireEvent.change(screen.getByPlaceholderText('Sipariş, müşteri veya ürün ara…'), { target: { value: 'ısı' } });
    fireEvent.click(screen.getByText('ISI YALITIM'));
    expect(onSelectProduct).toHaveBeenCalledWith(URUNLER[0]);
  });
});
