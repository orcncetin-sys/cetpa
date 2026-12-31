/**
 * tahsilatMakbuzuAdaylari.test.ts: makbuz adayları (şartname «Tahsilat makbuzu» MK1–MK5b). Bütün veriler uydurmadır.
 */
import { describe, it, expect } from 'vitest';
import { makbuzAdaylari, type MakbuzGirdisi } from './tahsilatMakbuzuAdaylari';

type Belge = Record<string, unknown>;
const CID = 'kiraci';
let no = 0;

/** Cari hareket satırı; varsayılan gelen havale. */
const hareket = (ek: Belge = {}): Belge => {
  no += 1;
  return {
    companyId: CID, cha_Guid: `GUID-${String(no).padStart(4, '0')}`, cha_cari_cins: 0, cha_tip: 1, cha_evrak_tip: 34, cha_cinsi: 0,
    cha_kod: 'M1', cha_tarihi: '2026-03-05T00:00:00', cha_evrakno_seri: 'A', cha_evrakno_sira: no, cha_meblag: 100, cha_d_cins: 0,
    cha_kasa_hizmet: 2, cha_kasa_hizkod: 'BNK1', cha_aciklama: '', cha_belge_no: `B${no}`, ...ek,
  };
};
const satis = (kod: string, ek: Belge = {}): Belge => hareket({ cha_tip: 0, cha_evrak_tip: 63, cha_kod: kod, ...ek });
const virman = (borclu: string, alacakli: string, sira: number, ek: Belge = {}): Belge[] => [
  hareket({ cha_tip: 0, cha_evrak_tip: 57, cha_cinsi: 5, cha_kod: borclu, cha_evrakno_seri: 'V', cha_evrakno_sira: sira, cha_kasa_hizmet: 0, cha_kasa_hizkod: '', ...ek }),
  hareket({ cha_tip: 1, cha_evrak_tip: 57, cha_cinsi: 5, cha_kod: alacakli, cha_evrakno_seri: 'V', cha_evrakno_sira: sira, cha_kasa_hizmet: 0, cha_kasa_hizkod: '', ...ek }),
];
const lead = (kod: string, ek: Belge = {}): Belge => ({ id: `lead-${kod}`, companyId: CID, mikroCariKod: kod, company: `Örnek ${kod}`, taxId: '1111111111', ...ek });
const BANKALAR = [{ id: 'b1', companyId: CID, mikroKod: 'BNK1', bankName: 'Deneme Bankası' }];
const LEADLER = [lead('M1'), lead('M2'), lead('T1')];

const hesapla = (satirlar: Belge[], ek: Partial<MakbuzGirdisi> = {}) =>
  makbuzAdaylari({ satirlar, leadler: LEADLER, bankalar: BANKALAR, cid: CID, ...ek });
const nedenler = (satirlar: Belge[], ek: Partial<MakbuzGirdisi> = {}) => hesapla(satirlar, ek).disarida.map(d => d.neden);

describe('MK1: aday', () => {
  it('dondurulacak alanlar: tarih, tutar, cari, yöntem, banka, kaynak (GUID küçük harf)', () => {
    const s = hesapla([satis('M1'), hareket({ cha_Guid: 'ABC-1', cha_evrakno_sira: '7', cha_meblag: '250.5', cha_belge_no: 'D-9' })]);
    expect(s.disarida).toEqual([]);
    expect(s.adaylar).toEqual([{
      tarih: '2026-03-05', tutar: 250.5, cariKod: 'M1', cariAd: 'Örnek M1', vergiNo: '1111111111', yontem: 'havale',
      banka: 'Deneme Bankası', odenenFirma: '', belgeNo: 'D-9', kaynak: { guid: 'abc-1', evrakTipi: 34, seri: 'A', sira: 7 },
    }]);
  });

  it('dört (evrak tipi, cinsi) çifti, alanlar metin gelse de', () => {
    const s = hesapla([
      satis('M1'), satis('M2'),
      hareket({ cha_evrak_tip: '34', cha_cinsi: '0', cha_cari_cins: '0', cha_tip: '1' }), hareket({ cha_evrak_tip: 1, cha_cinsi: 19 }),
      hareket({ cha_evrak_tip: 29, cha_cinsi: 5 }), ...virman('T1', 'M2', 1),
    ]);
    expect(s.adaylar.map(a => a.kaynak.evrakTipi).sort((a, b) => a - b)).toEqual([1, 29, 34, 57]);
    expect(s.disarida).toEqual([]);
  });

  it('başka kiracının ve etiketsiz satır aday değildir, dışarıda listesine de girmez', () => {
    const s = hesapla([satis('M1'), hareket({ companyId: 'baska' }), hareket({ companyId: undefined })]);
    expect(s).toEqual({ adaylar: [], disarida: [] });
  });

  it('cari hesabı olmayan, borç ve fatura evrakı satırları sessizce geçilir', () => {
    const s = hesapla([
      satis('M1'), hareket({ cha_cari_cins: 4 }), hareket({ cha_tip: 0 }),
      hareket({ cha_evrak_tip: 0, cha_cinsi: 6 }), hareket({ cha_evrak_tip: 0, cha_cinsi: 8 }), satis('M1', { cha_tip: 1 }),
    ]);
    expect(s).toEqual({ adaylar: [], disarida: [] });
  });
});

describe('MK2: dışarıda kalan, nedeniyle', () => {
  it.each([
    ['turTaninmiyor', { cha_evrak_tip: 35 }],
    ['turTaninmiyor', { cha_evrak_tip: 34, cha_cinsi: 19 }],
    ['tutarYok', { cha_meblag: null }],
    ['tutarYok', { cha_meblag: '' }],
    ['tutarYok', { cha_meblag: 0 }],
    ['gunYok', { cha_tarihi: null }],
    ['doviz', { cha_d_cins: 1 }],
    ['cariYok', { cha_kod: 'YOK' }],
    ['cariYok', { cha_kod: '' }],
    ['kimlikYok', { cha_Guid: '' }],
  ])('%s: %o', (neden, ek) => {
    const s = hesapla([satis('M1'), satis('YOK'), hareket(ek)]);
    expect(s.adaylar).toEqual([]);
    expect(s.disarida.map(d => d.neden)).toEqual([neden]);
  });

  it('dışarıda kalan satır cari, tarih, tutar, evrak tipi ve cinsiyle listelenir; GUID taşımaz', () => {
    expect(hesapla([hareket({ cha_evrak_tip: 35, cha_cinsi: 2 })]).disarida).toEqual(
      [{ neden: 'turTaninmiyor', cariKod: 'M1', cariAd: 'Örnek M1', tarih: '2026-03-05', tutar: 100, evrakTipi: 35, cinsi: 2 }]);
  });

  it('satış faturası yoksa satisYok; sonradan kesilirse aday olur (başka kiracının faturası sayılmaz)', () => {
    const odeme = hareket();
    expect(nedenler([odeme, satis('M1', { companyId: 'baska' }), satis('M2')])).toEqual(['satisYok']);
    expect(hesapla([odeme, satis('M1')]).adaylar).toHaveLength(1);
  });

  it('birden çok neden varsa ilk uyan sayılır', () => {
    expect(nedenler([hareket({ cha_Guid: '', cha_meblag: null, cha_tarihi: null })])).toEqual(['kimlikYok']);
    expect(nedenler([hareket({ cha_meblag: null, cha_tarihi: null, cha_d_cins: 1 })])).toEqual(['tutarYok']);
    expect(nedenler([hareket({ cha_tarihi: null, cha_d_cins: 1 })])).toEqual(['gunYok']);
    expect(nedenler([hareket({ cha_d_cins: 1, cha_evrak_tip: 35 })])).toEqual(['doviz']);
    expect(nedenler([hareket({ cha_evrak_tip: 35, cha_kod: 'YOK' })])).toEqual(['turTaninmiyor']);
    expect(nedenler([hareket({ cha_kod: 'YOK' })])).toEqual(['cariYok']);
  });
});

describe('MK3: virman', () => {
  it('ödenen firma borçlu carinin adıdır', () => {
    const [aday] = hesapla([satis('M1'), ...virman('T1', 'M1', 1)]).adaylar;
    expect(aday).toMatchObject({ cariKod: 'M1', odenenFirma: 'Örnek T1', yontem: null, banka: '' });
  });

  it.each([
    ['eş yok', (): Belge[] => [virman('T1', 'M1', 1)[1]]],
    ['tutar eşit değil', (): Belge[] => { const [b, a] = virman('T1', 'M1', 1); return [{ ...b, cha_meblag: 99 }, a]; }],
    ['gün farklı', (): Belge[] => { const [b, a] = virman('T1', 'M1', 1); return [{ ...b, cha_tarihi: '2026-03-06' }, a]; }],
    ['seri farklı', (): Belge[] => { const [b, a] = virman('T1', 'M1', 1); return [{ ...b, cha_evrakno_seri: 'W' }, a]; }],
    ['sıra okunamıyor', (): Belge[] => virman('T1', 'M1', 1, { cha_evrakno_sira: null })],
    ['iki borç', (): Belge[] => [...virman('T1', 'M1', 1), virman('T1', 'M1', 1)[0]]],
  ])('%s → virmanEsiYok', (_ad, satirlar) => {
    expect(nedenler([satis('M1'), ...satirlar()])).toEqual(['virmanEsiYok']);
  });

  it('düzeltme virmanı: alacak duzeltildi olur; virman onun yöntemini ve bankasını alır, ödenen firma yazılmaz', () => {
    const s = hesapla([satis('M1'), satis('M2'), hareket({ cha_kod: 'M2' }), ...virman('M2', 'M1', 1)]);
    expect(s.adaylar).toHaveLength(1);
    expect(s.adaylar[0]).toMatchObject({ cariKod: 'M1', yontem: 'havale', banka: 'Deneme Bankası', odenenFirma: '' });
    expect(s.disarida).toEqual([expect.objectContaining({ neden: 'duzeltildi', cariKod: 'M2', virman: { cariKod: 'M1', cariAd: 'Örnek M1' } })]);
  });

  it('yanlış carinin satış faturası olmasa da düzeltme bulunur', () => {
    expect(nedenler([satis('M1'), hareket({ cha_kod: 'T1' }), ...virman('T1', 'M1', 1)])).toEqual(['duzeltildi']);
  });

  it.each([
    ['başka gün', { cha_tarihi: '2026-03-06' }],
    ['başka tutar', { cha_meblag: 100.01 }],
    ['başka cari', { cha_kod: 'M2' }],
    ['tanınmayan tür', { cha_evrak_tip: 35 }],
    ['döviz', { cha_d_cins: 1 }],
  ])('%s alacağı düzeltme sayılmaz, ödenen firma yazılır', (_ad, ek) => {
    const s = hesapla([satis('M1'), satis('M2'), satis('T1'), hareket({ cha_kod: 'T1', ...ek }), ...virman('T1', 'M1', 1)]);
    expect(s.adaylar.find(a => a.kaynak.evrakTipi === 57)?.odenenFirma).toBe('Örnek T1');
    expect(s.disarida.map(d => d.neden)).not.toContain('duzeltildi');
  });

  it('iki virman, tek alacak: eşleme bire birdir ve MK5 sırasıyladır; artan virman ödenen firma taşır', () => {
    const s = hesapla([satis('M1'), satis('M2'), hareket({ cha_kod: 'T1' }), ...virman('T1', 'M2', 9), ...virman('T1', 'M1', 2)]);
    expect(s.adaylar.map(a => [a.cariKod, a.odenenFirma, a.yontem])).toEqual([['M1', '', 'havale'], ['M2', 'Örnek T1', null]]);
    expect(s.disarida.map(d => d.neden)).toEqual(['duzeltildi']);
  });
});

describe('MK4: yöntem ve banka', () => {
  const tek = (ek: Belge, bankalar: Belge[] = BANKALAR) => hesapla([satis('M1'), hareket(ek)], { bankalar }).adaylar[0];

  it('34/0 ve hizmet 2 havale; 1/19 ve hizmet 2 kart; hizmet 2 değilse bilinmez ve banka boş', () => {
    expect(tek({})).toMatchObject({ yontem: 'havale', banka: 'Deneme Bankası' });
    expect(tek({ cha_evrak_tip: 1, cha_cinsi: 19, cha_kasa_hizmet: '2' })).toMatchObject({ yontem: 'kart', banka: 'Deneme Bankası' });
    expect(tek({ cha_kasa_hizmet: 4 })).toMatchObject({ yontem: null, banka: '' });
  });

  it.each([
    ['Müşteri ÇEK teslimi', 'cek'],
    ['FAST ödemesi', 'havale'],
    ['gelen HVL, örnek', 'havale'],
    ['EFT/havale', 'havale'],
    ['Örnek Eftelya Tekstil', null],
    ['çekirdek alımı', null],
    ['vadeli çek, eft ile tamamlandı', null],
    ['', null],
  ])('29/5 açıklama «%s» → %s', (cha_aciklama, yontem) => {
    expect(tek({ cha_evrak_tip: 29, cha_cinsi: 5, cha_kasa_hizmet: 0, cha_kasa_hizkod: '', cha_aciklama }).yontem).toBe(yontem);
  });

  it('banka yalnız aynı kiracının TEK hesabından gelir', () => {
    expect(tek({}, [...BANKALAR, { ...BANKALAR[0], id: 'b2' }]).banka).toBe('');
    expect(tek({}, [{ ...BANKALAR[0], companyId: 'baska' }]).banka).toBe('');
    expect(tek({}, []).banka).toBe('');
  });
});

describe('MK5: sıra', () => {
  it('gün, seri, sayısal sıra, GUID küçük harf', () => {
    const s = hesapla([
      satis('M1'),
      hareket({ cha_Guid: 'b', cha_evrakno_sira: 10 }),
      hareket({ cha_Guid: 'C', cha_evrakno_sira: '9' }),
      hareket({ cha_Guid: 'a', cha_evrakno_sira: 10 }),
      hareket({ cha_Guid: 'z', cha_evrakno_seri: '', cha_evrakno_sira: 99 }),
      hareket({ cha_Guid: 'y', cha_tarihi: '2026-01-01', cha_evrakno_sira: 500 }),
    ]);
    expect(s.adaylar.map(a => a.kaynak.guid)).toEqual(['y', 'z', 'c', 'a', 'b']);
  });
});

describe('MK5b: cari', () => {
  const tek = (leadler: Belge[]) => hesapla([satis('M1'), hareket()], { leadler });

  it('ad company || name + unvan2; vergi no taxId || taxNo', () => {
    expect(tek([lead('M1', { company: '', name: 'Ad Alanı', unvan2: 'İkinci Satır', taxId: '', taxNo: '22222222222' })]).adaylar[0])
      .toMatchObject({ cariAd: 'Ad Alanı İkinci Satır', vergiNo: '22222222222' });
  });

  it('birden çok lead: mikroSyncedAt en yeni, eşitse kimlik sırası; yabancı atlanır, etiketsiz kabul', () => {
    const l = (id: string, company: string, mikroSyncedAt: unknown, ek: Belge = {}) => lead('M1', { id, company, mikroSyncedAt, ...ek });
    expect(tek([
      l('a', 'Eski', '2026-01-01T00:00:00Z'), l('d', 'Yeni D', { _seconds: 1_790_000_000 }), l('c', 'Yeni C', { _seconds: 1_790_000_000 }),
      l('b', 'Yabancı', '2027-01-01T00:00:00Z', { companyId: 'baska' }),
    ]).adaylar[0].cariAd).toBe('Yeni C');
    expect(tek([l('a', 'Damgasız', undefined), l('b', 'Etiketsiz', '2026-01-01T00:00:00Z', { companyId: undefined })]).adaylar[0].cariAd).toBe('Etiketsiz');
  });

  it('ad boş ya da cari koduna eşitse cariYok', () => {
    expect(tek([lead('M1', { company: '', name: '' })]).disarida[0].neden).toBe('cariYok');
    expect(tek([lead('M1', { company: 'M1' })]).disarida[0].neden).toBe('cariYok');
  });
});
