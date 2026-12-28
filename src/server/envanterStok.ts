/**
 * envanterStok.ts — envanter ölçümünün stok bölümü: dört okuma sorgusunun metni ve saf sayım. Veritabanına bağlanmaz.
 *
 * Yalnız sayı döndürür: belge kimliği, SKU, miktar değeri ve hareket türü yanıta girmez. Satır sınıfı (etiketsiz, canlı dışı,
 * canlı) dışındaki bütün sayaçlar yalnız canlı kiracı satırlarından hesaplanır; eşleşmeler aynı kiracı içinde kurulur. SKU
 * kırpılarak, harf dönüşümü yapılmadan eşlenir. Kart miktarı hareket ya da konum toplamıyla eşitlenmez.
 */
import { depoKimlikParcasi } from './mikro/stokKodGocu.js';

/** Parametreler (dört sorguda): `[koleksiyon adı, satır sınırı + 1]`. */
export const KART_SORGUSU = `SELECT id, CASE WHEN jsonb_typeof(data->'companyId') = 'string' THEN data->>'companyId' END AS cid, data->'sku' AS sku, data->'stockLevel' AS sl, data->'quantity' AS q FROM docs WHERE coll = $1 LIMIT $2`;
export const DEPO_SORGUSU = `SELECT id, CASE WHEN jsonb_typeof(data->'companyId') = 'string' THEN data->>'companyId' END AS cid, data->'sku' AS sku, data->'quantity' AS q FROM docs WHERE coll = $1 LIMIT $2`;
export const KONUM_SORGUSU = `SELECT CASE WHEN jsonb_typeof(data->'companyId') = 'string' THEN data->>'companyId' END AS cid, data->'productId' AS urun, data->'quantity' AS q FROM docs WHERE coll = $1 LIMIT $2`;
export const HAREKET_SORGUSU = `SELECT CASE WHEN jsonb_typeof(data->'companyId') = 'string' THEN data->>'companyId' END AS cid, data->'productId' AS urun, data->'sth_stok_kod' AS kod, data->'orderId' AS siparis, data->'type' AS tur FROM docs WHERE coll = $1 LIMIT $2`;

export const STOK_SATIR_SINIRI = 200_000;
/** Kayan nokta gürültüsü içindir; iş toleransı değildir. */
export const MIKTAR_TOLERANSI = 0.001;

export interface SatirSinifi { toplam: number; etiketsiz: number; canliDisi: number; canli: number }
export interface MiktarTuru { sayi: number; negatif: number; sayisalMetin: number; sayisalOlmayanMetin: number; yok: number; diger: number }
export interface StokTutarliligi {
  kart: SatirSinifi & {
    stockLevel: MiktarTuru; quantity: MiktarTuru;
    ikisiSayi: number; ikisiFarkli: number;      // aynı kartta iki alan da sayı / ikisi sayı ve farklı
    yalnizQuantity: number;                      // quantity sayı, stockLevel sayı değil
    skuGecersiz: number; skuKirpmaFarki: number;
    yinelenenSkuGrubu: number; yinelenenSkuFazlaKart: number;   // aynı kiracıda aynı SKU: grup sayısı / gruplardaki (kart − 1) toplamı
    depoSatirsiz: number;                        // SKU geçerli kart; aynı kiracıda o SKU'lu depo satırı yok (birim: kart)
  };
  depo: SatirSinifi & {
    quantity: MiktarTuru;
    kimlik: { eski: number; yeni: number; mikroDiger: number; elle: number };
    skuKirpmaFarki: number; yinelenenSkuGrubu: number;
    skuGecersiz: number; kartsiz: number; belirsiz: number; eslesen: number;   // dışlayan dört sınıf (birim: depo satırı)
    miktarFarkli: number; miktarKarsilastirilamadi: number;                    // yalnız eslesen içinden, birbirini dışlar
  };
  konum: SatirSinifi & { quantity: MiktarTuru; kartsiz: number; kartMiktariniAsanUrun: number };
  hareket: SatirSinifi & {
    aile: { mikro: number; cetpa: number; diger: number };
    kartaBaglanmayan: { mikro: number; cetpa: number };
    siparisBagli: number;                        // orderId boş olmayan metin
    tur: { giris: number; cikis: number; diger: number; yok: number };   // yalnız cetpa ailesi
  };
}

type Satir = Readonly<Record<string, unknown>>;
export interface StokGirdisi {
  kartlar: ReadonlyArray<Satir>;
  depo: ReadonlyArray<Satir>;
  konum: ReadonlyArray<Satir>;
  hareket: ReadonlyArray<Satir>;
}

/** Miktar değerinin tür sınıfı; JSON `null` ile alan yokluğu ayrılmaz. */
export function miktarSinifi(v: unknown): 'sayi' | 'sayisalMetin' | 'sayisalOlmayanMetin' | 'yok' | 'diger' {
  if (v === null || v === undefined) return 'yok';
  if (typeof v === 'number') return Number.isFinite(v) ? 'sayi' : 'diger';
  if (typeof v !== 'string') return 'diger';
  return v.trim() !== '' && Number.isFinite(Number(v)) ? 'sayisalMetin' : 'sayisalOlmayanMetin';
}

/** Kırpılınca boş olmayan metnin kırpılmış hâli; değilse `null`. */
const kirpik = (v: unknown): string | null => (typeof v === 'string' && v.trim() !== '' ? v.trim() : null);

export type DepoKimlikBicimi = 'eski' | 'yeni' | 'mikroDiger' | 'elle';

/** Depo belge kimliğinin biçimi. `yeni` yalnız biçime bakar: 8 hanenin kiracıdan türediği denetlenmez. */
export function depoKimlikBicimi(id: string, sku: unknown): DepoKimlikBicimi {
  const kod = kirpik(sku);
  if (kod !== null) {
    const p = depoKimlikParcasi(kod);
    if (id === `mikro-${p}`) return 'eski';
    const yeni = /^mikro-[0-9a-f]{8}-/.exec(id);
    if (yeni && id.slice(yeni[0].length) === p) return 'yeni';
  }
  return id.startsWith('mikro-') ? 'mikroDiger' : 'elle';
}

const sayiDegeri = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const farkli = (a: number, b: number): boolean => Math.abs(a - b) > MIKTAR_TOLERANSI;
const anahtar = (cid: string, deger: string): string => JSON.stringify([cid, deger]);

const bosSatirSinifi = (): SatirSinifi => ({ toplam: 0, etiketsiz: 0, canliDisi: 0, canli: 0 });
const bosMiktar = (): MiktarTuru => ({ sayi: 0, negatif: 0, sayisalMetin: 0, sayisalOlmayanMetin: 0, yok: 0, diger: 0 });

function miktarSay(sayac: MiktarTuru, v: unknown): void {
  sayac[miktarSinifi(v)]++;
  const n = sayiDegeri(v);
  if (n !== null && n < 0) sayac.negatif++;
}

/** Satır sınıflarını sayar; yalnız canlı kiracı satırlarını kiracısıyla birlikte döndürür. */
function canliSatirlar(satirlar: ReadonlyArray<Satir>, canliKume: ReadonlySet<string>, sayac: SatirSinifi): Array<{ cid: string; s: Satir }> {
  const canlilar: Array<{ cid: string; s: Satir }> = [];
  for (const s of satirlar) {
    const { cid } = s;
    sayac.toplam++;
    if (typeof cid !== 'string' || cid === '') sayac.etiketsiz++;
    else if (!canliKume.has(cid)) sayac.canliDisi++;
    else { sayac.canli++; canlilar.push({ cid, s }); }
  }
  return canlilar;
}

function grubaEkle<T>(harita: Map<string, T[]>, k: string, deger: T): void {
  const grup = harita.get(k);
  if (grup) grup.push(deger);
  else harita.set(k, [deger]);
}

export function stokTutarliligi(girdi: StokGirdisi, canliKume: ReadonlySet<string>): StokTutarliligi {
  const kart: StokTutarliligi['kart'] = {
    ...bosSatirSinifi(), stockLevel: bosMiktar(), quantity: bosMiktar(), ikisiSayi: 0, ikisiFarkli: 0, yalnizQuantity: 0,
    skuGecersiz: 0, skuKirpmaFarki: 0, yinelenenSkuGrubu: 0, yinelenenSkuFazlaKart: 0, depoSatirsiz: 0,
  };
  const depo: StokTutarliligi['depo'] = {
    ...bosSatirSinifi(), quantity: bosMiktar(), kimlik: { eski: 0, yeni: 0, mikroDiger: 0, elle: 0 },
    skuKirpmaFarki: 0, yinelenenSkuGrubu: 0, skuGecersiz: 0, kartsiz: 0, belirsiz: 0, eslesen: 0,
    miktarFarkli: 0, miktarKarsilastirilamadi: 0,
  };
  const konum: StokTutarliligi['konum'] = { ...bosSatirSinifi(), quantity: bosMiktar(), kartsiz: 0, kartMiktariniAsanUrun: 0 };
  const hareket: StokTutarliligi['hareket'] = {
    ...bosSatirSinifi(), aile: { mikro: 0, cetpa: 0, diger: 0 }, kartaBaglanmayan: { mikro: 0, cetpa: 0 },
    siparisBagli: 0, tur: { giris: 0, cikis: 0, diger: 0, yok: 0 },
  };

  // Değerler kartın `stockLevel`'ıdır (sayı değilse `null`).
  const kartKimligi = new Map<string, number | null>();
  const kartSkusu = new Map<string, Array<number | null>>();
  for (const { cid, s } of canliSatirlar(girdi.kartlar, canliKume, kart)) {
    miktarSay(kart.stockLevel, s.sl);
    miktarSay(kart.quantity, s.q);
    const sl = sayiDegeri(s.sl);
    const q = sayiDegeri(s.q);
    if (sl !== null && q !== null) {
      kart.ikisiSayi++;
      if (farkli(sl, q)) kart.ikisiFarkli++;
    }
    if (sl === null && q !== null) kart.yalnizQuantity++;
    if (typeof s.id === 'string') kartKimligi.set(anahtar(cid, s.id), sl);
    const sku = kirpik(s.sku);
    if (sku === null) { kart.skuGecersiz++; continue; }
    if (s.sku !== sku) kart.skuKirpmaFarki++;
    grubaEkle(kartSkusu, anahtar(cid, sku), sl);
  }

  const depoSatirlari = canliSatirlar(girdi.depo, canliKume, depo).map(({ cid, s }) => {
    const sku = kirpik(s.sku);
    return { s, k: sku === null ? null : anahtar(cid, sku), sku };
  });
  const depoSkusu = new Map<string, Satir[]>();
  for (const { s, k, sku } of depoSatirlari) {
    miktarSay(depo.quantity, s.q);
    depo.kimlik[depoKimlikBicimi(String(s.id), s.sku)]++;
    if (k === null) continue;
    if (s.sku !== sku) depo.skuKirpmaFarki++;
    grubaEkle(depoSkusu, k, s);
  }
  for (const { s, k } of depoSatirlari) {
    if (k === null) { depo.skuGecersiz++; continue; }
    const kartlar = kartSkusu.get(k);
    if (!kartlar) { depo.kartsiz++; continue; }
    if (kartlar.length > 1 || depoSkusu.get(k)?.length !== 1) { depo.belirsiz++; continue; }
    depo.eslesen++;
    const [sl] = kartlar;
    const q = sayiDegeri(s.q);
    if (sl === null || q === null) depo.miktarKarsilastirilamadi++;
    else if (farkli(sl, q)) depo.miktarFarkli++;
  }

  for (const [k, kartlar] of kartSkusu) {
    if (kartlar.length > 1) {
      kart.yinelenenSkuGrubu++;
      kart.yinelenenSkuFazlaKart += kartlar.length - 1;
    }
    if (!depoSkusu.has(k)) kart.depoSatirsiz += kartlar.length;
  }
  for (const satirlar of depoSkusu.values()) if (satirlar.length > 1) depo.yinelenenSkuGrubu++;

  const konumToplami = new Map<string, number>();
  for (const { cid, s } of canliSatirlar(girdi.konum, canliKume, konum)) {
    miktarSay(konum.quantity, s.q);
    const k = typeof s.urun === 'string' && kirpik(s.urun) !== null ? anahtar(cid, s.urun) : null;
    if (k === null || !kartKimligi.has(k)) { konum.kartsiz++; continue; }
    const q = sayiDegeri(s.q);
    if (q === null) continue;
    const onceki = konumToplami.get(k);
    konumToplami.set(k, onceki === undefined ? q : onceki + q);
  }
  for (const [k, toplam] of konumToplami) {
    const sl = kartKimligi.get(k);
    if (typeof sl === 'number' && toplam - sl > MIKTAR_TOLERANSI) konum.kartMiktariniAsanUrun++;
  }

  for (const { cid, s } of canliSatirlar(girdi.hareket, canliKume, hareket)) {
    if (kirpik(s.siparis) !== null) hareket.siparisBagli++;
    const kod = kirpik(s.kod);
    if (kod !== null) {
      hareket.aile.mikro++;
      if (!kartSkusu.has(anahtar(cid, kod))) hareket.kartaBaglanmayan.mikro++;
    } else if (typeof s.urun === 'string' && kirpik(s.urun) !== null) {
      hareket.aile.cetpa++;
      if (!kartKimligi.has(anahtar(cid, s.urun))) hareket.kartaBaglanmayan.cetpa++;
      if (s.tur === 'in') hareket.tur.giris++;
      else if (s.tur === 'out') hareket.tur.cikis++;
      else if (typeof s.tur === 'string') hareket.tur.diger++;
      else hareket.tur.yok++;
    } else hareket.aile.diger++;
  }

  return { kart, depo, konum, hareket };
}
