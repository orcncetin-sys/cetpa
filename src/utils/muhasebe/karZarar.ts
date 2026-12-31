/**
 * karZarar.ts — tek ayın gelir / maliyet hesabı (`ayKarZarar`; Bütçe ve Varyans okur) ve yerel ay anahtarı (`ayAnahtariYerel`).
 * Test: karZarar.test.ts. «P & L» ve başabaş panellerinin hesabı 31.12.2026'da kalktı (menü birleştirme grup 3): kâr analizi
 * Muhasebe → Gelir/Gider'dedir (`karAnalizi.ts`).
 *
 * KURAL (CLAUDE.md): bilinmeyen tutar 0 DEĞİL bilinmiyordur — toplama girmez, SAYILIR (`bilinmeyen`); brüt kâr herhangi bir
 * taraf eksikse `null` — iki kısmi rakamın farkı anlamlı değildir.
 *
 * SEMANTİK: iptal (`status === 'Cancelled'`) dışarıda; native gelir yalnız FATURASIZ siparişlerden (faturalı olanlar
 * `mikroFaturalar` "giden"de zaten sayılır); Mikro satış faturasından türetilen sipariş (`source: 'mikro-fatura'`) de aynı
 * sebeple native gelire girmez — `faturali` backfill'i henüz uygulanmamış kayıtta çift sayımı önler. Maliyet ise faturalanma
 * durumundan bağımsız TÜM ay siparişlerinden. `odemeTakipli` burada uygulanmaz: tahsilata değil faturalanmış / satılmış
 * gelire bakar.
 */
import { toplaBilinen, siparisMaliyeti } from '../para';
import { gunAnahtari } from '../zaman';
import { alisIadesiMi } from '../../lib/alisIadesi';

// ── Girdi tipleri: MİNİMAL ve yapısal — kanonik Order/MikroFatura uyar, bağımlı değil ──
export interface KzSatir { costPrice?: unknown; quantity?: unknown }
export interface KzSiparis {
  id?: string;
  totalPrice?: unknown;
  status?: string;
  source?: string;
  faturali?: boolean;
  createdAt?: unknown;
  lineItems?: readonly KzSatir[] | null;
}
export interface KzFatura { yon?: string; tarih?: unknown; tutar?: unknown; iade?: unknown }

const iptalDegil = (o: KzSiparis): boolean => o.status !== 'Cancelled';
/** Geliri Mikro giden faturalarında sayılan sipariş — native gelire ikinci kez girmez. */
const geliriMikroda = (o: KzSiparis): boolean => o.faturali === true || o.source === 'mikro-fatura';

/**
 * 'YYYY-MM' YEREL ay anahtarı. `ayAnahtari` değil `gunAnahtari` üzerinden: fatura tarihi
 * tarih-only string ('2026-08-01') ve `Date.parse` onu UTC gece yarısına sabitler — UTC'nin
 * batısında bir tarayıcıda 31 Temmuz'a kayardı. `gunBasi` tarih-only'yi yerel gün kurar.
 */
export const ayAnahtariYerel = (v: unknown): string | null => gunAnahtari(v)?.slice(0, 7) ?? null; // butceVaryans da bunu kullanır (tek yer)

export interface AyKarZarar {
  /** Ayın ilk günü (etiket için; `tarihYaz(ay, { month: 'short', year: '2-digit' })`). */
  ay: Date;
  gelir: number;
  /** Tutarı bilinen kayıt (faturasız sipariş + Mikro fatura) sayısı. */
  gelirBilinen: number;
  gelirBilinmeyen: number;
  maliyet: number;
  maliyetBilinen: number;
  maliyetBilinmeyen: number;
  /** gelir − maliyet; iki taraftan biri eksikse null. */
  brutKar: number | null;
}

/** Tek ayın gelir/maliyeti — `ayBasi` hangi aydaysa o ay. */
export function ayKarZarar(siparisler: readonly KzSiparis[], faturalar: readonly KzFatura[], ayBasi: Date): AyKarZarar {
  const ay = new Date(ayBasi.getFullYear(), ayBasi.getMonth(), 1);
  const anahtar = ayAnahtariYerel(ay);
  const aySiparisleri = anahtar === null ? [] : siparisler.filter(o => iptalDegil(o) && ayAnahtariYerel(o.createdAt) === anahtar);
  const ayFaturalari = anahtar === null ? [] : faturalar.filter(f => f.yon === 'giden' && !alisIadesiMi(f) && ayAnahtariYerel(f.tarih) === anahtar);

  const native = toplaBilinen(aySiparisleri.filter(o => !geliriMikroda(o)), o => o.totalPrice);
  const mikro = toplaBilinen(ayFaturalari, f => f.tutar);
  const maliyet = toplaBilinen(aySiparisleri, siparisMaliyeti);

  const gelir = native.toplam + mikro.toplam;
  const gelirBilinmeyen = native.bilinmeyen + mikro.bilinmeyen;
  const tam = gelirBilinmeyen === 0 && maliyet.bilinmeyen === 0;
  return {
    ay, gelir, gelirBilinen: native.bilinen + mikro.bilinen, gelirBilinmeyen,
    maliyet: maliyet.toplam, maliyetBilinen: maliyet.bilinen, maliyetBilinmeyen: maliyet.bilinmeyen,
    brutKar: tam ? gelir - maliyet.toplam : null,
  };
}
