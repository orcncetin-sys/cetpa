/**
 * onayIstemcisi.ts — onay talebi istekleri (uçlar: `src/server/routes/onayRoutes.ts`). `approvalRequests` genel veri yolundan
 * yazılamaz; talep açma ve karar yalnız buradan geçer.
 *
 * Değişmezler:
 *  • `authFetch` (Firebase belirteci). Gövdeli istekte `Content-Type` burada yazılır.
 *  • ASLA fırlatmaz: sunucunun `error` metni varsa o, yoksa sabit metin; `durum` HTTP durumudur (ağ hatasında yoktur).
 *  • 2xx gövdesi beklenen alanları taşımıyorsa başarı SAYILMAZ.
 *  • Karar gövdesi TAM olarak `{ karar, not? }`; boş / yalnız boşluk not gönderilmez.
 *  • Gövde sınırlarına uydurmak çağıranın işidir (kesme: `utils/muhasebe/ekstreOku.metniKes` — vekil çiftini bölmez).
 */
import { authFetch } from './authFetch';
import type { OnayDurumu, OnayTalebi } from '../types';

/** `POST /api/onay/talep` gövdesi: sunucunun yazdığı alanlar (durum, talep eden, kiracı, zaman) yoktur. */
export type YeniOnayTalebi =
  Pick<OnayTalebi, 'type' | 'title' | 'description' | 'amount' | 'payload' | 'category' | 'urgency' | 'fileUrl' | 'fileName' | 'fileSize'>
  & Partial<Pick<OnayTalebi, 'priority'>>;
/** `GET /api/onay/talepler` kaydı (yanıt `companyId` taşımaz). */
export type OnayKaydi = Omit<OnayTalebi, 'companyId'>;
export type OnayKarari = Exclude<OnayDurumu, 'pending'>;
export interface OnayHatasi { ok: false; hata: string; durum?: number }

const AG_HATASI = 'Sunucuya ulaşılamadı; yeniden deneyin.';
const KARARLAR: readonly OnayKarari[] = ['approved', 'rejected', 'in_review'];

const nesneMi = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** İstek + gövde denetimi; `coz` `null` dönerse yanıt başarı sayılmaz. */
export async function cagir<T>(
  adres: string, govde: unknown, varsayilan: string, coz: (g: Record<string, unknown>) => T | null,
): Promise<T | OnayHatasi> {
  try {
    const yanit = govde === undefined
      ? await authFetch(adres)
      : await authFetch(adres, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(govde) });
    const ham: unknown = await yanit.json().catch(() => null);
    const g = nesneMi(ham) ? ham : {};
    const sonuc = yanit.ok && g.success === true ? coz(g) : null;
    if (sonuc !== null) return sonuc;
    return { ok: false, hata: typeof g.error === 'string' && g.error !== '' ? g.error : varsayilan, durum: yanit.status };
  } catch {
    return { ok: false, hata: AG_HATASI };
  }
}

export function talepAc(talep: YeniOnayTalebi): Promise<{ ok: true; id: string } | OnayHatasi> {
  return cagir<{ ok: true; id: string }>('/api/onay/talep', talep, 'Onay talebi açılamadı.', g =>
    (typeof g.id === 'string' && g.id !== '' ? { ok: true, id: g.id } : null));
}

export function kararVer(id: string, karar: OnayKarari, not?: string): Promise<{ ok: true; status: OnayKarari } | OnayHatasi> {
  return cagir<{ ok: true; status: OnayKarari }>(
    `/api/onay/${encodeURIComponent(id)}/karar`, { karar, ...(not?.trim() ? { not } : {}) }, 'Karar kaydedilemedi.',
    g => {
      const status = KARARLAR.find(k => k === g.status);
      return status ? { ok: true, status } : null;
    });
}

export function talepleriAl(): Promise<{ ok: true; talepler: OnayKaydi[] } | OnayHatasi> {
  return cagir<{ ok: true; talepler: OnayKaydi[] }>('/api/onay/talepler', undefined, 'Talepler alınamadı.', g =>
    (Array.isArray(g.talepler) && g.talepler.every(t => nesneMi(t) && typeof t.id === 'string')
      // Alanların tipi sunucunun tek şemasıdır (onayRoutes `YANIT_ALANLARI`); burada yalnız zarf ve kimlik sınanır.
      ? { ok: true, talepler: g.talepler as OnayKaydi[] }
      : null));
}
