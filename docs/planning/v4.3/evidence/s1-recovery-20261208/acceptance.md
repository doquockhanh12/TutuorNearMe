# S1 V4.3 · nghiệm thu khôi phục UID và biên phương thức

Bản dựng `b6ce904-web-3d47ce8ccd81da22-api-56e694f41970f0d0-db-1c6034ea312b0673` dùng Website và API đã biên dịch của `35d2e64`, PostgreSQL 17 cô lập với migration `b6ce904` và nhà cung cấp OAuth/email/SMS tổng hợp. SHA-256 của Website là `3d47ce8ccd81da22519c4d5e84c472fea0e547dd8daa956d6d2f2a002421ed00`, API là `56e694f41970f0d030ea8b952ae2a93fd81abd0f5344a588b5e1b98234b14e2d` và migration với LF là `1c6034ea312b06735ef0fc4f53d4a63bda8683fb6afeb124a845569601a87a5d`.

- `AV-42` role còn lại chỉ có một quyền mật khẩu phải chấp thuận trước khi thay định danh chính. Nếu thiếu chấp thuận, chưa gửi thử thách mới, yêu cầu xác minh bị 401 và định danh hiện tại giữ nguyên. [HTTP](http-regression.txt)
- `AV-43` Google-only dùng email chính đã xác minh để đặt mật khẩu ở cấp UID. Phiên cũ bị thu hồi, grant vẫn chỉ có Google và chọn role bằng email bị chặn. `AV-44/45/46` OTP khôi phục qua số chính thay được mật khẩu của UID. Mã hết hạn và liên hệ phụ bị từ chối trước khi gọi provider xác minh. [HTTP](http-regression.txt)
- `AUTH-09` hai ca đăng ký desktop không có Facebook. HTTP từ chối Facebook signup và subject F2 trên UID đã có F1. Gỡ F1 tại một vai trò giữ nguyên grant ở vai trò còn lại. [HTTP](http-regression.txt) · [E01 desktop](e01-e02.txt)
- `AUTH-10` mật khẩu mới vào được hai vai trò có grant sẵn của đúng UID, SID cũ mất hiệu lực và UID khác không bị thay đổi. Số/email phụ không được dùng để reset. [HTTP](http-regression.txt) · [E02 desktop](e01-e02.txt)

Năm suite backend đạt 99/99. Chromium desktop đạt 9/9 ca E01–E02. Mười hai kiểm tra S0 tĩnh, readiness và clock đạt, cùng hai vòng reset và seed qua 213 migration dưới 10 giây. [S0](s0-static.txt) · [Reset và seed](../s1-s0-reset-regression-20261208/reset-observed.json)
