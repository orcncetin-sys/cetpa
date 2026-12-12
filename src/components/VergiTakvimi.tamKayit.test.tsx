/**
 * VergiTakvimi.tamKayit.test.tsx — KARAKTERİZASYON: vergi takvimi satırlarındaki tutar hücresi (KDV önerisi / «+ tutar» / kayıtlı tutar)
 * TAM kayıtlarla bugünkü görünümü (şartname `.wf/SARTNAME-eksik-alan-cokmeleri.md` §5, kapsam tablosu #35). Ürün kodu değişmeden yeşil.
 * GERÇEK `VergiTakvimi` çizilir. Tarihler uzak gelecekte (2099) seçildi: «bugün»e göre rozet günü değişse de metin sınanmaz.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import VergiTakvimi from './VergiTakvimi';
import { ToastProvider } from './Toast';
import { koleksiyonAyarla, sifirla } from '../hooks/useArkaPlanIsi.testDuzenegi';

vi.mock('../lib/dbClient', async () => ({
  ...(await import('../hooks/useArkaPlanIsi.testDuzenegi')).dbClientSahtesi,
  getDocs: async () => ({ docs: [], size: 0, empty: true }),
  addDoc: vi.fn(async () => ({ id: 'yeni' })),
  updateDoc: vi.fn(async () => {}),
  serverTimestamp: () => 'TS',
}));

beforeEach(() => sifirla());

const SATIRLAR = [
  { vergiTuru: 'KDV Beyannamesi', sonTarih: '2099-02-26', donem: '2099/02', durum: 'Yapılacak', sorumlu: 'Mali Müşavir' },
  { vergiTuru: 'KDV Beyannamesi', sonTarih: '2099-03-26', donem: '2099/03', durum: 'Yapılacak', sorumlu: 'Mali Müşavir' },
  { vergiTuru: 'KDV Beyannamesi', sonTarih: '2099-04-26', donem: '2099/04', durum: 'Yapılacak', sorumlu: 'Mali Müşavir', tahminiTutar: 300 },
  { vergiTuru: 'Damga Vergisi', sonTarih: '2099-02-26', donem: '2099/02', durum: 'Yapılacak', sorumlu: 'Mali Müşavir' },
  { vergiTuru: 'Geçici Vergi', sonTarih: '2099-05-17', donem: '2099 Q', durum: 'Yapılacak', sorumlu: 'Mali Müşavir', tahminiTutar: 500 },
];
// 2099-01 ayında 1000 ₺ + %20 KDV'li bir satış: KDV öneri = 200 (şubat sonu beyan dönemi 2099/01)
const SIPARISLER = [{ totalPrice: 1000, kdvOran: 20, status: 'Delivered', createdAt: new Date(2099, 0, 15, 12).toISOString() }];

async function ciz(isAuthenticated = true) {
  koleksiyonAyarla('vergiTakvimi', SATIRLAR.map((veri, i) => ({ id: `v${i + 1}`, veri })));
  render(<ToastProvider><VergiTakvimi currentLanguage="tr" isAuthenticated={isAuthenticated} orders={SIPARISLER} /></ToastProvider>);
  fireEvent.click(await screen.findByRole('button', { name: 'Tümü' }));
  await screen.findAllByText('KDV Beyannamesi');
}
/** Her satırın (tür, tutar hücresi metni): tutar düğmesi satırın ortasındaki düğmedir. */
const tutarlar = () => Array.from(document.querySelectorAll('div.rounded-xl.border-l-4')).map(satir => ({
  tur: satir.querySelector('p.font-semibold')?.textContent,
  donem: satir.querySelector('p.text-xs')?.textContent?.split('•')[0].replace(/\s+/g, ' ').trim(),
  tutar: satir.querySelector('button[title]')?.textContent?.replace(/\s+/g, ' ').trim() ?? '',
}));

describe('Vergi takvimi tutar hücresi (#35) — bugünkü davranış', () => {
  it('KDV satırı: tutar yoksa önceki ayın satış KDV önerisi, öneri de yoksa «+ tutar»; kayıtlı tutar önerinin önüne geçer; KDV dışı türde öneri yok', async () => {
    await ciz();
    const satirlar = tutarlar();
    expect(satirlar).toHaveLength(5);
    const kdvSubat = satirlar.find(s => s.tur === 'KDV Beyannamesi' && s.donem?.includes('2099/01'));
    expect(kdvSubat?.tutar).toMatch(/^≈.*200.*öner$/);
    expect(satirlar.find(s => s.tur === 'KDV Beyannamesi' && s.donem?.includes('2099/02'))?.tutar).toBe('+ tutar');
    expect(satirlar.find(s => s.tur === 'KDV Beyannamesi' && s.donem?.includes('2099/03'))?.tutar).toMatch(/300/);
    expect(satirlar.find(s => s.tur === 'Damga Vergisi')?.tutar).toBe('+ tutar');   // beyan dönemi 2099/01 ama KDV önerisi yalnız KDV türüne
    expect(satirlar.find(s => s.tur === 'Geçici Vergi')?.tutar).toMatch(/500/);
  });
  it('oturumsuz görünüm: tutarı olmayan satırda «+ tutar» çizilmez, KDV önerisi yine görünür', async () => {
    await ciz(false);
    const satirlar = tutarlar();
    expect(satirlar.find(s => s.tur === 'Damga Vergisi')?.tutar).toBe('');
    expect(satirlar.find(s => s.tur === 'KDV Beyannamesi' && s.donem?.includes('2099/01'))?.tutar).toMatch(/^≈.*200.*öner$/);
  });
});
