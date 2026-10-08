# TutorNearMe V3: production test gate (not production certified)

This file maps the actual migration-backed invariants to test coverage. **PASS**
means user has already run the *earlier* suite; **UNRUN** means the new V2 test
exists but no PostgreSQL execution has been observed; **PENDING** means no runnable
end-to-end implementation is included, typically because endpoints/providers are missing.

| ID | Scenario | Artifact | Status on handoff |
|---|---|---|---|
| V3-BASIC | schema / identity / address / scheduling / ledger / roles / webhook state | existing `supabase/tests/sql/01..07` & `database_v3_verify.sql` | PASS as reported in user logs (8/8) |
| V3-LEDGER-RACE | two independent holds competing for funds | existing `scripts/test_v3_concurrency.py` | PASS 10/10 from user log; 100-run not yet reported |
| SCHED-RACE-001 | tutor accepts direct learner vs learner selects tutor through class application simultaneously | `scripts/test_v3_production_races.py --case crossflow` | UNRUN |
| SCHED-ATOMIC-001 | abort after inserting confirmed booking and accepting request; verify availability remains available; retry | same, `--case accept_retry` | UNRUN |
| SCHED-DOUBLECLICK-DB | same request accepted concurrently on two DB connections; one committed | `scripts/test_v3_production_races.py --case accept_doubleclick` | UNRUN |
| FIN-ATOMIC-001 | abort post-ledger after entries; check no leaked records/balance; retry same key | `sql/08_finance_atomicity.sql` and `--case ledger_atomic` | UNRUN |
| FIN-RETRY-DB | concurrent same-key payouts holds only one posted; stable DB lookup | `sql/09_finance_retry_contract.sql` and `--case ledger_samekey` | UNRUN |
| PAY-EVENT-001 | unsigned event cannot be processed; completed event immutable | `sql/10_provider_out_of_order.sql` | UNRUN |
| FIN-POLICY-001 | unverified bank, unfunded escrow, fabricated paid payment rejected | `sql/11_finance_policy_negative.sql` | UNRUN |
| SEC-ROLE-001 | actual `SET LOCAL ROLE` for 2 roles x 7 sensitive tables denied | `scripts/test_security_roles.py` | UNRUN |
| RECOVERY-RESTORE-001 | local PostgreSQL logical dump, restore into scratch DB, integrity/count check, drop scratch | `scripts/local_restore_drill.ps1` | UNRUN |
| SCHED-RACE-002 | two tutors selected for same learner class, with race at API boundary | not packaged | PENDING |
| SCHED-RETRY-HTTP | double-click Accept via real API; same response, one booking | endpoint-integration tests required | PENDING |
| FIN-RETRY-HTTP | two simultaneous payout HTTP requests with same key; replay after lost 200 response | financial endpoint/service tests required | PENDING |
| PAY-PROVIDER | real webhook signature HMAC, duplicate/out-of-order/late event, provider retry, callbacks | sandbox tests required | PENDING |
| MONEY-E2E | successful charge -> escrow -> partial/full refund -> settlement/payout/reversal and reconciliation | end-to-end service + sandbox fixtures required | PENDING |
| PII-API-IDOR | requests under distinct JWT identities; test access to KYC/banks/exact coordinates | API/JWT tests required | PENDING |
| RECOVERY-DR | production-like backup restore, PITR, RTO/RPO and encryption key recovery | operational drill required | PENDING |
| MIG-UPGRADE | V2 -> V3 with realistic existing data + rollback strategy | isolated migration fixture required | PENDING |

## Go / no-go

A successful SQL/DB run is **not** enough to accept real payments or go live.
Require all relevant **PENDING** gates to be implemented, executed, reviewed,
and documented against the actual API and payment provider. Document reconciliation
against provider-side sources of truth, not only internal ledger sums.

## Correctness criteria

- Race: exactly one accepted request; exactly one confirmed schedule; entire
  overlapping tutor availability invalidated; failed action commits no booking.
- Financial atomicity: on injected fault, no partial posted entries/available
  balance change survives; a subsequent retry may commit once.
- Ledger idempotency: duplicate key may produce SQL uniqueness violation;
  **API** must translate it into a stable idempotent response without double hold.
- Webhook: a boolean `signature_verified=true` manually inserted at SQL layer
  is **not** proof of cryptographic signature verification.
- Restore: archive listing is not a restore. The provided local drill performs
  a real logical restore, but does not test PITR or provider reconciliation.
