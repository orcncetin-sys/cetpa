/**
 * ekstreOku.ts — bankadan indirilen CSV ekstresinin okuyucusu (saf). Test: ekstreOku.test.ts.
 *
 * Dosyadaki bilgi satırları atlanır, başlık aranır; «Tarih / Tutar (işaretli, tek sütun) / Bakiye» zorunludur.
 * Okunamayan hiçbir hareket sessizce atlanmaz: `hatalar`'a satır numarasıyla girer. Satırlar zaman sırasında döner.
 */
import Papa from 'papaparse';
import { kucukHarf } from '../buyukHarf';
import { ekstreBakiyesi } from '../pano/raporVeriKatmani';
import { kurus } from './ekstreHareket';

export interface EkstreSatiri {
  tarih: string;
  saat?: string;
  tutar: number;
  bakiye: number;
  aciklama: string;
  referans?: string;
}

export type EkstreHataNedeni =
  | 'tarih takvimde yok' | 'tutar okunamadı' | 'bakiye okunamadı' | 'tarih okunamadı' | 'tırnak işareti kapanmıyor';

export interface EkstreHatasi { satirNo: number; neden: EkstreHataNedeni }

export interface EkstreSonucu {
  taninmadi: false;
  satirlar: EkstreSatiri[];
  hatalar: EkstreHatasi[];
  sifirTutarli: number;
  zincirKirigi: number;
  yonBelirsiz: boolean;
  isaretSupheli: boolean;
  /** Tutar / bakiye hücrelerinde görülen birim sonekleri (`TL` = `TRY`). */
  birimler: string[];
  ilkTarih: string | null;
  sonTarih: string | null;
  girisToplami: number;
  /** Çıkışların toplamı, artı sayı olarak. */
  cikisToplami: number;
}

export type EkstreOkuma = EkstreSonucu | { taninmadi: true; neden: 'sutun' | 'borc-alacak' };

/** Geçerli UTF-8 ise UTF-8 (BOM atılır), değilse windows-1254. */
export function ekstreMetni(baytlar: ArrayBuffer): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(baytlar);
  } catch {
    return new TextDecoder('windows-1254').decode(baytlar);
  }
}

/** Metin alanı temizliği: NUL atılır, `n` UTF-16 birimine kesilir; kesimde eşi kalmayan yüksek vekil de atılır. */
export function metniKes(s: string, n: number): string {
  return s.replace(/\u0000/g, '').slice(0, n).replace(/[\uD800-\uDBFF]$/, '');
}

const KATLAMA: Record<string, string> = { ç: 'c', ğ: 'g', ı: 'i', ö: 'o', ş: 's', ü: 'u' };
const katla = (hucre: string): string => kucukHarf(hucre.trim()).replace(/[çğıöşü]/g, h => KATLAMA[h]);

interface Sutunlar { tarih: number; tutar: number; bakiye: number; aciklama: number; saat: number; referans: number }
interface Baslik { satir: number; ayrac: string; sutunlar: Sutunlar }

/** Satırda en çok geçen ayraç; eşitlikte `;`, sekme, `,` sırasıyla. */
function ayracSec(satir: string): string {
  let secilen = ';';
  let enCok = 0;
  for (const aday of [';', '\t', ',']) {
    const sayi = satir.split(aday).length - 1;
    if (sayi > enCok) { secilen = aday; enCok = sayi; }
  }
  return secilen;
}

/** Tarih, tutar ve bakiye sütunlarının üçü de bulunan ilk satır. */
function baslikBul(satirlar: string[]): Baslik | 'borc-alacak' | null {
  for (let i = 0; i < satirlar.length; i++) {
    const ayrac = ayracSec(satirlar[i]);
    const h = satirlar[i].split(ayrac).map(katla);
    const bakiye = h.findIndex(x => x.includes('bakiye') && !x.includes('kullanilabilir'));
    const ilk = (kosul: (x: string) => boolean) => h.findIndex((x, j) => j !== bakiye && kosul(x));
    let tarih = ilk(x => x.includes('islem tarihi'));
    if (tarih < 0) tarih = ilk(x => x.includes('tarih') && !x.includes('valor'));
    if (tarih < 0) tarih = ilk(x => x.includes('tarih'));
    const tutar = h.findIndex((x, j) => j !== bakiye && j !== tarih && x.includes('tutar') && !x.includes('bakiye'));
    if (bakiye < 0 || tarih < 0 || tutar < 0) continue;
    // Borç ve alacağı (ya da yönü) ayrı sütunda veren ekstre: çıkışlar giriş diye yüklenirdi.
    if (h.some(x => x.includes('borc') || x.includes('alacak') || x.includes('b/a'))) return 'borc-alacak';
    const istege = (...sozcukler: string[]) =>
      h.findIndex((x, j) => j !== bakiye && j !== tarih && j !== tutar && sozcukler.some(s => x.includes(s)));
    return {
      satir: i,
      ayrac,
      sutunlar: {
        tarih, tutar, bakiye,
        aciklama: istege('aciklama'), saat: istege('saat'), referans: istege('referans', 'dekont', 'belge'),
      },
    };
  }
  return null;
}

const iki = (n: string): string => n.padStart(2, '0');

function saatYaz(saat: string, dakika: string, saniye: string | undefined): string | null {
  if (Number(saat) > 23 || Number(dakika) > 59 || (saniye !== undefined && Number(saniye) > 59)) return null;
  return `${iki(saat)}:${dakika}`;
}

/** Saat sütunu hücresi: `S:DD`, `SS:DD`, `SS:DD:ss`, `SS.DD`, `SS.DD.ss`. */
function saatOku(hucre: string): string | null {
  const m = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(hucre) ?? /^(\d{2})\.(\d{2})(?:\.(\d{2}))?$/.exec(hucre);
  return m ? saatYaz(m[1], m[2], m[3]) : null;
}

type TarihOkuma = { durum: 'tamam'; tarih: string; saat?: string } | { durum: 'takvimde-yok' } | { durum: 'uymaz' };

function tarihOku(hucre: string): TarihOkuma {
  let yil: string, ay: string, gun: string;
  let zaman: [string, string, string | undefined] | null = null;
  const yerli = /^(\d{2})([./])(\d{2})\2(\d{4})$/.exec(hucre);
  const saatli = /^(\d{2})\.(\d{2})\.(\d{4}) (\d{2}):(\d{2})(?::(\d{2}))?$/.exec(hucre);
  const iso = /^(\d{4})-(\d{2})-(\d{2})(?:-(\d{2})\.(\d{2})\.(\d{2})\.\d{6})?$/.exec(hucre);
  if (yerli) {
    [, gun, , ay, yil] = yerli;
  } else if (saatli) {
    [, gun, ay, yil] = saatli;
    zaman = [saatli[4], saatli[5], saatli[6]];
  } else if (iso) {
    [, yil, ay, gun] = iso;
    if (iso[4] !== undefined) zaman = [iso[4], iso[5], iso[6]];
  } else {
    return { durum: 'uymaz' };
  }
  const saat = zaman ? saatYaz(...zaman) : undefined;
  if (saat === null) return { durum: 'uymaz' };
  const t = new Date(Date.UTC(Number(yil), Number(ay) - 1, Number(gun)));
  if (t.getUTCMonth() !== Number(ay) - 1 || t.getUTCDate() !== Number(gun)) return { durum: 'takvimde-yok' };
  return { durum: 'tamam', tarih: `${yil}-${ay}-${gun}`, saat };
}

/**
 * KATI sayı kapısı: `parseTRNumber` okuyamadığına 0, bozuk hücreye yanlış sayı döndürebildiği için hücre önce bu
 * biçime uymak zorunda. Ayrıştırmanın kendisi `ekstreBakiyesi`'ndedir (kopya yok).
 */
const SAYI = /^[+-]?(?:(?:[1-9]\d{0,2}(?:\.\d{3})+|\d+)(?:,\d{1,2})?|\d+\.\d{1,2})(?:\s*(TL|TRY|USD|EUR))?$/;

function sayiOku(hucre: string): { deger: number; birim: string | null } | null {
  const m = SAYI.exec(hucre);
  if (!m) return null;
  const deger = ekstreBakiyesi(hucre);
  if (deger === null || Math.abs(deger) >= 1e12) return null;
  return { deger, birim: m[1] === 'TL' ? 'TRY' : m[1] ?? null };
}

/** Zincir kuralı: önceki bakiye ± sonraki tutar = sonraki bakiye (kuruş) tutan komşu çift sayısı. */
function uyanCift(satirlar: readonly EkstreSatiri[], yon: 1 | -1): number {
  return satirlar.filter((x, i) => i > 0 && kurus(satirlar[i - 1].bakiye) + yon * kurus(x.tutar) === kurus(x.bakiye)).length;
}
const kirik = (satirlar: readonly EkstreSatiri[]): number => Math.max(0, satirlar.length - 1) - uyanCift(satirlar, 1);

const saatlerArtan = (satirlar: readonly EkstreSatiri[]): boolean =>
  satirlar.every((x, i) => x.saat !== undefined && (i === 0 || String(satirlar[i - 1].saat) <= x.saat));

/** Dosya sırasını zaman sırasına çevirir: önce tarihten, sonra zincirden, sonra saatten. */
function zamanSirasi(dosya: EkstreSatiri[]): { satirlar: EkstreSatiri[]; yonBelirsiz: boolean } {
  const ters = [...dosya].reverse();
  const duz = { satirlar: dosya, yonBelirsiz: false };
  const cevrik = { satirlar: ters, yonBelirsiz: false };
  if (dosya.length < 2) return duz;
  const ilk = dosya[0].tarih;
  const son = dosya[dosya.length - 1].tarih;
  if (ilk !== son) return ilk > son ? cevrik : duz;
  const [kirikDuz, kirikTers] = [kirik(dosya), kirik(ters)];
  if (kirikDuz !== kirikTers) return kirikDuz < kirikTers ? duz : cevrik;
  const [saatDuz, saatTers] = [saatlerArtan(dosya), saatlerArtan(ters)];
  if (saatDuz !== saatTers) return saatDuz ? duz : cevrik;
  return { satirlar: dosya, yonBelirsiz: true };
}

export function ekstreOku(metin: string): EkstreOkuma {
  const fizikselSatirlar = metin.split(/\r\n|\r|\n/);
  const baslik = baslikBul(fizikselSatirlar);
  if (baslik === null) return { taninmadi: true, neden: 'sutun' };
  if (baslik === 'borc-alacak') return { taninmadi: true, neden: 'borc-alacak' };
  const { sutunlar } = baslik;

  const cozum = Papa.parse<string[]>(fizikselSatirlar.slice(baslik.satir + 1).join('\n'), {
    delimiter: baslik.ayrac, newline: '\n', header: false, skipEmptyLines: false,
  });
  const tirnakHatali = new Set(cozum.errors.filter(e => e.type === 'Quotes').map(e => e.row));

  const okunan: EkstreSatiri[] = [];
  const hatalar: EkstreHatasi[] = [];
  const birimler = new Set<string>();
  let sifirTutarli = 0;
  // Dosyadaki 1 tabanlı satır: başlığın ardından başlar; tırnak içi satır sonları sonraki kayıtları kaydırır.
  let satirNo = baslik.satir + 2;

  cozum.data.forEach((kayit, i) => {
    const no = satirNo;
    satirNo += 1 + kayit.join('').split('\n').length - 1;
    const hata = (neden: EkstreHataNedeni) => hatalar.push({ satirNo: no, neden });
    if (tirnakHatali.has(i)) { hata('tırnak işareti kapanmıyor'); return; }

    const hucre = (j: number): string => (j < 0 ? '' : (kayit[j] ?? '').trim());
    const tarih = tarihOku(hucre(sutunlar.tarih));
    const tutar = sayiOku(hucre(sutunlar.tutar));
    const bakiye = sayiOku(hucre(sutunlar.bakiye));

    if (tarih.durum === 'uymaz') {
      if (tutar && bakiye) hata('tarih okunamadı');
      return; // alt bilgi ya da boş satır
    }
    if (tarih.durum === 'takvimde-yok') { hata('tarih takvimde yok'); return; }
    if (!tutar) { hata('tutar okunamadı'); return; }
    if (!bakiye) { hata('bakiye okunamadı'); return; }

    for (const b of [tutar.birim, bakiye.birim]) if (b) birimler.add(b);
    if (kurus(tutar.deger) === 0) { sifirTutarli++; return; }

    const saat = sutunlar.saat < 0 ? tarih.saat : saatOku(hucre(sutunlar.saat)) ?? undefined;
    const referans = metniKes(hucre(sutunlar.referans), 200);
    okunan.push({
      tarih: tarih.tarih,
      ...(saat ? { saat } : {}),
      tutar: tutar.deger,
      bakiye: bakiye.deger,
      aciklama: metniKes(hucre(sutunlar.aciklama), 500),
      ...(referans ? { referans } : {}),
    });
  });

  const { satirlar, yonBelirsiz } = zamanSirasi(okunan);
  const tarihler = satirlar.map(x => x.tarih).sort();
  const toplam = (yon: 1 | -1) =>
    satirlar.reduce((t, x) => (yon * x.tutar > 0 ? t + yon * kurus(x.tutar) : t), 0) / 100;

  return {
    taninmadi: false,
    satirlar,
    hatalar,
    sifirTutarli,
    zincirKirigi: kirik(satirlar),
    yonBelirsiz,
    isaretSupheli: uyanCift(satirlar, -1) > uyanCift(satirlar, 1),
    birimler: [...birimler].sort(),
    ilkTarih: tarihler[0] ?? null,
    sonTarih: tarihler.at(-1) ?? null,
    girisToplami: toplam(1),
    cikisToplami: toplam(-1),
  };
}
