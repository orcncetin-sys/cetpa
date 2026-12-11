import type { Vehicle } from '../types';
import { bilinenSayi } from './para';
import { formSayisi, girilenAlanYamasi } from './muhasebe/irsaliyeCalisan';

/**
 * aracDuzenleme.ts — Araç Takip'te (OrdersPage) kayıtlı aracın düzenleme taslağı ve kayıt yaması (08.12.2026).
 *
 * ## Neden
 *
 * `vehicles`'a yazan istemci yolu üçtü: ekle, yalnız durum, sil. Mikro depo içe aktarması (mikroRoutes.ts, plaka adlı
 * depo = araç) kaydı yalnız companyId / plate / status / source / syncedAt ile açıyor; sürücü, telefon, km ve bakım
 * tarihini girecek ekran yoktu. Tek yol silip yeniden eklemekti: yeni kayıt başka kimlik alır, basılı QR etiketi ve
 * konum kaydı (`vehiclePositions/<id>`) eski kimlikte kalır.
 *
 * ## İçe aktarmayla çakışan alanlar yamaya GİRMEZ
 *
 * İçe aktarma her koşuda `{ merge: true }` ile `plate` ve `status`'u YENİDEN yazar. Bu yüzden:
 *   • `status` hiçbir düzenlemede yamada yok (kartta kendi seçicisi var),
 *   • `plate` Mikro kaynaklı (`source: 'mikro'`) kayıtta yamada yok — belge kimliği de plakadan türüyor; serbest
 *     bırakılırsa değişiklik bir sonraki içe aktarmada geri döner.
 */

type Yakit = NonNullable<Vehicle['fuel']>;

export interface AracTaslagi {
  plate: string; driver: string; driverPhone: string; model: string;
  status: Vehicle['status'];
  lastService: string; nextService: string;
  /** Kutudaki ham metin — boş = bilinmiyor (0 değil). */
  km: string;
  /** '' = kayıtta yakıt yok ve kullanıcı seçmedi (yalnız düzenlemede; yeni kayıt formu «Dizel» ile açılır). */
  fuel: Yakit | '';
}

export const BOS_ARAC_TASLAGI: AracTaslagi = { plate: '', driver: '', driverPhone: '', model: '', status: 'Müsait', lastService: '', nextService: '', km: '', fuel: 'Dizel' };

/** `source` alanı `Vehicle` tipinde yok ama içe aktarmanın yazdığı kayıtta var (dinleyici dokümanı olduğu gibi verir). */
type KaynakliArac = Vehicle & { source?: unknown };

export function mikroKaynakliArac(arac: KaynakliArac | undefined): boolean {
  return arac?.source === 'mikro';
}

export function aracTaslagi(arac: Vehicle): AracTaslagi {
  return {
    plate: arac.plate,
    driver: arac.driver ?? '',
    driverPhone: arac.driverPhone ?? '',
    model: arac.model ?? '',
    status: arac.status,
    lastService: arac.lastService ?? '',
    nextService: arac.nextService ?? '',
    km: bilinenSayi(arac.km) ? String(arac.km) : '',
    // Girilmemiş yakıt «Dizel» diye doldurulmaz: kullanıcı yalnız telefon girip kaydedince araca uydurma yakıt yazılırdı.
    fuel: arac.fuel ?? '',
  };
}

/**
 * Düzenleme yaması. Boş metin alanı açıkça '' yazılır: `updateDoc` sunucuda PATCH-merge olduğundan alanı ATLAMAK eski
 * değeri korur (silme sessiz no-op olur). `km` girilen sayı alanıdır — bkz. `girilenAlanYamasi` (boşaltılınca `null`).
 */
export function aracDuzenlemeYamasi(taslak: AracTaslagi, onceki: KaynakliArac): Record<string, string | number | null> {
  return {
    ...(mikroKaynakliArac(onceki) ? {} : { plate: taslak.plate.trim() }),
    driver: taslak.driver,
    driverPhone: taslak.driverPhone,
    model: taslak.model,
    lastService: taslak.lastService,
    nextService: taslak.nextService,
    ...girilenAlanYamasi('km', formSayisi(taslak.km), onceki.km),
    ...(taslak.fuel ? { fuel: taslak.fuel } : {}),
  };
}
