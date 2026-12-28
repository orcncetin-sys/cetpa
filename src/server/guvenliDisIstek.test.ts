// @vitest-environment node
/**
 * guvenliDisIstek — dış istek göndericisi ve adres denetimi. Hiçbir test ağa çıkmaz: istek ve ad çözücü
 * enjekte edilir; varsayılan bağlama sınanırken `dns` / `http` / `https` taklit edilir.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import dns from 'node:dns';
import os from 'node:os';
import http from 'node:http';
import https from 'node:https';
import type { ClientRequest, IncomingMessage } from 'node:http';
import type { LookupFunction } from 'node:net';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import {
  DisIstekHatasi, genelAdresKati, guvenliIstek, ozelAdresMi,
  type DisIstekSecenegi, type DisIstekBagimliligi,
} from './guvenliDisIstek';

afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

describe('ozelAdresMi', () => {
  it.each([
    '0.0.0.1', '10.0.0.5', '100.64.0.1', '127.0.0.1', '169.254.1.1', '172.16.0.1', '172.31.255.255', '192.0.0.1',
    '192.0.2.1', '192.168.1.1', '198.18.0.1', '198.51.100.1', '203.0.113.1', '224.0.0.1', '240.0.0.1', '255.255.255.255',
    '::', '::1', '::127.0.0.1', '::8.8.8.8', '::ffff:10.0.0.1', '::ffff:8.8.8.8', '::ffff:0:10.0.0.1', '64:ff9b::1',
    '64:ff9b:1::1', '100::1', '2001::1', '2001:db8::1', '2002::1', 'fc00::1', 'fd00::1', 'fe80::1', 'fe80::1%lo0',
    'fec0::1', 'ff02::1',
  ])('özel adres: %s', (ip) => { expect(ozelAdresMi(ip)).toBe(true); });

  it.each([
    '8.8.8.8', '1.1.1.1', '93.184.216.34', '100.128.0.1', '172.32.0.1', '2606:4700::1111', '2001:4860:4860::8888',
  ])('genel adres: %s', (ip) => { expect(ozelAdresMi(ip)).toBe(false); });

  it.each(['', 'ornek.example', '10.0.0', '999.1.1.1', '[::1]', '8.8.8.8 '])('bilinmeyen biçim güvenli sayılmaz: %j', (m) => {
    expect(ozelAdresMi(m)).toBe(true);
  });
});

describe('genelAdresKati', () => {
  it.each([
    'localhost..', 'http://localhost../', 'http://sunucuadi/', 'http://sunucuadi./', 'http://a.localhost../',
    'http://a.internal../', 'http://a.local../', 'http://10.0.0.1/', 'http://10.0.0.1../', 'http://100.64.0.1/',
    'http://198.18.0.1/', 'http://224.0.0.1/', 'http://255.255.255.255/', 'http://[::127.0.0.1]/',
    'http://[2002:7f00:1::]/', 'http://[fec0::1]/', 'http://[::1]/', 'https://kullanici@ornek.example/',
    'https://kullanici:parola@ornek.example/', 'https://:parola@ornek.example/', 'http://ornek.example:22/',
    'http://ornek.example:25/', 'http://ornek.example:81/', 'http://ornek.example:1023/', 'http://ornek.example:0/',
    'ftp://ornek.example/', 'bozuk metin', '',
  ])('reddeder: %s', (adres) => { expect(genelAdresKati(adres)).toBe(false); });

  it.each([
    'https://ornek.example/kanca', 'http://ornek.example:8080/x', 'https://[2606:4700::1111]/', 'http://ornek.example./',
    'http://ornek.example:80/', 'https://ornek.example:80/', 'http://ornek.example:443/', 'http://ornek.example:1024/',
    'http://ornek.example:65535/', 'http://93.184.216.34/', 'http://93.184.216.34../',
  ])('kabul eder: %s', (adres) => { expect(genelAdresKati(adres)).toBe(true); });
});

// ── Sahte istek ────────────────────────────────────────────────────────────────────────────────────────────────
type Cozumle = NonNullable<DisIstekBagimliligi['cozumle']>;
type Istek = NonNullable<DisIstekBagimliligi['istek']>;

class SahteIstek extends EventEmitter {
  govde: string | undefined;
  yokEdildi = false;
  end(g?: string) { this.govde = g; this.gonderildi(); return this; }
  destroy() { this.yokEdildi = true; return this; }
  gonderildi: () => void = () => {};
}

function yanit(durum: number, basliklar: Record<string, string | string[]> = {}) {
  return Object.assign(new PassThrough(), { statusCode: durum, headers: basliklar });
}

/** `davran` istek gönderilince (end) bir mikro görev sonra koşar. */
function sahte(davran: (o: {
  istek: SahteIstek; secenekler: Parameters<Istek>[2]; yanitla: (r: ReturnType<typeof yanit>) => void;
}) => void) {
  const istek = new SahteIstek();
  const cagri = vi.fn<Istek>((_protokol, _url, secenekler, isleyici) => {
    istek.gonderildi = () => queueMicrotask(() => davran({
      istek, secenekler, yanitla: (r) => isleyici(r as unknown as IncomingMessage),
    }));
    return istek as unknown as ClientRequest;
  });
  return { istek, cagri };
}

const SECENEK: DisIstekSecenegi = { yontem: 'POST', govde: '{"a":1}', sureSiniriMs: 1000, enCokYanitBayt: 10 };
const ADRES = 'https://ornek.example:8443/kanca';
const genelCozum: Cozumle = async () => [{ address: '93.184.216.34', family: 4 }];

const tamam = (govde = 'ok', durum = 200, basliklar: Record<string, string | string[]> = {}) =>
  sahte(({ yanitla }) => { const r = yanit(durum, basliklar); yanitla(r); r.end(govde); });

async function neden(soz: Promise<unknown>): Promise<string> {
  const e = await soz.then(() => null, (h: unknown) => h);
  expect(e).toBeInstanceOf(DisIstekHatasi);
  const hata = e as DisIstekHatasi;
  // İleti yalnız neden kodunu taşır: ana makine / IP / kapı yok.
  expect(hata.message).toBe(hata.neden);
  expect(hata.cause).toBeUndefined();
  expect(Object.keys(hata).sort()).toEqual(['name', 'neden']);
  return hata.neden;
}

// ── lookup ─────────────────────────────────────────────────────────────────────────────────────────────────────
/** `guvenliIstek`'in isteğe verdiği `lookup` işlevini yakalar. */
async function lookupAl(cozumle: Cozumle): Promise<LookupFunction> {
  const { cagri } = tamam();
  await guvenliIstek(ADRES, SECENEK, { istek: cagri, cozumle });
  const l = cagri.mock.calls[0][2].lookup;
  if (!l) throw new Error('lookup verilmedi');
  return l;
}

async function cozdur(cozumle: Cozumle, all: boolean) {
  const lookup = await lookupAl(cozumle);
  return new Promise<{ hata: unknown; adres: unknown; aile: unknown }>((coz) => {
    lookup('ornek.example', { all }, (hata, adres, aile) => coz({ hata, adres, aile }));
  });
}

const sabit = (...ipler: string[]): Cozumle => async () => ipler.map((address) => ({ address, family: address.includes(':') ? 6 : 4 }));

describe('lookup', () => {
  it('tek genel adres: o adres ve ailesi', async () => {
    expect(await cozdur(sabit('93.184.216.34'), false)).toEqual({ hata: null, adres: '93.184.216.34', aile: 4 });
  });

  it('all: doğrulanmış adreslerin tamamı dizi olarak', async () => {
    const s = await cozdur(sabit('2606:4700::1111', '93.184.216.34'), true);
    expect(s.hata).toBeNull();
    expect(s.adres).toEqual([{ address: '2606:4700::1111', family: 6 }, { address: '93.184.216.34', family: 4 }]);
  });

  it('tek adres biçimi: ilk adres', async () => {
    expect(await cozdur(sabit('2606:4700::1111', '93.184.216.34'), false))
      .toEqual({ hata: null, adres: '2606:4700::1111', aile: 6 });
  });

  it.each([
    ['genel + özel karışık', 'ic-ag', sabit('93.184.216.34', '10.0.0.5')],
    ['yalnız özel', 'ic-ag', sabit('10.0.0.5')],
    ['IPv4 eşlemeli', 'ic-ag', sabit('::ffff:127.0.0.1')],
    ['boş sonuç', 'cozum', sabit()],
    ['çözücü reddeder', 'cozum', (async () => { throw new Error('ENOTFOUND ornek.example'); }) as Cozumle],
    ['çözücü eşzamanlı fırlatır', 'cozum', (() => { throw new Error('patladı'); }) as Cozumle],
    ['çözücü dizi döndürmez', 'cozum', (async () => undefined) as unknown as Cozumle],
  ])('%s: %s', async (_ad, beklenen, cozumle) => {
    for (const all of [true, false]) {
      const s = await cozdur(cozumle, all);
      expect(s.hata).toBeInstanceOf(DisIstekHatasi);
      expect((s.hata as DisIstekHatasi).neden).toBe(beklenen);
    }
  });

  it('çözücüye ana makine adı verilir', async () => {
    const cozumle = vi.fn(genelCozum);
    await cozdur(cozumle, true);
    expect(cozumle).toHaveBeenCalledWith('ornek.example');
  });
});

// ── guvenliIstek ───────────────────────────────────────────────────────────────────────────────────────────────
describe('guvenliIstek', () => {
  it('metin kapısından geçmeyen adrese istek kurulmaz', async () => {
    const { cagri } = tamam();
    expect(await neden(guvenliIstek('http://10.0.0.5/', SECENEK, { istek: cagri }))).toBe('adres');
    expect(cagri).not.toHaveBeenCalled();
  });

  it.each(['http:', 'https:'] as const)('%s protokol, URL nesnesi, agent: false, yöntem ve gövde', async (protokol) => {
    const { istek, cagri } = tamam();
    await guvenliIstek(`${protokol}//ornek.example/x?y=1`, SECENEK, { istek: cagri, cozumle: genelCozum });
    const [p, url, secenekler] = cagri.mock.calls[0];
    expect(p).toBe(protokol);
    expect(url).toBeInstanceOf(URL);
    expect(url.href).toBe(`${protokol}//ornek.example/x?y=1`);
    expect(secenekler.agent).toBe(false);
    expect(secenekler.method).toBe('POST');
    expect(secenekler.hostname).toBeUndefined();
    expect(istek.govde).toBe('{"a":1}');
  });

  it('başarı: durum, başlıklar ve gövde; soket kapatılır', async () => {
    const { istek, cagri } = tamam('1234567890', 201, { 'set-cookie': ['a=1', 'b=2'] });
    const y = await guvenliIstek(ADRES, SECENEK, { istek: cagri });
    expect(y.durum).toBe(201);
    expect(y.basliklar['set-cookie']).toEqual(['a=1', 'b=2']);
    expect(y.govde.toString()).toBe('1234567890');
    expect(istek.yokEdildi).toBe(true);
  });

  it('User-Agent ve Accept varsayılanı eklenir', async () => {
    const { cagri } = tamam();
    await guvenliIstek(ADRES, { ...SECENEK, basliklar: { 'X-Imza': 'z' } }, { istek: cagri });
    expect(cagri.mock.calls[0][2].headers).toEqual({ 'X-Imza': 'z', 'User-Agent': 'cetpa', Accept: '*/*' });
  });

  it('çağıranın User-Agent ve Accept başlığı (harf farkıyla da) korunur', async () => {
    const { cagri } = tamam();
    await guvenliIstek(ADRES, { ...SECENEK, basliklar: { 'user-agent': 'u', ACCEPT: 'a/b' } }, { istek: cagri });
    expect(cagri.mock.calls[0][2].headers).toEqual({ 'user-agent': 'u', ACCEPT: 'a/b' });
  });

  it('3xx izlenmez, aynen döner', async () => {
    const { cagri } = tamam('', 302, { location: 'http://10.0.0.5/' });
    const y = await guvenliIstek(ADRES, SECENEK, { istek: cagri });
    expect(y.durum).toBe(302);
    expect(cagri).toHaveBeenCalledTimes(1);
  });

  it('gövde sınırı aşılırsa reddeder ve soketi kapatır', async () => {
    const { istek, cagri } = sahte(({ yanitla }) => { const r = yanit(200); yanitla(r); r.write('123456'); r.end('78901'); });
    expect(await neden(guvenliIstek(ADRES, SECENEK, { istek: cagri }))).toBe('govde');
    expect(istek.yokEdildi).toBe(true);
  });

  it('enCokYanitBayt 0: gövde okunmadan döner, soket kapatılır', async () => {
    let r: ReturnType<typeof yanit> | undefined;
    const { istek, cagri } = sahte(({ yanitla }) => { r = yanit(204); yanitla(r); r.write('uzun gövde'); });
    const y = await guvenliIstek(ADRES, { ...SECENEK, enCokYanitBayt: 0 }, { istek: cagri });
    expect(y).toMatchObject({ durum: 204, govde: Buffer.alloc(0) });
    expect(istek.yokEdildi).toBe(true);
    expect(r?.listenerCount('data')).toBe(0);
  });

  it('süre sınırı ad çözümünü de kapsar', async () => {
    vi.useFakeTimers();
    const { istek, cagri } = sahte(({ secenekler }) => secenekler.lookup?.('ornek.example', { all: true }, () => {}));
    const soz = neden(guvenliIstek(ADRES, SECENEK, { istek: cagri, cozumle: () => new Promise(() => {}) }));
    let bitti = false;
    void soz.then(() => { bitti = true; });
    await vi.advanceTimersByTimeAsync(999);
    expect(bitti).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(bitti).toBe(true);
    expect(await soz).toBe('zaman');
    expect(istek.yokEdildi).toBe(true);
  });

  it('süre sınırı yarım kalan gövdeyi de kapsar', async () => {
    vi.useFakeTimers();
    const { cagri } = sahte(({ yanitla }) => { const r = yanit(200); yanitla(r); r.write('1'); });
    const soz = neden(guvenliIstek(ADRES, SECENEK, { istek: cagri }));
    await vi.advanceTimersByTimeAsync(1000);
    expect(await soz).toBe('zaman');
  });

  it('sonuçtan sonra sayaç kalmaz', async () => {
    vi.useFakeTimers();
    const { cagri } = tamam();
    await guvenliIstek(ADRES, SECENEK, { istek: cagri });
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each(['ic-ag', 'cozum'])('lookup hatası error olayıyla gelince neden aynen kalır: %s', async (beklenen) => {
    const cozumle = beklenen === 'ic-ag' ? sabit('10.0.0.5') : sabit();
    const { cagri } = sahte(({ istek, secenekler }) =>
      secenekler.lookup?.('ornek.example', { all: true }, (hata) => istek.emit('error', hata)));
    expect(await neden(guvenliIstek(ADRES, SECENEK, { istek: cagri, cozumle }))).toBe(beklenen);
  });

  it.each([
    ['DEPTH_ZERO_SELF_SIGNED_CERT', 'tls'],
    ['CERT_HAS_EXPIRED', 'tls'],
    ['SELF_SIGNED_CERT_IN_CHAIN', 'tls'],
    ['ERR_TLS_CERT_ALTNAME_INVALID', 'tls'],
    ['UNABLE_TO_VERIFY_LEAF_SIGNATURE', 'tls'],
    ['ECONNREFUSED', 'baglanti'],
    ['EPROTO', 'baglanti'],
    [undefined, 'baglanti'],
  ])('soket hata kodu %s: %s', async (kod, beklenen) => {
    const { cagri } = sahte(({ istek }) =>
      istek.emit('error', Object.assign(new Error('connect 93.184.216.34:8443 ornek.example'), { code: kod })));
    expect(await neden(guvenliIstek(ADRES, SECENEK, { istek: cagri }))).toBe(beklenen);
  });

  it('AggregateError: baglanti', async () => {
    const { cagri } = sahte(({ istek }) => istek.emit('error', new AggregateError([new Error('a')])));
    expect(await neden(guvenliIstek(ADRES, SECENEK, { istek: cagri }))).toBe('baglanti');
  });

  it('request eşzamanlı fırlatır: baglanti, sayaç kalmaz', async () => {
    vi.useFakeTimers();
    const istek: Istek = () => { throw new TypeError('Invalid character in header content ["X-ornek"]'); };
    expect(await neden(guvenliIstek(ADRES, SECENEK, { istek }))).toBe('baglanti');
    expect(vi.getTimerCount()).toBe(0);
  });

  it('yanıt gelmeden kapanma: baglanti', async () => {
    const { cagri } = sahte(({ istek }) => istek.emit('close'));
    expect(await neden(guvenliIstek(ADRES, SECENEK, { istek: cagri }))).toBe('baglanti');
  });

  it.each([
    ['hatayla', new Error('aborted')],
    ['hatasız', undefined],
  ])('yanıt tamamlanmadan %s kapanma: baglanti', async (_ad, hata) => {
    const { cagri } = sahte(({ yanitla }) => { const r = yanit(200); yanitla(r); r.write('1'); r.destroy(hata); });
    expect(await neden(guvenliIstek(ADRES, SECENEK, { istek: cagri }))).toBe('baglanti');
  });

  it('upgrade yanıtı: baglanti, yükseltilen soket kapatılır', async () => {
    const soket = { destroy: vi.fn() };
    const { cagri } = sahte(({ istek }) => istek.emit('upgrade', yanit(101), soket, Buffer.alloc(0)));
    expect(await neden(guvenliIstek(ADRES, SECENEK, { istek: cagri }))).toBe('baglanti');
    expect(soket.destroy).toHaveBeenCalled();
  });

  it('ilk sonuçtan sonraki olaylar yok sayılır', async () => {
    const { istek, cagri } = tamam('ok');
    await expect(guvenliIstek(ADRES, SECENEK, { istek: cagri })).resolves.toMatchObject({ durum: 200 });
    expect(() => { istek.emit('error', new Error('geç')); istek.emit('close'); }).not.toThrow();
    const ikinci = sahte(({ istek: i }) => {
      i.emit('error', Object.assign(new Error('x'), { code: 'CERT_HAS_EXPIRED' }));
      i.emit('error', new Error('y'));
    });
    expect(await neden(guvenliIstek(ADRES, SECENEK, { istek: ikinci.cagri }))).toBe('tls');
  });
});

describe('varsayılan bağımlılıklar', () => {
  it.each([['http:', http], ['https:', https]] as const)('%s gerçek request ve dns.lookup (all: true)', async (protokol, modul) => {
    const cozum = vi.spyOn(dns, 'lookup').mockImplementation(((_ad: string, _s: unknown, cb: (...a: unknown[]) => void) =>
      cb(null, [{ address: '10.0.0.5', family: 4 }])) as unknown as typeof dns.lookup);
    const { cagri } = sahte(({ istek, secenekler }) =>
      secenekler.lookup?.('ornek.example', { all: true }, (hata) => istek.emit('error', hata)));
    const istekCasusu = vi.spyOn(modul, 'request').mockImplementation(((url: URL, s: Parameters<Istek>[2], cb: Parameters<Istek>[3]) =>
      cagri(protokol, url, s, cb)) as unknown as typeof http.request);
    expect(await neden(guvenliIstek(`${protokol}//ornek.example/`, SECENEK))).toBe('ic-ag');
    expect(istekCasusu).toHaveBeenCalledTimes(1);
    expect(cozum).toHaveBeenCalledWith('ornek.example', { all: true }, expect.any(Function));
  });
});

// ── Sunucunun kendi adresleri ──────────────────────────────────────────────────────────────────────────────────
const KENDI_V4 = '93.184.216.34';
const KENDI_V6 = '2606:2800:220:1:248:1893:25c8:1946';
/** Aynı IPv6 adresinin kurallı olmayan yazımı: sıfırlar açık, büyük harf. */
const KENDI_V6_ACIK = '2606:2800:0220:0001:0248:1893:25C8:1946';
const BASKA = '8.8.8.8';

/** `family` bilerek yok: aile adresin kendisinden bulunur. */
const arayuz = (...adresler: string[]) =>
  ({ en0: adresler.map((address) => ({ address })) }) as unknown as ReturnType<typeof os.networkInterfaces>;
const kayit = (...adresler: string[]) => vi.spyOn(os, 'networkInterfaces').mockReturnValue(arayuz(...adresler));
const okunamayanKayit = () =>
  vi.spyOn(os, 'networkInterfaces').mockImplementation(() => { throw new Error(`uv_interface_addresses ${KENDI_V4}`); });

const hedef = (ip: string) => (ip.includes(':') ? `https://[${ip}]/kanca` : `https://${ip}/kanca`);

/** IP değişmezine istek: sonuç neden kodu; istek işlevi çağrılmaz. */
async function degismezReddi(ip: string): Promise<string> {
  const { cagri } = tamam();
  const sonuc = await neden(guvenliIstek(hedef(ip), SECENEK, { istek: cagri }));
  expect(cagri).not.toHaveBeenCalled();
  return sonuc;
}

async function degismezGider(ip: string): Promise<void> {
  const { cagri } = tamam();
  await expect(guvenliIstek(hedef(ip), SECENEK, { istek: cagri })).resolves.toMatchObject({ durum: 200 });
  expect(cagri).toHaveBeenCalledTimes(1);
}

/** Ad çözümü reddi: geri çağrı hata alır ve adres vermez. */
async function cozumReddi(cozumle: Cozumle, beklenen: string): Promise<void> {
  for (const all of [true, false]) {
    const s = await cozdur(cozumle, all);
    expect(s.hata).toBeInstanceOf(DisIstekHatasi);
    const hata = s.hata as DisIstekHatasi;
    expect(hata.neden).toBe(beklenen);
    expect(hata.message).toBe(beklenen);
    expect(hata.cause).toBeUndefined();
    expect(s.adres).toEqual([]);
  }
}

describe('sunucunun kendi adresleri', () => {
  it('kendi arayüz adresi `ic-ag` (IPv4 değişmezi); kayıt `os` üzerinden okunur', async () => {
    const casus = kayit(KENDI_V4);
    expect(await degismezReddi(KENDI_V4)).toBe('ic-ag');
    expect(casus).toHaveBeenCalled();
  });

  it('kayıttaki IPv6 başka yazımla olsa da `ic-ag` (değişmez)', async () => {
    kayit(KENDI_V6_ACIK);
    expect(await degismezReddi(KENDI_V6)).toBe('ic-ag');
  });

  it('çözülen IPv6 başka yazımla gelse de `ic-ag`', async () => {
    kayit(KENDI_V6);
    await cozumReddi(sabit(KENDI_V6_ACIK), 'ic-ag');
  });

  it('kendi adrese çözülen alan adı `ic-ag`', async () => {
    kayit(KENDI_V4);
    await cozumReddi(sabit(KENDI_V4), 'ic-ag');
  });

  it('adreslerden yalnız ikincisi kendi adres: `ic-ag`, hiçbiri verilmez', async () => {
    kayit(KENDI_V4);
    await cozumReddi(sabit(BASKA, KENDI_V4), 'ic-ag');
  });

  it('arayüzde olmayan genel adres: istek gider, çözümde adres verilir', async () => {
    kayit(KENDI_V4, KENDI_V6);
    await degismezGider(BASKA);
    expect(await cozdur(sabit(BASKA), false)).toEqual({ hata: null, adres: BASKA, aile: 4 });
  });

  it('kapsam ekli ve bozuk kayıtlar fırlatmaz; aynı kayıttaki genel adres `ic-ag`', async () => {
    kayit('fe80::1%en0', '', 'arayuz', undefined as unknown as string, KENDI_V4);
    expect(await degismezReddi(KENDI_V4)).toBe('ic-ag');
    await cozumReddi(sabit(KENDI_V4), 'ic-ag');
    await degismezGider(BASKA);
  });

  it('kayıt boş nesne: istek gider, çözümde adres verilir', async () => {
    vi.spyOn(os, 'networkInterfaces').mockReturnValue({});
    await degismezGider(KENDI_V4);
    expect(await cozdur(sabit(KENDI_V4), false)).toEqual({ hata: null, adres: KENDI_V4, aile: 4 });
  });

  it('IP değişmezinde kayıt her istekte yeniden okunur', async () => {
    const casus = kayit(KENDI_V4);
    casus.mockReturnValueOnce(arayuz());
    await degismezGider(KENDI_V4);
    expect(await degismezReddi(KENDI_V4)).toBe('ic-ag');
  });

  it('ad hedefinde kayıt istek başında değil, her `lookup` çağrısında okunur', async () => {
    const casus = kayit(KENDI_V4);
    casus.mockReturnValueOnce(arayuz());
    const lookup = await lookupAl(sabit(KENDI_V4));
    expect(casus).not.toHaveBeenCalled();
    const sor = () => new Promise<unknown>((coz) => { lookup('ornek.example', { all: true }, (hata) => coz(hata)); });
    expect(await sor()).toBeNull();
    expect(await sor()).toMatchObject({ neden: 'ic-ag' });
    expect(casus).toHaveBeenCalledTimes(2);
  });

  it('kayıt okunamazsa IP değişmezine istek gönderilmez: `baglanti`', async () => {
    okunamayanKayit();
    expect(await degismezReddi(BASKA)).toBe('baglanti');
  });

  it('kayıt okunamazsa ad çözümü adres vermez: `baglanti`', async () => {
    okunamayanKayit();
    await cozumReddi(sabit(BASKA), 'baglanti');
  });

  it('metin kapısının reddettiği adreste kayıt okunmaz: `adres`', async () => {
    const casus = okunamayanKayit();
    const { cagri } = tamam();
    expect(await neden(guvenliIstek(`https://${KENDI_V4}:22/kanca`, SECENEK, { istek: cagri }))).toBe('adres');
    expect(casus).not.toHaveBeenCalled();
  });

  it('sabit listedeki adrese çözülen ad: kayıt okunmadan `ic-ag`', async () => {
    const casus = okunamayanKayit();
    await cozumReddi(sabit('10.0.0.5'), 'ic-ag');
    expect(casus).not.toHaveBeenCalled();
  });
});

describe('birden çok arayüz', () => {
  it('ikinci arayüzdeki ve arayüzün ikinci kaydındaki kendi adres de `ic-ag`', async () => {
    vi.spyOn(os, 'networkInterfaces').mockReturnValue({
      lo0: [{ address: '127.0.0.1' }],
      en0: [{ address: '198.51.100.7' }, { address: KENDI_V4 }],
      en1: [{ address: KENDI_V6 }],
    } as unknown as ReturnType<typeof os.networkInterfaces>);
    expect(await degismezReddi(KENDI_V4)).toBe('ic-ag');
    expect(await degismezReddi(KENDI_V6)).toBe('ic-ag');
    await cozumReddi(sabit(KENDI_V4), 'ic-ag');
    await cozumReddi(sabit(KENDI_V6), 'ic-ag');
  });
});

describe('protokol ve kapı', () => {
  it('düz `http` ve başka kapıdaki IP değişmezinde de kendi adres `ic-ag`; istek işlevi çağrılmaz', async () => {
    kayit(KENDI_V4, KENDI_V6);
    for (const adres of [`http://${KENDI_V4}/kanca`, `http://${KENDI_V4}:8080/kanca`, `http://[${KENDI_V6}]:8080/kanca`, `https://${KENDI_V4}:8443/kanca`]) {
      const { cagri } = tamam();
      expect(await neden(guvenliIstek(adres, SECENEK, { istek: cagri }))).toBe('ic-ag');
      expect(cagri).not.toHaveBeenCalled();
    }
  });
});
