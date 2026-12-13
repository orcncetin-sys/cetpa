// @vitest-environment node
/**
 * yazan.rota.altin.test.ts — YY-2.2b ALTIN TEST (yazan, rota içi gövdeler): `EArsivIptalV2`, `GelenFaturalarKabulV2`, `GelenFaturalarRedV2` (şartname K5; 13.12.2026).
 *
 * Gövdeler rota işleyicisinde elle kurulur; gerçek `mikroRoutes.ts` işleyicisi + sahte app / sahte adminDb (`mikroRoutes.testDuzenegi`) ile sürülür.
 * `mikroPost` sahtesine gelen TAM çağrı (yöntem, gövdenin JSON METNİ, zarf, seçenek) `kayit/yazanlar-rota.json` ile METİN olarak karşılaştırılır.
 * Kabul ve ret zarf DIŞINDA gider, iptal içinde: zarf bayrağı kayıtta ve yöntem tablosunda aynıdır. Rota kapıları sahtedir; kapı iddiası yoktur.
 * Mikro'ya, Firebase'e, canlıya istek YOK.
 *
 * Kayıt değişimi yalnız adı konmuş bir kararla yapılır: `ALTIN_KAYIT_YAZ=1 npx vitest run src/server/mikro/altin/yazan.rota.altin.test.ts`.
 * vi.mock blokları BURADA kalmak zorunda (vitest hoisting) — tarif: `mikroMockTarifi`.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { duzenekKur, type Duzenek } from '../../routes/mikroRoutes.testDuzenegi';
import { mikroPost } from '../../mikroClient.js';
import { altinDogrula, altinKapat, cagriKaydi, diskSenaryolari, ortamiBirak, sabitOrtam } from './altin.testDuzenegi';
import { ROTA_SENARYOLARI, ZAMANA_BAGLI_ROTA_ALANLARI } from '../sozlesme.yazan.rota.testDuzenegi';
import { senaryoTuru, sonluOlmayanSayilar, undefinedYollari } from '../sozlesme.yazan.testDuzenegi';
import { YONTEM_TABLOSU } from '../yontemler.js';

vi.mock('node-cron', () => ({ default: { schedule: vi.fn() } }));
vi.mock('../../pgShim.js', () => ({ pgServerTimestamp: () => 'TS', resolveSentinels: (v: unknown) => v }));
vi.mock('../../mikroMirror.js', () => ({
  CHA_COLS: {}, STH_COLS: {}, FIS_COLS: {}, SIP_COLS: {},
  mirrorMikroCariler: vi.fn(async () => {}), mirrorMikroInsert: vi.fn(async () => {}), mirrorMikroStoklar: vi.fn(async () => {}),
}));
vi.mock('../../mikroClient.js', async (orig) => {
  const gercek = await orig<typeof import('../../mikroClient.js')>();
  return {
    ...gercek,
    getMikroCreds: vi.fn(async () => ({ firmaKodu: 'F' })),
    mikroPost: vi.fn(),
    mikroVergiOranlari: vi.fn(async () => new Map<number, number>()),
    vergiOraniCoz: vi.fn(() => null),
  };
});

const DOSYA = 'yazanlar-rota';
const ON_EK = 'rota/';

let d: Duzenek;
beforeEach(() => {
  sabitOrtam();
  d = duzenekKur();
  vi.mocked(mikroPost).mockReset();
  vi.mocked(mikroPost).mockImplementation((async () => ({ ok: true, status: 200, data: { result: [{ IsError: false, Data: {} }] } })) as unknown as typeof mikroPost);
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => { ortamiBirak(); vi.restoreAllMocks(); });

describe('rota içi gövdeler — TAM mikroPost çağrısı (zarf dâhil) kayıtla bayt bayt aynı', () => {
  for (const s of ROTA_SENARYOLARI) {
    it(s.ad, async () => {
      // Ön koşul: belge KENDİ kiracısına ait (rota GİB'e / Mikro'ya gitmeden önce sahipliği sorar).
      if (s.belge) d.snapAyarla(s.belge.koleksiyon, { [s.belge.id]: { companyId: 'A' } });

      const y = await d.cagir('POST', s.uc, s.govde);
      expect(y.kod, `${s.ad}: yanıt ${JSON.stringify(y.govde)}`).toBe(200);

      const kayit = cagriKaydi({ mikroPost: vi.mocked(mikroPost) }).mikroPost;
      expect(kayit.map(k => k.yontem), `${s.ad}: Mikro'ya giden yöntemler`).toEqual([s.yontem]);
      for (const cagri of vi.mocked(mikroPost).mock.calls) {
        expect(undefinedYollari(cagri[1]), `${s.ad}: undefined değerli alan`).toEqual([]);
        expect(sonluOlmayanSayilar(cagri[1]), `${s.ad}: sonlu olmayan sayı`).toEqual([]);
      }
      // Ön koşulun gerçekten koştuğu: onay alanları sahte adminDb'ye düştü.
      if (s.belge && s.yazilanAlanlar) {
        const yazim = d.koleksiyon(s.belge.koleksiyon).find(w => w.ref.id === s.belge?.id);
        expect(yazim?.data, `${s.ad}: ${s.belge.koleksiyon} yazımı`).toMatchObject({ ...s.yazilanAlanlar });
      }
      altinDogrula(DOSYA, `${ON_EK}${s.ad}`, { mikroPost: kayit });
    });
  }
});

describe('rota içi senaryolar — adlandırma, zarf ve kayıt bütünlüğü', () => {
  it('her senaryo adı `normal-*` ya da `kusur-*`; adlar tekil', () => {
    const adlar = ROTA_SENARYOLARI.map(s => s.ad);
    expect(new Set(adlar).size).toBe(adlar.length);
    for (const ad of adlar) expect(senaryoTuru(ad), ad).not.toBeNull();
  });

  it('kayıt dosyasındaki `rota/` senaryolarının hepsi bu dosyada sürülüyor (bayat senaryo yok)', () => {
    const beklenen = new Set(ROTA_SENARYOLARI.map(s => `${ON_EK}${s.ad}`));
    expect(diskSenaryolari(DOSYA).filter(a => !beklenen.has(a))).toEqual([]);
  });

  it('üç yöntem de en az bir senaryoda sürülüyor; e-arşiv iptalinde dört tarih × silme birleşimi var', () => {
    const surulen = new Set(ROTA_SENARYOLARI.map(s => s.yontem));
    expect([...surulen].sort()).toEqual(['EArsivIptalV2', 'GelenFaturalarKabulV2', 'GelenFaturalarRedV2']);
    expect(ROTA_SENARYOLARI.filter(s => s.ad.startsWith('normal-earsiv-iptal-')).map(s => s.ad).sort()).toEqual([
      'normal-earsiv-iptal-tarihli-silmeli', 'normal-earsiv-iptal-tarihli-silmesiz', 'normal-earsiv-iptal-tarihsiz-silmeli', 'normal-earsiv-iptal-tarihsiz-silmesiz',
    ]);
    expect(ROTA_SENARYOLARI.filter(s => s.ad.startsWith('normal-ret-')).map(s => s.ad).sort()).toEqual(['normal-ret-aciklamali', 'normal-ret-aciklamasiz']);
  });

  it('yöntem tablosundaki zarf: iptal İÇİNDE, kabul / ret DIŞINDA', () => {
    for (const s of ROTA_SENARYOLARI) expect(YONTEM_TABLOSU.get(s.yontem)?.zarf, s.ad).toBe(s.yontem === 'EArsivIptalV2' ? 'icinde' : 'disinda');
  });

  it('zamana bağlı alanlar adıyla listelenir (boş olamaz)', () => {
    expect(ZAMANA_BAGLI_ROTA_ALANLARI.length).toBeGreaterThan(0);
    for (const a of ZAMANA_BAGLI_ROTA_ALANLARI) expect(a.trim()).not.toBe('');
  });
});

altinKapat(DOSYA);
