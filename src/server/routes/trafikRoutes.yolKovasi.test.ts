// @vitest-environment node
/**
 * trafikRoutes.yolKovasi.test.ts — YY-1.3 K5: alt sekme adresleri trafik kovasında üst sekmeye iner.
 *
 * İstemci sayaca zaten yalnız `/` + ilk parçayı gönderir (useRouteSync); sunucu kovası savunma olarak aynısını yapar: yalnız
 * `TOP_LEVEL_TABS` üyesi ilk parçada `/<ilk>/…` yolu `/<ilk>`e iner. Genel sayfalar ve `/` TAM eşleşme kalır; bilinmeyen `diger`.
 */
import { describe, expect, it } from 'vitest';
import { yolKovasi } from './trafikRoutes';
import { TOP_LEVEL_TABS } from '../../lib/topLevelTabs';
import { PUBLIC_PATHS } from '../../lib/publicPaths';

describe('yolKovasi (YY-1.3)', () => {
  it('alt sekme adresi üst sekmeye iner', () => {
    expect(yolKovasi('/muhasebe/mizan')).toBe('/muhasebe');
    expect(yolKovasi('/crm/musteriler')).toBe('/crm');
    expect(yolKovasi('/reports/analitik')).toBe('/reports');
    expect(yolKovasi('/muhasebe/banka-mutabakat?x=1#a')).toBe('/muhasebe');
    expect(yolKovasi('/crm/musteriler/')).toBe('/crm');
    expect(yolKovasi('/dashboard/x')).toBe('/dashboard');
  });

  it('her üst sekmenin ek parçalı yolu kendi kovasına iner', () => {
    for (const t of TOP_LEVEL_TABS) expect(yolKovasi(`/${t}/herhangi`), t).toBe(`/${t}`);
  });

  it('tam eşleşmeler aynen kalır: `/`, üst sekmeler, sorgu ve sondaki eğik çizgi atılır', () => {
    expect(yolKovasi('/')).toBe('/');
    expect(yolKovasi('/orders?kaynak=magaza')).toBe('/orders');
    expect(yolKovasi('/crm/')).toBe('/crm');
    for (const t of TOP_LEVEL_TABS) expect(yolKovasi(`/${t}`), t).toBe(`/${t}`);
  });

  it('genel sayfalar TAM eşleşme: ek parçalısı `diger`', () => {
    for (const p of Object.values(PUBLIC_PATHS)) {
      expect(yolKovasi(p), p).toBe(p);
      expect(yolKovasi(`${p}/x`), p).toBe('diger');
    }
    expect(yolKovasi('/privacy/x')).toBe('diger');
  });

  it('bilinmeyen yollar `diger` (kardinalite savunması)', () => {
    expect(yolKovasi('/xyz')).toBe('diger');
    expect(yolKovasi('/xyz/abc')).toBe('diger');
    expect(yolKovasi('/CRM/leads')).toBe('diger');
    expect(yolKovasi('/crmx/leads')).toBe('diger');
    expect(yolKovasi('/magaza-panel-baglan/x')).toBe('diger');
    expect(yolKovasi('')).toBe('diger');
    expect(yolKovasi(undefined)).toBe('diger');
    expect(yolKovasi(42)).toBe('diger');
  });

  it('uzun girdide kısa sürede döner', () => {
    const ham = '/'.repeat(100000) + 'a';
    const bas = performance.now();
    const sonuc = yolKovasi(ham);
    expect(performance.now() - bas).toBeLessThan(1000);
    expect(sonuc).toBe('diger');
  });

  it('sondaki birden çok eğik çizgi tek kovaya iner', () => {
    expect(yolKovasi('/privacy//')).toBe('/privacy');
    expect(yolKovasi('///')).toBe('/');
    expect(yolKovasi('/orders///')).toBe('/orders');
    expect(yolKovasi('')).toBe('diger');
    expect(yolKovasi('/')).toBe('/');
    expect(yolKovasi('?a=1')).toBe('/');
    expect(yolKovasi('#x')).toBe('/');
  });
});
