import type { MikroFatura } from '../hooks/useMikroFaturalar';
import type { MikroFaturaDetayVerisi } from '../components/MikroFaturaDetay';
import type { FaturaAnahtari } from '../lib/stokFiyat';
import { mikroFaturaAnahtari } from '../lib/mfKaynagi';

/**
 * faturaEsle — bir stok hareketini/evrak numarasını mikroFaturalar'daki
 * faturayla eşleştirir.
 *
 * ## Neden ayrı modül
 *
 * İki ekran aynı işi istiyor (2026-08-28 kullanıcı isteği): Fiyat
 * Karşılaştırma'nın İşlem Detayı'nda evrak numarasına basınca fatura,
 * ürün detayının Son Hareketler'inde satıra basınca fatura. Eşleştirme
 * kuralını iki yerde ayrı yazmak, iki yerde ayrı bozulması demek.
 *
 * ## Eşleştirme kuralları — ve neden MUHAFAZAKÂR
 *
 * Stok hareketi (STOK_HAREKETLERI) fatura başlığına (CARI_HESAP_HAREKETLERI)
 * doğrudan anahtar taşımıyor; elimizdeki köprüler evrak sıra no, cari kodu ve
 * tarih. Bunlar TEK BAŞINA benzersiz değildir (aynı gün aynı cariye iki
 * fatura kesilebilir). Bu yüzden:
 *
 *   - Verilen HER ölçüt eşleşmek zorunda (VE bağlacı).
 *   - Sonuç TEK fatura değilse `null` döner — "muhtemelen budur" diye bir
 *     fatura AÇMAYIZ; yanlış faturayı göstermek hiç göstermemekten kötüdür
 *     (CLAUDE.md: sahte kesinlik gösterme). Çağıran, null'da düğmeyi
 *     gizler ya da "eşleşen fatura bulunamadı" der.
 */
export interface EslesmeOlcutu {
  /** Evrak sıra numarası (faturaNo'nun '-' sonrası kısmı ile karşılaştırılır). */
  evrakSira?: string | number | null;
  /** Mikro cari kodu (cha_kod). */
  cariKod?: string | null;
  /** 'YYYY-MM-DD' — fatura tarihiyle GÜN bazında eşleşir. */
  tarih?: string | null;
}

export function faturaEsle(faturalar: readonly MikroFatura[], olcut: EslesmeOlcutu): MikroFatura | null {
  const sira = olcut.evrakSira != null && String(olcut.evrakSira).trim() !== ''
    ? String(olcut.evrakSira).trim() : null;
  const cari = olcut.cariKod?.trim() || null;
  const gun = olcut.tarih?.slice(0, 10) || null;
  // Hiç ölçüt yoksa eşleştirme YAPILMAZ — "ilk fatura" döndürmek tuzaktır.
  if (!sira && !cari && !gun) return null;

  const adaylar = faturalar.filter(f => {
    if (sira) {
      // faturaNo 'SERI-SIRA' ya da yalnız 'SIRA' biçiminde (mapMikroFatura).
      const fSira = f.faturaNo.includes('-') ? f.faturaNo.split('-').pop() : f.faturaNo;
      if (fSira !== sira) return false;
    }
    if (cari && f.cariKod !== cari) return false;
    if (gun && f.tarih.slice(0, 10) !== gun) return false;
    return true;
  });
  return adaylar.length === 1 ? adaylar[0] : null;
}

/**
 * Stok hareketindeki evrak numarasına basınca AÇILACAK fatura (2026-09-25 kullanıcı bildirimi: Fiyat Karşılaştırma →
 * İşlem Detayı'nda "evraka basınca evrak detayları gelmiyor").
 *
 * Eskiden düğme yalnız başlık listesinde (`mikroFaturalar`) TEKİL eşleşme bulunursa çıkıyordu; bulunamazsa numara düz
 * metin kalıyordu — gece importu 90 günle sınırlı olduğu için eski faturaların HİÇBİRİ açılmıyordu. Oysa fatura
 * kalemleri başlığa ihtiyaç duymaz: `/api/mikro/fatura/kalemler` seri + sıra + yön ile doğrudan Mikro'dan okur.
 *
 * Sıra: (1) başlık TEKİL eşleşir ve yönü hareketin faturasıyla çelişmezse → başlıklı (tutar/KDV dolu); (2) yoksa
 * hareketin FATURA ANAHTARINDAN başlıksız kayıt (`baslikYok`, tutar/KDV/matrah NaN → '—', kalemler Mikro'dan);
 * (3) hareket fatura değilse (irsaliye, sayım — anahtar `null`) ve başlık da yoksa `null` → düğme yok.
 * Yanlış faturayı açma riski yok: anahtar Mikro'nun kendi evrak kimliğidir, tahmin değil.
 */
export function hareketFaturasi(
  faturalar: readonly MikroFatura[],
  olcut: EslesmeOlcutu,
  anahtar: FaturaAnahtari | null,
): MikroFaturaDetayVerisi | null {
  const baslik = faturaEsle(faturalar, olcut);
  // `belgeNo` AÇIKÇA yazılır: `MikroFaturaDetayVerisi.belgeNo` zorunlu anahtar (çit), başlığın opsiyonel alanı yayılımla geçmez.
  if (baslik && (anahtar === null || baslik.yon === anahtar.yon)) return { ...baslik, musteri: baslik.cariKod, belgeNo: baslik.belgeNo };
  if (anahtar === null) return null;
  const cari = olcut.cariKod?.trim() || '';
  return {
    id: `hareket|${anahtar.yon}|${anahtar.seri}|${anahtar.sira}`,
    faturaNo: anahtar.seri ? `${anahtar.seri}-${anahtar.sira}` : anahtar.sira,
    // Başlık yok → belge no BİLİNMİYOR ('—'): stok hareketi belge numarası taşımıyor (kodda öyle bir kolon geçmiyor; uydurulmaz).
    belgeNo: undefined,
    musteri: cari || '—',
    cariKod: cari,
    tarih: olcut.tarih?.slice(0, 10) ?? '',
    tutar: NaN, kdv: NaN, matrah: NaN, oran: null,
    yon: anahtar.yon,
    baslikYok: true,
  };
}

/** Evrak satırının anahtar dışında bildikleri. */
export interface EvrakEki { tarih: string; cariKod?: string; belgeNo?: string }
export type EvrakAc = (anahtar: FaturaAnahtari, ek: EvrakEki) => void;

const yil = (tarih: string): string | null => /^(\d{4})-/.exec(tarih)?.[1] ?? null;

/**
 * Kart dökümündeki evrak numarasına basınca açılacak fatura (şartname kart-dokumu-fatura KF1). `faturaEsle`'den farkı: eşleme
 * TAM anahtarla (yön + seri + sıra) başlar — satış satırının cari kodu yok, seri karşılaştırılmazsa yanlış fatura açılabilirdi.
 * Numarası tutan başlık varken biri seçilemiyorsa başlıksız kayda `ortakAnahtar` yazılır: kalem ucu tarihe ve cariye bakmaz.
 */
export function evrakFaturasi(
  faturalar: readonly MikroFatura[],
  anahtar: FaturaAnahtari,
  ek: EvrakEki,
  cariAdlari: ReadonlyMap<string, string>,
): MikroFaturaDetayVerisi | null {
  if (anahtar.sira.trim() === '') return null;
  const no = mikroFaturaAnahtari(anahtar.seri, anahtar.sira);
  const tutanlar = faturalar.filter(f => f.yon === anahtar.yon && f.faturaNo === no);
  const cari = ek.cariKod?.trim() || '';
  let adaylar = cari ? tutanlar.filter(f => f.cariKod === cari) : tutanlar;
  if (adaylar.length > 1) adaylar = adaylar.filter(f => f.tarih.slice(0, 10) === ek.tarih.slice(0, 10));
  const musteri = (kod: string) => cariAdlari.get(kod) || kod || '—';

  const [aday] = adaylar;
  if (adaylar.length === 1 && yil(aday.tarih) !== null && yil(aday.tarih) === yil(ek.tarih)) {
    return { ...aday, musteri: musteri(aday.cariKod), belgeNo: aday.belgeNo, ortakAnahtar: tutanlar.length > 1 ? true : aday.ortakAnahtar };
  }
  const bos = hareketFaturasi([], { evrakSira: anahtar.sira, cariKod: ek.cariKod, tarih: ek.tarih }, anahtar);
  if (!bos) return null;
  return { ...bos, musteri: musteri(cari), belgeNo: ek.belgeNo, ...(tutanlar.length > 0 ? { ortakAnahtar: true } : {}) };
}
