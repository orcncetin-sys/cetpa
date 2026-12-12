// @vitest-environment node
/**
 * mikroRoutes.govdeAnahtarlari.test.ts — `POST /api/mikro/evrak/kaydet`: gövdenin ÜST düzeyinde ayrılmış alan adı → 400.
 *
 * Rota düzeneği (`duzenekKur`; `mikroPost` sahte). Reddedilen gövde Mikro'ya gitmez, `syncLog` yazmaz; ileti listedeki kurallı adı
 * yazar (isteğin yazımı iletiye girmez). İç içe düzeydeki aynı ad bu işin kapsamında değildir: reddedilmez.
 * Ölçüm defteri iddiası gerçek zincirde: `govdeAnahtarKapisi.zincir.test.ts`.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { duzenekKur, type Duzenek } from './mikroRoutes.testDuzenegi';
import { mikroPost } from '../mikroClient.js';
import { MIKRO_YAZIM_SECENEGI } from '../mikro/yazimSecenegi.js';

vi.mock('node-cron', () => ({ default: { schedule: vi.fn() } }));
vi.mock('../pgShim.js', () => ({ pgServerTimestamp: () => 'TS', resolveSentinels: (v: unknown) => v }));
vi.mock('../mikroMirror.js', () => ({
  CHA_COLS: {}, STH_COLS: {}, FIS_COLS: {}, SIP_COLS: {},
  mirrorMikroCariler: vi.fn(async () => {}), mirrorMikroInsert: vi.fn(async () => {}), mirrorMikroStoklar: vi.fn(async () => {}),
}));
vi.mock('../mikroClient.js', async (orig) => {
  const gercek = await orig<typeof import('../mikroClient.js')>();
  return {
    ...gercek,
    getMikroCreds: vi.fn(async () => ({ firmaKodu: 'F' })),
    mikroPost: vi.fn(),
    mikroVergiOranlari: vi.fn(async () => new Map<number, number>()),
    vergiOraniCoz: vi.fn(() => null),
  };
});

const URL_EVRAK = '/api/mikro/evrak/kaydet';
const AYRILMIS = ['Alias', 'ApiKey', 'CalismaYili', 'FirmaKodu', 'FirmaNo', 'KullaniciKodu', 'Sifre', 'SubeNo', 'Mikro'];

let d: Duzenek;
beforeEach(() => {
  d = duzenekKur();
  vi.mocked(mikroPost).mockReset();
  vi.mocked(mikroPost).mockImplementation((async () => ({
    ok: true, status: 200, data: { result: [{ IsError: false, Data: { evrakNo: 'Z-1' } }] },
  })) as unknown as typeof mikroPost);
});

/** Ham gövde metni → istek gövdesi (`__proto__` gibi anahtarlar yalnız JSON ayrıştırmasıyla kendi özellik olur). */
const govdeMetinden = (metin: string): unknown => JSON.parse(metin);

async function reddedilmeli(payload: unknown, beklenenIleti: string, ad: string): Promise<void> {
  const r = await d.cagir('POST', URL_EVRAK, { method: 'ZiyaretKaydetV2', payload, entityType: 'leadVisit', entityId: 'v1' });
  expect(r.kod, ad).toBe(400);
  expect(r.govde, ad).toEqual({ success: false, error: beklenenIleti });
  expect(mikroPost, ad).not.toHaveBeenCalled();
  expect(d.syncLog, ad).not.toHaveBeenCalled();
}

describe('gövdede ayrılmış alan adı → 400, Mikro\'ya istek yok', () => {
  it.each(AYRILMIS)('tam yazım: %s', async (ad) => {
    await reddedilmeli({ [ad]: 'x', ziyaretler: [] }, `payload şu alanı içeremez: ${ad}`, ad);
  });

  it('ayrılmış ad katlanarak karşılaştırılır (büyük/küçük harf, Türkçe İ/ı, uyumluluk biçimi, boşluk, görünmez karakter)', async () => {
    const yazimlar: Array<[string, string]> = [
      ['firmakodu', 'FirmaKodu'],
      ['FIRMAKODU', 'FirmaKodu'],
      ['FİRMAKODU', 'FirmaKodu'],
      ['Fİrmakodu', 'FirmaKodu'],
      ['fırmakodu', 'FirmaKodu'],
      ['Sıfre', 'Sifre'],
      ['SIFRE', 'Sifre'],
      ['\uFF26irmaKodu', 'FirmaKodu'],            // tam genişlikli \uFF26
      ['Firma\u212Aodu', 'FirmaKodu'],            // Kelvin işareti
      ['FirmaKodu ', 'FirmaKodu'],                // sonda boşluk
      [' FirmaKodu', 'FirmaKodu'],
      ['Firma\u200BKodu', 'FirmaKodu'],           // sıfır genişlikli boşluk
      ['\uFEFFFirmaKodu', 'FirmaKodu'],           // BOM
      ['Fi\u0307rmaKodu', 'FirmaKodu'],           // i + birleşik nokta
      ['apikey', 'ApiKey'],
      ['calismayili', 'CalismaYili'],
      ['MIKRO', 'Mikro'],
      ['mikro', 'Mikro'],
      ['mikro ', 'Mikro'],
    ];
    for (const [yazim, kurali] of yazimlar) {
      const ad = JSON.stringify(yazim);
      await reddedilmeli({ [yazim]: 1 }, `payload şu alanı içeremez: ${kurali}`, ad);
    }
  });

  it('ileti listedeki kurallı adı yazar; isteğin yazımı iletiye girmez', async () => {
    const r = await d.cagir('POST', URL_EVRAK, { method: 'ZiyaretKaydetV2', payload: { 'FİRMAKODU': 1 } });
    const ileti = String((r.govde as { error?: unknown }).error);
    expect(ileti).toContain('FirmaKodu');
    expect(ileti).not.toContain('FİRMAKODU');
    const uzun = await d.cagir('POST', URL_EVRAK, { method: 'ZiyaretKaydetV2', payload: { [`${'x'.repeat(5000)}`]: 1, ['\u200B'.repeat(10) + 'Sifre']: 2 } });
    expect(String((uzun.govde as { error?: unknown }).error)).toBe('payload şu alanı içeremez: Sifre');
  });

  it('`__proto__` (JSON metninden ayrıştırılmış, kendi özellik) → 400', async () => {
    await reddedilmeli(govdeMetinden('{"__proto__":{"a":1},"ziyaretler":[]}'), 'payload şu alanı içeremez: __proto__', '__proto__');
  });

  it('ayrılmış ad başka alanlarla birlikte de reddedilir (temiz alanlar kurtarmaz)', async () => {
    await reddedilmeli({ ziyaretler: [{ a: 1 }], 'sifre': 'x' }, 'payload şu alanı içeremez: Sifre', 'karışık');
  });
});

describe('dizi gövde → 400 «payload nesne olmalı.»; null / ilkel için mevcut ileti aynen', () => {
  it('DekontKaydetV2: ayrılmış ad denetimi yönteme özgü gövde denetiminden ÖNCE koşar (ileti ayrılmış adı söyler)', async () => {
    // Gövde yönteme özgü denetimden de geçemez (`evraklar` dizi değil); iki denetimden hangisinin önce koştuğu iletiyle ölçülür.
    const r = await d.cagir('POST', URL_EVRAK, { method: 'DekontKaydetV2', payload: { FirmaNo: 1, evraklar: 'dizi-degil' } });
    expect(r.kod).toBe(400);
    expect(r.govde).toEqual({ success: false, error: 'payload şu alanı içeremez: FirmaNo' });
    expect(mikroPost).not.toHaveBeenCalled();
  });

  it('dizi (her yöntemde, DekontKaydetV2 dâhil): ileti `payload nesne olmalı.`', async () => {
    for (const method of ['ZiyaretKaydetV2', 'DekontKaydetV2']) {
      for (const payload of [[], [{ a: 1 }], [{ FirmaKodu: 'x' }]]) {
        const r = await d.cagir('POST', URL_EVRAK, { method, payload });
        expect(r.kod, `${method} ${JSON.stringify(payload)}`).toBe(400);
        expect(r.govde).toEqual({ success: false, error: 'payload nesne olmalı.' });
      }
    }
    expect(mikroPost).not.toHaveBeenCalled();
    expect(d.syncLog).not.toHaveBeenCalled();
  });

  it('null / ilkel / eksik payload: mevcut `payload zorunlu.`', async () => {
    for (const payload of [null, undefined, 0, '', 'metin', 5, true]) {
      const r = await d.cagir('POST', URL_EVRAK, { method: 'ZiyaretKaydetV2', payload });
      expect(r.kod, String(payload)).toBe(400);
      expect(r.govde).toEqual({ success: false, error: 'payload zorunlu.' });
    }
    expect(mikroPost).not.toHaveBeenCalled();
  });
});

describe('geçerli gövde değişmeden iletilir', () => {
  it('iç içe düzeyde aynı ad REDDEDİLMEZ (kapsam dışı): Mikro\'ya iletilir', async () => {
    const payload = { evraklar: [{ FirmaNo: 1, satirlar: [{ SubeNo: 0, ApiKey: 'k' }] }] };
    const r = await d.cagir('POST', URL_EVRAK, { method: 'ZiyaretKaydetV2', payload });
    expect(r.kod).toBe(200);
    expect(mikroPost).toHaveBeenCalledTimes(1);
  });

  it('geçerli gövde: `mikroPost` ikinci bağımsız değişkeni isteğin `payload` nesnesiyle AYNI başvuru; öteki bağımsız değişkenler aynı', async () => {
    const payload = { ziyaretler: [{ a: 1, ad: 'ş' }], Satirlar: [] };
    const r = await d.cagir('POST', URL_EVRAK, { method: 'ZiyaretKaydetV2', payload, entityType: 'leadVisit', entityId: 'v1' });
    expect(r.kod).toBe(200);
    expect(r.govde).toEqual({ success: true, error: null, data: { evrakNo: 'Z-1' } });
    expect(mikroPost).toHaveBeenCalledTimes(1);
    const cagri = vi.mocked(mikroPost).mock.calls[0];
    expect(cagri[0]).toBe('ZiyaretKaydetV2');
    expect(cagri[1]).toBe(payload);
    expect(cagri[2]).toBe(true);
    expect(cagri[3]).toBe(MIKRO_YAZIM_SECENEGI);
    expect(d.syncLog).toHaveBeenCalledWith('ZiyaretKaydetV2', 'leadVisit', 'v1', true, null, null, expect.any(Number), expect.anything());
  });

  it('boş nesne gövde geçer', async () => {
    const r = await d.cagir('POST', URL_EVRAK, { method: 'ZiyaretKaydetV2', payload: {} });
    expect(r.kod).toBe(200);
    expect(mikroPost).toHaveBeenCalledWith('ZiyaretKaydetV2', {}, true, MIKRO_YAZIM_SECENEGI);
  });
});
