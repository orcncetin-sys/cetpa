/**
 * mikroRoutes.sistemDenetimKiracisi.test.ts — O4-C1 (onarım turu 4): sistem aktörlü (`uid:'system'`) gece SQL senkronu ve
 * aylık tam senkronun denetim satırları HEDEF KİRACIYA yazılır (`'system'` kiracısı yok). ÖNCE YAZILDI.
 *
 * Neden: `mikroSqlImportCalistir` içindeki `writeSyncLog` çağrıları ve doğrudan `writeAuditLog` çağrısı kiracıyı vermiyordu;
 * `server.ts` `writeAuditLog` kiracıyı `getUserCompanyId('system')` ile çözüp `companyId:'system'` yazıyordu → satır kiracının
 * Denetim Kaydı'nda görünmüyordu. `geceGunlugu` ve saatlik iş zaten `denetimKiracisi` veriyordu.
 *
 * Sınır: bu dosya `C` bağlam nesnesinin SINIRINDA ölçer (`writeSyncLog` 10. argümanı, `writeAuditLog` 5. argümanı); satırın
 * `companyId`'ye çevrilmesi `server.ts`'tedir ve `denetimKiracisi` ile zaten çalışıyordu (saatlik / gece günlüğü).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import cron from 'node-cron';
import { duzenekKur, type Duzenek } from './mikroRoutes.testDuzenegi';
import { mikroSql, mikroKolonlar } from '../mikroClient.js';

vi.mock('node-cron', () => ({ default: { schedule: vi.fn() } }));
vi.mock('../pgShim.js', () => ({ pgServerTimestamp: () => 'TS' }));
vi.mock('../mikroMirror.js', () => ({
  CHA_COLS: {}, STH_COLS: {}, FIS_COLS: {}, SIP_COLS: {},
  mirrorMikroCariler: vi.fn(async () => {}), mirrorMikroInsert: vi.fn(async () => {}), mirrorMikroStoklar: vi.fn(async () => {}),
}));
vi.mock('../mikroClient.js', async (orig) => {
  const gercek = await orig<typeof import('../mikroClient.js')>();
  return {
    ...gercek,
    getMikroCreds: vi.fn(async () => ({ firmaKodu: 'F' })),
    mikroPost: vi.fn(async () => ({ ok: true, status: 200, data: { result: [{ Data: [] }] } })),
    mikroSql: vi.fn(),
    mikroKolonlar: vi.fn(async () => [] as string[]),
    mikroVergiOranlari: vi.fn(async () => new Map<number, number>()),
    vergiOraniCoz: vi.fn(() => null),
  };
});

const SISTEM = { uid: 'system', email: '' };
let d: Duzenek;

beforeEach(() => {
  d = duzenekKur();
  vi.mocked(mikroSql).mockReset();
  vi.mocked(mikroKolonlar).mockResolvedValue([]);
  vi.mocked(cron.schedule).mockClear();
});
afterEach(async () => {
  await d.isBitisi('mikroImport-cari-hareket');
  vi.useRealTimers(); vi.unstubAllEnvs(); vi.restoreAllMocks();
});

/** İşlemi `SQL:` ile başlayan senkron günlüğü çağrıları (cari bakiye adımı `SQL:CARI_HESAP_HAREKETLERI` de bu kümede: o da kiracılı). */
const sqlGunlukleri = (d0: Duzenek) => vi.mocked(d0.syncLog).mock.calls.filter(c => String(c[0]).startsWith('SQL:'));

async function cronKos(program: string): Promise<Duzenek> {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-08T12:00:00Z') });
  vi.stubEnv('MIKRO_CRON_SYNC', 'true');
  vi.stubEnv('MIKRO_CRON_COMPANY_ID', 'KIRACI-A');
  const dc = duzenekKur();
  vi.mocked(mikroSql).mockResolvedValue({ rows: [], hata: null });
  const is = vi.mocked(cron.schedule).mock.calls.find(c => c[0] === program);
  expect(is, `${program} cron kayıtlı`).toBeDefined();
  await (is![1] as () => Promise<void>)();
  return dc;
}

describe('O4-C1 · sistem aktörlü SQL import denetimi hedef kiracıya', () => {
  it('gece 03:20: her `SQL:` senkron günlüğü sistem aktörüyle + { denetimKiracisi } taşır (13 tanım), doğrudan denetim çağrısı kiracıyı 5. argümanda alır', async () => {
    const dc = await cronKos('20 3 * * *');
    const sql = sqlGunlukleri(dc).filter(c => c[1] !== 'cariBalances');   // cari bakiye adımı ayrı (zaten kiracılıydı)
    expect(sql.length).toBeGreaterThanOrEqual(13);
    for (const c of sql) {
      expect(c[7], String(c[0])).toEqual(SISTEM);
      expect(c[8], String(c[0])).toBeUndefined();
      expect(c[9], String(c[0])).toEqual({ denetimKiracisi: 'KIRACI-A' });
    }
    const denetim = vi.mocked(dc.C.writeAuditLog).mock.calls.filter(c => String(c[2]).includes('(SQL:'));
    expect(denetim.length).toBe(13);
    for (const c of denetim) { expect(c[0]).toEqual(SISTEM); expect(c[3]).toBeUndefined(); expect(c[4]).toBe('KIRACI-A'); }
  });

  it('aylık tam senkron (02:00, ayın 1\'i): aynı kural', async () => {
    const dc = await cronKos('0 2 1 * *');
    const sql = sqlGunlukleri(dc);
    expect(sql).toHaveLength(13);
    for (const c of sql) expect(c[9]).toEqual({ denetimKiracisi: 'KIRACI-A' });
    const denetim = vi.mocked(dc.C.writeAuditLog).mock.calls;
    expect(denetim).toHaveLength(13);
    for (const c of denetim) expect(c[4]).toBe('KIRACI-A');
  });

  it('başarısız koşu (Mikro hatası, sistem aktörü): hata satırı da kiracıya; bitiş satırı YİNE tek', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-08T12:00:00Z') });
    vi.stubEnv('MIKRO_CRON_SYNC', 'true');
    vi.stubEnv('MIKRO_CRON_COMPANY_ID', 'KIRACI-A');
    const dc = duzenekKur();
    vi.mocked(mikroSql).mockResolvedValue({ rows: [], hata: 'X' });
    await (vi.mocked(cron.schedule).mock.calls.find(c => c[0] === '0 2 1 * *')![1] as () => Promise<void>)();
    const sql = sqlGunlukleri(dc);
    expect(sql).toHaveLength(13);
    for (const c of sql) { expect(c[3]).toBe(false); expect(c[9]).toEqual({ denetimKiracisi: 'KIRACI-A' }); }
  });

  it('PANELDEN koşan import (kullanıcı aktörü): davranış DEĞİŞMEZ — syncLog 8 argüman, denetim 3 argüman, satır sayısı aynı', async () => {
    vi.mocked(mikroSql).mockResolvedValue({ rows: [{ cha_Guid: 'g1', cha_tip: 0, cha_meblag: 1 }], hata: null });
    await d.cagir('POST', '/api/mikro/import/cari-hareket', undefined, { uid: 'u1', email: 'u@x.test', companyId: 'KIRACI-A' });
    await d.isBitisi('mikroImport-cari-hareket');
    expect(d.syncLog).toHaveBeenCalledTimes(1);
    expect(vi.mocked(d.syncLog).mock.calls[0]).toHaveLength(8);
    expect(vi.mocked(d.syncLog).mock.calls[0][7]).toEqual({ uid: 'u1', email: 'u@x.test' });
    expect(vi.mocked(d.C.writeAuditLog).mock.calls).toHaveLength(1);
    expect(vi.mocked(d.C.writeAuditLog).mock.calls[0]).toHaveLength(3);
  });
});
