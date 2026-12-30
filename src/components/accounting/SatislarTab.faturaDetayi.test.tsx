/**
 * SatislarTab.faturaDetayi.test.tsx — Satışlar satırından Fatura Detayı (şartname «Muhasebe · … Satışlar satırından Fatura
 * Detayı» ST1, ST2, ST5, ST6): sekmenin kendi davranışı (tıklanabilirlik, ipucu, ayrıntı listesinin tıklama alanı, tarih).
 * Gerçek `AccountingModule` bağlantısı `AccountingModule.satisFatura.test.tsx`'te. Veri uydurmadır.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, cleanup, fireEvent, screen } from '@testing-library/react';
import SatislarTab from './SatislarTab';
import { ac } from '../../i18n/accounting';
import { satisKayitlari, satisKpi } from '../../utils/muhasebe/satislar';
import type { MikroFaturaDetayVerisi } from '../MikroFaturaDetay';
import type { MikroFatura } from '../../hooks/useMikroFaturalar';
import type { Order } from '../../types';

vi.mock('../../lib/dbClient', async () => (await import('../../hooks/useArkaPlanIsi.testDuzenegi')).dbClientSahtesi);

afterEach(() => cleanup());
const bos = () => {};
const IPUCU = ac('tr').detay_ve_xml_pdf_icin_tiklayin;

const fatura = (id: string, faturaNo: string, tarih: string): MikroFatura & { musteri: string } => ({
  id, faturaNo, tarih, musteri: 'Örnek Cari', cariKod: 'ORNEK-CARI-1', tutar: 100, kdv: 20, matrah: 80, seri: '',
  faturasiz: false, oran: 20, oranKarma: false, yon: 'giden', evrakTuru: 'satis', iade: false, ebelgeTuru: -1, subeNo: 0, belgeNo: `BELGE-${faturaNo}`,
});
const siparis = (id: string, ad: string, ek: Partial<Order> = {}) =>
  ({ id, customerName: ad, totalPrice: 50, status: 'Delivered', faturali: true, ...ek } as Order);

const F1 = fatura('f1', '101', '2026-04-02');
const ESLESEN = siparis('s1', 'Eşleşen Sipariş', { createdAt: '2026-03-05T09:00:00Z' });
const ESLESMEYEN = siparis('s2', 'Eşleşmeyen Sipariş', { syncedAt: '2026-02-07T09:00:00Z' });
const TARIHSIZ = siparis('s3', 'Tarihsiz Sipariş');
const PENCERE = { ...F1, musteri: 'Aranan Ad' } as unknown as MikroFaturaDetayVerisi;

const ciz = (ek: { onFaturaAc?: (f: MikroFaturaDetayVerisi) => void; bagli?: boolean } = {}) => {
  const orders = [ESLESEN, ESLESMEYEN, TARIHSIZ];
  const mikro = [F1];
  const setDrillDown = vi.fn();
  const siparisFaturasi = ek.bagli === false ? undefined : (o: unknown) => (o === ESLESEN ? PENCERE : null);
  const c = render(<SatislarTab
    t={ac('tr')} currentLanguage="tr" satisKayitlari={satisKayitlari(orders, mikro, true)}
    setDrillDown={setDrillDown} formatConv={n => String(n)} kpiCurrency="TRY" setKpiCurrency={bos}
    satisKaynak="hepsi" setSatisKaynak={bos} satisOzet={satisKpi(orders, mikro, true)} mikroDahil
    mikroSatisSatirlari={mikro} satisCiftSayim={null}
    satisSearch="" setSatisSearch={bos} satisYil="2026" setSatisYil={bos}
    satisSortKey="date" satisSortDir="desc" toggleSatisSort={bos} displayedSatis={orders}
    siparisFaturasi={siparisFaturasi} onFaturaAc={ek.onFaturaAc}
  />).container;
  return { c, setDrillDown };
};
const satir = (c: HTMLElement, metin: string) =>
  Array.from(c.querySelectorAll('tbody tr')).find(tr => tr.textContent?.includes(metin)) as HTMLTableRowElement;
type Liste = { rows: { label: string; sub?: string; onClick?: () => void }[] };
const liste = (setDrillDown: ReturnType<typeof vi.fn>, kart: string): Liste => {
  fireEvent.click(screen.getByText(kart).closest('.apple-card') as HTMLElement);
  return setDrillDown.mock.calls.at(-1)?.[0] as Liste;
};
const KARTLAR = ['Toplam Sipariş', /Faturalı \/ Faturasız/, /^Faturalı Ciro/, /Ortalama Sipariş/] as const;

describe('SatislarTab · satırdan Fatura Detayı (ST1, ST2)', () => {
  it('Mikro satırı: Faturalar sekmesiyle aynı alanlar; ipucu ve imleç', () => {
    const ac_ = vi.fn();
    const { c } = ciz({ onFaturaAc: ac_ });
    const tr = satir(c, 'MİKRO');
    expect(tr.getAttribute('title')).toBe(IPUCU);
    expect(tr.className).toContain('cursor-pointer');
    fireEvent.click(tr);
    expect(ac_).toHaveBeenCalledExactlyOnceWith({ ...F1, uuid: F1.uuid, belgeNo: F1.belgeNo });
  });
  it('Cetpa satırı: eşleşen açar; eşleşmeyen tıklanamaz (ipucu ve imleç yok)', () => {
    const ac_ = vi.fn();
    const { c } = ciz({ onFaturaAc: ac_ });
    const yok = satir(c, 'Eşleşmeyen Sipariş');
    expect(yok.getAttribute('title')).toBeNull();
    expect(yok.className).not.toContain('cursor-pointer');
    fireEvent.click(yok);
    expect(ac_).not.toHaveBeenCalled();
    const var_ = satir(c, 'Eşleşen Sipariş');
    expect(var_.getAttribute('title')).toBe(IPUCU);
    expect(var_.className).toContain('cursor-pointer');
    fireEvent.click(var_);
    expect(ac_).toHaveBeenCalledExactlyOnceWith(PENCERE);
  });
  it('prop\'suz çizimde hiçbir satır ve hiçbir ayrıntı satırı tıklanmaz', () => {
    for (const ek of [{ bagli: false }, {}]) {
      const { c, setDrillDown } = ciz(ek);
      for (const tr of Array.from(c.querySelectorAll('tbody tr'))) {
        expect(tr.getAttribute('title')).toBeNull();
        expect(tr.className).not.toContain('cursor-pointer');
      }
      for (const kart of KARTLAR) expect(liste(setDrillDown, kart as string).rows.every(r => r.onClick === undefined)).toBe(true);
      cleanup();
    }
  });
});

describe('SatislarTab · ayrıntı listelerinin tıklama alanı (ST5)', () => {
  it('dört listede Mikro kaydı kendi faturasını, eşleşen sipariş bulunan faturayı açar; eşleşmeyen satırda alan yok', () => {
    const ac_ = vi.fn();
    const { setDrillDown } = ciz({ onFaturaAc: ac_ });
    for (const kart of KARTLAR) {
      const rows = liste(setDrillDown, kart as string).rows;
      expect(rows.map(r => r.onClick !== undefined)).toEqual([true, false, false, true]);
      ac_.mockClear();
      rows[3].onClick?.();
      expect(ac_).toHaveBeenLastCalledWith({ ...F1, uuid: F1.uuid, belgeNo: F1.belgeNo });
      rows[0].onClick?.();
      expect(ac_).toHaveBeenLastCalledWith(PENCERE);
    }
  });
  it('kırılım listeleri (müşteri bazlı ciro, KDV oranları) tıklanmaz', () => {
    const { setDrillDown } = ciz({ onFaturaAc: vi.fn() });
    for (const kart of [/^Toplam Ciro/, /^Toplam KDV/]) {
      expect(liste(setDrillDown, kart as unknown as string).rows.every(r => r.onClick === undefined)).toBe(true);
    }
  });
});

describe('SatislarTab · tarih (ST6)', () => {
  it('tablo: yalnız oluşturma tarihi olan siparişte tarih görünür; Shopify alanı bugünkü gibi; tarihsiz «—»', () => {
    const { c } = ciz();
    const hucre = (ad: string) => satir(c, ad).children[1].textContent;
    expect(hucre('Eşleşen Sipariş')).toBe('05.03.2026');
    expect(hucre('Eşleşmeyen Sipariş')).toBe('07.02.2026');
    expect(hucre('Tarihsiz Sipariş')).toBe('—');
  });
  it('ayrıntı listesi: sipariş ve Mikro kaydının alt satırında tarih; tarihsiz kayıtta boş', () => {
    const { setDrillDown } = ciz();
    for (const kart of ['Toplam Sipariş', /Faturalı \/ Faturasız/]) {
      expect(liste(setDrillDown, kart as string).rows.map(r => r.sub)).toEqual(['05.03.2026', '07.02.2026', '', '02.04.2026']);
    }
  });
});
