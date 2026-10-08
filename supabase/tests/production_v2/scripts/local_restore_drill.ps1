#requires -Version 5.1
# This script creates & drops ONLY a new disposable database inside a local
# Supabase PostgreSQL container. It never drops/replaces the source 'postgres'.
param(
    [string]$Container = '',
    [switch]$ConfirmDisposableLocal
)
$ErrorActionPreference = 'Continue'
# Docker/Postgres sometimes prints non-fatal messages to stderr on Windows PS5.1.
# Every native command is checked explicitly via $LASTEXITCODE.
if (-not $ConfirmDisposableLocal) {
    throw 'Pass -ConfirmDisposableLocal to explicitly allow temporary local DB creation/drop.'
}
if (-not $Container) {
    $found = @(docker ps --filter 'name=supabase_db_' --format '{{.Names}}')
    if ($LASTEXITCODE -ne 0 -or $found.Count -ne 1) { throw 'Expected one running local Supabase DB container' }
    $Container = $found[0]
}
if ($Container -notmatch '^supabase_db_[A-Za-z0-9_-]+$') { throw 'LOCAL supabase_db_* container only' }
$token = ([guid]::NewGuid().ToString('N')).Substring(0, 10)
$db = "v3_restore_probe_$token"
$dump = "/tmp/v3_restore_probe_$token.dump"
$created = $false
try {
    Write-Host 'Creating local-only dump (includes schemas/auth tables).' -ForegroundColor Cyan
    & docker exec $Container pg_dump -U postgres -d postgres -Fc -f $dump
    if ($LASTEXITCODE -ne 0) { throw 'pg_dump failed' }
    & docker exec $Container pg_restore -l $dump | Out-Null
    if ($LASTEXITCODE -ne 0) { throw 'pg_restore archive index failed' }
    & docker exec $Container createdb -U postgres -T template0 $db
    if ($LASTEXITCODE -ne 0) { throw 'createdb failed' }
    $created = $true
    Write-Host "Restoring into disposable local DB $db" -ForegroundColor Yellow
    & docker exec $Container pg_restore -U supabase_admin -d $db --no-owner --no-acl --exit-on-error $dump
    if ($LASTEXITCODE -ne 0) { throw 'pg_restore failed; do not claim recoverability' }
    $sourceCount = (& docker exec $Container psql -X -qAt -U postgres -d postgres -c 'select count(*) from public.confirmed_schedule_slots;').Trim()
    if ($LASTEXITCODE -ne 0) { throw 'source count query failed' }
    $targetCount = (& docker exec $Container psql -X -qAt -U postgres -d $db -c 'select count(*) from public.confirmed_schedule_slots;').Trim()
    if ($LASTEXITCODE -ne 0) { throw 'restored count query failed' }
    if ($sourceCount -ne $targetCount) { throw "data count mismatch: $sourceCount vs $targetCount" }
    & docker exec $Container psql -X -qAt -U postgres -d $db -c "select count(*) from public.ledger_transactions where status='posted';" | Out-Null
    if ($LASTEXITCODE -ne 0) { throw 'restored ledger query failed' }
    Write-Host "PASS: restored into $db; confirmed schedule count $sourceCount matches." -ForegroundColor Green
    Write-Host 'This is a local logical-restore smoke test, NOT PITR/RTO/RPO certification.'
}
finally {
    if ($created) {
        & docker exec $Container dropdb -U postgres --if-exists $db
        if ($LASTEXITCODE -ne 0) { Write-Warning "Could not drop scratch DB $db; remove it manually" }
    }
    & docker exec $Container rm -f $dump | Out-Null
}
