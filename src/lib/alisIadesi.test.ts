/**
 * alisIadesi.test.ts — alış iadesi yükleminin sözleşmesi (kullanıcı kararı 31.12.2026: tedarikçiye kesilen iade faturası sipariş / ciro
 * sayılmaz). Fikstür canlı biçimde: `cha_tip` ve `cha_normal_Iade` METİN. Veri uydurmadır.
 */
import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ALIS_IADESI_NEDENI, alisIadesiBasligiMi, alisIadesiMi, alisIadesiSiparisiMi, yalnizIadedenIptalMi } from './alisIadesi';
import { mapMikroFatura } from '../hooks/useMikroFaturalar';
import { MF_KAYNAGI } from './mfKaynagi';

const IADE_DEGERLERI: Array<[string, unknown, boolean]> = [
  ["metin '1'", '1', true], ['sayı 1', 1, true], ['true', true, true],
  ["metin '0'", '0', false], ['sayı 0', 0, false], ['false', false, false], ['null', null, false], ['boş metin', '', false],
];

describe('alisIadesiBasligiMi (ham Mikro başlığı)', () => {
  it.each(IADE_DEGERLERI)('satış başlığı + cha_normal_Iade %s', (_ad, deger, beklenen) => {
    expect(alisIadesiBasligiMi({ cha_tip: '0', cha_normal_Iade: deger })).toBe(beklenen);
    expect(alisIadesiBasligiMi({ cha_tip: 0, cha_normal_Iade: deger })).toBe(beklenen);
  });

  it('alan yoksa iade DEĞİL (bugünkü davranış)', () => {
    expect(alisIadesiBasligiMi({ cha_tip: '0' })).toBe(false);
  });

  it('alış başlığı + 1 (satış iadesi) alış iadesi DEĞİL', () => {
    expect(alisIadesiBasligiMi({ cha_tip: '1', cha_normal_Iade: '1' })).toBe(false);
    expect(alisIadesiBasligiMi({ cha_tip: 1, cha_normal_Iade: 1 })).toBe(false);
  });

  it('cha_tip okunamıyorsa iade DEĞİL (null / boş / yok / metin: Number(null) 0 olmasın)', () => {
    for (const cha_tip of [null, '', undefined, 'x']) expect(alisIadesiBasligiMi({ cha_tip, cha_normal_Iade: '1' })).toBe(false);
  });

  // Eşitlik yalnız `cha_tip` OKUNABİLEN girdiler içindir: okunamıyorsa sunucu iade saymaz, istemci yön varsayımıyla (giden) sayar.
  it('istemci satırıyla (mapMikroFatura + alisIadesiMi) aynı girdide aynı cevap', () => {
    for (const cha_tip of ['0', '1', 0, 1]) {
      for (const [, cha_normal_Iade] of IADE_DEGERLERI) {
        const ham = { cha_tip, cha_normal_Iade };
        expect(alisIadesiMi(mapMikroFatura('g', ham)), JSON.stringify(ham)).toBe(alisIadesiBasligiMi(ham));
      }
      expect(alisIadesiMi(mapMikroFatura('g', { cha_tip }))).toBe(false);
    }
  });
});

describe('alisIadesiMi (istemci satırı)', () => {
  it('yalnız giden + iade === true', () => {
    expect(alisIadesiMi({ yon: 'giden', iade: true })).toBe(true);
    expect(alisIadesiMi({ yon: 'gelen', iade: true })).toBe(false);
    expect(alisIadesiMi({ yon: 'giden', iade: false })).toBe(false);
    expect(alisIadesiMi({ yon: 'giden' })).toBe(false);
    expect(alisIadesiMi({ yon: 'giden', iade: '1' })).toBe(false);
  });
});

describe('alisIadesiSiparisiMi', () => {
  const SIPARIS = { source: MF_KAYNAGI, status: 'Cancelled', iptalNedeni: ALIS_IADESI_NEDENI };
  it('MF kaynağı + Cancelled + iptalNedeni üçü birlikte', () => {
    expect(ALIS_IADESI_NEDENI).toBe('alisIadesi');
    expect(alisIadesiSiparisiMi(SIPARIS)).toBe(true);
    expect(alisIadesiSiparisiMi({ ...SIPARIS, source: undefined })).toBe(false);   // elle açılan sipariş geçemez
    expect(alisIadesiSiparisiMi({ ...SIPARIS, status: 'Delivered' })).toBe(false);
    expect(alisIadesiSiparisiMi({ ...SIPARIS, iptalNedeni: null })).toBe(false);
    expect(alisIadesiSiparisiMi({ source: MF_KAYNAGI, status: 'Cancelled' })).toBe(false);
  });
});

describe('yalnizIadedenIptalMi', () => {
  const o = { source: MF_KAYNAGI, status: 'Cancelled', iptalNedeni: ALIS_IADESI_NEDENI };
  it('iade kuralı yüzünden iptal → true; önceden de iptal, başka neden ya da geçerli sipariş → false', () => {
    expect(yalnizIadedenIptalMi({ ...o, iptalOncekiDurum: 'Delivered' })).toBe(true);
    expect(yalnizIadedenIptalMi({ ...o, iptalOncekiDurum: null })).toBe(true);
    expect(yalnizIadedenIptalMi({ ...o, iptalOncekiDurum: 'Cancelled' })).toBe(false);
    expect(yalnizIadedenIptalMi({ ...o, iptalNedeni: null, iptalOncekiDurum: 'Delivered' })).toBe(false);
    expect(yalnizIadedenIptalMi({ ...o, status: 'Delivered', iptalOncekiDurum: 'Delivered' })).toBe(false);
  });
});

// AI5 çiti: yüklemi yalnız bilinen dosyalar okur. KDV beyanı / mutabakatı, Gelir/Gider, ödeme durumu, matrah tanısı, stok / maliyet
// dökümü gibi DOKUNULMAZ hesaplara süzgeç eklenirse bu liste kırılır (liste bilerek elle tutulur).
describe('ÇİT · lib/alisIadesi okuyan üretim dosyaları', () => {
  it('küme birebir', () => {
    const dosyalar = (dizin: string): string[] => readdirSync(dizin, { withFileTypes: true }).flatMap(g =>
      g.isDirectory() ? dosyalar(join(dizin, g.name)) : /\.tsx?$/.test(g.name) && !/\.(test|testDuzenegi)\./.test(g.name) ? [join(dizin, g.name)] : []);
    const okuyan = dosyalar('src').filter(d => /from '[./]+(lib\/)?alisIadesi(\.js)?'/.test(readFileSync(d, 'utf8'))).sort();
    expect(okuyan).toEqual([
      'src/App.tsx',   // yapay zekâ iş bağlamı: alış iadesi siparişi müşteri siparişi sayılmaz (şartname «iptal sipariş» IC2.8)
      'src/components/AccountingModule.tsx',
      'src/components/DemandForecastPanel.tsx',
      // 2026-12-31 (menü grup 4, KG4): satış özeti tedarikçiye kesilen iadeyi ciroya katmaz. KDV toplamına süzgeç YOK.
      'src/components/accounting/KdvTab.tsx',
      'src/pages/RaporlarPage.tsx',
      'src/server/routes/mikro/ebelge.ts',
      'src/utils/muhasebe/faturalar.ts',
      'src/utils/muhasebe/finansalOranlar.ts',
      'src/utils/muhasebe/karZarar.ts',
      // 2026-12-31 (menü grup 4, KG2): yalnız «listede resmî SATIŞ faturası var mı» sorusu; iadenin KDV'si toplamda kalır.
      'src/utils/muhasebe/kdvBeyan.ts',
      'src/utils/muhasebe/mikroCiro.ts',
      'src/utils/muhasebe/satislar.ts',
      'src/utils/muhasebe/vergiTakvimiKdv.ts',
      'src/utils/pano/ciroDonem.ts',
      'src/utils/pano/mikroBirlesim.ts',
    ]);
  });
});
