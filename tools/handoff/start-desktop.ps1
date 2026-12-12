#Requires -Version 7.4
[CmdletBinding()]
param([switch]$SkipInstall, [switch]$CheckOnly, [switch]$Rewards)

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
$ProgressPreference = 'SilentlyContinue'

$root = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$apiDir = Join-Path $root 'apps\api'
$webDir = Join-Path $root 'apps\web'
$demoDist = Join-Path $root 'tmp\handoff-demo-dist'

function Invoke-Step([string]$Exe, [string[]]$CmdArgs, [string]$Cwd = $root) {
    Push-Location $Cwd
    try {
        & $Exe @CmdArgs
        if ($LASTEXITCODE -ne 0) { throw "Command failed ($LASTEXITCODE): $Exe $($CmdArgs -join ' ')" }
    } finally { Pop-Location }
}

foreach ($cmd in 'node', 'npm.cmd', 'git') {
    if (-not (Get-Command $cmd -ErrorAction SilentlyContinue)) { throw "Missing required tool: $cmd" }
}
$nodeVer = (& node -v).Trim()
if ($LASTEXITCODE -ne 0 -or $nodeVer -notmatch '^v24\.') { throw "Node 24 required, found: $nodeVer" }

$openssl = Get-Command openssl -ErrorAction SilentlyContinue
if (-not $openssl) {
    $gitRoot = Split-Path (Split-Path (Get-Command git).Source -Parent) -Parent
    $openssl = @('usr\bin\openssl.exe', 'mingw64\bin\openssl.exe') |
        ForEach-Object { Join-Path $gitRoot $_ } | Where-Object { Test-Path $_ } | Select-Object -First 1
    if (-not $openssl) { throw 'OpenSSL not found in PATH or bundled with Git' }
    $env:PATH = "$(Split-Path $openssl -Parent);$env:PATH"
}

$env:DATABASE_URL = 'postgresql://postgres:postgres@127.0.0.1:5432/tutornearme'

if (-not $CheckOnly) {
    if (-not $SkipInstall) {
        Invoke-Step npm.cmd @('ci') $apiDir
        Invoke-Step npm.cmd @('ci') $webDir
    }
    Invoke-Step node @('node_modules/prisma/build/index.js', 'generate', '--config', 'prisma7.config.ts') $apiDir
    Invoke-Step npm.cmd @('run', 'build') $apiDir
    if (-not $SkipInstall) { Invoke-Step node @('node_modules/playwright/cli.js', 'install', 'chromium') $webDir }
    $env:VITE_DATA_MODE = 'API'
    Invoke-Step node @('node_modules/vite/bin/vite.js', 'build') $webDir
    $env:VITE_DATA_MODE = 'DEMO'
    Invoke-Step node @('node_modules/vite/bin/vite.js', 'build', '--mode', 'demo', '--outDir', '../../tmp/handoff-demo-dist') $webDir
    Remove-Item Env:VITE_DATA_MODE -ErrorAction SilentlyContinue
}

$env:S1_API_DIST = Join-Path $apiDir 'dist'
$env:S1_WEB_DIST = Join-Path $webDir 'dist'
$env:S0_WEB_DIST = $env:S1_WEB_DIST
$env:S2_CLASS_MATRIX_DEMO_DIST = $demoDist
$env:TNM_S4_SIMULATED = '1'
$env:NO_COLOR = '1'

if ($CheckOnly) {
    foreach ($p in $env:S1_API_DIST, $env:S1_WEB_DIST, $env:S2_CLASS_MATRIX_DEMO_DIST, (Join-Path $apiDir 'node_modules'), (Join-Path $webDir 'node_modules')) {
        if (-not (Test-Path $p)) { throw "Missing prebuilt dependency for -CheckOnly: $p" }
    }
}

Add-Type -AssemblyName System.IO.Compression.FileSystem
$authExe = Join-Path $root 'tmp\s1-auth-portable\auth-v2.197.0.exe'
$authSha = '8C6A56C4B714E6B50B2D66C320C8C0093398DEBCF1716DFDC1BB1BA5A7DBB57A'
if (-not (Test-Path $authExe)) {
    if ($CheckOnly) { throw "Missing GoTrue binary for -CheckOnly: $authExe" }
    $authZip = Join-Path $root 'docs\handoff\auth-win-x64.zip'
    if (-not (Test-Path $authZip)) { throw "Missing GoTrue archive: $authZip" }
    [void][IO.Directory]::CreateDirectory((Split-Path $authExe -Parent))
    $zip = [IO.Compression.ZipFile]::OpenRead($authZip)
    try {
        $entry = $zip.GetEntry('auth-v2.197.0.exe')
        if (-not $entry) { throw "Missing root entry auth-v2.197.0.exe in $authZip" }
        [IO.Compression.ZipFileExtensions]::ExtractToFile($entry, $authExe, $false)
    } finally { $zip.Dispose() }
}
if ((Get-FileHash -Path $authExe -Algorithm SHA256).Hash -ne $authSha) { throw "GoTrue SHA256 mismatch: $authExe" }

if ([string]::IsNullOrWhiteSpace($env:TNM_S0_PG_BIN)) {
    $pgBase = Join-Path $root 'tmp\s0-postgres\pg-17.12'
    $pgBin = Join-Path $pgBase 'pgsql\bin'
    if (-not (Test-Path (Join-Path $pgBin 'postgres.exe'))) {
        if ($CheckOnly) { throw "Missing Postgres 17 bin at $pgBin. Provide TNM_S0_PG_BIN or run without -CheckOnly." }
        if (Test-Path $pgBase) { throw "Existing directory blocks Postgres extraction: $pgBase. Remove it or set TNM_S0_PG_BIN." }
        $pgZip = Join-Path $root 'tmp\s0-postgres\postgresql-17.12-3-windows-x64-binaries.zip'
        $pgSha = '6AE2465747D38647B156AD2465B16A3E463E88E4B22BD8E154333144C7B04EF4'
        try {
            [void][IO.Directory]::CreateDirectory((Split-Path $pgZip -Parent))
            if (-not (Test-Path $pgZip)) { Invoke-WebRequest -Uri 'https://get.enterprisedb.com/postgresql/postgresql-17.12-3-windows-x64-binaries.zip' -OutFile $pgZip }
            if ((Get-FileHash -Path $pgZip -Algorithm SHA256).Hash -ne $pgSha) { throw 'Postgres archive SHA256 mismatch' }
            [System.IO.Compression.ZipFile]::ExtractToDirectory($pgZip, $pgBase)
        } catch { throw "Postgres 17 setup failed: $($_.Exception.Message). Set TNM_S0_PG_BIN to an existing PostgreSQL 17 bin directory." }
    }
    $env:TNM_S0_PG_BIN = $pgBin
}
if (-not (Test-Path (Join-Path $env:TNM_S0_PG_BIN 'postgres.exe'))) { throw "Invalid TNM_S0_PG_BIN: $($env:TNM_S0_PG_BIN)" }

Invoke-Step node @('docs/planning/v4.3/track-v4.3.mjs') $root
$testArgs = if ($Rewards) {
    @('--import', './apps/web/tests/v4/s4-profile-hook.mjs', '--import', './apps/web/tests/v4/s4-rewards-clock-hook.mjs', '--test', '--test-concurrency=1', '--test-reporter=tap', 'apps/web/tests/v4/s4-rewards.live.test.mjs')
} else {
    @('--import', './apps/web/tests/v4/s4-profile-hook.mjs', '--test', '--test-concurrency=1', 'apps/web/tests/v4/s4-profile-health.test.mjs')
}
Invoke-Step node $testArgs $root
