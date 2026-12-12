// @vitest-environment node
/**
 * govdeAnahtarKapisi.test.ts — evrak gövdesinde ayrılmış alan adı denetimi: saf işlev + tek tanım çitleri + bayt testi.
 *
 *   (a) liste çiti: listenin bağlam kısmı `belge/ozetUret.ts` `BAGLAM_ADLARI` ile küme olarak EŞİT (üçüncü bağımsız kopya olmasın).
 *   (b) çalışma zamanı çiti: GERÇEK `mikroPost` + sahte `fetch` + alias / apiKey dolu kimlik bilgisi; giden gövdenin `Mikro` anahtarları
 *       eksi temiz gövdenin anahtarları = sekiz bağlam adı (EŞİTLİK; kaynak taraması yok).
 *   (c) bayt: temiz gövde değişmeden gider (anahtarlar = bağlam + gövdenin üst düzey anahtarları; değerler birebir).
 * Ağ YOK.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AYRILMIS_GOVDE_ANAHTARLARI, ayrilmisGovdeAnahtari } from './govdeAnahtarKapisi';
import { BAGLAM_ADLARI } from './belge/ozetUret';
import { MIKRO_YAZIM_SECENEGI } from './yazimSecenegi';

const kume = (d: readonly string[]): string[] => [...new Set(d)].sort();

describe('AYRILMIS_GOVDE_ANAHTARLARI: liste tam (sekiz bağlam alanı + Mikro + __proto__)', () => {
  it('liste tam', () => {
    expect(kume(AYRILMIS_GOVDE_ANAHTARLARI)).toEqual(kume([...BAGLAM_ADLARI, 'Mikro', '__proto__']));
    expect(new Set(AYRILMIS_GOVDE_ANAHTARLARI).size).toBe(AYRILMIS_GOVDE_ANAHTARLARI.length);
  });

  it('çit (a): listenin bağlam kısmı `BAGLAM_ADLARI` ile küme olarak eşit', () => {
    const baglam = AYRILMIS_GOVDE_ANAHTARLARI.filter(a => a !== 'Mikro' && a !== '__proto__');
    expect(kume(baglam)).toEqual(kume(BAGLAM_ADLARI));
  });
});

describe('ayrilmisGovdeAnahtari', () => {
  it('temiz / boş / iç içe düzey → null', () => {
    expect(ayrilmisGovdeAnahtari({})).toBeNull();
    expect(ayrilmisGovdeAnahtari({ evraklar: [{ FirmaNo: 1, satirlar: [{ SubeNo: 0 }] }], ziyaretler: [], Satirlar: [] })).toBeNull();
    expect(ayrilmisGovdeAnahtari({ firma: 1, kod: 2, anahtar: 3 })).toBeNull();
  });

  it('yalnız KENDİ anahtarlar: devralınan ad sayılmaz', () => {
    expect(ayrilmisGovdeAnahtari(Object.create({ FirmaKodu: 1 }) as Record<string, unknown>)).toBeNull();
  });

  it('her ayrılmış ad kurallı adıyla döner; ham yazım dönmez', () => {
    for (const ad of AYRILMIS_GOVDE_ANAHTARLARI) {
      const govde = JSON.parse(`{${JSON.stringify(ad)}:1}`) as Record<string, unknown>;
      expect(ayrilmisGovdeAnahtari(govde), ad).toBe(ad);
    }
  });

  it('ayrılmış ad katlanarak karşılaştırılır (büyük/küçük harf, Türkçe İ/ı, uyumluluk biçimi, boşluk, görünmez karakter)', () => {
    const vakalar: Array<[string, string]> = [
      ['firmakodu', 'FirmaKodu'], ['FIRMAKODU', 'FirmaKodu'], ['FİRMAKODU', 'FirmaKodu'], ['Fİrmakodu', 'FirmaKodu'], ['fırmakodu', 'FirmaKodu'],
      ['Sıfre', 'Sifre'], ['SIFRE', 'Sifre'],
      ['\uFF26irmaKodu', 'FirmaKodu'], ['Firma\u212Aodu', 'FirmaKodu'],
      ['FirmaKodu ', 'FirmaKodu'], ['\tFirmaKodu\n', 'FirmaKodu'],
      ['Firma\u200BKodu', 'FirmaKodu'], ['\uFEFFFirmaKodu', 'FirmaKodu'], ['\u200B FirmaKodu \u200B', 'FirmaKodu'],
      ['Fi\u0307rmaKodu', 'FirmaKodu'],
      ['MIKRO', 'Mikro'], ['  mikro', 'Mikro'],
    ];
    for (const [yazim, kurali] of vakalar) expect(ayrilmisGovdeAnahtari({ [yazim]: 1 }), JSON.stringify(yazim)).toBe(kurali);
  });

  it('benzer ama farklı ad reddedilmez', () => {
    for (const ad of ['FirmaKodu2', 'Firma Kodu', 'Firma_Kodu', 'MikroX', 'Sifre1', 'ApiKeys', 'proto', '__proto', 'FirmaNo.x']) {
      expect(ayrilmisGovdeAnahtari({ [ad]: 1 }), ad).toBeNull();
    }
  });
});

// ── Çalışma zamanı: gerçek mikroPost + sahte fetch (kalıp: `altin/tel.altin.test.ts`) ──────────────────────────────────────────
const TABAN = 'https://mikro.ornek.test:8094/Api/APIMethods';
let govdeler: string[] = [];

function ortamKur(): void {
  vi.resetModules();
  vi.stubEnv('MIKRO_API_URL', TABAN);
  vi.stubEnv('MIKRO_LOCAL', '0');
  vi.stubEnv('MIKRO_JUMP_SURUM', '17');
  vi.stubEnv('MIKRO_IDM_EMAIL', 'srv@example.test');
  vi.stubEnv('MIKRO_IDM_PASSWORD', 'sinama-idm');
  vi.stubEnv('MIKRO_API_KEY', 'sinama-anahtar');
  vi.stubEnv('MIKRO_ALIAS', 'takma');
  vi.stubEnv('MIKRO_FIRMA_KODU', '01');
  vi.stubEnv('MIKRO_CALISMA_YILI', '2026');
  vi.stubEnv('MIKRO_KULLANICI_KODU', 'SRV');
  vi.stubEnv('MIKRO_SIFRE', 'sinama-sifre');
  vi.stubEnv('MIKRO_FIRMA_NO', '1');
  vi.stubEnv('MIKRO_SUBE_NO', '0');
  govdeler = [];
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (url.includes('onlinekullanici')) return new Response(JSON.stringify({ access_token: 'sahte-belirtec', expires_in: 21600 }));
    if (typeof init?.body === 'string') govdeler.push(init.body);
    return new Response(JSON.stringify({ result: [{ StatusCode: 200, IsError: false, ErrorMessage: null, Data: {} }] }));
  });
}

describe('gerçek `mikroPost` + sahte `fetch`: giden gövde', () => {
  beforeEach(() => {
    ortamKur();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(console, 'log').mockImplementation(() => {});
  });
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.restoreAllMocks(); });

  // Temiz `ZiyaretKaydetV2` gövdesi (istemci üreticisinin şekli): üst düzey anahtarlar yalnız `ziyaretler` ve `Satirlar`.
  const TEMIZ = { ziyaretler: [{ ad: 'Şirket ğüşiöç', not: 'x', adet: 3 }], Satirlar: [] as unknown[] };

  it('çit (b) + bayt: `Mikro` anahtarları = sekiz bağlam adı + gövdenin üst düzey anahtarları; gövde değerleri birebir', async () => {
    const { mikroPost } = await import('../mikroClient');
    await mikroPost('ZiyaretKaydetV2', TEMIZ, true, MIKRO_YAZIM_SECENEGI);
    expect(govdeler).toHaveLength(1);
    const giden = JSON.parse(govdeler[0]) as { Mikro: Record<string, unknown> };
    expect(Object.keys(giden)).toEqual(['Mikro']);
    const mikroAnahtarlari = Object.keys(giden.Mikro);
    const temizAnahtarlar = Object.keys(TEMIZ);
    const baglam = mikroAnahtarlari.filter(a => !temizAnahtarlar.includes(a));
    // EŞİTLİK (⊆ değil): kodda eklenen ama listede olmayan ad da, listede olup kodda üretilmeyen ad da kırmızı verir.
    expect(kume(baglam)).toEqual(kume(AYRILMIS_GOVDE_ANAHTARLARI.filter(a => a !== 'Mikro' && a !== '__proto__')));
    expect(kume(mikroAnahtarlari)).toEqual(kume([...BAGLAM_ADLARI, ...temizAnahtarlar]));
    for (const k of temizAnahtarlar) expect(giden.Mikro[k], k).toEqual((TEMIZ as Record<string, unknown>)[k]);
  });
});
