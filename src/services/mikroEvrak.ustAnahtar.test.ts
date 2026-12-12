// @vitest-environment node
/**
 * mikroEvrak.ustAnahtar.test.ts — istemci evrak gövdesi üreticilerinin ÜST düzey anahtarlarında ayrılmış alan adı yok.
 *
 * `mikroEvrak.ts`'in dışa aktardığı her `…Payload` işlevi kendi küçük geçerli girdisiyle çağrılır (girdi bu testin içinde yazılır).
 * Sayı çiti: yeni üretici girdisi yazılmadan eklenemez. Sunucu denetimi: `server/mikro/govdeAnahtarKapisi.ts`.
 */
import { describe, expect, it, vi } from 'vitest';
import * as evrak from './mikroEvrak';
import { AYRILMIS_GOVDE_ANAHTARLARI, ayrilmisGovdeAnahtari } from '../server/mikro/govdeAnahtarKapisi';

const DEPO = 1;
/** Üretici adı → asgari geçerli girdiyle çağrı (girdiler burada yazılır; mevcut testlerin girdisine bağlı değil). */
const URETICILER: Record<string, () => unknown> = {
  teklifPayload: () => evrak.teklifPayload({ cariKod: 'C1', lineItems: [{ sku: 'S1', quantity: 1, price: 10 }] }),
  sayimPayload: () => evrak.sayimPayload([{ sku: 'S1', counted: 2, depoNo: DEPO }]),
  stokHareketPayload: () => evrak.stokHareketPayload({ sku: 'S1', quantity: 1, type: 'in', depoNo: DEPO }),
  izinTalepPayload: () => evrak.izinTalepPayload({ persKod: 'P1', startDate: '2026-12-01', days: 1, izinTuru: 'Yıllık İzin' }),
  satinAlmaTalepPayload: () => evrak.satinAlmaTalepPayload({ sku: 'S1', quantity: 1 }),
  depoTransferPayload: () => evrak.depoTransferPayload({ sku: 'S1', quantity: 1, fromDepo: 1, toDepo: 2 }),
  bakimTalepPayload: () => evrak.bakimTalepPayload({ tuketiciKod: 'M1', depoNo: DEPO }),
  bakimSarfiyatPayload: () => evrak.bakimSarfiyatPayload({ isEmri: 'IE1', sku: 'S1', quantity: 1 }),
  servisIsEmriPayload: () => evrak.servisIsEmriPayload({ kod: 'SV1', ad: 'Servis' }),
  servisMalzemePayload: () => evrak.servisMalzemePayload({ isEmriKod: 'SV1', sku: 'S1', quantity: 1, depoNo: DEPO }),
  uretimTalepPayload: () => evrak.uretimTalepPayload({ sku: 'S1', quantity: 1, depoNo: DEPO }),
  uretimIsEmriPayload: () => evrak.uretimIsEmriPayload({ sku: 'S1', quantity: 1 }),
  recetePayload: () => evrak.recetePayload({ anaKod: 'A1', anaMiktar: 1, bilesenler: [{ sku: 'H1', miktar: 1 }] }),
  etiketPayload: () => evrak.etiketPayload([{ sku: 'S1', adet: 1 }], DEPO),
  ziyaretPayload: () => evrak.ziyaretPayload({ cariKod: 'C1', basZamani: '2026-12-01T10:00:00' }),
  dekontPayload: () => evrak.dekontPayload({ cariKod: '120.01.0042', tutar: 100, tip: 'borc' }),
};

describe('istemci evrak gövdesi üreticileri: üst düzey anahtarlarda ayrılmış alan adı yok', () => {
  const dislanan = Object.keys(evrak).filter(a => a.endsWith('Payload')).sort();

  it('sayı çiti: dışa aktarılan her `…Payload` işlevinin girdisi bu testte yazılı', () => {
    expect(dislanan).toEqual(Object.keys(URETICILER).sort());
    expect(dislanan).toHaveLength(16);
  });

  it.each(Object.keys(URETICILER))('%s', (ad) => {
    let govde: unknown;
    try { govde = URETICILER[ad](); } catch (e) { throw new Error(`${ad} üretilemedi (girdi eksik): ${e instanceof Error ? e.message : String(e)}`); }
    expect(govde, `${ad}: nesne bekleniyordu`).toBeTruthy();
    expect(typeof govde, ad).toBe('object');
    expect(Array.isArray(govde), ad).toBe(false);
    const anahtarlar = Object.keys(govde as Record<string, unknown>);
    expect(anahtarlar.length, `${ad}: üst düzey anahtar yok`).toBeGreaterThan(0);
    expect(ayrilmisGovdeAnahtari(govde as Record<string, unknown>), `${ad}: ${anahtarlar.join(',')}`).toBeNull();
    for (const a of AYRILMIS_GOVDE_ANAHTARLARI) expect(anahtarlar, ad).not.toContain(a);
  });
});
