/**
 * stokHareket.test.ts — Mikro stok hareketi normalleştirici ve Stok Devir Hızı / Talep Tahmini sayımı (onarım turu 2, O2-4).
 *
 * NEDEN VAR: iki kart ham Mikro satırını (`sth_*`) Cetpa şemasıyla okuyordu (`m.type === 'out'`, `productName`): Mikro hareketleri
 * hiç sayılmıyordu. Sonra «çıkış» = «satış» sayıldı: alış iadesi satılana giriyor, satış iadesi düşmüyordu (D1, 08.12.2026).
 * «Satılan» = yalnız SATIŞ satırları, satış iadesi düşülür; sınıflayıcı stok maliyet dökümüyle ORTAK (`stokHareketSinifi.ts`).
 * Burada ham satırlar ELLE HESAPLANMIŞ sayılarla sınanır.
 */
import { describe, expect, it } from 'vitest';
import type { InventoryItem, InventoryMovement } from '../types';
import { hareketSinifi } from './stokHareketSinifi';
import { hareketSinifi as sunucuSinifi } from '../server/rapor/stokMaliyetDokumu';
import { hareketSayim, normalizeHareket, satilanMiktarlari, urunHaritasi } from './stokHareket';

const GUN = 86_400_000;
const SIMDI = Date.parse('2026-12-08T12:00:00');
const gunOnce = (n: number): string => new Date(SIMDI - n * GUN).toISOString();

const urun = (id: string, sku: string, name: string): InventoryItem => ({ id, sku, name, category: 'Boya', stockLevel: 10, lowStockThreshold: 5, price: 100 } as unknown as InventoryItem);
const URUNLER = [urun('u1', 'DYO-15', 'DYO Boya 15 L'), urun('u2', 'ISI-5', 'ISI YALITIM'), urun('u1-kopya', 'DYO-15', 'Kopya Kart')];
const ham = (o: Record<string, unknown>): InventoryMovement => ({ id: `m${Math.random()}`, ...o } as unknown as InventoryMovement);
// Mikro satırı: net miktar yalnız `sth_miktar` (tutar alanları yok → satirNet miktarı yine okur)
// Mikro satırı: evrak tipi 3 / 4 (alış / satış faturası), yön (sth_tip 0 giriş / 1 çıkış), iade bayrağı (sth_normal_iade 0 / 1)
const mk = (sku: string, evraktip: unknown, tip: unknown, iade: unknown, miktar: unknown, tarih: string) =>
  ham({ sth_stok_kod: sku, sth_evraktip: evraktip, sth_tip: tip, sth_normal_iade: iade, sth_miktar: miktar, sth_tarih: tarih });
const satis = (sku: string, miktar: unknown, tarih: string) => mk(sku, 4, 1, 0, miktar, tarih);
const satisIadesi = (sku: string, miktar: unknown, tarih: string) => mk(sku, 3, 0, 1, miktar, tarih);
const alis = (sku: string, miktar: unknown, tarih: string) => mk(sku, 3, 0, 0, miktar, tarih);
const alisIadesi = (sku: string, miktar: unknown, tarih: string) => mk(sku, 4, 1, 1, miktar, tarih);

describe('normalizeHareket (saf)', () => {
  const harita = urunHaritasi(URUNLER);

  it('ham Mikro satırı Cetpa biçimine çevrilir: ürün kimliği ve adı SKU haritasından (aynı SKU\'da İLK kart), yön sth_tip\'ten', () => {
    const n = normalizeHareket(satis('DYO-15', 4, gunOnce(3)), harita);
    expect(n).toMatchObject({ productId: 'u1', productName: 'DYO Boya 15 L', sku: 'DYO-15', quantity: 4, type: 'out' });
    expect(normalizeHareket(alis('DYO-15', 2, gunOnce(3)), harita).type).toBe('in');
  });

  it('SKU haritada yoksa kimlik ve ad SKU\'nun kendisi olur; Cetpa biçimli satır (type dolu) AYNEN döner', () => {
    expect(normalizeHareket(satis('YOK-1', 1, gunOnce(1)), harita)).toMatchObject({ productId: 'YOK-1', productName: 'YOK-1' });
    const cetpa = ham({ type: 'out', productId: 'u2', productName: 'ISI YALITIM', quantity: 3, timestamp: gunOnce(2) });
    expect(normalizeHareket(cetpa, harita)).toBe(cetpa);
  });
});

describe('hareketSayim — «satılan» etkisi: satış +, satış iadesi −, diğeri 0; sınıfı / miktarı okunamayan null', () => {
  const harita = urunHaritasi(URUNLER);
  const n = (m: InventoryMovement) => hareketSayim(normalizeHareket(m, harita));
  const cetpa = (type: string, quantity: number) => ham({ type, productId: 'u2', productName: 'ISI YALITIM', quantity, timestamp: gunOnce(1) });

  it('satış (4 / çıkış / normal) → +; satış iadesi (3 / giriş / iade) → −', () => {
    expect(n(satis('DYO-15', 4, gunOnce(1)))).toEqual({ etki: 1, miktar: 4 });
    expect(n(satisIadesi('DYO-15', 1, gunOnce(1)))).toEqual({ etki: -1, miktar: 1 });
  });

  it('alış iadesi (4 / çıkış / iade 1) ve alış (3 / giriş / normal) satış SAYILMAZ ve okunamayan da DEĞİL', () => {
    expect(n(alisIadesi('DYO-15', 1, gunOnce(1)))).toEqual({ etki: 0, miktar: 1 });
    expect(n(alis('DYO-15', 2, gunOnce(1)))).toEqual({ etki: 0, miktar: 2 });
  });

  it('iade bayrağı sayı, metin ya da mantıksal gelir: false / true, 0 / 1 gibi okunur', () => {
    expect(n(mk('DYO-15', 4, 1, false, 3, gunOnce(1)))).toEqual({ etki: 1, miktar: 3 });
    expect(n(mk('DYO-15', 3, 0, true, 2, gunOnce(1)))).toEqual({ etki: -1, miktar: 2 });
    expect(n(mk('DYO-15', '4', '1', '1', 2, gunOnce(1)))).toEqual({ etki: 0, miktar: 2 });
  });

  it('Cetpa biçimli satır (sth_stok_kod yok) bugünkü gibi: out = satış etkisi, in = 0', () => {
    expect(n(cetpa('out', 3))).toEqual({ etki: 1, miktar: 3 });
    expect(n(cetpa('in', 3))).toEqual({ etki: 0, miktar: 3 });
  });

  it.each([
    ['evrak tipi 1 (depo sevki) çıkışı', mk('DYO-15', 1, 1, 0, 4, gunOnce(1))],
    ['evrak tipi 2 (sayım) çıkışı', mk('DYO-15', 2, 1, 0, 4, gunOnce(1))],
    ['evrak tipi 2, sth_tip 2 (transfer)', mk('DYO-15', 2, 2, 0, 4, gunOnce(1))],
    ['evrak tipi yok', mk('DYO-15', undefined, 1, 0, 4, gunOnce(1))],
    ['iade bayrağı yok', mk('DYO-15', 4, 1, undefined, 4, gunOnce(1))],
    ['iade bayrağı null', mk('DYO-15', 4, 1, null, 4, gunOnce(1))],
    ['iade bayrağı bozuk (metin)', mk('DYO-15', 4, 1, 'x', 4, gunOnce(1))],
    ['iade bayrağı 2', mk('DYO-15', 3, 0, 2, 4, gunOnce(1))],
    ['yön evrak tipine uymuyor (4 / giriş)', mk('DYO-15', 4, 0, 0, 4, gunOnce(1))],
    ['yön evrak tipine uymuyor (3 / çıkış)', mk('DYO-15', 3, 1, 0, 4, gunOnce(1))],
    ['sth_tip yok', mk('DYO-15', 4, undefined, 0, 4, gunOnce(1))],
    ['miktar yok', satis('DYO-15', undefined, gunOnce(1))],
    ['miktar metin', satis('DYO-15', 'çok', gunOnce(1))],
    ['miktar sıfır', satis('DYO-15', 0, gunOnce(1))],
    ['Cetpa miktarı NaN', ham({ type: 'out', productId: 'u1', productName: 'x', quantity: Number.NaN, timestamp: gunOnce(1) })],
  ] as [string, InventoryMovement][])('%s → null (sayılmaz, sayaca girer)', (_ad, m) => { expect(n(m)).toBeNull(); });
});

describe('satilanMiktarlari — ürün başına satılan (satış − satış iadesi; kimlik / SKU ile, ADLA değil)', () => {
  const harita = urunHaritasi(URUNLER);
  const hareketler = [
    satis('DYO-15', 4, gunOnce(3)),               // satış, pencere içinde
    satis('DYO-15', 6, gunOnce(20)),              // satış, pencere içinde
    satisIadesi('DYO-15', 1, gunOnce(2)),         // satış iadesi: DÜŞER
    alis('DYO-15', 50, gunOnce(2)),               // alış: sayılmaz
    alisIadesi('DYO-15', 7, gunOnce(2)),          // alış iadesi (4 / çıkış / iade): sayılmaz
    mk('DYO-15', 1, 1, 0, 9, gunOnce(2)),         // evrak tipi 1 çıkışı (depo sevki): sayılmaz
    mk('DYO-15', 2, 1, 0, 8, gunOnce(2)),         // evrak tipi 2 çıkışı (sayım): sayılmaz
    satis('ISI-5', 7, gunOnce(40)),               // 30 günün dışında
    ham({ type: 'out', productId: 'u2', productName: 'ADI DEĞİŞMİŞ', quantity: 3, timestamp: gunOnce(5) }),   // Cetpa: kimlikle
    ham({ type: 'out', sku: 'ISI-5', productName: 'başka ad', quantity: 2, timestamp: gunOnce(6) }),         // Cetpa: yalnız SKU
    ham({ type: 'out', productName: 'DYO Boya 15 L', quantity: 99, timestamp: gunOnce(1) }),                 // yalnız ad: eşleşmez
    satis('DYO-15', 5, 'tarih değil'),            // tarih okunamaz: sayılmaz
  ].map(m => normalizeHareket(m, harita));

  it('son 30 gün: u1 = 4 + 6 − 1 = 9; u2 = 3 + 2 = 5', () => {
    const t = satilanMiktarlari(hareketler, URUNLER, SIMDI - 30 * GUN);
    expect(Object.fromEntries(t)).toEqual({ u1: 9, u2: 5 });
  });

  it('önceki 30 gün [60g, 30g)', () => {
    const t = satilanMiktarlari(hareketler, URUNLER, SIMDI - 60 * GUN, SIMDI - 30 * GUN);
    expect(Object.fromEntries(t)).toEqual({ u2: 7 });
  });

  it('aynı SKU\'lu ikinci kart (u1-kopya) sayıya girmez: SKU ilk karta bağlanır', () => {
    expect(satilanMiktarlari(hareketler, URUNLER, SIMDI - 30 * GUN).has('u1-kopya')).toBe(false);
  });

  it('iade satıştan büyükse satılan 0 olur, eksiye inmez (uydurma eksi satış gösterilmez)', () => {
    const t = satilanMiktarlari([satis('ISI-5', 2, gunOnce(5)), satisIadesi('ISI-5', 5, gunOnce(4))].map(m => normalizeHareket(m, harita)), URUNLER, SIMDI - 30 * GUN);
    expect(t.get('u2')).toBe(0);
  });

  it('yalnız satış iadesi olan ürün 0; alış iadesi tek başına satılan üretmez', () => {
    const t = satilanMiktarlari([alisIadesi('ISI-5', 5, gunOnce(4)), satisIadesi('DYO-15', 3, gunOnce(4))].map(m => normalizeHareket(m, harita)), URUNLER, SIMDI - 30 * GUN);
    expect(t.get('u2') ?? 0).toBe(0);
    expect(t.get('u1')).toBe(0);
  });

  it('Cetpa biçimli satırlar eskisi gibi sayılır (type out)', () => {
    const t = satilanMiktarlari([ham({ type: 'out', productId: 'u2', productName: 'x', quantity: 4, timestamp: gunOnce(1) }), ham({ type: 'in', productId: 'u2', productName: 'x', quantity: 40, timestamp: gunOnce(1) })], URUNLER, SIMDI - 30 * GUN);
    expect(Object.fromEntries(t)).toEqual({ u2: 4 });
  });
});

describe('tek sınıflayıcı: stok maliyet dökümü ile kartlar AYNI tabloyu kullanır', () => {
  it('sunucu raporunun hareketSinifi işlevi ortak modüldekinin kendisidir (ikinci tablo / kopya yok)', () => {
    expect(sunucuSinifi).toBe(hareketSinifi);
  });

  it('dört sınıf kartlardaki etkiye şöyle çevrilir: satış +1, satış iadesi −1, alış ve alış iadesi 0', () => {
    const harita = urunHaritasi(URUNLER);
    const etki = (m: InventoryMovement) => hareketSayim(normalizeHareket(m, harita))?.etki;
    expect([satis('DYO-15', 1, gunOnce(1)), satisIadesi('DYO-15', 1, gunOnce(1)), alis('DYO-15', 1, gunOnce(1)), alisIadesi('DYO-15', 1, gunOnce(1))].map(etki)).toEqual([1, -1, 0, 0]);
  });
});
