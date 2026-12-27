// @vitest-environment node
/**
 * Dağıtım betiği (`deploy/windows/deploy.ps1`): paket değişen yayın siteyi düşürmemeli.
 *
 * Üç bölüm:
 *   1. PowerShell 5.1 çiti: `deploy/windows/*.ps1` dosyalarının her biri sözdizimi ağacı + jeton taramasından geçer.
 *   2. Kaynak çitleri: `npm` satırları, çıkış kodu denetimi, `git reset` öncesinde betiğin durdurulmaması.
 *   3. Benzetim: betik `pwsh` ile GERÇEKTEN koşar; `git` / `npm` PATH'e konan sahte bash betikleri, servis / ağ / disk /
 *      zamanlanmış görev komutları sarmalayıcıda tanımlanan sahte işlevlerdir. Gerçek `npm`, servis ve ağ kullanılmaz;
 *      betikte test için parametre ya da kanca yoktur.
 *
 * SAHTELERİN SÖZLEŞMESİ (hepsi ortam değişkeni; verilmeyen = olağan davranış):
 *   SAHTE_IZ              iz dosyası: her sahte çağrı bir satır (`|` ile ayrılmış alanlar)
 *   SAHTE_APP             geçici uygulama klasörü (gerçek yol)
 *   SAHTE_KILIT_YENI      `git reset --hard origin/main` kilit dosyasına bunu yazar (boş: kilit değişmez, hızlı yol)
 *   SAHTE_RESET_CIKIS     `git reset` çıkış kodu (0)
 *   SAHTE_HAZIRLIK_CIKIS  hazırlık klasöründe (`deps-stage`) koşan `npm ci` çıkış kodu (0)
 *   SAHTE_CI1_CIKIS       uygulama klasöründeki ilk `npm ci` çıkış kodu (0)
 *   SAHTE_CI2_CIKIS       uygulama klasöründeki ikinci ve sonraki `npm ci` çıkış kodu (0)
 *   SAHTE_DERLEME_CIKIS   `npm run build` çıkış kodu (0)
 *   SAHTE_DERLEME_DOSYASIZ  `1`: derleme çıktı klasörünü açar ama `index.html` yazmaz
 *   SAHTE_BOS_ALAN        `Get-PSDrive` boş alanı bayt olarak (100 GB); `bos`: değer yok; `hata`: işlev hata fırlatır
 *   SAHTE_DURMA           `Get-Service` kaçıncı sorguda `Stopped` der (1); `asla`: hep `Running`
 *   SAHTE_SAGLIK          sağlık ucunun durum kodu (200)
 *   SAHTE_AD              düşecek ad değiştirmeler: `kaynak>yeni:N` (ilk N çağrı) ya da `kaynak>yeni:hep`; `;` ile ayrılır
 *   SAHTE_SILME           silinemeyecek klasör / dosya adları (yolun son parçası); `;` ile ayrılır
 *   SAHTE_BASLAT_HATA     `1`: `Restart-Service` ize yazdıktan sonra hata fırlatır
 *   SAHTE_YOL_HATA        `Test-Path` bu adı (yolun son parçası) sorarken hata fırlatır
 *   SAHTE_GOVDE           sağlık yanıtının gövdesi (`Content`); verilmezse gövde yok
 *   SAHTE_GOREV_HATA      `1`: `Register-ScheduledTask` ize yazdıktan sonra hata fırlatır
 *
 * PATH'e ayrıca sahte `node.exe` (yalnız bulunması için) ve her çağrısını ize yazan sahte `nssm` konur; zamanlanmış görev
 * sahteleri de ize yazar. Uydurma ortam dosyası, kip modülü ve yedek betiği yalnız isteyen senaryoda uygulama klasörüne konur.
 *
 * `npm ci` sahtesi gerçeği gibi önce bulunduğu klasördeki `node_modules`ı siler; başarıda `isaret-yeni`, başarısızlıkta
 * yarım ağaç (`isaret-yarim`) bırakır. Başarıda gerçeği gibi `node_modules/.package-lock.json` da yazar: betik bu dosyayı
 * «kurulum tamamlandı» işareti sayar.
 */
import { describe, it, expect, afterAll, afterEach } from 'vitest';
import { spawnSync } from 'child_process';
import { createHash } from 'crypto';
import { chmodSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'fs';
import { join } from 'path';
import { PWSH, WIN, geciciKlasor, temizle } from './pwshDuzenegi';

const KOK = join(__dirname, '..', '..');
const PS_KLASORU = join(KOK, 'deploy', 'windows');
const BETIK_YOLU = join(PS_KLASORU, 'deploy.ps1');
const BETIK = readFileSync(BETIK_YOLU, 'utf8');

function pwshKos(betikMetni: string, args: string[]): string {
  const klasor = geciciKlasor('cetpa-dagitim-tarama-');
  const yol = join(klasor, 'tarayici.ps1');
  writeFileSync(yol, betikMetni);
  const r = spawnSync(PWSH as string, ['-NoProfile', '-NonInteractive', '-File', yol, ...args], { encoding: 'utf8' });
  expect(r.status, `${r.stdout}${r.stderr}`).toBe(0);
  return r.stdout;
}

describe('PowerShell koşucuda bulunmalı', () => {
  it('`CI` ortamında `pwsh` yoksa benzetim atlanmış olur: kırmızı', () => {
    if (process.env.CI && !WIN) expect(PWSH).not.toBeNull();
  });
});

// ── 1. PowerShell 5.1 çiti ───────────────────────────────────────────────────────────────────────────────────────────
const SOZDIZIMI_TARAYICI = `param([Parameter(ValueFromRemainingArguments = $true)][string[]]$Dosyalar)
function Jetonlar($liste) {
    foreach ($j in $liste) {
        $j
        if ($j -is [System.Management.Automation.Language.StringExpandableToken] -and $j.NestedTokens) { Jetonlar $j.NestedTokens }
    }
}
foreach ($d in $Dosyalar) {
    $jeton = $null; $hata = $null
    $agac = [System.Management.Automation.Language.Parser]::ParseFile($d, [ref]$jeton, [ref]$hata)
    $bulgu = @()
    if ($hata.Count -gt 0) { $bulgu += 'AYRISTIRMA' }
    $agac.FindAll({ $true }, $true) | ForEach-Object {
        $tur = $_.GetType().Name
        if ($tur -eq 'PipelineChainAst' -or $tur -eq 'TernaryExpressionAst') { $bulgu += $tur }
        if ($tur -eq 'PipelineAst' -and $_.Background) { $bulgu += 'ArkaPlan' }
        if ($tur -eq 'CommandAst' -and $_.GetCommandName() -eq 'Join-Path' -and @($_.CommandElements | Select-Object -Skip 1 | Where-Object { $_ -isnot [System.Management.Automation.Language.CommandParameterAst] }).Count -gt 2) { $bulgu += 'JoinPathUcParca' }
    }
    Jetonlar $jeton | ForEach-Object {
        $tur = $_.Kind.ToString()
        if (@('AndAnd', 'OrOr', 'QuestionQuestion', 'QuestionDot', 'QuestionQuestionEquals', 'QuestionLBracket') -contains $tur) { $bulgu += $tur }
    }
    Write-Output ($d + [char]9 + (($bulgu | Sort-Object -Unique) -join ','))
}
`;

function sozdizimiTara(dosyalar: string[]): Map<string, string[]> {
  const sonuc = new Map<string, string[]>();
  for (const satir of pwshKos(SOZDIZIMI_TARAYICI, dosyalar).split('\n').filter(s => s.includes('\t'))) {
    const [dosya, bulgular] = satir.trimEnd().split('\t');
    sonuc.set(dosya, (bulgular ?? '').split(',').filter(Boolean));
  }
  return sonuc;
}

describe.skipIf(!PWSH)('PowerShell 5.1 çiti (`deploy/windows/*.ps1`)', () => {
  afterAll(temizle);

  it('hiçbir betikte 5.1\'in tanımadığı yapı yok', () => {
    const dosyalar = readdirSync(PS_KLASORU).filter(a => a.endsWith('.ps1')).map(a => join(PS_KLASORU, a));
    expect(dosyalar).toContain(BETIK_YOLU);
    const sonuc = sozdizimiTara(dosyalar);
    expect([...sonuc.keys()].sort()).toEqual([...dosyalar].sort());
    expect([...sonuc].filter(([, b]) => b.length > 0)).toEqual([]);
  });

  it('çit uydurma betiklerdeki her yasak yapıyı yakalar (dize içindeki alt ifade dâhil)', () => {
    const ornekler: [string, string, string[]][] = [
      ['ve.ps1', 'git status && git log\n', ['AndAnd', 'PipelineChainAst']],
      ['veya.ps1', 'git status || git log\n', ['OrOr', 'PipelineChainAst']],
      ['uclu.ps1', '$a = $true ? 1 : 2\n', ['TernaryExpressionAst']],
      ['bos.ps1', '$a = $b ?? 1\n', ['QuestionQuestion']],
      ['nokta.ps1', '$a = ${b}?.Length\n', ['QuestionDot']],
      ['ata.ps1', '$a ??= 1\n', ['QuestionQuestionEquals']],
      ['dize.ps1', 'Write-Host "x $($b ?? 1)"\n', ['QuestionQuestion']],
      ['dizin.ps1', '$a = ${b}?[0]\n', ['QuestionLBracket']],
      ['arka.ps1', 'git status &\n', ['ArkaPlan']],
      ['yol.ps1', "$a = Join-Path $b 'c' 'd'\n", ['JoinPathUcParca']],
    ];
    const klasor = geciciKlasor('cetpa-dagitim-cit-');
    for (const [ad, metin] of ornekler) writeFileSync(join(klasor, ad), metin);
    const sonuc = sozdizimiTara(ornekler.map(([ad]) => join(klasor, ad)));
    for (const [ad, , beklenen] of ornekler) expect(sonuc.get(join(klasor, ad)), ad).toEqual(beklenen);
  });
});

// ── 2. Kaynak çitleri ────────────────────────────────────────────────────────────────────────────────────────────────
describe('deploy.ps1 kaynak çitleri (metin)', () => {
  const satirlar = BETIK.split(/\r?\n/);
  const npmSatirlari = satirlar.map((metin, no) => ({ metin, no })).filter(s => /^\s*npm\s+(ci|run)\b/.test(s.metin));

  it('`npm ci` satırı 3, `npm run` satırı 2', () => {
    expect({
      ci: npmSatirlari.filter(s => /^\s*npm\s+ci\b/.test(s.metin)).length,
      run: npmSatirlari.filter(s => /^\s*npm\s+run\b/.test(s.metin)).length,
    }).toEqual({ ci: 3, run: 2 });
  });

  it('her `npm` satırından sonraki ilk kod satırı `$LASTEXITCODE` denetimi', () => {
    expect(npmSatirlari.length).toBeGreaterThan(0);
    const denetimsiz = npmSatirlari.filter(s => {
      const sonraki = satirlar.slice(s.no + 1).find(m => m.trim() !== '' && !m.trim().startsWith('#'));
      return !sonraki?.includes('$LASTEXITCODE');
    });
    expect(denetimsiz.map(s => `${s.no + 1}: ${s.metin.trim()}`)).toEqual([]);
  });

  it('`npm` satırlarında `2>&1` ve `--dry-run` yok', () => {
    expect(npmSatirlari.filter(s => s.metin.includes('2>&1') || s.metin.includes('--dry-run'))).toEqual([]);
  });

  it('her `Restart-Service` çağrısı `-Force` taşır', () => {
    const baslatma = satirlar.filter(s => /^\s*Restart-Service\b/.test(s));
    expect(baslatma.length).toBeGreaterThan(0);
    expect(baslatma.filter(s => !/\s-Force\b/.test(s))).toEqual([]);
  });

  it('kip satırı araması harf duyarlı ve deseni açık: harf duyarsız eşleşme makinenin kültürüne bağlıdır', () => {
    expect(BETIK).toContain("Select-String -LiteralPath $envFile -CaseSensitive -Pattern '^\\s*(export\\s+)?[Cc][Ee][Tt][Pp][Aa]_[Kk][Ii][Pp]\\s*='");
  });

  it('istem kapatma değişkeni yerinde; satır başında `git reset` tam 1', () => {
    expect(BETIK).toContain('GIT_TERMINAL_PROMPT');
    expect(satirlar.filter(s => /^\s*git reset\b/.test(s))).toHaveLength(1);
  });
});

/** `ERKEN`: sıfırlamadan önce başlayan durdurucu deyimler. `NPM`: her `npm` komutu (satırı ve yönlendirme sayısı). */
const DURDURUCU_TARAYICI = `param([string]$Dosya)
$jeton = $null; $hata = $null
$agac = [System.Management.Automation.Language.Parser]::ParseFile($Dosya, [ref]$jeton, [ref]$hata)
$komutlar = $agac.FindAll({ param($n) $n -is [System.Management.Automation.Language.CommandAst] }, $true)
$sifirla = $komutlar | Where-Object { $_.GetCommandName() -eq 'git' -and $_.CommandElements.Count -gt 1 -and $_.CommandElements[1].Extent.Text -eq 'reset' } | Select-Object -First 1
if (-not $sifirla) { Write-Output 'SIFIRLAMA-YOK'; exit 0 }
$sinir = $sifirla.Extent.StartOffset
$agac.FindAll({ param($n)
    $n -is [System.Management.Automation.Language.ExitStatementAst] -or
    $n -is [System.Management.Automation.Language.ThrowStatementAst] -or
    ($n -is [System.Management.Automation.Language.CommandAst] -and $n.GetCommandName() -eq 'Write-Error')
}, $true) | Where-Object { $_.Extent.StartOffset -lt $sinir } | ForEach-Object { Write-Output ('ERKEN ' + $_.Extent.StartLineNumber) }
$komutlar | Where-Object { $_.GetCommandName() -eq 'npm' } | ForEach-Object { Write-Output ('NPM ' + $_.Extent.StartLineNumber + ' ' + $_.Redirections.Count) }
`;

describe.skipIf(!PWSH)('deploy.ps1 kaynak çitleri (sözdizimi ağacı)', () => {
  afterAll(temizle);
  const tara = (yol: string) => pwshKos(DURDURUCU_TARAYICI, [yol]).split('\n').map(s => s.trim()).filter(Boolean);

  it('sıfırlamadan önce `exit` / `throw` / `Write-Error` yok; `npm` komutları satır başında ve yönlendirmesiz', () => {
    const sonuc = tara(BETIK_YOLU);
    expect(sonuc).not.toContain('SIFIRLAMA-YOK');
    expect(sonuc.filter(s => s.startsWith('ERKEN'))).toEqual([]);
    const satirlar = BETIK.split(/\r?\n/);
    const npm = sonuc.filter(s => s.startsWith('NPM ')).map(s => s.split(' ').slice(1).map(Number));
    expect(npm.length).toBeGreaterThan(0);
    for (const [no, yonlendirme] of npm) {
      expect(satirlar[no - 1], `satır ${no}`).toMatch(/^\s*npm\s/);
      expect(yonlendirme, `satır ${no}`).toBe(0);
    }
  });

  it('tarayıcı sıfırlamadan önceki durdurucu deyimi ve yönlendirmeyi yakalar', () => {
    const yol = join(geciciKlasor('cetpa-dagitim-durdurucu-'), 'uydurma.ps1');
    writeFileSync(yol, "exit 1\nthrow 'a'\nWrite-Error 'b'\ngit reset --hard x\nexit 0\nnpm ci 2>$null\n");
    expect(tara(yol)).toEqual(['ERKEN 1', 'ERKEN 2', 'ERKEN 3', 'NPM 6 1']);
  });
});

/** Betikteki iki işlevi sözdizimi ağacından alıp geçici klasörlerde çağırır; boru hattına düşen HER nesneyi sayar. */
const ISLEV_SINAYICI = `param([string]$Dosya, [string]$Kok)
$ErrorActionPreference = 'Stop'
$jeton = $null; $hata = $null
$agac = [System.Management.Automation.Language.Parser]::ParseFile($Dosya, [ref]$jeton, [ref]$hata)
$agac.FindAll({ param($n) $n -is [System.Management.Automation.Language.FunctionDefinitionAst] }, $true) |
    Where-Object { @('Rename-WithRetry', 'Switch-Dist') -contains $_.Name } |
    ForEach-Object { . ([scriptblock]::Create($_.Extent.Text)) }
function Start-Sleep { }
function Klasor([string]$durum, [string[]]$adlar) {
    $k = Join-Path $Kok $durum
    New-Item -ItemType Directory -Path $k | Out-Null
    foreach ($a in $adlar) {
        New-Item -ItemType Directory -Path (Join-Path $k $a) | Out-Null
        Set-Content -LiteralPath (Join-Path (Join-Path $k $a) 'isaret') -Value $a
    }
    $k
}
function Bildir([string]$durum, $donen) {
    $d = @($donen)
    $tur = ($d | ForEach-Object { $_.GetType().Name }) -join ','
    Write-Host ('SONUC ' + $durum + ' ' + $tur + ' ' + ($d -join ','))
}
$k = Klasor 'ad-basari' @('a')
Bildir 'ad-basari' (Rename-WithRetry (Join-Path $k 'a') 'b')
$k = Klasor 'ad-hata' @('a', 'b')
Bildir 'ad-hata' (Rename-WithRetry (Join-Path $k 'a') 'b')
foreach ($durum in @(@('takas-basari', @('dist', 'dist.new')), @('takas-ilk-adim', @('dist', 'dist.new', 'dist.old')), @('takas-ikinci-adim', @('dist')))) {
    $k = Klasor $durum[0] $durum[1]
    Bildir $durum[0] (Switch-Dist (Join-Path $k 'dist') (Join-Path $k 'dist.new') (Join-Path $k 'dist.old'))
}
`;

describe.skipIf(!PWSH)('deploy.ps1 işlevleri', () => {
  afterAll(temizle);

  it('`Rename-WithRetry` ve `Switch-Dist` her yolda YALNIZ tek bir `$true` / `$false` döndürür', () => {
    const kok = geciciKlasor('cetpa-dagitim-islev-');
    const sonuc = pwshKos(ISLEV_SINAYICI, [BETIK_YOLU, kok]).split('\n').map(s => s.trim()).filter(s => s.startsWith('SONUC '));
    expect(sonuc).toEqual([
      'SONUC ad-basari Boolean True',
      'SONUC ad-hata Boolean False',
      'SONUC takas-basari Boolean True',
      'SONUC takas-ilk-adim Boolean False',
      'SONUC takas-ikinci-adim Boolean False',
    ]);
  });
});

// ── 3. Benzetim ──────────────────────────────────────────────────────────────────────────────────────────────────────
const SAHTE_GIT = `#!/bin/bash
for b in "$@"; do
  if [ "$b" = fetch ]; then echo 'git|fetch' >> "$SAHTE_IZ"; echo 'sahte-git: fetch'; exit 0; fi
  if [ "$b" = reset ]; then
    echo 'git|reset' >> "$SAHTE_IZ"
    if [ -n "$SAHTE_KILIT_YENI" ]; then printf '%s' "$SAHTE_KILIT_YENI" > "$SAHTE_APP/package-lock.json"; fi
    echo 'HEAD is now at 0000000 sahte'
    exit "\${SAHTE_RESET_CIKIS:-0}"
  fi
done
echo "sahte-git: $*"
exit 0
`;

const SAHTE_NPM = `#!/bin/bash
burasi="$(pwd -P)"
if [ "$1" = ci ]; then
  damga=yok; [ -e "$SAHTE_APP/.deploy-state/lock.hash" ] && damga=var
  kilit="$(cat package-lock.json 2>/dev/null)"
  pj=yok; [ -e package.json ] && pj=var
  if [ "$(basename "$burasi")" = deps-stage ]; then
    yer=hazirlik; cikis="\${SAHTE_HAZIRLIK_CIKIS:-0}"
  elif [ "$burasi" = "$SAHTE_APP" ]; then
    yer=asil
    n=$(( $(cat "$SAHTE_IZ.sayac" 2>/dev/null) + 1 )); echo "$n" > "$SAHTE_IZ.sayac"
    if [ "$n" = 1 ]; then cikis="\${SAHTE_CI1_CIKIS:-0}"; else cikis="\${SAHTE_CI2_CIKIS:-0}"; fi
  else
    yer=baska; cikis=97
  fi
  echo "npm|ci|$yer|$*|damga=$damga|kilit=$kilit|pj=$pj" >> "$SAHTE_IZ"
  rm -rf ./node_modules
  mkdir -p node_modules
  if [ "$cikis" = 0 ]; then echo yeni > node_modules/isaret-yeni; echo '{}' > node_modules/.package-lock.json; else echo yarim > node_modules/isaret-yarim; fi
  echo "sahte-npm: ci $yer $cikis"
  exit "$cikis"
fi
if [ "$1" = run ]; then
  yer=baska; [ "$burasi" = "$SAHTE_APP" ] && yer=asil
  echo "npm|run|$yer|$*" >> "$SAHTE_IZ"
  cikti=dist
  onceki=''
  for b in "$@"; do [ "$onceki" = --outDir ] && cikti="$b"; onceki="$b"; done
  rm -rf "./$cikti"
  mkdir -p "$cikti"
  [ "$SAHTE_DERLEME_DOSYASIZ" = 1 ] || printf yeni > "$cikti/index.html"
  echo "sahte-npm: build \${SAHTE_DERLEME_CIKIS:-0}"
  exit "\${SAHTE_DERLEME_CIKIS:-0}"
fi
echo "npm|bilinmeyen|$*" >> "$SAHTE_IZ"
exit 98
`;

const SAHTE_NODE = `#!/bin/bash
exit 0
`;

const SAHTE_NSSM = `#!/bin/bash
echo "nssm|$*" >> "$SAHTE_IZ"
exit 0
`;

const SARMALAYICI = `param([string]$Betik, [string]$Uygulama, [string]$Hizmet)
$global:SahteSorgu = 0
$global:SahteAdSayac = @{}
function Sahte-Iz([string]$s) { Add-Content -LiteralPath $env:SAHTE_IZ -Value $s }
function Stop-Service { [CmdletBinding()] param([Parameter(Position = 0)][string]$Name, [switch]$Force) Sahte-Iz "servis|durdur|$Name" }
function Restart-Service {
    [CmdletBinding()] param([Parameter(Position = 0)][string]$Name, [switch]$Force)
    Sahte-Iz "servis|baslat|$Name|force=$Force"
    if ($env:SAHTE_BASLAT_HATA) { throw 'sahte baslatma hatasi' }
}
function Get-Service {
    [CmdletBinding()] param([Parameter(Position = 0)][string]$Name)
    $global:SahteSorgu++
    $durum = 'Running'
    if ($env:SAHTE_DURMA -ne 'asla') {
        $esik = 1
        if ($env:SAHTE_DURMA) { $esik = [int]$env:SAHTE_DURMA }
        if ($global:SahteSorgu -ge $esik) { $durum = 'Stopped' }
    }
    Sahte-Iz "servis|sorgu|$durum"
    [pscustomobject]@{ Name = $Name; Status = $durum }
}
function Invoke-WebRequest {
    [CmdletBinding()] param([Parameter(Position = 0)][string]$Uri, [switch]$UseBasicParsing, [int]$TimeoutSec)
    Sahte-Iz 'saglik'
    $kod = 200
    if ($env:SAHTE_SAGLIK) { $kod = [int]$env:SAHTE_SAGLIK }
    [pscustomobject]@{ StatusCode = $kod; Content = $env:SAHTE_GOVDE }
}
function Start-Sleep { }
function Get-PSDrive {
    [CmdletBinding()] param([Parameter(Position = 0)][string]$Name)
    Sahte-Iz 'disk'
    if ($env:SAHTE_BOS_ALAN -eq 'hata') { throw 'sahte disk hatasi' }
    $bos = 100GB
    if ($env:SAHTE_BOS_ALAN -eq 'bos') { $bos = $null } elseif ($env:SAHTE_BOS_ALAN) { $bos = [long]$env:SAHTE_BOS_ALAN }
    [pscustomobject]@{ Name = $Name; Free = $bos }
}
function Get-ScheduledTask { Sahte-Iz "gorev|Get-ScheduledTask|$args" }
function Unregister-ScheduledTask { Sahte-Iz "gorev|Unregister-ScheduledTask|$args" }
function New-ScheduledTaskAction { Sahte-Iz 'gorev|New-ScheduledTaskAction' }
function New-ScheduledTaskTrigger { Sahte-Iz 'gorev|New-ScheduledTaskTrigger' }
function New-ScheduledTaskSettingsSet { Sahte-Iz 'gorev|New-ScheduledTaskSettingsSet' }
function New-ScheduledTaskPrincipal { Sahte-Iz 'gorev|New-ScheduledTaskPrincipal' }
function Register-ScheduledTask {
    Sahte-Iz "gorev|Register-ScheduledTask|$args"
    if ($env:SAHTE_GOREV_HATA) { throw 'sahte gorev hatasi' }
}
function Rename-Item {
    [CmdletBinding(DefaultParameterSetName = 'Yol')] param(
        [Parameter(ParameterSetName = 'Yol', Position = 0, Mandatory = $true)][string]$Path,
        [Parameter(ParameterSetName = 'Duz', Mandatory = $true)][string]$LiteralPath,
        [Parameter(Position = 1, Mandatory = $true)][string]$NewName,
        [switch]$Force)
    $kaynak = $Path
    if ($LiteralPath) { $kaynak = $LiteralPath }
    $cift = (Split-Path -Leaf $kaynak) + '>' + $NewName
    foreach ($kural in ([string]$env:SAHTE_AD -split ';')) {
        if (-not $kural) { continue }
        $parca = $kural -split ':'
        if ($parca[0] -ne $cift) { continue }
        $global:SahteAdSayac[$cift] = 1 + [int]$global:SahteAdSayac[$cift]
        if ($parca[1] -eq 'hep' -or $global:SahteAdSayac[$cift] -le [int]$parca[1]) {
            Sahte-Iz "ad|$cift|dustu"
            throw "sahte ad degistirme hatasi: $cift"
        }
    }
    Sahte-Iz "ad|$cift|gecti"
    Microsoft.PowerShell.Management\\Rename-Item @PSBoundParameters
}
function Remove-Item {
    [CmdletBinding(DefaultParameterSetName = 'Yol')] param(
        [Parameter(ParameterSetName = 'Yol', Position = 0, Mandatory = $true, ValueFromPipeline = $true)][string[]]$Path,
        [Parameter(ParameterSetName = 'Duz', Mandatory = $true)][string[]]$LiteralPath,
        [switch]$Recurse,
        [switch]$Force)
    process {
        foreach ($hedef in (@($Path) + @($LiteralPath))) {
            if (-not $hedef) { continue }
            $yaprak = Split-Path -Leaf $hedef
            if (([string]$env:SAHTE_SILME -split ';') -contains $yaprak) {
                Sahte-Iz "sil|$yaprak|dustu"
                # Gercegi gibi: cagiranin hata tercihine uyar (\`-ErrorAction SilentlyContinue\` ile sessiz kalir).
                Write-Error "sahte silme hatasi: $yaprak"
                return
            }
        }
        Microsoft.PowerShell.Management\\Remove-Item @PSBoundParameters
    }
}
function Test-Path {
    [CmdletBinding()] param([Parameter(Position = 0, Mandatory = $true)][string[]]$Path)
    if ($env:SAHTE_YOL_HATA -and (Split-Path -Leaf $Path[0]) -eq $env:SAHTE_YOL_HATA) {
        Sahte-Iz "yol|$($env:SAHTE_YOL_HATA)|hata"
        throw "sahte yol hatasi: $($env:SAHTE_YOL_HATA)"
    }
    Microsoft.PowerShell.Management\\Test-Path @PSBoundParameters
}
if ($Hizmet) {
    & $Betik -AppDir $Uygulama -SkipIis -ServiceName $Hizmet
} else {
    & $Betik -AppDir $Uygulama -SkipIis
}
exit $LASTEXITCODE
`;

const ESKI_KILIT = 'eski-kilit';
const YENI_KILIT = 'yeni-kilit';
const ozet = (s: string) => createHash('sha256').update(s).digest('hex').toUpperCase();

/** İzdeki asıl olaylar: hazırlık kurulumu, servis durdurma / başlatma, asıl kurulum, derleme. */
type Olay = 'hazirlik-ci' | 'durdur' | 'asil-ci' | 'derleme' | 'baslat';

interface Secenek {
  /** `hizli`: kilit değişmez. */
  yol?: 'yavas' | 'hizli';
  /** Önceki koşudan kalmış `node_modules.old`. */
  bayatYedek?: boolean;
  /** Önceki koşu kurulumun ortasında kalmış: `node_modules` yarım (npm'in tamamlanma dosyası yok). */
  yarimAgac?: boolean;
  /** Önceki başarısız koşunun kenara aldığı yarım ağaç (`node_modules.failed`). */
  kenardakiYarim?: boolean;
  /** `package.json` olmadan: hazırlık klasörüne kopyalama hata verir. */
  paketJsonYok?: boolean;
  /** Betiğe geçirilen hizmet adı; verilmezse parametre hiç geçirilmez (betiğin varsayılanı: canlı). */
  hizmet?: string;
  /** Uygulama klasörüne yazılacak uydurma ortam dosyasının metni; verilmezse dosya yok. */
  ortamDosyasi?: string;
  kipModulu?: boolean;
  yedekBetigi?: boolean;
  ortam?: Record<string, string>;
}

interface Sonuc {
  cikis: number | null;
  cikti: string;
  /** Betiğin stdout'a yazdığı son satır: başarısız yolda `Write-Host` iletisi. */
  sonSatir: string;
  stdout: string;
  iz: string[];
  olaylar: Olay[];
  npmCi: (yer: 'hazirlik' | 'asil') => { args: string; damga: string; kilit: string; pj: string }[];
  derlemeler: string[];
  var: (yol: string) => boolean;
  dist: () => string | null;
  damga: () => string | null;
}

function kos(o: Secenek = {}): Sonuc {
  const kok = geciciKlasor('cetpa-dagitim-');
  const app = join(kok, 'app');
  const sahte = join(kok, 'sahte');
  const iz = join(kok, 'iz.txt');
  const yaz = (yol: string, metin: string) => { mkdirSync(join(app, yol, '..'), { recursive: true }); writeFileSync(join(app, yol), metin); };
  mkdirSync(app);
  mkdirSync(sahte);
  if (!o.paketJsonYok) yaz('package.json', '{}');
  yaz('package-lock.json', ESKI_KILIT);
  if (o.yarimAgac) {
    yaz('node_modules/isaret-onceki-yarim', 'yarim');
  } else {
    yaz('node_modules/isaret-eski', 'eski');
    yaz('node_modules/.package-lock.json', '{}');
  }
  yaz('dist/index.html', 'eski');
  yaz('.deploy-state/lock.hash', ozet(ESKI_KILIT));
  if (o.bayatYedek) yaz('node_modules.old/isaret-bayat', 'bayat');
  if (o.kenardakiYarim) yaz('node_modules.failed/isaret-cop', 'cop');
  if (o.ortamDosyasi !== undefined) yaz('.env', o.ortamDosyasi);
  if (o.kipModulu) yaz('src/server/calismaKipi.ts', '');
  if (o.yedekBetigi) yaz('scripts/backup-tenants.mjs', '');
  for (const [ad, metin] of [['git', SAHTE_GIT], ['npm', SAHTE_NPM], ['node.exe', SAHTE_NODE], ['nssm', SAHTE_NSSM]] as const) {
    writeFileSync(join(sahte, ad), metin);
    chmodSync(join(sahte, ad), 0o755);
  }
  const sarmalayici = join(kok, 'sarmalayici.ps1');
  writeFileSync(sarmalayici, SARMALAYICI);

  const r = spawnSync(PWSH as string, ['-NoProfile', '-NonInteractive', '-File', sarmalayici, '-Betik', BETIK_YOLU, '-Uygulama', app, ...(o.hizmet ? ['-Hizmet', o.hizmet] : [])], {
    cwd: kok,
    encoding: 'utf8',
    timeout: 60_000,
    // Dar PATH: sahteler önde; makinedeki gerçek `npm` erişilebilir klasörlerin önüne geçemez.
    env: {
      NODE_ENV: 'test', PATH: `${sahte}:/usr/bin:/bin`, HOME: kok, NO_COLOR: '1', SAHTE_IZ: iz, SAHTE_APP: app,
      SAHTE_KILIT_YENI: o.yol === 'hizli' ? '' : YENI_KILIT,
      ...o.ortam,
    },
  });
  // eslint-disable-next-line no-control-regex -- renk kaçışları ayıklanıyor
  const stdout = (r.stdout ?? '').replace(/\x1b\[[0-9;]*m/g, '');
  const satirlar = existsSync(iz) ? readFileSync(iz, 'utf8').split('\n').map(s => s.trimEnd()).filter(Boolean) : [];
  const oku = (yol: string) => (existsSync(join(app, yol)) ? readFileSync(join(app, yol), 'utf8').trim() : null);
  const olay = (s: string): Olay[] => {
    if (s.startsWith('npm|ci|hazirlik|')) return ['hazirlik-ci'];
    if (s.startsWith('npm|ci|asil|')) return ['asil-ci'];
    if (s.startsWith('npm|run|')) return ['derleme'];
    if (s.startsWith('servis|durdur|')) return ['durdur'];
    if (s.startsWith('servis|baslat|')) return ['baslat'];
    return [];
  };
  return {
    cikis: r.status,
    cikti: `--- stdout\n${stdout}\n--- stderr\n${r.stderr}\n--- iz\n${satirlar.join('\n')}`,
    sonSatir: stdout.split('\n').map(s => s.trim()).filter(Boolean).slice(-1)[0] ?? '',
    stdout,
    iz: satirlar,
    olaylar: satirlar.flatMap(olay),
    npmCi: yer => satirlar.filter(s => s.startsWith(`npm|ci|${yer}|`)).map(s => {
      const [, , , args, damga, kilit, pj] = s.split('|');
      return { args, damga: damga.replace('damga=', ''), kilit: kilit.replace('kilit=', ''), pj: pj.replace('pj=', '') };
    }),
    derlemeler: satirlar.filter(s => s.startsWith('npm|run|')).map(s => s.split('|').slice(2).join('|')),
    var: yol => existsSync(join(app, yol)),
    dist: () => oku('dist/index.html'),
    damga: () => oku('.deploy-state/lock.hash'),
  };
}

const HAZIRLIK = 'ci --legacy-peer-deps --ignore-scripts --no-audit --no-fund';
const ILK_KURULUM = 'ci --legacy-peer-deps --prefer-offline --no-audit --no-fund';
const IKINCI_KURULUM = 'ci --legacy-peer-deps --no-audit --no-fund';
const YAVAS_SIRA: Olay[] = ['hazirlik-ci', 'durdur', 'asil-ci', 'derleme', 'baslat'];

/** Başarısız yol: çıkış 1 ve son stdout satırı betiğin kendi ASCII iletisi (bilgi satırı ya da sahte çıktısı değil). */
function basarisiz(r: Sonuc, ileti?: string): void {
  expect(r.cikis, r.cikti).toBe(1);
  expect(r.sonSatir, r.cikti).not.toMatch(/^(==>|sahte-|HEAD is now at|health attempt)/);
  expect(r.sonSatir, r.cikti).toMatch(/^[\x20-\x7e]+$/);
  if (ileti) expect(r.sonSatir, r.cikti).toContain(ileti);
}

/** Servis durduktan sonraki başarısızlık: servis yeniden başlatılmış ve damga yazılmamış olmalı. */
function servisAyaktaDamgaYok(r: Sonuc): void {
  expect(r.olaylar.slice(-1), r.cikti).toEqual(['baslat']);
  expect(r.damga(), r.cikti).toBeNull();
}

describe.skipIf(!PWSH)('deploy.ps1 benzetimi', () => {
  afterEach(temizle);

  it('1: yavaş yol başarı: paketler servis açıkken iner; kurulum anında damga yok; artık klasör kalmaz', () => {
    const r = kos();
    expect(r.cikis, r.cikti).toBe(0);
    expect(r.olaylar, r.cikti).toEqual(YAVAS_SIRA);
    expect(r.npmCi('hazirlik')).toEqual([{ args: HAZIRLIK, damga: 'var', kilit: YENI_KILIT, pj: 'var' }]);
    expect(r.npmCi('asil')).toEqual([{ args: ILK_KURULUM, damga: 'yok', kilit: YENI_KILIT, pj: 'var' }]);
    expect(r.derlemeler).toEqual(['asil|run build -- --outDir dist.new --emptyOutDir']);
    expect(r.iz.filter(s => s.startsWith('servis|baslat|'))).toEqual(['servis|baslat|cetpa|force=True']);
    expect(r.var('node_modules/isaret-yeni')).toBe(true);
    expect(r.dist()).toBe('yeni');
    expect(r.damga()).toBe(ozet(YENI_KILIT));
    for (const artik of ['node_modules.old', 'dist.old', 'dist.new', '.deploy-state/deps-stage']) expect(r.var(artik), artik).toBe(false);
  });

  it('2: hazırlık kurulumu başarısız: servise ve diske dokunulmaz', () => {
    const r = kos({ ortam: { SAHTE_HAZIRLIK_CIKIS: '1' } });
    basarisiz(r, 'servise dokunulmadi');
    expect(r.olaylar, r.cikti).toEqual(['hazirlik-ci']);
    expect(r.var('node_modules/isaret-eski')).toBe(true);
    expect(r.dist()).toBe('eski');
    expect(r.damga()).toBe(ozet(ESKI_KILIT));
    expect(r.var('.deploy-state/deps-stage')).toBe(false);
  });

  it('2b: hazırlık klasörü kurulamıyor (kopyalama hatası): kurulum yok, servis durmaz', () => {
    const r = kos({ paketJsonYok: true });
    basarisiz(r, 'servise dokunulmadi');
    expect(r.olaylar, r.cikti).toEqual([]);
    expect(r.damga()).toBe(ozet(ESKI_KILIT));
    expect(r.var('.deploy-state/deps-stage')).toBe(false);
  });

  it('2c: kilit damgası silinemiyor: servis durmaz, eski paketler yerinde', () => {
    const r = kos({ ortam: { SAHTE_SILME: 'lock.hash' } });
    basarisiz(r, 'servise dokunulmadi');
    expect(r.olaylar, r.cikti).toEqual(['hazirlik-ci']);
    expect(r.iz.filter(s => s.startsWith('servis|')), r.cikti).toEqual([]);
    expect(r.var('node_modules/isaret-eski')).toBe(true);
    expect(r.dist()).toBe('eski');
    expect(r.damga()).toBe(ozet(ESKI_KILIT));
  });

  it('2d: hazırlık kurulumu düşer ve hazırlık klasörü silinemez: yine servise dokunulmaz', () => {
    const r = kos({ ortam: { SAHTE_HAZIRLIK_CIKIS: '1', SAHTE_SILME: 'deps-stage' } });
    basarisiz(r, 'servise dokunulmadi');
    expect(r.olaylar, r.cikti).toEqual(['hazirlik-ci']);
    expect(r.damga()).toBe(ozet(ESKI_KILIT));
  });

  it('3a: boş alan 1 GB: kurulum yok, servis durmaz', () => {
    const r = kos({ ortam: { SAHTE_BOS_ALAN: String(1024 ** 3) } });
    basarisiz(r, 'servise dokunulmadi');
    expect(r.olaylar, r.cikti).toEqual([]);
    expect(r.var('node_modules/isaret-eski')).toBe(true);
    expect(r.damga()).toBe(ozet(ESKI_KILIT));
  });

  it.each([['3b: boş alan değeri yok', 'bos'], ['3c: boş alan sorgusu hata fırlatır', 'hata']])('%s: ölçülemedi sayılır, yayın sürer', (_ad, deger) => {
    const r = kos({ ortam: { SAHTE_BOS_ALAN: deger } });
    expect(r.cikis, r.cikti).toBe(0);
    expect(r.olaylar, r.cikti).toContain('asil-ci');
    expect(r.dist()).toBe('yeni');
  });

  it('4a: servis durmuyor: paketlere dokunulmaz', () => {
    const r = kos({ ortam: { SAHTE_DURMA: 'asla' } });
    basarisiz(r, 'servis durmadi');
    expect(r.olaylar, r.cikti).not.toContain('asil-ci');
    expect(r.olaylar, r.cikti).not.toContain('derleme');
    expect(r.var('node_modules/isaret-eski')).toBe(true);
    expect(r.dist()).toBe('eski');
    const sorgu = r.iz.filter(s => s.startsWith('servis|sorgu|')).length;
    expect(sorgu).toBeGreaterThan(1);
    expect(sorgu).toBeLessThanOrEqual(31);
  });

  it('4b: servis üçüncü sorguda duruyor: kurulum durduktan SONRA başlar', () => {
    const r = kos({ ortam: { SAHTE_DURMA: '3' } });
    expect(r.cikis, r.cikti).toBe(0);
    const kurulum = r.iz.findIndex(s => s.startsWith('npm|ci|asil|'));
    expect(r.iz.slice(0, kurulum).filter(s => s.startsWith('servis|sorgu|')), r.cikti)
      .toEqual(['servis|sorgu|Running', 'servis|sorgu|Running', 'servis|sorgu|Stopped']);
  });

  it('5: asıl kurulum ilk denemede düşer, ikincide geçer: yayın başarılı', () => {
    const r = kos({ ortam: { SAHTE_CI1_CIKIS: '1' } });
    expect(r.cikis, r.cikti).toBe(0);
    expect(r.npmCi('asil').map(c => c.args), r.cikti).toEqual([ILK_KURULUM, IKINCI_KURULUM]);
    expect(r.var('node_modules/isaret-yeni')).toBe(true);
    expect(r.dist()).toBe('yeni');
    expect(r.damga()).toBe(ozet(YENI_KILIT));
  });

  it.each([['6: asıl kurulum iki kez düşer', false], ['13b: aynı arıza, bayat yedek varken', true]])('%s: ESKİ paketler geri gelir, servis başlar', (_ad, bayatYedek) => {
    const r = kos({ bayatYedek, ortam: { SAHTE_CI1_CIKIS: '1', SAHTE_CI2_CIKIS: '1' } });
    basarisiz(r, 'geri kondu');
    expect(r.npmCi('asil')).toHaveLength(2);
    expect(r.var('node_modules/isaret-eski'), r.cikti).toBe(true);
    expect(r.var('node_modules/isaret-yarim')).toBe(false);
    // Yarım ağaç silinmez, kenara alınır (ad değiştirme anlıktır); sonraki yayın başında silinir.
    expect(r.var('node_modules.failed/isaret-yarim'), r.cikti).toBe(true);
    expect(r.var('node_modules/isaret-bayat')).toBe(false);
    expect(r.olaylar).not.toContain('derleme');
    expect(r.dist()).toBe('eski');
    servisAyaktaDamgaYok(r);
  });

  it('7: paketler kenara alınamıyor (içinde açık dosya var): kuruluma GİRİLMEZ, paketler yerinde kalır, servis başlar', () => {
    const r = kos({ ortam: { SAHTE_AD: 'node_modules>node_modules.old:hep' } });
    basarisiz(r, 'kilitli');
    expect(r.iz.filter(s => s === 'ad|node_modules>node_modules.old|dustu'), r.cikti).toHaveLength(10);
    expect(r.npmCi('asil'), r.cikti).toHaveLength(0);
    expect(r.var('node_modules/isaret-eski'), r.cikti).toBe(true);
    expect(r.var('node_modules/isaret-yarim')).toBe(false);
    expect(r.olaylar).not.toContain('derleme');
    expect(r.dist()).toBe('eski');
    servisAyaktaDamgaYok(r);
  });

  it('6b: yarım ağaç kenara alınamıyor: silinir, eski paketler yine geri gelir', () => {
    const r = kos({ ortam: { SAHTE_CI1_CIKIS: '1', SAHTE_CI2_CIKIS: '1', SAHTE_AD: 'node_modules>node_modules.failed:hep' } });
    basarisiz(r, 'geri kondu');
    expect(r.var('node_modules/isaret-eski'), r.cikti).toBe(true);
    expect(r.var('node_modules.failed')).toBe(false);
    servisAyaktaDamgaYok(r);
  });

  it('6c: yarım ağaç ne kenara alınabiliyor ne silinebiliyor: «KONAMADI», servis yine başlatılır, sağlam yedek diskte durur', () => {
    const r = kos({ ortam: { SAHTE_CI1_CIKIS: '1', SAHTE_CI2_CIKIS: '1', SAHTE_AD: 'node_modules>node_modules.failed:hep', SAHTE_SILME: 'node_modules' } });
    basarisiz(r, 'KONAMADI');
    expect(r.var('node_modules.old/isaret-eski'), r.cikti).toBe(true);
    servisAyaktaDamgaYok(r);
  });

  it('6d: yedek geri adlandırılamıyor: «KONAMADI», servis yine başlatılır', () => {
    const r = kos({ ortam: { SAHTE_CI1_CIKIS: '1', SAHTE_CI2_CIKIS: '1', SAHTE_AD: 'node_modules.old>node_modules:hep' } });
    basarisiz(r, 'KONAMADI');
    expect(r.var('node_modules.old/isaret-eski'), r.cikti).toBe(true);
    servisAyaktaDamgaYok(r);
  });

  it('8b: derleme düşer ve servis başlatılamaz: ileti yine yazılır, çıkış 1', () => {
    const r = kos({ ortam: { SAHTE_DERLEME_CIKIS: '1', SAHTE_BASLAT_HATA: '1' } });
    expect(r.stdout, r.cikti).toContain('Service start failed');
    basarisiz(r, 'build failed');
    servisAyaktaDamgaYok(r);
  });

  it('9b: servis durmuşken beklenmeyen hata: servis yine başlatılır', () => {
    const r = kos({ ortam: { SAHTE_YOL_HATA: 'index.html' } });
    basarisiz(r, 'unexpected error');
    expect(r.var('node_modules/isaret-yeni'), r.cikti).toBe(true);
    expect(r.dist()).toBe('eski');
    servisAyaktaDamgaYok(r);
  });

  it('7b: bayat yedek silinemiyor: ad değiştirme denenmez, kurulum yedeksiz sürer ve yayın başarılı olur', () => {
    const r = kos({ bayatYedek: true, ortam: { SAHTE_SILME: 'node_modules.old' } });
    expect(r.cikis, r.cikti).toBe(0);
    expect(r.iz.filter(s => s.startsWith('ad|node_modules>')), r.cikti).toHaveLength(0);
    expect(r.olaylar, r.cikti).toEqual(YAVAS_SIRA);
    expect(r.var('node_modules/isaret-yeni'), r.cikti).toBe(true);
    expect(r.var('node_modules.old/isaret-bayat'), r.cikti).toBe(true);
    expect(r.damga(), r.cikti).toBe(ozet(YENI_KILIT));
  });

  it('7c: bayat yedek silinemiyor ve iki kurulum da düşüyor: ileti «KONAMADI» der, servis yine başlatılır', () => {
    const r = kos({ bayatYedek: true, ortam: { SAHTE_SILME: 'node_modules.old', SAHTE_CI1_CIKIS: '1', SAHTE_CI2_CIKIS: '1' } });
    basarisiz(r, 'KONAMADI');
    expect(r.npmCi('asil'), r.cikti).toHaveLength(2);
    expect(r.var('node_modules/isaret-yarim'), r.cikti).toBe(true);
    servisAyaktaDamgaYok(r);
  });

  it.each([
    ['8: derleme `index.html` yazar ama 1 ile çıkar', { SAHTE_DERLEME_CIKIS: '1' }],
    ['9: derleme 0 ile çıkar ama `index.html` yok', { SAHTE_DERLEME_DOSYASIZ: '1' }],
  ] as const)('%s: eski `dist` yerinde, servis başlar', (_ad, ortam) => {
    const r = kos({ ortam });
    basarisiz(r);
    expect(r.olaylar, r.cikti).toContain('derleme');
    expect(r.dist(), r.cikti).toBe('eski');
    servisAyaktaDamgaYok(r);
  });

  it.each([['10a: `dist` → `dist.old` hep düşer', 'dist>dist.old'], ['10b: `dist.new` → `dist` hep düşer', 'dist.new>dist']])('%s: eski `dist` yerinde, servis başlar', (_ad, cift) => {
    const r = kos({ ortam: { SAHTE_AD: `${cift}:hep` } });
    basarisiz(r);
    expect(r.iz.filter(s => s === `ad|${cift}|dustu`), r.cikti).toHaveLength(10);
    // Birinci adım düştüyse ikinci adım hiç denenmez.
    if (cift === 'dist>dist.old') expect(r.iz.filter(s => s.startsWith('ad|dist.new>dist|')), r.cikti).toHaveLength(0);
    expect(r.dist(), r.cikti).toBe('eski');
    servisAyaktaDamgaYok(r);
  });

  it.each([['11a: yavaş yolda', 'yavas'], ['11b: hızlı yolda', 'hizli']] as const)('%s ad değiştirme iki kez düşüp üçüncüde geçer: yayın başarılı', (_ad, yol) => {
    const r = kos({ yol, ortam: { SAHTE_AD: 'dist>dist.old:2' } });
    expect(r.cikis, r.cikti).toBe(0);
    expect(r.iz.filter(s => s.startsWith('ad|dist>dist.old|'))).toEqual(['ad|dist>dist.old|dustu', 'ad|dist>dist.old|dustu', 'ad|dist>dist.old|gecti']);
    expect(r.dist()).toBe('yeni');
  });

  it('12: sağlık 200 vermiyor: çıkış 1, damga yok', () => {
    const r = kos({ ortam: { SAHTE_SAGLIK: '503' } });
    expect(r.cikis, r.cikti).toBe(1);
    expect(r.iz.filter(s => s === 'saglik')).toHaveLength(40);
    expect(r.dist()).toBe('yeni');
    expect(r.damga(), r.cikti).toBeNull();
  });

  it('13a: bayat `node_modules.old` varken başarı: sonda kalmaz', () => {
    const r = kos({ bayatYedek: true });
    expect(r.cikis, r.cikti).toBe(0);
    expect(r.var('node_modules/isaret-yeni')).toBe(true);
    expect(r.var('node_modules.old'), r.cikti).toBe(false);
  });

  it('13c: önceki koşu kurulumun ortasında kalmış (yarım `node_modules` + sağlam `node_modules.old`), iki kurulum yine düşer: sağlam kopya SİLİNMEZ ve geri gelir', () => {
    const r = kos({ yarimAgac: true, bayatYedek: true, ortam: { SAHTE_CI1_CIKIS: '1', SAHTE_CI2_CIKIS: '1' } });
    basarisiz(r, 'geri kondu');
    expect(r.iz.filter(s => s.startsWith('ad|node_modules>node_modules.old|')), r.cikti).toHaveLength(0);
    expect(r.var('node_modules/isaret-bayat'), r.cikti).toBe(true);
    expect(r.var('node_modules/isaret-yarim')).toBe(false);
    servisAyaktaDamgaYok(r);
  });

  it('13d: aynı başlangıç, kurulum geçer: yayın başarılı, yedek sonda silinir', () => {
    const r = kos({ yarimAgac: true, bayatYedek: true });
    expect(r.cikis, r.cikti).toBe(0);
    expect(r.olaylar, r.cikti).toEqual(YAVAS_SIRA);
    expect(r.var('node_modules/isaret-yeni'), r.cikti).toBe(true);
    expect(r.var('node_modules.old'), r.cikti).toBe(false);
  });

  it.each([['yavaş', 'yavas'], ['hızlı', 'hizli']] as const)('13e: önceki başarısız koşunun kenara aldığı yarım ağaç %s yolda başta silinir', (_ad, yol) => {
    const r = kos({ yol, kenardakiYarim: true });
    expect(r.cikis, r.cikti).toBe(0);
    expect(r.var('node_modules.failed'), r.cikti).toBe(false);
  });

  it('14: hızlı yol başarı: derle, durdur, başlat; hazırlık kurulumu yok, damga aynı', () => {
    const r = kos({ yol: 'hizli' });
    expect(r.cikis, r.cikti).toBe(0);
    expect(r.olaylar, r.cikti).toEqual(['derleme', 'durdur', 'baslat']);
    expect(r.dist()).toBe('yeni');
    expect(r.var('dist.old')).toBe(false);
    expect(r.damga()).toBe(ozet(ESKI_KILIT));
  });

  it('15: hızlı yolda derleme 1 ile çıkar (`index.html` yazılmış): servis durmaz', () => {
    const r = kos({ yol: 'hizli', ortam: { SAHTE_DERLEME_CIKIS: '1' } });
    basarisiz(r);
    expect(r.olaylar, r.cikti).toEqual(['derleme']);
    expect(r.dist()).toBe('eski');
  });

  it('15b: hızlı yolda derleme 0 ile çıkar ama `index.html` yok: servis durmaz', () => {
    const r = kos({ yol: 'hizli', ortam: { SAHTE_DERLEME_DOSYASIZ: '1' } });
    basarisiz(r, 'servise dokunulmadi');
    expect(r.olaylar, r.cikti).toEqual(['derleme']);
    expect(r.dist()).toBe('eski');
  });

  it.each([['16a: `dist` → `dist.old` hep düşer', 'dist>dist.old'], ['16b: `dist.new` → `dist` hep düşer', 'dist.new>dist']])('%s (hızlı yol): servis ÖNCEKİ derlemeyle başlar', (_ad, cift) => {
    const r = kos({ yol: 'hizli', ortam: { SAHTE_AD: `${cift}:hep` } });
    basarisiz(r, 'PREVIOUS build');
    expect(r.olaylar, r.cikti).toEqual(['derleme', 'durdur', 'baslat']);
    expect(r.dist(), r.cikti).toBe('eski');
  });

  it('16c: hızlı yolda takas düşer ve servis başlatılamaz: ileti yine yazılır, çıkış 1', () => {
    const r = kos({ yol: 'hizli', ortam: { SAHTE_AD: 'dist>dist.old:hep', SAHTE_BASLAT_HATA: '1' } });
    expect(r.stdout, r.cikti).toContain('Service start failed');
    basarisiz(r, 'dist swap failed');
    expect(r.olaylar, r.cikti).toEqual(['derleme', 'durdur', 'baslat']);
  });

  it('16d: hızlı yolda takas da geri alma da düşer: ileti `dist` klasörünün olmadığını ve önceki derlemenin yerini söyler', () => {
    const r = kos({ yol: 'hizli', ortam: { SAHTE_AD: 'dist.new>dist:hep;dist.old>dist:hep' } });
    basarisiz(r, 'dist is MISSING');
    expect(r.var('dist'), r.cikti).toBe(false);
    expect(r.var('dist.old/index.html'), r.cikti).toBe(true);
    expect(r.olaylar, r.cikti).toEqual(['derleme', 'durdur', 'baslat']);
  });

  it('17: `git reset` başarısız: hiçbir sonraki adım koşmaz', () => {
    const r = kos({ ortam: { SAHTE_RESET_CIKIS: '1' } });
    basarisiz(r, 'git reset basarisiz');
    expect(r.olaylar, r.cikti).toEqual([]);
    expect(r.var('node_modules/isaret-eski')).toBe(true);
    expect(r.damga()).toBe(ozet(ESKI_KILIT));
  });
});

// ── 3 (devam). Deneme koşusu: yedek görevi, kip koşulları, sağlık gövdesi ────────────────────────────────────────────────────
const DENEME_HIZMETI = 'cetpa-staging';
/** Uydurma ortam dosyası; `GIZLI` satırı çıktıda hiç görünmemeli. */
const GIZLI = 'uydurma-gizli-deger-123';
const ortamMetni = (...kipSatirlari: string[]) => [`GIZLI=${GIZLI}`, ...kipSatirlari, 'PORT=1', ''].join('\n');
const DENEME: Secenek = {
  hizmet: DENEME_HIZMETI,
  ortamDosyasi: ortamMetni('CETPA_KIP=deneme'),
  kipModulu: true,
  yedekBetigi: true,
  ortam: { SAHTE_GOVDE: '{"status":"ok","kip":"deneme"}' },
};
const gorevIzi = (r: Sonuc) => r.iz.filter(s => s.startsWith('gorev|'));
const donduruldu = (hizmet: string) => [
  `nssm|set ${hizmet} AppRotateFiles 1`,
  `nssm|set ${hizmet} AppRotateOnline 1`,
  `nssm|set ${hizmet} AppRotateBytes 52428800`,
];
const nssmIzi = (r: Sonuc) => r.iz.filter(s => s.startsWith('nssm|'));
const servisIzi = (r: Sonuc) => r.iz.filter(s => s.startsWith('servis|durdur|') || s.startsWith('servis|baslat|')).map(s => s.split('|').slice(1, 3).join(' '));

describe.skipIf(!PWSH)('deploy.ps1 benzetimi: yedek görevi ve günlük döndürme', () => {
  afterEach(temizle);

  it('18: canlı adla yedek görevi kaydedilir, günlük döndürme uygulanır', () => {
    const r = kos({ yol: 'hizli', yedekBetigi: true });
    expect(r.cikis, r.cikti).toBe(0);
    expect(gorevIzi(r).filter(s => s.startsWith('gorev|Register-ScheduledTask|')), r.cikti).toEqual([expect.stringContaining('CetpaDbBackupOffsite')]);
    expect(nssmIzi(r), r.cikti).toEqual(donduruldu('cetpa'));
  });

  it.each<[string, Secenek]>([
    ['18b: yedek betiği yok', { yol: 'hizli' }],
    ['18c: görev kaydı hata fırlatır', { yol: 'hizli', yedekBetigi: true, ortam: { SAHTE_GOREV_HATA: '1' } }],
  ])('%s (canlı): günlük döndürme yine uygulanır, yayın sürer', (_ad, secenek) => {
    const r = kos(secenek);
    expect(r.cikis, r.cikti).toBe(0);
    expect(nssmIzi(r), r.cikti).toEqual(donduruldu('cetpa'));
  });

  it.each([DENEME_HIZMETI, 'cetpa-prova'])('19: canlı olmayan adla (%s) görev komutlarının hiçbiri çağrılmaz; günlük döndürme yine uygulanır', hizmet => {
    const r = kos({ ...DENEME, hizmet, yol: 'hizli' });
    expect(r.cikis, r.cikti).toBe(0);
    expect(gorevIzi(r), r.cikti).toEqual([]);
    expect(nssmIzi(r), r.cikti).toEqual(donduruldu(hizmet));
  });
});

describe.skipIf(!PWSH)('deploy.ps1 benzetimi: deneme koşusunda kip koşulları', () => {
  afterEach(temizle);

  /** Kip koşulu düştü: yalnız deneme hizmeti durdurulur; derleme, kurulum ve başlatma yok; ortam dosyası basılmaz. */
  function durdurupDustu(r: Sonuc, ileti: string): void {
    basarisiz(r, ileti);
    expect(r.olaylar, r.cikti).toEqual(['durdur']);
    expect(servisIzi(r), r.cikti).toEqual([`durdur ${DENEME_HIZMETI}`]);
    expect(r.iz, r.cikti).toContain('servis|sorgu|Stopped');
    expect(r.cikti.split('--- iz')[0]).not.toContain(GIZLI);
    expect(r.cikti.split('--- iz')[0]).not.toContain('deneme-degil');
    expect(r.dist()).toBe('eski');
    expect(r.damga()).toBe(ozet(ESKI_KILIT));
  }

  it('20: ortam dosyası yok', () => {
    durdurupDustu(kos({ ...DENEME, ortamDosyasi: undefined }), 'CETPA_KIP');
  });

  it.each([
    ['20a: kip satırı yok', ortamMetni()],
    ['20b: yalnız yorum satırı', ortamMetni('# CETPA_KIP=deneme')],
    ['20c: değer büyük harfli', ortamMetni('CETPA_KIP=DENEME')],
    ['20d: anahtar küçük harfli', ortamMetni('cetpa_kip=deneme')],
    ['20e: iki satır', ortamMetni('CETPA_KIP=deneme', 'CETPA_KIP=deneme')],
    ['20f: ikinci satır başka harflerle', ortamMetni('CETPA_KIP=deneme', 'cetpa_kip=canli')],
    ['20g: ikinci satır girintili ve `export` önekli', ortamMetni('CETPA_KIP=deneme', '  export CETPA_KIP=canli')],
    ['20h: değerin devamı var', ortamMetni('CETPA_KIP=deneme-degil')],
  ])('%s: çıkış 1, deneme hizmeti durdurulur', (_ad, metin) => {
    durdurupDustu(kos({ ...DENEME, ortamDosyasi: metin }), 'CETPA_KIP');
  });

  it('21: kip satırı var, kip modülü yok (dal kipi tanımıyor)', () => {
    durdurupDustu(kos({ ...DENEME, kipModulu: false }), 'calismaKipi.ts');
  });

  it('22: kip koşulu düşer ve hizmet durmaz: ileti bunu söyler, derleme yine koşmaz', () => {
    const r = kos({ ...DENEME, kipModulu: false, ortam: { SAHTE_DURMA: 'asla' } });
    basarisiz(r, 'DURDURULAMADI');
    expect(r.olaylar, r.cikti).toEqual(['durdur']);
  });

  it.each([['23: hızlı yol', 'hizli', ['derleme', 'durdur', 'baslat']], ['23b: yavaş yol', 'yavas', YAVAS_SIRA]] as const)('%s: iki koşul da sağlanır ve gövde `deneme` der: başarı', (_ad, yol, sira) => {
    const r = kos({ ...DENEME, yol });
    expect(r.cikis, r.cikti).toBe(0);
    expect(r.olaylar, r.cikti).toEqual(sira);
    expect(servisIzi(r).at(-1), r.cikti).toBe(`baslat ${DENEME_HIZMETI}`);
    expect(r.dist()).toBe('yeni');
    expect(r.damga()).toBe(ozet(yol === 'hizli' ? ESKI_KILIT : YENI_KILIT));
  });

  it.each([
    ['24a: gövdede `kip` yok', '{"status":"ok"}'],
    ['24b: gövde `canli` diyor', '{"status":"ok","kip":"canli"}'],
    ['24c: değer büyük harfli', '{"kip":"DENEME"}'],
    ['24d: gövde JSON değil', '<html>deneme</html>'],
    ['24e: gövde boş', ''],
  ])('%s: hizmet durdurulur, çıkış 1, damga yazılmaz', (_ad, govde) => {
    const r = kos({ ...DENEME, ortam: { SAHTE_GOVDE: govde } });
    basarisiz(r, 'kip');
    expect(r.olaylar, r.cikti).toEqual([...YAVAS_SIRA, 'durdur']);
    expect(servisIzi(r).at(-1), r.cikti).toBe(`durdur ${DENEME_HIZMETI}`);
    expect(r.damga(), r.cikti).toBeNull();
  });

  it('25: deneme sağlığı hiç 200 vermez: hizmet durdurulur, çıkış 1', () => {
    const r = kos({ ...DENEME, ortam: { SAHTE_SAGLIK: '503' } });
    basarisiz(r, 'health');
    expect(r.iz.filter(s => s === 'saglik')).toHaveLength(40);
    expect(r.olaylar, r.cikti).toEqual([...YAVAS_SIRA, 'durdur']);
    expect(servisIzi(r).at(-1), r.cikti).toBe(`durdur ${DENEME_HIZMETI}`);
    expect(r.damga(), r.cikti).toBeNull();
  });

  it('26: canlı koşu kip aramaz ve sağlık düşünce hizmeti durdurmaz', () => {
    const saglam = kos({ ortam: { SAHTE_GOVDE: '{"status":"ok"}' } });
    expect(saglam.cikis, saglam.cikti).toBe(0);
    expect(saglam.olaylar, saglam.cikti).toEqual(YAVAS_SIRA);
    const dusuk = kos({ ortam: { SAHTE_SAGLIK: '503' } });
    expect(dusuk.cikis, dusuk.cikti).toBe(1);
    expect(dusuk.olaylar, dusuk.cikti).toEqual(YAVAS_SIRA);
  });
});
