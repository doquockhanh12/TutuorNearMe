# Nghiệm thu S1 · quản lý phương thức đăng nhập

Bản dựng `5cb5479-web-4e5a471cd40d5333-api-63d0399b5cf4a5ed` dùng Chromium desktop và PostgreSQL loopback với dữ liệu tổng hợp. SHA-256 Website là `4e5a471cd40d5333d658c3ef97ddfa14bd78f52fd86f95c207d3960607dd98c8`. SHA-256 API là `63d0399b5cf4a5ede619bcabdf551dfb9e04ea3ba5a9313f024da54d529cbded`.

- `API-003`, `API-203`, `AV-20`, `AV-23`, `AV-25`. Ca HTTP kiểm CSRF, DTO và phạm vi vai trò, giữ phương thức cuối, xử lý lần gửi lặp và kiểm số bản ghi mật khẩu UID bằng một. Ban đầu SĐT chỉ mở Tutor. Learner đang đăng nhập bằng Google chủ động bật email và SĐT. Sau khi Learner gỡ email, Tutor vẫn giữ quyền đăng nhập của mình. Nút Website thực hiện thêm và gỡ, hiện mã lỗi khi API trả 503, và đồng bộ danh sách sau lần thử lại và tải lại trang. [HTTP](http-regression.txt) · [Website](website-rerun.txt)
- `API-211`, `API-212`, `AV-34`, `AV-35`. HTTP kiểm nonce, proof ràng buộc trình duyệt, DTO, callback lần đầu và lần phát lại. Linked Facebook F1 được cấp riêng cho mỗi vai trò. Gỡ quyền F1 ở Learner vẫn giữ F1 của Tutor. Trên Website, cả hai nút Google và Facebook mở redirect từ endpoint `start`, xử lý lỗi liên kết ở callback rồi hiển thị vai trò được cấp khi làm lại flow. [HTTP](http-regression.txt) · [Website](website-rerun.txt)

Nhóm này dùng mã triển khai hiện có trên cùng bản dựng. Kết quả Web desktop 6/6 và hồi quy HTTP 20/20.
