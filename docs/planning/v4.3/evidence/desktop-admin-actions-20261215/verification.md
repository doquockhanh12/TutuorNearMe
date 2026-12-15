# Kiểm tra thao tác quản trị

Trên cơ sở dữ liệu thử trước bản sửa, tài khoản quản trị mở được trang người dùng, lọc học viên và đọc hồ sơ cùng lịch sử. Sau khi gửi lý do hợp lệ và xác nhận tạm khóa, API trả lỗi HTTP 500. Trong lần tái hiện có theo dõi lỗi tại dịch vụ, PostgreSQL trả SQLSTATE 23514 vì ràng buộc `core_api_mutation_receipts_operation_kind_check` từ chối biên nhận.

Bản sửa `20261214172000_admin_mutation_receipts.sql` giữ nguyên điều kiện cũ, chỉ bổ sung ba tên thao tác hiện có. Không cấp thêm quyền cơ sở dữ liệu. Mỗi lần thử chạy với PostgreSQL tạm khởi tạo từ đầu. Không sửa các bản di trú cũ và không áp dụng lên máy chủ dùng chung.

| Thao tác | Cách xác minh |
| --- | --- |
| Tạm khóa và mở khóa người dùng | Thao tác từ giao diện, đối chiếu trạng thái phản hồi rồi tải lại trang, xem chi tiết và lịch sử. |
| Nhận xử lý báo cáo | Gửi từ trang quản trị. Kiểm tra dữ liệu đã lưu, lịch sử, người thao tác và biên nhận khi gửi lại. |
| Trạng thái hồ sơ gia sư | Gọi riêng API bằng phiên Admin, xác minh danh bạ sau khi tải lại. Không tuyên bố gửi quyết định bằng nút trên danh bạ. Tài liệu và video vẫn sử dụng hàng chờ theo lượt. |

Cả hai tệp kiểm thử đạt sau khi thay đổi ràng buộc. Kết quả trước và sau được ghi riêng trong bảng bên dưới. Mã băm bản dựng tính theo các thư mục dist, tệp SQL mới có mã băm riêng trong `build.json`.

## Bằng chứng

- [b13-directory2.tap](b13-directory2.tap) · 0/1 ca đạt
- [b13-directory3.tap](b13-directory3.tap) · 1/1 ca đạt
- [b13-admin-actions.tap](b13-admin-actions.tap) · 3/3 ca đạt

[Bản dựng, lệnh chạy và mã SHA-256](build.json)
