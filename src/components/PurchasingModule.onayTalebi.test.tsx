/**
 * PurchasingModule.onayTalebi.test.tsx — Satın alma penceresinden sipariş açma (şartname onay C2 § 1.4 PM2): sipariş ve onay
 * talebi tek uçtan birlikte doğar.
 *
 * GERÇEK `PurchasingModule`, gerçek `ToastProvider` ve gerçek istemci (`services/satinAlmaIstemcisi`); sahte olan yalnız
 * `authFetch` ve veri katmanı. Gövde sunucunun gerçek şemasından geçirilir. Veriler uydurmadır.
 */
import { createElement, type MouseEventHandler, type ReactNode } from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, act, within } from '@testing-library/react';
import PurchasingModule from './PurchasingModule';
import { ToastProvider } from './Toast';
import { useAppStore } from '../store/appStore';
import { UserRole, type InventoryItem } from '../types';
import { setDoc, addDoc, updateDoc } from '../lib/dbClient';
import { SatinAlmaSiparisGovdesi } from '../server/schemas';
import { sifirla } from '../hooks/useArkaPlanIsi.testDuzenegi';

const h = vi.hoisted(() => ({ authFetch: vi.fn() }));
vi.mock('../services/authFetch', () => ({ authFetch: (...a: unknown[]) => h.authFetch(...a) }));
vi.mock('../lib/dbClient', async () => {
  const sahte = (await import('../hooks/useArkaPlanIsi.testDuzenegi')).dbClientSahtesi;
  return {
    ...sahte,
    addDoc: vi.fn(), updateDoc: vi.fn(), setDoc: vi.fn(), deleteDoc: vi.fn(),
    serverTimestamp: vi.fn(() => 's'), incrementField: vi.fn((n: number) => n),
  };
});
vi.mock('./MikroPushButton', () => ({ default: () => null }));
// Çıkış canlandırması pencereyi DOM'da tutar: «pencere kapandı» iddiası için canlandırma sökülür.
vi.mock('motion/react', () => ({
  motion: {
    div: ({ children, className, onClick }: { children?: ReactNode; className?: string; onClick?: MouseEventHandler }) =>
      createElement('div', { className, onClick }, children),
  },
  AnimatePresence: ({ children }: { children?: ReactNode }) => children,
}));

const yanit = (kod: number, govde: unknown) => ({ status: kod, ok: kod >= 200 && kod < 300, json: async () => govde });
const BASARILI = () => yanit(200, { success: true, id: 'po-1', talepId: 't-1', orderNumber: 'PO-0000ORNK' });
const BASARI_ILETISI = 'Sipariş onaya gönderildi.';

beforeEach(() => {
  sifirla();
  vi.clearAllMocks();
  h.authFetch.mockReset();
  h.authFetch.mockImplementation(async () => BASARILI());
});

const urun = (i: number, ad = `Örnek Ürün ${i}`) => ({ id: `u${i}`, name: ad, sku: `ORN-${i}`, stockLevel: 1, price: 10 }) as unknown as InventoryItem;

interface Siparis { rol?: UserRole; urunler?: InventoryItem[]; tedarikci?: string; not?: string }
/** Pencereyi açar, formu doldurur; göndermez. */
async function doldur({ rol = UserRole.Purchasing, urunler = [urun(1)], tedarikci = 'Örnek Tedarik', not = '' }: Siparis = {}) {
  useAppStore.setState({ userRole: rol });
  render(
    <ToastProvider>
      <PurchasingModule currentLanguage="tr" isAuthenticated userRole={rol} inventory={urunler} orders={[]} />
    </ToastProvider>,
  );
  await act(async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); });
  fireEvent.click(screen.getByRole('button', { name: 'Yeni Satınalma Emri' }));
  fireEvent.change(screen.getByPlaceholderText('Tedarikçi adı girin veya arayın...'), { target: { value: tedarikci } });
  const izgara = [...document.querySelectorAll('button')].filter(b => b.textContent?.includes('SKU: ORN-'));
  expect(izgara).toHaveLength(urunler.length);
  act(() => { for (const b of izgara) fireEvent.click(b); });
  if (not) fireEvent.change(screen.getByPlaceholderText('Sipariş notları...'), { target: { value: not } });
}

const gonderDugmesi = () => screen.getByRole('button', { name: 'Onaya Gönder' });
const gonder = async () => { await act(async () => { fireEvent.click(gonderDugmesi()); }); };
const pencereAcik = () => screen.queryByPlaceholderText('Sipariş notları...') !== null;
type Govde = Record<string, unknown> & { istekKimligi: string };
function govde(i = 0): Govde {
  const [adres, secenek] = h.authFetch.mock.calls[i] as [string, { method: string; body: string }];
  expect(adres).toBe('/api/satin-alma/siparis');
  expect(secenek.method).toBe('POST');
  return JSON.parse(secenek.body) as Govde;
}
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

describe('PM2 — sipariş açma gövdesi ve pencere davranışı', () => {
  it.each([UserRole.Admin, UserRole.Manager, UserRole.Purchasing, UserRole.Logistics])(
    '%s: gövde TAM listedir; genel yoldan yazım yok; başarı bildirimi pencere kapandıktan sonra belgededir', async rol => {
      await doldur({ rol, not: 'Deneme notu' });
      expect(screen.queryByText('Yönetici onayına gönderilecek')).toBeNull();
      await gonder();
      expect(h.authFetch).toHaveBeenCalledTimes(1);
      const g = govde();
      expect(g).toStrictEqual({
        supplier: 'Örnek Tedarik', items: [{ id: 'u1', name: 'Örnek Ürün 1', sku: 'ORN-1', quantity: 1, purchasePrice: 7 }],
        expectedDate: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/), notes: 'Deneme notu', istekKimligi: expect.stringMatching(UUID),
      });
      expect(SatinAlmaSiparisGovdesi.safeParse(g).success).toBe(true);
      expect(setDoc).not.toHaveBeenCalled();
      expect(addDoc).not.toHaveBeenCalled();
      expect(updateDoc).not.toHaveBeenCalled();
      expect(pencereAcik()).toBe(false);
      expect(screen.getByText(BASARI_ILETISI)).toBeInTheDocument();
    });

  it('uçuşta düğmeler pasif; çift tıklamada TEK istek', async () => {
    let coz: (v: unknown) => void = () => {};
    h.authFetch.mockImplementation(() => new Promise(r => { coz = r; }));
    await doldur();
    // Aynı `act` içinde iki tıklama: araya yeniden çizim girmez (düğme henüz pasifleşmemiştir).
    await act(async () => { const d = gonderDugmesi(); fireEvent.click(d); fireEvent.click(d); });
    expect(h.authFetch).toHaveBeenCalledTimes(1);
    expect(gonderDugmesi()).toBeDisabled();
    expect(screen.getByRole('button', { name: 'İptal' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Pencereyi kapat' })).toBeDisabled();
    await act(async () => { coz(BASARILI()); });
    expect(pencereAcik()).toBe(false);
    expect(h.authFetch).toHaveBeenCalledTimes(1);
  });

  it('istek başarısızsa pencere ve form kalır, sunucunun iletisi pencerededir; yeniden deneme AYNI istekKimligi ile gider', async () => {
    h.authFetch.mockImplementation(async () => yanit(500, { success: false, error: 'Deneme hatası' }));
    await doldur({ not: 'Deneme notu' });
    await gonder();
    expect(pencereAcik()).toBe(true);
    expect(within(gonderDugmesi().parentElement as HTMLElement).getByText('Deneme hatası')).toBeInTheDocument();
    expect(screen.queryByText(BASARI_ILETISI)).toBeNull();
    expect(screen.getByDisplayValue('Deneme notu')).toBeInTheDocument();
    expect(gonderDugmesi()).not.toBeDisabled();
    h.authFetch.mockImplementation(async () => BASARILI());
    await gonder();
    expect(h.authFetch).toHaveBeenCalledTimes(2);
    expect(govde(1).istekKimligi).toBe(govde(0).istekKimligi);
    expect(pencereAcik()).toBe(false);
  });

  it('pencere kapatılıp yeniden açılınca istekKimligi YENİDİR', async () => {
    h.authFetch.mockImplementation(async () => yanit(500, { success: false, error: 'Deneme hatası' }));
    await doldur();
    await gonder();
    fireEvent.click(screen.getByRole('button', { name: 'İptal' }));
    expect(pencereAcik()).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Yeni Satınalma Emri' }));
    fireEvent.change(screen.getByPlaceholderText('Tedarikçi adı girin veya arayın...'), { target: { value: 'Örnek Tedarik' } });
    fireEvent.click([...document.querySelectorAll('button')].find(b => b.textContent?.includes('SKU: ORN-')) as HTMLElement);
    await gonder();
    expect(govde(1).istekKimligi).toMatch(UUID);
    expect(govde(1).istekKimligi).not.toBe(govde(0).istekKimligi);
  });
});
