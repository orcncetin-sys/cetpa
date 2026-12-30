import { describe, it, expect } from 'vitest';
import {
  HUKUK_ACILIYETLERI,
  HUKUK_KATEGORILERI,
  ONAY_DURUMLARI,
  ONAY_GECISLERI,
  ONAY_ONCELIKLERI,
  ONAY_TURLERI,
  kendiTalebineKararVerebilir,
  onayDurumuOku,
  onayGecisiGecerli,
  onayKararRoluMu,
  onayOnceligi,
} from './onayKurali';

const TALEP_EDEN = 'uydurma-uid-1';

describe('onay kümeleri', () => {
  it('durum, öncelik, kategori ve aciliyet kümeleri birebir', () => {
    expect(ONAY_DURUMLARI).toEqual(['pending', 'in_review', 'approved', 'rejected']);
    expect(ONAY_ONCELIKLERI).toEqual(['low', 'medium', 'high']);
    expect(HUKUK_KATEGORILERI).toEqual(['Sözleşme', 'Belge', 'Hukuki', 'Uyum', 'Diğer']);
    expect(HUKUK_ACILIYETLERI).toEqual(['Düşük', 'Orta', 'Yüksek', 'Kritik']);
  });

  it('tür kümesi: ekrandaki yedi tür ve legal', () => {
    expect(ONAY_TURLERI).toEqual([
      'purchase_order', 'inventory_adjustment', 'leave_request', 'expense_request',
      'price_change', 'discount_approval', 'other', 'legal',
    ]);
  });
});

describe('TS1 geçiş tablosu: her hücre', () => {
  const HUCRELER: [string, string, boolean][] = [
    ['pending', 'pending', false],
    ['pending', 'in_review', true],
    ['pending', 'approved', true],
    ['pending', 'rejected', true],
    ['in_review', 'pending', false],
    ['in_review', 'in_review', false],
    ['in_review', 'approved', true],
    ['in_review', 'rejected', true],
    ['approved', 'pending', false],
    ['approved', 'in_review', false],
    ['approved', 'approved', false],
    ['approved', 'rejected', false],
    ['rejected', 'pending', false],
    ['rejected', 'in_review', false],
    ['rejected', 'approved', false],
    ['rejected', 'rejected', false],
  ];

  it('tablo 4 × 4 hücrenin tamamını kapsar', () => {
    expect(HUCRELER).toHaveLength(ONAY_DURUMLARI.length ** 2);
    expect(new Set(HUCRELER.map(([a, b]) => `${a}>${b}`)).size).toBe(HUCRELER.length);
  });

  it.each(HUCRELER)('%s → %s = %s', (onceki, hedef, beklenen) => {
    const durum = ONAY_DURUMLARI.find(d => d === onceki)!; // hücreler kümeden yazıldı
    const yeni = ONAY_DURUMLARI.find(d => d === hedef)!;
    expect(onayGecisiGecerli({ status: durum, requestedByUid: TALEP_EDEN }, yeni)).toBe(beklenen);
    expect(ONAY_GECISLERI[durum].includes(yeni)).toBe(beklenen);
  });
});

describe('eski kayıt kuralı', () => {
  it("'Bekliyor' pending sayılır", () => {
    expect(onayDurumuOku('Bekliyor')).toBe('pending');
    for (const hedef of ['in_review', 'approved', 'rejected'] as const) {
      expect(onayGecisiGecerli({ status: 'Bekliyor', requestedByUid: TALEP_EDEN }, hedef)).toBe(true);
    }
  });

  it('bilinmeyen durumdan hiçbir geçiş yok', () => {
    for (const ham of ['İncelemede', 'Onaylandı', 'Reddedildi', 'bekliyor', 'toString', '__proto__', '', null, undefined, 1]) {
      expect(onayDurumuOku(ham)).toBeNull();
      for (const hedef of ONAY_DURUMLARI) {
        expect(onayGecisiGecerli({ status: ham, requestedByUid: TALEP_EDEN }, hedef)).toBe(false);
      }
    }
  });

  it.each([
    ['Bekliyor', {}],
    ['pending', {}],
    ['pending', { requestedByUid: '' }],
    ['pending', { requestedByUid: null }],
    ['pending', { requestedByUid: 7 }],
    ['in_review', {}],
  ])('talep edeni bilinmeyen kayıtta (%s, %o) yalnız rejected geçerli', (status, ek) => {
    const kayit = { status, ...ek };
    expect(onayGecisiGecerli(kayit, 'rejected')).toBe(true);
    expect(onayGecisiGecerli(kayit, 'approved')).toBe(false);
    expect(onayGecisiGecerli(kayit, 'in_review')).toBe(false);
    expect(onayGecisiGecerli(kayit, 'pending')).toBe(false);
  });

  it('talep edeni bilinmese de sonuçlanmış kayıt değişmez', () => {
    expect(onayGecisiGecerli({ status: 'approved' }, 'rejected')).toBe(false);
    expect(onayGecisiGecerli({ status: 'rejected' }, 'rejected')).toBe(false);
  });
});

describe('kendi talebi kuralı', () => {
  it('karar rolü yalnız Admin ve Manager', () => {
    expect(onayKararRoluMu('Admin')).toBe(true);
    expect(onayKararRoluMu('Manager')).toBe(true);
    for (const rol of ['admin', 'Sales', 'Accounting', '', null, undefined]) {
      expect(onayKararRoluMu(rol)).toBe(false);
    }
  });

  it('Müdür kendi talebine karar veremez (başka yetkili olmasa da)', () => {
    expect(kendiTalebineKararVerebilir({ rol: 'Manager', talepEdenMi: true, baskaYetkiliSayisi: 0 })).toBe(false);
    expect(kendiTalebineKararVerebilir({ rol: 'Manager', talepEdenMi: true, baskaYetkiliSayisi: 2 })).toBe(false);
  });

  it('Yönetici kendi talebine, başka yetkili yoksa karar verir', () => {
    expect(kendiTalebineKararVerebilir({ rol: 'Admin', talepEdenMi: true, baskaYetkiliSayisi: 0 })).toBe(true);
  });

  it('Yönetici kendi talebine, başka yetkili varsa karar veremez', () => {
    expect(kendiTalebineKararVerebilir({ rol: 'Admin', talepEdenMi: true, baskaYetkiliSayisi: 1 })).toBe(false);
  });

  it('başkasının talebinde kural engellemez', () => {
    expect(kendiTalebineKararVerebilir({ rol: 'Manager', talepEdenMi: false, baskaYetkiliSayisi: 3 })).toBe(true);
    expect(kendiTalebineKararVerebilir({ rol: 'Admin', talepEdenMi: false, baskaYetkiliSayisi: 3 })).toBe(true);
  });

  it('sayım okunamadıysa ya da rol yetkisizse kendi talebi kapalı', () => {
    expect(kendiTalebineKararVerebilir({ rol: 'Admin', talepEdenMi: true, baskaYetkiliSayisi: NaN })).toBe(false);
    expect(kendiTalebineKararVerebilir({ rol: 'Sales', talepEdenMi: true, baskaYetkiliSayisi: 0 })).toBe(false);
  });
});

describe('priority türetimi', () => {
  it.each([
    ['Düşük', 'low'],
    ['Orta', 'medium'],
    ['Yüksek', 'high'],
    ['Kritik', 'high'],
  ] as const)('legal: %s → %s', (aciliyet, beklenen) => {
    expect(onayOnceligi('legal', aciliyet)).toBe(beklenen);
  });

  it('öbür türlerde aciliyete bakılmadan medium', () => {
    for (const tur of ONAY_TURLERI.filter(t => t !== 'legal')) {
      expect(onayOnceligi(tur)).toBe('medium');
      expect(onayOnceligi(tur, 'Kritik')).toBe('medium');
    }
  });
});
