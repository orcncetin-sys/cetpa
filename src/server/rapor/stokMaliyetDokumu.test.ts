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
      fifoKarsilanan: 30, fifoDegeri: 3300, fifoBirimMaliyet: 110,      // 10 × 130 + 20 × 100
      fifoKatmanlari: 'fatura no okunamadı (2026-06-01): 10 × 130 | fatura no okunamadı (2026-02-10): 20 × 100',
      sayim: [], kartParaBirimi: null, kartMaliyeti: null, dovizDegeri: null,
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
    expect(uyari(d)).toContain('1 kartın dönem başı miktarı hesaplanmadı');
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
      not: 'dönem başı hesaplanamadı: 3 sınıflandırılmayan hareket · okunamayan alış satırı var: FIFO katmanı eksik' });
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
    expect(uyari(d)).toContain('1 kartın dönem başı miktarı hesaplanmadı');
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
    expect(dolu.bilgi.uyarilar.slice(3)).toEqual(['1 kartın stoğu negatif; değerlenmedi.', '1 kart sayım için işaretlendi («Sayım» sütunu).']);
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

// ── SK11–SK15: faturadan FIFO, sayım işareti, dövizli kart (28.12.2026) ──────────────────────────────────────────────────────────
/** KDV'si nete oturan (doğrulanan) alış satırı; fatura no = seri A + sıra. */
const fatura = (tarih: string, sira: number | string, miktar: number, tutar: number, ek: Record<string, unknown> = {}) =>
  alis('K', tarih, miktar, tutar, { sth_vergi: tutar * 0.2, sth_evrakno_seri: 'A', sth_evrakno_sira: sira, ...ek });
const tekKart = (stockLevel: unknown, hareketler: Record<string, unknown>[], kart: Record<string, unknown> = {}, ek: Partial<StokDokumGirdisi> = {}) =>
  stokMaliyetDokumu(girdi({ kartlar: [{ sku: 'K', stockLevel, costPrice: 1, ...kart }], hareketler, ...ek }));
const FIFO_BOS = { fifoKarsilanan: null, fifoDegeri: null, fifoBirimMaliyet: null, fifoKatmanlari: '' };
const IADE_NOTU = 'alış iadesi önceki alışlarla karşılanmıyor: FIFO katmanı belirsiz';
const EKSIK_NOTU = 'okunamayan alış satırı var: FIFO katmanı eksik';

describe('SK11 · FIFO katmanları: en yeni faturadan geriye', () => {
  const UC = [fatura('2025-12-01', 1, 10, 1000), fatura('2026-03-01', 2, 20, 2400), fatura('2026-06-01', 3, 15, 1950)];

  it('üç alış: son iki katman kısmen kullanılır, en eskisi kullanılmaz; girdi sırası sonucu değiştirmez', () => {
    const beklenen = { fifoKarsilanan: 30, fifoDegeri: 3750, fifoBirimMaliyet: 125, fifoKatmanlari: 'A-3 (2026-06-01): 15 × 130 | A-2 (2026-03-01): 15 × 120', not: '' };
    for (const sira of [[0, 1, 2], [2, 1, 0], [1, 2, 0], [1, 0, 2]]) {
      expect(tekKart(30, sira.map(i => UC[i])).satirlar[0], sira.join()).toMatchObject(beklenen);
    }
  });

  it('miktar bu yılın alışlarını aşınca geçen yılın katmanı da kullanılır', () => {
    expect(tekKart(40, UC).satirlar[0]).toMatchObject({ fifoKarsilanan: 40, fifoDegeri: 4850, fifoBirimMaliyet: 121.25,
      fifoKatmanlari: 'A-3 (2026-06-01): 15 × 130 | A-2 (2026-03-01): 20 × 120 | A-1 (2025-12-01): 5 × 100' });
  });

  it('aynı gün iki fatura: sıra numarası büyük olan önce', () => {
    const h = [fatura('2026-05-01', 1, 5, 1000), fatura('2026-05-01', 2, 5, 500)];
    for (const girdiSirasi of [h, [...h].reverse()]) {
      expect(tekKart(5, girdiSirasi).satirlar[0]).toMatchObject({ fifoDegeri: 500, fifoKatmanlari: 'A-2 (2026-05-01): 5 × 100' });
    }
  });

  it('sıra numarası SAYI olarak karşılaştırılır: 99 (sayı) ile \'420\' (dize) içinde 420 önce; boş ve sayı olmayan en sonda', () => {
    const h = [fatura('2026-05-01', 99, 5, 1000), fatura('2026-05-01', '420', 5, 500)];
    for (const girdiSirasi of [h, [...h].reverse()]) {
      expect(tekKart(5, girdiSirasi).satirlar[0]).toMatchObject({ fifoKatmanlari: 'A-420 (2026-05-01): 5 × 100' });
    }
    const bos = [fatura('2026-05-01', '', 5, 1000), fatura('2026-05-01', 'X', 5, 900), fatura('2026-05-01', 0, 5, 500)];
    for (const girdiSirasi of [bos, [...bos].reverse()]) {
      expect(tekKart(5, girdiSirasi).satirlar[0]).toMatchObject({ fifoKatmanlari: 'A-0 (2026-05-01): 5 × 100' });
    }
  });

  it('aynı tarih ve sıra: seri azalan; seri de aynıysa birim net, sonra miktar azalan', () => {
    const seri = [fatura('2026-05-01', 7, 5, 1000), fatura('2026-05-01', 7, 5, 500, { sth_evrakno_seri: 'B' })];
    expect(tekKart(5, seri).satirlar[0].fifoKatmanlari).toBe('B-7 (2026-05-01): 5 × 100');
    const net = [fatura('2026-05-01', '', 5, 500), fatura('2026-05-01', '', 5, 1000)];
    expect(tekKart(5, net).satirlar[0].fifoKatmanlari).toBe('A (2026-05-01): 5 × 200');
    const miktar = [fatura('2026-05-01', '', 2, 200), fatura('2026-05-01', '', 3, 300)];
    expect(tekKart(5, miktar).satirlar[0].fifoKatmanlari).toBe('A (2026-05-01): 3 × 100 | A (2026-05-01): 2 × 100');
  });

  it('boş sıra numaralı aynı günlü iki satır iki AYRI katmandır; seri ve sıra boşsa «fatura no okunamadı»', () => {
    const d = tekKart(10, [fatura('2026-05-01', '', 5, 1000, { sth_evrakno_seri: '' }), fatura('2026-05-01', '', 5, 500, { sth_evrakno_seri: '' })]);
    expect(d.satirlar[0].fifoKatmanlari).toBe('fatura no okunamadı (2026-05-01): 5 × 200 | fatura no okunamadı (2026-05-01): 5 × 100');
  });

  it('aynı faturada aynı kod iki satır TEK katmandır; birim net toplamlardan', () => {
    const d = tekKart(4, [fatura('2026-05-01', 8, 1, 100), fatura('2026-05-01', 8, 3, 600)]);
    expect(d.satirlar[0]).toMatchObject({ fifoDegeri: 700, fifoBirimMaliyet: 175, fifoKatmanlari: 'A-8 (2026-05-01): 4 × 175' });
  });

  it('kısmi: alış toplamı miktardan az; değer ve birim yalnız karşılanan kısım', () => {
    const d = tekKart(100, [fatura('2026-05-01', 1, 10, 1000), fatura('2026-06-01', 2, 10, 2000)]);
    expect(d.satirlar[0]).toMatchObject({ fifoKarsilanan: 20, fifoDegeri: 3000, fifoBirimMaliyet: 150 });
    expect(d.bilgi.fifo).toMatchObject({ tamKart: 0, tamDeger: 0, kismiKart: 1, kismiDeger: 3000, karsilanmayanKart: 0 });
    expect(uyari(d)).toContain('1 stoklu kartın stoğu alış faturalarıyla tam karşılanmıyor (devir ya da faturasız giriş); FIFO değeri yalnız karşılanan kısım içindir.');
  });

  it('hiç alışı olmayan stoklu kart: karşılanan 0, değer ve birim null, metin boş', () => {
    const d = tekKart(5, [satis('K', '2026-05-01', 1, 10)]);
    expect(d.satirlar[0]).toMatchObject({ fifoKarsilanan: 0, fifoDegeri: null, fifoBirimMaliyet: null, fifoKatmanlari: '', not: '' });
    expect(d.bilgi.fifo).toMatchObject({ karsilanmayanKart: 1, kismiKart: 0, enEskiAlisTarihi: null });
    expect(uyari(d)).toContain('1 stoklu kartın stoğu alış faturalarıyla tam karşılanmıyor');
  });

  const SAGLAM = fatura('2026-06-01', 3, 50, 500);
  it.each([
    ['alış iadesi', satis('K', '2026-05-01', 1, 10, { sth_normal_iade: 1 }), IADE_NOTU],
    ['geçmiş yılın alış iadesi', satis('K', '2024-05-01', 1, 10, { sth_normal_iade: 1 }), IADE_NOTU],
    ['eksi tutarlı alış', fatura('2026-05-01', 2, 5, -500), EKSIK_NOTU],
    ['iskontosu tutarını aşan alış', fatura('2026-05-01', 2, 5, 100, { sth_iskonto1: 150 }), EKSIK_NOTU],
    // Geçerlilik koşulları tek başına da yeter: aşağıdaki iki satırda neti artıdadır, satırı yalnız tek koşul eler.
    ['masrafla neti artıya dönen eksi tutarlı alış', fatura('2026-05-01', 2, 5, -5, { sth_vergi: 1, sth_masraf1: 100 }), EKSIK_NOTU],
    ['çözümü `ok` olmayan ama masrafla neti artıda kalan alış', fatura('2026-05-01', 2, 5, 100, { sth_iskonto1: 150, sth_masraf1: 100 }), EKSIK_NOTU],
    ['tarihi okunamayan alış', fatura('2026-05-01', 2, 5, 100, { sth_tarih: '' }), EKSIK_NOTU],
    ['miktarı okunamayan alış', fatura('2026-05-01', 2, 5, 100, { sth_miktar: null }), EKSIK_NOTU],
    ['eksi miktarlı alış', fatura('2026-05-01', 2, -5, 100), EKSIK_NOTU],
    ['iade bayrağı okunamayan evrak tipi 3', fatura('2026-05-01', 2, 5, 100, { sth_normal_iade: null }), EKSIK_NOTU],
    ['yönü uymayan evrak tipi 4', satis('K', '2024-05-01', 5, 100, { sth_tip: 0 }), EKSIK_NOTU],
  ])('%s olan kartta FIFO hesaplanmaz; not mevcut notun arkasında, sayaç doğru', (_ad, satir, notu) => {
    const d = tekKart(10, [SAGLAM, satir]);
    expect(d.satirlar[0]).toMatchObject(FIFO_BOS);
    expect(d.satirlar[0].not.endsWith(notu)).toBe(true);
    const iade = notu === IADE_NOTU;
    expect(d.bilgi.fifo).toMatchObject({ iadeliKart: iade ? 1 : 0, eksikSatirliKart: iade ? 0 : 1, tamKart: 0, kismiKart: 0, karsilanmayanKart: 0 });
    expect(uyari(d)).toContain('1 stoklu kartta FIFO hesaplanmadı (önceki alışlarla karşılanmayan ya da okunamayan alış iadesi, ya da okunamayan alış satırı).');
  });

  it('iade VE okunamayan satır birlikte: not okunamayan satırınki, kart yalnız `eksikSatirliKart`; FIFO notu mevcut notların SONUNDA', () => {
    const d = tekKart(10, [SAGLAM, satis('K', '2026-05-01', 1, 10, { sth_normal_iade: 1 }), fatura('2026-05-01', 2, 5, 100, { sth_tarih: '' })]);
    expect(d.satirlar[0].not).toBe(`dönem başı hesaplanamadı: 1 sınıflandırılmayan hareket · ${EKSIK_NOTU}`);
    expect(d.bilgi.fifo).toMatchObject({ iadeliKart: 0, eksikSatirliKart: 1 });
  });

  it('miktarı 0 olan alış satırı yalnız atlanır; evrak tipi 2 ve 1 satırları FIFO\'yu kapatmaz; iptal satırı ne katman ne kapatma', () => {
    const d = tekKart(10, [
      SAGLAM,
      fatura('2026-07-01', 4, 0, 90),
      { sth_stok_kod: 'K', sth_tarih: '2026-07-02', sth_tip: 2, sth_evraktip: 2, sth_miktar: 4, sth_tutar: 0 },
      { sth_stok_kod: 'K', sth_tarih: '2026-07-03', sth_tip: 0, sth_evraktip: 1, sth_miktar: 4, sth_tutar: 0 },
      fatura('2026-07-04', 5, 10, 9000, { sth_iptal: 1 }),
      satis('K', '2026-07-05', 1, 10, { sth_normal_iade: 1, sth_iptal: true }),
      fatura('2026-07-06', 6, 5, -1, { sth_iptal: 1 }),
    ]);
    expect(d.satirlar[0]).toMatchObject({ fifoKarsilanan: 10, fifoDegeri: 100, fifoKatmanlari: 'A-3 (2026-06-01): 10 × 10' });
    expect(d.satirlar[0].not).not.toContain('FIFO');
    expect(d.bilgi.fifo).toMatchObject({ tamKart: 1, iadeliKart: 0, eksikSatirliKart: 0 });
  });

  it('bedelsiz (net 0) satır katmandır', () => {
    const d = tekKart(8, [fatura('2026-05-01', 1, 5, 500), fatura('2026-06-01', 2, 5, 0)]);
    expect(d.satirlar[0]).toMatchObject({ fifoKarsilanan: 8, fifoDegeri: 300, fifoBirimMaliyet: 37.5,
      fifoKatmanlari: 'A-2 (2026-06-01): 5 × 0 | A-1 (2026-05-01): 3 × 100' });
  });

  it('negatif, sıfır ve okunamayan miktar: FIFO alanları null / boş, sayaçlara girmez', () => {
    for (const miktar of [-2, 0, null]) {
      const d = tekKart(miktar, [SAGLAM, satis('K', '2026-05-01', 1, 10, { sth_normal_iade: 1 })]);
      expect(d.satirlar[0], String(miktar)).toMatchObject(FIFO_BOS);
      expect(d.satirlar[0].not).not.toContain('FIFO');
      expect(d.bilgi.fifo).toMatchObject({ tamKart: 0, kismiKart: 0, karsilanmayanKart: 0, iadeliKart: 0, eksikSatirliKart: 0 });
    }
  });

  it('geçmiş yıl istense de FIFO bugünkü miktarı bütün yılların katmanlarıyla hesaplar; uyarı yeni metinle', () => {
    const d = tekKart(30, UC, {}, { yil: 2025 });
    expect(d.satirlar[0]).toMatchObject({ fifoKarsilanan: 30, fifoDegeri: 3750 });
    expect(d.bilgi.uyarilar).toContain('Bugünkü miktar ve stok değeri BUGÜNÜN durumudur (31.12.2025 değil); 2025 sonrasının hareketleri dönem başını geri sarmak ve FIFO katmanları için okundu; FIFO sütunları da BUGÜNÜNDÜR.');
  });

  it('en çok beş katman yazılır, fazlası sayıyla', () => {
    const d = tekKart(7, [1, 2, 3, 4, 5, 6, 7].map(n => fatura(`2026-05-0${n}`, n, 1, 10)));
    expect(d.satirlar[0].fifoKatmanlari).toBe('A-7 (2026-05-07): 1 × 10 | A-6 (2026-05-06): 1 × 10 | A-5 (2026-05-05): 1 × 10 | A-4 (2026-05-04): 1 × 10 | A-3 (2026-05-03): 1 × 10 | … +2 katman');
  });

  it('kayan nokta: miktar 1, on bir ayrı faturada 0,1\'lik katman → tam, on katman kullanılır', () => {
    const d = tekKart(1, Array.from({ length: 11 }, (_, i) => fatura('2026-05-01', i + 1, 0.1, 1)));
    expect(d.satirlar[0]).toMatchObject({ fifoKarsilanan: 1, fifoDegeri: 10, fifoBirimMaliyet: 10 });
    expect(d.satirlar[0].fifoKatmanlari.endsWith(' | … +5 katman')).toBe(true);
    expect(d.bilgi.fifo).toMatchObject({ tamKart: 1, kismiKart: 0 });
  });

  it('birim maliyet yuvarlanmamış değerden bölünür', () => {
    const d = tekKart(0.01, [fatura('2026-05-01', 1, 10000, 12345)]);
    expect(d.satirlar[0]).toMatchObject({ fifoKarsilanan: 0.01, fifoDegeri: 0.01, fifoBirimMaliyet: 1.2345 });
  });

  it('aynı kodlu iki kart aynı katmanları AYRI AYRI kullanır; sayaç kart satırı başına artar', () => {
    const d = stokMaliyetDokumu(girdi({ kartlar: [{ sku: 'K', stockLevel: 8 }, { sku: 'K', stockLevel: 8 }], hareketler: [fatura('2026-05-01', 1, 4, 40), fatura('2026-05-01', 1, 6, 60)] }));
    expect(d.satirlar.map(s => s.fifoKarsilanan)).toEqual([8, 8]);
    expect(d.satirlar.map(s => s.fifoKatmanlari)).toEqual(['A-1 (2026-05-01): 8 × 10', 'A-1 (2026-05-01): 8 × 10']);
    expect(d.bilgi.fifo).toMatchObject({ tamKart: 2, tamDeger: 160 });
  });
});

// ── SK20–SK24: alış iadesi en yakın tarihli alıştan düşülür (28.12.2026) ───────────────────────────────────────────────────────
describe('SK20–SK24 · alış iadesi olan kartta FIFO', () => {
  /** Alış iadesi: 4 / çıkış / iade 1. */
  const iade = (tarih: string, miktar: number, ek: Record<string, unknown> = {}) => satis('K', tarih, miktar, miktar * 10, { sth_normal_iade: 1, ...ek });
  const dusuldu = (n: number) => `alış iadesi en yakın tarihli alıştan düşüldü (varsayım): ${n}`;
  const KARSILANMIYOR = 'alış iadesi önceki alışlarla karşılanmıyor: FIFO katmanı belirsiz';
  const OKUNAMAYAN_IADE = 'okunamayan alış iadesi satırı var: FIFO katmanı belirsiz';
  const DUSUM_UYARISI = '1 stoklu kartta alış iadesi, iade tarihinden önceki (aynı gün dâhil) en yakın tarihli alış faturalarından geriye doğru düşüldü (iadenin hangi faturaya ait olduğu kayıtta yok: varsayımdır).';
  const HESAPLANMADI = 'stoklu kartta FIFO hesaplanmadı';

  it('1 · tek katman, sonraki tarihli iade: katman küçülür, not ve uyarı varsayımı söyler', () => {
    const d = tekKart(10, [fatura('2026-03-01', 1, 20, 2000), iade('2026-04-01', 5)]);
    expect(d.satirlar[0]).toMatchObject({ fifoKarsilanan: 10, fifoDegeri: 1000, fifoBirimMaliyet: 100, fifoKatmanlari: 'A-1 (2026-03-01): 10 × 100', not: dusuldu(5) });
    expect(tekKart(20, [fatura('2026-03-01', 1, 20, 2000), iade('2026-04-01', 5)]).satirlar[0]).toMatchObject({ fifoKarsilanan: 15, fifoKatmanlari: 'A-1 (2026-03-01): 15 × 100' });
    expect(d.bilgi.fifo).toMatchObject({ tamKart: 1, tamDeger: 1000, iadeDusulenKart: 1, iadeliKart: 0, eksikSatirliKart: 0 });
    expect(d.bilgi.uyarilar).toContain(DUSUM_UYARISI);
    expect(uyari(d)).not.toContain(HESAPLANMADI);
  });

  it('2 · iade iki katmanın arasında: yalnız önceki katman küçülür', () => {
    const d = tekKart(11, [fatura('2026-01-10', 1, 10, 1000), iade('2026-03-01', 4), fatura('2026-06-01', 2, 5, 750)]);
    expect(d.satirlar[0]).toMatchObject({ fifoKarsilanan: 11, fifoDegeri: 1350, fifoKatmanlari: 'A-2 (2026-06-01): 5 × 150 | A-1 (2026-01-10): 6 × 100', not: dusuldu(4) });
    expect(d.bilgi.fifo).toMatchObject({ tamKart: 1, iadeDusulenKart: 1, iadeliKart: 0 });
    expect(d.bilgi.uyarilar).toContain(DUSUM_UYARISI);
  });

  it('3 · iade en yakın katmanı aşar: o katman biter, kalan bir önceki katmandan düşer', () => {
    const d = tekKart(7, [fatura('2026-01-10', 1, 10, 1000), fatura('2026-03-01', 2, 5, 600), iade('2026-04-01', 8)]);
    expect(d.satirlar[0]).toMatchObject({ fifoKarsilanan: 7, fifoDegeri: 700, fifoKatmanlari: 'A-1 (2026-01-10): 7 × 100', not: dusuldu(8) });
    expect(d.bilgi.fifo).toMatchObject({ tamKart: 1, iadeDusulenKart: 1, iadeliKart: 0 });
    expect(d.bilgi.uyarilar).toContain(DUSUM_UYARISI);
  });

  it('4 · aynı gün tarihli katman adaydır; bir gün sonraki katman aday değildir', () => {
    const ayni = tekKart(3, [fatura('2026-05-01', 1, 5, 500), iade('2026-05-01', 2)]);
    expect(ayni.satirlar[0]).toMatchObject({ fifoKatmanlari: 'A-1 (2026-05-01): 3 × 100', not: dusuldu(2) });
    expect(ayni.bilgi.fifo).toMatchObject({ tamKart: 1, iadeDusulenKart: 1, iadeliKart: 0 });
    const sonraki = tekKart(3, [fatura('2026-05-02', 1, 5, 500), iade('2026-05-01', 2)]);
    expect(sonraki.satirlar[0]).toMatchObject({ ...FIFO_BOS, not: KARSILANMIYOR });
    expect(sonraki.bilgi.fifo).toMatchObject({ tamKart: 0, iadeDusulenKart: 0, iadeliKart: 1 });
    expect(uyari(sonraki)).toContain(`1 ${HESAPLANMADI}`);
    expect(uyari(sonraki)).not.toContain('geriye doğru düşüldü (iadenin');
  });

  it('5 · aday katmanları örtüşen iki iade: hareket sırası sonucu değiştirmez', () => {
    const [a1, a2, a3] = [fatura('2026-01-10', 1, 10, 1000), fatura('2026-03-10', 2, 6, 720), fatura('2026-06-10', 3, 4, 600)];
    const [i1, i2] = [iade('2026-04-01', 3), iade('2026-07-01', 6)];
    for (const h of [[a1, a2, a3, i1, i2], [i2, i1, a3, a2, a1], [a2, i2, a1, i1, a3], [i1, a3, i2, a1, a2]]) {
      const d = tekKart(11, h);
      expect(d.satirlar[0]).toMatchObject({ fifoKarsilanan: 11, fifoDegeri: 1120, fifoKatmanlari: 'A-2 (2026-03-10): 1 × 120 | A-1 (2026-01-10): 10 × 100', not: dusuldu(9) });
      expect(d.bilgi.fifo).toMatchObject({ tamKart: 1, tamDeger: 1120, iadeDusulenKart: 1, iadeliKart: 0 });
      expect(d.bilgi.uyarilar).toContain(DUSUM_UYARISI);
    }
  });

  it('6 · iade önceki alışların toplamını aşar: FIFO hesaplanmaz', () => {
    const d = tekKart(10, [fatura('2026-01-10', 1, 5, 500), fatura('2026-06-01', 2, 20, 2000), iade('2026-03-01', 6)]);
    expect(d.satirlar[0]).toMatchObject({ ...FIFO_BOS, not: KARSILANMIYOR });
    expect(d.bilgi.fifo).toMatchObject({ tamKart: 0, kismiKart: 0, karsilanmayanKart: 0, iadeliKart: 1, iadeDusulenKart: 0 });
    // Başka notu olan kartta FIFO notu SONA eklenir (SK21).
    const notlu = tekKart(10, [fatura('2026-06-01', 2, 20, 2000), iade('2026-03-01', 6)], { costCurrency: 'USD' });
    expect(notlu.satirlar[0].not).toBe(`kart maliyeti USD: TL stok değerine girmedi · ${KARSILANMIYOR}`);
    expect(uyari(d)).toContain(`1 ${HESAPLANMADI}`);
  });

  it.each([
    ['miktarı boş', iade('2026-04-01', 2, { sth_miktar: null })],
    ['miktarı eksi', iade('2026-04-01', -2)],
    ['tarihi boş', iade('2026-04-01', 2, { sth_tarih: '' })],
    ['tarihi başka biçimde', iade('2026-04-01', 2, { sth_tarih: '10.02.2026' })],
  ])('7 · okunamayan iade (%s) kartı kapatır', (_ad, satir) => {
    const d = tekKart(10, [fatura('2026-03-01', 1, 20, 2000), satir]);
    expect(d.satirlar[0]).toMatchObject(FIFO_BOS);
    expect(d.satirlar[0].not.endsWith(OKUNAMAYAN_IADE)).toBe(true);
    expect(d.bilgi.fifo).toMatchObject({ tamKart: 0, iadeliKart: 1, eksikSatirliKart: 0, iadeDusulenKart: 0 });
    expect(uyari(d)).toContain(`1 ${HESAPLANMADI}`);
  });

  it('7 · miktarı 0 olan iade yalnız atlanır (tarihi boş olsa da)', () => {
    const d = tekKart(10, [fatura('2026-03-01', 1, 20, 2000), iade('2026-04-01', 0), iade('2026-04-01', 0, { sth_tarih: '' })]);
    expect(d.satirlar[0]).toMatchObject({ fifoKarsilanan: 10, fifoDegeri: 1000 });
    expect(d.satirlar[0].not).not.toContain('FIFO');
    expect(d.satirlar[0].not).not.toContain('varsayım');
    expect(d.bilgi.fifo).toMatchObject({ tamKart: 1, iadeliKart: 0, iadeDusulenKart: 0 });
    expect(uyari(d)).not.toContain('alış iadesi');
  });

  it('8 · iptal işaretli iade yok sayılır', () => {
    const d = tekKart(10, [fatura('2026-03-01', 1, 20, 2000), iade('2026-04-01', 15, { sth_iptal: 1 }), iade('2026-04-01', 2, { sth_iptal: true, sth_tarih: '' })]);
    expect(d.satirlar[0]).toMatchObject({ fifoKarsilanan: 10, fifoKatmanlari: 'A-1 (2026-03-01): 10 × 100' });
    expect(d.satirlar[0].not).not.toContain('varsayım');
    expect(d.bilgi.fifo).toMatchObject({ tamKart: 1, iadeliKart: 0, iadeDusulenKart: 0 });
    expect(uyari(d)).not.toContain('geriye doğru düşüldü (iadenin');
  });

  it('9 · okunamayan alış satırı iadeden önce gelir', () => {
    const bozukAlis = fatura('2026-05-01', 2, 5, -500);
    for (const satir of [iade('2026-04-01', 5), iade('2026-04-01', 5, { sth_miktar: null })]) {
      const d = tekKart(10, [fatura('2026-03-01', 1, 20, 2000), bozukAlis, satir]);
      expect(d.satirlar[0]).toMatchObject(FIFO_BOS);
      expect(d.satirlar[0].not.endsWith(EKSIK_NOTU)).toBe(true);
      expect(d.satirlar[0].not).not.toContain('alış iadesi');
      expect(d.bilgi.fifo).toMatchObject({ eksikSatirliKart: 1, iadeliKart: 0, iadeDusulenKart: 0 });
      expect(uyari(d)).toContain(`1 ${HESAPLANMADI}`);
    }
  });

  it('10 · birleşik katman bir bütün olarak küçülür; birim net korunur', () => {
    const d = tekKart(2, [fatura('2026-05-01', 8, 1, 100), fatura('2026-05-01', 8, 3, 600), iade('2026-06-01', 2)]);
    expect(d.satirlar[0]).toMatchObject({ fifoKarsilanan: 2, fifoDegeri: 350, fifoBirimMaliyet: 175, fifoKatmanlari: 'A-8 (2026-05-01): 2 × 175', not: dusuldu(2) });
    expect(d.bilgi.fifo).toMatchObject({ tamKart: 1, iadeDusulenKart: 1, iadeliKart: 0 });
    expect(d.bilgi.uyarilar).toContain(DUSUM_UYARISI);
  });

  it('11 · ondalık miktar: kayan nokta artığı iadeyi «karşılanmıyor» yapmaz', () => {
    const d = tekKart(3, [fatura('2026-01-10', 1, 0.1, 1), fatura('2026-03-01', 2, 0.7, 7), iade('2026-04-01', 0.8)]);
    expect(d.satirlar[0]).toMatchObject({ fifoKarsilanan: 0, fifoDegeri: null, fifoKatmanlari: '', not: dusuldu(0.8) });
    expect(d.bilgi.fifo).toMatchObject({ karsilanmayanKart: 1, iadeliKart: 0, iadeDusulenKart: 1 });
    expect(d.bilgi.uyarilar).toContain(DUSUM_UYARISI);
  });

  it('12 · geçmiş yılın iadesi geçmiş yılın katmanından düşer; istenen dönem yılı sonucu değiştirmez', () => {
    const h = [fatura('2024-03-01', 1, 10, 1000), iade('2024-04-01', 4), fatura('2026-02-01', 2, 5, 1000)];
    for (const yil of [2025, 2026]) {
      const d = tekKart(11, h, {}, { yil });
      expect(d.satirlar[0], String(yil)).toMatchObject({ fifoDegeri: 1600, fifoKatmanlari: 'A-2 (2026-02-01): 5 × 200 | A-1 (2024-03-01): 6 × 100' });
      expect(d.satirlar[0].not.endsWith(dusuldu(4))).toBe(true);
      expect(d.bilgi.fifo).toMatchObject({ tamKart: 1, iadeDusulenKart: 1, iadeliKart: 0, enEskiAlisTarihi: '2024-03-01' });
      expect(d.bilgi.uyarilar).toContain(DUSUM_UYARISI);
    }
  });

  it('13 · bütün katmanlar iadeyle biter, stok var (devir): karşılanmayan, değer yok, kart iadesi düşülen sayılır', () => {
    const d = tekKart(3, [fatura('2026-03-01', 1, 5, 500), iade('2026-04-01', 5)]);
    expect(d.satirlar[0]).toMatchObject({ fifoKarsilanan: 0, fifoDegeri: null, fifoBirimMaliyet: null, fifoKatmanlari: '', not: dusuldu(5) });
    expect(d.bilgi.fifo).toMatchObject({ karsilanmayanKart: 1, iadeDusulenKart: 1, iadeliKart: 0, tamKart: 0, kismiKart: 0, enEskiAlisTarihi: '2026-03-01' });
    expect(d.bilgi.uyarilar).toContain(DUSUM_UYARISI);
  });

  it('14 · iadesi düşülen kart yöntem sınamasına girmez; aynı veri iadesiz girer', () => {
    const iki = [fatura('2026-03-01', 1, 10, 1000), fatura('2026-06-01', 2, 10, 2000)];
    const kart = { costPrice: 200, mikroMaliyet: 200 };
    const d = tekKart(10, [...iki, iade('2026-07-01', 1)], kart);
    expect(d.satirlar[0]).toMatchObject({ fifoKatmanlari: 'A-2 (2026-06-01): 9 × 200 | A-1 (2026-03-01): 1 × 100', not: dusuldu(1) });
    expect(d.bilgi.fifo).toMatchObject({ tamKart: 1, iadeDusulenKart: 1 });
    expect(d.bilgi.yontemSinamasi.sinanan).toBe(0);
    expect(d.bilgi.uyarilar).toContain(DUSUM_UYARISI);
    expect(tekKart(10, iki, kart).bilgi.yontemSinamasi.sinanan).toBe(1);
  });

  it('15 · aynı kodlu iki kart satırı aynı küçültülmüş sonucu verir', () => {
    const d = stokMaliyetDokumu(girdi({ kartlar: [{ sku: 'K', stockLevel: 8 }, { sku: 'K', stockLevel: 8 }],
      hareketler: [fatura('2026-05-01', 1, 4, 40), fatura('2026-05-01', 1, 6, 60), iade('2026-06-01', 3)] }));
    expect(d.satirlar.map(s => s.fifoKatmanlari)).toEqual(['A-1 (2026-05-01): 7 × 10', 'A-1 (2026-05-01): 7 × 10']);
    expect(d.satirlar.map(s => s.not.endsWith(dusuldu(3)))).toEqual([true, true]);
    expect(d.bilgi.fifo).toMatchObject({ kismiKart: 2, kismiDeger: 140, iadeDusulenKart: 2, iadeliKart: 0 });
    expect(uyari(d)).toContain('2 stoklu kartta alış iadesi, iade tarihinden önceki');
  });

  it('16 · beş sayacın toplamı stokluKart; iadesi düşülen kart bu toplamın dışında ayrıca sayılır', () => {
    const a = (kod: string, miktar: number, tutar: number) => alis(kod, '2026-03-01', miktar, tutar, { sth_vergi: tutar * 0.2, sth_evrakno_sira: 1 });
    const ia = (kod: string, miktar: number) => satis(kod, '2026-04-01', miktar, miktar * 10, { sth_normal_iade: 1 });
    const d = stokMaliyetDokumu(girdi({
      kartlar: ['TAM', 'TAM-IADE', 'IADE', 'EKSIK', 'KISMI-IADE', 'YOK-IADE'].map(sku => ({ sku, stockLevel: 4 })),
      hareketler: [
        a('TAM', 4, 40), a('TAM-IADE', 6, 60), ia('TAM-IADE', 2), a('IADE', 1, 10), ia('IADE', 2), a('EKSIK', 1, -10),
        a('KISMI-IADE', 3, 30), ia('KISMI-IADE', 1), a('YOK-IADE', 2, 20), ia('YOK-IADE', 2),
      ],
    }));
    const f = d.bilgi.fifo;
    expect(f).toMatchObject({ tamKart: 2, kismiKart: 1, karsilanmayanKart: 1, iadeliKart: 1, eksikSatirliKart: 1, iadeDusulenKart: 3 });
    expect(f.tamKart + f.kismiKart + f.karsilanmayanKart + f.iadeliKart + f.eksikSatirliKart).toBe(d.bilgi.stokluKart);
    expect(uyari(d)).toContain(`2 ${HESAPLANMADI}`);
    // Sıra: hesaplanmayan uyarısının HEMEN arkasında iade düşümü uyarısı, ondan sonra öbürleri.
    const i = d.bilgi.uyarilar.findIndex(u => u.includes(HESAPLANMADI));
    expect(d.bilgi.uyarilar[i + 1].startsWith('3 stoklu kartta alış iadesi, iade tarihinden önceki')).toBe(true);
  });

  it('17 · yöntem maddesi iade kuralını varsayım olarak yazar; eski cümle yok', () => {
    const d = tekKart(10, [fatura('2026-03-01', 1, 10, 1000)]);
    const metinler = d.bilgi.yontem.join('\n');
    expect(metinler).toContain('en yeni faturadan geriye doğru dağıtılır. Alış iadesi, iade tarihinden önceki (aynı gün dâhil) en yakın tarihli alış faturasından geriye doğru düşülür (iadenin hangi faturaya ait olduğu kayıtta yok: varsayımdır). Önceki alışlarla karşılanmayan ya da okunamayan alış iadesi olan, ya da okunamayan alış satırı olan kartta hesaplanmaz; devirden kalan');
    expect(metinler).not.toContain('Alış iadesi ya da okunamayan alış satırı olan kartta hesaplanmaz');
    expect(d.bilgi.fifo).toMatchObject({ tamKart: 1, iadeDusulenKart: 0 });
    expect(uyari(d)).not.toContain('alış iadesi');
  });

  it.each([
    ['tutarı boş', { sth_tutar: null }],
    ['iskontosu tutarını aşan', { sth_iskonto1: 999 }],
  ])('18 · %s iade de miktarıyla düşülür', (_ad, ek) => {
    const d = tekKart(10, [fatura('2026-03-01', 1, 20, 2000), iade('2026-04-01', 15, ek)]);
    expect(d.satirlar[0]).toMatchObject({ fifoKarsilanan: 5, fifoDegeri: 500, fifoKatmanlari: 'A-1 (2026-03-01): 5 × 100' });
    expect(d.satirlar[0].not.endsWith(dusuldu(15))).toBe(true);
    expect(d.bilgi.fifo).toMatchObject({ kismiKart: 1, iadeDusulenKart: 1, iadeliKart: 0 });
    expect(d.bilgi.uyarilar).toContain(DUSUM_UYARISI);
  });

  it('19 · katmanlar iadelerden önce bir kez sıralanır: eş katmanlarda iade sırası sonucu değiştirmez', () => {
    const katmanlar = [fatura('2026-05-01', '', 5, 500), fatura('2026-05-01', '', 4, 400)];
    const [bir, uc] = [iade('2026-06-01', 1), iade('2026-06-01', 3)];
    for (const iadeler of [[bir, uc], [uc, bir]]) {
      const d = tekKart(5, [...katmanlar, ...iadeler]);
      expect(d.satirlar[0]).toMatchObject({ fifoKatmanlari: 'A (2026-05-01): 4 × 100 | A (2026-05-01): 1 × 100', not: dusuldu(4) });
      expect(d.bilgi.fifo).toMatchObject({ tamKart: 1, iadeDusulenKart: 1 });
      expect(d.bilgi.uyarilar).toContain(DUSUM_UYARISI);
    }
  });

  it('20 · ondalık iadeler katmanı tam bitirir: artık katman metne girmez, nottaki toplam 4 haneye yuvarlanır', () => {
    const d = tekKart(5, [fatura('2026-01-10', 1, 10, 1000), fatura('2026-03-01', 2, 0.8, 16), iade('2026-04-01', 0.7), iade('2026-04-01', 0.1)]);
    expect(d.satirlar[0]).toMatchObject({ fifoKarsilanan: 5, fifoKatmanlari: 'A-1 (2026-01-10): 5 × 100', not: dusuldu(0.8) });
    expect(d.bilgi.fifo).toMatchObject({ tamKart: 1, iadeDusulenKart: 1, iadeliKart: 0 });
  });

  it('21 · iade düşümü uyarısı KDV doğrulanamayan uyarısından önce gelir', () => {
    const d = tekKart(3, [fatura('2026-03-01', 1, 5, 500, { sth_vergi: null }), iade('2026-04-01', 2)]);
    const i = d.bilgi.uyarilar.indexOf(DUSUM_UYARISI);
    expect(i).toBeGreaterThanOrEqual(0);
    expect(d.bilgi.uyarilar[i + 1]).toBe('1 kartın FIFO değerinde neti KDV ile doğrulanamayan fatura satırı var.');
  });

  it('23 · küçülen katmanın birim netindeki kayan nokta artığı sıralamayı bozmaz', () => {
    // 15 ÷ 5 = 3; 1,7 düşülünce net 9,899… ve birim net 2,9999999999999996 olur. Sıra numarası boş, aynı gün, aynı seri:
    // eşit birim nette miktarı büyük olan katman önce gelir, stok tek parçada karşılanır.
    const d = tekKart(1.5, [fatura('2026-05-01', '', 5, 15), fatura('2026-05-01', '', 1, 3), iade('2026-06-01', 1.7)]);
    expect(d.satirlar[0]).toMatchObject({ fifoKatmanlari: 'A (2026-05-01): 1.5 × 3', fifoDegeri: 4.5, not: dusuldu(1.7) });
  });
  it('22 · stoku olmayan kartta iade sayaca ve uyarıya girmez', () => {
    for (const miktar of [-2, 0, null]) {
      const d = tekKart(miktar, [fatura('2026-03-01', 1, 5, 500), iade('2026-04-01', 2)]);
      expect(d.bilgi.fifo, String(miktar)).toMatchObject({ iadeDusulenKart: 0, iadeliKart: 0 });
      expect(uyari(d)).not.toContain('alış iadesi');
    }
  });
});

describe('SK12 · FIFO toplamları', () => {
  const a = (kod: string, tarih: string, miktar: number, tutar: number, ek: Record<string, unknown> = {}) =>
    alis(kod, tarih, miktar, tutar, { sth_vergi: tutar * 0.2, sth_evrakno_sira: 1, ...ek });

  it('beş kart sayacının toplamı stokluKart; en eski alış tarihi kartsız satırdan da gelir; doğrulanamayan katman sayılır', () => {
    const d = stokMaliyetDokumu(girdi({
      kartlar: [
        { sku: 'TAM', stockLevel: 1.000004 }, { sku: 'KISMI', stockLevel: 5 }, { sku: 'YOK', stockLevel: 0.000001 },
        { sku: 'IADE', stockLevel: 5 }, { sku: 'EKSIK', stockLevel: 5 }, { sku: 'KDVSIZ', stockLevel: 2 }, { sku: 'NEG', stockLevel: -1 },
      ],
      hareketler: [
        a('TAM', '2026-05-01', 1, 10), a('KISMI', '2026-05-01', 2, 20),
        satis('IADE', '2026-05-01', 1, 10, { sth_normal_iade: 1 }), a('EKSIK', '2026-05-01', 1, -10),
        alis('KDVSIZ', '2026-05-01', 2, 30), a('NEG', '2026-05-01', 1, 10), a('KARTSIZ', '2023-02-03', 1, 10),
      ],
    }));
    const f = d.bilgi.fifo;
    expect(f).toEqual({ tamKart: 2, tamDeger: 40, kismiKart: 1, kismiDeger: 20, karsilanmayanKart: 1, iadeliKart: 1, eksikSatirliKart: 1,
      iadeDusulenKart: 0, kdvDogrulanamayanKart: 1, enEskiAlisTarihi: '2023-02-03' });
    expect(f.tamKart + f.kismiKart + f.karsilanmayanKart + f.iadeliKart + f.eksikSatirliKart).toBe(d.bilgi.stokluKart);
    expect(uyari(d)).toContain('1 kartın FIFO değerinde neti KDV ile doğrulanamayan fatura satırı var.');
    expect(d.bilgi.uyarilar.slice(-4).map(u => u.split(' ')[0])).toEqual(['2', '2', '1', '1']);   // eksik karşılanan, hesaplanmayan, KDV, sayım
  });
});

describe('SK13 · Mikro rakamıyla karşılaştırma (ölçüm, hüküm değil)', () => {
  const IKI = [fatura('2026-03-01', 1, 10, 1000), fatura('2026-06-01', 2, 10, 2000)];      // FIFO 200, ortalama 150
  const sina = (cost: number, hareketler = IKI, miktar = 10, kart: Record<string, unknown> = {}) =>
    tekKart(miktar, hareketler, { costPrice: cost, mikroMaliyet: cost, ...kart }).bilgi.yontemSinamasi;
  const SIFIR = { sinanan: 0, fifoyaYakin: 0, ortalamayaYakin: 0, ikisineDe: 0, hicbirine: 0 };

  it('kart maliyeti FIFO\'ya, ortalamaya, hiçbirine ya da ikisine de yakın: her kart tek sayaçta', () => {
    expect(sina(200)).toEqual({ ...SIFIR, sinanan: 1, fifoyaYakin: 1 });
    expect(sina(150)).toEqual({ ...SIFIR, sinanan: 1, ortalamayaYakin: 1 });
    expect(sina(500)).toEqual({ ...SIFIR, sinanan: 1, hicbirine: 1 });
    expect(sina(100.4, [fatura('2026-03-01', 1, 10, 1000), fatura('2026-06-01', 2, 10, 1005)])).toEqual({ ...SIFIR, sinanan: 1, ikisineDe: 1 });
  });

  it('tam sınırdaki fark (1 kuruş) yakın sayılır: kayan nokta artığı sonucu değiştirmez', () => {
    // FIFO 0,50 (en yeni fatura), ortalama 2,75; kart maliyeti 0,51: fark tam 0,01 ama `0.51 - 0.5` kayan noktada kıl payı büyüktür.
    const SINIR = [fatura('2026-03-01', 1, 10, 50), fatura('2026-06-01', 2, 10, 5)];
    expect(sina(0.51, SINIR)).toEqual({ ...SIFIR, sinanan: 1, fifoyaYakin: 1 });
    expect(sina(0.52, SINIR)).toEqual({ ...SIFIR, sinanan: 1, hicbirine: 1 });
  });

  it('tek fiyatlı, damgasız, kısmi ve doğrulanamayan katmanlı (kullanılmasa da) kart SINANMAZ', () => {
    expect(sina(100, [fatura('2026-03-01', 1, 10, 1000), fatura('2026-06-01', 2, 10, 1000)])).toEqual(SIFIR);
    expect(sina(200, IKI, 10, { mikroMaliyet: null })).toEqual(SIFIR);
    expect(sina(200, IKI, 30)).toEqual(SIFIR);
    expect(sina(200, [fatura('2026-01-01', 9, 10, 500, { sth_vergi: null }), ...IKI])).toEqual(SIFIR);
  });

  it('yöntem metni «ölçülmedi» cümlesini korur ve sayıları yazar', () => {
    const d = tekKart(10, IKI, { costPrice: 200, mikroMaliyet: 200 });
    expect(d.bilgi.yontem[0]).toContain('Yöntemin Mikro\'daki adı (FIFO / ağırlıklı ortalama): ölçülmedi.');
    expect(d.bilgi.yontem[0]).toContain('1 kart sınandı; yalnız FIFO birim maliyetine yakın 1, yalnız alış ortalamasına yakın 0, ikisine de yakın 0, hiçbirine yakın olmayan 0.');
    expect(stokMaliyetDokumu(girdi({})).bilgi.yontem[0]).toContain('karşılaştırılabilen kart yok');
    const metinler = d.bilgi.yontem.join('\n');
    expect(metinler).toContain('en yeni faturadan geriye');
    expect(metinler).toContain('«bilinmiyor»');
    expect(metinler).not.toMatch(/yaklaşık/i);
  });
});

describe('SK14 / SK15 · sayım işareti ve dövizli kart', () => {
  const d = stokMaliyetDokumu(girdi({
    kartlar: [
      { sku: 'NEG', stockLevel: -3, costPrice: 10 },
      { sku: 'USD', stockLevel: 4, costPrice: 12.5, costCurrency: 'USD' },
      { sku: 'EUR', stockLevel: 3, costPrice: 2.337, costCurrency: 'EUR' },
      { sku: 'NEG-EUR', stockLevel: -2, costPrice: 3, costCurrency: 'EUR' },
      { sku: 'SIFIR-USD', stockLevel: 0, costPrice: 5, costCurrency: 'USD' },
      { sku: 'OKUNAMAZ-USD', costPrice: 5, costCurrency: 'USD' },
      { sku: 'DAMGALI', stockLevel: 10, costPrice: 20, mikroMaliyet: 20, costCurrency: 'USD' },
      { sku: 'TL', stockLevel: 2, costPrice: 500, costCurrency: 'TL' },
    ],
    hareketler: [alis('SIFIR-USD', '2026-05-01', 1, 5), satis('SIFIR-USD', '2026-06-01', 1, 9), satis('OKUNAMAZ-USD', '2026-06-01', 1, 9)],
  }));
  const kart = (kod: string) => d.satirlar.find(s => s.kod === kod);

  it('neden dizisi ve dövizli alanlar', () => {
    expect(kart('NEG')).toMatchObject({ sayim: ['negatif-stok'], kartParaBirimi: null, kartMaliyeti: null, dovizDegeri: null });
    expect(kart('USD')).toMatchObject({ sayim: ['dovizli-maliyet'], kartParaBirimi: 'USD', kartMaliyeti: 12.5, dovizDegeri: 50 });
    expect(kart('NEG-EUR')).toMatchObject({ sayim: ['negatif-stok', 'dovizli-maliyet'], kartParaBirimi: 'EUR', kartMaliyeti: 3, dovizDegeri: null });
    expect(kart('SIFIR-USD')).toMatchObject({ sayim: [], kartParaBirimi: 'USD', kartMaliyeti: 5, dovizDegeri: null });
    expect(kart('OKUNAMAZ-USD')).toMatchObject({ sayim: ['dovizli-maliyet'], dovizDegeri: null });
    expect(kart('DAMGALI')).toMatchObject({ sayim: [], kartParaBirimi: null, kartMaliyeti: null, dovizDegeri: null });
    expect(kart('TL')).toMatchObject({ sayim: ['dovizli-maliyet'], kartParaBirimi: 'TL', kartMaliyeti: 500, dovizDegeri: 1000 });
  });

  it('sayılacak kart, döviz başına toplam; TL toplamı ve mevcut sayaçlar aynı', () => {
    expect(d.bilgi.sayilacakKart).toBe(6);
    expect(d.bilgi.dovizToplamlari).toEqual({ USD: { kart: 1, deger: 50 }, EUR: { kart: 1, deger: 7.01 }, TL: { kart: 1, deger: 1000 } });
    expect(d.bilgi).toMatchObject({ stokDegeriToplami: 200, dovizMaliyetliKart: 3, negatifStokluKart: 2 });
    expect(uyari(d)).toContain('6 kart sayım için işaretlendi («Sayım» sütunu).');
    expect(kart('USD')?.not).toBe('kart maliyeti USD: TL stok değerine girmedi');
  });
});

describe('SK11 · birleşik katmanın KDV bayrağı ve «tam» eşiği', () => {
  it('aynı faturada bir satır doğrulanamıyorsa birleşik katman doğrulanamamış sayılır (satır sırası fark etmez)', () => {
    for (const vergiler of [[null, 200], [200, null]]) {
      const d = tekKart(20, vergiler.map(v => fatura('2026-05-01', 1, 10, 1000, { sth_vergi: v })));
      expect(d.bilgi.fifo).toMatchObject({ tamKart: 1, kdvDogrulanamayanKart: 1 });
    }
  });

  it('binde birlik eksik bile «tam» değil «kısmi»dir', () => {
    const d = tekKart(10.005, [fatura('2026-05-01', 1, 10, 1000)]);
    expect(d.bilgi.fifo).toMatchObject({ tamKart: 0, kismiKart: 1 });
    expect(d.satirlar[0]).toMatchObject({ fifoKarsilanan: 10 });
  });
});
