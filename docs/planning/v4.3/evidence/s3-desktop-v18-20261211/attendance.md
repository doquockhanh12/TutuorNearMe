# S3 · Hồi quy điểm danh và nhóm buổi trên V18

Hai vai trò đọc đúng sự kiện, watermark, GPS và lịch của từng buổi. Luồng trực tuyến và tại nhà kiểm nonce, giờ chốt, giới hạn GPS và thử lại. Khoản tạm giữ giữ nguyên sau điểm danh và sau quyết định của Admin. [Bản dựng](build.json) · [Xác nhận lượt đầu](attendance-original-confirmations.txt)

Ba ca lỗi ở lượt nhóm được chạy riêng trên cùng bản dựng, với cùng test đã khóa, và đạt 3/3. Ca mất phản hồi sau khi ghi xác nhận chỉ hồi phục một biên nhận. Ca nhóm kiểm biên check-in/check-out của buổi liền kề và biên lịch 05:00/cuối ngày. [Chạy lại](attendance-retry.txt) · [Lịch desktop](legacy-and-boundaries.txt)

Ma trận API kiểm đúng phiên, quyền, nonce và phạm vi chứng cứ. Bộ SQL kiểm tách nhóm và revision cũ. Bốn giới hạn của `CC-429-04` giữ đúng số lượt theo loại thao tác. [API native](api-native.txt) · [SQL và giới hạn](attendance-sql.txt)
