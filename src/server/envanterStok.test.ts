// @vitest-environment node
/**
 * envanterStok.test.ts — stok tutarlılığının saf sayım testi.
 * Girdi, dört okuma sorgusunun satır biçimidir; yanıtta yalnız sayı bulunur.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  MIKTAR_TOLERANSI, STOK_SATIR_SINIRI, depoKimlikBicimi, miktarSinifi, stokTutarliligi,
  type StokGirdisi, type StokTutarliligi,
} from './envanterStok.js';

type Satir = Record<string, unknown>;
const A = 'kiraci-alfa';
const B = 'kiraci-beta';
const CANLI = new Set([A, B]);

const kart = (id: string, sku: unknown, sl: unknown = 5, q: unknown = null, cid: unknown = A): Satir => ({ id, cid, sku, sl, q });
const depo = (id: string, sku: unknown, q: unknown = 5, cid: unknown = A): Satir => ({ id, cid, sku, q });
const konum = (urun: unknown, q: unknown = 1, cid: unknown = A): Satir => ({ cid, urun, q });
const hareket = (alan: Satir, cid: unknown = A): Satir => ({ cid, urun: null, kod: null, siparis: null, tur: null, ...alan });
const olc = (g: Partial<StokGirdisi>): StokTutarliligi =>
  stokTutarliligi({ kartlar: [], depo: [], konum: [], hareket: [], ...g }, CANLI);

const topla = (xs: number[]): number => xs.reduce((a, b) => a + b, 0);

/** Satır sınıfı, depo sınıfı, kimlik biçimi ve miktar türü eşitlikleri. */
function esitlikler(s: StokTutarliligi): void {
  for (const b of [s.kart, s.depo, s.konum, s.hareket]) expect(b.toplam).toBe(b.etiketsiz + b.canliDisi + b.canli);
  expect(s.depo.skuGecersiz + s.depo.kartsiz + s.depo.belirsiz + s.depo.eslesen).toBe(s.depo.canli);
  expect(topla(Object.values(s.depo.kimlik))).toBe(s.depo.canli);
  const turler: Array<[StokTutarliligi['kart']['stockLevel'], number]> = [
    [s.kart.stockLevel, s.kart.canli], [s.kart.quantity, s.kart.canli], [s.depo.quantity, s.depo.canli], [s.konum.quantity, s.konum.canli],
  ];
  for (const [t, canli] of turler) expect(t.sayi + t.sayisalMetin + t.sayisalOlmayanMetin + t.yok + t.diger).toBe(canli);
  expect(topla(Object.values(s.hareket.aile))).toBe(s.hareket.canli);
  expect(topla(Object.values(s.hareket.tur))).toBe(s.hareket.aile.cetpa);
}

/** Her tür kovasına en az bir değer: sayi 3 (biri negatif), sayisalMetin 2, sayisalOlmayanMetin 2, yok 1, diger 2. */
const DEGERLER: unknown[] = [12, -3, 0, '12', ' 12 ', '', 'abc', null, true, Infinity];
const TUR_SAYILARI = { sayi: 3, negatif: 1, sayisalMetin: 2, sayisalOlmayanMetin: 2, yok: 1, diger: 2 };

describe('tür sınıfı', () => {
  it('her değer tek kovaya düşer', () => {
    expect(DEGERLER.map(miktarSinifi)).toEqual([
      'sayi', 'sayi', 'sayi', 'sayisalMetin', 'sayisalMetin', 'sayisalOlmayanMetin', 'sayisalOlmayanMetin', 'yok', 'diger', 'diger',
    ]);
    expect([undefined, {}, [], NaN, 'Infinity', '  '].map(miktarSinifi)).toEqual(
      ['yok', 'diger', 'diger', 'diger', 'sayisalOlmayanMetin', 'sayisalOlmayanMetin']);
  });

  it('dört miktar sayacı ayrı ayrı dolar; negatif yalnız sayıdan sayılır', () => {
    const s = olc({
      kartlar: DEGERLER.map((v, i) => kart(`kart-${i}`, `S${i}`, v, v)),
      depo: DEGERLER.map((v, i) => depo(`satir-${i}`, `S${i}`, v)),
      konum: [...DEGERLER, '-4'].map(v => konum('kart-0', v)),
    });
    expect(s.kart.stockLevel).toEqual(TUR_SAYILARI);
    expect(s.kart.quantity).toEqual(TUR_SAYILARI);
    expect(s.depo.quantity).toEqual(TUR_SAYILARI);
    expect(s.konum.quantity).toEqual({ ...TUR_SAYILARI, sayisalMetin: 3 });
    esitlikler(s);
  });
});

describe('satır sınıfı', () => {
  const canli: StokGirdisi = {
    kartlar: [kart('kart-1', 'S1')], depo: [depo('satir-1', 'S1')], konum: [konum('kart-1')], hareket: [hareket({ urun: 'kart-1', tur: 'in' })],
  };

  it('etiketsiz ve canlı dışı satır yalnız sayılır, başka hiçbir sayaca girmez', () => {
    const disarida = (cid: unknown): StokGirdisi => ({
      kartlar: [kart('kart-x', 'SX', -1, 9, cid), kart('kart-y', 'SX', 'abc', 2, cid), kart('kart-z', '  ', 1, 1, cid)],
      depo: [depo('mikro-SX', 'SX', -7, cid), depo('mikro-SX-2', 'SX', 3, cid)],
      konum: [konum('kart-x', 50, cid), konum('yok', 'abc', cid)],
      hareket: [hareket({ kod: 'SX', siparis: 'siparis-1' }, cid), hareket({ urun: 'yok', tur: 'out' }, cid), hareket({}, cid)],
    });
    const eski = disarida('kiraci-eski');
    const bos = [disarida(null), disarida(''), disarida(7)];
    const birlesik = (ad: keyof StokGirdisi) => [...canli[ad], ...eski[ad], ...bos.flatMap(g => [...g[ad]])];
    const s = olc({ kartlar: birlesik('kartlar'), depo: birlesik('depo'), konum: birlesik('konum'), hareket: birlesik('hareket') });
    const yalnizCanli = olc(canli);

    expect(s.kart).toEqual({ ...yalnizCanli.kart, toplam: 13, etiketsiz: 9, canliDisi: 3, canli: 1 });
    expect(s.depo).toEqual({ ...yalnizCanli.depo, toplam: 9, etiketsiz: 6, canliDisi: 2, canli: 1 });
    expect(s.konum).toEqual({ ...yalnizCanli.konum, toplam: 9, etiketsiz: 6, canliDisi: 2, canli: 1 });
    expect(s.hareket).toEqual({ ...yalnizCanli.hareket, toplam: 13, etiketsiz: 9, canliDisi: 3, canli: 1 });
    esitlikler(s);
  });
});

describe('kart', () => {
  it('iki miktar alanı: ikisi sayı, ikisi farklı, yalnız quantity', () => {
    const s = olc({
      kartlar: [kart('k1', 'S1', 5, 5), kart('k2', 'S2', 5, 8), kart('k3', 'S3', 2, 1), kart('k4', 'S4', null, 4), kart('k5', 'S5', '5', 4), kart('k6', 'S6', 5, null)],
    });
    expect(s.kart).toMatchObject({ ikisiSayi: 3, ikisiFarkli: 2, yalnizQuantity: 2 });
    esitlikler(s);
  });

  it('tolerans: sınırdaki fark eşit, üstündeki farklı', () => {
    expect(MIKTAR_TOLERANSI).toBe(0.001);
    expect(STOK_SATIR_SINIRI).toBe(200_000);
    expect(olc({ kartlar: [kart('k1', 'S1', 0.001, 0)] }).kart).toMatchObject({ ikisiSayi: 1, ikisiFarkli: 0 });
    expect(olc({ kartlar: [kart('k1', 'S1', 0.0011, 0)] }).kart).toMatchObject({ ikisiSayi: 1, ikisiFarkli: 1 });
    expect(olc({ kartlar: [kart('k1', 'S1', 0)], depo: [depo('d1', 'S1', 0.001)] }).depo.miktarFarkli).toBe(0);
    expect(olc({ kartlar: [kart('k1', 'S1', 0)], depo: [depo('d1', 'S1', 0.0011)] }).depo.miktarFarkli).toBe(1);
  });

  it('SKU: geçersiz, kırpma farkı, yinelenen grup ve fazla kart, depo satırı olmayan kart', () => {
    const s = olc({
      kartlar: [
        kart('k1', 'UC'), kart('k2', 'UC'), kart('k3', ' UC '),
        kart('k4', 'IKI'), kart('k5', 'IKI'),
        kart('k6', 'uc'), kart('k7', '   '), kart('k8', 42), kart('k9', null),
        kart('k10', 'UC', 5, null, B),
      ],
      depo: [depo('d1', 'UC')],
    });
    expect(s.kart).toMatchObject({
      canli: 10, skuGecersiz: 3, skuKirpmaFarki: 1, yinelenenSkuGrubu: 2, yinelenenSkuFazlaKart: 3,
      depoSatirsiz: 4,   // IKI (2 kart), küçük harfli 'uc' ve öteki kiracının 'UC' kartı
    });
  });

  it('aynı SKU iki canlı kiracıda ayrı sayılır', () => {
    const s = olc({
      kartlar: [kart('k1', 'S1'), kart('k2', 'S1', 5, null, B)],
      depo: [depo('d1', 'S1'), depo('d2', 'S1', 5, B)],
    });
    expect(s.kart).toMatchObject({ yinelenenSkuGrubu: 0, depoSatirsiz: 0 });
    expect(s.depo).toMatchObject({ eslesen: 2, belirsiz: 0, yinelenenSkuGrubu: 0 });
  });
});

describe('depo', () => {
  it('dört sınıf birbirini dışlar; eşleşen içinde miktar farklı / karşılaştırılamadı', () => {
    const s = olc({
      kartlar: [kart('k1', 'ESIT'), kart('k2', 'FARK'), kart('k3', 'METIN'), kart('k4', 'YALNIZQ', null, 5), kart('k5', 'KIRP')],
      depo: [
        depo('d1', 'ESIT'), depo('d2', 'FARK', 9), depo('d3', 'METIN', '5'), depo('d4', 'YALNIZQ', 5), depo('d5', ' KIRP '),
        depo('d6', 'KARTSIZ'), depo('d7', ''), depo('d8', null),
      ],
    });
    expect(s.depo).toMatchObject({
      canli: 8, eslesen: 5, kartsiz: 1, skuGecersiz: 2, belirsiz: 0, skuKirpmaFarki: 1,
      miktarFarkli: 1, miktarKarsilastirilamadi: 2,
    });
    esitlikler(s);
  });

  it('belirsiz: aynı SKU için birden çok kart', () => {
    const s = olc({ kartlar: [kart('k1', 'S1'), kart('k2', 'S1')], depo: [depo('d1', 'S1', 99)] });
    expect(s.depo).toMatchObject({ belirsiz: 1, eslesen: 0, miktarFarkli: 0, yinelenenSkuGrubu: 0 });
  });

  it('belirsiz: aynı SKU için birden çok depo satırı', () => {
    const s = olc({ kartlar: [kart('k1', 'S1')], depo: [depo('d1', 'S1', 99), depo('d2', ' S1', 99)] });
    expect(s.depo).toMatchObject({ belirsiz: 2, eslesen: 0, miktarFarkli: 0, yinelenenSkuGrubu: 1 });
    expect(s.kart.depoSatirsiz).toBe(0);
    esitlikler(s);
  });

  it('kartı olmayan SKU’nun iki depo satırı hem kartsız hem yinelenen gruptur', () => {
    const s = olc({ depo: [depo('d1', 'S9'), depo('d2', 'S9')] });
    expect(s.depo).toMatchObject({ kartsiz: 2, belirsiz: 0, yinelenenSkuGrubu: 1 });
  });

  it('kimlik biçimi: eski, yeni, mikroDiger, elle', () => {
    expect(depoKimlikBicimi('mikro-AB_1', 'AB/1')).toBe('eski');
    expect(depoKimlikBicimi('mikro-AB_1', ' AB\\1 ')).toBe('eski');
    expect(depoKimlikBicimi('mikro-0a1b2c3d-AB_1', 'AB/1')).toBe('yeni');
    expect(depoKimlikBicimi('mikro-deadbeef-X1', 'deadbeef-X1')).toBe('eski');
    expect(depoKimlikBicimi('mikro-deadbeef-BASKA', 'AB-1')).toBe('mikroDiger');
    expect(depoKimlikBicimi('mikro-DEADBEEF-AB-1', 'AB-1')).toBe('mikroDiger');
    expect(depoKimlikBicimi('mikro-ek-AB-1', 'AB-1')).toBe('mikroDiger');
    // Önek tam sekiz hanedir: yedi ve dokuz hane `yeni` sayılmaz.
    expect(depoKimlikBicimi('mikro-0a1b2c3-AB_1', 'AB/1')).toBe('mikroDiger');
    expect(depoKimlikBicimi('mikro-0a1b2c3d4-AB_1', 'AB/1')).toBe('mikroDiger');
    expect(depoKimlikBicimi('kart-AB-1', 'AB-1')).toBe('elle');
    expect(depoKimlikBicimi('mikro-x', '  ')).toBe('mikroDiger');
    expect(depoKimlikBicimi('mikro-x', null)).toBe('mikroDiger');
    expect(depoKimlikBicimi('Qw7rT9', null)).toBe('elle');
  });

  it('kimlik sayaçları canlı depo satırlarından sayılır', () => {
    const s = olc({
      depo: [
        depo('mikro-S1', 'S1'), depo('mikro-0a1b2c3d-S2', 'S2'), depo('mikro-baska', 'S3'), depo('rastgele', 'S4'), depo('mikro-x', ''),
      ],
    });
    expect(s.depo.kimlik).toEqual({ eski: 1, yeni: 1, mikroDiger: 2, elle: 1 });
    esitlikler(s);
  });
});

describe('konum', () => {
  it('kartsız satır; kart miktarını aşan ürün grup toplamından sayılır', () => {
    const s = olc({
      kartlar: [kart('k1', 'S1', 5), kart('k2', 'S2', 5), kart('k3', 'S3', null, 1), kart('k4', '', 1), kart('k5', 'S5', -1)],
      konum: [
        konum('k1', 3), konum('k1', 3), konum('k1', 'abc'),   // 6 > 5
        konum('k2', 2), konum('k2', 3),                        // 5, aşmıyor
        konum('k3', 100),                                      // stockLevel sayı değil
        konum('k4', 2),                                        // SKU'su geçersiz kart da karttır
        konum('k5', '9'),                                      // grupta sayı yok
        konum('yok'), konum(''), konum(null), konum(' k1'),
      ],
    });
    expect(s.konum).toMatchObject({ canli: 12, kartsiz: 4, kartMiktariniAsanUrun: 2 });
    esitlikler(s);
  });
});

describe('konum toplamına yalnız sayı girer', () => {
  const asan = (miktarlar: unknown[]): number =>
    olc({ kartlar: [kart('k1', 'S1', 5)], konum: miktarlar.map(q => konum('k1', q)) }).konum.kartMiktariniAsanUrun;
  it('sayısal olmayan satır grubun toplamını bozmaz', () => {
    expect(asan([3, 3, 'abc'])).toBe(1);
  });
  it('sayısal metin toplanmaz', () => {
    expect(asan(['9'])).toBe(0);
    expect(asan([3, '9'])).toBe(0);
  });
});

describe('konum toleransı', () => {
  it('sınırdaki aşım sayılmaz, üstündeki sayılır', () => {
    expect(olc({ kartlar: [kart('k1', 'S1', 0)], konum: [konum('k1', 0.001)] }).konum.kartMiktariniAsanUrun).toBe(0);
    expect(olc({ kartlar: [kart('k1', 'S1', 0)], konum: [konum('k1', 0.0011)] }).konum.kartMiktariniAsanUrun).toBe(1);
  });
});

describe('hareket', () => {
  it('aile, karta bağlanmayan, sipariş bağı ve tür', () => {
    const s = olc({
      kartlar: [kart('k1', 'S1'), kart('k2', 'S1'), kart('k3', '')],
      hareket: [
        hareket({ kod: ' S1 ', urun: 'yok', siparis: 'o1', tur: 'in' }),
        hareket({ kod: 'YOK' }),
        hareket({ urun: 'k1', tur: 'in', siparis: 'o2' }),
        hareket({ urun: 'k3', tur: 'out' }),
        hareket({ urun: 'k1', tur: 'out' }),
        hareket({ urun: 'k1', tur: 'Üretim Girişi' }),
        hareket({ urun: 'k1', tur: 'Üretim Çıkışı' }),
        hareket({ urun: ' k1', kod: '   ', tur: 7 }),
        hareket({ siparis: 'o3', tur: 'in' }),
        hareket({ siparis: '  ', urun: '  ' }),
      ],
    });
    expect(s.hareket.aile).toEqual({ mikro: 2, cetpa: 6, diger: 2 });
    expect(s.hareket.kartaBaglanmayan).toEqual({ mikro: 1, cetpa: 1 });
    expect(s.hareket.siparisBagli).toBe(3);
    expect(s.hareket.tur).toEqual({ giris: 1, cikis: 2, diger: 2, yok: 1 });
    esitlikler(s);
  });
});

describe('kiracılar arası eşleşme kurulmaz', () => {
  const kartA = [kart('k1', 'S1', 5)];

  it('depo', () => {
    const s = olc({ kartlar: kartA, depo: [depo('d1', 'S1', 5, B)] });
    expect(s.depo).toMatchObject({ kartsiz: 1, eslesen: 0 });
    expect(s.kart.depoSatirsiz).toBe(1);
  });

  it('konum', () => {
    const s = olc({ kartlar: kartA, konum: [konum('k1', 50, B)] });
    expect(s.konum).toMatchObject({ kartsiz: 1, kartMiktariniAsanUrun: 0 });
  });

  it('mikro hareketi', () => {
    expect(olc({ kartlar: kartA, hareket: [hareket({ kod: 'S1' }, B)] }).hareket.kartaBaglanmayan.mikro).toBe(1);
  });

  it('cetpa hareketi', () => {
    expect(olc({ kartlar: kartA, hareket: [hareket({ urun: 'k1' }, B)] }).hareket.kartaBaglanmayan.cetpa).toBe(1);
  });
});

describe('depo kimliği kuralının üretim yeri', () => {
  it('içe aktarmada parça kuralını yazan satır tam iki tanedir', () => {
    const kaynak = readFileSync(new URL('./routes/mikro/iceAktarma.ts', import.meta.url), 'utf8');
    expect(kaynak.split('\n').filter(s => s.includes(`.replace(/[/\\\\]/g, '_')`))).toHaveLength(2);
  });
});
