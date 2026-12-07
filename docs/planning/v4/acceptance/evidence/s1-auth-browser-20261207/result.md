# S1 · Auth, định danh và thông báo trên Chromium

Bản dựng `s1-web-93ab9349be918e3a-api-4235eb2711ae63e7` chạy Website API mode với Nest, OTP stub, GoTrue và PostgreSQL loopback. Mỗi hash lấy trên các file HTML, CSS và JS đã biên dịch theo thứ tự đường dẫn, băm đường dẫn tương đối rồi byte nội dung. Bản dựng dùng mã đang có trong workspace, gồm các thay đổi Auth theo UID chưa được stage.

- HTTP đạt 54/54. `CC-429-01` giữ cửa sổ giới hạn riêng của login, trả `429` và `Retry-After` rồi cho thử lại. `CC-SEC-02` backend kiểm tra callback URL của nhà cung cấp qua fixture. `API-083`, `API-100` và `API-151` kiểm quyền, hợp đồng, owner, lọc thông báo và SSE. [Log HTTP](http.log.txt)
- `CC-SEC-02` Website đạt 4/4. Login và callback OAuth mock chuyển qua màn chọn vai trò. Nội bộ đủ điều kiện được giữ, giá trị ngoài origin hoặc chứa ký tự điều khiển về trang mặc định. [Log redirect](redirect.log.txt)
- E01 đạt 2/2, gồm Learner và Tutor. `TE-E01-02` kiểm body activate sai trả 400, thiếu điều kiện trả 409 và thiếu phiên nghiệp vụ trước kích hoạt. Activate đủ điều kiện thu hồi phiên cũ, bắt đăng nhập lại và chọn vai trò. Hai tab đọc GET tình trạng xác minh từ DB. Thông báo DB đi qua SSE thật, được đọc từ chuông và giữ trạng thái sau reload. [Log E01](e01.log.txt)
- V4-ARTIFACTS kiểm tra cấu trúc manifest, Markdown, Word và Excel. S0 đạt 10/10, gồm biên Chat V2, API mode và Admin 404/501. [Bộ tài liệu V4.2](v4-artifacts.log.txt) · [Log S0](s0.log.txt)
- Bằng chứng E01 ở đây xác nhận ca `TE-E01-01`. Ca `TE-E01-02` còn thiếu kiểm xuyên tầng tại mốc sinh nhật 18 và từng biến thể thiếu điều kiện. Các mục `API-083`, `API-100`, `API-151` còn giữ `false` khi thiếu proof Web live trên đủ vai trò và nhánh lỗi bắt buộc. [Đối chiếu baseline](../../s1-baseline-decisions.md)
