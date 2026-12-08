# S1 V4.3 · Nghiệm thu khai báo nghề và quyền sở hữu chủ thể eKYC

Bản dựng `cf028b4-web-d555348989b64214-api-2218cb9b7c0f00ba-db-1c6034ea312b0673`. Mã API và migration của các ca này giữ nguyên so với `17f12c7`. Bốn bộ backend đạt 80/80.

- `AUTH-03` và `AV-09` thử ba nhánh catalogue với cơ sở hợp lệ và sai loại. Thiếu schoolId và tên tự nhập không vượt kích hoạt. Nhánh Khác lưu nghề và nơi làm việc không có schoolId, chặn các giá trị chưa nhập, null, rỗng và khoảng trắng khi kích hoạt. PATCH lưu nháp, đổi nhánh và từ chối sửa tên pháp lý. Hồ sơ đọc lại đúng loại nguồn và giữ nguồn eKYC.
- `AV-10` chạy hai kết nối cùng ghi một fingerprint tổng hợp. Một UID giữ quyền sở hữu, UID còn lại vẫn onboarding, không grant nghiệp vụ, không audit activate. Gửi lại bằng UID bị từ chối không chuyển quyền sở hữu.
- `AV-18` cùng UID chỉ tái sử dụng chứng cứ hợp lệ cho vai trò thứ hai. Kiểm giữ bằng chứng gốc, một binding, vô hiệu bản chiếu sau khi giấy tờ thay đổi. Hai UID khác nhau không dùng cùng chứng cứ để kích hoạt.

[PostgreSQL, HTTP và DTO](api-after.txt)
