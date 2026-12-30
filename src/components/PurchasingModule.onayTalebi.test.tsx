/**
 * PurchasingModule.onayTalebi.test.tsx — Satın alma penceresinin ONAY dalı (şartname `.wf/SARTNAME-onay-c1-cekirdek.md` § 1.6 SA1).
 *
 * GERÇEK `PurchasingModule`, gerçek `ToastProvider` ve gerçek istemci (`services/onayIstemcisi`); sahte olan yalnız `authFetch`
 * ve veri katmanı. Veriler uydurmadır.
 */
import { createElement, type MouseEventHandler, type ReactNode } from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, act, within } from '@testing-library/react';
import PurchasingModule from './PurchasingModule';
import { ToastProvider } from './Toast';
import { useAppStore } from '../store/appStore';
import { UserRole, type InventoryItem } from '../types';
import { sifirla } from '../hooks/useArkaPlanIsi.testDuzenegi';

const h = vi.hoisted(() => ({ authFetch: vi.fn() }));
vi.mock('../services/authFetch', () => ({ authFetch: (...a: unknown[]) => h.authFetch(...a) }));
vi.mock('../lib/dbClient', async () => {
  const sahte = (await import('../hooks/useArkaPlanIsi.testDuzenegi')).dbClientSahtesi;
  return {
    ...sahte,
    doc: (dbVeyaRef: unknown, coll?: string, id?: string) => coll === undefined
      ? { type: 'doc' as const, coll: 'purchaseOrders', id: 'po-deneme-0001', path: 'purchaseOrders/po-deneme-0001' }
      : sahte.doc(dbVeyaRef, coll, id ?? ''),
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
const BASARILI = () => yanit(200, { success: true, id: 'talep-1' });
const BASARI_ILETISI = '✓ Talep yönetici onayına gönderildi!';

beforeEach(() => {
  sifirla();
  h.authFetch.mockReset();
  h.authFetch.mockImplementation(async () => BASARILI());
});

const urun = (i: number, ad = `Örnek Ürün ${i}`) => ({ id: `u${i}`, name: ad, sku: `ORN-${i}`, stockLevel: 1, price: 10 }) as unknown as InventoryItem;

interface Siparis { rol?: UserRole; urunler?: InventoryItem[]; tedarikci?: string; not?: string }
/** Pencereyi açar, formu doldurur; göndermez. */
async function doldur({ rol = UserRole.Sales, urunler = [urun(1)], tedarikci = 'Örnek Tedarik', not = '' }: Siparis = {}) {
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
type Govde = { type: string; title: string; description: string; priority: string; amount: number; payload: Record<string, string | number> };
function govde(): Govde {
  expect(h.authFetch).toHaveBeenCalledTimes(1);
  const [adres, secenek] = h.authFetch.mock.calls[0] as [string, { method: string; body: string }];
  expect(adres).toBe('/api/onay/talep');
  expect(secenek.method).toBe('POST');
  return JSON.parse(secenek.body) as Govde;
}
const bayt = (v: unknown) => new TextEncoder().encode(JSON.stringify(v)).length;
const yalnizVekil = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

describe('SA1 — onay talebi gövdesi ve pencere davranışı', () => {
  it.each([UserRole.Sales, UserRole.Logistics])('%s: gövde TAM listedir; başarı bildirimi pencere kapandıktan sonra belgededir', async rol => {
    await doldur({ rol, not: 'Deneme notu' });
    await gonder();
    const g = govde();
    expect(Object.keys(g).sort()).toEqual(['amount', 'description', 'payload', 'priority', 'title', 'type']);
    expect(g).toMatchObject({ type: 'purchase_order', title: 'Satınalma Talebi: Örnek Tedarik (1 kalem)', priority: 'low', amount: 7 });
    expect(Object.keys(g.payload).sort()).toEqual(['expectedDate', 'items', 'notes', 'orderNumber', 'supplier', 'totalAmount']);
    expect(g.payload).toMatchObject({ supplier: 'Örnek Tedarik', notes: 'Deneme notu', items: JSON.stringify(['Örnek Ürün 1 x1']) });
    expect(pencereAcik()).toBe(false);
    expect(screen.getByText(BASARI_ILETISI)).toBeInTheDocument();
  });

  it('300 kalemli, uzun notlu sipariş: kalemler sondan kırpılır, «… +N kalem» eklenir, ölçü UTF-8 bayttır', async () => {
    const urunler = Array.from({ length: 300 }, (_, i) => urun(i, `Şğüöçİ ${'ğ'.repeat(120)} ${i}`));
    await doldur({ urunler, not: 'ş'.repeat(6000) });
    await gonder();
    const g = govde();
    const kalemler = JSON.parse(g.payload.items as string) as string[];
    const son = /^… \+(\d+) kalem$/.exec(kalemler[kalemler.length - 1]);
    expect(son).not.toBeNull();
    expect(kalemler.length - 1 + Number(son?.[1])).toBe(300);
    expect(kalemler.length).toBeGreaterThan(2);
    expect(kalemler.slice(0, -1)).toEqual(urunler.slice(0, kalemler.length - 1).map(u => `${u.name} x1`));
    expect(bayt(g.payload)).toBeLessThanOrEqual(32768);
    // Sığan en uzun önek: bir kalem daha eklenseydi sınır aşılırdı.
    const biriDaha = [...urunler.slice(0, kalemler.length).map(u => `${u.name} x1`), `… +${300 - kalemler.length} kalem`];
    expect(bayt({ ...g.payload, items: JSON.stringify(biriDaha) })).toBeGreaterThan(32768);
    expect(g.payload.notes).toBe('ş'.repeat(4000));
    expect(g.description).toHaveLength(4000);
  }, 30_000);

  it('yalnız notu çok uzun sipariş: kalemlere dokunulmaz', async () => {
    await doldur({ urunler: [urun(1), urun(2)], not: 'n'.repeat(40_000) });
    await gonder();
    const g = govde();
    expect(g.payload.items).toBe(JSON.stringify(['Örnek Ürün 1 x1', 'Örnek Ürün 2 x1']));
    expect(g.payload.notes).toBe('n'.repeat(4000));
    expect(g.description).toHaveLength(4000);
    expect(bayt(g.payload)).toBeLessThanOrEqual(32768);
  });

  it('sınıra denk gelen emoji bölünmez (title, supplier, notes, description)', async () => {
    // Başlıkta «Satınalma Talebi: » 18 birimdir: 181 harften sonraki emoji 200. birimin üstüne oturur.
    const tedarikci = `${'a'.repeat(181)}😀${'b'.repeat(16)}😀fazlası`;
    // Açıklamada notun önü sabittir; emoji 3999. birimde başlar.
    const onEk = `Tedarikçi: ${tedarikci} · Toplam: `;
    await doldur({ tedarikci, not: `${'c'.repeat(3999)}😀son` });
    await gonder();
    const g = govde();
    expect(g.title).toBe(`Satınalma Talebi: ${'a'.repeat(181)}`);
    expect(g.payload.supplier).toBe(`${'a'.repeat(181)}😀${'b'.repeat(16)}`);
    expect((g.payload.supplier as string)).toHaveLength(199);
    expect(g.payload.notes).toBe('c'.repeat(3999));
    expect(g.description.startsWith(onEk)).toBe(true);
    expect(g.description.length).toBeLessThanOrEqual(4000);
    for (const m of [g.title, g.description, g.payload.supplier as string, g.payload.notes as string]) expect(m).not.toMatch(yalnizVekil);
  });

  it('uçuşta düğme pasif; çift tıklamada TEK istek', async () => {
    let coz: (v: unknown) => void = () => {};
    h.authFetch.mockImplementation(() => new Promise(r => { coz = r; }));
    await doldur();
    // Aynı `act` içinde iki tıklama: araya yeniden çizim girmez (düğme henüz pasifleşmemiştir).
    await act(async () => { const d = gonderDugmesi(); fireEvent.click(d); fireEvent.click(d); });
    expect(h.authFetch).toHaveBeenCalledTimes(1);
    expect(gonderDugmesi()).toBeDisabled();
    await act(async () => { coz(BASARILI()); });
    expect(pencereAcik()).toBe(false);
    expect(h.authFetch).toHaveBeenCalledTimes(1);
  });

  it('istek başarısızsa pencere açık kalır, ileti pencerededir, başarı bildirimi yoktur ve yeniden denenebilir', async () => {
    h.authFetch.mockImplementation(async () => yanit(500, { success: false, error: 'Deneme hatası' }));
    const konsol = vi.spyOn(console, 'error').mockImplementation(() => {});
    await doldur({ not: 'Deneme notu' });
    await gonder();
    expect(pencereAcik()).toBe(true);
    expect(within(gonderDugmesi().parentElement as HTMLElement).getByText('Hata oluştu. Tekrar deneyin.')).toBeInTheDocument();
    expect(screen.queryByText(BASARI_ILETISI)).toBeNull();
    expect(screen.getByDisplayValue('Deneme notu')).toBeInTheDocument();
    expect(gonderDugmesi()).not.toBeDisabled();
    h.authFetch.mockImplementation(async () => BASARILI());
    await gonder();
    expect(h.authFetch).toHaveBeenCalledTimes(2);
    expect(pencereAcik()).toBe(false);
    konsol.mockRestore();
  });
});
