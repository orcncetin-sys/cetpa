import { beforeEach, describe, expect, it, vi } from 'vitest';

const authFetch = vi.hoisted(() => vi.fn());
vi.mock('./authFetch', () => ({ authFetch }));

import { FIRMA_KIMLIGI_ALANLARI, firmaKimligiOku } from './firmaKimligiIstemcisi';
import { FIRMA_KIMLIGI_ALANLARI as SUNUCU_ALANLARI } from '../server/routes/firmaKimligiRoutes';

const yanit = (kod: number, govde: string): Response => new Response(govde, { status: kod });
const BOS = Object.fromEntries(FIRMA_KIMLIGI_ALANLARI.map(a => [a, null]));

beforeEach(() => { authFetch.mockReset(); });

describe('firmaKimligiOku', () => {
  it('alan listesi sunucudakiyle aynıdır', () => {
    expect([...FIRMA_KIMLIGI_ALANLARI]).toEqual([...SUNUCU_ALANLARI]);
  });

  it('başarılı yanıttan yalnız dokuz alanı alır; dize olmayan değer null olur', async () => {
    authFetch.mockResolvedValue(yanit(200, JSON.stringify({
      success: true, kimlik: { ...BOS, companyName: 'Örnek Yapı A.Ş.', taxNo: 5, fazlaAlan: 'atılır' },
    })));
    await expect(firmaKimligiOku()).resolves.toEqual({ ok: true, kimlik: { ...BOS, companyName: 'Örnek Yapı A.Ş.' } });
    expect(authFetch.mock.calls).toEqual([['/api/firma-kimligi']]);
  });

  it.each([
    ['401', yanit(401, '{}')],
    ['403', yanit(403, JSON.stringify({ success: true, kimlik: BOS }))],
    ['500', yanit(500, JSON.stringify({ success: false, error: 'x' }))],
    ['okunamayan gövde', yanit(200, '<html>')],
    ['success yok', yanit(200, JSON.stringify({ kimlik: BOS }))],
    ['kimlik yok', yanit(200, JSON.stringify({ success: true }))],
    ['gövde null', yanit(200, 'null')],
  ])('%s → ok: false', async (_ad, y) => {
    authFetch.mockResolvedValue(y);
    await expect(firmaKimligiOku()).resolves.toEqual({ ok: false });
  });

  it('ağ hatasında fırlatmaz', async () => {
    authFetch.mockRejectedValue(new TypeError('ağ yok'));
    await expect(firmaKimligiOku()).resolves.toEqual({ ok: false });
  });
});
