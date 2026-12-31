/**
 * donemKari.test.ts — Gelir/Gider kâr birleşiminin sözleşmesi (şartname kar-zarar v3.1 EK0–EK4). Veri uydurmadır.
 */
import { describe, it, expect } from 'vitest';
import { donemKari, type SunucuDurumu, type KarZararYaniti, type NedenKodu, type DonemKari } from './donemKari';
import { gelirGiderOzeti, grafikTavani, type GgFis, type GgMikroFatura } from './gelirGider';
import { donemMaliyeti, mikroGideri, type DonemKalemi, type DonemSayaclari, type MikroGideri } from '../../server/rapor/donemKarZarar';
import { ekranTutari, type Tutar } from '../para';

const DONEM = { yil: 2026, ay: 8 };
const bos = (): Tutar => ({ toplam: 0, bilinen: 0, bilinmeyen: 0 });
const tutar = (toplam: number, bilinen = 1, bilinmeyen = 0): Tutar => ({ toplam, bilinen, bilinmeyen });

const satis = (matrah: unknown, tarih = '2026-08-05'): GgMikroFatura => ({ yon: 'giden', tarih, matrah });
const giderFisi = (borc: unknown, date = '2026-08-10'): GgFis => ({ date, debitHesap: '770 - Genel Yönetim Giderleri', alacakHesap: '100 - Kasa', borc, alacak: borc });
const gelirFisi = (x: number): GgFis => ({ date: '2026-08-04', debitHesap: '120 - Alıcılar', alacakHesap: '600 - Yurt İçi Satışlar', borc: x, alacak: x });
const ozet = (faturalar: GgMikroFatura[] = [satis(1000)], fisler: GgFis[] = []) => gelirGiderOzeti(fisler, faturalar, DONEM);

const kalem = (k: Partial<DonemKalemi> = {}): DonemKalemi => ({
  smm: 600, maliyetliSatisNeti: 1000, maliyetsizSatisNeti: 0, maliyetliSatir: 2, maliyetsizSatir: 0, netiBilinmeyenSatir: 0,
  maliyetsizSatisIadesi: 0, okunamayanSatir: 0, faturasiz: { maliyet: 0, satir: 0, maliyetsizSatir: 0 }, ...k,
});
const BOS_KALEM = { smm: 0, maliyetliSatisNeti: 0, maliyetliSatir: 0 };

interface Secenek {
  maliyet?: Partial<DonemKalemi>;
  sayaclar?: Partial<DonemSayaclari>;
  gider?: Partial<MikroGideri['donem']>;
  aylikGider?: Record<number, Tutar>;
  tarihsiz?: number;
  cariDisi?: MikroGideri['cariDisi'];
  demirbas?: MikroGideri['demirbas'];
  ayna?: Partial<KarZararYaniti['ayna']>;
}
const yanit = (s: Secenek = {}): KarZararYaniti => ({
  success: true,
  maliyet: {
    donem: kalem(s.maliyet),
    aylik: Array.from({ length: 12 }, (_, i) => ({ ay: i + 1, ...kalem(BOS_KALEM) })),
    sayaclar: {
      siniflanmayan: 0, kapaliKart: 0, karsilanmayanAlisIadesi: 0, bilinmeyenKatman: 0, gunuOkunamayan: 0, hareketSayisi: 3,
      ilkGun: '2026-01-02', sonGun: '2026-08-20', ...s.sayaclar,
    },
  },
  gider: {
    donem: { toplam: tutar(100), kirilim: [], stokluMasraf: { adet: 0, tutar: bos() }, ...s.gider },
    aylik: Array.from({ length: 12 }, (_, i) => ({ ay: i + 1, toplam: s.aylikGider?.[i + 1] ?? bos() })),
    tarihsiz: 0, ...(s.tarihsiz === undefined ? {} : { tarihsiz: s.tarihsiz }),
    cariDisi: s.cariDisi ?? { adet: 0, tutar: bos() },
    demirbas: s.demirbas ?? { adet: 0, tutar: bos() },
  },
  ayna: { stokHareketSayisi: 3, cariHareketSayisi: 2, ...s.ayna },
});
const veri = (s: Secenek = {}): SunucuDurumu => ({ tur: 'veri', yanit: yanit(s) });
const kur = (s: Secenek = {}, o = ozet()): DonemKari => donemKari(o, veri(s));
const kodlar = (d: DonemKari): NedenKodu[] => d.nedenler.map(n => n.kod);

describe('beş kart (EK2)', () => {
  it('temiz dönem: gelir, maliyet, Brüt, Gider (fiş + Mikro), Net; neden yok', () => {
    const d = kur({}, ozet([satis(1000)], [giderFisi(50)]));
    expect([d.durum, d.gelir, d.maliyet, d.brut, d.gider, d.net]).toEqual(['veri', 1000, 600, 400, 150, 250]);
    expect(d.giderTutarsiz).toBe(0);
    expect(d.nedenler).toEqual([]);
  });
  it('zarar eksi basılır', () => {
    const d = kur({ maliyet: { smm: 1200 } });
    expect([d.brut, d.net]).toEqual([-200, -300]);
  });
  it('kayan nokta artığı zarar sayılmaz', () => {
    const d = kur({ maliyet: { smm: 0.3, maliyetliSatisNeti: 0.3 }, gider: { toplam: bos() } }, ozet([satis(0.1), satis(0.2)]));
    expect(d.net).toBe(0);
    const g = kur({ maliyet: { smm: 0.3, maliyetliSatisNeti: 0.3 }, gider: { toplam: tutar(0.1 + 0.2, 2) } }, ozet([satis(0.6)]));
    expect([g.brut, g.net]).toEqual([0.3, 0]);
  });
});

describe('Satılan Malın Maliyeti «—» koşulları', () => {
  it('stok aynası boş: maliyet 0 diye basılmaz; neden yazılır', () => {
    const d = kur({ maliyet: { ...BOS_KALEM }, ayna: { stokHareketSayisi: 0 } });
    expect([d.maliyet, d.brut, d.net]).toEqual([NaN, NaN, NaN]);
    expect(kodlar(d)).toEqual(['stokAynasiBos']);
    expect(d.gider).toBe(100);
  });
  it('satış faturası var, dönemde satış satırı yok (yalnız faturasız): maliyet «—» ve «stok çıkış satırı yok»', () => {
    const d = kur({ maliyet: { ...BOS_KALEM, faturasiz: { maliyet: 80, satir: 2, maliyetsizSatir: 1 } } });
    expect([d.maliyet, d.brut]).toEqual([NaN, NaN]);
    expect(kodlar(d)).toEqual(['stokCikisiYok']);
  });
  it('satır sayımı maliyetli + maliyetsiz + neti bilinmeyen: biri yeterse maliyet basılır', () => {
    for (const k of [{ maliyetliSatir: 1 }, { maliyetsizSatir: 1 }, { netiBilinmeyenSatir: 1 }]) {
      const d = kur({ maliyet: { ...BOS_KALEM, ...k } });
      expect(d.maliyet).toBe(0);
      expect(kodlar(d)).not.toContain('stokCikisiYok');
    }
  });
  it('satış faturası yoksa satır yokluğu maliyeti kapatmaz (gerçek 0)', () => {
    const d = kur({ maliyet: { ...BOS_KALEM } }, ozet([], []));
    expect(d.maliyet).toBe(0);
    expect(d.brut).toBe(0);
    expect(d.nedenler).toEqual([]);
  });
});

describe('Brüt Kâr «—» koşulları (her biri Net’i de kapatır) ve nedenleri', () => {
  const vaka: [string, Secenek, NedenKodu, number][] = [
    ['maliyetsiz satır', { maliyet: { maliyetsizSatir: 3 } }, 'maliyetsizSatir', 3],
    ['neti bilinmeyen satır', { maliyet: { netiBilinmeyenSatir: 2 } }, 'netiBilinmeyenSatir', 2],
    ['maliyeti bilinmeyen satış iadesi', { maliyet: { maliyetsizSatisIadesi: 1 } }, 'maliyetsizSatisIadesi', 1],
    ['okunamayan satış satırı', { maliyet: { okunamayanSatir: 4 } }, 'okunamayanSatir', 4],
    ['günü okunamayan satış satırı', { sayaclar: { gunuOkunamayan: 5 } }, 'okunamayanSatir', 5],
  ];
  it.each(vaka)('%s', (_ad, s, kod, adet) => {
    const d = kur(s);
    expect([d.maliyet, d.brut, d.net, d.gider]).toEqual([600, NaN, NaN, 100]);
    expect(d.nedenler).toEqual([{ kod, adet }]);
  });
  it('okunamayan satır ile günü okunamayan TEK satırda toplanır', () => {
    expect(kur({ maliyet: { okunamayanSatir: 1 }, sayaclar: { gunuOkunamayan: 2 } }).nedenler).toEqual([{ kod: 'okunamayanSatir', adet: 3 }]);
  });
  it('kapalı kart sayacı tek başına Brüt’ü kapatmaz', () => {
    expect(kur({ sayaclar: { kapaliKart: 2, siniflanmayan: 1, bilinmeyenKatman: 1, karsilanmayanAlisIadesi: 1 } }).brut).toBe(400);
  });
  it('gelir tam değil: kısmi gelir basılır, Brüt «—», «tutarsız kayıt var»', () => {
    const d = kur({}, ozet([satis(1000), satis(null)]));
    expect([d.gelir, d.brut, d.net]).toEqual([1000, NaN, NaN]);
    expect(kodlar(d)).toEqual(['tutarsizKayit']);
  });
  it('başka aylarda fatura var, seçili ayda gelir kaydı yok → Brüt «—»', () => {
    const d = kur({}, ozet([satis(5000, '2026-07-05')]));
    expect([d.maliyet, d.brut]).toEqual([600, NaN]);
    expect(kodlar(d)).toEqual(['gelirKaydiYok']);
  });
  it('matrahı bilinmeyen satış faturası «gelir kaydı yok» sayılmaz', () => {
    expect(kodlar(kur({}, ozet([satis(null)])))).toEqual(['tutarsizKayit']);
  });
  it('gelir yalnız maliyetsiz kovada neti olan dönemde de aranır', () => {
    expect(kodlar(kur({ maliyet: { ...BOS_KALEM, maliyetsizSatisNeti: 50, maliyetsizSatir: 1 } }, ozet([])))).toEqual(['maliyetsizSatir', 'gelirKaydiYok']);
  });
  it('Mikro faturası yok ama gelir fişi var → Brüt basılır', () => {
    const d = kur({}, ozet([], [gelirFisi(900)]));
    expect([d.gelir, d.brut]).toEqual([900, 300]);
    expect(d.nedenler).toEqual([]);
  });
});

describe('Toplam Gider ve Net', () => {
  it('kısmi Mikro gideri: kart kısmi toplam + sayaç, Net TAM ister', () => {
    const d = kur({ gider: { toplam: tutar(100, 1, 2) } });
    expect([d.gider, d.giderTutarsiz, d.brut, d.net]).toEqual([100, 2, 400, NaN]);
    expect(d.nedenler).toEqual([{ kod: 'dogrulanamayanMasraf', adet: 2 }]);
  });
  it('tutarsız gider fişi: kısmi toplam, Net «—», «tutarsız kayıt var»', () => {
    const d = kur({}, ozet([satis(1000)], [giderFisi(50), giderFisi(null)]));
    expect([d.gider, d.giderTutarsiz, d.net]).toEqual([150, 1, NaN]);
    expect(kodlar(d)).toEqual(['tutarsizKayit']);
  });
  it('hiç bilinen gider yoksa «—»', () => {
    const d = kur({ gider: { toplam: tutar(0, 0, 1) } });
    expect([d.gider, d.net]).toEqual([NaN, NaN]);
  });
  it('boş cari aynası: fiş gideri tek başına toplam diye basılmaz', () => {
    const d = kur({ ayna: { cariHareketSayisi: 0 }, gider: { toplam: bos() } }, ozet([satis(1000)], [giderFisi(50)]));
    expect([d.gider, d.net, d.brut, d.giderTutarsiz]).toEqual([NaN, NaN, 400, 0]);
    expect(kodlar(d)).toEqual(['cariAynasiBos']);
    expect(d.giderKirilimiDurumu).toBe('cariYok');
    expect(d.giderKirilimi).toEqual([]);
    for (const a of d.aylik) expect(ekranTutari(a.gider)).toBeNaN();
  });
  it('tarihsiz, cari dışı ve stoklu masraf nedenleri (adet + tutar); sıfır olan basılmaz', () => {
    const d = kur({ tarihsiz: 2, cariDisi: { adet: 3, tutar: tutar(30, 3) }, gider: { stokluMasraf: { adet: 1, tutar: tutar(0, 0, 1) } } });
    expect(d.nedenler).toEqual([
      { kod: 'tarihsizMasraf', adet: 2 }, { kod: 'cariDisiMasraf', adet: 3, tutar: 30 }, { kod: 'stokluMasraf', adet: 1, tutar: NaN },
    ]);
    expect(d.net).toBe(300);
  });
});

describe('kapsam yüzdesi ve «maliyeti bilinen satışlarda»', () => {
  it('K = maliyetli net ÷ (maliyetli + maliyetsiz), aşağı yuvarlanmış', () => {
    expect(kur({ maliyet: { maliyetliSatisNeti: 2000, maliyetsizSatisNeti: 1000, maliyetsizSatir: 1 } }).kapsamYuzdesi).toBe(66);
    expect(kur().kapsamYuzdesi).toBe(100);
  });
  it('tam oran kayan nokta yüzünden bir aşağı düşmez', () => {
    expect(kur({ maliyet: { maliyetliSatisNeti: 0.57, maliyetsizSatisNeti: 0.43 } }).kapsamYuzdesi).toBe(57);
  });
  it('payda 0 ya da kovalardan biri eksi ise basılmaz', () => {
    for (const m of [{ ...BOS_KALEM }, { maliyetliSatisNeti: -10, maliyetsizSatisNeti: 100 }, { maliyetliSatisNeti: 100, maliyetsizSatisNeti: -10 }]) {
      expect(kur({ maliyet: m }).kapsamYuzdesi).toBeNull();
    }
  });
  it('marjın paydası maliyetli NET’tir (maliyet değil), bir ondalık', () => {
    expect(kur({ maliyet: { smm: 600, maliyetliSatisNeti: 900, maliyetsizSatir: 1 } }).bilinenSatis).toEqual({ tutar: 300, marj: 33.3 });
  });
  it('maliyetli net 0 ya da maliyet «—» ise basılmaz', () => {
    expect(kur({ maliyet: { ...BOS_KALEM, netiBilinmeyenSatir: 1 } }).bilinenSatis).toBeNull();
    expect(kur({ ayna: { stokHareketSayisi: 0 } }).bilinenSatis).toBeNull();
  });
});

describe('sunucu durumu', () => {
  const o = ozet([satis(1000), satis(null), { yon: 'gelen', iade: true, tarih: '2026-08-07', matrah: 10 }], [giderFisi(50)]);
  const bekle = (d: DonemKari) => {
    expect(d.gelir).toBe(990);
    expect([d.maliyet, d.brut, d.gider, d.net]).toEqual([NaN, NaN, NaN, NaN]);
    expect([d.kapsamYuzdesi, d.bilinenSatis, d.faturasizMaliyet, d.giderTutarsiz]).toEqual([null, null, null, 0]);
    expect(d.iadeNotu).toEqual({ satisIadesi: 1, alisIadesi: 0 });
    expect(d.giderKirilimi).toEqual([]);
    for (const a of d.aylik) expect(ekranTutari(a.gider)).toBeNaN();
    expect(d.aylik[7].gelir).toEqual(o.aylik[7].gelir);
  };
  it('yukleniyor: dört kart değersiz (ekran «…»), gelir kartı değişmez, neden yok', () => {
    const d = donemKari(o, { tur: 'yukleniyor' });
    bekle(d);
    expect([d.durum, d.giderKirilimiDurumu]).toEqual(['yukleniyor', 'yukleniyor']);
    expect(d.nedenler).toEqual([]);
  });
  it('hata: «maliyet ve gider alınamadı»', () => {
    const d = donemKari(o, { tur: 'hata' });
    bekle(d);
    expect([d.durum, d.giderKirilimiDurumu]).toEqual(['hata', 'alinamadi']);
    expect(kodlar(d)).toEqual(['alinamadi', 'tutarsizKayit']);
  });
  it('yok: yalnız «aralik» sebebinin neden satırı var; yetki ve yil için yok', () => {
    for (const sebep of ['yetki', 'yil', 'aralik'] as const) {
      const d = donemKari(o, { tur: 'yok', sebep });
      bekle(d);
      expect([d.durum, d.giderKirilimiDurumu]).toEqual(['yok', 'alinamadi']);
      expect(kodlar(d)).toEqual(sebep === 'aralik' ? ['gecersizAralik', 'tutarsizKayit'] : ['tutarsizKayit']);
    }
  });
});

describe('demirbasNotu', () => {
  it('adet + tutar; Gider, Net ve neden listesi değişmez', () => {
    const d = kur({ demirbas: { adet: 2, tutar: tutar(1500, 2) } });
    expect(d.demirbasNotu).toEqual({ adet: 2, tutar: 1500 });
    expect([d.gider, d.net, d.nedenler]).toEqual([kur().gider, kur().net, []]);
  });
  it('biri bile doğrulanamıyorsa tutar NaN: kısmi toplam tam gibi verilmez', () => {
    expect(kur({ demirbas: { adet: 2, tutar: tutar(1000, 1, 1) } }).demirbasNotu).toEqual({ adet: 2, tutar: NaN });
  });
  it('demirbaş yoksa, veri yokken ve alanı taşımayan (eski) yanıtta null', () => {
    expect(kur().demirbasNotu).toBeNull();
    expect(donemKari(ozet(), { tur: 'hata' }).demirbasNotu).toBeNull();
    const eski = yanit();
    Reflect.deleteProperty(eski.gider, 'demirbas');
    expect(donemKari(ozet(), { tur: 'veri', yanit: eski }).demirbasNotu).toBeNull();
  });
});

describe('faturasizMaliyet ve iadeNotu', () => {
  it('faturasız maliyet yalnız veri ve > 0 iken', () => {
    expect(kur({ maliyet: { faturasiz: { maliyet: 75, satir: 1, maliyetsizSatir: 0 } } }).faturasizMaliyet).toBe(75);
    expect(kur().faturasizMaliyet).toBeNull();
    expect(kur({ maliyet: { faturasiz: { maliyet: -5, satir: 0, maliyetsizSatir: 0 } } }).faturasizMaliyet).toBeNull();
  });
  it('iki sayaç da 0 ise not yok; yalnız alış iadesi de not üretir', () => {
    expect(kur().iadeNotu).toBeNull();
    expect(kur({}, ozet([satis(1000), { yon: 'giden', iade: true, tarih: '2026-08-07', matrah: 10 }])).iadeNotu)
      .toEqual({ satisIadesi: 0, alisIadesi: 1 });
  });
});

describe('gider kırılımı (EK3)', () => {
  it('tür 3 hizmet, 5 masraf, başka diğer; sunucunun sırası ve Tutar’ı korunur', () => {
    const d = kur({ gider: { kirilim: [
      { tur: null, kod: 'kodsuz', tutar: tutar(1) }, { tur: 3, kod: 'ORN-1', tutar: tutar(2) },
      { tur: 4, kod: 'ORN-2', tutar: tutar(3) }, { tur: 5, kod: 'ORN-1', tutar: tutar(0, 0, 1) },
    ] } });
    expect(d.giderKirilimi).toEqual([
      { etiket: 'diger', kod: 'kodsuz', tutar: tutar(1) }, { etiket: 'hizmet', kod: 'ORN-1', tutar: tutar(2) },
      { etiket: 'diger', kod: 'ORN-2', tutar: tutar(3) }, { etiket: 'masraf', kod: 'ORN-1', tutar: tutar(0, 0, 1) },
    ]);
    expect(d.giderKirilimiDurumu).toBeNull();
  });
});

describe('aylık birleşim (EK4)', () => {
  const o = ozet([satis(1000), satis(400, '2026-03-05')], [giderFisi(50), giderFisi(20, '2026-03-01')]);
  const d = kur({ aylikGider: { 3: tutar(5000), 8: tutar(100, 1, 1), 9: tutar(0, 0, 1) } }, o);
  it('gider = fiş + Mikro, ay eşleşmesi; gelir aynen', () => {
    expect(d.aylik.map(a => a.ay)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    expect(d.aylik[2]).toEqual({ ay: 3, gelir: tutar(400), gider: tutar(5020, 2) });
    expect(d.aylik[7].gider).toEqual(tutar(150, 2, 1));
    expect(ekranTutari(d.aylik[8].gider)).toBeNaN();
    expect(d.aylik[0].gider).toEqual(bos());
  });
  it('tavan BİRLEŞİK diziyle büyür', () => {
    expect(grafikTavani(o.aylik)).toBe(1000);
    expect(grafikTavani(d.aylik)).toBe(5020);
  });
  it('veri yokken 12 ayın gideri bilinmiyor; fiş gideri tek başına çubuk olmaz', () => {
    for (const a of donemKari(o, { tur: 'hata' }).aylik) expect(a.gider).toEqual({ toplam: 0, bilinen: 0, bilinmeyen: 1 });
  });
});

describe('gerçek çekirdek çıktısıyla', () => {
  it('donemMaliyeti + mikroGideri → Brüt ve Net', () => {
    const satir = (p: Record<string, unknown>) => ({ sth_stok_kod: 'ORN-STOK-1', sth_miktar: 10, sth_normal_iade: 0, sth_cins: 0, ...p });
    const hareketler = [
      satir({ sth_Guid: 'a', sth_evraktip: 3, sth_tip: 0, sth_tarih: '2026-08-01', sth_tutar: 500, sth_evrakno_sira: 1 }),
      satir({ sth_Guid: 'b', sth_evraktip: 4, sth_tip: 1, sth_tarih: '2026-08-05', sth_tutar: 1000, sth_evrakno_sira: 2 }),
    ];
    const cariHareketler = [{ cha_evrak_tip: 0, cha_cinsi: 8, cha_tip: 1, cha_tarihi: '2026-08-06', cha_aratoplam: 100, cha_ft_iskonto1: 0, cha_meblag: 120, cha_kasa_hizmet: 5, cha_kasa_hizkod: 'ORN-1' }];
    const d = donemKari(ozet(), {
      tur: 'veri',
      yanit: { success: true, maliyet: donemMaliyeti({ hareketler, donem: DONEM }), gider: mikroGideri({ hareketler, cariHareketler, donem: DONEM }), ayna: { stokHareketSayisi: 2, cariHareketSayisi: 1 } },
    });
    expect([d.maliyet, d.brut, d.gider, d.net]).toEqual([500, 500, 100, 400]);
    expect(d.giderKirilimi.map(k => [k.etiket, k.kod])).toEqual([['masraf', 'ORN-1']]);
  });
});
