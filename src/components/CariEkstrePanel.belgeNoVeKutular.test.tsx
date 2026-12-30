/**
 * CariEkstrePanel.belgeNoVeKutular.test.tsx — şartname «Cari Ekstre: Belge No sütunu ve kutularda ödeme düşümü» (2026-12-30).
 * ÖNCE YAZILDI. «BN» = § 1.1: Mikro kipinde ilk sütun NUMARA gösterir (belge no → evrak no → «—»), açıklama ikinci satırdadır.
 * «KT» = § 1.2: kutular, Vade Dağılımı ve satır uyarıları ödemeler düşülmüş AÇIK tutarla çalışır; hesaplanamayan caride «—».
 * Veri uydurmadır.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import CariEkstrePanel from './CariEkstrePanel';
import { koleksiyonAyarla, sifirla } from '../hooks/useArkaPlanIsi.testDuzenegi';

const authFetch = vi.fn();
vi.mock('../services/authFetch', () => ({ authFetch: (...a: unknown[]) => authFetch(...a) }));
vi.mock('../services/ebelgeIndir', () => ({ eBelgeIndir: vi.fn() }));
vi.mock('../lib/dbClient', async () => (await import('../hooks/useArkaPlanIsi.testDuzenegi')).dbClientSahtesi);

const AD = 'Örnek Yapı';
const asilAdres = { olustur: URL.createObjectURL, birak: URL.revokeObjectURL };
let bloblar: Blob[] = [];
let dosyaAdlari: string[] = [];

beforeEach(() => {
  authFetch.mockReset();
  sifirla();
  bloblar = [];
  dosyaAdlari = [];
  URL.createObjectURL = vi.fn((b: Blob | MediaSource) => { bloblar.push(b as Blob); return 'blob:deneme'; });
  URL.revokeObjectURL = vi.fn();
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) { dosyaAdlari.push(this.download); });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  URL.createObjectURL = asilAdres.olustur;
  URL.revokeObjectURL = asilAdres.birak;
});

const hareket = (ek: Record<string, unknown> = {}): Record<string, unknown> => ({
  id: 'h1', cha_kod: 'ORNEK-CARI-1', cha_evrak_tip: 63, cha_tip: 0, cha_meblag: 100, cha_tarihi: '2026-05-10',
  cha_evrakno_seri: 'A', cha_evrakno_sira: 12, ...ek,
});

const yanitla = (satirlar: Record<string, unknown>[]) => authFetch.mockImplementation((url: string) => Promise.resolve({ ok: true, json: () => Promise.resolve(
  url === '/api/mikro/fatura/kalemler' ? { success: true, kalemler: [] } : { success: true, satirlar }) }));

const govde = () => Array.from(document.querySelectorAll<HTMLTableRowElement>('tbody tr'));
const basliklar = () => Array.from(document.querySelectorAll('thead th')).map(th => (th.textContent ?? '').trim());

/** Mikro kipinde çizer ve tabloyu bekler. */
const ciz = async (satirlar: Record<string, unknown>[], ek: { currentLanguage?: string; leadId?: string } = {}) => {
  yanitla(satirlar);
  render(<CariEkstrePanel cariKod="ORNEK-CARI-1" customerName={AD} currentLanguage="tr" {...ek} />);
  await screen.findByRole('table');
  return govde();
};

/** İlk hücre: [ana metin, ikinci satır?] ve ipucu; `durum` = durum hücresi. */
const satirOku = (tr: HTMLTableRowElement) => {
  const ilk = tr.cells[0];
  return {
    satirlar: Array.from(ilk.children).map(c => c.textContent),
    ipucu: ilk.getAttribute('title'),
    durum: tr.cells[3].textContent,
  };
};

const csv = async (): Promise<string[]> => {
  fireEvent.click(screen.getByRole('button', { name: 'CSV' }));
  const blob = bloblar.at(-1);
  if (!blob) throw new Error('CSV üretilmedi');
  const metin = await new Promise<string>(coz => { const r = new FileReader(); r.onload = () => coz(String(r.result)); r.readAsText(blob); });
  return metin.split('\n');
};

describe('BN — Mikro kipinde «Belge No» sütunu', () => {
  it('belge no dolu → ana metin belge no (kırpılmış), durumda evrak eki, ipucu üç parçalı', async () => {
    const [tr] = await ciz([hareket({ cha_belge_no: '  ORN2026-0001 ', cha_aciklama: 'mayıs satışı' })]);
    expect(basliklar()[0]).toMatch(/^Belge No/);
    expect(satirOku(tr)).toEqual({
      satirlar: ['ORN2026-0001', 'mayıs satışı'],
      ipucu: 'ORN2026-0001 · Evrak A-12 · mayıs satışı',
      durum: 'Fatura · Borç · A-12',
    });
    // Satırın kendi ipucu değişmez.
    expect(tr.getAttribute('title')).toBe('Fatura detayını görüntüle');
  });

  it.each([['boş', ''], ['yalnız boşluk', '   '], ['alan yok', undefined]])(
    'belge no %s → ana metin tireli evrak no (seri kırpılır), durumda ek yok, ipucunda evrak eki yok', async (_ad, belge) => {
      const [tr] = await ciz([hareket({ cha_belge_no: belge, cha_evrakno_seri: ' A ' })]);
      expect(satirOku(tr)).toEqual({ satirlar: ['A-12'], ipucu: 'A-12', durum: 'Fatura · Borç' });
    });

  it('belge no da evrak no da yok → «—», ipucu yok; cari adı ne sütunda ne CSV hücresinde', async () => {
    const [tr] = await ciz([hareket({ cha_evrakno_seri: '', cha_evrakno_sira: null })]);
    expect(satirOku(tr)).toEqual({ satirlar: ['—'], ipucu: null, durum: 'Fatura · Borç' });
    expect(tr.cells[0].textContent).not.toContain(AD);
    const [, satir] = await csv();
    expect(satir.startsWith('"","","100.00",')).toBe(true);
    expect(satir).not.toContain(AD);
  });

  it('açıklama ikinci satırda, ana metin olmaz; açıklama yoksa ikinci satır yok', async () => {
    const [a, b] = await ciz([
      hareket({ id: 'h1', cha_aciklama: '  yemek masrafı ', cha_tarihi: '2026-05-11' }),
      hareket({ id: 'h2', cha_aciklama: '   ', cha_evrakno_sira: 13 }),
    ]);
    // Varsayılan sıralama yaşa göre azalan: eski tarihli (h2) üstte.
    expect(satirOku(a)).toMatchObject({ satirlar: ['A-13'], ipucu: 'A-13' });
    expect(satirOku(b)).toMatchObject({ satirlar: ['A-12', 'yemek masrafı'], ipucu: 'A-12 · yemek masrafı' });
  });

  it('açıklama yoksa hizmet / masraf kodu ikinci satıra düşer', async () => {
    const [tr] = await ciz([hareket({ cha_kasa_hizkod: ' HZ-1 ' })]);
    expect(satirOku(tr)).toMatchObject({ satirlar: ['A-12', 'Hizmet/Masraf Kodu: HZ-1'], ipucu: 'A-12 · Hizmet/Masraf Kodu: HZ-1' });
  });

  it('ana metin «—» ve açıklama var: ipucu açıklamayı taşır', async () => {
    const [tr] = await ciz([hareket({ cha_evrakno_seri: '', cha_evrakno_sira: '', cha_aciklama: 'devir' })]);
    expect(satirOku(tr)).toMatchObject({ satirlar: ['—', 'devir'], ipucu: '— · devir' });
  });

  it('belge no evrak numarasıyla birebir aynı → ne durumda ne ipucunda ek var', async () => {
    const [tr] = await ciz([hareket({ cha_belge_no: ' A-12 ' })]);
    expect(satirOku(tr)).toEqual({ satirlar: ['A-12'], ipucu: 'A-12', durum: 'Fatura · Borç' });
  });

  it('sıra 0 atılmaz', async () => {
    const [a, b] = await ciz([
      hareket({ id: 'h1', cha_evrakno_sira: 0, cha_tarihi: '2026-05-01' }),
      hareket({ id: 'h2', cha_evrakno_seri: '', cha_evrakno_sira: 0 }),
    ]);
    expect(satirOku(a).satirlar).toEqual(['A-0']);
    expect(satirOku(b).satirlar).toEqual(['0']);
  });

  it('İngilizce: ek « · Voucher <no>»', async () => {
    const [tr] = await ciz([hareket({ cha_belge_no: 'ORN2026-0001' })], { currentLanguage: 'en' });
    expect(satirOku(tr).ipucu).toBe('ORN2026-0001 · Voucher A-12');
  });

  it('leadId verilse de Mikro kipinde sütun çizilir', async () => {
    const [tr] = await ciz([hareket()], { leadId: 'ornek-aday' });
    expect(basliklar()[0]).toMatch(/^Belge No/);
    expect(tr.cells).toHaveLength(6);
    expect(satirOku(tr).satirlar).toEqual(['A-12']);
  });

  it('sütun başlığı ana metne göre sıralar (açıklamaya göre değil)', async () => {
    await ciz([
      hareket({ id: 'h1', cha_belge_no: 'B-2', cha_aciklama: 'aaa' }),
      hareket({ id: 'h2', cha_belge_no: 'C-3', cha_aciklama: 'bbb' }),
      hareket({ id: 'h3', cha_belge_no: 'A-1', cha_aciklama: 'ccc' }),
    ]);
    const sutun = () => govde().map(tr => satirOku(tr).satirlar[0]);
    fireEvent.click(screen.getByText(/^Belge No/));
    expect(sutun()).toEqual(['C-3', 'B-2', 'A-1']);
    fireEvent.click(screen.getByText(/^Belge No/));
    expect(sutun()).toEqual(['A-1', 'B-2', 'C-3']);
  });

  it('CSV: yeni başlık, ana metin ve açıklama ayrı hücre; tırnak ikilenir, virgül hücreyi bölmez; dosya adı aynı', async () => {
    await ciz([
      hareket({ id: 'h1', cha_belge_no: 'ORN"1', cha_aciklama: '12" boru, vana', cha_tarihi: '2026-05-01' }),
      hareket({ id: 'h2' }),
    ]);
    const [baslik, a, b] = await csv();
    expect(baslik).toBe('Belge No,Açıklama,Tutar (TRY),Vade (Gün),Durum,Tarih');
    expect(a).toMatch(/^"ORN""1","12"" boru, vana","100\.00","\d+","Fatura · Borç · A-12","01\.05\.2026"$/);
    expect(b).toMatch(/^"A-12","","100\.00","\d+","Fatura · Borç","10\.05\.2026"$/);
    expect(dosyaAdlari).toEqual(['vade-analizi.csv']);
  });

  it('Fatura Detayı\'na giden faturaNo ve belgeNo değişmez', async () => {
    const [tr] = await ciz([hareket({ cha_belge_no: 'ORN2026-0001', cha_evrakno_seri: ' A ', cha_evrakno_sira: 0 })]);
    fireEvent.click(tr);
    await screen.findByText(/stok satırı yok/);
    const pencere = (etiket: string) => screen.getAllByText(etiket).find(x => x.tagName === 'SPAN' && x.parentElement?.tagName === 'DIV')?.parentElement?.textContent;
    expect(pencere('Fatura No')).toBe('Fatura NoA-0');
    expect(pencere('Belge No')).toBe('Belge NoORN2026-0001');
  });
});

describe('BN — sipariş kipi değişmez', () => {
  const MUSTERI = 'Örnek "Yapı" Market';
  const cizSiparis = async (leadId?: string) => {
    koleksiyonAyarla('orders', [{ id: 's1', veri: { customerName: MUSTERI, totalPrice: 250, status: 'Pending', createdAt: '2026-05-10', leadId: 'ornek-aday' } }]);
    render(<CariEkstrePanel currentLanguage="tr" leadId={leadId} customerName={AD} />);
    await screen.findByRole('table');
    return govde();
  };

  it('leadId varken ilk sütun çizilmez', async () => {
    const [tr] = await cizSiparis('ornek-aday');
    expect(tr.cells).toHaveLength(5);
    expect(basliklar()[0]).toMatch(/^Tutar/);
    expect(screen.queryByText(MUSTERI)).toBeNull();
  });

  it('leadId yokken başlık «Müşteri», hücre yalnız müşteri adı: ikinci satır ve ipucu yok', async () => {
    const [tr] = await cizSiparis();
    expect(basliklar()[0]).toMatch(/^Müşteri/);
    expect(tr.cells).toHaveLength(6);
    expect(tr.cells[0].textContent).toBe(MUSTERI);
    expect(tr.cells[0].children).toHaveLength(0);
    expect(tr.cells[0].getAttribute('title')).toBeNull();
    expect(tr.cells[3].textContent).toBe('Pending');
  });

  it('CSV başlığı ve satırı bugünkü gibi (tırnak ikilenmez)', async () => {
    await cizSiparis();
    const [baslik, satir] = await csv();
    expect(baslik).toBe('Müşteri,Tutar (TRY),Vade (Gün),Durum,Tarih');
    expect(satir).toMatch(/^"Örnek "Yapı" Market","250\.00","\d+","Pending","10\.05\.2026"$/);
  });
});

describe('KT — kutular ödemeleri düşer', () => {
  beforeEach(() => {
    // Yalnız saat sahtedir; yaş örnekleri (10 / 45 / 200 gün) 30 ve 90 gün sınırlarından uzaktır.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-30T12:00:00'));
  });
  afterEach(() => { vi.useRealTimers(); });

  const G10 = '2026-12-20';
  const G45 = '2026-11-15';
  const G200 = '2026-06-13';

  /** Satış faturası (borç), tahsilat (alacak), alış faturası (alacak), tediye (borç). Her satır `cha_kod` ve benzersiz `id` taşır. */
  const satis = (id: string, tutar: unknown, tarih: unknown, ek: Record<string, unknown> = {}) =>
    hareket({ id, cha_evrakno_sira: id, cha_meblag: tutar, cha_tarihi: tarih, ...ek });
  const tahsilat = (id: string, tutar: number, tarih: string) => satis(id, tutar, tarih, { cha_evrak_tip: 1, cha_tip: 1 });
  const alis = (id: string, tutar: number, tarih: string) => satis(id, tutar, tarih, { cha_evrak_tip: 0, cha_cinsi: 6, cha_tip: 1 });
  const tediye = (id: string, tutar: number, tarih: string) => satis(id, tutar, tarih, { cha_evrak_tip: 1, cha_tip: 0 });

  const etiketDivi = (etiket: RegExp): HTMLElement => {
    const e = screen.queryAllByText(etiket).find(x => x.tagName === 'DIV' && x.className.includes('uppercase'));
    if (!e) throw new Error(`KPI etiketi yok: ${String(etiket)}`);
    return e;
  };
  const kpi = (etiket: RegExp): string => etiketDivi(etiket).nextElementSibling?.textContent ?? '';
  const kutuSinifi = (etiket: RegExp): string => etiketDivi(etiket).parentElement?.className ?? '';
  const TOPLAM = /^Toplam (Alacağımız|Borcumuz)$/;
  const GECMIS = /^Vadesi Geçmiş( \(borcumuz\))?$/;
  const BAKIYE = /^Bakiye/;
  const NOT = /Ödemeler düşülemedi/;
  const kova = (etiket: string): string => screen.getByText(etiket).nextElementSibling?.textContent ?? '';
  const suz = () => fireEvent.click(screen.getByRole('button', { name: 'Vadesi Geçmiş' }));

  /** Satırın [sıra no (evrak), uyarı, rozet rengi] özeti. */
  const ozet = (tr: HTMLTableRowElement) => {
    const uyari = tr.cells[5].querySelector('span')?.getAttribute('title')
      ?? (tr.cells[5].querySelector('svg')?.getAttribute('class')?.includes('text-green-400') ? 'yeşil' : '?');
    const rozet = /bg-(\w+)-100/.exec(tr.cells[2].querySelector('span')?.className ?? '')?.[1];
    return { no: tr.cells[0].textContent, uyari, rozet };
  };
  const ozetler = () => Object.fromEntries(govde().map(tr => { const o = ozet(tr); return [o.no, [o.uyari, o.rozet]]; }));

  it('(1) kısmi ödeme: toplam = Σ açık = |bakiye|, «Vadesi Geçmiş» yalnız eski açıklar, kovalar açık tutar', async () => {
    await ciz([
      satis('1', 1000.1, G200), satis('2', 500.25, G45), satis('3', 300.4, G10), tahsilat('4', 1200.2, G10),
    ]);
    expect(kpi(TOPLAM)).toMatch(/^\D*600,55$/);
    expect(kpi(BAKIYE)).toBe(kpi(TOPLAM));
    expect(kpi(GECMIS)).toMatch(/^\D*300,15$/);
    expect(kova('0–30 Gün')).toMatch(/^\D*300,40$/);
    expect(kova('31–60 Gün')).toMatch(/^\D*300,15$/);
    expect(kova('120+ Gün')).toMatch(/^\D*0,00$/);
    expect(screen.queryByText(NOT)).toBeNull();
  });

  it('(2) tamamı ödenmiş cari: iki kutu 0, süzgeç boş, bütün uyarılar yeşil', async () => {
    await ciz([satis('1', 100, G200), satis('2', 50, G45), tahsilat('3', 150, G200)]);
    expect(kpi(TOPLAM)).toMatch(/^\D*0,00\D*$/);
    expect(kpi(GECMIS)).toMatch(/^\D*0,00\D*$/);
    expect(kutuSinifi(GECMIS)).toContain('bg-green-50');
    expect(govde().map(tr => ozet(tr).uyari)).toEqual(['yeşil', 'yeşil', 'yeşil']);
    suz();
    expect(screen.queryByRole('table')).toBeNull();
    expect(screen.getByText('Vadesi geçmiş kayıt yok.')).toBeInTheDocument();
    expect(screen.queryByText(/hesap hareketi yok/)).toBeNull();
  });

  it('(2) İngilizce boş süzgeç iletisi', async () => {
    await ciz([satis('1', 100, G200), tahsilat('2', 100, G10)], { currentLanguage: 'en' });
    fireEvent.click(screen.getByRole('button', { name: 'Overdue' }));
    expect(screen.getByText('No overdue entries.')).toBeInTheDocument();
  });

  it('(3) alış yönü (borcumuz) aynı kuralla', async () => {
    await ciz([alis('1', 400.5, G200), alis('2', 100.25, G10), tediye('3', 150.1, G10)]);
    expect(etiketDivi(TOPLAM).textContent).toBe('Toplam Borcumuz');
    expect(kpi(TOPLAM)).toMatch(/^\D*350,65$/);
    expect(kpi(BAKIYE)).toBe(kpi(TOPLAM));
    expect(etiketDivi(GECMIS).textContent).toBe('Vadesi Geçmiş (borcumuz)');
    expect(kpi(GECMIS)).toMatch(/^\D*250,40$/);
  });

  it('(4) faturadan önceki ödeme sonraki faturayı kapatır', async () => {
    await ciz([tahsilat('1', 100, G200), satis('2', 150, G45)]);
    expect(kpi(TOPLAM)).toMatch(/^\D*50,00$/);
    expect(kpi(GECMIS)).toMatch(/^\D*50,00$/);
  });

  it.each<[string, Record<string, unknown>, RegExp | null]>([
    ['okunamayan tutar', { cha_meblag: 'okunamaz' }, null],
    ['eksi tutar', { cha_meblag: -5 }, /^\D*295,00$/],
    ['tarihsiz satır', { cha_tarihi: null }, /^\D*305,00$/],
    ['dövizli satır', { cha_d_cins: 1 }, /^\D*305,00$/],
    ['cari hesabı dışı satır (cha_cari_cins)', { cha_cari_cins: 2 }, /^\D*305,00$/],
    ['cha_kod\'suz satır', { cha_kod: '' }, /^\D*305,00$/],
  ])('(5) hesaplanamayan cari: %s → «—», nötr kutu, not, çubuk yok; bakiye ve tablo duruyor', async (_ad, bozuk, bakiye) => {
    // Tahsilat en eski faturayı (A-1) tümüyle kapatacak büyüklükte: açık eşlemesi hesaplanamayan caride de dolsaydı A-1 gri /
    // yeşil çıkar ve süzgeçten düşerdi (çekirdeğin satırı yalnızca ATLADIĞI iki durumda eşleme hesaplanabiliyor).
    await ciz([satis('1', 1000, G200), satis('2', 500, G45), tahsilat('3', 1200, G10), satis('4', 5, G10, bozuk)]);
    expect(kpi(TOPLAM)).toBe('—');
    expect(kpi(GECMIS)).toBe('—');
    expect(kutuSinifi(GECMIS)).toContain('bg-gray-50');
    expect(kutuSinifi(GECMIS)).not.toMatch(/bg-(red|green)/);
    expect(screen.getByText(NOT).textContent).toBe('Ödemeler düşülemedi: bu caride hesaba katılamayan hareket var (tutarı, yönü ya da tarihi okunamayan, eksi tutarlı, dövizli ya da cari hesabı dışı).');
    expect(screen.queryByText('Vade Dağılımı')).toBeNull();
    if (bakiye) expect(kpi(BAKIYE)).toMatch(bakiye);
    else expect(etiketDivi(BAKIYE)).toBeInTheDocument();
    expect(govde()).toHaveLength(4);
    // Satırlar yalnız yaşa bakar: 90 günden eski satır kırmızı uyarı + renkli rozet, süzgeçte listelenir.
    expect(ozetler()['A-1']).toEqual(['Kritik gecikme', 'red']);
    expect(ozetler()['A-2']).toEqual(['Vadesi geçmiş', 'yellow']);
    suz();
    expect(govde().map(tr => ozet(tr).no)).toEqual(['A-1', 'A-2']);
  });

  it('(5) İngilizce not', async () => {
    await ciz([satis('1', 100, G45, { cha_d_cins: 1 })], { currentLanguage: 'en' });
    expect(screen.getByText(/Payments could not be applied/).textContent).toBe('Payments could not be applied: this account has an entry that cannot be included (unreadable amount, direction or date, negative amount, foreign currency, or not on the current account).');
  });

  it('(6) hareketsiz cari: bugünkü boş durum, not yok', async () => {
    yanitla([]);
    render(<CariEkstrePanel cariKod="ORNEK-CARI-1" currentLanguage="tr" />);
    expect(await screen.findByText(/hesap hareketi yok/)).toBeInTheDocument();
    expect(screen.queryByText(NOT)).toBeNull();
    expect(kpi(TOPLAM)).toMatch(/^\D*0,00$/);
    expect(kpi(GECMIS)).toMatch(/^\D*0,00$/);
    suz();
    expect(screen.getByText(/hesap hareketi yok/)).toBeInTheDocument();
  });

  it('(7)(8) satır: kapanmış eski fatura yeşil + gri, açık eski kırmızı / turuncu, ödeme uyarı almaz; süzgeç yalnız açık eskiler', async () => {
    await ciz([
      satis('1', 100, G200),          // kapanır
      satis('2', 200, G200),          // kısmi: açık
      satis('3', 300, G45),           // açık
      satis('4', 50, G10),            // açık, yeni
      tahsilat('5', 150, G200),       // ödeme satırı
    ]);
    expect(ozetler()).toEqual({
      'A-1': ['yeşil', 'gray'],
      'A-2': ['Kritik gecikme', 'red'],
      'A-3': ['Vadesi geçmiş', 'yellow'],
      'A-4': ['yeşil', 'green'],
      'A-5': ['yeşil', 'gray'],
    });
    // Kapanmış satırın yaş metni aynı kalır.
    expect(govde().find(tr => ozet(tr).no === 'A-1')?.cells[2].textContent).toBe('120+ gün');
    suz();
    expect(govde().map(tr => ozet(tr).no).sort()).toEqual(['A-2', 'A-3']);
    expect(screen.getByText('2 kayıt')).toBeInTheDocument();
  });

  it('(9) hesaplanamayan cariden sonra başka cari: beklerken not yok; hata gelince bant var, not yok', async () => {
    let reddet: (e: Error) => void = () => {};
    const bekleyen = new Promise((_coz, red) => { reddet = red; });
    authFetch.mockImplementation((url: string) => url.endsWith('ORNEK-CARI-2') ? bekleyen : Promise.resolve({
      ok: true, json: () => Promise.resolve({ success: true, satirlar: [satis('1', 100, G45, { cha_d_cins: 1 })] }),
    }));
    const { rerender } = render(<CariEkstrePanel cariKod="ORNEK-CARI-1" currentLanguage="tr" />);
    expect(await screen.findByText(NOT)).toBeInTheDocument();
    rerender(<CariEkstrePanel cariKod="ORNEK-CARI-2" currentLanguage="tr" />);
    expect(screen.getByText('Yükleniyor…')).toBeInTheDocument();
    expect(screen.queryByText(NOT)).toBeNull();
    expect(kpi(TOPLAM)).not.toBe('—');
    reddet(new Error('ağ koptu'));
    expect(await screen.findByRole('alert')).toHaveTextContent('Sunucuya ulaşılamadı. Birazdan yeniden deneyin.');
    expect(screen.queryByText(NOT)).toBeNull();
  });

  it('(10) success:false bugünkü gibi: bant, «—», not yok', async () => {
    authFetch.mockImplementation(() => Promise.resolve({ ok: true, json: () => Promise.resolve({ success: false }) }));
    render(<CariEkstrePanel cariKod="ORNEK-CARI-1" currentLanguage="tr" />);
    expect((await screen.findByRole('alert')).textContent).toBe('Ekstre yüklenemedi');
    expect(kpi(TOPLAM)).toBe('—');
    expect(kpi(GECMIS)).toBe('—');
    expect(kpi(BAKIYE)).toBe('—');
    expect(screen.queryByText(NOT)).toBeNull();
  });

  it('(11) cariKod baş / son boşlukla gelse de kutular dolar', async () => {
    yanitla([satis('1', 100, G45), tahsilat('2', 40, G10)]);
    render(<CariEkstrePanel cariKod="  ORNEK-CARI-1 " currentLanguage="tr" />);
    await screen.findByRole('table');
    expect(kpi(TOPLAM)).toMatch(/^\D*60,00$/);
    expect(kpi(GECMIS)).toMatch(/^\D*60,00$/);
    expect(screen.queryByText(NOT)).toBeNull();
  });
});
