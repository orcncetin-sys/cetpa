/**
 * stokMaliyetCsv.ts — stok maliyet dökümünün (sunucu: `GET /api/reports/stok-maliyet-dokumu`) indirilen dosyası (08.12.2026).
 * TEK CSV (SK8): üstte «Bilgi» (kaynak, yöntem, uyarılar, toplamlar), boş satır, altta satırlar (stok kartı başına). Tek tıklama =
 * tek indirme: tarayıcı aynı tıklamadaki ikinci dosyayı izne bağlar, kullanıcı reddederse uyarıların tamamı kaybolurdu.
 * CSV üretimi saf (testli); indirme ayrı.
 *
 * BİLİNMEYEN 0 DEĞİL, «bilinmiyor» (SK16): bilinmeyen miktar / maliyet / değer `null` gelir; dosyanın DEĞER sütunlarında «bilinmiyor»
 * yazılır (hesap tablosunda toplama girmez). Açıklama sütunlarında boş hücre «yazılacak bir şey yok» demektir. Yeni alanları olmayan
 * yanıt dosya üretimini düşürmez (SK18): eksik sayı «bilinmiyor», eksik «Bilgi» bloğunun satırları yazılmaz.
 * Biçim öteki dışa aktarmalarla aynı: virgülle ayrılmış, UTF-8 + BOM (Excel Türkçe karakter), ondalık ayırıcı nokta.
 * FORMÜL KORUMASI (`escapeFormulae`): =, +, -, @ ile başlayan METİN hücresi (stok kodu / adı düşük yetkili rolden gelir) başına kesme
 * işareti alır; Excel onu formül saymaz. Sayı hücresine dokunulmaz (eksi miktar olduğu gibi). Bedeli: o satırlarda kesme işareti
 * değerin parçası görünür (koda göre DÜŞEYARA eşleşmez).
 */
import Papa from 'papaparse';

/** Aşağıdaki tipler çekirdeğin (`server/rapor/stokMaliyetDokumu.ts`) elle kopyasıdır; eşitliği testte iki yönlü atama sınar. */
export type SayimNedeni = 'negatif-stok' | 'dovizli-maliyet';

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
  /** FIFO (SK11): yalnız miktar > 0 kartta. Hesaplanmayan kartta üç sayı `null`, katman metni boş. */
  fifoKarsilanan: number | null;
  fifoDegeri: number | null;
  fifoBirimMaliyet: number | null;
  fifoKatmanlari: string;
  /** Boş dizi = sayım nedeni yok. */
  sayim: SayimNedeni[];
  /** Yalnız dövizli kartta (SK15): karttaki para birimi metni ve birim maliyet; TL'ye ÇEVRİLMEZ. */
  kartParaBirimi: string | null;
  kartMaliyeti: number | null;
  dovizDegeri: number | null;
  not: string;
}
/** SK12: FIFO toplamları. */
export interface StokFifoOzeti {
  tamKart: number; tamDeger: number;
  kismiKart: number; kismiDeger: number;
  karsilanmayanKart: number;
  /** Alış iadesi YÜZÜNDEN (karşılanmayan ya da okunamayan iade) FIFO hesaplanmayan stoklu kart (SK22). */
  iadeliKart: number;
  eksikSatirliKart: number;
  /** İadesi alış katmanlarından düşülen stoklu kart: beş sayacın toplamının DIŞINDA (kart tam / kısmi / karşılanmayanda da sayılır). */
  iadeDusulenKart: number;
  kdvDogrulanamayanKart: number;
  enEskiAlisTarihi: string | null;
}
/** SK13: Mikro birim maliyetinin iki adayla karşılaştırması. */
export interface StokYontemSinamasi {
  sinanan: number; fifoyaYakin: number; ortalamayaYakin: number; ikisineDe: number; hicbirine: number;
}
export interface StokDokumBilgisi {
  okumaZamani: string; yil: number;
  kartSayisi: number; dokumdekiKart: number; stokluKart: number; negatifStokluKart: number; maliyetiOlmayanStokluKart: number;
  dovizMaliyetliKart: number; kaynagiBelirsizMaliyetliKart: number; kaynagiBelirsizStokDegeri: number;
  stokDegeriToplami: number; donemBasiDegeriToplami: number; donemBasiHesaplanamayanKart: number;
  hareketSayisi: number; yilIciHareket: number; evrakTipiDagilimi: Record<string, number>;
  siniflandirilmayanHareket: number; kartsizHareket: number;
  alis: { miktar: number; tutar: number }; satis: { miktar: number; tutar: number };
  fifo: StokFifoOzeti;
  yontemSinamasi: StokYontemSinamasi;
  /** `sayim` dizisi boş olmayan dökümdeki kart sayısı. */
  sayilacakKart: number;
  /** Para birimi → dövizli değeri olan kartlar (SK15). */
  dovizToplamlari: Record<string, { kart: number; deger: number }>;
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
export const SAYIM_ADI: Record<SayimNedeni, string> = { 'negatif-stok': 'negatif stok', 'dovizli-maliyet': 'dövizli maliyet' };

/** Formül koruması deseni. Kitaplığın varsayılanı hücrenin TEK satır olmasını ister: içinde satır sonu olan metin korumasız kalırdı. */
const FORMUL_BASI = /^[=+\-@\t\r]/;

const BILINMIYOR = 'bilinmiyor';
/** Değer sütunu boş kalmaz (SK16): `null` ya da yanıtta hiç olmayan alan «bilinmiyor». */
const deger = (v: number | string | null | undefined): number | string => (v === null || v === undefined ? BILINMIYOR : v);

/** Depo hücresi (SK16): anahtar yoksa 0 yalnız dağılım bugünkü miktarı tutuyorsa (sorgu sıfır bakiyeli depoyu atar). Tutmayan (bayat),
 *  `__devir` taşıyan ya da hiç olmayan dağılımda, miktar 0 / eksi / bilinmiyorken o deponun miktarı BİLİNMİYOR. */
function depoHucresi(s: StokDokumSatiri, no: string): number | string {
  if (no in s.depoMiktarlari) return deger(s.depoMiktarlari[no]);
  const { miktar } = s;
  const paylar = Object.values(s.depoMiktarlari);
  const tutuyor = typeof miktar === 'number' && miktar > 0 && paylar.length > 0 && !('__devir' in s.depoMiktarlari)
    && Math.abs(paylar.reduce((n, x) => n + x, 0) - miktar) <= Math.max(0.01, Math.abs(miktar) * 0.001);
  return tutuyor ? 0 : BILINMIYOR;
}

/** Dövizli kartın kendi para biriminde maliyeti (SK15); başka kartta boş. */
function dovizMetni(s: StokDokumSatiri): string {
  if (typeof s.kartParaBirimi !== 'string' || typeof s.kartMaliyeti !== 'number') return '';
  const stok = typeof s.dovizDegeri === 'number' ? ` · stok değeri ${s.dovizDegeri} ${s.kartParaBirimi}` : '';
  return `birim ${s.kartMaliyeti} ${s.kartParaBirimi}${stok}`;
}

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
  const rows = d.satirlar.map(s => {
    // Gerçekten sıfır olanlar (SK16): bilinmeyen değil; `null` / eksik alan denetiminden ÖNCE.
    const sifirStok = s.miktar === 0;
    return {
      'Stok Kodu': s.kod,
      'Stok Adı': s.ad,
      'Birim': s.birim,
      'Grup': s.grup,
      'Bugünkü Miktar': deger(s.miktar),
      ...Object.fromEntries(d.depolar.map(dp => [depoBasligi(dp), depoHucresi(s, dp.no)])),
      [`Dönem Başı Miktar (31.12.${y - 1})`]: deger(s.donemBasiMiktar),
      'Birim Maliyet (KDV hariç)': deger(s.birimMaliyet),
      'Maliyet Kaynağı': s.maliyetKaynagi ? KAYNAK_ADI[s.maliyetKaynagi] : BILINMIYOR,
      'Stok Değeri (bugün)': sifirStok ? 0 : deger(s.stokDegeri),
      'FIFO Karşılanan Miktar': sifirStok ? 0 : deger(s.fifoKarsilanan),
      'FIFO Birim Maliyet (karşılanan kısım, KDV hariç)': deger(s.fifoBirimMaliyet),
      'FIFO Değeri (karşılanan kısım)': sifirStok ? 0 : deger(s.fifoDegeri),
      'FIFO Katmanları': s.fifoKatmanlari ?? '',
      'Dönem Başı Değeri': s.donemBasiMiktar === 0 ? 0 : deger(s.donemBasiDegeri),
      'Son Alış Fiyatı (KDV hariç)': deger(s.sonAlisFiyati),
      'Son Alış Tarihi': deger(s.sonAlisTarihi),
      [`${y} Alış Miktarı`]: deger(s.alisMiktari),
      [`${y} Alış Tutarı (KDV hariç)`]: deger(s.alisTutari),
      [`${y} Satış Miktarı`]: deger(s.satisMiktari),
      [`${y} Satış Tutarı (KDV hariç)`]: deger(s.satisTutari),
      'Sayım': (Array.isArray(s.sayim) ? s.sayim : []).map(n => SAYIM_ADI[n]).join(' · '),
      'Dövizli Maliyet': dovizMetni(s),
      'Not': s.not,
    };
  });
  return Papa.unparse(rows, { escapeFormulae: FORMUL_BASI });
}

/** FIFO, sınama, sayım ve döviz toplamı satırları (SK12–SK15, SK25). Yanıtta olmayan bloğun satırı yazılmaz (SK18);
 *  `iadeDusulenKart` alanı olmayan (eski) yanıtta yalnız o satır yazılmaz: tipte zorunlu, denetim çalışma anında. */
function fifoBilgiSatirlari(b: StokDokumBilgisi): Array<{ Alan: string; 'Değer': string | number }> {
  const f = b.fifo, x = b.yontemSinamasi;
  return [
    ...(f ? [
      { Alan: 'FIFO tam karşılanan stoklu kart', 'Değer': f.tamKart },
      { Alan: 'FIFO tam karşılanan kartların FIFO değeri (KDV hariç)', 'Değer': f.tamDeger },
      { Alan: 'FIFO kısmi karşılanan stoklu kart', 'Değer': f.kismiKart },
      { Alan: 'FIFO kısmi karşılanan kartlarda karşılanan kısmın değeri (KDV hariç)', 'Değer': f.kismiDeger },
      { Alan: 'FIFO karşılanmayan stoklu kart', 'Değer': f.karsilanmayanKart },
      { Alan: 'FIFO hesaplanmayan stoklu kart: karşılanmayan ya da okunamayan alış iadesi', 'Değer': f.iadeliKart },
      { Alan: 'FIFO hesaplanmayan stoklu kart: okunamayan alış satırı', 'Değer': f.eksikSatirliKart },
      ...(typeof f.iadeDusulenKart === 'number' ? [{ Alan: 'Alış iadesi en yakın tarihli alıştan düşülen stoklu kart (varsayım)', 'Değer': f.iadeDusulenKart }] : []),
      { Alan: 'Neti KDV ile doğrulanamayan katman kullanan stoklu kart', 'Değer': f.kdvDogrulanamayanKart },
      { Alan: 'Aynadaki en eski alış faturası tarihi', 'Değer': deger(f.enEskiAlisTarihi) },
    ] : []),
    ...(x ? [
      { Alan: 'Mikro maliyeti sınaması: sınanan kart', 'Değer': x.sinanan },
      { Alan: 'Mikro maliyeti sınaması: yalnız FIFO birim maliyetine yakın', 'Değer': x.fifoyaYakin },
      { Alan: 'Mikro maliyeti sınaması: yalnız alış ortalamasına yakın', 'Değer': x.ortalamayaYakin },
      { Alan: 'Mikro maliyeti sınaması: ikisine de yakın', 'Değer': x.ikisineDe },
      { Alan: 'Mikro maliyeti sınaması: hiçbirine yakın olmayan', 'Değer': x.hicbirine },
    ] : []),
    ...(typeof b.sayilacakKart === 'number' ? [{ Alan: 'Sayım için işaretlenen kart', 'Değer': b.sayilacakKart }] : []),
    ...Object.entries(b.dovizToplamlari ?? {}).map(([pb, t]) => ({ Alan: `Dövizli stok toplamı (${pb}; TL'ye çevrilmedi)`, 'Değer': `${pb}: ${t.kart} kart, toplam ${t.deger}` })),
  ];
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
    ...fifoBilgiSatirlari(b),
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
  return Papa.unparse(rows, { escapeFormulae: FORMUL_BASI });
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
