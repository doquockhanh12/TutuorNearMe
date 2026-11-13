# TutorNearMe Auth V5 — nghiệm thu implementation và Staging

Ngày: 13/11/2026 (Asia/Bangkok). Project duy nhất được thao tác: `gxplhjprdiomwdrmjwge`.

## Kết luận

- Backend, Web, Mobile và migration V5 đã được tích hợp vào runtime. Những luồng khả thi được kiểm tra bằng NestJS → Prisma → PostgreSQL Staging và Chromium → Vite → NestJS thật.
- **Không tuyên bố AUTH V5.0 FULLY VERIFIED hoặc production-ready.** SMS thương mại, OAuth consent bằng tài khoản tester thật và E2E trên điện thoại còn chưa được xác minh.
- **DONE:** implementation và các gate khả thi liệt kê dưới đây. **BLOCKED_EXTERNAL:** nghiệm thu OAuth consent và delivery SMS thật. Không dùng bảng source contract để thay thế kết quả HTTP.
- Không Docker, không Production, không thay KYC thành verified, không nạp/chuyển tiền, không xóa ledger/audit và không push Git.

## Git và phạm vi

- HEAD ban đầu: `a9b0f8bf57617d34658e95bf7caee549c2bced33`.
- Commit implementation chính: `1fb47fdf5b8ab4734827b70c2a11610392c7b672`.
- Commit closeout source: `d327c84f57a8bb0eea20d4eeee7d644c74debf31`. Báo cáo được commit riêng sau source; commit báo cáo cuối được ghi trong câu trả lời bàn giao.
- Branch: `rebuildallsrouce`. Baseline đầu phiên sạch; chỉ stage các đường dẫn Auth/API/Web/Mobile/migration thuộc nhiệm vụ. Không stage secrets hoặc artifacts.

## Kiến trúc và quyết định được đồng bộ

1. Supabase UID là định danh chung; Account ID (`public.users.id`) là chủ sở hữu nghiệp vụ. Tối đa một Learner và một Tutor cho cùng UID; giữ ID và FK cũ.
2. Mật khẩu app được băm riêng theo account. Không đổi mật khẩu Supabase chung để đổi mật khẩu một role. Hash legacy được nhập có kiểm soát; không sao chép hash/grant sang role thứ hai.
3. Business guard chỉ nhận JWT phiên ứng dụng V5; kiểm tra chữ ký, account context, grant/credential revision, session epoch và trạng thái account. Raw Supabase JWT chỉ phục vụ bằng chứng identity, không mở quyền nghiệp vụ.
4. Refresh giữ nguyên account/context. Switch xác thực account đích, thu hồi phiên nguồn và lưu receipt mã hóa để retry sau mất response. Business mutations revalidate actor/session trong transaction.
5. Flow dùng nonce riêng, TTL, PKCE/challenge và receipt mã hóa; flow UUID không phải quyền truy cập. Provider proof không tự cấp role hoặc tự liên kết grant theo email.
6. Google hỗ trợ signup/onboarding/login/link; Facebook chỉ linked-login, không signup hoặc tạo role thứ hai. Grant gắn đúng provider identity và đúng account.
7. New Learner/Tutor cần primary phone được Supabase xác minh. Account cũ giữ grandfathering. **Admin do Super Admin tạo giữ workflow cũ, không bắt xác minh SĐT**; đăng ký Admin công khai vẫn bị chặn.
8. eKYC riêng theo Account ID; cùng CCCD trong cùng UID được phép mà không sao chép trạng thái KYC. Không đổi provider hoặc tiêu chuẩn xác minh.
9. Logout-all, password change/reset và session epoch giới hạn account đang thao tác. Primary contact dùng chung UID cần consent hợp lệ của từng account phụ thuộc; liên hệ phụ không dùng làm credential/recovery.
10. Web dùng HttpOnly cookies + CSRF; context được khóa trong từng request. Web Locks và revision marker không chứa credential ngăn cookie race giữa tab; tab cũ không tự đổi sang account mới.
11. Mobile dùng SecureStore cho token ứng dụng/flow proof, không còn Supabase session làm business credential. Callback cố định `tutornearme://auth/callback`; Web callback `/auth/callback`.

## Nguyên nhân đã phát hiện và sửa

- Runtime cũ chưa thống nhất Account ID/UID và authentication pipeline; V5 foundation chưa đủ để bảo vệ toàn bộ business request.
- Staging switch thật trả 503/P2010: PrismaPg không deserialize kiểu PostgreSQL `void` từ advisory lock. Đổi kết quả lock sang `::text`, giữ nguyên khóa/transaction. SQL regression và HTTP switch/retry đã PASS.
- UID chỉ có SĐT không liên kết được Google/Facebook do bridge bắt email đã verified. Thêm fresh SMS proof đúng UID/SĐT/phiên trước OAuth, giữ flow/nonce; chỉ cấp grant sau callback hợp lệ. 41 focused Flow tests PASS; consent provider thật chưa chạy.
- Email onboarding đã xác minh nhưng chưa tạo account không resume được: yêu cầu fresh recovery proof/PKCE đúng UID và vẫn kiểm tra chưa có account, không nhận UID/email từ client làm quyền.
- API/client chưa xử lý đầy đủ switch/refresh receipt, stale response, context headers và lần gỡ phương thức đang dùng. Đã đồng bộ controller/DTO/Web/Mobile và lỗi an toàn.
- CORS chưa cho hai header context V5: bổ sung `X-Account-Id` và `X-Account-Context`, không cho browser khai native transport qua CORS.
- Test harness Node fetch gửi Fetch Metadata, nên bị guard native chặn đúng. Runner chuyển sang HTTP native thật, không nới CSRF. Initial failures được giữ lại.
- Full regression ban đầu có cold-start timeout của PGlite và thiếu synchronization barrier trong video concurrency test. Sửa fixture setup/barrier, giữ assertions; regression sau đó không FAIL.
- Full TypeScript phát hiện test fixtures/header union, chữ ký OTP mock, MJS declarations và legacy unique UID lookup chưa đồng bộ. Đã sửa types và compound learner lookup; không dùng any/ts-ignore hoặc bỏ assertion.

## Migration và dữ liệu Cloud

| Migration | Mục đích | Cloud thực tế |
|---|---|---|
| `20261111105513_auth_v5_account_identity_credentials_sessions.sql` | Shared UID, per-account credential/grants/sessions, account context, fingerprint ownership | APPLIED |
| `20261112055342_auth_v5_runtime_identity_flows.sql` | Durable flows/receipts/outbox, primary consent, bridge guard, reviewer-independent identity boundary và Admin enrollment tương thích | APPLIED |

- History: **82 migration**, latest `20261112055342`. Không repair/delete history hoặc chạy lại migration cũ.
- Tám file history thiếu local đã được phục hồi từ SQL đã áp dụng trên Cloud (các version 20261026–20261027); đây không phải tám migration mới được deploy.
- Preflight, SQL transactional rollback probe, linked-project check và dry-run được thực hiện trước push; push chỉ hai migration Auth ở trên.
- Có snapshot mã hóa của dữ liệu/schema/routines liên quan và key local riêng, Git-ignored; đã kiểm tra giải mã. **Không phải full database restore test**. Cloud lúc preflight không có completed backup/PITR; không tự bật dịch vụ trả phí.
- Sau HTTP: giữ nguyên **9 account cũ**, thêm đúng **3 account fixture** (Learner/Tutor cùng UID và một Admin qua Super Admin). Không orphan account, không duplicate UID/role; giữ **97 FK gốc**.
- Ledger giữ nguyên **2 transactions / 4 entries**, digest không đổi, **0 giao dịch posted mất cân bằng**. Lesson/KYC ownership không đổi; audit không bị xóa.
- **14 private Auth tables FORCE RLS**; browser không có quyền execute Auth V5 RPC. Runtime không đọc trực tiếp credential/flow/auth.sessions hoặc insert credential/ledger. Các truy vấn bị từ chối thật bằng SQLSTATE **42501**.
- Sau toàn bộ nhóm bổ sung và concurrency: đối soát lại **13/13 PASS**, không còn phiên fixture có hiệu lực. OTP test map đã được restore/readback xác nhận; Phone trở về disabled, Google/Facebook và before-user hook vẫn theo cấu hình cutover Staging.
- Không downgrade backend cũ lên schema shared-UID mới. Nếu cần phục hồi phải đóng ghi, DBA review snapshot/schema và giữ phát sinh mới; không tự reset/xóa fixture hoặc ledger.

## API inventory và mức bằng chứng

Hợp đồng Auth riêng: [auth-v5.openapi.json](auth-v5.openapi.json), **31 operations / 34 schemas**. Có native/browser response khác nhau, flow proof, cookie/CSRF và account context.

| Method | Endpoint | Chức năng / bằng chứng |
|---|---|---|
| GET | /api/auth/csrf | Anonymous CSRF; HTTP/browser |
| GET | /api/auth/csrf/session | CSRF bound SID; HTTP/browser |
| POST | /api/auth/login | Role password, account selection, cookie/native; Staging HTTP + UI |
| POST | /api/auth/refresh | Rotation/receipt/context; Staging HTTP + browser |
| POST | /api/auth/logout | Thu hồi đúng SID; HTTP/browser |
| POST | /api/auth/logout-all | Account-scoped; HTTP + SQL |
| GET | /api/auth/me | Bootstrap canonical account; Staging HTTP |
| GET | /api/auth/accounts | Account/grant choices trong UID; HTTP/UI |
| POST | /api/auth/accounts | Role thứ hai, password/grant riêng, phone gate; Staging HTTP |
| POST | /api/auth/account/switch | Reauthentication, ordered locks, exact retry; HTTP + UI |
| POST | /api/auth/signup | Email/phone onboarding; phone Staging dùng official test OTP |
| POST | /api/auth/signup/verify | Identity proof cùng flow; phone Staging + email/provider unit |
| POST | /api/auth/signup/phone | Primary phone onboarding; source/SQL/unit; delivery thật BLOCKED_EXTERNAL |
| POST | /api/auth/signup/complete | Atomic provision + issue session + receipt; Staging phone flow |
| GET | /api/auth/flows/{id} | Nonce-bound flow; negative HTTP + service/contract tests |
| POST | /api/auth/providers/{provider}/start | Google/Facebook PKCE, link reauth; source/unit; consent thật BLOCKED_EXTERNAL |
| POST | /api/auth/providers/callback | Exact provider identity/UID/grant; source/unit; OAuth thật BLOCKED_EXTERNAL |
| POST | /api/auth/account/select | Chọn account đã có grant, không tự tạo role; source/SQL/unit |
| GET | /api/auth/methods | Bốn phương thức, primary/secondary riêng tư; Staging HTTP |
| POST | /api/auth/methods/{method}/link | Explicit grant; first password/replacement session; source/SQL/unit |
| DELETE | /api/auth/methods/{method} | Không gỡ last usable method; Staging negative + SQL/unit |
| POST | /api/auth/contacts | Staging HTTP PASS: duplicate/retry, thay payload 409, không trở thành credential |
| DELETE | /api/auth/contacts | Staging HTTP PASS: ownership, cross-account 404 và xóa của mình |
| POST | /api/auth/primary/start | Staging HTTP PASS: phải chờ consent role phụ thuộc |
| POST | /api/auth/primary/consent | Staging HTTP PASS: switch role rồi consent bằng đúng mật khẩu Tutor |
| POST | /api/auth/primary/verify | Staging HTTP PASS: OTP số cũ/số mới, trigger cập nhật, login số mới cả hai role và chặn số cũ |
| POST | /api/auth/password/forgot | Generic 202, durable bounded delivery; Staging phone HTTP |
| POST | /api/auth/password/reset | Cleanup identity session trước role-password commit; Staging phone HTTP/retry |
| POST | /api/auth/email/verify | Alias cùng flow verifier; source/unit, email delivery chưa xác minh |
| POST | /api/auth/password/change | Staging HTTP 204: thu hồi SID cũ, đổi mật khẩu riêng và giữ nguyên SID Tutor đang sống |
| POST | /api/auth/hooks/send-sms | Signed raw-body hook, timestamp/receipt, no public send API; signature/HTTP tests; vendor delivery BLOCKED_EXTERNAL |

Admin exception được kiểm tra bằng **Super Admin login thật → POST /api/super-admin/admins → Admin login không có phone → GET /api/admin/dashboard**; Admin/ Super Admin bị chặn Wallet, Admin không tạo Admin.

## Kết quả kiểm thử

| Gate | Kết quả thực tế |
|---|---|
| Backend npm run build | PASS, exit 0 |
| Full tsc --noEmit --incremental false (source + tests) | PASS sau khi sửa test types |
| Backend npm run lint | Exit 0; còn warnings, không phải zero-warning |
| Full Backend regression | **2771 PASS / 0 FAIL / 155 pending**, 2926 tests; các bài DB/provider chưa cấu hình không được tính PASS |
| Focused Flow + CORS | **71 PASS / 0 FAIL**; Flow suite mới 41 PASS |
| SQL runtime/switch regression | **25 PASS / 0 FAIL**, PostgreSQL nhúng; không gọi đây là Cloud HTTP E2E |
| Types-closeout focused tests | **143 PASS / 18 SKIP / 0 FAIL**; 18 local DB tests chưa có fixture |
| Web npm test | **397 PASS / 0 FAIL** |
| Web npm run build | PASS; còn cảnh báo chunk lớn |
| Mobile npm test | **79 PASS / 0 FAIL** |
| Expo Android export | PASS, 809 modules; bundle export, không phải APK/device E2E |
| Chromium → Vite → NestJS → Staging | **10 PASS**: UI login/switch, HttpOnly cookies, CSRF, native-marker rejection, multi-tab fencing, refresh, RBAC, logout |
| Admin special creation | **11 PASS**, dùng Super Admin HTTP thật; không dùng service-role làm user authorization |
| Runtime SQL privilege + fixture session cleanup | **11 PASS**, gồm 5 truy vấn SQL bị từ chối thật |
| Account security HTTP bổ sung | **36 PASS / 0 FAIL**: contacts/IDOR, phiên sibling, password change và primary phone consent/proof |
| PostgreSQL concurrency qua HTTP thật | **10 PASS / 0 FAIL**: parallel same-operation refresh/switch trả cùng token receipt; different-operation switch có đúng một winner |
| Latest canonical live checks | **122 PASS / 0 FAIL** theo test ID, gồm HTTP, SQL, browser và cleanup; không phải 122 endpoints |
| Post-HTTP data reconciliation | **13 PASS / 0 FAIL** |
| OpenAPI Auth contract/config helper tests | **2 PASS / 0 FAIL** |
| OpenAPI/eKYC compatibility regression | **46 PASS / 0 FAIL**; Auth-only OpenAPI 31 operations, không còn reference hỏng/const không tương thích 3.0 |
| Google/Facebook consent thật; SMS thương mại | **BLOCKED_EXTERNAL**, không dùng doubles làm bằng chứng thật |
| Physical Android Auth E2E | **NOT RUN** |
| Full global OpenAPI exporter | **FAIL ngoài phạm vi Auth**: thiếu response contract `AvatarsController_ownContent`; không làm yếu global assertion. Auth-only export PASS |
| Performance/load benchmark | **NOT RUN**, không bịa latency hoặc throughput |

Các HTTP failed attempts ban đầu được giữ nguyên để truy vết. Bản tổng hợp chọn lần kiểm tra cuối cho từng ID, loại ID cũ đã được thay bằng hai assertion CSRF rõ ràng; không xóa failed logs hoặc giảm assertion để PASS.

## Bằng chứng local

- `artifacts/auth-v5/completion-evidence-1794572312030.json`: canonical checks, source HEAD, file evidence và SHA-256, các gate đã thực thi.
- `artifacts/auth-v5/backend-full-final-20261113.json`: full regression.
- `artifacts/auth-v5/post-http-reconciliation-1794572064013.json`: schema/data/grants/ledger đối soát sau các nhóm bổ sung và concurrency.
- `artifacts/auth-v5/auth-v5-20261113105618713-http-*.json`: từng lần HTTP/browser thật, status/code/requestId; không có token/password.
- `artifacts/auth-v5/typecheck-all-confirmed.log`: full TypeScript exit 0.
- `artifacts/auth-v5/security-advisors-20261113.json`: kết quả advisors được rút gọn.
- `artifacts/auth-v5/accounts-v5.local.json`: manifest credential fixture **Git-ignored, không đưa nội dung vào report/commit**.
- `artifacts/auth-v5/cutover.local.json`: con trỏ backup mã hóa + key riêng Git-ignored.
- Phụ lục bên dưới liệt kê file source/test chính xác theo commit implementation.

## Security, regression và giới hạn

- Đã kiểm tra signature/session/context, wrong role, raw/forged JWT, owner query giả, role giả, last method, refresh replay, changed-payload receipt, scoped password/reset/revocation và stale tabs.
- eKYC, wallet, lesson, scheduling nằm trong full regression và targeted shared HTTP tests; dữ liệu/ledger Cloud được so sánh digest. Không nhận đây là real eKYC, booking/financial E2E hoặc provider payment acceptance.
- Advisors còn **88 INFO RLS enabled/no policy**: private/backend-only deny-by-default đã được kiểm tra quyền; không thêm policy mở dữ liệu để xóa INFO. Còn **1 WARN leaked-password protection disabled**. Supabase HIBP cũng không tự bảo vệ app-owned role passwords; không tuyên bố chống mật khẩu đã lộ.
- Web Locks áp dụng trên browser hỗ trợ API; fallback giữ per-tab queue và backend context gate. Không tuyên bố mọi browser cũ có cùng khả năng serialization.
- Không chạy load test hoặc disaster restore. Production readiness, provider delivery và vận hành key rotation vẫn cần gate riêng.
- Các HTTP tests dùng full NestJS trên cổng loopback riêng và đóng sau khi chạy, không phải deployment backend thường trực. Không có listener tại 3000/5173 lúc bàn giao; người dùng cần chạy API/Web từ source đã cập nhật để sử dụng các luồng mới.

## Hoàn tất provider thật và chạy lại

1. Chọn vendor và cung cấp tài liệu/credential qua secret manager. Hiện chưa đăng ký vendor adapter gửi thật; không có request schema hoặc kết quả delivery giả.
2. Implement/review adapter theo `OtpDeliveryProvider`, đăng ký bằng `OtpDeliveryModule.register(...)`; cấu hình `OTP_DELIVERY_MODE=live`, `OTP_PROVIDER`, timeout hợp lệ và secrets của vendor.
3. Cấu hình Supabase Send SMS Hook HTTPS `/api/auth/hooks/send-sms` cùng `OTP_SEND_SMS_HOOK_SECRETS`. Supabase tiếp tục tạo/xác minh OTP; adapter chỉ gửi, không cấp verified.
4. Xác minh SMS success/failure/unknown/timeout/replay bằng số tester được phép trước khi bật cho người dùng thật. Không dùng test map cho số điện thoại thật.
5. Google/Meta cần tester hợp lệ và provider-side callback/permissions. Callback provider: `https://gxplhjprdiomwdrmjwge.supabase.co/auth/v1/callback`; allowlist Web/native phải khớp. Kiểm tra consent, callback, identity/grant, cancellation và replay thật.
6. Chạy physical-device Auth/deep-link E2E; không gộp kết quả bundle export với bước này.

Các lệnh dùng trong `apps/api` (đều không Docker):

```powershell
npm run build
npx tsc --noEmit --incremental false
npm run lint
npx vitest run --maxWorkers=1 --reporter=json --outputFile=../../artifacts/auth-v5/backend-regression-next.json
node --test test/auth-v5-test-config.spec.mjs test/openapi-auth-v5.spec.mjs
node test/export-openapi.mjs --auth-only

# Chỉ sau khi xác nhận quyền Staging; đây là thay đổi cấu hình test có TTL:
.\test\auth-v5-staging.ps1 -Action configure-test
node test/auth-v5-staging-http.mjs --resume
node test/auth-v5-staging-http.mjs --resume --admin-only
node test/auth-v5-staging-http.mjs --resume --browser-only
node test/auth-v5-staging-http.mjs --resume --account-security-only
node test/auth-v5-staging-http.mjs --resume --concurrency-only
node test/auth-v5-staging-http.mjs --resume --privileges-only
.\test\auth-v5-staging.ps1 -Action restore-test
.\test\auth-v5-staging.ps1 -Action verify-fixtures
node test/auth-v5-evidence.mjs
```

Không xóa manifest để ép tạo user mới: `--resume` giữ Account ID và credential đã ghi, không tái tạo signup/Admin. Lần đầu signup được chứng minh bằng evidence gốc. Restore test chỉ được sửa cấu hình đúng do runner đặt, từ chối nếu operator đã đổi sang cấu hình khác. Không tự chạy lại migration vì source đã có SQL.

## Phụ lục file implementation

Danh sách dưới đây là commit implementation chính; closeout bổ sung hai helper `apps/api/test/auth-v5-staging-account-security.mjs`, `apps/api/test/auth-v5-staging-concurrency.mjs` và cập nhật runner, evidence collector, Auth OpenAPI. Báo cáo này là tài liệu nghiệm thu duy nhất được cập nhật.

```text
apps/api/prisma/schema.prisma
apps/api/src/app.module.ts
apps/api/src/auth/account-session.service.ts
apps/api/src/auth/app-session-token.ts
apps/api/src/auth/auth-admission.guard.ts
apps/api/src/auth/auth-cookie.service.ts
apps/api/src/auth/auth-flow.service.spec.ts
apps/api/src/auth/auth-flow.service.ts
apps/api/src/auth/auth-flow.types.ts
apps/api/src/auth/auth-lifecycle.controller.ts
apps/api/src/auth/auth-lifecycle.service.spec.ts
apps/api/src/auth/auth-lifecycle.service.ts
apps/api/src/auth/auth-scope.spec.ts
apps/api/src/auth/auth-scope.ts
apps/api/src/auth/auth-security.config.spec.ts
apps/api/src/auth/auth-security.config.ts
apps/api/src/auth/auth-throttle-coverage.spec.ts
apps/api/src/auth/auth-transport.service.spec.ts
apps/api/src/auth/auth-transport.service.ts
apps/api/src/auth/auth-v5-cutover.spec.ts
apps/api/src/auth/auth-v5-foundation.migration.spec.ts
apps/api/src/auth/auth-v5-runtime.migration.spec.ts
apps/api/src/auth/auth.controller.spec.ts
apps/api/src/auth/auth.controller.ts
apps/api/src/auth/auth.module.ts
apps/api/src/auth/csrf.guard.spec.ts
apps/api/src/auth/csrf.guard.ts
apps/api/src/auth/dto/auth-v5.dto.spec.ts
apps/api/src/auth/dto/auth-v5.dto.ts
apps/api/src/auth/facebook-provider.gateway.spec.ts
apps/api/src/auth/identity-provider.gateway.spec.ts
apps/api/src/auth/identity-provider.gateway.ts
apps/api/src/auth/identity-session.gateway.spec.ts
apps/api/src/auth/identity-session.gateway.ts
apps/api/src/auth/native-auth.decorator.ts
apps/api/src/auth/otp/otp-delivery.config.spec.ts
apps/api/src/auth/otp/otp-delivery.config.ts
apps/api/src/auth/otp/otp-delivery.module.ts
apps/api/src/auth/otp/otp-delivery.provider.ts
apps/api/src/auth/otp/otp-delivery.service.spec.ts
apps/api/src/auth/otp/otp-delivery.service.ts
apps/api/src/auth/otp/sms-hook-signature.spec.ts
apps/api/src/auth/otp/sms-hook-signature.ts
apps/api/src/auth/otp/sms-hook.controller.ts
apps/api/src/auth/otp/sms-hook.guard.ts
apps/api/src/auth/otp/sms-hook.http.spec.ts
apps/api/src/auth/otp/sms-hook.service.ts
apps/api/src/auth/session-revocation.service.spec.ts
apps/api/src/auth/session-validity.service.spec.ts
apps/api/src/auth/session-validity.service.ts
apps/api/src/auth/supabase-auth.guard.spec.ts
apps/api/src/auth/supabase-auth.guard.ts
apps/api/src/authorization/identity-verification.policy.ts
apps/api/src/common/active-actor.ts
apps/api/src/identity/ekyc-db.service.ts
apps/api/src/identity/ekyc-upload-auth.http.spec.ts
apps/api/src/identity/ekyc-upload-grant.service.spec.ts
apps/api/src/identity/ekyc-upload-grant.service.ts
apps/api/src/lessons/attendance-address.migration.spec.ts
apps/api/src/lessons/attendance-capture.service.ts
apps/api/src/lessons/attendance-session.spec.ts
apps/api/src/lessons/attendance.http.spec.ts
apps/api/src/lessons/completion-read.spec.ts
apps/api/src/lessons/completion.service.spec.ts
apps/api/src/lessons/completion.service.ts
apps/api/src/lessons/tutor-evaluation.http.spec.ts
apps/api/src/payments/payments.service.ts
apps/api/src/payments/pre-match-funding.spec.ts
apps/api/src/tutors/credential-review.service.ts
apps/api/src/tutors/tutor-documents.service.ts
apps/api/src/tutors/tutor-videos.service.ts
apps/api/src/tutors/video-processing.service.ts
apps/api/src/tutors/video-processing.spec.ts
apps/api/src/users/avatars.service.ts
apps/api/src/users/users.service.spec.ts
apps/api/src/users/users.service.ts
apps/api/test/appeals-contract.http.spec.ts
apps/api/test/auth-admin-conformance.http.spec.ts
apps/api/test/auth-http.security.spec.ts
apps/api/test/auth-lifecycle.http.spec.ts
apps/api/test/auth-local.integration.spec.ts
apps/api/test/auth-rate-limit.spec.ts
apps/api/test/auth-registry.http.spec.ts
apps/api/test/auth-test-app.ts
apps/api/test/auth-v5-evidence.mjs
apps/api/test/auth-v5-reconciliation.d.mts
apps/api/test/auth-v5-staging-admin.mjs
apps/api/test/auth-v5-staging-browser.mjs
apps/api/test/auth-v5-staging-http.mjs
apps/api/test/auth-v5-staging.d.mts
apps/api/test/auth-v5-staging.mjs
apps/api/test/auth-v5-staging.ps1
apps/api/test/auth-v5-test-config.spec.mjs
apps/api/test/avatars-contract.spec.ts
apps/api/test/backend-driven-lists.http.spec.ts
apps/api/test/class-tuition.http.spec.ts
apps/api/test/classes-phase2.http.spec.ts
apps/api/test/completion.http.spec.ts
apps/api/test/configure-facebook-staging.d.mts
apps/api/test/configure-google-staging.d.mts
apps/api/test/core-phases.http.spec.ts
apps/api/test/discovery-phase2.http.spec.ts
apps/api/test/export-openapi.mjs
apps/api/test/identity.http.spec.ts
apps/api/test/learner-lifecycle.http.spec.ts
apps/api/test/learners-profile.http.spec.ts
apps/api/test/oauth-staging-management.d.mts
apps/api/test/offering-detail.http.spec.ts
apps/api/test/openapi-auth-v5.mjs
apps/api/test/openapi-auth-v5.spec.mjs
apps/api/test/openapi-responses.mjs
apps/api/test/participant-reads.spec.ts
apps/api/test/phase12-lifecycle.http.spec.ts
apps/api/test/pre-match-contract-regression.spec.ts
apps/api/test/profiles-phase2.http.spec.ts
apps/api/test/profiles-read.spec.ts
apps/api/test/read-test-app.ts
apps/api/test/saved-offerings.http.spec.ts
apps/api/test/shared-lifecycle.http.spec.ts
apps/api/test/tutor-availability-read.spec.ts
apps/api/test/tutor-credentials-contract.spec.ts
apps/api/test/tutor-setup.http.spec.ts
apps/api/test/wallet-notifications-read.spec.ts
apps/mobile/App.js
apps/mobile/src/auth/AuthScreens.jsx
apps/mobile/src/auth/accountAuth.js
apps/mobile/src/auth/accountAuthCore.js
apps/mobile/src/auth/accountSession.js
apps/mobile/src/auth/sessionCore.js
apps/mobile/src/auth/supabaseClient.js
apps/mobile/src/services/apiClient.js
apps/mobile/src/services/provider.js
apps/mobile/tests/accountSession.test.mjs
apps/mobile/tests/apiClient.test.mjs
apps/mobile/tests/authRedirect.test.mjs
apps/web/src/App.jsx
apps/web/src/api/client.js
apps/web/src/api/session-context.js
apps/web/src/features/auth/AccountSecurityPage.jsx
apps/web/src/features/auth/ApiAuthProvider.jsx
apps/web/src/features/auth/ApiRegistrationPage.jsx
apps/web/src/features/auth/AuthCallbackPage.jsx
apps/web/src/features/auth/LoginPage.jsx
apps/web/src/features/auth/OnboardingPage.jsx
apps/web/src/features/auth/RegistrationPage.jsx
apps/web/src/features/auth/ResetPasswordPage.jsx
apps/web/src/features/auth/authErrors.js
apps/web/src/features/auth/authUtils.js
apps/web/src/features/auth/authV5.js
apps/web/src/features/domain/LiveDomainContext.jsx
apps/web/src/features/learner/LearnerHeader.jsx
apps/web/src/features/tutor/TutorHeader.jsx
apps/web/src/features/tutor/TutorSidebar.jsx
apps/web/tests/auth-v5-context.test.js
docs/api/auth-v5.openapi.json
supabase/migrations/20261026044048_temporary_ekyc_test_account_20_attempts_1h_20261026.sql
supabase/migrations/20261026054619_temporary_ekyc_test_account_20_attempts_1h_refresh_20261026.sql
supabase/migrations/20261026120635_ekyc_tester_30_attempts_10_hour_allowance_20261026.sql
supabase/migrations/20261026161339_payos_wallet_topups.sql
supabase/migrations/20261026161848_payos_receipt_retry_fairness.sql
supabase/migrations/20261026162735_payos_close_credited_receipts.sql
supabase/migrations/20261026171104_payos_late_payment_reconciliation.sql
supabase/migrations/20261027020241_ekyc_tester_30_attempts_5_hour_allowance_20261027.sql
supabase/migrations/20261111105513_auth_v5_account_identity_credentials_sessions.sql
supabase/migrations/20261112055342_auth_v5_runtime_identity_flows.sql
```

