/**
 * beyanDonemi.test.ts: Vergi Takvimi'nde aylık beyanın dönemi son tarihinden BİR ÖNCEKİ aydır (onarım turu 3, O3-3, 08.12.2026).
 *
 * Hata: satırda dönem etiketi ödeme ayıyla aynı yazılıyordu («2026/12» = 26 Aralık'ta verilen KDV) ve KDV önerisi bitmemiş ayın
 * siparişlerinden hesaplanıyordu. Kayıtlı `donem` alanı değişmez; yalnız gösterim ve öneri hesabı bu yardımcıdan beslenir.
 */
import { describe, it, expect } from 'vitest';
import { beyanDonemi, RECURRING_TEMPLATES } from './beyanDonemi';

const satir = (vergiTuru: string, sonTarih: string, donem: string) => ({ vergiTuru, sonTarih, donem });

describe('beyanDonemi', () => {
  it('KDV, son tarih 2026-12-26 → 2026/11', () => {
    expect(beyanDonemi(satir('KDV Beyannamesi', '2026-12-26', '2026/12'))).toBe('2026/11');
  });
  it('yıl başı: son tarih 2027-01-26 → 2026/12', () => {
    expect(beyanDonemi(satir('KDV Beyannamesi', '2027-01-26', '2027/01'))).toBe('2026/12');
  });
  it('beş aylık tür de bir önceki aya gider', () => {
    for (const t of RECURRING_TEMPLATES.filter(x => x.monthly)) {
      expect(beyanDonemi(satir(t.vergiTuru, '2026-03-20', '2026/03')), t.vergiTuru).toBe('2026/02');
    }
    expect(RECURRING_TEMPLATES.filter(x => x.monthly).map(x => x.vergiTuru)).toHaveLength(5);
  });
  it('Geçici Vergi ve Kurumlar: kayıtlı dönem aynen', () => {
    expect(beyanDonemi(satir('Geçici Vergi', '2026-11-17', '2026 Q'))).toBe('2026 Q');
    expect(beyanDonemi(satir('Kurumlar Vergisi', '2027-04-30', '2026 Yıllık'))).toBe('2026 Yıllık');
  });
  it('elle eklenen (şablon dışı) tür: kayıtlı dönem aynen', () => {
    expect(beyanDonemi(satir('Özel Tüketim Vergisi', '2026-12-26', '2026/12'))).toBe('2026/12');
  });
  it('okunamayan tarih: kayıtlı dönem aynen', () => {
    expect(beyanDonemi(satir('KDV Beyannamesi', 'yarın', '2026/12'))).toBe('2026/12');
    expect(beyanDonemi(satir('KDV Beyannamesi', '', '2026/12'))).toBe('2026/12');
    expect(beyanDonemi(satir('KDV Beyannamesi', '2026-13-05', '2026/12'))).toBe('2026/12');
  });
});
