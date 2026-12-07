# Nghiệm thu S1 · đăng nhập, vai trò và các API đọc

Bản dựng dùng mã nguồn `bda0288ed71a77ebb33807badae017fcd0d49a6d` trích từ Git. SHA-256 của 207 file Website là `5a2b9f68d82dcf743f242d799a483bb41a364bc30dc638305269b65b424d9aad`. SHA-256 của 390 file API là `ed5ec8588eb2aa288ecc2dbdb154ff2e4a6b72cc69459440b24d1ac053ddc539`. Hai digest bao gồm đường dẫn và nội dung của từng file theo thứ tự cố định. Các bài kiểm HTTP nạp cùng mã backend. [Môi trường và lượt chạy](phase1.md)

| Hạng mục | Lượt chạy | Đối chiếu |
| --- | --- | --- |
| Nonce ẩn danh, tài khoản, session, methods, policy và DTO Auth | `s1-v43-auth-repaired-http` | Kiểm schema, ghi và đọc DB, anonymous, hai UID, lỗi nhập, Origin, chống lặp và trạng thái cookie. [HTTP](http-validation.txt) |
| Định danh, SSE, danh sách thông báo và SMS hook | `s1-v43-api-regression` | Báo cáo HTTP có quyền, giới hạn truy vấn, trạng thái lưu và chữ ký hoặc replay theo từng ca. [Log](api-regression.txt) |
| Website cho các API đọc | `s1-v43-clean-web-matrix` | Chromium hiển thị dữ liệu hợp đồng và mã yêu cầu khi lỗi nguồn. Ba vai trò Learner, Tutor và Admin được kiểm trong test thông báo. [Website](web-validation.txt) |
| Đăng nhập và vai trò thứ hai | `s1-v43-clean-role-trace` | Username, email, điện thoại và OAuth fixture mở bộ chọn. Vai trò mới dùng đúng UID, chấp thuận riêng và kích hoạt trước khi mở phiên nghiệp vụ. [Chromium và DB](role-selection.txt) |
| Onboarding, mốc 18 tuổi và hai nhóm thông báo thành công | `s1-v43-clean-e01-e02` | Learner và Tutor kích hoạt qua UI rồi đăng nhập lại. HTTP 409 khi thiếu điều kiện. Admin đọc thông báo DB. Một lần refresh phục hồi năm GET. Lượt E02 có ca đỏ riêng. [E01 và E02](e01-e02-baseline.txt) |
| Baseline | `s1-v43-artifacts` | Cổng xác minh bảng ca, manifest, khóa SHA-256 và V4.2. [Log](v4-artifacts.txt) |

Đối với báo cáo nhóm, chỉ ghi PASS cho ID đã có kiểm chứng đầy đủ. Hai ca E02 còn đỏ trong lượt trên và ca khôi phục flow khi nguồn 500 có hồ sơ riêng. Việc đóng toàn bộ S1 cần đối chiếu lại các mục đạt trên một bản dựng chung.
