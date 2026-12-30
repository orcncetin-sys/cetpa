/**
 * stokKartEslemesi.ts: stok kodu → stok kartları eşlemesi. Kâr / zarar kart dökümü (`routes/reportsRoutes.ts`) ve satın alma
 * harcaması (`satinAlmaHarcamasi.ts`) AYNI eşlemeyi ve AYNI kart önceliğini kullanır.
 */
import { kodSirasi, metin } from './donemKarZarar.js';
import { pasifMi } from '../mikro/stokKodGocuKuru.js';

type Belge = Record<string, unknown>;

/** Kod (`sku`) → o kodun stok kartları; sıra: pasif olmayan, sonra çağıranın kiracısına etiketli, sonra belge kimliği. */
export function kodaGoreStokKartlari(kayitlar: readonly Belge[], cid: string): Map<string, Belge[]> {
  const oncelik = (a: Belge, b: Belge): number =>
    Number(pasifMi(a)) - Number(pasifMi(b)) || Number(a.companyId !== cid) - Number(b.companyId !== cid) || kodSirasi(metin(a.id), metin(b.id));
  const gruplar = new Map<string, Belge[]>();
  for (const k of [...kayitlar].sort(oncelik)) {
    const kod = metin(k.sku);
    if (!kod) continue;
    const grup = gruplar.get(kod);
    if (grup) grup.push(k); else gruplar.set(kod, [k]);
  }
  return gruplar;
}
