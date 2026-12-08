# S2 · Khóa đề quản lý gói môn dạy

Run `s2-offering-profile-before-489da7a-20261208` dùng Chromium desktop 1440×900, GoTrue và PostgreSQL cô lập. Fixture tạo hai Tutor, một Learner và danh mục tổng hợp. Khoảng lọc sử dụng mốc giờ của bản ghi được tạo. [Bản dựng](../s2-post-contract-20261208/build.json)

Kết quả 1 PASS, 2 FAIL. Ma trận API đọc, tạo, sửa, công bố, lưu trữ đã chạy qua quyền, DTO và replay. Trang Hồ sơ thiếu CTA tạo gói môn. Khi nguồn danh sách trả 500, màn hình thiếu mã tra cứu và hiện trạng thái rỗng. [Log baseline](baseline.txt)

Run `s2-offering-read-roles-before-489da7a-20261208` PASS 3/3, kiểm 403 cho Admin và SuperAdmin và 401 cho phiên hết hạn trước khi vào dịch vụ. [Log quyền đọc](http-baseline.txt)

Khi chạy cả suite, fixture mở phiên lặp cho cùng vai trò và chạm hạn mức đăng nhập 5 lượt/phút. Fixture dùng lại phiên có sẵn khi quay lại màn hình và tách chủ gói theo ca công bố để mỗi ca có cửa sổ kiểm duyệt riêng. Sau điều chỉnh, baseline chạy đủ 6 ca, với 4 PASS và 2 FAIL đúng ở điểm vào Hồ sơ và thông báo lỗi đọc. [Log chạy lại](baseline-isolated.txt)
