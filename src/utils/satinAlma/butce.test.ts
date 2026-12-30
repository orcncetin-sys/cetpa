/**
 * butce.test.ts: Satın Alma Bütçesi'nin saf ekran hesapları (şartname BE2 / BE3 / BE4). Veri uydurmadır.
 */
import { describe, it, expect } from 'vitest';
import {
  ayNotlari, butceAylari, harcananDurumu, kullanimYuzdesi, ustToplamlar, type ButceBaglami, type ButceKaydi,
} from './butce';
import type { Harcama, HarcamaAyi } from '../../server/rapor/satinAlmaHarcamasi';

const ay = (a: string, kategoriler: Array<[string, number]> = [], ek: Partial<HarcamaAyi> = {}): HarcamaAyi => ({
  ay: a, kategoriler: kategoriler.map(([kategori, tutar]) => ({ kategori, tutar })),
  kategorisiz: { tutar: 0, stokKodu: 0 }, netiBilinmeyenSatir: 0, faturasizGirisSatiri: 0, ...ek,
});
const harcama = (...aylar: HarcamaAyi[]): Harcama => ({ gunuOkunamayanSatir: 0, aylar });
const b = (category: unknown, allocated: unknown, period: unknown): ButceKaydi => ({ category, allocated, period });
const baglam = (ek: Partial<ButceBaglami> = {}): ButceBaglami => ({
  kartVar: true, kategoriler: [' Deneme A ', 'Deneme B', 'Genel'], aylar: ['2026-12', '2026-11'],
  harcama: harcama(ay('2026-12', [['Deneme A', 250.5]]), ay('2026-11', [['Deneme B', -40]])), yukleniyor: false, ...ek,
});
/** 2024-01'den başlayarak `n` ardışık ay. */
const aylar = (n: number) => Array.from({ length: n }, (_, i) => `${2024 + Math.floor(i / 12)}-${String(i % 12 + 1).padStart(2, '0')}`);

describe('butceAylari — istenecek aylar ve geçersiz kayıt sayımı', () => {
  it('aylar tekilleştirilir, yeniden eskiye dizilir', () => {
    expect(butceAylari([b('A', 1, '2026-11'), b('B', 1, '2026-12'), b('C', 1, '2026-11')]))
      .toEqual({ aylar: ['2026-12', '2026-11'], dahaEskiVar: false, gecersizSayisi: 0 });
  });
  it.each([[24, false], [25, true], [30, true]])('%i ay → en yeni 24; daha eski var: %s', (n, eski) => {
    const s = butceAylari(aylar(n).map(a => b('A', 1, a)));
    expect(s.aylar).toEqual(aylar(n).slice(-24).reverse());
    expect(s.dahaEskiVar).toBe(eski);
  });
  it('ayı ya da tutarı geçersiz kayıt sayılır ve ay listesine girmez', () => {
    const bozuk = [
      b('A', 1, ''), b('A', 1, '2026-13'), b('A', 1, '2026-1'), b('A', 1, undefined), b('A', 0, '2025-01'), b('A', -5, '2025-02'),
      b('A', Number.NaN, '2025-03'), b('A', null, '2025-04'), b('A', '', '2025-05'), b('A', Infinity, '2025-06'),
    ];
    expect(butceAylari([...bozuk, b('A', '100', '2026-12')]))
      .toEqual({ aylar: ['2026-12'], dahaEskiVar: false, gecersizSayisi: bozuk.length });
  });
});

describe('harcananDurumu — tek bütçe kaydı', () => {
  it('kategori + ay eşleşmesi kırpılmış metinle tam eşitlik', () => {
    expect(harcananDurumu(b('Deneme A  ', 1000, '2026-12'), baglam())).toEqual({ tur: 'tutar', tutar: 250.5 });
    expect(harcananDurumu(b('Deneme B', 1000, '2026-11'), baglam())).toEqual({ tur: 'tutar', tutar: -40 });
  });
  it('ay yanıtta VAR ve kategori kartlarda VAR ama o ayda yok → 0', () => {
    expect(harcananDurumu(b('Deneme B', 1000, '2026-12'), baglam())).toEqual({ tur: 'tutar', tutar: 0 });
  });
  it('büyük / küçük harfi farklı kategori eşleşmez: kartlarda yok sayılır', () => {
    expect(harcananDurumu(b('deneme a', 1000, '2026-12'), baglam())).toEqual({ tur: 'kategoriYok' });
  });
  it.each(['Deneme C', 'Genel', ' GENEL ', '', undefined])('kategori %s → «kartlarda yok» (0 DEĞİL)', k => {
    expect(harcananDurumu(b(k, 1000, '2026-12'), baglam())).toEqual({ tur: 'kategoriYok' });
  });
  it('envanter boş → bilinmiyor (cümle yazılmaz)', () => {
    expect(harcananDurumu(b('Deneme C', 1000, '2026-12'), baglam({ kartVar: false, kategoriler: [] }))).toEqual({ tur: 'bilinmiyor' });
  });
  it('ay yanıtta yok: istek sürerken «yükleniyor», düştüyse bilinmiyor', () => {
    const eski = harcama(ay('2026-11'));
    expect(harcananDurumu(b('Deneme A', 1, '2026-12'), baglam({ harcama: eski, yukleniyor: true }))).toEqual({ tur: 'yukleniyor' });
    expect(harcananDurumu(b('Deneme A', 1, '2026-12'), baglam({ harcama: null, yukleniyor: true }))).toEqual({ tur: 'yukleniyor' });
    expect(harcananDurumu(b('Deneme A', 1, '2026-12'), baglam({ harcama: null }))).toEqual({ tur: 'bilinmiyor' });
  });
  it('geçersiz kayıt ya da 24 ay dışında kalan ay → bilinmiyor (yükleniyorken bile)', () => {
    expect(harcananDurumu(b('Deneme A', 0, '2026-12'), baglam())).toEqual({ tur: 'bilinmiyor' });
    expect(harcananDurumu(b('Deneme A', 1, '2020-01'), baglam({ yukleniyor: true }))).toEqual({ tur: 'bilinmiyor' });
  });
});

describe('kullanimYuzdesi', () => {
  it('harcanan / bütçe; eksi olabilir', () => {
    expect(kullanimYuzdesi({ tur: 'tutar', tutar: 250 }, 1000)).toBe(25);
    expect(kullanimYuzdesi({ tur: 'tutar', tutar: -100 }, '1000')).toBe(-10);
    expect(kullanimYuzdesi({ tur: 'tutar', tutar: 0 }, 1000)).toBe(0);
  });
  it('bilinmeyen harcanan ya da geçersiz bütçe → null', () => {
    expect(kullanimYuzdesi({ tur: 'bilinmiyor' }, 1000)).toBeNull();
    expect(kullanimYuzdesi({ tur: 'yukleniyor' }, 1000)).toBeNull();
    expect(kullanimYuzdesi({ tur: 'kategoriYok' }, 1000)).toBeNull();
    expect(kullanimYuzdesi({ tur: 'tutar', tutar: 5 }, 0)).toBeNull();
  });
});

describe('ustToplamlar', () => {
  it('bütçeler toplanır; her kategori + ay çiftinin harcananı BİR kez', () => {
    const s = ustToplamlar([b('Deneme A', 500, '2026-12'), b(' Deneme A', 500, '2026-12'), b('Deneme B', 1000, '2026-11')], baglam());
    expect(s).toEqual({ toplamButce: 2000, harcanan: { tur: 'tutar', tutar: 210.5 }, yuzde: 10.525 });
  });
  it('kuruş toplamı kayan nokta artığı bırakmaz', () => {
    const h = harcama(ay('2026-12', [['Deneme A', 0.1], ['Deneme B', 0.2]]));
    expect(ustToplamlar([b('Deneme A', 1, '2026-12'), b('Deneme B', 1, '2026-12')], baglam({ harcama: h, aylar: ['2026-12'] })).harcanan)
      .toEqual({ tur: 'tutar', tutar: 0.3 });
  });
  it('geçersiz ve 24 ay dışı kayıtlar üç sayıya da girmez', () => {
    const s = ustToplamlar([b('Deneme A', 500, '2026-12'), b('Deneme A', 0, '2026-12'), b('Deneme C', 900, '2020-01')], baglam());
    expect(s).toEqual({ toplamButce: 500, harcanan: { tur: 'tutar', tutar: 250.5 }, yuzde: 50.1 });
  });
  it('harcananlardan biri bilinmiyorsa harcanan ve yüzde bilinmiyor; toplam bütçe durur', () => {
    const s = ustToplamlar([b('Deneme A', 500, '2026-12'), b('Deneme C', 500, '2026-12')], baglam());
    expect(s).toEqual({ toplamButce: 1000, harcanan: { tur: 'bilinmiyor' }, yuzde: null });
  });
  it('biri yükleniyorsa «yükleniyor»; bilinmeyen varsa o öne geçer', () => {
    const eski = baglam({ harcama: harcama(ay('2026-11')), yukleniyor: true });
    expect(ustToplamlar([b('Deneme A', 1, '2026-12'), b('Deneme B', 1, '2026-11')], eski).harcanan).toEqual({ tur: 'yukleniyor' });
    expect(ustToplamlar([b('Deneme A', 1, '2026-12'), b('Deneme C', 1, '2026-11')], eski).harcanan).toEqual({ tur: 'bilinmiyor' });
  });
  it('toplanacak kayıt yoksa sahte sıfır yok', () => {
    expect(ustToplamlar([b('Deneme A', 0, '2026-12')], baglam())).toEqual({ toplamButce: null, harcanan: { tur: 'bilinmiyor' }, yuzde: null });
  });
});

describe('ayNotlari', () => {
  const h = harcama(
    ay('2026-12', [], { kategorisiz: { tutar: -12.5, stokKodu: 2 }, netiBilinmeyenSatir: 3 }),
    ay('2026-11', [], { faturasizGirisSatiri: 4 }),
    ay('2026-10'),
    ay('2026-09', [], { netiBilinmeyenSatir: 9 }),
  );
  const uc = ['2026-12', '2026-11', '2026-10', '2026-09'];

  it('bütçesi olan her ay bir kez, yeniden eskiye; sıfır olan alan taşınmaz; notu olmayan ay yok', () => {
    const butceler = [b('A', 1, '2026-10'), b('A', 1, '2026-11'), b('A', 1, '2026-12'), b('B', 1, '2026-12'), b('A', 0, '2026-09')];
    expect(ayNotlari(butceler, { aylar: uc, harcama: h })).toEqual([
      { ay: '2026-12', kategorisiz: { tutar: -12.5, stokKodu: 2 }, netiBilinmeyenSatir: 3, faturasizGirisSatiri: 0 },
      { ay: '2026-11', kategorisiz: null, netiBilinmeyenSatir: 0, faturasizGirisSatiri: 4 },
    ]);
  });
  it('yanıt yoksa not yok', () => {
    expect(ayNotlari([b('A', 1, '2026-12')], { aylar: uc, harcama: null })).toEqual([]);
  });
});
