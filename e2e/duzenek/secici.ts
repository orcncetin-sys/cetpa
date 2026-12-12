/**
 * secici.ts — ortak seçiciler. Tuzaklar (ölçüldü / kaynaktan okundu):
 *  - Ekran işareti menüyle AYNI metni taşıyabilir («Lojistik & Depo»): işaretler `main` içinde ve tam eşleşmeyle aranır; aksi hâlde
 *    kenar menü başlığı, ekran hiç çizilmese de «açıldı» sayılırdı. Alt dizgi eşleşmesi de yok («Mizan» ≠ «Mizan Dengeli»).
 *  - Menü düğmeleri `aside` içindedir; çift ad olasılığı olan ögeler (Raporlar grubunun «CRM & Satış» / «Envanter» çocukları,
 *    «Genel Bakış») için ilgili grubun alt listesine daraltılır.
 *  - Kenar menü yalnız geniş görünümde (≥ 1024 px) çizilir; düzenek görünümü 1440 px'te sabitler (`GENIS_GORUNUM`).
 *  - Menü gruplarının alt ögeleri yalnız grup etkinken çizilir: alt ögeye önce grup düğmesiyle girilir.
 */
import type { Locator, Page } from 'playwright-core';

/** Düzenek görünümü: kenar menünün çizilmesi için ≥ 1280 (kenar menü `lg:` eşiği 1024). */
export const GENIS_GORUNUM = { width: 1440, height: 900 } as const;

export const ana = (s: Page): Locator => s.locator('main');
export const kenar = (s: Page): Locator => s.locator('aside');

/** `main` içinde TAM eşleşen metin (alt dizgi değil). */
export const anaMetin = (s: Page, metin: string): Locator => ana(s).getByText(metin, { exact: true });
/** `main` içinde başlık rolü (tam eşleşme). */
export const anaBaslik = (s: Page, ad: string): Locator => ana(s).getByRole('heading', { name: ad, exact: true });

/** Kenar menünün ÜST DÜZEY grup düğmesi (gruba ait ok düğmesi adı farklıdır, karışmaz). */
export const menuGrup = (s: Page, ad: string): Locator => kenar(s).locator('nav > div > div').getByRole('button', { name: ad, exact: true });

/** Grubun kapsayıcısı: grup düğmesini DOĞRUDAN içeren kutu (alt öge listesi onun içinde; başka grubun aynı adlı çocuğu dışarıda kalır). */
export const menuGrupKutusu = (s: Page, ad: string): Locator =>
  kenar(s).locator(`nav > div:has(> div > button > span:text-is(${JSON.stringify(ad)}))`);

/** Grubun alt ögesi: yalnız o grubun kutusu içinde aranır (başka grubun aynı adlı çocuğuyla karışmaz). */
export const menuAltOge = (s: Page, grupAdi: string, altAd: string): Locator =>
  menuGrupKutusu(s, grupAdi).getByRole('button', { name: altAd, exact: true });

/** Görünür olmasını bekler (Playwright'ın `expect`i bu pakette yok; vitest `expect`i konumlayıcıyı tanımaz). Oturmadan SONRA kullanılır. */
export const gorunurOl = (l: Locator, ms = 10_000): Promise<void> => l.first().waitFor({ state: 'visible', timeout: ms });
