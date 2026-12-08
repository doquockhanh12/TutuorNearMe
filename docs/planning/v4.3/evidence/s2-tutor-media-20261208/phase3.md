# S2 · Nghiệm thu đọc chứng chỉ và video của Gia sư

Run `s2-tutor-media-acceptance-30de85c-20261208` dùng Website `30de85c`, API `9078fc2`, Chromium desktop 1440×900, PostgreSQL và GoTrue loopback. Chứng chỉ PNG và video WebM tổng hợp được phục vụ từ fixture Storage có đối chiếu SHA-256, ETag và Range. [Định danh bản dựng](build.json)

| Mục | Kết quả quan sát |
| --- | --- |
| `API-130` và `API-137` | Mỗi danh sách chỉ trả dữ liệu của đúng Gia sư. Khách nhận 401, Học viên nhận 403 và trang hoặc giới hạn sai nhận 400. Website hiện đúng bản ghi, có mã yêu cầu khi nguồn lỗi, giữ phân biệt với trạng thái rỗng và dùng nút làm mới để đọc lại. |
| `API-131` và `API-132` | Hai lần đọc kiểm phiên và sở hữu. Chủ khác hoặc ID thiếu nhận 404. URL trả về nội bộ, chứng chỉ riêng tư hiển thị trong hộp thoại, và nội dung có đúng loại, hash, `nosniff` và `private, no-store`. |
| `API-138` | API từ chối khách, sai vai trò, tài khoản khác và ID thiếu. Khi người sở hữu bật trình phát, Website gửi ngữ cảnh tài khoản và nhận 206 với Range chính xác. Chromium giải mã khung hình rộng 32 pixel. Không chuyển hướng đến Storage. |

Desktop đạt 3/3. Bộ hồi quy đạt 107/107 API, 13/13 Website, 12/12 S0 và 2/2 E03 thuộc S2. Lượt chạy đồng thời đầu chạm timeout khởi động fixture và xử lý ảnh. Lượt chạy lại trên cùng build đạt toàn bộ, với timeout runner API 20 giây và tối đa hai worker. [Desktop](acceptance.txt) · [API](api.txt) · [Website](web.txt) · [S0](s0.txt) · [E03](e03.txt)
