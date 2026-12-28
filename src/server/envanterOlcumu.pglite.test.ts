// @vitest-environment node
/**
 * envanterOlcumu.pglite.test.ts — `envanterOlc` GERÇEK PostgreSQL motorunda (PGlite), sunucu açılmadan. Tablo `docsSema.ts`'ten.
 * Sorgu metinleri burada açık yazılır ve tam eşitlikle sabitlenir. Veri uydurmadır.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from 'vitest';
import { PGlite } from '@electric-sql/pglite';
import { DOCS_TABLOSU_DDL } from './docsSema';
import { envanterOlc, type EnvanterHavuzu, type EnvanterOlcumu } from './envanterOlcumu';
import type { KiraciKirilimi } from './envanterKiraci';
import type { StokTutarliligi } from './envanterStok';

let db: PGlite;
let sorgular: Array<{ sql: string; params: unknown[] | undefined }> = [];
const havuz: EnvanterHavuzu = {
  query: async (sql, params) => {
    sorgular.push({ sql, params });
    const r = await db.query<Record<string, unknown>>(sql, params);
    return { rows: r.rows };
  },
};
/** `ham`: belge kökü olduğu gibi JSON'a çevrilir (nesne olmayan kök de olabilir). */
const koy = (coll: string, id: string, ham: unknown) =>
  db.query('INSERT INTO docs (coll, id, data) VALUES ($1, $2, $3::jsonb)', [coll, id, JSON.stringify(ham)]);

const A = 'kiraci-alfa-q7';
const B = 'kiraci-beta-q7';
const ESKI = 'kiraci-eski-q7';
const DIS = 'dis-sistem-firma-q7';
const olc = (secenek: { stokSatirSiniri?: number } = {}) => envanterOlc(havuz, { ortam: {}, ...secenek });
const kiraci = (r: EnvanterOlcumu): KiraciKirilimi => { if ('hata' in r.kiraci) throw new Error('kiracı düştü'); return r.kiraci; };
const stok = (r: EnvanterOlcumu): StokTutarliligi => { if ('hata' in r.stok) throw new Error('stok düştü'); return r.stok; };
const damgaHali = async (): Promise<Record<string, unknown>> =>
  (await db.query<Record<string, unknown>>('SELECT count(*)::int AS n, max(updated_at)::text AS son FROM docs')).rows[0];

let hataGunlugu: ReturnType<typeof vi.spyOn>;
beforeAll(async () => { db = new PGlite(); await db.exec(DOCS_TABLOSU_DDL); }, 60_000);
afterAll(async () => { await db.close(); });
beforeEach(async () => {
  await db.exec('DELETE FROM docs');
  sorgular = [];
  hataGunlugu = vi.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => { hataGunlugu.mockRestore(); });

const KULLANICILAR = async () => {
  await koy('users', 'kul-a-q7', { role: 'Admin', companyId: A });
  await koy('users', 'kul-b-q7', { role: 'Admin', companyId: B });
};

const BEKLENEN_SORGULAR = [
  { sql: `SELECT id, data->'role' AS rol, data->'companyId' AS cid FROM docs WHERE coll = $1`, params: ['users'] },
  {
    sql: `SELECT coll,
  CASE
    WHEN jsonb_typeof(data) IS DISTINCT FROM 'object' THEN 'kokNesneDegil'
    WHEN NOT (data ? 'companyId') THEN 'yok'
    WHEN jsonb_typeof(data->'companyId') = 'null' THEN 'nul'
    WHEN jsonb_typeof(data->'companyId') <> 'string' THEN 'metinDisi'
    WHEN data->>'companyId' = '' THEN 'bos'
    ELSE 'dolu' END AS bicim,
  CASE WHEN jsonb_typeof(data) = 'object' AND jsonb_typeof(data->'companyId') = 'string' AND data->>'companyId' <> ''
       THEN data->>'companyId' END AS damga,
  count(*)::int AS satir
FROM docs GROUP BY 1, 2, 3`,
    params: undefined,
  },
  { sql: `SELECT id, CASE WHEN jsonb_typeof(data->'companyId') = 'string' THEN data->>'companyId' END AS cid, data->'sku' AS sku, data->'stockLevel' AS sl, data->'quantity' AS q FROM docs WHERE coll = $1 LIMIT $2`, params: ['inventory', 200001] },
  { sql: `SELECT id, CASE WHEN jsonb_typeof(data->'companyId') = 'string' THEN data->>'companyId' END AS cid, data->'sku' AS sku, data->'quantity' AS q FROM docs WHERE coll = $1 LIMIT $2`, params: ['warehouseItems', 200001] },
  { sql: `SELECT CASE WHEN jsonb_typeof(data->'companyId') = 'string' THEN data->>'companyId' END AS cid, data->'productId' AS urun, data->'quantity' AS q FROM docs WHERE coll = $1 LIMIT $2`, params: ['locationStocks', 200001] },
  { sql: `SELECT CASE WHEN jsonb_typeof(data->'companyId') = 'string' THEN data->>'companyId' END AS cid, data->'productId' AS urun, data->'sth_stok_kod' AS kod, data->'orderId' AS siparis, data->'type' AS tur FROM docs WHERE coll = $1 LIMIT $2`, params: ['inventoryMovements', 200001] },
  { sql: 'SELECT current_database() AS ad', params: undefined },
];

describe('envanterOlc — gerçek SQL', () => {
  it('boş tablo: üç bölüm de sıfırlarla ölçülür', async () => {
    const r = await olc();
    expect(r.ozet).toEqual({ bolum: 3, olculen: 3, hatali: [] });
    const k = kiraci(r);
    expect([k.canliKiraci, k.damgalar, k.koleksiyonlar, k.koleksiyonKesildi]).toEqual([0, [], [], false]);
    expect(k.bicim).toEqual({ dolu: 0, yok: 0, nul: 0, bos: 0, metinDisi: 0, kokNesneDegil: 0 });
    const s = stok(r);
    expect([s.kart.toplam, s.depo.toplam, s.konum.toplam, s.hareket.toplam]).toEqual([0, 0, 0, 0]);
    expect(r.yapilandirma).toMatchObject({ veritabani: { denemeSonEki: false } });
    expect(hataGunlugu).not.toHaveBeenCalled();
  });

  it('altı biçim kovası ve nesne olmayan kökler', async () => {
    await KULLANICILAR();
    await koy('checks', 'b1', { companyId: A });
    await koy('checks', 'b2', {});
    await koy('checks', 'b3', { companyId: null });
    await koy('checks', 'b4', { companyId: '' });
    await koy('checks', 'b5', { companyId: 7 });
    await koy('checks', 'b6', ['x']);
    await koy('checks', 'b7', 'metin');
    await koy('checks', 'b8', 'companyId');                        // kök tam bu dizge
    await koy('checks', 'b9', ['companyId']);                      // öğesi bu dizge olan dizi
    const k = kiraci(await olc());
    const c = k.koleksiyonlar.find(x => x.ad === 'checks');
    expect(c?.bicim).toEqual({ dolu: 1, yok: 1, nul: 1, bos: 1, metinDisi: 1, kokNesneDegil: 4 });
    expect(c?.satir).toBe(9);
    // Anahtar yokluğu yüklemi son iki biçimi saymaz; burada `kokNesneDegil` sayılırlar.
    const eski = await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM docs WHERE coll = 'checks' AND NOT (data ? 'companyId')`);
    expect(eski.rows[0].n).toBe(3);                                // b2, b6, b7
  });

  it('iki canlı kiracı, eski damga, `system`, sınıfsız koleksiyon ve ayar belgesindeki dış kimlik; sorgu metinleri; yalnız okuma', async () => {
    await KULLANICILAR();
    await koy('checks', 'c1', { companyId: A });
    await koy('checks', 'c2', { companyId: A });
    await koy('checks', 'c3', { companyId: B });
    await koy('checks', 'c4', { companyId: ESKI });
    await koy('checks', 'c5', { companyId: 'system' });
    await koy('uydurmaKoleksiyon', 'u1', { companyId: B });
    await koy('settings', 'entegrasyon', { companyId: DIS });
    const once = await damgaHali();
    const r = await olc();
    expect(await damgaHali()).toEqual(once);

    expect(sorgular).toEqual(BEKLENEN_SORGULAR);
    for (const s of sorgular) expect(s.sql.trimStart().startsWith('SELECT')).toBe(true);

    const k = kiraci(r);
    expect(k.canliKiraci).toBe(2);
    expect(k.damgalar.map(d => [d.etiket, d.tur, d.satir, d.koleksiyon])).toEqual([
      ['k1', 'canli', 3, 2], ['k2', 'canli', 3, 3], ['k3', 'sistem', 1, 1], ['k4', 'eski', 1, 1],
    ]);
    expect(k.ayarDamga).toEqual({ satir: 1 });
    expect(k.koleksiyonlar.find(x => x.ad === 'uydurmaKoleksiyon')?.sinif).toBe('sinifsiz');
    expect(k.damgalar.reduce((t, d) => t + d.satir, 0) + k.digerDamga.satir + k.ayarDamga.satir).toBe(k.bicim.dolu);
    const metin = JSON.stringify(r);
    for (const yasak of [A, B, ESKI, DIS, 'kul-a-q7', 'entegrasyon']) expect(metin).not.toContain(yasak);
  });

  it('küme ortamdaki kiracıyı ve `companyId`si olmayan rollü kullanıcının kimliğini sayar; bayraklar verilen ortamdandır', async () => {
    await koy('users', 'sahip-uid-q7', { role: 'Admin' });
    await koy('checks', 'c1', { companyId: 'sahip-uid-q7' });
    await koy('checks', 'c2', { companyId: B });
    const r = await envanterOlc(havuz, { ortam: { SERVER_TENANT_COMPANY_ID: B, CETPA_KIP: 'x' } });
    const k = kiraci(r);
    expect(k.canliKiraci).toBe(2);
    expect(k.damgalar.map(d => d.tur)).toEqual(['canli', 'canli']);
    expect(r.yapilandirma).toMatchObject({ ortam: { SERVER_TENANT_COMPANY_ID: true, CETPA_KIP: true, SESSION_TOKEN_SECRET: false } });
  });

  it('stok eşleşmeleri gerçek SQL değer türleriyle (sayı, metin, null, sayı damga)', async () => {
    await KULLANICILAR();
    await koy('inventory', 'kart-1', { companyId: A, sku: 'SKU-1', stockLevel: 5, quantity: null });
    await koy('inventory', 'kart-2', { companyId: A, sku: ' SKU-2 ', stockLevel: '3' });
    await koy('inventory', 'kart-3', { companyId: 7, sku: 'SKU-3', stockLevel: 1 });
    await koy('warehouseItems', 'mikro-SKU-1', { companyId: A, sku: 'SKU-1', quantity: 4 });
    await koy('warehouseItems', 'mikro-SKU-2', { companyId: A, sku: 'SKU-2', quantity: 3 });
    await koy('locationStocks', 'yer-1', { companyId: A, productId: 'kart-1', quantity: 9 });
    await koy('inventoryMovements', 'h1', { companyId: A, sth_stok_kod: 'SKU-1', orderId: 'sip-1' });
    await koy('inventoryMovements', 'h2', { companyId: A, productId: 'kart-1', type: 'in' });
    await koy('inventoryMovements', 'h3', { companyId: A, productId: 12, type: null });
    const s = stok(await olc());
    expect([s.kart.toplam, s.kart.etiketsiz, s.kart.canli]).toEqual([3, 1, 2]);
    expect(s.kart.stockLevel).toMatchObject({ sayi: 1, sayisalMetin: 1 });
    expect(s.kart.quantity.yok).toBe(2);
    expect(s.kart.skuKirpmaFarki).toBe(1);
    expect([s.depo.eslesen, s.depo.miktarFarkli, s.depo.miktarKarsilastirilamadi]).toEqual([2, 1, 1]);
    expect(s.depo.kimlik.eski).toBe(2);
    expect([s.konum.kartsiz, s.konum.kartMiktariniAsanUrun]).toEqual([0, 1]);
    expect(s.hareket.aile).toEqual({ mikro: 1, cetpa: 1, diger: 1 });
    expect(s.hareket.kartaBaglanmayan).toEqual({ mikro: 0, cetpa: 0 });
    expect([s.hareket.siparisBagli, s.hareket.tur.giris]).toEqual([1, 1]);
  });

  it('satır sınırı: sınıra eşit ölçülür, fazlası yalnız stok bölümünü düşürür', async () => {
    await koy('inventory', 's1', {});
    await koy('inventory', 's2', {});
    expect(stok(await olc({ stokSatirSiniri: 2 })).kart.toplam).toBe(2);
    expect(hataGunlugu).not.toHaveBeenCalled();

    await koy('inventory', 's3', {});
    const r = await olc({ stokSatirSiniri: 2 });
    expect(r.stok).toEqual({ hata: true });
    expect(r.ozet).toEqual({ bolum: 3, olculen: 2, hatali: ['stok'] });
    expect(kiraci(r).bicim.yok).toBe(3);
    expect(r.yapilandirma).toHaveProperty('ortam');
    expect(hataGunlugu.mock.calls).toEqual([['[/api/ops/envanter]', 'stok', 'satirSiniri']]);
  });

  it.each(['warehouseItems', 'locationStocks', 'inventoryMovements'])('satır sınırı: %s koleksiyonunda da uygulanır', async coll => {
    for (const id of ['s1', 's2']) await koy(coll, id, {});
    const r = await olc({ stokSatirSiniri: 1 });
    expect(r.stok).toEqual({ hata: true });
    expect(hataGunlugu.mock.calls).toEqual([['[/api/ops/envanter]', 'stok', 'satirSiniri']]);
  });
});
