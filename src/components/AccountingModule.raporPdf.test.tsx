/**
 * AccountingModule.raporPdf.test.tsx — KDV beyannamesi özeti CETPA rapor biçiminde (şartname «CETPA rapor kabuğu» § 2).
 * GERÇEK `AccountingModule` çizilir (düzenek: `AccountingModule.eksikAlan.test.tsx`), «Beyanname PDF» düğmesine basılır; gerçek
 * jsPDF'e basılan metin ölçülür. Belge dili arayüz EN olsa da Türkçedir. Veri uydurmadır.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, render, screen, fireEvent, waitFor } from '@testing-library/react';
import AccountingModule from './AccountingModule';
import { koleksiyonAyarla, sifirla } from '../hooks/useArkaPlanIsi.testDuzenegi';
import { kayit, basilanMetin, raporPdfKaydiKur, ornekLogoTaklidi } from '../test/raporPdfKaydi';

vi.mock('../lib/dbClient', async () => ({
  ...(await import('../hooks/useArkaPlanIsi.testDuzenegi')).dbClientSahtesi,
  addDoc: vi.fn(() => Promise.resolve({ id: 'yeni' })),
  updateDoc: vi.fn(() => Promise.resolve()),
  deleteDoc: vi.fn(() => Promise.resolve()),
  getDocs: vi.fn(() => Promise.resolve({ docs: [] })),
  serverTimestamp: vi.fn(() => 'şimdi'),
}));
vi.mock('../services/authFetch', () => ({ authFetch: vi.fn(() => Promise.resolve(new Response('{}', { status: 200 }))) }));

raporPdfKaydiKur();
beforeEach(() => sifirla());
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const simdi = new Date();
const [AY, YIL] = [simdi.getMonth() + 1, simdi.getFullYear()];
const TARIH = `${YIL}-${String(AY).padStart(2, '0')}-10`;
const fis = (id: string, veri: Record<string, unknown>) => ({ id, veri: { date: TARIH, aciklama: id, borc: 0, alacak: 0, ...veri } });
const GELIR = fis('gelir', { debitHesap: '120 - Alıcılar', alacakHesap: '600 - Satışlar', alacak: 10000, borc: 10000, kdvOran: 20 });
const HESAPLANAN = fis('hesaplanan', { alacakHesap: '391 - Hesaplanan KDV', alacak: 2000 });
const INDIRILECEK = fis('indirilecek', { debitHesap: '191 - İndirilecek KDV', borc: 750.5 });

async function indir(fisler: ReturnType<typeof fis>[], dil: 'tr' | 'en', ornek = '') {
  koleksiyonAyarla('journalEntries', fisler);
  render(<AccountingModule orders={[]} currentLanguage={dil} isAuthenticated userRole="Admin" initialTab="kdv" />);
  await act(async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); });
  const dugme = await screen.findByRole('button', { name: dil === 'tr' ? /Beyanname PDF/ : /Declaration PDF|Return PDF|PDF/ });
  ornekLogoTaklidi();
  kayit.ornek = ornek;
  fireEvent.click(dugme);
  await waitFor(() => expect(kayit.ad).not.toBe(''), { timeout: 15_000 });
}
const metinler = () => kayit.yazilar.map(y => y.metin);

describe('KDV özeti PDF — CETPA rapor biçimi', () => {
  it('üst bilgi, iki bölüm, «TL», tek alt bilgi, eski dosya adı', async () => {
    await indir([GELIR, HESAPLANAN, INDIRILECEK], 'tr', 'kdv-ozeti.pdf');
    const metin = basilanMetin();
    for (const beklenen of ['KDV Beyannamesi Özeti', 'KDV beyannamesi özeti', `Dönem: ${AY}/${YIL}. Resmî beyanname değildir. Kaynak: CETPA uygulaması yevmiye kayıtları ve Mikro faturaları.`,
      'Özet', 'Oranlara göre', 'Hesaplanan KDV', '2.000,00 TL', '750,50 TL', '1.249,50 TL', '%20', '10.000,00 TL',
      'ÇETPA · KDV Beyannamesi Özeti · Şirket içi, gizli', 'Sayfa 1 / 1']) expect(metin).toContain(beklenen);
    expect(metin).not.toMatch(/₺|cetpa\.com\.tr|tutarsız/);
    expect(kayit.ad).toBe(`KDV_Beyanname_${AY}_${YIL}.pdf`);
  });

  it('tutarsız kayıt: «Not» tablo satırı yok; not kutusu 1. bölümün altında, 2. bölümün üstünde', async () => {
    await indir([GELIR, HESAPLANAN, fis('okunamaz', { debitHesap: '191 - İndirilecek KDV', borc: 'bilinmez' })], 'tr');
    const sira = metinler();
    const not = sira.indexOf('1 kayıt tutarsız: net hesaplanamadı.');
    expect(not).toBeGreaterThan(sira.indexOf('Ödenecek/İade KDV'));
    expect(not).toBeLessThan(sira.indexOf('Oranlara göre'));
    expect(sira).not.toContain('Not');
  });

  it('boş dönem: «—» satırı kalır', async () => {
    await indir([], 'tr');
    expect(metinler().filter(m => m === '—').length).toBeGreaterThanOrEqual(3);
  });

  it('arayüz İngilizce olsa da belge bütünüyle Türkçe', async () => {
    await indir([GELIR, HESAPLANAN, fis('oransiz', { debitHesap: '120 - Alıcılar', alacakHesap: '600 - Satışlar', alacak: 50, borc: 50 })], 'en');
    const metin = basilanMetin();
    for (const beklenen of ['KDV Beyannamesi Özeti', 'Şirket içi, gizli', 'Sayfa 1 / 1', 'Bilinmiyor']) expect(metin).toContain(beklenen);
    expect(metin).not.toMatch(/Internal|Page \d|VAT|Summary|Unknown/);
  });
});
