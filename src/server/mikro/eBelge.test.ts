import { describe, it, expect } from 'vitest';
import { eBelgeTutarAnahtari, eBelgeNormalize, eBelgeleriNormalize, cariHareketYonOzeti } from './eBelge';

describe('eBelgeTutarAnahtari — ödenecek tutarın kolonu: en-spesifikten-genele, yan tutarlar DIŞLANIR', () => {
  it('KDV / iskonto / matrah / Guid kolonları toplam sanılmaz (eski gevşek /tutar|meblag|toplam/ ilk eşleşeni alıyordu) — mutasyon-ayırt-edici', () => {
    expect(eBelgeTutarAnahtari(['kdv_tutar', 'iskonto_toplam', 'matrah_tutar', 'tutar_Guid', 'odenecek_tutar'])).toBe('odenecek_tutar');
    expect(eBelgeTutarAnahtari(['KdvTutari', 'GenelToplam'])).toBe('GenelToplam');
  });
  it('öncelik: ödenecek > genel toplam > toplam > meblağ > tutar', () => {
    expect(eBelgeTutarAnahtari(['tutar', 'meblag', 'toplam', 'genel_toplam', 'odenecek'])).toBe('odenecek');
    expect(eBelgeTutarAnahtari(['tutar', 'cha_meblag'])).toBe('cha_meblag');
    expect(eBelgeTutarAnahtari(['fatura_tutar'])).toBe('fatura_tutar');
  });
  it('"KDV/vergi DÂHİL" toplam yan tutar DEĞİLDİR — ödenecek tutarın ta kendisidir', () => {
    expect(eBelgeTutarAnahtari(['kdv_tutar', 'kdv_dahil_toplam'])).toBe('kdv_dahil_toplam');
    expect(eBelgeTutarAnahtari(['vergi_tutari', 'VergiDahilTutar'])).toBe('VergiDahilTutar');
    expect(eBelgeTutarAnahtari(['kdv_haric_tutar', 'kdv_tutar'])).toBeNull(); // hariç = matrah, ödenecek değil
  });
  it('yalnız yan tutarlar varsa anahtar YOK (uydurulmaz)', () => {
    expect(eBelgeTutarAnahtari(['kdv_tutar', 'iskonto_tutar', 'ara_toplam'])).toBeNull();
    expect(eBelgeTutarAnahtari([])).toBeNull();
  });
});

describe('eBelgeNormalize — eBelgeler şeması', () => {
  const satir = { fatura_no: 'GIB2026000000123', ettn: '7b1f-uuid', cari_unvan: 'ŞİRİN İNŞAAT LTD. ŞTİ.', vkn: '1234567890',
    kdv_tutar: 3000, odenecek_tutar: 18000, fatura_tarihi: '2026-09-12T00:00:00', durum: 'Onaylandı' };

  it('sayfa paritesi: bilinen satırda alanlar eskiyle aynı, tutar ÖDENECEK tutardır', () => {
    const { kayit, bilinmeyen } = eBelgeNormalize(satir, 'e-fatura', 'gelen');
    expect(kayit).toEqual({
      belgeNo: 'GIB2026000000123', uuid: '7b1f-uuid', alici: 'ŞİRİN İNŞAAT LTD. ŞTİ.', vergiNo: '1234567890',
      tutar: 18000, belgeDate: '2026-09-12', tur: 'e-fatura', yon: 'gelen', durum: 'Onaylandı', kaynak: 'mikro', raw: satir,
    });
    expect(bilinmeyen).toEqual([]);
  });

  it('tutar kolonu yoksa / değer okunamıyorsa `tutar` HİÇ yazılmaz — eski kod ₺0 yazıyordu (mutasyon-ayırt-edici)', () => {
    const { tutar: _t, odenecek_tutar: _o, ...tutarsiz } = { ...satir, tutar: undefined };
    const a = eBelgeNormalize(tutarsiz, 'e-fatura', 'gelen');
    expect('tutar' in a.kayit).toBe(false);
    expect(a.bilinmeyen).toEqual(['tutar']);
    const b = eBelgeNormalize({ ...satir, odenecek_tutar: null }, 'e-arsiv', 'giden');
    expect('tutar' in b.kayit).toBe(false);
    const c = eBelgeNormalize({ ...satir, odenecek_tutar: 'abc' }, 'e-arsiv', 'giden');
    expect('tutar' in c.kayit).toBe(false);
  });

  it('bilinen ₺0 (istisna belgesi) gerçek 0 olarak yazılır; sayısal metin kabul', () => {
    expect(eBelgeNormalize({ ...satir, odenecek_tutar: 0 }, 'e-fatura', 'gelen').kayit.tutar).toBe(0);
    expect(eBelgeNormalize({ ...satir, odenecek_tutar: '1250.50' }, 'e-fatura', 'gelen').kayit.tutar).toBe(1250.5);
  });
});

describe('eBelgeleriNormalize — toplu çeviri + okuma arızası', () => {
  const s = (tutar: unknown) => ({ fatura_no: 'F1', ettn: 'u', genel_toplam: tutar });
  it('kısmi bilinmeyen sayılır, arıza DEĞİL', () => {
    const r = eBelgeleriNormalize([s(100), s(null), s(300), s(400), s(500)], 'e-fatura', 'gelen');
    expect(r.kayitlar).toHaveLength(5);
    expect(r.tutarsiz).toBe(1);
    expect(r.okumaArizasi).toBe(false);
    expect(r.not).toBe('1 belgenin tutarı okunamadı');
  });
  it('≥ 5 belgenin TAMAMINDA tutar okunamıyorsa veri değil OKUMA ARIZASI (kolon adı değişmiş)', () => {
    const r = eBelgeleriNormalize([s(null), s(null), s(null), s(null), s(null)], 'e-fatura', 'gelen');
    expect(r.okumaArizasi).toBe(true);
    expect(r.not).toMatch(/^UYARI: tutar hiçbir belgede okunamadı/);
  });
  it('e-İRSALİYE sevk belgesidir, ödenecek tutarı OLMAZ: tutarsızlık ne arıza ne not üretir (her çekişte yanlış alarm olurdu)', () => {
    const r = eBelgeleriNormalize([s(null), s(null), s(null), s(null), s(null), s(null)], 'e-irsaliye', 'giden');
    expect(r.okumaArizasi).toBe(false);
    expect(r.not).toBeNull();
    expect(r.kayitlar).toHaveLength(6);
  });
  it('az satırda (< 5) tamamı bilinmese de arıza ilan edilmez; hepsi biliniyorsa not yok', () => {
    expect(eBelgeleriNormalize([s(null), s(null)], 'e-fatura', 'gelen').okumaArizasi).toBe(false);
    expect(eBelgeleriNormalize([s(10), s(20)], 'e-fatura', 'gelen').not).toBeNull();
  });
});

describe('cariHareketYonOzeti — import notu', () => {
  it('cha_tip 0 = borç, 1 = alacak; okunamayan yön borç SAYILMAZ (eski `?? 0` hepsini borç yazıyordu) — mutasyon-ayırt-edici', () => {
    expect(cariHareketYonOzeti([{ cha_tip: 0 }, { cha_tip: '0' }, { cha_tip: 1 }, { cha_tip: null }, {}]))
      .toBe('2 borç / 1 alacak hareketi · 2 hareketin yönü okunamadı');
  });
  it('hepsi biliniyorsa eski metinle birebir', () => {
    expect(cariHareketYonOzeti([{ cha_tip: 0 }, { cha_tip: 1 }, { cha_tip: 1 }])).toBe('1 borç / 2 alacak hareketi');
  });
});

describe('eBelgeNormalize — Mikro liste çekiminin ölçülen satır şekli (tam ad önce)', () => {
  const faturaSatiri = (n: number, ek: Record<string, unknown> = {}): Record<string, unknown> => ({
    guid: `AAAAAAAA-0000-4000-8000-00000000000${n}`, zarfID: `BBBBBBBB-0000-4000-8000-00000000000${n}`,
    faturaTipi: 'TEMELFATURA', eFaturaID: `TST202600000000${n}`, faturaTuru: 'SATIS',
    faturaDurumKodu: '1000', faturaDurumAciklamasi: 'Fatura oluşturuldu',
    vergiKimlikNo: '1234567890', cariUnvan: 'ÖRNEK YAPI A.Ş.',
    gIBDurumKodu: '1200', gIBDurumAciklamasi: 'Zarf başarıyla işlendi', ...ek,
  });
  const irsaliyeSatiri = (n: number, ek: Record<string, unknown> = {}): Record<string, unknown> => ({
    guid: `AAAAAAAA-0000-4000-8000-00000000000${n}`, zarfID: `BBBBBBBB-0000-4000-8000-00000000000${n}`,
    irsaliyeTipi: 'SEVK', eIrsaliyeID: `TST202600000010${n}`, irsaliyeTuru: 'SEVK',
    irsaliyeDurumKodu: '1000', irsaliyeDurumAciklamasi: 'İrsaliye oluşturuldu',
    vergiKimlikNo: '9876543210', cariUnvan: 'DENEME LTD. ŞTİ.',
    gIBDurumKodu: '1200', gIBDurumAciklamasi: 'Zarf başarıyla işlendi', ...ek,
  });

  it('ölçülen gelen e-fatura satırı: belge numarası eFaturaID, uuid guid alanı, durum açıklama metni, tutar alanı yok, bilinmeyen boş', () => {
    const s = faturaSatiri(1);
    const { kayit, bilinmeyen } = eBelgeNormalize(s, 'e-fatura', 'gelen');
    expect(kayit).toEqual({
      belgeNo: 'TST2026000000001', uuid: 'AAAAAAAA-0000-4000-8000-000000000001', alici: 'ÖRNEK YAPI A.Ş.', vergiNo: '1234567890',
      belgeDate: '', tur: 'e-fatura', yon: 'gelen', durum: 'Fatura oluşturuldu', kaynak: 'mikro', raw: s,
    });
    expect('tutar' in kayit).toBe(false);
    expect(bilinmeyen).toEqual([]);
  });

  it('ölçülen gelen e-irsaliye satırı: eIrsaliyeID ve irsaliyeDurumAciklamasi; bilinmeyen boş', () => {
    const { kayit, bilinmeyen } = eBelgeNormalize(irsaliyeSatiri(1), 'e-irsaliye', 'gelen');
    expect(kayit.belgeNo).toBe('TST2026000000101');
    expect(kayit.durum).toBe('İrsaliye oluşturuldu');
    expect(kayit.uuid).toBe('');
    expect('tutar' in kayit).toBe(false);
    expect(bilinmeyen).toEqual([]);
  });

  it('tam beş ölçülen e-fatura satırı (eşik): tutarsız 0, okuma arızası yok, not yok; e-irsaliyede de tutarsız 0', () => {
    const f = eBelgeleriNormalize([1, 2, 3, 4, 5].map(n => faturaSatiri(n)), 'e-fatura', 'gelen');
    expect(f).toMatchObject({ tutarsiz: 0, okumaArizasi: false, not: null });
    expect(f.kayitlar).toHaveLength(5);
    const i = eBelgeleriNormalize([1, 2, 3, 4, 5].map(n => irsaliyeSatiri(n)), 'e-irsaliye', 'gelen');
    expect(i).toMatchObject({ tutarsiz: 0, okumaArizasi: false, not: null });
  });

  it('beş ESKİ şekil satır (tutar kolonu yok): okuma arızası UYARI olarak sürer', () => {
    const eski = [1, 2, 3, 4, 5].map(n => ({ fatura_no: `ESK${n}`, cari_unvan: 'DENEME LTD. ŞTİ.' }));
    const r = eBelgeleriNormalize(eski, 'e-fatura', 'gelen');
    expect(r.okumaArizasi).toBe(true);
    expect(r.not).toMatch(/^UYARI/);
  });

  it('karışık parti: 3 ölçülen + 2 eski şekil tutarsız satır → tutarsız 2, arıza yok, «2 belgenin tutarı okunamadı»', () => {
    const rows = [
      ...[1, 2, 3].map(n => faturaSatiri(n)),
      ...[4, 5].map(n => ({ fatura_no: `ESK${n}`, cari_unvan: 'DENEME LTD. ŞTİ.' })),
    ];
    const r = eBelgeleriNormalize(rows, 'e-fatura', 'gelen');
    expect(r.tutarsiz).toBe(2);
    expect(r.okumaArizasi).toBe(false);
    expect(r.not).toBe('2 belgenin tutarı okunamadı');
  });

  it('ölçülen satıra tutar adayı kolon eklenip değeri okunamaz olursa bilinmeyen [tutar] (K4 sınırı)', () => {
    const { bilinmeyen, kayit } = eBelgeNormalize(faturaSatiri(1, { odenecekTutar: 'yok' }), 'e-fatura', 'gelen');
    expect(bilinmeyen).toEqual(['tutar']);
    expect('tutar' in kayit).toBe(false);
  });

  it('tam ad değeri null / boşluk / nesne / boolean ise belge numarası bu değerden gelmez', () => {
    for (const v of [null, '   ', {}, true]) {
      const { kayit } = eBelgeNormalize({ eFaturaID: v, cariUnvan: 'ÖRNEK YAPI A.Ş.' }, 'e-fatura', 'gelen');
      expect(kayit.belgeNo).toBe('');
    }
    const { kayit } = eBelgeNormalize({ eFaturaID: undefined, eIrsaliyeID: 'TST2026000000102' }, 'e-fatura', 'gelen');
    expect(kayit.belgeNo).toBe('TST2026000000102');
  });

  it('tam ad sayı ise dizgiye çevrilir; dizgi kırpılır', () => {
    expect(eBelgeNormalize({ eFaturaID: 1234567890123 }, 'e-fatura', 'gelen').kayit.belgeNo).toBe('1234567890123');
    expect(eBelgeNormalize({ eFaturaID: '  TST2026000000001 ' }, 'e-fatura', 'gelen').kayit.belgeNo).toBe('TST2026000000001');
  });

  it('anahtar adının harf büyüklüğü önemsiz (EFATURAID, eIrsaliyeId, EIRSALIYEID)', () => {
    expect(eBelgeNormalize({ EFATURAID: 'TST2026000000001' }, 'e-fatura', 'gelen').kayit.belgeNo).toBe('TST2026000000001');
    expect(eBelgeNormalize({ eIrsaliyeId: 'TST2026000000101' }, 'e-irsaliye', 'gelen').kayit.belgeNo).toBe('TST2026000000101');
    expect(eBelgeNormalize({ EIRSALIYEID: 'TST2026000000102' }, 'e-irsaliye', 'gelen').kayit.belgeNo).toBe('TST2026000000102');
  });

  it('öncelik: iki tam ad doluysa eFaturaID; desenle eşleşen ek anahtar tam adı geçmez; ek durum anahtarı açıklamayı geçmez', () => {
    expect(eBelgeNormalize({ eIrsaliyeID: 'TST2026000000101', eFaturaID: 'TST2026000000001' }, 'e-fatura', 'gelen').kayit.belgeNo)
      .toBe('TST2026000000001');
    const { kayit } = eBelgeNormalize(faturaSatiri(1, { fatura_no: 'BASKA-1', durum: 'Başka' }), 'e-fatura', 'gelen');
    expect(kayit.belgeNo).toBe('TST2026000000001');
    expect(kayit.durum).toBe('Fatura oluşturuldu');
  });

  it('eFaturaID boş + desenle bulunan alan dolu → desenin sonucu', () => {
    const { kayit } = eBelgeNormalize({ eFaturaID: '', fatura_no: 'ESK-9' }, 'e-fatura', 'gelen');
    expect(kayit.belgeNo).toBe('ESK-9');
  });

  it('K3: açıklama boş / null ise durum «Bekliyor» (durum kodu DEĞİL); açıklama anahtarı hiç yoksa eski desen', () => {
    expect(eBelgeNormalize(faturaSatiri(1, { faturaDurumAciklamasi: '' }), 'e-fatura', 'gelen').kayit.durum).toBe('Bekliyor');
    expect(eBelgeNormalize(faturaSatiri(1, { faturaDurumAciklamasi: null }), 'e-fatura', 'gelen').kayit.durum).toBe('Bekliyor');
    expect(eBelgeNormalize(irsaliyeSatiri(1, { irsaliyeDurumAciklamasi: '  ' }), 'e-irsaliye', 'gelen').kayit.durum).toBe('Bekliyor');
    expect(eBelgeNormalize({ fatura_no: 'ESK-1', durum: 'Onaylandı' }, 'e-fatura', 'gelen').kayit.durum).toBe('Onaylandı');
    expect(eBelgeNormalize({ fatura_no: 'ESK-1', durumKodu: '1000' }, 'e-fatura', 'gelen').kayit.durum).toBe('1000');
  });
});

describe('eBelgeNormalize — gelen e-faturada belge kimliği liste satırının guid alanıdır', () => {
  const GUID = 'AAAAAAAA-0000-4000-8000-000000000001';
  const ZARF = 'BBBBBBBB-0000-4000-8000-000000000001';
  const fatura = (ek: Record<string, unknown> = {}): Record<string, unknown> => ({
    guid: GUID, zarfID: ZARF, faturaTipi: 'TEMELFATURA', eFaturaID: 'TST2026000000001', faturaTuru: 'SATIS',
    faturaDurumKodu: '1000', faturaDurumAciklamasi: 'Fatura oluşturuldu', vergiKimlikNo: '1234567890', cariUnvan: 'ÖRNEK YAPI A.Ş.', ...ek,
  });
  const uuidDe = (s: Record<string, unknown>, tur: 'e-fatura' | 'e-irsaliye' | 'e-arsiv' = 'e-fatura', yon: 'gelen' | 'giden' = 'gelen'): unknown =>
    eBelgeNormalize(s, tur, yon).kayit.uuid;

  it('uuid = guid; büyük harf olduğu gibi kalır, zarfID hiçbir durumda uuid olmaz', () => {
    expect(uuidDe(fatura())).toBe(GUID);
    expect(uuidDe(fatura())).not.toBe(ZARF);
    expect(uuidDe(fatura({ guid: null }))).toBe('');
  });

  it('öncelik: ölçülen satırda eski desene uyan ek anahtar (`ettn`, `uuid`) olsa da uuid guid alanından gelir; guid yoksa eski desene düşülür', () => {
    expect(uuidDe(fatura({ ettn: 'eski-ettn' }))).toBe(GUID);
    expect(uuidDe(fatura({ uuid: 'eski-uuid' }))).toBe(GUID);
    expect(uuidDe(fatura({ guid: null, ettn: 'eski-ettn' }))).toBe('eski-ettn');
  });

  it('baş / son boşluk kırpılır; küçük harfli geçerli değer olduğu gibi gelir', () => {
    expect(uuidDe(fatura({ guid: `  ${GUID}\t` }))).toBe(GUID);
    const kucuk = 'aaaaaaaa-0000-4000-8000-00000000000a';
    expect(uuidDe(fatura({ guid: kucuk }))).toBe(kucuk);
  });

  it('geçersiz guid → uuid boş: süslü parantez (soyulmaz), tire yeri bozuk, tiresiz, 35 karakter, sayı, null, sıfır kimlik', () => {
    const gecersiz: unknown[] = [
      `{${GUID}}`, 'AAAAAAAA0-000-4000-8000-000000000001', 'AAAAAAAA00004000800000000000000001', GUID.slice(0, 35),
      123456789012345, null, '00000000-0000-0000-0000-000000000000',
    ];
    for (const g of gecersiz) expect(uuidDe(fatura({ guid: g })), String(g)).toBe('');
  });

  it('e-irsaliye satırı ve giden e-fatura satırı: uuid boş (ölçülmedi)', () => {
    const irsaliye = { guid: GUID, zarfID: ZARF, irsaliyeTipi: 'SEVK', eIrsaliyeID: 'TST2026000000101', irsaliyeDurumAciklamasi: 'İrsaliye oluşturuldu' };
    expect(uuidDe(irsaliye, 'e-irsaliye', 'gelen')).toBe('');
    expect(uuidDe(fatura(), 'e-fatura', 'giden')).toBe('');
  });

  it('ölçülen şekle uymayan (eski) satırda guid anahtarı olsa da uuid eski desenin sonucudur', () => {
    expect(uuidDe({ fatura_no: 'ESK-1', guid: GUID })).toBe('');
    expect(uuidDe({ fatura_no: 'ESK-1', guid: GUID, ettn: 'eski-ettn' })).toBe('eski-ettn');
  });

  it('kayıt anahtar kümesi ve bilinmeyen değişmez', () => {
    const { kayit, bilinmeyen } = eBelgeNormalize(fatura(), 'e-fatura', 'gelen');
    expect(Object.keys(kayit)).toEqual(['belgeNo', 'uuid', 'alici', 'vergiNo', 'belgeDate', 'tur', 'yon', 'durum', 'kaynak', 'raw']);
    expect(bilinmeyen).toEqual([]);
  });
});
