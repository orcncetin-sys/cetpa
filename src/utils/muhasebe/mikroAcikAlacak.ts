/**
 * mikroAcikAlacak.ts — Mikro cari hareketlerinden AÇIK ALACAK (Tahsilat ekranı) ve AÇIK BORÇ (Ödeme Takvimi) listeleri
 * (saf; test: mikroAcikAlacak.test.ts). Şartnameler: «Tahsilat ekranı kapama kuralı» TK1–TK4, «Ödeme Takvimi» OT1–OT2 (2026-12-30).
 *
 * Ödeme dağıtımı BURADA YAPILMAZ: Faturalar'daki ödeme durumunun ve Cari Ekstre'nin kullandığı `odemeleriDagit` çağrılır;
 * bu modül yalnız çekirdeğin açık bıraktığı kalemleri ekran kaydına çevirir.
 *
 * VADE: Mikro'nun vade kolonu içe aktarılmıyor (30.12.2026 ölçümü: alışların çoğunda boş ya da belge gününün aynısı); vade = belge tarihi + `VADE_GUNU` (yerel gün). Gecikme `gunFarki` ile sayılır:
 * iki taraf da yerel güne indirgenir (UTC gece yarısı karışırsa bugün vadesi gelen kalem bir gün kayar).
 */
import { gunAnahtari, gunBasi, gunFarki } from '../zaman';
import { alisEvraki, faturaEvrakiMi } from '../../lib/faturaEvrakKosulu';
import { belgeNoOku } from '../../hooks/useMikroFaturalar';
import { odemeleriDagit, type CariHareket } from './faturaOdemeDurumu';
import { hareketTipiEtiket } from './hareketTipi';

export const VADE_GUNU = 30;

/** Açık kalemin iki listede de aynı olan alanları. */
export interface AcikKalem {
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
  /** Kalan açık bakiye (tutar - ödenen), her zaman > 0. */
  acik: number;
  /** Vadeye göre gecikme günü (negatifse henüz vadesi gelmemiş). */
  gecikmeGun: number;
}

export interface AcikAlacak extends AcikKalem {
  /** Ödemelerin kapattığı kısım. */
  tahsilEdilen: number;
  /** Fatura evrakıysa «Fatura», değilse hareket türünün etiketi. */
  belgeTipi: string;
}

export interface AcikBorc extends AcikKalem {
  /** Ödemelerin kapattığı kısım. */
  odenen: number;
  /** Tedarikçinin fatura numarası (`cha_belge_no`); Mikro'da boşsa `undefined`. */
  tedarikciBelgeNo?: string;
  tur: 'Alış faturası' | 'Gider faturası';
}

/** Çekirdeğin `tip` yönünde (0 borç, 1 alacak) açık bıraktığı kalemler, gecikme günü azalan sırada. */
function acikKalemler(belgeler: readonly CariHareket[], bugun: Date, tip: 0 | 1) {
  const { cariler, bilinmeyenCari } = odemeleriDagit(belgeler);
  const belgeById = new Map(belgeler.map(b => [String(b.id), b]));
  const satirlar: { kalem: AcikKalem; kapanan: number; belge: CariHareket }[] = [];

  for (const [cariKod, kalemler] of cariler) {
    for (const k of kalemler) {
      if (k.tip !== tip || k.acikKurus <= 0) continue;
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
      satirlar.push({
        kalem: {
          id: k.id,
          cariKod,
          belgeNo: [seri, belge.cha_evrakno_sira].filter(v => v !== '' && v != null).join('-'),
          aciklama: String(belge.cha_aciklama ?? '').trim(),
          tarih,
          vade,
          tutar: k.tutarKurus / 100,
          acik: k.acikKurus / 100,
          gecikmeGun,
        },
        kapanan: (k.tutarKurus - k.acikKurus) / 100,
        belge,
      });
    }
  }

  satirlar.sort((a, b) => b.kalem.gecikmeGun - a.kalem.gecikmeGun);
  return { satirlar, cariler, belgeById, hesaplanamayanCari: bilinmeyenCari };
}

/** `belgeler`: `mikroCariHareketler` belgeleri, `{ ...veri, id: belgeKimliği }`. Sıra: gecikme günü azalan. */
export function mikroAcikAlacaklar(
  belgeler: readonly CariHareket[],
  bugun: Date,
): { acikAlacaklar: AcikAlacak[]; hesaplanamayanCari: number } {
  const { satirlar, hesaplanamayanCari } = acikKalemler(belgeler, bugun, 0);
  const acikAlacaklar = satirlar.map(({ kalem, kapanan, belge }): AcikAlacak => ({
    ...kalem,
    tahsilEdilen: kapanan,
    belgeTipi: faturaEvrakiMi(belge.cha_evrak_tip, belge.cha_cinsi) ? 'Fatura' : hareketTipiEtiket(belge.cha_evrak_tip),
  }));
  return { acikAlacaklar, hesaplanamayanCari };
}

/**
 * Ödenmemiş alış ve gider faturaları. `iadeKimlikleri`: iade işaretli faturaların belge kimlikleri (iade bilgisi yalnız fatura
 * başlıklarında var; kimlik iki koleksiyonda aynı). Sıra: gecikme günü azalan.
 *
 * `disarida`: iade işaretli olmayan en az bir alış ya da gider faturası olan (tedarikçi) carilerin listeye girmeyen açık alacak
 * kalemleri (açılış, dekont, virman, iade …); borç olabilir. Hiç alışı olmayan carinin alacağı müşteri avansıdır, sayılmaz.
 */
export function mikroAcikBorclar(
  belgeler: readonly CariHareket[],
  bugun: Date,
  iadeKimlikleri: ReadonlySet<string>,
): { acikBorclar: AcikBorc[]; hesaplanamayanCari: number; disarida: { adet: number; tutar: number } } {
  const { satirlar, cariler, belgeById, hesaplanamayanCari } = acikKalemler(belgeler, bugun, 1);
  const borcTuru = (belge: CariHareket): AcikBorc['tur'] | null => {
    if (iadeKimlikleri.has(String(belge.id))) return null;
    if (alisEvraki(belge, 6)) return 'Alış faturası';
    return alisEvraki(belge, 8) ? 'Gider faturası' : null;
  };
  // Ödenmiş fatura da cariyi tedarikçi yapar: açık kalemlere değil BÜTÜN kalemlere bakılır.
  const tedarikciler = new Set([...cariler]
    .filter(([, kalemler]) => kalemler.some(k => { const b = belgeById.get(k.id); return b !== undefined && borcTuru(b) !== null; }))
    .map(([kod]) => kod));

  const acikBorclar: AcikBorc[] = [];
  let disariAdet = 0;
  let disariKurus = 0;
  for (const { kalem, kapanan, belge } of satirlar) {
    const tur = borcTuru(belge);
    if (tur) {
      acikBorclar.push({ ...kalem, odenen: kapanan, tedarikciBelgeNo: belgeNoOku(belge), tur });
    } else if (tedarikciler.has(kalem.cariKod)) {
      disariAdet++;
      disariKurus += Math.round(kalem.acik * 100);
    }
  }
  return { acikBorclar, hesaplanamayanCari, disarida: { adet: disariAdet, tutar: disariKurus / 100 } };
}
