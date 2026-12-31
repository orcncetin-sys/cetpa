import { describe, it, expect } from 'vitest';
import { masrafKdvGorunumu, masrafKdvNotMetni, type MasrafKdvDurumu } from './masrafKdvGorunumu';
import type { MasrafKdvYaniti } from '../../services/masrafKdvIstemcisi';
import { tutarYaz } from '../para';

const yanit = (y: Partial<MasrafKdvYaniti> = {}): MasrafKdvDurumu => ({
  tur: 'veri',
  veri: {
    kdv: { toplam: 300, bilinen: 2, bilinmeyen: 0 }, adet: 2, alanYok: 0, kirilim: [], tarihsiz: 0,
    ayna: { cariHareketSayisi: 5 }, ...y,
  },
});
const turler = (g: ReturnType<typeof masrafKdvGorunumu>) => g?.notlar.map(n => n.tur);

describe('masrafKdvGorunumu: şartname MK5 tablosu', () => {
  it('kapalı: görünüm yok', () => {
    expect(masrafKdvGorunumu({ tur: 'kapali' }, 100, 3)).toBeNull();
  });
  it.each(['yukleniyor', 'hata'] as const)('%s: iki tutar da bilinmiyor, tek not (191 fişi olsa da)', tur => {
    const g = masrafKdvGorunumu({ tur }, 100, 3);
    expect([g?.hal, g?.tutar, g?.hepsiInerse]).toEqual([tur, NaN, NaN]);
    expect(turler(g)).toEqual([tur]);
  });
  it('ayna boş: adet 0 olsa da «kayıt yok» demez; 0 üretmez', () => {
    const g = masrafKdvGorunumu(yanit({ ayna: { cariHareketSayisi: 0 }, adet: 0, tarihsiz: 2 }), 100, 1);
    expect([g?.hal, g?.tutar, g?.hepsiInerse]).toEqual(['aynaBos', NaN, NaN]);
    expect(turler(g)).toEqual(['aynaBos']);
  });
  it('kayıt yok: tutar 0, «hepsi inerse» yok; tarihsiz notu eklenir, 191 notu eklenmez', () => {
    const g = masrafKdvGorunumu(yanit({ adet: 0, kdv: { toplam: 0, bilinen: 0, bilinmeyen: 0 }, tarihsiz: 2 }), 100, 1);
    expect([g?.hal, g?.tutar, g?.hepsiInerse]).toEqual(['kayitYok', 0, NaN]);
    expect(turler(g)).toEqual(['kayitYok', 'tarihsiz']);
  });
  it('alan bekleniyor: bütün satırlarda alan yok', () => {
    const g = masrafKdvGorunumu(yanit({ alanYok: 2, kdv: { toplam: 0, bilinen: 0, bilinmeyen: 2 }, tarihsiz: 1 }), 100, 1);
    expect([g?.hal, g?.tutar, g?.hepsiInerse]).toEqual(['alanBekleniyor', NaN, NaN]);
    expect(turler(g)).toEqual(['alanBekleniyor', 'tarihsiz']);
  });
  it('tek dövizli fatura: alan gelmiş, «henüz gelmedi» demez; «bilinmiyor» der', () => {
    const g = masrafKdvGorunumu(yanit({ adet: 1, alanYok: 0, kdv: { toplam: 0, bilinen: 0, bilinmeyen: 1 } }), 100, 0);
    expect([g?.hal, g?.tutar, g?.hepsiInerse]).toEqual(['veri', NaN, NaN]);
    expect(g?.notlar).toEqual([{ tur: 'bilinmiyor', n: 1 }]);
  });
  it('veri: fark; notlar sırayla bilinmiyor, tarihsiz, elle fiş', () => {
    expect(masrafKdvGorunumu(yanit(), 1000, 0)).toEqual({ hal: 'veri', tutar: 300, hepsiInerse: 700, adet: 2, notlar: [] });
    const g = masrafKdvGorunumu(yanit({ adet: 3, alanYok: 1, kdv: { toplam: 300, bilinen: 2, bilinmeyen: 1 }, tarihsiz: 4 }), 1000, 5);
    expect([g?.hal, g?.tutar, g?.hepsiInerse]).toEqual(['veri', 300, NaN]);
    expect(g?.notlar).toEqual([{ tur: 'bilinmiyor', n: 1 }, { tur: 'tarihsiz', n: 4 }, { tur: 'elleFis', n: 5 }]);
  });
  it('eksi ve sıfır sonuç', () => {
    expect(masrafKdvGorunumu(yanit(), 100, 0)?.hepsiInerse).toBe(-200);
    expect(masrafKdvGorunumu(yanit(), 300, 0)?.hepsiInerse).toBe(0);
  });
  it('−1e-12 farkında eksi sıfır kalmaz («-0,00» basılmaz)', () => {
    const x = masrafKdvGorunumu(yanit(), 300 - 1e-12, 0)!.hepsiInerse;
    expect(Object.is(x, 0)).toBe(true);
    expect(tutarYaz(x, 'TL')).toBe('0,00 TL');
  });
  it('ödenecek KDV bilinmiyorsa «hepsi inerse» de bilinmiyor', () => {
    const g = masrafKdvGorunumu(yanit(), NaN, 0);
    expect([g?.tutar, g?.hepsiInerse]).toEqual([300, NaN]);
  });
});

describe('masrafKdvNotMetni: TR ve EN', () => {
  it('sayılı ve sayısız notlar', () => {
    expect(masrafKdvNotMetni({ tur: 'bilinmiyor', n: 2 }, 'tr')).toBe("2 faturanın KDV'si bilinmiyor.");
    expect(masrafKdvNotMetni({ tur: 'tarihsiz', n: 3 }, 'tr')).toBe('3 masraf faturasının tarihi okunamadı, hiçbir döneme girmedi.');
    expect(masrafKdvNotMetni({ tur: 'elleFis', n: 4 }, 'tr')).toBe("Bu dönemde elle girilmiş 4 adet 191 fişi var; masraf KDV'si onlarda da varsa iki kez düşülür.");
    expect(masrafKdvNotMetni({ tur: 'yukleniyor', n: 0 }, 'tr')).toBe("Masraf faturalarının KDV'si hesaplanıyor.");
    expect(masrafKdvNotMetni({ tur: 'hata', n: 0 }, 'tr')).toBe("Masraf faturalarının KDV'si alınamadı.");
    expect(masrafKdvNotMetni({ tur: 'aynaBos', n: 0 }, 'tr')).toBe('Mikro cari hareketleri henüz gelmedi.');
    expect(masrafKdvNotMetni({ tur: 'kayitYok', n: 0 }, 'tr')).toBe('Bu dönemde masraf ya da hizmet faturası yok.');
    expect(masrafKdvNotMetni({ tur: 'alanBekleniyor', n: 0 }, 'tr')).toBe("KDV tutarları Mikro'dan henüz gelmedi; ilk aktarımdan sonra görünür.");
    expect(masrafKdvNotMetni({ tur: 'kayitYok', n: 0 }, 'en')).toBe('No expense or service invoices in this period.');
  });
});
