/**
 * mikroAcikAlacak.ts — Mikro cari hareketlerinden Tahsilat ekranının AÇIK ALACAK listesi (saf; test: mikroAcikAlacak.test.ts).
 * Şartname «Tahsilat ekranı kapama kuralı» TK1–TK4 (2026-12-30).
 *
 * Ödeme dağıtımı BURADA YAPILMAZ: Faturalar'daki ödeme durumunun ve Cari Ekstre'nin kullandığı `odemeleriDagit` çağrılır;
 * bu modül yalnız çekirdeğin açık bıraktığı borç kalemlerini ekran kaydına çevirir.
 *
 * VADE: Mikro hareketinde vade alanı yok; vade = belge tarihi + `VADE_GUNU` (yerel gün). Gecikme `gunFarki` ile sayılır:
 * iki taraf da yerel güne indirgenir (UTC gece yarısı karışırsa bugün vadesi gelen kalem bir gün kayar).
 */
import { gunAnahtari, gunBasi, gunFarki } from '../zaman';
import { faturaEvrakiMi } from '../../lib/faturaEvrakKosulu';
import { odemeleriDagit, type CariHareket } from './faturaOdemeDurumu';
import { hareketTipiEtiket } from './hareketTipi';

export const VADE_GUNU = 30;

export interface AcikAlacak {
  id: string;
  cariKod: string;
  belgeNo: string;
  aciklama: string;
  /** Hareketin kendi tarihi (belge tarihi). 'YYYY-MM-DD' */
  tarih: string;
  /** `tarih` + `VADE_GUNU`. 'YYYY-MM-DD' */
  vade: string;
  /** Belgenin ilk tutarı. */
  tutar: number;
  /** Ödemelerin kapattığı kısım. */
  tahsilEdilen: number;
  /** Kalan açık bakiye (tutar - tahsilEdilen), her zaman > 0. */
  acik: number;
  /** Vadeye göre gecikme günü (negatifse henüz vadesi gelmemiş). */
  gecikmeGun: number;
  /** Fatura evrakıysa «Fatura», değilse hareket türünün etiketi. */
  belgeTipi: string;
}

/** `belgeler`: `mikroCariHareketler` belgeleri, `{ ...veri, id: belgeKimliği }`. Sıra: gecikme günü azalan. */
export function mikroAcikAlacaklar(
  belgeler: readonly CariHareket[],
  bugun: Date,
): { acikAlacaklar: AcikAlacak[]; hesaplanamayanCari: number } {
  const { cariler, bilinmeyenCari } = odemeleriDagit(belgeler);
  const belgeById = new Map(belgeler.map(b => [String(b.id), b]));
  const acikAlacaklar: AcikAlacak[] = [];

  for (const [cariKod, kalemler] of cariler) {
    for (const k of kalemler) {
      if (k.tip !== 0 || k.acikKurus <= 0) continue;
      const belge = belgeById.get(k.id);
      if (!belge) continue;
      const tarih = gunAnahtari(belge.cha_tarihi);
      const vadeGunu = gunBasi(tarih);
      if (tarih === null || vadeGunu === null) continue;
      vadeGunu.setDate(vadeGunu.getDate() + VADE_GUNU);
      const vade = gunAnahtari(vadeGunu);
      const gecikmeGun = gunFarki(bugun, vade);
      if (vade === null || gecikmeGun === null) continue;

      const seri = String(belge.cha_evrakno_seri ?? '').trim();
      acikAlacaklar.push({
        id: k.id,
        cariKod,
        belgeNo: [seri, belge.cha_evrakno_sira].filter(v => v !== '' && v != null).join('-'),
        aciklama: String(belge.cha_aciklama ?? '').trim(),
        tarih,
        vade,
        tutar: k.tutarKurus / 100,
        tahsilEdilen: (k.tutarKurus - k.acikKurus) / 100,
        acik: k.acikKurus / 100,
        gecikmeGun,
        belgeTipi: faturaEvrakiMi(belge.cha_evrak_tip, belge.cha_cinsi) ? 'Fatura' : hareketTipiEtiket(belge.cha_evrak_tip),
      });
    }
  }

  acikAlacaklar.sort((a, b) => b.gecikmeGun - a.gecikmeGun);
  return { acikAlacaklar, hesaplanamayanCari: bilinmeyenCari };
}
