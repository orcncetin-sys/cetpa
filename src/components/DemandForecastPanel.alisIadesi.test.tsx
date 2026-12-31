/**
 * DemandForecastPanel.alisIadesi.test.tsx — ham Mikro başlığı döngüsü: alış iadesi faturası ciro projeksiyonuna girmez
 * (şartname alış iadesi AI3 #7). Panel GERÇEKTEN çizilir; modele giden istek gövdesi okunur. Veri uydurmadır.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react';
import DemandForecastPanel from './DemandForecastPanel';
import { paraYaz } from '../utils/currency';

const { veri } = vi.hoisted(() => ({ veri: {} as Record<string, Record<string, unknown>[]> }));

vi.mock('../lib/dbClient', () => ({
  collection: (_db: unknown, ad: string) => ({ ad }),
  query: (hedef: { ad: string }) => hedef,
  where: () => ({}),
  limit: () => ({}),
  Timestamp: { fromDate: (d: Date) => d },
  getDocs: (hedef: { ad: string }) => Promise.resolve({
    docs: (veri[hedef.ad] ?? []).map((v, i) => ({ id: String(i), data: () => v })),
  }),
}));
vi.mock('../firebase', () => ({ db: {}, storage: {}, auth: { currentUser: { getIdToken: () => Promise.resolve('sınama-jetonu') } } }));

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('DemandForecastPanel — alış iadesi', () => {
  it('aylık ciroya yalnız olağan satış girer', async () => {
    veri.mikroFaturalar = [
      { cha_tip: '0', cha_tarihi: '2026-06-15', cha_meblag: 1200 },
      { cha_tip: '0', cha_tarihi: '2026-06-16', cha_meblag: 600, cha_normal_Iade: '1' },
    ];
    const istek = vi.fn((_u: unknown, _i?: RequestInit) => Promise.resolve(new Response('{"error":"dur"}', { status: 500 })));
    vi.stubGlobal('fetch', istek);
    render(<DemandForecastPanel currentLanguage="tr" />);
    fireEvent.click(screen.getByRole('button', { name: /Tahmin Oluştur/ }));
    await waitFor(() => expect(istek).toHaveBeenCalled());
    const govde = JSON.parse(String(istek.mock.calls[0][1]?.body)) as { monthlyArr: string[] };
    expect(govde.monthlyArr).toEqual([`2026-06: ${paraYaz(1200, { ondalik: 0 })}`]);
  });
});
