// @vitest-environment jsdom
/**
 * useRouteSync × tarihçe gezintisi (`popstate`) — durum, tarayıcının gerçek adresine uydurulur.
 *
 * Düzenek `useRouteSync.altSekme.test.tsx` ile aynıdır: konumu elle verilen yönlendirici (Geri'de yönlendirici konumu kendiliğinden
 * değişmez, kancanın konum anahtarı aynı kalır) ve `BrowserRouter` ile gerçek yönlendirici. Gerçek zamanlı bekleme yok.
 */
import { StrictMode, useState } from 'react';
import { act, cleanup, render, screen } from '@testing-library/react';
import { BrowserRouter, Router, useLocation } from 'react-router-dom';
import type { Location, To } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MAGAZA_PANEL_BAGLAN_YOLU } from '../lib/magazaPanelBaglan';

const sayfaGoruntulendi = vi.hoisted(() => vi.fn());
vi.mock('../lib/trafik', () => ({ sayfaGoruntulendi }));

import { useRouteSync } from './useRouteSync';
import { altSekmeliUstMu, yoldanSekme } from '../lib/altSekmeler';

interface Kontrol {
  git: (ust: string, alt?: string) => void;
  kendiliginden: (hedef: { ust: string; alt?: string }) => void;
}
let kontrol: Kontrol;
let uygulaCagrilari: Array<[string, string]> = [];

function Kap() {
  const [activeTab, setActiveTab] = useState(() => yoldanSekme(window.location.pathname).ust ?? 'dashboard');
  const [alt, setAlt] = useState<Record<string, string>>(() => {
    const c = yoldanSekme(window.location.pathname);
    return { crm: 'leads', lojistik: 'sevkiyat', admin: 'overview', reports: 'genel', 'satin-alma': 'pos', ...(c.ust && altSekmeliUstMu(c.ust) ? { [c.ust]: c.alt } : {}) };
  });
  const kimlik = alt[activeTab] ?? '';
  const uygula = (ust: string, a: string): void => {
    uygulaCagrilari.push([ust, a]);
    if (altSekmeliUstMu(ust)) setAlt(o => ({ ...o, [ust]: a }));
  };
  const sonuc = useRouteSync({ activeTab, setActiveTab, altSekme: { kimlik, uygula } });
  kontrol = {
    git: (ust, a) => {
      setActiveTab(ust);
      if (a !== undefined) setAlt(o => ({ ...o, [ust]: a }));
    },
    kendiliginden: (hedef) => { sonuc.kendiliginden(hedef); },
  };
  const yonlendiriciYolu = useLocation().pathname;
  return <><output data-testid="durum">{`${activeTab}|${kimlik}`}</output><output data-testid="konum">{yonlendiriciYolu}</output></>;
}

// Router konumunu GECİKTİREN yönlendirici: `navigate` tarayıcının gerçek adresini hemen değiştirir, router `location`ı yalnız
// `konumlariSalla()` ile (ya da `konumVer` ile verilen yolla) gelir.
const kuyruk: Array<() => void> = [];
let konumVer: (yol: string) => void = () => undefined;
function GecikmeliYonlendirici({ children }: { children: React.ReactNode }) {
  const bicim = (yol?: string): Location => ({ pathname: yol ?? window.location.pathname, search: window.location.search, hash: window.location.hash, state: null, key: `g${Math.random()}` });
  const [konum, setKonum] = useState<Location>(() => ({ ...bicim(), key: 'default' }));
  const href = (to: To): string => (typeof to === 'string' ? to : `${to.pathname ?? ''}${to.search ?? ''}${to.hash ?? ''}`);
  const [gezgin] = useState(() => ({
    createHref: href,
    go: (n: number) => window.history.go(n),
    push: (to: To) => { window.history.pushState(null, '', href(to)); const k = bicim(); kuyruk.push(() => setKonum(k)); },
    replace: (to: To) => { window.history.replaceState(null, '', href(to)); const k = bicim(); kuyruk.push(() => setKonum(k)); },
  }));
  konumVer = (yol) => { const k = bicim(yol); setKonum(k); };
  return <Router location={konum} navigator={gezgin}>{children}</Router>;
}
const konumlariSalla = (adet = kuyruk.length) => act(async () => { for (let i = 0; i < adet; i++) kuyruk.shift()?.(); });

const ciz = (adres: string, { strict = false, gecikmeli = true }: { strict?: boolean; gecikmeli?: boolean } = {}) => {
  window.history.replaceState(null, '', adres);
  degistirme.mockClear();
  itme.mockClear();
  kuyruk.length = 0;
  const Y = gecikmeli ? GecikmeliYonlendirici : BrowserRouter;
  const agac = <Y><Kap /></Y>;
  return render(strict ? <StrictMode>{agac}</StrictMode> : agac);
};
const durum = (): string => screen.getByTestId('durum').textContent ?? '';
/** Yönlendiricinin (router) o anki yolu: tarayıcının adresinden geride olabilir. */
const konum = (): string => screen.getByTestId('konum').textContent ?? '';
const adres = (): string => `${window.location.pathname}${window.location.search}${window.location.hash}`;

type Casus = { mock: { calls: unknown[][] }; mockClear: () => void };
let itme: Casus;
let degistirme: Casus;
const yazim = () => ({
  push: itme.mock.calls.filter(c => c[2] != null).length,
  replace: degistirme.mock.calls.filter(c => c[2] != null).length,
});

/** Tarihçede `n` adım gider ve `popstate` gelene kadar bekler. */
async function gezin(n: number): Promise<void> {
  await act(async () => {
    await new Promise<void>(coz => { window.addEventListener('popstate', () => coz(), { once: true }); window.history.go(n); });
    await Promise.resolve();
  });
}
const geri = (): Promise<void> => gezin(-1);
const ileri = (): Promise<void> => gezin(1);
const git = async (ust: string, alt?: string): Promise<void> => { await act(async () => { kontrol.git(ust, alt); }); };
/** Tarayıcının adresini elle değiştirir ve `popstate` ateşler (tarihçe kaydı eklenmez ya da eklenir; sayaçlar sıfırlanır). */
const adresVePopstate = async (yeni: string): Promise<void> => {
  window.history.pushState(null, '', yeni);
  itme.mockClear();
  await act(async () => { window.dispatchEvent(new PopStateEvent('popstate')); });
};

describe('useRouteSync × tarihçe gezintisi', () => {
  beforeEach(() => {
    uygulaCagrilari = [];
    kuyruk.length = 0;
    itme = vi.spyOn(window.history, 'pushState');
    degistirme = vi.spyOn(window.history, 'replaceState');
  });
  afterEach(() => { cleanup(); vi.restoreAllMocks(); sayfaGoruntulendi.mockReset(); });

  it('(a) yönlendirici konumu gelmeden Geri: durum önceki alt sekmeye döner, yeni kayıt yazılmaz', async () => {
    ciz('/crm');
    await git('crm', 'musteriler');
    expect(adres()).toBe('/crm/musteriler');
    kuyruk.length = 0;                 // yönlendirici konumu henüz gelmedi
    degistirme.mockClear(); itme.mockClear();
    await geri();
    expect(adres()).toBe('/crm');
    expect(durum()).toBe('crm|leads');
    expect(yazim()).toEqual({ push: 0, replace: 0 });
    expect(uygulaCagrilari).toEqual([['crm', 'leads']]);
  });

  it('(a2) birden çok adım geri gidilirken durum yönlendirici konumuna değil tarayıcının adresine uyar', async () => {
    ciz('/crm');
    await git('orders');
    await konumlariSalla();            // yönlendirici `/orders`te
    await git('lojistik', 'depo');
    kuyruk.length = 0;
    degistirme.mockClear(); itme.mockClear();
    await gezin(-2);
    expect(adres()).toBe('/crm');
    expect(durum()).toBe('crm|leads');
    expect(yazim()).toEqual({ push: 0, replace: 0 });
  });

  it('(b) sonradan gelen yönlendirici konumları durumu değiştirmez ve adrese yazım üretmez', async () => {
    ciz('/crm');
    await git('crm', 'musteriler');
    degistirme.mockClear(); itme.mockClear();
    await geri();
    expect(durum()).toBe('crm|leads');
    uygulaCagrilari = [];
    await konumlariSalla();            // gecikmiş yeni konum (`/crm/musteriler`)
    expect(durum()).toBe('crm|leads');
    await act(async () => { konumVer('/crm'); });   // ardından eski konum
    expect(durum()).toBe('crm|leads');
    expect(adres()).toBe('/crm');
    expect(yazim()).toEqual({ push: 0, replace: 0 });
    expect(uygulaCagrilari).toEqual([]);
  });

  it.each([
    ['genel sayfa', '/privacy'],
    ['mağaza bağlan sayfası', `${MAGAZA_PANEL_BAGLAN_YOLU}#meydan=${'M'.repeat(43)}&tur=${'T'.repeat(22)}`],
    ['tanınmayan yol', '/yok-boyle-bir-yol'],
  ])('(c) %s yoluna gezinti: durum ve adres değişmez', async (_ad, yol) => {
    ciz('/crm/musteriler');
    await adresVePopstate(yol);
    expect(durum()).toBe('crm|musteriler');
    expect(adres()).toBe(yol);
    expect(yazim()).toEqual({ push: 0, replace: 0 });
    expect(uygulaCagrilari).toEqual([]);
  });

  it('(d) yol aynı, yalnız parça değişir: durum ve adres değişmez', async () => {
    ciz('/crm/musteriler');
    await adresVePopstate('/crm/musteriler#bolum');
    expect(durum()).toBe('crm|musteriler');
    expect(adres()).toBe('/crm/musteriler#bolum');
    expect(yazim()).toEqual({ push: 0, replace: 0 });
    expect(uygulaCagrilari).toEqual([]);
  });

  it('(e) Geri\'den hemen sonra İleri: durum yeni alt sekmeye döner', async () => {
    ciz('/crm');
    await git('crm', 'musteriler');
    kuyruk.length = 0;
    await geri();
    await ileri();
    expect(adres()).toBe('/crm/musteriler');
    expect(durum()).toBe('crm|musteriler');
    expect(uygulaCagrilari).toEqual([['crm', 'leads'], ['crm', 'musteriler']]);
    expect(yazim()).toEqual({ push: 1, replace: 0 });   // yalnız ilk geçişin kaydı
  });

  it('(f) `StrictMode` altında Geri: tek `uygula` çağrısı, yazım yok; sökmeden sonra `popstate` çağrı üretmez', async () => {
    const { unmount } = ciz('/crm', { strict: true });
    await git('crm', 'musteriler');
    kuyruk.length = 0;
    degistirme.mockClear(); itme.mockClear();
    await geri();
    expect(durum()).toBe('crm|leads');
    expect(uygulaCagrilari).toEqual([['crm', 'leads']]);
    expect(yazim()).toEqual({ push: 0, replace: 0 });
    unmount();
    uygulaCagrilari = [];
    window.history.pushState(null, '', '/orders');
    await act(async () => { window.dispatchEvent(new PopStateEvent('popstate')); });
    expect(uygulaCagrilari).toEqual([]);
  });

  it('(g) kendiliğinden işareti asılıyken gezinti: durum uyar, sonraki kullanıcı geçişi yeni kayıt yazar', async () => {
    ciz('/crm');
    await git('orders');
    await act(async () => { kontrol.kendiliginden({ ust: 'dashboard' }); });   // işaret kuruldu, durum değişmedi
    kuyruk.length = 0;
    await geri();
    expect(durum()).toBe('crm|leads');
    degistirme.mockClear(); itme.mockClear();
    await git('orders');
    expect(adres()).toBe('/orders');
    expect(yazim()).toEqual({ push: 1, replace: 0 });
  });

  it('(h) gerçek yönlendiriciyle oturmuş Geri: `uygula` tam bir kez çağrılır', async () => {
    ciz('/crm', { gecikmeli: false });
    await git('crm', 'musteriler');
    await act(async () => { await Promise.resolve(); });
    expect(adres()).toBe('/crm/musteriler');
    await geri();
    await act(async () => { await Promise.resolve(); });
    expect(adres()).toBe('/crm');
    expect(durum()).toBe('crm|leads');
    expect(uygulaCagrilari).toEqual([['crm', 'leads']]);
  });

  it('(i) yönlendirici konumu tarihçe gezintisinden önce işlenince adrese yeni kayıt yazılmaz', async () => {
    // Yönlendirici konumu, tarayıcı adresi gerilemişken eşitleme etkisine ulaşırsa etki durumdan adrese yazmaz; durum sonraki
    // `popstate` işleyicisinde adrese uydurulur.
    ciz('/crm');
    await git('crm', 'musteriler');
    expect(adres()).toBe('/crm/musteriler');
    expect(kuyruk.length, 'ön koşul: yönlendirici konumu kuyrukta').toBe(1);
    window.history.replaceState(null, '', '/crm');     // tarayıcının adresi geride; gezinti olayı henüz işlenmedi
    degistirme.mockClear(); itme.mockClear(); uygulaCagrilari = [];
    await konumlariSalla();
    expect(konum(), 'ön koşul: etki yeni konumla koştu').toBe('/crm/musteriler');
    expect(window.location.pathname, 'ön koşul: adres geride').toBe('/crm');
    expect(uygulaCagrilari, 'ön koşul: gezinti henüz işlenmedi').toEqual([]);
    expect(yazim()).toEqual({ push: 0, replace: 0 });
    expect(durum()).toBe('crm|musteriler');
    await act(async () => { window.dispatchEvent(new PopStateEvent('popstate')); });
    expect(adres()).toBe('/crm');
    expect(durum()).toBe('crm|leads');
    expect(uygulaCagrilari).toEqual([['crm', 'leads']]);
    expect(yazim()).toEqual({ push: 0, replace: 0 });
  });

  it('(j2) durum değişimiyle birlikte gelen konum güncellemesi adrese yazar', async () => {
    ciz('/crm');
    await git('crm', 'musteriler');
    await git('lojistik', 'depo');
    expect(adres()).toBe('/lojistik/depo');
    expect(kuyruk.length, 'ön koşul: iki yönlendirici konumu kuyrukta').toBe(2);
    await act(async () => { kuyruk.shift()?.(); kontrol.git('orders'); });   // eski konum ile durum değişimi aynı çizimde
    expect(konum(), 'ön koşul: yönlendirici eski konumda').toBe('/crm/musteriler');
    expect(durum()).toBe('orders|');
    expect(adres()).toBe('/orders');
    expect(yazim().push).toBe(3);
  });
});
