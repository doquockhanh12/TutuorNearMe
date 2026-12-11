# S3 · Thời khóa biểu desktop và lỗi nguồn trên V18

V18 giữ nội dung lỗi từ API, mã yêu cầu và nút Thử lại cho cả hai vai trò. Khi API lịch lỗi, trang vẫn mở được lịch và không báo tuần trống. Hai ca đổi tuần xác nhận chỉ lượt đọc hiện hành cập nhật kết quả. [Bản dựng](build.json)

`API-087`, `API-088` đối chiếu dữ liệu từ PostgreSQL, thứ tự, biên truy vấn, quyền đọc theo người tham gia, dữ liệu chi tiết và lỗi 503 trên trình duyệt desktop. Bộ kiểm gồm API, UI, hồi quy OpenAPI và LGC đạt 25/25. Khóa SDD xác minh 212 tệp. [Lượt kiểm](calendar-integration.txt) · [SDD](sdd.txt) · [Ca đỏ trước bản sửa](../s3-tests-20261211/calendar-error-detail-v17-red.txt)
