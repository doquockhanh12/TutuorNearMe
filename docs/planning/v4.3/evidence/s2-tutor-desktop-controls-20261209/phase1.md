# S2 · Pha 1 · Lịch Gia sư và modal gói dạy

- `TUT-14` chạy trên Chromium ở 1440×900 sáng và 1024×900 tối. Bảy cột, mốc 05:00/06:00/24:00, ba alias và F5, chuyển tuần và mở/đóng bằng bàn phím đều được kiểm. Baseline đỏ vì hộp thoại của sáu buổi đã mở chưa có liên kết về đúng lớp. Lần sửa cần cho kích hoạt bằng Enter, mở đúng buổi và quay lại lịch. [Baseline lịch](timetable-baseline.txt)
- `TUT-07` chạy trên Chromium 1440×900, cả sáng và tối. Baseline 2/2. Tên dài vẫn đọc được, cuộn đến 24:00, giữ và trả focus, lưu lịch trống hiện lỗi và thoát không đổi bản nháp. Chỉ xác nhận đăng mới gửi POST với đúng giờ đã lưu. [Baseline modal](offering-modal-baseline.txt)

Hai baseline chạy trên bản dựng API-mode cô lập từ `8e349be`, với các thay đổi lịch Học viên, dashboard hoặc avatar ở các ứng viên đã ghi. Chúng dùng fixture HTTP tổng hợp và không thay đổi dữ liệu ngoài môi trường kiểm thử. [Bản dựng](baseline-builds.json)
