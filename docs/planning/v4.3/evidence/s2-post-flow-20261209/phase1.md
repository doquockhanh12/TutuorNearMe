# FLOW-POST · Pha 1 · Kiểm duyệt, thay đổi đồng thời và trạng thái tin

Chromium 1440×900 và API `1cba2a0`, Web `701a67c`, GoTrue và PostgreSQL cô lập. Vai trò Admin, Học viên và Gia sư đều đăng nhập bằng dữ liệu tổng hợp. [Bản dựng](../s2-class-lifecycle-20261209/build.json)

- `TF-POST-02` đạt. Báo cáo đủ điều kiện đầu tiên chờ xử lý và tin còn hiển thị sau F5. Báo trùng không tăng đếm. Báo cáo độc lập tiếp theo ẩn tin, còn Gia sư chưa xác minh bị từ chối.
- `TF-POST-03` đỏ. Admin đã duyệt trong lúc trình duyệt giữ PATCH từ phiên bản cũ. API trả 200 thay vì 409, nên thao tác cũ vẫn có thể ghi.
- `TF-POST-04` đỏ tại nhãn kiểm duyệt của Học viên. Tin mở vẫn có 0 buổi và chưa chốt Gia sư. Hàng chờ duyệt và hàng đã duyệt cần có nhãn riêng và khớp với Admin. [Baseline 1/3](baseline.txt)
