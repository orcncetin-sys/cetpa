/**
 * LojistikRapor.test.tsx — Raporlar > Lojistik: teslim süresi kartları ve «Son Siparişler» tablosu, bileşen GERÇEKTEN
 * çizilerek (onarım 08.12.2026).
 *
 * Neden render testi: iki bulgu da ekranda basılan sayı ve satır sırasıdır; kaynak çiti bunu kanıtlayamaz.
 *
 * (1) Teslim tarihi `updatedAt`ten uyduruluyordu. Mikro faturasından türeyen sipariş `status: 'Delivered'` taşır ama
 *     `deliveredAt` de `updatedAt` de taşımaz: «Geç Teslimat Oranı» bu kaydı geç saymadığı için «On-Time» sütununa
 *     yazıyor (geç oranı 0.0%), aynı sayfadaki «On-Time Delivery Rate (≤3d)» ise zamanında saymadığı için ayı 0%
 *     basıyordu. İki kart birbirinin tersini söylüyordu; ikisi de ölçüm değildi. Yerel siparişte not / düzenleme
 *     `updatedAt`i ilerlettiği için zamanında teslim edilen sipariş sonradan «geç»e dönüyordu.
 *     Kullanıcı kararı K17 (utils/rapor/lojistik.ts): gerçekleşen teslim YALNIZ `deliveredAt`, «zamanında» siparişin
 *     kendi `estimatedDelivery`sine göre, sabit «≤ 3 gün» kuralı yok, ölçülemeyen AYRI sayılır.
 * (2) «Son Siparişler» tablosu ham alana göre sıralayıp ilk 8'i kesiyordu: müşteri adı alfabetik ilk 8 görünüyor,
 *     MF siparişinde «Sipariş» başlığı (sıralanan `shopifyOrderId`, gösterilen `gorunenSiparisNo`) ve «Adres» başlığı
 *     (sıralanan ham `shippingAddress`, gösterilen `teslimatAdresiMetni`) sırayı değiştirmiyordu.
 *
 * Bağlam gerçek hook'tan kurulur (`useReportsData` → `<LojistikRapor {...ctx} />`, ReportsDashboard ile aynı bağ).
 * Etiketler sözlükten okunur (`rc`, `oc`); fikstürler Türkçe, inşaat malzemesi toptancısı.
 */
import { describe, it, expect } from 'vitest';
import { render, screen, within, fireEvent } from '@testing-library/react';
import { useState } from 'react';
import LojistikRapor from './LojistikRapor';
import { raporSiparisleri } from '../../test/raporSozlesmesi.testDuzenegi';
import { useReportsData, type ReportsProps } from './useReportsData';
import type { Order } from '../../types';
import { rc } from '../../i18n/rapor';
import { oc } from '../../i18n/ortak';

/** `deliveredAt` / `updatedAt` kanonik `Order`da ilan edilmemiş (types.ts); çalışma anında belgede bulunur. */
type Siparis = Order & { deliveredAt?: unknown; updatedAt?: unknown };
type Siralama = { key: string; dir: 'asc' | 'desc' };

/** 2026 yılında yerel öğlen: ay / gün sınırı ve saat dilimi kayması testi etkilemez. */
const gun = (ay: number, g: number, saat = 12): Date => new Date(2026, ay - 1, g, saat);
const sonra = (d: Date, gunSayisi: number): Date => new Date(d.getTime() + gunSayisi * 86_400_000);

let sira = 0;
/** Yerel (Cetpa) sipariş: teslim edilmiş, numarası `shopifyOrderId`de («SHP-…», elle açılan sipariş biçimi). */
const siparis = (ek: Partial<Siparis>): Siparis => {
  sira += 1;
  return {
    id: `sip-${sira}`, shopifyOrderId: `SHP-${String(sira).padStart(4, '0')}`, customerName: 'Şirin İnşaat',
    totalPrice: 1000, status: 'Delivered', customerType: 'B2B', createdAt: gun(10, 1), ...ek,
  };
};
/** Mikro faturasından türeyen sipariş: `Delivered`, numara `orderNumber`da; teslim tarihi de `updatedAt` de YOK. */
const mfSiparis = (ek: Partial<Siparis>): Siparis => {
  sira += 1;
  return {
    id: `mf-${sira}`, orderNumber: `MF-A${sira}`, source: 'mikro-fatura', customerName: 'Yıldız Yapı',
    totalPrice: 2000, status: 'Delivered', customerType: 'B2B', createdAt: gun(10, 1), ...ek,
  };
};

/** ReportsDashboard ile aynı bağ; `ilkSiralama` verilirse tablo sıralaması testin elindedir (hook varsayılanından bağımsız). */
function Sarmal({ ilkSiralama, ...props }: ReportsProps & { ilkSiralama?: Siralama }) {
  const ctx = useReportsData(props);
  const [yerel, setYerel] = useState<Siralama | undefined>(ilkSiralama);
  if (yerel === undefined) return <LojistikRapor {...ctx} />;
  const ayarla: typeof ctx.setLogisticsSummarySort = deger =>
    setYerel(onceki => (typeof deger === 'function' ? deger(onceki ?? { key: '', dir: 'asc' }) : deger));
  return <LojistikRapor {...ctx} logisticsSummarySort={yerel} setLogisticsSummarySort={ayarla} />;
}

function ciz(orders: Order[], sec: { dil?: 'tr' | 'en'; ilkSiralama?: Siralama } = {}) {
  return render(
    <Sarmal {...raporSiparisleri(orders)} inventory={[]} exchangeRates={null} currentT={{}} currentLanguage={sec.dil ?? 'tr'}
      employees={[]} externalTab="lojistik" ilkSiralama={sec.ilkSiralama} />,
  );
}

/** Başlığı verilen kart (`.apple-card`); yoksa açık hata. */
function kart(baslik: string | RegExp): HTMLElement {
  const k = screen.getByText(baslik).closest('.apple-card');
  if (!(k instanceof HTMLElement)) throw new Error(`kart bulunamadı: ${String(baslik)}`);
  return k;
}

/** Sayaç satırı («● 3 Zamanında»): `etiket sayı` çiftleri, ekran sırasıyla. */
const sayaclar = (k: HTMLElement): string[] =>
  [...k.querySelectorAll('.gap-6 > div')].map(d => {
    const [sayi, etiket] = [...d.querySelectorAll('span')].map(s => s.textContent);
    return `${etiket} ${sayi}`;
  });

interface AySutunu { ay: string | null; oran: string | null; cubuk: string | null }
/** Aylık çubuk sütunları: ay etiketi, çubuğun ÜSTÜNE basılan oran metni (yoksa null), çubuğun yüksekliği (çubuk yoksa null). */
const aySutunlari = (k: HTMLElement): AySutunu[] =>
  [...k.querySelectorAll('.items-end > div')].map(s => {
    const yazilar = [...s.querySelectorAll('span')].map(x => x.textContent);
    const cubuk = s.querySelector('div');
    return {
      ay: yazilar[yazilar.length - 1] ?? null,
      oran: yazilar.length > 1 ? yazilar[0] ?? null : null,
      cubuk: cubuk instanceof HTMLElement ? cubuk.style.height : null,
    };
  });

/** Kutu değeri: etiketin hemen üstündeki sayı («5g» / «Ortalama»). */
const kutu = (k: HTMLElement, etiket: string): string | null =>
  within(k).getByText(etiket).previousElementSibling?.textContent ?? null;

const R = rc('tr');
const GEC_KARTI = 'Geç Teslimat Oranı';
const AYLIK_KART = /^On-Time Delivery Rate/;

// ---------------------------------------------------------------------------
// (1) Teslim tarihi `updatedAt`ten uydurulmaz
// ---------------------------------------------------------------------------

/** Canlıdaki biçim: yalnız Mikro faturasından türeyen, teslim tarihi olmayan «Delivered» kayıtlar (Eylül 3, Ekim 3). */
const yalnizMf = (): Siparis[] => [
  mfSiparis({ createdAt: gun(9, 5) }), mfSiparis({ createdAt: gun(9, 12) }), mfSiparis({ createdAt: gun(9, 20) }),
  mfSiparis({ createdAt: gun(10, 3) }), mfSiparis({ createdAt: gun(10, 9) }), mfSiparis({ createdAt: gun(10, 17) }),
];

/**
 * Ölçülebilir + ölçülemeyen karışık küme.
 *   Eylül: 2 zamanında (biri teslimden 20 gün SONRA düzenlenmiş: `updatedAt` ilerlemiş), 1 geç
 *   Ekim : 1 zamanında
 *   Kasım: 2 Mikro faturası (teslim tarihi yok)
 */
const karisik = (): Siparis[] => [
  siparis({ createdAt: gun(9, 5), estimatedDelivery: gun(9, 10), deliveredAt: gun(9, 8), updatedAt: gun(9, 28) }),
  siparis({ createdAt: gun(9, 6), estimatedDelivery: gun(9, 10), deliveredAt: gun(9, 10, 19) }),   // söz verilen günün akşamı: geç DEĞİL
  siparis({ createdAt: gun(9, 7), estimatedDelivery: gun(9, 10), deliveredAt: gun(9, 14) }),
  siparis({ createdAt: gun(10, 3), estimatedDelivery: gun(10, 8), deliveredAt: gun(10, 7) }),
  mfSiparis({ createdAt: gun(11, 10) }), mfSiparis({ createdAt: gun(11, 12) }),
];

describe('«Geç Teslimat Oranı» — teslim tarihi olmayan sipariş zamanında SAYILMAZ', () => {
  it('yalnız Mikro faturası: Zamanında 0 · Geç 0 · Ölçülemedi 6, oran «—» (eskiden «On-Time 6», 0.0%)', () => {
    ciz(yalnizMf());
    const k = kart(GEC_KARTI);
    expect(sayaclar(k)).toEqual([`${R.zamaninda} 0`, `${R.gec} 0`, `${R.olculemedi} 6`]);
    expect(k.querySelector('p span.font-bold')?.textContent).toBe('—');
    expect(k.textContent).toContain('6 siparişte tahmini ya da gerçek teslim tarihi yok');
    // Ölçüm yoksa aylık çubuk ÇİZİLMEZ (eskiden her aya 2 px yeşil «%0 geç» çubuğu).
    expect(aySutunlari(k).map(s => [s.ay, s.cubuk])).toEqual([['09', null], ['10', null]]);
    expect(k.textContent).not.toMatch(/>\s*3\s*d|3 days/);
  });

  it('karışık küme: Zamanında 3 · Geç 1 · Ölçülemedi 2, geç oranı %25,0 (payda yalnız ölçülenler)', () => {
    ciz(karisik());
    const k = kart(GEC_KARTI);
    // İlk sipariş teslimden 20 gün sonra düzenlendi: `updatedAt` teslim tarihi DEĞİL, sipariş zamanında.
    expect(sayaclar(k)).toEqual([`${R.zamaninda} 3`, `${R.gec} 1`, `${R.olculemedi} 2`]);
    expect(k.querySelector('p span.font-bold')?.textContent).toBe('%25,0');
    // Eylül 1 / 3 geç → 80 px ölçekte 26,67 px; Ekim %0 geç → ölçüldü, taban çubuğu; Kasım ölçülemedi → çubuk yok.
    const aylar = aySutunlari(k);
    expect(aylar.map(s => s.ay)).toEqual(['09', '10', '11']);
    expect(Number.parseFloat(aylar[0].cubuk ?? '')).toBeCloseTo(80 / 3, 2);
    expect(aylar[1].cubuk).toBe('2px');
    expect(aylar[2].cubuk).toBeNull();
  });

  it('İngilizce arayüz: etiketler sözlükten, oran İngilizce kalıpla', () => {
    ciz(karisik(), { dil: 'en' });
    const k = kart('Late Delivery Rate');
    const E = rc('en');
    expect(sayaclar(k)).toEqual([`${E.zamaninda} 3`, `${E.gec} 1`, `${E.olculemedi} 2`]);
    expect(k.querySelector('p span.font-bold')?.textContent).toBe('25.0%');
  });
});

describe('«On-Time Delivery Rate» — aylık oran aynı ölçümden; ölçülemeyen ay «—»', () => {
  it('yalnız Mikro faturası: iki ay da «—», çubuk yok, ortalama «—», «6 sipariş ölçülemedi» (eskiden 0% + kırmızı çubuk)', () => {
    ciz(yalnizMf());
    const k = kart(AYLIK_KART);
    expect(aySutunlari(k)).toEqual([{ ay: '09', oran: '—', cubuk: null }, { ay: '10', oran: '—', cubuk: null }]);
    expect(k.querySelector('p span.font-bold')?.textContent).toBe('—');
    expect(k.textContent).toContain('6 sipariş ölçülemedi');
  });

  it('karışık küme: Eylül %67, Ekim %100, Kasım «—»; ortalama yalnız ölçülen aylardan (%83,3)', () => {
    ciz(karisik());
    const k = kart(AYLIK_KART);
    const aylar = aySutunlari(k);
    expect(aylar.map(s => [s.ay, s.oran])).toEqual([['09', '%67'], ['10', '%100'], ['11', '—']]);
    expect(Number.parseFloat(aylar[0].cubuk ?? '')).toBeCloseTo(48, 2);   // 2 / 3 × 72 px
    expect(aylar[1].cubuk).toBe('72px');
    expect(aylar[2].cubuk).toBeNull();
    // (66,67 + 100) / 2 — Kasım ortalamaya 0 olarak GİRMEZ (girseydi %55,6).
    expect(k.querySelector('p span.font-bold')?.textContent).toBe('%83,3');
    expect(k.textContent).toContain('2 sipariş ölçülemedi');
  });

  it('sabit «≤ 3 gün» kuralı başlıktan kalktı', () => {
    ciz(karisik());
    expect(within(kart(AYLIK_KART)).getByRole('heading').textContent).toBe('On-Time Delivery Rate');
  });

  it('iki kart AYNI sayıyı söyler: zamanında 3 / ölçülen 4 (eskiden biri %100 zamanında, öteki %0)', () => {
    ciz(karisik());
    // Geç kartı: 3 zamanında + 1 geç. Aylık kart: Eylül 2 / 3, Ekim 1 / 1 → aynı 3 / 4.
    expect(sayaclar(kart(GEC_KARTI)).slice(0, 2)).toEqual([`${R.zamaninda} 3`, `${R.gec} 1`]);
    expect(aySutunlari(kart(AYLIK_KART)).map(s => s.oran)).toEqual(['%67', '%100', '—']);
  });
});

describe('«📦 Sipariş Teslim Süresi» — süre yalnız `deliveredAt`ten', () => {
  const BASLIK = '📦 Sipariş Teslim Süresi';

  it('yalnız `updatedAt`i olan teslimat süre üretmez: kart çizilmez (eskiden «Ortalama 5g»)', () => {
    ciz(Array.from({ length: 5 }, (_, i) => siparis({ createdAt: gun(10, i + 1), updatedAt: sonra(gun(10, i + 1), 5) })));
    expect(screen.queryByText(BASLIK)).toBeNull();
  });

  it('2 · 4 · 90 gün ölçülür (90 dâhil, 91 kapsam dışı); `updatedAt` yok sayılır; tarihsiz 2 sipariş notta', () => {
    const bas = gun(6, 1);
    ciz([
      siparis({ createdAt: bas, deliveredAt: sonra(bas, 2), updatedAt: sonra(bas, 30) }),
      siparis({ createdAt: bas, deliveredAt: sonra(bas, 4), updatedAt: sonra(bas, 30) }),
      siparis({ createdAt: bas, deliveredAt: sonra(bas, 90) }),
      siparis({ createdAt: bas, deliveredAt: sonra(bas, 91) }),
      mfSiparis({ createdAt: bas }), mfSiparis({ createdAt: bas }),
    ]);
    const k = kart(BASLIK);
    expect(kutu(k, oc('tr').ortalama)).toBe('32g');   // (2 + 4 + 90) / 3
    expect(kutu(k, 'En Hızlı')).toBe('2g');
    expect(kutu(k, 'En Yavaş')).toBe('90g');
    expect(k.textContent).toContain('3 teslim üzerinden hesaplandı');
    expect(k.textContent).toContain('2 siparişte sipariş ya da teslim tarihi yok');
  });
});

describe('«Karşılama Süresi Dağılımı» — süre yalnız `deliveredAt`ten', () => {
  const BASLIK = 'Karşılama Süresi Dağılımı';

  it('yalnız `updatedAt`i olan teslimat süre üretmez: kart çizilmez', () => {
    ciz(Array.from({ length: 5 }, (_, i) => siparis({ createdAt: gun(10, i + 1), updatedAt: sonra(gun(10, i + 1), 5) })));
    expect(screen.queryByText(BASLIK)).toBeNull();
  });

  it('0 · 2 · 6 · 60 gün (tam güne AŞAĞI yuvarlanır; 61 gün kapsam dışı); `updatedAt` yok sayılır; tarihsiz notta', () => {
    const bas = gun(6, 1);
    ciz([
      siparis({ createdAt: bas, deliveredAt: sonra(bas, 0.5), updatedAt: sonra(bas, 30) }),
      siparis({ createdAt: bas, deliveredAt: sonra(bas, 2.5), updatedAt: sonra(bas, 30) }),
      siparis({ createdAt: bas, deliveredAt: sonra(bas, 6), updatedAt: sonra(bas, 30) }),
      siparis({ createdAt: bas, deliveredAt: sonra(bas, 60.9) }),
      siparis({ createdAt: bas, deliveredAt: sonra(bas, 61.5) }),
      mfSiparis({ createdAt: bas }), mfSiparis({ createdAt: bas }),
    ]);
    const k = kart(BASLIK);
    expect(k.textContent).toContain('Avg: 17.0d · P50: 6d · P90: 60d');   // (0 + 2 + 6 + 60) / 4
    const adet = (etiket: string) => within(k).getByText(etiket).parentElement?.querySelector('span')?.textContent;
    expect(['Same day', '1–3d', '4–7d', '8–14d', '15d+'].map(adet)).toEqual(['1', '1', '1', '0', '1']);
    expect(k.textContent).toContain('2 siparişte sipariş ya da teslim tarihi yok');
  });
});

describe('«✅ Zamanında Teslimat Oranı (OTD)» — `updatedAt` teslim tarihi yerine geçmez', () => {
  it('teslim tarihi olmayan 3 sipariş orana girmez: 1 zamanında + 1 gecikmeli → %50 (eskiden 4 / 5 = %80)', () => {
    ciz([
      siparis({ createdAt: gun(10, 1), estimatedDelivery: gun(10, 6), deliveredAt: gun(10, 5) }),
      siparis({ createdAt: gun(10, 1), estimatedDelivery: gun(10, 6), deliveredAt: gun(10, 9) }),
      // Teslim tarihi YOK; son dokunuş tahmini tarihten önce → eski kod «zamanında» sayıyordu.
      ...Array.from({ length: 3 }, () => siparis({ createdAt: gun(10, 1), estimatedDelivery: gun(10, 25), updatedAt: gun(10, 20) })),
    ]);
    const k = kart('✅ Zamanında Teslimat Oranı (OTD)');
    expect(within(k).getByRole('heading').nextElementSibling?.textContent).toBe('%50');
    expect(kutu(k, 'Zamanında')).toBe('1');
    expect(kutu(k, oc('tr').gecikmeli)).toBe('1');
  });
});

// ---------------------------------------------------------------------------
// (2) «Son Siparişler — Lojistik Durumu»
// ---------------------------------------------------------------------------

const TABLO = 'Son Siparişler — Lojistik Durumu';
/** Tablo satırları: [sipariş no, müşteri, adres, durum]. */
const satirlar = (): string[][] =>
  [...kart(TABLO).querySelectorAll('tbody tr')].map(tr => [...tr.querySelectorAll('td')].map(td => td.textContent ?? ''));
const sutun = (i: number): string[] => satirlar().map(s => s[i]);
const baslikTikla = (ad: RegExp) => fireEvent.click(within(kart(TABLO)).getByRole('columnheader', { name: ad }));

/**
 * 11 sipariş. En eski ikisi alfabenin başında (Akın, Aras): eski kod bunları gösterip en yeni iki siparişi düşürüyordu.
 * Biri tarihsiz (hiçbir tarih alanı yok), biri yalnız `orderDate` taşıyor (Mikro türevi, EN YENİ).
 */
const onBirSiparis = (): Siparis[] => {
  const tarihsiz = mfSiparis({ orderNumber: 'MF-A900', customerName: 'Bora Nalbur' });
  delete tarihsiz.createdAt;
  const yalnizFaturaTarihi = mfSiparis({ orderNumber: 'MF-A12', customerName: 'Zirve Yapı', orderDate: '2026-11-30' });
  delete yalnizFaturaTarihi.createdAt;
  return [
    mfSiparis({ orderNumber: 'MF-A1', customerName: 'Akın Yapı', createdAt: gun(3, 1) }),
    mfSiparis({ orderNumber: 'MF-A2', customerName: 'Aras İnşaat', createdAt: gun(3, 2) }),
    tarihsiz,
    mfSiparis({ orderNumber: 'MF-A10', customerName: 'Çelik Yapı', createdAt: gun(11, 10) }),
    mfSiparis({ orderNumber: 'MF-A3', customerName: 'Demir Ticaret', createdAt: gun(11, 3) }),
    mfSiparis({ orderNumber: 'MF-A4', customerName: 'Işık Elektrik', createdAt: gun(11, 4) }),
    mfSiparis({ orderNumber: 'MF-A5', customerName: 'İnci İnşaat', createdAt: gun(11, 5) }),
    mfSiparis({ orderNumber: 'MF-A6', customerName: 'Öztürk Boya', createdAt: gun(11, 6) }),
    mfSiparis({ orderNumber: 'MF-A7', customerName: 'Şahin Yapı', createdAt: gun(11, 7) }),
    mfSiparis({ orderNumber: 'MF-A8', customerName: 'Ünal Hırdavat', createdAt: gun(11, 8) }),
    yalnizFaturaTarihi,
  ];
};
const EN_YENI_8 = ['MF-A12', 'MF-A10', 'MF-A8', 'MF-A7', 'MF-A6', 'MF-A5', 'MF-A4', 'MF-A3'];

describe('«Son Siparişler» — tablo EN YENİ 8 siparişi gösterir', () => {
  it('hook varsayılanıyla: görünen küme en yeni 8 (alfabetik ilk 8 DEĞİL; tarihsiz ve en eski ikisi yok)', () => {
    ciz(onBirSiparis());
    expect(sutun(0).sort()).toEqual([...EN_YENI_8].sort());
    expect(sutun(1)).not.toContain('Akın Yapı');
    expect(sutun(1)).not.toContain('Bora Nalbur');
  });

  it('etkin sütun yokken satırlar tarih sırasında, en yeni üstte (yalnız `orderDate` taşıyan Mikro türevi dâhil)', () => {
    ciz(onBirSiparis(), { ilkSiralama: { key: 'createdAt', dir: 'desc' } });
    expect(sutun(0)).toEqual(EN_YENI_8);
  });

  it('«Müşteri»: sıralama en yeni 8\'in İÇİNDE ve Türkçe harf sırasıyla (Ç, I, İ, Ö, Ş, Ü Z\'den önce)', () => {
    ciz(onBirSiparis(), { ilkSiralama: { key: 'customerName', dir: 'asc' } });
    expect(sutun(1)).toEqual(['Çelik Yapı', 'Demir Ticaret', 'Işık Elektrik', 'İnci İnşaat', 'Öztürk Boya', 'Şahin Yapı', 'Ünal Hırdavat', 'Zirve Yapı']);
  });

  it('«Sipariş»: GÖSTERİLEN numarayla sıralar (MF-… `orderNumber`da; sayı sırası A3 < A10), ikinci tıkta tersine', () => {
    ciz(onBirSiparis(), { ilkSiralama: { key: 'createdAt', dir: 'desc' } });
    baslikTikla(/^Sipariş/);
    expect(sutun(0)).toEqual(['MF-A3', 'MF-A4', 'MF-A5', 'MF-A6', 'MF-A7', 'MF-A8', 'MF-A10', 'MF-A12']);
    baslikTikla(/^Sipariş/);
    expect(sutun(0)).toEqual(['MF-A12', 'MF-A10', 'MF-A8', 'MF-A7', 'MF-A6', 'MF-A5', 'MF-A4', 'MF-A3']);
  });

  it('«Sipariş»: elle açılan sipariş (`shopifyOrderId`) ile Mikro türevi aynı sütunda birlikte sıralanır', () => {
    ciz([
      siparis({ shopifyOrderId: 'SHP-0007', createdAt: gun(11, 1) }),
      mfSiparis({ orderNumber: 'MF-B20', createdAt: gun(11, 2) }),
      siparis({ shopifyOrderId: 'SHP-0002', createdAt: gun(11, 3) }),
      mfSiparis({ orderNumber: 'MF-B3', createdAt: gun(11, 4) }),
      mfSiparis({ orderNumber: 'MF-B100', createdAt: gun(11, 5) }),
    ], { ilkSiralama: { key: 'shopifyOrderId', dir: 'asc' } });
    expect(sutun(0)).toEqual(['MF-B3', 'MF-B20', 'MF-B100', 'SHP-0002', 'SHP-0007']);
  });

  it('«Adres»: GÖSTERİLEN adresle sıralar (il `teslimatSehri`nde; ham `shippingAddress` boş olsa da)', () => {
    ciz([
      siparis({ teslimatSehri: 'Zonguldak', teslimatUlke: 'TR', createdAt: gun(11, 1) }),
      siparis({ teslimatSehri: 'Şanlıurfa', teslimatUlke: 'TR', createdAt: gun(11, 2) }),
      siparis({ shippingAddress: 'Atatürk Cad. No:5', teslimatSehri: 'Ankara', teslimatUlke: 'TR', createdAt: gun(11, 3) }),
      siparis({ teslimatSehri: 'İzmir', teslimatUlke: 'TR', createdAt: gun(11, 4) }),
      siparis({ teslimatSehri: 'Çorum', teslimatUlke: 'TR', createdAt: gun(11, 5) }),
    ], { ilkSiralama: { key: 'createdAt', dir: 'desc' } });
    expect(sutun(2)).toEqual(['Çorum', 'İzmir', 'Atatürk Cad. No:5, Ankara', 'Şanlıurfa', 'Zonguldak']);   // tarih sırası
    baslikTikla(new RegExp(`^${oc('tr').adres}`));
    expect(sutun(2)).toEqual(['Atatürk Cad. No:5, Ankara', 'Çorum', 'İzmir', 'Şanlıurfa', 'Zonguldak']);
  });
});

// Onarım turu 3, O3-1 (08.12.2026): kargo firması sevkiyat kaydına girilir; iki «Kargo Firması Performansı» kartı siparişteki
// (yalnız Shopify'ın yazdığı) `cargoCompany`yı okuyordu ve hiç çizilmiyordu.
describe('LojistikRapor · kargo firması sevkiyat kaydından okunur (O3-1)', () => {
  const sevkiyat = (orderId: string, cargoFirm: string) => ({
    id: `sv-${orderId}`, orderId, cargoFirm, customerName: 'x', destination: 'y', driver: '', date: '2026-12-01', status: 'In Transit' as const, trackingNo: '',
  });
  const cizSevkiyatli = (orders: Order[], shipments: ReportsProps['shipments']) => render(
    <Sarmal {...raporSiparisleri(orders)} inventory={[]} exchangeRates={null} currentT={{}} currentLanguage="tr" employees={[]}
      externalTab="lojistik" shipments={shipments} />,
  );
  const bes = (ek: Partial<Siparis> = {}): Siparis[] => [
    siparis({ id: 'k1', ...ek }), siparis({ id: 'k2' }), siparis({ id: 'k3' }), siparis({ id: 'k4' }), siparis({ id: 'k5' }),
  ];

  it('yalnız sevkiyatta kargo firması olan sipariş: «Kargo Firması Performansı» kartı firma adıyla çizilir', () => {
    cizSevkiyatli(bes(), [sevkiyat('k1', 'Aras Kargo'), sevkiyat('k2', 'Aras Kargo'), sevkiyat('k3', 'MNG Kargo')]);
    expect(screen.getAllByText(/Kargo Firması Performansı/).length).toBeGreaterThan(0);
    expect(screen.getAllByText('Aras Kargo').length).toBeGreaterThan(0);
    expect(screen.getAllByText('MNG Kargo').length).toBeGreaterThan(0);
  });
  it('ikinci kart (sipariş / ciro dağılımı): sevkiyattaki firma sipariş sayısıyla gelir; 30 günlük «Cargo» sayaçları sevkiyatı sayar', () => {
    const yeniler = bes().map(o => ({ ...o, createdAt: new Date() }));
    cizSevkiyatli(yeniler, [sevkiyat('k1', 'Aras Kargo'), sevkiyat('k2', 'Aras Kargo'), sevkiyat('k3', 'MNG Kargo')]);
    expect(screen.getByText('2 orders')).toBeInTheDocument();
    expect(screen.getByText('1 orders')).toBeInTheDocument();
    expect(screen.getByText('Orders with Cargo (30d)').previousElementSibling?.textContent).toBe('3');
    expect(screen.getByText('No Cargo Assigned').previousElementSibling?.textContent).toBe('2');
  });
  it('Shopify siparişi (`cargoCompany` dolu) eskisi gibi, sevkiyat listesi olmadan da çizilir', () => {
    cizSevkiyatli(bes({ cargoCompany: 'Yurtiçi Kargo' }), undefined);
    expect(screen.getAllByText('Yurtiçi Kargo').length).toBeGreaterThan(0);
  });
  it('ikisi de boş: kart çizilmez', () => {
    cizSevkiyatli(bes(), []);
    expect(screen.queryAllByText(/Kargo Firması Performansı/)).toEqual([]);
  });
});
