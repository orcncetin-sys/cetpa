/**
 * karZarar.test.ts — `ayKarZarar` (tek ay gelir / maliyet; Bütçe ve Varyans) sözleşmesi (Faz 3 1/n). ÖNCE YAZILDI.
 *
 * Sayfadaki sahte kesinlik: `f.tutar || 0`, `o.totalPrice || 0`, `(li.costPrice ?? 0) * li.quantity`.
 * Kural (CLAUDE.md):
 * bilinmeyen tutar 0 DEĞİL bilinmiyordur — toplama girmez, SAYILIR, ekranda '—'.
 */
import { describe, it, expect } from 'vitest';
import {
  ayKarZarar, type KzSiparis, type KzFatura,
} from './karZarar';
import { siparisMaliyeti } from '../para';

const AGU = (gun: number) => new Date(2026, 7, gun); // Ağustos 2026

const insaat: KzSiparis = { id: 'S1', createdAt: '2026-08-03T10:00:00Z', status: 'Delivered', totalPrice: 1500,
  lineItems: [{ costPrice: 400, quantity: 2 }, { costPrice: 50, quantity: '4' }] };                 // maliyet 1000
const senturkFaturali: KzSiparis = { id: 'S2', createdAt: { _seconds: AGU(10).getTime() / 1000 }, status: 'Shipped',
  totalPrice: 999, faturali: true, lineItems: [{ costPrice: 300, quantity: 1 }] };                  // gelir Mikro'da, maliyet 300
const mikroTuretme: KzSiparis = { id: 'S3', createdAt: AGU(12), status: 'Delivered', totalPrice: 2000, source: 'mikro-fatura' }; // satır yok → maliyet bilinmiyor
const iptal: KzSiparis = { id: 'S4', createdAt: AGU(15), status: 'Cancelled', totalPrice: 5000, lineItems: [{ costPrice: 1, quantity: 1 }] };
const tarihsiz: KzSiparis = { id: 'S5', status: 'Delivered', totalPrice: 7777, lineItems: [{ costPrice: 1, quantity: 1 }] };
const temmuz: KzSiparis = { id: 'S6', createdAt: '15.07.2026', status: 'Delivered', totalPrice: 100, lineItems: [{ costPrice: 10, quantity: 1 }] };
const tutarsiz: KzSiparis = { id: 'S7', createdAt: AGU(20), status: 'Delivered', totalPrice: undefined, lineItems: [{ costPrice: 100, quantity: 1 }] };

const faturalar: KzFatura[] = [
  { yon: 'giden', tarih: '2026-08-05', tutar: 3000 },
  { yon: 'gelen', tarih: '2026-08-06', tutar: 700 },     // alış — gelir değil
  { yon: 'giden', tarih: '2026-07-30', tutar: 4444 },    // Temmuz
  { yon: 'giden', tarih: '2026-08-21', tutar: null },     // tutarı bilinmeyen
];

describe('siparisMaliyeti (para.ts tek kaynak) — P&L bu kuralla sayar', () => {
  it('bilinen satırlar toplanır; sayısal string miktar kabul', () => {
    expect(siparisMaliyeti(insaat)).toBe(1000);
  });
  it("tek satırın costPrice'ı bilinmiyorsa sipariş maliyeti NaN (eskiden `?? 0` ile eksik toplam)", () => {
    for (const cp of [undefined, null, '', NaN, 'abc']) {
      expect(siparisMaliyeti({ lineItems: [{ costPrice: 5, quantity: 1 }, { costPrice: cp, quantity: 2 }] })).toBeNaN();
    }
  });
  it('satırı olmayan (boş ya da yok) siparişin maliyeti BİLİNMİYOR — 0 değil (Mikro türetmesi %100 brüt marj basıyordu)', () => {
    expect(siparisMaliyeti({ lineItems: [] })).toBeNaN();
    expect(siparisMaliyeti(mikroTuretme)).toBeNaN();
  });
});

describe('ayKarZarar — tek ay gelir/maliyet', () => {
  const ay = ayKarZarar([insaat, senturkFaturali, mikroTuretme, iptal, tarihsiz, temmuz, tutarsiz], faturalar, new Date(2026, 7, 1));
  it('gelir = faturasız native siparişler + Mikro giden faturalar; faturalı/Mikro-türetme/iptal/tarihsiz/diğer ay dışarıda', () => {
    expect(ay.gelir).toBe(1500 + 3000);
  });
  it('tutarı bilinmeyen sipariş ve fatura toplama GİRMEZ, SAYILIR', () => {
    expect(ay.gelirBilinmeyen).toBe(2); // tutarsiz + null tutarlı giden fatura
  });
  it('maliyet TÜM iptal-dışı ay siparişlerinden (faturalı dahil); satırsız/bilinmeyen sayılır', () => {
    expect(ay.maliyet).toBe(1000 + 300 + 100);
    expect(ay.maliyetBilinmeyen).toBe(1); // mikroTuretme
  });
  it('herhangi bir taraf eksikse brüt kâr null (kısmi rakamlardan kâr uydurulmaz)', () => {
    expect(ay.brutKar).toBeNull();
  });
  it('temiz ayda brüt kâr = gelir − maliyet; boş ayda 0/0 gerçek sıfırdır', () => {
    const temiz = ayKarZarar([insaat], [{ yon: 'giden', tarih: '2026-08-05', tutar: 500 }], new Date(2026, 7, 1));
    expect(temiz).toMatchObject({ gelir: 2000, gelirBilinmeyen: 0, maliyet: 1000, maliyetBilinmeyen: 0, brutKar: 1000 });
    expect(ayKarZarar([], [], new Date(2026, 7, 1))).toMatchObject({ gelir: 0, maliyet: 0, brutKar: 0, gelirBilinmeyen: 0, maliyetBilinmeyen: 0 });
  });
  it('createdAt her biçimde çözülür (ISO, {_seconds}, Date, GG.AA.YYYY)', () => {
    const tem = ayKarZarar([temmuz, insaat], [], new Date(2026, 6, 1));
    expect(tem.gelir).toBe(100);
  });
});
