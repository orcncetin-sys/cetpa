// @vitest-environment jsdom
/**
 * InventoryView.maliyetDokumu.test.tsx — Stok ekranındaki «Maliyet dökümü» düğmesi (08.12.2026).
 * Düğme sunucu ucunun kuralıyla (`mikroFaturalar` OKUMA: Yönetici, Müdür, Muhasebe) çizilir; geçemeyen rolde çizilmez, istek atılmaz.
 * Tıklama `GET /api/reports/stok-maliyet-dokumu`'yu çağırır, TEK dosyayı indirir (SK8) ve sonucu ekranda söyler; hata sessiz kalmaz.
 * Bant yalnız VERİYE BAĞLI uyarıları sayar: kalıcı uyarı sayısını sunucu verir (`bilgi.kaliciUyariSayisi`), ekranda sabit yok.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { UserRole } from '../types';
import { useAppStore } from '../store/appStore';
import { isAllowed } from '../lib/rbac';
import { oc } from '../i18n/ortak';
import { paraYaz } from '../utils/currency';

const authFetch = vi.fn();
vi.mock('../services/authFetch', () => ({ authFetch: (...a: unknown[]) => authFetch(...a) }));
vi.mock('../lib/dbClient', async () => ({
  ...(await import('../hooks/useArkaPlanIsi.testDuzenegi')).dbClientSahtesi,
  addDoc: vi.fn(), updateDoc: vi.fn(), deleteDoc: vi.fn(), setDoc: vi.fn(), serverTimestamp: () => 'TS',
  getDocs: vi.fn(() => Promise.resolve({ docs: [], empty: true, size: 0 })), incrementField: vi.fn(),
}));
vi.mock('./MikroPushButton', () => ({ default: () => null }));
vi.mock('../services/auditLog', () => ({ logAudit: vi.fn() }));
const indir = vi.fn();
vi.mock('../utils/stokMaliyetCsv', async (asil) => ({ ...(await asil<typeof import('../utils/stokMaliyetCsv')>()), stokMaliyetDokumuIndir: (...a: unknown[]) => indir(...a) }));

import InventoryView from './InventoryView';

const YOL = '/api/reports/stok-maliyet-dokumu';
const URUN = { id: 'u1', name: 'DYO Boya 15 L', sku: 'DYO-15', category: 'Boya', stockLevel: 3, lowStockThreshold: 10, price: 900, prices: {} };
const DOKUM = {
  success: true, satirlar: [], depolar: [],
  bilgi: { dokumdekiKart: 181, stokDegeriToplami: 1250000.5, uyarilar: ['a', 'b', 'c', 'd'], kaliciUyariSayisi: 3 },
};
const yanit = (govde: unknown, ok = true, status = 200) => Promise.resolve({ ok, status, json: () => Promise.resolve(govde) });
const ciz = (rol: UserRole) => {
  useAppStore.setState({ userRole: rol });
  return render(
    <InventoryView inventory={[URUN] as never} categories={['Boya']} selectedCategory="all" setSelectedCategory={() => {}} currentT={{}} currentLanguage="tr"
      inventoryMovements={[]} warehouses={[]} />,
  );
};
const dugme = () => screen.queryByRole('button', { name: /Maliyet dökümü/ });
const istekler = () => authFetch.mock.calls.filter(c => c[0] === YOL);

beforeEach(() => { authFetch.mockReset(); indir.mockReset(); authFetch.mockImplementation(() => yanit(DOKUM)); });
afterEach(cleanup);

describe('Stok ekranı · Maliyet dökümü düğmesi', () => {
  it('her rolde: düğme ⇔ `mikroFaturalar` okuma kuralı (Yönetici, Müdür, Muhasebe); geçemeyen rolde istek de yok', () => {
    const gecen: string[] = [];
    for (const rol of Object.values(UserRole)) {
      ciz(rol);
      const var_ = dugme() !== null;
      expect(var_, rol).toBe(isAllowed(rol, 'mikroFaturalar', 'read'));
      if (var_) gecen.push(rol);
      cleanup();
    }
    expect(gecen.sort()).toEqual(['Accounting', 'Admin', 'Manager']);
    expect(istekler()).toEqual([]);   // çizmek istek atmaz
  });

  it('tıklama: uç bir kez çağrılır, indirme bir kez çağrılır, sonuç ekranda (kart sayısı, stok değeri, veriye bağlı uyarı sayısı)', async () => {
    ciz(UserRole.Accounting);
    const d = dugme();
    expect(d).not.toBeNull();
    if (d) fireEvent.click(d);
    await waitFor(() => expect(indir).toHaveBeenCalledTimes(1));
    expect(istekler()).toHaveLength(1);
    expect(indir.mock.calls[0][0]).toMatchObject({ bilgi: { dokumdekiKart: 181 } });
    expect(indir.mock.calls[0][1]).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    const bant = await screen.findByText(/Maliyet dökümü indirildi/);
    expect(bant.textContent).toContain('181 kart');
    expect(bant.textContent).toContain('1.250.000,50');
    expect(bant.textContent).toContain('1 uyarı dosyanın başındaki «Bilgi» bölümünde');
    expect(bant.textContent).not.toContain('iki dosya');
  });

  it('sunucu hatası sessiz kalmaz: hata metni ekranda, dosya İNDİRİLMEZ', async () => {
    authFetch.mockImplementation(() => yanit({ success: false, error: 'Stok maliyet dökümü üretilemedi.' }, false, 500));
    ciz(UserRole.Admin);
    const d = dugme(); if (d) fireEvent.click(d);
    expect((await screen.findByText(/Maliyet dökümü alınamadı/)).textContent).toContain('Stok maliyet dökümü üretilemedi.');
    expect(indir).not.toHaveBeenCalled();
  });

  it('biçimi tutmayan 200 yanıtı döküm sayılmaz (boş dosya indirilmez); ağ hatası da söylenir', async () => {
    authFetch.mockImplementation(() => yanit({ success: true }));
    ciz(UserRole.Manager);
    let d = dugme(); if (d) fireEvent.click(d);
    expect(await screen.findByText(/Maliyet dökümü alınamadı: HTTP 200/)).not.toBeNull();
    expect(indir).not.toHaveBeenCalled();
    cleanup();
    authFetch.mockImplementation(() => Promise.reject(new Error('ağ')));
    ciz(UserRole.Manager);
    d = dugme(); if (d) fireEvent.click(d);
    expect(await screen.findByText('Maliyet dökümü alınamadı: sunucuya ulaşılamadı.')).not.toBeNull();
  });
});

describe('Stok ekranı · Maliyet dökümü düğmesi · çift tıklama ve uyarı sayısı', () => {
  it('art arda iki tıklama: TEK istek, TEK indirme; istek sürerken düğme kapalı', async () => {
    let coz: (v: unknown) => void = () => {};
    authFetch.mockImplementation((yol: unknown) => (yol === YOL ? new Promise(r => { coz = r; }) : yanit(DOKUM)));
    ciz(UserRole.Accounting);
    const d = dugme() as HTMLButtonElement;
    fireEvent.click(d); fireEvent.click(d);
    expect(istekler()).toHaveLength(1);
    expect(d.disabled).toBe(true);
    coz(await yanit(DOKUM));
    await waitFor(() => expect(indir).toHaveBeenCalledTimes(1));
    expect(istekler()).toHaveLength(1);
  });

  it('yalnız kalıcı uyarılar varken bantta uyarı sayısı YAZILMAZ («0 uyarı» yok); sayı kalıcıları DÜŞEREK verilir', async () => {
    authFetch.mockImplementation(() => yanit({ ...DOKUM, bilgi: { ...DOKUM.bilgi, uyarilar: ['a', 'b', 'c'] } }));
    ciz(UserRole.Accounting);
    let d = dugme(); if (d) fireEvent.click(d);
    expect((await screen.findByText(/Maliyet dökümü indirildi/)).textContent).not.toContain('uyarı');
    cleanup();
    authFetch.mockImplementation(() => yanit({ ...DOKUM, bilgi: { ...DOKUM.bilgi, uyarilar: ['a', 'b', 'c', 'd', 'e', 'f', 'g'] } }));
    ciz(UserRole.Accounting);
    d = dugme(); if (d) fireEvent.click(d);
    expect((await screen.findByText(/Maliyet dökümü indirildi/)).textContent).toContain(' · 4 uyarı dosyanın başındaki «Bilgi» bölümünde');
  });
});

// ── Sayım listesi (SK17, SK18) ──────────────────────────────────────────────
const satir = (kod: string, ek: Record<string, unknown> = {}) => ({
  kod, ad: `${kod} adı`, birim: 'ADET', miktar: -2, sayim: ['negatif-stok'], kartParaBirimi: null, kartMaliyeti: null, ...ek,
});
const dovizli = (kod: string, pb: string, ek: Record<string, unknown> = {}) =>
  satir(kod, { miktar: 4, sayim: ['dovizli-maliyet'], kartParaBirimi: pb, kartMaliyeti: 500, ...ek });
const sayimli = (satirlar: unknown[], uyarilar = DOKUM.bilgi.uyarilar) => ({ ...DOKUM, satirlar, bilgi: { ...DOKUM.bilgi, uyarilar } });
const tikla = () => { const d = dugme(); expect(d).not.toBeNull(); if (d) fireEvent.click(d); };
const serit = () => screen.findByText(/Maliyet dökümü indirildi/);
const liste = () => screen.queryByRole('list', { name: 'Sayılacak kartlar' });
/** Liste bloğu: başlık + liste + «… ve N kart daha» (şeridin metin satırı bunun DIŞINDA). */
const listeKutusu = () => liste()?.parentElement ?? null;
const satirlar = () => [...(liste()?.querySelectorAll('li') ?? [])].map(li => li.textContent ?? '');
const listeyiAc = async (s: unknown[], rol = UserRole.Accounting) => {
  authFetch.mockImplementation(() => yanit(sayimli(s)));
  const sonuc = ciz(rol);
  tikla();
  await serit();
  return sonuc;
};

describe('Stok ekranı · sayılacak kartlar listesi', () => {
  it('sayım satırı olan yanıt: şeridin EN SONUNA ek, altında kod, ad, miktar ve neden; yeni istek yok', async () => {
    await listeyiAc([
      satir('EKSI-1'),
      satir('TEMIZ-1', { miktar: 5, sayim: [] }),
      dovizli('DOV-1', 'USD', { birim: '' }),
      dovizli('CIFT-1', 'EUR', { miktar: -3, sayim: ['negatif-stok', 'dovizli-maliyet'] }),
    ]);
    expect((await serit()).textContent).toContain('1 uyarı dosyanın başındaki «Bilgi» bölümünde · sayılacak 3 kart');
    expect((await serit()).textContent?.endsWith(' · sayılacak 3 kart')).toBe(true);
    expect(screen.getByText('Sayılacak kartlar')).not.toBeNull();
    const s = satirlar();
    expect(s).toHaveLength(3);
    expect(s[0]).toContain('EKSI-1');
    expect(s[0]).toContain('EKSI-1 adı');
    expect(s[0]).toContain('-2 ADET');
    expect(s[0]).toContain('negatif stok');
    expect(s[0]).not.toContain('dövizli');
    expect(s[1]).toContain('CIFT-1');
    expect(s[1]).toContain('negatif stok · dövizli maliyet');
    expect(s[2]).toContain('DOV-1');
    expect(s[2]).toContain('dövizli maliyet');
    expect(s[2]).not.toContain('ADET');
    expect(listeKutusu()?.textContent).not.toContain('TEMIZ-1');
    expect(listeKutusu()?.textContent).not.toContain('kart daha');
    expect(istekler()).toHaveLength(1);
    expect(indir).toHaveBeenCalledTimes(1);
  });

  it('sıra: önce negatif stoklular, sonra yalnız dövizliler; grup içinde dökümdeki sıra; aynı kodlu iki kart iki satır', async () => {
    await listeyiAc([dovizli('D-2', 'USD'), satir('N-2'), dovizli('D-1', 'USD'), satir('N-1'), satir('N-1', { ad: 'ikinci kart' })]);
    expect(satirlar().map(m => ['N-2', 'N-1', 'D-2', 'D-1'].find(k => m.startsWith(k)))).toEqual(['N-2', 'N-1', 'N-1', 'D-2', 'D-1']);
    expect(satirlar()[2]).toContain('ikinci kart');
  });

  it('en çok 50 satır; fazlası tek cümle, şeritteki sayı hepsini söyler', async () => {
    await listeyiAc(Array.from({ length: 51 }, (_, i) => satir(`K-${i + 1}`)));
    expect(satirlar()).toHaveLength(50);
    expect(listeKutusu()?.textContent).toContain('… ve 1 kart daha: dosyadaki «Sayım» sütunu');
    expect((await serit()).textContent).toContain('sayılacak 51 kart');
  });

  it('USD kartta liste satırında `$` var, `₺` yok', async () => {
    await listeyiAc([dovizli('DOV-1', 'USD')]);
    expect(satirlar()[0]).toContain(paraYaz(500, { birim: 'USD' }));
    expect(satirlar()[0]).toContain('$');
    expect(listeKutusu()?.textContent).not.toContain('₺');
  });

  it('tanınmayan para birimi metni olduğu gibi yazılır (`TL`, küçük harfli `try`): `₺` basılmaz', async () => {
    await listeyiAc([dovizli('DOV-TL', 'TL'), dovizli('DOV-TRY', 'try')]);
    expect(satirlar()[0]).toContain('500 TL');
    expect(satirlar()[1]).toContain('500 try');
    expect(listeKutusu()?.textContent).not.toContain('₺');
  });

  it('para birimi listesi büyük / küçük harfe duyarlıdır: küçük harfli `usd` sembol almaz, metin olduğu gibi yazılır', async () => {
    await listeyiAc([dovizli('DOV-usd', 'usd')]);
    expect(satirlar()[0]).toContain('500 usd');
    expect(satirlar()[0]).not.toContain('$');
  });

  it('aynı kodlu iki kart: iki satır çizilir ve çizim anahtar uyarısı vermez', async () => {
    const hata = vi.spyOn(console, 'error').mockImplementation(() => {});
    await listeyiAc([satir('AYNI'), satir('AYNI', { ad: 'ikinci kart' })]);
    expect(satirlar()).toHaveLength(2);
    expect(hata.mock.calls.filter(c => String(c[0]).includes('same key'))).toEqual([]);
    hata.mockRestore();
  });

  it('miktarı okunamayan dövizli kart `—` ile, dövizli grubunda', async () => {
    await listeyiAc([dovizli('DOV-YOK', 'USD', { miktar: null }), satir('N-1')]);
    expect(satirlar()[0]).toContain('N-1');
    expect(satirlar()[1]).toContain('DOV-YOK');
    expect(satirlar()[1]).toContain('— ADET');
    expect(satirlar()[1]).not.toContain('negatif');
  });

  it('sayım satırı yokken (boş dizi ya da alanı olmayan yanıt) liste çizilmez, şerit eski metinle aynı', async () => {
    await listeyiAc([satir('TEMIZ-1', { sayim: [] }), { kod: 'ESKI-1', ad: 'eski yanıt', birim: 'ADET', miktar: -1 }]);
    expect(liste()).toBeNull();
    expect((await serit()).textContent).toBe('Maliyet dökümü indirildi: 181 kart · stok değeri ₺1.250.000,50 (KDV hariç) · 1 uyarı dosyanın başındaki «Bilgi» bölümünde');
    expect(screen.queryByText('Sayılacak kartlar')).toBeNull();
  });

  it('şerit kapatılınca liste de kaybolur', async () => {
    await listeyiAc([satir('EKSI-1')]);
    const kapat = (await serit()).parentElement?.querySelector('button');
    expect(kapat).not.toBeNull();
    if (kapat) fireEvent.click(kapat);
    expect(screen.queryByText(/Maliyet dökümü indirildi/)).toBeNull();
    expect(liste()).toBeNull();
  });

  it('listeden sonra ikinci döküm hata verince liste yok', async () => {
    await listeyiAc([satir('EKSI-1')]);
    expect(liste()).not.toBeNull();
    authFetch.mockImplementation(() => yanit({ success: false, error: 'olmadı' }, false, 500));
    tikla();
    expect(await screen.findByText('Maliyet dökümü alınamadı: olmadı')).not.toBeNull();
    expect(liste()).toBeNull();
  });

  it('listeden sonra CSV içe aktarma şeridi yazınca liste yok', async () => {
    // CSV yüklemesi `inventory` yazma ister (CS4): Muhasebe'de girdi çizilmez, bu yüzden Müdür.
    const { container } = await listeyiAc([satir('EKSI-1')], UserRole.Manager);
    expect(liste()).not.toBeNull();
    const girdi = container.querySelector('input[type="file"]');
    expect(girdi).not.toBeNull();
    if (girdi) fireEvent.change(girdi, { target: { files: [new File(['sku,name\n,Deneme\n'], 'a.csv', { type: 'text/csv' })] } });
    fireEvent.click(await screen.findByRole('button', { name: oc('tr').ice_aktar }));
    expect(await screen.findByText('0 kart güncellendi, 0 kart eklendi, 1 satır atlandı')).not.toBeNull();
    expect(liste()).toBeNull();
  });

  it('liste çizildikten sonra rol Satış yapılınca liste kaybolur', async () => {
    await listeyiAc([satir('EKSI-1')]);
    expect(liste()).not.toBeNull();
    act(() => { useAppStore.setState({ userRole: UserRole.Sales }); });
    expect(liste()).toBeNull();
  });
});
