// @vitest-environment jsdom
/**
 * DocumentDesigner.yazdirma.test.tsx — «Çıktı Al / Yazdır» boş ya da kesik sayfa basmasın (2026-11-22).
 *
 * Eski kural (`@media print`) `body * { visibility: hidden }` ile her şeyi gizleyip yalnız `.print-area`'yı geri açıyordu. Sınıfı
 * taşıyan öğe YOKTU: sayfa boş çıkıyordu (koyu tema delta incelemesi, 21.11.2026). Sınıfı ekrandaki önizlemeye vermek de yetmedi:
 * bileşenin kökü konumlandırılmış olduğu için belge ona göre yerleşiyor, alt kısmı kesiliyordu (Chrome → PDF ile ölçüldü).
 *
 * Çözüm: belgenin yazdırma kopyası DOĞRUDAN `<body>` altında durur; yazdırmada gövdenin öteki çocukları gizlenir.
 *
 * jsdom yazdırma ortamını çalıştırmaz. Bu test düzeneğin parçalarını birbirine bağlar: kopya gövdenin doğrudan çocuğu, EKRANDAKİ
 * önizlemeyle aynı belgeyi taşıyor (kopya ekranda görünmez: ayrışırsa yalnız kâğıtta fark edilir), başka bir şey taşımıyor; gizleme
 * kuralı kopyanın sınıfını adıyla anıyor ve YALNIZ kopya varken sayfada. Basılan sayfanın kendisi ayrıca gerçek yazdırma hattında
 * ölçüldü.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { varsayilanSablon } from '../utils/belgeSablonu';

/** Sunucuda KAYITLI şablon türleri: «Baskı & Çıktı Merkezi» önizlemeyi yalnız kayıtlı tür için çizer. */
const kayitli = vi.hoisted(() => ({ turler: ['fatura'] as string[] }));

vi.mock('../firebase', () => ({ db: {} }));
// Kayıtlı şablonun başlığı varsayılandan AYIRT EDİLİR (`ÖZEL-<tür>`): kopya varsayılan şablona ya da taslağa bağlanırsa görülsün.
vi.mock('../lib/dbClient', async (asil) => {
  const a = await asil<typeof import('../lib/dbClient')>();
  return {
    ...a,
    onSnapshot: vi.fn((_sorgu: unknown, geri: (s: { docs: Array<{ id: string; data: () => unknown }> }) => void) => {
      geri({ docs: kayitli.turler.map(id => ({ id, data: () => ({ ...varsayilanSablon(id), title: `ÖZEL-${id}` }) })) });
      return () => {};
    }),
  };
});

import DocumentDesigner from './DocumentDesigner';

const FATURA_IZI = '#FATURA-2026-0001';   // yalnız DocumentPreview basar (türden türer)
const TEKLIF_IZI = '#TEKLIF-2026-0001';
const yazdirmaKurallari = () => [...document.querySelectorAll('style')].map(s => s.textContent ?? '').filter(t => t.includes('@media print'));
/** Belge kökü: DocumentPreview'ın `minHeight` taşıyan kök öğesi. */
const BELGE_KOKU = '[style*="min-height"]';

function tasarimci() { return render(<DocumentDesigner currentLanguage="tr" />); }
function baskiMerkezi() {
  const cizim = tasarimci();
  fireEvent.click(screen.getByRole('button', { name: /Baskı & Çıktı Merkezi/ }));
  return cizim;
}
/** Kopyadaki belge, ekrandaki önizlemeyle BİREBİR aynı işaretlemeyi taşır. */
function kopyaEkranlaAyni(container: HTMLElement) {
  const kopyadaki = document.querySelector(`.print-area ${BELGE_KOKU}`);
  const ekrandaki = container.querySelector(BELGE_KOKU);
  expect(kopyadaki).not.toBeNull();
  expect(ekrandaki).not.toBeNull();
  expect(kopyadaki?.outerHTML).toBe(ekrandaki?.outerHTML);
}

beforeEach(() => { kayitli.turler = ['fatura']; });
afterEach(cleanup);

describe('Belge Tasarımcısı · yazdırma kopyası', () => {
  it('kopya TEK, gövdenin DOĞRUDAN çocuğu ve belgeyi taşıyor (ata zincirinin konumu / taşması onu kesemez)', () => {
    const { container } = baskiMerkezi();
    const kopyalar = document.querySelectorAll('.print-area');
    expect(kopyalar).toHaveLength(1);
    expect(kopyalar[0].parentElement).toBe(document.body);
    expect(kopyalar[0].textContent).toContain(FATURA_IZI);
    // Ekranda gizli, yazdırmada görünür.
    expect(kopyalar[0].classList.contains('hidden')).toBe(true);
    expect(kopyalar[0].classList.contains('print:block')).toBe(true);
    kopyaEkranlaAyni(container);
  });

  it('kopya KAYITLI şablonu basar (varsayılanı değil): başlık sunucudaki başlık', () => {
    const { container } = baskiMerkezi();
    expect(document.querySelector('.print-area')?.textContent).toContain('ÖZEL-fatura');
    kopyaEkranlaAyni(container);
  });

  it('baskı merkezinde tür değişince kopya da değişir: seçili tür basılır, öteki basılmaz', () => {
    kayitli.turler = ['fatura', 'teklif'];
    const { container } = baskiMerkezi();
    fireEvent.click(screen.getByRole('button', { name: /^Teklif/ }));
    const kopyalar = document.querySelectorAll('.print-area');
    expect(kopyalar).toHaveLength(1);
    expect(kopyalar[0].textContent).toContain(TEKLIF_IZI);
    expect(kopyalar[0].textContent).toContain('ÖZEL-teklif');
    expect(kopyalar[0].textContent).not.toContain(FATURA_IZI);
    kopyaEkranlaAyni(container);
  });

  it('kaydedilmemiş taslak kâğıda çıkmaz: tasarım sekmesinde değişen başlık kopyada yok', () => {
    const { container } = tasarimci();
    fireEvent.change(screen.getByDisplayValue('ÖZEL-fatura'), { target: { value: 'TASLAK-BAŞLIK' } });
    fireEvent.click(screen.getByRole('button', { name: /Baskı & Çıktı Merkezi/ }));
    const kopya = document.querySelector('.print-area');
    expect(kopya?.textContent).toContain('ÖZEL-fatura');
    expect(kopya?.textContent).not.toContain('TASLAK-BAŞLIK');
    kopyaEkranlaAyni(container);
  });

  it('kopya yalnız belgeyi taşır: kural ve belge kökü dışında çocuğu, içinde düğmesi yok (panel kâğıda basılmaz)', () => {
    baskiMerkezi();
    const kopya = document.querySelector('.print-area');
    expect(kopya?.children).toHaveLength(2);   // <style> + belge kökü
    expect(kopya?.querySelector('button')).toBeNull();
    expect(kopya?.contains(screen.getByRole('button', { name: /Çıktı Al \/ Yazdır/ }))).toBe(false);
  });

  it('kural kopyanın sınıfını adıyla anar: gövdenin öteki çocuklarını gizler, zemini beyaza çeker, belge renklerini ayardan bağımsız basar', () => {
    baskiMerkezi();
    const kurallar = yazdirmaKurallari();
    expect(kurallar).toHaveLength(1);
    expect(kurallar[0]).toBe(
      '@media print { body > *:not(.print-area) { display: none !important; } body { background: #fff !important; } '
      + '.print-area { -webkit-print-color-adjust: exact; print-color-adjust: exact; } }',
    );
    // Kural kopyanın İÇİNDE: kopya yokken sayfada kalamaz.
    expect(document.querySelector('.print-area style')?.textContent).toBe(kurallar[0]);
  });

  it('tasarım sekmesinde kopya da kural da YOK: tarayıcının olağan yazdırması boş sayfa vermez', () => {
    tasarimci();
    expect(document.querySelector('.print-area')).toBeNull();
    expect(yazdirmaKurallari()).toEqual([]);
  });

  it('kayıtlı şablonu olmayan türde kopya ve kural yok (önizleme de yok; boş kâğıt basılmaz)', () => {
    kayitli.turler = [];
    baskiMerkezi();
    expect(document.querySelector('.print-area')).toBeNull();
    expect(yazdirmaKurallari()).toEqual([]);
  });

  it('baskı merkezinden tasarım sekmesine dönülünce kopya gövdeden kalkar', () => {
    baskiMerkezi();
    expect(document.querySelector('.print-area')).not.toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Tasarım Editörü/ }));
    expect(document.querySelector('.print-area')).toBeNull();
  });
});
