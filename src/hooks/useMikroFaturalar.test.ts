/**
 * useMikroFaturalar.test.ts — `mapMikroFatura` SÖZLEŞMESİ (Faz 3 2/n, grup "hook", 2026-09-18). ÖNCE YAZILDI.
 *
 * NEDEN VAR — bu hook, Mikro faturasının Cetpa'daki TEK giriş kapısıdır ve orada sahte sıfır üretiyordu:
 *
 *   tutar:  Number(x.cha_meblag ?? 0) || 0     meblağı NULL gelen fatura ₺0'lık GERÇEK bir fatura oldu
 *   kdv:    Number(x.kdvTutari ?? 0) || 0      satır JOIN'i tutmayan faturanın KDV'si ₺0 "biliniyor" sayıldı
 *   matrah: Number(x.matrah ?? 0) || 0         aynı
 *
 * Sonuç, 8+ tüketiciye sessizce yayılıyordu: Ba/Bs'de cari ₺5.000 eşiğinin ALTINA düşüp vergi
 * beyanından eleniyor, KDV Analizi'nde "₺0 KDV" görünüyor, FinancePanel/Şube P&L ciroyu eksik
 * basıyordu. Panellerin `bilinmeyen` sayaçları (babsKdvAnaliz/kdvAylik) hep 0 kalıyordu çünkü
 * bilinmeyen buraya kadar bile GELMİYORDU.
 *
 * Kural (CLAUDE.md "sahte kesinlik gösterme"): bilinmeyen sayı 0 DEĞİL bilinmiyordur → NaN.
 * Toplama `toplaBilinen` ile girer (toplama katılmaz, SAYILIR), ekranda `paraYaz` ile '—' olur.
 *
 * MUTASYON AYIRT EDİCİLİĞİ: aşağıdaki `null`/`''`/`'abc'` vakaları, `|| 0` ya da `?? 0` geri
 * gelirse KIRILIR (0 !== NaN). Meşru ₺0 faturası ayrıca test edilir — "0 da bilinmiyor" diye
 * aşırı düzeltme yapılmadığının kanıtı.
 */
import { describe, it, expect } from 'vitest';
import { mapMikroFatura, belgeNoOku, VERGI_PNTR_ORAN, type MikroFatura } from './useMikroFaturalar';
import { toplaBilinen, ekranTutari } from '../utils/para';

/** Şirin İnşaat'ın tam okunan satış faturası — diğer fikstürler bunun üstüne yazar. */
const tamKayit: Record<string, unknown> = {
  cha_kod: ' 120-SIRIN ',
  cha_tarihi: '2026-03-14T00:00:00.000Z',
  cha_meblag: 1200,
  cha_evrakno_seri: 'A',
  cha_evrakno_sira: 1001,
  kdvTutari: 200,
  matrah: 1000,
  vergiPntr: '4',
  oranSayisi: 1,
  cha_tip: 0,
  cha_subeno: 2,
  cha_ebelge_turu: 0,                 // tür DEĞİL (ölçüm 2026-10-02): e-Arşiv faturalarında 0 duruyor
  cha_ebelge_Islemturu: 2,            // tür BURADA: 1 = e-Fatura, 2 = e-Arşiv
  cha_uuid: 'UUID-1',
};

describe('mapMikroFatura — bilinen alanlar', () => {
  const f = mapMikroFatura('F1', tamKayit);

  it('tam kaydı olduğu gibi okur (davranış parite)', () => {
    expect(f).toMatchObject<Partial<MikroFatura>>({
      id: 'F1', cariKod: '120-SIRIN', tarih: '2026-03-14',
      tutar: 1200, kdv: 200, matrah: 1000,
      faturaNo: 'A-1001', oran: 20, oranKarma: false,
      yon: 'giden', subeNo: 2, ebelgeTuru: 1, uuid: 'UUID-1',
    });
  });

  it('sayısal string kabul eder — Mikro sürücüsü DECIMAL kolonu string döndürebiliyor', () => {
    const f2 = mapMikroFatura('F2', { ...tamKayit, cha_meblag: '1234.50', kdvTutari: ' 205.75 ', matrah: '1028.75' });
    expect(f2.tutar).toBe(1234.5);
    expect(f2.kdv).toBe(205.75);
    expect(f2.matrah).toBe(1028.75);
  });

  it('TÜRKÇE biçimli metin ("1.234,56") BİLİNMEYEN sayılır — ayraç belirsizdir, uydurulmaz', () => {
    // Number('1.234,56') → NaN. Eskiden `|| 0` bunu ₺0 yapıyordu; artık '—' basılır ve SAYILIR.
    // (Sürücü böyle bir metin döndürürse asıl arıza şemadadır — sessiz bir sayı uydurmak onu gizler.)
    expect(Number.isNaN(mapMikroFatura('F2b', { ...tamKayit, cha_meblag: '1.234,56' }).tutar)).toBe(true);
  });

  it('MEŞRU ₺0 faturası 0 KALIR — "0 = bilinmiyor" diye aşırı düzeltilmez', () => {
    const f0 = mapMikroFatura('F0', { ...tamKayit, cha_meblag: 0, kdvTutari: 0, matrah: 0 });
    expect(f0.tutar).toBe(0);
    expect(f0.kdv).toBe(0);
    expect(f0.matrah).toBe(0);
    expect(Number.isNaN(f0.tutar)).toBe(false);
  });
});

describe('mapMikroFatura — bilinmeyen sayı NaN, ASLA 0', () => {
  it('cha_meblag null → tutar NaN (eski `Number(x ?? 0) || 0` ₺0 basıyordu)', () => {
    const f = mapMikroFatura('F3', { ...tamKayit, cha_meblag: null });
    expect(Number.isNaN(f.tutar)).toBe(true);
    expect(f.tutar).not.toBe(0);          // mutasyon ayırt edici: `|| 0` geri gelirse kırılır
  });

  it('cha_meblag alanı hiç yok → tutar NaN', () => {
    const { cha_meblag: _atilan, ...eksik } = tamKayit;
    expect(Number.isNaN(mapMikroFatura('F4', eksik).tutar)).toBe(true);
  });

  it('kdvTutari "" (boş string) → kdv NaN; matrah null → matrah NaN', () => {
    const f = mapMikroFatura('F5', { ...tamKayit, kdvTutari: '', matrah: null });
    expect(Number.isNaN(f.kdv)).toBe(true);
    expect(Number.isNaN(f.matrah)).toBe(true);
    expect(f.tutar).toBe(1200);           // tutar etkilenmez — alanlar BAĞIMSIZ bilinir
  });

  it('sayıya çevrilemeyen metin ("abc") → NaN (Number("abc") zaten NaN; `|| 0` onu 0 yapıyordu)', () => {
    const f = mapMikroFatura('F6', { ...tamKayit, cha_meblag: 'abc', kdvTutari: 'abc' });
    expect(Number.isNaN(f.tutar)).toBe(true);
    expect(Number.isNaN(f.kdv)).toBe(true);
  });

  it('NEGATİF tutar korunur (iade/düzeltme faturası) — `|| 0` bunu bozmuyordu ama koruma altına alınır', () => {
    expect(mapMikroFatura('F7', { ...tamKayit, cha_meblag: -450 }).tutar).toBe(-450);
  });
});

describe('mapMikroFatura — tutar dışı alanlar (parite)', () => {
  it('cha_tip 1 → gelen (alış), 0/eksik → giden (satış)', () => {
    expect(mapMikroFatura('G1', { ...tamKayit, cha_tip: 1 }).yon).toBe('gelen');
    expect(mapMikroFatura('G2', { ...tamKayit, cha_tip: 0 }).yon).toBe('giden');
    expect(mapMikroFatura('G3', {}).yon).toBe('giden');
  });

  it('vergiPntr çözülemezse oran null — %20 VARSAYILMAZ', () => {
    expect(mapMikroFatura('O1', { ...tamKayit, vergiPntr: null }).oran).toBeNull();
    expect(mapMikroFatura('O2', { ...tamKayit, vergiPntr: '9' }).oran).toBeNull();
    expect(mapMikroFatura('O3', { ...tamKayit, vergiPntr: '3' }).oran).toBe(VERGI_PNTR_ORAN['3']);
  });

  it('cha_subeno okunamazsa subeNo NaN — "şube 0" (merkez) sanılıp YANLIŞ şubenin P&L\'ine yazılmaz', () => {
    expect(Number.isNaN(mapMikroFatura('S1', { ...tamKayit, cha_subeno: null }).subeNo)).toBe(true);
    expect(mapMikroFatura('S2', { ...tamKayit, cha_subeno: 0 }).subeNo).toBe(0);   // meşru merkez şubesi
  });

  it('oranSayisi > 1 → karma oran rozeti', () => {
    expect(mapMikroFatura('K1', { ...tamKayit, oranSayisi: 2 }).oranKarma).toBe(true);
    expect(mapMikroFatura('K2', { ...tamKayit, oranSayisi: null }).oranKarma).toBe(false);
  });

  it('evrak no: seri boşsa yalnız sıra; ikisi de boşsa boş metin', () => {
    expect(mapMikroFatura('E1', { ...tamKayit, cha_evrakno_seri: '  ' }).faturaNo).toBe('1001');
    expect(mapMikroFatura('E2', { ...tamKayit, cha_evrakno_seri: '', cha_evrakno_sira: null }).faturaNo).toBe('');
  });

  it('uuid: cha_uuid → cha_ettn → uuid sırası; hiçbiri yoksa undefined (boş metin DEĞİL)', () => {
    expect(mapMikroFatura('U1', { ...tamKayit, cha_uuid: undefined, cha_ettn: 'ETTN-9' }).uuid).toBe('ETTN-9');
    expect(mapMikroFatura('U2', { ...tamKayit, cha_uuid: undefined }).uuid).toBeUndefined();
  });
});

describe('toplaBilinen ile birlikte — tüketicinin göreceği davranış', () => {
  it('bilinmeyen tutarlı fatura toplama GİRMEZ, SAYILIR', () => {
    const faturalar = [
      mapMikroFatura('A', { ...tamKayit, cha_meblag: 1000 }),
      mapMikroFatura('B', { ...tamKayit, cha_meblag: null }),   // Şirin İnşaat, meblağı okunamadı
      mapMikroFatura('C', { ...tamKayit, cha_meblag: 500 }),
    ];
    const t = toplaBilinen(faturalar, f => f.tutar);
    expect(t).toEqual({ toplam: 1500, bilinen: 2, bilinmeyen: 1 });
    expect(ekranTutari(t)).toBe(1500);    // kısmi toplam + sayfa "1 fatura tutarsız" notu
  });

  it('HİÇ bilinen yokken ekran NaN → paraYaz "—" (eski hâl: ₺0)', () => {
    const faturalar = [mapMikroFatura('A', { ...tamKayit, cha_meblag: null })];
    expect(Number.isNaN(ekranTutari(toplaBilinen(faturalar, f => f.tutar)))).toBe(true);
  });
});

/**
 * BAYAT ₺0 KORUMASI (delta turu, 2026-09-18) — sunucudaki `ISNULL(…, 0)` yedeği bugün kalktı,
 * ama o yedek DAHA ÖNCE import edilmiş dokümanlara `kdvTutari: 0` / `matrah: 0` yazdı. Yeniden
 * import edilene kadar hook onları "bilinen 0" okur: Ba/Bs ₺5.000 eşiği, KDV Analizi ve mizan
 * ₺0 KDV'li gerçek bir fatura görür, `bilinmeyen` sayacı 0 kalır. (fatura-listesi gece penceresi
 * 2026-09-24'ten beri 'tam' — tüm geçmiş her gece yenilenir; koruma o yenilemeye kadar olan dokümanlar için.)
 *
 * Ayırt edici: `oranSayisi`, satır alt sorgusunun COUNT'udur — satır JOIN'i tuttuysa EN AZ 1,
 * tutmadıysa NULL/eksik. Zincirin ikinci halkası `cha_aratoplam` (matrah) ve `cha_meblag −
 * cha_aratoplam` (KDV). İkisi de okunamıyorsa yeni SQL NULL indirir; eski doküman aynı yerde 0
 * taşır. Koruma YALNIZ TAM 0'a uygulanır — gerçek bir tutar hiçbir koşulda düşürülmez.
 */
describe('mapMikroFatura — 2026-09-18 öncesi importun bayat ₺0\'ı bilinmeyene çevrilir', () => {
  /** Eski import: satır JOIN'i tutmamış (oranSayisi yok) ve başlık ara toplamı da NULL. */
  const bayat: Record<string, unknown> = {
    ...tamKayit, oranSayisi: undefined, cha_aratoplam: null, kdvTutari: 0, matrah: 0,
  };

  it('ne satırı ne ara toplamı okunabilen faturanın ₺0 KDV/matrahı NaN olur', () => {
    const f = mapMikroFatura('B1', bayat);
    expect(Number.isNaN(f.kdv)).toBe(true);
    expect(Number.isNaN(f.matrah)).toBe(true);
    expect(f.kdv).not.toBe(0);            // mutasyon ayırt edici: koruma kalkarsa 0 döner
    expect(f.tutar).toBe(1200);           // cha_meblag bağımsız okunur, etkilenmez
  });

  it('GERÇEK tutar hiçbir koşulda düşürülmez — koruma yalnız TAM 0 için', () => {
    const f = mapMikroFatura('B2', { ...bayat, kdvTutari: 200, matrah: 1000 });
    expect(f.kdv).toBe(200);
    expect(f.matrah).toBe(1000);
  });

  it('satır JOIN\'i tuttuysa (oranSayisi ≥ 1) MEŞRU ₺0 faturası 0 KALIR — istisna/ihracat faturası', () => {
    const f = mapMikroFatura('B3', { ...tamKayit, oranSayisi: 1, cha_aratoplam: null, kdvTutari: 0, matrah: 0 });
    expect(f.kdv).toBe(0);
    expect(f.matrah).toBe(0);
  });

  it('satır yok ama başlık ara toplamı okunuyorsa zincir çalışır — ₺0 KDV meşrudur, 0 kalır', () => {
    const f = mapMikroFatura('B4', { ...tamKayit, oranSayisi: undefined, cha_meblag: 1000, cha_aratoplam: 1000, kdvTutari: 0, matrah: 1000 });
    expect(f.kdv).toBe(0);                // meblağ = ara toplam → KDV gerçekten 0
    expect(f.matrah).toBe(1000);
  });

  it('satır yok, ara toplam VAR ama meblağ okunamıyor: matrah bilinir, KDV bilinmez (alanlar bağımsız)', () => {
    const f = mapMikroFatura('B5', { ...tamKayit, oranSayisi: null, cha_meblag: null, cha_aratoplam: 800, kdvTutari: 0, matrah: 800 });
    expect(f.matrah).toBe(800);
    expect(Number.isNaN(f.kdv)).toBe(true);
  });
});

/**
 * `matrahKaynagi` (matrah aşama 2, 2026-09-29): fatura-listesi importu matrahı Mikro'nun NET okumasıyla yazar
 * (lib/faturaMatrahi: `cha_aratoplam − Σcha_ft_iskonto`, başlık okunamazsa satır neti) ve kaynağını bu alana koyar.
 * Fatura detayı matrah notunun dalını BUNA göre seçer (alan varsa başlık net, yoksa ESKİ brüt doküman). Hook yalnız TAŞIR.
 */
describe('mapMikroFatura — ortakAnahtar (aynı numaralı birden çok Mikro başlığı) taşınır', () => {
  it('1 → true, 0 → false, alan yok → undefined (eski doküman)', () => {
    expect(mapMikroFatura('O1', { ...tamKayit, ortakAnahtar: 1 }).ortakAnahtar).toBe(true);
    expect(mapMikroFatura('O2', { ...tamKayit, ortakAnahtar: '0' }).ortakAnahtar).toBe(false);
    expect(mapMikroFatura('O3', { ...tamKayit }).ortakAnahtar).toBeUndefined();
  });
});

describe('mapMikroFatura — matrahKaynagi taşınır (eski dokümanda undefined)', () => {
  it("'baslik' / 'satir' / null aynen geçer", () => {
    expect(mapMikroFatura('M1', { ...tamKayit, matrahKaynagi: 'baslik' }).matrahKaynagi).toBe('baslik');
    expect(mapMikroFatura('M2', { ...tamKayit, matrahKaynagi: 'satir' }).matrahKaynagi).toBe('satir');
    expect(mapMikroFatura('M3', { ...tamKayit, matrahKaynagi: null }).matrahKaynagi).toBeNull();
  });

  it('alan hiç yoksa (gece yenilemesinden önceki doküman) undefined — null DEĞİL', () => {
    expect('matrahKaynagi' in tamKayit).toBe(false);
    expect(mapMikroFatura('M4', tamKayit).matrahKaynagi).toBeUndefined();
  });

  it("tanınmayan değer ('BASLIK', 'x', 1) kaynak SAYILMAZ → undefined (eski dal: not uydurmaz)", () => {
    expect(mapMikroFatura('M5', { ...tamKayit, matrahKaynagi: 'BASLIK' }).matrahKaynagi).toBeUndefined();
    expect(mapMikroFatura('M6', { ...tamKayit, matrahKaynagi: 'x' }).matrahKaynagi).toBeUndefined();
    expect(mapMikroFatura('M7', { ...tamKayit, matrahKaynagi: 1 }).matrahKaynagi).toBeUndefined();
  });

  it('matrah/KDV okuması kaynağa göre DEĞİŞMEZ (alan adı `matrah` aynı — okuyucular kendiliğinden düzelir)', () => {
    const net = { ...tamKayit, cha_meblag: 317236.5, kdvTutari: 33736.5, matrah: 283500 };
    const yeni = mapMikroFatura('M8', { ...net, matrahKaynagi: 'baslik' });
    const eski = mapMikroFatura('M8', net);
    expect(yeni.matrah).toBe(283500);
    expect(yeni.kdv).toBe(33736.5);
    expect({ ...yeni, matrahKaynagi: undefined }).toEqual(eski);
  });
});

// ── Belge no (2026-10-10: fatura detay pencerelerinin «Belge No» satırı) ─────────────────────────────────────────────
// Kaynak Mikro `cha_belge_no` (fatura-listesi importu `cha.*` seçer, satır HAM yazılır; gelen faturada tedarikçinin fatura
// numarası). `uuid` ile aynı kalıp: boş / null / alan yok → `undefined` (boş metin DEĞİL) → pencerede '—'; değer UYDURULMAZ.
describe('mapMikroFatura — belgeNo (cha_belge_no)', () => {
  it('boşluklu metin kırpılır', () => {
    expect(mapMikroFatura('F', { ...tamKayit, cha_belge_no: '  SZN2026000001284 ' }).belgeNo).toBe('SZN2026000001284');
  });
  it.each([
    ['null (Mikro\'da boş)', { cha_belge_no: null }],
    ['boş metin', { cha_belge_no: '' }],
    ['yalnız boşluk', { cha_belge_no: '   ' }],
    ['alan hiç yok (eski doküman / şemada kolon yok)', {}],
  ])('%s → undefined', (_ad, ek) => {
    const f = mapMikroFatura('F', { ...tamKayit, ...ek });
    expect(f.belgeNo).toBeUndefined();
    expect(f.faturaNo).toBe('A-1001');          // belge no, evrak numarasının (fatura no) YERİNE geçmez / ona düşmez
  });
  it('fatura no ile belge no AYRI alanlardır: belge no evrak seri + sıradan türetilmez', () => {
    const f = mapMikroFatura('F', { ...tamKayit, cha_belge_no: 'ABC2026000000042' });
    expect([f.faturaNo, f.belgeNo]).toEqual(['A-1001', 'ABC2026000000042']);
  });
  it('belgeNoOku — ham cha_* satırının TEK okuyucusu (Cari Ekstre de bunu kullanır)', () => {
    expect(belgeNoOku({ cha_belge_no: ' X-1 ' })).toBe('X-1');
    expect(belgeNoOku({ cha_belge_no: null })).toBeUndefined();
    expect(belgeNoOku({})).toBeUndefined();
  });
});

// ── GİB belge durumu (şartname «e-belge gece» § 6 EG11, 08.12.2026) ──────────────────────────────────────────────────
// e-Belge Merkezi'nin giden listesi fatura aynasından TÜRETİLİR ve durumu sabit yazmaz: gece GİB taramasının belgeye yazdığı
// `gibDurum.belgeKodu` / `belgeAciklama` buradan `gibBelgeKodu?` / `gibBelgeAciklama?` olarak taşınır (EKLEMELİ: öteki alanlar
// değişmez). Kod yoksa alan YOKTUR (nesnede anahtar yok) → liste «GİB durumu bilinmiyor» der; UUID + tür gönderim kanıtı sayılmaz.
// Durum SORULDUĞU ETTN için geçerlidir: kayıt yeni ETTN ile yeniden gönderilmişse eski belgenin durumu yeni belgeye YAPIŞTIRILMAZ.
// Ölçülen biçimler: Mikro `cha_uuid`'i süslü parantezle ve BÜYÜK harfle döndürür; tarama `gibDurum.ettn`'i parantezsiz küçük harfle yazar.
describe('mapMikroFatura — gibBelgeKodu / gibBelgeAciklama (`gibDurum`dan taşınır)', () => {
  const ETTN = '3f2504e0-4f89-41d3-9a0c-0305e82c3301';
  const BASKA_ETTN = '9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d';
  /** Canlıdaki biçim: fatura UUID'si `{BÜYÜK}`; taramanın yazdığı durum nesnesi ayrıca verilir. */
  const mikroKaydi: Record<string, unknown> = { ...tamKayit, cha_uuid: `{${ETTN.toUpperCase()}}` };
  const durumla = (gibDurum: unknown, ek: Record<string, unknown> = {}): MikroFatura => mapMikroFatura('F', { ...mikroKaydi, ...ek, gibDurum });
  const alanlar = (f: MikroFatura): [boolean, boolean] => ['gibBelgeKodu' in f, 'gibBelgeAciklama' in f];
  const KABUL = { belgeKodu: '2001', belgeAciklama: 'Fatura kabul edildi', zarfKodu: '1300', zarfAciklama: 'Başarıyla tamamlandı', eBelgeTipi: 0, ettn: ETTN };

  it.each<[string, Record<string, unknown>]>([
    ['`gibDurum` alanı yok (tarama bu faturaya hiç yazmadı)', {}],
    ['`gibDurum` null', { gibDurum: null }],
    ['`gibDurum` nesne değil (metin)', { gibDurum: '2001' }],
    ['`gibDurum` nesne değil (sayı)', { gibDurum: 2001 }],
    ['`gibDurum` boş nesne', { gibDurum: {} }],
  ])('%s → iki alan da YOK (nesnede anahtar yok; `undefined` değerli anahtar da değil)', (_ad, ek) => {
    const f = mapMikroFatura('F', { ...mikroKaydi, ...ek });
    expect(alanlar(f)).toEqual([false, false]);
    expect(Object.keys(f).filter(k => k.startsWith('gib'))).toEqual([]);
  });

  it('belge kodu dolu → kod ve açıklama taşınır', () => {
    const f = durumla(KABUL);
    expect([f.gibBelgeKodu, f.gibBelgeAciklama]).toEqual(['2001', 'Fatura kabul edildi']);
  });

  it('taşınan BELGE kodudur: zarf / GİB kodu onun yerine geçmez', () => {
    const f = durumla({ ...KABUL, belgeKodu: '1002', belgeAciklama: 'Fatura zarflandı', zarfKodu: '1300', gibKodu: '1200' });
    expect([f.gibBelgeKodu, f.gibBelgeAciklama]).toEqual(['1002', 'Fatura zarflandı']);
    // Belge kodu yokken zarf kodu «durum» diye sunulmaz.
    expect(alanlar(durumla({ zarfKodu: '1300', zarfAciklama: 'Başarıyla tamamlandı', gibKodu: '1200', ettn: ETTN }))).toEqual([false, false]);
  });

  it('kod ve açıklama kırpılır', () => {
    const f = durumla({ ...KABUL, belgeKodu: ' 2001 ', belgeAciklama: '  Fatura kabul edildi ' });
    expect([f.gibBelgeKodu, f.gibBelgeAciklama]).toEqual(['2001', 'Fatura kabul edildi']);
  });

  it.each<[string, Record<string, unknown>]>([
    ['açıklama alanı yok', { belgeKodu: '1006', ettn: ETTN }],
    ['açıklama boş metin', { belgeKodu: '1006', belgeAciklama: '', ettn: ETTN }],
    ['açıklama yalnız boşluk', { belgeKodu: '1006', belgeAciklama: '   ', ettn: ETTN }],
    ['açıklama null', { belgeKodu: '1006', belgeAciklama: null, ettn: ETTN }],
  ])('kod var, %s → kod taşınır, açıklama anahtarı YOK (boş metin değil)', (_ad, gibDurum) => {
    const f = durumla(gibDurum);
    expect(f.gibBelgeKodu).toBe('1006');
    expect(alanlar(f)).toEqual([true, false]);
  });

  it.each<[string, Record<string, unknown>]>([
    ['kod boş metin', { belgeKodu: '', belgeAciklama: 'Fatura kabul edildi', ettn: ETTN }],
    ['kod yalnız boşluk', { belgeKodu: '   ', belgeAciklama: 'Fatura kabul edildi', ettn: ETTN }],
    ['kod null', { belgeKodu: null, belgeAciklama: 'Fatura kabul edildi', ettn: ETTN }],
    ['kod alanı yok', { belgeAciklama: 'Fatura kabul edildi', ettn: ETTN }],
  ])('%s → iki alan da YOK (açıklama dolu olsa da: açıklama tek başına durum değildir)', (_ad, gibDurum) => {
    expect(alanlar(durumla(gibDurum))).toEqual([false, false]);
  });

  it('`gibDurum.ettn` faturanın UUID\'sinden FARKLI → iki alan da YOK (eski belgenin durumu yeni belgeye yapıştırılmaz)', () => {
    const f = durumla({ ...KABUL, ettn: BASKA_ETTN });
    expect(alanlar(f)).toEqual([false, false]);
    expect(f.uuid).toBe(`{${ETTN.toUpperCase()}}`);          // faturanın kendi UUID'si yerinde
  });

  it.each<[string, string, string]>([
    ['fatura `{BÜYÜK}`, durum küçük parantezsiz (canlıdaki biçim)', `{${ETTN.toUpperCase()}}`, ETTN],
    ['fatura küçük parantezsiz, durum `{BÜYÜK}`', ETTN, `{${ETTN.toUpperCase()}}`],
    ['fatura BÜYÜK parantezsiz, durum küçük', ETTN.toUpperCase(), ETTN],
    ['ikisi de aynı yazım', ETTN, ETTN],
    ['fatura boşluklu + parantezli, durum boşluklu', ` {${ETTN}} `, ` ${ETTN.toUpperCase()} `],
  ])('AYNI ETTN, yazım farkıyla (%s) → alanlar VAR', (_ad, faturaUuid, durumEttn) => {
    const f = durumla({ ...KABUL, ettn: durumEttn }, { cha_uuid: faturaUuid });
    expect([f.gibBelgeKodu, f.gibBelgeAciklama]).toEqual(['2001', 'Fatura kabul edildi']);
  });

  it('karşılaştırma `uuid` alanıyla AYNI kaynak sırasını okur (cha_uuid → cha_ettn → uuid)', () => {
    const yalnizEttn = durumla(KABUL, { cha_uuid: undefined, cha_ettn: `{${ETTN.toUpperCase()}}` });
    expect([yalnizEttn.uuid, yalnizEttn.gibBelgeKodu]).toEqual([`{${ETTN.toUpperCase()}}`, '2001']);
    const yalnizUuid = durumla(KABUL, { cha_uuid: undefined, uuid: ETTN });
    expect([yalnizUuid.uuid, yalnizUuid.gibBelgeKodu]).toEqual([ETTN, '2001']);
    // cha_uuid doluyken öncelik ondadır: cha_ettn eşleşse de cha_uuid başka belgeyse durum taşınmaz.
    const celisen = durumla(KABUL, { cha_uuid: BASKA_ETTN, cha_ettn: ETTN });
    expect(alanlar(celisen)).toEqual([false, false]);
  });

  it('faturanın UUID\'si YOKKEN ETTN\'li durum taşınmaz (durumun ait olduğu belge bu kayıtta görünmüyor)', () => {
    const f = durumla(KABUL, { cha_uuid: undefined });
    expect(f.uuid).toBeUndefined();
    expect(alanlar(f)).toEqual([false, false]);
  });

  it('`gibDurum.ettn` alanı OLMAYAN eski tarama kaydı: karşılaştırılacak ETTN yok → kod taşınır (taramanın kuralıyla aynı)', () => {
    const { ettn: _atilan, ...ettnsiz } = KABUL;
    void _atilan;
    expect(durumla(ettnsiz).gibBelgeKodu).toBe('2001');
    expect(durumla({ ...ettnsiz, ettn: '' }).gibBelgeKodu).toBe('2001');
  });

  it('EKLEMELİ: `gibDurum` öteki alanların hiçbirini değiştirmez', () => {
    const yalin = mapMikroFatura('F', mikroKaydi);
    const { gibBelgeKodu: _kod, gibBelgeAciklama: _aciklama, gibBelgeTipi: _tip, ...gerisi } = durumla(KABUL);
    void _kod; void _aciklama; void _tip;
    expect(gerisi).toStrictEqual(yalin);
  });

  // 08.12.2026 (canlı ölçüm, evrak 474): Mikro'nun işlem türü «e-Arşiv» derken GİB belgeyi e-FATURA olarak tanıyabiliyor. Tarama
  // YANIT VEREN tipi `gibDurum.eBelgeTipi`'ne yazar; eşleyici onu `gibBelgeTipi` olarak taşır. `ebelgeTuru` (işlem türünden) DEĞİŞMEZ.
  it('`gibBelgeTipi`: GİB\'in yanıt verdiği tip (0 / 1) taşınır; `ebelgeTuru` aynen kalır; tip yoksa / tanınmıyorsa alan YOK', () => {
    const arsivIsaretli = { ...mikroKaydi, cha_ebelge_Islemturu: '2' };
    const f = mapMikroFatura('F', { ...arsivIsaretli, gibDurum: { ...KABUL, eBelgeTipi: 0 } });
    expect([f.ebelgeTuru, f.gibBelgeTipi]).toEqual([1, 0]);
    expect(mapMikroFatura('F', { ...mikroKaydi, gibDurum: { ...KABUL, eBelgeTipi: 1 } }).gibBelgeTipi).toBe(1);
    for (const tip of [undefined, null, 2, '0', -1]) {
      expect('gibBelgeTipi' in mapMikroFatura('F', { ...mikroKaydi, gibDurum: { ...KABUL, eBelgeTipi: tip } }), String(tip)).toBe(false);
    }
    // Kod yoksa (durum bilinmiyor) tip de taşınmaz.
    expect('gibBelgeTipi' in mapMikroFatura('F', { ...mikroKaydi, gibDurum: { belgeKodu: '', eBelgeTipi: 0 } })).toBe(false);
  });
});
