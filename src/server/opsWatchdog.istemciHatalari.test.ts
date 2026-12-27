// @vitest-environment node
/**
 * opsWatchdog.istemciHatalari.test.ts — bekçinin `client_errors` kontrolü × YY-1.1 (tarayıcı hata bildirimi), şartname K6.
 *
 * Eşik YALNIZ çekirdek türleri sayar (`error`, `unhandledrejection`, `react-sinir`; eski şemalı kayıt çekirdek sayılır); `sessiz` / `parca` / `diger`
 * gürültüdür ve yalnız BİLGİ olarak metne girer. Ayrıntıya son 24 saatin en çok hata veren üç sekmesi × sürümü eklenir. Geçti / kaldı eşiği
 * (≤ 50) DEĞİŞMEDİ. Kontrol GERÇEK giriş noktasından (`runOpsWatchdog`) ve GERÇEK SQL ile (PGlite = PostgreSQL WASM) koşturulur.
 */
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach, afterAll } from 'vitest';
import { PGlite } from '@electric-sql/pglite';
import { DOCS_TABLOSU_DDL } from './docsSema';
import { initOpsWatchdog, runOpsWatchdog, istemciHatasiBekciSonucu, type OpsDeps } from './opsWatchdog';
import type { AdminDbLike, AdminDocRef } from './adminDbTypes';
import { smtpYapilandirmasi, smtpDogrula } from './smtpPosta.js';
import { magazaSayaclari, magazaTakipSayaclari } from './routes/magazaRoutes.js';
import { magazaPanelSayaclari } from './routes/magazaPanelZinciri.js';
import { ortamdanKiraci } from './kiraciOrtami.js';

vi.mock('./smtpPosta.js', () => ({
  smtpYapilandirmasi: vi.fn(), smtpDogrula: vi.fn(),
  // Uyarı hattı ve uyarı postası (düz işlevler: `restoreAllMocks` / `mockReset` bunları sıfırlamaz).
  postaYapilandirmasi: () => ({ tamam: true, eksik: [], kip: 'kimlikli' }),
  postaSondasi: async () => ({ ok: true }),
  smtpIletiGonder: async () => ({ ok: true }),
  uyariAlicisi: () => ({ adres: 'ops@ornek.test', kaynak: 'ortam' }),
  magazaKutusu: () => 'kutu@ornek.test',
}));
vi.mock('./routes/magazaRoutes.js', () => ({ magazaSayaclari: vi.fn(), magazaTakipSayaclari: vi.fn() }));
vi.mock('./routes/magazaPanelZinciri.js', () => ({ magazaPanelSayaclari: vi.fn() }));
vi.mock('./kiraciOrtami.js', () => ({ ortamdanKiraci: vi.fn(), rolluKiracilar: vi.fn(() => []) }));
vi.mock('./zamanla.js', async (asil) => ({ ...(await asil<typeof import('./zamanla')>()), zamanla: vi.fn() }));
vi.mock('tls', async () => {
  const { EventEmitter } = await import('events');
  const connect = () => {
    const soket = new EventEmitter();
    queueMicrotask(() => soket.emit('error', new Error('taklit: TLS yok')));
    return soket;
  };
  return { default: { connect }, connect };
});
vi.mock('pg', () => {
  class Client {
    connect() { return Promise.reject(new Error('taklit: bağlantı yok')); }
    end() { return Promise.resolve(); }
  }
  return { default: { Client }, Client };
});

const db = new PGlite();
const sahteDb: AdminDbLike = {
  collection() {
    const ref = (id: string): AdminDocRef => ({
      id, get: async () => ({ exists: false, id, data: () => undefined }), set: async () => undefined, update: async () => undefined, delete: async () => undefined,
    });
    const sorgu = {
      where: () => sorgu, orderBy: () => sorgu, limit: () => sorgu,
      get: async () => ({ docs: [], empty: true, size: 0 }),
    };
    return { ...sorgu, doc: (id?: string) => ref(id ?? 'yeni'), add: async () => ref('yeni') };
  },
  batch: () => ({ set: () => undefined, update: () => undefined, delete: () => undefined, commit: async () => undefined }),
};
const BAGIMLILIKLAR: OpsDeps = {
  getPgPool: () => ({ query: async (sql: string, p?: unknown[]) => ({ rows: (await db.query(sql, p)).rows as unknown[] }) }),
  getAdminDb: () => sahteDb,
  pgServerTimestamp: () => 'taklit-zaman',
  getMikroCreds: async () => null,
  getCachedExchangeRates: () => null,
  getAiHealthProbe: () => null,
  serverTenantId: async () => 'kiraci-1',
  magazaPanelYapilandirmasi: () => ({ anahtarVar: true, donusVar: true }),
  magazaBayiYapilandirmasi: () => ({ anahtarVar: true, donusVar: true }),
};

const SAAT = 60 * 60 * 1000;
let sayac = 0;
/** `saatOnce` saat önce yazılmış hata kaydı. `ek` belge alanlarını belirler (yeni şema: `tur`; eski şema: `kind`). */
const kayit = (ek: Record<string, unknown>, saatOnce = 1): Promise<unknown> =>
  db.query("INSERT INTO docs (coll, id, data, updated_at) VALUES ('clientErrors', $1, $2::jsonb, $3::timestamptz)",
    [`h-${++sayac}`, JSON.stringify({ companyId: 'A', ...ek }), new Date(Date.now() - saatOnce * SAAT).toISOString()]);
const cok = async (n: number, ek: Record<string, unknown>, saatOnce = 1): Promise<void> => { for (let i = 0; i < n; i++) await kayit(ek, saatOnce); };

/** Bekçiyi koşturur; `client_errors` sonucunun TAM BİR tane olduğunu doğrulayıp döndürür. */
async function kos() {
  const sonuc = await runOpsWatchdog();
  const bulunan = sonuc.checks.filter(c => c.key === 'client_errors');
  expect(bulunan).toHaveLength(1);
  return bulunan[0];
}

beforeAll(async () => {
  await db.exec(DOCS_TABLOSU_DDL);
  vi.useFakeTimers();
  initOpsWatchdog(BAGIMLILIKLAR);
  vi.clearAllTimers();
  vi.useRealTimers();
});
afterAll(async () => { await db.close(); });
beforeEach(async () => {
  await db.exec("DELETE FROM docs");
  vi.mocked(smtpYapilandirmasi).mockReset().mockReturnValue({ tamam: true, eksik: [], kip: 'kimlikli' });
  vi.mocked(smtpDogrula).mockReset().mockResolvedValue({ ok: true });
  vi.mocked(magazaSayaclari).mockReset().mockReturnValue({ eklenen: 0, cakisan: 0, r400: 0, r403: 0, r404: 0, r413: 0, r415: 0, r429: 0, r500: 0, r503: 0 });
  vi.mocked(magazaPanelSayaclari).mockReset().mockReturnValue({
    oturum: 0, oturum401: 0, oturum503: 0, yetkiKodu: 0, yetkiKoduRet: 0, yetkiKoduIptalDenetimsiz: 0,
    durumPanel: 0, durumPanel409: 0, durumErp: 0, durumErp409: 0,
    kalemTeslimPanel: 0, kalemTeslimPanel409: 0, kalemTeslimErp: 0, kalemTeslimErp409: 0,
    etiketBasildi: 0, etiketBasildi404: 0, etiketBasildi409: 0, bildirimGonder: 0, bildirimGonder409: 0, cikisUidsiz: 0,
    r401: 0, r403: 0, r404: 0, r429: 0, r500: 0, r503: 0,
  });
  vi.mocked(magazaTakipSayaclari).mockReset().mockReturnValue({ bulundu: 0, bulunamadi: 0 });
  vi.mocked(ortamdanKiraci).mockReset().mockReturnValue('kiraci-1');
  vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('taklit: ağ yok'); }));
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('bekçi çekirdek sayımı dış rol kayıtlarını KATMAZ (D1-a)', () => {
  it('51 dış rol `error` kaydı eşiği AŞTIRMAZ; çekirdek sayısı yalnız iç rol kayıtlarıdır, dış rol sayısı bilgi olarak yazılır', async () => {
    await cok(30, { tur: 'error', rol: 'Dealer', sekme: 'muhasebe', surum: 'aaaaaaaaaaaaaaaa' });
    await cok(21, { tur: 'react-sinir', rol: 'B2B', sekme: 'muhasebe', surum: 'aaaaaaaaaaaaaaaa' });
    await cok(3, { tur: 'error', rol: 'Sales', sekme: 'crm', surum: 'bbbbbbbbbbbbbbbb' });
    const c = await kos();
    expect(c.ok, c.detail).toBe(true);
    expect(c.detail).toContain('son 24 saatte 3 çekirdek client hatası');
    expect(c.detail).toContain('dış rol çekirdek türü 51');
    expect(c.detail).toContain('en çok: crm/bbbbbbbbbbbbbbbb 3');
    expect(c.detail).not.toContain('muhasebe/');                          // dış rol kırılıma da girmez
  });
  it('iç rol 51 çekirdek kaydı eşiği hâlâ aşar (eşik değişmedi)', async () => {
    await cok(51, { tur: 'error', rol: 'Sales' });
    expect((await kos()).ok).toBe(false);
  });
  it('rolsüz (eski şema / rol alanı yok) kayıt çekirdek sayılmaya devam eder', async () => {
    await cok(51, { kind: 'error', message: 'eski' });
    const c = await kos();
    expect([c.ok, c.detail]).toEqual([false, expect.stringContaining('51 çekirdek')]);
  });
});

describe('istemciHatasiBekciSonucu (saf)', () => {
  it('eşik ≤ 50 çekirdek: 50 geçer, 51 kalır; gürültü sayısı eşiğe GİRMEZ; kırılım yoksa metne eklenmez', () => {
    expect(istemciHatasiBekciSonucu(50, 9999, [])).toEqual({ ok: true, detail: 'son 24 saatte 50 çekirdek client hatası (eşik ≤50); gürültü 9999 (bilgi)' });
    expect(istemciHatasiBekciSonucu(51, 0, []).ok).toBe(false);
    expect(istemciHatasiBekciSonucu(0, 0, []).ok).toBe(true);
  });
  it('kırılım: sekme/sürüm ve sayı, verilen sırayla', () => {
    expect(istemciHatasiBekciSonucu(7, 2, [{ sekme: 'muhasebe', surum: 'aaaaaaaaaaaaaaaa', n: 5 }, { sekme: 'crm', surum: 'bilinmiyor', n: 2 }]).detail)
      .toBe('son 24 saatte 7 çekirdek client hatası (eşik ≤50); gürültü 2 (bilgi); en çok: muhasebe/aaaaaaaaaaaaaaaa 5, crm/bilinmiyor 2');
  });
});

describe('client_errors — gerçek giriş noktası, gerçek SQL', () => {
  it('kayıt yok → YEŞİL, sıfır / sıfır, kırılım yok', async () => {
    expect(await kos()).toEqual({ key: 'client_errors', ok: true, detail: 'son 24 saatte 0 çekirdek client hatası (eşik ≤50); gürültü 0 (bilgi)' });
  });

  it('GÜRÜLTÜ kayıtları eşiği DOLDURMAZ: 120 sessiz + parça + diger ve 3 çekirdek → YEŞİL; gürültü sayısı bilgi olarak yazılır', async () => {
    await cok(120, { tur: 'sessiz', sekme: 'orders', surum: 'bbbbbbbbbbbbbbbb' });
    await cok(10, { tur: 'parca', sekme: 'crm', surum: 'bbbbbbbbbbbbbbbb' });
    await cok(5, { tur: 'diger', sekme: 'diger', surum: '' });
    await cok(3, { tur: 'react-sinir', sekme: 'muhasebe', surum: 'aaaaaaaaaaaaaaaa' });
    const m = await kos();
    expect(m.ok).toBe(true);
    expect(m.detail).toBe('son 24 saatte 3 çekirdek client hatası (eşik ≤50); gürültü 135 (bilgi); en çok: muhasebe/aaaaaaaaaaaaaaaa 3');
  });

  it('çekirdek türler eşiği doldurur: 51 çekirdek (error / unhandledrejection / react-sinir karışık) → KALDI', async () => {
    await cok(20, { tur: 'error', sekme: 'muhasebe', surum: 'aaaaaaaaaaaaaaaa' });
    await cok(20, { tur: 'unhandledrejection', sekme: 'muhasebe', surum: 'aaaaaaaaaaaaaaaa' });
    await cok(11, { tur: 'react-sinir', sekme: 'crm', surum: 'bbbbbbbbbbbbbbbb' });
    const m = await kos();
    expect(m.ok).toBe(false);
    expect(m.detail).toContain('51 çekirdek client hatası');
  });

  it('ESKİ ŞEMALI kayıtlar (`tur` alanı yok: kind / message) ÇEKİRDEK sayılır; sekme / sürümleri `bilinmiyor`', async () => {
    await cok(51, { kind: 'error', message: 'eski', userEmail: 'a@b.co' });
    const m = await kos();
    expect(m.ok).toBe(false);
    expect(m.detail).toBe('son 24 saatte 51 çekirdek client hatası (eşik ≤50); gürültü 0 (bilgi); en çok: bilinmiyor/bilinmiyor 51');
    expect(m.detail).not.toContain('a@b.co');
  });

  it('kırılım: son 24 saatin en çok hata veren ÜÇ sekme × sürümü (çekirdek; sayı azalan, eşitlikte ada göre); gürültü ve 24 saatten eski kayıt dışarıda', async () => {
    await cok(6, { tur: 'error', sekme: 'muhasebe', surum: 'aaaaaaaaaaaaaaaa' });
    await cok(4, { tur: 'react-sinir', sekme: 'muhasebe', surum: 'bbbbbbbbbbbbbbbb' });
    await cok(4, { tur: 'error', sekme: 'crm', surum: 'bbbbbbbbbbbbbbbb' });
    await cok(2, { tur: 'error', sekme: 'orders', surum: 'bbbbbbbbbbbbbbbb' });
    await cok(50, { tur: 'sessiz', sekme: 'admin', surum: 'bbbbbbbbbbbbbbbb' });            // gürültü: kırılıma girmez
    await cok(60, { tur: 'error', sekme: 'inventory', surum: 'cccccccccccccccc' }, 30);       // 30 saat önce: 24 saat penceresi dışı
    const m = await kos();
    expect(m).toEqual({
      key: 'client_errors', ok: true,
      detail: 'son 24 saatte 16 çekirdek client hatası (eşik ≤50); gürültü 50 (bilgi); en çok: muhasebe/aaaaaaaaaaaaaaaa 6, crm/bbbbbbbbbbbbbbbb 4, muhasebe/bbbbbbbbbbbbbbbb 4',
    });
  });

  it('bütün kiracılar toplanır (bekçi operatör görünümü): iki kiracının çekirdek hataları birlikte eşiği doldurur', async () => {
    await cok(30, { tur: 'error', sekme: 'crm', surum: 'aaaaaaaaaaaaaaaa', companyId: 'A' });
    await cok(30, { tur: 'error', sekme: 'crm', surum: 'aaaaaaaaaaaaaaaa', companyId: 'B' });
    expect((await kos()).ok).toBe(false);
  });
});
