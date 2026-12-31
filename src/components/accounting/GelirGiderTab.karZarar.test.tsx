/**
 * GelirGiderTab.karZarar.test.tsx — Gelir/Gider sekmesinin kâr kartları (şartname kar-zarar v3.1 EK2–EK6). Gerçek bileşen, gerçek
 * `donemKari` / `gelirGiderOzeti` çıktısıyla çizilir; veri uydurmadır.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { render, cleanup, fireEvent } from '@testing-library/react';
import GelirGiderTab from './GelirGiderTab';
import { ac } from '../../i18n/accounting';
import { formatInCurrency } from '../../utils/currency';
import { ekranTutari, type Tutar } from '../../utils/para';
import { gelirGiderOzeti, type GgFis, type GgMikroFatura } from '../../utils/muhasebe/gelirGider';
import { donemKari, type DonemKari, type KarZararYaniti, type SunucuDurumu } from '../../utils/muhasebe/donemKari';
import type { DonemKalemi, MikroGideri } from '../../server/rapor/donemKarZarar';

afterEach(() => cleanup());
const bos = () => {};
const AYLAR = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];
const sifir = (): Tutar => ({ toplam: 0, bilinen: 0, bilinmeyen: 0 });
const tutar = (toplam: number, bilinen = 1, bilinmeyen = 0): Tutar => ({ toplam, bilinen, bilinmeyen });
const HESAP = '770 - Genel Yönetim Giderleri';
const satis = (matrah: unknown, ek: Partial<GgMikroFatura> = {}): GgMikroFatura => ({ yon: 'giden', tarih: '2026-08-05', matrah, ...ek });
const giderFisi = (borc: unknown): GgFis => ({ date: '2026-08-10', debitHesap: HESAP, alacakHesap: '100 - Kasa', borc, alacak: borc });
const ozet = (faturalar: GgMikroFatura[] = [satis(1000)], fisler: GgFis[] = []) => gelirGiderOzeti(fisler, faturalar, { yil: 2026, ay: 8 });

const kalem = (k: Partial<DonemKalemi> = {}): DonemKalemi => ({
  smm: 600, maliyetliSatisNeti: 1000, maliyetsizSatisNeti: 0, maliyetliSatir: 2, maliyetsizSatir: 0, netiBilinmeyenSatir: 0,
  maliyetsizSatisIadesi: 0, okunamayanSatir: 0, faturasiz: { maliyet: 0, satir: 0, maliyetsizSatir: 0 }, ...k,
});
interface Secenek { maliyet?: Partial<DonemKalemi>; gider?: Partial<MikroGideri['donem']>; tarihsiz?: number; cariDisi?: MikroGideri['cariDisi']; demirbas?: MikroGideri['demirbas']; ayna?: Partial<KarZararYaniti['ayna']> }
const veri = (s: Secenek = {}): SunucuDurumu => ({
  tur: 'veri',
  yanit: {
    success: true,
    maliyet: {
      donem: kalem(s.maliyet),
      aylik: Array.from({ length: 12 }, (_, i) => ({ ay: i + 1, ...kalem({ smm: 0 }) })),
      sayaclar: { siniflanmayan: 0, kapaliKart: 0, karsilanmayanAlisIadesi: 0, bilinmeyenKatman: 0, gunuOkunamayan: 0, hareketSayisi: 3, ilkGun: null, sonGun: null },
    },
    gider: {
      donem: {
        toplam: tutar(150, 3), stokluMasraf: { adet: 0, tutar: sifir() },
        kirilim: [{ tur: 3, kod: 'ORN-H', tutar: tutar(20) }, { tur: 5, kod: 'ORN-M', tutar: tutar(100) }, { tur: null, kod: 'kodsuz', tutar: tutar(30) }],
        ...s.gider,
      },
      aylik: Array.from({ length: 12 }, (_, i) => ({ ay: i + 1, toplam: sifir() })),
      tarihsiz: 0, ...(s.tarihsiz === undefined ? {} : { tarihsiz: s.tarihsiz }),
      cariDisi: s.cariDisi ?? { adet: 0, tutar: sifir() },
      demirbas: s.demirbas ?? { adet: 0, tutar: sifir() },
    },
    ayna: { stokHareketSayisi: 3, cariHareketSayisi: 2, ...s.ayna },
  },
});

type Pencere = { title: string; rows: { label: string; value: string; badge?: string }[]; total?: string };
interface Ciz { sunucu?: SunucuDurumu; o?: ReturnType<typeof ozet>; para?: 'TRY' | 'USD'; kurlar?: Record<string, number>; dil?: 'tr' | 'en'; propsuz?: boolean }
const ciz = ({ sunucu = veri(), o = ozet(), para = 'TRY', kurlar, dil = 'tr', propsuz = false }: Ciz = {}) => {
  const pencereler: Pencere[] = [];
  const kar: DonemKari | undefined = propsuz ? undefined : donemKari(o, sunucu);
  const giderBreakdown = Object.fromEntries(Object.entries(o.giderKirilimi).map(([h, t]) => [h, ekranTutari(t)] as const));
  const { container } = render(<GelirGiderTab
    t={ac(dil)} currentLanguage={dil} MONTHS={AYLAR} gelirMonth={8} setGelirMonth={bos} gelirYear={2026} setGelirYear={bos}
    gelirDateFrom="" setGelirDateFrom={bos} gelirDateTo="" setGelirDateTo={bos} gelirUseRange={false} setGelirUseRange={bos}
    gelirCurrency={para} setGelirCurrency={bos} exchangeRates={kurlar} setDrillDown={d => { if (d) pencereler.push(d); }}
    gelirBreakdown={{}} giderBreakdown={giderBreakdown} toplamGelir={ekranTutari(o.gelir)} toplamGider={ekranTutari(o.gider)}
    netKar={o.net} monthlyData={[]} maxChartVal={1} gelirTutarsiz={o.gelir.bilinmeyen} giderTutarsiz={o.gider.bilinmeyen}
    tarihsiz={o.tarihsiz} faturasizNotu={null} kar={kar}
  />);
  const q = (s: string) => container.querySelector(s);
  const deger = (kart: string) => q(`[data-kart="${kart}"] [data-deger]`)?.textContent;
  const degerler = () => ['gelir', 'maliyet', 'brut', 'gider', 'net'].map(deger);
  const nedenler = () => [...container.querySelectorAll('[data-neden]')].map(e => e.textContent);
  const giderTablosu = () => [...container.querySelectorAll('[data-gider-tablosu] tbody tr')].map(tr => tr.querySelector('td')?.textContent);
  const tikla = (kart: string) => { fireEvent.click(q(`[data-kart="${kart}"]`) as Element); return pencereler[pencereler.length - 1]; };
  return { c: container, q, deger, degerler, nedenler, giderTablosu, tikla };
};
const tl = (n: number) => formatInCurrency(n, 'TRY', undefined);

describe('beş kart (EK2)', () => {
  it('temiz dönem: beş değer, alt yazılar, kapsam ve «maliyeti bilinen satışlarda»', () => {
    const e = ciz();
    expect(e.degerler()).toEqual([tl(1000), tl(600), tl(400), tl(150), tl(250)]);
    expect(e.q('[data-kart="maliyet"]')?.textContent).toContain('Satılan Malın Maliyeti');
    expect(e.q('[data-kart="maliyet"]')?.textContent).toContain('Maliyeti hesaplanan satış oranı: %100');
    expect(e.q('[data-kart="brut"]')?.textContent).toContain(`Maliyeti bilinen satışlarda: ${tl(400)} (%40,0)`);
    expect(e.q('[data-kart="gider"]')?.textContent).toContain('Mikro masraf / hizmet faturaları (KDV hariç) + elle girilen gider fişleri');
    expect(e.q('[data-kart="gider"]')?.textContent).not.toContain('yalnız elle girilen kayıtlar');
    expect(e.nedenler()).toEqual([]);
  });
  it('seçili para birimi: beş kart ve alt satır tutarı çevrilir; kur yoksa «—»', () => {
    const kurlar = { USD: 40 };
    const usd = (n: number) => formatInCurrency(n, 'USD', kurlar);
    const e = ciz({ para: 'USD', kurlar });
    expect(e.degerler()).toEqual([usd(1000), usd(600), usd(400), usd(150), usd(250)]);
    expect(e.q('[data-kart="brut"]')?.textContent).toContain(`Maliyeti bilinen satışlarda: ${usd(400)} (%40,0)`);
    cleanup();
    expect(ciz({ para: 'USD' }).degerler()).toEqual(['—', '—', '—', '—', '—']);
  });
  it('neden satırları ve faturasız maliyet notu da seçili para biriminde', () => {
    const kurlar = { USD: 40 };
    const usd = (n: number) => formatInCurrency(n, 'USD', kurlar);
    const e = ciz({ para: 'USD', kurlar, sunucu: veri({
      cariDisi: { adet: 5, tutar: tutar(70) }, gider: { stokluMasraf: { adet: 7, tutar: tutar(80) } },
      maliyet: { faturasiz: { maliyet: 33, satir: 1, maliyetsizSatir: 0 } },
    }) });
    expect(e.nedenler()).toEqual([
      `5 masraf satırı cari hesaba yazılmamış: gidere girmedi (${usd(70)})`,
      `7 masraf satırı stok alışıyla aynı evrakta: gidere girmedi (${usd(80)})`,
    ]);
    expect(e.c.textContent).toContain(`Faturasız satışların maliyeti (${usd(33)}) kâra girmedi.`);
  });
  it('yükleniyor: dört kart «…», Toplam Gelir değişmez; «tutarsız kayıt var» yok', () => {
    const e = ciz({ sunucu: { tur: 'yukleniyor' }, o: ozet([satis(1000), satis(null)]) });
    expect(e.degerler()).toEqual([tl(1000), '…', '…', '…', '…']);
    expect(e.c.textContent).not.toContain('tutarsız kayıt var');
    expect(e.nedenler()).toEqual([]);
  });
  it('hata: dört kart «—» ve «maliyet ve gider alınamadı»', () => {
    const e = ciz({ sunucu: { tur: 'hata' } });
    expect(e.degerler()).toEqual([tl(1000), '—', '—', '—', '—']);
    expect(e.nedenler()).toEqual(['maliyet ve gider alınamadı']);
  });
  it('yetki yok: dört kart «—», neden satırı yok; ters aralık: «geçersiz tarih aralığı»', () => {
    const e = ciz({ sunucu: { tur: 'yok', sebep: 'yetki' } });
    expect(e.degerler()).toEqual([tl(1000), '—', '—', '—', '—']);
    expect(e.nedenler()).toEqual([]);
    cleanup();
    expect(ciz({ sunucu: { tur: 'yok', sebep: 'aralik' } }).nedenler()).toEqual(['geçersiz tarih aralığı']);
  });
  it('maliyetsiz satır: Brüt ve Net «—»; neden satırı var, «tutarsız kayıt var» YOK', () => {
    const e = ciz({ sunucu: veri({ maliyet: { maliyetsizSatir: 2, maliyetsizSatisNeti: 500 } }) });
    expect([e.deger('brut'), e.deger('net')]).toEqual(['—', '—']);
    expect(e.nedenler()).toEqual(['2 satış satırının maliyeti hesaplanamadı (alış kaydı eksik ya da okunamıyor)']);
    expect(e.c.textContent).not.toContain('tutarsız kayıt var');
  });
  it('fiş gideri tutarsız: kısmi toplam + not; «Net hesaplanamadı» yalnız neden listesinde bir kez', () => {
    const e = ciz({ o: ozet([satis(1000)], [giderFisi(50), giderFisi(null)]) });
    expect([e.deger('gider'), e.deger('net')]).toEqual([tl(200), '—']);
    expect(e.q('[data-kart="gider"]')?.textContent).toContain('1 kayıt tutarsız — toplama girmedi');
    expect(e.c.textContent?.match(/Net hesaplanamadı — tutarsız kayıt var/g)).toHaveLength(1);
    expect(e.nedenler()).toEqual(['Net hesaplanamadı — tutarsız kayıt var']);
  });
  it('yalnız Mikro gideri kısmi: kartta kısmi toplam + not', () => {
    const e = ciz({ sunucu: veri({ gider: { toplam: tutar(150, 3, 2) } }) });
    expect([e.deger('gider'), e.deger('net')]).toEqual([tl(150), '—']);
    expect(e.q('[data-kart="gider"]')?.textContent).toContain('2 kayıt tutarsız — toplama girmedi');
  });
  it('neden satırlarının metinleri (tutarlılar seçili para biriminde)', () => {
    const e = ciz({
      o: ozet([satis(1000)]),
      sunucu: veri({
        maliyet: { netiBilinmeyenSatir: 1, maliyetsizSatisIadesi: 2, okunamayanSatir: 3 }, tarihsiz: 4, cariDisi: { adet: 5, tutar: tutar(70) },
        gider: { toplam: tutar(150, 3, 6), stokluMasraf: { adet: 7, tutar: tutar(80) } },
      }),
    });
    expect(e.nedenler()).toEqual([
      '1 satış satırının tutarı okunamadı', '2 satış iadesinin maliyeti bilinmiyor', '3 satış satırı okunamadı',
      '4 masraf satırının tarihi okunamadı', `5 masraf satırı cari hesaba yazılmamış: gidere girmedi (${tl(70)})`,
      '6 masraf satırının tutarı doğrulanamadı', `7 masraf satırı stok alışıyla aynı evrakta: gidere girmedi (${tl(80)})`,
    ]);
  });
  it('boş aynalar, gelir kaydı yok ve stok çıkışı yok metinleri', () => {
    expect(ciz({ sunucu: veri({ ayna: { stokHareketSayisi: 0, cariHareketSayisi: 0 } }) }).nedenler())
      .toEqual(['stok hareketleri içe aktarılmamış', 'Mikro cari hareketleri içe aktarılmamış']);
    cleanup();
    expect(ciz({ o: ozet([]) }).nedenler()).toEqual(['bu dönem için gelir kaydı yok (faturalar yüklenmemiş olabilir)']);
    cleanup();
    expect(ciz({ sunucu: veri({ maliyet: { maliyetliSatir: 0, maliyetliSatisNeti: 0, smm: 0 } }) }).nedenler())
      .toEqual(['bu dönemin satış faturaları için stok çıkış satırı yok']);
  });
});

describe('gider kırılımı ve pencereler (EK3)', () => {
  const fisli = () => ozet([satis(1000)], [giderFisi(50)]);
  it('tabloda Mikro satırları fiş hesaplarından ÖNCE, türüne göre etiketli', () => {
    expect(ciz({ o: fisli() }).giderTablosu()).toEqual(['Hizmet ORN-H (Mikro)', 'Masraf ORN-M (Mikro)', 'Diğer kodsuz (Mikro)', HESAP]);
  });
  it('gider penceresi aynı satırlar, tutara göre azalan; toplam kartla aynı', () => {
    const p = ciz({ o: fisli() }).tikla('gider');
    expect(p.rows.map(r => [r.label, r.value])).toEqual([
      ['Masraf ORN-M (Mikro)', tl(100)], [HESAP, tl(50)], ['Diğer kodsuz (Mikro)', tl(30)], ['Hizmet ORN-H (Mikro)', tl(20)],
    ]);
    expect(p.total).toBe(tl(200));
  });
  it('veri yokken tabloda durum satırı; «bu dönemde gider yok» denmez', () => {
    expect(ciz({ sunucu: { tur: 'yukleniyor' } }).giderTablosu()).toEqual(['Mikro giderleri yükleniyor…']);
    cleanup();
    expect(ciz({ sunucu: { tur: 'hata' } }).giderTablosu()).toEqual(['Mikro giderleri alınamadı']);
    cleanup();
    expect(ciz({ sunucu: veri({ ayna: { cariHareketSayisi: 0 } }), o: fisli() }).giderTablosu())
      .toEqual(['Mikro cari hareketleri içe aktarılmamış', HESAP]);
    cleanup();
    expect(ciz({ sunucu: veri({ gider: { kirilim: [], toplam: sifir() } }) }).giderTablosu()).toEqual([ac('tr').noExpenseThisPeriod]);
  });
  it('Net penceresi beş satır; rozet yalnız sayı varken', () => {
    const p = ciz().tikla('net');
    expect(p.rows.map(r => [r.label, r.value])).toEqual([
      ['Toplam Gelir', tl(1000)], ['Satılan Malın Maliyeti', tl(600)], ['Brüt Kâr', tl(400)], ['Toplam Gider', tl(150)], ['Net', tl(250)],
    ]);
    expect(p.rows[4].badge).toBe('Kâr');
    cleanup();
    expect(ciz({ sunucu: veri({ maliyet: { smm: 1200 } }) }).tikla('net').rows[4].badge).toBe('Zarar');
    cleanup();
    const bilinmiyor = ciz({ sunucu: { tur: 'hata' } }).tikla('net');
    expect([bilinmiyor.rows[4].value, bilinmiyor.rows[4].badge]).toEqual(['—', undefined]);
    cleanup();
    expect(ciz({ sunucu: { tur: 'yukleniyor' } }).tikla('net').rows.map(r => r.value)).toEqual([tl(1000), '…', '…', '…', '…']);
  });
});

describe('notlar (EK5) ve prop\'suz çizim (EK6)', () => {
  const notlar = (c: HTMLElement) => [...c.querySelectorAll('[data-kz-not]')].map(e => e.textContent);
  const KALICI = [
    'Maliyet alış faturalarından ilk giren ilk çıkar (FIFO) ile hesaplanır. Mikro\'da düzeltilmemiş ya da silinmiş kayıtlar ve devir stoğu maliyeti saptırır.',
    'Gider yalnız Mikro\'ya masraf / hizmet faturası olarak işlenen kalemleri ve elle girilen fişleri içerir.',
  ];
  it('iki kalıcı not; faturasız maliyet ve iade notu yalnız varsa', () => {
    expect(notlar(ciz().c)).toEqual(KALICI);
    cleanup();
    const o = ozet([satis(1000), satis(100, { yon: 'gelen', iade: true }), satis(50, { iade: true })]);
    expect(notlar(ciz({ o, sunucu: veri({ maliyet: { faturasiz: { maliyet: 33, satir: 1, maliyetsizSatir: 0 } } }) }).c)).toEqual([
      ...KALICI, `Faturasız satışların maliyeti (${tl(33)}) kâra girmedi.`, '1 satış iadesi gelirden düşüldü; 1 alış iadesi gelire katılmadı.',
    ]);
  });
  it('demirbaş notu gri notlarda, seçili para biriminde; sarı neden listesine girmez; tutar bilinmiyorsa «—»', () => {
    const demirbas = { adet: 13, tutar: tutar(1500, 13) };
    const e = ciz({ sunucu: veri({ demirbas }) });
    expect(notlar(e.c)).toEqual([...KALICI, `Demirbaş alımı, gidere girmez: 13 satır, ${tl(1500)} (KDV hariç).`]);
    expect(e.nedenler()).toEqual([]);
    cleanup();
    const kurlar = { USD: 40 };
    expect(notlar(ciz({ para: 'USD', kurlar, dil: 'en', sunucu: veri({ demirbas }) }).c)[2])
      .toBe(`Fixed asset purchases, not an expense: 13 lines, ${formatInCurrency(1500, 'USD', kurlar)} (excl. VAT).`);
    cleanup();
    expect(notlar(ciz({ sunucu: veri({ demirbas: { adet: 2, tutar: tutar(1000, 1, 1) } }) }).c)[2])
      .toBe('Demirbaş alımı, gidere girmez: 2 satır, — (KDV hariç).');
  });
  it('prop verilmezse üç kart, bugünkü alt yazı; not, neden ve yeni kart yok', () => {
    const e = ciz({ propsuz: true, o: ozet([satis(1000)], [giderFisi(50)]) });
    expect(e.degerler()).toEqual([tl(1000), undefined, undefined, tl(50), tl(950)]);
    expect(e.q('[data-kart="gider"]')?.textContent).toContain(ac('tr').detay_icin_tikla_yalniz_elle_girilen_kayitlar_mi);
    expect(notlar(e.c)).toEqual([]);
    expect(e.nedenler()).toEqual([]);
    expect(e.giderTablosu()).toEqual([HESAP]);
    expect(e.tikla('net').rows).toHaveLength(3);
  });
  it('İngilizce etiketler sözlükten', () => {
    const e = ciz({ dil: 'en' });
    expect(e.q('[data-kart="maliyet"]')?.textContent).toContain('Cost of Goods Sold');
    expect(e.giderTablosu()[0]).toBe('Service ORN-H (Mikro)');
  });
});
