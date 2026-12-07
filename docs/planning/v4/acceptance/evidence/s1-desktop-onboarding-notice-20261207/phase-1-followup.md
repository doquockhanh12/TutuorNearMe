# Bổ sung testcase cho S1 desktop

`s1-next-auth-base2` xác nhận yêu cầu tạo lại vai trò bằng cookie nguồn đã bị thu hồi trả 401. SQL của luồng tạo vai trò đã thu hồi phiên đó khi cấp phiên onboarding. Oracle mới kiểm tra cả 401 và việc chỉ có một tài khoản đích.

`s1-next-desktop-verify` có 6/7 ca đạt. Ca đổi vai trò đã chuyển đúng Tutor nhưng fixture hồ sơ Tutor thiếu các mảng luôn có trên phản hồi thật, làm dashboard dừng trước khi vẽ chuông. Fixture được bổ sung đúng schema và các assertion về badge, danh sách, cách ly vai trò vẫn giữ nguyên.

Bộ khóa bổ sung ca trình duyệt quên và đặt lại mật khẩu, login và recovery đồng thời, cùng bước thông báo Desktop nối SSE thật sau khi kích hoạt trong hai nhánh E01. Ca thông báo ghi một dòng tổng hợp vào PostgreSQL cô lập, chờ badge qua SSE, thực hiện PATCH đọc và đối chiếu DB sau khi tải lại trang.
