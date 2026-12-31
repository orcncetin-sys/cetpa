/**
 * GelirGiderTab.karAnalizi.test.tsx — Gelir/Gider sekmesinin başabaş hâlleri, gelir tahmini, «*» notu ve prop'suz çizim (şartname
 * menü grup 3, MG6). Gerçek bileşen, gerçek `donemKari` / `gelirGiderOzeti`; veri uydurmadır.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, cleanup } from '@testing-library/react';
import GelirGiderTab, { type KarAnaliziGirdisi } from './GelirGiderTab';
import { ac } from '../../i18n/accounting';
import { formatInCurrency } from '../../utils/currency';
import { gelirGiderOzeti, type GgFis, type GgMikroFatura } from '../../utils/muhasebe/gelirGider';
import { donemKari, type SunucuDurumu } from '../../utils/muhasebe/donemKari';

beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date(2026, 7, 20)); });
afterEach(() => { cleanup(); vi.useRealTimers(); });
const bos = () => {};
const AYLAR = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];
const tl = (n: number) => formatInCurrency(n, 'TRY', undefined);
const sifir = { toplam: 0, bilinen: 0, bilinmeyen: 0 };
const satis = (tarih: string, matrah: unknown): GgMikroFatura => ({ yon: 'giden', tarih, matrah });

/** Ağustos: brüt = 1000 − `smm`, gider `gider`. */
const veri = (smm: number, gider: number): SunucuDurumu => {
  const kalem = {
    smm, maliyetliSatisNeti: 1000, maliyetsizSatisNeti: 0, maliyetliSatir: 1, maliyetsizSatir: 0, netiBilinmeyenSatir: 0,
    maliyetsizSatisIadesi: 0, okunamayanSatir: 0, faturasiz: { maliyet: 0, satir: 0, maliyetsizSatir: 0 },
  };
  const toplam = { toplam: gider, bilinen: 1, bilinmeyen: 0 };
  return { tur: 'veri', yanit: {
    success: true,
    maliyet: { donem: kalem, aylik: Array.from({ length: 12 }, (_, i) => ({ ay: i + 1, ...kalem })),
      sayaclar: { siniflanmayan: 0, kapaliKart: 0, karsilanmayanAlisIadesi: 0, bilinmeyenKatman: 0, gunuOkunamayan: 0, hareketSayisi: 1, ilkGun: null, sonGun: null } },
    gider: { donem: { toplam, kirilim: [], stokluMasraf: { adet: 0, tutar: sifir } }, aylik: Array.from({ length: 12 }, (_, i) => ({ ay: i + 1, toplam })),
      tarihsiz: 0, cariDisi: { adet: 0, tutar: sifir }, demirbas: { adet: 0, tutar: sifir } },
    ayna: { stokHareketSayisi: 1, cariHareketSayisi: 1 },
  } };
};

interface Ciz { sunucu?: SunucuDurumu; faturalar?: GgMikroFatura[]; fisler?: GgFis[]; analizsiz?: boolean; dil?: 'tr' | 'en' }
const ciz = ({ sunucu = veri(600, 150), faturalar = [satis('2026-08-05', 1000)], fisler = [], analizsiz = false, dil = 'tr' }: Ciz = {}) => {
  const o = gelirGiderOzeti(fisler, faturalar, { yil: 2026, ay: 8 });
  const analiz: KarAnaliziGirdisi = { fisler, faturalar, sunucu, tabloSunucu: sunucu, ortalamaFatura: 250 };
  const { container } = render(<GelirGiderTab
    t={ac(dil)} currentLanguage={dil} MONTHS={AYLAR} gelirMonth={8} setGelirMonth={bos} gelirYear={2026} setGelirYear={bos}
    gelirDateFrom="" setGelirDateFrom={bos} gelirDateTo="" setGelirDateTo={bos} gelirUseRange={false} setGelirUseRange={bos}
    gelirCurrency="TRY" setGelirCurrency={bos} exchangeRates={undefined} setDrillDown={bos} gelirBreakdown={{}} giderBreakdown={{}}
    toplamGelir={o.gelir.toplam} toplamGider={o.gider.toplam} netKar={o.net} monthlyData={[]} maxChartVal={1}
    gelirTutarsiz={o.gelir.bilinmeyen} giderTutarsiz={o.gider.bilinmeyen} tarihsiz={o.tarihsiz} faturasizNotu={null}
    kar={donemKari(o, sunucu)} analiz={analizsiz ? undefined : analiz}
  />);
  const q = (s: string) => container.querySelector(s);
  return { c: container, q, metin: (s: string) => q(s)?.textContent ?? null };
};

describe('GelirGiderTab · yeni bölümler', () => {
  it('`analiz` verilmezse hiçbiri çizilmez', () => {
    const e = ciz({ analizsiz: true });
    expect([e.q('[data-ay-ay]'), e.q('[data-basabas]'), e.q('[data-tahmin]')]).toEqual([null, null, null]);
  });
  it('başabaş veri: ciro, adet, çubuk; zarar bölgesi', () => {
    const e = ciz({ sunucu: veri(600, 500) });
    expect(e.metin('[data-basabas]')).toContain(`${tl(1250)}Başabaş cirosu`);
    expect(e.metin('[data-basabas]')).toContain('%-25,0Güvenlik marjı');
    expect(e.metin('[data-basabas]')).toContain('Yaklaşık 5 satış faturası');
    expect(e.metin('[data-basabas-cubugu]')).toContain('Zarar bölgesinde');
  });
  it.each<[string, Ciz, string]>([
    ['bilinmiyor', { sunucu: { tur: 'hata' } }, ac('tr').ka_basabas_bilinmiyor],
    ['marjYok', { sunucu: veri(1000, 150) }, ac('tr').ka_basabas_marj_yok],
    ['giderYok', { sunucu: veri(600, 0) }, ac('tr').ka_basabas_gider_yok],
    ['ters aralık', { sunucu: { tur: 'yok', sebep: 'aralik' } }, ac('tr').ka_basabas_bilinmiyor],
  ])('başabaş %s: tek cümle, çubuk yok', (_ad, secenek, cumle) => {
    const e = ciz(secenek);
    expect(e.metin('[data-basabas]')).toBe(`Başabaş noktası${cumle}Giderin tamamı sabit sayıldı.`);
    expect(e.q('[data-basabas-cubugu]')).toBeNull();
  });
  it('eksik kayıtlı ay ve toplam «*» taşır, altta tek not; İngilizce metinler', () => {
    const e = ciz({ faturalar: [satis('2026-08-05', 1000), satis('2026-03-05', null)] });
    expect(e.metin('[data-ay="3"] td')).toBe('Mart*');
    expect(e.metin('[data-ay="8"] td')).toBe('Ağustos');
    expect(e.metin('[data-ay-toplam] th')).toBe('Toplam*');
    expect(e.metin('[data-ay-ay]')).toContain('* Eksik kayıt var; ayı seçince nedeni yazar.');
    cleanup();
    const en = ciz({ dil: 'en' });
    expect(en.metin('[data-ay-ay] h3')).toBe('2026 profit / loss by month');
    expect(en.metin('[data-basabas]')).toContain('Break-even revenue');
    expect(en.metin('[data-tahmin]')).toContain('Income forecast');
  });
});

describe('GelirGiderTab · seçili dönemin marjları (kartlar)', () => {
  const marjlar = (e: ReturnType<typeof ciz>) => [e.metin('[data-kart="brut"] [data-marj]'), e.metin('[data-kart="net"] [data-marj]')];
  it('brüt ve net kâr kartı dönemin marjını yazar; ay ay tablonun o ay satırıyla aynıdır', () => {
    const e = ciz();
    expect(marjlar(e)).toEqual(['Brüt marj %40,0', 'Net marj %25,0']);
    const satir = [...e.c.querySelectorAll('[data-ay="8"] td')].map(x => x.textContent);
    expect([satir[4], satir[7]]).toEqual(['%40,0', '%25,0']);
    cleanup();
    expect(marjlar(ciz({ dil: 'en' }))).toEqual(['Gross margin 40.0%', 'Net margin 25.0%']);
  });
  it('zarar eden dönemde de yazılır (başabaş bölümünün yazmadığı hâl)', () => {
    expect(marjlar(ciz({ sunucu: veri(1200, 150) }))).toEqual(['Brüt marj %-20,0', 'Net marj %-35,0']);
  });
  it('bilinmeyen kârda, yüklenirken ve gelir yokken satır yok', () => {
    for (const s of [{ sunucu: { tur: 'hata' } as const }, { sunucu: { tur: 'yukleniyor' } as const }, { faturalar: [] }]) {
      expect(marjlar(ciz(s))).toEqual([null, null]);
      cleanup();
    }
  });
});

describe('GelirGiderTab · gelir tahmini', () => {
  it('son altı tam ay ve üç tahmin; yarım ay girmez; sunucu durumundan bağımsız', () => {
    const e = ciz({ sunucu: { tur: 'hata' }, faturalar: [satis('2026-07-05', 600), satis('2026-08-05', 99999)] });
    expect([...e.c.querySelectorAll('[data-gecmis]')].map(x => x.getAttribute('data-gecmis')))
      .toEqual(['2026-02', '2026-03', '2026-04', '2026-05', '2026-06', '2026-07']);
    expect([...e.c.querySelectorAll('[data-tahmin-satiri]')].map(x => x.getAttribute('data-tahmin-satiri'))).toEqual(['2026-08', '2026-09', '2026-10']);
    expect(e.metin('[data-tahmin]')).toContain('Son altı tam ayın KDV hariç gelirinden; ±%15 aralık.');
  });
  it('pencerede hiç kayıt yoksa grafik yerine tek cümle', () => {
    const e = ciz();
    expect(e.metin('[data-tahmin]')).toBe(`${ac('tr').ka_tahmin_baslik}${ac('tr').ka_tahmin_bos}`);
  });
  it('eksi ay: çubuk 0 yükseklikte ve tutarı yazılı; bütün pencere eksiyken bölme yok', () => {
    const e = ciz({ faturalar: [{ yon: 'gelen', tarih: '2026-07-05', matrah: 200, iade: true }] });
    expect(e.q('[data-gecmis="2026-07"] [data-cubuk]')!.getAttribute('style')).toContain('height: 0px');
    expect(e.metin('[data-gecmis="2026-07"]')).toContain(tl(-200));
    const ic = [...e.c.querySelectorAll<HTMLElement>('[data-tahmin-cubugu] [data-cubuk]')].map(x => x.style.height);
    expect(ic).toEqual(['0%', '0%', '0%']);
    expect(e.metin('[data-tahmin]')).not.toContain('NaN');
  });
  it('tutarı bilinmeyen kayıt notu «kayıt» der', () => {
    const e = ciz({ faturalar: [satis('2026-07-05', 600), satis('2026-06-05', null)] });
    expect(e.metin('[data-tahmin]')).toContain('1 kaydın tutarı bilinmiyor, tahmin eksik gelirle hesaplandı.');
    expect(e.metin('[data-tahmin]')).not.toContain('sipariş');
  });
});
