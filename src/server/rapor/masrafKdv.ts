/**
 * masrafKdv.ts: masraf ve hizmet alış faturalarının KDV'si, saf çekirdek (DB / ağ yok). Şartname «masraf-kdv» MK2; test:
 * masrafKdv.test.ts. Kullanıcı (31.12.2026): KDV sekmesinde ayrı satır olarak «göster».
 *
 * KÜME yalnız `alisEvraki(h, 8)`. Gider kuralının dışlamaları (demirbaş, stoklu masraf, cari dışı; `donemKarZarar.mikroGideri`)
 * burada UYGULANMAZ: o ayrım gider içindir, bu faturaların KDV'si de fatura KDV'sidir. Seri süzgeci YOK: seri Q kuralı yalnız
 * satış (giden) içindir (`lib/faturasizSeri`), seri Q taşıyan masraf faturası sayılır.
 */
import { bilinenSayi, kurusaYuvarla, toplaBilinen, type Tutar } from '../../utils/para.js';
import { gunAnahtari } from '../../utils/zaman.js';
import { alisEvraki } from '../../lib/faturaEvrakKosulu.js';
import { kartGruplari } from './donemKarZarar.js';

type Satir = Readonly<Record<string, unknown>>;

export interface MasrafKdvKirilimi { tur: number | null; kod: string; adet: number; kdv: Tutar }
export interface MasrafKdvOzeti {
  kdv: Tutar;
  adet: number;
  /** `cha_kdv_toplam` alanı hiç gelmemiş (undefined / null) satır sayısı. */
  alanYok: number;
  kirilim: MasrafKdvKirilimi[];
  /** Günü okunamayan, hiçbir döneme girmeyen masraf faturası sayısı. */
  tarihsiz: number;
}

/** KDV kolondan okunur; `meblağ − matrah` ile TÜRETİLMEZ (fark özel iletişim vergisi de olabilir). NaN = bilinmiyor. */
function satirKdvsi(h: Satir): number {
  const dovizli = bilinenSayi(h.cha_d_cins) && Number(h.cha_d_cins) !== 0;
  const kdv = h.cha_kdv_toplam;
  return !dovizli && bilinenSayi(kdv) && Number(kdv) >= 0 ? Number(kdv) : NaN;
}

function kdvToplami(satirlar: readonly Satir[]): Tutar {
  const t = toplaBilinen(satirlar, satirKdvsi);
  return { ...t, toplam: kurusaYuvarla(t.toplam) };
}

/** Seçili ayın masraf / hizmet faturalarının KDV'si ve kart kırılımı. Dönem `cha_tarihi`'nindir. Girdi değiştirilmez. */
export function masrafKdvOzeti({ cariHareketler, yil, ay }: { cariHareketler: readonly Satir[]; yil: number; ay: number }): MasrafKdvOzeti {
  const donemAyi = `${yil}-${String(ay).padStart(2, '0')}`;
  const donemde: Satir[] = [];
  let tarihsiz = 0;
  for (const h of cariHareketler) {
    if (!alisEvraki(h, 8)) continue;
    const gun = gunAnahtari(h.cha_tarihi);
    if (gun === null) tarihsiz++;
    else if (gun.startsWith(donemAyi)) donemde.push(h);
  }
  return {
    kdv: kdvToplami(donemde),
    adet: donemde.length,
    alanYok: donemde.filter(h => h.cha_kdv_toplam === undefined || h.cha_kdv_toplam === null).length,
    kirilim: kartGruplari(donemde).map(g => ({ tur: g.tur, kod: g.kod, adet: g.satirlar.length, kdv: kdvToplami(g.satirlar) })),
    tarihsiz,
  };
}
