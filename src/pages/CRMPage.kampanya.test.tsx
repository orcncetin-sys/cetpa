// @vitest-environment jsdom
/**
 * CRMPage.kampanya.test.tsx — toplu kampanya formu GERÇEK `CRMPage` üzerinde (26.12.2026, şartname «Resend kaldırılır» K6).
 * Karar tablosunun kendisi `lib/kampanyaSonucu.test.ts`'te; burada ölçülen sayfanın o kararı UYGULAMASI: alıcı tavanında kayıt ve
 * istek yok, okunamayan yanıtta kayda dokunulmaz, hiçbir posta gitmeyince şerit çizilmez ve form kalır.
 */
import React from 'react';
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, act, cleanup, fireEvent } from '@testing-library/react';
import { UserRole, type Lead } from '../types';
import { useAppStore } from '../store/appStore';
import { translations } from '../translations';
import CRMPage from './CRMPage';

const yazma = vi.hoisted(() => ({ addDoc: vi.fn(), updateDoc: vi.fn() }));
vi.mock('../firebase', () => ({
  db: {}, storage: {},
  auth: { currentUser: { uid: 'u-1', getIdToken: async () => 'belirtec' }, onAuthStateChanged: () => () => {} },
}));
vi.mock('../lib/dbClient', async (asil) => {
  const a = await asil<typeof import('../lib/dbClient')>();
  return { ...a, onSnapshot: vi.fn(() => () => {}), addDoc: yazma.addDoc, updateDoc: yazma.updateDoc };
});
vi.mock('../components/CariEkstrePanel', () => ({ default: () => null }));
vi.mock('../components/MutabakatPanel', () => ({ default: () => null }));
vi.mock('../components/DealerCommissionPanel', () => ({ default: () => null }));
vi.mock('../components/AccountingModule', () => ({ default: () => null }));
vi.mock('../components/B2BPortal', () => ({ default: () => null }));
vi.mock('../components/SatisAjaniPanel', () => ({ default: () => null }));
vi.mock('../components/AIInlineNudge', () => ({ default: () => null }));

const toast = vi.fn();
let kampanyaYaniti: () => Promise<Response>;
let gonderimler = 0;
beforeEach(() => {
  gonderimler = 0;
  kampanyaYaniti = json(200, { sent: 2, failed: 0, nedenler: {} });
  toast.mockClear();
  yazma.addDoc.mockReset().mockResolvedValue({ id: 'kampanya-1' });
  yazma.updateDoc.mockReset().mockResolvedValue(undefined);
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    if (url !== '/api/email/bulk-campaign') return new Response('{}', { status: 404 });
    gonderimler++;
    return kampanyaYaniti();
  }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const json = (kod: number, govde: unknown) => async () => new Response(JSON.stringify(govde), { status: kod, headers: { 'Content-Type': 'application/json' } });
const html = (kod: number) => async () => new Response('<html>Bad Gateway</html>', { status: kod });
const bekle = async () => { await act(async () => { for (let i = 0; i < 30; i++) await Promise.resolve(); await new Promise(r => setTimeout(r, 0)); }); };
const adaylar = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `l${i}`, name: `Aday ${i}`, email: `a${i}@ornek.test`, status: 'New' })) as unknown as Lead[];

async function gonder(adaySayisi = 2) {
  useAppStore.setState({ userRole: UserRole.Admin, companyId: 'CETPA' });
  const bos = () => {};
  render(
    <React.Suspense fallback={null}>
      <CRMPage
        crmTab="kampanya" setCrmTab={bos} monthlyTarget={1000} monthlyTargets={{}} saveMonthlyTarget={bos}
        selectedLead={null} setSelectedLead={bos} hasFullAccess={() => true}
        currentLanguage="tr" currentT={translations.tr} orders={[]} leads={adaylar(adaySayisi)} inventory={[]} exchangeRates={null} employees={[]}
        userRole={UserRole.Admin} user={{ uid: 'u-1', email: 'u@ornek.test' }} kpiCurrency="TRY" setKpiCurrency={bos}
        appQuotations={[]} activeTab="crm" darkMode={false} warehouses={[]} supportTickets={[]} commissionRules={[]} p549Iadeler={[]} contracts={[]}
        trackView={bos} setIsEditingLead={bos} setEmailCompose={bos} handleToggleOrderPaid={bos} openConfirm={bos} toast={toast}
        setActiveTab={bos} setIsAddingLead={bos} setSelectedOrder={bos} setIsAddingOrder={bos} logAuditAction={async () => {}}
      />
    </React.Suspense>,
  );
  await bekle();
  fireEvent.change(screen.getByPlaceholderText('E-posta konusu...'), { target: { value: 'Duyuru' } });
  fireEvent.change(screen.getByPlaceholderText(/Mesaj içeriği/), { target: { value: 'Merhaba' } });
  fireEvent.click(screen.getByRole('button', { name: /Kampanya Gönder/ }));
  await bekle();
}
const konu = () => (screen.getByPlaceholderText('E-posta konusu...') as HTMLInputElement).value;
const serit = () => screen.queryByTestId('kampanya-serit');

describe('CRM toplu kampanya — sonuç', () => {
  it('50\'den çok alıcı: kayıt da istek de YOK, tavan söylenir, form kalır', async () => {
    await gonder(51);
    expect(yazma.addDoc).not.toHaveBeenCalled();
    expect(gonderimler).toBe(0);
    expect(toast).toHaveBeenCalledWith(expect.stringContaining('en çok 50 alıcıya'), 'error');
    expect(konu()).toBe('Duyuru');
  });
  it('tam 50 alıcı gönderilir', async () => {
    kampanyaYaniti = json(200, { sent: 50, failed: 0, nedenler: {} });
    await gonder(50);
    expect(gonderimler).toBe(1);
  });
  it('hepsi gitti: yeşil şerit ve form temizlenir', async () => {
    kampanyaYaniti = json(200, { sent: 2, failed: 0, nedenler: {} });
    await gonder();
    expect(serit()?.textContent).toContain('2 müşteriye');
    expect(serit()?.className).toContain('bg-emerald-50');
    expect(konu()).toBe('');
    expect(yazma.updateDoc).not.toHaveBeenCalled();
  });
  it('kısmî: şerit uyarı renginde, sayılar yazılı', async () => {
    kampanyaYaniti = json(200, { sent: 1, failed: 1, nedenler: { 'dis-alici': 1 } });
    await gonder();
    expect(serit()?.textContent).toContain('1 gönderildi, 1 gönderilemedi');
    expect(serit()?.className).toContain('bg-amber-50');
    expect(konu()).toBe('');
  });
  it('sent 0: şerit YOK, form kalır, hata bildirimi', async () => {
    kampanyaYaniti = json(200, { sent: 0, failed: 2, nedenler: { yapilandirilmamis: 2 } });
    await gonder();
    expect(serit()).toBeNull();
    expect(konu()).toBe('Duyuru');
    expect(toast).toHaveBeenCalledTimes(1);
    expect(toast).toHaveBeenCalledWith('Posta sunucusu ayarı eksik.', 'error');
  });
  it.each([
    ['vekilin HTML 502 sayfası', html(502)],
    ['HTML 200', html(200)],
    ['ağ hatası', async (): Promise<Response> => { throw new TypeError('Failed to fetch'); }],
    ['500 JSON', json(500, { error: 'x' })],
  ])('%s: kayda dokunulmaz, form kalır, şerit yok, «Sonuç alınamadı»', async (_ad, yanit) => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    kampanyaYaniti = yanit;
    await gonder();
    expect(yazma.updateDoc).not.toHaveBeenCalled();
    expect(konu()).toBe('Duyuru');
    expect(serit()).toBeNull();
    expect(toast).toHaveBeenCalledWith(expect.stringMatching(/^Sonuç alınamadı/), 'error');
  });
  it('409: sunucu metni, kayda dokunulmaz', async () => {
    kampanyaYaniti = json(409, { error: 'Bu kampanya zaten gönderildi ya da gönderiliyor.' });
    await gonder();
    expect(yazma.updateDoc).not.toHaveBeenCalled();
    expect(toast).toHaveBeenCalledWith('Bu kampanya zaten gönderildi ya da gönderiliyor.', 'error');
  });
  it('öteki 4xx: `error` gösterilir, kayıt «failed» yapılır, form kalır', async () => {
    kampanyaYaniti = json(400, { error: 'Geçersiz istek gövdesi.' });
    await gonder();
    expect(yazma.updateDoc).toHaveBeenCalledTimes(1);
    expect(yazma.updateDoc.mock.calls[0]?.[1]).toEqual({ status: 'failed' });
    expect(konu()).toBe('Duyuru');
    expect(serit()).toBeNull();
  });
  it('«failed» yazımı düşerse yutulmaz: günlüğe yazılır', async () => {
    const gunluk = vi.spyOn(console, 'error').mockImplementation(() => {});
    yazma.updateDoc.mockRejectedValue(new Error('yazılamadı'));
    kampanyaYaniti = json(403, { error: 'Yetki yok' });
    await gonder();
    expect(gunluk).toHaveBeenCalledWith('[campaign-status]', expect.any(Error));
    gunluk.mockRestore();
  });
  it('kayıt açılamazsa istek gitmez, «gönderilemedi»', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    yazma.addDoc.mockRejectedValue(new Error('yazılamadı'));
    await gonder();
    expect(gonderimler).toBe(0);
    expect(toast).toHaveBeenCalledWith('Kampanya gönderilemedi.', 'error');
  });
});
