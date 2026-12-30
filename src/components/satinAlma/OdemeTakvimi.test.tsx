/**
 * OdemeTakvimi.test.tsx — Ödeme Takvimi ekranı (şartname «Ödeme Takvimi» § 3 «Ekran», 30.12.2026). GERÇEK `SatinAlmaPage`
 * çizilir: bileşen, kanca ve sayfa bağı birlikte sınanır (düzenek: `SatinAlmaPage.sayilar.test.tsx`). Veri uydurmadır.
 */
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, act, fireEvent } from '@testing-library/react';
import SatinAlmaPage from '../../pages/SatinAlmaPage';
import { sifirla, koleksiyonAyarla, hazirlikAyarla } from '../../hooks/useArkaPlanIsi.testDuzenegi';
import { useAppStore } from '../../store/appStore';
import type { UserRole } from '../../types';
import type { AlisSiparisiSatiri } from '../../utils/satinAlma/alisSiparisiSatiri';

const durum = vi.hoisted((): { dinlenen: string[]; hatali: string | null } => ({ dinlenen: [], hatali: null }));
vi.mock('../../lib/dbClient', async () => {
  const { dbClientSahtesi } = await import('../../hooks/useArkaPlanIsi.testDuzenegi');
  return {
    ...dbClientSahtesi,
    onSnapshot: (...a: Parameters<typeof dbClientSahtesi.onSnapshot>) => {
      const ad = a[0].path ?? a[0].coll ?? '?';
      durum.dinlenen.push(ad);
      // Hata veren dinleyici: veri çağrısı YOK, yalnız (verildiyse) hata geri çağrısı.
      if (ad === durum.hatali) { (a as unknown[]).slice(2).forEach(h => (h as (e: Error) => void)?.(new Error('izin'))); return () => {}; }
      return dbClientSahtesi.onSnapshot(...a);
    },
    addDoc: vi.fn(), updateDoc: vi.fn(), deleteDoc: vi.fn(), serverTimestamp: () => 's',
  };
});
vi.mock('../../services/authFetch', () => ({
  authFetch: async () => ({ ok: true, json: async () => ({ success: true, kalemler: [] }) }),
}));
vi.mock('../PurchasingModule', () => ({ default: () => null }));
vi.mock('../SatinAlmaAjaniPanel', () => ({ default: () => null }));

/** «Bugün» 15.06.2026: vade = fatura tarihi + 30 gün. */
beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 5, 15, 12, 0, 0));
  sifirla();
  durum.dinlenen = [];
  durum.hatali = null;
  useAppStore.setState({ userRole: 'Admin' as UserRole });
  Element.prototype.scrollTo = () => {};
});
afterEach(() => { vi.useRealTimers(); });

type Belge = Record<string, unknown>;
let sira = 0;
const hareket = (id: string, kod: string, tutar: number, tarih: string, ek: Belge = {}) => {
  sira++;
  return { id, veri: { cha_kod: kod, cha_tarihi: `${tarih}T00:00:00`, cha_meblag: tutar, cha_evrakno_seri: 'A', cha_evrakno_sira: sira, cha_evrak_tip: 0, cha_cinsi: 6, cha_tip: 1, ...ek } };
};
const odeme = (id: string, kod: string, tutar: number) => hareket(id, kod, tutar, '2026-06-01', { cha_evrak_tip: 35, cha_cinsi: 0, cha_tip: 0 });
const baslik = (id: string, kod: string, ek: Belge = {}) => ({
  id, veri: { cha_kod: kod, cha_tarihi: '2026-05-01T00:00:00', cha_meblag: 100, cha_tip: 1, cha_evrak_tip: 0, cha_cinsi: 6, cha_evrakno_seri: 'A', cha_evrakno_sira: 1, ...ek },
});
const siparis = (id: string, supplier: string, totalAmount: number, ek: Partial<AlisSiparisiSatiri> = {}): AlisSiparisiSatiri =>
  ({ id, orderNumber: id, supplier, totalAmount, status: 'Sipariş Edildi', createdAt: '2026-06-01', onay: { talepId: 't', durum: 'approved' }, ...ek });

/** Gecikme: 45, 1, 0, −30, −31 gün; ayrıca Ağustos vadeli bir kalem. */
function ornekHareketler() {
  koleksiyonAyarla('mikroCariHareketler', [
    hareket('g31', 'C-31', 16, '2026-06-16'),
    hareket('g0', 'C-0', 4, '2026-05-16'),
    hareket('g45', 'C-45', 1, '2026-04-01', { cha_belge_no: 'TD-45' }),
    hareket('g30', 'C-30', 8, '2026-06-15'),
    hareket('g1', 'C-1', 2, '2026-05-15'),
    hareket('agu', 'C-AGU', 32, '2026-07-10'),
  ]);
}
const leads = () => koleksiyonAyarla('leads', [{ id: 'l1', veri: { mikroCariKod: 'C-45', company: 'Örnek Tedarik A' } }]);

const bosalt = async () => { await act(async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); }); };
async function ciz(apPurchaseOrders: AlisSiparisiSatiri[] = [], ek: Record<string, unknown> = {}) {
  const temel: Record<string, unknown> = {
    currentLanguage: 'tr', canAccess: () => true, hasFullAccess: () => true, user: { uid: 'u1' }, userRole: 'Admin',
    orders: [], inventory: [], suppliers: [], companyId: 'ornek-sirket', exchangeRates: null, fmtKpi: (v: number) => `KPI:${v}`,
    kpiCurrency: 'TRY', purchasingSubTab: 'odeme-takvimi', quickPOProduct: null, p551SelSupplier: '', p567Ratings: {},
    p608SelProduct: '', p608Quotes: [], p608ShowForm: false, p608Draft: {}, p612Budgets: [], p627Risks: [],
    apPurchaseOrders, ...ek,
  };
  const eleman = (fazla: Record<string, unknown>) => {
    const hepsi = { ...temel, ...fazla };
    const ozellikler = new Proxy(hepsi, { get: (t, k) => (k in t ? t[k as string] : () => {}) }) as unknown as React.ComponentProps<typeof SatinAlmaPage>;
    return <React.Suspense fallback={null}><SatinAlmaPage {...ozellikler} /></React.Suspense>;
  };
  const sonuc = render(eleman({}));
  await bosalt();
  return { ...sonuc, yenile: async () => { sonuc.rerender(eleman({})); await bosalt(); } };
}

const metin = (el: Element | null | undefined) => (el?.textContent ?? '').replace(/\s+/g, ' ');
const kart = (ad: string) => metin(document.querySelector(`[data-borc-karti="${ad}"]`));
const kartlar = () => document.querySelectorAll('[data-borc-karti]').length;
const gruplar = () => Array.from(document.querySelectorAll('[data-borc-grubu]')).map(g => ({
  baslik: g.querySelector('h3')?.textContent,
  satirlar: Array.from(g.querySelectorAll('[data-borc-satiri]')).map(s => s.getAttribute('data-borc-satiri')),
}));
const satir = (id: string) => document.querySelector(`[data-borc-satiri="${id}"]`) as HTMLElement;
const BOS = 'Bekleyen ödeme yok.';
const FATURA_YOK = 'Listelenecek fatura yok';
const YETKI_YOK = 'Mikro borçlarını görme yetkiniz yok.';
const YUKLENEMEDI = 'Mikro borçları yüklenemedi; sayfayı yenileyin.';
const VADE_NOTU = 'Vade, fatura tarihinden 30 gün sonrası sayılır; Mikro\'daki vade bilgisi henüz okunmuyor.';

describe('liste, gruplar, kartlar (OT3)', () => {
  it('«Vadesi geçmiş» en çok geciken üstte, sonra vade ayları; kart sınırları gecikme 0 ve 1, −30 ve −31', async () => {
    ornekHareketler();
    await ciz();
    expect(gruplar()).toEqual([
      { baslik: 'Vadesi geçmiş', satirlar: ['g45', 'g1'] },
      { baslik: 'Haziran 2026', satirlar: ['g0'] },
      { baslik: 'Temmuz 2026', satirlar: ['g30', 'g31'] },
      { baslik: 'Ağustos 2026', satirlar: ['agu'] },
    ]);
    expect(kart('gecmis')).toBe('Vadesi geçmişKPI:3');
    expect(kart('yakin')).toBe('Önümüzdeki 30 günKPI:12');
    expect(kart('toplam')).toBe('ToplamKPI:63');
    expect(metin(satir('g1'))).toContain('1 gün gecikti');
    expect(metin(satir('g0'))).toContain('Vadesi bugün');
    expect(metin(satir('g30'))).toContain('30 gün kaldı');
    expect(screen.getByText(VADE_NOTU)).toBeTruthy();
  });

  it('satır: ad (yoksa cari kodu), belge no (tedarikçi no, yoksa seri-sıra, yoksa «—»), tür, tarihler, kısmi ödemede ilk tutar', async () => {
    leads();
    koleksiyonAyarla('mikroCariHareketler', [
      hareket('a', 'C-45', 100, '2026-05-01', { cha_belge_no: 'TD-1' }),
      odeme('o', 'C-45', 40),
      hareket('g', 'C-X', 7, '2026-05-02', { cha_cinsi: 8, cha_evrakno_seri: 'GDR', cha_evrakno_sira: 9 }),
      hareket('b', 'C-Y', 9, '2026-05-03', { cha_evrakno_seri: '', cha_evrakno_sira: null }),
    ]);
    await ciz();
    expect(metin(satir('a'))).toContain('Örnek Tedarik A');
    expect(metin(satir('a'))).toContain('TD-1 · Alış faturası');
    expect(metin(satir('a'))).toContain('Fatura: 01.05.2026 · Vade: 31.05.2026');
    expect(metin(satir('a'))).toContain('KPI:6015 gün geciktiİlk tutar: KPI:100');
    expect(metin(satir('g'))).toContain('C-XGDR-9 · Gider faturası');
    expect(metin(satir('g'))).not.toContain('İlk tutar');
    expect(metin(satir('b'))).toContain('— · Alış faturası');
    // Toplam AÇIK tutarlardan: 60 + 7 + 9 (kısmen ödenen faturanın ödenmiş 40'ı girmez).
    expect(kart('toplam')).toBe('ToplamKPI:76');
  });

  it('arama tedarikçi adı ve belge no üstünde; kartlar değişmez', async () => {
    leads();
    ornekHareketler();
    await ciz();
    const kutu = screen.getByRole('searchbox');
    const gorunen = () => gruplar().flatMap(g => g.satirlar);
    fireEvent.change(kutu, { target: { value: 'örnek tedarik' } });
    expect(gorunen()).toEqual(['g45']);
    fireEvent.change(kutu, { target: { value: 'td-45' } });
    expect(gorunen()).toEqual(['g45']);
    expect(kart('toplam')).toBe('ToplamKPI:63');
    fireEvent.change(kutu, { target: { value: 'yokböyle' } });
    expect(gorunen()).toEqual([]);
    expect(screen.getByText('Aramayla eşleşen fatura yok.')).toBeTruthy();
  });

  it('iade işaretli alış evrakı (bilgi fatura başlığından) listede yok', async () => {
    koleksiyonAyarla('mikroCariHareketler', [hareket('asil', 'C-1', 100, '2026-05-01'), hareket('iade', 'C-1', 40, '2026-05-02')]);
    koleksiyonAyarla('mikroFaturalar', [baslik('iade', 'C-1', { cha_normal_Iade: 1 })]);
    await ciz();
    expect(gruplar().flatMap(g => g.satirlar)).toEqual(['asil']);
    expect(kart('toplam')).toBe('ToplamKPI:100');
  });
});

describe('Fatura Detayı (OT3)', () => {
  const kur = () => {
    koleksiyonAyarla('mikroCariHareketler', [
      hareket('alis', 'C-1', 100, '2026-05-01', { cha_evrakno_sira: 5 }),
      hareket('gider', 'C-1', 30, '2026-05-02', { cha_cinsi: 8, cha_evrakno_sira: 5 }),
    ]);
    koleksiyonAyarla('mikroFaturalar', [baslik('alis', 'C-1', { cha_evrakno_sira: 5 })]);
  };

  it('aynı belge kimlikli satırdan açılır', async () => {
    kur();
    await ciz();
    expect(satir('alis').tagName).toBe('BUTTON');
    fireEvent.click(satir('alis'));
    await bosalt();
    expect(screen.getByText('Fatura Detayı')).toBeTruthy();
  });

  it('aynı numaralı alışı olan gider satırı o faturayı AÇMAZ', async () => {
    kur();
    await ciz();
    expect(satir('gider').tagName).toBe('DIV');
    fireEvent.click(satir('gider'));
    await bosalt();
    expect(screen.queryByText('Fatura Detayı')).toBeNull();
  });
});

describe('sipariş bölümü (OT4)', () => {
  it('faturası gelmemiş sipariş ayrı bölümde, tahmini tarih oluşturma + 30 gün; toplam kartlarına girmez', async () => {
    ornekHareketler();
    const { container } = await ciz([
      siparis('s1', 'Örnek Sipariş', 500, { expectedDate: '2026-12-31' }),
      siparis('s2', 'Tarihsiz Sipariş', 900, { createdAt: undefined }),
      siparis('s3', 'Taslak Sipariş', 700, { status: 'Taslak' }),
    ]);
    const bolum = metin(container.querySelector('[data-siparis-bolumu]'));
    expect(bolum).toContain('Sipariş (faturası gelmedi)');
    expect(bolum).toContain('Örnek SiparişTahmini: 01.07.2026Sipariş EdildiKPI:500');
    expect(bolum).toContain('1 siparişin tarihi çözülemedi; listede yok.');
    expect(bolum).not.toMatch(/Tarihsiz Sipariş|Taslak Sipariş/);
    expect(kart('toplam')).toBe('ToplamKPI:63');
  });

  it('açık sipariş yoksa bölüm yok', async () => {
    ornekHareketler();
    const { container } = await ciz();
    expect(container.querySelector('[data-siparis-bolumu]')).toBeNull();
  });
});

describe('yetki (OT5)', () => {
  it.each(['Purchasing', 'Logistics'])('%s: dinleyici açılmaz, tutar yok, sipariş bölümü basılı', async rol => {
    ornekHareketler();
    useAppStore.setState({ userRole: rol as UserRole });
    const { container } = await ciz([siparis('s1', 'Örnek Sipariş', 500)], { userRole: rol });
    expect(screen.getByText(YETKI_YOK)).toBeTruthy();
    expect(durum.dinlenen).not.toContain('mikroCariHareketler');
    expect(kartlar()).toBe(0);
    expect(gruplar()).toEqual([]);
    expect(metin(container)).toContain('KPI:500');
    expect(metin(container)).not.toContain(VADE_NOTU);
    expect(screen.queryByText(BOS)).toBeNull();
    await act(async () => { vi.advanceTimersByTime(61_000); });
    expect(screen.queryByText(YUKLENEMEDI)).toBeNull();
  });

  it.each(['Admin', 'Manager', 'Accounting'])('%s: liste basılır', async rol => {
    ornekHareketler();
    await ciz([], { userRole: rol });
    expect(durum.dinlenen).toContain('mikroCariHareketler');
    expect(kartlar()).toBe(3);
  });
});

describe('yükleniyor, zaman aşımı, boş (OT5)', () => {
  it.each(['mikroCariHareketler', 'mikroFaturalar'])('%s hazır değil: «Yükleniyor…», 0 tutar ve not yok; 60 sn sonra «yüklenemedi»', async ad => {
    ornekHareketler();
    hazirlikAyarla(ad, false);
    const { container } = await ciz([siparis('s1', 'Örnek Sipariş', 500)]);
    expect(screen.getByText('Yükleniyor…')).toBeTruthy();
    expect(kartlar()).toBe(0);
    expect(screen.queryByText(BOS)).toBeNull();
    expect(screen.queryByText(VADE_NOTU)).toBeNull();
    expect(metin(container.querySelector('[data-siparis-bolumu]'))).toContain('KPI:500');
    await act(async () => { vi.advanceTimersByTime(59_000); });
    expect(screen.queryByText(YUKLENEMEDI)).toBeNull();
    await act(async () => { vi.advanceTimersByTime(1_000); });
    expect(screen.getByText(YUKLENEMEDI)).toBeTruthy();
    expect(screen.queryByText(BOS)).toBeNull();
    expect(kartlar()).toBe(0);
  });

  it.each(['mikroCariHareketler', 'mikroFaturalar'])('%s hazır değil ve liste boş: «Bekleyen ödeme yok» yazılmaz', async ad => {
    hazirlikAyarla(ad, false);
    await ciz();
    expect(screen.getByText('Yükleniyor…')).toBeTruthy();
    expect(screen.queryByText(BOS)).toBeNull();
    expect(screen.queryByText(FATURA_YOK)).toBeNull();
  });

  it('yüklenmeden ekrandan çıkılırsa bekleme sayacı durur', async () => {
    hazirlikAyarla('mikroCariHareketler', false);
    const once = vi.getTimerCount();
    const { unmount } = await ciz();
    expect(vi.getTimerCount()).toBe(once + 1);
    unmount();
    expect(vi.getTimerCount()).toBe(once);
  });

  it('cari hareket dinleyicisi hata verirse «yüklendi» sayılmaz: 60 sn sonra «yüklenemedi»', async () => {
    durum.hatali = 'mikroCariHareketler';
    await ciz();
    expect(screen.queryByText(BOS)).toBeNull();
    await act(async () => { vi.advanceTimersByTime(60_000); });
    expect(screen.getByText(YUKLENEMEDI)).toBeTruthy();
    expect(screen.queryByText(BOS)).toBeNull();
  });

  it('süre dolduktan sonra başlıklar gelirse liste basılır', async () => {
    ornekHareketler();
    hazirlikAyarla('mikroFaturalar', false);
    const { yenile } = await ciz();
    await act(async () => { vi.advanceTimersByTime(60_000); });
    hazirlikAyarla('mikroFaturalar', true);
    await yenile();
    expect(screen.queryByText(YUKLENEMEDI)).toBeNull();
    expect(kartlar()).toBe(3);
  });

  it('her şey yüklü ve boş: «Bekleyen ödeme yok.»', async () => {
    await ciz([siparis('s1', 'Taslak Sipariş', 1, { status: 'Taslak' })]);
    expect(screen.getByText(BOS)).toBeTruthy();
    expect(kartlar()).toBe(0);
  });

  it('siparişler henüz yüklenmediyse «Bekleyen ödeme yok» yazılmaz', async () => {
    hazirlikAyarla('purchaseOrders', false);
    await ciz();
    expect(screen.queryByText(BOS)).toBeNull();
    expect(screen.getByText(FATURA_YOK)).toBeTruthy();
  });

  it('yalnız tarihsiz açık sipariş varken «Bekleyen ödeme yok» yazılmaz', async () => {
    const { container } = await ciz([siparis('s1', 'Tarihsiz Sipariş', 1, { createdAt: undefined })]);
    expect(screen.queryByText(BOS)).toBeNull();
    expect(screen.getByText(FATURA_YOK)).toBeTruthy();
    expect(metin(container)).toContain('1 siparişin tarihi çözülemedi');
  });
});

describe('notlar', () => {
  const disaridaNotu = 'Tedarikçi carilerinde fatura dışı 1 alacak kaydı (KPI:50) listede yok; borç olabilir, Cari Ekstre\'den bakın.';
  const hesaplanamayanNotu = '1 cari hesaplanamadı; borçları listede ve toplamlarda yok.';

  it('liste boş ama not dolu: «Listelenecek fatura yok» + notlar, kart ve «Bekleyen ödeme yok» yok', async () => {
    // Ödeme eskiden yeniye kapatır: 100'lük ödeme faturayı kapatır, açılış fişinin 50'si açık kalır.
    koleksiyonAyarla('mikroCariHareketler', [
      hareket('f', 'C-1', 100, '2026-01-01'), hareket('ac', 'C-1', 50, '2026-02-01', { cha_evrak_tip: 29, cha_cinsi: 0 }), odeme('o', 'C-1', 100),
      hareket('bozuk', 'C-2', 1, '2026-05-01', { cha_meblag: null }),
    ]);
    await ciz();
    expect(screen.getByText(FATURA_YOK)).toBeTruthy();
    expect(screen.getByText(disaridaNotu)).toBeTruthy();
    expect(screen.getByText(hesaplanamayanNotu)).toBeTruthy();
    expect(screen.queryByText(BOS)).toBeNull();
    expect(kartlar()).toBe(0);
  });
});

describe('İngilizce', () => {
  it('başlık, vade notu, kartlar, satır ve sipariş bölümü', async () => {
    ornekHareketler();
    const { container } = await ciz([siparis('s1', 'Örnek Sipariş', 500)], { currentLanguage: 'en' });
    expect(screen.getByRole('heading', { name: 'Vendor Payment Schedule' })).toBeTruthy();
    expect(screen.getByText('The due date is taken as 30 days after the invoice date; the due date in Mikro is not read yet.')).toBeTruthy();
    expect(kart('gecmis')).toBe('OverdueKPI:3');
    expect(kart('yakin')).toBe('Next 30 daysKPI:12');
    expect(kart('toplam')).toBe('TotalKPI:63');
    expect(gruplar().map(g => g.baslik)).toEqual(['Overdue', 'June 2026', 'July 2026', 'August 2026']);
    expect(metin(satir('g1'))).toContain('Purchase invoice');
    expect(metin(satir('g1'))).toContain('1 days overdue');
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search supplier name or document no' }), { target: { value: 'zzz' } });
    expect(screen.getByText('No invoices match the search.')).toBeTruthy();
    expect(metin(container.querySelector('[data-siparis-bolumu]'))).toContain('Orders (not invoiced yet)');
  });

  it('boş ve yetkisiz metinler', async () => {
    await ciz([], { currentLanguage: 'en' });
    expect(screen.getByText('No pending payments.')).toBeTruthy();
    await ciz([], { currentLanguage: 'en', userRole: 'Purchasing' });
    expect(screen.getByText('You are not allowed to see Mikro payables.')).toBeTruthy();
  });
});
