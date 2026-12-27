// @vitest-environment node
/** calismaKipi.ts — kip değer tablosu ve açılış denetimi tablosu (şartname G1 deneme yalıtımı A1). Bütün değerler uydurmadır. */
import { describe, it, expect, afterEach } from 'vitest';
import { calismaKipi, denemeMi, DenemeKipiHatasi, kipAcilisSorunlari } from './calismaKipi';

const eskiKip = process.env.CETPA_KIP;
afterEach(() => {
  if (eskiKip === undefined) delete process.env.CETPA_KIP;
  else process.env.CETPA_KIP = eskiKip;
});

describe('calismaKipi — değer tablosu', () => {
  it.each<[string | undefined, 'canli' | 'deneme']>([
    [undefined, 'canli'], ['', 'canli'], ['deneme', 'deneme'], ['DENEME', 'canli'], ['Deneme', 'canli'],
    [' deneme', 'canli'], ['deneme ', 'canli'], ['deneme-degil', 'canli'], ['canli', 'canli'], ['1', 'canli'],
  ])('CETPA_KIP=%j → %s', (deger, beklenen) => {
    expect(calismaKipi({ CETPA_KIP: deger })).toBe(beklenen);
  });

  it('ortam verilmezse `process.env` HER çağrıda okunur', () => {
    delete process.env.CETPA_KIP;
    expect([calismaKipi(), denemeMi()]).toEqual(['canli', false]);
    process.env.CETPA_KIP = 'deneme';
    expect([calismaKipi(), denemeMi()]).toEqual(['deneme', true]);
  });

  it('DenemeKipiHatasi iletisi sabittir', () => {
    const h = new DenemeKipiHatasi();
    expect(h).toBeInstanceOf(Error);
    expect([h.name, h.message]).toEqual(['DenemeKipiHatasi', 'Deneme ortamında dış sisteme istek kapalı.']);
  });
});

const PAROLA = 'uydurma-parola';
const adres = (ad: string): string => `postgres://kullanici:${PAROLA}@vt.ornek.test:5432/${ad}`;
const BILINMEYEN = /CETPA_KIP/;
const DENEME_ADRES_YOK = /DATABASE_URL zorunlu/;
const DENEME_AYRISMIYOR = /ayristirilamiyor/;
const DENEME_AD = /_deneme ile bitmeli/;
const CANLI_AD = /_deneme ile bitemez/;
const DINLEME = /LISTEN_HOST/;

describe('kipAcilisSorunlari', () => {
  const kos = (kip: string | undefined, url: string | undefined, dinleme = '127.0.0.1'): string[] => {
    const sorunlar = kipAcilisSorunlari({ CETPA_KIP: kip, DATABASE_URL: url }, dinleme);
    for (const s of sorunlar) {
      expect(s).toMatch(/^[\x20-\x7e]+$/);                        // ASCII
      expect(s).not.toMatch(/uydurma|ornek|postgres:|socket:|127\.|0\.0\.0\.0|10\.1\./);
    }
    return sorunlar;
  };
  const tek = (sorunlar: string[], desen: RegExp): void => {
    expect(sorunlar).toHaveLength(1);
    expect(sorunlar[0]).toMatch(desen);
  };

  it.each([['DENEME'], ['deneme '], ['test'], [' ']])('tanınmayan kip değeri %j süreci durdurur', kip => {
    tek(kos(kip, adres('cetpa')), BILINMEYEN);
  });

  it.each([
    ['cetpa_staging'], ['cetpa_deneme'],
  ])('deneme + ekli ad %s → sorun yok', ad => {
    expect(kos('deneme', adres(ad))).toEqual([]);
  });

  it.each([['cetpa'], ['cetpa_staging2'], ['staging'], ['cetpa-deneme'], ['cetpa_DENEME']])('deneme + ek taşımayan ad %s → sorun', ad => {
    tek(kos('deneme', adres(ad)), DENEME_AD);
  });

  it('deneme + adres yok / boş → sorun; ayrıştırılamayan adres → sorun', () => {
    tek(kos('deneme', undefined), DENEME_ADRES_YOK);
    tek(kos('deneme', ''), DENEME_ADRES_YOK);
    tek(kos('deneme', 'postgres://[uydurma'), DENEME_AYRISMIYOR);
    tek(kos('deneme', 'postgresql://vt.ornek.test'), DENEME_AD);   // ad taşımayan adres
  });

  it.each([[undefined], ['']])('canlı (%j): ekli ad → sorun; eksiz ad, adres yok ve ayrıştırılamayan adres → sorun yok', kip => {
    tek(kos(kip, adres('cetpa_staging')), CANLI_AD);
    tek(kos(kip, adres('cetpa_deneme')), CANLI_AD);
    expect(kos(kip, adres('cetpa'))).toEqual([]);
    expect(kos(kip, undefined)).toEqual([]);
    expect(kos(kip, 'postgres://[uydurma')).toEqual([]);
  });

  it.each([
    ['soketli (sorgu parametresi)', 'postgres:///cetpa_deneme?host=/var/run/uydurma', true],
    ['soketli, eksiz', 'postgres:///cetpa?host=/var/run/uydurma_deneme', false],
    ['socket: biçimi', 'socket:/var/run/uydurma?db=cetpa_staging', true],
    ['socket: biçimi, eksiz', 'socket:/var/run/uydurma_staging?db=cetpa', false],
    ['soket yolu + ad', '/var/run/uydurma cetpa_deneme', true],
    ['sorgu parametresi adı değiştirmez', 'postgres://vt.ornek.test/cetpa?etiket=_staging', false],
    ['sorgu parametreli ekli ad', 'postgres://vt.ornek.test/cetpa_staging?sslmode=disable', true],
    ['kodlanmış karakter', 'postgres://vt.ornek.test/cetpa%5Fstaging', true],
    ['kodlanmış karakter, eksiz', 'postgres://vt.ornek.test/cetpa%5Fstaging%20x', false],
  ])('adres biçimi — %s', (_ad, url, ekli) => {
    expect(kos('deneme', url)).toHaveLength(ekli ? 0 : 1);
    expect(kos(undefined, url)).toHaveLength(ekli ? 1 : 0);
  });

  it.each([['127.0.0.1'], ['::1'], ['localhost']])('deneme + geri döngü %s → sorun yok', dinleme => {
    expect(kos('deneme', adres('cetpa_deneme'), dinleme)).toEqual([]);
  });

  it.each([['0.0.0.0'], ['::'], ['10.1.2.3'], ['127.0.0.2'], ['LOCALHOST'], ['localhost.ornek.test']])('deneme + geri döngü olmayan %s → sorun', dinleme => {
    tek(kos('deneme', adres('cetpa_deneme'), dinleme), DINLEME);
  });

  it('canlı kipte dinleme adresine bakılmaz', () => {
    expect(kos(undefined, adres('cetpa'), '0.0.0.0')).toEqual([]);
  });
});
