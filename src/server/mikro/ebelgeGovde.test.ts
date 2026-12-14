/**
 * ebelgeGovde.test.ts — e-Belge PDF / XML gövde çıkarımı, yanıt şekli özeti, maske ve tanı yardımcıları
 * (şartname «e-Belge PDF / XML» v3, P1 + P2 + P3 saf modül). ÖNCE YAZILDI.
 * Fikstür değerleri uydurmadır.
 */
import { describe, it, expect } from 'vitest';
import {
  GOVDE_ESIGI, govdeAdayi, ebelgeGovdesi, enUzunDizgiUzunlugu, yanitSekli, maskele, kisaMetinler,
  govdeYokIletisi, sondaOzeti, kimlikBicimi, yasGun, kesimTarihi, icerikSinifi,
} from './ebelgeGovde';

const PDF = (n: number) => 'JVBERi0' + 'A'.repeat(n);
const GUID_B = '3F2504E0-4F89-11D3-9A0C-0305E82C3301';
const GUID_K = '3f2504e0-4f89-11d3-9a0c-0305e82c3301';

describe('GOVDE_ESIGI', () => {
  it('tek kaynak: pdf 500, xml 200', () => {
    expect(GOVDE_ESIGI).toEqual({ pdf: 500, xml: 200 });
  });
});

describe('govdeAdayi — ön ek tablosu', () => {
  it('pdf ön ekleri', () => {
    expect(govdeAdayi('pdf', 'JVBERi0xLjQ')).toBe(true);
    expect(govdeAdayi('pdf', '%PDF-1.4')).toBe(true);
    expect(govdeAdayi('pdf', 'data:application/pdf;base64,AAAA')).toBe(true);
    expect(govdeAdayi('pdf', '  JVBERi0xLjQ')).toBe(true);
    expect(govdeAdayi('pdf', 'PD94bWw')).toBe(false);
    expect(govdeAdayi('pdf', '<?xml')).toBe(false);
    expect(govdeAdayi('pdf', 'merhaba')).toBe(false);
  });
  it('xml ön ekleri', () => {
    expect(govdeAdayi('xml', 'PD94bWwgdmVyc2lvbj0')).toBe(true);
    expect(govdeAdayi('xml', '77u/PD94')).toBe(true);
    expect(govdeAdayi('xml', 'data:application/xml;base64,AAAA')).toBe(true);
    expect(govdeAdayi('xml', 'data:text/xml;base64,AAAA')).toBe(true);
    expect(govdeAdayi('xml', '<?xml version="1.0"?>')).toBe(true);
    expect(govdeAdayi('xml', '<Invoice>')).toBe(true);
    expect(govdeAdayi('xml', '  <Invoice>')).toBe(true);
    expect(govdeAdayi('xml', 'JVBERi0xLjQ')).toBe(false);
    expect(govdeAdayi('xml', 'merhaba')).toBe(false);
  });
  it('HTML sayfası tercih edilmez (harf büyüklüğü yok sayılır)', () => {
    expect(govdeAdayi('xml', '<html>')).toBe(false);
    expect(govdeAdayi('xml', '<HTML lang="tr">')).toBe(false);
    expect(govdeAdayi('xml', '<!DOCTYPE html>')).toBe(false);
    expect(govdeAdayi('xml', '<!doctype HTML>')).toBe(false);
    expect(govdeAdayi('xml', '  <html>')).toBe(false);
  });
});

describe('ebelgeGovdesi — şekil dayanıklılığı', () => {
  const uzun = PDF(600);
  it('düz dizgi', () => {
    expect(ebelgeGovdesi(uzun, 500, 'pdf')).toBe(uzun);
  });
  it('{ X: uzun }', () => {
    expect(ebelgeGovdesi({ X: uzun }, 500, 'pdf')).toBe(uzun);
  });
  it('{ list: [{ x: uzun }] }', () => {
    expect(ebelgeGovdesi({ list: [{ x: uzun }] }, 500, 'pdf')).toBe(uzun);
  });
  it('{ belge: { icerik: uzun } }', () => {
    expect(ebelgeGovdesi({ belge: { icerik: uzun } }, 500, 'pdf')).toBe(uzun);
  });
  it('[uzun] ve [{ x: uzun }]', () => {
    expect(ebelgeGovdesi([uzun], 500, 'pdf')).toBe(uzun);
    expect(ebelgeGovdesi([{ x: uzun }], 500, 'pdf')).toBe(uzun);
  });
  it('eşik sınırı kırpılmış uzunlukla: tam eşik → yok, eşik + 1 → var', () => {
    expect(ebelgeGovdesi('a'.repeat(500), 500, 'pdf')).toBeNull();
    expect(ebelgeGovdesi('a'.repeat(501), 500, 'pdf')).toBe('a'.repeat(501));
    expect(ebelgeGovdesi('  ' + 'a'.repeat(500) + '  ', 500, 'pdf')).toBeNull();
    expect(ebelgeGovdesi('a'.repeat(200), 200, 'xml')).toBeNull();
    expect(ebelgeGovdesi('a'.repeat(201), 200, 'xml')).toBe('a'.repeat(201));
  });
  it('yalnız boşlukla eşiği aşan dizgi → yok', () => {
    expect(ebelgeGovdesi(' '.repeat(2000), 500, 'pdf')).toBeNull();
    expect(ebelgeGovdesi({ a: ' '.repeat(2000) }, 500, 'pdf')).toBeNull();
  });
  it('derinlik 5\'te bulunur, 6\'da bulunmaz', () => {
    expect(ebelgeGovdesi({ a: uzun }, 500, 'pdf')).toBe(uzun);
    expect(ebelgeGovdesi({ list: [{ pdf: uzun }] }, 500, 'pdf')).toBe(uzun);
    expect(ebelgeGovdesi({ a: { b: { c: { d: { e: uzun } } } } }, 500, 'pdf')).toBe(uzun);
    expect(ebelgeGovdesi({ a: { b: { c: { d: { e: { f: uzun } } } } } }, 500, 'pdf')).toBeNull();
  });
  it('boş ve anlamsız girdiler → null', () => {
    expect(ebelgeGovdesi({}, 500, 'pdf')).toBeNull();
    expect(ebelgeGovdesi(null, 500, 'pdf')).toBeNull();
    expect(ebelgeGovdesi(undefined, 500, 'pdf')).toBeNull();
    expect(ebelgeGovdesi('', 500, 'pdf')).toBeNull();
    expect(ebelgeGovdesi([1, 2, 3], 500, 'pdf')).toBeNull();
    expect(ebelgeGovdesi(12345, 500, 'pdf')).toBeNull();
  });
  it('tür tercihi: pdf isteğinde pdf alanı; xml isteğinde tercih edilen yoksa geri düşüşle html alanı', () => {
    const pdf = PDF(600);
    const html = '<html>' + 'x'.repeat(2000);
    const veri = { pdf, html };
    expect(ebelgeGovdesi(veri, 500, 'pdf')).toBe(pdf);
    expect(ebelgeGovdesi(veri, 200, 'xml')).toBe(html);
  });
  it('tür tercihi: xml isteğinde xml alanı, html sayfasından kısa olsa da', () => {
    const x = '<?xml' + 'y'.repeat(300);
    const h = '<html>' + 'z'.repeat(2000);
    expect(ebelgeGovdesi({ x, h }, 200, 'xml')).toBe(x);
  });
  it('tercih edilenlerin en uzunu: xml isteğinde pdf uzun olsa da xml alanı', () => {
    const xml = '<?xml' + 'y'.repeat(300);
    const pdf = PDF(5000);
    expect(ebelgeGovdesi({ xml, pdf }, 200, 'xml')).toBe(xml);
    const kisa = PDF(600);
    const uzunPdf = PDF(900);
    expect(ebelgeGovdesi({ a: kisa, b: uzunPdf }, 500, 'pdf')).toBe(uzunPdf);
  });
  it('geri düşüş: tercih edilen yoksa en uzun aday', () => {
    expect(ebelgeGovdesi({ a: 'k'.repeat(600), b: 'u'.repeat(900) }, 500, 'pdf')).toBe('u'.repeat(900));
  });
  it('eşitlikte gezme sırasındaki ilk', () => {
    const S1 = PDF(600);
    const S2 = PDF(600);
    expect(S1).toBe(S2);
    const a = 'JVBERi0' + 'B'.repeat(600);
    const b = 'JVBERi0' + 'C'.repeat(600);
    expect(ebelgeGovdesi({ a: { x: a }, b }, 500, 'pdf')).toBe(a);
    expect(ebelgeGovdesi({ b, a: { x: a } }, 500, 'pdf')).toBe(b);
    expect(ebelgeGovdesi([b, a], 500, 'pdf')).toBe(b);
  });
  it('baştaki ve sondaki boşlukla sarılı aday tanınır ve KIRPILMIŞ döner', () => {
    const govde = 'data:application/pdf;base64,' + 'A'.repeat(600);
    expect(ebelgeGovdesi('  ' + govde + '\n', 500, 'pdf')).toBe(govde);
    expect(ebelgeGovdesi({ a: ' ' + PDF(600) + ' ', h: '<html>' + 'x'.repeat(5000) }, 500, 'pdf')).toBe(PDF(600));
  });
  it('100.000 öğeli dizi ve 10.000 anahtarlı nesnede bulunur', () => {
    const dizi: unknown[] = new Array(100000).fill(1);
    dizi[99999] = PDF(600);
    expect(ebelgeGovdesi(dizi, 500, 'pdf')).toBe(PDF(600));
    const nesne: Record<string, unknown> = {};
    for (let i = 0; i < 10000; i++) nesne['k' + i] = i;
    nesne.son = PDF(600);
    expect(ebelgeGovdesi(nesne, 500, 'pdf')).toBe(PDF(600));
  });
});

describe('enUzunDizgiUzunlugu', () => {
  it('tür tercihinden bağımsız en uzun kırpılmış uzunluk', () => {
    expect(enUzunDizgiUzunlugu({ a: PDF(100), b: '<html>' + 'x'.repeat(1000) })).toBe(1006);
    expect(enUzunDizgiUzunlugu(' abc ')).toBe(3);
    expect(enUzunDizgiUzunlugu({ a: { b: ['kısa', 'daha uzun metin'] } })).toBe(15);
  });
  it('yalnız boşluk ya da dizgi yok → null', () => {
    expect(enUzunDizgiUzunlugu('   ')).toBeNull();
    expect(enUzunDizgiUzunlugu({ a: '  ', b: 5 })).toBeNull();
    expect(enUzunDizgiUzunlugu({})).toBeNull();
    expect(enUzunDizgiUzunlugu(undefined)).toBeNull();
    expect(enUzunDizgiUzunlugu(null)).toBeNull();
  });
});

describe('yanitSekli', () => {
  it('şartnamedeki üç örnek', () => {
    expect(yanitSekli({ StatusCode: 200, ErrorMessage: '', IsError: false, Data: {} }))
      .toBe('nesne{StatusCode: sayı, ErrorMessage: dizgi(0), IsError: mantıksal, Data: nesne{}}');
    expect(yanitSekli({ IsError: false, Data: { list: [{ pdf: 'x'.repeat(600), ad: 'a' }] } }))
      .toBe('nesne{IsError: mantıksal, Data: nesne{list: dizi(1)[nesne{pdf: dizgi(600), ad: dizgi(1)}]}}');
    expect(yanitSekli({ a: { b: { c: { d: { e: 1 } } } } }))
      .toBe('nesne{a: nesne{b: nesne{c: nesne{d: nesne{…}}}}}');
  });
  it('düz değerler', () => {
    expect(yanitSekli(null)).toBe('yok');
    expect(yanitSekli(undefined)).toBe('yok');
    expect(yanitSekli('abc')).toBe('dizgi(3)');
    expect(yanitSekli(5)).toBe('sayı');
    expect(yanitSekli(true)).toBe('mantıksal');
    expect(yanitSekli([])).toBe('dizi(0)');
    expect(yanitSekli([1, 2, 3])).toBe('dizi(3)[sayı]');
    expect(yanitSekli({})).toBe('nesne{}');
    expect(yanitSekli(() => 1)).toBe('başka');
    expect(yanitSekli(10n)).toBe('başka');
  });
  it('derinlik 4 ve üstünde dizi özeti', () => {
    expect(yanitSekli({ a: { b: { c: { d: [1, 2] } } } })).toBe('nesne{a: nesne{b: nesne{c: nesne{d: dizi(2)[…]}}}}');
    expect(yanitSekli({ a: { b: { c: { d: [] } } } })).toBe('nesne{a: nesne{b: nesne{c: nesne{d: dizi(0)}}}}');
  });
  it('13 anahtarlı nesne: ilk 12 + , …+1', () => {
    const o: Record<string, number> = {};
    for (let i = 1; i <= 13; i++) o['k' + i] = i;
    const s = yanitSekli(o);
    expect(s).toBe('nesne{' + Array.from({ length: 12 }, (_, i) => `k${i + 1}: sayı`).join(', ') + ', …+1}');
  });
  it('anahtar süzgeci: kimlik, rakam, onaltılık, numara, boşluk, noktalama, satır sonu, Türkçe harf → ?', () => {
    const kotu = [
      GUID_K, '123456789', 'deadbeef01', 'FTR2026000000123', 'iki sözcük'.replace('ö', 'o'), 'a, b: c}', 'satir\nsonu', 'çiçek', '1abc', 'x'.repeat(41),
    ];
    for (const k of kotu) {
      expect(yanitSekli({ [k]: 1 }), JSON.stringify(k)).toBe('nesne{?: sayı}');
    }
    expect(yanitSekli({ Data: 1 })).toBe('nesne{Data: sayı}');
    expect(yanitSekli({ _x1: 1 })).toBe('nesne{_x1: sayı}');
    expect(yanitSekli({ alan12345: 1 })).toBe('nesne{alan12345: sayı}');
    expect(yanitSekli({ ['x'.repeat(40)]: 1 })).toBe('nesne{' + 'x'.repeat(40) + ': sayı}');
  });
  it('300 sınırı: tam 300 karakter kesilmez; 301 → ilk 299 + …', () => {
    // 'nesne{' + 6 × (40 harfli anahtar + ': ' + değer) + 5 ayraç + '}'; son değer 'dizgi(1000)' (11) → 300, 'dizgi(10000)' (12) → 301
    const kur = (sonUzunluk: number) => {
      const o: Record<string, unknown> = {};
      for (let i = 0; i < 5; i++) o[String.fromCharCode(103 + i).repeat(40)] = 1;
      o['l'.repeat(40)] = 'x'.repeat(sonUzunluk);
      return o;
    };
    const tam = yanitSekli(kur(1000));
    expect(tam.length).toBe(300);
    expect(tam.endsWith('dizgi(1000)}')).toBe(true);
    const kesik = yanitSekli(kur(10000));
    expect(kesik.length).toBe(300);
    expect(kesik.endsWith('…')).toBe(true);
    expect(kesik.slice(0, 299)).toBe(tam.slice(0, 288) + 'dizgi(10000)}'.slice(0, 11));
  });
  it('çıktıda fikstürdeki dizgi içeriği geçmez', () => {
    const s = yanitSekli({ IsError: false, Data: { list: [{ pdf: 'GIZLIICERIK' + 'x'.repeat(600), ad: 'Gizli Unvan' }] } });
    expect(s).not.toContain('GIZLI');
    expect(s).not.toContain('Unvan');
  });
});

describe('maskele', () => {
  it('düz ve süslü parantezli GUID', () => {
    expect(maskele(`kimlik ${GUID_K} yok`)).toBe('kimlik <kimlik> yok');
    expect(maskele(`kimlik {${GUID_B}} yok`)).toBe('kimlik <kimlik> yok');
  });
  it('tiresiz 32 onaltılık', () => {
    expect(maskele('x 3f2504e04f8911d39a0c0305e82c3301 y')).toBe('x <kimlik> y');
  });
  it('e-posta', () => {
    expect(maskele('yaz: ornek@example.test lütfen')).toBe('yaz: <eposta> lütfen');
  });
  it('e-belge numarası ve uzun rakam dizisi', () => {
    expect(maskele('ABC2026000000123')).toBe('<no>');
    expect(maskele('ABC-2026-000000123')).toBe('ABC-2026-000000123');
    expect(maskele('no 1234567890 x')).toBe('no <no> x');
    expect(maskele('no 12345678901 x')).toBe('no <no> x');
    expect(maskele('no 123456789 x')).toBe('no 123456789 x');
  });
  it('boşluk toplama ve kırpma', () => {
    expect(maskele('  a   b \n\t c  ')).toBe('a b c');
  });
  it('200 sınırı: tam 200 kesilmez, 201 → 199 + …', () => {
    expect(maskele('a'.repeat(200))).toBe('a'.repeat(200));
    expect(maskele('a'.repeat(201))).toBe('a'.repeat(199) + '…');
  });
});

describe('kisaMetinler', () => {
  it('uzunluk sınırları: 0 ve 121 atılır, 1 ve 120 alınır', () => {
    expect(kisaMetinler({ a: '', b: 'x', c: 'y'.repeat(120), d: 'z'.repeat(121) }, 10)).toEqual(['x', 'y'.repeat(120)]);
    expect(kisaMetinler({ a: '   ' }, 10)).toEqual([]);
  });
  it('maskeden geçer', () => {
    expect(kisaMetinler({ a: `hata ${GUID_K}` }, 5)).toEqual(['hata <kimlik>']);
  });
  it('yinelenenler ve adet', () => {
    expect(kisaMetinler({ a: 'aynı', b: 'aynı', c: 'ikinci', d: 'üçüncü' }, 2)).toEqual(['aynı', 'ikinci']);
  });
  it('derinlik ≤ 5 ve gezme sırası (ön sıralı, derinlik öncelikli)', () => {
    expect(kisaMetinler({ a: { x: 'ilk' }, b: 'ikinci' }, 5)).toEqual(['ilk', 'ikinci']);
    expect(kisaMetinler({ a: { b: { c: { d: { e: 'beşinci' } } } } }, 5)).toEqual(['beşinci']);
    expect(kisaMetinler({ a: { b: { c: { d: { e: { f: 'altıncı' } } } } } }, 5)).toEqual([]);
  });
  it('dizgi olmayan girdi', () => {
    expect(kisaMetinler(null, 3)).toEqual([]);
    expect(kisaMetinler(undefined, 3)).toEqual([]);
    expect(kisaMetinler(5, 3)).toEqual([]);
  });
});

describe('govdeYokIletisi — tam metin', () => {
  it('Data boş nesne', () => {
    expect(govdeYokIletisi('GelenFaturaPdfV2', { IsError: false, Data: {} }))
      .toBe('Mikro isteği kabul etti ama belge içeriği dönmedi (GelenFaturaPdfV2; yanıt şekli: nesne{IsError: mantıksal, Data: nesne{}}).');
  });
  it('Data alanı yok', () => {
    expect(govdeYokIletisi('FaturaPdfV2', { IsError: false }))
      .toBe('Mikro isteği kabul etti ama belge içeriği dönmedi (FaturaPdfV2; yanıt şekli: nesne{IsError: mantıksal}).');
  });
  it('kısa Mikro metni', () => {
    expect(govdeYokIletisi('EBelgeXMLV2', { IsError: false, Data: { durum: 'Belge bulunamadı' } }))
      .toBe('Mikro isteği kabul etti ama belge içeriği dönmedi (EBelgeXMLV2; yanıt şekli: nesne{IsError: mantıksal, Data: nesne{durum: dizgi(16)}}; Mikro metni: «Belge bulunamadı»).');
  });
  it('iki kısa metin; üçüncüsü yazılmaz', () => {
    const s = govdeYokIletisi('EBelgeXMLV2', { IsError: false, Data: { a: 'm1', b: 'm2', c: 'm3' } });
    expect(s).toContain('; Mikro metni: «m1» · «m2»).');
    expect(s).not.toContain('m3');
  });
  it('«yetki» sözcüğü yok; 120+ karakterli dizgi içeriği yazılmaz', () => {
    const s = govdeYokIletisi('GelenFaturaPdfV2', { IsError: false, Data: { a: 'GIZLI' + 'x'.repeat(200) } });
    expect(s.toLocaleLowerCase('tr-TR')).not.toContain('yetki');
    expect(s).not.toContain('GIZLI');
  });
  it('kısa metindeki kimlik maskelenir', () => {
    expect(govdeYokIletisi('FaturaPdfV2', { IsError: false, Data: { m: `bulunamadı ${GUID_K}` } })).toContain('«bulunamadı <kimlik>»');
  });
});

describe('sondaOzeti', () => {
  const ok = (data: unknown) => ({ ok: true, status: 200, data });
  const alanlar = ['httpOk', 'httpDurum', 'isError', 'hata', 'sekil', 'govdeVar', 'enUzunDizgi', 'icerikGibi', 'metinler', 'icerikSinifi'];

  it('PDF gövdeli yanıt: metinler boş', () => {
    const o = sondaOzeti('pdf', ok({ result: [{ IsError: false, Data: PDF(600) }] }));
    expect(Object.keys(o)).toEqual(alanlar);
    expect(o).toEqual({
      httpOk: true, httpDurum: 200, isError: false, hata: null, sekil: 'nesne{IsError: mantıksal, Data: dizgi(607)}',
      govdeVar: true, enUzunDizgi: 607, icerikGibi: true, metinler: [], icerikSinifi: 'pdf-base64',
    });
  });
  it('iç içe gövde', () => {
    const o = sondaOzeti('pdf', ok({ result: [{ IsError: false, Data: { list: [{ pdf: PDF(600) }] } }] }));
    expect(o.govdeVar).toBe(true);
    expect(o.enUzunDizgi).toBe(607);
    expect(o.icerikGibi).toBe(true);
    expect(o.metinler).toEqual([]);
    expect(o.sekil).toBe('nesne{IsError: mantıksal, Data: nesne{list: dizi(1)[nesne{pdf: dizgi(607)}]}}');
  });
  it('Data: {}', () => {
    const o = sondaOzeti('pdf', ok({ result: [{ IsError: false, Data: {} }] }));
    expect(o).toEqual({
      httpOk: true, httpDurum: 200, isError: false, hata: null, sekil: 'nesne{IsError: mantıksal, Data: nesne{}}',
      govdeVar: false, enUzunDizgi: null, icerikGibi: null, metinler: [], icerikSinifi: null,
    });
  });
  it('Data alanı hiç yok', () => {
    const o = sondaOzeti('pdf', ok({ result: [{ IsError: false }] }));
    expect(o.sekil).toBe('nesne{IsError: mantıksal}');
    expect(o.govdeVar).toBe(false);
    expect(o.enUzunDizgi).toBeNull();
    expect(o.icerikGibi).toBeNull();
  });
  it('Data: null', () => {
    const o = sondaOzeti('pdf', ok({ result: [{ IsError: false, Data: null }] }));
    expect(o.sekil).toBe('nesne{IsError: mantıksal, Data: yok}');
    expect(o.govdeVar).toBe(false);
  });
  it('IsError: true + kimlik içeren ErrorMessage: kimlik görünmez', () => {
    const o = sondaOzeti('pdf', ok({ result: [{ IsError: true, ErrorMessage: `Fatura ${GUID_K} bulunamadı`, Data: null }] }));
    expect(o.isError).toBe(true);
    expect(o.hata).toBe('Fatura <kimlik> bulunamadı');
    expect(JSON.stringify(o)).not.toContain(GUID_K);
    expect(o.metinler).toEqual(['Fatura <kimlik> bulunamadı']);
  });
  it('result: []', () => {
    const o = sondaOzeti('pdf', ok({ result: [] }));
    expect(o.isError).toBeNull();
    expect(o.sekil).toBe('zarfsız: nesne{result: dizi(0)}');
    expect(o.govdeVar).toBe(false);
    expect(o.enUzunDizgi).toBeNull();
    expect(o.icerikGibi).toBeNull();
    expect(o.hata).toBeNull();
  });
  it('taslak yanıt { Method: "x" }', () => {
    const o = sondaOzeti('pdf', ok({ Method: 'x' }));
    expect(o.isError).toBeNull();
    expect(o.sekil).toBe('zarfsız: nesne{Method: dizgi(1)}');
    expect(o.govdeVar).toBe(false);
    expect(o.metinler).toEqual(['x']);
  });
  it('HTML metni gövde olarak sayılır ama içerik gibi değildir', () => {
    const o = sondaOzeti('pdf', ok({ result: [{ IsError: false, Data: '<html>' + 'x'.repeat(2000) }] }));
    expect(o.govdeVar).toBe(true);
    expect(o.icerikGibi).toBe(false);
    expect(o.enUzunDizgi).toBe(2006);
  });
  it('ok: false', () => {
    const o = sondaOzeti('pdf', { ok: false, status: 502, data: null });
    expect(o.httpOk).toBe(false);
    expect(o.httpDurum).toBe(502);
    expect(o.hata).toBe('HTTP 502');
    expect(o.sekil).toBe('zarfsız: yok');
    expect(o.isError).toBeNull();
  });
  it('ok: false ama ErrorMessage varsa maskeli ErrorMessage', () => {
    const o = sondaOzeti('pdf', { ok: false, status: 400, data: { result: [{ IsError: true, ErrorMessage: 'Geçersiz istek' }] } });
    expect(o.hata).toBe('Geçersiz istek');
  });
  it('XML türü', () => {
    const o = sondaOzeti('xml', ok({ result: [{ IsError: false, Data: '<?xml version="1.0"?>' + 'y'.repeat(300) }] }));
    expect(o.govdeVar).toBe(true);
    expect(o.icerikGibi).toBe(true);
    expect(o.enUzunDizgi).toBe(321);
    const kisa = sondaOzeti('xml', ok({ result: [{ IsError: false, Data: '<?xml version="1.0"?>' + 'y'.repeat(100) }] }));
    expect(kisa.govdeVar).toBe(false);
    expect(kisa.icerikGibi).toBe(true);
    expect(kisa.metinler).toEqual([]);
  });
  it('Data = { a: "JVBERi0xLjQ", b: "x" × 400 } → govdeVar false, enUzunDizgi 400, icerikGibi true', () => {
    const o = sondaOzeti('pdf', ok({ result: [{ IsError: false, Data: { a: 'JVBERi0xLjQ', b: 'x'.repeat(400) } }] }));
    expect(o.govdeVar).toBe(false);
    expect(o.enUzunDizgi).toBe(400);
    expect(o.icerikGibi).toBe(true);
    expect(o.metinler).toEqual(['JVBERi0xLjQ']);
  });
  it('başarılı yanıtta metinler boş (gövde içeriği sızmaz)', () => {
    const o = sondaOzeti('pdf', ok({ result: [{ IsError: false, Data: { ad: 'kısa', pdf: PDF(600) } }] }));
    expect(o.govdeVar).toBe(true);
    expect(o.metinler).toEqual([]);
    expect(JSON.stringify(o)).not.toContain('JVBERi0AAAA');
  });
  it('metinler en çok 3', () => {
    const o = sondaOzeti('pdf', ok({ result: [{ IsError: false, Data: { a: '1a', b: '2b', c: '3c', d: '4d' } }] }));
    expect(o.metinler).toEqual(['1a', '2b', '3c']);
  });
  it('icerikSinifi: PDF gövdeli → pdf-base64; gövdesiz → null; ileti dizgisi → bilinmiyor', () => {
    expect(sondaOzeti('pdf', ok({ result: [{ IsError: false, Data: PDF(600) }] })).icerikSinifi).toBe('pdf-base64');
    expect(sondaOzeti('pdf', ok({ result: [{ IsError: false }] })).icerikSinifi).toBeNull();
    expect(sondaOzeti('pdf', ok({ result: [] })).icerikSinifi).toBeNull();
    const o = sondaOzeti('pdf', ok({ result: [{ IsError: true, Data: 'Belge Bulunamadı!' }] }));
    expect(o.icerikSinifi).toBe('bilinmiyor');
    expect(o.govdeVar).toBe(false);
  });
  it('icerikSinifi: eşiksiz girdi — kısa gövde de sınıflanır, XML türü', () => {
    expect(sondaOzeti('pdf', ok({ result: [{ IsError: false, Data: PDF(50) }] })).icerikSinifi).toBe('pdf-base64');
    expect(sondaOzeti('xml', ok({ result: [{ IsError: false, Data: '<?xml version="1.0"?>' }] })).icerikSinifi).toBe('xml-duz');
  });
});

describe('kesimTarihi', () => {
  it('örnekler', () => {
    expect(kesimTarihi('2026-12-14', 1)).toBe('20261213');
    expect(kesimTarihi('2026-03-01', 1)).toBe('20260228');
    expect(kesimTarihi('2027-01-01', 1)).toBe('20261231');
    expect(kesimTarihi('2028-03-01', 1)).toBe('20280229');
  });
  it('gün 0 bugünün kendisi', () => {
    expect(kesimTarihi('2026-12-14', 0)).toBe('20261214');
  });
  it('geçersiz bugün ya da gün → null', () => {
    expect(kesimTarihi('2026-02-30', 1)).toBeNull();
    expect(kesimTarihi('2026-12-14x', 1)).toBeNull();
    expect(kesimTarihi('bozuk', 1)).toBeNull();
    expect(kesimTarihi('2026-13-01', 1)).toBeNull();
    expect(kesimTarihi('2026-12-14', 1.5)).toBeNull();
    expect(kesimTarihi('2026-12-14', -1)).toBeNull();
    expect(kesimTarihi('2026-12-14', Number.NaN)).toBeNull();
  });
});

describe('icerikSinifi', () => {
  const SINIFLAR = [
    'html-duz', 'xml-duz', 'pdf-duz', 'data-uri', 'utf16-base64', 'pdf-base64', 'html-base64',
    'xml-base64-bom', 'xml-base64', 'zip-base64', 'gzip-base64', 'base64-baska', 'bilinmiyor',
  ];
  /** Bayt dizisinden base64 (küresel `btoa`); sonuna dolgu baytı eklenir ki ilk 16 karakter dolsun. */
  const b64 = (bayt: number[], dolgu = 16) => btoa(String.fromCharCode(...bayt, ...new Array(dolgu).fill(0x41)));
  const kodla = (metin: string) => Array.from(metin).map((c) => c.charCodeAt(0));

  it('düz ön ekler', () => {
    expect(icerikSinifi('<html><body>x</body></html>')).toBe('html-duz');
    expect(icerikSinifi('<!DOCTYPE HTML>')).toBe('html-duz');
    expect(icerikSinifi('<?xml version="1.0"?><a/>')).toBe('xml-duz');
    expect(icerikSinifi('<Invoice/>')).toBe('xml-duz');
    expect(icerikSinifi('%PDF-1.4')).toBe('pdf-duz');
    expect(icerikSinifi('data:application/pdf;base64,AAAA')).toBe('data-uri');
  });
  it('baştaki boşluk kırpılır', () => {
    expect(icerikSinifi('  \n <?xml version="1.0"?>')).toBe('xml-duz');
    expect(icerikSinifi('\t%PDF-1.7')).toBe('pdf-duz');
  });
  it('base64 görünümü', () => {
    expect(icerikSinifi(b64(kodla('<!DOCTYPE html>')))).toBe('html-base64');
    expect(icerikSinifi(b64(kodla('<html lang')))).toBe('html-base64');
    expect(icerikSinifi(b64(kodla('<?xml version')))).toBe('xml-base64');
    expect(icerikSinifi(b64([0xEF, 0xBB, 0xBF, ...kodla('<?xml version')]))).toBe('xml-base64-bom');
    expect(icerikSinifi(b64([0x0D, 0x0A, ...kodla('<?xml version')]))).toBe('xml-base64');
    expect(icerikSinifi(b64([0x20, 0x09, ...kodla('<?xml version')]))).toBe('xml-base64');
    expect(icerikSinifi(b64([0x3C, 0x00, 0x3F, 0x00, 0x78, 0x00]))).toBe('utf16-base64');
    expect(icerikSinifi(b64([0xFF, 0xFE, 0x3C, 0x00, 0x3F, 0x00]))).toBe('utf16-base64');
    expect(icerikSinifi(b64([0xFE, 0xFF, 0x00, 0x3C, 0x00, 0x3F]))).toBe('utf16-base64');
    expect(icerikSinifi(b64([0x00, 0x3C, 0x00, 0x3F, 0x00, 0x78]))).toBe('base64-baska');
    expect(icerikSinifi(b64([0x50, 0x4B, 0x03, 0x04, 0x14, 0x00]))).toBe('zip-base64');
    expect(icerikSinifi(b64([0x1F, 0x8B, 0x08, 0x00, 0x00, 0x00]))).toBe('gzip-base64');
    expect(icerikSinifi(b64(kodla('%PDF-1.4\n')))).toBe('pdf-base64');
  });
  it('bilinmiyor: kısa, URL-güvenli alfabe, boşluklu metin', () => {
    expect(icerikSinifi('')).toBe('bilinmiyor');
    expect(icerikSinifi('Belge Bulunamadı!')).toBe('bilinmiyor');
    expect(icerikSinifi('JVBERi0xLjQ')).toBe('bilinmiyor');
    expect(icerikSinifi('JVBERi0xLjQ-_JVBERi0xLjQ')).toBe('bilinmiyor');
    expect(icerikSinifi('Fatura GİB e gönderilmemiş!')).toBe('bilinmiyor');
  });
  it('base64-baska: boşluksuz düz sözcük ve tiresiz onaltılık kimlik', () => {
    expect(icerikSinifi('Gonderilmemisfatura')).toBe('base64-baska');
    expect(icerikSinifi('3F2504E04F8911D39A0C0305E82C3301')).toBe('base64-baska');
  });
  it('çıktı hep sabit sınıf adı; girdiden parça taşımaz', () => {
    const girdiler = [
      '<html>GIZLIPARCA', '<?xml GIZLIPARCA', '%PDF-GIZLIPARCA', 'data:GIZLIPARCA', 'GIZLIPARCA kisa metin',
      b64(kodla('<?xml GIZLIPARCA')), b64(kodla('%PDF-GIZLIPARCA')), 'GIZLIPARCAGIZLIPARCA', '',
    ];
    for (const g of girdiler) {
      const c = icerikSinifi(g);
      expect(SINIFLAR).toContain(c);
      expect(c).not.toContain('GIZLI');
    }
  });
});

describe('kimlikBicimi', () => {
  it('36 büyük, 36 küçük, karışık, 38 parantezli', () => {
    expect(kimlikBicimi(GUID_B)).toEqual({ uzunluk: 36, parantezli: false, harf: 'büyük' });
    expect(kimlikBicimi(GUID_K)).toEqual({ uzunluk: 36, parantezli: false, harf: 'küçük' });
    expect(kimlikBicimi('3F2504E0-4f89-11d3-9a0c-0305e82c3301')).toEqual({ uzunluk: 36, parantezli: false, harf: 'karışık' });
    expect(kimlikBicimi(`{${GUID_B}}`)).toEqual({ uzunluk: 38, parantezli: true, harf: 'büyük' });
    expect(kimlikBicimi('00000000-0000-0000-0000-000000000000')).toEqual({ uzunluk: 36, parantezli: false, harf: 'yok' });
  });
  it('boş ve dizgi olmayan → null', () => {
    expect(kimlikBicimi('')).toBeNull();
    expect(kimlikBicimi('   ')).toBeNull();
    expect(kimlikBicimi(null)).toBeNull();
    expect(kimlikBicimi(undefined)).toBeNull();
    expect(kimlikBicimi(12345)).toBeNull();
    expect(kimlikBicimi({})).toBeNull();
  });
  it('değer sonuçta görünmez', () => {
    expect(JSON.stringify(kimlikBicimi(GUID_K))).not.toContain('3f25');
  });
});

describe('yasGun', () => {
  const simdi = Date.parse('2026-12-13T12:00:00Z');
  it('ISO tarih-saat, boşluklu tarih-saat, yalnız tarih', () => {
    expect(yasGun('2026-12-10T08:00:00', simdi)).toBe(3);
    expect(yasGun('2026-12-10 08:00:00.000', simdi)).toBe(3);
    expect(yasGun('2026-12-10', simdi)).toBe(3);
    expect(yasGun('2026-12-13', simdi)).toBe(0);
  });
  it('gelecek tarih → null', () => {
    expect(yasGun('2026-12-20', simdi)).toBeNull();
  });
  it('çözülemeyen → null', () => {
    expect(yasGun('belli değil', simdi)).toBeNull();
    expect(yasGun(null, simdi)).toBeNull();
    expect(yasGun(undefined, simdi)).toBeNull();
  });
});
