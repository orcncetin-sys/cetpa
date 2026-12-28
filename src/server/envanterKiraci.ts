/**
 * envanterKiraci.ts — envanter ölçümünün kiracı bölümü: iki okuma sorgusunun metni ve saf çevirici. Yaprak modül: veritabanına
 * bağlanmaz, ortam okumaz.
 *
 * Çevirici koleksiyon başına damga biçimi ve satır sayısı döndürür. Damga DEĞERİ döndürülmez (yerine `k1`, `k2`, … etiketi);
 * belge kimliği ve belge içeriği hiç okunmaz. Etiketler yanıtlar arasında kararlı değildir.
 */
import {
  DELIBERATELY_UNSCOPED_COLLECTIONS, SERVER_ONLY_COLLECTIONS, TENANT_COLLECTIONS, USER_SCOPED_COLLECTIONS,
} from '../lib/collections.js';

/** Parametre: `['users']`. */
export const KULLANICI_SORGUSU = `SELECT id, data->'role' AS rol, data->'companyId' AS cid FROM docs WHERE coll = $1`;

/** Parametre yok; tablonun tamamını koleksiyon × damga biçimi × damga olarak gruplar. */
export const KIRILIM_SORGUSU = `SELECT coll,
  CASE
    WHEN jsonb_typeof(data) IS DISTINCT FROM 'object' THEN 'kokNesneDegil'
    WHEN NOT (data ? 'companyId') THEN 'yok'
    WHEN jsonb_typeof(data->'companyId') = 'null' THEN 'nul'
    WHEN jsonb_typeof(data->'companyId') <> 'string' THEN 'metinDisi'
    WHEN data->>'companyId' = '' THEN 'bos'
    ELSE 'dolu' END AS bicim,
  CASE WHEN jsonb_typeof(data) = 'object' AND jsonb_typeof(data->'companyId') = 'string' AND data->>'companyId' <> ''
       THEN data->>'companyId' END AS damga,
  count(*)::int AS satir
FROM docs GROUP BY 1, 2, 3`;

export interface BicimSayaci { dolu: number; yok: number; nul: number; bos: number; metinDisi: number; kokNesneDegil: number }
export type KoleksiyonSinifi = 'kiraci' | 'kullanici' | 'sunucu' | 'bilerekSinifsiz' | 'sinifsiz';
export type DamgaTuru = 'canli' | 'sistem' | 'eski';
export interface KiraciKirilimi {
  canliKiraci: number;                                   // küme boyutu
  damgalar: Array<{ etiket: string; tur: DamgaTuru; satir: number; koleksiyon: number }>;
  digerDamga: { adet: number; satir: number };           // sınırı aşan eski damgalar
  ayarDamga: { satir: number };                          // settings içinde kümede olmayan damga taşıyan satırlar
  bicim: BicimSayaci;                                    // tüm tablo
  siniflar: Record<KoleksiyonSinifi, { koleksiyon: number; satir: number; bicim: BicimSayaci }>;
  koleksiyonlar: Array<{ ad: string; sinif: KoleksiyonSinifi; satir: number; bicim: BicimSayaci; damga: Record<string, number> }>;
  koleksiyonKesildi: boolean;
}

const ESKI_DAMGA_SINIRI = 50;
const KOLEKSIYON_SINIRI = 400;
const TUR_SIRASI: Record<DamgaTuru, number> = { canli: 0, sistem: 1, eski: 2 };

const SINIFLAR = new Map<string, KoleksiyonSinifi>(([
  [TENANT_COLLECTIONS, 'kiraci'], [USER_SCOPED_COLLECTIONS, 'kullanici'],
  [SERVER_ONLY_COLLECTIONS, 'sunucu'], [DELIBERATELY_UNSCOPED_COLLECTIONS, 'bilerekSinifsiz'],
] as const).flatMap(([adlar, sinif]) => adlar.map((ad): [string, KoleksiyonSinifi] => [ad, sinif])));

const bosBicim = (): BicimSayaci => ({ dolu: 0, yok: 0, nul: 0, bos: 0, metinDisi: 0, kokNesneDegil: 0 });
const BICIM_ADLARI = Object.keys(bosBicim()) as Array<keyof BicimSayaci>;
const bicimMi = (v: unknown): v is keyof BicimSayaci => (BICIM_ADLARI as unknown[]).includes(v);

/** Kod noktası sırası (UTF-8 bayt sırası ile aynıdır). */
const kodSirasi = (a: string, b: string): number => Buffer.compare(Buffer.from(a), Buffer.from(b));

interface Koleksiyon { ad: string; satir: number; bicim: BicimSayaci; damgalar: Map<string, number> }
interface Damga { deger: string; tur: DamgaTuru; satir: number; koleksiyonlar: Set<string> }

/**
 * Kırılım sorgusunun satırlarını yanıt bölümüne çevirir. Sayısı, adı, biçimi (ya da dolu satırın damgası) beklenen türde olmayan
 * tek satır bölümü `{ hata: true }` yapar; bilinmeyen sayı sıfıra çevrilmez.
 */
export function kiraciKirilimi(
  satirlar: ReadonlyArray<Readonly<Record<string, unknown>>>,
  canliKume: ReadonlySet<string>,
): KiraciKirilimi | { hata: true } {
  const bicim = bosBicim();
  const koleksiyonlar = new Map<string, Koleksiyon>();
  const damgalar = new Map<string, Damga>();
  let ayarSatiri = 0;

  for (const s of satirlar) {
    const { coll, bicim: b, damga, satir: ham } = s;
    const satir = Number(ham);
    if (ham === null || ham === undefined || ham === '' || !Number.isFinite(satir)) return { hata: true };
    if (typeof coll !== 'string' || !bicimMi(b)) return { hata: true };

    let k = koleksiyonlar.get(coll);
    if (!k) koleksiyonlar.set(coll, k = { ad: coll, satir: 0, bicim: bosBicim(), damgalar: new Map() });
    k.satir += satir;
    k.bicim[b] += satir;
    bicim[b] += satir;

    if (b !== 'dolu') continue;
    if (typeof damga !== 'string' || damga === '') return { hata: true };
    const canli = canliKume.has(damga);
    // `settings` belgelerindeki `companyId` dış sistem kimliği olabilir: kümede değilse kiracı damgası sayılmaz.
    if (coll === 'settings' && !canli) { ayarSatiri += satir; continue; }
    let d = damgalar.get(damga);
    if (!d) {
      const tur: DamgaTuru = canli ? 'canli' : damga === 'system' ? 'sistem' : 'eski';
      damgalar.set(damga, d = { deger: damga, tur, satir: 0, koleksiyonlar: new Set() });
    }
    d.satir += satir;
    d.koleksiyonlar.add(coll);
    const onceki = k.damgalar.get(damga);
    k.damgalar.set(damga, onceki === undefined ? satir : onceki + satir);
  }

  const sirali = [...damgalar.values()].sort((a, b) =>
    TUR_SIRASI[a.tur] - TUR_SIRASI[b.tur] || b.satir - a.satir || kodSirasi(a.deger, b.deger));
  // Eski damgalar sıranın sonundadır: sınırı aşanlar listenin kuyruğudur.
  const etiketliSayisi = sirali.filter(d => d.tur !== 'eski').length + ESKI_DAMGA_SINIRI;
  const etiketliler = sirali.slice(0, etiketliSayisi);
  const digerleri = sirali.slice(etiketliSayisi);
  const etiketler = new Map(etiketliler.map((d, i): [string, string] => [d.deger, `k${i + 1}`]));

  const sinifSayaci = () => ({ koleksiyon: 0, satir: 0, bicim: bosBicim() });
  const siniflar: KiraciKirilimi['siniflar'] = {
    kiraci: sinifSayaci(), kullanici: sinifSayaci(), sunucu: sinifSayaci(), bilerekSinifsiz: sinifSayaci(), sinifsiz: sinifSayaci(),
  };
  const sinifi = (ad: string): KoleksiyonSinifi => SINIFLAR.get(ad) ?? 'sinifsiz';
  for (const k of koleksiyonlar.values()) {
    const s = siniflar[sinifi(k.ad)];
    s.koleksiyon++;
    s.satir += k.satir;
    for (const b of BICIM_ADLARI) s.bicim[b] += k.bicim[b];
  }

  const listelenen = [...koleksiyonlar.values()]
    .sort((a, b) => b.satir - a.satir || kodSirasi(a.ad, b.ad))
    .slice(0, KOLEKSIYON_SINIRI)
    .sort((a, b) => kodSirasi(a.ad, b.ad));

  return {
    canliKiraci: canliKume.size,
    damgalar: etiketliler.map((d, i) => ({ etiket: `k${i + 1}`, tur: d.tur, satir: d.satir, koleksiyon: d.koleksiyonlar.size })),
    digerDamga: { adet: digerleri.length, satir: digerleri.reduce((t, d) => t + d.satir, 0) },
    ayarDamga: { satir: ayarSatiri },
    bicim,
    siniflar,
    koleksiyonlar: listelenen.map(k => ({
      ad: k.ad, sinif: sinifi(k.ad), satir: k.satir, bicim: k.bicim,
      damga: Object.fromEntries([...k.damgalar].flatMap(([deger, satir]) => {
        const etiket = etiketler.get(deger);
        return etiket ? [[etiket, satir] as const] : [];
      })),
    })),
    koleksiyonKesildi: koleksiyonlar.size > KOLEKSIYON_SINIRI,
  };
}
