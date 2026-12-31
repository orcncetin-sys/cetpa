/**
 * AccountingModule.alisIadesi.test.tsx — GERÇEK `AccountingModule`: Satışlar ve Faturalar'da alış iadesi ekranda SÖYLENİR
 * (şartname alış iadesi AI4, AI6; «yazıldı ama bağlanmadı» çiti). Faturalar modülün kendi dinleyicisinden, ham biçimde gelir.
 * Veri uydurmadır.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import AccountingModule from './AccountingModule';
import { ac } from '../i18n/accounting';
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
const fatura = (id: string, sira: number, meblag: number, ek: Record<string, unknown> = {}) => ({
  id, veri: { cha_tip: '0', cha_evrakno_seri: '', cha_evrakno_sira: sira, cha_tarihi: `${YIL}-01-15`, cha_meblag: meblag,
    cha_kod: 'ORNEK-CARI-1', kdvTutari: meblag / 6, matrah: meblag - meblag / 6, vergiPntr: 4, oranSayisi: 1, ...ek },
});
const SATIS = fatura('f1', 1, 1200);
const IADE = fatura('f2', 2, 600, { cha_normal_Iade: '1' });
const IADE_SIPARISI = {
  id: 'mf2', customerName: 'İade Siparişi', totalPrice: 600, status: 'Cancelled', faturali: true, source: MF_KAYNAGI,
  mikroEvrak: { seri: '', sira: '2' }, iptalNedeni: ALIS_IADESI_NEDENI, createdAt: `${YIL}-01-15T09:00:00Z`,
} as unknown as Order;
const SIPARIS = { id: 's1', customerName: 'Olağan Sipariş', totalPrice: 50, status: 'Delivered', faturali: true, createdAt: `${YIL}-01-10T09:00:00Z` } as unknown as Order;

beforeEach(() => { vi.clearAllMocks(); sifirla(); koleksiyonAyarla('mikroFaturalar', [SATIS, IADE]); });
afterEach(() => cleanup());

async function ciz(tab: 'satislar' | 'faturalar' | 'musteriler', orders: Order[] = [SIPARIS, IADE_SIPARISI], dil: 'tr' | 'en' = 'tr') {
  const r = render(<AccountingModule orders={orders} currentLanguage={dil} isAuthenticated userRole="Admin" initialTab={tab} />);
  await act(async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); });
  return r.container;
}
const bas = (ad: RegExp | string) => fireEvent.click(screen.getByRole('button', { name: ad }));
const not = (c: HTMLElement, tur: 'fatura' | 'siparis') => c.querySelector(`[data-alis-iadesi-notu="${tur}"]`)?.textContent ?? null;

describe('AccountingModule · Satışlar alış iadesi notları (AI4)', () => {
  it('Mikro dahil: iade faturası listede yok, not basılır; sipariş notu yok', async () => {
    const c = await ciz('satislar');
    expect(not(c, 'fatura')).toBe('1 alış iadesi faturası (₺600,00) satış ve bu sekmenin KDV toplamına girmedi; KDV\'si KDV sekmesinde, faturalar Faturalar sekmesinde.');
    expect(not(c, 'siparis')).toBeNull();
    expect(screen.getByRole('button', { name: 'Mikro (1)' })).toBeTruthy();
    expect(c.textContent).not.toContain('İade Siparişi');
  });
  it('«Cetpa»: fatura notu yok; düşen sipariş kısa notla söylenir ve tabloda yok', async () => {
    const c = await ciz('satislar');
    bas(/^Cetpa \(/);
    expect(not(c, 'fatura')).toBeNull();
    expect(not(c, 'siparis')).toBe('1 alış iadesi siparişi (₺600,00) satış sayılmadı.');
    expect(c.textContent).not.toContain('İade Siparişi');
    expect(c.textContent).toContain('Olağan Sipariş');
  });
  it('iade yoksa not yok (iki görünüm)', async () => {
    koleksiyonAyarla('mikroFaturalar', [SATIS]);
    const c = await ciz('satislar', [SIPARIS]);
    expect(not(c, 'fatura')).toBeNull();
    bas(/^Cetpa \(/);
    expect(not(c, 'siparis')).toBeNull();
  });
  it('en', async () => {
    const c = await ciz('satislar', [SIPARIS], 'en');
    expect(not(c, 'fatura')).toContain('1 purchase return invoice (');
  });
});

describe('AccountingModule · Faturalar kartı alış iadesi (AI4)', () => {
  const satisNotu = () => ac('tr').alisIadesiSatisaGirmedi(1, '₺600,00');
  const adetNotu = () => ac('tr').alisIadesiAdedi(1);
  const kart = (etiket: string) => screen.getByText(etiket, { selector: 'p' }).parentElement as HTMLElement;

  it('satış kartında tutar iadesiz + not; adet kartında «· 1 alış iadesi»', async () => {
    await ciz('faturalar');
    expect(kart(ac('tr').satis_tutari).textContent).toContain('₺1.200,00');
    expect(kart(ac('tr').satis_tutari).textContent).toContain(satisNotu());
    expect(kart(ac('tr').toplam_fatura).textContent).toContain(adetNotu());
  });
  it('«gelen» yönünde ve kaynak «Cetpa»da (Mikro kapalı) not yok', async () => {
    const c = await ciz('faturalar');
    bas(ac('tr').gelen);
    expect(c.textContent).not.toContain('alış iadesi');
    bas(ac('tr').giden);
    expect(c.textContent).toContain(satisNotu());
    bas(/^Cetpa \(/);
    expect(c.textContent).not.toContain('alış iadesi');
  });
  it('iade yoksa not yok', async () => {
    koleksiyonAyarla('mikroFaturalar', [SATIS]);
    const c = await ciz('faturalar', [SIPARIS]);
    expect(c.textContent).not.toContain('alış iadesi');
  });
});

describe('AccountingModule · Müşteriler rol rozeti', () => {
  const ALIS = fatura('f3', 3, 900, { cha_tip: '1', cha_kod: 'ORNEK-TED-1' });
  const IADE_TED = fatura('f4', 4, 300, { cha_normal_Iade: '1', cha_kod: 'ORNEK-TED-1' });
  const rozet = () => screen.getByText('ÖRNEK CARİ').closest('tr')?.textContent ?? '';
  beforeEach(() => koleksiyonAyarla('leads', [{ id: 'l1', veri: { name: 'ÖRNEK CARİ', type: 'Customer', mikroCariKod: 'ORNEK-TED-1' } }]));

  it('alış faturası + iade faturası olan cari yalnız «Tedarikçi»dir', async () => {
    koleksiyonAyarla('mikroFaturalar', [ALIS, IADE_TED]);
    await ciz('musteriler');
    expect(rozet()).toContain('Tedarikçi');
    expect(rozet()).not.toMatch(/Müşteri/);
  });
  it('gerçek satış faturası da varsa ikisi birden', async () => {
    koleksiyonAyarla('mikroFaturalar', [ALIS, IADE_TED, fatura('f5', 5, 700, { cha_kod: 'ORNEK-TED-1' })]);
    await ciz('musteriler');
    expect(rozet()).toMatch(/Müşteri.*Tedarikçi/);
  });
});
