// @vitest-environment node
/**
 * opsWatchdog.zamanliIsler.test.ts — bekçinin `uyarı hattı (YY-1.2 K3 bekçi): `runOpsWatchdogAndAlert` sonucu koşturucu sözleşmesine eşlenir: okuma ve kurallar `isKosulari.ts`ten, katalog `isKatalogu.ts`ten gelir; burada kontrolün bekçiye
 * BAĞLANDIĞI ve her yolda TAM BİR sonuç ürettiği kanıtlanır («yazıldı ama bağlanmadı» çiti).
 * Veritabanı GERÇEK SQL (PGlite); diğer kontrollerin dış dünyaya çıkan yolları taklittir (opsWatchdog.bakimKilidi.test deseni).
 */
import { describe, it, expect, vi, beforeAll, afterAll, beforeEach, afterEach } from 'vitest';
import { initOpsWatchdog, runOpsWatchdogAndAlert, type OpsDeps } from './opsWatchdog';
import type { AdminDbLike, AdminDocRef } from './adminDbTypes';
import { smtpYapilandirmasi, smtpDogrula, smtpIletiGonder } from './smtpPosta.js';
import type { PostaNedeni } from '../lib/postaNedeni';
import { magazaSayaclari, magazaTakipSayaclari } from './routes/magazaRoutes.js';
import { magazaPanelSayaclari } from './routes/magazaPanelZinciri.js';
import { ortamdanKiraci } from './kiraciOrtami.js';
import { isKosturucuTestSifirla } from './isKosturucu';

vi.mock('./smtpPosta.js', () => ({
  smtpYapilandirmasi: vi.fn(), smtpDogrula: vi.fn(),
  // Uyarı hattı ve uyarı postası (düz işlevler: `restoreAllMocks` / `mockReset` bunları sıfırlamaz).
  postaYapilandirmasi: () => ({ tamam: true, eksik: [], kip: 'kimlikli' }),
  postaSondasi: async () => ({ ok: true }),
  smtpIletiGonder: vi.fn(),
  uyariAlicisi: () => ({ adres: 'ops@ornek.test', kaynak: 'ortam' }),
  magazaKutusu: () => 'kutu@ornek.test',
}));
vi.mock('./routes/magazaRoutes.js', () => ({ magazaSayaclari: vi.fn(), magazaTakipSayaclari: vi.fn() }));
vi.mock('./routes/magazaPanelZinciri.js', () => ({ magazaPanelSayaclari: vi.fn() }));
vi.mock('./kiraciOrtami.js', () => ({ ortamdanKiraci: vi.fn(), rolluKiracilar: vi.fn(() => []) }));
const isGunuHatasi = vi.hoisted(() => ({ firlat: false }));
vi.mock('./zamanla.js', async (asil) => {
  const g = await asil<typeof import('./zamanla')>();
  return { ...g, zamanla: vi.fn(), isGunu: (d: Date) => { if (isGunuHatasi.firlat) throw new Error('taklit: Zeynep Yıldız 12.345,67 TL'); return g.isGunu(d); } };
});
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

const sahteDb: AdminDbLike = {
  collection() {
    const ref = (id: string): AdminDocRef => ({
      id, get: async () => ({ exists: false, id, data: () => undefined }),
      set: async () => undefined, update: async () => undefined, delete: async () => undefined,
    });
    const sorgu = { where: () => sorgu, orderBy: () => sorgu, limit: () => sorgu, get: async () => ({ docs: [], empty: true, size: 0 }) };
    return { ...sorgu, doc: (id?: string) => ref(id ?? 'yeni'), add: async () => ref('yeni') };
  },
  batch: () => ({ set: () => undefined, update: () => undefined, delete: () => undefined, commit: async () => undefined }),
};
const BAGIMLILIKLAR: OpsDeps = {
  getPgPool: () => null,
  getAdminDb: () => sahteDb,
  pgServerTimestamp: () => 'taklit-zaman',
  getMikroCreds: async () => null,
  getCachedExchangeRates: () => null,
  getAiHealthProbe: () => null,
  serverTenantId: async () => 'kiraci-1',
  magazaPanelYapilandirmasi: () => ({ anahtarVar: true, donusVar: true }),
  magazaBayiYapilandirmasi: () => ({ anahtarVar: true, donusVar: true }),
};


const ESKI_ORTAM: Record<string, string | undefined> = {};
const ANAHTARLAR = ['OPS_ALERT_EMAIL', 'REPORT_RECIPIENT_EMAIL', 'OPS_ALERT_ALWAYS'] as const;
/** Uyarı postasına verilen sonucu kurar; bekçinin öteki kontrollerinin dış çağrıları düşer. */
function postaTaklidi(neden?: PostaNedeni) {
  vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('taklit: ağ yok'); }));
  return vi.mocked(smtpIletiGonder).mockResolvedValue(neden ? { ok: false, neden } : { ok: true });
}

beforeAll(() => {
  vi.useFakeTimers();
  initOpsWatchdog(BAGIMLILIKLAR);
  vi.clearAllTimers();
  vi.useRealTimers();
});
beforeEach(() => {
  isKosturucuTestSifirla();
  isGunuHatasi.firlat = false;
  for (const a of ANAHTARLAR) { ESKI_ORTAM[a] = process.env[a]; delete process.env[a]; }
  process.env.OPS_ALERT_EMAIL = 'ops@ornek.test';
  vi.mocked(smtpIletiGonder).mockReset();
  vi.mocked(smtpYapilandirmasi).mockReset().mockReturnValue({ tamam: true, eksik: [], kip: 'kimlikli' });
  vi.mocked(smtpDogrula).mockReset().mockResolvedValue({ ok: true });
  vi.mocked(magazaSayaclari).mockReset().mockReturnValue({ eklenen: 0, cakisan: 0, r400: 0, r403: 0, r404: 0, r413: 0, r415: 0, r429: 0, r500: 0, r503: 0 });
  vi.mocked(magazaPanelSayaclari).mockReset().mockReturnValue({} as ReturnType<typeof magazaPanelSayaclari>);
  vi.mocked(magazaTakipSayaclari).mockReset().mockReturnValue({ bulundu: 0, bulunamadi: 0 });
  vi.mocked(ortamdanKiraci).mockReset().mockReturnValue('kiraci-1');
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllGlobals(); vi.restoreAllMocks();
  for (const a of ANAHTARLAR) { if (ESKI_ORTAM[a] === undefined) delete process.env[a]; else process.env[a] = ESKI_ORTAM[a]; }
});

describe('bekçi uyarı hattı → koşturucu sözleşmesi (K3 bekçi)', () => {
  it('runOpsWatchdog fırlatırsa: hata + adim-hatasi; ham ileti sonuçta YOK', async () => {
    isGunuHatasi.firlat = true;
    postaTaklidi();
    const r = await runOpsWatchdogAndAlert();
    expect(r).toEqual({ sonuc: 'hata', neden: 'adim-hatasi' });
    expect(JSON.stringify(r)).not.toMatch(/Zeynep|12\.345|TL/);
  });

  it('posta sunucusu kabul etti: tamam + { kontrol, kirmizi } sayaçları (kırmızı kontrol var)', async () => {
    const f = postaTaklidi();
    const r = await runOpsWatchdogAndAlert();
    expect(r.sonuc).toBe('tamam');
    expect(r.ozet?.kontrol).toBeGreaterThan(0);
    expect(r.ozet?.kirmizi).toBeGreaterThan(0);
    expect(f.mock.calls.map(c => c[0].alici)).toEqual(['ops@ornek.test']);
  });

  it('posta sunucusu reddetti: hata + posta-reddedildi (bugüne dek «gönderildi» sanılırdı)', async () => {
    postaTaklidi('alici-reddi');
    const r = await runOpsWatchdogAndAlert();
    expect(r).toMatchObject({ sonuc: 'hata', neden: 'posta-reddedildi' });
    expect(r.ozet?.kirmizi).toBeGreaterThan(0);
  });

  it('ağ hatası: hata + ag-hatasi; alıcı adresi ve ham ileti sonuçta YOK', async () => {
    postaTaklidi('baglanti');
    const r = await runOpsWatchdogAndAlert();
    expect(r).toMatchObject({ sonuc: 'hata', neden: 'ag-hatasi' });
    expect(JSON.stringify(r)).not.toMatch(/Zeynep|a@b\.com|ornek\.test/);
  });

  it('posta yapılandırılmamış ve bozuk kontrol var: hata + posta-reddedildi (sessiz «tamam» DEĞİL)', async () => {
    postaTaklidi('yapilandirilmamis');
    const r = await runOpsWatchdogAndAlert();
    expect(r).toMatchObject({ sonuc: 'hata', neden: 'posta-reddedildi' });
  });
});
