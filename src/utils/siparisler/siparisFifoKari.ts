/**
 * siparisFifoKari.ts: sunucunun fatura kârı (`server/rapor/siparisKarlari`) ile ekrandaki kalem tablosunun eşleştirilmesi; saf
 * (şartname «siparis-kar» SK5). Test: siparisFifoKari.test.ts.
 *
 * KAPI: ekrandaki (stok kodu, miktar) çoklu kümesi sunucu faturasınınkiyle birebir aynı değilse hiçbir satır ve toplam yazılmaz —
 * fatura Mikro'da değişmiş ya da kalemler eski olabilir; başka satırın maliyetiyle kâr gösterilmez.
 */
import { gunAnahtari } from '../zaman';
import type { SiparisFaturaKari, SiparisKarNedeni, SiparisKarSatiri } from '../../server/rapor/siparisKarlari';

/** Kalem tablosuna verilen kâr durumu; `hazir` + `fatura: null` = yanıtta bu siparişin faturası yok. */
export interface MikroKar {
  durum: 'yukleniyor' | 'hazir' | 'hata';
  fatura: SiparisFaturaKari | null;
}

export interface KarEvrakli {
  mikroEvrak?: { seri?: string; sira?: string } | null;
  orderDate?: unknown;
}

/** Siparişin faturası: seri + sıra; aynı numara birden çok yılda varsa `orderDate` yılındaki, yoksa bulunamadı. */
export function siparisFaturasi(faturalar: readonly SiparisFaturaKari[], o: KarEvrakli): SiparisFaturaKari | null {
  const seri = String(o.mikroEvrak?.seri ?? '').trim(), sira = String(o.mikroEvrak?.sira ?? '').trim();
  if (!sira) return null;
  const ayni = faturalar.filter(f => f.seri === seri && f.sira === sira);
  if (ayni.length <= 1) return ayni[0] ?? null;
  const gun = gunAnahtari(o.orderDate);
  return gun === null ? null : ayni.find(f => f.yil === Number(gun.slice(0, 4))) ?? null;
}

export interface EkranKalemi { sku: string | null; miktar: number | null; net: number | null }

export type SiparisKarEslesmesi =
  | { durum: 'bulunamadi' | 'alisIadesi' | 'irsaliyeli' | 'uyusmuyor' }
  /** `satirlar`: ekran satırıyla AYNI sırada; eşi belirlenemeyen satır `null`. */
  | { durum: 'hazir'; satirlar: (SiparisKarSatiri | null)[] };

const ayniKalem = (s: SiparisKarSatiri, k: EkranKalemi): boolean =>
  s.stokKodu === (k.sku ?? '')
  && (s.miktar === null || k.miktar === null ? s.miktar === k.miktar : Math.abs(s.miktar - k.miktar) <= 1e-6);

export function siparisFifoKari(fatura: SiparisFaturaKari | null, kalemler: readonly EkranKalemi[]): SiparisKarEslesmesi {
  if (!fatura) return { durum: 'bulunamadi' };
  if (fatura.alisIadesi) return { durum: 'alisIadesi' };
  if (fatura.irsaliyeli) return { durum: 'irsaliyeli' };

  const kalan = [...fatura.satirlar];
  if (kalan.length !== kalemler.length) return { durum: 'uyusmuyor' };
  for (const k of kalemler) {
    const i = kalan.findIndex(s => ayniKalem(s, k));
    if (i < 0) return { durum: 'uyusmuyor' };
    kalan.splice(i, 1);
  }

  const satirlar: (SiparisKarSatiri | null)[] = kalemler.map(() => null);
  const kullanilan = new Set<SiparisKarSatiri>();
  const bekleyen: { i: number; net: number; adaylar: SiparisKarSatiri[] }[] = [];
  kalemler.forEach((k, i) => {
    const adaylar = fatura.satirlar.filter(s => ayniKalem(s, k));
    if (adaylar.length === 1) satirlar[i] = adaylar[0];
    else if (k.net !== null) bekleyen.push({ i, net: k.net, adaylar });
  });
  // Aynı (kod, miktar) birden çoksa masrafsız netle eşlenir; küçükten büyüğe gitmek en çok sayıda bire bir eşi verir.
  const yalin = (s: SiparisKarSatiri): number | null => (s.net === null || s.masraf === null ? null : s.net - s.masraf);
  for (const b of bekleyen.sort((x, y) => x.net - y.net)) {
    const es = b.adaylar
      .map(s => ({ s, net: yalin(s) }))
      .filter((a): a is { s: SiparisKarSatiri; net: number } => a.net !== null && !kullanilan.has(a.s) && Math.abs(a.net - b.net) <= 0.02 + 1e-9)
      .sort((x, y) => x.net - y.net)[0];
    if (es) { satirlar[b.i] = es.s; kullanilan.add(es.s); }
  }
  return { durum: 'hazir', satirlar };
}

export interface KarOzeti {
  /** Brüt kâr; net ya da maliyet bilinmiyorsa NaN. */
  kar: number;
  /** Yüzde; kâr bilinmiyor ya da net satış ≤ 0 ise `null`. */
  marj: number | null;
  bilinenSatir: number;
  bilinenToplam: number;
  nedenler: SiparisKarNedeni[];
}

export function karOzeti(f: SiparisFaturaKari): KarOzeti {
  const kar = f.net === null || f.maliyet === null ? NaN : f.net - f.maliyet;
  let bilinenSatir = 0, bilinenToplam = 0;
  for (const s of f.satirlar) {
    if (s.net === null || s.maliyet === null) continue;
    bilinenSatir++;
    bilinenToplam += s.net - s.maliyet;
  }
  return {
    kar,
    marj: Number.isFinite(kar) && f.net !== null && f.net > 0 ? (kar / f.net) * 100 : null,
    bilinenSatir, bilinenToplam,
    nedenler: [...new Set(f.satirlar.flatMap(s => (s.neden === null ? [] : [s.neden])))],
  };
}
