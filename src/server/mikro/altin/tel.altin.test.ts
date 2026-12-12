// @vitest-environment node
/**
 * tel.altin.test.ts — YY-2.2a ALTIN TEST (B): TEL düzeyi (şartname K6).
 *
 * GERÇEK `mikroClient` + sahte `fetch` (kalıp: `mikroClient.test.ts`). `mikroSql`, `mikroKolonlar`, `mikroVergiOranlari` ve `mikroPost`un
 * zarf birleşiminin (alanlar `Mikro` nesnesinin İÇİNDE / DIŞINDA) Mikro'ya GİDEN baytları kaydedilir: adres, yöntem, başlıklar, istek
 * gövdesi METNİ (anahtar sırası dâhil), `signal` var mı. Kayıt: `kayit/tel.json`. Ağ YOK.
 *
 * ORTAM SABİT: yalnız `Date` dondurulur (yıl ortası), saat dilimi İstanbul, Mikro ortam değişkenleri SAHTE değerlerle, sürüm bayrağı
 * açıkça yazılır. Kayda gerçek kimlik bilgisi girmez; günlük şifre özeti sahte şifreden ve dondurulan günden türer.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { altinDogrula, altinKapat, diskSenaryolari, kullanilanSenaryolar, ortamiBirak, sabitOrtam } from './altin.testDuzenegi';

const DOSYA = 'tel';
const TABAN = 'https://mikro.ornek.test:8094/Api/APIMethods';

interface FetchKaydi { url: string; metot: string; basliklar: Record<string, string>; govde: string | null; signal: boolean }
let kayitlar: FetchKaydi[] = [];
let yanitla: (url: string, n: number) => Response = () => new Response('{}');

const tamam = (Data: unknown): Response => new Response(JSON.stringify({ result: [{ StatusCode: 200, IsError: false, ErrorMessage: null, Data }] }));

function ortamKur(lokal: boolean): void {
  vi.resetModules();
  vi.stubEnv('MIKRO_API_URL', TABAN);
  vi.stubEnv('MIKRO_LOCAL', lokal ? '1' : '0');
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
  vi.stubEnv('MIKRO_LISTE_ZAMAN_ASIMI_MS', undefined);
  kayitlar = [];
  let n = 0;
  yanitla = () => new Response('{}');
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    kayitlar.push({
      url, metot: String(init?.method ?? 'GET'), basliklar: { ...((init?.headers ?? {}) as Record<string, string>) },
      govde: typeof init?.body === 'string' ? init.body : null, signal: init?.signal !== undefined,
    });
    if (url.includes('onlinekullanici')) return new Response(JSON.stringify({ access_token: 'sahte-belirtec', expires_in: 21600 }));
    return yanitla(url, n++);
  });
}
const dogrula = (senaryo: string): void => {
  expect(kayitlar.length, `${senaryo}: senaryo hiç istek üretmedi`).toBeGreaterThan(0);
  altinDogrula(DOSYA, senaryo, kayitlar);
};

beforeEach(() => {
  sabitOrtam();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(console, 'log').mockImplementation(() => {});
});
afterEach(() => { ortamiBirak(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.restoreAllMocks(); });

describe('BULUT kipi (OIDC belirteci + günlük şifre özeti Europe/Istanbul takvimiyle)', () => {
  beforeEach(() => ortamKur(false));

  it('mikroSql: belirteç isteği + SqlVeriOkuV2 (bağlam gövdenin KÖKÜNDE, sorgu en sonda); seçenekli çağrıda signal var', async () => {
    const { mikroSql } = await import('../../mikroClient');
    yanitla = () => tamam([{ SQLResult1: [{ a: 1 }] }]);
    expect(await mikroSql('SELECT 1 AS a')).toEqual({ rows: [{ a: 1 }], hata: null });
    await mikroSql("SELECT 'ş' AS ad", { zamanAsimiMs: 5000 });
    dogrula('bulut-mikroSql');
  });

  it('mikroKolonlar: INFORMATION_SCHEMA sorgusu; ikinci çağrı önbellekten (istek yok); geçersiz ad istek üretmez', async () => {
    const { mikroKolonlar } = await import('../../mikroClient');
    yanitla = () => tamam([{ SQLResult1: [{ COLUMN_NAME: 'cha_Guid' }, { COLUMN_NAME: 'cha_iptal' }] }]);
    expect(await mikroKolonlar('CARI_HESAP_HAREKETLERI')).toEqual(['cha_Guid', 'cha_iptal']);
    expect(await mikroKolonlar('CARI_HESAP_HAREKETLERI')).toEqual(['cha_Guid', 'cha_iptal']);
    expect(await mikroKolonlar('X; DROP TABLE y')).toEqual([]);
    await mikroKolonlar('STOKLAR');
    dogrula('bulut-mikroKolonlar');
  });

  it('mikroVergiOranlari: VergiListesiV2, ek alan YOK (gövde yalnız bağlam); ikinci çağrı saatlik önbellekten', async () => {
    const { mikroVergiOranlari } = await import('../../mikroClient');
    yanitla = () => tamam({ VergiListesi: [{ vergiSiraNo: 1, vergiAdi: 'YOK', vergiOrani: 0 }, { vergiSiraNo: 4, vergiAdi: 'KDV %20', vergiOrani: 20 }] });
    expect([...(await mikroVergiOranlari())]).toEqual([[1, 0], [4, 20]]);
    await mikroVergiOranlari();
    dogrula('bulut-mikroVergiOranlari');
  });

  it('mikroPost zarf birleşimi: dışında (varsayılan) ve içinde; bağlam anahtarıyla çakışan ek alan', async () => {
    const { mikroPost } = await import('../../mikroClient');
    await mikroPost('StokListesiV2', { StokKod: '', TarihTipi: 2, Size: '5', Index: 0 });
    await mikroPost('StokListesiV2', { StokKod: '', TarihTipi: 2, Size: '5', Index: 0 }, false);
    await mikroPost('GelenFaturalarV2', { IlkTarih: '2026-01-01', SonTarih: '2026-07-15', Size: 100, Index: 0 }, true);
    await mikroPost('X', { FirmaKodu: 'EZ', Ek: 'e' }, false);
    await mikroPost('X', { FirmaKodu: 'EZ', Ek: 'e' }, true);
    await mikroPost('HealthCheck', {});
    dogrula('bulut-mikroPost-zarf');
  });

  it('mikroPost seçenekleri: zamanAsimiMs → signal; geçersiz / sıfır süre → signal YOK', async () => {
    const { mikroPost } = await import('../../mikroClient');
    await mikroPost('CariListesiV2', { Size: '5' }, false, { zamanAsimiMs: 20000 });
    await mikroPost('CariListesiV2', { Size: '5' }, false, { zamanAsimiMs: 0 });
    await mikroPost('CariListesiV2', { Size: '5' }, false, {});
    dogrula('bulut-mikroPost-secenek');
  });

  it('okuyan çağrı stub yanıtı (`result` yok): belirteç düşürülür, yeni belirteç alınır, AYNI gövde ikinci kez gider; 5 dk içinde yenilenmez', async () => {
    const { mikroPost } = await import('../../mikroClient');
    yanitla = () => new Response(JSON.stringify({ Method: 'SqlVeriOkuV2' }));
    await mikroPost('SqlVeriOkuV2', { SQLSorgu: 'SELECT 1' });
    await mikroPost('SqlVeriOkuV2', { SQLSorgu: 'SELECT 2' });
    dogrula('bulut-okuyan-stub');
  });

  it('HTTP hatası ve metin yanıtı: tek istek, tekrar yok', async () => {
    const { mikroPost } = await import('../../mikroClient');
    yanitla = () => new Response('Api Server Error', { status: 500 });
    const y = await mikroPost('StokListesiV2', { Size: '5' });
    expect([y.ok, y.status, y.data]).toEqual([false, 500, 'Api Server Error']);
    dogrula('bulut-http-hata');
  });
});

describe('LOKAL kip (belirteç yok; şifre özeti makinenin yerel takvimiyle)', () => {
  beforeEach(() => ortamKur(true));

  it('mikroSql, mikroVergiOranlari ve zarf içi / dışı: Authorization başlığı YOK', async () => {
    const { mikroSql, mikroVergiOranlari, mikroPost } = await import('../../mikroClient');
    yanitla = (url) => (url.endsWith('/VergiListesiV2')
      ? tamam({ VergiListesi: [{ vergiSiraNo: 4, vergiAdi: 'KDV %20', vergiOrani: 20 }] })
      : tamam([{ SQLResult1: [] }]));
    await mikroSql('SELECT 1');
    await mikroVergiOranlari();
    await mikroPost('EIrsaliyeListesiV2', { IlkTarih: '2026-01-01', SonTarih: '2026-07-15', EIrsaliyeTipi: 0, Size: 100, Index: 0 }, true);
    dogrula('lokal-genel');
  });
});

altinKapat(DOSYA);
describe('kayıt dosyası', () => {
  it('bayat senaryo yok: kayit/tel.json içindeki her senaryo bu dosyada sürülüyor', () => {
    if (process.env.ALTIN_KAYIT_YAZ === '1') return;
    expect(diskSenaryolari(DOSYA).sort()).toEqual(kullanilanSenaryolar(DOSYA).sort());
  });
});
