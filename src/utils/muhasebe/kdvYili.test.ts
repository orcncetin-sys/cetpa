/**
 * kdvYili.test.ts — «KDV» sekmesinin hesap yarısı (şartname menü grup 4): otomatik sipariş fişi iki kez sayılmaz (KG2),
 * pencerenin fatura satırları (KG3), satış özetinin efektif oranı (KG4), ay ay KDV (KG5).
 * `kdvAnalizi`nin Q / alış iadesi / bilinmeyen iddiaları burada `kdvYili` üstünde de karşılanır. Bütün değerler uydurmadır.
 */
import { describe, it, expect } from 'vitest';
import { kurusaYuvarla, ekranTutari, toplaBilinen } from '../para';
import { kdvDonemi, kdvYili, efektifKdvOrani } from './kdvBeyan';
import { kdvMutabakat } from './butceVaryans';
import { faturasizDisiBirlestir, faturasizDisiBos, faturasizDisiSay } from './faturasizDisi';

const SIFIR = { toplam: 0, bilinen: 0, bilinmeyen: 0 };
const fat = (id: string, tarih: string, kdv: unknown, ek: Record<string, unknown> = {}) =>
  ({ id, tarih, yon: 'giden', tutar: 1200, matrah: 1000, kdv, oran: 20, oranKarma: false, ...ek });
// Uygulamanın faturalı siparişte yazdığı iki fiş (App.tsx) ve elle girilen fişler.
const F600 = { id: 'S600', date: '2026-03-05', fiş: 'SIP-SHP-ORNEK001', alacakHesap: '600 - Yurt İçi Satışlar', borc: 5000, alacak: 5000, kdvOran: 20 };
const F391 = { id: 'S391', date: '2026-03-05', fiş: 'SIP-SHP-ORNEK001-KDV', alacakHesap: '391 - Hesaplanan KDV', borc: 1000, alacak: 1000 };
const ELLE = { id: 'E391', date: '2026-03-06', fiş: 'SIP-0001', alacakHesap: '391 - Hesaplanan KDV', borc: 70, alacak: 70 };
const E191 = { id: 'E191', date: '2026-03-07', fiş: 'MHS-1', debitHesap: '191 - İndirilecek KDV', borc: 30, alacak: 30 };
const SATIS = fat('m1', '2026-03-10', 200);

describe('KG2 — sipariş fişi ile Mikro satış faturası aynı satışı iki kez saymaz', () => {
  it('resmî satış faturası varken fiş hesaplanan KDV’ye, listeye ve kırılıma girmez; elle «SIP-0001» ve 191 fişi girer', () => {
    const d = kdvDonemi([F600, F391, ELLE, E191], [SATIS], 2026, 3);
    expect(d.hesaplanan).toEqual({ toplam: 270, bilinen: 2, bilinmeyen: 0 });
    expect(d.hesaplananListesi.map(r => r.kayit.id)).toEqual(['E391']);
    expect(d.indirilecek.toplam).toBe(30);
    expect(d.indirilecekListesi).toHaveLength(1);
    expect(d.oranKirilimi['20']).toMatchObject({ matrah: { toplam: 1000 }, kdv: { toplam: 200 }, adet: 1 });
    // Yalnız 391 fişi sayılır: 600 fişi aynı satıştır.
    expect(d.siparisFisiDisi).toEqual({ adet: 1, kdv: { toplam: 1000, bilinen: 1, bilinmeyen: 0 } });
  });
  it.each([
    ['liste boş', []],
    ['yalnız alış', [fat('a', '2026-03-01', 50, { yon: 'gelen' })]],
    ['yalnız seri Q', [fat('q', '2026-03-01', 50, { faturasiz: true })]],
    ['yalnız alış iadesi', [fat('i', '2026-03-01', 50, { iade: true })]],
  ])('%s → fiş bugünkü gibi sayılır (satış KDV’sinin tek kaynağı)', (_ad, faturalar) => {
    const d = kdvDonemi([F600, F391], faturalar, 2026, 3);
    expect(d.hesaplananListesi.map(r => r.kayit.id)).toEqual(['S391']);
    expect(d.oranKirilimi['20']?.matrah.toplam).toBeGreaterThanOrEqual(5000);
    expect(d.siparisFisiDisi).toEqual({ adet: 0, kdv: SIFIR });
  });
  it('fiş ile faturası ayrı aylarda: liste bütününe bakılır', () => {
    const d = kdvDonemi([F600, F391], [fat('m', '2026-04-02', 1000)], 2026, 3);
    expect(d.hesaplanan).toEqual(SIFIR);
    expect(d.siparisFisiDisi.adet).toBe(1);
    expect(kdvDonemi([F600, F391], [fat('m', '2026-04-02', 1000)], 2026, 4).siparisFisiDisi.adet).toBe(0);
  });
  it('tarihsiz sipariş fişi `tarihsiz` sayacına girmez; fatura yokken girer', () => {
    const tarihsiz = [{ ...F600, date: '' }, { ...F391, date: '' }];
    expect(kdvDonemi(tarihsiz, [SATIS], 2026, 3).tarihsiz).toBe(0);
    expect(kdvDonemi(tarihsiz, [], 2026, 3).tarihsiz).toBe(2);
  });
  it('dışlanan fişin KDV’si bilinmiyorsa sayaçta görünür', () => {
    const d = kdvDonemi([{ ...F391, alacak: undefined }], [SATIS], 2026, 3);
    expect(d.siparisFisiDisi).toEqual({ adet: 1, kdv: { toplam: 0, bilinen: 0, bilinmeyen: 1 } });
    expect(d.hesaplanan.bilinmeyen).toBe(0);
  });
});

describe('KG3 — dönemin faturaları (pencere satırları)', () => {
  const faturalar = [SATIS, fat('iade', '2026-03-11', 40, { iade: true }), fat('bos', '2026-03-12', null), fat('al', '2026-03-13', 90, { yon: 'gelen' }),
    fat('q', '2026-03-14', 10, { faturasiz: true }), fat('nisan', '2026-04-01', 5)];
  const d = kdvDonemi([F391, ELLE, E191], faturalar, 2026, 3);
  it('hesaplanan / indirilecek faturaları; fiş listelerine fatura karışmaz', () => {
    expect(d.hesaplananFaturalari.map(f => f.id)).toEqual(['m1', 'iade', 'bos']);
    expect(d.indirilecekFaturalari.map(f => f.id)).toEqual(['al']);
    expect(d.hesaplananListesi.map(r => r.kayit.id)).toEqual(['E391']);
    expect(d.indirilecekListesi.map(r => r.kayit.id)).toEqual(['E191']);
  });
  it('bilinen satırların toplamı = kartın toplamı', () => {
    const satirlar = [...d.hesaplananListesi.map(r => r.tutar), ...d.hesaplananFaturalari.map(f => f.kdv)];
    expect(toplaBilinen(satirlar, x => x).toplam).toBe(d.hesaplanan.toplam);
    expect(d.hesaplanan.bilinmeyen).toBe(1);
  });
});

describe('KG4 — efektifKdvOrani: faturaların KDV’si ÷ faturaların matrahı', () => {
  const oran = (faturalar: ReturnType<typeof fat>[], siparisler: { totalPrice: number; createdAt: string }[] = []) =>
    efektifKdvOrani(kdvMutabakat(faturalar, siparisler, '2026-03'));
  it('bir hane; faturasız sipariş ve seri Q paydaya girmez (ciro / matrah kartı DEĞİL, bantlar)', () => {
    expect(oran([fat('a', '2026-03-01', 200), fat('b', '2026-03-02', 100.4)], [{ totalPrice: 9999, createdAt: '2026-03-03' }])).toBe(15);
    expect(oran([fat('a', '2026-03-01', 123.45), fat('q', '2026-03-02', 500, { faturasiz: true })])).toBe(12.3);
  });
  it('matrah ≤ 0 → null; matrah ya da KDV bilinmiyor → null', () => {
    expect(oran([])).toBeNull();
    expect(oran([fat('a', '2026-03-01', -20, { matrah: -100 })])).toBeNull();
    expect(oran([fat('a', '2026-03-01', 200), fat('b', '2026-03-02', null)])).toBeNull();
    expect(oran([fat('a', '2026-03-01', 200), fat('b', '2026-03-02', 10, { matrah: undefined })])).toBeNull();
  });
});

describe('KG5 — kdvYili: on iki kez kdvDonemi', () => {
  const Q = fat('q', '2026-05-06', 916.7, { tutar: 5500.2, matrah: 4583.5, faturasiz: true });
  const yevmiye = [F600, F391, ELLE, E191, { ...F600, id: 'g', date: '2026-07-01', fiş: 'MHS-2' }];
  const faturalar = [
    fat('oca', '2026-01-10', 2000), fat('oca10', '2026-01-20', 500, { oran: 10 }), fat('ocaAl', '2026-01-05', 800, { yon: 'gelen' }),
    fat('subQ', '2026-05-07', null, { tutar: null, faturasiz: true }), Q,
    fat('haz', '2026-06-01', null, { yon: 'gelen' }),
    fat('karma', '2026-08-01', 300, { oranKarma: true, oran: null }), fat('bilinmez', '2026-08-02', 100, { oran: null }),
    fat('iade', '2026-09-01', 75, { iade: true }),
    fat('eski', '2025-12-31', 9999), fat('tarihsiz', '', 1234),
  ];
  const y = kdvYili(yevmiye, faturalar, 2026);

  it('on iki ayın her biri o ayın kdvDonemi sonucudur', () => {
    expect(y.aylar.map(a => a.ay)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    for (const a of y.aylar) {
      const d = kdvDonemi(yevmiye, faturalar, 2026, a.ay);
      expect([a.hesaplanan, a.indirilecek, a.net]).toEqual([d.hesaplanan, d.indirilecek, d.odenecek]);
    }
    expect(y.aylar[0]).toMatchObject({ net: 1700, bos: false });
  });
  it('`bos`: hiç kayıt yok; yalnız Q’lu, yalnız sipariş fişli, yalnız 6xx fişli ay boş DEĞİL', () => {
    expect(y.aylar.filter(a => !a.bos).map(a => a.ay)).toEqual([1, 3, 5, 6, 7, 8, 9]);
    expect(y.aylar[3]).toEqual({ ay: 4, hesaplanan: SIFIR, indirilecek: SIFIR, net: 0, bos: true });
    expect(y.bos).toBe(false);
    const yalnizQ = kdvYili([], [Q], 2026);
    expect([yalnizQ.bos, yalnizQ.aylar[4].bos]).toEqual([false, false]);
    const yalnizFis = kdvYili([F391], [fat('m', '2027-01-01', 5)], 2026);
    expect([yalnizFis.bos, yalnizFis.aylar[2].bos, yalnizFis.toplamHesaplanan.toplam]).toEqual([false, false, 0]);
  });
  it('bilinmeyen: satır ve yıl neti «—» (NaN), toplam kısmi + sayaç', () => {
    expect(y.aylar[5].indirilecek).toEqual({ toplam: 0, bilinen: 0, bilinmeyen: 1 });
    expect(ekranTutari(y.aylar[5].indirilecek)).toBeNaN();
    expect(y.aylar[5].net).toBeNaN();
    expect(y.toplamIndirilecek).toEqual({ toplam: 830, bilinen: 2, bilinmeyen: 1 });
    expect(y.toplamNet).toBeNaN();
  });
  it('yıl toplamı ve neti; başka yıl ve tarihsiz kayıt hiçbir aya girmez', () => {
    const bilinenler = faturalar.filter(f => f.id !== 'haz');
    const t = kdvYili(yevmiye, bilinenler, 2026);
    expect(t.toplamHesaplanan.toplam).toBe(2000 + 500 + 300 + 100 + 75 + 70);
    expect(t.toplamNet).toBe(t.toplamHesaplanan.toplam - 830);
    expect(kdvYili(yevmiye, faturalar, 2025).toplamHesaplanan).toEqual({ toplam: 9999, bilinen: 1, bilinmeyen: 0 });
  });
  it('oran dağılımı = aylık kırılımların KDV’si; toplamı 0 ve bilinmeyeni 0 olan kova girmez', () => {
    expect(Object.keys(y.oranDagilimi).sort()).toEqual(['10', '20', 'bilinmiyor', 'karma']);
    expect(y.oranDagilimi['10']).toEqual({ toplam: 500, bilinen: 1, bilinmeyen: 0 });
    expect(y.oranDagilimi['karma']?.toplam).toBe(300);
    expect(y.oranDagilimi['bilinmiyor']?.toplam).toBe(100);
    expect(kdvYili([], [fat('z', '2026-01-01', 0, { oran: 0 })], 2026).oranDagilimi).toEqual({});
    expect(kdvYili([], [fat('z', '2026-01-01', null, { oran: 0 })], 2026).oranDagilimi['0']?.bilinmeyen).toBe(1);
  });
  it('Q ve sipariş fişi sayaçları ayların birleşimi', () => {
    expect(y.faturasizDisi.adet).toBe(2);
    expect(y.faturasizDisi.tutar).toEqual({ toplam: 5500.2, bilinen: 1, bilinmeyen: 1 });
    expect(y.faturasizDisi.tutarsiz).toBe(1);
    expect(y.siparisFisiDisi).toEqual({ adet: 1, kdv: { toplam: 1000, bilinen: 1, bilinmeyen: 0 } });
    const iki = kdvYili([F391, { ...F391, date: '2026-04-01', alacak: 5 }], [SATIS], 2026);
    expect(iki.siparisFisiDisi).toEqual({ adet: 2, kdv: { toplam: 1005, bilinen: 2, bilinmeyen: 0 } });
  });
  it('seri Q (eski kdvAnalizi iddiası): aylara ve oran dağılımına girmez, o yılda sayılır, başka yılda sayılmaz', () => {
    const q = [fat('f0', '2026-06-15', 16666.67), fat('q1', '2026-06-06', 916.7, { tutar: 5500.2, faturasiz: true })];
    const t = kdvYili([], q, 2026);
    expect(kurusaYuvarla(t.toplamHesaplanan.toplam)).toBe(16666.67);
    expect(kurusaYuvarla(t.aylar[5].hesaplanan.toplam)).toBe(16666.67);
    expect(kurusaYuvarla(t.oranDagilimi['20'].toplam)).toBe(16666.67);
    expect([t.faturasizDisi.adet, t.faturasizDisi.tutar.toplam, t.faturasizDisi.kdv.toplam]).toEqual([1, 5500.2, 916.7]);
    expect(kdvYili([], q, 2025).faturasizDisi).toEqual(faturasizDisiBos());
  });
  it('alış iadesi (eski kdvAnalizi iddiası): iadenin KDV’si hesaplanan tarafta ve oran dağılımında', () => {
    const t = kdvYili([], [fat('s', '2026-06-15', 2000), fat('i', '2026-06-16', 1000, { iade: true })], 2026);
    expect([t.toplamHesaplanan.toplam, t.toplamNet, t.oranDagilimi['20']?.toplam]).toEqual([3000, 3000, 3000]);
  });
  it('aynı ayda bilinen ve bilinmeyen KDV: tutar kısmi toplam, ayın ve yılın neti bilinmiyor', () => {
    const t = kdvYili([], [fat('a', '2026-03-01', 200), fat('b', '2026-03-02', null)], 2026);
    expect(t.aylar[2].hesaplanan).toEqual({ toplam: 200, bilinen: 1, bilinmeyen: 1 });
    expect([t.aylar[2].net, t.toplamNet]).toEqual([NaN, NaN]);
  });
  it('eksi KDV’li kayıt ayın netine eksi girer', () => {
    const t = kdvYili([], [fat('a', '2026-03-01', 100), fat('b', '2026-03-02', -300)], 2026);
    expect([t.aylar[2].net, t.toplamNet]).toEqual([-200, -200]);
  });
  it('boş liste → 12 boş ay, toplam 0, dağılım boş, yıl boş', () => {
    const b = kdvYili([], [], 2026);
    expect(b.aylar).toHaveLength(12);
    expect(b.aylar.every(a => a.bos && a.net === 0)).toBe(true);
    expect([b.toplamHesaplanan, b.toplamIndirilecek, b.toplamNet, b.oranDagilimi, b.bos]).toEqual([SIFIR, SIFIR, 0, {}, true]);
    expect(b.faturasizDisi).toEqual(faturasizDisiBos());
    expect(b.siparisFisiDisi).toEqual({ adet: 0, kdv: SIFIR });
  });
  it('faturasizDisiBirlestir: adet, tutar, KDV ve tutarsız toplanır; boş → sıfır', () => {
    const a = faturasizDisiSay([{ tutar: 10, kdv: 2 }]), b = faturasizDisiSay([{ tutar: null, kdv: null }]);
    expect(faturasizDisiBirlestir(a, b)).toEqual(faturasizDisiSay([{ tutar: 10, kdv: 2 }, { tutar: null, kdv: null }]));
    expect(faturasizDisiBirlestir()).toEqual(faturasizDisiBos());
  });
});
