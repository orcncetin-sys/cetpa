// @vitest-environment node
/**
 * saatlik.altin.test.ts — YY-2.2a ALTIN TEST (A): saatlik Mikro kart senkronu (`crons.ts`, `0 * * * *`) — OKUYAN yol (şartname K6).
 *
 * İş GERÇEK `crons.ts` gövdesiyle koşar (kalıp: `crons.saatlikGunluk.test.ts`): zamanlayıcı yerine işleri yakalayan sahte; `mikroPost`
 * sahtedir ve her çağrısı kaydedilir. `mikroListeTumu` (sayfalayıcı) ve `mikroData` GERÇEK: liste baytları (500'lük sayfa, `Index`,
 * `Size` metin, sayfa başına `listeZamanAsimiMs()` seçeneği) gerçek koddan çıkar. Kayıt: `kayit/saatlik.json`. Ağ YOK.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AdminDbLike } from '../../adminDbTypes.js';
import { altinDogrula, altinKapat, cagriKaydi, diskSenaryolari, kullanilanSenaryolar, ortamiBirak, sabitOrtam } from './altin.testDuzenegi';

type Yanit = { ok: boolean; status: number; data: unknown };
const yakalanan = vi.hoisted(() => ({ isler: new Map<string, () => Promise<unknown>>() }));
const sahte = vi.hoisted(() => ({
  mikroPost: vi.fn(),
  kimlik: vi.fn(async (): Promise<{ firmaKodu: string } | null> => ({ firmaKodu: 'SINAMA' })),
  arkaPlanIsiKosan: vi.fn((): string | null => null),
}));

vi.mock('../../zamanla.js', () => ({
  IS_SAAT_DILIMI: 'Europe/Istanbul',
  zamanla: (ifade: string, is: () => Promise<unknown>) => { yakalanan.isler.set(ifade, is); return { stop() {}, start() {} }; },
}));
vi.mock('../../mikroClient.js', async (orig) => {
  const gercek = await orig<typeof import('../../mikroClient.js')>();
  return {
    ...gercek,
    getMikroCreds: sahte.kimlik,
    mikroPost: sahte.mikroPost,
    mikroVergiOranlari: async () => new Map(),
  };
});
vi.mock('../../mikroMirror.js', () => ({ mirrorMikroStoklar: async () => undefined, mirrorMikroCariler: async () => undefined }));
vi.mock('../arkaPlanIsi.js', () => ({ arkaPlanIsiKosan: sahte.arkaPlanIsiKosan }));

import { initCrons } from '../../crons.js';

const DOSYA = 'saatlik';
const SAATLIK = '0 * * * *';
const tamam = (Data: unknown): Yanit => ({ ok: true, status: 200, data: { result: [{ StatusCode: 200, IsError: false, ErrorMessage: null, Data }] } });
const stokSatiri = (n: number) => ({ sto_kod: `S-${n}`, sto_isim: `Ürün ${n}`, sto_birim1_ad: 'ADET' });
const cariSatiri = (n: number) => ({
  cari_kod: `C-${n}`, cari_unvan1: `Cari ${n}`, cari_EMail: `c${n}@example.test`, cari_CepTel: '0000', cari_vdaire_no: `VKN-${n}`,
  cari_vdaire_adi: 'SINAMA', cari_efatura_fl: 0, cari_hareket_tipi: 0,
});

/** Sayfa sayfa yanıt: yöntem → (Index → yanıt). Tanımsız sayfa boş liste döner. */
function mikroKur(sayfalar: Record<string, (index: number) => Yanit | Error>): void {
  sahte.mikroPost.mockReset();
  sahte.mikroPost.mockImplementation(async (yontem: string, govde: Record<string, unknown>) => {
    const y = sayfalar[yontem]?.(Number(govde.Index)) ?? tamam({});
    if (y instanceof Error) throw y;
    return y;
  });
}
function kur(): void {
  const db = {
    collection: (ad: string) => ({
      get: async () => ({ docs: ad === 'users' ? [{ id: 'sahip-uid', data: () => ({ email: 'sahip@example.test', role: 'Admin' }) }] : [] }),
      doc: () => ({ id: 'yeni', koleksiyon: ad }),
    }),
    batch: () => ({ set: () => {}, update: () => {}, commit: async () => {} }),
  } as unknown as AdminDbLike;
  yakalanan.isler.clear();
  initCrons({
    getAdminDb: () => db,
    getPgPool: () => null,
    tenantSnap: async () => ({ docs: [] }),
    serverTenantId: async () => '',
    pgServerTimestamp: () => ({ __op: 'serverTimestamp' }),
    writeSyncLog: async () => undefined,
  });
}
async function kostur(): Promise<void> {
  const is = yakalanan.isler.get(SAATLIK);
  expect(is, 'saatlik iş kayıtlı değil').toBeTypeOf('function');
  await is?.();
}
const dogrula = (senaryo: string): void => {
  const k = cagriKaydi({ mikroPost: sahte.mikroPost });
  expect(k.mikroPost.length, `${senaryo}: senaryo hiç Mikro çağrısı üretmedi`).toBeGreaterThan(0);
  altinDogrula(DOSYA, senaryo, k);
};

beforeEach(() => {
  sabitOrtam();
  vi.stubEnv('MIKRO_CRON_SYNC', 'true');
  vi.stubEnv('MIKRO_CRON_COMPANY_ID', '');
  vi.stubEnv('MIKRO_LISTE_ZAMAN_ASIMI_MS', undefined);
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  sahte.kimlik.mockReset().mockResolvedValue({ firmaKodu: 'SINAMA' });
  sahte.arkaPlanIsiKosan.mockReset().mockReturnValue(null);
});
afterEach(() => { ortamiBirak(); vi.unstubAllEnvs(); vi.restoreAllMocks(); });

describe('saatlik kart senkronu — okuyan çağrılar', () => {
  it('stok iki sayfa (500 + 1), cari tek sayfa: gövde, Index, Size metin, 120 sn sayfa süresi', async () => {
    mikroKur({
      StokListesiV2: i => tamam({ StokListesi: i === 0 ? Array.from({ length: 500 }, (_, k) => stokSatiri(k)) : [stokSatiri(500)] }),
      CariListesiV2: i => tamam({ CariListesi: i === 0 ? [cariSatiri(1)] : [] }),
    });
    kur();
    await kostur();
    dogrula('saatlik-iki-sayfa');
  });

  it('stok ilk sayfa HTTP hatası → liste tamamlanmadı, cari adımı yine koşar', async () => {
    mikroKur({
      StokListesiV2: () => ({ ok: false, status: 500, data: 'Internal Server Error' }),
      CariListesiV2: () => tamam({ CariListesi: [cariSatiri(1)] }),
    });
    kur();
    await kostur();
    dogrula('saatlik-stok-hata');
  });
});

altinKapat(DOSYA);
describe('kayıt dosyası', () => {
  it('bayat senaryo yok: kayit/saatlik.json içindeki her senaryo bu dosyada sürülüyor', () => {
    if (process.env.ALTIN_KAYIT_YAZ === '1') return;
    expect(diskSenaryolari(DOSYA).sort()).toEqual(kullanilanSenaryolar(DOSYA).sort());
  });
});
