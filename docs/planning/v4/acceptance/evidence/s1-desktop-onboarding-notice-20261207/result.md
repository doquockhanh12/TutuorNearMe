# Nghiệm thu S1 desktop ngày 07/12/2026

Bản dựng `s1-desktop-d8827f351a2fc629bd52` dùng Website API mode và Nest trên loopback, cùng PostgreSQL và GoTrue cô lập. Mã bản dựng kết hợp SHA-256 của HTML đầu vào và hai module Nest Auth đã biên dịch. Dữ liệu tổng hợp, OTP stub và hồ sơ eKYC fixture. Chromium ở 1440 × 900 cho E01, các ca trình duyệt dùng cấu hình desktop.

## Kết quả xác nhận

| Mục | Bằng chứng |
| --- | --- |
| `TE-E01-01`, `AV-03` | Learner và Tutor qua nhánh đăng ký mới với OTP stub, F5, cấp phiên onboarding, ghi riêng hai biên nhận, kích hoạt trả 200 và thu hồi cookie onboarding. Đăng nhập lại qua trang chọn vai trò cấp phiên nghiệp vụ đúng role. Ca API xác nhận grant sau kích hoạt của Tutor chỉ là `phone_password`. |
| `API-162` | API kiểm CSRF, DTO, dữ liệu chủ sở hữu, timestamp và replay. Sau khi E01 kích hoạt từng vai trò, test desktop chờ SSE thật có context, ghi một thông báo tổng hợp vào DB, đợi badge tăng, PATCH đánh dấu đã đọc, đối chiếu `read_at` và tải lại trang. |
| `API-194` | Hai request cùng thao tác chỉ tạo một phiên, replay trả phiên đã cấp. Từ chối thiếu CSRF, DTO sai, proof vắng và chọn account khác UID. Hai nhánh E01 chọn đúng vai trò bằng CTA Website. |
| `API-204` | API kiểm body rỗng, CSRF, điều kiện danh tính, tuổi, khai báo, biên nhận và race. Hai ca cùng vai trò kiểm phiên nghiệp vụ bị từ chối 403, context tài khoản khác bị từ chối 409, và dữ liệu cả hai tài khoản giữ đúng trạng thái. E01 và ca desktop xác nhận CTA kích hoạt sau F5. |
| `API-206`, `API-207` | Kiểm response công khai, data outbox, DTO/CSRF, proof thiếu hoặc khác UID, reset song song và replay một lần ghi. Trình duyệt kiểm thông báo chung, liên kết hết hạn, xóa token khỏi URL, cập nhật mật khẩu và quay về login. |
| `DV-03` | Fixture ngày sinh thiếu một ngày tại Việt Nam bị giữ onboarding. Các fixture đúng sinh nhật nhận trạng thái active. |

[Log API](api.log.txt) · [Cách ly kích hoạt](activation-scope.log.txt) · [Log desktop](desktop.log.txt) · [Log E01](e01.log.txt) · [Log S0](s0.log.txt)

## Mục còn mở

- `API-100` và `API-151` còn thiếu xác nhận trình duyệt Admin và ca trả lỗi trực tiếp từ stream. Các ca desktop đã xác minh fetch SSE cùng origin với header ngữ cảnh, nối lại, đổi vai trò, danh sách và lỗi nguồn có mã yêu cầu.
- `API-196` có ca API về ownership, DTO, CSRF và tạo duy nhất một account. Luồng Web hiện gọi `/api/auth/account/select/create-role`, nên chứng cứ đó chưa đóng `T-API-196-WEB-SYNC` cho `/api/auth/accounts`.
- `API-200` còn đối chiếu ca scope của baseline vốn mô tả phiên authenticated với hợp đồng login Web công khai. `AUTH-10` và các ca đăng ký email/OAuth còn thiếu kịch bản đầu cuối tương ứng.
- Các mục Web và thông báo yêu cầu viewport 390 px giữ false theo phạm vi desktop. S1 còn các cổng và ca tích hợp chưa có đủ bằng chứng.

Thay đổi Auth có sẵn trong working tree được giữ riêng. Khi còn thiếu hồ sơ hoặc chấp thuận, trang onboarding dùng bước thiết lập vai trò hiện hữu của ứng viên. Các commit của đợt này nằm trên `rebuildallsrouce`.
