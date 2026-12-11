// @vitest-environment node
/**
 * stokMaliyetDokumu.test.ts — stok maliyet dökümünün saf çekirdeği (08.12.2026; inceleme 1 düzeltmeleri SK1–SK9 aynı gün).
 * Alan anlamları ölçüden (sema-kesif 20.11.2026): evrak tipi 3 alış / 4 satış; sth_tip 0 giriş / 1 çıkış; tutar KDV hariç.
 * İade `sth_normal_iade` ile (SK2 tablosu; ölçü: fatura 246 = alış iadesi satış evrakıyla kesilmiş).
 */
import { describe, expect, it } from 'vitest';
import { hareketSinifi, satirNeti, stokMaliyetDokumu, type StokDokumGirdisi } from './stokMaliyetDokumu';
import { faturaToplamlari } from '../../lib/stokFiyat';

const SIMDI = new Date('2026-12-08T09:00:00.000Z');
const alis = (kod: string, tarih: string, miktar: number, tutar: number, ek: Record<string, unknown> = {}) =>
  ({ sth_stok_kod: kod, sth_tarih: `${tarih}T00:00:00`, sth_tip: 0, sth_evraktip: 3, sth_normal_iade: 0, sth_miktar: miktar, sth_tutar: tutar, ...ek });
const satis = (kod: string, tarih: string, miktar: number, tutar: number, ek: Record<string, unknown> = {}) =>
  ({ sth_stok_kod: kod, sth_tarih: `${tarih}T00:00:00`, sth_tip: 1, sth_evraktip: 4, sth_normal_iade: 0, sth_miktar: miktar, sth_tutar: tutar, ...ek });
const girdi = (g: Partial<StokDokumGirdisi>): StokDokumGirdisi =>
  ({ kartlar: [], depoKayitlari: [], hareketler: [], depoAdlari: new Map(), yil: 2026, simdi: SIMDI, ...g });
const uyari = (d: { bilgi: { uyarilar: string[] } }): string => d.bilgi.uyarilar.join('\n');

/** Ölçülen iki satır (sema-kesif 20.11.2026 `iskontoluAlisSatirOrnegi`): iskonto brüte bir kez DAHA eklenmiş (lib/stokFiyat başlığı, madde 6). */
const EVRAK_420 = alis('DEKOR-1081', '2026-08-31', 1050, 398317.5, { sth_evrakno_seri: '', sth_evrakno_sira: 420, sth_iskonto1: 85050, sth_iskonto2: 29767.5, sth_vergi: 33736.5, sth_vergi_pntr: 4 });
const EVRAK_435 = alis('DEKOR-1081', '2026-09-04', 2, 758.7, { sth_evrakno_seri: '', sth_evrakno_sira: 435, sth_iskonto1: 162, sth_iskonto2: 56.7, sth_vergi: 64.26, sth_vergi_pntr: 4 });

describe('satirNeti — Mikro\'nun okuması: tutar − Σiskonto + Σmasraf', () => {
  it('ölçülen örnek: 19.182,60 − 8.248,52 = 10.934,08 (vergi kolonu nete GİRMEZ)', () => {
    expect(satirNeti({ sth_tutar: 19182.6, sth_iskonto1: 8248.52, sth_iskonto2: 0, sth_vergi: 2186.82 })).toBeCloseTo(10934.08, 2);
  });
  it('masraf eklenir; boş (null) iskonto «yok» sayılır; tutar okunamıyorsa null (0 DEĞİL)', () => {
    expect(satirNeti({ sth_tutar: 100, sth_iskonto1: 10, sth_masraf1: 5, sth_iskonto2: null })).toBe(95);
    expect(satirNeti({ sth_iskonto1: 10 })).toBeNull();
    expect(satirNeti({ sth_tutar: null })).toBeNull();
  });
  it('iskonto MASKE kolonları (sth_isk_mas1 …) tutar değildir, nete girmez', () => {
    expect(satirNeti({ sth_tutar: 100, sth_isk_mas1: 1, sth_masraf_vergi: 7 })).toBe(100);
  });
});

describe('stokMaliyetDokumu', () => {
  it('kart satırı: alış / satış toplamları, dönem başı, Mikro maliyeti, stok değeri, son alış', () => {
    const d = stokMaliyetDokumu(girdi({
      kartlar: [{ sku: 'VITRA-1', name: 'Vitra Klozet', unit: 'ADET', category: 'Vitrifiye', stockLevel: 30, costPrice: 120, mikroMaliyet: 120 }],
      depoKayitlari: [{ sku: 'VITRA-1', depoBreakdown: { '1': 10, '2': 20 } }],
      depoAdlari: new Map([['1', 'HAVALİMANI'], ['2', 'MERKEZ']]),
      hareketler: [
        alis('VITRA-1', '2025-11-03', 5, 500),                                   // geçen yıl: yıl toplamına girmez, son alışa aday
        alis('VITRA-1', '2026-02-10', 40, 4800, { sth_iskonto1: 800 }),          // net 4.000 → birim 100
        alis('VITRA-1', '2026-06-01', 10, 1300),                                  // en yeni alış → birim 130
        satis('VITRA-1', '2026-03-05', 25, 5000, { sth_iskonto1: 500 }),         // net 4.500
      ],
    }));
    expect(d.satirlar).toHaveLength(1);
    expect(d.satirlar[0]).toEqual({
      kod: 'VITRA-1', ad: 'Vitra Klozet', birim: 'ADET', grup: 'Vitrifiye',
      miktar: 30, depoMiktarlari: { '1': 10, '2': 20 },
      donemBasiMiktar: 5,                       // 30 − (40 + 10) + 25
      birimMaliyet: 120, maliyetKaynagi: 'mikro-maliyet-listesi',
      stokDegeri: 3600, donemBasiDegeri: 600,
      sonAlisFiyati: 130, sonAlisTarihi: '2026-06-01',
      alisMiktari: 50, alisTutari: 5300, satisMiktari: 25, satisTutari: 4500,
      not: '',
    });
    expect(d.depolar).toEqual([{ no: '1', ad: 'HAVALİMANI' }, { no: '2', ad: 'MERKEZ' }]);
    expect(d.bilgi).toMatchObject({
      okumaZamani: '2026-12-08T09:00:00.000Z', yil: 2026, kartSayisi: 1, dokumdekiKart: 1, stokluKart: 1,
      stokDegeriToplami: 3600, donemBasiDegeriToplami: 600, hareketSayisi: 4, yilIciHareket: 3,
      evrakTipiDagilimi: { '3': 2, '4': 1 }, siniflandirilmayanHareket: 0, kartsizHareket: 0,
      alis: { miktar: 50, tutar: 5300 }, satis: { miktar: 25, tutar: 4500 },
      dovizMaliyetliKart: 0, kaynagiBelirsizMaliyetliKart: 0, kaynagiBelirsizStokDegeri: 0,
    });
  });

  it('sınıflandırılmayan hareket (evrak tipi 2) toplamlara GİRMEZ; kartın dönem başı BOŞ kalır ve notta söylenir', () => {
    const d = stokMaliyetDokumu(girdi({
      kartlar: [{ sku: 'K', name: 'K', stockLevel: 10, costPrice: 5 }],
      hareketler: [alis('K', '2026-01-10', 10, 50), { sth_stok_kod: 'K', sth_tarih: '2026-03-01T00:00:00', sth_tip: 0, sth_evraktip: 2, sth_normal_iade: 0, sth_miktar: 4, sth_tutar: 0 }],
    }));
    expect(d.satirlar[0]).toMatchObject({ alisMiktari: 10, donemBasiMiktar: null, donemBasiDegeri: null, stokDegeri: 50,
      not: 'dönem başı hesaplanamadı: 1 sınıflandırılmayan hareket' });
    expect(d.bilgi).toMatchObject({ siniflandirilmayanHareket: 1, donemBasiHesaplanamayanKart: 1, evrakTipiDagilimi: { '3': 1, '2': 1 } });
    expect(uyari(d)).toContain('1 yıl içi hareket sınıflandırılmadı (evrak tipi 3 / 4 dışı: 2: 1');
    expect(uyari(d)).toContain('1 kartın dönem başı miktarı boş bırakıldı');
  });

  it('yönü ya da tutarı okunamayan satır da sınıflandırılmaz (0 sayılmaz)', () => {
    const d = stokMaliyetDokumu(girdi({
      kartlar: [{ sku: 'K', stockLevel: 1, costPrice: 1 }],
      hareketler: [alis('K', '2026-01-10', 10, 50, { sth_tip: null }), satis('K', '2026-01-11', 3, 30, { sth_tutar: undefined })],
    }));
    expect(d.satirlar[0]).toMatchObject({ alisMiktari: 0, alisTutari: 0, satisMiktari: 0, satisTutari: 0, donemBasiMiktar: null });
    expect(d.bilgi.siniflandirilmayanHareket).toBe(2);
  });

  it('maliyet: kartta maliyet yoksa yıl içi alış ortalaması; o da yoksa BOŞ ve stok değerine girmez', () => {
    const d = stokMaliyetDokumu(girdi({
      kartlar: [
        { sku: 'A', stockLevel: 4 },                                   // alış ortalaması
        { sku: 'B', stockLevel: 7, costPrice: 0 },                     // maliyet 0 = yok; alışı da yok
      ],
      hareketler: [alis('A', '2026-01-10', 10, 250), alis('A', '2026-02-10', 10, 350)],
    }));
    expect(d.satirlar.find(s => s.kod === 'A')).toMatchObject({ birimMaliyet: 30, maliyetKaynagi: 'alis-ortalamasi', stokDegeri: 120 });
    expect(d.satirlar.find(s => s.kod === 'B')).toMatchObject({ birimMaliyet: null, maliyetKaynagi: null, stokDegeri: null, not: 'birim maliyet yok' });
    expect(d.bilgi).toMatchObject({ maliyetiOlmayanStokluKart: 1, stokDegeriToplami: 120 });
  });

  it('negatif stok değerlenmez ve sayılır; miktarı okunamayan kart 0 SAYILMAZ', () => {
    const d = stokMaliyetDokumu(girdi({
      kartlar: [{ sku: 'N', stockLevel: -5, costPrice: 10 }, { sku: 'X', costPrice: 10 }],
      hareketler: [satis('N', '2026-05-01', 5, 100), satis('X', '2026-05-01', 1, 20)],
    }));
    expect(d.satirlar.find(s => s.kod === 'N')).toMatchObject({ miktar: -5, stokDegeri: null, donemBasiMiktar: 0, not: 'negatif stok: değerlenmedi' });
    expect(d.satirlar.find(s => s.kod === 'X')).toMatchObject({ miktar: null, stokDegeri: null, donemBasiMiktar: null, not: 'bugünkü miktar okunamadı' });
    expect(d.bilgi.negatifStokluKart).toBe(1);
  });

  it('kapsam: miktarı 0 ve yıl içi hareketi olmayan kart dökümde YOK; miktarı 0 ama yıl içi hareketi olan VAR', () => {
    const d = stokMaliyetDokumu(girdi({
      kartlar: [{ sku: 'BOS', stockLevel: 0 }, { sku: 'ESKI', stockLevel: 0 }, { sku: 'DONDU', stockLevel: 0, costPrice: 9 }],
      hareketler: [alis('ESKI', '2025-03-01', 5, 50), alis('DONDU', '2026-03-01', 5, 50), satis('DONDU', '2026-04-01', 5, 80)],
    }));
    expect(d.satirlar.map(s => s.kod)).toEqual(['DONDU']);
    expect(d.bilgi).toMatchObject({ kartSayisi: 3, dokumdekiKart: 1, stokluKart: 0 });
  });

  it('kartı olmayan kodun hareketi toplamlara girmez, sayılır; depo adı yoksa «Depo <no>», devir kısmı ayrı sütun', () => {
    const d = stokMaliyetDokumu(girdi({
      kartlar: [{ sku: 'K', stockLevel: 9, costPrice: 1 }],
      depoKayitlari: [{ sku: 'K', depoBreakdown: { '2': 6, __devir: 3 } }, { sku: 'YOK', depoBreakdown: null }],
      hareketler: [alis('YETIM', '2026-01-10', 10, 50)],
    }));
    expect(d.depolar).toEqual([{ no: '__devir', ad: 'Devir (depo belirsiz)' }, { no: '2', ad: 'Depo 2' }]);
    expect(d.bilgi).toMatchObject({ kartsizHareket: 1, alis: { miktar: 0, tutar: 0 } });
    expect(uyari(d)).toContain('1 yıl içi hareketin stok kartı bulunamadı');
  });

  it('satırlar koda göre Türkçe sıralı; bilgi yöntem ve kaynakları söyler, KDV ve maliyet yöntemi açık', () => {
    const d = stokMaliyetDokumu(girdi({ kartlar: [{ sku: 'ŞAP-1', stockLevel: 1 }, { sku: 'CAM-1', stockLevel: 1 }, { sku: 'ÇİM-1', stockLevel: 1 }] }));
    expect(d.satirlar.map(s => s.kod)).toEqual(['CAM-1', 'ÇİM-1', 'ŞAP-1']);
    expect(d.bilgi.yontem.join('\n')).toContain('KDV HARİÇ');
    expect(d.bilgi.yontem.join('\n')).toContain('ölçülmedi');
    expect(d.bilgi.uyarilar[0]).toBe('Dönem başı değeri BUGÜNKÜ birim maliyetle hesaplandı (31.12.2025 günü maliyeti aynada yok).');
  });
});

// ── SK1 (bulgu 1): satır neti lib/stokFiyat ile, KDV'den sağlanır ─────────────────────────────────────────────────────────────────
describe('SK1 · satır neti KDV ile sağlanır (iskonto brüte iki kez eklenmiş Mikro satırı doğru nete iner)', () => {
  it('evrak 420: Mikro okuması 283.500 DEĞİL, KDV ÷ %20 = 168.682,50; son alış 160,65; uyarı farkı söyler', () => {
    const d = stokMaliyetDokumu(girdi({ kartlar: [{ sku: 'DEKOR-1081', stockLevel: 500 }], hareketler: [EVRAK_420] }));
    expect(d.satirlar[0]).toMatchObject({ alisMiktari: 1050, alisTutari: 168682.5, sonAlisFiyati: 160.65, sonAlisTarihi: '2026-08-31' });
    expect(uyari(d)).toContain('1 yıl içi satırın neti Mikro\'nun «tutar − iskonto» okumasından farklı');
    expect(uyari(d)).toContain('fark toplam 114817.5 TL');
    expect(uyari(d)).not.toContain('doğrulanamadı');
  });

  it('420 + 435: alış 169.003,80; Mikro maliyeti olmayan kartta birim maliyet (alış ortalaması) 160,65, stok değeri 80.325; fark 115.036,20', () => {
    const d = stokMaliyetDokumu(girdi({ kartlar: [{ sku: 'DEKOR-1081', stockLevel: 500 }], hareketler: [EVRAK_420, EVRAK_435] }));
    expect(d.satirlar[0]).toMatchObject({ alisMiktari: 1052, alisTutari: 169003.8, birimMaliyet: 160.65, maliyetKaynagi: 'alis-ortalamasi', stokDegeri: 80325,
      sonAlisFiyati: 160.65, sonAlisTarihi: '2026-09-04' });
    expect(d.bilgi.alis).toEqual({ miktar: 1052, tutar: 169003.8 });
    expect(uyari(d)).toContain('2 yıl içi satırın neti');
    expect(uyari(d)).toContain('fark toplam 115036.2 TL');
  });

  it('başlık toplamı verilince de aynı net (başlık Mikro okumasını doğrular, KDV çift iskontoyu ele verir); kaynak listesi başlığı söyler', () => {
    const basliklar = faturaToplamlari([{ cha_evrakno_seri: '', cha_evrakno_sira: 420, cha_tip: 1, cha_meblag: 317236.5 }]);
    const d = stokMaliyetDokumu(girdi({ kartlar: [{ sku: 'DEKOR-1081', stockLevel: 500 }], hareketler: [EVRAK_420], faturaToplamlari: basliklar }));
    expect(d.satirlar[0]).toMatchObject({ alisTutari: 168682.5, sonAlisFiyati: 160.65 });
    expect(d.bilgi.kaynaklar.join('\n')).toContain('mikroFaturalar');
    expect(stokMaliyetDokumu(girdi({})).bilgi.kaynaklar.join('\n')).not.toContain('mikroFaturalar');
  });

  it('başlık HAKEMDİR: KDV tek başına «fatura altı iskonto» der (900), başlık satırı tutuyorsa iskonto YOKTUR (1.000)', () => {
    const satir = alis('K', '2026-04-01', 10, 1000, { sth_evrakno_seri: 'A', sth_evrakno_sira: 7, sth_vergi: 180 });
    const basliksiz = stokMaliyetDokumu(girdi({ kartlar: [{ sku: 'K', stockLevel: 10 }], hareketler: [satir] }));
    expect(basliksiz.satirlar[0]).toMatchObject({ alisTutari: 900, sonAlisFiyati: 90 });
    const baslikli = stokMaliyetDokumu(girdi({ kartlar: [{ sku: 'K', stockLevel: 10 }], hareketler: [satir],
      faturaToplamlari: faturaToplamlari([{ cha_evrakno_seri: 'A', cha_evrakno_sira: 7, cha_tip: 1, cha_meblag: 1180 }]) }));
    expect(baslikli.satirlar[0]).toMatchObject({ alisTutari: 1000, sonAlisFiyati: 100 });
    expect(uyari(baslikli)).not.toContain('okumasından farklı');
  });

  it('kontrol: KDV «tutar − iskonto»ya oturuyorsa net odur (10.934,08) ve HİÇBİR net uyarısı yok', () => {
    const d = stokMaliyetDokumu(girdi({ kartlar: [{ sku: 'K', stockLevel: 4 }],
      hareketler: [alis('K', '2026-11-05', 4, 19182.6, { sth_iskonto1: 8248.52, sth_iskonto2: 0, sth_vergi: 2186.82, sth_vergi_pntr: 4 })] }));
    expect(d.satirlar[0].alisTutari).toBe(10934.08);
    expect(uyari(d)).not.toContain('okumasından farklı');
    expect(uyari(d)).not.toContain('doğrulanamadı');
  });

  it('KDV\'siz iskontolu satır: net «tutar − iskonto» olduğu gibi alınır ve SAYILIR («doğrulanamadı» 1)', () => {
    const d = stokMaliyetDokumu(girdi({ kartlar: [{ sku: 'K', stockLevel: 4 }], hareketler: [alis('K', '2026-11-05', 4, 1000, { sth_iskonto1: 250 })] }));
    expect(d.satirlar[0].alisTutari).toBe(750);
    expect(uyari(d)).toContain('1 yıl içi satırın neti KDV ile doğrulanamadı');
    expect(uyari(d)).not.toContain('okumasından farklı');
  });

  it('masraf ÇİFT SAYILMAZ: KDV ile sağlanan satırda bir kez eklenir (900 + 50); neti doğrudan KDV\'den türeyen satırda EKLENMEZ (900, 1.000 değil)', () => {
    // 1.000 − 100 iskonto + 50 masraf; KDV %20 × 950 = 190 → net 900 doğrulanır, masraf bir kez eklenir.
    const saglanan = stokMaliyetDokumu(girdi({ kartlar: [{ sku: 'K', stockLevel: 1 }],
      hareketler: [alis('K', '2026-05-01', 1, 1000, { sth_iskonto1: 100, sth_masraf1: 50, sth_vergi: 190 })] }));
    expect(saglanan.satirlar[0].alisTutari).toBe(950);
    expect(uyari(saglanan)).not.toContain('okumasından farklı');
    // 1.000 + 100 masraf, satıra yazılmamış 200 fatura altı iskonto: KDV %20 × (800 + 100) = 180 → KDV ÷ oran = 900 masrafı İÇERİR.
    const kdvden = stokMaliyetDokumu(girdi({ kartlar: [{ sku: 'K', stockLevel: 1 }],
      hareketler: [alis('K', '2026-05-01', 1, 1000, { sth_masraf1: 100, sth_vergi: 180 })] }));
    expect(kdvden.satirlar[0].alisTutari).toBe(900);
    expect(uyari(kdvden)).toContain('fark toplam 200 TL');       // Mikro okuması 1.100
  });

  it('eksi tutarlı satırda işaret TAHMİN EDİLMEZ: Mikro\'nun okuması kalır ve «doğrulanamadı» sayılır', () => {
    const d = stokMaliyetDokumu(girdi({ kartlar: [{ sku: 'K', stockLevel: 1 }], hareketler: [alis('K', '2026-05-01', 5, -500, { sth_vergi: 100 })] }));
    expect(d.satirlar[0].alisTutari).toBe(-500);
    expect(uyari(d)).toContain('1 yıl içi satırın neti KDV ile doğrulanamadı');
  });
});

// ── SK2 (bulgu 2, 5): iade `sth_normal_iade` ile, TAHMİNSİZ ──────────────────────────────────────────────────────────────────────
describe('SK2 · iade sınıflandırma tablosu (sth_evraktip / sth_tip / sth_normal_iade)', () => {
  it('tablo: yalnız dört satır sınıflanır; bayrak sayı ya da mantıksal okunur; başka her şey null', () => {
    const s = (evraktip: unknown, tip: unknown, iade: unknown) => hareketSinifi({ sth_evraktip: evraktip, sth_tip: tip, sth_normal_iade: iade });
    expect([s(3, 0, 0), s(4, 1, 0), s(4, 1, 1), s(3, 0, 1)]).toEqual(['alis', 'satis', 'alisIadesi', 'satisIadesi']);
    expect([s(3, 0, false), s(4, 1, true), s('3', '0', '1')]).toEqual(['alis', 'alisIadesi', 'satisIadesi']);
    // Tablo dışı: yön evrak tipine uymuyor (3 / çıkış, 4 / giriş), bayrak yok / 2 / metin, evrak tipi 1 / 2, transfer (2 / 2).
    for (const [e, t, i] of [[3, 1, 0], [3, 1, 1], [4, 0, 0], [4, 0, 1], [3, 0, undefined], [3, 0, null], [4, 1, 2], [4, 1, 'x'], [1, 1, 0], [2, 0, 0], [2, 2, 0], [null, 0, 0], [3, null, 0]]) {
      expect(s(e, t, i), JSON.stringify([e, t, i])).toBeNull();
    }
  });

  it('fatura 246 deseni: tedarikçiye alış iadesi SATIŞ evrakıyla (4 / çıkış / iade 1) → alıştan düşer, satışa GİRMEZ', () => {
    const d = stokMaliyetDokumu(girdi({
      kartlar: [{ sku: 'K', stockLevel: 90, costPrice: 100 }],
      hareketler: [alis('K', '2026-01-10', 100, 10000), satis('K', '2026-01-20', 10, 1000, { sth_normal_iade: 1 })],
    }));
    expect(d.satirlar[0]).toMatchObject({ alisMiktari: 90, alisTutari: 9000, satisMiktari: 0, satisTutari: 0, donemBasiMiktar: 0 });
    expect(d.bilgi).toMatchObject({ alis: { miktar: 90, tutar: 9000 }, satis: { miktar: 0, tutar: 0 }, siniflandirilmayanHareket: 0 });
  });

  it('satış iadesi ALIŞ evrakıyla (3 / giriş / iade 1) → satıştan düşer; alışa, son alışa ve alış ortalamasına GİRMEZ', () => {
    const d = stokMaliyetDokumu(girdi({
      kartlar: [{ sku: 'K', stockLevel: 95 }],
      hareketler: [alis('K', '2026-01-10', 100, 10000), satis('K', '2026-02-01', 10, 2500), alis('K', '2026-02-05', 5, 1250, { sth_normal_iade: 1 })],
    }));
    expect(d.satirlar[0]).toMatchObject({ alisMiktari: 100, alisTutari: 10000, satisMiktari: 5, satisTutari: 1250,
      sonAlisFiyati: 100, sonAlisTarihi: '2026-01-10', birimMaliyet: 100, maliyetKaynagi: 'alis-ortalamasi', stokDegeri: 9500,
      donemBasiMiktar: 0 });                                  // 95 − (100 − 10 + 5)
  });

  it('yalnız satış iadesi olan kart: alış 0, satış eksi; son alış ve birim maliyet BOŞ (satış fiyatı maliyet olmaz)', () => {
    const d = stokMaliyetDokumu(girdi({ kartlar: [{ sku: 'K', stockLevel: 5 }], hareketler: [alis('K', '2026-02-05', 5, 1000, { sth_normal_iade: 1 })] }));
    expect(d.satirlar[0]).toMatchObject({ alisMiktari: 0, alisTutari: 0, satisMiktari: -5, satisTutari: -1000,
      sonAlisFiyati: null, sonAlisTarihi: null, birimMaliyet: null, stokDegeri: null, donemBasiMiktar: 0, not: 'birim maliyet yok' });
  });

  it('iadeler birlikte: alış 20 − 5 iade, satış 8 − 2 iade; dönem başı yönü izler; son alış iade fiyatı DEĞİL', () => {
    const d = stokMaliyetDokumu(girdi({
      kartlar: [{ sku: 'K', name: 'K', stockLevel: 12, costPrice: 10 }],
      hareketler: [
        alis('K', '2026-01-10', 20, 200),
        satis('K', '2026-01-12', 5, 50, { sth_normal_iade: 1 }),     // alış iadesi: stoktan çıkar
        satis('K', '2026-02-01', 8, 160),
        alis('K', '2026-02-03', 2, 40, { sth_normal_iade: 1 }),      // satış iadesi: stoğa girer (birim 20)
      ],
    }));
    expect(d.satirlar[0]).toMatchObject({ alisMiktari: 15, alisTutari: 150, satisMiktari: 6, satisTutari: 120, donemBasiMiktar: 3, sonAlisFiyati: 10 }); // 12 − (20 − 5 − 8 + 2)
  });

  it('bayrağı okunamayan ya da yönü evrak tipine uymayan satır SINIFLANDIRILMAZ: sayılır, toplamlara girmez, dönem başı boş', () => {
    const bayraksiz = { sth_stok_kod: 'K', sth_tarih: '2026-03-01T00:00:00', sth_tip: 0, sth_evraktip: 3, sth_miktar: 4, sth_tutar: 40 };
    const d = stokMaliyetDokumu(girdi({
      kartlar: [{ sku: 'K', stockLevel: 10, costPrice: 5 }],
      hareketler: [bayraksiz, alis('K', '2026-03-02', 3, 30, { sth_tip: 1 }), satis('K', '2026-03-03', 2, 20, { sth_tip: 0 })],
    }));
    expect(d.satirlar[0]).toMatchObject({ alisMiktari: 0, alisTutari: 0, satisMiktari: 0, satisTutari: 0, donemBasiMiktar: null, sonAlisFiyati: null,
      not: 'dönem başı hesaplanamadı: 3 sınıflandırılmayan hareket' });
    expect(d.bilgi).toMatchObject({ siniflandirilmayanHareket: 3, donemBasiHesaplanamayanKart: 1 });
    expect(uyari(d)).toContain('iade bayrağı okunamadı, yön evrak tipine uymuyor');
  });
});

// ── SK3 (bulgu 4): depo transferi etkisiz SAYILMAZ; «yaklaşık SMM» formülü yok ───────────────────────────────────────────────────
describe('SK3 · depo transferi sınıflandırılmaz; yaklaşık satılan malın maliyeti formülü VERİLMEZ', () => {
  it('depo transferi (evrak tipi 2, sth_tip 2) sınıflandırılmayan KALIR: kartın dönem başı boş, satır sayılır', () => {
    const d = stokMaliyetDokumu(girdi({
      kartlar: [{ sku: 'T', stockLevel: 100, costPrice: 50 }],
      hareketler: [{ sth_stok_kod: 'T', sth_tarih: '2026-04-01T00:00:00', sth_tip: 2, sth_evraktip: 2, sth_normal_iade: 0, sth_miktar: 40, sth_tutar: 0 }],
    }));
    expect(d.satirlar[0]).toMatchObject({ donemBasiMiktar: null, donemBasiDegeri: null, stokDegeri: 5000 });
    expect(d.bilgi).toMatchObject({ siniflandirilmayanHareket: 1, donemBasiHesaplanamayanKart: 1, donemBasiDegeriToplami: 0 });
  });

  it('uyarı yalnız «satılan malın maliyeti bu dökümde yok» der; hiçbir uyarı ve yöntem satırı formül önermez', () => {
    const d = stokMaliyetDokumu(girdi({ kartlar: [{ sku: 'K', stockLevel: 1, costPrice: 1 }] }));
    expect(d.bilgi.uyarilar[1]).toBe('Satılan malın maliyeti bu dökümde YOK: satış satırlarında maliyet alanı aynalanmıyor.');
    expect([...d.bilgi.uyarilar, ...d.bilgi.yontem].join('\n')).not.toMatch(/yaklaşık/i);
  });
});

// ── SK5 (bulgu 3, 8): geçmiş yıl ─────────────────────────────────────────────────────────────────────────────────────────────────
describe('SK5 · geçmiş yıl: dönem başı, seçilen yılın başından BUGÜNE bütün hareketler geri sarılarak', () => {
  const HAREKETLER = [alis('K', '2025-06-01', 50, 500), alis('K', '2026-03-01', 80, 800), satis('K', '2026-05-01', 30, 600)];
  const KART = [{ sku: 'K', stockLevel: 100, costPrice: 10 }];

  it('yıl 2025: dönem başı 100 − (80 − 30) − 50 = 0 (50 DEĞİL); alış / satış yalnız 2025\'in; yıl 2026: 50', () => {
    const d25 = stokMaliyetDokumu(girdi({ kartlar: KART, hareketler: HAREKETLER, yil: 2025 }));
    expect(d25.satirlar[0]).toMatchObject({ donemBasiMiktar: 0, donemBasiDegeri: null, alisMiktari: 50, alisTutari: 500, satisMiktari: 0, satisTutari: 0, miktar: 100, stokDegeri: 1000 });
    expect(d25.bilgi).toMatchObject({ yil: 2025, yilIciHareket: 1, evrakTipiDagilimi: { '3': 1 } });
    const d26 = stokMaliyetDokumu(girdi({ kartlar: KART, hareketler: HAREKETLER, yil: 2026 }));
    expect(d26.satirlar[0]).toMatchObject({ donemBasiMiktar: 50, donemBasiDegeri: 500, alisMiktari: 80, satisMiktari: 30 });
  });

  it('sonraki yılda sınıflandırılmayan hareket varsa dönem başı BOŞ; uyarı sonraki yılı adıyla söyler', () => {
    const transfer = { sth_stok_kod: 'K', sth_tarih: '2026-07-01T00:00:00', sth_tip: 2, sth_evraktip: 2, sth_normal_iade: 0, sth_miktar: 4, sth_tutar: 0 };
    const d = stokMaliyetDokumu(girdi({ kartlar: KART, hareketler: [...HAREKETLER, transfer], yil: 2025 }));
    expect(d.satirlar[0]).toMatchObject({ donemBasiMiktar: null, donemBasiDegeri: null, not: 'dönem başı hesaplanamadı: 1 sınıflandırılmayan hareket' });
    expect(d.bilgi).toMatchObject({ donemBasiHesaplanamayanKart: 1, siniflandirilmayanHareket: 0, yilIciHareket: 1 });
    expect(uyari(d)).toContain('2025 sonrasındaki 1 hareket sınıflandırılmadı.');
    expect(uyari(d)).toContain('1 kartın dönem başı miktarı boş bırakıldı');
    expect(uyari(d)).not.toContain('yıl içi hareket sınıflandırılmadı');
  });

  it('sonraki yıl satırının tutarı okunamasa da miktarı geri sarılır (dönem başı için tutar gerekmez); iade yönü de izlenir', () => {
    const d = stokMaliyetDokumu(girdi({ kartlar: KART, yil: 2025, hareketler: [
      alis('K', '2026-03-01', 80, 800, { sth_tutar: null }),
      satis('K', '2026-04-01', 10, 100, { sth_normal_iade: 1 }),     // alış iadesi: stoktan çıkar
    ] }));
    expect(d.satirlar[0]).toMatchObject({ donemBasiMiktar: 30, alisMiktari: 0, satisMiktari: 0 });   // 100 − (80 − 10)
  });

  it('geçmiş yılda «bugünün durumu» uyarısı VAR, içinde bulunulan yılda YOK; yöntem geri sarmayı söyler', () => {
    const d25 = stokMaliyetDokumu(girdi({ kartlar: KART, hareketler: HAREKETLER, yil: 2025 }));
    expect(uyari(d25)).toContain('Bugünkü miktar ve stok değeri BUGÜNÜN durumudur (31.12.2025 değil)');
    expect(d25.bilgi.yontem.join('\n')).toContain('Dönem başı miktar (31.12.2024) = bugünkü miktar − 2025 başından bugüne girişler + çıkışlar.');
    expect(uyari(stokMaliyetDokumu(girdi({ kartlar: KART, hareketler: HAREKETLER })))).not.toContain('BUGÜNÜN durumudur');
  });
});

// ── SK6 (bulgu 6): maliyet kaynağı dürüst ────────────────────────────────────────────────────────────────────────────────────────
describe('SK6 · «Mikro maliyet listesi» etiketi yalnız gece damgası karttaki maliyete EŞİTSE; dövizli maliyet TL değere girmez', () => {
  const d = stokMaliyetDokumu(girdi({
    kartlar: [
      { sku: 'ELLE', source: 'manual', stockLevel: 40, costPrice: 55, costCurrency: 'USD' },
      { sku: 'CSV', stockLevel: 10, costPrice: 80 },
      { sku: 'DEGISTI', source: 'mikro_cron', stockLevel: 100, costPrice: 12, mikroMaliyet: 10 },
      { sku: 'BOSALDI', source: 'mikro_cron', stockLevel: 1, costPrice: 7, mikroMaliyet: null },
      { sku: 'TAZE', source: 'mikro_cron', stockLevel: 100, costPrice: 10, mikroMaliyet: 10, costCurrency: 'TRY' },
    ],
    hareketler: [alis('ELLE', '2026-01-10', 10, 20000)],
  }));
  const kart = (kod: string) => d.satirlar.find(s => s.kod === kod);

  it('damga yok / farklı / boşaltılmış → «kart-belirsiz»; damga eşit → «mikro-maliyet-listesi»; değer toplamda kalır ama ayrı raporlanır', () => {
    expect(kart('CSV')).toMatchObject({ birimMaliyet: 80, maliyetKaynagi: 'kart-belirsiz', stokDegeri: 800, not: '' });
    expect(kart('DEGISTI')).toMatchObject({ birimMaliyet: 12, maliyetKaynagi: 'kart-belirsiz', stokDegeri: 1200 });
    expect(kart('BOSALDI')).toMatchObject({ birimMaliyet: 7, maliyetKaynagi: 'kart-belirsiz', stokDegeri: 7 });
    expect(kart('TAZE')).toMatchObject({ birimMaliyet: 10, maliyetKaynagi: 'mikro-maliyet-listesi', stokDegeri: 1000 });
    expect(d.bilgi).toMatchObject({ kaynagiBelirsizMaliyetliKart: 3, kaynagiBelirsizStokDegeri: 2007, stokDegeriToplami: 3007 });
    expect(uyari(d)).toContain('3 kartın birim maliyeti kartta var ama son gece Mikro maliyet listesinden yazılmadı');
    expect(uyari(d)).toContain('stok değerinin 2007 TL\'si bu kartlardan');
  });

  it('maliyeti USD olan kart TL stok değerine GİRMEZ, alış ortalamasına da düşmez; sayılır («maliyeti yok» sayacına girmez)', () => {
    expect(kart('ELLE')).toMatchObject({ birimMaliyet: null, maliyetKaynagi: null, stokDegeri: null, not: 'kart maliyeti USD: TL stok değerine girmedi' });
    expect(d.bilgi).toMatchObject({ dovizMaliyetliKart: 1, maliyetiOlmayanStokluKart: 0 });
    expect(uyari(d)).toContain('1 stoklu kartın maliyeti TL dışı (USD); TL stok değerine girmedi.');
  });
});

// ── SK7 (bulgu 7): kalıcı uyarı + kaynak metni ───────────────────────────────────────────────────────────────────────────────────
describe('SK7 · hareket aynası Mikro\'dan silinen satırı ayıklamaz: kalıcı uyarı ve kaynak metni', () => {
  it('boş dökümde de üç kalıcı uyarı vardır (sıra sabit) ve `kaliciUyariSayisi` onları sayar; veriye bağlı uyarı arkaya eklenir', () => {
    const bos = stokMaliyetDokumu(girdi({}));
    expect(bos.bilgi.uyarilar).toEqual([
      'Dönem başı değeri BUGÜNKÜ birim maliyetle hesaplandı (31.12.2025 günü maliyeti aynada yok).',
      'Satılan malın maliyeti bu dökümde YOK: satış satırlarında maliyet alanı aynalanmıyor.',
      'Hareket aynası Mikro\'dan SİLİNEN evrakın satırını ayıklamaz: böyle bir satır alış / satış toplamına girer ve dönem başı miktarını o kadar kaydırır.',
    ]);
    expect(bos.bilgi.kaliciUyariSayisi).toBe(3);
    const dolu = stokMaliyetDokumu(girdi({ kartlar: [{ sku: 'N', stockLevel: -1 }] }));
    expect(dolu.bilgi.uyarilar.slice(0, 3)).toEqual(bos.bilgi.uyarilar);
    expect(dolu.bilgi.uyarilar.slice(3)).toEqual(['1 kartın stoğu negatif; değerlenmedi.']);
    expect(dolu.bilgi.kaliciUyariSayisi).toBe(3);
  });

  it('kaynak metni «iptal edilmişler hariç» demez: 90 gün / ayın 1\'i ve SİLİNEN satırın kaldığı yazılır', () => {
    const k = stokMaliyetDokumu(girdi({})).bilgi.kaynaklar[2];
    expect(k).toContain('son 90 gün her gece');
    expect(k).toContain('SİLİNEN satır aynada kalır');
    expect(k).not.toContain('iptal edilmişler hariç');
  });
});

// ── SK9 (bulgu 11): son alış ve eksi dönem başı ──────────────────────────────────────────────────────────────────────────────────
describe('stokMaliyetDokumu · son alış ve eksi dönem başı', () => {
  it('son alış fiyatı NET tutardan (iskonto düşülür): en yeni alışta iskonto varken', () => {
    const d = stokMaliyetDokumu(girdi({
      kartlar: [{ sku: 'K', stockLevel: 10, costPrice: 1 }],
      hareketler: [alis('K', '2026-02-10', 10, 1000), alis('K', '2026-06-01', 10, 1500, { sth_iskonto1: 200 })],
    }));
    expect(d.satirlar[0]).toMatchObject({ sonAlisFiyati: 130, sonAlisTarihi: '2026-06-01' });   // (1.500 − 200) ÷ 10; brüt 150 olurdu
  });

  it('son alış = «alış (+)» satırı: daha yeni tarihli alış İADESİ (4 / çıkış / iade 1) son alış sayılmaz', () => {
    const d = stokMaliyetDokumu(girdi({
      kartlar: [{ sku: 'K', stockLevel: 10, costPrice: 1 }],
      hareketler: [alis('K', '2026-01-10', 20, 200), satis('K', '2026-03-01', 5, 75, { sth_normal_iade: 1 })],
    }));
    expect(d.satirlar[0]).toMatchObject({ sonAlisFiyati: 10, sonAlisTarihi: '2026-01-10' });
  });

  it('eksi dönem başı miktar DEĞERLENMEZ: değer boş, toplama eksi girmez', () => {
    const d = stokMaliyetDokumu(girdi({
      kartlar: [{ sku: 'E', stockLevel: 5, costPrice: 10 }, { sku: 'P', stockLevel: 8, costPrice: 10 }],
      hareketler: [alis('E', '2026-01-10', 15, 150), alis('P', '2026-01-10', 2, 20)],
    }));
    expect(d.satirlar.find(s => s.kod === 'E')).toMatchObject({ donemBasiMiktar: -10, donemBasiDegeri: null });
    expect(d.satirlar.find(s => s.kod === 'P')).toMatchObject({ donemBasiMiktar: 6, donemBasiDegeri: 60 });
    expect(d.bilgi.donemBasiDegeriToplami).toBe(60);
  });
  // Delta incelemesi (08.12.2026).
  it('Mikro damgalı maliyet TL sayılır: kartta eski `costCurrency` USD kalsa da damga eşitse stok değerine GİRER', () => {
    const d = stokMaliyetDokumu(girdi({
      kartlar: [
        { sku: 'DAMGALI-USD', stockLevel: 10, costPrice: 20, mikroMaliyet: 20, costCurrency: 'USD' },
        { sku: 'ELLE-USD', stockLevel: 10, costPrice: 20, costCurrency: 'USD' },                       // damga yok: gerçekten dövizli
        { sku: 'BAYAT-USD', stockLevel: 10, costPrice: 20, mikroMaliyet: 18, costCurrency: 'USD' },    // damga farklı: elle değişmiş
      ],
    }));
    expect(d.satirlar.find(s => s.kod === 'DAMGALI-USD')).toMatchObject({ birimMaliyet: 20, maliyetKaynagi: 'mikro-maliyet-listesi', stokDegeri: 200 });
    expect(d.satirlar.find(s => s.kod === 'ELLE-USD')).toMatchObject({ birimMaliyet: null, stokDegeri: null });
    expect(d.satirlar.find(s => s.kod === 'BAYAT-USD')).toMatchObject({ birimMaliyet: null, stokDegeri: null });
    expect(d.bilgi.stokDegeriToplami).toBe(200);
  });

  it('tarihi okunamayan hareket sessizce atlanmaz: sınıflandırılmayan sayılır, kartın dönem başı BOŞ kalır, uyarı çıkar', () => {
    const d = stokMaliyetDokumu(girdi({
      kartlar: [{ sku: 'K', stockLevel: 10, costPrice: 5, mikroMaliyet: 5 }],
      hareketler: [alis('K', '2026-01-10', 10, 50), { ...alis('K', '2026-02-10', 4, 20), sth_tarih: '' }, { ...alis('K', '2026-02-11', 3, 15), sth_tarih: '10.02.2026' }],
    }));
    expect(d.satirlar[0]).toMatchObject({ alisMiktari: 10, donemBasiMiktar: null });
    expect(d.bilgi.siniflandirilmayanHareket).toBe(2);
    expect(d.bilgi.uyarilar.join('\n')).toContain('2 hareketin tarihi okunamadı');
  });
});
