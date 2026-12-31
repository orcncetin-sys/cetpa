// @vitest-environment jsdom
/**
 * useRouteSync × alt sekme adresleri (YY-1.3, K3) — GERÇEK tarayıcı tarihçesiyle (jsdom `window.history` + `BrowserRouter`).
 *
 * Kapsayıcı bileşen `App.tsx`in bağlama biçimini taklit eder: sekme durumu gerçek `useState`; İLK değer adresten (tembel başlangıç,
 * `yoldanSekme`); kanca `altSekme = { kimlik, uygula }` ile bağlanır. Adres yazımları `history.pushState / replaceState` casuslarıyla
 * sayılır (`navigate` çağrısı bunlara iner); RR'ın kendi açılış `replaceState`i adressizdir ve sayılmaz.
 */
import { StrictMode, useEffect, useState } from 'react';
import { act, cleanup, render, screen } from '@testing-library/react';
import { flushSync } from 'react-dom';
import { BrowserRouter, Router, useNavigate } from 'react-router-dom';
import type { Location, To } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MAGAZA_BAYI_BAGLAN_YOLU, MAGAZA_PANEL_BAGLAN_YOLU } from '../lib/magazaPanelBaglan';

const sayfaGoruntulendi = vi.hoisted(() => vi.fn());
vi.mock('../lib/trafik', () => ({ sayfaGoruntulendi }));

import { useRouteSync } from './useRouteSync';
import {
  ALT_SEKMELER, altSekmeliUstMu, muhasebeDurumunuKimliktenBul, muhasebeKimliginiDurumdanBul, sekmedenYol, yoldanSekme,
} from '../lib/altSekmeler';

interface Kontrol {
  /** Kullanıcı kaynaklı geçiş (kenar menü): üst sekme + (verilirse) alt sekme tek güncellemede. */
  git: (ust: string, alt?: string) => void;
  /** Muhasebe'de ham durum çifti (menüde olmayan durumları da kurabilmek için). */
  muhasebeDurumu: (muhasebeTab: string, muhasebeAccountingTab?: string) => void;
  kendiliginden: (hedef: { ust: string; alt?: string }) => void;
  /** Rol kapısının yaptığı: işaretle + panoya düş. */
  dusur: () => void;
  /** Admin → `tenants` düşüşünün yaptığı: işaretle + Admin'in varsayılan alt sekmesine geç. */
  adminVarsayilana: () => void;
  /** Durumu DEĞİŞTİRMEDEN yalnız sorguyu değiştirir (yeni konum anahtarı, aynı yol). */
  sorguDegistir: () => void;
}
let kontrol: Kontrol;
let cizimler: string[] = [];
let uygulaCagrilari: Array<[string, string]> = [];
let kancaSonucu: ReturnType<typeof useRouteSync> | undefined;

function Kap({ altsiz = false, tembel = true }: { altsiz?: boolean; tembel?: boolean }) {
  const [activeTab, setActiveTab] = useState(() => (tembel ? yoldanSekme(window.location.pathname).ust : null) ?? 'dashboard');
  const [alt, setAlt] = useState<Record<string, string>>(() => {
    const c = yoldanSekme(window.location.pathname);
    return { crm: 'leads', lojistik: 'sevkiyat', admin: 'overview', reports: 'genel', 'satin-alma': 'pos', ...(tembel && c.ust && altSekmeliUstMu(c.ust) ? { [c.ust]: c.alt } : {}) };
  });
  const [mt, setMt] = useState(() => {
    const c = yoldanSekme(window.location.pathname);
    return (c.ust === 'muhasebe' && muhasebeDurumunuKimliktenBul(c.alt)?.muhasebeTab) || 'genel';
  });
  const [ma, setMa] = useState(() => {
    const c = yoldanSekme(window.location.pathname);
    return (c.ust === 'muhasebe' && muhasebeDurumunuKimliktenBul(c.alt)?.muhasebeAccountingTab) || 'faturalar';
  });

  const kimlik = activeTab === 'muhasebe' ? muhasebeKimliginiDurumdanBul(mt, ma) : (alt[activeTab] ?? '');
  const uygula = (ust: string, a: string): void => {
    uygulaCagrilari.push([ust, a]);
    if (ust === 'muhasebe') {
      const d = muhasebeDurumunuKimliktenBul(a);
      if (d) { setMt(d.muhasebeTab); if (d.muhasebeAccountingTab !== undefined) setMa(d.muhasebeAccountingTab); }
    } else if (altSekmeliUstMu(ust)) setAlt(o => ({ ...o, [ust]: a }));
  };
  const gezin = useNavigate();
  const sonuc = useRouteSync(altsiz ? { activeTab, setActiveTab } : { activeTab, setActiveTab, altSekme: { kimlik, uygula } });
  kancaSonucu = sonuc;
  cizimler.push(`${activeTab}|${kimlik}`);

  kontrol = {
    git: (ust, a) => {
      setActiveTab(ust);
      if (a === undefined) return;
      if (ust === 'muhasebe') { const d = muhasebeDurumunuKimliktenBul(a); if (d) { setMt(d.muhasebeTab); if (d.muhasebeAccountingTab !== undefined) setMa(d.muhasebeAccountingTab); } }
      else setAlt(o => ({ ...o, [ust]: a }));
    },
    muhasebeDurumu: (t, a) => { setActiveTab('muhasebe'); setMt(t); if (a !== undefined) setMa(a); },
    kendiliginden: (hedef) => { sonuc.kendiliginden(hedef); },
    dusur: () => { sonuc.kendiliginden({ ust: 'dashboard' }); setActiveTab('dashboard'); },
    adminVarsayilana: () => { sonuc.kendiliginden({ ust: 'admin', alt: 'overview' }); setAlt(o => ({ ...o, admin: 'overview' })); },
    sorguDegistir: () => { gezin({ search: '?x=1' }); },
  };
  useEffect(() => undefined);   // kapsayıcıyı etkisiz bir etkiyle de çizilir tut
  return <output data-testid="durum">{`${activeTab}|${kimlik}|${mt}|${ma}`}</output>;
}

// Router konumunu GECİKTİREN yönlendirici: `navigate` tarayıcının gerçek adresini hemen değiştirir ama router `location`ı yalnız
// `konumlariSalla()` ile gelir (gerçek `BrowserRouter`ın geçiş güncellemesinin geç kalmasının deterministik karşılığı).
const kuyruk: Array<() => void> = [];
function GecikmeliYonlendirici({ children }: { children: React.ReactNode }) {
  const bicim = (): Location => ({ pathname: window.location.pathname, search: window.location.search, hash: window.location.hash, state: null, key: `g${Math.random()}` });
  const [konum, setKonum] = useState<Location>(() => ({ ...bicim(), key: 'default' }));
  const href = (to: To): string => (typeof to === 'string' ? to : `${to.pathname ?? ''}${to.search ?? ''}${to.hash ?? ''}`);
  const [gezgin] = useState(() => ({
    createHref: href,
    go: (n: number) => window.history.go(n),
    push: (to: To) => { window.history.pushState(null, '', href(to)); const k = bicim(); kuyruk.push(() => setKonum(k)); },
    replace: (to: To) => { window.history.replaceState(null, '', href(to)); const k = bicim(); kuyruk.push(() => setKonum(k)); },
  }));
  return <Router location={konum} navigator={gezgin}>{children}</Router>;
}
const konumlariSalla = (adet = kuyruk.length) => act(async () => { for (let i = 0; i < adet; i++) kuyruk.shift()?.(); });

const ciz = (adres: string, { strict = false, altsiz = false, tembel = true, gecikmeli = false }: { strict?: boolean; altsiz?: boolean; tembel?: boolean; gecikmeli?: boolean } = {}) => {
  window.history.replaceState(null, '', adres);
  degistirme.mockClear();   // kurulum yazımı sayılmaz
  kuyruk.length = 0;
  const Y = gecikmeli ? GecikmeliYonlendirici : BrowserRouter;
  const agac = <Y><Kap altsiz={altsiz} tembel={tembel} /></Y>;
  return render(strict ? <StrictMode>{agac}</StrictMode> : agac);
};
const durum = (): string => screen.getByTestId('durum').textContent ?? '';
const adres = (): string => `${window.location.pathname}${window.location.search}${window.location.hash}`;

type Casus = { mock: { calls: unknown[][] }; mockClear: () => void };
let itme: Casus;
let degistirme: Casus;
/** Adresli (url argümanlı) yazım sayıları. */
const yazim = () => ({
  push: itme.mock.calls.filter(c => c[2] != null).length,
  replace: degistirme.mock.calls.filter(c => c[2] != null).length,
});
const sayac = () => window.history.length;

async function geri(): Promise<void> {
  await act(async () => {
    await new Promise<void>(coz => { window.addEventListener('popstate', () => coz(), { once: true }); window.history.back(); });
    await Promise.resolve();
  });
}
const git = async (ust: string, alt?: string): Promise<void> => { await act(async () => { kontrol.git(ust, alt); }); };

describe('useRouteSync × alt sekme adresleri', () => {
  beforeEach(() => {
    cizimler = []; uygulaCagrilari = []; kancaSonucu = undefined;
    itme = vi.spyOn(window.history, 'pushState');
    degistirme = vi.spyOn(window.history, 'replaceState');
  });
  afterEach(() => { cleanup(); vi.restoreAllMocks(); sayfaGoruntulendi.mockReset(); });

  // ── Açılış ────────────────────────────────────────────────────────────────────────────────────
  it('`/lojistik/depo` ile açılış: İLK çizimde alt sekme `depo`, adres yazımı YOK (bugün `sevkiyat` ve adres siliniyor)', () => {
    ciz('/lojistik/depo');
    expect(cizimler[0]).toBe('lojistik|depo');
    expect(durum()).toMatch(/^lojistik\|depo\|/);
    expect(adres()).toBe('/lojistik/depo');
    expect(yazim()).toEqual({ push: 0, replace: 0 });
  });

  it('`/muhasebe/mizan` ile açılış: iç sekme Mizan, adres korunur, yazım yok', () => {
    ciz('/muhasebe/mizan');
    expect(durum()).toBe('muhasebe|mizan|genel|mizan');
    expect(adres()).toBe('/muhasebe/mizan');
    expect(yazim()).toEqual({ push: 0, replace: 0 });
  });

  it('`StrictMode` altında `/crm/leads` açılışı: TAM bir yazım ve o `replace`', () => {
    ciz('/crm/leads', { strict: true });
    expect(adres()).toBe('/crm');
    expect(yazim()).toEqual({ push: 0, replace: 1 });
  });

  it('`StrictMode` altında kurallı adres: hiç yazım yok; durum ilk adresten', () => {
    ciz('/admin/denetim-kaydi', { strict: true });
    expect(durum()).toMatch(/^admin\|auditlog\|/);
    expect(yazim()).toEqual({ push: 0, replace: 0 });
  });

  it.each([
    ['/crm/yok', '/crm', 'crm|leads'],
    ['/orders/xyz', '/orders', 'orders|'],
    ['/dashboard', '/', 'dashboard|'],
    ['/crm/musteriler/12', '/crm/musteriler', 'crm|musteriler'],
    ['/crm/', '/crm', 'crm|leads'],
    ['/muhasebe/ebelge', '/muhasebe', 'muhasebe|faturalar'],
    // Eski (İngilizce) alt adresler: aynı sekme açılır, adres Türkçe ada düzelir.
    ['/admin/auditlog', '/admin/denetim-kaydi', 'admin|auditlog'],
    ['/satin-alma/suppliers', '/satin-alma/tedarikciler', 'satin-alma|suppliers'],
    ['/crm/tickets', '/crm/destek-talepleri', 'crm|tickets'],
  ])('indirgeme: %s → %s (tek `replace`, tarihçe uzamaz)', (giris, beklenen, ozet) => {
    window.history.replaceState(null, '', giris);
    const once = sayac();
    ciz(giris, { strict: true });
    expect(adres()).toBe(beklenen);
    expect(durum().startsWith(ozet)).toBe(true);
    expect(yazim()).toEqual({ push: 0, replace: 1 });
    expect(sayac()).toBe(once);
  });

  it('açılış düzeltmesi sorguyu korur, parçayı taşımaz', () => {
    ciz('/crm/yok?x=1#bolum');
    expect(adres()).toBe('/crm?x=1');
    expect(yazim()).toEqual({ push: 0, replace: 1 });
  });

  it('eski alt adresle açılış: adres yenisine `replace` olur, sorgu korunur, tarihçe uzamaz', () => {
    window.history.replaceState(null, '', '/satin-alma/suppliers?x=1');
    const once = sayac();
    ciz('/satin-alma/suppliers?x=1');
    expect(adres()).toBe('/satin-alma/tedarikciler?x=1');
    expect(yazim()).toEqual({ push: 0, replace: 1 });
    expect(sayac()).toBe(once);
  });

  it('`/orders?kaynak=magaza` açılışı sorguyu korur (yazım yok)', () => {
    ciz('/orders?kaynak=magaza');
    expect(adres()).toBe('/orders?kaynak=magaza');
    expect(yazim()).toEqual({ push: 0, replace: 0 });
  });

  // ── Durum kaynaklı geçiş ──────────────────────────────────────────────────────────────────────
  it('alt sekme değişir: TEK yazım, YENİ tarihçe kaydı, sorgu korunur, parça taşınmaz', async () => {
    ciz('/crm?x=1#a');
    const once = sayac();
    await git('crm', 'musteriler');
    expect(adres()).toBe('/crm/musteriler?x=1');
    expect(yazim()).toEqual({ push: 1, replace: 0 });
    expect(sayac()).toBe(once + 1);
  });

  it('üst sekme değişir: yeni kayıt, sorgu ATILIR', async () => {
    ciz('/crm/musteriler?x=1');
    await git('orders');
    expect(adres()).toBe('/orders');
    expect(yazim()).toEqual({ push: 1, replace: 0 });
  });

  it('üst sekmeye alt sekme belirtmeden dönülünce SON alt sekme kalır ve adres ona göre yazılır', async () => {
    ciz('/crm');
    await git('crm', 'musteriler');
    await git('orders');
    await git('crm');
    expect(durum()).toMatch(/^crm\|musteriler\|/);
    expect(adres()).toBe('/crm/musteriler');
  });

  it('router yolu gerçek adresten bayatken (replaceState router\'dan habersiz) sorgu GERÇEK adresten okunur', async () => {
    ciz('/crm');
    window.history.replaceState(null, '', '/crm?y=2');   // router'ın `location.search` değeri hâlâ boş
    await git('crm', 'tickets');
    expect(adres()).toBe('/crm/destek-talepleri?y=2');
  });

  it('router\'dan habersiz kurallı olmayan adreste (`replaceState`) sonraki geçiş indirgeme sayılır: `replace`, yeni kayıt yok', async () => {
    ciz('/crm');
    window.history.replaceState(null, '', '/crm/leads');   // açık yazılmış varsayılan: kurallı değil; router haberdar değil
    degistirme.mockClear();
    const once = sayac();
    await git('lojistik');
    expect(adres()).toBe('/lojistik');
    expect(yazim()).toEqual({ push: 0, replace: 1 });
    expect(sayac()).toBe(once);
  });

  it('varsayılan alt sekmeye dönüş ek parçayı kaldırır', async () => {
    ciz('/crm/musteriler');
    await git('crm', 'leads');
    expect(adres()).toBe('/crm');
    expect(yazim()).toEqual({ push: 1, replace: 0 });
  });

  it('açılış durumu adresten türetilmemiş olsa bile (tembel başlangıç yok) StrictMode altında adres kaynaklı uydurma TEK yazım, durum doğru', () => {
    ciz('/crm/yok?x=1', { strict: true, tembel: false });
    expect(adres()).toBe('/crm?x=1');
    expect(durum()).toMatch(/^crm\|leads\|/);
    expect(yazim()).toEqual({ push: 0, replace: 1 });
  });

  it('tembel başlangıç yokken `/lojistik/depo` açılışı: durum adrese uydurulur, hiç yazım yok (StrictMode dâhil)', () => {
    ciz('/lojistik/depo', { strict: true, tembel: false });
    expect(durum()).toMatch(/^lojistik\|depo\|/);
    expect(adres()).toBe('/lojistik/depo');
    expect(yazim()).toEqual({ push: 0, replace: 0 });
  });

  it('bir geçiş en çok bir adres yazımı üretir (StrictMode dâhil)', async () => {
    ciz('/crm', { strict: true });
    await git('lojistik', 'depo');
    expect(adres()).toBe('/lojistik/depo');
    expect(yazim()).toEqual({ push: 1, replace: 0 });
    await git('muhasebe', 'mizan');
    expect(yazim()).toEqual({ push: 2, replace: 0 });
  });

  it('Muhasebe: menüde olmayan durum (`kasa` raporu) `/muhasebe` yazar ve durum Faturalar\'a SIFIRLANMAZ', async () => {
    ciz('/muhasebe/mizan');
    await act(async () => { kontrol.muhasebeDurumu('kasa'); });
    expect(adres()).toBe('/muhasebe');
    expect(durum()).toBe('muhasebe||kasa|mizan');   // kimlik boş, ham durum yerinde
    await act(async () => { await Promise.resolve(); });
    expect(durum()).toBe('muhasebe||kasa|mizan');
    expect(yazim().push).toBe(1);
  });

  it('Muhasebe: `banka` (ERP) ve `banka-mutabakat` (rapor) ayrı adres yazar', async () => {
    ciz('/muhasebe');
    await git('muhasebe', 'banka');
    expect(adres()).toBe('/muhasebe/banka');
    await git('muhasebe', 'banka-mutabakat');
    expect(adres()).toBe('/muhasebe/banka-mutabakat');
    expect(durum()).toBe('muhasebe|banka-mutabakat|banka|banka');
  });

  // ── Kendiliğinden değişim (işaretleyici) ──────────────────────────────────────────────────────
  it('İŞARETLİ (kendiliğinden) değişim `replace` yazar: tarihçe uzamaz; işaretsiz olan yeni kayıt yazar', async () => {
    ciz('/crm');
    const once = sayac();
    await act(async () => { kontrol.dusur(); });
    expect(adres()).toBe('/');
    expect(yazim()).toEqual({ push: 0, replace: 1 });
    expect(sayac()).toBe(once);
    await git('crm');
    expect(adres()).toBe('/crm');
    expect(yazim()).toEqual({ push: 1, replace: 1 });   // işaret TÜKETİLDİ: sonraki kullanıcı geçişi yeni kayıt
  });

  it('yetkisiz adrese açılıp panoya düşme: alt parça da gider, `replace`; Geri tuzağı yok (tarihçe uzamadı)', async () => {
    ciz('/admin/kullanicilar');
    const once = sayac();
    await act(async () => { kontrol.dusur(); });
    expect(adres()).toBe('/');
    expect(yazim()).toEqual({ push: 0, replace: 1 });
    expect(sayac()).toBe(once);
  });

  // ── D1-a: işaret HEDEFE bağlıdır ──────────────────────────────────────────────────────────────
  it('D1-a (1): durumu DEĞİŞTİRMEYEN işaret kurulmaz → sonraki kullanıcı geçişi YENİ kayıt yazar (bugün `replace`)', async () => {
    ciz('/');
    await act(async () => { kontrol.kendiliginden({ ust: 'dashboard' }); });   // durum zaten pano: rol kapısının dış roldeki hâli
    expect(yazim()).toEqual({ push: 0, replace: 0 });
    const once = sayac();
    await git('crm');
    expect(adres()).toBe('/crm');
    expect(yazim()).toEqual({ push: 1, replace: 0 });
    expect(sayac()).toBe(once + 1);
  });

  it('D1-a (2): işaretten sonra durum değişmeden bir eşitleme turu koşsa da işaret KORUNUR → hedefe geçiş `replace`', async () => {
    ciz('/crm');
    await act(async () => { kontrol.kendiliginden({ ust: 'dashboard' }); });   // işaret kuruldu, durum henüz değişmedi
    await act(async () => { kontrol.sorguDegistir(); });                        // araya giren tur: yalnız sorgu
    expect(adres()).toBe('/crm?x=1');
    itme.mockClear(); degistirme.mockClear();
    const once = sayac();
    await git('dashboard');
    expect(adres()).toBe('/');
    expect(yazim()).toEqual({ push: 0, replace: 1 });
    expect(sayac()).toBe(once);
  });

  it('D1-a (3): işaret kurulu ama kullanıcı BAŞKA yola geçer → yeni kayıt ve işaret silinir; sonra hedefe kullanıcı geçişi de yeni kayıt', async () => {
    ciz('/crm');
    await act(async () => { kontrol.kendiliginden({ ust: 'dashboard' }); });
    await git('orders');
    expect(adres()).toBe('/orders');
    expect(yazim()).toEqual({ push: 1, replace: 0 });
    await git('dashboard');
    expect(adres()).toBe('/');
    expect(yazim()).toEqual({ push: 2, replace: 0 });
  });

  it('D1-a (1b): hedef durumla aynıyken işaret kurulmaz → Geri ile başka sekmeye dönüp panoya TIKLAMAK yine yeni kayıt yazar', async () => {
    ciz('/crm');
    await git('dashboard');
    await act(async () => { kontrol.kendiliginden({ ust: 'dashboard' }); });   // durum zaten pano: işaret YOK
    await geri();                                                              // adres kaynaklı: işarete dokunmaz
    expect(adres()).toBe('/crm');
    itme.mockClear(); degistirme.mockClear();
    await git('dashboard');
    expect(yazim()).toEqual({ push: 1, replace: 0 });
  });

  it('D1-a: Admin → `tenants` düşüşü hedefi alt sekmeyle verir: `/admin/musteri-yonetimi` → `/admin` `replace`, sonraki geçiş yeni kayıt', async () => {
    ciz('/admin/musteri-yonetimi');
    const once = sayac();
    await act(async () => { kontrol.adminVarsayilana(); });
    expect(adres()).toBe('/admin');
    expect(yazim()).toEqual({ push: 0, replace: 1 });
    expect(sayac()).toBe(once);
    await git('crm');
    expect(yazim()).toEqual({ push: 1, replace: 1 });
  });

  // ── Adres kaynaklı değişim ────────────────────────────────────────────────────────────────────
  it('Geri: üst VE alt sekme birlikte döner, hiç adres yazımı yok (bugün ekran değişmiyor)', async () => {
    ciz('/crm');
    await git('crm', 'musteriler');
    await git('muhasebe', 'mizan');
    const once = yazim();
    cizimler = [];
    await geri();
    expect(adres()).toBe('/crm/musteriler');
    expect(durum()).toMatch(/^crm\|musteriler\|/);
    expect(yazim()).toEqual(once);
    // TEK toplu güncelleme: ara çizimde (üst yeni, alt eski) karışımı görülmez.
    expect(cizimler.filter(c => c !== 'muhasebe|mizan' && c !== 'crm|musteriler')).toEqual([]);
    await geri();
    expect(adres()).toBe('/crm');
    expect(durum()).toMatch(/^crm\|leads\|/);
    expect(yazim()).toEqual(once);
  });

  it('Geri yan etkiyi uygular: `uygula(ust, alt)` çağrılır; alt parça yoksa VARSAYILAN gelir', async () => {
    ciz('/crm');
    await git('crm', 'musteriler');
    await git('orders');
    uygulaCagrilari = [];
    await geri();
    expect(uygulaCagrilari).toContainEqual(['crm', 'musteriler']);
    uygulaCagrilari = [];
    await geri();
    expect(uygulaCagrilari).toContainEqual(['crm', 'leads']);
  });

  it('`/crm` → `/crm/musteriler` → başka sekme → Geri, Geri: `/crm`de alt sekme varsayılan, tuzak yok', async () => {
    ciz('/crm');
    await git('crm', 'musteriler');
    await git('orders');
    await geri();
    expect(durum()).toMatch(/^crm\|musteriler\|/);
    await geri();
    expect(adres()).toBe('/crm');
    expect(durum()).toMatch(/^crm\|leads\|/);
    expect(adres()).toBe('/crm');   // kanca sonradan adresi geri yazmadı
  });

  it('Geri: Muhasebe iç sekme ve rapor arasında doğru çifte döner', async () => {
    ciz('/muhasebe/mizan');
    await git('muhasebe', 'bilanco');
    expect(durum()).toBe('muhasebe|bilanco|bilanco|mizan');
    await geri();
    expect(durum()).toBe('muhasebe|mizan|genel|mizan');
    expect(adres()).toBe('/muhasebe/mizan');
  });

  it.each(['geri', 'ileri'] as const)('açılıştan SONRA %s ile menüden kalkan eski adrese gelinince: Tahsilat açılır, tek `replace`, sıfır `push`', async (yon) => {
    const tarihcede = (adim: () => void) => act(async () => {
      await new Promise<void>(coz => { window.addEventListener('popstate', () => coz(), { once: true }); adim(); });
      await Promise.resolve();
    });
    // İki kayıt: eski adres ile açılışın yapılacağı `/muhasebe/mizan` (yöne göre önce ya da sonra).
    window.history.replaceState(null, '', yon === 'geri' ? '/muhasebe/tahsilat-takip' : '/muhasebe/mizan');
    window.history.pushState(null, '', yon === 'geri' ? '/muhasebe/mizan' : '/muhasebe/tahsilat-takip');
    if (yon === 'ileri') await tarihcede(() => window.history.back());
    ciz('/muhasebe/mizan');
    itme.mockClear(); degistirme.mockClear();
    const once = sayac();
    await tarihcede(() => (yon === 'geri' ? window.history.back() : window.history.forward()));
    expect(adres()).toBe('/muhasebe/tahsilat');
    expect(durum()).toBe('muhasebe|tahsilat|genel|tahsilat');
    expect(yazim()).toEqual({ push: 0, replace: 1 });
    expect(sayac()).toBe(once);
  });

  it('Geri ile bilinmeyen üst sekmeli (genel sayfa) kayda inince hiçbir şeye dokunulmaz', async () => {
    ciz('/privacy');
    await git('crm');           // kullanıcı panodan değil, durum kaynaklı geçiş: guard `/privacy`de yazmaz
    expect(adres()).toBe('/privacy');
  });

  it('GERÇEKTEN gecikmeli router konumu: yazılan ilk adres geç gelince durum GERİ SARILMAZ (router ≠ gerçek adres)', async () => {
    ciz('/crm', { gecikmeli: true });
    await git('crm', 'musteriler');
    await git('lojistik', 'depo');
    expect(kuyruk).toHaveLength(2);
    cizimler = [];
    await konumlariSalla(1);          // router şimdi `/crm/musteriler`i görüyor; tarayıcı `/lojistik/depo`da
    expect(durum()).toMatch(/^lojistik\|depo\|/);
    await konumlariSalla(1);
    expect(durum()).toMatch(/^lojistik\|depo\|/);
    expect(adres()).toBe('/lojistik/depo');
    expect(cizimler.every(c => c === 'lojistik|depo')).toBe(true);
    expect(yazim()).toEqual({ push: 2, replace: 0 });
  });

  it('gecikmeli router konumuyla art arda iki geçiş: durum GERİ SARILMAZ', async () => {
    ciz('/crm');
    cizimler = [];
    await act(async () => {
      flushSync(() => kontrol.git('crm', 'musteriler'));
      flushSync(() => kontrol.git('lojistik', 'depo'));
    });
    await act(async () => { await Promise.resolve(); });
    expect(adres()).toBe('/lojistik/depo');
    expect(durum()).toMatch(/^lojistik\|depo\|/);
    expect(yazim()).toEqual({ push: 2, replace: 0 });
    const sira = cizimler.filter((c, i) => i === 0 || c !== cizimler[i - 1]);
    expect(sira.lastIndexOf('crm|musteriler')).toBeLessThan(sira.indexOf('lojistik|depo'));   // depo'dan SONRA musteriler görülmez
  });

  // ── Genel sayfalar ve mağaza yolları ──────────────────────────────────────────────────────────
  it.each([
    ['/privacy', 'dashboard'],
    [`${MAGAZA_PANEL_BAGLAN_YOLU}#meydan=${'M'.repeat(43)}&tur=${'T'.repeat(22)}`, 'dashboard'],
    [`${MAGAZA_BAYI_BAGLAN_YOLU}#meydan=${'M'.repeat(43)}&tur=${'T'.repeat(22)}`, 'dashboard'],
  ])('genel sayfa / mağaza yolu %s: adres ve parça yerinde, hiç yazım yok', (giris) => {
    const once = giris;
    ciz(giris);
    expect(adres()).toBe(once);
    expect(yazim()).toEqual({ push: 0, replace: 0 });
  });

  it('bilinmeyen üst sekme (`/xyz/abc`) açılışta bugünkü gibi: durum panoysa `/`a `replace`', () => {
    ciz('/xyz/abc');
    expect(adres()).toBe('/');
    expect(yazim()).toEqual({ push: 0, replace: 1 });
  });

  // ── `altSekme` verilmezse ─────────────────────────────────────────────────────────────────────
  it('`altSekme` verilmezse kanca yalnız ÜST sekmeyi eşitler: ek parça silinir, üst geçiş yeni kayıt', async () => {
    ciz('/crm/musteriler?x=1', { altsiz: true });
    expect(adres()).toBe('/crm?x=1');
    expect(yazim()).toEqual({ push: 0, replace: 1 });
    await git('orders');
    expect(adres()).toBe('/orders');
    expect(yazim()).toEqual({ push: 1, replace: 1 });
    expect(uygulaCagrilari).toEqual([]);
  });

  it('`altSekme` verilmezse Geri üst sekmeyi döndürür', async () => {
    ciz('/crm', { altsiz: true });
    await git('orders');
    await geri();
    expect(adres()).toBe('/crm');
    expect(durum()).toMatch(/^crm\|/);
  });

  // ── Dönen işaretleyici ────────────────────────────────────────────────────────────────────────
  it('kanca `kendiliginden` işaretleyicisini döndürür', () => {
    ciz('/');
    expect(typeof kancaSonucu?.kendiliginden).toBe('function');
  });

  // ── Trafik sayacı ─────────────────────────────────────────────────────────────────────────────
  it('trafik sayacına `/` + yolun İLK parçası gider: alt sekme geçişi gönderim yapmaz, üst sekme geçişi yapar', async () => {
    ciz('/muhasebe/mizan');
    expect(sayfaGoruntulendi.mock.calls).toEqual([['/muhasebe']]);
    await git('muhasebe', 'bilanco');
    await git('muhasebe', 'yevmiye');
    expect(sayfaGoruntulendi.mock.calls).toEqual([['/muhasebe']]);
    await git('orders');
    expect(sayfaGoruntulendi.mock.calls).toEqual([['/muhasebe'], ['/orders']]);
    await git('dashboard');
    expect(sayfaGoruntulendi.mock.calls.at(-1)).toEqual(['/']);
  });

  it('trafik: genel sayfa ve bilinmeyen yol ilk parçaya iner; tam yol sızmaz', () => {
    ciz('/xyz/abc?t=1');
    expect(sayfaGoruntulendi.mock.calls[0]).toEqual(['/xyz']);
  });

  // ── Her alt kimlik gidiş-dönüş (tablo) ────────────────────────────────────────────────────────
  it.each(Object.entries(ALT_SEKMELER).flatMap(([ust, t]) => t.kimlikler.map(alt => [ust, alt] as const)))(
    'her çift: %s/%s açılışta korunur (yazım yok)', (ust, alt) => {
      const yol = sekmedenYol({ ust, alt });
      ciz(yol);
      expect(adres()).toBe(yol);
      expect(yazim()).toEqual({ push: 0, replace: 0 });
      cleanup();
    });
});
