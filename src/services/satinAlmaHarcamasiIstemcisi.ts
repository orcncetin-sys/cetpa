/**
 * satinAlmaHarcamasiIstemcisi.ts: `GET /api/reports/satin-alma-harcamasi` istemcisi (şartname HU1 / BE2).
 *
 * HATA FIRLATILIR: HTTP hatası ya da beklenmeyen biçim boş / sıfır harcamaya ÇEVRİLMEZ. Bozuk tek bir giriş de yanıtın tümünü
 * düşürür: atlanan kategori ekranda «0 harcandı» diye okunurdu.
 */
import { authFetch } from './authFetch';
import type { Harcama } from '../server/rapor/satinAlmaHarcamasi';

const UC = '/api/reports/satin-alma-harcamasi';

const nesne = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const tutarMi = (x: unknown): boolean => typeof x === 'number' && Number.isFinite(x);
const sayacMi = (x: unknown): boolean => Number.isInteger(x) && (x as number) >= 0;

const ayMi = (a: unknown): boolean =>
  nesne(a) && typeof a.ay === 'string' && sayacMi(a.netiBilinmeyenSatir) && sayacMi(a.faturasizGirisSatiri)
  && nesne(a.kategorisiz) && tutarMi(a.kategorisiz.tutar) && sayacMi(a.kategorisiz.stokKodu)
  && Array.isArray(a.kategoriler) && a.kategoriler.every(k => nesne(k) && typeof k.kategori === 'string' && tutarMi(k.tutar));

/** `aylar`: `YYYY-MM`, tekrarsız, 1-24 (`utils/satinAlma/butce.butceAylari`). */
export async function satinAlmaHarcamasiGetir(aylar: readonly string[]): Promise<Harcama> {
  const r = await authFetch(`${UC}?aylar=${aylar.join(',')}`);
  if (!r.ok) throw new Error(`Satın alma harcaması alınamadı (${r.status}).`);
  const g: unknown = await r.json();
  if (!nesne(g) || g.success !== true || !sayacMi(g.gunuOkunamayanSatir) || !Array.isArray(g.aylar) || !g.aylar.every(ayMi)) {
    throw new Error('Satın alma harcaması yanıtı okunamadı.');
  }
  return { gunuOkunamayanSatir: g.gunuOkunamayanSatir as number, aylar: g.aylar as Harcama['aylar'] };
}
