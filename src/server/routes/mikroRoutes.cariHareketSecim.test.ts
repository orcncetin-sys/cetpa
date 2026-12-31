/**
 * mikroRoutes.cariHareketSecim.test.ts — cari hareket içe aktarımı `cha_cari_cins` ve `cha_d_cins` sütunlarını da seçer
 * (şartname «Faturalar: ödeme durumu» § 2.3, OD13): ödeme durumu hesabı cari dışı ve dövizli satırı bunlardan tanır.
 *
 * vi.mock blokları BURADA kalmak zorunda (vitest hoisting); tarif: mikroRoutes.testDuzenegi `mikroMockTarifi`.
 * Mikro'ya, veritabanına, ağa istek YOK.
 */
import { describe, it, expect, vi } from 'vitest';
import { duzenekKur } from './mikroRoutes.testDuzenegi';
import { mikroSql } from '../mikroClient.js';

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
    mikroSql: vi.fn(async () => ({ rows: [], hata: null })),
    // Şema süzgeci (secimKolonlari) istenen adları bu listeyle keser.
    mikroKolonlar: vi.fn(async () => ['cha_Guid', 'cha_tarihi', 'cha_tip', 'cha_meblag', 'cha_cari_cins', 'cha_d_cins', 'cha_kdv_toplam', 'cha_iptal']),
  };
});

describe('POST /api/mikro/import/cari-hareket · seçilen sütunlar', () => {
  it('SELECT `cha_cari_cins`, `cha_d_cins` ve `cha_kdv_toplam` sütunlarını taşır', async () => {
    const d = duzenekKur();
    await d.cagir('POST', '/api/mikro/import/cari-hareket');
    await d.isBitisi('mikroImport-cari-hareket');
    const secimler = vi.mocked(mikroSql).mock.calls.map(c => String(c[0])).filter(s => s.includes('OFFSET 0 ROWS'));
    expect(secimler).toHaveLength(1);
    const secim = secimler[0].slice(0, secimler[0].indexOf(' FROM '));
    expect(secim).toContain('cha_cari_cins');
    expect(secim).toContain('cha_d_cins');
    // Masraf faturasının KDV'si (şartname «masraf-kdv» MK1).
    expect(secim).toContain('cha_kdv_toplam');
  });
});
