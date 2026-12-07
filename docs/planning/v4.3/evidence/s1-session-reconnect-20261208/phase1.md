# S1 V4.3 · khóa ca đăng xuất và kết nối lại sau refresh phiên

`T-API-201` gửi body có trường ngoài hợp đồng qua phiên, context và CSRF hợp lệ. Bản nền trả 204 và thu hồi phiên ngay ở bước kiểm DTO. Ca khóa đề yêu cầu 400, phiên chưa bị thu hồi và phiên cùng UID ở vai trò khác vẫn đọc được đúng quyền. [Bản nền HTTP](logout-before.txt)

`TF-NOTICE-03` cho luồng SSE trả 401, sau đó tải thông báo để kích hoạt refresh bình thường. Bản nền chỉ refresh một lần với đúng context, nhưng không nhận được luồng SSE mới trong cửa sổ quan sát 12 giây. Ca khóa đề đợi kết nối mới và kiểm một mục chưa đọc sau khi làm mới phiên. [Bản nền Website](refresh-before.txt)

Trường hợp E02-03 tạo sự kiện nghiệp vụ bằng hai vai trò Tutor tổng hợp báo cáo cùng bài đăng. Phản hồi báo cáo thứ hai, bản ghi thông báo từ API và badge sau khi Learner kết nối mạng lại là các điểm kiểm. Các phiên dùng PostgreSQL cô lập với dữ liệu tổng hợp. Thời hạn toàn ca Playwright dành cho khởi tạo và dọn DB được nâng lên năm phút, còn giới hạn chờ luồng SSE giữ nguyên.

Lượt đầu dừng khi tạo bài đăng vì thiếu khai báo và chấp thuận của Learner. Fixture cuối dùng lại phần gieo dữ liệu đủ điều kiện từ ca hai vai trò. [Lỗi khởi tạo bài đăng](tutor-notice-fixture-before.txt)
