> **HISTORICAL EVIDENCE ONLY.** Không giao nhiệm vụ cho agent. Yêu cầu hiện tại và [Bản đặc tả API Google Docs](https://docs.google.com/document/d/1h9N2kzxgzcoaf5Svmetw2VimmRqVKmqkC1hMeK1zu74/edit) ưu tiên. Các gate và trạng thái ở thời điểm kiểm thử bên dưới không đại diện cho kiến trúc nghiệp vụ mới hay chứng nhận Production; tránh hồi sinh D-07 Tutor shared availability.

# Admin / Wallet — implementation and Staging evidence, 17/10/2026

**Chưa đạt tiêu chí hoàn tất/production-ready.** Đã triển khai source và kết nối giao diện Admin ở API mode. HTTP thật với tài khoản role `admin` trên Staging: **25 PASS, 10 BLOCKED, 0 FAIL** trong 35 kiểm tra. Trong 10 BLOCKED có 8 request thật trả 503 và 2 request chi tiết không gọi được vì danh sách cha bị chặn. Không coi source, OpenAPI hoặc unit test là bằng chứng endpoint chạy trên Staging.

Môi trường: backend có sẵn `http://127.0.0.1:3000`, frontend origin `http://127.0.0.1:5173`, Supabase `axluynjbepziayabjlnv`. Không khởi động Docker/container/server, không chạy full suite/build, không cài dependency, không sửa Production, không áp dụng migration/grants/RLS trên Cloud. Chỉ login/logout và các request đọc hoặc request mutation bị validation/CSRF từ chối; không thay trạng thái người dùng hay tạo giao dịch tiền.

## Nguyên nhân có bằng chứng

1. `LiveDomainContext.commonData()` từng gọi `/api/wallet/me` cho mọi đường dẫn kết thúc bằng `/dashboard`, bao gồm `/admin/dashboard`. Wallet chỉ cho `learner,tutor`; `RolesGuard` trả `403 Insufficient permissions` là đúng. Đã chặn nhánh tải Learner/Tutor và chat đối với Admin. Không mở rộng quyền Wallet hoặc Super Admin.
2. Không tìm được log gắn chính xác request ID cũ `c9e8a728-9cb0-4052-a237-3b48373f933d`; vì vậy không khẳng định request cũ chắc chắn là Wallet. Lỗi gọi Wallet được xác nhận từ source; HTTP mới xác nhận Admin gọi Wallet thực sự nhận 403.
3. Dashboard/Tutors/Identity/Reports/Finance ban đầu có khung controller/service; giao diện Admin dùng domain DEMO thay vì hợp đồng API riêng. Đã thêm truy vấn thật, DTO, response contracts, phân trang và nhánh API mode riêng; không lấy DEMO làm fallback khi API lỗi.
4. Kết nối SQL chỉ đọc bằng chính `tnm_backend` trên Staging xác nhận: thiếu SELECT trên các cột Identity như `document_type`, `verification_method`, `uploaded_at`, `verified_at`, `rejection_reason`, `created_at`; thiếu SELECT trên Issues/Payouts/Appeals. Các hàm mới `admin_audit_history`, `admin_review_tutor`, `admin_reject_identity`, `admin_update_report` chưa tồn tại. `admin_set_user_status` đã tồn tại. Đây là các capability chưa triển khai, không chữa bằng dùng postgres/service-role hay cấp quyền tùy tiện.
5. Wallet history trước đây phân trang ledger entries, trong khi một transaction có thể có nhiều entry cùng tài khoản. Đã tổng hợp theo transaction/currency **trước** phân trang; tiền trả về decimal string, chỉ lấy posted ledger và owner từ principal.
6. Schema hiện tại không đủ phân bổ các tài khoản escrow/payout toàn cục thành số dư held/pending của từng người. Response giữ available ledger hiện hữu và trả held/pending `null` kèm mô tả khả năng dữ liệu; không hiển thị số 0 giả.

## API inventory trong phạm vi

`PASS` dưới đây chỉ dành cho HTTP thật; `BLOCKED` ghi rõ gate. Các mutation nghiệp vụ chưa được gọi với dữ liệu hợp lệ vì chưa có bản ghi được xác nhận dành riêng cho thử nghiệm. `/api` là prefix của tất cả các route trong bảng.

| Method | Endpoint | Chức năng / Role | Trước | Sau trong source | HTTP Staging thực tế |
|---|---|---|---|---|---|
| GET | `/admin/dashboard` | Counts + đăng ký 6 tháng UTC / admin | Khung | Truy vấn DB trong transaction, không số giả | BLOCKED: 503 capability DB |
| GET | `/admin/users` | Tìm/lọc/phân trang Learner/Tutor / admin | Đã có | Giữ select an toàn và giới hạn role | PASS: 200; 400 role/limit sai; 401 thiếu session |
| GET | `/admin/users/{id}` | Chi tiết người dùng / admin | Đã có | Giữ loại trừ Admin/Super Admin | PASS: 200; 400 UUID sai |
| PATCH | `/admin/users/{id}/status` | Khóa/mở tài khoản, reason, audit / admin | Đã có | Thêm operationId tùy chọn để tương thích client cũ; receipt atomic khi có key | PASS negative: 400 body sai, 403 thiếu CSRF. Positive BLOCKED: thiếu fixture |
| GET | `/admin/users/{id}/history` | Lịch sử an toàn, phân trang / admin | Thiếu | Hàm đọc audit chọn lọc, không raw metadata | BLOCKED: 503 thiếu hàm |
| GET | `/admin/tutors` | Lọc moderation/name, phân trang / admin | Khung | Select nghề nghiệp + trạng thái tài khoản/KYC | PASS: 200 |
| GET | `/admin/tutors/{id}` | Chi tiết Tutor / admin | Thiếu | Không trả giấy tờ hoặc giá profile cũ | PASS: 200 |
| GET | `/admin/tutors/{id}/history` | Lịch sử xét duyệt / admin | Thiếu | Audit phân trang | BLOCKED: 503 thiếu hàm |
| PATCH | `/admin/tutors/{id}/moderation` | Pending → approved/rejected / admin | Thiếu | Reason/key, row locks, receipt; approve chỉ active+verified, KYC độc lập | BLOCKED: migration + fixture; chưa gọi mutation hợp lệ |
| GET | `/admin/identity` | Danh sách metadata KYC / admin | Khung | Chỉ đối tượng learner/tutor, không storage/CCCD/biometrics | BLOCKED: 503 thiếu SELECT cột |
| GET | `/admin/identity/{id}` | Metadata hồ sơ / admin | Thiếu | Select tối thiểu, giới hạn vai trò đối tượng | BLOCKED: danh sách cha lỗi; chưa gọi detail |
| GET | `/admin/identity/{id}/history` | Lịch sử xử lý / admin | Thiếu | Kiểm tra phạm vi detail trước khi đọc audit | BLOCKED: migration, chưa gọi |
| POST | `/admin/identity/{id}/approve` | Phê duyệt danh tính / admin | Thiếu | Fail-closed 503 KYC_PROVIDER_EVIDENCE_REQUIRED khi đọc được target; không ghi verified | BLOCKED: contract provider/reviewer/governance; chưa gọi |
| POST | `/admin/identity/{id}/reject` | Từ chối hồ sơ pending / admin | Thiếu | Pending document+user, locks, audit/reason/idempotency | BLOCKED: migration + fixture; chưa gọi |
| GET | `/admin/reports` | Tìm/lọc status/priority, phân trang / admin | Khung | Truy vấn trước phân trang | BLOCKED: 503 thiếu SELECT |
| GET | `/admin/reports/{id}` | Chi tiết sự cố / admin | Thiếu | Chỉ field vận hành, không private notes | BLOCKED: danh sách cha lỗi; chưa gọi detail |
| GET | `/admin/reports/{id}/history` | Lịch sử sự cố / admin | Thiếu | Audit phân trang | BLOCKED: migration, chưa gọi |
| PATCH | `/admin/reports/{id}/status` | Nhận/giải quyết/đóng, giao active Admin / admin | Thiếu | Expected state, reason, operationId, locks, audit | BLOCKED: migration + fixture; chưa gọi |
| GET | `/admin/finance` | Tổng hợp posted balances và đối soát / admin | Khung | Số tiền string, phát hiện tổng entry lệch 0/thiếu đối ứng | PASS: 200; không chứng minh mọi invariant DB |
| GET | `/admin/finance/transactions` | Lịch sử sổ cái / admin | Thiếu | Page/status/type/currency/date/order | PASS: 200 |
| GET | `/admin/finance/transactions/{id}` | Chi tiết transaction / admin | Thiếu | Không metadata/provider secrets | PASS: 200 |
| GET | `/admin/finance/transactions/{id}/entries` | Bút toán transaction / admin | Thiếu | Phân trang, amount string, loại tài khoản/currency/owner ID | PASS: 200 |
| GET | `/admin/finance/escrows` | Theo dõi escrow / admin | Thiếu | Read-only, lọc status/ngày, amount string | PASS: 200 |
| GET | `/admin/finance/payouts` | Theo dõi payout / admin | Thiếu | Read-only, không bank details/provider reference | BLOCKED: 503 thiếu SELECT |
| GET | `/admin/classes` | Danh sách lớp / admin | Thiếu | Read-only, bounded, dùng learner_id đúng schema | PASS: 200 |
| GET | `/admin/reviews` | Danh sách đánh giá / admin | Thiếu | Read-only, bounded | PASS: 200 |
| GET | `/admin/appeals` | Danh sách kháng cáo / admin | Thiếu | Chỉ metadata, không evidence | BLOCKED: 503 thiếu SELECT |
| GET | `/admin/audit` | Audit các loại bản ghi được quản lý / admin | Thiếu | Hàm chọn lọc, không cấp SELECT toàn audit_logs | BLOCKED: 503 thiếu hàm |
| GET | `/wallet/me` | Ví của principal / learner,tutor | Đã có | Giữ posted available, held/pending chưa xác định trả null | PASS negative: Admin nhận 403. Positive BLOCKED: thiếu tài khoản Learner/Tutor được cấp |
| GET | `/wallet/me/transactions` | Transaction của principal / learner,tutor | Đã có | SUM trước page, chính xác tiền/ownership, giữ income summary | PASS negative: Admin nhận 403. Positive BLOCKED: thiếu tài khoản Learner/Tutor được cấp |
| GET | `/super-admin/admins` | Directory Admin / super_admin | Đã có | Không đổi | PASS negative: Admin nhận 403. Positive BLOCKED: chưa có tài khoản super_admin được cấp |
| POST | `/super-admin/admins` | Tạo Admin / super_admin | Đã có | Không đổi; không mở cho admin | NOT RUN: không tài khoản/phạm vi mutation test |
| PATCH | `/super-admin/admins/{id}/lock` | Khóa Admin / super_admin | Đã có | Không đổi | NOT RUN |
| PATCH | `/super-admin/admins/{id}/unlock` | Mở khóa Admin / super_admin | Đã có | Không đổi | NOT RUN |

Inventory đầy đủ từ metadata source: [114 operations](PRODUCTION_ENDPOINT_INVENTORY.md), [OpenAPI](openapi.json). Các module Auth/Users/Identity/Core/Chat/Notifications được giữ nguyên trong đợt Admin này, trừ thay đổi Wallet nêu trên; không gắn PASS Staging cho các operation chưa gọi. Auth được smoke đúng login, CSRF, me, profile, logout; không kiểm tra lại recovery/refresh/session expiry trong run này.

## Frontend → Backend

| Màn hình | API thật | Thay đổi |
|---|---|---|
| `/admin/dashboard` | `/admin/dashboard` | Không gọi Wallet/Conversations của Learner/Tutor; counts/tháng từ DB; lỗi thật có requestId |
| `/admin/users` | `/admin/users`, detail, history, status | Search/status/page server; khóa/mở chỉ sau xác nhận backend |
| `/admin/tutors` | `/admin/tutors`, detail/history/moderation; `/admin/users/{user_id}/status` | Xét duyệt và khóa account tách riêng; không dùng profile ID làm user ID |
| `/admin/identity` | `/admin/identity`, detail/history/reject | Route và menu riêng; approval/private evidence ghi BLOCKED |
| `/admin/issues` | `/admin/reports`, detail/history/status | Trạng thái schema, reason và operationId; không gọi API Learner/Tutor |
| `/admin/finance` | Finance summary/transactions/detail/entries/escrows/payouts | Read-only, exact money, phân trang history/entries, không nút chuyển tiền thật |
| `/admin/classes`, `/admin/reviews`, `/admin/appeals`, `/admin/logs` | Các API đọc Admin tương ứng | Một trang mỗi lần, không giả mutation chưa có contract |
| `/admin/subjects`, `/admin/settings` | Không mutation chưa được duyệt | API mode báo giới hạn rõ ràng; không dùng DEMO fallback |
| Wallet Learner/Tutor hiện hữu | `/wallet/me`, `/wallet/me/transactions` | Success envelope giữ tương thích; chưa kiểm chứng HTTP bằng learner/tutor |

DEMO body hiện hữu được giữ qua nhánh `isApiMode()`. Chưa kiểm tra trực quan bằng browser; không tuyên bố UI pixel-perfect hoặc DEMO regression đã PASS. Nhánh API Admin dùng AdminShell hiện hữu; request thất bại không hiển thị thành công. OperationId giữ nguyên khi retry cùng payload; đổi payload tạo key mới. Detail request cũ không ghi đè lựa chọn mới; history/entries có nút chuyển trang.

## Files đã tạo/sửa trong đợt Admin/Wallet

Đây là phạm vi thay đổi của đợt này, không nhận mọi file dirty trong workspace là công việc mới.

- `apps/api/src/admin/admin.module.ts`: đăng ký service/controller.
- `apps/api/src/admin/admin-data.service.ts`: active Admin transaction, capability/error mapping, receipt và history.
- `apps/api/src/admin/admin-query.dto.ts`: whitelist query/status/mutation DTO.
- `apps/api/src/admin/admin-records.controller.ts`, `apps/api/src/admin/admin-records.service.ts`: Classes/Reviews/Appeals/Audit đọc.
- `apps/api/src/admin/dashboard/admin-dashboard.controller.ts`, `apps/api/src/admin/dashboard/admin-dashboard.service.ts`: counts và monthly signups.
- `apps/api/src/admin/tutors/admin-tutors.controller.ts`, `apps/api/src/admin/tutors/admin-tutors.service.ts`: Tutor quản trị.
- `apps/api/src/admin/identity/admin-identity.controller.ts`, `apps/api/src/admin/identity/admin-identity.service.ts`: metadata/reject và fail-closed approval.
- `apps/api/src/admin/reports/admin-reports.controller.ts`, `apps/api/src/admin/reports/admin-reports.service.ts`: reports/state/reason/audit.
- `apps/api/src/admin/finance/admin-finance.controller.ts`, `apps/api/src/admin/finance/admin-finance.service.ts`: ledger/escrow/payout đọc và reconciliation.
- `apps/api/src/admin/users/admin-users.controller.ts`, `apps/api/src/admin/users/admin-users.service.ts`, `apps/api/src/admin/users/dto/update-user-status.dto.ts`: history và receipt tương thích.
- `apps/api/src/wallet/wallet.service.ts`: aggregate trước page và nullable held/pending contract.
- `supabase/migrations/20261017130000_admin_operations_review.sql`: **review only, NOT APPLIED**.
- `apps/web/src/features/admin/AdminApiWorkspace.jsx`: Admin API view/forms/errors/pagination.
- `apps/web/src/features/admin/AdminDashboard.jsx`, `AdminUsersPage.jsx`, `AdminTutorsPage.jsx`, `AdminIssuesPage.jsx`, `AdminFinancePage.jsx`, `AdminClassesPage.jsx`, `AdminReviewsPage.jsx`, `AdminAppealsPage.jsx`, `AdminLogsPage.jsx`, `AdminSubjectsPage.jsx`, `AdminSettingsPage.jsx`: nhánh API mode, giữ DEMO body.
- `apps/web/src/features/admin/AdminShell.jsx`: thêm menu Identity, nhãn API/DEMO đúng mode, chờ xác nhận logout và hiển thị lỗi thay vì chuyển trang như đã đăng xuất thành công.
- `apps/web/src/App.jsx`: route Identity; API chat chỉ dành Learner/Tutor. Các thay đổi route khác đã tồn tại trước đợt này.
- `apps/web/src/features/domain/LiveDomainContext.jsx`: ngừng tải dữ liệu/gắn actions Learner/Tutor cho Admin/Super Admin.
- `apps/web/src/features/domain/useAdminDomain.js`: không suy số liệu Admin API từ DEMO fixtures.
- `apps/api/src/admin/admin-query.spec.ts`, `apps/api/src/admin/admin-data.service.spec.ts`: validation và active-role/capability boundary tests.
- `apps/api/src/admin/users/admin-users.controller.spec.ts`: DI dependency mới.
- `apps/api/test/backend-driven-lists.http.spec.ts`: contract Wallet aggregation; không xóa test cũ.
- `apps/api/test/openapi.spec.ts`: inventory 114 operations thay 82, role separation và identity redaction/blocked approval.
- `apps/web/tests/admin-header.test.js`: callback logout thật của AdminHeader trong môi trường cô lập, chờ backend; failure/expired session/exception không bị hiểu thành logout thành công.
- `apps/api/test/staging-admin-smoke.mjs`: cookie/CSRF thật, local-backend/Staging pinning, read/negative checks, secret chỉ từ process env, evidence không chứa body/token/cookie.
- `apps/api/test/export-openapi.mjs`, `apps/api/test/openapi-responses.mjs`: response schemas và roles lấy từ decorator; generation không listen/init API.
- `docs/api/openapi.json`, `docs/api/PRODUCTION_ENDPOINT_INVENTORY.md`, báo cáo này: contracts/inventory/evidence.
- `artifacts/admin-wallet-staging/http-1792233831914.json`, `artifacts/admin-wallet-staging/db-preflight.json`: bằng chứng HTTP và SQL read-only hiện tại. File HTTP đầu tiên khi chưa có secret được giữ riêng, không dùng làm kết quả cuối.

## Kiểm thử đã thực hiện

| Lệnh / kiểm tra | Kết quả thật | Giới hạn |
|---|---|---|
| `node node_modules/typescript/bin/tsc --noEmit --incremental false --pretty false` tại apps/api | PASS, exit 0 | Typecheck; không build/deploy |
| `node node_modules/vitest/vitest.mjs run src/admin/admin-query.spec.ts src/admin/users/admin-users.controller.spec.ts src/admin/users/admin-users.service.spec.ts test/backend-driven-lists.http.spec.ts --maxWorkers=1` | 4 files, 51 tests PASS, 0 FAIL | Unit/isolated HTTP dependencies; không thay Staging proof |
| `node node_modules/vitest/vitest.mjs run src/admin/admin-data.service.spec.ts --maxWorkers=1` | 7 tests PASS, 0 FAIL | Actor revalidation, fail-closed SQL capability, input/error mapping; không chứng minh DB grants |
| `node node_modules/vitest/vitest.mjs run test/openapi.spec.ts --maxWorkers=1` | 3 tests PASS, 0 FAIL | Source contract; đã cập nhật số operations khi thêm route, không bỏ assertion |
| `node --test tests/admin-header.test.js` tại apps/web | 4 tests PASS, 0 FAIL | Thực thi callback header, không phải browser hoặc HTTP Staging |
| `node test/export-openapi.mjs` | PASS: 114 operations, 133 schemas | Không DB connection/listener/init hooks; dùng dist của watch server có sẵn |
| Vite `transformWithOxc` trên 19 JS/JSX modules trong bộ nhớ | PASS | Parse/transpile; không bundle/browser runtime |
| `git diff --check` trên tracked paths thuộc thay đổi | Không lỗi whitespace; chỉ cảnh báo LF/CRLF | Không thay thế review untracked files; các file mới đã đọc source |
| `node test/staging-admin-smoke.mjs` với secret env chỉ trong tiến trình | 25 PASS, 10 BLOCKED, 0 FAIL; exit 2 vì blocked | Session issuer Staging, cookie + CSRF thật, role admin thật; không mutation hợp lệ trên dữ liệu cũ |
| `BEGIN READ ONLY` SQL qua pg với đúng credential ứng dụng | PASS: current_user=tnm_backend; RLS còn bật | Chỉ catalog/capability metadata, không grants/DDL/DML |

Tổng focused unit/isolated-contract: **61 Backend + 4 Frontend test cases khác nhau PASS, 0 FAIL**. Không cộng chúng vào 25 HTTP Staging PASS. Không chạy full suite, Docker DB/concurrency tests, migration execution/rollback test hoặc browser E2E. Không có kiểm chứng ledger mutation bằng SQL giả hay mock được gọi là Staging PASS.

HTTP evidence giữ method/path, expected/actual status, error code, requestId. Ví dụ Dashboard: expected 200, actual 503, `ADMIN_DATABASE_CAPABILITY_UNAVAILABLE`, requestId `443ee9a9-a796-41be-8f88-5e0aee8231aa`; Wallet Admin: expected/actual 403, `FORBIDDEN`, requestId `849670ef-ffdc-4516-a767-584eacfb1921`.

## Migration, blockers và release gates

1. Migration mới chưa áp dụng ở bất kỳ DB nào. Nó đề xuất SELECT theo cột + RLS Admin cho metadata vận hành và các SECURITY DEFINER functions với search_path cố định, revoke PUBLIC, actor/state checks, locks/audit. Không cấp SELECT toàn audit logs, không đổi Auth role hay tạo tiền.
2. Trước khi áp dụng thủ công: xác nhận project/history/drift, chụp ACL/policies/function definitions hiện có, backup/restore; review granular Admin permissions và KYC reviewer contract; kiểm tra trên môi trường thử được cho phép. Phải kiểm chứng role `tnm_backend`, triggers, RLS, rollback và request đồng thời. Khi script lỗi trong transaction phải rollback; sau commit muốn phục hồi phải dùng snapshot ACL/policies trước triển khai, không blind-revoke quyền đang dùng bởi API khác.
3. Chưa có fixture Staging được xác nhận để chạy khóa/mở account, moderation, reject KYC, resolve reports và idempotency/race tests. Không tự đánh dấu một người dùng có sẵn là test account.
4. KYC approval/private document access vẫn BLOCKED bởi provider/evidence/governance/reviewer policy. Không trả URL tài liệu riêng tư hoặc tự gán verified.
5. Funding/withdrawal/refund/compensation/settlement/payout mutations vẫn BLOCKED bởi policy/provider. Finance chỉ đọc, không chỉnh balance. Read-only reconciliation trả DB counts thực tế; chưa xác nhận toàn bộ monetary constraints bằng fault/concurrency tests.
6. Wallet positive/ownership IDOR HTTP cần hai tài khoản Learner/Tutor Staging được cấp riêng; Admin không giả lập được. Super Admin positive cần tài khoản riêng. Chưa kiểm chứng các mục này trên Staging.
7. Catalog/settings writes, review moderation, appeal decision, Admin detail permissions chưa có đủ contract nghiệp vụ; UI API mode không giả thành công. Read APIs đã bổ sung ở những nơi schema và quyền cho phép.
8. Không chỉnh SMTP hoặc Production. Mật khẩu thử nghiệm không được lưu vào source/.env/evidence/report; tài khoản đã được dùng đăng nhập thật theo chỉ dẫn trực tiếp của người dùng. Do mật khẩu đã được cung cấp trong hội thoại, nên đổi sau đợt kiểm thử.

## Chạy lại ngắn gọn

1. Giữ backend đang chạy với cấu hình **Staging** và frontend API mode; không dùng dev:demo để xác minh API thật. Không cần Docker.
2. Thiết lập `AUTH_STAGING_TEST_PASSWORD` bằng secret/environment của tiến trình; không ghi mật khẩu vào source hoặc lệnh dùng chung. Trong `apps/api`, chạy `node test/staging-admin-smoke.mjs`. Script không tự bật server; exit 1=FAIL, 2=BLOCKED, 0=tất cả checks của run PASS.
3. Đăng nhập Admin, mở Users/Tutors/Finance để xem dữ liệu DB; các màn hình thiếu migration phải hiển thị lỗi và requestId. Kiểm tra Network không có `/api/wallet/me` hoặc API Super Admin từ Dashboard Admin.
4. Sau khi migration được review/duyệt và áp dụng thủ công, chạy lại các Admin GET và bổ sung fixture mutation có kiểm soát. Cấp riêng Learner/Tutor cho Wallet success/ownership tests. Chỉ khi các release gates này PASS mới đánh giá lại mức sẵn sàng.