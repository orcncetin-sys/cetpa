/**
 * PurchasingModule.satinAlma.test.tsx — Satın Alma ekranı ve sipariş uçları (şartname onay C2 § 1.4).
 *
 * GERÇEK `PurchasingModule`, `ToastProvider`, onay penceresi (`GlobalConfirm`) ve istemci (`services/satinAlmaIstemcisi`);
 * sahte olan `authFetch`, veri katmanı ve PDF üretimi. `purchaseOrders` dinleyicisi sınamanın elindedir. Veriler uydurmadır.
 */
import { createElement, type ReactNode } from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, act, within } from '@testing-library/react';
import PurchasingModule from './PurchasingModule';
import GlobalConfirm from './GlobalConfirm';
import { ToastProvider } from './Toast';
import { useAppStore } from '../store/appStore';
import { UserRole, type InventoryItem } from '../types';
import { addDoc, updateDoc, setDoc, deleteDoc, incrementField } from '../lib/dbClient';
import { exportPurchaseOrderPDF } from '../utils/pdf';
import { sifirla, koleksiyonAyarla } from '../hooks/useArkaPlanIsi.testDuzenegi';

const h = vi.hoisted(() => ({
  authFetch: vi.fn(),
  po: null as null | ((s: unknown) => void),
  abonelikler: [] as string[],
}));
vi.mock('../services/authFetch', () => ({ authFetch: (...a: unknown[]) => h.authFetch(...a) }));
vi.mock('../lib/dbClient', async () => {
  const sahte = (await import('../hooks/useArkaPlanIsi.testDuzenegi')).dbClientSahtesi;
  return {
    ...sahte,
    onSnapshot: (hedef: Parameters<typeof sahte.onSnapshot>[0], next: (s: unknown) => void) => {
      const ad = hedef.coll ?? hedef.path ?? '';
      h.abonelikler.push(ad);
      if (ad === 'purchaseOrders') { h.po = next; return () => {}; }
      return sahte.onSnapshot(hedef, next);
    },
    addDoc: vi.fn(() => Promise.resolve({ id: 'yeni' })),
    updateDoc: vi.fn(() => Promise.resolve()),
    setDoc: vi.fn(() => Promise.resolve()),
    deleteDoc: vi.fn(() => Promise.resolve()),
    serverTimestamp: vi.fn(() => 's'),
    incrementField: vi.fn(() => Promise.resolve()),
  };
});
vi.mock('./MikroPushButton', () => ({ default: () => <span data-testid="mikro-gonder">gönder</span> }));
vi.mock('../utils/pdf', () => ({ exportPurchaseOrderPDF: vi.fn(), exportGoodsReceiptPDF: vi.fn() }));
// Çıkış canlandırması pencereyi DOM'da tutar: «pencere kapandı» iddiaları için canlandırma sökülür. Etiket başına TEK bileşen:
// her erişimde yenisi dönerse pencere her çizimde yeniden kurulur ve eldeki düğümler kopar.
vi.mock('motion/react', () => {
  type P = { children?: ReactNode; className?: string; onClick?: () => void };
  const oge = (etiket: string) => ({ children, className, onClick }: P) => createElement(etiket, { className, onClick }, children);
  return {
    motion: { div: oge('div'), button: oge('button'), span: oge('span') },
    AnimatePresence: ({ children }: { children?: ReactNode }) => children,
  };
});

const yanit = (kod: number, govde: unknown) => ({ status: kod, ok: kod >= 200 && kod < 300, json: async () => govde });
const BASARILI = async (adres: string, secenek?: { body?: string }) => {
  const govde = JSON.parse(secenek?.body ?? '{}') as { durum?: string };
  return yanit(200, adres.endsWith('/durum')
    ? { success: true, status: govde.durum }
    : { success: true, id: 'po-yeni', talepId: 't-yeni', orderNumber: 'PO-0000YENI' });
};
const istekler = () => h.authFetch.mock.calls.map(c => [c[0] as string, JSON.parse((c[1] as { body: string }).body) as Record<string, unknown>] as const);
const bekle = async () => { await act(async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); }); };

type Kayit = { id: string } & Record<string, unknown>;
async function yayinla(kayitlar: Kayit[]) {
  await act(async () => { h.po?.({ docs: kayitlar.map(({ id, ...veri }) => ({ id, data: () => veri })) }); });
}

const KALEMLER = [
  { id: 'u1', name: 'Örnek Vida', sku: 'ORN-STOK-1', quantity: 2, purchasePrice: 10 },
  { id: 'u2', name: 'Örnek Bant', sku: 'ORN-STOK-2', quantity: 3, purchasePrice: 5 },
];
const kayit = (no: string, status: string, durum?: string, ek: Record<string, unknown> = {}): Kayit => ({
  id: no.toLowerCase(), orderNumber: no, supplier: 'Örnek Tedarik', status, items: KALEMLER, totalAmount: 35,
  createdAt: '2026-12-10T09:00:00.000Z', ...(durum ? { onay: { talepId: `t-${no}`, durum } } : {}), ...ek,
});
/** SD2 tablosunun satırları: [numara, saklanan durum, onay durumu, rozet metni]. */
const SATIRLAR: [string, string, string | undefined, string][] = [
  ['S-TASLAK', 'Taslak', undefined, 'Taslak'],
  ['S-ESKI', 'Beklemede', undefined, 'Taslak'],
  ['S-BEKLIYOR', 'Taslak', 'pending', 'Onay Bekliyor'],
  ['S-INCELEME', 'Taslak', 'in_review', 'İncelemede'],
  ['S-ONAYLI', 'Beklemede', 'approved', 'Onaylandı'],
  ['S-GECILDI', 'Sipariş Edildi', 'approved', 'Sipariş Edildi'],
  ['S-TESLIM', 'Teslim Alındı', 'approved', 'Teslim Alındı'],
  ['S-RED', 'İptal Edildi', 'rejected', 'Reddedildi'],
  ['S-ONAYLIIPTAL', 'İptal Edildi', 'approved', 'İptal Edildi'],
  ['S-IPTAL', 'İptal Edildi', 'cancelled', 'İptal Edildi'],
  ['S-DIGER', 'Sipariş Edildi', undefined, 'Sipariş Edildi'],
];
const STOK_KAYDI = { receivedApplied: true, stokGirisi: [{ productId: 'u1', miktar: 2, hareketId: 'h1' }] };
const HEPSI = SATIRLAR.map(([no, status, durum]) => kayit(no, status, durum));

const urun = (ek: Record<string, unknown> = {}) =>
  ({ id: 'u1', name: 'Örnek Vida', sku: 'ORN-STOK-1', stockLevel: 1, lowStockThreshold: 0, price: 10, ...ek }) as unknown as InventoryItem;

interface Secenek {
  rol?: UserRole; okur?: boolean; siparisOkuyabilir?: boolean; urunler?: InventoryItem[];
  onDolgu?: { name: string; sku: string }; tuket?: () => void; dil?: 'tr' | 'en';
}
async function ciz({ rol = UserRole.Admin, okur = true, siparisOkuyabilir, urunler = [urun()], onDolgu, tuket, dil = 'tr' }: Secenek = {}) {
  useAppStore.setState({ userRole: rol });
  render(
    <ToastProvider>
      <PurchasingModule currentLanguage={dil} isAuthenticated={okur} siparisOkuyabilir={siparisOkuyabilir} userRole={rol} inventory={urunler}
        orders={[]} prefillProduct={onDolgu} onPrefillConsumed={tuket} />
      <GlobalConfirm />
    </ToastProvider>,
  );
  await bekle();
}
const satir = (no: string) => screen.getByText(`#${no}`).closest('tr') as HTMLTableRowElement;
const numaralar = () => [...document.querySelectorAll('tbody tr')].map(tr => tr.querySelector('td span')?.textContent ?? '').filter(s => s.startsWith('#'));
const DUGMELER = ['Sipariş Geçildi', 'Teslim Alındı', 'Bir Adım Geri Al', 'İptal Et', 'İncele', 'Düzenle', 'Sil'];
const dugmeler = (no: string) => [
  ...(within(satir(no)).queryByTestId('mikro-gonder') ? ['Mikro'] : []),
  ...DUGMELER.filter(t => within(satir(no)).queryByTitle(t)),
];
const rozet = (no: string) => satir(no).querySelectorAll('td')[3].textContent;
const pencereAcik = () => screen.queryByPlaceholderText('Sipariş notları...') !== null;
const onayaGonder = () => screen.getByRole('button', { name: 'Onaya Gönder' });
const tikla = async (el: HTMLElement) => { await act(async () => { fireEvent.click(el); }); await bekle(); };
/** Genel veri yolundaki yazma çağrılarının toplamı. */
const veriYazimi = () => vi.mocked(addDoc).mock.calls.length + vi.mocked(updateDoc).mock.calls.length
  + vi.mocked(setDoc).mock.calls.length + vi.mocked(deleteDoc).mock.calls.length + vi.mocked(incrementField).mock.calls.length;

beforeEach(() => {
  sifirla();
  vi.clearAllMocks();
  h.po = null;
  h.abonelikler.length = 0;
  h.authFetch.mockImplementation(BASARILI);
});

describe('rol ve görünen duruma göre düğmeler', () => {
  const acan = [UserRole.Admin, UserRole.Manager, UserRole.Purchasing, UserRole.Logistics];
  const yazan = [UserRole.Admin, UserRole.Manager, UserRole.Purchasing];
  const silen = [UserRole.Admin, UserRole.Manager];
  const DUZENLENEN = ['S-TASLAK', 'S-ESKI', 'S-BEKLIYOR', 'S-INCELEME', 'S-RED', 'S-ONAYLIIPTAL', 'S-IPTAL'];
  const IPTAL_EDILEN = ['S-TASLAK', 'S-ESKI', 'S-BEKLIYOR', 'S-INCELEME', 'S-ONAYLI', 'S-GECILDI', 'S-DIGER'];
  const ONAYSIZ = ['S-TASLAK', 'S-ESKI', 'S-DIGER'];
  // S-TESLIM stok girişi kaydı olmayan eski teslimdir (geri alınamaz); S-KAYITLI'nın kaydı vardır.
  const ONAYLI = ['S-ONAYLI', 'S-GECILDI', 'S-TESLIM', 'S-KAYITLI'];
  const GERI_ALINAN = ['S-GECILDI', 'S-KAYITLI'];
  const MATRIS: typeof SATIRLAR = [...SATIRLAR, ['S-KAYITLI', 'Teslim Alındı', 'approved', 'Teslim Alındı']];

  it.each([...acan, UserRole.Accounting])('%s', async rol => {
    await ciz({ rol });
    await yayinla([...HEPSI, kayit('S-KAYITLI', 'Teslim Alındı', 'approved', STOK_KAYDI)]);
    for (const [no, , , metni] of MATRIS) {
      expect(rozet(no), no).toBe(metni);
      expect(dugmeler(no), no).toEqual([
        ...(yazan.includes(rol) && ONAYLI.includes(no) ? ['Mikro'] : []),
        ...(yazan.includes(rol) && no === 'S-ONAYLI' ? ['Sipariş Geçildi'] : []),
        ...(yazan.includes(rol) && no === 'S-GECILDI' ? ['Teslim Alındı'] : []),
        ...(yazan.includes(rol) && GERI_ALINAN.includes(no) ? ['Bir Adım Geri Al'] : []),
        ...(yazan.includes(rol) && IPTAL_EDILEN.includes(no) ? ['İptal Et'] : []),
        'İncele',
        ...(acan.includes(rol) && DUZENLENEN.includes(no) ? ['Düzenle'] : []),
        ...(silen.includes(rol) && ONAYSIZ.includes(no) ? ['Sil'] : []),
      ]);
    }
    expect(screen.queryByRole('button', { name: 'Yeni Satınalma Emri' }) !== null).toBe(acan.includes(rol));
  });

  it.each(SATIRLAR)('İngilizce ekranda %s satırı çizilir', async (no) => {
    await ciz({ dil: 'en' });
    await yayinla(HEPSI);
    const EN: Record<string, string> = {
      'S-TASLAK': 'Draft', 'S-ESKI': 'Draft', 'S-BEKLIYOR': 'Awaiting Approval', 'S-INCELEME': 'Under Review', 'S-ONAYLI': 'Approved',
      'S-GECILDI': 'Ordered', 'S-TESLIM': 'Received', 'S-RED': 'Rejected', 'S-ONAYLIIPTAL': 'Cancelled', 'S-IPTAL': 'Cancelled', 'S-DIGER': 'Sipariş Edildi',
    };
    expect(rozet(no)).toBe(EN[no]);
  });

  it('isAuthenticated=false + siparisOkuyabilir: liste okunur, Cetpa adedi basılır, yazan düğme yok', async () => {
    await ciz({ rol: UserRole.Accounting, okur: false, siparisOkuyabilir: true });
    await yayinla(HEPSI);
    expect(screen.getByRole('button', { name: `Cetpa (${HEPSI.length})` })).toBeInTheDocument();
    for (const [no] of SATIRLAR) expect(dugmeler(no), no).toEqual(['İncele']);
    expect(screen.queryByRole('button', { name: 'Yeni Satınalma Emri' })).toBeNull();
  });

  it('siparisOkuyabilir verilmezse isAuthenticated geçerlidir: false → dinleyici açılmaz', async () => {
    await ciz({ rol: UserRole.Accounting, okur: false });
    expect(h.abonelikler).not.toContain('purchaseOrders');
  });

  it.each<[UserRole, boolean]>([[UserRole.Purchasing, true], [UserRole.Logistics, false]])(
    '%s: tedarikçi dinleyicisi %s', async (rol, acilir) => {
      await ciz({ rol });
      expect(h.abonelikler.includes('suppliers')).toBe(acilir);
    });
});

describe('pencere ve ön dolgu', () => {
  it.each([UserRole.Accounting, UserRole.Sales])('%s + ön dolgu: pencere açılmaz, ön dolgu tüketilir, istek yok', async rol => {
    const tuket = vi.fn();
    await ciz({ rol, onDolgu: { name: 'Örnek Vida', sku: 'ORN-STOK-1' }, tuket });
    expect(pencereAcik()).toBe(false);
    expect(tuket).toHaveBeenCalledTimes(1);
    expect(h.authFetch).not.toHaveBeenCalled();
  });

  it('Lojistik: yazınca tedarikçi açılır kutusu ve «Yeni tedarikçi oluştur» çizilmez', async () => {
    await ciz({ rol: UserRole.Logistics, onDolgu: { name: 'Örnek Vida', sku: 'ORN-STOK-1' } });
    const alan = screen.getByPlaceholderText('Tedarikçi adı girin veya arayın...');
    fireEvent.focus(alan);
    fireEvent.change(alan, { target: { value: 'Örnek' } });
    expect(alan.isConnected).toBe(true);
    expect(screen.queryByText('Kayıtlı tedarikçiler')).toBeNull();
    expect(screen.queryByRole('button', { name: /Yeni tedarikçi oluştur/ })).toBeNull();
    expect(alan.parentElement?.parentElement?.querySelector('.absolute.z-10')).toBeNull();
    expect(alan).toHaveAttribute('maxlength', '200');
    expect(screen.getByPlaceholderText('Sipariş notları...')).toHaveAttribute('maxlength', '4000');
  });

  async function yeniSiparis(urunler = [urun()]) {
    await ciz({ rol: UserRole.Purchasing, urunler });
    await tikla(screen.getByRole('button', { name: 'Yeni Satınalma Emri' }));
    fireEvent.change(screen.getByPlaceholderText('Tedarikçi adı girin veya arayın...'), { target: { value: 'Örnek Tedarik' } });
    const izgara = [...document.querySelectorAll('button')].filter(b => b.textContent?.includes('SKU: '));
    act(() => { for (const b of izgara) fireEvent.click(b); });
  }

  it.each<[string, () => Promise<void>]>([
    ['miktarı 0', async () => {
      await yeniSiparis();
      fireEvent.change(document.querySelector('tbody input[type="number"]') as HTMLInputElement, { target: { value: '0' } });
    }],
    ['adı boş', async () => { await yeniSiparis([urun({ name: '  ' })]); }],
  ])('%s kalem: istek atılmaz, ileti pencerede', async (_ad, hazirla) => {
    await hazirla();
    await tikla(onayaGonder());
    expect(h.authFetch).not.toHaveBeenCalled();
    expect(screen.getByText('Her kalemin adı ve sıfırdan büyük miktarı olmalı.')).toBeInTheDocument();
    expect(pencereAcik()).toBe(true);
  });

  it('201 kalem: istek atılmaz; 200 kalem gider', async () => {
    await yeniSiparis(Array.from({ length: 201 }, (_, i) => urun({ id: `u${i}`, name: `Örnek ${i}`, sku: `ORN-${i}` })));
    await tikla(onayaGonder());
    expect(h.authFetch).not.toHaveBeenCalled();
    expect(screen.getByText('Bir sipariş en çok 200 kalem taşır.')).toBeInTheDocument();
    await tikla([...document.querySelectorAll('button')].find(b => b.textContent?.includes('SKU: ORN-200')) as HTMLElement);
    await tikla(onayaGonder());
    expect(h.authFetch).toHaveBeenCalledTimes(1);
  }, 30_000);
});

describe('düzenleme ve geri alma', () => {
  it.each([['reddedilen', 'rejected'], ['iptal edilen', 'cancelled']])(
    '%s satır: «Düzenle» siparişin kalemleriyle açılır; gönderince satır «Onay Bekliyor» olur', async (_ad, durum) => {
      await ciz({ rol: UserRole.Purchasing });
      await yayinla([kayit('S-GERI', 'İptal Edildi', durum)]);
      await tikla(within(satir('S-GERI')).getByTitle('Düzenle'));
      expect(screen.getByText('2 kalem seçildi')).toBeInTheDocument();
      await tikla(onayaGonder());
      expect(istekler()).toEqual([['/api/satin-alma/siparis/s-geri', { supplier: 'Örnek Tedarik', items: KALEMLER }]]);
      expect(pencereAcik()).toBe(false);
      expect(screen.getByText('Sipariş onaya gönderildi.')).toBeInTheDocument();
      expect(veriYazimi()).toBe(0);
      await yayinla([kayit('S-GERI', 'Taslak', 'pending')]);
      expect(rozet('S-GERI')).toBe('Onay Bekliyor');
    });

  it('Lojistik bağlı siparişi düzenler: gövdede bağ durur', async () => {
    await ciz({ rol: UserRole.Logistics });
    await yayinla([kayit('S-BAGLI', 'Taslak', 'pending', { supplierId: 's1', mikroCariKod: 'ORN-CARI-1', expectedDate: '2027-01-15', notes: 'Deneme notu' })]);
    await tikla(within(satir('S-BAGLI')).getByTitle('Düzenle'));
    await tikla(onayaGonder());
    expect(istekler()[0][1]).toEqual({
      supplier: 'Örnek Tedarik', items: KALEMLER, supplierId: 's1', mikroCariKod: 'ORN-CARI-1', expectedDate: '2027-01-15', notes: 'Deneme notu',
    });
  });

  it('tarihsiz kayıt boş tarihle açılır', async () => {
    await ciz();
    await yayinla([kayit('S-TARIHSIZ', 'Taslak')]);
    await tikla(within(satir('S-TARIHSIZ')).getByTitle('Düzenle'));
    expect((document.querySelector('input[type="date"]') as HTMLInputElement).value).toBe('');
  });

  const OTOMATIK: Kayit = { id: 'oto', orderNumber: 'S-OTO', status: 'Taslak', supplier: '', inventoryId: 'u1', productName: 'Örnek Vida', sku: 'ORN-STOK-1', quantity: 12 };

  it('otomatik taslak tek kalemle açılır (fiyat ürün ızgarasının kuralıyla)', async () => {
    await ciz();
    await yayinla([OTOMATIK]);
    await tikla(within(satir('S-OTO')).getByTitle('Düzenle'));
    expect(screen.getByText('1 kalem seçildi')).toBeInTheDocument();
    fireEvent.change(screen.getByPlaceholderText('Tedarikçi adı girin veya arayın...'), { target: { value: 'Örnek Tedarik' } });
    await tikla(onayaGonder());
    expect(istekler()[0][1]).toEqual({ supplier: 'Örnek Tedarik', items: [{ id: 'u1', name: 'Örnek Vida', sku: 'ORN-STOK-1', quantity: 12, purchasePrice: 7 }] });
  });

  it('otomatik taslağın ürünü envanterde yoksa kalem eklenmez (sku ile aranmaz)', async () => {
    await ciz({ urunler: [urun({ id: 'baska' })] });
    await yayinla([OTOMATIK]);
    await tikla(within(satir('S-OTO')).getByTitle('Düzenle'));
    expect(screen.getByText('0 kalem seçildi')).toBeInTheDocument();
  });

  it('çift tıklamada tek istek; uçuşta gönder, kapat ve vazgeç pasif', async () => {
    let coz: (v: unknown) => void = () => {};
    h.authFetch.mockImplementation(() => new Promise(r => { coz = r; }));
    await ciz();
    await yayinla([kayit('S-BEKLIYOR', 'Taslak', 'pending')]);
    await tikla(within(satir('S-BEKLIYOR')).getByTitle('Düzenle'));
    await act(async () => { const d = onayaGonder(); fireEvent.click(d); fireEvent.click(d); });
    expect(h.authFetch).toHaveBeenCalledTimes(1);
    expect(onayaGonder()).toBeDisabled();
    expect(screen.getByRole('button', { name: 'İptal' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Pencereyi kapat' })).toBeDisabled();
    await act(async () => { coz(yanit(409, { success: false, error: 'Bu sipariş artık düzenlenemez.' })); });
    await bekle();
    expect(pencereAcik()).toBe(true);
    expect(screen.getByText('Bu sipariş artık düzenlenemez.')).toBeInTheDocument();
    expect(onayaGonder()).not.toBeDisabled();
    expect(screen.getByRole('button', { name: 'İptal' })).not.toBeDisabled();
  });
});

describe('durum düğmeleri', () => {
  it('«Sipariş Geçildi» ucu çağırır; uçuşta o satırın durum düğmeleri pasif, ikinci istek yok', async () => {
    let coz: (v: unknown) => void = () => {};
    h.authFetch.mockImplementation(() => new Promise(r => { coz = r; }));
    await ciz();
    await yayinla([kayit('S-ONAYLI', 'Beklemede', 'approved'), kayit('S-DIGER2', 'Beklemede', 'approved')]);
    const d = within(satir('S-ONAYLI')).getByTitle('Sipariş Geçildi');
    await act(async () => { fireEvent.click(d); fireEvent.click(d); });
    expect(istekler()).toEqual([['/api/satin-alma/siparis/s-onayli/durum', { durum: 'Sipariş Edildi' }]]);
    expect(d).toBeDisabled();
    expect(within(satir('S-ONAYLI')).getByTitle('İptal Et')).toBeDisabled();
    expect(within(satir('S-DIGER2')).getByTitle('Sipariş Geçildi')).not.toBeDisabled();
    await act(async () => { coz(yanit(200, { success: true, status: 'Sipariş Edildi' })); });
    await bekle();
    expect(d).not.toBeDisabled();
    expect(veriYazimi()).toBe(0);
  });

  it('«Teslim Alındı»: uç `stokSunucuda` ile çağrılır; ekran stok, hareket ya da bayrak yazmaz', async () => {
    await ciz();
    await yayinla([kayit('S-GECILDI', 'Sipariş Edildi', 'approved')]);
    await tikla(within(satir('S-GECILDI')).getByTitle('Teslim Alındı'));
    expect(istekler()).toEqual([['/api/satin-alma/siparis/s-gecildi/durum', { durum: 'Teslim Alındı', stokSunucuda: true }]]);
    expect(incrementField).not.toHaveBeenCalled();
    expect(addDoc).not.toHaveBeenCalled();
    expect(updateDoc).not.toHaveBeenCalled();
    expect(veriYazimi()).toBe(0);
    expect(document.querySelector('.bg-red-600\\/95')).toBeNull();
  });

  const ADLAR = ['Kalem 1', 'Kalem 2', 'Kalem 3', 'Kalem 4', 'Kalem 5', 'Kalem 6', 'Kalem 7'];
  it.each<['tr' | 'en', string, number, string]>([
    ['tr', 'Teslim Alındı', 2, 'Stoka girmeyen kalemler (stok kartı yok ya da stok değeri bozuk): Kalem 1, Kalem 2'],
    ['tr', 'Teslim Alındı', 5, 'Stoka girmeyen kalemler (stok kartı yok ya da stok değeri bozuk): Kalem 1, Kalem 2, Kalem 3, Kalem 4, Kalem 5'],
    ['tr', 'Teslim Alındı', 7, 'Stoka girmeyen kalemler (stok kartı yok ya da stok değeri bozuk): Kalem 1, Kalem 2, Kalem 3, Kalem 4, Kalem 5 ve 2 kalem daha'],
    ['en', 'Mark as Received', 2, 'Items not added to stock (no stock card or invalid stock value): Kalem 1, Kalem 2'],
    ['en', 'Mark as Received', 6, 'Items not added to stock (no stock card or invalid stock value): Kalem 1, Kalem 2, Kalem 3, Kalem 4, Kalem 5 and 1 more'],
  ])('stoka girmeyen kalemler hata türünde bildirilir (%s, %s, %i ad)', async (dil, dugme, adet, ileti) => {
    h.authFetch.mockImplementation(async () => yanit(200, { success: true, status: 'Teslim Alındı', eslesmeyen: ADLAR.slice(0, adet) }));
    await ciz({ dil });
    await yayinla([kayit('S-GECILDI', 'Sipariş Edildi', 'approved')]);
    await tikla(within(satir('S-GECILDI')).getByTitle(dugme));
    expect(screen.getByText(ileti).className).toContain('bg-red-600');
    expect(veriYazimi()).toBe(0);
  });

  it('«Teslim Alındı»: stoku girilmiş kayıtta stok ikinci kez yazılmaz', async () => {
    await ciz();
    await yayinla([kayit('S-GECILDI', 'Sipariş Edildi', 'approved', { receivedApplied: true })]);
    await tikla(within(satir('S-GECILDI')).getByTitle('Teslim Alındı'));
    expect(istekler()).toHaveLength(1);
    expect(veriYazimi()).toBe(0);
  });

  it('«Teslim Alındı»: uç başarısızsa stok YAZILMAZ ve hata görünür', async () => {
    h.authFetch.mockImplementation(async () => yanit(409, { success: false, error: 'Onaylanmamış sipariş ilerletilemez.' }));
    await ciz();
    await yayinla([kayit('S-GECILDI', 'Sipariş Edildi', 'approved')]);
    await tikla(within(satir('S-GECILDI')).getByTitle('Teslim Alındı'));
    expect(veriYazimi()).toBe(0);
    expect(screen.getByText('Onaylanmamış sipariş ilerletilemez.')).toBeInTheDocument();
  });

  it.each([
    ['tr', 'İptal Et', 'Siparişi İptal Et', 'S-ONAYLI numaralı sipariş iptal edilecek. İptal edilen sipariş daha sonra «Düzenle» ile yeniden onaya gönderilebilir.', 'Vazgeç', 'İptal Et'],
    ['en', 'Cancel Order', 'Cancel Order', 'Order S-ONAYLI will be cancelled. A cancelled order can be resubmitted for approval later with Edit.', 'Keep Order', 'Cancel Order'],
  ] as const)('iptal onayı (%s): metinler; «Vazgeç» istek atmaz, onay ucu çağırır', async (dil, dugme, baslik, ileti, vazgec, onayla) => {
    await ciz({ dil });
    await yayinla([kayit('S-ONAYLI', 'Beklemede', 'approved')]);
    const ac = () => tikla(within(satir('S-ONAYLI')).getByTitle(dugme));
    await ac();
    expect(screen.getByText(ileti)).toBeInTheDocument();
    expect(screen.getAllByText(baslik).length).toBeGreaterThan(0);
    await tikla(screen.getByRole('button', { name: vazgec }));
    expect(h.authFetch).not.toHaveBeenCalled();
    await ac();
    await tikla(screen.getAllByRole('button', { name: onayla }).find(b => !b.getAttribute('title')) as HTMLElement);
    expect(istekler()).toEqual([['/api/satin-alma/siparis/s-onayli/durum', { durum: 'İptal Edildi' }]]);
  });

  it('iptal onayı açıkken satır listeden çıkarsa istek atılmaz', async () => {
    await ciz();
    await yayinla([kayit('S-ONAYLI', 'Beklemede', 'approved')]);
    await tikla(within(satir('S-ONAYLI')).getByTitle('İptal Et'));
    await yayinla([]);
    await tikla(screen.getByRole('button', { name: 'İptal Et' }));
    expect(h.authFetch).not.toHaveBeenCalled();
  });
});

describe('bir adım geri al', () => {
  const gecildi = () => kayit('S-GECILDI', 'Sipariş Edildi', 'approved');
  const teslim = () => kayit('S-KAYITLI', 'Teslim Alındı', 'approved', STOK_KAYDI);
  const geriAlDugmesi = (no: string, ad = 'Bir Adım Geri Al') => within(satir(no)).getByTitle(ad);
  const STOK_TR = ' Bu siparişin stok girişi de geri alınır. Mikro\'ya bağlı ürünlerde stok bir sonraki eşitlemede Mikro\'daki değere döner.';
  const STOK_EN = ' The stock entry for this order will also be reversed. For products linked to Mikro, stock returns to the Mikro value at the next sync.';

  it.each<['tr' | 'en', () => Kayit, string, string, string, string, string, string]>([
    ['tr', gecildi, 'S-GECILDI', 'Bir Adım Geri Al', 'Adımı Geri Al', 'S-GECILDI numaralı sipariş «Onaylandı» durumuna geri alınacak.', 'Geri Al', 'Vazgeç'],
    ['tr', teslim, 'S-KAYITLI', 'Bir Adım Geri Al', 'Adımı Geri Al', `S-KAYITLI numaralı sipariş «Sipariş Edildi» durumuna geri alınacak.${STOK_TR}`, 'Geri Al', 'Vazgeç'],
    ['en', gecildi, 'S-GECILDI', 'Undo Last Step', 'Undo Step', 'Order S-GECILDI will be moved back to "Approved".', 'Undo', 'Cancel'],
    ['en', teslim, 'S-KAYITLI', 'Undo Last Step', 'Undo Step', `Order S-KAYITLI will be moved back to "Ordered".${STOK_EN}`, 'Undo', 'Cancel'],
  ])('pencere metinleri (%s, %#); «Vazgeç» istek atmaz', async (dil, satiri, no, dugme, baslik, ileti, onayla, vazgec) => {
    await ciz({ dil });
    await yayinla([satiri()]);
    await tikla(geriAlDugmesi(no, dugme));
    expect(screen.getByRole('heading', { name: baslik })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: baslik }).nextElementSibling?.textContent).toBe(ileti);
    expect(screen.getByRole('button', { name: onayla })).toBeInTheDocument();
    await tikla(screen.getByRole('button', { name: vazgec }));
    expect(h.authFetch).not.toHaveBeenCalled();
    expect(veriYazimi()).toBe(0);
  });

  it.each<[() => Kayit, string, string]>([[gecildi, 'S-GECILDI', 'Beklemede'], [teslim, 'S-KAYITLI', 'Sipariş Edildi']])(
    'onaylanınca istek `geriAl` ile gider (%#); ekran veri yazmaz', async (satiri, no, hedef) => {
      await ciz({ rol: UserRole.Purchasing });
      await yayinla([satiri()]);
      await tikla(geriAlDugmesi(no));
      await tikla(screen.getByRole('button', { name: 'Geri Al' }));
      expect(istekler()).toEqual([[`/api/satin-alma/siparis/${no.toLowerCase()}/durum`, { durum: hedef, geriAl: true }]]);
      expect(veriYazimi()).toBe(0);
      expect(document.querySelector('.bg-red-600\\/95')).toBeNull();
    });

  it.each<[string, () => Kayit[]]>([
    ['satır listeden silinir', () => []],
    ['satır bir adım ileri gider (hedef yeniden hesaplanmaz)', () => [kayit('S-GECILDI', 'Teslim Alındı', 'approved', STOK_KAYDI)]],
    ['satır zaten geri alınmıştır', () => [kayit('S-GECILDI', 'Beklemede', 'approved')]],
    ['onay bağı düşer', () => [kayit('S-GECILDI', 'Sipariş Edildi')]],
  ])('pencere açıkken %s: istek yok, bildirim görünür', async (_ad, sonraki) => {
    await ciz();
    await yayinla([gecildi()]);
    await tikla(geriAlDugmesi('S-GECILDI'));
    await yayinla(sonraki());
    await tikla(screen.getByRole('button', { name: 'Geri Al' }));
    expect(h.authFetch).not.toHaveBeenCalled();
    expect(screen.getByText('Sipariş bu sırada değişti.').className).toContain('bg-red-600');
  });

  it('uçuşta o satırın düğmeleri pasif; öbür satır açık', async () => {
    let coz: (v: unknown) => void = () => {};
    h.authFetch.mockImplementation(() => new Promise(r => { coz = r; }));
    await ciz();
    await yayinla([gecildi(), teslim()]);
    const d = geriAlDugmesi('S-GECILDI');
    await tikla(d);
    await tikla(screen.getByRole('button', { name: 'Geri Al' }));
    expect(d).toBeDisabled();
    expect(within(satir('S-GECILDI')).getByTitle('Teslim Alındı')).toBeDisabled();
    expect(within(satir('S-GECILDI')).getByTitle('İptal Et')).toBeDisabled();
    expect(geriAlDugmesi('S-KAYITLI')).not.toBeDisabled();
    await act(async () => { coz(yanit(200, { success: true, status: 'Beklemede' })); });
    await bekle();
    expect(d).not.toBeDisabled();
    expect(h.authFetch).toHaveBeenCalledTimes(1);
  });

  it('uç başarısızsa sunucunun iletisi görünür', async () => {
    h.authFetch.mockImplementation(async () => yanit(409, { success: false, error: 'Stok kartı bulunamadı; teslim geri alınamadı.' }));
    await ciz();
    await yayinla([teslim()]);
    await tikla(geriAlDugmesi('S-KAYITLI'));
    await tikla(screen.getByRole('button', { name: 'Geri Al' }));
    expect(screen.getByText('Stok kartı bulunamadı; teslim geri alınamadı.').className).toContain('bg-red-600');
    expect(veriYazimi()).toBe(0);
  });
});

describe('görüntüleme penceresi ve PDF', () => {
  it('iki kalemli siparişin iki kalemini ve toplamını gösterir; PDF\'e görünen durum gider', async () => {
    await ciz();
    await yayinla([kayit('S-ONAYLI', 'Beklemede', 'approved')]);
    await tikla(within(satir('S-ONAYLI')).getByTitle('İncele'));
    const pencere = screen.getByText('Sipariş Detayı').closest('.max-w-4xl') as HTMLElement;
    expect(within(pencere).getByText('Örnek Vida')).toBeInTheDocument();
    expect(within(pencere).getByText('Örnek Bant')).toBeInTheDocument();
    expect(within(pencere).getByText('Genel Toplam').closest('tr')?.textContent).toContain('₺35,00');
    await tikla(within(pencere).getByRole('button', { name: 'SAS PDF' }));
    expect(vi.mocked(exportPurchaseOrderPDF).mock.calls[0][0]).toMatchObject({ orderNumber: 'S-ONAYLI', status: 'Onaylandı' });
  });

  it.each([['onaysız', 'Taslak', undefined], ['onaylanıp iptal edilmiş', 'İptal Edildi', 'approved']])(
    '%s siparişte SAS PDF yok', async (_ad, status, durum) => {
      await ciz();
      await yayinla([kayit('S-X', status, durum)]);
      await tikla(within(satir('S-X')).getByTitle('İncele'));
      expect(screen.getByText('Sipariş Detayı')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'SAS PDF' })).toBeNull();
    });

  it.each<[string, Record<string, unknown>]>([['alan yok', { items: undefined }], ['metin', { items: 'abc' }], ['nesne', { items: {} }]])(
    'kalem alanı %s: pencere hata fırlatmadan açılır, tablo çizilmez', async (_ad, ek) => {
      await ciz();
      await yayinla([kayit('S-BOS', 'Taslak', undefined, ek)]);
      await tikla(within(satir('S-BOS')).getByTitle('İncele'));
      expect(screen.getByText('Sipariş Detayı')).toBeInTheDocument();
      expect(document.querySelectorAll('.max-w-4xl table')).toHaveLength(0);
    });
});

describe('Cetpa sekmesi: çipler, sayaçlar, sıralama', () => {
  const kart = (etiket: string) => screen.getByText(etiket).closest('button') as HTMLElement;
  const cipler = ['Tümü', 'Taslak', 'Onay Bekliyor', 'Onaylandı', 'Sipariş Edildi', 'Teslim Alındı', 'Reddedildi', 'İptal Edildi'];
  const cip = (ad: string) => screen.getAllByRole('button', { name: ad }).find(b => !b.getAttribute('title')) as HTMLElement;

  it('her çip kendi satırlarını süzer; `diger` yalnız «Tümü»nde', async () => {
    await ciz();
    await yayinla(HEPSI);
    const beklenen = [
      SATIRLAR.map(s => s[0]), ['S-TASLAK', 'S-ESKI'], ['S-BEKLIYOR', 'S-INCELEME'], ['S-ONAYLI'], ['S-GECILDI'], ['S-TESLIM'],
      ['S-RED'], ['S-ONAYLIIPTAL', 'S-IPTAL'],
    ];
    for (const [i, ad] of cipler.entries()) {
      await tikla(cip(ad));
      expect(numaralar(), ad).toEqual(beklenen[i].map(n => `#${n}`));
    }
  });

  it('«Bekleyen» ve «Yoldaki» sayaçları ve tıklamaları', async () => {
    await ciz();
    await yayinla(HEPSI);
    expect(kart('Bekleyen Siparişler').querySelector('p')?.textContent).toBe('2');
    expect(kart('Yoldaki Ürünler').querySelector('p')?.textContent).toBe('1');
    await tikla(kart('Bekleyen Siparişler'));
    expect(numaralar()).toEqual(['#S-BEKLIYOR', '#S-INCELEME']);
    await tikla(kart('Yoldaki Ürünler'));
    expect(numaralar()).toEqual(['#S-GECILDI']);
  });

  it('Mikro sekmesinde «Sipariş Edildi» çipi Mikro siparişini gösterir ve SAS PDF durur', async () => {
    koleksiyonAyarla('mikroSiparisler', [{
      id: 'ms1', veri: { sip_tarih: '2026-12-05', sip_evrakno_seri: 'MS', sip_evrakno_sira: 7, sip_musteri_kod: 'ORN-CARI-2', sip_tutar: 300, sip_tip: 1 },
    }]);
    await ciz();
    await yayinla(HEPSI);
    await tikla(screen.getByRole('button', { name: /^Mikro/ }));
    expect(kart('Yoldaki Ürünler').querySelector('p')?.textContent).toBe('1');
    await tikla(cip('Sipariş Edildi'));
    expect(numaralar()).toEqual(['#MS7']);
    expect(rozet('MS7')).toBe('Sipariş Edildi');
    await tikla(within(satir('MS7')).getByTitle('İncele'));
    expect(screen.getByRole('button', { name: 'SAS PDF' })).toBeInTheDocument();
  });

  it('İngilizce ekranda Mikro siparişinin PDF durumu saklanan değerdir', async () => {
    koleksiyonAyarla('mikroSiparisler', [{
      id: 'ms1', veri: { sip_tarih: '2026-12-05', sip_evrakno_seri: 'MS', sip_evrakno_sira: 7, sip_musteri_kod: 'ORN-CARI-2', sip_tutar: 300, sip_tip: 1 },
    }]);
    await ciz({ dil: 'en' });
    await tikla(screen.getByRole('button', { name: /^Mikro/ }));
    await tikla(within(satir('MS7')).getAllByRole('button')[0]);
    await tikla(screen.getByRole('button', { name: 'PO PDF' }));
    expect(vi.mocked(exportPurchaseOrderPDF).mock.calls[0][0]).toMatchObject({ status: 'Sipariş Edildi' });
  });

  it('«Durum» sıralaması rozetteki metne göredir: aynı rozetler yan yana gelir', async () => {
    await ciz();
    await yayinla([
      kayit('S-A', 'Taslak', 'pending'), kayit('S-B', 'Taslak'), kayit('S-C', 'Beklemede', 'approved'),
      kayit('S-D', 'Taslak', 'pending'), kayit('S-E', 'Beklemede'), kayit('S-F', 'İptal Edildi', 'rejected'),
    ]);
    await tikla(screen.getByText('Durum'));
    expect(numaralar().map(n => rozet(n.slice(1)))).toEqual(['Onay Bekliyor', 'Onay Bekliyor', 'Onaylandı', 'Reddedildi', 'Taslak', 'Taslak']);
    await tikla(screen.getByText('Durum'));
    expect(numaralar().map(n => rozet(n.slice(1)))).toEqual(['Taslak', 'Taslak', 'Reddedildi', 'Onaylandı', 'Onay Bekliyor', 'Onay Bekliyor']);
  });

  it('durumu olmayan kayıt varken «Durum» sıralaması listeyi düşürmez', async () => {
    await ciz();
    await yayinla([{ id: 'bos', orderNumber: 'S-BOS', receivedApplied: true }, kayit('S-A', 'Taslak', 'pending'), kayit('S-B', 'Taslak')]);
    await tikla(screen.getByText('Durum'));
    expect(numaralar()).toEqual(['#S-BOS', '#S-A', '#S-B']);
    await tikla(screen.getByText('Durum'));
    expect(numaralar()).toEqual(['#S-B', '#S-A', '#S-BOS']);
  });

  it('süzgeç satırı: arama daralmaz, durum çipleri sarar (yatay kaydırma yok)', async () => {
    await ciz();
    const cipler = cip('Reddedildi').parentElement as HTMLElement;
    const arama = screen.getByPlaceholderText(/Sipariş no/).parentElement as HTMLElement;
    expect(cipler.className).toContain('flex-wrap');
    expect(cipler.className).not.toContain('overflow-x-auto');
    for (const sinif of ['flex-1', 'sm:min-w-[16rem]']) expect(arama.className).toContain(sinif);
    for (const sinif of ['sm:flex-row', 'sm:flex-wrap']) expect(arama.parentElement?.className).toContain(sinif);
  });

  it('damga ve ISO karışık listede tarih sıralaması', async () => {
    await ciz();
    const tarihli = (no: string, createdAt: unknown) => kayit(no, 'Taslak', undefined, { createdAt });
    await yayinla([
      tarihli('S-2', { _seconds: Date.parse('2026-12-02T00:00:00Z') / 1000, _nanoseconds: 0 }),
      tarihli('S-3', '2026-12-03T00:00:00.000Z'),
      tarihli('S-1', '2026-12-01T00:00:00.000Z'),
    ]);
    await tikla(screen.getByText('Tarih'));
    expect(numaralar()).toEqual(['#S-1', '#S-2', '#S-3']);
    await tikla(screen.getByText('Tarih'));
    expect(numaralar()).toEqual(['#S-3', '#S-2', '#S-1']);
  });
});
