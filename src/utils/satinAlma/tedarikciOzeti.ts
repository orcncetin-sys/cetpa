/**
 * tedarikciOzeti.ts — Satın Alma ekranının tedarikçi hesapları. SAF, TEK KAYNAK (şartname satın alma sayıları § 1.2, SS3–SS7).
 * Test: tedarikciOzeti.test.ts.
 *
 * Tedarikçiye hiç geçilmemiş (taslak, onay bekleyen, onaylı ama geçilmemiş) ve iptal / ret edilmiş sipariş tedarikçinin
 * skoruna, harcamaya ve borca yazılmaz; küme yüklemleri `lib/satinAlmaDurumu.ts`'tedir.
 */
import { acikTaahhut, tedarikciyeGecildi } from '../../lib/satinAlmaDurumu';
import { zamanDate } from '../zaman';

export type TedarikciSiparisi = {
  supplier: string;
  status?: unknown;
  totalAmount: number;
  createdAt?: unknown;
  expectedDate?: unknown;
};

export interface TedarikciSkoru {
  tedarikci: string;
  /** Tedarikçiye geçilen sipariş adedi (payda). */
  siparis: number;
  teslim: number;
  bekleyen: number;
  harcama: number;
  /** teslim ÷ siparis, yüzde. */
  skor: number;
}

/** SS3: geçilmiş siparişi olmayan tedarikçi listede yoktur. Skora göre azalan. */
export function skorkart(siparisler: readonly TedarikciSiparisi[]): TedarikciSkoru[] {
  const tablo = new Map<string, Omit<TedarikciSkoru, 'skor'>>();
  for (const po of siparisler.filter(tedarikciyeGecildi)) {
    const tedarikci = po.supplier || '—';
    const s = tablo.get(tedarikci) ?? { tedarikci, siparis: 0, teslim: 0, bekleyen: 0, harcama: 0 };
    s.siparis++;
    s.harcama += po.totalAmount;
    if (acikTaahhut(po)) s.bekleyen++; else s.teslim++;
    tablo.set(tedarikci, s);
  }
  return [...tablo.values()]
    .map(s => ({ ...s, skor: Math.round((s.teslim / s.siparis) * 100) }))
    .sort((a, b) => b.skor - a.skor);
}

export interface HarcamaSatiri {
  /** `null` ↔ «Diğer» satırı. */
  tedarikci: string | null;
  /** «Diğer» satırındaki tedarikçi sayısı; öbür satırlarda 0. */
  digerAdedi: number;
  tutar: number;
  /** Toplam içindeki pay; her satırda ayrı yuvarlanır (toplamın 100 olması aranmaz). */
  yuzde: number;
  /** Çubuk genişliği: «Diğer» dâhil basılan satırların en büyüğüne göre. */
  genislik: number;
}

/** Ayrı satır olarak basılan tedarikçi sayısı. */
const HARCAMA_SATIRI = 8;

/** SS5: toplam BÜTÜN tedarikçilerin. Satır yoksa ya da toplam 0 ise `null` (blok çizilmez). */
export function tedarikciHarcamasi(siparisler: readonly TedarikciSiparisi[]): { toplam: number; satirlar: HarcamaSatiri[] } | null {
  const tablo = new Map<string, number>();
  for (const po of siparisler.filter(tedarikciyeGecildi)) {
    if (!po.supplier) continue;
    tablo.set(po.supplier, (tablo.get(po.supplier) ?? 0) + po.totalAmount);
  }
  const sirali = [...tablo].sort(([, a], [, b]) => b - a);
  const toplam = sirali.reduce((s, [, v]) => s + v, 0);
  if (sirali.length === 0 || toplam === 0) return null;
  const ham: { tedarikci: string | null; digerAdedi: number; tutar: number }[] =
    sirali.slice(0, HARCAMA_SATIRI).map(([tedarikci, tutar]) => ({ tedarikci, digerAdedi: 0, tutar }));
  const kalan = sirali.slice(HARCAMA_SATIRI);
  if (kalan.length > 0) ham.push({ tedarikci: null, digerAdedi: kalan.length, tutar: kalan.reduce((s, [, v]) => s + v, 0) });
  const enBuyuk = Math.max(...ham.map(s => s.tutar));
  return {
    toplam,
    satirlar: ham.map(s => ({ ...s, yuzde: Math.round((s.tutar / toplam) * 100), genislik: Math.round((s.tutar / enBuyuk) * 100) })),
  };
}

export interface TeslimSuresi { tedarikci: string; ortalamaGun: number; adet: number }

/** SS7: oluşturma → beklenen teslim tarihi ortalaması; kısa süreden uzuna ilk sekiz tedarikçi. */
export function teslimSureleri(siparisler: readonly TedarikciSiparisi[]): TeslimSuresi[] {
  const tablo = new Map<string, number[]>();
  for (const po of siparisler.filter(tedarikciyeGecildi)) {
    const created = zamanDate(po.createdAt);
    const expected = zamanDate(po.expectedDate);
    if (!created || !expected) continue;
    const days = Math.round((expected.getTime() - created.getTime()) / 86400000);
    if (days <= 0 || days > 365) continue;
    tablo.set(po.supplier, [...(tablo.get(po.supplier) ?? []), days]);
  }
  return [...tablo]
    .map(([tedarikci, gunler]) => ({ tedarikci, ortalamaGun: Math.round(gunler.reduce((s, d) => s + d, 0) / gunler.length), adet: gunler.length }))
    .sort((a, b) => a.ortalamaGun - b.ortalamaGun)
    .slice(0, 8);
}

/**
 * SS7, tedarikçi portalı ve tedarikçi kartı: liste BÜTÜN siparişleri taşır (önce açık taahhütler, sonra kalanların hepsi);
 * açık adet ve bakiye yalnız açık taahhütten.
 */
export function portalOzeti<T extends TedarikciSiparisi>(siparisler: readonly T[]): { sirali: T[]; acikAdet: number; bakiye: number } {
  const acik = siparisler.filter(acikTaahhut);
  return {
    sirali: [...acik, ...siparisler.filter(po => !acikTaahhut(po))],
    acikAdet: acik.length,
    bakiye: acik.reduce((s, po) => s + po.totalAmount, 0),
  };
}
