# TutorNearMe Database V3 — Production Test Suite V2.0 (ADDITIONAL FILES ONLY)

**Status: REVIEW CANDIDATE / NOT PRODUCTION CERTIFIED.**

Built against the four V3 hardened migrations already present in the workspace.
This ZIP does **not** contain or edit migrations, `database_v3_verify.sql`, or
any of the previously passing `supabase/tests` files.

## Installation on Windows

Extract the ZIP into `D:\IE106_tutor_near_me\` (project root). It adds only:

```text
supabase/tests/production_v2/
  sql/
    08_finance_atomicity.sql
    09_finance_retry_contract.sql
    10_provider_out_of_order.sql
    11_finance_policy_negative.sql
  scripts/
    run_production_v2.ps1
    test_v3_production_races.py
    test_security_roles.py
    local_restore_drill.ps1
  unit/
    test_suite_selfcheck.py
  docs/
    PRODUCTION_GATE_MATRIX.md
README_V3_PRODUCTION_V2.md
```

**Safety:** scripts restrict themselves to an explicitly selected/running local
Docker container named `supabase_db_*` and use local `postgres` credentials.
Do NOT use a real-user database. No test connects to Supabase cloud.

### 0. Standalone no-DB sanity tests

```powershell
py -m unittest discover -s .\supabase\tests\production_v2\unit -v
```

These 5 checks validate the new test builder itself, **not database behavior**.

### 1. SQL negative/atomicity tests (ROLLBACK, no persisted synthetic data)

```powershell
cd D:\IE106_tutor_near_me
.\supabase\tests\production_v2\scripts\run_production_v2.ps1
```

If PowerShell blocks execution, for this PowerShell **process only**:

```powershell
Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass -Force
```

### 2. Role boundary probes (read-only; real DB role switch)

```powershell
py .\supabase\tests\production_v2\scripts\test_security_roles.py --container supabase_db_IE106_tutor_near_me --confirm-local
```

### 3. Concurrency + failure injection (**COMMIT synthetic data**)

Start at 3 iterations, inspect any FAIL; do not jump straight to 100:

```powershell
.\supabase\tests\production_v2\scripts\run_production_v2.ps1 -RunConcurrency -Iterations 3
```

This executes five DB-only scenarios per iteration:

- `crossflow`: Tutor Accept Learner vs Learner Accept Tutor (class application).
- `accept_retry`: injected failure after booking + retry, then duplicate accept.
- `accept_doubleclick`: 2 DB connections Accept the same request simultaneously.
- `ledger_samekey`: two same-idempotency-key holds racing.
- `ledger_atomic`: crash simulation after POST, then retry with same key.

Once the 3-run set passes, increase to 10 and 100. These DB probes are **not**
HTTP or payment-provider end-to-end tests.

### 4. Local restore drill (creates & drops temporary database)

Only on a **disposable local Supabase database**:

```powershell
.\supabase\tests\production_v2\scripts\local_restore_drill.ps1 -ConfirmDisposableLocal
```

This backs up local `postgres` into an archive in the DB container, restores into
`v3_restore_probe_<random>` inside the **same local container**, checks key table
counts, then drops the scratch DB and removes the archive. If pg_restore fails,
report it instead of treating it as success. This is not PITR.

### Logs

To capture output without relying on `Tee-Object` to propagate the exit code,
run the test directly first. For an independent log after success, use PowerShell
transcript (`Start-Transcript` / `Stop-Transcript`) or copy the terminal output.

### What this package does NOT claim

- DB idempotency **does not** prove HTTP idempotent replay after timeout.
- Manual SQL `signature_verified=true` is **not** provider HMAC verification.
- Ledger payout-hold races **do not** prove payout provider state or refunds.
- Tests do not substitute API authorization/IDOR, bank KYC, migration-on-realistic-
  dataset, or production restore/PITR drills.
- New V2 tests have **not been executed against PostgreSQL in this handoff**.

Full pass/fail matrix: `supabase/tests/production_v2/docs/PRODUCTION_GATE_MATRIX.md`.

After copying files into workspace, request a fresh `$ieworkspace` scan to
confirm all new files and their contents are visible, then run tests locally.
