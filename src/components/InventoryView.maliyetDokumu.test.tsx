// @vitest-environment jsdom
/**
 * InventoryView.maliyetDokumu.test.tsx — Stok ekranındaki «Maliyet dökümü» düğmesi (08.12.2026).
 * Düğme sunucu ucunun kuralıyla (`mikroFaturalar` OKUMA: Yönetici, Müdür, Muhasebe) çizilir; geçemeyen rolde çizilmez, istek atılmaz.
 * Tıklama `GET /api/reports/stok-maliyet-dokumu`'yu çağırır, TEK dosyayı indirir (SK8) ve sonucu ekranda söyler; hata sessiz kalmaz.
 * Bant yalnız VERİYE BAĞLI uyarıları sayar: kalıcı uyarı sayısını sunucu verir (`bilgi.kaliciUyariSayisi`), ekranda sabit yok.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { UserRole } from '../types';
import { useAppStore } from '../store/appStore';
import { isAllowed } from '../lib/rbac';

const authFetch = vi.fn();
vi.mock('../services/authFetch', () => ({ authFetch: (...a: unknown[]) => authFetch(...a) }));
vi.mock('../lib/dbClient', async () => ({
  ...(await import('../hooks/useArkaPlanIsi.testDuzenegi')).dbClientSahtesi,
  addDoc: vi.fn(), updateDoc: vi.fn(), deleteDoc: vi.fn(), setDoc: vi.fn(), serverTimestamp: () => 'TS',
  getDocs: vi.fn(() => Promise.resolve({ docs: [], empty: true, size: 0 })), incrementField: vi.fn(),
}));
vi.mock('./MikroPushButton', () => ({ default: () => null }));
vi.mock('../services/auditLog', () => ({ logAudit: vi.fn() }));
const indir = vi.fn();
vi.mock('../utils/stokMaliyetCsv', async (asil) => ({ ...(await asil<typeof import('../utils/stokMaliyetCsv')>()), stokMaliyetDokumuIndir: (...a: unknown[]) => indir(...a) }));

import InventoryView from './InventoryView';

const YOL = '/api/reports/stok-maliyet-dokumu';
const URUN = { id: 'u1', name: 'DYO Boya 15 L', sku: 'DYO-15', category: 'Boya', stockLevel: 3, lowStockThreshold: 10, price: 900, prices: {} };
const DOKUM = {
  success: true, satirlar: [], depolar: [],
  bilgi: { dokumdekiKart: 181, stokDegeriToplami: 1250000.5, uyarilar: ['a', 'b', 'c', 'd'], kaliciUyariSayisi: 3 },
};
const yanit = (govde: unknown, ok = true, status = 200) => Promise.resolve({ ok, status, json: () => Promise.resolve(govde) });
const ciz = (rol: UserRole) => {
  useAppStore.setState({ userRole: rol });
  return render(
    <InventoryView inventory={[URUN] as never} categories={['Boya']} selectedCategory="all" setSelectedCategory={() => {}} currentT={{}} currentLanguage="tr"
      inventoryMovements={[]} warehouses={[]} />,
  );
};
const dugme = () => screen.queryByRole('button', { name: /Maliyet dökümü/ });
const istekler = () => authFetch.mock.calls.filter(c => c[0] === YOL);

beforeEach(() => { authFetch.mockReset(); indir.mockReset(); authFetch.mockImplementation(() => yanit(DOKUM)); });
afterEach(cleanup);

describe('Stok ekranı · Maliyet dökümü düğmesi', () => {
  it('her rolde: düğme ⇔ `mikroFaturalar` okuma kuralı (Yönetici, Müdür, Muhasebe); geçemeyen rolde istek de yok', () => {
    const gecen: string[] = [];
    for (const rol of Object.values(UserRole)) {
      ciz(rol);
      const var_ = dugme() !== null;
      expect(var_, rol).toBe(isAllowed(rol, 'mikroFaturalar', 'read'));
      if (var_) gecen.push(rol);
      cleanup();
    }
    expect(gecen.sort()).toEqual(['Accounting', 'Admin', 'Manager']);
    expect(istekler()).toEqual([]);   // çizmek istek atmaz
  });

  it('tıklama: uç bir kez çağrılır, indirme bir kez çağrılır, sonuç ekranda (kart sayısı, stok değeri, veriye bağlı uyarı sayısı)', async () => {
    ciz(UserRole.Accounting);
    const d = dugme();
    expect(d).not.toBeNull();
    if (d) fireEvent.click(d);
    await waitFor(() => expect(indir).toHaveBeenCalledTimes(1));
    expect(istekler()).toHaveLength(1);
    expect(indir.mock.calls[0][0]).toMatchObject({ bilgi: { dokumdekiKart: 181 } });
    expect(indir.mock.calls[0][1]).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    const bant = await screen.findByText(/Maliyet dökümü indirildi/);
    expect(bant.textContent).toContain('181 kart');
    expect(bant.textContent).toContain('1.250.000,50');
    expect(bant.textContent).toContain('1 uyarı dosyanın başındaki «Bilgi» bölümünde');
    expect(bant.textContent).not.toContain('iki dosya');
  });

  it('sunucu hatası sessiz kalmaz: hata metni ekranda, dosya İNDİRİLMEZ', async () => {
    authFetch.mockImplementation(() => yanit({ success: false, error: 'Stok maliyet dökümü üretilemedi.' }, false, 500));
    ciz(UserRole.Admin);
    const d = dugme(); if (d) fireEvent.click(d);
    expect((await screen.findByText(/Maliyet dökümü alınamadı/)).textContent).toContain('Stok maliyet dökümü üretilemedi.');
    expect(indir).not.toHaveBeenCalled();
  });

  it('biçimi tutmayan 200 yanıtı döküm sayılmaz (boş dosya indirilmez); ağ hatası da söylenir', async () => {
    authFetch.mockImplementation(() => yanit({ success: true }));
    ciz(UserRole.Manager);
    let d = dugme(); if (d) fireEvent.click(d);
    expect(await screen.findByText(/Maliyet dökümü alınamadı: HTTP 200/)).not.toBeNull();
    expect(indir).not.toHaveBeenCalled();
    cleanup();
    authFetch.mockImplementation(() => Promise.reject(new Error('ağ')));
    ciz(UserRole.Manager);
    d = dugme(); if (d) fireEvent.click(d);
    expect(await screen.findByText('Maliyet dökümü alınamadı: sunucuya ulaşılamadı.')).not.toBeNull();
  });
});

describe('Stok ekranı · Maliyet dökümü düğmesi · çift tıklama ve uyarı sayısı', () => {
  it('art arda iki tıklama: TEK istek, TEK indirme; istek sürerken düğme kapalı', async () => {
    let coz: (v: unknown) => void = () => {};
    authFetch.mockImplementation((yol: unknown) => (yol === YOL ? new Promise(r => { coz = r; }) : yanit(DOKUM)));
    ciz(UserRole.Accounting);
    const d = dugme() as HTMLButtonElement;
    fireEvent.click(d); fireEvent.click(d);
    expect(istekler()).toHaveLength(1);
    expect(d.disabled).toBe(true);
    coz(await yanit(DOKUM));
    await waitFor(() => expect(indir).toHaveBeenCalledTimes(1));
    expect(istekler()).toHaveLength(1);
  });

  it('yalnız kalıcı uyarılar varken bantta uyarı sayısı YAZILMAZ («0 uyarı» yok); sayı kalıcıları DÜŞEREK verilir', async () => {
    authFetch.mockImplementation(() => yanit({ ...DOKUM, bilgi: { ...DOKUM.bilgi, uyarilar: ['a', 'b', 'c'] } }));
    ciz(UserRole.Accounting);
    let d = dugme(); if (d) fireEvent.click(d);
    expect((await screen.findByText(/Maliyet dökümü indirildi/)).textContent).not.toContain('uyarı');
    cleanup();
    authFetch.mockImplementation(() => yanit({ ...DOKUM, bilgi: { ...DOKUM.bilgi, uyarilar: ['a', 'b', 'c', 'd', 'e', 'f', 'g'] } }));
    ciz(UserRole.Accounting);
    d = dugme(); if (d) fireEvent.click(d);
    expect((await screen.findByText(/Maliyet dökümü indirildi/)).textContent).toContain(' · 4 uyarı dosyanın başındaki «Bilgi» bölümünde');
  });
});
