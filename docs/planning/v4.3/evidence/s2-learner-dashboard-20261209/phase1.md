# S2 · Pha 1 · Nguồn gợi ý và chỉ số Dashboard

Chromium desktop 1440×900 dùng Website `e5c8a9c` ở chế độ API và dữ liệu tổng hợp. [Bản dựng](../s2-learner-profile-source-20261209/build.json) · [Baseline đỏ](baseline.txt)

- `LRN-26` trước đây mới kiểm dữ liệu DEMO cục bộ từ kho trình duyệt. Ca mới phát hiện Dashboard vẫn hiển thị ba Offering mẫu khi API không được gọi. Đặt lại mục thành false, giữ bằng chứng trước đây cho tìm kiếm, hồ sơ, lớp và nguồn khi lỗi.
- `LRN-37` tên Phụ huynh và số dư lấy đúng phiên tài khoản. Hai bộ đếm chỉ dựa trên dữ liệu các lớp Dashboard đã đọc. Nhãn “Buổi hoàn tất (6 tháng)” sai khi tập dữ liệu có buổi từ năm trước. Nhãn “Đã xác nhận” cũng thiếu phạm vi lớp đang hiển thị.

Danh sách yêu cầu gần đây bỏ sót một yêu cầu trực tiếp đang chờ dù yêu cầu xuất hiện trong danh sách của tài khoản. Ca khóa yêu cầu cùng ID và đường dẫn chi tiết.
