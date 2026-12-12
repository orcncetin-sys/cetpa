import { describe, it, expect } from 'vitest';
import { EKRAN_ALAN_VARSAYIMI } from './ekranAlanVarsayimi';
import { TENANT_COLLECTIONS } from './collections';

describe('ekran alan varsayımı tablosu', () => {
  it('her koleksiyon TENANT_COLLECTIONS içindedir', () => {
    const dışarıda = Object.keys(EKRAN_ALAN_VARSAYIMI).filter(k => !TENANT_COLLECTIONS.includes(k));
    expect(dışarıda).toEqual([]);
  });
  it('her koleksiyonda en az bir alan vardır ve alan adı yinelenmez', () => {
    for (const [koleksiyon, alanlar] of Object.entries(EKRAN_ALAN_VARSAYIMI)) {
      expect(alanlar.length, koleksiyon).toBeGreaterThan(0);
      const adlar = alanlar.map(a => a.alan);
      expect(new Set(adlar).size, koleksiyon).toBe(adlar.length);
    }
  });
  it('tür geçerli, zorunlu mantıksal; alan adı NFC ve birleşik nokta içermez', () => {
    for (const [koleksiyon, alanlar] of Object.entries(EKRAN_ALAN_VARSAYIMI)) {
      for (const a of alanlar) {
        expect(['metin', 'sayi', 'dizi'], `${koleksiyon}.${a.alan}`).toContain(a.tur);
        expect(typeof a.zorunlu).toBe('boolean');
        expect(a.alan).toBe(a.alan.normalize('NFC'));
        expect(a.alan.includes(String.fromCharCode(0x307)), `${koleksiyon}.${a.alan}`).toBe(false);
        expect(a.alan.length).toBeGreaterThan(0);
      }
    }
  });
  it('zorunlu olmayan alanlar: orders.shippingAddress, locationStocks.locationName, leads.activities', () => {
    const t = (k: string, a: string) => EKRAN_ALAN_VARSAYIMI[k].find(x => x.alan === a);
    expect(t('orders', 'shippingAddress')?.zorunlu).toBe(false);
    expect(t('locationStocks', 'locationName')?.zorunlu).toBe(false);
    expect(t('leads', 'activities')).toMatchObject({ tur: 'dizi', zorunlu: false });
    expect(t('vehiclePositions', 'lat')?.tur).toBe('sayi');
    expect(t('purchaseOrders', 'items')?.tur).toBe('dizi');
  });
});
