/**
 * altin.testDuzenegi.ts — YY-2.2a ALTIN TEST ortak düzeneği (şartname K6; 12.12.2026). TEST-ONLY: uygulama kodu bunu içe aktarmaz.
 *
 * AMAÇ: Mikro'ya giden baytlar taşıma boyunca DEĞİŞMESİN. Okuyan her çağrı yolu mevcut düzeneklerle sürülür; `mikroPost` sahtesine
 * gelen her çağrı için yöntem adı, gövdenin `JSON.stringify` METNİ (anahtar sırası dâhil), etkin zarf (üçüncü argüman `true` mu;
 * verilmemişse `false`) ve seçenek metni kaydedilir. Karşılaştırma METİN üzerinden yapılır: nesne eşitliği alan sırasını görmez.
 *
 * KAYIT DOSYALARI (`kayit/*.json`, okunur JSON) depoya girer ve taşıma sırasında DEĞİŞTİRİLMEZ. Değiştirmek gerekiyorsa iş durur
 * ve raporlanır. Dosya yalnız bilinçli olarak yeniden üretilir: `ALTIN_KAYIT_YAZ=1 npx vitest run src/server/mikro/altin`.
 * Üretim sırasında senaryo adı dosyada yoksa eklenir; VAR OLAN bir kaydın değişmesi de aynı bayrakla yazılır — fark `git diff` ile
 * görülür ve açıklanmadan commit edilmez.
 *
 * Kayda gerçek kimlik bilgisi girmez: kimlik, adres ve zaman sahtedir (bkz. `sabitOrtam`).
 */
import { afterAll, expect, vi } from 'vitest';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const BU_DIZIN = dirname(fileURLToPath(import.meta.url));
const KAYIT_DIZINI = join(BU_DIZIN, 'kayit');
const YAZ = process.env.ALTIN_KAYIT_YAZ === '1';

/** Dondurulan an: yıl ortası (yıl sınırı seçilmez). 12:00 İstanbul. */
export const ALTIN_AN = new Date('2026-07-15T09:00:00.000Z');

export interface MikroPostKaydi {
  yontem: string;
  /** `JSON.stringify(govde)` — anahtar sırası ve türler dâhil. */
  govde: string;
  /** Etkin zarf: üçüncü argüman `true` ise `true`; verilmemiş ya da `false` ise `false`. */
  zarf: boolean;
  /** `JSON.stringify(seçenek)`; seçenek verilmediyse `null`. */
  secenek: string | null;
}
export interface SqlKaydi { sorgu: string; secenek: string | null }
export interface CagriKaydi {
  mikroPost: MikroPostKaydi[];
  mikroSql: SqlKaydi[];
  mikroKolonlar: string[];
}

const seceneMetni = (s: unknown): string | null => (s === undefined ? null : JSON.stringify(s) ?? null);

/** `vi.fn()` çağrı listelerinden kayıt çıkarır. Sahte boşsa boş dizi. */
export function cagriKaydi(sahteler: {
  mikroPost?: { mock: { calls: unknown[][] } };
  mikroSql?: { mock: { calls: unknown[][] } };
  mikroKolonlar?: { mock: { calls: unknown[][] } };
}): CagriKaydi {
  return {
    mikroPost: (sahteler.mikroPost?.mock.calls ?? []).map(c => ({
      yontem: String(c[0]),
      govde: JSON.stringify(c[1]),
      zarf: c[2] === true,
      secenek: seceneMetni(c[3]),
    })),
    mikroSql: (sahteler.mikroSql?.mock.calls ?? []).map(c => ({ sorgu: String(c[0]), secenek: seceneMetni(c[1]) })),
    mikroKolonlar: (sahteler.mikroKolonlar?.mock.calls ?? []).map(c => String(c[0])),
  };
}

/** Ortam: saat dilimi İstanbul, yalnız `Date` dondurulur. `beforeEach`'te çağrılır, `ortamiBirak` ile geri alınır. */
export function sabitOrtam(): void {
  process.env.TZ = 'Europe/Istanbul';
  vi.useFakeTimers({ toFake: ['Date'], now: ALTIN_AN });
}
export function ortamiBirak(): void { vi.useRealTimers(); }

// ── Kayıt dosyası: senaryo → kayıt ───────────────────────────────────────────
const toplanan = new Map<string, Record<string, unknown>>();
const kullanilanlar = new Map<string, Set<string>>();

function dosyaYolu(dosya: string): string { return join(KAYIT_DIZINI, `${dosya}.json`); }
function diskKaydi(dosya: string): Record<string, unknown> {
  const yol = dosyaYolu(dosya);
  return existsSync(yol) ? JSON.parse(readFileSync(yol, 'utf8')) as Record<string, unknown> : {};
}
/** Anahtarları sıralı, 2 boşluk girintili, sonda satır sonu: belirlenimli çıktı. */
function biçimle(kayit: Record<string, unknown>): string {
  const sirali: Record<string, unknown> = {};
  for (const k of Object.keys(kayit).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))) sirali[k] = kayit[k];
  return `${JSON.stringify(sirali, null, 2)}\n`;
}

/**
 * Bir senaryonun kaydını diskteki kayıtla METİN olarak karşılaştırır. Kayıt yoksa KIRMIZI (sessizce yazılmaz).
 * `ALTIN_KAYIT_YAZ=1` iken kayıt toplanır ve `afterAll`'da dosyaya yazılır.
 */
export function altinDogrula(dosya: string, senaryo: string, kayit: unknown): void {
  const metin = JSON.stringify(kayit);
  expect(metin, `${dosya}/${senaryo}: kayıt boş olamaz (senaryo hiç Mikro çağrısı üretmedi)`).toBeTruthy();
  if (!kullanilanlar.has(dosya)) kullanilanlar.set(dosya, new Set());
  kullanilanlar.get(dosya)?.add(senaryo);
  if (YAZ) {
    if (!toplanan.has(dosya)) toplanan.set(dosya, {});
    const t = toplanan.get(dosya);
    if (t) t[senaryo] = JSON.parse(metin);
    return;
  }
  const disk = diskKaydi(dosya);
  expect(Object.keys(disk), `${dosya}.json içinde '${senaryo}' kaydı yok — ALTIN_KAYIT_YAZ=1 ile üretilir`).toContain(senaryo);
  expect(metin).toBe(JSON.stringify(disk[senaryo]));
}

/** Dosya başına BİR kez çağrılır (test dosyasının en altında): yazma kipinde dosyayı yazar; okuma kipinde bayat senaryo arar. */
export function altinKapat(dosya: string): void {
  afterAll(() => {
    if (!YAZ) return;
    const t = toplanan.get(dosya);
    if (!t) return;
    mkdirSync(KAYIT_DIZINI, { recursive: true });
    // Başka bir koşuyla eklenmiş senaryoları KORU (tek test seçilerek üretildiyse diğerleri silinmesin).
    writeFileSync(dosyaYolu(dosya), biçimle({ ...diskKaydi(dosya), ...t }));
  });
}

/** Kayıt dosyasındaki senaryo adları (bayat satır denetimi için). */
export function diskSenaryolari(dosya: string): string[] { return Object.keys(diskKaydi(dosya)); }
export function kullanilanSenaryolar(dosya: string): string[] { return [...(kullanilanlar.get(dosya) ?? [])]; }
