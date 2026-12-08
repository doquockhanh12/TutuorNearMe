# S2 · Khóa đề quản lý gói môn dạy

Run `s2-offering-profile-before-489da7a-20261208` dùng Chromium desktop 1440×900, GoTrue và PostgreSQL cô lập. Fixture tạo hai Tutor, một Learner và danh mục tổng hợp. Khoảng lọc sử dụng mốc giờ của bản ghi được tạo. [Bản dựng](../s2-post-contract-20261208/build.json)

Kết quả 1 PASS, 2 FAIL. Ma trận API đọc, tạo, sửa, công bố, lưu trữ đã chạy qua quyền, DTO và replay. Trang Hồ sơ thiếu CTA tạo gói môn. Khi nguồn danh sách trả 500, màn hình thiếu mã tra cứu và hiện trạng thái rỗng. [Log baseline](baseline.txt)

Run `s2-offering-read-roles-before-489da7a-20261208` PASS 3/3, kiểm 403 cho Admin và SuperAdmin và 401 cho phiên hết hạn trước khi vào dịch vụ. [Log quyền đọc](http-baseline.txt)
