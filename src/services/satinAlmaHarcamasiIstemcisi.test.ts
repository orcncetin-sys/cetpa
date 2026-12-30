/**
 * satinAlmaHarcamasiIstemcisi.test.ts: harcama ucunun istemcisi. Hata FIRLATILIR; bozuk yanıt 0'a çevrilmez. Veri uydurmadır.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { satinAlmaHarcamasiGetir } from './satinAlmaHarcamasiIstemcisi';
import { authFetch } from './authFetch';

vi.mock('./authFetch', () => ({ authFetch: vi.fn() }));
const istek = vi.mocked(authFetch);

const AY = {
  ay: '2026-12', kategoriler: [{ kategori: 'Deneme A', tutar: -5.25 }], kategorisiz: { tutar: 0, stokKodu: 0 },
  netiBilinmeyenSatir: 1, faturasizGirisSatiri: 0,
};
const GOVDE = { success: true, gunuOkunamayanSatir: 2, aylar: [AY] };
const yanit = (govde: unknown, durum = 200) => new Response(typeof govde === 'string' ? govde : JSON.stringify(govde), { status: durum });

beforeEach(() => { istek.mockReset(); });

describe('satinAlmaHarcamasiGetir', () => {
  it('ayları tek istekte sorar ve yanıtı döner', async () => {
    istek.mockResolvedValue(yanit(GOVDE));
    await expect(satinAlmaHarcamasiGetir(['2026-12', '2026-11'])).resolves.toEqual({ gunuOkunamayanSatir: 2, aylar: [AY] });
    expect(istek.mock.calls).toEqual([['/api/reports/satin-alma-harcamasi?aylar=2026-12,2026-11']]);
  });

  const bozukAy = (ek: object) => ({ ...GOVDE, aylar: [{ ...AY, ...ek }] });
  it.each<[string, unknown, number]>([
    ['HTTP 500, gövde başarılı GÖRÜNSE de', GOVDE, 500],
    ['HTTP 403', { error: 'yetki yok' }, 403],
    ['gövde JSON değil', '<html>', 200],
    ['gövde null', 'null', 200],
    ['success yok', { ...GOVDE, success: undefined }, 200],
    ['aylar dizi değil', { ...GOVDE, aylar: {} }, 200],
    ['sayaç yok', { ...GOVDE, gunuOkunamayanSatir: undefined }, 200],
    ['kategoriler yok', bozukAy({ kategoriler: undefined }), 200],
    ['tutar metin', bozukAy({ kategoriler: [{ kategori: 'Deneme A', tutar: '5' }] }), 200],
    ['tutar null', bozukAy({ kategoriler: [{ kategori: 'Deneme A', tutar: null }] }), 200],
    ['kategorisiz yok', bozukAy({ kategorisiz: undefined }), 200],
    ['neti bilinmeyen sayacı metin', bozukAy({ netiBilinmeyenSatir: '1' }), 200],
    ['faturasız sayacı yok', bozukAy({ faturasizGirisSatiri: undefined }), 200],
  ])('%s → fırlatır', async (_ad, govde, durum) => {
    istek.mockResolvedValue(yanit(govde, durum));
    await expect(satinAlmaHarcamasiGetir(['2026-12'])).rejects.toThrow();
  });

  it('ağ hatası olduğu gibi fırlar', async () => {
    istek.mockRejectedValue(new TypeError('Failed to fetch'));
    await expect(satinAlmaHarcamasiGetir(['2026-12'])).rejects.toThrow('Failed to fetch');
  });
});
