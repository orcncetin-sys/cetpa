// @vitest-environment jsdom
/**
 * TahsilatMakbuzlari.test.tsx — «Makbuzlar» görünümü (şartname «Tahsilat makbuzu» MK13, § 6 «Ekran»). GERÇEK
 * `TahsilatModule` çizilir; sahte olan yalnız sunucu (`authFetch`), koleksiyon akışı ve PDF'in dosyaya yazımı.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import TahsilatModule from '../TahsilatModule';
import { useAppStore } from '../../store/appStore';
import { UserRole } from '../../types';
import { tahsilatMakbuzuPdfIndir, bosMakbuzPdfIndir } from '../../utils/tahsilatMakbuzuPdf';
import { exportCSV } from '../accounting/shared';

const akis = vi.hoisted(() => ({
  hazir: true,
  belgeler: [] as Record<string, unknown>[],
  abonelikler: [] as string[],
  dinleyiciler: new Set<() => void>(),
}));
const authFetch = vi.hoisted(() => vi.fn());
vi.mock('../../services/authFetch', () => ({ authFetch }));
vi.mock('../../lib/dbClient', async (asil) => {
  const sahte = (await import('../../hooks/useArkaPlanIsi.testDuzenegi')).dbClientSahtesi;
  return {
    ...sahte,
    methodTunnel: (await asil<typeof import('../../lib/dbClient')>()).methodTunnel,
    addDoc: vi.fn(), updateDoc: vi.fn(), deleteDoc: vi.fn(), serverTimestamp: vi.fn(),
    isCollectionReady: (ad: string) => ad !== 'tahsilatMakbuzlari' || akis.hazir,
    onSnapshot: (hedef: { coll?: string; path?: string }, next: (s: unknown) => void) => {
      const ad = hedef.path ?? hedef.coll ?? '';
      akis.abonelikler.push(ad);
      const ver = () => {
        const docs = (ad === 'tahsilatMakbuzlari' ? akis.belgeler : []).map(b => ({ id: String(b.id), data: () => b }));
        next({ docs, size: docs.length, empty: !docs.length, forEach: (f: (d: unknown) => void) => docs.forEach(f) });
      };
      akis.dinleyiciler.add(ver);
      void Promise.resolve().then(ver);
      return () => { akis.dinleyiciler.delete(ver); };
    },
  };
});
vi.mock('../../utils/tahsilatMakbuzuPdf', async (asil) => {
  const a = await asil<typeof import('../../utils/tahsilatMakbuzuPdf')>();
  return {
    ...a,
    // 200 sınırı GERÇEK işlevde (dosya üretmeden fırlatır).
    tahsilatMakbuzuPdfIndir: vi.fn((liste: Parameters<typeof a.tahsilatMakbuzuPdfIndir>[0], basim: Parameters<typeof a.tahsilatMakbuzuPdfIndir>[1]) =>
      (liste.length > a.EN_COK_MAKBUZ ? a.tahsilatMakbuzuPdfIndir(liste, basim) : Promise.resolve())),
    bosMakbuzPdfIndir: vi.fn(() => Promise.resolve()),
  };
});
vi.mock('../accounting/shared', () => ({ exportCSV: vi.fn() }));

const BASIM = {
  success: true,
  firma: { unvan: 'Örnek Yapı A.Ş.', adres: 'Deneme Sokak 1', telefon: '', eposta: 'a@ornek.test', web: '', vergiDairesi: 'Örnek', vergiNo: '1111111111' },
  ek: { kase: null, sicilNo: null, slogan: null, kisaAd: null },
};
const ONIZLEME = {
  success: true, yeni: 2, olasiYineleme: 1, adet: 3, toplamKurus: 123450, ozet: 'ozet-1',
  tasinacak: [{ no: 'TM-000001', neden: 'kaynakSilindi' }], iptalEdilecek: [{ no: 'TM-000002', neden: 'duzeltmeVirmani' }],
  ilkTarih: '2026-01-02', sonTarih: '2026-03-04', yontem: { havale: 1, kart: 0, cek: 1, yontemsiz: 1 },
  disarida: [{ neden: 'duzeltildi', cariAd: 'Dışarıda Ltd', tarih: '2026-02-01', tutar: 10, evrakTipi: 34, cinsi: 0, virmanCariAd: 'Borçlu Ltd' }],
};
const makbuz = (sira: number, ek: Record<string, unknown> = {}) => ({
  id: `tm-${sira}`, companyId: 'k1', seri: 'TM', sira, no: `TM-${String(sira).padStart(6, '0')}`, tarih: '2026-03-10', tutar: 100,
  cariKod: 'C1', cariAd: 'Şahin İnşaat', vergiNo: '2222222222', yontem: 'havale', banka: '', odenenFirma: '', durum: 'gecerli',
  kaynak: { guid: `guid-${sira}` }, ...ek,
});

const yanit = (govde: unknown, kod = 200) => new Response(JSON.stringify(govde), { status: kod });
let uclar: Record<string, () => Response>;
beforeEach(() => {
  akis.hazir = true;
  akis.belgeler = [];
  akis.abonelikler = [];
  akis.dinleyiciler.clear();
  uclar = {
    basim: () => yanit(BASIM),
    onizleme: () => yanit(ONIZLEME),
    ver: () => yanit({ success: true, verilen: 3, tasinan: 1, iptalEdilen: 1, ilkNo: 'TM-000003', sonNo: 'TM-000005' }),
  };
  authFetch.mockReset();
  authFetch.mockImplementation(async (url: string) => {
    const uc = url.replace('/api/muhasebe/tahsilat-makbuzu/', '');
    return uclar[uc] ? uclar[uc]() : yanit({ success: false }, 404);
  });
  vi.mocked(tahsilatMakbuzuPdfIndir).mockClear();
  vi.mocked(bosMakbuzPdfIndir).mockClear();
  vi.mocked(exportCSV).mockClear();
});
afterEach(() => { cleanup(); useAppStore.setState({ userRole: UserRole.Sales }); });

const bekle = async () => { await act(async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); await new Promise(r => setTimeout(r, 0)); }); };
const ciz = async (rol: UserRole, isAuthenticated = true) => {
  useAppStore.setState({ userRole: rol });
  render(<TahsilatModule currentLanguage="tr" isAuthenticated={isAuthenticated} />);
  await bekle();
};
const tikla = async (ad: string | RegExp) => { fireEvent.click(screen.getByRole('button', { name: ad })); await bekle(); };
const gorunumAc = () => tikla('Makbuzlar');
const istekler = () => authFetch.mock.calls.map(c => String(c[0])).filter(u => u.includes('tahsilat-makbuzu'));
const dugme = (ad: string | RegExp) => screen.queryByRole('button', { name: ad });

describe('rol ve görünüm', () => {
  it('Satış: seçenek, abonelik ve istek yok', async () => {
    await ciz(UserRole.Sales);
    expect(dugme('Makbuzlar')).toBeNull();
    expect(akis.abonelikler).not.toContain('tahsilatMakbuzlari');
    expect(istekler()).toEqual([]);
  });

  it('varsayılan bugünkü liste: seçilmeden abonelik ve istek yok; seçilince eski başlık düğmeleri, KPI ve tablo çizilmez', async () => {
    await ciz(UserRole.Admin);
    expect(screen.getByText('Yaşlandırma Raporu')).toBeInTheDocument();
    expect(akis.abonelikler).not.toContain('tahsilatMakbuzlari');
    await gorunumAc();
    expect(akis.abonelikler).toContain('tahsilatMakbuzlari');
    expect(screen.queryByText('Yaşlandırma Raporu')).toBeNull();
    expect(screen.queryByText('Toplam Açık Bakiye')).toBeNull();
    expect(dugme('Yeni Kayıt')).toBeNull();
    expect(dugme('CSV İndir')).toBeNull();
    expect(istekler()).toEqual([]);
  });

  it('Müdür salt okur (isAuthenticated=false) listeler ve indirir; verme düğmesi yok', async () => {
    akis.belgeler = [makbuz(1)];
    await ciz(UserRole.Manager, false);
    await gorunumAc();
    expect(screen.getByText('TM-000001')).toBeInTheDocument();
    expect(dugme(/Makbuzları oluştur|Yeni tahsilatları denetle/)).toBeNull();
    await tikla('İndir');
    expect(istekler()).toEqual(['/api/muhasebe/tahsilat-makbuzu/basim']);
    expect(tahsilatMakbuzuPdfIndir).toHaveBeenCalledWith([expect.objectContaining({ id: 'tm-1', no: 'TM-000001' })], expect.objectContaining({ ek: BASIM.ek }));
    await tikla('Boş form');
    expect(bosMakbuzPdfIndir).toHaveBeenCalledTimes(1);
  });
});

describe('liste', () => {
  it('veri hazır değilken «Yükleniyor…»; oluşturma düğmesi yok, boş durum yazılmaz', async () => {
    akis.hazir = false;
    await ciz(UserRole.Admin);
    await gorunumAc();
    expect(screen.getByText('Yükleniyor…')).toBeInTheDocument();
    expect(screen.queryByText('Henüz makbuz yok.')).toBeNull();
    expect(dugme('Makbuzları oluştur')).toBeNull();
  });

  it('süzgeç, seçim, CSV (iptaller «Durum» ile)', async () => {
    akis.belgeler = [
      makbuz(1), makbuz(2, { tarih: '2026-04-01', cariAd: 'Irmak Yapı', durum: 'iptal', yontem: null }), makbuz(3, { tarih: '2026-05-01' }),
    ];
    await ciz(UserRole.Accounting);
    await gorunumAc();
    fireEvent.change(screen.getByLabelText('Müşteri ya da makbuz no ara'), { target: { value: 'ırmak' } });
    expect(screen.queryByText('TM-000001')).toBeNull();
    expect(screen.getByText('TM-000002')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Müşteri ya da makbuz no ara'), { target: { value: '' } });
    fireEvent.change(screen.getByLabelText('Başlangıç tarihi'), { target: { value: '2026-04-01' } });
    fireEvent.change(screen.getByLabelText('Bitiş tarihi'), { target: { value: '2026-04-30' } });
    await tikla('CSV indir');
    expect(vi.mocked(exportCSV).mock.calls[0][2]).toEqual([
      ['01.04.2026', 'TM-000002', 'Irmak Yapı', '2222222222', 'Yöntemsiz', '', '', '100.00', 'İptal'],
    ]);
    fireEvent.change(screen.getByLabelText('Başlangıç tarihi'), { target: { value: '' } });
    fireEvent.change(screen.getByLabelText('Bitiş tarihi'), { target: { value: '' } });
    fireEvent.click(screen.getByLabelText('TM-000001 seç'));
    fireEvent.click(screen.getByLabelText('TM-000003 seç'));
    await tikla('Seçilenleri indir (2)');
    expect(vi.mocked(tahsilatMakbuzuPdfIndir).mock.calls[0][0].map(x => x.no).sort()).toEqual(['TM-000001', 'TM-000003']);
  });

  it('201 seçimde PDF yok: «En çok 200 makbuz seçin.»', async () => {
    akis.belgeler = Array.from({ length: 201 }, (_, i) => makbuz(i + 1));
    await ciz(UserRole.Admin);
    await gorunumAc();
    fireEvent.click(screen.getByLabelText('Tümünü seç'));
    await tikla('Seçilenleri indir (201)');
    expect(screen.getByRole('alert')).toHaveTextContent('En çok 200 makbuz seçin.');
  }, 20_000);

  it('`basim` düşerse PDF üretilmez ve sunucunun hatası söylenir', async () => {
    akis.belgeler = [makbuz(1)];
    uclar.basim = () => yanit({ success: false, error: 'Basım bilgileri okunamadı.' }, 500);
    await ciz(UserRole.Admin);
    await gorunumAc();
    await tikla('İndir');
    expect(screen.getByRole('alert')).toHaveTextContent('Basım bilgileri okunamadı.');
    expect(tahsilatMakbuzuPdfIndir).not.toHaveBeenCalled();
  });
});

describe('önizleme ve verme', () => {
  it('önizleme → onay → gövde AYNEN gönderilir → liste dolar', async () => {
    await ciz(UserRole.Accounting);
    await gorunumAc();
    expect(screen.getByText('Henüz makbuz yok.')).toBeInTheDocument();
    await tikla('Makbuzları oluştur');
    const pencere = screen.getByRole('dialog');
    for (const metin of ['TM-000001: kaynak kayıt silinmiş', 'TM-000002: düzeltme virmanı gelmiş', 'Örnek Yapı A.Ş.', 'kaşe yüklü değil', '02.01.2026 - 04.03.2026']) {
      expect(within(pencere).getByText(metin)).toBeInTheDocument();
    }
    expect(pencere.textContent).toContain('virman carisi: Borçlu Ltd');
    expect(within(pencere).getAllByText('boş basılacak')).toHaveLength(2);
    await tikla('Uygula');
    expect(screen.getByText(/3 makbuz, toplam/).textContent).toContain('1.234,50');
    expect(istekler()).not.toContain('/api/muhasebe/tahsilat-makbuzu/ver');
    await tikla('Onayla');
    const [, init] = authFetch.mock.calls.find(c => String(c[0]).endsWith('/ver'))!;
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body)).toEqual({ adet: 3, toplamKurus: 123450, ozet: 'ozet-1' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('status')).toHaveTextContent('3 makbuz verildi, 1 taşındı, 1 iptal edildi. TM-000003 - TM-000005');
    akis.belgeler = [makbuz(3)];
    act(() => { akis.dinleyiciler.forEach(f => f()); });
    expect(screen.getByText('TM-000003')).toBeInTheDocument();
    expect(dugme('Yeni tahsilatları denetle')).not.toBeNull();
  });

  it('önizleme hatası «0 yeni» gibi gösterilmez', async () => {
    uclar.onizleme = () => yanit({ success: false, error: 'Makbuz önizlemesi hazırlanamadı.' }, 500);
    await ciz(UserRole.Admin);
    await gorunumAc();
    await tikla('Makbuzları oluştur');
    expect(screen.getByRole('alert')).toHaveTextContent('Makbuz önizlemesi hazırlanamadı.');
    expect(screen.queryByText('Numara verilecek makbuz')).toBeNull();
    expect(dugme('Uygula')).toBeNull();
  });

  it('409: sunucunun metni gösterilir, önizleme yenilenebilir', async () => {
    uclar.ver = () => yanit({ success: false, error: 'Liste önizlemeden sonra değişti. Önizlemeyi yenileyin.' }, 409);
    await ciz(UserRole.Admin);
    await gorunumAc();
    await tikla('Makbuzları oluştur');
    await tikla('Uygula');
    await tikla('Onayla');
    expect(screen.getByRole('alert')).toHaveTextContent('Liste önizlemeden sonra değişti.');
    await tikla('Önizlemeyi yenile');
    expect(screen.getByText('Numara verilecek makbuz')).toBeInTheDocument();
  });

  it('yapılacak bir şey yoksa uygulama düğmesi yok', async () => {
    uclar.onizleme = () => yanit({ ...ONIZLEME, yeni: 0, olasiYineleme: 0, adet: 0, toplamKurus: 0, tasinacak: [], iptalEdilecek: [], ilkTarih: null, sonTarih: null, disarida: [] });
    akis.belgeler = [makbuz(1)];
    await ciz(UserRole.Admin);
    await gorunumAc();
    await tikla('Yeni tahsilatları denetle');
    expect(screen.getByText('Numara verilecek, taşınacak ya da iptal edilecek makbuz yok.')).toBeInTheDocument();
    expect(dugme('Uygula')).toBeNull();
  });
});
