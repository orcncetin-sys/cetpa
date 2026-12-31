/**
 * AccountingModule.kdv.test.tsx: GERÇEK modülde KDV sekmesi (şartname menü grup 4, KG3 / KG4 / KG5 / KG7): pencerenin toplamı,
 * satırdan Fatura Detayı, ay ay tablo ile üç kartın eşitliği, beyanname notları, Müdür görünümü ve «yazıldı ama bağlanmadı» çiti.
 * Sahte olan yalnız veri istemcisi ve ağ. Veri uydurmadır.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import AccountingModule from './AccountingModule';
import { authFetch } from '../services/authFetch';
import { koleksiyonAyarla, sifirla } from '../hooks/useArkaPlanIsi.testDuzenegi';
import { kayit, basilanMetin, raporPdfKaydiKur, ornekLogoTaklidi } from '../test/raporPdfKaydi';

vi.mock('../lib/dbClient', async () => ({
  ...(await import('../hooks/useArkaPlanIsi.testDuzenegi')).dbClientSahtesi,
  addDoc: vi.fn(() => Promise.resolve({ id: 'yeni' })),
  updateDoc: vi.fn(() => Promise.resolve()),
  deleteDoc: vi.fn(() => Promise.resolve()),
  getDocs: vi.fn(() => Promise.resolve({ docs: [] })),
  serverTimestamp: vi.fn(() => 'şimdi'),
}));
vi.mock('../services/authFetch', () => ({ authFetch: vi.fn() }));

const YIL = new Date().getFullYear();
const gun = (ay: number) => `${YIL}-${String(ay).padStart(2, '0')}-10`;
const fatura = (id: string, ay: number, kdv: number | null, ek: Record<string, unknown> = {}) => ({
  id, veri: { cha_tip: 0, cha_evrakno_seri: '', cha_evrakno_sira: id, cha_tarihi: gun(ay), cha_kod: 'ORNEK-1', cha_meblag: 600,
    matrah: 500, kdvTutari: kdv, vergiPntr: 4, oranSayisi: 1, ...ek },
});
const fis = (id: string, ay: number, veri: Record<string, unknown>) => ({ id, veri: { date: gun(ay), aciklama: id, borc: 0, alacak: 0, ...veri } });
const SIP = (ay: number) => fis(`sip${ay}`, ay, { alacakHesap: '391 - Hesaplanan KDV', alacak: 7, fiş: 'SIP-SHP-ORNEK000-KDV' });
const F_391 = fis('elle391', 1, { alacakHesap: '391 - Hesaplanan KDV', alacak: 30 });
const F_191 = fis('elle191', 1, { debitHesap: '191 - İndirilecek KDV', borc: 15 });
/** Ocak: satış + alış + elle fişler + sipariş fişi · Şubat: yalnız Q · Mart: yalnız sipariş fişi · Nisan: yalnız 6xx ·
 *  Mayıs: iade · Haziran: KDV'si bilinmeyen · Temmuz: boş. */
const FATURALAR = [
  fatura('101', 1, 100), fatura('201', 1, 40, { cha_tip: 1, cha_kod: 'ORNEK-2' }),
  fatura('1', 2, 10, { cha_evrakno_seri: 'Q' }), fatura('102', 5, 50, { cha_normal_Iade: 1 }), fatura('103', 6, null),
];
const FISLER = [F_391, F_191, SIP(1), SIP(3), fis('gelir', 4, { alacakHesap: '600 - Yurtiçi Satışlar', alacak: 1000, kdvOran: 20 })];
const json = (g: unknown) => Promise.resolve(new Response(JSON.stringify(g), { status: 200 }));
const t = (toplam: number, bilinen = 1, bilinmeyen = 0) => ({ toplam, bilinen, bilinmeyen });
const MASRAF = { success: true, kdv: t(5), adet: 1, alanYok: 0, tarihsiz: 0, ayna: { cariHareketSayisi: 4 }, kirilim: [{ tur: 5, kod: 'M-1', adet: 1, kdv: t(5) }] };

raporPdfKaydiKur();
beforeEach(() => {
  sifirla();
  koleksiyonAyarla('mikroFaturalar', FATURALAR);
  koleksiyonAyarla('journalEntries', FISLER);
  koleksiyonAyarla('leads', [
    { id: 'm', veri: { name: 'Örnek Müşteri', mikroCariKod: 'ORNEK-1' } },
    { id: 's', veri: { name: 'Örnek Tedarikçi', mikroCariKod: 'ORNEK-2', type: 'Supplier' } },
  ]);
  vi.mocked(authFetch).mockReset();
  vi.mocked(authFetch).mockImplementation(u => String(u).includes('/api/reports/masraf-kdv') ? json(MASRAF) : json({}));
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const bekle = () => act(async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); });
async function ac({ dil = 'tr', rol = 'Admin', oturum = true, ay = 1 }: { dil?: 'tr' | 'en'; rol?: string; oturum?: boolean; ay?: number } = {}) {
  const r = render(<AccountingModule orders={[]} currentLanguage={dil} isAuthenticated={oturum} okuyabilir={!oturum} userRole={rol} initialTab="kdv" />);
  await bekle();
  fireEvent.change(r.container.querySelector('select')!, { target: { value: String(ay) } });
  await bekle();
  return r;
}
const q = (s: string) => document.querySelector<HTMLElement>(s);
const ucKart = () => [...document.querySelectorAll('.grid.grid-cols-1 > button .text-2xl')].map(e => e.textContent);
const satir = (ay: number) => [...document.querySelectorAll(`[data-kdv-ay="${ay}"] td`)].slice(1).map(e => e.textContent);
const pencere = () => q('.fixed.inset-0.z-\\[70\\]')!;
const pencereSatirlari = () => [...pencere().querySelectorAll('tbody tr')] as HTMLElement[];
const tl = (s: string) => Number(s.replace(/[^\d,-]/g, '').replace(',', '.'));
const kartAc = async (i: number) => { fireEvent.click(document.querySelectorAll('.grid.grid-cols-1 > button')[i]); await bekle(); };

describe('KG3 · ayrıntı penceresi', () => {
  it.each<[string, number, string[], string]>([
    ['Hesaplanan', 0, ['391 - Hesaplanan KDV', '101'], '₺130,00'],
    ['İndirilecek', 1, ['191 - İndirilecek KDV', '201'], '₺55,00'],
  ])('%s: önce fişler sonra faturalar; bilinen satırların toplamı = kart', async (_ad, i, etiketler, toplam) => {
    await ac();
    await kartAc(i);
    const s = pencereSatirlari();
    expect(s.map(tr => tr.querySelector('.font-medium')!.textContent)).toEqual(etiketler);
    expect(s.reduce((a, tr) => a + tl(tr.lastElementChild!.textContent!), 0)).toBe(tl(toplam));
    expect(pencere().querySelector('tfoot')!.textContent).toBe(`TOPLAM${toplam}`);
    expect(ucKart()[i]).toBe(toplam);
    expect(s[1].textContent).toContain(i === 0 ? `10.01.${YIL} · Örnek Müşteri` : `10.01.${YIL} · Örnek Tedarikçi`);
  });
  it('fatura satırı tıklanınca Fatura Detayı listenin ÜSTÜNDE açılır; fiş satırı tıklanmaz', async () => {
    await ac();
    await kartAc(0);
    const [fisSatiri, faturaSatiri] = pencereSatirlari();
    fireEvent.click(fisSatiri);
    expect(screen.queryByRole('heading', { name: /Fatura Detayı/ })).toBeNull();
    fireEvent.click(faturaSatiri);
    await bekle();
    const baslik = screen.getByRole('heading', { name: /Fatura Detayı/ });
    expect(baslik.closest('.fixed')!.className).toContain('z-[75]');
    expect(baslik.closest('.fixed')!.textContent).toContain('Örnek Müşteri');
    expect(pencere()).not.toBeNull();
  });
  it('net penceresi ve TOPLAM sözlükten; İngilizce', async () => {
    await ac({ dil: 'en' });
    await kartAc(2);
    expect(pencere().textContent).toContain('Payable');
    expect(pencere().textContent).not.toContain('Ödenecek');
    fireEvent.click(pencere().querySelector('button')!);
    await bekle();
    await kartAc(0);
    expect(pencere().querySelector('tfoot')!.textContent).toBe('TOTAL₺130,00');
  });
  it('masraf kartının «elle girilmiş N adet 191 fişi» sayısı faturaları SAYMAZ', async () => {
    await ac();
    expect(q('[data-masraf-kdv]')!.textContent).toContain('elle girilmiş 1 adet 191 fişi');
    // Beyanname belgesi aynı görünümü modülden kurar (ikinci çağrı yeri).
    let blob: Blob | null = null;
    URL.createObjectURL = vi.fn((x: Blob) => { blob = x; return 'blob:deneme'; });
    URL.revokeObjectURL = vi.fn();
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    fireEvent.click(screen.getByRole('button', { name: /Excel \(CSV\)/ }));
    expect(await blob!.text()).toContain('elle girilmiş 1 adet 191 fişi');
  });
});

describe('KG5 · seçili ayın satırı = üstteki üç kart', () => {
  it.each([[1, 'karışık'], [2, 'yalnız Q'], [3, 'yalnız sipariş fişi'], [4, 'yalnız 6xx'], [5, 'iade'], [6, 'bilinmeyen']])(
    'ay %i (%s)', async ay => {
      await ac({ ay });
      expect(satir(ay)).toEqual(ucKart());
      expect(satir(ay)).not.toContain(undefined);
    });
  it('boş ay: satırda «—», kartta ₺0,00; ay düğmesi kartları o aya getirir', async () => {
    await ac();
    expect(satir(7)).toEqual(['—', '—', '—']);
    fireEvent.click(q('[data-kdv-ay="5"] button')!);
    await bekle();
    expect(ucKart()).toEqual(satir(5));
    expect(ucKart()[0]).toBe('₺50,00');
  });
});

describe('KG7 · PDF ve CSV notları', () => {
  const SIP_NOTU = "1 sipariş fişi (KDV'si ₺7,00) toplama katılmadı: satış KDV'si Mikro satış faturalarından sayılır. Faturası henüz kesilmemiş sipariş bu toplamda yoktur.";
  const Q_NOTU = "₺600,00 faturasız (Q) dâhil değil · 1 kayıt (KDV'si ₺10,00)";
  async function csv() {
    let blob: Blob | null = null;
    URL.createObjectURL = vi.fn((b: Blob) => { blob = b; return 'blob:deneme'; });
    URL.revokeObjectURL = vi.fn();
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    fireEvent.click(screen.getByRole('button', { name: /Excel \(CSV\)/ }));
    return (await blob!.text()).replace(/"/g, '').split('\n');
  }
  async function pdf() {
    ornekLogoTaklidi();
    fireEvent.click(screen.getByRole('button', { name: /PDF/ }));
    await waitFor(() => expect(kayit.ad).not.toBe(''), { timeout: 15_000 });
    return basilanMetin().replace(/\n/g, ' ');
  }
  it.each<[string, number, string]>([['sipariş fişi', 1, SIP_NOTU], ['faturasız (Q)', 2, Q_NOTU]])('%s notu (arayüz EN, belge TR)', async (_ad, ay, not) => {
    await ac({ ay, dil: 'en' });
    expect(await csv()).toContain(`Not;${not}`);
    // Belge satır kırar; boşluk farkı yok sayılır.
    expect((await pdf()).replace(/\s+/g, '')).toContain(not.replace(/\s+/g, ''));
  });
  it('dışlanan yoksa iki not da yok', async () => {
    await ac({ ay: 4 });
    expect((await csv()).join('\n')).not.toMatch(/sipariş fişi|faturasız/);
    expect(await pdf()).not.toMatch(/sipariş fişi|faturasız/);
  });
});

describe('Müdür (salt okunur) görünümü', () => {
  it('satış özeti, ay ay tablo ve pencerenin fatura satırı açık; tıklayınca Fatura Detayı', async () => {
    await ac({ rol: 'Manager', oturum: false });
    expect(q('[data-kdv-satis-ozeti]')!.textContent).toContain('Ciro (KDV dâhil)₺600,00');
    expect(satir(1)).toEqual(ucKart());
    expect(q('[data-siparis-fisi-notu="kdv-donemi"]')).not.toBeNull();
    await kartAc(0);
    fireEvent.click(pencereSatirlari()[1]);
    await bekle();
    expect(screen.getByRole('heading', { name: /Fatura Detayı/ })).toBeTruthy();
  });
});
