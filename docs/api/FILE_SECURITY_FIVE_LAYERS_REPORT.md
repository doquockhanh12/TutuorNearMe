# File security — Backend, Web và Mobile

Ngày nghiệm thu kỹ thuật 04/11/2026. Nhánh `rebuildallsrouce`.

## Kết luận

Đã triển khai và kiểm chứng các luồng file hiện hữu trên Backend/Web. Tổng thể **PARTIAL**, còn các gate native, containment Linux và xóa vật lý sau upload TTL cần xác minh.

| Lớp | Trạng thái | Bằng chứng và giới hạn |
|---|---|---|
| 1. No execution, private quarantine | PARTIAL | Ba bucket private, bytes chưa xác nhận không được đọc/công khai, xóa thu hồi quyền ngay. Final purge sau TTL chưa chờ đủ thời gian. |
| 2. UUID, authentication, authorization | PASS | Auth thật, `tnm_backend`, IDOR/role tests, restrictive Storage policies, RPC ACL và quota MOV đồng thời. Signed upload non-upsert có TTL khoảng 2 giờ theo Supabase hiện hành, được ràng buộc horizon trong DB. |
| 3. Validation và safe decoding | PARTIAL | PDF/Sharp/FFmpeg subprocess, Windows Job Object và các test crash/native allocation/CPU/timeout đạt. Unix watchdog chưa được kiểm thử và chưa có kernel memory/disk quota tương đương. |
| 4. Integrity, selective re-encoding | PASS | SHA-256, size và reference kiểm tra lại trước delivery. Video canonical được seal bằng key riêng và pinned ETag. PDF/ảnh giữ nguyên bytes, mỗi lần đọc tính lại toàn bộ hash. MOV hoặc codec không tương thích được chuyển mã và decode/hash lại. |
| 5. Safe delivery, preview | PARTIAL | Web PDF.js đã kiểm chứng bằng Chromium trong opaque origin. Image viewer và video Range dùng quyền Backend. Android/iOS native và HTTP Admin/Learner-publication tích hợp chưa được kiểm chứng trực tiếp. |

Mobile hiện là app Verify/eKYC, chưa có màn hình upload/preview chứng chỉ, Avatar hay video. Phạm vi yêu cầu giữ các luồng file hiện hữu, nên phần này dùng regression Mobile và giữ gate native riêng.

## Những lỗi đã sửa

- PDF trước đây dùng worker thread với giới hạn heap. PDF và Sharp nay chạy trong subprocess có giám sát toàn tiến trình, môi trường không chứa secret của API, giới hạn thời gian/CPU/RAM/output và cleanup khi lỗi.
- Download trong Confirm từng có thể giữ nhiều buffer trước khi vào giới hạn parser. Dùng bulkhead chung 4 tác vụ và tối đa 16 chờ trước tải/parse. Delivery có bulkhead riêng giữ slot đến HTTP finish/close, deadline 120 giây và hủy upstream khi client ngắt.
- Owner document và Avatar từng nhận signed read URL. Các route metadata giữ shape `url` nhưng trỏ đến content route Backend cần xác thực. Web consumer đã cập nhật. Delivery kiểm tra digest và reauthorize sau Storage I/O.
- Trong kiểm thử subprocess đã phát hiện race giữa monitor kết thúc và sự kiện child `close`, gây 503 giả. Đã sửa và chạy lại cả PDF/image/video thật.
- MOV từng bị chặn ở DTO, bucket và SQL. Đã bổ sung `video/quicktime`, byte/container validation và chuyển mã có điều kiện sang MP4 H.264/AAC. File canonical có metadata/hash riêng, không dùng metadata client để xác nhận kết quả.
- Budget xử lý video được neo trước Storage I/O, dành thời gian upload/HEAD/commit trong lease 5 phút. Worker tiếp tục dùng fencing, retry, job và orphan cleanup hiện có.

## API và contract

| API | Thay đổi |
|---|---|
| `GET /api/tutors/me/documents/:id/access` | Giữ `{id,url,expiresIn}`, URL mới là authenticated Backend content route. |
| `GET /api/tutors/me/documents/:id/content` | Mới, owner-only, full hash, reauthorization, cancellation, no-store/nosniff và CSP sandbox. |
| `GET /api/users/me/avatar`, `GET /api/users/:userId/avatar` | URL trong metadata trỏ Backend, không cấp Storage read capability. |
| `GET /api/users/me/avatar/content`, `GET /api/users/:userId/avatar/content` | Mới, Learner/Tutor/Admin đọc ảnh đã xác nhận với integrity check. |
| Credential review evidence và published content | Dùng download verification chung, ràng buộc lại reference sau I/O, CSP và cancellation. |
| Video upload intent/confirm | Thêm MOV; giữ 10 video, 50 MB, 300 giây, receipts và quota atomic. |
| Video owner/reviewer/Learner playback | Giữ Range, If-Match, reauthorization, backpressure, cancellation và ETag response. Chỉ phát canonical MP4/WebM. |

Consumer ngoài workspace từng giả định `url` luôn thuộc Storage cần dùng authenticated content URL mới. Các khóa response metadata được giữ, nhưng URL yêu cầu session tại thời điểm đọc.

## Source

Backend core gồm `common/private-upload-storage.ts`, `common/private-file-response.ts`, `tutors/credential-content.ts`, `tutors/isolated-file-parser.ts`, `tutors/video-content.ts`, `tutors/video-processing.service.ts`, `tutors/private-video-stream.ts`.

Backend integration gồm document/review/video services và controllers, Avatar service/controller cùng `dto/tutor-video.dto.ts`. Các spec tương ứng và ba SQL/HTTP runners được bổ sung. Danh sách chính xác nằm trong `artifacts/staging-test/file-security/summary.local.json`.

Web gồm `package.json`, `package-lock.json`, `src/api/client.js`, `src/api/tutor-credentials.js`, `TutorCredentialsPanel.jsx/.css`, `CredentialPreview.jsx`, `pdf-preview.js` và ba test/harness files. Dependency mới được pin ở `pdfjs-dist@6.5.438`.

## Migration và khôi phục

Đã áp dụng riêng [20261104035943_file_security_canonical_media.sql](D:/IE106_tutor_near_me/supabase/migrations/20261104035943_file_security_canonical_media.sql) lên **gxplhjprdiomwdrmjwge** sau phê duyệt. CLI tạo file ban đầu với version `20261104034455`; tên source đã đồng bộ version được Supabase ghi nhận.

SHA-256 source `2e66ef7e020e5a73d9a6ecea6ba85d9151c18152e39ecd89aaa5215a8d9a1df9`.

Migration mở rộng whitelist MOV, thêm 5 cột nguồn/chuyển mã, CHECK ràng buộc nguồn/canonical, cập nhật commit RPC và internal Avatar digest. RLS và quyền trực tiếp của browser/runtime được giữ đóng. Đã đối chiếu migration history, constraint, function, bucket và ACL trên Staging. Snapshot definitions/ACL/bucket/constraints trước thay đổi lưu tại `artifacts/staging-test/file-security/preflight.local.json`.

DDL chạy trong transaction. Khi cần phục hồi sau commit, dừng nhận MOV và drain worker trước, dùng forward-fix có review dựa trên snapshot. Giữ cột/metadata mới và ledger/audit hiện có, tránh down migration làm mất nguồn gốc các file đã chuyển mã. Chưa diễn tập full backup/PITR restore.

## Kiểm thử thực tế

| Nhóm | Kết quả |
|---|---|
| Backend regression 23 file, gồm eKYC/Auth/CSRF | 322 PASS, 0 FAIL |
| Final HTTP content/cancellation/slow-client admission | 7 PASS, gồm lượt retest, service doubles |
| Final video focused sau sửa lease budget | 32 PASS, service/process doubles |
| PDF/image/resource containment Windows | 23 ca trong regression đạt, có parse/decode và child process thật |
| PostgreSQL nhúng | 17 canonical/ACL + 53 Blind Review assertions PASS, fixture rollback |
| FFmpeg thật Windows | 8 PASS, có HEVC 10-bit MOV tổng hợp và MP4 codec MPEG-4 chuyển H.264 |
| Web focused | 8 PASS, gồm 2 Chromium UI thật |
| Mobile regression | 53 PASS |
| Backend build/typecheck, focused lint, Web build, Prisma validate | PASS |
| Staging file lifecycle cuối | 83 assertions PASS, run `file-security-1793765499779` |
| Staging Avatar PNG/JPEG, replace/read/delete | 38 assertions PASS, run `file-security-1793765292577` |
| Staging MOV concurrency quota/input/idempotency | 36 assertions PASS, run `file-security-1793765314364` |
| Native Android/iOS, video từ iPhone thật | NOT RUN |
| Unix kernel containment, full upload-TTL purge | NOT RUN |
| Admin quyết định và Learner published playback qua phiên thật | NOT RUN; Blind Review SQL và HTTP contract doubles đã chạy |

Các lượt trước từng thất bại do test timeout 5 giây không bao gồm startup supervisor, race monitor và lỗi PDF worker trong opaque origin. Đã sửa nguyên nhân, giữ các assertion tài nguyên/bảo mật và chạy lại đạt. Web viewer dùng publisher minified worker trong data module worker với CSP riêng, sandbox vẫn chỉ `allow-scripts`.

Evidence HTTP là JSON dưới `artifacts/staging-test/<run>.local.json`. Decoder evidence tại `artifacts/staging-test/file-security-video/results.local.json`. PostgreSQL nhúng không thay thế bằng chứng concurrency đa session trên Cloud.

## Đối soát cleanup

Lần đọc Cloud lúc 04/11/2026 04:14 UTC xác nhận 0 job queued/running, 0 video fixture còn được đọc, 0 Storage object raw/canonical của các video fixture và 0 Avatar fixture active. Có 19 video fixture được tạo qua các lượt kiểm thử.

Còn 6 object chứng chỉ và 4 object Avatar tổng hợp trong quarantine, đang chờ final cleanup theo signed-upload TTL và grace period của lifecycle hiện hành. Các HTTP read đã bị thu hồi. Các log cleanup retry được giữ lại. Số đếm Storage ở đây dựa trên metadata Cloud, chưa phải bằng chứng final purge/CDN đã hoàn tất sau TTL.

## Gate còn lại

- Xác minh native Android/iOS khi có luồng generic file tương ứng. Video HEVC MOV đã dùng fixture tổng hợp, chưa đại diện mọi iPhone/HDR/rotation/audio profile.
- Unix hiện dùng watchdog RSS/CPU theo chu kỳ. Cần kernel containment phù hợp trước khi tuyên bố hard memory quota trên Linux. Disk có giới hạn output và hậu kiểm size/duration, chưa có filesystem quota cấp OS.
- Chờ final purge sau capability TTL, kiểm tra retry/lease và Storage/CDN lần nữa. Signed upload hiện có TTL khoảng 2 giờ, không được nhầm với URL đọc ngắn hạn.
- Kiểm thử phiên Admin thật cho approval/rejection và Learner published playback trên fixture được phân công hợp lệ. Không tự chọn task ngoài Blind Queue để làm test.
- Lazy PDF chunk khoảng 2,17 MB, gzip 573 kB, có cảnh báo bundle size. Browser resource ceiling là page/canvas/worker deadline, chưa có quota RAM kernel cho tab.
- Hạ tầng antivirus và kiểm duyệt tự động vẫn thuộc giai đoạn riêng. Kết quả hiện tại chứng minh technical validation/manual review contract, không chứng minh chứng chỉ do đơn vị cấp xác thực hoặc quy trình eKYC mới.

## Chạy lại

Tại `apps/api`, chạy `npx --no-install tsc --noEmit --incremental false`, `npm run build` và focused Vitest với `--no-file-parallelism --testTimeout=20000`. Chạy `node test/file-security-db.mjs <đường-dẫn-PGlite>` cho 70 SQL assertions và `node test/video-security-real.mjs` cho FFmpeg tổng hợp.

Staging runner cần phê duyệt mutation, manifest fixture Git-ignored hiện có, đúng restricted DATABASE_URL và portable decoder. Đặt `TNM_MEDIA_STAGING_GO=yes` rồi chạy `node test/file-security-staging.mjs`. Hai chế độ riêng là `TNM_FILE_SECURITY_AVATAR_ONLY=yes` và `TNM_FILE_SECURITY_QUOTA_ONLY=yes`; chạy riêng từng chế độ. Runner dừng nếu Avatar fixture đang có ảnh active và giữ cleanup/audit để đối soát.

Tại `apps/web`, `node --test --test-concurrency=1 tests/tutor-credentials.test.js tests/tutor-credentials-ui.test.js tests/credential-preview-ui.test.js` và `npm run build`. Tại `apps/mobile`, `npm test`.
