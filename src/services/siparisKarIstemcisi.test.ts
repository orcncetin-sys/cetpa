/** Şartname «siparis-kar» SK4: hata FIRLATILIR, bozuk yanıt boş listeye çevrilmez. */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { siparisKarlariGetir } from './siparisKarIstemcisi';
import { authFetch } from './authFetch';

vi.mock('./authFetch', () => ({ authFetch: vi.fn() }));
const yanit = (govde: unknown, status = 200) =>
  vi.mocked(authFetch).mockResolvedValue(new Response(JSON.stringify(govde), { status }));
const fatura = {
  yil: 2026, seri: '', sira: '1', net: 10, masraf: 0, maliyet: null, karsizSatir: 1, alisIadesi: false, irsaliyeli: false,
  satirlar: [{ stokKodu: '', miktar: null, net: 10, masraf: 0, maliyet: null, neden: 'hesapDisi' }],
};

beforeEach(() => { vi.mocked(authFetch).mockReset(); });

describe('siparisKarlariGetir', () => {
  it('ucu çağırır ve faturaları aynen döndürür', async () => {
    yanit({ success: true, faturalar: [fatura] });
    await expect(siparisKarlariGetir()).resolves.toEqual([fatura]);
    expect(authFetch).toHaveBeenCalledWith('/api/reports/siparis-karlari');
  });
  it.each([
    [{ success: false, error: 'x' }, 503],
    [{ success: true }, 200],
    [{ success: true, faturalar: [{ ...fatura, maliyet: '5' }] }, 200],
    [{ success: true, faturalar: [{ ...fatura, satirlar: [{ ...fatura.satirlar[0], neden: 'baska' }] }] }, 200],
    [{ success: true, faturalar: [{ ...fatura, irsaliyeli: undefined }] }, 200],
  ])('hata ya da bozuk yanıt fırlatır (%#)', async (govde, status) => {
    yanit(govde, status);
    await expect(siparisKarlariGetir()).rejects.toThrow();
  });
});
