/**
 * alanSayimi.ts — ekranların varsaydığı alanların KAPSAMA sayımı (YY-2.5a; saf çekirdek, salt okunur).
 *
 * Koleksiyon başına TEK sorgu, tek geçiş: `count(*)` + alan başına `count(*) FILTER (WHERE …)`. Koleksiyon ve alan adları SQL
 * metnine GİRMEZ, sorgu parametresi olarak gider (`coll = $1`, `data->$2`). Takma adlar alan SIRASINI taşır (`a0_…`, `a1_…`),
 * alan adından türetilmez. Alan DEĞERİ, kayıt kimliği ve kiracı kimliği hiçbir yerde okunmaz ya da döndürülmez.
 * Sayılar çökme sayısı DEĞİL, alan düzeyi kapsama sayısıdır (üst sınır): ekranların kendi süzgeçleri uygulanmaz.
 */
import type { AlanVarsayimi } from '../lib/ekranAlanVarsayimi';

export interface AlanSayimSorgusu { sql: string; parametreler: string[] }

/** Yedi tür sayacı + `bos` (metnin alt kümesi) + `uygunsuz`; yanıttaki alan düzeyi kayıt. */
export interface AlanSayimi {
  beklenen: AlanVarsayimi['tur']; zorunlu: boolean;
  yok: number; nul: number; metin: number; bos: number; sayi: number; mantiksal: number; nesne: number; dizi: number; uygunsuz: number;
}
export interface KoleksiyonSayimi { toplam: number; etiketsiz: number; uygunsuzSatir: number; alanlar: Record<string, AlanSayimi> }
export type KoleksiyonSonucu = KoleksiyonSayimi | { hata: true };

export interface AlanSayimOzeti {
  koleksiyon: number; olculen: number; bos: number; hatali: string[]; tamam: boolean; uygunsuzAlan: number; uygunsuzSatirToplami: number;
}

/** `jsonb_typeof` değeri: anahtar yoksa ya da belge nesne değilse SQL NULL. */
function uygunsuzYuklemi(alan: AlanVarsayimi, t: string): string {
  switch (alan.tur) {
    case 'metin': return alan.zorunlu ? `${t} IS DISTINCT FROM 'string'` : `${t} IN ('number', 'boolean', 'object', 'array')`;
    case 'sayi': return alan.zorunlu ? `${t} IS DISTINCT FROM 'number'` : `(${t} IS NOT NULL AND ${t} NOT IN ('null', 'number'))`;
    case 'dizi': return alan.zorunlu ? `${t} IS DISTINCT FROM 'array'` : `(${t} IS NOT NULL AND ${t} NOT IN ('null', 'array'))`;
  }
}

/** Bir koleksiyon için `{ sql, parametreler }`: `$1` koleksiyon, `$(dizin + 2)` alan adı. */
export function alanSayimSorgusu(koleksiyon: string, alanlar: readonly AlanVarsayimi[]): AlanSayimSorgusu {
  const parcalar: string[] = ['count(*)::int AS toplam', `(count(*) FILTER (WHERE NOT (data ? 'companyId')))::int AS etiketsiz`];
  const yuklemler: string[] = [];
  const sayac = (ad: string, kosul: string): void => { parcalar.push(`(count(*) FILTER (WHERE ${kosul}))::int AS ${ad}`); };
  alanlar.forEach((alan, i) => {
    const p = `$${i + 2}::text`;
    const t = `jsonb_typeof(data->${p})`;
    sayac(`a${i}_yok`, `${t} IS NULL`);
    sayac(`a${i}_nul`, `${t} = 'null'`);
    sayac(`a${i}_metin`, `${t} = 'string'`);
    sayac(`a${i}_bos`, `data->>${p} = ''`);
    sayac(`a${i}_sayi`, `${t} = 'number'`);
    sayac(`a${i}_mantiksal`, `${t} = 'boolean'`);
    sayac(`a${i}_nesne`, `${t} = 'object'`);
    sayac(`a${i}_dizi`, `${t} = 'array'`);
    const yuklem = uygunsuzYuklemi(alan, t);
    sayac(`a${i}_uygunsuz`, yuklem);
    yuklemler.push(`(${yuklem})`);
  });
  if (yuklemler.length > 0) parcalar.splice(2, 0, `(count(*) FILTER (WHERE ${yuklemler.join(' OR ')}))::int AS uygunsuz_satir`);
  else parcalar.splice(2, 0, '0 AS uygunsuz_satir');
  return { sql: `SELECT ${parcalar.join(', ')} FROM docs WHERE coll = $1`, parametreler: [koleksiyon, ...alanlar.map(a => a.alan)] };
}

const SAYAC_ADLARI = ['yok', 'nul', 'metin', 'bos', 'sayi', 'mantiksal', 'nesne', 'dizi', 'uygunsuz'] as const;

/**
 * Sorgu satırını koleksiyon nesnesine çevirir. Sayılar `Number` ile çevrilir; herhangi biri sonlu değilse (ya da satır yoksa)
 * koleksiyon `{ hata: true }` döner — bilinmeyen sayı sıfıra çevrilmez.
 * `uygunsuz` KATI kuraldır (SQL'de yazılı); boş dize uygunsuz değildir (`bos` olarak görünür).
 */
export function alanSayimSatiriniCevir(alanlar: readonly AlanVarsayimi[], satir: Readonly<Record<string, unknown>> | undefined): KoleksiyonSonucu {
  if (!satir) return { hata: true };
  const oku = (ad: string): number | null => {
    const v = Number(satir[ad]);
    return Number.isFinite(v) && satir[ad] !== null && satir[ad] !== undefined && satir[ad] !== '' ? v : null;
  };
  const toplam = oku('toplam'); const etiketsiz = oku('etiketsiz'); const uygunsuzSatir = oku('uygunsuz_satir');
  if (toplam === null || etiketsiz === null || uygunsuzSatir === null) return { hata: true };
  const sonuc: Record<string, AlanSayimi> = {};
  for (let i = 0; i < alanlar.length; i++) {
    const a = alanlar[i];
    const sayilar: Record<string, number> = {};
    for (const ad of SAYAC_ADLARI) {
      const v = oku(`a${i}_${ad}`);
      if (v === null) return { hata: true };
      sayilar[ad] = v;
    }
    sonuc[a.alan] = {
      beklenen: a.tur, zorunlu: a.zorunlu,
      yok: sayilar.yok, nul: sayilar.nul, metin: sayilar.metin, bos: sayilar.bos, sayi: sayilar.sayi,
      mantiksal: sayilar.mantiksal, nesne: sayilar.nesne, dizi: sayilar.dizi, uygunsuz: sayilar.uygunsuz,
    };
  }
  return { toplam, etiketsiz, uygunsuzSatir, alanlar: sonuc };
}

/** Koleksiyon sonuçlarından özet; `hata` olan koleksiyon toplamlara girmez, `hatali`da adıyla görünür. */
export function alanSayimOzeti(sonuclar: Readonly<Record<string, KoleksiyonSonucu>>): AlanSayimOzeti {
  const ozet: AlanSayimOzeti = { koleksiyon: 0, olculen: 0, bos: 0, hatali: [], tamam: true, uygunsuzAlan: 0, uygunsuzSatirToplami: 0 };
  for (const [ad, s] of Object.entries(sonuclar)) {
    ozet.koleksiyon++;
    if ('hata' in s) { ozet.hatali.push(ad); continue; }
    ozet.olculen++;
    if (s.toplam === 0) ozet.bos++;
    ozet.uygunsuzSatirToplami += s.uygunsuzSatir;
    for (const alan of Object.values(s.alanlar)) if (alan.uygunsuz > 0) ozet.uygunsuzAlan++;
  }
  ozet.tamam = ozet.hatali.length === 0;
  return ozet;
}
