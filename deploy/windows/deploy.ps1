# Cetpa - release deploy script (CI/CD or manual). ASCII-only (PS 5.1 Windows-1252 safe).
# ci-windows.yml calls this over SSH:  powershell -File C:\cetpa\deploy\windows\deploy.ps1
# git reset to origin/main -> npm ci -> build -> restart service -> local health check.

param(
    [string]$AppDir  = 'C:\cetpa',
    [int]   $AppPort = 5173,
    [string]$Branch  = 'main',
    # Servis adi ve IIS adimlari PARAMETRIK (2026-08-24): ayni script hem
    # production hem STAGING icin kullanilsin diye. Staging'de:
    #   -AppDir C:\cetpa-staging -AppPort 5174 -ServiceName cetpa-staging -SkipIis
    # Once servis adi 9 yerde sabit kodluydu ve staging'e deploy edilemiyordu;
    # staging kurulum scripti (setup-staging.ps1) yazilmisti ama CI'a hic
    # baglanamamisti - her degisiklik dogrudan canliya gidiyordu.
    [string]$ServiceName = 'cetpa',
    # IIS ters-proxy self-heal'i YALNIZ production icin anlamli: staging'in
    # public DNS'i / HTTPS binding'i bilerek yok (bkz. setup-staging.ps1).
    [switch]$SkipIis
)
# Log dizini AppDir'den turetilir - boylece staging kendi loguna bakar.
$LogDir = Join-Path $AppDir 'logs'
$ErrorActionPreference = 'Stop'
# CI/CD runs this over SSH (no console buffer) -> suppress progress bars.
$ProgressPreference = 'SilentlyContinue'
$env:CHOCOLATEY_NO_PROGRESS = 'true'
function Info($m){ Write-Host "==> $m" -ForegroundColor Cyan }

Set-Location $AppDir

Info "git fetch + reset --hard origin/$Branch"
# The CI workflow fetches the commit with a short-lived token before it calls this script.
# The fetch below needs no credentials while the repository can be read without them. When it
# cannot, it has to fail right away: nobody can answer a credential prompt in this session.
$env:GIT_TERMINAL_PROMPT = '0'
$env:GCM_INTERACTIVE = 'never'
$env:GIT_ASKPASS = ''
$env:SSH_ASKPASS = ''
git -c credential.helper= -c core.askPass= fetch origin $Branch --quiet
if ($LASTEXITCODE -ne 0) {
    Write-Host "    git fetch FAILED (exit $LASTEXITCODE). Continuing with the origin/$Branch that is already on disk; it is OLD unless the CI workflow fetched it just now." -ForegroundColor Yellow
}
git reset --hard "origin/$Branch"
if ($LASTEXITCODE -ne 0) {
    Write-Host 'Deploy failed: git reset basarisiz; disk kodu yarim olabilir'
    Write-Error 'git reset failed - the service was not touched.'
    exit 1
}

# ---- Staging only: the checked out code must run in the closed mode ---------
# A staging copy must not send anything to the outside world. The disk now holds the branch that was pushed, so both
# the .env switch and the code that reads it are checked here, before anything is built or restarted. When either one
# is missing the staging service is STOPPED: a crash or a manual start would otherwise run code that ignores the switch.
$isStaging = ($ServiceName -ne 'cetpa')

# Returns ONLY $true / $false.
function Stop-StagingService {
    Stop-Service $ServiceName -Force -ErrorAction SilentlyContinue
    foreach ($n in 1..30) {
        Start-Sleep 1
        if ((Get-Service $ServiceName -ErrorAction SilentlyContinue).Status -eq 'Stopped') { return $true }
    }
    return $false
}

# Writes the single ASCII failure line, stops the staging service and ends the script.
function Stop-StagingDeploy($reason) {
    $state = 'staging servisi durduruldu'
    if (-not (Stop-StagingService)) { $state = 'staging servisi DURDURULAMADI' }
    $text = "Deploy failed: $reason; $state"
    Write-Host $text
    Write-Error $text
    exit 1
}

if ($isStaging) {
    # Exactly one line may set the switch, spelled exactly. The pattern and the comparison are case sensitive on
    # purpose: a case insensitive match depends on the culture of the machine. The file content is never printed.
    $envFile = Join-Path $AppDir '.env'
    $switchOk = $false
    try {
        if (Test-Path $envFile) {
            $found = @(Select-String -LiteralPath $envFile -CaseSensitive -Pattern '^\s*(export\s+)?[Cc][Ee][Tt][Pp][Aa]_[Kk][Ii][Pp]\s*=')
            $switchOk = ($found.Count -eq 1) -and ($found[0].Line -ceq 'CETPA_KIP=deneme')
        }
    } catch {
        $switchOk = $false
    }
    if (-not $switchOk) { Stop-StagingDeploy '.env icinde tek satir CETPA_KIP=deneme yok' }
    if (-not (Test-Path (Join-Path $AppDir 'src\server\calismaKipi.ts'))) { Stop-StagingDeploy 'dalda src\server\calismaKipi.ts yok' }
}

# Rename with retries: a just-stopped process or a virus scanner can hold a handle for a few seconds.
# Returns ONLY $true / $false - nothing else may reach the pipeline, or the caller reads a failure as true.
function Rename-WithRetry($path, $newName) {
    foreach ($n in 1..10) {
        try {
            Rename-Item -LiteralPath $path -NewName $newName -Force | Out-Null
            return $true
        } catch {
            Write-Host "    rename to $newName failed (attempt $n/10): $($_.Exception.Message)" -ForegroundColor Yellow
        }
        if ($n -lt 10) { Start-Sleep 3 }
    }
    return $false
}

# dist -> dist.old, then dist.new -> dist. Does not touch the service and does not end the script.
# If the old dist cannot be moved (open handle), dist.new cannot take its place either and the service would
# silently come back on the PREVIOUS build while the health check still passes - a green deploy serving old
# code. So the caller must fail loudly on $false, after putting the service back up.
# Returns ONLY $true / $false.
function Switch-Dist($current, $fresh, $previous) {
    $moved = $false
    if (Test-Path $current) {
        if (-not (Rename-WithRetry $current (Split-Path -Leaf $previous))) { return $false }
        $moved = $true
    }
    if (Rename-WithRetry $fresh (Split-Path -Leaf $current)) { return $true }
    if ($moved) {
        if (-not (Rename-WithRetry $previous (Split-Path -Leaf $current))) {
            Write-Host '    Could not put the previous build back as dist.' -ForegroundColor Yellow
        }
    }
    return $false
}

Info 'Cleaning up ROTATED logs (active files are left alone on purpose)...'
# NEVER DELETE THE ACTIVE LOG WHILE THE SERVICE RUNS.
#
# This block used to delete EVERY file in C:\cetpa\logs - and it runs here, ~50
# lines BEFORE 'Stop-Service cetpa'. NSSM opens service-err.log / service-out.log
# with FILE_SHARE_DELETE (it must, for online rotation), so Remove-Item SUCCEEDS:
# the file is unlinked from the directory but NSSM's handle keeps it alive.
# The service then keeps appending to a file that:
#   - does not appear in Get-ChildItem (the logs folder reads as "0 GB"),
#   - still consumes disk space,
#   - NEVER rotates (NSSM rotates by renaming the VISIBLE file; an unlinked file
#     is never found, so AppRotateBytes stops applying),
#   - grows without any bound until the process exits.
# That is how the disk filled to 200/200 GB with nothing large visible anywhere,
# and why a reboot alone freed ~105 GB on 2026-08-24 without deleting a thing.
# It recurred because every deploy re-created the orphaned handle.
#
# Fix: only remove ROTATED files (NSSM appends a timestamp to their name). Those
# are closed, so deleting them actually reclaims space. The two active files stay
# bounded by NSSM rotation (50 MB each) and are pruned hourly by the app's
# donmusLoglariBuda() once rotated.
try {
    if (Test-Path $LogDir) {
        Get-ChildItem -Path $LogDir -File -Recurse -ErrorAction SilentlyContinue |
            Where-Object { $_.Name -ne 'service-err.log' -and $_.Name -ne 'service-out.log' } |
            Remove-Item -Force -ErrorAction SilentlyContinue
    }
} catch {
    Write-Host "    Log cleanup skipped: $($_.Exception.Message)" -ForegroundColor Yellow
}

# ---- Near-zero-downtime deploy ---------------------------------------------
# Old behaviour stopped the service FIRST and only then ran npm ci + build, so
# the site returned 502 for 1-2 minutes on EVERY deploy (2026-08-11: the user
# hit this repeatedly - "Failed to fetch", a stuck "Aktariliyor..." import and
# finally a plain 502 page).
#
# npm ci still REQUIRES a stopped service: the running process (tsx -> esbuild)
# holds a handle on node_modules\@esbuild\win32-x64\esbuild.exe and npm ci fails
# with EPERM while it is up. But dependencies change rarely.
#
# So: if package-lock.json is unchanged since the last SUCCESSFUL deploy, take
# the fast path - build into dist.new while the old process keeps serving, then
# stop, rename the directory (instant on the same volume) and start again.
# Downtime drops from minutes to the service restart alone.
#
# Bonus: on the fast path a FAILED build never stops the service, so a broken
# commit no longer takes the site down - it only fails the deploy.
#
# SLOW PATH: npm ci deletes node_modules before it downloads anything, so with no
# network the site stayed down. Now the packages are first installed into a staging
# folder while the service is still running (this also fills the npm cache), the old
# node_modules is kept aside until the new one is in place, and every npm exit code
# is checked. There is no automatic code rollback: a failed deploy ends red, and the
# fix is to run it again or to push a commit that reverts the change.
$stateDir  = Join-Path $AppDir '.deploy-state'
$stampFile = Join-Path $stateDir 'lock.hash'
if (-not (Test-Path $stateDir)) { New-Item -ItemType Directory -Path $stateDir -Force | Out-Null }
$lockFile = Join-Path $AppDir 'package-lock.json'
$lockHash = if (Test-Path $lockFile) { (Get-FileHash $lockFile -Algorithm SHA256).Hash } else { 'NOLOCK' }
$prevHash = if (Test-Path $stampFile) { (Get-Content $stampFile -Raw).Trim() } else { '' }
$depsChanged = ($lockHash -ne $prevHash)

$distPath = Join-Path $AppDir 'dist'
$distNew  = Join-Path $AppDir 'dist.new'
$distOld  = Join-Path $AppDir 'dist.old'
# Leftovers from an interrupted run would break the rename below.
if (Test-Path $distNew) { Remove-Item $distNew -Recurse -Force -ErrorAction SilentlyContinue }
if (Test-Path $distOld) { Remove-Item $distOld -Recurse -Force -ErrorAction SilentlyContinue }
# A half-installed tree that a failed slow-path run moved aside (see the restore step below).
$nodeFailed = Join-Path $AppDir 'node_modules.failed'
if (Test-Path $nodeFailed) { Remove-Item $nodeFailed -Recurse -Force -ErrorAction SilentlyContinue }

if ($depsChanged) {
    # SLOW PATH - downtime for the install and the build. Also taken on the very first
    # run under this script (no stamp yet), which guarantees node_modules matches the lock.
    Info 'package-lock.json changed -> full path (packages are fetched first, service stays up)'

    # ---- Service still RUNNING: any failure here leaves the site as it is ----
    $freeBytes = $null
    try {
        $driveName = (Get-Item -LiteralPath $AppDir).PSDrive.Name
        $freeBytes = (Get-PSDrive -Name $driveName).Free
    } catch {
        $freeBytes = $null
    }
    # $null -lt 5GB is TRUE in PowerShell: an unknown value must not read as "disk full".
    if ($null -eq $freeBytes) {
        Write-Host '    Free disk space could not be measured - continuing.' -ForegroundColor Yellow
    } elseif ($freeBytes -lt 5GB) {
        Write-Host 'Deploy failed: less than 5 GB free disk space; servise dokunulmadi'
        Write-Error 'Not enough free disk space for npm ci.'
        exit 1
    }

    $stageDir = Join-Path $stateDir 'deps-stage'
    $staged = $false
    try {
        if (Test-Path $stageDir) { Remove-Item $stageDir -Recurse -Force }
        New-Item -ItemType Directory -Path $stageDir -Force | Out-Null
        Copy-Item (Join-Path $AppDir 'package.json') $stageDir
        Copy-Item $lockFile $stageDir
        Push-Location $stageDir
        try {
            Info 'npm ci in the staging folder (no scripts)'
            npm ci --legacy-peer-deps --ignore-scripts --no-audit --no-fund
            if ($LASTEXITCODE -eq 0) { $staged = $true }
        } finally {
            Pop-Location
        }
    } catch {
        $staged = $false
        Write-Host "    Staging install error: $($_.Exception.Message)" -ForegroundColor Yellow
    }
    if (-not $staged) {
        try {
            if (Test-Path $stageDir) { Remove-Item $stageDir -Recurse -Force }
        } catch {
            Write-Host "    Could not delete the staging folder: $($_.Exception.Message)" -ForegroundColor Yellow
        }
        Write-Host 'Deploy failed: paketler indirilemedi, servise dokunulmadi'
        Write-Error 'Staging npm ci failed.'
        exit 1
    }

    # The stamp goes BEFORE node_modules is touched: a run that dies halfway must not
    # let the next one take the fast path over a half-installed tree.
    try {
        if (Test-Path $stampFile) { Remove-Item $stampFile -Force }
    } catch {
        Write-Host "Deploy failed: lock stamp could not be deleted, servise dokunulmadi: $($_.Exception.Message)"
        Write-Error 'Could not delete the lock stamp.'
        exit 1
    }

    Info "Stopping $ServiceName service"
    Stop-Service $ServiceName -Force -ErrorAction SilentlyContinue
    $stopped = $false
    foreach ($n in 1..30) {
        Start-Sleep 1
        if ((Get-Service $ServiceName -ErrorAction SilentlyContinue).Status -eq 'Stopped') { $stopped = $true; break }
    }
    if (-not $stopped) {
        Write-Host 'Deploy failed: servis durmadi, paketlere dokunulmadi'
        Write-Error "Service $ServiceName did not reach Stopped."
        exit 1
    }

    # ---- Service STOPPED: every failure below starts it again before ending ----
    $nodeModules = Join-Path $AppDir 'node_modules'
    $nodeOld = Join-Path $AppDir 'node_modules.old'
    $installed = $false
    $backedUp = $false
    $locked = $false
    $failure = ''
    try {
        # npm writes node_modules\.package-lock.json at the end of a finished install. A leftover node_modules.old
        # next to a tree WITHOUT that file means the previous run stopped half way: the leftover is then the only
        # healthy copy, so it stays as the backup instead of being deleted as stale.
        if ((Test-Path $nodeOld) -and -not (Test-Path (Join-Path $nodeModules '.package-lock.json'))) {
            $backedUp = $true
            Write-Host '    node_modules is incomplete - keeping the existing node_modules.old as the backup.' -ForegroundColor Yellow
        } else {
            try {
                if (Test-Path $nodeOld) { Remove-Item $nodeOld -Recurse -Force }
            } catch {
                Write-Host "    Could not delete the stale node_modules.old: $($_.Exception.Message)" -ForegroundColor Yellow
            }
            if (Test-Path $nodeModules) {
                if (Test-Path $nodeOld) {
                    # The stale copy is in the way, so no rename can succeed. Later deploys must not all fail on it.
                    Write-Host '    Stale node_modules.old is still there - installing WITHOUT a backup.' -ForegroundColor Yellow
                } else {
                    $backedUp = Rename-WithRetry $nodeModules 'node_modules.old'
                    # Ten failed renames: something still holds a handle inside node_modules. npm ci would hit the
                    # same handle after deleting part of the tree, so the packages are left alone and the deploy fails.
                    if (-not $backedUp) { $locked = $true }
                }
            }
        }

        if (-not $locked) {
            Info 'npm ci --legacy-peer-deps'
            npm ci --legacy-peer-deps --prefer-offline --no-audit --no-fund
            if ($LASTEXITCODE -eq 0) {
                $installed = $true
            } else {
                Write-Host "    npm ci failed (exit $LASTEXITCODE), trying once more..." -ForegroundColor Yellow
                npm ci --legacy-peer-deps --no-audit --no-fund
                if ($LASTEXITCODE -eq 0) { $installed = $true }
            }
        }

        if ($installed) {
            Info 'npm run build -> dist.new'
            npm run build -- --outDir dist.new --emptyOutDir
            if ($LASTEXITCODE -ne 0 -or -not (Test-Path (Join-Path $distNew 'index.html'))) {
                $failure = 'Deploy failed: build failed; service restarted with the old dist'
            } elseif (-not (Switch-Dist $distPath $distNew $distOld)) {
                $failure = 'Deploy failed: dist swap failed; service restarted, check dist'
            }
        }
    } catch {
        Write-Host "    $($_.Exception.Message)" -ForegroundColor Yellow
        $failure = 'Deploy failed: unexpected error while the service was stopped'
    }

    if ($locked) {
        $failure = 'Deploy failed: node_modules kilitli, paketlere dokunulmadi; yayini yeniden kosturun'
    } elseif (-not $installed) {
        $restored = $false
        if ($backedUp) {
            try {
                if (Test-Path $nodeModules) {
                    # Move the half-installed tree aside instead of deleting it: a rename is instant and still works
                    # where a recursive delete fails on one held file. The next deploy deletes node_modules.failed.
                    if (-not (Rename-WithRetry $nodeModules 'node_modules.failed')) { Remove-Item $nodeModules -Recurse -Force }
                }
                $restored = Rename-WithRetry $nodeOld 'node_modules'
            } catch {
                Write-Host "    Restore error: $($_.Exception.Message)" -ForegroundColor Yellow
            }
        }
        $restoreText = 'KONAMADI'
        if ($restored) { $restoreText = 'geri kondu' }
        $failure = "Deploy failed: paket kurulumu basarisiz; eski paketler $restoreText; yayini yeniden kosturun"
    }

    if ($failure) {
        try {
            Restart-Service $ServiceName -Force
        } catch {
            Write-Host "    Service start failed: $($_.Exception.Message)" -ForegroundColor Yellow
        }
        Write-Host $failure
        Write-Error $failure
        exit 1
    }

    Info "Starting $ServiceName service"
    Restart-Service $ServiceName -Force
    foreach ($leftover in @($distOld, $nodeOld, $stageDir)) {
        try {
            if (Test-Path $leftover) { Remove-Item $leftover -Recurse -Force }
        } catch {
            Write-Host "    Could not delete $(Split-Path -Leaf $leftover): $($_.Exception.Message)" -ForegroundColor Yellow
        }
    }
} else {
    Info 'Dependencies unchanged -> fast path (build first, service stays up)'
    Info 'npm run build -> dist.new (current build keeps serving meanwhile)'
    npm run build -- --outDir dist.new --emptyOutDir
    if ($LASTEXITCODE -ne 0) {
        Write-Host 'Deploy failed: build exited with an error; servise dokunulmadi'
        Write-Error 'npm run build failed - aborting WITHOUT touching the running service.'
        exit 1
    }
    if (-not (Test-Path (Join-Path $distNew 'index.html'))) {
        Write-Host 'Deploy failed: no dist.new\index.html; servise dokunulmadi'
        Write-Error 'Build produced no dist.new\index.html - aborting WITHOUT touching the running service.'
        exit 1
    }
    Info 'Swapping dist (service is down only for the swap + restart)'
    Stop-Service $ServiceName -Force -ErrorAction SilentlyContinue
    Start-Sleep 2
    if (-not (Switch-Dist $distPath $distNew $distOld)) {
        try {
            Restart-Service $ServiceName -Force
        } catch {
            Write-Host "    Service start failed: $($_.Exception.Message)" -ForegroundColor Yellow
        }
        $swapText = 'Deploy failed: dist swap failed; service restarted on the PREVIOUS build'
        # Both renames failed: there is no dist folder now and the previous build sits in dist.old.
        if (-not (Test-Path $distPath)) { $swapText = 'Deploy failed: dist swap failed and dist is MISSING; previous build is in dist.old; yayini yeniden kosturun' }
        Write-Host $swapText
        Write-Error $swapText
        exit 1
    }
    Info "Starting $ServiceName service"
    Restart-Service $ServiceName -Force
    Remove-Item $distOld -Recurse -Force -ErrorAction SilentlyContinue
}

# Off-server backup scheduled task - idempotent, registered on every deploy so it
# self-heals if it was never set up or got removed. Runs scripts\backup-tenants.mjs
# (kiraci basina pg_dump -> rclone remote) daily at 03:30 as SYSTEM.
# NOT (2026-08-25): bu yorum eskiden 'backup-db-offsite.mjs (-> Firebase Storage)'
# diyordu ama gorev COKTAN backup-tenants.mjs kaydediyordu. Bir kesintide gorev
# aciklamasina bakan kisi yanlis script'i ve yanlis yedek hedefini arardi.
# Wrapped in try/catch: this is NOT on the critical deploy path, so a failure
# here (e.g. non-elevated SSH token) must not fail the deploy.
# PRODUCTION ONLY: the task name is fixed, so a staging run would point it at the staging folder.
if ($ServiceName -eq 'cetpa') {
    try {
        $bkTask = 'CetpaDbBackupOffsite'
        $bkScript = Join-Path $AppDir 'scripts\backup-tenants.mjs'
        $nodeExe = (Get-Command node.exe -ErrorAction SilentlyContinue).Source
        if ($nodeExe -and (Test-Path $bkScript)) {
            if (Get-ScheduledTask -TaskName $bkTask -ErrorAction SilentlyContinue) {
                Unregister-ScheduledTask -TaskName $bkTask -Confirm:$false
            }
            $bkAction    = New-ScheduledTaskAction -Execute $nodeExe -Argument "--import tsx `"$bkScript`"" -WorkingDirectory $AppDir
            $bkTrigger   = New-ScheduledTaskTrigger -Daily -At '03:30'
            $bkSettings  = New-ScheduledTaskSettingsSet -StartWhenAvailable -DontStopOnIdleEnd -ExecutionTimeLimit (New-TimeSpan -Minutes 30) -RestartCount 2 -RestartInterval (New-TimeSpan -Minutes 5)
            $bkPrincipal = New-ScheduledTaskPrincipal -UserId 'SYSTEM' -LogonType ServiceAccount -RunLevel Highest
            Register-ScheduledTask -TaskName $bkTask -Action $bkAction -Trigger $bkTrigger -Settings $bkSettings -Principal $bkPrincipal -Description 'Cetpa: gunluk kiraci-basina pg_dump -> rclone off-server yedek (backup-tenants.mjs).' | Out-Null
            Info "Backup scheduled task '$bkTask' ensured (daily 03:30, SYSTEM)."
        } else {
            Write-Host "    Backup task skipped: node veya script bulunamadi." -ForegroundColor Yellow
        }
    } catch {
        Write-Host "    Backup task kaydedilemedi (deploy etkilenmez): $($_.Exception.Message)" -ForegroundColor Yellow
    }
} else {
    Info 'Staging run: backup scheduled task left untouched.'
}

# ---- NSSM log rotation (idempotent) ---------------------------------
# Without rotation the service log grows without bound. On 2026-07-31
# service-err.log hit 1.6 GB from a pg-boss error loop and helped fill
# the disk, taking the app down. 50 MB per file, rotate while running.
try {
    nssm set $ServiceName AppRotateFiles 1  | Out-Null
    nssm set $ServiceName AppRotateOnline 1 | Out-Null
    nssm set $ServiceName AppRotateBytes 52428800 | Out-Null
    Info 'Service log rotation ensured (50 MB per file).'
} catch {
    Info 'WARN: could not set NSSM log rotation - continuing.'
}

# Reverse-proxy web.config self-heal: copy the repo web.config (which removes the
# WebDAV module) into the app.cetpa.com.tr site root so IIS stops 403-ing
# PUT/PATCH/DELETE. GUARDED with auto-rollback: this box once broke the whole
# Plesk panel with an IIS config change, so after copying we verify the site still
# serves through IIS (https) and restore the previous web.config if it does not.
# Non-fatal (try/catch): the client X-Cetpa-Method tunnel already keeps writes
# working, so a failure here must never fail the deploy.
try {
    # STAGING'DE ATLA: staging'in public DNS'i ve HTTPS binding'i bilerek yok,
    # dolayisiyla app.cetpa.com.tr'nin IIS yapilandirmasina dokunmasi hem
    # anlamsiz hem tehlikeli olurdu (bu kutu bir kez IIS degisikligiyle tum
    # Plesk panelini kirmisti).
    $appCmd = if ($SkipIis) { $null } else { "$env:windir\System32\inetsrv\appcmd.exe" }
    if ($SkipIis) { Info 'IIS reverse-proxy self-heal atlandi (-SkipIis).' }
    if ($appCmd -and (Test-Path $appCmd)) {
        # EXACT match only - "cetpa" alone would also match the live root site
        # "cetpa.com.tr". Never loosen this (see setup-iis-proxy.ps1).
        $siteMatch = (& $appCmd list sites) | Select-String -Pattern 'SITE "(app\.cetpa\.com\.tr)"'
        if ($siteMatch) {
            $siteName = $siteMatch.Matches[0].Groups[1].Value
            $docRoot  = ((& $appCmd list vdir "$siteName/" /text:physicalPath) -join '').Trim()
            $srcCfg   = Join-Path $AppDir 'deploy\windows\web.config'
            if ($docRoot -and (Test-Path $docRoot) -and ($docRoot -match 'app\.cetpa\.com\.tr') -and (Test-Path $srcCfg)) {
                $dstCfg = Join-Path $docRoot 'web.config'
                $bakCfg = Join-Path $docRoot 'web.config.prev'
                $same = (Test-Path $dstCfg) -and ((Get-FileHash $dstCfg).Hash -eq (Get-FileHash $srcCfg).Hash)
                if ($same) {
                    Info 'web.config already current (WebDAV fix applied).'
                } else {
                    if (Test-Path $dstCfg) { Copy-Item $dstCfg $bakCfg -Force }
                    Copy-Item $srcCfg $dstCfg -Force
                    Info 'web.config updated (WebDAV removed). Verifying site through IIS...'
                    # Verify through IIS (public https, ignore cert on PS 5.1) with retries.
                    [System.Net.ServicePointManager]::ServerCertificateValidationCallback = { $true }
                    $iisOk = $false
                    foreach ($j in 1..6) {
                        Start-Sleep 3
                        try {
                            $rr = Invoke-WebRequest -UseBasicParsing -TimeoutSec 6 'https://app.cetpa.com.tr/api/health'
                            if ($rr.StatusCode -eq 200) { $iisOk = $true; break }
                        } catch { }
                    }
                    [System.Net.ServicePointManager]::ServerCertificateValidationCallback = $null
                    if ($iisOk) {
                        Info 'IIS serves the site with new web.config (HTTP 200). WebDAV fix live.'
                    } elseif (Test-Path $bakCfg) {
                        Copy-Item $bakCfg $dstCfg -Force
                        Write-Host '    IIS health FAILED after web.config change - reverted to previous web.config (tunnel still works).' -ForegroundColor Yellow
                    } else {
                        Write-Host '    IIS health FAILED and no backup to restore - leaving new web.config (tunnel still works).' -ForegroundColor Yellow
                    }
                }
            } else {
                Write-Host '    web.config self-heal skipped: site doc root not resolved or guard failed.' -ForegroundColor Yellow
            }
        }
    }
} catch {
    Write-Host "    web.config self-heal skipped (deploy unaffected): $($_.Exception.Message)" -ForegroundColor Yellow
}

# Local health check (no TLS - independent of the IIS/Plesk reverse proxy in front)
#
# WAIT WINDOW (2026-10-10): 10 attempts (~80 s) was too short for the first boot
# after the SLOW path. The 8e0bdab deploy reinstalled node_modules (npm ci), the
# cold start took longer than the window, this script exited 1 - and the service
# came up healthy a few seconds later on the NEW code. Two bad side effects:
#   1. CI showed a failed deploy for a deploy that actually worked.
#   2. The lock stamp below was NOT written, so the NEXT deploy takes the slow
#      path again (service stopped for npm ci) even though nothing changed.
# 40 attempts gives the cold boot ~2-5 minutes. A healthy boot leaves the loop on
# its first 200, so the normal (fast path) deploy is not slowed down at all.
$healthAttempts = 40
$ok = $false
foreach ($i in 1..$healthAttempts) {
    Start-Sleep 3
    try {
        $r = Invoke-WebRequest -UseBasicParsing -TimeoutSec 5 "http://localhost:$AppPort/api/health"
        if ($r.StatusCode -eq 200) { $ok = $true; break }
    } catch { }
    Write-Host "    health attempt $i/$healthAttempts..."
}
if ($ok) {
    # Staging only: the running process must report the closed mode. A body that is empty or not JSON counts as "no".
    if ($isStaging) {
        $kip = $null
        try { $kip = ($r.Content | ConvertFrom-Json).kip } catch { $kip = $null }
        if ($kip -cne 'deneme') { Stop-StagingDeploy 'saglik yaniti kip=deneme demiyor' }
    }
    # Record the lock hash ONLY after a healthy deploy. If this deploy failed we
    # must NOT remember it: the next run has to take the slow path and re-run
    # npm ci, otherwise a half-installed node_modules would be skipped forever.
    try {
        Set-Content -Path $stampFile -Value $lockHash -Encoding ASCII
    } catch {
        Write-Host "    Could not write lock stamp (next deploy just runs npm ci): $($_.Exception.Message)" -ForegroundColor Yellow
    }
    Info "Health OK (HTTP 200) on attempt $i/$healthAttempts. Deploy succeeded."
    exit 0
} else {
    if ($isStaging) { Stop-StagingDeploy "health 200 vermedi; bkz. $LogDir\service-err.log" }
    Write-Error "Health check failed - inspect $LogDir\service-err.log"
    exit 1
}
