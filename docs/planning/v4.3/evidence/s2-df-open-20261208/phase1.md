# S2 · Khóa ca DF-01 cho tin lớp Open

Run `s2-df-open-baseline-3977a7e-20261208` dùng Website và Nest đã đối chiếu SHA-256, Chromium 1440×900, GoTrue và PostgreSQL cô lập. Hai tin tổng hợp có cùng tiêu đề và mục tiêu, giá 180.000 VND, lịch thứ Ba 16:00 Việt Nam. Bộ kiểm duyệt thật giữ tin trùng ở trạng thái chờ duyệt. Khi Learner sửa thành tiêu đề khác, API duyệt lại và trả đúng tiêu đề. [Bản dựng](../s2-offer-lifecycle-20261208/build.json) · [Quyết định DF](../s2-open.md)

`TE-E04-02` baseline FAIL tại đúng lỗi hiển thị. Learner mở chi tiết của cả hai tin, mỗi tin có 0 buổi và chưa chốt gia sư. PATCH tiêu đề trả `200`, `open`, `approved` và lưu giá trị mới. Sau F5, tiêu đề mới không xuất hiện trong chi tiết. Spec còn kiểm đồng bộ danh sách, thời khóa biểu, từ chối sửa giá sau ứng tuyển và đối chiếu PostgreSQL. [Log baseline](live-baseline.txt)

Fixture DEMO kiểm logic và dữ liệu của DF đạt 12/12. Kết quả này dùng làm hồi quy dữ liệu cho đợt chỉnh tiêu đề. [Log kiểm DEMO](demo-unit.txt)

Locator của `TE-E04-03` dùng mã hồ sơ từ biên nhận để bấm đúng nút Rút đơn. Mỗi ca E04 khởi động fixture riêng để hạn mức phiên và dữ liệu của ca DF không ảnh hưởng ca báo cáo. Kỳ vọng trạng thái và ledger được giữ nguyên. Run `s2-df-open-isolated-red-3977a7e-20261208` tiếp tục đỏ tại tiêu đề sau F5 với fixture đã tách. [Log chạy lại](isolated-baseline.txt)
