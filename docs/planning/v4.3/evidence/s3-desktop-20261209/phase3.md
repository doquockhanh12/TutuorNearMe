# Bằng chứng nghiệm thu S3 trên Website desktop

Bản dựng API-mode chạy trên loopback với GoTrue và PostgreSQL cô lập. Lịch, tài khoản và sổ cái dùng dữ liệu tổng hợp. OTP/SMS, Storage và HERE dùng fixture theo từng ca. Kết quả thời gian cố định ghi rõ ở log tương ứng. [Khóa đề và baseline](../s3-baseline-20261209/baseline.json)

- E03 kiểm bốn ca V4.3 và hồi quy bookmark. Ca khám phá Offering kiểm chấp thuận sơ bộ, 0 Lesson trước BIND, một admission, tiền giữ đúng 720.000 VND, polling và liên kết lớp. Ca biên kiểm 409 trước consent, hết hạn, hủy trước BIND, replay và hủy sau BIND. Ca đối chiếu mở từng buổi trên hai lịch và kiểm biên Chat. [E03](e03.txt)
- E04-01 đối chiếu hai Tutor đủ điều kiện, từ chối B, chọn A, một khoản giữ và bốn Lesson khớp ở hai phía sau worker. Nhóm native còn kiểm khoản HOLD sau xác nhận độc lập, dữ liệu điểm 0 qua tải lại và phạm vi link phòng học. [Kết quả native](native.txt)
- API-111 kiểm thành viên đọc cùng receipt, guest 401, Tutor ngoài yêu cầu 404, lỗi 503 có mã tra cứu và retry dẫn tới tự cập nhật sau BIND. API-099/161 kiểm đọc ghi chú riêng, lỗi nguồn, revision, CSRF, xung đột và idempotency. [Lượt recovery](recovery.txt)
- Bằng chứng API-160 bổ sung 401/403/400, 404 ngoài lớp, hai yêu cầu song song dùng một operationId, một audit và một giá trị link đã lưu. Tutor không đọc link qua API danh sách/chi tiết, Learner đúng lớp đọc được. DV-18 thấy điểm 0 sau lượt F5 độc lập của mỗi vai trò. [Kết quả native](native.txt) · [Kiểm trạng thái ghi](api-assertions.txt)
- DV-05/DV-06 dùng đồng hồ cố định trong PostgreSQL nhúng, kiểm +999 ms thuộc batch cũ và +1000 ms thuộc batch mới. DV-21 dùng migration kiểm cửa sổ theo buổi kế tiếp đã cam kết sau khi buổi đó bị hủy. [Biên batch](matching-window.txt) · [Hồi quy API](api-core.txt)
- Kiểm giới hạn bằng Nest thật với trạng thái capture được kiểm soát và kiểm hành vi ghi nhận riêng bằng API cùng DB thật. Ca điểm danh online dùng ảnh tổng hợp, Storage loopback và xác nhận mỗi operation tạo một sự kiện. [Lượt recovery](recovery.txt) · [Hồi quy API](api-core.txt)
- Khóa SHA-256 của V4.2 và V4.3, kiểm SDD và các cổng S0 chịu ảnh hưởng đều đạt. Mobile nằm ngoài lượt chạy theo phạm vi desktop đã chốt. [Khóa SDD](sdd.txt) · [Hồi quy S0](s0.txt) · [Xác minh workbook và baseline](artifacts.txt)

Mỗi ID hoàn tất trong tracker có báo cáo cùng định danh bản dựng. Quan sát từng phần của E05, các luồng và cổng tổng hợp vẫn được đối chiếu với ca bắt buộc trước khi hoàn tất mục.
