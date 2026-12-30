/**
 * CariEkstrePanel.yenidenDene.test.tsx — sunucuya ulaşılamayınca ileti ve «Yeniden dene» (şartname «yeniden dene» YD2).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import CariEkstrePanel from './CariEkstrePanel';

const authFetch = vi.fn();
vi.mock('../services/authFetch', () => ({ authFetch: (...a: unknown[]) => authFetch(...a) }));
vi.mock('../services/ebelgeIndir', () => ({ eBelgeIndir: vi.fn() }));
vi.mock('../lib/dbClient', async () => (await import('../hooks/useArkaPlanIsi.testDuzenegi')).dbClientSahtesi);

// Süslü ayraç şart: `beforeEach`ten dönen işlevi vitest temizlik olarak çağırır.
beforeEach(() => { authFetch.mockReset(); });
afterEach(() => cleanup());

const okunamaz = (status: number) => () => Promise.resolve({ ok: false, status, json: () => Promise.reject(new SyntaxError('HTML')) });
const govde = (status: number, g: unknown) => () => Promise.resolve({ ok: status < 400, status, json: () => Promise.resolve(g) });
const satir = { id: 'h1', cha_kod: '120.01.001', cha_evrak_tip: 29, cha_tip: 0, cha_meblag: 100, cha_tarihi: '2025-04-23', cha_evrakno_seri: 'LUCA', cha_evrakno_sira: '1' };

const DILLER = [
  { dil: 'tr', ulasilamadi: 'Sunucuya ulaşılamadı. Birazdan yeniden deneyin.', yuklenemedi: 'Ekstre yüklenemedi', dugme: 'Yeniden dene', acilis: 'Açılış fişi · Borç' },
  { dil: 'en', ulasilamadi: 'Could not reach the server. Please try again shortly.', yuklenemedi: 'Statement could not be loaded', dugme: 'Try again', acilis: /· Debit/ },
];

describe.each(DILLER)('CariEkstrePanel — yeniden dene ($dil)', ({ dil, ulasilamadi, yuklenemedi, dugme, acilis }) => {
  const ciz = () => render(<CariEkstrePanel cariKod="120.01.001" currentLanguage={dil} customerName="Şahin Yapı" />);
  const bantMetni = async () => (await screen.findByRole('alert')).textContent;

  it('istek fırlatırsa «sunucuya ulaşılamadı»', async () => {
    authFetch.mockImplementation(() => Promise.reject(new TypeError('Failed to fetch')));
    ciz();
    expect(await bantMetni()).toBe(ulasilamadi);
  });

  it.each([502, 503, 504])('%i ve okunamayan gövde → «sunucuya ulaşılamadı»', async durum => {
    authFetch.mockImplementation(okunamaz(durum));
    ciz();
    expect(await bantMetni()).toBe(ulasilamadi);
  });

  it('gövdede error varsa (503 olsa da) önekli ileti', async () => {
    authFetch.mockImplementation(govde(503, { success: false, error: 'Deneme iletisi' }));
    ciz();
    expect(await bantMetni()).toBe(`${yuklenemedi}: Deneme iletisi`);
  });

  it('500 ve okunamayan gövde → yalnız «yüklenemedi»', async () => {
    authFetch.mockImplementation(okunamaz(500));
    ciz();
    expect(await bantMetni()).toBe(yuklenemedi);
  });

  it('düğme bandın dışında; basınca aynı yükleme yeniden çalışır ve ekstre gelir', async () => {
    authFetch.mockImplementationOnce(okunamaz(502)).mockImplementation(govde(200, { success: true, satirlar: [satir] }));
    ciz();
    const bant = await screen.findByRole('alert');
    const tus = screen.getByRole('button', { name: dugme });
    expect(bant.contains(tus)).toBe(false);
    expect(tus).toHaveAttribute('type', 'button');
    fireEvent.click(tus);
    expect(await screen.findByText(acilis)).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByRole('button', { name: dugme })).toBeNull();
    expect(authFetch.mock.calls).toEqual([['/api/mikro/cari-hareket/120.01.001'], ['/api/mikro/cari-hareket/120.01.001']]);
  });
});
