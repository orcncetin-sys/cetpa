/**
 * tahsilatMakbuzuPlani.test.ts: makbuz planı (şartname «Tahsilat makbuzu» MK7). Bütün veriler uydurmadır.
 */
import { describe, it, expect } from 'vitest';
import { makbuzAdaylari, adaySirasi, type MakbuzGirdisi } from './tahsilatMakbuzuAdaylari';
import { makbuzPlani, type MakbuzPlani } from './tahsilatMakbuzuPlani';

type Belge = Record<string, unknown>;
const CID = 'kiraci';

const hareket = (guid: string, ek: Belge = {}): Belge => ({
  companyId: CID, cha_Guid: guid, cha_cari_cins: 0, cha_tip: 1, cha_evrak_tip: 34, cha_cinsi: 0, cha_kod: 'M1',
  cha_tarihi: '2026-03-05T00:00:00', cha_evrakno_seri: 'A', cha_evrakno_sira: 1, cha_meblag: 100, cha_d_cins: 0,
  cha_kasa_hizmet: 2, cha_kasa_hizkod: 'BNK1', ...ek,
});
/** LUCA kalıbı açılış dekontu. */
const luca = (guid: string, ek: Belge = {}) => hareket(guid, { cha_evrak_tip: 29, cha_cinsi: 5, cha_kasa_hizmet: 0, cha_kasa_hizkod: '', ...ek });
const satis = (kod: string): Belge => hareket(`satis-${kod}`, { cha_tip: 0, cha_evrak_tip: 63, cha_kod: kod });
const leadler: Belge[] = ['M1', 'M2'].map(kod => ({ id: kod, companyId: CID, mikroCariKod: kod, company: `Örnek ${kod}` }));
const girdi = (satirlar: Belge[], ek: Partial<MakbuzGirdisi> = {}): MakbuzGirdisi =>
  ({ satirlar: [satis('M1'), satis('M2'), ...satirlar], leadler, bankalar: [], cid: CID, ...ek });

/** Verilmiş makbuz: verildiği andaki satırdan dondurulan alanlar. */
const makbuz = (sira: number, satir: Belge, ek: Belge = {}): Belge => {
  const [a] = makbuzAdaylari(girdi([satir])).adaylar;
  return { id: `tm-${sira}`, companyId: CID, sira, no: `TM-${String(sira).padStart(6, '0')}`, durum: 'gecerli', ...a, ...ek };
};
const plan = (satirlar: Belge[], makbuzlar: Belge[] = [], ek: Partial<MakbuzGirdisi> = {}): MakbuzPlani =>
  makbuzPlani({ ...girdi(satirlar, ek), makbuzlar });
const ozet = (p: MakbuzPlani) => ({
  tasinacak: p.tasinacak.map(t => [t.sira, t.kaynak.guid]),
  iptal: p.iptalEdilecek.map(i => [i.sira, i.neden]),
  olasi: p.olasiYineleme.map(a => a.kaynak.guid),
  yeni: p.yeni.map(a => a.kaynak.guid),
});
const BOS = { tasinacak: [], iptal: [], olasi: [], yeni: [] };

describe('makbuzPlani', () => {
  it('ilk koşu: hepsi yeni, MK5 sırasıyla; aynı gün aynı cari aynı tutar iki ayrı ödeme iki makbuz alır', () => {
    const p = plan([hareket('b', { cha_evrakno_sira: 2 }), hareket('a', { cha_evrakno_sira: 1 }), hareket('c', { cha_tarihi: '2026-01-02' })]);
    expect(ozet(p)).toEqual({ ...BOS, yeni: ['c', 'a', 'b'] });
  });

  it('ikinci koşu: makbuzu olan satır için iş yoktur', () => {
    const s = hareket('a');
    expect(ozet(plan([s], [makbuz(1, s)]))).toEqual(BOS);
  });

  it('LUCA satırı silinip havale olarak yeniden yazılır: taşıma, ikinci makbuz yok', () => {
    const eski = luca('ESKI', { cha_evrakno_seri: 'LUCA' });
    const p = plan([hareket('YENI', { cha_evrakno_seri: 'ARS', cha_evrakno_sira: 4 })], [makbuz(1, eski)]);
    expect(p.tasinacak).toEqual([{
      id: 'tm-1', sira: 1, no: 'TM-000001', neden: 'kaynakSilindi',
      eskiKaynak: { guid: 'eski', evrakTipi: 29, seri: 'LUCA', sira: 1 },
      kaynak: { guid: 'yeni', evrakTipi: 34, seri: 'ARS', sira: 4 },
    }]);
    expect(ozet(p)).toEqual({ ...BOS, tasinacak: [[1, 'yeni']] });
  });

  it.each([
    ['tutar', { cha_meblag: 150 }],
    ['gün', { cha_tarihi: '2026-03-06' }],
    ['cari', { cha_kod: 'M2' }],
    ['tutar okunamaz', { cha_meblag: null }],
  ])('%s değişir: eski iptal (kaynakDegisti), satır aday ise yeni numara', (_ad, ek) => {
    const s = hareket('a');
    const p = plan([hareket('a', ek)], [makbuz(1, s)]);
    expect(ozet(p).iptal).toEqual([[1, 'kaynakDegisti']]);
    expect(ozet(p).yeni).toEqual(p.disarida.length ? [] : ['a']);
    expect(ozet(p).tasinacak).toEqual([]);
  });

  it('satır farklı tutarlı havaleye döner: taşınmaz, eski iptal + yeni', () => {
    expect(ozet(plan([hareket('yeni', { cha_meblag: 150 })], [makbuz(1, luca('eski'))])))
      .toEqual({ ...BOS, iptal: [[1, 'kaynakSilindi']], yeni: ['yeni'] });
  });

  it.each([
    ['tür', { cha_evrak_tip: 35 }],
    ['döviz', { cha_d_cins: 1 }],
    ['yön', { cha_tip: 0 }],
    ['cari cinsi', { cha_cari_cins: 4 }],
  ])('%s artık uymuyor: iptal (adayDegil)', (_ad, ek) => {
    expect(ozet(plan([hareket('a', ek)], [makbuz(1, hareket('a'))]))).toEqual({ ...BOS, iptal: [[1, 'adayDegil']] });
  });

  it('numaradan sonra düzeltme virmanı: eski iptal, virman tek geçerli', () => {
    const yanlis = hareket('y', { cha_kod: 'M2' });
    const vir = (guid: string, tip: number, cha_kod: string) =>
      hareket(guid, { cha_tip: tip, cha_kod, cha_evrak_tip: 57, cha_cinsi: 5, cha_evrakno_seri: 'V' });
    expect(ozet(plan([yanlis, vir('v0', 0, 'M2'), vir('v1', 1, 'M1')], [makbuz(1, yanlis)])))
      .toEqual({ ...BOS, iptal: [[1, 'duzeltmeVirmani']], yeni: ['v1'] });
  });

  it('satış faturası kalkar ya da lead silinir: verilmiş makbuz etkilenmez', () => {
    const s = hareket('a');
    const m = makbuz(1, s);
    expect(ozet(makbuzPlani({ satirlar: [s], leadler, bankalar: [], cid: CID, makbuzlar: [m] }))).toEqual(BOS);
    expect(ozet(plan([s], [m], { leadler: [] }))).toEqual(BOS);
  });

  it('iki satırdan biri çevrilir, öbürü durur: yalnız yitirilen taşınır', () => {
    const a = luca('a'), b = luca('b', { cha_evrakno_sira: 2 });
    expect(ozet(plan([b, hareket('h')], [makbuz(1, a), makbuz(2, b)]))).toEqual({ ...BOS, tasinacak: [[1, 'h']] });
  });

  it('iki satır tek havale olur: biri taşınır, biri iptal; küçük sıra önce (sayısal)', () => {
    const p = plan([hareket('h')], [makbuz(10, luca('b')), makbuz(9, luca('a'))]);
    expect(ozet(p)).toEqual({ ...BOS, tasinacak: [[9, 'h']], iptal: [[10, 'kaynakSilindi']] });
  });

  it('tek satır iki havale olur: biri taşınır (MK5 ilki), biri yeni', () => {
    const p = plan([hareket('h2', { cha_evrakno_sira: 2 }), hareket('h1')], [makbuz(1, luca('a'))]);
    expect(ozet(p)).toEqual({ ...BOS, tasinacak: [[1, 'h1']], yeni: ['h2'] });
  });

  it('aynı üçlüde ikinci gerçek ödeme: olası yineleme, yeni değil', () => {
    const s = hareket('a');
    expect(ozet(plan([s, hareket('b', { cha_evrakno_sira: 2 })], [makbuz(1, s)]))).toEqual({ ...BOS, olasi: ['b'] });
  });

  it('iptal makbuz canlanmaz ve olası yineleme saydırmaz: satır geri gelirse yeni', () => {
    const s = hareket('a');
    expect(ozet(plan([s], [makbuz(1, s, { durum: 'iptal' })]))).toEqual({ ...BOS, yeni: ['a'] });
  });

  it('başka kiracının makbuzu yok sayılır', () => {
    const s = hareket('a');
    expect(ozet(plan([s], [makbuz(1, s, { companyId: 'baska' })]))).toEqual({ ...BOS, yeni: ['a'] });
  });

  it('adaySirasi: yeni ile olası yineleme MK5 sırasında birleştirilir', () => {
    const verilmis = hareket('v', { cha_tarihi: '2026-03-07' });
    const p = plan([verilmis, hareket('o', { cha_tarihi: '2026-03-07', cha_evrakno_sira: 2 }), hareket('n', { cha_tarihi: '2026-03-08' }), hareket('e')],
      [makbuz(1, verilmis)]);
    expect([...p.yeni, ...p.olasiYineleme].sort(adaySirasi).map(a => a.kaynak.guid)).toEqual(['e', 'o', 'n']);
  });
});
