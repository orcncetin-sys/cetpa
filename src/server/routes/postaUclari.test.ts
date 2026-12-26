// @vitest-environment node
/**
 * postaUclari.test.ts — posta gönderen uçların sözleşmesi (26.12.2026, Resend kaldırıldı): elle e-posta, sipariş durumu, toplu
 * kampanya, iki davet ucu ve ödeme bağlantısı. GERÇEK rota işleyicileri, sahte bağlam: gönderim `sendEmail` sahtesidir
 * (hiçbir posta sunucusuna bağlantı açılmaz), veritabanı bellektedir. Kapılar (rol, MFA) burada ÖLÇÜLMEZ — gerçek zincir
 * sınamalarının işidir. Gerçek `server.ts` bağlantısı: `../epostaGonderimi.zincir.test.ts`.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Express, Request, Response } from 'express';
import { epostaRoutes, type EpostaRouteCtx } from './epostaRoutes.js';
import { superadminRoutes, type SuperadminRouteCtx } from './superadminRoutes.js';
import { EmailSendSchema } from '../schemas.js';
import { postaNedeniMetni, type PostaNedeni } from '../../lib/postaNedeni.js';
import { MAGAZA_KAYNAGI } from '../../lib/magazaKaynagi.js';

const yapilandirma = vi.hoisted(() => vi.fn(() => ({ tamam: true, eksik: [] as string[], kip: 'kimlikli' })));
vi.mock('../smtpPosta.js', () => ({ postaYapilandirmasi: yapilandirma }));

const KIRACI = 'KIRACI-A';
type Sonuc = { ok: true } | { ok: false; neden: PostaNedeni };
const TAMAM: Sonuc = { ok: true };
const ret = (neden: PostaNedeni): Sonuc => ({ ok: false, neden });
const gonder = vi.fn(async (_to: string, _subject: string, _html: string, _replyTo?: string): Promise<Sonuc> => TAMAM);
const denetim = vi.fn(async (..._a: unknown[]) => undefined);

/** Bellekte belge deposu: rotaların kullandığı yüzey (`doc.get/set/update`, `add`, `get`). */
const belgeler = new Map<string, Record<string, unknown>>();
let yazimHatasi: Error | null = null;
const db = {
  collection: (coll: string) => ({
    doc: (id: string) => ({
      get: async () => ({ exists: belgeler.has(`${coll}/${id}`), data: () => belgeler.get(`${coll}/${id}`) }),
      set: async (veri: Record<string, unknown>) => { if (yazimHatasi) throw yazimHatasi; belgeler.set(`${coll}/${id}`, veri); },
      update: async (veri: Record<string, unknown>) => { belgeler.set(`${coll}/${id}`, { ...belgeler.get(`${coll}/${id}`), ...veri }); },
    }),
    add: async (veri: Record<string, unknown>) => { belgeler.set(`${coll}/eklenen-${belgeler.size}`, veri); },
    get: async () => ({ docs: [] as Array<{ id: string; data: () => Record<string, unknown> }> }),
  }),
};
const kayitlar = (coll: string): Array<Record<string, unknown>> => [...belgeler].filter(([k]) => k.startsWith(`${coll}/`)).map(([, v]) => v);

type Isleyici = (req: Request, res: Response) => Promise<unknown>;
const isleyiciler = new Map<string, Isleyici>();
const kaydet = (yontem: string) => (yol: string, ...zincir: unknown[]) => { isleyiciler.set(`${yontem} ${yol}`, zincir[zincir.length - 1] as Isleyici); };
const app = { get: kaydet('GET'), post: kaydet('POST'), delete: kaydet('DELETE') } as unknown as Express;
const gec = (_q: unknown, _s: unknown, n: () => void) => n();
let dbVar = true;
const ortak = {
  getAdminDb: () => (dbVar ? db : null),
  requireAuth: gec, requireMfaVerified: gec,
  reqActor: () => ({ uid: 'yonetici', email: 'yonetici@ornek.test' }),
  writeAuditLog: denetim,
  pgServerTimestamp: () => 'simdi',
  isSuperAdmin: () => true,
  sendEmail: gonder,
};
const epostaBaglami = {
  ...ortak, requireAdmin: gec, requireStaff: gec, requireCollectionAccess: () => gec, authLimiter: gec,
  getPgPool: () => ({ query: async () => ({ rows: [], rowCount: 0 }) }),
  reqCompanyId: async () => KIRACI,
  validate: (sema: typeof EmailSendSchema, veri: unknown, res: Response) => {
    const s = sema.safeParse(veri);
    if (!s.success) { res.status(400).json({ success: false }); return null; }
    return s.data;
  },
  getUserRole: async () => 'Admin',
} as unknown as EpostaRouteCtx;
const superBaglami = {
  ...ortak, requireSuperAdmin: gec, APP_ROLES: ['Admin', 'Sales'], escapeHtml: (s: string) => s, isValidEmail: (s: string) => s.includes('@'),
  getIyzicoCreds: async () => ({ baseUrl: 'https://sandbox.ornek.test' }), randStr: () => 'abcdefghij1234', toPkiString: () => '', iyzicoAuth: () => 'sahte',
  PLAN_PRICES_TRY: { starter: { monthly: 100, yearly: 1000 } },
} as unknown as SuperadminRouteCtx;

interface Yanit { s: number; j: Record<string, unknown> }
/** İşleyiciyi doğrudan koşturur. */
async function cagir(yol: string, body: unknown, params: Record<string, string> = {}): Promise<Yanit> {
  const cikti: Yanit = { s: 200, j: {} };
  const res = { status(k: number) { cikti.s = k; return res; }, json(g: Record<string, unknown>) { cikti.j = g; return res; } };
  const isleyici = isleyiciler.get(yol);
  if (!isleyici) throw new Error(`rota kayıtlı değil: ${yol}`);
  await isleyici({ body, params, protocol: 'https', get: () => 'ornek.test', ip: '127.0.0.1' } as unknown as Request, res as unknown as Response);
  return cikti;
}

beforeEach(() => {
  belgeler.clear();
  isleyiciler.clear();
  yazimHatasi = null;
  dbVar = true;
  gonder.mockReset().mockResolvedValue(TAMAM);
  denetim.mockClear();
  yapilandirma.mockReturnValue({ tamam: true, eksik: [], kip: 'kimlikli' });
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  epostaRoutes(app, epostaBaglami);
  superadminRoutes(app, superBaglami);
});
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

const DURUMLAR: Array<[PostaNedeni, number]> = [
  ['yapilandirilmamis', 503], ['kapali', 503], ['dis-alici', 503], ['gecersiz-alici', 400],
  ['belirsiz', 502], ['baglanti', 502], ['alici-reddi', 502], ['diger', 502],
];

describe('GET /api/email/status', () => {
  it.each([
    [true, 'kimlikli', true], [false, 'kimlikli', true], [true, 'yerel', false], [false, 'kapali', false],
  ] as const)('configured = posta yapılandırmasının tamlığı (%s); kip %s → dış alıcı mümkün: %s', async (tamam, kip, disAliciMumkun) => {
    yapilandirma.mockReturnValue({ tamam, eksik: [], kip });
    expect((await cagir('GET /api/email/status', {})).j).toEqual({ configured: tamam, kip, disAliciMumkun });
  });
});

describe('POST /api/email/send', () => {
  const GOVDE = { to: 'alici@ornek.test', subject: 'Konu', html: '<p>x</p>' };
  it('başarı `{ success: true }`; gövdedeki `from` yok sayılır, yanıt adresi geçer', async () => {
    const r = await cagir('POST /api/email/send', { ...GOVDE, from: 'sahte@ornek.test', replyTo: 'yanit@ornek.test' });
    expect([r.s, r.j]).toEqual([200, { success: true }]);
    expect(gonder.mock.calls).toEqual([[GOVDE.to, GOVDE.subject, GOVDE.html, 'yanit@ornek.test']]);
    expect(EmailSendSchema.parse({ ...GOVDE, from: 'sahte@ornek.test' })).toEqual(GOVDE);
  });
  it.each(DURUMLAR)('%s → %i; gövde Türkçe metin + neden', async (neden, durum) => {
    gonder.mockResolvedValue(ret(neden));
    const r = await cagir('POST /api/email/send', GOVDE);
    expect([r.s, r.j]).toEqual([durum, { success: false, error: postaNedeniMetni(neden, 'tr'), neden }]);
  });
});

describe('POST /api/email/order-notification', () => {
  const GOVDE = { orderId: 'siparis-1', status: 'Shipped', customerEmail: 'musteri@ornek.test', customerName: 'Müşteri' };
  beforeEach(() => { belgeler.set('orders/siparis-1', { companyId: KIRACI, source: MAGAZA_KAYNAGI }); });
  it('başarıda günlük yazılır', async () => {
    const r = await cagir('POST /api/email/order-notification', GOVDE);
    expect([r.s, r.j]).toEqual([200, { success: true }]);
    expect(kayitlar('emailLog')).toHaveLength(1);
  });
  it.each(DURUMLAR)('%s → %i; günlük YAZILMAZ', async (neden, durum) => {
    gonder.mockResolvedValue(ret(neden));
    const r = await cagir('POST /api/email/order-notification', GOVDE);
    expect([r.s, r.j]).toEqual([durum, { success: false, error: postaNedeniMetni(neden, 'tr'), neden }]);
    expect(kayitlar('emailLog')).toEqual([]);
  });
});

describe('POST /api/email/bulk-campaign', () => {
  const YOL = 'POST /api/email/bulk-campaign';
  const alicilar = (n: number) => Array.from({ length: n }, (_, i) => ({ name: `Ad ${i}`, email: `a${i}@ornek.test` }));
  const govde = (n: number, ek: Record<string, unknown> = {}) => ({ subject: 'Konu', body: 'Merhaba {{name}}', recipients: alicilar(n), ...ek });
  const kampanya = (veri: Record<string, unknown> = { companyId: KIRACI, status: 'sending' }) => { belgeler.set('campaigns/k1', veri); };
  /** Sahte zamanla: işleyici bitene dek saati ilerletir. */
  async function zamanliCagir(body: unknown): Promise<Yanit> {
    const soz = cagir(YOL, body);
    await vi.advanceTimersByTimeAsync(600_000);
    return soz;
  }
  beforeEach(() => { vi.useFakeTimers(); });

  it.each([
    ['konu metin değil', { subject: 5 }],
    ['gövde metin değil', { body: ['x'] }],
    ['alıcı nesne değil', { recipients: ['a@ornek.test'] }],
    ['alıcı null', { recipients: [null] }],
    ['adres metin değil', { recipients: [{ name: 'a' }] }],
    ['alıcı listesi boş', { recipients: [] }],
    ['51 alıcı', { recipients: alicilar(51) }],
    ['kampanya kimliği metin değil', { campaignId: 7 }],
  ])('%s → 400, hiç posta gitmez', async (_ad, ek) => {
    const r = await zamanliCagir(govde(1, ek));
    expect(r.s).toBe(400);
    expect(typeof r.j.error).toBe('string');
    expect(gonder).not.toHaveBeenCalled();
  });

  it('50 alıcı kabul edilir; yanıt her durumda `nedenler` taşır; kayıt `sent`', async () => {
    kampanya();
    const r = await zamanliCagir(govde(50, { campaignId: 'k1' }));
    expect([r.s, r.j]).toEqual([200, { sent: 50, failed: 0, nedenler: {} }]);
    expect(belgeler.get('campaigns/k1')).toMatchObject({ status: 'sent', sent: 50, failed: 0, completedAt: 'simdi' });
  });

  it('ad ve gövde birlikte kaçışlanır, sonra satır sonu `<br>`; adı boş alıcıda adresin yerel kısmı', async () => {
    await zamanliCagir({ subject: 'K', body: 'Sayın {{name}}\n<b>x</b>', recipients: [{ name: '<img src=x>', email: 'a@ornek.test' }, { name: '', email: 'yerel@ornek.test' }] });
    expect(gonder.mock.calls[0][2]).toContain('<p>Sayın &lt;img src=x&gt;<br>&lt;b&gt;x&lt;/b&gt;</p>');
    expect(gonder.mock.calls[1][2]).toContain('Sayın yerel<br>');
    expect(gonder.mock.calls[0].slice(0, 2)).toEqual(['a@ornek.test', 'K']);
  });

  it.each([
    ['kayıt yok', 404, null],
    ['yabancı kiracının kaydı', 404, { companyId: 'BASKA', status: 'sending' }],
    ['gönderilmiş', 409, { companyId: KIRACI, status: 'sent' }],
    ['düşmüş', 409, { companyId: KIRACI, status: 'failed' }],
  ])('%s → %i; posta gitmez, kayda dokunulmaz', async (_ad, durum, veri) => {
    if (veri) kampanya(veri);
    const r = await zamanliCagir(govde(2, { campaignId: 'k1' }));
    expect(r.s).toBe(durum);
    expect(gonder).not.toHaveBeenCalled();
    expect(belgeler.get('campaigns/k1')).toEqual(veri ?? undefined);
  });

  it('damgasız eski kayıt kabul edilir', async () => {
    kampanya({ status: 'sending' });
    expect((await zamanliCagir(govde(1, { campaignId: 'k1' }))).j).toMatchObject({ sent: 1 });
  });

  it('aynı kimlik süreçte sürerken ikinci istek 409; bitince (hata da olsa) kimlik bırakılır', async () => {
    kampanya();
    let birak: (e: Error) => void = () => undefined;
    gonder.mockImplementationOnce(() => new Promise<Sonuc>((_, reddet) => { birak = reddet; }));
    const ilk = cagir(YOL, govde(1, { campaignId: 'k1' })).catch((e: unknown) => e);
    await vi.advanceTimersByTimeAsync(0);
    const ikinci = await cagir(YOL, govde(1, { campaignId: 'k1' }));
    expect(ikinci.s).toBe(409);
    expect(gonder).toHaveBeenCalledTimes(1);
    birak(new Error('beklenmeyen'));
    expect(await ilk).toBeInstanceOf(Error);
    expect((await zamanliCagir(govde(1, { campaignId: 'k1' }))).s).toBe(200);
  });

  it.each([
    [{ tamam: false, eksik: [], kip: 'kapali' }, 'kapali'],
    [{ tamam: false, eksik: ['SMTP_PASS'], kip: 'kimlikli' }, 'yapilandirilmamis'],
  ])('posta hazır değil (%o): döngüye girilmez, hepsi `%s`', async (y, neden) => {
    yapilandirma.mockReturnValue(y);
    kampanya();
    const r = await zamanliCagir(govde(3, { campaignId: 'k1' }));
    expect([r.s, r.j]).toEqual([200, { sent: 0, failed: 3, nedenler: { [neden]: 3 } }]);
    expect(gonder).not.toHaveBeenCalled();
    expect(belgeler.get('campaigns/k1')).toMatchObject({ status: 'failed', failed: 3 });
  });

  it('süre bütçesi 60 sn: dolduktan sonra yeni gönderim başlamaz, kalanlar `sure-doldu`', async () => {
    gonder.mockImplementation(() => new Promise<Sonuc>((coz) => { setTimeout(() => coz(TAMAM), 25_000); }));
    const r = await zamanliCagir(govde(6));
    expect(r.j).toEqual({ sent: 3, failed: 3, nedenler: { 'sure-doldu': 3 } });
    expect(gonder).toHaveBeenCalledTimes(3);
  });

  it('art arda 3 `baglanti` / `belirsiz` → döngü durur, kalanlar `durduruldu`; yeniden deneme yok', async () => {
    gonder.mockResolvedValueOnce(ret('baglanti')).mockResolvedValueOnce(ret('belirsiz')).mockResolvedValueOnce(ret('baglanti'));
    kampanya();
    const r = await zamanliCagir(govde(5, { campaignId: 'k1' }));
    expect(r.j).toEqual({ sent: 0, failed: 5, nedenler: { baglanti: 2, belirsiz: 1, durduruldu: 2 } });
    expect(gonder.mock.calls.map(c => c[0])).toEqual(['a0@ornek.test', 'a1@ornek.test', 'a2@ornek.test']);
    expect(belgeler.get('campaigns/k1')).toMatchObject({ status: 'failed' });
  });

  it('araya başka sonuç girerse sayaç sıfırlanır; `sent > 0` ise kayıt `sent`', async () => {
    for (const s of [ret('baglanti'), ret('baglanti'), TAMAM, ret('baglanti'), ret('baglanti'), ret('alici-reddi'), ret('belirsiz')]) gonder.mockResolvedValueOnce(s);
    kampanya();
    const r = await zamanliCagir(govde(8, { campaignId: 'k1' }));
    expect(r.j).toEqual({ sent: 2, failed: 6, nedenler: { baglanti: 4, 'alici-reddi': 1, belirsiz: 1 } });
    expect(gonder).toHaveBeenCalledTimes(8);
    expect(belgeler.get('campaigns/k1')).toMatchObject({ status: 'sent', sent: 2, failed: 6 });
  });

  it('350 ms bekleme: adres reddinden sonra YOK, gönderimden sonra var', async () => {
    gonder.mockResolvedValueOnce(ret('dis-alici')).mockResolvedValueOnce(ret('gecersiz-alici'));
    const soz = cagir(YOL, govde(4));
    await vi.advanceTimersByTimeAsync(0);
    expect(gonder).toHaveBeenCalledTimes(3);
    await vi.advanceTimersByTimeAsync(349);
    expect(gonder).toHaveBeenCalledTimes(3);
    await vi.advanceTimersByTimeAsync(1);
    expect(gonder).toHaveBeenCalledTimes(4);
    await vi.advanceTimersByTimeAsync(1_000);
    expect((await soz).j).toEqual({ sent: 2, failed: 2, nedenler: { 'dis-alici': 1, 'gecersiz-alici': 1 } });
  });
});

describe.each([
  ['POST /api/admin/invite', {} as Record<string, string>],
  ['POST /api/superadmin/tenants/:companyId/invite', { companyId: KIRACI }],
])('%s', (yol, params) => {
  const cagirDavet = () => cagir(yol, { email: 'davetli@ornek.test', role: 'Sales' }, params);
  const superMi = yol.includes('superadmin');

  it('posta gitti: `{ success, emailSent: true, inviteUrl }`', async () => {
    const r = await cagirDavet();
    expect([r.s, r.j]).toEqual([200, { success: true, emailSent: true, inviteUrl: expect.stringMatching(/\?invite=[0-9a-f]{64}$/) }]);
    expect(kayitlar('invites')).toHaveLength(1);
    expect(gonder.mock.calls[0][0]).toBe('davetli@ornek.test');
  });
  it.each(DURUMLAR)('posta gitmedi (%s): yine 200, bağlantı ve neden döner', async (neden) => {
    gonder.mockResolvedValue(ret(neden));
    const r = await cagirDavet();
    expect([r.s, r.j]).toEqual([200, {
      success: true, emailSent: false, neden, inviteUrl: expect.stringContaining('?invite='),
      ...(superMi ? { note: postaNedeniMetni(neden, 'tr') } : {}),
    }]);
  });
  it('davet yazılamadı: 500; posta denenmez, `inviteUrl` dönmez', async () => {
    yazimHatasi = new Error('yazım düştü');
    const r = await cagirDavet();
    expect(r.s).toBe(500);
    expect(r.j.success).toBe(false);
    if (!superMi) expect(r.j.error).toBe('Davet kaydedilemedi.');
    expect(r.j).not.toHaveProperty('inviteUrl');
    expect(gonder).not.toHaveBeenCalled();
  });
  it('veritabanı yok: 503; posta denenmez, `inviteUrl` dönmez', async () => {
    dbVar = false;
    const r = await cagirDavet();
    expect(r.s).toBe(503);
    expect(r.j).not.toHaveProperty('inviteUrl');
    expect(gonder).not.toHaveBeenCalled();
  });
});

describe('POST /api/superadmin/tenants/:companyId/payment-link — e-posta sonucu', () => {
  const YOL = 'POST /api/superadmin/tenants/:companyId/payment-link';
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ status: 'success', paymentPageUrl: 'https://ode.ornek.test/x', token: 't' }))));
  });
  const iste = () => cagir(YOL, { amount: 10, email: 'musteri@ornek.test', sendEmail: true }, { companyId: KIRACI });
  const denetimAyrintisi = () => String(denetim.mock.calls[0]?.[2]);

  it('gitti: `emailed: true` ve denetimde «+ e-posta»', async () => {
    const r = await iste();
    expect(r.j).toMatchObject({ success: true, emailed: true });
    expect(r.j.emailError).toBeUndefined();
    expect(denetimAyrintisi()).toContain(' + e-posta');
  });
  it.each(DURUMLAR)('gitmedi (%s): `emailed: false`, neden metni; denetimde «+ e-posta» yok', async (neden) => {
    gonder.mockResolvedValue(ret(neden));
    const r = await iste();
    expect(r.j).toMatchObject({ success: true, emailed: false, emailError: postaNedeniMetni(neden, 'tr') });
    expect(denetimAyrintisi()).not.toContain('e-posta');
  });
});
