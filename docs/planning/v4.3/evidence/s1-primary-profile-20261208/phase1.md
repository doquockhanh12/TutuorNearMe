# S1 V4.3 · khóa đề liên hệ chính trên hồ sơ và hồi quy hồ sơ khiếu nại

- `TF-METHOD-04` sau xác nhận số điện thoại bằng OTP stub, API phản chiếu giá trị mới ở trang Bảo mật và endpoint hồ sơ. Trên bản `17f12c7`, chuyển bằng lịch sử SPA tới hồ sơ vẫn hiện giá trị cũ. Lượt thử trước dừng ở locator điều hướng. Lượt xác định lỗi đi tới đúng hồ sơ và dừng ở giá trị. [Baseline desktop](primary-before.txt)
- Hai test migration khiếu nại trên PGlite đọc SQL CRLF. Các migration thay phần thân hàm theo mẫu LF nên dừng ở khâu nạp fixture. Chuẩn hóa SQL ở phần đọc test để giữ cùng đầu vào với PostgreSQL test chính. [Lỗi nạp fixture](appeal-fixture-before.txt)
