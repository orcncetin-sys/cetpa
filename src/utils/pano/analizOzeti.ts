/**
 * analizOzeti.ts: «Gemini ile Analiz Et» düğmesinin modele gönderdiği ÖZET. Test: analizOzeti.test.ts.
 *
 * NEDEN VAR: ham sipariş / aday / stok kayıtlarının tamamı gidiyordu; gövde sunucu sınırını aşıyor ve kişisel alanlar
 * (ad, e-posta, telefon, vergi no, adres, notlar) ile maliyet / tedarikçi alanları isteme giriyordu.
 *
 * Kurallar:
 *   • BEYAZ LİSTE: nesne yayılmaz (`...kayit` yok); tipte olmayan alan çıktıya giremez.
 *   • Para / miktar hesabı YENİ YAZILMAZ: projenin mevcut yardımcıları kullanılır.
 *   • Bir kovada hiç bilinen değer yoksa alan YAZILMAZ (0 yazılmaz); bilinmeyen varsa adedi ayrıca yazılır.
 *   • Her dizgi en çok 80 karakter; boş olan `(belirtilmemiş)`.
 *   • Saat okumaz. Saf.
 */
import type { InventoryItem, Lead, Order } from '../../types';
import { siparisIptalMi, siparisTutari } from '../siparis';
import { bilinenSayi, ekranTutari, toplaBilinen, type Tutar } from '../para';
import { mfKaynaksizMi } from '../../lib/mfKaynagi';
import { mfKaynaksizSay } from '../muhasebe/faturasizDisi';
import { satirCirosu } from '../siparisler/siparisKarlilik';
import { gunAnahtari, zamanMs } from '../zaman';
import { durumDagilimi, dusukStokKalemleri, panoEnCokSatanlar, varsayilanEsik, PANO_DURUMLARI } from './stokSevkiyat';

export interface PanoAnalizGirdisi { orders: Order[]; leads: Lead[]; inventory: InventoryItem[]; revenue: number }

export interface TutarKovasi { adet: number; tutar?: number; tutariBilinmeyen?: number }
export interface MusteriTipiKovalari<T> { B2B: T; Retail: T; diger: T }
export interface SinirliListe { liste: { ad: string; adet: number }[]; diger: number }
export interface CokSatanOzeti { ad: string; miktar?: number; miktariBilinmeyen?: number; tutar?: number; tutariBilinmeyen?: number }

export interface PanoAnalizOzeti {
  siparis: {
    adet: number;
    durum: Record<string, number>;
    iptalAdet: number;
    kaynaksizAdet: number;
    toplamTutar?: number;
    tutariBilinmeyen?: number;
    musteriTipi: MusteriTipiKovalari<TutarKovasi>;
    tarihAraligi?: { ilk: string; son: string };
    tarihiBilinmeyen: number;
    enCokSatan: CokSatanOzeti[];
  };
  aday: {
    adet: number;
    durum: Record<string, number>;
    musteriTipi: MusteriTipiKovalari<number>;
    sehir: SinirliListe;
    sektor: SinirliListe;
  };
  envanter: {
    kalem: number;
    esikAlti: number;
    stokBilinmeyen: number;
    esikBilinmeyen: number;
    sifirStok: number;
    eksiStok: number;
    kategori: SinirliListe;
    dusukStok: { sku: string; ad: string; stok: number; esik: number }[];
  };
  ciro?: number;
  ciroBilinmiyor?: true;
}

const DIZGI_SINIRI = 80;
/** Kayıt yoksa `Lead['status']` değerlerinin hepsi 0 görünsün; `Record` anahtarı tip ile listeyi eşit tutar. */
const ADAY_DURUMLARI = Object.keys({
  New: 0, Contacted: 0, Qualified: 0, Proposal: 0, Negotiation: 0, Closed: 0, 'Closed Won': 0, 'Closed Lost': 0,
} satisfies Record<Lead['status'], number>);

function metin(x: unknown): string {
  const s = typeof x === 'string' ? x.trim() : '';
  return s === '' ? '(belirtilmemiş)' : s.slice(0, DIZGI_SINIRI);
}

/** Bilinen değer varsa toplamı, bilinmeyen varsa adedi; ikisi de yoksa anahtar oluşmaz. */
const tutarAlanlari = (t: Tutar) => ({
  ...(t.bilinen > 0 ? { tutar: ekranTutari(t) } : {}),
  ...(t.bilinmeyen > 0 ? { tutariBilinmeyen: t.bilinmeyen } : {}),
});

const tipi = (x: unknown): 'B2B' | 'Retail' | 'diger' => (x === 'B2B' || x === 'Retail' ? x : 'diger');

function sinirliListe(degerler: readonly unknown[], sinir: number): SinirliListe {
  // `Map`: serbest metin anahtarı ('constructor' adlı şehir düz nesnede sayımı bozardı).
  const sayim = new Map<string, number>();
  for (const d of degerler) { const ad = metin(d); sayim.set(ad, (sayim.get(ad) ?? 0) + 1); }
  const sirali = [...sayim].map(([ad, adet]) => ({ ad, adet })).sort((a, b) => b.adet - a.adet || a.ad.localeCompare(b.ad, 'tr'));
  return { liste: sirali.slice(0, sinir), diger: sirali.slice(sinir).reduce((t, x) => t + x.adet, 0) };
}

function siparisOzeti(orders: readonly Order[]): PanoAnalizOzeti['siparis'] {
  const ciroKumesi = orders.filter(o => !siparisIptalMi(o) && !mfKaynaksizMi(o));
  const toplam = toplaBilinen(ciroKumesi, siparisTutari);
  const kova = (tip: 'B2B' | 'Retail' | 'diger'): TutarKovasi => {
    const liste = ciroKumesi.filter(o => tipi(o.customerType) === tip);
    return { adet: liste.length, ...tutarAlanlari(toplaBilinen(liste, siparisTutari)) };
  };
  const durum = durumDagilimi(orders, PANO_DURUMLARI);

  const tarihler: number[] = [];
  for (const o of orders) {
    const ms = zamanMs(o.createdAt ?? o.syncedAt);
    if (ms !== null) tarihler.push(ms);
  }
  tarihler.sort((a, b) => a - b);
  const ilk = gunAnahtari(tarihler[0]);
  const son = gunAnahtari(tarihler[tarihler.length - 1]);

  const { urunler } = panoEnCokSatanlar(orders.filter(o => !siparisIptalMi(o)), 10, satirCirosu);

  return {
    adet: orders.length,
    durum: { ...durum.sayilar, diger: durum.diger },
    iptalAdet: orders.filter(siparisIptalMi).length,
    kaynaksizAdet: mfKaynaksizSay(orders).adet,
    ...(toplam.bilinen > 0 ? { toplamTutar: ekranTutari(toplam) } : {}),
    ...(toplam.bilinmeyen > 0 ? { tutariBilinmeyen: toplam.bilinmeyen } : {}),
    musteriTipi: { B2B: kova('B2B'), Retail: kova('Retail'), diger: kova('diger') },
    ...(ilk !== null && son !== null ? { tarihAraligi: { ilk, son } } : {}),
    tarihiBilinmeyen: orders.length - tarihler.length,
    enCokSatan: urunler.map(u => ({
      ad: metin(u.ad),
      ...(u.adet.bilinen > 0 ? { miktar: ekranTutari(u.adet) } : {}),
      ...(u.adet.bilinmeyen > 0 ? { miktariBilinmeyen: u.adet.bilinmeyen } : {}),
      ...tutarAlanlari(u.ciro),
    })),
  };
}

function adayOzeti(leads: readonly Lead[]): PanoAnalizOzeti['aday'] {
  const durum: Record<string, number> = Object.fromEntries([...ADAY_DURUMLARI, 'diger'].map(k => [k, 0]));
  const musteriTipi = { B2B: 0, Retail: 0, diger: 0 };
  for (const l of leads) {
    durum[ADAY_DURUMLARI.includes(l.status) ? l.status : 'diger'] += 1;
    musteriTipi[tipi(l.customerType)] += 1;
  }
  return {
    adet: leads.length,
    durum,
    musteriTipi,
    sehir: sinirliListe(leads.map(l => l.city), 10),
    sektor: sinirliListe(leads.map(l => l.sector), 10),
  };
}

function envanterOzeti(inventory: readonly InventoryItem[]): PanoAnalizOzeti['envanter'] {
  const { dusuk, stokBilinmeyen, esikBilinmeyen } = dusukStokKalemleri(inventory);
  const duzeyler = inventory.filter(k => bilinenSayi(k.stockLevel)).map(k => Number(k.stockLevel));
  return {
    kalem: inventory.length,
    esikAlti: dusuk.length,
    stokBilinmeyen: stokBilinmeyen.length,
    esikBilinmeyen: esikBilinmeyen.length,
    sifirStok: duzeyler.filter(n => n === 0).length,
    eksiStok: duzeyler.filter(n => n < 0).length,
    kategori: sinirliListe(inventory.map(k => k.category), 15),
    // `dusuk` kalemlerinde stok ve eşik BİLİNİR (`dusukStokKalemleri` sözleşmesi).
    dusukStok: dusuk
      .map(k => ({ sku: metin(k.sku), ad: metin(k.name), stok: Number(k.stockLevel), esik: Number(varsayilanEsik(k)) }))
      .sort((a, b) => a.stok - b.stok || a.sku.localeCompare(b.sku, 'tr'))
      .slice(0, 15),
  };
}

export function panoAnalizOzeti(girdi: PanoAnalizGirdisi): PanoAnalizOzeti {
  return {
    siparis: siparisOzeti(girdi.orders),
    aday: adayOzeti(girdi.leads),
    envanter: envanterOzeti(girdi.inventory),
    ...(Number.isFinite(girdi.revenue) ? { ciro: girdi.revenue } : { ciroBilinmiyor: true as const }),
  };
}
