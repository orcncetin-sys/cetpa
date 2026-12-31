/**
 * siparisFisi.test.ts — uygulamanın yazdığı otomatik sipariş fişinin tanınması ve KDV ekranı notu (şartname menü grup 4, KG2).
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { siparisFisNo, siparisFisiMi, siparisFisiNotu } from './siparisFisi';

describe('siparisFisNo — yazılan fiş numarası', () => {
  it('bugünkü değer AYNEN: SIP-<sipariş no> (KDV fişi sonuna -KDV ekler)', () => {
    expect(siparisFisNo('SHP-ABCD1234')).toBe('SIP-SHP-ABCD1234');
    expect(`${siparisFisNo('SHP-ABCD1234')}-KDV`).toBe('SIP-SHP-ABCD1234-KDV');
  });
});

describe('BAĞLANTI — App.tsx iki fişi de `siparisFisNo` ile yazar (yazan ile tanıyan ayrışmasın)', () => {
  it('600 fişi ve KDV fişi', () => {
    const app = readFileSync('src/App.tsx', 'utf8');
    expect(app).toContain('fiş: siparisFisNo(shopifyOrderId),');
    expect(app).toContain('fiş: `${siparisFisNo(shopifyOrderId)}-KDV`,');
  });
});

describe('siparisFisiMi — yalnız uygulamanın yazdığı fiş', () => {
  it('uygulamanın iki fişi otomatik fiştir', () => {
    expect(siparisFisiMi({ fiş: siparisFisNo('SHP-ABCD1234') })).toBe(true);
    expect(siparisFisiMi({ fiş: `${siparisFisNo('SHP-ABCD1234')}-KDV` })).toBe(true);
  });
  it('elle yazılmış «SIP-0001», boş, metin olmayan ve alanı olmayan fiş DEĞİL', () => {
    for (const fiş of ['SIP-0001', '', 'SHP-ABCD', ' SIP-SHP-1', 5, null, undefined]) expect(siparisFisiMi({ fiş })).toBe(false);
    expect(siparisFisiMi({})).toBe(false);
  });
});

describe('siparisFisiNotu — dışlanan fişlerin notu (iki dil)', () => {
  const kdv = { toplam: 2400, bilinen: 2, bilinmeyen: 0 };
  it('Türkçe cümle', () => {
    expect(siparisFisiNotu({ adet: 2, kdv }, 'tr')).toBe(
      "2 sipariş fişi (KDV'si ₺2.400,00) toplama katılmadı: satış KDV'si Mikro satış faturalarından sayılır. Faturası henüz kesilmemiş sipariş bu toplamda yoktur.");
  });
  it('İngilizce cümle; tekil', () => {
    expect(siparisFisiNotu({ adet: 2, kdv }, 'en')).toBe(
      '2 order vouchers (VAT ₺2.400,00) are not in the total: sales VAT is counted from Mikro sales invoices. Orders not yet invoiced are not in this total.');
    expect(siparisFisiNotu({ adet: 1, kdv }, 'en')).toContain('1 order voucher (VAT');
    expect(siparisFisiNotu({ adet: 1, kdv }, 'en')).toContain('is not in the total');
  });
  it('KDV’si bilinmeyen fiş varsa parantezde kısmi toplam değil «—»', () => {
    expect(siparisFisiNotu({ adet: 3, kdv: { toplam: 2400, bilinen: 2, bilinmeyen: 1 } }, 'tr')).toContain("(KDV'si —)");
  });
  it('adet 0 / yok → null', () => {
    expect(siparisFisiNotu({ adet: 0, kdv: { toplam: 0, bilinen: 0, bilinmeyen: 0 } }, 'tr')).toBeNull();
    expect(siparisFisiNotu(undefined, 'tr')).toBeNull();
  });
});
