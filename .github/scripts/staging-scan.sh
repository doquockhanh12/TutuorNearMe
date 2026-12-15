#!/usr/bin/env bash
set -eo pipefail

fail() { printf 'BLOCKED: %s\n' "$*" >&2; exit 1; }

[[ "$GITHUB_ACTIONS" == true && "$RUNNER_OS" == Linux && "$RUNNER_ARCH" == X64 ]] \
  || fail 'requires a GitHub Actions Linux x64 runner'
[[ "$GITHUB_EVENT_NAME" == push && "$GITHUB_REF" == refs/heads/staging && "$GITHUB_REPOSITORY_ID" == 1406280434 ]] \
  || fail 'requires an allowlisted push to the Staging branch'

repo_root=$GITHUB_WORKSPACE
[[ -n "$repo_root" && -f "$repo_root/tools/clamav/ci-real.sh" && -f "$repo_root/tools/clamav/gate0.sh" ]] \
  || fail 'the checked-out TutorNearMe workspace is incomplete'
runner_tmp=$RUNNER_TEMP
[[ -n "$runner_tmp" && -d "$runner_tmp" && -w "$runner_tmp" ]] \
  || fail 'RUNNER_TEMP is unavailable'
gate=$repo_root/tools/clamav/gate0.sh
base=/var/lib/tnm-clamav-gate0
evidence=$runner_tmp/security-v1-real-scan.json
[[ ! -e "$evidence" && ! -L "$evidence" ]] || fail 'the evidence path already exists'
[[ ! -e "$base" && ! -L "$base" ]] || fail 'scanner state must start fresh'

cleanup() {
  local status=$?
  sudo bash "$gate" stop >/dev/null 2>&1 || true
  exit "$status"
}

cd -- "$repo_root"
bash tools/clamav/ci-real.sh LITE_REAL

[[ -f "$base/ci-db.sha256" && ! -L "$base/ci-db.sha256" ]] || fail 'the real scanner database attestation is missing'
[[ -f "$base/ci-checked.epoch" && ! -L "$base/ci-checked.epoch" ]] || fail 'the scanner freshness attestation is missing'
sudo install -m 0644 -- "$base/ci-db.sha256" "$base/db.sha256"
sudo install -m 0644 -- "$base/ci-checked.epoch" "$base/checked.epoch"

cd -- "$repo_root/apps/api"
trap cleanup EXIT
node_bin=$(command -v node)
vitest=$repo_root/apps/api/node_modules/vitest/vitest.mjs
[[ "$node_bin" == /* && -x "$node_bin" && -f "$vitest" ]] || fail 'Node or Vitest dependencies are unavailable'

sudo env SECURITY_CLAMD_REAL=1 bash "$gate" backend-run "$(id -un)" "$(id -gn)" "$node_bin" \
  "$vitest" run --pool threads --maxWorkers 1 \
  --reporter=default --reporter=json --outputFile.json="$evidence" \
  test/security-v1-real-scan.spec.ts

[[ -s "$evidence" && ! -L "$evidence" ]] || fail 'Vitest did not produce its JSON report'
node -e '
const fs = require("node:fs");
const path = require("node:path");
const report = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
const target = (report.testResults || []).find(result =>
  String(result.name || "").replaceAll("\\", "/").endsWith("/test/security-v1-real-scan.spec.ts"));
const assertions = target && Array.isArray(target.assertionResults) ? target.assertionResults : [];
const skipped = assertions.some(test => test.status !== "passed");
if (!report.success || !target || target.status !== "passed" || assertions.length < 1 || skipped ||
    report.numPassedTests < 1 || report.numFailedTests !== 0 ||
    report.numPendingTests !== 0 || Number(report.numTodoTests || 0) !== 0) {
  console.error("BLOCKED: real scanner spec was missing, failed, or skipped");
  process.exit(1);
}
console.log(JSON.stringify({
  status: "PASS",
  spec: path.basename(target.name),
  passed: report.numPassedTests,
  failed: report.numFailedTests,
  pending: report.numPendingTests,
  evidence: process.argv[1]
}));
' "$evidence"