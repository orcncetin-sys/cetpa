/**
 * ciroDegisimi.test.ts — Pano ciro kartının değişim rozeti (O4-B2, 08.12.2026).
 * Rozet, kartın rakamıyla AYNI işlevden (`panoCirosu`) hesaplanır: son 30 gün (31 takvim günü, kartın varsayılan aralığı) ve ondan
 * hemen önceki aynı uzunlukta dönem. Sunucu özeti (yalnız `orders.totalPrice`) bu hesaba girmez.
 *   • Mikro faturalı veri: bu dönem = native + Mikro giden fatura; önceki dönem de aynı kural (Mikro türevi sipariş çift sayılmaz);
 *   • önceki dönemde tarihi çözülemeyen kayıt varsa (yarım veri) yüzde üretilmez;
 *   • önceki dönem cirosu 0 ya da bilinmiyorsa yüzde yok.
 */
import { describe, it, expect } from 'vitest';
import { panoCirosu } from './mikroBirlesim';
import { ciroDegisimi } from './ciroDonem';

const BUGUN = new Date(2026, 11, 8, 10, 0, 0);
// Bu dönem: 2026-11-08 … 2026-12-08. Önceki dönem: 2026-10-08 … 2026-11-07.
const BU = '2026-11-20T09:00:00.000Z';
const ONCEKI = '2026-10-20T09:00:00.000Z';

describe('ciroDegisimi — kartla aynı küme', () => {
  it('Mikro faturalı veri: bu dönem kartın panoCirosu rakamı, önceki dönem aynı işlev; yüzde ikisinden', () => {
    const siparisler = [
      { totalPrice: 600, createdAt: BU }, { totalPrice: 400, createdAt: ONCEKI },
      { totalPrice: 9999, createdAt: BU, source: 'mikro-fatura' },   // Mikro türevi: çift sayım, dışarıda
    ];
    const faturalar = [
      { yon: 'giden', tutar: 900, tarih: BU }, { yon: 'giden', tutar: 600, tarih: ONCEKI },
      { yon: 'gelen', tutar: 5000, tarih: BU },   // alış faturası ciro değil
    ];
    const r = ciroDegisimi(siparisler, faturalar, BUGUN);
    expect(r).not.toBeNull();
    expect(r!.bu.toplam).toBe(panoCirosu([siparisler[0]], [faturalar[0]]).tutar.toplam);
    expect(r!.bu.toplam).toBe(1500);
    expect(r!.onceki.toplam).toBe(1000);
    expect(r!.yuzde).toBe(50);
    expect(r!.yon).toBe('artis');
  });

  it('önceki dönemde tarihi çözülemeyen kayıt (yarım veri) → null', () => {
    const r = ciroDegisimi([{ totalPrice: 100, createdAt: BU }, { totalPrice: 100 }], [], BUGUN);
    expect(r).toBeNull();
  });

  it('önceki dönem cirosu 0 → yüzde yok', () => {
    const r = ciroDegisimi([{ totalPrice: 100, createdAt: BU }], [], BUGUN);
    expect(r?.yuzde ?? null).toBeNull();
  });

  it('önceki dönemde tutarı bilinmeyen kayıt varsa yüzde yok (kısmi toplamdan yüzde türetilmez)', () => {
    const r = ciroDegisimi([{ totalPrice: 100, createdAt: BU }, { totalPrice: 50, createdAt: ONCEKI }, { createdAt: ONCEKI }], [], BUGUN);
    expect(r?.yuzde ?? null).toBeNull();
  });

  it('iki dönemin sınırı: 08.11 bu döneme, 07.11 önceki döneme girer', () => {
    const r = ciroDegisimi([
      { totalPrice: 10, createdAt: new Date(2026, 10, 8, 0, 5).toISOString() },
      { totalPrice: 5, createdAt: new Date(2026, 10, 7, 23, 55).toISOString() },
    ], [], BUGUN);
    expect(r?.bu.toplam).toBe(10);
    expect(r?.onceki.toplam).toBe(5);
  });
});
