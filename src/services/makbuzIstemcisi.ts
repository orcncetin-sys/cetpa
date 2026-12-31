/**
 * makbuzIstemcisi.ts: tahsilat makbuzunun istemci yardımcıları (şartname «Tahsilat makbuzu» MK9, MK13 – MK15): uç çağrıları,
 * PDF indirme ve kaşe görselinin yüklemeden önce hazırlanması. PDF modülü (jsPDF) yalnız indirme anında yüklenir.
 */
import { authFetch } from './authFetch';
import { methodTunnel } from '../lib/dbClient';
import { tahsilatMakbuzuMetni } from '../i18n/tahsilatMakbuzu';
import type { BasilacakMakbuz, MakbuzBasim } from '../utils/tahsilatMakbuzuPdf';
import type { DisaridaNedeni, MakbuzYontemi } from '../server/rapor/tahsilatMakbuzuAdaylari';
import type { IptalNedeni } from '../server/rapor/tahsilatMakbuzuPlani';

type Dil = 'tr' | 'en';

/** `tahsilatMakbuzlari` belgesinin ekranın okuduğu alanları. */
export interface Makbuz extends BasilacakMakbuz {
  id: string;
  cariKod: string;
  kaynak: { guid: string };
}

/** `GET /api/muhasebe/tahsilat-makbuzu/onizleme` yanıtı. */
export interface MakbuzOnizleme {
  yeni: number;
  olasiYineleme: number;
  adet: number;
  toplamKurus: number;
  ozet: string;
  tasinacak: { no: string; neden: IptalNedeni }[];
  iptalEdilecek: { no: string; neden: IptalNedeni }[];
  ilkTarih: string | null;
  sonTarih: string | null;
  yontem: Record<MakbuzYontemi | 'yontemsiz', number>;
  disarida: {
    neden: DisaridaNedeni; cariAd: string; tarih: string | null; tutar: number | null;
    evrakTipi: number | string | null; cinsi: number | string | null; virmanCariAd?: string;
  }[];
}

export interface MakbuzVerSonucu { verilen: number; tasinan: number; iptalEdilen: number; ilkNo: string | null; sonNo: string | null }

const UC = '/api/muhasebe/tahsilat-makbuzu';
const EK_UCU = '/api/firma-kimligi/makbuz-ekleri';

/** Sunucunun `error` metnini taşır; yanıt hiç okunamazsa `yanitYok` metni. */
async function istek<T>(dil: Dil, url: string, init?: RequestInit, yanitYok: 'sunucuYok' | 'islemBelirsiz' = 'sunucuYok'): Promise<T> {
  const m = tahsilatMakbuzuMetni(dil);
  let yanit: Response;
  let govde: { success?: unknown; error?: unknown };
  try {
    yanit = await authFetch(url, init);
    govde = await yanit.json() as typeof govde;
  } catch {
    throw new Error(m[yanitYok]);
  }
  if (!yanit.ok || govde.success !== true) {
    throw new Error(typeof govde.error === 'string' && govde.error ? govde.error : m.istekBasarisiz);
  }
  return govde as T;
}

const jsonGovde = (method: 'POST' | 'PUT', govde: unknown): RequestInit => {
  const t = methodTunnel(method);
  return { method: t.method, headers: { 'Content-Type': 'application/json', ...t.header }, body: JSON.stringify(govde) };
};

export const basimOku = (dil: Dil): Promise<MakbuzBasim> => istek<MakbuzBasim>(dil, `${UC}/basim`);
export const onizlemeOku = (dil: Dil): Promise<MakbuzOnizleme> => istek<MakbuzOnizleme>(dil, `${UC}/onizleme`);
/** Onaylanan planı uygular: gövde önizlemeden AYNEN alınır. */
export const makbuzVer = (dil: Dil, o: Pick<MakbuzOnizleme, 'adet' | 'toplamKurus' | 'ozet'>): Promise<MakbuzVerSonucu> =>
  istek<MakbuzVerSonucu>(dil, `${UC}/ver`, jsonGovde('POST', { adet: o.adet, toplamKurus: o.toplamKurus, ozet: o.ozet }), 'islemBelirsiz');

export const ekleriOku = async (dil: Dil): Promise<MakbuzBasim['ek']> => (await istek<{ ek: MakbuzBasim['ek'] }>(dil, EK_UCU)).ek;
/** Yalnız verilen alanlar değişir; `null` siler. `kase` ham base64'tür (veri adresi öneki olmadan). */
export const ekleriKaydet = async (dil: Dil, yama: Partial<MakbuzBasim['ek']>): Promise<MakbuzBasim['ek']> =>
  (await istek<{ ek: MakbuzBasim['ek'] }>(dil, EK_UCU, jsonGovde('PUT', yama))).ek;

/** `basim` okunamazsa PDF ÜRETİLMEZ (hata fırlar). `null` = boş form. */
export async function makbuzIndir(dil: Dil, makbuzlar: readonly Makbuz[] | null): Promise<void> {
  const basim = await basimOku(dil);
  const pdf = await import('../utils/tahsilatMakbuzuPdf');
  try {
    if (makbuzlar) await pdf.tahsilatMakbuzuPdfIndir(makbuzlar, basim);
    else await pdf.bosMakbuzPdfIndir(basim);
  } catch (e) {
    if (e instanceof pdf.MakbuzPdfHatasi) throw new Error(tahsilatMakbuzuMetni(dil)[e.kod]);
    throw e;
  }
}

/** Sunucunun sınırları (makbuzEkleriRoutes.ts). */
const EN_COK_EN = 2000;
const EN_COK_BOY = 1000;
const EN_COK_BAYT = 400 * 1024;

/**
 * Görseli beyaz tuvale düzleştirir (PDF'te saydamlık maskesi kalmasın: çıktı JPEG), sunucu sınırlarına küçültür ve veri
 * adresi döndürür.
 */
export async function gorseliHazirla(dil: Dil, dosya: Blob): Promise<string> {
  const m = tahsilatMakbuzuMetni(dil);
  const bmp = await createImageBitmap(dosya).catch(() => null);
  if (!bmp || !(bmp.width > 0) || !(bmp.height > 0)) throw new Error(m.gorselOkunamadi);
  const olcek = Math.min(1, EN_COK_EN / bmp.width, EN_COK_BOY / bmp.height);
  const tuval = document.createElement('canvas');
  tuval.width = Math.max(1, Math.floor(bmp.width * olcek));
  tuval.height = Math.max(1, Math.floor(bmp.height * olcek));
  const ctx = tuval.getContext('2d');
  if (!ctx) throw new Error(m.gorselOkunamadi);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, tuval.width, tuval.height);
  ctx.drawImage(bmp, 0, 0, tuval.width, tuval.height);
  for (const kalite of [0.92, 0.8, 0.65]) {
    const adres = tuval.toDataURL('image/jpeg', kalite);
    // base64 4 karakter = 3 bayt (dolgu payı yukarı yuvarlanır: sınırda güvenli taraf).
    if ((adres.length - adres.indexOf(',') - 1) * 3 / 4 <= EN_COK_BAYT) return adres;
  }
  throw new Error(m.gorselBuyuk);
}
