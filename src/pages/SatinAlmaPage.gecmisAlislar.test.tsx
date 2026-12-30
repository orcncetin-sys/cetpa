/**
 * SatinAlmaPage.gecmisAlislar.test.tsx — geçmiş alışların sayfa bağlantısı (şartname satin-alma-gecmis-alislar v2.1, § 3
 * «Bağlantı (SAP)», GA2b / GA10; 2026-12-30). GERÇEK `SatinAlmaPage` çizilir; `PurchasingModule` sahtedir, aldığı iki prop okunur.
 * Fatura listesi ve cari listesi ortak sahte dinleyiciden gelir. Veri uydurmadır.
 */
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, act } from '@testing-library/react';
import SatinAlmaPage from './SatinAlmaPage';
import type { GecmisAlisSatiri } from '../utils/satinAlma/gecmisAlislar';
import { sifirla, koleksiyonAyarla } from '../hooks/useArkaPlanIsi.testDuzenegi';

const modul = vi.hoisted(() => ({ prop: null as null | { gecmisAlislar?: unknown; gecmisAlisYetkisiz?: boolean } }));

vi.mock('../lib/dbClient', async () => ({
  ...(await import('../hooks/useArkaPlanIsi.testDuzenegi')).dbClientSahtesi,
  addDoc: vi.fn(() => Promise.resolve({ id: 'yeni' })), updateDoc: vi.fn(() => Promise.resolve()),
  deleteDoc: vi.fn(() => Promise.resolve()), serverTimestamp: () => 's',
}));
vi.mock('../components/PurchasingModule', () => ({
  default: (p: { gecmisAlislar?: unknown; gecmisAlisYetkisiz?: boolean }) => { modul.prop = p; return null; },
}));
vi.mock('../components/SatinAlmaAjaniPanel', () => ({ default: () => null }));

const bekle = async () => { await act(async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); }); };

function oge(userRole: string | null) {
  const temel: Record<string, unknown> = {
    currentLanguage: 'tr', canAccess: () => true, hasFullAccess: () => true, user: { uid: 'u1' }, userRole,
    orders: [], inventory: [], suppliers: SUPPLIERS, companyId: sirket, exchangeRates: null, fmtKpi: (v: number) => String(v),
    kpiCurrency: 'TRY', purchasingSubTab: 'pos', apPurchaseOrders: [], quickPOProduct: null,
  };
  const ozellikler = new Proxy(temel, { get: (t, k) => (k in t ? t[k as string] : () => {}) }) as unknown as React.ComponentProps<typeof SatinAlmaPage>;
  return <React.Suspense fallback={null}><SatinAlmaPage {...ozellikler} /></React.Suspense>;
}
const SUPPLIERS: never[] = [];
let sirket = 'ornek-sirket';

async function ciz(userRole: string | null) {
  const sonuc = render(oge(userRole));
  await bekle();
  await vi.waitFor(() => expect(modul.prop).not.toBeNull());
  return { yenile: async (r: string | null) => { sonuc.rerender(oge(r)); await bekle(); } };
}
const satirlar = () => modul.prop?.gecmisAlislar as GecmisAlisSatiri[] | undefined;

beforeEach(() => {
  sifirla();
  sirket = 'ornek-sirket';
  // jsdom `scrollTo` taşımıyor (sayfanın mobil sekme barı çağırıyor).
  Element.prototype.scrollTo = () => {};
  modul.prop = null;
  // Cari TEDARİKÇİ tiplidir: ad haritası tipe göre süzülürse ad yerine cari kodu basılır.
  koleksiyonAyarla('leads', [{ id: 'l1', veri: { companyId: 'ornek-sirket', type: 'Supplier', mikroCariKod: 'ORNEK-CARI-1', company: 'Örnek Tedarik' } }]);
  koleksiyonAyarla('mikroFaturalar', [{
    id: 'f1', veri: { cha_evrak_tip: 0, cha_cinsi: 6, cha_tip: 1, cha_kod: 'ORNEK-CARI-1', cha_tarihi: '2026-12-01', cha_meblag: 1200, cha_evrakno_seri: 'ORN', cha_evrakno_sira: 1 },
  }]);
});

describe('SatinAlmaPage → PurchasingModule: geçmiş alışlar', () => {
  it.each(['Admin', 'Manager', 'Accounting'])('%s: fatura listesinden türetilen satır tedarikçi adıyla geçer', async rol => {
    await ciz(rol);
    expect(satirlar()?.map(s => [s.id, s.tedarikci, s.tutar])).toEqual([['f1', 'Örnek Tedarik', 1200]]);
    expect(modul.prop?.gecmisAlisYetkisiz).toBe(false);
  });

  it.each(['Purchasing', 'Logistics', null])('%s: fatura okuyamayan rolde liste boş ve yetkisiz bayrağı açık', async rol => {
    await ciz(rol);
    expect(satirlar()).toEqual([]);
    expect(modul.prop?.gecmisAlisYetkisiz).toBe(true);
  });

  it('ekrandaki rol değişince (rol simülasyonu) kapı yeniden sorulur', async () => {
    const { yenile } = await ciz('Admin');
    expect(satirlar()).toHaveLength(1);
    await yenile('Purchasing');
    expect(satirlar()).toEqual([]);
    expect(modul.prop?.gecmisAlisYetkisiz).toBe(true);
    await yenile('Accounting');
    expect(satirlar()).toHaveLength(1);
    expect(modul.prop?.gecmisAlisYetkisiz).toBe(false);
  });

  it('veri değişmeden yeniden çizimde satırlar yeniden türetilmez', async () => {
    const { yenile } = await ciz('Admin');
    const ilk = satirlar();
    expect(ilk).toHaveLength(1);
    await yenile('Admin');
    expect(satirlar()).toBe(ilk);
  });

  it('cari listesi faturalardan SONRA gelirse satır tedarikçi adını alır', async () => {
    koleksiyonAyarla('leads', []);
    const { yenile } = await ciz('Admin');
    expect(satirlar()?.map(s => s.tedarikci)).toEqual(['ORNEK-CARI-1']);
    // Sahte dinleyici yalnız abonelikte yayınlar: şirket kimliği değişince cari aboneliği yeniden kurulur, fatura listesi aynı kalır.
    koleksiyonAyarla('leads', [{ id: 'l1', veri: { type: 'Supplier', mikroCariKod: 'ORNEK-CARI-1', company: 'Örnek Tedarik' } }]);
    sirket = 'ornek-sirket-2';
    await yenile('Admin');
    expect(satirlar()?.map(s => s.tedarikci)).toEqual(['Örnek Tedarik']);
  });
});
