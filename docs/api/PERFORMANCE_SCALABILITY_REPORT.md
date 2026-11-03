# Backend performance and scalability — 2026-11-03

## Result and scope

Implemented and measured Backend/Storage streaming, durable video jobs, bounded pool/worker resources, observability, and adaptive scheduling polling. Only Staging `gxplhjprdiomwdrmjwge` was queried/migrated. No Frontend, Production, payment configuration, KYC rules, ticket rules, Admin assignment rules or real-provider transaction changes. No Docker, Redis, Kafka, paid service or dependency installation.

Measurements below were collected during the2026-11-02 run; final additional Wallet regression and reconciliation completed2026-11-03. These are bounded workloads, not evidence of an arbitrary concurrent-user capacity or production readiness.

## Confirmed bottlenecks and changes

| Finding before | Implemented |
|---|---|
| Each video Range request downloaded and hashed the entire object, allocated a full Buffer and then sliced it | Actual upstream Range, streaming/backpressure,64KiB Node high-water mark, exact200/206/416 validation; no full-file read or hash during playback |
| CPU/IO/decoder work ran within HTTP confirmation and could return processor-busy under load | PostgreSQL durable jobs; bounded admission100, two active cluster leases, one active job per worker instance; original successful confirm response200 retained |
| Mutable upload capability was unsuitable for skipping full hash reads | Worker validates a streamed temporary snapshot, uploads those exact bytes to a new key never included in client grants, pins Storage ETag, atomically swaps canonical key; playback sends If-Match and checks ETag/size/type/range before bytes |
| Cancellation/timeouts did not propagate through the entire playback body | Client disconnect cancels upstream;20s header deadline,15s upstream idle timeout,10min total upstream deadline; periodic5s authorization recheck while delivering bytes; capacity released on EOF/cancel/error |
| Media could consume unbounded request resources | Playback bulkhead8active/32FIFO waiters,5s admission wait; owner/learner/reviewer playback180requests/min with existing Auth and rate-limit pipeline intact |
| Polling scheduler repeatedly hit the database while idle |250→500→1000→2000ms idle backoff with bounded jitter; local enqueue wakes at persisted batch closesAt; original1000ms batch window and FCFS unchanged |
| pg pool used implicit defaults including unbounded connection wait | Exactly one pool retained; explicit max10/default,5s connection wait,30s idle timeout; validated config, pool metrics, orderly shutdown after workers |
| Limited resource visibility | Private60s CPU/RSS/heap/external memory/event-loop, HTTP and DB fixed histograms and pool active/idle/waiting counts; bounded queue/dead-letter metrics RPC/logging |

Streaming remains behind Backend authorization: public buckets and long-lived CDN URLs were not introduced. Deletion, unpublishing and reviewer lease changes are revalidated, including during longer streams. Existing list, publication, decision and upload APIs remain; no new public API was added. A pending confirm explicitly returns503 `VIDEO_PROCESSING_PENDING` with `Retry-After:2`; clients retry the same operationId. No fake success or new202response contract.

Source changes: `src/tutors/{tutor-videos.service,tutor-videos.controller,tutors.module,video-content}.ts`; new `src/tutors/{private-video-stream,video-processing.service}.ts`; `src/prisma/prisma.service.ts`, `src/{main,app.module}.ts`, `src/common/{api-error.filter,private-upload-storage}.ts`; new `src/common/{resource-bulkhead,latency-histogram,runtime-metrics.service}.ts`; `src/scheduling/scheduling.service.ts`. Related specs and `test/{read-test-app,api-error.http.spec,tutor-media-staging,backend-mixed-read-benchmark,video-playback-benchmark,video-file-real,video-processing-db}` provide regression/benchmark coverage. All paths are relative to `apps/api`; migration is listed below. No Frontend or dependency file changed.

## Video jobs and crash recovery

New RPC-backed queue uses FOR UPDATE/SKIP LOCKED, serialized admission/claim, unique video and operation receipts,5minute fenced leases, maximum5attempts, exponential5/10/20/40second retry delays and terminal dead letters. Duplicate same-operation HTTP requests share one bounded local wait. Polling wait backs off250/500/1000/2000ms instead of generating four transactions/sec per waiter. No transaction is held during Storage/FFprobe/FFmpeg IO.

Worker downloads to a bounded private temporary file and computes the hash as a stream. Both MP4/WebM actual decoding and300second bound remain. Declared over-limit metadata is rejected before expensive decoding; shorter declarations still undergo complete bounded decoding, so a forged short duration does not pass. FFmpeg threads are bounded; frame/stream/time/output limits remain. Temporary cleanup checks generated prefixes/path boundaries/symlinks, removes stale30minute directories in batches up to30, and normal completion removes the temporary directory. Worker shutdown awaits active work; hard-crash leases/orphan registrations provide recovery. Physical OS process-kill/restart was not exercised.

Canonical orphan references are registered before upload. Raw upload references remain tracked through their outstanding grant horizon; after commit the worker attempts immediate raw deletion, with durable later cleanup retained because a still-valid grant can recreate the raw key. Rejection/owner removal retains existing targeted deletion and retry semantics. Some immediate deletion verification returned retry-required during tests even though authoritative Storage rows were absent; the implementation preserves retry state rather than declaring uncertain physical cleanup complete. Full grant-expiry/final metadata purge was not waited out.

## Staging deployment and recovery

- Verified project name TutorNearMe-Staging, PostgreSQL17.11; baseline13connections, server max_connections60.
- Applied only `supabase/migrations/20261102124724_tutor_video_processing_jobs.sql` (MCP actual version/name verified). Additive storage_etag, two private job/orphan tables, eight internal RPCs and guarded access serializers. Existing schema/functions were captured before change in Git-ignored `artifacts/staging-test/performance/video-jobs-preflight.local.json`.
- Migration refuses active unsealed legacy videos. Verified zero active pending_review/approved videos before apply; existing25video records were deletion_requested. Do not blindly deploy this migration to a populated environment: existing active media needs a separately controlled one-time sealing plan, preserving approval/publication. Old application instances must be drained before rollout; the guarded direct-confirm path prevents new unsealed media.
- FORCE RLS enabled; browser/service roles cannot execute job RPCs or access tables. `tnm_backend` has explicit RPC execution, no direct table access. No role/grant expansion outside these capabilities. Security advisor INFO for intentionally policy-less private tables is expected; no permissive policy was added to silence it.
- Recovery: stop admitting new video work, disable workers, drain/fence active jobs and retain tables, private objects and audit. Restore prior function definitions from the preflight snapshot only through a reviewed forward migration if needed. Do not drop job data, reset migration history, delete ledger, or expose Storage. No full database/PITR restore exercise was performed.

## Actual benchmark results

### Synthetic loopback playback (not Cloud/user-capacity proof)

Real service implementation, synthetic16MiB upstream,64KiB requested range; authorization/database reference mocked. Same harness before/after,30requests total each, concurrency1/2/4/8. Measurements vary with host load and sampling; p99 from small samples is effectively the maximum, not a statistically strong tail estimate.

| Concurrency | Requests | Baseline p95 ms | After p95 ms | Baseline upstream bytes | After upstream bytes |
|---:|---:|---:|---:|---:|---:|
|1|2|992.60|96.20|33,554,432|131,072|
|2|4|2,114.34|43.73|67,108,864|262,144|
|4|8|3,929.18|41.68|134,217,728|524,288|
|8|16|6,146.62|64.18|268,435,456|1,048,576|

Upstream data reduction is **99.609%** for this seek workload. At concurrency8, observed peak Node RSS delta145.6MB→0sampled delta and array-buffer delta144.0MB→0.85MB; a zero sampled RSS delta is not zero memory use. Sampling interval5ms/GC/allocator reuse affect these deltas. CPU was5016→140ms for that group; this is a loopback comparison, not Cloud throughput. Evidence retains complete p50/p95/p99, throughput, CPU, memory and event-loop samples in `video-baseline.local.json`/`video-after.local.json` under `artifacts/staging-test/performance/`.

### File validation (local49MB synthetic MP4)

Git HEAD Buffer implementation versus new file path, separate Node processes, same hash/size/duration:3746→2538ms; peak Node RSS144.0→118.5MB, RSS growth40.3→15.3MB. Single-pair measurement excludes FFmpeg child RSS and live network; not a general benchmark guarantee. Evidence `artifacts/staging-test/video-file-benchmark/report.json` and `file-boundaries.json`.

### Real Staging mixed reads

Actual fixture Auth→NestJS→Prisma `tnm_backend`→Staging; read-only auth/profile/wallet/history/messages/lessons/notifications/identity status/discovery.48requests before and48after; all responses200. No real Admin, paid provider call, money mutation or new KYC session.

| Concurrency | Baseline RPS | After RPS | Baseline p50/p95/p99 ms | After p50/p95/p99 ms |
|---:|---:|---:|---|---|
|1|2.41|1.70|325.95 /848.81 /848.81|624.46 /1130.40 /1130.40|
|2|5.86|5.33|226.26 /739.65 /739.65|236.37 /781.21 /781.21|
|4|11.03|14.58|214.15 /661.10 /661.10|208.22 /513.04 /513.04|

Serial and concurrency2 did not improve in this sample. Network/warmup/shared-host variability and sparse data prevent attributing every latency change to the implementation. No concurrent-user capacity is inferred. Evidence `mixed-baseline.local.json`/`mixed-after.local.json`.

### Database and polling audit

Scoped query audit covered profiles/catalog, offerings/discovery, classes/requests/lessons, messaging/notifications/saved items/reviews, wallet/payments, identity wrappers, Admin/appeals/SuperAdmin, scheduling and media queues. Lists are generally limit+1 paginated and multi-row booking/funding lookups batched. Distance candidates are already capped201. Staging marketplace/financial tables are empty and tutor profiles approximately two rows, so populated plans and N+1 behavior under representative data are unverified.

Historical pg_stat_statements window starts2026-10-20T17:23:07Z: scheduling claim495,411calls, mean0.176ms,total87,067.65ms; settlement2,114calls mean10.996ms; reservation expiry2,115calls mean1.414ms; identity start40calls mean73.110ms. These are cumulative statistics, not a new stress benchmark. Empty messages SELECT0.117ms and unread notifications0.064ms used existing indexes; settlement selection non-ANALYZE plan cost53.24 used existing lookups. No speculative index/RLS/financial query rewrite was justified. FK/index/RLS advisor findings were recorded, not bulk-modified.

Scheduling deterministic fake-minute test:240→32idle claims (**86.7% reduction**). This is a timer test, not an observed60second Cloud load measurement; batch boundaries, leases, locks, solver and finalization are unchanged.

## Tests and discovered fixes

| Check | Actual result |
|---|---|
| Build and full source emit | `npm run build` PASS; `npx --no-install tsc -p tsconfig.build.json --incremental false` PASS |
| Prisma schema | `prisma validate` PASS |
| Scoped type-aware lint | PASS; final initial warnings removed |
| Integrated Auth/eKYC/media/pool/metrics/scheduling/CSRF/HTTP regressions |560PASS,17SKIP across44passed/1skipped files; no tests deleted or assertions weakened |
| Additional funding/Wallet/security regressions |54PASS,9SKIP across3passed/1skipped files |
| Independent embedded PostgreSQL queue/migration tests |84assertions PASS; runtime-role ACL, rollout rollback, cap2/cap100, ownership, replay, lease fencing/retry/dead-letter, canonical swap, orphan exclusion |
| Real decoder boundary tests | MP4/WebM,300seconds accepted,301seconds rejected; same digest retained |
| Original real HTTP media checks after worker integration |71/71PASS (`media-1793624851915.local.json`); pending retry observations retained separately |
| Three independent worker instances against actual Staging |72/72PASS (`media-1793625225991.local.json`), observed maximum running leases2; four fixture confirmations parallel, retry receipts preserved |
| Slow client/disconnect/stalled Storage/fault paths | Unit tests verify pull backpressure, bounded prefetch, abort/capacity release,15s idle timeout, exact Range, truncated-body detection, ETag mismatch and authorization revocation |
| OS worker hard kill, real Storage outage, populated financial/EKYC/provider mixed writes, synthetic Admin HTTP stress, large-scale load, full TTL cleanup | NOT RUN; no real Admin or unapproved provider work substituted |

Important failures were fixed rather than hidden:

1. Embedded SQL found ambiguous PL/pgSQL alias `v` in claim, which prevented job claiming; corrected before deployment.
2. Real Prisma E2E found `SELECT` of two PostgreSQL void RPCs through `$queryRaw` caused deserialization failure and transaction rollback, leaving invalid jobs running. Both failure/final-cleanup paths now use `$executeRaw`; regression mocks explicitly reject void-query misuse. Final HTTP runs prove301second rejection reaches422, not a false success.
3. Generic5xx filtering hid VIDEO_PROCESSING_PENDING, preventing safe client retry. Only three intentional public media recovery codes were allowlisted; constant messages/Retry-After preserve redaction and response envelope.
4. A read-only Wallet test harness accidentally started the new video worker against mocked DB and polluted its no-query assertions. Harness now disables that worker, as it already disables scheduling. All Wallet assertions remain; separate worker/SQL/E2E coverage verifies the worker itself.
5. PDF timeouts occurred during an early overlapping build/test run; that run was stopped and the final integrated command above passed with original parser/time limits. The final result does not erase earlier failed evidence.

## Final reconciliation

Cloud check:14succeeded jobs,4dead letters from deliberately invalid/cancelled synthetic cases,0live leases,0raw/canonical fixture Storage objects. Durable expiry cleanup metadata remains deliberately retained; full final purge was not tested. Original five certificate document fingerprint remains `377784c643a786f0e0000ab121a4013e`. Connection snapshot13/max60. Ledger, account roles, KYC trust state and unrelated documents were not changed. See `artifacts/staging-test/performance/final-reconciliation.local.json`.

## Runtime configuration and infrastructure limits

- `DB_POOL_MAX` default10, validated1..30; `DB_POOL_CONNECTION_TIMEOUT_MS` default5000, validated100..60000. Budget replicas×pool maxima plus maintenance/other clients below actual pooler/database limits. A60connection snapshot limit does not imply six safe10connection replicas.
- Pool wait duration is bounded, not a fixed-count global HTTP admission queue. Existing transaction/Storage/decoder deadlines do not constitute universal cancellation of arbitrary Prisma reads. Cross-replica API rate limits, OS resource limits and populated slow-query behavior still require deployment-level verification.
- `VIDEO_PROCESSING_WORKER_ENABLED=false` disables media polling on API-only replicas; enable dedicated worker instances with existing NestJS service. Keep ffmpeg/ffprobe trusted paths (`FFMPEG_PATH`, `FFPROBE_PATH`). No `.env` or deployment configuration was edited. Physical CPU/RAM/disk quotas and separate-node deployment are operational work, not configured by this change.
- Node memory and temporary-file use are bounded by streaming,50MB/file and two leased jobs; no OS filesystem quota/cgroup guarantee or disk-full stress proof is claimed. Temp janitor is recovery, not a full storage-capacity monitoring system.
- Private runtime metrics are periodic logs with fixed histograms, not public health diagnostics or a new paid monitoring dependency. Percentiles inferred from histogram buckets are approximate; benchmark percentiles retain raw request samples.
- Supabase supports TUS with existing signed upload tokens via x-signature and recommends its direct Storage hostname. Its resumable URL lifetime may be24hours; the current upload/deletion capability horizon is about2hours. This requires explicit lifecycle/failure testing before enabling; no frontend/contract/grant expansion was made. Reference: https://supabase.com/docs/guides/storage/uploads/resumable-uploads .
- Direct public/CDN playback was not enabled because signed read URLs cannot be individually revoked, while owner publication/Admin decisions require fresh authorization. Reference: https://supabase.com/docs/guides/storage/serving/downloads . Proxy streaming still incurs Backend egress and requires production bandwidth planning.
- Queue cap and lease limits protect normal operation; paused/partitioned old OS processes may outlive a lease even though their database commit is fenced. Supervisor/process-resource isolation and hard-kill recovery need deployment-level validation.

## Reproduction

From `apps/api`: build; `node --expose-gc test/video-playback-benchmark.mjs` (TNM_PERF_LABEL controls artifact name); explicitly set `TNM_PERF_STAGING_GO=yes` for `node test/backend-mixed-read-benchmark.mjs`. Real media runner requires `TNM_MEDIA_STAGING_GO=yes`, `TNM_MEDIA_VIDEO_ONLY=yes`, exact synthetic manifest via `TNM_MEDIA_VIDEO_FIXTURES`, optionally `TNM_MEDIA_PARALLEL_WORKERS=yes` for three independent workers. It reads existing Git-ignored credentials and does not print them. Embedded SQL: `node test/video-processing-db.mjs <local PGlite dist/index.js>`.

Delivered: verified optimizations and bounded Staging checks. **No production-capacity or production-ready declaration**: populated-data performance, full financial/provider/Admin traffic, operational resource isolation, OS crash recovery and complete TTL cleanup remain release gates.
