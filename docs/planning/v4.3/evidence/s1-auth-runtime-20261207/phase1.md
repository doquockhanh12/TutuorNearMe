# S1 V4.3 · khóa ca nghiệm thu Auth, onboarding và thông báo

Bản nguồn nền là `bda0288ed71a77ebb33807badae017fcd0d49a6d`. Dùng Chromium desktop, ứng dụng Website chế độ API, Nest, GoTrue và Postgres trên loopback. Dữ liệu do test tạo. SMS, nhà cung cấp đăng nhập và Admin Blind Review dùng stub hoặc fixture. Mốc sinh nhật dùng giờ Việt Nam. Các log trong thư mục giữ kết quả và tên ca, đã bỏ dữ liệu vận hành.

| Lượt | Kết quả | Bằng chứng |
| --- | --- | --- |
| `s1-v43-auth-repaired-http` | 32/32 kiểm tra HTTP và DB | [Log](http-validation.txt) |
| `s1-v43-clean-web-matrix` | 36/36 kiểm tra Website | [Log](web-validation.txt) |
| `s1-v43-clean-role-trace` | 1/1 từ đăng nhập đến kích hoạt vai trò thứ hai | [Log](role-selection.txt) |
| `s1-v43-clean-e01-e02` | 5 PASS, 2 FAIL | [Log](e01-e02-baseline.txt) |

Hai ca E01 đi qua Learner và Tutor, thiếu điều kiện activation, sát mốc 18 tuổi và bắt buộc đăng nhập lại sau activation. Trace tạo vai trò thứ hai gọi API-307, không gọi mutation API-196. Các kiểm tra bổ sung gồm nonce ẩn danh, phạm vi đọc session, DTO, policy được chấp thuận, vai trò Admin trên API đọc policy, mã lỗi nguồn và các tuyến Website mới.

E02-01 ban đầu dừng ở fixture vì DB yêu cầu hai người tham gia lớp đủ điều kiện danh tính. Fixture cuối gieo hồ sơ tổng hợp đáp ứng ràng buộc danh tính và giữ nguyên trigger DB. E02-03 nhận được stream ban đầu, nhưng bản nền không luôn tạo kết nối mới sau khi máy khách bật lại mạng. Test quan sát kết nối SSE với HTTP 200, một badge chưa đọc, thao tác đánh dấu đã đọc và timestamp lưu trong Postgres. Các mục này cần lượt chạy lại trước nghiệm thu.
