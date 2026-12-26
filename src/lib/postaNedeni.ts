/**
 * postaNedeni.ts — giden postanın başarısızlık nedeni: KAPALI küme ve ekran metni, TEK yerde (26.12.2026).
 *
 * Sunucu (`src/server/smtpPosta.ts` ve uçlar) VE istemci buradan içe aktarır; SMTP modülü istemciye alınamaz.
 * Çalışma zamanı bağımlılığı YOK (tip içe aktarımı derlemede düşer). Metinler ham SMTP / sağlayıcı hata metni
 * taşımaz; yalnız kapalı kümeden bir kod çevrilir.
 */
import type { MagazaBildirimHataSinifi } from './magazaTalep.js';

/** `smtpIletiGonder` / `postaSondasi` başarısızlık nedeni. SMTP sınıfları mağaza bildirimiyle ORTAK kümedir. */
export type PostaNedeni = 'yapilandirilmamis' | 'kapali' | 'dis-alici' | 'gecersiz-alici' | 'belirsiz' | MagazaBildirimHataSinifi;
/** Toplu kampanyada ek olarak: alıcıya gönderim hiç DENENMEDİ. */
export type KampanyaNedeni = PostaNedeni | 'sure-doldu' | 'durduruldu';

type Dil = 'tr' | 'en';

/** Toplu kampanyada tek istekte en çok alıcı; sunucu reddeder, istemci istekten önce söyler. */
export const KAMPANYA_ALICI_TAVANI = 50;

/** Zamanlanmış işin koşu kaydındaki neden: bağlantı kurulamadı / yanıt gelmedi ağ hatasıdır, gerisi rettir. */
export const postaKosuNedeni = (neden: PostaNedeni): 'ag-hatasi' | 'posta-reddedildi' =>
  (neden === 'baglanti' || neden === 'belirsiz' ? 'ag-hatasi' : 'posta-reddedildi');

const OZEL_METINLER: Record<Exclude<KampanyaNedeni, MagazaBildirimHataSinifi>, Record<Dil, string>> = {
  yapilandirilmamis: { tr: 'Posta sunucusu ayarı eksik.', en: 'Mail server settings are incomplete.' },
  kapali: { tr: 'Posta gönderimi bu ortamda kapalı.', en: 'Mail sending is turned off in this environment.' },
  'dis-alici': {
    tr: 'Bu adres şirket alan adının dışında. Dış alıcıya posta için sunucuda posta kutusu kimliği tanımlı olmalı.',
    en: 'This address is outside the company domain. External recipients need mailbox credentials on the server.',
  },
  'gecersiz-alici': { tr: 'E-posta adresi geçersiz.', en: 'Invalid email address.' },
  belirsiz: {
    tr: 'Posta sunucusu zamanında yanıt vermedi; ileti gitmiş olabilir. Yeniden göndermeden önce alıcıya sorun.',
    en: 'The mail server did not answer in time; the message may have been sent. Check with the recipient first.',
  },
  'sure-doldu': { tr: 'Süre doldu; bu alıcıya gönderim denenmedi.', en: 'Time limit reached; this recipient was not attempted.' },
  durduruldu: { tr: 'Art arda bağlantı hatası; bu alıcıya gönderim denenmedi.', en: 'Repeated connection failures; not attempted.' },
};

const ozelMi = (neden: KampanyaNedeni): neden is keyof typeof OZEL_METINLER => Object.prototype.hasOwnProperty.call(OZEL_METINLER, neden);

/** SMTP sınıflarının tamamı: yeni sınıf eklenince derleme burada durur. */
const SMTP_SINIFLARI: Record<MagazaBildirimHataSinifi, true> = {
  kimlik: true, tls: true, baglanti: true, 'gonderen-reddi': true, 'alici-reddi': true, diger: true,
};

/** Nedenin ekran metni. SMTP sınıfı: «kabul etmedi (<sınıf>)». Kümede olmayan değer ekrana aynen BASILMAZ. */
export function postaNedeniMetni(neden: KampanyaNedeni, dil: 'tr' | 'en'): string {
  if (ozelMi(neden)) return OZEL_METINLER[neden][dil];
  // Çalışma anında küme dışı değer gelebilir (istemci ile sunucu farklı sürümdeyken).
  if (!Object.prototype.hasOwnProperty.call(SMTP_SINIFLARI, neden)) return dil === 'tr' ? 'Posta gönderilemedi.' : 'The message could not be sent.';
  return dil === 'tr'
    ? `Posta sunucusu iletiyi kabul etmedi (${neden}).`
    : `The mail server did not accept the message (${neden}).`;
}
