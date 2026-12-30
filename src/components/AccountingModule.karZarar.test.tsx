/**
 * AccountingModule.karZarar.test.tsx — GERÇEK `AccountingModule`: Gelir/Gider sekmesi kâr ucuna ne zaman, hangi dönemle gider ve
 * yanıt kartlara / grafiğe nasıl ulaşır (şartname kar-zarar v3.1 EK1, EK4). Veri uydurmadır.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, fireEvent, render } from '@testing-library/react';
import AccountingModule from './AccountingModule';
import { donemKari } from '../utils/muhasebe/donemKari';
import { formatInCurrency } from '../utils/currency';
import { exportCSV } from './accounting/shared';
import { koleksiyonAyarla, sifirla } from '../hooks/useArkaPlanIsi.testDuzenegi';

const UC = '/api/reports/donem-kar-zarar';
const istekler = vi.hoisted(() => [] as { yol: string; coz: (govde: unknown, durum?: number) => void; kopar: () => void }[]);
vi.mock('../lib/dbClient', async () => {
  const sahte = (await import('../hooks/useArkaPlanIsi.testDuzenegi')).dbClientSahtesi;
  return { ...sahte, getDocs: vi.fn(() => Promise.resolve({ docs: [] })), serverTimestamp: vi.fn(() => 'şimdi') };
});
vi.mock('../services/authFetch', () => ({
  authFetch: vi.fn((yol: string) => {
    if (!String(yol).startsWith('/api/reports/donem-kar-zarar')) return Promise.resolve(new Response('{}', { status: 200 }));
    return new Promise<Response>((tamam, red) => {
      istekler.push({ yol: String(yol), coz: (govde, durum = 200) => tamam(new Response(JSON.stringify(govde), { status: durum })), kopar: () => red(new Error('ağ')) });
    });
  }),
}));
vi.mock('./accounting/shared', async (asil) => ({ ...await asil<typeof import('./accounting/shared')>(), exportCSV: vi.fn() }));
// Birleşim GERÇEK; yalnız aldığı sunucu durumu gözlenir.
vi.mock('../utils/muhasebe/donemKari', async (asil) => {
  const g = await asil<typeof import('../utils/muhasebe/donemKari')>();
  return { ...g, donemKari: vi.fn(g.donemKari) };
});

const simdi = new Date();
const YIL = simdi.getFullYear();
const AY = simdi.getMonth() + 1;
const AY2 = AY === 1 ? 2 : 1;
const gun = `${YIL}-${String(AY).padStart(2, '0')}-01`;
const tl = (n: number) => formatInCurrency(n, 'TRY', undefined);
const otur = async () => { await act(async () => { for (let i = 0; i < 20; i++) await new Promise(r => setTimeout(r, 0)); }); };
const agac = (sekme = 'gelir', rol = 'Admin', oturum = true) =>
  <AccountingModule orders={[]} currentLanguage="tr" isAuthenticated={oturum} userRole={rol} controlledTab={sekme} onControlledTabChange={() => {}} />;

const sifir = { toplam: 0, bilinen: 0, bilinmeyen: 0 };
const kalem = (smm: number) => ({
  smm, maliyetliSatisNeti: 1000, maliyetsizSatisNeti: 0, maliyetliSatir: 1, maliyetsizSatir: 0, netiBilinmeyenSatir: 0,
  maliyetsizSatisIadesi: 0, okunamayanSatir: 0, faturasiz: { maliyet: 0, satir: 0, maliyetsizSatir: 0 },
});
const yanit = (smm: number) => ({
  success: true,
  maliyet: { donem: kalem(smm), aylik: [], sayaclar: { gunuOkunamayan: 0 } },
  gider: {
    donem: { toplam: { toplam: 150, bilinen: 1, bilinmeyen: 0 }, kirilim: [], stokluMasraf: { adet: 0, tutar: sifir } },
    aylik: Array.from({ length: 12 }, (_, i) => ({ ay: i + 1, toplam: i + 1 === AY ? { toplam: 150, bilinen: 1, bilinmeyen: 0 } : sifir })),
    tarihsiz: 0, cariDisi: { adet: 0, tutar: sifir },
  },
  ayna: { stokHareketSayisi: 1, cariHareketSayisi: 1 },
});

const deger = (kart: string) => document.querySelector(`[data-kart="${kart}"] [data-deger]`)?.textContent;
const sorgu = (i: number) => Object.fromEntries(new URLSearchParams(istekler[i].yol.split('?')[1]));
const tarihler = () => [...document.querySelectorAll<HTMLInputElement>('input[type="date"]')];
const yaz = async (el: Element, value: string) => { fireEvent.change(el, { target: { value } }); await otur(); };
const aySec = () => document.querySelector('select') as HTMLSelectElement;
const yilKutusu = () => document.querySelector('input[type="number"]') as HTMLInputElement;
const coz = async (i: number, govde: unknown, durum?: number) => { istekler[i].coz(govde, durum); await otur(); };

beforeEach(() => {
  sifirla(); istekler.length = 0; vi.mocked(donemKari).mockClear();
  koleksiyonAyarla('mikroFaturalar', [{ id: 'ornek-1', veri: {
    cha_tip: 0, cha_evrakno_seri: '', cha_evrakno_sira: 1, cha_tarihi: gun, cha_meblag: 1200, matrah: 1000, kdvTutari: 200, oranSayisi: 1,
  } }]);
});

describe('AccountingModule · kâr ucu bağlanışı', () => {
  it('Gelir/Gider\'de ay modu isteği; yanıt kartlara ve grafiğe ulaşır', async () => {
    render(agac());
    await otur();
    expect(istekler).toHaveLength(1);
    expect(istekler[0].yol.startsWith(`${UC}?`)).toBe(true);
    expect(sorgu(0)).toEqual({ yil: String(YIL), ay: String(AY) });
    expect([deger('gelir'), deger('maliyet'), deger('net')]).toEqual([tl(1000), '…', '…']);
    await coz(0, yanit(600));
    expect(['gelir', 'maliyet', 'brut', 'gider', 'net'].map(deger)).toEqual([tl(1000), tl(600), tl(400), tl(150), tl(250)]);
    const basliklar = [...document.querySelectorAll('[title]')].map(e => e.getAttribute('title'));
    expect(basliklar.filter(b => b === 'Gider: ₺150,00')).toHaveLength(1);
  });
  it('grafik tavanı BİRLEŞİK diziden: en büyük değer Mikro gideriyse çubuklar ona göre ölçeklenir', async () => {
    render(agac());
    await otur();
    const y = yanit(600);
    y.gider.aylik[AY - 1].toplam = { toplam: 4000, bilinen: 1, bilinmeyen: 0 };
    await coz(0, y);
    const yukseklik = (baslik: string) => document.querySelector<HTMLElement>(`[title="${baslik}"]`)?.style.height;
    expect([yukseklik('Gider: ₺4.000,00'), yukseklik('Gelir: ₺1.000,00')]).toEqual(['100%', '25%']);
  });
  it('başka sekmede istek yok', async () => {
    render(agac('yevmiye'));
    await otur();
    expect(istekler).toHaveLength(0);
  });
  it.each([['Manager', false], ['Sales', true], ['Admin', false]])('%s (oturum %s): uç ÇAĞRILMAZ, dört kart «—»', async (rol, oturum) => {
    render(agac('gelir', rol, oturum));
    await otur();
    expect(istekler).toHaveLength(0);
    expect(['maliyet', 'brut', 'gider', 'net'].map(deger)).toEqual(['—', '—', '—', '—']);
  });
  it('yıl aralık dışıysa istek yok', async () => {
    render(agac());
    await otur();
    await yaz(yilKutusu(), '1999');
    await yaz(yilKutusu(), String(YIL + 1));
    expect(istekler).toHaveLength(1);
    expect(deger('maliyet')).toBe('—');
    await yaz(yilKutusu(), '2000');
    expect(sorgu(1).yil).toBe('2000');
  });
  it('`yok` sebebinin önceliği: yetki, yıl, aralık (yalnız aralık sebebinin neden satırı vardır)', async () => {
    const sebep = () => vi.mocked(donemKari).mock.calls[vi.mocked(donemKari).mock.calls.length - 1][1];
    const { rerender } = render(agac());
    await otur();
    const tersAralik = async () => { await yaz(tarihler()[0], gun); await yaz(tarihler()[1], `${YIL - 1}-01-01`); };
    await tersAralik();
    expect(sebep()).toEqual({ tur: 'yok', sebep: 'aralik' });
    await yaz(yilKutusu(), '1999');                                  // yıl değişimi aralık modunu kapatır; yeniden açılır
    await yaz(tarihler()[1], `${YIL - 2}-01-01`);
    expect(sebep()).toEqual({ tur: 'yok', sebep: 'yil' });
    rerender(agac('gelir', 'Manager', false));            // Müdür'de sayfa oturumu yanlış geçirir
    await otur();
    expect(sebep()).toEqual({ tur: 'yok', sebep: 'yetki' });
  });
  it('tek uç doluyken ay modu; iki uç doluyken from / to; ters aralıkta istek yok', async () => {
    render(agac());
    await otur();
    await yaz(tarihler()[0], gun);
    expect(istekler).toHaveLength(1);
    expect(deger('maliyet')).toBe('…');
    expect(document.querySelector('[data-neden="gecersizAralik"]')).toBeNull();
    await yaz(tarihler()[1], gun);
    expect(sorgu(1)).toEqual({ yil: String(YIL), ay: String(AY), from: gun, to: gun });
    await yaz(tarihler()[1], `${YIL - 1}-01-01`);
    expect(istekler).toHaveLength(2);
    expect(deger('maliyet')).toBe('—');
    expect(document.querySelector('[data-neden="gecersizAralik"]')?.textContent).toBe('geçersiz tarih aralığı');
    await yaz(aySec(), String(AY2));                                 // ay seçilince aralık modu kapanır, tarihler state'te kalır
    await yaz(tarihler()[1], gun);
    await yaz(aySec(), String(AY));
    expect(sorgu(istekler.length - 1)).toEqual({ yil: String(YIL), ay: String(AY) });
  });
  it('dönem değişince eski veri gösterilmez (ilk çizimde bile); geç gelen eski yanıt yeni dönemi ezmez', async () => {
    render(agac());
    await otur();
    await coz(0, yanit(600));
    vi.mocked(donemKari).mockClear();
    await yaz(aySec(), String(AY2));
    expect(vi.mocked(donemKari).mock.calls.length).toBeGreaterThan(0);
    expect(vi.mocked(donemKari).mock.calls.map(c => c[1].tur)).not.toContain('veri');
    expect(deger('maliyet')).toBe('…');
    await yaz(aySec(), String(AY));
    expect(istekler).toHaveLength(3);
    await yaz(aySec(), String(AY2));
    await coz(3, yanit(222));
    await coz(1, yanit(111));
    await coz(2, yanit(333));
    expect(deger('maliyet')).toBe(tl(222));
  });
  it('sekmeden çıkıp dönünce yeniden istenir', async () => {
    const { rerender } = render(agac());
    await otur();
    await coz(0, yanit(600));
    rerender(agac('yevmiye'));
    await otur();
    rerender(agac());
    await otur();
    expect(istekler).toHaveLength(2);
    expect(deger('maliyet')).toBe('…');
  });
  it.each([
    ['403', (i: number) => coz(i, { error: 'yasak' }, 403)],
    ['başarısız gövde', (i: number) => coz(i, { success: false })],
    ['eksik gövde', (i: number) => coz(i, { success: true })],
    ['ağ hatası', async (i: number) => { istekler[i].kopar(); await otur(); }],
  ])('%s → dört kart «—» ve «alınamadı»', async (_ad, bitir) => {
    render(agac());
    await otur();
    await bitir(0);
    expect(['maliyet', 'brut', 'gider', 'net'].map(deger)).toEqual(['—', '—', '—', '—']);
    expect(document.querySelector('[data-neden="alinamadi"]')).not.toBeNull();
  });
});

describe('AccountingModule · karta göre döküm isteği', () => {
  const kartli = (smm: number, kod = 'ORN-STOK-1') => {
    const y = yanit(smm);
    return { ...y, maliyet: { ...y.maliyet, kartlar: [{
      kod, ad: 'Örnek Ürün', smm, maliyetliSatisNeti: 1000, maliyetsizSatisNeti: 0, maliyetliMiktar: 2, maliyetsizMiktar: 0,
      maliyetliSatir: 1, maliyetsizSatir: 0, netiBilinmeyenSatir: 0, maliyetsizSatisIadesi: 0, kapali: false,
      katmanlar: [], digerKatman: null, satislar: [], digerSatis: null,
    }], kartSayisi: 1, kartlarKesildi: false } };
  };
  const bolum = () => document.querySelector('[data-kart-dokumu]');
  const bas = async (ad: string) => {
    fireEvent.click([...document.querySelectorAll('button')].find(b => b.textContent === ad)!);
    await otur();
  };
  const satirlar = () => [...document.querySelectorAll('[data-kart-satiri]')].map(e => e.getAttribute('data-kart-satiri'));

  it('bölüm kapalı başlar ve istek atmaz; «Göster» `kart=1` ile ister, «Gizle» istemez', async () => {
    render(agac());
    await otur();
    expect(bolum()?.textContent).toBe('Karta göre brüt kârGöster');
    await coz(0, yanit(600));
    expect(istekler).toHaveLength(1);
    await bas('Göster');
    expect(istekler).toHaveLength(2);
    expect(sorgu(1)).toEqual({ yil: String(YIL), ay: String(AY), kart: '1' });
    expect(bolum()?.textContent).toContain('Kart dökümü yükleniyor…');
    await coz(1, kartli(600));
    expect(satirlar()).toEqual(['ORN-STOK-1']);
    expect(deger('maliyet')).toBe(tl(600));
    await bas('Gizle');
    expect(istekler).toHaveLength(2);
    expect(satirlar()).toEqual([]);
    const cizilen: Node[] = [];
    const gozlem = new MutationObserver(k => k.forEach(m => cizilen.push(...m.addedNodes)));
    gozlem.observe(document.body, { childList: true, subtree: true });
    await bas('Göster');
    gozlem.disconnect();
    // Kapatmadan önceki döküm yeniden açılışta bir an bile çizilmez.
    expect(cizilen.filter(n => n instanceof Element && n.querySelector('[data-kart-satiri]'))).toEqual([]);
    expect(istekler).toHaveLength(3);
    expect(bolum()?.textContent).toContain('Kart dökümü yükleniyor…');
  });
  it.each([['Manager', false], ['Sales', true], ['Admin', false]])('%s (oturum %s): bölüm yok', async (rol, oturum) => {
    render(agac('gelir', rol, oturum));
    await otur();
    expect(bolum()).toBeNull();
    expect(istekler).toHaveLength(0);
  });
  it('geçersiz yılda ve ters aralıkta bölüm yok, istek yok', async () => {
    render(agac());
    await otur();
    await bas('Göster');
    await yaz(yilKutusu(), '1999');
    expect(bolum()).toBeNull();
    expect(istekler).toHaveLength(2);
    await yaz(yilKutusu(), String(YIL));
    expect(bolum()).not.toBeNull();
    await yaz(tarihler()[0], gun);
    await yaz(tarihler()[1], gun);
    const onceki = istekler.length;
    await yaz(tarihler()[1], `${YIL - 1}-01-01`);
    expect(bolum()).toBeNull();
    expect(istekler).toHaveLength(onceki);
  });
  it.each([
    ['403', (i: number) => coz(i, { error: 'yasak' }, 403)],
    ['403, gövde başarılı görünse de', (i: number) => coz(i, kartli(1), 403)],
    ['`kartlar` alanı olmayan 200', (i: number) => coz(i, yanit(600))],
    ['`donem` alanı olmayan 200', (i: number) => coz(i, { success: true, maliyet: { kartlar: [] } })],
    ['başarısız gövde', (i: number) => coz(i, { ...kartli(1), success: false })],
    ['ağ hatası', async (i: number) => { istekler[i].kopar(); await otur(); }],
  ])('%s → «Kart dökümü alınamadı»', async (_ad, bitir) => {
    render(agac());
    await otur();
    await bas('Göster');
    await bitir(1);
    expect(bolum()?.textContent).toContain('Kart dökümü alınamadı');
    expect(satirlar()).toEqual([]);
  });
  it('dönem değişince yeniden istenir, açık satır kapanır, eski yanıt yazılmaz', async () => {
    render(agac());
    await otur();
    await bas('Göster');
    await coz(1, kartli(600));
    await bas('ORN-STOK-1');
    expect(document.querySelector('[data-kart-ayrinti]')).not.toBeNull();
    await yaz(aySec(), String(AY2));
    expect(satirlar()).toEqual([]);
    expect(sorgu(3)).toEqual({ yil: String(YIL), ay: String(AY2), kart: '1' });
    await yaz(aySec(), String(AY));
    await coz(3, kartli(1, 'ORN-ESKİ'));
    expect(satirlar()).toEqual([]);
    await yaz(aySec(), String(AY2));
    await coz(7, kartli(600));
    await coz(5, kartli(1, 'ORN-ESKİ'));                              // güncel yanıttan SONRA gelen eski yanıt
    expect(satirlar()).toEqual(['ORN-STOK-1']);
    expect(document.querySelector('[data-kart-ayrinti]')).toBeNull();
  });
  it('sekmeden çıkıp dönünce bölüm açık kalır ve döküm yeniden istenir', async () => {
    const { rerender } = render(agac());
    await otur();
    await bas('Göster');
    await coz(1, kartli(600));
    rerender(agac('yevmiye'));
    await otur();
    rerender(agac());
    await otur();
    expect(istekler.slice(2).map((_, i) => sorgu(i + 2).kart ?? '')).toEqual(['', '1']);
    expect(bolum()?.textContent).toContain('Kart dökümü yükleniyor…');
  });
  it('CSV dosya adı seçili dönemden: ay ve aralık', async () => {
    vi.mocked(exportCSV).mockClear();
    render(agac());
    await otur();
    await bas('Göster');
    await coz(1, kartli(600));
    await bas('Kartlar CSV');
    await yaz(tarihler()[0], gun);
    await yaz(tarihler()[1], gun);
    await coz(istekler.length - 1, kartli(600));
    await bas('Katmanlar CSV');
    expect(vi.mocked(exportCSV).mock.calls.map(c => c[0])).toEqual([
      `kart-dokumu-${YIL}-${String(AY).padStart(2, '0')}.csv`, `kart-katmanlari-${gun}_${gun}.csv`,
    ]);
  });
});

describe('AccountingModule · dökümden Fatura Detayı', () => {
  it('satış numarası başlıklı faturayı açar; kapanınca kart açık kalır, yeni istek gitmez', async () => {
    render(agac());
    await otur();
    const tikla = async (ad: string) => { fireEvent.click([...document.querySelectorAll('button')].find(b => b.textContent === ad)!); await otur(); };
    await tikla('Göster');
    const y = yanit(600);
    await coz(1, { ...y, maliyet: { ...y.maliyet, kartlar: [{
      kod: 'ORN-STOK-1', ad: 'Örnek Ürün', smm: 600, maliyetliSatisNeti: 1000, maliyetsizSatisNeti: 0, maliyetliMiktar: 2,
      maliyetsizMiktar: 0, maliyetliSatir: 1, maliyetsizSatir: 0, netiBilinmeyenSatir: 0, maliyetsizSatisIadesi: 0, kapali: false,
      katmanlar: [], digerKatman: null, satislar: [{ tarih: gun, seri: '', sira: '1', miktar: 2, net: 1000, maliyet: 600 }], digerSatis: null,
    }], kartSayisi: 1, kartlarKesildi: false } });
    await tikla('ORN-STOK-1');
    const onceki = istekler.length;
    const ayrinti = () => document.querySelector('[data-kart-ayrinti]')!;
    fireEvent.click([...ayrinti().querySelectorAll('button')].find(b => b.textContent === '1')!);
    await otur();
    const satirMetni = (etiket: string) => [...document.querySelectorAll('span')].find(e => e.textContent === etiket)?.parentElement?.textContent;
    expect(document.body.textContent).toContain('Fatura Detayı');
    expect(satirMetni('Fatura No')).toBe('Fatura No1');
    expect(satirMetni('Toplam')).toBe('Toplam₺1.200,00');
    expect(document.body.textContent).not.toContain('Fatura başlığı');
    await tikla('Kapat');
    expect(document.body.textContent).not.toContain('Fatura Detayı');
    expect(ayrinti()).not.toBeNull();
    expect(istekler).toHaveLength(onceki);
  });
});
