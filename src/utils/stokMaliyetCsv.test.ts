/**
 * stokMaliyetCsv.test.ts — stok maliyet dökümünün CSV'si (08.12.2026): değer sütununda bilinmeyen «bilinmiyor» (boş ya da 0 değil),
 * açıklama sütununda boşluk kalır (SK16), depo sütunları dökümdeki depolardan, başlıklar yılı taşır, «Bilgi» bölümü toplamları ve
 * uyarıları satır satır yazar. FIFO / sayım / dövizli sütunlar (SK10–SK16), eksik alanlı yanıt (SK18). İnceleme 1 (SK8 / SK9):
 * TEK dosya (üstte Bilgi, altta satırlar), formül koruması, aynı adlı depo, sütun kayması (her hücre kendi alanından).
 */
import { describe, expect, it } from 'vitest';
import Papa from 'papaparse';
import { stokDokumuMu, stokMaliyetBilgiCsv, stokMaliyetDokumuCsv, stokMaliyetSatirlariCsv, type StokDokumu, type StokDokumSatiri } from './stokMaliyetCsv';
import type { StokDokumu as CekirdekDokum } from '../server/rapor/stokMaliyetDokumu';

// Tip eşitliği: istemci kopyası çekirdek tipinden kayarsa `npx tsc --noEmit` kırmızı olur (`vitest` tip denetlemez).
const _a: (c: CekirdekDokum) => StokDokumu = c => c;
const _b: (i: StokDokumu) => CekirdekDokum = i => i;

const DOKUM: StokDokumu = {
  depolar: [{ no: '1', ad: 'HAVALİMANI' }, { no: '2', ad: 'MERKEZ' }],
  satirlar: [
    { kod: 'VITRA-1', ad: 'Vitra Klozet, "Çift" kademeli', birim: 'ADET', grup: 'Vitrifiye', miktar: 30, depoMiktarlari: { '1': 10, '2': 20 },
      donemBasiMiktar: 5, birimMaliyet: 120, maliyetKaynagi: 'mikro-maliyet-listesi', stokDegeri: 3600, donemBasiDegeri: 600,
      sonAlisFiyati: 130, sonAlisTarihi: '2026-06-01', alisMiktari: 50, alisTutari: 5300, satisMiktari: 25, satisTutari: 4500, not: '',
      fifoKarsilanan: 28, fifoDegeri: 3640.5, fifoBirimMaliyet: 130.0179, fifoKatmanlari: 'A-7 (2026-06-01): 20 × 130 | A-3 (2026-02-01): 8 × 130.0625',
      sayim: [], kartParaBirimi: null, kartMaliyeti: null, dovizDegeri: null },
    { kod: 'X-2', ad: 'Bilinmeyenli', birim: '', grup: '', miktar: null, depoMiktarlari: { '2': 4 },
      donemBasiMiktar: null, birimMaliyet: null, maliyetKaynagi: null, stokDegeri: null, donemBasiDegeri: null,
      sonAlisFiyati: null, sonAlisTarihi: null, alisMiktari: 0, alisTutari: 0, satisMiktari: 1, satisTutari: 20, not: 'bugünkü miktar okunamadı',
      fifoKarsilanan: null, fifoDegeri: null, fifoBirimMaliyet: null, fifoKatmanlari: '', sayim: [], kartParaBirimi: null, kartMaliyeti: null, dovizDegeri: null },
  ],
  bilgi: {
    okumaZamani: '2026-12-08T09:00:00.000Z', yil: 2026, kartSayisi: 2507, dokumdekiKart: 2, stokluKart: 1, negatifStokluKart: 0,
    maliyetiOlmayanStokluKart: 0, dovizMaliyetliKart: 0, kaynagiBelirsizMaliyetliKart: 0, kaynagiBelirsizStokDegeri: 0,
    stokDegeriToplami: 3600, donemBasiDegeriToplami: 600, donemBasiHesaplanamayanKart: 1,
    hareketSayisi: 1604, yilIciHareket: 3, evrakTipiDagilimi: { '3': 2, '4': 1 }, siniflandirilmayanHareket: 0, kartsizHareket: 0,
    alis: { miktar: 50, tutar: 5300 }, satis: { miktar: 26, tutar: 4520 },
    fifo: { tamKart: 21, tamDeger: 2100.5, kismiKart: 22, kismiDeger: 2200.5, karsilanmayanKart: 23, iadeliKart: 24, eksikSatirliKart: 25,
      iadeDusulenKart: 27, kdvDogrulanamayanKart: 26, enEskiAlisTarihi: '2024-03-05' },
    yontemSinamasi: { sinanan: 34, fifoyaYakin: 31, ortalamayaYakin: 1, ikisineDe: 2, hicbirine: 0 },
    sayilacakKart: 41, dovizToplamlari: { USD: { kart: 2, deger: 500.25 }, EUR: { kart: 1, deger: 80 } },
    kaynaklar: ['Kaynak A'], yontem: ['Yöntem A', 'Yöntem B'], uyarilar: ['Uyarı A'], kaliciUyariSayisi: 1,
  },
};
const oku = (csv: string): Array<Record<string, string>> => Papa.parse<Record<string, string>>(csv, { header: true }).data;

describe('stok maliyet dökümü CSV', () => {
  it('satırlar: başlıklar yılı ve depoları taşır; değerler birebir; tırnak ve virgül içeren ad bozulmaz', () => {
    const satirlar = oku(stokMaliyetSatirlariCsv(DOKUM));
    expect(Object.keys(satirlar[0])).toEqual([
      'Stok Kodu', 'Stok Adı', 'Birim', 'Grup', 'Bugünkü Miktar', 'Depo: HAVALİMANI', 'Depo: MERKEZ', 'Dönem Başı Miktar (31.12.2025)',
      'Birim Maliyet (KDV hariç)', 'Maliyet Kaynağı', 'Stok Değeri (bugün)', 'FIFO Karşılanan Miktar', 'FIFO Birim Maliyet (karşılanan kısım, KDV hariç)',
      'FIFO Değeri (karşılanan kısım)', 'FIFO Katmanları', 'Dönem Başı Değeri', 'Son Alış Fiyatı (KDV hariç)', 'Son Alış Tarihi',
      '2026 Alış Miktarı', '2026 Alış Tutarı (KDV hariç)', '2026 Satış Miktarı', '2026 Satış Tutarı (KDV hariç)', 'Sayım', 'Dövizli Maliyet', 'Not',
    ]);
    expect(satirlar[0]).toMatchObject({
      'Stok Kodu': 'VITRA-1', 'Stok Adı': 'Vitra Klozet, "Çift" kademeli', 'Bugünkü Miktar': '30', 'Depo: HAVALİMANI': '10', 'Depo: MERKEZ': '20',
      'Dönem Başı Miktar (31.12.2025)': '5', 'Birim Maliyet (KDV hariç)': '120', 'Maliyet Kaynağı': 'Mikro maliyet listesi', 'Stok Değeri (bugün)': '3600',
      'Son Alış Tarihi': '2026-06-01', '2026 Alış Tutarı (KDV hariç)': '5300', '2026 Satış Miktarı': '25',
    });
  });

  it('bilinmeyen değer «bilinmiyor» yazar (0 ya da boş değil); miktarı okunamayan kartın kaydı olmayan depo hücresi de «bilinmiyor»', () => {
    const x = oku(stokMaliyetSatirlariCsv(DOKUM))[1];
    expect([x['Bugünkü Miktar'], x['Depo: HAVALİMANI'], x['Dönem Başı Miktar (31.12.2025)'], x['Birim Maliyet (KDV hariç)'], x['Maliyet Kaynağı'],
      x['Stok Değeri (bugün)'], x['Dönem Başı Değeri'], x['Son Alış Fiyatı (KDV hariç)'], x['Son Alış Tarihi']]).toEqual(Array(9).fill('bilinmiyor'));
    expect(x['Depo: MERKEZ']).toBe('4');
    expect(x['2026 Alış Miktarı']).toBe('0');          // toplam gerçekten 0: sayıdır, boş değil
    expect(x.Not).toBe('bugünkü miktar okunamadı');
  });

  it('bilgi bölümü: toplamlar, dağılım, kaynak / yöntem / uyarı satırları', () => {
    const b = Object.fromEntries(oku(stokMaliyetBilgiCsv(DOKUM)).map(r => [r.Alan, r['Değer']]));
    expect(b).toMatchObject({
      'Okuma zamanı (UTC)': '2026-12-08T09:00:00.000Z', 'Dönem yılı': '2026', 'Stok kartı (toplam)': '2507',
      'Stok değeri bugün (KDV hariç)': '3600', 'Dönem başı stok değeri (31.12.2025; bugünkü birim maliyetle)': '600',
      '2026 alış tutarı (KDV hariç)': '5300', '2026 satış tutarı (KDV hariç)': '4520',
      '2026 içi hareketlerin evrak tipi dağılımı': '3: 2, 4: 1',
      'Kaynak 1': 'Kaynak A', 'Yöntem 1': 'Yöntem A', 'Yöntem 2': 'Yöntem B', 'Uyarı 1': 'Uyarı A',
    });
  });

  it('yanıt sınaması: success + satirlar + depolar + bilgi yoksa döküm DEĞİL (hata gövdesi dosyaya dönüşmez)', () => {
    expect(stokDokumuMu({ success: true, ...DOKUM })).toBe(true);
    expect(stokDokumuMu({ success: false, error: 'x' })).toBe(false);
    expect(stokDokumuMu({ success: true, satirlar: [] })).toBe(false);
    expect(stokDokumuMu(null)).toBe(false);
  });
});

describe('stok maliyet dökümü CSV · sütun kayması (her hücre kendi alanından)', () => {
  it('satır: 25 sütunun TAMAMI birebir (her alan ayrı değer taşır)', () => {
    expect(oku(stokMaliyetSatirlariCsv(DOKUM))[0]).toEqual({
      'Stok Kodu': 'VITRA-1', 'Stok Adı': 'Vitra Klozet, "Çift" kademeli', 'Birim': 'ADET', 'Grup': 'Vitrifiye', 'Bugünkü Miktar': '30',
      'Depo: HAVALİMANI': '10', 'Depo: MERKEZ': '20', 'Dönem Başı Miktar (31.12.2025)': '5', 'Birim Maliyet (KDV hariç)': '120',
      'Maliyet Kaynağı': 'Mikro maliyet listesi', 'Stok Değeri (bugün)': '3600', 'FIFO Karşılanan Miktar': '28',
      'FIFO Birim Maliyet (karşılanan kısım, KDV hariç)': '130.0179', 'FIFO Değeri (karşılanan kısım)': '3640.5',
      'FIFO Katmanları': 'A-7 (2026-06-01): 20 × 130 | A-3 (2026-02-01): 8 × 130.0625', 'Dönem Başı Değeri': '600', 'Son Alış Fiyatı (KDV hariç)': '130',
      'Son Alış Tarihi': '2026-06-01', '2026 Alış Miktarı': '50', '2026 Alış Tutarı (KDV hariç)': '5300', '2026 Satış Miktarı': '25',
      '2026 Satış Tutarı (KDV hariç)': '4500', 'Sayım': '', 'Dövizli Maliyet': '', 'Not': '',
    });
  });

  it('bilgi: bütün satırlar birebir (sayaçların her biri ayrı değer)', () => {
    const AYRIK: StokDokumu = { ...DOKUM, bilgi: { ...DOKUM.bilgi, dokumdekiKart: 181, stokluKart: 97, negatifStokluKart: 7, maliyetiOlmayanStokluKart: 3,
      dovizMaliyetliKart: 11, kaynagiBelirsizMaliyetliKart: 13, kaynagiBelirsizStokDegeri: 1700.25,
      donemBasiHesaplanamayanKart: 4, yilIciHareket: 9, siniflandirilmayanHareket: 6, kartsizHareket: 8 } };
    expect(Object.fromEntries(oku(stokMaliyetBilgiCsv(AYRIK)).map(r => [r.Alan, r['Değer']]))).toEqual({
      'Okuma zamanı (UTC)': '2026-12-08T09:00:00.000Z', 'Dönem yılı': '2026', 'Stok kartı (toplam)': '2507',
      'Dökümdeki kart (miktarı sıfır olmayan ya da yıl içinde hareketli)': '181', 'Stoklu kart': '97', 'Negatif stoklu kart': '7',
      'Stoklu olup birim maliyeti olmayan kart': '3', 'Maliyeti TL dışı stoklu kart (stok değerine girmedi)': '11',
      'Stok değeri bugün (KDV hariç)': '3600',
      "Maliyeti Mikro'dan doğrulanmayan kart (stok değerinin içinde)": '13', "Maliyeti Mikro'dan doğrulanmayan kartların stok değeri": '1700.25',
      'FIFO tam karşılanan stoklu kart': '21', 'FIFO tam karşılanan kartların FIFO değeri (KDV hariç)': '2100.5',
      'FIFO kısmi karşılanan stoklu kart': '22', 'FIFO kısmi karşılanan kartlarda karşılanan kısmın değeri (KDV hariç)': '2200.5',
      'FIFO karşılanmayan stoklu kart': '23', 'FIFO hesaplanmayan stoklu kart: karşılanmayan ya da okunamayan alış iadesi': '24',
      'FIFO hesaplanmayan stoklu kart: okunamayan alış satırı': '25', 'Alış iadesi en yakın tarihli alıştan düşülen stoklu kart (varsayım)': '27',
      'Neti KDV ile doğrulanamayan katman kullanan stoklu kart': '26',
      'Aynadaki en eski alış faturası tarihi': '2024-03-05',
      'Mikro maliyeti sınaması: sınanan kart': '34', 'Mikro maliyeti sınaması: yalnız FIFO birim maliyetine yakın': '31',
      'Mikro maliyeti sınaması: yalnız alış ortalamasına yakın': '1', 'Mikro maliyeti sınaması: ikisine de yakın': '2',
      'Mikro maliyeti sınaması: hiçbirine yakın olmayan': '0', 'Sayım için işaretlenen kart': '41',
      "Dövizli stok toplamı (USD; TL'ye çevrilmedi)": 'USD: 2 kart, toplam 500.25', "Dövizli stok toplamı (EUR; TL'ye çevrilmedi)": 'EUR: 1 kart, toplam 80',
      'Dönem başı stok değeri (31.12.2025; bugünkü birim maliyetle)': '600', 'Dönem başı hesaplanamayan kart': '4',
      '2026 alış miktarı': '50', '2026 alış tutarı (KDV hariç)': '5300', '2026 satış miktarı': '26', '2026 satış tutarı (KDV hariç)': '4520',
      'Stok hareketi (aynadaki toplam)': '1604', '2026 içi hareket': '9', '2026 içi hareketlerin evrak tipi dağılımı': '3: 2, 4: 1',
      'Sınıflandırılmayan hareket': '6', 'Stok kartı bulunamayan hareket': '8',
      'Kaynak 1': 'Kaynak A', 'Yöntem 1': 'Yöntem A', 'Yöntem 2': 'Yöntem B', 'Uyarı 1': 'Uyarı A',
    });
  });

  it('maliyet kaynağı adları: üç kaynağın üçü de ayrı etiket (Mikro etiketi doğrulanmayan karta verilmez)', () => {
    const kaynaklar = (['mikro-maliyet-listesi', 'kart-belirsiz', 'alis-ortalamasi'] as const).map(k =>
      oku(stokMaliyetSatirlariCsv({ ...DOKUM, satirlar: [{ ...DOKUM.satirlar[0], maliyetKaynagi: k }] }))[0]['Maliyet Kaynağı']);
    expect(kaynaklar).toEqual(['Mikro maliyet listesi', "Stok kartı (Mikro'dan doğrulanmadı)", 'Yıl içi alış ortalaması']);
  });
});

describe('stok maliyet dökümü CSV · SK8: formül koruması, tek dosya, aynı adlı depo', () => {
  it('formül koruması: =, +, -, @ ile başlayan METİN hücresi kesme işaretiyle başlar (Excel formül saymaz); sayı hücresi dokunulmaz', () => {
    const d: StokDokumu = {
      ...DOKUM,
      satirlar: [
        { ...DOKUM.satirlar[0], kod: '=HYPERLINK("http://x.test/?"&A2,"VITRA")', ad: '+GF+ PVC BORU', miktar: -5 },
        { ...DOKUM.satirlar[0], kod: '@KOD', ad: '-5 DERECE ANTİFRİZ' },
      ],
      bilgi: { ...DOKUM.bilgi, uyarilar: ['=1+1'] },
    };
    const [a, b] = oku(stokMaliyetSatirlariCsv(d));
    expect([a['Stok Kodu'], a['Stok Adı'], b['Stok Kodu'], b['Stok Adı']])
      .toEqual([`'=HYPERLINK("http://x.test/?"&A2,"VITRA")`, `'+GF+ PVC BORU`, `'@KOD`, `'-5 DERECE ANTİFRİZ`]);
    expect(a['Bugünkü Miktar']).toBe('-5');   // sayı: eksi miktar olduğu gibi (kesme YOK)
    const bilgi = Object.fromEntries(oku(stokMaliyetBilgiCsv(d)).map(r => [r.Alan, r['Değer']]));
    expect(bilgi['Uyarı 1']).toBe(`'=1+1`);
  });

  it('tek dosya: üstte «Bilgi» (Alan / Değer, uyarılar dâhil), BOŞ SATIR, altta kart satırları; iki parça ayrı üreticilerle birebir', () => {
    const parcalar = stokMaliyetDokumuCsv(DOKUM).split('\r\n\r\n');
    expect(parcalar).toHaveLength(2);
    expect(parcalar[0]).toBe(stokMaliyetBilgiCsv(DOKUM));
    expect(parcalar[1]).toBe(stokMaliyetSatirlariCsv(DOKUM));
    expect(parcalar[0].startsWith('Alan,Değer\r\n')).toBe(true);
    expect(parcalar[0]).toContain('Uyarı 1,Uyarı A');
    expect(parcalar[1].startsWith('Stok Kodu,Stok Adı,')).toBe(true);
  });

  it('aynı adlı iki depo ayrı sütundur (başlığa depo no eklenir); miktar kaybolmaz; çakışmayan depo başlığı AYNI kalır', () => {
    const d: StokDokumu = { ...DOKUM, depolar: [{ no: '1', ad: 'MERKEZ' }, { no: '4', ad: 'MERKEZ' }, { no: '7', ad: 'ŞUBE' }],
      satirlar: [{ ...DOKUM.satirlar[0], miktar: 10, depoMiktarlari: { '1': 6, '4': 3, '7': 1 } }] };
    const p = Papa.parse<Record<string, string>>(stokMaliyetSatirlariCsv(d), { header: true });
    expect((p.meta.fields ?? []).filter(f => f.startsWith('Depo: '))).toEqual(['Depo: MERKEZ (no 1)', 'Depo: MERKEZ (no 4)', 'Depo: ŞUBE']);
    expect([p.data[0]['Depo: MERKEZ (no 1)'], p.data[0]['Depo: MERKEZ (no 4)'], p.data[0]['Depo: ŞUBE']]).toEqual(['6', '3', '1']);
  });
});

/** Değer sütunları (SK16): boş KALMAZ. Açıklama sütunları: boş = yazılacak bir şey yok. */
const ACIKLAMA_SUTUNLARI = ['Stok Kodu', 'Stok Adı', 'Birim', 'Grup', 'FIFO Katmanları', 'Sayım', 'Dövizli Maliyet', 'Not'];
const satir = (ek: Partial<StokDokumSatiri>): StokDokumSatiri => ({ ...DOKUM.satirlar[1], not: '', ...ek });
const DEPOLAR = [{ no: '1', ad: 'HAVALİMANI' }, { no: '2', ad: 'MERKEZ' }, { no: '__devir', ad: 'Devir (depo belirsiz)' }];
const yaz = (...satirlar: StokDokumSatiri[]): Array<Record<string, string>> => oku(stokMaliyetSatirlariCsv({ ...DOKUM, depolar: DEPOLAR, satirlar }));
const depolari = (r: Record<string, string>): string[] => [r['Depo: HAVALİMANI'], r['Depo: MERKEZ'], r['Depo: Devir (depo belirsiz)']];
const FIFO_HUCRELERI = ['FIFO Karşılanan Miktar', 'FIFO Birim Maliyet (karşılanan kısım, KDV hariç)', 'FIFO Değeri (karşılanan kısım)'];

describe('stok maliyet dökümü CSV · SK16: «bilinmiyor», sıfır kuralları, depo hücresi', () => {
  it('miktar null: miktar, depo, stok değeri ve FIFO hücreleri «bilinmiyor»', () => {
    const [r] = yaz(satir({ miktar: null, depoMiktarlari: {} }));
    expect([r['Bugünkü Miktar'], ...depolari(r), r['Stok Değeri (bugün)'], ...FIFO_HUCRELERI.map(a => r[a])]).toEqual(Array(8).fill('bilinmiyor'));
  });

  it('miktar 0: stok değeri, FIFO karşılanan ve FIFO değeri 0; FIFO birim maliyeti «bilinmiyor»', () => {
    const [r] = yaz(satir({ miktar: 0 }));
    expect([r['Bugünkü Miktar'], r['Stok Değeri (bugün)'], ...FIFO_HUCRELERI.map(a => r[a])]).toEqual(['0', '0', '0', 'bilinmiyor', '0']);
  });

  it('negatif miktar: stok değeri ve FIFO hücreleri «bilinmiyor» (0 değil)', () => {
    const [r] = yaz(satir({ miktar: -3, birimMaliyet: 10 }));
    expect([r['Bugünkü Miktar'], r['Stok Değeri (bugün)'], ...FIFO_HUCRELERI.map(a => r[a])]).toEqual(['-3', ...Array(4).fill('bilinmiyor')]);
  });

  it('dönem başı miktar 0 ise dönem başı değeri 0; bilinmiyorsa «bilinmiyor»', () => {
    const [a, b] = yaz(satir({ donemBasiMiktar: 0 }), satir({ donemBasiMiktar: null }));
    expect([a['Dönem Başı Miktar (31.12.2025)'], a['Dönem Başı Değeri'], b['Dönem Başı Değeri']]).toEqual(['0', '0', 'bilinmiyor']);
  });

  it('depo: anahtar varsa sayı; anahtar yoksa yalnız toplam miktarı tutuyorsa 0 (tolerans içinde de)', () => {
    const [tam, pay] = yaz(satir({ miktar: 4, depoMiktarlari: { '2': 4 } }), satir({ miktar: 10000, depoMiktarlari: { '2': 9990 } }));
    expect(depolari(tam)).toEqual(['0', '4', '0']);
    expect(depolari(pay)).toEqual(['0', '9990', '0']);
  });

  it('depo: toplam tutmuyor (bayat), __devir var, dağılım yok, miktar 0 / eksi / null: anahtarı olmayan depo «bilinmiyor»', () => {
    const rows = yaz(
      satir({ miktar: 10, depoMiktarlari: { '2': 4 } }),
      satir({ miktar: 10, depoMiktarlari: { '2': 4, '__devir': 6 } }),
      satir({ miktar: 10, depoMiktarlari: {} }),
      satir({ miktar: 0, depoMiktarlari: {} }),
      satir({ miktar: 0, depoMiktarlari: { '2': 0 } }),
      satir({ miktar: -2, depoMiktarlari: { '2': -2 } }),
      satir({ miktar: null, depoMiktarlari: { '2': 4 } }),
      satir({ miktar: 0.005, depoMiktarlari: {} }),      // dağılım yok: çok küçük miktarda boş toplam toleransa sığsa da 0 yazılmaz
    );
    const b = 'bilinmiyor';
    expect(rows.map(depolari)).toEqual([[b, '4', b], [b, '4', '6'], [b, b, b], [b, b, b], [b, '0', b], [b, '-2', b], [b, '4', b], [b, b, b]]);
  });

  it('depo: bir kartta __devir varken toplamı tutan ÖTEKİ kartın «Devir» hücresi 0', () => {
    const [devirli, oteki] = yaz(satir({ miktar: 6, depoMiktarlari: { '__devir': 6 } }), satir({ miktar: 4, depoMiktarlari: { '1': 4 } }));
    expect(depolari(devirli)).toEqual(['bilinmiyor', 'bilinmiyor', '6']);
    expect(depolari(oteki)).toEqual(['4', '0', '0']);
  });

  it('değer sütunlarının hiçbir satırında boş hücre yok; açıklama sütunlarında boşluk kalır', () => {
    const rows = yaz(DOKUM.satirlar[0], DOKUM.satirlar[1], satir({ miktar: 0, donemBasiMiktar: 0, depoMiktarlari: {}, birim: '', grup: '' }));
    const bosDegerler = rows.flatMap((r, i) => Object.entries(r).filter(([ad, v]) => !ACIKLAMA_SUTUNLARI.includes(ad) && v === '').map(([ad]) => `${i}: ${ad}`));
    expect(bosDegerler).toEqual([]);
    expect(Object.keys(rows[0]).filter(ad => !ACIKLAMA_SUTUNLARI.includes(ad))).toHaveLength(18);   // 25 + 1 devir sütunu − 8 açıklama
    expect(['Birim', 'Grup', 'FIFO Katmanları', 'Sayım', 'Dövizli Maliyet', 'Not'].map(a => rows[2][a])).toEqual(Array(6).fill(''));
  });
});

describe('stok maliyet dökümü CSV · sayım, dövizli maliyet, «Bilgi» sırası', () => {
  it('sayım nedenleri « · » ile; dövizli metin para birimiyle, stok değeri yalnız varsa', () => {
    const [a, b, c] = yaz(
      satir({ miktar: 5, sayim: ['dovizli-maliyet'], kartParaBirimi: 'USD', kartMaliyeti: 12.5, dovizDegeri: 62.5 }),
      satir({ miktar: -1, sayim: ['negatif-stok', 'dovizli-maliyet'], kartParaBirimi: 'EUR', kartMaliyeti: 3, dovizDegeri: null }),
      satir({ miktar: -1, sayim: ['negatif-stok'] }),
    );
    expect([a['Sayım'], a['Dövizli Maliyet']]).toEqual(['dövizli maliyet', 'birim 12.5 USD · stok değeri 62.5 USD']);
    expect([b['Sayım'], b['Dövizli Maliyet']]).toEqual(['negatif stok · dövizli maliyet', 'birim 3 EUR']);
    expect([c['Sayım'], c['Dövizli Maliyet']]).toEqual(['negatif stok', '']);
  });

  it('formül koruması: «bilinmiyor» ve « | » içeren hücre olduğu gibi; eksi ile başlayan seri kesme işareti alır', () => {
    const [a, b] = yaz(satir({ fifoKatmanlari: 'A-1 (2026-01-01): 1 × 2 | B-2 (2026-01-01): 1 × 2' }), satir({ fifoKatmanlari: '-A-1 (2026-01-01): 1 × 2' }));
    expect(a['FIFO Katmanları']).toBe('A-1 (2026-01-01): 1 × 2 | B-2 (2026-01-01): 1 × 2');
    expect(a['Bugünkü Miktar']).toBe('bilinmiyor');
    expect(b['FIFO Katmanları']).toBe("'-A-1 (2026-01-01): 1 × 2");
  });

  it('formül koruması içinde satır sonu olan metin hücresini de kapsar; sayı hücresi yine dokunulmaz', () => {
    const [r] = yaz(satir({ ad: '=1+1\nikinci satır', not: '@not\r\ndevam', miktar: -5 }));
    expect(r['Stok Adı']).toBe("'=1+1\nikinci satır");
    expect(r['Not']).toBe("'@not\r\ndevam");
    expect(r['Bugünkü Miktar']).toBe('-5');
  });

  it('«Bilgi» bölümünde Alan sırası: yeni blok doğrulanmayan kart değerinden sonra, dönem başından önce', () => {
    expect(oku(stokMaliyetBilgiCsv(DOKUM)).map(r => r.Alan)).toEqual([
      'Okuma zamanı (UTC)', 'Dönem yılı', 'Stok kartı (toplam)', 'Dökümdeki kart (miktarı sıfır olmayan ya da yıl içinde hareketli)',
      'Stoklu kart', 'Negatif stoklu kart', 'Stoklu olup birim maliyeti olmayan kart', 'Maliyeti TL dışı stoklu kart (stok değerine girmedi)',
      'Stok değeri bugün (KDV hariç)', "Maliyeti Mikro'dan doğrulanmayan kart (stok değerinin içinde)", "Maliyeti Mikro'dan doğrulanmayan kartların stok değeri",
      'FIFO tam karşılanan stoklu kart', 'FIFO tam karşılanan kartların FIFO değeri (KDV hariç)',
      'FIFO kısmi karşılanan stoklu kart', 'FIFO kısmi karşılanan kartlarda karşılanan kısmın değeri (KDV hariç)',
      'FIFO karşılanmayan stoklu kart', 'FIFO hesaplanmayan stoklu kart: karşılanmayan ya da okunamayan alış iadesi', 'FIFO hesaplanmayan stoklu kart: okunamayan alış satırı',
      'Alış iadesi en yakın tarihli alıştan düşülen stoklu kart (varsayım)',
      'Neti KDV ile doğrulanamayan katman kullanan stoklu kart', 'Aynadaki en eski alış faturası tarihi',
      'Mikro maliyeti sınaması: sınanan kart', 'Mikro maliyeti sınaması: yalnız FIFO birim maliyetine yakın',
      'Mikro maliyeti sınaması: yalnız alış ortalamasına yakın', 'Mikro maliyeti sınaması: ikisine de yakın', 'Mikro maliyeti sınaması: hiçbirine yakın olmayan',
      'Sayım için işaretlenen kart', "Dövizli stok toplamı (USD; TL'ye çevrilmedi)", "Dövizli stok toplamı (EUR; TL'ye çevrilmedi)",
      'Dönem başı stok değeri (31.12.2025; bugünkü birim maliyetle)', 'Dönem başı hesaplanamayan kart', '2026 alış miktarı', '2026 alış tutarı (KDV hariç)',
      '2026 satış miktarı', '2026 satış tutarı (KDV hariç)', 'Stok hareketi (aynadaki toplam)', '2026 içi hareket', '2026 içi hareketlerin evrak tipi dağılımı',
      'Sınıflandırılmayan hareket', 'Stok kartı bulunamayan hareket', 'Kaynak 1', 'Yöntem 1', 'Yöntem 2', 'Uyarı 1',
    ]);
  });

  it('en eski alış tarihi yoksa «bilinmiyor»', () => {
    const d: StokDokumu = { ...DOKUM, bilgi: { ...DOKUM.bilgi, fifo: { ...DOKUM.bilgi.fifo, enEskiAlisTarihi: null } } };
    expect(oku(stokMaliyetBilgiCsv(d)).find(r => r.Alan === 'Aynadaki en eski alış faturası tarihi')?.['Değer']).toBe('bilinmiyor');
  });
});

describe('stok maliyet dökümü CSV · SK18: yeni alanları olmayan yanıt', () => {
  const eskiYanit = (): StokDokumu => {
    const d = structuredClone({ ...DOKUM, satirlar: [DOKUM.satirlar[0], satir({ miktar: 0, donemBasiMiktar: 0 })] });
    for (const s of d.satirlar) for (const a of ['fifoKarsilanan', 'fifoDegeri', 'fifoBirimMaliyet', 'fifoKatmanlari', 'sayim', 'kartParaBirimi', 'kartMaliyeti', 'dovizDegeri']) Reflect.deleteProperty(s, a);
    for (const a of ['fifo', 'yontemSinamasi', 'sayilacakKart', 'dovizToplamlari']) Reflect.deleteProperty(d.bilgi, a);
    return d;
  };

  it('dosya üretilir: eksik sayı «bilinmiyor», miktarı 0 olan satırda yine 0, açıklama sütunu boş, eksik bilgi bloğunun satırı yazılmaz', () => {
    const d = eskiYanit();
    const [a, b] = oku(stokMaliyetSatirlariCsv(d));
    expect(FIFO_HUCRELERI.map(x => a[x])).toEqual(Array(3).fill('bilinmiyor'));
    expect([a['FIFO Katmanları'], a['Sayım'], a['Dövizli Maliyet']]).toEqual(['', '', '']);
    expect([b['Stok Değeri (bugün)'], ...FIFO_HUCRELERI.map(x => b[x])]).toEqual(['0', '0', 'bilinmiyor', '0']);
    const alanlar = oku(stokMaliyetBilgiCsv(d)).map(r => r.Alan);
    expect(alanlar.filter(x => /FIFO|sınaması|Sayım|Dövizli stok|en eski|Neti KDV/.test(x))).toEqual([]);
    expect(stokMaliyetDokumuCsv(d)).not.toContain('undefined');
  });
});

describe('stok maliyet dökümü CSV · SK25: iadesi düşülen kart satırı', () => {
  const YENI = 'Alış iadesi en yakın tarihli alıştan düşülen stoklu kart (varsayım)';
  const bilgi = (d: StokDokumu): Array<Record<string, string>> => oku(stokMaliyetBilgiCsv(d));

  it('satır sayıyla yazılır (0 da sayıdır); etiket «karşılanmayan ya da okunamayan alış iadesi», eski «alış iadesi» etiketi yok', () => {
    const sifir: StokDokumu = { ...DOKUM, bilgi: { ...DOKUM.bilgi, fifo: { ...DOKUM.bilgi.fifo, iadeDusulenKart: 0 } } };
    expect([DOKUM, sifir].map(d => bilgi(d).find(r => r.Alan === YENI)?.['Değer'])).toEqual(['27', '0']);
    const alanlar = bilgi(DOKUM).map(r => r.Alan);
    expect(alanlar).toContain('FIFO hesaplanmayan stoklu kart: karşılanmayan ya da okunamayan alış iadesi');
    expect(alanlar).not.toContain('FIFO hesaplanmayan stoklu kart: alış iadesi');
  });

  it('alanı olmayan yanıtta satır YOK, öbür satırlar aynen', () => {
    const d = structuredClone(DOKUM);
    Reflect.deleteProperty(d.bilgi.fifo, 'iadeDusulenKart');
    expect(bilgi(d)).toEqual(bilgi(DOKUM).filter(r => r.Alan !== YENI));
    expect(bilgi(d)).toHaveLength(bilgi(DOKUM).length - 1);
  });
});
