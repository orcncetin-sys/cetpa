/**
 * adayAiPuani.ts — yeni aday eklerken AI puanı ve türeyen alanlar (onarım turu 2, O2-3).
 *
 * AI onaysız ya da AI hata verdiyse aday AYNI biçimde kaydedilir: puan 0 (= puansız), AI notu ve bildirim eki yok. Hata durumunda
 * ayrıca `puanAlinamadi` açılır (çağıran kullanıcıya «AI puanı alınamadı» der). Aday eklemek AI arızası yüzünden engellenmez.
 */

type Puanlayici = (veri: Record<string, unknown>) => Promise<{ score: number; reasoning: string }>;

export interface AdayAiAlanlari {
  score: number;
  notes: string;
  /** Bildirim metnine eklenen parça (boşsa AI puanı yok). */
  bildirimEki: string;
  puanAlinamadi: boolean;
}

export async function adayAiAlanlari(
  veri: Record<string, unknown>,
  aiKullan: boolean,
  puanla: Puanlayici,
): Promise<AdayAiAlanlari> {
  const notlar = typeof veri.notes === 'string' ? veri.notes : '';
  const puansiz = { score: 0, notes: notlar, bildirimEki: '' };
  if (!aiKullan) return { ...puansiz, puanAlinamadi: false };
  try {
    const sonuc = await puanla(veri);
    if (typeof sonuc.score !== 'number' || !Number.isFinite(sonuc.score)) throw new Error('AI puanı sayı değil');
    return {
      score: sonuc.score,
      notes: `${notlar}\n\nAI Insights: ${sonuc.reasoning}`,
      bildirimEki: ` (AI Skor: ${sonuc.score}/100)`,
      puanAlinamadi: false,
    };
  } catch (e) {
    console.error('[aday-ai-puani]', e);
    return { ...puansiz, puanAlinamadi: true };
  }
}
