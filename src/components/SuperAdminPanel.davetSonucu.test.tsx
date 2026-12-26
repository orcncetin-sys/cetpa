// @vitest-environment jsdom
/**
 * SuperAdminPanel.davetSonucu.test.tsx — davet postası gitmediğinde bağlantı YALNIZ davetin ait olduğu firmanın çekmecesinde
 * görünür (26.12.2026, şartname «Resend kaldırılır» K6). GERÇEK `SuperAdminPanel`; sahte olan yalnız sunucu ve ilgisiz kartlar.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';

const authedFetch = vi.hoisted(() => vi.fn());
vi.mock('../lib/dbClient', () => ({ authedFetch }));
vi.mock('./OpsWatchdogCard', () => ({ default: () => null }));
vi.mock('./TrafikKarti', () => ({ default: () => null }));
vi.mock('./ModuleStatusBoard', () => ({ default: () => null }));

import SuperAdminPanel from './SuperAdminPanel';

afterEach(() => { cleanup(); authedFetch.mockReset(); });

const json = (govde: unknown): Response => new Response(JSON.stringify(govde), { status: 200, headers: { 'content-type': 'application/json' } });
const kiraci = (companyId: string, companyName: string) => ({
  companyId, companyName, ownerEmail: 'sahip@ornek.test', userCount: 0, plan: 'starter', subStatus: 'active',
  status: 'active', cycle: 'monthly', amount: 999, nextPaymentDate: null, lastPaymentDate: null, createdAt: null,
});
const detay = (companyId: string) => ({
  companyId,
  profile: { companyName: `Detay ${companyId}`, taxNo: '', taxOffice: '', address: '', email: '', phone: '', iban: '', website: '' },
  owner: null, users: [], billing: { plan: 'starter', cycle: 'monthly' }, status: 'active', note: '', invoices: [],
});
const BAGLANTI = 'https://ornek.test/?invite=kod';
const NOT = 'Posta gönderimi bu ortamda kapalı.';
const bekle = async () => { await act(async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); await new Promise(r => setTimeout(r, 0)); }); };

async function kur(davet: () => Promise<Response>, toast: (m: string, t?: string) => void = () => {}): Promise<void> {
  authedFetch.mockImplementation(async (url: string) => {
    if (url === '/api/superadmin/tenants') return json({ tenants: [kiraci('A', 'Firma A'), kiraci('B', 'Firma B')] });
    if (url.endsWith('/invite')) return davet();
    const m = /^\/api\/superadmin\/tenants\/([AB])$/.exec(url);
    if (m?.[1]) return json(detay(m[1]));
    throw new Error(`beklenmeyen istek: ${url}`);
  });
  render(<SuperAdminPanel currentLanguage="tr" toast={toast} />);
  await bekle();
}
const ac = async (sira: 0 | 1) => { fireEvent.click(screen.getAllByRole('button', { name: 'Detay' })[sira]!); await bekle(); };
/** Çekmecenin dışındaki karartıya tıklamak çekmeceyi kapatır. */
const kapat = async () => { fireEvent.click(document.querySelector('.fixed.inset-0')!); await bekle(); };
const davetEt = async () => {
  fireEvent.change(screen.getByPlaceholderText('yeni@kullanici.com'), { target: { value: 'davetli@ornek.test' } });
  fireEvent.click(screen.getByRole('button', { name: /Davet Et/ }));
  await bekle();
};
const kutu = () => screen.queryByTestId('davet-sonucu');
const GITMEDI = async () => json({ success: true, emailSent: false, inviteUrl: BAGLANTI, neden: 'kapali', note: NOT });

describe('süper yönetici daveti — posta gitmeyince bağlantı', () => {
  it('bağlantı, neden ve «Kopyala» görünür', async () => {
    const yazilan = vi.fn(async () => {});
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: yazilan } });
    await kur(GITMEDI);
    await ac(0);
    await davetEt();
    expect(kutu()?.textContent).toContain(BAGLANTI);
    expect(kutu()?.textContent).toContain(NOT);
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Kopyala' })); });
    expect(yazilan).toHaveBeenCalledWith(BAGLANTI);
  });
  it.each([
    [false, 'Davet oluşturuldu (e-posta gönderilemedi — linki paylaşın).', 'info'],
    [true, 'Davet e-postası gönderildi.', 'success'],
  ] as const)('`emailSent: %s` → bildirim «%s»; posta gitmediyken «gönderildi» denmez', async (emailSent, metin, tur) => {
    const toast = vi.fn();
    await kur(async () => json({ success: true, emailSent, inviteUrl: BAGLANTI, note: NOT }), toast);
    await ac(0);
    await davetEt();
    expect(toast.mock.calls).toEqual([[metin, tur]]);
  });
  it('posta gittiyse kutu yok', async () => {
    await kur(async () => json({ success: true, emailSent: true, inviteUrl: BAGLANTI }));
    await ac(0);
    await davetEt();
    expect(kutu()).toBeNull();
  });
  it('çekmece kapanıp açılınca silinir; başka firmada görünmez', async () => {
    await kur(GITMEDI);
    await ac(0);
    await davetEt();
    await kapat();
    await ac(1);
    expect(kutu()).toBeNull();
    await kapat();
    await ac(0);
    expect(kutu()).toBeNull();
  });
  it('yanıt geç gelirse (çekmecede artık başka firma) o firmaya ÇİZİLMEZ', async () => {
    let birak: (r: Response) => void = () => {};
    await kur(() => new Promise<Response>(r => { birak = r; }));
    await ac(0);
    await davetEt();
    await kapat();
    await ac(1);
    await act(async () => { birak(await GITMEDI()); });
    await bekle();
    expect(kutu()).toBeNull();
  });
  it('yeni davet eski kutuyu siler', async () => {
    let sira = 0;
    await kur(async () => (sira++ === 0 ? GITMEDI() : json({ success: false, error: 'x' })));
    await ac(0);
    await davetEt();
    expect(kutu()).not.toBeNull();
    await davetEt();
    expect(kutu()).toBeNull();
  });
});
