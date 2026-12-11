/**
 * enYeniKayitlar.cit.test.ts — BAĞLANTI çiti (kaynak tarar; yorumlar hariç, `kodSatirlari`). 08.12.2026.
 *
 * Saf işlevlerin davranışı `enYeniKayitlar.test.ts`'te. Burada sabitlenen, `App.tsx`'in üç yerde «sırasız limit»i bırakıp o
 * işlevleri ÇAĞIRMASIDIR (yazıldı ama bağlanmadı arıza sınıfı): bildirim zili, stok hareketleri dinleyicisi, otomatik
 * bildirimin 24 saat tekilleştirmesi.
 */
import { describe, expect, it } from 'vitest';
import { join } from 'node:path';
import { SRC_KOK, kodSatirlari } from '../test/kaynakTarama';

const satirlar = kodSatirlari(join(SRC_KOK, 'App.tsx')).map(s => s.kod);
const app = satirlar.join('\n');

describe('App.tsx — sırasız limit yerine «önce sırala, sonra kes»', () => {
  it('tarama gerçekten oldu ve işlevler içe aktarılıyor', () => {
    expect(satirlar.length).toBeGreaterThan(5000);
    expect(app).toMatch(/import \{[^}]*\bzilBildirimleri\b[^}]*\} from '\.\/utils\/enYeniKayitlar';/);
    expect(app).toMatch(/import \{[^}]*\bhareketleriYenidenEskiye\b[^}]*\} from '\.\/utils\/enYeniKayitlar';/);
    expect(app).toMatch(/import \{[^}]*\bpencereIcindeYazildi\b[^}]*\} from '\.\/utils\/enYeniKayitlar';/);
  });

  it('bildirim ve stok hareketi DİNLEYİCİSİNİN sorgusunda `limit(` yok', () => {
    const dinleyiciler = satirlar.filter(s => /onSnapshot\(query\(collection\(db, '(notifications|inventoryMovements)'\)/.test(s));
    expect(dinleyiciler).toHaveLength(2);
    expect(dinleyiciler.filter(s => /\blimit\(/.test(s))).toEqual([]);
  });

  it('bildirim zili: kullanıcının bildirimleri `zilBildirimleri` ile sıralanıp kesilir', () => {
    expect(app).toMatch(
      /onSnapshot\(query\(collection\(db, 'notifications'\), where\('userId', '==', veriOturumu\.uid\)\), \(snap\) => \{\s*setNotifications\(zilBildirimleri\(snap\.docs\.map\(/,
    );
  });

  it('stok hareketleri: kiracının hareketleri kesilmeden `hareketleriYenidenEskiye` ile sıralanır', () => {
    expect(app).toMatch(
      /onSnapshot\(query\(collection\(db, 'inventoryMovements'\), where\('companyId', '==', companyId\)\), \(snapshot\) => \{\s*setInventoryMovements\(hareketleriYenidenEskiye\(snapshot\.docs\.map\(/,
    );
  });

  it('Stok sayfasına en yeni dilim gider (kart listenin tamamını basar); Raporlar ve Yönetim listenin TAMAMINI alır', () => {
    expect(app).toMatch(/const stokSayfasiHareketleri = React\.useMemo\(\(\) => inventoryMovements\.slice\(0, STOK_SAYFASI_HAREKET_SAYISI\), \[inventoryMovements\]\);/);
    const stokSayfasi = app.match(/<InventoryPage\b[\s\S]*?\/>/)?.[0] ?? '';
    expect(stokSayfasi).toMatch(/\binventoryMovements=\{stokSayfasiHareketleri\}/);
    const raporlar = app.match(/<RaporlarPage\b[\s\S]*?\/>/)?.[0] ?? '';
    expect(raporlar).toMatch(/\binventoryMovements=\{inventoryMovements\}/);
    const yonetim = app.match(/<AdminPage\b[\s\S]*?\/>/)?.[0] ?? '';
    expect(yonetim).toMatch(/\binventoryMovements=\{inventoryMovements\}/);
  });

  it('otomatik bildirim tekilleştirmesi: sorguda `limit(` yok, karar `pencereIcindeYazildi` ile verilir', () => {
    const govde = app.match(/const autoNotify = async[\s\S]*?\n {4}\};/)?.[0] ?? '';
    expect(govde).toMatch(/where\('userId', '==', user\.uid\),\s*where\('title', '==', title\),?\s*\)\);/);
    expect(govde).not.toMatch(/\blimit\(/);
    expect(govde).not.toMatch(/recent\.docs\[0\]/);
    expect(govde).toMatch(/if \(pencereIcindeYazildi\(recent\.docs\.map\(d => d\.data\(\)\.createdAt\), now, DAY\)\) return;/);
  });
});
