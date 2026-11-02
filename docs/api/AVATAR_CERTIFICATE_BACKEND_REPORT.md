# Avatar & Chứng chỉ tutor — Backend/Database

Ngày: 01/11/2026. Branch: rebuildallsrouce. Staging: gxplhjprdiomwdrmjwge.

**Đã triển khai backend/database và xác minh luồng Avatar Learner/Tutor trên Staging.** Frontend giữ nguyên. Không kết luận production-ready hoặc đã kiểm thử xóa vật lý sau toàn bộ TTL.

## Quy tắc người dùng đã duyệt

- Chỉ Learner/Tutor upload, đổi và xóa avatar của chính mình.
- Learner/Tutor/Admin đã đăng nhập được xem avatar của user khác; Super Admin bị loại khỏi các API Avatar. Không sửa guard cách ly Super Admin hoặc module quản lý Admin/logs.
- Avatar chỉ PNG/JPG(JPEG), tối đa 10 MiB; không crop/resize tự động.
- Chỉ một nhóm tài liệu hiện hành: Chứng chỉ tutor, dùng lại mã certificate. Giữ PDF/PNG/JPG, cơ chế xác nhận file và hard delete hiện có.
- Tạm nhận student_card/degree/certificate/other từ client cũ, nhưng backend lưu và trả về certificate. Không thêm nhóm bằng khen hoặc giấy tờ khác riêng biệt.
- Được duyệt riêng việc apply hai migration và kiểm thử bằng tài khoản/ảnh tổng hợp trên Staging. Không thay Production/.env/Frontend.

## API

| Method | Endpoint | Quyền và hành vi |
|---|---|---|
| GET | /api/users/me/avatar | Learner/Tutor/Admin; trả avatar hiện hành hoặc null |
| GET | /api/users/:userId/avatar | Learner/Tutor/Admin; xem avatar user khác sau đăng nhập, không cần ownership để đọc |
| POST | /api/users/me/avatar/upload-intents | Chỉ Learner/Tutor; operationId UUID4, fileName, mimeType image/png hoặc image/jpeg, sizeBytes1..10485760 |
| POST | /api/users/me/avatar/:id/confirm | Chỉ owner Learner/Tutor; body chỉ operationId; backend kiểm tra object và byte thật rồi chuyển avatar hiện hành nguyên tử |
| DELETE | /api/users/me/avatar | Chỉ owner Learner/Tutor; operationId UUID4; bỏ ảnh khỏi trạng thái hiện hành, trả deletion_requested/purging/deleted đúng trạng thái thật |

Thêm Avatar không đòi client tự chọn ngày, owner, trạng thái hoặc hash. Muốn đổi ảnh: tạo intent mới, PUT byte vào signed upload URL rồi confirm. Ảnh cũ vẫn hiện hành nếu upload/confirm ảnh mới thất bại. Hai intent cạnh tranh cùng phiên bản không được âm thầm ghi đè nhau.

Các route /api/tutors/me/documents và subroutes upload-intents/confirm/access/DELETE được giữ nguyên. documentType là input tương thích đã đánh dấu deprecated trong OpenAPI; client mới có thể bỏ field này. Response luôn certificate, tên nghiệp vụ Chứng chỉ tutor. Trạng thái review pending/verified/rejected và khả năng hard delete không đổi. Frontend hiện tại vẫn có nhãn/dropdown cũ vì nhiệm vụ cấm sửa frontend.

Avatar GET trả metadata cần hiển thị, URL ký60giây và expiresIn; không trả storage key/hash/fileName riêng tư. Không có avatar thì avatar=null. URL mới không được cấp nếu ảnh đã bị thay hoặc xóa; recheck trạng thái sau Storage I/O. Không tuyên bố đã thu hồi ngay các URL đã cấp hoặc bản sao đã tải xuống.

## Tái sử dụng và ràng buộc an toàn

- Tách đúng phần transport Storage hiện có thành common/private-upload-storage.ts: bucket private, HTTPS/origin/path pinning, signed grant không upsert, timeout, đọc byte có giới hạn, nhận diện missing object và delete-then-verify. TutorDocumentsService và AvatarsService cùng dùng helper này.
- Dùng lại credentialContent/Sharp để decode PNG/JPEG thực tế, đối chiếu MIME/size và tính SHA256 phía server. Avatar không đi qua nhánh PDF. Giới hạn decode/concurrency cũ được giữ.
- Ba bảng private Avatar: uploads, slots, operations; RLS+FORCE RLS; không cấp SELECT/INSERT/UPDATE/DELETE trực tiếp cho runtime/browser/service_role. Runtime chỉ thực thi các RPC được cấp rõ ràng.
- Actor từ session đã xác minh. PostgreSQL kiểm tra role/status/ownership thêm lần nữa; không nhận ownerId từ body.
- Một active avatar/user bằng unique partial index; slot generation chống confirm stale. Transaction và khóa user/slot/intent; không giữ transaction trong lúc gọi Storage.
- Receipt idempotency cho intent/confirm/remove. Replay DELETE cũ không xóa avatar mới được tạo sau lần DELETE đó.
- Avatar cũ, intent bị hủy hoặc orphan hết hạn đi qua queue trạng thái trong upload row. Chỉ xóa vật lý khi signed upload cũ hết nguy cơ tạo lại object, có grace và lease. Worker batch10, mỗi phút, retry khi lỗi; không báo deleted trước khi Storage và DB cùng hoàn tất.
- complete/failed dùng executeRaw cho PostgreSQL void, tái sử dụng bài học từ lỗi P2010 trước đó. Sau purge không giữ key/hash/tên file; chỉ giữ binding operation tối thiểu.
- Giữ CSRF/JWT/session registry/rate limit và chính sách KYC hiện có; không tạo bypass hoặc Admin review mới.

## Migrations và dữ liệu cũ

| Version đã áp dụng | File | Nội dung |
|---|---|---|
| 20261101155738 | user_avatars_private_uploads.sql | Bucket user-avatars-private, chỉ PNG/JPEG10MiB;3bảng private, indexes, FK, CHECK, RPC và grants hẹp |
| 20261101155740 | tutor_certificates_single_category.sql | Một document_type hiện hành certificate ở bảng tài liệu và upload; chuẩn hóa receipt/command để client cũ retry được |

CLI tạo file ban đầu với version20261101154052 và20261101154104. Sau apply đúng nội dung bằng MCP, tên local đồng bộ với history thực nêu trên. Không sửa migration lịch sử đã apply hoặc push các migration khác.

Loại cũ chuyển sang legacy_document_type như lịch sử, không phải nhóm hiện hành thứ hai. Cột document_type mới default certificate +CHECK chỉ cho certificate. Cách này không UPDATE hàng verified, không tắt trigger và không thay kết quả xét duyệt. ID, storage key, hash, size, review metadata và timestamps cũ được giữ.

Preflight Staging:5document/9upload. Postflight vẫn5/9. Checksum toàn bộ trường cũ (dùng legacy_document_type để đối chiếu loại ban đầu) khớp trước/sau. Các file cũ không bị di chuyển, xóa hoặc thay thế. Test local engine cũng tạo một degree đã verified trước migration và xác nhận sau migration chỉ loại hiện hành đổi thành certificate, loại lịch sử degree và toàn bộ trường bảo vệ khác giống hệt.

Prisma schema phản ánh default certificate và legacy_document_type nullable; không thêm Prisma model private vì dự án dùng RPC/raw query cho tnm_private.

Recovery: giữ snapshot định nghĩa hàm/checksum trước DDL; xử lý lỗi bằng migration sửa tiếp. Không drop/reset bảng/bucket, không hồi sinh trạng thái verified cũ và không xóa lịch sử. Không coi snapshot DDL là managed backup/restore đã được kiểm chứng.

## Kiểm thử thực tế

| Nhóm | Kết quả | Bằng chứng/giới hạn |
|---|---|---|
| Focused unit/HTTP contract/Auth/CSRF/eKYC/Lesson/Profile regression | 217 PASS/15files | Có test adapter mock, không coi đây là Cloud E2E |
| Backend build | PASS | Source Avatar và helper Storage mới đã compile |
| TypeScript noEmit | PASS | Không dùng assertion để che lỗi implementation |
| Prisma validate | PASS | Không dùng Prisma db push/migrate lên Cloud |
| Scoped oxlint + node --check | PASS | Đã sửa warning unbound-method trong test |
| OpenAPI export | PASS |191operations/218schemas;5route mới Avatar |
| SQL Avatar + credential regression trên PGlite tạm | PASS | Ownership, generation, replacement, old DELETE replay, lease, pending TTL, cleanup; không phải Cloud Storage proof |
| Verified trước/sau migration tổng hợp | PASS | Toàn bộ metadata ngoài phân loại bảo toàn; không phải KYC hoặc Admin-review proof |
| Staging HTTP Learner/Tutor | 51 PASS/0 FAIL | Auth thật, Prisma tnm_backend, Storage PUT/download thật |
| Admin view và Super Admin bị chặn | PASS unit/SQL | Không có phiên Admin/Super Admin tổng hợp để kiểm thử live; không tự tạo/nâng role |
| Xóa vật lý Avatar sau full signed-upload TTL | NOT RUN live | Không rút ngắn expiry, không coi state queued là deleted |
| UI/frontend, CDN expiry, managed restore, load/soak | NOT RUN | Ngoài các phép kiểm tra hiện tại; không tuyên bố production-ready |

Live Staging xác minh: PNG/JPEG hợp lệ; PDF/WebP/GIF/size quá hạn/owner giả400; cross-account confirm404; upload thiếu409; PNG giả422; avatar cũ còn khi replacement lỗi; hai confirm đồng thời cùng operation chỉ tạo một avatar; Tutor xem Learner và Learner xem Tutor; byte ảnh không bị đổi; DELETE ngang user qua URL không tồn tại404; DELETE own và replay đúng trạng thái; giấy tờ cũ không đổi.

Đối soát sau test Avatar:0active avatar,0current pointer,0orphan current pointer;4object tổng hợp/4upload đang deletion_requested chờ grant hết hạn; MIME ngoài PNG/JPEG=0;2audit remove,8audit intent/confirm. Không có avatar test nào còn được trả về qua API GET. Worker cần backend đang chạy source mới để xử lý khi đến hạn.

Security Advisor trong phạm vi chỉ có INFO RLS-enabled-no-policy cho các bảng private cố ý deny-all; không mở policy để xóa cảnh báo. Tham khảo: https://supabase.com/docs/guides/database/database-linter?lint=0008_rls_enabled_no_policy. Không kết luận toàn bộ project không có advisory khác.

Evidence local được Git ignore:

- artifacts/staging-test/avatar-1793548863730.local.json:51livechecks, chỉ ghi ID/status/expected/actual cần thiết; không chứa mật khẩu/JWT/signed URL.
- avatar-certificate-preflight.local.json, avatar-certificate-postflight.local.json và avatar-certificate-invariants.local.json trong cùng thư mục: snapshot/quyền/checksum.
- Mật khẩu được đọc từ manifest fixture cũ, không ghi thêm hoặc in ra log.

## Files thay đổi trong nhiệm vụ này

- apps/api/src/common/private-upload-storage.ts
- apps/api/src/users/avatars.controller.ts, avatars.service.ts, dto/avatar.dto.ts, users.module.ts, avatars.service.spec.ts
- apps/api/src/tutors/tutor-documents.service.ts, dto/tutor-document.dto.ts, tutor-documents.spec.ts
- apps/api/prisma/schema.prisma
- apps/api/test/avatars-contract.spec.ts, avatars-db.sql, avatars-staging.mjs
- apps/api/test/tutor-credentials-contract.spec.ts, tutor-credentials-immutability.sql (fixture phù hợp category mới)
- apps/api/test/openapi-responses.mjs
- Hai migration trên; docs/api/openapi.json, PRODUCTION_ENDPOINT_INVENTORY.md, full-api-conformance.json và báo cáo này

Không sửa bất kỳ file frontend/mobile, code Auth/Super Admin/eKYC hoặc .env thật. Các thay đổi frontend/dependencies đã tồn tại từ nhiệm vụ trước được giữ nguyên. Generated build cache được trả lại bytes ban đầu sau khi kiểm tra xong. Không commit/push, không chạy Docker, không đọc/sửa Production.
