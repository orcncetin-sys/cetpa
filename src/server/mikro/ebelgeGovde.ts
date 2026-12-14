/**
 * ebelgeGovde.ts — e-Belge (PDF / XML) yanıtından belge gövdesini çıkarma, yanıt şeklini DEĞER TAŞIMADAN özetleme ve
 * hata iletisi / tanı sondası yardımcıları (şartname «e-Belge PDF / XML» v3, P1 + P2 + P3 saf modül).
 *
 * SAF modül: içe aktarması yok (şartname en çok `../../lib/ettn.js` izin verir, gerekmedi); ağ, veritabanı, saat (dışarıdan verilmeyen) ve ortam okuması yok.
 * Gezme DERİNLİK ÖNCELİKLİ ve ön sıralıdır (nesnede `Object.keys` sırası, dizide indeks sırası); derinlik = kökten dizgiye
 * inen kenar sayısı (kökteki dizgi 0). Derinliği 5'i aşan dizgi aranmaz. Dizgiler KIRPILMIŞ hâliyle değerlendirilir.
 */
export type GovdeTuru = 'pdf' | 'xml';

/** Gövde sayılacak en küçük kırpılmış uzunluk (`>`): uç ve tanı sondası TEK kaynaktan okur. */
export const GOVDE_ESIGI: Record<GovdeTuru, number> = { pdf: 500, xml: 200 };

const EN_COK_DERINLIK = 5;

/** Düz nesne mi (dizi, null ve sınıf örnekleri hariç — JSON'dan gelen nesneler). */
const duzNesne = (v: unknown): v is Record<string, unknown> => {
  if (v === null || typeof v !== 'object' || Array.isArray(v)) return false;
  const p = Object.getPrototypeOf(v);
  return p === Object.prototype || p === null;
};

/** Derinlik ≤ 5 içindeki her dizgiyi (kırpılmış hâliyle) gezme sırasıyla `ziyaret`'e verir. Dizi ve düz nesne gezilir. */
const dizgileriGez = (kok: unknown, ziyaret: (kirpik: string) => void): void => {
  const git = (v: unknown, derinlik: number): void => {
    if (typeof v === 'string') { ziyaret(v.trim()); return; }
    if (derinlik >= EN_COK_DERINLIK) return;
    if (Array.isArray(v)) {
      for (let i = 0; i < v.length; i++) git(v[i], derinlik + 1);
    } else if (duzNesne(v)) {
      for (const k of Object.keys(v)) git(v[k], derinlik + 1);
    }
  };
  git(kok, 0);
};

const HTML_BASI = /^(<html|<!doctype\s+html)/i;

/** Dizgi istenen türde belge içeriğine benziyor mu (ön ek tanıma). HTML sayfası tercih edilmez. */
export const govdeAdayi = (tur: GovdeTuru, s: string): boolean => {
  const t = s.trim();
  if (tur === 'pdf') {
    return t.startsWith('JVBERi0') || t.startsWith('%PDF') || t.startsWith('data:application/pdf');
  }
  if (HTML_BASI.test(t)) return false;
  return t.startsWith('PD94') || t.startsWith('77u/') || t.startsWith('data:application/xml')
    || t.startsWith('data:text/xml') || t.startsWith('<');
};

/**
 * Mikro e-belge yanıtından belge gövdesini (base64 PDF / UBL XML) çıkar. Alan adı Mikro sürümüne göre değiştiği için
 * dizgiler aranır: önce türe benzeyen adayların EN UZUNU; hiçbiri benzemiyorsa bütün adayların en uzunu (geri düşüş).
 * Eşitlikte gezme sırasındaki ilk. Döndürülen dizgi KIRPILMIŞtır.
 */
export const ebelgeGovdesi = (data: unknown, minUzunluk: number, tur: GovdeTuru): string | null => {
  let tercihli: string | null = null;
  let hepsi: string | null = null;
  dizgileriGez(data, (s) => {
    if (s.length <= minUzunluk) return;
    if (hepsi === null || s.length > hepsi.length) hepsi = s;
    if (govdeAdayi(tur, s) && (tercihli === null || s.length > tercihli.length)) tercihli = s;
  });
  return tercihli ?? hepsi;
};

/** Tür tercihi OLMADAN, kırpılmış uzunluğu en büyük dizginin uzunluğu; boş olmayan dizgi yoksa `null`. */
export const enUzunDizgiUzunlugu = (data: unknown): number | null => {
  let en: number | null = null;
  dizgileriGez(data, (s) => {
    if (s.length > 0 && (en === null || s.length > en)) en = s.length;
  });
  return en;
};

const ANAHTAR_DESENI = /^[A-Za-z_][A-Za-z0-9_]{0,39}$/;
const ONALTILIK_DESENI = /^[0-9A-Fa-f]{8,}$/;
const ANAHTAR_SINIRI = 12;
const SEKIL_SINIRI = 300;

/** Anahtar adı yalnız güvenli görünümdeyse yazılır (kimlik, numara, boşluk, noktalama taşıyan anahtar `?`). */
const anahtarAdi = (k: string): string =>
  ANAHTAR_DESENI.test(k) && !ONALTILIK_DESENI.test(k) && !/\d{6,}/.test(k) ? k : '?';

const sekilYaz = (v: unknown, derinlik: number): string => {
  if (v === null || v === undefined) return 'yok';
  if (typeof v === 'string') return `dizgi(${v.length})`;
  if (typeof v === 'number') return 'sayı';
  if (typeof v === 'boolean') return 'mantıksal';
  if (Array.isArray(v)) {
    if (v.length === 0) return 'dizi(0)';
    if (derinlik >= 4) return `dizi(${v.length})[…]`;
    return `dizi(${v.length})[${sekilYaz(v[0], derinlik + 1)}]`;
  }
  if (duzNesne(v)) {
    const anahtarlar = Object.keys(v);
    if (anahtarlar.length === 0) return 'nesne{}';
    if (derinlik >= 4) return 'nesne{…}';
    const parcalar = anahtarlar.slice(0, ANAHTAR_SINIRI).map((k) => `${anahtarAdi(k)}: ${sekilYaz(v[k], derinlik + 1)}`);
    if (anahtarlar.length > ANAHTAR_SINIRI) parcalar.push(`…+${anahtarlar.length - ANAHTAR_SINIRI}`);
    return `nesne{${parcalar.join(', ')}}`;
  }
  return 'başka';
};

/** DEĞER TAŞIMAYAN yanıt şekli özeti (türler, uzunluklar, süzgeçten geçen anahtar adları). En çok 300 karakter. */
export const yanitSekli = (v: unknown): string => {
  const s = sekilYaz(v, 0);
  return s.length > SEKIL_SINIRI ? s.slice(0, SEKIL_SINIRI - 1) + '…' : s;
};

/**
 * Hata iletisine ve tanı çıktısına girecek metni maskeler: kimlik (GUID, tiresiz 32 onaltılık), e-posta, e-belge numarası ve
 * 10+ basamaklı rakam dizisi. Bilinen sınır: ayraçlı numara (`ABC-2026-000000123`), ad, unvan ve adres maskelenmez.
 */
export const maskele = (metin: string): string => {
  const m = metin
    .replace(/\{?[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\}?/gi, '<kimlik>')
    .replace(/\b[0-9a-f]{32}\b/gi, '<kimlik>')
    .replace(/[^\s@]+@[^\s@]+/g, '<eposta>')
    .replace(/\b[A-Za-z0-9]{3}\d{13}\b/g, '<no>')
    .replace(/\d{10,}/g, '<no>')
    .replace(/\s+/g, ' ')
    .trim();
  return m.length > 200 ? m.slice(0, 199) + '…' : m;
};

/** Kırpılmış uzunluğu 1–120 olan dizgiler (maskeli, boşsuz, yinelenensiz); gezme sırasındaki ilk `adet` tanesi. */
export const kisaMetinler = (v: unknown, adet: number): string[] => {
  const sonuc: string[] = [];
  dizgileriGez(v, (s) => {
    if (sonuc.length >= adet || s.length < 1 || s.length > 120) return;
    const m = maskele(s);
    if (m !== '' && !sonuc.includes(m)) sonuc.push(m);
  });
  return sonuc;
};

/** Gövde bulunamayınca 502 iletisi (tek satır). İki uç yalnız bunu çağırır; neden tahmini yapmaz, ölçüleni söyler. */
export const govdeYokIletisi = (yontem: string, r0: unknown): string => {
  const metinler = kisaMetinler(r0, 2);
  const ek = metinler.length > 0 ? `; Mikro metni: ${metinler.map((m) => `«${m}»`).join(' · ')}` : '';
  return `Mikro isteği kabul etti ama belge içeriği dönmedi (${yontem}; yanıt şekli: ${yanitSekli(r0)}${ek}).`;
};

export interface SondaOzeti {
  httpOk: boolean;
  httpDurum: number;
  isError: boolean | null;
  hata: string | null;
  sekil: string;
  govdeVar: boolean;
  enUzunDizgi: number | null;
  icerikGibi: boolean | null;
  metinler: string[];
}

/** Tanı ucunda bir belge çağrısının yanıtını DEĞER TAŞIMADAN özetler (gövde ve kimlik değeri çıkmaz). */
export const sondaOzeti = (tur: GovdeTuru, yanit: { ok: boolean; status: number; data: unknown }): SondaOzeti => {
  const { ok, status, data } = yanit;
  const sonuc = duzNesne(data) ? data.result : undefined;
  const ilk = Array.isArray(sonuc) ? sonuc[0] : undefined;
  const r0 = duzNesne(ilk) ? ilk : undefined;
  const isError = r0 ? r0.IsError === true : null;
  const hamHata = r0?.ErrorMessage;
  const hata = typeof hamHata === 'string' && hamHata.trim() !== '' ? maskele(hamHata) : (!ok ? `HTTP ${status}` : null);
  const sekil = r0 ? yanitSekli(r0) : `zarfsız: ${yanitSekli(data)}`;
  const govdeVar = r0 ? ebelgeGovdesi(r0.Data, GOVDE_ESIGI[tur], tur) !== null : false;
  const icerik = ebelgeGovdesi(r0?.Data, 0, tur);
  return {
    httpOk: ok,
    httpDurum: status,
    isError,
    hata,
    sekil,
    govdeVar,
    enUzunDizgi: enUzunDizgiUzunlugu(r0?.Data),
    icerikGibi: typeof icerik === 'string' ? govdeAdayi(tur, icerik) : null,
    metinler: !govdeVar || isError === true ? kisaMetinler(r0 ?? data, 3) : [],
  };
};

/** Kimliğin DEĞERİNİ vermeden biçimi: uzunluk, süslü parantez, harf büyüklüğü. Dizgi değilse ya da boşsa `null`. */
export const kimlikBicimi = (ham: unknown): { uzunluk: number; parantezli: boolean; harf: 'büyük' | 'küçük' | 'karışık' | 'yok' } | null => {
  if (typeof ham !== 'string' || ham.trim() === '') return null;
  const buyuk = /[A-Z]/.test(ham);
  const kucuk = /[a-z]/.test(ham);
  return {
    uzunluk: ham.length,
    parantezli: ham.startsWith('{') && ham.endsWith('}'),
    harf: buyuk && kucuk ? 'karışık' : buyuk ? 'büyük' : kucuk ? 'küçük' : 'yok',
  };
};

/** Tarihin `simdi`'ye göre tam gün yaşı; çözülemezse ya da gelecekteyse `null`. */
export const yasGun = (tarih: unknown, simdi: number): number | null => {
  const t = Date.parse(String(tarih).slice(0, 10));
  if (!Number.isFinite(t)) return null;
  const fark = simdi - t;
  return fark < 0 ? null : Math.floor(fark / 86_400_000);
};
