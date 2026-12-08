# S2 · Pha 3 · Mười tuyến Website desktop

Chromium 1440×900 kiểm mười tuyến trên bản Web `1cba2a0` dựng ở chế độ API. Fixture HTTP dùng dữ liệu tổng hợp theo hợp đồng của API cùng commit. Mỗi tuyến có kiểm truy cập trực tiếp, F5 và quyền cần áp dụng. Bộ kiểm cũng đối chiếu chiều rộng và lỗi trình duyệt. [Bản dựng](build.json) · [Desktop 10/10](desktop.txt)

| Mục | Kiểm tra desktop |
| --- | --- |
| `WEB-031` | Danh sách dùng tin đúng tài khoản. Tin mở chưa chốt Gia sư, không có tiến độ buổi và dẫn đến đúng ID. |
| `WEB-033` | Hồ sơ hiển thị đúng người đăng nhập và đọc trạng thái xác minh. |
| `WEB-045` | Màn hình giới hạn chức năng hiển thị sau tải lại. Trình duyệt không truy vấn hoặc lộ dữ liệu buổi học. |
| `WEB-054` | Dashboard đọc dữ liệu hồ sơ, yêu cầu, buổi học và ví theo phiên Gia sư. |
| `WEB-055`, `WEB-058` | Trang tìm lớp và đường dẫn cũ dẫn đến cùng màn hình. Bộ lọc gọi nguồn đúng sau khi gửi tìm kiếm. |
| `WEB-056` | Thu nhập đọc đối tượng tổng hợp từ API và hiển thị thông báo đúng khi khoảng thời gian chưa có thu nhập đủ điều kiện. |
| `WEB-059`, `WEB-060` | Form đăng lớp và hồ sơ đọc tên pháp lý của Gia sư đã xác minh. Form cũng đọc nghề, đơn vị và danh mục môn. |
| `WEB-061` | Đường đăng ký giữ vai trò Gia sư và đích quay lại qua tải lại, rồi mở đúng luồng đăng ký. |

Kiểm API đạt 43/43. Phần `TutorProfile.tutorLegalName` trong OpenAPI khớp với bản xuất từ source. Hồi quy loader và giao diện pháp lý đạt 10/10, gồm `LGC-06`. Cổng hợp đồng S0 đạt 10/10. [API](api.txt) · [OpenAPI](openapi.txt) · [Hồi quy Web](web-unit.txt) · [S0](s0.txt)

Bộ kiểm tuyến này dùng fixture HTTP. Các lượt tích hợp DB theo nghiệp vụ đã ghi ở hồ sơ Học viên, danh sách lớp và hồ sơ Gia sư. Cổng đối soát học phí và nghiệp vụ an toàn có testcase ở các lát tương ứng. [Hồ sơ Học viên](../s2-learner-profile-20261208/phase3.md) · [Danh sách lớp](../s2-class-list-20261208/phase3.md) · [Hồ sơ Gia sư](../s2-tutor-radius-20261208/phase3.md)
