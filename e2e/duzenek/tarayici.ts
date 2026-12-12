/**
 * tarayici.ts — `playwright-core` ile gerçek Chromium. Tarayıcı dosya başına BİR kez başlar; her test kendi bağlamını (= temiz
 * depo, temiz önbellek) ve sayfasını açar.
 *
 * Ağ kuralı: yerel olmayan HER istek kesilir ya da yerel sahte yanıtla karşılanır; hiçbiri dışarı çıkmaz. Savunma üç katmanlı:
 *  (1) bağlam düzeyinde `route` (kesilenler listelenir), (2) Chromium'un çözümleyicisi `127.0.0.1` dışında her adı «bulunamadı» yapar
 *  ve `--no-proxy-server` ile ara sunucu kullanılmaz, (3) bağlam düzeyinde dökülen her köken, izinli köken listesiyle karşılaştırılır
 *  (`denetimler.ts`): listede olmayan köken kırmızıdır. Tarayıcının kendi arka plan istekleri sayfa olaylarında görünmez; onlara karşı
 *  güvence (2)'dir.
 */
import fs from 'node:fs';
import path from 'node:path';
import { chromium, type Browser, type BrowserContext, type Page } from 'playwright-core';
import { KOK } from './yollar';

export interface Kullanici { uid: string; email: string; ad: string; belirtec: string }

export interface Konsol { tur: string; metin: string; url: string }
export interface Yanit { durum: number; yontem: string; url: string; yol: string }
export interface Istek { yontem: string; url: string; tur: string }

/** SSE akışı (`/api/db/stream`) izleyicisi: oturma yardımcısı (`oturma.ts`) bunu okur. */
export interface AkisDurumu {
  /** Alınan `init` olayı sayısı (CDP `Network.eventSourceMessageReceived`). */
  initSayisi: number;
  /** Akış isteği başlangıcı, `init` olayı ya da uçuştaki bir istek bitişi: en son etkinlik (ms, `Date.now()`). */
  sonEtkinlik: number;
  /** Uçuştaki SSE-dışı belge / betik / stil / fetch / xhr istekleri (periyodik yoklamalar yalnız buradan geçer). */
  ucustaki: number;
}

export interface E2ESayfa {
  baglam: BrowserContext;
  sayfa: Page;
  yerel: string;
  kesilenler: string[];
  sahteYanitlananlar: string[];
  konsol: Konsol[];
  sayfaHatalari: string[];
  hataYanitlari: Yanit[];
  istekler: Istek[];
  /** Bağlamın başlattığı her isteğin kökeni (yerel + yerel olmayan): dışarı çıkma denemelerinin tam dökümü. */
  kokenler: Map<string, number>;
  basarisizIstekler: string[];
  akis: AkisDurumu;
  kapat: () => Promise<void>;
}

const CONFIG = path.join(KOK, 'firebase-applet-config.json');

export async function tarayiciBaslat(): Promise<Browser> {
  return chromium.launch({
    headless: true,
    args: ['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1', '--no-proxy-server', '--disable-background-networking', '--no-first-run'],
  });
}

export async function sayfaAc(tarayici: Browser, yerelKoken: string, kullanici: Kullanici): Promise<E2ESayfa> {
  // `apiKey` depodaki yapılandırma dosyasından okunur (koda gömülmez); Firebase SDK'sı kalıcı kullanıcıyı bu anahtarla arar.
  const apiKey = (JSON.parse(fs.readFileSync(CONFIG, 'utf8')) as { apiKey: string }).apiKey;
  const baglam = await tarayici.newContext({
    serviceWorkers: 'block', locale: 'tr-TR', timezoneId: 'Europe/Istanbul', viewport: { width: 1440, height: 900 },
  });
  const kesilenler: string[] = []; const sahteYanitlananlar: string[] = [];
  const yerel = new URL(yerelKoken).origin;

  await baglam.route(u => u.origin !== yerel && (u.protocol === 'http:' || u.protocol === 'https:' || u.protocol === 'ws:' || u.protocol === 'wss:'), async route => {
    const q = route.request(); const u = new URL(q.url());
    const etiket = `${q.method()} ${u.origin}${u.pathname}`;
    // `accounts:lookup` 200 ve `localId` kalıcı uid ile AYNI (4xx kalıcı kullanıcıyı siler).
    if (u.hostname === 'identitytoolkit.googleapis.com' && u.pathname.endsWith('/accounts:lookup')) {
      sahteYanitlananlar.push(etiket);
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ kind: 'identitytoolkit#GetAccountInfoResponse', users: [{
        localId: kullanici.uid, email: kullanici.email, emailVerified: true, displayName: kullanici.ad, validSince: '0',
        lastLoginAt: String(Date.now()), createdAt: '1767225600000',
        providerUserInfo: [{ providerId: 'password', federatedId: kullanici.email, email: kullanici.email, rawId: kullanici.email }],
      }] }) });
      return;
    }
    if (u.hostname === 'securetoken.googleapis.com') {
      sahteYanitlananlar.push(etiket);
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({
        access_token: kullanici.belirtec, id_token: kullanici.belirtec, refresh_token: 'e2e-yenileme', expires_in: '3600', token_type: 'Bearer', user_id: kullanici.uid, project_id: 'e2e',
      }) });
      return;
    }
    kesilenler.push(etiket);
    await route.abort('blockedbyclient');
  });

  // Oturum tohumu (tıklama yok): Firebase SDK'sı kalıcı kullanıcıyı açılışta bu anahtardan okur; KVKK onayı oturum deposunda.
  const kayit = {
    uid: kullanici.uid, email: kullanici.email, emailVerified: true, isAnonymous: false, displayName: kullanici.ad,
    providerData: [{ providerId: 'password', uid: kullanici.email, displayName: kullanici.ad, email: kullanici.email, phoneNumber: null, photoURL: null }],
    stsTokenManager: { refreshToken: 'e2e-yenileme', accessToken: kullanici.belirtec, expirationTime: Date.now() + 3600_000 },
    createdAt: '1767225600000', lastLoginAt: String(Date.now()), apiKey, appName: '[DEFAULT]',
  };
  await baglam.addInitScript(({ anahtar, deger }) => {
    try {
      if (!localStorage.getItem(anahtar)) localStorage.setItem(anahtar, deger);
      sessionStorage.setItem('cetpa_kvkk', '1');
    } catch { /* about:blank */ }
  }, { anahtar: `firebase:authUser:${apiKey}:[DEFAULT]`, deger: JSON.stringify(kayit) });

  const sayfa = await baglam.newPage();
  const hataYanitlari: Yanit[] = []; const istekler: Istek[] = []; const kokenler = new Map<string, number>();
  const konsol: Konsol[] = []; const sayfaHatalari: string[] = []; const basarisizIstekler: string[] = [];
  const akis: AkisDurumu = { initSayisi: 0, sonEtkinlik: Date.now(), ucustaki: 0 };
  const sayilir = (tur: string): boolean => ['document', 'script', 'stylesheet', 'fetch', 'xhr'].includes(tur);

  baglam.on('console', m => {
    if (m.type() === 'error' || m.type() === 'warning') konsol.push({ tur: m.type(), metin: m.text(), url: m.location().url });
  });
  sayfa.on('pageerror', e => sayfaHatalari.push(String(e)));
  baglam.on('request', q => {
    const k = new URL(q.url()).origin;
    kokenler.set(k, (kokenler.get(k) ?? 0) + 1);
    istekler.push({ yontem: q.method(), url: q.url(), tur: q.resourceType() });
    if (q.resourceType() === 'eventsource') akis.sonEtkinlik = Date.now();
    else if (sayilir(q.resourceType())) akis.ucustaki += 1;
  });
  const bitti = (q: { resourceType: () => string }): void => {
    if (sayilir(q.resourceType())) { akis.ucustaki = Math.max(0, akis.ucustaki - 1); akis.sonEtkinlik = Date.now(); }
  };
  baglam.on('requestfinished', bitti);
  baglam.on('requestfailed', q => { bitti(q); basarisizIstekler.push(`${q.method()} ${q.url()} — ${q.failure()?.errorText ?? '?'}`); });
  baglam.on('response', r => {
    if (r.status() >= 400) hataYanitlari.push({ durum: r.status(), yontem: r.request().method(), url: r.url(), yol: new URL(r.url()).pathname });
  });

  const cdp = await baglam.newCDPSession(sayfa);
  await cdp.send('Network.enable');
  cdp.on('Network.eventSourceMessageReceived', e => {
    if (e.eventName === 'init') { akis.initSayisi += 1; akis.sonEtkinlik = Date.now(); }
  });

  return {
    baglam, sayfa, yerel, kesilenler, sahteYanitlananlar, konsol, sayfaHatalari, hataYanitlari, istekler, kokenler, basarisizIstekler, akis,
    // Bağlam kapanınca EventSource da kapanır (yeniden bağlanma döngüsü başlamasın diye tarayıcıdan ÖNCE).
    kapat: async () => { await baglam.close(); },
  };
}
