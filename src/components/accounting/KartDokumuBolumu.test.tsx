/**
 * KartDokumuBolumu.test.tsx — karta göre brüt kâr bölümü: durum metinleri, tablo, sıralama, arama, sayfa, ayrıntı, CSV, İngilizce.
 * `exportCSV` gözlenir. Veri uydurmadır.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render } from '@testing-library/react';
import KartDokumuBolumu from './KartDokumuBolumu';
import { exportCSV } from './shared';
import { formatInCurrency } from '../../utils/currency';
import type { KartDokumuProp } from '../../utils/muhasebe/kartDokumu';
import type { KartSatiri } from '../../server/rapor/donemKarZarar';

vi.mock('./shared', async (asil) => ({ ...await asil<typeof import('./shared')>(), exportCSV: vi.fn() }));

const tl = (n: number) => formatInCurrency(n, 'TRY', undefined);
const kart = (kod: string, ek: Partial<KartSatiri> = {}): KartSatiri => ({
  kod, ad: `Ürün ${kod}`, birim: 'ADET', smm: 600, maliyetliSatisNeti: 1000, maliyetsizSatisNeti: 0, maliyetliMiktar: 4,
  maliyetsizMiktar: 0, maliyetliSatir: 1, maliyetsizSatir: 0, netiBilinmeyenSatir: 0, maliyetsizSatisIadesi: 0, kapali: false,
  katmanlar: [], digerKatman: null, satislar: [], digerSatis: null, ...ek,
});
const ayrintili = kart('ORN-STOK-1', {
  katmanlar: [
    { tur: 'alis', tarih: '2026-03-05', seri: 'ORN', sira: '1', miktar: 2, maliyet: 400, belgeNo: 'ORN-BELGE-1', cariKod: 'ORN-CARI-1' },
    { tur: 'iade', tarih: '2026-03-07', seri: '', sira: '', miktar: 2, maliyet: 200 },
  ],
  digerKatman: { adet: 3, maliyet: 45 },
  satislar: [{ tarih: '2026-03-09', seri: 'ORN', sira: '9', miktar: 4, net: 1000, maliyet: 600 }],
  digerSatis: { adet: 2, net: 30, maliyet: 20 },
});
type Veri = Extract<KartDokumuProp['durum'], { tur: 'veri' }>;
const veri = (kartlar: KartSatiri[], ek: Partial<Veri> = {}): Veri => ({
  tur: 'veri', kartlar, kartSayisi: kartlar.length, kartlarKesildi: false,
  donem: {
    smm: 1000, maliyetliSatisNeti: 5000, maliyetsizSatisNeti: 0, maliyetliSatir: 1, maliyetsizSatir: 0, netiBilinmeyenSatir: 0,
    maliyetsizSatisIadesi: 0, okunamayanSatir: 0, faturasiz: { maliyet: 0, satir: 0, maliyetsizSatir: 0 },
  },
  ...ek,
});
const degistir = vi.fn();
const agac = (durum: KartDokumuProp['durum'], dil = 'tr', acik = true) =>
  <KartDokumuBolumu dokum={{ acik, degistir, durum }} currentLanguage={dil} paraBirimi="TRY" exchangeRates={undefined} donemAdi="2026-03" />;

const bolum = () => document.querySelector('[data-kart-dokumu]') as HTMLElement;
const metin = () => bolum().textContent ?? '';
const satirlar = () => [...document.querySelectorAll('[data-kart-satiri]')].map(e => e.getAttribute('data-kart-satiri'));
const satir = (kod: string) => document.querySelector(`[data-kart-satiri="${kod}"]`) as HTMLElement;
const hucreler = (kod: string) => [...satir(kod).querySelectorAll('td')].map(t => t.textContent);
const dugme = (ad: string | RegExp) => [...document.querySelectorAll('button')]
  .find(b => (typeof ad === 'string' ? b.textContent === ad : ad.test(b.textContent ?? '')))!;
const ayrintiDugmesi = (kod: string) => satir(kod).querySelector('button[aria-expanded]') as HTMLButtonElement;
const ayrinti = (kod: string) => document.querySelector(`[data-kart-ayrinti="${kod}"]`) as HTMLElement | null;
const tabloSatirlari = (el: Element) => [...el.querySelectorAll(':scope > tbody > tr')].map(r => [...r.querySelectorAll('td')].map(t => t.textContent));
const basliklar = () => [...bolum().querySelector('table')!.querySelectorAll(':scope > thead th')];

beforeEach(() => { degistir.mockClear(); vi.mocked(exportCSV).mockClear(); });

describe('KartDokumuBolumu · durumlar', () => {
  it('kapalıyken yalnız başlık ve «Göster»; «Gizle» kapatır', () => {
    const { rerender } = render(agac({ tur: 'yukleniyor' }, 'tr', false));
    expect(metin()).toBe('Karta göre brüt kârGöster');
    fireEvent.click(dugme('Göster'));
    expect(degistir).toHaveBeenLastCalledWith(true);
    rerender(agac({ tur: 'yukleniyor' }));
    fireEvent.click(dugme('Gizle'));
    expect(degistir).toHaveBeenLastCalledWith(false);
  });
  it('yükleniyor / alınamadı / boş', () => {
    const { rerender } = render(agac({ tur: 'yukleniyor' }));
    expect(metin()).toContain('Kart dökümü yükleniyor…');
    rerender(agac({ tur: 'hata' }));
    expect(metin()).toContain('Kart dökümü alınamadı');
    rerender(agac(veri([])));
    expect(metin()).toBe('Karta göre brüt kârGizleBu dönemde satışı olan kart yok.');
  });
  it('özet dönem toplamından; kesik liste satırı', () => {
    const { rerender } = render(agac(veri([kart('ORN-STOK-1')])));
    expect(metin()).toContain(`1 kart · maliyeti bilinen satışlarda brüt kâr: ${tl(4000)}`);
    expect(metin()).not.toContain('gösteriliyor');
    rerender(agac(veri([kart('ORN-STOK-1')], { kartSayisi: 612, kartlarKesildi: true })));
    expect(metin()).toContain(`612 kart · maliyeti bilinen satışlarda brüt kâr: ${tl(4000)}`);
    expect(metin()).toContain('Toplam 612 karttan 500\'ü gösteriliyor (önce brüt kârı en düşük olanlar). Sıralama, arama ve dışa aktarım yalnız bu 500 kartı kapsar.');
  });
  it('maliyeti bilinen satış yokken özet brüt kârı «—» basar', () => {
    const v = veri([kart('ORN-STOK-1')]);
    render(agac({ ...v, donem: { ...v.donem, smm: 0, maliyetliSatisNeti: 0, maliyetliSatir: 0 } }));
    expect(metin()).toContain('1 kart · maliyeti bilinen satışlarda brüt kâr: —');
  });
});

describe('KartDokumuBolumu · tablo', () => {
  it('satır hücreleri, eksi brüt kâr kırmızı, not satırları', () => {
    render(agac(veri([kart('ORN-STOK-1'), kart('ORN-STOK-2', { smm: 1200 }), kart('ORN-STOK-3', {
      ad: undefined, smm: 0, maliyetliSatisNeti: 0, maliyetliMiktar: 0, maliyetliSatir: 0, maliyetsizSatir: 2, maliyetsizSatisNeti: 90,
      maliyetsizMiktar: 3, netiBilinmeyenSatir: 1, maliyetsizSatisIadesi: 4, kapali: true,
    })])));
    expect(hucreler('ORN-STOK-1')).toEqual(['ORN-STOK-1', 'Ürün ORN-STOK-1', '4 ADET', tl(1000), tl(600), tl(400), '40,0', tl(250), tl(150)]);
    expect(satir('ORN-STOK-1').querySelectorAll('td')[5].className).toContain('text-green-600');
    expect(satir('ORN-STOK-2').querySelectorAll('td')[5].className).toContain('text-red-600');
    expect(hucreler('ORN-STOK-3').slice(1)).toEqual(Array(8).fill('—'));
    expect([...satir('ORN-STOK-3').querySelectorAll('p')].map(p => p.textContent)).toEqual([
      `2 satış satırının maliyeti hesaplanamadı (satış tutarı ${tl(90)}, miktar 3)`,
      '1 satış satırının tutarı okunamadı',
      '4 satış iadesinin maliyeti bilinmiyor',
      'Bu kartta okunamayan ya da sınıflanamayan hareket var; maliyet hesaplanmıyor.',
    ]);
  });
  it('başlık düğmesi: artan, azalan, sunucu sırası; aria-sort; başka başlık artandan', () => {
    render(agac(veri([kart('B', { smm: 1 }), kart('C', { smm: 3 }), kart('A', { smm: 2 })])));
    const siralar = () => basliklar().map(t => t.getAttribute('aria-sort'));
    expect(basliklar()).toHaveLength(9);
    expect(siralar()).toEqual(Array(9).fill(null));
    fireEvent.click(dugme(/^Maliyet/));
    expect(satirlar()).toEqual(['B', 'A', 'C']);
    expect(siralar()[4]).toBe('ascending');
    fireEvent.click(dugme(/^Maliyet/));
    expect(satirlar()).toEqual(['C', 'A', 'B']);
    expect(siralar()[4]).toBe('descending');
    fireEvent.click(dugme(/^Maliyet/));
    expect(satirlar()).toEqual(['B', 'C', 'A']);
    expect(siralar()).toEqual(Array(9).fill(null));
    fireEvent.click(dugme(/^Maliyet/));
    fireEvent.click(dugme(/^Maliyet/));
    fireEvent.click(dugme(/^Stok kodu/));
    expect(satirlar()).toEqual(['A', 'B', 'C']);
    expect(siralar()[0]).toBe('ascending');
    expect(siralar()[4]).toBeNull();
  });
  it('50 satır, «Daha fazla göster» 50 artırır; arama ve sıralama sayfayı başa alır', () => {
    render(agac(veri(Array.from({ length: 120 }, (_, i) => kart(`ORN-${String(i).padStart(3, '0')}`)))));
    expect(satirlar()).toHaveLength(50);
    fireEvent.click(dugme('Daha fazla göster (70 kaldı)'));
    expect(satirlar()).toHaveLength(100);
    fireEvent.click(dugme(/^Stok kodu/));
    expect(satirlar()).toHaveLength(50);
    fireEvent.click(dugme('Daha fazla göster (70 kaldı)'));
    fireEvent.change(bolum().querySelector('input[type="search"]')!, { target: { value: 'orn-0' } });
    expect(satirlar()).toHaveLength(50);
    fireEvent.change(bolum().querySelector('input[type="search"]')!, { target: { value: 'orn-11' } });
    expect(satirlar()).toHaveLength(10);
    expect(dugme(/Daha fazla/)).toBeUndefined();
  });
  it('ayrıntı: düğme bir basışta bir kez çevirir; satır da çevirir; ayrıntıya basınca kapanmaz; sıralamada açık kalır', () => {
    render(agac(veri([ayrintili, kart('ORN-STOK-2')])));
    const acikMi = () => ayrintiDugmesi('ORN-STOK-1').getAttribute('aria-expanded');
    expect([acikMi(), ayrinti('ORN-STOK-1')]).toEqual(['false', null]);
    fireEvent.click(ayrintiDugmesi('ORN-STOK-1'));
    expect(acikMi()).toBe('true');
    fireEvent.click(ayrintiDugmesi('ORN-STOK-1'));
    expect(acikMi()).toBe('false');
    fireEvent.click(satir('ORN-STOK-1'));
    expect(acikMi()).toBe('true');
    fireEvent.click(ayrinti('ORN-STOK-1')!.querySelector('td')!);
    expect(acikMi()).toBe('true');
    fireEvent.click(dugme(/^Stok kodu/));
    fireEvent.change(bolum().querySelector('input[type="search"]')!, { target: { value: 'STOK-1' } });
    expect(acikMi()).toBe('true');
    fireEvent.click(satir('ORN-STOK-1'));
    expect(ayrinti('ORN-STOK-1')).toBeNull();
  });
  it('ayrıntı: katman ve satış tabloları, iade etiketi, kalanlar ve sabit not', () => {
    render(agac(veri([ayrintili])));
    fireEvent.click(satir('ORN-STOK-1'));
    const el = ayrinti('ORN-STOK-1')!;
    const [katmanlar, satislar] = [...el.querySelectorAll('table')];
    expect(tabloSatirlari(katmanlar)).toEqual([
      ['05.03.2026', 'ORN1', 'ORN-BELGE-1', 'ORN-CARI-1', '2 ADET', tl(200), tl(400)],
      ['07.03.2026satış iadesi evrakı; maliyeti önceki satışın birim maliyetidir, alış kaydı değildir', '—', '—', '—', '2 ADET', tl(100), tl(200)],
      [`+ 3 katman daha: ${tl(45)}`],
    ]);
    expect(tabloSatirlari(satislar)).toEqual([
      ['09.03.2026', 'ORN9', '4', tl(1000), tl(600), tl(400), tl(250), tl(150)],
      [`+ 2 satış daha: net ${tl(30)}, maliyet ${tl(20)}`],
    ]);
    expect(el.textContent).toContain('Miktar Mikro\'nun ana birimindedir. Birim maliyet satış fiyatından çok yüksekse alış kaydı koli fiyatıyla ya da yanlış birimle girilmiş olabilir; faturadaki adetle karşılaştırın.');
  });
  it('katmanı ve satışı olmayan kartta yalnız «yok» metni; satış tablosu çizilmez', () => {
    render(agac(veri([kart('ORN-STOK-1', { satislar: [] })])));
    fireEvent.click(satir('ORN-STOK-1'));
    expect(ayrinti('ORN-STOK-1')!.textContent).toContain('Tüketilen giriş katmanı yok.');
    expect(ayrinti('ORN-STOK-1')!.querySelectorAll('table')).toHaveLength(0);
  });
  it('iki CSV: süzülmüş ve sıralanmış listenin tamamı, dosya adları', () => {
    render(agac(veri(Array.from({ length: 60 }, (_, i) => kart(`ORN-${String(i).padStart(3, '0')}`, { katmanlar: ayrintili.katmanlar })))));
    fireEvent.click(dugme(/^Stok kodu/));
    fireEvent.click(dugme(/^Stok kodu/));
    fireEvent.click(dugme('Kartlar CSV'));
    fireEvent.click(dugme('Katmanlar CSV'));
    const [kartlar, katmanlar] = vi.mocked(exportCSV).mock.calls;
    expect([kartlar[0], katmanlar[0]]).toEqual(['kart-dokumu-2026-03.csv', 'kart-katmanlari-2026-03.csv']);
    expect(kartlar[2]).toHaveLength(60);
    expect(kartlar[2][0][0]).toBe('ORN-059');
    expect(katmanlar[2]).toHaveLength(120);
    fireEvent.change(bolum().querySelector('input[type="search"]')!, { target: { value: 'orn-05' } });
    fireEvent.click(dugme('Kartlar CSV'));
    expect(vi.mocked(exportCSV).mock.calls[2][2]).toHaveLength(10);
  });
  it('CSV seçili para birimiyle yazılır; kur yokken para hücreleri boş', () => {
    render(<KartDokumuBolumu dokum={{ acik: true, degistir, durum: veri([ayrintili]) }} currentLanguage="tr" paraBirimi="USD" exchangeRates={undefined} donemAdi="2026-03" />);
    fireEvent.click(dugme('Kartlar CSV'));
    fireEvent.click(dugme('Katmanlar CSV'));
    const [kartlar, katmanlar] = vi.mocked(exportCSV).mock.calls;
    expect(kartlar[1]).toContain('Satış neti (USD)');
    expect(katmanlar[1].join(';')).toContain('(USD)');
    expect(kartlar[2][0][4]).toBe('');
  });
  it('İngilizce metinler', () => {
    render(agac(veri([ayrintili], { kartSayisi: 612, kartlarKesildi: true }), 'en'));
    fireEvent.click(satir('ORN-STOK-1'));
    for (const m of ['Gross profit by stock card', 'Hide', 'Stock code', 'Cards: 612', 'Consumed stock layers', 'Lowest-profit sales', 'Cards CSV', 'Layers CSV', 'sales return document'])
      expect(metin()).toContain(m);
    expect(metin()).not.toMatch(/Gizle|Stok kodu|katman|Kartlar/);
  });
});

describe('KartDokumuBolumu · evrak numarasından fatura', () => {
  const onEvrakAc = vi.fn();
  const kartli = kart('ORN-STOK-1', {
    katmanlar: [
      { tur: 'alis', tarih: '2026-03-05', seri: 'ORN', sira: '1', miktar: 2, maliyet: 400, belgeNo: 'ORN-BELGE-1', cariKod: 'ORN-CARI-1' },
      { tur: 'iade', tarih: '2026-03-07', seri: '', sira: '2', miktar: 2, maliyet: 200 },
      { tur: 'alis', tarih: '2026-03-08', seri: 'ORN', sira: '', miktar: 1, maliyet: 100, belgeNo: 'ORN-BELGE-3' },
    ],
    satislar: [
      { tarih: '2026-03-09', seri: 'ORN', sira: '9', miktar: 4, net: 1000, maliyet: 600 },
      { tarih: '2026-03-10', seri: '', sira: '', miktar: 1, net: 10, maliyet: 5 },
    ],
  });
  const ac = (bagli: boolean) => {
    onEvrakAc.mockClear();
    render(<KartDokumuBolumu dokum={{ acik: true, degistir, durum: veri([kartli]) }} currentLanguage="tr" paraBirimi="TRY"
      exchangeRates={undefined} donemAdi="2026-03" onEvrakAc={bagli ? onEvrakAc : undefined} />);
    fireEvent.click(satir('ORN-STOK-1'));
    return ayrinti('ORN-STOK-1')!;
  };
  const dugmeler = (el: Element) => [...el.querySelectorAll('button')];
  const bas = (el: Element, ad: string) => fireEvent.click(dugmeler(el).find(x => x.textContent === ad)!);

  it('yalnız numarası olan evraklar düğme; belge no yoksa «—» düz metin', () => {
    const el = ac(true);
    expect(dugmeler(el).map(x => x.textContent)).toEqual(['ORN1', 'ORN-BELGE-1', '2', 'ORN9']);
    expect(dugmeler(el).map(x => [x.type, x.className])).toEqual(Array(4).fill(['button', 'text-brand hover:underline font-medium']));
  });
  it('katman, belge no, iade ve satış doğru yön ve ek bilgiyle açar; kart açık kalır', () => {
    const el = ac(true);
    const katman = [{ seri: 'ORN', sira: '1', yon: 'gelen' }, { tarih: '2026-03-05', cariKod: 'ORN-CARI-1', belgeNo: 'ORN-BELGE-1' }];
    bas(el, 'ORN1');
    bas(el, 'ORN-BELGE-1');
    bas(el, '2');
    bas(el, 'ORN9');
    expect(onEvrakAc.mock.calls).toEqual([
      katman, katman,
      [{ seri: '', sira: '2', yon: 'gelen' }, { tarih: '2026-03-07', cariKod: undefined, belgeNo: undefined }],
      [{ seri: 'ORN', sira: '9', yon: 'giden' }, { tarih: '2026-03-09' }],
    ]);
    expect(ayrinti('ORN-STOK-1')).not.toBeNull();
  });
  it('pencere bağlı değilse düğme yok, metinler aynı', () => {
    const bagli = ac(true).textContent;
    document.body.innerHTML = '';
    const el = ac(false);
    expect(dugmeler(el)).toEqual([]);
    expect(el.textContent).toBe(bagli);
  });
});

describe('KartDokumuBolumu · müşteri CSV', () => {
  it('50 satır görünürken CSV süzülenlerin tamamını alır', () => {
    const musteriler = Array.from({ length: 51 }, (_, i) => ({
      kod: `ORN-CARI-${i}`, faturaSayisi: 1, smm: 600, maliyetliSatisNeti: 1000, maliyetsizSatisNeti: 0,
      maliyetliSatir: 1, maliyetsizSatir: 0, netiBilinmeyenSatir: 0, maliyetsizSatisIadesi: 0,
    }));
    render(agac(veri([ayrintili], { musteriler })));
    fireEvent.click(dugme('Müşteriye göre'));
    expect(document.querySelectorAll('[data-musteri-satiri]')).toHaveLength(50);
    fireEvent.click(dugme('Müşteriler CSV'));
    expect(vi.mocked(exportCSV).mock.calls[0][2]).toHaveLength(51);
  });
});
