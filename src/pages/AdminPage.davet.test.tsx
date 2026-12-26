// @vitest-environment jsdom
/**
 * AdminPage.davet.test.tsx — davet sonucu kutusu ve «E-posta (kendi sunucumuz)» sistem kartı (26.12.2026, şartname «Resend
 * kaldırılır» K6). GERÇEK `AdminPage`; sahte olan yalnız sunucu.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import type React from 'react';

const authFetch = vi.hoisted(() => vi.fn());
vi.mock('../services/authFetch', () => ({ authFetch }));
vi.mock('../firebase', () => ({
  db: {}, storage: {},
  auth: { currentUser: { uid: 'yonetici-1', getIdToken: async () => 'belirtec' }, onAuthStateChanged: () => () => {} },
}));
vi.mock('../lib/dbClient', async (asil) => {
  const a = await asil<typeof import('../lib/dbClient')>();
  return { ...a, onSnapshot: vi.fn(() => () => {}), updateDoc: vi.fn(async () => undefined) };
});
vi.mock('../components/DocumentDesigner', () => ({ default: () => null }));
vi.mock('../components/SuperAdminPanel', () => ({ default: () => null }));

import AdminPage from './AdminPage';
import { postaNedeniMetni } from '../lib/postaNedeni';

type AdminProps = React.ComponentProps<typeof AdminPage>;
const bos = () => {};
const toast = vi.fn();
const yanit = (kod: number, govde: unknown): Response => new Response(JSON.stringify(govde), { status: kod, headers: { 'Content-Type': 'application/json' } });
const BAGLANTI = 'https://ornek.test/?invite=kod';
let davetYaniti: () => Response;
let saglik: Record<string, unknown>;

beforeEach(() => {
  toast.mockClear();
  saglik = { status: 'ok', uptime: 1, env: 'test', firebase: true, posta: true, whatsapp: false, iyzico: false, timestamp: '' };
  authFetch.mockReset();
  authFetch.mockImplementation(async (yol: string) => (yol === '/api/admin/invite' ? davetYaniti() : yanit(404, {})));
  vi.stubGlobal('fetch', vi.fn(async (yol: string) => (yol === '/api/health' ? yanit(200, saglik) : yanit(503, {}))));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const bekle = async () => { await act(async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); await new Promise(r => setTimeout(r, 0)); }); };
const ciz = async (adminTab: AdminProps['adminTab'], dil: 'tr' | 'en' = 'tr', setActiveTab = bos) => {
  const p = {
    adminTab, setAdminTab: bos, isSuperAdmin: false, kpiCurrency: 'TRY', setKpiCurrency: bos,
    canAccess: () => true, hasFullAccess: () => true, currentLanguage: dil, currentT: {},
    orders: [], leads: [], inventory: [], exchangeRates: null, employees: [], inventoryMovements: [],
    userRole: 'Admin', user: { uid: 'yonetici-1', email: 'yonetici@ornek.test' }, isOwnerAdmin: false,
    auditLogs: [], companySettings: {}, setCompanySettings: bos, notifPrefs: {}, toggleNotifPref: bos,
    firestoreUsers: [], mikroSettings: {}, lucaSettings: {},
    setUserRole: bos, openConfirm: bos, toast, logAuditAction: async () => {}, setActiveTab,
  } as unknown as AdminProps;
  const r = render(<AdminPage {...p} />);
  await bekle();
  return r;
};
const davetEt = async (adres: string) => {
  const dugme = screen.getByRole('button', { name: /Davet Gönder|Send Invite/ });
  fireEvent.change(dugme.closest('form')!.querySelector('input[type="email"]')!, { target: { value: adres } });
  fireEvent.click(dugme);
  await bekle();
};
const kutu = () => screen.queryByTestId('davet-sonucu');

describe('davet sonucu', () => {
  it('posta gitmedi: başarı bildirimi YOK; amber kutuda adres, neden, bağlantı ve «Kopyala»', async () => {
    const yazilan = vi.fn(async () => {});
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: yazilan } });
    davetYaniti = () => yanit(200, { success: true, emailSent: false, inviteUrl: BAGLANTI, neden: 'dis-alici' });
    await ciz('users');
    await davetEt('davetli@ornek.test');
    expect(toast).not.toHaveBeenCalled();
    expect(kutu()?.className).toContain('bg-amber-50');
    expect(kutu()?.textContent).toContain('davetli@ornek.test');
    expect(kutu()?.textContent).toContain(`Davet bağlantısı oluşturuldu; e-posta gönderilemedi (${postaNedeniMetni('dis-alici', 'tr')}). Bağlantıyı kendiniz iletin.`);
    expect(kutu()?.textContent).toContain(BAGLANTI);
    fireEvent.click(screen.getByRole('button', { name: 'Kopyala' }));
    expect(yazilan).toHaveBeenCalledWith(BAGLANTI);
  });
  it('neden metni ekran dilinde', async () => {
    davetYaniti = () => yanit(200, { success: true, emailSent: false, inviteUrl: BAGLANTI, neden: 'kapali' });
    await ciz('users', 'en');
    await davetEt('davetli@ornek.test');
    expect(kutu()?.textContent).toContain(postaNedeniMetni('kapali', 'en'));
  });
  it('posta gitti: bugünkü başarı; yeni gönderim eski kutuyu siler', async () => {
    davetYaniti = () => yanit(200, { success: true, emailSent: false, inviteUrl: BAGLANTI, neden: 'kapali' });
    await ciz('users');
    await davetEt('bir@ornek.test');
    expect(kutu()).not.toBeNull();
    davetYaniti = () => yanit(200, { success: true, emailSent: true, inviteUrl: BAGLANTI });
    await davetEt('iki@ornek.test');
    expect(kutu()).toBeNull();
    expect(toast).toHaveBeenCalledWith('Davet gönderildi: iki@ornek.test', 'success');
  });
  it('success false: sunucunun `error` metni; kutu yok', async () => {
    davetYaniti = () => yanit(500, { success: false, error: 'Davet kaydedilemedi.' });
    await ciz('users');
    await davetEt('davetli@ornek.test');
    expect(toast).toHaveBeenCalledWith('Davet kaydedilemedi.', 'error');
    expect(kutu()).toBeNull();
  });
  it('yardım metinleri postaya koşulsuz güvenmez', async () => {
    const r = await ciz('users');
    expect(r.container.textContent).toContain('Davet edilen kişi davet bağlantısını açar');
    expect(r.container.textContent).not.toContain('postadaki');
    expect(r.container.textContent).not.toContain('E-posta ile davet linki gönder');
  });
});

describe('sistem kartı «E-posta (kendi sunucumuz)»', () => {
  const posta = () => {
    const ad = screen.getByText('E-posta (kendi sunucumuz)');
    const k = ad.closest('.rounded-2xl');
    if (!(k instanceof HTMLElement)) throw new Error('kart yok');
    return k;
  };
  it.each([[true, 'Yapılandırıldı'], [false, 'Yapılandırılmamış']])('`posta: %s` → «%s»; «Yapılandır» düğmesi yok', async (deger, durum) => {
    saglik.posta = deger;
    saglik.whatsapp = true;
    saglik.iyzico = true;
    await ciz('system');
    expect(posta().textContent).toContain(durum);
    expect(posta().textContent).toContain('ayar sunucu ortamından');
    expect(posta().querySelector('button')).toBeNull();
  });
});
