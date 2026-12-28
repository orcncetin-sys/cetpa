/**
 * saklamaIsi.ts — KVKK / log saklama süresi temizliği (YY-1.2 K4; 12.12.2026). `server.ts`ten TAŞINDI: havuz ve kural listesi
 * parametreyle verilir (testlenebilir); `server.ts` yalnız `zamanla('15 8 * * *', kosturucu('saklama', …))` ile çağırır.
 *
 * Saklama kuralları ve süreleri DEĞİŞMEDİ (`SAKLAMA_KURALLARI`, opsWatchdog.ts). Eklenen tek şey: `isKosulari` koşu kayıtlarının
 * 35 günden eskileri AYRI bir blokta silinir (KVKK saklama kuralları listesine GİRMEZ); her işin SON `tamam` kaydı silinmez
 * (bekçinin «son başarılı koşu» ölçüsü kaybolmasın); `kuruldu_<is>` kayıtları da silinmez (bekçinin «hiç tamam yok» çıpası). Silinen sayılar `ozet`e girer; herhangi bir kural hata verdiyse `hata`.
 *
 * Hız sayacı tablosu (`hiz_sayaclari`, `hizDeposu.ts`) da AYRI bir blokta budanır: 90 günden eski günler silinir. Tablo henüz
 * yoksa (`42P01`) blok sessizce atlanır.
 */
import type { SqlCalistirici } from './bakimKilidi.js';
import type { GovdeDonusu } from './isKosturucu.js';
import { ISKOSULARI_KOLEKSIYONU } from './isKosturucu.js';
import { isGunu } from './zamanla.js';

export const KOSU_KAYDI_SAKLAMA_GUN = 35;
export const HIZ_SAKLAMA_GUN = 90;

export async function saklamaIsiCalistir(d: { havuz: SqlCalistirici | null; kurallar: ReadonlyArray<{ coll: string; gun: number }> }): Promise<GovdeDonusu> {
  if (!d.havuz) return { sonuc: 'atlandi' };
  const havuz = d.havuz;
  let silinen = 0;
  let hatali = false;
  for (const { coll, gun } of d.kurallar) {
    try {
      // updated_at kolonu uzerinden: dokuman icindeki timestamp bicimleri
      // (Firestore Timestamp / ISO string / epoch) tutarsiz olabiliyor,
      // updated_at ise her yazimda sunucu tarafindan set ediliyor.
      const { rowCount } = await havuz.query(
        `DELETE FROM docs WHERE coll = $1 AND updated_at < now() - ($2 || ' days')::interval`,
        [coll, String(gun)],
      );
      if (rowCount) console.log(`[saklama] ${coll}: ${rowCount} kayit silindi (>${gun} gun)`);
      silinen += rowCount ?? 0;
    } catch (e) {
      console.error(`[saklama] ${coll} temizlenemedi:`, (e as Error).message);
      hatali = true;   // bekci koşu kaydında `hata` görür
    }
  }

  // İş koşu kayıtları: ayrı blok. Her işin son `tamam` kaydı (en yeni `baslangic`) korunur.
  let kosuKaydiSilinen = 0;
  try {
    const { rowCount } = await havuz.query(
      `DELETE FROM docs WHERE coll = $1 AND updated_at < now() - ($2 || ' days')::interval
         AND COALESCE(data->>'sonuc', '') <> 'kuruldu'
         AND id NOT IN (SELECT DISTINCT ON (data->>'is') id FROM docs
                         WHERE coll = $1 AND data->>'sonuc' = 'tamam'
                         ORDER BY data->>'is', data->>'baslangic' DESC)`,
      [ISKOSULARI_KOLEKSIYONU, String(KOSU_KAYDI_SAKLAMA_GUN)],
    );
    kosuKaydiSilinen = rowCount ?? 0;
    if (kosuKaydiSilinen) console.log(`[saklama] ${ISKOSULARI_KOLEKSIYONU}: ${kosuKaydiSilinen} kayit silindi (>${KOSU_KAYDI_SAKLAMA_GUN} gun)`);
  } catch (e) {
    console.error(`[saklama] ${ISKOSULARI_KOLEKSIYONU} temizlenemedi:`, (e as Error).message);
    hatali = true;
  }

  // Hız sayacı günlük histogramı: ayrı blok. Sınır İstanbul günüyle (satırlar o günle yazılır).
  let hizSilinen = 0;
  try {
    const sinir = isGunu(new Date(Date.now() - HIZ_SAKLAMA_GUN * 86_400_000));
    const { rowCount } = await havuz.query('DELETE FROM hiz_sayaclari WHERE gun < $1::date', [sinir]);
    if (rowCount) {
      hizSilinen = rowCount;
      console.log(`[saklama] hiz_sayaclari: ${rowCount} kayit silindi (>${HIZ_SAKLAMA_GUN} gun)`);
    }
  } catch (e) {
    // Tablo yoksa budanacak bir şey de yoktur.
    if ((e as { code?: unknown }).code !== '42P01') {
      console.error('[saklama] hiz_sayaclari temizlenemedi:', (e as Error).message);
      hatali = true;
    }
  }
  return { sonuc: hatali ? 'hata' : 'tamam', ...(hatali ? { neden: 'adim-hatasi' as const } : {}), ozet: { silinen, kosuKaydiSilinen, hizSilinen } };
}
