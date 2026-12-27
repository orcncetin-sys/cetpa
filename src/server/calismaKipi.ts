/**
 * Çalışma kipi — tek anahtar `CETPA_KIP` (şartname G1 deneme yalıtımı A1). Saf modül: kip yalnız ortamdan okunur, ayar
 * belgesinden / veritabanından asla. Tanımsız ya da boş = canlı; tam `deneme` = deneme; başka her değer yapılandırma
 * hatasıdır ve süreç açılmaz (`kipAcilisSorunlari`), yanlış yazım sessizce canlı sayılmasın.
 */
import { parse } from 'pg-connection-string';

type Ortam = Readonly<Record<string, string | undefined>>;

export type CalismaKipi = 'canli' | 'deneme';

/** Kırpma ve harf hoşgörüsü YOK. Ortam HER çağrıda okunur: ortam dosyası `server.ts` içinde sonradan yüklenir. */
export function calismaKipi(ortam: Ortam = process.env): CalismaKipi {
  return ortam.CETPA_KIP === 'deneme' ? 'deneme' : 'canli';
}

export function denemeMi(): boolean {
  return calismaKipi() === 'deneme';
}

export class DenemeKipiHatasi extends Error {
  constructor() {
    super('Deneme ortamında dış sisteme istek kapalı.');
    this.name = 'DenemeKipiHatasi';
  }
}

const DENEME_EKI = /_(staging|deneme)$/;
const GERI_DONGU: ReadonlySet<string> = new Set(['127.0.0.1', '::1', 'localhost']);

/** Veritabanı adı; `null` = adres ayrıştırılamadı, `''` = adreste ad yok. `new URL` soketli biçimlerde yanılır. */
function veritabaniAdi(adres: string): string | null {
  try {
    return parse(adres).database ?? '';
  } catch {
    return null;
  }
}

/**
 * Açılışı durduran sorunlar (boş dizi = açılabilir). İletiler ASCII'dir ve adres, parola ya da değer TAŞIMAZ.
 * `dinlemeAdresi`: sunucunun dinleyeceği çözülmüş ana makine (`dinlemeAnaMakinesi`).
 */
export function kipAcilisSorunlari(ortam: Ortam, dinlemeAdresi: string): string[] {
  const sorunlar: string[] = [];
  if (ortam.CETPA_KIP && ortam.CETPA_KIP !== 'deneme') {
    sorunlar.push('CETPA_KIP degeri taninmiyor: yalniz deneme ya da bos olabilir.');
  }
  const deneme = calismaKipi(ortam) === 'deneme';
  const adres = ortam.DATABASE_URL;
  const ad = adres ? veritabaniAdi(adres) : null;
  if (!deneme) {
    if (ad !== null && DENEME_EKI.test(ad)) sorunlar.push('Canli kipte veritabani adi _staging ya da _deneme ile bitemez.');
    return sorunlar;
  }
  if (!adres) sorunlar.push('Deneme kipinde DATABASE_URL zorunlu.');
  else if (ad === null) sorunlar.push('Deneme kipinde DATABASE_URL ayristirilamiyor.');
  else if (!DENEME_EKI.test(ad)) sorunlar.push('Deneme kipinde veritabani adi _staging ya da _deneme ile bitmeli.');
  if (!GERI_DONGU.has(dinlemeAdresi)) sorunlar.push('Deneme kipinde dinleme adresi geri dongu olmali (LISTEN_HOST).');
  return sorunlar;
}
