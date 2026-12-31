/** Şartname «siparis-kar» SK5: sunucu faturası ↔ ekrandaki kalem tablosu. Fikstürler uydurmadır. */
import { describe, it, expect } from 'vitest';
import { siparisFaturasi, siparisFifoKari, karOzeti } from './siparisFifoKari';
import type { SiparisFaturaKari, SiparisKarSatiri } from '../../server/rapor/siparisKarlari';

const s = (ek: Partial<SiparisKarSatiri> = {}): SiparisKarSatiri =>
  ({ stokKodu: 'A-1', miktar: 2, net: 200, masraf: 0, maliyet: 150, neden: null, ...ek });
const f = (ek: Partial<SiparisFaturaKari> = {}): SiparisFaturaKari =>
  ({ yil: 2026, seri: '', sira: '7', satirlar: [s()], net: 200, masraf: 0, maliyet: 150, karsizSatir: 0, alisIadesi: false, irsaliyeli: false, ...ek });
const t = (sku: string | null = 'A-1', miktar: number | null = 2, net: number | null = 200) => ({ sku, miktar, net });
const o = (orderDate?: string) => ({ mikroEvrak: { seri: '', sira: '7' }, orderDate });

describe('siparisFaturasi', () => {
  it('seri + sıra ile bulur; tek yıl varsa sipariş yılına bakılmaz', () => {
    expect(siparisFaturasi([f({ seri: 'Q' }), f()], o('2019-01-01'))?.seri).toBe('');
    expect(siparisFaturasi([f()], o())?.yil).toBe(2026);
    expect(siparisFaturasi([f()], { mikroEvrak: { seri: '', sira: '8' } })).toBeNull();
    expect(siparisFaturasi([f()], {})).toBeNull();
  });
  it('birden çok yılda orderDate yılındaki; tarih yoksa ya da o yıl yoksa bulunamadı', () => {
    const iki = [f({ yil: 2025 }), f({ yil: 2026 })];
    expect(siparisFaturasi(iki, o('2025-03-04'))?.yil).toBe(2025);
    expect(siparisFaturasi(iki, o('2026-03-04'))?.yil).toBe(2026);
    expect(siparisFaturasi(iki, o())).toBeNull();
    expect(siparisFaturasi(iki, o('2024-01-01'))).toBeNull();
  });
});

describe('siparisFifoKari: durum sırası ve küme kapısı', () => {
  it('bulunamadı, alış iadesi, irsaliyeli küme kapısından önce gelir', () => {
    expect(siparisFifoKari(null, [t()]).durum).toBe('bulunamadi');
    expect(siparisFifoKari(f({ satirlar: [], alisIadesi: true, irsaliyeli: true }), [t()]).durum).toBe('alisIadesi');
    expect(siparisFifoKari(f({ satirlar: [], irsaliyeli: true }), [t()]).durum).toBe('irsaliyeli');
  });
  it('(kod, miktar) çoklu kümesi birebir değilse uyuşmuyor', () => {
    expect(siparisFifoKari(f(), [t('A-2')]).durum).toBe('uyusmuyor');
    expect(siparisFifoKari(f(), [t('A-1', 3)]).durum).toBe('uyusmuyor');
    expect(siparisFifoKari(f(), [t(), t()]).durum).toBe('uyusmuyor');
    expect(siparisFifoKari(f(), []).durum).toBe('uyusmuyor');
    expect(siparisFifoKari(f(), [t('A-1', null)]).durum).toBe('uyusmuyor');
    expect(siparisFifoKari(f({ satirlar: [s(), s({ miktar: 3 })] }), [t(), t()]).durum).toBe('uyusmuyor');
  });
  it('1e-6 toleransı; null yalnız null ile; kodsuz satır boş kodla eşleşir', () => {
    expect(siparisFifoKari(f(), [t('A-1', 2.0000001)]).durum).toBe('hazir');
    const r = siparisFifoKari(f({ satirlar: [s({ stokKodu: '', miktar: null, maliyet: null, neden: 'hesapDisi' })] }), [t(null, null)]);
    expect(r.durum).toBe('hazir');
  });
  it('aynı (kod, miktar) birden çoksa net − masraf ile 0,02 toleransla bire bir; eşsiz satır boş', () => {
    const fat = f({ satirlar: [s({ net: 105, masraf: 5, maliyet: 60 }), s({ net: 300, maliyet: 70 })] });
    const r = siparisFifoKari(fat, [t('A-1', 2, 300.01), t('A-1', 2, 100)]);
    expect(r.durum === 'hazir' && r.satirlar.map(x => x?.maliyet)).toEqual([70, 60]);
    const eksik = siparisFifoKari(fat, [t('A-1', 2, 999), t('A-1', 2, null)]);
    expect(eksik.durum === 'hazir' && eksik.satirlar).toEqual([null, null]);
  });
});

describe('karOzeti', () => {
  it('brüt kâr, marj (kâr ÷ net) ve bilinen satırlar', () => {
    expect(karOzeti(f())).toMatchObject({ kar: 50, marj: 25, bilinenSatir: 1, bilinenToplam: 50, nedenler: [] });
  });
  it('kârı bilinmeyen satır varsa kâr ve marj yok; maliyet 0 sayılmaz', () => {
    const r = karOzeti(f({ satirlar: [s(), s({ maliyet: null, neden: 'alisYetmiyor' })], maliyet: null, net: 400, karsizSatir: 1 }));
    expect(r.kar).toBeNaN();
    expect(r).toMatchObject({ marj: null, bilinenSatir: 1, bilinenToplam: 50, nedenler: ['alisYetmiyor'] });
  });
  it('net satış ≤ 0 ise marj yok', () => {
    expect(karOzeti(f({ satirlar: [s({ net: 0 })], net: 0 }))).toMatchObject({ kar: -150, marj: null });
  });
});
