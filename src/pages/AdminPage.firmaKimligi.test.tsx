// @vitest-environment jsdom
/**
 * AdminPage.firmaKimligi.test.tsx — Yönetim ekranında Şirket Bilgileri formu (kayıtlı değer ayrı uçtan, depoya yazılmadan) ve
 * «Son Siparişler» tablosu (satırdan sipariş açma, Türkçe durum etiketi). GERÇEK `AdminPage` çizilir; sahte olan yalnız sunucu
 * (`authFetch`, `setDoc`) ve sayfanın bu işle ilgisiz ağır parçaları. Sonda `App.tsx` bağlantısının iki kaynak çiti.
 */
import React, { useState } from 'react';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { Order } from '../types';
import { kodSatirlari, SRC_KOK } from '../test/kaynakTarama';

const authFetch = vi.hoisted(() => vi.fn());
const setDoc = vi.hoisted(() => vi.fn(async (..._a: unknown[]) => undefined));
vi.mock('../services/authFetch', () => ({ authFetch }));
vi.mock('../firebase', () => ({
  db: {}, storage: {},
  auth: { currentUser: { uid: 'yonetici-1', getIdToken: async () => 'belirtec' }, onAuthStateChanged: () => () => {} },
}));
vi.mock('../lib/dbClient', async (asil) => {
  const a = await asil<typeof import('../lib/dbClient')>();
  return { ...a, onSnapshot: vi.fn(() => () => {}), setDoc };
});
vi.mock('../components/DocumentDesigner', () => ({ default: () => null }));
vi.mock('../components/SuperAdminPanel', () => ({ default: () => null }));
// Aynı sekmedeki «Makbuz ekleri» kendi «Kaydet»i ve kendi ucu olan AYRI bileşen (testleri: components/tahsilat/MakbuzEkleri.test.tsx).
vi.mock('../components/tahsilat/MakbuzEkleri', () => ({ default: () => null }));

import AdminPage from './AdminPage';

type AdminProps = React.ComponentProps<typeof AdminPage>;

const KIMLIK = {
  companyName: 'Örnek Yapı A.Ş.', taxNo: '0000000000', taxOffice: 'Örnek Dairesi', address: 'Örnek Sokak 1', email: 'bilgi@ornek.test',
  phone: null, iban: 'TR00 0000', website: 'https://ornek.test', signature: 'Saygılarımızla\nÖrnek Yapı',
};
/** Formdaki sıra: sekiz giriş + imza alanı. */
const SIRA = ['companyName', 'taxNo', 'taxOffice', 'address', 'email', 'phone', 'iban', 'website', 'signature'] as const;
const BEKLENEN = SIRA.map(a => KIMLIK[a] ?? '');

const yanit = (kod: number, govde: unknown): Response => new Response(JSON.stringify(govde), { status: kod });
const basarili = () => yanit(200, { success: true, kimlik: KIMLIK });
let kimlikYaniti: () => Response | Promise<Response> = basarili;
const okumaSayisi = () => authFetch.mock.calls.filter(c => c[0] === '/api/firma-kimligi').length;
const toast = vi.fn();

beforeEach(() => {
  kimlikYaniti = basarili;
  toast.mockReset();
  setDoc.mockClear();
  authFetch.mockReset();
  authFetch.mockImplementation(async (yol: string) => (yol === '/api/firma-kimligi' ? kimlikYaniti() : yanit(404, {})));
});
afterEach(() => { cleanup(); });

const bekle = async () => { await act(async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); }); };
const bos = () => {};

function Sarmal({ ek }: { ek: Partial<AdminProps> }) {
  const [companySettings, setCompanySettings] = useState<Record<string, unknown>>({});
  const [adminTab, setAdminTab] = useState<AdminProps['adminTab']>(ek.adminTab ?? 'company');
  const p: AdminProps = {
    isSuperAdmin: false, kpiCurrency: 'TRY', setKpiCurrency: bos,
    canAccess: () => true, hasFullAccess: () => true, currentLanguage: 'tr', currentT: {},
    orders: [], leads: [], inventory: [], exchangeRates: null, employees: [], inventoryMovements: [],
    userRole: 'Admin', user: { uid: 'yonetici-1', email: 'yonetici@ornek.test' }, isOwnerAdmin: false,
    auditLogs: [], notifPrefs: {}, toggleNotifPref: bos,
    firestoreUsers: [], mikroSettings: {}, lucaSettings: {},
    setUserRole: bos, openConfirm: bos, toast, logAuditAction: async () => {}, setActiveTab: bos,
    ...ek,
    adminTab, setAdminTab, companySettings, setCompanySettings,
  };
  // Alt sekme değiştirmenin gerçek yolu kenar çubuğudur (sayfa dışında): düğmeler onu canlandırır.
  return (
    <>
      <button type="button" onClick={() => setAdminTab('overview')}>test-genel</button>
      <button type="button" onClick={() => setAdminTab('company')}>test-sirket</button>
      <AdminPage {...p} />
    </>
  );
}
const ciz = async (ek: Partial<AdminProps> = {}) => { const r = render(<Sarmal ek={ek} />); await bekle(); return r; };

const kart = (baslik: string): HTMLElement => {
  const k = screen.getByRole('heading', { name: baslik }).closest('.rounded-2xl');
  if (!(k instanceof HTMLElement)) throw new Error(`kart yok: ${baslik}`);
  return k;
};
const alanlar = (baslik = 'Şirket Bilgileri') => [...kart(baslik).querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('input, textarea')];
const degerler = (baslik?: string) => alanlar(baslik).map(a => a.value);
const yaz = (alan: (typeof SIRA)[number], deger: string) => fireEvent.change(alanlar()[SIRA.indexOf(alan)], { target: { value: deger } });
const kaydet = async () => { fireEvent.click(screen.getByRole('button', { name: 'Kaydet' })); await bekle(); };
const yamalar = () => setDoc.mock.calls.map(c => c[1]);

describe('Şirket Bilgileri formu', () => {
  it('açılışta kayıtlı değerler alanlarda görünür; tek okuma yapılır', async () => {
    await ciz();
    expect(degerler()).toEqual(BEKLENEN);
    expect(okumaSayisi()).toBe(1);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('başka alt sekmede okuma yapılmaz; görünüm her açıldığında yeniden okunur', async () => {
    await ciz({ adminTab: 'overview' });
    expect(okumaSayisi()).toBe(0);
    fireEvent.click(screen.getByText('test-sirket'));
    await bekle();
    fireEvent.click(screen.getByText('test-genel'));
    fireEvent.click(screen.getByText('test-sirket'));
    await bekle();
    expect(okumaSayisi()).toBe(2);
  });

  it('yazdıktan SONRA gelen yanıt o alanı ezmez', async () => {
    let birak: (r: Response) => void = bos;
    kimlikYaniti = () => new Promise<Response>(coz => { birak = coz; });
    await ciz();
    yaz('companyName', 'Yeni Unvan');
    await act(async () => { birak(basarili()); });
    await bekle();
    expect(degerler()).toEqual(['Yeni Unvan', ...BEKLENEN.slice(1)]);
  });

  it('görünümden çıkılınca bekleyen okuma iptal: geç gelen eski yanıt yeni değeri ezmez', async () => {
    let birak: (r: Response) => void = bos;
    kimlikYaniti = () => new Promise<Response>(coz => { birak = coz; });
    await ciz();
    kimlikYaniti = basarili;
    fireEvent.click(screen.getByText('test-genel'));
    fireEvent.click(screen.getByText('test-sirket'));
    await bekle();
    await act(async () => { birak(yanit(200, { success: true, kimlik: { ...KIMLIK, companyName: 'Eski Unvan' } })); });
    await bekle();
    expect(degerler()).toEqual(BEKLENEN);
  });

  it('hiçbir alana dokunmadan «Kaydet»: sunucudan dolan alanlar yamaya GİRMEZ (istek yok)', async () => {
    await ciz();
    await kaydet();
    expect(setDoc).not.toHaveBeenCalled();
    expect(toast).toHaveBeenCalledWith('Değişiklik yok', 'info');
  });

  it('bir alan değişince yama yalnız o alanı taşır; kayıttan sonra ekrandaki değerler kalır', async () => {
    await ciz();
    yaz('taxOffice', 'Başka Daire');
    await kaydet();
    expect(yamalar()).toEqual([{ 'companySettings.taxOffice': 'Başka Daire' }]);
    expect(degerler()).toEqual(BEKLENEN.map((d, i) => (i === SIRA.indexOf('taxOffice') ? 'Başka Daire' : d)));
  });

  it('silinen alan boş kalır (alt sekmeye gidip dönünce de) ve yama boş dize taşır', async () => {
    await ciz();
    yaz('address', '');
    yaz('signature', '');
    expect(alanlar()[SIRA.indexOf('address')].value).toBe('');
    fireEvent.click(screen.getByText('test-genel'));
    fireEvent.click(screen.getByText('test-sirket'));
    await bekle();
    expect(alanlar()[SIRA.indexOf('address')].value).toBe('');
    expect(alanlar()[SIRA.indexOf('signature')].value).toBe('');
    await kaydet();
    expect(yamalar()).toEqual([{ 'companySettings.address': '', 'companySettings.signature': '' }]);
  });

  it('okuma hatası: form boş açılır, satır yazar, form çalışır; sonraki başarılı okuma satırı kaldırır', async () => {
    kimlikYaniti = () => yanit(500, { success: false, error: 'x' });
    await ciz();
    expect(screen.getByRole('alert').textContent).toBe('Kayıtlı bilgiler okunamadı');
    expect(degerler()).toEqual(SIRA.map(() => ''));
    yaz('iban', 'TR00 1111');
    await kaydet();
    expect(yamalar()).toEqual([{ 'companySettings.iban': 'TR00 1111' }]);
    kimlikYaniti = basarili;
    fireEvent.click(screen.getByText('test-genel'));
    fireEvent.click(screen.getByText('test-sirket'));
    await bekle();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(alanlar()[0].value).toBe(KIMLIK.companyName);
  });

  it('sonraki okuma başarısız olursa önceki kayıtlı değerler korunur', async () => {
    await ciz();
    kimlikYaniti = () => yanit(500, {});
    fireEvent.click(screen.getByText('test-genel'));
    fireEvent.click(screen.getByText('test-sirket'));
    await bekle();
    expect(screen.getByRole('alert')).toBeTruthy();
    expect(degerler()).toEqual(BEKLENEN);
  });

  it('İngilizce dilde hata satırı İngilizce', async () => {
    kimlikYaniti = () => yanit(403, {});
    await ciz({ currentLanguage: 'en' });
    expect(screen.getByRole('alert').textContent).toBe('Could not read saved details');
  });
});

const SIPARISLER = [
  { id: 'sip-000001', orderNumber: 'SP-1', customerName: 'Ayşe Örnek', totalPrice: 10, status: 'Delivered' },
  { id: 'sip-000002', orderNumber: 'SP-2', customerName: '', totalPrice: 20, status: 'Pending' },
  { id: 'sip-000003', orderNumber: 'SP-3', customerName: 'Özgür Deneme', totalPrice: 30 },
  { id: 'sip-000004', orderNumber: 'SP-4', customerName: 'Işıl Deneme', totalPrice: 40, status: 'Bilinmeyen' },
] as unknown as Order[];
const tabloSatirlari = (baslik = 'Son Siparişler') => [...kart(baslik).querySelectorAll<HTMLTableRowElement>('tbody tr')];
const durumHucreleri = (baslik?: string) => tabloSatirlari(baslik).map(tr => tr.cells[2].textContent);

describe('«Son Siparişler»', () => {
  it('satıra tıklamak o siparişle TEK çağrı üretir', async () => {
    const onSiparisAc = vi.fn();
    await ciz({ adminTab: 'overview', orders: SIPARISLER, onSiparisAc });
    const satir = tabloSatirlari()[2];
    expect(satir.className).toContain('cursor-pointer');
    fireEvent.click(satir.cells[1]);
    expect(onSiparisAc.mock.calls).toEqual([[SIPARISLER[2]]]);
  });

  it('ad doğal bir düğmedir, kendi işleyicisi yoktur; tıklaması satıra kabarıp TEK çağrı üretir', async () => {
    const onSiparisAc = vi.fn();
    await ciz({ adminTab: 'overview', orders: SIPARISLER, onSiparisAc });
    const dugme = screen.getByRole<HTMLButtonElement>('button', { name: 'Ayşe Örnek siparişini aç' });
    expect(dugme.type).toBe('button');
    const anahtar = Object.keys(dugme).find(k => k.startsWith('__reactProps'));
    if (!anahtar) throw new Error('React özellikleri okunamadı');
    const ozellikler = (dugme as unknown as Record<string, Record<string, unknown>>)[anahtar];
    expect(ozellikler.type).toBe('button');
    for (const ad of ['onClick', 'onKeyDown', 'onKeyUp']) expect(ozellikler[ad]).toBeUndefined();
    fireEvent.click(dugme);
    expect(onSiparisAc.mock.calls).toEqual([[SIPARISLER[0]]]);
  });

  it('adsız siparişte görünen metin «—», erişilebilir ad sipariş numarasıyla', async () => {
    await ciz({ adminTab: 'overview', orders: SIPARISLER, onSiparisAc: vi.fn() });
    expect(screen.getByRole('button', { name: 'SP-2 siparişini aç' }).textContent).toBe('—');
  });

  it('İngilizce erişilebilir ad', async () => {
    await ciz({ adminTab: 'overview', orders: SIPARISLER, onSiparisAc: vi.fn(), currentLanguage: 'en' });
    expect(screen.getByRole('button', { name: 'Open order of Ayşe Örnek' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Open order of SP-2' })).toBeTruthy();
  });

  it('prop yoksa düğme ve el işaretçisi yok', async () => {
    await ciz({ adminTab: 'overview', orders: SIPARISLER });
    for (const tr of tabloSatirlari()) {
      expect(tr.querySelector('button')).toBeNull();
      expect(tr.className).not.toContain('cursor-pointer');
      const anahtar = Object.keys(tr).find(k => k.startsWith('__reactProps'));
      expect((tr as unknown as Record<string, Record<string, unknown>>)[anahtar ?? '']?.onClick).toBeUndefined();
    }
  });

  it('durum Türkçe dilde Türkçe etiket; durumsuz «—»; birlik dışı durum ham değer', async () => {
    await ciz({ adminTab: 'overview', orders: SIPARISLER });
    expect(durumHucreleri()).toEqual(['Teslim Edildi', 'Bekliyor', '—', 'Bilinmeyen']);
  });

  it('durum İngilizce dilde İngilizce', async () => {
    await ciz({ adminTab: 'overview', orders: SIPARISLER, currentLanguage: 'en' });
    expect(durumHucreleri('Recent Orders')).toEqual(['Delivered', 'Pending', '—', 'Bilinmeyen']);
  });
});

describe('App.tsx bağlantısı (kaynak çiti)', () => {
  const app = kodSatirlari(join(SRC_KOK, 'App.tsx')).map(s => s.kod).join('\n');

  it('`<AdminPage`, `onSiparisAc`i `canAccess(\'orders\')` koşuluyla ve Online Siparişler ile AYNI işlevle alır', () => {
    const yonetim = app.match(/<AdminPage\b[\s\S]*?\/>/)?.[0] ?? '';
    expect(yonetim).toMatch(/\bonSiparisAc=\{canAccess\('orders'\) \? siparisiAc : undefined\}/);
    const magaza = app.match(/<OnlineSiparislerPage\b[\s\S]*?\/>/)?.[0] ?? '';
    expect(magaza).toMatch(/\bonSiparisAc=\{siparisiAc\}/);
    expect(app).toMatch(/const siparisiAc = \(order: Order\) => \{\s*setSelectedOrder\(order\);\s*setActiveTab\('orders'\);\s*trackView\(/);
  });

  it('oturum dinleyicisi depoyu her turda, `if (!u)` dalından ÖNCE sıfırlar', () => {
    const bas = app.indexOf('onAuthStateChanged(auth, (u) => {');
    const dal = app.indexOf('if (!u) {', bas);
    expect(bas).toBeGreaterThan(-1);
    expect(dal).toBeGreaterThan(bas);
    // KOŞULSUZ ve dalın hemen önünde: `if (u) …`, `if (!u) …` ya da bir bloğa sarılmış sıfırlama bu iddiayı geçemez (yorum satırları sayılmaz).
    const govde = app.slice(bas, dal).split('\n').filter(satir => !satir.trim().startsWith('//')).join('\n');
    expect(govde).toMatch(/;\s*\n\s*setCompanySettings\(\{\}\);\s*$/);
  });
});
