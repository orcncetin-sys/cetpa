// @vitest-environment jsdom
/**
 * stokMaliyetCsv.indir.test.ts — `stokMaliyetDokumuIndir` (08.12.2026, SK8 / SK9): TEK dosya iner (tek tıklama = tek indirme; tarayıcı
 * aynı tıklamadaki ikinci dosyayı izne bağlar), UTF-8 BOM ile başlar (BOM'suz CSV'de Excel Türkçe karakteri bozar) ve içeriği
 * `stokMaliyetDokumuCsv` çıktısıdır (üstte Bilgi, altta satırlar). Ekran testi bu işlevi sahteler; gerçek indirme burada sınanır.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { stokMaliyetDokumuCsv, stokMaliyetDokumuIndir, type StokDokumu } from './stokMaliyetCsv';

const DOKUM: StokDokumu = {
  depolar: [{ no: '2', ad: 'MERKEZ' }],
  satirlar: [{ kod: 'ÇİM-1', ad: 'Çimento Şap', birim: 'TORBA', grup: 'Yapı', miktar: 4, depoMiktarlari: { '2': 4 }, donemBasiMiktar: 1, birimMaliyet: 10,
    maliyetKaynagi: 'alis-ortalamasi', stokDegeri: 40, donemBasiDegeri: 10, sonAlisFiyati: 11, sonAlisTarihi: '2026-05-01',
    alisMiktari: 3, alisTutari: 33, satisMiktari: 0, satisTutari: 0, not: '', fifoKarsilanan: 3, fifoDegeri: 33, fifoBirimMaliyet: 11,
    fifoKatmanlari: 'A-1 (2026-05-01): 3 × 11', sayim: [], kartParaBirimi: null, kartMaliyeti: null, dovizDegeri: null }],
  bilgi: { okumaZamani: '2026-12-08T09:00:00.000Z', yil: 2026, kartSayisi: 1, dokumdekiKart: 1, stokluKart: 1, negatifStokluKart: 0, maliyetiOlmayanStokluKart: 0,
    dovizMaliyetliKart: 0, kaynagiBelirsizMaliyetliKart: 0, kaynagiBelirsizStokDegeri: 0,
    stokDegeriToplami: 40, donemBasiDegeriToplami: 10, donemBasiHesaplanamayanKart: 0, hareketSayisi: 1, yilIciHareket: 1, evrakTipiDagilimi: { '3': 1 },
    siniflandirilmayanHareket: 0, kartsizHareket: 0, alis: { miktar: 3, tutar: 33 }, satis: { miktar: 0, tutar: 0 }, kaynaklar: [], yontem: [],
    fifo: { tamKart: 0, tamDeger: 0, kismiKart: 1, kismiDeger: 33, karsilanmayanKart: 0, iadeliKart: 0, eksikSatirliKart: 0,
      iadeDusulenKart: 0, kdvDogrulanamayanKart: 0, enEskiAlisTarihi: '2026-05-01' },
    yontemSinamasi: { sinanan: 0, fifoyaYakin: 0, ortalamayaYakin: 0, ikisineDe: 0, hicbirine: 0 }, sayilacakKart: 0, dovizToplamlari: {},
    uyarilar: ['Uyarı Ğ'], kaliciUyariSayisi: 1 },
};
const baytlar = async (b: Blob): Promise<Uint8Array> => new Uint8Array(typeof b.arrayBuffer === 'function' ? await b.arrayBuffer()
  : await new Promise<ArrayBuffer>((tamam, hata) => { const r = new FileReader(); r.onload = () => tamam(r.result as ArrayBuffer); r.onerror = () => hata(r.error); r.readAsArrayBuffer(b); }));

afterEach(() => { vi.restoreAllMocks(); });

describe('stokMaliyetDokumuIndir', () => {
  it('TEK dosya iner (tek `click`): adı günü taşır, UTF-8 BOM ile başlar, içerik Bilgi + satırlar; bağlantı belgede kalmaz', async () => {
    const bloblar: Blob[] = []; const adlar: string[] = [];
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, writable: true, value: (b: Blob) => { bloblar.push(b); return 'blob:sahte'; } });
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, writable: true, value: () => {} });
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) { adlar.push(this.download); });

    stokMaliyetDokumuIndir(DOKUM, '2026-12-08');

    expect(adlar).toEqual(['CETPA_Stok_Maliyet_2026-12-08.csv']);
    expect(bloblar).toHaveLength(1);
    const icerik = await baytlar(bloblar[0]);
    expect([...icerik.slice(0, 3)]).toEqual([0xEF, 0xBB, 0xBF]);            // BOM bayt düzeyinde (`blob.text()` BOM'u yutar)
    const metin = new TextDecoder('utf-8', { ignoreBOM: true }).decode(icerik.slice(3));
    expect(metin).toBe(stokMaliyetDokumuCsv(DOKUM));
    expect(metin).toContain('Uyarı 1,Uyarı Ğ');                             // uyarılar AYNI dosyada
    expect(metin).toContain('ÇİM-1,Çimento Şap');
    expect(document.querySelectorAll('a')).toHaveLength(0);
  });
});
