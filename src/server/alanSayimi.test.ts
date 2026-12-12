import { describe, it, expect } from 'vitest';
import { alanSayimSorgusu, alanSayimSatiriniCevir, alanSayimOzeti, type KoleksiyonSonucu } from './alanSayimi';
import type { AlanVarsayimi } from '../lib/ekranAlanVarsayimi';

const metin = (alan: string, zorunlu = true): AlanVarsayimi => ({ alan, tur: 'metin', zorunlu });
const sayi = (alan: string, zorunlu = true): AlanVarsayimi => ({ alan, tur: 'sayi', zorunlu });
const dizi = (alan: string, zorunlu = true): AlanVarsayimi => ({ alan, tur: 'dizi', zorunlu });

describe('alanSayimSorgusu', () => {
  it('yalnız SELECT ve count; yazma ya da tanım deyimi yok; tek sorgu', () => {
    const { sql } = alanSayimSorgusu('koleksiyonA', [metin('a'), sayi('b')]);
    expect(sql.startsWith('SELECT ')).toBe(true);
    expect(sql).toMatch(/count\(\*\)/);
    expect(sql).not.toMatch(/\b(INSERT|UPDATE|DELETE|DROP|ALTER|CREATE|TRUNCATE)\b/i);
    expect(sql.includes(';')).toBe(false);
  });
  it('koleksiyon ve alan adları parametrede, sıra korunur', () => {
    const q = alanSayimSorgusu('koleksiyonA', [metin('a'), sayi('b'), dizi('c', false)]);
    expect(q.parametreler).toEqual(['koleksiyonA', 'a', 'b', 'c']);
    expect(q.sql).toContain('coll = $1');
    expect(q.sql).toContain('$4::text');
    expect(q.sql).not.toContain('$5');
  });
  it('SQL metni alan ADLARINDAN bağımsızdır (türler ve zorunluluk aynı, adlar farklı)', () => {
    const bir = alanSayimSorgusu('x', [metin('a'), sayi('b', false)]);
    const iki = alanSayimSorgusu('y', [metin('fiş'), sayi('type', false)]);
    expect(iki.sql).toBe(bir.sql);
    expect(iki.parametreler).toEqual(['y', 'fiş', 'type']);
  });
  it('takma adlar alan sırasını taşır (a0_, a1_) ve her alanda dokuz sayaç vardır', () => {
    const { sql } = alanSayimSorgusu('x', [metin('a'), metin('b')]);
    for (const ad of ['yok', 'nul', 'metin', 'bos', 'sayi', 'mantiksal', 'nesne', 'dizi', 'uygunsuz']) {
      expect(sql).toContain(`AS a0_${ad}`);
      expect(sql).toContain(`AS a1_${ad}`);
    }
  });
  it('uygunsuzSatir tek FILTER içinde alan yüklemlerinin OR\'udur', () => {
    const { sql } = alanSayimSorgusu('x', [metin('a'), sayi('b')]);
    const beklenen = "(count(*) FILTER (WHERE (jsonb_typeof(data->$2::text) IS DISTINCT FROM 'string') OR (jsonb_typeof(data->$3::text) IS DISTINCT FROM 'number')))::int AS uygunsuz_satir";
    expect(sql).toContain(beklenen);
  });
  it('zorunlu olmayan alanda yok ve nul uygunsuz sayılmaz, zorunluda sayılır (yüklem metni farklıdır)', () => {
    const zorunlu = alanSayimSorgusu('x', [metin('a', true), sayi('b', true), dizi('c', true)]).sql;
    const gevsek = alanSayimSorgusu('x', [metin('a', false), sayi('b', false), dizi('c', false)]).sql;
    expect(gevsek).not.toBe(zorunlu);
    expect(gevsek).toContain("IN ('number', 'boolean', 'object', 'array')");
    expect(gevsek).toContain("NOT IN ('null', 'number')");
    expect(gevsek).toContain("NOT IN ('null', 'array')");
    expect(zorunlu).toContain("IS DISTINCT FROM 'string'");
    expect(zorunlu).toContain("IS DISTINCT FROM 'number'");
    expect(zorunlu).toContain("IS DISTINCT FROM 'array'");
  });
  it('alansız koleksiyon da geçerli sorgu üretir', () => {
    const q = alanSayimSorgusu('x', []);
    expect(q.parametreler).toEqual(['x']);
    expect(q.sql).toContain('AS uygunsuz_satir');
  });
});

describe('alanSayimSatiriniCevir', () => {
  const alanlar = [metin('a'), sayi('b')];
  const satir = (e: Record<string, unknown> = {}) => ({
    toplam: 10, etiketsiz: 2, uygunsuz_satir: 4,
    a0_yok: 1, a0_nul: 0, a0_metin: 9, a0_bos: 3, a0_sayi: 0, a0_mantiksal: 0, a0_nesne: 0, a0_dizi: 0, a0_uygunsuz: 1,
    a1_yok: 3, a1_nul: 1, a1_metin: 2, a1_bos: 0, a1_sayi: 4, a1_mantiksal: 0, a1_nesne: 0, a1_dizi: 0, a1_uygunsuz: 6,
    ...e,
  });
  it('her alanın sayıları KENDİ takma adından okunur (A ≠ B)', () => {
    const s = alanSayimSatiriniCevir(alanlar, satir());
    if ('hata' in s) throw new Error('hata beklenmiyordu');
    expect(s.toplam).toBe(10); expect(s.etiketsiz).toBe(2); expect(s.uygunsuzSatir).toBe(4);
    expect(s.alanlar.a).toMatchObject({ beklenen: 'metin', zorunlu: true, yok: 1, metin: 9, bos: 3, uygunsuz: 1 });
    expect(s.alanlar.b).toMatchObject({ beklenen: 'sayi', zorunlu: true, yok: 3, nul: 1, metin: 2, sayi: 4, uygunsuz: 6 });
  });
  it('sayılar Number olur (sürücü metin döndürse de)', () => {
    const s = alanSayimSatiriniCevir(alanlar, satir({ toplam: '10', a0_yok: '1' }));
    if ('hata' in s) throw new Error('hata beklenmiyordu');
    expect(s.toplam).toBe(10);
    expect(typeof s.alanlar.a.yok).toBe('number');
  });
  it('satır yok, sayaç eksik ya da sonlu değil: koleksiyon hata; bilinmeyen sıfıra çevrilmez', () => {
    expect(alanSayimSatiriniCevir(alanlar, undefined)).toEqual({ hata: true });
    expect(alanSayimSatiriniCevir(alanlar, satir({ a1_dizi: undefined }))).toEqual({ hata: true });
    expect(alanSayimSatiriniCevir(alanlar, satir({ a0_yok: null }))).toEqual({ hata: true });
    expect(alanSayimSatiriniCevir(alanlar, satir({ toplam: 'x' }))).toEqual({ hata: true });
    expect(alanSayimSatiriniCevir(alanlar, satir({ a0_nul: Infinity }))).toEqual({ hata: true });
  });
  it('sahte satırdaki fazladan sütun yanıta girmez', () => {
    const s = alanSayimSatiriniCevir(alanlar, satir({ id: 'k1', data: { sır: 'değer' }, companyId: 'k' }));
    expect(JSON.stringify(s)).not.toMatch(/k1|sır|değer|companyId/);
  });
});

describe('alanSayimOzeti', () => {
  const tam = (toplam: number, uygunsuz: number, uygunsuzSatir: number): KoleksiyonSonucu => ({
    toplam, etiketsiz: 0, uygunsuzSatir,
    alanlar: { a: { beklenen: 'metin', zorunlu: true, yok: 0, nul: 0, metin: toplam, bos: 0, sayi: 0, mantiksal: 0, nesne: 0, dizi: 0, uygunsuz } },
  });
  it('boş koleksiyon bos sayılır; hata olan toplamlara girmez, hatali adı verir, tamam false', () => {
    const o = alanSayimOzeti({ k1: tam(0, 0, 0), k2: tam(5, 2, 3), k3: { hata: true }, k4: tam(7, 0, 0) });
    expect(o).toEqual({ koleksiyon: 4, olculen: 3, bos: 1, hatali: ['k3'], tamam: false, uygunsuzAlan: 1, uygunsuzSatirToplami: 3 });
  });
  it('hepsi ölçüldüyse tamam true; uygunsuzAlan (koleksiyon, alan) çiftlerini sayar', () => {
    const iki: KoleksiyonSonucu = { toplam: 3, etiketsiz: 0, uygunsuzSatir: 2, alanlar: {
      a: { beklenen: 'metin', zorunlu: true, yok: 1, nul: 0, metin: 2, bos: 0, sayi: 0, mantiksal: 0, nesne: 0, dizi: 0, uygunsuz: 1 },
      b: { beklenen: 'metin', zorunlu: true, yok: 1, nul: 0, metin: 2, bos: 0, sayi: 0, mantiksal: 0, nesne: 0, dizi: 0, uygunsuz: 1 } } };
    const o = alanSayimOzeti({ k1: iki, k2: tam(0, 0, 0) });
    expect(o).toMatchObject({ tamam: true, hatali: [], uygunsuzAlan: 2, uygunsuzSatirToplami: 2, bos: 1 });
  });
  it('hepsi hata: olculen 0, bos 0', () => {
    expect(alanSayimOzeti({ a: { hata: true }, b: { hata: true } })).toMatchObject({ koleksiyon: 2, olculen: 0, bos: 0, tamam: false, hatali: ['a', 'b'] });
  });
});
