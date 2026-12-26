/**
 * tamDokum.ts — gece yedeğindeki yerel tam dökümün karar mantığı.
 *
 * Kiracı yedeğinden (tenantBackup.ts) AYRIDIR: tam döküm `pg_dump` ile bütün veritabanını alır,
 * kiracıya verilmez. Dosya sistemi, süreç ve saat burada YOK; onları `scripts/backup-tenants.mjs` yapar.
 */
import path from 'node:path';

const GIB = 1024 ** 3;
/** Bu kadar boş alan yoksa döküm alınmaz (31.07.2026'da disk dolmuştu). */
const EN_AZ_BOS_BAYT = 5 * GIB;
const SON_DOKUM_KATI = 3;
const TUTULAN_GUN = 7;
const TOPLAM_TAVAN_BAYT = 2 * GIB;
/** Bundan yeni geçici dosya, hâlâ koşan başka bir sürece ait olabilir. */
const GECICI_OMUR_MS = 60 * 60_000;
const LIBPQ_SSL_KIPLERI = ['disable', 'allow', 'prefer', 'require', 'verify-ca', 'verify-full'];

/** `pg_dump` için sırayla denenecek yollar. */
export function pgDumpAdaylari({ pgDumpPath, platform, surumKlasorleri }: {
  pgDumpPath?: string;
  platform: string;
  surumKlasorleri: string[];
}): string[] {
  if (pgDumpPath) return [pgDumpPath];
  if (platform !== 'win32') return ['pg_dump'];
  const surumler = surumKlasorleri
    .filter(ad => /^\d+(\.\d+)*$/.test(ad))
    // Sayıca sıralama: metin sıralaması 9.6'yı 16'nın önüne koyar.
    .sort((a, b) => b.localeCompare(a, 'en', { numeric: true }));
  return [
    ...surumler.map(ad => path.win32.join('C:\\Program Files\\PostgreSQL', ad, 'bin', 'pg_dump.exe')),
    'pg_dump',
  ];
}

/**
 * Ayrıştırılmış bağlantı adresini (`pg-connection-string` `parse`) libpq ortam değişkenlerine çevirir.
 * Ayrıştırıcı eksik alanı boş dizgi ya da null verir; o alan için değişken HİÇ konmaz.
 */
export function baglantiOrtami({ host, port, user, password, database, sslmode }: {
  host?: string | null;
  port?: string | null;
  user?: string;
  password?: string;
  database?: string | null;
  sslmode?: unknown;
}): Record<string, string> {
  const ortam: Record<string, string> = {};
  // IPv6 adresi ayrıştırıcıdan köşeli ayraçla gelir; libpq ayraçsız ister.
  if (host) ortam.PGHOST = host.replace(/[[\]]/g, '');
  if (port) ortam.PGPORT = port;
  if (user) ortam.PGUSER = user;
  if (password) ortam.PGPASSWORD = password;
  if (database) ortam.PGDATABASE = database;
  // `no-verify` libpq'da yoktur; karşılığı sertifika doğrulamayan `require`.
  const kip = sslmode === 'no-verify' ? 'require' : sslmode;
  if (typeof kip === 'string' && LIBPQ_SSL_KIPLERI.includes(kip)) ortam.PGSSLMODE = kip;
  return ortam;
}

/** Disk koruması: dökümden önce boş alan yeterli mi? `sonDokumBayt` yoksa yalnız alt sınır bakılır. */
export function dokumAlinsinMi({ bosBayt, sonDokumBayt }: { bosBayt: number; sonDokumBayt?: number }): boolean {
  if (!(bosBayt >= EN_AZ_BOS_BAYT)) return false;
  return sonDokumBayt === undefined || bosBayt >= SON_DOKUM_KATI * sonDokumBayt;
}

/**
 * Saklama: silinecek dosya adları. UTC günü başına en yeni döküm, en yeni 7 gün, toplamda 2 GiB.
 * En yeni döküm hiçbir kuralla silinmez; tanınmayan adlara dokunulmaz.
 */
export function silinecekDokumler(
  dosyalar: { ad: string; bayt: number; zamanMs: number }[],
  simdiMs: number,
): string[] {
  const tamDokumler = dosyalar.filter(d => d.ad.startsWith('cetpa_tam_'));
  const silinecek = tamDokumler
    .filter(d => d.ad.endsWith('.dump.tmp') && simdiMs - d.zamanMs > GECICI_OMUR_MS)
    .map(d => d.ad);

  const gunler = new Set<string>();
  const tutulan: typeof dosyalar = [];
  for (const d of tamDokumler.filter(d => d.ad.endsWith('.dump')).sort((a, b) => b.zamanMs - a.zamanMs)) {
    const gun = new Date(d.zamanMs).toISOString().slice(0, 10);
    if (gunler.has(gun) || gunler.size >= TUTULAN_GUN) silinecek.push(d.ad);
    else {
      gunler.add(gun);
      tutulan.push(d);
    }
  }

  let toplam = tutulan.reduce((t, d) => t + d.bayt, 0);
  // `> 1`: tek döküm tavandan büyük olsa da kalır.
  while (tutulan.length > 1 && toplam > TOPLAM_TAVAN_BAYT) {
    const enEski = tutulan.pop();
    if (!enEski) break;
    toplam -= enEski.bayt;
    silinecek.push(enEski.ad);
  }
  return silinecek;
}
