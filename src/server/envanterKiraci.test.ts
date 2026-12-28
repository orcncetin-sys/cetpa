// @vitest-environment node
/**
 * envanterKiraci.test.ts — kiracı damgası kırılımının saf çevirici testi.
 * Girdi, kırılım sorgusunun satır biçimidir; yanıtta damga değeri bulunmaz, yalnız etiket ve sayı bulunur.
 */
import { describe, expect, it } from 'vitest';
import { kiraciKirilimi, type KiraciKirilimi } from './envanterKiraci.js';
import {
  DELIBERATELY_UNSCOPED_COLLECTIONS, SERVER_ONLY_COLLECTIONS, TENANT_COLLECTIONS, USER_SCOPED_COLLECTIONS,
} from '../lib/collections.js';

type Satir = Record<string, unknown>;
const dolu = (coll: string, damga: string, satir: number): Satir => ({ coll, bicim: 'dolu', damga, satir });
const bicimli = (coll: string, bicim: string, satir: number): Satir => ({ coll, bicim, damga: null, satir });
const SIFIR = { dolu: 0, yok: 0, nul: 0, bos: 0, metinDisi: 0, kokNesneDegil: 0 };

function kirilim(satirlar: Satir[], canli: string[] = []): KiraciKirilimi {
  const s = kiraciKirilimi(satirlar, new Set(canli));
  if ('hata' in s) throw new Error('kırılım ölçülemedi');
  return s;
}
const koleksiyon = (k: KiraciKirilimi, ad: string) => k.koleksiyonlar.find(x => x.ad === ad);
const topla = (xs: number[]): number => xs.reduce((a, b) => a + b, 0);
const bicimToplami = (b: KiraciKirilimi['bicim']): number => topla(Object.values(b));

function esitlikler(k: KiraciKirilimi): void {
  for (const c of k.koleksiyonlar) expect(bicimToplami(c.bicim), c.ad).toBe(c.satir);
  for (const s of Object.values(k.siniflar)) expect(bicimToplami(s.bicim)).toBe(s.satir);
  expect(topla(Object.values(k.siniflar).map(s => s.satir))).toBe(bicimToplami(k.bicim));
  expect(topla(k.damgalar.map(d => d.satir)) + k.digerDamga.satir + k.ayarDamga.satir).toBe(k.bicim.dolu);
}

describe('kiraciKirilimi — etiket ve tür', () => {
  it('sıra: önce tür (canlı, sistem, eski), tür içinde satır azalan, eşitlikte değer kod noktasına göre artan', () => {
    const k = kirilim([
      dolu('orders', 'eski-zz', 90), dolu('orders', 'eski-aa', 7), dolu('leads', 'eski-bb', 7),
      dolu('orders', 'system', 500), dolu('orders', 'canli-kucuk', 2), dolu('orders', 'canli-buyuk', 3), dolu('leads', 'canli-buyuk', 4),
    ], ['canli-kucuk', 'canli-buyuk']);
    expect(k.canliKiraci).toBe(2);
    expect(k.damgalar).toEqual([
      { etiket: 'k1', tur: 'canli', satir: 7, koleksiyon: 2 },
      { etiket: 'k2', tur: 'canli', satir: 2, koleksiyon: 1 },
      { etiket: 'k3', tur: 'sistem', satir: 500, koleksiyon: 1 },
      { etiket: 'k4', tur: 'eski', satir: 90, koleksiyon: 1 },
      { etiket: 'k5', tur: 'eski', satir: 7, koleksiyon: 1 },   // 'eski-aa'
      { etiket: 'k6', tur: 'eski', satir: 7, koleksiyon: 1 },   // 'eski-bb'
    ]);
    expect(koleksiyon(k, 'leads')?.damga).toEqual({ k1: 4, k6: 7 });
    expect(koleksiyon(k, 'orders')?.damga).toEqual({ k1: 3, k2: 2, k3: 500, k4: 90, k5: 7 });
    esitlikler(k);
  });

  it('eşit satırda sıra kod noktasıdır (kod birimi değil)', () => {
    const k = kirilim([dolu('orders', '\u{1F600}', 1), dolu('leads', '\uFF21', 1)]);
    expect(koleksiyon(k, 'leads')?.damga).toEqual({ k1: 1 });
    expect(koleksiyon(k, 'orders')?.damga).toEqual({ k2: 1 });
  });

  it('`system` kümedeyse türü canlıdır', () => {
    const k = kirilim([dolu('orders', 'system', 3)], ['system']);
    expect(k.damgalar).toEqual([{ etiket: 'k1', tur: 'canli', satir: 3, koleksiyon: 1 }]);
  });

  it('en çok 50 eski damga etiketlenir; kalanı `digerDamga` olur ve koleksiyonda görünmez', () => {
    const satirlar = Array.from({ length: 50 }, (_, i) => dolu('orders', `eski-${i}`, 10));
    const k = kirilim([...satirlar, dolu('leads', 'eski-son', 3), dolu('suppliers', 'eski-son', 1), dolu('suppliers', 'eski-sondan', 2)]);
    expect(k.damgalar).toHaveLength(50);
    expect(k.damgalar.every(d => d.tur === 'eski')).toBe(true);
    expect(k.digerDamga).toEqual({ adet: 2, satir: 6 });
    expect(koleksiyon(k, 'leads')?.damga).toEqual({});
    expect(koleksiyon(k, 'suppliers')?.damga).toEqual({});
    expect(koleksiyon(k, 'leads')?.bicim.dolu).toBe(3);
    esitlikler(k);
  });

  it('canlı damgaların hepsi etiketlenir (50 sınırı onlara uygulanmaz)', () => {
    const adlar = Array.from({ length: 55 }, (_, i) => `canli-${i}`);
    const k = kirilim([...adlar.map(a => dolu('orders', a, 1)), dolu('orders', 'system', 1), dolu('orders', 'eski-x', 1)], adlar);
    expect(k.canliKiraci).toBe(55);
    expect(k.damgalar.filter(d => d.tur === 'canli')).toHaveLength(55);
    expect(k.damgalar.map(d => d.tur).slice(55)).toEqual(['sistem', 'eski']);
    expect(k.digerDamga).toEqual({ adet: 0, satir: 0 });
  });
});

describe('kiraciKirilimi — `settings` damgası', () => {
  it('kümede olmayan değer `ayarDamga` olur ve etiket açmaz; kümedeki değer olağan sayılır', () => {
    const k = kirilim([
      dolu('settings', 'dis-kimlik-777', 4), dolu('settings', 'system', 2), dolu('settings', 'canli-a', 5), bicimli('settings', 'yok', 1),
    ], ['canli-a']);
    expect(k.ayarDamga).toEqual({ satir: 6 });
    expect(k.damgalar).toEqual([{ etiket: 'k1', tur: 'canli', satir: 5, koleksiyon: 1 }]);
    expect(koleksiyon(k, 'settings')).toEqual({
      ad: 'settings', sinif: 'bilerekSinifsiz', satir: 12, bicim: { ...SIFIR, dolu: 11, yok: 1 }, damga: { k1: 5 },
    });
    esitlikler(k);
  });

  it('aynı eski değer başka koleksiyonda da varsa etiketi yalnız o satırları sayar', () => {
    const k = kirilim([dolu('settings', 'ortak-deger', 40), dolu('orders', 'ortak-deger', 2), dolu('leads', 'eski-b', 3)]);
    expect(k.ayarDamga).toEqual({ satir: 40 });
    expect(k.damgalar).toEqual([
      { etiket: 'k1', tur: 'eski', satir: 3, koleksiyon: 1 },
      { etiket: 'k2', tur: 'eski', satir: 2, koleksiyon: 1 },
    ]);
    expect(koleksiyon(k, 'settings')?.damga).toEqual({});
    expect(koleksiyon(k, 'orders')?.damga).toEqual({ k2: 2 });
    esitlikler(k);
  });
});

describe('kiraciKirilimi — biçim ve sınıf', () => {
  const BICIMLER = ['yok', 'nul', 'bos', 'metinDisi', 'kokNesneDegil'];
  const hepsi = (coll: string, taban: number): Satir[] =>
    [dolu(coll, 'canli-a', taban), ...BICIMLER.map((b, i) => bicimli(coll, b, taban + i + 1))];

  it('dört dizi ve `sinifsiz`: her sınıfın koleksiyon, satır ve biçim sayaçları; satır sayıları dizge de gelebilir', () => {
    const k = kirilim([
      ...hepsi(TENANT_COLLECTIONS[0], 1), ...hepsi(TENANT_COLLECTIONS[1], 1),
      ...hepsi(USER_SCOPED_COLLECTIONS[0], 2), ...hepsi(SERVER_ONLY_COLLECTIONS[0], 3),
      ...hepsi(DELIBERATELY_UNSCOPED_COLLECTIONS[0], 4), ...hepsi('uydurma_koleksiyon_qx', 5),
      { coll: 'uydurma_koleksiyon_qx', bicim: 'yok', damga: null, satir: '100' },
    ], ['canli-a']);
    const b = (t: number) => ({ dolu: t, yok: t + 1, nul: t + 2, bos: t + 3, metinDisi: t + 4, kokNesneDegil: t + 5 });
    expect(k.siniflar).toEqual({
      kiraci: { koleksiyon: 2, satir: 42, bicim: { dolu: 2, yok: 4, nul: 6, bos: 8, metinDisi: 10, kokNesneDegil: 12 } },
      kullanici: { koleksiyon: 1, satir: 27, bicim: b(2) },
      sunucu: { koleksiyon: 1, satir: 33, bicim: b(3) },
      bilerekSinifsiz: { koleksiyon: 1, satir: 39, bicim: b(4) },
      sinifsiz: { koleksiyon: 1, satir: 145, bicim: { ...b(5), yok: 106 } },
    });
    expect(k.bicim).toEqual({ dolu: 16, yok: 122, nul: 28, bos: 34, metinDisi: 40, kokNesneDegil: 46 });
    expect(koleksiyon(k, 'uydurma_koleksiyon_qx')).toEqual({
      ad: 'uydurma_koleksiyon_qx', sinif: 'sinifsiz', satir: 145, bicim: { ...b(5), yok: 106 }, damga: { k1: 5 },
    });
    expect(k.koleksiyonlar.map(c => c.ad)).toEqual([...k.koleksiyonlar.map(c => c.ad)].sort());
    expect(k.koleksiyonKesildi).toBe(false);
    esitlikler(k);
  });

  it('dört dizideki her ad kendi sınıfını alır', () => {
    const beklenen: Array<[readonly string[], string]> = [
      [TENANT_COLLECTIONS, 'kiraci'], [USER_SCOPED_COLLECTIONS, 'kullanici'],
      [SERVER_ONLY_COLLECTIONS, 'sunucu'], [DELIBERATELY_UNSCOPED_COLLECTIONS, 'bilerekSinifsiz'],
    ];
    for (const [adlar, sinif] of beklenen) {
      const k = kirilim(adlar.map(a => bicimli(a, 'yok', 1)));
      expect(k.siniflar[sinif as keyof KiraciKirilimi['siniflar']].koleksiyon).toBe(adlar.length);
      expect(k.koleksiyonlar.every(c => c.sinif === sinif)).toBe(true);
    }
  });

  it('boş girdi: sıfır sayaçlar', () => {
    const bos = { koleksiyon: 0, satir: 0, bicim: SIFIR };
    expect(kirilim([])).toEqual({
      canliKiraci: 0, damgalar: [], digerDamga: { adet: 0, satir: 0 }, ayarDamga: { satir: 0 }, bicim: SIFIR,
      siniflar: { kiraci: bos, kullanici: bos, sunucu: bos, bilerekSinifsiz: bos, sinifsiz: bos },
      koleksiyonlar: [], koleksiyonKesildi: false,
    });
  });
});

describe('kiraciKirilimi — 400 koleksiyon sınırı', () => {
  const adi = (i: number): string => `kol_${String(i).padStart(3, '0')}`;

  it('tam 400 koleksiyon kesilmez', () => {
    const k = kirilim(Array.from({ length: 400 }, (_, i) => bicimli(adi(i), 'yok', 1)));
    expect(k.koleksiyonlar).toHaveLength(400);
    expect(k.koleksiyonKesildi).toBe(false);
  });

  it('401. koleksiyon listeden düşer; toplamlar, damgalar ve sınıflar tam kalır', () => {
    // En az satırlılar eşit: ada göre son gelen düşer. En çok satırlı olan adca sonda olsa da listede kalır.
    const satirlar = [
      ...Array.from({ length: 398 }, (_, i) => bicimli(adi(i), 'yok', 5)),
      dolu('kol_399', 'eski-kesilen', 1),
      dolu('kol_400', 'eski-kesilen', 1), dolu('settings', 'dis-kimlik', 1),
    ];
    const k = kirilim(satirlar);
    expect(k.koleksiyonKesildi).toBe(true);
    expect(k.koleksiyonlar).toHaveLength(400);
    expect(koleksiyon(k, 'kol_399')).toBeDefined();   // 1 satırlık üç addan ada göre ilk ikisi kalır
    expect(koleksiyon(k, 'kol_400')).toBeDefined();
    expect(koleksiyon(k, 'settings')).toBeUndefined();
    expect(k.bicim).toEqual({ ...SIFIR, yok: 1990, dolu: 3 });
    expect(k.siniflar.sinifsiz).toMatchObject({ koleksiyon: 400, satir: 1992 });
    expect(k.siniflar.bilerekSinifsiz).toMatchObject({ koleksiyon: 1, satir: 1 });
    expect(k.damgalar).toEqual([{ etiket: 'k1', tur: 'eski', satir: 2, koleksiyon: 2 }]);
    expect(k.ayarDamga).toEqual({ satir: 1 });

    const buyuk = kirilim([...satirlar, bicimli('zz_buyuk', 'yok', 9)]);
    expect(koleksiyon(buyuk, 'zz_buyuk')).toBeDefined();
    expect(koleksiyon(buyuk, 'kol_399')).toBeDefined();
    expect(koleksiyon(buyuk, 'kol_400')).toBeUndefined();
  });
});

describe('kiraciKirilimi — bozuk satır', () => {
  it('sayısı bilinmeyen satır bölümü hatalı yapar (sıfır sayılmaz)', () => {
    for (const satir of [null, undefined, '', Number.NaN, Number.POSITIVE_INFINITY, 'abc']) {
      expect(kiraciKirilimi([dolu('orders', 'x', 1), { coll: 'orders', bicim: 'yok', damga: null, satir }], new Set()), String(satir))
        .toEqual({ hata: true });
    }
  });

  it('koleksiyon adı, biçim ya da dolu satırın damgası beklenen türde değilse bölüm hatalıdır', () => {
    const bozuklar: Satir[] = [
      { coll: null, bicim: 'yok', damga: null, satir: 1 },
      { coll: 7, bicim: 'yok', damga: null, satir: 1 },
      { coll: 'orders', bicim: 'baska', damga: null, satir: 1 },
      { coll: 'orders', bicim: null, damga: null, satir: 1 },
      { coll: 'orders', bicim: 'dolu', damga: null, satir: 1 },
      { coll: 'orders', bicim: 'dolu', damga: '', satir: 1 },
    ];
    for (const s of bozuklar) expect(kiraciKirilimi([s], new Set()), JSON.stringify(s)).toEqual({ hata: true });
  });
});
