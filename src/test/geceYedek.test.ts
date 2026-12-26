// @vitest-environment node
/**
 * scripts/backup-tenants.mjs — gece yedeğinin yerel tam dökümü.
 *
 * Betik GERÇEKTEN koşturulur; `pg_dump` yerine geçici dizindeki sahte kabuk betiği geçer, veritabanı adresi kapalı bir yerel
 * kapıyı gösterir (gerçek veritabanına ve ağa gidilmez). Veritabanı erişilemediği için süreç HER senaryoda sıfırdan farklı
 * kodla çıkar; döküm sonucu `tam/durum.json`'dan ve `HATA tam dokum` satırından okunur.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { spawnSync } from 'node:child_process';
import {
  chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, truncateSync, utimesSync,
  writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { kodSatirlari } from './kaynakTarama';

const BETIK = path.resolve(__dirname, '../../scripts/backup-tenants.mjs');
// Alt süreç geçici dizinde koşar; yükleyici bu yüzden mutlak adresle verilir.
const YUKLEYICI = pathToFileURL(createRequire(import.meta.url).resolve('tsx')).href;

const PAROLA = 'PAROLA-ISARETI';
const ADRES = `postgresql://kullanici-isareti:${PAROLA}@127.0.0.1:1/vt`;
const GUN_MS = 86_400_000;

describe.skipIf(process.platform === 'win32')('gece yedeği: yerel tam döküm (süreç)', () => {
  let dizin: string;
  let yedek: string;
  let tam: string;
  let kayit: string;

  beforeEach(() => {
    dizin = mkdtempSync(path.join(tmpdir(), 'gece-yedek-'));
    yedek = path.join(dizin, 'yedek');
    tam = path.join(yedek, 'tam');
    kayit = path.join(dizin, 'kayit');
  });
  afterEach(() => rmSync(dizin, { recursive: true, force: true }));

  /** Sahte `pg_dump`: argümanlarını ve libpq ortamını kayıt dosyasına yazar, sonra `govde`yi koşar (`$HEDEF` = `--file`). */
  const sahte = (govde: string, yol = path.join(dizin, 'sahte-pg_dump')): string => {
    writeFileSync(yol, `#!/bin/sh
printf 'ARG:%s\\n' "$@" >> '${kayit}'
env | grep -E '^PG[A-Z]+=' >> '${kayit}'
for a in "$@"; do case "$a" in --file=*) HEDEF="\${a#--file=}";; esac; done
${govde}
`);
    chmodSync(yol, 0o755);
    return yol;
  };
  const basarili = () => sahte('head -c 20480 /dev/zero > "$HEDEF"\nexit 0');

  /** Alt sürecin ortamı SIFIRDAN kurulur: `PG*` ve `RCLONE_*` miras alınmaz. */
  const surec = (ortam: Record<string, string>, argumanlar: string[] = [], onYukleme: string[] = []) =>
    spawnSync(process.execPath, ['--import', YUKLEYICI, ...onYukleme, BETIK, ...argumanlar], {
      cwd: dizin,
      encoding: 'utf8',
      timeout: 60_000,
      env: { PATH: process.env.PATH, DATABASE_URL: ADRES, BACKUP_DIR: yedek, ...ortam } as unknown as NodeJS.ProcessEnv,
    });
  const kos = (ortam: Record<string, string>, argumanlar: string[] = []) => {
    const r = surec(ortam, argumanlar);
    expect(r.status).not.toBe(0);
    return { cikti: `${r.stdout}${r.stderr}`, hataSatirlari: `${r.stdout}${r.stderr}`.split('\n').filter(s => s.includes('tam dokum')) };
  };
  const durum = () => JSON.parse(readFileSync(path.join(tam, 'durum.json'), 'utf8')) as Record<string, unknown>;
  const tamAdlar = () => readdirSync(tam).sort();
  const dokumler = () => tamAdlar().filter(a => a.endsWith('.dump'));
  const gecmisDosya = (ad: string, yasMs: number) => {
    const yol = path.join(tam, ad);
    writeFileSync(yol, 'x');
    const t = new Date(Date.now() - yasMs);
    utimesSync(yol, t, t);
  };
  /** Döküm bloğundan sonra betik kiracı akışının ilk sorgusuna ulaştı mı? */
  const sorguyaUlasti = (cikti: string) => expect(cikti).toContain('ECONNREFUSED');

  it('başarı: döküm son adına taşınır, adres ve parola komut satırına girmez', () => {
    const r = kos({ PG_DUMP_PATH: basarili() });
    expect(r.hataSatirlari).toEqual([]);
    expect(dokumler()).toHaveLength(1);
    expect(dokumler()[0]).toMatch(/^cetpa_tam_\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d\.dump$/);
    expect(tamAdlar()).toEqual([dokumler()[0], 'durum.json']);
    expect(readdirSync(yedek)).toEqual(['tam']);
    expect(statSync(tam).mode & 0o777).toBe(0o700);
    expect(durum()).toEqual({
      zaman: expect.stringMatching(/^\d{4}-\d\d-\d\dT[\d:.]+Z$/),
      sonuc: 'tamam', dosya: dokumler()[0], bayt: 20480, cikisKodu: null, tutulan: 1, toplamBayt: 20480,
    });
    const satirlar = readFileSync(kayit, 'utf8').split('\n');
    const argumanlar = satirlar.filter(s => s.startsWith('ARG:')).map(s => s.slice(4));
    expect(argumanlar).toEqual([
      '--no-password', '--format=custom', '--no-owner',
      expect.stringMatching(/^--file=.*[/]tam[/]cetpa_tam_[\dT-]+_\d+\.dump\.tmp$/),
    ]);
    expect(argumanlar.join(' ')).not.toContain(PAROLA);
    expect(argumanlar.join(' ')).not.toMatch(/postgres(ql)?:|kullanici-isareti|127\.0\.0\.1/);
    expect(satirlar).toEqual(expect.arrayContaining([
      'PGHOST=127.0.0.1', 'PGPORT=1', 'PGUSER=kullanici-isareti', `PGPASSWORD=${PAROLA}`, 'PGDATABASE=vt',
    ]));
    sorguyaUlasti(r.cikti);
  });

  it('miras PG* değişkenleri pg_dump ortamından silinir', () => {
    kos({
      PG_DUMP_PATH: basarili(),
      DATABASE_URL: 'postgresql://kullanici-isareti@127.0.0.1:1/vt',
      PGPASSWORD: 'MIRAS-ISARETI',
      PGSSLMODE: 'disable',
      PGHOSTADDR: '127.0.0.2',
      PGSERVICE: 'miras-servis',
      PGSERVICEFILE: '/ornek/servis.conf',
    });
    const kayitMetni = readFileSync(kayit, 'utf8');
    expect(kayitMetni).toContain('PGUSER=kullanici-isareti');
    expect(kayitMetni).not.toMatch(/^PG(PASSWORD|SSLMODE|HOSTADDR|SERVICE|SERVICEFILE)=/m);
  });

  it('çalıştırılamayan pg_dump: `yazilamadi`, çıkış kodu alanı boş kalır', () => {
    const yol = path.join(dizin, 'izinsiz-pg_dump');
    writeFileSync(yol, '#!/bin/sh\nexit 0\n');
    chmodSync(yol, 0o644);
    const r = kos({ PG_DUMP_PATH: yol });
    expect(r.hataSatirlari).toEqual(['HATA tam dokum: yazilamadi']);
    expect(durum()).toMatchObject({ sonuc: 'yazilamadi', dosya: null, cikisKodu: null });
    expect(r.cikti).not.toMatch(/EACCES|izinsiz-pg_dump/);
    expect(dokumler()).toEqual([]);
  });

  it('çıkış 1: döküm ve geçici dosya kalmaz, pg_dump çıktısı hiçbir yere yazılmaz', () => {
    const r = kos({
      PG_DUMP_PATH: sahte(`head -c 20480 /dev/zero > "$HEDEF"
echo "$PGPASSWORD $PGUSER $PGHOST STDERR-ISARETI" >&2
echo "$PGPASSWORD STDERR-ISARETI"
exit 1`),
    });
    expect(r.hataSatirlari).toEqual(['HATA tam dokum: pg_dump-cikis']);
    expect(tamAdlar()).toEqual(['durum.json']);
    expect(durum()).toMatchObject({ sonuc: 'pg_dump-cikis', cikisKodu: 1, dosya: null, bayt: null, tutulan: 0 });
    const durumMetni = readFileSync(path.join(tam, 'durum.json'), 'utf8');
    for (const metin of [r.cikti, durumMetni]) {
      expect(metin).not.toContain(PAROLA);
      expect(metin).not.toContain('STDERR-ISARETI');
    }
    expect(durumMetni).not.toMatch(/kullanici-isareti|127\.0\.0\.1/);
  });

  it('küçük döküm kabul edilmez', () => {
    const r = kos({ PG_DUMP_PATH: sahte('head -c 100 /dev/zero > "$HEDEF"\nexit 0') });
    expect(r.hataSatirlari).toEqual(['HATA tam dokum: kucuk-dokum']);
    expect(tamAdlar()).toEqual(['durum.json']);
    expect(durum()).toMatchObject({ sonuc: 'kucuk-dokum', cikisKodu: null });
  });

  it('PG_DUMP_PATH olmayan dosya: pg_dump-yok, çıktıda yol yok', () => {
    const olmayan = path.join(dizin, 'olmayan-pg_dump');
    const r = kos({ PG_DUMP_PATH: olmayan });
    expect(r.hataSatirlari).toEqual(['HATA tam dokum: pg_dump-yok']);
    expect(r.cikti).not.toContain('olmayan-pg_dump');
    expect(r.cikti).not.toContain('ENOENT');
    expect(durum()).toMatchObject({ sonuc: 'pg_dump-yok' });
    sorguyaUlasti(r.cikti);
  });

  it('PG_DUMP_PATH boşken PATH içindeki pg_dump kullanılır', () => {
    basarili();
    const kutu = path.join(dizin, 'kutu');
    mkdirSync(kutu);
    sahte('head -c 20480 /dev/zero > "$HEDEF"\nexit 0', path.join(kutu, 'pg_dump'));
    const r = kos({ PATH: `${kutu}:/usr/bin:/bin` });
    expect(r.hataSatirlari).toEqual([]);
    expect(durum()).toMatchObject({ sonuc: 'tamam' });
    expect(existsSync(kayit)).toBe(true);
  });

  it('PATH içinde pg_dump yoksa pg_dump-yok', () => {
    const r = kos({ PATH: path.join(dizin, 'bos') });
    expect(r.hataSatirlari).toEqual(['HATA tam dokum: pg_dump-yok']);
    expect(durum()).toMatchObject({ sonuc: 'pg_dump-yok' });
  });

  it('ayrıştırılamayan adres: adres-okunamadi, pg_dump çağrılmaz', () => {
    const r = kos({ PG_DUMP_PATH: basarili(), DATABASE_URL: 'postgresql://[bozuk' });
    expect(r.hataSatirlari).toEqual(['HATA tam dokum: adres-okunamadi']);
    expect(existsSync(kayit)).toBe(false);
    expect(durum()).toMatchObject({ sonuc: 'adres-okunamadi' });
  });

  it('disk koruması: son dökümün 3 katı boş alan yoksa pg_dump çağrılmaz', () => {
    mkdirSync(tam, { recursive: true });
    const dev = path.join(tam, 'cetpa_tam_2000-01-01T00-00-00.dump');
    writeFileSync(dev, '');
    truncateSync(dev, 4 * 1024 ** 4); // seyrek dosya: 4 TB görünür, diskte yer tutmaz
    const r = kos({ PG_DUMP_PATH: basarili() });
    expect(r.hataSatirlari).toEqual(['HATA tam dokum: disk-yetersiz']);
    expect(existsSync(kayit)).toBe(false);
    expect(existsSync(dev)).toBe(true);
    expect(durum()).toMatchObject({ sonuc: 'disk-yetersiz', dosya: null, tutulan: 1, toplamBayt: 4 * 1024 ** 4 });
  });

  it('saklama: en yeni 7 günün dökümü ve yeni geçici dosya kalır, eskiler silinir', () => {
    mkdirSync(tam, { recursive: true });
    for (let i = 1; i <= 9; i += 1) gecmisDosya(`cetpa_tam_eski-${i}.dump`, i * GUN_MS);
    gecmisDosya('cetpa_tam_artik_1.dump.tmp', 2 * 3_600_000);
    gecmisDosya('cetpa_tam_suren_2.dump.tmp', 60_000);
    kos({ PG_DUMP_PATH: basarili() });
    const yeni = durum().dosya as string;
    expect(tamAdlar()).toEqual([
      ...[1, 2, 3, 4, 5, 6].map(i => `cetpa_tam_eski-${i}.dump`),
      yeni, 'cetpa_tam_suren_2.dump.tmp', 'durum.json',
    ].sort());
    expect(durum()).toMatchObject({ sonuc: 'tamam', tutulan: 7, toplamBayt: 20480 + 6 });
  });

  it('saklama başarısız koşuda da çalışır', () => {
    mkdirSync(tam, { recursive: true });
    for (let i = 1; i <= 9; i += 1) gecmisDosya(`cetpa_tam_eski-${i}.dump`, i * GUN_MS);
    kos({ PG_DUMP_PATH: sahte('exit 1') });
    expect(dokumler()).toHaveLength(7);
    expect(durum()).toMatchObject({ sonuc: 'pg_dump-cikis', tutulan: 7 });
  });

  it('--company: tam döküm alınmaz, tam/ klasörüne dokunulmaz', () => {
    mkdirSync(tam, { recursive: true });
    const onceki = '{"sonuc":"tamam","isaret":"onceki"}';
    writeFileSync(path.join(tam, 'durum.json'), onceki);
    for (let i = 1; i <= 9; i += 1) gecmisDosya(`cetpa_tam_eski-${i}.dump`, i * GUN_MS);
    const oncekiAdlar = tamAdlar();
    const r = kos({ PG_DUMP_PATH: basarili() }, ['--company', 'ornek']);
    expect(r.hataSatirlari).toEqual([]);
    expect(existsSync(kayit)).toBe(false);
    expect(tamAdlar()).toEqual(oncekiAdlar);
    expect(readFileSync(path.join(tam, 'durum.json'), 'utf8')).toBe(onceki);
    sorguyaUlasti(r.cikti);
  });

  it('--company değersiz verilse de tam döküm alınmaz', () => {
    const r = kos({ PG_DUMP_PATH: basarili() }, ['--company']);
    expect(r.hataSatirlari).toEqual([]);
    expect(existsSync(kayit)).toBe(false);
    expect(existsSync(tam)).toBe(false);
  });

  it('sızdırmazlık: durum dosyası yazılamazsa tek satır basılır ve kiracı akışı sürer', () => {
    mkdirSync(path.join(tam, 'durum.json'), { recursive: true });
    const r = kos({ PG_DUMP_PATH: basarili() });
    expect(dokumler()).toHaveLength(1);
    expect(r.hataSatirlari).toEqual(['HATA tam dokum: yazilamadi']);
    expect(r.cikti).not.toContain('EISDIR');
    expect(r.cikti).not.toContain(yedek);
    sorguyaUlasti(r.cikti);
  });

  // Veritabanı kapalıyken süreç zaten sıfırdan farklı kodla çıkar; dökümün çıkış koduna etkisi ancak sorgular
  // yanıtlanınca görülür. Ön yükleme yalnız `pg.Pool` sorgularını boş (kiracısız) yanıtla değiştirir.
  it.each([
    ['başarılı döküm, çıkış 0', 'head -c 20480 /dev/zero > "$HEDEF"\nexit 0', 0],
    ['başarısız döküm, çıkış 1', 'exit 1', 1],
  ])('çıkış kodu (kiracısız): %s', (_ad, govde, kod) => {
    const onYukleme = path.join(dizin, 'bos-veritabani.mjs');
    writeFileSync(onYukleme, `import { createRequire } from 'node:module';
const pg = createRequire(${JSON.stringify(BETIK)})('pg');
pg.Pool.prototype.query = async sql => ({ rows: /backupConfigs|DISTINCT/.test(sql) ? [] : [{ n: 0 }] });
`);
    const r = surec({ PG_DUMP_PATH: sahte(govde) }, [], ['--import', pathToFileURL(onYukleme).href]);
    expect(`${r.stdout}${r.stderr}`).toContain('Kiraci sayisi: 0');
    expect(r.status).toBe(kod);
  });

  it('sızdırmazlık: tam/ klasörü açılamazsa kiracı akışı sürer', () => {
    mkdirSync(yedek, { recursive: true });
    writeFileSync(tam, 'klasör değil');
    const r = kos({ PG_DUMP_PATH: basarili() });
    expect(r.hataSatirlari).toEqual(['HATA tam dokum: yazilamadi']);
    expect(r.cikti).not.toContain('EEXIST');
    expect(existsSync(kayit)).toBe(false);
    sorguyaUlasti(r.cikti);
  });
});

describe('gece yedeği: kaynak çitleri', () => {
  const kod = kodSatirlari(BETIK).map(s => s.kod).join('\n');

  it('pg_dump süre sınırı sabittir ve execFile seçeneklerine verilir', () => {
    expect(kod).toMatch(/const TAM_DOKUM_SURE_MS = 10 \* 60_000;/);
    expect(kod).toMatch(/execFileAsync\([^;]*timeout: TAM_DOKUM_SURE_MS/);
  });

  it('pg_dump parola sormaz', () => {
    expect(kod).toContain("'--no-password'");
  });

  it.each(['pgDumpAdaylari', 'baglantiOrtami', 'dokumAlinsinMi', 'silinecekDokumler'])('betik %s işlevini çağırır', ad => {
    expect(kod).toMatch(new RegExp(`\\b${ad}\\(`));
  });
});
