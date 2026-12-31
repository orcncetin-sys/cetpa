/**
 * siparisKarIstemcisi.ts: `GET /api/reports/siparis-karlari` istemcisi (şartname «siparis-kar» SK4).
 *
 * HATA FIRLATILIR: HTTP hatası ya da beklenmeyen biçim boş listeye ÇEVRİLMEZ (boş liste ekranda «faturanız bulunamadı» diye okunurdu).
 */
import { authFetch } from './authFetch';
import type { SiparisFaturaKari } from '../server/rapor/siparisKarlari';

const UC = '/api/reports/siparis-karlari';
const NEDENLER: readonly unknown[] = [null, 'kartKapali', 'hesapDisi', 'netBilinmiyor', 'alisYetmiyor'];

const nesne = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
/** Sonlu sayı ya da «bilinmiyor» (`null`); eksik alan ve metin kabul edilmez. */
const tutar = (x: unknown): boolean => x === null || (typeof x === 'number' && Number.isFinite(x));

const satirMi = (s: unknown): boolean =>
  nesne(s) && typeof s.stokKodu === 'string' && NEDENLER.includes(s.neden)
  && tutar(s.miktar) && tutar(s.net) && tutar(s.masraf) && tutar(s.maliyet);

const faturaMi = (f: unknown): boolean =>
  nesne(f) && Number.isInteger(f.yil) && typeof f.seri === 'string' && typeof f.sira === 'string'
  && tutar(f.net) && tutar(f.masraf) && tutar(f.maliyet) && Number.isInteger(f.karsizSatir)
  && typeof f.alisIadesi === 'boolean' && typeof f.irsaliyeli === 'boolean'
  && Array.isArray(f.satirlar) && f.satirlar.every(satirMi);

export async function siparisKarlariGetir(): Promise<SiparisFaturaKari[]> {
  const r = await authFetch(UC);
  if (!r.ok) throw new Error(`Sipariş kârları alınamadı (${r.status}).`);
  const g: unknown = await r.json();
  if (!nesne(g) || g.success !== true || !Array.isArray(g.faturalar) || !g.faturalar.every(faturaMi)) {
    throw new Error('Sipariş kârları yanıtı okunamadı.');
  }
  return g.faturalar as SiparisFaturaKari[];
}
