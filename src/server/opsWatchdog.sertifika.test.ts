// @vitest-environment node
/**
 * opsWatchdog.sertifika.test.ts — bekçinin `ssl_cert` kontrolü: ad eşleşmesi ve kalan ömrün yanında zincir doğrulaması da
 * hükme girer. Kontrol gerçek giriş noktasından (`runOpsWatchdog`) koşar; TLS, ağ, PostgreSQL istemcisi ve posta taklittir.
 */
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest';
import { initOpsWatchdog, runOpsWatchdog, type OpsDeps } from './opsWatchdog';

const tlsDurumu = vi.hoisted(() => ({
  yetkili: true,
  yetkiHatasi: null as string | Error | null,
  alanAdi: 'app.cetpa.com.tr',
  secenekler: [] as Array<Record<string, unknown>>,
}));

vi.mock('tls', async () => {
  const { EventEmitter } = await import('events');
  const connect = (secenek: Record<string, unknown>, baglandi: () => void) => {
    tlsDurumu.secenekler.push(secenek);
    const soket = Object.assign(new EventEmitter(), {
      authorized: tlsDurumu.yetkili,
      authorizationError: tlsDurumu.yetkiHatasi,
      getPeerCertificate: () => ({
        valid_to: new Date(Date.now() + 60 * 86_400_000).toUTCString(),
        subject: { CN: tlsDurumu.alanAdi },
        subjectaltname: `DNS:${tlsDurumu.alanAdi}`,
      }),
      end: () => undefined,
      destroy: () => undefined,
    });
    queueMicrotask(baglandi);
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
vi.mock('./smtpPosta.js', () => ({
  smtpYapilandirmasi: () => ({ tamam: true, eksik: [], kip: 'kimlikli' }),
  smtpDogrula: async () => ({ ok: true }),
  postaYapilandirmasi: () => ({ tamam: true, eksik: [], kip: 'kimlikli' }),
  postaSondasi: async () => ({ ok: true }),
  smtpIletiGonder: async () => ({ ok: true }),
  uyariAlicisi: () => ({ adres: 'ops@ornek.test', kaynak: 'ortam' }),
  magazaKutusu: () => 'kutu@ornek.test',
}));
vi.mock('./zamanla.js', async (asil) => ({ ...(await asil<typeof import('./zamanla')>()), zamanla: vi.fn() }));

const BAGIMLILIKLAR: OpsDeps = {
  getPgPool: () => null,
  getAdminDb: () => null,
  pgServerTimestamp: () => 'taklit-zaman',
  getMikroCreds: async () => null,
  getCachedExchangeRates: () => null,
  getAiHealthProbe: () => null,
  serverTenantId: async () => '',
  magazaPanelYapilandirmasi: () => ({ anahtarVar: false, donusVar: false }),
  magazaBayiYapilandirmasi: () => ({ anahtarVar: false, donusVar: false }),
};

async function sertifikaHukmu() {
  const bulunan = (await runOpsWatchdog()).checks.filter(c => c.key === 'ssl_cert');
  expect(bulunan).toHaveLength(1);
  return bulunan[0];
}

beforeAll(() => {
  vi.useFakeTimers();
  initOpsWatchdog(BAGIMLILIKLAR);
  vi.clearAllTimers();   // init'in kurduğu ilk disk nöbetçisi koşusu testte çalışmasın
  vi.useRealTimers();
});

beforeEach(() => {
  Object.assign(tlsDurumu, { yetkili: true, yetkiHatasi: null, alanAdi: 'app.cetpa.com.tr' });
  tlsDurumu.secenekler.length = 0;
  vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('taklit: ağ yok'); }));
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe('ssl_cert — zincir doğrulaması hükme girer', () => {
  it('süresi yeterli, ad eşleşiyor, zincir doğrulanmış → yeşil', async () => {
    const s = await sertifikaHukmu();
    expect(s.ok).toBe(true);
    expect(s.detail).toContain('app.cetpa.com.tr');
    expect(s.detail).not.toContain('zincir');
    // Doğrulanmayan sertifika da okunabilsin diye bağlantı reddedilmez; hüküm aşağıda verilir.
    expect(tlsDurumu.secenekler[0]).toMatchObject({ rejectUnauthorized: false });
  });

  it.each([
    ['dize kodu', 'UNABLE_TO_VERIFY_LEAF_SIGNATURE' as string | Error],
    ['hata nesnesi', new Error('UNABLE_TO_VERIFY_LEAF_SIGNATURE')],
  ])('süresi yeterli, ad eşleşiyor, zincir doğrulanamıyor (%s) → kırmızı ve ayrıntıda kod', async (_ad, hata) => {
    Object.assign(tlsDurumu, { yetkili: false, yetkiHatasi: hata });
    const s = await sertifikaHukmu();
    expect(s.ok).toBe(false);
    expect(s.detail).toMatch(/ — zincir doğrulanamadı: UNABLE_TO_VERIFY_LEAF_SIGNATURE$/);
    expect(s.detail).toContain('gün kaldı');
  });

  it('ad uyuşmuyor → kırmızı', async () => {
    tlsDurumu.alanAdi = 'baska.ornek.test';
    const s = await sertifikaHukmu();
    expect(s.ok).toBe(false);
    expect(s.detail).toContain('İLE UYUŞMUYOR');
  });

  it('ad uyuşmuyor VE zincir doğrulanamıyor → kırmızı; ayrıntıda iki neden de yazılı', async () => {
    Object.assign(tlsDurumu, { yetkili: false, yetkiHatasi: 'SELF_SIGNED_CERT_IN_CHAIN', alanAdi: 'baska.ornek.test' });
    const s = await sertifikaHukmu();
    expect(s.ok).toBe(false);
    expect(s.detail).toContain('İLE UYUŞMUYOR');
    expect(s.detail).toMatch(/ — zincir doğrulanamadı: SELF_SIGNED_CERT_IN_CHAIN$/);
  });
});
