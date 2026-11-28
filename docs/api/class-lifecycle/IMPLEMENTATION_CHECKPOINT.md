# TutorNearMe · Đối chiếu sau vòng triển khai Backend

**Mốc triển khai 59/100 theo cùng thang G0–G10.** Sau mốc này, phần Admin xử lý khiếu nại, HOLD và closeout được đánh giá riêng trong [báo cáo mới nhất](FINANCE_APPEALS_CHECKPOINT.md). Mức 45,5/100 trong báo cáo kiểm kê là mốc trước thay đổi. Bản đang triển khai thuộc `rebuildallsrouce`, tại HEAD `3ed93ebba3b39a9a5f9f5939c0ad9505c2ef7606` cùng các thay đổi chưa commit. [Cách chấm và mốc trước triển khai](CONFORMITY_AUDIT.md)

## Điểm và bằng chứng

| Gói | Trước | Hiện tại | Phần tăng và giới hạn |
|---|---:|---:|---|
| G0 · Nguồn và truy vết | 4/5 | 4/5 | Giữ cùng tiêu chí. Có bằng chứng theo từng điểm giao được sửa. |
| G1 · Hợp đồng, quyền và dữ liệu nền | 6/10 | 7/10 | Thêm dữ liệu gốc cho thời hạn trước BIND, phiên bản lịch, completion và căn cứ HOLD. Kho Staging chưa có hai văn bản chấp thuận có hiệu lực cần cho kiểm thử dương tính. |
| G2 · Đề xuất, kiểm duyệt và đồng thuận | 7/15 | 9/15 | Luồng trực tiếp ghi đồng thuận trước và yêu cầu Learner funding riêng. Cổng khởi tạo và BIND kiểm lại cùng Auth UID, chủ thể xác minh và độ tuổi áp dụng bằng dữ liệu hiện hành. Phần kiểm duyệt, khai báo và snapshot pháp lý còn thiếu. |
| G3 · Nạp và giữ học phí | 5/10 | 7/10 | Có hạn funding 24 giờ của server giới hạn bởi buổi đầu, trả reserve khi hết hạn hoặc batch không thể tiếp tục, ngăn trả trùng. Adapter provider và đối soát thực tế còn thiếu. |
| G4 · Lịch và BIND | 7/10 | 7,5/10 | Bổ sung kiểm tra điều kiện trước admission/BIND, xử lý yêu cầu hết hạn và cập nhật phiên bản lịch hai bên khi slot confirmed đổi. Còn gia hạn và kiểm thử hai luồng BIND bằng tài khoản thật. |
| G5 · Điểm danh, khối và tài liệu | 3,5/10 | 5,5/10 | Có ảnh riêng tư cho online, từ chối GPS online và sửa link phòng theo chủ sở hữu. Khối đã chốt thời hạn completion dùng biên và revision hiện hành của khối cho capture. Còn nghĩa vụ checkout xuyên lớp, tài liệu theo mốc và nghiệm thu capture qua API thật. |
| G6 · Báo vắng, hủy buổi và chấm dứt | 4/10 | 7/10 | Đường chờ hủy, tự hủy, thu hồi, báo muộn, trả lịch và phản hồi xét phạt chạy qua RPC. Thêm yêu cầu chấm dứt tự nguyện, đồng ý ngay hoặc xác nhận sau từ chối/hết thời hạn. Còn căn cứ pháp lý, xử lý trách nhiệm và nối quyết toán. |
| G7 · Xác nhận hoàn thành và khiếu nại | 2,5/10 | 4,5/10 | Có thời hạn completion theo ordinal và phần khối bị tách, Learner xác nhận độc lập với report, worker xử lý hết hạn. SQL thử được ghi đơn sớm cùng một hồ sơ và HOLD tại lúc nhận đơn. Đường HTTP khiếu nại chuẩn và Admin xử lý lại chưa hoàn tất. |
| G8 · HOLD, quyết toán và Ledger | 2,5/10 | 3/10 | Có predicate HOLD theo tập căn cứ, thêm hàng rào cho lớp dùng reserve để chặn worker cũ ghi giải ngân/hoàn tiền theo từng buổi. Còn phán quyết, closeout toàn lớp, ghi bút toán nguyên tử và đối soát. |
| G9 · API, RLS và vận hành | 3/5 | 3,5/5 | Kiểm tra RPC theo account/role, thêm idempotency và quyền backend-only cho các đường mới. Còn đối chiếu đầy đủ hợp đồng, quyền khi tài khoản bị hạn chế và các điểm vào Admin. |
| G10 · Tích hợp và nghiệm thu | 1/5 | 1/5 | Có thêm test hồi quy và chạy migration trên PostgreSQL Staging trong giao dịch rollback. Hai hành trình HTTP dương tính và đối soát vẫn chưa đủ. |
| **Tổng** | **45,5/100** | **59/100** | **Chưa đạt điều kiện nghiệm thu trong prompt.** |

## Điểm giao đã triển khai

```mermaid
flowchart LR
  A["Hai bên chấp thuận"] --> B["Learner funding trước hạn"]
  B --> C["Reserve và BIND"]
  C --> D["Dạy, điểm danh hoặc hủy buổi"]
  D --> E["Completion theo cửa sổ đã ghi"]
  E -.-> F["Khiếu nại canonical và HOLD<br/>SQL có, chưa mở đủ API"]
  F -.-> G["Quyết toán lớp và Ledger<br/>Chưa hoàn chỉnh"]
```

- Đồng thuận, funding, hết hạn trước BIND và kiểm tra chủ thể. [Giao kết](../../../supabase/migrations/20261127161208_request_consent_funding.sql) · [Hết hạn](../../../supabase/migrations/20261127161907_pending_request_deadlines.sql)
- Báo vắng, hủy buổi, cập nhật lịch và chấm dứt tự nguyện. [Hủy buổi](../../../supabase/migrations/20261127150000_absence_cancellation_lifecycle.sql) · [Chấm dứt lớp](../../../supabase/migrations/20261127162826_voluntary_class_termination.sql)
- Completion, điểm danh online và biên khối. [Cửa sổ completion](../../../supabase/migrations/20261127152001_lesson_completion_windows.sql) · [Xác nhận](../../../supabase/migrations/20261127152004_learner_teaching_confirmation.sql) · [Điểm danh online](../../../supabase/migrations/20261127161826_online_attendance_camera_evidence.sql) · [Biên khối](../../../supabase/migrations/20261127164311_attendance_group_boundaries.sql)
- Quyết định bổ sung đã nhận trong lượt triển khai. Đơn khiếu nại sớm hợp lệ theo §4.6 vào hàng đợi Admin, bắt đầu SLA và giữ khoản liên quan ngay. Cửa sổ sau `classCloseoutAt` vẫn giữ theo §4.14. RPC tiếp nhận sớm đã được kiểm thử SQL, quyền runtime còn khóa trong lúc hoàn thiện hàng đợi và xử lý Admin. [HOLD](../../../supabase/migrations/20261127152003_canonical_lesson_appeal_holds.sql) · [Đơn sớm](../../../supabase/migrations/20261127152006_early_teaching_appeal_intake.sql) · [Chặn quyết toán cũ](../../../supabase/migrations/20261127162749_guard_canonical_class_settlement.sql)

## Staging và nghiệm thu

- Bộ hồi quy Backend cuối chạy bằng Vitest với một worker, timeout test 20 giây và hook 30 giây. **338/338 ca trong 16 tệp đạt**, gồm giao kết/funding, scheduling, báo vắng, chấm dứt lớp, attendance, completion, khiếu nại sớm và bộ tính closeout. Test migration dùng PostgreSQL nhúng với dependency fixtures, test HTTP có mock ở các biên ghi trong từng tệp. `npx tsc --noEmit --pretty false --incremental false` và kiểm whitespace đạt. Suite ảnh riêng **5/5** đạt khi chạy độc lập sau một lượt liên suite phát sinh lỗi xử lý ảnh trên Windows.
- PostgreSQL của project `gxplhjprdiomwdrmjwge` ở baseline `20261127134131` chạy tuần tự **15 migration mới trong cùng giao dịch**, kiểm quyền execute backend-only và rollback. Sau rollback, xác nhận RPC worker, RPC link phòng, phiên bản lịch, bảng chấm dứt và predicate HOLD mới đều không hiện diện. Việc thử migration này kiểm tra tương thích trên schema hiện hành. Điểm bằng chứng hành trình trên Staging chưa được chấm lại.
- Hai tài khoản thử chưa đạt cổng định danh để tạo cặp Learner/Tutor hợp lệ cho nghiệm thu xuyên suốt. Nạp/rút thật và quyên góp không có đủ sandbox hoặc đối tác được duyệt. Code eKYC, mã frontend và Docker nằm ngoài lượt triển khai.
- Bộ migration có hàng rào tài chính sẽ giữ nguyên escrow của các lớp mới trong lúc thiếu luồng quyết toán lớp. Chỉ thử migration trong transaction rollback trên Staging cho đến khi hoàn thiện điểm giao đó.
