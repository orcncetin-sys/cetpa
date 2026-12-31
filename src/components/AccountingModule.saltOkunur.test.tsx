/**
 * AccountingModule.saltOkunur.test.tsx: salt okunur kullanıcı (`okuyabilir`, `isAuthenticated={false}`) Muhasebe'de okuduğu
 * rakamı görür, yazamaz (şartname «müdür okuma» MO1 / MO2 / MO5). Gerçek modül ve gerçek sekmeler; sahte olan veri istemcisi,
 * ağ ve onay penceresi. Sekme sarmalayıcıları yalnız geçen nitelikleri yakalar, gerçek bileşeni çizer. Veri uydurmadır.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, render, screen, fireEvent, cleanup, within } from '@testing-library/react';
import { createElement, type ComponentType } from 'react';
import AccountingModule from './AccountingModule';
import { authFetch } from '../services/authFetch';
import { confirmAction } from '../lib/confirm';
import { addDoc, updateDoc, deleteDoc } from '../lib/dbClient';
import { ac as sozluk } from '../i18n/accounting';
import { koleksiyonAyarla, sifirla } from '../hooks/useArkaPlanIsi.testDuzenegi';
import { useAppStore } from '../store/appStore';
import { UserRole } from '../types';

const yakalanan = vi.hoisted(() => ({ nitelik: {} as Record<string, Record<string, unknown>>, acilan: [] as string[], birakilan: [] as string[] }));

vi.mock('../lib/dbClient', async () => {
  const { dbClientSahtesi } = await import('../hooks/useArkaPlanIsi.testDuzenegi');
  return {
    ...dbClientSahtesi,
    onSnapshot: (...a: Parameters<typeof dbClientSahtesi.onSnapshot>) => {
      const h = a[0];
      const yol = String(h.type === 'doc' ? h.path : h.type === 'query' ? h.coll : h.path);
      yakalanan.acilan.push(yol);
      const birak = dbClientSahtesi.onSnapshot(...a);
      return () => { yakalanan.birakilan.push(yol); birak(); };
    },
    addDoc: vi.fn(() => Promise.resolve({ id: 'yeni' })),
    updateDoc: vi.fn(() => Promise.resolve()),
    deleteDoc: vi.fn(() => Promise.resolve()),
    setDoc: vi.fn(() => Promise.resolve()),
    getDocs: vi.fn(() => Promise.resolve({ docs: [] })),
    serverTimestamp: vi.fn(() => 'şimdi'),
  };
});
vi.mock('../services/authFetch', () => ({ authFetch: vi.fn() }));
vi.mock('../lib/confirm', () => ({ confirmAction: vi.fn(() => Promise.resolve(true)) }));
vi.mock('./CariEkstrePanel', () => ({ default: () => null }));
vi.mock('./DekontModal', () => ({ default: () => createElement('div', { 'data-dekont': true }) }));

async function yakala(ad: string, yukle: () => Promise<unknown>) {
  const Asil = ((await yukle()) as { default: ComponentType<Record<string, unknown>> }).default;
  return {
    default: (p: Record<string, unknown>) => {
      yakalanan.nitelik[ad] = p;
      return createElement(Asil, p);
    },
  };
}
vi.mock('./accounting/YevmiyeTab', async asil => yakala('yevmiye', asil));
vi.mock('./accounting/MusterilerTab', async asil => yakala('musteri', asil));
vi.mock('./accounting/TedarikcilerTab', async asil => yakala('tedarikci', asil));

const simdi = new Date();
const TARIH = `${simdi.getFullYear()}-${String(simdi.getMonth() + 1).padStart(2, '0')}-10`;
const fis = (id: string, veri: Record<string, unknown>) => ({ id, veri: { date: TARIH, aciklama: id, borc: 0, alacak: 0, kategori: 'Satış', ...veri } });
const DUGME = "Mikro'ya dekont/masraf gir";
const SALT = 'Bu kayıtta yalnız görüntüleme yetkiniz var.';
const GIRIS = 'Kaydetmek için giriş yapmalısınız.';
const istekler = () => vi.mocked(authFetch).mock.calls.map(c => String(c[0]));
const bekle = () => act(async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); });

beforeEach(() => {
  sifirla();
  yakalanan.nitelik = {};
  yakalanan.acilan.length = 0;
  yakalanan.birakilan.length = 0;
  vi.mocked(authFetch).mockReset();
  vi.mocked(authFetch).mockImplementation(() => Promise.resolve(new Response('{}', { status: 200 })));
  vi.mocked(confirmAction).mockClear();
  vi.mocked(addDoc).mockClear();
  vi.mocked(updateDoc).mockClear();
  vi.mocked(deleteDoc).mockClear();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  act(() => { useAppStore.setState({ userRole: UserRole.Manager }); });
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); act(() => { useAppStore.setState(useAppStore.getInitialState(), true); }); });

interface Secenek { sekme: string; rol?: string; oturum?: boolean; okuyabilir?: boolean; dil?: 'tr' | 'en' }
async function ciz({ sekme, rol = 'Manager', oturum = false, okuyabilir = true, dil = 'tr' }: Secenek) {
  koleksiyonAyarla('journalEntries', [
    fis('SATIS-FISI', { alacakHesap: '600 - Yurt İçi Satışlar', alacak: 4321 }),
    fis('HESAPLANAN-KDV', { alacakHesap: '391 - Hesaplanan KDV', alacak: 2000 }),
  ]);
  koleksiyonAyarla('leads', [{ id: 'l1', veri: { name: 'ÖRNEK MÜŞTERİ', type: 'Customer', mikroCariKod: 'M-1' } }]);
  koleksiyonAyarla('suppliers', [{ id: 's1', veri: { name: 'ÖRNEK TEDARİKÇİ' } }]);
  const r = render(<AccountingModule orders={[]} currentLanguage={dil} isAuthenticated={oturum} okuyabilir={okuyabilir} userRole={rol} initialTab={sekme} />);
  await bekle();
  return r;
}
const satir = (metin: string) => within(screen.getByText(metin).closest('tr')!);

describe('okumalar (MO2)', () => {
  it('ekran kapanınca açılan her dinleyici bir kez bırakılır', async () => {
    const { unmount } = await ciz({ sekme: 'yevmiye' });
    expect(yakalanan.acilan).toEqual(expect.arrayContaining(['journalEntries', 'leads', 'suppliers', 'cariBalances', 'mikroFaturalar']));
    unmount();
    expect([...yakalanan.birakilan].sort()).toEqual([...yakalanan.acilan].sort());
  });

  it('dinleyiciler açılır; banka hesabı, banka hareketi, çek ve ortak etkideki ötekiler açılmaz', async () => {
    await ciz({ sekme: 'yevmiye' });
    expect(yakalanan.acilan).toEqual(expect.arrayContaining(['journalEntries', 'leads', 'suppliers', 'cariBalances', 'mikroFaturalar']));
    for (const ad of ['bankAccounts', 'bankTransactions', 'checks', 'services', 'warehouseItems', 'transfers', 'budgets', 'waybills', 'settings/workingCapital']) {
      expect(yakalanan.acilan, ad).not.toContain(ad);
    }
  });
  it('`okuyabilir` verilmezse oturumsuz durumda hiçbiri açılmaz', async () => {
    await ciz({ sekme: 'yevmiye', okuyabilir: false });
    for (const ad of ['journalEntries', 'leads', 'suppliers', 'cariBalances', 'mikroFaturalar']) expect(yakalanan.acilan, ad).not.toContain(ad);
  });
  it('banka verisi salt okunurda açılmaz: Banka Hareketleri «tam yetki gerekir» der', async () => {
    await ciz({ sekme: 'banka_hareketleri' });
    expect(screen.getByText(sozluk('tr').banka_tam_yetki_gerekir)).toBeInTheDocument();
  });
  it('Gelir/Gider: kâr isteği atılır, gelir listeden gelir', async () => {
    const { container } = await ciz({ sekme: 'gelir' });
    expect(istekler().filter(u => u.startsWith('/api/reports/donem-kar-zarar?'))).toHaveLength(1);
    expect(container.textContent).toContain('4.321');
  });
  it('KDV: satırlar dolar, masraf KDV isteği atılır', async () => {
    const { container } = await ciz({ sekme: 'kdv' });
    expect(istekler().filter(u => u.startsWith('/api/reports/masraf-kdv?'))).toHaveLength(1);
    expect(container.textContent).toContain('2.000');
  });
  it('Faturalar: ödeme durumu istenir', async () => {
    await ciz({ sekme: 'faturalar' });
    expect(istekler()).toContain('/api/muhasebe/fatura-odeme-durumu');
  });
  it('rol koşulu aynen: koleksiyonu okuyamayan rolde kâr, masraf KDV ve ödeme durumu istenmez', async () => {
    for (const sekme of ['gelir', 'kdv', 'faturalar']) { await ciz({ sekme, rol: 'Sales' }); cleanup(); }
    expect(istekler().filter(u => /donem-kar-zarar|masraf-kdv|fatura-odeme-durumu/.test(u))).toEqual([]);
  });
});

const SEKMELER = [
  { sekme: 'yevmiye', metin: 'SATIS-FISI', sil: 'deleteJournal', kaydet: 'saveJournal', id: 'SATIS-FISI' },
  { sekme: 'musteriler', metin: 'ÖRNEK MÜŞTERİ', sil: 'deleteCustomer', kaydet: 'saveCustomer', id: 'l1' },
  { sekme: 'tedarikciler', metin: 'ÖRNEK TEDARİKÇİ', sil: 'deleteSupplier', kaydet: 'saveSupplier', id: 's1' },
] as const;
const ANAHTAR = { yevmiye: 'yevmiye', musteriler: 'musteri', tedarikciler: 'tedarikci' } as const;
const islev = (sekme: keyof typeof ANAHTAR, ad: string) => yakalanan.nitelik[ANAHTAR[sekme]][ad] as (id?: string) => Promise<void>;
const silDugmeleri = (metin: string) => Array.from(screen.getByText(metin).closest('tr')!.querySelectorAll('svg.lucide-trash-2, svg.lucide-trash2'));
const duzenleDugmeleri = (metin: string) => Array.from(screen.getByText(metin).closest('tr')!.querySelectorAll('svg.lucide-edit-2, svg.lucide-edit2, svg.lucide-pen, svg.lucide-pen-line'));

describe.each(SEKMELER)('yazma yüzeyi (MO5): $sekme', ({ sekme, metin, sil, kaydet, id }) => {
  it('salt okunur: satır görünür; Düzenle, Sil ve dekont düğmesi yok, göz düğmesi durur', async () => {
    await ciz({ sekme });
    expect(screen.getByText(metin)).toBeInTheDocument();
    expect(duzenleDugmeleri(metin)).toEqual([]);
    expect(silDugmeleri(metin)).toEqual([]);
    expect(satir(metin).queryByTitle(DUGME)).toBeNull();
    // İşlem hücresi (son sütun): yalnız göz (Yevmiye «İncele», öbürlerinde cari ekstre).
    const hucre = screen.getByText(metin).closest('tr')!.querySelector<HTMLElement>('td:last-child')!;
    expect(within(hucre).getAllByRole('button')).toHaveLength(1);
  });
  it.each(['Admin', 'Accounting'])('%s: Düzenle ve Sil aynen', async rol => {
    act(() => { useAppStore.setState({ userRole: rol as UserRole }); });
    await ciz({ sekme, rol, oturum: true });
    expect(duzenleDugmeleri(metin)).toHaveLength(1);
    expect(silDugmeleri(metin)).toHaveLength(1);
    if (sekme === 'musteriler') expect(satir(metin).getByTitle(DUGME)).toBeInTheDocument();
  });
  it('salt okunur: silme onaydan ÖNCE durur, salt okunur iletisi çıkar', async () => {
    await ciz({ sekme });
    await act(async () => { await islev(sekme, sil)(id); });
    expect(confirmAction).not.toHaveBeenCalled();
    expect(deleteDoc).not.toHaveBeenCalled();
    expect(screen.getByText(SALT)).toBeInTheDocument();
  });
  it('salt okunur: kaydetme salt okunur iletisi basar, yazma çağrısı yok', async () => {
    await ciz({ sekme });
    await act(async () => { await islev(sekme, kaydet)(); });
    expect(screen.getByText(SALT)).toBeInTheDocument();
    expect(addDoc).not.toHaveBeenCalled();
    expect(updateDoc).not.toHaveBeenCalled();
  });
  it.each([['silme', sil], ['kaydetme', kaydet]] as const)('`okuyabilir` yoksa oturumsuz %s: giriş iletisi', async (_ad, hangi) => {
    await ciz({ sekme, okuyabilir: false });
    await act(async () => { await islev(sekme, hangi)(id); });
    expect(screen.getByText(GIRIS)).toBeInTheDocument();
    expect(confirmAction).not.toHaveBeenCalled();
    for (const yazan of [addDoc, updateDoc, deleteDoc]) expect(yazan).not.toHaveBeenCalled();
  });
  it('oturumu açık Yönetici: silme onay sorar ve siler', async () => {
    await ciz({ sekme, rol: 'Admin', oturum: true });
    await act(async () => { await islev(sekme, sil)(id); });
    expect(confirmAction).toHaveBeenCalledTimes(1);
    expect(deleteDoc).toHaveBeenCalledTimes(1);
  });
});

describe('dekont penceresi ve ileti dili', () => {
  const hedef = { cariKod: 'M-1', ad: 'ÖRNEK MÜŞTERİ', bakiye: 0, id: 'l1' };
  it.each([[false, 0], [true, 1]])('oturum %s: DekontModal %i kez çizilir', async (oturum, adet) => {
    await ciz({ sekme: 'musteriler', oturum });
    act(() => { (yakalanan.nitelik.musteri.setDekontHedef as (h: typeof hedef) => void)(hedef); });
    expect(document.querySelectorAll('[data-dekont]')).toHaveLength(adet);
  });
  it('ekrandan: Yevmiye «İncele» → «Kaydet» salt okunur iletisini basar (EN)', async () => {
    await ciz({ sekme: 'yevmiye', dil: 'en' });
    fireEvent.click(satir('SATIS-FISI').getByRole('button'));
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: sozluk('en').save })); });
    expect(screen.getByText(sozluk('en').saltOkunurYetki)).toBeInTheDocument();
    expect(sozluk('tr').saltOkunurYetki).toBe(SALT);
    expect(updateDoc).not.toHaveBeenCalled();
  });
});
