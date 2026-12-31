/**
 * iptalCiroKapisi.cit.test.ts — iptal sipariş ciroya, satış adedine ve sıralamaya girmez (şartname «iptal sipariş», dilim 1, IC1 / IC5).
 *
 * (a) DAVRANIŞ: her hesap işlevine aynı girdiye iptal siparişler eklenince sonuç DEĞİŞMEZ; yalnız iptal siparişle gerçek 0 / boş.
 * İstisnalar bilerek: `satisCiftSayimOzeti.iptal*`, `satisIptalSiparisleri`, iptali paydada sayan `teslimatOrani`. Veri uydurmadır.
 */
import { describe, it, expect } from 'vitest';
import { join } from 'path';
import { gorece, kaynakDosyalari, kodSatirlari, SRC_KOK } from './kaynakTarama';
import { MF_KAYNAGI } from '../lib/mfKaynagi';
import { ALIS_IADESI_NEDENI } from '../lib/alisIadesi';
import { aylikCiroDegisimi, tekrarEdenAlicilar, teslimatOrani } from '../utils/pano/finansKpi';
import { enIyiMusteriler } from '../utils/pano/musteriAnaliz';
import { panoEnCokSatanlar } from '../utils/pano/stokSevkiyat';
import { aylikCiro, butceGercekOzeti } from '../utils/muhasebe/butceGercek';
import { nativeCiroMaliyet, finansSiparisSayaclari } from '../utils/muhasebe/mikroCiro';
import {
  satisYerelListesi, satisIptalSiparisleri, satisCiftSayimOzeti, satisKaynaksizDisi, cetpaEvrakNolari,
  type SatisSiparisi,
} from '../utils/muhasebe/satislar';

const AY = '2026-06';
const SIMDI = new Date(2026, 5, 20).getTime();

type Fikstur = SatisSiparisi & { id: string; status: string; cost?: unknown; hasInvoice?: boolean; lineItems?: never[] };
const sip = (id: string, ek: Record<string, unknown> = {}) => ({
  id, customerName: 'Örnek Yapı', totalPrice: 1000, cost: 600, status: 'Delivered', faturali: true, hasInvoice: true,
  createdAt: '2026-06-10T09:00:00', lineItems: [{ sku: 'ORN-1', name: 'Örnek Ürün', price: 100, quantity: 10 }], ...ek,
}) as unknown as Fikstur;
const iptal = (id: string, ek: Record<string, unknown> = {}) => sip(id, { status: 'Cancelled', ...ek });

const TEMEL = [sip('a'), sip('b', { customerName: 'Deneme Ticaret', totalPrice: 500, createdAt: '2026-05-04T09:00:00' })];
const IPTALLER = [
  iptal('i-ayni-musteri', { totalPrice: 99999, mikroEvrakNo: 'ORNEK-7' }),
  iptal('i-yeni-musteri', { customerName: 'Yalnız İptal Ltd.', totalPrice: 88888, hasInvoice: false, faturali: false }),
  iptal('i-tutarsiz', { customerName: 'Deneme Ticaret', totalPrice: null, cost: null }),
  iptal('i-isimsiz', { customerName: '' }),
  iptal('i-kaynaksiz', { source: MF_KAYNAGI, mikroEvrak: { seri: '', sira: '41' }, mfKaynaksiz: true }),
  iptal('i-mf', { source: MF_KAYNAGI, mikroEvrak: { seri: '', sira: '42' } }),
  iptal('i-gecen-ay', { createdAt: '2026-05-09T09:00:00' }),
];
const HEPSI = [...TEMEL, ...IPTALLER];
const IKIZLER = new Set(['42']);
const SIFIR = { toplam: 0, bilinen: 0, bilinmeyen: 0 };
const DISI_YOK = { adet: 0, tutar: SIFIR };

describe('IC1 (a) — iptal sipariş eklenince sonuç değişmez', () => {
  const hesaplar: Array<[string, (l: Fikstur[]) => unknown]> = [
    ['aylikCiroDegisimi', l => aylikCiroDegisimi(l, SIMDI)],
    ['tekrarEdenAlicilar', l => tekrarEdenAlicilar(l)],
    ['enIyiMusteriler', l => enIyiMusteriler(l, 5)],
    ['panoEnCokSatanlar', l => panoEnCokSatanlar(l, 5)],
    ['aylikCiro', l => aylikCiro(l, AY)],
    ['butceGercekOzeti', l => butceGercekOzeti(l, [], AY)],
    ['nativeCiroMaliyet', l => nativeCiroMaliyet(l)],
    ['finansSiparisSayaclari', l => finansSiparisSayaclari(l, [])],
    ['satisYerelListesi (Cetpa)', l => satisYerelListesi(l, { mikroDahil: false, ikizAnahtarlari: IKIZLER })],
    ['satisYerelListesi (Mikro dâhil)', l => satisYerelListesi(l, { mikroDahil: true, ikizAnahtarlari: IKIZLER })],
    ['satisKaynaksizDisi (Cetpa)', l => satisKaynaksizDisi(l, null)],
    ['satisKaynaksizDisi (Mikro dâhil)', l => satisKaynaksizDisi(l, satisCiftSayimOzeti(l, IKIZLER))],
    ['cetpaEvrakNolari', l => [...cetpaEvrakNolari(l)]],
    ['satisCiftSayimOzeti (iptal* dışı)', l => {
      const { iptalAdet: _a, iptalTutar: _t, ...gerisi } = satisCiftSayimOzeti(l, IKIZLER);
      return gerisi;
    }],
  ];
  it.each(hesaplar)('%s', (_ad, hesap) => {
    expect(hesap(HEPSI)).toEqual(hesap(TEMEL));
  });
});

describe('IC1 (a) — yalnız iptal siparişle gerçek 0 / boş', () => {
  it('Pano', () => {
    const d = aylikCiroDegisimi(IPTALLER, SIMDI);
    expect([d.buAy, d.gecenAy, d.kaynaksizDisi]).toEqual([SIFIR, SIFIR, DISI_YOK]);
    expect(tekrarEdenAlicilar(IPTALLER)).toEqual({ tekrarEden: 0, benzersiz: 0, isimsiz: 0 });
    const e = enIyiMusteriler(IPTALLER, 5);
    expect([e.musteriler, e.tutarsiz, e.kaynaksizDisi]).toEqual([[], 0, DISI_YOK]);
    expect(panoEnCokSatanlar(IPTALLER, 5)).toEqual({ urunler: [], kaynaksizDisi: DISI_YOK });
  });
  it('Muhasebe / Finans', () => {
    expect(aylikCiro(IPTALLER, AY)).toEqual(SIFIR);
    const b = butceGercekOzeti(IPTALLER, [], AY);
    expect([b.ciro, b.gerceklesen.toplam, b.gerceklesen.bilinmeyen, b.kaynaksizDisi]).toEqual([SIFIR, 0, 0, DISI_YOK]);
    expect(nativeCiroMaliyet(IPTALLER)).toEqual({ ciro: SIFIR, maliyet: SIFIR });
    expect(finansSiparisSayaclari(IPTALLER, [])).toEqual({ faturali: 0, faturasiz: 0, toplam: 0, kaynaksizDisi: DISI_YOK });
  });
  it('Satışlar', () => {
    for (const mikroDahil of [false, true]) {
      expect(satisYerelListesi(IPTALLER, { mikroDahil, ikizAnahtarlari: IKIZLER })).toEqual([]);
    }
    expect(satisKaynaksizDisi(IPTALLER, null)).toEqual(DISI_YOK);
    expect(cetpaEvrakNolari(IPTALLER).size).toBe(0);
  });
});

describe('IC1 (a) — bilinen istisnalar', () => {
  const IADE = iptal('iade', {
    source: MF_KAYNAGI, mikroEvrak: { seri: '', sira: '43' }, iptalNedeni: ALIS_IADESI_NEDENI, totalPrice: 7,
  });
  it('satisIptalSiparisleri: iptal ∧ alış iadesi DEĞİL; bilinmeyen tutar sayılır', () => {
    const beklenen = { adet: IPTALLER.length, tutar: { toplam: 99999 + 88888 + 1000 * 4, bilinen: 6, bilinmeyen: 1 } };
    expect(satisIptalSiparisleri([...TEMEL, ...IPTALLER, IADE])).toEqual(beklenen);
    expect(satisIptalSiparisleri([...TEMEL, IADE])).toEqual(DISI_YOK);
  });
  it('satisCiftSayimOzeti: iptal* o işlevden dolar, alış iadesiyle ayrık', () => {
    const o = satisCiftSayimOzeti([...HEPSI, IADE], IKIZLER);
    expect({ adet: o.iptalAdet, tutar: o.iptalTutar }).toEqual(satisIptalSiparisleri(HEPSI));
    expect(o.alisIadesiAdet).toBe(1);
  });
  it('teslimatOrani: iptal paydada kalır (karşılanmayan sipariş)', () => {
    expect(teslimatOrani(TEMEL).payda).toBe(2);
    expect(teslimatOrani(HEPSI).payda).toBe(HEPSI.length);
    expect(teslimatOrani(HEPSI).pay).toBe(2);
  });
});

/**
 * (b) KAYNAK beklentileri: ekranlar iptalsiz listeyi GERÇEKTEN okuyor («yazıldı ama bağlanmadı»). Yorum satırı beklentiyi karşılamaz.
 */
const kodu = (ad: string) => kodSatirlari(join(SRC_KOK, ad)).map(s => s.kod).join('\n');

describe('IC2–IC4 (b) — ekranlar iptalsiz listeyi okur', () => {
  it('CRMPage: ciro listesi iptalsizden türer; adet, ödeme, RFM ve aday detayı iptalsiz', () => {
    const c = kodu('pages/CRMPage.tsx');
    expect(c).toContain('const iptalsizSiparisler = useMemo(() => orders.filter(o => !siparisIptalMi(o)), [orders]);');
    expect(c).toContain('const ciroSiparisleri = useMemo(() => iptalsizSiparisler.filter(o => !mfKaynaksizMi(o)), [iptalsizSiparisler]);');
    expect(c).toContain('for (const o of iptalsizSiparisler)');
    expect(c).not.toContain('for (const o of orders)');
    for (const ad of ['paidOrders', 'cOrds', 'custOrders']) expect(c, ad).toContain(`const ${ad} = iptalsizSiparisler.filter(`);
  });
  it('DemandForecastPanel: liste okununca bir kez iptalsiz kurulur', () => {
    expect(kodu('components/DemandForecastPanel.tsx'))
      .toContain('const orders   = ordersSnap.docs.map(d => ({ id: d.id, ...d.data() } as RawOrder)).filter(o => !siparisIptalMi(o));');
  });
  it('AccountingModule iptal özetini görünümden bağımsız hesaplar ve SatislarTab\'a geçirir', () => {
    const c = kodu('components/AccountingModule.tsx');
    expect(c).toContain('const satisIptalSiparis = satisIptalSiparisleri(orders);');
    expect(c).toContain('iptalSiparisleri={satisIptalSiparis}');
    expect(kodu('components/accounting/SatislarTab.tsx')).toContain('data-iptal-notu');
  });
  it('AdminPage: adet, müşteri, ciro, departman çubuğu iptalsiz; geciken ödeme ortak işlev ve eşik', () => {
    const c = kodu('pages/AdminPage.tsx');
    expect(c).toContain('value: String(iptalsizSiparisler.length)');
    expect(c).toContain('new Set(iptalsizSiparisler.map(o=>o.customerName)');
    expect(c).toContain('const totalTRY = iptalsizSiparisler.filter(o => !mfKaynaksizMi(o)).reduce(');
    expect(c).toContain('value: iptalsizSiparisler.length, max: Math.max(iptalsizSiparisler.length, 1)');
    expect(c).toContain('count: gecikmisOdemeler(orders, { simdi: Date.now(), gun: GECIKME_ESIK_GUN }).sayi');
  });
  it('TerritoryModule, Pano ısı haritası ve gecikme eşiği, Raporlar kapısı, yapay zekâ bağlamı', () => {
    expect(kodu('components/TerritoryModule.tsx')).toContain('const matchedOrders = orders.filter(o => !siparisIptalMi(o) && ');
    const d = kodu('pages/DashboardPage.tsx');
    expect(d).toContain('haftaIciIsiHaritasi(orders.filter(o => !siparisIptalMi(o)))');
    expect(d).toContain('gecikmisOdemeler(orders, { simdi: Date.now(), gun: GECIKME_ESIK_GUN })');
    expect(d).not.toContain('30+ gün gecikmiş');
    expect(d).not.toContain('overdue 30+ days');
    expect(kodu('pages/RaporlarPage.tsx')).toContain(
      'return [...ordersProp.filter(o => !mfKaynaksizMi(o) && !alisIadesiSiparisiMi(o) && !(siparisIptalMi(o) && mfIkiziListede(o, gidenNo))), ...mikroOrders];');
    const a = kodu('App.tsx');
    expect(a).toContain('(${thisMonth.filter(o => !siparisIptalMi(o)).length} sipariş)');
    expect(a).toContain('const musteriSiparisleri = orders.filter(o => !alisIadesiSiparisiMi(o));');
    expect(a).toContain('Toplam Sipariş: ${musteriSiparisleri.length} | İptal Oranı');
    expect(a).toContain('musteriSiparisleri.filter(siparisIptalMi).length / musteriSiparisleri.length');
  });
});

/**
 * (b) Dilim 2 (şartname «iptal raporlar» IR1 / IR4): Raporlar'ın ortak `orders` listesi iptalsizdir; iptali bilerek okuyan yer ham
 * listeyi ADIYLA (`tumSiparisler`) ister. Yeni bir dosya ham listeyi okuyacaksa bu listeye bilerek eklenir.
 */
describe('IR4 — ham sipariş listesi (`tumSiparisler`) yalnız iptali bilerek okuyan dosyalarda', () => {
  const HAM_LISTE_OKUYANLAR = [
    'src/components/AnalyticsPanel.tsx',
    'src/components/reports/CrmRapor.tsx',
    'src/components/reports/GenelRapor.tsx',
    'src/components/reports/LojistikRapor.tsx',
    'src/components/reports/crm/CrmBloklar10.tsx',
    'src/components/reports/crm/CrmBloklar2.tsx',
    'src/components/reports/crm/CrmBloklar6.tsx',
    'src/components/reports/crm/CrmBloklar9.tsx',
    'src/components/reports/genel/GenelBloklar3.tsx',
    'src/components/reports/genel/GenelBloklar5.tsx',
    'src/components/reports/genel/GenelBloklar6.tsx',
    'src/components/reports/useReportsData.ts',
    'src/pages/RaporlarPage.tsx',
  ];
  /** Bütünüyle satış paneli olan dosyalar: ham listeyi hiç okumaz. */
  const YASAKLI = [
    'EnvanterRapor', 'IKRapor', 'UrunlerRapor', 'genel/GenelBloklar1', 'genel/GenelBloklar2', 'genel/GenelBloklar4',
    'crm/CrmBloklar1', 'crm/CrmBloklar3', 'crm/CrmBloklar4', 'crm/CrmBloklar7', 'crm/CrmBloklar8',
  ].map(ad => `src/components/reports/${ad}.tsx`);
  const okuyanlar = kaynakDosyalari(SRC_KOK)
    .filter(yol => kodSatirlari(yol).some(s => /\btumSiparisler\b/.test(s.kod)))
    .map(gorece).sort();

  it('(a) RaporlarPage: `orders` `tumSiparisler`den iptal süzgeciyle türer', () => {
    expect(kodu('pages/RaporlarPage.tsx'))
      .toContain('const orders = useMemo(() => tumSiparisler.filter(o => !siparisIptalMi(o)), [tumSiparisler]);');
  });
  it('(b) okuyan dosyaların TAM listesi', () => {
    expect(okuyanlar).toEqual([...HAM_LISTE_OKUYANLAR].sort());
  });
  it('(b) satış dosyaları listede yok (ve yerlerinde duruyor)', () => {
    const tumu = new Set(kaynakDosyalari(SRC_KOK).map(gorece));
    expect(YASAKLI.filter(d => !tumu.has(d))).toEqual([]);
    expect(YASAKLI.filter(d => okuyanlar.includes(d))).toEqual([]);
  });
});
