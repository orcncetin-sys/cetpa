/**
 * OnboardingFlow.test.tsx — kurulum paketindeki otomatik değerler: iki indirme düğmesi de gerçekten basılır, üretilen dosya okunur.
 */
import { readFileSync } from 'fs';
import { join } from 'path';
import { createElement, type ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import OnboardingFlow from './OnboardingFlow';

vi.mock('../firebase', () => ({ db: {} }));
vi.mock('../lib/dbClient', () => ({ doc: vi.fn(), setDoc: vi.fn(() => Promise.resolve()), serverTimestamp: vi.fn() }));
// Geçiş animasyonları adımları bekletmesin: `motion.div` düz `div`, `AnimatePresence` yalnız çocukları.
vi.mock('motion/react', () => ({
  motion: { div: ({ children, className }: { children?: ReactNode; className?: string }) => createElement('div', { className }, children) },
  AnimatePresence: ({ children }: { children?: ReactNode }) => children,
}));

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const HEX64 = /^[0-9a-f]{64}$/;

/** Sihirbazı «Kendi Sunucum» seçimine kadar yürütür, verilen düğmeye basar, indirilen dosyanın metnini döndürür. */
async function indir(dugme: RegExp): Promise<string> {
  const bloblar: Blob[] = [];
  URL.createObjectURL = vi.fn((b: Blob | MediaSource) => { bloblar.push(b as Blob); return 'blob:deneme'; });
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  render(<OnboardingFlow currentLanguage="tr" onComplete={() => {}} />);
  fireEvent.click(screen.getByRole('button', { name: /Hadi Başlayalım/ }));
  fireEvent.change(screen.getByPlaceholderText('Örn: Cetpa A.Ş.'), { target: { value: 'Deneme' } });
  fireEvent.click(screen.getByRole('button', { name: /Devam/ }));
  fireEvent.click(screen.getByRole('button', { name: /Devam/ }));
  fireEvent.click(screen.getByRole('button', { name: /Kendi Sunucum/ }));
  fireEvent.click(screen.getByRole('button', { name: dugme }));
  expect(bloblar).toHaveLength(1);
  return bloblar[0].text();
}

describe('OnboardingFlow kurulum paketi', () => {
  it.each([
    ['install.sh', /install\.sh\)/, 'cetpa_'],
    ['deploy paketi', /Manuel Deploy Paketi/, 'CHANGE_ME_'],
  ])('kurulum dosyasındaki değerler tarayıcının rastgele kaynağından gelir: %s', async (_ad, dugme, onek) => {
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    const kaynak = vi.spyOn(crypto, 'getRandomValues');
    const metin = await indir(dugme);

    const oturum = /^SESSION_TOKEN_SECRET=(.*)$/m.exec(metin)?.[1] ?? '';
    const mfa = /^MFA_COOKIE_SECRET=(.*)$/m.exec(metin)?.[1] ?? '';
    const parola = /^DATABASE_URL=postgresql:\/\/cetpa:([^@]*)@/m.exec(metin)?.[1] ?? '';
    expect(oturum).toMatch(HEX64);
    expect(mfa).toMatch(HEX64);
    expect(parola.startsWith(onek), parola).toBe(true);
    const parolaHex = parola.slice(onek.length);
    expect(parolaHex).toMatch(HEX64);
    expect(new Set([oturum, mfa, parolaHex]).size).toBe(3);
    expect(kaynak).toHaveBeenCalled();
    // Betikteki `DB_PASS` ile bağlantı dizgesindeki parola aynı değerdir.
    if (metin.startsWith('#!')) expect(metin).toContain(`DB_PASS="${parola}"`);
  });

  it('indirme gövdelerinde `Math.random` yok', () => {
    const src = readFileSync(join(process.cwd(), 'src/components/OnboardingFlow.tsx'), 'utf8');
    const bas = src.indexOf('const downloadDeployBundle');
    const son = src.indexOf('const handleComplete');
    expect(bas).toBeGreaterThan(-1);
    expect(son).toBeGreaterThan(bas);
    expect(src.slice(bas, son)).not.toContain('Math.random');
  });
});
