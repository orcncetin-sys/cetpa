// @vitest-environment jsdom
/**
 * SonSenkronRozeti.test.tsx — Pano'daki «son senkron» rozeti saatlik kart senkronunun satırını SAYMAZ (08.12.2026).
 *
 * Saatlik iş artık her koşuda syncLog'a bir satır yazıyor (sessiz düşüş arızasının onarımı). Rozet en yeni satırın yaşına bakar:
 * saatlik satır sayılırsa rozet hep «taze» görünür ve gece işlerinin (bakiye, stok miktarı, faturalar) günlerce düşmesini gizler.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { SAATLIK_ISLEM_ADI as SUNUCU_ADI } from '../server/acilisTani';

const satirlar = vi.hoisted(() => ({ liste: [] as Array<Record<string, unknown>> }));
vi.mock('../firebase', () => ({ db: {} }));
vi.mock('../lib/dbClient', async (asil) => ({
  ...(await asil<typeof import('../lib/dbClient')>()),
  onSnapshot: vi.fn((_s: unknown, geri: (s: { docs: Array<{ data: () => unknown }> }) => void) => { geri({ docs: satirlar.liste.map(x => ({ data: () => x })) }); return () => {}; }),
}));

import SonSenkronRozeti, { SAATLIK_ISLEM_ADI } from './SonSenkronRozeti';

const SAAT = 3_600_000;
const once = (saat: number): string => new Date(Date.now() - saat * SAAT).toISOString();
const ciz = (liste: Array<Record<string, unknown>>) => { satirlar.liste = liste; return render(<SonSenkronRozeti currentLanguage="tr" />); };
afterEach(cleanup);

describe('Son senkron rozeti', () => {
  it('işlem adı sunucudaki sabitle AYNI (sunucu modülü bileşene içe aktarılmaz; eşitlik burada tutulur)', () => {
    expect(SAATLIK_ISLEM_ADI).toBe(SUNUCU_ADI);
  });

  it('gece işi 3 gün önce, saatlik satır 10 dk önce: rozet GECE işinin yaşını gösterir (bayat), saatlik satır onu tazelemez', () => {
    const { container } = ciz([
      { timestamp: once(72), operation: 'SQL:STOK_HAREKETLERI', success: true },
      { timestamp: once(0.17), operation: SAATLIK_ISLEM_ADI, success: true },
    ]);
    expect(container.textContent).toContain('3 gün önce');
    expect(container.textContent).not.toContain('dk önce');
  });

  it('yalnız saatlik satır varsa «Henüz senkron yok» (gece senkronu hiç koşmamış)', () => {
    ciz([{ timestamp: once(0.5), operation: SAATLIK_ISLEM_ADI, success: true }]);
    expect(screen.getByText('Henüz senkron yok')).not.toBeNull();
  });

  it('saatlik olmayan en yeni satır sayılır (eski davranış)', () => {
    const { container } = ciz([
      { timestamp: once(30), operation: 'faturadan-siparis', success: true },
      { timestamp: once(2), operation: 'GenelAmacliMaliyetListesiV2', success: true },
    ]);
    expect(container.textContent).toContain('2 sa önce');
  });

  it('`onNavigate` yokken rozet düğme değildir: aynı içerik ve ipucu `div` ile çizilir', () => {
    ciz([{ timestamp: once(2), operation: 'ornek-islem', success: true }]);
    const rozet = screen.getByTitle('Son işlem: ornek-islem');
    expect(rozet.tagName).toBe('DIV');
    expect(rozet.textContent).toBe('Mikro senkron: 2 sa önce');
    expect(screen.queryByRole('button')).toBeNull();
    expect(Array.from(rozet.classList).filter(s => s.startsWith('cursor-') || s.startsWith('hover:'))).toEqual([]);
  });

  it('`onNavigate` varken rozet düğmedir ve tıklayınca onu çağırır', () => {
    satirlar.liste = [{ timestamp: once(2), operation: 'ornek-islem', success: true }];
    const git = vi.fn();
    render(<SonSenkronRozeti currentLanguage="tr" onNavigate={git} />);
    const rozet = screen.getByTitle('Son işlem: ornek-islem');
    expect(rozet.tagName).toBe('BUTTON');
    expect(Array.from(rozet.classList)).toEqual(expect.arrayContaining(['cursor-pointer', 'hover:brightness-95']));
    fireEvent.click(rozet);
    expect(git).toHaveBeenCalledTimes(1);
  });
});
