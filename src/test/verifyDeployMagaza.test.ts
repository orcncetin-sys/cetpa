// @vitest-environment node
/**
 * scripts/verify-deploy.sh `post` — mağaza dilim 2a sondaları UÇTAN UCA (şartname § 7 «Yayın sonrası sondalar» 1-9) +
 * dilim 2b sondaları (§ 10.8 «Sondalar»: üç yeni ERP ucu iki listede, `bildirim-gonder?tur=revize`, panel silme ucu) +
 * «yeni sürüm» sondası (9; `.wf/SARTNAME-yeni-surum-bildirimi.md` S2) — aynı düzeneği kullandığı için bu dosyada. +
 * müşteri / bayi ekranı sondaları (2026-10-21, `.wf/SARTNAME-musteri-siparislerim.md` H19: ERP köprüsünün iki ucu, `/api/magaza/bayi/*`
 * alt zinciri panel sondalarıyla AYNI kalıpla, ön uçuş, kökensiz POST) + bayi onay sayfasının istemci paketi sondası (`/magaza-bayi-baglan`,
 * H16: 8. adımda panel yolunun yanında, aynı ana betikte).
 *
 * Betiğin `post` kipi GERÇEKTEN koşturulur (`bash scripts/verify-deploy.sh post`); `BASE_URL` bu dosyanın açtığı YEREL bir
 * sunucuyu gösterir (`listen(0)`), `gh` ve `git` PATH'e konan sahteleriyle değiştirilir. Canlıya / GitHub'a istek YOK.
 * Sahte sunucu senaryoya göre yanıt verir: sağlıklı dilim 2b, dilim 2a (2b yayınlanmamış), dilim 1 (2a hiç yayınlanmamış),
 * site paneli yapılandırılmamış, tekil arızalar. Sınanan şey sondanın AYIRT EDİCİLİĞİDİR: doğru sunucuda PASS, her arıza biçiminde
 * FAIL ve doğru teşhis (yanlış PASS = canlıda görülmeyen arıza; bu betik «yayın sağlıklı» hükmünün tek kanıtıdır).
 *
 * İkinci yarı kaynak çitleridir: sondaların hiçbiri kimlik / çerez taşımaz (oturum açmaz, kayıt yazmaz), ERP uçları iki
 * listede de (bozuk JSON + geçerli JSON) aynıdır, oturum sondasının gövdesi rota şemasına uyar (ret şemadan gelmez).
 * Takip ve talep sondalarının gövdeleri rota testinde kilitlidir (src/server/routes/magazaRoutes.test.ts).
 */
import { describe, it, expect, afterEach, beforeAll, afterAll } from 'vitest';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { mkdtempSync, writeFileSync, readFileSync, chmodSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, delimiter, dirname, resolve } from 'node:path';
import { kaynakDosyalari, kodSatirlari, gorece, SRC_KOK } from './kaynakTarama';
import { MAGAZA_PANEL_43_DESENI, MAGAZA_TALEP_KIMLIK_DESENI } from '../lib/magazaTalep';
import { PanelOturumGovdesi } from '../server/schemas';

const KOK = join(__dirname, '..', '..');
const BETIK = join(KOK, 'scripts', 'verify-deploy.sh');
const KOKEN = 'https://www.cetpa.com.tr';
const KIMLIK = 'mt-00000000000000000000000000000000';
const ERP_UCLARI = [
  '/api/magaza-panel/yetki-kodu',
  `/api/magaza-talepleri/${KIMLIK}/durum`,
  `/api/magaza-talepleri/${KIMLIK}/kalem-teslim`,
  `/api/magaza-talepleri/${KIMLIK}/bildirim-gonder`,
  // Dilim 2b (§ 10.3): elle talep, içerik düzenleme, yumuşak silme / geri alma.
  '/api/magaza-talepleri',
  `/api/magaza-talepleri/${KIMLIK}/icerik`,
  `/api/magaza-talepleri/${KIMLIK}/sil`,
  // Müşteri / bayi ekranının ERP köprüsü (2026-10-21, H19): yetki kodu.
  '/api/magaza-bayi/yetki-kodu',
];
/** Dilim 2b'nin üç yeni ERP ucu (2a sunucusunda YOK). */
const ERP_UCLARI_2B = ERP_UCLARI.slice(4, 7);
/** Bayi köprüsünün POST ucu ve firma okuma ucu (GET; gövdesiz, POST listelerinde DEĞİL). */
const BAYI_YETKI_UCU = ERP_UCLARI[7];
const BAYI_HESAP_UCU = '/api/magaza-bayi/hesap';
/** Firma kimliği ucu (GET; kimliksiz 401). */
const FIRMA_KIMLIGI_UCU = '/api/firma-kimligi';
/** Banka ekstresi uçları (kimliksiz 401): içe aktarma ve tünelli geri alma. */
const EKSTRE_UCU = '/api/banka/ekstre-ice-aktar';
const EKSTRE_PARTI_UCU = '/api/banka/ekstre-partisi/00000000-0000-4000-8000-000000000000';
/** Fatura ödeme durumu ucu (GET; kimliksiz 401). */
const ODEME_DURUMU_UCU = '/api/muhasebe/fatura-odeme-durumu';
/** Fatura ödeme ayrıntısı ucu (GET; kimliksiz 401). */
const ODEME_AYRINTI_UCU = '/api/muhasebe/fatura-odeme-ayrinti';
/** Dönem kâr / zarar ucu (GET; kimliksiz 401). */
const KAR_ZARAR_UCU = '/api/reports/donem-kar-zarar';
/** Satın alma harcaması ucu (GET; kimliksiz 401). */
const HARCAMA_UCU = '/api/reports/satin-alma-harcamasi';
/** Sipariş kârları ucu (GET; kimliksiz 401). */
const SIPARIS_KAR_UCU = '/api/reports/siparis-karlari';
/** Masraf faturalarının KDV'si ucu (GET; kimliksiz 401). */
const MASRAF_KDV_UCU = '/api/reports/masraf-kdv';
/** Tahsilat makbuzu ve makbuz ekleri uçları (kimliksiz 401). Son ikisi aynı yol: okuma GET, yazma TÜNELLİ PUT. */
const MAKBUZ_BASIM_UCU = '/api/muhasebe/tahsilat-makbuzu/basim';
const MAKBUZ_ONIZLEME_UCU = '/api/muhasebe/tahsilat-makbuzu/onizleme';
const MAKBUZ_VER_UCU = '/api/muhasebe/tahsilat-makbuzu/ver';
const MAKBUZ_EKLERI_UCU = '/api/firma-kimligi/makbuz-ekleri';
const MAKBUZ_GET_UCLARI = [MAKBUZ_BASIM_UCU, MAKBUZ_ONIZLEME_UCU, MAKBUZ_EKLERI_UCU];
/** Onay talebi uçları (kimliksiz 401): liste (GET), talep açma ve karar (POST). Karar kimliği sabit ve karşılıksızdır. */
const ONAY_LISTE_UCU = '/api/onay/talepler';
const ONAY_TALEP_UCU = '/api/onay/talep';
const ONAY_KARAR_UCU = '/api/onay/00000000-0000-4000-8000-000000000000/karar';
const ONAY_SONDALARI = [`GET ${ONAY_LISTE_UCU}`, `POST ${ONAY_TALEP_UCU}`, `POST ${ONAY_KARAR_UCU}`];
/** Satın alma siparişi uçları (kimliksiz 401; üçü de POST). Kimlik sabit ve karşılıksızdır. */
const SATIN_ALMA_AC_UCU = '/api/satin-alma/siparis';
const SATIN_ALMA_GUNCELLE_UCU = '/api/satin-alma/siparis/00000000-0000-4000-8000-000000000000';
const SATIN_ALMA_DURUM_UCU = '/api/satin-alma/siparis/00000000-0000-4000-8000-000000000000/durum';
const SATIN_ALMA_UCLARI = [SATIN_ALMA_AC_UCU, SATIN_ALMA_GUNCELLE_UCU, SATIN_ALMA_DURUM_UCU];
/** Belirteçsiz 401 beklenen bayi sondaları (H19; panel kalıbı). */
const BAYI_SONDALARI = ['hesap özeti', 'liste', 'oturum', 'çıkış'];
/** `bildirim-gonder` ucunun sorgu dizeli varyantı (2b): kimliksiz `{}` → 401 (400 = `tur` kapıdan önce ayrıştırılıyor). */
const REVIZE_UCU = `/api/magaza-talepleri/${KIMLIK}/bildirim-gonder?tur=revize`;
/** Belirteçsiz 401 beklenen panel sondaları (son ad dilim 2b). */
const PANEL_SONDALARI = ['liste', 'oturum', 'kalem teslim', 'etiket basıldı', 'silme'];
/** Tarayıcı hata bildirimi (YY-1.1): yazan uç ve Yönetici kartının okuma ucu (betik adım 4e + BODY_PROBES). */
const HATA_BILDIRIM_UCU = '/api/istemci-hatasi';
const HATA_OKUMA_UCU = '/api/istemci-hatalari';
/** Mikro rota kaydedicisi sondaları (YY-2.3, betik adım 4f): grup, yöntem, yol ve sağlıklı sunucunun kimliksiz yanıtı. */
const MIKRO_SONDALARI: ReadonlyArray<{ grup: string; yontem: 'GET' | 'POST'; yol: string; kabul: number[] }> = [
  { grup: 'tani', yontem: 'GET', yol: '/api/mikro/matrah-tani', kabul: [401, 403] },
  { grup: 'okuma', yontem: 'GET', yol: '/api/mikro/status', kabul: [401] },
  { grup: 'sql-ice-aktarma', yontem: 'POST', yol: '/api/mikro/import/siparis', kabul: [401] },
  { grup: 'tam-ice-aktarma', yontem: 'POST', yol: '/api/mikro/import/stok', kabul: [401] },
  { grup: 'pull', yontem: 'POST', yol: '/api/mikro/pull/mizan', kabul: [401] },
  { grup: 'e-belge', yontem: 'POST', yol: '/api/mikro/ebelge/gelen', kabul: [401] },
  { grup: 'yazan', yontem: 'POST', yol: '/api/mikro/fatura/kaydet', kabul: [401] },
];
const TAKIP_GOVDESI = '{"no":"T000000-AAAA","telefon":"0000000000"}';
const ANA_BETIK = '/assets/index-AbC_12-x9.js';
/** «Yeni sürüm» sondası (9): yayındaki paketin kimliği — index.html meta'sı ve `GET /api/surum` aynı değeri taşır. */
const SURUM = '0123456789abcdef';
const ANA_SAYFA = `<!doctype html><html><head><script type="module" crossorigin src="${ANA_BETIK}"></script><meta name="cetpa-surum" content="${SURUM}"></head><body></body></html>`;

// ── Sahte gh / git: `post` kipinin CI ve aralık adımları yeşil geçsin (o adımların kendi testi verifyDeployCi.test.ts) ──
const HEDEF = 'aaaaaaa1111111111111111111111111111111aa';
const SAHTE_GIT = `#!/bin/sh
case "$1" in
  ls-remote) printf '%s\\trefs/heads/main\\n' "${HEDEF}" ;;
  rev-parse) echo "${HEDEF}" ;;
esac
exit 0
`;
const SAHTE_GH = `#!/bin/sh
if [ "$1" = run ] && [ "$2" = list ]; then echo 700; exit 0; fi
if [ "$1" = run ] && [ "$2" = watch ]; then exit 0; fi
if [ "$1" = run ] && [ "$2" = view ]; then
  case "$*" in *startedAt*) date -u +%Y-%m-%dT%H:%M:%SZ ;; *) echo success ;; esac
  exit 0
fi
exit 2
`;

// ── Sahte sunucu ──────────────────────────────────────────────────────────────────────────────────────────────────────
interface Istek { yontem: string; yol: string; basliklar: IncomingMessage['headers']; govde: string }
interface Yanit { kod: number; govde?: string; basliklar?: Record<string, string> }
/** Senaryo: `null` dönerse sağlıklı dilim 2a yanıtı verilir. */
type Senaryo = (i: Istek) => Yanit | null;

const json = (kod: number, nesne: unknown, basliklar: Record<string, string> = {}): Yanit =>
  ({ kod, govde: JSON.stringify(nesne), basliklar: { 'content-type': 'application/json; charset=utf-8', ...basliklar } });
const jsonMu = (metin: string): boolean => { try { JSON.parse(metin); return true; } catch { return false; } };

let kalanHak = 290;
/** Sağlıklı dilim 2b sunucusunun dışarıdan görünen davranışı (şartname § 4 kayıt sırası ve yanıt tablosu; § 10.3 yeni uçlar). */
function saglikli(i: Istek): Yanit {
  const koken = i.basliklar.origin;
  const izinli = koken === KOKEN;
  if (i.yol === '/api/health') return json(200, { status: 'ok', postgres: true, uptime: 5 }, { 'ratelimit-remaining': String(kalanHak--) });
  if (i.yol === '/api/ops/runtime') return json(401, { error: 'Invalid or expired token.' });
  if (i.yol === '/') return { kod: 200, govde: ANA_SAYFA, basliklar: { 'content-type': 'text/html; charset=utf-8' } };
  if (i.yol === ANA_BETIK) return { kod: 200, govde: 'const yollar=["/siparisler","/magaza-panel-baglan","/magaza-bayi-baglan"],s="/api/surum";export{yollar,s};', basliklar: { 'content-type': 'text/javascript' } };
  if (i.yol === '/api/surum' && i.yontem === 'GET') return json(200, { surum: SURUM }, { 'cache-control': 'no-store' });
  // Bayi alt zinciri (H19): panelle aynı biçim — köken kapısı (kendi başlıkları) → [oturum] → belirteç kapısı (her şeye 401).
  if (i.yol.startsWith('/api/magaza/bayi/')) {
    if (!izinli) return json(403, { ok: false });
    const cors = { 'access-control-allow-origin': KOKEN, 'cache-control': 'no-store' };
    if (i.yontem === 'OPTIONS') return { kod: 204, basliklar: { ...cors, 'access-control-allow-methods': 'GET, POST', 'access-control-allow-headers': 'Authorization, Content-Type', 'access-control-max-age': '600' } };
    return json(401, { ok: false }, cors);
  }
  // Bayi onay sayfasının firma okuma ucu (ERP kökeni, GET): kimlik kapısı arkasında.
  if (i.yol === BAYI_HESAP_UCU && i.yontem === 'GET') return json(401, { error: 'Missing Authorization header.' });
  if (i.yol === FIRMA_KIMLIGI_UCU && i.yontem === 'GET') return json(401, { error: 'Missing Authorization header.' });
  if (i.yol === ODEME_DURUMU_UCU && i.yontem === 'GET') return json(401, { error: 'Missing Authorization header.' });
  if (i.yol === ODEME_AYRINTI_UCU && i.yontem === 'GET') return json(401, { error: 'Missing Authorization header.' });
  if (i.yol === KAR_ZARAR_UCU && i.yontem === 'GET') return json(401, { error: 'Missing Authorization header.' });
  if (i.yol === HARCAMA_UCU && i.yontem === 'GET') return json(401, { error: 'Missing Authorization header.' });
  if (i.yol === SIPARIS_KAR_UCU && i.yontem === 'GET') return json(401, { error: 'Missing Authorization header.' });
  if (i.yol === MASRAF_KDV_UCU && i.yontem === 'GET') return json(401, { error: 'Missing Authorization header.' });
  if (i.yol === ONAY_LISTE_UCU && i.yontem === 'GET') return json(401, { error: 'Missing Authorization header.' });
  if (MAKBUZ_GET_UCLARI.includes(i.yol) && i.yontem === 'GET') return json(401, { error: 'Missing Authorization header.' });
  // Site paneli alt zinciri: köken kapısı (kendi başlıkları) → [oturum] → belirteç kapısı (her şeye 401).
  if (i.yol.startsWith('/api/magaza/panel/')) {
    if (!izinli) return json(403, { ok: false });
    const cors = { 'access-control-allow-origin': KOKEN, 'cache-control': 'no-store' };
    if (i.yontem === 'OPTIONS') return { kod: 204, basliklar: { ...cors, 'access-control-allow-methods': 'GET, POST', 'access-control-allow-headers': 'Authorization, Content-Type', 'access-control-max-age': '600' } };
    return json(401, { ok: false }, cors);
  }
  // Dış zincir (kimliksiz): köken kapısı → gövde → rota.
  if (i.yol.startsWith('/api/magaza/')) {
    if (!izinli) return json(403, { ok: false });
    const cors = { 'access-control-allow-origin': KOKEN };
    if (i.yontem === 'OPTIONS') return { kod: 204, basliklar: { ...cors, 'access-control-allow-methods': 'POST', 'access-control-allow-headers': 'Content-Type' } };
    if (!jsonMu(i.govde)) return json(400, { ok: false }, cors);
    if (i.yol === '/api/magaza/siparis-durumu') return json(404, { ok: false, kod: 'bulunamadi' }, { ...cors, 'cache-control': 'no-store' });
    if (i.yol === '/api/magaza/siparis-talebi') return json(400, { ok: false }, cors);   // sonda gövdesi: telefonda 10 rakam yok
    return json(404, { ok: false }, cors);
  }
  // Tarayıcı hata bildirimi (YY-1.1): uca özel 16 KB ayrıştırıcı kimlikten ÖNCE → bozuk JSON 400; geçerli JSON kimliksiz → 401. Okuma ucu kimliksiz 401.
  if (i.yontem === 'POST' && i.yol === HATA_BILDIRIM_UCU) return jsonMu(i.govde) ? json(401, { error: 'Missing Authorization header.' }) : json(400, { error: 'Gövde JSON olarak okunamadı.' });
  if (i.yontem === 'GET' && i.yol === HATA_OKUMA_UCU) return json(401, { error: 'Missing Authorization header.' });
  // Mikro rota kaydedicileri (YY-2.3): kimliksiz POST (geçerli JSON) ve GET → 401 (kimlik kapısı; tanı ucu jetonsuz 401).
  if (MIKRO_SONDALARI.some(m => m.yontem === i.yontem && m.yol === i.yol)) return json(401, { error: 'Missing Authorization header.' });
  // ERP kökeni: genel gövde ayrıştırıcı rotadan ÖNCE; kayıtlı rota kimliksiz isteğe 401 verir.
  if (i.yontem === 'POST' && i.yol.startsWith('/api/')) {
    if (!jsonMu(i.govde)) return json(400, { error: 'bozuk JSON' });
    // Banka ekstresi: içe aktarma kimliksiz 401; geri alma yalnız TÜNELLİ istekte rotaya düşer (POST + X-Cetpa-Method).
    if (i.yol === EKSTRE_UCU) return json(401, { error: 'Missing Authorization header.' });
    if (i.yol === ONAY_TALEP_UCU || i.yol === ONAY_KARAR_UCU) return json(401, { error: 'Missing Authorization header.' });
    if (i.yol === MAKBUZ_VER_UCU) return json(401, { error: 'Missing Authorization header.' });
    if (i.yol === MAKBUZ_EKLERI_UCU && i.basliklar['x-cetpa-method'] === 'PUT') return json(401, { error: 'Missing Authorization header.' });
    if (SATIN_ALMA_UCLARI.includes(i.yol)) return json(401, { error: 'Missing Authorization header.' });
    if (i.yol === EKSTRE_PARTI_UCU && i.basliklar['x-cetpa-method'] === 'DELETE') return json(401, { error: 'Missing Authorization header.' });
    // Kimlik kapısı sorgu dizesinden ÖNCE: `?tur=revize` varyantı da 401.
    if (ERP_UCLARI.includes(i.yol) || i.yol === REVIZE_UCU) return json(401, { error: 'Missing Authorization header.' });
    return json(404, { error: 'yok' });
  }
  return { kod: 404, govde: 'yok' };
}

let sunucu: Server;
let taban = '';
let senaryo: Senaryo = () => null;
const istekler: Istek[] = [];

beforeAll(async () => {
  sunucu = createServer((req: IncomingMessage, res: ServerResponse) => {
    const parcalar: Buffer[] = [];
    req.on('data', (p: Buffer) => parcalar.push(p));
    req.on('end', () => {
      const i: Istek = { yontem: req.method ?? '', yol: req.url ?? '', basliklar: req.headers, govde: Buffer.concat(parcalar).toString('utf8') };
      istekler.push(i);
      const y = senaryo(i) ?? saglikli(i);
      res.writeHead(y.kod, y.basliklar ?? {});
      res.end(y.govde ?? '');
    });
  });
  await new Promise<void>(coz => sunucu.listen(0, '127.0.0.1', coz));
  taban = `http://127.0.0.1:${(sunucu.address() as AddressInfo).port}`;
});
afterAll(async () => { await new Promise<void>(coz => sunucu.close(() => coz())); });

const gecici: string[] = [];
afterEach(() => { for (const d of gecici.splice(0)) rmSync(d, { recursive: true, force: true }); });

interface Kosu { kod: number | null; cikti: string; pass: string[]; fail: string[] }

/** `post` kipini yerel sunucuya karşı koşturur (eşzamansız: sunucu AYNI süreçte yanıt verir). */
async function post(s: Senaryo = () => null): Promise<Kosu> {
  senaryo = s;
  istekler.length = 0;
  kalanHak = 290;
  const dizin = mkdtempSync(join(tmpdir(), 'vd-mg-'));
  gecici.push(dizin);
  for (const [ad, govde] of [['gh', SAHTE_GH], ['git', SAHTE_GIT]] as const) {
    writeFileSync(join(dizin, ad), govde);
    chmodSync(join(dizin, ad), 0o755);
  }
  const cikti = await new Promise<{ kod: number | null; metin: string }>((coz, ret) => {
    const surec = spawn('bash', [BETIK, 'post'], {
      env: {
        ...process.env, PATH: `${dizin}${delimiter}${process.env.PATH ?? ''}`, BASE_URL: taban, TMPDIR: dizin,
        MAGAZA_KOKEN: KOKEN, CI_ARAMA_DENEME: '2', CI_ARAMA_ARALIK: '0', VERIFY_BODY_PROBE: '',
      },
    });
    let metin = '';
    surec.stdout.on('data', (p: Buffer) => { metin += p.toString('utf8'); });
    surec.stderr.on('data', (p: Buffer) => { metin += p.toString('utf8'); });
    surec.on('error', ret);
    surec.on('close', kod => coz({ kod, metin }));
  });
  const satirlar = cikti.metin.split('\n');
  return { kod: cikti.kod, cikti: cikti.metin, pass: satirlar.filter(l => l.startsWith('PASS  ')), fail: satirlar.filter(l => l.startsWith('FAIL  ')) };
}

const iceren = (satirlar: string[], ...parcalar: string[]): string[] => satirlar.filter(l => parcalar.every(p => l.includes(p)));
const magazaIstekleri = (): Istek[] => istekler.filter(i => /^\/api\/magaza(-panel|-talepleri|-bayi)?(\/|$)/.test(i.yol));
const sirali = (liste: string[]): string[] => [...liste].sort();

// Betik bash ister; Windows'ta (yayın sunucusu) koşulmaz — CI derleme işi ubuntu'da koşturur.
describe.skipIf(process.platform === 'win32')('verify-deploy.sh post — mağaza dilim 2a + 2b sondaları (yerel sunucuya karşı, uçtan uca)', { timeout: 60_000 }, () => {
  it('sağlıklı dilim 2b sunucusu: bütün sondalar PASS, çıkış kodu 0; her sonda kendi satırını yazar (2a\'nın dokuzu + 2b: üç ERP ucu, `?tur=revize`, panel silme)', async () => {
    const k = await post();
    expect(k.fail, k.cikti).toEqual([]);
    expect(k.kod).toBe(0);
    expect(k.cikti).toContain('== verify-deploy post: TUM KONTROLLER GECTI ==');
    // 1 takip · 2 / 5 / 8 / 9 panel (belirteçsiz 401) · 3 panel ön uçuşu · 4 dış zincir ön uçuşu · 6 ERP uçları (iki yol) · 7 istemci derlemesi
    expect(iceren(k.pass, 'takip ucu', '404 bulunamadi')).toHaveLength(1);
    expect(iceren(k.pass, 'site paneli liste', '401')).toHaveLength(1);
    expect(iceren(k.pass, 'site paneli oturum', '401')).toHaveLength(1);
    expect(iceren(k.pass, 'site paneli kalem teslim', '401')).toHaveLength(1);
    expect(iceren(k.pass, 'site paneli etiket basıldı', '401')).toHaveLength(1);
    expect(iceren(k.pass, 'site paneli silme', '401')).toHaveLength(1);                       // dilim 2b
    expect(iceren(k.pass, 'site paneli ön uçuşu', 'Allow-Methods GET', 'Allow-Headers Authorization')).toHaveLength(1);
    expect(iceren(k.pass, 'dış zinciri ön uçuşu', 'Authorization TAŞIMIYOR')).toHaveLength(1);
    for (const uc of ERP_UCLARI) {
      expect(iceren(k.pass, 'gövde ayrıştırma zincirde', `${uc} (bozuk JSON -> 400)`), uc).toHaveLength(1);
      expect(iceren(k.pass, 'mağaza ERP ucu kayıtlı', `${uc} (kimliksiz {} -> 401)`), uc).toHaveLength(1);
    }
    expect(ERP_UCLARI).toHaveLength(8);
    // Müşteri / bayi ekranı (H19): ERP köprüsünün GET ucu, dört belirteçsiz sonda, ön uçuş, kökensiz POST.
    expect(iceren(k.pass, 'bayi ERP ucu kayıtlı', `GET ${BAYI_HESAP_UCU} (kimliksiz -> 401)`)).toHaveLength(1);
    for (const ad of BAYI_SONDALARI) expect(iceren(k.pass, `site bayi ekranı ${ad}`, ': 401'), ad).toHaveLength(1);
    expect(iceren(k.pass, 'site bayi ekranı ön uçuşu', 'Allow-Methods GET', 'Allow-Headers Authorization')).toHaveLength(1);
    expect(iceren(k.pass, 'site bayi ekranı köken kapısı', 'kökensiz POST -> 403')).toHaveLength(1);
    // Panel çıktısı ortak işleve geçince DEĞİŞMEDİ («site paneli <ad>: <kod>»).
    expect(k.pass.filter(l => l.startsWith('PASS  site paneli ')).map(l => l.replace(/^PASS  /, '')).slice(0, 5)).toEqual([
      'site paneli liste (belirteçsiz): 401', 'site paneli oturum (geçersiz kod): 401', 'site paneli kalem teslim (belirteçsiz): 401',
      'site paneli etiket basıldı (belirteçsiz): 401', 'site paneli silme (belirteçsiz): 401',
    ]);
    // Dilim 2b: sorgu dizeli varyant AYRI sondadır (kendi satırı, kendi teşhisi).
    expect(iceren(k.pass, 'revize bildirimi kimlik kapısı arkasında', `${REVIZE_UCU} (kimliksiz {} -> 401)`)).toHaveLength(1);
    expect(iceren(k.pass, 'istemci derlemesi', ANA_BETIK, '/magaza-panel-baglan')).toHaveLength(1);
    expect(iceren(k.pass, 'istemci derlemesi bayi ekranı onay sayfasının yolunu taşıyor', ANA_BETIK, '/magaza-bayi-baglan')).toHaveLength(1);   // H16
    expect(iceren(k.pass, 'fatura ödeme durumu ucu kayıtlı', `GET ${ODEME_DURUMU_UCU} (kimliksiz -> 401)`), k.cikti).toHaveLength(1);
    expect(iceren(k.pass, 'fatura ödeme ayrıntısı ucu kayıtlı', `GET ${ODEME_AYRINTI_UCU} (kimliksiz -> 401)`), k.cikti).toHaveLength(1);
    expect(iceren(k.pass, 'dönem kâr / zarar ucu kayıtlı', `GET ${KAR_ZARAR_UCU} (kimliksiz -> 401)`), k.cikti).toHaveLength(1);
    expect(iceren(k.pass, 'satın alma harcaması ucu kayıtlı', `GET ${HARCAMA_UCU} (kimliksiz -> 401)`), k.cikti).toHaveLength(1);
    expect(iceren(k.pass, 'sipariş kârları ucu kayıtlı', `GET ${SIPARIS_KAR_UCU} (kimliksiz -> 401)`), k.cikti).toHaveLength(1);
    expect(iceren(k.pass, 'masraf KDV ucu kayıtlı', `GET ${MASRAF_KDV_UCU} (kimliksiz -> 401)`), k.cikti).toHaveLength(1);
  });

  it('sondalar canlıya YAZMAZ: hiçbir mağaza / panel / ERP isteği kimlik, belirteç ya da çerez taşımaz; gövdeler sabittir; istek kümesi kapalıdır', async () => {
    await post();
    const m = magazaIstekleri();
    for (const i of m) {
      expect(i.basliklar.authorization, `${i.yontem} ${i.yol}`).toBeUndefined();
      expect(i.basliklar.cookie, `${i.yontem} ${i.yol}`).toBeUndefined();
      expect(i.basliklar['x-ops-token'], `${i.yontem} ${i.yol}`).toBeUndefined();
    }
    // Kimlik taşıyan TEK istek auth zinciri sondasıdır ve taşıdığı belirteç bilerek GEÇERSİZDİR.
    expect([...new Set(istekler.filter(i => i.basliklar.authorization !== undefined).map(i => `${i.yol} ${String(i.basliklar.authorization)}`))])
      .toEqual(['/api/ops/runtime Bearer gecersiz.token.degeri']);
    // Masraf KDV sondası tek GET'tir (mağaza süzgecinin dışındadır, aşağıdaki kümede görünmez).
    expect(istekler.filter(i => i.yol.startsWith(MASRAF_KDV_UCU)).map(i => `${i.yontem} ${i.yol} ${i.govde}`)).toEqual([`GET ${MASRAF_KDV_UCU} `]);
    // İstek kümesi (yöntem + yol + gövde), sıradan bağımsız: yeni bir sonda eklenirse burada görünür.
    expect(sirali(m.map(i => `${i.yontem} ${i.yol} ${i.govde}`))).toEqual(sirali([
      // dilim 1 (dört sonda)
      'OPTIONS /api/magaza/siparis-talebi ',
      'POST /api/magaza/siparis-talebi {}',
      'POST /api/magaza/siparis-talebi {',
      'POST /api/magaza/siparis-talebi {"no":"T000000-AAAA","musteri":{"ad":"sonda","telefon":"0"},"kalemler":[{"ad":"sonda","adet":1}]}',
      // dilim 2a
      `POST /api/magaza/siparis-durumu ${TAKIP_GOVDESI}`,
      'GET /api/magaza/panel/siparisler ',
      `POST /api/magaza/panel/oturum {"kod":"${'A'.repeat(43)}","dogrulayici":"${'A'.repeat(43)}"}`,
      `POST /api/magaza/panel/siparisler/${KIMLIK}/kalem-teslim {}`,
      `POST /api/magaza/panel/siparisler/${KIMLIK}/etiket-basildi {}`,
      // dilim 2b: panel silme ucu (belirteçsiz) + `bildirim-gonder?tur=revize` (kimliksiz); üç yeni ERP ucu aşağıdaki iki listede
      `POST /api/magaza/panel/siparisler/${KIMLIK}/sil {}`,
      `POST ${REVIZE_UCU} {}`,
      'OPTIONS /api/magaza/panel/siparisler ',
      'OPTIONS /api/magaza/siparis-talebi ',
      ...ERP_UCLARI.map(uc => `POST ${uc} {bozuk`),
      ...ERP_UCLARI.map(uc => `POST ${uc} {}`),
      // müşteri / bayi ekranı (H19): köprünün GET ucu + alt zincirin dört belirteçsiz sondası + ön uçuş + kökensiz POST
      `GET ${BAYI_HESAP_UCU} `,
      'GET /api/magaza/bayi/ben ',
      'GET /api/magaza/bayi/siparisler ',
      `POST /api/magaza/bayi/oturum {"kod":"${'A'.repeat(43)}","dogrulayici":"${'A'.repeat(43)}"}`,
      'POST /api/magaza/bayi/cikis {}',
      'OPTIONS /api/magaza/bayi/siparisler ',
      'POST /api/magaza/bayi/cikis {}',
    ]));
    // Ön uçuşlar şartnamedeki istek başlıklarıyla: panel ve dış zincir AYNI başlıkla sorulur (fark yanıttadır).
    const onUcus = m.filter(i => i.yontem === 'OPTIONS' && i.basliklar['access-control-request-method'] === 'GET');
    expect(sirali(onUcus.map(i => i.yol))).toEqual(['/api/magaza/bayi/siparisler', '/api/magaza/panel/siparisler', '/api/magaza/siparis-talebi']);
    for (const i of onUcus) expect(i.basliklar['access-control-request-headers']).toBe('authorization,content-type');
    // Kökensiz iki istek: dilim 1'in ve bayi alt zincirinin köken kapısı sondaları; panel ve öbür bayi sondaları izinli kökenle gider.
    expect(m.filter(i => i.yol.startsWith('/api/magaza/') && i.basliklar.origin !== KOKEN).map(i => `${i.yontem} ${i.yol} ${i.govde}`))
      .toEqual(['POST /api/magaza/siparis-talebi {}', 'POST /api/magaza/bayi/cikis {}']);
    // Sabit sonda kimliği gerçek bir talep kimliği BİÇİMİNDE (rota kimlik denetimine takılmaz), ama hiçbir talebe karşılık gelmez.
    expect(MAGAZA_TALEP_KIMLIK_DESENI.test(KIMLIK)).toBe(true);
  });

  it('canlıda hâlâ DİLİM 1 (2a yayınlanmamış): takip «hazir-degil», panel 404, panel ön uçuşu GET / Authorization taşımıyor, ERP uçları 404, istemcide yol yok → her biri FAIL ve doğru teşhis', async () => {
    const k = await post((i): Yanit | null => {
      const cors = { 'access-control-allow-origin': KOKEN };
      if (i.yol === '/api/magaza/siparis-durumu' && i.basliklar.origin === KOKEN && jsonMu(i.govde)) return json(503, { ok: false, kod: 'hazir-degil' }, cors);
      // Dilim 1'de `/panel` ve `/bayi` alt zinciri yok: istek dış zincirin köken kapısına düşer (ön uçuş POST + Content-Type), rota-yok 404.
      if (/^\/api\/magaza\/(panel|bayi)\//.test(i.yol) && i.basliklar.origin === KOKEN) {
        if (i.yontem === 'OPTIONS') return { kod: 204, basliklar: { ...cors, 'access-control-allow-methods': 'POST', 'access-control-allow-headers': 'Content-Type' } };
        return json(404, { ok: false }, cors);
      }
      if ((ERP_UCLARI.includes(i.yol) || i.yol === REVIZE_UCU) && jsonMu(i.govde)) return json(404, { error: 'yok' });
      if (i.yol === BAYI_HESAP_UCU) return json(404, { error: 'yok' });
      if (i.yol === ANA_BETIK) return { kod: 200, govde: 'const yollar=["/siparisler"];export{yollar};', basliklar: { 'content-type': 'text/javascript' } };
      return null;
    });
    expect(k.kod).toBe(1);
    expect(k.cikti).toContain('== verify-deploy post: BASARISIZ KONTROL VAR ==');
    for (const ad of BAYI_SONDALARI) expect(iceren(k.fail, `site bayi ekranı ${ad}`, '404', 'alt zincir bağlı değil', "r.use('/bayi'"), ad).toHaveLength(1);
    expect(iceren(k.fail, 'site bayi ekranı ön uçuşu', 'beklenen 204')).toHaveLength(1);
    expect(iceren(k.fail, 'BAYİ ERP UCU KAYITLI DEĞİL', `GET ${BAYI_HESAP_UCU} -> 404`)).toHaveLength(1);
    expect(iceren(k.fail, 'takip ucu', 'hazir-degil', 'dilim 1 hâlâ canlıda')).toHaveLength(1);
    for (const ad of PANEL_SONDALARI) expect(iceren(k.fail, `site paneli ${ad}`, '404', 'alt zincir bağlı değil'), ad).toHaveLength(1);
    expect(iceren(k.fail, 'MAĞAZA ERP UCU KAYITLI DEĞİL', `${REVIZE_UCU} -> 404`)).toHaveLength(1);
    expect(iceren(k.fail, 'site paneli ön uçuşu', 'beklenen 204 + Allow-Methods GET + Allow-Headers Authorization')).toHaveLength(1);
    for (const uc of ERP_UCLARI) {
      expect(iceren(k.fail, 'MAĞAZA ERP UCU KAYITLI DEĞİL', `${uc} -> 404`), uc).toHaveLength(1);
      // Bozuk JSON sondası bunu GÖREMEZ: aynı yol için PASS yazar (gövde hatası rota eşleşmesinden önce fırlar).
      expect(iceren(k.pass, 'gövde ayrıştırma zincirde', `${uc} (bozuk JSON -> 400)`), uc).toHaveLength(1);
    }
    expect(iceren(k.fail, 'İSTEMCİ DERLEMESİNDE /magaza-panel-baglan YOK', ANA_BETIK)).toHaveLength(1);
    expect(iceren(k.fail, 'İSTEMCİ DERLEMESİNDE /magaza-bayi-baglan YOK', ANA_BETIK)).toHaveLength(1);
    // Dış zincir ön uçuşu dilim 1'de de doğrudur (Authorization yok): yanlış FAIL yazılmaz.
    expect(iceren(k.pass, 'dış zinciri ön uçuşu')).toHaveLength(1);
    expect(k.pass.filter(l => /takip ucu|site paneli|istemci derlemesi|ERP ucu kayıtlı|revize bildirimi/.test(l))).toEqual([]);
    // Bayi tarafında yalnız köken kapısı satırı yeşil: kökensiz POST dış zincirde de 403'tür (o satır «bağlı mı»yı ölçmez). Bozuk JSON
    // sondası da yeşildir: rotanın yokluğunu göremez (gövde hatası rota eşleşmesinden önce fırlar) — o yüzden iki liste de var.
    expect(k.pass.filter(l => /bayi/.test(l))).toEqual([
      `PASS  gövde ayrıştırma zincirde: ${BAYI_YETKI_UCU} (bozuk JSON -> 400)`, 'PASS  site bayi ekranı köken kapısı: kökensiz POST -> 403',
    ]);
  });

  it('canlıda hâlâ DİLİM 2a (2b yayınlanmamış): üç yeni ERP ucu 404 → her biri FAIL «KAYITLI DEĞİL»; 2a sondaları yeşil kalır — belirteçsiz panel silme ve kimliksiz `?tur=revize` 2a\'da da 401\'dir (kapı rota eşleşmesinden önce)', async () => {
    const k = await post((i): Yanit | null => (ERP_UCLARI_2B.includes(i.yol) && jsonMu(i.govde) ? json(404, { error: 'Not found' }) : null));
    expect(k.kod).toBe(1);
    expect(ERP_UCLARI_2B).toEqual(['/api/magaza-talepleri', `/api/magaza-talepleri/${KIMLIK}/icerik`, `/api/magaza-talepleri/${KIMLIK}/sil`]);
    for (const uc of ERP_UCLARI_2B) {
      expect(iceren(k.fail, 'MAĞAZA ERP UCU KAYITLI DEĞİL', `${uc} -> 404`), uc).toHaveLength(1);
      // Bozuk JSON sondası rotanın yokluğunu GÖREMEZ (gövde hatası rota eşleşmesinden önce fırlar): bu yüzden iki liste de gerekir.
      expect(iceren(k.pass, 'gövde ayrıştırma zincirde', `${uc} (bozuk JSON -> 400)`), uc).toHaveLength(1);
    }
    expect(k.fail).toHaveLength(3);                                   // 2a'nın hiçbir sondası düşmedi
    for (const uc of ERP_UCLARI.slice(0, 4)) expect(iceren(k.pass, 'mağaza ERP ucu kayıtlı', `${uc} (kimliksiz {} -> 401)`), uc).toHaveLength(1);
    for (const ad of PANEL_SONDALARI) expect(iceren(k.pass, `site paneli ${ad}`), ad).toHaveLength(1);
    expect(iceren(k.pass, 'revize bildirimi kimlik kapısı arkasında')).toHaveLength(1);
    expect(iceren(k.pass, 'takip ucu', '404 bulunamadi')).toHaveLength(1);
  });

  it('(2b) `bildirim-gonder?tur=revize` kimliksiz isteğe 400 dönerse (sorgu dizesi kimlik kapısından ÖNCE ayrıştırılıyor) FAIL «SIRA BOZUK»; `tur`suz uç 401 ile yeşil kalır', async () => {
    const k = await post((i): Yanit | null => (i.yol === REVIZE_UCU && jsonMu(i.govde) ? json(400, { ok: false }) : null));
    expect(k.kod).toBe(1);
    expect(iceren(k.fail, 'REVİZE BİLDİRİMİ UCUNDA SIRA BOZUK', `${REVIZE_UCU} -> 400`, 'kimlik kapısından ÖNCE')).toHaveLength(1);
    expect(k.fail).toHaveLength(1);
    expect(iceren(k.pass, 'mağaza ERP ucu kayıtlı', `${ERP_UCLARI[3]} (kimliksiz {} -> 401)`)).toHaveLength(1);
  });

  it('site paneli YAPILANDIRILMAMIŞ (dönüş adresi / sır yok): beş panel sondası (2b: + silme) 503 panel-yapilandirilmamis → FAIL ve ortam ayarını söyler; ön uçuş ve öbür sondalar etkilenmez', async () => {
    const k = await post((i): Yanit | null => {
      if (i.yol.startsWith('/api/magaza/panel/') && i.basliklar.origin === KOKEN && i.yontem !== 'OPTIONS') {
        return json(503, { ok: false, kod: 'panel-yapilandirilmamis' }, { 'access-control-allow-origin': KOKEN, 'cache-control': 'no-store' });
      }
      return null;
    });
    expect(k.kod).toBe(1);
    const panel = iceren(k.fail, 'SİTE PANELİ YAPILANDIRILMAMIŞ', '503 panel-yapilandirilmamis', 'MAGAZA_PANEL_DONUS');
    expect(panel).toHaveLength(PANEL_SONDALARI.length);
    for (const ad of PANEL_SONDALARI) expect(panel.filter(l => l.includes(ad)), ad).toHaveLength(1);
    expect(k.fail).toHaveLength(5);                                   // başka hiçbir sonda düşmedi
    expect(iceren(k.pass, 'site paneli ön uçuşu')).toHaveLength(1);    // ön uçuş yapılandırma kapısından ÖNCE biter (204)
    expect(iceren(k.pass, 'takip ucu')).toHaveLength(1);
    expect(k.cikti).not.toMatch(/SESSION_TOKEN_SECRET=|https:\/\/www\.cetpa\.com\.tr\/panel/);   // değer yazılmaz, yalnız ad
  });

  it('tekil arızalar (1): takip 503 (havuz / kiracı yok) · kalem teslim 400 (kapı gövdeden sonra) · panel ön uçuşunda Authorization yok · dış zincir Authorization\'a izin veriyor · bir ERP ucu kayıtlı değil · ana betik indirilemiyor', async () => {
    const eksikUc = ERP_UCLARI[3];
    const k = await post((i): Yanit | null => {
      const cors = { 'access-control-allow-origin': KOKEN };
      if (i.yol === '/api/magaza/siparis-durumu' && i.basliklar.origin === KOKEN && jsonMu(i.govde)) return json(503, { ok: false }, cors);
      if (i.yol.endsWith('/kalem-teslim') && i.yol.startsWith('/api/magaza/panel/')) return json(400, { ok: false }, cors);
      if (i.yontem === 'OPTIONS' && i.yol === '/api/magaza/panel/siparisler') return { kod: 204, basliklar: { ...cors, 'access-control-allow-methods': 'GET, POST', 'access-control-allow-headers': 'Content-Type' } };
      if (i.yontem === 'OPTIONS' && i.yol === '/api/magaza/siparis-talebi' && i.basliklar['access-control-request-method'] === 'GET') {
        return { kod: 204, basliklar: { ...cors, 'access-control-allow-methods': 'POST', 'access-control-allow-headers': 'Authorization, Content-Type' } };
      }
      if (i.yol === eksikUc && jsonMu(i.govde)) return json(404, { error: 'yok' });
      if (i.yol === ANA_BETIK) return { kod: 502, govde: 'Bad Gateway' };
      return null;
    });
    expect(k.kod).toBe(1);
    expect(iceren(k.fail, 'TAKİP UCU ÇALIŞMIYOR: 503', 'pg havuzu yok', 'SERVER_TENANT_COMPANY_ID')).toHaveLength(1);
    expect(iceren(k.fail, 'site paneli kalem teslim', '400', 'belirteç kapısı gövdeden SONRA')).toHaveLength(1);
    expect(iceren(k.fail, 'site paneli ön uçuşu', 'beklenen 204')).toHaveLength(1);
    expect(iceren(k.fail, 'dış zinciri ön uçuşu', 'Authorization YOK')).toHaveLength(1);
    expect(iceren(k.fail, 'MAĞAZA ERP UCU KAYITLI DEĞİL', `${eksikUc} -> 404`)).toHaveLength(1);
    expect(iceren(k.fail, 'istemci derlemesi sondası ÖLÇÜLEMEDİ', 'ana betik indirilemedi', '502')).toHaveLength(1);
    expect(iceren(k.fail, 'sürüm ucu: kimlik aynı', 'ana betik indirilemedi', '502', 'ÖLÇÜLEMEDİ')).toHaveLength(1);   // 9: aynı arızanın kendi satırı
    expect(k.fail).toHaveLength(7);
    // Arızasız kalan komşu sondalar yeşil kaldı (bir arıza öbürünü boyamaz).
    for (const ad of ['liste', 'oturum', 'etiket basıldı', 'silme']) expect(iceren(k.pass, `site paneli ${ad}`), ad).toHaveLength(1);
    for (const uc of ERP_UCLARI.slice(0, 3)) expect(iceren(k.pass, 'mağaza ERP ucu kayıtlı', uc), uc).toHaveLength(1);
  });

  it('tekil arızalar (2): takip ucu kodsuz 404 (rota yok) · oturum ucu 500 · ERP ucu kimliksiz {}\'ye 400 (kimlik kapısı zincirde değil) · ana sayfada betik adresi yok', async () => {
    const acikUc = ERP_UCLARI[1];
    const k = await post((i): Yanit | null => {
      const cors = { 'access-control-allow-origin': KOKEN };
      if (i.yol === '/api/magaza/siparis-durumu' && i.basliklar.origin === KOKEN && jsonMu(i.govde)) return json(404, { ok: false }, cors);
      if (i.yol === '/api/magaza/panel/oturum' && i.yontem === 'POST') return json(500, { ok: false }, cors);
      if (i.yol === acikUc && jsonMu(i.govde)) return json(400, { ok: false });
      if (i.yol === '/') return { kod: 200, govde: '<!doctype html><html><body>bakım</body></html>', basliklar: { 'content-type': 'text/html' } };
      return null;
    });
    expect(k.kod).toBe(1);
    expect(iceren(k.fail, 'takip ucu', "kod'suz 404", 'rota kayıtlı değil')).toHaveLength(1);
    expect(iceren(k.fail, 'site paneli oturum', 'beklenen 401, gelen 500')).toHaveLength(1);
    expect(iceren(k.fail, 'mağaza ERP ucu sondası beklenmedik yanıt: 400', acikUc)).toHaveLength(1);
    expect(iceren(k.fail, 'istemci derlemesi sondası ÖLÇÜLEMEDİ', 'ana betik adresi')).toHaveLength(1);
    expect(iceren(k.fail, 'sürüm ucu', 'cetpa-surum', 'yok')).toHaveLength(1);                                         // 9: bakım sayfası paket kimliği taşımaz
    expect(k.fail).toHaveLength(5);
  });

  it('yanlış ALARM üretmeyen biçimler: başlık değeri sırası «POST, GET» (yalnız ilk sözcüğe bakılsaydı düşerdi), küçük harf başlık adı, betik yolun yanında başka metin taşıyor → PASS', async () => {
    const k = await post((i): Yanit | null => {
      if (i.yontem === 'OPTIONS' && i.yol === '/api/magaza/panel/siparisler' && i.basliklar.origin === KOKEN) {
        return { kod: 204, basliklar: { 'access-control-allow-origin': KOKEN, 'access-control-allow-methods': 'POST, GET', 'access-control-allow-headers': 'content-type, authorization' } };
      }
      if (i.yol === ANA_BETIK) return { kod: 200, govde: `${'x'.repeat(300_000)};const p="/magaza-panel-baglan#meydan",s="/api/surum";${'y'.repeat(1000)};const b="/magaza-bayi-baglan#meydan";`, basliklar: { 'content-type': 'text/javascript' } };
      return null;
    });
    expect(k.fail, k.cikti).toEqual([]);
    expect(k.kod).toBe(0);
    expect(iceren(k.pass, 'site paneli ön uçuşu')).toHaveLength(1);
    expect(iceren(k.pass, 'istemci derlemesi')).toHaveLength(2);   // panel + bayi (H16)
  });

  it('(H16) bayi onay sayfası istemciye bağlanmamış (ana betikte panel yolu VAR, bayi yolu YOK) → TEK FAIL «/magaza-bayi-baglan YOK»; panel sondası yeşil kalır', async () => {
    const k = await post((i): Yanit | null => (i.yol === ANA_BETIK ? { kod: 200, govde: 'const yollar=["/siparisler","/magaza-panel-baglan"],s="/api/surum";export{yollar,s};', basliklar: { 'content-type': 'text/javascript' } } : null));
    expect(k.kod).toBe(1);
    expect(k.fail).toHaveLength(1);
    expect(iceren(k.fail, 'İSTEMCİ DERLEMESİNDE /magaza-bayi-baglan YOK', ANA_BETIK, 'onay sayfası')).toHaveLength(1);
    expect(iceren(k.pass, 'istemci derlemesi «ERP ile bağlan» sayfasının yolunu taşıyor', '/magaza-panel-baglan')).toHaveLength(1);
  });

  it('SPA yedeği tuzağı: ana betik adresi 200 + index.html dönse de (dosya yok, yedek devrede) yol metni olmadığı için FAIL; `GET /magaza-panel-baglan` HİÇ istenmez (200 kanıt değildir)', async () => {
    const sayfa = `<!doctype html><html><head><script type="module" crossorigin src="${ANA_BETIK}"></script></head><body></body></html>`;
    const k = await post((i): Yanit | null => (i.yol === ANA_BETIK ? { kod: 200, govde: sayfa, basliklar: { 'content-type': 'text/html' } } : null));
    expect(k.kod).toBe(1);
    expect(iceren(k.fail, 'İSTEMCİ DERLEMESİNDE /magaza-panel-baglan YOK')).toHaveLength(1);
    expect(iceren(k.fail, 'İSTEMCİ DERLEMESİNDE /magaza-bayi-baglan YOK')).toHaveLength(1);                             // H16: aynı tuzak, kendi satırı
    expect(iceren(k.fail, 'sürüm ucu', 'ana betikte /api/surum YOK')).toHaveLength(1);                                   // 9: yedek HTML şeridin bağını da taşımaz
    expect(k.fail).toHaveLength(3);   // 2026-10-21: bayi istemci sondası eklendi (bilerek 2 → 3)
    expect(istekler.filter(i => i.yol.startsWith('/magaza-panel-baglan') || i.yol.startsWith('/magaza-bayi-baglan'))).toEqual([]);
  });

  it('429 (bu IP kovayı doldurdu) PASS sayılmaz ama «bozuk» da denmez: ÖLÇÜLEMEDİ', async () => {
    const k = await post((i): Yanit | null => {
      if (i.yol === '/api/magaza/siparis-durumu' || (i.yol.startsWith('/api/magaza/panel/') && i.yontem !== 'OPTIONS')) return json(429, { ok: false }, { 'access-control-allow-origin': KOKEN });
      return null;
    });
    expect(k.kod).toBe(1);
    expect(iceren(k.fail, 'takip ucu ÖLÇÜLEMEDİ: 429')).toHaveLength(1);
    expect(iceren(k.fail, 'site paneli', 'ÖLÇÜLEMEDİ: 429')).toHaveLength(PANEL_SONDALARI.length);
    expect(k.fail).toHaveLength(6);
  });
});

// ── Çalışma kipi sondası (G1 deneme yalıtımı A4): sağlık gövdesindeki `kip` ──────────────────────────────────────────────
describe.skipIf(process.platform === 'win32')('verify-deploy.sh post — sağlık gövdesinde çalışma kipi', { timeout: 60_000 }, () => {
  const saglik = (ek: Record<string, unknown>): Senaryo => i => (i.yol === '/api/health'
    ? json(200, { status: 'ok', postgres: true, uptime: 5, ...ek }, { 'ratelimit-remaining': String(kalanHak--) })
    : null);

  it('`kip: canli` → PASS', async () => {
    const k = await post(saglik({ kip: 'canli' }));
    expect(k.fail, k.cikti).toEqual([]);
    expect(k.kod).toBe(0);
    expect(iceren(k.pass, 'çalışma kipi canli')).toHaveLength(1);
  });

  it.each([['deneme'], [''], [null]])('`kip: %j` → TEK FAIL', async kip => {
    const k = await post(saglik({ kip }));
    expect(k.kod).toBe(1);
    expect(k.fail).toHaveLength(1);
    expect(iceren(k.fail, 'çalışma kipi', 'beklenen canli')).toHaveLength(1);
  });

  it('alan yok (eski sunucu) → kontrol atlanır ve atlandığı yazılır; PASS / FAIL satırı yok', async () => {
    const k = await post(saglik({}));
    expect(k.fail, k.cikti).toEqual([]);
    expect(k.kod).toBe(0);
    expect(iceren([...k.pass, ...k.fail], 'çalışma kipi')).toEqual([]);
    expect(k.cikti).toContain('  --  çalışma kipi: sağlık gövdesinde kip alanı yok, atlandi');
  });
});

// ── Müşteri / bayi ekranı sondaları (H19): aynı düzenek; bayi zinciri sahte sunucudan çıkarılınca betik KIRMIZI ──────────────
describe.skipIf(process.platform === 'win32')('verify-deploy.sh post — müşteri / bayi ekranı sondaları (H19)', { timeout: 60_000 }, () => {
  /** Bayi alt zinciri hiç bağlı değil (Tur 1 sunucusu yayında değil): istek dış zincirin köken kapısına düşer, köprü uçları 404. */
  const bayiZinciriYok = (i: Istek): Yanit | null => {
    const cors = { 'access-control-allow-origin': KOKEN };
    if (i.yol.startsWith('/api/magaza/bayi/') && i.basliklar.origin === KOKEN) {
      if (i.yontem === 'OPTIONS') return { kod: 204, basliklar: { ...cors, 'access-control-allow-methods': 'POST', 'access-control-allow-headers': 'Content-Type' } };
      return json(404, { ok: false }, cors);
    }
    if ((i.yol === BAYI_YETKI_UCU && jsonMu(i.govde)) || i.yol === BAYI_HESAP_UCU) return json(404, { error: 'yok' });
    return null;
  };

  it('bayi zinciri YOK (sahte sunucudan çıkarıldı): dört bayi sondası 404 «alt zincir bağlı değil» + `r.use(\'/bayi\'`, ön uçuş FAIL, iki köprü ucu 404 → betik KIRMIZI; panel sondaları yeşil', async () => {
    const k = await post(bayiZinciriYok);
    expect(k.kod).toBe(1);
    expect(k.cikti).toContain('== verify-deploy post: BASARISIZ KONTROL VAR ==');
    for (const ad of BAYI_SONDALARI) {
      expect(iceren(k.fail, `site bayi ekranı ${ad}`, '404', 'alt zincir bağlı değil', "r.use('/bayi', …)", 'magazaBayiZinciri'), ad).toHaveLength(1);
    }
    expect(iceren(k.fail, 'site bayi ekranı ön uçuşu', 'beklenen 204', "gelen kod '204'")).toHaveLength(1);
    expect(k.cikti).toContain("Allow-Methods yalnız POST ise bayi alt zinciri bağlı değil");
    expect(iceren(k.fail, 'MAĞAZA ERP UCU KAYITLI DEĞİL', `${BAYI_YETKI_UCU} -> 404`)).toHaveLength(1);
    expect(iceren(k.fail, 'BAYİ ERP UCU KAYITLI DEĞİL', `GET ${BAYI_HESAP_UCU} -> 404`)).toHaveLength(1);
    expect(k.fail).toHaveLength(BAYI_SONDALARI.length + 3);           // başka hiçbir sonda düşmedi
    for (const ad of PANEL_SONDALARI) expect(iceren(k.pass, `site paneli ${ad}`), ad).toHaveLength(1);
  });

  it('bayi YAPILANDIRILMAMIŞ: dört sonda 503 bayi-yapilandirilmamis → FAIL ve `MAGAZA_BAYI_DONUS`u anar (panel ortam adı DEĞİL); ön uçuş yapılandırma kapısından ÖNCE biter (yeşil)', async () => {
    const k = await post((i): Yanit | null => {
      if (i.yol.startsWith('/api/magaza/bayi/') && i.basliklar.origin === KOKEN && i.yontem !== 'OPTIONS') {
        return json(503, { ok: false, kod: 'bayi-yapilandirilmamis' }, { 'access-control-allow-origin': KOKEN, 'cache-control': 'no-store' });
      }
      return null;
    });
    expect(k.kod).toBe(1);
    const bayi = iceren(k.fail, 'SİTE BAYİ EKRANI YAPILANDIRILMAMIŞ', '503 bayi-yapilandirilmamis', 'MAGAZA_BAYI_DONUS');
    expect(bayi).toHaveLength(BAYI_SONDALARI.length);
    for (const ad of BAYI_SONDALARI) expect(bayi.filter(l => l.includes(ad)), ad).toHaveLength(1);
    expect(k.cikti).not.toMatch(/SİTE BAYİ EKRANI[^\n]*MAGAZA_PANEL_DONUS/);
    expect(k.fail).toHaveLength(BAYI_SONDALARI.length);
    expect(iceren(k.pass, 'site bayi ekranı ön uçuşu')).toHaveLength(1);
  });

  it('bayi tekil arızalar: kökensiz POST 401 (belirteç kapısı köken kapısından önce) · `cikis` 415 (kapı gövdeden sonra) · ön uçuşta Authorization yok · `oturum` 500 → her biri kendi teşhisiyle FAIL', async () => {
    const k = await post((i): Yanit | null => {
      const cors = { 'access-control-allow-origin': KOKEN };
      if (i.yol === '/api/magaza/bayi/cikis' && i.basliklar.origin === undefined) return json(401, { ok: false });
      if (i.yol === '/api/magaza/bayi/cikis' && i.basliklar.origin === KOKEN) return json(415, { ok: false }, cors);
      if (i.yontem === 'OPTIONS' && i.yol === '/api/magaza/bayi/siparisler') return { kod: 204, basliklar: { ...cors, 'access-control-allow-methods': 'GET, POST', 'access-control-allow-headers': 'Content-Type' } };
      if (i.yol === '/api/magaza/bayi/oturum' && i.yontem === 'POST') return json(500, { ok: false }, cors);
      return null;
    });
    expect(k.kod).toBe(1);
    expect(iceren(k.fail, 'site bayi ekranı köken kapısı', 'kökensiz POST -> 401', 'köken kapısından ÖNCE')).toHaveLength(1);
    expect(iceren(k.fail, 'site bayi ekranı çıkış', '415', 'belirteç kapısı gövdeden SONRA')).toHaveLength(1);
    expect(iceren(k.fail, 'site bayi ekranı ön uçuşu', 'beklenen 204')).toHaveLength(1);
    expect(iceren(k.fail, 'site bayi ekranı oturum', 'beklenen 401, gelen 500')).toHaveLength(1);
    expect(k.fail).toHaveLength(4);
    for (const ad of ['hesap özeti', 'liste']) expect(iceren(k.pass, `site bayi ekranı ${ad}`), ad).toHaveLength(1);
  });

  it('bayi 429 → ÖLÇÜLEMEDİ (bozuk denmez); köprünün GET ucu 200 (kimlik kapısı yok) → FAIL', async () => {
    const k = await post((i): Yanit | null => {
      if (i.yol.startsWith('/api/magaza/bayi/') && i.yontem !== 'OPTIONS' && i.basliklar.origin === KOKEN) return json(429, { ok: false }, { 'access-control-allow-origin': KOKEN });
      if (i.yol === BAYI_HESAP_UCU) return json(200, { firma: 'x' });
      return null;
    });
    expect(k.kod).toBe(1);
    expect(iceren(k.fail, 'site bayi ekranı', 'ÖLÇÜLEMEDİ: 429')).toHaveLength(BAYI_SONDALARI.length);
    expect(iceren(k.fail, 'bayi ERP ucu sondası beklenmedik yanıt: 200', BAYI_HESAP_UCU)).toHaveLength(1);
    expect(k.fail).toHaveLength(BAYI_SONDALARI.length + 1);
  });
});

// ── 9) «Yeni sürüm var» sondası (şartname `.wf/SARTNAME-yeni-surum-bildirimi.md` S2): aynı düzenek, aynı sahte sunucu ──────────
describe.skipIf(process.platform === 'win32')('verify-deploy.sh post — «yeni sürüm» sondası (9): sunucu kimliği = istemci paketi', { timeout: 60_000 }, () => {
  const surumYaniti = (y: Yanit) => (i: Istek): Yanit | null => (i.yol === '/api/surum' ? y : null);
  const tekFail = (k: Kosu, ...parcalar: string[]) => {
    expect(k.kod).toBe(1);
    expect(k.fail, k.cikti).toHaveLength(1);
    expect(iceren(k.fail, 'sürüm ucu', ...parcalar), k.cikti).toHaveLength(1);
  };

  it('sağlıklı: PASS (200 + no-store + kimlik meta ile aynı + ana betik /api/surum\'u soruyor); sonda kimlik / çerez taşımaz, yalnız GET', async () => {
    const k = await post();
    expect(k.fail, k.cikti).toEqual([]);
    expect(iceren(k.pass, 'sürüm ucu', '200 + no-store', SURUM, 'şerit bağlı')).toHaveLength(1);
    const sonda = istekler.filter(i => i.yol === '/api/surum');
    expect(sonda.map(i => i.yontem)).toEqual(['GET']);
    for (const i of sonda) { expect(i.basliklar.authorization).toBeUndefined(); expect(i.basliklar.cookie).toBeUndefined(); }
  });

  it('sunucu BAŞKA derlemenin kimliğini veriyor (dist / dist.new karışıklığı) → FAIL «AYRIŞIYOR»', async () => {
    tekFail(await post(surumYaniti(json(200, { surum: 'fedcba9876543210' }, { 'cache-control': 'no-store' }))), 'AYRIŞIYOR', 'fedcba9876543210', SURUM);
  });

  it('`{ surum: null }` (derlemede surum.json yok) → FAIL ve nedenini söyler', async () => {
    tekFail(await post(surumYaniti(json(200, { surum: null }, { 'cache-control': 'no-store' }))), 'biçiminde değil', 'null = derlemede surum.json yok');
  });

  it('`Cache-Control: no-store` yok → FAIL', async () => {
    tekFail(await post(surumYaniti(json(200, { surum: SURUM }, { 'cache-control': 'public, max-age=0' }))), "Cache-Control 'no-store' değil", 'public, max-age=0');
  });

  it('gövdede fazladan alan (ortam / commit bilgisi sızıyor) → FAIL', async () => {
    tekFail(await post(surumYaniti(json(200, { surum: SURUM, ortam: 'production' }, { 'cache-control': 'no-store' }))), 'biçiminde değil', 'ortam');
  });

  it('uç kimlik kapısının arkasında (401) ya da kayıtlı değil (404) → FAIL «beklenen 200»', async () => {
    tekFail(await post(surumYaniti(json(401, { error: 'Missing Authorization header.' }))), 'beklenen 200', "'401'");
    tekFail(await post(surumYaniti(json(404, { error: 'Not found' }))), 'beklenen 200', "'404'");
  });

  it('429 → ÖLÇÜLEMEDİ (bozuk denmez)', async () => {
    tekFail(await post(surumYaniti(json(429, { error: 'Too many requests' }))), 'ÖLÇÜLEMEDİ: 429');
  });

  it('index.html paket kimliği taşımıyor (derleme eklentisi yok) → FAIL', async () => {
    const sayfa = ANA_SAYFA.replace(/<meta name="cetpa-surum"[^>]*>/, '');
    tekFail(await post((i): Yanit | null => (i.yol === '/' ? { kod: 200, govde: sayfa, basliklar: { 'content-type': 'text/html' } } : null)), 'cetpa-surum', 'yok');
  });

  // Paketleyici sürüm sorgusunu ana betikten ayrı bir parçaya bölebilir: açılışta yüklenen parça da bağ sayılır, tembel parça sayılmaz.
  const SORGUSUZ_BETIK: Yanit = { kod: 200, govde: 'const yollar=["/siparisler","/magaza-panel-baglan","/magaza-bayi-baglan"];export{yollar};', basliklar: { 'content-type': 'text/javascript' } };
  const onYuklemeliSayfa = (...parcalar: string[]): Yanit => ({
    kod: 200,
    govde: ANA_SAYFA.replace('</head>', `${parcalar.map(p => `<link rel="modulepreload" crossorigin href="${p}">`).join('')}</head>`),
    basliklar: { 'content-type': 'text/html; charset=utf-8' },
  });
  const betik = (govde: string): Yanit => ({ kod: 200, govde, basliklar: { 'content-type': 'text/javascript' } });

  it('sürüm sorgusu açılışta yüklenen başka parçada (ana betikte yok) → PASS ve parçanın adını söyler; yalnız GET', async () => {
    const k = await post((i): Yanit | null => {
      if (i.yol === '/') return onYuklemeliSayfa('/assets/ortak-AAAA1111.js', '/assets/surum-BBBB2222.js', '/assets/sonraki-CCCC3333.js');
      if (i.yol === ANA_BETIK) return SORGUSUZ_BETIK;
      if (i.yol === '/assets/ortak-AAAA1111.js') return betik('export const a=1;');
      if (i.yol === '/assets/surum-BBBB2222.js') return betik('export const s="/api/surum";');
      return null;
    });
    expect(k.fail, k.cikti).toEqual([]);
    expect(iceren(k.pass, 'sürüm ucu', 'açılışta yüklenen /assets/surum-BBBB2222.js', 'şerit bağlı')).toHaveLength(1);
    const parcaIstekleri = istekler.filter(i => i.yol.startsWith('/assets/') && i.yol !== ANA_BETIK);
    expect(parcaIstekleri.map(i => i.yontem).every(y => y === 'GET')).toBe(true);
    expect(parcaIstekleri.map(i => i.yol)).not.toContain('/assets/sonraki-CCCC3333.js');   // bulununca aramayı keser
  });

  it('açılışta yüklenen parçaların hiçbiri sürüm ucunu sormuyor → FAIL', async () => {
    tekFail(await post((i): Yanit | null => {
      if (i.yol === '/') return onYuklemeliSayfa('/assets/ortak-AAAA1111.js', '/assets/baska-DDDD4444.js');
      if (i.yol === ANA_BETIK) return SORGUSUZ_BETIK;
      if (i.yol.startsWith('/assets/')) return betik('export const a=1;');
      return null;
    }), 'ana betikte /api/surum YOK', 'öteki parçalarda da yok', 'bağlanmamış');
  });

  it('sürüm sorgusu yalnız TEMBEL parçada (index.html ön yüklemiyor) → FAIL: sonradan yüklenen parça bağ sayılmaz', async () => {
    tekFail(await post((i): Yanit | null => {
      if (i.yol === '/') return onYuklemeliSayfa('/assets/ortak-AAAA1111.js');
      if (i.yol === ANA_BETIK) return betik('const yollar=["/siparisler","/magaza-panel-baglan","/magaza-bayi-baglan"];const t=()=>import("./tembel-EEEE5555.js");export{yollar,t};');
      if (i.yol === '/assets/ortak-AAAA1111.js') return betik('export const a=1;');
      if (i.yol === '/assets/tembel-EEEE5555.js') return betik('export const s="/api/surum";');
      return null;
    }), 'ana betikte /api/surum YOK', 'bağlanmamış');
  });

  it('ana betik /api/surum\'u sormuyor (şerit istemciye bağlanmamış) → FAIL', async () => {
    tekFail(await post((i): Yanit | null => (i.yol === ANA_BETIK ? { kod: 200, govde: 'const yollar=["/siparisler","/magaza-panel-baglan","/magaza-bayi-baglan"];export{yollar};', basliklar: { 'content-type': 'text/javascript' } } : null)),
      'ana betikte /api/surum YOK', 'bağlanmamış');
  });
});

// ── Tarayıcı hata bildirimi sondaları (YY-1.1, 12.12.2026): adım 3 `git diff -- server.ts` ile rotaları tarar; bu uçlar rota MODÜLÜNDE kayıtlı olduğundan
//    «yeni korumalı route yok» diye yanlış PASS yazılırdı → sabit sonda listesi (BODY_PROBES + adım 4e). Aynı düzenek, aynı betik. ──────────────
describe.skipIf(process.platform === 'win32')('verify-deploy.sh post — tarayıcı hata bildirimi sondaları (YY-1.1)', { timeout: 60_000 }, () => {
  const bildirim = (k: Kosu): string[] => iceren([...k.pass, ...k.fail], '/api/istemci-hatasi');

  it('sağlıklı sunucu: üç sonda PASS — bozuk JSON → 400 (ayrıştırıcı kimlikten ÖNCE), kimliksiz geçerli JSON → 401, kimliksiz GET okuma ucu → 401', async () => {
    const k = await post();
    expect(k.fail, k.cikti).toEqual([]);
    expect(iceren(k.pass, 'gövde ayrıştırma zincirde', `${HATA_BILDIRIM_UCU} (bozuk JSON -> 400)`)).toHaveLength(1);
    expect(iceren(k.pass, 'hata bildirimi ucu kayıtlı', 'POST /api/istemci-hatasi (kimliksiz {} -> 401)')).toHaveLength(1);
    expect(iceren(k.pass, 'hata okuma ucu kayıtlı', 'GET /api/istemci-hatalari (kimliksiz -> 401)')).toHaveLength(1);
  });

  it('sondalar canlıya YAZMAZ: kimlik / çerez taşımaz; istek kümesi kapalıdır (bozuk gövde, `{}`, GET) — hiçbiri kayıt yazamaz', async () => {
    await post();
    const m = istekler.filter(i => i.yol === HATA_BILDIRIM_UCU || i.yol === HATA_OKUMA_UCU);
    for (const i of m) { expect(i.basliklar.authorization, `${i.yontem} ${i.yol}`).toBeUndefined(); expect(i.basliklar.cookie).toBeUndefined(); }
    expect(sirali(m.map(i => `${i.yontem} ${i.yol} ${i.govde}`))).toEqual(sirali([
      `POST ${HATA_BILDIRIM_UCU} {bozuk`, `POST ${HATA_BILDIRIM_UCU} {}`, `GET ${HATA_OKUMA_UCU} `,
    ]));
  });

  it('uçlar canlıda YOK (404): ikisi de «KAYITLI DEĞİL» FAIL; betik KIRMIZI (eskiden adım 3 «yeni korumalı route yok» PASS yazardı)', async () => {
    const k = await post((i): Yanit | null => (i.yol === HATA_BILDIRIM_UCU || i.yol === HATA_OKUMA_UCU ? json(404, { error: 'yok' }) : null));
    expect(k.kod).toBe(1);
    expect(iceren(k.fail, 'HATA BİLDİRİMİ UCU KAYITLI DEĞİL', 'POST /api/istemci-hatasi -> 404')).toHaveLength(1);
    expect(iceren(k.fail, 'HATA OKUMA UCU KAYITLI DEĞİL', 'GET /api/istemci-hatalari -> 404')).toHaveLength(1);
    expect(iceren(k.fail, 'gövde ayrıştırma sondası beklenmedik yanıt', HATA_BILDIRIM_UCU).length + iceren(k.fail, HATA_BILDIRIM_UCU, '404').length).toBeGreaterThan(0);
  });

  it('16 KB ayrıştırıcı kimlikten SONRA bağlanmış (bozuk JSON → 401): GÖVDE AYRIŞTIRMA ZİNCİRDE DEĞİL FAIL; geçerli JSON sondası yine yeşil', async () => {
    const k = await post((i): Yanit | null => (i.yontem === 'POST' && i.yol === HATA_BILDIRIM_UCU ? json(401, { error: 'Missing Authorization header.' }) : null));
    expect(k.kod).toBe(1);
    expect(iceren(k.fail, 'GÖVDE AYRIŞTIRMA ZİNCİRDE DEĞİL', HATA_BILDIRIM_UCU)).toHaveLength(1);
    expect(iceren(k.pass, 'hata bildirimi ucu kayıtlı')).toHaveLength(1);
    expect(k.fail).toHaveLength(1);
  });

  it('kimlik kapısı YOK (kimliksiz POST 200 / GET 200): ikisi de FAIL, beklenmedik yanıtı ve kimlik kapısını söyler', async () => {
    const k = await post((i): Yanit | null => {
      if (i.yontem === 'POST' && i.yol === HATA_BILDIRIM_UCU && jsonMu(i.govde)) return json(200, { kaydedildi: true });
      if (i.yol === HATA_OKUMA_UCU) return json(200, { kayitlar: [] });
      return null;
    });
    expect(k.kod).toBe(1);
    expect(iceren(k.fail, 'hata bildirimi ucu sondası beklenmedik yanıt: 200', 'kimlik kapısı zincirde değil')).toHaveLength(1);
    expect(iceren(k.fail, 'hata okuma ucu sondası beklenmedik yanıt: 200')).toHaveLength(1);
  });

  it('429 (uca özel kova): FAIL ve «bekleyip yeniden çalıştırın» der — «kayıtlı değil» DENMEZ', async () => {
    const k = await post((i): Yanit | null => (i.yol === HATA_BILDIRIM_UCU && jsonMu(i.govde) ? json(429, { error: 'çok fazla' }) : null));
    expect(k.kod).toBe(1);
    expect(iceren(k.fail, 'POST /api/istemci-hatasi -> 429', 'bekleyip yeniden çalıştırın')).toHaveLength(1);
    expect(iceren(k.fail, 'KAYITLI DEĞİL', HATA_BILDIRIM_UCU)).toEqual([]);
    expect(bildirim(k).length).toBeGreaterThan(0);
  });
});

// ── Mikro rota kaydedicisi sondaları (YY-2.3 A0, betik adım 4f): `mikroRoutes.ts` bölünürken çağrılmayan alt kaydedici o grubun rotalarını
//    SESSİZCE düşürür; adım 3 yalnız `server.ts` farkına bakar. Aynı düzenek, aynı betik; sahte sunucu kayıtlı / kayıtsız (404) uç taklit eder. ──
describe.skipIf(process.platform === 'win32')('verify-deploy.sh post — Mikro rota kaydedicisi sondaları (YY-2.3)', { timeout: 60_000 }, () => {
  const mikroSatirlari = (satirlar: string[]): string[] => satirlar.filter(l => /mikro [a-z-]+ ucu|MİKRO [a-z-]+ UCU|mikro [a-z-]+ sondası/.test(l));
  const mikroIstekleri = (): Istek[] => istekler.filter(i => MIKRO_SONDALARI.some(m => m.yol === i.yol));
  const sondaIstegi = (i: Istek, m: { yontem: string; yol: string }): boolean => i.yontem === m.yontem && i.yol === m.yol;

  it('sağlıklı sunucu: her kaydedici grubu için bir PASS satırı, FAIL yok, çıkış kodu 0', async () => {
    const k = await post();
    expect(k.fail, k.cikti).toEqual([]);
    expect(k.kod).toBe(0);
    expect(MIKRO_SONDALARI.map(m => m.grup)).toEqual(['tani', 'okuma', 'sql-ice-aktarma', 'tam-ice-aktarma', 'pull', 'e-belge', 'yazan']);
    for (const m of MIKRO_SONDALARI) {
      expect(iceren(k.pass, `mikro ${m.grup} ucu kayıtlı ve kapı arkasında`, `${m.yontem} ${m.yol} (kimliksiz -> 401)`), m.grup).toHaveLength(1);
    }
    expect(mikroSatirlari(k.pass)).toHaveLength(MIKRO_SONDALARI.length);
  });

  it('sondalar canlıya YAZMAZ: kimlik / jeton / çerez taşımaz; istek kümesi kapalıdır (POST yalnız `{}`, GET gövdesiz)', async () => {
    await post();
    const m = mikroIstekleri();
    for (const i of m) {
      expect(i.basliklar.authorization, `${i.yontem} ${i.yol}`).toBeUndefined();
      expect(i.basliklar.cookie, `${i.yontem} ${i.yol}`).toBeUndefined();
      expect(i.basliklar['x-ops-token'], `${i.yontem} ${i.yol}`).toBeUndefined();
    }
    expect(sirali(m.map(i => `${i.yontem} ${i.yol} ${i.govde}`))).toEqual(sirali(
      MIKRO_SONDALARI.map(s => `${s.yontem} ${s.yol} ${s.yontem === 'POST' ? '{}' : ''}`),
    ));
  });

  for (const hedef of MIKRO_SONDALARI) {
    it(`${hedef.grup}: uç canlıda YOK (404) → yalnız o grup FAIL «KAYITLI DEĞİL», teşhis kaydediciyi söyler; betik KIRMIZI; öbür altı grup yeşil kalır`, async () => {
      const k = await post((i): Yanit | null => (sondaIstegi(i, hedef) ? json(404, { error: 'yok' }) : null));
      expect(k.kod).toBe(1);
      expect(iceren(k.fail, `MİKRO ${hedef.grup} UCU KAYITLI DEĞİL`, `${hedef.yontem} ${hedef.yol} -> 404`, 'kaydedici çağrılmamış')).toHaveLength(1);
      expect(k.fail).toHaveLength(1);
      expect(mikroSatirlari(k.pass)).toHaveLength(MIKRO_SONDALARI.length - 1);
    });
  }

  it('tanı ucu jetonsuz 403 (ops jetonu kapısı) PASS; öbür uçlar 403 dönerse FAIL (kimlik kapısı 401 verir; 403 başka bir kapıyı gösterir)', async () => {
    const tani = MIKRO_SONDALARI[0];
    const k = await post((i): Yanit | null => (sondaIstegi(i, tani) ? json(403, { error: 'forbidden' }) : null));
    expect(k.fail, k.cikti).toEqual([]);
    expect(iceren(k.pass, 'mikro tani ucu kayıtlı', `${tani.yontem} ${tani.yol} (kimliksiz -> 403)`)).toHaveLength(1);
    const yazan = MIKRO_SONDALARI[6];
    const k2 = await post((i): Yanit | null => (sondaIstegi(i, yazan) ? json(403, { error: 'forbidden' }) : null));
    expect(k2.kod).toBe(1);
    expect(iceren(k2.fail, 'mikro yazan ucu sondası beklenmedik yanıt: 403', 'beklenen: 401')).toHaveLength(1);
  });

  it('kimlik kapısı YOK (kimliksiz 200 / 400): FAIL ve beklenmedik yanıtı söyler — «kayıtlı değil» DENMEZ; tanı ucu 200 ise de FAIL', async () => {
    const k = await post((i): Yanit | null => {
      if (sondaIstegi(i, MIKRO_SONDALARI[0])) return json(200, { rapor: [] });
      if (sondaIstegi(i, MIKRO_SONDALARI[3])) return json(400, { error: 'gövde' });
      if (sondaIstegi(i, MIKRO_SONDALARI[6])) return json(200, { kaydedildi: true });
      return null;
    });
    expect(k.kod).toBe(1);
    expect(iceren(k.fail, 'mikro tani ucu sondası beklenmedik yanıt: 200', 'beklenen: 401 403')).toHaveLength(1);
    expect(iceren(k.fail, 'mikro tam-ice-aktarma ucu sondası beklenmedik yanıt: 400')).toHaveLength(1);
    expect(iceren(k.fail, 'mikro yazan ucu sondası beklenmedik yanıt: 200', 'kimlik kapısı zincirde değil')).toHaveLength(1);
    expect(k.fail).toHaveLength(3);
    expect(iceren(k.fail, 'KAYITLI DEĞİL')).toEqual([]);
  });

  it('429 (kimliksiz tavan): FAIL «ÖLÇÜLEMEDİ» ve «bekleyip yeniden çalıştırın» der — «kayıtlı değil» DENMEZ', async () => {
    const hedef = MIKRO_SONDALARI[2];
    const k = await post((i): Yanit | null => (sondaIstegi(i, hedef) ? json(429, { error: 'çok fazla' }) : null));
    expect(k.kod).toBe(1);
    expect(iceren(k.fail, `mikro ${hedef.grup} sondası ÖLÇÜLEMEDİ`, '429', 'bekleyip yeniden çalıştırın')).toHaveLength(1);
    expect(iceren(k.fail, 'KAYITLI DEĞİL')).toEqual([]);
  });

  it('yedi kaydedici grubu betikte sabit listedir: her grubun yolu kayıt dosyasında (mikro-rota-kumesi.json) var ve kapısı betiğin beklediği türde', () => {
    const kayit = JSON.parse(readFileSync(join(KOK, 'src', 'server', 'routes', 'kayit', 'mikro-rota-kumesi.json'), 'utf8')) as string[];
    const betik = readFileSync(BETIK, 'utf8');
    for (const m of MIKRO_SONDALARI) {
      expect(betik, m.grup).toContain(`${m.grup}|${m.yontem}|${m.yol}|${m.kabul.join(' ')}`);
      const satir = kayit.find(r => r.startsWith(`${m.yontem} ${m.yol} ::`));
      expect(satir, `${m.yontem} ${m.yol} kayıtta yok`).toBeDefined();
      // POST sondaları ve `status` kimlik kapısı arkasındadır (zincirin ilk halkası `auth`); tanı ucu ops jetonu kapısında (`H` yalnız).
      if (m.grup === 'tani') expect(satir).toMatch(/:: H$/);
      else expect(satir, m.grup).toMatch(/:: auth > /);
    }
  });
});

describe('verify-deploy.sh — tarayıcı hata bildirimi sondaları (kaynak çitleri, YY-1.1)', () => {
  const kod = readFileSync(BETIK, 'utf8').split('\n').map(s => s.replace(/^\s*#.*$/, ''));
  const metin = kod.join('\n');

  it('bozuk gövde sondası BODY_PROBES sabit listesinde; kimliksiz POST / GET sondaları geçerli JSON + Content-Type ile, kimlik TAŞIMADAN', () => {
    const govde = (kod.find(s => /^\s*BODY_PROBES="\$\{VERIFY_BODY_PROBE:-/.test(s)) ?? '').replace(/^\s*BODY_PROBES="\$\{VERIFY_BODY_PROBE:-/, '').replace(/\}"\s*$/, '').split(/\s+/);
    expect(govde).toContain(HATA_BILDIRIM_UCU);
    expect(govde).not.toContain(HATA_OKUMA_UCU);                        // okuma ucu GET: bozuk gövde sondası POST içindir
    const bolum = metin.slice(metin.indexOf('HATA_BILDIRIM_KOD=$('), metin.indexOf('HATA_OKUMA_KOD=$('));
    expect(bolum).toMatch(/-X POST -H 'Content-Type: application\/json' --data-binary '\{\}'/);
    expect(bolum).toContain('"$BASE_URL/api/istemci-hatasi"');
    expect(metin).toContain('"$BASE_URL/api/istemci-hatalari"');
    const son = metin.indexOf('esac', metin.indexOf('case "$HATA_OKUMA_KOD" in'));
    expect(son).toBeGreaterThan(metin.indexOf('HATA_OKUMA_KOD=$('));
    expect(metin.slice(metin.indexOf('HATA_BILDIRIM_KOD=$('), son)).not.toMatch(/Authorization|--cookie|X-Ops-Token/);
    // 401 PASS, 404 «KAYITLI DEĞİL», 429 ayrı mesaj: her ikisinde.
    expect(metin).toMatch(/case "\$HATA_BILDIRIM_KOD" in\n\s+401\) pass [^\n]+\n\s+404\) fail "HATA BİLDİRİMİ UCU KAYITLI DEĞİL[^\n]+\n\s+429\) fail/);
    expect(metin).toMatch(/case "\$HATA_OKUMA_KOD" in\n\s+401\) pass [^\n]+\n\s+404\) fail "HATA OKUMA UCU KAYITLI DEĞİL[^\n]+\n\s+429\) fail/);
  });
});

describe('verify-deploy.sh — mağaza dilim 2a + 2b sondaları (kaynak çitleri)', () => {
  const satirlar = readFileSync(BETIK, 'utf8').split('\n');
  const kod = satirlar.map(s => s.replace(/^\s*#.*$/, ''));
  const metin = kod.join('\n');

  it('ERP kökenindeki yedi mağaza ucu (2a dört + 2b üç) İKİ listede de aynı: bozuk JSON (BODY_PROBES) ve geçerli JSON (kimliksiz 401) — biri eksikse «rota var mı» ya da «zincir doğru mu» ölçülmez', () => {
    const govde = (kod.find(s => /^\s*BODY_PROBES="\$\{VERIFY_BODY_PROBE:-/.test(s)) ?? '').replace(/^\s*BODY_PROBES="\$\{VERIFY_BODY_PROBE:-/, '').replace(/\}"\s*$/, '').split(/\s+/);
    const gecerli = (kod.find(s => /^\s*MAGAZA_ERP_PROBES="/.test(s)) ?? '').replace(/^\s*MAGAZA_ERP_PROBES="/, '').replace(/"\s*$/, '').split(/\s+/);
    expect(gecerli).toEqual(ERP_UCLARI);
    for (const uc of ERP_UCLARI) expect(govde, uc).toContain(uc);
    expect(govde.length).toBeGreaterThan(ERP_UCLARI.length);   // öbür rota gruplarının sondaları yerinde
    // Geçerli JSON sondası gövdeyi `{}` ile ve Content-Type ile yollar (içerik türü yoksa ayrıştırıcı atlar, ölçüm bozulur).
    const dongu = metin.slice(metin.indexOf('for ERP_PROBE in $MAGAZA_ERP_PROBES; do'));
    expect(dongu.slice(0, dongu.indexOf('done'))).toMatch(/-X POST -H 'Content-Type: application\/json' --data-binary '\{\}'/);
    // (2b) Sorgu dizeli varyant listelerde DEĞİL (kabukta `?` dosya adı kalıbıdır): tırnak içinde, ayrı sondada, TEK kez istenir.
    expect([...govde, ...gecerli].filter(uc => uc.includes('?'))).toEqual([]);
    expect(metin).toContain(`REVIZE_PROBE="${REVIZE_UCU}"`);
    expect(metin.split('"$BASE_URL$REVIZE_PROBE"').length - 1).toBe(1);
    const revize = metin.slice(metin.indexOf('REVIZE_PROBE="'), metin.indexOf('case "$RCODE" in'));
    expect(revize).toMatch(/-X POST -H 'Content-Type: application\/json' --data-binary '\{\}'/);
    // 401 PASS; 400 ayrı teşhis (sıra bozuk) — genel «beklenmedik yanıt» dalına düşmez.
    expect(metin).toMatch(/case "\$RCODE" in\n\s+401\) pass [^\n]+\n\s+400\) fail "REVİZE BİLDİRİMİ UCUNDA SIRA BOZUK/);
  });

  it('mağaza / panel / ERP / istemci sondalarının hiçbiri kimlik, çerez ya da ops jetonu taşımaz (oturum açmaz); kimlik taşıyan tek curl auth zinciri sondası', () => {
    // Devam satırlı (`\`) curl çağrıları da kapsansın diye satır değil bütün kod metni taranır.
    const kimlikBasligi = metin.match(/-H ["']Authorization: [^"']*["'] "?\$?[A-Za-z_{}]*"?/g) ?? [];
    expect(kimlikBasligi).toEqual(Array(2).fill('-H "Authorization: Bearer gecersiz.token.degeri" "$AUTH_URL"'));
    expect(metin).not.toMatch(/--cookie|--cookie-jar|X-Ops-Token|--user\b|\scurl[^\n]*\s-[bu]\s/);
  });

  it('oturum sondasının gövdesi rota şemasına UYAR (401 kod aramasından gelir, şema 400\'ünden değil) ve gerçek bir kod OLAMAZ', () => {
    const eslesme = /-d '(\{"kod":"[^']+\})' "\$PU\/oturum"/.exec(metin);
    expect(eslesme).not.toBeNull();
    const govde: unknown = JSON.parse(eslesme?.[1] ?? '{}');
    expect(PanelOturumGovdesi.safeParse(govde).success).toBe(true);
    expect(govde).toEqual({ kod: 'A'.repeat(43), dogrulayici: 'A'.repeat(43) });
    expect(MAGAZA_PANEL_43_DESENI.test('A'.repeat(43))).toBe(true);
  });

  it('(H19) bayi oturum sondasının gövdesi panelinkiyle AYNI ve rota şemasına UYAR; bayi sondaları ortak işlevden, panel kalıbıyla', () => {
    const panel = /-d '(\{"kod":"[^']+\})' "\$PU\/oturum"/.exec(metin);
    const bayi = /-d '(\{"kod":"[^']+\})' "\$BU\/oturum"/.exec(metin);
    expect(bayi).not.toBeNull();
    expect(bayi?.[1]).toBe(panel?.[1]);
    expect(PanelOturumGovdesi.safeParse(JSON.parse(bayi?.[1] ?? '{}')).success).toBe(true);
    expect(metin).toContain('BU="$MU/bayi"');
    // Türe özgü dört değer TEK tabloda; panel satırı eski metinleri AYNEN üretir.
    expect(metin).toContain(`panel) ZET="site paneli"; ZETB="SİTE PANELİ"; ZISARET="panel-yapilandirilmamis"; ZORTAM="MAGAZA_PANEL_DONUS"; ZRUSE="/panel"; ZMODUL="magazaPanelZinciri" ;;`);
    expect(metin).toContain(`bayi)  ZET="site bayi ekranı"; ZETB="SİTE BAYİ EKRANI"; ZISARET="bayi-yapilandirilmamis"; ZORTAM="MAGAZA_BAYI_DONUS"; ZRUSE="/bayi"; ZMODUL="magazaBayiZinciri" ;;`);
    expect(kod.filter(s => /^\s*(panel|bayi)_sonda\(\) \{ zincir_sonda (panel|bayi) "\$@"; \}$/.test(s))).toHaveLength(2);
    expect(kod.filter(s => /^\s*PY=\$\(curl /.test(s))).toHaveLength(1);   // tek curl satırı: iki tür AYNI istekle ölçülür
    expect(metin.split('bayi_sonda "').length - 1).toBe(BAYI_SONDALARI.length);
    expect(metin).toContain(`bayi_sonda "çıkış (belirteçsiz)" 401 -X POST -H "Content-Type: application/json" -d '{}' "$BU/cikis"`);
    expect(metin).toContain(`BAYI_HESAP_PROBE="${BAYI_HESAP_UCU}"`);
  });

  // 2026-10-21 (B parçası, H16 — BİLEREK ÇEVRİLDİ): A parçasında bu çit «istemci kaynağında yol YOK, betikte sonda YOK» diyordu ve yol
  // yazılınca kırmızıya dönüp sondayı hatırlatacaktı. Yol artık istemcide (tek yer: lib/magazaPanelBaglan); sonda 8. adımda.
  it('(H19 + H16) bayi onay sayfasının istemci paketi sondası 8. adımda: yol metni ANA BETİKTE aranır (SPA yedeğine güvenilmez), yol istemci kaynağında TEK yerde', () => {
    const YOL = '/magaza-bayi-baglan';
    const istemci = kaynakDosyalari(SRC_KOK).filter(d => !/\/src\/(server|test)\//.test(d));
    expect(istemci.filter(d => kodSatirlari(d).some(k => k.kod.includes(YOL))).map(gorece)).toEqual(['src/lib/magazaPanelBaglan.ts']);
    expect(metin).toContain(`grep -q '/magaza-bayi-baglan' "$IDOSYA"`);
    expect(metin).not.toMatch(/curl[^\n]*"\$BASE_URL\/magaza-bayi-baglan/);
    expect(metin.split("'/magaza-bayi-baglan'").length - 1).toBe(1);
  }, 60_000);

  it('panel sondaları sabit sahte talep kimliğiyle ve izinli kökenle gider; takip sondasının gövdesi tek yerde', () => {
    expect(metin).toContain(`PANEL_SIFIR="${KIMLIK}"`);
    expect(metin).toContain('"$PU/siparisler/$PANEL_SIFIR/kalem-teslim"');
    expect(metin).toContain('"$PU/siparisler/$PANEL_SIFIR/etiket-basildi"');
    expect(metin).toContain(`panel_sonda "silme (belirteçsiz)" 401 -X POST -H "Content-Type: application/json" -d '{}' "$PU/siparisler/$PANEL_SIFIR/sil"`);   // dilim 2b
    expect(metin).toMatch(/PY=\$\(curl -s --max-time 20 -w '\\n%\{http_code\}' -H "Origin: \$MK" "\$@" 2>\/dev\/null\)/);
    expect(metin.split(`-d '${TAKIP_GOVDESI}' "$MU/siparis-durumu"`).length - 1).toBe(1);
    expect(metin).not.toContain('hazir-degil (dilim 2\'ye kadar beklenen)');   // dilim 1'in «503 beklenir» sondası kalktı
  });

  it('istemci sondası SPA yedeğine güvenmez: betik `/magaza-panel-baglan` adresini İSTEMEZ, ana betiğin İÇİNDE arar; geçici dosyayı siler', () => {
    expect(metin).not.toMatch(/curl[^\n]*"\$BASE_URL\/magaza-panel-baglan/);
    expect(metin).toContain(`grep -oE '/assets/index-[A-Za-z0-9_-]+\\.js'`);
    expect(metin).toContain(`grep -q '/magaza-panel-baglan' "$IDOSYA"`);
    expect(metin).toContain('rm -f "$IDOSYA"');
  });

  it.each(['/magaza-panel-baglan', '/magaza-bayi-baglan'])('istemci sondasının VARSAYIMI (%s): yol metni giriş betiğinin STATİK içe aktarım kapanışındadır (yalnız tembel yüklenen bir sayfada dursaydı sonda canlıda yanlış FAIL verirdi)', (YOL) => {
    const yoluTasiyan = (dosya: string): boolean => kodSatirlari(dosya).some(k => k.kod.includes(YOL));
    // İstemci kaynakları: `src/` altında sunucu ve test yardımcıları dışındaki her şey.
    const istemci = kaynakDosyalari(SRC_KOK).filter(d => !/\/src\/(server|test)\//.test(d));
    const tasiyanlar = istemci.filter(yoluTasiyan);
    // Onay sayfası (§ 5.3) yoksa çit KIRMIZIDIR (atlanmaz): sonda 7 bunu canlıda ancak kesintili yayından SONRA görürdü.
    expect(tasiyanlar.map(gorece), `istemci kaynağında ${YOL} yok: onay sayfası yazılmadı ya da yol sabiti istemci kaynağından çıktı — sonda canlıda FAIL verir`).not.toEqual([]);
    // Giriş betiğinden (`index.html` → `src/main.tsx`) STATİK içe aktarımlarla erişilen dosyalar: Vite bunları ana betiğe
    // (`/assets/index-….js`) ya da onun ön yüklediği parçalara koyar; `import(…)` / `lazy(…)` hedefleri ayrı parçadır.
    const coz = (kimden: string, hedef: string): string | null => {
      const taban = hedef.startsWith('@/') ? resolve(KOK, hedef.slice(2)) : hedef.startsWith('.') ? resolve(dirname(kimden), hedef) : null;
      if (taban === null) return null;
      const govde = taban.replace(/\.(js|jsx)$/, '');
      for (const aday of [taban, `${govde}.ts`, `${govde}.tsx`, join(govde, 'index.ts'), join(govde, 'index.tsx')]) {
        if (/\.tsx?$/.test(aday) && existsSync(aday)) return aday;
      }
      return null;
    };
    const statikKomsular = (dosya: string): string[] => {
      const kaynak = kodSatirlari(dosya).map(k => k.kod).join('\n');
      const hedefler = [
        ...[...kaynak.matchAll(/^\s*(?:import|export)\s+(?!type\s)[^;]*?from\s+['"]([^'"]+)['"]/gm)].map(e => e[1]),
        ...[...kaynak.matchAll(/^\s*import\s+['"]([^'"]+)['"]/gm)].map(e => e[1]),
      ];
      return hedefler.map(h => coz(dosya, h)).filter((y): y is string => y !== null);
    };
    const giris = join(SRC_KOK, 'main.tsx');
    expect(existsSync(giris)).toBe(true);
    expect(readFileSync(join(KOK, 'index.html'), 'utf8')).toContain('src="/src/main.tsx"');
    const gorulen = new Set<string>();
    const yigin = [giris];
    for (let d = yigin.pop(); d !== undefined; d = yigin.pop()) {
      if (gorulen.has(d)) continue;
      gorulen.add(d);
      yigin.push(...statikKomsular(d));
    }
    expect(gorulen.has(join(SRC_KOK, 'App.tsx'))).toBe(true);   // yürüyücünün kendisi: App.tsx giriş betiğinden statik erişilir
    const statikte = tasiyanlar.filter(d => gorulen.has(d));
    expect(statikte.map(gorece), `yol metnini taşıyan dosyalar: ${tasiyanlar.map(gorece).join(', ')}`).not.toEqual([]);
  }, 60_000);   // `src/`in tamamı tek testte taranır: yük altında 5 sn'lik varsayılan süre yetmez (depo kalıbı)

  it('`post` dalının yapısı bozulmadı: satır başındaki iki `else` (kip dalı + özet) ve tek `magaza` köken değişkeni', () => {
    expect(kod.filter(s => s === 'else')).toHaveLength(2);
    expect(kod.filter(s => /^\s*MK="\$\{MAGAZA_KOKEN:-https:\/\/www\.cetpa\.com\.tr\}"$/.test(s))).toHaveLength(1);
    expect(kod.filter(s => /^\s*MU="\$BASE_URL\/api\/magaza"$/.test(s))).toHaveLength(1);
  });
});

describe.skipIf(process.platform === 'win32')('verify-deploy.sh post — firma kimliği ucu sondası', { timeout: 60_000 }, () => {
  it('sağlıklı sunucu: PASS; sonda kimlik / çerez taşımaz, tek GET', async () => {
    const k = await post();
    expect(iceren(k.pass, 'firma kimliği ucu kayıtlı', `GET ${FIRMA_KIMLIGI_UCU} (kimliksiz -> 401)`), k.cikti).toHaveLength(1);
    const sondalar = istekler.filter(i => i.yol === FIRMA_KIMLIGI_UCU);
    expect(sondalar.map(i => i.yontem)).toEqual(['GET']);
    expect(sondalar[0].basliklar.authorization).toBeUndefined();
    expect(sondalar[0].basliklar.cookie).toBeUndefined();
  });

  it.each([
    [404, ['FİRMA KİMLİĞİ UCU KAYITLI DEĞİL', '-> 404']],
    [200, ['firma kimliği ucu sondası beklenmedik yanıt: 200', 'kimlik kapısı zincirde değil']],
    [429, ['-> 429', 'bekleyip yeniden çalıştırın']],
  ] as Array<[number, string[]]>)('uç %i dönerse TEK FAIL ve kendi iletisi', async (kod, parcalar) => {
    const k = await post(i => (i.yol === FIRMA_KIMLIGI_UCU ? json(kod, { error: 'x' }) : null));
    expect(k.kod).toBe(1);
    expect(k.fail, k.cikti).toHaveLength(1);
    expect(iceren(k.fail, FIRMA_KIMLIGI_UCU, ...parcalar), k.cikti).toHaveLength(1);
  });
});

describe.skipIf(process.platform === 'win32')('verify-deploy.sh post — banka ekstresi uçları sondası', { timeout: 60_000 }, () => {
  const ekstreIstekleri = (): Istek[] => istekler.filter(i => i.yol === EKSTRE_UCU || i.yol === EKSTRE_PARTI_UCU);

  it('sağlıklı sunucu: üç PASS; istek kümesi kapalı (bozuk gövde + `{}` + tünelli geri alma), kimlik / çerez yok', async () => {
    const k = await post();
    expect(k.fail, k.cikti).toEqual([]);
    expect(iceren(k.pass, 'gövde ayrıştırma zincirde', `${EKSTRE_UCU} (bozuk JSON -> 400)`), k.cikti).toHaveLength(1);
    expect(iceren(k.pass, 'banka ekstresi ucu kayıtlı', `POST ${EKSTRE_UCU} (kimliksiz {} -> 401)`), k.cikti).toHaveLength(1);
    expect(iceren(k.pass, 'banka ekstresi geri alma ucu kayıtlı', EKSTRE_PARTI_UCU, '(kimliksiz -> 401)'), k.cikti).toHaveLength(1);
    const m = ekstreIstekleri();
    for (const i of m) { expect(i.basliklar.authorization, i.yol).toBeUndefined(); expect(i.basliklar.cookie, i.yol).toBeUndefined(); }
    expect(sirali(m.map(i => `${i.yontem} ${i.yol} ${String(i.basliklar['x-cetpa-method'] ?? '-')} ${i.govde}`))).toEqual(sirali([
      `POST ${EKSTRE_UCU} - {bozuk`, `POST ${EKSTRE_UCU} - {}`, `POST ${EKSTRE_PARTI_UCU} DELETE {}`,
    ]));
  });

  it.each([
    [404, 'BANKA EKSTRESİ UCU KAYITLI DEĞİL', 'BANKA EKSTRESİ GERİ ALMA UCU KAYITLI DEĞİL'],
    [200, 'banka ekstresi ucu sondası beklenmedik yanıt: 200', 'banka ekstresi geri alma sondası beklenmedik yanıt: 200'],
    [429, `POST ${EKSTRE_UCU} -> 429`, `${EKSTRE_PARTI_UCU} -> 429`],
  ] as Array<[number, string, string]>)('uç %i dönerse (geçerli JSON) her biri kendi iletisiyle FAIL', async (kod, ekstreIletisi, partiIletisi) => {
    const k = await post(i => ((i.yol === EKSTRE_UCU && jsonMu(i.govde)) || i.yol === EKSTRE_PARTI_UCU ? json(kod, { error: 'x' }) : null));
    expect(k.kod).toBe(1);
    expect(k.fail, k.cikti).toHaveLength(2);
    expect(iceren(k.fail, ekstreIletisi), k.cikti).toHaveLength(1);
    expect(iceren(k.fail, partiIletisi), k.cikti).toHaveLength(1);
  });
});

describe.skipIf(process.platform === 'win32')('verify-deploy.sh post — tahsilat makbuzu uçları sondası', { timeout: 60_000 }, () => {
  const makbuzIstekleri = (): Istek[] => istekler.filter(i => i.yol.startsWith('/api/muhasebe/tahsilat-makbuzu/') || i.yol === MAKBUZ_EKLERI_UCU);

  it('sağlıklı sunucu: beş PASS; istek kümesi kapalı (GET, `{}`, tünelli PUT), kimlik / çerez yok', async () => {
    const k = await post();
    expect(k.fail, k.cikti).toEqual([]);
    expect(iceren(k.pass, 'makbuz ucu kayıtlı'), k.cikti).toHaveLength(5);
    const m = makbuzIstekleri();
    for (const i of m) { expect(i.basliklar.authorization, i.yol).toBeUndefined(); expect(i.basliklar.cookie, i.yol).toBeUndefined(); }
    expect(sirali(m.map(i => `${i.yontem} ${i.yol} ${String(i.basliklar['x-cetpa-method'] ?? '-')} ${i.govde}`))).toEqual(sirali([
      `GET ${MAKBUZ_BASIM_UCU} - `, `GET ${MAKBUZ_ONIZLEME_UCU} - `, `POST ${MAKBUZ_VER_UCU} - {}`,
      `GET ${MAKBUZ_EKLERI_UCU} - `, `POST ${MAKBUZ_EKLERI_UCU} PUT {}`,
    ]));
  });

  it.each([
    [404, 'MAKBUZ UCU KAYITLI DEĞİL'],
    [200, 'makbuz ucu sondası beklenmedik yanıt: 200'],
    [429, 'bekleyip yeniden çalıştırın'],
  ] as Array<[number, string]>)('uç %i dönerse her sonda kendi iletisiyle FAIL', async (kod, ileti) => {
    const k = await post(i => (i.yol.startsWith('/api/muhasebe/tahsilat-makbuzu/') || i.yol === MAKBUZ_EKLERI_UCU ? json(kod, { error: 'x' }) : null));
    expect(k.kod).toBe(1);
    expect(k.fail, k.cikti).toHaveLength(5);
    expect(iceren(k.fail, ileti), k.cikti).toHaveLength(5);
  });
});

describe.skipIf(process.platform === 'win32')('verify-deploy.sh post — onay talebi uçları sondası', { timeout: 60_000 }, () => {
  const onayIstekleri = (): Istek[] => istekler.filter(i => i.yol.startsWith('/api/onay/'));
  const onayUcu = (i: Istek, sonda: string): boolean => `${i.yontem} ${i.yol}` === sonda && (i.yontem === 'GET' || jsonMu(i.govde));

  it('sağlıklı sunucu: üç uç PASS + iki POST\'ta bozuk JSON → 400; istek kümesi kapalı (bozuk gövde, `{}`, GET), kimlik / çerez yok', async () => {
    const k = await post();
    expect(k.fail, k.cikti).toEqual([]);
    expect(k.kod).toBe(0);
    for (const sonda of ONAY_SONDALARI) expect(iceren(k.pass, 'onay ucu kayıtlı', `${sonda} (kimliksiz`, '-> 401)'), sonda).toHaveLength(1);
    for (const uc of [ONAY_TALEP_UCU, ONAY_KARAR_UCU]) {
      expect(iceren(k.pass, 'gövde ayrıştırma zincirde', `${uc} (bozuk JSON -> 400)`), uc).toHaveLength(1);
    }
    const m = onayIstekleri();
    for (const i of m) { expect(i.basliklar.authorization, i.yol).toBeUndefined(); expect(i.basliklar.cookie, i.yol).toBeUndefined(); }
    expect(sirali(m.map(i => `${i.yontem} ${i.yol} ${i.govde}`))).toEqual(sirali([
      `GET ${ONAY_LISTE_UCU} `,
      `POST ${ONAY_TALEP_UCU} {bozuk`, `POST ${ONAY_TALEP_UCU} {}`,
      `POST ${ONAY_KARAR_UCU} {bozuk`, `POST ${ONAY_KARAR_UCU} {}`,
    ]));
  });

  it.each(ONAY_SONDALARI)('%s canlıda YOK (404) → TEK FAIL «KAYITLI DEĞİL»; öbür iki onay sondası yeşil kalır', async sonda => {
    const k = await post(i => (onayUcu(i, sonda) ? json(404, { error: 'yok' }) : null));
    expect(k.kod).toBe(1);
    expect(k.fail, k.cikti).toHaveLength(1);
    expect(iceren(k.fail, 'ONAY UCU KAYITLI DEĞİL', `${sonda} -> 404`, 'onayRoutes'), k.cikti).toHaveLength(1);
    expect(iceren(k.pass, 'onay ucu kayıtlı'), k.cikti).toHaveLength(2);
  });

  it.each([
    [200, ['onay ucu sondası beklenmedik yanıt: 200', 'kimlik kapısı zincirde değil']],
    [400, ['onay ucu sondası beklenmedik yanıt: 400', 'kimlik kapısı zincirde değil']],
    [429, ['-> 429', 'bekleyip yeniden çalıştırın']],
  ] as Array<[number, string[]]>)('uç %i dönerse (bozuk olmayan istek) her sonda kendi iletisiyle FAIL', async (kod, parcalar) => {
    const k = await post(i => (ONAY_SONDALARI.some(s => onayUcu(i, s)) ? json(kod, { error: 'x' }) : null));
    expect(k.kod).toBe(1);
    expect(k.fail, k.cikti).toHaveLength(3);
    for (const sonda of ONAY_SONDALARI) expect(iceren(k.fail, sonda, ...parcalar), sonda).toHaveLength(1);
  });

  it.each([ONAY_TALEP_UCU, ONAY_KARAR_UCU])('%s bozuk JSON\'a 401 dönerse (rota gövde ayrıştırıcıdan ÖNCE kayıtlı) TEK FAIL «ZİNCİRDE DEĞİL»', async uc => {
    const k = await post(i => (i.yol === uc && !jsonMu(i.govde) ? json(401, { error: 'x' }) : null));
    expect(k.kod).toBe(1);
    expect(k.fail, k.cikti).toHaveLength(1);
    expect(iceren(k.fail, 'GÖVDE AYRIŞTIRMA ZİNCİRDE DEĞİL', uc), k.cikti).toHaveLength(1);
  });
});

describe.skipIf(process.platform === 'win32')('verify-deploy.sh post — satın alma siparişi uçları sondası', { timeout: 60_000 }, () => {
  const satinAlmaIstekleri = (): Istek[] => istekler.filter(i => i.yol.startsWith('/api/satin-alma/'));

  it('sağlıklı sunucu: üç uç PASS + bozuk JSON → 400; istek kümesi kapalı (bozuk gövde, `{}`), kimlik / çerez yok', async () => {
    const k = await post();
    expect(k.fail, k.cikti).toEqual([]);
    expect(k.kod).toBe(0);
    for (const uc of SATIN_ALMA_UCLARI) {
      expect(iceren(k.pass, 'satın alma ucu kayıtlı', `POST ${uc} (kimliksiz`, '-> 401)'), uc).toHaveLength(1);
      expect(iceren(k.pass, 'gövde ayrıştırma zincirde', `${uc} (bozuk JSON -> 400)`), uc).toHaveLength(1);
    }
    const m = satinAlmaIstekleri();
    for (const i of m) { expect(i.basliklar.authorization, i.yol).toBeUndefined(); expect(i.basliklar.cookie, i.yol).toBeUndefined(); }
    expect(sirali(m.map(i => `${i.yontem} ${i.yol} ${i.govde}`))).toEqual(sirali(
      SATIN_ALMA_UCLARI.flatMap(uc => [`POST ${uc} {bozuk`, `POST ${uc} {}`]),
    ));
  });

  it.each(SATIN_ALMA_UCLARI)('%s canlıda YOK (404) → TEK FAIL «KAYITLI DEĞİL»; öbür iki sonda yeşil kalır', async uc => {
    const k = await post(i => (i.yol === uc && jsonMu(i.govde) ? json(404, { error: 'yok' }) : null));
    expect(k.kod).toBe(1);
    expect(k.fail, k.cikti).toHaveLength(1);
    expect(iceren(k.fail, 'SATIN ALMA UCU KAYITLI DEĞİL', `POST ${uc} -> 404`, 'onayRoutes'), k.cikti).toHaveLength(1);
    expect(iceren(k.pass, 'satın alma ucu kayıtlı'), k.cikti).toHaveLength(2);
  });

  it.each([
    [200, ['satın alma ucu sondası beklenmedik yanıt: 200', 'kimlik kapısı zincirde değil']],
    [429, ['-> 429', 'bekleyip yeniden çalıştırın']],
  ] as Array<[number, string[]]>)('uç %i dönerse (bozuk olmayan istek) her sonda kendi iletisiyle FAIL', async (kod, parcalar) => {
    const k = await post(i => (SATIN_ALMA_UCLARI.includes(i.yol) && jsonMu(i.govde) ? json(kod, { error: 'x' }) : null));
    expect(k.kod).toBe(1);
    expect(k.fail, k.cikti).toHaveLength(3);
    // İleti biçimi: «POST <uç> -> 429 …» ya da «… (POST <uç>; …)» — yol sınırı boşluk ya da noktalı virgül (kısa yol uzunun önekidir).
    for (const uc of SATIN_ALMA_UCLARI) expect(k.fail.filter(f => (f.includes(`POST ${uc} `) || f.includes(`POST ${uc};`)) && parcalar.every(x => f.includes(x))), uc).toHaveLength(1);
  });

  it.each(SATIN_ALMA_UCLARI)('%s bozuk JSON\'a 401 dönerse (rota gövde ayrıştırıcıdan ÖNCE kayıtlı) TEK FAIL «ZİNCİRDE DEĞİL»', async uc => {
    const k = await post(i => (i.yol === uc && !jsonMu(i.govde) ? json(401, { error: 'x' }) : null));
    expect(k.kod).toBe(1);
    expect(k.fail, k.cikti).toHaveLength(1);
    expect(iceren(k.fail, 'GÖVDE AYRIŞTIRMA ZİNCİRDE DEĞİL', uc), k.cikti).toHaveLength(1);
  });
});
