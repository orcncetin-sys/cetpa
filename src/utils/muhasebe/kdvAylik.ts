/**
 * kdvAylik.ts — MuhasebePage "Tahsilat Hatırlatma Otomasyonu" (Phase 607) HESABI, tek kaynak (Faz 3 1/n, 2026-09-13).
 * Test: kdvAylik.test.ts (ÖNCE yazıldı).
 *
 * Dosya adı tarihsel: «KDV Özeti (Son 6 Ay)» kartı ve hesabı 2026-12-31'de kalktı (menü birleştirme grup 4; ay ay KDV artık
 * KDV sekmesinde, `kdvBeyan.kdvYili`). Burada yalnız tahsilat hatırlatma kaldı.
 *
 * NEDEN VAR — sahte kesinlik siteleri (CLAUDE.md: sayısal alanda `|| 0` YASAK):
 *   totalUnpaid  = reduce(totalPrice || 0)                  tutarı bilinmeyen açık sipariş 0 sayılıyordu
 *   daysPast     = floor((now - createdAt) / 86400000)      UTC/yerel gün farkı — zaman.ts `gunFarki` tuzağı
 *
 * Kural: bilinmeyen tutar toplama GİRMEZ, SAYILIR (`bilinmeyen`); ekran `ekranTutari` ile '—' basar
 * ve "N kayıt tutarsız" notu düşer.
 *
 * Girdi tipleri MİNİMAL ve yapısal (`Order`'a bağlı DEĞİL) — FinancePanel/AnalyticsPanel gibi yerel
 * daraltılmış tipler de uyar; yarım-düzeltme sınıfı (bkz. siparis.ts) tekrarlanmasın.
 */
import { toplaBilinen, type Tutar } from '../para';
import { odemeTakipli } from '../siparis';
import { gunFarki } from '../zaman';

/** para.ts `Tutar` (toplaBilinen dönüşü) — eski importlar için yeniden dışa aktarım. Ekran köprüsü `ekranTutari` de para.ts'te (tek sözleşme). */
export type { Tutar };

// ── Phase 607: Tahsilat hatırlatma ─────────────────────────────────────────────────────────

/**
 * Gün sayısının eşik kovası: 0 = eşik altı ("Normal"), i+1 = `esikler[i]`'yi aşan en yüksek eşik.
 * Sayfadaki getBucket ile aynı sıra ([2] → [1] → [0]); sayı olmayan eşik (boş input → NaN) atlanır.
 */
export function yaslandirmaSeviyesi(gun: number, esikler: readonly number[]): number {
  for (let i = esikler.length - 1; i >= 0; i--) {
    const e = esikler[i];
    if (typeof e === 'number' && Number.isFinite(e) && gun >= e) return i + 1;
  }
  return 0;
}

export interface AcikSiparis { totalPrice?: unknown; paid?: boolean; status?: string; source?: string; createdAt?: unknown }

export interface TahsilatHatirlatma<T> {
  /** Açık siparişler, geçen gün azalan sırada; orijinal alanlar + `gunGecti`. */
  satirlar: Array<T & { gunGecti: number }>;
  /** Üst eşiği (`esikler[son]`) aşan satır adedi. */
  kritik: number;
  /** Açık bakiye — bilinen toplam + tutarı bilinmeyen satır sayısı. */
  bakiye: Tutar;
  /** Açık olup tarihi çözülemeyen kayıt adedi (listeye giremez; "N kaydın tarihi yok" notu). */
  tarihsiz: number;
}

/**
 * Ödenmemiş + iptal olmayan + ödemesi Cetpa'da izlenen (Mikro kaynaklı DEĞİL — `paid` yokluğu
 * "bilinmiyor"dur, siparis.ts) siparişlerin yaşlandırması. Gün farkı `gunFarki` (yerel gün, tam gün).
 */
export function tahsilatHatirlatma<T extends AcikSiparis>(siparisler: readonly T[], esikler: readonly number[], bugun: Date): TahsilatHatirlatma<T> {
  const satirlar: Array<T & { gunGecti: number }> = [];
  let tarihsiz = 0;
  for (const o of siparisler) {
    if (o.paid || o.status === 'Cancelled' || !odemeTakipli(o)) continue;
    const gunGecti = gunFarki(bugun, o.createdAt);
    if (gunGecti === null) { tarihsiz++; continue; }
    satirlar.push({ ...o, gunGecti });
  }
  satirlar.sort((a, b) => b.gunGecti - a.gunGecti);
  const kritik = esikler.length > 0 ? satirlar.filter(s => yaslandirmaSeviyesi(s.gunGecti, esikler) === esikler.length).length : 0;
  return { satirlar, kritik, bakiye: toplaBilinen(satirlar, s => s.totalPrice), tarihsiz };
}
