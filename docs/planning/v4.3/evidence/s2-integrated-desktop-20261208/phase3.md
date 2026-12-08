# S2 · Nghiệm thu nhóm tích hợp desktop

Run `s2-desktop-integrated-e1bcd90-20261208` dùng Chromium 1440×900, Website và API tương ứng commit `e1bcd90`, các thay đổi đã có ở `e78308e`, PostgreSQL và GoTrue loopback. Dữ liệu tổng hợp, Storage và HERE dùng fixture và không có thanh toán thật. [Định danh bản dựng](build.json)

| Mục | Bằng chứng |
| --- | --- |
| `API-107` và `API-108` | Danh sách và chi tiết trả đúng lớp và hai bên tham gia. Tài khoản ngoài lớp không đọc được chi tiết. Khách/phiên hết hạn nhận 401 và Admin/Super Admin nhận 403. Website có trạng thái lỗi nguồn kèm mã yêu cầu và thử lại đúng đề xuất. |
| `API-273` và `API-279` | Kiểm vai trò, CSRF, DTO 400, định danh ngoài phạm vi, gửi đồng thời và thử lại giữ operationId. Website chỉ xác nhận sau phản hồi, xử lý lỗi tiếng Việt, tiếp tục qua F5, và chỉ ghi một yêu cầu chưa giữ học phí. Gia hạn tại nhà dùng địa chỉ đã học và cần Học viên xác nhận. Sổ cái và Lesson chu kỳ mới số dòng không đổi khi chỉ tạo hoặc đồng ý đề xuất. |
| `API-286`, `API-293`, `TUT-16` và `LRN-08` | Gia sư khác bị chặn, chỉ hồ sơ đã qua duyệt được công bố. Thử lại giữ operationId và một lần ghi. Chỉ chứng chỉ và video được phép hiện trong hồ sơ Học viên, cùng nhãn duyệt nội dung tách với xác thực đơn vị cấp. Thu hồi khiến lần đọc tiếp theo nhận 404 và F5 bỏ thẻ. E03 độc lập kiểm nội dung riêng và tọa độ riêng không nằm trong kết quả. |
| `FLOW-FIND`, `WEB-030` và `LRN-07` | 12 API FIND đã đạt. Hai ca E03 trên PostgreSQL kiểm bộ lọc thật ở tìm kiếm và bản đồ, phân trang, khoảng cách từ HERE fixture, ẩn bản nháp và giữ đúng Offering theo giá/lịch của người tạo. Bookmark theo Offering, hai tài khoản độc lập, gửi lặp và mạng lỗi không thay bằng dữ liệu mẫu. Cùng build kiểm sai vai trò, F5 và không lỗi trang ở 1440. Liên kết gói đã lưu trữ trả 404 và có đường về tìm kiếm. |
| `LRN-36` | Hai Học viên độc lập. Trang 1 và 2 giữ trạng thái đọc, GET và PATCH giả lập 503 có phục hồi ngay trên màn. Lần ghi thành công khớp `read_at` trong DB, gửi lặp giữ nguyên mốc và tài khoản còn lại giữ dữ liệu độc lập. |

Đạt 22/22 ca desktop tích hợp, 42/42 ca Website và S0, 144/144 ca API, 6/6 ca E03/E04 áp dụng S2, 6/6 ca gia hạn sau bổ sung và 1/1 ca thông báo. Ca S3 của E04 nằm ngoài lượt này. Nhóm lớp xác nhận DF-01, dữ liệu lớp đã ghép, 8 lượt mở sự kiện lịch hai vai trò và liên kết Lesson 51. Các mục cần thêm đối chiếu hành vi lớp hoàn tất, bài tập và thao tác sau ghép vẫn giữ false. [Desktop](desktop.txt) · [Website và S0](web.txt) · [API](api.txt) · [E03/E04](e03-e04.txt) · [Gia hạn](renewal.txt) · [Thông báo](notifications.txt)
