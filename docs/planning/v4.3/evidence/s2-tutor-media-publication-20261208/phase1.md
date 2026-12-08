# S2 · Pha 1 · Công bố và thu hồi media desktop

Chromium 1440×900, GoTrue và PostgreSQL loopback với hai Gia sư, một Học viên, chứng chỉ PNG và video WebM tổng hợp. Giữ nguyên ba ca đọc đã khóa. [Bản dựng baseline](../s2-tutor-media-20261208/build.json)

Kiểm quyền, trạng thái chưa duyệt, hai yêu cầu đồng thời, gửi lặp và một lần ghi với `API-286` và `API-293` đạt. Ca Website đỏ vì sau lỗi 503, màn hình không hiện mã yêu cầu của thao tác công bố. Ca kiểm thử lại giữ cùng operationId, F5 giữ trạng thái, công khai tách với xác thực đơn vị cấp và thu hồi trả 404 khi Học viên đọc lại. [Log baseline 1 PASS, 1 FAIL, 0 SKIP](baseline.txt)
