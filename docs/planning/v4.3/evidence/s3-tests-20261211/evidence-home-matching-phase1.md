# Khóa ca tải minh chứng, bài tập và lịch đã chốt

- `API-256`, `API-257` dùng PNG tổng hợp và Storage cô lập. Hai lượt khởi tạo đồng thời trả cùng hồ sơ `pending`. Hai lượt tải cùng bytes nhận cùng biên nhận `ready`, kho có một đối tượng. Trình duyệt hiện thông báo cho lỗi hợp đồng 400 và thử lại được khi phản hồi 500 tới sau khi máy chủ đã ghi dữ liệu. Tài khoản ngoài phạm vi và yêu cầu thiếu CSRF bị từ chối.
- `LES-13` dùng đúng phiên bản DB. Các lượt đọc không có quyền, sai buổi hoặc do Học viên thực hiện không khóa bài. Khi Gia sư yêu cầu hợp lệ, khóa đã ghi trước lúc Storage trả 503. Ca tranh chấp đồng thời kiểm cả hai thứ tự ghi và đối chiếu đúng đối tượng được phát.
- `MAT-03` tách xung đột chỉ của Học viên, chỉ của Gia sư và của cả hai. Dịch vụ định tuyến và bộ giải dùng HERE fixture với khoảng cách thời gian 600 giây và tổng ETA cộng đệm 599, 600, 601 giây. Lịch đã xác nhận, khoản giữ và các mã buổi cũ được đối chiếu trước và sau.
- `MAT-07` đối chiếu lịch, giá, điều khoản, khoản giữ và mã từng buổi sau khi Gia sư đổi hồ sơ và tạo một Offering nháp khác. Cả hai vai trò mở bốn buổi gốc trên desktop.
- `MAT-06` kiểm yêu cầu bị từ chối, đã hủy và hết hạn bằng hai phiên hợp lệ. Hai bên tải lại cùng trạng thái. Khoản giữ hợp lệ đến hạn chỉ hoàn một lần và không phát sinh buổi.
- `LES-06`, `LES-08` kiểm GPS bị từ chối trước, sau đó cấp quyền và gửi lại cùng capture. Check-in trong khoảng thời gian quan sát trên cơ sở dữ liệu. Check-out dùng đồng hồ kiểm thử ở sau `endsAt`, ảnh mới và cùng phiên đã cấp cho lượt đó. Cả hai vai trò đọc hai sự kiện xác minh. Buổi đã hủy không có nút ghi nhận.
- `LES-10` mô phỏng trình duyệt nhận 503 sau khi POST điểm danh thật đã ghi. Tra lại đúng capture cho thấy kết quả đã hoàn tất. Tải lại vẫn thấy một sự kiện và khoản giữ không đổi.
- `LES-16` thêm nhánh Admin từ chối hồ sơ GPS sau ba lần không đạt, qua Quản lý tài chính. Quyết định có revision riêng, sự kiện gốc bất biến, ảnh riêng có `no-store`, trạng thái học phí không đổi.
- `LES-21` gửi và sửa đánh giá trên cùng Lesson, khóa sửa khi lớp đã quyết toán. Hai lượt đánh giá lớp đồng thời dùng cùng operation và ghi một assessment. Đồng hồ PostgreSQL cô lập được đặt nhất quán cho xác nhận, hạn quyết toán, bút toán và ngày đánh giá. Điểm buổi còn chờ duyệt không cộng vào đánh giá lớp chính thức.

Các ca khóa đã chạy trên bản V13. [Minh chứng, tải bài và trạng thái giữ chỗ](evidence-home-matching-v13.txt) · [Xung đột và hoàn tiền](matching-funding-v13.txt) · [Vị trí và quyết toán](rating-location-v13.txt) · [Quyền xử lý điểm danh và đánh giá](adjudication-evaluation-v13.txt)

Ca thử ban đầu mở GPS ở buổi kế tiếp khi đồng hồ thật của cơ sở dữ liệu vẫn trước giờ checkout đã mô phỏng. Máy chủ đúng khi trả `ATTENDANCE_PRIOR_CHECKOUT_REQUIRED`. Ca đã khóa kiểm từ chối GPS trước khi hoàn tất chính capture đó, đối chiếu timestamp DB và kiểm lượt đã hủy trên một buổi riêng. Chạy lại trực tiếp tệp đã khóa đạt 1/1. [Kết quả tệp khóa](attendance-physical-final-v13.txt)
