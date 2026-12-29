/**
 * firmaKimligiIstemcisi.ts — `GET /api/firma-kimligi` okuması (Şirket Bilgileri formu kayıtlı değeri buradan gösterir).
 *
 * Değişmezler:
 *  • `authFetch`: Firebase belirteci; iki adımlı doğrulama çerezi aynı kökende kendiliğinden gider.
 *  • ASLA fırlatmaz: ağ hatası, ret, okunamayan ya da beklenmeyen gövde → `{ ok: false }`. Sunucunun `error` metni taşınmaz.
 *  • Yanıttan yalnız kapalı listedeki dokuz alan alınır; dize olmayan değer `null` sayılır.
 */
import { authFetch } from './authFetch';

/** Sunucudaki `FIRMA_KIMLIGI_ALANLARI` ile aynı liste (eşitliği testte sabit; istemci sunucu modülünü içe aktarmaz). */
export const FIRMA_KIMLIGI_ALANLARI = [
  'companyName', 'taxNo', 'taxOffice', 'address', 'email', 'phone', 'iban', 'website', 'signature',
] as const;
export type FirmaKimligiAlani = (typeof FIRMA_KIMLIGI_ALANLARI)[number];
export type FirmaKimligi = Record<FirmaKimligiAlani, string | null>;
export type FirmaKimligiSonucu = { ok: true; kimlik: FirmaKimligi } | { ok: false };

const nesneMi = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

export async function firmaKimligiOku(): Promise<FirmaKimligiSonucu> {
  try {
    const yanit = await authFetch('/api/firma-kimligi');
    if (!yanit.ok) return { ok: false };
    const govde: unknown = await yanit.json();
    if (!nesneMi(govde) || govde.success !== true || !nesneMi(govde.kimlik)) return { ok: false };
    const kaynak = govde.kimlik;
    const al = (alan: FirmaKimligiAlani): string | null => {
      const deger = kaynak[alan];
      return typeof deger === 'string' ? deger : null;
    };
    return {
      ok: true,
      kimlik: {
        companyName: al('companyName'), taxNo: al('taxNo'), taxOffice: al('taxOffice'), address: al('address'), email: al('email'),
        phone: al('phone'), iban: al('iban'), website: al('website'), signature: al('signature'),
      },
    };
  } catch {
    return { ok: false };
  }
}
