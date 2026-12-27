// @vitest-environment node
/**
 * Deneme kipi ağ boğazları (şartname G1 deneme yalıtımı A3, madde 2–5): Mikro, posta, zamanlanmış işler ve dış istek göndericisi.
 * Her boğaz İKİ yönde: kip `deneme` iken ağ / kitaplık taklidi HİÇ çağrılmaz ve sabit sonuç döner; kip tanımsızken çağrı
 * bugünküyle aynı argümanlarla geçer. Ağa çıkılmaz.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.hoisted(() => {
  for (const ad of Object.keys(process.env)) if (/^(MIKRO|SMTP|MAGAZA)/.test(ad)) delete process.env[ad];
});
const sahte = vi.hoisted(() => ({
  schedule: vi.fn(() => ({ stop() {}, start() {} })),
  sendMail: vi.fn(async () => ({ accepted: ['iletisim@ornek.test'], rejected: [] })),
  verify: vi.fn(async () => true),
}));
vi.mock('node-cron', () => ({ default: { schedule: sahte.schedule } }));
vi.mock('nodemailer', () => ({ createTransport: vi.fn(() => ({ sendMail: sahte.sendMail, verify: sahte.verify, close() {} })) }));

import { createTransport } from 'nodemailer';
import { getMikroToken, mikroPost, mikroTokenCacheMap, MIKRO_API_BASE } from './mikroClient';
import { postaSondasi, postaYapilandirmasi, smtpDogrula, smtpIletiGonder, smtpYapilandirmasi } from './smtpPosta';
import { magazaBildirimKacanlariKuyrukla, magazaRevizeKacanlariKuyrukla, type MagazaBildirimDeps } from './kanal/magazaBildirim';
import { IS_KATALOGU } from './isKatalogu';
import { zamanla } from './zamanla';
import { initOpsWatchdog, type OpsDeps } from './opsWatchdog';
import { DisIstekHatasi, guvenliIstek } from './guvenliDisIstek';
import { disIstekIletisi } from './disIstekIletisi';

const SABIT_ILETI = 'Deneme ortamında dış sisteme istek kapalı.';
const deneme = (): void => { vi.stubEnv('CETPA_KIP', 'deneme'); };
const ag = vi.fn(async (_url: string, _init?: RequestInit) => new Response('{"result":[{"IsError":false}]}', { status: 200 }));

beforeEach(() => {
  vi.stubEnv('CETPA_KIP', undefined);
  vi.stubGlobal('fetch', ag);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.clearAllMocks();
  mikroTokenCacheMap.clear();
});

const KIMLIK = {
  idmEmail: 'deneme@ornek.test', idmPassword: 'uydurma', alias: 'ornek', firmaKodu: '01', calismaYili: '2026',
  apiKey: 'uydurma', kullaniciKodu: 'SRV', sifre: '', firmaNo: 0, subeNo: 0,
};

describe('mikroPost ve belirteç alımı', () => {
  it.each([['StokKaydetV2', true], ['SqlVeriOkuV2', false]] as const)('deneme: %s ağa çıkmaz, sabit sonuç döner', async (yontem, zarf) => {
    deneme();
    await expect(mikroPost(yontem, { x: 1 }, zarf)).resolves.toEqual({
      ok: false, status: 501, data: { result: [{ IsError: true, ErrorMessage: SABIT_ILETI }] }, gonderilmedi: true,
    });
    expect(ag).not.toHaveBeenCalled();
  });

  it('kip tanımsız: aynı adres, yöntem ve gövdeyle gider', async () => {
    await expect(mikroPost('StokKaydetV2', { x: 1 }, true)).resolves.toMatchObject({ ok: true, status: 200 });
    expect(ag).toHaveBeenCalledTimes(1);
    const [url, init] = ag.mock.calls[0];
    expect(url).toBe(`${MIKRO_API_BASE}/StokKaydetV2`);
    expect(init?.method).toBe('POST');
    expect(JSON.parse(String(init?.body))).toMatchObject({ Mikro: { x: 1 } });
  });

  it('deneme: önbellekte geçerli belirteç olsa da verilmez', async () => {
    mikroTokenCacheMap.set(`${KIMLIK.idmEmail}|${KIMLIK.alias}`, { access_token: 'onbellek', expiresAt: Date.now() + 3_600_000 });
    deneme();
    await expect(getMikroToken(KIMLIK)).rejects.toMatchObject({ name: 'DenemeKipiHatasi' });
    expect(ag).not.toHaveBeenCalled();
    vi.stubEnv('CETPA_KIP', undefined);
    await expect(getMikroToken(KIMLIK)).resolves.toBe('onbellek');
    expect(ag).not.toHaveBeenCalled();
  });
});

describe('posta', () => {
  const ILETI = { alici: 'iletisim@ornek.test', konu: 'Konu', metin: 'gövde' };
  beforeEach(() => {
    vi.stubEnv('SMTP_HOST', 'posta.ornek.test');
    vi.stubEnv('SMTP_USER', 'bildirim@ornek.test');
    vi.stubEnv('SMTP_PASS', 'uydurma-parola');
    vi.stubEnv('MAGAZA_BILDIRIM_ALICI', 'iletisim@ornek.test');
  });

  it('deneme: kip kapalı; gönderim, sonda ve doğrulama taşıyıcı kurmaz', async () => {
    deneme();
    await expect(smtpIletiGonder(ILETI)).resolves.toEqual({ ok: false, neden: 'kapali' });
    await expect(postaSondasi(ILETI.alici)).resolves.toEqual({ ok: false, neden: 'kapali' });
    await expect(smtpDogrula()).resolves.toEqual({ ok: false, yapilandirilmamis: true });
    expect(smtpYapilandirmasi()).toEqual({ tamam: false, eksik: [], kip: 'kapali' });
    expect(postaYapilandirmasi()).toEqual({ tamam: false, eksik: [], kip: 'kapali' });
    expect(createTransport).not.toHaveBeenCalled();
  });

  it('kip tanımsız: aynı yapılandırmayla taşıyıcı kurulur ve gönderilir', async () => {
    await expect(smtpIletiGonder(ILETI)).resolves.toEqual({ ok: true });
    expect(createTransport).toHaveBeenCalledTimes(1);
    expect(createTransport).toHaveBeenCalledWith(expect.objectContaining({ host: 'posta.ornek.test' }));
    expect(sahte.sendMail).toHaveBeenCalledTimes(1);
  });

  const supurmeler = [['ilk bildirim', magazaBildirimKacanlariKuyrukla], ['revize', magazaRevizeKacanlariKuyrukla]] as const;
  const duzenek = () => {
    const query = vi.fn(async () => ({ rows: [] }));
    const send = vi.fn(async () => 'is');
    const D: MagazaBildirimDeps = { getPgPool: () => ({ query }), broadcastDocChange: vi.fn() };
    return { D, query, send };
  };

  it.each(supurmeler)('deneme: kaçan %s süpürmesi satır sahiplenmez, kuyruğa almaz', async (_ad, supur) => {
    deneme();
    const d = duzenek();
    await expect(supur(d.D, () => ({ send: d.send }))).resolves.toEqual({ alinan: 0, kuyrukta: 0, neden: 'yapilandirma' });
    expect(d.query).not.toHaveBeenCalled();
    expect(d.send).not.toHaveBeenCalled();
    expect(createTransport).not.toHaveBeenCalled();
  });

  it.each(supurmeler)('kip tanımsız: kaçan %s süpürmesi sondadan sonra sorgular', async (_ad, supur) => {
    const d = duzenek();
    await expect(supur(d.D, () => ({ send: d.send }))).resolves.toEqual({ alinan: 0, kuyrukta: 0 });
    expect(sahte.verify).toHaveBeenCalledTimes(1);
    expect(d.query).toHaveBeenCalledTimes(1);
  });
});

describe('zamanlanmış işler', () => {
  const etkinler = (): string[] => IS_KATALOGU.filter(i => i.etkin()).map(i => i.ad);
  beforeEach(() => {
    vi.stubEnv('MIKRO_CRON_SYNC', 'true');
    vi.stubEnv('WEEKLY_REPORT_ENABLED', 'true');
  });

  it('deneme: bayraklar açık olsa da hiçbir iş etkin değil', () => {
    deneme();
    expect(etkinler()).toEqual([]);
  });

  it('kip tanımsız: bayraklar açıkken sekiz iş de etkin', () => {
    expect(etkinler()).toEqual(IS_KATALOGU.map(i => i.ad));
  });

  it('deneme: zamanla zamanlayıcıyı çağırmaz, null döner', () => {
    deneme();
    expect(zamanla('7 * * * *', () => {})).toBeNull();
    expect(sahte.schedule).not.toHaveBeenCalled();
  });

  it('kip tanımsız: zamanla ifadeyi İstanbul takvimiyle geçer', () => {
    const is = () => {};
    expect(zamanla('7 * * * *', is)).not.toBeNull();
    expect(sahte.schedule).toHaveBeenCalledWith('7 * * * *', is, { timezone: 'Europe/Istanbul' });
  });

  it.each([['deneme', 0, 0], [undefined, 1, 2]] as const)('bekçi başlatma, kip %s: açılış disk zamanlayıcısı %i, cron kaydı %i', (kip, zamanlayici, kayit) => {
    vi.stubEnv('CETPA_KIP', kip);
    vi.useFakeTimers();
    initOpsWatchdog({} as OpsDeps);
    expect(vi.getTimerCount()).toBe(zamanlayici);
    expect(sahte.schedule).toHaveBeenCalledTimes(kayit);
    vi.clearAllTimers();
  });
});

describe('dış istek göndericisi', () => {
  const secenek = { yontem: 'GET', sureSiniriMs: 1000, enCokYanitBayt: 0 } as const;
  const bagimlilik = () => ({
    cozumle: vi.fn(async () => [{ address: '93.184.216.34', family: 4 }]),
    istek: vi.fn(() => { throw new Error('sahte istek'); }),
  });

  it.each(['https://ornek.example/x', 'gecersiz adres'])('deneme: %s → `kip`; ne çözücü ne istek çağrılır', async (url) => {
    deneme();
    const b = bagimlilik();
    const hata: unknown = await guvenliIstek(url, secenek, b).catch((e: unknown) => e);
    expect(hata).toBeInstanceOf(DisIstekHatasi);
    expect(hata).toMatchObject({ neden: 'kip' });
    expect(b.istek).not.toHaveBeenCalled();
    expect(b.cozumle).not.toHaveBeenCalled();
    expect(disIstekIletisi('kip')).toBe('Deneme ortamında dış istek kapalı.');
  });

  it('kip tanımsız: istek aynı protokol, adres ve yöntemle kurulur', async () => {
    const b = bagimlilik();
    await expect(guvenliIstek('https://ornek.example/x', secenek, b)).rejects.toMatchObject({ neden: 'baglanti' });
    expect(b.istek).toHaveBeenCalledWith('https:', new URL('https://ornek.example/x'), expect.objectContaining({ method: 'GET' }), expect.any(Function));
  });
});
