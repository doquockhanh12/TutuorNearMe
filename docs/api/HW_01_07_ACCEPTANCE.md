# Nghiệm thu HW-01–HW-07

Ngày 01/12/2026, giờ Việt Nam. Nhánh TutorNearMe `rebuildallsrouce`, HEAD `f8f07fb1194104f0f076ddd22d83cf66d32efb23`. Thay đổi HW trong worktree chưa commit. Các thay đổi Tutor Rewards có sẵn trong worktree được giữ riêng khi kiểm tra phạm vi.

## Nguồn đối chiếu

- API §4.6, hai checklist nghiệm thu HW và đoạn FilePolicy/phân phối ở §4.16. Revision `AHj4eMQZHSaICVpSFw8SbA_od528eHS_Lxy9VM_rbnlLEnpOLudNj4q3fO-nmXRDu4vcD3XhfDRRphw19vj1g9Va98oUqmWkMlMLPVSyTFY`. [API Specification](https://docs.google.com/document/d/1h9N2kzxgzcoaf5Svmetw2VimmRqVKmqkC1hMeK1zu74/edit)
- Vòng đời F.4, nghĩa vụ giao tài liệu và điều kiện closeout. Revision `AHj4eMRAy4x_6srCkLggEf0KOPNBoHuRXCBd07fq_HE1j1-f_EGuAvyEgacYmcqL22gpZ-BhlNiDEGYBYMyUc3B3iygWnbsW3VTav7cOyLM`. [Kiểm soát vòng đời lớp học](https://docs.google.com/document/d/1ZbFDT1kEEf8WPzgW-lC01UrfUuuWkgfDES-TDqZovWk/edit)
- Bảo mật, bốn đoạn về mốc thời gian, tuần tự/version, khóa/phân phối và cleanup. Revision `AHj4eMRBbIirSa0GSm3hTCC2Bz3DTIymmCyvvpByyuLukMilhTyS0DLXaTAzEZaA3oUlyfYL68HCkRFA2YGyvuxiTxXqzsOO5fpoyT8diUs`. [Security Spec](https://docs.google.com/document/d/1VTlnDO_VdpvKZc_IQ_RnoFznE0gP9GSGYLUK8vxVg4o/edit)
- Quy chuẩn làm việc §§1, 6–8, 10. [Quy chuẩn làm việc](https://docs.google.com/document/d/1wVDGNHJPbthTDcFYHnnGGGnffo8Y1ZjVtBvRtxaCbgo/edit)

## Triển khai

- `lesson-materials.controller.ts` và `lesson-materials.service.ts` dùng lại luồng multipart và adapter Storage private. Giữ POST/GET/GET download/POST grade, bổ sung PATCH và DELETE trên bài nộp. List trả quyền do server quyết định, kể cả khi trạng thái chờ chấm nằm ở trang khác. Tải thật của Tutor ghi khóa trước khi đọc file. Sau khi đọc và kiểm SHA-256, service xác nhận lại quyền và đúng version trước khi trả attachment.
- `20261201100000_homework_submission_lifecycle.sql` tuần tự hóa intent, sửa, xóa, tải và chấm qua cùng thứ tự khóa. Lần đầu dùng thời điểm Storage xác nhận object và cutoff nghiêm ngặt. Các lần nộp lại chỉ mở khi lượt trước đã chấm. Lưu version, tombstone và receipt để replay không nhân đôi hoặc hồi sinh bài đã xóa. Worker xác minh danh tính object trước khi xóa và chỉ xác nhận công việc sau khi Storage báo object đã biến mất. `20261201101500_homework_unknown_storage_receipt.sql` giữ intent đã cấp ở trạng thái chờ đối soát khi qua hạn nhưng chưa có bằng chứng Storage. Storage upstream chờ lưu bytes hoàn tất trước bước ghi metadata. [Supabase Storage uploader](https://github.com/supabase/storage/blob/master/src/storage/uploader.ts#L175-L198)
- Prisma, OpenAPI và inventory conformance đã đồng bộ phần HW. Web sử dụng API thật trên chi tiết lớp Learner/Tutor cho giao đề, nộp, thay, xóa, tải, chấm và sửa điểm. UI dùng `submissionState` và quyền từng item, hiển thị hạn lần đầu và trạng thái chờ chấm riêng.
- ERD ghi public projection, private revisions, intent, tombstone và queue cleanup. [Draft PR IE_104_ERD #1](https://github.com/doquockhanh12/IE_104_ERD/pull/1)

Mốc đọc source trong worktree gồm `apps/api/src/lessons/lesson-materials.controller.ts:84` cho PATCH/DELETE, `lesson-materials.service.ts:79` cho worker và `:260` cho cấp tải, migration `20261201100000_homework_submission_lifecycle.sql:151` cho RPC và `:443` cho claim cleanup, `apps/api/prisma/schema.prisma:1182` cho schema và `apps/web/src/features/domain/LessonHomework.jsx:205` cho giao diện quyền theo đề. Luồng cũ dùng timestamp lúc complete, cho nộp các lượt song song hoặc để việc tải thành công làm mốc khóa đã được thay ở các nhánh này.

## Checklist nghiệm thu

**Local RPC** là PostgreSQL PGlite có fixture Auth/Storage kiểm soát. **API + Staging** là NestJS qua HTTP loopback đến Supabase dự án `gxplhjprdiomwdrmjwge`. **Chromium + Staging** qua Web và API local, dùng Auth, DB và Storage Staging. Không dùng Docker.

| # | Nhóm nghiệm thu §4.6 | Bằng chứng |
|---|---|---|
| 1 | Đề ready bất biến | PASS Local RPC với trigger. API + Staging kiểm tra replay giao đề và không có thao tác PATCH/DELETE đề. |
| 2 | Storage trước/đúng/sau hạn | PASS Local RPC với ba mốc chính xác. PASS API + Staging ở hai phía cutoff. |
| 3 | Nộp lại không dùng hạn lần đầu | PASS API + Staging. |
| 4 | Ba lượt nộp lại, tuần tự qua từng lần chấm | PASS API + Staging trên đề `558d0108-a9f0-44f5-b58c-3b9eb4f77268`. |
| 5 | Điểm 0, tải chưa chấm và chấm nhầm bài | PASS Local RPC cho guard. Điểm 0 và khóa nộp khi chưa chấm được xác nhận thêm trên API + Staging. |
| 6 | Race hai intent cùng chu kỳ, stale intent, replay | PASS race hai multipart thật qua API + Staging. Local RPC kiểm stale intent và replay sau khi đổi chu kỳ. |
| 7 | Sửa/xóa lượt đầu trước hạn và trước tải | PASS API + Staging. ID và thứ tự giữ nguyên khi sửa, version tăng, xóa không thể hồi sinh bằng replay. |
| 8 | Sửa/xóa lượt nộp lại sau hạn cũ | PASS API + Staging, thay file, Learner tải đúng bytes và xóa lượt nộp lại sau cutoff; Chromium + Staging kiểm thao tác xóa lượt nộp lại. |
| 9 | Mất ACK và lỗi tải vẫn giữ khóa | PASS lỗi tải trong fixture service và Chromium. PASS API + Staging cho upload mất ACK và intent chưa có bằng chứng, với 503 thử lại được. |
| 10 | Thứ tự tải/sửa/xóa/chấm và tải đúng version | PASS các thứ tự được mô phỏng tại Local RPC và service. Staging xác nhận HTTP HEAD trung tính, Tutor GET khóa, tải trả đúng byte, xóa bị chặn sau khóa. Chưa có đủ mọi cặp tranh chấp đồng thời trên Staging. |
| 11 | Cleanup file thay thế thất bại và file bị từ chối | PASS Local RPC cho claim đúng key, giữ version hiện hành và xử lý lỗi verify. PASS Staging cho worker xóa và xác minh mất file quá hạn sau lease. |
| 12 | Deadline cũ không quét bài nộp lại | PASS Local RPC qua chuẩn bị lượt nộp lại sau cutoff và từ chối claim cleanup. API + Staging tải và chấm các lượt sau cutoff. |
| 13 | Revision điểm và lịch sử | PASS Local RPC, API + Staging và Chromium + Staging. |
| 14 | Role, ownership và quyền RPC | PASS Local RPC cho tài khoản không tham gia, role sai và quyền thực thi anon/authenticated/service_role bị thu hồi; xác minh grant của migration trên Staging. |
| 15 | Chấm sau quyết toán theo guard | PASS Local RPC với fixture có bản ghi quyết toán. BLOCKED Staging do chưa tìm thấy lớp đã ghi Ledger đáp ứng guard chấm và thuộc đúng cặp QA hiện hành khi chạy `--settled-only`. |
| 16 | Nghĩa vụ chấm không giữ Ledger | PASS Local RPC đối chiếu kết quả đánh giá nghĩa vụ trước/sau bài chưa chấm. API + Staging đối chiếu snapshot Ledger của lớp thử trước/sau chấm. |
| 17 | Lịch sử có nhiều bài chưa chấm | PASS Local RPC, kèm dữ liệu legacy trùng key, không điền giờ tải giả. Staging kiểm giữ nguyên dữ liệu trước và sau migration. |
| 18 | Web E2E, refresh và nhiều tab | PASS Chromium + Staging thử bằng hai phiên thật, thay file, tải, refresh tab Learner, chấm 0, sửa nhận xét, nộp lại và xóa lượt mới. |

## Migration và bộ lệnh

- Staging preflight PostgreSQL rollback và chạy `plpgsql_check` lúc 05:58:43. Áp dụng migration lúc 06:00:05. Trước/sau áp dụng đều có 3 bài nộp, 2 revision điểm, 3 lớp đã quyết toán, 25 giao dịch Ledger `posted`; checksum hàng nộp `ac9dd330778e7954d1bb9640caea3d35`.
- `node test/homework-lifecycle-staging-migration.mjs --verify` trong `apps/api` lúc 06:06:22 xác minh phiên bản `20261201100000`, SHA-256 chuẩn hóa `f2a970d22ed50819ef80527c881eef394f2933cfc305ab00c6f82126590f3531`, RPC backend và private schema. Sau fixture HTTP, có 8 bài nộp, 6 revision điểm, số lớp đã quyết toán và giao dịch `posted` vẫn là 3 và 25.
- Migration `20261201101500` preflight rollback lúc 06:11:15, áp dụng lúc 06:11:50 và đọc lại lúc 06:12:07. SHA-256 `4b775f4078674eb4696e28592a0b61669ce736ad26ce8aca488e4835e557ee10`. Cả ba lần đọc ghi nhận 14 bài nộp, 10 revision điểm, 3 lớp đã quyết toán và 25 giao dịch `posted`, với cùng checksum `617ded8f1161917daf89beff0c1c3a82`.
- Migration `20261201102000` preflight rollback lúc 06:17:50, áp dụng lúc 06:18:07 và đọc lại lúc 06:18:58 với lệnh tương ứng và cờ `--cleanup-signal`. SHA-256 `835dbcec2df37c186d02c57ed488e1f5dfdd52d89d1c249dd9c6326cbb43e2df`. Trước/sau có 17 bài nộp, 10 revision điểm, 3 lớp đã quyết toán, 25 giao dịch `posted` và cùng checksum `f7f580cce7205f02ffda1eb107cdb50b`. RPC cảnh báo chỉ dùng phía backend. Backlog quá tuổi ở lần đọc Staging là `false`.
- `node node_modules/vitest/vitest.mjs run --no-file-parallelism --testTimeout=35000 --hookTimeout=60000 src/lessons/homework-submission-lifecycle.migration.spec.ts src/lessons/class-material-obligations.migration.spec.ts` trong `apps/api`. PASS 16/16 với cả hai migration, bắt đầu lúc 06:11:23.
- `node node_modules/vitest/vitest.mjs run test/openapi.spec.ts src/lessons/lesson-materials.spec.ts --no-file-parallelism --testTimeout=35000 --hookTimeout=60000` trong `apps/api`. PASS 48/48, lúc 06:07.
- Chạy lại cả bốn suite API, OpenAPI, migration HW và nghĩa vụ tài liệu trên mã cuối lúc 06:19:37. PASS 66/66 trong 35,93 giây, gồm local RPC kiểm trạng thái backlog và worker local kiểm phát cảnh báo sau lần quét định kỳ.
- `node test/homework-lifecycle-staging.mjs --resume=558d0108-a9f0-44f5-b58c-3b9eb4f77268` trong `apps/api`. PASS phần ba lượt nộp lại lúc 06:05:15. Lượt đầu kiểm các ca trước đó rồi nhận 429. Lượt tiếp tục dùng chính đề và bài nộp đã tạo, qua cửa sổ throttle.
- Cùng lệnh `--resume`, thêm `--resubmission-edits`, PASS lúc 06:13:14. Lớp `e4713345-ba78-4830-9b17-86cbb7e21961` có `accepted`, 0 bản ghi settlement và checksum giao dịch liên kết `6802fc0dc31eef339b261c59a595416f` cả trước và sau phần kiểm nộp/chấm. Đây là bằng chứng Ledger không đổi ở lớp chưa quyết toán.
- `node --test tests/homework-web-ui.test.js` trong `apps/web` PASS hai chế độ. Lượt `TNM_HW_WEB_STAGING=1` hoàn tất lúc 06:10:21 trên lesson `d5d93762-3f6b-47ad-8c70-64e09e54514e` và assignment `ad450418-923a-4f52-b831-38ca1d610ef1`. Browser kiểm đúng filename và bytes thay thế. Lỗi tải 503 có chủ đích thuộc lượt fixture Chromium local.
- `node node_modules/@playwright/test/cli.js test tests/e2e/learner-class-session.spec.js tests/e2e/tutor-class-session.spec.js` trong `apps/web`. Hồi quy DEMO PASS 11/11. Ca chia sẻ có cảnh báo clipboard ở trình duyệt headless. Tiến trình Vite của bộ test được đóng sau khi Playwright đã báo kết quả.
- TypeScript `node node_modules/typescript/bin/tsc --noEmit --incremental false -p tsconfig.build.json` trong `apps/api` và `git diff --check` đều PASS.

## Bằng chứng Storage

`node test/homework-storage-timing-staging.mjs` trong `apps/api` PASS trên buổi `441b3312-8bc6-4238-bced-42b3ef82acda`, đề `81b3ba76-bc85-4866-9c41-cd83edfe23c4`. Harness chỉ điều khiển trả phản hồi cho hai upload fixture. Storage ghi object và PostgreSQL đo thời gian thật. Worker đợi lease thật và chỉ chạy theo intent fixture.

| Mốc ngày 01/12/2026 giờ Việt Nam | Quan sát |
|---|---|
| `06:15:21.250522` | Storage lưu file đúng hạn. API dùng nguyên timestamp này làm `submittedAt`. |
| `06:15:30.927` | Cutoff. Replay sau cutoff của intent đã cấp nhưng chưa có object nhận HTTP 503. |
| `06:15:32.253144` | Storage lưu file muộn. API trả 409 `HOMEWORK_SUBMISSION_CLOSED` và có bản ghi cleanup. |
| `06:15:33.378281` | Backend hoàn tất verify file đúng hạn sau khi ACK bị bỏ, trả đúng một bài `74d36090-e8a7-45b6-8aeb-45050f30e586`. |

Kiểm tra sau lease xác nhận Storage không còn file muộn và queue đã ACK. File đúng hạn còn nguyên, Tutor tải đúng nội dung. Replay file đúng hạn trả lại cùng biên nhận và replay file muộn vẫn 409. Worker cũng đã dọn hai file muộn còn lại từ các lượt chạy harness bị ngắt, sau khi lọc đúng lesson, hai tài khoản, tên và SHA-256 của fixture.

## Điểm QA độc lập

| Tiêu chí | Điểm | Phần còn thiếu bằng chứng hoặc chưa triển khai |
|---|---:|---|
| Nghiệp vụ | 29/30 | Chưa có luồng đối soát intent legacy chưa rõ kết quả và chưa có ca chấm trên lớp đã ghi Ledger ở Staging. |
| Concurrency, transaction và idempotency | 24/25 | Chưa chạy đủ tổ hợp race liên hợp và lỗi Storage lặp lại trong worker thật. |
| Phân quyền, Storage và bảo mật | 17/20 | FilePolicy §4.16 còn thiếu. Cảnh báo backlog được kiểm ở mức RPC và hồi quy local, chưa quan sát cảnh báo quá tuổi ở Staging. |
| Tích hợp API/DB/Web | 14,5/15 | Mốc bằng tuyệt đối và chấm sau quyết toán mới có bằng chứng RPC local. |
| Hồi quy và bảo toàn dữ liệu | 9,5/10 | Bất biến quyền chấm và quyết toán có bằng chứng local. Snapshot Staging thuộc lớp chưa quyết toán. |
| **Tổng** | **94/100** | |

## Điều kiện chưa nghiệm thu

- FilePolicy §4.16 còn mở. Pipeline hiện có kiểm tra kích thước, tên, SHA-256, object/version và quyền, sau đó trả file private dưới dạng attachment. API hiện vẫn xử lý bytes theo cơ chế opaque của hệ thống. Chưa có nguồn phê duyệt phân loại `SCAN_REQUIRED`/ngoại lệ cùng chính sách riêng cho Office, archive và mã nguồn, cũng chưa có bằng chứng scan `CLEAN` cho luồng học tập. Task này loại ClamAV và OCR khỏi phạm vi dựng mới. Trạng thái `ready` chỉ chứng minh xác minh Storage theo pipeline hiện hành.
- Mốc đúng bằng cutoff được tái tạo chính xác bằng Local RPC. Staging dùng thời gian thật và đo hai phía cutoff.
- Intent legacy chưa có kết quả và chưa phân loại được vẫn private. Chưa có luồng đối soát thủ công cho nhóm này. `20261201102000_homework_cleanup_overdue_signal.sql` thêm tín hiệu backlog private cho worker định kỳ. Worker ghi cảnh báo nếu có mục cleanup chưa ACK sau sáu phút, tương ứng ba lần lease hai phút. Ngưỡng này dùng để vận hành.
