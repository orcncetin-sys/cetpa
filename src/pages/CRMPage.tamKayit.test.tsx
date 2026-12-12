/**
 * CRMPage.tamKayit.test.tsx — KARAKTERİZASYON: CRM'deki aday listesi «ada göre» sıralaması, kampanya tablosu ve aday ayrıntısındaki etkinlik etiketi
 * TAM kayıtlarla bugünkü görünümü (şartname `.wf/SARTNAME-eksik-alan-cokmeleri.md` §5, kapsam tablosu #31, #32, #33). Ürün kodu değişmeden yeşil.
 * GERÇEK `CRMPage` çizilir (düzenek: kapı kaydındaki kayıt verme yolu — `onSnapshot` kampanya belgelerini verir, ağır paneller sahte).
 */
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, act, cleanup, fireEvent } from '@testing-library/react';
import { UserRole, type Lead } from '../types';
import { useAppStore } from '../store/appStore';
import { translations } from '../translations';
import CRMPage from './CRMPage';

const kampanyalar: { id: string; data: () => Record<string, unknown> }[] = [];
vi.mock('../firebase', () => ({
  db: {}, storage: {},
  auth: { currentUser: { uid: 'u-1', getIdToken: async () => 'belirtec' }, onAuthStateChanged: () => () => {} },
}));
vi.mock('../lib/dbClient', async (asil) => {
  const a = await asil<typeof import('../lib/dbClient')>();
  return { ...a, onSnapshot: vi.fn((_q: unknown, cb: (s: unknown) => void) => { Promise.resolve().then(() => cb({ docs: kampanyalar })); return () => {}; }) };
});
vi.mock('../components/CariEkstrePanel', () => ({ default: () => null }));
vi.mock('../components/MutabakatPanel', () => ({ default: () => null }));
vi.mock('../components/DealerCommissionPanel', () => ({ default: () => null }));
vi.mock('../components/AccountingModule', () => ({ default: () => null }));
vi.mock('../components/B2BPortal', () => ({ default: () => null }));
vi.mock('../components/SatisAjaniPanel', () => ({ default: () => null }));
vi.mock('../components/AIInlineNudge', () => ({ default: () => null }));

async function ac(crmTab: string, leads: Lead[], selectedLead: Lead | null = null) {
  useAppStore.setState({ userRole: UserRole.Admin, companyId: 'CETPA' });
  const bos = () => {};
  render(
    <React.Suspense fallback={null}>
      <CRMPage
        crmTab={crmTab} setCrmTab={bos} monthlyTarget={1000} monthlyTargets={{}} saveMonthlyTarget={bos}
        selectedLead={selectedLead} setSelectedLead={bos} hasFullAccess={() => true}
        currentLanguage="tr" currentT={translations.tr} orders={[]} leads={leads} inventory={[]} exchangeRates={null} employees={[]}
        userRole={UserRole.Admin} user={{ uid: 'u-1', email: 'u@ornek.test' }} kpiCurrency="TRY" setKpiCurrency={bos}
        appQuotations={[]} activeTab="crm" darkMode={false} warehouses={[]} supportTickets={[]} commissionRules={[]} p549Iadeler={[]} contracts={[]}
        trackView={bos} setIsEditingLead={bos} setEmailCompose={bos} handleToggleOrderPaid={bos} openConfirm={bos} toast={bos}
        setActiveTab={bos} setIsAddingLead={bos} setSelectedOrder={bos} setIsAddingOrder={bos} logAuditAction={async () => {}}
      />
    </React.Suspense>,
  );
  await act(async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); });
}
afterEach(() => { cleanup(); kampanyalar.length = 0; });
const lead = (o: Record<string, unknown>) => ({ status: 'New', email: '', company: '', ...o }) as unknown as Lead;

const ADLAR = ['Işık Kaya', 'İpek Kaya', 'Ali Kaya', 'Ilgaz Kaya'];
const ADAYLAR = ADLAR.map((name, i) => lead({ id: `l${i + 1}`, name, email: `a${i + 1}@ornek.test`, company: `Firma ${i + 1}`, score: 10 * (i + 1) }));
/** Aday adlarının ekrandaki sırası (kartlar / satırlar belge sırasıyla). */
const gorunenAdlar = () => {
  const dugumler = ADLAR.map(ad => ({ ad, dugum: screen.queryAllByText(ad)[0] })).filter(x => x.dugum);
  return dugumler
    .sort((a, b) => (a.dugum.compareDocumentPosition(b.dugum) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1))
    .map(x => x.ad);
};

describe('CRM aday sıralaması «ada göre» (#31) — bugünkü davranış', () => {
  it('varsayılan sıra ada göre artan; «İsme göre» Türkçe alfabe (Ali, Ilgaz, Işık, İpek) ile aynı sırayı verir', async () => {
    await ac('leads', ADAYLAR);
    const once = gorunenAdlar();
    expect(once).toEqual(['Ali Kaya', 'Ilgaz Kaya', 'Işık Kaya', 'İpek Kaya']);   // varsayılan: ada göre artan (başlık sıralaması)
    fireEvent.click(screen.getByTitle('İsme göre'));
    expect(gorunenAdlar()).toEqual(['Ali Kaya', 'Ilgaz Kaya', 'Işık Kaya', 'İpek Kaya']);
  });
  it('A–Z başlığı azalan yapılınca ters sıra; ardından «İsme göre» yine artan (tr) sıralar', async () => {
    await ac('leads', ADAYLAR);
    fireEvent.click(screen.getByText('A–Z'));
    expect(gorunenAdlar()).toEqual(['İpek Kaya', 'Işık Kaya', 'Ilgaz Kaya', 'Ali Kaya']);   // başlık sıralaması azalan
    fireEvent.click(screen.getByTitle('İsme göre'));
    expect(gorunenAdlar()).toEqual(['Ali Kaya', 'Ilgaz Kaya', 'Işık Kaya', 'İpek Kaya']);
  });
});

describe('CRM kampanya tablosu (#32) — bugünkü davranış', () => {
  const kampanya = (id: string, name: string, sentDate: string, recipients: number) =>
    ({ id, data: () => ({ name, sentDate, recipients, opens: Math.round(recipients / 2), clicks: 1, conversions: 2 }) });
  it('gönderim tarihine göre azalan; alıcı sayısı binlik ayraçla; açma oranı yüzdesi', async () => {
    kampanyalar.push(kampanya('k1', 'Kampanya A', '2026-12-02', 1500), kampanya('k2', 'Kampanya B', '2026-12-04', 200), kampanya('k3', 'Kampanya C', '2026-12-01', 40), kampanya('k4', 'Kampanya D', '2026-12-03', 12000));
    await ac('kampanya', []);
    const satirlar = Array.from(document.querySelectorAll('tbody tr')).map(tr => Array.from(tr.querySelectorAll('td')).slice(0, 4).map(td => td.textContent));
    expect(satirlar.map(s => s[0])).toEqual(['Kampanya B', 'Kampanya D', 'Kampanya A', 'Kampanya C']);
    expect(satirlar.map(s => s[2])).toEqual(['200', (12000).toLocaleString(), (1500).toLocaleString(), '40']);
    expect(satirlar.map(s => s[3])).toEqual(['%50.0', '%50.0', '%50.0', '%50.0']);
  });
  it('alıcı sayısı 0 olan tam kayıt «0» gösterir (bilinen sıfır, «—» değil); oranı «—» (bilinçli güncelleme D5)', async () => {
    kampanyalar.push(kampanya('k0', 'Kampanya Sıfır', '2026-12-05', 0));
    await ac('kampanya', []);
    const satirlar = Array.from(document.querySelectorAll('tbody tr')).map(tr => Array.from(tr.querySelectorAll('td')).slice(0, 4).map(td => td.textContent));
    expect(satirlar.map(s => [s[0], s[2], s[3]])).toEqual([['Kampanya Sıfır', '0', '—']]);   // bilinçli güncelleme (D5/K5): eski '%0' (paydası 0 olan oran artık «—»)
  });
});

describe('CRM aday ayrıntısı etkinlik etiketi (#33) — bugünkü davranış', () => {
  it('etkinlik türü çeviriyle yazılır; tanınmayan tür olduğu gibi; tarihe göre azalan', async () => {
    const l = lead({
      id: 'l1', name: 'Ali Kaya',
      activities: [
        { id: 'a1', type: 'Call', description: 'Arama kaydı', date: '2026-12-01T10:00:00Z' },
        { id: 'a2', type: 'Meeting', description: 'Toplantı kaydı', date: '2026-12-03T10:00:00Z' },
        { id: 'a3', type: 'Özel', description: 'Özel kayıt', date: '2026-12-02T10:00:00Z' },
        { id: 'a4', type: 'Note', description: 'Not kaydı', date: '2026-12-04T10:00:00Z' },
      ],
    });
    await ac('leads', [l], l);
    // Sıra: not (04.12), toplantı (03.12), özel (02.12), arama (01.12); her kartta etiket + açıklama
    const kartlar = Array.from(document.querySelectorAll('div.flex-1.bg-gray-50.rounded-xl'));
    expect(kartlar.map(k => [k.querySelector('span')?.textContent, k.querySelector('p')?.textContent])).toEqual([
      [translations.tr.note, 'Not kaydı'], [translations.tr.meeting, 'Toplantı kaydı'], ['Özel', 'Özel kayıt'], [translations.tr.call, 'Arama kaydı'],
    ]);
  });
});
