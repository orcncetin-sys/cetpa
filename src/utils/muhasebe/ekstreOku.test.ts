/**
 * ekstreOku.test.ts — banka ekstresi CSV okuyucusu. Bütün veri uydurmadır («Örnek Banka», «Örnek Yapı A.Ş.»).
 */
import { describe, it, expect } from 'vitest';
import { ekstreMetni, ekstreOku, metniKes, type EkstreSonucu } from './ekstreOku';

const oku = (...satirlar: string[]): EkstreSonucu => {
  const r = ekstreOku(satirlar.join('\n'));
  if (r.taninmadi) throw new Error(`tanınmadı: ${r.neden}`);
  return r;
};
const B = 'Tarih;Saat;Tutar;Bakiye;Açıklama';
const tutarlar = (r: EkstreSonucu) => r.satirlar.map(x => x.tutar);

describe('ekstreOku: başlık', () => {
  it('bilgi satırlı, «;» ayraçlı, yeniden eskiye sıralı, alt bilgili metin (satır sonu «;»)', () => {
    const r = oku(
      'Örnek Banka Hesap Hareketleri;',
      'Müşteri;Örnek Yapı A.Ş.;',
      'Tarih Aralığı;01.03.2026 - 05.03.2026;Tutar Aralığı;Tümü;',
      'Kullanılabilir Bakiye;1.050,00 TL;',
      ';',
      'İşlem Tarihi;Valör Tarihi;Açıklama;İşlem Tutarı;Bakiye;Dekont No;',
      '05/03/2026;05/03/2026;Ödeme;-50,00 TL;1.050,00 TL;D-2;',
      '02/03/2026;02/03/2026;Tahsilat;100,00 TL;1.100,00 TL;D-1;',
      ';',
      'Bu döküm bilgi amaçlıdır.;',
      '',
    );
    expect(r.satirlar).toEqual([
      { tarih: '2026-03-02', tutar: 100, bakiye: 1100, aciklama: 'Tahsilat', referans: 'D-1' },
      { tarih: '2026-03-05', tutar: -50, bakiye: 1050, aciklama: 'Ödeme', referans: 'D-2' },
    ]);
    expect(r).toMatchObject({
      hatalar: [], sifirTutarli: 0, zincirKirigi: 0, yonBelirsiz: false, isaretSupheli: false, birimler: ['TRY'],
      ilkTarih: '2026-03-02', sonTarih: '2026-03-05', girisToplami: 100, cikisToplami: 50,
    });
  });

  it('tarih ve tutar içeren bilgi satırı ile «Kullanılabilir Bakiye» satırı başlık sanılmaz', () => {
    const r = oku(
      'Tarih Aralığı;x;Tutar Aralığı;Tümü',
      'Tarih;Tutar;Kullanılabilir Bakiye',
      'Tarih;Tutar;Bakiye',
      '02.03.2026;100;1100',
    );
    expect(r.satirlar).toHaveLength(1);
    expect(r.hatalar).toEqual([]);
  });

  it('başlıksız metin tanınmaz', () => {
    expect(ekstreOku('a;b;c\n1;2;3')).toEqual({ taninmadi: true, neden: 'sutun' });
    expect(ekstreOku('')).toEqual({ taninmadi: true, neden: 'sutun' });
  });

  it.each([
    ['Tarih;Bakiye Tutarı;İşlem Tutarı', '02.03.2026;1100;100'],
    ['Tarih;Bakiye;Kullanılabilir Bakiye Tutarı;İşlem Tutarı', '02.03.2026;1100;7;100'],
    ['Tarih;Kullanılabilir Bakiye;İşlem Tutarı;Bakiye', '02.03.2026;7;100;1100'],
    ['Valör Tarihi;İşlem Tarihi;Tutar;Bakiye', '09.09.2026;02.03.2026;100;1100'],
    ['Valör Tarihi;Tarih;Tutar;Bakiye', '09.09.2026;02.03.2026;100;1100'],
    ['TARIH;TUTAR;BAKIYE;ACIKLAMA', '02.03.2026;100;1100;a'],
    ['Sıra;Tarih;Tutar;Bakiye', '1;02.03.2026;100;1100'],
    ['Tarih,Tutar,Bakiye', '02.03.2026,100,1100'],
    ['Tarih\tTutar\tBakiye', '02.03.2026\t100\t1100'],
  ])('sütunlar doğru seçilir: %s', (baslik, satir) => {
    expect(oku(baslik, satir).satirlar[0]).toMatchObject({ tarih: '2026-03-02', tutar: 100, bakiye: 1100 });
  });

  it.each(['Tarih;Borç Tutarı;Alacak Tutarı;Bakiye', 'Tarih;Tutar;B/A;Bakiye'])('borç / alacak biçimi desteklenmez: %s', (baslik) => {
    expect(ekstreOku(`${baslik}\n02.03.2026;1;2;3`)).toEqual({ taninmadi: true, neden: 'borc-alacak' });
  });
});

describe('ekstreOku: işaret ve tırnak', () => {
  it('çıkışları da artı yazılmış dosyada isaretSupheli', () => {
    const r = oku('Tarih;Tutar;Bakiye', '02.03.2026;50;950', '03.03.2026;50;900', '04.03.2026;50;850');
    expect(r.isaretSupheli).toBe(true);
  });
  it('işaretli dosyada isaretSupheli değil', () => {
    const r = oku('Tarih;Tutar;Bakiye', '02.03.2026;-50;950', '03.03.2026;-50;900', '04.03.2026;20;920');
    expect(r.isaretSupheli).toBe(false);
  });
  it('kapanmayan tırnak hatalara girer, sonraki satırlar sessizce yutulmaz', () => {
    const r = oku('Tarih;Tutar;Bakiye;Açıklama', '02.03.2026;1;101;ok', '03.03.2026;1;102;"açık kaldı', '04.03.2026;1;103;a', '05.03.2026;1;104;b');
    expect(r.hatalar).toEqual([{ satirNo: 3, neden: 'tırnak işareti kapanmıyor' }]);
    expect(r.satirlar).toHaveLength(1);
  });
});

describe('ekstreOku: birim, tarih, saat', () => {
  it('TL ve TRY tek birimdir', () => {
    expect(oku('Tarih;Tutar;Bakiye', '02.03.2026;1 TL;101TRY').birimler).toEqual(['TRY']);
  });
  it('döviz soneki toplanır; soneksiz dosyada birim yok', () => {
    expect(oku('Tarih;Tutar;Bakiye', '02.03.2026;1.000,00 USD;1.000,00 USD').birimler).toEqual(['USD']);
    expect(oku('Tarih;Tutar;Bakiye', '02.03.2026;1;101').birimler).toEqual([]);
  });

  it.each([
    ['02.03.2026', undefined], ['02/03/2026', undefined], ['2026-03-02', undefined],
    ['02.03.2026 14:22', '14:22'], ['02.03.2026 14:22:05', '14:22'], ['2026-03-02-14.22.05.123456', '14:22'],
  ])('tarih biçimi %s', (hucre, saat) => {
    const [x] = oku('Tarih;Tutar;Bakiye', `${hucre};1;101`).satirlar;
    expect(x.tarih).toBe('2026-03-02');
    expect(x.saat).toBe(saat);
    expect('saat' in x).toBe(saat !== undefined);
  });

  it.each([
    ['14:22:05', '14:22'], ['9:05', '09:05'], ['09.05', '09:05'], ['23.59.59', '23:59'],
    ['', undefined], ['öğlen', undefined], ['24:00', undefined], ['10:60', undefined],
  ])('saat sütunu «%s»', (hucre, saat) => {
    const [x] = oku(B, `02.03.2026;${hucre};1;101;a`).satirlar;
    expect(x.saat).toBe(saat);
    expect('saat' in x).toBe(saat !== undefined);
  });

  it('saat sütunu tarih hücresindeki saatten önceliklidir', () => {
    expect(oku(B, '02.03.2026 08:00;14:22;1;101;a').satirlar[0].saat).toBe('14:22');
  });
});

describe('ekstreOku: sayılar', () => {
  it.each([
    ['-45.000,00 TL', -45000], ['6.200,78 TL', 6200.78], ['464.55', 464.55], ['12.5', 12.5], ['1.234', 1234],
    ['12,5', 12.5], ['-0,80 TL', -0.8], ['+15,96', 15.96], ['1234567,89', 1234567.89], ['1234567.89', 1234567.89],
    ['1.234.567', 1234567], ['999.999.999.999,99', 999999999999.99],
  ])('okunur: %s', (hucre, sayi) => {
    const r = oku('Tarih;Tutar;Bakiye', `02.03.2026;${hucre};1`);
    expect(r.hatalar).toEqual([]);
    expect(tutarlar(r)).toEqual([sayi]);
  });

  it.each([
    '45.000,00-', '45,00 TL.', '(45,00)', '−45,00', '1,234,567', '1,234', '1.23.456', '0.500', '0.123,00',
    '02.03.2026', '', '1.000.000.000.000', '-1000000000000',
  ])('okunamaz: «%s»', (hucre) => {
    const r = oku('Tarih;Tutar;Bakiye', `02.03.2026;${hucre};1`, `02.03.2026;1;${hucre}`);
    expect(r.satirlar).toEqual([]);
    expect(r.hatalar).toEqual([{ satirNo: 2, neden: 'tutar okunamadı' }, { satirNo: 3, neden: 'bakiye okunamadı' }]);
  });
});

describe('ekstreOku: satır sınıfı', () => {
  it('dört durum ve takvimde olmayan tarih', () => {
    const r = oku(
      'Tarih;Tutar;Bakiye',
      '02.03.2026;1;101',        // veri
      '31.02.2026;1;102',        // takvimde yok
      '03.03.2026;x;103',        // tutar okunamadı
      'Devir;1;104',             // tarih okunamadı
      'Toplam;;104',             // veri satırı değil
      '',                        // veri satırı değil
      '31.02.2026;;',            // takvimde yok
    );
    expect(r.satirlar).toHaveLength(1);
    expect(r.hatalar).toEqual([
      { satirNo: 3, neden: 'tarih takvimde yok' },
      { satirNo: 4, neden: 'tutar okunamadı' },
      { satirNo: 5, neden: 'tarih okunamadı' },
      { satirNo: 8, neden: 'tarih takvimde yok' },
    ]);
  });

  it('satır numarası bilgi satırlarını ve tırnak içindeki satır sonlarını sayar', () => {
    const r = ekstreOku('Örnek Banka\r\n\r\nTarih;Tutar;Bakiye;Açıklama\r\n02.03.2026;1;101;"iki\r\nsatır"\r\n03.03.2026;x;102;a\r\n');
    if (r.taninmadi) throw new Error('tanınmadı');
    expect(r.satirlar[0].aciklama).toBe('iki\nsatır');
    expect(r.hatalar).toEqual([{ satirNo: 6, neden: 'tutar okunamadı' }]);
  });

  it('sıfır tutarlı satır sayılır ve alınmaz', () => {
    const r = oku('Tarih;Tutar;Bakiye', '02.03.2026;0,00;100', '02.03.2026;-0;100', '03.03.2026;1;101');
    expect(r.sifirTutarli).toBe(2);
    expect(tutarlar(r)).toEqual([1]);
  });

  it('açıklama 500, referans 200 karaktere kesilir; boş referans konmaz', () => {
    const r = oku('Tarih;Tutar;Bakiye;Açıklama;Referans', `02.03.2026;1;101; ${'a'.repeat(600)} ;${'r'.repeat(300)}`, '03.03.2026;1;102;b; ');
    expect(r.satirlar[0].aciklama).toBe('a'.repeat(500));
    expect(r.satirlar[0].referans).toBe('r'.repeat(200));
    expect('referans' in r.satirlar[1]).toBe(false);
  });
});

describe('ekstreOku: zaman yönü', () => {
  it('yeniden eskiye dosya çevrilir', () => {
    const r = oku('Tarih;Tutar;Bakiye', '04.03.2026;20;920', '03.03.2026;-50;900', '02.03.2026;-50;950');
    expect(tutarlar(r)).toEqual([-50, -50, 20]);
    expect(r.zincirKirigi).toBe(0);
    expect(r.yonBelirsiz).toBe(false);
  });
  it('zinciri iki yönde de tutan iki günlü saatsiz dosya tarihten çevrilir', () => {
    const r = oku('Tarih;Tutar;Bakiye', '03.03.2026;-40;1000', '02.03.2026;40;1040');
    expect(tutarlar(r)).toEqual([40, -40]);
    expect(r.zincirKirigi).toBe(0);
  });
  it('tek günlük yeniden eskiye +X / −X dosyası saatle doğru yöne çevrilir', () => {
    const r = oku(B, '02.03.2026;11:00;-40;1000;a', '02.03.2026;10:00;40;1040;b');
    expect(tutarlar(r)).toEqual([40, -40]);
    expect(r.yonBelirsiz).toBe(false);
  });
  it.each([
    ['saatsiz', ['', '']],
    ['bütün saatleri aynı', ['10:00', '10:00']],
    ['saati yalnız bir satırda olan', ['11:00', '']],
  ])('tek günlük %s +X / −X dosyası yön belirsiz (dosya sırası korunur)', (_ad, [a, b]) => {
    const r = oku(B, `02.03.2026;${a};-40;1000;a`, `02.03.2026;${b};40;1040;b`);
    expect(r.yonBelirsiz).toBe(true);
    expect(tutarlar(r)).toEqual([-40, 40]);
  });
  it('tek günlük dosyada yön zincirden bulunur', () => {
    const r = oku('Tarih;Tutar;Bakiye', '02.03.2026;30;1130', '02.03.2026;100;1100');
    expect(tutarlar(r)).toEqual([100, 30]);
    expect(r.zincirKirigi).toBe(0);
  });
  it('tek satırlık dosyada yön sorunu yok', () => {
    expect(oku('Tarih;Tutar;Bakiye', '02.03.2026;1;101').yonBelirsiz).toBe(false);
  });
  it('ortasından satır çıkarılmış dosyada zincirKirigi 1', () => {
    const r = oku('Tarih;Tutar;Bakiye', '02.03.2026;100;1100', '03.03.2026;100;1200', '05.03.2026;100;1400');
    expect(r.zincirKirigi).toBe(1);
  });
});

describe('metniKes ve metin temizliği', () => {
  it('NUL atılır, sınıra kesilir', () => {
    expect(metniKes('a\u0000b\u0000cd', 3)).toBe('abc');
  });
  it('kesimde eşi kalmayan yüksek vekil atılır; sınıra tam sığan emoji korunur', () => {
    expect(metniKes(`${'a'.repeat(499)}😀`, 500)).toBe('a'.repeat(499));
    expect(metniKes(`${'a'.repeat(498)}😀`, 500)).toBe(`${'a'.repeat(498)}😀`);
  });
  it('okuyucu açıklamayı ve referansı aynı kuralla keser', () => {
    const r = oku('Tarih;Tutar;Bakiye;Açıklama;Referans',
      `02.03.2026;1;101;${'a'.repeat(499)}😀;${'r'.repeat(199)}😀`,
      `03.03.2026;1;102;x\u0000y;\u0000`,
      `04.03.2026;1;103;${'a'.repeat(498)}😀;${'r'.repeat(198)}😀`);
    expect(r.satirlar.map(x => x.aciklama)).toEqual(['a'.repeat(499), 'xy', `${'a'.repeat(498)}😀`]);
    expect(r.satirlar.map(x => x.referans)).toEqual(['r'.repeat(199), undefined, `${'r'.repeat(198)}😀`]);
    expect('referans' in r.satirlar[1]).toBe(false);
  });
});

describe('ekstreOku: seçim kuralları', () => {
  it('aynı dakikada iki satırı olan tek günlük yeniden eskiye dosya saatle çevrilir', () => {
    const r = oku(B, '02.03.2026;11:00;40;1040;a', '02.03.2026;10:00;-40;1000;b', '02.03.2026;10:00;40;1040;c');
    expect(r.yonBelirsiz).toBe(false);
    expect(r.satirlar.map(x => x.aciklama)).toEqual(['c', 'b', 'a']);
  });
  it('birim soneki yalnız bakiye hücresindeyse de toplanır', () => {
    expect(oku('Tarih;Tutar;Bakiye', '02.03.2026;1;101 USD').birimler).toEqual(['USD']);
  });
  it('tek tarih sütunu «Valör Tarihi» ise o seçilir', () => {
    expect(oku('Valör Tarihi;Tutar;Bakiye', '02.03.2026;1;101').satirlar[0].tarih).toBe('2026-03-02');
  });
});

describe('ekstreMetni', () => {
  const tampon = (b: number[]) => new Uint8Array(b).buffer;
  const utf8 = (m: string) => [...new TextEncoder().encode(m)];
  it('UTF-8 BOM atılır', () => expect(ekstreMetni(tampon([0xef, 0xbb, 0xbf, ...utf8('Açıklama İş')]))).toBe('Açıklama İş'));
  it('BOM olmayan UTF-8', () => expect(ekstreMetni(tampon(utf8('Açıklama İş')))).toBe('Açıklama İş'));
  it('windows-1254', () => {
    // «Açıklama İş»: ç=E7, ı=FD, İ=DD, ş=FE
    expect(ekstreMetni(tampon([0x41, 0xe7, 0xfd, 0x6b, 0x6c, 0x61, 0x6d, 0x61, 0x20, 0xdd, 0xfe]))).toBe('Açıklama İş');
  });
});
