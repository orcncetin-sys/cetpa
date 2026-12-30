/**
 * butce.ts: Satın Alma Bütçesi ekranının saf hesapları (şartname BE2 / BE3 / BE4, 30.12.2026).
 *
 * Harcanan sunucudan gelir (ay × stok kartı kategorisi). Buradaki tek iş eşlemek ve toplamak; BİLİNMEYEN hiçbir yerde 0 olmaz.
 * 0 yalnız şunlar birlikteyken yazılır: kaydın ayı eldeki yanıtta var VE kategori kartlarda var VE o ayda harcaması yok.
 * Kayıttaki eski `spent` alanı OKUNMAZ.
 */
import { genelKategoriMi } from '../../lib/genelKategori';
import { bilinenSayi } from '../para';
import type { Harcama } from '../../server/rapor/satinAlmaHarcamasi';

/** `purchaseBudgets` belgesinin bu hesapların okuduğu alanları (eski kayıtta her biri bozuk olabilir). */
export interface ButceKaydi { category?: unknown; allocated?: unknown; period?: unknown }

/** Uç tek istekte en çok bu kadar ay alır; ekran en yeni ayları sorar. */
export const BUTCE_AY_SINIRI = 24;

export const AY_DESENI = /^\d{4}-(0[1-9]|1[0-2])$/;
const kurus = (x: number): number => Math.round(x * 100) / 100;
const metinOku = (x: unknown): string => (typeof x === 'string' ? x.trim() : '');

/** Ayı `YYYY-MM` ve tutarı pozitif sayı olan kayıt; değilse `null`. */
function gecerli(b: ButceKaydi): { ay: string; tutar: number } | null {
  const ay = typeof b.period === 'string' && AY_DESENI.test(b.period) ? b.period : null;
  const tutar = bilinenSayi(b.allocated) ? Number(b.allocated) : NaN;
  return ay !== null && Number.isFinite(tutar) && tutar > 0 ? { ay, tutar } : null;
}

export interface ButceAylari {
  /** Uçtan istenecek aylar: yeniden eskiye, tekrarsız, en çok `BUTCE_AY_SINIRI`. */
  aylar: string[];
  dahaEskiVar: boolean;
  /** Ayı ya da tutarı geçersiz kayıt SAYISI. */
  gecersizSayisi: number;
}

export function butceAylari(butceler: readonly ButceKaydi[]): ButceAylari {
  const gecerliler = butceler.map(gecerli);
  const hepsi = [...new Set(gecerliler.flatMap(g => (g ? [g.ay] : [])))].sort().reverse();
  return {
    aylar: hepsi.slice(0, BUTCE_AY_SINIRI),
    dahaEskiVar: hepsi.length > BUTCE_AY_SINIRI,
    gecersizSayisi: gecerliler.filter(g => g === null).length,
  };
}

export interface ButceBaglami {
  /** `inventory` boş değil. Boşken (yükleniyor ya da okunamadı) hiçbir harcanan yazılmaz. */
  kartVar: boolean;
  /** Stok kartlarındaki kategoriler (kırpılmamış olabilir; «Genel» burada elenir). */
  kategoriler: readonly string[];
  /** `butceAylari(...).aylar` */
  aylar: readonly string[];
  /** Eldeki yanıt; istek sürerken bir önceki yanıt olabilir, düştüyse `null`. */
  harcama: Harcama | null;
  yukleniyor: boolean;
}

export type HarcananDurumu =
  | { tur: 'tutar'; tutar: number }
  | { tur: 'yukleniyor' }
  /** Ekranda «—». */
  | { tur: 'bilinmiyor' }
  /** Ekranda «—» + «Bu kategori stok kartlarında yok». */
  | { tur: 'kategoriYok' };

export function harcananDurumu(b: ButceKaydi, c: ButceBaglami): HarcananDurumu {
  const g = gecerli(b);
  if (!g || !c.kartVar) return { tur: 'bilinmiyor' };
  const kategori = metinOku(b.category);
  if (!kategori || genelKategoriMi(kategori) || !c.kategoriler.some(k => k.trim() === kategori)) return { tur: 'kategoriYok' };
  if (!c.aylar.includes(g.ay)) return { tur: 'bilinmiyor' };
  const ay = c.harcama?.aylar.find(a => a.ay === g.ay);
  if (!ay) return { tur: c.yukleniyor ? 'yukleniyor' : 'bilinmiyor' };
  const satir = ay.kategoriler.find(k => k.kategori.trim() === kategori);
  return { tur: 'tutar', tutar: satir ? satir.tutar : 0 };
}

/** Kullanım yüzdesi (eksi olabilir, 100'ü aşabilir); bilinmiyorsa `null`. Çubuk genişliğini ekran 0-100'e sınırlar. */
export function kullanimYuzdesi(harcanan: HarcananDurumu, butce: unknown): number | null {
  const tutar = bilinenSayi(butce) ? Number(butce) : NaN;
  return harcanan.tur === 'tutar' && tutar > 0 ? (harcanan.tutar * 100) / tutar : null;
}

export interface UstToplamlar {
  /** Toplanacak geçerli kayıt yoksa `null`. */
  toplamButce: number | null;
  harcanan: Exclude<HarcananDurumu, { tur: 'kategoriYok' }>;
  yuzde: number | null;
}

/** Üç üst kart: yalnız geçerli ve istenen aylardaki kayıtlar; harcanan her kategori + ay çifti için BİR kez. */
export function ustToplamlar(butceler: readonly ButceKaydi[], c: ButceBaglami): UstToplamlar {
  const ciftler = new Map<string, HarcananDurumu>();
  let toplam = 0;
  for (const b of butceler) {
    const g = gecerli(b);
    if (!g || !c.aylar.includes(g.ay)) continue;
    toplam += g.tutar;
    ciftler.set(JSON.stringify([g.ay, metinOku(b.category)]), harcananDurumu(b, c));
  }
  if (ciftler.size === 0) return { toplamButce: null, harcanan: { tur: 'bilinmiyor' }, yuzde: null };
  const durumlar = [...ciftler.values()];
  let harcanan: UstToplamlar['harcanan'];
  if (durumlar.some(d => d.tur === 'bilinmiyor' || d.tur === 'kategoriYok')) harcanan = { tur: 'bilinmiyor' };
  else if (durumlar.some(d => d.tur === 'yukleniyor')) harcanan = { tur: 'yukleniyor' };
  else harcanan = { tur: 'tutar', tutar: kurus(durumlar.reduce((t, d) => (d.tur === 'tutar' ? t + d.tutar : t), 0)) };
  const toplamButce = kurus(toplam);
  return { toplamButce, harcanan, yuzde: kullanimYuzdesi(harcanan, toplamButce) };
}

export interface AyNotu {
  ay: string;
  /** Kategorisiz tutar sıfırsa `null`. */
  kategorisiz: { tutar: number; stokKodu: number } | null;
  netiBilinmeyenSatir: number;
  faturasizGirisSatiri: number;
}

/** Listede bütçesi olan aylardan söylenecek şeyi olanlar, yeniden eskiye. `gunuOkunamayanSatir` aysızdır, yanıttan okunur. */
export function ayNotlari(butceler: readonly ButceKaydi[], c: Pick<ButceBaglami, 'aylar' | 'harcama'>): AyNotu[] {
  const butceli = new Set(butceAylari(butceler).aylar);
  return c.aylar.flatMap(ay => {
    const v = butceli.has(ay) ? c.harcama?.aylar.find(a => a.ay === ay) : undefined;
    if (!v || (v.kategorisiz.tutar === 0 && v.netiBilinmeyenSatir === 0 && v.faturasizGirisSatiri === 0)) return [];
    return [{
      ay,
      kategorisiz: v.kategorisiz.tutar === 0 ? null : v.kategorisiz,
      netiBilinmeyenSatir: v.netiBilinmeyenSatir,
      faturasizGirisSatiri: v.faturasizGirisSatiri,
    }];
  });
}
