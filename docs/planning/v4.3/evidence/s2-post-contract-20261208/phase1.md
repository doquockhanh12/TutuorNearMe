# S2 · Khóa đề hợp đồng tin lớp

Website `54c6da2` và Nest `8212ac1` chạy Chromium desktop 1440×900, GoTrue và PostgreSQL cô lập. Fixture tạo hai tài khoản Learner, một Tutor, môn và cấp học tổng hợp. Bảng sổ cái dùng dữ liệu rỗng. Ca lọc thời gian lấy mốc giờ từ bản ghi đã tạo và kiểm hai đầu khoảng một ngày. [Định danh bản dựng baseline](../s2-df-open-20261208/build.json)

| Run ID | Kết quả Pha 1 |
|---|---|
| `s2-post-browser-before-54c6da2-20261208` | 2 PASS, 3 FAIL. Đăng tin, tra cứu theo phạm vi, gửi lại thao tác tạo và lưu một revision khi PATCH đồng thời đã xanh. DELETE có query hoặc body thừa đều trả 200 và ghi `cancelled`. Hai màn Learner nhận lỗi 500 nhưng thiếu mã yêu cầu tra cứu. [Log](baseline.txt) |
| `s2-post-read-role-before-8212ac1-20261208` | 3 PASS. Hai GET từ chối Admin và SuperAdmin, phiên hết hạn trả 401, dịch vụ đọc chưa được gọi. [Log](http-baseline.txt) |

Ca DELETE dùng trình duyệt bỏ phản hồi đầu tiên sau khi server đã commit, rồi gửi lại từ CTA. Kết quả kỳ vọng là một tin hủy mềm, không tạo ký quỹ hoặc bút toán. Ca PATCH đối chiếu lịch sử revision và thử sửa sau khi hủy. [Quy tắc API mục 4.1–4.2](https://docs.google.com/document/d/1h9N2kzxgzcoaf5Svmetw2VimmRqVKmqkC1hMeK1zu74/edit)

Playwright tự tiếp tục request khi gỡ bộ chặn trong lúc đang xử lý. Fixture đã giữ handler đến khi hủy phản hồi đầu tiên và chỉ chuyển tiếp các lượt gửi lại. Kỳ vọng nghiệp vụ giữ nguyên. Run `s2-post-cancel-before-8212ac1-20261208` vẫn FAIL đúng tại validation trước bước bỏ phản hồi. [Log chạy lại baseline](cancel-fixture-baseline.txt)
