/**
 * CRMPage.iptal.test.tsx — iptal sipariş CRM'in hedef adedine, ödeme analizine, RFM sıklığına ve aday detayı özetine GİRMEZ;
 * sipariş listesi onu göstermeye devam eder (şartname «iptal sipariş» IC2.1). Veri uydurmadır.
 * Ağır ve ilgisiz alt bileşenler boş çizilir (CRMPage.mfKaynaksiz.test.tsx kalıbı).
 */
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, act, cleanup } from '@testing-library/react';
import { UserRole, type Lead, type Order } from '../types';
import { useAppStore } from '../store/appStore';
import { gorunenSiparisNo } from '../utils/siparis';
import { MF_KAYNAGI } from '../lib/mfKaynagi';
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

const BU_AY = new Date();
const TARIH = new Date(BU_AY.getFullYear(), BU_AY.getMonth(), 10, 12).toISOString();
const siparis = (ek: Record<string, unknown>): Order => ({
  status: 'Delivered', createdAt: TARIH, customerType: 'B2B', lineItems: [], customerName: 'Örnek Müşteri', ...ek,
}) as unknown as Order;
const OLAGAN = siparis({ id: 'ord-1', totalPrice: 600, assignedTo: 'Temsilci Y', paid: true });
const IPTAL = siparis({ id: 'ord-iptal', status: 'Cancelled', totalPrice: 90000, assignedTo: 'Temsilci Y', paid: true });
const IPTAL_BASKA = siparis({ id: 'ord-iptal-2', status: 'Cancelled', totalPrice: 80000, assignedTo: 'Temsilci X', customerName: 'Vazgeçen' });
const ISARETLI = { id: 'mf-1', source: MF_KAYNAGI, mfKaynaksiz: true, totalPrice: 400 };
const ADAY = { id: 'aday-1', name: 'Örnek Müşteri', company: 'Örnek Ltd.', status: 'Qualified' } as unknown as Lead;

async function ac(crmTab: string, orders: Order[], selectedLead: Lead | null = null, leads: Lead[] = []): Promise<HTMLElement> {
  useAppStore.setState({ userRole: UserRole.Admin, companyId: 'CETPA' });
  const bos = () => {};
  const { container } = render(
    <React.Suspense fallback={null}>
      <CRMPage
        crmTab={crmTab} setCrmTab={bos} monthlyTarget={1000} monthlyTargets={{}} saveMonthlyTarget={bos}
        selectedLead={selectedLead} setSelectedLead={bos} hasFullAccess={() => true}
        currentLanguage="tr" currentT={{}} orders={orders} leads={leads} inventory={[]} exchangeRates={null} employees={[]}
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
const metin = (e: Element | null | undefined) => (e?.textContent ?? '').replace(/\s+/g, ' ').trim();

afterEach(() => {
  cleanup();
  useAppStore.setState({ userRole: UserRole.Sales, companyId: null });
});

describe('CRMPage — iptal sipariş (IC2.1)', () => {
  it('Hedefler: anlaşma adedi ve temsilci listesi iptalsiz', async () => {
    const kap = await ac('hedefler', [OLAGAN, IPTAL, IPTAL_BASKA]);
    const satirlar = [...kap.querySelectorAll('div.flex.items-center.justify-between')].map(metin);
    expect(satirlar.some(s => s.includes('Temsilci Y') && s.endsWith('₺600 · 1 sipariş'))).toBe(true);
    expect(kap.textContent).not.toContain('Temsilci X');
  });

  it('Ödeme analizi: ödenmiş iptal sayılmaz; oran %100\'ü aşmaz', async () => {
    await ac('leads', [OLAGAN, IPTAL]);
    expect(metin(screen.getByText('Ödeme Oranı').nextElementSibling)).toBe('%100.0');
    expect(metin(screen.getByText('Ödeme Oranı').parentElement?.nextElementSibling?.lastElementChild)).toBe('1');
  });

  it('RFM: sıklık ve tutar iptalsiz', async () => {
    await ac('leads', [OLAGAN, IPTAL], null, [ADAY]);
    const tablo = screen.getByText('R', { selector: 'th' }).closest('table');
    const huceler = tablo?.querySelectorAll('tbody tr td');
    expect(metin(huceler?.[2]?.lastElementChild)).toBe('1');
    expect(metin(huceler?.[3]?.firstElementChild)).toBe('1');   // ₺600 → M puanı 1; iptal sayılsaydı 5
  });

  it.each([['hedefler', 'crm-hedefler'], ['leads', 'crm-siralama']])('kaynaksız notu (%s) iptal siparişi saymaz', async (sekme, ad) => {
    const kap = await ac(sekme, [OLAGAN, siparis(ISARETLI), siparis({ ...ISARETLI, id: 'mf-2', status: 'Cancelled' })], null, [ADAY]);
    expect(metin(kap.querySelector(`[data-mf-kaynaksiz-notu="${ad}"]`))).toContain('· 1 kayıt');
  });

  it('Aday detayı: olağan + iptal → özet yalnız olağandan', async () => {
    const kap = await ac('leads', [OLAGAN, IPTAL], ADAY);
    const deger = (etiket: string) => {
      const e = screen.getAllByText(etiket).find(x => x.tagName === 'P' && x.className.includes('text-[9px]'));
      return metin(e?.previousElementSibling);
    };
    expect(deger('Toplam Ciro')).toBe('₺600');
    expect(deger('Ödenen')).toBe('₺600');
    expect(deger('Ort. Sipariş')).toBe('₺600');
    expect(deger('Sıklık/Ay')).toBe('1.0');
    expect(kap.textContent).toContain(gorunenSiparisNo(IPTAL));   // alttaki liste ham
  });

  it('Aday detayı: yalnız iptal siparişli müşteride özet basılmaz (çökmez); liste siparişi gösterir', async () => {
    const kap = await ac('leads', [IPTAL], ADAY);
    expect(screen.queryByText('Toplam Ciro')).toBeNull();
    expect(screen.queryByText('Müşteri Değeri (CLV)')).toBeNull();
    expect(kap.textContent).toContain(gorunenSiparisNo(IPTAL));
  });
});
