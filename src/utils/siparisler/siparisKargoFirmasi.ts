/**
 * siparisKargoFirmasi.ts: bir siparişin kargo firması (onarım turu 3, O3-1, 08.12.2026).
 *
 * Kargo firması sevkiyat kaydına girilir (`shipments.cargoFirm`; sevkiyat siparişe `orderId` ile bağlıdır). Siparişteki `cargoCompany`
 * alanını yalnız Shopify eşlemesi yazar. Ekranlar ve dışa aktarım ikisinden de okur: önce siparişin kendi değeri, boşsa o siparişe
 * bağlı sevkiyat. Bir siparişin birden çok sevkiyatı olabilir (teslim ya da iptal sonrası yenisi açılır): iptal edilenler sayılmaz,
 * en yeni sevkiyatın DOLU değeri alınır (sıra `createdAt`, yoksa `date`; ikisi de okunamıyorsa dolu ilk değer). Hiçbiri yoksa boş
 * metin: çağıran bugünkü «Bilinmiyor» / atlama davranışını sürdürür, ad uydurulmaz.
 *
 * e-İrsaliye gövdesi (`irsaliyeGonder.ts`) bu yardımcıyı KULLANMAZ: Mikro'ya ve GİB'e giden taşıyıcı alanı ayrı karardır.
 */
import { zamanMs } from '../zaman';

type SiparisKargo = { id?: string; cargoCompany?: unknown };
type SevkiyatKargo = { orderId?: string; cargoFirm?: unknown; status?: string; date?: unknown; createdAt?: unknown };

const metin = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');

/** Sevkiyat dizisi başına tek kez kurulur (diziler durumdan gelir, kimlikleri değişene dek aynı); sipariş sayısı kadar çağrı O(1). */
const indeksler = new WeakMap<readonly SevkiyatKargo[], Map<string, string>>();

function indeksKur(sevkiyatlar: readonly SevkiyatKargo[]): Map<string, string> {
  const gruplar = new Map<string, { ms: number | null; firma: string }[]>();
  for (const s of sevkiyatlar) {
    const firma = metin(s.cargoFirm);
    if (!s.orderId || !firma || s.status === 'Cancelled') continue;
    const liste = gruplar.get(s.orderId) ?? [];
    liste.push({ ms: zamanMs(s.createdAt) ?? zamanMs(s.date), firma });
    gruplar.set(s.orderId, liste);
  }
  const sonuc = new Map<string, string>();
  for (const [id, liste] of gruplar) {
    // Tarihi okunanlar önce, en yenisi başta; okunamayanlar dizideki sırasıyla sonda (Array.sort kararlıdır).
    const sirali = [...liste].sort((a, b) => (b.ms ?? -Infinity) - (a.ms ?? -Infinity));
    sonuc.set(id, sirali[0].firma);
  }
  return sonuc;
}

export function siparisKargoFirmasi(siparis: SiparisKargo, sevkiyatlar: readonly SevkiyatKargo[] = []): string {
  const kendi = metin(siparis.cargoCompany);
  if (kendi) return kendi;
  if (!siparis.id) return '';
  let indeks = indeksler.get(sevkiyatlar);
  if (!indeks) { indeks = indeksKur(sevkiyatlar); indeksler.set(sevkiyatlar, indeks); }
  return indeks.get(siparis.id) ?? '';
}
