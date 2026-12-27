// @vitest-environment node
/**
 * opsWatchdog.aynaBos.test.ts — O4-C2 (onarım turu 4): `mikro_ayna_tablolari` kontrolünün ayrıntısına BOŞ ayna sayısı BİLGİ olarak
 * eklenir; kontrolün SONUCU (geçti / kaldı) değişmez. ÖNCE YAZILDI.
 *
 * Neden: kontrol yalnız tablo VARLIĞINA bakar (bilerek: init arızasını yakalar); canlıda 15 aynanın 12'si boştu ve kimse görmüyordu.
 * Gerçek giriş noktası `runOpsWatchdog` (opsWatchdog.bakimKilidi.test deseni); PostgreSQL yüzeyi taklit.
 */
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest';
import { initOpsWatchdog, runOpsWatchdog, type OpsDeps } from './opsWatchdog';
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

const SIMDI = new Date('2026-11-05T05:30:00Z').getTime();
const DAKIKA = 60 * 1000;


/** Bekçinin PostgreSQL yüzeyi: ayna tabloları + hangisinin dolu olduğu; öbür her sorgu boş. */
const ayna: { tablolar: string[]; dolu: Set<string>; patla: boolean } = { tablolar: [], dolu: new Set(), patla: false };
const sahteHavuz = {
  query: async (sql: string, _params?: unknown[]) => {
    if (/count\(\*\)/i.test(sql) && /information_schema\.tables/.test(sql)) return { rows: [{ n: ayna.tablolar.length }] };
    if (/information_schema\.tables/.test(sql)) return { rows: ayna.tablolar.map(t => ({ table_name: t })) };
    const m = /FROM "(mikro_[a-z0-9_]+)"/.exec(sql);
    if (m) {
      if (ayna.patla) throw new Error('taklit: okunamadı');
      return { rows: [{ dolu: ayna.dolu.has(m[1]) }] };
    }
    return { rows: [] };
  },
};

const sahteDb: AdminDbLike = {
  collection() {
    const ref = (id: string): AdminDocRef => ({
      id,
      get: async () => ({ exists: false, id, data: () => undefined }),
      set: async () => undefined,
      update: async () => undefined,
      delete: async () => undefined,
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
  getPgPool: () => sahteHavuz,
  getAdminDb: () => sahteDb,
  pgServerTimestamp: () => 'taklit-zaman',
  getMikroCreds: async () => null,
  getCachedExchangeRates: () => null,
  getAiHealthProbe: () => null,
  serverTenantId: async () => 'kiraci-1',
  magazaPanelYapilandirmasi: () => ({ anahtarVar: true, donusVar: true }),
  magazaBayiYapilandirmasi: () => ({ anahtarVar: true, donusVar: true }),
};

/** Bekçiyi koşturur; `mikro_ayna_tablolari` sonucunun TAM BİR tane olduğunu doğrulayıp döndürür. */
async function kos() {
  const sonuc = await runOpsWatchdog();
  const bulunan = sonuc.checks.filter(c => c.key === 'mikro_ayna_tablolari');
  expect(bulunan).toHaveLength(1);
  return bulunan[0];
}

beforeAll(() => {
  vi.useFakeTimers();
  initOpsWatchdog(BAGIMLILIKLAR);
  vi.clearAllTimers();
  vi.useRealTimers();
});

beforeEach(() => {
  ayna.tablolar = []; ayna.dolu = new Set(); ayna.patla = false;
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
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(SIMDI);
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('mikro_ayna_tablolari — boş ayna sayısı BİLGİ (O4-C2)', () => {
  it('15 aynanın 12\'si boş → sonuç YİNE geçti (tablolar var); ayrıntıda tablo sayısı + «12/15 boş»', async () => {
    ayna.tablolar = Array.from({ length: 15 }, (_, i) => `mikro_ayna_${i}`);
    ayna.dolu = new Set(['mikro_ayna_0', 'mikro_ayna_1', 'mikro_ayna_2']);
    const m = await kos();
    expect(m.ok).toBe(true);
    expect(m.detail).toBe('15 mikro_* tablosu mevcut — bilgi: 12/15 ayna boş');
  });

  it('hepsi dolu → «0/N ayna boş»; hiç tablo yok → bugünkü FAIL metni, bilgi satırı YOK', async () => {
    ayna.tablolar = ['mikro_a', 'mikro_b'];
    ayna.dolu = new Set(ayna.tablolar);
    expect((await kos()).detail).toBe('2 mikro_* tablosu mevcut — bilgi: 0/2 ayna boş');
    ayna.tablolar = []; ayna.dolu = new Set();
    const yok = await kos();
    expect(yok.ok).toBe(false);
    expect(yok.detail).toContain('HIC mikro_* tablosu YOK');
    expect(yok.detail).not.toContain('bilgi');
  });

  it('boşluk okunamazsa kontrol DÜŞMEZ: sonuç geçti, ayrıntı bugünkü metin + «boşluk sayılamadı»', async () => {
    ayna.tablolar = ['mikro_a']; ayna.patla = true;
    const m = await kos();
    expect(m.ok).toBe(true);
    expect(m.detail).toBe('1 mikro_* tablosu mevcut — bilgi: boş ayna sayılamadı');
  });
});
