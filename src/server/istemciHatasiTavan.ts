/**
 * istemciHatasiTavan.ts — tarayıcı hata bildiriminin SEL KORUMASI ayarları ve günlük tavan sayacı (YY-1.1, K5; 12.12.2026).
 *
 *  • `istemciHatasiAyarlari`: kullanıcı başına istek sınırı, pencere ve kiracı başına günlük tavanlar TEK nesnede. `server.ts` sınırlayıcıyı
 *    bu nesneyi HER İSTEKTE okuyarak kurar; testler (gerçek zincir) tavanı küçültüp 4. kaydı sınayabilsin diye dışa aktarılır.
 *  • `tavanSayaci()`: (kiracı, gün, kova) başına sayaç. İKİ AYRI KOVA: çekirdek (`error`, `unhandledrejection`, `react-sinir`) ve gürültü
 *    (`sessiz`, `parca`, `diger`) — gürültü seli gerçek hatayı boğamasın (kapı bulgusu: tek 500'lük tavan 85 dakikada tükenir ve 11.12.2026
 *    çökmesinin izi de `gunluk-tavan` ile atılırdı).
 *
 * SÜREÇ BELLEĞİDİR: sunucu yeniden başlayınca (her yayın) sayaç sıfırlanır — bu yüzden her (kiracı, gün) çiftinin İLK görülüşünde sayaç o günün
 * kayıtlarından TOHUMLANIR (`tohumla`; sorguyu rota yapar: `docs` içinde o kiracının o İstanbul günündeki kayıt sayısı, kova başına). Tohumlama
 * eşzamanlı çağrılabilir: İLK tohum kazanır, sonrakiler yok sayılır (iki istek aynı anda ilk görüldüyse biri ezmez). Kontrol + artırma
 * (`dene`) TEK SENKRON ADIMDIR (`await` yok): eşzamanlı isteklerde tavan aşılmaz. Eski günlerin girdileri her tohumlamada silinir (bellek büyümez).
 *
 * Gün = İstanbul takvim günü (`isGunu`); saat dilimi sunucunun kendi ayarına bağlı değildir.
 */
import { isGunu } from './zamanla.js';
import type { HataKovasi } from './istemciHatasiBelgesi.js';

export interface GunlukTavan { cekirdek: number; gurultu: number }

export interface IstemciHatasiAyarlari {
  /** Kullanıcı başına, `pencereMs` içinde en çok bu kadar bildirim isteği (aşım: 429). */
  kullaniciIstekSayisi: number;
  pencereMs: number;
  /** Kiracı başına günlük kayıt tavanı, kova başına (aşım: kayıt YAZILMAZ, 202 `gunluk-tavan`). */
  gunlukTavan: GunlukTavan;
  /** KULLANICI başına günlük kayıt tavanı, kova başına (kiracı tavanından ÖNCE denetlenir; aşım: 202 `gunluk-tavan`, kiracı kovasından DÜŞMEZ). */
  kullaniciGunlukTavan: GunlukTavan;
}

export const istemciHatasiAyarlari: IstemciHatasiAyarlari = {
  kullaniciIstekSayisi: 30,
  pencereMs: 5 * 60 * 1000,
  gunlukTavan: { cekirdek: 400, gurultu: 100 },
  kullaniciGunlukTavan: { cekirdek: 50, gurultu: 20 },
};

/** `YYYY-MM-DD` İstanbul gününün başlangıç anı (UTC). Türkiye 2016'dan beri yıl boyu UTC+3'tür (yaz saati yok). */
export function istanbulGunBaslangici(gun: string): Date {
  return new Date(`${gun}T00:00:00+03:00`);
}

/** Bugünün İstanbul gün anahtarı. */
export const bugununAnahtari = (simdi: Date = new Date()): string => isGunu(simdi);

export type TavanSonucu = 'tamam' | 'dolu' | 'tohumsuz';

export interface TavanSayaci {
  tohumlu: (kiraci: string, gun: string) => boolean;
  /** İlk çağrı kazanır; sonrakiler yok sayılır. Eski günlerin girdilerini siler. */
  tohumla: (kiraci: string, gun: string, mevcut: GunlukTavan) => void;
  /** Kontrol + artırma tek adım. `tamam`: yer vardı, sayaç arttı. `dolu`: tavan dolu, sayaç artmadı. `tohumsuz`: önce `tohumla`. */
  dene: (kiraci: string, kova: HataKovasi, gun: string, tavan: GunlukTavan) => TavanSonucu;
  /** Yazım başarısızsa ayrılan yeri geri verir. */
  iade: (kiraci: string, kova: HataKovasi, gun: string) => void;
  girdiSayisi: () => number;
}

export function tavanSayaci(): TavanSayaci {
  const girdiler = new Map<string, { gun: string; sayac: GunlukTavan }>();
  const anahtar = (kiraci: string, gun: string): string => `${gun}\u0000${kiraci}`;
  return {
    tohumlu: (kiraci, gun) => girdiler.has(anahtar(kiraci, gun)),
    tohumla: (kiraci, gun, mevcut) => {
      for (const [k, g] of girdiler) if (g.gun !== gun) girdiler.delete(k);
      const k = anahtar(kiraci, gun);
      if (!girdiler.has(k)) girdiler.set(k, { gun, sayac: { cekirdek: mevcut.cekirdek, gurultu: mevcut.gurultu } });
    },
    dene: (kiraci, kova, gun, tavan) => {
      const g = girdiler.get(anahtar(kiraci, gun));
      if (!g) return 'tohumsuz';
      if (g.sayac[kova] >= tavan[kova]) return 'dolu';
      g.sayac[kova]++;
      return 'tamam';
    },
    iade: (kiraci, kova, gun) => {
      const g = girdiler.get(anahtar(kiraci, gun));
      if (g && g.sayac[kova] > 0) g.sayac[kova]--;
    },
    girdiSayisi: () => girdiler.size,
  };
}

/**
 * Kullanıcı başına günlük sayaç (D1-a): tek hesap kiracının ortak tavanını doldurmasın. (kullanıcı, gün, kova) başına; TOHUMSUZDUR — süreç
 * yeniden başlayınca (her yayın) kullanıcı payı sıfırlanır, ama kiracı tavanı yine kayıtlardan tohumlanır, yani üst sınır korunur.
 * `dene` tek senkron adımdır; eski günlerin girdileri her yeni gün girdisinde silinir (bellek büyümez).
 */
export interface KullaniciSayaci {
  /** `tamam`: yer vardı, sayaç arttı. `dolu`: kullanıcı tavanı dolu, sayaç artmadı. */
  dene: (kullanici: string, kova: HataKovasi, gun: string, tavan: GunlukTavan) => 'tamam' | 'dolu';
  /** Kiracı tavanına takılan ya da yazımı başarısız olan istekte ayrılan yeri geri verir. */
  iade: (kullanici: string, kova: HataKovasi, gun: string) => void;
  girdiSayisi: () => number;
}

export function kullaniciSayaci(): KullaniciSayaci {
  const girdiler = new Map<string, { gun: string; sayac: GunlukTavan }>();
  const anahtar = (kullanici: string, gun: string): string => `${gun}\u0000${kullanici}`;
  return {
    dene: (kullanici, kova, gun, tavan) => {
      const k = anahtar(kullanici, gun);
      let g = girdiler.get(k);
      if (!g) {
        for (const [eskiK, eski] of girdiler) if (eski.gun !== gun) girdiler.delete(eskiK);
        g = { gun, sayac: { cekirdek: 0, gurultu: 0 } };
        girdiler.set(k, g);
      }
      if (g.sayac[kova] >= tavan[kova]) return 'dolu';
      g.sayac[kova]++;
      return 'tamam';
    },
    iade: (kullanici, kova, gun) => {
      const g = girdiler.get(anahtar(kullanici, gun));
      if (g && g.sayac[kova] > 0) g.sayac[kova]--;
    },
    girdiSayisi: () => girdiler.size,
  };
}
