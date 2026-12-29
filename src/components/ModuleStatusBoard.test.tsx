/**
 * ModuleStatusBoard → «Küçük dosya» eşiği (YE5b): 80 satır. Bağlı ve çalışan küçük bileşenler 80–150 satır aralığında; salt
 * satır sayısı eksiklik göstergesi değil. Pano taklit veriyle çizilir, ağa çıkılmaz.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, within } from '@testing-library/react';

vi.mock('../lib/dbClient', () => ({ authedFetch: vi.fn() }));

import { authedFetch } from '../lib/dbClient';
import ModuleStatusBoard from './ModuleStatusBoard';

afterEach(cleanup);

async function etiket(satir: number): Promise<HTMLElement> {
  const modul = { id: 'm', label: 'Örnek Modül', file: 'src/components/Ornek.tsx', group: 'Deneme', exists: true, lines: satir, stubMarkers: [], wired: true, mtimeMs: null };
  vi.mocked(authedFetch).mockImplementation(async (yol) =>
    new Response(JSON.stringify(yol === '/api/ops/module-status' ? { modules: [modul] } : {}), { status: 200 }));
  render(<ModuleStatusBoard currentLanguage="tr" toast={vi.fn()} />);
  const ad = await screen.findByText('Örnek Modül');
  return ad.parentElement as HTMLElement;
}

describe('ModuleStatusBoard — «Küçük dosya» eşiği', () => {
  it.each([135, 80])('%i satırlık bağlı dosya küçük sayılmaz', async (satir) => {
    const satirKutusu = await etiket(satir);
    expect(within(satirKutusu).queryByText('Küçük dosya')).toBeNull();
    expect(within(satirKutusu).getByText('Geliştirilmiş görünüyor')).toBeTruthy();
  });

  it.each([60, 79])('%i satırlık dosya «Küçük dosya»', async (satir) => {
    expect(within(await etiket(satir)).getByText('Küçük dosya')).toBeTruthy();
  });
});
