# Verify that a local-only PostgreSQL dump is generated and readable.
# This does NOT prove full restore / point-in-time recovery. Do not use on production.
param([string]$Container = "", [string]$OutputDirectory = "")
$ErrorActionPreference='Stop'
if (-not $Container) {
  $cs=@(docker ps --filter "name=supabase_db_" --format "{{.Names}}")
  if ($cs.Count -ne 1) { throw 'Specify -Container; multiple/no local postgres containers' }
  $Container=$cs[0]
}
if (-not $Container.StartsWith('supabase_db_')) { throw 'Only local Supabase DB containers allowed' }
if (-not $OutputDirectory) { $OutputDirectory=Join-Path $PSScriptRoot 'local-backups' }
New-Item -ItemType Directory -Force -Path $OutputDirectory | Out-Null
$stamp=Get-Date -Format 'yyyyMMdd-HHmmss'
$file=Join-Path $OutputDirectory "supabase-local-$stamp.dump"
$remote="/tmp/v3-local-$stamp.dump"
docker exec $Container pg_dump -U postgres -d postgres -Fc -f $remote
if ($LASTEXITCODE -ne 0) { throw 'pg_dump failed' }
docker cp "${Container}:$remote" $file
if ($LASTEXITCODE -ne 0) { throw 'docker cp failed' }
docker exec $Container pg_restore -l $remote | Select-Object -First 12
if ($LASTEXITCODE -ne 0) { throw 'pg_restore archive listing failed' }
Write-Host "Dump archive created and readable: $file" -ForegroundColor Green
Write-Warning 'Still need a separate restore-to-fresh-DB test for production readiness.'
