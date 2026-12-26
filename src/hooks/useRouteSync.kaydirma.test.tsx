// @vitest-environment jsdom
/**
 * useRouteSync × sayfa kaydırması — kullanıcı kaynaklı ÜST sekme değişiminde pencere başa döner; `replace` yazımları, alt sekme
 * değişimi ve tarihçe gezintisi kaydırmaya dokunmaz.
 *
 * Düzenek `useRouteSync.altSekme.test.tsx` gibi gerçek tarayıcı tarihçesi + `BrowserRouter`. jsdom `window.scrollTo` uygulamaz:
 * casusla değiştirilir; her çağrıda tarayıcının o anki yolu kaydedilir (çağrının `navigate`'ten SONRA geldiğinin ölçüsü).
 */
import { StrictMode, useState } from 'react';
import { act, cleanup, render, screen } from '@testing-library/react';
import { BrowserRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../lib/trafik', () => ({ sayfaGoruntulendi: vi.fn() }));

import { useRouteSync } from './useRouteSync';
import { altSekmeliUstMu, yoldanSekme } from '../lib/altSekmeler';

interface Kontrol {
  /** Kullanıcı kaynaklı geçiş (menü, düğme). */
  git: (ust: string, alt?: string) => void;
  /** Rol kapısının yaptığı: işaretle + panoya düş. */
  dusur: () => void;
}
let kontrol: Kontrol;

function Kap() {
  const [activeTab, setActiveTab] = useState(() => yoldanSekme(window.location.pathname).ust ?? 'dashboard');
  const [alt, setAlt] = useState<Record<string, string>>(() => {
    const c = yoldanSekme(window.location.pathname);
    return { crm: 'leads', lojistik: 'sevkiyat', ...(c.ust && altSekmeliUstMu(c.ust) ? { [c.ust]: c.alt } : {}) };
  });
  const kimlik = alt[activeTab] ?? '';
  const uygula = (ust: string, a: string): void => {
    if (altSekmeliUstMu(ust)) setAlt(o => ({ ...o, [ust]: a }));
  };
  const { kendiliginden } = useRouteSync({ activeTab, setActiveTab, altSekme: { kimlik, uygula } });
  kontrol = {
    git: (ust, a) => {
      setActiveTab(ust);
      if (a !== undefined) setAlt(o => ({ ...o, [ust]: a }));
    },
    dusur: () => { kendiliginden({ ust: 'dashboard' }); setActiveTab('dashboard'); },
  };
  return <output data-testid="durum">{`${activeTab}|${kimlik}`}</output>;
}

const ciz = (adres: string, strict = false) => {
  window.history.replaceState(null, '', adres);
  const agac = <BrowserRouter><Kap /></BrowserRouter>;
  return render(strict ? <StrictMode>{agac}</StrictMode> : agac);
};
const durum = (): string => screen.getByTestId('durum').textContent ?? '';
const adres = (): string => window.location.pathname;
const git = async (ust: string, alt?: string): Promise<void> => { await act(async () => { kontrol.git(ust, alt); }); };

describe('useRouteSync × sayfa kaydırması', () => {
  let kaydirmalar: Array<{ argumanlar: unknown[]; yol: string }> = [];
  beforeEach(() => {
    kaydirmalar = [];
    vi.spyOn(window, 'scrollTo').mockImplementation((...argumanlar: unknown[]) => {
      kaydirmalar.push({ argumanlar, yol: window.location.pathname });
    });
  });
  afterEach(() => { cleanup(); vi.restoreAllMocks(); });

  it.each([['düz', false], ['StrictMode', true]])('üst sekme değişimi (%s): `scrollTo(0, 0)` tam bir kez ve `navigate`ten sonra', async (_ad, strict) => {
    ciz('/', strict);
    await git('orders');
    expect(adres()).toBe('/orders');
    expect(kaydirmalar).toEqual([{ argumanlar: [0, 0], yol: '/orders' }]);
  });

  it('alt sekmesi olan üst sekmeye geçiş de başa döner', async () => {
    ciz('/orders');
    await git('crm', 'musteriler');
    expect(adres()).toBe('/crm/musteriler');
    expect(kaydirmalar).toEqual([{ argumanlar: [0, 0], yol: '/crm/musteriler' }]);
  });

  it('aynı üst sekme içinde alt sekme değişimi: çağrı yok', async () => {
    ciz('/crm');
    await git('crm', 'musteriler');
    expect(adres()).toBe('/crm/musteriler');
    expect(kaydirmalar).toEqual([]);
  });

  it.each([['kurallı adres', '/orders', '/orders'], ['kurallı olmayan adres', '/dashboard', '/']])(
    'açılış (%s): çağrı yok', async (_ad, acilis, beklenen) => {
      ciz(acilis);
      await act(async () => { await Promise.resolve(); });
      expect(adres()).toBe(beklenen);
      expect(kaydirmalar).toEqual([]);
    });

  it('kendiliğinden değişim (rol kapısı panoya düşürür): çağrı yok', async () => {
    ciz('/orders');
    await act(async () => { kontrol.dusur(); });
    expect(adres()).toBe('/');
    expect(kaydirmalar).toEqual([]);
  });

  it('tarihçe gezintisi (Geri / İleri): çağrı yok', async () => {
    ciz('/crm');
    await git('orders');
    kaydirmalar = [];
    for (const [adim, beklenen] of [[-1, 'crm|leads'], [1, 'orders|']] as const) {
      await act(async () => {
        await new Promise<void>(coz => { window.addEventListener('popstate', () => coz(), { once: true }); window.history.go(adim); });
        await Promise.resolve();
      });
      expect(durum()).toBe(beklenen);
    }
    expect(kaydirmalar).toEqual([]);
  });
});
