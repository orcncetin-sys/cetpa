/**
 * bankaEkstreIstemcisi.ts — banka ekstresi yükleme ve geri alma istekleri (uçlar: `src/server/routes/bankaEkstreRoutes.ts`).
 *
 * Değişmezler:
 *  • `authFetch` (Firebase belirteci). Gövde verildiğinde içerik türünü kendisi EKLEMEZ: `Content-Type` burada yazılır.
 *  • Geri alma DELETE'i TÜNELLENİR (`methodTunnel`: POST + `X-Cetpa-Method`); öndeki IIS düz DELETE'i 403 ile keser.
 *  • ASLA fırlatmaz: sunucunun `error` metni varsa o, yoksa sabit metin. 413'te sabit «dosya çok büyük» metni.
 *  • 2xx gövdesi beklenen alanları taşımıyorsa başarı SAYILMAZ (sayı uydurulmaz).
 */
import { authFetch } from './authFetch';
import { methodTunnel } from '../lib/dbClient';
import type { EkstreSatiri } from '../utils/muhasebe/ekstreOku';

export interface EkstreGovdesi {
  accountId: string;
  dosyaAdi?: string;
  costCenterId?: string;
  costCenterName?: string;
  satirlar: EkstreSatiri[];
}

type Dil = 'tr' | 'en';
export interface EkstreHatasi { ok: false; hata: string; durum?: number }
export type EkstreIceAktarSonucu =
  | { ok: true; eklenen: number; zatenVar: number; parti: string; ilkTarih: string; sonTarih: string }
  | EkstreHatasi;
export type EkstreGeriAlSonucu = { ok: true; silinen: number } | EkstreHatasi;

const METIN = {
  tr: {
    ag: 'Sunucuya ulaşılamadı; yeniden deneyin.',
    buyuk: 'Dosya çok büyük; ekstreyi döneme bölün.',
    iceAktar: 'Ekstre içe aktarılamadı.',
    geriAl: 'Yükleme geri alınamadı.',
  },
  en: {
    ag: 'Could not reach the server; try again.',
    buyuk: 'File too large; split the statement by period.',
    iceAktar: 'The statement could not be imported.',
    geriAl: 'The upload could not be undone.',
  },
} as const;

const sayi = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** POST + JSON gövde; 2xx gövdesini `coz`'e verir. `coz` `null` dönerse başarısız sayılır. */
async function gonder<T>(
  adres: string, basliklar: Record<string, string>, govde: unknown, dil: Dil, varsayilan: string,
  coz: (g: Record<string, unknown>) => T | null,
): Promise<T | EkstreHatasi> {
  try {
    const yanit = await authFetch(adres, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...basliklar },
      body: JSON.stringify(govde),
    });
    const ham: unknown = await yanit.json().catch(() => null);
    const g = ham !== null && typeof ham === 'object' ? (ham as Record<string, unknown>) : {};
    if (yanit.status === 413) return { ok: false, hata: METIN[dil].buyuk, durum: 413 };
    const sonuc = yanit.ok && g.success === true ? coz(g) : null;
    if (sonuc !== null) return sonuc;
    return { ok: false, hata: typeof g.error === 'string' && g.error !== '' ? g.error : varsayilan, durum: yanit.status };
  } catch {
    return { ok: false, hata: METIN[dil].ag };
  }
}

export function ekstreIceAktar(govde: EkstreGovdesi, dil: Dil = 'tr'): Promise<EkstreIceAktarSonucu> {
  return gonder<EkstreIceAktarSonucu>('/api/banka/ekstre-ice-aktar', {}, govde, dil, METIN[dil].iceAktar, g => {
    const { eklenen, zatenVar, parti, ilkTarih, sonTarih } = g;
    return sayi(eklenen) && sayi(zatenVar) && typeof parti === 'string' && typeof ilkTarih === 'string' && typeof sonTarih === 'string'
      ? { ok: true, eklenen, zatenVar, parti, ilkTarih, sonTarih }
      : null;
  });
}

export function ekstrePartisiGeriAl(parti: string, dil: Dil = 'tr'): Promise<EkstreGeriAlSonucu> {
  return gonder<EkstreGeriAlSonucu>(
    `/api/banka/ekstre-partisi/${encodeURIComponent(parti)}`, { ...methodTunnel('DELETE').header }, {}, dil, METIN[dil].geriAl,
    g => (sayi(g.silinen) ? { ok: true, silinen: g.silinen } : null),
  );
}
