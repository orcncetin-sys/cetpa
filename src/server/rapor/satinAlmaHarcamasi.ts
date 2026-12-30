/**
 * satinAlmaHarcamasi.ts: Satın Alma Bütçesi'nin «Harcanan» hesabı (saf çekirdek; şartname HU2 / HU3, 30.12.2026).
 *
 * Harcanan = ay × stok kartı kategorisi kırılımında Mikro alış faturası satırlarının KDV hariç neti + satır masrafı; alış iadesi
 * kendi ayından düşer. Yeni net formülü ya da hareket sınıfı tablosu YOKTUR: sınıf `lib/stokHareketSinifi`, net
 * `lib/stokFiyat.netCozumleri` + `cozulmusSatirNeti`, «net biliniyor mu» kuralı `donemKarZarar` ile aynıdır.
 * Girdi değiştirilmez; yanıtta fatura, cari, stok kodu ve birim fiyat YOKTUR.
 */
import { netCozumleri } from '../../lib/stokFiyat.js';
import { SINIFLAR, hareketSinifi } from '../../lib/stokHareketSinifi.js';
import { genelKategoriMi } from '../../lib/genelKategori.js';
import { bilinenSayi } from '../../utils/para.js';
import { gunAnahtari } from '../../utils/zaman.js';
import { kodSirasi, metin } from './donemKarZarar.js';
import { cozulmusSatirNeti, yuvarla } from './stokMaliyetDokumu.js';
import { kodaGoreStokKartlari } from './stokKartEslemesi.js';

type Belge = Record<string, unknown>;

export interface HarcamaGirdisi {
  hareketler: readonly Belge[];
  /** `inventory` kartları; kategori buradan okunur. */
  kartlar: readonly Belge[];
  /** Başlık hakemi (`lib/stokFiyat.faturaToplamlari`). */
  faturaToplamlari?: ReadonlyMap<string, number>;
  /** İstenen aylar (`YYYY-MM`, tekrarsız); yanıt bu sırayla ve eksiksiz döner. */
  aylar: readonly string[];
  cid: string;
}

export interface HarcamaAyi {
  ay: string;
  kategoriler: Array<{ kategori: string; tutar: number }>;
  /** `stokKodu`: kategorisiz tutara giren farklı stok kodu SAYISI. */
  kategorisiz: { tutar: number; stokKodu: number };
  netiBilinmeyenSatir: number;
  faturasizGirisSatiri: number;
}

export interface Harcama { gunuOkunamayanSatir: number; aylar: HarcamaAyi[] }

interface AyKovasi { kategoriler: Map<string, number>; kategorisiz: number; kodlar: Set<string>; netiBilinmeyen: number; faturasizGiris: number }

const sayi = (x: unknown): number | null => (bilinenSayi(x) ? Number(x) : null);

export function satinAlmaHarcamasi(g: HarcamaGirdisi): Harcama {
  const kovalar = new Map<string, AyKovasi>(g.aylar.map(ay =>
    [ay, { kategoriler: new Map<string, number>(), kategorisiz: 0, kodlar: new Set<string>(), netiBilinmeyen: 0, faturasizGiris: 0 }]));
  const kodunKartlari = kodaGoreStokKartlari(g.kartlar, g.cid);
  /** Öncelik sırasındaki kartlardan ilk dolu ve «Genel» olmayan kategori; yoksa '' (kategorisiz). */
  const kategoriOku = (kod: string): string =>
    (kodunKartlari.get(kod) ?? []).map(k => metin(k.category)).find(k => k !== '' && !genelKategoriMi(k)) ?? '';
  // Net bütün hareketlerle, ay süzmesinden ÖNCE ve BİR kez çözülür: başlık hakemi faturanın bütün satırlarını ister.
  const cozum = netCozumleri(g.hareketler, g.faturaToplamlari ? { faturaToplamlari: g.faturaToplamlari } : undefined);
  let gunuOkunamayanSatir = 0;

  for (const h of g.hareketler) {
    const c = cozum.get(h);
    if (!c) continue;                                             // iptal: hiçbir sayaca girmez
    const sinif = hareketSinifi(h);
    const evrakTipi = sayi(h.sth_evraktip);
    const gun = gunAnahtari(h.sth_tarih);
    const kova = gun === null ? undefined : kovalar.get(gun.slice(0, 7));

    if (sinif !== 'alis' && sinif !== 'alisIadesi') {
      if (sinif !== null || evrakTipi === null) continue;         // satış tarafı ve `sth_*` taşımayan Cetpa hareketi
      if (evrakTipi === 3 || evrakTipi === 4) {                   // yönü okunamıyor: alış ya da alış iadesi olabilir
        if (gun === null) gunuOkunamayanSatir++; else if (kova) kova.netiBilinmeyen++;
      } else if (evrakTipi !== 2 && kova && sayi(h.sth_tip) === 0 && (h.sth_normal_iade === false || sayi(h.sth_normal_iade) === 0)) {
        kova.faturasizGiris++;                                    // irsaliye / fiş girişi: fatura satırı değil
      }
      continue;
    }

    if (gun === null) { gunuOkunamayanSatir++; continue; }
    if (!kova) continue;                                          // istenmeyen ay
    const { net } = cozulmusSatirNeti(h, c);
    if (!(Number(h.sth_tutar) >= 0 && c.ok && net !== null && net >= 0)) { kova.netiBilinmeyen++; continue; }
    const tutar = SINIFLAR[sinif].isaret * net;
    const kod = metin(h.sth_stok_kod);
    const kategori = kategoriOku(kod);
    if (kategori) kova.kategoriler.set(kategori, (kova.kategoriler.get(kategori) ?? 0) + tutar);
    else {
      kova.kategorisiz += tutar;
      if (kod) kova.kodlar.add(kod);
    }
  }

  return {
    gunuOkunamayanSatir,
    aylar: [...kovalar].map(([ay, k]) => ({
      ay,
      kategoriler: [...k.kategoriler].sort((a, b) => kodSirasi(a[0], b[0])).map(([kategori, tutar]) => ({ kategori, tutar: yuvarla(tutar, 2) })),
      kategorisiz: { tutar: yuvarla(k.kategorisiz, 2), stokKodu: k.kodlar.size },
      netiBilinmeyenSatir: k.netiBilinmeyen,
      faturasizGirisSatiri: k.faturasizGiris,
    })),
  };
}
