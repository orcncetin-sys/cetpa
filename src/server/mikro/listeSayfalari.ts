/**
 * listeSayfalari.ts: Mikro `…ListesiV2` uçlarının TAM sayfalaması (salt okuma). Saatlik cron'un `cronPullAll` gövdesi buraya TAŞINDI
 * (şartname «Mikro bağlantı B» BH19.4, 05.11.2026): `GET /api/ops/cari-kod-tani`'nin kuru koşusu cron'la AYNI okumayı yapsın diye
 * (kopya sayfalayıcı yok). Davranış taşıma öncesiyle aynı: 500'lük sayfa, en çok 100 sayfa; `!ok` / metin yanıt / boş ya da kısa
 * sayfa koşuyu bitirir. Ek bilgi `tamam`: koşu boş ya da kısa sayfayla bittiyse `true`; yanıt hatası ya da sayfa tavanıyla bittiyse
 * `false` (kuru koşu eksik girdiyle karar ÜRETMESİN; saatlik cron da 08.12.2026'dan beri yarım listeyi hata sayar).
 * `secenek` (08.12.2026): her sayfa çağrısına AYNEN geçer. Saatlik cron `listeZamanAsimiMs()` verir (genel 30 sn sınırı tek sayfada
 * dolunca bütün koşu düşüyordu); vermeyen çağıran (cari-kod-tani) bugünkü gibi genel sınırla kalır.
 * YY-2.2a (K4): imza ve davranış aynı; zarf kararı yöntem tablosundan okunur, tabloda olmayan adda bugünkü değere (`false`) düşer.
 */
import { mikroPost, mikroData, type MikroPostSecenek } from '../mikroClient.js';
import { zarfIcinde } from './yontemler.js';

const SAYFA = 500;
const SAYFA_TAVANI = 100;

export async function mikroListeTumu(
  method: string, listKey: string, body: Record<string, unknown>, secenek?: MikroPostSecenek,
): Promise<{ satirlar: Record<string, unknown>[]; tamam: boolean }> {
  const satirlar: Record<string, unknown>[] = [];
  for (let index = 0; index < SAYFA_TAVANI; index++) {
    const { ok, data } = await mikroPost(method, { ...body, Size: String(SAYFA), Index: index }, zarfIcinde(method, false), secenek);
    if (!ok || typeof data === 'string') return { satirlar, tamam: false };
    const rows = (mikroData(data)[listKey] ?? []) as Record<string, unknown>[];
    if (!Array.isArray(rows) || rows.length === 0) return { satirlar, tamam: true };
    satirlar.push(...rows);
    if (rows.length < SAYFA) return { satirlar, tamam: true };
  }
  return { satirlar, tamam: false };
}
