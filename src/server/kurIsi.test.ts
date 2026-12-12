// @vitest-environment node
/**
 * kurIsi.test.ts — YY-1.2 K4: kur işi `server.ts`ten taşındı; TRY / EUR doğrulaması, TCMB yedeği, 10 sn zaman aşımı, koşturucu sonucu.
 * `fetch` SAHTE (hiçbir istek makineden çıkmaz); saat ve önbellek parametreyle verilir.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { kurIsiCalistir, parseTCMBRate, KUR_ZAMAN_ASIMI_MS, type KurOnbellegi } from './kurIsi';

const SIMDI = Date.parse('2026-12-12T09:00:00.000Z');
const tcmbXml = (usd: string | null, eur: string | null, gbp: string | null = null): string => {
  const blok = (kod: string, v: string | null) => (v === null ? '' : `<Currency CurrencyCode="${kod}"><ForexBuying>1</ForexBuying><ForexSelling>${v}</ForexSelling></Currency>`);
  return `<Tarih_Date>${blok('USD', usd)}${blok('EUR', eur)}${blok('GBP', gbp)}</Tarih_Date>`;
};
const json = (govde: unknown, ok = true, status = 200) => ({ ok, status, json: async () => govde, text: async () => '' }) as unknown as Response;
const xml = (metin: string, ok = true, status = 200) => ({ ok, status, text: async () => metin, json: async () => ({}) }) as unknown as Response;

type Url = string;
function kur(yanitlar: (url: Url) => Promise<Response> | Response, apiKey?: string) {
  const yazilan: KurOnbellegi[] = [];
  const cagrilar: Array<{ url: string; signal?: AbortSignal | null }> = [];
  const fetchSahte = vi.fn(async (url: string, init?: RequestInit) => { cagrilar.push({ url, signal: init?.signal }); return yanitlar(url); });
  const calistir = () => kurIsiCalistir({ fetch: fetchSahte, simdi: () => SIMDI, apiKey, onbellegeYaz: k => { yazilan.push(k); } });
  return { yazilan, cagrilar, calistir };
}
const birincilMi = (u: string) => u.includes('exchangerate-api');

beforeEach(() => {
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

describe('kur işi — birincil kaynak', () => {
  it('geçerli yanıt: USD = TRY, EUR = TRY / EUR; önbelleğe yazılır; tamam; kur değeri sonuca girmez', async () => {
    const k = kur(() => json({ rates: { TRY: 40, EUR: 0.8 } }));
    const s = await k.calistir();
    expect(s).toEqual({ sonuc: 'tamam' });
    expect(k.yazilan).toEqual([{ rates: { USD: 40, EUR: 50 }, source: 'exchangerate-api', updatedAt: '2026-12-12T09:00:00.000Z' }]);
  });

  it('anahtar varsa v6 ucu ve conversion_rates alanı', async () => {
    const k = kur(() => json({ conversion_rates: { TRY: 41, EUR: 0.82 } }), 'ANAHTAR');
    expect((await k.calistir()).sonuc).toBe('tamam');
    expect(k.cagrilar[0].url).toBe('https://v6.exchangerate-api.com/v6/ANAHTAR/latest/USD');
    expect(k.yazilan[0].rates.USD).toBe(41);
  });

  it('TRY alanı YOK: kaynak başarısız, kur 1 OLMAZ (bugün `|| 1` ile 1 yazılıyordu)', async () => {
    const k = kur(u => (birincilMi(u) ? json({ rates: { EUR: 0.8 } }) : xml('', false, 404)));
    const s = await k.calistir();
    expect(s).toEqual({ sonuc: 'hata', neden: 'kaynak-yok' });
    expect(k.yazilan).toEqual([]);
  });

  it.each([
    ['yalnız EUR yok', { TRY: 40 }],
    ['EUR sıfır', { TRY: 40, EUR: 0 }],
    ['TRY sayı değil', { TRY: '40', EUR: 0.8 }],
    ['TRY sonsuz / NaN', { TRY: null, EUR: 0.8 }],
    ['TRY negatif', { TRY: -3, EUR: 0.8 }],
  ])('%s: kaynak başarısız', async (_ad, rates) => {
    const k = kur(u => (birincilMi(u) ? json({ rates }) : xml('', false, 404)));
    expect((await k.calistir()).sonuc).toBe('hata');
    expect(k.yazilan).toEqual([]);
  });

  it('ok olmayan yanıt (HTTP 500) ya da gövdesi nesne olmayan yanıt: kaynak başarısız', async () => {
    const a = kur(u => (birincilMi(u) ? json({ rates: { TRY: 40, EUR: 0.8 } }, false, 500) : xml('', false, 404)));
    expect((await a.calistir()).sonuc).toBe('hata');
    const b = kur(u => (birincilMi(u) ? json(null) : xml('', false, 404)));
    expect((await b.calistir()).sonuc).toBe('hata');
  });
});

describe('kur işi — TCMB yedeği', () => {
  it('birincil düşer, TCMB yanıt verir: tamam + birincilDustu: 1; GBP varsa eklenir', async () => {
    const k = kur(u => (birincilMi(u) ? json({ rates: { EUR: 0.8 } }) : xml(tcmbXml('51.2345', '55.5', '65.1'))));
    const s = await k.calistir();
    expect(s).toEqual({ sonuc: 'tamam', ozet: { birincilDustu: 1 } });
    expect(k.yazilan).toEqual([{ rates: { USD: 51.2345, EUR: 55.5, GBP: 65.1 }, source: 'TCMB', updatedAt: '2026-12-12T09:00:00.000Z' }]);
  });

  it('TCMB\'de USD ve EUR İKİSİ de çözülmezse kaynak başarısız (yalnız USD yetmez)', async () => {
    const k = kur(u => (birincilMi(u) ? json({}) : xml(tcmbXml('51.2', null))));
    expect(await k.calistir()).toEqual({ sonuc: 'hata', neden: 'kaynak-yok' });
    expect(k.yazilan).toEqual([]);
  });

  it('tarihli adres 404 ise today.xml denenir', async () => {
    const k = kur(u => (birincilMi(u) ? json({}) : u.endsWith('today.xml') ? xml(tcmbXml('50', '54')) : xml('', false, 404)));
    expect((await k.calistir()).sonuc).toBe('tamam');
    expect(k.cagrilar.map(c => c.url).filter(u => !birincilMi(u))).toEqual(['https://www.tcmb.gov.tr/kurlar/202612/12122026.xml', 'https://www.tcmb.gov.tr/kurlar/today.xml']);
    expect(k.yazilan[0].rates).toEqual({ USD: 50, EUR: 54 });
  });

  it('iki kaynak da düşer: hata + kaynak-yok; önbelleğe HİÇ yazılmaz (eski önbellek olduğu gibi kalır)', async () => {
    const k = kur(() => { throw new TypeError('fetch failed'); });
    expect(await k.calistir()).toEqual({ sonuc: 'hata', neden: 'kaynak-yok' });
    expect(k.yazilan).toEqual([]);
  });
});

describe('kur işi — zaman aşımı', () => {
  it('çekim asılı kalır (signal yok sayılsa bile): 10 sn\'de düşer; üç çekimin hepsi sınırlı; zamanlayıcı sızmaz', async () => {
    vi.useFakeTimers();
    const k = kur(() => new Promise<Response>(() => { /* hiç dönmez */ }));
    let bitti: unknown = null;
    const p = k.calistir().then(s => { bitti = s; });
    await vi.advanceTimersByTimeAsync(KUR_ZAMAN_ASIMI_MS - 1);
    expect(bitti).toBeNull();
    await vi.advanceTimersByTimeAsync(1);                       // birincil düştü, TCMB (tarihli) başladı
    expect(k.cagrilar).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(KUR_ZAMAN_ASIMI_MS);      // tarihli adres düştü, today.xml başladı
    await vi.advanceTimersByTimeAsync(KUR_ZAMAN_ASIMI_MS);
    await p;
    expect(bitti).toEqual({ sonuc: 'hata', neden: 'kaynak-yok' });
    expect(k.cagrilar).toHaveLength(3);
    expect(k.cagrilar.every(c => c.signal?.aborted === true)).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('yanıt gelir ama GÖVDE asılı kalır: o da sınırlıdır', async () => {
    vi.useFakeTimers();
    const k = kur(u => (birincilMi(u) ? ({ ok: true, status: 200, json: () => new Promise(() => undefined) } as unknown as Response) : xml(tcmbXml('50', '54'))));
    const p = k.calistir();
    await vi.advanceTimersByTimeAsync(KUR_ZAMAN_ASIMI_MS);
    expect(await p).toEqual({ sonuc: 'tamam', ozet: { birincilDustu: 1 } });
  });
});

describe('parseTCMBRate (server.ts\'ten taşındı, davranış aynı)', () => {
  it('virgüllü ve noktalı ondalık; eksik para birimi null', () => {
    expect(parseTCMBRate(tcmbXml('51,25', '55.5'), 'USD', 'ForexSelling')).toBe(51.25);
    expect(parseTCMBRate(tcmbXml('51,25', null), 'EUR', 'ForexSelling')).toBeNull();
  });
});
