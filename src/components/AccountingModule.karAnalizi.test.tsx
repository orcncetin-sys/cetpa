/**
 * AccountingModule.karAnalizi.test.tsx — GERÇEK `AccountingModule`: Gelir/Gider'in ay ay tablosu, başabaş, gelir tahmini ve müşteri
 * dökümü (şartname menü grup 3, MG5–MG6). Veri uydurmadır.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, fireEvent, render } from '@testing-library/react';
import AccountingModule from './AccountingModule';
import { formatInCurrency } from '../utils/currency';
import { exportCSV } from './accounting/shared';
import { koleksiyonAyarla, sifirla } from '../hooks/useArkaPlanIsi.testDuzenegi';

const istekler = vi.hoisted(() => [] as { yol: string; coz: (govde: unknown, durum?: number) => void }[]);
vi.mock('../lib/dbClient', async () => {
  const sahte = (await import('../hooks/useArkaPlanIsi.testDuzenegi')).dbClientSahtesi;
  return { ...sahte, getDocs: vi.fn(() => Promise.resolve({ docs: [] })), serverTimestamp: vi.fn(() => 'şimdi') };
});
vi.mock('../services/authFetch', () => ({
  authFetch: vi.fn((yol: string) => {
    if (!String(yol).startsWith('/api/reports/donem-kar-zarar')) return Promise.resolve(new Response('{}', { status: 200 }));
    return new Promise<Response>(tamam => {
      istekler.push({ yol: String(yol), coz: (govde, durum = 200) => tamam(new Response(JSON.stringify(govde), { status: durum })) });
    });
  }),
}));
vi.mock('./accounting/shared', async (asil) => ({ ...await asil<typeof import('./accounting/shared')>(), exportCSV: vi.fn() }));

const tl = (n: number) => formatInCurrency(n, 'TRY', undefined);
const otur = async () => { await act(async () => { for (let i = 0; i < 20; i++) await new Promise(r => setTimeout(r, 0)); }); };
const agac = (rol = 'Admin', oturum = true, okuyabilir = false, kurlar?: Record<string, number>) =>
  <AccountingModule orders={[]} currentLanguage="tr" isAuthenticated={oturum} okuyabilir={okuyabilir} userRole={rol} exchangeRates={kurlar}
    controlledTab="gelir" onControlledTabChange={() => {}} />;

const sifir = { toplam: 0, bilinen: 0, bilinmeyen: 0 };
const kalem = (smm: number, net: number) => ({
  smm, maliyetliSatisNeti: net, maliyetsizSatisNeti: 0, maliyetliSatir: net ? 1 : 0, maliyetsizSatir: 0, netiBilinmeyenSatir: 0,
  maliyetsizSatisIadesi: 0, okunamayanSatir: 0, faturasiz: { maliyet: 0, satir: 0, maliyetsizSatir: 0 },
});
/** `aylik` dolu: Temmuz (satış 500, maliyet 200, gider 50) ve Ağustos (1000, 600, 150). */
const AYLIK: Record<number, [number, number, number]> = { 7: [200, 500, 50], 8: [600, 1000, 150] };
const yanit = (ay = 8) => ({
  success: true,
  maliyet: {
    donem: kalem(AYLIK[ay]?.[0] ?? 0, AYLIK[ay]?.[1] ?? 0),
    aylik: Array.from({ length: 12 }, (_, i) => ({ ay: i + 1, ...kalem(AYLIK[i + 1]?.[0] ?? 0, AYLIK[i + 1]?.[1] ?? 0) })),
    sayaclar: { gunuOkunamayan: 0 },
  },
  gider: {
    donem: { toplam: { toplam: AYLIK[ay]?.[2] ?? 0, bilinen: 1, bilinmeyen: 0 }, kirilim: [], stokluMasraf: { adet: 0, tutar: sifir } },
    aylik: Array.from({ length: 12 }, (_, i) => ({ ay: i + 1, toplam: AYLIK[i + 1] ? { toplam: AYLIK[i + 1][2], bilinen: 1, bilinmeyen: 0 } : sifir })),
    tarihsiz: 0, cariDisi: { adet: 0, tutar: sifir }, demirbas: { adet: 0, tutar: sifir },
  },
  ayna: { stokHareketSayisi: 1, cariHareketSayisi: 1 },
});
const musteri = (kod: string, smm: number, net: number, ek: Record<string, number> = {}) => ({
  kod, faturaSayisi: 1, smm, maliyetliSatisNeti: net, maliyetsizSatisNeti: 0, maliyetliSatir: net ? 1 : 0, maliyetsizSatir: 0,
  netiBilinmeyenSatir: 0, maliyetsizSatisIadesi: 0, ...ek,
});
const MUSTERILER = [
  musteri('C-ORN-1', 300, 400, { maliyetsizSatir: 2, maliyetsizSatisNeti: 100 }),
  musteri('C-ORN-TED', 100, 400, { netiBilinmeyenSatir: 1, maliyetsizSatisIadesi: 3 }),
  musteri('', 200, 200),
  musteri('C-YOK', 0, 0, { maliyetsizSatir: 1, maliyetsizSatisNeti: 70 }),
];
const dokumlu = (musteriler: unknown = MUSTERILER, ay = 8) => {
  const y = yanit(ay);
  return { ...y, maliyet: { ...y.maliyet, kartlar: [{
    kod: 'ORN-STOK-1', ad: 'Örnek Ürün', smm: 600, maliyetliSatisNeti: 1000, maliyetsizSatisNeti: 0, maliyetliMiktar: 2, maliyetsizMiktar: 0,
    maliyetliSatir: 1, maliyetsizSatir: 0, netiBilinmeyenSatir: 0, maliyetsizSatisIadesi: 0, kapali: false,
    katmanlar: [], digerKatman: null, satislar: [], digerSatis: null,
  }], kartSayisi: 1, kartlarKesildi: false, ...(musteriler === null ? {} : { musteriler }) } };
};

const q = <T extends Element = Element>(s: string) => document.querySelector<T>(s);
const deger = (kart: string) => q(`[data-kart="${kart}"] [data-deger]`)?.textContent;
const sorgu = (i: number) => Object.fromEntries(new URLSearchParams(istekler[i].yol.split('?')[1]));
const coz = async (i: number, govde: unknown, durum?: number) => { istekler[i].coz(govde, durum); await otur(); };
const yaz = async (el: Element, value: string) => { fireEvent.change(el, { target: { value } }); await otur(); };
const dugme = (ad: string) => [...document.querySelectorAll('button')].find(b => b.textContent === ad)!;
const bas = async (ad: string) => { fireEvent.click(dugme(ad)); await otur(); };
const aySatiri = (ay: number) => [...document.querySelectorAll(`[data-ay="${ay}"] td`)].map(e => e.textContent);
const toplamSatiri = () => [...document.querySelectorAll('[data-ay-toplam] > *')].map(e => e.textContent);
const guncelAy = () => [...document.querySelectorAll('[aria-current="true"]')].filter(e => e.closest('[data-ay-ay]')).map(e => e.textContent);
const musteriSatirlari = () => [...document.querySelectorAll('[data-musteri-satiri]')].map(e => e.getAttribute('data-musteri-satiri'));
const musteriHucreleri = (kod: string) => [...document.querySelectorAll(`[data-musteri-satiri="${kod}"] td`)].map(e => e.textContent);
const fatura = (id: string, gun: string, matrah: number, sira: number) => ({ id, veri: {
  cha_tip: 0, cha_evrakno_seri: '', cha_evrakno_sira: sira, cha_tarihi: gun, cha_meblag: matrah * 1.2, matrah, kdvTutari: matrah * 0.2, oranSayisi: 1,
} });

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 7, 20));
  sifirla(); istekler.length = 0; vi.mocked(exportCSV).mockClear();
  koleksiyonAyarla('mikroFaturalar', [fatura('ornek-1', '2026-08-01', 1000, 1), fatura('ornek-2', '2026-07-01', 500, 2)]);
  koleksiyonAyarla('leads', [
    { id: 'l-1', veri: { name: 'Örnek Müşteri', mikroCariKod: 'C-ORN-1', type: 'Customer' } },
    { id: 'l-2', veri: { name: 'Örnek Tedarikçi', mikroCariKod: 'C-ORN-TED', type: 'Supplier' } },
  ]);
});
afterEach(() => vi.useRealTimers());

describe('AccountingModule · bölümler', () => {
  it('sıra: kartlar, döküm, yıllık grafik, ay ay tablo, kırılım tabloları, başabaş, gelir tahmini', async () => {
    render(agac());
    await otur();
    await coz(0, yanit());
    const dugumler = [q('[data-kart="net"]'), q('[data-kart-dokumu]'), [...document.querySelectorAll('h3')].find(h => h.textContent === '2026 Yıllık Gelir/Gider Grafiği'),
      q('[data-ay-ay]'), q('[data-gider-tablosu]'), q('[data-basabas]'), q('[data-tahmin]')] as Element[];
    for (let i = 1; i < dugumler.length; i++) {
      expect(dugumler[i - 1].compareDocumentPosition(dugumler[i]) & Node.DOCUMENT_POSITION_FOLLOWING, String(i)).toBeTruthy();
    }
  });
  it.each([['Admin', true, false], ['Manager', false, true]])('%s: bütün bölümler dolu; yeni bölümler istek atmaz', async (rol, oturum, okuyabilir) => {
    render(agac(rol, oturum, okuyabilir));
    await otur();
    await coz(0, yanit());
    expect(istekler).toHaveLength(1);
    expect(q('[data-ay-ay] h3')?.textContent).toBe('2026 ay ay kâr / zarar');
    expect([...document.querySelectorAll('[data-ay-ay] th[scope="col"]')].map(e => e.textContent))
      .toEqual(['Ay', 'Gelir', 'Maliyet', 'Brüt kâr', 'Brüt marj', 'Gider', 'Net', 'Net marj']);
    expect(aySatiri(8)).toEqual(['Ağustos', tl(1000), tl(600), tl(400), '%40,0', tl(150), tl(250), '%25,0']);
    expect(aySatiri(7)).toEqual(['Temmuz', tl(500), tl(200), tl(300), '%60,0', tl(50), tl(250), '%50,0']);
    expect(toplamSatiri()).toEqual(['Toplam', tl(1500), tl(800), tl(700), '%46,7', tl(200), tl(500), '%33,3']);
    const basabas = q('[data-basabas]')!.textContent;
    expect(basabas).toContain(`${tl(375)}Başabaş cirosu`);
    expect(basabas).toContain('%62,5Güvenlik marjı');
    expect(basabas).toContain('Yaklaşık 1 satış faturası');
    expect(basabas).toContain('Kâr bölgesinde');
    expect(basabas).toContain('Giderin tamamı sabit sayıldı.');
    expect(document.querySelectorAll('[data-tahmin-satiri]')).toHaveLength(3);
  });
  it('yetki yokken yeni bölümlerin hiçbiri çizilmez; geçersiz yılda yalnız tahmin kalır', async () => {
    const r = render(agac('Manager', false, false));
    await otur();
    expect([q('[data-ay-ay]'), q('[data-basabas]'), q('[data-tahmin]')]).toEqual([null, null, null]);
    r.unmount();
    render(agac());
    await otur();
    await yaz(q('input[type="number"]')!, '1999');
    expect([q('[data-ay-ay]'), q('[data-basabas]')]).toEqual([null, null]);
    expect(q('[data-tahmin]')).not.toBeNull();
  });
});

describe('AccountingModule · ay ay tablo', () => {
  it('ay düğmesi o ayı seçer, aralık modunu kapatır; kâr ve açık döküm isteği yenilenir', async () => {
    render(agac());
    await otur();
    await coz(0, yanit());
    expect(guncelAy()).toEqual(['Ağustos']);
    await bas('Göster');
    await coz(1, dokumlu());
    const tarihler = [...document.querySelectorAll<HTMLInputElement>('input[type="date"]')];
    await yaz(tarihler[0], '2026-07-01');
    await yaz(tarihler[1], '2026-08-20');
    expect(guncelAy()).toEqual([]);
    const once = istekler.length;
    await bas('Temmuz');
    expect(istekler.slice(once).map((_, i) => sorgu(once + i))).toEqual([
      { yil: '2026', ay: '7' }, { yil: '2026', ay: '7', kart: '1' },
    ]);
    expect(guncelAy()).toEqual(['Temmuz']);
    expect(q<HTMLSelectElement>('select')!.value).toBe('7');
  });
  it('yeni istek sürerken tablo aynı yılın son yanıtıyla yerinde kalır, kartlar «…»', async () => {
    render(agac());
    await otur();
    await coz(0, yanit());
    await bas('Temmuz');
    expect(deger('maliyet')).toBe('…');
    expect(aySatiri(8).slice(1, 4)).toEqual([tl(1000), tl(600), tl(400)]);
    expect(toplamSatiri()[2]).toBe(tl(800));
    expect(q('[data-basabas]')!.textContent).toContain('…Başabaş cirosu');
    expect(q('[data-basabas-cubugu]')).toBeNull();
  });
  it('başka yılın saklanan yanıtı gösterilmez: hücreler «…», gelir kalır', async () => {
    render(agac());
    await otur();
    await coz(0, yanit());
    await yaz(q('input[type="number"]')!, '2025');
    expect(aySatiri(8)).toEqual(['Ağustos', tl(0), '…', '…', '…', '…', '…', '…']);
    expect(toplamSatiri()).toEqual(['Toplam', tl(0), '…', '…', '…', '…', '…', '…']);
    expect(document.querySelectorAll('[data-ay]')).toHaveLength(12);
  });
  it('uç hata verirse sunucuya bağlı hücreler «—»; tahmin yine çizilir', async () => {
    render(agac());
    await otur();
    await coz(0, { error: 'yasak' }, 403);
    expect(aySatiri(8)).toEqual(['Ağustos', tl(1000), '—', '—', '—', '—', '—', '—']);
    expect(q('[data-basabas]')!.textContent).toContain('Başabaş noktası hesaplanamadı');
    expect(q('[data-basabas-cubugu]')).toBeNull();
    expect(document.querySelectorAll('[data-tahmin-satiri]')).toHaveLength(3);
  });
  it('seçili para birimine çevrilir; kur yoksa «—» (TL tutarı yabancı simgeyle basılmaz)', async () => {
    const r = render(agac('Admin', true, false, { USD: 40 }));
    await otur();
    await coz(0, yanit());
    await bas('$ USD');
    const usd = (n: number) => formatInCurrency(n, 'USD', { USD: 40 });
    expect(aySatiri(8)[1]).toBe(usd(1000));
    expect(q('[data-basabas]')!.textContent).toContain(`${usd(375)}Başabaş cirosu`);
    expect(q('[data-tahmin-satiri]')!.textContent).toContain('$');
    r.rerender(agac('Admin', true, false, {}));
    await otur();
    expect(aySatiri(8).slice(1, 4)).toEqual(['—', '—', '—']);
    for (const s of ['[data-basabas]', '[data-tahmin]']) expect(q(s)!.textContent).not.toMatch(/[$₺]/);
  });
});

describe('AccountingModule · müşteriye göre döküm', () => {
  const ac = async (musteriler: unknown = MUSTERILER) => {
    render(agac());
    await otur();
    await bas('Göster');
    await coz(1, dokumlu(musteriler));
  };

  it('ad tedarikçi tipli cariden de gelir; notlar, maliyetsiz pay ve kodsuz satır', async () => {
    await ac();
    expect(dugme('Karta göre').getAttribute('aria-pressed')).toBe('true');
    await bas('Müşteriye göre');
    expect(dugme('Müşteriye göre').getAttribute('aria-pressed')).toBe('true');
    expect(document.querySelector('[data-kart-satiri]')).toBeNull();
    expect(musteriSatirlari()).toEqual(['C-ORN-1', 'C-ORN-TED', '', 'C-YOK']);
    expect(musteriHucreleri('C-ORN-1').slice(1)).toEqual(['1', tl(400), tl(300), tl(100), '25,0']);
    expect(musteriHucreleri('C-ORN-1')[0]).toBe(`Örnek MüşteriC-ORN-12 satış satırının maliyeti hesaplanamadı (satış tutarı ${tl(100)})`);
    expect(musteriHucreleri('C-ORN-TED')[0]).toContain('Örnek TedarikçiC-ORN-TED');
    expect(musteriHucreleri('C-ORN-TED')[0]).toContain('1 satış satırının tutarı okunamadı3 satış iadesinin maliyeti bilinmiyor');
    expect(musteriHucreleri('')[0]).toBe('Müşterisi bulunamayan satış');
    // Yalnız maliyetsiz satışı olan müşteri: dört sayı bilinmiyor; adı yoksa kodu.
    expect(musteriHucreleri('C-YOK').slice(2)).toEqual(['—', '—', '—', '—']);
    expect(musteriHucreleri('C-YOK')[0]).toContain('C-YOKC-YOK');
  });
  it('arama adı ve kodsuz satırın metnini tarar; sıralamada kodsuz satır iki yönde de sonda', async () => {
    await ac();
    await bas('Müşteriye göre');
    const ara = q('[data-kart-dokumu] input[type="search"]')!;
    await yaz(ara, 'bulunamayan');
    expect(musteriSatirlari()).toEqual(['']);
    await yaz(ara, 'tedarik');
    expect(musteriSatirlari()).toEqual(['C-ORN-TED']);
    await yaz(ara, '');
    await bas('Müşteri');
    expect(musteriSatirlari()).toEqual(['C-YOK', 'C-ORN-1', 'C-ORN-TED', '']);
    await bas('Müşteri ↑');
    expect(musteriSatirlari()).toEqual(['C-ORN-TED', 'C-ORN-1', 'C-YOK', '']);
    await bas('Brüt kâr');
    expect(musteriSatirlari()).toEqual(['', 'C-ORN-1', 'C-ORN-TED', 'C-YOK']);
  });
  it('CSV: maliyetsiz pay yalnız son iki sütunda; bilinmeyen boş hücre; dosya adı dönemden', async () => {
    await ac();
    await bas('Müşteriye göre');
    await bas('Müşteriler CSV');
    const [ad, basliklar, satirlar] = vi.mocked(exportCSV).mock.calls[0];
    expect(ad).toBe('musteri-dokumu-2026-08.csv');
    expect(basliklar).toEqual(['Cari kodu', 'Müşteri', 'Fatura', 'Satış neti (TRY)', 'Maliyet (TRY)', 'Brüt kâr (TRY)', 'Marj %', 'Maliyetsiz satır', 'Maliyetsiz satış tutarı (TRY)']);
    expect(satirlar[0]).toEqual(['C-ORN-1', 'Örnek Müşteri', 1, 400, 300, 100, 25, 2, 100]);
    expect(satirlar[2]).toEqual(['', 'Müşterisi bulunamayan satış', 1, 200, 200, 0, 0, 0, 0]);
    expect(satirlar[3]).toEqual(['C-YOK', 'C-YOK', 1, '', '', '', '', 1, 70]);
  });
  it('aynı cari kodunda müşteri adı kazanır', async () => {
    koleksiyonAyarla('leads', [
      { id: 'l-1', veri: { name: 'Örnek Müşteri', mikroCariKod: 'C-ORN-1', type: 'Customer' } },
      { id: 'l-3', veri: { name: 'Aynı Kodlu Tedarikçi', mikroCariKod: 'C-ORN-1', type: 'Supplier' } },
    ]);
    await ac();
    await bas('Müşteriye göre');
    expect(musteriHucreleri('C-ORN-1')[0]).toContain('Örnek MüşteriC-ORN-1');
  });
  it('CSV tutarları seçili para birimine çevrilir; adet ve marj çevrilmez', async () => {
    render(agac('Admin', true, false, { USD: 40 }));
    await otur();
    await bas('Göster');
    await coz(1, dokumlu());
    await bas('$ USD');
    await bas('Müşteriye göre');
    await bas('Müşteriler CSV');
    const [, basliklar, satirlar] = vi.mocked(exportCSV).mock.calls[0];
    expect(basliklar[3]).toBe('Satış neti (USD)');
    expect(satirlar[0]).toEqual(['C-ORN-1', 'Örnek Müşteri', 1, 10, 7.5, 2.5, 25, 2, 2.5]);
  });
  it('dönem değişince geç gelen eski müşteri dökümü yazılmaz', async () => {
    await ac();
    await bas('Müşteriye göre');
    await bas('Temmuz');
    expect(musteriSatirlari()).toEqual([]);
    await bas('Ağustos');
    await coz(3, dokumlu([musteri('C-ESKI', 1, 2)], 7));
    expect(musteriSatirlari()).toEqual([]);
    await coz(5, dokumlu());
    expect(musteriSatirlari()).toHaveLength(4);
  });
  it.each([['alan yok (eski sunucu)', null], ['dizi değil', 'bozuk']])('`musteriler` %s: «Müşteriye göre» düğmesi yok, kart tablosu kalır', async (_ad, m) => {
    await ac(m);
    expect(dugme('Müşteriye göre')).toBeUndefined();
    expect(document.querySelector('[data-kart-satiri]')).not.toBeNull();
  });
});
