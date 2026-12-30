/**
 * CRMPage.iliskiliSiparisler.test.tsx — cari ayrıntısının «İlişkili Siparişler» bölümü ve CRM sipariş tablosu
 * (şartname «CRM İlişkili Siparişler» v2.1, 30.12.2026; IS1–IS5).
 *
 *   • Numara ve tarih kaynaktan bağımsız okunur (`gorunenSiparisNo` / `siparisTarih`); Mikro siparişi «Bilinmeyen Tarih» basmaz.
 *   • «Ödenen» / «Bekleyen» yalnız tahsilatı uygulamada izlenen siparişlerden; izlenmeyenler notta sayılır.
 *   • Kartın ödeme rozeti izlenmeyen siparişte çizilmez.
 *
 * Test verisi uydurmadır. Ağır ve ilgisiz alt bileşenler boş çizilir (CRMPage.mfKaynaksiz.test.tsx kalıbı).
 */
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, act, cleanup, fireEvent } from '@testing-library/react';
import { UserRole, type Lead, type Order } from '../types';
import { MF_KAYNAGI } from '../lib/mfKaynagi';
import { translations } from '../translations';
import { useAppStore } from '../store/appStore';
import CRMPage from './CRMPage';

vi.mock('../firebase', () => ({
  db: {}, storage: {},
  auth: { currentUser: { uid: 'u-1', getIdToken: async () => 'belirtec' }, onAuthStateChanged: () => () => {} },
}));
vi.mock('../lib/dbClient', async (asil) => {
  const a = await asil<typeof import('../lib/dbClient')>();
  return { ...a, onSnapshot: vi.fn(() => () => {}) };
});
vi.mock('../components/CariEkstrePanel', () => ({ default: () => null }));
vi.mock('../components/MutabakatPanel', () => ({ default: () => null }));
vi.mock('../components/DealerCommissionPanel', () => ({ default: () => null }));
vi.mock('../components/AccountingModule', () => ({ default: () => null }));
vi.mock('../components/B2BPortal', () => ({ default: () => null }));
vi.mock('../components/SatisAjaniPanel', () => ({ default: () => null }));
vi.mock('../components/AIInlineNudge', () => ({ default: () => null }));

const MUSTERI = { id: 'aday-1', name: 'Detay Müşteri', company: 'Detay Ltd.', status: 'Qualified' } as unknown as Lead;
const siparis = (ek: Record<string, unknown>): Order => ({
  status: 'Delivered', customerName: 'Detay Müşteri', customerType: 'B2B', lineItems: [], ...ek,
}) as unknown as Order;

/** Mikro faturasından türeyen sipariş: `syncedAt` / `shopifyOrderId` / `paid` YOK (eslemeFatura.ts). */
const mikro = (ek: Record<string, unknown> = {}): Order => siparis({
  id: 'mikrofat__A__-325', source: MF_KAYNAGI, orderNumber: 'MF-A325', createdAt: '2026-12-20T12:00:00.000Z', orderDate: '2026-12-20', totalPrice: 1000, ...ek,
});
const shopify = (ek: Record<string, unknown> = {}): Order => siparis({
  id: 'shp-1', shopifyOrderId: '#1001', syncedAt: '2026-12-10T12:00:00.000Z', totalPrice: 500, paid: false, ...ek,
});
const yerel = (ek: Record<string, unknown> = {}): Order => siparis({
  id: 'ord-1', orderNumber: 'ORD-7', createdAt: '2026-12-05T12:00:00.000Z', totalPrice: 700, paid: true, ...ek,
});
const KAYNAKSIZ = mikro({ id: 'mikrofat__A__-900', orderNumber: 'MF-A900', totalPrice: 4000, mfKaynaksiz: true, mfKaynaksizGoruldu: '2026-12-21T00:20:00.000Z' });

async function ac(crmTab: string, orders: Order[], selectedLead: Lead | null, dil: 'tr' | 'en' = 'tr'): Promise<HTMLElement> {
  useAppStore.setState({ userRole: UserRole.Admin, companyId: 'CETPA' });
  const bos = () => {};
  const { container } = render(
    <React.Suspense fallback={null}>
      <CRMPage
        crmTab={crmTab} setCrmTab={bos} monthlyTarget={0} monthlyTargets={{}} saveMonthlyTarget={bos}
        selectedLead={selectedLead} setSelectedLead={bos} hasFullAccess={() => true}
        currentLanguage={dil} currentT={translations[dil]} orders={orders} leads={[]} inventory={[]} exchangeRates={null} employees={[]}
        userRole={UserRole.Admin} user={{ uid: 'u-1', email: 'u@example.test' }} kpiCurrency="TRY" setKpiCurrency={bos}
        appQuotations={[]} activeTab="crm" darkMode={false} warehouses={[]} supportTickets={[]} commissionRules={[]} p549Iadeler={[]} contracts={[]}
        trackView={bos} setIsEditingLead={bos} setEmailCompose={bos} handleToggleOrderPaid={bos} openConfirm={bos} toast={bos}
        setActiveTab={bos} setIsAddingLead={bos} setSelectedOrder={bos} setIsAddingOrder={bos} logAuditAction={async () => {}}
      />
    </React.Suspense>,
  );
  await act(async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); });
  return container;
}
const ayrinti = (orders: Order[]) => ac('leads', orders, MUSTERI);
const tablo = (orders: Order[]) => ac('siparisler', orders, null);

/** Kart: numara başlığından satırın kendisi. */
const kart = (no: string): HTMLElement => {
  const k = screen.getByText(no).closest('div.p-4');
  if (!(k instanceof HTMLElement)) throw new Error(`kart yok: ${no}`);
  return k;
};
const rozet = (no: string): string | null =>
  Array.from(kart(no).querySelectorAll('button')).map(b => b.textContent?.trim() ?? '').find(t => t === '✓' || t === '⏳') ?? null;
/** Üstteki kutunun değeri: etiketin hemen önündeki <p>. */
const kutu = (etiket: 'Toplam Ciro' | 'Ödenen' | 'Bekleyen'): string => {
  const e = screen.getAllByText(etiket).find(x => x.tagName === 'P' && x.className.includes('text-[9px]'));
  if (!e) throw new Error(`kutu yok: ${etiket}`);
  return (e.previousElementSibling?.textContent ?? '').trim();
};
const tahsilatNotu = (kap: HTMLElement) => kap.querySelector('[data-tahsilat-notu]')?.textContent ?? null;
const tutarNotu = (kap: HTMLElement) => kap.querySelector('[data-tahsilat-tutar-notu]')?.textContent ?? null;
const notMetni = (n: number) => `${n} sipariş Mikro faturasından: tahsilat durumu Cari Ekstre'de.`;

/** Tablo satırları: [numara, tarih]. */
const satirlar = (kap: HTMLElement): string[][] => Array.from(kap.querySelectorAll('tbody tr'))
  .map(tr => [tr.children[0]?.textContent?.trim() ?? '', tr.children[2]?.textContent?.trim() ?? '']);

afterEach(() => {
  cleanup();
  useAppStore.setState({ userRole: UserRole.Sales, companyId: null });
});

describe('CRMPage «İlişkili Siparişler» — numara ve tarih (IS1, IS2)', () => {
  it('Mikro faturasından sipariş (yalnız createdAt / orderDate): kartta numara ve fatura günü', async () => {
    await ayrinti([mikro()]);
    expect(kart('MF-A325').textContent).toContain('20.12.2026');
    expect(screen.queryByText('Bilinmeyen Tarih')).toBeNull();
  });

  it('Shopify siparişi: kendi numarası ve eşitleme günü', async () => {
    await ayrinti([shopify()]);
    expect(kart('#1001').textContent).toContain('10.12.2026');
  });

  it('Hiçbir tarih alanı yok: «Bilinmeyen Tarih»', async () => {
    await ayrinti([yerel({ createdAt: undefined })]);
    expect(kart('ORD-7').textContent).toContain('Bilinmeyen Tarih');
  });
});

describe('CRMPage «İlişkili Siparişler» — tahsilat kutuları ve rozet (IS3, IS4)', () => {
  it('Yalnız Mikro siparişleri: Ödenen ve Bekleyen «—», not N ile; Toplam Ciro değişmez', async () => {
    const kap = await ayrinti([mikro(), mikro({ id: 'mikrofat__A__-326', orderNumber: 'MF-A326', totalPrice: 250 })]);
    expect(kutu('Toplam Ciro')).toBe('₺1.250');
    expect(kutu('Ödenen')).toBe('—');
    expect(kutu('Bekleyen')).toBe('—');
    expect(tahsilatNotu(kap)).toBe(notMetni(2));
    expect(tutarNotu(kap)).toBeNull();
  });

  it('Karışık: kutular yalnız izlenenlerden, not izlenmeyenleri sayar, Toplam Ciro hepsinden', async () => {
    const kap = await ayrinti([mikro(), shopify(), yerel()]);
    expect(kutu('Toplam Ciro')).toBe('₺2.200');
    expect(kutu('Ödenen')).toBe('₺700');
    expect(kutu('Bekleyen')).toBe('₺500');
    expect(tahsilatNotu(kap)).toBe(notMetni(1));
  });

  it('Yalnız izlenen siparişler: not yok, kutular eskisi gibi', async () => {
    const kap = await ayrinti([shopify(), yerel()]);
    expect(kutu('Toplam Ciro')).toBe('₺1.200');
    expect(kutu('Ödenen')).toBe('₺700');
    expect(kutu('Bekleyen')).toBe('₺500');
    expect(tahsilatNotu(kap)).toBeNull();
    expect(tutarNotu(kap)).toBeNull();
  });

  it('Rozet: izlenmeyende yok (kayıtta paid: true olsa da; tutarı Ödenen\'e girmez), izlenende var', async () => {
    await ayrinti([mikro({ paid: true }), shopify(), yerel()]);
    expect(rozet('MF-A325')).toBeNull();
    expect(rozet('#1001')).toBe('⏳');
    expect(rozet('ORD-7')).toBe('✓');
    expect(kutu('Ödenen')).toBe('₺700');
  });

  it('Tek siparişi kaynaksız işaretli cari: iki kutu «—», tahsilat notu yok', async () => {
    const kap = await ayrinti([KAYNAKSIZ]);
    expect(kutu('Ödenen')).toBe('—');
    expect(kutu('Bekleyen')).toBe('—');
    expect(tahsilatNotu(kap)).toBeNull();
  });

  it('Kaynaksız işaretli sipariş nota girmez (N ciro listesinden sayılır)', async () => {
    const kap = await ayrinti([KAYNAKSIZ, mikro()]);
    expect(tahsilatNotu(kap)).toBe(notMetni(1));
  });

  it('İptal edilmiş ödenmemiş izlenen sipariş Bekleyen\'e girmez', async () => {
    await ayrinti([shopify(), shopify({ id: 'shp-2', shopifyOrderId: '#1002', totalPrice: 900, status: 'Cancelled' })]);
    expect(kutu('Bekleyen')).toBe('₺500');
  });

  it('Bekleyen siparişin tutarı bilinmiyor: Bekleyen «—» (0 değil) ve bilinmeyen notu; Ödenen görünür', async () => {
    const kap = await ayrinti([shopify({ totalPrice: undefined }), yerel()]);
    expect(kutu('Bekleyen')).toBe('—');
    expect(kutu('Ödenen')).toBe('₺700');
    expect(tutarNotu(kap)).toBe('1 siparişin tutarı bilinmiyor');
  });

  it('Kısmi toplam: bilinen tutar basılır, iki kümenin bilinmeyenleri notta toplanır', async () => {
    const kap = await ayrinti([
      shopify(), shopify({ id: 'shp-2', shopifyOrderId: '#1002', totalPrice: undefined }),
      yerel(), yerel({ id: 'ord-2', orderNumber: 'ORD-8', totalPrice: undefined }),
    ]);
    expect(kutu('Bekleyen')).toBe('₺500');
    expect(kutu('Ödenen')).toBe('₺700');
    expect(tutarNotu(kap)).toBe('2 siparişin tutarı bilinmiyor');
  });

  it('Ödenen siparişin tutarı bilinmiyor: Ödenen «—» (0 değil) ve bilinmeyen notu', async () => {
    const kap = await ayrinti([yerel({ totalPrice: undefined }), shopify()]);
    expect(kutu('Ödenen')).toBe('—');
    expect(kutu('Bekleyen')).toBe('₺500');
    expect(tutarNotu(kap)).toBe('1 siparişin tutarı bilinmiyor');
  });

  it('İzlenen var, hiç ödenen yok: Ödenen 0 basar', async () => {
    await ayrinti([shopify()]);
    expect(kutu('Ödenen')).toBe('₺0');
    expect(kutu('Bekleyen')).toBe('₺500');
  });

  it('İngilizce arayüz: tahsilat notu ve bilinmeyen tutar notu İngilizce', async () => {
    const kap = await ac('leads', [mikro(), shopify({ totalPrice: undefined })], MUSTERI, 'en');
    expect(tahsilatNotu(kap)).toBe('1 order(s) from Mikro invoices: collection status is in the Account Statement.');
    expect(tutarNotu(kap)).toBe('Amount unknown for 1 order(s)');
  });
});

describe('CRMPage sipariş tablosu — tarih, numara, sıralama, arama (IS1, IS2)', () => {
  const HEPSI = () => [shopify(), mikro(), yerel({ createdAt: undefined })];

  it('Varsayılan sıra gösterilen tarihe göre azalan: yeni Mikro satırı üstte, tarihsiz satır sonda', async () => {
    const kap = await tablo(HEPSI());
    expect(satirlar(kap)).toEqual([
      ['MF-A325', '20.12.2026'],
      ['#1001', '10.12.2026'],
      ['ORD-7', 'Bilinmeyen Tarih'],
    ]);
  });

  it('Tarih başlığı sırayı çevirir', async () => {
    const kap = await tablo([shopify(), mikro()]);
    fireEvent.click(screen.getByText('Tarih', { selector: 'th' }));
    expect(satirlar(kap).map(s => s[0])).toEqual(['#1001', 'MF-A325']);
  });

  it('Arama gösterilen numarayı tarar: MF-… bulunur', async () => {
    const kap = await tablo(HEPSI());
    fireEvent.change(screen.getByPlaceholderText('Sipariş ara...'), { target: { value: 'mf-a325' } });
    expect(satirlar(kap).map(s => s[0])).toEqual(['MF-A325']);
  });
});
