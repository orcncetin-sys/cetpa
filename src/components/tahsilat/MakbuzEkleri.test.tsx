// @vitest-environment jsdom
/**
 * MakbuzEkleri.test.tsx — Yönetim > Şirket Bilgileri «Makbuz ekleri» (şartname «Tahsilat makbuzu» MK15 «Ekran»).
 * GERÇEK `AdminPage`; sahte olan sunucu ve tarayıcının görsel tuvali (jsdom'da yok).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import type React from 'react';

const authFetch = vi.hoisted(() => vi.fn());
vi.mock('../../services/authFetch', () => ({ authFetch }));
vi.mock('../../firebase', () => ({
  db: {}, storage: {},
  auth: { currentUser: { uid: 'yonetici-1', getIdToken: async () => 'belirtec' }, onAuthStateChanged: () => () => {} },
}));
vi.mock('../../lib/dbClient', async (asil) => {
  const a = await asil<typeof import('../../lib/dbClient')>();
  return { ...a, onSnapshot: vi.fn(() => () => {}) };
});
vi.mock('../DocumentDesigner', () => ({ default: () => null }));
vi.mock('../SuperAdminPanel', () => ({ default: () => null }));

import AdminPage from '../../pages/AdminPage';

const UC = '/api/firma-kimligi/makbuz-ekleri';
const ESKI = 'data:image/png;base64,ZXNraQ==';
let ek: { kase: string | null; sicilNo: string | null; slogan: string | null; kisaAd: string | null };
let okuma: () => Response;
const cizimler: { dolgu: string; islem: string }[] = [];
const yanit = (govde: unknown, kod = 200) => new Response(JSON.stringify(govde), { status: kod });

beforeEach(() => {
  ek = { kase: ESKI, sicilNo: '111', slogan: 'Örnek slogan', kisaAd: null };
  okuma = () => yanit({ success: true, ek });
  cizimler.length = 0;
  authFetch.mockReset();
  authFetch.mockImplementation(async (url: string, init?: RequestInit) => {
    if (url !== UC) return yanit({}, 404);
    return init ? yanit({ success: true, ek }) : okuma();
  });
  vi.stubGlobal('fetch', vi.fn(async () => yanit({}, 503)));
  vi.stubGlobal('createImageBitmap', vi.fn(async () => ({ width: 4000, height: 1000 })));
  const ctx = {
    fillStyle: '',
    fillRect() { cizimler.push({ dolgu: this.fillStyle, islem: 'zemin' }); },
    drawImage() { cizimler.push({ dolgu: this.fillStyle, islem: 'gorsel' }); },
  };
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx as unknown as CanvasRenderingContext2D);
  vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockImplementation(function (this: HTMLCanvasElement, tur?: string) {
    return `data:${tur};base64,${btoa(`${this.width}x${this.height}`)}`;
  });
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const bekle = async () => { await act(async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); await new Promise(r => setTimeout(r, 0)); }); };
const ciz = async (userRole: string) => {
  const bos = () => {};
  const p = {
    adminTab: 'company', setAdminTab: bos, isSuperAdmin: false, kpiCurrency: 'TRY', setKpiCurrency: bos,
    canAccess: () => true, hasFullAccess: () => true, currentLanguage: 'tr', currentT: {},
    orders: [], leads: [], inventory: [], exchangeRates: null, employees: [], inventoryMovements: [],
    userRole, user: { uid: 'yonetici-1', email: 'yonetici@ornek.test' }, isOwnerAdmin: false,
    auditLogs: [], companySettings: {}, setCompanySettings: bos, notifPrefs: {}, toggleNotifPref: bos,
    firestoreUsers: [], mikroSettings: {}, lucaSettings: {},
    setUserRole: bos, openConfirm: bos, toast: bos, logAuditAction: async () => {}, setActiveTab: bos,
  } as unknown as React.ComponentProps<typeof AdminPage>;
  render(<AdminPage {...p} />);
  await bekle();
};
const yazimlar = () => authFetch.mock.calls.filter(c => c[0] === UC && c[1]);
const govde = () => JSON.parse(yazimlar()[0][1].body);
const kaydet = async () => {
  const dugmeler = screen.getAllByRole('button', { name: 'Kaydet' });
  fireEvent.click(dugmeler[dugmeler.length - 1]);
  await bekle();
};

describe('Makbuz ekleri', () => {
  it('Müdür: bileşen kurulmaz, istek gitmez', async () => {
    await ciz('Manager');
    expect(screen.queryByText('Makbuz ekleri')).toBeNull();
    expect(authFetch.mock.calls.filter(c => c[0] === UC)).toEqual([]);
  });

  it('yalnız değişen alan gider (POST + X-Cetpa-Method); boşaltılan alan null', async () => {
    await ciz('Admin');
    expect(screen.getByAltText('Kaşe ve imza')).toHaveAttribute('src', ESKI);
    fireEvent.change(screen.getByLabelText('Firma kısa adı'), { target: { value: '  Örnek  ' } });
    fireEvent.change(screen.getByLabelText('Slogan'), { target: { value: '' } });
    await kaydet();
    const [, init] = yazimlar()[0];
    expect(init.method).toBe('POST');
    expect(init.headers['X-Cetpa-Method']).toBe('PUT');
    expect(govde()).toEqual({ kisaAd: 'Örnek', slogan: null });
  });

  it('seçilen görsel beyaz tuvale düzleştirilir, sınıra küçültülür, önizlenir ve ham base64 gider', async () => {
    await ciz('Admin');
    fireEvent.change(screen.getByLabelText('Görsel seç (PNG ya da JPEG)'), { target: { files: [new File(['x'], 'kase.png', { type: 'image/png' })] } });
    await bekle();
    expect(cizimler).toEqual([{ dolgu: '#ffffff', islem: 'zemin' }, { dolgu: '#ffffff', islem: 'gorsel' }]);
    expect(screen.getByAltText('Kaşe ve imza').getAttribute('src')).toBe(`data:image/jpeg;base64,${btoa('2000x500')}`);
    expect(yazimlar()).toEqual([]);
    await kaydet();
    expect(govde()).toEqual({ kase: btoa('2000x500') });
  });

  it('kaldırma onaylıdır', async () => {
    await ciz('Admin');
    fireEvent.click(screen.getByRole('button', { name: 'Kaldır' }));
    await bekle();
    expect(yazimlar()).toEqual([]);
    const dugmeler = screen.getAllByRole('button', { name: 'Kaldır' });
    fireEvent.click(dugmeler[dugmeler.length - 1]);
    await bekle();
    expect(govde()).toEqual({ kase: null });
  });

  it('okunamayan kaydın üstüne yazılamaz', async () => {
    okuma = () => yanit({ success: false, error: 'Makbuz ekleri okunamadı.' }, 500);
    await ciz('Admin');
    expect(screen.getByLabelText('Slogan')).toBeDisabled();
    const dugmeler = screen.getAllByRole('button', { name: 'Kaydet' });
    expect(dugmeler[dugmeler.length - 1]).toBeDisabled();
  });
});
