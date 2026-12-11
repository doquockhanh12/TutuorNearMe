# S3 · Điểm danh desktop trên V17

Nest, PostgreSQL, tài khoản, ảnh và vị trí thử chạy cô lập. [Bản dựng](build.json)

- `TF-ATT-01` và `TF-ATT-02` kiểm online không gọi GPS, thời hạn nonce, giờ check-in/check-out, GPS tại nhà, ba lần GPS và draft khi thử lại. [Lượt API và nhóm buổi](attendance-guards.txt) · [Tại nhà chạy riêng](attendance-in-person.txt) · [Ảnh và GPS hai vai trò](scoped-flows.txt)
- `TF-ATT-03` kiểm cùng phiên chụp chỉ ghi một event. Khi trình duyệt nhận 503 sau POST thành công, lượt đọc lại lấy đúng biên nhận đã ghi. Các khoản giữ học phí nguyên vẹn. [Khôi phục biên nhận](attendance-lost-response.txt)
- `TF-ATT-04` đối chiếu watermark, nhãn GPS và phạm vi đọc trên hai vai trò. Admin mở hàng đợi tài chính, xem đúng minh chứng và ghi quyết định. [Chi tiết và hàng đợi](scoped-flows.txt)
- `TF-ATT-05` kiểm dấu điểm danh đúng biên nhóm. SQL thật ở fixture kiểm tách nhóm khi hủy buổi giữa, giữ minh chứng và buổi độc lập, từ chối ảnh hoặc revision cũ. [SQL nhóm buổi và hạn](attendance-sql.txt)

Nhóm native đạt 6/7 ở lượt đầu. Upload ảnh của ca tại nhà trả 503. Ca đó chạy riêng trên cùng V17 đạt 1/1, với cùng kiểm thử đã khóa. Lượt đầu và lượt chạy lại đều được lưu.
