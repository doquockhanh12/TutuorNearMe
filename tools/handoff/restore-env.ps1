#Requires -Version 7.4
[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$WordPath,
    [switch]$VerifyOnly
)
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
$stage = 'init'
$allow = @('apps/api/.env', 'apps/api/.env.staging.runtime.local', 'apps/web/.env.local')
$key = $null; $plain = $null; $decoded = @{}
try {
    $stage = 'validate-input'
    if ([string]::IsNullOrWhiteSpace($WordPath)) { throw 'invalid' }
    $docxPath = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($WordPath)
    if (-not [IO.File]::Exists($docxPath) -or (([IO.File]::GetAttributes($docxPath) -band [IO.FileAttributes]::ReparsePoint) -ne 0)) { throw 'invalid' }
    $repoRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\..'))
    if (-not [IO.Directory]::Exists($repoRoot) -or (([IO.File]::GetAttributes($repoRoot) -band [IO.FileAttributes]::ReparsePoint) -ne 0)) { throw 'invalid' }
    $stage = 'read-docx'
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    $zip = [IO.Compression.ZipFile]::OpenRead($docxPath)
    try {
        $entry = $zip.GetEntry('docProps/custom.xml')
        if ($null -eq $entry) { throw 'missing' }
        $stream = $entry.Open(); $xr = $null
        try {
            $rs = [Xml.XmlReaderSettings]::new(); $rs.DtdProcessing = [Xml.DtdProcessing]::Prohibit
            $xr = [Xml.XmlReader]::Create($stream, $rs)
            $doc = [xml]::new(); $doc.XmlResolver = $null; $doc.Load($xr)
            $nodes = $doc.SelectNodes("//*[local-name()='property' and @name='TNMRestoreKey']")
            if ($null -eq $nodes -or $nodes.Count -ne 1) { throw 'missing' }
            $key = [Convert]::FromBase64String($nodes[0].InnerText.Trim())
            if ($key.Length -ne 32) { throw 'invalid' }
        } finally { if ($null -ne $xr) { $xr.Dispose() }; $stream.Dispose() }
    } finally { $zip.Dispose() }
    $stage = 'read-bundle'
    $encPath = Join-Path $repoRoot 'docs\handoff\tnm-env-20261212.enc'
    if (-not [IO.File]::Exists($encPath) -or (([IO.File]::GetAttributes($encPath) -band [IO.FileAttributes]::ReparsePoint) -ne 0)) { throw 'missing' }
    $enc = [IO.File]::ReadAllBytes($encPath)
    if ($enc.Length -le 32) { throw 'invalid' }
    $aad = [byte[]]::new(4); [Array]::Copy($enc, 0, $aad, 0, 4)
    if ([Text.Encoding]::ASCII.GetString($aad) -cne 'TNM1') { throw 'invalid' }
    $stage = 'decrypt'
    $nonce = [byte[]]::new(12); [Array]::Copy($enc, 4, $nonce, 0, 12)
    $tag = [byte[]]::new(16); [Array]::Copy($enc, 16, $tag, 0, 16)
    $cipher = [byte[]]::new($enc.Length - 32); [Array]::Copy($enc, 32, $cipher, 0, $cipher.Length)
    $plain = [byte[]]::new($cipher.Length)
    $aes = [Security.Cryptography.AesGcm]::new($key, 16)
    try { $aes.Decrypt($nonce, $cipher, $tag, $plain, $aad) } finally { $aes.Dispose() }
    $stage = 'validate-payload'
    $payload = [Text.Encoding]::UTF8.GetString($plain) | ConvertFrom-Json -AsHashtable
    if ($null -eq $payload -or $payload -isnot [hashtable] -or $payload.Count -ne $allow.Count) { throw 'invalid' }
    foreach ($rel in $allow) {
        if (-not $payload.ContainsKey($rel) -or $payload[$rel] -isnot [string]) { throw 'invalid' }
        $decoded[$rel] = [Convert]::FromBase64String($payload[$rel])
    }
    $stage = 'verify-targets'
    $inRepo = & git -C $repoRoot rev-parse --is-inside-work-tree 2>$null
    if ($LASTEXITCODE -ne 0 -or ($inRepo | Out-String).Trim() -cne 'true') { throw 'git' }
    $toWrite = [Collections.Generic.List[hashtable]]::new(); $skipped = 0
    $rootPrefix = $repoRoot.TrimEnd([IO.Path]::DirectorySeparatorChar) + [IO.Path]::DirectorySeparatorChar
    foreach ($rel in $allow) {
        $cur = $repoRoot
        foreach ($part in ($rel -split '/')) {
            $cur = Join-Path $cur $part
            if (([IO.File]::Exists($cur) -or [IO.Directory]::Exists($cur)) -and (([IO.File]::GetAttributes($cur) -band [IO.FileAttributes]::ReparsePoint) -ne 0)) { throw 'reparse' }
        }
        $target = [IO.Path]::GetFullPath($cur)
        if (-not $target.StartsWith($rootPrefix, [StringComparison]::OrdinalIgnoreCase) -or [IO.Directory]::Exists($target)) { throw 'path' }
        & git -C $repoRoot check-ignore -q -- $rel 2>$null
        if ($LASTEXITCODE -ne 0) { throw 'git-ignore' }
        $tracked = & git -C $repoRoot ls-files -- $rel 2>$null
        if ($LASTEXITCODE -ne 0 -or -not [string]::IsNullOrEmpty(($tracked | Out-String).Trim())) { throw 'git-tracked' }
        if ([IO.File]::Exists($target)) {
            $existing = [IO.File]::ReadAllBytes($target)
            if (-not [Linq.Enumerable]::SequenceEqual[byte]($existing, [byte[]]$decoded[$rel])) { throw 'mismatch' }
            $skipped++
        } else {
            $toWrite.Add(@{ Path = $target; Bytes = [byte[]]$decoded[$rel] })
        }
    }
    $written = 0
    if (-not $VerifyOnly) {
        $stage = 'write-targets'
        foreach ($item in $toWrite) {
            $dir = [IO.Path]::GetDirectoryName($item.Path)
            if (-not [IO.Directory]::Exists($dir)) { [void][IO.Directory]::CreateDirectory($dir) }
            $fs = [IO.FileStream]::new($item.Path, [IO.FileMode]::CreateNew, [IO.FileAccess]::Write, [IO.FileShare]::None)
            try { $fs.Write($item.Bytes, 0, $item.Bytes.Length); $fs.Flush($true) } finally { $fs.Dispose() }
            $verifyBytes = [IO.File]::ReadAllBytes($item.Path)
            if (-not [Linq.Enumerable]::SequenceEqual[byte]($verifyBytes, $item.Bytes)) { throw 'readback' }
            $written++
        }
        Write-Output ("Restored: {0} total, {1} written, {2} skipped" -f $allow.Count, $written, $skipped)
    } else {
        Write-Output ("Verified: {0} total, {1} identical, {2} missing" -f $allow.Count, $skipped, $toWrite.Count)
    }
} catch {
    [Console]::Error.WriteLine("Restore failed at stage: $stage")
    exit 1
} finally {
    if ($null -ne $key) { [Array]::Clear($key, 0, $key.Length) }
    if ($null -ne $plain) { [Array]::Clear($plain, 0, $plain.Length) }
    foreach ($b in $decoded.Values) { if ($null -ne $b) { [Array]::Clear($b, 0, $b.Length) } }
}
