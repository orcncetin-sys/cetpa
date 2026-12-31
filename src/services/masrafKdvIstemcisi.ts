/**
 * masrafKdvIstemcisi.ts: `GET /api/reports/masraf-kdv` istemcisi (şartname «masraf-kdv» MK4).
 *
 * HATA FIRLATILIR: HTTP hatası ya da beklenmeyen biçim sıfır KDV'ye ÇEVRİLMEZ.
 */
import { authFetch } from './authFetch';
import type { MasrafKdvOzeti } from '../server/rapor/masrafKdv';

export type MasrafKdvYaniti = MasrafKdvOzeti & { ayna: { cariHareketSayisi: number } };

const UC = '/api/reports/masraf-kdv';

const nesne = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const sayiMi = (x: unknown): boolean => typeof x === 'number' && Number.isFinite(x);
const sayacMi = (x: unknown): boolean => Number.isInteger(x) && (x as number) >= 0;
const tutarMi = (t: unknown): boolean => nesne(t) && sayiMi(t.toplam) && sayacMi(t.bilinen) && sayacMi(t.bilinmeyen);
const kirilimMi = (k: unknown): boolean =>
  nesne(k) && (k.tur === null || sayiMi(k.tur)) && typeof k.kod === 'string' && sayacMi(k.adet) && tutarMi(k.kdv);

export async function masrafKdvGetir(yil: number, ay: number): Promise<MasrafKdvYaniti> {
  const r = await authFetch(`${UC}?yil=${yil}&ay=${ay}`);
  if (!r.ok) throw new Error(`Masraf faturalarının KDV'si alınamadı (${r.status}).`);
  const g: unknown = await r.json();
  if (!nesne(g) || g.success !== true || !tutarMi(g.kdv) || !sayacMi(g.adet) || !sayacMi(g.alanYok) || !sayacMi(g.tarihsiz)
    || !Array.isArray(g.kirilim) || !g.kirilim.every(kirilimMi) || !nesne(g.ayna) || !sayacMi(g.ayna.cariHareketSayisi)) {
    throw new Error('Masraf faturalarının KDV yanıtı okunamadı.');
  }
  const { success: _basari, ...veri } = g;
  return veri as unknown as MasrafKdvYaniti;
}
