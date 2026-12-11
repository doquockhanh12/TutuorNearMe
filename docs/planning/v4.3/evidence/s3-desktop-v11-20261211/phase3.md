# Nghiệm thu thao tác ghi bài tập trên desktop

V11 chạy Website chế độ API, Nest và PostgreSQL với tài khoản và tệp tổng hợp. Fixture Storage chạy trên loopback. [Định danh bản dựng](build.json)

- API-258 giao đề đúng buổi, API-259 nộp tệp, API-159 thay đúng revision, API-005 xóa đúng revision và API-260 chấm 0 rồi chỉnh điểm. Năm thao tác có HTTP trace từ CTA, đọc lại sau F5 và xử lý lỗi 400/503. Lỗi 400 trả `INVALID_INPUT` và mã yêu cầu. Website dùng lời báo tiếng Việt và giữ mã yêu cầu. Lỗi 503 giữ trạng thái trước thao tác, lượt thử lại ghi đúng một lần. [Kiểm thử desktop](homework-ui.txt)
- Ma trận HTTP kiểm quyền theo vai trò, khách chưa đăng nhập, thiếu CSRF, actor ngoài lớp, DTO, hai lệnh cạnh tranh và replay. Bài nộp, số điểm, bytes và số dư học phí được đối chiếu qua API và fixture. Bộ hồi quy legacy, chính sách và transport đạt 17/17, gồm LGC-06. [Hồi quy bài tập và S0](homework-regression.txt) · [Schema OpenAPI](../s3-desktop-v9-20261209/openapi.txt)
- LES-11 kiểm Gia sư giao đúng tệp kèm hạn, Học viên tải đề và nộp tệp lần đầu, Gia sư thấy bài nộp chờ chấm. Thời điểm nộp khớp `submitted_at` và `storage.created_at`; thời điểm sẵn sàng khớp `ready_at` và đến sau xác nhận Storage. Các bước dùng mã buổi và bài tập thật của fixture. [Luồng bài tập desktop](homework-ui.txt) · [Đọc và tải đề](homework-regression.txt)
