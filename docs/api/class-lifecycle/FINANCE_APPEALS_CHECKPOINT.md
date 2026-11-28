# TutorNearMe · Khiếu nại, HOLD và quyết toán

**Mã nguồn 69,25/100 theo thang G0–G10, tăng 10,25 điểm từ mốc 59. Chưa đạt mục tiêu 90/100.** Chấm trên nhánh `rebuildallsrouce`, HEAD `3ed93ebba3b39a9a5f9f5939c0ad9505c2ef7606` và các thay đổi chưa commit. [Mốc 59 và bằng chứng](IMPLEMENTATION_CHECKPOINT.md) · [Thang chấm gốc](CONFORMITY_AUDIT.md)

## Điểm theo nhóm

| Nhóm | Mốc trước | Điểm hiện tại | Căn cứ thay đổi |
|---|---:|---:|---|
| G0 · Nguồn và truy vết | 4/5 | 4/5 | Giữ cùng tiêu chí. |
| G1 · Hợp đồng, quyền và dữ liệu nền | 7/10 | 7,5/10 | Quyết định append-only, snapshot phí và dấu thời điểm closeout bất biến. |
| G2 · Đề xuất, kiểm duyệt và đồng thuận | 9/15 | 9/15 | Giữ cùng tiêu chí. |
| G3 · Nạp và giữ học phí | 7/10 | 7/10 | Giữ cùng tiêu chí. |
| G4 · Lịch và BIND | 7,5/10 | 8/10 | Solver tính phí đóng băng theo từng yêu cầu với độ chính xác 0,01 đồng và làm tròn half-up. |
| G5 · Điểm danh, khối và tài liệu | 5,5/10 | 7,5/10 | Dùng hạn từ ordinal gốc trong luồng Tutor tải tài liệu chính, homework và bổ sung. Tệp sẵn sàng khi đọc lại đúng dung lượng và SHA-256. Tệp cũ thiếu biên nhận xác minh cần đối soát. |
| G6 · Báo vắng, hủy buổi và chấm dứt | 7/10 | 7,75/10 | Admin ghi từng kết luận vắng có chứng cứ độc lập cho Learner và Tutor. Chưa hoàn thiện kiểm toán chấm dứt, cảnh cáo/khóa và xét lại khiếu nại vắng mặt. |
| G7 · Xác nhận hoàn thành và khiếu nại | 4,5/10 | 7,5/10 | Khoanh trong khiếu nại kết quả giảng dạy. Intake qua các đường API đã nối, Admin quyết định, giữ đúng cửa sổ xem xét lại gốc và chốt đúng hạn. Nội dung điểm danh, vắng mặt, tài liệu và vấn đề tài chính độc lập chưa hợp nhất hết. |
| G8 · HOLD, quyết toán và Ledger | 3/10 | 6/10 | Chốt `classCloseoutAt`, hợp các căn cứ HOLD và kiểm chứng khoản giữ gốc từ dữ liệu BIND đã ghi. Thử ghi Ledger nguyên tử cho lớp có cả buổi đã dạy và buổi cần hoàn học phí, kể cả có phán quyết giảng dạy cuối. Phạm vi ghi thử là ca không phạt, không chấm dứt trước hạn. Hàm ghi sổ vẫn ở quyền nội bộ. Còn phạt, bồi hoàn và lô thu nhập có thể rút. |
| G9 · API, RLS và vận hành | 3,5/5 | 4/5 | Đối chiếu phiên, vai trò, idempotency và ACL cho luồng mới. Vẫn thiếu đối chiếu đầy đủ quyền restriction và mọi điểm vào. |
| G10 · Tích hợp và nghiệm thu | 1/5 | 1/5 | Bằng chứng local/rollback được ghi bên dưới. Hai hành trình HTTP dương tính trên lớp Staging thật vẫn chưa có. |
| **Tổng** | **59/100** | **69,25/100** | **Thiếu 20,75 điểm so với mục tiêu.** |

## Sơ đồ điều kiện

```mermaid
flowchart LR
  A["Đủ N kết quả, hồ sơ tài liệu và đối soát escrow"] --> B["Ghi classCloseoutAt một lần"]
  B --> C["Cửa sổ khiếu nại 24 giờ"]
  D["Khiếu nại sớm đúng điều kiện"] --> E["Một hồ sơ kết quả giảng dạy và HOLD"]
  C --> E
  E --> F["Admin quyết định và xử lý xem xét lại"]
  F --> G["Hết hạn gốc và đã xử lý hồ sơ"]
  G -.-> H["Kiểm hết các căn cứ HOLD và ghi Ledger<br/>Hàm xử lý lớp không phạt còn ở quyền nội bộ"]
```

- Cửa sổ sớm của Lesson và cửa sổ sau closeout cùng dùng một hồ sơ. Bên thứ hai có thể gửi trong thời hạn gốc kể cả khi Admin đã mở xem xét lại. Phán quyết đầu tiên không tự gỡ HOLD. Chốt hồ sơ chỉ gỡ căn cứ của hồ sơ đó. [Vòng đời hồ sơ](../../../supabase/migrations/20261127191207_canonical_appeal_admin_lifecycle.sql) · [Cửa sổ tiếp nhận](../../../supabase/migrations/20261127192421_canonical_teaching_appeal_closeout_window.sql)
- Khi chốt lớp, kiểm tra N Lesson, lịch gốc, khoản giữ và phân bổ, kết quả hiện có, nghĩa vụ tài liệu và kết luận trách nhiệm. Việc giữ tiền vì tranh chấp và điều kiện ghi Ledger được kiểm tra ở bước kế tiếp. [Điều kiện chốt mốc](../../../supabase/migrations/20261127191633_class_financial_closeout_marker.sql) · [Tác vụ chốt mốc](../../../supabase/migrations/20261127192931_class_closeout_marker_worker.sql)
- Đối soát canonical sử dụng snapshot buổi, đúng người trả và hưởng tiền, đúng số khoản phân bổ, cùng giao dịch giữ tiền đã posted. Sau BIND không lấy giá niêm yết hiện tại làm căn cứ. Trigger tạo cửa sổ completion lấy N từ reservation đã BIND. `tutoring_requests` trên Staging không có cột đếm buổi mà fixture cũ dùng. [Nguồn khoản giữ](../../../supabase/migrations/20261127194744_canonical_bound_funding_evidence.sql) · [Trigger cửa sổ sau BIND](../../../supabase/migrations/20261127152001_lesson_completion_windows.sql)
- Solver và writer sử dụng snapshot phí theo yêu cầu. Lớp lịch sử thiếu chứng cứ không được gán phí hiện tại. [Snapshot phí](../../../supabase/migrations/20261127191315_prospective_class_fee_snapshot.sql) · [Snapshot cho solver](../../../supabase/migrations/20261127191843_scheduling_frozen_class_fee.sql)
- Chủ hệ thống đã duyệt mọi định dạng cho tài liệu học tập và hoãn bước quét. Backend nhận tệp đến 6 MiB, chứa trong bucket riêng, chỉ Tutor của lớp được nộp và đúng Learner/Tutor được tải. Mỗi lượt tải kiểm tra lại hash và trả dưới dạng tệp đính kèm. Lịch sử giữ timestamp thật và deadline gốc cho bài nộp muộn. [Quyền và mốc sẵn sàng](../../../supabase/migrations/20261127194358_lesson_materials_ready_storage.sql)

## Bằng chứng và các điều kiện còn mở

- Bộ hồi quy cuối chạy Vitest một worker và đạt **103/103 ca trên 13 tệp**. Phạm vi gồm upload/download, deadline tài liệu, kết luận vắng, BIND và completion, API khiếu nại, quyền Admin, mốc HOLD, chứng cứ khoản giữ, và Ledger. Các bộ PostgreSQL nhúng dùng SQL thật và dữ liệu phụ thuộc được tạo riêng. Test writer kiểm tra một giao dịch 2,00 đồng có 0,50 đồng thu nhập Tutor, 0,50 đồng phí và 1,00 đồng hoàn Learner, giữ bút toán cân và replay không trùng. [Test writer](../../../apps/api/src/payments/class-settlement.migration.spec.ts)
- Lệnh `node test/class-lifecycle-finance-staging-preflight.mjs` từ `apps/api` đã chạy thành công trên project `gxplhjprdiomwdrmjwge`. Chạy nối tiếp **27 migration**, kiểm **17 thân hàm** trên schema thật bằng `plpgsql_check` trong transaction rồi rollback cả extension lẫn migrations. Giữ nguyên số bút toán, tổng và checksum Ledger. Kiểm quyền runtime xử lý khiếu nại, chốt mốc và quản lý tài liệu. Client bị từ chối, hàm ghi tiền bị chặn với cả runtime và client. Kiểm mốc 24 giờ đến độ chính xác microsecond. Khoản giữ lịch sử hiện có chưa đủ bằng chứng canonical nên không tạo mốc closeout. [Kịch bản có kiểm đích Staging](../../../apps/api/test/class-lifecycle-finance-staging-preflight.mjs) · [PL/pgSQL linter của Supabase](https://supabase.com/docs/guides/database/extensions/plpgsql_check)
- **BLOCKED trên Staging** với hai hành trình xác thực từ BIND đến Ledger do chưa có cặp tài khoản thử đủ điều kiện. Lớp đã giữ tiền trước khi bổ sung snapshot phí không phải fixture thay thế. Provider nạp/rút và đối tác nhận phần lẻ tiếp tục được ghi riêng. Việc kiểm thử migration không lưu các thay đổi vào Staging.
- Còn phải nối đầy đủ khiếu nại ngoài kết quả giảng dạy, nguồn kiểm toán chấm dứt, quyết toán có phạt/bồi hoàn, thu nhập đủ điều kiện rút và đối soát retry. Khi chưa có các dữ liệu đó, không mở tác vụ ghi bút toán toàn lớp. Chính sách quét tài liệu được hoãn theo quyết định của chủ hệ thống. Tệp nộp khi lớp bị hủy cạnh tranh có thể còn trong bucket riêng chờ đối soát upload dở. Quyền tải chỉ mở cho biên nhận đã sẵn sàng.
