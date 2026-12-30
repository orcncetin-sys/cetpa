/**
 * SatinAlmaButcesi.test.tsx — Satın Alma Bütçesi ekranı (şartname «Satın Alma Bütçesi» § 3 «Ekran», BE1–BE6). GERÇEK
 * `SatinAlmaPage` çizilir: bileşen, kanca, istemci ve sayfa bağı birlikte sınanır (düzenek: `OdemeTakvimi.test.tsx`). Sahte olan
 * yalnız dış dünya (`dbClient` yazmaları, `authFetch`, onay penceresi). Veri uydurmadır.
 */
import React, { useState } from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, act, fireEvent } from '@testing-library/react';
import SatinAlmaPage from '../../pages/SatinAlmaPage';
import { sifirla } from '../../hooks/useArkaPlanIsi.testDuzenegi';
import { TAB_PERMISSIONS } from '../../lib/sekmeYetkileri';
import type { UserRole } from '../../types';
import { SATIN_ALMA_BUTCESI } from '../../i18n/satinAlmaButcesi';

const durum = vi.hoisted(() => ({
  istekler: [] as string[],
  /** Bekleyen yanıtlar (istek sırasıyla). */
  bekleyen: [] as Array<{ coz: (govde: unknown, ok?: boolean) => void }>,
  onay: true,
}));
const yaz = vi.hoisted(() => ({ addDoc: vi.fn(), updateDoc: vi.fn(), deleteDoc: vi.fn(), confirmDelete: vi.fn() }));
vi.mock('../../lib/dbClient', async () => ({
  ...(await import('../../hooks/useArkaPlanIsi.testDuzenegi')).dbClientSahtesi,
  addDoc: yaz.addDoc, updateDoc: yaz.updateDoc, deleteDoc: yaz.deleteDoc, serverTimestamp: () => 'sunucu-zamani',
}));
vi.mock('../../services/authFetch', () => ({
  authFetch: (yol: string) => new Promise(coz => {
    if (!yol.startsWith('/api/reports/satin-alma-harcamasi')) { coz({ ok: true, json: async () => ({ success: true }) }); return; }
    durum.istekler.push(yol);
    durum.bekleyen.push({ coz: (govde, ok = true) => coz({ ok, status: ok ? 200 : 500, json: async () => govde }) });
  }),
}));
vi.mock('../../lib/confirm', async asilAl => ({ ...(await asilAl<typeof import('../../lib/confirm')>()), confirmDelete: yaz.confirmDelete }));
vi.mock('../PurchasingModule', () => ({ default: () => null }));
vi.mock('../SatinAlmaAjaniPanel', () => ({ default: () => null }));

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 5, 15, 12, 0, 0));
  sifirla();
  durum.istekler = [];
  durum.bekleyen = [];
  for (const f of Object.values(yaz)) f.mockReset();
  yaz.addDoc.mockResolvedValue({ id: 'yeni' });
  yaz.updateDoc.mockResolvedValue(undefined);
  yaz.deleteDoc.mockResolvedValue(undefined);
  yaz.confirmDelete.mockResolvedValue(true);
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  Element.prototype.scrollTo = () => {};
});
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

const M = SATIN_ALMA_BUTCESI.tr;
type Butce = { id: string; category: string; allocated: number; period: string; spent?: number };
const butce = (id: string, category: string, allocated: number, period: string): Butce => ({ id, category, allocated, period });
const kart = (category: string) => ({ id: `k-${category}`, category }) as never;
const ay = (a: string, kategoriler: [string, number][] = [], ek: Record<string, unknown> = {}) => ({
  ay: a, kategoriler: kategoriler.map(([kategori, tutar]) => ({ kategori, tutar })),
  kategorisiz: { tutar: 0, stokKodu: 0 }, netiBilinmeyenSatir: 0, faturasizGirisSatiri: 0, ...ek,
});
const yanit = (aylar: unknown[], gunuOkunamayanSatir = 0) => ({ success: true, gunuOkunamayanSatir, aylar });

const bosalt = async () => { await act(async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); }); };

interface Ayar {
  butceler?: Butce[]; rol?: string; yuklendi?: boolean; kartlar?: unknown[]; kategoriler?: string[];
  sekme?: string; dil?: 'tr' | 'en';
}
const toast = vi.fn();
function Sayfa(a: Ayar) {
  const [p612ShowForm, setP612ShowForm] = useState(false);
  const [p612Draft, setP612Draft] = useState({ category: '', allocated: '', period: '2026-06' });
  const rol = a.rol ?? 'Admin';
  const izin = TAB_PERMISSIONS['satin-alma'];
  const temel: Record<string, unknown> = {
    currentLanguage: a.dil ?? 'tr', canAccess: () => true,
    hasFullAccess: () => izin.full.includes(rol as UserRole), user: { uid: 'u1' }, userRole: rol,
    orders: [], inventory: a.kartlar ?? [kart('Alçı'), kart('Boya')], inventoryCategories: a.kategoriler ?? ['Alçı', 'Boya'],
    suppliers: [], companyId: 'ornek-sirket', exchangeRates: null, fmtKpi: (v: number) => `KPI:${v}`,
    kpiCurrency: 'TRY', purchasingSubTab: a.sekme ?? 'satin-butce', quickPOProduct: null, p551SelSupplier: '', p567Ratings: {},
    p608SelProduct: '', p608Quotes: [], p608ShowForm: false, p608Draft: {}, p627Risks: [], apPurchaseOrders: [],
    p612Budgets: a.butceler ?? [], p612Yuklendi: a.yuklendi ?? true,
    p612ShowForm, setP612ShowForm, p612Draft, setP612Draft, toast,
  };
  const ozellikler = new Proxy(temel, { get: (t, k) => (k in t ? t[k as string] : () => {}) }) as unknown as React.ComponentProps<typeof SatinAlmaPage>;
  return <React.Suspense fallback={null}><SatinAlmaPage {...ozellikler} /></React.Suspense>;
}
async function ciz(a: Ayar = {}) {
  toast.mockReset();
  const sonuc = render(<Sayfa {...a} />);
  await bosalt();
  return { ...sonuc, yenile: async (yeni: Ayar) => { sonuc.rerender(<Sayfa {...yeni} />); await bosalt(); } };
}
const cevapla = async (i: number, govde: unknown, ok = true) => { durum.bekleyen[i].coz(govde, ok); await bosalt(); };

const govdeMetni = () => (document.body.textContent ?? '').replace(/\s+/g, ' ');
const ust = (ad: 'butce' | 'harcanan' | 'kullanim') => document.querySelector(`[data-butce-karti="${ad}"] p:last-child`)?.textContent ?? null;
const satir = (id: string) => document.querySelector(`[data-butce-satiri="${id}"]`) as HTMLElement;
const tutarlar = (id: string) => [...satir(id).querySelectorAll('.text-right p')].map(p => p.textContent);
const cubuk = (id: string) => (satir(id).querySelector('[data-butce-cubugu]') as HTMLElement | null)?.style.width ?? null;
const dugme = (ad: string) => screen.queryByRole('button', { name: ad });
const bas = async (ad: string) => { fireEvent.click(screen.getByRole('button', { name: ad })); await bosalt(); };
const kategori = () => screen.getByRole('combobox', { name: 'Kategori' }) as HTMLSelectElement;
const secenekler = () => [...kategori().options].map(o => o.value).filter(Boolean);
const gir = (etiket: string, value: string) => fireEvent.change(screen.getByLabelText(etiket), { target: { value } });
const doldur = (k: string, tutar: string, donem = '2026-06') => {
  fireEvent.change(kategori(), { target: { value: k } });
  gir('Bütçe (₺)', tutar);
  gir(M.ay, donem);
};

describe('BE1: kategori listeden', () => {
  it('kırpılmış, tekrarsız, «Genel» / «GENEL» hariç', async () => {
    await ciz({ kategoriler: ['  Boya ', 'Alçı', 'Boya', 'Genel', ' GENEL ', '   '] });
    await bas(M.butce_ekle);
    expect(secenekler()).toEqual(['Alçı', 'Boya']);
    expect(kategori().disabled).toBe(false);
    expect(screen.queryByText(M.kartlarda_kategori_yok)).toBeNull();
    expect(screen.queryByText(M.kartlar_okunamadi)).toBeNull();
  });
  it('envanter boşken alan kapalı ve nedeni yazar', async () => {
    await ciz({ kartlar: [], kategoriler: [] });
    await bas(M.butce_ekle);
    expect(kategori().disabled).toBe(true);
    expect(screen.getByText(M.kartlar_okunamadi)).toBeTruthy();
    expect(screen.queryByText(M.kartlarda_kategori_yok)).toBeNull();
  });
  it('kart var, kategori yok (yalnız «Genel»)', async () => {
    await ciz({ kategoriler: ['Genel'] });
    await bas(M.butce_ekle);
    expect(screen.getByText(M.kartlarda_kategori_yok)).toBeTruthy();
    expect(secenekler()).toEqual([]);
  });
  it('listede olmayan kayıtlı kategori kartında adıyla durur ve düzenlemede listeye eklenir', async () => {
    await ciz({ butceler: [butce('b1', 'Eski Grup', 100, '2026-06')] });
    expect(satir('b1').textContent).toContain('Eski Grup');
    await bas('Düzenle');
    expect(secenekler()).toEqual(['Alçı', 'Boya', 'Eski Grup']);
    expect(kategori().value).toBe('Eski Grup');
  });
  it('kayıtlı «GENEL» eklenmez: alan boş açılır, seçilmeden kaydedilmez', async () => {
    await ciz({ butceler: [butce('b1', 'GENEL', 100, '2026-06')] });
    await bas('Düzenle');
    expect(secenekler()).toEqual(['Alçı', 'Boya']);
    expect(kategori().value).toBe('');
    await bas('Kaydet');
    expect(yaz.updateDoc).not.toHaveBeenCalled();
    expect(toast).toHaveBeenCalledWith(M.kategori_secin, 'error');
  });
});

describe('BE2: harcanan Mikro alışlarından', () => {
  const BUTCELER = [butce('b1', ' Boya ', 1000, '2026-06'), butce('b2', 'Alçı', 500, '2026-05')];

  it('formda «Harcanan» alanı yok; eski `spent` okunmaz', async () => {
    await ciz({ butceler: [{ ...butce('b1', 'Boya', 1000, '2026-06'), spent: 987 }] });
    await bas(M.butce_ekle);
    expect(screen.queryByPlaceholderText('Harcanan (₺)')).toBeNull();
    expect(screen.getAllByRole('spinbutton')).toHaveLength(1);
    expect(govdeMetni()).not.toContain('987');
  });
  it('bütün aylar TEK istekte; yüklenirken «…», yanıtla tutar; ayda olmayan var olan kategori 0', async () => {
    await ciz({ butceler: BUTCELER });
    expect(durum.istekler).toEqual(['/api/reports/satin-alma-harcamasi?aylar=2026-06,2026-05']);
    expect(tutarlar('b1')).toEqual(['… / ₺1.000', '…']);
    expect(ust('harcanan')).toBe('…');
    expect(ust('kullanim')).toBe('…');
    await cevapla(0, yanit([ay('2026-06', [['Boya', 250]]), ay('2026-05')]));
    expect(tutarlar('b1')).toEqual(['₺250 / ₺1.000', '%25.0']);
    expect(tutarlar('b2')).toEqual(['₺0 / ₺500', '%0.0']);
    expect(ust('butce')).toBe('₺1.500');
    expect(ust('harcanan')).toBe('₺250');
    expect(ust('kullanim')).toBe('%16.7');
    expect(cubuk('b1')).toBe('25%');
  });
  it('istek düşerse «—»; 0 gösterilmez', async () => {
    await ciz({ butceler: BUTCELER });
    await cevapla(0, {}, false);
    expect(tutarlar('b1')).toEqual(['— / ₺1.000', '—']);
    expect(ust('harcanan')).toBe('—');
    expect(ust('kullanim')).toBe('—');
    expect(cubuk('b1')).toBeNull();
  });
  it('yeni aya bütçe eklenince yanıt gelmeden ₺0 görünmez; geç dönen eski yanıt yenisini ezmez', async () => {
    const ilk = [butce('b1', 'Boya', 1000, '2026-06')];
    const s = await ciz({ butceler: ilk });
    const iki = [...ilk, butce('b2', 'Alçı', 500, '2026-05')];
    await s.yenile({ butceler: iki });
    expect(durum.istekler).toHaveLength(2);
    expect(tutarlar('b2')).toEqual(['… / ₺500', '…']);
    await cevapla(1, yanit([ay('2026-06', [['Boya', 300]]), ay('2026-05', [['Alçı', 50]])]));
    await cevapla(0, yanit([ay('2026-06', [['Boya', 111]])]));
    expect(tutarlar('b1')).toEqual(['₺300 / ₺1.000', '%30.0']);
    expect(tutarlar('b2')).toEqual(['₺50 / ₺500', '%10.0']);
  });
  it('yeni ay eklenince eldeki ay tutarını korur, yeni ay «…»', async () => {
    const ilk = [butce('b1', 'Boya', 1000, '2026-06')];
    const s = await ciz({ butceler: ilk });
    await cevapla(0, yanit([ay('2026-06', [['Boya', 300]])]));
    await s.yenile({ butceler: [...ilk, butce('b2', 'Alçı', 500, '2026-05')] });
    expect(tutarlar('b1')[0]).toBe('₺300 / ₺1.000');
    expect(tutarlar('b2')[0]).toBe('… / ₺500');
    expect(ust('harcanan')).toBe('…');
  });
  it('kartlarda olmayan ve «Genel» kategori: «—» + cümle; üst harcanan da «—»', async () => {
    await ciz({ butceler: [butce('b1', 'Eski', 100, '2026-06'), butce('b2', 'genel', 100, '2026-06')] });
    await cevapla(0, yanit([ay('2026-06')]));
    for (const id of ['b1', 'b2']) {
      expect(tutarlar(id)).toEqual(['— / ₺100', '—']);
      expect(satir(id).textContent).toContain(M.kategori_kartlarda_yok);
    }
    expect(ust('harcanan')).toBe('—');
    expect(ust('kullanim')).toBe('—');
  });
  it('envanter boşken harcanan, yüzde ve üç üst kart «—»; «kartlarda yok» cümlesi yazılmaz', async () => {
    await ciz({ butceler: [butce('b1', 'Boya', 100, '2026-06')], kartlar: [], kategoriler: [] });
    await cevapla(0, yanit([ay('2026-06', [['Boya', 5]])]));
    expect(tutarlar('b1')).toEqual(['— / ₺100', '—']);
    expect([ust('butce'), ust('harcanan'), ust('kullanim')]).toEqual(['—', '—', '—']);
    expect(screen.queryByText(M.kategori_kartlarda_yok)).toBeNull();
  });
  it('eksi harcanan olduğu gibi; çubuk 0–100 arasında', async () => {
    await ciz({ butceler: [butce('b1', 'Boya', 100, '2026-06'), butce('b2', 'Alçı', 100, '2026-06')] });
    await cevapla(0, yanit([ay('2026-06', [['Boya', -20], ['Alçı', 250]])]));
    expect(tutarlar('b1')).toEqual(['-₺20 / ₺100', '%-20.0']);
    expect(cubuk('b1')).toBe('0%');
    expect(tutarlar('b2')).toEqual(['₺250 / ₺100', '%250.0']);
    expect(cubuk('b2')).toBe('100%');
  });
  it('başka alt sekmede ve bütçeler yüklenmeden uç çağrılmaz', async () => {
    await ciz({ butceler: BUTCELER, sekme: 'tedarik-risk' });
    await ciz({ butceler: BUTCELER, yuklendi: false });
    expect(durum.istekler).toEqual([]);
  });
});

describe('BE3 / BE4: üst kartlar ve ay notları', () => {
  it('aynı kategori + ay bir kez; geçersiz kayıt sayılır ve toplama girmez', async () => {
    await ciz({ butceler: [
      butce('b1', 'Boya', 100, '2026-06'), butce('b2', 'Boya ', 300, '2026-06'),
      butce('b3', 'Alçı', -5, '2026-06'), butce('b4', 'Alçı', 100, 'Haziran'),
    ] });
    await cevapla(0, yanit([ay('2026-06', [['Boya', 80]])]));
    expect([ust('butce'), ust('harcanan'), ust('kullanim')]).toEqual(['₺400', '₺80', '%20.0']);
    expect(tutarlar('b3')[1]).toBe('—');
    expect(screen.getByText('2 bütçe kaydının ayı ya da tutarı geçersiz; toplamlara girmedi.')).toBeTruthy();
    expect(screen.queryByText(M.son_24_ay)).toBeNull();
  });
  it('24 aydan fazlası: en yeni 24 istenir, eskiler «—», kapsam notu', async () => {
    const butceler = Array.from({ length: 25 }, (_, i) => butce(`b${i}`, 'Boya', 10, `${2024 + Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}`));
    await ciz({ butceler });
    const aylar = durum.istekler[0].split('=')[1].split(',');
    expect(aylar).toHaveLength(24);
    expect(aylar).not.toContain('2024-01');
    await cevapla(0, yanit(aylar.map(a => ay(a))));
    expect(tutarlar('b0')).toEqual(['— / ₺10', '—']);
    expect([ust('butce'), ust('harcanan')]).toEqual(['₺240', '₺0']);
    expect(screen.getByText(M.son_24_ay)).toBeTruthy();
  });
  it('ay notları: kategorisiz tutar, neti bilinmeyen, faturasız giriş, tarihi okunamayan, sabit kaynak notu', async () => {
    await ciz({ butceler: [butce('b1', 'Boya', 100, '2026-06'), butce('b2', 'Boya', 100, '2026-05')] });
    await cevapla(0, yanit([
      ay('2026-06', [], { kategorisiz: { tutar: 1234.5, stokKodu: 2 }, netiBilinmeyenSatir: 3, faturasizGirisSatiri: 4 }), ay('2026-05'),
    ], 7));
    for (const n of [
      '2026-06: kategorisi olmayan ürünlerde ₺1.234,50 alış var; bütçelere girmedi.',
      '2026-06: 3 alış satırının neti okunamadı; harcanana girmedi.',
      '2026-06: 4 stok girişi fatura satırı değil (irsaliye ya da fiş); harcanana girmedi.',
      '7 alış satırının tarihi okunamadı; hiçbir aya girmedi.',
      M.kaynak_notu,
    ]) expect(screen.getByText(n)).toBeTruthy();
    expect(govdeMetni()).not.toContain('2026-05:');
  });
  it('sıfır sayaçta not yazılmaz', async () => {
    await ciz({ butceler: [butce('b1', 'Boya', 100, '2026-06')] });
    await cevapla(0, yanit([ay('2026-06')]));
    expect(govdeMetni()).not.toMatch(/bütçelere girmedi|harcanana girmedi|tarihi okunamadı/);
  });
});

describe('BE5: kayıt', () => {
  it.each([
    ['', '10', '2026-06', M.kategori_secin],
    ['Boya', '10', '', M.ay_secin],
    ['Boya', '', '2026-06', M.butce_pozitif],
    ['Boya', '0', '2026-06', M.butce_pozitif],
    ['Boya', '-3', '2026-06', M.butce_pozitif],
  ])('kategori «%s», tutar «%s», ay «%s» kaydedilmez, nedeni söylenir', async (k, tutar, donem, neden) => {
    await ciz();
    await bas(M.butce_ekle);
    doldur(k, tutar, donem);
    await bas('Kaydet');
    expect(yaz.addDoc).not.toHaveBeenCalled();
    expect(toast).toHaveBeenCalledWith(neden, 'error');
  });
  it('gövdede `spent` yok; kayıttan sonra form kapanır', async () => {
    await ciz();
    await bas(M.butce_ekle);
    doldur('Boya', '1500');
    await bas('Kaydet');
    expect(yaz.addDoc).toHaveBeenCalledTimes(1);
    expect(yaz.addDoc.mock.calls[0][1]).toStrictEqual({ category: 'Boya', allocated: 1500, period: '2026-06', createdAt: 'sunucu-zamani' });
    expect(toast).toHaveBeenCalledWith(M.eklendi, 'success');
    expect(screen.queryByRole('combobox', { name: 'Kategori' })).toBeNull();
  });
  it('aynı kategori + ay ikinci kez eklenmez; düzenlenen kaydın kendisi sayılmaz', async () => {
    await ciz({ butceler: [butce('b1', ' Boya', 100, '2026-06')] });
    await bas(M.butce_ekle);
    doldur('Boya', '10');
    await bas('Kaydet');
    expect(yaz.addDoc).not.toHaveBeenCalled();
    expect(toast).toHaveBeenCalledWith('Bu ay için bu kategoride bütçe var.', 'error');
    await bas('Düzenle');
    gir('Bütçe (₺)', '200');
    await bas('Kaydet');
    expect(yaz.updateDoc).toHaveBeenCalledTimes(1);
    expect(yaz.updateDoc.mock.calls[0][1]).toStrictEqual({ category: 'Boya', allocated: 200, period: '2026-06' });
    expect(toast).toHaveBeenCalledWith(M.guncellendi, 'success');
  });
  it('kayıt sürerken Kaydet kapalı; ikinci tıklama yazmaz', async () => {
    let bitir = () => {};
    yaz.addDoc.mockReturnValue(new Promise<void>(c => { bitir = () => c(); }));
    await ciz();
    await bas(M.butce_ekle);
    doldur('Boya', '10');
    await bas('Kaydet');
    const d = screen.getByRole('button', { name: 'Kaydet' }) as HTMLButtonElement;
    expect(d.disabled).toBe(true);
    fireEvent.click(d);
    expect(yaz.addDoc).toHaveBeenCalledTimes(1);
    bitir();
    await bosalt();
    expect(dugme('Kaydet')).toBeNull();
  });
  it('«Bütçe Ekle» her açılışta temiz form; düzenlemeden kalan kimlik taşınmaz', async () => {
    await ciz({ butceler: [butce('b1', 'Boya', 100, '2026-05')] });
    await bas('Düzenle');
    expect(kategori().value).toBe('Boya');
    await bas(M.butce_ekle);
    await bas(M.butce_ekle);
    expect(kategori().value).toBe('');
    expect((screen.getByLabelText('Bütçe (₺)') as HTMLInputElement).value).toBe('');
    expect((screen.getByLabelText(M.ay) as HTMLInputElement).value).toBe('2026-06');
    doldur('Alçı', '10');
    await bas('Kaydet');
    expect(yaz.addDoc).toHaveBeenCalledTimes(1);
    expect(yaz.updateDoc).not.toHaveBeenCalled();
  });
  it('alt sekmeden çıkınca form kapanır (düzenleme taslağı yeni kayda dönüşmez)', async () => {
    const butceler = [butce('b1', 'Boya', 100, '2026-05')];
    const s = await ciz({ butceler });
    await bas('Düzenle');
    await s.yenile({ butceler, sekme: 'tedarik-risk' });
    await s.yenile({ butceler });
    expect(screen.queryByRole('combobox', { name: 'Kategori' })).toBeNull();
  });
  it('bütçeler yüklenmeden: yükleniyor; boş liste cümlesi ve üst kartlar yok; form kaydetmez', async () => {
    await ciz({ yuklendi: false, butceler: [butce('b1', 'Boya', 100, '2026-06')] });
    expect(screen.getByText('Bütçeler yükleniyor…')).toBeTruthy();
    expect(screen.queryByText(M.bos_liste)).toBeNull();
    expect(ust('butce')).toBeNull();
    await bas(M.butce_ekle);
    doldur('Boya', '10');
    expect((screen.getByRole('button', { name: 'Kaydet' }) as HTMLButtonElement).disabled).toBe(true);
    await bas('Kaydet');
    expect(yaz.addDoc).not.toHaveBeenCalled();
  });
  it('yüklü ve boş liste cümlesi', async () => {
    await ciz();
    expect(screen.getByText(M.bos_liste)).toBeTruthy();
    expect(screen.queryByText('Bütçeler yükleniyor…')).toBeNull();
    expect(ust('butce')).toBeNull();
    expect(durum.istekler).toEqual([]);
  });
  it('silme onay ister; vazgeçilirse silinmez', async () => {
    yaz.confirmDelete.mockResolvedValueOnce(false);
    await ciz({ butceler: [butce('b1', 'Boya', 100, '2026-06')] });
    await bas('Sil');
    expect(yaz.confirmDelete).toHaveBeenCalledWith('Boya · 2026-06', 'tr');
    expect(yaz.deleteDoc).not.toHaveBeenCalled();
    await bas('Sil');
    expect(yaz.deleteDoc).toHaveBeenCalledTimes(1);
  });
  it('düzenlenen kayıt silinince form kapanır', async () => {
    await ciz({ butceler: [butce('b1', 'Boya', 100, '2026-06')] });
    await bas('Düzenle');
    await bas('Sil');
    expect(screen.queryByRole('combobox', { name: 'Kategori' })).toBeNull();
  });

  it('düzenlenen kayıt başka oturumda silinmişse Kaydet yazmaz, uyarır ve formu kapatır', async () => {
    const s = await ciz({ butceler: [butce('b1', 'Boya', 100, '2026-06')] });
    await bas('Düzenle');
    await s.yenile({ butceler: [] });
    await bas('Kaydet');
    expect(yaz.updateDoc).not.toHaveBeenCalled();
    expect(yaz.addDoc).not.toHaveBeenCalled();
    expect(toast).toHaveBeenCalledWith(M.butce_silinmis, 'error');
    expect(screen.queryByRole('combobox', { name: 'Kategori' })).toBeNull();
  });
});

describe('BE6: yetki', () => {
  const BUTCELER = [butce('b1', 'Boya', 100, '2026-06')];
  it.each<[string, boolean, boolean]>([
    ['Admin', true, true], ['Manager', true, true], ['Purchasing', true, false], ['Accounting', false, false],
  ])('%s: ekle/düzenle=%s, sil=%s', async (rol, yazar, siler) => {
    await ciz({ rol, butceler: BUTCELER });
    expect(!!dugme(M.butce_ekle)).toBe(yazar);
    expect(!!dugme('Düzenle')).toBe(yazar);
    expect(!!dugme('Sil')).toBe(siler);
    expect(durum.istekler).toHaveLength(1);
    expect(screen.queryByText(M.yetki_yok)).toBeNull();
  });
  it.each([true, false])('Lojistik (yüklendi=%s): yalnız yetki cümlesi, uç çağrılmaz', async yuklendi => {
    await ciz({ rol: 'Logistics', butceler: BUTCELER, yuklendi });
    expect(screen.getByText('Bütçeleri görme yetkiniz yok.')).toBeTruthy();
    for (const yok of [M.bos_liste, M.yukleniyor, M.kaynak_notu]) expect(screen.queryByText(yok)).toBeNull();
    expect(satir('b1')).toBeNull();
    expect(ust('butce')).toBeNull();
    expect(dugme(M.butce_ekle)).toBeNull();
    expect(durum.istekler).toEqual([]);
  });
  it('İngilizce metin; ekranda emoji yok', async () => {
    await ciz({ dil: 'en', butceler: [butce('b1', 'Boya', 1, '2026-06')] });
    await cevapla(0, yanit([ay('2026-06', [['Boya', 5]])]));
    expect(screen.getByText(SATIN_ALMA_BUTCESI.en.kaynak_notu)).toBeTruthy();
    expect(dugme('Add Budget')).toBeTruthy();
    expect(govdeMetni()).not.toMatch(/\p{Extended_Pictographic}/u);
  });
});

describe('sözlük', () => {
  it('TR ve EN anahtarları aynı', () => {
    expect(Object.keys(SATIN_ALMA_BUTCESI.en)).toEqual(Object.keys(SATIN_ALMA_BUTCESI.tr));
  });
});
