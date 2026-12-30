/**
 * Satın alma siparişinin sunucu alanları (şartname «Onay Yönetimi C2» SD3) — saf kurallar: alan kümesi, iki haritanın birleşimi,
 * genel yolun ret yüklemi. Gerçek zincirdeki davranış: server/satinAlmaGenelYol.zincir.test.
 */
import { describe, it, expect } from 'vitest';
import { KOLEKSIYON_SUNUCU_ALANLARI, SESLI_RET_KOLEKSIYONLARI, SUNUCU_TURETILEN_ALANLAR, TENANT_COLLECTIONS } from './collections';
import { sesliRetGerekli, sunucuAlanKorumaSql, sunucuAlanlariniDusur, sunucuKorumaVar, sunucuTuretilenAlanlar } from './tenantErisim';

const ON_BIR_ALAN = ['status', 'onay', 'items', 'totalAmount', 'supplier', 'supplierId', 'mikroCariKod', 'orderNumber', 'istekKimligi', 'istekOzeti', 'katkiUidler'];

describe('sunucunun alanları', () => {
  it('`purchaseOrders`: on bir alan', () => {
    expect([...sunucuTuretilenAlanlar('purchaseOrders')].sort()).toEqual([...ON_BIR_ALAN].sort());
    expect(sunucuKorumaVar('purchaseOrders')).toBe(true);
  });
  it('genel adlı alanlar bütün koleksiyonlara yayılan haritaya girmez', () => {
    expect(SUNUCU_TURETILEN_ALANLAR.has('purchaseOrders')).toBe(false);
    expect([...KOLEKSIYON_SUNUCU_ALANLARI.keys()]).toEqual(['purchaseOrders']);
  });
  it('öbür koleksiyonların sonucu aynı', () => {
    for (const [coll, alanlar] of SUNUCU_TURETILEN_ALANLAR) expect(sunucuTuretilenAlanlar(coll), coll).toEqual(alanlar);
    for (const coll of ['leads', 'inventory', 'approvalRequests', 'settings', 'users']) expect(sunucuTuretilenAlanlar(coll), coll).toEqual([]);
  });
  it('düşürme ve SQL koruması aynı listeden beslenir', () => {
    expect(sunucuAlanlariniDusur('purchaseOrders', { status: 'x', 'onay.durum': 'approved', 'items.0': 1, notes: 'n', receivedApplied: true }))
      .toEqual({ notes: 'n', receivedApplied: true });
    const sql = sunucuAlanKorumaSql('purchaseOrders');
    for (const alan of ON_BIR_ALAN) expect(sql, alan).toContain(`docs.data ? '${alan}'`);
  });
});

describe('genel yolun ret yüklemi', () => {
  it('küme kiracı koleksiyonlarından oluşur', () => {
    expect([...SESLI_RET_KOLEKSIYONLARI]).toEqual(['purchaseOrders']);
    for (const coll of SESLI_RET_KOLEKSIYONLARI) expect(TENANT_COLLECTIONS, coll).toContain(coll);
  });
  it('satır yokken her gövde reddedilir', () => {
    expect(sesliRetGerekli('purchaseOrders', { notes: 'n' }, false)).toBe(true);
    expect(sesliRetGerekli('purchaseOrders', {}, false)).toBe(true);
  });
  it('satır varken yalnız sunucu alanı taşıyan gövde (nokta yolu dâhil) reddedilir', () => {
    for (const alan of ON_BIR_ALAN) {
      expect(sesliRetGerekli('purchaseOrders', { [alan]: null }, true), alan).toBe(true);
      expect(sesliRetGerekli('purchaseOrders', { [`${alan}.alt`]: 1 }, true), `${alan}.alt`).toBe(true);
    }
    expect(sesliRetGerekli('purchaseOrders', { notes: 'n', receivedApplied: true, expectedDate: '2026-01-02', updatedAt: 'x', statusNotu: 'y' }, true)).toBe(false);
    expect(sesliRetGerekli('purchaseOrders', undefined, true)).toBe(false);
  });
  it('küme dışındaki koleksiyona karışmaz', () => {
    expect(sesliRetGerekli('orders', { status: 'x', takipKodu: 'y' }, false)).toBe(false);
    expect(sesliRetGerekli('leads', { status: 'x' }, true)).toBe(false);
  });
});
