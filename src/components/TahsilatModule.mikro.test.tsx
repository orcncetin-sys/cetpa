/**
 * TahsilatModule.mikro.test.tsx — Tahsilat ekranındaki Mikro satırları: vade, belge tipi, notlar, kimlik ve Cari Ekstre
 * ile eşlik (şartname «Tahsilat ekranı kapama kuralı» TK3–TK5, § 3).
 *
 * Veri uydurmadır. Saat sabittir (yalnız `Date` sahte); `cha_tarihi` saat dilimi eki taşımaz.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act, within } from '@testing-library/react';
import TahsilatModule from './TahsilatModule';
import CariEkstrePanel from './CariEkstrePanel';
import { authFetch } from '../services/authFetch';
import { updateDoc } from '../lib/dbClient';
import { sifirla, koleksiyonAyarla } from '../hooks/useArkaPlanIsi.testDuzenegi';

vi.mock('../lib/dbClient', async () => ({
  ...(await import('../hooks/useArkaPlanIsi.testDuzenegi')).dbClientSahtesi,
  addDoc: vi.fn(() => Promise.resolve({ id: 'yeni' })),
  updateDoc: vi.fn(() => Promise.resolve()),
  deleteDoc: vi.fn(() => Promise.resolve()),
  serverTimestamp: vi.fn(() => 'şimdi'),
}));
vi.mock('../services/authFetch', () => ({ authFetch: vi.fn() }));
vi.mock('../services/ebelgeIndir', () => ({ eBelgeIndir: vi.fn() }));

const VADE_NOTU = 'Mikro kalemlerinde vade bilgisi yok: vade, belge tarihinden 30 gün sonra sayılır.';
const HESAPLANAMAYAN = (n: number) =>
  `${n} carinin açık alacağı hesaplanamadı (dövizli, eksi tutarlı ya da tutarı / yönü / tarihi okunamayan hareket); toplamlara girmedi.`;
const KOVALAR = ['0–30 Gün', '31–60 Gün', '61–90 Gün', '90+ Gün'];

type Veri = Record<string, unknown>;
const borc = (ek: Veri = {}): Veri => ({
  cha_kod: 'ORNEK-CARI-1', cha_evrak_tip: 63, cha_cinsi: 6, cha_tip: 0, cha_meblag: 1000,
  cha_tarihi: '2026-11-01T00:00:00', cha_evrakno_seri: 'A', cha_evrakno_sira: 1, ...ek,
});
const DOVIZLI = borc({ cha_kod: 'ORNEK-CARI-2', cha_d_cins: 1 });

const bekle = async () => { await act(async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); }); };

/** Saati yerel güne (12:00) sabitler. */
const saat = (yil: number, ay: number, gun: number) => { vi.setSystemTime(new Date(yil, ay - 1, gun, 12, 0, 0)); };

async function ciz(mikro: Veri[], dil: 'tr' | 'en' = 'tr') {
  koleksiyonAyarla('mikroCariHareketler', mikro.map((veri, i) => ({ id: `belge-${i + 1}`, veri })));
  const sonuc = render(<TahsilatModule currentLanguage={dil} isAuthenticated />);
  await bekle();
  return sonuc;
}

/** Kart ya da kova: etiketinin bulunduğu kutunun metni. */
const kutu = (etiket: string) => screen.getByText(etiket, { selector: 'p' }).parentElement?.textContent ?? '';
const satirlar = (kap: HTMLElement) => [...kap.querySelectorAll<HTMLTableRowElement>('tbody tr')];

beforeEach(() => {
  // Ekrandaki gün ve vade yerel saatle kurulur: beklentiler saat diliminden bağımsız kalsın diye dilim sabitlenir.
  vi.stubEnv('TZ', 'Europe/Istanbul');
  vi.useFakeTimers({ toFake: ['Date'] });
  saat(2026, 12, 15);
  sifirla();
  vi.mocked(authFetch).mockReset();
  vi.mocked(updateDoc).mockClear();
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); });

describe('TahsilatModule — Mikro satırının vadesi (belge tarihi + 30 gün)', () => {
  it.each([
    ['15.12: 14 gün gecikmiş, «0–30 Gün» kovasında', 15, 12, true, true],
    ['01.12: vade günü, «Gecikmiş» değil', 1, 12, false, true],
    ['02.12: bir gün gecikmiş', 2, 12, true, true],
    ['20.11: vadesi gelmemiş; açık bakiyede var, hiçbir kovada yok', 20, 11, false, false],
  ] as const)('%s', async (_ad, gun, ay, gecikmis, kovada) => {
    saat(2026, ay, gun);
    const { container } = await ciz([borc()]);
    const [satir, ...fazla] = satirlar(container);
    expect(fazla).toEqual([]);
    expect(within(satir).getByText('01.12.2026')).toBeInTheDocument();
    expect(within(satir).queryByText('Gecikmiş') !== null).toBe(gecikmis);
    expect(within(satir).queryByText('Bekliyor') !== null).toBe(!gecikmis);
    expect(kutu('Toplam Açık Bakiye')).toContain('1.000,00');
    expect(kutu('Gecikmiş Bakiye')).toMatch(gecikmis ? /1\.000,00/ : /(?<![\d.,])0,00/);
    const [ilk, ...diger] = KOVALAR.map(kutu);
    expect(ilk).toMatch(kovada ? /1\.000,00/ : /(?<![\d.,])0,00/);
    expect(ilk).toContain(kovada ? '1 kayıt' : '0 kayıt');
    diger.forEach(k => expect(k).toContain('0 kayıt'));
  });
});

describe('TahsilatModule — belge tipi ve kimlik', () => {
  it('fatura evrakı «Fatura», açılış fişi «Açılış fişi», tanınmayan tür «Hareket (tip N)»', async () => {
    const { container } = await ciz([
      borc(),
      borc({ cha_kod: 'ORNEK-CARI-2', cha_evrak_tip: 29, cha_cinsi: 0, cha_evrakno_sira: 2 }),
      borc({ cha_kod: 'ORNEK-CARI-3', cha_evrak_tip: 999, cha_cinsi: 0, cha_evrakno_sira: 3 }),
    ]);
    const tipler = satirlar(container)
      .map(s => [s.cells[0].textContent, s.cells[1].querySelector('span')?.textContent])
      .sort((a, b) => String(a[0]).localeCompare(String(b[0])));
    expect(tipler).toEqual([['ORNEK-CARI-1', 'Fatura'], ['ORNEK-CARI-2', 'Açılış fişi'], ['ORNEK-CARI-3', 'Hareket (tip 999)']]);
  });

  it('veri alanındaki aynı `id`: iki satır da kendi belge no ve tutarıyla listelenir', async () => {
    const { container } = await ciz([
      borc({ id: 'AYNI', cha_meblag: 100 }),
      borc({ id: 'AYNI', cha_kod: 'ORNEK-CARI-2', cha_meblag: 200, cha_evrakno_sira: 2 }),
    ]);
    const gorunen = satirlar(container).map(s => `${s.cells[1].textContent} ${s.cells[4].textContent}`).sort();
    expect(gorunen).toHaveLength(2);
    expect(gorunen[0]).toMatch(/A-1 .*100,00/);
    expect(gorunen[1]).toMatch(/A-2 .*200,00/);
  });

  it.each([
    ['küme dışı tip «Diğer» yazılır', 'Açılış fişi', 'Diğer'],
    ['kümedeki tip korunur', 'Sözleşme', 'Sözleşme'],
  ])('elle kayıt düzenlenip kaydedilince: %s', async (_ad, depodaki, yazilan) => {
    koleksiyonAyarla('tahsilatKayitlari', [{ id: 'k1', veri: {
      musteriAdi: 'Örnek Müşteri', belgeTipi: depodaki, belgeNo: 'E-1', toplamTutar: 100, tahsilEdilen: 0,
      vadeTarihi: '2027-01-15', faturaTarihi: '2026-12-01', durum: 'Bekliyor', notlar: '', faizOrani: 0, currency: 'TRY',
    } }]);
    await ciz([]);
    fireEvent.click(screen.getByTitle('Kaydı Düzenle'));
    fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
    await bekle();
    expect(vi.mocked(updateDoc).mock.calls[0][1]).toMatchObject({ belgeTipi: yazilan });
  });
});

describe('TahsilatModule — Mikro notları', () => {
  it('Mikro satırı varken vade notu; arama, durum ve para birimi süzgecinden bağımsız; tablonun üstünde', async () => {
    const { container } = await ciz([borc()]);
    expect(screen.queryByText(/hesaplanamadı/)).toBeNull();
    fireEvent.change(screen.getByPlaceholderText('Müşteri veya belge no ara…'), { target: { value: 'eşleşmeyen' } });
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'Tahsil Edildi' } });
    fireEvent.click(screen.getAllByRole('button', { name: '$' })[0]);
    expect(screen.getByText('Kayıt bulunamadı.')).toBeInTheDocument();
    const not = screen.getByText(VADE_NOTU);
    const sira = (a: Element, b: Element) => a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING;
    const tablo = container.querySelector('table');
    if (!tablo) throw new Error('tablo yok');
    expect(sira(screen.getByRole('combobox'), not)).toBeTruthy();
    expect(sira(not, tablo)).toBeTruthy();
  });

  it('yalnız dövizli cari: hesaplanamayan notu görünür, vade notu görünmez', async () => {
    const { container } = await ciz([DOVIZLI]);
    expect(screen.getByText(HESAPLANAMAYAN(1))).toBeInTheDocument();
    expect(screen.queryByText(VADE_NOTU)).toBeNull();
    expect(satirlar(container).map(s => s.textContent)).toEqual(['Kayıt bulunamadı.']);
  });

  it('ikisi birlikte; sayı hesaplanamayan cari adedi', async () => {
    await ciz([borc(), DOVIZLI, borc({ cha_kod: 'ORNEK-CARI-3', cha_meblag: null })]);
    expect(screen.getByText(HESAPLANAMAYAN(2))).toBeInTheDocument();
    expect(screen.getByText(VADE_NOTU)).toBeInTheDocument();
    expect(kutu('Toplam Açık Bakiye')).toContain('1.000,00');
  });

  it('boş koleksiyon: iki not da yok', async () => {
    await ciz([]);
    expect(screen.queryByText(VADE_NOTU)).toBeNull();
    expect(screen.queryByText(/hesaplanamadı/)).toBeNull();
  });

  it('EN metinler', async () => {
    await ciz([borc(), DOVIZLI], 'en');
    expect(screen.getByText('Mikro entries carry no due date: due date is taken as 30 days after the document date.')).toBeInTheDocument();
    expect(screen.getByText('Open receivables of 1 accounts could not be computed (foreign-currency, negative or unreadable entries); they are not in the totals.')).toBeInTheDocument();
  });
});

describe('Tahsilat ve Cari Ekstre eşliği — 30 gün eşiği', () => {
  it.each([
    [30, '2026-11-15T00:00:00', false],
    [31, '2026-11-14T00:00:00', true],
  ] as const)('belge yaşı %i gün: iki ekranda aynı hüküm', async (_yas, tarih, gecikmis) => {
    const hareket = borc({ id: 'belge-1', cha_tarihi: tarih });

    vi.mocked(authFetch).mockImplementation(() =>
      Promise.resolve(new Response(JSON.stringify({ success: true, satirlar: [hareket] }), { status: 200 })));
    const ekstre = render(<CariEkstrePanel cariKod="ORNEK-CARI-1" currentLanguage="tr" />);
    await screen.findByText('Fatura · Borç');
    const vadesiGecmis = screen.getByText('Vadesi Geçmiş', { selector: 'div' }).parentElement?.textContent ?? '';
    expect(vadesiGecmis).toMatch(gecikmis ? /1\.000,00/ : /(?<![\d.,])0,00/);
    expect(screen.queryByTitle('Vadesi geçmiş') !== null).toBe(gecikmis);
    ekstre.unmount();

    const { container } = await ciz([hareket]);
    const [satir] = satirlar(container);
    expect(within(satir).queryByText('Gecikmiş') !== null).toBe(gecikmis);
    expect(kutu('Gecikmiş Bakiye')).toMatch(gecikmis ? /1\.000,00/ : /(?<![\d.,])0,00/);
  });
});
