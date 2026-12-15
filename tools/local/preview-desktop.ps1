#Requires -Version 7.4
[CmdletBinding()]
param([switch]$Check)

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest

$repoRoot = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..\..')).Path
$previewScript = Join-Path $repoRoot 'tools\local\preview-desktop.mjs'
if (-not (Test-Path -LiteralPath $previewScript -PathType Leaf)) {
    throw "Missing local preview script: $previewScript"
}

$nodeExecutable = $null
if (-not [string]::IsNullOrWhiteSpace($env:LOCALAPPDATA)) {
    $preferredNode = Join-Path $env:LOCALAPPDATA 'tnm-tools\node-v24.23.0-win-x64\node.exe'
    if (Test-Path -LiteralPath $preferredNode -PathType Leaf) {
        $nodeExecutable = $preferredNode
    }
}
if (-not $nodeExecutable) {
    $nodeCommand = Get-Command node.exe -ErrorAction Stop
    $nodeExecutable = $nodeCommand.Source
}

$nodeVersion = (& $nodeExecutable --version).Trim()
if ($LASTEXITCODE -ne 0 -or $nodeVersion -notmatch '^v24\.') {
    throw "Node 24 is required; found '$nodeVersion' at $nodeExecutable"
}

$nodeArguments = @($previewScript)
if ($Check) { $nodeArguments += '--check' }

$certStorePath = 'Cert:\LocalMachine\Norton SSL Scanner Cache\A955F8CF4AFF28BD9D41B4474003728BC2FA792B'
$expectedThumbprint = 'A955F8CF4AFF28BD9D41B4474003728BC2FA792B'
$hadExtraCa = Test-Path -LiteralPath 'Env:NODE_EXTRA_CA_CERTS'
$savedExtraCa = $env:NODE_EXTRA_CA_CERTS
$tempCaPath = $null
$tempCaCreated = $false
$exitCode = 0
$locationPushed = $false

try {
    if (-not $hadExtraCa) {
        $trustedCert = Get-Item -LiteralPath $certStorePath -ErrorAction SilentlyContinue
        if ($null -ne $trustedCert) {
            if ($trustedCert.Thumbprint -ne $expectedThumbprint) {
                throw 'The local TLS certificate did not match the pinned Norton certificate.'
            }
            $pem = $trustedCert.ExportCertificatePem()
            if ([string]::IsNullOrWhiteSpace($pem)) {
                throw 'The local TLS certificate exported an empty PEM.'
            }

            $tempCaPath = Join-Path ([System.IO.Path]::GetTempPath()) "tnm-preview-ca-$([System.Guid]::NewGuid().ToString('N')).pem"
            $pemBytes = [System.Text.UTF8Encoding]::new($false).GetBytes($pem)
            $stream = [System.IO.File]::Open(
                $tempCaPath,
                [System.IO.FileMode]::CreateNew,
                [System.IO.FileAccess]::Write,
                [System.IO.FileShare]::None
            )
            $tempCaCreated = $true
            try {
                $stream.Write($pemBytes, 0, $pemBytes.Length)
            } finally {
                $stream.Dispose()
            }
            $env:NODE_EXTRA_CA_CERTS = $tempCaPath
        }
    }

    Push-Location -LiteralPath $repoRoot
    $locationPushed = $true
    & $nodeExecutable @nodeArguments
    $exitCode = $LASTEXITCODE
} finally {
    if ($locationPushed) { Pop-Location }
    if ($hadExtraCa) {
        $env:NODE_EXTRA_CA_CERTS = $savedExtraCa
    } else {
        Remove-Item -LiteralPath 'Env:NODE_EXTRA_CA_CERTS' -ErrorAction SilentlyContinue
    }
    if ($tempCaCreated -and $tempCaPath -and (Test-Path -LiteralPath $tempCaPath -PathType Leaf)) {
        Remove-Item -LiteralPath $tempCaPath -Force
    }
}

exit $exitCode
