/**
 * sozlesme.yazan.test.ts — YAZAN Mikro yöntemlerinin ALAN SÖZLEŞMESİ testi (YY-2.2b, şartname K2 / K4 / K5 / §5; 13.12.2026). Ağa çıkmaz.
 * Gövdeler `altin/kayit/yazanlar.json`dan okunur: kaydı `altin/yazan.sunucu.altin.test.ts` rota üzerinden yakalar ve bayt bayt doğrular
 * (bu dosyada ikinci bir yakalama yapılmaz; `sozlesme.test.ts`in ortamı ve sahtesi DEĞİŞMEZ). Saf işlevler ve defter:
 * `sozlesme.yazan.testDuzenegi.ts`. Tablo: `yontemler.ts`. Özet: `belge/mikroBelgeOzeti.json`.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { BelgeOzeti, YontemOzeti } from './belge/ozetUret.js';
import { YONTEM_TABLOSU, type YontemKaydi } from './yontemler.js';
import { MIKRO_YAZIM_SECENEGI } from './yazimSecenegi.js';
import type { DefterSatiri } from './sozlesme.testDuzenegi.js';
import {
  YAZAN_SAPMALARI, gonderilmeyenAlanlar, kayitFarki, senaryoTuru, sertHatalar, sonluOlmayanSayilar, undefinedYollari,
  yazanDefterFarki, yazanDefterHatalari, yazanSapmalari, type YazanGovdesi,
} from './sozlesme.yazan.testDuzenegi.js';

const dosya = (g: string): string => readFileSync(fileURLToPath(new URL(g, import.meta.url)), 'utf-8');
const OZET: BelgeOzeti = JSON.parse(dosya('./belge/mikroBelgeOzeti.json'));

// ── Sentetik belge: dişi testleri gerçek belgeye bağlı olmasın ───────────────────────────────────────────────────────────────
const DENEME: YontemOzeti = {
  ad: 'DenemeV2', http: 'post', zarfBelirsiz: false, baglam: [], dis: {},
  ici: { a: 'string', Ab: 'string', n: 'integer', f: 'number', b: 'integer', o: 'object', 'o.k': 'string', l: 'array', 'l[]': 'object', 'l[].x': 'string' },
};
const SENTETIK: BelgeOzeti = { kaynakSha256: '', yontemSayisi: 1, ozetSha256: '', yontemler: [DENEME] };
const KAYIT: YontemKaydi = { tur: 'yazan', zarf: 'icinde', zarfKaynagi: 'belge', belge: 'var' };
const TABLO: ReadonlyMap<string, YontemKaydi> = new Map([['DenemeV2', KAYIT]]);
const hesapla = (...govdeler: unknown[]) =>
  yazanSapmalari(TABLO, SENTETIK, new Map([['DenemeV2', govdeler.map((govde, i) => ({ etiket: `ornek-${i}`, govde }))]]));
const kimlikler = (...govdeler: unknown[]): string[] => hesapla(...govdeler).sapmalar.map(s => s.id).sort();

describe('dişi — karşılaştırıcı (saf işlevlere mutasyonlu girdi)', () => {
  it('doğru gövde sapma üretmez', () => {
    expect(kimlikler({ a: 'x', n: 3, f: 2, b: 0, o: { k: 'y' }, l: [{ x: 'z' }] })).toEqual([]);
  });

  it('belgede olmayan alan → alan', () => {
    expect(kimlikler({ a: 'x', uydurma: 1 })).toEqual(['DenemeV2:alan:uydurma']);
  });

  it('yalnız büyük / küçük harf farkı → alan-buyuk-kucuk; sonda boşluk farklı alandır (kırpma yok)', () => {
    expect(kimlikler({ ab: 'x' })).toEqual(['DenemeV2:alan-buyuk-kucuk:ab']);
    expect(kimlikler({ 'a ': 'x' })).toEqual(['DenemeV2:alan:a ']);
  });

  it('türü metne çevrilmiş alan → tur; metin yerine sayı da tur', () => {
    expect(kimlikler({ n: '5' })).toEqual(['DenemeV2:tur:n']);
    expect(kimlikler({ a: 5 })).toEqual(['DenemeV2:tur:a']);
  });

  it('nesne ↔ dizi farkı → tur (alt yollar belgeyle uyuşuyorsa tek satır)', () => {
    expect(kimlikler({ o: [] })).toEqual(['DenemeV2:tur:o']);
    expect(kimlikler({ l: {} })).toEqual(['DenemeV2:tur:l']);
  });

  it('mantıksal değer her türle ayrışır → tur', () => {
    expect(kimlikler({ n: true })).toEqual(['DenemeV2:tur:n']);
    expect(kimlikler({ a: false })).toEqual(['DenemeV2:tur:a']);
  });

  it('null → yalnız null; yol belgede yoksa yalnız alan', () => {
    expect(kimlikler({ a: null })).toEqual(['DenemeV2:null:a']);
    expect(kimlikler({ yok: null })).toEqual(['DenemeV2:alan:yok']);
  });

  it('{a:null} + {a:"x"} → yalnız null; {a:null} + {a:5} → null ve tur (dolu değerin türü ayrıca denetlenir)', () => {
    expect(kimlikler({ a: null }, { a: 'x' })).toEqual(['DenemeV2:null:a']);
    expect(kimlikler({ a: null }, { a: 5 })).toEqual(['DenemeV2:null:a', 'DenemeV2:tur:a']);
  });

  it('dizi öğesi null ya da undefined → null', () => {
    expect(kimlikler({ l: [null] })).toEqual(['DenemeV2:null:l[]']);
    expect(kimlikler({ l: [undefined] })).toEqual(['DenemeV2:null:l[]']);
  });

  it('tam sayı ile ondalık tek aile: ondalık değer `integer` yola GİDER ve bilgi listesine düşer (kırmızı değil)', () => {
    const s = hesapla({ n: 2.5, f: 3 });
    expect(s.sapmalar).toEqual([]);
    expect(s.ondalikIntegerBilgisi.map(b => `${b.yontem}:${b.alanYolu}`)).toEqual(['DenemeV2:n']);
    expect(hesapla({ f: 2.5 }).ondalikIntegerBilgisi).toEqual([]);
  });

  it('metin değer `integer` yola gider → tur (ondalık muafiyeti metne uzanmaz)', () => {
    expect(kimlikler({ n: 'a' })).toEqual(['DenemeV2:tur:n']);
  });

  it('kökte `Mikro` ya da bağlam adı → sert hata; iç içe aynı ad kök değildir', () => {
    expect(hesapla({ Mikro: {} }).sertHatalar).toHaveLength(1);
    expect(hesapla({ ApiKey: 'x' }).sertHatalar).toHaveLength(1);
    expect(hesapla({ FirmaKodu: 'x', Sifre: 'y' }).sertHatalar).toHaveLength(2);
    expect(hesapla({ o: { Mikro: 1 } }).sertHatalar).toEqual([]);
    // Sert hata alan sapması olarak da yazılır ama defter bunu KABUL ETMEZ (aşağıda `yazanDefterHatalari`).
    expect(kimlikler({ Mikro: {} })).toContain('DenemeV2:alan:Mikro');
  });

  it('sonlu olmayan sayı → sert hata (NaN, Infinity, iç içe)', () => {
    expect(sonluOlmayanSayilar({ a: NaN, o: { k: Infinity }, l: [{ x: 1 }, -Infinity] })).toEqual(['a', 'o.k', 'l[]']);
    expect(sertHatalar('DenemeV2', [{ etiket: 'e', govde: { n: NaN } }])).toHaveLength(1);
    expect(sonluOlmayanSayilar({ n: 1, f: 2.5 })).toEqual([]);
  });

  it('`undefined` değerli alanlar yolla listelenir (JSON bunları sessizce düşürür)', () => {
    expect(undefinedYollari({ a: undefined, o: { k: undefined, z: 1 }, l: [{ x: undefined }] })).toEqual(['a', 'o.k', 'l[].x']);
    expect(undefinedYollari({ a: null, b: 0 })).toEqual([]);
  });

  it('belgesiz ve okuyan yöntemde alan karşılaştırması atlanır; sert hata denetimi yine koşar', () => {
    const belgesiz = new Map<string, YontemKaydi>([['DenemeV2', { tur: 'yazan', zarf: 'icinde', zarfKaynagi: 'kod', belge: 'yok', kanit: { tur: 'dogrulanmadi', kaynak: 'x' } }]]);
    const okuyan = new Map<string, YontemKaydi>([['DenemeV2', { ...KAYIT, tur: 'okuyan' }]]);
    const girdi = new Map<string, readonly YazanGovdesi[]>([['DenemeV2', [{ etiket: 'e', govde: { uydurma: 1, Mikro: {} } }]]]);
    for (const tablo of [belgesiz, okuyan]) {
      const s = yazanSapmalari(tablo, SENTETIK, girdi);
      expect(s.sapmalar).toEqual([]);
      expect(s.sertHatalar).toHaveLength(1);
    }
  });

  it('gonderilmeyenAlanlar: belgede olup hiçbir örnekte olmayan yollar (yalnız rapor)', () => {
    const g = gonderilmeyenAlanlar(KAYIT, DENEME, [{ etiket: 'e', govde: { a: 'x', n: 1, o: { k: 'y' } } }]);
    expect(g).toEqual(['Ab', 'f', 'b', 'l', 'l[]', 'l[].x']);
  });
});

describe('dişi — defter', () => {
  const d = (id: string): DefterSatiri => ({ id, not: 'belgede yok; karar bekliyor', sahip: 'Orçun', karar: 'bekliyor' });

  it('satır eksik → eksik; fazla → bayat; aynı satır iki kez → yinelenen', () => {
    const hesap = [{ id: 'A:alan:x' }, { id: 'A:alan:y' }];
    expect(yazanDefterFarki(hesap, [d('A:alan:x')])).toEqual({ eksik: ['A:alan:y'], bayat: [], yinelenen: [] });
    expect(yazanDefterFarki(hesap, [d('A:alan:x'), d('A:alan:y'), d('A:alan:z')])).toEqual({ eksik: [], bayat: ['A:alan:z'], yinelenen: [] });
    expect(yazanDefterFarki(hesap, [d('A:alan:x'), d('A:alan:y'), d('A:alan:x')]).yinelenen).toEqual(['A:alan:x']);
  });

  it('satır geçerliliği: kök `Mikro` ya da bağlam adı olan, boş notlu, bilinmeyen türlü, yöntemsiz satır reddedilir', () => {
    const yontemler = new Set(['A']);
    expect(yazanDefterHatalari([d('A:alan:x')], yontemler)).toEqual([]);
    expect(yazanDefterHatalari([d('A:alan:Mikro')], yontemler)).toHaveLength(1);
    expect(yazanDefterHatalari([d('A:alan:Mikro.X')], yontemler)).toHaveLength(1);
    expect(yazanDefterHatalari([d('A:alan:ApiKey')], yontemler)).toHaveLength(1);
    expect(yazanDefterHatalari([d('A:alan:CalismaYili[]')], yontemler)).toHaveLength(1);
    expect(yazanDefterHatalari([{ ...d('A:alan:x'), not: ' ' }], yontemler)).toEqual(['A:alan:x: not boş']);
    expect(yazanDefterHatalari([d('A:uydurma:x')], yontemler)).toEqual(['A:uydurma:x: bilinmeyen sapma türü']);
    expect(yazanDefterHatalari([d('B:alan:x')], yontemler)).toEqual(['B:alan:x: yöntem tabloda yok']);
    expect(yazanDefterHatalari([d('A:zarf')], yontemler).length).toBeGreaterThan(0);
  });
});

describe('dişi — kayıt karşılaştırıcısı', () => {
  const kayit = { a: 1, o: { k: 'x', z: 2 }, l: [{ p: 1, q: 2 }] };

  it('aynı gövde → fark yok', () => {
    expect(kayitFarki(kayit, JSON.parse(JSON.stringify(kayit)))).toEqual([]);
  });

  it('anahtar sırası değişmiş gövde → fark', () => {
    expect(kayitFarki(kayit, { o: { k: 'x', z: 2 }, a: 1, l: [{ p: 1, q: 2 }] })).toEqual(['anahtar sırası farklı']);
    expect(kayitFarki(kayit, { a: 1, o: { z: 2, k: 'x' }, l: [{ p: 1, q: 2 }] })).toEqual(['anahtar sırası farklı']);
  });

  it('`undefined` olmuş alan → fark; yeni eklenen alan → fark; değer değişimi → fark', () => {
    expect(kayitFarki(kayit, { ...kayit, a: undefined })).toEqual(["kayıtta olan 'a' üretilmedi"]);
    expect(kayitFarki(kayit, { ...kayit, yeni: 1 })).toEqual(["üretilen 'yeni' kayıtta yok"]);
    expect(kayitFarki(kayit, { ...kayit, a: 2 })).toEqual(['değerler farklı']);
  });
});

describe('dişi — senaryo adı', () => {
  it('`normal-*` ve `kusur-*` tanınır; kaynak öneki (`sunucu/`) atlanır; başka ad ya da büyük harf tanınmaz', () => {
    expect(senaryoTuru('normal-stok-tek')).toBe('normal');
    expect(senaryoTuru('sunucu/kusur-fatura-depo-verilmedi')).toBe('kusur');
    expect(senaryoTuru('stok-tek')).toBeNull();
    expect(senaryoTuru('normal-Stok')).toBeNull();
  });
});

// ── Gerçek kayıt ve defter ───────────────────────────────────────────────────────────────────────────────────────────────────
interface KayitCagri { yontem: string; govde: string; zarf: boolean; secenek: string | null }
const KAYIT_DOSYASI = JSON.parse(dosya('./altin/kayit/yazanlar.json')) as Record<string, { mikroPost: KayitCagri[] }>;
const cagrilar = Object.entries(KAYIT_DOSYASI).flatMap(([senaryo, v]) => v.mikroPost.map(c => ({ senaryo, ...c })));
const GOVDELER: ReadonlyMap<string, readonly YazanGovdesi[]> = (() => {
  const harita = new Map<string, YazanGovdesi[]>();
  for (const c of cagrilar) {
    const liste = harita.get(c.yontem) ?? [];
    liste.push({ etiket: c.senaryo, govde: JSON.parse(c.govde) });
    harita.set(c.yontem, liste);
  }
  return harita;
})();

describe('yazan gövdeler (kayıttan) — belge sözleşmesi ve defter', () => {
  const sonuc = yazanSapmalari(YONTEM_TABLOSU, OZET, GOVDELER);

  it('kayıt boş değil; her senaryo adı `normal-*` / `kusur-*`; her çağrı yazan bir yöntemin çağrısı', () => {
    expect(cagrilar.length).toBeGreaterThan(0);
    for (const ad of Object.keys(KAYIT_DOSYASI)) expect(senaryoTuru(ad), ad).not.toBeNull();
    for (const c of cagrilar) expect(YONTEM_TABLOSU.get(c.yontem)?.tur, `${c.senaryo} / ${c.yontem}`).toBe('yazan');
  });

  it('kayıt gövdeleri kanonik JSON; zarf bayrağı tablodaki zarfla, seçenek `MIKRO_YAZIM_SECENEGI` ile aynı (sunucu kayıtları)', () => {
    for (const c of cagrilar) {
      expect(kayitFarki(JSON.parse(c.govde), JSON.parse(c.govde)), c.senaryo).toEqual([]);
      expect(JSON.stringify(JSON.parse(c.govde)), c.senaryo).toBe(c.govde);
      if (!c.senaryo.startsWith('sunucu/')) continue;
      expect(c.zarf, `${c.senaryo} / ${c.yontem}`).toBe(YONTEM_TABLOSU.get(c.yontem)?.zarf === 'icinde');
      expect(c.secenek, c.senaryo).toBe(JSON.stringify(MIKRO_YAZIM_SECENEGI));
    }
  });

  it('gövdelerin kökünde `Mikro` ya da bağlam adı yoktur; sonlu olmayan sayı yoktur (deftere yazılamayan sert hata)', () => {
    expect(sonuc.sertHatalar).toEqual([]);
  });

  it('hesaplanan sapma kümesi = YAZAN_SAPMALARI (eksik, bayat ve yinelenen boş)', () => {
    expect(yazanDefterFarki(sonuc.sapmalar, YAZAN_SAPMALARI)).toEqual({ eksik: [], bayat: [], yinelenen: [] });
  });

  it('defter satırları geçerli: kimlik biçimi, boş olmayan not ve sahip, kök `Mikro` / bağlam adı değil, yöntem tabloda', () => {
    expect(yazanDefterHatalari(YAZAN_SAPMALARI, new Set(YONTEM_TABLOSU.keys()))).toEqual([]);
    for (const s of YAZAN_SAPMALARI) expect(YONTEM_TABLOSU.get(s.id.split(':')[0])?.tur, s.id).toBe('yazan');
  });

  it('ondalık değerin `integer` yola gitmesi sapma DEĞİL, bilgidir: aynı yolda defter satırı yoktur', () => {
    expect(sonuc.ondalikIntegerBilgisi.length).toBeGreaterThan(0);
    for (const b of sonuc.ondalikIntegerBilgisi) {
      expect(sonuc.sapmalar.filter(s => s.yontem === b.yontem && s.alanYolu === b.alanYolu), `${b.yontem}:${b.alanYolu}`).toEqual([]);
    }
  });

  it('defter, okuyanların defteriyle karışmaz: okuyan yöntem için satır yok; her satır `alan`, `alan-buyuk-kucuk`, `tur` ya da `null`', () => {
    for (const s of YAZAN_SAPMALARI) {
      const [yontem, tur] = s.id.split(':');
      expect(YONTEM_TABLOSU.get(yontem)?.tur, s.id).not.toBe('okuyan');
      expect(['alan', 'alan-buyuk-kucuk', 'tur', 'null'], s.id).toContain(tur);
    }
  });
});
