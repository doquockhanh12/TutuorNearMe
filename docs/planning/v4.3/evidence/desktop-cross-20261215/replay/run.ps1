#Requires -Version 7.4
[CmdletBinding()]
param([ValidateSet('Check', 'Cross', 'Here')][string]$Mode = 'Check')

$ErrorActionPreference = 'Stop'
$root = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '../../../../../..')).Path
$node = Join-Path $env:LOCALAPPDATA 'tnm-tools/node-v24.23.0-win-x64/node.exe'
if (-not (Test-Path -LiteralPath $node)) { $node = (Get-Command node.exe).Source }
if ((& $node --version) -notmatch '^v24\.') { throw 'Use Node 24.' }
$thumbprint = 'A955F8CF4AFF28BD9D41B4474003728BC2FA792B'
$certificate = Get-Item -LiteralPath "Cert:\LocalMachine\Norton SSL Scanner Cache\$thumbprint"
if ($certificate.Thumbprint -ne $thumbprint) { throw 'Local TLS certificate mismatch.' }
$settings = @{
    DOTENV_CONFIG_PATH = 'NUL'
    S1_API_DIST = Join-Path $root 'apps/api/dist'
    S1_WEB_DIST = Join-Path $root 'apps/web/dist'
    S0_WEB_DIST = Join-Path $root 'apps/web/dist'
    TNM_S0_PG_BIN = Join-Path $root 'tmp/s0-postgres/pg-17.12/pgsql/bin'
    NODE_USE_SYSTEM_CA = '1'
    NODE_EXTRA_CA_CERTS = Join-Path ([IO.Path]::GetTempPath()) "tnm-cross-$([guid]::NewGuid()).pem"
    NO_COLOR = '1'
    PATH = "$(Split-Path -Parent $node);C:\Program Files\Git\usr\bin;$env:Path"
}
$previous = @{}
$created = $false
Push-Location -LiteralPath $root
try {
    $file = [IO.File]::Open($settings.NODE_EXTRA_CA_CERTS, [IO.FileMode]::CreateNew)
    $created = $true
    try { $file.Write([Text.Encoding]::ASCII.GetBytes($certificate.ExportCertificatePem())) }
    finally { $file.Dispose() }
    foreach ($key in $settings.Keys) {
        $previous[$key] = [Environment]::GetEnvironmentVariable($key, 'Process')
        [Environment]::SetEnvironmentVariable($key, $settings[$key], 'Process')
    }
    if ($Mode -eq 'Check') {
        foreach ($script in (Get-ChildItem -LiteralPath $PSScriptRoot -Filter '*.mjs')) {
            & $node --check $script.FullName
            if ($LASTEXITCODE) { throw "Syntax error in $($script.Name)" }
        }
        $entry = 'check.mjs'
    } elseif ($Mode -eq 'Here') {
        $entry = 'here-live.mjs'
    } else {
        $entry = 'run.mjs'
    }
    & $node (Join-Path $PSScriptRoot $entry) 2>&1 |
        ForEach-Object { $_.ToString() } |
        Where-Object { $_ -match '^TNM-CROSS ' }
    if ($LASTEXITCODE) { throw "QA failed in $Mode mode." }
} finally {
    foreach ($key in $previous.Keys) {
        [Environment]::SetEnvironmentVariable($key, $previous[$key], 'Process')
    }
    if ($created) { Remove-Item -LiteralPath $settings.NODE_EXTRA_CA_CERTS }
    Pop-Location
}
