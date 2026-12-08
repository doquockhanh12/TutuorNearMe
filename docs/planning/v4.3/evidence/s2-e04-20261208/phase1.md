# S2 · Ứng tuyển, báo cáo tin lớp và nội dung pháp lý · Pha 1

Baseline Website `4cef5dc`, API `084a38e`, Chromium desktop 1440×900. Fixture Nest, GoTrue và PostgreSQL chạy trên loopback. Lịch đề xuất trong E04 dùng thứ Ba 16:00 theo múi giờ Việt Nam và giá `180000` VND. Hạn chế nhận lớp của Tutor C bắt đầu trước thời điểm kiểm thử. `TE-E04-02` tiếp tục theo dõi riêng vì cần hướng dẫn kiểm DF. [Danh sách mục mở](../s2-open.md)

| Run ID | Kết quả baseline | Nguyên nhân đỏ |
|---|---|---|
| `s2-e04-red-20261208` | 0/2 | `TE-E04-03` đã nhận `409` đúng khi nhận đơn đã rút và khi Tutor đang bị hạn chế tạo nghĩa vụ dạy mới. Hộp ứng tuyển thiếu hướng dẫn tiếng Việt và liên kết Kháng cáo. Hộp báo cáo tin thiếu nội dung và phiên bản chính thức, luồng hiện hành gọi `/api/reports` với lý do thay cho API-226 theo revision. |
| `s2-public-policy-red-20261208` | 0/4 | Ba vai trò mở được các nhóm chính sách. Khu vực Quỹ có hai liên kết cùng đích và sao chép bài viết. Trang Người học còn gắn nhãn hồ sơ mẫu, trang Gia sư còn quy trình lưu lịch mẫu chưa nối nguồn nghiệp vụ. |

Báo cáo tin lớp gắn `operationId` và `expectedRevision` với đúng nội dung đang công khai và trạng thái trả về từ API. Quy tắc `REPORTED_REVISION` áp dụng một báo cáo mỗi tài khoản trên mỗi phiên bản. Fixture chỉ ghi đối tượng tổng hợp. [Đặc tả API](https://docs.google.com/document/d/1h9N2kzxgzcoaf5Svmetw2VimmRqVKmqkC1hMeK1zu74/edit)

[E04 baseline](e04-baseline.txt) · [Public desktop baseline](public-policy-baseline.txt)
