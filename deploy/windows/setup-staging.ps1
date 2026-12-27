#requires -RunAsAdministrator
# Cetpa - STAGING environment on the same Windows Server.
#
# WHY (P3.1): today every fix goes straight to production. `git push origin main`
# deploys live, there is no place to try anything first, and the only proof a
# change works is that customers do not complain. On 2026-08-18 alone several
# features turned out to have NEVER worked since the day they were written -
# nobody could have caught that without a place to click around safely.
#
# WHAT THIS CREATES
#   - a SECOND service (cetpa-staging) on a different port
#   - a SEPARATE database (cetpa_staging) so staging can never touch live data
#   - a SEPARATE checkout directory, tracking whatever branch you point it at
#   - a .env built from scratch on EVERY run, with the closed mode switched on
#     (CETPA_KIP=deneme): the copy must not send anything to the outside world
#
# WHAT IT DOES NOT DO ON PURPOSE
#   - no public DNS / no HTTPS binding: staging is reachable only from the
#     server itself or over an SSH tunnel. A publicly reachable staging copy
#     of an ERP is an invitation - it holds real-looking data and gets far
#     less attention than production.
#
# ASCII-only on purpose: Windows PowerShell 5.1 reads BOM-less .ps1 as
# Windows-1252, non-ASCII breaks parsing.

param(
  [string]$StagingDir  = 'C:\cetpa-staging',
  [int]   $StagingPort = 5174,
  [string]$Branch      = 'main',
  [string]$RepoUrl     = 'https://github.com/orcncetin-sys/cetpa.git',
  [string]$DbName      = 'cetpa_staging',
  # The production checkout: its .env is the source of the few values that are copied.
  [string]$CanliDir    = 'C:\cetpa'
)

$ErrorActionPreference = 'Stop'
function Info($m) { Write-Host "[staging] $m" -ForegroundColor Cyan }
function Ok($m)   { Write-Host "[staging] $m" -ForegroundColor Green }

# Prints one line and ends the script with exit code 1.
function Fail($m) { Write-Host "[staging] FAILED: $m" -ForegroundColor Red; exit 1 }

# Returns ONLY $true / $false.
function Stop-StagingService {
  Stop-Service cetpa-staging -Force -ErrorAction SilentlyContinue
  foreach ($n in 1..30) {
    Start-Sleep 1
    if ((Get-Service cetpa-staging -ErrorAction SilentlyContinue).Status -eq 'Stopped') { return $true }
  }
  return $false
}

# An empty path would resolve to wherever the shell happens to stand.
if (-not $StagingDir.Trim() -or -not $CanliDir.Trim()) { Fail 'StagingDir and CanliDir must not be empty - nothing was changed' }

# A relative path means one folder to .NET (process folder) and another to the cmdlets
# (PowerShell location). Resolve both the PowerShell way, once, before anything reads them.
$StagingDir = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($StagingDir)
$CanliDir = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($CanliDir)

# The staging .env is deleted below, so the staging folder must never be the production one.
$separators = [char[]]@('\', '/')
if ([System.IO.Path]::GetFullPath($StagingDir).TrimEnd($separators) -eq [System.IO.Path]::GetFullPath($CanliDir).TrimEnd($separators)) {
  Fail 'StagingDir and CanliDir are the same folder - nothing was changed'
}

# 0) A running staging service holds files that npm ci has to replace, and it keeps
#    running with whatever it was started with. Stop it before anything changes.
if (Get-Service 'cetpa-staging' -ErrorAction SilentlyContinue) {
  Info 'Stopping service cetpa-staging'
  if (-not (Stop-StagingService)) { Fail 'service cetpa-staging did not reach Stopped - nothing was changed' }
}
# The old .env goes BEFORE git and npm: a run that dies halfway must not leave it on disk.
$stagingEnv = Join-Path $StagingDir '.env'
if (Test-Path $stagingEnv) { Remove-Item -LiteralPath $stagingEnv -Force }

# 1) Checkout
if (-not (Test-Path $StagingDir)) {
  Info "Cloning $RepoUrl -> $StagingDir"
  git clone $RepoUrl $StagingDir
  if ($LASTEXITCODE -ne 0) { Fail "git clone failed (exit $LASTEXITCODE)" }
}
Push-Location $StagingDir
try {
  git fetch origin
  if ($LASTEXITCODE -ne 0) { Fail "git fetch failed (exit $LASTEXITCODE)" }
  git checkout $Branch
  if ($LASTEXITCODE -ne 0) { Fail "git checkout failed (exit $LASTEXITCODE)" }
  git reset --hard "origin/$Branch"
  if ($LASTEXITCODE -ne 0) { Fail "git reset failed (exit $LASTEXITCODE)" }
  # A branch without this file does not know the closed mode. Stop here, before a
  # .env exists and before the service can be started on that code.
  if (-not (Test-Path (Join-Path $StagingDir 'src\server\calismaKipi.ts'))) {
    Fail "branch $Branch has no src\server\calismaKipi.ts - the service was not started"
  }
  Info "Installing dependencies (this takes a few minutes)"
  npm ci --legacy-peer-deps
  if ($LASTEXITCODE -ne 0) { Fail "npm ci failed (exit $LASTEXITCODE)" }
  npm run build
  if ($LASTEXITCODE -ne 0) { Fail "npm run build failed (exit $LASTEXITCODE)" }
} finally {
  Pop-Location
}

# 2) Separate database - staging must NEVER share the live database.
#    A wrong DATABASE_URL here would let a test delete real customer data.
#
# CREDENTIALS COME FROM PRODUCTION'S OWN .env (2026-08-24).
# This block used to do `$env:PGPASSWORD = $env:POSTGRES_PASSWORD` and then
# `psql -U postgres`. POSTGRES_PASSWORD is not set in a normal admin shell, so
# PGPASSWORD ended up EMPTY, psql fell back to an interactive prompt and the
# whole setup died with "password authentication failed for user postgres".
# Worse, step 3 then wrote a staging DATABASE_URL with no password at all, so
# even a manually created database would not have connected at runtime.
# Production already holds a working DATABASE_URL - parse it and reuse the same
# user/host/port, changing ONLY the database name. No new secret, no prompt.
$prodEnvPath = Join-Path $CanliDir '.env'
if (-not (Test-Path $prodEnvPath)) { throw "Production .env not found at $prodEnvPath - cannot derive DB credentials." }
# UTF-8 OKU (bkz. yazma tarafindaki gerekce).
$prodLines = [System.IO.File]::ReadAllLines($prodEnvPath, (New-Object System.Text.UTF8Encoding($false)))
$prodDbLine = ($prodLines | Where-Object { $_ -match '^DATABASE_URL=' } | Select-Object -First 1)
if (-not $prodDbLine) { throw "DATABASE_URL missing from $prodEnvPath - cannot derive DB credentials." }
$prodDbUrl = $prodDbLine -replace '^DATABASE_URL=', ''
$prodDbUrl = $prodDbUrl.Trim().Trim('"').Trim("'")

# postgresql://user:pass@host:port/dbname  (pass/port optional)
$m = [regex]::Match($prodDbUrl, '^postgres(?:ql)?://([^:/@]+)(?::([^@]*))?@([^:/]+)(?::(\d+))?/(.+?)(?:\?.*)?$')
if (-not $m.Success) { throw "Could not parse DATABASE_URL from production .env (expected postgresql://user:pass@host/db)." }
$pgUser = $m.Groups[1].Value
$pgPass = $m.Groups[2].Value
$pgHost = $m.Groups[3].Value
$pgPort = if ($m.Groups[4].Success) { $m.Groups[4].Value } else { '5432' }
Info "Using DB credentials from production .env (user '$pgUser' on ${pgHost}:$pgPort)"

$env:PGPASSWORD = $pgPass
Info "Creating database '$DbName' if missing"
$exists = & psql -U $pgUser -h $pgHost -p $pgPort -d postgres -tAc "SELECT 1 FROM pg_database WHERE datname='$DbName'" 2>$null
if ($exists -ne '1') {
  & createdb -U $pgUser -h $pgHost -p $pgPort $DbName
  if ($LASTEXITCODE -ne 0) {
    # En sik sebep: uygulama kullanicisinin CREATEDB yetkisi yok (dogru ve
    # istenen bir varsayilan - uygulama kullanicisi veritabani yaratabilmemeli).
    # Bu TEK SEFERLIK bir yetki adimi; super kullanici gerektirir.
    Write-Host ''
    Write-Host "createdb basarisiz: '$pgUser' kullanicisinin CREATEDB yetkisi yok." -ForegroundColor Yellow
    Write-Host 'Bu TEK SEFERLIK bir adim. postgres super kullanici parolasi biliniyorsa:' -ForegroundColor Yellow
    Write-Host ''
    Write-Host "  psql -U postgres -h $pgHost -p $pgPort -c `"ALTER ROLE $pgUser CREATEDB;`"" -ForegroundColor Cyan
    Write-Host ''
    Write-Host 'Parola bilinmiyorsa once pgpass dosyasina bak:' -ForegroundColor Yellow
    Write-Host '  Get-Content "$env:APPDATA\postgresql\pgpass.conf"' -ForegroundColor Cyan
    Write-Host ''
    Write-Host 'Yetki verildikten sonra bu scripti TEKRAR CALISTIR - kaldigi yerden devam eder.' -ForegroundColor Yellow
    Write-Host ''
    throw "createdb failed for '$DbName' (exit $LASTEXITCODE) - yukaridaki tek seferlik yetki adimini uygula."
  }
  Ok "Database '$DbName' created (EMPTY)"
} else {
  Ok "Database '$DbName' already exists"
}

# Staging connection string: same credentials, DIFFERENT database.
$stagingDbUrl = if ($pgPass) {
  "postgresql://${pgUser}:${pgPass}@${pgHost}:${pgPort}/$DbName"
} else {
  "postgresql://${pgUser}@${pgHost}:${pgPort}/$DbName"
}

# 3) .env - built from an ALLOW LIST on every run. Only the identity provider
#    values (and the administrator list) come from production; Mikro, payment,
#    mail and every other key stays out. Staging gets its own secrets.

# Returns the lines of the listed keys, as written. A value that opens a quote
# without closing it on the same line runs to the first later line that has the
# same quote, provided nothing but blanks or a comment follows that quote (the
# rule dotenv applies); those lines are skipped as a block even when the key is
# not listed, so nothing inside another value is taken for a key. Otherwise the
# value is that one line: a listed key stops the script, any other is skipped.
# No value is ever printed.
function Select-EnvLines($lines, $keys) {
  $picked = @()
  $i = 0
  while ($i -lt $lines.Count) {
    $end = $i
    $entry = [regex]::Match($lines[$i], '^\s*(?:export\s+)?([\w.-]+)\s*=\s*(.*)$')
    if ($entry.Success) {
      $key = $entry.Groups[1].Value
      $value = $entry.Groups[2].Value
      $wanted = $keys -ccontains $key
      if ($value -match '^["''`]') {
        $closing = '(?<!\\)' + $value.Substring(0, 1)
        if ($value.Substring(1) -notmatch $closing) {
          $j = $i + 1
          while ($j -lt $lines.Count -and $lines[$j] -notmatch $closing) { $j++ }
          if ($j -lt $lines.Count -and ($lines[$j] -split $closing, 2)[1] -match '^\s*(#.*)?$') { $end = $j }
          elseif ($wanted) { Fail "unterminated quoted value for $key in the production .env" }
        }
      }
      if ($wanted) { $picked += $lines[$i..$end] }
    }
    $i = $end + 1
  }
  return $picked
}

# 32 random bytes, written as hex. Works on Windows PowerShell 5.1.
function New-Secret {
  $bytes = New-Object byte[] 32
  $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
  try { $rng.GetBytes($bytes) } finally { $rng.Dispose() }
  return -join ($bytes | ForEach-Object { $_.ToString('x2') })
}

Info 'Writing staging .env'
$copiedKeys = @('FIREBASE_CLIENT_EMAIL', 'FIREBASE_PRIVATE_KEY', 'GOOGLE_APPLICATION_CREDENTIALS', 'SUPER_ADMIN_EMAILS')
$lines = @(Select-EnvLines $prodLines $copiedKeys)
if (-not ($lines -cmatch '^\s*(export\s+)?(FIREBASE_CLIENT_EMAIL|FIREBASE_PRIVATE_KEY|GOOGLE_APPLICATION_CREDENTIALS)\s*=')) {
  Write-Host '[staging] WARNING: the production .env has no identity provider key - sign-in will not work on staging.' -ForegroundColor Yellow
}
# Parolayi TASIYAN baglanti dizesi - onceki surum parolasiz yaziyordu ve
# staging servisi veritabanina hic baglanamazdi.
$lines += "DATABASE_URL=$stagingDbUrl"
$lines += "PORT=$StagingPort"
$lines += "APP_URL=http://localhost:$StagingPort"
$lines += 'CETPA_KIP=deneme'
# Magaza talebi bildirimi hazirlikta KAPALI: deneme talepleri gercek iletisim@ kutusuna gitmesin
# (varsayilan yerel kip ayni makinedeki posta sunucusunu kullanir).
$lines += 'MAGAZA_BILDIRIM=kapali'
$lines += "SESSION_TOKEN_SECRET=$(New-Secret)"
$lines += "MFA_COOKIE_SECRET=$(New-Secret)"
$lines += "OPS_SUMMARY_TOKEN=$(New-Secret)"
# .env UTF-8 (BOM'suz) YAZILIR - ASCII DEGIL (2026-08-24 hatasi).
# `Set-Content -Encoding ASCII` ASCII disi her karakteri '?' yapar. .env icinde
# Turkce metin bulunan degerler (sirket adi, e-posta sablonu, adres) sessizce
# BOZULUR - dosya "calisir" gorunur ama degerler kalicidir sekilde kaybolur.
# PowerShell 5.1'in `-Encoding UTF8`'i BOM YAZAR; BOM ilk satirin anahtarina
# yapisip `KEY` yerine `\ufeffKEY` yapar ve o degisken okunamaz. Bu yuzden
# .NET ile BOM'suz UTF-8 yaziyoruz.
[System.IO.File]::WriteAllLines($stagingEnv, [string[]]$lines, (New-Object System.Text.UTF8Encoding($false)))
Ok "Wrote $stagingEnv (DATABASE_URL -> $DbName, closed mode)"

# 4) Service
$node = (Get-Command node.exe).Source
if (-not (Get-Service 'cetpa-staging' -ErrorAction SilentlyContinue)) {
  Info 'Registering NSSM service cetpa-staging'
  nssm install cetpa-staging $node
  nssm set cetpa-staging AppParameters "--import tsx `"$StagingDir\server.ts`""
  nssm set cetpa-staging AppDirectory $StagingDir
  New-Item -ItemType Directory -Force -Path (Join-Path $StagingDir 'logs') | Out-Null
  nssm set cetpa-staging AppStdout "$StagingDir\logs\service-out.log"
  nssm set cetpa-staging AppStderr "$StagingDir\logs\service-err.log"
  nssm set cetpa-staging AppRotateFiles 1
  nssm set cetpa-staging AppRotateOnline 1
  nssm set cetpa-staging AppRotateBytes 52428800
  nssm set cetpa-staging Start SERVICE_DEMAND_START   # manual: staging need not run 24/7
  Ok 'Service cetpa-staging registered (manual start)'
}
# Written on EVERY run and always as the FULL list: nssm set replaces the list.
nssm set cetpa-staging AppEnvironmentExtra "NODE_ENV=production" "PORT=$StagingPort" "CETPA_KIP=deneme"

Start-Service cetpa-staging

# SOGUK BASLANGIC TEK DENEMEYLE OLCULMEZ (2026-08-25).
# Onceki surum 8 sn bekleyip TEK istek atiyordu ve 'FAILED' yaziyordu; oysa
# uygulama acilisinda veritabani tablolarini kuruyor, Mikro ayna semasini
# hazirliyor ve ilk derlemeyi yukluyor - bu uretimde de saniyeler suruyor.
# 'Hazir degil' ile 'bozuk' ayni gorunmemeli: 12 x 5 sn yeniden dene, sonra
# HATA SEBEBINI dogrudan log'dan goster (kullanici ayrica aramasin).
$saglikli = $false
for ($i = 1; $i -le 12; $i++) {
  try {
    $r = Invoke-WebRequest "http://localhost:$StagingPort/api/health" -UseBasicParsing -TimeoutSec 10
    if ($r.StatusCode -eq 200) { $saglikli = $true; break }
  } catch { }
  Start-Sleep -Seconds 5
}
# The running process must report the closed mode. A body that is empty or not JSON counts as "no".
$problem = ''
if (-not $saglikli) {
  $problem = 'health check did not return 200 (12 attempts)'
} else {
  $kip = $null
  try { $kip = ($r.Content | ConvertFrom-Json).kip } catch { $kip = $null }
  if ($kip -cne 'deneme') { $problem = 'health answer does not report kip=deneme' }
}
if ($problem) {
  Write-Host "[staging] health check FAILED" -ForegroundColor Red
  $svc = (Get-Service cetpa-staging -ErrorAction SilentlyContinue).Status
  Write-Host "  servis durumu: $svc" -ForegroundColor Yellow
  $errLog = Join-Path $StagingDir 'logs\service-err.log'
  if (Test-Path $errLog) {
    Write-Host "  --- $errLog (son 25 satir) ---" -ForegroundColor Yellow
    Get-Content $errLog -Tail 25 | ForEach-Object { Write-Host "  $_" -ForegroundColor DarkGray }
  } else {
    Write-Host "  $errLog HENUZ YOK - servis hic baslamamis olabilir." -ForegroundColor Yellow
  }
  $state = 'service stopped'
  if (-not (Stop-StagingService)) { $state = 'service COULD NOT BE STOPPED' }
  Fail "$problem; $state"
}
Ok "Staging is UP: http://localhost:$StagingPort"

Write-Host ''
Write-Host 'Next steps:' -ForegroundColor Yellow
Write-Host "  Reach it from your Mac:  ssh -L $StagingPort`:localhost:$StagingPort <user>@<server>"
Write-Host "  then open               http://localhost:$StagingPort"
Write-Host "  Deploy a branch here:   powershell -ExecutionPolicy Bypass -File $CanliDir\deploy\windows\deploy.ps1 -AppDir $StagingDir -AppPort $StagingPort -ServiceName cetpa-staging -SkipIis -Branch <branch>"
