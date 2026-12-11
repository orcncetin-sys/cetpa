/**
 * DemandForecastPanel.stok.test.tsx: AI Talep Tahmini stok bağlamı GERÇEK stoktan kurulur (onarım 1, 08.12.2026). ÖNCE YAZILDI.
 *
 * Bulgu: bağlam, yazılmayan eski `quantity` alanından ve envanter listesinin rastgele ilk 20 kartından kuruluyordu; Mikro'dan
 * gelen kartlarda (yalnız `stockLevel` yazılır) modele «(? units)» gidiyor, «Yeniden Sipariş Uyarıları»ndaki kırmızı «Stok»
 * rakamı modelin doldurduğu sayı oluyordu. Kural: stok alanı `stockLevel`; bağlam talep listesindeki ürünlerden kurulur;
 * stoğu bilinmeyen ürün 0 sayılmaz («?»); ekrandaki uyarı yalnız stoğu bilinen üründe ve SİSTEMDEKİ stok rakamıyla basılır.
 *
 * Saf işlevler ayrı, sonda panel GERÇEKTEN çizilir («yazıldı ama bağlanmadı» çiti): istek gövdesi ve ekrandaki uyarı satırı.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import DemandForecastPanel, { urunStoklari, stokBaglami, uyarilariStoklaEsle } from './DemandForecastPanel';

const { veri } = vi.hoisted(() => ({ veri: {} as Record<string, Record<string, unknown>[]> }));

// Panel `getDocs` ile tek seferlik okur (abonelik yok); ortak düzenek yalnız `onSnapshot` taşıdığı için sahte burada.
vi.mock('../lib/dbClient', () => ({
  collection: (_db: unknown, ad: string) => ({ ad }),
  query: (hedef: { ad: string }) => hedef,
  where: () => ({}),
  limit: () => ({}),
  Timestamp: { fromDate: (d: Date) => d },
  getDocs: (hedef: { ad: string }) => Promise.resolve({
    docs: (veri[hedef.ad] ?? []).map((v, i) => ({ id: String(i), data: () => v })),
  }),
}));
vi.mock('../firebase', () => ({ db: {}, storage: {}, auth: { currentUser: { getIdToken: () => Promise.resolve('sınama-jetonu') } } }));

describe('urunStoklari + stokBaglami · bağlam `stockLevel`dan ve talep listesinden kurulur', () => {
  it('`stockLevel` okunur (`quantity` hiç yokken de)', () => {
    const stoklar = urunStoklari(['Işık Boya 15 LT'], [{ sku: 'DYO-1', name: 'Işık Boya 15 LT', stockLevel: 12 }]);
    expect(stoklar).toEqual([{ name: 'Işık Boya 15 LT', stok: 12 }]);
    expect(stokBaglami(stoklar)).toBe('Işık Boya 15 LT (12 units)');
  });

  it('eski `quantity` alanı stok DEĞİLDİR: `stockLevel` yoksa «?» (bayat sayım rakamı gitmez)', () => {
    const kart = { sku: 'DYO-2', name: 'Şap Harcı', quantity: 5 };
    const stoklar = urunStoklari(['Şap Harcı'], [kart]);
    expect(stoklar).toEqual([{ name: 'Şap Harcı', stok: null }]);
    expect(stokBaglami(stoklar)).toBe('Şap Harcı (? units)');
  });

  it('bilinmeyen stok 0 sayılmaz; gerçek 0 ise 0 yazılır', () => {
    const stoklar = urunStoklari(['Boş Alanlı', 'Tükenmiş'], [
      { sku: 'A', name: 'Boş Alanlı', stockLevel: null },
      { sku: 'B', name: 'Tükenmiş', stockLevel: 0 },
    ]);
    expect(stokBaglami(stoklar)).toBe('Boş Alanlı (? units); Tükenmiş (0 units)');
  });

  it('talep listesinde olmayan kart bağlama girmez; sıra talep listesinin sırasıdır', () => {
    const envanter = [
      ...Array.from({ length: 20 }, (_, i) => ({ sku: `D-${i}`, name: `Satılmayan ${i}`, stockLevel: 100 })),
      { sku: 'S-2', name: 'İkinci', stockLevel: 7 },
      { sku: 'S-1', name: 'Birinci', stockLevel: 3 },
    ];
    expect(stokBaglami(urunStoklari(['Birinci', 'İkinci'], envanter))).toBe('Birinci (3 units); İkinci (7 units)');
  });

  it('adı çözülemeyen hareket stok koduyla listededir: kart stok koduyla da bulunur; kartı olmayan ürün «?»', () => {
    const stoklar = urunStoklari(['KOD-9', 'KARTSIZ-1'], [{ sku: 'KOD-9', name: 'Derz Dolgu', stockLevel: 40 }]);
    expect(stoklar).toEqual([{ name: 'KOD-9', stok: 40 }, { name: 'KARTSIZ-1', stok: null }]);
  });

  it('aynı adlı kartların talebi tek adda toplanır: stok da toplanır; biri bilinmiyorsa toplam bilinmez', () => {
    const ikiz = [{ sku: 'ESKI-1', name: 'Fırça 3 No', stockLevel: 4 }, { sku: 'YENI-1', name: 'Fırça 3 No', stockLevel: 6 }];
    expect(urunStoklari(['Fırça 3 No'], ikiz)).toEqual([{ name: 'Fırça 3 No', stok: 10 }]);
    expect(urunStoklari(['Fırça 3 No'], [ikiz[0], { sku: 'YENI-1', name: 'Fırça 3 No' }])).toEqual([{ name: 'Fırça 3 No', stok: null }]);
  });
});

describe('uyarilariStoklaEsle · ekrandaki uyarı sistemdeki stoka dayanır', () => {
  const stoklar = [{ name: 'IŞIK BOYA 15 LT', stok: 12 }, { name: 'Şap Harcı', stok: null }];

  it('modelin yazdığı stok rakamı sistemdekiyle EZİLİR; ad Türkçe büyük / küçük harfe takılmaz', () => {
    expect(uyarilariStoklaEsle([{ product: 'Işık Boya 15 Lt', currentStock: 999, recommendedReorder: 60 }], stoklar))
      .toEqual([{ product: 'IŞIK BOYA 15 LT', currentStock: 12, recommendedReorder: 60 }]);
  });

  it('stoğu bilinmeyen ürünün ve listede olmayan ürünün uyarısı basılmaz', () => {
    expect(uyarilariStoklaEsle([
      { product: 'Şap Harcı', currentStock: 3, recommendedReorder: 20 },
      { product: 'Uydurma Ürün', currentStock: 7, recommendedReorder: 9 },
    ], stoklar)).toEqual([]);
  });

  it('model uyarı alanını hiç döndürmezse boş liste', () => {
    expect(uyarilariStoklaEsle(undefined, stoklar)).toEqual([]);
  });
});

describe('DemandForecastPanel · «Tahmin Oluştur» gerçek stoku gönderir ve gerçek stoku basar', () => {
  const fetchSahte = vi.fn();

  beforeEach(() => {
    const gecenHafta = new Date(Date.now() - 7 * 86_400_000).toISOString();
    veri.orders = [];
    veri.mikroFaturalar = [];
    veri.inventory = [
      // Listenin ilk 20 kartı: hiç satılmamış, eski `quantity` alanı dolu (eski kod bağlamı bunlardan kuruyordu).
      ...Array.from({ length: 20 }, (_, i) => ({ sku: `D-${i}`, name: `Satılmayan ${i}`, quantity: 50, stockLevel: 50 })),
      { sku: 'DYO-1', name: 'IŞIK BOYA 15 LT', stockLevel: 12 },
      { sku: 'DYO-2', name: 'Şap Harcı', quantity: 5 },
    ];
    veri.inventoryMovements = [
      { sth_tip: 1, sth_stok_kod: 'DYO-1', sth_miktar: 40, sth_tarih: gecenHafta },
      { sth_tip: 1, sth_stok_kod: 'DYO-2', sth_miktar: 30, sth_tarih: gecenHafta },
    ];
    fetchSahte.mockReset();
    fetchSahte.mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({
        summary: 'Özet', topProducts: [], cashFlow: [], recommendations: [],
        reorderAlerts: [
          { product: 'IŞIK BOYA 15 LT', currentStock: 999, recommendedReorder: 60 },
          { product: 'Şap Harcı', currentStock: 3, recommendedReorder: 20 },
        ],
      }),
    });
    vi.stubGlobal('fetch', fetchSahte);
  });
  afterEach(() => vi.unstubAllGlobals());

  it('istek gövdesindeki stok bağlamı talep listesindeki ürünlerin `stockLevel`ı; uyarıda sistemdeki stok', async () => {
    render(<DemandForecastPanel currentLanguage="tr" />);
    fireEvent.click(screen.getByRole('button', { name: /Tahmin Oluştur/ }));
    const satir = await screen.findByText('IŞIK BOYA 15 LT');

    expect(fetchSahte).toHaveBeenCalledTimes(1);
    const [yol, secenek] = fetchSahte.mock.calls[0] as [string, { body: string }];
    expect(yol).toBe('/api/ai/demand-forecast');
    expect((JSON.parse(secenek.body) as { inventoryCtx: string }).inventoryCtx)
      .toBe('IŞIK BOYA 15 LT (12 units); Şap Harcı (? units)');

    // Uyarı satırı: modelin 999'u değil sistemdeki 12; stoğu bilinmeyen «Şap Harcı» için uyarı yok.
    expect(satir.parentElement?.textContent).toContain('Stok: 12');
    expect(screen.queryByText('999')).toBeNull();
    expect(screen.queryByText('Şap Harcı')).toBeNull();
  });
});
