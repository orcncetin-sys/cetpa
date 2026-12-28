// @vitest-environment jsdom
/**
 * Toast.test.tsx — bildirim sağlayıcısı: süreler, en çok 5 bildirim, tıklayınca kapanma ve zamanlayıcıların ömrü.
 * Bildirim kaldırılınca (süre dışında: tıklama, 5 sınırı, sağlayıcının sökülmesi) zamanlayıcısı da kalmamalı; kalan zamanlayıcı
 * test ortamı kapandıktan sonra ateşlenip koşuyu kırmızıya çevirebiliyor.
 */
import { StrictMode, useEffect } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { ToastProvider, useToast } from './Toast';

const BASARI = 'bg-emerald-600/95';

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

/** Sağlayıcıyı çizer; `goster` her çağrıyı ayrı `act` içinde yapar (her bildirim gerçekten ekrana çizilir). */
function kur() {
  const { result, unmount } = renderHook(() => useToast(), { wrapper: ToastProvider });
  const toast = result.current;
  return { toast, kaldir: unmount, goster: (ileti: string, tur?: string) => act(() => toast(ileti, tur)) };
}
const ilerle = (ms: number) => act(() => { vi.advanceTimersByTime(ms); });

describe('bildirim süresi ve türü', () => {
  it.each([
    ['success', 4000, BASARI],
    ['error', 8000, 'bg-red-600/95'],
    ['warning', 4000, 'bg-amber-500/95'],
    ['info', 4000, 'bg-gray-800/95'],
    ['bilinmeyen', 4000, BASARI],
    [undefined, 4000, BASARI],
  ])('tür «%s»: %i ms görünür, kendi rengini taşır', (tur, sure, sinif) => {
    const { goster } = kur();
    goster('İleti', tur);
    expect(screen.getByText('İleti')).toHaveClass(sinif);
    ilerle(sure - 100);
    expect(screen.getByText('İleti')).toBeInTheDocument();
    ilerle(100);
    expect(screen.queryByText('İleti')).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('boş ileti ne bildirim ne zamanlayıcı üretir', () => {
    const { goster } = kur();
    goster('', 'error');
    expect(document.querySelector('.cursor-pointer')).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('sonradan gelen bildirim öncekinin süresini baştan başlatmaz', () => {
    const { goster } = kur();
    goster('Birinci');
    ilerle(3000);
    goster('İkinci');
    ilerle(1000);
    expect(screen.queryByText('Birinci')).toBeNull();
    expect(screen.getByText('İkinci')).toBeInTheDocument();
    // İkincinin süresi, birincisi kapanınca da baştan başlamaz: 3. saniyede geldi, 7. saniyede gider.
    ilerle(3000);
    expect(screen.queryByText('İkinci')).toBeNull();
  });
});

describe('bildirim kaldırılınca zamanlayıcısı kalmaz', () => {
  it('en çok 5 bildirim: altıncıda en eskisi düşer, zamanlayıcısı da silinir', () => {
    const { goster } = kur();
    for (let i = 1; i <= 6; i++) goster(`Bildirim ${i}`);
    expect(screen.queryByText('Bildirim 1')).toBeNull();
    for (let i = 2; i <= 6; i++) expect(screen.getByText(`Bildirim ${i}`)).toBeInTheDocument();
    expect(vi.getTimerCount()).toBe(5);
  });

  it('tıklayınca kapanır', () => {
    const { goster } = kur();
    goster('Tıkla', 'error');
    fireEvent.click(screen.getByText('Tıkla'));
    expect(screen.queryByText('Tıkla')).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('sağlayıcı kaldırılınca (tek bildirim)', () => {
    const { goster, kaldir } = kur();
    goster('Kaydedildi');
    expect(vi.getTimerCount()).toBe(1);
    kaldir();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('sağlayıcı kaldırılınca (iki bildirim, biri hata)', () => {
    const { goster, kaldir } = kur();
    goster('Kaydedildi');
    goster('Olmadı', 'error');
    expect(vi.getTimerCount()).toBe(2);
    kaldir();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('kaldırılmış sağlayıcıda çağrı zamanlayıcı kurmaz', () => {
    const { toast, kaldir } = kur();
    kaldir();
    act(() => toast('Geç gelen yanıt', 'error'));
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('StrictMode', () => {
  it('bağlanma etkisinde gösterilen bildirim süresi dolunca kaybolur', () => {
    function Baglaninca() {
      const toast = useToast();
      useEffect(() => { toast('Açılış'); }, [toast]);
      return null;
    }
    render(<StrictMode><ToastProvider><Baglaninca /></ToastProvider></StrictMode>);
    expect(screen.getAllByText('Açılış').length).toBeGreaterThan(0);
    ilerle(4000);
    expect(screen.queryByText('Açılış')).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
  });
});
