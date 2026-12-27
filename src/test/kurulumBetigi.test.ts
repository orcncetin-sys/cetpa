// @vitest-environment node
/**
 * Deneme kurulum betiği (`deploy/windows/setup-staging.ps1`): deneme kopyası canlı sırlarını taşımamalı ve kapalı kipte açılmalı.
 *
 * Betik `pwsh` ile GERÇEKTEN koşar; `git` / `npm` / `psql` / `createdb` / `node.exe` / `nssm` PATH'e konan sahte bash
 * betikleri, hizmet ve ağ komutları sarmalayıcıda tanımlanan sahte işlevlerdir. Betikte test için kanca yoktur: benzetim
 * yalnız betiğin kendi parametrelerini (`-CanliDir`, `-StagingDir`, `-RepoUrl`) verir. Bütün değerler uydurmadır;
 * `ISARET` geçen hiçbir değer ekrana basılmamalıdır.
 *
 * SAHTELERİN SÖZLEŞMESİ (ortam değişkeni; verilmeyen = olağan davranış):
 *   SAHTE_DUSEN        çıkış 1 verecek komut: `clone`, `fetch`, `checkout`, `reset`, `ci`, `build`
 *   SAHTE_KIPSIZ       `1`: sıfırlanan dalda kip modülü yok
 *   SAHTE_VT_VAR       `1`: deneme veritabanı zaten var
 *   SAHTE_DURMA        `asla`: hizmet durdurulamaz
 *   SAHTE_SAGLIK       `hata`: sağlık isteği hata fırlatır
 *   SAHTE_GOVDE        sağlık yanıtının gövdesi
 *   SAHTE_KONUM        betik çağrılmadan önce geçilecek PowerShell konumu (sürecin çalışma klasöründen ayrı)
 *
 * Hizmetin durumu bir dosyada tutulur (yoksa hizmet kayıtlı değildir): `nssm install` yazar, iki koşu arasında kalır.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { spawnSync } from 'child_process';
import { chmodSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'fs';
import { join } from 'path';
import { PWSH, geciciKlasor, temizle } from './pwshDuzenegi';

const BETIK_YOLU = join(__dirname, '..', '..', 'deploy', 'windows', 'setup-staging.ps1');
const BETIK = readFileSync(BETIK_YOLU, 'utf8');

// Her sahte çağrı ize `ad|argümanlar|ortam=var/yok` yazar: ortam dosyasının o anda diskte olup olmadığı görülür.
const IZ_YAZ = `ortam=yok; [ -e "$SAHTE_STAGING/.env" ] && ortam=var; echo "$(basename "$0")|$*|ortam=$ortam" >> "$SAHTE_IZ"`;

const SAHTELER: Record<string, string> = {
  git: `#!/bin/bash
${IZ_YAZ}
[ "$1" = clone ] && [ "$SAHTE_DUSEN" != clone ] && mkdir -p "$3"
# Düşen \`reset\` de dalın dosyalarını bırakır: betik kip modülünü bulup sürmesin diye çıkış koduna bakmalı.
if [ "$1" = reset ]; then
  if [ "$SAHTE_KIPSIZ" = 1 ]; then rm -f src/server/calismaKipi.ts; else mkdir -p src/server; : > src/server/calismaKipi.ts; fi
fi
[ "$SAHTE_DUSEN" = "$1" ] && exit 1
exit 0
`,
  npm: `#!/bin/bash
${IZ_YAZ}
[ "$SAHTE_DUSEN" = ci ] && [ "$1" = ci ] && exit 1
[ "$SAHTE_DUSEN" = build ] && [ "$1" = run ] && exit 1
exit 0
`,
  psql: `#!/bin/bash
[ "$SAHTE_VT_VAR" = 1 ] && echo 1
exit 0
`,
  createdb: `#!/bin/bash
exit 0
`,
  'node.exe': `#!/bin/bash
exit 0
`,
  nssm: `#!/bin/bash
${IZ_YAZ}
[ "$1" = install ] && echo Stopped > "$SAHTE_HIZMET"
exit 0
`,
};

const SARMALAYICI = `param([string]$Betik, [string]$Staging, [string]$Canli)
function Sahte-Iz([string]$s) { Add-Content -LiteralPath $env:SAHTE_IZ -Value $s }
function Get-Service {
    [CmdletBinding()] param([Parameter(Position = 0)][string]$Name)
    if (-not (Test-Path $env:SAHTE_HIZMET)) { return }
    [pscustomobject]@{ Name = $Name; Status = (Get-Content -LiteralPath $env:SAHTE_HIZMET -Raw).Trim() }
}
function Stop-Service {
    [CmdletBinding()] param([Parameter(Position = 0)][string]$Name, [switch]$Force)
    Sahte-Iz "servis|durdur|$Name"
    if ($env:SAHTE_DURMA -ne 'asla') { Set-Content -LiteralPath $env:SAHTE_HIZMET -Value 'Stopped' }
}
function Start-Service {
    [CmdletBinding()] param([Parameter(Position = 0)][string]$Name)
    Sahte-Iz "servis|baslat|$Name"
    Set-Content -LiteralPath $env:SAHTE_HIZMET -Value 'Running'
}
function Invoke-WebRequest {
    [CmdletBinding()] param([Parameter(Position = 0)][string]$Uri, [switch]$UseBasicParsing, [int]$TimeoutSec)
    Sahte-Iz "saglik|$Uri"
    if ($env:SAHTE_SAGLIK -eq 'hata') { throw 'sahte saglik hatasi' }
    [pscustomobject]@{ StatusCode = 200; Content = $env:SAHTE_GOVDE }
}
function Start-Sleep { }
if ($env:SAHTE_KONUM) { Set-Location -LiteralPath $env:SAHTE_KONUM }
& $Betik -StagingDir $Staging -CanliDir $Canli -RepoUrl 'uydurma-depo'
exit $LASTEXITCODE
`;

const VT_PAROLA = 'ISARET-parola';
const DB_SATIRI = `DATABASE_URL=postgresql://uydurmauser:${VT_PAROLA}@localhost:1/cetpa`;

/** Beyaz listedeki dört anahtar: biri `export` önekli ve çok satırlı, biri satır sonu yorumlu. */
const KOPYALANACAK = [
  'FIREBASE_CLIENT_EMAIL=ISARET-kimlik-eposta',
  'export FIREBASE_PRIVATE_KEY = "-----BASLA ISARET-anahtar',
  'ISARET-anahtar-govde \\" kacisli',
  '-----BITIS-----',
  '"',
  'SUPER_ADMIN_EMAILS="ISARET-yonetici" # yorum',
  "GOOGLE_APPLICATION_CREDENTIALS='ISARET-kimlik-dosyasi'",
];
const CANLI_ORTAM = [
  DB_SATIRI,
  ...KOPYALANACAK.slice(0, 6),
  // Yorumlu satırdan hemen sonra gelen işaret satırı: değer «kapanmadı» sayılırsa buraya taşar.
  'SMTP_PASS=ISARET-posta',
  'OPS_SUMMARY_TOKEN=ISARET-ops',
  'SESSION_TOKEN_SECRET=ISARET-oturum',
  'MFA_COOKIE_SECRET=ISARET-mfa',
  'MIKRO_API_KEY="ISARET-mikro"',
  // Listedeki adlarla aynı önekli ama listede OLMAYAN anahtarlar: eşleşme tam ad olmalı.
  'FIREBASE_WEB_API_KEY=ISARET-liste-disi',
  'SUPER_ADMIN_EMAILS_ESKI=ISARET-onek',
  '# FIREBASE_PRIVATE_KEY=ISARET-yorum-satiri',
  'DIGER="ISARET-ilk',
  'SUPER_ADMIN_EMAILS=ISARET-baska-degerin-ici',
  'ISARET-son"',
  'TEK_TIRNAK="ISARET-kapanmayan',
  KOPYALANACAK[6],
  '',
].join('\n');

interface Dunya { kok: string; staging: string; canli: string; hizmet: string; }

function kur(canliOrtam: string | null = CANLI_ORTAM): Dunya {
  const kok = geciciKlasor('cetpa-kurulum-');
  const d = { kok, staging: join(kok, 'deneme'), canli: join(kok, 'canli'), hizmet: join(kok, 'hizmet.txt') };
  mkdirSync(d.canli);
  mkdirSync(join(kok, 'sahte'));
  if (canliOrtam !== null) writeFileSync(join(d.canli, '.env'), canliOrtam);
  for (const [ad, metin] of Object.entries(SAHTELER)) {
    writeFileSync(join(kok, 'sahte', ad), metin);
    chmodSync(join(kok, 'sahte', ad), 0o755);
  }
  writeFileSync(join(kok, 'sarmalayici.ps1'), SARMALAYICI);
  return d;
}

/** Önceki kurulumdan kalmış hizmet ve canlıdan kara listeyle türetilmiş eski ortam dosyası. */
function eskiKurulum(d: Dunya, durum = 'Running'): void {
  mkdirSync(d.staging, { recursive: true });
  writeFileSync(join(d.staging, '.env'), 'ESKI=ISARET-eski-dosya\n');
  writeFileSync(d.hizmet, `${durum}\n`);
}

function kos(d: Dunya, ortam: Record<string, string> = {}, staging = d.staging, surecKlasoru = d.kok, canli = d.canli) {
  const izYolu = join(d.kok, 'iz.txt');
  writeFileSync(izYolu, '');
  const r = spawnSync(PWSH as string, ['-NoProfile', '-NonInteractive', '-File', join(d.kok, 'sarmalayici.ps1'), '-Betik', BETIK_YOLU, '-Staging', staging, '-Canli', canli], {
    cwd: surecKlasoru,
    encoding: 'utf8',
    timeout: 60_000,
    env: {
      NODE_ENV: 'test', PATH: `${join(d.kok, 'sahte')}:/usr/bin:/bin`, HOME: d.kok, NO_COLOR: '1',
      SAHTE_IZ: izYolu, SAHTE_STAGING: d.staging, SAHTE_HIZMET: d.hizmet,
      SAHTE_GOVDE: '{"status":"ok","kip":"deneme"}',
      ...ortam,
    },
  });
  // eslint-disable-next-line no-control-regex -- renk kaçışları ayıklanıyor
  const cikti = `${r.stdout ?? ''}\n${r.stderr ?? ''}`.replace(/\x1b\[[0-9;]*m/g, '');
  const iz = readFileSync(izYolu, 'utf8').split('\n').filter(Boolean);
  const ortamYolu = join(d.staging, '.env');
  return {
    cikis: r.status,
    cikti,
    hepsi: `${cikti}\n--- iz\n${iz.join('\n')}`,
    iz,
    /** Asıl olaylar, sırayla. */
    olaylar: iz.flatMap(s => {
      const [ad, arg] = s.split('|');
      if (ad === 'git') return [`git ${arg.split(' ')[0]}`];
      if (ad === 'npm') return [`npm ${arg.split(' ')[0]}`];
      if (ad === 'servis') return [arg];
      return [];
    }),
    ortam: existsSync(ortamYolu) ? readFileSync(ortamYolu, 'utf8') : null,
    hizmet: existsSync(d.hizmet) ? readFileSync(d.hizmet, 'utf8').trim() : null,
  };
}

const TAM_ORTAM = 'nssm|set cetpa-staging AppEnvironmentExtra NODE_ENV=production PORT=5174 CETPA_KIP=deneme|';
const KURULUM_SIRASI = ['git fetch', 'git checkout', 'git reset', 'npm ci', 'npm run', 'baslat'];

/** Üretilen ortam dosyasının TAMAMI: kopyalanan satırlar aynen, sonra betiğin yazdıkları; üç sır döndürülür. */
function ortamDogrula(metin: string | null, kopyalanan: string[] = KOPYALANACAK): string[] {
  expect(metin).not.toBeNull();
  const satirlar = (metin as string).replace(/\n$/, '').split('\n');
  expect(satirlar.slice(0, -3)).toEqual([
    ...kopyalanan,
    `DATABASE_URL=postgresql://uydurmauser:${VT_PAROLA}@localhost:1/cetpa_staging`,
    'PORT=5174',
    'APP_URL=http://localhost:5174',
    'CETPA_KIP=deneme',
    'MAGAZA_BILDIRIM=kapali',
  ]);
  return ['SESSION_TOKEN_SECRET', 'MFA_COOKIE_SECRET', 'OPS_SUMMARY_TOKEN'].map((ad, i) => {
    const satir = satirlar[satirlar.length - 3 + i];
    expect(satir).toMatch(new RegExp(`^${ad}=[0-9a-f]{64}$`));
    return satir.split('=')[1];
  });
}

describe('setup-staging.ps1 kaynak çitleri', () => {
  const kod = BETIK.split(/\r?\n/).filter(s => !s.trim().startsWith('#')).join('\n');

  it('salt ASCII', () => {
    // eslint-disable-next-line no-control-regex -- ASCII dışı karakter aranıyor
    expect(BETIK.match(/[^\x00-\x7f]/g)).toBeNull();
  });

  it('ortam dosyası .NET ile BOM\'suz yazılır; `Set-Content` / `Out-File` / `Add-Content` / dosyaya yönlendirme yok', () => {
    expect(kod).not.toMatch(/\b(Set-Content|Out-File|Add-Content|Tee-Object|sc|ac)\b/i);
    expect(kod.match(/(?<![-<])>>?\s*\$(?!null)/g)).toBeNull();
    expect(kod).toContain('[System.IO.File]::WriteAllLines($stagingEnv, [string[]]$lines, (New-Object System.Text.UTF8Encoding($false)))');
    expect(kod).toContain('[System.IO.File]::ReadAllLines($prodEnvPath, ');
  });

  it('sırlar kriptografik üreteçten gelir', () => {
    expect(kod).toContain('[System.Security.Cryptography.RandomNumberGenerator]::Create()');
    expect(kod).toContain('.GetBytes($bytes)');
    expect(kod).not.toMatch(/Get-Random|System\.Random/i);
  });

  it('elle sıfırlama tarifi ve canlı yedeğini geri yükleme önerisi yok', () => {
    expect(kod).not.toMatch(/Write-Host.*(git reset|Restart-Service|restore)/i);
    expect(BETIK).not.toMatch(/restore-drill|Secrets are reused|restore a (tenant )?backup/i);
  });
});

describe.skipIf(!PWSH)('setup-staging.ps1 benzetimi', () => {
  afterEach(temizle);

  it('iki ardışık koşu: ortam dosyası her seferinde beyaz listeden, sırlar yenilenmiş, eski dosya yok', () => {
    const d = kur();
    const ilk = kos(d);
    expect(ilk.cikis, ilk.hepsi).toBe(0);
    expect(ilk.olaylar, ilk.hepsi).toEqual(['git clone', ...KURULUM_SIRASI]);
    expect(ilk.iz.some(s => s.startsWith('nssm|install cetpa-staging '))).toBe(true);
    expect(ilk.iz.filter(s => s.startsWith(TAM_ORTAM)), ilk.hepsi).toHaveLength(1);
    const ilkSirlar = ortamDogrula(ilk.ortam);
    expect((ilk.ortam as string).charCodeAt(0)).not.toBe(0xfeff);

    writeFileSync(join(d.staging, '.env'), `${ilk.ortam}ELLE=ISARET-elle-eklenen\n`);
    const ikinci = kos(d, { SAHTE_VT_VAR: '1' });
    expect(ikinci.cikis, ikinci.hepsi).toBe(0);
    expect(ikinci.olaylar, ikinci.hepsi).toEqual(['durdur', ...KURULUM_SIRASI]);
    expect(ikinci.iz.filter(s => s.startsWith('git|') || s.startsWith('npm|')).every(s => s.endsWith('|ortam=yok')), ikinci.hepsi).toBe(true);
    expect(ikinci.iz.filter(s => s.startsWith(TAM_ORTAM)), ikinci.hepsi).toHaveLength(1);
    expect(ikinci.iz.some(s => s.startsWith('nssm|install '))).toBe(false);
    const ikinciSirlar = ortamDogrula(ikinci.ortam);
    expect(new Set([...ilkSirlar, ...ikinciSirlar]).size).toBe(6);
    expect(readdirSync(d.staging).filter(a => a.startsWith('.env'))).toEqual(['.env']);
    for (const r of [ilk, ikinci]) {
      expect(r.hepsi).not.toContain('ISARET');
      for (const sir of [...ilkSirlar, ...ikinciSirlar]) expect(r.hepsi).not.toContain(sir);
      expect(r.cikti).not.toContain('postgresql://');
      expect(r.cikti).toContain('deploy.ps1');
      expect(r.cikti).toContain('-ServiceName cetpa-staging -SkipIis');
      expect(r.cikti).not.toMatch(/git reset|restore|WARNING/i);
    }
  });

  it('çalışan hizmet: her şeyden önce durdurulur ve eski ortam dosyası `git` adımından önce silinir', () => {
    const d = kur();
    eskiKurulum(d);
    const r = kos(d);
    expect(r.cikis, r.hepsi).toBe(0);
    expect(r.olaylar, r.hepsi).toEqual(['durdur', ...KURULUM_SIRASI]);
    expect(r.iz.find(s => s.startsWith('git|fetch')), r.hepsi).toBe('git|fetch origin|ortam=yok');
    expect(r.iz).toContain('npm|ci --legacy-peer-deps|ortam=yok');
    expect(r.iz.filter(s => s.startsWith(TAM_ORTAM)), r.hepsi).toHaveLength(1);
    expect(r.hizmet).toBe('Running');
  });

  it('hizmet durmuyor: çıkış 1, `git` / `npm` koşmaz', () => {
    const d = kur();
    eskiKurulum(d);
    const r = kos(d, { SAHTE_DURMA: 'asla' });
    expect(r.cikis, r.hepsi).toBe(1);
    expect(r.olaylar, r.hepsi).toEqual(['durdur']);
    expect(r.cikti).toContain('did not reach Stopped');
  });

  it.each<[string, string[]]>([
    ['fetch', ['git fetch']],
    ['checkout', ['git fetch', 'git checkout']],
    ['reset', ['git fetch', 'git checkout', 'git reset']],
    ['ci', ['git fetch', 'git checkout', 'git reset', 'npm ci']],
    ['build', ['git fetch', 'git checkout', 'git reset', 'npm ci', 'npm run']],
  ])('`%s` hatası: çıkış 1, sonraki adım yok, eski ortam dosyası diskte yok, hizmet durmuş', (dusen, sira) => {
    const d = kur();
    eskiKurulum(d);
    const r = kos(d, { SAHTE_DUSEN: dusen });
    expect(r.cikis, r.hepsi).toBe(1);
    expect(r.olaylar, r.hepsi).toEqual(['durdur', ...sira]);
    expect(r.cikti).toMatch(new RegExp(`FAILED: (git|npm|npm run) ${dusen} failed \\(exit 1\\)`));
    expect(r.ortam).toBeNull();
    expect(r.hizmet).toBe('Stopped');
  });

  it('`clone` hatası: çıkış 1, sonraki adım yok', () => {
    const r = kos(kur(), { SAHTE_DUSEN: 'clone' });
    expect(r.cikis, r.hepsi).toBe(1);
    expect(r.olaylar, r.hepsi).toEqual(['git clone']);
    expect(r.cikti).toContain('FAILED: git clone failed (exit 1)');
  });

  it('dalda kip modülü yok: kurulum ve başlatma yok, ortam dosyası yazılmaz', () => {
    const d = kur();
    eskiKurulum(d);
    const r = kos(d, { SAHTE_KIPSIZ: '1' });
    expect(r.cikis, r.hepsi).toBe(1);
    expect(r.olaylar, r.hepsi).toEqual(['durdur', 'git fetch', 'git checkout', 'git reset']);
    expect(r.cikti).toContain('calismaKipi.ts');
    expect(r.ortam).toBeNull();
  });

  it.each<[string, Record<string, string>, string]>([
    ['sağlık 200 vermiyor', { SAHTE_SAGLIK: 'hata' }, 'did not return 200'],
    ['gövdede `kip` yok', { SAHTE_GOVDE: '{"status":"ok"}' }, 'kip=deneme'],
    ['gövde `canli` diyor', { SAHTE_GOVDE: '{"kip":"canli"}' }, 'kip=deneme'],
    ['değer büyük harfli', { SAHTE_GOVDE: '{"kip":"DENEME"}' }, 'kip=deneme'],
    ['gövde JSON değil', { SAHTE_GOVDE: '<html>deneme</html>' }, 'kip=deneme'],
    ['gövde boş', { SAHTE_GOVDE: '' }, 'kip=deneme'],
  ])('%s: günlük kuyruğu yazılır, hizmet durdurulur, çıkış 1', (_ad, ortam, ileti) => {
    const d = kur();
    mkdirSync(join(d.staging, 'logs'), { recursive: true });
    writeFileSync(join(d.staging, 'logs', 'service-err.log'), 'uydurma-gunluk-satiri\n');
    const r = kos(d, ortam);
    expect(r.cikis, r.hepsi).toBe(1);
    expect(r.olaylar.slice(-2), r.hepsi).toEqual(['baslat', 'durdur']);
    expect(r.hizmet).toBe('Stopped');
    expect(r.cikti).toContain(ileti);
    expect(r.cikti.indexOf('uydurma-gunluk-satiri')).toBeGreaterThan(-1);
    expect(r.cikti.indexOf('uydurma-gunluk-satiri')).toBeLessThan(r.cikti.indexOf('FAILED: '));
    expect(r.cikti).not.toContain('Staging is UP');
    expect(r.iz.filter(s => s.startsWith('saglik|'))).toHaveLength(ortam.SAHTE_SAGLIK ? 12 : 1);
    expect(r.hepsi).not.toContain('ISARET');
  });

  it('ters tırnaklı ve tek tırnaklı çok satırlı değer bütün kopyalanır', () => {
    const kopyalanan = ['FIREBASE_PRIVATE_KEY=`ISARET-bir', 'ISARET-iki`', "SUPER_ADMIN_EMAILS='ISARET-uc", "ISARET-dort' # not"];
    const r = kos(kur([DB_SATIRI, ...kopyalanan, 'SMTP_PASS=ISARET-posta', ''].join('\n')));
    expect(r.cikis, r.hepsi).toBe(0);
    ortamDogrula(r.ortam, kopyalanan);
  });

  it('beyaz listedeki değerin kapanışı yok: değer basılmadan hata, ortam dosyası yazılmaz, hizmet başlamaz', () => {
    const r = kos(kur([DB_SATIRI, 'FIREBASE_PRIVATE_KEY="ISARET-acik', 'SMTP_PASS=ISARET-posta', ''].join('\n')));
    expect(r.cikis, r.hepsi).toBe(1);
    expect(r.cikti).toContain('unterminated quoted value for FIREBASE_PRIVATE_KEY');
    expect(r.ortam).toBeNull();
    expect(r.olaylar).not.toContain('baslat');
    expect(r.hepsi).not.toContain('ISARET');
  });

  it.each<[string, string[]]>([
    ['sonraki satırlar tırnaklı', ['SUPER_ADMIN_EMAILS="ISARET-acik', 'SMTP_PASS=ISARET-posta', 'MIKRO_API_KEY="ISARET-mikro"']],
    ['sonraki yorumda kesme işareti', ["SUPER_ADMIN_EMAILS='ISARET-acik", 'SMTP_PASS=ISARET-posta', "# ISARET'in notu"]],
  ])('beyaz listedeki değer kapanmamış, %s: sonraki satırlar değerin parçası sayılmaz, hata', (_ad, satirlar) => {
    const r = kos(kur([DB_SATIRI, ...satirlar, ''].join('\n')));
    expect(r.cikis, r.hepsi).toBe(1);
    expect(r.cikti).toContain('unterminated quoted value for SUPER_ADMIN_EMAILS');
    expect(r.ortam).toBeNull();
    expect(r.olaylar).not.toContain('baslat');
    expect(r.hepsi).not.toContain('ISARET');
  });

  it('liste dışı değer kapanmamış: sonraki tırnaklı satırı yutmaz, listedeki anahtar yine kopyalanır', () => {
    const r = kos(kur([DB_SATIRI, 'DIGER="ISARET-acik', 'FIREBASE_CLIENT_EMAIL="ISARET-kimlik-eposta"', 'SMTP_PASS="ISARET-posta"', ''].join('\n')));
    expect(r.cikis, r.hepsi).toBe(0);
    ortamDogrula(r.ortam, ['FIREBASE_CLIENT_EMAIL="ISARET-kimlik-eposta"']);
  });

  it('kimlik deposu anahtarı hiç yoksa uyarı yazılır', () => {
    const r = kos(kur([DB_SATIRI, 'SUPER_ADMIN_EMAILS=ISARET-yonetici', ''].join('\n')));
    expect(r.cikis, r.hepsi).toBe(0);
    expect(r.cikti).toContain('WARNING: the production .env has no identity provider key');
    ortamDogrula(r.ortam, ['SUPER_ADMIN_EMAILS=ISARET-yonetici']);
  });

  it('deneme klasörü canlı klasörle aynı: hiçbir şeye dokunulmaz', () => {
    const d = kur();
    const r = kos(d, {}, `${d.canli}/`);
    expect(r.cikis, r.hepsi).toBe(1);
    expect(r.olaylar).toEqual([]);
    expect(readFileSync(join(d.canli, '.env'), 'utf8')).toBe(CANLI_ORTAM);
  });

  // Boş yol PowerShell konumuna çözülür: betik o klasörde ortam dosyasını silip depoyu sıfırlamamalı.
  it.each<[string, string, string | undefined]>([
    ['deneme klasörü boş', '', undefined],
    ['deneme klasörü yalnız boşluk', ' ', undefined],
    ['canlı klasör boş', 'deneme', ''],
  ])('%s: hiçbir şeye dokunulmaz', (_ad, staging, canli) => {
    const d = kur();
    const konum = join(d.kok, 'konum');
    mkdirSync(konum);
    writeFileSync(join(konum, '.env'), 'KONUM=ISARET-konum\n');
    const r = kos(d, { SAHTE_KONUM: konum }, staging, d.kok, canli);
    expect(r.cikis, r.hepsi).toBe(1);
    expect(r.iz, r.hepsi).toEqual([]);
    expect(r.cikti).toContain('must not be empty');
    expect(readFileSync(join(konum, '.env'), 'utf8')).toBe('KONUM=ISARET-konum\n');
    expect(readFileSync(join(d.canli, '.env'), 'utf8')).toBe(CANLI_ORTAM);
  });

  // .NET göreli yolu sürecin çalışma klasörüne, PowerShell komutları kendi konumuna göre çözer: ikisi ayrıyken de aynı klasör tanınmalı.
  it.each<[string, string | null, string | null]>([
    ['deneme klasörü göreli (canli)', 'canli', null],
    ['deneme klasörü göreli (./canli)', './canli', null],
    ['canlı klasör göreli, deneme klasörü mutlak', null, 'canli'],
  ])('aynı klasör, %s, süreç klasörü ayrı: hiçbir şeye dokunulmaz', (_ad, staging, canli) => {
    const d = kur();
    const r = kos(d, { SAHTE_KONUM: d.kok }, staging ?? d.canli, join(d.kok, 'sahte'), canli ?? d.canli);
    expect(r.cikis, r.hepsi).toBe(1);
    expect(r.olaylar).toEqual([]);
    expect(r.cikti).toContain('same folder');
    expect(readFileSync(join(d.canli, '.env'), 'utf8')).toBe(CANLI_ORTAM);
  });
});
