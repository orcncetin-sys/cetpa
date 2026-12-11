/**
 * aramadanUrunAcma.cit.test.ts — genel aramadan ürün açma bağı (onarım turu 2, O2-1; 08.12.2026).
 *
 * NEDEN VAR: `App.tsx` `onSelectProduct` işleyicisi `item`'ı almıyordu — tıklanan ürün yalnız Stok sekmesine götürüyordu, hangi ürün
 * olduğu kayboluyordu. Davranış `InventoryView.arama.test.tsx`te; burası «yazıldı ama bağlanmadı» çiti: istek App'ten sayfaya,
 * sayfadan görünüme gerçekten taşınıyor mu.
 */
import { describe, expect, it } from 'vitest';
import { join } from 'node:path';
import { kodSatirlari, SRC_KOK } from './kaynakTarama';

const kod = (yol: string): string => kodSatirlari(join(SRC_KOK, yol)).map(s => s.kod).join('\n');

describe('aramadan ürün açma · bağlar', () => {
  it('`App.tsx` `onSelectProduct` işleyicisi ürünü ALIR ve SKU\'sunu istek durumuna yazar', () => {
    const app = kod('App.tsx');
    expect(app).toMatch(/onSelectProduct=\{\s*item\s*=>\s*\{[^}]*setStokAramaIstegi\([^)]*item\.sku/s);
    expect(app).not.toMatch(/onSelectProduct=\{\s*\(\s*\)\s*=>/);
  });

  it('her tıklama sayacı ARTIRIR (aynı ürüne art arda iki tıklama da yeni istek olur)', () => {
    expect(kod('App.tsx')).toMatch(/setStokAramaIstegi\(onceki\s*=>\s*\(\{[^}]*sayac:\s*\(onceki\?\.sayac \?\? 0\)\s*\+\s*1/s);
  });

  it('istek `App` → `InventoryPage` → `InventoryView` zincirinde taşınır', () => {
    expect(kod('App.tsx')).toMatch(/<InventoryPage[\s\S]*?aramaIstegi=\{stokAramaIstegi\}/);
    expect(kod('pages/InventoryPage.tsx')).toMatch(/<InventoryView[\s\S]*?aramaIstegi=\{aramaIstegi\}/);
    expect(kod('components/InventoryView.tsx')).toMatch(/setSearchTerm\(aramaIstegi\.sku\)/);
  });

  it('Stok sekmesinden çıkınca istek silinir (sonradan dönünce eski arama geri gelmez)', () => {
    expect(kod('App.tsx')).toMatch(/activeTab !== 'inventory'\)\s*setStokAramaIstegi\(null\)/);
  });
});
