/**
 * satinAlmaDurumu.test.ts — satın alma siparişi durum kuralları (şartname onay C2 § 1.1 SD2, SD4). Veriler uydurmadır.
 */
import { describe, it, expect } from 'vitest';
import {
  SIPARIS_ACAN_ROLLER, acikTaahhut, tedarikciyeGecildi, duzenlenebilir, gorunenDurum, iptalEdilebilir, oncekiDurum, onayliMi, sonrakiDurum,
} from './satinAlmaDurumu';

const DURUMLAR = ['Taslak', 'Beklemede', 'Sipariş Edildi', 'Teslim Alındı', 'İptal Edildi'] as const;
const BAGLAR = [undefined, 'pending', 'in_review', 'approved', 'rejected', 'cancelled'] as const;
type Durum = typeof DURUMLAR[number];
type Bag = typeof BAGLAR[number];
const siparis = (status: Durum, durum: Bag) => ({ status, ...(durum ? { onay: { talepId: 't-1', durum } } : {}) });

/** Bozuk ya da eksik kayıtlar: hiçbir kural bunlarda fırlatmaz. */
const BOZUK: unknown[] = [
  undefined, null, {}, { status: 5 }, { status: 'Bilinmeyen' }, { onay: null }, { onay: 'approved' },
  { status: 'Taslak', onay: 'pending' }, { status: 'Taslak', onay: {} }, { status: 'Beklemede', onay: { durum: 7 } },
];

describe('SIPARIS_ACAN_ROLLER', () => {
  it('Yönetici, Müdür, Satın Alma, Lojistik', () => {
    expect([...SIPARIS_ACAN_ROLLER]).toEqual(['Admin', 'Manager', 'Purchasing', 'Logistics']);
  });
});

describe('gorunenDurum — SD2 tablosunun her satırı', () => {
  it.each([
    ['Taslak', undefined, 'taslak'],
    ['Beklemede', undefined, 'taslak'],
    ['Taslak', 'pending', 'onayBekliyor'],
    ['Taslak', 'in_review', 'incelemede'],
    ['Beklemede', 'approved', 'onaylandi'],
    ['Sipariş Edildi', 'approved', 'siparisEdildi'],
    ['Teslim Alındı', undefined, 'teslimAlindi'],
    ['Teslim Alındı', 'approved', 'teslimAlindi'],
    ['Teslim Alındı', 'pending', 'teslimAlindi'],
    ['İptal Edildi', 'rejected', 'reddedildi'],
    ['İptal Edildi', undefined, 'iptal'],
    ['İptal Edildi', 'cancelled', 'iptal'],
    ['İptal Edildi', 'approved', 'iptal'],
    ['Sipariş Edildi', undefined, 'diger'],
    ['Sipariş Edildi', 'pending', 'diger'],
    ['Beklemede', 'pending', 'diger'],
    ['Beklemede', 'rejected', 'diger'],
    ['Taslak', 'approved', 'diger'],
    ['Taslak', 'rejected', 'diger'],
    ['Taslak', 'cancelled', 'diger'],
  ] as const)('%s + %s → %s', (status, durum, beklenen) => {
    expect(gorunenDurum(siparis(status, durum))).toBe(beklenen);
  });

  it('null onay «onay yok» sayılır', () => {
    expect(gorunenDurum({ status: 'Taslak', onay: null })).toBe('taslak');
  });

  it('tanınmayan bağ biçimi ve bilinmeyen durum «diger»', () => {
    expect(gorunenDurum({ status: 'Taslak', onay: {} })).toBe('diger');
    expect(gorunenDurum({ status: 'Taslak', onay: 'pending' })).toBe('diger');
    expect(gorunenDurum({ status: 'Bilinmeyen' })).toBe('diger');
    expect(gorunenDurum({})).toBe('diger');
    expect(gorunenDurum(null)).toBe('diger');
  });
});

/** Bütün `status` × `onay.durum` birleşimlerinde kuralın `true` / değer döndürdükleri. */
const tumu = () => DURUMLAR.flatMap(s => BAGLAR.map(b => [s, b] as const));
const secilen = (kural: (k: ReturnType<typeof siparis>) => boolean) =>
  tumu().filter(([s, b]) => kural(siparis(s, b))).map(([s, b]) => `${s}|${b ?? '-'}`);
const butunBaglar = (s: Durum) => BAGLAR.map(b => `${s}|${b ?? '-'}`);

describe('kurallar — bütün birleşimler', () => {
  it('duzenlenebilir: bağsız Taslak / Beklemede, onayda bekleyen Taslak, her İptal Edildi', () => {
    expect(secilen(duzenlenebilir)).toEqual([
      'Taslak|-', 'Taslak|pending', 'Taslak|in_review', 'Beklemede|-', ...butunBaglar('İptal Edildi'),
    ]);
  });

  it('onayliMi: bağ approved ve durum Beklemede / Sipariş Edildi / Teslim Alındı; İptal Edildi onaylı sayılmaz', () => {
    expect(secilen(onayliMi)).toEqual(['Beklemede|approved', 'Sipariş Edildi|approved', 'Teslim Alındı|approved']);
    expect(onayliMi(siparis('İptal Edildi', 'approved'))).toBe(false);
  });

  it('sonrakiDurum: yalnız onaylı Beklemede ve Sipariş Edildi ilerler', () => {
    expect(secilen(s => sonrakiDurum(s) !== null)).toEqual(['Beklemede|approved', 'Sipariş Edildi|approved']);
    expect(sonrakiDurum(siparis('Beklemede', 'approved'))).toBe('Sipariş Edildi');
    expect(sonrakiDurum(siparis('Sipariş Edildi', 'approved'))).toBe('Teslim Alındı');
  });

  it('iptalEdilebilir: açık durumlar (bağa bakılmaz)', () => {
    expect(secilen(iptalEdilebilir)).toEqual([
      ...butunBaglar('Taslak'), ...butunBaglar('Beklemede'), ...butunBaglar('Sipariş Edildi'),
    ]);
  });
});

describe('eksik / bozuk kayıt', () => {
  it('hiçbir işlev fırlatmaz; ilerletilemez ve onaylı sayılmaz', () => {
    for (const ham of BOZUK) {
      const s = ham as Parameters<typeof gorunenDurum>[0];
      expect(() => gorunenDurum(s)).not.toThrow();
      expect(sonrakiDurum(s)).toBeNull();
      expect(onayliMi(s)).toBe(false);
      expect(typeof duzenlenebilir(s)).toBe('boolean');
      expect(typeof iptalEdilebilir(s)).toBe('boolean');
    }
  });

  it('tanınmayan bağ taşıyan kayıt düzenlenemez', () => {
    expect(duzenlenebilir({ status: 'Taslak', onay: {} })).toBe(false);
    expect(duzenlenebilir({ status: 'Beklemede', onay: 'approved' })).toBe(false);
    expect(duzenlenebilir(null)).toBe(false);
    expect(iptalEdilebilir(null)).toBe(false);
  });
});

describe('oncekiDurum — bir adım geri (GA1)', () => {
  const teslim = (ek: Record<string, unknown> = {}) => ({ ...siparis('Teslim Alındı', 'approved'), receivedApplied: true, stokGirisi: [], ...ek });

  it('onaylı «Sipariş Edildi» → «Beklemede»', () => {
    expect(oncekiDurum(siparis('Sipariş Edildi', 'approved'))).toBe('Beklemede');
  });
  it('onaylı ve stok girişi kayıtlı «Teslim Alındı» → «Sipariş Edildi» (boş dizi de kayıttır)', () => {
    expect(oncekiDurum(teslim())).toBe('Sipariş Edildi');
    expect(oncekiDurum(teslim({ stokGirisi: [{ productId: 'k', miktar: 1, hareketId: 'h' }] }))).toBe('Sipariş Edildi');
  });
  it('stok girişi kaydı olmayan eski teslim geri alınamaz', () => {
    for (const ek of [{ receivedApplied: undefined }, { receivedApplied: false }, { receivedApplied: 'true' }, { stokGirisi: undefined }, { stokGirisi: null }, { stokGirisi: {} }]) {
      expect(oncekiDurum(teslim(ek)), JSON.stringify(ek)).toBeNull();
    }
  });
  it('onay bağı olmayan ya da onaylı olmayan kayıt geri alınamaz', () => {
    for (const bag of BAGLAR.filter(b => b !== 'approved')) {
      expect(oncekiDurum(siparis('Sipariş Edildi', bag)), String(bag)).toBeNull();
      expect(oncekiDurum({ ...siparis('Teslim Alındı', bag), receivedApplied: true, stokGirisi: [] }), String(bag)).toBeNull();
    }
  });
  it('öbür durumlar ve bozuk kayıt: null, fırlatmaz', () => {
    for (const d of ['Taslak', 'Beklemede', 'İptal Edildi'] as const) expect(oncekiDurum(siparis(d, 'approved')), d).toBeNull();
    for (const ham of BOZUK) expect(oncekiDurum(ham as Parameters<typeof oncekiDurum>[0])).toBeNull();
  });
});

describe('tedarikciyeGecildi / acikTaahhut — yalnız saklanan durum (SS1, SS2)', () => {
  it.each<[unknown, boolean, boolean]>([
    ['Taslak', false, false], ['Beklemede', false, false], ['Sipariş Edildi', true, true], ['Teslim Alındı', true, false],
    ['İptal Edildi', false, false], ['Onaylandı', false, false], ['Bilinmeyen', false, false], [undefined, false, false],
  ])('%s: geçildi=%s, açık=%s (onay bağı sonucu değiştirmez)', (status, gecildi, acik) => {
    for (const bag of BAGLAR) {
      const s = { status, ...(bag ? { onay: { talepId: 't-1', durum: bag } } : {}) };
      expect(tedarikciyeGecildi(s)).toBe(gecildi);
      expect(acikTaahhut(s)).toBe(acik);
    }
  });
  it('alan yok ya da kayıt yok: ikisi de yanlış, fırlatmaz', () => {
    for (const s of [undefined, null, {}]) {
      expect(tedarikciyeGecildi(s)).toBe(false);
      expect(acikTaahhut(s)).toBe(false);
    }
  });
});
