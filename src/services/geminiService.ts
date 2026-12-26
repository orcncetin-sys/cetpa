/**
 * geminiService.ts
 * All Gemini calls go through the server-side proxy (/api/ai/generate).
 * The API key never appears in the browser bundle.
 */
import { auth } from '../firebase';
import { panoAnalizOzeti, type PanoAnalizGirdisi } from '../utils/pano/analizOzeti';

async function getToken(): Promise<string> {
  const token = await auth.currentUser?.getIdToken();
  if (!token) throw new Error('Not authenticated');
  return token;
}

/** AI ucunun reddi ya da kullanılamayan yanıtı. `message` eskisi gibi `AI proxy <kod>`; ekran nedeni `kod` + `sunucuIletisi`nden seçer. */
export class AiHatasi extends Error {
  readonly kod: number;
  readonly sunucuIletisi: string | null;
  constructor(kod: number, sunucuIletisi: string | null) {
    super(`AI proxy ${kod}`);
    this.name = 'AiHatasi';
    this.kod = kod;
    this.sunucuIletisi = sunucuIletisi;
  }
}

// `model` alanı YOK (2026-10-17, iç rol daraltma Y1 / K2): model sunucuda çözülür, gövdedeki ad yok sayılır.
async function aiGenerate(payload: {
  prompt: string;
  thinkingLevel?: 'HIGH' | 'MEDIUM' | 'LOW' | 'NONE';
  jsonSchema?: unknown;
}): Promise<string> {
  const token = await getToken();
  const res = await fetch('/api/ai/generate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify(payload),
  });
  // Gövde JSON olmayabilir (ara sunucunun hata sayfası): okunamayan gövde «ileti / metin yok» sayılır.
  const data = await res.json().catch(() => null) as { error?: unknown; text?: unknown } | null;
  if (!res.ok) throw new AiHatasi(res.status, typeof data?.error === 'string' && data.error !== '' ? data.error : null);
  if (typeof data?.text !== 'string' || data.text.trim() === '') throw new AiHatasi(res.status, null);
  return data.text;
}

// ── Lead Scoring ────────────────────────────────────────────────────────────

/** AI puanı. Hatada FIRLATIR (eskiden `{ score: 0, reasoning: 'Analiz yapılamadı.' }` döndürülüyordu; çağıranlar bunu gerçek puan
 *  sanıp adaya yazıyordu). Çağıran hatayı kendi akışına göre karşılar. */
export const scoreLead = async (lead: Record<string, unknown>): Promise<{ score: number; reasoning: string }> => {
  const text = await aiGenerate({
    prompt: `Aşağıdaki potansiyel müşteriyi (lead) 0-100 arası puanla ve nedenini açıkla. Yanıtı JSON formatında ver: { "score": number, "reasoning": "string" }\n\nMüşteri Bilgileri:\n${JSON.stringify(lead, null, 2)}`,
    jsonSchema: {
      type: 'object',
      properties: { score: { type: 'number' }, reasoning: { type: 'string' } },
      required: ['score', 'reasoning'],
    },
  });
  return JSON.parse(text) as { score: number; reasoning: string };
};

// ── Dashboard Analysis ──────────────────────────────────────────────────────

/** Ham kayıt değil ÖZET gider (`panoAnalizOzeti`). Hatada FIRLATIR: sabit hata metni analiz gibi döndürülmez, nedeni ekran söyler. */
export const analyzeDashboard = async (girdi: PanoAnalizGirdisi, secenek: { dil?: 'tr' | 'en' } = {}): Promise<string> =>
  aiGenerate({
    thinkingLevel: 'HIGH',
    prompt: `Sen bir kurumsal veri analistisin. Aşağıdaki pano özetini analiz et.
Başlıklar:
1. Sipariş ve satış durumu
2. Müşteri adayı hunisi
3. Envanter ve stok riski
4. Öncelikli üç öneri

Kurallar:
- Yalnız verilen özete dayan.
- Veride olmayan konuda (nakit akışı, insan kaynakları, kârlılık, aylık büyüme) çıkarım yapma.
- «bilinmeyen» sayaçları eksik veridir, sıfır değildir.
- Özet, seçili tarih aralığının siparişlerini kapsar (tarihAraligi).
- Aday sayıları ve ciro da seçili tarih aralığıyla sınırlıdır (envanter güncel durumdur); aralık dışındaki adaylar özette yoktur.
- Bir bölümde kayıt sayısı 0 ise «veri yok ya da erişilemiyor olabilir» de, o bölümden eğilim ya da öneri çıkarma.
- ciro (fatura kayıtlarını da içerir, kısmi olabilir) ile sipariş toplamı farklı kaynaklardır, ikisini kıyaslama.

Yanıtı ${secenek.dil === 'en' ? 'İngilizce' : 'Türkçe'} yaz.

Özet (JSON):
${JSON.stringify(panoAnalizOzeti(girdi))}`,
  });

// ── FMEA Mitigation ─────────────────────────────────────────────────────────

export const suggestFMEAMitigation = async (failureMode: string, process: string): Promise<string> => {
  try {
    return await aiGenerate({
      prompt: `FMEA Analizi için öneri sun.\nSüreç: ${process}\nHata Modu: ${failureMode}\n\nBu hata modu için olası kök nedenleri ve önleyici faaliyetleri (mitigation) maddeler halinde öner.`,
    });
  } catch (e) {
    console.error('FMEA suggestion error:', e);
    return 'Öneri alınamadı.';
  }
};

// ── 8D Root Cause ────────────────────────────────────────────────────────────

export const suggest8DRootCause = async (problem: string): Promise<string> => {
  try {
    return await aiGenerate({
      prompt: `8D Problem Çözme Metodu için kök neden analizi önerisi sun.\nProblem: ${problem}\n\nBu problem için 5 Neden (5 Why) analizi taslağı ve olası kök nedenleri öner.`,
    });
  } catch (e) {
    console.error('8D suggestion error:', e);
    return 'Öneri alınamadı.';
  }
};
