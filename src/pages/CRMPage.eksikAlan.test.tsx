/**
 * CRMPage.eksikAlan.test.tsx — eksik alanlı kampanya kaydı Kampanya sekmesini düşürmez: gönderim tarihi olmayan kayıt iki yönde değil, azalan sırada
 * SONA gider; alıcı sayısı olmayan kayıtta «—» yazılır (şartname `.wf/SARTNAME-eksik-alan-cokmeleri.md` K1, K2; kapsam tablosu #32).
 * GERÇEK `CRMPage` çizilir (düzenek: `CRMPage.tamKayit.test.tsx`). Örnek veri uydurmadır.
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

describe('CRM kampanya tablosu: eksik alanlı kayıt (#32)', () => {
  const kampanya = (id: string, name: string, ek: Record<string, unknown>) =>
    ({ id, data: () => ({ name, opens: 5, clicks: 1, conversions: 2, ...ek }) });
  const satirlar = () => Array.from(document.querySelectorAll('tbody tr')).map(tr => Array.from(tr.querySelectorAll('td')).slice(0, 4).map(td => td.textContent));
  it.each([0, 1, 2])('gönderim tarihi olmayan kayıt %i. sırada: ekran düşmez, kayıt listede ve en yeni tarih üstte; tarihsiz kayıt sonda', async konum => {
    const liste = [kampanya('k1', 'Kampanya A', { sentDate: '2026-12-02', recipients: 100 }), kampanya('k2', 'Kampanya B', { sentDate: '2026-12-04', recipients: 100 })];
    liste.splice(konum, 0, kampanya('k3', 'Kampanya C', { recipients: 100 }));
    kampanyalar.push(...liste);
    await ac('kampanya', []);
    expect(satirlar().map(s => s[0])).toEqual(['Kampanya B', 'Kampanya A', 'Kampanya C']);
  });
  it('alıcı sayısı olmayan ya da sayı olmayan kayıt «—» yazar; sayılı kayıt binlik ayraçla kalır', async () => {
    kampanyalar.push(kampanya('k1', 'Kampanya A', { sentDate: '2026-12-02', recipients: 1500 }), kampanya('k2', 'Kampanya B', { sentDate: '2026-12-03' }), kampanya('k3', 'Kampanya C', { sentDate: '2026-12-01', recipients: 'çok' }));
    await ac('kampanya', []);
    expect(satirlar().map(s => [s[0], s[2]])).toEqual([['Kampanya B', '—'], ['Kampanya A', (1500).toLocaleString()], ['Kampanya C', '—']]);
  });
});

describe('CRM kampanya toplamları ve oranları: eksik alan uydurma sıfır olmaz (D5/K5)', () => {
  const kampanya = (id: string, name: string, ek: Record<string, unknown>) =>
    ({ id, data: () => ({ name, sentDate: '2026-12-02', ...ek }) });
  const kart = (etiket: string) => (screen.getByText(etiket).parentElement as HTMLElement).textContent ?? '';
  const satirlar = () => Array.from(document.querySelectorAll('tbody tr')).map(tr => Array.from(tr.querySelectorAll('td')).map(td => td.textContent));
  it('alanı eksik kayıt: toplam yalnız bilinenleri sayar, «NaN» yok, kartın yanında eksik kayıt sayısı; satır oranı «—»', async () => {
    kampanyalar.push(
      kampanya('k1', 'Kampanya A', { recipients: 100, opens: 50, clicks: 10, conversions: 3 }),
      kampanya('k2', 'Kampanya B', { opens: 5, clicks: 1, conversions: 4 }),
      kampanya('k3', 'Kampanya C', { recipients: 100, opens: 20, clicks: 10 }),
    );
    await ac('kampanya', []);
    expect(document.body.textContent).not.toContain('NaN');
    expect(kart('Toplam Dönüşüm')).toContain('7');
    expect(kart('Toplam Dönüşüm')).toContain('1 kayıtta eksik');
    expect(kart('Ort. Açma Oranı')).toContain('%35.0');   // yalnız payı ve paydası bilinen A ve C: (50 + 20) / (100 + 100)
    expect(kart('Ort. Açma Oranı')).toContain('1 kayıtta eksik');
    expect(kart('Ort. Tıklama Oranı')).not.toContain('eksik');
    expect(satirlar().find(s => s[0] === 'Kampanya B')?.[3]).toBe('—');
  });
  it('hiç bilinen değer yokken toplam ve oran «—»; bilinen sıfır «0» olarak kalır, oranı «—»', async () => {
    kampanyalar.push(kampanya('k1', 'Kampanya A', { name: 'Kampanya A' }));
    await ac('kampanya', []);
    expect(kart('Toplam Dönüşüm')).toContain('—');
    expect(kart('Ort. Açma Oranı')).toContain('—');
    expect(kart('Ort. Açma Oranı')).not.toContain('%');
    cleanup(); kampanyalar.length = 0;
    kampanyalar.push(kampanya('k2', 'Kampanya Sıfır', { recipients: 0, opens: 0, clicks: 0, conversions: 0 }));
    await ac('kampanya', []);
    expect(kart('Toplam Dönüşüm')).toContain('0');
    expect(kart('Toplam Dönüşüm')).not.toContain('—');
    expect(kart('Ort. Açma Oranı')).toContain('—');
    expect(satirlar()[0].slice(2, 5)).toEqual(['0', '—', '—']);
  });
});

// ── Aday sıralaması «ada göre» (#31) ve etkinlik türü (#33) ──────────────────────────────────────
const aday = (id: string, ek: Record<string, unknown>) => ({ id, status: 'New', email: '', score: 10, ...ek }) as unknown as Lead;

describe('CRM aday sıralaması «ada göre»: adı olmayan aday (#31)', () => {
  const FIRMALAR = ['Firma Bir', 'Firma İki', 'Firma Üç'];
  const gorunenFirmalar = () => FIRMALAR
    .map(f => ({ f, dugum: screen.queryAllByText(f)[0] }))
    .filter(x => x.dugum)
    .sort((a, b) => (a.dugum.compareDocumentPosition(b.dugum) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1))
    .map(x => x.f);
  it.each([0, 1, 2])('adsız aday %i. sırada: ekran düşmez, aday listede; «İsme göre» sıralamasında adsız aday sonda', async konum => {
    const liste = [aday('l1', { name: 'Ali Kaya', company: FIRMALAR[0] }), aday('l2', { name: 'Vedat Kaya', company: FIRMALAR[1] })];
    liste.splice(konum, 0, aday('l3', { company: FIRMALAR[2] }));
    await ac('leads', liste);
    expect(gorunenFirmalar().length).toBe(3);
    fireEvent.click(screen.getByTitle('İsme göre'));
    expect(gorunenFirmalar()).toEqual(['Firma Bir', 'Firma İki', 'Firma Üç']);
  });
});

describe('CRM aday ayrıntısı etkinlik etiketi: türü olmayan etkinlik (#33)', () => {
  it('türsüz etkinlik ekranı düşürmez, «—» etiketiyle ve açıklamasıyla listede; türlü komşular çeviriyle yazılır', async () => {
    const l = aday('l1', {
      name: 'Ali Kaya',
      activities: [
        { id: 'a1', type: 'Call', description: 'Arama kaydı', date: '2026-12-01T10:00:00Z' },
        { id: 'a2', description: 'Türsüz kayıt', date: '2026-12-02T10:00:00Z' },
        { id: 'a3', type: 'Note', description: 'Not kaydı', date: '2026-12-03T10:00:00Z' },
      ],
    });
    await ac('leads', [l], l);
    const kartlar = Array.from(document.querySelectorAll('div.flex-1.bg-gray-50.rounded-xl'));
    expect(kartlar.map(k => [k.querySelector('span')?.textContent, k.querySelector('p')?.textContent])).toEqual([
      [translations.tr.note, 'Not kaydı'], ['—', 'Türsüz kayıt'], [translations.tr.call, 'Arama kaydı'],
    ]);
  });
});
