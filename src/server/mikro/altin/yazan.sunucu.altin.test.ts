// @vitest-environment node
/**
 * yazan.sunucu.altin.test.ts — YY-2.2b ALTIN TEST (yazan, sunucu bölümü): sekiz sunucu kurucusunun gövdesi ROTA üzerinden (şartname K5; 13.12.2026).
 *
 * Gerçek `mikroRoutes.ts` işleyicisi + sahte app / sahte adminDb (`mikroRoutes.testDuzenegi`); `mikroPost` sahtesine gelen TAM çağrı
 * (yöntem, gövdenin JSON METNİ, zarf, seçenek) `kayit/yazanlar.json` ile METİN olarak karşılaştırılır (düzenek: `altin.testDuzenegi.ts`).
 * Sarma ifadeleri (`{ stoklar: [...] }`, `{ evraklar: [...] }`) rota içinde olduğu için kayda kendiliğinden girer: kurucu doğrudan çağrılmaz.
 * Mikro'ya, Firebase'e, canlıya istek YOK. Rota kapıları sahtedir; kapı iddiası bu testte yoktur.
 *
 * Kayıt değişimi yalnız adı konmuş bir kararla yapılır: `ALTIN_KAYIT_YAZ=1 npx vitest run src/server/mikro/altin/yazan.sunucu.altin.test.ts`.
 * vi.mock blokları BURADA kalmak zorunda (vitest hoisting) — tarif: `mikroMockTarifi`. Tek fark: `MIKRO_JUMP_SURUM` her senaryoda ayarlanır.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { duzenekKur, pgliteDocs, type Duzenek, type PgliteDocs } from '../../routes/mikroRoutes.testDuzenegi';
import { mikroPost, mikroVergiOranlari } from '../../mikroClient.js';
import { altinDogrula, altinKapat, cagriKaydi, diskSenaryolari, ortamiBirak, sabitOrtam } from './altin.testDuzenegi';
import { SUNUCU_SENARYOLARI, VERGI_TABLOSU, ZAMANA_BAGLI_ALANLAR } from '../sozlesme.yazan.ornekler.testDuzenegi';
import { senaryoTuru, sonluOlmayanSayilar, undefinedYollari } from '../sozlesme.yazan.testDuzenegi';

const surum = vi.hoisted(() => ({ deger: 17 }));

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
    get MIKRO_JUMP_SURUM() { return surum.deger; },
  };
});

const DOSYA = 'yazanlar';
const ON_EK = 'sunucu/';

let d: Duzenek;
let pg: PgliteDocs;
beforeAll(async () => { pg = await pgliteDocs(); }, 60_000);
beforeEach(async () => {
  sabitOrtam();
  d = duzenekKur();
  await pg.temizle();
  d.pgAyarla(pg.sorgu);
  surum.deger = 17;
  vi.mocked(mikroPost).mockReset();
  vi.mocked(mikroPost).mockImplementation((async () => ({ ok: true, status: 200, data: { result: [{ IsError: false, Data: {} }] } })) as unknown as typeof mikroPost);
  vi.mocked(mikroVergiOranlari).mockImplementation((async () => new Map(VERGI_TABLOSU)) as typeof mikroVergiOranlari);
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => { ortamiBirak(); vi.restoreAllMocks(); });

describe('sunucu gövdeleri — rota üzerinden TAM mikroPost çağrısı kayıtla bayt bayt aynı', () => {
  for (const s of SUNUCU_SENARYOLARI) {
    it(s.ad, async () => {
      if (s.surum !== undefined) surum.deger = s.surum;
      // Fatura ucu gönderim işaretini gerçek `docs` tablosuna yazar: sipariş satırı var olmalı.
      const kimlik = (s.govde as { firebaseId?: unknown }).firebaseId;
      if (s.uc === '/api/mikro/fatura/kaydet' && typeof kimlik === 'string') await pg.belgeKoy('orders', kimlik, { companyId: 'A' });

      const y = await d.cagir('POST', s.uc, s.govde);
      expect(y.kod, `${s.ad}: yanıt ${JSON.stringify(y.govde)}`).toBe(200);

      const mikroPostKaydi = cagriKaydi({ mikroPost: vi.mocked(mikroPost) }).mikroPost;
      expect(mikroPostKaydi.map(k => k.yontem), `${s.ad}: Mikro'ya giden yöntemler`).toEqual([...s.yontemler]);
      // Ham çağrı argümanı: `undefined` alan JSON'da görünmez, sonlu olmayan sayı `null` olur; ikisi de yakalama anında aranır.
      for (const cagri of vi.mocked(mikroPost).mock.calls) {
        expect(undefinedYollari(cagri[1]), `${s.ad}: undefined değerli alan`).toEqual([]);
        expect(sonluOlmayanSayilar(cagri[1]), `${s.ad}: sonlu olmayan sayı`).toEqual([]);
      }
      altinDogrula(DOSYA, `${ON_EK}${s.ad}`, { mikroPost: mikroPostKaydi });
    });
  }
});

describe('sunucu senaryoları — adlandırma ve kayıt bütünlüğü', () => {
  it('her senaryo adı `normal-*` ya da `kusur-*`; adlar tekil', () => {
    const adlar = SUNUCU_SENARYOLARI.map(s => s.ad);
    expect(new Set(adlar).size).toBe(adlar.length);
    for (const ad of adlar) expect(senaryoTuru(ad), ad).not.toBeNull();
  });

  it('kayıt dosyasındaki `sunucu/` senaryolarının hepsi bu dosyada sürülüyor (bayat senaryo yok)', () => {
    const beklenen = new Set(SUNUCU_SENARYOLARI.map(s => `${ON_EK}${s.ad}`));
    const bayat = diskSenaryolari(DOSYA).filter(a => a.startsWith(ON_EK) && !beklenen.has(a));
    expect(bayat).toEqual([]);
  });

  it('sekiz sunucu yöntemi de en az bir senaryoda sürülüyor', () => {
    const sekiz = ['StokKaydetV2', 'CariKaydetV2', 'SiparisKaydetV2', 'FaturaKaydetV2', 'IrsaliyeKaydetV2', 'DekontKaydetV2', 'MuhasebeFisKaydetV2', 'TahsilatTediyeKaydetV2'];
    const surulen = new Set(SUNUCU_SENARYOLARI.flatMap(s => s.yontemler));
    expect(sekiz.filter(y => !surulen.has(y))).toEqual([]);
  });

  it('zamana bağlı alanlar adıyla listelenir (boş olamaz)', () => {
    expect(ZAMANA_BAGLI_ALANLAR.length).toBeGreaterThan(0);
    for (const a of ZAMANA_BAGLI_ALANLAR) expect(a.trim()).not.toBe('');
  });
});

altinKapat(DOSYA);
