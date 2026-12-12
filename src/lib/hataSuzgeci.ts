/**
 * hataSuzgeci.ts — tarayıcı hata bildiriminin KİŞİSEL VERİ SÜZGECİ (YY-1.1, K3; 12.12.2026). Sunucu (`src/server/istemciHatasiBelgesi.ts`)
 * ve istemci (`src/services/errorLogger.ts`) AYNI işlevi kullanır: istemci süzmeyi unutsa da sunucu süzer; sunucu kırpmadan ÖNCE süzer.
 *
 * SAF modül: tarayıcıda da, Node'da da yüklenir (Node'a özgü içe aktarma yok).
 *
 * NE SÜZÜLÜR (hepsi doğrusal; sınırlı niceleyici ya da ayrık sınıf — 16 KB'lık en kötü girdide 50 ms altı, test eder):
 *  • adres kullanıcı bilgisi  `https://kullanici:parola@host/yol` → `https://host/yol`
 *  • adres sorgusu ve parçası `https://h/a.js?t=1:431:10#x` → `https://h/a.js:431:10` (yol aynen; sondaki `:satır:sütun` KORUNUR).
 *    Şemasız dosya yolu da (`/src/App.tsx?t=1:431:10`) aynı kuraldan geçer.
 *  • e-posta → `«e-posta»` (yerel kısım `/` ve `:` içermez; alan kısmı harfle başlar, en az bir nokta ve alfabetik uzantı ister;
 *    `@kapsam/paket` yolu ve `paket@4.17.21` e-posta DEĞİLDİR)
 *  • jeton → `«gizli»`: `Authorization: <değer>`, `Bearer <değer>`, JWT (`eyJ….….…`) ve boşluk / `/` / `.` / `:` ile BİTİŞİK OLMAYAN,
 *    en az 33 karakterli `[A-Za-z0-9_-]` öbeği (en az bir rakam VE bir harf). Dosya yolu, paket parça adı (`Muhasebe…-DXcj3p0a.js`) bu
 *    yüzden eşleşmez: öbeğin yanında `/` ya da `.` vardır.
 *  • numara → `«numara»`: tam 10 ya da 11 haneli rakam öbeği (vergi / kimlik numarası olabilir). Yanında harf, rakam, `_`, `-` ya da
 *    ondalık nokta+rakam olan öbek (13 haneli `Date.now()`, `0123456789abcdef` sürüm karması, `FTR2026000000123`, `CTP-12345678901`) bozulmaz.
 *
 * NE SÜZÜLMEZ (SINIRLAMA — bilerek, şartname K3): 12 ve üstü haneli öbek (IBAN, kart numarası, 16 haneli sürüm karması rakam çalışmaları ile
 * ayırt edilemez), boşluklu / noktalı telefon, serbest metindeki ad-soyad, sorgusu şemasız ve uzantısız yolda (`/orders?invite=…`) kalan
 * jeton (33+ karakterse jeton kuralı yakalar), 33 karakterden kısa jeton. Süzgeç savunmanın son katmanıdır; asıl önlem hata iletisine
 * kişisel veri GÖMMEMEKTİR (`handleFirestoreError` ve benzeri).
 *
 * SIRA SÖZLEŞMEDİR: tip denetimi → SÜZ → KIRP (`suzVeKirp`). Önce kırpılırsa sınırda kesilen e-posta (`…@fir`) ve 40 karakterlik jeton (32'ye düşer)
 * süzgeçten kaçar.
 */

/** Süzgecin okuduğu en çok karakter. Bildirimde saklanan her alan ≤ 3.000 karakterdir; kuyruğu kimse okumaz. Üst sınır, devasa ileti
 *  (ör. 1 MB'lık yanıt metni) süzgecin CPU'sunu tüketmesin diye. */
const GIRDI_UST_SINIRI = 32_000;

const E_POSTA = '«e-posta»';
const GIZLI = '«gizli»';
const NUMARA = '«numara»';

// ── Desenler (tek yerde; her biri sınırlı / ayrık sınıflı) ──────────────────────────────────────────────────────────────────
/** `şema://kullanıcı[:parola]@` — kullanıcı bilgisi `/ ? # @` ve boşluk içermez. */
const ADRES_KULLANICI_BILGISI = /\b([a-z][a-z0-9+.-]{1,15}:\/\/)[^\s/?#@]{1,200}@/gi;
/** Şemalı adres: boşluk, tırnak ve parantez adresin sonudur (yığın satırı `(https://…:1:2)` biçimindedir). */
const SEMALI_ADRES = /\b(?:https?|wss?):\/\/[^\s'"<>()[\]{}]{1,2000}/gi;
/** Şemasız dosya yolu + sorgu: `…/App.tsx?t=1765500000000:431:10`. Uzantı kümesi bilinen kaynak / varlık dosyalarıdır. Eşleşme YALNIZ öbek başında
 *  denenir (başındaki bakış-geri): aksi hâlde uzun bir öbeğin her konumundan 500 karakterlik tarama başlar (16 KB'ta ~25 ms). */
const DOSYA_SORGUSU = /(?<![^\s'"<>()[\]{}?])([^\s'"<>()[\]{}?]{1,500}?\.(?:[cm]?[jt]sx?|css|html?|map|json|wasm|svg|vue))\?[^\s'"<>()[\]{}]{0,2000}/gi;
const AUTHORIZATION = /(\bAuthorization\s*[:=]\s*)(?:(?:Bearer|Basic)\s+)?[^\s'",;]{1,2000}/gi;
const BEARER = /(\bBearer\s+)[^\s'",;)]{4,2000}/gi;
const JWT = /\beyJ[A-Za-z0-9_-]{4,2000}\.[A-Za-z0-9_-]{4,2000}\.[A-Za-z0-9_-]{0,2000}/g;
/** Yerel kısım ve alan kısmı Unicode harf / rakam kabul eder (Türkçe yerel kısım). `/` ve `:` yerel kısma GİRMEZ. */
const E_POSTA_DESENI = /(?<![\p{L}\p{N}._%+-])[\p{L}\p{N}._%+-]{1,64}@(?=\p{L})(?:[\p{L}\p{N}](?:[\p{L}\p{N}-]{0,61}[\p{L}\p{N}])?\.){1,5}\p{L}{2,24}(?![\p{L}\p{N}-])/gu;
/** 33+ karakterlik öbek; kenarında `/ . :` ya da öbek karakteri olamaz (bir yol / paket adının parçası değil, tek başına duran değer). */
const UZUN_OBEK = /(?<![A-Za-z0-9_\-/.:])[A-Za-z0-9_-]{33,}(?![A-Za-z0-9_\-/.:])/g;
/** Tam 10–11 haneli rakam öbeği; harf, rakam, `_`, `-` ve ondalık nokta komşuluğu bozulmaz bırakır. */
const NUMARA_DESENI = /(?<![0-9A-Za-z_-]|\d\.)\d{10,11}(?![0-9A-Za-z_-]|\.\d)/g;
const SATIR_SUTUN_SONEKI = /(?::\d{1,7}){1,2}$/;

/** `kuyruk` sorgunun / parçanın tamamı; sondaki `:satır[:sütun]` korunur. */
const koordinatlar = (kuyruk: string): string => SATIR_SUTUN_SONEKI.exec(kuyruk)?.[0] ?? '';

/** Şemalı adresin sorgu ve parçasını atar; sondaki `:satır:sütun` kalır. */
function adresSorgusunuAt(adres: string): string {
  const i = adres.search(/[?#]/);
  if (i < 0) return adres;
  return adres.slice(0, i) + koordinatlar(adres.slice(i));
}

/** Uzun öbek gerçekten bir jeton mu: en az bir rakam VE bir harf (yalnız harf: tanımlayıcı; yalnız rakam: numara). */
const jetonMu = (obek: string): boolean => /\d/.test(obek) && /[A-Za-z]/.test(obek);

/**
 * Metindeki kişisel veriyi ve sırları süzer. Metin olmayan girdi → `''`. Süzgeç idempotenttir.
 * Girdi ilk 32.000 karakterle sınırlıdır (üst sınırın gerekçesi yukarıda).
 */
export function kisiselVeriSuz(girdi: unknown): string {
  if (typeof girdi !== 'string' || girdi === '') return '';
  let s = girdi.length > GIRDI_UST_SINIRI ? girdi.slice(0, GIRDI_UST_SINIRI) : girdi;
  s = s.replace(ADRES_KULLANICI_BILGISI, '$1');
  s = s.replace(SEMALI_ADRES, adresSorgusunuAt);
  s = s.replace(DOSYA_SORGUSU, (eslesme: string, yol: string) => yol + koordinatlar(eslesme.slice(yol.length)));
  s = s.replace(AUTHORIZATION, `$1${GIZLI}`);
  s = s.replace(BEARER, `$1${GIZLI}`);
  s = s.replace(JWT, GIZLI);
  s = s.replace(E_POSTA_DESENI, E_POSTA);
  s = s.replace(UZUN_OBEK, obek => (jetonMu(obek) ? GIZLI : obek));
  s = s.replace(NUMARA_DESENI, NUMARA);
  return s;
}

/**
 * Süz → kırp (sıra sözleşmedir). `sinir` kod birimi cinsindendir; yüksek vekil çiftin yarısı bırakılmaz.
 * Metin olmayan girdi ve `sinir ≤ 0` → `''`.
 */
export function suzVeKirp(girdi: unknown, sinir: number): string {
  if (!(sinir > 0)) return '';
  const suzulmus = kisiselVeriSuz(girdi);
  if (suzulmus.length <= sinir) return suzulmus;
  const kirpilmis = suzulmus.slice(0, sinir);
  const son = kirpilmis.charCodeAt(kirpilmis.length - 1);
  return son >= 0xd800 && son <= 0xdbff ? kirpilmis.slice(0, -1) : kirpilmis;
}
