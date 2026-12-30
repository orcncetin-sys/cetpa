/**
 * satinAlmaTalebi.test.ts — siparişten onay talebi özeti (şartname onay C2 § 1.1 SD5). Veriler uydurmadır.
 */
import { describe, it, expect } from 'vitest';
import { satinAlmaTalebi, type TalepSiparisi } from './satinAlmaTalebi';

const kalem = (i: number, ek: Partial<TalepSiparisi['items'][number]> = {}) =>
  ({ name: `Örnek Ürün ${i}`, quantity: 1, purchasePrice: 7, ...ek });

const siparis = (ek: Partial<TalepSiparisi> = {}): TalepSiparisi => ({
  orderNumber: 'PO-0000ORNK', supplier: 'Örnek Tedarik', items: [kalem(1)], totalAmount: 7, ...ek,
});

const bayt = (v: unknown) => new TextEncoder().encode(JSON.stringify(v)).length;
const yalnizVekil = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

describe('satinAlmaTalebi — alanlar', () => {
  it('iki kalemli sipariş: tam çıktı', () => {
    const t = satinAlmaTalebi(siparis({
      items: [kalem(1, { quantity: 2, purchasePrice: 10 }), kalem(2, { quantity: 2.5, purchasePrice: 1500.5 })],
      totalAmount: 3771.25, expectedDate: '2027-01-15', notes: 'Deneme notu',
    }));
    expect(t).toEqual({
      title: 'Satınalma Talebi: Örnek Tedarik (2 kalem)',
      description: 'Tedarikçi: Örnek Tedarik · Toplam: ₺3.771,25 · Beklenen: 2027-01-15 · Not: Deneme notu · '
        + 'Kalemler: Örnek Ürün 1 × 2 × ₺10,00; Örnek Ürün 2 × 2,5 × ₺1.500,50',
      priority: 'low',
      amount: 3771.25,
      payload: {
        orderNumber: 'PO-0000ORNK', supplier: 'Örnek Tedarik', totalAmount: 3771.25,
        expectedDate: '2027-01-15', notes: 'Deneme notu',
        items: JSON.stringify(['Örnek Ürün 1 x2', 'Örnek Ürün 2 x2.5']),
      },
    });
  });

  it('beklenen tarih ve not yokken metinde ve payload\'da yoktur', () => {
    for (const ek of [{}, { expectedDate: '', notes: '' }, { expectedDate: undefined, notes: undefined }]) {
      const t = satinAlmaTalebi(siparis(ek));
      expect(t.description).toBe('Tedarikçi: Örnek Tedarik · Toplam: ₺7,00 · Kalemler: Örnek Ürün 1 × 1 × ₺7,00');
      expect(Object.keys(t.payload).sort()).toEqual(['items', 'orderNumber', 'supplier', 'totalAmount']);
      expect(t.description).not.toContain('undefined');
    }
  });

  it.each([
    [0, 'low'], [10000, 'low'], [10000.01, 'medium'], [50000, 'medium'], [50000.01, 'high'],
  ] as const)('toplam %d → öncelik %s', (toplam, oncelik) => {
    const t = satinAlmaTalebi(siparis({ totalAmount: toplam }));
    expect(t.priority).toBe(oncelik);
    expect(t.amount).toBe(toplam);
  });
});

describe('satinAlmaTalebi — sınırlar', () => {
  const uzun = Array.from({ length: 300 }, (_, i) => kalem(i, { name: `Şğüöçİ ${'ğ'.repeat(120)} ${i}` }));

  it('300 kalem: payload 32768 baytı aşmaz, kalemler sondan kırpılır (ölçü UTF-8 bayt)', () => {
    const t = satinAlmaTalebi(siparis({ items: uzun, notes: 'ş'.repeat(6000) }));
    const liste = JSON.parse(t.payload.items as string) as string[];
    const son = /^… \+(\d+) kalem$/.exec(liste[liste.length - 1]);
    expect(son).not.toBeNull();
    expect(liste.length - 1 + Number(son?.[1])).toBe(300);
    expect(liste.slice(0, -1)).toEqual(uzun.slice(0, liste.length - 1).map(k => `${k.name} x1`));
    expect(bayt(t.payload)).toBeLessThanOrEqual(32768);
    const biriDaha = [...uzun.slice(0, liste.length).map(k => `${k.name} x1`), `… +${300 - liste.length} kalem`];
    expect(bayt({ ...t.payload, items: JSON.stringify(biriDaha) })).toBeGreaterThan(32768);
    expect(t.payload.notes).toBe('ş'.repeat(4000));
  });

  it('300 kalem: açıklama 4000 birimi aşmaz, kalemler sondan kırpılır ve «… +N kalem» eklenir; not 1000 birimdir', () => {
    const t = satinAlmaTalebi(siparis({ items: uzun, notes: 'n'.repeat(6000) }));
    expect(t.description.length).toBeLessThanOrEqual(4000);
    expect(t.description).toContain(`Not: ${'n'.repeat(1000)} · Kalemler: `);
    const listesi = t.description.split(' · Kalemler: ')[1].split('; ');
    const son = /^… \+(\d+) kalem$/.exec(listesi[listesi.length - 1]);
    expect(son).not.toBeNull();
    const sigan = listesi.length - 1;
    expect(sigan).toBeGreaterThan(2);
    expect(sigan + Number(son?.[1])).toBe(300);
    expect(listesi.slice(0, -1)).toEqual(uzun.slice(0, sigan).map(k => `${k.name} × 1 × ₺7,00`));
    // Sığan en uzun önek: bir kalem daha eklenseydi sınır aşılırdı.
    const onEk = t.description.split(' · Kalemler: ')[0];
    const biriDaha = [...uzun.slice(0, sigan + 1).map(k => `${k.name} × 1 × ₺7,00`), `… +${300 - sigan - 1} kalem`];
    expect(`${onEk} · Kalemler: ${biriDaha.join('; ')}`.length).toBeGreaterThan(4000);
  });

  it('sınıra sığan listede kırpma yoktur', () => {
    const t = satinAlmaTalebi(siparis({ items: [kalem(1), kalem(2)], totalAmount: 14 }));
    expect(t.description).not.toContain('…');
    expect(t.payload.items).not.toContain('…');
  });

  it('uzun başlık ve tedarikçi kesilir; emoji sınırında vekil çifti bölünmez', () => {
    // «Satınalma Talebi: » 18 birimdir: 181 harften sonraki emoji 200. birimin üstüne oturur.
    const tedarikci = `${'a'.repeat(181)}😀${'b'.repeat(16)}😀fazlası`;
    const t = satinAlmaTalebi(siparis({ supplier: tedarikci, notes: `${'c'.repeat(999)}😀son` }));
    expect(t.title).toBe(`Satınalma Talebi: ${'a'.repeat(181)}`);
    expect(t.payload.supplier).toBe(`${'a'.repeat(181)}😀${'b'.repeat(16)}`);
    expect(t.description).toContain(`Not: ${'c'.repeat(999)} · Kalemler: `);
    for (const m of [t.title, t.description, t.payload.supplier as string]) expect(m).not.toMatch(yalnizVekil);
  });

  it('tek kalemi bile sığmayan açıklamada yalnız sayaç kalır', () => {
    const t = satinAlmaTalebi(siparis({ items: [kalem(1, { name: 'x'.repeat(5000) })] }));
    expect(t.description.endsWith('Kalemler: … +1 kalem')).toBe(true);
  });
});
