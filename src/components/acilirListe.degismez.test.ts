/**
 * DEĞİŞMEZ — açılır listenin oku ve adım çizgisi (şartname «açılır liste», 2026-12-30: «droplist okun yeri değiştir»).
 * jsdom CSS basamağını hesaplamaz; kural KAYNAKTA çitlenir (ölçüler gerçek Chromium'da ölçüldü).
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import { yorumsuz } from '../test/degismezTarayici';

interface Kural { secici: string; govde: string; ust: string[] }

/** CSS'i kurallara böler; `ust` kuralı saran blokların (`@layer …`) başlıklarıdır. Yorum ve dize içi ayraçlar sayılmaz. */
function kurallar(css: string): Kural[] {
  const sonuc: Kural[] = [];
  const yigin: { baslik: string; govde: string }[] = [];
  let parca = '';
  for (let i = 0; i < css.length; i++) {
    const c = css[i];
    if (c === '/' && css[i + 1] === '*') { i = css.indexOf('*/', i + 2) + 1; continue; }
    if (c === '"' || c === "'") {
      let j = i + 1;
      while (j < css.length && css[j] !== c) j += css[j] === '\\' ? 2 : 1;
      parca += css.slice(i, j + 1); i = j; continue;
    }
    if (c === '{') { yigin.push({ baslik: parca.trim(), govde: '' }); parca = ''; continue; }
    if (c === '}') {
      const k = yigin.pop();
      if (k) sonuc.push({ secici: k.baslik, govde: k.govde + parca, ust: yigin.map(y => y.baslik) });
      parca = ''; continue;
    }
    if (c === ';') { const acik = yigin[yigin.length - 1]; if (acik) acik.govde += `${parca};`; parca = ''; continue; }
    parca += c;
  }
  return sonuc;
}

const oku = (yol: string): string => readFileSync(join(__dirname, '..', yol), 'utf-8');
const hepsi = kurallar(oku('index.css'));
/** Seçicisi `select` ÖĞESİNİ hedefleyen kurallar. */
const listeKurallari = hepsi.filter(k => /(^|[\s,>+~])select(?![\w-])/.test(k.secici));
const okKurallari = listeKurallari.filter(k => /(^|[;\s])(appearance|background-image|padding-right|background-position)\s*:|(^|[;\s])background\s*:[^;]*url\(/.test(k.govde));

describe('AL1 — açılır listenin oku: tek ortak, katmansız kural', () => {
  it('tek kural; appearance-none ve multiple dışarıda', () => {
    expect(okKurallari.map(k => k.secici)).toEqual(['select:not(.appearance-none):not([multiple])']);
  });
  it('hiçbir @layer (ve başka blok) içinde değil — yoksa px-* ve .apple-input sağ boşluğu ezer', () => {
    expect(okKurallari[0].ust).toEqual([]);
  });
  it('yerel ok kapalı; ok ve sağ boşluk aynı kuralda, em ölçülü; `background` kısaltması yok', () => {
    const g = okKurallari[0].govde;
    expect(g).toMatch(/(^|[;\s])appearance:\s*none;/);
    expect(g).toMatch(/background-image:\s*url\("data:image\/svg\+xml,/);
    expect(g).toMatch(/background-repeat:\s*no-repeat;/);
    expect(g).toMatch(/background-position:\s*right [\d.]+em center;/);
    expect(g).toMatch(/background-size:\s*[\d.]+em [\d.]+em;/);
    expect(g).toMatch(/padding-right:\s*2em;/);
    expect(g).not.toMatch(/(^|[;\s])background\s*:/);
  });
  it('AL2: kapalı görünüm @layer base içinde (bileşenin disabled:* sınıfı geçerli kalır)', () => {
    const kapali = hepsi.filter(k => k.secici === 'select:disabled');
    expect(kapali).toHaveLength(1);
    expect(kapali[0].ust).toEqual(['@layer base']);
    expect(kapali[0].govde).toMatch(/cursor:\s*not-allowed;/);
    expect(kapali[0].govde).toMatch(/opacity:\s*0?\.\d+;/);
  });
  it('Tahsilat listeleri ortak oku alır (appearance-none kalmadı)', () => {
    expect(oku('components/TahsilatModule.tsx')).not.toContain('appearance-none');
  });
});

describe('AL5 — adım çizgisi', () => {
  const kod = yorumsuz('OrdersPage.tsx', oku('pages/OrdersPage.tsx')).join('\n');
  const cizgi = kod.slice(kod.indexOf('function OrderStatusTimeline'), kod.indexOf("type DepotKey ="));
  it('daireler üstten hizalı; bağlayıcı dairenin ortasında', () => {
    expect(cizgi.length).toBeGreaterThan(500);
    expect(cizgi).not.toContain('items-end');
    expect(cizgi).toContain('<div className="flex items-start">');
    expect(cizgi).toContain('mt-[16.5px]');
    expect(cizgi).not.toMatch(/\bmb-\[/);
  });
});

describe('AL3 — detayın durum seçimi', () => {
  it('seçim yalnız değiştirilebilirken çizilir; işlevsiz `disabled` taşımaz', () => {
    const kod = yorumsuz('OrdersPage.tsx', oku('pages/OrdersPage.tsx')).join('\n');
    const bas = kod.indexOf('<select value={selectedOrder.status}');
    const etiket = kod.slice(bas, kod.indexOf('<option', bas));
    expect(bas).toBeGreaterThan(0);
    expect(etiket).toContain('onChange=');
    expect(etiket).not.toMatch(/\bdisabled=/);
  });
});
