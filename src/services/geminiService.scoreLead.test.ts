/**
 * geminiService.scoreLead.test.ts — AI hatası sahte puan üretmez (onarım turu 2, O2-3).
 * Eskiden hata yutulup `{ score: 0, reasoning: 'Analiz yapılamadı.' }` döndürülüyordu; çağıran bunu gerçek puan sanıp adaya yazıyordu.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../firebase', () => ({ auth: { currentUser: { getIdToken: async () => 'belirtec' } } }));

import { scoreLead } from './geminiService';

const fetchSahte = vi.fn();
beforeEach(() => { vi.stubGlobal('fetch', fetchSahte); vi.spyOn(console, 'error').mockImplementation(() => {}); });
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); fetchSahte.mockReset(); });

describe('scoreLead', () => {
  it('(a) AI ucu hata dönerse FIRLATIR (0 puan uydurmaz)', async () => {
    fetchSahte.mockResolvedValue({ ok: false, status: 502, json: async () => ({}) });
    await expect(scoreLead({ name: 'Şirin Yapı' })).rejects.toThrow('AI proxy 502');
  });

  it('ağ hatası da fırlatılır; bozuk JSON da', async () => {
    fetchSahte.mockRejectedValue(new Error('ağ'));
    await expect(scoreLead({ name: 'A' })).rejects.toThrow('ağ');
    fetchSahte.mockResolvedValue({ ok: true, status: 200, json: async () => ({ text: 'JSON değil' }) });
    await expect(scoreLead({ name: 'A' })).rejects.toThrow();
  });

  it('başarılı yanıt: puan ve gerekçe döner', async () => {
    fetchSahte.mockResolvedValue({ ok: true, status: 200, json: async () => ({ text: JSON.stringify({ score: 77, reasoning: 'İyi.' }) }) });
    await expect(scoreLead({ name: 'A' })).resolves.toEqual({ score: 77, reasoning: 'İyi.' });
  });
});
