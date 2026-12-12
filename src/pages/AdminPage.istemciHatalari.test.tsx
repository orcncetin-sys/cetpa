// @vitest-environment jsdom
/**
 * AdminPage.istemciHatalari.test.tsx — Yönetici ekranının «Sistem» sekmesindeki «Son Uygulama Hataları» kartı (YY-1.1 K6; 12.12.2026).
 *
 * GERÇEK `AdminPage` çizilir; sahte olan yalnız sunucu (`authFetch`) ve sayfanın bu işle ilgisiz ağır parçaları. KİLİTLENEN DEĞİŞMEZLER:
 *   1. Kart `GET /api/istemci-hatalari`'dan okunur: sekme açılışında BİR KEZ, «Yenile» düğmesiyle yeniden. `clientErrors` dinleyicisi YOK.
 *   2. Sütunlar: zaman, sekme, alt sekme, sürüm, tür, ileti. E-posta sütunu yok; DOM'da e-posta yok.
 *   3. Eski şemalı kayıt (sunucu eşlemesinden gelen, sekmesi / sürümü `bilinmiyor`) çizilir.
 *   4. Başka sekmede istek yok; okuma başarısızsa kart hata satırı gösterir (eski liste korunur).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type React from 'react';

const authFetch = vi.hoisted(() => vi.fn());
const onSnapshot = vi.hoisted(() => vi.fn(() => () => {}));
vi.mock('../services/authFetch', () => ({ authFetch }));
vi.mock('../firebase', () => ({
  db: {}, storage: {},
  auth: { currentUser: { uid: 'yonetici-1', getIdToken: async () => 'belirtec' }, onAuthStateChanged: () => () => {} },
}));
vi.mock('../lib/dbClient', async (asil) => {
  const a = await asil<typeof import('../lib/dbClient')>();
  return { ...a, onSnapshot, updateDoc: vi.fn(async () => undefined) };
});
vi.mock('../components/DocumentDesigner', () => ({ default: () => null }));
vi.mock('../components/SuperAdminPanel', () => ({ default: () => null }));

import AdminPage from './AdminPage';
import type { IstemciHatalariYaniti } from '../lib/istemciHatasi';

type AdminProps = React.ComponentProps<typeof AdminPage>;
const UC = '/api/istemci-hatalari';
const bos = () => {};
const yanit = (kod: number, govde: unknown): Response => new Response(JSON.stringify(govde), { status: kod, headers: { 'Content-Type': 'application/json' } });

const KAYITLAR: IstemciHatalariYaniti = {
  kayitlar: [
    { id: 'k1', zaman: '2026-12-12T08:30:00.000Z', tur: 'react-sinir', ileti: "Cannot read properties of undefined (reading 'localeCompare')", yigin: '', bilesenYigini: '',
      sekme: 'muhasebe', altSekme: 'faturalar', surum: '0123456789abcdef', yol: '/muhasebe', kaynak: '', tarayici: '' },
    // Eski şemalı kayıt: sunucu `kind` → `tur`, `message` → `ileti` eşlemiş; sekme / sürüm yok → `bilinmiyor`.
    { id: 'k2', zaman: '2026-12-01T10:00:00.000Z', tur: 'error', ileti: 'Eski kayıt iletisi', yigin: '', bilesenYigini: '',
      sekme: 'bilinmiyor', altSekme: '', surum: 'bilinmiyor', yol: '/crm', kaynak: '', tarayici: '' },
  ],
  sayimlar: { son24Saat: [], son7Gun: [] },
};

let istekler: Array<{ yol: string; yontem: string }> = [];
let ucYaniti: () => Response = () => yanit(200, KAYITLAR);
beforeEach(() => {
  istekler = [];
  ucYaniti = () => yanit(200, KAYITLAR);
  onSnapshot.mockClear();
  authFetch.mockReset();
  authFetch.mockImplementation(async (yol: string, init?: RequestInit) => {
    istekler.push({ yol, yontem: init?.method ?? 'GET' });
    return yol === UC ? ucYaniti() : yanit(404, {});
  });
  vi.stubGlobal('fetch', vi.fn(async () => yanit(503, {})));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const bekle = async () => { await act(async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); }); };
const ciz = async (adminTab: AdminProps['adminTab'] = 'system') => {
  const p = {
    adminTab, setAdminTab: bos, isSuperAdmin: false, kpiCurrency: 'TRY', setKpiCurrency: bos,
    canAccess: () => true, hasFullAccess: () => true, currentLanguage: 'tr', currentT: {},
    orders: [], leads: [], inventory: [], exchangeRates: null, employees: [], inventoryMovements: [],
    userRole: 'Admin', user: { uid: 'yonetici-1', email: 'yonetici@cetpa.test' }, isOwnerAdmin: false,
    auditLogs: [], companySettings: {}, setCompanySettings: bos, notifPrefs: {}, toggleNotifPref: bos,
    firestoreUsers: [], mikroSettings: {}, lucaSettings: {},
    setUserRole: bos, openConfirm: bos, toast: bos, logAuditAction: async () => {}, setActiveTab: bos,
  } as unknown as AdminProps;
  const r = render(<AdminPage {...p} />);
  await bekle();
  return r;
};
const hataIstekleri = () => istekler.filter(i => i.yol === UC);
const kart = (): HTMLElement => {
  const k = screen.getByRole('heading', { name: /Son Uygulama Hataları/ }).closest('.apple-card');
  if (!(k instanceof HTMLElement)) throw new Error('kart yok');
  return k;
};

describe('«Son Uygulama Hataları» kartı (K6)', () => {
  it('sekme açılışında sunucu ucundan BİR KEZ okunur; koleksiyon dinleyicisi YOK', async () => {
    await ciz();
    expect(hataIstekleri()).toEqual([{ yol: UC, yontem: 'GET' }]);
    expect(onSnapshot).not.toHaveBeenCalledWith(expect.objectContaining({ path: 'clientErrors' }));
    expect(onSnapshot.mock.calls.flat().some(a => JSON.stringify(a).includes('clientErrors'))).toBe(false);
  });

  it('sütunlar: zaman, sekme, alt sekme, sürüm, tür, ileti; satırlar görünür', async () => {
    await ciz();
    const k = kart();
    const basliklar = within(k).getAllByRole('columnheader').map(h => h.textContent);
    expect(basliklar).toEqual(['Zaman', 'Sekme', 'Alt sekme', 'Sürüm', 'Tür', 'İleti']);
    const satirlar = within(k).getAllByRole('row').slice(1);
    expect(satirlar).toHaveLength(2);
    const ilk = within(satirlar[0]).getAllByRole('cell').map(c => c.textContent);
    expect(ilk.slice(1)).toEqual(['muhasebe', 'faturalar', '0123456789abcdef', 'react-sinir', "Cannot read properties of undefined (reading 'localeCompare')"]);
    expect(ilk[0]).not.toBe('—');
    expect(within(k).getByText('2 kayıt')).toBeTruthy();
  });

  it('eski şemalı kayıt çizilir: sekme / sürüm `bilinmiyor`, alt sekme `—`', async () => {
    await ciz();
    const satir = within(kart()).getAllByRole('row')[2];
    expect(within(satir).getAllByRole('cell').map(c => c.textContent).slice(1)).toEqual(['bilinmiyor', '—', 'bilinmiyor', 'error', 'Eski kayıt iletisi']);
  });

  it('e-posta DOM\'da yok (sütun yok; yanıtta da yok)', async () => {
    await ciz();
    expect(kart().textContent).not.toMatch(/@/);
    expect(within(kart()).queryByText(/e-?posta/i)).toBeNull();
  });

  it('«Yenile» düğmesi ucu yeniden çağırır ve yeni satırları gösterir', async () => {
    await ciz();
    ucYaniti = () => yanit(200, { ...KAYITLAR, kayitlar: [{ ...KAYITLAR.kayitlar[0], id: 'k3', ileti: 'Yeni gelen hata' }] });
    fireEvent.click(within(kart()).getByRole('button', { name: /Yenile/ }));
    await bekle();
    expect(hataIstekleri()).toHaveLength(2);
    expect(within(kart()).getByText('Yeni gelen hata')).toBeTruthy();
    expect(within(kart()).getByText('1 kayıt')).toBeTruthy();
  });

  it('kayıt yoksa «Temiz»', async () => {
    ucYaniti = () => yanit(200, { kayitlar: [], sayimlar: { son24Saat: [], son7Gun: [] } });
    await ciz();
    expect(within(kart()).getByText('Temiz')).toBeTruthy();
    expect(within(kart()).getByText(/Kayıtlı hata yok/)).toBeTruthy();
  });

  it('okuma reddedilirse (403) hata satırı çıkar; önceki liste korunur', async () => {
    await ciz();
    ucYaniti = () => yanit(403, { error: 'Bu kayıtları görme yetkiniz yok.' });
    fireEvent.click(within(kart()).getByRole('button', { name: /Yenile/ }));
    await bekle();
    expect(within(kart()).getByRole('alert').textContent).toBe('Hata kayıtları okunamadı.');
    expect(within(kart()).getByText('Eski kayıt iletisi')).toBeTruthy();
  });

  it('başka sekmede (kullanıcılar) hiç istek atılmaz', async () => {
    await ciz('users');
    expect(hataIstekleri()).toEqual([]);
  });
});
