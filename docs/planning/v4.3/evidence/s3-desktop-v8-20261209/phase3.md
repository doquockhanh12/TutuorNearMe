# Nghiệm thu S3 trên bản dựng có sửa lịch và đánh giá

Bản dựng chạy Website API trên desktop, với GoTrue và PostgreSQL cô lập. Dữ liệu lịch, ví và ảnh là tổng hợp. [Định danh bản dựng](build.json)

- E03 đạt 5/5. Bốn mã V4.3 xác nhận khám phá Offering, chấp thuận điều khoản, giữ học phí và BIND, đồng bộ hai thời khóa biểu và xử lý hủy hoặc ký quỹ sai mốc. Ca thứ năm kiểm hồi quy lưu Offering. [E03](e03.txt)
- API-263 chạy sau khi Học viên thực hiện xác nhận hoàn thành qua API trong DB thử nghiệm. Hai yêu cầu đánh giá đồng thời cùng operation tạo một review chờ duyệt. Gửi lại cùng nội dung trả kết quả cũ. Vai trò sai, tài khoản ngoài lớp, dữ liệu sai và thao tác lệch trạng thái bị từ chối. Website gửi bản sửa cùng `lessonId` và đọc lại điểm 9 sau F5. Cả bốn phần học phí còn HOLD và DB chưa có quyết toán lớp. [Chạy thật trên desktop và DB](rating-calendar.txt) · [Baseline 500](../s3-baseline-20261209/lesson-rating-native-red.txt)
- TE-E05-03 chạy với hai buổi tại nhà liền nhau do scheduler tạo. Điểm danh vào ghi ở buổi đầu, điểm danh ra ghi ở buổi cuối. Revision cũ bị từ chối. Học viên và Gia sư thấy cùng hai sự kiện khi mở từng buổi. Fixture chỉ cố định mốc checkout trong DB thử nghiệm. Ca trình duyệt kiểm cả hai thời khóa biểu, ranh giới ngày và mốc 05:00. [Điểm danh nhóm qua API và DB](attendance-parity.txt) · [Hồi quy trình duyệt](desktop.txt)
- Hai thời khóa biểu hủy yêu cầu của tuần cũ khi chuyển nhanh hai lần. Ca hồi quy kiểm hai buổi ở đầu và cuối tuần đã chọn, mỗi buổi hiện đúng một lần. Kiểm S0 chịu ảnh hưởng và LGC-06 đạt 27/27 cùng bộ hồi quy Website. [Kết quả desktop](desktop.txt)

Lượt rà soát riêng mở bốn đường dẫn lịch ở 1440 px và 1024 px và kiểm chuyển hướng, phiên đúng vai trò, mở đúng buổi và F5. SSE và trạng thái vắng mặt dùng fixture riêng trong lượt này. [Kiểm đường dẫn lịch](rating-calendar.txt)
