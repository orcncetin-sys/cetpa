// @vitest-environment node
/**
 * /api/ops/summary → `zamanliIsler` bloğu (YY-1.2 K6): iş başına son koşunun sonucu, başlangıcı, süresi, nedeni, sayaçları ve son
 * `tamam` zamanı. Çitler: jeton kapısının ARKASINDA; blok kendi `try`ında (okunamazsa `null`, özet yine 200); yanıta iş verisi
 * (kiracı kimliği, serbest metin) GİRMEZ — yalnız kapalı kümeden kod ve tam sayı sayaçlar.
 */
import { describe, it, expect, vi, beforeAll, afterAll, beforeEach, afterEach } from 'vitest';
import { PGlite } from '@electric-sql/pglite';
import type { Express } from 'express';
import { DOCS_TABLOSU_DDL } from '../docsSema';
import { IS_KATALOGU } from '../isKatalogu';
import { initIsKosturucu, isKosturucuTestSifirla, kosturucu } from '../isKosturucu';
import { opsRoutes, type OpsRouteCtx } from './opsRoutes';

vi.mock('../pgShim.js', () => ({ broadcastDocChange: vi.fn() }));
vi.mock('../opsWatchdog.js', () => ({ runOpsWatchdog: vi.fn(), diskNobetcisi: vi.fn() }));
vi.mock('../mikroClient.js', () => ({ MIKRO_API_BASE: 'x', MIKRO_JUMP_SURUM: 17, MIKRO_LOCAL_MODE: false, getMikroCreds: async () => null, mikroSql: async () => [] }));
vi.mock('../saatTanisi.js', () => ({ saatTanisi: async () => ({}) }));
vi.mock('../smtpPosta.js', () => ({ smtpYapilandirmasi: vi.fn(() => ({ tamam: true, eksik: [], kip: 'yerel' })) }));
vi.mock('./magazaRoutes.js', () => ({ magazaSayaclari: vi.fn(), magazaTakipSayaclari: vi.fn() }));
vi.mock('./magazaPanelZinciri.js', () => ({ magazaPanelSayaclari: vi.fn() }));

type Havuz = { query: (sql: string, p?: unknown[]) => Promise<{ rows: Array<Record<string, unknown>> }> };
const db = new PGlite();
const pgHavuz: Havuz = { query: async (sql, p) => ({ rows: (await db.query(sql, p)).rows as Array<Record<string, unknown>> }) };
const GIZLI = 'Zeynep Yıldız 12.345,67 TL a@b.com';
const KIRACI = 'kiraci-gizli-77';

type Handler = (req: unknown, res: unknown) => Promise<unknown> | unknown;
const gecir = () => (_r: unknown, _s: unknown, next: () => void) => next();
let havuz: Havuz | null = pgHavuz;
const C = (): OpsRouteCtx => ({ getAdminDb: () => null as never, requireAuth: gecir(), requireMfaVerified: gecir(), requireSuperAdmin: gecir(), getPgPool: () => havuz });
async function ozet(headers: Record<string, string> = { 'x-ops-token': 'jeton' }) {
  const handlers: Record<string, Handler> = {};
  const kaydet = (y: string, ...mw: unknown[]) => { handlers[y] = mw[mw.length - 1] as Handler; };
  opsRoutes({ get: kaydet, post: kaydet, put: kaydet, patch: kaydet, delete: kaydet, use: kaydet } as unknown as Express, C());
  const res = { kod: 200, govde: null as unknown, json(b: unknown) { res.govde = b; return res; }, status(n: number) { res.kod = n; return res; } };
  await handlers['/api/ops/summary']({ headers, query: {}, body: {} }, res);
  return res as { kod: number; govde: Record<string, any> };
}
const yedek = process.env.OPS_SUMMARY_TOKEN;
beforeAll(async () => { await db.exec(DOCS_TABLOSU_DDL); });
afterAll(async () => { await db.close(); });
beforeEach(async () => {
  process.env.OPS_SUMMARY_TOKEN = 'jeton'; havuz = pgHavuz; isKosturucuTestSifirla();
  await db.query('DELETE FROM docs');
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => { if (yedek === undefined) delete process.env.OPS_SUMMARY_TOKEN; else process.env.OPS_SUMMARY_TOKEN = yedek; vi.restoreAllMocks(); });

const ekle = (id: string, veri: Record<string, unknown>) => db.query("INSERT INTO docs (coll, id, data) VALUES ('isKosulari', $1, $2::jsonb)", [id, JSON.stringify(veri)]);

describe('/api/ops/summary — zamanliIsler bloğu (K6)', () => {
  it('jetonla döner: katalogdaki her iş; son koşunun sonuc / baslangic / sureMs / neden / ozet ve son tamam zamanı', async () => {
    await ekle('kur_1', { is: 'kur', baslangic: '2026-12-12T07:00:00.000Z', bitis: '2026-12-12T07:00:02.000Z', sureMs: 2000, sonuc: 'tamam', ozet: { birincilDustu: 1 } });
    await ekle('kur_2', { is: 'kur', baslangic: '2026-12-12T08:00:00.000Z', bitis: '2026-12-12T08:00:01.000Z', sureMs: 1000, sonuc: 'hata', neden: 'kaynak-yok' });
    const { kod, govde } = await ozet();
    expect(kod).toBe(200);
    expect(Object.keys(govde.zamanliIsler).sort()).toEqual(IS_KATALOGU.map(i => i.ad).sort());
    expect(govde.zamanliIsler.kur).toMatchObject({
      sonuc: 'hata', baslangic: '2026-12-12T08:00:00.000Z', sureMs: 1000, neden: 'kaynak-yok', ozet: null, sonTamam: '2026-12-12T07:00:02.000Z',
    });
    expect(govde.zamanliIsler.bekci).toMatchObject({ sonuc: null, baslangic: null, sureMs: null, neden: null, ozet: null, sonTamam: null });
  });

  it('disk nöbetçisi koşturucunun belleğinden gelir (veritabanında kaydı yok)', async () => {
    initIsKosturucu({ getPgPool: () => null });
    await kosturucu('disk-nobetcisi', async () => ({ sonuc: 'hata', neden: 'posta-reddedildi' }))();
    const { govde } = await ozet();
    expect(govde.zamanliIsler['disk-nobetcisi']).toMatchObject({ sonuc: 'hata', neden: 'posta-reddedildi', sonTamam: null });
    expect(typeof govde.zamanliIsler['disk-nobetcisi'].baslangic).toBe('string');
  });

  it('jetonsuz 401 ve hiçbir okuma yapılmaz', async () => {
    const sorgu = vi.spyOn(pgHavuz, 'query');
    const r = await ozet({});
    expect(r.kod).toBe(401);
    expect(sorgu).not.toHaveBeenCalled();
  });

  it('okuma düşerse blok `null`, özet yine 200 (kendi try\'ı); havuz yoksa da `null`', async () => {
    havuz = { query: async () => { throw new Error(GIZLI); } };
    const r = await ozet();
    expect(r.kod).toBe(200);
    expect(r.govde.zamanliIsler).toBeNull();
    expect(JSON.stringify(r.govde)).not.toContain('Zeynep');
    havuz = null;
    const y = await ozet();
    expect(y.kod).toBe(200);
    expect(y.govde.zamanliIsler).toBeNull();
  });

  it('iş verisi içermez: kiracı kimliği, serbest metin neden ve metin sayaç yanıta girmez', async () => {
    await ekle('kur_9', { is: 'kur', baslangic: '2026-12-12T08:00:00.000Z', bitis: '2026-12-12T08:00:01.000Z', sureMs: 1000, sonuc: 'hata', neden: GIZLI, ozet: { silinen: 3, kisi: GIZLI }, kiraci: KIRACI });
    const { govde } = await ozet();
    const metin = JSON.stringify(govde);
    expect(metin).not.toContain('Zeynep');
    expect(metin).not.toContain(KIRACI);
    expect(govde.zamanliIsler.kur).toMatchObject({ neden: null, ozet: { silinen: 3 } });
  });
});
