/**
 * AccountingModule.bankaGizle.test.tsx — GERÇEK `AccountingModule` ile Mikro'dan gelen banka hesabını gizleme (şartname «küçük
 * istekler 3» Bölüm B, BG2–BG6). Onay penceresi gerçek `GlobalConfirm`; banka dinleyicileri elle beslenir ki «hareketler henüz
 * gelmedi» ve «onay açıkken veri değişti» durumları kurulabilsin. Veri uydurmadır.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import AccountingModule from './AccountingModule';
import GlobalConfirm from './GlobalConfirm';
import { updateDoc, deleteDoc } from '../lib/dbClient';
import { ac } from '../i18n/accounting';
import { sifirla } from '../hooks/useArkaPlanIsi.testDuzenegi';

type Satir = { id: string; veri: Record<string, unknown> };
const banka = vi.hoisted(() => ({
  veri: {} as Record<string, { id: string; veri: Record<string, unknown> }[]>,
  bekleyen: new Set<string>(),
  dinleyiciler: {} as Record<string, ((s: unknown) => void)[]>,
}));

vi.mock('../lib/dbClient', async () => {
  const { dbClientSahtesi } = await import('../hooks/useArkaPlanIsi.testDuzenegi');
  return {
    ...dbClientSahtesi,
    onSnapshot: (hedef: Parameters<typeof dbClientSahtesi.onSnapshot>[0], next: (s: unknown) => void, err?: (e: Error) => void) => {
      const ad = hedef.type === 'query' ? hedef.coll : hedef.path;
      if (ad !== 'bankAccounts' && ad !== 'bankTransactions') return dbClientSahtesi.onSnapshot(hedef, next, err);
      (banka.dinleyiciler[ad] ??= []).push(next);
      if (!banka.bekleyen.has(ad)) void Promise.resolve().then(() => next({ docs: (banka.veri[ad] ?? []).map(r => ({ id: r.id, data: () => r.veri })) }));
      return () => {};
    },
    addDoc: vi.fn(() => Promise.resolve({ id: 'yeni' })),
    updateDoc: vi.fn(() => Promise.resolve()),
    deleteDoc: vi.fn(() => Promise.resolve()),
    getDocs: vi.fn(() => Promise.resolve({ docs: [] })),
    serverTimestamp: vi.fn(() => 'şimdi'),
  };
});
vi.mock('../services/authFetch', () => ({ authFetch: vi.fn(() => Promise.resolve(new Response('{}', { status: 200 }))) }));

/** Dinleyicilere yeni görüntü yayınlar. */
async function yayinla(ad: string, satirlar: Satir[]) {
  banka.veri[ad] = satirlar;
  await act(async () => { for (const f of banka.dinleyiciler[ad] ?? []) f({ docs: satirlar.map(r => ({ id: r.id, data: () => r.veri })) }); });
}
const hesap = (id: string, ek: Record<string, unknown> = {}): Satir => ({
  id, veri: { bankName: `Örnek Banka ${id}`, branch: '', accountHolder: '', accountNumber: '', iban: '', accountType: 'Vadesiz', currency: 'TRY', balance: null, source: 'mikro', ...ek },
});
const hareket = (accountId: string): Satir => ({
  id: `h-${accountId}`, veri: { accountId, accountName: 'uydurma', date: '2026-03-02', description: 'uydurma', amount: 100, type: 'credit', currency: 'TRY', source: 'manual' },
});

beforeEach(() => {
  vi.clearAllMocks();
  sifirla();
  banka.bekleyen.clear();
  banka.dinleyiciler = {};
  banka.veri = {
    bankAccounts: [hesap('A'), hesap('B', { balance: 0 }), hesap('C', { balance: 500 }), hesap('D', { openingBalance: 7 }), hesap('E')],
    bankTransactions: [hareket('E')],
  };
});

async function bosalt() { await act(async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); }); }
async function ciz(rol = 'Admin', sekme: 'banka' | 'banka_hareketleri' = 'banka') {
  render(<><AccountingModule orders={[]} currentLanguage="tr" isAuthenticated userRole={rol} initialTab={sekme} /><GlobalConfirm /></>);
  await bosalt();
}
const hesapTablosu = () => screen.getByText(ac('tr').bankCashAccounts).closest('.apple-card') as HTMLElement;
const tabloSatiri = (id: string) => within(hesapTablosu()).getByText(`Örnek Banka ${id}`).closest('tr') as HTMLElement;
const gizleDugmesi = (id: string) => within(tabloSatiri(id)).queryByTitle('Gizle');
async function gizleyeBas(id: string) { fireEvent.click(gizleDugmesi(id) as HTMLElement); await bosalt(); }
const onayBasligi = () => screen.queryByText(/listelerden, toplamlardan ve uyarılardan çıkar/);
async function onayla() {
  const kutu = onayBasligi()?.parentElement as HTMLElement;
  fireEvent.click(within(kutu).getByRole('button', { name: 'Gizle' }));
  await bosalt();
}
const kart = (ad: string) => screen.getByText(ad).closest('button') as HTMLButtonElement;

describe('AccountingModule · banka hesabını gizleme (BG2, BG3)', () => {
  it('onay metni; onayda yazılan gövde; hiçbir şey silinmez', async () => {
    await ciz();
    await gizleyeBas('A');
    expect(screen.getByText('Örnek Banka A listelerden, toplamlardan ve uyarılardan çıkar. Hesap Mikro\'da tanımlı olduğu için silinirse gece yeniden gelir; Mikro\'daki kart değişmez.')).toBeInTheDocument();
    expect(updateDoc).not.toHaveBeenCalled();
    await onayla();
    expect(updateDoc).toHaveBeenCalledTimes(1);
    expect(vi.mocked(updateDoc).mock.calls[0][0]).toMatchObject({ path: 'bankAccounts/A' });
    expect(vi.mocked(updateDoc).mock.calls[0][1]).toEqual({ gizli: true, updatedAt: 'şimdi' });
    expect(deleteDoc).not.toHaveBeenCalled();
  });

  it('«Vazgeç» yazmaz', async () => {
    await ciz();
    await gizleyeBas('A');
    fireEvent.click(screen.getByRole('button', { name: 'Vazgeç' }));
    await bosalt();
    expect(updateDoc).not.toHaveBeenCalled();
  });

  it('bakiyesi 0 olan hesap gizlenir', async () => {
    await ciz();
    await gizleyeBas('B');
    await onayla();
    expect(vi.mocked(updateDoc).mock.calls[0][1]).toMatchObject({ gizli: true });
  });

  it.each([
    ['E', 'Bu hesapta banka hareketi var; gizlenemez.'],
    ['C', 'Bu hesapta bakiye var; gizlenemez.'],
    ['D', 'Bu hesapta bakiye var; gizlenemez.'],
  ])('%s: yazılmaz, bildirim çıkar, onay açılmaz', async (id, bildirim) => {
    await ciz();
    await gizleyeBas(id);
    expect(screen.getByText(bildirim)).toBeInTheDocument();
    expect(onayBasligi()).toBeNull();
    expect(updateDoc).not.toHaveBeenCalled();
  });

  it('hareketler gelmeden yazılmaz', async () => {
    banka.bekleyen.add('bankTransactions');
    await ciz();
    await gizleyeBas('A');
    expect(screen.getByText('Banka hareketleri yükleniyor; birazdan yeniden deneyin.')).toBeInTheDocument();
    expect(onayBasligi()).toBeNull();
    expect(updateDoc).not.toHaveBeenCalled();
  });

  it('onay açıkken hareket gelirse yazmadan önce yeniden bakılır', async () => {
    await ciz();
    await gizleyeBas('A');
    await yayinla('bankTransactions', [hareket('A')]);
    await onayla();
    expect(screen.getByText('Bu hesapta banka hareketi var; gizlenemez.')).toBeInTheDocument();
    expect(updateDoc).not.toHaveBeenCalled();
  });

  it('onay açıkken bakiye gelirse yazılmaz', async () => {
    await ciz();
    await gizleyeBas('A');
    await yayinla('bankAccounts', [hesap('A', { balance: 25 })]);
    await onayla();
    expect(screen.getByText('Bu hesapta bakiye var; gizlenemez.')).toBeInTheDocument();
    expect(updateDoc).not.toHaveBeenCalled();
  });

  it('onay açıkken hesap silinirse yazılmaz (hayalet belge açılmaz)', async () => {
    await ciz();
    await gizleyeBas('A');
    await yayinla('bankAccounts', [hesap('B')]);
    await onayla();
    expect(updateDoc).not.toHaveBeenCalled();
  });

  it('yazma hatası bildirimle söylenir', async () => {
    vi.mocked(updateDoc).mockRejectedValueOnce(new Error('uydurma'));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await ciz();
    await gizleyeBas('A');
    await onayla();
    expect(screen.getByText(ac('tr').errorOccurred)).toBeInTheDocument();
  });

  it('Muhasebe rolü «Gizle» ve «Geri getir» görür', async () => {
    banka.veri.bankAccounts = [hesap('A'), hesap('G', { gizli: true })];
    await ciz('Accounting');
    expect(gizleDugmesi('A')).not.toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Göster' }));
    expect(screen.getByRole('button', { name: 'Geri getir' })).toBeInTheDocument();
  });

  it('Müdür Mikro hesabında ne «Gizle» ne «Sil» görür; «Geri getir» de yok', async () => {
    banka.veri.bankAccounts = [hesap('A'), hesap('G', { gizli: true })];
    await ciz('Manager');
    expect(gizleDugmesi('A')).toBeNull();
    expect(tabloSatiri('A').querySelector('.action-btn-delete')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Göster' }));
    expect(screen.getByText('Örnek Banka G')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Geri getir' })).toBeNull();
  });
});

describe('AccountingModule · gizli hesabın etkisi (BG4, BG5)', () => {
  beforeEach(() => {
    banka.veri = { bankAccounts: [hesap('A', { balance: 10 }), hesap('G')], bankTransactions: [] };
  });
  const gizle = () => yayinla('bankAccounts', [hesap('A', { balance: 10 }), hesap('G', { gizli: true })]);
  const pencereAdlari = () => {
    const pencere = screen.getByText('₺ TRY Hesaplar').closest('.rounded-2xl') as HTMLElement;
    return pencere.querySelector('tbody')?.textContent ?? '';
  };

  it('kart notu kaybolur, sayı bir azalır, tabloda yok', async () => {
    await ciz();
    expect(kart(ac('tr').tryBalance).textContent).toContain('1 hesabın bakiyesi bilinmiyor');
    expect(kart(ac('tr').accountCount).textContent).toContain('#2');
    await gizle();
    expect(kart(ac('tr').tryBalance).textContent).not.toContain('bilinmiyor');
    expect(kart(ac('tr').accountCount).textContent).toContain('#1');
    expect(within(hesapTablosu()).queryByText('Örnek Banka G')).toBeNull();
    expect(screen.getByText('1 gizli hesap')).toBeInTheDocument();
  });

  it('TRY ve «tüm hesaplar» ayrıntı pencerelerinde adı yok', async () => {
    await ciz();
    await gizle();
    fireEvent.click(kart(ac('tr').tryBalance));
    expect(pencereAdlari()).toContain('Örnek Banka A');
    expect(pencereAdlari()).not.toContain('Örnek Banka G');
  });

  it('tüm hesaplar penceresinde adı yok', async () => {
    await ciz();
    await gizle();
    fireEvent.click(kart(ac('tr').accountCount));
    const pencere = screen.getByText(ac('tr').tum_hesaplar).closest('.rounded-2xl') as HTMLElement;
    expect(pencere.textContent).toContain('Örnek Banka A');
    expect(pencere.textContent).not.toContain('Örnek Banka G');
  });

  it('ekstre yükleme penceresinin hesap seçiminde yok', async () => {
    banka.veri.bankAccounts = [hesap('A'), hesap('G', { gizli: true })];
    await ciz('Admin', 'banka_hareketleri');
    fireEvent.click(screen.getAllByRole('button', { name: /Ekstre Yükle/ })[0]);
    await bosalt();
    const secenekler = Array.from(document.querySelectorAll('option')).map(o => o.textContent);
    expect(secenekler).toContain('Örnek Banka A (TRY)');
    expect(secenekler).not.toContain('Örnek Banka G (TRY)');
  });

  it('«1 gizli hesap → Göster → Geri getir» hesabı geri getirir', async () => {
    await ciz();
    await gizle();
    fireEvent.click(screen.getByRole('button', { name: 'Göster' }));
    fireEvent.click(screen.getByRole('button', { name: 'Geri getir' }));
    await bosalt();
    expect(vi.mocked(updateDoc).mock.calls[0][0]).toMatchObject({ path: 'bankAccounts/G' });
    expect(vi.mocked(updateDoc).mock.calls[0][1]).toEqual({ gizli: false, updatedAt: 'şimdi' });
    await yayinla('bankAccounts', [hesap('A', { balance: 10 }), hesap('G', { gizli: false })]);
    expect(tabloSatiri('G')).toBeInTheDocument();
    expect(screen.queryByText(/gizli hesap/)).toBeNull();
  });
});

describe("AccountingModule · Mikro'dan kalkan hesap (MK4–MK6)", () => {
  const kalkan = (id: string, ek: Record<string, unknown> = {}) => hesap(id, { mikrodaYok: true, ...ek });
  const silDugmesi = (id: string) => within(tabloSatiri(id)).queryByTitle('Sil');
  const rozet = (id: string) => within(tabloSatiri(id)).queryByText("Mikro'da yok");
  const onayMetni = () => screen.queryByText(/Bu hesabı silmek istediğinize emin misiniz/);
  async function sileBas(id: string) { fireEvent.click(silDugmesi(id) as HTMLElement); await bosalt(); }
  async function silmeyiOnayla() {
    const kutu = onayMetni()?.parentElement as HTMLElement;
    fireEvent.click(within(kutu).getByRole('button', { name: 'Sil' }));
    await bosalt();
  }
  beforeEach(() => { banka.veri = { bankAccounts: [kalkan('A'), hesap('B')], bankTransactions: [] }; });

  it.each(['Admin', 'Manager'])('%s: rozet ve «Sil» var; onayda belge silinir', async (rol) => {
    await ciz(rol);
    expect(rozet('A')).toHaveAttribute('title', "Bu hesabın kartı Mikro'dan silinmiş.");
    await sileBas('A');
    expect(deleteDoc).not.toHaveBeenCalled();
    await silmeyiOnayla();
    expect(deleteDoc).toHaveBeenCalledTimes(1);
    expect(vi.mocked(deleteDoc).mock.calls[0][0]).toMatchObject({ path: 'bankAccounts/A' });
  });

  it('Muhasebe: rozet ve «Gizle» var, «Sil» yok', async () => {
    await ciz('Accounting');
    expect(rozet('A')).not.toBeNull();
    expect(gizleDugmesi('A')).not.toBeNull();
    expect(silDugmesi('A')).toBeNull();
  });

  it('işaretsiz Mikro hesabında rozet ve «Sil» yok', async () => {
    await ciz();
    expect(rozet('B')).toBeNull();
    expect(silDugmesi('B')).toBeNull();
    expect(tabloSatiri('B').querySelector('.action-btn-delete')).toBeNull();
  });

  it('hareketi olan hesap silinmez', async () => {
    banka.veri.bankTransactions = [hareket('A')];
    await ciz();
    await sileBas('A');
    expect(screen.getByText('Bu hesapta banka hareketi var; silinemez. Ekstreyle yüklenen hareketler Banka Hareketleri > Yüklemeler > Geri al ile kaldırılır.')).toBeInTheDocument();
    expect(onayMetni()).toBeNull();
    expect(deleteDoc).not.toHaveBeenCalled();
  });

  it('hareketler yüklenmeden silinmez', async () => {
    banka.bekleyen.add('bankTransactions');
    await ciz();
    await sileBas('A');
    expect(screen.getByText('Hareketler yükleniyor, birazdan deneyin.')).toBeInTheDocument();
    expect(onayMetni()).toBeNull();
    expect(deleteDoc).not.toHaveBeenCalled();
  });

  it('bakiyeli hesap silinir; onay bakiyeyi ve açılış bakiyesini hesabın biriminde söyler', async () => {
    banka.veri.bankAccounts = [kalkan('A', { currency: 'USD', balance: 500, openingBalance: -7 })];
    await ciz();
    await sileBas('A');
    expect(onayMetni()?.textContent).toContain('Bakiye: $500.00');
    expect(onayMetni()?.textContent).toContain('Açılış bakiyesi: -$7.00');
    await silmeyiOnayla();
    expect(deleteDoc).toHaveBeenCalledTimes(1);
  });

  it('sıfır ve bilinmeyen bakiye onayda yazılmaz', async () => {
    banka.veri.bankAccounts = [kalkan('A', { balance: 0 })];
    await ciz();
    await sileBas('A');
    expect(onayMetni()?.textContent).not.toMatch(/akiye/);
  });

  it.each([
    ['hareket gelirse', 'bankTransactions', [hareket('A')]],
    ['işaret kalkarsa', 'bankAccounts', [hesap('A', { mikrodaYok: false })]],
    ['hesap listeden düşerse', 'bankAccounts', [hesap('B')]],
  ] as [string, string, Satir[]][])('onay açıkken %s silinmez', async (_ad, koleksiyon, satirlar) => {
    await ciz();
    await sileBas('A');
    await yayinla(koleksiyon, satirlar);
    await silmeyiOnayla();
    expect(deleteDoc).not.toHaveBeenCalled();
  });

  it('gizli hesap «Geri getir»den sonra silinebilir: gizli listede «Sil» yok', async () => {
    banka.veri.bankAccounts = [kalkan('G', { gizli: true })];
    await ciz();
    fireEvent.click(screen.getByRole('button', { name: 'Göster' }));
    expect(screen.queryByTitle('Sil')).toBeNull();
    await yayinla('bankAccounts', [kalkan('G', { gizli: false })]);
    expect(silDugmesi('G')).not.toBeNull();
  });

  it('işaret taşıyan ELLE hesapta yalnız kendi «Sil» düğmesi var', async () => {
    banka.veri.bankAccounts = [kalkan('E', { source: 'manual' }), kalkan('A')];
    await ciz();
    expect(rozet('E')).toBeNull();
    expect(tabloSatiri('E').querySelectorAll('.action-btn-delete')).toHaveLength(1);
    expect(silDugmesi('E')).toBeNull();
    expect(silDugmesi('A')).not.toBeNull();
  });

  it('elle hesap bugünkü gibi: rozet yok, hareketi olsa da onayla silinir (Muhasebe de «Sil» görür)', async () => {
    banka.veri = { bankAccounts: [kalkan('M', { source: undefined, balance: 5 })], bankTransactions: [hareket('M')] };
    await ciz('Accounting');
    expect(rozet('M')).toBeNull();
    fireEvent.click(tabloSatiri('M').querySelector('.action-btn-delete') as HTMLElement);
    await bosalt();
    expect(onayMetni()?.textContent).toBe(ac('tr').confirmDeleteAccount);
    await silmeyiOnayla();
    expect(deleteDoc).toHaveBeenCalledTimes(1);
  });
});

describe('gece banka aktarımı `gizli` alanına dokunmaz (kaynak çiti)', () => {
  it('banka `postProcess` gövdesinde `gizli` yok ve yazım `merge: true`', () => {
    const kaynak = readFileSync(join(process.cwd(), 'src/server/routes/mikro/sqlImport.ts'), 'utf8');
    const govde = kaynak.slice(kaynak.indexOf("route: '/api/mikro/import/banka'"), kaynak.indexOf("route: '/api/mikro/import/kasa'"));
    expect(govde).toContain("collection('bankAccounts').doc(belgeId)");
    expect(govde).toContain('{ merge: true }');
    expect(govde).not.toMatch(/gizli/);
  });
});
