/**
 * yazan.istemci.altin.test.ts — YY-2.2b ALTIN TEST (yazan, istemci bölümü): `mikroEvrak.ts` üreticilerinin çıktısı (şartname K5; 13.12.2026).
 *
 * Her üretici × senaryo için üreticinin ÇIKTISI (`JSON.stringify` METNİ, anahtar sırası dâhil) `kayit/yazanlar-istemci.json` ile METİN olarak
 * karşılaştırılır (düzenek: `altin.testDuzenegi.ts`). İstemci bu gövdeyi `evrak/kaydet` ucuna `{ method, payload }` olarak verir; sunucu olduğu gibi
 * iletir. Ağ, depo ve kuyruk çağrısı yapılmaz: yalnız saf üretici çağrılır. Mikro'ya, Firebase'e, canlıya istek YOK.
 * Fırlatan girdiler yalnız «fırlatır» diye sınanır (kayda gövde yazılmaz, ileti sabitlenmez).
 *
 * Kayıt değişimi yalnız adı konmuş bir kararla yapılır: `ALTIN_KAYIT_YAZ=1 npx vitest run src/server/mikro/altin/yazan.istemci.altin.test.ts`.
 * Ortam: jsdom (varsayılan); içe aktarım yan etkileri (`firebase`) `src/test/setup.ts` sahtesiyle karşılanır — `mikroEvrak.test.ts` ile aynı kalıp.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as mikroEvrak from '../../../services/mikroEvrak';
import { altinDogrula, altinKapat, diskSenaryolari, ortamiBirak, sabitOrtam } from './altin.testDuzenegi';
import {
  FIRLATAN_SENARYOLAR, ISTEMCI_SENARYOLARI, ISTEMCI_URETICILERI, ZAMANA_BAGLI_ISTEMCI_ALANLARI,
} from '../sozlesme.yazan.istemci.testDuzenegi';
import { senaryoTuru, sonluOlmayanSayilar, undefinedYollari } from '../sozlesme.yazan.testDuzenegi';

const DOSYA = 'yazanlar-istemci';
const ON_EK = 'istemci/';
const YONTEM = new Map(ISTEMCI_URETICILERI.map(u => [u.uretici, u.yontem]));

beforeEach(() => { sabitOrtam(); });
afterEach(() => { ortamiBirak(); });

describe('istemci üreticileri — çıktı kayıtla bayt bayt aynı', () => {
  for (const s of ISTEMCI_SENARYOLARI) {
    it(s.ad, () => {
      if (s.an !== undefined) vi.setSystemTime(new Date(s.an));
      const govde = s.uret();
      expect(undefinedYollari(govde), `${s.ad}: undefined değerli alan`).toEqual([...(s.beklenenUndefined ?? [])]);
      expect(sonluOlmayanSayilar(govde), `${s.ad}: sonlu olmayan sayı`).toEqual([]);
      const yontem = YONTEM.get(s.uretici);
      expect(yontem, `${s.ad}: üretici tabloda yok`).toBeDefined();
      altinDogrula(DOSYA, `${ON_EK}${s.ad}`, { uretici: s.uretici, yontem, govde: JSON.stringify(govde) });
    });
  }
});

describe('istemci üreticileri — fırlatan girdiler (gövde yazılmaz, ileti sabitlenmez)', () => {
  for (const s of FIRLATAN_SENARYOLAR) {
    it(s.ad, () => { expect(s.uret).toThrow(); });
  }
});

describe('istemci senaryoları — adlandırma, kapsam ve kayıt bütünlüğü', () => {
  it('her senaryo adı `normal-*` ya da `kusur-*`; adlar tekil; fırlatanlar `firlatir-*`', () => {
    const adlar = ISTEMCI_SENARYOLARI.map(s => s.ad);
    expect(new Set(adlar).size).toBe(adlar.length);
    for (const ad of adlar) expect(senaryoTuru(ad), ad).not.toBeNull();
    const firlatanlar = FIRLATAN_SENARYOLAR.map(s => s.ad);
    expect(new Set(firlatanlar).size).toBe(firlatanlar.length);
    for (const ad of firlatanlar) expect(ad.startsWith('firlatir-'), ad).toBe(true);
    expect(new Set([...adlar, ...firlatanlar]).size).toBe(adlar.length + firlatanlar.length);
  });

  it('kayıt dosyasındaki `istemci/` senaryolarının hepsi bu dosyada sürülüyor (bayat senaryo yok)', () => {
    const beklenen = new Set(ISTEMCI_SENARYOLARI.map(s => `${ON_EK}${s.ad}`));
    expect(diskSenaryolari(DOSYA).filter(a => !beklenen.has(a))).toEqual([]);
  });

  it('on altı üreticinin hepsi en az bir kayıtlı (fırlatmayan) senaryoda sürülüyor; senaryolar yalnız tablodaki üreticileri çağırır', () => {
    const surulen = new Set(ISTEMCI_SENARYOLARI.map(s => s.uretici));
    expect(ISTEMCI_URETICILERI.map(u => u.uretici).filter(u => !surulen.has(u))).toEqual([]);
    for (const s of [...ISTEMCI_SENARYOLARI, ...FIRLATAN_SENARYOLAR]) expect(YONTEM.has(s.uretici), s.ad).toBe(true);
  });

  it('fırlatan senaryolu her üretici gerçekten dışa aktarılan bir işlevdir', () => {
    for (const s of FIRLATAN_SENARYOLAR) expect(typeof (mikroEvrak as Record<string, unknown>)[s.uretici], s.ad).toBe('function');
  });

  it('zamana bağlı alanlar adıyla listelenir (boş olamaz)', () => {
    expect(ZAMANA_BAGLI_ISTEMCI_ALANLARI.length).toBeGreaterThan(0);
    for (const a of ZAMANA_BAGLI_ISTEMCI_ALANLARI) expect(a.trim()).not.toBe('');
  });
});

altinKapat(DOSYA);
