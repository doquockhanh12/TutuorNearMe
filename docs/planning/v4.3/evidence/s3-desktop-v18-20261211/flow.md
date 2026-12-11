# S3 · C-06 và C-14 · Luồng tích hợp trên V18

31 ID luồng và E2E chạy trên Website desktop, Nest và PostgreSQL cô lập. Backend chạy provider thật ở trạng thái tắt. Các ca dùng dữ liệu và tệp tổng hợp. [Bản dựng](build.json) · [Luồng native](flow-native.txt) · [Ma trận API](api-native.txt)

| Phạm vi | Đối chiếu |
| --- | --- |
| Thời khóa biểu | Hai vai trò đọc cùng buổi, ngày và trạng thái. Hủy lượt đọc cũ khi đổi tuần, tách lỗi API khỏi tuần trống. |
| Ghép lớp | Xác nhận đúng ứng viên, giữ học phí đúng một lần và khớp số buổi đã BIND trên hai lịch. Ca lỗi ghi muộn rollback toàn bộ, thử lại đúng một lần. |
| Điểm danh | Online, tại nhà, nhóm, phạm vi ảnh, lỗi GPS và lượt khôi phục cùng capture. Admin mở đúng hồ sơ và quyết định. |
| Bài tập | Tải lên, đọc lại, chấm và thay thế dùng cùng phiên bản trên các màn hình. SQL kiểm hạn, read lock, cleanup và điểm 0. |
| Hoàn thành | Xác nhận online, tại nhà và khi thiếu điểm danh. Quyết toán còn tách khỏi thao tác xác nhận. Điểm và tình trạng buổi đồng bộ theo vai trò, thu nhập dự kiến chỉ hiện cho Gia sư. |

Lượt nhóm đầu đạt 16/21. Ba ca điểm danh chạy lại đạt 3/3. Ca đánh giá đồng thời từng trả 503 khi giao dịch hết hạn; lượt riêng giữ nguyên test đạt 1/1, kiểm một đánh giá và cùng biên nhận cho hai request. Ca Gia sư dùng thử chạy với đúng artifact V18 và đạt 2/2. Luồng tại nhà bổ sung đạt 1/1. [Điểm danh](attendance-retry.txt) · [Đánh giá đồng thời](settlement-isolated.txt) · [Dùng thử](tutor-demo-parity.txt) · [Lớp tại nhà](completion-in-person.txt)

Transport trả lỗi đúng khi HTTP 500 hoặc mất mạng. Ca 503 và sáu tình huống UI dùng dữ liệu nhận diện để kiểm Website không lấy dữ liệu dùng thử. Chiến dịch TE-E10-03 toàn hệ thống thuộc S6. [Cổng transport và UI](calendar-integration.txt)
