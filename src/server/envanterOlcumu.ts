/**
 * envanterOlcumu.ts — envanter ölçümünün okuma sırası: canlı kiracı kümesi → kiracı kırılımı → stok tutarlılığı → yapılandırma.
 * Yalnız okur. Her bölüm kendi `try`'ındadır; ölçülemeyen bölüm `{ hata: true }` olur ve bir kez günlenir. Günlüğe yalnız bölüm
 * adı ve hata sınıfı yazılır (ileti, sorgu metni, damga, veritabanı adı yazılmaz). Okumalar tek anlık görüntü değildir.
 */
import { hataSinifi } from './acilisTani.js';
import { canliKiraciKumesi } from './kiraciOrtami.js';
import { KIRILIM_SORGUSU, KULLANICI_SORGUSU, kiraciKirilimi, type KiraciKirilimi } from './envanterKiraci.js';
import {
  DEPO_SORGUSU, HAREKET_SORGUSU, KART_SORGUSU, KONUM_SORGUSU, STOK_SATIR_SINIRI, stokTutarliligi, type StokTutarliligi,
} from './envanterStok.js';
import { yapilandirmaVarligi, type YapilandirmaVarligi } from './envanterYapilandirma.js';

export interface EnvanterHavuzu {
  query: (sql: string, params?: unknown[]) => Promise<{ rows: Array<Record<string, unknown>> }>;
}
export interface EnvanterSecenegi { ortam?: Readonly<Record<string, string | undefined>>; stokSatirSiniri?: number }

type Hata = { hata: true };
export interface EnvanterOlcumu {
  kiraci: KiraciKirilimi | Hata;
  stok: StokTutarliligi | Hata;
  yapilandirma: YapilandirmaVarligi | Hata;
  ozet: { bolum: 3; olculen: number; hatali: string[] };
}

const gunle = (bolum: string, sinif: string): void => { console.error('[/api/ops/envanter]', bolum, sinif); };
const sinifi = (e: unknown): string => hataSinifi(e instanceof Error ? e.message : String(e)) ?? 'diger';

export async function envanterOlc(pool: EnvanterHavuzu, secenek: EnvanterSecenegi = {}): Promise<EnvanterOlcumu> {
  const { ortam = process.env, stokSatirSiniri = STOK_SATIR_SINIRI } = secenek;
  const hatali: string[] = [];

  async function bolum<T extends object>(ad: string, olc: () => Promise<T | Hata | 'satirSiniri'>): Promise<T | Hata> {
    let neden: string;
    try {
      const sonuc = await olc();
      if (typeof sonuc !== 'string' && !('hata' in sonuc)) return sonuc;
      neden = typeof sonuc === 'string' ? sonuc : 'sayac';
    } catch (e) {
      neden = sinifi(e);
    }
    hatali.push(ad);
    gunle(ad, neden);
    return { hata: true };
  }

  // Küme bir kez kurulur, iki bölüme verilir. Kurulamazsa tek günlük satırı yazılır.
  let kume: Set<string> | null = null;
  try {
    const { rows } = await pool.query(KULLANICI_SORGUSU, ['users']);
    kume = canliKiraciKumesi(rows.map(r => ({ id: String(r.id), veri: { role: r.rol, companyId: r.cid } })), ortam);
  } catch (e) {
    gunle('kume', sinifi(e));
  }

  let kiraci: KiraciKirilimi | Hata = { hata: true };
  let stok: StokTutarliligi | Hata = { hata: true };
  if (kume === null) {
    hatali.push('kiraci', 'stok');
  } else {
    const canli = kume;
    kiraci = await bolum<KiraciKirilimi>('kiraci', async () => kiraciKirilimi((await pool.query(KIRILIM_SORGUSU)).rows, canli));
    stok = await bolum<StokTutarliligi>('stok', async () => {
      // Sınırdan bir fazlası istenir; fazlası geldiyse kısmi veriyle eşleşme sayılmaz.
      const oku = async (sql: string, koleksiyon: string) => {
        const { rows } = await pool.query(sql, [koleksiyon, stokSatirSiniri + 1]);
        return rows.length > stokSatirSiniri ? null : rows;
      };
      const kartlar = await oku(KART_SORGUSU, 'inventory');
      if (!kartlar) return 'satirSiniri';
      const depo = await oku(DEPO_SORGUSU, 'warehouseItems');
      if (!depo) return 'satirSiniri';
      const konum = await oku(KONUM_SORGUSU, 'locationStocks');
      if (!konum) return 'satirSiniri';
      const hareket = await oku(HAREKET_SORGUSU, 'inventoryMovements');
      if (!hareket) return 'satirSiniri';
      return stokTutarliligi({ kartlar, depo, konum, hareket }, canli);
    });
  }

  const yapilandirma = await bolum<YapilandirmaVarligi>('yapilandirma', async () =>
    yapilandirmaVarligi((await pool.query('SELECT current_database() AS ad')).rows[0]?.ad, ortam));

  return { kiraci, stok, yapilandirma, ozet: { bolum: 3, olculen: 3 - hatali.length, hatali } };
}
