# TutorNearMe Backend API và Supabase Cloud

Ảnh chụp ngày 27/11/2026, nhánh `rebuildallsrouce` tại `3ed93eb`. Phạm vi gồm NestJS, Prisma, migration SQL và catalog Supabase Cloud của TutorNearMe-Staging. Project `tutornearme` được Supabase liệt kê là `INACTIVE`. Các truy vấn Staging chỉ đọc catalog và không đọc bản ghi người dùng.

[Đặc tả API](https://docs.google.com/document/d/1h9N2kzxgzcoaf5Svmetw2VimmRqVKmqkC1hMeK1zu74/edit) quy định hành vi. Mã nguồn cho biết đường gọi ở checkout này. Catalog Cloud xác nhận cấu trúc và quyền trên Staging. Cần bằng chứng HTTP hoặc bằng chứng triển khai riêng để xác nhận API Staging đang chạy đúng revision này.

## Sơ đồ kết nối

```mermaid
flowchart LR
  A[HTTP request] --> B[NestJS /api]
  B --> C[Admission → App session → CSRF → Roles]
  C --> D[Controller và domain service]
  B --> E[AuthFlowService và IdentitySessionGateway]
  D --> P[PrismaService và pg pool]
  E --> P
  D --> S[Storage adapter phía server]
  W[Worker trên Backend] --> P
  W --> S
  subgraph Cloud[Supabase Cloud · TutorNearMe-Staging]
    H[Supabase Auth /auth/v1]
    G[Postgres · tnm_backend]
    J[public · bảng nghiệp vụ và RLS]
    K[tnm_private · RPC và bảng nội bộ]
    R[auth · UID, identities và sessions]
    O[Storage /storage/v1 · private buckets]
    G --> J
    G --> K
    H --> R
    K -->|Hàm Auth được cấp quyền| R
  end
  E --> H
  P --> G
  S --> O
```

- `AuthModule` đăng ký guard theo thứ tự admission, `SupabaseAuthGuard`, CSRF, roles. Guard nghiệp vụ dùng app-session token và đối chiếu account/context qua `AccountSessionService`. `userId` trong `AuthPrincipal` là ID tài khoản nghiệp vụ. Supabase UID nằm riêng trong `authUserId`. [AuthModule](../../apps/api/src/auth/auth.module.ts) · [SupabaseAuthGuard](../../apps/api/src/auth/supabase-auth.guard.ts)
- `PrismaService` dùng một `pg.Pool` qua `PrismaPg`. Khi `NODE_ENV=production`, startup kiểm tra URL và role `tnm_backend`, gồm các cờ quyền, role membership, ownership, quyền tạo đối tượng và quyền trực tiếp vào Auth. Staging hiện có role này. Cấu hình runtime cụ thể của tiến trình API chưa được đối chiếu. [PrismaService](../../apps/api/src/prisma/prisma.service.ts)
- Mutation có `lockActiveActor` khóa dòng `public.users`, kiểm tra trạng thái/role và xác thực lại session trong transaction. Một số service dùng `lockScopedSession` trực tiếp. `tnm.actor_user_id` được đặt trong phạm vi transaction để SQL có ngữ cảnh actor. [active-actor.ts](../../apps/api/src/common/active-actor.ts) · [auth-scope.ts](../../apps/api/src/auth/auth-scope.ts)

## Luồng theo phân hệ

| Phân hệ | Đường đi trong Backend và điểm giao Supabase |
|---|---|
| Auth, OTP, OAuth, phục hồi | `AuthController` và `AuthLifecycleController` gọi `AuthFlowService`, `IdentitySessionGateway` và `IdentityProviderGateway`. Supabase Auth giữ UID, Auth identities và phiên upstream. PostgreSQL giữ auth flow, credential và grant theo account, session context và receipt cho đổi/làm mới phiên. SMS hook có controller/guard riêng và bảng receipt. [AuthFlowService](../../apps/api/src/auth/auth-flow.service.ts) · [Auth V5 SQL](../../supabase/migrations/20261112055342_auth_v5_runtime_identity_flows.sql) |
| Learner, Tutor, danh mục, tìm kiếm | `LearnersService`, `TutorsService`, `CatalogService`, `TutorDiscoveryService` và các service saved đọc/ghi dữ liệu hồ sơ, danh mục và offering. Prisma và SQL truy cập `public` và các bảng hỗ trợ như `tnm_private.saved_offerings`. [TutorDiscoveryService](../../apps/api/src/tutors/discovery/tutor-discovery.service.ts) · [SavedOfferingsService](../../apps/api/src/learners/saved-offerings.service.ts) |
| Class Post, Offering, Request, ghép lịch | `ClassesService` dùng Prisma, mutation receipt và các phép kiểm tra điều kiện/funding. `SchedulingService` enqueue candidate, claim batch bằng lease, chuẩn bị kết quả, rồi xác minh lease và ghi slots, lessons, reservation trong transaction commit. [ClassesService](../../apps/api/src/classes/classes.service.ts) · [SchedulingService](../../apps/api/src/scheduling/scheduling.service.ts) |
| Lessons, điểm danh, completion, dispute, review | `LessonsService`, `AttendanceCaptureService`, `CompletionService`, `TutorEvaluationService` và `ReviewsService` đọc `public.lessons`, các bảng attendance/completion/dispute nội bộ, cùng quy trình ghi nhận kết quả. Evidence đi qua bucket `lesson-evidence-private`. `CompletionService` kiểm tra quyền với `lesson_workflow_access` và cửa sổ tài chính trước mutation. [CompletionService](../../apps/api/src/lessons/completion.service.ts) · [AttendanceCaptureService](../../apps/api/src/lessons/attendance-capture.service.ts) |
| Finance, ví, escrow, payout | Route ví/thanh toán gọi `WalletService` và `PaymentsService`. Nhánh sandbox có guard môi trường, webhook có kiểm chữ ký, lệnh dùng receipt, worker gọi `finalize_due_lesson_escrows` và `expire_request_tuitions`. Catalog có ledger, financial accounts, reservations, earning lots và các bảng PayOS. Sự hiện diện của bảng PayOS chỉ xác nhận cấu trúc DB. [PaymentsService](../../apps/api/src/payments/payments.service.ts) · [WalletController](../../apps/api/src/wallet/wallet.controller.ts) |
| Hội thoại, lời mời, thông báo, khiếu nại | `MessagingService` lọc membership trước truy vấn hội thoại/tin nhắn và ghi mutation qua transaction. `NotificationsService` lọc `recipient_id`. `AppealsService` khóa actor, kiểm quyền/sở hữu và dùng receipt. Publication của Staging không chứa bảng ở `public` hoặc `tnm_private` tại thời điểm đọc catalog. [MessagingService](../../apps/api/src/messaging/messaging.service.ts) · [NotificationsService](../../apps/api/src/notifications/notifications.service.ts) · [AppealsService](../../apps/api/src/appeals/appeals.service.ts) |
| Chứng chỉ, video, avatar | Backend xác thực actor và đặt trạng thái/lease tại Postgres, sau đó gọi Storage private. Các luồng có validate tệp và đối chiếu trạng thái object trước khi hoàn tất. Worker xóa chứng chỉ đi theo claim → xóa Storage và xác minh → complete SQL, hoặc failed/retry. [PrivateUploadStorage](../../apps/api/src/common/private-upload-storage.ts) · [TutorDocumentsService](../../apps/api/src/tutors/tutor-documents.service.ts) · [VideoProcessingService](../../apps/api/src/tutors/video-processing.service.ts) |
| Quản trị và identity | `AdminModule` nối dashboard, records, users, tutor, identity và finance. `SuperAdminService` có nhánh Auth Admin riêng. eKYC được ghi nhận ở mức ranh giới kỹ thuật gồm account grant → DB RPC → private evidence, với kiểm chứng provider và dữ liệu định danh ngoài lượt review này. [AdminModule](../../apps/api/src/admin/admin.module.ts) · [SuperAdminService](../../apps/api/src/super-admin/super-admin.service.ts) · [EkycDbService](../../apps/api/src/identity/ekyc-db.service.ts) |

### Trình tự phiên Auth V5

```mermaid
sequenceDiagram
  participant R as HTTP caller
  participant N as NestJS Auth
  participant A as Supabase Auth
  participant P as Supabase Postgres
  R->>N: Gọi Auth API qua cookie hoặc native
  alt Đăng nhập bằng mật khẩu
    N->>P: Đọc ứng viên và grant theo account
    N->>N: Kiểm mật khẩu trong Backend
  else Đăng ký, OAuth hoặc đổi định danh chính
    N->>P: Tạo hoặc claim auth_flows theo nonce
    N->>A: Xác minh UID và phương thức
    A-->>N: Bằng chứng phiên upstream
    N->>A: Thu hồi phiên định danh tạm theo luồng
    N->>P: Hoàn tất grant hoặc chọn account theo luồng
  end
  opt Kết quả của luồng cho phép cấp phiên
    N->>P: Mở app session gắn account và grant
    P-->>N: Binding, context và revision
    N-->>R: Phiên ứng dụng và account context
  end
  R->>N: Gọi API nghiệp vụ bằng phiên ứng dụng
  N->>P: auth_v5_session_lookup theo session ID
  P-->>N: Account, context, grant và revision
  N->>P: Mutation có khóa actor và kiểm lại phiên, tùy đường gọi
```

Đổi role xác minh target grant, khóa theo source session và ghi receipt để retry. Refresh cũng có receipt gắn revision. Đổi email/SĐT chính ghi consent theo account, sau đó trigger trên `auth.users` kiểm điều kiện, cập nhật grant và đồng bộ contact đã xác minh sang `public.users`. Staging có cả ba trigger `auth_v5_*` trên `auth.users` ở trạng thái enabled. [AccountSessionService](../../apps/api/src/auth/account-session.service.ts) · [Auth V5 trên Staging](staging-review-followup.json)

### Recovery, SMS và nạp ví

```mermaid
flowchart LR
  R[Password forgot] --> F[AuthFlowService]
  F --> O[auth_recovery_outbox và DB lease]
  O --> W[Recovery worker Backend]
  W --> A[Supabase Auth]
  A --> E[Email recovery]
  A -. Khi Send SMS Hook được cấu hình .-> H[NestJS SMS signature guard]
  H --> S[auth_sms_hook_receipts: claim và finish]
  H --> J[OtpDeliveryService: adapter gửi SMS]
  D[API ví hiện tại] --> B[PaymentsService: sandbox RPC]
  P[PayOS RPC có trên Staging] --> Q[payos_receipts và retry lease]
  Q --> L[Payment intent và Ledger khi đối soát thành công]
```

- SMS hook có xác minh chữ ký raw body, claim/finish và trạng thái `unknown` để tránh gửi lại tự động. Checkout hiện đăng ký `OtpDeliveryModule` với danh sách adapter rỗng. Cấu hình GoTrue Send SMS Hook, nhà cung cấp và delivery thực tế chưa được xác minh. [OtpDeliveryModule](../../apps/api/src/auth/otp/otp-delivery.module.ts#L13) · [SmsHookService](../../apps/api/src/auth/otp/sms-hook.service.ts)
- Staging có đủ 12 hàm `payos_*`, 10 hàm cấp `EXECUTE` cho `tnm_backend`. Hai helper nội bộ có thể được gọi từ trong các RPC PayOS. `payos_topup_pending` dùng `SKIP LOCKED` và `payos_topup_post` đối chiếu số tiền late receipt. Trong source API hiện tại, đường thanh toán tìm thấy gọi sandbox RPC. Không tìm thấy handler PayOS, webhook PayOS hoặc worker PayOS trong `apps/api/src`. [PaymentsService](../../apps/api/src/payments/payments.service.ts) · [SQL PayOS](../../supabase/migrations/20261026171104_payos_late_payment_reconciliation.sql) · [Catalog Staging](staging-review-followup.json)

## Đối chiếu Staging

| Hạng mục | Quan sát trực tiếp |
|---|---|
| Migration | Cùng 82 ID giữa checkout và `supabase_migrations.schema_migrations`. ID mới nhất `20261112055342`. So khớp theo ID, chưa so hash từng file. |
| Schema `public` | 82/82 bảng bật RLS, 9 bảng FORCE RLS, 130 policies. Kiểm tra effective table privileges SELECT/INSERT/UPDATE/DELETE cho `anon` và `authenticated` cho kết quả 0 bảng. Quét này không bao gồm quyền cấp theo cột, views hoặc toàn bộ RPC. |
| Schema `tnm_private` | 72 bảng. `tnm_backend` có `USAGE`, `anon` và `authenticated` thiếu `USAGE`. |
| Auth và SQL đặc quyền | `tnm_backend` là login role, không có superuser/BYPASSRLS, thiếu table SELECT trên `auth.users` và `auth.sessions`. `public.auth02_session_lookup` và claim/complete cleanup chứng chỉ có EXECUTE cho Backend, `anon` và `authenticated` thiếu EXECUTE ở các hàm đã kiểm. |
| Storage và Realtime | Năm bucket private cho avatar, lesson evidence, identity evidence, chứng chỉ và video. Catalog có ba Storage policies. Publication `supabase_realtime` tồn tại và không chứa bảng `public` hoặc `tnm_private`. |

[Catalog Staging](staging-catalog.json) · [Đối chiếu Auth trên Staging](staging-auth-checks.json) · [Đối chiếu bổ sung Auth, PayOS và eKYC](staging-review-followup.json) · [Inventory route](api-routes.tsv) · [Tóm tắt inventory](inventory-summary.json)

Inventory AST tìm 234 route khai báo qua các module đi được từ `AppModule`. Hai route thuộc `ProvisioningController` cũ còn trong source nhưng module không nằm trong đồ thị đăng ký. Đây là kiểm tra source, chưa xác nhận routing thực tế của tiến trình đã triển khai.

Đối chiếu 143 điểm gọi `$queryRaw`/`$executeRaw` có tên hàm SQL viết trực tiếp. Cả 120 tên hàm trong `public` hoặc `tnm_private` đều hiện diện trên Staging và có ít nhất một overload `tnm_backend` được EXECUTE. Lượt tiếp theo đối chiếu thêm **26 chữ ký chính xác** trong bảng dispatch RPC của `AuthFlowService`. Cả 26 có `EXECUTE` cho `tnm_backend`, thiếu `EXECUTE` cho `anon` và `authenticated`. Chín bảng nội bộ Auth và PayOS được kiểm đều bật FORCE RLS và không cấp table SELECT/INSERT/UPDATE/DELETE trực tiếp cho `tnm_backend`. Kiểm tra metadata này chưa thực thi các RPC và chưa bao quát quyền cấp theo cột. [Điểm gọi SQL](api-sql-functions.tsv) · [Chữ ký và quyền thực thi trên Staging](staging-review-followup.json)

## Open Code Review Delegate

Review theo range `a9b0f8b..3ed93eb` để đi vào cutover Auth V5 và các thay đổi chạm Backend–DB. OCR resolve bốn nhóm rule và đưa 67 file vào danh sách review. Đã đọc trọn diff 25 file ở lượt đầu và 42 file ở lượt tiếp theo. Tổng cộng `total_files=67`, `reviewed_files=67`, `skipped_files=0`, `coverage_rate=100%` trong danh sách OCR. Có 68 mục Backend/Supabase nằm ngoài danh sách OCR (62 `default_path`, 5 `unsupported_ext`, 1 `deleted`). Các file test harness trong `apps/api/test` được đọc để kiểm tra độ tin cậy của bằng chứng. Các script thao tác Staging, trình chạy browser và mã frontend nằm ngoài phần thực thi lượt này.

### High · tài khoản signup có thể nhận phiên nghiệp vụ trước khi hoàn tất điều kiện kích hoạt

Đặc tả §4.15 và §4.19 yêu cầu hoàn thành các điều kiện eKYC và chấp thuận theo role trước `ACTIVE`, với phiên onboarding giới hạn trong thời gian chờ. `AuthFlowService.complete` hiện gọi `auth_v5_provision` rồi mở account session trong cùng transaction. SQL insert `public.users` không truyền `status`, tạo hồ sơ và grant sau khi kiểm Auth proof. Staging xác nhận mặc định `status = active` và hàm đang chạy không kiểm eKYC hoặc policy acceptance trong bước này. Ảnh hưởng là account session có thể được cấp trước cổng kích hoạt. Các API có eKYC guard riêng vẫn xét quyền theo guard của chúng.

[AuthFlowService](../../apps/api/src/auth/auth-flow.service.ts#L417) · [SQL cấp account](../../supabase/migrations/20261112055342_auth_v5_runtime_identity_flows.sql#L216) · [Kiểm tra Staging](staging-auth-checks.json)

### High · tài khoản đã bị khóa không có đường cấp phiên giới hạn theo đặc tả

Đặc tả §4.12.5 và §4.15 yêu cầu người có grant hợp lệ vẫn có thể đăng nhập vào phạm vi giới hạn để thực hiện các quyền được cho phép, gồm khiếu nại theo phạm vi. Admin có thể chuyển tài khoản sang `suspended`. Trên source và catalog Staging, `auth_v5_password_candidates`, `auth_v5_oauth_candidates` và `auth_v5_session_lookup` đều lọc `u.status = 'active'`. Trường hợp `suspended` bị loại từ bước chọn account hoặc lookup phiên. Catalog session context cũng không có cột `scope` hoặc `session_scope`.

[SQL chọn account và phiên](../../supabase/migrations/20261112055342_auth_v5_runtime_identity_flows.sql#L177) · [AdminUsersService](../../apps/api/src/admin/users/admin-users.service.ts#L98) · [Kiểm tra Staging](staging-auth-checks.json)

### High · mật khẩu được lưu theo account

Đặc tả §4.15 đặt password ở UID và cấp grant riêng cho từng role. `AuthFlowService.createAccount` nhận và băm password cho role thứ hai. Staging xác nhận `account_auth_state` có khóa chính `account_id`, `auth_v5_password_change` chỉ cập nhật account đích. Vì vậy hai role cùng UID có thể dùng hai password khác nhau và đổi mật khẩu ở một role vẫn giữ credential cũ của role kia. Test `sibling-password-not-reused` đang khẳng định chính hành vi này. [Tạo role thứ hai](../../apps/api/src/auth/auth-flow.service.ts#L802) · [SQL đổi mật khẩu](../../supabase/migrations/20261111105513_auth_v5_account_identity_credentials_sessions.sql#L390) · [Đối chiếu Staging](staging-review-followup.json)

### High · chuỗi migration eKYC phụ thuộc vào trạng thái lịch sử của Staging

Migration `20261026054619` đưa mốc kết thúc lên `06:46:03.797+00`. File kế tiếp `20261026120635` đòi định nghĩa có mốc `10:50:48.705931+00`, `11:50:48.705931+00` và checksum cố định. Kiểm tra tĩnh cho thấy cả hai mốc kỳ vọng xuất hiện 0 lần trong định nghĩa do các file trước tạo. Nếu replay từ repo, guard này sẽ từ chối khi đến migration đó. Migration `20261027020241` lại dựa vào giờ chạy chính xác của lần trước. Staging đã ghi đủ ID và ngoại lệ trong hàm hiện tại đã hết hạn, nên ảnh hưởng xác định ở khả năng dựng mới hoặc khôi phục bằng migration. [Migration yêu cầu trạng thái cũ](../../supabase/migrations/20261026120635_ekyc_tester_30_attempts_10_hour_allowance_20261026.sql#L8) · [Đối chiếu Staging](staging-review-followup.json)

### Medium · recovery phụ thuộc grant đăng nhập của đúng kênh

Đặc tả §4.15 dùng email chính đã xác minh để khôi phục, và dùng SMS khi UID chỉ có SĐT chính. `auth_v5_recovery_target` đang tái sử dụng `auth_v5_password_candidates`, nên cần grant `email_password` cho email hoặc `phone_password` cho SMS. Role có email chính đã xác minh nhưng chỉ bật phone password sẽ không được chọn khi yêu cầu recovery email. Nhánh SMS cũng không kiểm UID có email chính hay không. Catalog Staging xác nhận hàm recovery đang dùng password-candidate RPC. [SQL recovery](../../supabase/migrations/20261112055342_auth_v5_runtime_identity_flows.sql#L254) · [Đối chiếu Staging](staging-review-followup.json)

### Medium · hủy phương thức thiếu xác thực lại

Đặc tả §4.15 yêu cầu xác thực lại và xác nhận account khi hủy liên kết. `DELETE /auth/methods/:method` dùng app session và `operationId`, rồi `unlinkMethod` gọi thẳng `auth_v5_grant_unlink`. RPC Staging xác minh phiên, account và giữ ít nhất một phương thức hợp lệ. Đường gọi này chưa có bằng chứng xác thực lại trước khi đổi grant. [AuthFlowService.unlinkMethod](../../apps/api/src/auth/auth-flow.service.ts#L905) · [SQL hủy grant](../../supabase/migrations/20261112055342_auth_v5_runtime_identity_flows.sql#L405)

### Medium · retry đổi role có thể chờ pool đang bị chính transaction giữ

Khi hai yêu cầu đổi role cùng operation chạy gần nhau, lần sau có thể tìm thấy receipt trong transaction đã lấy advisory lock. `switchReceipt(tx)` sau đó gọi `authenticate`, và `lookup` mượn connection từ pool chung qua `this.prisma`. Source cho phép `DB_POOL_MAX=1`. Khi chỉ có một connection, nhánh này chờ connection mà transaction của chính nó đang giữ, cho đến khi timeout. Đây là kết luận theo đường gọi và giới hạn cấu hình, chưa xác nhận giá trị pool của tiến trình Staging. [Lookup trong retry](../../apps/api/src/auth/account-session.service.ts#L339) · [Pool options](../../apps/api/src/prisma/prisma.service.ts#L18)

### Medium · báo cáo nghiệm thu có thể gán kết quả lịch sử cho revision mới

`auth-v5-evidence.mjs` gom các lần chạy theo project và ID bài kiểm tra, rồi ghi `sourceHead` từ checkout tại lúc tổng hợp. Runner HTTP không lưu commit hay build ID để ràng buộc đầu vào. Vì vậy file tổng hợp có thể hiện PASS dưới revision mới dù các kết quả xuất phát từ build trước. Các mã phiên shell ghi cứng cũng chỉ mô tả lần chạy lịch sử. [Tổng hợp bằng chứng](../../apps/api/test/auth-v5-evidence.mjs#L12) · [Report của HTTP runner](../../apps/api/test/auth-v5-staging-http.mjs#L792)

[Checklist OCR](ocr-coverage.csv) · [Preview](ocr-preview.json) · [Nhóm rule](ocr-rules.json) · [Findings JSON](ocr-findings.json)

Lượt tiếp theo chạy local tám suite Auth/OTP và migration tĩnh với `--no-file-parallelism`, đạt **175/175**. Hai test Node về kế hoạch restore cấu hình OTP và contract OpenAPI cũng đạt **2/2**. Các test này kiểm source, mock hoặc contract. Chưa xác minh API đã deploy, OAuth consent, gửi SMS thật, webhook PayOS hay replay migration trên một PostgreSQL mới. Các truy vấn Staging chỉ đọc catalog và định nghĩa hàm.

Lượt đầu chạy local đạt 103/103 khi chạy tuần tự. Lần chạy song song trước đó có hai timeout và một assertion lỗi ở suite chứng chỉ. Chạy riêng suite chứng chỉ với `--testTimeout 20000` đạt 24/24.

## Graphify

[Đồ thị tương tác](graphify-out/graph.html) · [Báo cáo](graphify-out/GRAPH_REPORT.md) · [Graph JSON](graphify-out/graph.json) · [Chẩn đoán](graphify-out/graph-health.txt)

Corpus gồm 229 file TypeScript thực thi và 82 migration SQL. Đồ thị có 3.834 node, 11.862 cạnh và 147 cụm. Trích xuất AST dùng 0 token LLM. Mười một file SQL chỉ có node đại diện file, thiếu ký hiệu SQL chi tiết. Chẩn đoán ghi 70 cạnh có đầu mút không phân giải, 7 self-loop và 702 cạnh có nguy cơ gộp khi dùng đồ thị vô hướng. Sơ đồ luồng ở trên được kiểm lại ở source và catalog.

Đồ thị AST vẫn dùng cùng checkout `3ed93eb`. Sơ đồ luồng trong báo cáo đã bổ sung nhánh đổi role, recovery/SMS, và ranh giới PayOS trên Staging.

- Nút kết nối nhiều gồm `AuthPrincipal` (340), `CurrentUser` (217), `public.users` (176) và `PrismaService` (96).
- Liên kết AST đáng chú ý gồm `auth_v5_primary_mirror()` ghi vào `public.users`, `ekyc_actor()` đọc `public.users` và `users_identity_v3_trg` gắn trên bảng này.
- Câu hỏi nối các cụm là `AuthPrincipal` đi qua những bước nào trước khi một transaction có thể ghi vào Postgres. Sơ đồ phiên và mục kết nối mô tả đường gọi, nơi xác minh lại phiên và ranh giới quyền.
