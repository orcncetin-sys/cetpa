/**
 * enYeniKayitlar.test.ts — «sırasız limit» arızasının üç yüzü (App.tsx): bildirim zili, stok hareketleri, otomatik bildirimin
 * 24 saat tekilleştirmesi. 08.12.2026.
 *
 * ARIZA: `lib/dbClient` `limit(n)`i istemcide, önbelleğin EKLEME sırasıyla keser; `orderBy`sız `limit` «en yeni n» değil
 * «baştaki n»dir ve oturum içinde eklenen kayıt (önbelleğin sonuna düşer) dilime hiç girmez. İlk test arızanın kendisini
 * gerçek `applyConstraints` ile gösterir; ötekiler onun yerine geçen saf işlevleri sınar. App.tsx'in bu işlevleri GERÇEKTEN
 * çağırdığı `enYeniKayitlar.cit.test.ts`'te sabit.
 */
import { describe, expect, it } from 'vitest';
import { Timestamp, applyConstraints, limit, where } from '../lib/dbClient';
import {
  STOK_SAYFASI_HAREKET_SAYISI, ZIL_BILDIRIM_SAYISI, hareketleriYenidenEskiye, pencereIcindeYazildi, zilBildirimleri,
} from './enYeniKayitlar';

const GUN = 86_400_000;
const SIMDI = Date.UTC(2026, 11, 8, 9, 0, 0);
const damga = (ms: number): Timestamp => Timestamp.fromMillis(ms);

interface Bildirim { id: string; userId: string; createdAt?: unknown }
/** Önbellek sırası = yazılma sırası: en eski başta, en yeni SONDA (dbClient yeni kaydı Map'in sonuna ekler). */
const bildirimler = (adet: number): Bildirim[] =>
  Array.from({ length: adet }, (_, i) => ({ id: `n${i + 1}`, userId: 'u1', createdAt: damga(SIMDI - (adet - i) * GUN) }));

describe('zilBildirimleri — önce sırala, sonra kes', () => {
  it('arızanın kendisi: önbellek sırasıyla kesen `limit(10)` en yeni iki bildirimi düşürür; `zilBildirimleri` düşürmez', () => {
    const hepsi = bildirimler(12);
    const eskiSorgu = applyConstraints(hepsi.map(b => ({ id: b.id, data: { ...b } })), [where('userId', '==', 'u1'), limit(10)]);
    expect(eskiSorgu.map(d => d.id)).not.toContain('n12');
    expect(eskiSorgu.map(d => d.id)).not.toContain('n11');

    expect(zilBildirimleri(hepsi).map(b => b.id)).toEqual(['n12', 'n11', 'n10', 'n9', 'n8', 'n7', 'n6', 'n5', 'n4', 'n3']);
  });

  it(`en çok ${ZIL_BILDIRIM_SAYISI} kayıt döner; azsa hepsi, yeniden eskiye`, () => {
    expect(ZIL_BILDIRIM_SAYISI).toBe(10);
    expect(zilBildirimleri(bildirimler(523))).toHaveLength(10);
    expect(zilBildirimleri(bildirimler(3)).map(b => b.id)).toEqual(['n3', 'n2', 'n1']);
    expect(zilBildirimleri([])).toEqual([]);
  });

  it('damga ve ISO metin karışık olsa da zamana göre sıralar (sorguya `orderBy` koymak bunu metin olarak karşılaştırırdı)', () => {
    const karisik: Bildirim[] = [
      { id: 'damga-eski', userId: 'u1', createdAt: damga(SIMDI - 3 * GUN) },
      { id: 'metin-yeni', userId: 'u1', createdAt: new Date(SIMDI - 1 * GUN).toISOString() },
      { id: 'damga-en-yeni', userId: 'u1', createdAt: damga(SIMDI) },
    ];
    expect(zilBildirimleri(karisik).map(b => b.id)).toEqual(['damga-en-yeni', 'metin-yeni', 'damga-eski']);
  });

  it('girdiyi değiştirmez', () => {
    const hepsi = bildirimler(12);
    const once = hepsi.map(b => b.id);
    zilBildirimleri(hepsi);
    expect(hepsi.map(b => b.id)).toEqual(once);
  });
});

describe('hareketleriYenidenEskiye — stok hareketleri kesilmeden, zamana göre', () => {
  const cetpa = (id: string, ms: number) => ({ id, type: 'in' as const, productName: 'Ürün', quantity: 1, timestamp: damga(ms) });
  /** Ham Mikro satırı: `type` / `timestamp` YOK; zamanı `sth_tarih` (InventoryView.normalizeHareket aynı alanı okur). */
  const mikro = (id: string, ms: number) => ({ id, sth_stok_kod: 'DYO-001', sth_tarih: new Date(ms).toISOString(), source: 'mikro_sql' });

  it('önbelleğin SONUNA eklenen yeni kayıt listenin BAŞINA gelir', () => {
    const liste = [cetpa('eski', SIMDI - 5 * GUN), cetpa('orta', SIMDI - 2 * GUN), cetpa('yeni-kayit', SIMDI)];
    expect(hareketleriYenidenEskiye(liste).map(h => h.id)).toEqual(['yeni-kayit', 'orta', 'eski']);
  });

  it('Cetpa kaydı `timestamp`, ham Mikro satırı `sth_tarih` ile aynı listede sıralanır', () => {
    const liste = [mikro('m-eski', SIMDI - 4 * GUN), cetpa('c-orta', SIMDI - 2 * GUN), mikro('m-yeni', SIMDI - 1 * GUN), cetpa('c-en-yeni', SIMDI)];
    expect(hareketleriYenidenEskiye(liste).map(h => h.id)).toEqual(['c-en-yeni', 'm-yeni', 'c-orta', 'm-eski']);
  });

  it('zamanı çözülemeyen kayıt SONA düşer (1970 sayılıp sıraya girmez, «şimdi» sayılıp başa da geçmez)', () => {
    const liste = [
      { id: 'zamansiz', type: 'out' as const, productName: 'Ürün', quantity: 1, timestamp: undefined },
      { id: 'bekleyen', type: 'in' as const, productName: 'Ürün', quantity: 1, timestamp: { __op: 'serverTimestamp' } },
      cetpa('eski', SIMDI - 9 * GUN),
      cetpa('yeni', SIMDI),
    ];
    expect(hareketleriYenidenEskiye(liste).map(h => h.id)).toEqual(['yeni', 'eski', 'zamansiz', 'bekleyen']);
  });

  it('aynı zamanlı kayıtların sırası korunur (Mikro satırları gün çözünürlüğünde)', () => {
    const liste = [mikro('a', SIMDI), mikro('b', SIMDI), mikro('c', SIMDI)];
    expect(hareketleriYenidenEskiye(liste).map(h => h.id)).toEqual(['a', 'b', 'c']);
  });

  it('hiçbir kaydı düşürmez (1.640 satır girer, 1.640 çıkar) ve girdiyi değiştirmez', () => {
    const liste = Array.from({ length: 1640 }, (_, i) => mikro(`m${i}`, SIMDI - (1640 - i) * 3_600_000));
    const once = liste.map(h => h.id);
    const sirali = hareketleriYenidenEskiye(liste);
    expect(sirali).toHaveLength(1640);
    expect(sirali[0].id).toBe('m1639');
    expect(liste.map(h => h.id)).toEqual(once);
  });

  it('Stok sayfasına giden dilim sıralı listenin BAŞIDIR: en yeni 200', () => {
    expect(STOK_SAYFASI_HAREKET_SAYISI).toBe(200);
    const liste = Array.from({ length: 201 }, (_, i) => cetpa(`h${i}`, SIMDI - (201 - i) * 60_000));
    const dilim = hareketleriYenidenEskiye(liste).slice(0, STOK_SAYFASI_HAREKET_SAYISI);
    expect(dilim[0].id).toBe('h200');
    expect(dilim.map(h => h.id)).not.toContain('h0');
  });
});

describe('pencereIcindeYazildi — tekilleştirme EN YENİ kayda bakar', () => {
  it('arızanın kendisi: ilk eşleşme 3 gün önce, sonraki 2 saat önce yazılmış → pencere içinde', () => {
    const damgalar = [damga(SIMDI - 3 * GUN), damga(SIMDI - 2 * 3_600_000)];
    expect(pencereIcindeYazildi(damgalar, SIMDI, GUN)).toBe(true);
    expect(pencereIcindeYazildi([...damgalar].reverse(), SIMDI, GUN)).toBe(true);
  });

  it('eşleşmelerin hepsi pencereden eskiyse ya da hiç eşleşme yoksa: hayır', () => {
    expect(pencereIcindeYazildi([damga(SIMDI - 3 * GUN), damga(SIMDI - 2 * GUN)], SIMDI, GUN)).toBe(false);
    expect(pencereIcindeYazildi([], SIMDI, GUN)).toBe(false);
  });

  it('sınır: tam pencere kadar önce yazılan pencerenin DIŞINDADIR', () => {
    expect(pencereIcindeYazildi([damga(SIMDI - GUN)], SIMDI, GUN)).toBe(false);
    expect(pencereIcindeYazildi([damga(SIMDI - GUN + 1)], SIMDI, GUN)).toBe(true);
  });

  it('zamanı okunamayan kayıt «yeni» sayılmaz; ISO metin damga okunur', () => {
    expect(pencereIcindeYazildi([undefined, null, { __op: 'serverTimestamp' }], SIMDI, GUN)).toBe(false);
    expect(pencereIcindeYazildi([undefined, new Date(SIMDI - 3_600_000).toISOString()], SIMDI, GUN)).toBe(true);
  });
});
