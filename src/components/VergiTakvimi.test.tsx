/**
 * VergiTakvimi.test.tsx: «Takvimi Oluştur» düğmesi koleksiyonda satır VARKEN de çalışır (onarım 08.12.2026).
 *
 * Hata: üretim yalnız `existing.size === 0` iken yazıyordu. Canlıda 65 satır (2026 seti) olduğu için düğme simgeyi bir an döndürüp
 * hiçbir şey yapmıyor, bildirim de vermiyordu; 2027 satırları kodda üretilemiyordu.
 *
 * KİLİTLENENLER:
 *   1. Düğme içinde bulunulan yıl + sonraki yıl için EKSİK satırları ekler; var olan satıra dokunmaz, ikinci basış mükerrer üretmez.
 *   2. Eşleşme anahtarı tür + son tarih: `donem` DEĞİL (dört Geçici Vergi satırı aynı dönemi taşır).
 *   3. Kaç satır eklendiği söylenir; eksik yoksa «Takvim güncel»; yazma hatası sessiz kalmaz.
 *   4. Satırlar yalnız DÜĞMEYE BASILINCA eklenir, ekran açılınca kendiliğinden değil.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import VergiTakvimi, { eksikVergiSatirlari, generateDeadlines } from './VergiTakvimi';
import { ToastProvider } from './Toast';
import { sifirla } from '../hooks/useArkaPlanIsi.testDuzenegi';

type Satir = { vergiTuru: string; sonTarih: string; donem: string; durum: string; sorumlu: string; tahminiTutar?: number };

const sahte = vi.hoisted(() => ({
  satirlar: [] as Record<string, unknown>[],
  okumaHatasi: false,
  addDoc: vi.fn(async (..._a: unknown[]) => ({ id: 'yeni' })),
}));
vi.mock('../lib/dbClient', async () => ({
  ...(await import('../hooks/useArkaPlanIsi.testDuzenegi')).dbClientSahtesi,
  getDocs: async () => {
    if (sahte.okumaHatasi) throw new Error('503');
    const docs = sahte.satirlar.map((v, i) => ({ id: `v${i}`, data: () => v }));
    return { docs, size: docs.length, empty: docs.length === 0 };
  },
  addDoc: sahte.addDoc,
  updateDoc: vi.fn(async () => {}),
  serverTimestamp: () => 'TS',
}));

const anahtar = (s: { vergiTuru: string; sonTarih: string }): string => `${s.vergiTuru}|${s.sonTarih}`;
const SET_2026: Satir[] = generateDeadlines(2026);
const SET_2027: Satir[] = generateDeadlines(2027);

describe('eksikVergiSatirlari: içinde bulunulan yıl + sonraki yıl için eksik satırlar', () => {
  it('bir yılın seti 65 satır (12 ay × 5 aylık + 4 Geçici Vergi + 1 Kurumlar): canlıdaki sayıyla aynı', () => {
    expect(SET_2026).toHaveLength(65);
    expect(SET_2027).toHaveLength(65);
  });

  it('boş koleksiyon: iki yılın 130 satırı, anahtarlar (tür + son tarih) birbirinden farklı', () => {
    const eksik = eksikVergiSatirlari([], 2026);
    expect(eksik).toHaveLength(130);
    expect(new Set(eksik.map(anahtar)).size).toBe(130);
  });

  it('2026 seti VAR (canlıdaki durum): yalnız 2027 setinin 65 satırı gelir, hiçbiri var olanla çakışmaz', () => {
    const eksik = eksikVergiSatirlari(SET_2026, 2026);
    expect(eksik).toHaveLength(65);
    const var2026 = new Set(SET_2026.map(anahtar));
    expect(eksik.filter(s => var2026.has(anahtar(s)))).toEqual([]);
    expect(eksik.map(anahtar).sort()).toEqual(SET_2027.map(anahtar).sort());
    expect(eksik.every(s => s.donem.startsWith('2027'))).toBe(true);
    expect(eksik.every(s => s.durum === 'Yapılacak')).toBe(true);
  });

  it('iki yıl da VAR: 0 satır (ikinci basış mükerrer üretmez)', () => {
    expect(eksikVergiSatirlari([...SET_2026, ...SET_2027], 2026)).toEqual([]);
  });

  it('yarıda kalmış üretim (ilk 10 satır yazılmış): kalan 120 satır gelir', () => {
    const eksik = eksikVergiSatirlari(SET_2026.slice(0, 10), 2026);
    expect(eksik).toHaveLength(120);
    const yazilmis = new Set(SET_2026.slice(0, 10).map(anahtar));
    expect(eksik.some(s => yazilmis.has(anahtar(s)))).toBe(false);
  });

  it('anahtar `donem` DEĞİL: 2027 Geçici Vergi satırlarından yalnız biri varsa öteki üçü (aynı dönem «2027 Q») yine eksik sayılır', () => {
    const gecici2027 = SET_2027.filter(s => s.vergiTuru === 'Geçici Vergi');
    expect(new Set(gecici2027.map(s => s.donem))).toEqual(new Set(['2027 Q']));
    const eksik = eksikVergiSatirlari([...SET_2026, gecici2027[0]], 2026);
    expect(eksik.filter(s => s.vergiTuru === 'Geçici Vergi').map(s => s.sonTarih).sort())
      .toEqual(gecici2027.slice(1).map(s => s.sonTarih).sort());
    expect(eksik).toHaveLength(64);
  });

  it('kullanıcının işlediği satır (Tamamlandı, tutar girilmiş) VAR sayılır: yeniden «Yapılacak» diye üretilmez', () => {
    const islenmis = SET_2026.map((s, i) => (i % 2 === 0 ? { ...s, durum: 'Tamamlandı', tahminiTutar: 1500 } : s));
    expect(eksikVergiSatirlari([...islenmis, ...SET_2027], 2026)).toEqual([]);
  });

  it('yıl dönünce (2027): 2027 seti varsa yalnız 2028 seti eksik; 2026 satırları yeniden üretilmez', () => {
    const eksik = eksikVergiSatirlari([...SET_2026, ...SET_2027], 2027);
    expect(eksik).toHaveLength(65);
    expect(eksik.every(s => s.donem.startsWith('2028'))).toBe(true);
  });
});

describe('VergiTakvimi · «Takvimi Oluştur» düğmesi', () => {
  beforeEach(() => {
    sifirla();
    sahte.satirlar = [];
    sahte.okumaHatasi = false;
    sahte.addDoc.mockReset();
    sahte.addDoc.mockImplementation(async () => ({ id: 'yeni' }));
    // Yalnız `Date` sahte: zamanlayıcılar gerçek kalır (findBy / waitFor beklemesi çalışsın).
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 11, 8, 12, 0, 0));
  });
  afterEach(() => { vi.useRealTimers(); });

  const ac = (dil: 'tr' | 'en' = 'tr'): HTMLElement => {
    render(<ToastProvider><VergiTakvimi currentLanguage={dil} isAuthenticated /></ToastProvider>);
    return screen.getByRole('button', { name: dil === 'tr' ? 'Takvimi Oluştur' : 'Generate Calendar' });
  };
  const yazilanlar = (): Satir[] => sahte.addDoc.mock.calls.map(c => c[1] as Satir);

  it('2026 seti VARKEN (canlı: 65 satır) basılınca 2027 setinin 65 satırı yazılır ve «65 kayıt eklendi» denir', async () => {
    sahte.satirlar = SET_2026;
    fireEvent.click(ac());
    const bildirim = await screen.findByText('65 kayıt eklendi');
    expect(bildirim.className).toContain('bg-emerald-600/95');
    expect(sahte.addDoc).toHaveBeenCalledTimes(65);
    const var2026 = new Set(SET_2026.map(anahtar));
    expect(yazilanlar().filter(s => var2026.has(anahtar(s)))).toEqual([]);
    expect(yazilanlar().map(anahtar)).toContain('KDV Beyannamesi|2027-01-26');
    expect(sahte.addDoc.mock.calls[0][1]).toMatchObject({ durum: 'Yapılacak', sorumlu: 'Mali Müşavir', createdAt: 'TS' });
  });

  it('iki yılın satırları da VARKEN basılınca hiçbir şey yazılmaz ve «Takvim güncel» denir (sessiz kalmaz)', async () => {
    sahte.satirlar = [...SET_2026, ...SET_2027];
    fireEvent.click(ac());
    const bildirim = await screen.findByText('Takvim güncel');
    expect(bildirim.className).toContain('bg-gray-800/95');
    expect(sahte.addDoc).not.toHaveBeenCalled();
  });

  it('koleksiyon BOŞKEN basılınca iki yılın 130 satırı yazılır', async () => {
    fireEvent.click(ac());
    expect(await screen.findByText('130 kayıt eklendi')).toBeInTheDocument();
    expect(sahte.addDoc).toHaveBeenCalledTimes(130);
  });

  it('ekran açılınca kendiliğinden YAZMAZ: satırlar yalnız düğmeye basılınca eklenir', async () => {
    sahte.satirlar = SET_2026;
    ac();
    await new Promise(r => setTimeout(r, 50));
    expect(sahte.addDoc).not.toHaveBeenCalled();
  });

  it('okuma hatası: «Takvim oluşturulamadı» (hata rengi), yazma denenmez, düğme yeniden etkin', async () => {
    sahte.okumaHatasi = true;
    const dugme = ac();
    fireEvent.click(dugme);
    const bildirim = await screen.findByText('Takvim oluşturulamadı');
    expect(bildirim.className).toContain('bg-red-600/95');
    expect(sahte.addDoc).not.toHaveBeenCalled();
    await waitFor(() => expect(dugme).not.toBeDisabled());
  });

  it('yazma yarıda kesilirse eklenen sayı söylenir («Takvim oluşturulamadı» denmez); ikinci basış kalanı tamamlar', async () => {
    sahte.satirlar = SET_2026;
    sahte.addDoc
      .mockImplementationOnce(async () => ({ id: 'a' }))
      .mockImplementationOnce(async () => ({ id: 'b' }))
      .mockImplementationOnce(async () => { throw new Error('ağ'); });
    const dugme = ac();
    fireEvent.click(dugme);
    const bildirim = await screen.findByText('2 kayıt eklendi, kalanı eklenemedi. Yeniden deneyin.');
    expect(bildirim.className).toContain('bg-red-600/95');
    expect(screen.queryByText('Takvim oluşturulamadı')).toBeNull();
    expect(sahte.addDoc).toHaveBeenCalledTimes(3);
    await waitFor(() => expect(dugme).not.toBeDisabled());

    // İkinci basış: ilk iki satır artık koleksiyonda; kalan 63 yazılır.
    sahte.satirlar = [...SET_2026, ...yazilanlar().slice(0, 2)];
    sahte.addDoc.mockClear();
    fireEvent.click(dugme);
    expect(await screen.findByText('63 kayıt eklendi')).toBeInTheDocument();
    expect(sahte.addDoc).toHaveBeenCalledTimes(63);
  });

  it('İngilizce arayüz: bildirim İngilizce', async () => {
    sahte.satirlar = [...SET_2026, ...SET_2027];
    fireEvent.click(ac('en'));
    expect(await screen.findByText('Calendar is up to date')).toBeInTheDocument();
  });
});
