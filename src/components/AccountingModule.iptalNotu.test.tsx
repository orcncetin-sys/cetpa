/**
 * AccountingModule.iptalNotu.test.tsx — GERÇEK `AccountingModule`: Satışlar sekmesi listeden düşen iptal siparişleri SÖYLER
 * (şartname «iptal sipariş» IC4; «yazıldı ama bağlanmadı» çiti). Veri uydurmadır.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import AccountingModule from './AccountingModule';
import { oc } from '../i18n/ortak';
import { MF_KAYNAGI } from '../lib/mfKaynagi';
import { ALIS_IADESI_NEDENI } from '../lib/alisIadesi';
import { koleksiyonAyarla, sifirla } from '../hooks/useArkaPlanIsi.testDuzenegi';
import type { Order } from '../types';

vi.mock('../lib/dbClient', async () => ({
  ...(await import('../hooks/useArkaPlanIsi.testDuzenegi')).dbClientSahtesi,
  addDoc: vi.fn(() => Promise.resolve({ id: 'yeni' })),
  updateDoc: vi.fn(() => Promise.resolve()),
  deleteDoc: vi.fn(() => Promise.resolve()),
  getDocs: vi.fn(() => Promise.resolve({ docs: [] })),
  serverTimestamp: vi.fn(() => 'şimdi'),
}));
vi.mock('../services/authFetch', () => ({ authFetch: vi.fn(() => Promise.resolve(new Response('{}', { status: 200 }))) }));

const YIL = new Date().getFullYear();
const siparis = (id: string, ek: Record<string, unknown>) =>
  ({ id, totalPrice: 50, status: 'Delivered', faturali: true, createdAt: `${YIL}-01-10T09:00:00Z`, ...ek }) as unknown as Order;
const OLAGAN = siparis('s1', { customerName: 'Olağan Sipariş' });
const IPTAL = siparis('s2', { customerName: 'Vazgeçen Müşteri', status: 'Cancelled', totalPrice: 700 });
const IADE = siparis('mf2', {
  customerName: 'İade Siparişi', status: 'Cancelled', totalPrice: 600, source: MF_KAYNAGI,
  mikroEvrak: { seri: '', sira: '2' }, iptalNedeni: ALIS_IADESI_NEDENI,
});

beforeEach(() => { vi.clearAllMocks(); sifirla(); koleksiyonAyarla('mikroFaturalar', []); });
afterEach(() => cleanup());

async function ciz(orders: Order[], dil: 'tr' | 'en' = 'tr') {
  const r = render(<AccountingModule orders={orders} currentLanguage={dil} isAuthenticated userRole="Admin" initialTab="satislar" />);
  await act(async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); });
  return r.container;
}
const not = (c: HTMLElement) => c.querySelector('[data-iptal-notu]')?.textContent ?? null;
const gorunum = (ad: 'cetpa' | 'mikro' | 'hepsi', dil: 'tr' | 'en') => fireEvent.click(screen.getByRole('button', {
  name: ad === 'cetpa' ? /^Cetpa \(/ : ad === 'mikro' ? /^Mikro \(/ : oc(dil).tumu,
}));
const TEMEL = { tr: '1 iptal sipariş (₺700,00) sipariş olarak sayılmadı.', en: '1 cancelled order (₺700,00) not counted as an order.' };
const MIKRO = { tr: ' Mikro\'da geçerli faturası olan satış Mikro satırından sayılır.', en: ' A sale with a valid invoice in Mikro is counted from the Mikro line.' };

describe('AccountingModule · Satışlar iptal sipariş notu (IC4)', () => {
  it.each(['tr', 'en'] as const)('%s: üç görünümde de basılır; Mikro cümlesi yalnız Mikro dâhilken; alış iadesi sayıya girmez', async dil => {
    const c = await ciz([OLAGAN, IPTAL, IADE], dil);
    for (const g of ['cetpa', 'mikro', 'hepsi'] as const) {
      gorunum(g, dil);
      expect(not(c), g).toBe(g === 'cetpa' ? TEMEL[dil] : TEMEL[dil] + MIKRO[dil]);
    }
    expect(c.textContent).not.toContain('Vazgeçen Müşteri');
    expect(c.textContent).toContain('Olağan Sipariş');
  });
  it('yalnız alış iadesi (iptal ∧ iade): iptal notu yok, iade notu var', async () => {
    const c = await ciz([OLAGAN, IADE]);
    expect(not(c)).toBeNull();
    gorunum('cetpa', 'tr');
    expect(not(c)).toBeNull();
    expect(c.querySelector('[data-alis-iadesi-notu="siparis"]')).not.toBeNull();
  });
  it('iptal yoksa not yok', async () => {
    const c = await ciz([OLAGAN]);
    for (const g of ['cetpa', 'mikro', 'hepsi'] as const) { gorunum(g, 'tr'); expect(not(c), g).toBeNull(); }
  });
});
