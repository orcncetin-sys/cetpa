/**
 * sozlesme.yazan.istemci.test.ts — İSTEMCİ üreticilerinin ALAN SÖZLEŞMESİ, örnek kapsaması ve sayı çitleri (YY-2.2b dilim 3, şartname K1 / K2 / K3 / K4; 13.12.2026).
 * Ağa çıkmaz. Gövdeler `altin/kayit/*.json`dan okunur: kayıtları `altin/yazan.istemci.altin.test.ts` (istemci), `altin/yazan.sunucu.altin.test.ts` (sunucu) ve
 * `altin/yazan.rota.altin.test.ts` (rota içi) üretir ve bayt bayt doğrular. Karşılaştırıcı ve defter işlevleri dilim 1'in düzeneğinden gelir;
 * burada üç kaynağın gövdeleri AYNI yöntem altında birleştirilir (`DekontKaydetV2` sunucu ucundan ve istemci üreticisinden gelir).
 * Defter AYRIDIR (`ISTEMCI_SAPMALARI`): yalnız istemci kaynağından gelen ve öteki defterlerde bulunmayan satırlar.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as mikroEvrak from '../../services/mikroEvrak';
import type { BelgeOzeti } from './belge/ozetUret.js';
import { YONTEM_TABLOSU } from './yontemler.js';
import { MIKRO_EVRAK_KAPILARI } from '../../lib/mikroEvrakKapilari';
import { BILINEN_SAPMALAR } from './sozlesme.testDuzenegi.js';
import {
  YAZAN_SAPMALARI, gonderilmeyenAlanlar, senaryoTuru, yazanDefterFarki, yazanDefterHatalari, yazanSapmalari, type YazanGovdesi,
} from './sozlesme.yazan.testDuzenegi.js';
import { ROTA_ICI_SAPMALARI } from './sozlesme.yazan.rota.testDuzenegi.js';
import {
  FIRLATAN_SENARYOLAR, ISTEMCI_MUAF, ISTEMCI_SAPMALARI, ISTEMCI_SENARYOLARI, ISTEMCI_URETICILERI, SUNUCU_KURUCULARI, SUNUCU_MUAF, SUNUCU_YONTEMLERI,
  HESAPLANAN_ANAHTAR, islevGovdesi, kapsamaEksikleri, kaynakSatirlari, nesneAnahtarlari, yaprakAdlari,
} from './sozlesme.yazan.istemci.testDuzenegi.js';

const dosya = (g: string): string => readFileSync(fileURLToPath(new URL(g, import.meta.url)), 'utf-8');
const OZET: BelgeOzeti = JSON.parse(dosya('./belge/mikroBelgeOzeti.json'));

interface KayitCagri { yontem: string; govde: string; zarf: boolean; secenek: string | null }
interface IstemciKaydi { uretici: string; yontem: string; govde: string }
const SUNUCU_KAYDI = JSON.parse(dosya('./altin/kayit/yazanlar.json')) as Record<string, { mikroPost: KayitCagri[] }>;
const ROTA_KAYDI = JSON.parse(dosya('./altin/kayit/yazanlar-rota.json')) as Record<string, { mikroPost: KayitCagri[] }>;
const ISTEMCI_KAYDI = JSON.parse(dosya('./altin/kayit/yazanlar-istemci.json')) as Record<string, IstemciKaydi>;

interface Gonderim { kaynak: 'sunucu' | 'rota' | 'istemci'; senaryo: string; yontem: string; uretici: string | null; govde: unknown }
const gonderimler: Gonderim[] = [
  ...Object.entries(SUNUCU_KAYDI).flatMap(([senaryo, v]) => v.mikroPost.map(c => ({ kaynak: 'sunucu' as const, senaryo, yontem: c.yontem, uretici: null, govde: JSON.parse(c.govde) as unknown }))),
  ...Object.entries(ROTA_KAYDI).flatMap(([senaryo, v]) => v.mikroPost.map(c => ({ kaynak: 'rota' as const, senaryo, yontem: c.yontem, uretici: null, govde: JSON.parse(c.govde) as unknown }))),
  ...Object.entries(ISTEMCI_KAYDI).map(([senaryo, v]) => ({ kaynak: 'istemci' as const, senaryo, yontem: v.yontem, uretici: v.uretici, govde: JSON.parse(v.govde) as unknown })),
];
const govdeHaritasi = (liste: readonly Gonderim[]): ReadonlyMap<string, readonly YazanGovdesi[]> => {
  const harita = new Map<string, YazanGovdesi[]>();
  for (const g of liste) {
    const l = harita.get(g.yontem) ?? [];
    l.push({ etiket: g.senaryo, govde: g.govde });
    harita.set(g.yontem, l);
  }
  return harita;
};
const TUM_GOVDELER = govdeHaritasi(gonderimler);
const ISTEMCI_GOVDELERI = govdeHaritasi(gonderimler.filter(g => g.kaynak === 'istemci'));

// ── Sayı çitleri (K1) ────────────────────────────────────────────────────────────────────────────────────────────────────────
describe('sayı çitleri — yöntem tablosundan türetilir (değişirse kırmızı)', () => {
  const uretici = new Set([...SUNUCU_YONTEMLERI, ...ISTEMCI_URETICILERI.map(u => u.yontem)]);
  const yazanlar = [...YONTEM_TABLOSU].filter(([, k]) => k.tur === 'yazan');
  const belgeli = yazanlar.filter(([, k]) => k.belge === 'var').map(([ad]) => ad);
  const belgesiz = yazanlar.filter(([, k]) => k.belge === 'yok').map(([ad]) => ad);

  it('istemci üreticisi sayısı 16: `mikroEvrak.ts` dışa aktarımlarındaki `…Payload` işlevleriyle tablo birebir', () => {
    const disa = Object.entries(mikroEvrak).filter(([ad, v]) => /Payload$/.test(ad) && typeof v === 'function').map(([ad]) => ad).sort();
    expect(disa).toHaveLength(16);
    expect(ISTEMCI_URETICILERI.map(u => u.uretici).sort()).toEqual(disa);
    expect(new Set(ISTEMCI_URETICILERI.map(u => u.yontem)).size).toBe(16);
  });

  it('tablodaki her yöntem yöntem tablosunda YAZAN ve `evrak/kaydet` beyaz listesinde; sunucu yöntemleri yazan ve belgeli', () => {
    for (const u of ISTEMCI_URETICILERI) {
      expect(YONTEM_TABLOSU.get(u.yontem)?.tur, u.uretici).toBe('yazan');
      expect(MIKRO_EVRAK_KAPILARI.has(u.yontem), `${u.uretici} → ${u.yontem}: beyaz listede yok`).toBe(true);
    }
    for (const y of SUNUCU_YONTEMLERI) {
      expect(YONTEM_TABLOSU.get(y)?.tur, y).toBe('yazan');
      expect(YONTEM_TABLOSU.get(y)?.belge, y).toBe('var');
    }
  });

  it('çağıran dosya notları gerçek: her çağıran dosya üreticiyi çağırır; çağıransız iki üretici ad notuyla (bakimSarfiyatPayload, servisMalzemePayload)', () => {
    for (const u of ISTEMCI_URETICILERI) {
      for (const c of u.cagiranlar) {
        expect(kaynakSatirlari(c.replace(/^src\//, '')).some(s => s.includes(`${u.uretici}(`)), `${c} → ${u.uretici}`).toBe(true);
      }
    }
    expect(ISTEMCI_URETICILERI.filter(u => u.cagiranlar.length === 0).map(u => u.uretici).sort()).toEqual(['bakimSarfiyatPayload', 'servisMalzemePayload']);
  });

  it('belgeli yazan 26: üreticisi olan 20, olmayan 6; belgesiz yazan 10: üreticisi olan 6, olmayan 4', () => {
    expect(belgeli).toHaveLength(26);
    expect(belgesiz).toHaveLength(10);
    expect(belgeli.filter(y => uretici.has(y))).toHaveLength(20);
    expect(belgeli.filter(y => !uretici.has(y))).toHaveLength(6);
    expect(belgesiz.filter(y => uretici.has(y))).toHaveLength(6);
    expect(belgesiz.filter(y => !uretici.has(y))).toHaveLength(4);
    expect(belgeli.filter(y => !uretici.has(y)).sort()).toEqual(
      ['AlinanTeklifKaydetV2', 'PersonelKaydetV2', 'PersonelizinKaydetV2', 'SayimKesinlestirmeV2', 'UretimRotaPlanKaydetV2', 'UrunRotaKaydetV2'].sort());
    expect(belgesiz.filter(y => !uretici.has(y)).sort()).toEqual(['BakimHareketleriKaydetV2', 'BakimSozlesmeKaydetV2', 'ServisFormuKaydetV2', 'ServisRotaPlanKaydetV2'].sort());
  });
});

// ── Kayıt bütünlüğü ──────────────────────────────────────────────────────────────────────────────────────────────────────────
describe('istemci kaydı — bütünlük', () => {
  it('kayıttaki senaryolar senaryo listesiyle birebir; her ad `normal-*` / `kusur-*`; üretici ve yöntem tabloyla uyumlu; gövde kanonik JSON', () => {
    expect(Object.keys(ISTEMCI_KAYDI).sort()).toEqual(ISTEMCI_SENARYOLARI.map(s => `istemci/${s.ad}`).sort());
    const tablo = new Map(ISTEMCI_URETICILERI.map(u => [u.uretici, u.yontem]));
    for (const [ad, v] of Object.entries(ISTEMCI_KAYDI)) {
      expect(senaryoTuru(ad), ad).not.toBeNull();
      expect(tablo.get(v.uretici), ad).toBe(v.yontem);
      expect(JSON.stringify(JSON.parse(v.govde)), ad).toBe(v.govde);
    }
  });

  it('fırlatan girdiler kayda GİRMEZ ve senaryo adları kayıtta yoktur', () => {
    for (const f of FIRLATAN_SENARYOLAR) expect(Object.keys(ISTEMCI_KAYDI), f.ad).not.toContain(`istemci/${f.ad}`);
  });

  it('`DekontKaydetV2` iki kaynaktan gelir ve ikisi de aynı yöntem altında birleşir', () => {
    const dekont = gonderimler.filter(g => g.yontem === 'DekontKaydetV2');
    expect(new Set(dekont.map(g => g.kaynak))).toEqual(new Set(['sunucu', 'istemci']));
    expect((TUM_GOVDELER.get('DekontKaydetV2') ?? []).length).toBe(dekont.length);
  });
});

// ── Sözleşme ve defter ───────────────────────────────────────────────────────────────────────────────────────────────────────
describe('üç kaynağın gövdeleri birleşik — belge sözleşmesi ve defter', () => {
  const birlesik = yazanSapmalari(YONTEM_TABLOSU, OZET, TUM_GOVDELER);
  const istemciSapmalari = yazanSapmalari(YONTEM_TABLOSU, OZET, ISTEMCI_GOVDELERI);
  const digerKimlikleri = new Set([...YAZAN_SAPMALARI, ...ROTA_ICI_SAPMALARI, ...BILINEN_SAPMALAR].map(s => s.id));

  it('gövdelerin kökünde `Mikro` ya da bağlam adı yoktur; sonlu olmayan sayı yoktur (deftere yazılamayan sert hata)', () => {
    expect(birlesik.sertHatalar).toEqual([]);
  });

  it('birleşik sapma kümesi = üç defterin birleşimi (eksik, bayat ve yinelenen boş)', () => {
    expect(yazanDefterFarki(birlesik.sapmalar, [...YAZAN_SAPMALARI, ...ROTA_ICI_SAPMALARI, ...ISTEMCI_SAPMALARI])).toEqual({ eksik: [], bayat: [], yinelenen: [] });
  });

  it('istemci defteri: geçerli satırlar; öteki defterlerle kesişim boş; her satır istemci gövdelerinden GERÇEKTEN çıkıyor (bayat satır yok)', () => {
    expect(yazanDefterHatalari(ISTEMCI_SAPMALARI, new Set(YONTEM_TABLOSU.keys()))).toEqual([]);
    expect(ISTEMCI_SAPMALARI.map(s => s.id).filter(id => digerKimlikleri.has(id))).toEqual([]);
    const istemciKimlikleri = new Set(istemciSapmalari.sapmalar.map(s => s.id));
    expect(ISTEMCI_SAPMALARI.map(s => s.id).filter(id => !istemciKimlikleri.has(id))).toEqual([]);
    for (const s of ISTEMCI_SAPMALARI) expect(YONTEM_TABLOSU.get(s.id.split(':')[0])?.belge, s.id).toBe('var');
  });

  it('istemci gövdelerinin her sapması bir defterde yazılıdır', () => {
    const hepsi = new Set([...digerKimlikleri, ...ISTEMCI_SAPMALARI.map(s => s.id)]);
    expect(istemciSapmalari.sapmalar.map(s => s.id).filter(id => !hepsi.has(id))).toEqual([]);
  });

  it('belgesiz yöntemlerde alan karşılaştırması yapılmaz: hiçbir defter satırı belgesiz yönteme ait değildir', () => {
    for (const s of ISTEMCI_SAPMALARI) expect(YONTEM_TABLOSU.get(s.id.split(':')[0])?.belge, s.id).not.toBe('yok');
    expect(birlesik.sapmalar.filter(s => YONTEM_TABLOSU.get(s.yontem)?.belge === 'yok')).toEqual([]);
  });

  it('ondalık değerin `integer` yola gitmesi sapma DEĞİL, bilgidir: aynı yolda defter satırı yoktur', () => {
    for (const b of birlesik.ondalikIntegerBilgisi) {
      expect(birlesik.sapmalar.filter(s => s.yontem === b.yontem && s.alanYolu === b.alanYolu), `${b.yontem}:${b.alanYolu}`).toEqual([]);
    }
  });

  it('RAPOR (sabitlenmez): yöntem başına tür sayıları, gönderilmeyen alanlar, ondalık bilgisi (`YAZAN_RAPOR=1` ile yazdırılır)', () => {
    const artir = (h: Record<string, Record<string, number>>, y: string, t: string): void => {
      h[y] ??= {};
      const onceki = h[y][t];
      h[y][t] = onceki === undefined ? 1 : onceki + 1;
    };
    const say: Record<string, Record<string, number>> = {};
    for (const s of birlesik.sapmalar) artir(say, s.yontem, s.tur);
    const eksik: Record<string, string[]> = {};
    for (const [yontem, liste] of ISTEMCI_GOVDELERI) {
      const k = YONTEM_TABLOSU.get(yontem); const o = OZET.yontemler.find(x => x.ad === yontem);
      if (k && o && k.belge === 'var') eksik[yontem] = gonderilmeyenAlanlar(k, o, liste);
    }
    const istemciYonSay: Record<string, Record<string, number>> = {};
    for (const s of istemciSapmalari.sapmalar) artir(istemciYonSay, s.yontem, s.tur);
    if (process.env.YAZAN_RAPOR === '1') {
      console.info('RAPOR birlesikSapmaSayilari', JSON.stringify(say));
      console.info('RAPOR istemciSapmaSayilari', JSON.stringify(istemciYonSay));
      console.info('RAPOR istemciSapmaKimlikleri', JSON.stringify(istemciSapmalari.sapmalar.map(s => s.id).sort(), null, 1));
      console.info('RAPOR ondalikIntegerBilgisi', JSON.stringify(birlesik.ondalikIntegerBilgisi.map(b => `${b.yontem}:${b.alanYolu}`)));
      console.info('RAPOR istemciGonderilmeyenAlanlar', JSON.stringify(eksik));
    }
    expect(Object.keys(eksik).length).toBeGreaterThan(0);
  });
});

// ── Örnek kapsaması çiti (K3) ────────────────────────────────────────────────────────────────────────────────────────────────
describe('örnek kapsaması — kaynakta nesne anahtarı olarak yazılan her ad en az bir örnekte üretilmiş', () => {
  it('istemci üreticileri (`mikroEvrak.ts`): her üreticinin gövde aralığındaki anahtarlar kendi örneklerinde bulunur', () => {
    const satirlar = kaynakSatirlari('services/mikroEvrak.ts');
    const eksikler: Record<string, string[]> = {};
    for (const u of ISTEMCI_URETICILERI) {
      const govde = islevGovdesi(satirlar, u.uretici);
      expect(govde, `${u.uretici}: kaynak aralığı bulunamadı`).not.toBeNull();
      const ornekler = Object.values(ISTEMCI_KAYDI).filter(k => k.uretici === u.uretici).map(k => JSON.parse(k.govde) as unknown);
      expect(ornekler.length, `${u.uretici}: örnek yok`).toBeGreaterThan(0);
      const eksik = kapsamaEksikleri(govde ?? '', yaprakAdlari(ornekler), ISTEMCI_MUAF[u.uretici] ?? []);
      if (eksik.length > 0) eksikler[u.uretici] = eksik;
    }
    expect(eksikler, 'örnekte üretilmeyen anahtarlar').toEqual({});
  });

  it('sunucu kurucuları: her kurucunun gövde aralığındaki anahtarlar kendi yönteminin sunucu örneklerinde bulunur', () => {
    const eksikler: Record<string, string[]> = {};
    for (const k of SUNUCU_KURUCULARI) {
      const govde = islevGovdesi(kaynakSatirlari(k.dosya), k.islev);
      expect(govde, `${k.islev}: kaynak aralığı bulunamadı`).not.toBeNull();
      const ornekler = gonderimler.filter(g => g.kaynak === 'sunucu' && g.yontem === k.yontem).map(g => g.govde);
      expect(ornekler.length, `${k.islev}: örnek yok`).toBeGreaterThan(0);
      const eksik = kapsamaEksikleri(govde ?? '', yaprakAdlari(ornekler), SUNUCU_MUAF[k.islev] ?? []);
      if (eksik.length > 0) eksikler[k.islev] = eksik;
    }
    expect(eksikler, 'örnekte üretilmeyen anahtarlar').toEqual({});
  });

  it('muaf listeleri kısa ve gerekçeli; her muaf ad kaynakta gerçekten anahtar olarak geçer ve gövdede hiç üretilmez (bayat muaf yok)', () => {
    // Anahtarlar sözdizimi ağacından okunur: gövdeye ait olmayan nesneler (sonuç sarması, eşleme tablosu, geçici denetim nesnesi) de
    // görünür ve gerekçesiyle muaf yazılır. Sınır işlev başınadır: bir işlevde çok sayıda muaf, çitin o işlevde iş görmediğini gösterir.
    for (const [ad, liste] of [...Object.entries(ISTEMCI_MUAF), ...Object.entries(SUNUCU_MUAF)]) {
      expect(liste.length, `${ad}: muaf sayısı`).toBeLessThanOrEqual(8);
      expect(new Set(liste.map(m => m.ad)).size, `${ad}: yinelenen muaf`).toBe(liste.length);
    }
    const satirlar = kaynakSatirlari('services/mikroEvrak.ts');
    for (const [uretici, liste] of Object.entries(ISTEMCI_MUAF)) {
      const anahtarlar = nesneAnahtarlari(islevGovdesi(satirlar, uretici) ?? '');
      const uretilen = yaprakAdlari(Object.values(ISTEMCI_KAYDI).filter(k => k.uretici === uretici).map(k => JSON.parse(k.govde) as unknown));
      for (const m of liste) {
        expect(m.gerekce.trim(), `${uretici}.${m.ad}`).not.toBe('');
        expect(anahtarlar.has(m.ad), `${uretici}.${m.ad}: kaynakta anahtar değil`).toBe(true);
        expect(uretilen.has(m.ad), `${uretici}.${m.ad}: gövdede üretiliyor, muaf gereksiz`).toBe(false);
      }
    }
    expect(Object.keys(SUNUCU_MUAF).filter(k => !SUNUCU_KURUCULARI.some(s => s.islev === k))).toEqual([]);
    for (const [islev, liste] of Object.entries(SUNUCU_MUAF)) {
      const k = SUNUCU_KURUCULARI.find(x => x.islev === islev);
      if (!k) continue;
      const anahtarlar = nesneAnahtarlari(islevGovdesi(kaynakSatirlari(k.dosya), islev) ?? '');
      const uretilen = yaprakAdlari(gonderimler.filter(g => g.kaynak === 'sunucu' && g.yontem === k.yontem).map(g => g.govde));
      for (const m of liste) {
        expect(m.gerekce.trim(), `${islev}.${m.ad}`).not.toBe('');
        expect(anahtarlar.has(m.ad), `${islev}.${m.ad}: kaynakta anahtar değil`).toBe(true);
        expect(uretilen.has(m.ad), `${islev}.${m.ad}: gövdede üretiliyor, muaf gereksiz`).toBe(false);
      }
    }
  });
});

// ── Dişi (saf işlevlere mutasyonlu girdi) ────────────────────────────────────────────────────────────────────────────────────
describe('dişi — kapsama çiti', () => {
  const KAYNAK = [
    'export function ornekPayload(a: { x: string; y?: number }) {',
    '  // yorumda_olan: 1',
    '  const ara = { gecici: 1 };',
    "  const metin = 'dizgede: var';",
    '  return {',
    '    evraklar: [{',
    '      satirlar: [{',
    '        alan_bir: a.x,',
    "        alan_iki: a.y ? { alan_uc: a.y } : {},",
    '        alan_dort: a.x === "q" ? 1 : 2,',
    '      }],',
    '    }],',
    '  };',
    '}',
    '',
    'export function baskaPayload() {',
    '  return { baska_alan: 1 };',
    '}',
  ];

  it('işlev aralığı yalnız ilgili işlevin gövdesidir; imzadaki tür anahtarları sayılmaz; üçlü işleç ve dizge içi `ad:` anahtar sayılmaz', () => {
    const govde = islevGovdesi(KAYNAK, 'ornekPayload');
    expect(govde).not.toBeNull();
    expect([...nesneAnahtarlari(govde ?? '')].sort()).toEqual(['alan_bir', 'alan_dort', 'alan_iki', 'alan_uc', 'evraklar', 'gecici', 'satirlar']);
    expect(islevGovdesi(KAYNAK, 'baskaPayload')).toContain('baska_alan');
    expect(islevGovdesi(KAYNAK, 'yokPayload')).toBeNull();
  });

  it('örneklerde üretilmeyen anahtar → listede; muaf olan listelenmez; tam örnek → boş', () => {
    const govde = islevGovdesi(KAYNAK, 'ornekPayload') ?? '';
    const tam = new Set(['evraklar', 'satirlar', 'alan_bir', 'alan_iki', 'alan_uc', 'alan_dort', 'gecici']);
    expect(kapsamaEksikleri(govde, tam, [])).toEqual([]);
    const eksikli = new Set([...tam].filter(a => a !== 'alan_uc'));
    expect(kapsamaEksikleri(govde, eksikli, [])).toEqual(['alan_uc']);
    expect(kapsamaEksikleri(govde, eksikli, [{ ad: 'alan_uc', gerekce: 'deneme' }])).toEqual([]);
  });

  it('kaynağa eklenen yeni anahtar yakalanır (mutasyon)', () => {
    const mutant = [...KAYNAK];
    mutant.splice(8, 0, '        uydurma_alan: 5,');
    const govde = islevGovdesi(mutant, 'ornekPayload') ?? '';
    const tam = new Set(['evraklar', 'satirlar', 'alan_bir', 'alan_iki', 'alan_uc', 'alan_dort', 'gecici']);
    expect(kapsamaEksikleri(govde, tam, [])).toEqual(['uydurma_alan']);
  });

  it('tırnaklı, kısa yazımlı ve yöntem biçimli anahtarlar da sayılır; hesaplanan anahtar yer tutucuyla listelenir', () => {
    const govde = [
      "  const cha_kod = 'x';",
      "  return { 'tirnakli_alan': 1, cha_kod, yontemli() { return 1; }, ...(kosul ? { 'kosullu_tirnakli': 2 } : {}), [dinamik + '_alan']: 3 };",
    ].join('\n');
    expect([...nesneAnahtarlari(govde)].sort()).toEqual([HESAPLANAN_ANAHTAR, 'cha_kod', 'kosullu_tirnakli', 'tirnakli_alan', 'yontemli'].sort());
    // Hesaplanan anahtar hiçbir örnekte üretilemez: çitte hep görünür (gerekçeli muaf dışında).
    expect(kapsamaEksikleri(govde, new Set(['tirnakli_alan', 'cha_kod', 'yontemli', 'kosullu_tirnakli']), [])).toEqual([HESAPLANAN_ANAHTAR]);
  });

  it('tür açıklaması, imza değişkeni, üçlü işleç ve dizge içi metin anahtar DEĞİLDİR', () => {
    const govde = [
      "  const f = (a: string, b: number): { c: number } => ({ gercek: a.length + b });",
      "  const metin = 'sahte_anahtar: 1';",
      "  const x = kosul ? bir : iki;",
      "  return { sonuc: f('a', 1), not: `ic_anahtar: ${x}` };",
    ].join('\n');
    expect([...nesneAnahtarlari(govde)].sort()).toEqual(['gercek', 'not', 'sonuc']);
  });

  it('yaprak adları: yolun son parçası; dizi işareti atılır', () => {
    expect([...yaprakAdlari([{ evraklar: [{ satirlar: [{ a: 1, l: [{ x: 'y' }] }] }] }])].sort()).toEqual(['a', 'evraklar', 'l', 'satirlar', 'x']);
  });
});
