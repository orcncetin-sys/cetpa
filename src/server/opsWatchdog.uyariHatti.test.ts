// @vitest-environment node
/**
 * opsWatchdog.uyariHatti.test.ts — uyarı hattı (26.12.2026, Resend kaldırıldı): bekçinin `uyari_hatti` satırı, bekçi uyarı
 * postası ve disk nöbetçisi. Yapılandırma ve alıcı seçimi GERÇEK `smtpPosta` (ortam değişkenlerinden); taklit olan yalnız
 * sunucuya bağlanan üç işlev (`postaSondasi`, `smtpIletiGonder`, `smtpDogrula`) — hiçbir posta sunucusuna bağlantı açılmaz.
 */
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import type { Express } from 'express';
import { initOpsWatchdog, runOpsWatchdog, runOpsWatchdogAndAlert, diskNobetcisi, type OpsDeps } from './opsWatchdog';
import type { AdminDbLike, AdminDocRef } from './adminDbTypes';
import { postaSondasi, smtpIletiGonder, smtpDogrula, MAGAZA_BILDIRIM_VARSAYILAN_ALICI } from './smtpPosta.js';
import { opsRoutes, type OpsRouteCtx } from './routes/opsRoutes';
import { initIsKosturucu, isKosturucuTestSifirla, isDurumu } from './isKosturucu';
import type { PostaNedeni } from '../lib/postaNedeni';

const yakalanan = vi.hoisted(() => ({ isler: new Map<string, () => unknown>() }));
vi.mock('./smtpPosta.js', async (asil) => ({
  ...(await asil<typeof import('./smtpPosta')>()),
  postaSondasi: vi.fn(), smtpIletiGonder: vi.fn(), smtpDogrula: vi.fn(),
}));
vi.mock('./zamanla.js', async (asil) => ({
  ...(await asil<typeof import('./zamanla')>()),
  zamanla: (ifade: string, is: () => unknown) => { yakalanan.isler.set(ifade, is); return { stop() {}, start() {} }; },
}));
vi.mock('./pgShim.js', () => ({ broadcastDocChange: vi.fn() }));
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

/** Şirket alanı sabitten; kutu ve uyarı adresleri uydurma yerel parçalarla. */
const ALAN = MAGAZA_BILDIRIM_VARSAYILAN_ALICI.split('@')[1];
const ORTAM_ADRESI = `uyari-sinama@${ALAN}`;
const KIMLIKLI = { SMTP_HOST: 'posta.ornek.test', SMTP_USER: 'gonderen@ornek.test', SMTP_PASS: 'sinama-parolasi' };
const YEREL = { APP_URL: 'https://uygulama.ornek.test' };
const ANAHTARLAR = ['MAGAZA_BILDIRIM', 'MAGAZA_BILDIRIM_ALICI', 'APP_URL', 'SMTP_HOST', 'SMTP_PORT', 'SMTP_USER', 'SMTP_PASS', 'SMTP_FROM',
  'OPS_ALERT_EMAIL', 'REPORT_RECIPIENT_EMAIL', 'OPS_ALERT_ALWAYS', 'OPS_SUMMARY_TOKEN'];
const ortam = (degerler: Record<string, string>): void => { for (const [ad, deger] of Object.entries(degerler)) vi.stubEnv(ad, deger); };
const ileti = () => vi.mocked(smtpIletiGonder).mock.calls.map(c => c[0]);
const postaSonucu = (neden?: PostaNedeni): void => { vi.mocked(smtpIletiGonder).mockResolvedValue(neden ? { ok: false, neden } : { ok: true }); };
let gunluk: string[] = [];

beforeAll(() => {
  vi.useFakeTimers();
  initOpsWatchdog(BAGIMLILIKLAR);
  vi.clearAllTimers();
  vi.useRealTimers();
});
beforeEach(() => {
  isKosturucuTestSifirla();
  initIsKosturucu({ getPgPool: () => null });
  for (const ad of ANAHTARLAR) vi.stubEnv(ad, '');
  vi.mocked(postaSondasi).mockReset().mockResolvedValue({ ok: true });
  vi.mocked(smtpIletiGonder).mockReset().mockResolvedValue({ ok: true });
  vi.mocked(smtpDogrula).mockReset().mockResolvedValue({ ok: true });
  vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('taklit: ağ yok'); }));
  gunluk = [];
  for (const yontem of ['log', 'warn', 'error'] as const) vi.spyOn(console, yontem).mockImplementation((...a: unknown[]) => { gunluk.push(a.map(String).join(' ')); });
});
afterEach(() => { isKosturucuTestSifirla(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const hat = async (): Promise<{ ok: boolean; detail: string }> => {
  const s = (await runOpsWatchdog()).checks.filter(c => c.key === 'uyari_hatti');
  expect(s).toHaveLength(1);
  expect(s[0].detail).not.toContain('kontrol edilemedi');
  expect(s[0].detail).not.toContain('@');
  return s[0];
};

describe('uyari_hatti — tablo satırları (K4)', () => {
  it('1: kapalı kip ve APP_URL https → KIRMIZI; sonda koşmaz', async () => {
    ortam({ MAGAZA_BILDIRIM: 'kapali', ...YEREL });
    expect(await hat()).toMatchObject({ ok: false, detail: 'BÜTÜN POSTA KAPALI (MAGAZA_BILDIRIM=kapali): uyarı, disk, rapor ve davet postası gitmiyor' });
    expect(postaSondasi).not.toHaveBeenCalled();
  });

  it('2: kapalı kip, APP_URL https değil → yeşil (hazırlık)', async () => {
    ortam({ MAGAZA_BILDIRIM: 'kapali', APP_URL: 'http://localhost:3000' });
    expect(await hat()).toMatchObject({ ok: true, detail: 'posta kapalı (hazırlık)' });
    expect(postaSondasi).not.toHaveBeenCalled();
  });

  it('3: taşıma ayarı eksik → kırmızı + anahtar ADLARI', async () => {
    ortam({ SMTP_USER: 'gonderen@ornek.test' });
    expect(await hat()).toMatchObject({ ok: false, detail: 'posta taşıma ayarı eksik: SMTP_PASS' });
    expect(postaSondasi).not.toHaveBeenCalled();
  });

  it('4: sonda başarısız → kırmızı + neden kodu; yerel kutu kullanılıyorsa söylenir', async () => {
    ortam(YEREL);
    vi.mocked(postaSondasi).mockResolvedValue({ ok: false, neden: 'alici-reddi' });
    expect(await hat()).toMatchObject({ ok: false, detail: `posta sondası başarısız: alici-reddi · SMTP yerel · alıcı alanı: ${ALAN} · yerel kutu kullanılıyor` });
  });

  it.each([['yerel', YEREL], ['kimlikli', KIMLIKLI]] as const)('5 (%s): geçersiz uyarı adresi → sonda başarılıyken de KIRMIZI', async (_kip, k) => {
    ortam({ ...k, OPS_ALERT_EMAIL: 'bozuk adres' });
    const s = await hat();
    expect(s.ok).toBe(false);
    expect(s.detail).toContain('yapılandırılan uyarı adresi geçersiz');
    expect(s.detail).toContain('yerel kutu kullanılıyor');
    expect(s.detail).not.toContain('bozuk');
    expect(vi.mocked(postaSondasi).mock.calls).toEqual([[MAGAZA_BILDIRIM_VARSAYILAN_ALICI]]);
  });

  it('5b: yerel kipte dış alan adresi → yeşil, yerel kutuya düşüşü söyler', async () => {
    ortam({ ...YEREL, OPS_ALERT_EMAIL: 'kisi@ornek.test' });
    expect(await hat()).toMatchObject({ ok: true, detail: `yapılandırılan uyarı adresi şirket alan adının dışında; bu kipte ulaşılamıyor, uyarılar yerel kutuya gidiyor · SMTP yerel · alıcı alanı: ${ALAN}` });
    expect(vi.mocked(postaSondasi).mock.calls).toEqual([[MAGAZA_BILDIRIM_VARSAYILAN_ALICI]]);
  });

  it('6: yerel kutu yedeği ve mağaza kutusu bozuk → kırmızı + anahtar adı', async () => {
    ortam({ ...YEREL, MAGAZA_BILDIRIM_ALICI: 'bozuk' });
    const s = await hat();
    expect(s.ok).toBe(false);
    expect(s.detail).toContain('MAGAZA_BILDIRIM_ALICI');
    expect(s.detail).toContain('yerel kutu kullanılıyor');
  });

  it('7: uyarı adresi tanımsız → yeşil', async () => {
    ortam(YEREL);
    expect(await hat()).toMatchObject({ ok: true, detail: `uyarı adresi tanımlı değil, uyarılar yerel kutuya gidiyor · SMTP yerel · alıcı alanı: ${ALAN}` });
  });

  it('8: kimlikli kip, dış adres → yeşil; alıcı kabulünün sınanmadığı yazılır, `smtpDogrula` bu satır için kullanılmaz', async () => {
    ortam({ ...KIMLIKLI, OPS_ALERT_EMAIL: 'kisi@ornek.test' });
    expect(await hat()).toMatchObject({ ok: true, detail: 'SMTP kimlikli · alıcı alanı: ornek.test · bağlantı ve kimlik doğrulandı (alıcı kabulü sınanmaz)' });
    expect(vi.mocked(postaSondasi).mock.calls).toEqual([['kisi@ornek.test']]);
    expect(smtpDogrula).toHaveBeenCalledTimes(1);   // yalnız `magaza_talep`
    expect(smtpIletiGonder).not.toHaveBeenCalled();
  });

  it('sıra: `magaza_talep` sondasından SONRA koşar', async () => {
    ortam(YEREL);
    await runOpsWatchdog();
    expect(vi.mocked(smtpDogrula).mock.invocationCallOrder[0]).toBeLessThan(vi.mocked(postaSondasi).mock.invocationCallOrder[0]);
  });
});

describe('bekçi uyarı postası (K3 G9, K4)', () => {
  it('ortam alıcısı: gövdede kontrol ayrıntısı VAR; günlükte adres yerine alan adı', async () => {
    ortam({ ...YEREL, OPS_ALERT_EMAIL: ORTAM_ADRESI });
    expect((await runOpsWatchdogAndAlert()).sonuc).toBe('tamam');
    expect(ileti().map(i => i.alici)).toEqual([ORTAM_ADRESI]);
    expect(ileti()[0].html).toContain('bellekte kur yok');
    expect(gunluk.join('\n')).toContain(`Ops uyarısı gönderildi → alan: ${ALAN}`);
    expect(gunluk.join('\n')).not.toContain('uyari-sinama@');
  });

  it('yerel (ortak) kutu: gövdede tarih, sayı ve anahtarlar var, ayrıntı YOK', async () => {
    ortam({ ...YEREL, OPS_ALERT_ALWAYS: 'true' });
    await runOpsWatchdogAndAlert();
    const html = ileti()[0].html ?? '';
    expect(ileti()[0].alici).toBe(MAGAZA_BILDIRIM_VARSAYILAN_ALICI);
    expect(html).toMatch(/\d+ kontrol başarısız/);
    expect(html).toContain('<b>uyari_hatti</b>');
    expect(html).toContain('<b>zamanli_isler</b>');
    expect(html).toContain('Ayrıntı: Yönetim paneli → Operasyon Bekçisi');
    expect(html).not.toContain('atlandı');
    expect(html).not.toContain('bellekte kur yok');
    expect(html).not.toContain('uyarı adresi tanımlı değil');
  });

  it.each([
    ['baglanti', 'ag-hatasi'], ['belirsiz', 'ag-hatasi'], ['yapilandirilmamis', 'posta-reddedildi'], ['dis-alici', 'posta-reddedildi'],
    ['gecersiz-alici', 'posta-reddedildi'], ['alici-reddi', 'posta-reddedildi'], ['diger', 'posta-reddedildi'],
  ] as const)('gönderim %s → hata + %s; günlükte yalnız neden kodu', async (neden, kod) => {
    ortam({ ...YEREL, OPS_ALERT_EMAIL: ORTAM_ADRESI });
    postaSonucu(neden);
    expect(await runOpsWatchdogAndAlert()).toMatchObject({ sonuc: 'hata', neden: kod });
    expect(gunluk.join('\n')).toContain(`Ops uyarısı gönderilemedi: posta ${neden}.`);
  });

  it('kapalı kip: posta denenmez, `atlandi`', async () => {
    ortam({ MAGAZA_BILDIRIM: 'kapali', ...YEREL });
    expect((await runOpsWatchdogAndAlert()).sonuc).toBe('atlandi');
    expect(smtpIletiGonder).not.toHaveBeenCalled();
  });
});

/** Disk %5 boş (KRITIK). */
const dolDisk = (): void => { vi.spyOn(fs.promises, 'statfs').mockResolvedValue({ blocks: 1000, bsize: 4096, bavail: 50 } as never); };
/** 6 saatlik tekrar kısıtının izi sağlıklı bir ölçümle silinir (modül durumu sınamalar arasında kalır). */
const kisitiSifirla = async (): Promise<void> => {
  vi.spyOn(fs.promises, 'statfs').mockResolvedValue({ blocks: 1000, bsize: 4096, bavail: 600 } as never);
  await diskNobetcisi();
};
/** Log budaması ham metinli bir hatayla düşer. */
const budamaHatasi = (): void => {
  vi.spyOn(fs, 'existsSync').mockReturnValue(true);
  vi.spyOn(fs.promises, 'readdir').mockRejectedValue(new Error('ham-budama-metni'));
};

describe('disk nöbetçisi (K3 G8, K4)', () => {
  it('ortam alıcısı: ham budama hatası gövdede VAR; dönüşte alan adı ve kaynak, adres yok', async () => {
    ortam({ ...YEREL, OPS_ALERT_EMAIL: ORTAM_ADRESI });
    dolDisk(); budamaHatasi();
    const r = await diskNobetcisi(true);
    expect(r).toMatchObject({ postaDenendi: true, aliciAlani: ALAN, kaynak: 'ortam' });
    expect(JSON.stringify(r)).not.toContain('@');
    expect(ileti()[0].html).toContain('ham-budama-metni');
  });

  it('yerel kutu: ham budama hatası gövdeye YAZILMAZ (günlükte kalır)', async () => {
    ortam(YEREL);
    dolDisk(); budamaHatasi();
    expect(await diskNobetcisi(true)).toMatchObject({ postaDenendi: true, kaynak: 'yerel-kutu' });
    expect(ileti()[0].alici).toBe(MAGAZA_BILDIRIM_VARSAYILAN_ALICI);
    expect(ileti()[0].html).toContain('Disk TEST');
    expect(ileti()[0].html).not.toMatch(/ham-budama-metni|budama hatası/);
    expect(gunluk.join('\n')).toContain('ham-budama-metni');
  });

  it('gönderim başarısız: `hata` = `posta <neden>`; saatlik iş `posta-reddedildi`', async () => {
    ortam(YEREL);
    await kisitiSifirla();
    dolDisk();
    postaSonucu('baglanti');
    expect(await diskNobetcisi(true)).toMatchObject({ postaDenendi: false, hata: 'posta baglanti' });
    expect(gunluk).toContain('[disk-nobetcisi] posta baglanti');
    await yakalanan.isler.get('7 * * * *')!();
    expect(isDurumu('disk-nobetcisi')).toMatchObject({ sonuc: 'hata', neden: 'posta-reddedildi' });
  });

  it('kapalı kip: posta denenmez, `hata` yok; saatlik iş `atlandi`', async () => {
    ortam({ MAGAZA_BILDIRIM: 'kapali' });
    await kisitiSifirla();
    dolDisk();
    const r = await diskNobetcisi(true);
    expect(r).toMatchObject({ postaDenendi: false, atlandi: 'kapali' });
    expect(r.hata).toBeUndefined();
    await yakalanan.isler.get('7 * * * *')!();
    expect(isDurumu('disk-nobetcisi')).toMatchObject({ sonuc: 'atlandi' });
    expect(smtpIletiGonder).not.toHaveBeenCalled();
  });
});

describe('POST /api/ops/disk-test', () => {
  async function diskTest(): Promise<Record<string, unknown>> {
    ortam({ OPS_SUMMARY_TOKEN: 'sinama-jetonu' });
    const yollar = new Map<string, (q: unknown, s: unknown) => Promise<unknown>>();
    const kaydet = (yol: string, ...z: unknown[]): void => { yollar.set(yol, z[z.length - 1] as (q: unknown, s: unknown) => Promise<unknown>); };
    const gecir = () => (_q: unknown, _s: unknown, n: () => void) => n();
    opsRoutes({ get: kaydet, post: kaydet, put: kaydet, patch: kaydet, delete: kaydet, use: kaydet } as unknown as Express, {
      getAdminDb: () => null as never, requireAuth: gecir(), requireMfaVerified: gecir(), requireSuperAdmin: gecir(), getPgPool: () => null,
    } as unknown as OpsRouteCtx);
    let govde: Record<string, unknown> = {};
    const res = { json(b: Record<string, unknown>) { govde = b; return res; }, status() { return res; } };
    await yollar.get('/api/ops/disk-test')!({ headers: { 'x-ops-token': 'sinama-jetonu' }, query: {}, body: {} }, res);
    expect(govde).not.toHaveProperty('alici');
    expect(JSON.stringify(govde)).not.toContain('@');
    return govde;
  }

  it('gönderildi: success', async () => {
    ortam({ ...YEREL, OPS_ALERT_EMAIL: ORTAM_ADRESI });
    expect(await diskTest()).toMatchObject({ success: true, aliciAlani: ALAN, kaynak: 'ortam' });
  });

  it('kapalı kip: success YANLIŞ, not kapalı olduğunu söyler', async () => {
    ortam({ MAGAZA_BILDIRIM: 'kapali' });
    const g = await diskTest();
    expect(g.success).toBe(false);
    expect(g.not).toContain('MAGAZA_BILDIRIM=kapali');
  });

  it('başarısız: success YANLIŞ, not nedeni söyler', async () => {
    ortam(YEREL);
    postaSonucu('alici-reddi');
    const g = await diskTest();
    expect(g.success).toBe(false);
    expect(g.not).toContain('posta alici-reddi');
  });
});
