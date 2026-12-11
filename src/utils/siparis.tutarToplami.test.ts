import { describe, it, expect } from 'vitest';
import { tutarToplami, bilinmeyenTutarNotu } from './siparis';

describe('tutarToplami — yalnız bilinen tutarlar toplanır, bilinmeyen sayılır (onarım 4, O4-A5)', () => {
  it('tutarsız sipariş toplamı NaN yapmaz; sayılır', () => {
    expect(tutarToplami([{ totalPrice: 1000 }, {}, { totalPrice: 500 }])).toEqual({ toplam: 1500, bilinmeyen: 1 });
  });
  it('meşru 0 tutar bilinen sayılır; totalAmount yedeği ve sayısal string çalışır', () => {
    expect(tutarToplami([{ totalPrice: 0 }, { totalAmount: '250' }, { totalPrice: 'abc' }])).toEqual({ toplam: 250, bilinmeyen: 1 });
  });
  it('boş liste', () => { expect(tutarToplami([])).toEqual({ toplam: 0, bilinmeyen: 0 }); });
  it('not metni', () => {
    expect(bilinmeyenTutarNotu(1, 'tr')).toBe('1 siparişin tutarı bilinmiyor');
    expect(bilinmeyenTutarNotu(0, 'tr')).toBe('');
  });
});
