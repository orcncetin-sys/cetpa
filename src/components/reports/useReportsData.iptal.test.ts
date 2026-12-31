/**
 * useReportsData.iptal.test.ts — kancanın iki listesi (şartname «iptal raporlar» IR2 / IR3): durum dağılımı ve sipariş dökümü PDF'i
 * HAM listeden, sipariş sayısı / ciro / ortalama / satış trendi iptalsiz listeden. Gerçek `useReportsData`, gerçek jsPDF. Veri uydurmadır.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { renderHook, act, cleanup } from '@testing-library/react';
import { translations } from '../../translations';
import { kayit, basilanMetin, raporPdfKaydiKur, ornekLogoTaklidi } from '../../test/raporPdfKaydi';
import { raporSiparisleri } from '../../test/raporSozlesmesi.testDuzenegi';
import type { Order } from '../../types';

vi.mock('../../firebase', () => ({ db: {}, auth: { currentUser: null } }));
vi.mock('../../lib/dbClient', async (asil) => ({ ...(await asil<typeof import('../../lib/dbClient')>()), onSnapshot: () => () => {} }));

import { useReportsData } from './useReportsData';

raporPdfKaydiKur();
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const sip = (id: string, totalPrice: number, status: Order['status']): Order =>
  ({ id, customerName: `Örnek ${id}`, totalPrice, status, createdAt: '2026-03-10T12:00:00.000Z', lineItems: [] }) as unknown as Order;
const LISTE = [sip('a', 1000, 'Delivered'), sip('b', 3000, 'Pending'), sip('c', 5000, 'Cancelled')];

function kur(orders: Order[]) {
  // Özellikler çizimler arasında AYNI nesne (yoksa hook'un etkisi sonsuz döngüye girer).
  const ozellikler = { ...raporSiparisleri(orders), inventory: [], exchangeRates: null, currentT: translations.tr as unknown as Record<string, string>, currentLanguage: 'tr', employees: [] };
  return renderHook(() => useReportsData(ozellikler)).result;
}

describe('useReportsData — iptal sipariş (iki liste)', () => {
  it('durum dağılımı iptali sayar; sayı, ciro, ortalama ve satış trendi saymaz', () => {
    const c = kur(LISTE).current;
    expect(c.ordersByStatus).toEqual({ Delivered: 1, Pending: 1, Cancelled: 1 });
    expect(c.statusChartData.map(d => [d.name, d.value]).sort()).toEqual([['Cancelled', 1], ['Delivered', 1], ['Pending', 1]]);
    expect([c.totalOrders, c.totalRevenueTRY, c.avgOrderValueTRY]).toEqual([2, 4000, 2000]);
    expect(c.trendData.map(g => g.value)).toEqual([4000]);
    expect(c.tumSiparisler).toHaveLength(3);
  });

  it('sipariş dökümü PDF\'i iptali de basar; «N kayıt» dökümün sayısıdır', async () => {
    const sonuc = kur(LISTE);
    ornekLogoTaklidi();
    await act(async () => { await sonuc.current.exportPDF(); });
    const metin = basilanMetin();
    for (const beklenen of ['3 kayıt.', 'İptal Edildi', '5.000,00 TL', 'Örnek c']) expect(metin).toContain(beklenen);
    expect(kayit.ad).not.toBe('');
  });
});
