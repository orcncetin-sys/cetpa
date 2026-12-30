/**
 * FinancePanel.siparisNo.test.tsx: «Son Siparişler» tablosunda Sipariş No sütunu ekranda GÖRÜNEN numarayla sıralanır (30.12.2026).
 * Eskiden `shopifyOrderId` alanına bakıyordu; numarası `orderNumber`da olan siparişte başlığa basmak sırayı değiştirmiyordu.
 */
import { it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import FinancePanel from './FinancePanel';
import { sifirla } from '../hooks/useArkaPlanIsi.testDuzenegi';

vi.mock('../lib/dbClient', async () => (await import('../hooks/useArkaPlanIsi.testDuzenegi')).dbClientSahtesi);

beforeEach(() => sifirla());

it('numara `orderNumber`da ya da `shopifyOrderId`de olsun, sütun 2, 9, 10, 100 dizer', () => {
  const siparis = (id: string, ek: { orderNumber?: string; shopifyOrderId?: string }) =>
    ({ id, customerName: 'Örnek', totalPrice: 10, status: 'Pending', createdAt: '2026-01-01', ...ek });
  render(<FinancePanel currentLanguage="tr" orders={[
    siparis('a', { orderNumber: '10' }), siparis('b', { shopifyOrderId: '9' }), siparis('c', { orderNumber: '100', shopifyOrderId: '1' }), siparis('d', { orderNumber: '2' }),
  ]} />);
  const baslik = screen.getAllByRole('columnheader').find(th => (th.textContent ?? '').startsWith('Sipariş No'));
  if (!baslik) throw new Error('Sipariş No başlığı yok');
  const tablo = baslik.closest('table');
  const numaralar = () => [...(tablo?.querySelectorAll('tbody tr') ?? [])].map(tr => tr.querySelector('td')?.textContent);
  fireEvent.click(baslik);
  expect(numaralar()).toEqual(['2', '9', '10', '100']);
  fireEvent.click(baslik);
  expect(numaralar()).toEqual(['100', '10', '9', '2']);
});
