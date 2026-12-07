# S1 V4.3 · khóa đề quản lý phương thức đăng nhập

Bản dựng nền `5cb5479-web-4e5a471cd40d5333-api-63d0399b5cf4a5ed`, Chromium desktop và PostgreSQL loopback dùng dữ liệu tổng hợp. Gateway OAuth chỉ xử lý fixture.

- Hai ca HTTP về liên kết/gỡ liên kết và OAuth đạt. Ca thứ nhất kiểm DTO, CSRF, context, cập nhật độc lập theo vai trò và giữ đúng một mật khẩu UID. Ca thứ hai kiểm callback thiếu proof, định dạng sai, callback lặp, Facebook chưa liên kết, liên kết cùng F1 ở hai vai trò rồi gỡ Learner. [HTTP bản nền](http-before.txt)
- Website thêm/gỡ phương thức qua nút thật, giữ trạng thái khi gặp 503 và đọc lại đúng sau reload. Hai ca OAuth ban đầu dùng cùng URL chuyển hướng cho hai lần bắt đầu và dừng ở lần bấm lại. Fixture chạy lại dùng flow ID từ từng request bắt đầu, trả redirect riêng với `Cache-Control: no-store`. Hai ca Google và Facebook đều đạt trên cùng bản dựng. [Website bản nền](website-before.txt) · [OAuth chạy lại](oauth-before-r2.txt)
- Chạy lại trọn bộ Website liên quan trên cùng bản dựng đạt 6/6. Khóa SHA-256 khớp 33/33 tệp test trong workspace. Commit cục bộ Pha 1 đang chờ cơ chế duyệt thao tác Git vì workspace hết credit. [Website chạy lại](website-rerun.txt)
