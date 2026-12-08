# S2 · Nghiệm thu hồ sơ học viên và địa chỉ mặc định

Chromium desktop 1440×900 dùng Website `8a9c16e`, Nest `2b45db6`, PostgreSQL và GoTrue cô lập. Nguồn HERE trả tọa độ từ fixture tổng hợp. [Bản dựng và SHA-256](build.json)

| Ca bắt buộc | Quan sát |
|---|---|
| `TF-LEARNER-01` | Lưu địa chỉ qua form, API xác định tọa độ và tin lớp trực tiếp tham chiếu đúng ID thuộc Learner. Yêu cầu từ Offering dùng cùng địa chỉ, khung giờ gói và học phí do Tutor công bố. |
| `TF-LEARNER-02` | Backend từ chối sai vai trò, trường ngoài danh mục, trường sai cấp hoặc đã ngừng sử dụng và tọa độ ngoài DTO. HERE không xác định được thì trả 400, form giữ địa chỉ đang nhập và báo lỗi đúng trường. |
| `TF-LEARNER-03` | Hai tab gửi hai địa chỉ qua cùng tài khoản. Trang đăng lớp lấy ID mặc định từ kết quả đọc mới, tọa độ khớp bản ghi DB và tài khoản riêng không bị thay đổi. Test chấp nhận kết quả nào của hai lần lưu nếu đó là địa chỉ server trả về khi đọc lại. |
| `TF-LEARNER-04` | Từ màn hồ sơ chuyển sang đăng lớp trong cùng document, thấy tên học viên mới và địa chỉ server sau khi hai tab lưu. Đường dẫn yêu cầu mở đúng Offering. Khi nguồn trả 500, Website hiện mã yêu cầu và dữ liệu thật được phục hồi khi nguồn hoạt động. |
| `LRN-10` | Lớp trực tiếp dùng tham chiếu địa chỉ hợp lệ. Lớp online tạo được với hồ sơ không có địa chỉ. Gặp 500, Website báo lỗi, giữ form và DB chưa tạo tin. Gửi lại vào nguồn đã phục hồi thì DB lưu một tin online với địa chỉ null. |

Hai lần chạy luồng đạt 10/10 ca mỗi lần. Hồi quy gồm 88/88 API, 21/21 ca form và pháp lý, 17/17 ca S1, 4/4 ca tìm kiếm và media, 12/12 ca S0, 2/2 E03 và 4/4 E04 thuộc S2. [Nghiệm thu](acceptance.txt) · [Desktop](desktop.txt) · [API](api.txt) · [Website](web.txt) · [S1](s1.txt) · [Tìm kiếm và media](find-regression.txt) · [S0](s0.txt) · [E03](e03.txt) · [E04](e04.txt)

Các mục API hồ sơ đã đạt ở run trước và được kiểm hồi quy trên bản dựng này. [Đối chiếu API-086, API-143 và API-158](../s2-learner-profile-20261208/phase3.md)
