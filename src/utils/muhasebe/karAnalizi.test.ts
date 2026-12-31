/**
 * karAnalizi.test.ts — ay ay kâr, başabaş noktası ve gelir tahmini (şartname menü grup 3, MG2–MG4; 31.12.2026).
 * Sunucu yanıtı gerçek saf çekirdekten (`donemMaliyeti`, `mikroGideri`) üretilir. Veri uydurmadır.
 */
import { describe, expect, it } from 'vitest';
import { aylikKarlar, basabasNoktasi, gelirTahmini, ortalamaSatisFaturasi } from './karAnalizi';
import { donemKari, type KarZararYaniti, type SunucuDurumu } from './donemKari';
import { gelirGiderOzeti, MIKRO_SATIS_HESABI, type GgFis, type GgMikroFatura } from './gelirGider';
import { donemMaliyeti, mikroGideri } from '../../server/rapor/donemKarZarar';

type Satir = Record<string, unknown>;
const SIMDI = new Date(2026, 3, 10); // 10 Nisan 2026
let no = 0;
const hareket = (tip: number, evrak: number) => (gun: string, miktar: number, tutar: number): Satir => ({
  sth_Guid: `g-${++no}`, sth_stok_kod: 'ORN-STOK-1', sth_tarih: `${gun}T00:00:00`, sth_tip: tip, sth_evraktip: evrak,
  sth_normal_iade: 0, sth_miktar: miktar, sth_tutar: tutar,
});
const alis = hareket(0, 3), satis = hareket(1, 4);
const masraf = (gun: string, tutar: unknown): Satir => ({
  cha_tarihi: `${gun}T00:00:00`, cha_evrak_tip: 0, cha_cinsi: 8, cha_tip: 1, cha_cari_cins: 0, cha_kasa_hizmet: 5,
  cha_kasa_hizkod: 'ORN-KOD-1', cha_aratoplam: tutar, cha_ft_iskonto1: 0, cha_meblag: tutar,
});
const giden = (tarih: string, matrah: unknown, ek: Partial<GgMikroFatura> = {}): GgMikroFatura => ({ yon: 'giden', tarih, matrah, ...ek });
const iade = (tarih: string, matrah: unknown): GgMikroFatura => ({ yon: 'gelen', tarih, matrah, iade: true });
const gelirFisi = (date: string, alacak: unknown): GgFis => ({ date, alacakHesap: '649', alacak });
const giderFisi = (date: string, borc: unknown): GgFis => ({ date, debitHesap: '770', borc });

const HAREKETLER = [
  alis('2026-01-02', 100, 1000), satis('2026-01-10', 10, 300), satis('2026-02-10', 20, 500), satis('2026-03-10', 30, 900),
];
const CARI = [masraf('2026-01-15', 50), masraf('2026-02-15', 700), masraf('2026-03-15', 100)];
const FATURALAR = [giden('2026-01-10', 300), giden('2026-02-10', 500), giden('2026-03-10', 900)];
const FISLER = [gelirFisi('2026-02-20', 40), giderFisi('2026-03-20', 25)];

function yanit(ay: number, hareketler: readonly Satir[] = HAREKETLER, cari: readonly Satir[] = CARI): KarZararYaniti {
  const donem = { yil: 2026, ay };
  return {
    success: true,
    maliyet: donemMaliyeti({ hareketler, donem }),
    gider: mikroGideri({ hareketler, cariHareketler: cari, donem }),
    ayna: { stokHareketSayisi: hareketler.length, cariHareketSayisi: cari.length },
  };
}
const veri = (y: KarZararYaniti): SunucuDurumu => ({ tur: 'veri', yanit: y });

describe('aylikKarlar (MG2)', () => {
  it('DEĞİŞMEZ: her ayın satırı o ay seçiliyken beş kartla birebir aynıdır (seçili aydan bağımsız)', () => {
    for (const secili of [1, 3]) {
      const { aylar } = aylikKarlar(FISLER, FATURALAR, veri(yanit(secili)), 2026, SIMDI);
      expect(aylar.map(a => a.ay)).toEqual([1, 2, 3, 4]);
      for (const satir of aylar) {
        const kart = donemKari(gelirGiderOzeti(FISLER, FATURALAR, { yil: 2026, ay: satir.ay }), veri(yanit(satir.ay)));
        expect([satir.gelir, satir.maliyet, satir.brut, satir.gider, satir.net], `ay ${satir.ay}`)
          .toStrictEqual([kart.gelir, kart.maliyet, kart.brut, kart.gider, kart.net]);
      }
    }
  });

  it('marj ve netMarj bir hanedir; gelir 0 olan ayda NaN; toplam sütun toplamıdır ve marjı toplamdan hesaplanır', () => {
    const { aylar, toplam } = aylikKarlar(FISLER, FATURALAR, veri(yanit(3)), 2026, SIMDI);
    expect(aylar[0]).toEqual({ ay: 1, gelir: 300, maliyet: 100, brut: 200, gider: 50, net: 150, marj: 66.7, netMarj: 50, kismi: false });
    expect(aylar[1]).toMatchObject({ gelir: 540, maliyet: 200, brut: 340, gider: 700, net: -360, netMarj: -66.7 });
    expect(aylar[3]).toMatchObject({ gelir: 0, brut: 0, marj: NaN, netMarj: NaN });
    expect(toplam).toEqual({ gelir: 1740, maliyet: 600, brut: 1140, gider: 875, net: 265, marj: 65.5, netMarj: 15.2, kismi: false });
  });

  it('ay sayısı: içinde bulunulan yılda bu aya kadar, geçmiş yılda 12, gelecek yılda ve 2000 öncesinde boş', () => {
    const say = (yil: number) => aylikKarlar([], [], { tur: 'yukleniyor' }, yil, SIMDI).aylar.length;
    expect([say(2026), say(2025), say(2000), say(2027), say(1999)]).toEqual([4, 12, 12, 0, 0]);
  });

  it('bir ayın maliyeti eksikken yalnız o ay ve toplam «—» olur; o ay ve toplam `kismi`', () => {
    // Mart satışı alışlardan büyük: maliyetsiz satır.
    const hareketler = [alis('2026-01-02', 30, 300), satis('2026-01-10', 10, 300), satis('2026-02-10', 20, 500), satis('2026-03-10', 30, 900)];
    const { aylar, toplam } = aylikKarlar([], FATURALAR, veri(yanit(1, hareketler)), 2026, SIMDI);
    expect(aylar.map(a => Number.isNaN(a.brut))).toEqual([false, false, true, false]);
    expect(aylar.map(a => Number.isNaN(a.net))).toEqual([false, false, true, false]);
    expect(aylar.map(a => a.kismi)).toEqual([false, false, true, false]);
    expect(toplam).toMatchObject({ gelir: 1700, gider: 850, brut: NaN, net: NaN, marj: NaN, netMarj: NaN, kismi: true });
  });

  it('gelirde ya da giderde tutarı bilinmeyen kayıt varsa `kismi`; yüklenirken, hatada ve çağrılmadığında ASLA', () => {
    const faturalar = [...FATURALAR, giden('2026-01-11', null)];
    const fisler = [giderFisi('2026-02-11', null)];
    const bilinmeyenMasraf = [...CARI, { ...masraf('2026-03-16', 1), cha_aratoplam: null }];
    const dolu = aylikKarlar(fisler, faturalar, veri(yanit(1, HAREKETLER, bilinmeyenMasraf)), 2026, SIMDI);
    expect(dolu.aylar.map(a => a.kismi)).toEqual([true, true, true, false]);
    for (const sunucu of [{ tur: 'yukleniyor' }, { tur: 'hata' }, { tur: 'yok', sebep: 'aralik' }] as SunucuDurumu[]) {
      const r = aylikKarlar(fisler, faturalar, sunucu, 2026, SIMDI);
      expect(r.aylar.map(a => a.kismi), sunucu.tur).toEqual([false, false, false, false]);
      expect(r.toplam.kismi).toBe(false);
      expect(r.aylar[0]).toMatchObject({ gelir: 300, maliyet: NaN, brut: NaN, gider: NaN, net: NaN, marj: NaN, netMarj: NaN });
      expect(r.toplam).toMatchObject({ gelir: 1700, maliyet: NaN, net: NaN });
    }
  });

  it('yanıtın dizisinde olmayan ay hata sayılır (0 basılmaz); yanıt nesnesi değiştirilmez', () => {
    const tam = yanit(1);
    const eksik: KarZararYaniti = { ...tam, maliyet: { ...tam.maliyet, aylik: tam.maliyet.aylik.filter(a => a.ay !== 2) } };
    const giderEksik: KarZararYaniti = { ...tam, gider: { ...tam.gider, aylik: tam.gider.aylik.filter(a => a.ay !== 3) } };
    const kopya = structuredClone(tam);
    expect(aylikKarlar([], FATURALAR, veri(eksik), 2026, SIMDI).aylar[1]).toMatchObject({ gelir: 500, maliyet: NaN, gider: NaN });
    expect(aylikKarlar([], FATURALAR, veri(giderEksik), 2026, SIMDI).aylar[2]).toMatchObject({ gelir: 900, maliyet: NaN, net: NaN });
    aylikKarlar(FISLER, FATURALAR, veri(tam), 2026, SIMDI);
    expect(tam).toStrictEqual(kopya);
  });
});

describe('ortalamaSatisFaturasi (MG3)', () => {
  const ozet = (fisler: GgFis[], faturalar: GgMikroFatura[]) => gelirGiderOzeti(fisler, faturalar, { yil: 2026, ay: 3 });

  it('Mikro satış neti (iade düşülmüş) ÷ satış faturası adedi; fiş geliri girmez', () => {
    const o = ozet([gelirFisi('2026-03-01', 5000)], [giden('2026-03-02', 300), giden('2026-03-03', 500), iade('2026-03-04', 200)]);
    expect(o.gelirKirilimi[MIKRO_SATIS_HESABI].toplam).toBe(600);
    expect(ortalamaSatisFaturasi(o)).toBe(300);
  });

  it('anahtar yoksa (boş dönem; satışı iadesiyle kapanan dönem), bilinmeyen varsa ya da adet 0 ise NaN', () => {
    expect(ortalamaSatisFaturasi(ozet([], []))).toBeNaN();
    expect(ortalamaSatisFaturasi(ozet([], [giden('2026-03-02', 300), iade('2026-03-04', 300)]))).toBeNaN();
    expect(ortalamaSatisFaturasi(ozet([], [giden('2026-03-02', 300), giden('2026-03-03', null)]))).toBeNaN();
    expect(ortalamaSatisFaturasi(ozet([], [iade('2026-03-04', 300)]))).toBeNaN();
  });
});

describe('basabasNoktasi (MG3)', () => {
  const kar = (gelir: number, brut: number, gider: number, net = brut - gider) => ({ gelir, brut, gider, net });

  it('veri: ciro = gider ÷ brüt marj, güvenlik marjı ve yaklaşık fatura adedi', () => {
    expect(basabasNoktasi(kar(1000, 400, 100), 60)).toEqual({ tur: 'veri', marj: 40, gider: 100, ciro: 250, guvenlik: 75, adet: 5 });
    expect(basabasNoktasi(kar(1000, 300, 100), NaN)).toEqual({ tur: 'veri', marj: 30, gider: 100, ciro: 333.33, guvenlik: 66.7, adet: null });
    expect(basabasNoktasi(kar(1000, 400, 500), -5)).toMatchObject({ tur: 'veri', ciro: 1250, guvenlik: -25, adet: null });
  });

  it('bilinmiyor (gelir, brüt, gider ya da NET bilinmiyor; gelir ≤ 0), marjYok (brüt ≤ 0), giderYok (gider ≤ 0)', () => {
    for (const k of [kar(NaN, 4, 1, 3), kar(10, NaN, 1, 3), kar(10, 4, NaN, 3), kar(10, 4, 1, NaN), kar(0, 4, 1), kar(-10, 4, 1)]) {
      expect(basabasNoktasi(k, 5), JSON.stringify(k)).toEqual({ tur: 'bilinmiyor' });
    }
    expect([basabasNoktasi(kar(10, 0, 1), 5), basabasNoktasi(kar(10, -2, 1), 5)]).toEqual([{ tur: 'marjYok' }, { tur: 'marjYok' }]);
    expect([basabasNoktasi(kar(10, 4, 0), 5), basabasNoktasi(kar(10, 4, -1), 5)]).toEqual([{ tur: 'giderYok' }, { tur: 'giderYok' }]);
  });

  it('DEĞİŞMEZ: yuvarlama payı dışında `guvenlik ≥ 0` ile `net ≥ 0` aynıdır', () => {
    for (const gelir of [1, 99.99, 1000, 123456.78]) {
      for (const oran of [0.01, 0.37, 0.9, 1]) {
        for (const giderOrani of [0.2, 0.99, 1, 1.01, 3]) {
          const brut = Math.round(gelir * oran * 100) / 100;
          const gider = Math.round(brut * giderOrani * 100) / 100;
          if (!(brut > 0) || !(gider > 0)) continue;
          const b = basabasNoktasi(kar(gelir, brut, gider, Math.round((brut - gider) * 100) / 100), NaN);
          if (b.tur !== 'veri' || Math.abs(b.guvenlik) <= 0.1) continue;
          expect(b.guvenlik > 0, `${gelir}/${brut}/${gider}`).toBe(brut - gider >= 0);
        }
      }
    }
  });

  it('bir masrafın tutarı bilinmiyorsa gider kısmidir ve başabaş HESAPLANMAZ', () => {
    const cari = [...CARI, { ...masraf('2026-03-16', 1), cha_aratoplam: null }];
    const k = donemKari(gelirGiderOzeti([], FATURALAR, { yil: 2026, ay: 3 }), veri(yanit(3, HAREKETLER, cari)));
    expect([k.gider, k.net]).toEqual([100, NaN]);
    expect(basabasNoktasi(k, 900)).toEqual({ tur: 'bilinmiyor' });
  });

  it('satış = iade, fiş geliri ve gideri olan dönem: `veri`, adet null; boş dönem: `bilinmiyor`', () => {
    const donem = { yil: 2026, ay: 3 };
    const ozet = gelirGiderOzeti(
      [gelirFisi('2026-03-01', 1000), giderFisi('2026-03-02', 100)], [giden('2026-03-02', 300), iade('2026-03-04', 300)], donem,
    );
    // Stok tarafı: satış ve aynı birimle geri giren iade.
    const hareketler = [alis('2026-01-02', 100, 1000), satis('2026-03-10', 30, 900), { ...hareket(0, 3)('2026-03-11', 30, 900), sth_normal_iade: 1 }];
    const k = donemKari(ozet, veri(yanit(3, hareketler, [masraf('2026-03-15', 50)])));
    expect(basabasNoktasi(k, ortalamaSatisFaturasi(ozet))).toMatchObject({ tur: 'veri', gider: 150, adet: null });
    const bos = donemKari(gelirGiderOzeti([], [], donem), veri(yanit(3, HAREKETLER, CARI)));
    expect(basabasNoktasi({ ...bos, gelir: 0 }, NaN)).toEqual({ tur: 'bilinmiyor' });
  });
});

describe('gelirTahmini (MG4)', () => {
  const ayToplamlari = (t: ReturnType<typeof gelirTahmini>) => t.gecmis.map(a => [a.anahtar, a.toplam, a.bilinen, a.bilinmeyen]);

  it('pencere son altı TAM aydır: yarım ay girmez, yıl sınırı aşılır; ilk tahmin içinde bulunulan aydır', () => {
    const t = gelirTahmini([], [
      giden('2025-09-20', 9999), giden('2025-10-05', 100), giden('2025-12-31', 200), giden('2026-03-31', 300), giden('2026-04-02', 9999),
    ], SIMDI);
    expect(ayToplamlari(t)).toEqual([
      ['2025-10', 100, 1, 0], ['2025-11', 0, 0, 0], ['2025-12', 200, 1, 0], ['2026-01', 0, 0, 0], ['2026-02', 0, 0, 0], ['2026-03', 300, 1, 0],
    ]);
    expect(t.tahmin.map(n => n.anahtar)).toEqual(['2026-04', '2026-05', '2026-06']);
  });

  it('iade gelirden düşer; eksi ay korunur; fiş geliri girer', () => {
    const t = gelirTahmini([gelirFisi('2026-02-03', 40)], [giden('2026-02-10', 100), iade('2026-02-11', 30), iade('2026-03-11', 70)], SIMDI);
    expect(ayToplamlari(t).slice(4)).toEqual([['2026-02', 110, 1, 0], ['2026-03', -70, 1, 0]]);
  });

  it('tutarı bilinmeyen kayıt sayaçta kalır; tarihsiz kayıt bir kez sayılır (altı kez değil)', () => {
    const t = gelirTahmini(
      [giderFisi('', 5)], [giden('2026-03-10', 100), giden('2026-03-11', null), giden('2026-03-12', null), giden('2026-01-05', null), giden('', 7)], SIMDI,
    );
    expect([t.bilinen, t.bilinmeyen, t.tarihsiz]).toEqual([1, 3, 2]);
    expect(ayToplamlari(t)[3]).toEqual(['2026-01', 0, 0, 1]);
  });

  it('pencerede kayıt yoksa bütün sayaçlar 0', () => {
    const t = gelirTahmini([], [], SIMDI);
    expect([t.bilinen, t.bilinmeyen, t.tarihsiz, t.wma]).toEqual([0, 0, 0, 0]);
  });
});
