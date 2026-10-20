> **HISTORICAL EVIDENCE ONLY.** Không giao nhiệm vụ cho agent. Yêu cầu hiện tại và [Bản đặc tả API Google Docs](https://docs.google.com/document/d/1h9N2kzxgzcoaf5Svmetw2VimmRqVKmqkC1hMeK1zu74/edit) ưu tiên. Các gate và trạng thái ở thời điểm kiểm thử bên dưới không đại diện cho kiến trúc nghiệp vụ mới hay chứng nhận Production; tránh hồi sinh D-07 Tutor shared availability.

# P0/P1 — Pre-match Funding, Wallet, Booking & Lesson Workflow

Ngày: 18/10/2026. Phạm vi: implementation trong worktree hiện tại; bảo toàn các thay đổi trước đó. **Chưa kết luận P0 DONE hoặc STAGING READY.** Không Docker, không khởi động API/frontend, không apply migration, không chạy test ghi dữ liệu Cloud và không kết nối Production trong đợt này.

## 1. Nguyên nhân và thay đổi

- Source sơ bộ đã gọi sáu primitive reservation nhưng database chưa có chúng. Truy vấn metadata chỉ đọc trên `TutorNearMe-Staging` (`axluynjbepziayabjlnv`, PostgreSQL 17) xác nhận cả sáu `to_regprocedure(...)` đều `NULL`; migration history kết thúc ở `20261017162146`. Đây là bằng chứng hiện tại, không suy từ báo cáo cũ.
- Escrow sandbox bắt buộc có lesson. Vì vậy tạo bảng reservation riêng trước matching; không chèn escrow không có lesson hoặc nới CHECK constraint cũ.
- Application/chat offer acceptance trước đây nhận body rỗng, chưa thể hiện sự đồng ý giữ toàn bộ học phí. Hai route hiện yêu cầu `{operationId: UUIDv4, paymentConsent: true}`; DTO từ chối trường lạ, amount/owner/status giả, giá trị consent khác boolean `true`.
- Direct request creation vẫn chỉ ghi `pending`, không debit. Learner fund qua lệnh riêng; Tutor accept chỉ kiểm tra hold, không được tự trừ tiền Learner.
- Wallet trước đây chỉ cộng escrow đã gắn lesson. Summary hiện cộng reservation chưa bind vào held bằng BigInt, trong cùng snapshot với available và earnings; reservation đã bind không bị tính hai lần.
- Completion/evidence/dispute trước đây chưa có primitive funded admission. Service và SQL wrapper hiện yêu cầu escrow held/disputed đúng lesson, participant, học phí và posted hold; giữ nguyên điều kiện giờ DB, báo cáo, ảnh, Learner assessment/Admin decision của D-08.
- D-07 có thể tự đóng request thành `schedule_conflict` và hoàn reservation qua trigger. API hủy/từ chối giờ ghi nhận trạng thái terminal đó mà không đổi lịch sử hay refund lần hai.
- Test Auth bổ sung regression từng phát hiện assertion cũ yêu cầu không có `Set-Cookie` khi login bị từ chối. Controller hiện có chủ động xóa cả ba cookie; test đã sửa để bắt buộc cookie rỗng/hết hạn, vẫn kiểm tra `401` và không auto-enroll session. Không thay source Auth để làm test qua.

## 2. API inventory trong phạm vi

`PASS unit/HTTP` dưới đây dùng transaction/identity adapters của test; **không phải PASS PostgreSQL hoặc HTTP Staging**.

| Method / endpoint | Thay đổi / contract | Bằng chứng hiện tại |
|---|---|---|
| POST `/api/requests` | Pending, snapshot creator tuition và toàn bộ lịch; không giữ tiền | PASS unit/HTTP adapter |
| POST `/api/requests/:requestId/fund` | Learner ownership/KYC, UUIDv4 operationId, strict input, CSRF và throttle 20/phút; whole-course reservation | PASS unit/HTTP adapter; DB NOT RUN |
| GET `/api/requests` | Phân trang, ownership trước truy vấn; batch funding summary chỉ cho các ID của trang trong repeatable-read transaction | PASS unit/HTTP adapter |
| GET `/api/requests/:requestId` | Participant-scoped funding summary; không biết ID để đọc tài khoản khác | PASS unit/HTTP adapter |
| POST `/api/requests/:requestId/accept` | Tutor không debit; assert full hold trước confirmed slot đầu tiên, bind sau khi đủ lessons, accepted cuối transaction | PASS unit/HTTP adapter; DB NOT RUN |
| POST `/api/classes/:classId/applications/:applicationId/accept` | Learner consent + receipt; tạo pending request, reserve toàn bộ, confirm/bind/accept cùng transaction | PASS unit/HTTP adapter; DB NOT RUN |
| POST `/api/commercial-offers/:offerId/accept` | Cùng contract consent/receipt và whole-course atomic matching | PASS unit/HTTP adapter; DB NOT RUN |
| POST `/api/requests/:requestId/cancel` | Unpaid không có refund; funded pending được trigger release đúng một lần; terminal replay không viết lại | PASS service ordering/replay; DB refund NOT RUN |
| POST `/api/requests/:requestId/reject` | Tutor participant; release pending reservation trong chính transaction chuyển trạng thái | PASS service adapter; DB NOT RUN |
| GET `/api/wallet/me` | Available từ posted ledger; held gồm reservation chưa bind + held/disputed lesson escrows, không double-count | PASS exact-money/snapshot unit |
| GET `/api/wallet/me/transactions` | Dùng lịch sử posted ledger hiện có; reservation hold/refund là giao dịch có thật sau apply | PASS existing mocked HTTP filters; DB NOT RUN |
| POST `/api/wallet/me/escrows` | Legacy late per-lesson funding bị chặn `409 PRE_MATCH_FUNDING_REQUIRED` sau migration; route deprecated | PASS error mapping/static SQL; DB NOT RUN |
| POST `/api/wallet/me/escrows/:id/settle` | Tutor tự settlement vẫn bị chặn, không bỏ Learner/Admin confirmation | PASS service/static contract; live NOT RUN |
| POST `/api/lessons/:id/evidence/upload-intent` và upload content | Funding admission trước Storage side effect, giữ kiểm tra định dạng/ownership/time/state | PASS service unit; Storage live NOT RUN |
| POST `/api/lessons/:id/completion-submit` và legacy `/complete` | Valid escrow, ended lesson, assigned Tutor, report + ảnh; không tự release | PASS service/static contract; DB NOT RUN |
| POST `/api/lessons/:id/completion-review` | Learner assessment; approval kích hoạt workflow hiện có trong transaction | PASS funded admission/receipt unit; DB settlement NOT RUN |
| POST `/api/lessons/:id/disputes` | Unfunded → `DISPUTE_NOT_ALLOWED`; không tạo financial dispute giả | PASS service unit; SQL state NOT RUN |
| POST `/api/admin/finance/disputes/:id/resolve` | Không mở thêm quyền Admin; workflow wrapper giữ funding/escrow lock trước full release/refund hiện có | Static review; DB/Admin HTTP NOT RUN |

Error contracts đã map: `INSUFFICIENT_BALANCE`, `TUITION_NOT_FUNDED`, `PRE_MATCH_FUNDING_REQUIRED`, `FUNDING_EXPIRED`, `INVALID_REQUEST_STATE`, `REQUEST_ALREADY_MATCHED`, `LESSON_FUNDING_REQUIRED`, `DISPUTE_NOT_ALLOWED`, `FINANCIAL_ELIGIBILITY_REQUIRED`. Lỗi quyền/capability DB không được chữa bằng quyền rộng hoặc fallback ghi tiền.

## 3. Migration mới — CHƯA APPLY

`supabase/migrations/20261018081009_pre_match_tuition_reservations.sql`, tạo bằng CLI `supabase --help` rồi `supabase migration new pre_match_tuition_reservations`; không tự dựng timestamp.

- `tnm_private.request_tuition_reservations`: request PK, participant IDs, immutable fee/count/slot snapshot, amount/currency, posted hold/refund references, deadline và trạng thái reserved/bound/refunded/expired.
- `request_tuition_allocations`: một allocation cho mỗi lesson, một escrow duy nhất, tổng bằng reservation. Existing sandbox escrow CHECK bắt buộc lesson/beneficiary giữ nguyên.
- Sáu primitive yêu cầu: `reserve_request_tuition`, `assert_request_tuition_reserved`, `bind_request_tuition`, `request_tuition_held`, `lesson_workflow_funded`, `expire_request_tuition`; thêm scoped `request_tuition_summary`, `request_tuition_balance` và bounded `expire_request_tuitions` worker primitive.
- Amount lấy từ `class_listing_prices`, snapshot request và mọi slot. Tính tổng bằng PostgreSQL numeric trước kiểm tra BIGINT overflow. Giới hạn 50m/buổi kế thừa sandbox hiện hành; không tự thêm cap 50m cho tổng khóa học.
- Participant user locks theo UUID → Tutor → request → reservation → lesson/escrow → financial accounts. Existing posting boundary khóa tài khoản, kiểm tra posted available đủ rồi ghi hai bút toán cân bằng trong cùng transaction.
- Request ID có một reservation; posting hold/release có idempotency key cố định; cancelled/rejected/schedule_conflict release chỉ khi còn reserved. Bind không tạo ledger debit mới.
- BEFORE guards chặn confirmed slot/lesson/accepted nếu thiếu full reservation. Deferred constraint triggers chặn commit booking thiếu lesson/bind/accepted. Funded slots không được thêm/xóa/sửa snapshot.
- SECURITY DEFINER cố định `search_path=pg_catalog`; internal helpers/legacy renamed functions không có EXECUTE runtime. Runtime chỉ EXECUTE public command boundary cần thiết; bảng mới bật RLS và không cấp SELECT/INSERT/UPDATE/DELETE cho `tnm_backend`, `anon`, `authenticated`.
- Giữ nguyên ledger cũ, không backfill bằng tiền giả cho lesson cũ chưa được tài trợ. Escrow cũ thực sự có full posted hold vẫn được workflow nhận diện.
- Không tự quyết định chính sách hủy sau matching. Refund trực tiếp escrow thuộc reservation đã bind bị chặn; dùng adjudication hợp lệ thay vì giải phóng tiền làm booking mất funding.

### Expiration

Deadline kỹ thuật là giờ bắt đầu slot sớm nhất: matching hiện hành không được xác nhận session đã bắt đầu, nên không thêm TTL tùy ý. Reservation pending quá giờ được hoàn nguyên posted ledger đúng một lần và đánh dấu expired; không tự xác nhận lesson hoặc quyết định tranh chấp.

PaymentsService tự chạy sweep mỗi 60 giây khi môi trường đã vượt guard sandbox Staging hiện có, độc lập với `PAYMENTS_SANDBOX_AUTOPROCESS`. Mỗi batch tối đa 100, không chạy chồng trong cùng process, có transaction timeout và retry lần sau; DB lock/status checks bảo vệ nhiều process. Worker cần API process hoạt động; khi process dừng, queue durable được xử lý sau khởi động. Không thêm cron Cloud hoặc sửa `.env` trong đợt này. Lỗi worker ghi log tổng quát không chứa IDs, SQL hay secret và cần monitoring khi deploy.

## 4. Frontend

- Direct request detail hiển thị số buổi, tổng decimal chính xác, deadline, chưa thanh toán/đã giữ/bound/refunded/expired theo Backend. Checkbox và nút xác nhận riêng, chặn double-click.
- Application comparison và chat invitation hiển thị tổng học phí, yêu cầu đồng ý trước accept, gửi consent và operationId. Giữ ID sau lỗi/timeout để retry; không gửi amount hoặc owner.
- Tutor request actions không cho accept khi response chưa có reserved/bound funding; Backend vẫn quyết định cuối cùng.
- Learner Wallet bỏ nút tạo hold từng lesson sau match; hiển thị held từ API. Tutor earnings/payout không đổi sang dùng tiền fixture.
- Financial errors tiếng Việt có hướng xử lý và requestId. Không DEMO fallback khi API lỗi. Demo mode vẫn độc lập; không sửa hai lỗi test demo ngoài phạm vi.

## 5. Files tạo/sửa trong đợt này

Backend source:

- `apps/api/src/classes/class-management.dto.ts`
- `apps/api/src/classes/classes.controller.ts`
- `apps/api/src/classes/classes.service.ts`
- `apps/api/src/requests/requests.service.ts`
- `apps/api/src/payments/payments.service.ts`
- `apps/api/src/lessons/completion.service.ts`

Tests/contracts/fixture caller:

- `apps/api/src/classes/classes.service.spec.ts`
- `apps/api/src/classes/funding-http.spec.ts` (mới)
- `apps/api/src/lessons/completion.service.spec.ts` (đã tồn tại untracked; bổ sung, không thay thế)
- `apps/api/src/payments/payments-summary.spec.ts` (đã tồn tại untracked; bổ sung)
- `apps/api/src/payments/pre-match-funding.spec.ts` (đã tồn tại untracked; bổ sung)
- `apps/api/src/payments/request-funding-expiry.spec.ts` (mới)
- `apps/api/src/requests/request-funding.spec.ts` (mới)
- `apps/api/test/pre-match-migration.spec.ts` (mới, chỉ kiểm tra SQL source)
- `apps/api/test/pre-match-contract-regression.spec.ts` (mới)
- `apps/api/test/read-test-app.ts`
- `apps/api/test/participant-reads.spec.ts`
- `apps/api/test/backend-driven-lists.http.spec.ts`
- `apps/api/test/class-tuition.http.spec.ts`
- `apps/api/test/core-phases.http.spec.ts`
- `apps/api/test/auth-registry.http.spec.ts`
- `apps/api/test/local-persistent/data.mjs` (chỉ đồng bộ caller fund/consent, không chạy seed)
- `apps/api/test/openapi-responses.mjs`
- `apps/api/test/export-openapi.mjs`
- `apps/api/test/openapi.spec.ts`

Frontend:

- `apps/web/src/api/learner.js`
- `apps/web/src/api/payments.js`
- `apps/web/src/features/domain/LiveDomainContext.jsx`
- `apps/web/src/features/learner/LearnerPages.jsx`
- `apps/web/src/features/learner/LearnerMyClasses.jsx`
- `apps/web/src/features/learner/LearnerWallet.jsx`
- `apps/web/src/features/learner/TutorRequestForm.jsx`
- `apps/web/src/features/chat/CustomOfferCard.jsx`
- `apps/web/src/features/tutor/TutorApiWorkspace.jsx`
- `apps/web/src/features/tutor/TutorDashboard.jsx`
- `apps/web/src/features/tutor/TutorPages.jsx`
- `apps/web/src/features/wallet/RequestFunding.jsx` (mới)
- `apps/web/src/features/wallet/WalletSandboxPanel.jsx`
- `apps/web/tests/pre-match-funding.test.js` (mới)

Migration/tài liệu: migration nêu trên; `docs/api/{USER_APPROVED_RULES.md,API_CHECKLIST.md,PRODUCTION_ENDPOINT_INVENTORY.md,openapi.json,PRE_MATCH_FUNDING_IMPLEMENTATION_REPORT.md}`. Những thay đổi Auth/Super Admin/Tutor/Wallet khác đã có từ đầu phiên được giữ nguyên; không nhận là phần sửa của đợt này.

## 6. Kết quả kiểm thử thực tế

Hai lượt backend cuối chạy trên tập file không trùng nhau: **526 PASS / 0 FAIL trong 24 file**, gồm **7 SQL source checks**. Không cộng các lượt chạy lặp thành số test mới. Lượt chính 20 file: 500 PASS; lượt evidence/wallet/provider validation riêng 4 file: 26 PASS. Sau sửa phân loại expired reservation, 7 SQL checks được chạy lại và PASS (không cộng thêm vào 526).

- Backend build, TypeScript, focused lint: đã chạy thành công; Prisma validate xác nhận schema hiện có hợp lệ (không thực thi migration SQL).
- OpenAPI export: **142 operations / 157 schemas**, không listen và không gọi application initialization/DB hooks. Inventory giữ rõ source presence khác runtime evidence.
- Frontend focused Node suite: **35 PASS / 0 FAIL**. Vite build PASS, còn cảnh báo chunk >500 kB có từ cấu trúc bundle hiện tại.
- Frontend `npm test` lượt cuối do root chạy: **323 PASS / 2 FAIL / 325 tổng**, exit 1. Hai fail ở file không sửa: `adminDomain.test.js:664` (rejection reason) và `marketplaceBidding.test.js:102` (7% expected, thực tế 10%). Không đổi nghiệp vụ demo hoặc xóa test để che lỗi. Sau bổ sung nhãn `REQUEST_ALREADY_MATCHED`, 9 test funding/payment được chạy lại và PASS; build frontend cuối PASS (1,78s).
- SQL static source suite: **7 PASS**; không phải bằng chứng SQL syntax/runtime, grants execution hoặc rollback/concurrency PostgreSQL.
- HTTP unit adapter kiểm tra ownership, role, identity, CSRF/origin, throttle, UUIDv4/unknown fields, consent và input amount/owner/status giả; registry tests dùng mocked SQL/JWT adapters, không phải phiên Auth Staging thật.

Commands đã chạy (PowerShell, lần lượt trong thư mục ghi chú):

```powershell
# apps/api
$fundingTestFiles = @(
  'src/classes/classes.service.spec.ts', 'src/classes/funding-http.spec.ts',
  'src/classes/learner-class-cancellation.service.spec.ts', 'src/payments/payments-summary.spec.ts',
  'src/payments/pre-match-funding.spec.ts', 'src/payments/request-funding-expiry.spec.ts',
  'src/lessons/completion.service.spec.ts', 'src/requests/request-funding.spec.ts',
  'test/pre-match-migration.spec.ts', 'test/pre-match-contract-regression.spec.ts',
  'test/participant-reads.spec.ts', 'test/backend-driven-lists.http.spec.ts',
  'test/class-tuition.http.spec.ts', 'test/core-phases.http.spec.ts',
  'src/auth/auth-admission.guard.spec.ts', 'src/auth/csrf.service.spec.ts', 'src/auth/roles.guard.spec.ts',
  'test/auth-http.security.spec.ts', 'test/auth-registry.http.spec.ts', 'test/openapi.spec.ts'
)
node node_modules/vitest/vitest.mjs run @fundingTestFiles --maxWorkers=1
node node_modules/vitest/vitest.mjs run src/lessons/evidence-image.spec.ts src/wallet/wallet-summary.spec.ts src/payments/sandbox-provider.spec.ts src/payments/payment-validation.spec.ts --maxWorkers=1
node node_modules/typescript/bin/tsc --noEmit --incremental false --pretty false
npm.cmd run build
node test/export-openapi.mjs
node node_modules/prisma/build/index.js validate
node node_modules/oxlint/bin/oxlint --type-aware src/classes/classes.service.ts src/classes/classes.controller.ts src/classes/class-management.dto.ts src/payments/payments.service.ts src/lessons/completion.service.ts src/requests/requests.service.ts src/payments/request-funding-expiry.spec.ts src/requests/request-funding.spec.ts test/pre-match-contract-regression.spec.ts test/auth-registry.http.spec.ts
node --check test/local-persistent/data.mjs

# apps/web
node --test tests/pre-match-funding.test.js tests/payments-api.test.js tests/learner-api.test.js tests/invitations-api.test.js tests/chatCommerce.test.js tests/tutor-api-adapters.test.js tests/tutor-route-loaders.test.js
npm.cmd test
npm.cmd run build
```

Các command trên được gọi đúng dependency order khi kiểm tra OpenAPI: build → export → OpenAPI test. Một lần TypeScript phát hiện test callback tự tham chiếu kiểu `tx`; đã sửa tên tham số và chạy lại PASS. Hai cảnh báo lint DTO spread đã sửa thành field list tường minh; lượt scoped lint cuối exit 0, không warning. `git diff --check` phạm vi thay đổi exit 0. Generated `tsconfig.build.tsbuildinfo` sạch lúc bắt đầu đã được trả về nội dung ban đầu sau build, không chạm phần sửa của người dùng.

### NOT RUN / BLOCKED

- Apply/rollback/failure injection migration trên PostgreSQL thật: **NOT RUN**, chưa có môi trường test được duyệt cho schema mới.
- Restricted-role runtime funding, ledger reconciliation, exact-balance/insufficient/concurrent spending, cancel-vs-accept, expiry-vs-accept và settle-vs-dispute trên DB thật: **NOT RUN**.
- HTTP Staging mutation/auth login, Storage upload thật, browser/E2E: **NOT RUN**. Không sử dụng kết quả các đợt Staging cũ để đánh dấu workflow mới PASS.
- Các disposable/persistent DB integration suites cũ còn dùng pre-funding acceptance fixture; ngoài caller local seed đã đồng bộ, các suite này cần được nâng cấp fixture funding/allowlist trước khi chạy lại. Không nới sandbox allowlist, RLS hoặc dùng superuser để làm chúng qua.

Metadata read-only Staging đã xác minh thêm: `financial_accounts`, `ledger_transactions`, `ledger_entries` đều RLS ON; `anon`/`authenticated` không có SELECT bảng; `tnm_backend` không có INSERT/UPDATE trực tiếp. Đây là baseline metadata của bảng hiện có, **không** chứng minh quyền của functions/objects mới chưa apply.

## 7. Deploy Staging an toàn — chỉ sau phê duyệt

1. Đối chiếu lại đúng project `axluynjbepziayabjlnv`, migration history và schema/functions/grants/trigger drift. Xác nhận chỉ migration mới ở trên được chọn; không dùng push để áp dụng mọi migration đang chờ.
2. Tạm dừng booking/financial mutation và background jobs trong cửa sổ deploy. Tạo backup/snapshot đầy đủ và kiểm chứng quyền/phương án restore trước thay đổi; chưa xác minh backup thì **STOP**.
3. Trên PostgreSQL test tương đương đã được duyệt, chạy migration và late-failure rollback tests, restricted `tnm_backend` HTTP/SQL negative tests, toàn bộ concurrency và ledger reconciliation; chưa PASS thì không apply Staging.
4. Sau chấp thuận riêng, áp dụng chính xác file migration trong transaction lên Staging. Không áp dụng Production. Nếu migration lỗi, rollback transaction; không force/repair history tùy tiện.
5. Deploy backend+frontend cùng contract consent/funding; không bật backend mới trước schema vì missing capabilities phải fail closed. Worker expiry tự chạy trong API sandbox Staging, không cần flag mới. Provider auto-delivery giữ cấu hình hiện có.
6. Kiểm tra functions tồn tại, internal EXECUTE đã revoke, table grants/RLS, receipt kinds, triggers/deferred guards. Sau đó chỉ dùng hai account fixture được phép và namespace test để kiểm tra đủ/thiếu/đúng bằng tiền, replay, hai fund cùng ví, cancel-vs-accept, partial-bind rollback, expiry, completion/evidence/confirmation/dispute và ledger zero-sum.
7. Đối soát: reservation reserved chưa bind + held/disputed lesson allocations; tổng mỗi request bằng fee×sessions; một hold và tối đa một terminal refund mỗi reservation; mỗi lesson một escrow; release/refund không cùng xảy ra; posted transactions cân bằng; không có posted debit lần hai khi bind.
8. Nếu hậu kiểm lỗi: khóa mutation/worker, giữ nguyên reservation/ledger/audit, roll forward sửa có review. Không DROP bảng/history hoặc khôi phục bằng sửa balance. Restore chỉ từ backup đã thử và sau khi đối soát mọi giao dịch phát sinh trong cửa sổ deploy.

Không thay `.env`, không lưu/in secret. Không mở provider tiền thật, không đổi chính sách hủy matched lesson, partial refund, compensation, response-expiry dispute hoặc Production payout.

Tham khảo CLI/function security: [Supabase migration new](https://supabase.com/docs/reference/cli/supabase-migration-new), [Database functions](https://supabase.com/docs/guides/database/functions). Tài liệu không thay thế runtime verification của migration này.