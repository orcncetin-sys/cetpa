/**
 * istemciHatasi.ts — tarayıcı hata bildiriminin ORTAK SÖZLEŞMESİ (YY-1.1; 12.12.2026). Sunucu ve istemci aynı sabitleri okur.
 *
 *  • `POST /api/istemci-hatasi`  — bildirim (gövde `IstemciHatasiGovdesi`; yanıt `IstemciHatasiYaniti`, ya da boş gövdeli ret).
 *  • `GET  /api/istemci-hatalari` — Yönetici kartı (yanıt `IstemciHatalariYaniti`).
 * Saf modül: tarayıcıda da yüklenir.
 */

export const ISTEMCI_HATASI_UCU = '/api/istemci-hatasi';
export const ISTEMCI_HATALARI_UCU = '/api/istemci-hatalari';

/** Saklanan `tur` değerleri. Gövdede bilinmeyen değer `diger` olarak yazılır. */
export const HATA_TURLERI = ['error', 'unhandledrejection', 'react-sinir', 'sessiz', 'parca', 'diger'] as const;
export type HataTuru = (typeof HATA_TURLERI)[number];
/** İstemcinin GÖNDEREBİLECEĞİ türler (`diger` sunucunun düşme değeridir). */
export type GonderilenHataTuru = Exclude<HataTuru, 'diger'>;

/** Çekirdek türler: gerçek, kullanıcıya dönük hata. Bekçi eşiği ve günlük tavanın «çekirdek» kovası yalnız bunları sayar. */
export const CEKIRDEK_HATA_TURLERI: readonly HataTuru[] = ['error', 'unhandledrejection', 'react-sinir'];

/** Alan üst sınırları (UTF-16 kod birimi). Sunucu bunlarla kırpar; istemci de aynı sınırla kırpmalıdır. */
export const HATA_ALAN_SINIRLARI = {
  ileti: 1000,
  yigin: 3000,
  bilesenYigini: 2000,
  altSekme: 64,
  yol: 200,
  kaynak: 200,
  tarayici: 300,
} as const;

/** Sunucunun gövde ayrıştırıcısının üst sınırı (bayt). */
export const HATA_GOVDE_SINIRI_BAYT = 16 * 1024;
/** İstemcinin gövdeyi kendi kırpacağı eşik (bayt): aşılırsa önce `yigin`, sonra `bilesenYigini` kırpılır (Türkçe harf 2 bayt, JSON kaçışları). */
export const HATA_ISTEMCI_GOVDE_ESIGI_BAYT = 14 * 1024;

/** `altSekme` biçimi: küçük harf, rakam, `_`, `-`; en çok 64. Uymayan değer sunucuda boş yazılır. */
export const ALT_SEKME_DESENI = /^[a-z0-9_-]{1,64}$/;

/** İstemcinin gönderdiği gövde. Hepsi isteğe bağlıdır; `ileti` ve `yigin` ikisi de boşsa sunucu 400 döner. */
export interface IstemciHatasiGovdesi {
  tur?: GonderilenHataTuru;
  ileti?: string;
  yigin?: string;
  bilesenYigini?: string;
  /** `TOP_LEVEL_TABS` üyesi sekme KİMLİĞİ (etiket değil); bilinmeyen sunucuda `diger`. */
  sekme?: string;
  altSekme?: string;
  /** Gömülü paket sürümü (16 haneli küçük harfli onaltılık); geliştirmede yok → GÖNDERİLMEZ (uydurulmaz). */
  surum?: string;
  /** Yalnız `pathname`. */
  yol?: string;
  /** `sessiz` türde özgün tür ve koleksiyon: `sessiz:<tür>:<koleksiyon>`. */
  kaynak?: string;
  tarayici?: string;
}

/** `POST /api/istemci-hatasi` yanıtları: 200 `{ kaydedildi: true }`; 202 `{ kaydedildi: false, neden }`. 400 / 413 / 429: `{ error }`. */
export type IstemciHatasiYaniti =
  | { kaydedildi: true }
  | { kaydedildi: false; neden: 'kiraci-yok' | 'gunluk-tavan' };

/** Yönetici kartının bir satırı (eski şemalı kayıtlar da bu biçime çevrilir; e-posta ASLA yok). */
export interface IstemciHatasiKaydi {
  id: string;
  /** ISO 8601 (kaydın sunucuya yazıldığı an). */
  zaman: string;
  tur: HataTuru;
  ileti: string;
  yigin: string;
  bilesenYigini: string;
  /** Eski kayıtta ya da boşsa `bilinmiyor`. */
  sekme: string;
  altSekme: string;
  surum: string;
  yol: string;
  kaynak: string;
  tarayici: string;
}

/** Sekme × sürüm sayımı. `cekirdek` = çekirdek türlerin sayısı (eski şemalı kayıtlar çekirdek sayılır). */
export interface IstemciHatasiSayimi { sekme: string; surum: string; sayi: number; cekirdek: number }

export interface IstemciHatalariYaniti {
  /** En yeni 100 kayıt, en yeniden eskiye. */
  kayitlar: IstemciHatasiKaydi[];
  sayimlar: { son24Saat: IstemciHatasiSayimi[]; son7Gun: IstemciHatasiSayimi[] };
}
