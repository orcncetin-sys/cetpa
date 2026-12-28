// @vitest-environment node
/**
 * saklamaIsi.test.ts — YY-1.2 K4: saklama işi `server.ts`ten taşındı; sonuç koşturucuya döner, 35 günden eski koşu kayıtları silinir
 * (her işin SON `tamam` kaydı hariç). Gerçek SQL: PGlite + `docs` şeması canlıyla aynı sabitten.
 */
import { afterAll, beforeAll, beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { PGlite } from '@electric-sql/pglite';
import { DOCS_TABLOSU_DDL } from './docsSema';
import { saklamaIsiCalistir } from './saklamaIsi';
import type { SqlCalistirici } from './bakimKilidi';

const db = new PGlite();
const havuz = (ozel?: (sql: string, p?: unknown[]) => void): SqlCalistirici => ({
  query: async (sql, p) => {
    ozel?.(sql, p);
    const r = await db.query(sql, p);
    return { rows: r.rows as Array<Record<string, unknown>>, rowCount: r.affectedRows ?? 0 };
  },
});
/** Belge ekler ve `updated_at`'i `gunOnce` gün geriye alır. */
async function ekle(coll: string, id: string, data: Record<string, unknown>, gunOnce: number): Promise<void> {
  await db.query('INSERT INTO docs (coll, id, data) VALUES ($1, $2, $3::jsonb)', [coll, id, JSON.stringify(data)]);
  await db.query(`UPDATE docs SET updated_at = now() - ($3 || ' days')::interval WHERE coll = $1 AND id = $2`, [coll, id, String(gunOnce)]);
}
const kalanlar = async (coll: string): Promise<string[]> =>
  (await db.query('SELECT id FROM docs WHERE coll = $1 ORDER BY id', [coll])).rows.map(r => String((r as { id: unknown }).id));

beforeAll(async () => { await db.exec(DOCS_TABLOSU_DDL); });
afterAll(async () => { await db.close(); });
beforeEach(async () => { await db.query('DELETE FROM docs'); vi.spyOn(console, 'log').mockImplementation(() => undefined); vi.spyOn(console, 'error').mockImplementation(() => undefined); });
afterEach(() => { vi.restoreAllMocks(); });

const KURALLAR = [{ coll: 'clientErrors', gun: 90 }, { coll: 'auditLog', gun: 730 }];

describe('saklama işi', () => {
  it('havuz yok: atlandi, hiçbir şey yapılmaz', async () => {
    expect(await saklamaIsiCalistir({ havuz: null, kurallar: KURALLAR })).toEqual({ sonuc: 'atlandi' });
  });

  it('kurallara göre siler; silinen sayı ozet\'te; kurallar dışındaki koleksiyona dokunmaz', async () => {
    await ekle('clientErrors', 'e1', {}, 100);
    await ekle('clientErrors', 'e2', {}, 100);
    await ekle('clientErrors', 'e3', {}, 10);
    await ekle('auditLog', 'a1', {}, 400);                // 2 yıldan genç: kalır
    await ekle('orders', 'o1', {}, 5000);                 // kural yok: kalır
    const s = await saklamaIsiCalistir({ havuz: havuz(), kurallar: KURALLAR });
    expect(s).toEqual({ sonuc: 'tamam', ozet: { silinen: 2, kosuKaydiSilinen: 0, hizSilinen: 0 } });
    expect(await kalanlar('clientErrors')).toEqual(['e3']);
    expect(await kalanlar('auditLog')).toEqual(['a1']);
    expect(await kalanlar('orders')).toEqual(['o1']);
  });

  it('bir kural hata verirse: hata + adim-hatasi; öteki kurallar yine koşar; hata iletisi sonuca girmez', async () => {
    await ekle('clientErrors', 'e1', {}, 100);
    const h = havuz((sql, p) => { if (p?.[0] === 'bozuk') throw new Error('Zeynep Yıldız a@b.com'); });
    const s = await saklamaIsiCalistir({ havuz: h, kurallar: [{ coll: 'bozuk', gun: 1 }, ...KURALLAR] });
    expect(s).toMatchObject({ sonuc: 'hata', neden: 'adim-hatasi', ozet: { silinen: 1 } });
    expect(JSON.stringify(s)).not.toMatch(/Zeynep|a@b\.com/);
    expect(await kalanlar('clientErrors')).toEqual([]);
  });

  it('35 günden eski koşu kaydı silinir; işin SON `tamam` kaydı (eski olsa da) kalır; sayı ozet\'te', async () => {
    // kur: 3 eski tamam (40, 50, 60 gün) + 1 eski hata + 1 taze → en yeni `baslangic`'lı tamam (40 gün) kalır.
    await ekle('isKosulari', 'kur_1', { is: 'kur', sonuc: 'tamam', baslangic: '2026-11-02T00:00:00.000Z' }, 40);
    await ekle('isKosulari', 'kur_2', { is: 'kur', sonuc: 'tamam', baslangic: '2026-10-23T00:00:00.000Z' }, 50);
    await ekle('isKosulari', 'kur_3', { is: 'kur', sonuc: 'tamam', baslangic: '2026-10-13T00:00:00.000Z' }, 60);
    await ekle('isKosulari', 'kur_4', { is: 'kur', sonuc: 'hata', baslangic: '2026-11-01T00:00:00.000Z' }, 41);
    await ekle('isKosulari', 'kur_5', { is: 'kur', sonuc: 'hata', baslangic: '2026-12-11T00:00:00.000Z' }, 1);
    // aylık iş: yalnız eski tamam kaydı var → o kalır; taze atlandi kalır
    await ekle('isKosulari', 'aylik_1', { is: 'aylik-tam-senkron', sonuc: 'tamam', baslangic: '2026-10-01T00:00:00.000Z' }, 70);
    await ekle('isKosulari', 'aylik_2', { is: 'aylik-tam-senkron', sonuc: 'atlandi', baslangic: '2026-12-01T00:00:00.000Z' }, 11);
    // hiç tamam kaydı olmayan işin eski kaydı silinir (korunacak tamam yok)
    await ekle('isKosulari', 'saklama_1', { is: 'saklama', sonuc: 'hata', baslangic: '2026-10-01T00:00:00.000Z' }, 70);
    const s = await saklamaIsiCalistir({ havuz: havuz(), kurallar: [] });
    expect(s).toEqual({ sonuc: 'tamam', ozet: { silinen: 0, kosuKaydiSilinen: 4, hizSilinen: 0 } });
    expect(await kalanlar('isKosulari')).toEqual(['aylik_1', 'aylik_2', 'kur_1', 'kur_5']);
  });

  it('35 günden eski `kuruldu` kaydı SİLİNMEZ (çıpa kaybolmasın); aynı yaştaki başka kayıt silinir (D1-b)', async () => {
    await ekle('isKosulari', 'kuruldu_kur', { is: 'kur', sonuc: 'kuruldu', baslangic: '2026-10-01T00:00:00.000Z' }, 70);
    await ekle('isKosulari', 'kur_h', { is: 'kur', sonuc: 'hata', baslangic: '2026-10-01T00:00:00.000Z' }, 70);
    await saklamaIsiCalistir({ havuz: havuz(), kurallar: [] });
    expect(await kalanlar('isKosulari')).toEqual(['kuruldu_kur']);
  });
  it('koşu kaydı silme bloğu hata verirse: hata + adim-hatasi; saklama kuralları yine uygulanmıştır', async () => {
    await ekle('clientErrors', 'e1', {}, 100);
    const h = havuz((_sql, p) => { if (p?.[0] === 'isKosulari') throw new Error('kilit'); });
    const s = await saklamaIsiCalistir({ havuz: h, kurallar: KURALLAR });
    expect(s).toMatchObject({ sonuc: 'hata', neden: 'adim-hatasi', ozet: { silinen: 1, kosuKaydiSilinen: 0 } });
    expect(await kalanlar('clientErrors')).toEqual([]);
  });
});
