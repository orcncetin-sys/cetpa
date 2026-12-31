// @vitest-environment jsdom
/** Şartname «siparis-kar» SK6 / SK10: kalem tablosundaki maliyet ve kâr. Fikstürler uydurmadır. */
import { describe, it, expect, afterEach } from 'vitest';
import { render, cleanup } from '@testing-library/react';
import MikroSiparisKalemleri from './MikroSiparisKalemleri';
import { kayitliKalemTablosu, mikroKalemTablosu, type KayitliMikroKalem } from '../../services/mikroFaturaKalemleri';
import type { SiparisFaturaKari, SiparisKarSatiri } from '../../server/rapor/siparisKarlari';
import type { MikroKar } from '../../utils/siparisler/siparisFifoKari';

afterEach(cleanup);

const kalem = (sku: string, adet: number, net: number): KayitliMikroKalem =>
  ({ sku, name: `Ürün ${sku}`, quantity: adet, brutTutar: net, iskonto: 0, netTutar: net, kdv: net / 5, masraf: 0, netKaynagi: 'satir' });
const s = (stokKodu: string, miktar: number, net: number, maliyet: number | null, ek: Partial<SiparisKarSatiri> = {}): SiparisKarSatiri =>
  ({ stokKodu, miktar, net, masraf: 0, maliyet, neden: maliyet === null ? 'alisYetmiyor' : null, ...ek });
const fatura = (satirlar: SiparisKarSatiri[], ek: Partial<SiparisFaturaKari> = {}): SiparisFaturaKari => {
  const topla = (x: (number | null)[]) => x.reduce<number | null>((t, v) => (t === null || v === null ? null : t + v), 0);
  return {
    yil: 2026, seri: '', sira: '7', satirlar, net: topla(satirlar.map(x => x.net)), masraf: topla(satirlar.map(x => x.masraf)),
    maliyet: topla(satirlar.map(x => x.maliyet)), karsizSatir: satirlar.filter(x => x.neden !== null).length, alisIadesi: false, irsaliyeli: false, ...ek,
  };
};
const KALEMLER = [kalem('A-1', 2, 200), kalem('B-2', 1, 100)];
const ciz = (kar: MikroKar | undefined, kalemler = KALEMLER) =>
  render(<MikroSiparisKalemleri durum="hazir" kalemler={[]} kayitli={kalemler} hata={null} genelToplam={360} evrakNo="7" dil="tr" kar={kar} />);
const hazir = (f: SiparisFaturaKari | null): MikroKar => ({ durum: 'hazir', fatura: f });
const deger = (k: HTMLElement, ad: string) => k.querySelector(`[data-kar="${ad}"]`)?.textContent ?? null;
const hucreler = (k: HTMLElement) => [...k.querySelectorAll('tbody tr')].map(tr => [...tr.querySelectorAll('td')].slice(5).map(td => td.textContent));

describe('MikroSiparisKalemleri: kâr', () => {
  it('kar verilmezse sütun, satır ve not yok', () => {
    const { container } = ciz(undefined);
    expect(container.querySelectorAll('thead th')).toHaveLength(5);
    expect(container.querySelector('[data-kar]')).toBeNull();
    expect(container.textContent).not.toContain('ilk giren ilk çıkar');
    expect([...container.querySelectorAll('tfoot tr')].every(tr => tr.querySelectorAll('td').length === 2)).toBe(true);
  });

  it('tam: satır ve toplamlar; alt satırlar 7 sütuna tamamlanır', () => {
    const { container } = ciz(hazir(fatura([s('A-1', 2, 200, 150), s('B-2', 1, 100, 120)])));
    expect(container.querySelectorAll('thead th')).toHaveLength(7);
    expect(hucreler(container)).toEqual([['₺150,00', '₺50,00'], ['₺120,00', '-₺20,00']]);
    expect(container.querySelectorAll('tbody tr')[1].querySelectorAll('td')[6].innerHTML).toContain('text-red-600');
    expect(deger(container, 'net')).toBeNull();
    expect(deger(container, 'maliyet')).toBe('₺270,00');
    expect(deger(container, 'kar')).toBe('₺30,00');
    expect(deger(container, 'marj')).toBe('%10,0');
    for (const tr of container.querySelectorAll('tfoot tr'))
      expect([...tr.querySelectorAll('td')].reduce((n, td) => n + td.colSpan, 0)).toBe(7);
    expect(container.textContent).toContain('Satış iadesi düşülmez.');
  });

  it('masraflı satır: net satış ayrı yazılır, «Masraf dâhil.», marj o nete bölünür', () => {
    const { container } = ciz(hazir(fatura([s('A-1', 2, 250, 150, { masraf: 50 }), s('B-2', 1, 100, 100)])));
    expect(deger(container, 'net')).toBe('₺350,00');
    expect(container.textContent).toContain('Masraf dâhil.');
    expect(deger(container, 'kar')).toBe('₺100,00');
    expect(deger(container, 'marj')).toBe('%28,6');
  });

  it('net farkı masraftan değilse fatura değişmiş uyarısı', () => {
    const { container } = ciz(hazir(fatura([s('A-1', 2, 260, 150), s('B-2', 1, 100, 100)])));
    expect(container.textContent).toContain('Fatura Mikro\'da değişmiş olabilir');
    expect(container.textContent).not.toContain('Masraf dâhil.');
  });

  it('kısmi: kâr ve marj «—», bilinen satır toplamı; maliyet 0 uydurulmaz', () => {
    const { container } = ciz(hazir(fatura([s('A-1', 2, 200, 150), s('B-2', 1, 100, null)])));
    expect(hucreler(container)[1]).toEqual(['—', '—']);
    expect(deger(container, 'maliyet')).toBe('—');
    expect(deger(container, 'kar')).toBe('—');
    expect(deger(container, 'marj')).toBe('—');
    expect(container.textContent).toContain('1 satırın kârı hesaplanamıyor: satışı karşılayan alış yok ya da yetmiyor');
    expect(container.textContent).toContain('Kârı bilinen 1 satırın toplamı: ₺50,00');
  });

  it('hiçbiri bilinmiyor: bilinen toplam yazılmaz; net bilinmeyip maliyet bilinen satırda maliyet kalır', () => {
    const { container } = ciz(hazir(fatura([
      s('A-1', 2, 200, null, { neden: 'kartKapali' }), s('B-2', 1, 100, 80, { net: null, masraf: null, neden: 'netBilinmiyor' }),
    ])));
    expect(deger(container, 'kar')).toBe('—');
    expect(container.textContent).toContain('2 satırın kârı hesaplanamıyor');
    expect(container.textContent).not.toContain('Kârı bilinen');
    expect(hucreler(container)[1]).toEqual(['₺80,00', '—']);
  });

  it('bedelsiz satış: net 0, marj «—»', () => {
    const { container } = ciz(hazir(fatura([s('A-1', 2, 0, 150)])), [kalem('A-1', 2, 0)]);
    expect(deger(container, 'kar')).toBe('-₺150,00');
    expect(deger(container, 'marj')).toBe('—');
  });

  it.each<[string, MikroKar, string]>([
    ['yükleniyor', { durum: 'yukleniyor', fatura: null }, '…'],
    ['hata', { durum: 'hata', fatura: null }, 'Kâr hesaplanamadı.'],
    ['bulunamadı', hazir(null), 'Bu siparişin faturası kâr hesabında bulunamadı.'],
    ['alış iadesi', hazir(fatura([], { alisIadesi: true })), 'Bu belge alış iadesi; satış kârı yok.'],
    ['irsaliyeli', hazir(fatura([], { irsaliyeli: true })), 'Bu faturanın bir bölümü irsaliyeden; kâr hesaplanamıyor.'],
    ['uyuşmuyor', hazir(fatura([s('A-1', 2, 200, 150)])), 'Fatura satırları siparişteki kalemlerle uyuşmuyor; kalemleri yenileyin.'],
  ])('%s: ileti yazılır, bütün değerler «—»', (_ad, kar, metin) => {
    const { container } = ciz(kar);
    expect(container.querySelector('[data-kar-durum]')?.textContent).toBe(metin);
    expect(hucreler(container)).toEqual([['—', '—'], ['—', '—']]);
    for (const ad of ['maliyet', 'kar', 'marj']) expect(deger(container, ad)).toBe('—');
  });

  it('canlı okunan (kalemsiz) MF aynı modelden eşlenir', () => {
    const ham = [{ sth_stok_kod: 'A-1', sth_miktar: 2, sth_tutar: 200, sth_vergi: 40 }];
    const { container } = render(<MikroSiparisKalemleri durum="hazir" kalemler={ham} hata={null} genelToplam={240} evrakNo="7" dil="tr"
      kar={hazir(fatura([s('A-1', 2, 200, 150)]))} />);
    expect(deger(container, 'kar')).toBe('₺50,00');
  });

  it('modele yalnız miktar eklendi: maliyet / kâr alanı yok', () => {
    const ALANLAR = ['ad', 'birimFiyat', 'faturaAltiKaynagi', 'iskonto', 'mikroTutarsiz', 'miktar', 'miktarMetni', 'net', 'sku'];
    for (const t of [kayitliKalemTablosu(KALEMLER, 360, 'tr'), mikroKalemTablosu([{ sth_stok_kod: 'A-1', sth_miktar: -2, sth_tutar: 200, sth_vergi: 40 }], 240, 'tr')]) {
      expect(Object.keys(t.satirlar[0]).sort()).toEqual(ALANLAR);
      expect(t.satirlar[0].miktar).toBe(2);
    }
  });
});
