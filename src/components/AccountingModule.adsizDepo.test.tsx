/**
 * AccountingModule.adsizDepo.test.tsx — canlı hata 11.12.2026: «Cannot read properties of undefined (reading 'localeCompare')».
 * `warehouseItems` belgesi ADSIZ olabilir (gece stok işi `productName` yazmıyordu); Depo sekmesinin süzgeci ve sıralaması
 * `w.productName`e dokunuyordu ve modül çöküyordu. GERÇEK `AccountingModule` çizilir (şartname `.wf/SARTNAME-duzeltme-depo-adsiz.md` § 4).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import AccountingModule from './AccountingModule';
import { koleksiyonAyarla, sifirla } from '../hooks/useArkaPlanIsi.testDuzenegi';
import { updateDoc } from '../lib/dbClient';

vi.mock('../lib/dbClient', async () => ({
  ...(await import('../hooks/useArkaPlanIsi.testDuzenegi')).dbClientSahtesi,
  addDoc: vi.fn(() => Promise.resolve({ id: 'yeni' })),
  updateDoc: vi.fn(() => Promise.resolve()),
  deleteDoc: vi.fn(() => Promise.resolve()),
  getDocs: vi.fn(() => Promise.resolve({ docs: [] })),
  serverTimestamp: vi.fn(() => 'şimdi'),
}));
vi.mock('../services/authFetch', () => ({ authFetch: vi.fn(() => Promise.resolve(new Response('{}', { status: 200 }))) }));

const SATIRLAR = [
  { id: 'w-b', veri: { productName: 'Bant', sku: 'B-1', quantity: 5 } },
  { id: 'w-adsiz-skulu', veri: { sku: 'SKU-ADSIZ', quantity: 2 } },
  { id: 'w-a', veri: { productName: 'Çivi', sku: 'C-1', quantity: 9 } },
  { id: 'w-adsiz-skusuz', veri: { quantity: 3 } },
];

async function ciz() {
  koleksiyonAyarla('warehouseItems', SATIRLAR);
  render(<AccountingModule orders={[]} currentLanguage="tr" isAuthenticated userRole="Admin" initialTab="depo" />);
  return screen.findByText('Bant');
}
/** Depo tablosu gövdesindeki satırların ilk hücre metinleri (görünüm sırasıyla). */
const adlar = () => Array.from(document.querySelectorAll('tbody tr')).map(tr => tr.querySelector('td')?.textContent ?? '');

beforeEach(() => sifirla());

describe('AccountingModule · Depo sekmesi adsız satırla çökmez', () => {
  it('adlı satırlar sırasıyla, adsız satırlar sonda; adsız ama SKU\'lu satır SKU gösterir, SKU\'suz «—»', async () => {
    await ciz();
    expect(adlar()).toEqual(['Bant', 'Çivi', 'SKU-ADSIZ', '—']);
  });

  it('sıralama yönü değişince adsız satırlar yine sonda', async () => {
    await ciz();
    const baslik = within(document.querySelector('thead') as HTMLElement).getAllByRole('columnheader')[0];
    fireEvent.click(baslik);
    expect(adlar().slice(0, 2)).toEqual(['Çivi', 'Bant']);
    expect(adlar().slice(2)).toEqual(['SKU-ADSIZ', '—']);
  });

  it('arama kutusu adsız satırla çökmez; SKU ile de aranır', async () => {
    await ciz();
    const kutu = document.querySelector('input[placeholder$="..."]') as HTMLInputElement;
    fireEvent.change(kutu, { target: { value: 'sku-ads' } });
    expect(adlar()).toEqual(['SKU-ADSIZ']);
    fireEvent.change(kutu, { target: { value: 'çiv' } });
    expect(adlar()).toEqual(['Çivi']);
    fireEvent.change(kutu, { target: { value: 'ÇİVİ' } });
    expect(adlar()).toEqual(['Çivi']);
  });

  it('adsız satırın düzenleme penceresi açılır ve kaydet düğmesi çökmez (ad boş metin; kayıt yazılmaz)', async () => {
    await ciz();
    const adsizSatir = document.querySelectorAll('tbody tr')[2] as HTMLElement;
    fireEvent.click(adsizSatir.querySelectorAll('button')[1]);
    const kaydet = (await screen.findAllByRole('button')).filter(b => b.className.includes('apple-button-primary')).at(-1) as HTMLElement;
    fireEvent.click(kaydet);
    await new Promise(r => setTimeout(r, 0));
    expect(updateDoc).not.toHaveBeenCalled();
  });

  it('irsaliye ürün seçim listesi adsız satırı atlar (boş seçenek yok)', async () => {
    koleksiyonAyarla('warehouseItems', SATIRLAR);
    render(<AccountingModule orders={[]} currentLanguage="tr" isAuthenticated userRole="Admin" initialTab="giden_irsaliye" />);
    const ekle = (await screen.findAllByRole('button')).find(b => b.className.includes('apple-button-primary')) as HTMLElement;
    fireEvent.click(ekle);
    const secenekler = Array.from(document.querySelectorAll('#waybillProductList option')).map(o => o.getAttribute('value'));
    expect(secenekler).toEqual(['Bant', 'Çivi']);
  });
});
