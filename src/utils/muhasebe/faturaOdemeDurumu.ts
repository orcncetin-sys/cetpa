/**
 * faturaOdemeDurumu.ts — Mikro faturasının ödeme durumu, cari hareketlerden HESAPLANIR (saf; test: faturaOdemeDurumu.test.ts).
 * Şartname «Faturalar: ödeme durumu» § 2.1, OD0–OD9 (2026-12-29).
 *
 * NEDEN HESAP: Mikro'da fatura ile ödemeyi eşleyen sütun yok. Karar (2026-12-29): «otomatik, eskiden yeniye», satış ve alış.
 * Cari başına borç ve alacak kuyrukları tutulur; bir yönün TOPLAMI öbür yönün kuyruğuna en eskiden başlayarak düşülür (tarih
 * sırası ödemeyi sınırlamaz: önceki ödeme sonraki faturayı da kapatır). Fatura olmayan kalemler kuyrukta yer tutar.
 *
 * Bilinmeyen tutar / tür / tarih ya da dövizli satır taşıyan carinin HİÇBİR faturasına durum üretilmez: 0 sayılmaz.
 */
import { bilinenSayi, kurusaYuvarla } from '../para';
import { gunAnahtari } from '../zaman';
import { faturaEvrakiMi } from '../../lib/faturaEvrakKosulu';

export type OdemeDurumu = 'odendi' | 'kismi' | 'odenmedi';
export interface FaturaOdemeDurumu { durum: OdemeDurumu; acik: number }

/** Bir cari hareketin dağıtım sonrası hâli; `tip` 0 borç, 1 alacak. */
export interface OdemeKalemi { id: string; tip: 0 | 1; tutarKurus: number; acikKurus: number }

export interface OdemeDagitimi {
  cariler: Map<string, OdemeKalemi[]>;
  /** Durumu hesaplanamayan cari sayısı. */
  bilinmeyenCari: number;
}

/** `mikroCariHareketler` belgesi: `id` + ham `cha_*` alanları. */
export type CariHareket = Readonly<Record<string, unknown>>;

/** `Number(null)` / `Number('')` 0 verir; bilinmeyen burada `null` kalır. */
const sayi = (v: unknown): number | null => (bilinenSayi(v) ? Number(v) : null);
const metin = (v: unknown): string => String(v ?? '');
const kiyas = <T extends string | number>(a: T, b: T): number => (a < b ? -1 : a > b ? 1 : 0);

interface Ham { kalem: OdemeKalemi; gun: string; seri: string; sira: number | null }

/** Eskiden yeniye: gün → seri → sıra (bilinmeyen SONA) → id. */
function eskidenYeniye(a: Ham, b: Ham): number {
  const onceki = kiyas(a.gun, b.gun) || kiyas(a.seri, b.seri);
  if (onceki) return onceki;
  if (a.sira !== b.sira) {
    if (a.sira === null) return 1;
    if (b.sira === null) return -1;
    return kiyas(a.sira, b.sira);
  }
  return kiyas(a.kalem.id, b.kalem.id);
}

/** Satır hesaplanabiliyorsa kuyruk kaydı, değilse `null`. */
function hamKalem(h: CariHareket): Ham | null {
  const tutar = sayi(h.cha_meblag);
  const tip = sayi(h.cha_tip);
  const gun = gunAnahtari(h.cha_tarihi);
  const doviz = sayi(h.cha_d_cins);
  if (tutar === null || tutar < 0 || (tip !== 0 && tip !== 1) || gun === null || (doviz !== null && doviz !== 0)) return null;
  const tutarKurus = Math.round(kurusaYuvarla(tutar) * 100);
  return {
    kalem: { id: metin(h.id), tip, tutarKurus, acikKurus: tutarKurus },
    gun, seri: metin(h.cha_evrakno_seri), sira: sayi(h.cha_evrakno_sira),
  };
}

/** Cari başına BÜTÜN kalemlerin dağıtımı (kalemler eskiden yeniye sıralı). */
export function odemeleriDagit(hareketler: readonly CariHareket[]): OdemeDagitimi {
  const gruplar = new Map<string, Ham[]>();
  const bilinmeyen = new Set<string>();
  for (const h of hareketler) {
    const kod = metin(h.cha_kod).trim();
    const cariCinsi = sayi(h.cha_cari_cins);
    // Alan yoksa satır cari hesabı sayılır (içe aktarım onu henüz getirmemiş olabilir).
    if (!kod || (cariCinsi !== null && cariCinsi !== 0)) continue;
    const ham = hamKalem(h);
    if (!ham) { bilinmeyen.add(kod); continue; }
    const grup = gruplar.get(kod);
    if (grup) grup.push(ham); else gruplar.set(kod, [ham]);
  }

  const cariler = new Map<string, OdemeKalemi[]>();
  for (const [kod, grup] of gruplar) {
    if (bilinmeyen.has(kod)) continue;
    const kalemler = grup.sort(eskidenYeniye).map(x => x.kalem);
    // havuz[0] borçları kapatır (= alacak toplamı), havuz[1] alacakları (= borç toplamı).
    const havuz: [number, number] = [0, 0];
    for (const k of kalemler) havuz[k.tip === 0 ? 1 : 0] += k.tutarKurus;
    for (const k of kalemler) {
      const kapanan = Math.min(k.tutarKurus, havuz[k.tip]);
      k.acikKurus = k.tutarKurus - kapanan;
      havuz[k.tip] -= kapanan;
    }
    cariler.set(kod, kalemler);
  }
  return { cariler, bilinmeyenCari: bilinmeyen.size };
}

const durumu = ({ tutarKurus, acikKurus }: OdemeKalemi): OdemeDurumu =>
  acikKurus === 0 ? 'odendi' : acikKurus === tutarKurus ? 'odenmedi' : 'kismi';

/** Fatura evraklarının (satış ve alış) `id` → durum ve açık tutarı. */
export function faturaOdemeDurumlari(hareketler: readonly CariHareket[]): {
  durumlar: Record<string, FaturaOdemeDurumu>;
  bilinmeyenCari: number;
} {
  const { cariler, bilinmeyenCari } = odemeleriDagit(hareketler);
  const faturalar = new Set(hareketler.filter(h => faturaEvrakiMi(h.cha_evrak_tip, h.cha_cinsi)).map(h => metin(h.id)));
  const durumlar = Object.fromEntries(
    [...cariler.values()].flat()
      .filter(k => faturalar.has(k.id))
      .map(k => [k.id, { durum: durumu(k), acik: k.acikKurus / 100 }]),
  );
  return { durumlar, bilinmeyenCari };
}
