/**
 * kurIsi.ts — döviz kuru çekimi (YY-1.2 K4; 12.12.2026). `server.ts`ten TAŞINDI: `fetch`, saat ve önbellek parametreyle verilir,
 * böylece testlenebilir; `server.ts` yalnız çağırır (her 30 dakikada `zamanla(…, kosturucu('kur', …))`).
 *
 * ESKİ DAVRANIŞTAN FARKLAR (şartname K4):
 *  • Bir kaynak YALNIZ yanıt `ok` VE `TRY` ile `EUR` alanlarının İKİSİ DE sonlu, sıfırdan büyük sayıysa geçerlidir. Eskiden alan
 *    yoksa `|| 1` yazılıyordu (TRY yok → «1 USD = 1 TRY» önbelleğe girerdi); KUR UYDURULMAZ.
 *  • TCMB yolunda USD ve EUR İKİSİ de çözülmezse kaynak başarısızdır.
 *  • Her çekim (gövdenin okunması dâhil) 10 sn zaman aşımı alır; `signal`i yok sayan bir `fetch` bile 10 sn'de bırakılır.
 *  • Sonuç koşturucuya döner: birincil düşüp ikincil yanıt verirse `tamam` + `birincilDustu`; ikisi de düşerse `hata` + `kaynak-yok`
 *    ve önbellek OLDUĞU GİBİ kalır. Kur DEĞERİ kayda / günlüğe YAZILMAZ.
 */
import type { GovdeDonusu } from './isKosturucu.js';

export interface KurOnbellegi { rates: Record<string, number>; source: string; updatedAt: string }

export interface KurIsiBagimliliklari {
  fetch: (url: string, init?: RequestInit) => Promise<Response>;
  simdi: () => number;
  /** `EXCHANGE_RATE_API_KEY`; yoksa anahtarsız v4 ucu kullanılır. */
  apiKey?: string;
  /** Önbelleğe YALNIZ geçerli bir kaynak yanıt verince yazılır. */
  onbellegeYaz: (k: KurOnbellegi) => void;
  zamanAsimiMs?: number;
}

export const KUR_ZAMAN_ASIMI_MS = 10_000;

/** Parse a numeric value from TCMB XML for a given currency code and tag */
export function parseTCMBRate(xml: string, currencyCode: string, tag: string): number | null {
  // Match <Currency ... CurrencyCode="USD" ...>...</ForexSelling>...
  const currencyBlockRe = new RegExp(
    `<Currency[^>]*CurrencyCode="${currencyCode}"[^>]*>([\\s\\S]*?)<\\/Currency>`,
    'i'
  );
  const blockMatch = xml.match(currencyBlockRe);
  if (!blockMatch) return null;
  const block = blockMatch[1];
  const tagRe = new RegExp(`<${tag}>([\\d.,]+)<\\/${tag}>`, 'i');
  const tagMatch = block.match(tagRe);
  if (!tagMatch) return null;
  // TCMB uses comma as decimal separator in some locales, normalise
  return parseFloat(tagMatch[1].replace(',', '.'));
}

const gecerliKur = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x) && x > 0;

/** `is`i süre sınırıyla koşar: `signal`i yok sayan çekim de sınırda bırakılır, zamanlayıcı sızmaz. */
async function sinirli<T>(ms: number, is: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const ac = new AbortController();
  let zamanlayici: ReturnType<typeof setTimeout> | undefined;
  const zaman = new Promise<never>((_, red) => { zamanlayici = setTimeout(() => { ac.abort(); red(new Error('zaman aşımı')); }, ms); });
  try { return await Promise.race([is(ac.signal), zaman]); }
  finally { clearTimeout(zamanlayici); }
}

async function birincil(d: KurIsiBagimliliklari, ms: number): Promise<{ USD: number; EUR: number } | null> {
  const url = d.apiKey
    ? `https://v6.exchangerate-api.com/v6/${d.apiKey}/latest/USD`
    : `https://api.exchangerate-api.com/v4/latest/USD`;
  const data = await sinirli(ms, async signal => {
    const response = await d.fetch(url, { signal });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return await response.json() as Record<string, unknown>;
  });
  const rawRates = (d.apiKey ? data?.conversion_rates : data?.rates) as Record<string, unknown> | undefined;
  const tryPerUsd = rawRates?.['TRY'];
  const eurPerUsd = rawRates?.['EUR'];
  // Convert to TRY-per-unit format (base USD → get TRY per USD, EUR per USD). Alan yoksa / geçersizse kaynak BAŞARISIZ (eskiden `|| 1`).
  if (!gecerliKur(tryPerUsd) || !gecerliKur(eurPerUsd)) throw new Error('TRY / EUR alanı geçersiz');
  return { USD: tryPerUsd, EUR: tryPerUsd / eurPerUsd };
}

async function tcmb(d: KurIsiBagimliliklari, ms: number): Promise<Record<string, number> | null> {
  const today = new Date(d.simdi());
  const mm = String(today.getMonth() + 1).padStart(2, '0');
  const dd = String(today.getDate()).padStart(2, '0');
  const yyyy = today.getFullYear();
  // TCMB publishes daily XML; weekend/holiday fallback handled below
  const tcmbUrl = `https://www.tcmb.gov.tr/kurlar/${yyyy}${mm}/${dd}${mm}${yyyy}.xml`;
  const todayUrl = 'https://www.tcmb.gov.tr/kurlar/today.xml';
  // Try today's dated URL first, fall back to /today.xml
  for (const url of [tcmbUrl, todayUrl]) {
    try {
      const xml = await sinirli(ms, async signal => {
        const res = await d.fetch(url, { headers: { 'Accept': 'application/xml, text/xml' }, signal });
        return res.ok ? await res.text() : '';
      });
      if (!xml) continue;
      const usdSelling = parseTCMBRate(xml, 'USD', 'ForexSelling');
      const eurSelling = parseTCMBRate(xml, 'EUR', 'ForexSelling');
      const gbpSelling = parseTCMBRate(xml, 'GBP', 'ForexSelling');
      // USD ve EUR İKİSİ de çözülmedikçe kaynak başarısızdır; sıradaki adrese bakılır.
      if (!gecerliKur(usdSelling) || !gecerliKur(eurSelling)) continue;
      // Store as { USD: tryPerUsd, EUR: tryPerEur } so formatInCurrency(amountTRY / rate) works correctly
      const rates: Record<string, number> = { USD: usdSelling, EUR: eurSelling };
      if (gecerliKur(gbpSelling)) rates['GBP'] = gbpSelling;
      return rates;
    } catch { continue; }
  }
  return null;
}

/** Kuru çeker ve geçerliyse önbelleğe yazar. ASLA fırlatmaz; sonuç koşturucuya gider. */
export async function kurIsiCalistir(d: KurIsiBagimliliklari): Promise<GovdeDonusu> {
  const ms = d.zamanAsimiMs ?? KUR_ZAMAN_ASIMI_MS;
  // --- Primary: exchangerate-api.com ---
  try {
    const rates = await birincil(d, ms);
    if (rates) {
      d.onbellegeYaz({ rates, source: 'exchangerate-api', updatedAt: new Date(d.simdi()).toISOString() });
      console.log('Exchange rates updated from exchangerate-api');
      return { sonuc: 'tamam' };
    }
  } catch (error: unknown) {
    console.warn('exchangerate-api fetch failed, falling back to TCMB:', error instanceof Error ? error.message : String(error));
  }

  // --- Fallback: TCMB (Central Bank of Turkey) ---
  try {
    const rates = await tcmb(d, ms);
    if (rates) {
      d.onbellegeYaz({ rates, source: 'TCMB', updatedAt: new Date(d.simdi()).toISOString() });
      console.log('Exchange rates updated from TCMB');
      return { sonuc: 'tamam', ozet: { birincilDustu: 1 } };
    }
  } catch (tcmbError: unknown) {
    console.error('Failed to fetch exchange rates:', tcmbError);
  }
  console.error('Exchange rates: iki kaynak da başarısız, önbellek olduğu gibi kaldı');
  return { sonuc: 'hata', neden: 'kaynak-yok' };
}
