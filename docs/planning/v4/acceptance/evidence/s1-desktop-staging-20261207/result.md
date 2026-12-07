# Nghiệm thu Auth desktop với Supabase staging

Ngày 07/12/2026. Bản dựng `desktop-staging-a53dda39913faac62957` dùng Website API mode và Nest phục vụ tại loopback, kết nối Auth và PostgreSQL của Supabase staging `gxplhjprdiomwdrmjwge`. Chromium chạy ở 1440 × 900. Định danh bản dựng lấy từ SHA-256 của HTML đầu vào và các module Auth đã biên dịch. Bản dựng bao gồm source Auth đã có trong working tree và bản sửa gateway `e02f857`. Kiểm thử không triển khai bản dựng lên hosting.

| Luồng | Kết quả | Run |
| --- | --- | --- |
| Đăng nhập | Username hoặc email và mật khẩu dẫn đến trang chọn vai trò. Trước khi chọn, GET `/api/auth/me` trả 401. Tải lại trang vẫn giữ bước chọn. | `s1-desktop-2026-12-07T111501590Z`, `s1-desktop-2026-12-07T111639219Z` |
| Chọn vai trò | Gia sư vào `/tutor/dashboard`. Học viên vào `/learner/search`. Phiên nghiệp vụ trả đúng tài khoản và vai trò được chọn. | Cả hai run |
| Tạo vai trò thứ hai | Mật khẩu sai bị từ chối, mật khẩu đúng mở phiên onboarding. Hồ sơ Học viên chấp thuận hai văn bản và kích hoạt. PostgreSQL xác nhận hai tài khoản cùng UID, hai grant riêng, một credential theo UID, không có hash theo vai trò và một bản ghi tái sử dụng eKYC fixture. | `s1-desktop-2026-12-07T111501590Z` |
| Đặt lại mật khẩu | Form quên mật khẩu trả 202. Liên kết do Auth staging cấp qua stub giao thư, phản hồi reset 200. Gửi lại flow đã dùng với yêu cầu mới trả 409. Mật khẩu cũ và hai phiên trước reset đều trả 401. Mật khẩu mới mở được cả hai vai trò. | `s1-desktop-2026-12-07T111639219Z` |

Lượt kiểm tra gộp vai trò và reset có phản hồi 429 khi chạy nhiều thao tác nối tiếp. Lượt xác nhận riêng trên cùng UID và bản dựng kiểm lại đủ reset, thu hồi hai phiên cũ, từ chối mật khẩu cũ và mở cả hai vai trò bằng mật khẩu mới. Email được kiểm qua stub, SMS thật tắt và eKYC dùng fixture. Sau khi thu bằng chứng, dọn mật khẩu thử và thu hồi các phiên còn hiệu lực trên đúng ba UID tổng hợp tạo trong đợt kiểm. Các hồ sơ fixture còn lưu ở staging để đối chiếu.

## Hồi quy và checklist

- API Auth và S1 METHOD, SIGNUP, NOTICE đạt 662/662 trên 40 tệp. S0 hợp đồng và readiness đạt 11/11. SDD xác minh 19 tệp. Tracker xác minh 10 tệp baseline V4.2, S0 đạt 37/37.
- Tracker ghi ba mục đạt `API-214`, `API-215`, `API-303`. Cả ba trả 404 với phiên fixture còn hiệu lực. Kiểm tra source và JavaScript của bản dựng không có caller. [Bằng chứng ba endpoint](unmounted.md)
- Hồi quy Website API mode có 11/17 ca đạt. Bốn ca thông báo đỏ vì thiếu kết nối SSE, badge hoặc trạng thái lỗi nguồn. Hai ca Signup đỏ vì thiếu thao tác kích hoạt hợp lệ và màn onboarding còn nút khởi tạo eKYC. `TE-E01-01` hết thời hạn chạy 120 giây ở cả Learner và Tutor. Không có bằng chứng PASS cho hai nhánh này.
- `API-194`, `API-196`, `API-200`, `API-206`, `API-207` và các mục luồng liên quan giữ false vì còn thiếu ca biên DTO, CSRF, quyền hoặc race theo từng endpoint. Các mục Web yêu cầu cả 1440 và 390 giữ false theo phạm vi desktop. Fixture OTP staging ở đường dẫn chuẩn chưa có nên đợt này chưa xác nhận nhánh SMS. S1 giữ `done=false`.

[Nhật ký desktop](desktop.jsonl) · [Pha 1](phase-1.md) · [Checklist V4.2](../../checklist-v4.2.json)
