/**
 * alisSiparisiSatiri.test.ts — `purchaseOrders` belgesi → liste satırı (şartname satın alma sayıları SS9). Veriler uydurmadır.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { alisSiparisiSatiri } from './alisSiparisiSatiri';

const bag = { talepId: 't-1', durum: 'approved' as const };

describe('alisSiparisiSatiri', () => {
  it.each<[string, Parameters<typeof alisSiparisiSatiri>[1], ReturnType<typeof alisSiparisiSatiri>]>([
    ['dolu belge: alanlar aynen, onay bağı taşınır',
      { orderNumber: 'SAS-0001', supplier: 'Örnek Tedarik', totalAmount: 1250, status: 'Beklemede', expectedDate: '2026-09-10', createdAt: '2026-09-01', onay: bag },
      { id: 'abcdefghij', orderNumber: 'SAS-0001', supplier: 'Örnek Tedarik', totalAmount: 1250, status: 'Beklemede', expectedDate: '2026-09-10', createdAt: '2026-09-01', onay: bag }],
    ['boş belge: tabandaki yedekler',
      {},
      { id: 'abcdefghij', orderNumber: 'abcdefgh', supplier: '—', totalAmount: 0, status: '', expectedDate: undefined, createdAt: undefined, onay: undefined }],
    ['boş metin ve NaN tutar da yedeğe düşer',
      { orderNumber: '', supplier: '', totalAmount: NaN, status: '' },
      { id: 'abcdefghij', orderNumber: 'abcdefgh', supplier: '—', totalAmount: 0, status: '', expectedDate: undefined, createdAt: undefined, onay: undefined }],
  ])('%s', (_ad, veri, beklenen) => {
    expect(alisSiparisiSatiri('abcdefghij', veri)).toStrictEqual(beklenen);
  });
});

// «Yazıldı ama bağlanmadı» çiti: ekran testleri listeyi prop olarak verir, App'teki abonelik bağını görmez.
describe('App bağı (SS9)', () => {
  it('purchaseOrders aboneliği listeyi bu işlevle kurar (`onay` taşınsın diye)', () => {
    const app = readFileSync(join(__dirname, '../../App.tsx'), 'utf8');
    expect(app).toContain('setApPurchaseOrders(snapshot.docs.map(d => alisSiparisiSatiri(d.id, d.data())));');
  });
});
