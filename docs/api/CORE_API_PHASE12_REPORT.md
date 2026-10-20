> **HISTORICAL SNAPSHOT — không phải prompt Codex hay quy tắc hiện hành.** Yêu cầu người dùng và [Bản đặc tả API Google Docs](https://docs.google.com/document/d/1h9N2kzxgzcoaf5Svmetw2VimmRqVKmqkC1hMeK1zu74/edit) luôn ưu tiên. Mô hình lịch rảnh chung D-07 và các mô tả hoàn tất/giải ngân cũ đã bị thay thế; PASS/DONE/blocked/counts ở dưới chỉ áp dụng tại thời điểm báo cáo, không chứng minh trạng thái hiện tại.

# Core API V1 — Phase 1 & Phase 2 handoff

Ngày: 2026-10-12. Baseline commit: `6611e635b103fbba8415bf6b2ba251d7b55d7e85`; thay đổi chưa commit.

## Kết quả và phạm vi

Triển khai phần Core API được user cho phép trong `codextask.txt`: provisioning Learner/Tutor, KYC authorization theo nghiệp vụ, hồ sơ, discovery, Classes và relationship mutations liên quan. Đây là ngoại lệ backend được yêu cầu trực tiếp; frontend/mobile vẫn giữ prototype hiện hành. Không mở rộng payments, payout, chat, recovery hay quy trình duyệt Tutor.

Nguồn và unit/HTTP đã kiểm thử; migration và luồng Auth/DB được kiểm thử trong Docker biệt lập bằng dữ liệu synthetic và runtime `tnm_backend`. Không có bằng chứng Cloud/live/CCCD thật. Lọc khu vực giữ **BLOCKED**, không thêm field mới, theo câu trả lời cuối của user.

## Contract đã tích hợp

### Provisioning và Auth

- `POST /api/auth/register/learner` và `POST /api/auth/register/tutor`: body chỉ `{ displayName }`, trả HTTP 200 `{ user: { id, role }, identityVerificationRequired }`.
- Caller đã có tài khoản Supabase Auth; JWT hợp lệ và session registry đã admission còn hoạt động. Backend tạo application profile sau Auth, không cung cấp password signup wrapper và không cho tự đăng ký Admin.
- `GET /api/auth/register/csrf` cấp nonce cho phiên cookie trước application profile. Guard provisioning dùng principal staged đã xác thực; origin/session/CSRF và native Bearer restrictions vẫn áp dụng.
- Owner lấy từ JWT. Chỉ copy email/phone hiện diện và được xác nhận trong Auth truth vào lần tạo ban đầu; không lấy role/KYC/owner từ body, không tự điền contact provider thiếu.
- Khóa barrier AUTH-02 và owner trong transaction; kiểm tra lại registry/revocation/expiry trước và sau ghi. Cùng role retry trả cùng user, sửa profile bị thiếu và giữ tên/contact/KYC hiện có. Khác role hoặc account/profile conflict trả 409; thất bại transaction rollback toàn bộ.
- Không viết lại login/logout/JWT hoặc cấp runtime quyền đọc rộng `auth.users`.

### KYC policy

Nguồn là `public.users.identity_verification_status`. Chỉ `verified` được qua nghiệp vụ cần KYC. `unverified`, `pending`, `rejected` trả 403 với `code: IDENTITY_VERIFICATION_REQUIRED`; phiên thiếu/không hợp lệ trả 401 trước policy.

| Nghiệp vụ | KYC |
|---|---|
| Login, profile của mình, Tutor subjects/availability setup, list Tutors/classes, wallet reads, Identity start/status | Không có global KYC gate |
| Learner xem Tutor detail/availability | Verified Learner |
| Learner hoặc Tutor tạo lớp | Verified actor |
| Tutor apply/accept request, Learner gửi request/accept application/offer, Tutor gửi commercial offer | Verified actor và kiểm tra participant theo transaction contract |

Guard opt-in đọc status/role hiện hành. Mutations quan trọng khóa và kiểm tra lại active status, role, exact KYC trong transaction; không dựa riêng vào snapshot đầu request. Không thêm API ngân hàng trong batch này.

### Hồ sơ và discovery

- Learner `GET/PATCH /api/learners/me/profile`: ownership từ principal; `accountType: learner|parent` là nhãn profile, role vẫn là `learner`, không có role Parent hay guardian subsystem.
- Tutor `GET/PATCH /api/tutors/me/profile`, subjects CRUD và `GET/PUT /api/tutors/me/availability`: setup được phép trước KYC; kiểm tra role/status dưới khóa khi ghi. Không ghi approval/KYC/financial state qua DTO.
- DOB đã được trích xuất chuyển qua correction workflow; không direct overwrite. Thay session duration phải tương thích saved available slots; không sửa booked/history snapshots.
- `GET /api/tutors`: chỉ Learner đã đăng nhập, không cần KYC. `GET /api/tutors/:tutorId` và `GET /api/tutors/:tutorId/availability`: verified Learner.
- Chỉ hiển thị Tutor active + verified + approved. List projection tối thiểu; không bio/teaching approach, email, phone, địa chỉ riêng, legal name hoặc DOB. Detail có các field giảng dạy công khai theo contract.
- Query `q` tìm display name; `subjectId`, `disciplineId`, `educationLevelId`, `format` và bounded pagination/order. Không dùng bio làm đường suy đoán detail qua search.
- Học phí lấy từ immutable `class_listing_prices`, serialize decimal string. Availability chỉ trả slot tương lai còn available và loại confirmed overlaps.
- **Area filter BLOCKED**: V3 không có nguồn khu vực công khai; không dùng private address/coordinates và không thêm field thay thế.

### Classes và idempotency

- `POST /api/classes`: role từ principal chọn strict DTO. Learner tạo `class_posts` theo `CreateClassDto`; Tutor tạo `tutor_offerings` theo `CreateOfferingDto` và dùng lịch rảnh đã lưu. Giữ `POST /api/tutors/me/offerings` làm route Tutor hiện có.
- Bốn creation DTO (class post, offering, request, commercial offer) **bắt buộc UUIDv4 `operationId`**. Missing/null/invalid trả 400 trước transaction/SQL. Callers mới phải gửi key này; không tìm thấy frontend/mobile caller thật để chuyển đổi trong scope.
- Receipt scope theo actor + key. Advisory lock, hash payload deep key-sorted (giữ array order, bỏ operationId), receipt và business write cùng transaction. Cùng kind/payload replay trả response ban đầu sau KYC/role recheck; khác kind/payload trả 409.
- Apply/accept giữ natural relationship idempotency hiện có. Khóa participant users theo thứ tự xác định trước Tutor/class/relation; giữ ownership, selected saved slots, overlap exclusion và lịch/học phí snapshot.
- Creator đặt giá cố định; canonical price từ `class_listing_prices`. Không profile tuition fallback, negotiation, counter-offer hay sửa ngầm snapshot.
- `GET /api/classes` và `GET /api/classes/:classId`: Learner đọc lớp của mình; Tutor đọc open approved chưa hết hạn, creator còn active. Không expose địa chỉ/contact owner.

## Endpoint inventory và evidence

U/H = unit hoặc HTTP mock; DB = test synthetic local qua runtime role thật. Không có Live test cho các endpoint dưới đây.

| Endpoint | Source | Unit/HTTP | DB evidence | Còn thiếu |
|---|---|---|---|---|
| POST auth/register/learner, tutor | SOURCE COMPLETE | PASS | Concurrent registration, profile repair, rollback, grants/RLS PASS | Cloud/live |
| GET auth/register/csrf | SOURCE COMPLETE | HTTP/CSRF PASS | Preprofile cookie nonce/session + required CSRF/origin + registration/auth-me PASS | Live/browser journey |
| KYC guard/policy | SOURCE COMPLETE | State/RBAC/negative matrix PASS | Unverified safe setup + denied teaching/detail; active verified mutations PASS | Provider thật |
| GET/PATCH learners/me/profile | SOURCE COMPLETE | PASS | Own profile/private ownership/parent label PASS | Cloud/live |
| GET/PATCH tutors/me/profile | SOURCE COMPLETE | PASS | Setup, correction, protected state PASS | Cloud/live |
| Subjects POST/PATCH/DELETE; availability GET/PUT | SOURCE COMPLETE | PASS | Setup + saved-slot/trigger path PASS | Cloud/live |
| GET tutors, tutors/:id | SOURCE COMPLETE | PASS | Public projection, KYC, canonical price PASS | Cloud/live |
| GET tutors/:id/availability | SOURCE COMPLETE | PASS | Availability before/after booking checked in final local harness | Cloud/live |
| GET classes, classes/:id | SOURCE COMPLETE | HTTP matrix + actual local HTTP | DB list/detail owner, other-owner denial, Tutor moderation visibility and price PASS | Cloud/live |
| POST classes; tutors/me/offerings | SOURCE COMPLETE | PASS | Learner/Tutor mapping, concurrent receipt, immutable price PASS | Cloud/live |
| POST classes/:id/applications; applications/:id/accept | SOURCE COMPLETE | PASS | Ownership, acceptance replay, scheduling triggers PASS | Cloud/live |
| POST requests; requests/:id/accept | SOURCE COMPLETE | PASS | Fixed price/full saved-slot set/snapshots/ownership PASS | Cloud/live |
| POST commercial-offers; commercial-offers/:id/accept | SOURCE COMPLETE | PASS | Creation/acceptance under runtime grants PASS | Cloud/live |
| Area filter | BLOCKED | N/A | N/A | Public-area contract; user chose no new field |

## Database change

New additive migration: [20261011220316_core_api_v1_provisioning_profiles.sql](../../supabase/migrations/20261011220316_core_api_v1_provisioning_profiles.sql).

- Minimal column INSERT grants + strict initial learner/tutor/unverified RLS; normal profile update grants only. Runtime cannot insert Admin/verified identity.
- Private fixed-search-path security-definer boolean contact proof against Auth truth under lock; no broad Auth SELECT grant. Updated validation trigger retains verified legal-identity/document protections.
- Internal `core_api_mutation_receipts`: forced RLS, actor FK/operation kind/hash/JSON constraints, backend SELECT/column INSERT only, no receipt UPDATE/DELETE or client access.
- Internal tables use raw SQL, as existing AUTH02 registries do; no Prisma domain schema rewrite.
- Every current migration applied verbatim and hashed in disposable Docker PostgreSQL 17 / GoTrue v2.197.0. Actual application runtime used `tnm_backend`, without superuser/BYPASSRLS/ownership/membership. Test admin role used only to prepare synthetic fixtures and verify assertions.
- **NOT APPLIED TO CLOUD**. Review/apply migrations in an approved rollout before enabling these APIs there; Cloud runtime settings/grants remain unverified.

## Verification executed

| Check | Result | Meaning |
|---|---|---|
| `node node_modules/vitest/vitest.mjs run --pool=threads --maxWorkers=2` | 41 files / **722 PASS**, 2 opt-in files /73 skipped | Unit + HTTP + static tests; opt-in skips covered by the dedicated local harness |
| `node test/auth02-local.mjs` | 6 suites, two dependent waves / **104 PASS** (93 +11) | Includes 73 actual Auth/DB integration tests +31 other tests; not 104 pure DB tests |
| Local harness E2E config | 2 files / **5 PASS** | 3 real read-only runtime DB checks +2 mocked root HTTP checks |
| Final provisioning specs after lint fix | 2 files /43 PASS | Additional focused rerun; overlaps full-suite count |
| TypeScript `tsc --noEmit --incremental false` | PASS | Actual integrated source |
| `npm run build` | PASS | Build output generated locally |
| `npm run lint` | PASS, 10 existing warnings | Unbound-method warnings in unchanged learners-profile HTTP test; zero errors |
| `git diff --check` | PASS | Whitespace check |
| Protected-file SHA256 comparison | PASS | Initial dirty Identity/Regula/mobile/docs files unchanged |

Do not add these overlapping suite totals as unique coverage. AUTH-02 admission/revocation/local Auth regression, class tuition persistence and IDV-01 persistence ran in the isolated harness. Synthetic verified fixtures exist only locally; no Cloud fake verification or real personal data.

A late harness run exposed nondeterministic suite order: tuition persistence expected committed fixtures created by the backend journey. The harness now runs the backend/Auth/identity suites first, then tuition persistence, then E2E; no production guard or fixture expectation was weakened.

Harness supports optional `AUTH02_TEST_NETWORK_SUBNET` because existing Docker pools were exhausted. Only new labeled test containers are stopped; existing containers/data are untouched and stopped resources retained. Final run: `auth02-disposable-6f956c56`, subnet `172.16.255.96/28`: 93 +11 PASS, then 5 E2E PASS, including preprofile cookie CSRF and class-detail ownership/moderation assertions. Earlier availability run `auth02-disposable-31190c6e` also passed.

## Agent routing, ownership và review

| Task | Spawn configuration | Scope/result |
|---|---|---|
| Explorer, test matrix | gpt-6-luna / high | Read-only inventory/contract/test handoff |
| Provisioning, KYC policy | gpt-6.1-sol / high | Separate snapshots; root adapted existing compatible main implementation without merging duplicate modules. Provisioning follow-up quota failure handled by root |
| Learner + Tutor profiles | gpt-6.1-sol / medium | Owned profiles/DTO/tests; reviewed and merged sequentially |
| Discovery | gpt-6.1-sol / high | Visibility/privacy/security scope; owned discovery/tests |
| Classes | gpt-6.1-sol / high | Owned class/DTO/tests; follow-up made all creation keys mandatory |
| QA | gpt-6-luna / high | Read-only; optional-key gap found and fixed, follow-up resolved |
| Independent security review | gpt-6.1-sol / high | Read-only; expiry/stale-contact findings fixed; final no confirmed new P1/P2 in reviewed source |
| Final documentation | gpt-6-luna / high | Exclusive module/rules/mapping documentation files |
| Root | Inherited session model | Shared guards/modules/migration/bootstrap/integration/report; model not changed globally |

These are actual spawn configurations; root runtime model introspection is unavailable. Maximum three concurrent child agents plus root because tool capacity is four total. Git worktree creation was permission-denied; used exclusive filesystem snapshots under the Codex local workspace instead. Root integrated patches sequentially after target diff/hash checks. External tool writes triggered a pause/rebaseline; user confirmed writers stopped. No blind overwrite, reset, stash or deletion of dirty work.

## Final module table

| Module | Planned | Implemented | Unit | HTTP | DB | Live | Status |
|---|---|---|---|---|---|---|---|
| Auth provisioning | Yes | Yes | PASS | PASS | PASS local including preprofile cookie | Not run | SOURCE COMPLETE / TEST VERIFIED / DB VERIFIED (scope) |
| KYC authorization | Yes | Yes | PASS | PASS | PASS local | Not run | SOURCE COMPLETE / TEST VERIFIED / DB VERIFIED |
| Learner profile | Yes | Yes | PASS | PASS | PASS local | Not run | SOURCE COMPLETE / TEST VERIFIED / DB VERIFIED |
| Tutor profile/setup | Yes | Yes | PASS | PASS | PASS local | Not run | SOURCE COMPLETE / TEST VERIFIED / DB VERIFIED |
| Tutor discovery | Yes | Yes except area | PASS | PASS | PASS local list/detail/availability | Not run | TEST VERIFIED / DB VERIFIED; area BLOCKED |
| Classes + relationships | Yes | Yes | PASS | PASS incl. real reads | PASS local mutations/list/detail | Not run | SOURCE COMPLETE / TEST VERIFIED / DB VERIFIED (local) |
| Area filter | Yes | No by user decision | N/A | N/A | N/A | N/A | BLOCKED |
| Real CCCD/provider verification | Outside implementation scope | Preserved | Existing regression only | Existing regression only | Synthetic fixtures only | Not run | BLOCKED for real-provider acceptance |

No global DONE or PRODUCTION-READY claim. No main commit, push, deployment or Cloud migration. Frontend/mobile/Regula/provider evidence and protected dirty documentation remain unchanged.