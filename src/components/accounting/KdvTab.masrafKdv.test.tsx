/**
 * KdvTab.masrafKdv.test.tsx: «Masraf ve hizmet faturalarının KDV'si» kartı (şartname «masraf-kdv» MK5b). Her hâlde metin (TR + EN),
 * üç kartın tutarı değişmez, döküm penceresi. Veri uydurmadır.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, cleanup, fireEvent } from '@testing-library/react';
import KdvTab from './KdvTab';
import { ac } from '../../i18n/accounting';
import { kdvDonemi } from '../../utils/muhasebe/kdvBeyan';
import type { MasrafKdvDurumu } from '../../utils/muhasebe/masrafKdvGorunumu';
import type { MasrafKdvYaniti } from '../../services/masrafKdvIstemcisi';
import type { JournalEntry } from '../../types';

vi.mock('../../lib/dbClient', async () => (await import('../../hooks/useArkaPlanIsi.testDuzenegi')).dbClientSahtesi);
afterEach(() => cleanup());

const bos = () => {};
const t3 = (toplam: number, bilinen = 1, bilinmeyen = 0) => ({ toplam, bilinen, bilinmeyen });
const yanit = (y: Partial<MasrafKdvYaniti> = {}): MasrafKdvDurumu => ({
  tur: 'veri',
  veri: {
    kdv: t3(300, 3), adet: 3, alanYok: 0, tarihsiz: 0, ayna: { cariHareketSayisi: 9 },
    kirilim: [
      { tur: 3, kod: 'H-1', adet: 1, kdv: t3(100) },
      { tur: 5, kod: 'M-1', adet: 1, kdv: t3(200) },
      { tur: null, kod: 'kodsuz', adet: 1, kdv: t3(0, 0, 1) },
    ],
    ...y,
  },
});

function ciz(masrafKdv: MasrafKdvDurumu, { dil = 'tr' as 'tr' | 'en', odenecek = 1000, setDrillDown = bos as (d: unknown) => void } = {}) {
  const kdvDonem = kdvDonemi([] as JournalEntry[], [], 2026, 3);
  const { container } = render(<KdvTab
    t={ac(dil)} currentLanguage={dil} MONTHS={['Ocak', 'Şubat', 'Mart']} kdvMonth={3} setKdvMonth={bos} kdvYear={2026} setKdvYear={bos}
    hesaplananKDV={1500} indirilecekKDV={500} odenecekKDV={odenecek} kdvDonem={kdvDonem} setDrillDown={setDrillDown}
    journalEntries={[]} mikroFaturalar={[]} orders={[]} cariAdlari={new Map()} onFaturaAc={bos}
    kdvSearch="" setKdvSearch={bos} kdvSortBy="ay" kdvSortDir2="asc" setKdvSortBy={bos} setKdvSortDir2={bos}
    kdvOranBreakdown={{}} downloadVatDeclaration={bos} downloadVatDeclarationCSV={bos} masrafKdv={masrafKdv}
  />);
  return { container, kart: container.querySelector<HTMLElement>('[data-masraf-kdv]') };
}
const metni = (d: MasrafKdvDurumu, o?: Parameters<typeof ciz>[1]) => { cleanup(); return ciz(d, o).kart?.textContent ?? ''; };

describe('KdvTab: masraf KDV kartı', () => {
  it('kapalı: kart yok', () => {
    expect(ciz({ tur: 'kapali' }).kart).toBeNull();
  });
  it('kart üç kartın altında, oran tablosunun üstünde; tıklanır kart sınıfı taşımaz', () => {
    const { container, kart } = ciz(yanit());
    expect(kart?.previousElementSibling?.className).toContain('grid-cols-1');
    expect(kart?.nextElementSibling?.textContent).toContain(ac('tr').vatBreakdown);
    expect(kart?.className).toBe('bg-white rounded-2xl shadow-sm border border-gray-100 p-4 flex flex-col sm:flex-row sm:justify-between gap-3');
    expect(container.querySelector('button[data-masraf-kdv]')).toBeNull();
  });
  it('veri TR / EN: başlık, açıklama, tutar, ikinci satır', () => {
    const tr = metni(yanit());
    for (const b of ["Masraf ve hizmet faturalarının KDV'si", '3 fatura. Yukarıdaki toplamlara ayrıca eklenmedi; hangisinin indirileceğine muhasebeci karar verir.',
      '₺300,00', 'Hepsi indirilirse ödenecek KDV', '₺700,00']) expect(tr).toContain(b);
    const en = metni(yanit(), { dil: 'en' });
    for (const b of ['VAT on expense and service invoices', '3 invoices. Not added to the totals above; the accountant decides which are deductible.',
      'VAT payable if all is deducted']) expect(en).toContain(b);
    expect(en).not.toMatch(/fatura|Hepsi/);
  });
  it('eksi sonuç: devreden + mutlak değer; 0 → ödenecek; bilinmiyor → «—»', () => {
    const eksi = metni(yanit(), { odenecek: 100 });
    expect(eksi).toContain('Hepsi indirilirse devreden KDV₺200,00');
    expect(eksi).not.toContain('-₺');
    expect(metni(yanit(), { odenecek: 100, dil: 'en' })).toContain('VAT carried forward if all is deducted');
    expect(metni(yanit(), { odenecek: 300 })).toContain('Hepsi indirilirse ödenecek KDV₺0,00');
    expect(metni(yanit(), { odenecek: NaN })).toContain('Hepsi indirilirse ödenecek KDV—');
  });
  it.each<[string, MasrafKdvDurumu, string, string, string]>([
    ['yukleniyor', { tur: 'yukleniyor' }, '—', "Masraf faturalarının KDV'si hesaplanıyor.", 'Calculating VAT on expense invoices.'],
    ['hata', { tur: 'hata' }, '—', "Masraf faturalarının KDV'si alınamadı.", 'VAT on expense invoices could not be loaded.'],
    ['aynaBos', yanit({ ayna: { cariHareketSayisi: 0 } }), '—', 'Mikro cari hareketleri henüz gelmedi.', 'Mikro account movements have not arrived yet.'],
    ['kayitYok', yanit({ adet: 0, kdv: t3(0, 0), kirilim: [] }), '₺0,00', 'Bu dönemde masraf ya da hizmet faturası yok.', 'No expense or service invoices in this period.'],
    ['alanBekleniyor', yanit({ alanYok: 3, kdv: t3(0, 0, 3) }), '—', "KDV tutarları Mikro'dan henüz gelmedi; ilk aktarımdan sonra görünür.", 'VAT amounts have not arrived from Mikro yet; they appear after the first import.'],
  ])('%s: not açıklamanın yerinde, tutar düz metin, ikinci satır yok', (_hal, durum, tutar, tr, en) => {
    const { kart } = ciz(durum);
    expect(kart?.textContent).toContain(tr);
    expect(kart?.querySelector('[data-masraf-kdv-tutar]')?.textContent).toBe(tutar);
    expect(kart?.querySelector('button')).toBeNull();
    expect(kart?.textContent).not.toMatch(/Hepsi indirilirse|fatura\. Yukarıdaki/);
    expect(metni(durum, { dil: 'en' })).toContain(en);
  });
  it('veri hâlinde notlar açıklamanın altında ayrı satır', () => {
    const { kart } = ciz(yanit({ kdv: t3(300, 2, 1), tarihsiz: 2 }));
    expect([...kart!.querySelectorAll('p')].map(p => p.textContent).slice(1)).toEqual([
      "1 faturanın KDV'si bilinmiyor.", '2 masraf faturasının tarihi okunamadı, hiçbir döneme girmedi.',
    ]);
  });
  it('üç kartın metni masraf verisi gelince DEĞİŞMEZ', () => {
    const uc = (d: MasrafKdvDurumu) => { cleanup(); return ciz(d).container.querySelector('.grid')?.textContent; };
    expect(uc(yanit())).toBe(uc({ tur: 'kapali' }));
  });
  it.each<['tr' | 'en', string[]]>([
    ['tr', ['Hizmet · 1 fatura', 'Masraf · 1 fatura', 'Diğer · 1 fatura']],
    ['en', ['Service · 1 invoice', 'Expense · 1 invoice', 'Other · 1 invoice']],
  ])('döküm penceresi (%s): kart, tür ve fatura sayısı, KDV; toplam karttaki tutar', (dil, altlar) => {
    const setDrillDown = vi.fn();
    const { kart } = ciz(yanit(), { dil, setDrillDown });
    fireEvent.click(kart!.querySelector('button')!);
    expect(setDrillDown).toHaveBeenCalledWith({
      title: ac(dil).masraf_kdv_baslik,
      rows: [
        { label: 'H-1', sub: altlar[0], value: '₺100,00' },
        { label: 'M-1', sub: altlar[1], value: '₺200,00' },
        { label: 'kodsuz', sub: altlar[2], value: '—' },
      ],
      total: '₺300,00',
    });
  });
});
