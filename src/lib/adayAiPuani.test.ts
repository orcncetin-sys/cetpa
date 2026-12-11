/**
 * adayAiPuani.test.ts — yeni aday eklerken AI puanı (onarım turu 2, O2-3; 08.12.2026).
 *
 * NEDEN VAR: `scoreLead` hatayı yutup `{ score: 0, reasoning: 'Analiz yapılamadı.' }` döndürüyordu; yeni aday eklerken bu, adaya
 * «AI Insights: Analiz yapılamadı.» notu ve bildirime «AI Skor: 0/100» olarak yazılıyordu. Artık `scoreLead` hatada fırlatır; aday YİNE
 * kaydedilir, AI onayı olmayan yolla AYNI biçimde (puan 0 = puansız, AI notu yok, bildirimde AI eki yok); kullanıcıya uyarı gider.
 */
import { describe, expect, it, vi } from 'vitest';
import { adayAiAlanlari } from './adayAiPuani';

const VERI = { name: 'Şirin Yapı', company: 'Şirin Yapı Ltd.', notes: 'Ön görüşme yapıldı.' };

describe('adayAiAlanlari', () => {
  it('AI onayı yok: puan 0, not aynen, ek yok, uyarı yok — `scoreLead` ÇAĞRILMAZ', async () => {
    const puanla = vi.fn();
    expect(await adayAiAlanlari(VERI, false, puanla)).toEqual({ score: 0, notes: 'Ön görüşme yapıldı.', bildirimEki: '', puanAlinamadi: false });
    expect(puanla).not.toHaveBeenCalled();
  });

  it('AI puan verdi: puan yazılır, not «AI Insights» ile uzar, bildirime «AI Skor» eki girer', async () => {
    const r = await adayAiAlanlari(VERI, true, async () => ({ score: 82, reasoning: 'Büyük hacim.' }));
    expect(r).toEqual({ score: 82, notes: 'Ön görüşme yapıldı.\n\nAI Insights: Büyük hacim.', bildirimEki: ' (AI Skor: 82/100)', puanAlinamadi: false });
  });

  it('(b) AI HATA verdi: onaysız yolla AYNI alanlar; notta «AI Insights» yok, bildirimde «AI Skor» yok; uyarı bayrağı açık', async () => {
    const hata = vi.spyOn(console, 'error').mockImplementation(() => {});
    const r = await adayAiAlanlari(VERI, true, async () => { throw new Error('AI proxy 502'); });
    expect(r).toEqual({ ...(await adayAiAlanlari(VERI, false, vi.fn())), puanAlinamadi: true });
    expect(r.notes).not.toContain('AI Insights');
    expect(r.bildirimEki).not.toContain('AI Skor');
    hata.mockRestore();
  });

  it.each([['NaN', Number.NaN], ['metin', '85'], ['yok', undefined], ['sonsuz', Number.POSITIVE_INFINITY]] as [string, unknown][])(
    'okunamayan puan (%s) hata sayılır: sahte puan yazılmaz',
    async (_ad, puan) => {
      const r = await adayAiAlanlari(VERI, true, async () => ({ score: puan, reasoning: 'x' }) as never);
      expect(r).toMatchObject({ score: 0, puanAlinamadi: true, bildirimEki: '' });
      expect(r.notes).not.toContain('AI Insights');
    },
  );

  it('notu olmayan adayda AI notu başa boş satır eklemeden yazılır', async () => {
    const r = await adayAiAlanlari({ name: 'A' }, true, async () => ({ score: 10, reasoning: 'Z' }));
    expect(r.notes).toBe('\n\nAI Insights: Z');   // eski davranış (`${data.notes ?? ''}\n\nAI Insights: …`) korunur
  });
});
