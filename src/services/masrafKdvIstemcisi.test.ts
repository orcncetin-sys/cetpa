import { describe, it, expect, vi, beforeEach } from 'vitest';
import { masrafKdvGetir } from './masrafKdvIstemcisi';
import { authFetch } from './authFetch';

vi.mock('./authFetch', () => ({ authFetch: vi.fn() }));
beforeEach(() => vi.mocked(authFetch).mockReset());

const tutar = { toplam: 10, bilinen: 1, bilinmeyen: 0 };
const GOVDE = {
  success: true, kdv: tutar, adet: 1, alanYok: 0, tarihsiz: 0,
  kirilim: [{ tur: 5, kod: 'K-1', adet: 1, kdv: tutar }], ayna: { cariHareketSayisi: 3 },
};
const yanit = (g: unknown, status = 200) => vi.mocked(authFetch).mockResolvedValue(new Response(JSON.stringify(g), { status }));

describe('masrafKdvGetir', () => {
  it('doğru adres; yanıtın alanları döner', async () => {
    yanit(GOVDE);
    const { success: _s, ...beklenen } = GOVDE;
    expect(await masrafKdvGetir(2026, 3)).toEqual(beklenen);
    expect(vi.mocked(authFetch).mock.calls[0][0]).toBe('/api/reports/masraf-kdv?yil=2026&ay=3');
  });
  it.each([401, 403, 500, 503])('HTTP %i fırlatır', async s => {
    yanit(GOVDE, s);
    await expect(masrafKdvGetir(2026, 3)).rejects.toThrow(String(s));
  });
  it.each<[string, unknown]>([
    ['success yok', { ...GOVDE, success: false }],
    ['kdv yok', { ...GOVDE, kdv: undefined }],
    ['toplam metin', { ...GOVDE, kdv: { ...tutar, toplam: '10' } }],
    ['toplam null', { ...GOVDE, kdv: { ...tutar, toplam: null } }],
    ['adet eksi', { ...GOVDE, adet: -1 }],
    ['alanYok yok', { ...GOVDE, alanYok: undefined }],
    ['tarihsiz kesirli', { ...GOVDE, tarihsiz: 0.5 }],
    ['kırılım dizi değil', { ...GOVDE, kirilim: {} }],
    ['kırılımda kod yok', { ...GOVDE, kirilim: [{ tur: 5, adet: 1, kdv: tutar }] }],
    ['ayna yok', { ...GOVDE, ayna: undefined }],
    ['gövde dizi', []],
  ])('bozuk biçim (%s) fırlatır', async (_ad, g) => {
    yanit(g);
    await expect(masrafKdvGetir(2026, 3)).rejects.toThrow('okunamadı');
  });
});
