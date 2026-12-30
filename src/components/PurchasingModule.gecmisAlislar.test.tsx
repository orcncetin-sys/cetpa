/**
 * PurchasingModule.gecmisAlislar.test.tsx — Satın Alma Siparişleri'nin Mikro sekmesinde geçmiş alış satırları (şartname
 * satin-alma-gecmis-alislar v2.1, § 3 «Ekran» (1)–(10); 2026-12-30). GERÇEK `PurchasingModule` çizilir.
 *
 * `purchaseOrders` dinleyicisi sınamanın elindedir (ilk anlık görüntünün ne zaman geleceği ve neyi taşıyacağı ölçülür); öbür
 * koleksiyonlar ortak düzenekten gelir. Fatura Detayı penceresi sahte: hangi faturayla açıldığı okunur. Veri uydurmadır.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act, within } from '@testing-library/react';
import PurchasingModule from './PurchasingModule';
import type { GecmisAlisSatiri } from '../utils/satinAlma/gecmisAlislar';
import type { MikroFaturaDetayVerisi } from './MikroFaturaDetay';
import { useAppStore } from '../store/appStore';
import { UserRole } from '../types';
import { paraYaz } from '../utils/currency';
import { updateDoc, deleteDoc, setDoc, addDoc } from '../lib/dbClient';
import { sifirla, koleksiyonAyarla } from '../hooks/useArkaPlanIsi.testDuzenegi';

type Goruntu = { docs: { id: string; data: () => Record<string, unknown> }[] };
const po = vi.hoisted(() => ({ next: null as null | ((s: unknown) => void) }));

vi.mock('../lib/dbClient', async () => {
  const sahte = (await import('../hooks/useArkaPlanIsi.testDuzenegi')).dbClientSahtesi;
  return {
    ...sahte,
    onSnapshot: (hedef: Parameters<typeof sahte.onSnapshot>[0], next: (s: unknown) => void) => {
      if ((hedef.coll ?? hedef.path) === 'purchaseOrders') { po.next = next; return () => {}; }
      return sahte.onSnapshot(hedef, next);
    },
    // Tek bağımsız değişkenli `doc(collection(...))` (yeni sipariş kimliği) sabit kimlik alır.
    doc: (dbVeyaRef: unknown, coll?: string, id?: string) => coll === undefined
      ? { type: 'doc' as const, coll: 'purchaseOrders', id: 'po-yeni-0001', path: 'purchaseOrders/po-yeni-0001' }
      : sahte.doc(dbVeyaRef, coll, id ?? ''),
    addDoc: vi.fn(() => Promise.resolve({ id: 'yeni' })),
    updateDoc: vi.fn(() => Promise.resolve()),
    setDoc: vi.fn(() => Promise.resolve()),
    deleteDoc: vi.fn(() => Promise.resolve()),
    serverTimestamp: vi.fn(() => 's'),
    incrementField: vi.fn((n: number) => n),
  };
});
const uc = vi.hoisted(() => vi.fn());
vi.mock('../services/authFetch', () => ({ authFetch: uc }));
// GÖRÜNÜR işaret: Cetpa sekmesinde VAR, Mikro sekmesinde YOK olduğu birlikte sınanır.
vi.mock('./MikroPushButton', () => ({ default: () => <span data-testid="mikro-gonder">gönder</span> }));
vi.mock('./MikroFaturaDetay', () => ({
  default: ({ fatura, onClose }: { fatura: MikroFaturaDetayVerisi; onClose: () => void }) => (
    <div data-testid="fatura-detayi">{`${fatura.id}|${fatura.faturaNo}|${fatura.musteri}`}<button onClick={onClose}>pencereyi kapat</button></div>
  ),
}));

const bekle = async () => { await act(async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); }); };
type Kayit = { id: string } & Record<string, unknown>;
/** `purchaseOrders` anlık görüntüsü yayınlar. */
async function poYayinla(kayitlar: Kayit[]): Promise<void> {
  const goruntu: Goruntu = { docs: kayitlar.map(({ id, ...veri }) => ({ id, data: () => veri })) };
  await act(async () => { po.next?.(goruntu); });
}

const CETPA: Kayit = { id: 'po1', orderNumber: 'SAS-1', supplier: 'Örnek Yapı', status: 'Taslak', items: [], totalAmount: 500, createdAt: '2026-12-02' };
function alis(no: string, tarih: string, tutar: number | undefined, ek: { tedarikci?: string; belgeNo?: string } = {}): GecmisAlisSatiri {
  const tedarikci = ek.tedarikci ?? 'Örnek Tedarik';
  return {
    id: `f-${no}`, numara: no, belgeNo: ek.belgeNo, tedarikci, cariKod: 'ORNEK-CARI-1', tarih,
    ...(tutar === undefined ? {} : { tutar }),
    fatura: {
      id: `f-${no}`, faturaNo: no, belgeNo: ek.belgeNo, musteri: tedarikci, cariKod: 'ORNEK-CARI-1', tarih,
      tutar: tutar ?? NaN, kdv: NaN, matrah: NaN, oran: null, yon: 'gelen',
    },
  };
}
const mikroSiparisKoy = (tarih: string, tutar: number, sira = 7) => koleksiyonAyarla('mikroSiparisler', [{
  id: `ms-${sira}`, veri: { sip_tarih: tarih, sip_evrakno_seri: 'MS', sip_evrakno_sira: sira, sip_musteri_kod: 'ORNEK-CARI-2', sip_tutar: tutar, sip_tip: 1 },
}]);

interface Secenek { gecmis?: GecmisAlisSatiri[]; yetkisiz?: boolean; okur?: boolean; rol?: UserRole }
const oge = ({ gecmis, yetkisiz, okur = true, rol = UserRole.Admin }: Secenek) => (
  <PurchasingModule currentLanguage="tr" isAuthenticated={okur} userRole={rol} inventory={[]} orders={[]}
    gecmisAlislar={gecmis} gecmisAlisYetkisiz={yetkisiz} />
);
async function ciz(secenek: Secenek = {}) {
  useAppStore.setState({ userRole: secenek.rol ?? UserRole.Admin });
  const sonuc = render(oge(secenek));
  await bekle();
  return { ...sonuc, yenile: async (s: Secenek) => { sonuc.rerender(oge(s)); await bekle(); } };
}

const sekme = (ad: 'Cetpa' | 'Mikro') => screen.getByRole('button', { name: new RegExp(`^${ad}( \\(\\d+\\))?$`) });
const satirNumaralari = () => [...document.querySelectorAll('tbody tr')].map(tr => tr.querySelector('td span')?.textContent ?? '').filter(s => s.startsWith('#'));
const satir = (no: string) => screen.getByText(`#${no}`).closest('tr') as HTMLTableRowElement;
const kart = (etiket: string) => screen.getByText(etiket).closest('.p-4') as HTMLElement;
const ayToplami = () => kart('Bu Ay Toplam').querySelector('p')?.textContent;
const para = (n: number) => paraYaz(n, { birim: 'TRY', ondalik: 0 });
const ara = (metin: string) => fireEvent.change(screen.getByPlaceholderText('Sipariş no veya tedarikçi ara...'), { target: { value: metin } });
const cip = (ad: string) => screen.getByRole('button', { name: ad });
const YETKISIZ_NOTU = 'Mikro alış faturalarını görme yetkiniz yok; geçmiş alışlar listelenmiyor.';

beforeEach(() => {
  sifirla();
  po.next = null;
  uc.mockReset();
  uc.mockImplementation(async () => ({ status: 200, ok: true, json: async () => ({ success: true, id: 'po-yeni', talepId: 't-yeni', orderNumber: 'PO-0000YENI' }) }));
  vi.mocked(updateDoc).mockClear(); vi.mocked(deleteDoc).mockClear(); vi.mocked(setDoc).mockClear(); vi.mocked(addDoc).mockClear();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-15T09:00:00Z'));
});
afterEach(() => { vi.useRealTimers(); });

describe('geçmiş alış satırları — Mikro sekmesi', () => {
  it('(1) numara, ad, tutar, tarih, «Teslim Alındı» ve rozet; birleşik liste tarih sırasında', async () => {
    mikroSiparisKoy('2026-12-05', 300);
    await ciz({ gecmis: [alis('GA-2', '2026-12-09', 1200), alis('GA-1', '2026-11-20', undefined), alis('GA-0', '', 10)] });
    await poYayinla([CETPA]);
    fireEvent.click(sekme('Mikro'));
    expect(satirNumaralari()).toEqual(['#GA-2', '#MS7', '#GA-1', '#GA-0']);
    const r = within(satir('GA-2'));
    expect(r.getByText('Örnek Tedarik')).toBeInTheDocument();
    expect(r.getByText(paraYaz(1200))).toBeInTheDocument();
    expect(r.getByText('09 Ara 2026')).toBeInTheDocument();
    expect(r.getByText('Teslim Alındı')).toBeInTheDocument();
    expect(r.getByText('Mikro faturası')).toBeInTheDocument();
    // Mikro siparişi satırı: metin tarih aynı biçimde, rozet yok.
    expect(within(satir('MS7')).getByText('05 Ara 2026')).toBeInTheDocument();
    expect(within(satir('MS7')).queryByText('Mikro faturası')).toBeNull();
    // Bilinmeyen tutar '—' (0 değil); tarihsiz satırda tarih '-'.
    expect(within(satir('GA-1')).queryByText(paraYaz(0))).toBeNull();
    expect(within(satir('GA-0')).getByText('-')).toBeInTheDocument();
  });

  it('(2) Mikro sekmesinde hiçbir satırda gönder / durum / düzenle / sil yok; Cetpa sekmesinde duruyor', async () => {
    mikroSiparisKoy('2026-12-05', 300);
    await ciz({ gecmis: [alis('GA-2', '2026-12-09', 1200)] });
    const ONAYLI: Kayit = { ...CETPA, id: 'po2', orderNumber: 'SAS-2', status: 'Beklemede', onay: { talepId: 't2', durum: 'approved' } };
    await poYayinla([CETPA, ONAYLI]);
    for (const b of ['İptal Et', 'İncele', 'Düzenle', 'Sil']) expect(within(satir('SAS-1')).getByTitle(b)).toBeInTheDocument();
    expect(within(satir('SAS-2')).getByTestId('mikro-gonder')).toBeInTheDocument();
    for (const b of ['Sipariş Geçildi', 'İptal Et']) expect(within(satir('SAS-2')).getByTitle(b)).toBeInTheDocument();
    fireEvent.click(sekme('Mikro'));
    expect(screen.queryByTestId('mikro-gonder')).toBeNull();
    for (const no of ['GA-2', 'MS7']) {
      expect(within(satir(no)).getAllByRole('button').map(b => b.getAttribute('title'))).toEqual(['İncele']);
    }
    expect(screen.getByRole('button', { name: 'Yeni Satınalma Emri' })).toBeInTheDocument();
  });

  it('(3) savunma: düzenlenen kayıt listeden çıkınca «Onaya Gönder» yazmaz, ileti çıkar, pencere açık kalır', async () => {
    const kalemli = { ...CETPA, items: [{ id: 'u1', name: 'Örnek Vida', sku: 'VD-1', quantity: 1, purchasePrice: 5 }] };
    await ciz();
    await poYayinla([kalemli]);
    fireEvent.click(within(satir('SAS-1')).getByTitle('Düzenle'));
    await poYayinla([]);
    fireEvent.click(screen.getByRole('button', { name: 'Onaya Gönder' }));
    await bekle();
    expect(uc).not.toHaveBeenCalled();
    expect(updateDoc).not.toHaveBeenCalled();
    expect(setDoc).not.toHaveBeenCalled();
    expect(addDoc).not.toHaveBeenCalled();
    expect(screen.getByText('Bu sipariş artık listede yok.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Onaya Gönder' })).toBeInTheDocument();
  });

  it('(4) «İncele» Fatura Detayı\'nı o faturayla açar; SAS PDF / Teslim Makbuzu yok; Mikro siparişinde bugünkü pencere', async () => {
    mikroSiparisKoy('2026-12-05', 300);
    await ciz({ gecmis: [alis('GA-2', '2026-12-09', 1200), alis('GA-1', '2026-11-20', 5)] });
    await poYayinla([CETPA]);
    fireEvent.click(sekme('Mikro'));
    fireEvent.click(within(satir('GA-1')).getByTitle('İncele'));
    expect(screen.getByTestId('fatura-detayi')).toHaveTextContent('f-GA-1|GA-1|Örnek Tedarik');
    expect(screen.queryByText('Sipariş Detayı')).toBeNull();
    expect(screen.queryByRole('button', { name: 'SAS PDF' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Teslim Makbuzu' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'pencereyi kapat' }));
    expect(screen.queryByTestId('fatura-detayi')).toBeNull();
    fireEvent.click(within(satir('MS7')).getByTitle('İncele'));
    expect(screen.getByText('Sipariş Detayı')).toBeInTheDocument();
    expect(screen.queryByTestId('fatura-detayi')).toBeNull();
  });

  it('(5) sayaçlar: Bekleyen / Yoldaki\'ye girmez; «Bu Ay Toplam» yalnız bu ayın faturaları; bilinmeyen tutar notu', async () => {
    mikroSiparisKoy('2026-12-05', 300);
    await ciz({ gecmis: [alis('GA-3', '2026-12-09', 1200), alis('GA-2', '2026-12-08', undefined), alis('GA-1', '2026-11-20', 4000), alis('GA-0', '2026-11-19', undefined), alis('GA-X', '', 77)] });
    await poYayinla([CETPA, { ...CETPA, id: 'po2', orderNumber: 'SAS-2', totalAmount: 250, createdAt: '2026-01-01' }]);
    expect(ayToplami()).toBe(para(750)); // Cetpa sekmesi: bugünkü gibi, ay süzgeci yok.
    fireEvent.click(sekme('Mikro'));
    expect(ayToplami()).toBe(para(1200));
    expect(screen.getByText('1 siparişin tutarı okunamadı — toplama dahil değil.')).toBeInTheDocument();
    expect(kart('Bekleyen Siparişler')).toHaveTextContent(/0$/);
    expect(kart('Yoldaki Ürünler')).toHaveTextContent(/1$/); // yalnız Mikro siparişi
  });

  it('(5) ay sınırı İstanbul\'a göre: tarayıcı Los Angeles\'ta, İstanbul 1 Aralık', async () => {
    vi.stubEnv('TZ', 'America/Los_Angeles');
    try {
      vi.setSystemTime(new Date('2026-11-30T22:00:00Z'));
      await ciz({ gecmis: [alis('GA-2', '2026-12-01', 100), alis('GA-1', '2026-11-30', 4000)] });
      await poYayinla([]);
      expect(ayToplami()).toBe(para(100));
      expect(within(satir('GA-2')).getByText('01 Ara 2026')).toBeInTheDocument();
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('(6) 120 satır: 50 çizilir, 50\'şer açılır; arama, sıralama, süzgeç ve sekme başa döndürür; sayaç tamamını sayar', async () => {
    const cok = Array.from({ length: 120 }, (_, i) => alis(`GA-${1000 + i}`, '2026-12-09', 10));
    await ciz({ gecmis: cok });
    await poYayinla([CETPA]);
    fireEvent.click(sekme('Mikro'));
    const dahaFazla = () => fireEvent.click(screen.getByRole('button', { name: /^Daha fazla göster/ }));
    expect(satirNumaralari()).toHaveLength(50);
    expect(screen.getByRole('button', { name: 'Daha fazla göster (70 kaldı)' })).toBeInTheDocument();
    expect(ayToplami()).toBe(para(1200));
    dahaFazla();
    expect(satirNumaralari()).toHaveLength(100);
    dahaFazla();
    expect(satirNumaralari()).toHaveLength(120);
    expect(screen.queryByRole('button', { name: /^Daha fazla göster/ })).toBeNull();
    ara('GA-1');
    expect(satirNumaralari()).toHaveLength(50);
    dahaFazla();
    ara('');
    expect(satirNumaralari()).toHaveLength(50);
    dahaFazla();
    fireEvent.click(screen.getByText('Tarih'));
    expect(satirNumaralari()).toHaveLength(50);
    dahaFazla();
    fireEvent.click(cip('Teslim Alındı'));
    expect(satirNumaralari()).toHaveLength(50);
    dahaFazla();
    fireEvent.click(sekme('Cetpa'));
    fireEvent.click(sekme('Mikro'));
    expect(satirNumaralari()).toHaveLength(50);
    // Arama bütün listeye bakar: ilk 50'de olmayan satır bulunur.
    ara('GA-1119');
    expect(satirNumaralari()).toEqual(['#GA-1119']);
  });
});

describe('uzun liste ve yetki — Cetpa sekmesi', () => {
  it('(6) 50 sınırı Cetpa sekmesinde de geçerli; sayaçlar BÜTÜN listeye bakar', async () => {
    await ciz();
    await poYayinla(Array.from({ length: 60 }, (_, i) => ({ ...CETPA, id: `po-${i}`, orderNumber: `SAS-${100 + i}`, status: 'Taslak', onay: { talepId: `t-${i}`, durum: 'pending' }, totalAmount: 10 })));
    expect(satirNumaralari()).toHaveLength(50);
    expect(ayToplami()).toBe(para(600));
    expect(kart('Bekleyen Siparişler')).toHaveTextContent(/60$/);
    fireEvent.click(screen.getByRole('button', { name: 'Daha fazla göster (10 kaldı)' }));
    expect(satirNumaralari()).toHaveLength(60);
  });

  it('(8) yetkisiz bayrağı Cetpa sekmesinin toplamını değiştirmez', async () => {
    await ciz({ yetkisiz: true });
    await poYayinla([CETPA]);
    expect(ayToplami()).toBe(para(500));
  });

  it('(8) açık Fatura Detayı, rol fatura okuyamaz olunca kapanır', async () => {
    const gecmis = [alis('GA-2', '2026-12-09', 1200)];
    const e = await ciz({ gecmis });
    await poYayinla([]);
    fireEvent.click(within(satir('GA-2')).getByTitle('İncele'));
    expect(screen.getByTestId('fatura-detayi')).toBeInTheDocument();
    await e.yenile({ gecmis, yetkisiz: true });
    expect(screen.queryByTestId('fatura-detayi')).toBeNull();
  });
});

describe('sekme adetleri ve açılış (7)', () => {
  const GECMIS = [alis('GA-2', '2026-12-09', 1200)];
  const mikroAcik = () => screen.queryByText('#GA-2') !== null;

  it('Cetpa dolu → Cetpa; Cetpa adedi ilk görüntüden önce basılmaz', async () => {
    await ciz({ gecmis: GECMIS });
    expect(sekme('Cetpa').textContent).toBe('Cetpa');
    expect(sekme('Mikro').textContent).toBe('Mikro (1)');
    expect(mikroAcik()).toBe(false);
    await poYayinla([CETPA]);
    expect(sekme('Cetpa').textContent).toBe('Cetpa (1)');
    expect(mikroAcik()).toBe(false);
  });

  it('ilk görüntü boş + Mikro dolu → Mikro; sonra Cetpa kaydı gelse de sekme değişmez', async () => {
    await ciz({ gecmis: GECMIS });
    await poYayinla([]);
    expect(mikroAcik()).toBe(true);
    expect(sekme('Cetpa').textContent).toBe('Cetpa (0)');
    await poYayinla([CETPA]);
    expect(mikroAcik()).toBe(true);
  });

  it('ilk görüntü DOLU, sonra liste boşalır → sekme değişmez', async () => {
    await ciz({ gecmis: GECMIS });
    await poYayinla([CETPA]);
    await poYayinla([]);
    expect(mikroAcik()).toBe(false);
  });
  it('Mikro sekmesindeyken açılan yeni sipariş kaydedilince Cetpa sekmesine geçilir (kayıt görünür olsun)', async () => {
    useAppStore.setState({ userRole: UserRole.Admin });
    render(<PurchasingModule currentLanguage="tr" isAuthenticated userRole={UserRole.Admin} orders={[]} gecmisAlislar={GECMIS}
      inventory={[{ id: 'p-ornek', sku: 'ORN-1', name: 'Örnek Ürün', stockLevel: 5, lowStockThreshold: 1, prices: { Retail: 100 }, costPrice: 60 }]}
      prefillProduct={{ name: 'Örnek Ürün', sku: 'ORN-1' }} />);
    await bekle();
    await poYayinla([]);
    expect(mikroAcik()).toBe(true);
    fireEvent.change(screen.getByPlaceholderText('Tedarikçi adı girin veya arayın...'), { target: { value: 'Örnek Yapı' } });
    fireEvent.click(screen.getByRole('button', { name: /Örnek Ürün/ }));
    await bekle();
    fireEvent.click(screen.getByRole('button', { name: 'Onaya Gönder' }));
    await bekle();
    expect(uc).toHaveBeenCalledTimes(1);
    expect(setDoc).not.toHaveBeenCalled();
    expect(mikroAcik()).toBe(false);
  });

  it('geçiş BİR KEZ: kullanıcı Cetpa\'ya döndükten sonra veri değişse de Cetpa\'da kalır', async () => {
    const e = await ciz({ gecmis: GECMIS });
    await poYayinla([]);
    fireEvent.click(sekme('Cetpa'));
    await e.yenile({ gecmis: [...GECMIS, alis('GA-9', '2026-12-10', 1)] });
    await poYayinla([]);
    expect(mikroAcik()).toBe(false);
  });

  it('kullanıcının seçimi ezilmez (görüntüden önce Cetpa\'ya tıkladı)', async () => {
    await ciz({ gecmis: GECMIS });
    fireEvent.click(sekme('Cetpa'));
    await poYayinla([]);
    expect(mikroAcik()).toBe(false);
  });

  it('Mikro sonradan dolar: boş Cetpa görüntüsünden sonra geçmiş alış gelince geçilir', async () => {
    const e = await ciz({ gecmis: [] });
    await poYayinla([]);
    await e.yenile({ gecmis: GECMIS });
    expect(mikroAcik()).toBe(true);
  });

  it('salt okur rol (liste okunmuyor): Cetpa adedi basılmaz, Mikro dolu ise Mikro açılır', async () => {
    await ciz({ gecmis: GECMIS, okur: false, rol: UserRole.Accounting });
    expect(po.next).toBeNull();
    expect(sekme('Cetpa').textContent).toBe('Cetpa');
    expect(mikroAcik()).toBe(true);
  });
});

describe('yetki, tarih sıralaması, arama, propsuz çizim', () => {
  it('(8) yetkisiz + DOLU liste: not var, satır yok, Mikro adedi ve toplam basılmaz', async () => {
    await ciz({ gecmis: [alis('GA-2', '2026-12-09', 1200)], yetkisiz: true });
    await poYayinla([]);
    expect(sekme('Mikro').textContent).toBe('Mikro');
    fireEvent.click(sekme('Mikro'));
    expect(screen.getByText(YETKISIZ_NOTU)).toBeInTheDocument();
    expect(screen.queryByText('#GA-2')).toBeNull();
    expect(screen.getByText('Sipariş bulunamadı.')).toBeInTheDocument();
    expect(ayToplami()).toBe('—');
    fireEvent.click(sekme('Cetpa'));
    expect(screen.queryByText(YETKISIZ_NOTU)).toBeNull();
  });

  it('(8) bayrak yokken not yok', async () => {
    await ciz({ gecmis: [alis('GA-2', '2026-12-09', 1200)] });
    await poYayinla([]);
    expect(screen.getByText('#GA-2')).toBeInTheDocument();
    expect(screen.queryByText(YETKISIZ_NOTU)).toBeNull();
  });

  it.each([['boş', ''], ['çözülemeyen', 'bozuk']])('(8) Tarih sıralaması: %s tarihli satır iki yönde de sonda', async (_ad, tarih) => {
    await ciz({ gecmis: [alis('GA-2', '2026-12-09', 1), alis('GA-0', tarih, 1), alis('GA-1', '2026-11-20', 1)] });
    await poYayinla([]);
    fireEvent.click(screen.getByText('Tarih'));
    expect(satirNumaralari()).toEqual(['#GA-1', '#GA-2', '#GA-0']);
    fireEvent.click(screen.getByText('Tarih'));
    expect(satirNumaralari()).toEqual(['#GA-2', '#GA-1', '#GA-0']);
  });

  it('(9) arama ad, numara, belge no ile; «Teslim Alındı» çipi', async () => {
    mikroSiparisKoy('2026-12-05', 300);
    await ciz({ gecmis: [alis('GA-2', '2026-12-09', 1, { tedarikci: 'İkinci Örnek', belgeNo: 'BLG-555' }), alis('GA-1', '2026-11-20', 1)] });
    await poYayinla([]);
    ara('ikinci');
    expect(satirNumaralari()).toEqual(['#GA-2']);
    ara('GA-1');
    expect(satirNumaralari()).toEqual(['#GA-1']);
    ara('blg-555');
    expect(satirNumaralari()).toEqual(['#GA-2']);
    ara('');
    fireEvent.click(cip('Teslim Alındı'));
    expect(satirNumaralari()).toEqual(['#GA-2', '#GA-1']);
  });

  it('(10) prop verilmeden: bugünkü ekran Cetpa\'da açılır; Mikro sekmesi boş durum', async () => {
    await ciz();
    await poYayinla([]);
    expect(sekme('Cetpa').textContent).toBe('Cetpa (0)');
    expect(screen.getByText('Sipariş bulunamadı.')).toBeInTheDocument();
    expect(screen.queryByText(YETKISIZ_NOTU)).toBeNull();
    fireEvent.click(sekme('Mikro'));
    expect(screen.getByText('Sipariş bulunamadı.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Daha fazla göster/ })).toBeNull();
    expect(screen.queryByText(YETKISIZ_NOTU)).toBeNull();
  });
});
