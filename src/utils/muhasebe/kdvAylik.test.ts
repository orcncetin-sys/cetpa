/**
 * kdvAylik.test.ts — MuhasebePage "Tahsilat Hatırlatma
 * Otomasyonu" (Phase 607) hesap sözleşmesi. ÖNCE YAZILDI (Faz 3 1/n, 2026-09-13).
 *
 * Sahte-kesinlik siteleri (MuhasebePage.tsx ~389-395, ~467):
 *   totalUnpaid  = reduce(totalPrice || 0)                  → tutarı bilinmeyen açık sipariş 0 sayılıyordu
 * Kural (CLAUDE.md): bilinmeyen tutar toplama girmez, SAYILIR (`bilinmeyen`); ekranda '—' + not.
 */
import { describe, it, expect } from 'vitest';
import { ekranTutari } from '../para';
import { tahsilatHatirlatma, yaslandirmaSeviyesi } from './kdvAylik';

const SIMDI = new Date(2026, 8, 13, 10, 0, 0); // 13 Eyl 2026 10:00 (yerel)

describe('ekranTutari — bilinen hiç yokken toplam 0 DEĞİL NaN (paraYaz → "—")', () => {
  it('hiç bilinen yok ama bilinmeyen var → NaN', () => {
    expect(Number.isNaN(ekranTutari({ toplam: 0, bilinen: 0, bilinmeyen: 2 }))).toBe(true);
  });
  it('gerçek 0 (bilinen 1) → 0; kısmi bilinmeyen → bilinen toplam (not ekranda)', () => {
    expect(ekranTutari({ toplam: 0, bilinen: 1, bilinmeyen: 0 })).toBe(0);
    expect(ekranTutari({ toplam: 500, bilinen: 2, bilinmeyen: 1 })).toBe(500);
    expect(ekranTutari({ toplam: 0, bilinen: 0, bilinmeyen: 0 })).toBe(0);
  });
});

describe('yaslandirmaSeviyesi — eşik kovası (0 normal, 1..n eşik sırası)', () => {
  const ESIK = [7, 15, 30];
  it('eşik altı 0; 7→1; 15→2; 30 ve üstü→3', () => {
    expect(yaslandirmaSeviyesi(3, ESIK)).toBe(0);
    expect(yaslandirmaSeviyesi(7, ESIK)).toBe(1);
    expect(yaslandirmaSeviyesi(14, ESIK)).toBe(1);
    expect(yaslandirmaSeviyesi(15, ESIK)).toBe(2);
    expect(yaslandirmaSeviyesi(30, ESIK)).toBe(3);
    expect(yaslandirmaSeviyesi(100, ESIK)).toBe(3);
  });
  it('NaN eşik (boş input) atlanır; eşik yoksa 0', () => {
    expect(yaslandirmaSeviyesi(100, [7, 15, NaN])).toBe(2);
    expect(yaslandirmaSeviyesi(100, [])).toBe(0);
  });
});

describe('tahsilatHatirlatma — açık siparişlerin yaşlandırması ve bakiyesi', () => {
  const ESIK = [7, 15, 30];
  const ACIK = [
    { id: 'a1', customerName: 'Şirin Yapı İnş.', totalPrice: 5000, paid: false, status: 'Delivered', createdAt: '2026-08-01' },
    { id: 'a2', customerName: 'Işık Çelik', totalPrice: 1500, paid: false, status: 'Pending', createdAt: '2026-09-01' },
    { id: 'a3', customerName: 'Ödenmiş', totalPrice: 700, paid: true, status: 'Delivered', createdAt: '2026-08-01' },
    { id: 'a4', customerName: 'İptal', totalPrice: 800, paid: false, status: 'Cancelled', createdAt: '2026-08-01' },
    { id: 'a5', customerName: 'Mikro Faturası', totalPrice: 9000, status: 'Delivered', source: 'mikro-fatura', createdAt: '2026-07-01' },
    { id: 'a6', customerName: 'Mikro Siparişi', totalPrice: 9000, status: 'Pending', source: 'mikro-siparis', createdAt: '2026-07-01' },
    { id: 'a7', customerName: 'Tarihsiz', totalPrice: 400, paid: false, status: 'Pending' },
    { id: 'a8', customerName: 'Bozuk Tarih', totalPrice: 400, paid: false, status: 'Pending', createdAt: 'abc' },
    { id: 'a9', customerName: 'Tutarsız', totalPrice: null, paid: false, status: 'Pending', createdAt: '2026-09-10' },
  ];

  it('boş liste', () => {
    expect(tahsilatHatirlatma([], ESIK, SIMDI)).toEqual({ satirlar: [], kritik: 0, bakiye: { toplam: 0, bilinen: 0, bilinmeyen: 0 }, tarihsiz: 0 });
  });

  it('ödenmiş, iptal ve Mikro kaynaklı (paid yokluğu = bilinmiyor) DIŞARIDA; tarihi çözülemeyen SAYILIR, listeye girmez', () => {
    const r = tahsilatHatirlatma(ACIK, ESIK, SIMDI);
    expect(r.satirlar.map(s => s.id)).toEqual(['a1', 'a2', 'a9']); // gün azalan sırada
    expect(r.tarihsiz).toBe(2);
  });

  it('gün farkı yerel güne göre (gunFarki): 01.08 → 43, 01.09 → 12, 10.09 → 3', () => {
    const r = tahsilatHatirlatma(ACIK, ESIK, SIMDI);
    expect(r.satirlar.map(s => s.gunGecti)).toEqual([43, 12, 3]);
    expect(r.satirlar[0]?.customerName).toBe('Şirin Yapı İnş.'); // orijinal alanlar korunur
  });

  it('dün 23:30 → bugün 00:30 = 1 gün (eski floor(ms) hesabı 0 diyordu — zaman.ts TR 3 saat tuzağı)', () => {
    const r = tahsilatHatirlatma([{ totalPrice: 10, paid: false, status: 'Pending', createdAt: new Date(2026, 8, 12, 23, 30) }], ESIK, new Date(2026, 8, 13, 0, 30));
    expect(r.satirlar[0]?.gunGecti).toBe(1);
  });

  it('kritik = üst eşiği (30) aşanlar; bakiye bilinen toplam + bilinmeyen sayacı (null tutar 0 DEĞİL)', () => {
    const r = tahsilatHatirlatma(ACIK, ESIK, SIMDI);
    expect(r.kritik).toBe(1);
    expect(r.bakiye).toEqual({ toplam: 6500, bilinen: 2, bilinmeyen: 1 });
  });

  it('eşik listesi boş/NaN ise kritik 0 (sayfadaki `days >= NaN` false davranışıyla aynı)', () => {
    expect(tahsilatHatirlatma(ACIK, [], SIMDI).kritik).toBe(0);
    expect(tahsilatHatirlatma(ACIK, [7, 15, NaN], SIMDI).kritik).toBe(0);
  });
});
