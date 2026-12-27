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

/** Yerel tam döküm bu yaşa gelince bayat sayılır. */
const BAYAT_SAAT = 26;
/** Bundan küçük döküm geçerli sayılmaz; gece betiğinin alt sınırıyla aynıdır. */
const EN_KUCUK_DOKUM_BAYT = 10 * 1024;
/** Aynı koşunun dökümü ile durum kaydı yakın zamanlıdır. */
const AYNI_KOSU_PAYI_MS = 5 * 60_000;
/** Gece betiğinin durum kaydına yazdığı hata sınıfları. */
const HATA_METINLERI: Record<string, string> = {
  'pg_dump-yok': 'pg_dump bulunamadı',
  'pg_dump-cikis': 'pg_dump hata ile çıktı',
  'pg_dump-sure': 'pg_dump süre sınırını aştı',
  'adres-okunamadi': 'veritabanı adresi okunamadı',
  'disk-yetersiz': 'boş disk alanı yetersiz, döküm alınmadı',
  'disk-olculemedi': 'boş disk alanı ölçülemedi, döküm alınmadı',
  'kucuk-dokum': 'döküm beklenenden küçük çıktı',
  'yazilamadi': 'yedek klasörüne yazılamadı',
};

/**
 * Bekçinin yerel tam döküm hükmü. `dokumler` yalnız `cetpa_tam_*.dump` dosyalarıdır.
 * Durum kaydındaki değer ayrıntıya AYNEN yazılmaz; yalnız sözlükteki metin yazılır.
 */
export function tamDokumHukmu({ durum, dokumler, simdiMs }: {
  durum: { zaman: string; sonuc: string } | null;
  dokumler: { bayt: number; zamanMs: number }[];
  simdiMs: number;
}): { ok: boolean; ayrinti: string } {
  const bilinen = durum && Object.hasOwn(HATA_METINLERI, durum.sonuc) ? HATA_METINLERI[durum.sonuc] : null;
  const enYeni = [...dokumler].sort((a, b) => b.zamanMs - a.zamanMs)[0];
  if (!enYeni) {
    return { ok: false, ayrinti: `döküm yok; ${bilinen ?? 'gece görevi henüz koşmadı ya da döküm üretmedi'}` };
  }

  const yasSaat = (simdiMs - enYeni.zamanMs) / 3_600_000;
  const saat = Math.floor(yasSaat);
  const durumYeni = durum !== null && Date.parse(durum.zaman) > enYeni.zamanMs - AYNI_KOSU_PAYI_MS;
  // Durum dökümden yeni ve sonuç `tamam` değilse son koşu başarısızdır.
  const hata = durumYeni && durum.sonuc !== 'tamam' ? bilinen ?? 'bilinmeyen neden' : null;

  if (yasSaat >= BAYAT_SAAT || enYeni.bayt < EN_KUCUK_DOKUM_BAYT) {
    return { ok: false, ayrinti: `son döküm ${saat} saat önce; ${hata ?? `gece görevi son ${BAYAT_SAAT} saatte döküm üretmedi`}` };
  }
  if (hata) return { ok: false, ayrinti: `son koşu başarısız: ${hata}; eldeki döküm ${saat} saat önceki` };

  const mb = (bayt: number) => (bayt / 1024 ** 2).toFixed(1);
  const toplam = dokumler.reduce((t, d) => t + d.bayt, 0);
  const not = durum === null ? '; durum kaydı yok' : durumYeni ? '' : '; durum kaydı güncel değil';
  return {
    ok: true,
    ayrinti: `son döküm ${saat} saat önce, ${mb(enYeni.bayt)} MB; tutulan ${dokumler.length} döküm, toplam ${mb(toplam)} MB${not}`,
  };
}
