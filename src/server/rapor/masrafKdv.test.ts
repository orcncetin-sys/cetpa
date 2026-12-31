/**
 * masrafKdv.test.ts: masraf / hizmet faturalarının KDV özeti (şartname «masraf-kdv» MK2). Veriler uydurmadır.
 */
import { describe, it, expect } from 'vitest';
import { masrafKdvOzeti } from './masrafKdv';
import { mikroGideri } from './donemKarZarar';

type Satir = Record<string, unknown>;
const satir = (ek: Satir = {}): Satir => ({
  cha_evrak_tip: 0, cha_cinsi: 8, cha_tip: 1, cha_tarihi: '2026-07-10T00:00:00', cha_kasa_hizmet: 5, cha_kasa_hizkod: 'ORNEK-KART',
  cha_meblag: 120, cha_aratoplam: 100, cha_kdv_toplam: 20, ...ek,
});
const ozet = (cariHareketler: Satir[]) => masrafKdvOzeti({ cariHareketler, yil: 2026, ay: 7 });
const BILINMEYEN = { toplam: 0, bilinen: 0, bilinmeyen: 1 };

describe('masrafKdvOzeti: KDV kolondan okunur', () => {
  it('meblağ − matrah\'tan türetilmez: farkı özel iletişim vergisi olan satır 0 verir', () => {
    const s = ozet([satir({ cha_meblag: 130, cha_aratoplam: 100, cha_kdv_toplam: 0, cha_oivtutari: 30 })]);
    expect(s.kdv).toEqual({ toplam: 0, bilinen: 1, bilinmeyen: 0 });
  });

  it.each<[string, Satir]>([
    ['alan yok', { cha_kdv_toplam: undefined }],
    ['null', { cha_kdv_toplam: null }],
    ['sayı olmayan metin', { cha_kdv_toplam: 'yirmi' }],
    ['boş metin', { cha_kdv_toplam: '' }],
    ['eksi', { cha_kdv_toplam: -1 }],
    ['dövizli', { cha_d_cins: 1 }],
    ['dövizli (metin)', { cha_d_cins: '2' }],
  ])('%s → bilinmeyen (0 yazılmaz)', (_ad, ek) => {
    expect(ozet([satir(ek)]).kdv).toEqual(BILINMEYEN);
  });

  it.each<[string, Satir, number]>([
    ['0 bilinen 0\'dır', { cha_kdv_toplam: 0 }, 0],
    ['sayısal metin okunur', { cha_kdv_toplam: '18.5' }, 18.5],
    ['TL (cha_d_cins 0)', { cha_d_cins: 0 }, 20],
    ['cha_d_cins bilinmiyor', { cha_d_cins: null }, 20],
  ])('%s', (_ad, ek, beklenen) => {
    expect(ozet([satir(ek)]).kdv).toEqual({ toplam: beklenen, bilinen: 1, bilinmeyen: 0 });
  });

  it('toplamlar kuruşa yuvarlanır; bilinmeyen sayılır, bilinen kısım toplanır', () => {
    const s = ozet([satir({ cha_kdv_toplam: 0.1 }), satir({ cha_kdv_toplam: 0.2 }), satir({ cha_kdv_toplam: null })]);
    expect(s.kdv).toEqual({ toplam: 0.3, bilinen: 2, bilinmeyen: 1 });
    expect(s.kirilim[0].kdv).toEqual({ toplam: 0.3, bilinen: 2, bilinmeyen: 1 });
    expect(s.adet).toBe(3);
  });

  it('alanYok yalnız undefined / null sayar (metin, eksi ve dövizli sayılmaz)', () => {
    const s = ozet([
      satir({ cha_kdv_toplam: undefined }), satir({ cha_kdv_toplam: null }), satir({ cha_kdv_toplam: 'x' }), satir({ cha_kdv_toplam: -1 }),
      satir({ cha_d_cins: 1 }), satir({ cha_kdv_toplam: 0 }),
    ]);
    expect(s.alanYok).toBe(2);
    expect(s.adet).toBe(6);
  });
});

describe('masrafKdvOzeti: küme ve dönem', () => {
  it.each<[string, Satir]>([
    ['mal alışı (cinsi 6)', { cha_cinsi: 6 }],
    ['cha_tip 0', { cha_tip: 0 }],
    ['başka evrak tipi', { cha_evrak_tip: 63 }],
    ['önceki ay', { cha_tarihi: '2026-06-30T00:00:00' }],
    ['sonraki ay', { cha_tarihi: '2026-08-01T00:00:00' }],
    ['geçen yılın aynı ayı', { cha_tarihi: '2025-07-10T00:00:00' }],
  ])('girmez: %s', (_ad, ek) => {
    expect(ozet([satir(ek)])).toEqual({ kdv: { toplam: 0, bilinen: 0, bilinmeyen: 0 }, adet: 0, alanYok: 0, kirilim: [], tarihsiz: 0 });
  });

  it('gider kuralının dışlamaları uygulanmaz: demirbaş, stok alışıyla aynı numara, cari dışı ve seri Q GİRER', () => {
    const demirbas = satir({ cha_kasa_hizkod: 'DEMIRBAS' });
    const stoklu = satir({ cha_evrakno_seri: 'A', cha_evrakno_sira: 7 });
    const cariDisi = satir({ cha_cari_cins: 4 });
    const qSerisi = satir({ cha_evrakno_seri: 'Q', cha_evrakno_sira: 1 });
    const hepsi = [demirbas, stoklu, cariDisi, qSerisi];
    // Karşılaştırma: aynı satırlardan üçü gider sayılmaz.
    const stokAlisi = { sth_stok_kod: 'ORNEK-1', sth_tip: 0, sth_evraktip: 3, sth_normal_iade: 0, sth_miktar: 1, sth_tutar: 1, sth_evrakno_seri: 'A', sth_evrakno_sira: 7 };
    const gider = mikroGideri({ hareketler: [stokAlisi], cariHareketler: hepsi, donem: { yil: 2026, ay: 7, aralik: null } }).donem.toplam;
    expect(gider.bilinen + gider.bilinmeyen).toBe(1);
    const s = ozet(hepsi);
    expect(s.adet).toBe(4);
    expect(s.kdv.toplam).toBe(80);
  });

  it('günü okunamayan masraf faturası tarihsiz sayılır; başka evrak sayılmaz', () => {
    const s = ozet([satir({ cha_tarihi: null }), satir({ cha_tarihi: 'bozuk' }), satir({ cha_tarihi: null, cha_cinsi: 6 })]);
    expect(s.tarihsiz).toBe(2);
    expect(s.adet).toBe(0);
  });

  it('girdi değişmez', () => {
    const girdi = [satir({ cha_kasa_hizkod: 'B' }), satir({ cha_kasa_hizkod: 'A' })];
    const kopya = structuredClone(girdi);
    ozet(girdi);
    expect(girdi).toEqual(kopya);
  });
});

describe('masrafKdvOzeti: kart kırılımı', () => {
  it('tür + kod grupları, tür sonra kod sırasıyla; kodu boş olan «kodsuz»', () => {
    const s = ozet([
      satir({ cha_kasa_hizmet: 5, cha_kasa_hizkod: 'B' }),
      satir({ cha_kasa_hizmet: 5, cha_kasa_hizkod: 'A', cha_kdv_toplam: 1 }),
      satir({ cha_kasa_hizmet: 5, cha_kasa_hizkod: 'A', cha_kdv_toplam: 2 }),
      satir({ cha_kasa_hizmet: 3, cha_kasa_hizkod: 'Z' }),
      satir({ cha_kasa_hizmet: undefined, cha_kasa_hizkod: '  ', cha_kdv_toplam: null }),
    ]);
    expect(s.kirilim).toEqual([
      { tur: null, kod: 'kodsuz', adet: 1, kdv: BILINMEYEN },
      { tur: 3, kod: 'Z', adet: 1, kdv: { toplam: 20, bilinen: 1, bilinmeyen: 0 } },
      { tur: 5, kod: 'A', adet: 2, kdv: { toplam: 3, bilinen: 2, bilinmeyen: 0 } },
      { tur: 5, kod: 'B', adet: 1, kdv: { toplam: 20, bilinen: 1, bilinmeyen: 0 } },
    ]);
  });
});
