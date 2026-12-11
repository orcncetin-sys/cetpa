/**
 * useSekmeVerileri.vergiSirasi.test.ts: Pano'nun «Yaklaşan vergi tarihleri» kartı EN YAKIN dört tarihi gösterir (onarım 08.12.2026).
 *
 * Hata: dinleyici süzdükten sonra SIRALAMADAN ilk dört satırı alıyordu. Koleksiyon ekleme sırasıyla geldiği için, 2027 satırları
 * (Ocak 2027 dahil) zaten var olan 17.02.2027 ve 30.04.2027 satırlarından SONRA eklenince kart «17.02, 30.04, 23.01, 26.01» gösterir,
 * 26.01'in öteki iki beyannamesini düşürürdü.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { useSekmeVerileri, type SekmeVeriGirdi } from './useSekmeVerileri';
import { koleksiyonAyarla, sifirla } from './useArkaPlanIsi.testDuzenegi';

vi.mock('../lib/dbClient', async () => (await import('./useArkaPlanIsi.testDuzenegi')).dbClientSahtesi);

const GIRDI: SekmeVeriGirdi = { user: { uid: 'u1' }, activeTab: 'dashboard', muhasebeTab: '', lojistikTab: '', purchasingSubTab: '', p625BudgetYear: 2026 };
const satir = (id: string, vergiTuru: string, sonTarih: string, durum = 'Yapılacak') => ({ id, veri: { vergiTuru, sonTarih, durum } });

describe('useSekmeVerileri · Pano vergi tarihleri: en yakın dört tarih, tarih sırasıyla', () => {
  beforeEach(() => {
    sifirla();
    // Yalnız `Date` sahte: zamanlayıcılar gerçek kalır (waitFor beklemesi çalışsın).
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2027, 0, 5, 12, 0, 0));
  });
  afterEach(() => { vi.useRealTimers(); });

  it('ekleme sırası karışık (2026 setinin 2027 tarihli iki satırı ÖNCE, Ocak 2027 satırları SONRA): kart en yakın dördü verir', async () => {
    koleksiyonAyarla('vergiTakvimi', [
      satir('g', 'Geçici Vergi', '2027-02-17'),
      satir('k', 'Kurumlar Vergisi', '2027-04-30'),
      satir('s', 'SGK Bildirimi', '2027-01-23'),
      satir('kdv', 'KDV Beyannamesi', '2027-01-26'),
      satir('m', 'Muhtasar ve Prim Hizmet Beyannamesi', '2027-01-26'),
      satir('d', 'Damga Vergisi', '2027-01-26'),
      satir('b', 'Ba-Bs Formu', '2027-01-31'),
    ]);
    const { result } = renderHook(() => useSekmeVerileri(GIRDI));
    await waitFor(() => expect(result.current.dashVergiDeadlines).toHaveLength(4));
    expect(result.current.dashVergiDeadlines.map(d => d.sonTarih)).toEqual(['2027-01-23', '2027-01-26', '2027-01-26', '2027-01-26']);
    expect(result.current.dashVergiDeadlines.map(d => d.id)).toEqual(['s', 'kdv', 'm', 'd']);
  });

  it('süzgeç sıralamadan ÖNCE: geçmiş ve tamamlanmış satırlar en yakın dörde girmez', async () => {
    koleksiyonAyarla('vergiTakvimi', [
      satir('uzak', 'Kurumlar Vergisi', '2027-04-30'),
      satir('gecmis', 'Ba-Bs Formu', '2026-12-31'),
      satir('tamam', 'SGK Bildirimi', '2027-01-23', 'Tamamlandı'),
      satir('yakin', 'KDV Beyannamesi', '2027-01-26'),
    ]);
    const { result } = renderHook(() => useSekmeVerileri(GIRDI));
    await waitFor(() => expect(result.current.dashVergiDeadlines).toHaveLength(2));
    expect(result.current.dashVergiDeadlines.map(d => d.id)).toEqual(['yakin', 'uzak']);
  });
});
