/**
 * LegalModule.onay.test.tsx — Hukuk onayları (şartname `.wf/SARTNAME-onay-c1-cekirdek.md` § 1.5 HK1–HK3).
 *
 * GERÇEK `LegalModule` / `HukukPage` ve gerçek istemci (`services/onayIstemcisi`); sahte olan yalnız `authFetch`, veri katmanı ve
 * dosya deposu. Veriler uydurmadır.
 */
import { createElement, type MouseEventHandler, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import LegalModule from './LegalModule';
import HukukPage from '../pages/HukukPage';
import { addDoc, updateDoc, onSnapshot } from '../lib/dbClient';
import { sifirla } from '../hooks/useArkaPlanIsi.testDuzenegi';

const h = vi.hoisted(() => ({ authFetch: vi.fn() }));
vi.mock('../services/authFetch', () => ({ authFetch: (...a: unknown[]) => h.authFetch(...a) }));
vi.mock('../lib/dbClient', async () => {
  const sahte = (await import('../hooks/useArkaPlanIsi.testDuzenegi')).dbClientSahtesi;
  return {
    ...sahte,
    onSnapshot: vi.fn(sahte.onSnapshot),
    addDoc: vi.fn(), updateDoc: vi.fn(), deleteDoc: vi.fn(), serverTimestamp: vi.fn(() => 's'),
  };
});
vi.mock('firebase/storage', async importOriginal => ({
  ...await importOriginal<typeof import('firebase/storage')>(),
  ref: vi.fn(() => ({})),
  uploadBytes: vi.fn(async () => ({})),
  getDownloadURL: vi.fn(async () => 'https://firebasestorage.googleapis.com/v0/b/deneme/o/ek.pdf'),
}));
vi.mock('motion/react', () => ({
  motion: {
    div: ({ children, className, onClick }: { children?: ReactNode; className?: string; onClick?: MouseEventHandler }) =>
      createElement('div', { className, onClick }, children),
  },
  AnimatePresence: ({ children }: { children?: ReactNode }) => children,
}));

type Kayit = Record<string, unknown> & { id: string };
const kayit = (id: string, ek: Record<string, unknown> = {}): Kayit => ({
  id, type: 'legal', title: `Talep ${id}`, description: '', status: 'pending', priority: 'medium', category: 'Belge', urgency: 'Orta',
  requestedByUid: 'u-deneme', requestedBy: 'Deneme Kişi', requestedByRole: 'Sales', createdAt: '2026-03-01T10:00:00.000Z', ...ek,
});
const yanit = (kod: number, govde: unknown) => ({ status: kod, ok: kod >= 200 && kod < 300, json: async () => govde });
const liste = (...talepler: Kayit[]) => yanit(200, { success: true, talepler });

let listeYaniti: () => unknown;
let talepYaniti: () => unknown;
let kararYaniti: () => unknown;
const cagrilar = (son: string) => h.authFetch.mock.calls.filter(c => String(c[0]).endsWith(son));
const govdeler = (son: string) => cagrilar(son).map(c => JSON.parse((c[1] as { body: string }).body) as Record<string, unknown>);
const listeSayisi = () => cagrilar('/talepler').length;

beforeEach(() => {
  sifirla();
  vi.mocked(addDoc).mockClear(); vi.mocked(updateDoc).mockClear(); vi.mocked(onSnapshot).mockClear();
  h.authFetch.mockReset();
  listeYaniti = () => liste();
  talepYaniti = () => yanit(200, { success: true, id: 'yeni' });
  kararYaniti = () => yanit(200, { success: true, status: 'approved' });
  h.authFetch.mockImplementation(async (adres: string) =>
    (adres.endsWith('/karar') ? kararYaniti() : adres.endsWith('/talepler') ? listeYaniti() : talepYaniti()));
});
afterEach(cleanup);

const bekle = () => act(async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); });
const sekmeDugmesi = () => screen.getByRole('button', { name: /^Onaylar/ });
const ciz = async (rol: string | null = 'Admin') => {
  render(<LegalModule currentLanguage="tr" isAuthenticated userRole={rol} />);
  await bekle();
  fireEvent.click(sekmeDugmesi());
};
const tikla = async (ad: string | RegExp) => { await act(async () => { fireEvent.click(screen.getByRole('button', { name: ad })); }); await bekle(); };
const dugme = (ad: string | RegExp) => screen.queryByRole('button', { name: ad });
const kpi = (etiket: string) => screen.getAllByText(etiket).find(e => e.tagName === 'P' && e.className.includes('uppercase'))
  ?.closest('.apple-card')?.querySelector('p.text-3xl')?.textContent;
const basliklar = () => screen.queryAllByText(/^Talep [a-z]$/).map(e => e.textContent);
const BOS = 'Onay talebi bulunamadı';

const formuAc = () => tikla('Yeni Talep');
const baslik = () => screen.getByPlaceholderText('Talep başlığı...') as HTMLInputElement;
const aciklama = () => screen.getByPlaceholderText('Detay açıklaması...') as HTMLTextAreaElement;
const gonder = () => tikla('Talep Gönder');

describe('HK1 — talep', () => {
  it('«Talep Eden» yok; yalnız başlıkla gönderilir; gövde TAM listedir ve genel yola yazılmaz', async () => {
    await ciz('Sales');
    await formuAc();
    expect(screen.queryByText(/Talep Eden \*/)).toBeNull();
    expect(screen.queryByPlaceholderText('Ad Soyad veya Departman...')).toBeNull();
    expect(baslik().maxLength).toBe(200);
    expect(aciklama().maxLength).toBe(4000);
    fireEvent.change(baslik(), { target: { value: 'Deneme sözleşmesi' } });
    await gonder();
    expect(govdeler('/talep')).toEqual([{ type: 'legal', title: 'Deneme sözleşmesi', description: '', category: 'Belge', urgency: 'Orta' }]);
    expect(screen.getByText('Onay talebi oluşturuldu')).toBeInTheDocument();
    expect(screen.queryByPlaceholderText('Talep başlığı...')).toBeNull();
    expect(listeSayisi()).toBe(2);
    expect(addDoc).not.toHaveBeenCalled();
  });

  it('dosyalı talep: dosya alanları gövdededir, fileName 200 birime kesilir ve emoji bölünmez', async () => {
    await ciz();
    await formuAc();
    fireEvent.change(baslik(), { target: { value: 'Ekli talep' } });
    fireEvent.change(aciklama(), { target: { value: 'Açıklama' } });
    const [kategori, aciliyet] = screen.getAllByRole('combobox');
    fireEvent.change(kategori, { target: { value: 'Uyum' } });
    fireEvent.change(aciliyet, { target: { value: 'Kritik' } });
    const dosya = new File(['deneme'], `${'d'.repeat(199)}😀.pdf`, { type: 'application/pdf' });
    fireEvent.change(document.querySelector('input[type="file"]') as HTMLInputElement, { target: { files: [dosya] } });
    await gonder();
    expect(govdeler('/talep')).toEqual([{
      type: 'legal', title: 'Ekli talep', description: 'Açıklama', category: 'Uyum', urgency: 'Kritik',
      fileUrl: 'https://firebasestorage.googleapis.com/v0/b/deneme/o/ek.pdf', fileName: 'd'.repeat(199), fileSize: 6,
    }]);
  });

  it('istek başarısızsa sunucu iletisi gösterilir, form ve yazılanlar kalır, liste yeniden alınır', async () => {
    talepYaniti = () => yanit(400, { success: false, error: 'Deneme reddi' });
    await ciz();
    await formuAc();
    fireEvent.change(baslik(), { target: { value: 'Kalan başlık' } });
    await gonder();
    expect(screen.getByText('Deneme reddi')).toBeInTheDocument();
    expect(baslik().value).toBe('Kalan başlık');
    expect(screen.queryByText('Onay talebi oluşturuldu')).toBeNull();
    expect(listeSayisi()).toBe(2);
  });
});

describe('HK2 — liste', () => {
  it('yalnız `legal` kayıtlar; `approvalRequests` dinlenmez', async () => {
    listeYaniti = () => liste(kayit('a'), kayit('b', { type: 'purchase_order' }), kayit('c', { type: 'other' }));
    await ciz();
    expect(basliklar()).toEqual(['Talep a']);
    expect(screen.getByText(/Deneme Kişi/)).toBeInTheDocument();
    // Dinleyiciler zamanlayıcıyla kademeli kurulur; sonuncusu da kurulduktan sonra bakılır.
    await act(() => new Promise<void>(r => setTimeout(r, 800)));
    const dinlenen = vi.mocked(onSnapshot).mock.calls.map(c => (c[0] as unknown as { coll?: string }).coll);
    expect(dinlenen).toContain('dataRequests');
    expect(dinlenen).not.toContain('approvalRequests');
  });

  it('alınamazsa «Talepler alınamadı»; boş liste iletisi, sayaç ve rozet basılmaz', async () => {
    listeYaniti = () => yanit(500, { success: false });
    await ciz();
    expect(screen.getByText('Talepler alınamadı.')).toBeInTheDocument();
    expect(screen.queryByText(BOS)).toBeNull();
    expect(kpi('Bekliyor')).toBe('—');
    expect(sekmeDugmesi().textContent).toBe('Onaylar');
  });

  it('yüklenirken boş liste iletisi basılmaz', async () => {
    listeYaniti = () => new Promise(() => {});
    await ciz();
    expect(screen.getByText('Talepler yükleniyor…')).toBeInTheDocument();
    expect(screen.queryByText(BOS)).toBeNull();
  });

  it('geç gelen eski liste yanıtı yenisinin üstüne yazmaz', async () => {
    let eskiyiCoz: (v: unknown) => void = () => {};
    listeYaniti = () => new Promise(coz => { eskiyiCoz = coz; });
    await ciz();
    listeYaniti = () => liste(kayit('b'));
    await formuAc();
    fireEvent.change(baslik(), { target: { value: 'Yeni talep' } });
    await gonder();
    expect(basliklar()).toEqual(['Talep b']);
    await act(async () => { eskiyiCoz(liste(kayit('a'))); });
    await bekle();
    expect(basliklar()).toEqual(['Talep b']);
  });

  it('boş liste yalnız başarılı yanıttan sonra «bulunamadı» der', async () => {
    await ciz();
    expect(screen.getByText(BOS)).toBeInTheDocument();
  });

  it.each([403, 409])('karar %i: ileti gösterilir ve liste yeniden alınır', async kod => {
    listeYaniti = () => liste(kayit('a'));
    kararYaniti = () => yanit(kod, { success: false, error: `Deneme ${kod}` });
    await ciz();
    listeYaniti = () => liste(kayit('a', { status: 'approved' }));
    await tikla('Onayla');
    expect(screen.getByText(`Deneme ${kod}`)).toBeInTheDocument();
    expect(listeSayisi()).toBe(2);
    expect(dugme('Onayla')).toBeNull();
  });
});

describe('HK3 — durumlar, sayaçlar, karar', () => {
  const dortlu = () => liste(
    kayit('a'), kayit('b', { status: 'in_review' }), kayit('c', { status: 'approved' }), kayit('d', { status: 'rejected' }),
    kayit('e', { status: 'approved' }),
  );

  it('rozet `pending` + `in_review`; KPI ve süzgeçler tek tek durum sayar; etiketler sözlükten', async () => {
    listeYaniti = dortlu;
    await ciz();
    expect(sekmeDugmesi().textContent).toBe('Onaylar2');
    expect([kpi('Bekliyor'), kpi('Onaylandı'), kpi('Reddedildi'), kpi('İncelemede')]).toEqual(['1', '2', '1', '1']);
    expect(screen.queryByText('pending')).toBeNull();
    expect(screen.queryByText('in_review')).toBeNull();
    for (const [cip, beklenen] of [['Bekliyor', ['Talep a']], ['İncelemede', ['Talep b']], ['Onaylandı', ['Talep c', 'Talep e']], ['Reddedildi', ['Talep d']]] as const) {
      await tikla(cip);
      expect(basliklar()).toEqual(beklenen);
    }
    await tikla('Tümü');
    expect(basliklar()).toHaveLength(5);
  });

  it.each(['Sales', 'Accounting', 'HR', null])('%s: karar düğmesi ve not girdisi çizilmez', async rol => {
    listeYaniti = () => liste(kayit('a'));
    await ciz(rol);
    expect(basliklar()).toEqual(['Talep a']);
    for (const ad of ['Onayla', 'Reddet', 'İncele']) expect(dugme(ad)).toBeNull();
    expect(screen.queryByPlaceholderText('Not ekle (opsiyonel)...')).toBeNull();
  });

  it.each(['Admin', 'Manager'])('%s: düğmeler yalnız açık kayıtta; «İncele» yalnız `pending`', async rol => {
    listeYaniti = dortlu;
    await ciz(rol);
    expect(screen.getAllByRole('button', { name: 'Onayla' })).toHaveLength(2);
    expect(screen.getAllByRole('button', { name: 'Reddet' })).toHaveLength(2);
    expect(screen.getAllByRole('button', { name: 'İncele' })).toHaveLength(1);
  });

  it.each([
    ['Onayla', 'approved', 'Talep onaylandı'],
    ['Reddet', 'rejected', 'Talep reddedildi'],
    ['İncele', 'in_review', 'İncelemeye alındı'],
  ])('«%s» karar ucunu `%s` ile çağırır; not `not` alanındadır', async (ad, karar, ileti) => {
    listeYaniti = () => liste(kayit('a'));
    kararYaniti = () => yanit(200, { success: true, status: karar });
    await ciz();
    expect((screen.getByPlaceholderText('Not ekle (opsiyonel)...') as HTMLInputElement).maxLength).toBe(2000);   // sunucu şemasının not sınırı
    fireEvent.change(screen.getByPlaceholderText('Not ekle (opsiyonel)...'), { target: { value: 'Deneme notu' } });
    await tikla(ad);
    expect(cagrilar('/karar').map(c => c[0])).toEqual(['/api/onay/a/karar']);
    expect(govdeler('/karar')).toEqual([{ karar, not: 'Deneme notu' }]);
    expect(screen.getByText(ileti)).toBeInTheDocument();
    expect(listeSayisi()).toBe(2);
    expect((screen.getByPlaceholderText('Not ekle (opsiyonel)...') as HTMLInputElement).value).toBe('');
    expect(updateDoc).not.toHaveBeenCalled();
  });

  it('karar uçuştayken aynı kayda ikinci tıklama ikinci istek göndermez', async () => {
    listeYaniti = () => liste(kayit('a'));
    let coz: (v: unknown) => void = () => {};
    kararYaniti = () => new Promise(r => { coz = r; });
    await ciz();
    await tikla('Onayla');
    await tikla('Onayla');
    expect(cagrilar('/karar')).toHaveLength(1);
    await act(async () => { coz(yanit(200, { success: true, status: 'approved' })); });
    await bekle();
    expect(screen.getByText('Talep onaylandı')).toBeInTheDocument();
  });

  it('kayıttaki not ve karar veren salt okunur gösterilir; nota dokunmadan onayda gövdede `not` yok', async () => {
    listeYaniti = () => liste(kayit('a', { status: 'in_review', managerNote: 'İnceleme notu', approvedBy: undefined }));
    await ciz();
    expect(screen.getByText('İnceleme notu')).toBeInTheDocument();
    await tikla('Onayla');
    expect(govdeler('/karar')).toEqual([{ karar: 'approved' }]);
  });
});

describe('HK3 — rol `HukukPage` üzerinden gelir', () => {
  const sayfa = async (rol: string) => {
    listeYaniti = () => liste(kayit('a'));
    render(<HukukPage currentLanguage="tr" userRole={rol} user={{ uid: 'u-deneme' }} canAccess={() => true} hasFullAccess={() => true}
      p597Contracts={[]} p598AlertDays={30} setP598AlertDays={() => {}} />);
    await bekle();
    fireEvent.click(sekmeDugmesi());
  };
  it('Müdür düğmeleri görür', async () => { await sayfa('Manager'); expect(dugme('Onayla')).not.toBeNull(); });
  it('Satış görmez', async () => { await sayfa('Sales'); expect(basliklar()).toEqual(['Talep a']); expect(dugme('Onayla')).toBeNull(); });
});
