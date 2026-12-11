/**
 * OrdersPage.aracDuzenle.test.tsx — Lojistik › Araç Takip: kayıtlı aracın düzenlenmesi, sayfa GERÇEKTEN çizilerek (08.12.2026).
 *
 * Bulgu: `vehicles`'a yazan üç satır vardı (ekle, yalnız durum, sil); kayıtlı aracın sürücüsü / telefonu / km'si / bakım
 * tarihi değiştirilemiyordu. Mikro depo içe aktarmasının açtığı araç kartında bu alanlar hep boş kalıyordu; tek yol silip
 * yeniden eklemekti (yeni kimlik → basılı QR etiketi ve konum kaydı eski kimlikte kalır). Durum seçimi ve silme hata
 * verince ekranda hiçbir şey görünmüyordu.
 *
 * Sınanan: kartta «Düzenle» → form kayıttan dolar → «Kaydet» AYNI kimliğe `updateDoc` yazar (yeni kayıt açmaz); Mikro
 * kaynaklı araçta plaka kilitli ve yamada yok, durum hiçbir düzenlemede yamada yok (içe aktarma ikisini her koşuda yeniden
 * yazar); düzenlemeden kalan taslak yeni kayda taşınmaz; durum / silme hatası bildirilir. Saf yama kuralları
 * `utils/aracDuzenleme.test.ts`'te.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act, within } from '@testing-library/react';
import type { ComponentProps } from 'react';
import OrdersPage from './OrdersPage';
import { translations } from '../translations';
import { useAppStore } from '../store/appStore';
import { op } from '../i18n/orders';
import { oc } from '../i18n/ortak';
import type { Vehicle } from '../types';

// ── Düzenek: abonelik açılmaz, ağ çağrısı yapılmaz; `vehicles` yazımları kaydedilir ─────────────────────────────────────
type Ref = { coll: string; id: string };
const { addDoc, updateDoc, deleteDoc } = vi.hoisted(() => ({
  addDoc: vi.fn<(ref: { path: string }, veri: Record<string, unknown>) => Promise<{ id: string }>>(() => Promise.resolve({ id: 'yeni-1' })),
  updateDoc: vi.fn<(ref: Ref, veri: Record<string, unknown>) => Promise<void>>(() => Promise.resolve()),
  deleteDoc: vi.fn<(ref: Ref) => Promise<void>>(() => Promise.resolve()),
}));
vi.mock('../lib/dbClient', async (asil) => ({
  ...(await asil<typeof import('../lib/dbClient')>()),
  onSnapshot: () => () => {},
  setDoc: vi.fn(() => Promise.resolve()),
  addDoc, updateDoc, deleteDoc,
}));
vi.mock('../services/authFetch', () => ({
  authFetch: vi.fn(() => Promise.resolve({ ok: true, json: () => Promise.resolve({ success: false }) })),
}));
vi.mock('../lib/confirm', async (asil) => ({
  ...(await asil<typeof import('../lib/confirm')>()),
  confirmDelete: () => Promise.resolve(true),
}));

type Props = ComponentProps<typeof OrdersPage>;
const bos = () => {};
const sozBos = () => Promise.resolve();

/** Gece içe aktarmasının açtığı kayıt: yalnız companyId, plate, status, source, syncedAt taşır. */
const MIKRO_ARAC = { id: 'plaka-07-agu-291', plate: '07 AGU 291', status: 'Müsait', companyId: 'kiraci-1', source: 'mikro' } satisfies Vehicle & { source: string };
const ELLE_ARAC: Vehicle = {
  id: 'elle-1', plate: '34 CGC 119', driver: 'Şükrü Işık', driverPhone: '0532 111 22 33', model: 'Ford Transit',
  status: 'Yolda', lastService: '2026-10-01', nextService: '2027-03-10', km: 84500, fuel: 'Benzin', companyId: 'kiraci-1',
};

function ciz(ek: Partial<Props> = {}) {
  const toast = vi.fn<Props['toast']>();
  const ozellikler: Props = {
    selectedOrder: null, setSelectedOrder: vi.fn(), lojistikTab: 'arac-takip', setLojistikTab: bos,
    routeStops: [], isRouteOptimized: false, selectedDepot: 'eski_sanayi', setSelectedDepot: bos,
    DEPOTS: { eski_sanayi: { name: 'Eski Sanayi', lat: 36.9, lng: 30.7 }, havalimani: { name: 'Havalimanı', lat: 36.9, lng: 30.8 } },
    recurringOrders: [], hasFullAccess: () => true, siparisDetayiAcilabilir: true,
    currentLanguage: 'tr', currentT: translations.tr,
    orders: [], leads: [], inventory: [], exchangeRates: null, employees: [],
    userRole: 'Admin', user: { uid: 'uid-7', email: 'yonetici@ornek.com.tr', displayName: 'Yönetici' },
    kpiCurrency: 'TRY', setKpiCurrency: bos, activeTab: 'lojistik', darkMode: false,
    warehouses: [], vehicles: [MIKRO_ARAC, ELLE_ARAC], aracKonumlari: [], konumYazabilir: false, irsaliyeKesebilir: false, kullaniciUid: 'uid-7',
    locationStocks: [], shipments: [], setSiparisTohumu: vi.fn(),
    handleMikroFatura: sozBos, handleMikroFaturaSonuc: sozBos, handleMikroFaturaEttnEkle: sozBos, mikroFaturaGonderiliyor: {}, mikroFaturaKesebilir: false, mikroFaturaSonucuCozebilir: false,
    handleEIrsaliye: sozBos, eIrsaliyeGonderiliyor: {}, handleIyzicoPaymentLink: sozBos,
    setRouteStops: bos, p554Bins: [], handleBuildRoute: bos, handleClearRoute: bos, handleToggleOrderPaid: bos,
    trackView: bos, openConfirm: bos, toast, setActiveTab: bos, setSelectedLead: bos, setIsAddingOrder: bos,
    logAuditAction: sozBos,
    ...ek,
  };
  const sonuc = render(<OrdersPage {...ozellikler} />);
  /** Üst bileşen `vehicles`'ı değiştirir (ör. başka kullanıcı aracı sildi); sayfa yeniden kurulmaz — form durumu korunur. */
  const araclariDegistir = (vehicles: Vehicle[]) => sonuc.rerender(<OrdersPage {...ozellikler} vehicles={vehicles} />);
  return { ...sonuc, toast, araclariDegistir };
}

// ── Ekran yardımcıları ──────────────────────────────────────────────────────────────────────────────────────────────────
const TR = op(true), ORTAK = oc(true);
const kart = (plaka: string): HTMLElement => {
  const k = screen.getByText(plaka).closest('.apple-card');
  if (!(k instanceof HTMLElement)) throw new Error(`${plaka} kartı bulunamadı`);
  return k;
};
const duzenleDugmesi = (plaka: string) => within(kart(plaka)).getByRole('button', { name: ORTAK.duzenle });
const plakaKutusu = () => screen.getByPlaceholderText(TR.plaka) as HTMLInputElement;
const form = (): HTMLElement => {
  const f = plakaKutusu().closest('.apple-card');
  if (!(f instanceof HTMLElement)) throw new Error('araç formu bulunamadı');
  return f;
};
const kutu = (yerTutucu: string) => within(form()).getByPlaceholderText(yerTutucu) as HTMLInputElement;
const yakitSecici = () => within(form()).getByRole('combobox') as HTMLSelectElement;
const yaz = (oge: HTMLElement, deger: string) => fireEvent.change(oge, { target: { value: deger } });
const kaydet = async () => { await act(async () => { fireEvent.click(within(form()).getByRole('button', { name: ORTAK.kaydet })); }); };
const aracEkleDugmesi = () => screen.getByRole('button', { name: TR.arac_ekle });
const formAcik = () => screen.queryByPlaceholderText(TR.plaka) !== null;

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn(() => new Promise(() => {})));
  addDoc.mockClear(); updateDoc.mockClear(); deleteDoc.mockClear();
  addDoc.mockImplementation(() => Promise.resolve({ id: 'yeni-1' }));
  updateDoc.mockImplementation(() => Promise.resolve());
  deleteDoc.mockImplementation(() => Promise.resolve());
  localStorage.clear();
  window.history.replaceState(null, '', '/orders');
  useAppStore.setState({ companyId: 'kiraci-1' });
});
afterEach(() => { vi.unstubAllGlobals(); window.history.replaceState(null, '', '/'); });

describe('Araç Takip — kayıtlı aracı düzenle', { timeout: 30_000 }, () => {
  it('Mikro kaynaklı araç: form kayıttan dolar, plaka KİLİTLİ; «Kaydet» aynı kimliğe yazar — plaka, durum ve seçilmemiş yakıt yamada yok', async () => {
    ciz();
    fireEvent.click(duzenleDugmesi('07 AGU 291'));
    expect(plakaKutusu().value).toBe('07 AGU 291');
    expect(plakaKutusu().disabled).toBe(true);
    expect(kutu(ORTAK.surucu).value).toBe('');
    expect(kutu('KM').value).toBe('');
    // Yakıt hiç girilmemiş: seçici «Dizel» diye dolu gelmez (kaydedince uydurma yakıt yazılırdı).
    expect(yakitSecici().value).toBe('');

    yaz(kutu(ORTAK.surucu), 'Çağrı Öztürk');
    yaz(kutu(TR.surucu_telefonu), '0533 444 55 66');
    yaz(kutu('KM'), '120000');
    yaz(kutu(ORTAK.sonraki_bakim), '2026-12-12');
    await kaydet();

    expect(addDoc).not.toHaveBeenCalled();
    expect(updateDoc).toHaveBeenCalledTimes(1);
    const [ref, yama] = updateDoc.mock.calls[0];
    expect(ref).toMatchObject({ coll: 'vehicles', id: 'plaka-07-agu-291' });
    expect(yama).toEqual({ driver: 'Çağrı Öztürk', driverPhone: '0533 444 55 66', model: '', lastService: '', nextService: '2026-12-12', km: 120000 });
    expect(formAcik()).toBe(false);
  });

  it('elle eklenen araç: alanlar kayıttan dolar, plaka AÇIK; km boşaltılınca null, plaka değişikliği yamada, durum yamada yok', async () => {
    ciz();
    fireEvent.click(duzenleDugmesi('34 CGC 119'));
    expect(plakaKutusu().disabled).toBe(false);
    expect(kutu(ORTAK.surucu).value).toBe('Şükrü Işık');
    expect(kutu(TR.surucu_telefonu).value).toBe('0532 111 22 33');
    expect(kutu(TR.marka_model).value).toBe('Ford Transit');
    expect(kutu('KM').value).toBe('84500');
    expect(kutu(TR.son_bakim).value).toBe('2026-10-01');
    expect(kutu(ORTAK.sonraki_bakim).value).toBe('2027-03-10');
    expect(yakitSecici().value).toBe('Benzin');

    yaz(plakaKutusu(), '34 CGC 120');
    yaz(kutu('KM'), '');
    yaz(kutu(ORTAK.surucu), '');
    await kaydet();

    expect(addDoc).not.toHaveBeenCalled();
    expect(updateDoc).toHaveBeenCalledTimes(1);
    const [ref, yama] = updateDoc.mock.calls[0];
    expect(ref).toMatchObject({ coll: 'vehicles', id: 'elle-1' });
    expect(yama).toEqual({
      plate: '34 CGC 120', driver: '', driverPhone: '0532 111 22 33', model: 'Ford Transit',
      lastService: '2026-10-01', nextService: '2027-03-10', km: null, fuel: 'Benzin',
    });
  });

  it('düzenleme açıkken «Araç Ekle»: taslak boşalır, plaka açılır; «Kaydet» YENİ kayıt açar (düzenlenen araca yazmaz)', async () => {
    ciz();
    fireEvent.click(duzenleDugmesi('07 AGU 291'));
    expect(plakaKutusu().disabled).toBe(true);
    fireEvent.click(aracEkleDugmesi());
    expect(formAcik()).toBe(true);
    expect(plakaKutusu().value).toBe('');
    expect(plakaKutusu().disabled).toBe(false);
    expect(yakitSecici().value).toBe('Dizel');

    yaz(plakaKutusu(), '07 ACR 832');
    await kaydet();
    expect(updateDoc).not.toHaveBeenCalled();
    expect(addDoc).toHaveBeenCalledTimes(1);
    expect(addDoc.mock.calls[0][1]).toMatchObject({ plate: '07 ACR 832', driver: '', status: 'Müsait', fuel: 'Dizel' });
  });

  it('«İptal» düzenlemeyi bırakır: sonra açılan «Araç Ekle» formu boştur ve yeni kayıt açar', async () => {
    ciz();
    fireEvent.click(duzenleDugmesi('34 CGC 119'));
    fireEvent.click(within(form()).getByRole('button', { name: ORTAK.iptal }));
    expect(formAcik()).toBe(false);
    fireEvent.click(aracEkleDugmesi());
    expect(plakaKutusu().value).toBe('');
    expect(kutu(ORTAK.surucu).value).toBe('');
    yaz(plakaKutusu(), '07 ACR 832');
    await kaydet();
    expect(updateDoc).not.toHaveBeenCalled();
    expect(addDoc).toHaveBeenCalledTimes(1);
  });

  it('düzenlenen araç bu arada silindiyse «Kaydet» YAZMAZ (PATCH olmayan belgeyi plakasız yeniden açardı); hata bildirilir', async () => {
    const { toast, araclariDegistir } = ciz();
    fireEvent.click(duzenleDugmesi('07 AGU 291'));
    yaz(kutu(ORTAK.surucu), 'Çağrı Öztürk');
    araclariDegistir([ELLE_ARAC]);
    await kaydet();
    expect(updateDoc).not.toHaveBeenCalled();
    expect(addDoc).not.toHaveBeenCalled();
    expect(toast).toHaveBeenLastCalledWith(TR.arac_kaydedilemedi, 'error');
  });

  it('yazma yetkisi olmayan kullanıcıda «Düzenle» düğmesi çizilmez', () => {
    ciz({ hasFullAccess: () => false });
    expect(within(kart('07 AGU 291')).queryByRole('button', { name: ORTAK.duzenle })).toBeNull();
  });
});

describe('Araç Takip — durum ve silme hatası SESSİZ kalmaz', { timeout: 30_000 }, () => {
  const ret = (yontem: string) => new Error(`dbClient ${yontem} /vehicles/elle-1 → 403 {"error":"Bu koleksiyona yazma yetkiniz yok."}`);
  // İşleyiciler hatayı konsola da yazar; test çıktısını kirletmesin (yalnız bu blokta; her testten sonra geri konur).
  let konsol: { mockRestore: () => void } | null = null;
  beforeEach(() => { konsol = vi.spyOn(console, 'error').mockImplementation(() => {}); });
  afterEach(() => { konsol?.mockRestore(); });

  it('durum seçimi reddedilince sunucunun yazdığı neden bildirilir; neden yoksa genel ileti', async () => {
    updateDoc.mockImplementationOnce(() => Promise.reject(ret('PATCH')));
    const { toast } = ciz();
    const durum = () => within(kart('34 CGC 119')).getByRole('combobox');
    await act(async () => { fireEvent.change(durum(), { target: { value: 'Bakımda' } }); });
    expect(updateDoc.mock.calls[0]).toEqual([expect.objectContaining({ coll: 'vehicles', id: 'elle-1' }), { status: 'Bakımda' }]);
    expect(toast).toHaveBeenLastCalledWith('Bu koleksiyona yazma yetkiniz yok.', 'error');

    updateDoc.mockImplementationOnce(() => Promise.reject(new TypeError('Failed to fetch')));
    await act(async () => { fireEvent.change(durum(), { target: { value: 'Arızalı' } }); });
    expect(toast).toHaveBeenLastCalledWith(ORTAK.durum_guncellenemedi_yetki, 'error');
  });

  it('silme reddedilince sunucunun yazdığı neden bildirilir; neden yoksa genel ileti', async () => {
    deleteDoc.mockImplementationOnce(() => Promise.reject(ret('DELETE')));
    const { toast } = ciz();
    const sil = () => { const d = within(kart('34 CGC 119')).getAllByRole('button'); return d[d.length - 1]; };
    await act(async () => { fireEvent.click(sil()); });
    expect(deleteDoc.mock.calls[0][0]).toMatchObject({ coll: 'vehicles', id: 'elle-1' });
    expect(toast).toHaveBeenLastCalledWith('Bu koleksiyona yazma yetkiniz yok.', 'error');

    deleteDoc.mockImplementationOnce(() => Promise.reject(new TypeError('Failed to fetch')));
    await act(async () => { fireEvent.click(sil()); });
    expect(toast).toHaveBeenLastCalledWith(ORTAK.silinemedi_yetki, 'error');
  });
});
