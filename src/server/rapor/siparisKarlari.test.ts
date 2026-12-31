// @vitest-environment node
/**
 * siparisKarlari.test.ts: siparişte maliyete göre kâr (şartname «siparis-kar» SK1, SK2, § 3 «Çekirdek» ve «Fatura»).
 * Test verisi uydurmadır.
 */
import { describe, expect, it } from 'vitest';
import { donemMaliyeti, satisSatirMaliyetleri } from './donemKarZarar';
import { siparisKarlari, type SiparisFaturaKari } from './siparisKarlari';

type Satir = Record<string, unknown>;
let no = 0;
const satir = (tip: number, evrak: number, iade: number) => (gun: string, miktar: unknown, tutar: unknown, ek: Satir = {}): Satir => ({
  sth_Guid: `g-${String(++no).padStart(4, '0')}`, sth_stok_kod: 'ORN-STOK-1', sth_tarih: gun ? `${gun}T00:00:00` : '',
  sth_tip: tip, sth_evraktip: evrak, sth_normal_iade: iade, sth_miktar: miktar, sth_tutar: tutar, ...ek,
});
const alis = satir(0, 3, 0);
const satis = satir(1, 4, 0);
const alisIadesi = satir(1, 4, 1);
const irsaliye = satir(1, 1, 0);
const f = (sira: unknown, ek: Satir = {}, seri = 'A'): Satir => ({ sth_evrakno_seri: seri, sth_evrakno_sira: sira, ...ek });
const kod = (k: string): Satir => ({ sth_stok_kod: k });

const hesapla = (h: readonly Satir[]): SiparisFaturaKari[] => siparisKarlari({ hareketler: h });
const tek = (h: readonly Satir[]): SiparisFaturaKari => {
  const l = hesapla(h);
  expect(l).toHaveLength(1);
  return l[0];
};
const nedenler = (x: SiparisFaturaKari): (string | null)[] => x.satirlar.map(s => s.neden);

describe('satisSatirMaliyetleri (SK1)', () => {
  it('yalnız satış satırları haritaya girer; anahtar ham satır; kapalı kart kodu ayrı döner', () => {
    const a = alis('2026-03-01', 10, 100), s = satis('2026-03-02', 4, 80, { sth_masraf1: 5 });
    const iade = alisIadesi('2026-03-03', 1, 10), bozuk = satis('2026-03-04', null, 5, kod('ORN-STOK-2'));
    const r = satisSatirMaliyetleri({ hareketler: [a, s, iade, bozuk] });
    expect([...r.satirlar.keys()]).toEqual([s]);
    expect(r.satirlar.get(s)).toEqual({ net: 85, masraf: 5, maliyet: 40 });
    expect([...r.kapaliKodlar]).toEqual(['ORN-STOK-2']);
  });

  it('dönemdeki Q olmayan, neti ve maliyeti bilinen satırların maliyet toplamı = donemMaliyeti smm', () => {
    const h = [
      alis('2026-02-01', 7, 100), alis('2026-03-01', 7, 200), alis('2026-03-01', 3, 10, kod('ORN-STOK-2')),
      satis('2026-02-10', 2, 50, f(1)), satis('2026-03-02', 9, 500, f(2)), satis('2026-03-03', 1, 40, f(3, {}, 'Q')),
      satis('2026-03-04', 2, null, f(4)), satis('2026-03-05', 3, 30, f(5, kod('ORN-STOK-2'))), satis('2026-03-06', 50, 30, f(6)),
    ];
    const r = satisSatirMaliyetleri({ hareketler: h });
    const secilen = [...r.satirlar].filter(([s, x]) =>
      String(s.sth_tarih).startsWith('2026-03') && s.sth_evrakno_seri !== 'Q' && x.net !== null && x.maliyet !== null);
    expect(secilen.length).toBeGreaterThan(1);
    const toplam = secilen.reduce((t, [, x]) => t + (x.maliyet as number), 0);
    const smm = donemMaliyeti({ hareketler: h, donem: { yil: 2026, ay: 3 } }).donem.smm;
    expect(Math.abs(toplam - smm)).toBeLessThanOrEqual(secilen.length * 0.01);
  });
});

describe('siparisKarlari (SK2)', () => {
  it('iki alıştan karşılanan satış; alan kümesi', () => {
    expect(tek([alis('2026-03-01', 3, 30), alis('2026-03-02', 10, 200), satis('2026-03-03', 5, 150, f(7))])).toEqual({
      yil: 2026, seri: 'A', sira: '7',
      satirlar: [{ stokKodu: 'ORN-STOK-1', miktar: 5, net: 150, masraf: 0, maliyet: 70, neden: null }],
      net: 150, masraf: 0, maliyet: 70, karsizSatir: 0, alisIadesi: false, irsaliyeli: false,
    });
  });

  it('yetmeyen alış: maliyet bilinmez, 0 SAYILMAZ; bilinen öbür satır korunur', () => {
    const x = tek([alis('2026-03-01', 3, 30), alis('2026-03-01', 9, 90, kod('ORN-STOK-2')),
      satis('2026-03-02', 5, 100, f(7)), satis('2026-03-02', 2, 50, f(7, kod('ORN-STOK-2')))]);
    expect(x.satirlar.map(s => s.maliyet)).toEqual([null, 20]);
    expect(nedenler(x)).toEqual(['alisYetmiyor', null]);
    expect(x).toMatchObject({ net: 150, maliyet: null, karsizSatir: 1 });
  });

  it('kapalı kart: kapatan satır da aynı koddaki öbür satır da kartKapali', () => {
    const x = tek([alis('2026-03-01', 9, 90), satis('2026-03-02', 2, 50, f(7)), satis('2026-03-02', null, 50, f(7))]);
    expect(nedenler(x)).toEqual(['kartKapali', 'kartKapali']);
    expect(x.satirlar[1]).toMatchObject({ miktar: null, net: null, masraf: null, maliyet: null });
    expect(x).toMatchObject({ net: null, masraf: null, maliyet: null, karsizSatir: 2 });
  });

  it('neti bilinmeyen satırın maliyeti korunur; kart kapalı olsa da neden netBilinmiyor', () => {
    const acik = tek([alis('2026-03-01', 9, 90), satis('2026-03-02', 2, null, f(7))]);
    expect(acik.satirlar[0]).toMatchObject({ net: null, maliyet: 20, neden: 'netBilinmiyor' });
    expect(acik).toMatchObject({ net: null, maliyet: 20, karsizSatir: 1 });
    const kapali = tek([satis('2026-03-02', 2, null, f(7)), satis('2026-03-03', null, 5)]);
    expect(nedenler(kapali)).toEqual(['netBilinmiyor']);
  });

  it('hesaba girmeyen satır: stok kodsuz ve miktarı 0 satır ATILMAZ; kodu kapalıysa kartKapali', () => {
    const x = tek([alis('2026-03-01', 9, 90), satis('2026-03-02', 1, 10, f(7, kod(''))), satis('2026-03-02', 0, 5, f(7))]);
    expect(x.satirlar.map(s => [s.stokKodu, s.miktar, s.neden])).toEqual([['', 1, 'hesapDisi'], ['ORN-STOK-1', 0, 'hesapDisi']]);
    expect(x).toMatchObject({ maliyet: null, karsizSatir: 2 });
    const k = tek([satis('2026-03-02', 0, 5, f(7)), satis('2026-03-03', null, 5)]);
    expect(nedenler(k)).toEqual(['kartKapali']);
  });

  it('miktar mutlak değerle döner (ekranla aynı); eksi miktar kartı kapatır', () => {
    const x = tek([alis('2026-03-01', 9, 90), satis('2026-03-02', -3, 30, f(7))]);
    expect(x.satirlar[0]).toMatchObject({ miktar: 3, neden: 'kartKapali' });
  });

  it('bedelsiz alış: maliyet 0 ve BİLİNİR; bedelsiz satış: net 0', () => {
    expect(tek([alis('2026-03-01', 9, 0), satis('2026-03-02', 2, 40, f(7))])).toMatchObject({ net: 40, maliyet: 0, karsizSatir: 0 });
    expect(tek([alis('2026-03-01', 9, 90), satis('2026-03-02', 2, 0, f(7))])).toMatchObject({ net: 0, maliyet: 20, karsizSatir: 0 });
  });

  it('aynı ürün iki satır ayrı döner', () => {
    const x = tek([alis('2026-03-01', 9, 90), satis('2026-03-02', 2, 40, f(7)), satis('2026-03-02', 2, 60, f(7))]);
    expect(x.satirlar.map(s => s.net).sort()).toEqual([40, 60]);
    expect(x).toMatchObject({ net: 100, maliyet: 40 });
  });

  it('masraf nete dâhildir ve ayrı döner; neti KDV’den türeyen satırda masraf 0', () => {
    const x = tek([alis('2026-03-01', 9, 90), satis('2026-03-02', 2, 40, f(7, { sth_masraf1: 5, sth_masraf2: 1 }))]);
    expect(x.satirlar[0]).toMatchObject({ net: 46, masraf: 6 });
    expect(x).toMatchObject({ net: 46, masraf: 6 });
    const k = tek([satis('2026-03-02', 10, 1000, f(8, { sth_vergi: 180, sth_masraf1: 5 }))]);
    expect(k.satirlar[0]).toMatchObject({ net: 900, masraf: 0 });
  });

  it('iki yılda aynı numara ayrı faturadır; günü bozuk satır ikisine de eklenir', () => {
    const l = hesapla([satis('2025-03-02', 1, 10, f(7)), satis('2026-03-02', 2, 20, f(7)), satis('', 3, 30, f(7))]);
    expect(l.map(x => [x.yil, x.satirlar.map(s => s.miktar)]).sort()).toEqual([[2025, [1, 3]], [2026, [2, 3]]]);
    expect(l[0].satirlar[1].neden).toBe('kartKapali');
    expect(hesapla([satis('', 3, 30, f(9))])).toEqual([]);
  });

  it('sırası boş satır ve iptal satır hiçbir faturaya girmez; yalnız evrak tipi 4', () => {
    expect(hesapla([satis('2026-03-02', 1, 10, f('')), satis('2026-03-02', 1, 10, f(7, { sth_iptal: 1 })), alis('2026-03-01', 1, 5, f(7))])).toEqual([]);
  });

  it('seri Q dâhildir', () => {
    expect(tek([alis('2026-03-01', 9, 90), satis('2026-03-02', 2, 40, f(7, {}, 'Q'))])).toMatchObject({ seri: 'Q', net: 40, maliyet: 20 });
  });

  it('alış iadesi satırı bulunan fatura satırsız ve tutarsız döner', () => {
    expect(tek([alis('2026-03-01', 9, 90), satis('2026-03-02', 2, 40, f(7)), alisIadesi('2026-03-02', 1, 10, f(7))])).toEqual({
      yil: 2026, seri: 'A', sira: '7', satirlar: [], net: null, masraf: null, maliyet: null, karsizSatir: 0, alisIadesi: true, irsaliyeli: false,
    });
  });

  it('irsaliyeye bağlı fatura satırsız ve tutarsız döner; iptal irsaliye ve boş GUID bağ sayılmaz', () => {
    const KIMLIK = 'A1B2C3D4-0000-4000-8000-00000000F001', BOS = '00000000-0000-0000-0000-000000000000';
    const s = (uid: string) => satis('2026-03-02', 2, 40, f(7, { sth_fat_uid: uid }));
    const i = (uid: string, ek: Satir = {}) => irsaliye('2026-03-01', 1, 5, { sth_fat_uid: uid, ...kod('ORN-STOK-9'), ...ek });
    expect(tek([s(KIMLIK), i(KIMLIK.toLowerCase())])).toEqual({
      yil: 2026, seri: 'A', sira: '7', satirlar: [], net: null, masraf: null, maliyet: null, karsizSatir: 0, alisIadesi: false, irsaliyeli: true,
    });
    expect(tek([s(KIMLIK), i(KIMLIK, { sth_iptal: 1 })]).irsaliyeli).toBe(false);
    expect(tek([s(BOS), i(BOS)]).irsaliyeli).toBe(false);
    expect(tek([s(''), i('')]).irsaliyeli).toBe(false);
  });

  it('para alanları kuruşa yuvarlanır; toplam yuvarlanmamış satırlardan; kimlik ve cari DÖNMEZ', () => {
    const gizli = { sth_cari_kodu: 'CARI-GIZLI', sth_fat_uid: 'A1B2C3D4-0000-4000-8000-00000000F002', sth_belge_no: 'BELGE-GIZLI' };
    const l = hesapla([alis('2026-03-01', 3, 10), ...[1, 2, 3].map(() => satis('2026-03-02', 1, 5, f(7, gizli)))]);
    expect(l[0].satirlar.map(s => s.maliyet)).toEqual([3.33, 3.33, 3.33]);
    expect(l[0].maliyet).toBe(10);
    const metin = JSON.stringify(l);
    for (const yasak of ['CARI-GIZLI', 'BELGE-GIZLI', 'A1B2C3D4', 'g-0', 'sth_']) expect(metin).not.toContain(yasak);
  });
});
