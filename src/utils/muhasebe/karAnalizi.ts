/**
 * karAnalizi.ts — Gelir/Gider sekmesinin ay ay kâr tablosu, başabaş noktası ve gelir tahmini. Saf; şartname menü grup 3 (MG2–MG4;
 * 31.12.2026). Test: karAnalizi.test.ts.
 *
 * NEDEN VAR — aynı ay iki ekranda («P & L» ve «Gelir/Gider») iki ayrı kâr gösteriyordu. İkinci bir kâr hesabı YOKTUR: her ay
 * `donemKari(gelirGiderOzeti(…))` ile hesaplanır, tahmin `satisTahmini`dir; burada yalnız girdi hazırlanır ve sonuç türetilir.
 * Bilinmeyen 0 DEĞİLDİR: NaN'dır (ekran «—»).
 */
import { kurusaYuvarla, toplaBilinen } from '../para';
import { donemKari, type DonemKari, type SunucuDurumu } from './donemKari';
import { satisTahmini, type SatisTahmini } from './faturaTakipTahmin';
import { gelirGiderOzeti, MIKRO_SATIS_HESABI, type GelirGiderOzeti, type GgFis, type GgMikroFatura } from './gelirGider';

export interface KarSatiri {
  gelir: number; maliyet: number; brut: number; gider: number; net: number;
  /** Brüt ÷ gelir × 100, bir hane; gelir > 0 değilse ya da brüt bilinmiyorsa NaN. */
  marj: number;
  netMarj: number;
  /** Eksik kayıt var (yalnız sunucu verisi gelmişken). */
  kismi: boolean;
}
export type AylikKar = KarSatiri & { ay: number };

/** Kuruşa yuvarlar; `+ 0` eksi sıfırı temizler. NaN kalır. */
const kurus = (n: number): number => kurusaYuvarla(n) + 0;
const birHane = (n: number): number => Math.round(n * 10) / 10 + 0;
/** Kâr ÷ gelir × 100, bir hane; gelir > 0 değilse ya da kâr bilinmiyorsa NaN. */
export const marjYuzdesi = (kar: number, gelir: number): number => (gelir > 0 && Number.isFinite(kar) ? birHane((kar / gelir) * 100) : NaN);

/** Sunucu yanıtının o aya daraltılmış KOPYASI; yanıtın dizisinde ay yoksa hata (0 sayılmaz). Kırılım ve sayımlar tabloda gösterilmez. */
function ayDurumu(sunucu: SunucuDurumu, ay: number): SunucuDurumu {
  if (sunucu.tur !== 'veri') return sunucu;
  const { yanit } = sunucu;
  const maliyet = yanit.maliyet.aylik.find(a => a.ay === ay);
  const gider = yanit.gider.aylik.find(a => a.ay === ay);
  if (!maliyet || !gider) return { tur: 'hata' };
  const bos = () => ({ adet: 0, tutar: toplaBilinen([], x => x) });
  return {
    tur: 'veri',
    yanit: {
      ...yanit,
      maliyet: { ...yanit.maliyet, donem: maliyet },
      gider: { ...yanit.gider, donem: { toplam: gider.toplam, kirilim: [], stokluMasraf: bos() }, cariDisi: bos(), demirbas: bos() },
    },
  };
}

/** `yil`in ayları (içinde bulunulan yılda bu aya kadar) ve sütun toplamı. */
export function aylikKarlar(
  fisler: readonly GgFis[], faturalar: readonly GgMikroFatura[], sunucu: SunucuDurumu, yil: number, simdi: Date,
): { aylar: AylikKar[]; toplam: KarSatiri } {
  const buYil = simdi.getFullYear();
  const aySayisi = yil < 2000 || yil > buYil ? 0 : yil === buYil ? simdi.getMonth() + 1 : 12;
  const aylar = Array.from({ length: aySayisi }, (_, i): AylikKar => {
    const ay = i + 1;
    const ozet = gelirGiderOzeti(fisler, faturalar, { yil, ay });
    const { gelir, maliyet, brut, gider, net, giderTutarsiz } = donemKari(ozet, ayDurumu(sunucu, ay));
    const kismi = sunucu.tur === 'veri'
      && (ozet.gelir.bilinmeyen > 0 || ozet.gider.bilinmeyen > 0 || giderTutarsiz > 0 || (Number.isFinite(maliyet) && !Number.isFinite(brut)));
    return { ay, gelir, maliyet, brut, gider, net, marj: marjYuzdesi(brut, gelir), netMarj: marjYuzdesi(net, gelir), kismi };
  });
  // Bir ayın değeri NaN ise sütun toplamı da NaN kalır.
  const topla = (sec: (a: AylikKar) => number): number => kurus(aylar.reduce((t, a) => t + sec(a), 0));
  const gelir = topla(a => a.gelir), brut = topla(a => a.brut), net = topla(a => a.net);
  return {
    aylar,
    toplam: {
      gelir, maliyet: topla(a => a.maliyet), brut, gider: topla(a => a.gider), net,
      marj: marjYuzdesi(brut, gelir), netMarj: marjYuzdesi(net, gelir), kismi: aylar.some(a => a.kismi),
    },
  };
}

export type Basabas =
  | { tur: 'bilinmiyor' }
  | { tur: 'marjYok' }
  | { tur: 'giderYok' }
  | {
    tur: 'veri';
    /** Brüt marj, yüzde, bir hane. */
    marj: number;
    gider: number;
    ciro: number;
    /** (1 − başabaş cirosu ÷ gelir) × 100; eksi olabilir. */
    guvenlik: number;
    /** Yaklaşık satış faturası; ortalama bilinmiyorsa `null`. */
    adet: number | null;
  };

/** Giderin tamamı sabit sayılır. `gider` kısmi toplam olabilir: bir kayıt bile bilinmiyorsa `net` NaN'dır ve hesap yapılmaz. */
export function basabasNoktasi(kar: Pick<DonemKari, 'gelir' | 'brut' | 'gider' | 'net'>, ortalamaFatura: number): Basabas {
  const { gelir, brut, gider, net } = kar;
  if (![gelir, brut, gider, net].every(Number.isFinite) || gelir <= 0) return { tur: 'bilinmiyor' };
  if (brut <= 0) return { tur: 'marjYok' };
  if (gider <= 0) return { tur: 'giderYok' };
  const ciro = kurus(gider / (brut / gelir));
  return {
    tur: 'veri', marj: marjYuzdesi(brut, gelir), gider, ciro, guvenlik: birHane((1 - ciro / gelir) * 100),
    adet: ortalamaFatura > 0 ? Math.ceil(ciro / ortalamaFatura) : null,
  };
}

/** Dönemin ortalama satış faturası (iade düşülmüş; fiş geliri girmez); bilinmiyorsa NaN. */
export function ortalamaSatisFaturasi(ozet: Pick<GelirGiderOzeti, 'gelirKirilimi' | 'mikroSatisAdedi'>): number {
  // Anahtar net 0 ve bilinmeyen yokken yazılmaz: boş dönem ya da satışı iadesiyle kapanan dönem.
  const satis = ozet.gelirKirilimi[MIKRO_SATIS_HESABI];
  if (!satis || satis.bilinmeyen > 0 || ozet.mikroSatisAdedi <= 0) return NaN;
  return satis.toplam / ozet.mikroSatisAdedi;
}

/**
 * Son altı TAM ayın gelirinden (KDV hariç) `satisTahmini`: içinde bulunulan yarım ay girmez, ilk tahmin noktası o ayın bütünüdür.
 * `tarihsiz` gider fişlerini de sayar (`gelirGiderOzeti`), ekranda «kayıt» denir.
 */
export function gelirTahmini(fisler: readonly GgFis[], faturalar: readonly GgMikroFatura[], simdi: Date): SatisTahmini {
  const oncekiAy = new Date(simdi.getFullYear(), simdi.getMonth() - 1, 15);
  const satirlar: { createdAt: Date; totalPrice?: number }[] = [];
  let tarihsiz = 0;
  for (let geri = 5; geri >= 0; geri--) {
    const gun = new Date(oncekiAy.getFullYear(), oncekiAy.getMonth() - geri, 15);
    const ozet = gelirGiderOzeti(fisler, faturalar, { yil: gun.getFullYear(), ay: gun.getMonth() + 1 });
    const { toplam, bilinen, bilinmeyen } = ozet.gelir;
    if (bilinen > 0) satirlar.push({ createdAt: gun, totalPrice: toplam });
    // Sayaç korunur: tutarı bilinmeyen her kayıt tutarsız bir satırdır.
    for (let i = 0; i < bilinmeyen; i++) satirlar.push({ createdAt: gun });
    tarihsiz = ozet.tarihsiz;                                     // dönemden bağımsız: her çağrıda aynı
  }
  return { ...satisTahmini(satirlar, oncekiAy), tarihsiz };
}
