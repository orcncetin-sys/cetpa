/**
 * tedarikciOzeti.test.ts — skorkart, harcama, teslim süresi, portal (şartname satın alma sayıları SS3–SS7). Veriler uydurmadır.
 */
import { describe, it, expect } from 'vitest';
import { portalOzeti, skorkart, tedarikciHarcamasi, teslimSureleri, type TedarikciSiparisi } from './tedarikciOzeti';

const po = (supplier: string, status: string, totalAmount = 100, ek: Partial<TedarikciSiparisi> = {}): TedarikciSiparisi =>
  ({ supplier, status, totalAmount, ...ek });

describe('skorkart (SS3)', () => {
  it('1 teslim + 1 reddedilmiş → skor 100; iptal, taslak, onaylı-geçilmemiş hiçbir sayıya girmez', () => {
    expect(skorkart([
      po('Örnek A', 'Teslim Alındı', 300), po('Örnek A', 'İptal Edildi', 900), po('Örnek A', 'Taslak', 900), po('Örnek A', 'Beklemede', 900),
    ])).toEqual([{ tedarikci: 'Örnek A', siparis: 1, teslim: 1, bekleyen: 0, harcama: 300, skor: 100 }]);
  });
  it('1 teslim + 1 Sipariş Edildi → 50; yalnız taslağı olan tedarikçi yok; skora göre azalan', () => {
    expect(skorkart([
      po('Örnek B', 'Teslim Alındı', 100), po('Örnek B', 'Sipariş Edildi', 50),
      po('Örnek C', 'Taslak'), po('Örnek D', 'Teslim Alındı', 10),
    ])).toEqual([
      { tedarikci: 'Örnek D', siparis: 1, teslim: 1, bekleyen: 0, harcama: 10, skor: 100 },
      { tedarikci: 'Örnek B', siparis: 2, teslim: 1, bekleyen: 1, harcama: 150, skor: 50 },
    ]);
  });
  it('skor yuvarlanır; adsız tedarikçi «—»', () => {
    expect(skorkart([po('', 'Teslim Alındı'), po('', 'Teslim Alındı'), po('', 'Sipariş Edildi')])[0])
      .toMatchObject({ tedarikci: '—', skor: 67 });
  });
  it('geçilmiş sipariş yoksa boş', () => {
    expect(skorkart([po('Örnek A', 'Taslak'), po('Örnek B', 'İptal Edildi')])).toEqual([]);
  });
});

describe('tedarikciHarcamasi (SS5)', () => {
  const dokuz = [900, 800, 700, 600, 500, 400, 300, 200, 100].map((t, i) => po(`Örnek ${i + 1}`, 'Sipariş Edildi', t));

  it('toplam bütün tedarikçilerin; sekiz satır + «Diğer (1)»; yüzdeler', () => {
    const h = tedarikciHarcamasi([...dokuz, po('Örnek 1', 'Taslak', 5000), po('Örnek 2', 'İptal Edildi', 5000)]);
    expect(h?.toplam).toBe(4500);
    expect(h?.satirlar.map(s => s.tedarikci)).toEqual([...dokuz.slice(0, 8).map(s => s.supplier), null]);
    expect(h?.satirlar.map(s => s.yuzde)).toEqual([20, 18, 16, 13, 11, 9, 7, 4, 2]);
    expect(h?.satirlar[8]).toEqual({ tedarikci: null, digerAdedi: 1, tutar: 100, yuzde: 2, genislik: 11 });
  });
  it('«Diğer» en büyük satırsa genişliği 100; öbürleri ona göre', () => {
    const h = tedarikciHarcamasi(Array.from({ length: 12 }, (_, i) => po(`Örnek ${i}`, 'Teslim Alındı', 100)));
    expect(h?.satirlar).toHaveLength(9);
    expect(h?.satirlar[8]).toMatchObject({ digerAdedi: 4, tutar: 400, genislik: 100 });
    expect(h?.satirlar[0]).toMatchObject({ digerAdedi: 0, genislik: 25 });
  });
  it('sekiz ve altında «Diğer» yok', () => {
    expect(tedarikciHarcamasi(dokuz.slice(0, 8))?.satirlar.every(s => s.tedarikci !== null)).toBe(true);
  });
  it('toplam 0 ya da geçilmiş sipariş yoksa null', () => {
    expect(tedarikciHarcamasi([po('Örnek A', 'Sipariş Edildi', 0)])).toBeNull();
    expect(tedarikciHarcamasi([po('Örnek A', 'Taslak', 10)])).toBeNull();
    expect(tedarikciHarcamasi([])).toBeNull();
  });
});

describe('teslimSureleri (SS7)', () => {
  const tarihli = (supplier: string, status: string, gun: number) =>
    po(supplier, status, 100, { createdAt: '2026-09-01T12:00:00Z', expectedDate: `2026-09-${String(1 + gun).padStart(2, '0')}T12:00:00Z` });

  it('taslak ve reddedilmiş ortalamaya ve adede girmez; kısa süre önce', () => {
    expect(teslimSureleri([
      tarihli('Örnek A', 'Sipariş Edildi', 10), tarihli('Örnek A', 'Teslim Alındı', 20), tarihli('Örnek A', 'Taslak', 1),
      tarihli('Örnek A', 'İptal Edildi', 1), tarihli('Örnek B', 'Teslim Alındı', 4),
    ])).toEqual([{ tedarikci: 'Örnek B', ortalamaGun: 4, adet: 1 }, { tedarikci: 'Örnek A', ortalamaGun: 15, adet: 2 }]);
  });
  it('yalnız taslak ve reddedilmiş varken boş', () => {
    expect(teslimSureleri([tarihli('Örnek A', 'Taslak', 3), tarihli('Örnek A', 'İptal Edildi', 3)])).toEqual([]);
  });
  it('tarihsiz, sıfır gün ve bir yılı aşan süre girmez; en çok sekiz tedarikçi', () => {
    expect(teslimSureleri([
      po('Örnek A', 'Teslim Alındı'), tarihli('Örnek A', 'Teslim Alındı', 0),
      po('Örnek A', 'Teslim Alındı', 1, { createdAt: '2025-01-01', expectedDate: '2026-09-01' }),
    ])).toEqual([]);
    expect(teslimSureleri(Array.from({ length: 10 }, (_, i) => tarihli(`Örnek ${i}`, 'Teslim Alındı', i + 1)))).toHaveLength(8);
  });
});

describe('portalOzeti (SS7)', () => {
  it('bütün siparişler listede, açıklar önde; adet ve bakiye yalnız açık taahhütten', () => {
    const liste = [po('Örnek A', 'Taslak', 500), po('Örnek A', 'Sipariş Edildi', 70), po('Örnek A', 'Teslim Alındı', 30), po('Örnek A', 'Beklemede', 9)];
    const o = portalOzeti(liste);
    expect(o.sirali).toEqual([liste[1], liste[0], liste[2], liste[3]]);
    expect(o.acikAdet).toBe(1);
    expect(o.bakiye).toBe(70);
  });
});
