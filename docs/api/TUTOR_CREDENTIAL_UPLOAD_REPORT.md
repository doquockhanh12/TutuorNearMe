# Tutor Credential Upload & Controlled Hard Delete — nghiệm thu

Ngày: 31/10/2026 (Asia/Bangkok). Branch: rebuildallsrouce. Staging: gxplhjprdiomwdrmjwge.

**IMPLEMENTED — STAGING HARD DELETE VERIFIED cho tài liệu tổng hợp đã chỉ định.** Không kết luận production-ready hoặc toàn bộ test matrix đã chạy trên Cloud.

**Cập nhật bổ sung 31/10/2026:** hai job 18da2686-c86e-4400-b22c-1108187ebe3b và de5ab0f8-b60f-4065-88a9-b3b0feb439eb đã được người dùng cho phép retry riêng và hiện đã hoàn tất. Mục 1–7 ghi nhận giai đoạn nghiệm thu trước, khi hai tài liệu này còn được giữ lại; đối soát hiện tại ở mục 8.

## 1. Phạm vi, dependency và ownership

Giữ source upload chưa commit của nhiệm vụ trước; không reset/checkout/stash. Lead điều phối ba subagent thực tế: Backend GPT-6.1 Sol High, Frontend GPT-6.1 Terra High, QA GPT-6 Luna High. Một writer/file; Lead sở hữu shared OpenAPI, tích hợp, triển khai và bằng chứng Staging.

| Dependency đã audit | Tác động và cách xử lý |
|---|---|
| public.tutor_verification_documents | Giữ schema/status review hiện hữu; xóa hàng qua finalizer sau khi xác nhận Storage không còn object |
| uploads.replaces_document_id và removals.document_id | Hai FK RESTRICT tham chiếu document; xử lý từng tham chiếu trong transaction, không thêm CASCADE |
| upload intents / operation receipts | Khóa owner/intent, lưu hạn grant; khi hoàn tất xóa metadata upload và payload nhạy cảm, giữ binding operation tối thiểu |
| guard_tutor_credential_mutation_v3 | Chặn mọi DELETE trực tiếp, kể cả pending; chỉ finalizer NOLOGIN được xóa một job đủ hạn với lease hợp lệ; verified vẫn không được sửa review |
| public.audit_logs | Giữ actor/document/action/thời gian; không giữ nội dung file, storage key hoặc signed URL trong audit |
| Storage private bucket | Giữ PDF/PNG/JPEG, 10 MiB; xóa đúng key phía server, kiểm tra missing trước khi finalize DB |
| Auth/CSRF/RBAC | Tái sử dụng, không đổi guard, KYC, Regula hay Lesson Evidence |
| Worker | Mặc định retry các yêu cầu hard delete rõ ràng; chỉ orphan chưa confirm mới phụ thuộc flag opt-in hiện hữu |

Frontend thuộc Agent B; credential backend/migration/tests SQL thuộc Agent A; HTTP contract và runner thuộc Agent C; Lead tiếp nhận ownership sau handoff để sửa lỗi tích hợp. Không có patch cũ nào được áp dụng tự động.

## 2. API và quy trình xóa

| Method | Endpoint | Contract hiện tại |
|---|---|---|
| GET | /api/tutors/me/documents | page/limit/order; có trạng thái đang xóa riêng, không trả storage key/hash/token |
| POST | /api/tutors/me/documents/upload-intents | Giữ DTO, operationId UUID4, metadata allowlist; không còn quota 20 pending/tổng tài liệu |
| POST | /api/tutors/me/documents/:id/confirm | Đọc và kiểm tra byte thật, MIME/size/hash; chưa xét duyệt thì pending_review |
| GET | /api/tutors/me/documents/:id/access | Owner-only, URL private 60 giây; recheck sau I/O để DELETE thắng race khi mint URL |
| DELETE | /api/tutors/me/documents/:id | operationId UUID4; response id/status/canRemove:false, retryAfter và retryRequired khi cần |

DELETE HTTP 200 chỉ xác nhận trạng thái hiện tại, không mặc định đã xóa vật lý:

- deletion_requested: đã ngừng sử dụng/cấp URL mới, đang chờ đủ điều kiện hoặc retry.
- purging: worker có lease đang xử lý.
- deleted: Storage đã được xác nhận không còn object, transaction metadata/FK đã commit.

Tutor có thể yêu cầu xóa pending_upload, pending_review, rejected hoặc verified thuộc sở hữu. Verified vẫn không được tự sửa kết quả hoặc thay thế để giữ xác minh; tải lại dùng operation mới sẽ tạo ID/key mới và pending_review. Phân trang 20/trang ở client vẫn tồn tại, không phải quota số lượng tài liệu.

Chờ tối thiểu hạn signed upload cuối cùng cộng 10 phút grace, đồng thời ít nhất 61 giây từ lúc yêu cầu xóa để tránh URL xem đã cấp. Trường hợp legacy không có intent/hạn grant đáng tin cậy phải chờ bảo thủ hơn hai giờ. Supabase xác định signed upload có thời hạn hai giờ: https://supabase.com/docs/reference/javascript/file-buckets-createsigneduploadurl.

Worker dùng batch tối đa 10, lease 5 phút, retry backoff khi lỗi. DELETE chỉ thử xử lý đúng tài liệu được yêu cầu; timer mỗi phút xử lý job đã được yêu cầu. Không giữ transaction DB trong lúc gọi Storage. Xóa object thành công nhưng finalize lỗi thì job còn lại để retry; không báo deleted giả.

Sau hoàn tất: xóa document, upload metadata, removal row, coordination job; gỡ replacement FK và dữ liệu liên quan trong payload. Giữ receipt tối thiểu để operation cũ không tạo lại intent mới. Không có storage key/fileName/issuer trong receipt đã hoàn tất.

Frontend có xác nhận xóa vĩnh viễn, busy/error/retry, giữ operation ID qua refresh trong sessionStorage, tách mục đang xóa, không còn nút xem/thay thế cho tài liệu đang xóa. Chỉ loại bỏ hoàn toàn khi backend trả deleted hoặc list đã không còn hàng. Không đổi thiết kế tổng thể hay DEMO mode.

## 3. Migrations đã áp dụng và lỗi được sửa

| Version thực tế | Migration | Kết quả |
|---|---|---|
| 20261030174418 | tutor_credential_uploads | Đã tồn tại từ nhiệm vụ upload trước, không sửa nội dung |
| 20261030222159 | tutor_credential_controlled_hard_delete | Đã apply riêng lên Staging theo phê duyệt; thêm job/RLS/index/finalizer và thay RPC/trigger, bỏ quota 20 |
| 20261030222627 | tutor_credential_finalizer_execute_acl | Migration sửa tiếp, đã apply; thu hồi EXECUTE bằng đúng owner và kiểm tra ACL sau đổi owner |

File migration đầu được CLI tạo với version 20261030221156; file sửa ACL tạo với 20261030222429. Sau apply riêng bằng MCP, tên local được đồng bộ với version thực trong history nêu trên; không sửa history hay nội dung migration đã apply, không push migration ngoài phạm vi.

Hai lỗi tìm được bằng Staging thật:

1. Sau đổi owner hàm DELETE, REVOKE từ role tạo migration không thu hồi PUBLIC EXECUTE đúng như mong muốn trên Supabase không-superuser. Postflight phát hiện runtime vẫn có EXECUTE; đã tạo migration tiếp theo, REVOKE với owner thực rồi assert quyền. Runtime gọi trực tiếp helper hiện trả SQLSTATE 42501. Không cấp quyền xóa trực tiếp cho runtime/browser/service_role.
2. Prisma 7 không deserialize được PostgreSQL void khi dùng queryRaw. Storage đã xóa nhưng finalize/failure-update bị rollback, job vẫn purging. Probe thật bằng tnm_backend tái hiện P2010 với queryRaw SELECT pg_sleep(0), trong khi executeRaw thành công. Đã đổi cả cleanup_complete và cleanup_failed sang executeRaw, thêm regression và retry chính job cũ qua API; metadata được xóa thành công, không sửa ledger hay dữ liệu để ép PASS.

Thêm các sửa nhỏ: chặn URL xem trả về sau DELETE xảy ra trong I/O; giữ binding operation cũ sau xóa; phản hồi retry/error rõ ràng; xử lý lỗi UI và operation ID ổn định; cập nhật OpenAPI riêng cho DELETE và trạng thái đang xóa.

## 4. Bằng chứng Staging

Target được duyệt: f17929a8-6dac-41ca-afcc-a78a855fc811, PNG 95 byte tổng hợp trong namespace credential-1793382295637-7c7d7bb9. Grant upload thực đã hết hạn, không sửa giờ expiry để ép test.

Trạng thái professional verified được chuẩn bị có audit bằng SQL fixture được duyệt, verification_method=synthetic_staging_fixture; không thay KYC/approval tài khoản và không coi đây là bằng chứng Admin review HTTP. Sau đó mọi thao tác xóa/ownership dùng JWT thật, NestJS, Prisma và role tnm_backend.

| Kiểm tra | Kết quả | Bằng chứng/giới hạn |
|---|---|---|
| PDF/PNG/JPEG upload, confirm, access, đăng nhập lại | PASS | Chạy lại runner upload thật sau migration; Storage object và byte được đọc lại |
| DELETE verified → ngừng access → deleted | PASS | HTTP200 trạng thái; access mới404; Storage GET đúng key trả400/not_found với nested404 |
| Anonymous / Learner / Tutor khác | PASS | DELETE lần lượt401/403/404 bằng phiên thật, không dùng service-role thay quyền |
| Body giả status/owner; WebP | PASS | Live DTO trả400, không chấp nhận trạng thái client |
| Hai DELETE đồng thời, duplicate DELETE | PASS | Hai HTTP thực, cùng một workflow; chỉ một audit hoàn tất |
| Runtime direct helper / direct table read | PASS | Thực thi bằng tnm_backend trả42501 |
| Không còn quota20 | PASS | 21 intent qua RPC trên runtime thật trong một transaction rồi rollback; không mint21 Storage grant, không phải21 HTTP upload |
| Review update / DELETE trực tiếp với session flag giả khi đang xóa | PASS | SQL thật bị trigger chặn, transaction kiểm thử rollback |
| Verified immutable / rejected được yêu cầu xóa | PASS | 5 checks SQL thật, rollback toàn bộ fixture; không phải Storage proof cho rejected |
| Storage đã mất, DB finalize lỗi rồi retry | PASS sau sửa | Lượt đầu dừng ở job; sau sửa void, retry qua API hoàn tất đúng job cũ |
| New upload cùng dữ liệu tổng hợp | PASS | ID mới, pending_review; SQL regression cũng kiểm tra không kế thừa verified |
| Fresh upload-token chưa hết hạn | PASS cho phần queue | Replacement mới vẫn chờ; không rút ngắn grant để xóa sớm |
| Storage failure / DB transaction failure injection | PASS unit | Không tuyên bố đã gây lỗi nhà cung cấp thật trên Cloud |
| Full restricted-role rollback SQL suite | PASS local engine / BLOCKED trên kênh Cloud quản trị | Suite dùng SET ROLE; Cloud channel không có SET quyền tnm_backend. Quyền runtime thật đã kiểm tra riêng qua Prisma |
| Admin review và DELETE bắt đầu đồng thời ở hai connection | NOT RUN đầy đủ | Đã kiểm tra chặn UPDATE sau khi job tồn tại; không gọi đó là toàn bộ concurrent Admin workflow |
| Worker crash/restart, full2h TTL, CDN/cache/download đã cấp | NOT RUN đầy đủ | Chỉ kiểm chứng retry sau lease thật và không cấp URL mới; không chứng minh xóa bản sao đã tải về |

Đối soát PostgreSQL cuối:

| Thành phần của target | Số lượng |
|---|---:|
| Document / upload metadata / removal / deletion job | 0 / 0 / 0 / 0 |
| FK replacement còn trỏ target | 0 |
| Receipt target còn payload nhạy cảm | 0 |
| Audit hoàn tất xóa | 1 |
| Public credential không có Storage object | 0 |
| Hai tài liệu soft-delete lịch sử được giữ nguyên | 2 |
| Auth fixture rollback còn sót | 0 |

Còn một job mới do regression replacement vừa tạo; grant chưa hết hạn nên đang chờ đúng thiết kế. Không tự động dọn các tài liệu cũ đã removed. Các file giả chưa confirm vẫn theo cleanup orphan opt-in hiện hữu.

Evidence Git ignored:

- artifacts/staging-test/tutor-credentials/hard-delete-preflight.local.json: snapshot định nghĩa hàm và counts trước DDL, không chứa file/secret.
- artifacts/staging-test/tutor-credentials/hard-delete-postflight.local.json: đối soát SQL cuối.
- artifacts/staging-test/tutor-credentials/hard-delete-credential-1793382295637-7c7d7bb9-f17929a8-6dac-41ca-afcc-a78a855fc811.json: 33 PASS, 2 NOTRUN lịch sử; mục SQL NOTRUN đã được Lead bổ sung bằng chứng PASS riêng, không xóa bản ghi cũ.
- artifacts/staging-test/tutor-credentials/credential-1793382295637-7c7d7bb9/evidence.json: 138 PASS, 2 FAIL lịch sử của nhiệm vụ trước; lượt regression hiện tại thêm52 PASS. Không xóa lỗi cũ để báo sạch.
- credentials.local.json cùng thư mục run: thông tin tài khoản cũ được giữ, không in/commit.

## 5. Tests và builds thực tế

| Lệnh/nhóm | Kết quả cuối |
|---|---|
| npx vitest run src/tutors/credential-content.spec.ts src/tutors/tutor-documents.spec.ts src/tutors/tutor-profile-read.spec.ts src/tutors/tutor-profile-update.spec.ts test/tutor-credentials-contract.spec.ts test/openapi.spec.ts --maxWorkers=1 | 98 PASS / 6 files, đã chạy lại sau void fix |
| Roles, CSRF, session validity, admission, eKYC evidence/policy, lesson evidence image | 85 PASS / 7 files |
| node --test tests/tutor-credentials.test.js tests/tutor-credentials-ui.test.js tests/tutor-api-adapters.test.js tests/tutor-route-loaders.test.js tests/profileSelection.test.js | 21 PASS; UI Chromium dùng response mock, không thay cho Cloud proof |
| npm run build tại apps/api và apps/web | PASS; web còn cảnh báo chunk lớn hiện hữu |
| npx tsc --noEmit --incremental false | PASS sau void fix |
| Scoped oxlint --type-aware; node --check runners | PASS sau sửa warnings |
| OpenAPI export | 186 operations, 212 schemas; không đánh dấu các API khác là runtime PASS |
| Migration + SQL suites trên PGlite0.5.13 tạm, schema tổng hợp | PASS; không phải Supabase đầy đủ, không thay Cloud nonsuperuser proof |
| SQL immutability/rejected trên Staging | 5 PASS, rollback |

Security Advisor chỉ có INFO RLS-no-policy liên quan ba bảng private upload/removal/receipt đang intentionally deny-all cho browser/runtime direct access. Không thêm policy mở để xóa cảnh báo. Tham khảo: https://supabase.com/docs/guides/database/database-linter?lint=0008_rls_enabled_no_policy. Không kết luận toàn bộ project không có advisory khác.

## 6. File thay đổi trong lượt hard-delete

- supabase/migrations/20261030222159_tutor_credential_controlled_hard_delete.sql
- supabase/migrations/20261030222627_tutor_credential_finalizer_execute_acl.sql
- apps/api/src/tutors/tutor-documents.service.ts, tutor-documents.spec.ts
- apps/api/test/tutor-credentials-contract.spec.ts, tutor-credentials-db.sql, tutor-credentials-immutability.sql
- apps/api/test/tutor-credentials-hard-delete-staging.mjs, tutor-credentials-staging.mjs
- apps/api/test/openapi-responses.mjs, openapi.spec.ts
- apps/api/.env.example: mô tả tách requested-delete khỏi orphan flag; không đổi .env thật
- apps/web/src/features/tutor/TutorCredentialsPanel.jsx
- apps/web/tests/tutor-credentials-ui.test.js, tutor-credentials-harness.jsx
- docs/api/openapi.json, PRODUCTION_ENDPOINT_INVENTORY.md, full-api-conformance.json, báo cáo này

Giữ nguyên các file upload/parser/controller/DTO/client/CSS/dependencies đã tạo ở nhiệm vụ trước; không ghi đè thay đổi ngoài phạm vi. Không sửa Prisma models hoặc code Auth/eKYC/Lesson Evidence. Generated tsbuildinfo được trả về bytes ban đầu sau khi build xong.

## 7. Recovery và giới hạn vận hành

- Migration additive, một transaction, không backfill/purge dữ liệu cũ. Preflight giữ định nghĩa hàm để đối chiếu; không coi đây là managed backup/restore đã kiểm thử.
- Nếu gặp lỗi: ngừng nhận yêu cầu mới/dừng tiến trình worker đang lỗi khi cần, giữ job và receipt, sửa bằng migration tiếp theo; restart/retry qua endpoint. Không đặt lại trạng thái để bỏ qua Storage hay rút ngắn lease/grant thật.
- Sau khi đã xóa vật lý, không có undelete. Khôi phục nội dung cần backup được phép hoặc người dùng upload lại thành tài liệu mới pending. Không phục hồi trạng thái verified cũ.
- Chưa kiểm chứng trọn vòng TTL hơn2giờ, crash/restart nhiều process, fullAdmin-race và managed restore; chưa có antivirus chuyên dụng. Không tuyên bố production-ready.
- Requested-delete worker tự chạy mỗi phút khi backend hoạt động. TUTOR_CREDENTIAL_CLEANUP_ENABLED=false chỉ không gom thêm orphan cũ chưa confirm; không tắt retry yêu cầu xóa mới.
- Chạy backend từ source/build mới và reload frontend trước khi tự nghiệm thu. Không chạy lại runner xóa đối với ID khác khi chưa pin owner/metadata và được duyệt; target trên đã xóa nên runner không tự chọn tài liệu thay thế.

Không chạy Docker, không đổi Production, không commit/push. Không thay đổi cấu hình Supabase Auth/SMTP hay provider tiền thật.

## 8. Recovery đúng hai job Staging — 31/10/2026

Scope được phê duyệt lần này chỉ gồm:

- 18da2686-c86e-4400-b22c-1108187ebe3b (PDF tổng hợp).
- de5ab0f8-b60f-4065-88a9-b3b0feb439eb (JPEG tổng hợp).

### Chẩn đoán

Ban đầu cả hai có document/removal/upload/job, retry_required=true, attempts=1; grant và backoff đã hết hạn, Storage object không còn. Không có key dùng chung với document khác hoặc replacement FK đang trỏ vào target.

Đã kiểm tra source và dist: cả cleanup_complete lẫn cleanup_failed hiện gọi bằng executeRaw, không còn lỗi void/queryRaw đã sửa ở lượt trước. Helper thuộc tnm_credential_finalizer; trusted postgres có EXECUTE, runtime không có EXECUTE trực tiếp helper. Runtime có quyền gọi hai RPC điều phối được phép; finalizer có DELETE và SELECT(id) tối thiểu. Trigger vẫn chặn DELETE trực tiếp và yêu cầu job đủ hạn/lease hợp lệ. Hai FK RESTRICT được giữ nguyên.

Chẩn đoán bằng connection thật tnm_backend: với từng ID, claim đúng job và gọi cleanup_complete trong transaction rồi luôn rollback. Cả hai thành công; không dùng kết quả này để hoàn tất xóa hoặc báo API PASS. Không tái hiện lỗi transaction/quyền/trigger/FK tại thời điểm kiểm tra.

**Không đủ log SQLSTATE/cause của lượt thất bại trước để khẳng định nguyên nhân lịch sử.** Không suy đoán đó là FK hay quyền rồi sửa tùy tiện. Không sửa production service, trigger, RLS, grants hoặc migration trong lượt này.

### Retry và kết quả thật

Chạy NestJS hiện có trên loopback port ngẫu nhiên, cấu hình Staging và Prisma tnm_backend thật; đăng nhập đúng Tutor fixture qua Supabase Auth. Chỉ tắt hook khởi động các worker nền trong harness (Documents/Payments/Classes/eKYC) để tránh tác động job ngoài scope; không thay business method, Guard, JWT, session registry hoặc Auth/Prisma initialization.

Mỗi target dùng lại operationId remove cũ, gọi DELETE /api/tutors/me/documents/:id. Trace mạng chỉ ghi ID/phase/method/status, không URL chứa key/token hoặc nội dung tài liệu:

- GET bucket:200; DELETE đúng object đã thiếu:200; GET xác minh object:400 với not_found/nested404.
- API DELETE:200/status deleted cho cả hai.
- API DELETE lại cùng operationId:200/status deleted, không thêm audit hoàn tất.
- GET Storage riêng đúng key sau hoàn tất:400/not_found đã được kiểm tra body có nghĩa404.
- Không gọi DELETE trực tiếp lên bảng hoặc helper để bỏ qua luồng Backend.

| ID | Storage object | Document | Upload | Removal | Deletion job | Replacement FK | Payload nhạy cảm | Audit hoàn tất |
|---|---|---:|---:|---:|---:|---:|---:|---:|
| 18da2686-c86e-4400-b22c-1108187ebe3b | Không còn | 0 | 0 | 0 | 0 | 0 | 0 | 1 |
| de5ab0f8-b60f-4065-88a9-b3b0feb439eb | Không còn | 0 | 0 | 0 | 0 | 0 | 0 | 1 |

Danh sách và toàn bộ trường document không thuộc hai ID giữ nguyên; chỉ retryAfter của một job khác giảm7giây do được tính theo clock. Harness lần đầu so sánh cả countdown nên báo FAIL ở assertion này dù hai thao tác xóa đã PASS. Đã giữ evidence gốc, sửa phép so sánh loại riêng field tính toán retryAfter, không bỏ các trường trạng thái/metadata khác. Lượt kiểm tra tiếp theo 11/11 PASS, gồm replay hai API và hai target không còn trong list. Không chạy cleanup toàn bộ hoặc tạo fixture/tài liệu khác.

### File và kiểm thử lần này

- Tạo apps/api/test/tutor-credentials-retry-staging.mjs: runner bị khóa GO, pin project/runtime/account/hai ID và operationId cụ thể, ghi evidence đã lọc, không ghi mật khẩu/token.
- Cập nhật báo cáo hiện tại. Không sửa implementation/migration vì không có lỗi hiện tại được tái hiện.
- Live runner lần đầu:13 PASS,2 bản ghi state deleted,1 FAIL do countdown được giải thích trên.
- Live replay/verifier lần cuối:11 PASS/0 FAIL.
- Hai transaction chẩn đoán cleanup_complete:PASS và rollback.
- npx vitest run src/tutors/tutor-documents.spec.ts src/tutors/credential-content.spec.ts --maxWorkers=1:33 PASS/2files.
- node --check và npx oxlint --type-aware test/tutor-credentials-retry-staging.mjs:PASS.
- git diff --check:PASS; giữ toàn bộ dirty work. Không chạy build/full suite vì không thay production code/TypeScript/dependencies.

Evidence Git ignored: artifacts/staging-test/tutor-credentials/retry-two-1793404732713.local.json (giữ FAIL countdown ban đầu), retry-two-1793404841642.local.json (11 PASS), retry-two-postflight.local.json (đối soát PostgreSQL).

**Verdict: hai job đã RECOVERED/PASS.** Nguyên nhân của lần thất bại lịch sử chưa xác nhận vì thiếu log gốc; không coi retry thành công là bằng chứng xác định được nguyên nhân đó. Không thay đổi Production, không chạy Docker, không commit/push và không thay .env.
