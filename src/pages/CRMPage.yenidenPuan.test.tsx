/**
 * CRMPage.yenidenPuan.test.tsx — aday ayrıntısındaki «AI ile yeniden puanla» düğmesi (08.12.2026).
 *
 * NEDEN VAR: `scoreLead` `{ score, reasoning }` NESNESİ döndürür; düğme dönen nesneyi `typeof === 'number'` ile sınıyordu.
 * Koşul hiçbir zaman doğru olmadı, `else` yoktu: simge dönüp duruyor, puan değişmiyor, başarı ya da hata bildirimi çıkmıyordu
 * (AI sağlıklıyken de). TypeScript yakalamadı (`typeof` daraltması `never` dalına düşüp derlenir).
 *
 * KİLİTLENEN:
 *   1. AI puan verince aday belgesine `score` + `scoredAt` yazılır, seçili aday güncellenir, «AI skoru güncellendi: N/100» çıkar.
 *   2. AI hatası adaya 0 puan olarak YAZILMAZ: `scoreLead` bugün hatayı yutup `{ score: 0, reasoning: 'Analiz yapılamadı.' }`
 *      döndürür (0 = puansız; ayrıntı `score || '--'` basar). Yazım yok, «AI skorlama başarısız.» bildirimi var.
 *   3. `scoreLead` fırlatırsa (ileride hata çağırana bırakılırsa) sonuç aynı: yazım yok, hata bildirimi.
 *   4. Sayı olmayan / sonlu olmayan puan yazılmaz.
 * Mutasyon (yapılıp geri alındı, raporda): nesne yeniden sayı gibi sınanınca (eski satır) 1 kırmızı; `> 0` koşulu çıkınca 2 kırmızı;
 * `else` dalı (hata bildirimi) çıkınca 2 ve 4 kırmızı.
 * Ağır ve ilgisiz alt bileşenler boş çizilir (CRMPage.mikroCariBagla.test.tsx kalıbı).
 */
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act, cleanup } from '@testing-library/react';
import { UserRole, type Lead } from '../types';
import { updateDoc } from '../lib/dbClient';
import { scoreLead } from '../services/geminiService';
import { useAppStore } from '../store/appStore';
import CRMPage from './CRMPage';

vi.mock('../firebase', () => ({
  db: {}, storage: {},
  auth: { currentUser: { uid: 'satisci-1', getIdToken: async () => 'belirtec' }, onAuthStateChanged: () => () => {} },
}));
vi.mock('../lib/dbClient', async (asil) => {
  const a = await asil<typeof import('../lib/dbClient')>();
  return { ...a, onSnapshot: vi.fn(() => () => {}), updateDoc: vi.fn(async () => {}) };
});
vi.mock('../services/geminiService', () => ({ scoreLead: vi.fn() }));
vi.mock('../components/CariEkstrePanel', () => ({ default: () => null }));
vi.mock('../components/MutabakatPanel', () => ({ default: () => null }));
vi.mock('../components/DealerCommissionPanel', () => ({ default: () => null }));
vi.mock('../components/AccountingModule', () => ({ default: () => null }));
vi.mock('../components/B2BPortal', () => ({ default: () => null }));
vi.mock('../components/SatisAjaniPanel', () => ({ default: () => null }));
vi.mock('../components/AIInlineNudge', () => ({ default: () => null }));

const KIRACI = 'CETPA';
const ADAY: Lead = { id: 'aday-1', name: 'Şirin Yapı', company: 'Şirin Yapı Ltd.', status: 'New', companyId: KIRACI, assignedTo: 'satisci-1', score: 40 } as unknown as Lead;
const BASARISIZ = 'AI skorlama başarısız.';

const puanla = vi.mocked(scoreLead);
const yazim = vi.mocked(updateDoc);
const toast = vi.fn();
const setSelectedLead = vi.fn();
const bekle = async () => { await act(async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); }); };

async function ac(dil: 'tr' | 'en' = 'tr', onay = true): Promise<void> {
  useAppStore.setState({ userRole: UserRole.Admin, companyId: KIRACI });
  const bos = () => {};
  render(
    <React.Suspense fallback={null}>
      <CRMPage
        crmTab="leads" setCrmTab={bos} monthlyTarget={0} monthlyTargets={{}} saveMonthlyTarget={bos}
        selectedLead={ADAY} setSelectedLead={setSelectedLead} hasFullAccess={() => true}
        currentLanguage={dil} currentT={{}} orders={[]} leads={[ADAY]} inventory={[]} exchangeRates={null} employees={[]}
        userRole={UserRole.Admin} user={{ uid: 'satisci-1', email: 'satisci@example.test' }} kpiCurrency="TRY" setKpiCurrency={bos}
        appQuotations={[]} activeTab="crm" darkMode={false} warehouses={[]} supportTickets={[]} commissionRules={[]} p549Iadeler={[]} contracts={[]}
        trackView={bos} setIsEditingLead={bos} setEmailCompose={bos} handleToggleOrderPaid={bos} openConfirm={bos} toast={toast}
        setActiveTab={bos} setIsAddingLead={bos} setSelectedOrder={bos} setIsAddingOrder={bos} logAuditAction={async () => {}}
        aiOnayli={onay}
      />
    </React.Suspense>,
  );
  await bekle();
}
const dugme = (ad = 'AI ile yeniden puanla'): HTMLButtonElement => screen.getByTitle(ad) as HTMLButtonElement;
async function yenidenPuanla(ad?: string): Promise<void> { fireEvent.click(dugme(ad)); await bekle(); }

beforeEach(() => {
  puanla.mockReset();
  yazim.mockReset();
  yazim.mockImplementation(async () => {});
  toast.mockClear();
  setSelectedLead.mockClear();
  vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } })));
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  useAppStore.setState({ userRole: UserRole.Sales, companyId: null });
});

describe('CRMPage — «AI ile yeniden puanla»', () => {
  it('AI puan verince: aday belgesine puan + zaman yazılır, seçili aday güncellenir, başarı bildirimi çıkar', async () => {
    puanla.mockResolvedValue({ score: 82, reasoning: 'Büyük hacim, düzenli sipariş.' });
    await ac();
    await yenidenPuanla();
    expect(puanla).toHaveBeenCalledTimes(1);
    expect(yazim).toHaveBeenCalledTimes(1);
    const [ref, veri] = yazim.mock.calls[0];
    expect(ref.path).toBe('leads/aday-1');
    expect(veri).toEqual({ score: 82, scoredAt: expect.anything() });
    expect(setSelectedLead).toHaveBeenCalledWith({ ...ADAY, score: 82 });
    expect(toast).toHaveBeenCalledWith('AI skoru güncellendi: 82/100', 'success');
    expect(dugme()).toBeEnabled();
  });

  it('AI hatası (bugünkü biçim: 0 puan + «Analiz yapılamadı.») adaya YAZILMAZ; hata bildirimi çıkar', async () => {
    puanla.mockResolvedValue({ score: 0, reasoning: 'Analiz yapılamadı.' });
    await ac();
    await yenidenPuanla();
    expect(yazim).not.toHaveBeenCalled();
    expect(setSelectedLead).not.toHaveBeenCalled();
    expect(toast).toHaveBeenCalledTimes(1);
    expect(toast).toHaveBeenCalledWith(BASARISIZ, 'error');
    expect(dugme()).toBeEnabled();
  });

  it('`scoreLead` fırlatırsa: yazım yok, hata bildirimi', async () => {
    puanla.mockRejectedValue(new Error('AI proxy 502'));
    await ac();
    await yenidenPuanla();
    expect(yazim).not.toHaveBeenCalled();
    expect(setSelectedLead).not.toHaveBeenCalled();
    expect(toast).toHaveBeenCalledWith(BASARISIZ, 'error');
    expect(dugme()).toBeEnabled();
  });

  it.each([
    ['metin', '85'], ['NaN', Number.NaN], ['sonsuz', Number.POSITIVE_INFINITY], ['eksi', -5], ['yok', undefined],
  ] as [string, unknown][])('okunamayan puan (%s) yazılmaz; hata bildirimi çıkar', async (_ad, puan) => {
    puanla.mockResolvedValue({ score: puan, reasoning: '' } as unknown as { score: number; reasoning: string });
    await ac();
    await yenidenPuanla();
    expect(yazim).not.toHaveBeenCalled();
    expect(toast).toHaveBeenCalledWith(BASARISIZ, 'error');
  });

  it('yazım başarısızsa başarı bildirimi çıkmaz, hata bildirimi çıkar', async () => {
    puanla.mockResolvedValue({ score: 67, reasoning: '' });
    yazim.mockImplementation(async () => { throw new Error('403'); });
    await ac();
    await yenidenPuanla();
    expect(setSelectedLead).not.toHaveBeenCalled();
    expect(toast).toHaveBeenCalledTimes(1);
    expect(toast).toHaveBeenCalledWith(BASARISIZ, 'error');
  });

  it('İngilizce arayüz: bildirimler çevrilir', async () => {
    puanla.mockResolvedValue({ score: 55, reasoning: '' });
    await ac('en');
    await yenidenPuanla('Re-score with AI');
    expect(toast).toHaveBeenCalledWith('AI score updated: 55/100', 'success');
  });
  // İnceleme (08.12.2026, yüksek): düğme onarılınca canlanan açık. Aday ekleme yolu AI onayı (aydınlatma metni + kullanım koşulları)
  // yoksa yapay zekâyı çağırmaz; bu düğme onaya bakmadan adayın adını, firmasını ve telefonunu gönderiyordu.
  it('AI onayı YOKSA aday verisi yapay zekâya GÖNDERİLMEZ: istek yok, yazım yok, nedenini söyleyen bildirim', async () => {
    puanla.mockResolvedValue({ score: 88, reasoning: 'x' });
    await ac('tr', false);
    await yenidenPuanla();
    expect(puanla).not.toHaveBeenCalled();
    expect(yazim).not.toHaveBeenCalled();
    expect(setSelectedLead).not.toHaveBeenCalled();
    expect(toast).toHaveBeenCalledTimes(1);
    expect(toast.mock.calls[0]).toEqual(['Yapay zekâ kullanımı için önce aydınlatma metni ve kullanım koşulları onayı gerekli.', 'error']);
  });
  it('AI onayı VARSA düğme çalışır (kapı yalnız onaysız kullanıcıyı durdurur)', async () => {
    puanla.mockResolvedValue({ score: 88, reasoning: 'x' });
    await ac('tr', true);
    await yenidenPuanla();
    expect(puanla).toHaveBeenCalledTimes(1);
    expect(yazim).toHaveBeenCalledTimes(1);
  });
});
