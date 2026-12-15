# TutorNearMe · Kết nối giao diện với API trên máy cục bộ

Ngày 14/12/2026 tại nhánh `rebuildallsrouce`, mốc Git `57bd3be`. Các thay đổi nằm trong thư mục làm việc. Chưa commit, đẩy mã hoặc triển khai.

**Kết quả chính** — 355/356 ca trong 10 nhóm kiểm thử web và tích hợp trên cùng bản dựng. Backend đạt 957/957 ca thuộc 95 tệp trong lần chạy riêng. Các con số này không bao gồm những lần chạy lại trước đó và không thay thế nghiệm thu toàn bộ hệ thống.

| Nhóm | Kết quả | Bằng chứng |
| --- | ---: | --- |
| Web, hỗ trợ lỗi, quyền truy cập, hợp đồng dữ liệu | 250/250 | [Kiểm tra web](../desktop-web-20261214/verification.md) |
| Ví, nạp tiền và lịch sử | 31/31 | [Kết quả ví](../desktop-web-20261214/b8-wallet.tap) |
| Lớp học, lịch, buổi học và thông báo | 19/19 | [Các luồng trên trình duyệt](../desktop-lessons-20261214/b8-clicks.tap) |
| Kiểm tra hiển thị nội dung đã khóa | 4/5 | [Ca chưa đạt](../desktop-lessons-20261214/verification.md) |
| Thưởng, ký quỹ, rút tiền, Quỹ Trẻ Em, cấu hình tắt thanh toán, xếp hạng, đối soát và trợ giúp | 51/51 | [Sáu nhóm tài chính và hỗ trợ](../s4-rewards-finance-20261214/verification.md) |
| Backend chạy riêng | 957/957 | [Danh sách 95 tệp và lệnh kiểm tra](backend.json) |

## Kết quả đối chiếu trên giao diện

- [Lớp đặt trực tiếp và duyệt tin](../desktop-requests-moderation-20261214/verification.md) — bốn buổi mở được trước và sau khi tải lại. Liên kết mới từ danh sách yêu cầu đi thẳng đến đúng API. Một đường dẫn cũ thiếu nguồn có thể nhận 404 khi tra tin lớp trước khi tải thành công yêu cầu học.
- [Tranh chấp và giữ học phí](../s4-s5-hold-20261214/verification.md) — tiền tiếp tục được giữ khi mới một bên đồng ý. Hồ sơ đóng theo đồng thuận sau khi cả hai cùng xác nhận.
- [Lịch sử học phí và hồ sơ hỗ trợ](../desktop-finance-20261214/verification.md) — đã đối chiếu thêm trên bản dựng trước khi bổ sung dấu nguồn cho liên kết lớp học.
- [Thu hồi báo vắng và quản lý trường](../desktop-cross-role-20261214/verification.md), [tạo, khóa và mở khóa tài khoản quản trị thử](../s5-s6-desktop-20261214/verification.md) — kiểm tra bổ sung trong quá trình tích hợp.
- Trên bản dựng cuối, Super Admin lưu mức phí, tải lại và kiểm tra phiên bản mới. Trang tài chính Admin hiển thị cùng mức phí và không có nút lưu. Việc thay đổi phân loại giáo dục qua trang quản trị cũng được giữ sau khi tải lại.

## Phần chưa được xác nhận

1. Bài kiểm tra cũ tại `apps/web/tests/v4/s2-output-encoding.api.test.js:147` yêu cầu chi tiết từ `GET /api/admin/appeals/:id`. Backend hiện chỉ cung cấp danh sách tóm tắt tại `GET /api/admin/appeals`. Chưa mở rộng quyền đọc. Hai kiểm tra mới xác nhận thao tác xem dùng đúng dữ liệu cho phép và giải trình tranh chấp được hiển thị dạng văn bản.
2. Tất cả 254 mã băm của các tệp đã khóa đều khớp, gồm 243 mã gốc. Công cụ SDD vẫn chặn vì hai tệp `s4-rewards.live.test.mjs` và `s4-wallet-balances.live.test.mjs` có thay đổi chưa commit. Không thay đổi vùng chờ của Git để vượt kiểm tra.
3. [Checklist V4.3](../../checklist-v4.3.json) ghi nhận S4 đạt 67/86. S5 và S6 chưa được nghiệm thu chính thức. Các trường hợp thử thành công ở hai giai đoạn này là bằng chứng từng luồng.
4. Bản dựng và các bài kiểm tra dùng API, cơ sở dữ liệu cục bộ cô lập và tài khoản giả. Một số ca trình duyệt dùng phản hồi mẫu để kiểm tra lỗi. OTP và thanh toán được mô phỏng hoặc tắt. Chưa thử trên môi trường triển khai, giao dịch thật hoặc xác minh danh tính thật. Sau khi chạy kiểm thử, các máy chủ thử được đóng.

[Phản hồi HTTP, thời lượng và mã băm bản dựng](observations.json)
