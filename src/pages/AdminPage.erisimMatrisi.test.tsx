// @vitest-environment jsdom
/**
 * AdminPage.erisimMatrisi.test.tsx — Admin → «Departman Erişim Matrisi» GERÇEĞİ gösterir (O4-B4, 08.12.2026).
 *
 * Hata: matris yalnız yerel durumdu (`accessMatrix`, tıklayınca dönen emojiler); hiçbir yetki denetimi onu okumuyordu. Altındaki
 * «Değişiklikler otomatik kaydedilir» ve «tüm giriş yapmış kullanıcılar admin haklarına sahiptir» metinleri yanlıştı.
 * Şimdi matris SALT OKUNUR ve `TAB_PERMISSIONS`'tan (lib/sekmeYetkileri.ts; `App.tsx` `canAccess` aynı nesneyi okur) türetilir.
 *   • her hücre tablodaki satırla aynı: ✅ tam, 👁 salt okunur, ❌ yok;
 *   • hücre tıklanamaz (düğme yok, tıklayınca değişmez), «Varsayılana sıfırla» yok;
 *   • iki yanlış metin yok; yerine tek cümle.
 * GERÇEK `AdminPage` çizilir (kalıp: AdminPage.musteriHesabi.test.tsx); sahte olan yalnız sunucu ve ağır alt bileşenler.
 */
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';

vi.mock('../services/authFetch', () => ({ authFetch: vi.fn(async () => new Response('{}', { status: 404 })) }));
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
import { TAB_PERMISSIONS } from '../lib/sekmeYetkileri';
import { UserRole } from '../types';

type AdminProps = React.ComponentProps<typeof AdminPage>;
const bos = () => {};

// Sütun sırası ekrandaki başlık sırasıdır; bölüm → sekme eşlemesi BİLEREK burada ayrıca yazılı (eşleme kayarsa test kırılsın).
const SUTUNLAR: Array<[string, UserRole]> = [
  ['Admin', UserRole.Admin], ['Manager', UserRole.Manager], ['Muhasebe', UserRole.Accounting], ['Satış', UserRole.Sales],
  ['Depo', UserRole.Logistics], ['IK', UserRole.HR], ['Satın Alma', UserRole.Purchasing],
];
const BOLUMLER: Array<[string, string]> = [
  ['Dashboard', 'dashboard'], ['CRM & Satış', 'crm'], ['Envanter', 'inventory'], ['Lojistik & Depo', 'lojistik'],
  ['Muhasebe & Finans', 'muhasebe'], ['Satın Alma', 'satin-alma'], ['İnsan Kaynakları', 'ik'], ['Risk & Uyarılar', 'risk'],
  ['Raporlar', 'reports'], ['Entegrasyonlar', 'integrations'], ['Admin', 'admin'],
];
const beklenen = (sekme: string, rol: UserRole): string => {
  const t = TAB_PERMISSIONS[sekme];
  return t.full.includes(rol) ? '✅' : t.readonly.includes(rol) ? '👁' : '❌';
};

function ciz() {
  const p = {
    adminTab: 'access', setAdminTab: bos, isSuperAdmin: false, kpiCurrency: 'TRY', setKpiCurrency: bos,
    canAccess: () => true, hasFullAccess: () => true, currentLanguage: 'tr', currentT: {},
    orders: [], leads: [], inventory: [], exchangeRates: null, employees: [], inventoryMovements: [],
    userRole: 'Admin', user: { uid: 'yonetici-1', email: 'yonetici@cetpa.test' }, isOwnerAdmin: false,
    auditLogs: [], companySettings: {}, setCompanySettings: bos, notifPrefs: {}, toggleNotifPref: bos,
    firestoreUsers: [], mikroSettings: {}, lucaSettings: {},
    setUserRole: bos, openConfirm: bos, toast: bos, logAuditAction: async () => {}, setActiveTab: bos,
  } as unknown as AdminProps;
  return render(<AdminPage {...p} />);
}
afterEach(() => { cleanup(); });

describe('Admin — Departman Erişim Matrisi gerçek yetki tablosundan (O4-B4)', () => {
  it('her hücre TAB_PERMISSIONS ile aynı (✅ tam / 👁 salt okunur / ❌ yok); başlıklar 7 iç rol', () => {
    ciz();
    const tablo = screen.getByRole('table');
    const basliklar = within(tablo).getAllByRole('columnheader').map(h => h.textContent);
    expect(basliklar).toEqual(['Bölüm', ...SUTUNLAR.map(([ad]) => ad)]);
    const satirlar = within(tablo).getAllByRole('row').slice(1);
    expect(satirlar).toHaveLength(BOLUMLER.length);
    BOLUMLER.forEach(([bolum, sekme], i) => {
      const hucreler = within(satirlar[i]).getAllByRole('cell');
      expect(hucreler[0].textContent, bolum).toBe(bolum);
      SUTUNLAR.forEach(([ad, rol], j) => {
        expect(hucreler[j + 1].textContent, `${bolum} × ${ad}`).toBe(beklenen(sekme, rol));
      });
    });
  });

  it('bilinen satırlar: Muhasebe & Finans × Manager 👁, Admin bölümü yalnız Admin ✅', () => {
    ciz();
    const satir = (bolum: string) => within(screen.getByRole('table')).getAllByRole('row').find(r => within(r).queryAllByRole('cell')[0]?.textContent === bolum);
    const muh = within(satir('Muhasebe & Finans')!).getAllByRole('cell').map(c => c.textContent);
    expect(muh.slice(1, 3)).toEqual(['✅', '👁']);
    const adm = within(satir('Admin')!).getAllByRole('cell').map(c => c.textContent);
    expect(adm.slice(1)).toEqual(['✅', '❌', '❌', '❌', '❌', '❌', '❌']);
  });

  it('hücre tıklanamaz: tabloda düğme yok, tıklayınca değer değişmez; «Varsayılana sıfırla» yok', () => {
    ciz();
    const tablo = screen.getByRole('table');
    expect(within(tablo).queryAllByRole('button')).toHaveLength(0);
    const ilk = within(tablo).getAllByRole('cell')[1];
    const once = ilk.textContent;
    fireEvent.click(ilk);
    expect(ilk.textContent).toBe(once);
    expect(screen.queryByText('Varsayılana sıfırla')).toBeNull();
  });

  it('iki yanlış metin kalktı; yerine tek cümle', () => {
    const { container } = ciz();
    const metin = container.textContent ?? '';
    expect(metin).not.toContain('Değişiklikler otomatik kaydedilir');
    expect(metin).not.toContain('tüm giriş yapmış kullanıcılar admin haklarına sahiptir');
    expect(metin).not.toContain('gelecek bir fazda');
    expect(screen.getAllByText('Yetkiler rol kurallarından gelir; bu ekrandan değişmez.')).toHaveLength(1);
  });
});
