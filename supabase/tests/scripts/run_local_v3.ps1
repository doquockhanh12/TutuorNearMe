#requires -Version 5.1
param(
  [string]$Container = "",
  [switch]$RunConcurrency,
  [int]$Iterations = 10
)
$ErrorActionPreference = "Continue"
$testsRoot = Split-Path -Parent $PSScriptRoot
if (-not $Container) {
  $matches = @(docker ps --filter "name=supabase_db_" --format "{{.Names}}")
  if ($LASTEXITCODE -ne 0) { throw 'Docker is unavailable' }
  if ($matches.Count -ne 1) { throw "Expected exactly one running local supabase_db_ container; found $($matches.Count). Supply -Container." }
  $Container = $matches[0]
}
if (-not $Container.StartsWith('supabase_db_')) { throw 'Only local supabase_db_ Docker containers are allowed' }
Write-Host "Local-only V3 verification in $Container" -ForegroundColor Cyan

$projectRoot = (Resolve-Path (Join-Path $testsRoot '..\..')).Path
$checks = @(
  (Join-Path $projectRoot 'supabase\verification\database_v3_verify.sql'),
  (Join-Path $testsRoot 'sql\01_regression_smoke.sql'),
  (Join-Path $testsRoot 'sql\02_identity_address_negative.sql'),
  (Join-Path $testsRoot 'sql\03_scheduling_negative.sql'),
  (Join-Path $testsRoot 'sql\04_finance_negative.sql'),
  (Join-Path $testsRoot 'sql\05_security_permissions.sql'),
  (Join-Path $testsRoot 'sql\06_class_application_workflow.sql'),
  (Join-Path $testsRoot 'sql\07_provider_events.sql')
)
foreach ($item in $checks) {
  if (-not (Test-Path $item)) { throw "Missing SQL file: $item" }
  $name = [IO.Path]::GetFileName($item)
  Write-Host "Running $name" -ForegroundColor Yellow
  docker cp $item "${Container}:/tmp/$name"
  if ($LASTEXITCODE -ne 0) { throw "docker cp failed: $name" }
  docker exec $Container psql -X -U postgres -d postgres -v ON_ERROR_STOP=1 -f "/tmp/$name"
  if ($LASTEXITCODE -ne 0) { throw "FAIL: $name" }
}
Write-Host 'PASS: verification + smoke + negative/permission SQL tests' -ForegroundColor Green
if ($RunConcurrency) {
  if ($Iterations -lt 1 -or $Iterations -gt 200) { throw 'Iterations must be 1..200' }
  Write-Warning 'Concurrency tests COMMIT synthetic data to local DB. They cannot be rolled back.'
  py (Join-Path $PSScriptRoot 'test_v3_concurrency.py') --container $Container --confirm-local --iterations $Iterations --case all
  if ($LASTEXITCODE -ne 0) { throw 'FAIL: concurrency tests' }
}
