# S4 baseline evidence (2026-12-12)

HEAD: `45ec59f868d636bdd58bd209a51ab3e7e935a3bd`. HEAD identifies the checkout base; the new throttle test is untracked and has SHA-256 `0dd1c4c1b783e114a8fa43ad299780fc13203f093ec2f3024e0a20bfd72f6a3b`. Results are scoped baseline evidence, not full acceptance of any manifest ID or production E2E.

- `s4-20261212-0422`: in `apps/api`, `TEMP=TMP=D:/TutuorNearMe/tmp node node_modules/vitest/vitest.mjs run test/v4/s4-throttle.v4.spec.ts --reporter=verbose`; exit 0, 3/3 passed. CC-429-02: separate 20/60s intent and process quotas, post-window replay. CC-429-03: signed simulator 120/60s, PayOS disabled 401, separate PayOS mock 120/60s. In-process HTTP/controller/guards smoke, not E2E. Auth principal, financial persistence and PayOS service are test doubles; replay checks fixture effects only, not real ledger idempotency or PayOS signature verification. Simulator uses actual signing/verifier and SignedProviderGuard. AuthAdmissionGuard first invokes its base limiter; account-specific branches apply only to login, forgot and signup. AuthModule configures the default as 120/60s; provider route has no override, PayOS explicitly sets 120/60s. Test clock controls intent/process window; no live systems.
- `s4-backend-20261212-01`: backend unit/HTTP and isolated migration fixture baseline, 93/93 passed, exit 0. Case-level filtered results and original command in JSON.
- `s4-backend-20261212-02`: isolated migration fixtures, 42/48 passed, 6 failed, exit 1. Preserve failure; case-level filtered results and original command in JSON.
- `s4-backend-20261212-04`: original checkout class settlement migration fixture, 19/25 passed, 6 failed, exit 1. Four termination contract mismatch and two reconciliation contract mismatch errors; filtered case details in JSON.
- `s4-backend-20261212-05-lf`: same settlement fixture executed in separate scratch copy with migration CRLF normalized to LF; 25/25 passed, exit 0. This diagnostic does not supersede or erase original failures, nor establish production migration behavior. Exact commands and case lists are in corresponding JSON files; no tests were rerun for this documentation.
- SDD lock: added only the new throttle test hash, preserving all pre-existing hashes at that step. `node docs/planning/v4/sdd-gates/verify-sdd-lock.mjs` exit 1: unapproved new web test files in concurrent work; see filtered `sdd-verify.log`. Full lock verification remains pending review of the other files.

## Profile smoke reported by the test runner

The runner reported two separate loopback profile executions, each exit 0 and 1/1 test (`S4 profile: loopback health, authentication and finance policy`). Both used `S1_API_DIST=tmp/s3-integrated/apps/api/dist-v16` and `S1_WEB_DIST=tmp/s3-integrated/v18-web-dist`. The runner later repeated both profiles and retained filtered TAP logs and metadata: `s4-profile-original-20261212-042410` and `s4-profile-simulated-20261212-042445`, both exit 0 and 1/1 passed. They do not establish Staging or production behavior or full manifest acceptance.

- Original profile, no `TNM_S4_SIMULATED`: `node --test --test-concurrency=1 apps/web/tests/v4/s4-profile-health.test.mjs`. Runner reports guest 401; learner health and DB 200; charity and process 503.
- Simulated profile, `TNM_S4_SIMULATED=1`: `node --import ./apps/web/tests/v4/s4-profile-hook.mjs --test --test-concurrency=1 apps/web/tests/v4/s4-profile-health.test.mjs`. Runner reports charity matched fixture ledger SQL, intent/process succeeded against fixture DB, PayOS disabled, and signer returned 64 hex characters.

The lock utility `--add` was subsequently applied separately to both profile files. All previously locked hashes were compared before and after and remained identical; the utility refreshed lock metadata.


- `s4-e07-02-local-03`: local simulated loopback E07 HTTP/browser fixture, exit 0, 1/1 passed; command and filtered output in JSON. PayOS disabled; non-loopback fetch blocked by fixture, but not every vendor network mechanism was instrumented. This is partial local evidence, not production E2E or full acceptance.
- Pha 1 lock is partial, covering only the four approved new tests in this batch alongside previously locked files.
- Candidate verification: `node tmp/s4-throttle/candidate/docs/planning/v4/sdd-gates/verify-sdd-lock.mjs`, exit 0, 216 locked files; `sdd-verify-candidate-checkout.log`. Snapshot began with `git archive HEAD` plus four approved files and lock. Initial archive verification failed on checkout line-ending hashes (`sdd-verify-candidate.log`); all 212 pre-existing locked files were checked tracked and `git diff --quiet HEAD` clean, then copied in their Windows checkout form. No other workers' new files were included.
