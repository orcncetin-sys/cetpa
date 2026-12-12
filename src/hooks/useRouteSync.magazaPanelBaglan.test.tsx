// @vitest-environment jsdom
/**
 * useRouteSync × mağaza paneli onay sayfası (şartname v6 § 5.3, § 7 «girişten sonra adres parçası yerinde»).
 *
 * Onay sayfası tembel yüklenir ve `#meydan=…&tur=…` parçasını girişten SONRA, ilk çiziminde okur. Sekme durumu o arada
 * değişirse (yetkisiz sekmeden panoya dönüş, klavye kısayolu) kancanın «durum → adres» efekti `navigate('/')` çağırır ve
 * parçayı silerdi; sayfa da «bağlantı isteği bozuk» basardı. Karşı örnek aynı dosyada: korunmayan yolda adres DEĞİŞİR.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { BrowserRouter, useLocation } from 'react-router-dom';
import { MAGAZA_BAYI_BAGLAN_YOLU, MAGAZA_PANEL_BAGLAN_YOLU } from '../lib/magazaPanelBaglan';

const sayfaGoruntulendi = vi.hoisted(() => vi.fn());
vi.mock('../lib/trafik', () => ({ sayfaGoruntulendi }));

import { useRouteSync } from './useRouteSync';

const PARCA = `#meydan=${'M'.repeat(43)}&tur=${'T'.repeat(22)}`;
const setActiveTab = vi.fn();

function Sarmal({ sekme }: { sekme: string }) {
  useRouteSync({ activeTab: sekme, setActiveTab });
  const konum = useLocation();
  return <output data-testid="konum">{`${konum.pathname}${konum.search}${konum.hash}`}</output>;
}
// GERÇEK tarayıcı tarihçesi (jsdom `window.history` + `BrowserRouter`): kanca yazılacak adresi tarayıcının gerçek adresiyle karşılaştırır
// (YY-1.3); bellek yönlendiricisinde gerçek adres hiç değişmez. Anlam aynı: koruma yolda adresi yerinde bırakır, korumasızda `/`a çevirir.
const ciz = (giris: string, sekme: string) => {
  window.history.replaceState(null, '', giris);
  return render(<BrowserRouter><Sarmal sekme={sekme} /></BrowserRouter>);
};
const konum = (): string => screen.getByTestId('konum').textContent ?? '';

describe('useRouteSync — `/magaza-panel-baglan` yolunda adrese DOKUNMAZ', () => {
  afterEach(() => { cleanup(); setActiveTab.mockReset(); sayfaGoruntulendi.mockReset(); });

  it('açılışta (sekme durumu yolun kendisi) yol ve parça yerinde; adresten sekme TÜRETİLMEZ', () => {
    ciz(`${MAGAZA_PANEL_BAGLAN_YOLU}${PARCA}`, 'magaza-panel-baglan');
    expect(konum()).toBe(`/magaza-panel-baglan${PARCA}`);
    expect(setActiveTab).not.toHaveBeenCalled();
    // Trafik sayacına yalnız YOL gider (parça — meydan / tur — gitmez).
    expect(sayfaGoruntulendi.mock.calls).toEqual([['/magaza-panel-baglan']]);
  });

  it('girişten sonra sekme durumu değişse de (pano, siparişler) yol ve parça YERİNDE kalır', () => {
    const { rerender } = ciz(`${MAGAZA_PANEL_BAGLAN_YOLU}${PARCA}`, 'magaza-panel-baglan');
    for (const sekme of ['dashboard', 'orders', 'dashboard']) {
      rerender(<BrowserRouter><Sarmal sekme={sekme} /></BrowserRouter>);
      expect(konum(), sekme).toBe(`/magaza-panel-baglan${PARCA}`);
    }
  });

  it('sekme durumu baştan «dashboard» olsa da (açılış efekti) adres değişmez', () => {
    ciz(`${MAGAZA_PANEL_BAGLAN_YOLU}${PARCA}`, 'dashboard');
    expect(konum()).toBe(`/magaza-panel-baglan${PARCA}`);
  });

  it('KARŞI ÖRNEK: korunmayan yolda aynı efekt adresi `/`a çevirir ve parçayı siler (koruma olmasa onay sayfasında da böyle olurdu)', () => {
    ciz(`/bilinmeyen-yol${PARCA}`, 'dashboard');
    expect(konum()).toBe('/');
  });

  it('koruma TAM yol eşleşmesidir: alt yol ya da benzer ad korunmaz', () => {
    ciz(`${MAGAZA_PANEL_BAGLAN_YOLU}-x${PARCA}`, 'dashboard');
    expect(konum()).toBe('/');
  });
});

// Müşteri / bayi ekranı onay sayfası (2026-10-21, H16): aynı koruma. Bayi yolunda `#meydan=…&tur=…` girişten, «Çıkış yap» + yeniden girişten
// ve iki adımlı doğrulamanın `reload`'undan sonra da yerinde kalmalı (yoksa onay düğmesi çizilmez).
describe('useRouteSync — `/magaza-bayi-baglan` yolunda da adrese DOKUNMAZ', () => {
  afterEach(() => { cleanup(); setActiveTab.mockReset(); sayfaGoruntulendi.mockReset(); });

  it('açılışta ve sekme durumu değişse de (pano, siparişler) yol ve parça YERİNDE; adresten sekme türetilmez; sayaca yalnız yol gider', () => {
    const { rerender } = ciz(`${MAGAZA_BAYI_BAGLAN_YOLU}${PARCA}`, 'dashboard');
    expect(konum()).toBe(`/magaza-bayi-baglan${PARCA}`);
    expect(setActiveTab).not.toHaveBeenCalled();
    for (const sekme of ['orders', 'dashboard', 'admin']) {
      rerender(<BrowserRouter><Sarmal sekme={sekme} /></BrowserRouter>);
      expect(konum(), sekme).toBe(`/magaza-bayi-baglan${PARCA}`);
    }
    expect(sayfaGoruntulendi.mock.calls[0]).toEqual(['/magaza-bayi-baglan']);
  });

  it('koruma TAM yol eşleşmesidir: alt yol ya da benzer ad korunmaz (karşı örnek)', () => {
    ciz(`${MAGAZA_BAYI_BAGLAN_YOLU}-x${PARCA}`, 'dashboard');
    expect(konum()).toBe('/');
  });
});
