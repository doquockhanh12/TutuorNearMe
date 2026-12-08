# S2 · Nghiệm thu API-086, API-143 và API-158

Run `s2-learner-profile-acceptance-2b45db6-20261208` dùng cùng bản dựng Nest và Website từ `2b45db6`, GoTrue và PostgreSQL cô lập, nguồn HERE giả lập và Chromium desktop. [Bản dựng và SHA-256](build.json)

| Ca bắt buộc | Quan sát |
|---|---|
| `T-API-086-CONTRACT`, `T-API-086-AUTH-RBAC` | Learner đọc hồ sơ đang đăng nhập. Hai tài khoản Learner trả đúng thông tin riêng. HTTP kiểm thêm khách, phiên hết hạn và các vai trò ngoài Learner. |
| `T-API-086-WEB-LIVE` | Màn đăng lớp đọc API hồ sơ, hiển thị mã yêu cầu khi nguồn trả 500 và phục hồi khi nguồn hoạt động lại. |
| `T-API-143-CONTRACT`, `T-API-143-AUTH-RBAC` | HTTP kiểm cả bốn vai trò đã xác thực và từ chối khách, phiên hết hạn. Browser chạy với Learner và Tutor, xác nhận hồ sơ theo đúng phiên và vai trò. |
| `T-API-143-WEB-LIVE` | Màn hồ sơ hiện lỗi và mã yêu cầu đúng khi nhận 500, phục hồi dữ liệu gốc sau khi nguồn hoạt động lại. |
| `T-API-158-MUTATION`, `T-API-158-AUTH-CSRF`, `T-API-158-DTO-400`, `T-API-158-SCOPE-OWN` | Desktop gửi DTO và nhận phản hồi đúng, tọa độ được ghi vào địa chỉ của chính tài khoản. Test kiểm thêm phiên, vai trò, CSRF và whitelist DTO. |
| `T-API-158-RACE-STATE`, `T-API-158-WEB-SYNC` | Hai lần gửi đồng thời cùng địa chỉ hội tụ về một bản ghi. Trang hồ sơ dùng kết quả server. Địa chỉ chưa xác định trả 400 với lỗi inline và giữ dữ liệu đang nhập, địa chỉ mặc định cũ vẫn còn. |

Kết quả 5/5 ca desktop nghiệm thu, 5/5 ca desktop đối chiếu, 114/114 ca API, 32/32 ca Website và 12/12 ca S0. Lần chạy hồi quy Website đầu tiên thiếu manifest trong thư mục dựng cô lập. Đã đưa manifest được khóa vào thư mục dựng rồi chạy lại toàn bộ 32 ca. [Nghiệm thu](acceptance.txt) · [Đối chiếu](live.txt) · [API](api.txt) · [Website](web.txt) · [S0](s0.txt)
