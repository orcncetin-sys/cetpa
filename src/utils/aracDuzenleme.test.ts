/**
 * aracDuzenleme.test.ts — Araç Takip'te kayıtlı aracın düzenleme taslağı ve kayıt yaması (08.12.2026).
 *
 * Sınanan: Mikro depo içe aktarmasının HER koşuda yeniden yazdığı alanlar (plaka, durum) yamaya girmez; boşaltılan metin
 * alanı açıkça '' yazılır (updateDoc PATCH-merge: atlanan alan eski değerinde kalır); km boşaltılınca `null`, hiç
 * girilmemişse yamada yok; girilmemiş yakıt uydurulmaz. Sayfaya bağlandığı `pages/OrdersPage.aracDuzenle.test.tsx`'te.
 */
import { describe, it, expect } from 'vitest';
import { BOS_ARAC_TASLAGI, aracTaslagi, aracDuzenlemeYamasi, mikroKaynakliArac } from './aracDuzenleme';
import type { Vehicle } from '../types';

/** Gece içe aktarmasının açtığı kayıt: yalnız companyId, plate, status, source, syncedAt taşır. */
const mikroArac = { id: 'plaka-07-agu-291', plate: '07 AGU 291', status: 'Müsait', companyId: 'kiraci-1', source: 'mikro' } satisfies Vehicle & { source: string };
const elleArac: Vehicle = {
  id: 'elle-1', plate: '34 CGC 119', driver: 'Şükrü Işık', driverPhone: '0532 111 22 33', model: 'Ford Transit',
  status: 'Yolda', lastService: '2026-10-01', nextService: '2026-12-10', km: 84500, fuel: 'Benzin',
};

describe('mikroKaynakliArac', () => {
  it('yalnız `source: mikro` kaydı Mikro kaynaklıdır', () => {
    expect(mikroKaynakliArac(mikroArac)).toBe(true);
    expect(mikroKaynakliArac(elleArac)).toBe(false);
    expect(mikroKaynakliArac(undefined)).toBe(false);
  });
});

describe('aracTaslagi — kayıttan form taslağı', () => {
  it('dolu kayıt: her alan taslağa taşınır, km metne çevrilir', () => {
    expect(aracTaslagi(elleArac)).toEqual({
      plate: '34 CGC 119', driver: 'Şükrü Işık', driverPhone: '0532 111 22 33', model: 'Ford Transit',
      status: 'Yolda', lastService: '2026-10-01', nextService: '2026-12-10', km: '84500', fuel: 'Benzin',
    });
  });

  it('Mikro kaynaklı çıplak kayıt: girilmemiş alanlar BOŞ; yakıt «Dizel» diye uydurulmaz', () => {
    expect(aracTaslagi(mikroArac)).toEqual({ ...BOS_ARAC_TASLAGI, plate: '07 AGU 291', fuel: '' });
  });

  it('0 km meşrudur (sıfır araç) → «0»; null / NaN km → boş kutu', () => {
    expect(aracTaslagi({ ...elleArac, km: 0 }).km).toBe('0');
    expect(aracTaslagi({ ...elleArac, km: undefined }).km).toBe('');
    expect(aracTaslagi({ ...elleArac, km: NaN }).km).toBe('');
    expect(aracTaslagi({ ...elleArac, km: null } as unknown as Vehicle).km).toBe('');
  });
});

describe('aracDuzenlemeYamasi — kayıt yaması', () => {
  const girilen = { ...aracTaslagi(mikroArac), driver: 'Çağrı Öztürk', driverPhone: '0533 444 55 66', km: '120000', nextService: '2026-12-12' };

  it('Mikro kaynaklı araç: sürücü / telefon / km / bakım yazılır; plaka ve durum yamada YOK (içe aktarma her gece yeniden yazar)', () => {
    const yama = aracDuzenlemeYamasi(girilen, mikroArac);
    expect(yama).toEqual({ driver: 'Çağrı Öztürk', driverPhone: '0533 444 55 66', model: '', lastService: '', nextService: '2026-12-12', km: 120000 });
    expect(yama).not.toHaveProperty('plate');
    expect(yama).not.toHaveProperty('status');
    expect(yama).not.toHaveProperty('fuel');
  });

  it('Mikro kaynaklı araçta taslaktaki plaka değişmiş olsa bile yamaya GİRMEZ', () => {
    expect(aracDuzenlemeYamasi({ ...girilen, plate: '07 XYZ 001' }, mikroArac)).not.toHaveProperty('plate');
  });

  it('elle eklenen araç: plaka düzenlenir (kırpılarak); durum yine yamada yok (kendi seçicisi var)', () => {
    const yama = aracDuzenlemeYamasi({ ...aracTaslagi(elleArac), plate: ' 34 CGC 120 ', status: 'Arızalı' }, elleArac);
    expect(yama.plate).toBe('34 CGC 120');
    expect(yama).not.toHaveProperty('status');
  });

  it('boşaltılan metin alanı açıkça \'\' yazılır — atlanırsa PATCH-merge eski değeri korur (silme sessiz no-op)', () => {
    const yama = aracDuzenlemeYamasi({ ...aracTaslagi(elleArac), driver: '', driverPhone: '', model: '', lastService: '', nextService: '' }, elleArac);
    expect(yama).toMatchObject({ driver: '', driverPhone: '', model: '', lastService: '', nextService: '' });
  });

  it('km: boşaltılınca null (bilinmiyor — 0 değil); 0 girilince 0; hiç bilinmiyorken boş bırakılınca yamada yok', () => {
    expect(aracDuzenlemeYamasi({ ...aracTaslagi(elleArac), km: '' }, elleArac).km).toBeNull();
    expect(aracDuzenlemeYamasi({ ...aracTaslagi(elleArac), km: '0' }, elleArac).km).toBe(0);
    expect(aracDuzenlemeYamasi(aracTaslagi(mikroArac), mikroArac)).not.toHaveProperty('km');
  });

  it('yakıt: seçilen yazılır; seçilmemiş (\'\') yakıt yamaya girmez', () => {
    expect(aracDuzenlemeYamasi({ ...girilen, fuel: 'LPG' }, mikroArac).fuel).toBe('LPG');
    expect(aracDuzenlemeYamasi({ ...aracTaslagi(elleArac), fuel: 'Elektrik' }, elleArac).fuel).toBe('Elektrik');
    expect(aracDuzenlemeYamasi(girilen, mikroArac)).not.toHaveProperty('fuel');
  });
});
