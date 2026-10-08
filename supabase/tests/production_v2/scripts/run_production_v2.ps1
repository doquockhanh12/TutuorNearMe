#requires -Version 5.1
param(
    [string]$Container = '',
    [switch]$RunConcurrency,
    [ValidateRange(1,200)][int]$Iterations = 10,
    [ValidateSet('all','crossflow','accept_retry','accept_doubleclick','ledger_samekey','ledger_atomic')]
    [string]$Case = 'all'
)
$ErrorActionPreference = 'Stop'
$testsRoot = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
if (-not $Container) {
    $found = @(docker ps --filter 'name=supabase_db_' --format '{{.Names}}')
    if ($LASTEXITCODE -ne 0) { throw 'Cannot query Docker containers' }
    if ($found.Count -ne 1) { throw "Expected 1 local supabase_db_ container; found $($found.Count). Use -Container." }
    $Container = $found[0]
}
if ($Container -notmatch '^supabase_db_[A-Za-z0-9_-]+$') {
    throw 'Refusing non-local/non-Supabase DB container'
}
Write-Host "Production V2 SQL tests - LOCAL ONLY: $Container" -ForegroundColor Cyan
$files = @(
    '08_finance_atomicity.sql',
    '09_finance_retry_contract.sql',
    '10_provider_out_of_order.sql',
    '11_finance_policy_negative.sql'
)
foreach ($f in $files) {
    $path = Join-Path $testsRoot (Join-Path 'sql' $f)
    if (-not (Test-Path $path)) { throw "Missing: $path" }
    & docker cp $path "${Container}:/tmp/$f"
    if ($LASTEXITCODE -ne 0) { throw "docker cp failed: $f" }
    Write-Host "RUN: $f" -ForegroundColor Yellow
    # PGOPTIONS suppresses harmless RAISE NOTICE emitted to native stderr on PS 5.1.
    # Exit codes remain authoritative; actual PostgreSQL ERRORs are not suppressed.
    $old = $ErrorActionPreference
    try {
        $ErrorActionPreference = 'Continue'
        & docker exec -e 'PGOPTIONS=-c client_min_messages=warning' $Container psql -X -U postgres -d postgres -v ON_ERROR_STOP=1 -f "/tmp/$f"
        $code = $LASTEXITCODE
    } finally { $ErrorActionPreference = $old }
    if ($code -ne 0) { throw "FAIL: $f, docker/psql exit code $code" }
    Write-Host "PASS: $f" -ForegroundColor Green
}
Write-Host 'RESULT: SQL V2 cases PASS (not production certification).' -ForegroundColor Green
if ($RunConcurrency) {
    Write-Warning 'These tests COMMIT synthetic rows. Use disposable LOCAL PostgreSQL only.'
    $python = Join-Path $PSScriptRoot 'test_v3_production_races.py'
    py $python --container $Container --confirm-local --iterations $Iterations --case $Case
    if ($LASTEXITCODE -ne 0) { throw 'FAIL: production V2 concurrency tests' }
}
