/**
 * alisIadesi.okuyucular.test.ts — tedarikçiye kesilen iade faturasını düşen HESAPLAR (şartname alış iadesi AI3, AI5, AI6;
 * kullanıcı kararı 31.12.2026). Girdi gerçek `mapMikroFatura`dan geçer (ham biçim canlıdaki gibi metin). Veri uydurmadır.
 *
 * İki yüz: (AI3) ciro okuyucuları iade eklenince AYNI toplamı verir; (AI5) KDV / beyan / liste hesapları iadeyi saymaya DEVAM eder.
 */
import { describe, it, expect } from 'vitest';
import { mapMikroFatura } from '../../hooks/useMikroFaturalar';
import { MF_KAYNAGI } from '../../lib/mfKaynagi';
import { ALIS_IADESI_NEDENI } from '../../lib/alisIadesi';
import { panoCirosu } from '../pano/mikroBirlesim';
import { ciroDegisimi } from '../pano/ciroDonem';
import { mikroToplam, mikroCiroMaliyet, finansSiparisSayaclari } from './mikroCiro';
import { mikroCiro } from './finansalOranlar';
import { ayKarZarar } from './karZarar';
import {
  mikroSatisSatirlari, satisYerelListesi, satisCiftSayimOzeti, satisKaynaksizDisi, satisKpi, satisIkizAnahtarlari,
  satisAlisIadesiFaturalari, satisAlisIadesiSiparisleri, siparisFaturasi, type SatisSiparisi,
} from './satislar';
import { faturaKpi, mikroFaturaSatirlari } from './faturalar';
import { ayKdvOnerisi, type VTOrder } from './vergiTakvimiKdv';
import { kdvDonemi } from './kdvBeyan';
import { babsFormu, kdvAnalizi } from './babsKdvAnaliz';
import { kdvMutabakat } from './butceVaryans';
import { kdvAylikOzet } from './kdvAylik';
import { gelirGiderOzeti } from './gelirGider';
import { faturaUstBilgisi } from './faturaUstBilgisi';
import { faturaOdemeDurumlari, faturaOdemeAyrintisi } from './faturaOdemeDurumu';
import { kdvBorcu } from './nakitBilanco';
import { gidenEBelgeler } from '../ebelge/gidenBelgeler';

const fatura = (sira: number, meblag: number, ek: Record<string, unknown> = {}) => mapMikroFatura(`f${sira}`, {
  cha_tip: '0', cha_evrakno_seri: '', cha_evrakno_sira: sira, cha_tarihi: '2026-06-15', cha_meblag: meblag, cha_kod: 'ORNEK-CARI',
  kdvTutari: meblag / 6, matrah: meblag - meblag / 6, oranSayisi: 1, vergiPntr: 4, cha_ebelge_Islemturu: 1,
  cha_uuid: `3f2a9c1${sira % 10}-7b4e-4d2a-9c31-5e8f0a6b2d47`, ...ek,
});
const SATIS = fatura(1, 12000);
const IADE = fatura(2, 6000, { cha_normal_Iade: '1' });
const IKISI = [SATIS, IADE];
const BUGUN = new Date(2026, 5, 20);
const toplam = (t: { toplam: number }) => t.toplam;

const siparis = (id: string, tutar: number, ek: Record<string, unknown> = {}) => ({
  id, customerName: id, totalPrice: tutar, status: 'Delivered', faturali: true, createdAt: '2026-06-10T09:00:00', kdvOran: 20, ...ek,
}) as unknown as SatisSiparisi & VTOrder & { id: string };
const mf = (sira: string, tutar: number, ek: Record<string, unknown> = {}) =>
  siparis(`mf-${sira}`, tutar, { source: MF_KAYNAGI, mikroEvrak: { seri: '', sira }, ...ek });
const IADE_SIPARISI = mf('2', 6000, { status: 'Cancelled', iptalNedeni: ALIS_IADESI_NEDENI, iptalOncekiDurum: 'Delivered' });

describe('AI3 · ciro okuyucuları: iade eklenince toplam değişmez, iade tek başına gerçek 0 / boş', () => {
  it('Pano cirosu (panoCirosu) ve değişim rozeti (ciroDegisimi)', () => {
    expect(toplam(panoCirosu([], IKISI).tutar)).toBe(12000);
    expect(panoCirosu([], [IADE]).tutar).toEqual({ toplam: 0, bilinen: 0, bilinmeyen: 0 });
    expect(toplam(ciroDegisimi([], IKISI, BUGUN)!.bu)).toBe(12000);
    expect(ciroDegisimi([], [IADE], BUGUN)!.bu.toplam).toBe(0);
  });
  it('tarihsiz iade rozeti susturmaz', () => {
    const tarihsiz = fatura(3, 500, { cha_normal_Iade: '1', cha_tarihi: '' });
    expect(ciroDegisimi([], [SATIS, tarihsiz], BUGUN)).not.toBeNull();
  });
  it('mikroToplam / mikroCiroMaliyet (Finans, Şube)', () => {
    expect(toplam(mikroToplam(IKISI, { yon: 'giden' }))).toBe(12000);
    expect(mikroCiroMaliyet(IKISI).ciro.toplam).toBe(12000);
    expect(mikroToplam([IADE], { yon: 'giden' })).toEqual({ toplam: 0, bilinen: 0, bilinmeyen: 0 });
  });
  it('finansSiparisSayaclari: iade sayılmaz; ikizi yine kümede (iptal MF yerel listeden düşer)', () => {
    const o = finansSiparisSayaclari([IADE_SIPARISI], IKISI);
    expect([o.faturali, o.faturasiz, o.toplam]).toEqual([1, 0, 1]);
    const tek = finansSiparisSayaclari([IADE_SIPARISI], [IADE]);
    expect([tek.faturali, tek.faturasiz, tek.toplam]).toEqual([0, 0, 0]);
  });
  it('Finansal Oranlar (mikroCiro) ve kâr / zarar (ayKarZarar)', () => {
    expect(mikroCiro(IKISI).toplam).toBe(12000);
    expect(mikroCiro([IADE]).bilinen).toBe(0);
    expect(ayKarZarar([], IKISI, BUGUN).gelir).toBe(12000);
    expect(ayKarZarar([], [IADE], BUGUN).gelirBilinen).toBe(0);
  });
});

describe('AI3 · Satışlar', () => {
  const secim = { yil: '2026', cetpaEvrakNolari: new Set<string>(), cariAdMap: new Map<string, string>(), arama: '' };
  const ikizli = mf('1', 12000);
  const yerel = siparis('yerel', 300, { faturali: false });
  const orders = [ikizli, IADE_SIPARISI, yerel];
  const ikizler = satisIkizAnahtarlari(IKISI, new Set());

  it('iade satırı listeye girmez; not aynı yıl / arama süzgecinden geçen iade faturalarını sayar', () => {
    expect(mikroSatisSatirlari(IKISI, secim).map(f => f.faturaNo)).toEqual(['1']);
    expect(mikroSatisSatirlari([IADE], secim)).toEqual([]);
    expect(satisAlisIadesiFaturalari(IKISI, secim)).toEqual({ adet: 1, tutar: { toplam: 6000, bilinen: 1, bilinmeyen: 0 } });
    expect(satisAlisIadesiFaturalari(IKISI, { ...secim, yil: '2025' }).adet).toBe(0);
    expect(satisAlisIadesiFaturalari(IKISI, { ...secim, arama: 'yok-böyle' }).adet).toBe(0);
  });
  it('iade siparişi İKİ görünümde de listeden düşer', () => {
    expect(satisYerelListesi(orders, { mikroDahil: false, ikizAnahtarlari: ikizler })).toEqual([ikizli, yerel]);
    expect(satisYerelListesi(orders, { mikroDahil: true, ikizAnahtarlari: ikizler })).toEqual([yerel]);
    // Mikro dahilken ikiz kuralından BAĞIMSIZ: faturası listede olmasa da iade siparişi satış değildir.
    expect(satisYerelListesi(orders, { mikroDahil: true, ikizAnahtarlari: new Set() })).toEqual([ikizli, yerel]);
  });
  it('ikiz notu iade siparişini saymaz; eskiCiro − yeniCiro = eşleşen + kaynaksız + alış iadesi', () => {
    const o = satisCiftSayimOzeti(orders, ikizler);
    expect([o.eslesenAdet, o.ikizsizMfAdet, o.kaynaksizAdet, o.alisIadesiAdet]).toEqual([1, 0, 0, 1]);
    expect(o.alisIadesiTutar.toplam).toBe(6000);
    const eski = 12000 + 6000 + 300;
    const yeni = satisKpi(satisYerelListesi(orders, { mikroDahil: true, ikizAnahtarlari: ikizler }), [], false).ciro.toplam;
    expect(eski - yeni).toBe(o.eslesenTutar.toplam + o.kaynaksizTutar.toplam + o.alisIadesiTutar.toplam);
  });
  it('ikizsiz / kaynaksız işaretli iade siparişi de o sayaçlara girmez (iki dal)', () => {
    const isaretli = mf('9', 50, { status: 'Cancelled', iptalNedeni: ALIS_IADESI_NEDENI, mfKaynaksiz: true });
    const o = satisCiftSayimOzeti([isaretli], new Set());
    expect([o.ikizsizMfAdet, o.kaynaksizAdet, o.alisIadesiAdet]).toEqual([0, 0, 1]);
    expect(satisKaynaksizDisi([isaretli], o).adet).toBe(0);
    expect(satisKaynaksizDisi([isaretli], null).adet).toBe(0);
    expect(satisAlisIadesiSiparisleri([isaretli, yerel]).adet).toBe(1);
  });
  it('elle açılan / başka nedenle iptal sipariş iade siparişi sayılmaz', () => {
    const elle = siparis('elle', 10, { status: 'Cancelled', iptalNedeni: ALIS_IADESI_NEDENI });
    const baska = mf('7', 10, { status: 'Cancelled' });
    expect(satisAlisIadesiSiparisleri([elle, baska]).adet).toBe(0);
    // İade siparişi değiller ama iptaller: listede yine yoklar (iptal sipariş satış değildir, K2).
    expect(satisYerelListesi([elle, baska], { mikroDahil: false, ikizAnahtarlari: new Set() })).toHaveLength(0);
  });
});

describe('AI3 · Faturalar kartı (faturaKpi)', () => {
  const satirlar = (liste: ReturnType<typeof fatura>[]) =>
    mikroFaturaSatirlari(liste, { yon: 'hepsi', yil: 'hepsi', ebelgeTuru: 'all', cetpaEvrakNolari: new Set(), cariAdMap: new Map() });

  it('satış / giden adedi iadesiz, iade ayrı; liste ve toplam adet DEĞİŞMEZ', () => {
    expect(satirlar(IKISI)).toHaveLength(2);
    const k = faturaKpi([], satirlar(IKISI), { kaynak: 'hepsi' });
    expect([k.adet, k.mikroAdet, k.mikroGidenAdet]).toEqual([2, 2, 1]);
    expect(k.satis.toplam).toBe(12000);
    expect(k.alisIadesi).toEqual({ adet: 1, tutar: { toplam: 6000, bilinen: 1, bilinmeyen: 0 } });
    expect(faturaKpi([], satirlar([IADE]), { kaynak: 'mikro' }).satis).toEqual({ toplam: 0, bilinen: 0, bilinmeyen: 0 });
    expect(faturaKpi([], satirlar(IKISI), { kaynak: 'cetpa' }).alisIadesi.adet).toBe(0);
  });
  it('seri Q iade «faturasız» sayılmaz', () => {
    const qIade = fatura(4, 900, { cha_evrakno_seri: 'Q', cha_normal_Iade: '1' });
    const k = faturaKpi([], satirlar([qIade]), { kaynak: 'mikro' });
    expect([k.faturasiz.adet, k.alisIadesi.adet]).toEqual([0, 1]);
  });
});

describe('AI3 · Vergi Takvimi önerisi: iptalden önce ve sonra BİREBİR aynı', () => {
  const donem = '2026/06';
  it('iade siparişi iptal edilince öneri değişmez', () => {
    const once = ayKdvOnerisi([mf('2', 6000)], donem, []);
    expect(once).toBe(1200);
    expect(ayKdvOnerisi([IADE_SIPARISI], donem, [])).toBe(once);
  });
  it('başka nedenle iptal MF düşer; eşlemeden önce de iptal olan iade siparişi düşer', () => {
    expect(ayKdvOnerisi([mf('2', 6000, { status: 'Cancelled' })], donem, [])).toBe(0);
    expect(ayKdvOnerisi([mf('2', 6000, { status: 'Cancelled', iptalNedeni: ALIS_IADESI_NEDENI, iptalOncekiDurum: 'Cancelled' })], donem, [])).toBe(0);
  });
  it('siparişi HİÇ doğmamış iade faturası siparişinin vereceği değerle girer; siparişi olan bir kez sayılır', () => {
    const once = ayKdvOnerisi([mf('2', 6000)], donem, []);
    expect(ayKdvOnerisi([], donem, IKISI)).toBe(once);
    expect(ayKdvOnerisi([mf('2', 6000)], donem, IKISI)).toBe(once);
    expect(ayKdvOnerisi([IADE_SIPARISI], donem, IKISI)).toBe(once);
    // Aynı numaralı iki iade başlığından eskiden tek sipariş doğardı.
    expect(ayKdvOnerisi([], donem, [IADE, IADE])).toBe(once);
  });
  it('siparişin kendi kuralı önce gelir: elle iptal ve kaynaksız siparişin faturası öneriye geri GİRMEZ', () => {
    expect(ayKdvOnerisi([mf('2', 6000, { status: 'Cancelled' })], donem, IKISI)).toBe(0);
    expect(ayKdvOnerisi([{ ...IADE_SIPARISI, mfKaynaksiz: true }], donem, [])).toBe(0);
  });
  it('siparişi olmayan satış faturası, seri Q iade, başka ayın iadesi ve tutarı bilinmeyen iade girmez', () => {
    expect(ayKdvOnerisi([], donem, [SATIS])).toBe(0);
    expect(ayKdvOnerisi([], donem, [fatura(5, 900, { cha_evrakno_seri: 'Q', cha_normal_Iade: '1' })])).toBe(0);
    expect(ayKdvOnerisi([], '2026/07', [IADE])).toBe(0);
    expect(ayKdvOnerisi([], donem, [{ ...IADE, tutar: NaN }])).toBe(0);
  });
});

describe('AI5 · dokunulmaz hesaplar iadeyi saymaya devam eder', () => {
  it('KDV beyanı ve bilanço KDV borcu: iadenin hesaplanan KDV\'si içeride', () => {
    expect(kdvDonemi([], IKISI, 2026, 6).hesaplanan.toplam).toBe(3000);
    expect(kdvBorcu([], IKISI, '2026-06').mikroNet).toBe(3000);
  });
  it('Ba-Bs: iki fatura da formda', () => {
    const f = babsFormu(IKISI, 'giden', '2026-06', () => undefined);
    expect([f.faturaSayisi, f.toplam.toplam]).toEqual([2, 18000]);
  });
  it('fatura listesi ve e-Belge giden: iade satırı yerinde', () => {
    expect(mikroFaturaSatirlari(IKISI, { yon: 'giden', yil: '2026', ebelgeTuru: 'all', cetpaEvrakNolari: new Set(), cariAdMap: new Map() })
      .map(f => f.faturaNo)).toEqual(['1', '2']);
    expect(gidenEBelgeler(IKISI, new Map(), new Set()).belgeler.map(b => b.belgeNo)).toEqual(['1', '2']);
  });

  it('KDV analizi: iadenin KDV\'si tahsil tarafında ve oran dağılımında', () => {
    const a = kdvAnalizi(IKISI, 2026);
    expect([a.faturaSayisi, a.toplamTahsil.toplam, a.toplamNet, a.oranDagilimi['20']?.toplam]).toEqual([2, 3000, 3000, 3000]);
  });
  it('KDV mutabakatı: iade faturası içeride; iade siparişinin iptali sonucu değiştirmez', () => {
    const once = kdvMutabakat(IKISI, [mf('2', 6000, { kdvTutari: 1000 })], '2026-06');
    expect([once.faturaAdedi, once.faturasizAdedi, once.ciro.toplam, once.kdv.toplam]).toEqual([2, 0, 18000, 3000]);
    expect(kdvMutabakat(IKISI, [IADE_SIPARISI], '2026-06')).toEqual(once);
  });
  it('siparişten okuyan KDV hesapları (kdvAylikOzet, kdvBorcu): iptalden önce ve sonra aynı', () => {
    const once = mf('2', 6000, { kdvTutari: 1000 });
    const sonra = mf('2', 6000, { kdvTutari: 1000, status: 'Cancelled', iptalNedeni: ALIS_IADESI_NEDENI, iptalOncekiDurum: 'Delivered' });
    expect(kdvAylikOzet([sonra], BUGUN)).toEqual(kdvAylikOzet([once], BUGUN));
    expect(kdvBorcu([sonra], IKISI, '2026-06')).toEqual(kdvBorcu([once], IKISI, '2026-06'));
  });
  it('Gelir/Gider: iade gelire girmez, «alış iadesi dâhil değil» sayacında görünür', () => {
    const o = gelirGiderOzeti([], IKISI, { yil: 2026, ay: 6 });
    expect([o.gelir.toplam, o.mikroSatisAdedi, o.alisIadesiDisi]).toEqual([10000, 1, 1]);
  });
  it('fatura detayı: iptal edilmiş iade siparişi faturasını ve belge numarasını bulmaya devam eder', () => {
    const iadeBelgeli = fatura(2, 6000, { cha_normal_Iade: '1', cha_belge_no: 'ORNEK-BELGE-2' });
    expect(siparisFaturasi(IADE_SIPARISI, [SATIS, iadeBelgeli])).toBe(iadeBelgeli);
    expect(faturaUstBilgisi(IADE_SIPARISI as never, [SATIS, iadeBelgeli]).belgeNo).toBe('ORNEK-BELGE-2');
  });
  it('ödeme durumu: iade faturası cari kuyruğunda fatura olarak kalır', () => {
    const h = (id: string, sira: number, meblag: number, ek: Record<string, unknown> = {}) => ({
      id, cha_kod: 'ORNEK-CARI', cha_cari_cins: '0', cha_evrak_tip: '63', cha_cinsi: '0', cha_tip: '0', cha_evrakno_seri: '',
      cha_evrakno_sira: sira, cha_tarihi: '2026-06-15', cha_meblag: meblag, cha_d_cins: '0', ...ek,
    });
    const hareketler = [h('iade', 2, 600, { cha_normal_Iade: '1' }), h('odeme', 3, 100, { cha_tip: '1', cha_evrak_tip: '1' })];
    expect(faturaOdemeDurumlari(hareketler).durumlar.iade).toEqual({ durum: 'kismi', acik: 500 });
    expect(faturaOdemeAyrintisi(hareketler, 'iade')?.odenen).toBe(100);
  });
});
