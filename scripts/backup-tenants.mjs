/**
 * backup-tenants.mjs — HER KİRACIYI KENDİ hesabına yedekler.
 *
 * 2026-08-21 kararı: "her yeni şirket kendi setup'ını gerektirsin."
 * Önceki durum tek bir pg_dump'tı ve TÜM kiracıları birlikte alıyordu — çok
 * kiracılı bir SaaS'te kabul edilemez: bir müşteriye yedeğini vermek
 * diğerlerinin verisini de vermek olurdu.
 *
 * Her kiracı `backupConfigs` koleksiyonunda kendi rclone remote'unu tanımlar.
 * Kurulum yapılmamış kiracı SESSİZCE ATLANMAZ — sayılır ve raporlanır; aksi
 * halde "yedeklendiğini sanan ama yedeklenmeyen müşteri" ortaya çıkar.
 *
 * TAM DÖKÜM: kiracı yedeği `pg_dump` kullanmaz; yerel tam döküm ayrıdır, kiracıya verilmez. `--company` yokken her koşuda
 * kiracı akışından ÖNCE `BACKUP_DIR/tam/` altına alınır (bkz. docs/YEDEK-RCLONE.md).
 *
 * ÇALIŞTIRMA — `tsx` ŞART (düz `node` DEĞİL):
 *   node --import tsx scripts/backup-tenants.mjs
 *   node --import tsx scripts/backup-tenants.mjs --company <companyId>
 *
 * Sebep: planlama mantığı src/lib/tenantBackup.ts'te testli olarak duruyor
 * (tenantBackup.test.ts, 8 test) ve düz node .ts import edemez. Uygulamanın
 * kendisi de aynı şekilde koşuyor (NSSM: `node --import tsx server.ts`), tsx
 * normal bir bağımlılık — sunucuda zaten kurulu.
 */

import { execFile } from 'child_process';
import { promisify } from 'util';
import {
  createWriteStream, mkdirSync, statSync, existsSync, readdirSync, rmSync, renameSync, statfsSync, writeFileSync,
} from 'fs';
import { join, dirname, basename, isAbsolute } from 'path';
import { createGzip } from 'zlib';
import { pipeline } from 'stream/promises';
import { Readable } from 'stream';
import pg from 'pg';
import { parse as adresCoz } from 'pg-connection-string';
import dotenv from 'dotenv';
import {
  yedekPlani, KIRACI_SORGUSU, ETIKETSIZ_SAYIM_SORGUSU,
} from '../src/lib/tenantBackup.js';
import { pgDumpAdaylari, baglantiOrtami, dokumAlinsinMi, silinecekDokumler } from '../src/lib/tamDokum.js';

dotenv.config({ quiet: true });
// Deneme kipinde yedek alınmaz; kuralın sahibi `src/server/calismaKipi.ts` (yalnız tam `deneme`). İlk klasör / veritabanı / uzak işlemden ÖNCE.
if (process.env.CETPA_KIP === 'deneme') { console.log('Deneme ortamı (CETPA_KIP=deneme): yedek alınmadı.'); process.exit(0); }
const execFileAsync = promisify(execFile);

const DATABASE_URL = process.env.DATABASE_URL;
if (!DATABASE_URL) { console.error('DATABASE_URL eksik.'); process.exit(1); }

const RCLONE = process.env.RCLONE_PATH || 'rclone';
const LOCAL_DIR = process.env.BACKUP_DIR || 'C:\\cetpa\\backups';
const UPLOAD_ROOT = process.env.UPLOAD_DIR || join(process.cwd(), 'uploads');
const DB_PREFIX = 'db-backups/';
const UPLOADS_PREFIX = 'uploads-backups/';
const LOCAL_RETENTION_DAYS = 3;
// Kökteki 3 günlük silme desenleri alt klasöre bakmaz; tam dökümler bu yüzden ayrı klasörde.
const TAM_DIZIN = join(LOCAL_DIR, 'tam');
const TAM_DOKUM_SURE_MS = 10 * 60_000;
const EN_KUCUK_DOKUM_BAYT = 10 * 1024;
// Miras kalırsa dökümü başka sunucuya / veritabanına götürebilecek libpq değişkenleri (servis dosyası ortam değişkenlerinden önce gelir).
const LIBPQ_DEGISKENLERI = ['PGHOST', 'PGHOSTADDR', 'PGPORT', 'PGUSER', 'PGPASSWORD', 'PGDATABASE', 'PGSSLMODE', 'PGSERVICE', 'PGSERVICEFILE'];

const argCompany = (() => {
  const i = process.argv.indexOf('--company');
  return i > -1 ? process.argv[i + 1] : null;
})();

mkdirSync(LOCAL_DIR, { recursive: true });
const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);

const pool = new pg.Pool({ connectionString: DATABASE_URL });

async function rclone(args) {
  const { stdout } = await execFileAsync(RCLONE, args, { maxBuffer: 32 * 1024 * 1024 });
  return stdout;
}

/** Yükle + DOĞRULA — "yükledim" demek yetmez, uzakta var mı ve boyutu tutuyor mu. */
async function yukleVeDogrula(yerelYol, remote, uzakYol) {
  const beklenen = statSync(yerelYol).size;
  await rclone(['copyto', yerelYol, `${remote}/${uzakYol}`]);
  const kayitlar = JSON.parse((await rclone(['lsjson', `${remote}/${uzakYol}`])) || '[]');
  const uzak = Array.isArray(kayitlar) ? kayitlar[0] : null;
  if (!uzak) throw new Error(`yukleme sonrasi dosya uzakta BULUNAMADI: ${uzakYol}`);
  if (Number(uzak.Size) !== beklenen) {
    throw new Error(`boyut UYUSMUYOR: yerel ${beklenen} B, uzak ${uzak.Size} B — yukleme yarim`);
  }
  return beklenen;
}

/** Kiracının satırlarını NDJSON.gz olarak yazar. Satır satır akıtılır (bellek şişmesin). */
async function kiraciExport(companyId, hedefYol) {
  const client = await pool.connect();
  let satir = 0;
  try {
    const { rows } = await client.query(KIRACI_SORGUSU, [companyId]);
    satir = rows.length;
    const kaynak = Readable.from(rows.map(r => JSON.stringify(r) + '\n'));
    await pipeline(kaynak, createGzip(), createWriteStream(hedefYol));
  } finally {
    client.release();
  }
  return satir;
}

// ── Yerel tam döküm ─────────────────────────────────────────────────────────
// Günlüğe ve durum dosyasına yalnız hata SINIFI yazılır: ham hata iletisi adres, kullanıcı adı ya da yol taşıyabilir.
class DokumHatasi extends Error {
  constructor(sinif, cikisKodu = null) {
    super(sinif);
    this.sinif = sinif;
    this.cikisKodu = cikisKodu;
  }
}

/** `tam/` içindeki dosyalar (klasörler hariç). */
function tamDosyalari() {
  return readdirSync(TAM_DIZIN, { withFileTypes: true })
    .filter(g => g.isFile())
    .map(g => {
      const s = statSync(join(TAM_DIZIN, g.name));
      return { ad: g.name, bayt: s.size, zamanMs: s.mtimeMs };
    });
}

const tamDokumDosyalari = () => tamDosyalari().filter(d => d.ad.startsWith('cetpa_tam_') && d.ad.endsWith('.dump'));

async function tamKlasorHazirla() {
  mkdirSync(TAM_DIZIN, { recursive: true, mode: 0o700 });
  if (process.platform !== 'win32') return;
  try {
    // Yalnız Administrators (S-1-5-32-544) ve SYSTEM (S-1-5-18); devralınan izinler kaldırılır.
    await execFileAsync('icacls', [TAM_DIZIN, '/inheritance:r', '/grant:r', '*S-1-5-32-544:(OI)(CI)F', '*S-1-5-18:(OI)(CI)F'], { windowsHide: true });
  } catch {
    console.warn('UYARI tam dokum: klasor izni daraltilamadi');
  }
}

/** Disk dolmasın: yer yoksa ya da ölçülemiyorsa döküm alınmaz. */
function diskKorumasi() {
  let bosBayt;
  try {
    const { bavail, bsize } = statfsSync(TAM_DIZIN);
    bosBayt = bavail * bsize;
  } catch {
    throw new DokumHatasi('disk-olculemedi');
  }
  const sonDokum = tamDokumDosyalari().sort((a, b) => b.zamanMs - a.zamanMs)[0];
  if (!dokumAlinsinMi({ bosBayt, sonDokumBayt: sonDokum?.bayt })) throw new DokumHatasi('disk-yetersiz');
}

function pgDumpYolu() {
  let surumKlasorleri = [];
  if (process.platform === 'win32') {
    // Klasör yoksa aday listesi yalnız PATH'teki `pg_dump` kalır.
    try { surumKlasorleri = readdirSync('C:\\Program Files\\PostgreSQL'); } catch { /* kurulum klasörü yok */ }
  }
  const verilen = process.env.PG_DUMP_PATH;
  const adaylar = pgDumpAdaylari({ pgDumpPath: verilen, platform: process.platform, surumKlasorleri });
  if (verilen) {
    if (!existsSync(verilen)) throw new DokumHatasi('pg_dump-yok');
    return adaylar[0];
  }
  return adaylar.find(a => isAbsolute(a) && existsSync(a)) ?? 'pg_dump';
}

/** Bağlantı bilgisi komut satırına DEĞİL, libpq ortam değişkenlerine konur. */
function pgDumpOrtami() {
  let parcalar;
  try {
    parcalar = adresCoz(DATABASE_URL);
  } catch {
    throw new DokumHatasi('adres-okunamadi');
  }
  const ortam = { ...process.env };
  for (const ad of LIBPQ_DEGISKENLERI) delete ortam[ad];
  return Object.assign(ortam, baglantiOrtami(parcalar));
}

async function pgDumpKostur(yol, ortam, hedef) {
  try {
    // Çıktısı bilerek okunmaz: stderr sunucu adresi / kullanıcı adı içerebilir.
    await execFileAsync(yol, ['--no-password', '--format=custom', '--no-owner', `--file=${hedef}`], {
      env: ortam, windowsHide: true, timeout: TAM_DOKUM_SURE_MS, maxBuffer: 32 * 1024 * 1024,
    });
  } catch (e) {
    if (e.code === 'ENOENT') throw new DokumHatasi('pg_dump-yok');
    // Sayı olmayan diğer kodlar (ör. EACCES) süreç hiç sonuç vermedi demektir.
    if (typeof e.code === 'string') throw new DokumHatasi('yazilamadi');
    if (e.killed) throw new DokumHatasi('pg_dump-sure');
    throw new DokumHatasi('pg_dump-cikis', e.code ?? null);
  }
}

/** Hiçbir hata dışarı sızmaz: döküm başarısız olsa da kiracı yedekleri alınmalı. */
async function tamDokumAl() {
  let sonuc = 'tamam';
  let dosya = null;
  let bayt = null;
  let cikisKodu = null;
  const gecici = join(TAM_DIZIN, `cetpa_tam_${stamp}_${process.pid}.dump.tmp`);
  try {
    await tamKlasorHazirla();
    diskKorumasi();
    const yol = pgDumpYolu();
    await pgDumpKostur(yol, pgDumpOrtami(), gecici);
    const boyut = existsSync(gecici) ? statSync(gecici).size : null;
    if (boyut === null || boyut < EN_KUCUK_DOKUM_BAYT) throw new DokumHatasi('kucuk-dokum');
    const ad = `cetpa_tam_${stamp}.dump`;
    renameSync(gecici, join(TAM_DIZIN, ad));
    dosya = ad;
    bayt = boyut;
  } catch (e) {
    sonuc = e instanceof DokumHatasi ? e.sinif : 'yazilamadi';
    if (e instanceof DokumHatasi) cikisKodu = e.cikisKodu;
  }
  // Başarıda dosya taşınmıştır; kalan her geçici dosya yarım dökümdür.
  try { rmSync(gecici, { force: true }); } catch { /* 1 saat sonra saklama siler */ }

  // Saklama başarısız koşuda da çalışır; silinemeyen dosya ötekileri ve alınmış dökümün sonucunu etkilemez.
  try {
    for (const ad of silinecekDokumler(tamDosyalari(), Date.now())) {
      try { rmSync(join(TAM_DIZIN, ad), { force: true }); } catch { /* sonraki koşuda yeniden denenir */ }
    }
  } catch { /* klasör okunamıyor: aşağıdaki durum yazımı da düşer ve raporlanır */ }

  const hatalar = new Set(sonuc === 'tamam' ? [] : [sonuc]);
  try {
    const tutulan = tamDokumDosyalari();
    const durumGecici = join(TAM_DIZIN, 'durum.json.tmp');
    writeFileSync(durumGecici, JSON.stringify({
      zaman: new Date().toISOString(), sonuc, dosya, bayt, cikisKodu,
      tutulan: tutulan.length, toplamBayt: tutulan.reduce((t, d) => t + d.bayt, 0),
    }));
    renameSync(durumGecici, join(TAM_DIZIN, 'durum.json'));
  } catch {
    hatalar.add('yazilamadi');
  }
  for (const sinif of hatalar) console.error(`HATA tam dokum: ${sinif}`);
  if (hatalar.size) process.exitCode = 1;
}

// `--company` tek kiracı içindir; tam döküm bütün veritabanıdır.
if (!process.argv.includes('--company')) await tamDokumAl();

// ── Ana akış ────────────────────────────────────────────────────────────────
const { rows: ayarlar } = await pool.query(
  argCompany
    ? "SELECT data FROM docs WHERE coll = 'backupConfigs' AND data->>'companyId' = $1"
    : "SELECT data FROM docs WHERE coll = 'backupConfigs'",
  argCompany ? [argCompany] : [],
);

// Kurulum yapmamış kiracıları da GÖRMEK zorundayız: yalnız backupConfigs'e
// bakmak, hiç kurulum yapmamış firmayı tamamen görünmez yapardı.
const { rows: tumKiracilar } = await pool.query(
  "SELECT DISTINCT data->>'companyId' AS cid FROM docs WHERE data ? 'companyId' AND data->>'companyId' <> ''",
);

const ayarMap = new Map(ayarlar.map(r => [r.data.companyId, r.data]));
const hedefKiracilar = argCompany
  ? [argCompany]
  : tumKiracilar.map(r => r.cid).filter(Boolean);

console.log(`Kiraci sayisi: ${hedefKiracilar.length}`);

const sonuc = { ok: [], hata: [], kurulumYok: [], devreDisi: [] };

for (const cid of hedefKiracilar) {
  const ayar = ayarMap.get(cid) || { companyId: cid };
  const karar = yedekPlani(ayar, stamp);

  if ('atla' in karar) {
    (karar.atla === 'kurulum-yok' ? sonuc.kurulumYok : sonuc.devreDisi).push(cid);
    console.warn(`  [${cid}] ATLANDI — ${karar.atla}`);
    continue;
  }

  const plan = karar.plan;
  const dbYerel = join(LOCAL_DIR, plan.dbDosyaAdi);
  try {
    const satir = await kiraciExport(cid, dbYerel);
    const bayt = await yukleVeDogrula(dbYerel, plan.remote, `${DB_PREFIX}${plan.dbDosyaAdi}`);
    console.log(`  [${cid}] DB: ${satir} satir, ${(bayt / 1024).toFixed(0)} KB — DOGRULANDI`);

    // Kiracının KENDİ uploads klasörü (uploads/tahsilat/<companyId>/ deseni)
    const upDir = join(UPLOAD_ROOT, 'tahsilat', cid);
    if (existsSync(upDir) && readdirSync(upDir).length > 0) {
      const upYerel = join(LOCAL_DIR, plan.uploadsDosyaAdi);
      await execFileAsync('tar', ['-czf', upYerel, '-C', dirname(upDir), basename(upDir)]);
      const ub = await yukleVeDogrula(upYerel, plan.remote, `${UPLOADS_PREFIX}${plan.uploadsDosyaAdi}`);
      console.log(`  [${cid}] uploads: ${(ub / 1024).toFixed(0)} KB — DOGRULANDI`);
    }

    await rclone(['delete', '--min-age', `${plan.retentionDays}d`, `${plan.remote}/${DB_PREFIX}`]);
    await rclone(['delete', '--min-age', `${plan.retentionDays}d`, `${plan.remote}/${UPLOADS_PREFIX}`]);

    await pool.query(
      `UPDATE docs SET data = data || $2::jsonb
         WHERE coll = 'backupConfigs' AND data->>'companyId' = $1`,
      [cid, JSON.stringify({ lastRunAt: new Date().toISOString(), lastStatus: 'ok', lastError: null, lastRows: satir, lastBytes: bayt })],
    );
    sonuc.ok.push(cid);
  } catch (e) {
    const msg = e?.message || String(e);
    console.error(`  [${cid}] HATA: ${msg}`);
    await pool.query(
      `UPDATE docs SET data = data || $2::jsonb
         WHERE coll = 'backupConfigs' AND data->>'companyId' = $1`,
      [cid, JSON.stringify({ lastRunAt: new Date().toISOString(), lastStatus: 'error', lastError: msg.slice(0, 500) })],
    ).catch(() => {});
    sonuc.hata.push(cid);
  }
}

// ── Yerel retention ─────────────────────────────────────────────────────────
const cutoff = Date.now() - LOCAL_RETENTION_DAYS * 86400_000;
for (const f of readdirSync(LOCAL_DIR)) {
  const p = join(LOCAL_DIR, f);
  if (f.startsWith('cetpa_') && statSync(p).mtimeMs < cutoff) rmSync(p, { force: true });
}

// ── ETİKETSİZ satırlar: hiçbir kiracının yedeğine girmez ────────────────────
const { rows: [{ n: etiketsiz }] } = await pool.query(ETIKETSIZ_SAYIM_SORGUSU);
if (etiketsiz > 0) {
  console.warn(`UYARI: ${etiketsiz} satirin companyId'si YOK — hicbir kiraci yedegine girmedi.`);
  console.warn('  Bunlar kime ait belirsiz oldugu icin bilerek disarida birakildi (yanlis kiraciya sizmasin).');
}

console.log('\nOZET');
console.log(`  basarili   : ${sonuc.ok.length}`);
console.log(`  HATA       : ${sonuc.hata.length}${sonuc.hata.length ? ' -> ' + sonuc.hata.join(', ') : ''}`);
console.log(`  KURULUM YOK: ${sonuc.kurulumYok.length}${sonuc.kurulumYok.length ? ' -> ' + sonuc.kurulumYok.join(', ') : ''}`);
console.log(`  devre disi : ${sonuc.devreDisi.length}`);

await pool.end();
// Kurulum yapmamis kiraci VARSA da hata kodu don: bu bir eksiklik, sessiz kalmamali.
if (sonuc.hata.length || sonuc.kurulumYok.length) process.exitCode = 1;
