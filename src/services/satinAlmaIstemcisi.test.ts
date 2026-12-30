/**
 * satinAlmaIstemcisi.test.ts — satın alma siparişi istekleri (şartname onay C2 § 1.3). Veriler uydurmadır.
 * Gövde işlevinin çıktısı sunucunun GERÇEK şemasından geçirilir.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const authFetch = vi.hoisted(() => vi.fn());
vi.mock('./authFetch', () => ({ authFetch }));

import { siparisAc, siparisGuncelle, siparisDurumu, siparisGovdesi, type SiparisGirdisi } from './satinAlmaIstemcisi';
import { SatinAlmaSiparisGovdesi, SatinAlmaGuncellemeGovdesi } from '../server/schemas';

const yanit = (kod: number, govde: unknown): Response => new Response(typeof govde === 'string' ? govde : JSON.stringify(govde), { status: kod });
const istek = (i = 0): [string, RequestInit | undefined] => authFetch.mock.calls[i] as [string, RequestInit | undefined];
const KIMLIK = '11111111-2222-4333-8444-555555555555';
const GIRDI: SiparisGirdisi = {
  supplier: 'Örnek Tedarik', items: [{ id: 'u1', name: 'Örnek Ürün', sku: 'ORN-STOK-1', quantity: 2, purchasePrice: 7 }],
};
const GOVDE = siparisGovdesi(GIRDI);
const govdesi = (i = 0): unknown => JSON.parse(String(istek(i)[1]?.body));

beforeEach(() => { authFetch.mockReset(); });

describe('siparisGovdesi', () => {
  it('bağsız tedarikçi, boş tarih, boş not: alanlar gövdeye hiç konmaz; çıktı gerçek şemadan geçer', () => {
    const g = siparisGovdesi({ ...GIRDI, supplierId: null, mikroCariKod: null, expectedDate: '', notes: '' });
    expect(g).toStrictEqual({ supplier: 'Örnek Tedarik', items: GIRDI.items });
    expect(SatinAlmaSiparisGovdesi.safeParse({ ...g, istekKimligi: KIMLIK }).success).toBe(true);
    expect(SatinAlmaGuncellemeGovdesi.safeParse(g).success).toBe(true);
  });

  it('ürün nesnesinden gelen fazla alanlı kalem: yalnız beş alan; boş `id` / `sku` konmaz', () => {
    const urunKalemi = { id: 'u1', name: 'Örnek Ürün', sku: 'ORN-STOK-1', quantity: 1, purchasePrice: 0, stockLevel: 4, price: 10, image: 'x' };
    const g = siparisGovdesi({ ...GIRDI, items: [urunKalemi, { id: '', name: 'Elle', sku: null, quantity: 3, purchasePrice: 1.5 }] });
    expect(g.items).toStrictEqual([
      { id: 'u1', name: 'Örnek Ürün', sku: 'ORN-STOK-1', quantity: 1, purchasePrice: 0 },
      { name: 'Elle', quantity: 3, purchasePrice: 1.5 },
    ]);
    expect(SatinAlmaGuncellemeGovdesi.safeParse(g).success).toBe(true);
  });

  it('dolu bağ, tarih ve not gövdededir; yalnız boşluk not konmaz', () => {
    const g = siparisGovdesi({ ...GIRDI, supplierId: 's1', mikroCariKod: 'ORN-CARI-1', expectedDate: '2027-01-15', notes: 'Deneme notu' });
    expect(g).toStrictEqual({ supplier: 'Örnek Tedarik', items: GIRDI.items, supplierId: 's1', mikroCariKod: 'ORN-CARI-1', expectedDate: '2027-01-15', notes: 'Deneme notu' });
    expect(SatinAlmaGuncellemeGovdesi.safeParse(g).success).toBe(true);
    expect('notes' in siparisGovdesi({ ...GIRDI, notes: '  \n ' })).toBe(false);
  });
});

describe('istek biçimi', () => {
  it('siparisAc: POST + gövde; yanıtın üç alanı döner', async () => {
    authFetch.mockResolvedValue(yanit(200, { success: true, id: 'po1', talepId: 't1', orderNumber: 'PO-0000ORNK' }));
    await expect(siparisAc({ ...GOVDE, istekKimligi: KIMLIK })).resolves.toEqual({ ok: true, id: 'po1', talepId: 't1', orderNumber: 'PO-0000ORNK' });
    expect(istek()[0]).toBe('/api/satin-alma/siparis');
    expect(istek()[1]?.method).toBe('POST');
    expect(istek()[1]?.headers).toEqual({ 'Content-Type': 'application/json' });
    expect(govdesi()).toEqual({ ...GOVDE, istekKimligi: KIMLIK });
  });
  it('siparisGuncelle: kimlik adrese kodlanarak girer', async () => {
    authFetch.mockResolvedValue(yanit(200, { success: true, talepId: 't2' }));
    await expect(siparisGuncelle('a/b', GOVDE)).resolves.toEqual({ ok: true, talepId: 't2' });
    expect(istek()[0]).toBe('/api/satin-alma/siparis/a%2Fb');
    expect(istek()[1]?.method).toBe('POST');
    expect(govdesi()).toEqual(GOVDE);
  });
  it('siparisDurumu: gövde TAM `{ durum }`', async () => {
    authFetch.mockResolvedValue(yanit(200, { success: true, status: 'Sipariş Edildi' }));
    await expect(siparisDurumu('po1', 'Sipariş Edildi')).resolves.toEqual({ ok: true, status: 'Sipariş Edildi' });
    expect(istek()[0]).toBe('/api/satin-alma/siparis/po1/durum');
    expect(govdesi()).toStrictEqual({ durum: 'Sipariş Edildi' });
  });
});

const ISLEVLER = [
  ['siparisAc', () => siparisAc({ ...GOVDE, istekKimligi: KIMLIK }), 'Sipariş açılamadı.', { success: true, id: 'po1', talepId: 't1' }],
  ['siparisGuncelle', () => siparisGuncelle('po1', GOVDE), 'Sipariş güncellenemedi.', { success: true, id: 'po1' }],
  ['siparisDurumu', () => siparisDurumu('po1', 'İptal Edildi'), 'Sipariş durumu değiştirilemedi.', { success: true }],
] as const;

describe.each(ISLEVLER)('%s — hata yolları (asla fırlatmaz)', (_ad, cagir, sabit, eksik) => {
  it('sunucunun `error` metni ve HTTP durumu taşınır', async () => {
    authFetch.mockResolvedValue(yanit(409, { success: false, error: 'Sipariş bu duruma geçirilemez.' }));
    await expect(cagir()).resolves.toEqual({ ok: false, hata: 'Sipariş bu duruma geçirilemez.', durum: 409 });
  });
  it.each([
    ['boş gövde', 403, '{}'],
    ['JSON olmayan gövde', 502, '<html>'],
    ['2xx ama `success` yok', 200, '{"id":"po1","talepId":"t1","orderNumber":"PO-1","status":"İptal Edildi"}'],
    ['2xx ama beklenen alan eksik', 200, JSON.stringify(eksik)],
  ])('%s → sabit ileti', async (_d, kod, govde) => {
    authFetch.mockResolvedValue(yanit(kod, govde));
    await expect(cagir()).resolves.toEqual({ ok: false, hata: sabit, durum: kod });
  });
  it('ağ hatası', async () => {
    authFetch.mockRejectedValue(new Error('ağ'));
    await expect(cagir()).resolves.toEqual({ ok: false, hata: 'Sunucuya ulaşılamadı; yeniden deneyin.' });
  });
});
