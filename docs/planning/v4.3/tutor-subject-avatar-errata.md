# V4.3 · API môn tương thích và quyền đọc ảnh đại diện

Ngày 08/12/2026, chủ sản phẩm chốt tiêu chí Website S2 cho `API-007`, `API-291`, `API-139` và `API-140`. [Tiêu chí V4.3](integration-manifest.json)

## Môn học và Offering

- Giữ hợp đồng `POST /api/tutors/me/subjects` và `DELETE /api/tutors/me/subjects/:subjectId` cho các caller tương thích. Kiểm phiên, vai trò, CSRF, dữ liệu đầu vào, chủ sở hữu và trạng thái ghi theo từng hợp đồng.
- Website chọn môn khi tạo hoặc sửa Offering. Ca Website của hai API tương thích yêu cầu trace có 0 lượt gọi các route thêm/xóa môn cũ trong luồng này, kể cả sau tải lại.

## Ảnh đại diện

- Giữ quyền hiện hành của API đối với ảnh đại diện đang hoạt động. Phiên nghiệp vụ của Học viên, Gia sư và Admin được đọc ảnh đang hoạt động của tài khoản khác. Kiểm guard thật và giữ cùng nguồn phiên khi đọc metadata và nội dung.
- Metadata của tài khoản chưa có ảnh đang hoạt động trả `avatar: null`. Đọc nội dung khi không có ảnh hoặc ảnh đã bị thu hồi trả 404. Hai phản hồi này áp dụng cho tài khoản chưa có ảnh và tài nguyên thiếu theo hợp đồng. Ca `SCOPE-ID` kiểm các trạng thái này và quyền của từng vai trò.
- Website dùng đúng định danh tài khoản do hồ sơ API cung cấp, hiển thị ảnh hiện hành và mã yêu cầu khi nguồn lỗi. Nội dung giữ chính sách cache riêng tư và URL nội bộ của API.
