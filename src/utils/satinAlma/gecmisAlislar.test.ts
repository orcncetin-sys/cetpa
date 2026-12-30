/**
 * gecmisAlislar.test.ts — Satın Alma «geçmiş alışlar» (şartname satin-alma-gecmis-alislar v2.1, GA1 / GA2 / GA4). ÖNCE YAZILDI.
 *
 * Kanca: `mapMikroFatura`'nın `evrakTuru` ve `iade` alanları. Türetme: faturadan salt okunur satır. Yardımcı: `siparisListedeMi`.
 * Veri uydurmadır.
 */
import { describe, it, expect } from 'vitest';
import { renderHook } from '@testing-library/react';
import { mapMikroFatura, useCariAdMap, type MikroFatura } from '../../hooks/useMikroFaturalar';
import { gecmisAlislar, siparisListedeMi } from './gecmisAlislar';

const ham = (ek: Record<string, unknown> = {}): Record<string, unknown> => ({
  cha_kod: 'ORNEK-CARI-1', cha_tarihi: '2026-03-14T00:00:00', cha_meblag: 1200, cha_evrakno_seri: '', cha_evrakno_sira: 7,
  cha_tip: 1, cha_evrak_tip: 0, cha_cinsi: 6, ...ek,
});

describe('kanca — `evrakTuru` ve `iade` (GA1)', () => {
  it.each<[string, Record<string, unknown>, 'satis' | 'alis' | null]>([
    ['evrak 0 + cinsi 6 → alış', { cha_evrak_tip: 0, cha_cinsi: 6 }, 'alis'],
    ['evrak 63 → satış', { cha_evrak_tip: 63, cha_cinsi: 0 }, 'satis'],
    ['evrak 0 + cinsi 8 → fatura sayılmaz', { cha_evrak_tip: 0, cha_cinsi: 8 }, null],
    ['evrak tipi olmayan belge', { cha_evrak_tip: undefined, cha_cinsi: 6 }, null],
    ['metin tipli alanlar', { cha_evrak_tip: ' 0', cha_cinsi: '6' }, 'alis'],
    ['metin tipli satış', { cha_evrak_tip: '63' }, 'satis'],
  ])('%s', (_ad, ek, beklenen) => {
    expect(mapMikroFatura('f1', ham(ek)).evrakTuru).toBe(beklenen);
  });

  it.each<[string, unknown, boolean]>([
    ['1 → iade', 1, true],
    ['metin «1» → iade', '1', true],
    ['0 → iade değil', 0, false],
    ['metin «0» → iade değil', '0', false],
    ['alan yok → iade değil', undefined, false],
    ['boş (null) → iade değil', null, false],
  ])('cha_normal_Iade %s', (_ad, deger, beklenen) => {
    expect(mapMikroFatura('f1', ham({ cha_normal_Iade: deger })).iade).toBe(beklenen);
  });
});

/** Tam okunan alış faturası — öteki örnekler bunun üstüne yazar. */
const alis = (ek: Record<string, unknown> = {}, id = 'f1'): MikroFatura => mapMikroFatura(id, ham(ek));
const ADLAR: ReadonlyMap<string, string> = new Map([['ORNEK-CARI-1', 'Örnek Yapı']]);
const kimlikler = (faturalar: MikroFatura[]) => gecmisAlislar(faturalar, ADLAR).map(s => s.id);

describe('türetme — hangi fatura geçmiş alıştır (GA1 / GA2)', () => {
  it('yalnız `alis` evrakı: satış evrakı (cha_tip 1 olsa da), evrak tipsiz ve hizmet faturası GİRMEZ', () => {
    expect(kimlikler([
      alis({}, 'alis'),
      alis({ cha_evrak_tip: 63, cha_tip: 1 }, 'satis-yonu-gelen'),
      alis({ cha_evrak_tip: undefined }, 'evrak-tipsiz'),
      alis({ cha_cinsi: 8 }, 'hizmet'),
    ])).toEqual(['alis']);
  });

  it('iade işaretli alış evrakı GİRMEZ', () => {
    expect(kimlikler([alis({ cha_normal_Iade: 1 }, 'iade'), alis({ cha_normal_Iade: 0 }, 'normal')])).toEqual(['normal']);
  });
});

describe('türetme — satır modeli', () => {
  it('kimlik, numara, belge no, tedarikçi adı, cari kodu, tarih ve tutar', () => {
    const f = alis({ cha_evrakno_seri: 'A', cha_belge_no: 'ORN2026000000001' });
    const [s] = gecmisAlislar([f], ADLAR);
    expect(s).toStrictEqual({
      id: 'f1', numara: 'A-7', belgeNo: 'ORN2026000000001', tedarikci: 'Örnek Yapı', cariKod: 'ORNEK-CARI-1',
      tarih: '2026-03-14', tutar: 1200,
      fatura: { ...f, musteri: 'Örnek Yapı', belgeNo: 'ORN2026000000001' },
    });
  });

  it('tutar bilinmiyorsa alan YOK (0 basılmaz); pencere nesnesindeki NaN aynen kalır', () => {
    const [s] = gecmisAlislar([alis({ cha_meblag: null })], ADLAR);
    expect(Object.keys(s)).not.toContain('tutar');
    expect(Number.isNaN(s.fatura.tutar)).toBe(true);
  });

  it('meşru 0 tutar yazılır', () => {
    expect(gecmisAlislar([alis({ cha_meblag: 0 })], ADLAR)[0].tutar).toBe(0);
  });

  it('pencere nesnesi faturanın bütün alanlarını, çözülen adı ve `belgeNo` anahtarını taşır (belge no yokken de)', () => {
    const f = alis();
    const [s] = gecmisAlislar([f], ADLAR);
    expect(s.fatura).toStrictEqual({ ...f, musteri: 'Örnek Yapı', belgeNo: undefined });
    expect(Object.keys(s.fatura)).toContain('belgeNo');
  });

  it('girdi dizisi ve faturalar değişmez', () => {
    // Sırasız girdi (orta, yeni, eski): yerinde sıralayan türetme hangi yöne sıralarsa sıralasın diziyi değiştirirdi.
    const girdi = [alis({ cha_tarihi: '2026-03-01' }, 'orta'), alis({ cha_tarihi: '2026-05-01' }, 'yeni'), alis({ cha_tarihi: '2026-01-01' }, 'eski')];
    const once = structuredClone(girdi);
    gecmisAlislar(girdi, ADLAR);
    expect(girdi).toStrictEqual(once);
  });
});

describe('türetme — tedarikçi adı', () => {
  const adHaritasi = (cariler: Array<Record<string, unknown>>) => renderHook(() => useCariAdMap(cariler)).result.current;

  it('tedarikçi tipli carinin adı basılır', () => {
    const harita = adHaritasi([{ mikroCariKod: 'ORNEK-CARI-1', type: 'supplier', company: 'Örnek Tedarik', name: 'Örnek Yetkili' }]);
    expect(gecmisAlislar([alis()], harita)[0].tedarikci).toBe('Örnek Tedarik');
  });

  it('yalnız şirket adı dolu cari', () => {
    const harita = adHaritasi([{ mikroCariKod: 'ORNEK-CARI-1', company: 'Örnek Şirket' }]);
    expect(gecmisAlislar([alis()], harita)[0].tedarikci).toBe('Örnek Şirket');
  });

  it.each<[string, ReadonlyMap<string, string>]>([
    ['haritada yok', new Map()],
    ['ad boş', new Map([['ORNEK-CARI-1', '  ']])],
    ['ad «—»', new Map([['ORNEK-CARI-1', '—']])],
  ])('%s → cari kodu', (_ad, harita) => {
    expect(gecmisAlislar([alis()], harita)[0].tedarikci).toBe('ORNEK-CARI-1');
  });

  it('cari kodu da boşsa «—»', () => {
    expect(gecmisAlislar([alis({ cha_kod: '' })], ADLAR)[0].tedarikci).toBe('—');
  });
});

describe('türetme — sıra', () => {
  it('tarih yeniden eskiye; eşit tarihte numara büyükten küçüğe (sayısal); tarihsiz satır sonda', () => {
    expect(kimlikler([
      alis({ cha_tarihi: '', cha_evrakno_sira: 99 }, 'tarihsiz'),
      alis({ cha_tarihi: '2026-02-01', cha_evrakno_sira: 9 }, 'esit-9'),
      alis({ cha_tarihi: '2025-12-31', cha_evrakno_sira: 50 }, 'eski'),
      alis({ cha_tarihi: '2026-02-01', cha_evrakno_sira: 10 }, 'esit-10'),
      alis({ cha_tarihi: '2026-03-01', cha_evrakno_sira: 1 }, 'yeni'),
    ])).toEqual(['yeni', 'esit-10', 'esit-9', 'eski', 'tarihsiz']);
  });
});

describe('`siparisListedeMi` — hayalet belge savunması (GA4)', () => {
  it('kimlik listede → true; listede yok ya da liste boş → false', () => {
    const liste = [{ id: 's1' }, { id: 's2' }];
    expect(siparisListedeMi(liste, 's2')).toBe(true);
    expect(siparisListedeMi(liste, 's3')).toBe(false);
    expect(siparisListedeMi([], 's1')).toBe(false);
  });
});
