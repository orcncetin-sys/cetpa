/**
 * useReportsData.raporPdf.test.ts — satış raporu CETPA rapor biçiminde (şartname «CETPA rapor kabuğu» § 2, RK7, RK8).
 * GERÇEK `useReportsData` kurulur, `exportPDF()` çağrılır; gerçek jsPDF'e basılan metin ölçülür. Veri uydurmadır.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { renderHook, act, cleanup } from '@testing-library/react';
import { format } from 'date-fns';
import { translations } from '../../translations';
import { kayit, basilanMetin, raporPdfKaydiKur, ornekLogoTaklidi } from '../../test/raporPdfKaydi';
import type { Order } from '../../types';

vi.mock('../../firebase', () => ({ db: {}, auth: { currentUser: null } }));
vi.mock('../../lib/dbClient', async (asil) => ({ ...(await asil<typeof import('../../lib/dbClient')>()), onSnapshot: () => () => {} }));

import { useReportsData } from './useReportsData';
import { raporSiparisleri } from '../../test/raporSozlesmesi.testDuzenegi';

raporPdfKaydiKur();
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const DURUMLAR: Order['status'][] = ['Pending', 'Processing', 'Shipped', 'Delivered', 'Cancelled'];
const sip = (i: number): Order =>
  ({ id: `s${i}`, customerName: `Örnek Müşteri ${i}`, totalPrice: 2000 + i + 0.25, status: DURUMLAR[i % 5], createdAt: '2026-03-10T12:00:00.000Z', lineItems: [] }) as unknown as Order;

async function indir(orders: Order[], ornek = '') {
  // Özellikler çizimler arasında AYNI nesne: her çizimde yeni `employees` dizisi, hook'un etkisini sonsuz döngüye sokar.
  const ozellikler = { ...raporSiparisleri(orders), inventory: [], exchangeRates: null, currentT: translations.tr as unknown as Record<string, string>, currentLanguage: 'tr', employees: [] };
  const { result } = renderHook(() => useReportsData(ozellikler));
  ornekLogoTaklidi();
  kayit.ornek = ornek;
  await act(async () => { await result.current.exportPDF(); });
}

describe('Satış raporu PDF — CETPA rapor biçimi', () => {
  it('60 kayıt: üst bilgi, giriş, Türkçe durum, «TL», ikinci sayfada başlık, tek alt bilgi, eski dosya adı', async () => {
    await indir(Array.from({ length: 60 }, (_, i) => sip(i + 1)), 'satis-raporu.pdf');
    const metin = basilanMetin();
    for (const beklenen of ['Satış Raporu', 'Satış raporu', '60 kayıt. Kaynak: CETPA uygulaması siparişleri ve bu yılın Mikro satış faturaları.',
      'Bekliyor', 'Hazırlanıyor', 'Kargoda', 'Teslim Edildi', 'İptal Edildi', '2.001,25 TL', '10.03.2026',
      'ÇETPA · Satış Raporu · Şirket içi, gizli', 'Sayfa 1 / 2', 'Sayfa 2 / 2']) expect(metin).toContain(beklenen);
    expect(metin).not.toMatch(/Pending|Processing|Shipped|Delivered|Cancelled|İşleniyor|Kargolandı|₺|cetpa\.com\.tr|CETPA Satış Raporu/);
    expect(kayit.yazilar.filter(y => y.metin === translations.tr.customer).map(y => y.sayfa)).toEqual([1, 2]);
    expect(kayit.ad).toBe(`cetpa-rapor-${format(new Date(), 'dd-MM-yyyy')}.pdf`);
  });

  it('çok uzun müşteri unvanı durumu ve tutarı alt satıra kaydırmaz', async () => {
    await indir([{ ...sip(3), customerName: 'ÖRNEK YAPI MALZEMELERİ SANAYİ VE TİCARET '.repeat(6).trim(), totalPrice: 1234567.89 }]);
    const yazilar = kayit.yazilar.map(y => y.metin);
    expect(yazilar).toContain('1.234.567,89 TL');
    expect(yazilar).toContain('Teslim Edildi');
  });

  it('durumu olmayan sipariş üreticiyi düşürmez; durum «—»', async () => {
    await indir([{ ...sip(1), status: undefined as unknown as Order['status'] }]);
    expect(kayit.ad).not.toBe('');
    expect(kayit.yazilar.map(y => y.metin)).toContain('—');
  });
});
