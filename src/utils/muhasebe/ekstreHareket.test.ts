/**
 * ekstreHareket.test.ts — banka ekstresinden gelen hareketlerin saf hesapları (işaret, gün sınırı, kapsam, tarihteki bakiye,
 * sıra). Bütün veri uydurmadır.
 */
import { describe, it, expect } from 'vitest';
import {
  isaretliTutar, gunSinirlari, ekstreKapsami, tarihtekiBakiye, hareketSirasi, gorunenBakiyeler, type EkstreHareketGirdisi,
} from './ekstreHareket';

/** İşaretli tutar + işlem sonrası bakiye ile ekstre satırı. */
const s = (tutar: number, bakiye: number, ek: EkstreHareketGirdisi = {}): EkstreHareketGirdisi => ({
  date: '2026-03-02', amount: tutar, type: tutar < 0 ? 'debit' : 'credit', balance: bakiye, source: 'import', ...ek,
});
const YOK = { bas: null, son: null };

describe('isaretliTutar', () => {
  it('işaretli borç eksi kalır', () => expect(isaretliTutar({ type: 'debit', amount: -50 })).toBe(-50));
  it('mutlak yazılmış borç eksiye çevrilir', () => expect(isaretliTutar({ type: 'debit', amount: 50 })).toBe(-50));
  it('alacak artıdır', () => {
    expect(isaretliTutar({ type: 'credit', amount: 50 })).toBe(50);
    expect(isaretliTutar({ type: 'credit', amount: -50 })).toBe(50);
  });
  it('bozuk tutar bilinmiyor', () => {
    for (const amount of [NaN, Infinity, null, undefined, '50']) expect(isaretliTutar({ type: 'debit', amount })).toBeNull();
  });
  it('bilinmeyen tür bilinmiyor', () => {
    expect(isaretliTutar({ type: 'transfer', amount: 5 })).toBeNull();
    expect(isaretliTutar({ amount: 5 })).toBeNull();
  });
});

describe('gunSinirlari', () => {
  it('tek satır', () => expect(gunSinirlari([s(100, 1100)])).toEqual({ bas: 1000, son: 1100 }));

  it('karışık sırayla üç satır, daySeq yok (bağlantı yolu)', () => {
    expect(gunSinirlari([s(30, 1110), s(100, 1100), s(-20, 1080)])).toEqual({ bas: 1000, son: 1110 });
  });

  it('gönder → iptal → yeniden gönder günü daySeq ile (sıra yolu)', () => {
    const gun = [s(-40, 960, { daySeq: 2 }), s(-40, 960, { daySeq: 0 }), s(40, 1000, { daySeq: 1 })];
    expect(gunSinirlari(gun)).toEqual({ bas: 1000, son: 960 });
  });

  it('aynı gün daySeq olmadan da bağlantı yolu doğru', () => {
    expect(gunSinirlari([s(-40, 960), s(-40, 960), s(40, 1000)])).toEqual({ bas: 1000, son: 960 });
  });

  it('kendi üstüne kapanan gün: daySeq ile doğru, daySeq olmadan bilinmiyor', () => {
    expect(gunSinirlari([s(-40, 960, { daySeq: 0 }), s(40, 1000, { daySeq: 1 })])).toEqual({ bas: 1000, son: 1000 });
    expect(gunSinirlari([s(-40, 960), s(40, 1000)])).toEqual(YOK);
  });

  it('daySeq yinelenen kapanan gün bilinmiyor', () => {
    expect(gunSinirlari([s(-40, 960, { daySeq: 0 }), s(40, 1000, { daySeq: 0 })])).toEqual(YOK);
  });

  it('daySeq tam ve benzersiz ama zincir kırık: bilinmiyor, bağlantı yolunun sonucu dönmez', () => {
    // A=100 → B=200 (daySeq 0), C=50 → A=100 (daySeq 1): bağlantı yolu (C, B) verirdi.
    expect(gunSinirlari([s(100, 200, { daySeq: 0 }), s(50, 100, { daySeq: 1 })])).toEqual(YOK);
  });

  it('daySeq tam ama sıra zincire aykırı: bilinmiyor (sıranın uçları dönmez)', () => {
    expect(gunSinirlari([s(100, 1100, { daySeq: 1 }), s(30, 1130, { daySeq: 0 })])).toEqual(YOK);
  });

  it('iki yüklemeden gelen ve daySeq kesintisiz süren gün', () => {
    const gun = [
      s(10, 1010, { daySeq: 0, importBatch: 'p1' }), s(10, 1020, { daySeq: 1, importBatch: 'p1' }),
      s(-30, 990, { daySeq: 2, importBatch: 'p1' }), s(10, 1000, { daySeq: 3, importBatch: 'p2' }),
      s(5, 1005, { daySeq: 4, importBatch: 'p2' }),
    ];
    expect(gunSinirlari(gun)).toEqual({ bas: 1000, son: 1005 });
  });

  it('ayrık parçalı gün bilinmiyor (A→B ile C↔D)', () => {
    expect(gunSinirlari([s(100, 200), s(10, 510), s(-10, 500)])).toEqual(YOK);
  });

  it('A→B ile A→C bilinmiyor', () => expect(gunSinirlari([s(100, 200), s(200, 300)])).toEqual(YOK));

  it('iki başlangıç ve iki bitiş değeri olan gün bilinmiyor', () => {
    expect(gunSinirlari([s(100, 200), s(100, 200)])).toEqual(YOK);
  });

  it('bakiyesiz ve tutarı bilinmeyen satır hesaba girmez', () => {
    const gun = [s(100, 1100, { daySeq: 0 }), s(5, 0, { balance: undefined }), s(5, 7, { type: 'x' })];
    expect(gunSinirlari(gun)).toEqual({ bas: 1000, son: 1100 });
    expect(gunSinirlari([s(5, 0, { balance: null })])).toEqual(YOK);
    expect(gunSinirlari([])).toEqual(YOK);
  });

  it('kuruş tam sayısıyla eşleşir (0,1 + 0,2 türü tutarlar)', () => {
    expect(gunSinirlari([s(0.1, 0.1, { daySeq: 0 }), s(0.2, 0.3, { daySeq: 1 })])).toEqual({ bas: 0, son: 0.3 });
    expect(gunSinirlari([s(0.2, 0.3), s(0.1, 0.1)])).toEqual({ bas: 0, son: 0.3 });
  });
});

const g = (date: string, tutar: number, bakiye: number, ek: EkstreHareketGirdisi = {}) => s(tutar, bakiye, { date, daySeq: 0, ...ek });

describe('ekstreKapsami', () => {
  it('kopuksuz iki gün', () => {
    expect(ekstreKapsami([g('2026-03-03', -50, 1050), g('2026-03-02', 100, 1100)])).toEqual({
      adet: 2, ilkTarih: '2026-03-02', sonTarih: '2026-03-03', sonBakiye: 1050, eksikDonemler: [],
    });
  });
  it('arada hareketsiz günler olan kopuksuz iki gün', () => {
    expect(ekstreKapsami([g('2026-03-02', 100, 1100), g('2026-03-09', -50, 1050)]).eksikDonemler).toEqual([]);
  });
  it('bir eksik dönem', () => {
    expect(ekstreKapsami([g('2026-03-02', 100, 1100), g('2026-03-09', -50, 850)]).eksikDonemler)
      .toEqual([{ onceki: '2026-03-02', sonraki: '2026-03-09' }]);
  });
  it('sınırı bilinmeyen günde kopukluk sayılmaz', () => {
    const k = ekstreKapsami([
      g('2026-03-02', 100, 1100),
      s(-40, 460, { date: '2026-03-03' }), s(40, 500, { date: '2026-03-03' }),
    ]);
    expect(k.eksikDonemler).toEqual([]);
    expect(k.sonBakiye).toBeNull();
    expect(k.adet).toBe(3);
  });
  it('eksik dönemin içine düşen bakiyesiz elle satır eksik dönemi gizlemez; Mikro satırı sayılmaz', () => {
    const k = ekstreKapsami([
      g('2026-03-02', 100, 1100),
      g('2026-03-05', 10, 0, { balance: undefined, source: 'manual' }),
      g('2026-03-06', 10, 9999, { source: 'mikro' }),
      g('2026-03-09', -50, 850),
    ]);
    expect(k.adet).toBe(2);
    expect(k.eksikDonemler).toEqual([{ onceki: '2026-03-02', sonraki: '2026-03-09' }]);
  });
  it('bakiyesiz `import` satırı `adet`\'e ve ilk / son tarihe girmez', () => {
    const k = ekstreKapsami([
      s(10, 0, { date: '2026-03-01', balance: undefined }),
      s(100, 1100, { date: '2026-03-02' }),
      s(10, 0, { date: '2026-03-09', balance: null }),
    ]);
    expect([k.adet, k.ilkTarih, k.sonTarih]).toEqual([1, '2026-03-02', '2026-03-02']);
  });
  it('boş girdi', () => {
    expect(ekstreKapsami([])).toEqual({ adet: 0, ilkTarih: null, sonTarih: null, sonBakiye: null, eksikDonemler: [] });
  });
});

describe('tarihtekiBakiye', () => {
  const satirlar = [g('2026-03-02', 100, 1100), g('2026-03-05', -50, 1050), g('2026-03-10', 20, 920)];
  it('ekstrenin öncesi', () => expect(tarihtekiBakiye(satirlar, '2026-03-01')).toEqual({ durum: 'oncesi' }));
  it('tam hareket günü biliniyor', () => {
    expect(tarihtekiBakiye(satirlar, '2026-03-02')).toEqual({ durum: 'biliniyor', bakiye: 1100, sonHareket: '2026-03-02' });
  });
  it('arada kopukluk yoksa biliniyor', () => {
    expect(tarihtekiBakiye(satirlar, '2026-03-04')).toEqual({ durum: 'biliniyor', bakiye: 1100, sonHareket: '2026-03-02' });
  });
  it('eksik dönemin içi', () => {
    expect(tarihtekiBakiye(satirlar, '2026-03-07')).toEqual({ durum: 'eksik-donem', onceki: '2026-03-05', sonraki: '2026-03-10' });
  });
  it('son günden sonrası biliniyor', () => {
    expect(tarihtekiBakiye(satirlar, '2026-04-01')).toEqual({ durum: 'biliniyor', bakiye: 920, sonHareket: '2026-03-10' });
  });
  const kapanan = (date: string) => [s(-40, 960, { date }), s(40, 1000, { date })];
  it('sonraki günün başı bilinmiyorsa bilinmiyor', () => {
    expect(tarihtekiBakiye([g('2026-03-02', 100, 1100), ...kapanan('2026-03-05')], '2026-03-03')).toEqual({ durum: 'bilinmiyor' });
  });
  it('önceki günün sonu bilinmiyorsa bilinmiyor', () => {
    expect(tarihtekiBakiye([...kapanan('2026-03-02'), g('2026-03-05', 1, 1001)], '2026-03-03')).toEqual({ durum: 'bilinmiyor' });
  });
  it('hareket gününün sonu bilinmiyorsa bilinmiyor', () => {
    expect(tarihtekiBakiye(kapanan('2026-03-02'), '2026-03-02')).toEqual({ durum: 'bilinmiyor' });
  });
  it('ekstre olmayan satır hareketli gün sayılmaz', () => {
    const elle = g('2026-02-01', 5, 5, { source: 'manual' });
    expect(tarihtekiBakiye([elle, ...satirlar], '2026-02-15')).toEqual({ durum: 'oncesi' });
  });
});

describe('hareketSirasi', () => {
  it('tarih azalan, aynı günde daySeq azalan, daySeq olmayan sonda, eşitlikte girdi sırası', () => {
    const girdi = [
      { id: 'a', date: '2026-03-01', daySeq: 5 }, { id: 'b', date: '2026-03-02' }, { id: 'c', date: '2026-03-02', daySeq: 0 },
      { id: 'd', date: '2026-03-02', daySeq: 1 }, { id: 'e', date: '2026-03-02' }, { id: 'f' },
    ];
    expect([...girdi].sort(hareketSirasi).map(x => x.id)).toEqual(['d', 'c', 'b', 'e', 'a', 'f']);
  });
});

// Şartname «Muhasebe · Banka & Kasa bakiyesi ekstreden» BK1: görünen bakiye dört durumdan biridir; sıra bağlayıcıdır.
describe('gorunenBakiyeler', () => {
  const satir = (accountId: string, tutar: number, bakiye: number, ek: Record<string, unknown> = {}) =>
    ({ ...s(tutar, bakiye), accountId, currency: 'TRY', ...ek });
  const hesap = { id: 'a', currency: 'TRY', balance: 10 };
  const bir = (h: { id: string; currency?: unknown; balance?: number | null }, t: Parameters<typeof gorunenBakiyeler>[1]) =>
    gorunenBakiyeler([h], t).get(h.id);

  it('ekstre satırı olmayan farklı birimli satır ekstreli hesabın bakiyesini etkilemez', () => {
    const t = [satir('a', 100, 1100), satir('a', 5, 9, { source: 'mikro', currency: 'USD' })];
    expect(bir(hesap, t)).toEqual({ kaynak: 'ekstre', bakiye: 1100, tarih: '2026-03-02' });
  });
  it('1: ekstre satırı yok → kayıttaki bakiye; Mikro / elle satır ve bakiyesiz satır ekstre satırı sayılmaz', () => {
    const t = [
      satir('a', 100, 1100, { source: 'mikro' }),
      satir('a', 100, 1200, { source: undefined }),
      { accountId: 'a', date: '2026-03-02', amount: 5, type: 'credit', source: 'import', currency: 'USD' },
    ];
    expect(bir(hesap, t)).toEqual({ kaynak: 'kayit', bakiye: 10 });
    expect(bir({ id: 'a', currency: 'TRY' }, [])).toEqual({ kaynak: 'kayit', bakiye: null });
    expect(bir({ id: 'a', currency: 'TRY', balance: null }, [])).toEqual({ kaynak: 'kayit', bakiye: null });
  });
  it('1: ekstresiz ve birimsiz hesap da kayıttan okunur', () => {
    expect(bir({ id: 'a', balance: 7 }, [])).toEqual({ kaynak: 'kayit', bakiye: 7 });
  });
  it('2: ekstre bakiyesi ve son hareket tarihi', () => {
    const t = [satir('a', 100, 1100), satir('a', 50, 1150, { date: '2026-03-05' })];
    expect(bir(hesap, t)).toEqual({ kaynak: 'ekstre', bakiye: 1150, tarih: '2026-03-05' });
  });
  it('3: son bakiye belirlenemiyor → bilinmiyor; kayıttaki bakiyeye düşülmez', () => {
    expect(bir(hesap, [satir('a', 100, 1100), satir('a', 100, 5000)])).toEqual({ kaynak: 'ekstre-belirsiz', bakiye: null });
  });
  it('4: satırlardan birinin birimi farklı ya da yok; hesabın birimi yok', () => {
    const uyusmuyor = { kaynak: 'birim-uyusmuyor', bakiye: null };
    expect(bir(hesap, [satir('a', 100, 1100), satir('a', 50, 1150, { date: '2026-03-05', currency: 'USD' })])).toEqual(uyusmuyor);
    expect(bir(hesap, [satir('a', 100, 1100, { currency: undefined })])).toEqual(uyusmuyor);
    expect(bir({ id: 'a', balance: 10 }, [satir('a', 100, 1100)])).toEqual(uyusmuyor);
    expect(bir({ id: 'a', balance: 10 }, [satir('a', 100, 1100, { currency: undefined })])).toEqual(uyusmuyor);
  });
  it('sıra: birim farklı ve zincir kopuk → «birim-uyusmuyor»', () => {
    const t = [satir('a', 100, 1100, { currency: 'USD' }), satir('a', 100, 5000, { currency: 'USD' })];
    expect(bir(hesap, t)?.kaynak).toBe('birim-uyusmuyor');
  });
  it('başka hesabın satırı karışmaz; her hesap için bir sonuç; girdi değişmez', () => {
    const hesaplar = [hesap, { id: 'b', currency: 'TRY', balance: 20 }];
    const t = [satir('b', 100, 2100), satir('yok', 100, 9000, { currency: 'USD' })];
    const once = structuredClone({ hesaplar, t });
    const sonuc = gorunenBakiyeler(hesaplar, t);
    expect(sonuc.get('a')).toEqual({ kaynak: 'kayit', bakiye: 10 });
    expect(sonuc.get('b')).toEqual({ kaynak: 'ekstre', bakiye: 2100, tarih: '2026-03-02' });
    expect(sonuc.size).toBe(2);
    expect({ hesaplar, t }).toEqual(once);
  });
});
