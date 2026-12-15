# Kiểm tra lại web và API hỗ trợ sau quyết toán

Ngày 15/12/2026, nhánh rebuildallsrouce. Các lần chạy trong thư mục này dùng bản dựng có sửa thông báo lỗi 500. PostgreSQL, xác thực và trình duyệt chạy cục bộ, chỉ dùng dữ liệu thử.

- API-041 và API-104 dùng c4-support để đối chiếu dữ liệu danh sách, hồ sơ được chọn, quyền truy cập của chủ sở hữu và Admin sau khi quyết toán. Xác minh người ngoài không đọc được nội dung.
- c4-verified kiểm tra cả hai danh sách với phiên thiếu, sai vai trò, truy vấn hợp lệ và sai giới hạn, khoảng thời gian ngược hoặc dài hơn 366 ngày. Khi giả lập HTTP 500, giao diện hiển thị mã yêu cầu, không hiện dữ liệu mẫu. Cùng lượt kiểm tra lại API-019, API-057 và API-058, cùng lỗi thiếu phiên hoặc mã hồ sơ không tồn tại ở API-042, API-105. Không đánh dấu hoàn tất riêng hai API chi tiết khi chưa xác nhận giao diện lỗi của chúng.
- [Báo cáo quyền quản trị và lớp học](../desktop-admin-20261215/verification.md) và [báo cáo ví, kháng cáo và thưởng](../desktop-closeout-20261215/verification.md) là các lần chạy trước, có mã băm bản dựng riêng.
- Bổ sung kết quả API-306. Plugin Supabase đã đối chiếu số dư tổng hợp với bút toán posted. Kết nối bằng cấu hình bàn giao trong bộ nhớ thành công với đúng vai trò backend. Tài khoản thử trên máy bị từ chối khi đăng nhập với HTTP 401. Chưa đọc API-306 bằng phiên Staging, chưa xác nhận phát hành. Không chỉnh cấu hình, cấp quyền hoặc chuyển tiền trên cloud.

## Bằng chứng

- [c4-verified.tap](c4-verified.tap) · 7/7 ca đạt
- [c4-support.tap](c4-support.tap) · 1/1 ca đạt

[Bản dựng, lệnh chạy và mã SHA-256](build.json)
- [Kiểm thử web sau bản sửa, 511/511 đạt](web-summary.txt).
