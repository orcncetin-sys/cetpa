/**
 * ApprovalQueue.test.tsx — Onay Yönetimi ekranı (şartname `.wf/SARTNAME-onay-c1-cekirdek.md` § 1.4 EK1–EK7).
 *
 * İstemci (`services/onayIstemcisi`) GERÇEKTİR: sahte olan yalnız `authFetch` ve canlı dinleyici (`onSnapshot`); sorgu
 * koşulları gerçek `applyConstraints` ile uygulanır. Veriler uydurmadır.
 */
import { createElement, StrictMode, type MouseEventHandler, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import type { Query, QuerySnapshot } from '../lib/dbClient';
import * as ekran from './ApprovalQueue';

const h = vi.hoisted(() => ({
  authFetch: vi.fn(),
  dinleyiciler: [] as { q: unknown; cb: (s: unknown) => void }[],
}));
vi.mock('../services/authFetch', () => ({ authFetch: (...a: unknown[]) => h.authFetch(...a) }));
vi.mock('../lib/dbClient', async importOriginal => ({
  ...await importOriginal<typeof import('../lib/dbClient')>(),
  onSnapshot: (q: unknown, cb: (s: unknown) => void) => {
    const kayit = { q, cb };
    h.dinleyiciler.push(kayit);
    return () => { h.dinleyiciler.splice(h.dinleyiciler.indexOf(kayit), 1); };
  },
}));
vi.mock('motion/react', () => ({
  motion: {
    div: ({ children, className, onClick }: { children?: ReactNode; className?: string; onClick?: MouseEventHandler }) =>
      createElement('div', { className, onClick }, children),
  },
  AnimatePresence: ({ children }: { children?: ReactNode }) => children,
}));

const { applyConstraints } = await vi.importActual<typeof import('../lib/dbClient')>('../lib/dbClient');
const ApprovalQueue = ekran.default;

type Kayit = Record<string, unknown> & { id: string };
const kayit = (id: string, ek: Record<string, unknown> = {}): Kayit => ({
  id, type: 'other', title: `Talep ${id}`, description: 'Deneme açıklaması', status: 'pending', priority: 'medium',
  requestedByUid: 'u-deneme', requestedBy: 'Deneme Kişi', requestedByRole: 'Sales', createdAt: '2026-03-01T10:00:00.000Z', ...ek,
});

const yanit = (kod: number, govde: unknown) => ({ status: kod, ok: kod >= 200 && kod < 300, json: async () => govde });
const liste = (...talepler: Kayit[]) => yanit(200, { success: true, talepler });

let listeYaniti: () => unknown;
let kararYaniti: () => unknown;
const listeCagrisi = () => h.authFetch.mock.calls.filter(c => c[0] === '/api/onay/talepler').length;
const kararGovdeleri = () => h.authFetch.mock.calls
  .filter(c => String(c[0]).endsWith('/karar'))
  .map(c => ({ adres: c[0] as string, govde: JSON.parse((c[1] as { body: string }).body) as unknown }));

/** Açık dinleyicilere veri dağıtır (sorgu koşulları gerçek işlevle). */
const yayinla = (...kayitlar: Kayit[]) => act(() => {
  for (const d of h.dinleyiciler) {
    const q = d.q as Query;
    const docs = applyConstraints(kayitlar.map(({ id, ...data }) => ({ id, data })), q.constraints);
    d.cb({ size: docs.length, docs: docs.map(x => ({ id: x.id, data: () => x.data })) } as unknown as QuerySnapshot);
  }
});

const ciz = async (rol: string, dil: 'tr' | 'en' = 'tr') => {
  const r = render(<ApprovalQueue currentLanguage={dil} isAuthenticated userRole={rol} userEmail="deneme@ornek.test" />);
  await act(async () => {});
  return r;
};
const dugme = (ad: string | RegExp) => screen.queryByRole('button', { name: ad });
const tikla = async (ad: string | RegExp) => { await act(async () => { fireEvent.click(screen.getByRole('button', { name: ad })); }); };
const ac = (baslik: string) => fireEvent.click(screen.getByText(baslik));
const notAlani = () => screen.getByPlaceholderText('Onay veya ret gerekçesi…') as HTMLTextAreaElement;

beforeEach(() => {
  h.dinleyiciler.length = 0;
  h.authFetch.mockReset();
  listeYaniti = () => liste();
  kararYaniti = () => yanit(200, { success: true, status: 'approved' });
  h.authFetch.mockImplementation(async (adres: string) => (adres.endsWith('/karar') ? kararYaniti() : listeYaniti()));
});
afterEach(cleanup);

describe('EK1 — veri yolları', () => {
  it('Yönetici olmayan rolde liste yalnız SU3 ucundan gelir, dinleyici açılmaz, istemci süzgeci yoktur', async () => {
    listeYaniti = () => liste(kayit('a', { requestedBy: 'Başka Ad' }));
    await ciz('Sales');
    expect(screen.getByText('Talep a')).toBeInTheDocument();
    expect(h.dinleyiciler).toHaveLength(0);
  });

  it('yükleniyorken boş liste iletisi basılmaz', async () => {
    listeYaniti = () => new Promise(() => {});
    await ciz('Sales');
    expect(screen.getByText('Talepler yükleniyor…')).toBeInTheDocument();
    expect(screen.queryByText('Talep bulunamadı.')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Bekleyen/ })).toHaveTextContent('—');
  });

  it('SU3 alınamazsa «Talepler alınamadı»; boş liste iletisi basılmaz', async () => {
    listeYaniti = () => yanit(500, { success: false, error: 'x' });
    await ciz('Sales');
    expect(screen.getByText('Talepler alınamadı.')).toBeInTheDocument();
    expect(screen.queryByText('Talep bulunamadı.')).not.toBeInTheDocument();
  });

  it('başarılı boş listede boş liste iletisi basılır', async () => {
    await ciz('Sales');
    expect(screen.getByText('Talep bulunamadı.')).toBeInTheDocument();
  });

  it.each(['Admin', 'Manager'])('%s: SU3 hata verip dinleyici veri getirince hata kalkar; veri createdAt azalan sıralanır', async rol => {
    listeYaniti = () => yanit(500, {});
    await ciz(rol);
    expect(screen.getByText('Talepler alınamadı.')).toBeInTheDocument();
    yayinla(kayit('eski', { createdAt: '2026-01-01T00:00:00.000Z' }), kayit('yeni', { createdAt: '2026-02-01T00:00:00.000Z' }));
    expect(screen.queryByText('Talepler alınamadı.')).not.toBeInTheDocument();
    expect(screen.getAllByText(/^Talep (eski|yeni)$/).map(e => e.textContent)).toEqual(['Talep yeni', 'Talep eski']);
    yayinla(kayit('yeni'), kayit('sonraki'));
    expect(screen.getByText('Talep sonraki')).toBeInTheDocument();
    expect(screen.queryByText('Talep eski')).not.toBeInTheDocument();
  });

  it.each([
    ['başarılı', () => liste(kayit('su3'))],
    ['hatalı', () => yanit(500, {})],
  ])('geç gelen %s SU3 yanıtı dinleyici verisinin üstüne yazmaz', async (_ad, gec) => {
    let coz: (v: unknown) => void = () => {};
    listeYaniti = () => new Promise(r => { coz = r; });
    await ciz('Manager');
    yayinla(kayit('canli'));
    await act(async () => { coz(gec()); });
    expect(screen.getByText('Talep canli')).toBeInTheDocument();
    expect(screen.queryByText('Talep su3')).not.toBeInTheDocument();
    expect(screen.queryByText('Talepler alınamadı.')).not.toBeInTheDocument();
  });

  it('dinleyici veri vermeden önce SU3 listesi çizilir', async () => {
    listeYaniti = () => liste(kayit('su3'));
    await ciz('Manager');
    expect(screen.getByText('Talep su3')).toBeInTheDocument();
    expect(h.dinleyiciler).toHaveLength(1);
  });
});

describe('EK2 — karar', () => {
  beforeEach(() => { listeYaniti = () => liste(kayit('t1')); });

  it('onay SU2 ile gider; pencere kapanır, liste yeniden alınır', async () => {
    await ciz('Manager');
    ac('Talep t1');
    await tikla('Onayla');
    expect(kararGovdeleri()).toEqual([{ adres: '/api/onay/t1/karar', govde: { karar: 'approved' } }]);
    expect(screen.getByText('✓ Talep onaylandı.')).toBeInTheDocument();
    expect(dugme('Onayla')).not.toBeInTheDocument();
    expect(listeCagrisi()).toBe(2);
  });

  it('ret, yazılan notla gider', async () => {
    kararYaniti = () => yanit(200, { success: true, status: 'rejected' });
    await ciz('Admin');
    ac('Talep t1');
    fireEvent.change(notAlani(), { target: { value: 'Gerekçe' } });
    await tikla('Reddet');
    expect(kararGovdeleri()).toEqual([{ adres: '/api/onay/t1/karar', govde: { karar: 'rejected', not: 'Gerekçe' } }]);
    expect(screen.getByText('✗ Talep reddedildi.')).toBeInTheDocument();
    ac('Talep t1');
    expect(notAlani().value).toBe('');
  });

  it('notlu «incelemede» kaydı: not alanı BOŞ başlar, mevcut not salt okunur; notsuz onayda gövdede `not` yok', async () => {
    listeYaniti = () => liste(kayit('t2', { status: 'in_review', managerNote: 'İnceleme notu' }));
    await ciz('Manager');
    ac('Talep t2');
    expect(notAlani().value).toBe('');
    expect(notAlani().maxLength).toBe(2000);                       // sunucu şemasının not sınırı
    expect(screen.getByText('İnceleme notu').tagName).toBe('P');
    expect(dugme('İncelemeye al')).not.toBeInTheDocument();
    await tikla('Onayla');
    expect(kararGovdeleri()).toEqual([{ adres: '/api/onay/t2/karar', govde: { karar: 'approved' } }]);
  });

  it('«İncelemeye al» yalnız bekleyen kayıtta; `in_review` gönderir', async () => {
    kararYaniti = () => yanit(200, { success: true, status: 'in_review' });
    await ciz('Manager');
    ac('Talep t1');
    await tikla('İncelemeye al');
    expect(kararGovdeleri()).toEqual([{ adres: '/api/onay/t1/karar', govde: { karar: 'in_review' } }]);
    expect(screen.getByText('✓ Talep incelemeye alındı.')).toBeInTheDocument();
    expect(dugme('Onayla')).not.toBeInTheDocument();
  });

  it.each([
    [403, 'Kendi talebinizi onaylayamazsınız.'],
    [409, 'Talep bu sırada değişti. Listeyi yenileyin.'],
  ])('%i: sunucunun iletisi bildirilir, pencere kapanır, liste yenilenir', async (kod, ileti) => {
    kararYaniti = () => yanit(kod, { success: false, error: ileti });
    await ciz('Manager');
    ac('Talep t1');
    fireEvent.change(notAlani(), { target: { value: 'Not' } });
    await tikla('Onayla');
    expect(screen.getByText(ileti)).toBeInTheDocument();
    expect(dugme('Onayla')).not.toBeInTheDocument();
    expect(listeCagrisi()).toBe(2);
  });

  it('başka hatada pencere ve yazılan not KALIR', async () => {
    kararYaniti = () => yanit(500, { success: false, error: 'Karar kaydedilemedi.' });
    await ciz('Manager');
    ac('Talep t1');
    fireEvent.change(notAlani(), { target: { value: 'Not' } });
    await tikla('Onayla');
    expect(screen.getByText('Karar kaydedilemedi.')).toBeInTheDocument();
    expect(notAlani().value).toBe('Not');
    expect(dugme('Onayla')).toBeEnabled();
  });

  it('karar uçuştayken üç düğme de pasif', async () => {
    kararYaniti = () => new Promise(() => {});
    await ciz('Manager');
    ac('Talep t1');
    await tikla('Onayla');
    for (const ad of ['Onayla', 'Reddet', 'İncelemeye al']) expect(dugme(ad)).toBeDisabled();
  });

  it.each(['Sales', 'Accounting', 'HR'])('%s rolünde karar düğmesi yok', async rol => {
    await ciz(rol);
    ac('Talep t1');
    for (const ad of ['Onayla', 'Reddet', 'İncelemeye al']) expect(dugme(ad)).not.toBeInTheDocument();
    expect(screen.getByText('Talebiniz yönetici onayı bekliyor.')).toBeInTheDocument();
  });

  it.each(['approved', 'rejected', 'Bekliyor'])('%s durumundaki kayıtta karar düğmesi yok', async status => {
    listeYaniti = () => liste(kayit('s', { status }));
    await ciz('Admin');
    await tikla('Tümü');
    ac('Talep s');
    for (const ad of ['Onayla', 'Reddet', 'İncelemeye al']) expect(dugme(ad)).not.toBeInTheDocument();
  });
});

describe('EK3 — durum kümesi', () => {
  beforeEach(() => {
    listeYaniti = () => liste(
      kayit('bekleyen'), kayit('inceleme', { status: 'in_review' }), kayit('onayli', { status: 'approved' }),
      kayit('tanimsiz', { status: 'askida' }),
    );
  });

  it('«Bekleyen» KPI ve süzgeci bekleyen + incelemede sayar; «İncelemede» çipi yalnız incelemedekini', async () => {
    await ciz('Manager');
    expect(screen.getByRole('button', { name: /Bekleyen/ })).toHaveTextContent('2');
    expect(screen.getByText('Talep bekleyen')).toBeInTheDocument();
    expect(screen.getByText('Talep inceleme')).toBeInTheDocument();
    expect(screen.queryByText('Talep onayli')).not.toBeInTheDocument();
    expect(screen.queryByText('Talep tanimsiz')).not.toBeInTheDocument();
    await tikla('İncelemede');
    expect(screen.getByText('Talep inceleme')).toBeInTheDocument();
    expect(screen.queryByText('Talep bekleyen')).not.toBeInTheDocument();
  });

  it('bilinmeyen durum ham ve gri basılır; «incelemede» ayrı renkte', async () => {
    await ciz('Manager');
    await tikla('Tümü');
    expect(screen.getByText('askida')).toHaveClass('bg-gray-100');
    expect(screen.getAllByText('Bekliyor').filter(e => e.tagName === 'SPAN')).toHaveLength(1);
    expect(screen.getAllByText('İncelemede').find(e => e.tagName === 'SPAN')).toHaveClass('bg-blue-100');
  });

  it('talep edenin bekleme kutusu incelemedeki kayıtta da çizilir', async () => {
    await ciz('Sales');
    ac('Talep inceleme');
    expect(screen.getByText('Talebiniz yönetici onayı bekliyor.')).toBeInTheDocument();
  });

  it('İngilizce etiketler ortak sözlükten', async () => {
    await ciz('Manager', 'en');
    expect(dugme('Under Review')).toBeInTheDocument();
    expect(dugme('Pending')).toBeInTheDocument();
  });
});

describe('EK4 — ayrıntı', () => {
  it('Hukuk kaydı: talep eden, tür, rol, karar tarihi, kategori, aciliyet ve dosya bağlantısı', async () => {
    listeYaniti = () => liste(kayit('h', {
      type: 'legal', status: 'approved', category: 'Sözleşme', urgency: 'Kritik', resolvedAt: '2026-03-05T12:00:00.000Z',
      fileUrl: 'https://firebasestorage.googleapis.com/deneme.pdf', fileName: 'deneme.pdf',
    }));
    await ciz('Manager');
    expect(dugme('Hukuk')).toBeInTheDocument();
    await tikla('Tümü');
    ac('Talep h');
    const deger = (etiket: string) => screen.getByText(etiket, { selector: 'dt' }).nextElementSibling?.textContent;
    expect(deger('Tür')).toBe('Hukuk');
    expect(deger('Talep Eden')).toBe('Deneme Kişi');
    expect(deger('Rol')).toBe('Sales');
    expect(deger('Karar Tarihi')).toBe('05.03.2026');
    expect(deger('Kategori')).toBe('Sözleşme');
    expect(deger('Aciliyet')).toBe('Kritik');
    const bag = screen.getByRole('link', { name: 'deneme.pdf' });
    expect(bag).toHaveAttribute('href', 'https://firebasestorage.googleapis.com/deneme.pdf');
    expect(bag).toHaveAttribute('target', '_blank');
    expect(bag).toHaveAttribute('rel', 'noopener noreferrer');
  });

  it('Hukuk dışı ve sonuçlanmamış kayıtta Hukuk alanı, bağlantı ve karar tarihi yok', async () => {
    listeYaniti = () => liste(kayit('o'));
    await ciz('Manager');
    ac('Talep o');
    for (const etiket of ['Kategori', 'Aciliyet', 'Karar Tarihi']) expect(screen.queryByText(etiket)).not.toBeInTheDocument();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });

  it('önceliği olmayan kayıtta boş hap çizilmez', async () => {
    listeYaniti = () => liste(kayit('p', { priority: undefined }));
    const { container } = await ciz('Manager');
    expect([...container.querySelectorAll('span.rounded-full')].filter(e => e.textContent === '')).toEqual([]);
  });
});

describe('EK5 — Türkçe duyarlı arama', () => {
  it.each([
    ['istanbul', 'İSTANBUL deposu'],
    ['ışık', 'IŞIK alımı'],
    ['IŞIK', 'ışık alımı'],
  ])('«%s» araması «%s» kaydını bulur', async (aranan, baslik) => {
    listeYaniti = () => liste(kayit('a', { title: baslik }), kayit('b', { title: 'Başka' }));
    await ciz('Manager');
    fireEvent.change(screen.getByPlaceholderText('Talep veya kullanıcı ara…'), { target: { value: aranan } });
    expect(screen.getByText(baslik)).toBeInTheDocument();
    expect(screen.queryByText('Başka')).not.toBeInTheDocument();
  });

  it('talep eden adıyla bulur', async () => {
    listeYaniti = () => liste(kayit('a', { requestedBy: 'IŞIK Deneme' }), kayit('b'));
    await ciz('Manager');
    fireEvent.change(screen.getByPlaceholderText('Talep veya kullanıcı ara…'), { target: { value: 'ışık' } });
    expect(screen.getByText('Talep a')).toBeInTheDocument();
    expect(screen.queryByText('Talep b')).not.toBeInTheDocument();
  });
});

describe('süzgeç şeridi', () => {
  it('çip kümeleri sarar; tür çipleri kendi satırındadır (yatay kaydırma ve kırpma yok)', async () => {
    await ciz('Admin');
    const turler = screen.getByTestId('onay-tur-cipleri');
    const durumlar = screen.getByRole('button', { name: 'Reddedildi' }).parentElement as HTMLElement;
    const arama = screen.getByPlaceholderText('Talep veya kullanıcı ara…').parentElement as HTMLElement;
    for (const kume of [turler, durumlar]) {
      expect(kume.className).toContain('flex-wrap');
      expect(kume.className).not.toContain('overflow-x-auto');
    }
    expect(turler.className).toContain('sm:basis-full');
    for (const sinif of ['sm:flex-row', 'sm:flex-wrap']) expect(turler.parentElement?.className).toContain(sinif);
    for (const sinif of ['flex-1', 'sm:min-w-[16rem]']) expect(arama.className).toContain(sinif);
  });
});

describe('EK6 — rozet sayacı', () => {
  it.each(['Admin', 'Manager'])('%s: bekleyen + incelemede sayılır', rol => {
    const { result } = renderHook(() => ekran.usePendingApprovalCount(rol));
    yayinla(kayit('1'), kayit('2', { status: 'in_review' }), kayit('3', { status: 'approved' }), kayit('4', { status: 'rejected' }));
    expect(result.current).toBe(2);
  });

  it.each(['Sales', 'Logistics', 'B2B', null])('%s rolünde dinleyici açılmaz', async rol => {
    const { result } = renderHook(() => ekran.usePendingApprovalCount(rol));
    await waitFor(() => expect(result.current).toBe(0));
    expect(h.dinleyiciler).toHaveLength(0);
  });
});

describe('uçuştaki karar ve temizlik', () => {
  it.each([
    ['başarı', 200, { success: true, status: 'approved' }],
    ['409', 409, { success: false, error: 'Talep bu sırada değişti. Listeyi yenileyin.' }],
  ])('uçuştaki kararın yanıtı (%s), sonradan açılan BAŞKA talebin penceresini kapatmaz ve notunu silmez', async (_ad, kod, govde) => {
    listeYaniti = () => liste(kayit('t1'), kayit('t9'));
    let coz: (v: unknown) => void = () => {};
    kararYaniti = () => new Promise(r => { coz = r; });
    await ciz('Manager');
    ac('Talep t1');
    await tikla(/^Onayla$/);
    await tikla('Kapat');
    ac('Talep t9');
    fireEvent.change(notAlani(), { target: { value: 'öbür talebin notu' } });
    await act(async () => { coz(yanit(kod, govde)); });
    expect(notAlani().value).toBe('öbür talebin notu');
  });

  it('ekran kapanınca dinleyici kalmaz', async () => {
    const r = await ciz('Manager');
    expect(h.dinleyiciler).toHaveLength(1);
    r.unmount();
    expect(h.dinleyiciler).toHaveLength(0);
  });

  it('rozet: rol düşünce dinleyici kapanır', () => {
    const { rerender } = renderHook(({ rol }) => ekran.usePendingApprovalCount(rol), { initialProps: { rol: 'Admin' } });
    expect(h.dinleyiciler).toHaveLength(1);
    rerender({ rol: 'Sales' });
    expect(h.dinleyiciler).toHaveLength(0);
  });

  it('başarılı karardan sonra ikinci kaydın düğmeleri etkin', async () => {
    listeYaniti = () => liste(kayit('t1'), kayit('t9'));
    await ciz('Manager');
    ac('Talep t1');
    await tikla(/^Onayla$/);
    ac('Talep t9');
    for (const ad of [/^Onayla$/, /^Reddet$/, 'İncelemeye al']) expect(dugme(ad)).toBeEnabled();
  });

  it('rol düşünce SU3 listesi eski dinleyici verisinin yerine geçer', async () => {
    const r = await ciz('Manager');
    yayinla(kayit('canli'));
    listeYaniti = () => liste(kayit('kendi'));
    r.rerender(<ApprovalQueue currentLanguage="tr" isAuthenticated userRole="Sales" userEmail="deneme@ornek.test" />);
    await act(async () => {});
    expect(screen.getByText('Talep kendi')).toBeInTheDocument();
  });
});

it('EK7: istemciden doğrudan talep yazan yardımcı kalmadı', () => {
  expect(Object.keys(ekran).sort()).toEqual(['default', 'usePendingApprovalCount']);
});

describe('dışarıdan istenen talep (`acilacakTalepId`)', () => {
  const geri = vi.fn();
  beforeEach(() => { geri.mockReset(); listeYaniti = () => liste(kayit('t1'), kayit('t9')); });

  const oge = (id: string | null | undefined, rol = 'Sales', oturum = true) =>
    <ApprovalQueue currentLanguage="tr" isAuthenticated={oturum} userRole={rol} acilacakTalepId={id} onTalepAcildi={() => geri()} />;
  const ekranda = async (id: string | null | undefined, rol = 'Sales') => {
    const r = render(oge(id, rol));
    await act(async () => {});
    return r;
  };
  const yeniden = async (r: ReturnType<typeof render>, ...a: Parameters<typeof oge>) => {
    r.rerender(oge(...a));
    await act(async () => {});
  };
  /** Açık pencerenin başlığı; pencere yoksa `null`. */
  const pencere = () => dugme('Kapat')?.closest('.max-w-lg')?.querySelector('p')?.textContent ?? null;
  /** Her uç çağrısı elle yanıtlanır. */
  const bekletilen = () => {
    const cozuculer: ((v: unknown) => void)[] = [];
    listeYaniti = () => new Promise(r => { cozuculer.push(r); });
    return cozuculer;
  };

  it.each(['Sales', 'Admin'])('%s: kimlik listedeyse pencere açılır, geri çağrı bir kez', async rol => {
    await ekranda('t9', rol);
    expect(pencere()).toBe('Talep t9');
    expect(geri).toHaveBeenCalledTimes(1);
  });

  it('listede yoksa pencere ve hata yok, geri çağrı bir kez', async () => {
    await ekranda('yok');
    expect(pencere()).toBeNull();
    expect(screen.queryByText('Talepler alınamadı.')).not.toBeInTheDocument();
    expect(screen.getByText('Talep t1')).toBeInTheDocument();
    expect(geri).toHaveBeenCalledTimes(1);
  });

  it('yanıt beklenirken ne pencere ne geri çağrı var', async () => {
    const coz = bekletilen();
    await ekranda('t1');
    expect(pencere()).toBeNull();
    expect(geri).not.toHaveBeenCalled();
    await act(async () => { for (const c of coz) c(liste(kayit('t1'))); });
    expect(pencere()).toBe('Talep t1');
    expect(geri).toHaveBeenCalledTimes(1);
  });

  it('yanıt geç gelirse kullanıcının o arada açtığı pencere ve yazdığı not korunur; geri çağrı bir kez', async () => {
    const coz = bekletilen();
    await ekranda('t9', 'Manager');
    yayinla(kayit('t1'), kayit('t9'));
    ac('Talep t1');
    fireEvent.change(screen.getByPlaceholderText('Onay veya ret gerekçesi…'), { target: { value: 'yarım not' } });
    await act(async () => { for (const c of coz) c(liste(kayit('t1'), kayit('t9'))); });
    expect(pencere()).toBe('Talep t1');
    expect(screen.getByPlaceholderText('Onay veya ret gerekçesi…')).toHaveValue('yarım not');
    expect(geri).toHaveBeenCalledTimes(1);
  });

  it('süzgeç dışındaki talep de açılır', async () => {
    listeYaniti = () => liste(kayit('onayli', { status: 'approved' }));
    await ekranda('onayli');
    expect(pencere()).toBe('Talep onayli');
  });

  it('prop sabitken dinleyici yayınları pencereyi yeniden açmaz, geri çağrı bir kez', async () => {
    await ekranda('t1', 'Manager');
    await tikla('Kapat');
    yayinla(kayit('t1'), kayit('t9'));
    yayinla(kayit('t1'));
    expect(pencere()).toBeNull();
    expect(geri).toHaveBeenCalledTimes(1);
  });

  it('tüketilen kimlik, oturum bayrağı gidip gelse de yeniden işlenmez', async () => {
    const r = await ekranda('t1');
    await tikla('Kapat');
    await yeniden(r, 't1', 'Sales', false);
    await yeniden(r, 't1');
    expect(pencere()).toBeNull();
    expect(geri).toHaveBeenCalledTimes(1);
  });

  it('prop `null` olup aynı kimlik yeniden gelince pencere yeniden açılır', async () => {
    const r = await ekranda('t1');
    await tikla('Kapat');
    await yeniden(r, null);
    await yeniden(r, 't1');
    expect(pencere()).toBe('Talep t1');
    expect(geri).toHaveBeenCalledTimes(2);
  });

  it('canlı dinleyicisi olmayan rolde açık ekrana prop gelince uç yeniden çağrılır, pencere ve liste GÜNCEL durumla', async () => {
    const r = await ekranda(null);
    expect(listeCagrisi()).toBe(1);
    listeYaniti = () => liste(kayit('t1', { status: 'approved', title: 'Güncel başlık' }));
    await yeniden(r, 't1');
    expect(listeCagrisi()).toBe(2);
    expect(pencere()).toBe('Güncel başlık');
    expect(screen.queryByText('Talep t9')).not.toBeInTheDocument();
  });

  it('liste alınamazsa geri çağrı bir kez; eldeki eski listeden pencere açılmaz', async () => {
    const r = await ekranda(null);
    listeYaniti = () => yanit(500, {});
    await yeniden(r, 't1');
    expect(pencere()).toBeNull();
    expect(geri).toHaveBeenCalledTimes(1);
    expect(screen.getByText('Talepler alınamadı.')).toBeInTheDocument();
  });

  it('eski kimliğin geç yanıtı yok sayılır: yeni istek tüketilmez', async () => {
    const r = await ekranda(null);
    const coz = bekletilen();
    await yeniden(r, 't1');
    await yeniden(r, 't9');
    expect(coz).toHaveLength(2);
    await act(async () => { coz[0](liste(kayit('t1'), kayit('t9'))); });
    expect(geri).not.toHaveBeenCalled();
    expect(pencere()).toBeNull();
    await act(async () => { coz[1](liste(kayit('t1'), kayit('t9'))); });
    expect(geri).toHaveBeenCalledTimes(1);
    expect(pencere()).toBe('Talep t9');
  });

  it('ekran sökülünce gelen yanıt geri çağrı yapmaz', async () => {
    const coz = bekletilen();
    const r = await ekranda('t1');
    r.unmount();
    await act(async () => { for (const c of coz) c(liste(kayit('t1'))); });
    expect(geri).not.toHaveBeenCalled();
  });

  it('StrictMode altında pencere açılır, geri çağrı bir kez', async () => {
    render(<StrictMode>{oge('t1')}</StrictMode>);
    await act(async () => {});
    expect(pencere()).toBe('Talep t1');
    expect(geri).toHaveBeenCalledTimes(1);
  });

  it('prop yokken uç bir kez çağrılır, pencere açılmaz', async () => {
    await ekranda(undefined);
    expect(listeCagrisi()).toBe(1);
    expect(pencere()).toBeNull();
    expect(geri).not.toHaveBeenCalled();
  });
});
