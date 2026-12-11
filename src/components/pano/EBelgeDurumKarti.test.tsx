/**
 * EBelgeDurumKarti.test.tsx — Pano'daki «E-Belge» kartı sekmeye erişemeyen rolde ÇİZİLMEZ (rol kararları inceleme
 * düzeltmesi, 2026-10-17; H2 / İ3) ve GERÇEK GİB durumunu gösterir (şartname «e-belge gece» EG8 / EG9, 08.12.2026).
 *
 * Bulgu 1: H2'den sonra Satış ve Lojistik e-Belge sekmesini kaybetti, ama panodaki kart koşulsuz çiziliyordu; tıklama
 * App.tsx'in sessiz geri çevirmesine düşüyordu (ölü giriş). Kart artık `canAccess('ebelge')` sorar.
 * Bulgu 2: kart `gibConnected` depo alanını okuyordu; o alanı hiçbir kod yazmıyordu, kart her zaman «GİB Bağlı Değil» diyordu.
 * Kart artık sunucunun yazdığı son GİB durum sorgusunu okur (`useEBelgeOzeti`); durum bilinmiyorsa «—», «bağlı değil» DENMEZ.
 *
 * Erişim kümesi ELLE yazılmaz: App.tsx TAB_PERMISSIONS'taki `ebelge` satırından okunur ve App.tsx'teki `canAccess`
 * gövdesiyle (tam ∪ salt okunur) aynı kuralla kurulur — gövde de aşağıda kilitlidir. Bileşen GERÇEKTEN çizilir; rol gerçek
 * depodan, isteğin kapısı gerçek ortak tablodan geçer. Yalnız ağ (`authFetch`) sahte; saat sabitlenir (yalnız `Date`).
 * Çit: kart panoda tek yerde, `canAccess` panoya App.tsx'ten geçer, nitelik iki katmanda da ZORUNLU; ölü `gibConnected` zinciri yok.
 */
import { describe, it, expect, vi, beforeAll, afterAll, beforeEach, afterEach } from 'vitest';
import { join } from 'node:path';
import { render, screen, fireEvent, cleanup, within, act } from '@testing-library/react';
import EBelgeDurumKarti from './EBelgeDurumKarti';
import { UserRole } from '../../types';
import { APP_ROLES, type AppRole } from '../../lib/rbac';
import { useAppStore } from '../../store/appStore';
import { ucKapisindanGecer } from '../../lib/mikroUcKapilari';
import { SRC_KOK, kodSatirlari } from '../../test/kaynakTarama';

const authFetch = vi.fn();
vi.mock('../../services/authFetch', () => ({ authFetch: (...a: unknown[]) => authFetch(...a) }));

const APP = kodSatirlari(join(SRC_KOK, 'App.tsx')).map(s => s.kod.trim());
const PANO = kodSatirlari(join(SRC_KOK, 'pages', 'DashboardPage.tsx')).map(s => s.kod.trim());
const TABLO = kodSatirlari(join(SRC_KOK, 'lib', 'sekmeYetkileri.ts')).map(s => s.kod.trim());   // TAB_PERMISSIONS (O4-B4'te App.tsx'ten taşındı)
const KART = kodSatirlari(join(SRC_KOK, 'components', 'pano', 'EBelgeDurumKarti.tsx')).map(s => s.kod.trim());
const DEPO = kodSatirlari(join(SRC_KOK, 'store', 'dataStore.ts')).map(s => s.kod.trim());
const adet = (satirlar: string[], parca: string): number => satirlar.filter(k => k.includes(parca)).length;

/** TAB_PERMISSIONS'tan (lib/sekmeYetkileri.ts) bir sekmenin tam + salt okunur rolleri. Satır bulunamazsa fırlatır. */
function sekmeRolleri(sekme: string): { full: string[]; readonly: string[] } {
  const bas = TABLO.indexOf('export const TAB_PERMISSIONS: Record<string, { full: UserRole[]; readonly: UserRole[] }> = {');
  if (bas < 0) throw new Error('sekmeYetkileri.ts: TAB_PERMISSIONS bulunamadı');
  const bit = TABLO.indexOf('};', bas);
  const satir = TABLO.slice(bas + 1, bit).find(k => k.startsWith(`${sekme}:`));
  const m = satir && /\{\s*full:\s*\[([^\]]*)\],\s*readonly:\s*\[([^\]]*)\]\s*\}/.exec(satir);
  if (!m) throw new Error(`sekmeYetkileri.ts TAB_PERMISSIONS: '${sekme}' satırı okunamadı`);
  const roller = (liste: string): string[] => [...liste.matchAll(/UserRole\.(\w+)/g)].map(x => {
    const deger = UserRole[x[1] as keyof typeof UserRole];
    if (deger === undefined) throw new Error(`UserRole.${x[1]} tanımsız`);
    return deger;
  });
  return { full: roller(m[1]), readonly: roller(m[2]) };
}
/** App.tsx `canAccess` kuralı (gövdesi aşağıda kilitli): tablo satırı yoksa izin, varsa tam ∪ salt okunur. */
const canAccessRol = (rol: AppRole) => (tab: string): boolean => {
  const izin = sekmeRolleri(tab);
  return izin.full.includes(rol) || izin.readonly.includes(rol);
};
const kart = () => screen.queryByRole('button', { name: /E-Belge/ });
const kartEn = () => screen.queryByRole('button', { name: /E-Doc/ });
const TUM_ROLLER = Object.values(UserRole);

// ── Sahte sunucu yanıtı + sabit saat ────────────────────────────────────────────────────────────────────────────────────
/** «Şimdi»: 08.12.2026 12:00 İstanbul. Taze / bayat sınırı (36 saat) buna göre ölçülür. */
const SIMDI = new Date('2026-12-08T09:00:00.000Z');
/** 08.12.2026 03:21 İstanbul (UTC 00:21): gece sorgusunun saati. UTC gününde de 08.12; saat farkı ekrandaki «03:21»dedir. */
const GECE = '2026-12-08T00:21:00.000Z';
/** 08.12.2026 01:30 İstanbul = UTC 07.12 22:30: İstanbul dışı bir dilimle biçimlenirse GÜN de değişir («07.12»). */
const GECE_YARISI_SONRASI = '2026-12-07T22:30:00.000Z';
/** 05.12.2026 03:21 İstanbul: 80 saat 39 dk önce → 3 gün. */
const UC_GUN_ONCE = '2026-12-05T00:21:00.000Z';

interface Blok { basarili: boolean; zaman: string; not: string }
const yanit = (govde: unknown, ok = true) => Promise.resolve({ ok, json: () => Promise.resolve(govde) });
const ozet = (durumSorgu: Blok | null) => ({ success: true, durumSorgu, gelen: null, eIrsaliyeGiden: null, eIrsaliyeGelen: null });
const basarili = (zaman: string): Blok => ({ basarili: true, zaman, not: '12 belge soruldu' });
const basarisiz = (zaman: string): Blok => ({ basarili: false, zaman, not: 'Mikro yanıt vermedi' });
const ozetIstekleri = () => authFetch.mock.calls.map(c => String(c[0]));

function ciz(rol: UserRole, dil: 'tr' | 'en' = 'tr', canAccess: (tab: string) => boolean = canAccessRol(rol), ac: (tab: string) => void = () => {}) {
  useAppStore.setState({ userRole: rol });
  return render(<EBelgeDurumKarti canAccess={canAccess} setActiveTab={ac} currentLanguage={dil} />);
}
/** Kartın iki satırı: ana (büyük) metin ve nokta yanındaki alt metin; alt metnin rengi durumun tonudur. */
async function beklenen(dugme: HTMLElement | null, ana: string, alt: string, ton: 'green' | 'amber' | 'red' | 'gray') {
  if (!dugme) throw new Error('kart çizilmedi');
  const anaOge = await within(dugme).findByText(ana);
  expect(anaOge.tagName).toBe('P');
  const altOge = within(dugme).getByText(alt);
  expect(altOge.className, `${alt} tonu`).toContain(`text-${ton}-`);
  const nokta = altOge.previousElementSibling;
  expect(nokta?.className, `${alt} nokta tonu`).toContain(`bg-${ton}-`);
}

// Makinenin saat dilimi İstanbul olduğunda «İstanbul saatiyle» iddiası kendiliğinden geçerdi: süreç dilimi bu dosya boyunca
// başka bir dilime çekilir (çatallanmış süreçte etkir; etkimeyen havuzda iddialar yine doğru beklentiyle koşar).
const ASIL_TZ = process.env.TZ;
beforeAll(() => { process.env.TZ = 'America/New_York'; });
afterAll(() => { if (ASIL_TZ === undefined) delete process.env.TZ; else process.env.TZ = ASIL_TZ; });

beforeEach(() => {
  authFetch.mockReset();
  authFetch.mockImplementation(() => yanit(ozet(basarili(GECE))));
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(SIMDI);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  useAppStore.setState(useAppStore.getInitialState(), true);
});

describe('Pano «E-Belge» kartı — sekmeye erişen rolde çizilir, kilitli rolde çizilmez', () => {
  it('her rolde: kart ⇔ App.tsx `ebelge` sekme erişimi; H2 kümesi Yönetici / Müdür / Muhasebe, Satış ve Lojistik kilitli', async () => {
    const izin = sekmeRolleri('ebelge');
    const gecen = APP_ROLES.filter(r => izin.full.includes(r) || izin.readonly.includes(r));
    expect([...gecen].sort()).toEqual(['Accounting', 'Admin', 'Manager']);
    expect([...TUM_ROLLER].sort()).toEqual([...APP_ROLES].sort());   // enum ↔ rbac rol listesi: eksik / fazla rol yok
    for (const rol of TUM_ROLLER) {
      ciz(rol);
      expect(kart() !== null, `${rol} — kart çizilir mi`).toBe(gecen.includes(rol));
      if (gecen.includes(rol)) await beklenen(kart(), 'GİB bağlı', 'Son sorgu 08.12 03:21', 'green');
      cleanup();
    }
  });

  it('geçen rolde kart e-Belge sekmesini açar; kilitli rolde DOM boş (tıklanacak bir şey yok)', async () => {
    const ac = vi.fn();
    ciz(UserRole.Accounting, 'tr', canAccessRol('Accounting'), ac);
    const dugme = kart();
    expect(dugme).not.toBeNull();
    await beklenen(dugme, 'GİB bağlı', 'Son sorgu 08.12 03:21', 'green');
    if (dugme) fireEvent.click(dugme);
    expect(ac).toHaveBeenCalledWith('ebelge');
    cleanup();

    for (const rol of [UserRole.Sales, UserRole.Logistics]) {
      const { container } = ciz(rol, 'tr', canAccessRol(rol), ac);
      expect(container.innerHTML, rol).toBe('');
      cleanup();
    }
    expect(ac).toHaveBeenCalledTimes(1);
  });

  it('kart koşulu sekme tablosundan sorar: `canAccess` yalnız `ebelge` ile ve TEK kez çağrılır (özet geldikten sonra da)', async () => {
    const sor = vi.fn((_tab: string) => true);
    ciz(UserRole.Admin, 'en', sor);
    expect(sor.mock.calls.map(c => c[0])).toEqual(['ebelge']);
    expect(kartEn()).not.toBeNull();
    // Özet gelince yalnız İÇ bileşen yeniden çizilir: sekme sorusu yinelenmez (kanca dış bileşende olsaydı ikinci çağrı gelirdi).
    await beklenen(kartEn(), 'GIB Connected', 'Last query 08.12 03:21', 'green');
    expect(sor.mock.calls.map(c => c[0])).toEqual(['ebelge']);
  });

  it('çit: kart panoda TEK yerde, `canAccess` App.tsx → pano → kart zincirinde ZORUNLU; App.tsx `canAccess` gövdesi bu testin kuralı; ölü `gibConnected` zinciri yok', () => {
    // Kart: zorunlu nitelik + ilk satırda koşul (rol adı yok).
    expect(adet(KART, 'canAccess: (tab: string) => boolean;')).toBe(1);
    expect(adet(KART, 'canAccess?:')).toBe(0);
    expect(KART.filter(k => k.startsWith('if (!canAccess('))).toEqual(["if (!canAccess('ebelge')) return null;"]);
    expect(KART.filter(k => /UserRole|userRole|'Sales'|'Logistics'/.test(k))).toEqual([]);
    // İki katman (EG9): dış bileşenin gövdesi YALNIZ kapı + iç bileşen; kanca iç bileşende, tek yerde.
    const dis = KART.indexOf('export default function EBelgeDurumKarti({ canAccess, setActiveTab, currentLanguage }: Props) {');
    expect(dis).toBeGreaterThan(-1);
    expect(KART.slice(dis + 1, dis + 4)).toEqual([
      "if (!canAccess('ebelge')) return null;",
      'return <EBelgeDurumKartiIci setActiveTab={setActiveTab} currentLanguage={currentLanguage} />;',
      '}',
    ]);
    const ic = KART.findIndex(k => k.startsWith('function EBelgeDurumKartiIci('));
    expect(ic).toBeGreaterThan(dis);
    expect(KART.filter(k => k.includes('useEBelgeOzeti('))).toEqual(['const [ozet] = useEBelgeOzeti();']);
    expect(KART.indexOf('const [ozet] = useEBelgeOzeti();')).toBeGreaterThan(ic);
    // Pano: zorunlu nitelik, kart tek yerde ve `canAccess` geçiriliyor; eski satır içi kart KALMADI.
    expect(adet(PANO, 'canAccess: (tab: string) => boolean;')).toBe(1);
    expect(adet(PANO, 'canAccess?:')).toBe(0);
    expect(PANO.filter(k => k.includes('<EBelgeDurumKarti'))).toEqual([
      '<EBelgeDurumKarti canAccess={canAccess} setActiveTab={setActiveTab} currentLanguage={currentLanguage} />',
    ]);
    expect(adet(PANO, "setActiveTab('ebelge')")).toBe(0);
    // Ölü depo alanı ve nitelik zinciri (hiçbir kod yazmıyordu; kart hep «bağlı değil» diyordu) kod satırı olarak kalmadı.
    for (const [ad, satirlar] of [['kart', KART], ['pano', PANO], ['App.tsx', APP], ['dataStore', DEPO]] as const) {
      expect(satirlar.filter(k => /gibConnected/i.test(k)), ad).toEqual([]);
    }
    // App.tsx: panonun TEK çağrı yeri `canAccess`'i geçirir; `canAccess` gövdesi tam ∪ salt okunur.
    expect(adet(APP, '<DashboardPage')).toBe(1);
    const cagri = APP.indexOf('<DashboardPage');
    const kapanis = APP.indexOf('/>', cagri);
    expect(APP.slice(cagri, kapanis + 1).filter(k => k.startsWith('canAccess='))).toEqual(['canAccess={canAccess}']);
    const govde = APP.indexOf('const canAccess = (tab: string) => {');
    expect(govde).toBeGreaterThan(0);
    // Dış rol kapanışı (D5, 2026-10-17 birleşmesi): gövdenin ilk satırı dış rolü her sekmeden geri çevirir; kartın rol kümesi
    // bundan etkilenmez (`ebelge` satırında dış rol yok), kural iç roller için aynen «tam ∪ salt okunur».
    expect(APP.slice(govde + 1, govde + 5)).toEqual([
      'if (disRol) return false;',
      'const perms = TAB_PERMISSIONS[tab];',
      'if (!perms) return true;',
      'return perms.full.includes(userRole) || perms.readonly.includes(userRole);',
    ]);
  });
});

describe('Pano «E-Belge» kartı — gerçek GİB durumu (EG9): beş durum, sahte kesinlik yok', () => {
  it('yanıt henüz yok (yükleniyor): ana satır «—», altında «Veri yükleniyor…»; «Durum alınamadı» DENMEZ', async () => {
    authFetch.mockImplementation(() => new Promise<never>(() => {}));
    ciz(UserRole.Accounting);
    await beklenen(kart(), '—', 'Veri yükleniyor…', 'gray');
    expect(kart()?.textContent).not.toContain('Durum alınamadı');
    expect(ozetIstekleri()).toEqual(['/api/mikro/ebelge/ozet']);
  });

  it.each([
    ['ağ hatası (istek fırlattı)', () => Promise.reject(new Error('ağ yok'))],
    ['sunucu 403 / 500 (ok değil)', () => yanit({ error: 'Bu veri için yetkiniz yok.' }, false)],
    ['ok değil ama gövde «başarılı» diyor (gövdeye güvenilmez)', () => yanit(ozet(basarili(GECE)), false)],
    ['200 ama `success` yok', () => yanit({ durumSorgu: basarili(GECE) })],
    ['200 ama gövde nesne değil', () => yanit('<!doctype html>')],
    ['gövde JSON değil (ayrıştırma fırlattı)', () => Promise.resolve({ ok: true, json: () => Promise.reject(new SyntaxError('Unexpected token <')) })],
  ])('alınamadı — %s: «—» + «Durum alınamadı»; «GİB bağlı» da «bağlı değil» de DENMEZ', async (_ad, cevap) => {
    authFetch.mockImplementation(cevap);
    ciz(UserRole.Manager);
    await beklenen(kart(), '—', 'Durum alınamadı', 'gray');
    expect(kart()?.textContent).not.toContain('GİB bağlı');
    expect(kart()?.textContent).not.toContain('Veri yükleniyor');
  });

  it('`durumSorgu` yok (hiç sorgulanmadı): «Henüz sorgulanmadı» + «Gece sorgusu bekleniyor», gri', async () => {
    authFetch.mockImplementation(() => yanit(ozet(null)));
    ciz(UserRole.Admin);
    await beklenen(kart(), 'Henüz sorgulanmadı', 'Gece sorgusu bekleniyor', 'gray');
    expect(kart()?.textContent).not.toContain('GİB bağlı');
  });

  it('öteki bloklar başarısız olsa da kart YALNIZ `durumSorgu`yu okur: gelen kutusu arızası «son sorgu başarısız» yapmaz', async () => {
    authFetch.mockImplementation(() => yanit({ ...ozet(basarili(GECE)), gelen: basarisiz(GECE), eIrsaliyeGiden: basarisiz(GECE), eIrsaliyeGelen: basarisiz(GECE) }));
    ciz(UserRole.Accounting);
    await beklenen(kart(), 'GİB bağlı', 'Son sorgu 08.12 03:21', 'green');
    expect(kart()?.textContent).not.toContain('başarısız');
  });

  it('başarılı ve taze: «GİB bağlı» (yeşil) + «Son sorgu GG.AA SS:DD» İSTANBUL saatiyle (UTC 07.12 22:30 → 08.12 01:30)', async () => {
    authFetch.mockImplementation(() => yanit(ozet(basarili(GECE_YARISI_SONRASI))));
    ciz(UserRole.Accounting);
    await beklenen(kart(), 'GİB bağlı', 'Son sorgu 08.12 01:30', 'green');
  });

  it('36 saat sınırı: 35 sa 59 dk önceki başarı «GİB bağlı»; TAM 36 saat önceki başarı bayat («Son sorgu 1 gün önce»)', async () => {
    authFetch.mockImplementation(() => yanit(ozet(basarili('2026-12-06T21:01:00.000Z'))));
    ciz(UserRole.Accounting);
    await beklenen(kart(), 'GİB bağlı', 'Son sorgu 07.12 00:01', 'green');
    cleanup();

    authFetch.mockImplementation(() => yanit(ozet(basarili('2026-12-06T21:00:00.000Z'))));
    ciz(UserRole.Accounting);
    await beklenen(kart(), 'Son sorgu 1 gün önce', '07.12 00:00', 'amber');
    expect(kart()?.textContent).not.toContain('GİB bağlı');
  });

  it('başarılı ama 36 saatten eski: «Son sorgu 3 gün önce» (kehribar) + tarih; bayat başarı «GİB bağlı» SAYILMAZ', async () => {
    authFetch.mockImplementation(() => yanit(ozet(basarili(UC_GUN_ONCE))));
    ciz(UserRole.Accounting);
    await beklenen(kart(), 'Son sorgu 3 gün önce', '05.12 03:21', 'amber');
    expect(kart()?.textContent).not.toContain('GİB bağlı');
  });

  it('başarısız: «Son sorgu başarısız» (kırmızı) + tarih; taze de olsa bayat da olsa «GİB bağlı» DENMEZ', async () => {
    authFetch.mockImplementation(() => yanit(ozet(basarisiz(GECE))));
    ciz(UserRole.Accounting);
    await beklenen(kart(), 'Son sorgu başarısız', '08.12 03:21', 'red');
    expect(kart()?.textContent).not.toContain('GİB bağlı');
    cleanup();

    authFetch.mockImplementation(() => yanit(ozet(basarisiz(UC_GUN_ONCE))));
    ciz(UserRole.Accounting);
    await beklenen(kart(), 'Son sorgu başarısız', '05.12 03:21', 'red');
    expect(kart()?.textContent).not.toContain('gün önce');
  });

  it('«bağlı değil» metni HİÇBİR durumda basılmaz (tr + en): yükleniyor, alınamadı, sorgulanmadı, taze, bayat, başarısız', async () => {
    const DURUMLAR: Array<{ ad: string; cevap: () => Promise<unknown>; tr: string; en: string }> = [
      { ad: 'yükleniyor', cevap: () => new Promise<never>(() => {}), tr: 'Veri yükleniyor…', en: 'Loading…' },
      { ad: 'alınamadı', cevap: () => Promise.reject(new Error('ağ yok')), tr: 'Durum alınamadı', en: 'Status unavailable' },
      { ad: 'sorgulanmadı', cevap: () => yanit(ozet(null)), tr: 'Henüz sorgulanmadı', en: 'Not queried yet' },
      { ad: 'taze', cevap: () => yanit(ozet(basarili(GECE))), tr: 'GİB bağlı', en: 'GIB Connected' },
      { ad: 'bayat', cevap: () => yanit(ozet(basarili(UC_GUN_ONCE))), tr: 'Son sorgu 3 gün önce', en: 'Last query 3 d ago' },
      { ad: 'başarısız', cevap: () => yanit(ozet(basarisiz(GECE))), tr: 'Son sorgu başarısız', en: 'Last query failed' },
    ];
    for (const d of DURUMLAR) {
      for (const dil of ['tr', 'en'] as const) {
        authFetch.mockImplementation(d.cevap);
        const { container } = ciz(UserRole.Accounting, dil);
        await screen.findByText(d[dil]);   // durum yerleşti
        const metin = (container.textContent ?? '').toLocaleLowerCase('tr-TR');
        expect(metin, `${d.ad} × ${dil}`).not.toMatch(/bağlı değil|bagli degil|not connected|disconnected/);
        cleanup();
      }
    }
  });

  it('İngilizce metinler: beş durumun ana ve alt satırı', async () => {
    const EN: Array<{ cevap: () => Promise<unknown>; ana: string; alt: string; ton: 'green' | 'amber' | 'red' | 'gray' }> = [
      { cevap: () => new Promise<never>(() => {}), ana: '—', alt: 'Loading…', ton: 'gray' },
      { cevap: () => yanit({ success: false }), ana: '—', alt: 'Status unavailable', ton: 'gray' },
      { cevap: () => yanit(ozet(null)), ana: 'Not queried yet', alt: 'Awaiting nightly query', ton: 'gray' },
      { cevap: () => yanit(ozet(basarili(GECE))), ana: 'GIB Connected', alt: 'Last query 08.12 03:21', ton: 'green' },
      { cevap: () => yanit(ozet(basarili(UC_GUN_ONCE))), ana: 'Last query 3 d ago', alt: '05.12 03:21', ton: 'amber' },
      { cevap: () => yanit(ozet(basarisiz(GECE))), ana: 'Last query failed', alt: '08.12 03:21', ton: 'red' },
    ];
    for (const d of EN) {
      authFetch.mockImplementation(d.cevap);
      ciz(UserRole.Manager, 'en');
      expect(kart(), 'Türkçe başlık İngilizce kartta yok').toBeNull();
      await beklenen(kartEn(), d.ana, d.alt, d.ton);
      expect(within(kartEn() ?? document.body).getByText('E-Invoice · E-Archive · E-Waybill')).toBeTruthy();
      cleanup();
    }
  });
});

describe('Pano «E-Belge» kartı — istek yalnız kapıdan geçen rolde ve BİR kez (EG8, İ3)', () => {
  it('kilitli rol (Satış, Lojistik): sekme tablosuyla da, sekme tablosu «evet» dese de `authFetch` HİÇ çağrılmaz, kart çizilmez', async () => {
    for (const rol of [UserRole.Sales, UserRole.Logistics]) {
      for (const canAccess of [canAccessRol(rol), () => true]) {
        const { container } = ciz(rol, 'tr', canAccess);
        await act(async () => { await Promise.resolve(); });   // etki ve olası istek yerleşsin
        expect(authFetch, rol).not.toHaveBeenCalled();
        expect(container.innerHTML, rol).toBe('');
        cleanup();
      }
    }
  });

  it('12 rolün HEPSİ (sekme tablosu «evet» derken): istek atılır ⇔ ortak tablo `GET /api/mikro/ebelge/ozet` ucunu geçirir', async () => {
    for (const rol of TUM_ROLLER) {
      authFetch.mockClear();
      ciz(rol, 'tr', () => true);
      const gecer = ucKapisindanGecer(rol, 'GET /api/mikro/ebelge/ozet');
      if (gecer) await beklenen(kart(), 'GİB bağlı', 'Son sorgu 08.12 03:21', 'green');
      else await act(async () => { await Promise.resolve(); });
      expect(ozetIstekleri(), rol).toEqual(gecer ? ['/api/mikro/ebelge/ozet'] : []);
      expect(kart() !== null, `${rol} — kart`).toBe(gecer);
      cleanup();
    }
    expect(TUM_ROLLER.filter(r => ucKapisindanGecer(r, 'GET /api/mikro/ebelge/ozet')).sort()).toEqual(['Accounting', 'Admin', 'Manager']);
  });

  it('geçen rolde istek bileşen ömründe BİR kez: özet gelip kart yeniden çizilince ve üst bileşen yeniden çizince yinelenmez; gövdesiz GET', async () => {
    useAppStore.setState({ userRole: UserRole.Accounting });
    const nitelik = { canAccess: canAccessRol('Accounting'), setActiveTab: () => {} };
    const { rerender } = render(<EBelgeDurumKarti {...nitelik} currentLanguage="tr" />);
    await beklenen(kart(), 'GİB bağlı', 'Son sorgu 08.12 03:21', 'green');
    rerender(<EBelgeDurumKarti {...nitelik} currentLanguage="en" />);
    await beklenen(kartEn(), 'GIB Connected', 'Last query 08.12 03:21', 'green');
    rerender(<EBelgeDurumKarti {...nitelik} currentLanguage="tr" />);
    await beklenen(kart(), 'GİB bağlı', 'Son sorgu 08.12 03:21', 'green');
    expect(authFetch.mock.calls).toEqual([['/api/mikro/ebelge/ozet']]);
  });

  it('rol açılıştan SONRA gelir (depo varsayılanı Satış): kart önce yok, rol Muhasebe olunca çizilir ve istek o an BİR kez atılır', async () => {
    expect(useAppStore.getState().userRole).toBe(UserRole.Sales);
    // App.tsx'teki gibi: `canAccess` her render'da güncel rolü okur.
    const canAccess = (tab: string) => canAccessRol(useAppStore.getState().userRole)(tab);
    const { container, rerender } = render(<EBelgeDurumKarti canAccess={canAccess} setActiveTab={() => {}} currentLanguage="tr" />);
    await act(async () => { await Promise.resolve(); });
    expect(container.innerHTML).toBe('');
    expect(authFetch).not.toHaveBeenCalled();

    act(() => { useAppStore.setState({ userRole: UserRole.Accounting }); });
    rerender(<EBelgeDurumKarti canAccess={canAccess} setActiveTab={() => {}} currentLanguage="tr" />);
    await beklenen(kart(), 'GİB bağlı', 'Son sorgu 08.12 03:21', 'green');
    expect(authFetch.mock.calls).toEqual([['/api/mikro/ebelge/ozet']]);
  });
});
