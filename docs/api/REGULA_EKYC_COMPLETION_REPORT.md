# Regula eKYC — kết quả triển khai source, 24/10/2026

> Cập nhật hiện hành ngày 26/10/2026: xem mục 9 cho Hybrid migration, kiểm thử OPPO và các blocker. Các mục 1–8 là bằng chứng lịch sử, không chứng minh Hybrid đã PASS. Kiến trúc Hybrid không dùng Document Web Service RFID reprocessing; xem [hợp đồng tích hợp hiện tại](../../apps/api/src/identity/REGULA_EKYC_INTEGRATION.md).


> Cập nhật kiểm thử máy thật ngày 25/10/2026 ở mục 8. Mục 1–7 là snapshot trước đó; không dùng các nhận định deployment/thiết bị ở snapshot cũ làm trạng thái hiện hành.

**Kết luận: IMPLEMENTED / OFFLINE TEST VERIFIED một phần; CHƯA LIVE-E2E VERIFIED, CHƯA STAGING READY.** Không Docker, VM, emulator/simulator, điện thoại thật, stress test, sửa EC2 hoặc ghi DB/Storage Cloud. Chỉ tạo/đóng tunnel SSM tạm để GET metadata không PII. Không commit/push/deploy; các thay đổi không thuộc nhiệm vụ được giữ nguyên.

## 1. Luồng đã triển khai

- Mobile → NestJS: JWT của phiên hiện tại, start/resume/restart có operationId ổn định, challenge mới, TTL và completion flags từ server. Không nhận userId/điểm/boolean NFC làm chứng cứ. Capture luôn trả `verified:false`.
- Mobile → Document Reader: SDK BackendProcessingConfig, header gateway HTTPS cùng origin, tag/challenge, quét hai mặt/NFC/finalizePackage. Gateway giữ nguyên protocol bytes, xác minh metadata và giữ binding transaction trước upload/process. Chưa xác minh native protocol trên deployment thật.
- Regula → Backend: adapter đọc transaction/result đúng pinned schema, kiểm tra OCR/NFC, PA/CA/DS→CSCA và data-group hashes; lấy selfie từ Liveness transaction và so khớp NFC portrait. Điểm similarity đã là 0–100, không nhân 100 và không dùng distance score.
- Backend → Supabase: DB processing lease ngắn; gọi provider/Storage ngoài transaction; AES-256-GCM ảnh và số CCCD, fingerprint HMAC bằng khóa độc lập; atomic provisioning document/account/decision/audit với các integrity triggers hiện có.
- Decision Engine: 74.99→retry, 75→manual, 89.99→manual, 90→auto chỉ khi tất cả prerequisite hợp lệ. Timeout/NFC/liveness/binding/schema failures có mã lỗi riêng, không biến thành điểm thấp.
- Manual review: queue FIFO ẩn, claim nguyên tử, lease 15 phút, assignment và expectedAssignmentId bắt buộc, tải/xem ba ảnh có kiểm soát, lý do trim 10–500 ký tự, recheck lease sau giải mã. Không có tìm kiếm/chọn hồ sơ bất kỳ. Approve/reject/account/audit cùng transaction. Các route duyệt tự chọn cũ trả 410.
- Retention: ảnh đã commit hết hạn không được đọc; worker opt-in xóa tối đa 20 object/phút qua Storage API rồi ghi receipt/audit idempotent, giữ metadata bất biến. Có reconciliation upload chưa commit: chỉ object đúng bucket/path, hết TTL capture, đủ tuổi theo DB và không được evidence đã commit tham chiếu; không xóa prefix tùy ý.

## 2. API inventory trong phạm vi

Prefix dưới đây là `/api`. Tất cả được bảo vệ bởi Auth/Roles/CSRF theo transport hiện có, DTO/ownership, throttling và no-store. OpenAPI là source contract, không phải bằng chứng deployment.

| Method | Route | Quyền | Chức năng / trạng thái |
| --- | --- | --- | --- |
| POST | /identity/verification/start | learner, tutor | Start/resume/restart có operationId |
| GET | /identity/verification/challenge | learner, tutor | Challenge của chính chủ |
| GET | /identity/verification/status | learner, tutor | Trạng thái account/case và completion refs của chính chủ |
| POST | /identity/verification/document/start | learner, tutor | Intent/config gateway HTTPS |
| POST | /identity/verification/document/complete | learner, tutor | Xác thực provider evidence rồi bind/complete |
| POST | /identity/verification/face/start | learner, tutor | Intent sau Document completion |
| POST | /identity/verification/face/complete | learner, tutor | Xác thực Active Liveness và match server-side |
| POST | /identity/verification/submit-provider | learner, tutor | Decision + encrypted persistence; vẫn fail-closed khi chưa bật finalization |
| POST | /identity/verification/submit | learner, tutor | Legacy không có provider proof: 409 |
| POST | /v2/transaction/start | learner, tutor | Opaque Document SDK start; chưa live-verified |
| POST | /v2/transaction/{transactionId}/process?encrypted=true | learner, tutor | Metadata/binding trước process |
| POST | /v2/transaction/{transactionId} | learner, tutor | Metadata/binding trước upload |
| POST | /v2/liveness/start; /v2/liveness; /v2/liveness/video | learner, tutor | **BLOCKED 503 KYC_SDK_PROTOCOL_UNVERIFIED**, không forward upstream |
| POST | /admin/identity/reviews/claim-next | admin | Claim blind queue, không nhận target user/session |
| GET | /admin/identity/reviews/current | admin | Chỉ phân công hiện tại |
| GET | /admin/identity/reviews/current/evidence/{kind}?expectedAssignmentId=… | admin | Binary ảnh private theo assignment/lease; không trả object URL |
| POST | /admin/identity/reviews/current/approve | admin | Tất cả checks + similarity vùng manual + ba ảnh đã đọc + lý do |
| POST | /admin/identity/reviews/current/reject | admin | Assignment/lease + lý do; không override security checks |
| GET/POST | Các route Admin identity browse/detail/history/approve/reject tự chọn cũ | admin | Retired 410; Super Admin không có silent verification bypass |

## 3. Source files

Đường dẫn theo workspace. Đây là phạm vi tác vụ eKYC, không phải toàn bộ dirty tree có sẵn.

| Nhóm | Files tạo/sửa |
| --- | --- |
| Identity API / orchestration | `apps/api/src/identity/identity.controller.ts`, `identity.service.ts`, `identity.module.ts`, `regula-verification.service.ts` |
| Decision / DB / crypto | Cùng thư mục: `ekyc-db.service.ts`, `ekyc-decision.service.ts`, `ekyc-evidence.service.ts` |
| Gateway | Cùng thư mục: `ekyc-gateway.controller.ts`, `ekyc-gateway.service.ts`, `ekyc-gateway.middleware.ts` |
| Provider | Cùng thư mục: `regula-document.service.ts`, `regula-face.service.ts`, `regula-transport.service.ts`, `regula-schema.ts` |
| Admin API | `apps/api/src/admin/identity/admin-identity.controller.ts`, `admin-identity.service.ts`, `admin-identity.dto.ts`; `apps/api/src/admin/admin.module.ts` |
| Shared integration | `apps/api/src/main.ts`, `apps/api/src/common/api-error.filter.ts` — parser SDK scoped và safe error codes |
| Mobile | `apps/mobile/App.js`, `src/domain/kyc.js`, `src/services/apiClient.js`, `provider.js`, `regulaDocument.js`, `regulaFace.js`, `src/screens/RegulaDiagnostics.jsx` |
| Admin Web | `apps/web/src/features/admin/AdminIdentityReviewPage.jsx`, `identity-review.css`, `AdminApiWorkspace.jsx`; `apps/web/src/api/identityReview.js`, `client.js` |
| API tests | `src/identity/{identity.service,ekyc-db.service,ekyc-decision.service,ekyc-evidence.service,ekyc-gateway.service,ekyc-gateway.http,ekyc-workflow.migration,regula-document.service,regula-face.service,regula-transport.service,regula-verification.service,regula-finalization-negative,regula-migration-security}.spec.ts`; `src/admin/identity/admin-identity.{controller,service}.spec.ts` |
| Test fixtures / contracts | `apps/api/test/ekyc-service-fixture.ts`, `ekyc-sql-fixture.ts`, `ekyc-openapi.spec.ts`, `identity.persistence.spec.ts`, `core-phases.http.spec.ts`, `openapi.spec.ts`, `openapi-responses.mjs`, `export-openapi.mjs` |
| Client tests | `apps/mobile/tests/{apiClient,kyc,provider,regula,regulaFace}.test.mjs`; `apps/web/tests/identity-review-api.test.js` |
| Contract/docs | `docs/api/openapi.json`, `PRODUCTION_ENDPOINT_INVENTORY.md`; `apps/api/src/identity/REGULA_PROVIDER_SCHEMA.md`, `REGULA_EKYC_INTEGRATION.md`; báo cáo này |

## 4. Migration và kiểm tra Cloud chỉ đọc

Đã hoàn thiện file pending **`supabase/migrations/20261023170000_regula_ekyc_provider_finalization.sql`**, không áp dụng Cloud.

Tạo/tái sử dụng private policy/case, global transaction namespace, evidence metadata, assignments, evidence-view receipts, immutable decisions/operations; FK/unique/CHECK/index/RLS và backend-only RPCs. Canonical object path bind session/kind/hash, giới hạn ảnh 8 MiB. Giữ các trigger encrypted-document/fingerprint/account; revoke legacy finalizer/reject bypass, runtime/client table writes và audit UPDATE/DELETE. DB owner vẫn có quyền quản trị; không tuyên bố audit bất biến tuyệt đối trước owner.

Metadata đọc từ Staging `gxplhjprdiomwdrmjwge`: 48 migrations đã apply; version `20261023170000` **chưa apply**; `tnm_private.ekyc_cases`, `identity_regula_transactions` và bucket `identity-evidence-private` **chưa tồn tại**. Không có Storage objects RLS policy trong snapshot đọc hiện tại. Không đọc CCCD/ảnh/user payload và không thay grants/role/data.

## 5. Validation thực chạy

Các lệnh chạy tuần tự để hạn chế RAM. Số test ở các lần chạy lặp **không cộng thành tổng unique**.

| Command / bằng chứng | Kết quả |
| --- | --- |
| API: `npm run build` | PASS, exit 0 |
| API: `npx tsc --noEmit --incremental false` | PASS, exit 0 |
| API: scoped `npx oxlint --type-aware src/identity/ src/admin/identity/ src/main.ts src/common/api-error.filter.ts test/ekyc-service-fixture.ts test/ekyc-sql-fixture.ts test/ekyc-openapi.spec.ts test/identity.persistence.spec.ts` | **PASS, exit 0, không warning**; không chạy full repo lint |
| API: `npx vitest run src/identity/ src/admin/identity/ test/identity.persistence.spec.ts --maxWorkers=1 --no-file-parallelism` | **181 PASS, 10 SKIP**, 16 files PASS; SKIP là suite PostgreSQL opt-in, không có DB local được bật |
| API: `npx vitest run src/identity/ekyc-workflow.migration.spec.ts src/identity/regula-migration-security.spec.ts test/core-phases.http.spec.ts --maxWorkers=1 --no-file-parallelism` | **43 PASS**, gồm SQL canonical-path hardening và existing Auth/KYC HTTP gates |
| API: `npx vitest run test/ekyc-openapi.spec.ts test/openapi.spec.ts src/identity/ekyc-decision.service.spec.ts src/identity/ekyc-gateway.http.spec.ts --maxWorkers=1 --no-file-parallelism` | **63 PASS**; không xóa/giảm assertions để PASS |
| API: crypto + SQL retention rerun sau khi thêm orphan reconciliation | **28 PASS**, 3 files; kiểm tra bucket/path/age/reference, denied Storage table grants, exact deletion và một audit receipt |
| API: `npx vitest run src/identity/ekyc-db.service.spec.ts --maxWorkers=1 --no-file-parallelism` | **10 PASS**; GUC transaction-local, bounded transaction, Prisma 7 SQLSTATE mapping và giữ exception gốc |
| API: lượt regression tổng hợp cuối trong scope, gồm Identity/Admin/legacy persistence/Core HTTP/OpenAPI | **260 PASS, 0 FAIL, 10 SKIP**, 20 files; JSON evidence: [regula-ekyc-offline-results.json](regula-ekyc-offline-results.json) |
| API: rerun `regula-verification.service.spec.ts` sau canonical UUID/AAD hardening | **9 PASS**; bao gồm case UUID viết hoa không tạo đường dẫn Storage/AAD khác |
| `node test/export-openapi.mjs` | PASS: 184 operations, 198 schemas; không listen/init workers/ghi DB |
| Mobile: `node --test tests/apiClient.test.mjs tests/kyc.test.mjs tests/provider.test.mjs tests/regula.test.mjs tests/regulaFace.test.mjs` | **32 PASS**; gồm JS/JSX parse, SDK doubles, cold resume, JWT origin binding, lost-response retry. Không phải native build |
| Web: `node --test tests/identity-review-api.test.js` | **6 PASS**; cookie/CSRF, binary evidence, refresh, expected assignment, stable operation ID |
| Web: `npm run build` | PASS; cảnh báo chunk >500 kB của bundle chung, không sửa ngoài scope |
| Scoped `git diff --check` | PASS; chỉ thông báo LF/CRLF của Git |

SQL tests dùng **PGlite PostgreSQL engine offline trong process**, không container/daemon/VM, có các identity/account/audit triggers thật từ migrations. Kiểm chứng threshold, retry limit, replay/cross-owner/cross-phase, stale lease, denied grants, blind FIFO, evidence-view requirement, immutable proof/audit và rollback khi audit insert thất bại. Không phải PostgreSQL Staging multi-connection acceptance.

Đã sửa lỗi TypeScript khi tích hợp và lỗi test harness JSON-serialize Buffer; raw HTTP tests sau sửa kiểm tra nguyên byte JSON/protobuf/multipart/binary. Tất cả lượt rerun liên quan ở trên PASS.

## 6. Provider connectivity thực tế

Ban đầu GET `/api/info`, `/api/openapi.json` trên Document `127.0.0.1:8080` và Face `127.0.0.1:41101` đều **ECONNREFUSED, không có HTTP status**. Kiểm tra AWS chỉ đọc xác nhận cả hai EC2 running và SSM Online. Đã dùng hai tunnel SSM tạm (cấu hình có sẵn trong package scripts), không chạy shell/command trên EC2 và không POST PII:

| Provider | GET | HTTP | Bằng chứng |
| --- | --- | --- | --- |
| Document | /api/ping, /api/healthz | **200** | version **9.9.323286.2357**, DB template323286; không ghi license ID/serial |
| Document | /api/readyz | **400** | Readiness chưa được xác nhận; không suy đoán nguyên nhân/license |
| Face | /api/healthz | **200** | version **8.4.779.1968**; không ghi license ID/serial |
| Face | /api/readyz | **400** | Readiness chưa được xác nhận |
| Cả hai | /api/info, /api/openapi.json | **404** | Không xác nhận schema đã deploy/private SDK protocol |

Hai phiên SSM do tác vụ tạo đã được terminate sau GET; không thay đổi service/config hoặc start/stop/reboot EC2. Health200 không chứng minh NFC/Liveness hoặc readiness thành công.

Parser theo official source revisions, không coi là schema deployment thật: Document OpenAPI `b06b61096d3713db4255b7d7162002e3bf8428a0`; Face OpenAPI `ca1f7cdcbc90a466eefe618d97216ee761e5b9c9`. Chi tiết/links ở `REGULA_PROVIDER_SCHEMA.md`.

## 7. Blockers và kiểm thử sau

1. **Private Face SDK upload protocol:** không chứng minh được transaction ownership trước opaque upload từ public OpenAPI. Đang chặn 503 có chủ đích; không có flag bypass. Đã biết version deployment nhưng còn thiếu wire contract và response sample được phép dùng; readiness400 cần operator xem xét. Đây là blocker source transport còn lại, không phải chỉ thiếu test điện thoại.
2. **Chưa deploy migration/bucket/keys/HTTPS:** cần review dependencies/backup/grants và quyền apply Staging riêng. Không tự bật finalization. Tên/ngày sinh đã chuẩn hóa vẫn dùng các trường và ACL của schema identity/profile hiện có; không tuyên bố mọi trường PII đều field-encrypted.
3. **Retention deployment/provider:** worker cleanup/reconciliation đã có source và offline tests; chưa kiểm thử DELETE Storage thật và cấu hình retention phía provider. Không bật production trước khi xác minh vận hành.
4. **Chưa có concurrency trên nhiều connection:** pending double finalize, double claim/lease reassignment, restart/lost response trên PostgreSQL thật và restricted runtime role.
5. **NOT RUN theo yêu cầu:** điện thoại có NFC, camera CCCD, chip cryptography, Active Liveness, Face Match thật, native build, device end-to-end, browser visual acceptance, load/stress/full monorepo suite.

Ngưỡng 75/90 là policy, chưa có calibration từ mẫu Regula thực. Encrypted evidence không thay thế quản lý khóa, log retention và kiểm soát quyền operator. Không tuyên bố verified thật, production-ready hoặc toàn bộ eKYC đã hoạt động trên Staging.

## 8. Máy OPPO thật — 25/10/2026

**Kết luận: hai lỗi camera đã FIXED / DEVICE VERIFIED; full eKYC BLOCKED bởi license Web Service.**

### Source và regression

- `apps/mobile/src/services/regulaDocument.js`: app sở hữu hai bước chụp riêng nên bật `manualMultipageMode`, tắt `multipageProcessing` tự động; chỉ `startNewPage()` một lần khi chuyển sang mặt sau. Chụp lại mặt sau không tiến tới trang 2/3; chụp lại mặt trước reset native session/page cursor. Giữ fallback ảnh RAW_IMAGE hiện có, xóa ảnh mặt sau cũ trước retry.
- Cùng service: lấy mã RFID được SDK định nghĩa từ callback retry hoặc `rfidSessionData.status` khi có; không đưa raw exception message/results ra UI hoặc log. Lỗi không có mã chi tiết vẫn giữ `REGULA_RFID_ERROR`, không tự kết luận xác thực chip thành công.
- `apps/mobile/tests/regula.test.mjs`: kiểm tra đóng từng mặt, retry không tăng page, reset mặt trước, mã RFID an toàn và retry lỗi rồi thành công.
- Chạy `node --test tests/regula.test.mjs tests/provider.test.mjs tests/kyc.test.mjs tests/apiClient.test.mjs tests/regulaFace.test.mjs` tại `apps/mobile`: **39 PASS, 0 FAIL, 0 SKIP**. `git diff --check` trên hai file source/test: PASS. Đây là regression callback/contract, không thay thế chứng cứ máy thật.

### Bằng chứng máy thật / dịch vụ

| Hạng mục | Kết quả thực tế |
| --- | --- |
| Mặt trước tự đóng, không bấm Bỏ qua | PASS; người dùng xác nhận và hierarchy app báo hoàn thành ở hai lần quét |
| Mặt sau có ảnh, không `DOCUMENT_IMAGE_MISSING` | PASS; hierarchy app báo hoàn thành ở hai lần quét |
| NFC trước điều chỉnh provider | FAIL; dừng tại thiết lập kết nối, `REGULA_RFID_ERROR`, SDK 12; không có mã RFID sâu hơn trong callback |
| Provider transaction/gateway | Metadata GET 200, có binding transaction cho phiên; chưa chứng minh cryptography |
| File cấu hình provider thực dùng | `/opt/tnm-regula/document/config.yaml` mount vào `/app/config.yaml`; thiếu `sdk.rfid.chipVerification.enabled` |
| Bật cờ và restart riêng provider theo phê duyệt | FAIL readiness; log native xác nhận `RFID reprocessing enabled, but license doesn't support it.` |
| Khôi phục provider | PASS; SHA-256 cấu hình khớp bản gốc; `/api/healthz` 200 và `/api/readyz` 200 |
| NFC server-side / Face / submit cuối | BLOCKED / NOT RUN sau khi xác định license không hỗ trợ; không cấp verified giả |

Tài liệu chính thức: [multipage processing](https://docs.regulaforensics.com/develop/doc-reader-sdk/mobile/configuration/multipage-processing/), [server-side verification](https://docs.regulaforensics.com/develop/doc-reader-sdk/web-service/administration/server-side-verification/). Thiếu cờ là lỗi cấu hình đã xác nhận; sau khi bật mới xác nhận được thiếu quyền RFID reprocessing của license. Không suy từ `rfid:true` hay license mobile rằng Web Service đã có quyền reprocessing.

### Thao tác vận hành và khôi phục

- Chỉ project Supabase `gxplhjprdiomwdrmjwge`; không Production, không Docker local. Ngoại lệ Docker đã được người dùng duyệt chỉ để restart `tnm-docreader` trên EC2 Document Reader; không đổi Face.
- Allowance tạo phiên chỉ cho một tester, có hạn 30 phút, không đổi điều kiện chứng minh danh tính. History Staging: `20261024233712_ekyc_scoped_device_retry_allowance`, sau đó `20261024234557_ekyc_restore_device_retry_policy`. Đây là thao tác vận hành tạm qua MCP, không phải migration tính năng để tự triển khai sang môi trường khác. Giữ history và đối chiếu các version này trước lần triển khai CLI sau.
- Đã xác minh `ekyc_policy.max_attempts = 3`; hash định nghĩa `ekyc_start` khớp nguyên bản `f642cebc7e30cc51c1ef04d4b6c97bc8`. Không còn allowance tạm.
- Bản sao lưu cấu hình provider: `/opt/tnm-regula/document/config.yaml.codex-backup-20261025-nfc`, mode 0600. Bước rollback đầu sao chép nhầm mode riêng tư của backup sang config gây lỗi đọc; đã sửa mode config 0644, khôi phục nội dung gốc và kiểm chứng health/readiness. Không để provider ở trạng thái lỗi.
- SSM command khôi phục: `6673a60f-6df3-454c-9e21-08c62c3455b9`; kiểm chứng cuối: `82edaca2-02a1-4ab8-b23d-18aa84a0a573` (Success, originalConfigRestored=true, healthz=200, readyz=200). Không đưa license serial, ảnh, CCCD, token hoặc mật khẩu vào báo cáo.

### Điều kiện tiếp tục

Cần license **Document Reader Web Service cho RFID reprocessing / server-side chip verification** từ Regula, được cài qua kênh bí mật của operator. Không thể sửa source để thay thế quyền license này. Khi có license: bật lại đúng cờ đã review, kiểm tra readiness, bắt đầu challenge mới rồi kiểm tra lại NFC → Active Liveness → backend finalization. Không coi hai bước camera PASS là toàn bộ eKYC PASS.

## 9. Hybrid — triển khai và kiểm thử máy thật ngày 26/10/2026

**Kết luận: HYBRID_EKYC_E2E NOT PASSED.** Đã triển khai migration và sửa lỗi parser có bằng chứng; mặt trước tự hoàn thành trên OPPO. Upload hai mặt, NFC, PA, Liveness và quyết định cuối chưa đạt nghiệm thu. Không dùng license RFID reprocessing của Web Service làm điều kiện cho Hybrid.

### Deployment và khôi phục

- Chỉ Staging `gxplhjprdiomwdrmjwge`, dùng `npx --no-install supabase db push --linked --skip-vault --yes`; không Docker, không Production, không sửa EC2/provider config và không commit/push Git.
- Migration tính năng đã áp dụng: `20261025120451_hybrid_ekyc_independent_nfc.sql`. Dry-run trước chỉ chứa đúng migration này; thực thi SQL trong transaction rồi ROLLBACK thành công trước khi áp dụng thật.
- Khôi phục hai file migration vận hành `20261024233712` và `20261024234557` từ đúng `supabase_migrations.schema_migrations` để đồng bộ local history; không repair/xóa history hay chạy lại hai migration đã áp dụng.
- Theo quyền mở lượt thử tạm trước đó, đã xác nhận tài khoản trên điện thoại với chủ tài khoản và mapping Auth/application user; `20261025191821_ekyc_scoped_hybrid_device_retry.sql` chỉ nới counter cho đúng một tester tới tối đa 10, có hạn 30 phút. Không nới kiểm tra giấy tờ, KYC, CSRF, ownership hoặc cooldown.
- Đã đóng allowance bằng `20261025193359_restore_hybrid_device_retry_policy.sql`. Truy vấn thật xác nhận `max_attempts=3`, allowance removed và MD5 định nghĩa `ekyc_start` khớp bản gốc `f642cebc7e30cc51c1ef04d4b6c97bc8`. Không xóa cases, evidence hoặc audit.
- Bản sao trước thay đổi của 9 hàm liên quan nằm ở file Git-ignored `apps/api/.env.hybrid-restore.local.sql`; đây là bản sao định nghĩa schema để forward repair, không phải backup dữ liệu/PITR. Migration additive đã được kiểm tra rollback; không thực hiện downgrade hoặc xóa dữ liệu.

### Các lỗi xác nhận và code đã sửa

| Lỗi | Bằng chứng | Sửa / trạng thái |
| --- | --- | --- |
| `INVALID_INPUT`, thiếu `operationId` trước camera | Máy thật hiển thị trường bị từ chối; POST JSON qua localhost và Tailscale đều coi email/password là thiếu | Parser `jsonParser` chỉ mount trên NFC khiến Nest Express bỏ parser JSON toàn cục. Bọc parser riêng; HTTP regression tái hiện 2 FAIL trước sửa, 6 PASS sau sửa |
| Mobile không có correlation ID | Lỗi cũ chỉ hiện mã chung | `ApiError` giữ requestId hợp lệ; App hiển thị requestId và tên trường validation trong development, không đưa giá trị input/exception vào UI |
| SDK 26 khi bắt đầu Document | Request `5440aa25-1983-4962-ad89-6c27a19b8839`: POST transaction/start 503 `KYC_PROVIDER_NETWORK_ERROR` | Người dùng mở lại kết nối EC2; readiness 200, các request start sau đó 200, camera mở và mặt trước tự hoàn thành |
| SDK 28 khi finalize hai ảnh | Request `2d6eea96-fbc5-4deb-b3b5-52adaa9db639`: POST `/api/v2/transaction/:transactionId` 400 | FAIL chưa xác định chính xác code của lần 400 này. Thêm code đã sanitize vào log HTTP; không nới gateway validation. Sửa retry Mobile dùng lại hai ảnh và transaction nếu đã nhận, không scan lại khi chỉ finalize thất bại |
| App mất Metro | Máy thật hiện `Failed to connect to /127.0.0.1:8081`; `adb reverse --list` trống trong khi Metro/API/Tailscale/provider đều 200 | Khôi phục `adb reverse tcp:8081 tcp:8081`, kết nối lại Dev Client. Mapping này không persist qua ngắt USB |
| SDK 21 ở lượt thử sau | Người dùng báo `REGULA_LICENSE_ONLINE_ERROR; SDK 21` khi quét mặt sau | BLOCKED xử lý license online. Đây không phải bằng chứng license hết hạn hoặc quota đã hết; cần diagnostic của license/provider và kết nối tương ứng. Không bypass license |

Các file sửa trong lượt này: `apps/api/src/identity/ekyc-gateway.middleware.ts`, `ekyc-gateway.http.spec.ts`; `apps/api/src/common/api-error.filter.ts`, `http-logging.middleware.ts`, `http-logging.middleware.spec.ts`; `apps/mobile/App.js`, `src/services/apiClient.js`, `src/services/provider.js`, `tests/apiClient.test.mjs`, `tests/provider.test.mjs`; migration/history ở trên và tài liệu tích hợp này. Giữ nguyên mọi thay đổi không liên quan đã có.

### Bằng chứng kiểm thử

| Nhóm | Kết quả thực tế | Giới hạn |
| --- | --- | --- |
| Backend NFC focused | 4 files / 20 PASS | Có OpenSSL thật với chứng thư tổng hợp; không chứng minh CCCD thật hoặc trust anchor production |
| HTTP parser regression | 1 file / 6 PASS | Local Nest HTTP, xác nhận JSON thường, DTO/unknown fields, giới hạn 100KB/12MB và giữ byte SDK; không dùng DB mock làm bằng chứng Staging |
| Error envelope và HTTP safe logging | 2 files / 22 PASS | Không log body, query values, credentials hoặc raw exception |
| Mobile focused | 3 files / 34 PASS | Node unit tests; không thay thế native/device acceptance |
| Backend build | `npm run build`: exit 0 | Build không chứng minh provider/DB nghiệp vụ đã PASS |
| Runtime DB | `tnm_backend` gọi được RPC; SELECT trực tiếp NFC table bị 42501 | Truy vấn PostgreSQL Staging thật, không dùng admin role làm bằng chứng runtime |
| Schema security | RLS và FORCE RLS true; 14 constraints, 4 indexes; trust trigger enabled; 7 RPC SECURITY DEFINER có search_path pg_catalog | Runtime có EXECUTE; anon/authenticated không có EXECUTE hoặc quyền bảng NFC |
| Anonymous HTTP | Hai POST NFC đều 401 `UNAUTHENTICATED`; GET status qua HTTPS cũng 401 | Không phải coverage toàn bộ JWT/RBAC/IDOR |
| JSON qua hai đường | Sau sửa, localhost và Tailscale đều chỉ báo email sai định dạng cho cùng payload hợp lệ về cấu trúc | Xác nhận Tailscale không gây lỗi mất JSON; không khẳng định mạng luôn ổn định |
| Máy thật OPPO Android 16 | Mặt trước tự hoàn thành hai lượt, không bấm Bỏ qua | Mặt sau native capture tới finalize ở lượt đầu, nhưng server chưa xác nhận optical complete |
| NFC / Face / submit / Admin review | BLOCKED / NOT RUN | Không có CSCA; SDK 21 và upload 400 chưa đóng. Runtime DB xác nhận tester chưa có NFC capture |

Session đầu `36b189a3-6c8d-4cb8-9bf4-601309bd821a`; session sau reconnect `7e007178-aad3-45e4-bbdf-43b5dccb5c94`. Truy vấn cuối của session sau: in_progress, document_completed=false, face_completed=false, provider binding count=0. Chỉ lưu correlation IDs, không đưa ảnh CCCD/biometrics, mật khẩu, token, cookie hoặc số định danh vào báo cáo.

### Điều kiện tiếp tục

1. Lấy diagnostic license online SDK 21 và mã lỗi HTTP 400 cụ thể của upload, rồi sửa đúng nguyên nhân; không suy từ mã 21 rằng license đã hết hạn. Dịch vụ readiness 200 không chứng minh native licensing hoặc upload hợp lệ.
2. Cấu hình OpenSSL 3 và bộ CSCA Việt Nam từ nguồn tin cậy; chủ dự án xác nhận hiện chưa có bộ CSCA. Không dùng chứng thư test hoặc do Mobile cung cấp.
3. Bridge hiện chưa chứng minh khả năng truyền challenge AA tùy ý hoặc trả transcript CA có thể xác minh độc lập. PA-only vẫn không được VERIFIED. Face opaque transport vẫn giới hạn Staging tester, chưa được nghiệm thu đa người dùng/Production.
4. Khi mở lại buổi kiểm thử: giữ USB ổn định, kiểm tra reverse 8081, hai tunnel EC2 và HTTPS gateway; xác nhận lại trạng thái và lượt thử theo policy trước phiên mới. Không tự bỏ PA/AA/CA hay mở finalization để tạo PASS giả.

## 10. Authorization Service + Reverse Proxy + Regula — 2026-10-26

### Cấu hình đã xác minh

- Chỉ Staging `gxplhjprdiomwdrmjwge`; không Docker, Production hoặc migration mới. Không tự đổi quota KYC; chủ dự án đã nâng giới hạn rồi thông báo tiếp tục.
- Tái sử dụng `C:/tools/nginx/nginx.exe`, HTTP loopback 18080, Tailscale HTTPS 8443, NestJS 3000 và hai tunnel Document/Face hiện hữu. Không sửa/restart EC2.
- Bốn biến upload/grant trong API `.env` hợp lệ, TTL 300 giây, hai khóa độc lập; secret Nginx khớp backend. Không in, luân chuyển hoặc ghi lại giá trị secret.
- Sao lưu cấu hình Serve trong `apps/api/.local-secrets/` rồi chặn `/api/internal` trên cổng Tailscale 443. Giữ nguyên API gốc và proxy 8443.

### Source và contracts

- Grant service: kiểm tra đủ exp/iat/nbf/jti/sub, audience/type, thời hạn tối đa 600 giây; cap theo JWT/phiên eKYC; khóa ký phải khác khóa proxy. Kiểm tra live session/account/challenge; từ chối upload sau Document completion.
- Thêm HTTP authorize tests, negative tests cho grant hết hạn/giả, revoked session, ownership và capture đã đóng. DB/provider trong test local là synthetic, không được coi là PostgreSQL Staging acceptance.
- Nginx: log route pattern, không transaction ID/query; rate limit 429; bodyless GET/header allowlist cho auth; không tự retry opaque POST; loại application credentials khỏi upstream.
- Mobile Document: guarded synchronous SDK loading sau kiểm tra native bridge; validate origin/header khi cấu hình/gia hạn; bổ sung thông báo lỗi tiếng Việt. Không đổi verdict hoặc bỏ PA/AA/CA.
- Đồng bộ `openapi-responses.mjs`, OpenAPI và inventory: response có grantExpiresAt/Authorization, route document/transport-grant, loại 3 route Document Node gateway cũ. Các thay đổi không liên quan trong worktree được giữ nguyên.

### Bằng chứng thực tế

| Kiểm tra | Kết quả | Bằng chứng và giới hạn |
| --- | --- | --- |
| Identity + HTTP + OpenAPI | PASS | 22 files / 225 tests, 0 FAIL/SKIP; OpenSSL 3 chạy CMS fixture tổng hợp, không chứng minh CCCD thật |
| Mobile `npm test` | PASS | 53 tests, 0 FAIL/SKIP; không thay APK/E2E acceptance |
| Nginx contract + real-binary integration | PASS | 9 tests; Nginx đã cài, upstream tổng hợp và TLS localhost riêng; không gọi Regula trong bài này |
| TypeScript | PASS | `tsc --noEmit --incremental false`, exit 0 |
| Scoped type-aware lint | PASS | Grant service và hai file test, exit 0 |
| Nginx đang dùng | PASS | `nginx -t`; proxy không grant trả 401 |
| Internal authorization ở Tailscale edge | PASS | `/api/internal/ekyc/upload/authorize`: 404; `/api/auth/csrf`: 200 |
| Android: SDK và mặt trước | PASS | SDK ready; người dùng xác nhận camera tự hoàn thành, không bấm Bỏ qua |
| Android: Authorization → Nginx → Regula start | PASS | HTTP 200 / 0.527s; proxy requestId `c77f3dd879fbc30210900eb9e5a129a2` |
| Android: mặt sau/upload | BLOCKED | Người dùng báo REGULA_LICENSE_ONLINE_ERROR / SDK 21; chưa có request upload mới trong access log sau start của lượt này |
| Licensing healthcheck từ điện thoại | PASS kết nối | lic.regulaforensics.com: 200/481ms; lic2: 200/901ms; không chứng minh entitlement/quota hoặc giao thức license |
| NFC, Liveness, Face Match, final VERIFIED | BLOCKED / NOT RUN | Chưa qua Document; runtime EKYC_OPENSSL_PATH và EKYC_NFC_CSCA_FILE còn trống |

Tái hiện: từ `apps/api`, chạy `vitest run src/identity test/ekyc-openapi.spec.ts --maxWorkers=1` với EKYC_TEST_OPENSSL_PATH trỏ OpenSSL 3 cho fixture tổng hợp; từ `apps/mobile` chạy `npm test`. Lệnh Nginx tại `infra/nginx/README.md`.

### Kết luận và điều kiện tiếp tục

Proxy/upload grant đã được xác minh tới transaction start bằng phiên người dùng thật. **Chưa nghiệm thu upload hai mặt hoặc Hybrid E2E.** SDK 21 được vendor định nghĩa là lỗi xử lý license online; chưa đủ căn cứ kết luận hết hạn hay hết quota. Không tắt licensing, pinning, JWT/session registry hoặc bỏ bằng chứng để vượt lỗi.

Cần diagnostic quyền/transaction của Mobile license từ nhà cung cấp hoặc tài khoản quản trị license được ủy quyền; không gửi license key vào hội thoại. Sau khi xử lý license, thử lại mặt sau trong phiên còn hợp lệ, rồi kiểm thử NFC/Face với CSCA tin cậy và các bằng chứng mật mã bắt buộc.

## 11. Manual test follow-up: KYC_DOCUMENT_EVIDENCE_UNVERIFIED

Sau khi chủ dự án yêu cầu tự kiểm thử trên điện thoại, không tiếp tục điều khiển thiết bị hoặc gọi API hoàn tất thay người dùng. Chủ dự án gửi mã lỗi mới; việc chẩn đoán chỉ đọc kết quả đã tồn tại của đúng phiên thử nghiệm trên Staging, bằng runtime role `tnm_backend`, không ghi ảnh/CCCD/OCR thô vào log hoặc fixture.

Ba lỗi parser được xác nhận từ payload hiện hữu:

1. Có hai container `OneCandidate`, lần lượt `page_idx=1` và `page_idx=0`; parser cũ yêu cầu đúng một nên từ chối trước khi đọc các trường khác.
2. `DOCUMENT_NUMBER` (field 2) là MRZ document serial, khác `PERSONAL_NUMBER` (field 7) chứa số định danh 12 chữ số đã xuất hiện ở VISUAL/BARCODE/MRZ. Parser cũ chọn sai trường.
3. Họ tên có field status/comparison OK nhưng validity NOT_PERFORMED, không có intrinsic validity algorithm. Parser cũ coi trạng thái này như thất bại dù các nguồn so sánh hợp lệ.

Đã sửa `regula-document.service.ts` và bổ sung regression tests trong `regula-document.service.spec.ts`; cập nhật `REGULA_PROVIDER_SCHEMA.md`. Chỉ chấp nhận cặp phân loại trang 0/1 không trùng, cùng loại CCCD hợp lệ; vẫn hỗ trợ một legacy aggregate không có page index. Ưu tiên PERSONAL_NUMBER, không fallback nếu trường này mâu thuẫn; vẫn buộc dữ liệu VISUAL và đối chiếu các nguồn quang học có mặt. Name validity NOT_PERFORMED không trở thành PASS: cần comparison OK, ít nhất hai nguồn, dữ liệu nhất quán và không có check thất bại. Number/date validity, ảnh hai mặt, nonce/transaction binding, optical security và NFC độc lập vẫn được giữ.

Tách pure internal parser `parseOpticalDocumentResult` để kiểm tra payload hiện hữu mà không POST `/process` hoặc thay trạng thái phiên. Kết quả đọc lại payload hiện hữu: PASS parsing, đủ hai ảnh, national ID đúng cấu trúc, optical checks passed; không tạo verdict chip hoặc VERIFIED.

Kiểm thử cuối: 4 files / **49 PASS**, TypeScript và scoped type-aware lint exit 0. Có negative tests cho thiếu/trùng trang, khác loại giấy tờ, sai quốc gia/deprecated, validity/comparison/source check thất bại, nguồn dữ liệu mâu thuẫn và binding sai. Không chạy lại luồng thật trên điện thoại. E2E Document completion/NFC/Face sau sửa vẫn chờ người dùng kiểm thử; không coi kết quả pure parser là API hoặc eKYC acceptance.

## 12. Manual test follow-up: KYC_NFC_DOCUMENT_PROFILE_UNSUPPORTED

DG1 trong lần đọc NFC hiện hữu có document serial 9 chữ số và national ID 12 chữ số nằm riêng trong optional field của dòng MRZ đầu, theo cấu trúc 12 chữ số + hai filler + check digit. Parser cũ chỉ hỗ trợ số tài liệu mở rộng thành 12 chữ số, nên từ chối profile này dù các check digit hợp lệ.

Sửa `nfc-identity.ts` để đọc đúng trường personal number theo cấu trúc trên, giữ kiểm tra document/personal-number, ngày sinh, ngày hết hạn và composite; vẫn hỗ trợ profile extended document number. Không đoán vị trí DG13 hoặc tìm chuỗi số tùy ý. Thêm `nfc-identity.spec.ts`; cập nhật fixture DG1 tổng hợp trong `nfc-crypto.service.spec.ts` để kiểm tra profile này trong pipeline CMS/DG hash/AA hiện có. Không sửa `nfc-crypto.service.ts`, cờ test CMS/CSCA hoặc `.env` của chủ dự án.

Bằng chứng: đọc lại DG1 cache trên thiết bị và chạy parser thực tế cho kết quả PASS, chỉ xuất boolean cấu trúc; không lưu MRZ/số định danh vào fixture/log. Đây là kiểm tra parser, không phải xác nhận PA/AA/CA hoặc toàn bộ API eKYC. Focused backend: 4 files / 35 PASS với OpenSSL và chứng thư tổng hợp; TypeScript exit 0. Scoped type-aware lint exit 0, còn cảnh báo ở fixture crypto hiện hữu. Không mở camera, quét lại chip, sửa Staging hoặc chạy lại Hybrid E2E; phần này chờ kiểm thử thủ công của chủ dự án.

## 13. Face Nginx upload: SDK API_CALL_FAILED / HTTP 422 — 2026-10-26

Chuỗi lỗi thực tế: NestJS `/api/internal/ekyc/upload/face/authorize` trả 204 (cho phép), Nginx `/api/v2/liveness/start` trả 200, nhưng `/api/v2/liveness` trả 422 lúc 14:18:55 và 14:20:12 (UTC+7). Đọc log Face EC2 bằng SSM chỉ xuất metadata lỗi đã lọc: `RequestValidationError`, `type=missing`, `location=[header,x-client-key]`. Không xuất request body, ảnh, giá trị key hoặc tham chiếu giao dịch.

Nguyên nhân: nhánh Face dùng `proxy_pass_request_headers off` nhưng chưa allowlist `X-Client-Key`. Đã bổ sung riêng `proxy_set_header X-Client-Key $http_x_client_key` trong template và `C:/tools/nginx/conf/nginx.conf`. Cấu hình cũ được sao lưu trong thư mục Git-ignored `apps/api/.local-secrets/nginx/`; `nginx -t` PASS, reload exit 0. Không sửa EC2/service, Docker, `.env`, CSCA hoặc cờ test NFC.

Regression sử dụng Nginx binary thật và upstream tổng hợp: trước sửa, test nhận `x-client-key=undefined` thay vì key tổng hợp nên FAIL; sau sửa cả ba route Face start/upload/video giữ key và binary bytes, vẫn chặn Authorization/cookie/internal secret và không log key. Harness thay include secret path bằng `replaceAll` để kiểm tra được cả hai auth subrequest Document/Face. Kết quả: proxy contract/integration 11 PASS; mobile provider/Face 18 PASS. Đây không phải Liveness thật PASS.

Kiểm tra HTTPS đang chạy sau reload: anonymous POST `/api/v2/liveness/start` = 401; GET `/api/v2/liveness` = 405; GET endpoint internal authorize từ public upload origin = 404. Face private health = 200 trước reload. Không tự chụp ảnh hoặc gửi lại sinh trắc học; E2E Face sau sửa chờ người dùng thử lại trên điện thoại. Nếu còn SDK 2, cần đối chiếu status mới thay vì kết luận từ auth 204.

## 14. Face completion: KYC_PROVIDER_STORAGE_URL_INVALID — 2026-10-26

Request `8320c8ed-b3fe-4f10-b051-4115e43ffa5d`, POST `/api/identity/verification/face/complete` lúc 14:28:18 UTC+7 trả 503. Chỉ đọc metadata Face EC2 xác nhận `service.storage.type=fs`; kết quả liveness hiện hữu có code=0, status=0 và portrait scheme `fs`, với nonce/transaction path binding hợp lệ. Backend cũ đưa URI đó vào HTTP image downloader, nên origin/protocol guard từ chối đúng thiết kế. Không mở allowlist cho file URI, không tải đường dẫn filesystem từ client hoặc công khai kho ảnh.

Sửa `regula-face.service.ts`: sau khi xác minh transactionId, nonce, Active Liveness và trạng thái, gửi chip portrait cùng `livenessTransactionId` tới `/api/match` theo [contract Regula](https://github.com/regulaforensics/FaceSDK-web-openapi/blob/develop/match.yml). Face tự truy xuất kho riêng; backend kiểm tra hai single-face detections, cặp so khớp, similarity và lấy selfie evidence từ crop của detection LIVE. Crop thiếu hoặc sai định dạng bị từ chối. Không dùng ảnh selfie Mobile làm chứng cứ server.

Bổ sung fixture và regression trong `regula-face.service.spec.ts`; cập nhật `REGULA_PROVIDER_SCHEMA.md`. Trước sửa, các assertion transaction-reference/crop mới có 11 FAIL trong file Face; sau sửa, focused Face/transport/orchestration/finalization: 4 files / 57 PASS. TypeScript và type-aware lint exit 0. File backend dist hiện hữu đã chứa nhánh `livenessTransactionId`; không tự restart dịch vụ.

Kiểm tra Cloud chỉ đọc qua SSM: không thay cấu hình EC2, container, database hoặc dữ liệu sinh trắc học; không xuất URI đầy đủ, ID giao dịch, ảnh hay secret. Không sửa Nginx, `.env` hoặc cờ test NFC/CSCA ở lượt này. API Face complete sau sửa và Hybrid E2E trên điện thoại: NOT RUN, chờ người dùng thử lại. Unit/mock PASS không chứng minh Face Match hoặc VERIFIED thực tế PASS.
