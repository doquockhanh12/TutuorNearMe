# TutorNearMe — API Tracking Checklist V2

> Theo dõi từ [README](README.md). [Đã chốt](USER_APPROVED_RULES.md) | [Quyết định còn mở](DECISIONS_PENDING.md) | [API conventions](API_CONVENTIONS.md).
>
> `[x]` tại **Source** chỉ xác nhận route đã xuất hiện trong workspace. Không đồng nghĩa live test hoặc production-ready. Các API dự kiến giữ `[ ]` cho tới khi được triển khai.

## AUTH — [AUTH.md](modules/AUTH.md)

| Source | ID | Endpoint | Contract reviewed | Unit/HTTP/Live | DONE |
|---|---|---|---|---|---|
| [x] | [AUTH-01](modules/AUTH.md#auth-01) | `GET /api/auth/csrf` | [ ] | [ ] | [ ] |
| [x] | [AUTH-02](modules/AUTH.md#auth-02) | `GET /api/auth/csrf/session` | [ ] | [ ] | [ ] |
| [x] | [AUTH-03](modules/AUTH.md#auth-03) | `POST /api/auth/login` | [ ] | [ ] | [ ] |
| [x] | [AUTH-04](modules/AUTH.md#auth-04) | `POST /api/auth/refresh` | [ ] | [ ] | [ ] |
| [x] | [AUTH-05](modules/AUTH.md#auth-05) | `POST /api/auth/logout` | [ ] | [ ] | [ ] |
| [x] | [AUTH-06](modules/AUTH.md#auth-06) | `GET /api/auth/me` | [ ] | [ ] | [ ] |
| [x] | [ID-01](modules/AUTH.md#id-01) | `POST /api/auth/register/learner` | Core Phase 1 authenticated provisioning | Unit/HTTP + local Auth/DB PASS; Live pending | [ ] |
| [x] | [ID-02](modules/AUTH.md#id-02) | `POST /api/auth/register/tutor` | Core Phase 1 authenticated provisioning | Unit/HTTP + local Auth/DB PASS; Live pending | [ ] |
| [ ] | [ID-03](modules/AUTH.md#id-03) | `POST /api/auth/password/forgot` | [ ] | [ ] | [ ] |
| [ ] | [ID-04](modules/AUTH.md#id-04) | `POST /api/auth/password/reset` | [ ] | [ ] | [ ] |
| [ ] | [ID-05](modules/AUTH.md#id-05) | `POST /api/auth/email/verify` | [ ] | [ ] | [ ] |
| [ ] | [ID-06](modules/AUTH.md#id-06) | `POST /api/auth/password/change` | [ ] | [ ] | [ ] |
| [ ] | [ID-07](modules/AUTH.md#id-07) | `POST /api/auth/account/deactivate` | [ ] | [ ] | [ ] |
## IDENTITY_VERIFICATION — [IDENTITY_VERIFICATION.md](modules/IDENTITY_VERIFICATION.md)

| Source | ID | Endpoint | Contract reviewed | Unit/HTTP/Live | DONE |
|---|---|---|---|---|---|
| [ ] | [KYC-01](modules/IDENTITY_VERIFICATION.md#kyc-01) | `POST /api/identity/verification/start` | [ ] | [ ] | [ ] |
| [ ] | [KYC-02](modules/IDENTITY_VERIFICATION.md#kyc-02) | `POST /api/identity/verification/upload-session` | [ ] | [ ] | [ ] |
| [ ] | [KYC-03](modules/IDENTITY_VERIFICATION.md#kyc-03) | `POST /api/identity/verification/submit` | [ ] | [ ] | [ ] |
| [ ] | [KYC-04](modules/IDENTITY_VERIFICATION.md#kyc-04) | `GET /api/identity/verification/status` | [ ] | [ ] | [ ] |
| [ ] | [KYC-05](modules/IDENTITY_VERIFICATION.md#kyc-05) | `POST /api/identity/verification/correction` | [ ] | [ ] | [ ] |
| [ ] | [KYC-06](modules/IDENTITY_VERIFICATION.md#kyc-06) | `GET /api/admin/identity-verifications` | [ ] | [ ] | [ ] |
| [ ] | [KYC-07](modules/IDENTITY_VERIFICATION.md#kyc-07) | `POST /api/admin/identity-verifications/:id/decision` | [ ] | [ ] | [ ] |
## USERS — [USERS.md](modules/USERS.md)

| Source | ID | Endpoint | Contract reviewed | Unit/HTTP/Live | DONE |
|---|---|---|---|---|---|
| [x] | [USR-01](modules/USERS.md#usr-01) | `GET /api/users/me/profile` | Batch GET contract | Unit/HTTP PASS; DB read PASS; Live pending | [ ] |
| [ ] | [USR-02](modules/USERS.md#usr-02) | `PATCH /api/users/me/profile` | [ ] | [ ] | [ ] |
| [ ] | [USR-03](modules/USERS.md#usr-03) | `GET /api/users/me/saved-tutors` | [ ] | [ ] | [ ] |
| [ ] | [USR-04](modules/USERS.md#usr-04) | `PUT /api/users/me/saved-tutors/:tutorId` | [ ] | [ ] | [ ] |
| [ ] | [USR-05](modules/USERS.md#usr-05) | `DELETE /api/users/me/saved-tutors/:tutorId` | [ ] | [ ] | [ ] |
## TUTORS — [TUTORS.md](modules/TUTORS.md)

| Source | ID | Endpoint | Contract reviewed | Unit/HTTP/Live | DONE |
|---|---|---|---|---|---|
| [x] | [TUT-01](modules/TUTORS.md#tut-01) | `GET /api/tutors` | Learner list; active verified approved Tutors; area BLOCKED | Unit/HTTP + local DB PASS; Live pending | [ ] |
| [x] | [TUT-02](modules/TUTORS.md#tut-02) | `GET /api/tutors/:tutorId` | Verified Learner; public detail projection | Unit/HTTP + local DB PASS; Live pending | [ ] |
| [x] | [TUT-03](modules/TUTORS.md#tut-03) | `GET /api/tutors/:tutorId/availability` | Verified Learner; saved future free slots | Unit/HTTP + local DB PASS; Live pending | [ ] |
| [x] | [TUT-04](modules/TUTORS.md#tut-04) | `GET /api/tutors/me/profile` | Batch GET contract | Unit/HTTP PASS; DB read PASS; Live pending | [ ] |
| [x] | [TUT-05](modules/TUTORS.md#tut-05) | `PATCH /api/tutors/me/profile` | Own setup allowed before KYC; protected fields excluded | Unit/HTTP + local DB PASS; Live pending | [ ] |
| [x] | [TUT-06](modules/TUTORS.md#tut-06) | `PUT /api/tutors/me/availability` | Own availability; revisions/saved slots preserved | Unit/HTTP + local DB PASS; Live pending | [ ] |
## REQUESTS — [REQUESTS.md](modules/REQUESTS.md)

| Source | ID | Endpoint | Contract reviewed | Unit/HTTP/Live | DONE |
|---|---|---|---|---|---|
| [x] | [REQ-01](modules/REQUESTS.md#req-01) | `POST /api/requests` | Verified Learner; fixed tuition; required UUIDv4 operationId | Unit/HTTP + local DB PASS; Live pending | [ ] |
| [x] | [REQ-02](modules/REQUESTS.md#req-02) | `GET /api/requests` | Batch GET contract | Unit/HTTP PASS; DB read PASS; Live pending | [ ] |
| [x] | [REQ-03](modules/REQUESTS.md#req-03) | `GET /api/requests/:requestId` | Batch GET contract | Unit/HTTP PASS; DB read PASS; Live pending | [ ] |
| [ ] | [REQ-04](modules/REQUESTS.md#req-04) | `POST /api/requests/:requestId/cancel` | [ ] | [ ] | [ ] |
| [x] | [REQ-05](modules/REQUESTS.md#req-05) | `POST /api/requests/:requestId/accept` | Verified Tutor + participants rechecked in transaction | Unit/HTTP + local DB PASS; Live pending | [ ] |

## Creator-owned Class Tuition — historical snapshot 11/10/2026

Contract: [CLASS_TUITION.md](modules/CLASS_TUITION.md). Source implemented; unit/HTTP/static SQL tests passed. New migration is local only; DB execution/RLS/concurrency/live verification pending. Not Production Ready.

| Source | Endpoint | Verification |
|---|---|---|
| Implemented | `POST /api/tutors/me/offerings` | Unit/HTTP PASS; DB/live pending |
| Implemented | `POST /api/classes` | Unit/HTTP PASS; DB/live pending |
| Implemented | `POST /api/classes/:classId/applications` | Unit/HTTP PASS; DB/live pending |
| Implemented | `POST /api/classes/:classId/applications/:applicationId/accept` | Unit/HTTP PASS; DB/live pending |
| Implemented | `POST /api/commercial-offers` | Unit/HTTP PASS; DB/live pending |
| Implemented | `POST /api/commercial-offers/:offerId/accept` | Unit/HTTP PASS; DB/live pending |
| Updated | Tutor subject POST/PATCH and self profile | No subject tuition; unit/HTTP PASS |
| [ ] | [REQ-06](modules/REQUESTS.md#req-06) | `POST /api/requests/:requestId/reject` | [ ] | [ ] | [ ] |
## SCHEDULING — [SCHEDULING.md](modules/SCHEDULING.md)

| Source | ID | Endpoint | Contract reviewed | Unit/HTTP/Live | DONE |
|---|---|---|---|---|---|
| [x] | [LES-01](modules/SCHEDULING.md#les-01) | `GET /api/lessons` | Batch GET contract | Unit/HTTP PASS; DB read PASS; Live pending | [ ] |
| [x] | [LES-02](modules/SCHEDULING.md#les-02) | `GET /api/lessons/:lessonId` | Batch GET contract | Unit/HTTP PASS; DB read PASS; Live pending | [ ] |
| [ ] | [LES-03](modules/SCHEDULING.md#les-03) | `PATCH /api/lessons/:lessonId/notes` | [ ] | [ ] | [ ] |
| [ ] | [LES-04](modules/SCHEDULING.md#les-04) | `POST /api/lessons/:lessonId/complete` | [ ] | [ ] | [ ] |
| [ ] | [SCH-01](modules/SCHEDULING.md#sch-01) | `POST /api/lessons/:lessonId/cancel` | [ ] | [ ] | [ ] |
| [ ] | [SCH-02](modules/SCHEDULING.md#sch-02) | `POST /api/lessons/:lessonId/reschedule` | [ ] | [ ] | [ ] |
## REVIEWS — [REVIEWS.md](modules/REVIEWS.md)

| Source | ID | Endpoint | Contract reviewed | Unit/HTTP/Live | DONE |
|---|---|---|---|---|---|
| [ ] | [REV-01](modules/REVIEWS.md#rev-01) | `GET /api/tutors/:tutorId/reviews` | [ ] | [ ] | [ ] |
| [ ] | [REV-02](modules/REVIEWS.md#rev-02) | `POST /api/lessons/:lessonId/review` | [ ] | [ ] | [ ] |
## PAYMENTS — [PAYMENTS.md](modules/PAYMENTS.md)

| Source | ID | Endpoint | Contract reviewed | Unit/HTTP/Live | DONE |
|---|---|---|---|---|---|
| [x] | [PAY-01](modules/PAYMENTS.md#pay-01) | `GET /api/wallet/me` | Verified posted-only view; no invented held balance | Unit/HTTP PASS; DB read PASS; Live auth pending | [ ] |
| [x] | [PAY-02](modules/PAYMENTS.md#pay-02) | `GET /api/wallet/me/transactions` | Own posted account legs; decimal strings | Unit/HTTP PASS; DB read PASS; Live auth pending | [ ] |
| [ ] | [PAY-03](modules/PAYMENTS.md#pay-03) | `POST /api/payments/intents` | [ ] | [ ] | [ ] |
| [ ] | [PAY-04](modules/PAYMENTS.md#pay-04) | `POST /api/payments/webhooks/provider` | [ ] | [ ] | [ ] |
| [ ] | [PAY-05](modules/PAYMENTS.md#pay-05) | `POST /api/payout-requests` | [ ] | [ ] | [ ] |
| [ ] | [PAY-06](modules/PAYMENTS.md#pay-06) | `GET /api/payout-requests` | [ ] | [ ] | [ ] |
| [ ] | [PAY-07](modules/PAYMENTS.md#pay-07) | `POST /api/payments/:paymentId/refund-request` | [ ] | [ ] | [ ] |
## MESSAGING — [MESSAGING.md](modules/MESSAGING.md)

| Source | ID | Endpoint | Contract reviewed | Unit/HTTP/Live | DONE |
|---|---|---|---|---|---|
| [ ] | [MSG-01](modules/MESSAGING.md#msg-01) | `GET /api/conversations` | [ ] | [ ] | [ ] |
| [ ] | [MSG-02](modules/MESSAGING.md#msg-02) | `GET /api/conversations/:id/messages` | [ ] | [ ] | [ ] |
| [ ] | [MSG-03](modules/MESSAGING.md#msg-03) | `POST /api/conversations/:id/messages` | [ ] | [ ] | [ ] |
| [x] | [NTF-01](modules/MESSAGING.md#ntf-01) | `GET /api/notifications` | Batch GET contract; read does not mark read | Unit/HTTP PASS; DB read PASS; Live pending | [ ] |
| [ ] | [NTF-02](modules/MESSAGING.md#ntf-02) | `PATCH /api/notifications/:id/read` | [ ] | [ ] | [ ] |
## ADMIN — [ADMIN.md](modules/ADMIN.md)

| Source | ID | Endpoint | Contract reviewed | Unit/HTTP/Live | DONE |
|---|---|---|---|---|---|
| [ ] | [ADM-01](modules/ADMIN.md#adm-01) | `GET /api/admin/users` | [ ] | [ ] | [ ] |
| [ ] | [ADM-02](modules/ADMIN.md#adm-02) | `PATCH /api/admin/users/:id/status` | [ ] | [ ] | [ ] |
| [ ] | [ADM-03](modules/ADMIN.md#adm-03) | `GET /api/admin/tutors/pending` | [ ] | [ ] | [ ] |
| [ ] | [ADM-04](modules/ADMIN.md#adm-04) | `POST /api/admin/tutors/:id/approve` | [ ] | [ ] | [ ] |
| [ ] | [ADM-05](modules/ADMIN.md#adm-05) | `GET /api/admin/reviews` | [ ] | [ ] | [ ] |
| [ ] | [ADM-06](modules/ADMIN.md#adm-06) | `PATCH /api/admin/reviews/:id/moderation` | [ ] | [ ] | [ ] |
| [ ] | [ADM-07](modules/ADMIN.md#adm-07) | `GET /api/admin/issues` | [ ] | [ ] | [ ] |
| [ ] | [ADM-08](modules/ADMIN.md#adm-08) | `POST /api/appeals` | [ ] | [ ] | [ ] |
| [ ] | [ADM-09](modules/ADMIN.md#adm-09) | `POST /api/admin/appeals/:id/decision` | [ ] | [ ] | [ ] |
| [ ] | [ADM-10](modules/ADMIN.md#adm-10) | `GET /api/admin/finance/ledger` | [ ] | [ ] | [ ] |
| [ ] | [ADM-11](modules/ADMIN.md#adm-11) | `GET /api/admin/audit-logs` | [ ] | [ ] | [ ] |
| [ ] | [ADM-12](modules/ADMIN.md#adm-12) | `PATCH /api/admin/settings` | [ ] | [ ] | [ ] |
| [ ] | [ADM-13](modules/ADMIN.md#adm-13) | `GET /api/admin/catalog` | [ ] | [ ] | [ ] |
| [ ] | [ADM-14](modules/ADMIN.md#adm-14) | `PATCH /api/admin/catalog/:type/:id` | [ ] | [ ] | [ ] |
## CATALOG_HEALTH — [CATALOG_HEALTH.md](modules/CATALOG_HEALTH.md)

| Source | ID | Endpoint | Contract reviewed | Unit/HTTP/Live | DONE |
|---|---|---|---|---|---|
| [x] | [CAT-01](modules/CATALOG_HEALTH.md#cat-01) | `GET /api/catalog/disciplines` | [ ] | [ ] | [ ] |
| [x] | [CAT-02](modules/CATALOG_HEALTH.md#cat-02) | `GET /api/catalog/education-levels` | [ ] | [ ] | [ ] |
| [x] | [CAT-03](modules/CATALOG_HEALTH.md#cat-03) | `GET /api/catalog/skill-levels` | [ ] | [ ] | [ ] |
| [x] | [SYS-01](modules/CATALOG_HEALTH.md#sys-01) | `GET /api/health` | [ ] | [ ] | [ ] |
| [x] | [SYS-02](modules/CATALOG_HEALTH.md#sys-02) | `GET /api/health/db` | [ ] | [ ] | [ ] |
| [x] | [SYS-03](modules/CATALOG_HEALTH.md#sys-03) | `GET /api` | [ ] | [ ] | [ ] |

## Checklist hệ thống

- [x] Batch GET 2026-10-10 được lưu trong evidence lịch sử. Core Phase 1/2 2026-10-12 bổ sung provisioning/KYC, profiles/discovery và Classes; chi tiết nguồn/test/DB tại [report](CORE_API_PHASE12_REPORT.md). Area filter vẫn BLOCKED; không đánh dấu global DONE.
- [ ] Ghi commit SHA + kết quả build/lint/test thực tế (không tự động đánh dấu PASS).
- [ ] Chốt các quyết định P0 và rà soát Database V3 migrations/RLS/constraints.
- [ ] Viết DTO + response type + OpenAPI /api docs, contract tests.
- [ ] Unit, HTTP mock, DB integration, browser E2E với staging.
- [ ] Kiểm tra ownership/RBAC, double-booking, CSRF multi-tab, payments/CCCD governance.
- [ ] Review privacy, security, and production deploy before go-live.

## Bằng chứng (điền sau mỗi batch)

| Date | Batch | Commit SHA | Build | Lint | Unit | HTTP/DB | Live | Reviewer |
|---|---|---|---|---|---|---|---|---|
| _YYYY-MM-DD_ | _ID_ | _SHA_ | _pass/fail_ | _pass/fail_ | _pass/fail_ | _pass/fail_ | _pass/fail/NA_ | _Name_ |
| 2026-10-10 | Read-only A/B/C | Uncommitted | PASS | PASS | Unit+HTTP 151 PASS | DB/root 5 PASS | Credentialed live pending | User review pending |

## Read-only batch evidence

Contract, file scope, exact tests and remaining decisions: [READ_ONLY_API_CONTRACTS.md](READ_ONLY_API_CONTRACTS.md).

`npm test`: 12 files / 151 tests passed. `npm run test:e2e`: 2 files / 5 tests passed (read-only DB + root HTTP). Build/lint passed. DB metadata verified the existing posted-only `financial_account_balances` view and `security_invoker=true`; no migration/data writes. HTTP ownership/validation tests mock only external dependencies; DB probes do not provision real sessions. **Live verification pending; not Production Ready.**

## Core API Phase 1/2 — 2026-10-12

[Final report, endpoint inventory and module evidence table](CORE_API_PHASE12_REPORT.md) là snapshot hiện hành cho provisioning, KYC policy, Learner/Tutor profiles, discovery và Classes. Các kết quả 10–11/10 ở trên là lịch sử. Required UUIDv4 `operationId` áp dụng cho class post/offering/request/commercial offer creation. New provisioning/receipt migration đã test local synthetic bằng `tnm_backend`, chưa apply Cloud. Unit/HTTP, local Auth/DB, E2E, typecheck, build và lint đã chạy; Live/real CCCD chưa xác minh. Lint giữ 10 cảnh báo cũ, không có lỗi.
