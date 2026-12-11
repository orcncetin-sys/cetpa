/**
 * stokMaliyetCsv.ts — stok maliyet dökümünün (sunucu: `GET /api/reports/stok-maliyet-dokumu`) indirilen dosyası (08.12.2026).
 * TEK CSV (SK8): üstte «Bilgi» (kaynak, yöntem, uyarılar, toplamlar), boş satır, altta satırlar (stok kartı başına). Tek tıklama =
 * tek indirme: tarayıcı aynı tıklamadaki ikinci dosyayı izne bağlar, kullanıcı reddederse uyarıların tamamı kaybolurdu.
 * CSV üretimi saf (testli); indirme ayrı.
 *
 * BOŞ ALAN 0 DEĞİL, BOŞ HÜCRE: bilinmeyen miktar / maliyet / değer `null` gelir ve boş yazılır (hesap tablosunda toplama girmez).
 * Biçim öteki dışa aktarmalarla aynı: virgülle ayrılmış, UTF-8 + BOM (Excel Türkçe karakter), ondalık ayırıcı nokta.
 * FORMÜL KORUMASI (`escapeFormulae`): =, +, -, @ ile başlayan METİN hücresi (stok kodu / adı düşük yetkili rolden gelir) başına kesme
 * işareti alır; Excel onu formül saymaz. Sayı hücresine dokunulmaz (eksi miktar olduğu gibi). Bedeli: o satırlarda kesme işareti
 * değerin parçası görünür (koda göre DÜŞEYARA eşleşmez).
 */
import Papa from 'papaparse';

export interface StokDokumSatiri {
  kod: string; ad: string; birim: string; grup: string;
  miktar: number | null;
  depoMiktarlari: Record<string, number>;
  donemBasiMiktar: number | null;
  birimMaliyet: number | null;
  maliyetKaynagi: 'mikro-maliyet-listesi' | 'kart-belirsiz' | 'alis-ortalamasi' | null;
  stokDegeri: number | null;
  donemBasiDegeri: number | null;
  sonAlisFiyati: number | null;
  sonAlisTarihi: string | null;
  alisMiktari: number; alisTutari: number; satisMiktari: number; satisTutari: number;
  not: string;
}
export interface StokDokumBilgisi {
  okumaZamani: string; yil: number;
  kartSayisi: number; dokumdekiKart: number; stokluKart: number; negatifStokluKart: number; maliyetiOlmayanStokluKart: number;
  dovizMaliyetliKart: number; kaynagiBelirsizMaliyetliKart: number; kaynagiBelirsizStokDegeri: number;
  stokDegeriToplami: number; donemBasiDegeriToplami: number; donemBasiHesaplanamayanKart: number;
  hareketSayisi: number; yilIciHareket: number; evrakTipiDagilimi: Record<string, number>;
  siniflandirilmayanHareket: number; kartsizHareket: number;
  alis: { miktar: number; tutar: number }; satis: { miktar: number; tutar: number };
  kaynaklar: string[]; yontem: string[]; uyarilar: string[];
  /** `uyarilar`'ın başındaki, her dökümde aynı olan kalıcı uyarıların sayısı (ekran yalnız veriye bağlı olanları sayar). */
  kaliciUyariSayisi: number;
}
export interface StokDokumu { satirlar: StokDokumSatiri[]; depolar: Array<{ no: string; ad: string }>; bilgi: StokDokumBilgisi }

const KAYNAK_ADI: Record<NonNullable<StokDokumSatiri['maliyetKaynagi']>, string> = {
  'mikro-maliyet-listesi': 'Mikro maliyet listesi',
  'kart-belirsiz': "Stok kartı (Mikro'dan doğrulanmadı)",
  'alis-ortalamasi': 'Yıl içi alış ortalaması',
};
const bos = (v: number | string | null | undefined): number | string => (v === null || v === undefined ? '' : v);

/** Yanıt gerçekten döküm mü (alan adı kayması sessizce boş dosya üretmesin). */
export function stokDokumuMu(j: unknown): j is StokDokumu & { success: true } {
  if (!j || typeof j !== 'object') return false;
  const o = j as Record<string, unknown>;
  return o.success === true && Array.isArray(o.satirlar) && Array.isArray(o.depolar) && !!o.bilgi && typeof o.bilgi === 'object';
}

export function stokMaliyetSatirlariCsv(d: StokDokumu): string {
  const y = d.bilgi.yil;
  // Depo adı Mikro'da serbest metin, tekil değil: aynı adlı iki depo tek sütuna düşmesin (yalnız ad çakışınca başlığa depo no eklenir).
  const adlar = d.depolar.map(dp => dp.ad);
  const depoBasligi = (dp: { no: string; ad: string }): string => `Depo: ${dp.ad}${adlar.indexOf(dp.ad) !== adlar.lastIndexOf(dp.ad) ? ` (no ${dp.no})` : ''}`;
  const rows = d.satirlar.map(s => ({
    'Stok Kodu': s.kod,
    'Stok Adı': s.ad,
    'Birim': s.birim,
    'Grup': s.grup,
    'Bugünkü Miktar': bos(s.miktar),
    ...Object.fromEntries(d.depolar.map(dp => [depoBasligi(dp), bos(s.depoMiktarlari[dp.no])])),
    [`Dönem Başı Miktar (31.12.${y - 1})`]: bos(s.donemBasiMiktar),
    'Birim Maliyet (KDV hariç)': bos(s.birimMaliyet),
    'Maliyet Kaynağı': s.maliyetKaynagi ? KAYNAK_ADI[s.maliyetKaynagi] : '',
    'Stok Değeri (bugün)': bos(s.stokDegeri),
    'Dönem Başı Değeri': bos(s.donemBasiDegeri),
    'Son Alış Fiyatı (KDV hariç)': bos(s.sonAlisFiyati),
    'Son Alış Tarihi': bos(s.sonAlisTarihi),
    [`${y} Alış Miktarı`]: s.alisMiktari,
    [`${y} Alış Tutarı (KDV hariç)`]: s.alisTutari,
    [`${y} Satış Miktarı`]: s.satisMiktari,
    [`${y} Satış Tutarı (KDV hariç)`]: s.satisTutari,
    'Not': s.not,
  }));
  return Papa.unparse(rows, { escapeFormulae: true });
}

export function stokMaliyetBilgiCsv(d: StokDokumu): string {
  const b = d.bilgi;
  const rows: Array<{ Alan: string; 'Değer': string | number }> = [
    { Alan: 'Okuma zamanı (UTC)', 'Değer': b.okumaZamani },
    { Alan: 'Dönem yılı', 'Değer': b.yil },
    { Alan: 'Stok kartı (toplam)', 'Değer': b.kartSayisi },
    { Alan: 'Dökümdeki kart (miktarı sıfır olmayan ya da yıl içinde hareketli)', 'Değer': b.dokumdekiKart },
    { Alan: 'Stoklu kart', 'Değer': b.stokluKart },
    { Alan: 'Negatif stoklu kart', 'Değer': b.negatifStokluKart },
    { Alan: 'Stoklu olup birim maliyeti olmayan kart', 'Değer': b.maliyetiOlmayanStokluKart },
    { Alan: 'Maliyeti TL dışı stoklu kart (stok değerine girmedi)', 'Değer': b.dovizMaliyetliKart },
    { Alan: 'Stok değeri bugün (KDV hariç)', 'Değer': b.stokDegeriToplami },
    { Alan: "Maliyeti Mikro'dan doğrulanmayan kart (stok değerinin içinde)", 'Değer': b.kaynagiBelirsizMaliyetliKart },
    { Alan: "Maliyeti Mikro'dan doğrulanmayan kartların stok değeri", 'Değer': b.kaynagiBelirsizStokDegeri },
    { Alan: `Dönem başı stok değeri (31.12.${b.yil - 1}; bugünkü birim maliyetle)`, 'Değer': b.donemBasiDegeriToplami },
    { Alan: 'Dönem başı hesaplanamayan kart', 'Değer': b.donemBasiHesaplanamayanKart },
    { Alan: `${b.yil} alış miktarı`, 'Değer': b.alis.miktar },
    { Alan: `${b.yil} alış tutarı (KDV hariç)`, 'Değer': b.alis.tutar },
    { Alan: `${b.yil} satış miktarı`, 'Değer': b.satis.miktar },
    { Alan: `${b.yil} satış tutarı (KDV hariç)`, 'Değer': b.satis.tutar },
    { Alan: 'Stok hareketi (aynadaki toplam)', 'Değer': b.hareketSayisi },
    { Alan: `${b.yil} içi hareket`, 'Değer': b.yilIciHareket },
    { Alan: `${b.yil} içi hareketlerin evrak tipi dağılımı`, 'Değer': Object.entries(b.evrakTipiDagilimi).map(([tip, n]) => `${tip}: ${n}`).join(', ') },
    { Alan: 'Sınıflandırılmayan hareket', 'Değer': b.siniflandirilmayanHareket },
    { Alan: 'Stok kartı bulunamayan hareket', 'Değer': b.kartsizHareket },
    ...b.kaynaklar.map((k, i) => ({ Alan: `Kaynak ${i + 1}`, 'Değer': k })),
    ...b.yontem.map((k, i) => ({ Alan: `Yöntem ${i + 1}`, 'Değer': k })),
    ...b.uyarilar.map((k, i) => ({ Alan: `Uyarı ${i + 1}`, 'Değer': k })),
  ];
  return Papa.unparse(rows, { escapeFormulae: true });
}

function indir(csv: string, ad: string): void {
  const blob = new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8;' });   // UTF-8 BOM: Excel Türkçe karakter
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = ad;
  document.body.appendChild(a); a.click(); document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/** Tek dosyanın içeriği: üstte «Bilgi» (Alan / Değer), boş satır, altta kart satırları. Uyarılar dosyadan AYRILAMAZ. */
export function stokMaliyetDokumuCsv(d: StokDokumu): string {
  return `${stokMaliyetBilgiCsv(d)}\r\n\r\n${stokMaliyetSatirlariCsv(d)}`;
}

/** Dökümü TEK dosya olarak indir (tek tıklama = tek indirme). `gun`: dosya adındaki gün (`YYYY-MM-DD`). */
export function stokMaliyetDokumuIndir(d: StokDokumu, gun: string): void {
  indir(stokMaliyetDokumuCsv(d), `CETPA_Stok_Maliyet_${gun}.csv`);
}
