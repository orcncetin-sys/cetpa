/**
 * KdvTab.ozetYil.test.tsx: KDV sekmesinin «Satış özeti» kartı (KG4), «Kayıt» sütunu, ay ay tablosu (KG5) ve pencerenin fatura
 * satırları (KG3) — GERÇEK `KdvTab`, GERÇEK `kdvDonemi`. Sahte olan yalnız veri istemcisi. Veri uydurmadır.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, cleanup, fireEvent } from '@testing-library/react';
import { useState } from 'react';
import KdvTab from './KdvTab';
import { ac } from '../../i18n/accounting';
import { kdvDonemi } from '../../utils/muhasebe/kdvBeyan';
import { ekranTutari } from '../../utils/para';
import { mapMikroFatura, type MikroFatura } from '../../hooks/useMikroFaturalar';
import type { JournalEntry, Order } from '../../types';

vi.mock('../../lib/dbClient', async () => (await import('../../hooks/useArkaPlanIsi.testDuzenegi')).dbClientSahtesi);
afterEach(() => cleanup());

const bos = () => {};
const AYLAR = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];
const YIL = 2026;
const gun = (ay: number) => `${YIL}-${String(ay).padStart(2, '0')}-10`;
/** Ham doküman gerçek okuyucudan geçer; `matrah` / `kdv` null → NaN (bilinmiyor). */
const fatura = (id: string, ay: number, matrah: number | null, kdv: number | null, ek: Record<string, unknown> = {}): MikroFatura =>
  mapMikroFatura(id, { cha_tip: 0, cha_evrakno_seri: '', cha_evrakno_sira: id, cha_tarihi: gun(ay), cha_kod: 'ORNEK-1',
    cha_meblag: matrah !== null && kdv !== null ? matrah + kdv : 100, matrah, kdvTutari: kdv, vergiPntr: 4, oranSayisi: 1, ...ek });
const fis = (id: string, ay: number, veri: Partial<JournalEntry>) => ({ id, date: gun(ay), aciklama: id, borc: 0, alacak: 0, ...veri }) as JournalEntry;

interface Secenek { faturalar?: MikroFatura[]; fisler?: JournalEntry[]; siparisler?: Order[]; dil?: 'tr' | 'en'; ay?: number; yil?: number }
function Duzenek({ faturalar = [], fisler = [], siparisler = [], dil = 'tr', ay: ilkAy = 1, yil: ilkYil = YIL, pencere }: Secenek & { pencere: (d: unknown) => void }) {
  const [ay, setAy] = useState(ilkAy);
  const [yil, setYil] = useState(ilkYil);
  const [sirala, setSirala] = useState<'ay' | 'hesaplanan' | 'indirilecek' | 'odenecek' | 'oran' | 'matrah' | 'kdv' | 'adet'>('oran');
  const [yon, setYon] = useState<'asc' | 'desc'>('asc');
  const kdvDonem = kdvDonemi(fisler, faturalar, yil, ay);
  return <KdvTab
    t={ac(dil)} currentLanguage={dil} MONTHS={AYLAR} kdvMonth={ay} setKdvMonth={setAy} kdvYear={yil} setKdvYear={setYil}
    hesaplananKDV={ekranTutari(kdvDonem.hesaplanan)} indirilecekKDV={ekranTutari(kdvDonem.indirilecek)} odenecekKDV={kdvDonem.odenecek}
    kdvDonem={kdvDonem} journalEntries={fisler} mikroFaturalar={faturalar} orders={siparisler}
    cariAdlari={new Map([['ORNEK-1', 'Örnek Cari']])} onFaturaAc={bos}
    setDrillDown={pencere} kdvSearch="" setKdvSearch={bos} kdvSortBy={sirala} kdvSortDir2={yon}
    setKdvSortBy={setSirala} setKdvSortDir2={setYon} kdvOranBreakdown={kdvDonem.oranKirilimi}
    downloadVatDeclaration={bos} downloadVatDeclarationCSV={bos} masrafKdv={{ tur: 'kapali' }} />;
}
function ciz(s: Secenek = {}) {
  const pencere = vi.fn();
  const { container } = render(<Duzenek {...s} pencere={pencere} />);
  const q = (sec: string) => container.querySelector<HTMLElement>(sec);
  return {
    container, pencere, q,
    ozet: () => q('[data-kdv-satis-ozeti]')!.textContent!,
    kutu: (ad: string) => q(`[data-kdv-kutu="${ad}"]`)?.textContent,
    yil: () => q('[data-kdv-yil]'),
    satir: (ay: number | 'toplam') => [...container.querySelectorAll(`[data-kdv-ay="${ay}"] td`)].map(td => td.textContent),
    cubuk: (ad: string) => q(`[data-cubuk="${ad}"]`)!.style.height,
  };
}

describe('KG4 · Satış özeti', () => {
  const iade = () => fatura('iade', 1, 500, 100, { cha_normal_Iade: 1 });

  it('kutular: ciro, matrah, adet, efektif oran; iade ciroya girmez, notu çıkar, KDV\'si Hesaplanan\'da kalır', () => {
    const r = ciz({ faturalar: [fatura('a', 1, 1000, 200), iade()] });
    expect(r.kutu('ciro')).toBe('Ciro (KDV dâhil)₺1.200,00');
    expect(r.kutu('matrah')).toBe('Matrah₺1.000,00');
    expect(r.kutu('adet')).toBe('Fatura sayısı1');
    expect(r.kutu('oran')).toBe('Efektif KDV oranı%20,0');
    expect(r.ozet()).toContain("1 iade faturası bu özette yok; KDV'si Hesaplanan KDV'dedir.");
    expect(r.ozet()).toContain('Mikro satış faturaları ve faturasız satışlar; yevmiye fişleri katılmaz.');
    expect(r.container.textContent).toContain('Hesaplanan KDV₺300,00');
  });
  it('seri Q iade: iade notu ÇIKMAZ (faturasız notunda)', () => {
    const r = ciz({ faturalar: [fatura('a', 1, 1000, 200), fatura('q', 1, 50, 10, { cha_evrakno_seri: 'Q', cha_normal_Iade: 1 })] });
    expect(r.q('[data-kdv-iade-notu]')).toBeNull();
  });
  it('faturasız satır: sipariş + Q matrahı, adet; Q KDV notu; bilinmeyen sayılır', () => {
    const siparis = { id: 's', totalPrice: 40, status: 'Delivered', createdAt: `${gun(1)}T09:00:00Z` } as unknown as Order;
    const r = ciz({ faturalar: [fatura('q', 1, 50, 10, { cha_evrakno_seri: 'Q' })], siparisler: [siparis] });
    expect(r.q('[data-kdv-faturasiz]')?.textContent).toBe('Faturasız / muaf: ₺90,00 · 2 işlem');
    expect(r.ozet()).toContain("faturasız (Q) satırların KDV'si ₺10,00 — KDV toplamına dâhil değil");
    cleanup();
    const eksik = ciz({ siparisler: [siparis, { ...siparis, id: 's2', totalPrice: undefined } as unknown as Order] });
    expect(eksik.q('[data-kdv-faturasiz]')?.textContent).toBe('Faturasız / muaf: ₺40,00 · 2 işlem · 1 kayıt tutarsız');
    expect(eksik.kutu('ciro')).toContain('1 kayıt tutarsız');
  });
  it.each<[string, number | null, number | null, string]>([
    ['bir hane', 1000, 155, '%15,5'], ['matrah 0', 0, 0, '—'], ['matrah bilinmiyor', null, 20, '—'], ['KDV bilinmiyor', 100, null, '—'],
  ])('efektif oran: %s', (_ad, matrah, kdv, beklenen) => {
    const r = ciz({ faturalar: [fatura('a', 1, matrah, kdv)] });
    expect(r.q('[data-kdv-kutu="oran"] p:nth-child(2)')?.textContent).toBe(beklenen);
    if (matrah === null || kdv === null) expect(r.kutu('oran')).toContain('1 kayıt tutarsız');
  });
  it('boş ay: kutu yerine tek satır; iade notu varsa altında kalır', () => {
    const r = ciz({ ay: 2 });
    expect(r.ozet()).toContain('Şubat 2026 döneminde Mikro satış faturası ya da faturasız satış yok.');
    expect(r.q('[data-kdv-kutu]')).toBeNull();
    cleanup();
    const yalnizIade = ciz({ faturalar: [iade()] });
    expect(yalnizIade.ozet()).toContain('Ocak 2026 döneminde Mikro satış faturası ya da faturasız satış yok.');
    expect(yalnizIade.q('[data-kdv-iade-notu]')).not.toBeNull();
  });
});

describe('KG4 · oran tablosunda «Kayıt»', () => {
  it('adet basılır ve sıralanır', () => {
    // %10'un KDV'si %20'ninkinden BÜYÜK: adet sıralaması KDV sıralamasıyla aynı sonucu vermesin.
    const r = ciz({ faturalar: [fatura('a', 1, 100, 20), fatura('b', 1, 100, 20), fatura('c', 1, 1000, 100, { vergiPntr: 3 })] });
    const tablo = () => r.container.querySelector('table')!;
    const satirlar = () => [...tablo().querySelectorAll<HTMLTableRowElement>('tbody tr')].map(tr => [tr.cells[0].textContent, tr.cells[3].textContent]);
    const bas = () => fireEvent.click([...tablo().querySelectorAll('th')].find(th => th.textContent === 'Kayıt')!);
    bas();
    expect(satirlar()).toEqual([['%10', '1'], ['%20', '2']]);
    bas();
    expect(satirlar()).toEqual([['%20', '2'], ['%10', '1']]);
  });
});

describe('KG3 · pencerenin fatura satırları', () => {
  it('bilinmeyen KDV «—», iade «· İade», numarasız «—», carisi adsız → kod', () => {
    const r = ciz({ faturalar: [
      fatura('a', 1, 100, null), fatura('b', 1, 100, 20, { cha_normal_Iade: 1, cha_kod: 'ORNEK-9', cha_evrakno_sira: '' }),
    ] });
    fireEvent.click(r.container.querySelector('.grid button')!);
    expect(r.pencere.mock.calls[0][0].rows.map((x: { label: string; sub: string; value: string }) => [x.label, x.sub, x.value])).toEqual([
      ['a', '10.01.2026 · Örnek Cari', '—'], ['—', '10.01.2026 · ORNEK-9 · İade', '₺20,00'],
    ]);
  });
});

describe('KG5 · ay ay KDV', () => {
  const sip = (ay: number) => fis(`sip${ay}`, ay, { alacakHesap: '391 - Hesaplanan KDV', alacak: 7, fiş: 'SIP-SHP-ORNEK000-KDV' });

  it('satır, toplam ve kova: bilinmeyen; boş ay «—»', () => {
    const r = ciz({ faturalar: [fatura('a', 1, 100, 20), fatura('b', 2, 100, null)] });
    expect(r.satir(1)).toEqual(['Ocak', '₺20,00', '₺0,00', '₺20,00']);
    expect(r.satir(2)).toEqual(['Şubat1 kayıt tutarsız', '—', '₺0,00', '—']);
    expect(r.satir(3)).toEqual(['Mart', '—', '—', '—']);
    expect(r.satir('toplam')).toEqual(['Yıl toplamı1 kayıt tutarsız', '₺20,00', '₺0,00', '—']);
    expect(r.q('[data-kdv-kova="20"]')?.textContent).toBe('%20₺20,001 kayıt tutarsız');
  });
  it('dağılım: oran azalan, «Karma» ve «Bilinmiyor» sonda', () => {
    const r = ciz({ faturalar: [
      fatura('x', 1, 100, 5, { vergiPntr: 9 }), fatura('k', 1, 100, 15, { oranSayisi: 2 }),
      fatura('o', 2, 100, 10, { vergiPntr: 3 }), fatura('y', 3, 100, 20),
    ] });
    expect([...r.container.querySelectorAll('[data-kdv-kova]')].map(k => k.getAttribute('data-kdv-kova'))).toEqual(['20', '10', 'karma', 'bilinmiyor']);
  });
  it('ay düğmesi o ayı seçer (`aria-current`); ölçek İKİ dizinin en büyüğü', () => {
    const r = ciz({ faturalar: [fatura('a', 1, 100, 20), fatura('g', 2, 400, 80, { cha_tip: 1 })] });
    expect(r.cubuk('indirilecek-2')).toBe('100%');
    expect(r.cubuk('hesaplanan-1')).toBe('25%');
    expect(r.cubuk('hesaplanan-3')).toBe('0%');
    expect(r.q('[data-kdv-grafik]')?.getAttribute('aria-hidden')).toBe('true');
    const dugme = (ay: number) => r.q(`[data-kdv-ay="${ay}"] button`)!;
    expect(dugme(1).getAttribute('aria-current')).toBe('true');
    fireEvent.click(dugme(2));
    expect(dugme(2).getAttribute('aria-current')).toBe('true');
    expect(dugme(1).getAttribute('aria-current')).toBeNull();
    expect(r.container.querySelector('select')!.value).toBe('2');
  });
  it('yıl kutusu değişince tablo o yılın kayıtlarından yeniden hesaplanır', () => {
    // Diziler SABİT başvuru olmalı: her çizimde yeni `[]` verilirse `useMemo` bağımlılığı eksik olsa da yeniden hesaplar.
    const r = ciz({ faturalar: [fatura('a', 1, 100, 20)], fisler: [] });
    fireEvent.change(r.q('input[type="number"]')!, { target: { value: String(YIL - 1) } });
    expect(r.yil()?.textContent).toContain(`${YIL - 1} yılında KDV kaydı yok.`);
    expect(r.yil()?.querySelector('table')).toBeNull();
  });
  it('eksi KDV’li ayın çubuğu 0 yüksekliktedir', () => {
    const r = ciz({ faturalar: [fatura('a', 1, 100, 20), fatura('e', 2, -50, -10)] });
    expect(r.cubuk('hesaplanan-1')).toBe('100%');
    expect(r.cubuk('hesaplanan-2')).toBe('0%');
  });
  it('boş yıl: yalnız cümle ve dipnot', () => {
    const r = ciz();
    expect(r.yil()?.textContent).toContain("2026 yılında KDV kaydı yok. Faturalar Mikro'dan çekildi mi?");
    expect(r.yil()?.querySelector('table')).toBeNull();
    expect(r.yil()?.querySelector('[data-kdv-grafik]')).toBeNull();
  });
  it('yalnız Q\'lu yıl boş DEĞİL: ₺0,00 ve Q notu', () => {
    const r = ciz({ faturalar: [fatura('q', 1, 50, 10, { cha_evrakno_seri: 'Q' })] });
    expect(r.satir('toplam')).toEqual(['Yıl toplamı', '₺0,00', '₺0,00', '₺0,00']);
    expect(r.q('[data-faturasiz-notu="kdv-yili"]')?.textContent).toContain('faturasız (Q) dâhil değil · 1 kayıt');
  });
  it('yalnız sipariş fişli yıl boş DEĞİL: ₺0,00 ve fiş notu (dönem satırında da)', () => {
    // Satış faturası başka yılda: fiş dışlanır, bu yılda başka kayıt yok.
    const eski = mapMikroFatura('e', { cha_tip: 0, cha_tarihi: `${YIL - 1}-05-05`, cha_meblag: 120, matrah: 100, kdvTutari: 20 });
    const r = ciz({ faturalar: [eski], fisler: [sip(1)] });
    expect(r.satir(1)).toEqual(['Ocak', '₺0,00', '₺0,00', '₺0,00']);
    const not = "1 sipariş fişi (KDV'si ₺7,00) toplama katılmadı";
    expect(r.q('[data-siparis-fisi-notu="kdv-yili"]')?.textContent).toContain(not);
    expect(r.q('[data-siparis-fisi-notu="kdv-donemi"]')?.textContent).toContain(not);
  });
  it.each([2, 202, 1999, 2101])('yıl %i: kart çizilmez', yil => {
    expect(ciz({ yil }).yil()).toBeNull();
  });
  it('İngilizce: özet ve yıl kartında Türkçe metin kalmaz', () => {
    const r = ciz({ dil: 'en', faturalar: [fatura('a', 1, 100, 20), fatura('i', 1, 50, 10, { cha_normal_Iade: 1 }), fatura('q', 1, 50, 10, { cha_evrakno_seri: 'Q' })],
      fisler: [sip(1)] });
    for (const b of ['Sales summary', 'Revenue (VAT incl.)', 'Tax base', 'Invoices', 'Effective VAT rate', '20.0%', 'Uninvoiced / exempt',
      'VAT of uninvoiced (Q) rows', '1 return invoice is not in this summary']) expect(r.ozet()).toContain(b);
    const yil = r.yil()!.textContent!;
    for (const b of ['2026 VAT by month', 'Payable / carried forward', 'Year total', "Year's VAT by rate", 'order voucher', 'expense and service invoices']) expect(yil).toContain(b);
    expect(r.ozet() + yil.replace(/Ocak|Şubat|Mart|Nisan|Mayıs|Haziran|Temmuz|Ağustos|Eylül|Ekim|Kasım|Aralık|Oca|Şub|Mar|Nis|May|Haz|Tem|Ağu|Eyl|Eki|Kas|Ara/g, ''))
      .not.toMatch(/[çğışöüÇĞİŞÖÜ]|kayıt|fatura/);
  });
});
