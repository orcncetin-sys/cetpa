// @vitest-environment node
/**
 * firmaKimligiRoutes.test.ts — firma kimliği saf seçicisi, uç kapısının kaynak çiti ve envanter ölçümünün `firmaKimligi`
 * bloğu (sahte Express + sahte havuz + sahte adminDb). Ucun gerçek zinciri: `../firmaKimligi.zincir.test.ts`. Veri uydurmadır.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { Express } from 'express';
import { FIRMA_KIMLIGI_ALANLARI, firmaKimligiSec } from './firmaKimligiRoutes';
import { opsRoutes, type OpsRouteCtx } from './opsRoutes';

vi.mock('../pgShim.js', () => ({ broadcastDocChange: vi.fn() }));
vi.mock('../opsWatchdog.js', () => ({ runOpsWatchdog: vi.fn(), diskNobetcisi: vi.fn() }));
vi.mock('../mikroClient.js', () => ({ MIKRO_API_BASE: 'x', MIKRO_JUMP_SURUM: 16, MIKRO_LOCAL_MODE: false }));

const DOKUZ = ['companyName', 'taxNo', 'taxOffice', 'address', 'email', 'phone', 'iban', 'website', 'signature'];
const HEPSI_BOS = Object.fromEntries(DOKUZ.map(a => [a, null]));

describe('firmaKimligiSec', () => {
  it('kapalı liste: dokuz alan', () => {
    expect([...FIRMA_KIMLIGI_ALANLARI]).toEqual(DOKUZ);
  });

  it('dokuz alan dışındaki her şey atılır; değer kırpılır', () => {
    const k = firmaKimligiSec({
      companyName: '  Örnek Yapı A.Ş.  ', email: 'bilgi@example.test', accessToken: 'gizli-belirtec',
      apiKey: 'gizli-anahtar', mikro: { sifre: 'gizli' },
    });
    expect(Object.keys(k)).toEqual(DOKUZ);
    expect(k).toEqual({ ...HEPSI_BOS, companyName: 'Örnek Yapı A.Ş.', email: 'bilgi@example.test' });
    expect(JSON.stringify(k)).not.toContain('gizli');
  });

  it('dize olmayan değer, boş dize ve yalnız boşluk → null', () => {
    const k = firmaKimligiSec({ companyName: '', taxNo: 1234567890, taxOffice: '   \n ', address: { satir: 'x' }, email: ['a'], phone: true, iban: null });
    expect(k).toEqual(HEPSI_BOS);
  });

  it.each([null, undefined, 'metin', 7, ['a', 'b']])('nesne olmayan girdi (%j) → dokuzu da null', girdi => {
    expect(firmaKimligiSec(girdi)).toEqual(HEPSI_BOS);
  });
});

describe('GET /api/firma-kimligi — kapı kaynak çiti', () => {
  const kaynak = readFileSync(fileURLToPath(new URL('./firmaKimligiRoutes.ts', import.meta.url)), 'utf8');
  const sunucu = readFileSync(fileURLToPath(new URL('../../../server.ts', import.meta.url)), 'utf8');

  it('rota satırı: kimlik + iki adımlı doğrulama + settings okuma', () => {
    expect(kaynak).toContain(
      "app.get('/api/firma-kimligi', C.requireAuth, C.requireMfaVerified, C.requireCollectionAccess('settings', 'read'),",
    );
  });

  it('server.ts rota modülünü bir kez bağlar; genel gövde ayrıştırıcıdan sonra', () => {
    expect(sunucu.match(/firmaKimligiRoutes\(app, \{/g)).toHaveLength(1);
    expect(sunucu.indexOf('firmaKimligiRoutes(app, {')).toBeGreaterThan(sunucu.indexOf('app.use(express.json({ verify: hamGovdeYakala }))'));
  });
});

// ── Envanter ölçümünün `firmaKimligi` bloğu ─────────────────────────────────────────────────────────────────────────────
type Handler = (req: unknown, res: unknown) => Promise<unknown> | unknown;
const JETON = 'uydurma-jeton-fk';
const gecir = () => (_r: unknown, _s: unknown, next: () => void) => next();
const havuz = {
  query: async (sql: string) => ({ rows: sql === 'SELECT current_database() AS ad' ? [{ ad: 'taban' }] : [] }),
};

/** `belgeler`: `settings` belge kimliği → veri. `Error` değeri okumada fırlatılır. */
function sahteDb(belgeler: Record<string, Record<string, unknown> | Error>) {
  const okunan: string[] = [];
  return {
    okunan,
    db: {
      collection: (coll: string) => ({
        doc: (id: string) => ({
          get: async () => {
            okunan.push(`${coll}/${id}`);
            const veri = belgeler[id];
            if (veri instanceof Error) throw veri;
            return { exists: veri !== undefined, data: () => veri };
          },
        }),
      }),
    },
  };
}

async function olc(ek: Partial<OpsRouteCtx>) {
  const handlers: Record<string, Handler> = {};
  const kaydet = (yol: string, ...mw: unknown[]) => { handlers[yol] = mw[mw.length - 1] as Handler; };
  const app = { get: kaydet, post: kaydet, put: kaydet, patch: kaydet, delete: kaydet, use: kaydet };
  opsRoutes(app as unknown as Express, {
    getAdminDb: () => null as never, requireAuth: gecir(), requireMfaVerified: gecir(), requireSuperAdmin: gecir(),
    getPgPool: () => havuz as never, ...ek,
  });
  const res = { kod: 200, govde: null as unknown, json(b: unknown) { res.govde = b; return res; }, status(n: number) { res.kod = n; return res; } };
  await handlers['/api/ops/envanter']({ headers: { 'x-ops-token': JETON }, query: {}, body: {} }, res);
  return res;
}

interface Kaynak { belgeVar: boolean; alanlar: Record<string, boolean> }
interface Blok { kiraciCozuldu: boolean; kiraci: Kaynak | null; genel: Kaynak | null; profil: Kaynak | null }
const blok = (r: { govde: unknown }): Blok => (r.govde as { firmaKimligi: Blok }).firmaKimligi;
const tablo = (alanlar: string[], dolu: string[]) => Object.fromEntries(alanlar.map(a => [a, dolu.includes(a)]));
const SEKIZ = DOKUZ.slice(0, 8);

describe('GET /api/ops/envanter — firmaKimligi bloğu', () => {
  const yedek = process.env.OPS_SUMMARY_TOKEN;
  let hataGunlugu: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    process.env.OPS_SUMMARY_TOKEN = JETON;
    hataGunlugu = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });
  afterEach(() => {
    hataGunlugu.mockRestore();
    if (yedek === undefined) delete process.env.OPS_SUMMARY_TOKEN; else process.env.OPS_SUMMARY_TOKEN = yedek;
  });

  const BELGELER = {
    'kiraci-z__app': { companySettings: { companyName: 'deger-isareti-1', signature: 'deger-isareti-2', taxNo: '  ' }, phone: 'deger-isareti-3' },
    app: { companySettings: { iban: 'deger-isareti-4' } },
    'kiraci-z__companyProfile': { taxOffice: 'deger-isareti-5', companySettings: { email: 'deger-isareti-6' }, signature: 'deger-isareti-7' },
  };

  it('üç kaynağın doluluk tablosu (profil ÜST düzeyden, sekiz alan); değer ve kiracı kimliği yanıta girmez', async () => {
    const d = sahteDb(BELGELER);
    const r = await olc({ getAdminDb: () => d.db as never, serverTenantId: async () => 'kiraci-z' });
    expect(r.kod).toBe(200);
    expect(blok(r)).toEqual({
      kiraciCozuldu: true,
      kiraci: { belgeVar: true, alanlar: tablo(DOKUZ, ['companyName', 'signature']) },
      genel: { belgeVar: true, alanlar: tablo(DOKUZ, ['iban']) },
      profil: { belgeVar: true, alanlar: tablo(SEKIZ, ['taxOffice']) },
    });
    expect([...d.okunan].sort()).toEqual(['settings/app', 'settings/kiraci-z__app', 'settings/kiraci-z__companyProfile']);
    const metin = JSON.stringify(r.govde);
    expect(metin).not.toContain('deger-isareti');
    expect(metin).not.toContain('kiraci-z');
    // Blok bölüm sayımına girmez.
    expect((r.govde as { ozet: unknown }).ozet).toEqual({ bolum: 3, olculen: 3, hatali: [] });
    expect(hataGunlugu).not.toHaveBeenCalled();
  });

  it('belge yokken belgeVar: false ve bütün alanlar boş', async () => {
    const r = await olc({ getAdminDb: () => sahteDb({}).db as never, serverTenantId: async () => 'kiraci-z' });
    expect(blok(r)).toEqual({
      kiraciCozuldu: true,
      kiraci: { belgeVar: false, alanlar: tablo(DOKUZ, []) },
      genel: { belgeVar: false, alanlar: tablo(DOKUZ, []) },
      profil: { belgeVar: false, alanlar: tablo(SEKIZ, []) },
    });
  });

  it('kiracı çözülemeyince iki kaynak null; genel kopya yine ölçülür', async () => {
    const d = sahteDb(BELGELER);
    const r = await olc({ getAdminDb: () => d.db as never, serverTenantId: async () => '' });
    expect(blok(r)).toEqual({
      kiraciCozuldu: false, kiraci: null, genel: { belgeVar: true, alanlar: tablo(DOKUZ, ['iban']) }, profil: null,
    });
    expect(d.okunan).toEqual(['settings/app']);
  });

  it('bir kaynak okunamayınca yalnız o kaynak null; yanıt 200; günlükte yalnız hata sınıfı', async () => {
    const d = sahteDb({ ...BELGELER, app: new Error('statement timeout ileti-isareti') });
    const r = await olc({ getAdminDb: () => d.db as never, serverTenantId: async () => 'kiraci-z' });
    expect(r.kod).toBe(200);
    expect(blok(r).genel).toBeNull();
    expect(blok(r).kiraci?.belgeVar).toBe(true);
    expect((r.govde as { ozet: unknown }).ozet).toEqual({ bolum: 3, olculen: 3, hatali: [] });
    expect(hataGunlugu.mock.calls).toEqual([['[/api/ops/envanter]', 'firmaKimligi', 'zamanAsimi']]);
    expect(JSON.stringify(r.govde)).not.toContain('ileti-isareti');
  });

  it('getAdminDb fırlatınca ve serverTenantId fırlatınca yanıt 200, kaynaklar null', async () => {
    const r = await olc({
      getAdminDb: () => { throw new Error('ileti-isareti'); }, serverTenantId: async () => { throw new Error('ileti-isareti'); },
    });
    expect(r.kod).toBe(200);
    expect(blok(r)).toEqual({ kiraciCozuldu: false, kiraci: null, genel: null, profil: null });
    for (const c of hataGunlugu.mock.calls) expect(c).toEqual(['[/api/ops/envanter]', 'firmaKimligi', 'diger']);
    expect(JSON.stringify(r.govde)).not.toContain('ileti-isareti');
  });
});
