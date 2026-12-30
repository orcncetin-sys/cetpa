// @vitest-environment jsdom
/**
 * InventoryView.csv.test.tsx: Stok ekranı CSV yüklemesi (satın alma bütçesi şartnamesi CS1-CS4).
 * Güncellemede yalnız dosyada başlığı olan dolu hücreler yazılır; fiyat kademeleri noktalı anahtarla (öbür kademeler korunur:
 * sunucunun gerçek `mergeDocData`'sı ile sınanır); okunamayan sayı yazılmaz ve sayılır; yeni kart adsız açılmaz.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, configure, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { UserRole } from '../types';
import { useAppStore } from '../store/appStore';
import { isAllowed } from '../lib/rbac';
import { oc } from '../i18n/ortak';
import { mergeDocData } from '../server/pgShim';

const updateDoc = vi.fn();
const addDoc = vi.fn();
const getDocs = vi.fn();
vi.mock('../services/authFetch', () => ({ authFetch: vi.fn() }));
vi.mock('../lib/dbClient', async () => ({
  ...(await import('../hooks/useArkaPlanIsi.testDuzenegi')).dbClientSahtesi,
  addDoc: (...a: unknown[]) => addDoc(...a), updateDoc: (...a: unknown[]) => updateDoc(...a), getDocs: (...a: unknown[]) => getDocs(...a),
  deleteDoc: vi.fn(), setDoc: vi.fn(), serverTimestamp: () => 'TS', incrementField: vi.fn(),
}));
vi.mock('./MikroPushButton', () => ({ default: () => null }));
// Çıkış canlandırması jsdom'da kimi koşuda tamamlanmıyor (pencere ağaçta kalıyor): canlandırmasız taklit, kalıp ApprovalQueue.test.
vi.mock('motion/react', async () => {
  const { createElement, forwardRef } = await import('react');
  const YALNIZ_CANLANDIRMA = /^(initial|animate|exit|transition|layout|layoutId|variants|viewport|while[A-Z]\w*)$/;
  const ogeler = new Map<string, unknown>();
  const motion = new Proxy({}, {
    get: (_h, etiket: string) => {
      if (!ogeler.has(etiket)) {
        ogeler.set(etiket, forwardRef((p: Record<string, unknown>, ref) =>
          createElement(etiket, { ...Object.fromEntries(Object.entries(p).filter(([k]) => !YALNIZ_CANLANDIRMA.test(k))), ref })));
      }
      return ogeler.get(etiket);
    },
  });
  return { motion, AnimatePresence: ({ children }: { children?: unknown }) => children };
});
vi.mock('../services/auditLog', () => ({ logAudit: vi.fn() }));

import InventoryView from './InventoryView';

// Tam takımın yükü altında ağır ekranın çizimi ve CSV ayrıştırması varsayılan 1 sn'lik beklemeyi aşıyor (iddialar aynı).
configure({ asyncUtilTimeout: 15_000 });
vi.setConfig({ testTimeout: 60_000 });

const KARTLAR: Record<string, unknown>[] = [{ id: 'k1', sku: 'A-1' }, { id: 'k2', sku: 'IKI' }, { id: 'k3', sku: ' IKI ' }];
const ciz = (rol: UserRole = UserRole.Admin) => {
  useAppStore.setState({ userRole: rol });
  return render(
    <InventoryView inventory={[] as never} categories={[]} selectedCategory="all" setSelectedCategory={() => {}} currentT={{}} currentLanguage="tr"
      inventoryMovements={[]} warehouses={[]} />,
  );
};
const girdi = (kap: HTMLElement) => kap.querySelector('input[type="file"]');
const sec = (kap: HTMLElement, csv: string) => {
  const g = girdi(kap);
  expect(g).not.toBeNull();
  if (g) fireEvent.change(g, { target: { files: [new File([csv], 'a.csv', { type: 'text/csv' })] } });
};
const onayDugmesi = () => screen.findByRole('button', { name: oc('tr').ice_aktar });
/** Dosyayı seçer, onaylar ve sonuç şeridini bekler. */
const yukle = async (csv: string) => {
  const { container } = ciz();
  sec(container, csv);
  fireEvent.click(await onayDugmesi());
  return screen.findByText(/kart güncellendi/);
};
const guncellemeler = () => updateDoc.mock.calls.map(c => ({ id: (c[0] as { id: string }).id, govde: c[1] as Record<string, unknown> }));
const eklenenler = () => addDoc.mock.calls.map(c => c[1] as Record<string, unknown>);

beforeEach(() => {
  updateDoc.mockReset().mockResolvedValue(undefined);
  addDoc.mockReset().mockResolvedValue({ id: 'yeni' });
  getDocs.mockReset().mockResolvedValue({ docs: KARTLAR.map(k => ({ id: k.id, data: () => k })) });
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe('CS1 · güncelleme yalnız dosyadaki dolu alanları yazar', () => {
  it('`sku;category`: gövde tam olarak `category` ve `updatedAt`', async () => {
    await yukle('sku;category\nA-1; Boya \n');
    expect(guncellemeler()).toEqual([{ id: 'k1', govde: { category: 'Boya', updatedAt: 'TS' } }]);
    expect(addDoc).not.toHaveBeenCalled();
  });

  it('`sku;price_Dealer`: birleştirme sonrası öbür fiyat kademeleri korunur', async () => {
    await yukle('sku;price_Dealer\nA-1;80\n');
    const { govde } = guncellemeler()[0];
    expect(govde).toEqual({ 'prices.Dealer': 80, updatedAt: 'TS' });
    expect(mergeDocData({ prices: { Retail: 100, Dealer: 90 }, source: 'mikro' }, govde))
      .toEqual({ prices: { Retail: 100, Dealer: 80 }, source: 'mikro', updatedAt: 'TS' });
  });

  it('`299,90` → 299.9; `0` yazılır; `-2.5` yazılır', async () => {
    await yukle('sku;price_Retail;stockLevel;lowStockThreshold\nA-1;299,90;0;-2.5\n');
    expect(guncellemeler()[0].govde).toEqual({ 'prices.Retail': 299.9, stockLevel: 0, lowStockThreshold: -2.5, updatedAt: 'TS' });
  });

  it('`1.250` ve `₺5` yazılmaz, sayılır; öbür alan yazılır', async () => {
    const serit = await yukle('sku;price_Retail;stockLevel;category\nA-1;1.250;₺5;Boya\n');
    expect(guncellemeler()[0].govde).toEqual({ category: 'Boya', updatedAt: 'TS' });
    expect(serit.textContent).toBe('1 kart güncellendi, 0 kart eklendi, 0 satır atlandı · 2 hücre okunamadı');
  });

  it('CS3: bütün sütunlar dolu: gövdede dört noktalı fiyat anahtarı; `source`, `sku`, `prices` yok', async () => {
    await yukle('name,sku,category,stockLevel,lowStockThreshold,price_Retail,price_B2B Standard,price_B2B Premium,price_Dealer,supplier,warehouseId\n'
      + 'Ürün,A-1,Boya,100,10,299.90,249.90,229.90,199.90,Örnek Tedarik,depo-1\n');
    expect(guncellemeler()[0].govde).toEqual({
      name: 'Ürün', category: 'Boya', stockLevel: 100, lowStockThreshold: 10,
      'prices.Retail': 299.9, 'prices.B2B Standard': 249.9, 'prices.B2B Premium': 229.9, 'prices.Dealer': 199.9,
      supplier: 'Örnek Tedarik', warehouseId: 'depo-1', updatedAt: 'TS',
    });
  });

  it('bütün hücreleri boş ya da okunamayan eşleşen satır istek atmaz, atlanan sayılır', async () => {
    const serit = await yukle('sku;category;stockLevel\nA-1;  ;\nA-1;;çok\n');
    expect(updateDoc).not.toHaveBeenCalled();
    expect(serit.textContent).toBe('0 kart güncellendi, 0 kart eklendi, 2 satır atlandı · 1 hücre okunamadı');
  });
});

describe('CS2 · yeni kart ve sayım', () => {
  it('yeni kart gövdesi: boş ya da sütunsuz hücre varsayılanı alır; `0` eşiği 0 kalır', async () => {
    const serit = await yukle('sku;name;price_Retail;lowStockThreshold\nB-1;Yeni Ürün;12,5;\nB-2;İkinci;;0\n');
    expect(eklenenler()[0]).toEqual({
      sku: 'B-1', source: 'csv', name: 'Yeni Ürün', category: '', stockLevel: 0, lowStockThreshold: 5,
      prices: { 'Retail': 12.5, 'B2B Standard': 0, 'B2B Premium': 0, 'Dealer': 0 },
      supplier: '', warehouseId: '', updatedAt: 'TS', createdAt: 'TS',
    });
    expect(eklenenler()[1].lowStockThreshold).toBe(0);
    expect(serit.textContent).toBe('0 kart güncellendi, 2 kart eklendi, 0 satır atlandı');
  });

  it('adı boş ya da okunamayan sayısı olan yeni kart açılmaz; boş `sku` atlanır', async () => {
    const serit = await yukle('sku;name;stockLevel\nB-1;;3\nB-2;Ürün;1.250\n;Kodsuz;1\n');
    expect(addDoc).not.toHaveBeenCalled();
    expect(updateDoc).not.toHaveBeenCalled();
    expect(serit.textContent).toBe('0 kart güncellendi, 0 kart eklendi, 3 satır atlandı · 1 hücre okunamadı');
  });

  it('dosyada tekrar eden yeni `sku`: bir kart açılır, ikinci satır onu günceller', async () => {
    const serit = await yukle('sku;name;category\nB-1;Ürün;\nB-1;;Boya\n');
    expect(addDoc).toHaveBeenCalledTimes(1);
    expect(guncellemeler()).toEqual([{ id: 'yeni', govde: { category: 'Boya', updatedAt: 'TS' } }]);
    expect(serit.textContent).toBe('1 kart güncellendi, 1 kart eklendi, 0 satır atlandı');
  });

  it('aynı kırpılmış kodlu iki kart: satır atlanır, kod söylenir', async () => {
    const serit = await yukle('sku;category\nIKI;Boya\n');
    expect(updateDoc).not.toHaveBeenCalled();
    expect(serit.textContent).toBe('0 kart güncellendi, 0 kart eklendi, 1 satır atlandı · Aynı SKU birden çok kartta, atlandı: IKI');
  });

  it('başlıklar kırpılır; tanınmayan sütun önizlemede adıyla; `name` yoksa «yoksa eklenir» denmez', async () => {
    const { container } = ciz();
    sec(container, ' sku ; category ;Renk\nB-9;Boya;mavi\n');
    expect(await screen.findByText('Tanınmayan sütunlar: Renk')).not.toBeNull();
    expect(screen.queryByText(/yoksa eklenir/)).toBeNull();
    expect(screen.queryByText('Yeni SKU: eklenecek')).toBeNull();
    fireEvent.click(await onayDugmesi());
    expect((await screen.findByText(/kart güncellendi/)).textContent).toBe('0 kart güncellendi, 0 kart eklendi, 1 satır atlandı');
    expect(addDoc).not.toHaveBeenCalled();
  });

  it.each([['`sku` yok', 'name;category\nÜrün;Boya\n'], ['veri başlığı yok', 'sku;Renk\nA-1;mavi\n']])(
    '%s: «Tanınan sütun yok», istek atılmaz', async (_ad, csv) => {
      const { container } = ciz();
      sec(container, csv);
      expect(await screen.findByText('Tanınan sütun yok')).not.toBeNull();
      const d = await onayDugmesi() as HTMLButtonElement;
      expect(d.disabled).toBe(true);
      fireEvent.click(d);
      expect(getDocs).not.toHaveBeenCalled();
      expect(updateDoc).not.toHaveBeenCalled();
      expect(addDoc).not.toHaveBeenCalled();
    });
});

describe('CS4 · dayanıklılık', () => {
  it.each([['hücrede', 'sku;category\nA-1;Boy\uFFFD\n'], ['başlıkta', 'sku;kategor\uFFFD\nA-1;Boya\n']])(
    'U+FFFD %s: dosya tümden reddedilir', async (_ad, csv) => {
      const { container } = ciz();
      sec(container, csv);
      expect(await screen.findByText('Dosya UTF-8 değil; Excel\'de «CSV UTF-8» olarak kaydedin.')).not.toBeNull();
      expect(screen.queryByRole('button', { name: oc('tr').ice_aktar })).toBeNull();
    });

  it.each([
    ['virgüllü ondalık fazla hücre açar', 'sku,price_Dealer\nA-1,299,90\n'],
    ['değerler yan sütuna kayar', 'sku,category,price_Retail,price_Dealer\nA-1,Boya,12,5,9\n'],
    ['fazla hücre boş olsa da kayma olabilir', 'sku,price_Retail,price_Dealer,supplier\nA-1,12,5,9,\n'],
  ])('başlıktan fazla hücreli satır: dosya onaydan önce tümden durur (%s)', async (_ad, csv) => {
    const { container } = ciz();
    sec(container, csv);
    expect(await screen.findByText('Bazı satırlarda başlıktan fazla hücre var; hiçbir şey yazılmadı. Virgüllü sayıları tırnak içine alın ya da dosyayı noktalı virgülle ayırın.')).not.toBeNull();
    expect(screen.queryByRole('button', { name: oc('tr').ice_aktar })).toBeNull();
  });
  it('tırnaklı ondalık ve noktalı virgülle ayrılmış dosya açılır', async () => {
    const { container } = ciz();
    sec(container, 'sku,price_Dealer\nA-1,"299,90"\n');
    expect(await onayDugmesi()).not.toBeNull();
  });

  const hizSiniri = () => Object.assign(new Error('429 sınır'), { status: 429 });
  /** Gerçek zamanlayıcıyla pencereyi açar, sonra sahte zamanlayıcıya geçip onaylar. */
  const sahteSaatleOnayla = async (csv: string) => {
    const sonuc = ciz();
    sec(sonuc.container, csv);
    const d = await onayDugmesi();
    vi.useFakeTimers();
    await act(async () => { fireEvent.click(d); });
    return d as HTMLButtonElement;
  };
  const ilerle = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

  it('429: 60 sn beklenip AYNI satır yeniden gönderilir; aktarım sürerken pencere kapanmaz', async () => {
    updateDoc.mockRejectedValueOnce(hizSiniri());
    await sahteSaatleOnayla('sku;category\nA-1;Boya\n');
    expect(updateDoc).toHaveBeenCalledTimes(1);
    for (const ad of [oc('tr').iptal, oc('tr').kapat]) {
      const b = screen.getByRole('button', { name: ad }) as HTMLButtonElement;
      expect(b.disabled, ad).toBe(true);
    }
    await ilerle(59_999);
    expect(updateDoc).toHaveBeenCalledTimes(1);
    await ilerle(1);
    expect(updateDoc).toHaveBeenCalledTimes(2);
    expect(updateDoc.mock.calls[1]).toEqual(updateDoc.mock.calls[0]);
    expect(screen.getByText(/kart güncellendi/).textContent).toBe('1 kart güncellendi, 0 kart eklendi, 0 satır atlandı');
  });

  it('429 en çok 3 kez yinelenir; durunca o ana kadarki sayılar ve kalınan satır söylenir', async () => {
    updateDoc.mockResolvedValueOnce(undefined).mockRejectedValue(hizSiniri());
    await sahteSaatleOnayla('sku;category\nA-1;Boya\nA-1;Yalıtım\n');
    await ilerle(180_000);
    expect(updateDoc).toHaveBeenCalledTimes(5);   // 1. satır + 2. satırın ilk denemesi ve 3 yinelemesi
    await ilerle(600_000);
    expect(updateDoc).toHaveBeenCalledTimes(5);
    expect(screen.getByText(/durdu/).textContent)
      .toBe('Aktarım 2. veri satırında (SKU A-1) durdu: 429 sınır · 1 kart güncellendi, 0 kart eklendi, 0 satır atlandı');
  });

  it('429 dışındaki hata yinelenmez; pencere kapanır, neden şeritte', async () => {
    updateDoc.mockRejectedValue(Object.assign(new Error('yetki yok'), { status: 403 }));
    const { container } = ciz();
    sec(container, 'sku;category\nA-1;Boya\n');
    fireEvent.click(await onayDugmesi());
    expect((await screen.findByText(/durdu/)).textContent).toContain('yetki yok');
    expect(updateDoc).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.queryByRole('button', { name: oc('tr').ice_aktar })).toBeNull());
  });

  it('düğme ve gizli dosya girdisi yalnız `inventory` yazma yetkisinde', () => {
    const gecen: string[] = [];
    for (const rol of Object.values(UserRole)) {
      const { container } = ciz(rol);
      const yazar = isAllowed(rol, 'inventory', 'write');
      expect(screen.queryByTitle('CSV olarak içe aktar') !== null, rol).toBe(yazar);
      expect(girdi(container) !== null, rol).toBe(yazar);
      if (yazar) gecen.push(rol);
      cleanup();
    }
    expect(gecen.sort()).toEqual(['Admin', 'Logistics', 'Manager', 'Purchasing']);
  });
});
