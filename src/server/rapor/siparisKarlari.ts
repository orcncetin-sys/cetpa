/**
 * siparisKarlari.ts: Mikro satış faturası başına satır neti, FIFO maliyeti ve kârın hesaplanamama nedeni; saf çekirdek (DB / ağ yok).
 * Şartname «siparis-kar» SK2; test: siparisKarlari.test.ts.
 *
 * NEDEN VAR — kullanıcı (30.12.2026): «siparişlerde maliyete göre kar zarar göstermeli». Maliyet, «Karta göre brüt kâr» ile AYNI
 * çekirdekten gelir (`donemKarZarar.satisSatirMaliyetleri`); burada ikinci bir FIFO YOKTUR.
 *
 * Kâr DÖNMEZ (istemci net ve maliyet sayıysa çıkarır); GUID, cari, belge no DÖNMEZ. Bilinmeyen değer 0 DEĞİL `null`'dır.
 */
import { bilinenSayi } from '../../utils/para.js';
import { gunAnahtari } from '../../utils/zaman.js';
import { netCozumleri } from '../../lib/stokFiyat.js';
import { hareketSinifi } from '../../lib/stokHareketSinifi.js';
import { kimlikAnahtari, metin, satisSatirMaliyetleri, type SatisSatirMaliyeti } from './donemKarZarar.js';
import { yuvarla } from './stokMaliyetDokumu.js';

export type SiparisKarNedeni = 'kartKapali' | 'hesapDisi' | 'netBilinmiyor' | 'alisYetmiyor';

export interface SiparisKarSatiri {
  /** Kırpılmış stok kodu; satırda kod yoksa ''. */
  stokKodu: string;
  /** Mutlak değer (ekranla aynı); okunamıyorsa `null`. */
  miktar: number | null;
  net: number | null;
  masraf: number | null;
  maliyet: number | null;
  /** Kârı hesaplanamıyorsa (net VEYA maliyet `null`) dolu. */
  neden: SiparisKarNedeni | null;
}

export interface SiparisFaturaKari {
  yil: number;
  seri: string;
  sira: string;
  satirlar: SiparisKarSatiri[];
  net: number | null;
  masraf: number | null;
  maliyet: number | null;
  karsizSatir: number;
  alisIadesi: boolean;
  irsaliyeli: boolean;
}

export interface SiparisKarlariGirdisi {
  hareketler: readonly Record<string, unknown>[];
  /** Başlık hakemi (`lib/stokFiyat.faturaToplamlari`). */
  faturaToplamlari?: ReadonlyMap<string, number>;
}

type Satir = Record<string, unknown>;
const BOS_KIMLIK = '00000000-0000-0000-0000-000000000000';
/** Satırın dolu fatura bağı (`sth_fat_uid`); boş GUID bağ sayılmaz. */
const faturaBagi = (h: Satir): string => {
  const k = kimlikAnahtari(h.sth_fat_uid);
  return k === BOS_KIMLIK ? '' : k;
};

/** Para 2 haneye; `+ 0` eksi sıfırı temizler; bilinmeyen `null` kalır. */
const kurus = (n: number | null): number | null => (n === null ? null : yuvarla(n, 2) + 0);
/** Bütün değerler biliniyorsa toplam, değilse `null`. */
const topla = (degerler: readonly (number | null)[]): number | null =>
  degerler.reduce<number | null>((t, x) => (t === null || x === null ? null : t + x), 0);

function satirSonucu(h: Satir, x: SatisSatirMaliyeti | undefined, kapali: boolean): SiparisKarSatiri {
  const net = x ? x.net : null, maliyet = x ? x.maliyet : null;
  let neden: SiparisKarNedeni | null = null;
  if (net === null || maliyet === null) {
    if (!x) neden = kapali ? 'kartKapali' : 'hesapDisi';
    else if (net === null) neden = 'netBilinmiyor';
    else neden = kapali ? 'kartKapali' : 'alisYetmiyor';
  }
  return {
    stokKodu: metin(h.sth_stok_kod),
    miktar: bilinenSayi(h.sth_miktar) ? Math.abs(Number(h.sth_miktar)) : null,
    net, masraf: x ? x.masraf : null, maliyet, neden,
  };
}

export function siparisKarlari(g: SiparisKarlariGirdisi): SiparisFaturaKari[] {
  const { satirlar: maliyetler, kapaliKodlar } = satisSatirMaliyetleri(g);
  const cozum = netCozumleri(g.hareketler);                       // yalnız iptal süzgeci: iptal satırın çözümü yoktur
  const irsaliyeBaglari = new Set<string>();
  /** `seri|sıra` → yıl → satırlar. */
  const faturalar = new Map<string, { seri: string; sira: string; yillar: Map<number, Satir[]>; gunsuz: Satir[] }>();
  for (const h of g.hareketler) {
    if (!cozum.has(h) || !bilinenSayi(h.sth_evraktip)) continue;
    const evrakTipi = Number(h.sth_evraktip);
    if (evrakTipi === 1) {
      const bag = faturaBagi(h);
      if (bag) irsaliyeBaglari.add(bag);
    }
    if (evrakTipi !== 4) continue;
    const seri = metin(h.sth_evrakno_seri), sira = metin(h.sth_evrakno_sira);
    if (!sira) continue;                                          // sırası okunamayan satır hiçbir faturaya bağlanamaz
    const anahtar = JSON.stringify([seri, sira]);
    const fatura = faturalar.get(anahtar) ?? { seri, sira, yillar: new Map<number, Satir[]>(), gunsuz: [] };
    faturalar.set(anahtar, fatura);
    const gun = gunAnahtari(h.sth_tarih);
    if (gun === null) { fatura.gunsuz.push(h); continue; }
    const yil = Number(gun.slice(0, 4));
    const liste = fatura.yillar.get(yil);
    if (liste) liste.push(h); else fatura.yillar.set(yil, [h]);
  }

  const sonuc: SiparisFaturaKari[] = [];
  for (const { seri, sira, yillar, gunsuz } of faturalar.values()) {
    for (const [yil, gunlu] of yillar) {
      // Günü okunamayan satır aynı numaranın BÜTÜN yıllarına eklenir: eksik satırla «tam» kâr gösterilmesin.
      const hepsi = [...gunlu, ...gunsuz];
      const alisIadesi = hepsi.some(h => hareketSinifi(h) === 'alisIadesi');
      const irsaliyeli = hepsi.some(h => irsaliyeBaglari.has(faturaBagi(h)));
      if (alisIadesi || irsaliyeli) {
        sonuc.push({ yil, seri, sira, satirlar: [], net: null, masraf: null, maliyet: null, karsizSatir: 0, alisIadesi, irsaliyeli });
        continue;
      }
      const ham = hepsi.map(h => satirSonucu(h, maliyetler.get(h), kapaliKodlar.has(metin(h.sth_stok_kod))));
      sonuc.push({
        yil, seri, sira,
        satirlar: ham.map(s => ({ ...s, net: kurus(s.net), masraf: kurus(s.masraf), maliyet: kurus(s.maliyet) })),
        // Toplam YUVARLANMAMIŞ satırlardan.
        net: kurus(topla(ham.map(s => s.net))), masraf: kurus(topla(ham.map(s => s.masraf))), maliyet: kurus(topla(ham.map(s => s.maliyet))),
        karsizSatir: ham.filter(s => s.neden !== null).length,
        alisIadesi, irsaliyeli,
      });
    }
  }
  return sonuc;
}
