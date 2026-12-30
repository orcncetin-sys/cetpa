/**
 * gidenBelgeler.test.ts — e-Belge Merkezi'nin GİDEN satırlarını Mikro fatura aynasından TÜRETEN saf işlevin sözleşmesi
 * (şartname «e-belge gece» § 6 EG11; 08.12.2026).
 *
 * NEDEN VAR — «Giden» çekme düğmesi yanlış tabloyu okuyordu, ekran canlıda BOŞTU. Giden belgeler artık `useMikroFaturalar`
 * çıktısından türetilir; kopya yazılmaz. Türetme kuralı yanlış olursa hatanın iki yönü de pahalıdır ve ekranda sessizdir:
 *
 *   • fazla satır: faturasız (seri Q) satış ya da GİB'in tanımadığı fatura «e-belge / Gönderildi» diye görünür (sahte kesinlik);
 *   • eksik satır: geçerli belge listeden düşer ve SAYILMAZSA kimse fark etmez.
 *
 * KİLİTLENEN DEĞİŞMEZLER:
 *   1. Alınan = giden ∧ faturasız değil ∧ GEÇERLİ GİB numarası (GUID biçimli, sıfır değil) ∧ tür 0 / 1. Alanlar tek tek.
 *   2. Giren girmeyen her fatura EN ÇOK BİR yerde sayılır: gelen ve faturasız hiç sayılmaz; UUID'siz `uuidsiz`; UUID'si geçerli
 *      ama türü okunamayan `turuOkunamayan`.
 *   3. UUID ham kullanılmaz: kırpılır, süslü parantez soyulur. Çift satır karşılaştırması parantez ve harf büyüklüğünden bağımsız.
 *   4. Durum SABİT DEĞİL: 'Gönderildi' YALNIZ ölçülmüş olumlu belge kodlarında (1002, 2001, 1006; § 8 EK5). Listede olmayan kod →
 *      «GİB durumu bilinmiyor» + GİB'in metni AYNEN; kod yoksa «GİB durumu bilinmiyor» ve `gibDurumu` alanı YOK.
 *   5. `faturaGuid` yalnız fatura kimliği GUID biçimliyse vardır (PDF düğmesinin koşulu); değilse alan YOK (boş metin değil).
 *   6. Aynı UUID'yi taşıyan iki başlık TEK satırdır; tutar başlıkların toplamı, biri bilinmiyorsa toplam bilinmiyor (NaN) (§ 8 EK8).
 *   7. Tür TEK yardımcıdan (`gecerliEbelgeTuru`): önce GİB'in tipi, yoksa Mikro işareti (§ 8 EK7).
 *
 * MUTASYON AYIRT EDİCİLİĞİ: «biçimsiz» tablosunda iki satır tek bir ölçütü hedefler — tiresi kaymış 36 karakter yalnız
 * `guidBicimli`'ye, sıfır GUID yalnız `ettnGecerli`'ye takılır (ölçütlerden biri silinirse o satır kırılır). Alan iddiaları
 * `toStrictEqual`'dır: `undefined` değerli fazladan anahtar da kırar.
 */
import { describe, it, expect } from 'vitest';
import { gidenEBelgeler, GIB_DURUMU_BILINMIYOR, type GidenEBelge } from './gidenBelgeler';
import type { MikroFatura } from '../../hooks/useMikroFaturalar';
import { guidAnahtari } from '../../lib/ettn';

/** GİB numarası (ETTN) ve Mikro fatura kimliği (`cha_Guid`) — ikisi de GUID ama AYRI değerler. */
const ETTN = '3f2504e0-4f89-41d3-9a0c-0305e82c3301';
const ETTN_BUYUK = '3F2504E0-4F89-41D3-9A0C-0305E82C3301';
const ETTN_2 = '9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d';
const FATURA_KIMLIK = 'a1b2c3d4-e5f6-4789-8abc-def012345678';
const SIFIR_GUID = '00000000-0000-0000-0000-000000000000';

const CARI = new Map<string, string>([['120.01.0042', 'Şirin Yapı İnşaat Ltd. Şti.']]);
const KUME_BOS: ReadonlySet<string> = new Set<string>();

/** Tam okunan giden e-Fatura — öteki fikstürler bunun üstüne yazar. */
const fatura = (ek: Partial<MikroFatura> = {}): MikroFatura => ({
  id: FATURA_KIMLIK, cariKod: '120.01.0042', tarih: '2026-12-05', tutar: 12450.9, faturaNo: 'A-411', seri: 'A', faturasiz: false,
  kdv: 2075.15, matrah: 10375.75, oran: 20, oranKarma: false, yon: 'giden', uuid: ETTN, ebelgeTuru: 0, subeNo: 0, evrakTuru: 'satis', iade: false, ...ek,
});

const turet = (faturalar: MikroFatura[], kume: ReadonlySet<string> = KUME_BOS) => gidenEBelgeler(faturalar, CARI, kume);
/** Tek faturadan çıkan tek satır (satır yoksa test burada düşer). */
const satir = (ek: Partial<MikroFatura> = {}): GidenEBelge => {
  const { belgeler } = turet([fatura(ek)]);
  expect(belgeler).toHaveLength(1);
  return belgeler[0];
};

describe('gidenEBelgeler — alınan fatura: alanlar tek tek', () => {
  it('giden + geçerli UUID + tür 0 → e-fatura satırı (GİB kodu ve açıklamasıyla)', () => {
    const sonuc = turet([fatura({ gibBelgeKodu: '1002', gibBelgeAciklama: 'Fatura zarflandı' })]);
    expect(sonuc).toStrictEqual({
      belgeler: [{
        id: `mf:${FATURA_KIMLIK}`,
        belgeNo: 'A-411',
        alici: 'Şirin Yapı İnşaat Ltd. Şti.',
        vergiNo: '',
        tutar: 12450.9,
        belgeDate: '2026-12-05',
        tur: 'e-fatura',
        durum: 'Gönderildi',
        notes: '',
        kaynak: 'mikro',
        yon: 'giden',
        uuid: ETTN,
        gibDurumu: '1002 — Fatura zarflandı',
        faturaGuid: FATURA_KIMLIK,
        turetilmis: true,
      }],
      turuOkunamayan: 0,
      uuidsiz: 0,
    });
  });

  it('tür 1 → e-arsiv; öteki alanlar aynı kuralla', () => {
    const b = satir({ ebelgeTuru: 1, faturaNo: 'A-412', tarih: '2026-12-06', tutar: 980 });
    expect([b.tur, b.belgeNo, b.belgeDate, b.tutar]).toEqual(['e-arsiv', 'A-412', '2026-12-06', 980]);
    expect(satir({ ebelgeTuru: 0 }).tur).toBe('e-fatura');
  });

  it('her satır `turetilmis: true`, `kaynak: mikro`, `yon: giden` taşır (sil düğmesinin ve belge no üretiminin ayırt edicisi)', () => {
    const { belgeler } = turet([fatura(), fatura({ id: 'b2', uuid: ETTN_2, ebelgeTuru: 1 })]);
    expect(belgeler.map(b => [b.turetilmis, b.kaynak, b.yon])).toEqual([[true, 'mikro', 'giden'], [true, 'mikro', 'giden']]);
  });

  it('sıra girdinin sırasıdır; satır kimliği `mf:` + fatura kimliği (eBelgeler kimlikleriyle çakışmaz)', () => {
    const { belgeler } = turet([fatura({ id: 'k-2', uuid: ETTN_2, faturaNo: 'A-2' }), fatura({ id: 'k-1', faturaNo: 'A-1' })]);
    expect(belgeler.map(b => [b.id, b.belgeNo])).toEqual([['mf:k-2', 'A-2'], ['mf:k-1', 'A-1']]);
  });

  it('`vergiNo` ve `notes` BOŞ metindir (fatura aynasında VKN yok; uydurulmaz)', () => {
    const b = satir();
    expect([b.vergiNo, b.notes]).toEqual(['', '']);
  });
});

describe('gidenEBelgeler — girmeyen ve sayılan faturalar (her fatura en çok BİR sayaçta)', () => {
  interface Vaka { ad: string; ek: Partial<MikroFatura>; satir: number; turuOkunamayan: number; uuidsiz: number }
  const VAKALAR: Vaka[] = [
    { ad: 'giden + UUID + tür 0 (denetim satırı)', ek: {}, satir: 1, turuOkunamayan: 0, uuidsiz: 0 },
    { ad: 'giden + UUID + tür 1 (denetim satırı)', ek: { ebelgeTuru: 1 }, satir: 1, turuOkunamayan: 0, uuidsiz: 0 },
    // Gelen: türü ve UUID'si dolu olsa da e-Belge Merkezi'ne «giden» diye TAŞINMAZ; sayılmaz.
    { ad: 'gelen fatura (UUID ve tür dolu)', ek: { yon: 'gelen' }, satir: 0, turuOkunamayan: 0, uuidsiz: 0 },
    { ad: 'gelen fatura, UUID yok', ek: { yon: 'gelen', uuid: undefined, ebelgeTuru: -1 }, satir: 0, turuOkunamayan: 0, uuidsiz: 0 },
    // Faturasız (seri Q): e-belge DEĞİLDİR (K3). UUID'si olmaması «eksik» değildir: sayılmaz.
    { ad: 'faturasız (seri Q), UUID ve tür dolu', ek: { seri: 'Q', faturasiz: true }, satir: 0, turuOkunamayan: 0, uuidsiz: 0 },
    { ad: 'faturasız (seri Q), UUID yok', ek: { seri: 'Q', faturasiz: true, uuid: undefined }, satir: 0, turuOkunamayan: 0, uuidsiz: 0 },
    { ad: 'faturasız (seri Q), tür -1', ek: { seri: 'Q', faturasiz: true, ebelgeTuru: -1 }, satir: 0, turuOkunamayan: 0, uuidsiz: 0 },
    // UUID'siz: boş / sıfır GUID / biçimsiz.
    { ad: 'UUID alanı yok', ek: { uuid: undefined }, satir: 0, turuOkunamayan: 0, uuidsiz: 1 },
    { ad: 'UUID boş metin', ek: { uuid: '' }, satir: 0, turuOkunamayan: 0, uuidsiz: 1 },
    { ad: 'UUID yalnız boşluk', ek: { uuid: '   ' }, satir: 0, turuOkunamayan: 0, uuidsiz: 1 },
    { ad: 'UUID yalnız süslü parantez', ek: { uuid: '{}' }, satir: 0, turuOkunamayan: 0, uuidsiz: 1 },
    { ad: 'sıfır GUID (yalnız `ettnGecerli` eler)', ek: { uuid: SIFIR_GUID }, satir: 0, turuOkunamayan: 0, uuidsiz: 1 },
    { ad: 'süslü parantezli sıfır GUID', ek: { uuid: `{${SIFIR_GUID}}` }, satir: 0, turuOkunamayan: 0, uuidsiz: 1 },
    { ad: 'biçimsiz: serbest metin', ek: { uuid: 'UUID-1' }, satir: 0, turuOkunamayan: 0, uuidsiz: 1 },
    { ad: 'biçimsiz: 36 karakter ama tiresi kaymış (yalnız `guidBicimli` eler)', ek: { uuid: '3f2504e04-f89-41d3-9a0c-0305e82c3301' }, satir: 0, turuOkunamayan: 0, uuidsiz: 1 },
    { ad: 'biçimsiz: bir karakter eksik', ek: { uuid: ETTN.slice(0, 35) }, satir: 0, turuOkunamayan: 0, uuidsiz: 1 },
    { ad: 'biçimsiz: onaltılık olmayan harf', ek: { uuid: 'zf2504e0-4f89-41d3-9a0c-0305e82c3301' }, satir: 0, turuOkunamayan: 0, uuidsiz: 1 },
    { ad: 'biçimsiz: tiresiz 32 karakter', ek: { uuid: ETTN.replace(/-/g, '') }, satir: 0, turuOkunamayan: 0, uuidsiz: 1 },
    // Türü okunamayan: UUID geçerli, tür 0 / 1 değil.
    { ad: 'tür -1 (bilinmiyor)', ek: { ebelgeTuru: -1 }, satir: 0, turuOkunamayan: 1, uuidsiz: 0 },
    { ad: 'tür 2 (tanınmayan kod)', ek: { ebelgeTuru: 2 }, satir: 0, turuOkunamayan: 1, uuidsiz: 0 },
    { ad: 'tür NaN', ek: { ebelgeTuru: NaN }, satir: 0, turuOkunamayan: 1, uuidsiz: 0 },
    // İkisi birden: fatura YALNIZ `uuidsiz`'de sayılır (`turuOkunamayan` = «geçerli UUID'si olup türü okunamayan»).
    { ad: 'UUID yok VE tür -1 → yalnız uuidsiz', ek: { uuid: undefined, ebelgeTuru: -1 }, satir: 0, turuOkunamayan: 0, uuidsiz: 1 },
    { ad: 'sıfır GUID VE tür -1 → yalnız uuidsiz', ek: { uuid: SIFIR_GUID, ebelgeTuru: -1 }, satir: 0, turuOkunamayan: 0, uuidsiz: 1 },
  ];

  it.each(VAKALAR)('$ad', v => {
    const sonuc = turet([fatura(v.ek)]);
    expect({ satir: sonuc.belgeler.length, turuOkunamayan: sonuc.turuOkunamayan, uuidsiz: sonuc.uuidsiz })
      .toEqual({ satir: v.satir, turuOkunamayan: v.turuOkunamayan, uuidsiz: v.uuidsiz });
  });

  it('karışık liste: sayaçlar TOPLANIR, satırlar yalnız alınanlardır (girmeyen fatura komşusunu düşürmez)', () => {
    const sonuc = turet([
      fatura({ id: 'f1', faturaNo: 'A-1' }),                                   // alınır
      fatura({ id: 'f2', faturaNo: 'A-2', uuid: undefined }),                  // UUID'siz
      fatura({ id: 'f3', faturaNo: 'A-3', uuid: ETTN_2, ebelgeTuru: -1 }),     // türü okunamayan
      fatura({ id: 'f4', faturaNo: 'Q-4', seri: 'Q', faturasiz: true }),       // faturasız: sayılmaz
      fatura({ id: 'f5', faturaNo: 'B-5', yon: 'gelen' }),                     // gelen: sayılmaz
      fatura({ id: 'f6', faturaNo: 'A-6', uuid: SIFIR_GUID }),                 // UUID'siz
      fatura({ id: 'f7', faturaNo: 'A-7', uuid: ETTN_2, ebelgeTuru: 1 }),      // alınır
      fatura({ id: 'f8', faturaNo: 'A-8', uuid: 'UUID-8', ebelgeTuru: -1 }),   // UUID'siz (tür sayacına GİRMEZ)
    ]);
    expect(sonuc.belgeler.map(b => b.belgeNo)).toEqual(['A-1', 'A-7']);
    expect([sonuc.turuOkunamayan, sonuc.uuidsiz]).toEqual([1, 3]);
  });

  it('boş girdi → boş sonuç, sayaçlar 0', () => {
    expect(turet([])).toStrictEqual({ belgeler: [], turuOkunamayan: 0, uuidsiz: 0 });
  });

  it('`faturasiz` YALNIZ `true` iken dışlar (alan `false` olan Q olmayan satış girer)', () => {
    expect(turet([fatura({ faturasiz: false })]).belgeler).toHaveLength(1);
    expect(turet([fatura({ faturasiz: true })]).belgeler).toHaveLength(0);
  });
});

describe('gidenEBelgeler — UUID ham kullanılmaz', () => {
  it.each<[string, string]>([
    ['süslü parantezli', `{${ETTN}}`],
    ['baştan sondan boşluklu', `  ${ETTN}  `],
    ['boşluk + süslü parantez', ` {${ETTN}} `],
  ])('%s UUID soyulur: satır girer, `uuid` alanı parantezsiz ve kırpılmış', (_ad, ham) => {
    const sonuc = turet([fatura({ uuid: ham })]);
    expect([sonuc.belgeler.length, sonuc.uuidsiz]).toEqual([1, 0]);
    expect(sonuc.belgeler[0].uuid).toBe(ETTN);
  });

  it('harf büyüklüğü KORUNUR (soyma yalnız parantez ve boşluktur; XML isteğine Mikro\'nun yazdığı biçim gider)', () => {
    expect(satir({ uuid: `{${ETTN_BUYUK}}` }).uuid).toBe(ETTN_BUYUK);
  });
});

describe('gidenEBelgeler — aynı UUID `eBelgeler`\'de de varsa türetilmiş satır ÜRETİLMEZ (çift satır yok)', () => {
  /** Ekranın kurduğu küme: `new Set(belgeler.map(b => guidAnahtari(b.uuid)))`. */
  const KUME = new Set<string>([guidAnahtari(`{${ETTN_BUYUK}}`)]);

  it('küme anahtarı küçük harf + parantezsizdir (fikstür ekranın kurduğu biçimde)', () => {
    expect([...KUME]).toEqual([ETTN]);
  });

  it.each<[string, string]>([
    ['aynı yazım', ETTN],
    ['BÜYÜK harf', ETTN_BUYUK],
    ['süslü parantezli', `{${ETTN}}`],
    ['süslü parantezli + BÜYÜK harf', `{${ETTN_BUYUK}}`],
    ['boşluklu', ` ${ETTN_BUYUK} `],
  ])('fatura UUID\'si %s → satır yok; hiçbir sayaca da girmez', (_ad, ham) => {
    expect(turet([fatura({ uuid: ham })], KUME)).toStrictEqual({ belgeler: [], turuOkunamayan: 0, uuidsiz: 0 });
  });

  it('kümede OLMAYAN UUID\'li fatura girer; kümedeki komşusu düşer', () => {
    const sonuc = turet([fatura({ id: 'var', faturaNo: 'A-1' }), fatura({ id: 'yok', faturaNo: 'A-2', uuid: ETTN_2 })], KUME);
    expect(sonuc.belgeler.map(b => b.belgeNo)).toEqual(['A-2']);
    expect([sonuc.turuOkunamayan, sonuc.uuidsiz]).toEqual([0, 0]);
  });

  it('küme başka UUID taşıyorsa satır DÜŞMEZ (karşılaştırma gerçekten UUID\'ye bakıyor)', () => {
    expect(turet([fatura()], new Set<string>([ETTN_2])).belgeler).toHaveLength(1);
  });

  it('küme fatura KİMLİĞİNİ taşıyorsa satır düşmez: karşılaştırılan GİB numarasıdır, `id` değil', () => {
    expect(turet([fatura()], new Set<string>([FATURA_KIMLIK])).belgeler).toHaveLength(1);
  });
});

describe('gidenEBelgeler — durum sabit DEĞİL: GİB belge kodu yoksa «Gönderildi» DENMEZ', () => {
  it('sabit metin tam Türkçe karakterle (ekrana aynen basılır)', () => {
    expect(GIB_DURUMU_BILINMIYOR).toBe('GİB durumu bilinmiyor');
    expect(GIB_DURUMU_BILINMIYOR.includes(String.fromCharCode(0x307))).toBe(false);   // birleşik nokta yok: «İ» tek kod noktası
  });

  it('kod + açıklama → durum «Gönderildi», `gibDurumu` «kod — açıklama»', () => {
    const b = satir({ gibBelgeKodu: '1002', gibBelgeAciklama: 'Fatura zarflandı' });
    expect([b.durum, b.gibDurumu]).toEqual(['Gönderildi', '1002 — Fatura zarflandı']);
  });

  it('kod var, açıklama yok → `gibDurumu` YALNIZ kod (sonda ayraç / «undefined» yok)', () => {
    const b = satir({ gibBelgeKodu: '2001' });
    expect([b.durum, b.gibDurumu]).toEqual(['Gönderildi', '2001']);
    const bosAciklama = satir({ gibBelgeKodu: '2001', gibBelgeAciklama: '' });
    expect(bosAciklama.gibDurumu).toBe('2001');
  });

  it.each<[string, Partial<MikroFatura>]>([
    ['kod alanı yok', {}],
    ['kod boş metin', { gibBelgeKodu: '' }],
    ['kod yok ama açıklama var (açıklama tek başına kanıt değil)', { gibBelgeAciklama: 'Başarıyla tamamlandı' }],
  ])('%s → durum «GİB durumu bilinmiyor», `gibDurumu` alanı YOK', (_ad, ek) => {
    const b = satir(ek);
    expect(b.durum).toBe('GİB durumu bilinmiyor');
    expect(b.durum).toBe(GIB_DURUMU_BILINMIYOR);
    expect('gibDurumu' in b).toBe(false);
  });

  it('UUID + tür dolu olması gönderim kanıtı SAYILMAZ: iki faturadan yalnız kodu olan «Gönderildi»', () => {
    const { belgeler } = turet([fatura({ id: 'k1', gibBelgeKodu: '1002' }), fatura({ id: 'k2', uuid: ETTN_2 })]);
    expect(belgeler.map(b => b.durum)).toEqual(['Gönderildi', GIB_DURUMU_BILINMIYOR]);
    expect(belgeler.filter(b => b.durum === 'Gönderildi')).toHaveLength(1);   // «Gönderilen» sayacının okuduğu alan
  });

  // § 8 EK5 (inceleme 1, bulgu 5): eskiden HER dolu kod yeşil «Gönderildi» sayılıyordu; olumsuz / ölçülmemiş bir kod geldiğinde
  // muhasebeci belgenin GİB'e ulaştığını sanardı. «Gönderildi» yalnız ÖLÇÜLMÜŞ olumlu kodlarda (lib/gibDurum.GIB_ULASTI_KODLARI).
  it.each<[string, string]>([
    ['1002', 'Fatura zarflandı'],
    ['2001', 'Fatura kabul edildi'],
    ['1006', 'e-Arşiv faturası imzalandı'],
  ])('ölçülmüş olumlu belge kodu %s → «Gönderildi», altında GİB\'in metni', (kod, aciklama) => {
    const b = satir({ gibBelgeKodu: kod, gibBelgeAciklama: aciklama });
    expect([b.durum, b.gibDurumu]).toEqual(['Gönderildi', `${kod} — ${aciklama}`]);
  });

  it.each<[string, string, string]>([
    ['1230', 'Hedeften sistem yanıtı başarısız geldi', '1230 — Hedeften sistem yanıtı başarısız geldi'],
    ['1300', 'Başarıyla tamamlandı', '1300 — Başarıyla tamamlandı'],        // GİB ZARF kodu; BELGE kodu olarak ölçülmedi → başarı sayılmaz
    ['2002', 'Fatura red edildi', '2002 — Fatura red edildi'],              // kancada düşer; buraya gelse de «Gönderildi» DENMEZ
    ['1001', '', '1001'],                                                   // açıklamasız, listede olmayan kod
  ])('listede OLMAYAN belge kodu «%s» → «GİB durumu bilinmiyor» (nötr), `gibDurumu` GİB\'in metni AYNEN; «Gönderilen» sayılmaz', (kod, aciklama, metin) => {
    const b = satir({ gibBelgeKodu: kod, ...(aciklama ? { gibBelgeAciklama: aciklama } : {}) });
    expect([b.durum, b.gibDurumu]).toEqual([GIB_DURUMU_BILINMIYOR, metin]);
    expect(b.durum).not.toBe('Gönderildi');
  });
});

describe('gidenEBelgeler — `faturaGuid` (PDF `Fatura_Guid`): yalnız fatura kimliği GUID biçimliyse', () => {
  it.each<[string, string, string]>([
    ['düz GUID', FATURA_KIMLIK, FATURA_KIMLIK],
    ['süslü parantezli GUID → soyulmuş', `{${FATURA_KIMLIK}}`, FATURA_KIMLIK],
    ['boşluklu + süslü parantezli → soyulmuş', ` {${FATURA_KIMLIK}} `, FATURA_KIMLIK],
    ['BÜYÜK harfli GUID → harf büyüklüğü korunur', FATURA_KIMLIK.toUpperCase(), FATURA_KIMLIK.toUpperCase()],
  ])('%s', (_ad, kimlik, beklenen) => {
    const b = satir({ id: kimlik });
    expect(b.faturaGuid).toBe(beklenen);
    expect(b.id).toBe(`mf:${kimlik}`);          // satır kimliği HAM fatura kimliğinden; `faturaGuid` soyulmuş hâli
  });

  it.each<[string, string]>([
    ['kiracı önekli kimlik', 'cetpa__A-411'],
    ['rastgele belge kimliği', 'Xk29fLmQp0aZr7TtYw3B'],
    ['sayı metni', '411'],
    ['boş metin', ''],
    ['tiresi kaymış 36 karakter', 'a1b2c3d4e-5f6-4789-8abc-def012345678'],
  ])('kimlik GUID biçimli değilse (%s) alan YOK — satır yine girer, PDF düğmesi çizilmez', (_ad, kimlik) => {
    const b = satir({ id: kimlik });
    expect('faturaGuid' in b).toBe(false);
    expect(b.id).toBe(`mf:${kimlik}`);
    expect(b.uuid).toBe(ETTN);                  // GİB numarası etkilenmez
  });

  it('`faturaGuid` GİB numarası DEĞİLDİR: fatura kimliğinden gelir, `uuid` ayrı alandır', () => {
    const b = satir();
    expect([b.faturaGuid, b.uuid]).toEqual([FATURA_KIMLIK, ETTN]);
    expect(b.faturaGuid).not.toBe(b.uuid);
  });
});

describe('gidenEBelgeler — alıcı adı ve tutar', () => {
  it('cari adı haritadan', () => {
    expect(satir().alici).toBe('Şirin Yapı İnşaat Ltd. Şti.');
  });

  it('haritada yoksa cari KODU', () => {
    expect(satir({ cariKod: '120.01.0999' }).alici).toBe('120.01.0999');
  });

  it('haritadaki ad boş metinse cari kodu (boş hücre basılmaz)', () => {
    const b = gidenEBelgeler([fatura({ cariKod: '120.01.0077' })], new Map([['120.01.0077', '']]), KUME_BOS).belgeler[0];
    expect(b.alici).toBe('120.01.0077');
  });

  it('kod da boşsa «—»', () => {
    expect(satir({ cariKod: '' }).alici).toBe('—');
  });

  it('harita anahtarı kodun KENDİSİDİR: farklı yazılmış kod eşleşmez → koda düşer (yakın koddan ad uydurulmaz)', () => {
    // Harita `'120.01.0042'` taşıyor; `'120.01.42'` başka bir cari olabilir.
    expect(satir({ cariKod: '120.01.42' }).alici).toBe('120.01.42');
  });

  it('tutar aynen taşınır: bilinen sayı, meşru 0, negatif (iade)', () => {
    expect(satir({ tutar: 12450.9 }).tutar).toBe(12450.9);
    expect(satir({ tutar: 0 }).tutar).toBe(0);
    expect(satir({ tutar: -450 }).tutar).toBe(-450);
  });

  it('tutar NaN (bilinmiyor) AYNEN taşınır: 0 YAPILMAZ, satır da düşmez (`paraYaz` «—» basar)', () => {
    const sonuc = turet([fatura({ tutar: NaN })]);
    expect(sonuc.belgeler).toHaveLength(1);
    expect(Number.isNaN(sonuc.belgeler[0].tutar)).toBe(true);
    expect(sonuc.belgeler[0].tutar).not.toBe(0);
    expect([sonuc.turuOkunamayan, sonuc.uuidsiz]).toEqual([0, 0]);
  });
});

// 08.12.2026 (canlı ölçüm, evrak 474): Mikro'nun işlem türü «e-Arşiv» derken GİB belgeyi e-FATURA olarak tanıyabiliyor. Gece
// taraması YANIT VEREN tipi yazar (`gibBelgeTipi`); sekme önce ona göre seçilir. Giden belge e-Fatura da e-Arşiv de olabilir.
describe('tür: önce GİB\'in yanıt verdiği tip, yoksa Mikro\'nun işlem türü', () => {
  it('çelişkide GİB\'in dediği geçerli: Mikro e-Arşiv (1), GİB e-Fatura (0) → e-fatura; tersi → e-arsiv', () => {
    expect(turet([fatura({ ebelgeTuru: 1, gibBelgeTipi: 0, gibBelgeKodu: '1002' })]).belgeler.map(b => b.tur)).toEqual(['e-fatura']);
    expect(turet([fatura({ ebelgeTuru: 0, gibBelgeTipi: 1, gibBelgeKodu: '1006' })]).belgeler.map(b => b.tur)).toEqual(['e-arsiv']);
  });
  it('GİB tipi yoksa Mikro\'nun türü: 0 → e-fatura, 1 → e-arsiv', () => {
    expect(turet([fatura({ ebelgeTuru: 0 }), fatura({ id: 'b1b2c3d4-e5f6-4789-8abc-def012345678', uuid: ETTN_2, ebelgeTuru: 1 })]).belgeler.map(b => b.tur)).toEqual(['e-fatura', 'e-arsiv']);
  });
  it('Mikro türü okunamıyor (-1) ama GİB tipi biliniyor → satır LİSTELENİR ve «türü okunamadı» SAYILMAZ', () => {
    const r = turet([fatura({ ebelgeTuru: -1, gibBelgeTipi: 1, gibBelgeKodu: '1006' })]);
    expect(r.belgeler.map(b => b.tur)).toEqual(['e-arsiv']);
    expect(r.turuOkunamayan).toBe(0);
  });
  it('ikisi de yoksa satır yok, sayılır', () => {
    const r = turet([fatura({ ebelgeTuru: -1 })]);
    expect([r.belgeler.length, r.turuOkunamayan]).toEqual([0, 1]);
  });
});

// § 8 EK8 (inceleme 1, bulgu 8): Mikro'da aynı evrak numarasında iki başlık aynı `cha_uuid`'i taşıyabiliyor (ölçülen belge: 3.000 +
// 12.000 = 15.000 TL). Eskiden tek GİB belgesi aynı numara ve aynı UUID ile İKİ satır oluyordu; satır tutarları başlık tutarıydı
// (hiçbiri belgenin toplamı değil), «Toplam Belge» ve «Gönderilen» sayaçları bir fazla sayıyordu.
describe('gidenEBelgeler — aynı UUID\'yi taşıyan iki başlık TEK satır; tutar başlıkların toplamı', () => {
  const B1 = 'b1b2c3d4-e5f6-4789-8abc-def012345678';
  const B2 = 'c1b2c3d4-e5f6-4789-8abc-def012345678';

  it('iki başlık (3.000 + 12.000) → 1 satır, tutar 15.000; öteki alanlar İLK başlıktan; sayaçlar 0', () => {
    const sonuc = turet([
      fatura({ id: B1, faturaNo: 'A-246', tutar: 3000, gibBelgeKodu: '1006', gibBelgeAciklama: 'e-Arşiv faturası imzalandı', ebelgeTuru: 1 }),
      fatura({ id: B2, faturaNo: 'A-246', tutar: 12000, gibBelgeKodu: '1006', gibBelgeAciklama: 'e-Arşiv faturası imzalandı', ebelgeTuru: 1 }),
    ]);
    expect(sonuc.belgeler.map(b => [b.id, b.belgeNo, b.tur, b.durum, b.tutar, b.faturaGuid, b.uuid])).toEqual([
      [`mf:${B1}`, 'A-246', 'e-arsiv', 'Gönderildi', 15000, B1, ETTN],
    ]);
    expect([sonuc.turuOkunamayan, sonuc.uuidsiz]).toEqual([0, 0]);
  });

  it('eşleşme `guidAnahtari` ile: süslü parantez / harf büyüklüğü farkı iki başlığı AYIRMAZ', () => {
    const { belgeler } = turet([fatura({ id: B1, tutar: 100, uuid: `{${ETTN_BUYUK}}` }), fatura({ id: B2, tutar: 250, uuid: ` ${ETTN} ` })]);
    expect(belgeler.map(b => [b.id, b.tutar, b.uuid])).toEqual([[`mf:${B1}`, 350, ETTN_BUYUK]]);
  });

  it.each<[string, number, number]>([
    ['ikinci başlığın tutarı bilinmiyor', 3000, NaN],
    ['ilk başlığın tutarı bilinmiyor', NaN, 12000],
    ['ikisi de bilinmiyor', NaN, NaN],
  ])('%s → TEK satır, toplam BİLİNMİYOR (NaN; bilinen yarı «toplam» diye basılmaz)', (_ad, t1, t2) => {
    const { belgeler } = turet([fatura({ id: B1, tutar: t1 }), fatura({ id: B2, tutar: t2 })]);
    expect(belgeler).toHaveLength(1);
    expect(Number.isNaN(belgeler[0].tutar)).toBe(true);
  });

  it('üç başlık → tek satır, üçünün toplamı; iade başlığı (negatif) toplamdan düşer', () => {
    const { belgeler } = turet([fatura({ id: B1, tutar: 1000 }), fatura({ id: B2, tutar: 2500 }), fatura({ id: 'k-3', tutar: -500 })]);
    expect(belgeler.map(b => b.tutar)).toEqual([3000]);
  });

  it('FARKLI UUID\'li komşu fatura birleşmez: ayrı satır, kendi tutarıyla (araya girse de)', () => {
    const { belgeler } = turet([
      fatura({ id: B1, faturaNo: 'A-246', tutar: 3000 }),
      fatura({ id: 'k-9', faturaNo: 'A-247', tutar: 777, uuid: ETTN_2 }),
      fatura({ id: B2, faturaNo: 'A-246', tutar: 12000 }),
    ]);
    expect(belgeler.map(b => [b.belgeNo, b.tutar])).toEqual([['A-246', 15000], ['A-247', 777]]);
  });

  it('UUID `eBelgeler`\'de de varsa iki başlıktan da satır ÜRETİLMEZ (mevcut kural bozulmadı); girdi faturaları DEĞİŞTİRİLMEZ', () => {
    const girdi = [fatura({ id: B1, tutar: 3000 }), fatura({ id: B2, tutar: 12000 })];
    expect(turet(girdi, new Set<string>([ETTN]))).toStrictEqual({ belgeler: [], turuOkunamayan: 0, uuidsiz: 0 });
    expect(turet(girdi).belgeler.map(b => b.tutar)).toEqual([15000]);
    expect(turet(girdi).belgeler.map(b => b.tutar)).toEqual([15000]);        // ikinci koşu aynı sonucu verir (toplam girdiye yazılmıyor)
    expect(girdi.map(f => f.tutar)).toEqual([3000, 12000]);
  });
});
